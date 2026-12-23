/* ==========================================================================
   MOVE MARKET – Person 1: Game Controller & State Machine
   Orchestrates players, boards, market engine, turn-based & real-time modes,
   AI scheduling, special tiles, insolvency, bailouts, and UI subscriptions.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS, DIR_META, TILE, MODES, AI_LEVELS, DEFAULT_CONFIG } = MoveMarket.Constants;
  const { roundMoney, createRNG, hashSeed, pick, formatEUR } = MoveMarket.Utils;
  const { MarketEngine } = MoveMarket.Market;
  const { Portfolio } = MoveMarket.Portfolio;
  const { createBoardPair, isWalkable } = MoveMarket.Boards;
  const { findOptimalPath, checkLiquidity } = MoveMarket.Pathfinding;
  const { AIPlayer } = MoveMarket.AI;

  class GameController {
    constructor(onChange = null) {
      this.onChange = onChange;
      this.config = { ...DEFAULT_CONFIG };
      this.state = null;
      this._aiTimer = null;
      this._rtTimer = null;
      this._clockTimer = null;
      this._eventTimer = null;
      this.listeners = new Set();
      if (typeof onChange === 'function') this.listeners.add(onChange);
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit(eventType = 'update', payload = null) {
      for (const fn of this.listeners) {
        try {
          fn(this.state, eventType, payload);
        } catch (err) {
          console.error('[MoveMarket] Listener error:', err);
        }
      }
    }

    stopTimers() {
      if (this._aiTimer) {
        clearTimeout(this._aiTimer);
        this._aiTimer = null;
      }
      if (this._rtTimer) {
        clearInterval(this._rtTimer);
        this._rtTimer = null;
      }
      if (this._clockTimer) {
        clearInterval(this._clockTimer);
        this._clockTimer = null;
      }
      if (this._eventTimer) {
        clearInterval(this._eventTimer);
        this._eventTimer = null;
      }
    }

    startNewGame(overrides = {}) {
      this.stopTimers();
      this.config = { ...DEFAULT_CONFIG, ...this.config, ...overrides };
      const cfg = this.config;
      const seed = hashSeed(cfg.seed ?? Date.now());
      const rng = createRNG(seed);

      const boardPair = createBoardPair(cfg.mapPreset, seed);
      const market = new MarketEngine({
        elasticity: cfg.elasticity,
        minPrice: cfg.minPrice,
        maxPrice: cfg.maxPrice,
        rng,
      });

      const isP1AI = cfg.mode === MODES.DEMO;
      const isP2AI = cfg.mode === MODES.VS_AI || cfg.mode === MODES.DEMO;

      const aiP1Meta = AI_LEVELS[cfg.aiLevelP1] || AI_LEVELS.hai;
      const aiP2Meta = AI_LEVELS[cfg.aiLevel] || AI_LEVELS.broker;

      const p1 = {
        id: 'p1',
        name: isP1AI ? `KI-${aiP1Meta.name}` : cfg.mode === MODES.HOTSEAT ? 'Spieler 1' : 'Du',
        color: '#22d3ee',
        isAI: isP1AI,
        ai: isP1AI ? new AIPlayer(aiP1Meta.id) : null,
        board: boardPair.p1,
        pos: { ...boardPair.p1.start },
        portfolio: new Portfolio(cfg.startingCash),
        tradesThisTurn: 0,
        movedThisTurn: false,
        lastThought: isP1AI ? 'Analysiert Eröffnungskurse…' : '',
        status: 'active', // active | insolvent | won
        trail: [{ ...boardPair.p1.start }],
      };

      const p2 = {
        id: 'p2',
        name: isP2AI ? `KI-${aiP2Meta.name}` : 'Spieler 2',
        color: '#fb7185',
        isAI: isP2AI,
        ai: isP2AI ? new AIPlayer(aiP2Meta.id) : null,
        board: boardPair.p2,
        pos: { ...boardPair.p2.start },
        portfolio: new Portfolio(cfg.startingCash),
        tradesThisTurn: 0,
        movedThisTurn: false,
        lastThought: isP2AI ? 'Beobachtet Liquidität & Preise…' : '',
        status: 'active',
        trail: [{ ...boardPair.p2.start }],
      };

      this.state = {
        phase: 'playing', // playing | paused | gameover
        mode: cfg.mode,
        config: { ...cfg },
        seed: boardPair.seed,
        mapPreset: boardPair.presetId,
        rng,
        market,
        players: { p1, p2 },
        activePlayerId: 'p1',
        turnNumber: 1,
        elapsedSec: 0,
        winnerId: null,
        winReason: '',
        ticker: [
          {
            id: `init_${Date.now()}`,
            text: `🔔 Börsenglocke! ${p1.name} vs. ${p2.name} starten mit je ${formatEUR(cfg.startingCash)} – Ziel erreichen!`,
            severity: 'info',
          },
        ],
        lastFX: null, // visual micro-effect descriptor for UI
      };

      market.recordNetWorth(
        1,
        p1.portfolio.getNetWorth(market),
        p2.portfolio.getNetWorth(market),
        p1.portfolio.cash,
        p2.portfolio.cash
      );

      this._startRuntimeLoops();
      this.emit('new_game');

      if (this.isTurnBased() && this.getActivePlayer().isAI) {
        this._scheduleAITurn();
      }
      return this.state;
    }

    isTurnBased() {
      return this.state && this.state.mode !== MODES.REALTIME;
    }

    getPlayer(id) {
      return this.state ? this.state.players[id] : null;
    }

    getOpponent(id) {
      if (!this.state) return null;
      return id === 'p1' ? this.state.players.p2 : this.state.players.p1;
    }

    getActivePlayer() {
      return this.state ? this.state.players[this.state.activePlayerId] : null;
    }

    _startRuntimeLoops() {
      // Elapsed match clock
      this._clockTimer = setInterval(() => {
        if (!this.state || this.state.phase !== 'playing') return;
        this.state.elapsedSec += 1;
        this.emit('tick');
      }, 1000);

      // Real-time mode loops
      if (this.state.mode === MODES.REALTIME) {
        this._rtTimer = setInterval(() => {
          if (!this.state || this.state.phase !== 'playing') return;
          this.state.market.stepDecay();
          const p2 = this.state.players.p2;
          if (p2.isAI) {
            this._runRealTimeAIStep(p2);
          }
          this._recordNetWorth();
          this.emit('rt_tick');
        }, this.config.realtimeAiIntervalMs);

        if (this.config.eventsEnabled) {
          this._eventTimer = setInterval(() => {
            if (!this.state || this.state.phase !== 'playing') return;
            this._fireMarketEvent();
          }, 14000);
        }
      }
    }

    togglePause() {
      if (!this.state || this.state.phase === 'gameover') return;
      this.state.phase = this.state.phase === 'paused' ? 'playing' : 'paused';
      if (this.state.phase === 'playing' && this.isTurnBased() && this.getActivePlayer().isAI) {
        this._scheduleAITurn();
      }
      this.emit('pause');
    }

    pushTicker(text, severity = 'info') {
      if (!this.state) return;
      this.state.ticker.unshift({
        id: `tk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        severity,
      });
      if (this.state.ticker.length > 24) this.state.ticker.pop();
    }

    _fireMarketEvent() {
      const { market, rng, players } = this.state;
      const evt = market.triggerRandomEvent(rng, (amount) => {
        players.p1.portfolio.addCash(amount, 'dividend');
        players.p2.portfolio.addCash(amount, 'dividend');
      });
      this.pushTicker(evt.text, evt.severity === 'good' ? 'good' : 'warn');
      this.state.lastFX = { type: 'event', text: evt.title, icon: evt.icon, dir: evt.dir, ts: Date.now() };
      this.emit('market_event', evt);
    }

    _recordNetWorth() {
      const { market, players, turnNumber } = this.state;
      market.recordNetWorth(
        turnNumber,
        players.p1.portfolio.getNetWorth(market),
        players.p2.portfolio.getNetWorth(market),
        players.p1.portfolio.cash,
        players.p2.portfolio.cash
      );
    }

    _canAct(playerId, requireHumanTurn = false) {
      if (!this.state || this.state.phase !== 'playing') return { ok: false, reason: 'Spiel pausiert oder beendet.' };
      const player = this.getPlayer(playerId);
      if (!player) return { ok: false, reason: 'Ungültiger Spieler.' };
      if (this.isTurnBased() && this.state.activePlayerId !== playerId) {
        return { ok: false, reason: 'Du bist gerade nicht am Zug.' };
      }
      if (requireHumanTurn && player.isAI) {
        return { ok: false, reason: 'Die KI ist am Zug.' };
      }
      return { ok: true, player };
    }

    /**
     * Buy direction tokens into player's inventory (Depot).
     */
    buyToken(playerId, dir, qty = 1, options = {}) {
      const guard = this._canAct(playerId, !options.internal);
      if (!guard.ok) return guard;
      const player = guard.player;
      const { market, config } = this.state;

      if (!DIRS.includes(dir)) return { ok: false, reason: 'Ungültige Richtung.' };
      if (this.isTurnBased() && !options.ignoreTradeCap && player.tradesThisTurn >= config.maxTradesPerTurn) {
        return { ok: false, reason: `Max. ${config.maxTradesPerTurn} Handelsaktionen pro Runde erreicht.` };
      }

      const currentQty = player.portfolio.getQty(dir);
      if (currentQty + qty > config.maxStockPerDir) {
        return { ok: false, reason: `Depot-Limit (${config.maxStockPerDir}× ${DIR_META[dir].arrow}) erreicht.` };
      }

      const quote = market.quoteBuy(dir, qty);
      if (!quote.ok) return quote;
      if (player.portfolio.cash < quote.totalCost) {
        return {
          ok: false,
          reason: `Nicht genug Bargeld! Benötigt ${formatEUR(quote.totalCost)}, verfügbar ${formatEUR(player.portfolio.cash)}.`,
        };
      }

      const exec = market.executeBuy(dir, qty, player.id, player.name, options.reason || '');
      if (!exec.ok) return exec;

      player.portfolio.recordBuy(dir, qty, exec.totalCost);
      if (this.isTurnBased() && !options.ignoreTradeCap) player.tradesThisTurn += 1;

      this.pushTicker(
        `🟢 ${player.name} kauft ${qty}× ${DIR_META[dir].arrow} für ${formatEUR(exec.totalCost)} (${formatEUR(exec.avgPrice)}/Stk)`,
        'buy'
      );
      this.state.lastFX = { type: 'buy', playerId, dir, qty, amount: exec.totalCost, ts: Date.now() };
      this._recordNetWorth();
      this.emit('buy', { playerId, dir, qty, totalCost: exec.totalCost });
      return { ok: true, exec };
    }

    /**
     * Sell direction tokens from player's inventory back to the market.
     */
    sellToken(playerId, dir, qty = 1, options = {}) {
      const guard = this._canAct(playerId, !options.internal);
      if (!guard.ok) return guard;
      const player = guard.player;
      const { market, config } = this.state;

      const owned = player.portfolio.getQty(dir);
      const sellQty = Math.min(qty, owned);
      if (sellQty <= 0) return { ok: false, reason: `Keine ${DIR_META[dir].arrow}-Bewegungen im Depot.` };

      if (this.isTurnBased() && !options.ignoreTradeCap && player.tradesThisTurn >= config.maxTradesPerTurn) {
        return { ok: false, reason: `Max. ${config.maxTradesPerTurn} Handelsaktionen pro Runde erreicht.` };
      }

      const exec = market.executeSell(dir, sellQty, player.id, player.name, options.reason || '');
      if (!exec.ok) return exec;

      const pnl = player.portfolio.recordSell(dir, sellQty, exec.totalProceeds);
      if (this.isTurnBased() && !options.ignoreTradeCap) player.tradesThisTurn += 1;

      const pnlTxt = pnl >= 0 ? `+${formatEUR(pnl)}` : formatEUR(pnl);
      this.pushTicker(
        `🔴 ${player.name} verkauft ${sellQty}× ${DIR_META[dir].arrow} für ${formatEUR(exec.totalProceeds)} (P&L ${pnlTxt})`,
        pnl >= 0 ? 'good' : 'sell'
      );
      this.state.lastFX = { type: 'sell', playerId, dir, qty: sellQty, amount: exec.totalProceeds, pnl, ts: Date.now() };
      this._recordNetWorth();
      this.emit('sell', { playerId, dir, qty: sellQty, totalProceeds: exec.totalProceeds, pnl });
      return { ok: true, exec, pnl };
    }

    /**
     * Move player in `dir`. Uses inventory token if owned; otherwise auto-buys 1 token
     * from the shared market immediately! Always mints +1 opposite token into the market.
     */
    movePlayer(playerId, dir, options = {}) {
      const guard = this._canAct(playerId, !options.internal);
      if (!guard.ok) return guard;
      const player = guard.player;
      const { market } = this.state;

      if (this.isTurnBased() && player.movedThisTurn) {
        return { ok: false, reason: 'Du hast diese Runde bereits gezogen!' };
      }

      const meta = DIR_META[dir];
      const nx = player.pos.x + meta.dx;
      const ny = player.pos.y + meta.dy;
      if (!isWalkable(player.board, nx, ny)) {
        this.emit('bump', { playerId, dir });
        return { ok: false, reason: 'Dort ist eine Wand oder Spielfeldgrenze.' };
      }

      let usedStock = player.portfolio.getQty(dir) > 0;
      let autoBoughtPrice = 0;

      if (!usedStock) {
        const quote = market.quoteBuy(dir, 1);
        if (!quote.ok) return quote;
        if (player.portfolio.cash < quote.totalCost) {
          return {
            ok: false,
            reason: `Zu wenig Bargeld für ${meta.arrow} (${formatEUR(quote.totalCost)}). Verkaufe erst Depot-Tokens!`,
          };
        }
        // Auto-buy does not consume a turn trade slot — huge UX win!
        const buyRes = market.executeBuy(dir, 1, player.id, player.name, 'Sofortkauf & Zug');
        if (!buyRes.ok) return buyRes;
        player.portfolio.recordBuy(dir, 1, buyRes.totalCost);
        autoBoughtPrice = buyRes.totalCost;
      }

      // Consume token and move
      player.portfolio.consumeToken(dir, usedStock);
      player.pos = { x: nx, y: ny };
      player.trail.push({ x: nx, y: ny });
      if (player.trail.length > 30) player.trail.shift();

      // Core Economic Rule: Executing a move generates +1 opposite token back onto the market!
      const minted = market.mintOpposite(dir, player.id, player.name);

      // Process tile effects
      const tile = player.board.grid[ny][nx];
      let tileMsg = '';
      if (!tile.collected) {
        if (tile.type === TILE.COIN) {
          tile.collected = true;
          player.portfolio.addCash(tile.value, 'coin');
          tileMsg = ` 💰 +${formatEUR(tile.value)} Bonus!`;
          this.emit('coin', { playerId, value: tile.value, pos: { x: nx, y: ny } });
        } else if (tile.type === TILE.VOUCHER) {
          tile.collected = true;
          const giftDir = pick(DIRS, this.state.rng);
          player.portfolio.grantFreeToken(giftDir, market.computeMidPrice(giftDir));
          tileMsg = ` 🎟️ Gratis ${DIR_META[giftDir].arrow}!`;
          this.emit('voucher', { playerId, dir: giftDir, pos: { x: nx, y: ny } });
        } else if (tile.type === TILE.TOLL) {
          tile.collected = true;
          const paid = player.portfolio.payCash(tile.value, 'toll');
          tileMsg = ` 🚧 Maut -${formatEUR(paid)}!`;
          this.emit('toll', { playerId, value: paid, pos: { x: nx, y: ny } });
        }
      }

      const costNote = usedStock ? 'aus Depot' : `gekauft für ${formatEUR(autoBoughtPrice)}`;
      this.pushTicker(
        `👟 ${player.name} zieht ${meta.arrow} (${costNote}) → +1 ${DIR_META[minted.oppositeDir].arrow} im Markt${tileMsg}`,
        'move'
      );

      this.state.lastFX = {
        type: 'move',
        playerId,
        dir,
        oppositeDir: minted.oppositeDir,
        usedStock,
        price: autoBoughtPrice,
        pos: { x: nx, y: ny },
        ts: Date.now(),
      };

      if (this.isTurnBased()) {
        player.movedThisTurn = true;
      }

      this._recordNetWorth();

      // Check victory condition!
      if (nx === player.board.goal.x && ny === player.board.goal.y) {
        this._finishGame(player.id, `Ziel in ${player.portfolio.stats.stepsTaken} Zügen erreicht!`);
        return { ok: true, won: true, minted };
      }

      this.emit('move', { playerId, dir, nx, ny, usedStock, autoBoughtPrice, minted });

      // In turn-based mode, auto-advance turn cleanly after moving (unless player has trades left? Wait: auto-advance keeps the pace super crisp!)
      if (this.isTurnBased() && !options.keepTurn) {
        this.endTurn(playerId, { internal: true });
      }
      return { ok: true, won: false, minted };
    }

    /**
     * Optional Bailout / Notkredit when a player runs out of cash
     */
    takeBailout(playerId, options = {}) {
      const guard = this._canAct(playerId, !options.internal);
      if (!guard.ok) return guard;
      const player = guard.player;
      if (!this.state.config.bailoutEnabled) {
        return { ok: false, reason: 'Notkredit ist in dieser Partie deaktiviert.' };
      }
      if (player.portfolio.bailoutCount >= 1) {
        return { ok: false, reason: 'Notkredit bereits einmal beansprucht!' };
      }
      player.portfolio.applyBailout(25, 0.2);
      this.pushTicker(`🏦 ${player.name} zieht Notkredit (+25,00 € Cash, 30,00 € Schuld).`, 'warn');
      this._recordNetWorth();
      this.emit('bailout', { playerId });
      return { ok: true };
    }

    /**
     * Ends active player's turn, runs decay & market events, checks insolvency,
     * and schedules AI turn if applicable.
     */
    endTurn(playerId, options = {}) {
      if (!this.state || this.state.phase !== 'playing' || !this.isTurnBased()) return { ok: false };
      if (!options.internal && this.state.activePlayerId !== playerId) return { ok: false };

      const current = this.getPlayer(this.state.activePlayerId);
      current.tradesThisTurn = 0;
      current.movedThisTurn = false;

      const nextId = this.state.activePlayerId === 'p1' ? 'p2' : 'p1';
      this.state.activePlayerId = nextId;

      // Full round completed when returning to p1
      if (nextId === 'p1') {
        this.state.turnNumber += 1;
        this.state.market.stepDecay();

        if (
          this.state.config.eventsEnabled &&
          this.state.turnNumber > 1 &&
          this.state.turnNumber % this.state.config.eventIntervalTurns === 0
        ) {
          this._fireMarketEvent();
        }
      }

      const nextPlayer = this.getPlayer(nextId);
      nextPlayer.tradesThisTurn = 0;
      nextPlayer.movedThisTurn = false;

      // Insolvency check for nextPlayer
      const liq = checkLiquidity(nextPlayer.board, nextPlayer.pos, this.state.market, nextPlayer.portfolio);
      if (liq.isInsolvent) {
        if (this.state.config.bailoutEnabled && nextPlayer.portfolio.bailoutCount < 1) {
          this.pushTicker(`🚨 Liquiditätsengpass bei ${nextPlayer.name}! Notkredit (25 €) verfügbar.`, 'warn');
        } else {
          const opp = this.getOpponent(nextId);
          nextPlayer.status = 'insolvent';
          this._finishGame(opp.id, `${nextPlayer.name} ist zahlungsunfähig (insolvent)!`);
          return { ok: true, gameover: true };
        }
      }

      this._recordNetWorth();
      this.emit('turn_change', { activePlayerId: nextId, turnNumber: this.state.turnNumber });

      if (nextPlayer.isAI && this.state.phase === 'playing') {
        this._scheduleAITurn();
      }
      return { ok: true };
    }

    _scheduleAITurn() {
      if (this._aiTimer) clearTimeout(this._aiTimer);
      const active = this.getActivePlayer();
      if (!active || !active.isAI || this.state.phase !== 'playing') return;

      const delay = this.state.mode === MODES.DEMO
        ? Math.min(520, active.ai.level.thinkDelayMs)
        : active.ai.level.thinkDelayMs;

      this._aiTimer = setTimeout(() => {
        if (!this.state || this.state.phase !== 'playing') return;
        if (this.state.activePlayerId !== active.id) return;
        this._executeAITurn(active);
      }, delay);
    }

    _executeAITurn(aiPlayer) {
      const opp = this.getOpponent(aiPlayer.id);
      const plan = aiPlayer.ai.planTurn(
        aiPlayer,
        opp,
        this.state.market,
        this.state.config.maxTradesPerTurn,
        this.state.config.maxStockPerDir
      );
      aiPlayer.lastThought = plan.thought;

      for (const tr of plan.trades) {
        if (this.state.phase !== 'playing') return;
        if (tr.side === 'buy') {
          this.buyToken(aiPlayer.id, tr.dir, tr.qty, { internal: true, reason: tr.reason });
        } else {
          this.sellToken(aiPlayer.id, tr.dir, tr.qty, { internal: true, reason: tr.reason });
        }
      }

      if (this.state.phase !== 'playing') return;

      if (plan.moveDir) {
        const res = this.movePlayer(aiPlayer.id, plan.moveDir, { internal: true });
        if (!res.ok) {
          // Try emergency bailout if available
          if (this.state.config.bailoutEnabled && aiPlayer.portfolio.bailoutCount < 1) {
            this.takeBailout(aiPlayer.id, { internal: true });
            this.movePlayer(aiPlayer.id, plan.moveDir, { internal: true });
          } else {
            this._finishGame(opp.id, `${aiPlayer.name} ist zahlungsunfähig (insolvent)!`);
          }
        }
      } else {
        // Attempt bailout or declare insolvency
        if (this.state.config.bailoutEnabled && aiPlayer.portfolio.bailoutCount < 1) {
          this.takeBailout(aiPlayer.id, { internal: true });
          this.endTurn(aiPlayer.id, { internal: true });
        } else {
          aiPlayer.status = 'insolvent';
          this._finishGame(opp.id, `${aiPlayer.name} ist zahlungsunfähig (insolvent)!`);
        }
      }
    }

    _runRealTimeAIStep(aiPlayer) {
      const opp = this.getOpponent(aiPlayer.id);
      const plan = aiPlayer.ai.planTurn(aiPlayer, opp, this.state.market, 2, this.state.config.maxStockPerDir);
      aiPlayer.lastThought = plan.thought;
      if (plan.trades.length > 0) {
        const tr = plan.trades[0];
        if (tr.side === 'buy') this.buyToken(aiPlayer.id, tr.dir, tr.qty, { internal: true, reason: tr.reason });
        else this.sellToken(aiPlayer.id, tr.dir, tr.qty, { internal: true, reason: tr.reason });
      }
      if (plan.moveDir && this.state.phase === 'playing') {
        const res = this.movePlayer(aiPlayer.id, plan.moveDir, { internal: true, keepTurn: true });
        if (!res.ok) {
          const liq = checkLiquidity(aiPlayer.board, aiPlayer.pos, this.state.market, aiPlayer.portfolio);
          if (liq.isInsolvent) {
            if (this.state.config.bailoutEnabled && aiPlayer.portfolio.bailoutCount < 1) {
              this.takeBailout(aiPlayer.id, { internal: true });
            } else {
              aiPlayer.status = 'insolvent';
              this._finishGame(opp.id, `${aiPlayer.name} ist zahlungsunfähig (insolvent)!`);
            }
          }
        }
      }
    }

    _finishGame(winnerId, reason) {
      this.stopTimers();
      this.state.phase = 'gameover';
      this.state.winnerId = winnerId;
      this.state.winReason = reason;
      this.state.players[winnerId].status = 'won';
      this._recordNetWorth();
      const winner = this.getPlayer(winnerId);
      this.pushTicker(`🏆 SPIELENDE: ${winner.name} gewinnt! (${reason})`, 'good');
      this.emit('gameover', { winnerId, reason });
    }

    getHintPath(playerId) {
      if (!this.state) return null;
      const p = this.getPlayer(playerId);
      return findOptimalPath(p.board, p.pos, this.state.market, p.portfolio, { detourWeight: 1.0 });
    }
  }

  MoveMarket.Engine = {
    GameController,
  };
})(typeof window !== 'undefined' ? window : globalThis);
