/*
  The bell.
  A single tower bell, synthesised from the partials of a true-harmonic
  English church bell (hum, prime, tierce, quint, nominal and the upper
  partials), each one a slow-beating pair, with a soft clapper strike and
  a small stone-room reverberation. Made from first principles here, so it
  carries no licence from any recording.
*/
(function (root) {
  'use strict';

  // ratio to the strike note, loudness, decay time (s), beat (Hz)
  const PARTIALS = [
    [0.500, 0.50, 11.0, 0.35], // hum
    [1.000, 0.46, 7.5, 0.55],  // prime (strike note)
    [1.193, 0.40, 6.0, 0.80],  // tierce, the minor third that makes it a church bell
    [1.498, 0.16, 4.6, 0.40],  // quint
    [2.000, 0.52, 4.2, 0.90],  // nominal
    [2.510, 0.14, 2.8, 1.10],  // deciem
    [2.672, 0.10, 2.5, 0.70],  // undeciem
    [3.006, 0.15, 2.1, 1.30],  // upper fifth
    [4.022, 0.07, 1.4, 1.60],  // upper octave
    [5.040, 0.045, 0.9, 2.00],
    [6.110, 0.03, 0.6, 2.40]
  ];

  function render(sampleRate, opts) {
    opts = opts || {};
    const f0 = opts.pitch || 207.65;      // A-flat below middle C
    const seconds = opts.seconds || 16;
    const n = Math.floor(sampleRate * seconds);
    const dry = new Float32Array(n);
    const TAU = Math.PI * 2;

    // tonal body
    for (const [ratio, amp, decay, beat] of PARTIALS) {
      const f = f0 * ratio;
      if (f > sampleRate / 2 - 500) continue;
      const fb = f + beat;                 // second of the doublet
      const k = Math.exp(-1 / (decay * sampleRate));
      // upper partials speak first and brightest at the strike
      const bright = ratio >= 2 ? 1.0 : 0.85;
      let env = amp * bright;
      const ph1 = Math.random() * TAU, ph2 = Math.random() * TAU;
      const w1 = TAU * f / sampleRate, w2 = TAU * fb / sampleRate;
      const mix2 = 0.45;
      for (let i = 0; i < n; i++) {
        dry[i] += env * (Math.sin(w1 * i + ph1) + mix2 * Math.sin(w2 * i + ph2));
        env *= k;
        if (env < 1e-6) break;
      }
    }

    // clapper strike: a short, dark knock
    let lp = 0, seed = 12345;
    const strikeLen = Math.floor(sampleRate * 0.06);
    for (let i = 0; i < strikeLen; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const noise = seed / 0x3fffffff - 1;
      lp += 0.18 * (noise - lp);
      dry[i] += lp * 0.35 * Math.exp(-i / (sampleRate * 0.012));
    }

    // attack ramp so nothing clicks
    const atk = Math.floor(sampleRate * 0.004);
    for (let i = 0; i < atk; i++) dry[i] *= i / atk;

    // small stone room: four combs into two allpasses (Schroeder)
    const out = new Float32Array(n);
    const scale = sampleRate / 44100;
    const combs = [1557, 1617, 1491, 1422].map(d => ({ buf: new Float32Array(Math.floor(d * scale * 1.6)), i: 0, store: 0 }));
    const aps = [556, 441].map(d => ({ buf: new Float32Array(Math.floor(d * scale)), i: 0 }));
    const fb = 0.84, damp = 0.3, wet = 0.22;
    for (let i = 0; i < n; i++) {
      const x = dry[i];
      let s = 0;
      for (const c of combs) {
        const y = c.buf[c.i];
        c.store = y * (1 - damp) + c.store * damp;
        c.buf[c.i] = x + c.store * fb;
        c.i = (c.i + 1) % c.buf.length;
        s += y;
      }
      s *= 0.25;
      for (const a of aps) {
        const b = a.buf[a.i];
        const y = -s + b;
        a.buf[a.i] = s + b * 0.5;
        a.i = (a.i + 1) % a.buf.length;
        s = y;
      }
      out[i] = x + wet * s;
    }

    // gentle fade at the very end, then normalise
    const fade = Math.floor(sampleRate * 1.5);
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
    const g = 0.89 / (peak || 1);
    for (let i = 0; i < n; i++) out[i] *= g;
    return out;
  }

  root.Bell = { render };
  if (typeof module !== 'undefined') module.exports = { render };
})(typeof window !== 'undefined' ? window : globalThis);
