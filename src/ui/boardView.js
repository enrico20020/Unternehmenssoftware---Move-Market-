/* ==========================================================================
   MOVE MARKET – Person 3: Interactive 2D Board Renderer
   Renders each player's grid board with animated pawn, trail, special tiles,
   clickable adjacent move hints, cost badges, and optimal Dijkstra overlay.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIR_META, TILE } = MoveMarket.Constants;
  const { formatEURShort } = MoveMarket.Utils;
  const { getAdjacentMoves } = MoveMarket.Boards;

  function renderBoard(container, player, state, options = {}) {
    if (!container || !player || !state) return;
    const { board, pos, portfolio, trail } = player;
    const { market } = state;
    const interactive = Boolean(options.interactive);
    const hintPath = options.showHint ? options.hintPath : null;
    const onCellClick = options.onCellClick || null;

    // Rebuild grid cells only when board dimensions or seed change
    const boardSig = `${state.seed}_${player.id}_${board.width}x${board.height}`;
    if (container.dataset.boardSig !== boardSig) {
      container.dataset.boardSig = boardSig;
      container.style.setProperty('--grid-cols', board.width);
      container.style.setProperty('--grid-rows', board.height);
      container.innerHTML = '';

      const gridEl = document.createElement('div');
      gridEl.className = 'board-grid';
      for (let y = 0; y < board.height; y++) {
        for (let x = 0; x < board.width; x++) {
          const cell = document.createElement('div');
          cell.className = 'board-cell';
          cell.dataset.x = x;
          cell.dataset.y = y;
          gridEl.appendChild(cell);
        }
      }
      container.appendChild(gridEl);

      // Animated pawn overlay element
      const pawn = document.createElement('div');
      pawn.className = `board-pawn pawn-${player.id}`;
      pawn.innerHTML = `<span class="pawn-core">${player.id === 'p1' ? 'P1' : player.isAI ? 'KI' : 'P2'}</span>`;
      container.appendChild(pawn);
    }

    const adjMap = new Map();
    if (interactive) {
      for (const m of getAdjacentMoves(board, pos)) {
        adjMap.set(`${m.x},${m.y}`, m);
      }
    }

    const trailSet = new Set(trail.slice(-10).map((t) => `${t.x},${t.y}`));
    const hintSet = new Map();
    if (hintPath && hintPath.found) {
      hintPath.steps.forEach((s, idx) => {
        hintSet.set(`${s.x},${s.y}`, { step: idx + 1, dir: s.dir });
      });
    }

    const cells = container.querySelectorAll('.board-cell');
    cells.forEach((cell) => {
      const x = Number(cell.dataset.x);
      const y = Number(cell.dataset.y);
      const key = `${x},${y}`;
      const tile = board.grid[y][x];
      const adj = adjMap.get(key);
      const hint = hintSet.get(key);

      cell.className = 'board-cell';
      cell.onclick = null;
      cell.title = '';

      let inner = '';
      if (tile.type === TILE.WALL) {
        cell.classList.add('cell-wall');
      } else if (tile.type === TILE.START) {
        cell.classList.add('cell-start');
        inner += '<span class="cell-glyph glyph-start">S</span>';
      } else if (tile.type === TILE.GOAL) {
        cell.classList.add('cell-goal');
        inner += '<span class="cell-glyph glyph-goal">🏁</span>';
      } else if (tile.type === TILE.COIN && !tile.collected) {
        cell.classList.add('cell-coin');
        inner += `<span class="cell-glyph glyph-coin">+${tile.value}€</span>`;
      } else if (tile.type === TILE.VOUCHER && !tile.collected) {
        cell.classList.add('cell-voucher');
        inner += '<span class="cell-glyph glyph-voucher">🎟️</span>';
      } else if (tile.type === TILE.TOLL && !tile.collected) {
        cell.classList.add('cell-toll');
        inner += `<span class="cell-glyph glyph-toll">-${tile.value}€</span>`;
      }

      if (trailSet.has(key) && tile.type !== TILE.WALL && !(x === pos.x && y === pos.y)) {
        cell.classList.add(player.id === 'p1' ? 'cell-trail-p1' : 'cell-trail-p2');
      }

      if (hint && tile.type !== TILE.GOAL) {
        cell.classList.add('cell-hint');
        if (!inner) {
          inner += `<span class="hint-arrow" style="color:${DIR_META[hint.dir].color}">${DIR_META[hint.dir].symbol}</span>`;
        }
      }

      if (adj) {
        const meta = DIR_META[adj.dir];
        const owned = portfolio.getQty(adj.dir) > 0;
        const ask = market.getAskPrice(adj.dir);
        const inStock = market.assets[adj.dir].stock > 0;
        const affordable = owned || (inStock && portfolio.cash >= ask);

        cell.classList.add('cell-adjacent');
        cell.classList.add(affordable ? 'cell-affordable' : 'cell-locked');
        if (owned) cell.classList.add('cell-owned');

        const badgeText = owned ? 'DEPOT' : !inStock ? 'LEER' : formatEURShort(ask);
        inner += `<span class="move-badge" style="--dir-color:${meta.color}">${meta.symbol} ${badgeText}</span>`;
        cell.title = owned
          ? `${meta.label} laufen (Token im Depot – kostenlos)`
          : !inStock
          ? `${meta.label}: Markt ist leergekauft!`
          : `${meta.label} kaufen & laufen für ${formatEURShort(ask)}`;

        if (onCellClick) {
          cell.onclick = () => onCellClick(adj.dir);
        }
      }

      cell.innerHTML = inner;
    });

    // Smoothly position animated pawn using percentage coordinates
    const pawn = container.querySelector('.board-pawn');
    if (pawn) {
      const cw = 100 / board.width;
      const ch = 100 / board.height;
      pawn.style.width = `${cw}%`;
      pawn.style.height = `${ch}%`;
      pawn.style.left = `${pos.x * cw}%`;
      pawn.style.top = `${pos.y * ch}%`;
      const core = pawn.querySelector('.pawn-core');
      if (core) core.textContent = player.id === 'p1' ? 'P1' : player.isAI ? 'KI' : 'P2';
      pawn.classList.toggle('pawn-won', player.status === 'won');
      pawn.classList.toggle('pawn-insolvent', player.status === 'insolvent');
    }
  }

  /**
   * Brief floating pop badge inside board container (e.g., "+10 €", "→ +1 ⬅️")
   */
  function spawnBoardToast(container, pos, board, text, kind = 'info') {
    if (!container || !pos || !board) return;
    const el = document.createElement('div');
    el.className = `board-float float-${kind}`;
    el.textContent = text;
    el.style.left = `${((pos.x + 0.5) / board.width) * 100}%`;
    el.style.top = `${((pos.y + 0.25) / board.height) * 100}%`;
    container.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  MoveMarket.BoardView = {
    renderBoard,
    spawnBoardToast,
  };
})(typeof window !== 'undefined' ? window : globalThis);
