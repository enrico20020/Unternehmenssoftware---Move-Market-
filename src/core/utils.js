/* ==========================================================================
   MOVE MARKET – Utility Functions
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function roundMoney(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function formatEUR(val, showSign = false) {
    const n = roundMoney(val);
    const absStr = Math.abs(n).toFixed(2).replace('.', ',');
    if (n < 0) return `-${absStr} €`;
    if (showSign && n > 0) return `+${absStr} €`;
    return `${absStr} €`;
  }

  function formatEURShort(val) {
    const n = roundMoney(val);
    const str = n % 1 === 0 ? n.toFixed(0) : n.toFixed(1).replace('.', ',');
    return `${str} €`;
  }

  function formatPct(val, showSign = true) {
    const n = Number(val) || 0;
    const abs = Math.abs(n).toFixed(1).replace('.', ',');
    if (n < 0) return `-${abs}%`;
    if (showSign && n > 0) return `+${abs}%`;
    return `${abs}%`;
  }

  // Deterministic Mulberry32 PRNG for reproducible fair maps
  function createRNG(seed) {
    let a = (seed >>> 0) || Math.floor(Math.random() * 0xffffffff);
    return function next() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashSeed(input) {
    if (typeof input === 'number' && Number.isFinite(input)) return input >>> 0;
    const str = String(input || Date.now());
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function pick(arr, rng = Math.random) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function formatTimeMMSS(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  MoveMarket.Utils = {
    clamp,
    roundMoney,
    formatEUR,
    formatEURShort,
    formatPct,
    createRNG,
    hashSeed,
    pick,
    clone,
    formatTimeMMSS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
