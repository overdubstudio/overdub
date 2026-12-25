// How well the ears (app/src/core/liveband/ears.js) hear, against the truth: the simulator's performances (scenes.js) and
// a few of a guitarist's own (open shapes, a fast line, palm mutes), played by the studio's guitars, spoiled the way a
// room, a cable or a laptop would, and pushed through in small blocks as an input would push them.
//   node tools/liveband/ears-bench.js [--part open,fast,...] [--rig di,mic,...] [--brains plain,b] [--json] [--fail]
//     (renders are kept in tools/.out/ears/; core.eguitar wants its kit: node tools/fetch-kits.js --only guitar)
// What it can't say: how a real guitar in a real room does. core.eguitar is recorded notes of a real one, put together
// by note; core.guitar is a model; the room is a made impulse response and the hum is made. Real hands bend, slide,
// buzz and brush strings, and nothing here does.
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { rng } from '../../app/src/core/transforms.js';
import { parseChord, chordViterbi } from '../../app/src/core/jam.js';
import { createProject } from '../../app/src/core/project.js';
import { renderSong } from '../../app/src/engine/node/render.js';
import { createEars } from '../../app/src/core/liveband/ears.js';
import { scenes, build, seqBars, voiceOf } from './scenes.js';
import { loadBrain, simulate } from './sim.js';

const SR = 48000, OUT = resolve(import.meta.dirname, '../.out/ears');

/* ---------------------------------------------------------------- what is played */
const SHAPE = { G: [43, 47, 50, 55, 59, 67], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66], Em: [40, 47, 52, 55, 59, 64], Am: [45, 52, 57, 60, 64], F: [41, 48, 53, 57, 60, 65], A: [45, 52, 57, 61, 64], E: [40, 47, 52, 56, 59, 64], Bm: [47, 54, 59, 62, 66], Dm: [50, 57, 62, 65], E5: [40, 47, 52], G5: [43, 50, 55], A5: [45, 52, 57], D5: [50, 57, 62], C5: [48, 55, 60] };
const M = (root) => ({ root, scale: 'major' }), m = (root) => ({ root, scale: 'minor' });
const strum = (note, b, name, d, v, up = false, n = 6) => { const s = up ? [...SHAPE[name]].reverse().slice(0, n) : SHAPE[name].slice(0, n); s.forEach((p, i) => note(b + i * 0.012, p, d, v * (1 - 0.04 * i))); };
export const OWN = {
  open: () => build({ id: 'open', title: 'Open chords, strummed down and up, a change every bar', style: 'pop', key: M('G'), bpm: 100, bars: 16, chart: seqBars(['G', 'D', 'Em', 'C', 'G', 'Am', 'F', 'D'], 16),
    play: ({ note, chordAt, bars }) => { for (let b = 0; b < bars; b++) for (const [t, d, v, up] of [[0, 0.95, 0.75], [1, 0.45, 0.55], [1.5, 0.45, 0.45, 1], [2.5, 0.45, 0.45, 1], [3, 0.45, 0.6], [3.5, 0.45, 0.45, 1]]) strum(note, b * 4 + t, chordAt(b * 4 + t), d, v, up, up ? 4 : 6); } }),
  quick: () => build({ id: 'quick', title: 'Open chords, two a bar', style: 'rock', key: M('A'), bpm: 116, bars: 16, chart: Array.from({ length: 32 }, (_, i) => [i >> 1, ['A', 'E', 'Bm', 'D', 'Am', 'G', 'F', 'E'][i % 8], (i % 2) * 2]),
    play: ({ note, chordAt, bars }) => { for (let b = 0; b < bars * 2; b++) for (const [t, v, up] of [[0, 0.75], [0.5, 0.5], [1, 0.55], [1.5, 0.45, 1]]) strum(note, b * 2 + t, chordAt(b * 2 + t), 0.45, v, up, up ? 4 : 6); } }),
  ring: () => build({ id: 'ring', title: 'One strum a bar, left ringing', style: 'pop', key: M('C'), bpm: 76, bars: 12, chart: seqBars(['C', 'Am', 'F', 'G', 'Em', 'Dm'], 12), play: ({ note, chordAt, bars }) => { for (let b = 0; b < bars; b++) strum(note, b * 4, chordAt(b * 4), 3.9, 0.6); } }),
  chug: () => build({ id: 'chug', title: 'Palm-muted power chords in eighths, open on the changes', style: 'rock', key: m('E'), bpm: 132, bars: 16, chart: seqBars(['E5', 'G5', 'A5', 'C5'], 16),
    play: ({ note, chordAt, bars }) => { for (let b = 0; b < bars; b++) for (let s = 0; s < 8; s++) strum(note, b * 4 + s / 2, chordAt(b * 4), s ? 0.2 : 0.8, s ? 0.3 : 0.8, false, s ? 2 : 3); } }),
  fast: () => build({ id: 'fast', title: 'Sixteenths up and down the neck, one note at a time', style: 'rock', key: m('E'), bpm: 126, bars: 12, chart: seqBars(['Em'], 12),
    play: ({ note, bars, R }) => { const S = [40, 43, 45, 47, 50, 52, 55, 57, 59, 62, 64, 67, 69, 71, 74, 76, 79]; let i = 0, dir = 1; for (let q = 0; q < bars * 16; q++) { if (q % 32 >= 28) continue; note(q / 4, S[i], 0.24, 0.5 + 0.3 * (q % 4 === 0) + 0.1 * R()); if (R() < 0.15) dir = -dir; i += dir * (R() < 0.25 ? 2 : 1); if (i < 0) { i = 1; dir = 1; } if (i >= S.length) { i = S.length - 2; dir = -1; } } } }),
};
const PARTS = [...Object.keys(OWN), 'told', 'funk-vamp', 'soul-bridge', 'melody-only', 'rock-stop', 'blues-talk'];
const sceneOf = (id) => (OWN[id] ? OWN[id]() : scenes([id])[0]);

/* ---------------------------------------------------------------- the sound of it */
function rendered(tracks, secs) {
  const p = { ...createProject({}), tempo: 60, meter: [4, 4], tracks: tracks.map(({ id, device, params = {}, gain = 0, notes }) => ({ id: 't_' + id, name: id, kind: 'instrument', instrument: { device, params }, inserts: [], gain, pan: 0, mute: false, solo: false, clips: [{ id: 'c_' + id, kind: 'notes', start: 0, length: secs, by: 'overdub', notes: notes.map((n, i) => ({ id: 'n' + i.toString(36), p: n.p, t: n.t, d: n.d, v: n.v })) }] })) };
  const f = join(OUT, createHash('sha256').update(JSON.stringify([2, secs, p.tracks])).digest('hex').slice(0, 20) + '.f32');
  if (existsSync(f)) { const b = readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
  const r = renderSong(p, { from: 0, to: secs, tail: 0, sr: SR }); if (r.warnings.length) throw new Error(r.warnings[0].message);
  const x = new Float32Array(r.channels[0].length); for (let i = 0; i < x.length; i++) x[i] = (r.channels[0][i] + r.channels[1][i]) / 2;
  mkdirSync(OUT, { recursive: true }); writeFileSync(f, Buffer.from(x.buffer)); return x;
}
const lenOf = (s) => Math.ceil(s.secAt(s.bars * 4) + 1);
const player = (s, device, params) => rendered([{ id: 'you', device, params, notes: s.notes.map((n) => ({ p: n.p, t: n.sec, d: n.end - n.sec, v: n.v })) }], lenOf(s));
const plain = await loadBrain('plain');
function bandOf(s, up = 0) {   // the plain band following along, as the speakers play it
  const run = simulate(plain, s), D = { drums: 'core.drumkit', bass: 'core.ebass', keys: 'core.ep' };
  return rendered(Object.keys(D).map((id) => ({ id, device: D[id], notes: run.notes.filter((n) => n.part === id && s.secAt(n.t) < lenOf(s) - 1).map((n) => ({ p: n.p + (id === 'drums' ? 0 : up), t: s.secAt(n.t), d: Math.max(0.05, s.secAt(n.t + n.d) - s.secAt(n.t)), v: n.v })) })), lenOf(s));
}
// loudness while playing: the RMS of the louder half of its 50 ms stretches
export function loud(x) { const e = []; for (let i = 0; i + 2400 <= x.length; i += 2400) { let s = 0; for (let k = i; k < i + 2400; k++) s += x[k] * x[k]; e.push(s / 2400); } e.sort((a, b) => b - a); const h = e.slice(0, Math.max(1, e.length >> 1)); return Math.sqrt(h.reduce((a, b) => a + b, 0) / h.length) || 1e-9; }
const scaled = (x, rms) => { const g = rms / loud(x); return x.map((v) => v * g); };
const db = (d) => Math.pow(10, d / 20);
function filt(x, hz, high) { const a = Math.exp(-2 * Math.PI * hz / SR), y = new Float32Array(x.length); for (let n = 0; n < 2; n++) { let l = 0; for (let i = 0; i < x.length; i++) { const v = n ? y[i] : x[i]; l = (1 - a) * v + a * l; y[i] = high ? v - l : l; } } return y; }
// a room: the direct sound after `ms`, and seeded echoes dying over `rt` seconds (sparse, so it is quick)
function room(x, { ms = 1, rt = 0.3, wet = 0.5, seed = 'room' }) {
  const R = rng('ears:' + seed), taps = [[Math.round(ms * SR / 1000), 1]], y = new Float32Array(x.length);
  for (let i = 0; i < 140; i++) { const t = 0.004 + rt * 1.2 * R() ** 1.5; taps.push([Math.round((ms / 1000 + t) * SR), wet * 0.22 * (R() < 0.5 ? -1 : 1) * Math.pow(10, -3 * t / rt)]); }
  for (const [d, g] of taps) for (let i = d; i < x.length; i++) y[i] += x[i - d] * g;
  return y;
}
export function noise(n, rms, seed = 'n') { const R = rng('ears:' + seed), y = new Float32Array(n); let a = 0; for (let i = 0; i < n; i++) { const w = R() + R() - 1; a = 0.97 * a + w; y[i] = w * 0.5 + a * 0.3; } return scaled(y, rms); }
export function hum(n, rms, hz = 60) { const y = new Float32Array(n), A = [1, 0.5, 0.7, 0.2, 0.4, 0.1, 0.25, 0.05, 0.15]; for (let i = 0; i < n; i++) for (let h = 0; h < A.length; h++) y[i] += A[h] * Math.sin(2 * Math.PI * hz * (h + 1) * i / SR + h * h); return scaled(y, rms); }
const mix = (...xs) => { const y = new Float32Array(xs[0].length); for (const x of xs) for (let i = 0; i < y.length; i++) y[i] += x[i] || 0; return y; };
const mic = (x, o) => filt(filt(room(x, o), 110, true), 7000, false);   // a laptop's microphone: no lows, no air
const steel = { body: 'STEEL', pick: 0.35, tone: 0.65, strum: 14 };
export const RIGS = {
  di: (s) => ({ x: scaled(player(s, 'core.eguitar'), db(-24)) }),
  model: (s) => ({ x: scaled(player(s, 'core.guitar', { mute: 'SOFT' }), db(-24)) }),
  quiet: (s) => { const g = scaled(player(s, 'core.eguitar'), db(-50)); return { x: mix(g, hum(g.length, db(-76)), noise(g.length, db(-82))) }; },
  hum: (s) => { const g = scaled(player(s, 'core.eguitar'), db(-22)); return { x: mix(g, hum(g.length, db(-42)), noise(g.length, db(-60))) }; },
  drive: (s) => ({ x: scaled(filt(scaled(player(s, 'core.eguitar'), db(-14)).map((v) => Math.tanh(v * 12)), 4500, false), db(-16)) }),
  mic: (s) => { const g = scaled(mic(player(s, 'core.guitar', steel), { ms: 1 }), db(-30)); return { x: mix(g, noise(g.length, db(-56))) }; },
  leak: (s) => { const g = scaled(mic(player(s, 'core.guitar', steel), { ms: 1 }), db(-30)), b = bandOf(s); return { x: mix(g, noise(g.length, db(-56)), scaled(mic(filt(b, 150, true), { ms: 47, seed: 'spk' }), db(-40))), ref: b }; },
  // the hard one: the band nearly as loud as the guitar, a bit overdriven, and in the wrong key (up a minor third)
  clash: (s) => { const g = scaled(mic(player(s, 'core.guitar', steel), { ms: 1 }), db(-30)), b = bandOf(s, 3), k = 0.35 / loud(b); return { x: mix(g, noise(g.length, db(-56)), scaled(mic(filt(b.map((v) => Math.tanh(v * k)), 150, true), { ms: 47, seed: 'spk' }), db(-34))), ref: b }; },
  deaf: (s) => { const r = RIGS.clash(s); return { x: r.x }; },   // the same, and nobody told the ears
};

/* ---------------------------------------------------------------- listening */
export function listen(x, { ref = null, block = 512, sr = SR, opts = {} } = {}) {
  const ears = createEars({ sr, ...opts }), evs = []; const t0 = process.cpuUsage();
  for (let i = 0; i < x.length; i += block) { ears.push(x.subarray(i, i + block), i / sr, ref ? ref.subarray(i, i + block) : undefined); const at = Math.min(x.length, i + block) / sr; for (const e of ears.take()) evs.push({ ...e, at }); }
  return { evs, cpu: (({ user, system }) => user + system)(process.cpuUsage(t0)) / 1e6 / (x.length / sr), stats: ears.stats };
}
// the truth as attacks: notes that start together are one
export function attacksOf(s) { const g = []; for (const n of s.notes) { const l = g[g.length - 1]; if (l && n.sec - l.sec < 0.06 && !(l.ps.length === 1 && n.sec - l.sec > 0.045)) l.ps.push(n.p); else g.push({ sec: n.sec, ps: [n.p], v: n.v }); } return g; }
const q = (a, f) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : NaN);
function corr(a) { const n = a.length, mx = a.reduce((s, x) => s + x[0], 0) / n, my = a.reduce((s, x) => s + x[1], 0) / n; let c = 0, x = 0, y = 0; for (const [p, r] of a) { c += (p - mx) * (r - my); x += (p - mx) ** 2; y += (r - my) ** 2; } return x && y ? c / Math.sqrt(x * y) : NaN; }
// how late a stop is heard: every silence of a quarter second or more after the last string is let go
export function stops(s, evs) { const o = [], offs = evs.filter((e) => e.type === 'off'); let end = 0; for (const n of s.notes) { if (end && n.sec - end > 0.25) { const e = offs.find((e) => e.sec > end - 0.1 && e.at < n.sec + 0.1); o.push(e ? e.at - end : Infinity); } end = Math.max(end, n.end); } return q(o, 0.5); }
export function attacks(truth, evs) {
  const ons = evs.filter((e) => e.type === 'on'), used = new Set(), lat = [], err = []; let hit = 0, right = 0, oct = 0, vs = [], singles = 0, named = 0, chords = 0, lied = 0;
  for (const t of truth) {
    let b = -1; ons.forEach((o, i) => { if (!used.has(i) && Math.abs(o.sec - t.sec - 0.005) < 0.05 && (b < 0 || Math.abs(o.sec - t.sec) < Math.abs(ons[b].sec - t.sec))) b = i; });
    if (t.ps.length === 1) singles++; else chords++;
    if (b < 0) continue;
    used.add(b); hit++; const o = ons[b]; lat.push(o.at - t.sec); vs.push([t.v, o.v]); err.push(o.sec - t.sec);
    if (t.ps.length === 1) { if (o.p != null) { named++; if (o.p === t.ps[0]) right++; else if (o.p % 12 === t.ps[0] % 12) oct++; } } else if (o.p != null) lied++;
  }
  return { recall: hit / truth.length, precision: ons.length ? hit / ons.length : 1, late: q(lat, 0.5), late90: q(lat, 0.9), err: q(err, 0.5), v: corr(vs), named: singles ? named / singles : null, right: named ? right / named : null, oct: named ? oct / named : null, lied: chords ? lied / chords : null };
}
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const same = (a, b) => { if (!a || !b) return false; const x = parseChord(a), y = parseChord(b); if (!x || !y || x.root !== y.root) return false; const third = (c) => (c.pcs.includes((c.root + 4) % 12) ? 'M' : c.pcs.includes((c.root + 3) % 12) ? 'm' : '5'); const p = third(x), r = third(y); return p === r || r === '5'; };
const changesOf = (s) => s.chart.map((c, i) => ({ sec: s.secAt(c.beat), end: i + 1 < s.chart.length ? s.secAt(s.chart[i + 1].beat) : s.secAt(s.bars * 4), name: c.name, was: i ? s.chart[i - 1].name : '' })).filter((c) => !same(c.was, c.name)).map((c) => { const n = s.notes.find((x) => x.sec > c.sec - 0.06); return { ...c, sec: n ? n.sec : c.sec }; }).filter((c) => c.sec < c.end);
const lagsOf = (changes, said) => { const lags = changes.map((c) => { const h = said.find((x) => x.at >= c.sec && x.at < c.end && same(x.name, c.name)) || (said.filter((x) => x.at < c.sec).slice(-1).some((x) => same(x.name, c.name)) ? { at: c.sec } : null); return h ? h.at - c.sec : Infinity; }); return { med: q(lags, 0.5), p90: q(lags, 0.9), in250: lags.filter((x) => x < 0.25).length / lags.length, never: lags.filter((x) => x === Infinity).length / lags.length }; };
// what one chroma event says on its own, with no brain: is the information there, and when
export function chordSaid(e) { const total = e.chroma.reduce((a, b) => a + b, 0); if (total < 1e-6) return null; const { path, cands, NC } = chordViterbi([{ chroma: e.chroma, bass: e.bass, total, first: true }], { qualities: ['', 'm', '7', 'm7', 'maj7'] }); return path[0] === NC ? null : NAMES[cands[path[0]].root] + cands[path[0]].q; }
export const alone = (s, evs) => { const said = evs.filter((e) => e.type === 'chroma' && e.level > 0.05).map((e) => ({ at: e.at, name: chordSaid(e) })); const cs = changesOf(s); let ok = 0, n = 0; for (const x of said) { const c = cs.filter((c) => c.sec + 0.15 < x.at).pop(); if (!c || x.at > c.end) continue; n++; if (same(x.name, c.name)) ok++; } return { ...lagsOf(cs, said), share: ok / n }; };
export function withBrain(create, s, evs, lead = 0.35) {
  const brain = create({ seed: 1, meter: [4, 4], tempo: s.tempo, style: s.style, key: s.key, lead }), said = []; let i = 0, from = 0, last = '';
  const spb = 60 / s.tempo, beatAt = (t) => { let lo = 0, hi = s.bars * 4 + 8; while (hi - lo > 1e-4) { const c = (lo + hi) / 2; if (s.secAt(c) < t) lo = c; else hi = c; } return lo; };
  const note = (at) => { const n = brain.state().chord; if (n !== last) said.push({ at, name: last = n }); };
  for (let at = -lead * spb; at < s.secAt(s.bars * 4); at += 0.005) {
    while (i < evs.length && evs[i].at <= at) { const { at: _, sec, ...e } = evs[i++]; brain.hear({ ...e, beat: beatAt(sec) }); note(at); }
    const b = at < 0 ? at / spb : beatAt(at); if (b >= from - lead) { brain.plan(from - lead, from, from + 0.25); from += 0.25; note(at); }
  }
  return lagsOf(changesOf(s), said);
}
export const midi = (s) => s.notes.flatMap((n, i) => [{ type: 'on', id: 'm' + i, p: n.p, v: n.v, sec: n.sec, at: n.sec + 0.012 }, { type: 'off', id: 'm' + i, sec: n.end, at: n.end + 0.012 }]).sort((a, b) => a.at - b.at);

/* ---------------------------------------------------------------- the report */
const ms = (x) => (x === Infinity ? 'never' : Number.isFinite(x) ? String(Math.round(x * 1000)) : '-'), pc = (x) => (x == null || Number.isNaN(x) ? '-' : String(Math.round(x * 100)));
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] == null ? true : process.argv[i + 1]; };
  const parts = arg('part') ? arg('part').split(',') : PARTS, rigs = arg('rig') ? arg('rig').split(',') : Object.keys(RIGS), rows = [], brains = {};
  for (const n of arg('brains', 'plain,b').split(',')) try { brains[n] = await loadBrain(n); } catch (e) { console.error(`(no brain ${n}: ${e.message})`); }
  if (!arg('json')) console.log('attacks: recall/precision %, ms until heard (median/90th), loudness against the truth (correlation), ms until a stop is heard, single notes named % and right % (octave slips), chords called a note %\nchord: ms after a change until known, median/90th, % within 250 ms [% never]; "alone" is one chroma event at a time (share right), then each brain, MIDI beside it\n');
  const show = (l) => `${ms(l.med)}/${ms(l.p90)} ${pc(l.in250)}%[${pc(l.never)}]`;
  for (const id of parts) {
    const s = sceneOf(id), truth = attacksOf(s), strums = truth.filter((t) => t.ps.length > 1).length > truth.length / 2, row0 = {};
    if (strums) for (const [n, c] of Object.entries(brains)) row0[n] = withBrain(c, s, midi(s));
    if (!arg('json')) console.log(`${id}: ${s.title}` + (strums ? '   MIDI: ' + Object.entries(row0).map(([n, l]) => `${n} ${show(l)}`).join('  ') : ''));
    for (const rig of rigs) {
      const { x, ref } = RIGS[rig](s), { evs, cpu } = listen(x, { ref }), a = attacks(truth, evs), r = { part: id, rig, cpu, ...a, stop: stops(s, evs) };
      if (strums) { r.alone = alone(s, evs); r.brains = Object.fromEntries(Object.entries(brains).map(([n, c]) => [n, withBrain(c, s, evs)])); r.midi = row0; }
      rows.push(r);
      if (!arg('json')) console.log(`  ${rig.padEnd(9)} ${pc(a.recall)}/${pc(a.precision)}  ${ms(a.late)}/${ms(a.late90)} ms (placed ${ms(a.err)})  loudness r ${a.v.toFixed(2)}  ` + (Number.isNaN(r.stop) ? '' : `stops ${ms(r.stop)} ms  `) + (a.named != null ? `named ${pc(a.named)} right ${pc(a.right)} (oct ${pc(a.oct)})  ` : '') + (a.lied != null ? `lied ${pc(a.lied)}  ` : '') + (strums ? `chord alone ${show(r.alone)} share ${pc(r.alone.share)}  ` + Object.entries(r.brains).map(([n, l]) => `${n} ${show(l)}`).join('  ') : '') + `  cpu ${(cpu * 100).toFixed(1)}%`);
    }
  }
  // nothing played: what do they think they hear
  const n = SR * 30, bandS = sceneOf('told'), band = bandOf(bandS), empty = { silence: { x: new Float32Array(n) }, hiss: { x: noise(n, db(-50)) }, hum: { x: hum(n, db(-40)) }, 'band only': { x: mix(noise(band.length, db(-56)), scaled(mic(filt(band, 150, true), { ms: 47, seed: 'spk' }), db(-40))), ref: band } };
  const quiet = {}; for (const [k, v] of Object.entries(empty)) { const { evs } = listen(v.x, { ref: v.ref }); quiet[k] = { attacks: evs.filter((e) => e.type === 'on' && e.sec >= 5).length, early: evs.filter((e) => e.type === 'on' && e.sec < 5).length, seconds: Math.round(v.x.length / SR), level: Math.max(0, ...evs.filter((e) => e.type === 'chroma' && e.sec >= 5).map((e) => e.level)) }; }
  if (arg('json')) console.log(JSON.stringify({ rows, quiet }, null, 1)); else console.log('\nnobody playing: ' + Object.entries(quiet).map(([k, v]) => `${k}: ${v.early} false attacks in the first 5 s, ${v.attacks} in the other ${v.seconds - 5} (level up to ${v.level.toFixed(2)})`).join('; '));
}
