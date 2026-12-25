// The drummer. A groove for the section that stays itself while its ghosts and pushes breathe, accents in the hands,
// fills that are as long as the turn is important, and a crash where the turn lands.
import { clamp, mod } from './theory.js';
import { FILLS, GM, styleOf } from './styles.js';

const TOMS = { 1: 50, 2: 47, 3: 43 };
const at = (row, i) => (row ? row[i % row.length] : '.') || '.';
export class Drummer {
  constructor(R) { this.R = R; this.plan = null; this.hits = new Set(); this.doing = 'counting in'; this.fill = null; }
  // which steps the kick will play this bar (the bass lives there)
  kicks() { return this.plan ? this.plan.kick : new Set(); }
  bar(c) {
    const S = styleOf(c.style), slow = c.style === 'blues' && c.bpm < 76, set = (slow && S.slow) || S.drums, B = c.phase % 2, L = c.level;
    let G = set[L][B]; if (L === 2 && c.chorus && S.lift) G = S.lift[B];
    const R = this.R, soft = c.e < 0.35 || c.level === 0;
    const g = { ...G }, kick = new Set(), snare = new Map(), top = [];
    for (let i = 0; i < c.steps; i++) {
      const k = this.map(c, i); if (k == null) continue;
      if (at(g.k, k) !== '.') kick.add(i);
    }
    if (c.feel === 'double') { kick.clear(); for (const x of L ? [0, 4, 8, 12] : [0, 8]) if (x < c.steps) kick.add(x); if (B && L) kick.add(7); }
    // the odd extra push on the kick, from the fourth bar's looseness, and one dropped so it isn't a stamp
    if (c.feel === 'normal' && c.phase % 4 === 3 && c.level && c.style !== 'jazz' && c.style !== 'reggae' && R() < 0.7 && !c.fillAt) { const x = [6, 10, 14][Math.floor(R() * 3)]; if (kick.has(x) && x !== 0) kick.delete(x); else kick.add(x); }
    // the kick and the bass are one instrument: where the bass has its own idea, the foot goes with it
    if (c.bassRow && c.level && c.feel === 'normal' && !['jazz', 'blues', 'reggae'].includes(c.style)) {
      const hits = [...c.bassRow].map((x, i) => [x, i]).filter(([x, i]) => /[R8a75]/.test(x) && i % 8 !== 4 && i < c.steps).map((x) => x[1]);
      if (hits.length && hits.length <= 6) { for (const k of [...kick]) if (k && !hits.includes(k)) kick.delete(k); for (const h of hits) if (kick.size < 4 + (c.level > 1 ? 1 : 0)) kick.add(h); }
    }
    const gh = new Set(); if (!soft && c.feel === 'normal' && g.s) for (const x of S.ghosts) if (R() < 0.14 + 0.16 * c.e && at(g.s, x) === '.' && !kick.has(x)) gh.add(x);
    this.plan = { g, kick, ghosts: gh, snare, top, S }; return this.plan;
  }
  // half time stretches kick and snare over two bars; double time squeezes them into half of one. The hands keep the pulse.
  map(c, i) { if (c.feel === 'half') { const x = (c.bar % 2) * 8 + i / 2; return Number.isInteger(x) ? x : null; } return c.feel === 'double' ? (i * 2) % 16 : i; }
  step(c, s) {
    const P = this.plan; if (!P) return; const S = P.S, g = P.g, out = (n, v, d = 0.12, lay = 'h') => c.put('drums', n, d, v, S.lay[lay] || 0);
    const e = c.e, vol = 0.5 + 0.5 * e, R = this.R, F = c.fill;
    if (F && s >= F.at) { this.playFill(c, s, F, out); return; }
    const k = this.map(c, s);
    if (c.thin) { this.thin(c, s, out, vol); return; }
    // kick
    if (P.kick.has(s)) { const ch = k == null ? 'x' : at(g.k, k); out(GM.k, (ch === 'o' ? 0.24 : s === 0 ? 0.92 : 0.78) * (ch === 'o' ? 1 : vol) + 0.04, 0.2, 'k'); }
    let hands = 0; const hand = (n, v, d, lay) => { if (hands < 2) { hands++; out(n, v, d, lay); } };
    // backbeat, or its quiet cousin the rim
    const row = g.s ? 's' : 't', x = k == null ? '.' : at(g.s, k), y = k == null ? '.' : at(g.t, k);
    if (x !== '.') hand(x === 'o' ? 40 : GM.s, x === 'o' ? 0.17 + 0.1 * e : x === 'X' ? 0.95 * vol : 0.72 * vol, 0.15, 's');
    if (y !== '.') hand(GM.t, (y === 'X' ? 0.74 : y === 'o' ? 0.28 : 0.55) * (0.65 + 0.35 * e), 0.1, 't');
    if (P.ghosts.has(s) && x === '.' && c.feel === 'normal') hand(40, 0.14 + 0.1 * e + 0.05 * R(), 0.1, 's');
    void row;
    if (k != null && at(g.c, k) !== '.' && e > 0.6) hand(GM.c, 0.55 * vol, 0.15, 's');
    // the hand that keeps time: loud on the beat, softer on the and, softest between
    if ((c.crash && s === 0) || c.crashNow) { hand(c.crashNow || c.bar % 16 === 8 ? 57 : 49, 0.6 + 0.35 * e, 1.5, 'k'); return; }
    const acc = mod(s, 4) === 0 ? 0.74 : mod(s, 4) === 2 ? (c.style === 'reggae' ? 0.7 : 0.5) : 0.36, swell = 0.94 + 0.1 * Math.sin((c.bar * 16 + s) / 11);
    const q = c.feel === 'double' && s % 2 === 1 ? null : s;
    if (q == null) return;
    if (at(g.O, s) !== '.') { hand(GM.O, (g.O[0] === 'x' ? acc + 0.06 : 0.5) * vol * swell, g.O[0] === 'x' ? 0.4 : 0.35, 'h'); return; }
    for (const [r, n] of [['h', GM.h], ['r', GM.r], ['T', GM.T], ['S', GM.S]]) if (at(g[r], s) !== '.') {
      const ride = r === 'r', v = ride && c.style === 'jazz' ? (mod(s, 8) === 4 ? 0.62 : mod(s, 4) === 0 ? 0.52 : 0.36) : acc;
      hand(n, v * (0.62 + 0.42 * e) * swell * (0.95 + 0.1 * R()), ride ? 0.5 : 0.1, 'h'); break;
    }
    if (at(g.p, s) !== '.') out(GM.p, 0.42 * (0.7 + 0.3 * e), 0.1, 'p');
  }
  // almost nothing: the hat foot or a closed hat on the beat, a soft kick at the top
  thin(c, s, out, vol) {
    if (c.thin === 'air') return;
    if (c.thin === 'time') { if (s % 4 === 0) out(c.style === 'jazz' ? GM.r : GM.h, (s % 8 === 4 ? 0.36 : 0.28) * vol + 0.04, 0.1); if (c.style === 'jazz' && s % 8 === 4) out(GM.p, 0.3, 0.1); return; }
    if (s % 4 === 0) out(GM.p, s % 8 === 4 ? 0.36 : 0.24, 0.1); if (s === 0 && c.phase % 2 === 0) out(GM.k, 0.34, 0.2, 'k');
  }
  choose(c, len) {
    const F = c.style === 'reggae' ? FILLS.reggae : c.S.e > 0.5 ? FILLS.swing : c.level === 0 || c.style === 'lofi' ? FILLS.soft : FILLS, set = F[len === 4 ? 'small' : len === 8 ? 'half' : 'full'];
    let i = Math.floor(this.R() * set.length); if (set[i] === this.was) i = (i + 1) % set.length; this.was = set[i];
    return { at: c.steps - len, cells: set[i] };
  }
  // bar k of a drum solo: time and an idea, the idea again around the toms, something new, then a build out
  solo(c, k) {
    const R = this.R, pool = c.S.e > 0.5 || c.style === 'reggae' ? ['s.s.', 'gss.', '1.2.', '.ss.', 's..s', 'sss.', '2.3.', '..1.'] : ['s.ss', 'gsgs', '1.12', 's..s', '.ss1', 'k.ss', '2.33', 's.g.'], pick = () => pool[Math.floor(R() * pool.length)], beats = Math.floor(c.steps / 4), many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
    if (k % 4 === 0 || !this.idea) this.idea = [pick(), pick()];
    const m = this.idea, toms = (x, to) => x.replace(/[sg]/g, to), half = Math.floor(beats / 2);
    const cells = k % 4 === 0 ? many(half, (i) => m[i % 2]) : k % 4 === 1 ? many(beats, (i) => (i < half ? m[i % 2] : toms(m[i % 2], i % 2 ? '3' : '1'))) : k % 4 === 2 ? many(beats, () => pick()) : many(beats, (i) => (c.S.e > 0.5 ? ['s.s.', 'sss.', '1.2.', '2.3f'] : ['ssss', '1111', '2222', '33f3'])[Math.floor((i * 4) / beats)]);
    return { at: c.steps - cells.length, cells };
  }
  playFill(c, s, F, out) {
    const i = s - F.at, ch = F.cells[i] || '.', n = F.cells.length, rise = 0.6 + 0.4 * (i + 1) / n, v = clamp((0.5 + 0.45 * c.e) * rise * (i % 4 === 0 ? 1.06 : 0.92) * (0.96 + 0.08 * this.R()), 0.12, 0.97);
    if (ch === 's' || ch === 'f') out(GM.s, ch === 'f' ? Math.min(0.98, v * 1.15) : v, 0.15, 's'); else if (ch === 'g') out(40, v * 0.42, 0.1, 's'); else if (ch === 't') out(GM.t, v * 0.7, 0.1, 't'); else if (TOMS[ch]) out(TOMS[ch], v, 0.3, 'k'); else if (ch === 'k') out(GM.k, v, 0.2, 'k');
    if (i % 4 === 0 && ch !== 'k' && (c.level > 0 || i === 0)) out(GM.k, 0.66 * v + 0.1, 0.2, 'k');
    if (i % 4 === 0 && c.S.e > 0.5) out(GM.p, 0.35, 0.1, 'p');
  }
}
