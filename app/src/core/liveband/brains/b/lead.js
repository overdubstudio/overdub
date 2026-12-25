// Lines: answers in the player's breaths, solos and trades. A phrase borrows the rhythm of what the player just said
// when there is one, moves mostly by step, sits on chord tones where it counts, and comes to rest.
import { clamp, mod } from './theory.js';

const BANK = { swing: [[0, 2, 4, 6, 8, 10, 12], [2, 4, 6, 8, 12, 14], [0, 4, 6, 8, 9, 10, 12], [0, 1, 2, 4, 8, 10]], six: [[0, 3, 6, 7, 8, 11, 14], [2, 3, 4, 7, 10, 12], [0, 2, 3, 6, 8, 10, 11, 12], [0, 3, 4, 6, 10]], eight: [[0, 4, 6, 8, 12], [0, 2, 4, 6, 8, 12, 14], [2, 4, 6, 10, 12], [0, 6, 8, 14]] };
const HOT = { swing: [[0, 2, 4, 5, 6, 8, 10, 12, 14], [0, 1, 2, 4, 6, 8, 9, 10, 12]], six: [[0, 2, 3, 4, 6, 7, 8, 10, 11, 12], [0, 3, 4, 5, 6, 8, 11, 12, 14]], eight: [[0, 2, 4, 6, 7, 8, 10, 12], [0, 3, 6, 8, 10, 12, 13, 14], [0, 2, 3, 4, 6, 8, 12]] };
export class Lead {
  constructor(R) { this.R = R; this.q = []; this.at = 67; this.dir = 1; this.motif = null; this.top = 74; this.was = -1; }
  stop() { this.q = []; }
  get on() { return this.q.length > 0; }
  // plan a phrase of `beats` starting at beat t0. `arc` 0..1 is how far into a solo it is: solos climb.
  phrase(c, t0, beats, { part, borrow = null, heat = 0.5, solo = false, arc = 0.4 } = {}) {
    const R = this.R, kind = c.S.e > 0.5 ? 'swing' : ['funk', 'neosoul', 'lofi'].includes(c.style) ? 'six' : 'eight', steps = Math.round(beats * 4); let on = [], turns = null;
    if (borrow && borrow.length >= 3) { const b0 = Math.floor(borrow[0].beat + 0.1) * 4, seen = new Set(); for (const n of borrow) { const s = c.P.sixteenth(n.beat) - b0; if (s < steps && !seen.has(s)) { seen.add(s); on.push(s); } } }
    // say it, say it again a little differently, then say something else
    if (on.length < 3 && solo && this.motif && this.motif.n < 2 && R() < 0.7) { on = this.motif.on.filter((s) => s < steps); turns = this.motif.turns; this.motif.n++; if (R() < 0.5 && on.length > 3) on = [...on.slice(0, -1), Math.min(steps - 1, on[on.length - 1] + 2)]; }
    if (on.length < 3) {
      on = []; const pool = heat > 0.55 ? [...HOT[kind], ...BANK[kind]] : BANK[kind]; let i = Math.floor(R() * pool.length); if (i === this.was) i = (i + 1) % pool.length; this.was = i;
      for (let b = 0; b < steps; b += 16) for (const s of pool[(i + b / 16) % pool.length]) if (b + s < steps) on.push(b + s); this.motif = null;
    }
    on = [...new Set(on)].sort((a, b) => a - b);
    if (!turns) { turns = []; let d = R() < 0.5 + (0.45 - arc) * 0.3 ? 1 : -1, left = 2 + Math.floor(R() * 3); for (let i = 0; i < on.length; i++) { if (left-- <= 0) { d *= -1; left = 2 + Math.floor(R() * 3); } turns.push(d); } }
    if (!this.motif) this.motif = { on, turns, n: 0 };
    this.part = part; this.top = part === 'bass' ? 50 + 5 * arc : 70 + 10 * arc; if (part === 'bass' && this.at > 57) this.at = 43; else if (part !== 'bass' && this.at < 57) this.at = 67; this.solo = solo;
    this.q = on.map((s, i) => ({ t: t0 + s / 4, dir: turns[i] ?? -1, d: Math.min(1.8, ((on[i + 1] ?? s + 6) - s) / 4) * (R() < 0.25 ? 0.5 : 0.92), last: i === on.length - 1, v: 0.6 + 0.18 * Math.sin(Math.PI * (i + 1) / (on.length + 1)) + 0.12 * heat + (solo ? 0.06 : 0) }));
  }
  step(c, lo = 58, hi = 81) {
    while (this.q.length && this.q[0].t < c.t - 0.01) this.q.shift();
    if (!this.q.length || this.q[0].t > c.t + 0.01) return;
    const n = this.q.shift(), v = c.v, K = c.H.key, R = this.R, strong = c.s % 4 === 0 || n.last, blue = c.style === 'blues' || c.style === 'rock' || c.style === 'funk';
    const pent = new Set((K.minor || (blue && c.style !== 'rock' && v.q === '7') ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map((i) => (K.root + i) % 12)); let best = null;
    this.dir = this.at > Math.min(hi - 3, this.top + 5) ? -1 : this.at < Math.max(lo + 3, this.top - 11) ? 1 : n.dir;
    for (let p = Math.max(lo, this.at - 9); p <= Math.min(hi, this.at + 9); p++) {
      const pc = mod(p, 12), ch = v.set.has(pc), ok = ch || (blue || K.scale.includes('Pent') ? pent.has(pc) : K.pcs.has(pc)); if (!ok || (!ch && v.clash[pc] > 0.4 && !(blue && !strong && pent.has(pc)))) continue;
      const st = p - this.at, k = (strong ? (ch ? 0 : 2.2) : ch ? 0.2 : 0) + Math.abs(Math.abs(st) - 2.2) * 0.4 + (Math.sign(st) === this.dir ? 0 : 0.9) + (st === 0 ? 1.3 : 0) + (n.last && pc !== v.root && pc !== (v.root + (v.third || 7)) % 12 ? 0.8 : 0) + R() * 0.9; if (!best || k < best[1]) best = [p, k];
    }
    if (!best) return; this.at = best[0]; c.put(this.part, best[0], Math.max(0.12, n.last ? Math.max(n.d, 1) : n.d), clamp(n.v * (0.55 + 0.45 * c.e)), c.S.lay[this.part]);
  }
}
