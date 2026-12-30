/* ==========================================================================
   MOVE MARKET – Person 2: Portfolio, Depot & Insolvenz-Tracking
   Tracks cash, owned movement tokens, weighted average entry price,
   realized & unrealized P&L, bailouts, and trade statistics.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS } = MoveMarket.Constants;
  const { roundMoney } = MoveMarket.Utils;

  class Portfolio {
    constructor(startingCash = 100) {
      this.startingCash = roundMoney(startingCash);
      this.cash = roundMoney(startingCash);
      this.debt = 0;
      this.bailoutCount = 0;

      // Inventory holds count and weighted avg purchase price
      this.inventory = {};
      for (const dir of DIRS) {
        this.inventory[dir] = { qty: 0, avgCost: 0 };
      }

      // Analytics stats
      this.stats = {
        stepsTaken: 0,
        buysCount: 0,
        sellsCount: 0,
        totalSpentOnTrades: 0,
        totalEarnedFromSales: 0,
        realizedPnL: 0,
        coinsCollected: 0,
        coinsValue: 0,
        vouchersCollected: 0,
        tollsPaid: 0,
        highestBuyPrice: 0,
        lowestBuyPrice: Infinity,
        movesFromStock: 0,
        directMoves: 0,
      };
    }

    getQty(dir) {
      return this.inventory[dir] ? this.inventory[dir].qty : 0;
    }

    getTotalTokens() {
      return DIRS.reduce((sum, d) => sum + this.inventory[d].qty, 0);
    }

    recordBuy(dir, qty, totalCost) {
      const slot = this.inventory[dir];
      const newQty = slot.qty + qty;
      const unitAvg = totalCost / qty;
      slot.avgCost = newQty > 0 ? roundMoney((slot.qty * slot.avgCost + totalCost) / newQty) : 0;
      slot.qty = newQty;

      this.cash = roundMoney(this.cash - totalCost);
      this.stats.buysCount += qty;
      this.stats.totalSpentOnTrades = roundMoney(this.stats.totalSpentOnTrades + totalCost);
      if (unitAvg > this.stats.highestBuyPrice) this.stats.highestBuyPrice = roundMoney(unitAvg);
      if (unitAvg < this.stats.lowestBuyPrice) this.stats.lowestBuyPrice = roundMoney(unitAvg);
    }

    recordSell(dir, qty, totalProceeds) {
      const slot = this.inventory[dir];
      const actual = Math.min(qty, slot.qty);
      const costBasis = actual * slot.avgCost;
      const pnl = roundMoney(totalProceeds - costBasis);

      slot.qty -= actual;
      if (slot.qty === 0) slot.avgCost = 0;

      this.cash = roundMoney(this.cash + totalProceeds);
      this.stats.sellsCount += actual;
      this.stats.totalEarnedFromSales = roundMoney(this.stats.totalEarnedFromSales + totalProceeds);
      this.stats.realizedPnL = roundMoney(this.stats.realizedPnL + pnl);
      return pnl;
    }

    grantFreeToken(dir, marketMidPrice) {
      const slot = this.inventory[dir];
      const newQty = slot.qty + 1;
      // Free voucher lowers avg cost toward 0
      slot.avgCost = newQty > 0 ? roundMoney((slot.qty * slot.avgCost) / newQty) : 0;
      slot.qty = newQty;
      this.stats.vouchersCollected += 1;
      return marketMidPrice;
    }

    consumeToken(dir, fromStock = true) {
      if (this.inventory[dir].qty <= 0) return false;
      this.inventory[dir].qty -= 1;
      if (this.inventory[dir].qty === 0) this.inventory[dir].avgCost = 0;
      this.stats.stepsTaken += 1;
      if (fromStock) this.stats.movesFromStock += 1;
      else this.stats.directMoves += 1;
      return true;
    }

    addCash(amount, reason = '') {
      this.cash = roundMoney(this.cash + amount);
      if (reason === 'coin') {
        this.stats.coinsCollected += 1;
        this.stats.coinsValue = roundMoney(this.stats.coinsValue + amount);
      }
    }

    payCash(amount, reason = '') {
      const paid = Math.min(this.cash, amount);
      this.cash = roundMoney(Math.max(0, this.cash - amount));
      if (reason === 'toll') {
        this.stats.tollsPaid = roundMoney(this.stats.tollsPaid + paid);
      }
      return paid;
    }

    applyBailout(loanAmount = 25, feePct = 0.2) {
      this.bailoutCount += 1;
      this.cash = roundMoney(this.cash + loanAmount);
      this.debt = roundMoney(this.debt + loanAmount * (1 + feePct));
    }

    /**
     * Exact liquidation value of all inventory tokens using marginal sell quotes.
     */
    getInventoryValue(market) {
      let total = 0;
      for (const dir of DIRS) {
        const qty = this.inventory[dir].qty;
        if (qty > 0) {
          const q = market.quoteSell(dir, qty);
          total += q.totalProceeds;
        }
      }
      return roundMoney(total);
    }

    getUnrealizedPnL(market) {
      let pnl = 0;
      for (const dir of DIRS) {
        const slot = this.inventory[dir];
        if (slot.qty > 0) {
          const q = market.quoteSell(dir, slot.qty);
          pnl += q.totalProceeds - slot.qty * slot.avgCost;
        }
      }
      return roundMoney(pnl);
    }

    getNetWorth(market) {
      return roundMoney(this.cash + this.getInventoryValue(market) - this.debt);
    }

    /**
     * Position-level summary for UI order cards
     */
    getPositionInfo(dir, market) {
      const slot = this.inventory[dir];
      const bid = market.getBidPrice(dir);
      const costBasis = slot.qty * slot.avgCost;
      const marketValue = slot.qty > 0 ? market.quoteSell(dir, slot.qty).totalProceeds : 0;
      const unrealized = roundMoney(marketValue - costBasis);
      const unrealizedPct = costBasis > 0.01 ? (unrealized / costBasis) * 100 : 0;
      return {
        dir,
        qty: slot.qty,
        avgCost: slot.avgCost,
        currentBid: bid,
        marketValue,
        unrealized,
        unrealizedPct,
      };
    }
  }

  MoveMarket.Portfolio = {
    Portfolio,
  };
})(typeof window !== 'undefined' ? window : globalThis);
