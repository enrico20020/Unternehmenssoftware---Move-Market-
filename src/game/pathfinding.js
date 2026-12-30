/* ==========================================================================
   MOVE MARKET – Person 1: Pfadfindung (BFS & Preis-gewichteter Dijkstra)
   Computes optimal euro-cost route considering live Ask prices, owned
   inventory tokens, bonus coins, vouchers, and toll tiles.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS, DIR_META, TILE } = MoveMarket.Constants;
  const { roundMoney } = MoveMarket.Utils;
  const { isWalkable, getAdjacentMoves } = MoveMarket.Boards;

  /**
   * Computes the cheapest path from pos to board.goal using Dijkstra.
   * Respects player's owned inventory tokens (treated as 0 marginal cash cost
   * when consumed along the path) and tile bonuses/tolls.
   */
  function findOptimalPath(board, pos, market, portfolio = null, options = {}) {
    const detourWeight = options.detourWeight ?? 1.0;
    const includeTileValue = options.includeTileValue ?? true;
    const { width, height, grid, goal } = board;

    const askPrices = {};
    const inv = {};
    for (const d of DIRS) {
      askPrices[d] = market ? market.getAskPrice(d) : DIR_META[d].basePrice;
      inv[d] = portfolio ? portfolio.getQty(d) : 0;
    }

    // Track unweighted average market cost for detourWeight blending
    const avgAsk = DIRS.reduce((s, d) => s + askPrices[d], 0) / DIRS.length;

    const key = (x, y) => `${x},${y}`;
    const dist = new Map();
    const prev = new Map();
    const cashCostMap = new Map();
    const visited = new Set();

    const startKey = key(pos.x, pos.y);
    dist.set(startKey, 0);
    cashCostMap.set(startKey, 0);

    // Simple priority list (board is small, <= 12x12)
    const open = [{ x: pos.x, y: pos.y, g: 0, used: { up: 0, down: 0, left: 0, right: 0 } }];

    while (open.length > 0) {
      open.sort((a, b) => a.g - b.g);
      const cur = open.shift();
      const ck = key(cur.x, cur.y);
      if (visited.has(ck)) continue;
      visited.add(ck);

      if (cur.x === goal.x && cur.y === goal.y) {
        // Reconstruct path
        const steps = [];
        let k = ck;
        while (k !== startKey) {
          const p = prev.get(k);
          steps.unshift({ x: p.toX, y: p.toY, dir: p.dir, edgeCost: p.edgeCost, cashCost: p.cashCost });
          k = p.fromKey;
        }
        const dirCounts = { up: 0, down: 0, left: 0, right: 0 };
        let estimatedCashNeeded = 0;
        let grossMarketValue = 0;
        for (const s of steps) {
          dirCounts[s.dir] += 1;
          grossMarketValue += askPrices[s.dir];
          estimatedCashNeeded += s.cashCost;
        }
        return {
          found: true,
          steps,
          length: steps.length,
          dirCounts,
          grossMarketValue: roundMoney(grossMarketValue),
          estimatedCashNeeded: roundMoney(Math.max(0, estimatedCashNeeded)),
        };
      }

      for (const dir of DIRS) {
        const m = DIR_META[dir];
        const nx = cur.x + m.dx;
        const ny = cur.y + m.dy;
        if (!isWalkable(board, nx, ny)) continue;
        const nk = key(nx, ny);
        if (visited.has(nk)) continue;

        const tile = grid[ny][nx];
        const hasOwned = cur.used[dir] < inv[dir];
        // Blend between shortest-path cost (avgAsk) and real dynamic market price
        const marketEdge = askPrices[dir];
        let stepPrice = avgAsk + (marketEdge - avgAsk) * detourWeight;
        let cashStep = hasOwned ? 0 : marketEdge;

        // If the token is already owned, treat its marginal routing cost as very small (0.25€)
        if (hasOwned) {
          stepPrice = 0.25;
        }

        if (includeTileValue && !tile.collected) {
          if (tile.type === TILE.COIN) {
            stepPrice = Math.max(0.05, stepPrice - Math.min(stepPrice - 0.05, tile.value * 0.55));
            cashStep = cashStep - tile.value * 0.4;
          } else if (tile.type === TILE.VOUCHER) {
            stepPrice = Math.max(0.05, stepPrice - avgAsk * 0.65);
          } else if (tile.type === TILE.TOLL) {
            stepPrice += tile.value * detourWeight;
            cashStep += tile.value;
          }
        }

        const ng = cur.g + stepPrice;
        if (!dist.has(nk) || ng < dist.get(nk)) {
          dist.set(nk, ng);
          const prevCash = cashCostMap.get(ck) || 0;
          cashCostMap.set(nk, prevCash + cashStep);
          prev.set(nk, {
            fromKey: ck,
            toX: nx,
            toY: ny,
            dir,
            edgeCost: roundMoney(stepPrice),
            cashCost: roundMoney(cashStep),
          });
          const nextUsed = { ...cur.used };
          if (hasOwned) nextUsed[dir] += 1;
          open.push({ x: nx, y: ny, g: ng, used: nextUsed });
        }
      }
    }

    return {
      found: false,
      steps: [],
      length: Infinity,
      dirCounts: { up: 0, down: 0, left: 0, right: 0 },
      grossMarketValue: Infinity,
      estimatedCashNeeded: Infinity,
    };
  }

  /**
   * Checks whether a player can legally execute ANY adjacent move right now,
   * either using an owned token, cash, or after liquidating inventory tokens.
   */
  function checkLiquidity(board, pos, market, portfolio) {
    const adj = getAdjacentMoves(board, pos);
    const totalLiquidationCash = roundMoney(portfolio.cash + portfolio.getInventoryValue(market));
    let cheapestBuyable = Infinity;
    let canMoveImmediately = false;
    let canAffordAfterSell = false;
    let anyStockAvailable = false;

    for (const move of adj) {
      const owned = portfolio.getQty(move.dir) > 0;
      const ask = market.getAskPrice(move.dir);
      const inStock = market.assets[move.dir].stock > 0;
      if (owned) {
        canMoveImmediately = true;
        canAffordAfterSell = true;
        cheapestBuyable = 0;
      } else if (inStock) {
        anyStockAvailable = true;
        if (ask < cheapestBuyable) cheapestBuyable = ask;
        if (portfolio.cash >= ask) {
          canMoveImmediately = true;
          canAffordAfterSell = true;
        } else if (totalLiquidationCash >= ask) {
          canAffordAfterSell = true;
        }
      }
    }

    return {
      adjacentCount: adj.length,
      canMoveImmediately,
      canAffordAfterSell,
      anyStockAvailable,
      cheapestBuyable: cheapestBuyable === Infinity ? null : roundMoney(cheapestBuyable),
      totalLiquidationCash,
      isInsolvent: !canMoveImmediately && !canAffordAfterSell && anyStockAvailable,
      isMarketLocked: !canMoveImmediately && !anyStockAvailable,
    };
  }

  MoveMarket.Pathfinding = {
    findOptimalPath,
    checkLiquidity,
  };
})(typeof window !== 'undefined' ? window : globalThis);
