// OverdubBench's scorer: a task's song after an agent's work, measured, not judged. Every check is a number read off
// the canonical Node render (app/src/engine/node/render.js) through the studio's ears (app/src/audio/measure.js), or
// off the notes themselves (key, clashes, range, timing), then held against the task's target. docs/BENCH.md is the
// guide; tools/bench-test.js holds the oracles above 0.9 and the do-nothing baselines below 0.5.
//
//   import { loadTask, listTasks, startSong, applyOps, scoreTask } from './score.js';
//   const task = loadTask('mix-bass-under-kick');          // a tools/bench/tasks/*.json, its song resolved
//   const start = startSong(task);                          // the song the agent is handed (setup applied)
//   const r = applyOps(start, ops);                         // { ok, song, error? }: the agent's ops, through the store
//   const s = scoreTask(task, r.song);                      // { score 0..1, checks: [{ id, label, value, target, score, weight }], ... }
//
// The score: the weighted mean of the checks' scores, times every gate's score (a gate is a must: "a device was
// written", "the song still renders clean"). A check scores 1 inside its target range and falls off linearly to 0
// over `soft` beyond either end (no `soft`: pass or fail).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSong, songEnd } from '../../app/src/engine/node/render.js';
import { measure } from '../../app/src/audio/measure.js';
import { createStore } from '../../app/src/core/store.js';
import { cleanProject } from '../../app/src/core/project.js';
import { getDevice } from '../../app/src/devices/registry.js';
import { scalePcs, parsePc, chordPitches } from '../../app/src/core/music.js';
import { PROBE_DEVICES } from './probes.js';

export const BENCH = 'overdub-bench/0';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
const clone = (x) => JSON.parse(JSON.stringify(x));
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);
const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -120);
const pcOf = (p) => ((Math.round(p) % 12) + 12) % 12;

/* ============================================================================================== tasks and songs */
export function listTasks() {
  return fs.readdirSync(path.join(HERE, 'tasks')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
}

export function loadTask(idOrFile) {
  const file = fs.existsSync(idOrFile) && idOrFile.endsWith('.json') ? path.resolve(idOrFile) : path.join(HERE, 'tasks', idOrFile + '.json');
  const task = JSON.parse(fs.readFileSync(file, 'utf8'));
  task.file = file;
  if (typeof task.song === 'string') task.songFile = path.resolve(path.dirname(file), '..', task.song);
  return task;
}

const songCache = new Map();
function readSongFile(file) {
  if (!songCache.has(file)) songCache.set(file, JSON.parse(fs.readFileSync(file, 'utf8')));
  return clone(songCache.get(file));
}

// The song the agent is handed: the task's song with its setup ops applied by the house.
export function startSong(task) {
  const base = task.songFile ? readSongFile(task.songFile) : clone(task.song);
  if (!task.setup || !task.setup.length) return cleanProject(base);
  const store = createStore(base, { getDevice });
  const r = store.dispatch(task.setup, { by: 'overdub', label: 'bench setup' });
  if (!r.ok) throw new Error(`task ${task.id}: setup failed: ${r.error}`);
  return clone(store.get());
}

// What an agent did, as transactions of ops. Accepts: [op, ...] | { ops: [...] } | [{ ops, label? }, ...] |
// { calls: [{ tool: 'apply_ops' | 'define_device', input }] } (a log of MCP tool calls; other tools are ignored).
export function transactionsOf(input) {
  if (input == null) return [];
  if (Array.isArray(input)) {
    if (input.length && input.every((x) => x && Array.isArray(x.ops) && !x.type)) return input.map((x) => x.ops);
    return input.length ? [input] : [];
  }
  if (Array.isArray(input.calls)) {
    const out = [];
    for (const c of input.calls) {
      const tool = c.tool || c.name, a = c.input || c.arguments || {};
      if (tool === 'apply_ops') out.push(typeof a.ops === 'string' ? JSON.parse(a.ops) : a.ops || []);
      else if (tool === 'define_device') {
        const d = typeof a.device === 'string' ? JSON.parse(a.device) : a.device;
        const ops = [{ type: 'device.define', device: d }];
        if (a.use_on && a.use_on.track) {
          if (d.kind === 'instrument') ops.push({ type: 'instrument.set', track: a.use_on.track, device: d.id });
          else ops.push({ type: 'insert.add', track: a.use_on.track, insert: { device: d.id, params: {} }, ...(Number.isFinite(a.use_on.index) ? { index: a.use_on.index } : {}) });
        }
        out.push(ops);
      }
    }
    return out;
  }
  if (Array.isArray(input.ops)) return input.ops.length ? [input.ops] : [];
  throw new Error('ops: expected [op], { ops }, [{ ops }] or { calls: [{ tool, input }] }');
}

// Apply an agent's work to a song through the store (the same ops, checks and inverses the studio uses).
export function applyOps(song, input, { by = 'mcp:bench' } = {}) {
  const store = createStore(clone(song), { getDevice });
  store.addAuthor(by, { kind: 'agent', name: by.replace(/^mcp:/, '') });
  const txns = transactionsOf(input);
  for (let i = 0; i < txns.length; i++) {
    const r = store.dispatch(txns[i], { by, label: `bench ${i + 1}` });
    if (!r.ok) return { ok: false, error: `transaction ${i + 1}: ${r.error}`, song: clone(store.get()) };
  }
  return { ok: true, song: clone(store.get()), transactions: txns.length };
}

// New tracks, clips and inserts get random ids in the studio, and ids seed devices. For a score that repeats, every
// id the starting song didn't have is renamed by position before anything is rendered.
export function stableIds(song, start) {
  const p = clone(song);
  const known = new Set();
  for (const t of start.tracks) { known.add(t.id); for (const c of t.clips) known.add(c.id); for (const x of t.inserts) known.add(x.id); }
  for (const x of start.master.inserts) known.add(x.id);
  const n = { t: 0, c: 0, fx: 0 };
  const fresh = (pre) => `${pre}_nw${(n[pre]++).toString(36).padStart(4, '0')}`;
  for (const t of p.tracks) {
    if (!known.has(t.id)) t.id = fresh('t');
    for (const c of t.clips) if (!known.has(c.id)) c.id = fresh('c');
    for (const x of t.inserts) if (!known.has(x.id)) x.id = fresh('fx');
  }
  for (const x of p.master.inserts) if (!known.has(x.id)) x.id = fresh('fx');
  return p;
}

/* ============================================================================================== rendering */
const stems = new Map();   // engine/node/render.js: a track that hasn't changed isn't rendered twice
const renders = new Map(); // key -> { r } | { m }: the process's memo (the same song and options render the same samples)
function keyOf(song, opts) { return JSON.stringify([song.tempo, song.meter, song.tracks, song.master, song.devices, opts]); }

function render(ctx, song, opts) {
  const key = keyOf(song, opts);
  if (ctx.memo.has(key)) { const hit = ctx.memo.get(key); ctx.note(hit.r); return hit.r; }
  const r = renderSong(song, { sr: 48000, stems: ctx.stems, ...opts });
  let bad = 0;
  for (const ch of r.channels) for (let i = 0; i < ch.length; i += 7) if (!Number.isFinite(ch[i])) { bad++; break; }
  r.nan = bad > 0;
  ctx.note(r);
  if (ctx.memo === renders && renders.size > 120) renders.clear(); // a long run: keep memory in check
  ctx.memo.set(key, { r });
  return r;
}
export function clearCache() { renders.clear(); stems.clear(); }

// Track names (or ids, or 'new') -> ids in this song. Names are looked up in the song first, then in the start song
// (by id), so a renamed track is still found.
function trackIds(ctx, song, tracks) {
  if (tracks == null || tracks === 'mix') return null;
  if (tracks === 'new') return newTracks(ctx, song).map((t) => t.id);
  const out = [];
  for (const name of [].concat(tracks)) {
    let t = song.tracks.find((x) => x.id === name) || song.tracks.find((x) => x.name === name);
    if (!t) { const s = ctx.start.tracks.find((x) => x.name === name); if (s) t = song.tracks.find((x) => x.id === s.id); }
    if (!t) throw new Error(`no track "${name}"`);
    out.push(t.id);
  }
  return out;
}
const newTracks = (ctx, song) => song.tracks.filter((t) => !ctx.start.tracks.some((s) => s.id === t.id));

// measure() over a scope: { tracks, from?, to? (beats), section? }. The whole song is rendered once per track set
// (with a tail) and sliced, so a section hears what spills into it, as a listener would.
function scopeMeasure(ctx, song, scope = {}) {
  const ids = trackIds(ctx, song, scope.tracks);
  if (ids && !ids.length) return null;
  const end = songEnd(song);
  const r = render(ctx, song, { from: 0, to: end, tracks: ids, tail: 1.5 });
  let { from, to } = scope;
  if (scope.section) {
    const s = (song.sections || []).find((x) => x.name === scope.section) || ctx.start.sections.find((x) => x.name === scope.section);
    if (!s) throw new Error(`no section "${scope.section}"`);
    from = s.start; to = s.start + s.length;
  }
  const spb = 60 / song.tempo, lat = (r.latency && r.latency.total) || 0;
  const a = from == null ? 0 : from * spb + lat, b = to == null ? undefined : to * spb + lat;
  const mkey = keyOf(song, [ids, a, b, 'm']);
  if (ctx.memo.has(mkey)) return ctx.memo.get(mkey).m;
  const m = measure({ sr: r.sr, channels: r.channels }, { from: a, to: b });
  m._r = r; m._a = a; m._b = b;
  ctx.memo.set(mkey, { m });
  return m;
}

// A tiny RBJ biquad, for band-limited stereo measures.
function biquad(type, f, sr, q = 0.7071) {
  const w = 2 * Math.PI * f / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2; const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; } else { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
  const c = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  return (x) => {
    const y = new Float64Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  };
}
// Side energy against mid energy, in dB, between lo and hi Hz (two 2nd-order sections each side: 24 dB/oct).
function bandSide(m, lo, hi) {
  const { _r: r, _a: a, _b: b } = m;
  const s0 = Math.round(a * r.sr), s1 = b == null ? r.length : Math.min(r.length, Math.round(b * r.sr));
  const L = r.channels[0].subarray(s0, s1), R = r.channels[1].subarray(s0, s1);
  const mid = new Float64Array(L.length), side = new Float64Array(L.length);
  for (let i = 0; i < L.length; i++) { mid[i] = L[i] + R[i]; side[i] = L[i] - R[i]; }
  const filt = (x) => {
    let y = x;
    if (lo > 0) { y = biquad('hp', lo, r.sr)(y); y = biquad('hp', lo, r.sr)(y); }
    if (hi < r.sr / 2) { y = biquad('lp', hi, r.sr)(y); y = biquad('lp', hi, r.sr)(y); }
    return y;
  };
  const pw = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s; };
  const pm = pw(filt(mid)), ps = pw(filt(side));
  return pm > 0 ? Math.max(-120, 10 * Math.log10(ps / pm)) : -120;
}

function metricOf(m, metric) {
  if (!m) return -120;
  if (metric.startsWith('band.')) {   // absolute: dB of the band's energy ('band.sub+low' sums bands)
    if (!m.bands) return -120;
    const p = metric.slice(5).split('+').reduce((a, b) => { if (!(b in m.bands)) throw new Error(`unknown band "${b}"`); return a + Math.pow(10, m.bands[b] / 10); }, 0);
    return m.rms + 10 * Math.log10(p);
  }
  if (metric.startsWith('bandRel.')) return m.bands ? m.bands[metric.slice(8)] : -120;         // relative to the whole spectrum
  if (metric === 'lr') {   // right minus left, dB
    const { _r: r, _a: a, _b: b } = m, i0 = Math.round(a * r.sr), i1 = b == null ? r.length : Math.min(r.length, Math.round(b * r.sr));
    const pw = r.channels.map((x) => { let q = 0; for (let i = i0; i < i1; i++) q += x[i] * x[i]; return q; });
    return 10 * Math.log10(Math.max(1e-12, pw[1]) / Math.max(1e-12, pw[0]));
  }
  if (metric.startsWith('side.')) { const [lo, hi] = metric.slice(5).split('-').map(Number); return bandSide(m, lo, hi); }
  if (!(metric in m)) throw new Error(`unknown metric "${metric}"`);
  return m[metric];
}

/* ============================================================================================== notes */
// Notes on some tracks as absolute beats: { tracks: [names] | 'new', from?, to?, pitches? }. Notes past a clip's end
// don't sound and aren't counted; durations stop at the clip's end.
function notesOf(ctx, song, sel = {}) {
  const ids = sel.tracks == null ? song.tracks.map((t) => t.id) : sel.tracks === 'new' ? newTracks(ctx, song).map((t) => t.id) : (() => { try { return trackIds(ctx, song, sel.tracks); } catch { return []; } })();
  const out = [];
  for (const t of song.tracks) {
    if (!ids.includes(t.id)) continue;
    for (const c of t.clips) {
      if (c.kind !== 'notes') continue;
      for (const n of c.notes) {
        if (n.t >= c.length - 1e-9) continue;
        const at = c.start + n.t;
        if (sel.from != null && at < sel.from - 1e-6) continue;
        if (sel.to != null && at >= sel.to - 1e-6) continue;
        if (sel.pitches && !sel.pitches.includes(n.p)) continue;
        out.push({ p: n.p, t: at, d: Math.min(n.d, c.length - n.t), v: n.v, track: t.id, clip: c.id, id: n.id });
      }
    }
  }
  return out.sort((a, b) => a.t - b.t || a.p - b.p);
}
const soundingAt = (notes, x) => notes.filter((n) => n.t <= x + 1e-6 && n.t + n.d > x + 1e-6);
// (ignore: 'd', 'v' or 'p' don't have to match; dt: b is that many beats later)
const sameNote = (a, b, dp = 0, { ignore = '', dt = 0 } = {}) => a.track === b.track && (ignore.includes('p') || a.p + dp === b.p) && Math.abs(a.t + dt - b.t) < 1e-3
  && (ignore.includes('d') || Math.abs(a.d - b.d) < 1e-3) && (ignore.includes('v') || Math.abs(a.v - b.v) < 1e-3);
const chordPcs = (c, bar, b0) => chordPitches(c.chords[(bar - b0) % c.chords.length]).map(pcOf);

// Swing: how late the odd sixteenths sit, as a fraction of a sixteenth; jitter: how far every note sits from the
// grid swung by `swing` (RMS, beats).
function grooveOf(notes, grid, swing) {
  let late = 0, odd = 0, sq = 0;
  for (const n of notes) {
    const k = Math.round(n.t / grid), off = n.t - k * grid;
    if (k % 2) { late += off; odd++; }
    const dev = n.t - (k * grid + (k % 2 ? swing * grid : 0));
    sq += dev * dev;
  }
  return { swing: odd ? late / odd / grid : 0, jitter: notes.length ? Math.sqrt(sq / notes.length) : Infinity };
}

/* ============================================================================================== probes */
// A probe song: one track built from the task's track (its inserts on a test source, or its instrument alone),
// playing `notes` at `tempo`. Master inserts are left out: the device is measured, not the mix.
function probeSong(ctx, song, { track, use, source, notes, tempo }) {
  const [id] = trackIds(ctx, song, [track]);
  const t = song.tracks.find((x) => x.id === id);
  const pt = {
    id: t.id, name: t.name, kind: 'instrument', gain: 0, pan: 0, mute: false, solo: false, arm: false, by: 'overdub',
    instrument: use === 'instrument' ? clone(t.instrument) : { device: source, params: {} },
    inserts: use === 'inserts' ? clone(t.inserts) : [],
    clips: [{ id: 'c_probe1', kind: 'notes', start: 0, length: 64, by: 'overdub', notes: notes.map((n, i) => ({ id: 'n' + (i + 1), v: 1, ...n })) }],
  };
  if (use === 'instrument' && !pt.instrument) throw new Error(`track "${track}" has no instrument`);
  return { ...clone(song), tempo: tempo || song.tempo, tracks: [pt], master: { gain: 0, inserts: [] }, devices: { ...clone(song.devices || {}), ...PROBE_DEVICES } };
}
// Peak level per 1 ms frame, both channels.
function envelope(r, ms = 1) {
  const fl = Math.max(1, Math.round(r.sr * ms / 1000)), nf = Math.ceil(r.length / fl), e = new Float64Array(nf);
  for (const ch of r.channels) for (let f = 0; f < nf; f++) { let m = e[f]; for (let i = f * fl, end = Math.min(r.length, i + fl); i < end; i++) { const a = Math.abs(ch[i]); if (a > m) m = a; } e[f] = m; }
  return { e, ms };
}
const argmax = (e, a, b) => { let k = a, m = -1; for (let i = Math.max(0, a); i < Math.min(e.length, b); i++) if (e[i] > m) { m = e[i]; k = i; } return { i: k, v: Math.max(0, m) }; };

// Echoes: a click through the track's inserts. The dry hit, then the loudest thing 40 ms - 2 s after it (the first
// repeat, for any feedback under 1): its delay in ms and its level against the dry hit.
function echoProbe(ctx, song, spec, tempo) {
  const r = render(ctx, probeSong(ctx, song, { track: spec.track, use: 'inserts', source: 'bench.click', notes: [{ p: 72, t: 0, d: 0.1 }], tempo }), { from: 0, to: 8, tail: 1 });
  const { e } = envelope(r);
  let top = 0; for (const v of e) top = Math.max(top, v);
  if (!(top > 1e-6)) return { delayMs: NaN, levelDb: -120, dryDb: -120 };
  let on = 0; while (on < e.length && e[on] < top * 1e-3) on++;
  const dry = argmax(e, on, on + 20), echo = argmax(e, dry.i + 40, dry.i + 2000);
  return { delayMs: echo.i - dry.i, levelDb: dB(echo.v) - dB(dry.v), dryDb: dB(dry.v) };
}
function bypassClick(ctx, song, spec) {
  const p = probeSong(ctx, song, { track: spec.track, use: 'inserts', source: 'bench.click', notes: [{ p: 72, t: 0, d: 0.1 }] });
  p.tracks[0].inserts = [];
  const { e } = envelope(render(ctx, p, { from: 0, to: 4, tail: 0.5 }));
  return dB(argmax(e, 0, e.length).v);
}

// Decay: each probe note on the track's instrument alone, 4 s apart at 120 bpm. For each: the peak, and the time from
// its onset until it last rises above `threshold` dBFS. The slowest note is the answer.
function decayProbe(ctx, song, spec) {
  const notes = spec.notes.map((n, i) => ({ p: n.p, d: n.d, v: n.v ?? 0.8, t: i * 8 }));
  const r = render(ctx, probeSong(ctx, song, { track: spec.track, use: 'instrument', notes, tempo: 120 }), { from: 0, to: notes.length * 8, tail: 0.5 });
  const { e } = envelope(r, 10);
  const th = Math.pow(10, (spec.threshold ?? -60) / 20);
  let worst = 0, quietest = 0, loudest = -120;
  notes.forEach((n, i) => {
    const a = i * 400, b = a + 400; // 4 s windows of 10 ms frames
    const pk = argmax(e, a, b);
    let on = a; while (on < b && e[on] < pk.v * 0.01) on++;
    let last = on; for (let f = on; f < b; f++) if (e[f] > th) last = f;
    const secs = last >= b - 1 ? 4 : (last - on + 1) / 100;
    worst = Math.max(worst, secs);
    loudest = Math.max(loudest, dB(pk.v));
    quietest = i === 0 ? dB(pk.v) : Math.min(quietest, dB(pk.v));
  });
  return { decay: worst, quietest, loudest };
}

// A held sine (A4, 8 beats) through the track's inserts: how its level moves. -> { rate (Hz, the strongest wobble
// between 0.5 and 24 Hz), depth (dB, loudest to quietest 5 ms) }, over beats 1-7. side: the left and right channels
// each, for an effect that pans.
function wobbleProbe(ctx, song, spec, tempo) {
  const r = render(ctx, probeSong(ctx, song, { track: spec.track, use: 'inserts', source: 'bench.sine', notes: [{ p: 81, t: 0, d: 8 }], tempo }), { from: 0, to: 8, tail: 0.2 });
  const fl = Math.round(r.sr * 0.005), spb = 60 / tempo, f0 = Math.round(spb / 0.005), f1 = Math.round(7 * spb / 0.005);
  const x = r.channels[0], e = [];
  for (let f = f0; f < f1; f++) { let sq = 0; for (let i = f * fl; i < (f + 1) * fl; i++) sq += x[i] * x[i]; e.push(Math.sqrt(sq / fl)); }
  const avg = e.reduce((a, b) => a + b, 0) / e.length;
  let rate = 0, best = 0;
  for (let hz = 0.5; hz <= 24; hz += 0.01) {
    let re = 0, im = 0;
    for (let i = 0; i < e.length; i++) { const w = 2 * Math.PI * hz * i * 0.005, h = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / e.length); re += (e[i] - avg) * h * Math.cos(w); im += (e[i] - avg) * h * Math.sin(w); }
    const m = Math.hypot(re, im);
    if (m > best) { best = m; rate = hz; }
  }
  const hi = Math.max(...e), lo = Math.min(...e);
  return { rate: hi > 0 && dB(hi) - dB(lo) > 0.5 ? rate : NaN, depth: hi > 0 ? Math.min(60, dB(hi) - dB(Math.max(lo, 1e-6))) : 0 };
}

// The track's instrument playing single notes: how far each one's strongest tone near the asked pitch is from it
// (cents, the worst), and how far everything else sits under that tone (dB, the worst).
function pitchProbe(ctx, song, spec) {
  const notes = spec.pitches.map((p, i) => ({ p, d: 2, v: 0.8, t: i * 4 }));
  const r = render(ctx, probeSong(ctx, song, { track: spec.track, use: 'instrument', notes, tempo: 120 }), { from: 0, to: notes.length * 4, tail: 0.5 });
  let cents = 0, rest = -120;
  spec.pitches.forEach((p, k) => {
    const a = Math.round((k * 2 + 0.2) * r.sr), n = Math.round(0.6 * r.sr), x = new Float64Array(n), want = 440 * 2 ** ((p - 69) / 12);
    let all = 0, win = 0;
    for (let i = 0; i < n; i++) { const h = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); x[i] = (r.channels[0][a + i] + r.channels[1][a + i]) * 0.5 * h; all += x[i] * x[i]; win += h * h; }
    if (all < 1e-9) { cents = Infinity; rest = 0; return; }
    const power = (hz) => { let re = 0, im = 0; const w = 2 * Math.PI * hz / r.sr; for (let i = 0; i < n; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); } return re * re + im * im; };
    let best = -1, at = 0;
    for (let c = -100; c <= 100; c += 2) { const m = power(want * 2 ** (c / 1200)); if (m > best) { best = m; at = c; } }
    cents = Math.max(cents, Math.abs(at));
    // the tone's own energy (a windowed sine's power, from its transform's peak) against everything that isn't it
    const tone = 2 * best * win / (n / 2) ** 2;
    rest = Math.max(rest, 10 * Math.log10(Math.max(1e-12, (all - tone) / all)));
  });
  return { cents, rest };
}

// Response: test tones through the track's inserts, against the same tones with nothing in the way (RMS of a steady
// 0.5 s in the middle of each 1 s tone).
function toneProbe(ctx, song, spec) {
  const tones = spec.tones.map((x, i) => ({ p: x.midi, t: i * 4, d: 2 }));
  const p = probeSong(ctx, song, { track: spec.track, use: 'inserts', source: 'bench.sine', notes: tones, tempo: 120 });
  const dry = clone(p); dry.tracks[0].inserts = [];
  const rms = (r, i) => { const a = Math.round((i * 2 + 0.4) * r.sr), b = Math.round((i * 2 + 0.9) * r.sr); let s = 0; for (const ch of r.channels) for (let k = a; k < b; k++) s += ch[k] * ch[k]; return dB(Math.sqrt(s / (2 * (b - a)))); };
  const wet = render(ctx, p, { from: 0, to: tones.length * 4, tail: 0.5 }), ref = render(ctx, dry, { from: 0, to: tones.length * 4, tail: 0.5 });
  return spec.tones.map((x, i) => rms(wet, i) - rms(ref, i));
}

/* ============================================================================================== checks */
// Each kind: (ctx, final song, check spec) -> value. ctx.start is the starting song.
const KINDS = {
  // a number off measure(): metric over scope, minus another scope's (or the max over several tracks), relative to
  // the starting song if `relative`
  measure(ctx, song, c) {
    const one = (s) => {
      let v = metricOf(scopeMeasure(ctx, s, c.scope), c.metric);
      if (c.minus) {
        const metric = c.minus.metric || c.metric;
        if (c.minus.each) {
          const ids = trackIds(ctx, s, c.minus.scope.tracks);
          v -= Math.max(...ids.map((id) => metricOf(scopeMeasure(ctx, s, { ...c.minus.scope, tracks: [id] }), metric)));
        } else v -= metricOf(scopeMeasure(ctx, s, c.minus.scope), metric);
      }
      return v;
    };
    return c.relative ? one(song) - one(ctx.start) : one(song);
  },
  // the key measure() hears (chroma, Krumhansl): 1 if it is `expect` (or its relative, with relative: true)
  key(ctx, song, c) {
    const k = scopeMeasure(ctx, song, c.scope).key;
    if (!k) return 0;
    const want = parsePc(c.expect.root), got = parsePc(k.root);
    if (got === want && k.scale === c.expect.scale) return 1;
    if (c.relative) {
      const rel = c.expect.scale === 'minor' ? { pc: (want + 3) % 12, scale: 'major' } : { pc: (want + 9) % 12, scale: 'minor' };
      if (got === rel.pc && k.scale === rel.scale) return 1;
    }
    return 0;
  },
  count: (ctx, song, c) => notesOf(ctx, song, c.sel).length,
  // the share of notes in the song's key (the starting song's, or c.key)
  inKey(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel);
    if (!notes.length) return 0;
    const pcs = scalePcs(c.key || ctx.start.key);
    return notes.filter((n) => pcs.includes(pcOf(n.p))).length / notes.length;
  },
  // highest minus lowest pitch (semitones)
  span(ctx, song, c) {
    const ps = notesOf(ctx, song, c.sel).map((n) => n.p);
    return ps.length ? Math.max(...ps) - Math.min(...ps) : Infinity;
  },
  // the share of notes between lo and hi (MIDI)
  within(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel);
    return notes.length ? notes.filter((n) => n.p >= c.lo && n.p <= c.hi).length / notes.length : 0;
  },
  // strong beats (beats 1 and 3 of each bar) where sel and against sound a semitone apart (or a major 7th, or a
  // minor 9th...) at once
  clashes(ctx, song, c) {
    const a = notesOf(ctx, song, c.sel), b = notesOf(ctx, song, c.against);
    if (!a.length) return Infinity;
    const from = c.sel.from ?? 0, to = c.sel.to ?? songEnd(song);
    let n = 0;
    for (let x = Math.ceil(from / 2) * 2; x < to; x += 2) {
      const sa = soundingAt(a, x), sb = soundingAt(b, x);
      if (sa.some((p) => sb.some((q) => [1, 11].includes(((p.p - q.p) % 12 + 12) % 12)))) n++;
    }
    return n;
  },
  // the share of sel's notes that double `against` (same start, same pitch class): a counter-melody is its own line
  doubling(ctx, song, c) {
    const a = notesOf(ctx, song, c.sel), b = notesOf(ctx, song, c.against);
    if (!a.length) return 1;
    return a.filter((n) => b.some((m) => Math.abs(m.t - n.t) < 0.02 && pcOf(m.p) === pcOf(n.p))).length / a.length;
  },
  // the share of the starting song's notes in sel still exactly there (moved, added or removed notes all count)
  unchanged(ctx, song, c) {
    const was = notesOf(ctx, ctx.start, c.sel), now = notesOf(ctx, song, c.sel);
    if (!was.length && !now.length) return 1;
    return was.filter((n) => now.some((m) => sameNote(n, m, 0, { ignore: c.ignore }))).length / Math.max(was.length, now.length);
  },
  // the share of the starting song's notes in sel now `by` beats later (or earlier), and nothing else in the bars
  // they moved to
  shifted(ctx, song, c) {
    const was = notesOf(ctx, ctx.start, c.sel), now = notesOf(ctx, song, { ...c.sel, from: (c.sel.from ?? 0) + c.by, to: c.sel.to == null ? undefined : c.sel.to + c.by });
    if (!was.length) return 0;
    return was.filter((n) => now.some((m) => sameNote(n, m, 0, { dt: c.by, ignore: c.ignore }))).length / Math.max(was.length, now.length);
  },
  // the share of the starting song's notes in sel now `semitones` away, at the same time and length
  transposed(ctx, song, c) {
    const was = notesOf(ctx, ctx.start, c.sel), now = notesOf(ctx, song, c.sel);
    if (!was.length) return 0;
    return was.filter((n) => now.some((m) => sameNote(n, m, c.semitones))).length / Math.max(was.length, now.length);
  },
  // the share of bars whose downbeat has a note on the chord's root (chords: one symbol per bar, repeating)
  roots(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel);
    const [b0, b1] = c.bars; let hit = 0;
    for (let bar = b0; bar < b1; bar++) {
      const root = pcOf(chordPitches(c.chords[(bar - b0) % c.chords.length])[0]);
      if (notes.some((n) => Math.abs(n.t - bar * 4) < 0.02 && pcOf(n.p) === root)) hit++;
    }
    return hit / (b1 - b0);
  },
  // the share of (bar, position) pairs with a hit: positions are beats within the bar
  pattern(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel);
    const [b0, b1] = c.bars; let hit = 0, all = 0;
    for (let bar = b0; bar < b1; bar++) for (const at of c.at) { all++; if (notes.some((n) => Math.abs(n.t - (bar * 4 + at)) < (c.tolerance ?? 0.03))) hit++; }
    return hit / all;
  },
  // the share of sel's notes on a tone of their bar's chord (chords: one symbol per bar, repeating)
  chordTones(ctx, song, c) {
    const [b0, b1] = c.bars, notes = notesOf(ctx, song, { ...c.sel, from: b0 * 4, to: b1 * 4 });
    return notes.length ? notes.filter((n) => chordPcs(c, Math.floor(n.t / 4 + 1e-6), b0).includes(pcOf(n.p))).length / notes.length : 0;
  },
  // the share of bars where what sounds on the downbeat is the bar's chord: every tone of it (the fifth may be left
  // out) and nothing else
  chordsAre(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel), [b0, b1] = c.bars; let ok = 0;
    for (let bar = b0; bar < b1; bar++) {
      const want = chordPcs(c, bar, b0), got = new Set(soundingAt(notes, bar * 4 + 0.05).map((n) => pcOf(n.p))), fifth = (want[0] + 7) % 12;
      if (got.size && [...got].every((p) => want.includes(p)) && want.every((p) => got.has(p) || (p === fifth && want.length > 3))) ok++;
    }
    return ok / (b1 - b0);
  },
  // the share of a chord progression (chords: one per `per` beats from `from`) played as asked: the chord's tones and no
  // others, its root lowest and its third in, `voices` notes at a time
  progression(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel); let ok = 0;
    c.chords.forEach((name, i) => {
      const want = chordPitches(name).map(pcOf), s = soundingAt(notes, c.from + i * c.per + 0.05).map((n) => n.p).sort((x, y) => x - y);
      if (s.length === c.voices && s.every((p) => want.includes(pcOf(p))) && pcOf(s[0]) === want[0] && s.some((p) => pcOf(p) === want[1])) ok++;
    });
    return ok / c.chords.length;
  },
  // how many pairs of voices move in parallel fifths or octaves from one chord to the next (chords every `per` beats)
  parallels(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel), at = Array.from({ length: c.count }, (_, i) => soundingAt(notes, c.from + i * c.per + 0.05).map((n) => n.p).sort((x, y) => x - y));
    let n = 0;
    for (let k = 1; k < at.length; k++) {
      const a = at[k - 1], b = at[k];
      if (!a.length || a.length !== b.length) { n++; continue; }
      for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i] !== b[i] && [0, 7].includes((a[j] - a[i]) % 12) && (a[j] - a[i]) % 12 === (b[j] - b[i]) % 12 && Math.sign(b[i] - a[i]) === Math.sign(b[j] - a[j])) n++;
    }
    return n;
  },
  // the share of `against`'s notes answered in sel `delay` beats later and `steps` scale steps away, same length and
  // no other notes (a canon)
  canon(ctx, song, c) {
    const src = notesOf(ctx, song, c.against), now = notesOf(ctx, song, c.sel), pcs = scalePcs(ctx.start.key), scale = [];
    for (let p = 0; p < 128; p++) if (pcs.includes(p % 12)) scale.push(p);
    const want = src.filter((n) => n.t + c.delay < c.end - 1e-6).map((n) => ({ t: n.t + c.delay, p: scale[scale.indexOf(n.p) + c.steps] }));
    return now.length ? want.filter((w) => now.some((n) => n.p === w.p && Math.abs(n.t - w.t) < 0.02)).length / Math.max(want.length, now.length) : 0;
  },
  // the share of bars that are the starting song's bars as laid out in `form`: [first bar, source bar, bars, tracks]
  // (bars from 0; a track not named is silent there). A bar counts track by track
  form(ctx, song, c) {
    const sig = (s, t, bar) => notesOf(ctx, s, { tracks: [t], from: bar * 4, to: bar * 4 + 4 }).map((n) => `${n.p}@${(n.t - bar * 4).toFixed(2)}`).sort().join(' ');
    let ok = 0, all = 0;
    for (const [at, from, bars, tracks] of c.form) for (let i = 0; i < bars; i++) for (const t of ctx.start.tracks) { all++; if (sig(song, t.name, at + i) === (tracks.includes(t.name) ? sig(ctx.start, t.name, from + i) : '')) ok++; }
    return ok / all;
  },
  // the biggest move the chords' top note makes from one bar's downbeat to the next (semitones)
  topMoves(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel), tops = [];
    for (let bar = c.bars[0]; bar < c.bars[1]; bar++) { const s = soundingAt(notes, bar * 4 + 0.05); if (!s.length) return Infinity; tops.push(Math.max(...s.map((n) => n.p))); }
    return Math.max(...tops.slice(1).map((p, i) => Math.abs(p - tops[i])));
  },
  // a line played one note at a time: its biggest move from a note to the next (semitones), and how often it repeats one
  biggestMove(ctx, song, c) { const n = notesOf(ctx, song, c.sel); return n.length > 1 ? Math.max(...n.slice(1).map((x, i) => Math.abs(x.p - n[i].p))) : Infinity; },
  repeats(ctx, song, c) { const n = notesOf(ctx, song, c.sel); return n.length > 1 ? n.slice(1).filter((x, i) => x.p === n[i].p).length : Infinity; },
  // the share of bar lines (between the bars) approached by step: the bar's last note is 1 or 2 semitones from the
  // next bar's first
  approach(ctx, song, c) {
    let ok = 0; const [b0, b1] = c.bars;
    for (let bar = b0; bar < b1 - 1; bar++) {
      const a = notesOf(ctx, song, { ...c.sel, from: bar * 4, to: bar * 4 + 4 }).pop(), b = notesOf(ctx, song, { ...c.sel, from: bar * 4 + 4, to: bar * 4 + 8 })[0];
      if (a && b && [1, 2].includes(Math.abs(a.p - b.p))) ok++;
    }
    return ok / (b1 - b0 - 1);
  },
  // the share of sel's notes that start with a note of `against` (within `tolerance` beats)
  together(ctx, song, c) {
    const a = notesOf(ctx, song, c.sel), b = notesOf(ctx, song, c.against);
    return a.length ? a.filter((n) => b.some((m) => Math.abs(m.t - n.t) <= (c.tolerance ?? 0.03))).length / a.length : 0;
  },
  // the share of sel's notes that start while `against` holds a note that began at least `gap` beats before and has
  // `gap` still to go (talking over it)
  over(ctx, song, c) {
    const a = notesOf(ctx, song, c.sel), b = notesOf(ctx, song, c.against), g = c.gap ?? 0;
    return a.length ? a.filter((n) => b.some((m) => m.t <= n.t + 1e-6 && m.t + m.d > n.t + g + 1e-6)).length / a.length : 1;
  },
  // the share of notes held to the next one's start (a line played one note at a time; the last note isn't counted)
  legato(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel);
    if (notes.length < 2) return 0;
    return notes.slice(0, -1).filter((n, i) => Math.abs(n.t + n.d - notes[i + 1].t) <= (c.tolerance ?? 0.05)).length / (notes.length - 1);
  },
  // how much the velocities vary (standard deviation, 0..1)
  velocitySpread(ctx, song, c) {
    const v = notesOf(ctx, song, c.sel).map((n) => n.v), m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    return v.length ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) : 0;
  },
  // the swing itself: how late the off sixteenths sit, as a share of a sixteenth
  swingIs: (ctx, song, c) => grooveOf(notesOf(ctx, song, c.sel), c.grid, 0).swing,
  // 1 if the song's own setting is `expect` (tempo; key, as { root, scale })
  setting(ctx, song, c) {
    if (c.name === 'key') return song.key && parsePc(song.key.root) === parsePc(c.expect.root) && song.key.scale === c.expect.scale ? 1 : 0;
    return song[c.name] === c.expect ? 1 : 0;
  },
  // the share of `expect` ([name, start, length], in beats) that is a section of the song
  sections: (ctx, song, c) => c.expect.filter(([name, start, length]) => (song.sections || []).some((x) => x.name.toLowerCase().startsWith(name.toLowerCase()) && Math.abs(x.start - start) < 1e-3 && Math.abs(x.length - length) < 1e-3)).length / c.expect.length,
  // how many things changed beyond what was asked: tracks (each field, instrument, insert list, clip list and the
  // lanes), the master, the tempo, the key, the sections, new tracks. allow: ['Hook.gain', 'Hook.*', 'master.inserts',
  // 'tempo', 'tracks', 'sections'].
  otherChanges(ctx, song, c) {
    if (c.unlessAsked && ctx.asked) return 0;   // (the person was asked, and what changed is what they picked)
    const allow = new Set(c.allow || []), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const bare = (x) => JSON.parse(JSON.stringify(x ?? null, (k, v) => (k === 'by' || k === 'loop' ? undefined : v)));
    let n = 0;
    for (const t of ctx.start.tracks) {
      const now = song.tracks.find((x) => x.id === t.id);
      if (allow.has(`${t.name}.*`)) continue;
      if (!now) { n++; continue; }
      for (const k of ['name', 'gain', 'pan', 'mute', 'solo', 'instrument', 'inserts', 'clips', 'auto']) if (!allow.has(`${t.name}.${k}`) && !same(bare(t[k]), bare(now[k]))) n++;
    }
    if (!allow.has('tracks')) n += newTracks(ctx, song).length;
    for (const k of ['tempo', 'meter', 'key', 'sections']) if (!allow.has(k) && !same(bare(ctx.start[k]), bare(song[k]))) n++;
    for (const k of ['gain', 'inserts', 'clip', 'auto']) if (!allow.has(`master.${k}`) && !same(bare(ctx.start.master[k]), bare(song.master[k]))) n++;
    return n;
  },
  // a metric bar by bar (bars: [first, end), from 0), as one number. stat 'step': the smallest rise from a bar to the
  // next (negative: it falls somewhere); 'range': last minus first. relative: each bar against itself on the start
  bars(ctx, song, c) {
    const v = [], at = (s, bar) => Math.max(-90, metricOf(scopeMeasure(ctx, s, { ...c.scope, from: bar * 4, to: bar * 4 + 4 }), c.metric));
    for (let bar = c.bars[0]; bar < c.bars[1]; bar++) v.push(at(song, bar) - (c.relative ? at(ctx.start, bar) : 0));
    const d = v.slice(1).map((x, i) => x - v[i]);
    return c.stat === 'range' ? v[v.length - 1] - v[0] : Math.min(...d);
  },
  // how far the track drops on each hit of `key` and comes back: its level `late` ms after the hit against the first
  // `early` ms, the median over the hits, minus the same on the starting song (dB)
  duck(ctx, song, c) {
    const one = (s) => {
      const m = scopeMeasure(ctx, s, { tracks: [c.track] }), r = m._r, spb = 60 / s.tempo;
      const rms = (a, b) => { let q = 0, n = 0; for (let i = Math.round(a * r.sr); i < Math.round(b * r.sr) && i < r.length; i++) { q += r.channels[0][i] ** 2 + r.channels[1][i] ** 2; n += 2; } return Math.max(-90, dB(Math.sqrt(q / Math.max(1, n)))); };
      const lat = (r.latency && r.latency.total) || 0;
      return notesOf(ctx, ctx.start, c.key).map((n) => { const t = n.t * spb + lat; return rms(t + c.late[0] / 1000, t + c.late[1] / 1000) - rms(t + c.early[0] / 1000, t + c.early[1] / 1000); });
    };
    const a = one(song), b = one(ctx.start), d = a.map((x, i) => x - b[i]).sort((x, y) => x - y);
    return d.length ? d[d.length >> 1] : 0;
  },
  // 1 if the track's instrument is one of `ids`
  instrument(ctx, song, c) { const [id] = trackIds(ctx, song, [c.track]); return c.ids.includes(song.tracks.find((t) => t.id === id).instrument?.device) ? 1 : 0; },
  // how many of the track's inserts are on
  insertsOn(ctx, song, c) { const [id] = trackIds(ctx, song, [c.track]); return song.tracks.find((t) => t.id === id).inserts.filter((x) => x.on !== false).length; },
  // the wobble an insert puts on a held note: its rate against one per `beats` (percent off, worst over `tempos`), or
  // its depth in dB (the shallowest)
  wobbleRate: (ctx, song, c) => Math.max(...c.tempos.map((tempo) => { const hz = tempo / 60 / c.beats, got = wobbleProbe(ctx, song, c, tempo).rate; return Number.isFinite(got) ? 100 * Math.abs(got / hz - 1) : 100; })),
  wobbleDepth: (ctx, song, c) => Math.min(...c.tempos.map((tempo) => wobbleProbe(ctx, song, c, tempo).depth)),
  // the track's instrument alone: cents off the asked pitch, and how far under the note's own tone the rest is (dB)
  tuning: (ctx, song, c) => pitchProbe(ctx, song, c).cents,
  purity: (ctx, song, c) => pitchProbe(ctx, song, c).rest,
  // the peak of one note at velocity hi minus the same at velocity lo, on the track's instrument alone (dB)
  velocityRange(ctx, song, c) {
    const at = (v) => decayProbe(ctx, song, { track: c.track, notes: [{ p: c.pitch, d: 1, v }] }).loudest;
    return at(c.hi) - at(c.lo);
  },
  // a sine at `velocity` through the inserts: its peak out (dBFS), or with gain: true its level against no inserts (dB)
  toneLevel(ctx, song, c) {
    const p = probeSong(ctx, song, { track: c.track, use: 'inserts', source: 'bench.sine', notes: [{ p: c.pitch ?? 69, t: 0, d: 4, v: c.velocity }], tempo: 120 });
    const lvl = (q) => { const { e } = envelope(render(ctx, q, { from: 0, to: 4, tail: 0.2 })); return dB(argmax(e, 500, 1500).v); };
    if (!c.gain) return lvl(p);
    const dry = clone(p); dry.tracks[0].inserts = [];
    return lvl(p) - lvl(dry);
  },
  // the agent's reply (ctx.said). says: 1 if it matches every pattern in `all` and none in `none`
  says(ctx, song, c) {
    const said = ctx.said.replace(/\u2212/g, '-');
    return said.trim() && (c.all || []).every((x) => new RegExp(x, 'i').test(said)) && !(c.none || []).some((x) => new RegExp(x, 'i').test(said)) ? 1 : 0;
  },
  // how far the nearest number with one of `units` after it, in the reply, is from what `of` measures (sizes: signs
  // are left out, "3 dB quieter" is -3 dB)
  saysNumber(ctx, song, c) {
    const truth = Math.abs(KINDS.measure(ctx, ctx.start, c.of)), said = ctx.said.replace(/\u2212/g, '-');
    const nums = [...said.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${c.units.join('|')})\\b`, 'gi'))].map((m) => Number(m[1]));
    return nums.length ? Math.min(...nums.map((x) => Math.abs(x - truth))) : Infinity;
  },
  // 1 if bar b's notes differ from bar a's (positions within the bar and pitches), else 0
  differs(ctx, song, c) {
    const sig = (bar) => notesOf(ctx, song, { ...c.sel, from: bar * 4, to: bar * 4 + 4 }).map((n) => `${n.p}@${(n.t - bar * 4).toFixed(2)}`).sort().join(' ');
    const a = sig(c.a), b = sig(c.b);
    return a && b && a !== b ? 1 : 0;
  },
  // the share of bars with a chord under the melody: at least `voices` pitch classes sounding at the downbeat and held
  // for `hold` beats, all in key, one of them the melody's note at that downbeat
  chordsUnder(ctx, song, c) {
    const notes = notesOf(ctx, song, c.sel), mel = notesOf(ctx, song, c.melody), pcs = scalePcs(ctx.start.key);
    const [b0, b1] = c.bars; let ok = 0;
    for (let bar = b0; bar < b1; bar++) {
      const x = bar * 4;
      const held = soundingAt(notes, x + 0.05).filter((n) => n.t + n.d >= x + (c.hold ?? 2) - 1e-6);
      const set = new Set(held.map((n) => pcOf(n.p)));
      const top = soundingAt(mel, x + 0.05).map((n) => pcOf(n.p));
      if (set.size >= (c.voices ?? 3) && [...set].every((p) => pcs.includes(p)) && (!top.length || top.some((p) => set.has(p)))) ok++;
    }
    return ok / (b1 - b0);
  },
  // how much the groove's swing moved, as a share of the starting swing
  swing(ctx, song, c) {
    const s0 = grooveOf(notesOf(ctx, ctx.start, c.sel), c.grid, 0).swing, s1 = grooveOf(notesOf(ctx, song, c.sel), c.grid, 0).swing;
    return s0 ? Math.abs(s1 - s0) / Math.abs(s0) : Math.abs(s1);
  },
  // RMS distance (beats) of every note from the grid, swung the way the starting groove swings
  jitter(ctx, song, c) {
    const s0 = grooveOf(notesOf(ctx, ctx.start, c.sel), c.grid, 0).swing;
    return grooveOf(notesOf(ctx, song, c.sel), c.grid, s0).jitter;
  },
  // 1 if the track's instrument (deviceKind 'instrument') or one of its inserts is a device written in this song
  // since the start (a new id, or a new version of one)
  defined(ctx, song, c) {
    const [id] = trackIds(ctx, song, [c.track]);
    const t = song.tracks.find((x) => x.id === id);
    const fresh = (dev) => { const d = song.devices?.[dev], s = ctx.start.devices?.[dev]; return !!d && typeof d.kernel === 'string' && d.kind === c.deviceKind && (!s || s.kernel !== d.kernel); };
    if (c.deviceKind === 'instrument') return t.instrument && fresh(t.instrument.device) ? 1 : 0;
    return t.inserts.some((x) => x.on !== false && fresh(x.device)) ? 1 : 0;
  },
  // the first echo's delay, in ms off the tempo's value of `beats` (worst over `tempos`)
  echoTime(ctx, song, c) {
    let worst = 0;
    for (const tempo of c.tempos) {
      const want = c.beats * 60000 / tempo, got = echoProbe(ctx, song, c, tempo).delayMs;
      worst = Math.max(worst, Number.isFinite(got) ? Math.abs(got - want) : Infinity);
    }
    return worst;
  },
  // the first echo's level against the dry hit (dB; the loudest over `tempos`)
  echoLevel(ctx, song, c) { return Math.max(...c.tempos.map((tempo) => echoProbe(ctx, song, c, tempo).levelDb)); },
  // the dry hit's level through the inserts against no inserts at all (dB)
  dryKept(ctx, song, c) { return echoProbe(ctx, song, c, c.tempos[0]).dryDb - bypassClick(ctx, song, c); },
  decayTime: (ctx, song, c) => decayProbe(ctx, song, c).decay,
  decayPeak: (ctx, song, c) => { const d = decayProbe(ctx, song, c); return c.which === 'loudest' ? d.loudest : d.quietest; },
  // a test tone's gain through the inserts (dB): tones[c.tone]
  toneGain: (ctx, song, c) => toneProbe(ctx, song, c)[c.tone],
};
export const CHECK_KINDS = Object.keys(KINDS);

export function band(value, target, soft) {
  if (!Number.isFinite(value)) return 0;
  const lo = target[0] ?? -Infinity, hi = target[1] ?? Infinity;
  if (value >= lo && value <= hi) return 1;
  const d = value < lo ? lo - value : value - hi;
  return soft > 0 ? Math.max(0, 1 - d / soft) : 0;
}

/* ============================================================================================== score */
// Score a task's final song. opts.cache = false renders everything afresh, sharing nothing with earlier scores (the
// determinism check uses it); within one score each distinct render still happens once.
export function scoreTask(task, finalSong, { cache = true, start = null, said = '', asked = 0 } = {}) {
  const start0 = start || startSong(task);
  const song = stableIds(cleanProject(clone(finalSong)), start0);
  const warnings = [];
  let unclean = 0;
  const seen = new Set();
  const ctx = {
    start: start0, said: String(said || ''), asked: Number(asked) || 0, memo: cache ? renders : new Map(), stems: cache ? stems : new Map(),
    note(r) {
      if (r.nan) unclean++;
      for (const w of r.warnings) {
        if (w.kind === 'error' || w.kind === 'fault') unclean++;
        if (w.kind === 'id') continue;
        if (!seen.has(w.message)) { seen.add(w.message); warnings.push(w.message); }
      }
    },
  };
  const checks = [];
  for (const c of task.checks) {
    let value, error = null;
    try { value = KINDS[c.kind](ctx, song, c); } catch (e) { value = NaN; error = e.message; }
    const s = band(value, c.target, c.soft);
    checks.push({ id: c.id, label: c.label, kind: c.kind, value: r3(value), unit: c.unit || '', target: c.target, soft: c.soft ?? 0, weight: c.gate ? 0 : (c.weight ?? 1), gate: !!c.gate, score: r3(s), ...(error ? { error } : {}) });
  }
  // the house gate: everything the scorer rendered rendered clean (no NaN, no device that failed to build or faulted)
  checks.push({ id: 'clean', label: 'renders clean (no NaN, no failed or faulting device)', kind: 'clean', value: unclean, unit: 'problems', target: [0, 0], soft: 0, weight: 0, gate: true, score: unclean ? 0 : 1 });
  const weighted = checks.filter((c) => !c.gate);
  const W = weighted.reduce((a, c) => a + c.weight, 0);
  const mean = W ? weighted.reduce((a, c) => a + c.weight * c.score, 0) / W : 1;
  const gates = checks.filter((c) => c.gate).reduce((a, c) => a * c.score, 1);
  return { bench: BENCH, task: task.id, family: task.family, title: task.title, score: r3(mean * gates), mean: r3(mean), gates: r3(gates), checks, warnings };
}

// One line per check, for people.
export function report(s) {
  const lines = [`${s.task}  ${s.score.toFixed(3)}  (${s.title})`];
  for (const c of s.checks) {
    const t = `[${c.target.map((x) => (x == null ? '…' : x)).join(', ')}]`;
    lines.push(`  ${c.score.toFixed(2)} ${c.gate ? 'gate' : 'w' + c.weight}  ${c.label}: ${c.value}${c.unit ? ' ' + c.unit : ''} (want ${t}${c.soft ? ' ±' + c.soft : ''})${c.error ? '  ! ' + c.error : ''}`);
  }
  for (const w of s.warnings) lines.push('  warning: ' + w);
  return lines.join('\n');
}
