// The sound pins: every kernel device, at its defaults, on every preset and with every param at its ends (every option
// of a switch), hashed, and a few seconds of every golden scene. tools/golden-test.js renders them and holds them to
// tools/pins.json; a moved pin means that device's sound moved at that setting.
//
//   cases(def)        [{ label, params }]: 'default', each preset, then the params, a few moved at a time, on the
//                     defaults and each preset in turn (so a param that is silent at the defaults is heard on a preset)
//                     and four ways of playing it: every knob swept through its range (what is wrong only between the
//                     ends), at 44.1 and at 96 kHz, and with all its voices held at once
//   renderCase(def, params, { long, sr, sweep, held })   { sha, rms, peak, errs, secs }: a short phrase (or a slice of
//                     guitar and drums) through the KernelCore the AudioWorklet runs
//   latencyOf(def)    { says, is }: the latency its def declares and its kernel reports, in samples at 48 kHz
//   costOf(render)    { r, cpu }: what a render() of the above returns, and its share of real time on a quiet machine
//   rings(def)        an instrument's notes let go: seconds until its last voice is free (Infinity: it never is)
//   PINNED()          the defs pinned: every registered kernel device and the showcase's
//   quickOpts(scene)  the seconds of a golden scene every run renders (null: the whole of it)
//   read(pin), near(pin, got)   a pin is 'sha rms peak' (dB); on another JS engine only the levels are held
//
// This replaced measuring each device in CI. The measurements (is the 909's clap three bursts?) are in tools/lab/: run a
// device's lab when you change its sound on purpose, then pin the new sound. Bit-exact samples can't have moved a
// measurement, so between changes there is nothing to measure.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { kernelCore, kernelCompiler } from '../app/src/kernel/worklet.js';
import { kernelSpecs } from '../app/src/kernel/host.js';
import { makeDsp } from '../app/src/kernel/dsp.js';
import { listDevices, getDevice, paramValues, normParam } from '../app/src/devices/registry.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import '../app/src/devices/guitar/index.js';
import { SHOWCASE } from '../app/src/devices/showcase.js';
import { dataFor, dataPath } from '../app/src/engine/node/data.js';
import { diStrum, drumLoop } from '../app/src/audio/testsignals.js';

const SR = 48000,
  Q = 128;
const cores = new Map(); // a KernelCore class for each sample rate
export const CPU_MAX = 0.25; // of real time: the device check's budget (kernel/check.js)

// What a render costs, as a share of real time on a fast core of an M5 Pro with nothing else to do. The clock is this
// thread's CPU time, which waiting doesn't move but a slow or shared core does; so a fixed piece of work of a kernel's
// kind (sines, filters, a delay line) is timed just before and just after it, and the render is counted in those.
const REF_MS = 5.7; // what that work takes there (the least of 1,800, December 2026)
const line = new Float32Array(48000);
let warm = false;
export function reference() {
  let ph = 0,
    a = 0,
    b = 0,
    w = 0;
  for (let k = 0; k < 600 * 8; k++) {
    for (let i = 0; i < 128; i++) {
      ph += 0.031 + (k % 8) * 1e-3;
      if (ph > 2 * Math.PI) ph -= 2 * Math.PI;
      const x = Math.sin(ph) + 0.3 * line[(w + i * 37) % 48000];
      a += 0.2 * (x - a);
      b += 0.1 * (a - b);
      line[(w + i) % 48000] = 0.5 * b;
    }
    w = (w + 16) % 48000;
  }
  return b;
}
const cpuMs = (f) => {
  const a = process.threadCpuUsage(),
    r = f(),
    u = process.threadCpuUsage(a);
  return [(u.user + u.system) / 1000, r];
};
export function costOf(render) {
  for (let i = 0; !warm && i < 10; i++) reference();
  warm = true;
  const [before] = cpuMs(reference),
    [ms, r] = cpuMs(render),
    [after] = cpuMs(reference);
  return { r, cpu: ((ms / ((before + after) / 2)) * REF_MS) / 1000 / r.secs };
}

export const PINNED = () =>
  [
    ...listDevices()
      .map((d) => getDevice(d.id))
      .filter((d) => !d.build && d.flavour !== 'graph' && typeof d.kernel === 'string'),
    ...SHOWCASE.map((d) => ({ ...d, params: (d.params || d.knobs || []).map(normParam) })),
  ].filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i);
export const fetched = (def) => Object.values(def.data || {}).every((h) => fs.existsSync(dataPath(h)));

// The guitar amps are one engine on 27 voicings. Its params are swept in full on these three (clean at 2x, high gain,
// an octave divider); the others get every param at one end, then at the other.
const AMPS_IN_FULL = new Set(['amp.clean', 'amp.recto', 'amp.abyss']);

// the values each param is tried at. Params that share a list of options (eight matrix slots, two oscillators) deal them
// out between them: every option is tried on one of them, and each of them is moved at least twice
function valuesOf(def) {
  const moving = def.params.filter((p) => p.min !== p.max),
    listOf = (p) => JSON.stringify(p.opts),
    dealt = new Map();
  return moving.map((p) => {
    if (!p.opts) return [p.key, [p.min, p.max]];
    const of = moving.filter((q) => q.opts && listOf(q) === listOf(p)).length,
      at = dealt.get(listOf(p)) || 0,
      n = p.opts.length;
    dealt.set(listOf(p), at + 1);
    const mine = p.opts.map((_, i) => p.min + i).filter((_, i) => i % of === at);
    return [p.key, mine.length > 1 ? mine : [p.min + (at % n), p.min + ((at + 1) % n)]];
  });
}

// the ways of playing it, on the defaults (the amps are one engine: three stand for them)
const WAYS = [
  { label: 'every knob swept', how: { long: true, sweep: true } },
  { label: 'at 44.1 kHz', how: { sr: 44100 } },
  { label: 'at 96 kHz', how: { sr: 96000 } },
  { label: 'every voice held', how: { held: true }, kind: 'instrument' },
];
const waysOf = (def) => (def.id.startsWith('amp.') && !AMPS_IN_FULL.has(def.id) ? [] : WAYS.filter((w) => !w.kind || w.kind === def.kind).map(({ label, how }) => ({ label, how, params: {} })));

// Light Table's matrix, patched: a slot moves nothing at an amount of 0, so its options alone say little. Everything the
// matrix can move is on, all eight slots are in use, and between the five every destination and every source is.
function patched(def) {
  const opts = (k) => def.params.find((p) => p.key === k)?.opts?.length;
  const dsts = opts('m1_dst') - 1,
    srcs = opts('m1_src') - 1;
  if (!(dsts > 0 && srcs > 0)) return [];
  const on = { a_warp: 2, a_warp_amt: 0.3, b_level: 0.6, b_warp: 2, b_warp_amt: 0.3, b_unison: 3, sub_level: 0.4, noise_level: 0.3, flt_drive: 0.3, fx_dist: 1, fx_drive: 0.3, fx_drive_mix: 0.5, fx_chorus_mix: 0.3, fx_delay_mix: 0.3, fx_delay_time: 0, fx_verb_mix: 0.3, fx_mband: 40, macro1: 0.5, macro2: 0.6, macro3: 0.7, macro4: 0.8 };
  const n = Math.ceil(dsts / 8);
  const cases = Array.from({ length: n }, (_, c) => {
    const params = { ...on };
    // (the LFOs keep four slots, so their rates are heard; the other sources take turns on the rest)
    for (let s = 0; s < 8; s++) Object.assign(params, { [`m${s + 1}_src`]: s < 4 ? 4 + s : 1 + ((s - 4 + 4 * c) % srcs), [`m${s + 1}_dst`]: 1 + ((c + n * s) % dsts), [`m${s + 1}_amt`]: 0.6 });
    return { label: `the matrix patched, ${c + 1} of ${n}`, params };
  });
  // a slot that moves another slot's amount is heard only where that slot moves something in the voice: so four slots
  // here move the other four's, from the mod wheel (only the long notes send one) and the macros among them
  const at = (list, name) => def.params.find((p) => p.key === list).opts.indexOf(name);
  const wires = [['LFO1', 'M3 AMT'], ['MACRO 1', 'M6 AMT'], ['LFO3', 'A PITCH'], ['MACRO 2', 'M7 AMT'], ['MOD WHEEL', 'M8 AMT'], ['LFO2', 'CUTOFF'], ['LFO4', 'PITCH'], ['LFO1', 'A POS']];
  const params = { ...on };
  wires.forEach(([src, dst], s) => Object.assign(params, { [`m${s + 1}_src`]: at('m1_src', src), [`m${s + 1}_dst`]: at('m1_dst', dst), [`m${s + 1}_amt`]: 0.4 }));
  return [...cases, { label: 'the matrix patched into itself', params, how: { long: true } }];
}

export function cases(def) {
  return [...settings(def), ...patched(def), ...waysOf(def)];
}
function settings(def) {
  const presets = (def.presets || []).map((p) => ({ label: p.name, params: p.params }));
  const out = [{ label: 'default', params: {} }, ...presets];
  const bases = out.slice();
  const vals = valuesOf(def);
  const add = (move) => {
    const base = bases[(out.length - bases.length) % bases.length];
    const said = Object.entries(move).map(([k, v]) => `${k} ${+v.toFixed(3)}`);
    out.push({ label: `${said.join(', ')}${base.label === 'default' ? '' : ` on ${base.label}`}`, params: { ...base.params, ...move } });
  };
  if (def.id.startsWith('amp.') && !AMPS_IN_FULL.has(def.id)) {
    for (const end of [0, 1]) add(Object.fromEntries(vals.map(([k, v], i) => [k, (i + end) % 2 ? v[v.length - 1] : v[0]])));
    out.at(-2).label = 'its params at alternate ends';
    out.at(-1).label = 'its params at the other ends';
    return out;
  }
  const some = vals.length > 40 ? 5 : 3; // (a big device's, five at a time)
  const rounds = Math.max(0, ...vals.map(([, v]) => v.length));
  for (let r = 0; r < rounds; r++) {
    const left = vals.filter(([, v]) => r < v.length);
    // (neighbours swap ends, so a level isn't turned down with everything it carries)
    for (let i = 0; i < left.length; i += some) add(Object.fromEntries(left.slice(i, i + some).map(([k, v], j) => [k, v.length === 2 ? v[(r + j) % 2] : v[r]])));
  }
  return out;
}

export function make(def, params, sr = SR) {
  if (!cores.has(sr)) cores.set(sr, kernelCore(sr, makeDsp(sr), kernelCompiler));
  const K = cores.get(sr);
  const errs = [];
  const got = {};
  const values = paramValues(def, params);
  const core = new K(
    {
      source: def.kernel,
      kind: def.kind,
      params: kernelSpecs(def),
      values,
      poly: def.poly,
      seed: 7,
      data: dataFor(def.data),
      transport: { bpm: 120, playing: true, beat: 0, time: 0 },
      ...(def.key === true ? { key: true, keyOn: true } : {}),
    },
    (m) => {
      if (m.type === 'error') errs.push(m.message);
      if (m.type === 'stats') got.stats = m;
    },
  );
  if (errs.length || !core.cur) throw new Error(`${def.id}: ${errs.join('; ') || 'no kernel'}`);
  core.msg({ type: 'params', values, jump: true });
  return { core, errs, got, values };
}

// what an instrument plays: a kit, every note of its map (its default), or its main pieces with a choke; anything
// else, notes over four octaves with a bend, softly and hard, let go inside the render (long, for the sweep: more of them)
function notesOf(def, long, held) {
  // (sixteen, or as many as it has: a kit's pieces at once, or a wide chord)
  if (held) return Array.from({ length: Math.min(16, def.poly || 16) }, (_, i) => ({ p: 36 + 3 * i, v: 0.8, t: 0.004 * i, d: 0.4 }));
  if (def.cat === 'drums') {
    if (long) return Array.from({ length: 56 }, (_, i) => ({ p: 28 + i, v: 0.35 + 0.65 * (((i * 7) % 11) / 10), t: i * 0.03, d: 0.1 }));
    return [36, 38, 46, 42, 45, 49, 39, 51].map((p, i) => ({ p, v: [1, 0.8, 0.9, 0.4][i % 4], t: i * 0.055, d: 0.1 }));
  }
  const some = [
    { p: 60, v: 0.8, t: 0, d: 0.3 },
    { p: 45, v: 1, t: 0.02, d: 0.35, x: { bend: [0, 0, 0.2, 1] } },
    { p: 67, v: 0.35, t: 0.15, d: 0.2 },
    { p: 79, v: 0.7, t: 0.3, d: 0.1 },
  ];
  return long ? [...some, ...[38, 52, 64, 72, 84].map((p, i) => ({ p, v: 0.3 + 0.15 * i, t: 0.6 + i * 0.1, d: 0.35, x: { mod: 0.5 } }))] : some;
}
let INPUT = null;
const inputs = () => (INPUT ||= { strum: diStrum(2, SR), drums: drumLoop(2, SR, 120).channels });

// every continuous knob at `u` (0..1) of the way through the render: up its range and back, each from a place of its own.
// (What only sets the level or the mix stays put, so nothing hides the rest.)
function swept(def, values, u) {
  const out = { ...values };
  def.params.forEach((p, i) => {
    if (p.opts || p.min === p.max || p.role === 'level' || p.role === 'mix') return;
    const x = 1 - Math.abs(1 - ((2 * (u + 0.37 * i)) % 2)); // 0..1..0
    out[p.key] = p.curve === 'log' && p.min > 0 ? p.min * (p.max / p.min) ** x : p.min + (p.max - p.min) * x;
  });
  return out;
}

export function latencyOf(def) {
  const { core } = make(def, {});
  return { says: Math.round((+def.latency || 0) * SR * 100) / 100, is: +core.cur.latency || 0 };
}

export function renderCase(def, params, { long = false, sr = SR, sweep = false, held = false } = {}) {
  const { core, errs, values } = make(def, params, sr);
  const n = Math.round((long ? (def.cat === 'drums' ? 2 : 1.6) : 0.55) * sr / Q);
  const inst = def.kind === 'instrument';
  if (inst)
    for (const e of notesOf(def, long, held)) {
      core.msg({ type: 'on', p: e.p, v: e.v, time: e.t, x: e.x });
      core.msg({ type: 'off', p: e.p, time: e.t + e.d });
    }
  const { strum, drums } = inputs();
  const L = new Float32Array(n * Q),
    R = new Float32Array(n * Q),
    iL = new Float32Array(Q),
    iR = new Float32Array(Q),
    quiet = Math.round(n * 0.7) * Q; // (then silence: an effect's tail)
  for (let f = 0; f < n * Q; f += Q) {
    if (sweep && f % (8 * Q) === 0) core.msg({ type: 'params', values: swept(def, values, f / (n * Q)) });
    const oL = L.subarray(f, f + Q),
      oR = R.subarray(f, f + Q);
    if (inst) core.block(null, null, oL, oR, f);
    else {
      for (let i = 0; i < Q; i++) {
        const k = f + i,
          on = k < quiet ? 1 : 0;
        iL[i] = on * (strum[k] + 0.5 * drums[0][k]);
        iR[i] = on * (strum[k] + 0.5 * drums[1][k]);
      }
      if (def.key === true) core.block(iL, iR, oL, oR, f, drums[0].subarray(f, f + Q), drums[1].subarray(f, f + Q));
      else core.block(iL, iR, oL, oR, f);
    }
  }
  return { ...sum([L, R]), errs, secs: (n * Q) / sr };
}

// a hash, and what another engine (whose Math.exp rounds differently in the last bit) can be held to instead
export function sum(channels) {
  const h = createHash('sha256');
  let e = 0,
    peak = 0,
    bad = 0;
  for (const x of channels) {
    h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength));
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      if (!Number.isFinite(v)) bad++;
      e += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
  }
  const dB = (x) => Math.round(1000 * Math.max(-150, Math.log10(x + 1e-30))) / 100;
  return { sha: h.digest('hex').slice(0, 16), rms: dB(e / (2 * channels[0].length)), peak: dB(peak * peak), bad };
}

export function rings(def) {
  const { core, got } = make(def, {});
  for (const e of notesOf(def, false)) {
    core.msg({ type: 'on', p: e.p, v: e.v, time: e.t });
    core.msg({ type: 'off', p: e.p, time: e.t + e.d });
  }
  const L = new Float32Array(Q),
    R = new Float32Array(Q);
  const limit = Math.max(2, (+def.tail || 0) + 2) + 0.5;
  for (let f = 0; f < limit * SR; f += Q) {
    core.block(null, null, L, R, f);
    if (f % (64 * Q) || f < 0.6 * SR) continue;
    core.msg({ type: 'stats' });
    if (!got.stats.voices) return f / SR;
  }
  return Infinity;
}

// ------------------------------------------------------------------------------------------------ the golden scenes
// The scenes about the engine itself (lanes, keys, the master, a tempo map, overlapping takes) are played whole, against
// golden.json's own hashes. A device's scene is played for its first two beats, and only those the browser plays too (the
// pins above cover the devices), and a song for the four beats where the most of it plays: every track's chain, sends
// and the master, in a busy bar.
export const WHOLE = new Set(['automation', 'sidechain', 'master-clean', 'flip:tempo-map', 'takes:overlap']);
export function quickOpts(s) {
  if (WHOLE.has(s.name)) return null;
  if (/^(inst|fx):/.test(s.name)) return { from: 0, to: 2, tail: 0.25 };
  let best = { n: -1, from: 0 };
  for (let from = 0; from + 4 <= s.opts.to; from += 4) {
    let n = 0;
    for (const t of s.project.tracks) {
      const heard = (c) => !c.mute && (c.notes || [{ t: 0 }]).some((e) => c.start + e.t >= from && c.start + e.t < from + 4 && e.t < c.length);
      if (!t.mute && t.clips.some(heard)) n++;
    }
    if (n > best.n) best = { n, from };
  }
  return { from: best.from, to: best.from + 4, tail: 0.25 };
}

export const pinOf = (r) => `${r.sha} ${r.rms} ${r.peak}`;
export const read = (pin) => {
  const [sha, rms, peak] = pin.split(' ');
  return { sha, rms: +rms, peak: +peak };
};
export const near = (pin, got) => {
  const p = read(pin);
  return Math.abs(p.rms - got.rms) <= 0.05 && Math.abs(p.peak - got.peak) <= 0.05;
};
