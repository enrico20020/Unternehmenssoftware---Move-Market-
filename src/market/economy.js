/* ==========================================================================
   MOVE MARKET – Person 2: Börse, Preisalgorithmus & Wirtschaftssystem
   Dynamic supply/demand AMM market engine with bid-ask spread, marginal
   slippage, opposite-direction minting, events, and full tick history.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS, DIR_META, ELASTICITY_PRESETS } = MoveMarket.Constants;
  const { clamp, roundMoney, pick } = MoveMarket.Utils;

  const MARKET_EVENTS = [
    {
      id: 'boom',
      kind: 'shock',
      icon: '📈',
      title: 'Nachfrage-Rallye',
      build(market, rng) {
        const dir = pick(DIRS, rng);
        const meta = DIR_META[dir];
        const asset = market.assets[dir];
        asset.eventMult = 1.38;
        asset.eventTurnsLeft = 4;
        return {
          dir,
          text: `${this.icon} ${this.title}: ${meta.arrow} ${meta.label} springt +38% (4 Runden)!`,
          severity: 'high',
        };
      },
    },
    {
      id: 'dump',
      kind: 'supply',
      icon: '📦',
      title: 'Überangebot-Welle',
      build(market, rng) {
        // Pick the scarcest direction to shake up hoarding
        const sorted = [...DIRS].sort((a, b) => market.assets[a].stock - market.assets[b].stock);
        const dir = rng() < 0.7 ? sorted[0] : pick(DIRS, rng);
        const meta = DIR_META[dir];
        const added = 4;
        market.assets[dir].stock += added;
        market.assets[dir].demandBias = clamp(market.assets[dir].demandBias - 0.08, 0.75, 1.45);
        return {
          dir,
          text: `${this.icon} ${this.title}: +${added}× ${meta.arrow} ${meta.label} neu im Markt – Kurs fällt!`,
          severity: 'medium',
        };
      },
    },
    {
      id: 'squeeze',
      kind: 'scarcity',
      icon: '⚡',
      title: 'Angebotsschock',
      build(market, rng) {
        const sorted = [...DIRS].sort((a, b) => market.assets[b].stock - market.assets[a].stock);
        const dir = rng() < 0.7 ? sorted[0] : pick(DIRS, rng);
        const meta = DIR_META[dir];
        const removed = Math.min(3, Math.max(1, market.assets[dir].stock - 2));
        market.assets[dir].stock = Math.max(1, market.assets[dir].stock - removed);
        market.assets[dir].demandBias = clamp(market.assets[dir].demandBias + 0.1, 0.75, 1.45);
        return {
          dir,
          text: `${this.icon} ${this.title}: -${removed}× ${meta.arrow} ${meta.label} vom Markt abgezogen!`,
          severity: 'high',
        };
      },
    },
    {
      id: 'rate_cut',
      kind: 'spread',
      icon: '🏦',
      title: 'Leitzins-Senkung',
      build(market) {
        market.spreadOverride = 0.02;
        market.spreadOverrideTurns = 4;
        return {
          dir: null,
          text: `${this.icon} EZB-Entscheid: Handelsspanne (Spread) sinkt auf 2% für 4 Runden!`,
          severity: 'good',
        };
      },
    },
    {
      id: 'rate_hike',
      kind: 'spread',
      icon: '⚠️',
      title: 'Handelsgebühren-Schock',
      build(market) {
        market.spreadOverride = 0.16;
        market.spreadOverrideTurns = 3;
        return {
          dir: null,
          text: `${this.icon} Börsensteuer erhöht: Spread steigt auf 16% für 3 Runden!`,
          severity: 'warn',
        };
      },
    },
    {
      id: 'dividend',
      kind: 'cash',
      icon: '🎁',
      title: 'Markt-Dividende',
      build(_market, _rng, onCashGrant) {
        const amount = 10;
        if (onCashGrant) onCashGrant(amount);
        return {
          dir: null,
          text: `${this.icon} Liquiditätsspritze: Beide Spieler erhalten +${amount} € Dividende!`,
          severity: 'good',
        };
      },
    },
  ];

  class MarketEngine {
    constructor(options = {}) {
      const preset = ELASTICITY_PRESETS[options.elasticity] || ELASTICITY_PRESETS.normal;
      this.epsilon = options.epsilon ?? preset.epsilon;
      this.baseSpread = options.spread ?? preset.spread;
      this.minPrice = options.minPrice ?? 0.5;
      this.maxPrice = options.maxPrice ?? 38.0;
      this.spreadOverride = null;
      this.spreadOverrideTurns = 0;

      this.assets = {};
      this.tickCount = 0;
      this.tradeSeq = 0;
      this.totalVolumeEUR = 0;
      this.totalUnitsTraded = 0;
      this.orderBook = [];
      this.eventsLog = [];
      this.history = [];
      this.netWorthHistory = [];

      // Initialize direction assets with slight realistic market variation
      const rng = options.rng || Math.random;
      for (const dir of DIRS) {
        const meta = DIR_META[dir];
        const jitter = options.deterministic ? 0 : Math.floor(rng() * 3) - 1; // -1..+1
        const startStock = Math.max(7, meta.initialStock + jitter);
        this.assets[dir] = {
          dir,
          basePrice: meta.basePrice,
          targetStock: meta.initialStock,
          stock: startStock,
          demandBias: 1.0,
          eventMult: 1.0,
          eventTurnsLeft: 0,
          volumeUnits: 0,
          volumeEUR: 0,
          mintedFromOpposite: 0,
          highPrice: meta.basePrice,
          lowPrice: meta.basePrice,
          openPrice: meta.basePrice,
          lastMid: meta.basePrice,
          lastDeltaPct: 0,
        };
      }

      // Compute initial prices and seed history point 0
      for (const dir of DIRS) {
        const mid = this.computeMidPrice(dir);
        const a = this.assets[dir];
        a.openPrice = mid;
        a.lastMid = mid;
        a.highPrice = mid;
        a.lowPrice = mid;
      }
      this.recordSnapshot('Eröffnung', null, null);
    }

    getEffectiveSpread() {
      return this.spreadOverride !== null ? this.spreadOverride : this.baseSpread;
    }

    /**
     * Core elastic scarcity pricing formula:
     * P_mid(d) = clamp(P_0 * (S_0 / max(0.85, S))^ε * demandBias * eventMult, P_min, P_max)
     */
    computeMidPrice(dir, stockOverride = null, biasOverride = null) {
      const a = this.assets[dir];
      const s = stockOverride !== null ? stockOverride : a.stock;
      const bias = biasOverride !== null ? biasOverride : a.demandBias;
      const effectiveStock = Math.max(0.85, s);
      const scarcityRatio = a.targetStock / effectiveStock;
      const raw = a.basePrice * Math.pow(scarcityRatio, this.epsilon) * bias * a.eventMult;
      return roundMoney(clamp(raw, this.minPrice, this.maxPrice));
    }

    getAskPrice(dir, stockOverride = null, biasOverride = null) {
      const mid = this.computeMidPrice(dir, stockOverride, biasOverride);
      const halfSpread = this.getEffectiveSpread() / 2;
      return roundMoney(clamp(mid * (1 + halfSpread), this.minPrice, this.maxPrice * 1.1));
    }

    getBidPrice(dir, stockOverride = null, biasOverride = null) {
      const mid = this.computeMidPrice(dir, stockOverride, biasOverride);
      const halfSpread = this.getEffectiveSpread() / 2;
      return roundMoney(Math.max(0.25, mid * (1 - halfSpread)));
    }

    getQuote(dir) {
      const a = this.assets[dir];
      const mid = this.computeMidPrice(dir);
      const ask = this.getAskPrice(dir);
      const bid = this.getBidPrice(dir);
      const changeFromOpenPct = a.openPrice > 0 ? ((mid - a.openPrice) / a.openPrice) * 100 : 0;
      const stockRatioPct = (a.stock / a.targetStock) * 100;
      return {
        dir,
        mid,
        ask,
        bid,
        spread: roundMoney(ask - bid),
        spreadPct: roundMoney(this.getEffectiveSpread() * 100),
        stock: a.stock,
        targetStock: a.targetStock,
        stockRatioPct,
        basePrice: a.basePrice,
        highPrice: a.highPrice,
        lowPrice: a.lowPrice,
        changeFromOpenPct,
        lastDeltaPct: a.lastDeltaPct,
        eventMult: a.eventMult,
        eventTurnsLeft: a.eventTurnsLeft,
        volumeUnits: a.volumeUnits,
        volumeEUR: roundMoney(a.volumeEUR),
        mintedFromOpposite: a.mintedFromOpposite,
      };
    }

    getAllQuotes() {
      const out = {};
      for (const dir of DIRS) out[dir] = this.getQuote(dir);
      return out;
    }

    /**
     * Step-by-step marginal buy quote (slippage included).
     * Never depletes stock below 0; returns max affordable/available info.
     */
    quoteBuy(dir, qty = 1) {
      const a = this.assets[dir];
      const count = Math.max(0, Math.floor(qty));
      if (count <= 0) return { dir, qty: 0, totalCost: 0, unitPrices: [], avgPrice: 0, available: a.stock };
      if (a.stock < count) {
        return {
          dir,
          qty: count,
          ok: false,
          reason: `Nur ${a.stock}× ${DIR_META[dir].arrow} im Markt verfügbar.`,
          available: a.stock,
          totalCost: 0,
          unitPrices: [],
          avgPrice: 0,
        };
      }
      let simStock = a.stock;
      let simBias = a.demandBias;
      const unitPrices = [];
      let totalCost = 0;
      for (let i = 0; i < count; i++) {
        const p = this.getAskPrice(dir, simStock, simBias);
        unitPrices.push(p);
        totalCost = roundMoney(totalCost + p);
        simStock -= 1;
        simBias = clamp(simBias + 0.032, 0.72, 1.5);
      }
      return {
        dir,
        qty: count,
        ok: true,
        available: a.stock,
        unitPrices,
        totalCost,
        avgPrice: roundMoney(totalCost / count),
        nextAskAfter: this.getAskPrice(dir, simStock, simBias),
      };
    }

    /**
     * Step-by-step marginal sell quote (slippage included).
     */
    quoteSell(dir, qty = 1) {
      const a = this.assets[dir];
      const count = Math.max(0, Math.floor(qty));
      if (count <= 0) return { dir, qty: 0, ok: false, totalProceeds: 0, unitPrices: [], avgPrice: 0 };
      let simStock = a.stock;
      let simBias = a.demandBias;
      const unitPrices = [];
      let totalProceeds = 0;
      for (let i = 0; i < count; i++) {
        const p = this.getBidPrice(dir, simStock, simBias);
        unitPrices.push(p);
        totalProceeds = roundMoney(totalProceeds + p);
        simStock += 1;
        simBias = clamp(simBias - 0.026, 0.72, 1.5);
      }
      return {
        dir,
        qty: count,
        ok: true,
        unitPrices,
        totalProceeds,
        avgPrice: roundMoney(totalProceeds / count),
        nextBidAfter: this.getBidPrice(dir, simStock, simBias),
      };
    }

    /**
     * Execute buy order on the market and log trade.
     */
    executeBuy(dir, qty, actorId, actorName, note = '') {
      const quote = this.quoteBuy(dir, qty);
      if (!quote.ok) return quote;

      const a = this.assets[dir];
      const prevMid = this.computeMidPrice(dir);
      a.stock -= qty;
      a.demandBias = clamp(a.demandBias + 0.032 * qty, 0.72, 1.5);
      a.volumeUnits += qty;
      a.volumeEUR = roundMoney(a.volumeEUR + quote.totalCost);
      this.totalVolumeEUR = roundMoney(this.totalVolumeEUR + quote.totalCost);
      this.totalUnitsTraded += qty;

      const newMid = this.computeMidPrice(dir);
      this._updateAssetBounds(a, prevMid, newMid);

      const entry = {
        id: ++this.tradeSeq,
        tick: this.tickCount,
        side: 'BUY',
        dir,
        qty,
        avgPrice: quote.avgPrice,
        total: quote.totalCost,
        actorId,
        actorName,
        note,
        midAfter: newMid,
        stockAfter: a.stock,
        ts: Date.now(),
      };
      this._pushOrder(entry);
      this.recordSnapshot(`${actorName} kauft ${qty}× ${DIR_META[dir].arrow}`, null, entry);
      return { ...quote, ok: true, trade: entry, midAfter: newMid };
    }

    /**
     * Execute sell order back to the market.
     */
    executeSell(dir, qty, actorId, actorName, note = '') {
      const quote = this.quoteSell(dir, qty);
      if (!quote.ok) return quote;

      const a = this.assets[dir];
      const prevMid = this.computeMidPrice(dir);
      a.stock += qty;
      a.demandBias = clamp(a.demandBias - 0.026 * qty, 0.72, 1.5);
      a.volumeUnits += qty;
      a.volumeEUR = roundMoney(a.volumeEUR + quote.totalProceeds);
      this.totalVolumeEUR = roundMoney(this.totalVolumeEUR + quote.totalProceeds);
      this.totalUnitsTraded += qty;

      const newMid = this.computeMidPrice(dir);
      this._updateAssetBounds(a, prevMid, newMid);

      const entry = {
        id: ++this.tradeSeq,
        tick: this.tickCount,
        side: 'SELL',
        dir,
        qty,
        avgPrice: quote.avgPrice,
        total: quote.totalProceeds,
        actorId,
        actorName,
        note,
        midAfter: newMid,
        stockAfter: a.stock,
        ts: Date.now(),
      };
      this._pushOrder(entry);
      this.recordSnapshot(`${actorName} verkauft ${qty}× ${DIR_META[dir].arrow}`, null, entry);
      return { ...quote, ok: true, trade: entry, midAfter: newMid };
    }

    /**
     * Core game mechanic: Executing a move destroys the used token and
     * mints +1 token of the OPPOSITE direction back onto the shared market!
     */
    mintOpposite(executedDir, actorId, actorName) {
      const opposite = DIR_META[executedDir].opposite;
      const a = this.assets[opposite];
      const prevMid = this.computeMidPrice(opposite);
      a.stock += 1;
      a.mintedFromOpposite += 1;
      a.demandBias = clamp(a.demandBias - 0.022, 0.72, 1.5);

      const newMid = this.computeMidPrice(opposite);
      this._updateAssetBounds(a, prevMid, newMid);

      const entry = {
        id: ++this.tradeSeq,
        tick: this.tickCount,
        side: 'MINT',
        dir: opposite,
        fromDir: executedDir,
        qty: 1,
        avgPrice: newMid,
        total: 0,
        actorId,
        actorName,
        note: `${DIR_META[executedDir].arrow} → +1 ${DIR_META[opposite].arrow}`,
        midAfter: newMid,
        stockAfter: a.stock,
        ts: Date.now(),
      };
      this._pushOrder(entry);
      this.recordSnapshot(`Gegenrichtung: +1 ${DIR_META[opposite].arrow}`, null, entry);
      return { oppositeDir: opposite, newMid, stockAfter: a.stock, trade: entry };
    }

    /**
     * Smoothly decay demand bias & event timers at the end of a round / heartbeat.
     */
    stepDecay() {
      for (const dir of DIRS) {
        const a = this.assets[dir];
        const prevMid = this.computeMidPrice(dir);
        // Demand pressure reverts smoothly toward equilibrium 1.0
        a.demandBias = 1.0 + (a.demandBias - 1.0) * 0.72;
        if (Math.abs(a.demandBias - 1.0) < 0.005) a.demandBias = 1.0;

        if (a.eventTurnsLeft > 0) {
          a.eventTurnsLeft -= 1;
          if (a.eventTurnsLeft === 0) {
            a.eventMult = 1.0;
          }
        }
        const newMid = this.computeMidPrice(dir);
        this._updateAssetBounds(a, prevMid, newMid);
      }

      if (this.spreadOverrideTurns > 0) {
        this.spreadOverrideTurns -= 1;
        if (this.spreadOverrideTurns === 0) {
          this.spreadOverride = null;
        }
      }
    }

    triggerRandomEvent(rng = Math.random, onCashGrant = null) {
      const evtDef = pick(MARKET_EVENTS, rng);
      const outcome = evtDef.build(this, rng, onCashGrant);
      const record = {
        id: `evt_${this.tickCount}_${Date.now()}`,
        tick: this.tickCount,
        eventId: evtDef.id,
        title: evtDef.title,
        icon: evtDef.icon,
        dir: outcome.dir,
        text: outcome.text,
        severity: outcome.severity,
        ts: Date.now(),
      };
      this.eventsLog.unshift(record);
      if (this.eventsLog.length > 30) this.eventsLog.pop();
      this.recordSnapshot(evtDef.title, record, null);
      return record;
    }

    recordNetWorth(turnNum, p1Net, p2Net, p1Cash, p2Cash) {
      this.netWorthHistory.push({
        tick: this.tickCount,
        turn: turnNum,
        p1Net: roundMoney(p1Net),
        p2Net: roundMoney(p2Net),
        p1Cash: roundMoney(p1Cash),
        p2Cash: roundMoney(p2Cash),
      });
      if (this.netWorthHistory.length > 260) {
        this.netWorthHistory.shift();
      }
    }

    recordSnapshot(label = '', event = null, trade = null) {
      this.tickCount += 1;
      const prices = {};
      const stocks = {};
      for (const dir of DIRS) {
        prices[dir] = this.computeMidPrice(dir);
        stocks[dir] = this.assets[dir].stock;
      }
      this.history.push({
        tick: this.tickCount,
        prices,
        stocks,
        spread: this.getEffectiveSpread(),
        label,
        event: event ? { title: event.title, icon: event.icon, dir: event.dir } : null,
        tradeSide: trade ? trade.side : null,
      });
      if (this.history.length > 260) {
        this.history.shift();
      }
    }

    _updateAssetBounds(asset, prevMid, newMid) {
      asset.highPrice = Math.max(asset.highPrice, newMid);
      asset.lowPrice = Math.min(asset.lowPrice, newMid);
      asset.lastDeltaPct = prevMid > 0 ? ((newMid - prevMid) / prevMid) * 100 : 0;
      asset.lastMid = newMid;
    }

    _pushOrder(entry) {
      this.orderBook.unshift(entry);
      if (this.orderBook.length > 80) this.orderBook.pop();
    }

    /**
     * Academic metric: Coefficient of variation across mid-prices (market dispersion)
     */
    getMarketSummary() {
      const quotes = this.getAllQuotes();
      const mids = DIRS.map((d) => quotes[d].mid);
      const avgMid = mids.reduce((s, v) => s + v, 0) / mids.length;
      const variance = mids.reduce((s, v) => s + Math.pow(v - avgMid, 2), 0) / mids.length;
      const stdDev = Math.sqrt(variance);
      const marketCap = DIRS.reduce((s, d) => s + quotes[d].mid * quotes[d].stock, 0);
      return {
        avgMid: roundMoney(avgMid),
        volatilityIdx: avgMid > 0 ? roundMoney((stdDev / avgMid) * 100) : 0,
        marketCap: roundMoney(marketCap),
        totalVolumeEUR: roundMoney(this.totalVolumeEUR),
        totalUnitsTraded: this.totalUnitsTraded,
        spreadPct: roundMoney(this.getEffectiveSpread() * 100),
        spreadOverrideTurns: this.spreadOverrideTurns,
        totalStock: DIRS.reduce((s, d) => s + this.assets[d].stock, 0),
        quotes,
      };
    }

    /**
     * Export full match history to CSV for Excel / Python / Wirtschaftsinformatik analysis
     */
    exportCSV() {
      const headers = ['Tick', 'Oben_EUR', 'Unten_EUR', 'Links_EUR', 'Rechts_EUR', 'Bestand_Oben', 'Bestand_Unten', 'Bestand_Links', 'Bestand_Rechts', 'Spread_Pct', 'Ereignis'];
      const rows = this.history.map((h) => [
        h.tick,
        h.prices.up.toFixed(2),
        h.prices.down.toFixed(2),
        h.prices.left.toFixed(2),
        h.prices.right.toFixed(2),
        h.stocks.up,
        h.stocks.down,
        h.stocks.left,
        h.stocks.right,
        (h.spread * 100).toFixed(1),
        `"${(h.label || '').replace(/"/g, '""')}"`,
      ].join(';'));
      return [headers.join(';'), ...rows].join('\n');
    }

    exportJSON() {
      return JSON.stringify(
        {
          meta: {
            game: 'MOVE MARKET – Die Börse der Bewegungen',
            epsilon: this.epsilon,
            baseSpread: this.baseSpread,
            totalVolumeEUR: this.totalVolumeEUR,
            totalUnitsTraded: this.totalUnitsTraded,
          },
          summary: this.getMarketSummary(),
          history: this.history,
          netWorthHistory: this.netWorthHistory,
          orderBook: this.orderBook,
          events: this.eventsLog,
        },
        null,
        2
      );
    }
  }

  MoveMarket.Market = {
    MarketEngine,
    MARKET_EVENTS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
