// The bass player. Lives in the kick's holes, says the root when the chord turns, and spends the end of a chord walking
// to the next one: the approach note is chosen from where the next root will actually be played.
import { clamp, inRange, mod } from './theory.js';
import { pair, styleOf } from './styles.js';

const LO = 28, HI = 48;
export class Bassist {
  constructor(R) { this.R = R; this.last = 36; this.root = null; this.until = 0; this.doing = 'listening for the root'; this.dir = 1; }
  rootAt(pc) { const a = this.root == null ? 35 : 0.55 * this.root + 0.45 * 35; return inRange(pc, a, LO, 43); }
  // a root if we are fairly sure of it; if not, the one low note that fits everything it could be
  home(v) { if (v.conf > 0.42) return v.bass; let b = v.root; for (let i = 0; i < 12; i++) if (v.memb[i] > v.memb[b] + 0.08) b = i; return b; }
  row(c) { if (c.feel === 'double' && c.level && c.style !== 'jazz' && c.style !== 'blues') return c.phase % 2 ? 'R.R.R.R.R.R.5.a.' : 'R.R.R.R.R.R.R.R.'; return pair(c.style, 'bass', clamp(Math.round(c.level + (c.solo === 'bass' ? 1 : 0) + c.busy.bass), 0, 2), c.vary)[c.phase % 2]; }
  cell(c, s, row) { const k = c.feel === 'half' ? ((c.bar % 2) * 8 + s / 2) : s; return Number.isInteger(k) ? row[k % row.length] : '.'; }
  // the way into the next chord: a step below, a step above, or its fifth, by style
  lead(c, v, N, last) {
    const target = this.rootAt(N.bass ?? N.root), K = c.H.key, from = this.last, chroma = c.style === 'jazz' || c.style === 'blues' || c.style === 'neosoul' || c.style === 'funk';
    const opts = [target - 1, target + 1, target - 2, target + 2, target + 7, target - 5].filter((p) => p >= LO && p <= HI && p !== from);
    const cost = (p) => { const pc = mod(p, 12), d = Math.abs(p - target), inK = K.pcs.has(pc) || v.set.has(pc); return (inK ? 0 : chroma && d === 1 && last ? 0.6 : 5) + Math.abs(p - from) * 0.22 + (d === 1 ? 0 : d === 2 ? 0.3 : 1.1) + (p > from === target > p ? 0 : 0.4) + (p === this.wasLead ? 0.9 : 0); };
    return (this.wasLead = opts.sort((a, b) => cost(a) - cost(b))[0] ?? target);
  }
  tone(tok, v, root) {
    const has = (iv) => v.set.has((v.root + iv) % 12), f = has(7) ? 7 : has(6) ? 6 : has(8) ? 8 : 7, up = (iv) => (root + iv <= HI ? root + iv : root + iv - 12);
    const r = root + mod(v.root - root, 12) - (mod(v.root - root, 12) > 6 ? 12 : 0);
    if (tok === '5') return r + f <= 45 ? r + f : r + f - 12; if (tok === 'l') return r + f - 12 >= LO ? r + f - 12 : up(f);
    if (tok === '8') return r + 12 <= HI ? r + 12 : r; if (tok === '3') return v.third ? up(v.third) : r;
    if (tok === '7') return has(10) ? up(10) : has(11) ? up(9) : v.minor ? up(10) : up(9); return r;
  }
  walk(c, v, N, s, S) {
    const beat = Math.floor(s / 4), k = s % 4, left = N ? N.beat - c.t : 99;
    if (k === 2 && ((c.style === 'blues' && c.level === 2 && c.bpm < 150 && (beat === 1 || beat === 3 || c.phase % 2)) || (c.style === 'jazz' && this.R() < 0.07 + 0.08 * c.e))) return [left <= 0.6 ? this.lead(c, v, N.view, true) : this.last, 0.24, 0.5, true];
    if (k !== 0) return null;
    const root = this.rootAt(this.home(v)); if (v.conf < 0.44) return [root, 0.85, 0.8];
    if (beat === 0 || v.root !== this.said) { this.said = v.root; if (beat === 0 && c.sameChord && c.style === 'jazz' && this.R() < 0.5) { const t = this.tone(this.last > 38 ? 'l' : '5', v, root); return [t, 0.92, 0.8]; } return [root, 0.92, 0.86]; }
    if (left <= 1.01) return [this.lead(c, v, N.view, true), 0.9, 0.78];
    if (c.style === 'blues' && !v.minor && !c.H.key.minor) { const up = [0, 4, 7, 9, 10, 9, 7, 4], i = (beat + (c.phase % 2 ? 4 : 0)) % 8; const p = root + (c.sameChord || c.phase % 2 === 0 || c.barsOnChord ? up[i] : up[beat % 8]); return [p > 50 ? p - 12 : p, 0.9, 0.78]; }
    // walk through the chord and its scale toward where the next root sits
    const target = N && left < 5 ? this.rootAt(N.view.root) : root + (this.dir > 0 ? 7 : -5), goal = this.last + (target - this.last) / Math.max(1.4, Math.min(left, 4 - beat + 0.4)), K = c.H.key; let best = null;
    for (let p = LO; p <= HI; p++) { const pc = p % 12, ch = v.set.has(pc); if (!ch && (!K.pcs.has(pc) || v.clash[pc] > 0.3)) continue; const st = Math.abs(p - this.last); if (!st) continue; const cost = Math.abs(p - goal) * 0.5 + (ch ? 0 : beat === 2 ? 1.6 : 0.9) + (st > 5 ? 1.4 : 0) + (st > 7 ? 2 : 0) + (p === this.older ? 1.6 : 0) + this.R() * 0.8; if (!best || cost < best[1]) best = [p, cost]; }
    if (beat === 1 && this.R() < 0.4) this.dir *= -1;
    return [best ? best[0] : root, 0.92, 0.76];
  }
  step(c, s) {
    const S = styleOf(c.style), v = c.v, t = c.t, R = this.R, say = (p, d, vel) => { this.older = this.last; this.last = p; this.until = t + d; c.put('bass', p, d, vel, S.lay.bass); };
    const vol = 0.52 + 0.42 * c.e, N = c.N, left = N ? N.beat - t : 99, home = this.home(v);
    if (c.hit) { if (s === 0) { this.root = this.rootAt(home); this.said = v.root; say(this.root, c.hit === 'ring' ? 5 : 0.3, 0.9 * vol + 0.05); } return; }
    if (c.thin === 'air') return;
    if (c.thin) { this.doing = 'one low note, held'; if (s === 0 || (v.root !== this.said && v.conf > 0.7 && s % 4 === 0)) { this.said = v.root; this.root = this.rootAt(home); say(this.root, clamp(Math.min(left, 4 - s / 4), 0.5, 3.6), 0.42 * vol + 0.12); } return; }
    if (c.fill && c.fill.at <= s && c.fill.cells.length > 8 && c.level === 2 && s % 4 === 0) { const p = left <= 1.01 && v.conf > 0.6 ? this.lead(c, v, N.view, true) : this.rootAt(home); say(p, 0.8, 0.8 * vol); return; }
    const row = this.row(c);
    if (row === 'walk' || (row === 'two' && (s % 8 === 0 || (s === 12 && left <= 1.01)))) {
      if (row === 'two') { const r = this.rootAt(home); this.doing = 'two to the bar'; if (s === 0 || v.root !== this.said) { this.root = r; this.said = v.root; say(r, s === 0 ? 1.8 : 1, 0.74 * vol); } else if (s === 8) say(v.conf > 0.6 ? this.tone(r > 36 ? 'l' : '5', v, r) : r, left <= 2 ? 0.9 : 1.75, 0.66 * vol); else if (N) say(this.lead(c, v, N.view, true), 0.85, 0.62 * vol); return; }
      const w = this.walk(c, v, N, s, S); if (!w) return; if (w[0] % 12 === v.root) this.root = w[0] > 43 ? w[0] - 12 : w[0];
      this.doing = N && left < 4 && N.view.conf > 0.6 ? `walking to ${N.view.name.replace(/(maj7|m7b5|m7|7|m)$/, '')}` : 'walking'; say(w[0], w[1] * (k3(s) ? 0.5 : 1), w[2] * vol * (0.94 + 0.1 * R())); return;
    }
    const tok = row === 'two' || row === 'walk' ? '.' : this.cell(c, s, row), moved = v.root !== this.said && this.said != null && v.conf > 0.55;
    const next = () => { for (let i = 1; i < 16; i++) { const q = s + i; const r = q < c.steps ? this.cell(c, q, row) : q === c.steps ? 'R' : null; if (r == null) return i; if (r !== '.') return i; } return 8; };
    if (s === 0 && tok === '.' && c.style === 'reggae') this.doing = 'leaving the one empty';
    if (tok === '.') { // the chord turned under a rest: say so now, not at the next pattern hit
      if (moved && s % 2 === 0 && (next() > 1 || s % 4 === 0)) { this.said = v.root; this.root = this.rootAt(home); say(this.root, clamp(Math.min(next() / 4, left), 0.25, 2) * S.bassArt, 0.8 * vol); this.doing = `moving to ${v.name}`; } return;
    }
    if (tok === 'x') { c.put('bass', this.root ?? 36, 0.07, 0.26 * vol + 0.05, S.lay.bass); return; }
    let len = next() / 4, p, vel = s === 0 ? 0.9 : s % 4 === 0 ? 0.8 : 0.7;
    const lead = N && left <= 1.01 && N.view.conf > 0.5 && v.conf > 0.5 && !c.pads;
    if (s === 0 || tok === 'R' || v.root !== this.said || v.conf < 0.55) { this.root = this.rootAt(home); this.said = v.root; p = this.root; }
    if (tok !== 'R' && v.conf >= 0.55) p = tok === 'a' ? (lead ? this.lead(c, v, N.view, left <= 0.51) : this.tone(R() < 0.5 ? '5' : '8', v, this.root)) : this.tone(tok, v, this.root);
    else if (tok === 'R' && lead && left <= 0.51 && c.phase % 2) p = this.lead(c, v, N.view, true);
    if (p == null) p = this.root;
    // in the fourth bar, one more note on the way
    if (tok === 'a' && lead) this.doing = `leading into ${N.view.name}`; else if (s === 0) this.doing = v.conf < 0.5 ? 'on a note that fits either way' : c.style === 'reggae' ? 'round and heavy under you' : c.level === 0 ? 'long roots' : `with the kick on ${v.name}`;
    len = Math.min(len, left + 0.001, 3.8); if (!c.settled) len = Math.min(len, 0.5);
    say(p, Math.max(0.12, len * (tok === '8' && c.style === 'funk' ? 0.5 : S.bassArt)), vel * vol * (0.95 + 0.08 * R()));
  }
}
const k3 = (s) => s % 4 === 2;
