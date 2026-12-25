// What a player says back [core]: a line made from the player's own motif. Its rhythm and shape are kept, its notes are
// moved to the chord of the moment, and one thing about it is changed, the way people answer rather than repeat.
import { lineScale, avoid, snap, stepBy, near, mod, clamp, land } from './scales.js';
import { quant } from './listen.js';

export const TURNS = ['echo', 'answer', 'tail', 'climb', 'mirror', 'head'];
export const TURN_WORDS = { echo: 'your phrase back at you', answer: 'your rhythm, ending somewhere else', tail: 'the end of your phrase', climb: 'your phrase, climbing', mirror: 'your phrase upside down', head: 'the start of your phrase, twice' };
const SHAPES = [[1, 1, -1, 2, -1, -1], [2, -1, -1, 1, 2, -1], [1, -2, 1, 1, 1, -2], [-1, 2, 1, -1, -1, 1], [3, -1, -1, -1, 2, -1]];
// something to say when the player hasn't given a motif yet: small, and in the style
const OWN = {
  funk: [[[0, 0], [0.75, 2], [1, 1], [1.5, -1]], [[0, 2], [0.25, 1], [0.75, 0], [1.75, 1]], [[0.5, 0], [0.75, 0], [1.25, 1], [1.5, 0]]],
  neosoul: [[[0, 0], [0.75, 1], [1.5, 2], [1.75, 1], [2.5, -1]], [[0.5, 3], [0.75, 2], [1.5, 1], [2, 0]], [[0, 0], [0.25, 2], [1.25, 1], [2, 2]]],
  rock: [[[0, 0], [0.5, 2], [1, 1], [2, -1]], [[0, 2], [1, 1], [1.5, 0], [2, 0]], [[0, 0], [0.5, 0], [1, 1], [1.5, 2]]],
  blues: [[[0, 2], [0.5, 1], [1, 0], [1.5, -1], [2, 0]], [[0, 0], [0.5, 1], [1, 2], [2, 2]], [[0.5, 3], [1, 2], [1.5, 1], [2, 0]]],
  pop: [[[0, 0], [1, 1], [1.5, 2], [2.5, 1]], [[0, 2], [0.5, 1], [1.5, 0], [2, -1]], [[0, 0], [0.5, 2], [1.5, 1], [2, 1]]],
  lofi: [[[0, 2], [0.75, 1], [1.5, 0], [2.5, -1]], [[0.5, 0], [1, 2], [2, 1]], [[0, 0], [0.5, 1], [1.5, -1], [2, 0]]],
  jazz: [[[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2, 1]], [[0.5, 3], [1, 2], [1.5, 0], [2.5, 1]], [[0, 2], [0.5, 1], [1, -1], [1.5, 0], [2, 1]]],
  reggae: [[[0, 0], [1, 2], [1.5, 1], [2.5, 0]], [[0.5, 2], [1, 1], [1.5, 0]], [[0, 0], [0.5, 0], [1.5, 1], [2, -1]]],
};
// compose({ motif, turn, from, len, chordAt, K, style, lo, hi, prev, R, v }) -> [{ t, p, d, v }] nominal beats
export function compose({ motif, turn, from, len, chordAt, K, style, lo, hi, R, v = 0.6, swing8 = false, busy = 0, fill = 0 }) {
  let ns = motif ? motif.notes.map((n) => ({ ...n })) : OWN[style][Math.floor(R() * 3) % 3].map(([t, s]) => ({ t, p: 60 + s * 2, step: s, v: 0.7, d: 0.4 }));
  // the shape, in steps of the scale it was played in
  const sc0 = lineScale(chordAt(from), K, style), steps = [0];
  for (let i = 1; i < ns.length; i++) { const a = ns[i - 1], b = ns[i]; let k; if (b.step != null) k = b.step - a.step; else { const semis = b.p - a.p; k = semis === 0 ? 0 : Math.sign(semis) * Math.max(1, Math.round(Math.abs(semis) / (sc0.size > 6 ? 1.75 : 2.4))); } steps.push(clamp(k, -4, 4)); }
  // a motif that is all rhythm (their strumming) borrows a shape: up, over and home
  if (motif && !motif.moves) { const up = R() < 0.5 ? 1 : -1, W = SHAPES[Math.floor(R() * SHAPES.length) % SHAPES.length]; for (let i = 1; i < steps.length; i++) steps[i] = up * W[(i - 1) % W.length]; if (ns.length > 5) { const keep = ns.map((n, i) => i % 2 === 0 || i === ns.length - 1); ns = ns.filter((_, i) => keep[i]); steps.splice(0, steps.length, ...steps.filter((_, i) => keep[i])); } }
  if (turn === 'mirror') for (let i = 1; i < steps.length; i++) steps[i] = -steps[i];
  let seq = ns.map((n, i) => ({ t: n.t, k: steps[i], v: n.v }));
  const span = Math.max(1, len);
  if (turn === 'tail') { const keep = Math.max(3, Math.min(5, Math.ceil(seq.length * 0.55))); seq = seq.slice(-keep); }
  if (turn === 'head') { const h = seq.filter((s) => s.t - seq[0].t < 1.01).slice(0, 4), gap = Math.max(1, Math.ceil(h[h.length - 1].t - h[0].t + 0.25)); seq = [...h, ...h.map((s, i) => ({ ...s, t: s.t + gap, k: i ? s.k : -1 }))]; }
  if (turn === 'climb') seq = seq.map((s, i) => ({ ...s, k: i === Math.floor(seq.length / 2) ? s.k + 1 : s.k }));
  // its place in the beat stays: an upbeat motif answers on an upbeat
  const f0 = mod(seq[0].t, 1), start = Math.ceil(from - f0 - 1e-6) + f0, t0 = seq[0].t;
  seq = seq.map((s) => ({ ...s, t: start + s.t - t0 })).filter((s) => s.t < from + span - 0.2);
  if (seq.length < 2) { const s0 = Math.ceil(from * 2) / 2; if (from + span - s0 < 1.2) return []; seq = [{ t: s0, k: 0, v: 0.7 }, { t: s0 + 0.5, k: 1, v: 0.6 }, { t: s0 + 1, k: -1, v: 0.7 }].filter((s) => s.t < from + span - 0.1); if (seq.length < 2) return []; }
  if (busy < -0.3) seq = seq.filter((s, i) => i % 2 === 0 || i === seq.length - 1);
  // walk it over the changes
  const mid = (lo + hi) / 2, c0 = chordAt(seq[0].t), want = motif && motif.moves ? near(mod(ns[Math.max(0, ns.length - seq.length)].p, 12), mid) : near(c0.pcs[c0.pcs.length > 2 ? 1 : 0], mid);
  let p = snap(want, new Set(c0.pcs)); const out = [];
  seq.forEach((s, i) => {
    const ch = chordAt(s.t), sc = lineScale(ch, K, style), last = i === seq.length - 1;
    if (i) p = stepBy(p, s.k, sc);
    if (p > hi) p = stepBy(p - 12, 0, sc); if (p < lo) p = stepBy(p + 12, 0, sc);
    const strong = Math.abs(s.t - Math.round(s.t)) < 0.05, gap = last ? 2 : seq[i + 1].t - s.t;
    const pr = out.length ? out[out.length - 1].p : null, dir = pr == null ? 0 : Math.sign(p - pr);
    if (last || (strong && gap >= 0.95) || (avoid(mod(p, 12), ch) && (strong || gap > 0.45))) p = s.k === 0 && pr != null && !last ? snap(p, new Set(ch.pcs)) : land(p, ch.pcs, dir, pr);
    if (p > hi + 2) p -= 12; if (p < lo - 2) p += 12;
    out.push({ t: s.t, p, d: last ? clamp(from + span - s.t, 0.4, 1.6) : clamp(gap * 0.88, 0.1, 1.2), v: clamp(v * (0.82 + 0.3 * (s.v ?? 0.7)) * (strong ? 1.06 : 0.92) * (last ? 0.96 : 1), 0.12, 0.98) });
  });
  // some styles don't leave a long step bare: a passing note on the "and" between two that are a beat or more apart
  if (fill > 0) for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i], g = b.t - a.t; if (g < 0.95 || R() > fill) continue; const t = Math.abs(mod(a.t, 1)) < 0.05 ? a.t + 0.5 : Math.ceil(a.t + 0.05), ch = chordAt(t), sc = lineScale(ch, K, style); if (b.t - t < 0.3) continue; let q = stepBy(b.p, b.p > a.p ? -1 : 1, sc); if (q === a.p) q = stepBy(b.p, b.p > a.p ? 1 : -1, sc); a.d = Math.min(a.d, 0.45); out.splice(i, 0, { t, p: clamp(q, lo - 2, hi + 2), d: 0.4, v: a.v * 0.82 }); }
  return out.map((n) => ({ ...n, t: quantTo(n.t, swing8) }));
}
// A solo, a sentence at a time. Each sentence opens with the player's rhythm (or one of the style's), runs on in the
// style's own cells, breathes, and the whole of it climbs to a high point about three quarters through and comes home.
const CELLS = {
  funk: [[0, 0.25, 0.75, 1.5], [0.5, 0.75, 1, 1.75], [0, 0.5, 0.75, 1.25, 1.5], [0.25, 0.5, 1, 1.25, 1.75]], neosoul: [[0, 0.75, 1, 1.5], [0.25, 0.5, 0.75, 1.5], [0, 0.25, 0.5, 1.25, 1.75], [0.5, 1, 1.75]],
  rock: [[0, 0.5, 1, 1.5], [0, 0.75, 1.5], [0.5, 1, 1.5], [0, 0.25, 0.5, 1]], blues: [[0, 0.5, 1, 1.5], [0.5, 1, 1.5], [0, 1 / 3, 0.5, 1], [0, 0.5, 1.5]], pop: [[0, 0.5, 1, 1.5], [0, 1, 1.5], [0.5, 1, 1.5]],
  lofi: [[0, 0.75, 1.5], [0.5, 0.75, 1.25], [0, 0.5, 1.75]], jazz: [[0, 0.5, 1, 1.5], [0.5, 1, 1.5], [0, 0.5, 1, 1.5], [0, 1 / 3, 0.5, 1, 1.5], [0.5, 1.5]], reggae: [[0, 0.5, 1.5], [0.5, 1, 1.5], [0, 1, 1.5]],
};
// how: 0 at the solo's start, 1 at its end
export function sentence({ motif, from, len, how, chordAt, K, style, lo, hi, prev, R, v = 0.7, swing8 = false }) {
  const t = []; const base = Math.ceil(from - 1e-6), end = from + len; let at = base, k = 0; const heat = how < 0.75 ? how / 0.75 : (1 - how) / 0.25;
  if (motif && motif.notes.length >= 3) { const m0 = Math.floor(motif.notes[0].t); for (const n of motif.notes) { const x = base + n.t - m0; if (x >= from - 1e-6 && x < end - 0.3 && n.t - m0 < 2.99) t.push(x); } at = base + Math.max(1, Math.ceil((t.length ? t[t.length - 1] : base) + 0.26 - base)); }
  while (at < end - 1) { const c = CELLS[style][Math.floor(R() * CELLS[style].length)]; for (const x of c) if (at + x < end - 0.4) t.push(at + x); at += 2; if (++k > 5) break; }
  if (t.length < 2) return [];
  const goal = lo + (hi - lo) * (0.35 + 0.6 * heat), out = []; let p = prev ?? goal, dir = p < goal ? 1 : -1, run = 0;
  p = land(Math.round(clamp(p, lo, hi)), chordAt(t[0]).pcs, 0, prev);
  t.forEach((x, i) => {
    const ch = chordAt(x), sc = lineScale(ch, K, style), last = i === t.length - 1, gap = last ? 1.5 : t[i + 1] - x, was = p;
    if (i) {
      if (++run > 2 + R() * 3) { dir = p < goal - 4 ? 1 : p > goal + 4 ? -1 : -dir; run = 0; }
      if (p >= hi - 1) dir = -1; if (p <= lo + 1) dir = 1;
      const jump = run === 0 && R() < 0.5 ? 2 + Math.floor(R() * 2) : R() < 0.18 ? 2 : 1; p = stepBy(p, dir * jump, sc);
      if (last || (Math.abs(x - Math.round(x)) < 0.05 && (gap > 0.8 || avoid(mod(p, 12), ch)))) p = land(p, ch.pcs, dir, was);
      if (p > hi) p = land(p - 5, ch.pcs, -1, was); if (p < lo) p = land(p + 5, ch.pcs, 1, was);
    }
    out.push({ t: quantTo(x, swing8), p, d: last ? clamp(end - x, 0.5, 1.8) : clamp(gap * 0.9, 0.1, 1.2), v: clamp(v * (0.84 + 0.18 * heat) * (Math.abs(mod(x, 1)) < 0.05 ? 1.04 : 0.9 + 0.14 * R()), 0.1, 0.98) });
  });
  return out;
}
// The drummer's solo: the player's rhythm on the snare to begin with, then the style's own fills run together, growing.
export function drumSentence({ motif, from, len, how, fills, R, v = 0.8, cells, piece }) {
  const out = [], base = Math.ceil(from - 1e-6), end = from + len, k0 = 0.8 + 0.3 * how; let at = base, last = -1;
  if (motif && motif.notes.length > 2) { const m0 = Math.floor(motif.notes[0].t); motif.notes.forEach((n, i) => { const t = base + n.t - m0; if (n.t - m0 < 2 && t < end) out.push({ t, p: piece[i % 3 === 2 ? 'tom1' : 'snare'], v: clamp(v * (0.75 + 0.3 * n.v), 0.1, 0.98), d: 0.15 }); }); at += 2; }
  while (at < end - 0.9) {
    const n = end - at >= 4 && R() < 0.4 ? 4 : end - at >= 2 ? 2 : 1, pool = fills[n], i = pool.length > 1 ? (last < 0 ? 0 : (last + 1) % pool.length) : 0; last = i;
    for (const part of pool[i].split('/')) { const m = /^\s*(\w+)\s+(.*)$/.exec(part); if (m[1] === 'kick' || m[1] === 'hat') continue; for (const [t, x, tri] of cells(m[2])) out.push({ t: at + t, tri: tri && Math.abs(t * 2 - Math.round(t * 2)) > 0.01, p: m[1] === 'snare' && x < 0.42 ? 40 : piece[m[1]], v: clamp(v * k0 * (x + 0.12), 0.1, 0.98), d: 0.15 }); }
    at += n;
  }
  return out.sort((a, b) => a.t - b.t);
}
const quantTo = (t, s8) => quant(t, s8);
