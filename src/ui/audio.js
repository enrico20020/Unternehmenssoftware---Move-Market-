/* ==========================================================================
   MOVE MARKET – Person 3: Web Audio Micro-Sound Synthesizer
   Zero external audio files needed; clean, subtle UI/trading sounds.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});

  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    _ensureCtx() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    _tone(freq, duration = 0.1, type = 'sine', gain = 0.08, delay = 0, freqEnd = null) {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    }

    buy() {
      this._tone(520, 0.08, 'triangle', 0.07, 0);
      this._tone(740, 0.11, 'triangle', 0.06, 0.055);
    }

    sell(profitable = true) {
      if (profitable) {
        this._tone(660, 0.08, 'sine', 0.075, 0);
        this._tone(880, 0.14, 'sine', 0.075, 0.06);
      } else {
        this._tone(420, 0.09, 'sawtooth', 0.04, 0, 280);
      }
    }

    move(fromStock = false) {
      if (fromStock) {
        this._tone(340, 0.07, 'sine', 0.07, 0, 480);
      } else {
        this._tone(280, 0.06, 'triangle', 0.065, 0, 390);
      }
    }

    bump() {
      this._tone(130, 0.1, 'square', 0.045, 0, 80);
    }

    coin() {
      this._tone(987, 0.08, 'sine', 0.07, 0);
      this._tone(1318, 0.16, 'sine', 0.075, 0.065);
    }

    voucher() {
      this._tone(587, 0.07, 'triangle', 0.06, 0);
      this._tone(783, 0.08, 'triangle', 0.06, 0.06);
      this._tone(1046, 0.15, 'triangle', 0.065, 0.12);
    }

    toll() {
      this._tone(260, 0.14, 'sawtooth', 0.04, 0, 150);
    }

    event() {
      this._tone(440, 0.1, 'triangle', 0.06, 0);
      this._tone(554, 0.1, 'triangle', 0.06, 0.09);
      this._tone(659, 0.16, 'triangle', 0.065, 0.18);
    }

    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this._tone(f, 0.22, 'triangle', 0.075, i * 0.09);
      });
    }

    lose() {
      [392, 349.23, 311.13, 261.63].forEach((f, i) => {
        this._tone(f, 0.22, 'sine', 0.065, i * 0.11);
      });
    }
  }

  MoveMarket.Sound = new SoundFX();
})(typeof window !== 'undefined' ? window : globalThis);
