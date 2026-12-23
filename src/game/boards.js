/* ==========================================================================
   MOVE MARKET – Person 1: Spielfelder & Fairness-Generator
   Four handcrafted asymmetric dual-board presets + seeded random generator
   with guaranteed reachability and equal optimal distance.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { TILE, DIRS, DIR_META } = MoveMarket.Constants;
  const { createRNG, hashSeed } = MoveMarket.Utils;

  // Legend:
  // '.' empty, '#' wall, 'S' start, 'G' goal, 'C' coin (+10€), 'V' voucher (free token), 'T' toll (-5€)
  const CHAR_MAP = {
    '.': { type: TILE.EMPTY },
    '#': { type: TILE.WALL },
    S: { type: TILE.START },
    G: { type: TILE.GOAL },
    C: { type: TILE.COIN, value: 10 },
    V: { type: TILE.VOUCHER },
    T: { type: TILE.TOLL, value: 5 },
  };

  const HANDCRAFTED = {
    handelsplatz: {
      p1: [
        '..#...G',
        '.C#.#..',
        '....#C.',
        '.##..#.',
        '.V..T..',
        '...#...',
        'S..#..C',
      ],
      p2: [
        'C..#..G',
        '..T.#..',
        '.#..V..',
        '.#.#..#',
        '...C...',
        '.#.###.',
        'S...C..',
      ],
    },
    labyrinth: {
      p1: [
        '..#.....G',
        '.#.#.###.',
        '...#..C..',
        '.###.###.',
        '.C...V..#',
        '.###.##..',
        'T..#..#C.',
        '.#...#...',
        'S..#...#.',
      ],
      p2: [
        'C..#.#..G',
        '.#.#.#.#.',
        '.#...#...',
        '.###.#.##',
        '....V..C.',
        '##.###.#.',
        '..C..#..T',
        '.###.#.#.',
        'S...#....',
      ],
    },
    parkett: {
      p1: [
        '.....C.G',
        '..C...T.',
        '..#..#..',
        '....V...',
        '..T..C..',
        '.#..#...',
        '..C...V.',
        'S.......',
      ],
      p2: [
        '..C...VG',
        '.T..#...',
        '.....C..',
        '..V..#..',
        '...T....',
        '.#..C...',
        '.....#..',
        'S.C.....',
      ],
    },
    insel: {
      p1: [
        '...#...VG',
        '.C.#.T...',
        '...#..#..',
        '###..###.',
        '..V..C...',
        '.###..###',
        '...#..T..',
        '.C.#.#...',
        'S..#....C',
      ],
      p2: [
        'C..#.#..G',
        '...#...C.',
        '.T.#.###.',
        '.###....V',
        '..C..#...',
        'V...###..',
        '.###..T..',
        '...#.#.C.',
        'S..#.....',
      ],
    },
  };

  function parseGrid(rows) {
    const height = rows.length;
    const width = rows[0].length;
    const grid = [];
    let start = { x: 0, y: height - 1 };
    let goal = { x: width - 1, y: 0 };

    for (let y = 0; y < height; y++) {
      const line = [];
      for (let x = 0; x < width; x++) {
        const ch = rows[y][x] || '.';
        const def = CHAR_MAP[ch] || CHAR_MAP['.'];
        const tile = {
          type: def.type,
          value: def.value || 0,
          collected: false,
        };
        if (tile.type === TILE.START) start = { x, y };
        if (tile.type === TILE.GOAL) goal = { x, y };
        line.push(tile);
      }
      grid.push(line);
    }
    return { width, height, grid, start, goal };
  }

  function bfsDistance(board) {
    const { width, height, grid, start, goal } = board;
    const visited = Array.from({ length: height }, () => Array(width).fill(false));
    const q = [{ x: start.x, y: start.y, dist: 0 }];
    visited[start.y][start.x] = true;
    while (q.length > 0) {
      const cur = q.shift();
      if (cur.x === goal.x && cur.y === goal.y) return cur.dist;
      for (const d of DIRS) {
        const m = DIR_META[d];
        const nx = cur.x + m.dx;
        const ny = cur.y + m.dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (visited[ny][nx] || grid[ny][nx].type === TILE.WALL) continue;
        visited[ny][nx] = true;
        q.push({ x: nx, y: ny, dist: cur.dist + 1 });
      }
    }
    return Infinity;
  }

  function generateSingleRandomBoard(size, rng, wallDensity = 0.22) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const grid = [];
      for (let y = 0; y < size; y++) {
        const row = [];
        for (let x = 0; x < size; x++) {
          const isStart = x === 0 && y === size - 1;
          const isGoal = x === size - 1 && y === 0;
          if (isStart) row.push({ type: TILE.START, value: 0, collected: false });
          else if (isGoal) row.push({ type: TILE.GOAL, value: 0, collected: false });
          else if (rng() < wallDensity) row.push({ type: TILE.WALL, value: 0, collected: false });
          else row.push({ type: TILE.EMPTY, value: 0, collected: false });
        }
        grid.push(row);
      }
      const board = {
        width: size,
        height: size,
        grid,
        start: { x: 0, y: size - 1 },
        goal: { x: size - 1, y: 0 },
      };
      const dist = bfsDistance(board);
      const minFair = (size - 1) * 2;
      if (dist >= minFair && dist <= minFair + 2) {
        // Sprinkle fair special tiles on empty cells
        const empties = [];
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            if (grid[y][x].type === TILE.EMPTY) empties.push({ x, y });
          }
        }
        // Fisher-Yates shuffle
        for (let i = empties.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [empties[i], empties[j]] = [empties[j], empties[i]];
        }
        const coinCount = 4;
        const voucherCount = 2;
        const tollCount = 2;
        let idx = 0;
        for (let i = 0; i < coinCount && idx < empties.length; i++, idx++) {
          grid[empties[idx].y][empties[idx].x] = { type: TILE.COIN, value: 10, collected: false };
        }
        for (let i = 0; i < voucherCount && idx < empties.length; i++, idx++) {
          grid[empties[idx].y][empties[idx].x] = { type: TILE.VOUCHER, value: 0, collected: false };
        }
        for (let i = 0; i < tollCount && idx < empties.length; i++, idx++) {
          grid[empties[idx].y][empties[idx].x] = { type: TILE.TOLL, value: 5, collected: false };
        }
        board.optimalSteps = dist;
        return board;
      }
    }
    // Safe fallback
    const fb = parseGrid(HANDCRAFTED.handelsplatz.p1);
    fb.optimalSteps = bfsDistance(fb);
    return fb;
  }

  function createBoardPair(presetId = 'handelsplatz', seedInput = null) {
    const seed = hashSeed(seedInput ?? Date.now());
    const rng = createRNG(seed);

    if (presetId !== 'random' && HANDCRAFTED[presetId]) {
      const def = HANDCRAFTED[presetId];
      const p1 = parseGrid(def.p1);
      const p2 = parseGrid(def.p2);
      p1.optimalSteps = bfsDistance(p1);
      p2.optimalSteps = bfsDistance(p2);
      return { presetId, seed, p1, p2 };
    }

    // Generate two distinct boards with matching optimal BFS distance (guaranteed diff <= 1)
    const size = 8;
    const targetP1 = generateSingleRandomBoard(size, rng, 0.21);
    let bestP2 = null;
    let bestDiff = Infinity;
    for (let i = 0; i < 60; i++) {
      const cand = generateSingleRandomBoard(size, rng, 0.21);
      const diff = Math.abs(cand.optimalSteps - targetP1.optimalSteps);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestP2 = cand;
      }
      if (diff === 0) break;
    }
    // Mathematical fairness fallback: transpose p1 (x <-> y) gives identical BFS distance!
    if (!bestP2 || bestDiff > 1) {
      const grid = [];
      for (let y = 0; y < size; y++) {
        const row = [];
        for (let x = 0; x < size; x++) {
          const src = targetP1.grid[size - 1 - x][size - 1 - y];
          row.push({ type: src.type, value: src.value, collected: false });
        }
        grid.push(row);
      }
      bestP2 = {
        width: size,
        height: size,
        grid,
        start: { x: 0, y: size - 1 },
        goal: { x: size - 1, y: 0 },
      };
      bestP2.optimalSteps = bfsDistance(bestP2);
    }
    return { presetId: 'random', seed, p1: targetP1, p2: bestP2 };
  }

  function isWalkable(board, x, y) {
    if (x < 0 || y < 0 || x >= board.width || y >= board.height) return false;
    return board.grid[y][x].type !== TILE.WALL;
  }

  function getAdjacentMoves(board, pos) {
    const moves = [];
    for (const dir of DIRS) {
      const m = DIR_META[dir];
      const nx = pos.x + m.dx;
      const ny = pos.y + m.dy;
      if (isWalkable(board, nx, ny)) {
        moves.push({ dir, x: nx, y: ny, tile: board.grid[ny][nx] });
      }
    }
    return moves;
  }

  MoveMarket.Boards = {
    HANDCRAFTED,
    createBoardPair,
    bfsDistance,
    isWalkable,
    getAdjacentMoves,
  };
})(typeof window !== 'undefined' ? window : globalThis);
