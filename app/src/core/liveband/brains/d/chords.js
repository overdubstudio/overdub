// What chord is it, and what comes next. A Bayesian filter over 120 chords in half-beat cells:
//   evidence   every note, held note or slice of audio spectrum in a cell says how well each chord explains it
//   experts    several ideas of what the next cell will be (it stays; the round from 1, 2, 3, 4, 8, 12 bars ago; the
//              last time this run of chords was heard; rounds people play in this style; a section heard before), each
//              believed as far as its guesses have been right lately
// The forecast is mixed in before the player's hands land, so the band arrives with them; their notes then settle it.
// Everything the players need ("which notes are safe now") is read off the same distribution.
import { parseChord } from '../../../jam.js';
import { CH, NC, NQ, QS, clamp, chordPrior, foldQuality, makeKey, mod, nameOf, normal, rounds, smear, chordId } from './theory.js';

const LOOPS = [1, 2, 3, 4, 8, 12];
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export class Harmony {
  constructor({ key, style, bpb }) {
    this.cpb = Math.round(bpb * 2); this.style = style; this.bpb = bpb; this.told = !!key; this.sure = !!key;
    this.cells = []; this.held = new Map(); this.hist = new Float64Array(12); this.pinned = null; this.pads = false; this.scored = -1; this.chart = null; this.marks = [];
    this.pcAll = 0; this.setKey(makeKey(key || { root: 'C', scale: 'major' }), true);
  }
  setKey(key, fresh = false) {
    this.key = key; this.prior = chordPrior(key, this.style); this.rounds = rounds(key, this.style);
    const old = this.experts || [], keep = (id, w) => (fresh ? w : (old.find((e) => e.id === id) || { w }).w);
    this.experts = [{ id: 'stay', w0: 0.35 }, ...LOOPS.map((L) => ({ id: 'loop' + L, L, w0: [0.03, 0.08, 0.02, 0.22, 0.1, this.style === 'blues' ? 0.12 : 0.012][LOOPS.indexOf(L)] })), { id: 'recall', w0: 0.3 }, { id: 'own', w0: 0.3 }, ...this.rounds.map((r, i) => ({ id: 'round' + i, round: r, w0: r.w }))];
    for (const e of this.experts) e.w = keep(e.id, e.w0);
    this.forecast = null;
  }
  // told to go to another key: the round goes with it, as heard, so many semitones up
  move(up) { const turn = (F) => { if (!F) return F; const o = new Float64Array(NC); for (let k = 0; k < NC; k++) o[(k + up * NQ) % NC] = F[k]; return o; }; for (const c of this.cells) { c.F = turn(c.F); c.E = turn(c.E); c.pred = turn(c.pred); c.keep = null; c.lab = null; c.v = null; c.own = null; c.over = true; } this.forecast = null; this.doubt = 0; }
  setStyle(style) { this.style = style; this.setKey(this.key); }
  // a round the band was asked to play: [[{root, quality}...] a bar]
  setChart(bars, from) { this.chart = bars ? { from: Math.round(from * 2), cells: bars.flatMap((b) => Array.from({ length: this.cpb }, (_, i) => { const c = b[Math.min(b.length - 1, Math.floor(i * b.length / this.cpb))]; return { d: smear2(c), name: c.name }; })) } : null; this.forecast = null; }

  /* ---------------------------------------------------------------- hearing */
  cellOf(beat) { return Math.max(0, Math.floor((beat + 0.1) * 2)); }
  note(id, p, v, beat) {
    const c = this.ensure(this.cellOf(beat)), pc = p % 12; this.held.set(id, { p, v, beat });
    c.w[pc] = Math.min(1, Math.max(c.w[pc], 0.7 + 0.3 * v)); if (p < c.low) c.low = p; c.n++; c.on.push([p, beat]);
    this.hist[pc] += 0.3 + v * 0.7; if (!this.pcAll) this.begin(c.i); this.pcAll++;
    c.stale = true; this.resolve(c.i);
    if (!this.sure && (this.pcAll === 4 || this.pcAll % 6 === 0)) this.readKey();
  }
  // memory.js has put a name to a chord struck in this cell
  name(ch, beat, s) { const c = this.ensure(this.cellOf(beat)); c.named = { root: ch.root, third: ch.pcs.includes((ch.root + 3) % 12) ? 3 : ch.pcs.includes((ch.root + 4) % 12) ? 4 : null, s }; c.stale = true; this.resolve(c.i); }
  begin(i) { this.firstCell = i; this.origin = i - (i % this.cpb); this.dirty = Math.min(this.dirty ?? Infinity, this.origin); }
  off(id) { this.held.delete(id); }
  chroma(ev) {
    if (!(ev.level > 0.02)) return;
    const c = this.ensure(this.cellOf(ev.beat)); let m = 1e-9; for (const x of ev.chroma) if (x > m) m = x;
    c.a = c.a || { w: new Float64Array(12), n: 0, bass: new Float64Array(12) }; c.a.n++;
    for (let i = 0; i < 12; i++) { const x = ev.chroma[i] / m; c.a.w[i] += (x - c.a.w[i]) / c.a.n; this.hist[i] += x * 0.12; }
    if (ev.bass >= 0) c.a.bass[ev.bass]++;
    if (!this.pcAll) this.begin(c.i); this.pcAll += 0.5; c.stale = true; this.resolve(c.i); if (!this.sure && this.pcAll % 6 === 0) this.readKey();
  }
  said(name, beat) {
    const ch = parseChord(name, this.key.given); if (!ch) return;
    this.pads = true; this.pinned = { name: ch.name, id: chordId(ch.root, foldQuality(ch.quality)), bass: ch.bass, pcs: ch.pcs };
    const c = this.ensure(this.cellOf(beat)), was = this.pinned0; if (c.pred && was != null) { const free = this.guessFree(c.i); this.proven = free === CH[this.pinned.id].root ? (this.proven || 0) + 1 : 0; } this.pinned0 = this.pinned.id; c.pin = this.pinned; for (const pc of ch.pcs) this.hist[pc] += 1; this.evidence(c); this.resolve(c.i); if (!this.sure) this.readKey();
  }
  // how well each chord explains a cell
  evidence(c) {
    const E = c.E = new Float64Array(NC);
    if (c.pin) { for (const x of CH) E[x.i] = x.i === c.pin.id ? 0 : x.root === CH[c.pin.id].root ? -7 : -12; c.has = 3; return; }
    let w = c.w, low = c.low, distinct = 0, soft = 1;
    if (c.a) { w = c.w.map((x, i) => Math.max(x, clamp((c.a.w[i] - 0.22) * 1.6))); const b = c.a.bass.indexOf(Math.max(...c.a.bass)); if (c.a.bass[b] > 0 && low > 90) low = 36 + b; soft = 0.75; }
    for (let i = 0; i < 12; i++) if (w[i] > 0.35) distinct++;
    if (!distinct) { c.has = 0; return; }
    // struck together is a chord; one after another is a line, and a line only leans
    let most = 0; for (const [, t] of c.on) most = Math.max(most, new Set(c.on.filter((o) => o[1] >= t && o[1] < t + 0.13).map((o) => o[0] % 12)).size);
    // a microphone hears the overtones too: two loud pitch classes and a haze is still a power chord
    if (c.a) { let loud = 0; for (let i = 0; i < 12; i++) if (w[i] > 0.45) loud++; if (loud === 2) most = 2; }
    const K = this.key, block = !!c.a || most >= 3 || (most === 2 && distinct === 2), strong = c.i % 2 === 0 ? 1 : 0.65;
    for (const x of CH) {
      let s = 0;
      for (let pc = 0; pc < 12; pc++) {
        if (w[pc] < 0.05) { if (block && x.set.has(pc)) { const iv = mod(pc - x.root, 12); s -= iv === 0 ? 1.7 : iv === 3 || iv === 4 ? 1.3 : iv === 7 ? 0.7 : 1.5; } continue; }
        const iv = mod(pc - x.root, 12);
        if (x.set.has(pc)) { if (block) s -= (1 - w[pc]) * 0.8; else s += w[pc] * strong * (iv === 0 ? 0.35 : iv === 10 || iv === 11 ? -0.25 : 0.1); continue; }
        const colour = iv === 2 || (iv === 9 && x.third === 4) || (iv === 5 && x.minor) || (x.q === '5' && !block && K.pcs.has(pc)) || (K.blues && iv === 3 && x.q === '7');
        s -= w[pc] * (block ? (colour ? (iv === 2 && x.iv.length > 3 ? 1.3 : iv === 5 ? 1.8 : 2.2) : K.pcs.has(pc) ? 3.3 : 4) : strong * (colour ? 0.8 : K.pcs.has(pc) ? 1.15 : 1.9));
      }
      if (low < 90) { const iv = mod(low - x.root, 12), deep = low < 50 ? 1 : block ? 0.35 : 0; s += deep * (iv === 0 ? 1.6 : iv === 7 ? (most === 2 ? 1.6 : 0.4) : x.set.has(mod(low, 12)) ? -0.3 : -1.6); }
      if (c.a && x.q === 'sus4') s -= 0.8;
      E[x.i] = s * soft * (block ? 1.9 : 1);
      // the hand that struck three notes at once has named the chord: a strong habit must not talk over it
      if (c.named) { const n = c.named; if (x.root === n.root && (n.third == null || x.third == null || x.third === n.third)) E[x.i] += 6 * n.s; }
    }
    c.has = block ? 2 : 1;
  }
  ensure(i) {
    if (this.cells.length <= i) this.flush();
    while (this.cells.length <= i) {
      const n = this.cells.length, c = { i: n, w: new Float64Array(12), low: 99, n: 0, on: [], has: 0, E: null, F: null, rung: false, lab: null, keep: null, pred: null, guess: null, over: false, stale: false, named: null, pin: null, a: null, v: null, own: undefined };
      this.cells.push(c);
      this.score(n - 2); this.filter(n);
    }
    return this.cells[i];
  }
  // what is still ringing under their fingers counts too, once the cell has really begun (before that it may be about
  // to change)
  tick(now) {
    const i = Math.floor(now * 2), c = this.cells[i]; if (!c || c.rung || now < i / 2 + 0.2 || c.pin) return; c.rung = true; let any = false;
    for (const h of this.held.values()) { const age = i / 2 - h.beat; if (age > 0.2 && age < 10) { any = true; c.w[h.p % 12] = Math.max(c.w[h.p % 12], 0.6); if (h.p < c.low) c.low = h.p; c.n++; c.on.push([h.p, h.beat]); } }
    if (any) { c.stale = true; this.resolve(i); }
  }
  // heard now, worked out once when somebody asks
  resolve(i) { this.dirty = Math.min(this.dirty ?? Infinity, i); this.forecast = null; }
  flush() {
    if (this.dirty == null || this.dirty === Infinity) return; const from = this.dirty; this.dirty = null; this.version = (this.version || 0) + 1;
    for (let k = from; k < this.cells.length; k++) { const c = this.cells[k]; if (c.stale) { c.stale = false; this.evidence(c); } this.filter(k); }
  }

  /* ---------------------------------------------------------------- predicting */
  hazard(i) { const b = i % this.cpb; const h = b === 0 ? 0.42 : b === this.cpb / 2 ? 0.18 : b % 2 === 0 ? 0.035 : 0.012; return this.pads ? h * 0.12 : h; }
  label(i) { const c = this.cells[i]; if (!c || !c.F) return -1; if (c.lab == null) { let b = 0; for (let k = 1; k < NC; k++) if (c.F[k] > c.F[b]) b = k; c.lab = CH[b].root * 2 + (CH[b].minor ? 1 : 0); } return c.lab; }
  // where the last few bars have been heard before, and what followed: [{ at, m }]
  recall(end) {
    const lab = this.label(end); for (const x of this.rec || []) if (x.end === end && x.lab === lab && x.v === this.version) return x.list;
    const list = [], cpb = this.cpb, from = Math.max(0, end - 640), L = new Int16Array(end - from + 1); for (let i = from; i <= end; i++) L[i - from] = this.label(i);
    for (let j = end - cpb; j >= from; j -= 1) { // the last eighty bars are memory enough
      if ((end - j) % cpb !== 0 && (end - j) % (cpb / 2) !== 0) continue;
      let m = 0, miss = 0; while (m < 64 && j - m >= from) { if (L[j - m - from] !== L[end - m - from] && ++miss > m / 12) break; m++; }
      if (m >= 2) list.push({ at: j, w: Math.min(m, 40) ** 1.6 * ((end - j) % cpb ? 0.12 : 1) * ((end - j) % (cpb * 4) ? 1 : 1.5) * 0.995 ** (end - j), m });
    }
    list.sort((a, b) => b.w - a.w); list.length = Math.min(list.length, 14);
    this.rec = [{ end, lab, v: this.version, list }, ...(this.rec || []).slice(0, 3)]; return list;
  }
  // each expert's guess for cell `i`, knowing cells up to `end`
  guess(e, i, end) {
    if (e.L) { let j = i - e.L * this.cpb; while (j > end) j -= e.L * this.cpb; return j >= 0 && this.cells[j].F ? this.cells[j].F : null; }
    if (e.round) return e.round.bars[mod(Math.floor((i - (this.origin || 0)) / this.cpb), e.round.bars.length)] || null;
    if (e.id === 'own') return this.own ? this.own(i) : null;
    if (e.id === 'recall') {
      const list = this.recall(end), d = new Float64Array(NC); let t = 0; e.m = 0;
      for (const r of list) { const c = this.cells[r.at + i - end]; if (!c || r.at + i - end > end) continue; t += r.w; e.m = Math.max(e.m, r.m); for (let k = 0; k < NC; k++) d[k] += r.w * c.F[k]; }
      if (!t) return null; for (let k = 0; k < NC; k++) d[k] /= t; return d;
    }
    return null;
  }
  // a stock round that was wrong at this very bar last time around is not believed about it again
  fits(e, i, g, end) {
    const j = i - e.round.bars.length * this.cpb, c = j <= end && this.cells[j]; if (!c || !c.has || j < (this.origin || 0)) return true;
    let same = 0; for (let r = 0; r < 12; r++) { let a = 0, b = 0; for (let q = 0; q < NQ; q++) { a += g[r * NQ + q]; b += c.F[r * NQ + q]; } same += Math.min(a, b); } return same > 0.3;
  }
  // what the experts would have said without the pads' caution: the root they pointed to
  guessFree(i) { this.flush(); const p = this.pads, h = this.chart; this.pads = false; this.chart = null; const d = this.mix(i, i - 1); this.pads = p; this.chart = h; return this.view(d).root; }
  // the forecast for cell i from what is known up to `end` (< i)
  mix(i, end, keep = null) {
    const prev = this.cells[end], out = new Float64Array(NC), base = prev ? prev.F : this.prior;
    // nobody has played a note yet: home, if we were told where that is
    if (!this.pcAll && !this.pads && !this.chart) return smear(this.key.root, this.key.blues ? '7' : this.key.minor ? 'm' : '', this.style);
    if (this.chart && i >= this.chart.from) { const d = this.chart.cells[(i - this.chart.from) % this.chart.cells.length].d; for (let k = 0; k < NC; k++) out[k] = 0.985 * d[k] + 0.015 * base[k]; return out; }
    let h = 0; for (let j = end + 1; j <= i; j++) h = 1 - (1 - h) * (1 - this.hazard(j));
    if (!prev) h = 1;
    const stay = new Float64Array(NC); for (let k = 0; k < NC; k++) stay[k] = (1 - h) * base[k] + h * this.prior[k];
    let tot = 0, hold = 0; const G = [];
    const line = i % this.cpb !== 0 && Math.floor(i / this.cpb) === Math.floor(end / this.cpb) && prev;
    for (const e of this.experts) {
      if (e.id === 'stay') { G.push([e, stay, e.w]); tot += e.w; continue; }
      if (e.w < 0.004 && e.id !== 'own' && (!keep || (e.round && i % this.cpb))) continue; let g = this.guess(e, i, end); if (!g) { if (keep) keep.push([e, null]); continue; }
      // inside a bar an old round only says when the chord moves: where it doesn't, what is sounding now stands
      if (line) { const w = this.guess(e, end, end - 1); let same = 0; if (w) for (let k = 0; k < NC; k++) same += Math.min(w[k], g[k]); if (same > 0.6) { if (!keep) { let w0 = e.w; if (e.id === 'recall') w0 *= 1 - Math.exp(-e.m / 6); G.push([e, g, w0 * 0.1]); hold += w0 * 0.9; tot += w0; continue; } const q = new Float64Array(NC); for (let k = 0; k < NC; k++) q[k] = 0.1 * g[k] + 0.9 * base[k]; g = q; } }
      if (line && this.whole && this.moves(g, base)) { hold += e.w * 0.9; tot += e.w; G.push([e, g, e.w * 0.1]); continue; }
      let w = e.w; if (e.id === 'recall') w *= 1 - Math.exp(-e.m / 6); else if (e.round?.bars.length > 7 && !this.fits(e, i, g, end)) w *= 0.05; G.push([e, g, w]); tot += w;
    }
    // on the pads a change comes when the player presses it: a forecast has to be well proven to move first
    if (this.pads) { let rest = 0; for (const [e, , w] of G) if (e.id !== 'stay') rest += w; const cap = this.proven >= 4 ? 0.9 : 0.04; tot = 0; for (const x of G) { x[2] = x[0].id === 'stay' ? 1 - cap : x[2] / (rest || 1) * cap; tot += x[2]; } }
    // a section that has gone round as long as the others did may hand over: leave the door open to the ones we know
    const door = !this.pads && this.marks.length > 1 && i % (this.cpb * 8) === 0 ? this.marks.filter((m) => m.id !== this.section) : [];
    for (const [, g, w] of G) { const f = w / tot * (door.length ? 0.62 : 1); for (let k = 0; k < NC; k++) out[k] += f * g[k]; }
    if (hold) { const f = hold / tot * (door.length ? 0.62 : 1); for (let k = 0; k < NC; k++) out[k] += f * base[k]; }
    for (const m of door) { const c = this.cells[m.cell]; for (let k = 0; k < NC; k++) out[k] += 0.38 / door.length * c.F[k]; }
    const open = this.pads ? 0 : i % this.cpb === 0 ? 0.05 : 0.004; for (let k = 0; k < NC; k++) out[k] = (0.97 - open) * out[k] + 0.03 * stay[k] + open * this.prior[k];
    if (keep) for (const x of G) keep.push([x[0], x[1]]);
    return out;
  }
  rootOf(F) { let b = 0; for (let k = 1; k < NC; k++) if (F[k] > F[b]) b = k; return CH[b].root * 2 + (CH[b].minor ? 1 : 0); }
  filter(i) {
    const c = this.cells[i]; if (c.over) return; c.keep = []; let pr = this.mix(i, i - 1, c.keep); c.lab = null; if (i === this.firstCell) pr = pr.map((x, k) => 0.35 * x + 0.65 * this.prior[k]); c.pred = pr; c.guess ??= this.rootOf(pr);
    if (!c.has) { c.F = pr; return; }
    let m = -Infinity; for (let k = 0; k < NC; k++) if (c.E[k] > m) m = c.E[k];
    const F = new Float64Array(NC); let t = 0; for (let k = 0; k < NC; k++) { F[k] = (pr[k] + 1e-7) * Math.exp(c.E[k] - m); t += F[k]; }
    for (let k = 0; k < NC; k++) F[k] /= t; c.F = F;
  }
  // when a cell is over: who saw it coming
  score(i) {
    if (i <= this.scored || i < 1) return; this.scored = i; this.judge(i); if (i % this.cpb === this.cpb - 1) { this.hindsight(i); this.review(i); }
  }
  moves(g, base) { let same = 0; for (let r = 0; r < 12; r++) { let a = 0, b = 0; for (let q = 0; q < NQ; q++) { a += g[r * NQ + q]; b += base[r * NQ + q]; } same += Math.min(a, b); } return same < 0.4; }
  // How the bar went against what was forecast for it. `doubt`: the last bar lines were not the chord we thought, so say
  // less until they are again. `whole`: they stayed a whole bar on one
  // chord, so no split is expected until one is heard (unless whole bars and split ones have been taking turns).
  review(end) {
    const a = end - this.cpb + 1, c = this.cells[a]; if (!c || !c.pred) return; let any = false, split = false; for (let i = a; i <= end; i++) { const x = this.cells[i]; if (x.has) any = true; if (i > a) { if (this.label(i) >> 1 !== this.label(i - 1) >> 1) split = true; } }
    if (!any) return; const one = this.one; if (split && one) this.apart = end; this.one = !split; this.whole = !split && !(this.apart != null && end - this.apart < 17 * this.cpb);
    if (c.guess != null) this.doubt = c.guess >> 1 === this.label(a) >> 1 ? (this.doubt || 0) * 0.55 : Math.min(1, (this.doubt || 0) * 0.5 + 0.6);
  }
  // when a bar is over: what it was, knowing how it went on. A skank that only speaks on two and four still changed
  // chord on the one, and that is what the next time round should expect.
  hindsight(end) {
    let G = this.cells[end].F;
    for (let i = end - 1; i > end - this.cpb && i >= 0; i--) {
      const c = this.cells[i], nx = this.cells[i + 1], h = Math.max(0.01, this.hazard(i + 1)); let S = 0, t = 0; for (let k = 0; k < NC; k++) S += this.prior[k] * G[k] / (nx.pred[k] + 1e-6);
      const g = new Float64Array(NC); for (let k = 0; k < NC; k++) { g[k] = c.F[k] * ((1 - h) * G[k] / (nx.pred[k] + 1e-6) + h * S); t += g[k]; } for (let k = 0; k < NC; k++) g[k] /= t; c.F = G = g; c.lab = null; c.over = true;
      // nobody played on this bar line, but now it is known what it was: the advisers answer for that too
      if (i % this.cpb === 0 && !c.has && c.keep) this.credit(c.keep, (x) => { let l = 0; for (let r = 0; r < 12; r++) { let a = 0, b = 0; for (let q = 0; q < NQ; q++) { a += x[r * NQ + q]; b += g[r * NQ + q]; } l += a * b; } return 0.04 + 0.96 * l; }, 0.7);
    }
  }
  credit(keep, like, pow) {
    let t = 0; for (const [e, g] of keep) if (g) e.w *= like(g) ** pow;
    for (const [e, g] of keep) if (g) t += e.w; const t0 = keep.reduce((a, [e, g]) => a + (g ? e.w0 : 0), 0);
    for (const [e, g] of keep) if (g) e.w = 0.985 * e.w / t * t0 + 0.015 * e.w0;
  }
  judge(i) {
    const c = this.cells[i]; if (!c.has || !c.keep) return;
    let m = -Infinity; for (let k = 0; k < NC; k++) if (c.E[k] > m) m = c.E[k];
    this.credit(c.keep, (g) => { let l = 0; for (let k = 0; k < NC; k++) l += (0.96 * g[k] + 0.04 * this.prior[k]) * Math.exp(c.E[k] - m); return l; }, i % this.cpb === 0 ? 0.9 : 0.35);
  }

  /* ---------------------------------------------------------------- reading */
  view(F) {
    const roots = new Float64Array(12), memb = new Float64Array(12), clash = new Float64Array(12), K = this.key;
    for (const x of CH) { const p = F[x.i]; if (p < 1e-4) continue; roots[x.root] += p; for (let pc = 0; pc < 12; pc++) { if (x.set.has(pc)) memb[pc] += p; else if (!K.pcs.has(pc) || x.set.has((pc + 11) % 12)) clash[pc] += p; } }
    let r = 0; for (let i = 1; i < 12; i++) if (roots[i] > roots[r]) r = i;
    let b = r * NQ; for (let q = 1; q < NQ; q++) if (F[r * NQ + q] > F[b]) b = r * NQ + q;
    const c = CH[b]; let second = -1; for (let i = 0; i < 12; i++) if (i !== r && (second < 0 || roots[i] > roots[second])) second = i;
    return { id: b, root: r, q: c.q, pcs: c.pcs, set: c.set, third: c.third, minor: c.minor, conf: roots[r], memb, clash, second, name: nameOf(c, K), bass: r };
  }
  now(beat) {
    const i = Math.max(0, Math.floor(beat * 2 + 1e-6)); this.ensure(i); this.flush(); const c = this.cells[i];
    if (!c.v || c.v.F !== c.F) { const v = this.view(c.F); const said = this.pinned && this.pinned.id === v.id ? this.pinned : null; if (said) { v.name = said.name; v.said = said.pcs; if (said.bass !== v.root) v.bass = said.bass; } c.v = { F: c.F, v }; }
    return c.v.v;
  }
  // the chord expected at a beat up to a few bars off
  ahead(beat) {
    this.flush();
    const i = Math.floor(beat * 2 + 1e-6), end = this.cells.length - 1; if (i <= end) return this.now(beat);
    if (!this.forecast) this.forecast = new Map(); if (!this.forecast.has(i)) this.forecast.set(i, this.view(this.mix(i, end))); return this.forecast.get(i);
  }
  // the next change the band expects within `span` beats: { beat, view } or null
  next(beat, span = 8) {
    const cur = this.now(beat), i0 = Math.floor(beat * 2 + 1e-6);
    for (let i = i0 + 1; i <= i0 + span * 2; i++) { const v = this.ahead(i / 2); if (v.root !== cur.root || (v.minor !== cur.minor && v.third && cur.third)) return { beat: i / 2, view: v }; }
    return null;
  }
  readKey() {
    this.flush();
    let best = null; const h = this.hist, tot = h.reduce((a, b) => a + b, 0), first = this.cells.find((c) => c.has);
    const lab = first ? this.label(first.i) : -1;
    for (let r = 0; r < 12; r++) for (const [prof, scale] of [[MAJ, 'major'], [MIN, 'minor']]) {
      let mx = 0, my = 0, n = 0, x = 0, y = 0; for (let i = 0; i < 12; i++) { mx += h[(r + i) % 12] / 12; my += prof[i] / 12; }
      for (let i = 0; i < 12; i++) { const a = h[(r + i) % 12] - mx, b = prof[i] - my; n += a * b; x += a * a; y += b * b; }
      let s = n / Math.sqrt(x * y + 1e-9); if (lab === r * 2 + (scale === 'minor' ? 1 : 0)) s += 0.12; if (this.key.root === r && this.key.minor === (scale === 'minor')) s += this.told ? 0.3 : 0.05;
      if (!best || s > best.s) best = { s, r, scale };
    }
    if (best && tot > 2 && (best.r !== this.key.root || (best.scale === 'minor') !== this.key.minor)) { this.setKey(makeKey({ root: NAMES[best.r], scale: best.scale })); for (const c of this.cells) if (c.has) this.evidence(c); this.resolve(Math.max(0, this.cells.length - this.cpb * 2)); }
  }
}
const smear2 = (c) => { const d = smear(c.root, foldQuality(c.quality)); const id = chordId(c.root, foldQuality(c.quality)); for (let i = 0; i < NC; i++) d[i] *= 0.05; d[id] += 0.95; return d; };
export { QS, normal };
