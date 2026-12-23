/* ==========================================================================
   MOVE MARKET – Core Constants & Configuration
   Shared namespace across all modules (works over file:// and http://)
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});

  const DIRS = ['up', 'down', 'left', 'right'];

  const DIR_META = {
    up: {
      id: 'up',
      label: 'Oben',
      short: 'OBEN',
      symbol: '↑',
      arrow: '⬆️',
      dx: 0,
      dy: -1,
      opposite: 'down',
      color: '#38bdf8',
      colorSoft: 'rgba(56, 189, 248, 0.16)',
      keyP1: 'w',
      keyP2: 'ArrowUp',
      hotkeyBuy: '1',
      basePrice: 2.5,
      initialStock: 14,
    },
    down: {
      id: 'down',
      label: 'Unten',
      short: 'UNTEN',
      symbol: '↓',
      arrow: '⬇️',
      dx: 0,
      dy: 1,
      opposite: 'up',
      color: '#a78bfa',
      colorSoft: 'rgba(167, 139, 250, 0.16)',
      keyP1: 's',
      keyP2: 'ArrowDown',
      hotkeyBuy: '2',
      basePrice: 2.5,
      initialStock: 14,
    },
    left: {
      id: 'left',
      label: 'Links',
      short: 'LINKS',
      symbol: '←',
      arrow: '⬅️',
      dx: -1,
      dy: 0,
      opposite: 'right',
      color: '#f59e0b',
      colorSoft: 'rgba(245, 158, 11, 0.16)',
      keyP1: 'a',
      keyP2: 'ArrowLeft',
      hotkeyBuy: '3',
      basePrice: 2.0,
      initialStock: 14,
    },
    right: {
      id: 'right',
      label: 'Rechts',
      short: 'RECHTS',
      symbol: '→',
      arrow: '➡️',
      dx: 1,
      dy: 0,
      opposite: 'left',
      color: '#10b981',
      colorSoft: 'rgba(16, 185, 129, 0.16)',
      keyP1: 'd',
      keyP2: 'ArrowRight',
      hotkeyBuy: '4',
      basePrice: 3.5,
      initialStock: 12,
    },
  };

  const TILE = {
    EMPTY: 'empty',
    WALL: 'wall',
    START: 'start',
    GOAL: 'goal',
    COIN: 'coin',
    VOUCHER: 'voucher',
    TOLL: 'toll',
  };

  const MODES = {
    VS_AI: 'vs_ai',
    HOTSEAT: 'hotseat',
    REALTIME: 'realtime',
    DEMO: 'demo',
  };

  const AI_LEVELS = {
    azubi: {
      id: 'azubi',
      name: 'Azubi',
      tag: 'Leicht',
      desc: 'Kauft meist direkt zum Ziel und reagiert träge auf hohe Preise.',
      detourWeight: 0.45,
      stockpileChance: 0.15,
      profitTarget: 0.45,
      corneringStrength: 0,
      thinkDelayMs: 900,
    },
    broker: {
      id: 'broker',
      name: 'Broker',
      tag: 'Mittel',
      desc: 'Optimiert Umwege per Dijkstra-Algorithmus und kauft günstige Dips.',
      detourWeight: 1.0,
      stockpileChance: 0.48,
      profitTarget: 0.24,
      corneringStrength: 0.2,
      thinkDelayMs: 650,
    },
    hai: {
      id: 'hai',
      name: 'Market Maker',
      tag: 'Schwer',
      desc: 'Kauft dir strategisch knappe Richtungen weg und nutzt Arbitrage.',
      detourWeight: 1.15,
      stockpileChance: 0.72,
      profitTarget: 0.18,
      corneringStrength: 0.85,
      thinkDelayMs: 520,
    },
    spekulant: {
      id: 'spekulant',
      name: 'Spekulant',
      tag: 'Chaos',
      desc: 'Aggressiver Momentum-Händler, der den Markt heftig bewegt.',
      detourWeight: 0.85,
      stockpileChance: 0.82,
      profitTarget: 0.14,
      corneringStrength: 0.55,
      thinkDelayMs: 560,
    },
  };

  const ELASTICITY_PRESETS = {
    low: { id: 'low', label: 'Ruhig', epsilon: 0.65, spread: 0.05 },
    normal: { id: 'normal', label: 'Normal', epsilon: 0.98, spread: 0.08 },
    extreme: { id: 'extreme', label: 'Extrem', epsilon: 1.38, spread: 0.1 },
  };

  const MAP_PRESETS = {
    handelsplatz: {
      id: 'handelsplatz',
      name: 'Handelsplatz',
      size: 7,
      desc: 'Ausgewogene 7×7-Arena mit Bonus-Münzen und cleveren Umwegen.',
    },
    labyrinth: {
      id: 'labyrinth',
      name: 'Labyrinth der Kurse',
      size: 9,
      desc: 'Enge Gänge: Wer eine Richtung leerkauft, zwingt den Gegner zum Stopp.',
    },
    parkett: {
      id: 'parkett',
      name: 'Offenes Parkett',
      size: 8,
      desc: 'Freie Fläche für maximale Spekulation, Arbitrage und Front-Running.',
    },
    insel: {
      id: 'insel',
      name: 'Insel-Börse',
      size: 9,
      desc: 'Brücken und Gebührenfelder – Umwege und Vorratskäufe entscheiden.',
    },
    random: {
      id: 'random',
      name: 'Zufallskarte',
      size: 8,
      desc: 'Fair generierte asymmetrische Spielfelder per Zufalls-Seed.',
    },
  };

  const DEFAULT_CONFIG = {
    mode: MODES.VS_AI,
    aiLevel: 'broker',
    aiLevelP1: 'hai', // used in DEMO mode
    mapPreset: 'handelsplatz',
    startingCash: 100,
    elasticity: 'normal',
    eventsEnabled: true,
    bailoutEnabled: true,
    maxTradesPerTurn: 5,
    maxStockPerDir: 8,
    minPrice: 0.5,
    maxPrice: 28.0,
    eventIntervalTurns: 7,
    realtimeAiIntervalMs: 1150,
    seed: null,
  };

  MoveMarket.Constants = {
    DIRS,
    DIR_META,
    TILE,
    MODES,
    AI_LEVELS,
    ELASTICITY_PRESETS,
    MAP_PRESETS,
    DEFAULT_CONFIG,
  };
})(typeof window !== 'undefined' ? window : globalThis);
