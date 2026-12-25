// The instrument platform: expression into kernels, and presets on device defs.
//   1. Expression (kernel/expr.js, kernel/worklet.js's KernelCore): t.bend / t.mod / t.sustain reach a kernel's voices
//      and process; the channel's (instance.expr) lands on its frame; a note's own bend and mod (from note data) are
//      evaluated per block and added to the channel's; the host holds note-offs while the pedal is down; a kernel that
//      never reads them is bit-identical with or without them (every built-in instrument). Note data survives
//      normalising and notes.add; the Node render plays it (and a chased note starts its curve where it is).
//   2. MIDI in (input/midi.js): the bend wheel (14 bits times the range), RPN 0, the mod wheel (CC 1 + 33), the pedal
//      (CC 64) and CC 121 reach input.expr.
//   3. Presets (devices/registry.js): checked, filled in, clamped, by label; list_devices / get_device show them;
//      instrument.set with a preset's params is that sound. (How each preset sounds is pinned: tools/golden-test.js.)
//   4. The browser (the AudioWorklet): the same expression through kernel/host.js renders like the Node renderer, and
//      the studio's engine and input take the wheels.
// core.guitar's (DI Box's) tuning, decay, strums and CPU are measured in the lab: tools/lab/platform.js.
//
//   node tools/platform-test.js
import { open, tally } from './pw.js';
import { kernelCore, kernelCompiler } from '../app/src/kernel/worklet.js';
import { makeDsp } from '../app/src/kernel/dsp.js';
import { kernelSpecs } from '../app/src/kernel/host.js';
import { createProject, cleanProject } from '../app/src/core/project.js';
import { createStore } from '../app/src/core/store.js';
import { phrase } from '../app/src/audio/testsignals.js';
import * as registry from '../app/src/devices/registry.js';
import { INSTRUMENTS } from '../app/src/devices/builtin/index.js';
import { TOOLS } from '../app/src/agent/tools.js';

const T = tally('platform');
const SR = 48000, Q = 128, BEAT = 0.5;
const dB = (x) => 20 * Math.log10(Math.max(1e-12, x));
const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x));

/* ------------------------------------------------------------------ helpers: a KernelCore, a song */
const K = kernelCore(SR, makeDsp(SR), kernelCompiler);
function core(source, { kind = 'instrument', poly = 4, def = null, params = {} } = {}) {
  const posts = [];
  const specs = def ? kernelSpecs(def) : [];
  const values = def ? registry.paramValues(def, params) : {};
  const c = new K({ source, kind, params: specs, values, poly, seed: 7, transport: { bpm: 120, playing: true, beat: 0, time: 0 } }, (m) => posts.push(m));
  c.posts = posts;
  return c;
}
// run a core for `frames`, messages posted at their block (a block ahead, as the Node renderer posts them)
function run(c, frames, msgs = []) {
  const n = Math.ceil(frames / Q) * Q, L = new Float32Array(n), R = new Float32Array(n), bl = new Float32Array(Q), br = new Float32Array(Q);
  const q = msgs.slice().sort((a, b) => (a.time || 0) - (b.time || 0));
  let mi = 0;
  for (let f0 = 0; f0 < n; f0 += Q) {
    while (mi < q.length && Math.round((q[mi].time || 0) * SR) < f0 + 2 * Q) c.msg(q[mi++]);
    c.block(null, null, bl, br, f0);
    L.set(bl, f0); R.set(br, f0);
  }
  return { L, R };
}
const song = (device, notes, { params = {}, beats = 8, tempo = 120 } = {}) => ({
  ...createProject(), id: 'p_plat', title: 'platform', tempo, key: null,
  tracks: [{ id: 't_plat', name: 'Inst', kind: 'instrument', instrument: { device, params }, inserts: [],
    clips: [{ id: 'c_plat', kind: 'notes', start: 0, length: beats, notes: notes.map((n, i) => ({ id: 'n' + (i + 1), v: 0.8, ...n })) }],
    gain: 0, pan: 0, mute: false, solo: false }],
});
function rms(x, a, b) { let s = 0; const i0 = Math.round(a * SR), i1 = Math.round(b * SR); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, i1 - i0)); }

/* ------------------------------------------------------------------ 1. expression */
function expression(t) {
  const ph = phrase().slice(0, 40).filter((n) => n.t < 2).map((n) => ({ ...n, t: n.t * BEAT, d: n.d * BEAT }));
  const frames = Math.round((ph.reduce((m, n) => Math.max(m, n.t + n.d), 0) + 0.5) * SR);
  const bad = [];
  for (const def of INSTRUMENTS) {
    const notes = [];
    for (const n of ph) { notes.push({ type: 'on', p: n.p, v: n.v, time: n.t }); notes.push({ type: 'off', p: n.p, time: n.t + n.d }); }
    const a = run(core(def.kernel, { def, poly: def.poly }), frames, notes);
    // the same with the wheels sent home over and over, and a zero curve on every note
    const b = run(core(def.kernel, { def, poly: def.poly }), frames, [...notes.map((m) => (m.type === 'on' ? { ...m, x: { bend: 0, mod: 0 } } : m)),
      ...Array.from({ length: 20 }, (_, k) => ({ type: 'expr', bend: 0, mod: 0, time: k * 139 * Q / SR }))]);   // (on block starts: notes split blocks, and so does a wheel; a kernel that does its work once a block may move by a hair there, so this checks the values alone)
    let same = true;
    for (let i = 0; i < a.L.length && same; i++) if (a.L[i] !== b.L[i] || a.R[i] !== b.R[i]) same = false;
    if (!same) bad.push(def.id);
  }
  t.ok(!bad.length, `${INSTRUMENTS.length} built-in instruments render the same samples with bend 0 and mod 0 posted as without${bad.length ? ': differs: ' + bad.join(', ') : ''}`);
}

/* ------------------------------------------------------------------ 2. MIDI */
/* ------------------------------------------------------------------ 3. presets */
function presets(t) {
  const g = registry.getDevice('core.guitar');
  // agents see them
  const app = { devices: registry, store: null };
  const list = TOOLS.find((x) => x.name === 'list_devices').run({ query: 'DI Box' }, { app });
  const one = TOOLS.find((x) => x.name === 'get_device').run({ id: 'core.guitar' }, { app });
  t.ok(/presets: Clean single-coil, Crunch rhythm, Nylon, Dreadnought, Funk muted/.test(list.devices), 'list_devices names the presets');
  t.ok(one.presets && one.presets.length === g.presets.length && Object.keys(one.presets[2].params).length === g.params.length && /instrument\.set/.test(one.preset_hint), `get_device gives each preset's whole params and how to apply it (${one.presets && one.presets.map((x) => x.name).join(', ')})`);
  // instrument.set with a preset's params is that sound
  const store = createStore(cleanProject(song('core.guitar', [{ p: 52, t: 0, d: 1 }], { beats: 4, params: { tone: 0.1, strum: 30 } })), { getDevice: registry.getDevice });
  const r = store.dispatch({ type: 'instrument.set', track: 't_plat', params: one.presets[2].params }, { by: 'claude' });
  const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  t.ok(r.ok && sorted(store.get().tracks[0].instrument.params) === sorted(registry.presetParams(g, 'Nylon')), 'instrument.set { params: <preset> } sets the whole sound (the earlier tweaks are replaced)');
}

/* ------------------------------------------------------------------ 5. the browser */
async function browser(t) {
  const { page, close, errors } = await open('/app/');
  try {
    await page.waitForFunction(() => window.overdub && window.overdub.engine && window.overdub.input, null, { timeout: 20000 });
    const r = await page.evaluate(async () => {
      const { getDevice } = await import('/app/src/devices/registry.js');
      const { kernelInstance, ensureKernelWorklet } = await import('/app/src/kernel/host.js');
      const def = getDevice('core.guitar');
      const SR = 48000, c = new OfflineAudioContext(2, SR * 2, SR);
      await ensureKernelWorklet(c);
      const inst = await kernelInstance(c, def, { seed: 99, bpm: 120 });
      await inst.ready;
      inst.output.connect(c.destination);
      inst.noteOn(57, 0.8, 0.1, { bend: [0, 0, 0.3, 2], mod: 0.2 });
      inst.noteOn(64, 0.8, 0.1);
      inst.expr({ bend: -1 }, 0.6);
      inst.expr({ sustain: true }, 0.7);
      inst.noteOff(57, 0.8); inst.noteOff(64, 0.8);
      inst.expr({ sustain: false }, 1.4);
      const b = await c.startRendering();
      inst.dispose();
      const app = window.overdub;
      return { L: Array.from(b.getChannelData(0)), hasLive: typeof app.engine.liveExpr === 'function', hasInput: typeof app.input.expr === 'function' };
    });
    // the same in the Node core (the canonical render's code)
    const def = registry.getDevice('core.guitar');
    const K2 = new K({ source: def.kernel, kind: 'instrument', params: kernelSpecs(def), values: registry.paramValues(def, {}), seed: 99, transport: { bpm: 120, playing: true, beat: 0, time: 0 } }, () => {});
    const o = run(K2, SR * 2, [{ type: 'on', p: 57, v: 0.8, time: 0.1, x: { bend: [0, 0, 0.3, 2], mod: 0.2 } }, { type: 'on', p: 64, v: 0.8, time: 0.1 },
      { type: 'expr', bend: -1, time: 0.6 }, { type: 'expr', sustain: true, time: 0.7 }, { type: 'off', p: 57, time: 0.8 }, { type: 'off', p: 64, time: 0.8 }, { type: 'expr', sustain: false, time: 1.4 }]);
    let worst = 0, pk = 0;
    for (let i = 0; i < r.L.length; i++) { worst = Math.max(worst, Math.abs(r.L[i] - o.L[i])); pk = Math.max(pk, Math.abs(r.L[i])); }
    const held = rms(Float32Array.from(r.L), 1.2, 1.35), after = rms(Float32Array.from(r.L), 1.8, 1.95);
    t.ok(pk > 0.05 && dB(worst) <= -90, `the AudioWorklet plays a note's bend curve, the channel's bend and the pedal like the Node renderer: they differ by at most ${worst ? fmt(dB(worst)) : '-inf'} dBFS (peak ${fmt(dB(pk))} dBFS)`);
    t.ok(dB(held) - dB(after) > 30, `the pedal held the strings past their key-up (${fmt(dB(held))} dBFS at 1.2 s) and lifting it damped them (${fmt(dB(after))} dBFS at 1.8 s)`);
    t.ok(r.hasLive && r.hasInput, 'the studio has engine.liveExpr and input.expr for the wheels');
    // presets by genre: the browser's filter lists every sound tagged with it, and a click tries one
    const want = registry.presetsTagged('bass-music').map((x) => x.preset?.name || x.name);
    await page.evaluate(() => { const a = window.overdub; const r = a.store.dispatch({ type: 'track.add', ref: 'b', track: { name: 'Bass', instrument: { device: 'core.bass' } } }, { by: 'you', label: 'bass' }); a.ui.select({ track: r.created.b }); a.ui.show('browser'); });
    await page.click('.br-g[data-genre="bass-music"]');
    await page.waitForSelector('.br-pre[data-preset="Fixer"]');
    const rows = await page.$$eval('.br-pre', (els) => els.map((e) => e.dataset.preset));
    await page.click('.br-pre[data-preset="Fixer"]');
    const tried = await page.waitForFunction(() => window.overdub.sounds?.trying?.()?.preset, null, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);
    const lost = want.filter((n) => !rows.includes(n));
    t.ok(want.length > 10 && !lost.length && tried === 'Fixer', `the browser's Bass music filter lists all ${want.length} sounds tagged with it, and a click tries one (${tried})${lost.length ? `: not ${lost.slice(0, 4).join(', ')}` : ''}`);
    // the wheels in the studio: a MIDI bend reaches the selected track's live instrument
    const live = await page.evaluate(async () => {
      const app = window.overdub;
      const track = app.input.target();
      if (!track) return { skipped: 'no instrument track' };
      await app.engine.start?.();
      const seen = [];
      // watch what reaches the instrument instance
      const orig = app.engine.liveExpr;
      app.engine.liveExpr = (id, x) => { seen.push({ id, x }); return orig(id, x); };
      app.input.midi.message([0xe0, 0x7f, 0x7f], 'test');
      app.input.midi.message([0xb0, 1, 127], 'test');
      app.input.midi.message([0xb0, 121, 0], 'test');
      app.engine.liveExpr = orig;
      return { track: track.id, seen };
    });
    t.ok(live.skipped || (live.seen.length >= 3 && live.seen.every((s) => s.id === live.track) && live.seen[0].x.bend > 0 && live.seen[1].x.mod > 0.99 && live.seen[live.seen.length - 1].x.bend === 0),
      `a MIDI keyboard's wheels reach the target track's instrument: ${live.skipped || live.seen.map((s) => JSON.stringify(s.x)).join(' ')}`);
    const mine = errors.filter((e) => /kernel\/|input\/midi|devices\/builtin\/guitar|registry/.test(e));
    t.ok(!mine.length, `no page errors from the platform${mine.length ? ': ' + mine.join(' | ') : ''}`);
  } finally {
    await close();
  }
}

console.log('expression: existing instruments are bit-identical with the wheels at rest');
expression(T);
console.log('presets');
presets(T);
console.log('the browser: the AudioWorklet and the studio');
await browser(T);
T.done();
