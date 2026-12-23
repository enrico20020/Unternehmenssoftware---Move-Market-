/* ==========================================================================
   MOVE MARKET – Person 3: Main UI Orchestrator
   Connects GameController to boards, live order cards, charts, modals,
   keyboard shortcuts, sounds, theme toggle, and CSV/JSON exports.
   ========================================================================== */
(function (global) {
  'use strict';

  const { DIRS, DIR_META, MODES, AI_LEVELS, MAP_PRESETS, ELASTICITY_PRESETS } = MoveMarket.Constants;
  const { formatEUR, formatEURShort, formatPct, formatTimeMMSS } = MoveMarket.Utils;
  const { GameController } = MoveMarket.Engine;
  const { checkLiquidity } = MoveMarket.Pathfinding;
  const { renderBoard, spawnBoardToast } = MoveMarket.BoardView;
  const { drawSparkline, drawPriceChart, drawSupplyChart, drawNetWorthChart } = MoveMarket.Charts;
  const Sound = MoveMarket.Sound;

  const ui = {
    controller: new GameController(),
    activeTab: 'prices',
    showHint: false,
    chartHoverX: null,
    prevMidPrices: {},
    setupDraft: {
      mode: MODES.VS_AI,
      aiLevel: 'broker',
      mapPreset: 'handelsplatz',
      startingCash: 100,
      elasticity: 'normal',
      eventsEnabled: true,
      bailoutEnabled: true,
    },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function toast(message, kind = 'info') {
    const wrap = $('toast-container');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function buildOrderCards() {
    const grid = $('order-grid');
    grid.innerHTML = '';
    for (const dir of DIRS) {
      const m = DIR_META[dir];
      const card = document.createElement('div');
      card.className = 'order-card';
      card.id = `order-card-${dir}`;
      card.style.setProperty('--dir-color', m.color);
      card.innerHTML = `
        <div class="order-top">
          <div class="order-dir">
            <span>${m.arrow}</span>
            <span>${m.label}</span>
            <span class="order-key">${m.hotkeyBuy}</span>
          </div>
          <span class="order-delta delta-flat" id="delta-${dir}">0,0%</span>
        </div>
        <div class="order-mid-row">
          <div class="order-prices">
            <span class="order-ask mono" id="ask-${dir}">0,00 €</span>
            <span class="order-bid mono" id="bid-${dir}">Verkauf: 0,00 €</span>
          </div>
          <canvas class="order-spark" id="spark-${dir}"></canvas>
        </div>
        <div class="order-stock-row">
          <span id="stock-lbl-${dir}">Bestand: 12×</span>
          <div class="stock-track"><div class="stock-fill" id="stock-fill-${dir}" style="width:70%"></div></div>
        </div>
        <div class="order-pos-line" id="pos-line-${dir}">
          <span>Im Depot: 0×</span>
          <span>—</span>
        </div>
        <div class="order-actions">
          <button class="btn-buy" data-act="buy" data-dir="${dir}" data-qty="1">Kauf +1</button>
          <button class="btn-buy" data-act="buy" data-dir="${dir}" data-qty="3">+3</button>
          <button class="btn-sell" data-act="sell" data-dir="${dir}" data-qty="1">Verk -1</button>
          <button class="btn-sell" data-act="sell" data-dir="${dir}" data-qty="all">Alle</button>
        </div>
      `;
      grid.appendChild(card);
    }

    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn || !ui.controller.state) return;
      const dir = btn.dataset.dir;
      const act = btn.dataset.act;
      const qtyRaw = btn.dataset.qty;
      const actorId = getHumanTradingPlayerId();
      if (!actorId) {
        toast('Im Demo-Modus spielen die KIs gegeneinander.', 'err');
        return;
      }
      if (act === 'buy') {
        const qty = Number(qtyRaw);
        const res = ui.controller.buyToken(actorId, dir, qty);
        if (!res.ok) {
          Sound.bump();
          toast(res.reason, 'err');
        }
      } else {
        const p = ui.controller.getPlayer(actorId);
        const qty = qtyRaw === 'all' ? p.portfolio.getQty(dir) : Number(qtyRaw);
        const res = ui.controller.sellToken(actorId, dir, qty);
        if (!res.ok) {
          Sound.bump();
          toast(res.reason, 'err');
        }
      }
    });
  }

  function getHumanTradingPlayerId() {
    const st = ui.controller.state;
    if (!st) return null;
    if (st.mode === MODES.DEMO) return null;
    if (st.mode === MODES.REALTIME) return 'p1';
    const active = ui.controller.getActivePlayer();
    return active && !active.isAI ? active.id : null;
  }

  function updateHeader(st) {
    const modeLabel =
      st.mode === MODES.VS_AI
        ? `Vs. KI (${AI_LEVELS[st.config.aiLevel].name})`
        : st.mode === MODES.HOTSEAT
        ? '2 Spieler (Lokal)'
        : st.mode === MODES.REALTIME
        ? 'Echtzeit-Duell'
        : 'Demo: KI vs. KI';

    $('badge-mode').textContent = modeLabel;
    $('badge-turn').textContent = st.mode === MODES.REALTIME ? 'LIVE Rennen' : `Runde ${st.turnNumber}`;
    $('badge-clock').textContent = formatTimeMMSS(st.elapsedSec);
    const spPct = (st.market.getEffectiveSpread() * 100).toFixed(0);
    $('badge-spread').textContent = `Spread ${spPct}%`;
    $('pause-icon').textContent = st.phase === 'paused' ? '▶' : '⏸';
    $('btn-hint').classList.toggle('active', ui.showHint);
  }

  function updateTicker(st) {
    const feed = $('ticker-feed');
    feed.innerHTML = '';
    st.ticker.slice(0, 12).forEach((item) => {
      const span = document.createElement('span');
      span.className = `ticker-item sev-${item.severity || 'info'}`;
      span.textContent = item.text;
      feed.appendChild(span);
    });
  }

  function updatePlayerPanel(playerId, st) {
    const p = st.players[playerId];
    const mkt = st.market;
    const isTurnBased = st.mode !== MODES.REALTIME;
    const isActive = st.phase === 'playing' && (!isTurnBased || st.activePlayerId === playerId);
    const panel = $(`panel-${playerId}`);
    panel.classList.toggle('is-active', isActive && !p.isAI);
    if (playerId === 'p2' && isTurnBased && st.activePlayerId === 'p2') {
      panel.classList.add('is-active');
    }

    $(`${playerId}-name`).textContent = p.name;
    $(`${playerId}-status`).textContent =
      p.status === 'won'
        ? '🏆 Gewinner!'
        : p.status === 'insolvent'
        ? '💸 Insolvent'
        : isTurnBased
        ? st.activePlayerId === playerId
          ? p.isAI
            ? 'Denkt nach…'
            : 'Am Zug'
          : 'Wartet…'
        : playerId === 'p1'
        ? 'Steuerung: WASD'
        : p.isAI
        ? 'KI aktiv'
        : 'Pfeiltasten';

    const depotVal = p.portfolio.getInventoryValue(mkt);
    const netWorth = p.portfolio.getNetWorth(mkt);
    $(`${playerId}-cash`).textContent = formatEUR(p.portfolio.cash);
    $(`${playerId}-depot`).textContent = formatEUR(depotVal);
    $(`${playerId}-steps`).textContent = String(p.portfolio.stats.stepsTaken);
    $(`${playerId}-net-pill`).textContent = formatEUR(netWorth);

    // Depot chips
    const invEl = $(`${playerId}-inv`);
    invEl.innerHTML = '';
    for (const dir of DIRS) {
      const qty = p.portfolio.getQty(dir);
      const chip = document.createElement('span');
      chip.className = `depot-chip ${qty > 0 ? 'has-stock' : ''}`;
      chip.style.setProperty('--dir-color', DIR_META[dir].color);
      chip.textContent = `${DIR_META[dir].symbol} ${qty}`;
      invEl.appendChild(chip);
    }

    // Thought bubble (AI)
    const thoughtEl = $(`${playerId}-thought`);
    if (p.isAI && p.lastThought) {
      thoughtEl.classList.remove('hidden');
      thoughtEl.textContent = `🧠 ${p.lastThought}`;
    } else {
      thoughtEl.classList.add('hidden');
    }

    // Board interaction
    const canInteract =
      st.phase === 'playing' &&
      !p.isAI &&
      (st.mode === MODES.REALTIME ? playerId === 'p1' : st.activePlayerId === playerId);

    const hintPath = ui.showHint ? ui.controller.getHintPath(playerId) : null;
    renderBoard($(`board-${playerId}`), p, st, {
      interactive: canInteract,
      showHint: ui.showHint && playerId === 'p1',
      hintPath,
      onCellClick: (dir) => {
        const res = ui.controller.movePlayer(playerId, dir);
        if (!res.ok) {
          Sound.bump();
          toast(res.reason, 'err');
        }
      },
    });

    const hintBar = $(`${playerId}-hint-bar`);
    if (ui.showHint && playerId === 'p1' && hintPath && hintPath.found) {
      hintBar.classList.remove('hidden');
      hintBar.textContent = `🧭 Optimal: ${hintPath.length} Schritte · geschätzter Zukauf: ${formatEUR(hintPath.estimatedCashNeeded)}`;
    } else {
      hintBar.classList.add('hidden');
    }

    // Liquidity / Bailout alert
    const alertEl = $(`${playerId}-alert`);
    const liq = checkLiquidity(p.board, p.pos, mkt, p.portfolio);
    if (!p.isAI && st.phase === 'playing' && (liq.isInsolvent || (!liq.canMoveImmediately && p.portfolio.getTotalTokens() > 0))) {
      alertEl.classList.remove('hidden');
      if (liq.isInsolvent && st.config.bailoutEnabled && p.portfolio.bailoutCount < 1) {
        alertEl.innerHTML = `<span>🚨 Zahlungsengpass!</span><button class="btn-secondary-sm" id="btn-bailout-${playerId}">Notkredit +25 €</button>`;
        const bBtn = $(`btn-bailout-${playerId}`);
        if (bBtn) {
          bBtn.onclick = () => {
            const res = ui.controller.takeBailout(playerId);
            if (!res.ok) toast(res.reason, 'err');
            else toast('Notkredit über 25,00 € erhalten (30,00 € Schuld).', 'ok');
          };
        }
      } else if (!liq.canMoveImmediately && liq.canAffordAfterSell) {
        alertEl.textContent = '⚠️ Zu wenig Bargeld – verkaufe Depot-Tokens für deinen nächsten Zug!';
      } else if (liq.isMarketLocked) {
        alertEl.textContent = '⛔ Markt für Nachbarfelder leergekauft – warte auf Gegenrichtungs-Rücklauf.';
      } else {
        alertEl.classList.add('hidden');
      }
    } else {
      alertEl.classList.add('hidden');
    }
  }

  function updateMarketPanel(st) {
    const mkt = st.market;
    const summary = mkt.getMarketSummary();
    $('market-meta-line').textContent = `Volumen: ${formatEUR(summary.totalVolumeEUR)} · Volatilität: ${summary.volatilityIdx.toFixed(1).replace('.', ',')}% · ε = ${mkt.epsilon.toFixed(2).replace('.', ',')}`;

    const actorId = getHumanTradingPlayerId();
    const actor = actorId ? st.players[actorId] : null;
    const isTurnBased = st.mode !== MODES.REALTIME;

    $('turn-action-box').classList.toggle('hidden', !isTurnBased);
    if (isTurnBased) {
      const active = ui.controller.getActivePlayer();
      const tradesLeft = Math.max(0, st.config.maxTradesPerTurn - active.tradesThisTurn);
      $('turn-trades-left').textContent = active.isAI ? `${active.name} handelt…` : `${tradesLeft} Trades frei`;
      $('btn-end-turn').disabled = !actor || st.phase !== 'playing';
    }

    for (const dir of DIRS) {
      const q = summary.quotes[dir];
      const card = $(`order-card-${dir}`);
      const prev = ui.prevMidPrices[dir];
      if (prev !== undefined && Math.abs(q.mid - prev) > 0.02) {
        card.classList.remove('flash-up', 'flash-down');
        void card.offsetWidth;
        card.classList.add(q.mid > prev ? 'flash-up' : 'flash-down');
      }
      ui.prevMidPrices[dir] = q.mid;

      $(`ask-${dir}`).textContent = formatEUR(q.ask);
      $(`bid-${dir}`).textContent = `Verkauf: ${formatEUR(q.bid)}${q.eventTurnsLeft > 0 ? ' · ⚡' : ''}`;

      const deltaEl = $(`delta-${dir}`);
      deltaEl.textContent = formatPct(q.changeFromOpenPct);
      deltaEl.className = `order-delta ${q.changeFromOpenPct > 1.2 ? 'delta-up' : q.changeFromOpenPct < -1.2 ? 'delta-down' : 'delta-flat'}`;

      const fillPct = Math.min(100, Math.round((q.stock / (q.targetStock * 1.4)) * 100));
      $(`stock-lbl-${dir}`).textContent = `Angebot: ${q.stock}×`;
      const fillEl = $(`stock-fill-${dir}`);
      fillEl.style.width = `${fillPct}%`;
      fillEl.classList.toggle('low', q.stock <= 3);

      // Player's position in this direction
      const posLine = $(`pos-line-${dir}`);
      if (actor) {
        const pos = actor.portfolio.getPositionInfo(dir, mkt);
        const pnlCls = pos.unrealized > 0.05 ? 'pnl-pos' : pos.unrealized < -0.05 ? 'pnl-neg' : '';
        const pnlTxt = pos.qty > 0 ? `${formatEUR(pos.unrealized, true)} (${formatPct(pos.unrealizedPct)})` : '—';
        posLine.innerHTML = `<span>Depot: <strong>${pos.qty}×</strong>${pos.qty > 0 ? ` (Ø ${formatEURShort(pos.avgCost)})` : ''}</span><span class="${pnlCls}">${pnlTxt}</span>`;

        const canBuy1 = st.phase === 'playing' && q.stock >= 1 && actor.portfolio.cash >= mkt.quoteBuy(dir, 1).totalCost && pos.qty < st.config.maxStockPerDir && (!isTurnBased || actor.tradesThisTurn < st.config.maxTradesPerTurn);
        const canBuy3 = st.phase === 'playing' && q.stock >= 3 && actor.portfolio.cash >= mkt.quoteBuy(dir, 3).totalCost && pos.qty + 3 <= st.config.maxStockPerDir && (!isTurnBased || actor.tradesThisTurn < st.config.maxTradesPerTurn);
        const canSell = st.phase === 'playing' && pos.qty >= 1 && (!isTurnBased || actor.tradesThisTurn < st.config.maxTradesPerTurn);

        const btns = card.querySelectorAll('button[data-act]');
        btns[0].disabled = !canBuy1;
        btns[1].disabled = !canBuy3;
        btns[2].disabled = !canSell;
        btns[3].disabled = !canSell;
      } else {
        posLine.innerHTML = `<span>Volumen: ${q.volumeUnits}×</span><span>Rücklauf: +${q.mintedFromOpposite}</span>`;
        card.querySelectorAll('button[data-act]').forEach((b) => (b.disabled = true));
      }

      // Sparkline
      const sparkVals = mkt.history.slice(-26).map((h) => h.prices[dir]);
      drawSparkline($(`spark-${dir}`), sparkVals, DIR_META[dir].color);
    }

    renderActiveChartTab(st);
  }

  function renderActiveChartTab(st) {
    if (!st) return;
    if (ui.activeTab === 'prices') {
      drawPriceChart($('canvas-prices'), st.market.history, ui.chartHoverX);
    } else if (ui.activeTab === 'supply') {
      drawSupplyChart($('canvas-supply'), st.market);
    } else if (ui.activeTab === 'networth') {
      drawNetWorthChart(
        $('canvas-networth'),
        st.market.netWorthHistory,
        st.players.p1.name,
        st.players.p2.name,
        st.config.startingCash
      );
    } else if (ui.activeTab === 'book') {
      const list = $('orderbook-list');
      list.innerHTML = '';
      if (st.market.orderBook.length === 0) {
        list.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:10px;">Noch keine Orders ausgeführt.</div>';
        return;
      }
      st.market.orderBook.slice(0, 35).forEach((o) => {
        const row = document.createElement('div');
        row.className = 'book-row';
        const sideLbl = o.side === 'BUY' ? 'KAUF' : o.side === 'SELL' ? 'VERK' : 'RÜCK';
        const desc =
          o.side === 'MINT'
            ? `${o.actorName}: ${o.note}`
            : `${o.actorName}: ${o.qty}× ${DIR_META[o.dir].arrow} @ ${formatEUR(o.avgPrice)}`;
        row.innerHTML = `
          <span class="mono" style="color:var(--text-muted)">T${o.tick}</span>
          <span class="book-side side-${o.side}">${sideLbl}</span>
          <span>${desc}</span>
          <span class="mono" style="font-weight:700">${o.side === 'MINT' ? `Best. ${o.stockAfter}×` : formatEUR(o.total)}</span>
        `;
        list.appendChild(row);
      });
    }
  }

  function openGameOverModal(st) {
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const mkt = st.market;
    const winner = st.players[st.winnerId];
    const p1Won = st.winnerId === 'p1';

    $('go-trophy').textContent = st.mode === MODES.DEMO ? '📊' : p1Won ? '🏆' : '📉';
    $('go-title').textContent = `${winner.name} gewinnt!`;
    $('go-reason').textContent = st.winReason;
    $('go-col-p1').textContent = p1.name;
    $('go-col-p2').textContent = p2.name;

    const s1 = p1.portfolio.stats;
    const s2 = p2.portfolio.stats;
    const rows = [
      ['Schritte bis Ende', s1.stepsTaken, s2.stepsTaken],
      ['Optimaler BFS-Weg', `${p1.board.optimalSteps} Schritte`, `${p2.board.optimalSteps} Schritte`],
      ['Bargeld (Ende)', formatEUR(p1.portfolio.cash), formatEUR(p2.portfolio.cash)],
      ['Depotwert (Liquid.)', formatEUR(p1.portfolio.getInventoryValue(mkt)), formatEUR(p2.portfolio.getInventoryValue(mkt))],
      ['Nettovermögen', formatEUR(p1.portfolio.getNetWorth(mkt)), formatEUR(p2.portfolio.getNetWorth(mkt))],
      ['Realisierter Handelsgewinn', formatEUR(s1.realizedPnL, true), formatEUR(s2.realizedPnL, true)],
      ['Günstigster Einkauf', s1.lowestBuyPrice === Infinity ? '—' : formatEUR(s1.lowestBuyPrice), s2.lowestBuyPrice === Infinity ? '—' : formatEUR(s2.lowestBuyPrice)],
      ['Teuerster Einkauf', s1.highestBuyPrice === 0 ? '—' : formatEUR(s1.highestBuyPrice), s2.highestBuyPrice === 0 ? '—' : formatEUR(s2.highestBuyPrice)],
      ['Aus Depot gezogen', `${s1.movesFromStock}×`, `${s2.movesFromStock}×`],
      ['Münzbonus / Maut', `+${formatEUR(s1.coinsValue)} / -${formatEUR(s1.tollsPaid)}`, `+${formatEUR(s2.coinsValue)} / -${formatEUR(s2.tollsPaid)}`],
    ];
    $('go-tbody').innerHTML = rows
      .map(([lbl, v1, v2]) => `<tr><td>${lbl}</td><td>${v1}</td><td>${v2}</td></tr>`)
      .join('');

    $('modal-gameover').classList.remove('hidden');

    // Render summary charts after modal is visible
    requestAnimationFrame(() => {
      drawPriceChart($('canvas-go-prices'), mkt.history, null);
      drawNetWorthChart($('canvas-go-networth'), mkt.netWorthHistory, p1.name, p2.name, st.config.startingCash);
    });
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function renderAll(st, eventType, payload) {
    if (!st) return;
    updateHeader(st);
    updateTicker(st);
    updatePlayerPanel('p1', st);
    updatePlayerPanel('p2', st);
    updateMarketPanel(st);

    // Sounds & micro board popups
    if (eventType === 'buy') Sound.buy();
    else if (eventType === 'sell') Sound.sell(payload.pnl >= 0);
    else if (eventType === 'move') {
      Sound.move(payload.usedStock);
      const boardEl = $(`board-${payload.playerId}`);
      spawnBoardToast(
        boardEl,
        { x: payload.nx, y: payload.ny },
        st.players[payload.playerId].board,
        `+1 ${DIR_META[payload.minted.oppositeDir].arrow} im Markt`,
        'info'
      );
    } else if (eventType === 'coin') {
      Sound.coin();
      spawnBoardToast($(`board-${payload.playerId}`), payload.pos, st.players[payload.playerId].board, `+${payload.value} €`, 'good');
    } else if (eventType === 'voucher') {
      Sound.voucher();
      spawnBoardToast($(`board-${payload.playerId}`), payload.pos, st.players[payload.playerId].board, `🎟️ ${DIR_META[payload.dir].arrow}`, 'good');
    } else if (eventType === 'toll') {
      Sound.toll();
      spawnBoardToast($(`board-${payload.playerId}`), payload.pos, st.players[payload.playerId].board, `-${payload.value} €`, 'warn');
    } else if (eventType === 'market_event') {
      Sound.event();
      toast(payload.text, 'ok');
    } else if (eventType === 'gameover') {
      if (st.winnerId === 'p1') Sound.win();
      else Sound.lose();
      openGameOverModal(st);
    }
  }

  function wireSetupModal() {
    const bindSeg = (containerId, key, onPick) => {
      const wrap = $(containerId);
      wrap.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg');
        if (!btn) return;
        wrap.querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        ui.setupDraft[key] = isNaN(btn.dataset.val) ? btn.dataset.val : Number(btn.dataset.val);
        if (onPick) onPick(ui.setupDraft[key]);
      });
    };

    bindSeg('setup-mode', 'mode', (val) => {
      $('field-ai-level').style.opacity = val === MODES.HOTSEAT ? '0.45' : '1';
    });
    bindSeg('setup-ai', 'aiLevel', (val) => {
      $('setup-ai-desc').textContent = AI_LEVELS[val]?.desc || '';
    });
    bindSeg('setup-cash', 'startingCash');
    bindSeg('setup-elasticity', 'elasticity');

    $('setup-map').addEventListener('change', (e) => {
      ui.setupDraft.mapPreset = e.target.value;
      $('setup-map-desc').textContent = MAP_PRESETS[e.target.value]?.desc || '';
    });

    $('btn-start-game').addEventListener('click', () => {
      ui.setupDraft.eventsEnabled = $('setup-events').checked;
      ui.setupDraft.bailoutEnabled = $('setup-bailout').checked;
      ui.prevMidPrices = {};
      $('modal-setup').classList.add('hidden');
      $('modal-gameover').classList.add('hidden');
      ui.controller.startNewGame({ ...ui.setupDraft, seed: Date.now() });
    });

    $('btn-close-setup').addEventListener('click', () => {
      $('modal-setup').classList.add('hidden');
      if (ui.controller.state && ui.controller.state.phase === 'paused') {
        ui.controller.togglePause();
      }
    });
  }

  function wireControls() {
    // Topbar buttons
    $('btn-menu').addEventListener('click', () => $('modal-setup').classList.remove('hidden'));
    $('btn-help').addEventListener('click', () => $('modal-help').classList.remove('hidden'));
    $('btn-close-help').addEventListener('click', () => $('modal-help').classList.add('hidden'));
    $('btn-pause').addEventListener('click', () => ui.controller.togglePause());
    $('btn-hint').addEventListener('click', () => {
      ui.showHint = !ui.showHint;
      if (ui.controller.state) renderAll(ui.controller.state, 'hint');
    });
    $('btn-sound').addEventListener('click', () => {
      const muted = Sound.toggleMute();
      $('sound-icon').textContent = muted ? '🔇' : '🔊';
    });
    $('btn-theme').addEventListener('click', () => {
      const html = document.documentElement;
      const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      html.setAttribute('data-theme', next);
      $('theme-icon').textContent = next === 'light' ? '🌙' : '☀️';
      if (ui.controller.state) renderActiveChartTab(ui.controller.state);
    });
    $('btn-end-turn').addEventListener('click', () => {
      const id = getHumanTradingPlayerId();
      if (id) ui.controller.endTurn(id);
    });

    // Chart tabs
    document.querySelectorAll('.chart-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        ui.activeTab = tab.dataset.tab;
        document.querySelectorAll('.chart-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.chart-pane').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        $(`tab-${ui.activeTab}`).classList.add('active');
        if (ui.controller.state) renderActiveChartTab(ui.controller.state);
      });
    });

    // Price chart hover crosshair
    const priceCanvas = $('canvas-prices');
    priceCanvas.addEventListener('mousemove', (e) => {
      const rect = priceCanvas.getBoundingClientRect();
      ui.chartHoverX = e.clientX - rect.left;
      if (ui.controller.state && ui.activeTab === 'prices') {
        drawPriceChart(priceCanvas, ui.controller.state.market.history, ui.chartHoverX);
      }
    });
    priceCanvas.addEventListener('mouseleave', () => {
      ui.chartHoverX = null;
      if (ui.controller.state && ui.activeTab === 'prices') {
        drawPriceChart(priceCanvas, ui.controller.state.market.history, null);
      }
    });

    // Exports
    const exportCSV = () => {
      if (!ui.controller.state) return;
      downloadFile('move-market-kurse.csv', ui.controller.state.market.exportCSV(), 'text/csv;charset=utf-8');
      toast('CSV-Kursdaten heruntergeladen!', 'ok');
    };
    const exportJSON = () => {
      if (!ui.controller.state) return;
      downloadFile('move-market-session.json', ui.controller.state.market.exportJSON(), 'application/json');
      toast('JSON-Sessiondaten heruntergeladen!', 'ok');
    };
    $('btn-export-csv').addEventListener('click', exportCSV);
    $('btn-go-csv').addEventListener('click', exportCSV);
    $('btn-go-json').addEventListener('click', exportJSON);

    // Game Over modal buttons
    $('btn-go-rematch').addEventListener('click', () => {
      $('modal-gameover').classList.add('hidden');
      ui.prevMidPrices = {};
      ui.controller.startNewGame({ ...ui.controller.config });
    });
    $('btn-go-newmap').addEventListener('click', () => {
      $('modal-gameover').classList.add('hidden');
      ui.prevMidPrices = {};
      ui.controller.startNewGame({ ...ui.controller.config, seed: Date.now() });
    });
    $('btn-go-menu').addEventListener('click', () => {
      $('modal-gameover').classList.add('hidden');
      $('modal-setup').classList.remove('hidden');
    });

    // Close modals on Escape
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('resize', () => {
      if (ui.controller.state) renderActiveChartTab(ui.controller.state);
    });
  }

  function handleKeydown(e) {
    if (e.key === 'Escape') {
      $('modal-help').classList.add('hidden');
      return;
    }
    const st = ui.controller.state;
    if (!st || !$('modal-setup').classList.contains('hidden') || !$('modal-help').classList.contains('hidden')) {
      return;
    }
    if (e.key.toLowerCase() === 'p') {
      ui.controller.togglePause();
      return;
    }
    if (e.key.toLowerCase() === 't') {
      ui.showHint = !ui.showHint;
      renderAll(st, 'hint');
      return;
    }
    if (st.phase !== 'playing') return;

    // Hotkeys 1..4 (Digit1..Digit4) work reliably on DE and EN layouts
    const digitMap = { Digit1: 'up', Digit2: 'down', Digit3: 'left', Digit4: 'right' };
    if (digitMap[e.code]) {
      const dir = digitMap[e.code];
      const actorId = getHumanTradingPlayerId();
      if (!actorId) return;
      const res = e.shiftKey
        ? ui.controller.sellToken(actorId, dir, 1)
        : ui.controller.buyToken(actorId, dir, 1);
      if (!res.ok) {
        Sound.bump();
        toast(res.reason, 'err');
      }
      return;
    }

    if (e.code === 'Space' && st.mode !== MODES.REALTIME) {
      e.preventDefault();
      const id = getHumanTradingPlayerId();
      if (id) ui.controller.endTurn(id);
      return;
    }

    // Movement: WASD for P1 (or active player in hotseat), Arrow keys for P2 (or active human)
    const lower = e.key.toLowerCase();
    const wasd = { w: 'up', s: 'down', a: 'left', d: 'right' };
    const arrows = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

    if (wasd[lower]) {
      const targetId = st.mode === MODES.HOTSEAT ? st.activePlayerId : 'p1';
      if (st.players[targetId].isAI) return;
      const res = ui.controller.movePlayer(targetId, wasd[lower]);
      if (!res.ok) { Sound.bump(); toast(res.reason, 'err'); }
    } else if (arrows[e.key]) {
      e.preventDefault();
      let targetId = 'p1';
      if (st.mode === MODES.REALTIME && !st.players.p2.isAI) targetId = 'p2';
      else if (st.mode === MODES.HOTSEAT) targetId = st.activePlayerId;
      else if (st.mode === MODES.VS_AI) targetId = 'p1';
      if (st.players[targetId].isAI) return;
      const res = ui.controller.movePlayer(targetId, arrows[e.key]);
      if (!res.ok) { Sound.bump(); toast(res.reason, 'err'); }
    }
  }

  function init() {
    buildOrderCards();
    wireSetupModal();
    wireControls();
    ui.controller.subscribe((state, eventType, payload) => renderAll(state, eventType, payload));

    // Seed a live initial arena behind the setup modal so it looks awesome immediately!
    ui.controller.startNewGame({ ...ui.setupDraft, seed: 2026 });
    ui.controller.togglePause();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
