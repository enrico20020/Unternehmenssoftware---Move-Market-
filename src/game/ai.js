/* ==========================================================================
   MOVE MARKET – Person 1: KI-Gegner (Azubi, Broker, Market Maker, Spekulant)
   Strategic trading + pathfinding + cornering AI that narrates its decisions!
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS, DIR_META, AI_LEVELS } = MoveMarket.Constants;
  const { roundMoney } = MoveMarket.Utils;
  const { findOptimalPath } = MoveMarket.Pathfinding;
  const { getAdjacentMoves } = MoveMarket.Boards;

  class AIPlayer {
    constructor(levelId = 'broker') {
      this.setLevel(levelId);
    }

    setLevel(levelId) {
      this.level = AI_LEVELS[levelId] || AI_LEVELS.broker;
    }

    /**
     * Decide a complete sequence of actions for one turn:
     * { trades: [{ side: 'buy'|'sell', dir, qty, reason }], moveDir, thought }
     */
    planTurn(selfPlayer, opponentPlayer, market, maxTradesPerTurn = 5, maxStockPerDir = 8) {
      const cfg = this.level;
      const myPath = findOptimalPath(selfPlayer.board, selfPlayer.pos, market, selfPlayer.portfolio, {
        detourWeight: cfg.detourWeight,
      });
      const oppPath = findOptimalPath(opponentPlayer.board, opponentPlayer.pos, market, opponentPlayer.portfolio, {
        detourWeight: 1.0,
      });

      const trades = [];
      let virtualCash = selfPlayer.portfolio.cash;
      const virtualInv = {};
      const virtualAvg = {};
      for (const d of DIRS) {
        virtualInv[d] = selfPlayer.portfolio.getQty(d);
        virtualAvg[d] = selfPlayer.portfolio.inventory[d].avgCost;
      }
      let tradesUsed = 0;

      // 1) Take Profit on surplus tokens not needed for optimal path (or raise emergency cash)
      for (const d of DIRS) {
        if (tradesUsed >= maxTradesPerTurn) break;
        const owned = virtualInv[d];
        if (owned <= 0) continue;
        const needed = myPath.dirCounts[d] || 0;
        const surplus = Math.max(0, owned - needed);
        if (surplus <= 0) continue;

        const bid = market.getBidPrice(d);
        const avg = virtualAvg[d];
        const gainRatio = avg > 0.05 ? (bid - avg) / avg : 0.25;
        const lowCash = virtualCash < 14;

        if (gainRatio >= cfg.profitTarget || lowCash || bid > DIR_META[d].basePrice * 1.45) {
          const qtyToSell = lowCash ? surplus : Math.min(surplus, 2);
          const q = market.quoteSell(d, qtyToSell);
          if (q.ok) {
            trades.push({
              side: 'sell',
              dir: d,
              qty: qtyToSell,
              reason: lowCash
                ? `Liquidität sichern (${DIR_META[d].arrow} verkauft)`
                : `Gewinnmitnahme bei ${DIR_META[d].arrow} (${roundMoney(gainRatio * 100)}%)`,
            });
            virtualCash += q.totalProceeds;
            virtualInv[d] -= qtyToSell;
            tradesUsed += 1;
          }
        }
      }

      // 2) Emergency liquidation if cash is still insufficient for any adjacent move
      const nextStep = myPath.steps[0];
      if (nextStep && virtualInv[nextStep.dir] === 0 && virtualCash < market.getAskPrice(nextStep.dir)) {
        for (const d of DIRS) {
          if (tradesUsed >= maxTradesPerTurn) break;
          if (d === nextStep.dir) continue;
          if (virtualInv[d] > 0) {
            const q = market.quoteSell(d, virtualInv[d]);
            trades.push({
              side: 'sell',
              dir: d,
              qty: virtualInv[d],
              reason: `Notverkauf ${DIR_META[d].arrow} für Liquidität`,
            });
            virtualCash += q.totalProceeds;
            virtualInv[d] = 0;
            tradesUsed += 1;
            if (virtualCash >= market.getAskPrice(nextStep.dir)) break;
          }
        }
      }

      // 3) Value Buying / Stockpiling needed directions when cheap
      if (tradesUsed < maxTradesPerTurn && Math.random() < cfg.stockpileChance + 0.2) {
        const candidates = DIRS.filter((d) => myPath.dirCounts[d] >= 1)
          .map((d) => {
            const ask = market.getAskPrice(d);
            const ratio = ask / DIR_META[d].basePrice;
            const deficit = myPath.dirCounts[d] - virtualInv[d];
            return { dir: d, ask, ratio, deficit, stock: market.assets[d].stock };
          })
          .filter((c) => c.deficit > 0 && c.stock >= 1 && virtualInv[c.dir] < maxStockPerDir)
          .sort((a, b) => a.ratio - b.ratio);

        for (const c of candidates) {
          if (tradesUsed >= maxTradesPerTurn) break;
          // Buy extra if below fair value or aggressively if Spekulant
          const isCheap = c.ratio <= (cfg.id === 'spekulant' ? 1.3 : 1.08);
          if (!isCheap) continue;
          const desired = Math.min(c.deficit, cfg.id === 'azubi' ? 1 : 2, maxStockPerDir - virtualInv[c.dir], c.stock);
          const q = market.quoteBuy(c.dir, desired);
          // Keep safety cash buffer
          const reserve = cfg.id === 'hai' ? 14 : 10;
          if (q.ok && virtualCash - q.totalCost >= reserve) {
            trades.push({
              side: 'buy',
              dir: c.dir,
              qty: desired,
              reason: `Günstiger Vorratskauf: ${desired}× ${DIR_META[c.dir].arrow}`,
            });
            virtualCash -= q.totalCost;
            virtualInv[c.dir] += desired;
            tradesUsed += 1;
          }
        }
      }

      // 4) Market Maker / Cornering sabotage! Buy away what opponent desperately needs
      if (
        cfg.corneringStrength > 0 &&
        tradesUsed < maxTradesPerTurn &&
        oppPath.found &&
        oppPath.steps.length > 0 &&
        Math.random() < cfg.corneringStrength
      ) {
        const oppNextDir = oppPath.steps[0].dir;
        const oppHas = opponentPlayer.portfolio.getQty(oppNextDir);
        const stock = market.assets[oppNextDir].stock;
        const ask = market.getAskPrice(oppNextDir);
        const alreadyHave = virtualInv[oppNextDir];

        // Target scarce direction opponent lacks (only if we still keep enough cash to finish!)
        if (oppHas === 0 && stock >= 2 && stock <= 8 && alreadyHave < maxStockPerDir) {
          const buyQty = Math.min(stock <= 3 ? 1 : 2, stock - 1, maxStockPerDir - alreadyHave);
          const q = market.quoteBuy(oppNextDir, buyQty);
          const keepReserve = Math.max(28, ask * 2.0);
          if (buyQty >= 1 && q.ok && virtualCash - q.totalCost >= keepReserve) {
            trades.push({
              side: 'buy',
              dir: oppNextDir,
              qty: buyQty,
              reason: `Cornering! Verknappt ${DIR_META[oppNextDir].arrow} für dich`,
            });
            virtualCash -= q.totalCost;
            virtualInv[oppNextDir] += buyQty;
            tradesUsed += 1;
          }
        }
      }

      // 5) Spekulant chaos momentum play
      if (cfg.id === 'spekulant' && tradesUsed < maxTradesPerTurn && Math.random() < 0.45) {
        const cheapest = [...DIRS]
          .filter((d) => market.assets[d].stock >= 2 && virtualInv[d] < maxStockPerDir - 1)
          .sort((a, b) => market.getAskPrice(a) - market.getAskPrice(b))[0];
        if (cheapest) {
          const q = market.quoteBuy(cheapest, 2);
          if (q.ok && virtualCash - q.totalCost >= 16) {
            trades.push({
              side: 'buy',
              dir: cheapest,
              qty: 2,
              reason: `Spekulation auf Rebound bei ${DIR_META[cheapest].arrow}`,
            });
            virtualCash -= q.totalCost;
            virtualInv[cheapest] += 2;
            tradesUsed += 1;
          }
        }
      }

      // 6) Choose movement direction
      let chosenDir = null;
      if (myPath.found && myPath.steps.length > 0) {
        const preferred = myPath.steps[0].dir;
        if (virtualInv[preferred] > 0 || (market.assets[preferred].stock > 0 && virtualCash >= market.getAskPrice(preferred))) {
          chosenDir = preferred;
        }
      }
      // Fallback: pick any affordable adjacent move
      if (!chosenDir) {
        const adj = getAdjacentMoves(selfPlayer.board, selfPlayer.pos);
        const viable = adj
          .filter((m) => virtualInv[m.dir] > 0 || (market.assets[m.dir].stock > 0 && virtualCash >= market.getAskPrice(m.dir)))
          .sort((a, b) => {
            const ca = virtualInv[a.dir] > 0 ? 0 : market.getAskPrice(a.dir);
            const cb = virtualInv[b.dir] > 0 ? 0 : market.getAskPrice(b.dir);
            return ca - cb;
          });
        if (viable.length > 0) chosenDir = viable[0].dir;
      }

      const thought =
        trades.length > 0
          ? trades[trades.length - 1].reason
          : chosenDir
          ? `Zieht ${DIR_META[chosenDir].arrow} auf kürzestem günstigen Pfad.`
          : 'Suchte nach Liquidität…';

      return { trades, moveDir: chosenDir, thought };
    }
  }

  MoveMarket.AI = {
    AIPlayer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
