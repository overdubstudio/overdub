// What chord is it, and what comes next [core]. A Bayesian filter over 120 chords in half-beat cells:
//   evidence   every note, held note or slice of audio spectrum in a cell says how well each chord explains it
//   experts    several ideas of what the next cell will be (it stays; the round from 1, 2, 3, 4, 8, 12 bars ago; the
//              last time this run of chords was heard; rounds people play in this style; the rounds and sections of
//              this song, from rounds.js), each believed as far as its guesses have been right lately
// The forecast is mixed in before the player's hands land, so the band arrives with them; their notes then settle it.
// Everything the players need ("which notes are safe now") is read off the same distribution.
import { parseChord } from '../../../jam.js';
import { createRounds } from './rounds.js';
import { CH, NC, NQ, clamp, chordPrior, foldQuality, makeKey, mod, nameOf, rounds, smear, chordId } from './chordmath.js';

// a look ahead is thrown away as soon as it is read, so it borrows its arrays
const STAY = new Float64Array(NC), SPARE = [new Float64Array(NC), new Float64Array(NC)]; let turn = 0;
const LOOPS = [1, 2, 3, 4, 8, 12];
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export class Harmony {
  constructor({ key, style, bpb }) {
    this.cpb = Math.round(bpb * 2); this.style = style; this.bpb = bpb; this.told = !!key; this.sure = !!key;
    this.cells = []; this.held = new Map(); this.hist = new Float64Array(12); this.pinned = null; this.pads = false; this.scored = -1; this.marks = [];
    this.pcAll = 0; this.song = createRounds((a, b) => a === b || (a >= 0 && b >= 0 && a % 24 === b % 24)); this.waiting = []; this.like = new Map(); this.setKey(makeKey(key || { root: 'C', scale: 'major' }), true);
  }
  setKey(key, fresh = false) {
    this.key = key; this.prior = chordPrior(key, this.style); this.rounds = rounds(key, this.style);
    const old = this.experts || [], keep = (id, w) => (fresh ? w : (old.find((e) => e.id === id) || { w }).w);
    this.experts = [{ id: 'stay', w0: 0.35 }, ...LOOPS.map((L) => ({ id: 'loop' + L, L, w0: [0.03, 0.08, 0.02, 0.22, 0.1, this.style === 'blues' ? 0.12 : 0.012][LOOPS.indexOf(L)] })), { id: 'recall', w0: 0.3 }, { id: 'song', w0: 0.35 }, ...this.rounds.map((r, i) => ({ id: 'round' + i, round: r, w0: r.w }))];
    for (const e of this.experts) e.w = keep(e.id, e.w0);
    this.forecast = null;
  }
  setStyle(style) { this.style = style; this.setKey(this.key); }

  /* ---------------------------------------------------------------- hearing */
  cellOf(beat) { return Math.max(0, Math.floor((beat + 0.1) * 2)); }
  note(id, p, v, beat) {
    const c = this.ensure(this.cellOf(beat)), pc = p % 12; this.held.set(id, { p, v, beat });
    c.w[pc] = Math.min(1, Math.max(c.w[pc], 0.7 + 0.3 * v)); if (p < c.low) c.low = p; c.n++; c.on.push([p, beat]);
    this.hist[pc] += 0.3 + v * 0.7; if (!this.pcAll) this.begin(c.i); this.pcAll++;
    c.stale = true; this.resolve(c.i);
    if (!this.sure && (this.pcAll === 4 || this.pcAll % 6 === 0)) this.readKey();
  }
  begin(i) { this.firstCell = i; this.origin = i - (i % this.cpb); this.dirty = Math.min(this.dirty ?? Infinity, this.origin); }
  off(id) { this.held.delete(id); }
  chroma(ev) {
    if (!(ev.level > 0.02)) return;
    const c = this.ensure(this.cellOf(ev.beat)); // each note brings its fifth and its third along as overtones: take those back out
    const own = Array.from(ev.chroma, (x, i) => Math.max(0, x - 0.26 * ev.chroma[(i + 5) % 12] - 0.1 * ev.chroma[(i + 8) % 12])), m = Math.max(1e-9, ...own);
    c.a = c.a || { w: new Float64Array(12), n: 0, bass: new Float64Array(12), voices: 0 }; c.a.n++; c.a.voices += (own.filter((x) => x > 0.45 * m).length - c.a.voices) / c.a.n;
    for (let i = 0; i < 12; i++) { const x = own[i] / m; c.a.w[i] += (x - c.a.w[i]) / c.a.n; this.hist[i] += x * 0.12; }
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
    const E = c.E ? c.E.fill(0) : (c.E = new Float64Array(NC));
    if (c.pin) { for (const x of CH) E[x.i] = x.i === c.pin.id ? 0 : x.root === CH[c.pin.id].root ? -7 : -12; c.has = 3; return; }
    let w = c.w, low = c.low, distinct = 0, soft = 1;
    if (c.a) { w = c.w.map((x, i) => Math.max(x, clamp((c.a.w[i] - 0.22) * 1.6))); const b = c.a.bass.indexOf(Math.max(...c.a.bass)); if (c.a.bass[b] > 0 && low > 90) low = 36 + b; soft = 0.75; }
    for (let i = 0; i < 12; i++) if (w[i] > 0.35) distinct++;
    if (!distinct) { c.has = 0; return; }
    // struck together is a chord; one after another is a line, and a line only leans
    let most = 0; for (const [, t] of c.on) most = Math.max(most, new Set(c.on.filter((o) => o[1] >= t && o[1] < t + 0.13).map((o) => o[0] % 12)).size);
    // a microphone hears the overtones too: two loud pitch classes and a haze is still a power chord
    if (c.a) { let loud = 0; for (let i = 0; i < 12; i++) if (w[i] > 0.45) loud++; if (loud === 2 && c.a.voices > 1.5) most = 2; }
    const lone = c.a && c.a.voices < 1.5; if (lone) low = low < 90 && c.a.w[low % 12] > 0.6 ? 60 : 99;   // one voice at a time is a line, whatever the microphone adds
    const was = c.i % this.cpb && this.cells[c.i - 1]?.F ? CH[this.top(c.i - 1)] : null;
    const K = this.key, block = (!!c.a && !lone) || most >= 3 || (most === 2 && distinct === 2), strong = c.i % 2 === 0 ? 1 : 0.65;
    // a tune on the notes of the chord they are on is a tune, not a change
    if (!block && was && w.every((x, pc) => x < 0.3 || was.set.has(pc))) soft *= 0.3;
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
    }
    c.has = block ? 2 : 1;
  }
  ensure(i) {
    if (this.cells.length <= i) this.flush();
    while (this.cells.length <= i) {
      const n = this.cells.length, c = { i: n, w: new Float64Array(12), low: 99, n: 0, on: [], has: 0, E: null, F: null, rung: false };
      this.cells.push(c);
      this.score(n - 2); if (n % 4 === 0) this.remember(n / 4); this.filter(n);
    }
    return this.cells[i];
  }
  // each half-bar as it goes by, for the memory of rounds and sections (rounds.js): one of the experts reads it
  remember(n) {
    if (!this.pcAll || this.pads || this.cpb !== 8) return; if (this.began == null) { this.began = Math.floor(this.firstCell / 8) * 2; this.song.begin(this.began); }
    this.flush(); if (n % 2 === 0) this.tune(n * 4 - this.cpb);
    for (let k = Math.max(this.began, n - 3); k < n; k++) { const l = this.label(k * 4 + 3), id = l < 0 ? l : l + 24 * (1 + this.under(k, l)); if (l >= 0) { this.song.set(k, id, true); this.like.set(id, this.cells[k * 4 + 3].F); } }
    this.waiting = this.waiting.filter((e) => { if (e.n >= n - 1) return true; this.song.settle(e); return false; });
    const e = this.song.enter(n); if (e) this.waiting.push(e);
  }
  // the note under a half-bar when it isn't the root: a slash chord's (-1: it is the root, or nobody played one)
  under(k, l) {
    const ps = []; for (let i = k * 4; i < k * 4 + 4; i++) if (this.cells[i]) for (const [p] of this.cells[i].on) if (!ps.includes(p)) ps.push(p); ps.sort((a, b) => a - b);
    if (ps.length < 3 || ps[1] - ps[0] < 8 || ps[0] > 51) return -1;   // a left hand of its own, not the bottom of a guitar chord
    const low = ps[0], iv = mod(low - (l >> 1), 12), third = l % 2 ? 3 : 4; return iv === third || iv === 7 || iv === 10 || iv === 11 || iv === 2 ? low % 12 : -1;
  }
  // the bass note expected or heard at a beat, or -1
  bassAt(beat, root) { const k = Math.floor(beat / 2 + 1e-6), c = this.cells[k * 4]; if (c && c.n) for (const l of [root * 2, root * 2 + 1]) if (this.label(Math.min(this.cells.length - 1, k * 4 + 3)) === l) return this.under(k, l); if (!this.waiting.length) return -1; const id = this.song.look(beat).id; return id != null && ((id % 24) >> 1) === root ? Math.floor(id / 24) - 1 : -1; }
  // a bar of tune with no chord struck: named once it is over, by all of its notes together
  tune(from) {
    const cs = this.cells.slice(from, from + this.cpb), w = new Float64Array(12); let n = 0, low = 99, lows = 0; if (from < 0 || cs.length < this.cpb || cs.some((c) => c.has >= 2 || c.pin || c.a)) return;
    for (const c of cs) for (const [p, t] of c.on) { if (t < from / 2 - 0.15) return; w[p % 12] += 1; n++; if (p < low) { low = p; lows = 0; } if (p === low) lows++; } if (n < 3) return;   // the low note a riff keeps coming back to is its root
    let best = null, second = -9; for (const x of CH) { if (x.q === '5' || x.q === 'sus4' || x.q === 'aug') continue; let s = Math.log(this.prior[x.i] + 1e-4) * 0.22 + (w[x.root] ? 0.35 : 0) + (low < 56 && low % 12 === x.root ? (lows > 1 ? 1.8 : 1) : 0); let seen = 0; for (let pc = 0; pc < 12; pc++) if (w[pc]) { if (x.set.has(pc)) seen++; else s -= w[pc] * (this.key.pcs.has(pc) ? 0.8 : 1.2); } s += seen * 0.5 - (x.pcs.length - seen) * 0.25; if (!best || s > best.s) { if (best && best.x.root !== x.root) second = best.s; best = { x, s }; } else if (x.root !== best.x.root && s > second) second = s; }
    if (best.x.pcs.filter((pc) => w[pc]).length < 3 || best.s - second < 0.3) return;
    for (const c of cs) { const F = new Float64Array(NC); for (let k = 0; k < NC; k++) F[k] = 0.25 * c.F[k]; F[best.x.i] += 0.75; c.F = F; c.lab = null; c.over = true; }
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
    if (this.dirty == null || this.dirty === Infinity) return; const from = this.dirty; this.dirty = null;
    for (let k = from; k < this.cells.length; k++) { const c = this.cells[k]; if (c.stale) { c.stale = false; this.evidence(c); } this.filter(k); }
  }

  /* ---------------------------------------------------------------- predicting */
  hazard(i) { const b = i % this.cpb; const h = b === 0 ? 0.42 : b === this.cpb / 2 ? 0.18 : b % 2 === 0 ? 0.035 : 0.012; return this.pads ? h * 0.12 : h; }
  top(i) { const F = this.cells[i].F; let b = 0; for (let k = 1; k < NC; k++) if (F[k] > F[b]) b = k; return b; }
  label(i) { const c = this.cells[i]; if (!c || !c.F) return -1; if (c.lab == null) { let b = 0; for (let k = 1; k < NC; k++) if (c.F[k] > c.F[b]) b = k; c.lab = CH[b].root * 2 + (CH[b].minor ? 1 : 0); } return c.lab; }
  // where the last few bars have been heard before, and what followed: [{ at, m }]
  recall(end) {
    if (this.rec && this.rec.end === end && this.rec.lab === this.label(end)) return this.rec.list;
    const list = [], cpb = this.cpb;
    for (let j = end - cpb; j >= Math.max(0, end - 1024); j -= 1) { // the last hundred-odd bars are memory enough
      if ((end - j) % cpb !== 0 && (end - j) % (cpb / 2) !== 0) continue;
      let m = 0, miss = 0; while (m < 64 && j - m >= 0) { if (this.label(j - m) !== this.label(end - m) && ++miss > m / 12) break; m++; }
      if (m >= 2) list.push({ at: j, w: Math.min(m, 40) ** 1.6 * ((end - j) % cpb ? 0.12 : 1) * ((end - j) % (cpb * 4) ? 1 : 1.5) * 0.995 ** (end - j), m });
    }
    list.sort((a, b) => b.w - a.w); list.length = Math.min(list.length, 14);
    this.rec = { end, lab: this.label(end), list }; return list;
  }
  // each expert's guess for cell `i`, knowing cells up to `end`
  guess(e, i, end, keep = null) {
    if (e.L) { let j = i - e.L * this.cpb; while (j > end) j -= e.L * this.cpb; return j >= 0 && this.cells[j].F ? this.cells[j].F : null; }
    if (e.round) return e.round.bars[mod(Math.floor((i - (this.origin || 0)) / this.cpb), e.round.bars.length)] || null;
    if (e.id === 'song') { const g = this.pads || !this.waiting.length ? null : this.song.look(i / 2); e.m = g ? g.conf : 0; e.known = !!g && g.known; return (g && g.said && this.like.get(g.id)) || null; }
    if (e.id === 'recall') {
      const list = this.recall(end), d = keep ? new Float64Array(NC) : SPARE[turn ^= 1].fill(0); let t = 0; e.m = 0;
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
  guessFree(i) { this.flush(); const p = this.pads; this.pads = false; const d = this.mix(i, i - 1); this.pads = p; return this.view(d).root; }
  // the forecast for cell i from what is known up to `end` (< i)
  mix(i, end, keep = null) {
    const prev = this.cells[end], out = new Float64Array(NC), base = prev ? prev.F : this.prior;
    // nobody has played a note yet: home, if we were told where that is
    if (!this.pcAll && !this.pads) return smear(this.key.root, this.key.blues ? '7' : this.key.minor ? 'm' : '', this.style);
    let h = 0; for (let j = end + 1; j <= i; j++) h = 1 - (1 - h) * (1 - this.hazard(j));
    if (!prev) h = 1;
    const stay = keep ? new Float64Array(NC) : STAY; for (let k = 0; k < NC; k++) stay[k] = (1 - h) * base[k] + h * this.prior[k];
    // the last bar was expected to split in two and didn't: the pattern has changed, so don't split this one unheard
    let whole = false; if (i % this.cpb === this.cpb / 2 && end === i - 1 && i >= this.cpb) { const x = this.cells[i - this.cpb], y = this.cells[i - this.cpb - 1]; whole = x.has && x.split && this.label(x.i) === this.label(y.i); }
    let tot = 0, hold = 0; const G = [];
    const line = i % this.cpb !== 0 && end === i - 1 && prev;
    for (const e of this.experts) {
      if (e.id === 'stay') { G.push([e, stay, e.w]); tot += e.w; continue; }
      if (e.w < 0.004 && (!keep || (e.round && i % this.cpb))) continue; let g = this.guess(e, i, end, keep); if (!g) { if (keep) keep.push([e, null]); continue; }
      // inside a bar an old round only says when the chord moves: where it doesn't, what is sounding now stands
      if (line) { const w = this.guess(e, i - 1, end); let same = 0; if (w) for (let k = 0; k < NC; k++) same += Math.min(w[k], g[k]); if (same > 0.6) { if (!keep) { let w0 = e.w; if (e.id === 'recall') w0 *= 1 - Math.exp(-e.m / 6); else if (e.id === 'song') w0 *= e.m; G.push([e, g, w0 * 0.1]); hold += w0 * 0.9; tot += w0; continue; } const q = new Float64Array(NC); for (let k = 0; k < NC; k++) q[k] = 0.1 * g[k] + 0.9 * base[k]; g = q; } }
      let w = e.w * (whole ? 0.04 : 1); if (e.id === 'recall') w *= 1 - Math.exp(-e.m / 6); else if (e.id === 'song') w = e.known ? Math.max(1.5, w) * e.m : w * e.m; else if (e.round?.bars.length > 7 && !this.fits(e, i, g, end)) w *= 0.05; G.push([e, g, w]); tot += w;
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
  filter(i) {
    const c = this.cells[i]; if (c.over) return; c.keep = []; let pr = this.mix(i, i - 1, c.keep); c.lab = null; if (i === this.firstCell) pr = pr.map((x, k) => 0.35 * x + 0.65 * this.prior[k]); c.pred = pr;
    if (i % this.cpb === this.cpb / 2 && c.split == null) { let b = 0; for (let k = 1; k < NC; k++) if (pr[k] > pr[b]) b = k; c.split = CH[b].root !== CH[this.top(i - 1)].root; }
    if (!c.has) { c.F = pr; return; }
    let m = -Infinity; for (let k = 0; k < NC; k++) if (c.E[k] > m) m = c.E[k];
    const F = new Float64Array(NC); let t = 0; for (let k = 0; k < NC; k++) { F[k] = (pr[k] + 1e-7) * Math.exp(c.E[k] - m); t += F[k]; }
    for (let k = 0; k < NC; k++) F[k] /= t; c.F = F;
  }
  // when a cell is over: who saw it coming
  score(i) {
    if (i <= this.scored || i < 1) return; this.scored = i; this.judge(i); if (i % this.cpb === this.cpb - 1) this.hindsight(i);
  }
  // when a bar is over: what it was, knowing how it went on. A skank that only speaks on two and four still changed
  // chord on the one, and that is what the next time round should expect.
  hindsight(end) {
    let G = this.cells[end].F;
    for (let i = end - 1; i > end - this.cpb && i >= 0; i--) {
      const c = this.cells[i], nx = this.cells[i + 1], h = Math.max(0.01, this.hazard(i + 1)); let S = 0, t = 0; for (let k = 0; k < NC; k++) S += this.prior[k] * G[k] / (nx.pred[k] + 1e-6);
      const g = new Float64Array(NC); for (let k = 0; k < NC; k++) { g[k] = c.F[k] * ((1 - h) * G[k] / (nx.pred[k] + 1e-6) + h * S); t += g[k]; } for (let k = 0; k < NC; k++) g[k] /= t; c.F = G = g; c.lab = null; c.over = true;
    }
  }
  judge(i) {
    const c = this.cells[i]; if (!c.has || !c.keep) return;
    let m = -Infinity; for (let k = 0; k < NC; k++) if (c.E[k] > m) m = c.E[k];
    let first = true; for (let j = i - (i % this.cpb); j < i; j++) if (this.cells[j].has) first = false;
    // the first thing they play in a bar says whose guess about the bar was right, on the one or (a skank) after it
    const pow = first ? 0.9 : 0.35; let t = 0;
    for (const [e, g] of c.keep) { if (!g) continue; let l = 0; for (let k = 0; k < NC; k++) l += (0.96 * g[k] + 0.04 * this.prior[k]) * Math.exp(c.E[k] - m); e.w *= l ** pow; }
    for (const [e, g] of c.keep) if (g) t += e.w; const t0 = c.keep.reduce((a, [e, g]) => a + (g ? e.w0 : 0), 0);
    for (const [e, g] of c.keep) if (g) e.w = 0.985 * e.w / t * t0 + 0.015 * e.w0;
    c.keep = null;   // a song is a lot of cells
  }

  /* ---------------------------------------------------------------- reading */
  view(F) {
    const roots = new Float64Array(12), K = this.key;
    for (const x of CH) { const p = F[x.i]; if (p < 1e-4) continue; roots[x.root] += p; }
    let r = 0; for (let i = 1; i < 12; i++) if (roots[i] > roots[r]) r = i;
    let b = r * NQ; for (let q = 1; q < NQ; q++) if (F[r * NQ + q] > F[b]) b = r * NQ + q;
    const c = CH[b];
    return { id: b, root: r, q: c.q, pcs: c.pcs, set: c.set, third: c.third, minor: c.minor, conf: roots[r], name: nameOf(c, K), bass: r };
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
