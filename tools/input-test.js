// The inputs, in the studio: what you play, sing, tap and plug in gets in, once, and lets go.
//   Node      the pitch reader and the rolling tape inside their time budgets; the tuner on strings under hum and wobble
//   REAL clock  a guitar through a named interface: monitoring starts by itself and is heard at once
//   The rest on the fast clock (tools/fast-clock.js):
//   monitoring  which input starts it, a howl on a microphone turns it off inside 1.2 s, by hand off sticks, the remembered one after a reload, holds, the killswitch,
//             overlapping opens leave one stream, a stale id, a first visit without labels, no audio track, the tuner
//   playing   musical typing, the pedal across a change of track, two fingers on a phone: every note on is let go;
//             a phrase is kept without R, in one undo step, at the right bar; taps are the drums tapped; a hum snaps to
//             the song's key and Undo gives the notes back; a recorded take is the microphone's sound
// Pitch, hum, tap, latency, MIDI and capture arithmetic: test/unit/input.test.js, tuner.test.js, calibrate.test.js,
// livepath.test.js, tape.test.js. The first minute's keys and hum: tools/pick-sound-test.js. R and takes: record-test.js.
//   node tools/input-test.js
import { open, tally } from './pw.js';
import { fast } from './fast-clock.js';
import * as STR from './strings.js';
import * as TUN from '../app/src/input/tuner.js';
import { FEEDBACK_LINE, MIC_LINE } from '../app/src/input/audioin.js';
import { createPitchTracker, segment } from '../app/src/input/pitch.js';
import { median } from '../app/src/input/latency.js';
import { render as renderVoice, makePhrase } from './hum-bench.js';
import { SR, workletScope } from '../test/unit/_tape-kit.js';

const T = tally('input');

/* ------------------------------------------------------------------ Node: wall clock (test/unit has no place for it) */
{
  // hum live: 128-sample blocks, decoded every 240 ms, under 2 ms of work per 10 ms frame
  const au = renderVoice(makePhrase(4, { seed: 5 }));
  const tr = createPitchTracker({ sr: au.sr });
  const c0 = process.cpuUsage();   // (work, not wall: a busy machine doesn't make it more)
  for (let i = 0; i < au.x.length; i += 128) {
    tr.push(au.x.subarray(i, Math.min(au.x.length, i + 128)));
    tr.trace();
    if ((i / 128) % 90 === 0) { tr.decode(); segment(tr.frames); }
  }
  const c1 = process.cpuUsage(c0), usFrame = (c1.user + c1.system) / tr.n;
  T.ok(usFrame < 2000, `hum live: ${Math.round(usFrame)} µs of work per 10 ms frame, decodes included (${(usFrame / 100).toFixed(1)}% of real time)`);
}
{
  // the rolling tape: a quantum in well under its time (60 µs of its 2.67 ms), a minute of audio rolled at a time
  const sc = workletScope(SR);
  const proc = sc.make(SR * 60);
  proc.port.postMessage = () => {};
  let seed = 3;
  const blocks = Array.from({ length: 375 }, () => {
    const q = new Float32Array(128);
    for (let i = 0; i < 128; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; q[i] = (seed / 4294967296 * 2 - 1) * 0.3; }
    return [[q]];
  });
  const roll = (n) => { for (let k = 0; k < n; k++) { proc.process(blocks[k % 375]); sc.scope.currentFrame += 128; } };
  roll(20000); // (warm: compiled)
  let best = Infinity;
  for (let tries = 0; tries < 3; tries++) {
    const t0 = process.hrtime.bigint();
    roll(22500);
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / 22500 / 1000);
  }
  T.ok(best < 60, `the tape takes a quantum in well under its time (${best.toFixed(2)} µs of its ${((128 / SR) * 1e6).toFixed(0)}; limit 60)`);
}
/* the tuner: a bass's low E, a guitar's and its high E, 13 cents flat, the pick's attack sharp, the pitch wandering a
   cent, a single coil's hum and a floor under it, through a bridge pickup, read every 40 ms as ui/gauges/tuner.js does */
{
  const sr = 48000, W = TUN.windowFor(sr), at = 0.5, named = [], settle = [], errs = [];
  let wrong = 0, flick = 0;
  for (const [m, tuning] of [[28, { strings: [28, 33, 38, 43] }], [40, 'standard'], [64, 'standard']]) {
    const r = STR.rng(m), v = Array.from({ length: 200 }, () => r() * 2 - 1);
    const s = STR.string(m, { sr, dur: 3, cents: -13, at, peak: -14, pickup: 0.1, glide: 10, hum: -60, noise: -70, bend: (t) => v[Math.min(199, Math.max(0, Math.floor(t * 25)))] });
    const tu = TUN.createSteadyTuner({ tuning }), win = new Float32Array(W), reads = [];
    for (let t = 0; t < at + 3.5; t += 0.04) { const e = Math.round(t * sr); for (let i = 0; i < W; i++) { const j = e - W + i; win[i] = j >= 0 && j < s.buf.length ? s.buf[j] : 0; } reads.push({ t, r: { ...tu.push(win, sr, t) } }); }
    const off = (x) => Math.abs((x.r.midi - m) * 100 - (1200 * Math.log2(s.truth(x.t - W / sr / 2) / 440) + 6900 - m * 100));
    const live = reads.filter((x) => x.t > at && x.r.live), set = live.filter((x) => x.r.settled);
    named.push((live.find((x) => x.r.p === m)?.t ?? Infinity) - at); settle.push((set.find((x) => off(x) <= 3)?.t ?? Infinity) - at);
    errs.push(...set.map(off));
    wrong += reads.filter((x) => x.r.p && x.r.p !== m).length;
    if (new Set(set.filter((x) => x.t > at + 1).map((x) => x.r.shown)).size > 2) flick++;
  }
  T.ok(!wrong && Math.max(...named) <= 0.2 && Math.max(...settle) <= 0.35 && median(errs) <= 0.6 && Math.max(...errs) <= 3.5 && !flick,
    `the tuner on E1, E2 and E4, wobbling under hum: named within ${Math.round(Math.max(...named) * 1000)} ms, within 3 cents in ${Math.round(Math.max(...settle) * 1000)}, then off by ${median(errs).toFixed(1)} cents (${Math.max(...errs).toFixed(1)} at worst), the shown cents still, never another note (${wrong})`);
}

// A plucked string, made of its harmonics (so its pitch is exact): a pluck's comb on them, the high ones dying first.
function pluck(buf, sr, midi, t0, dur, { cents = 0, amp = 0.25, rng }) {
  const f = 440 * 2 ** ((midi - 69 + cents / 100) / 12), a = Math.round(t0 * sr), b = Math.min(buf.length, a + Math.round(dur * sr));
  const t60 = 3.2 * 2 ** (-(midi - 40) / 36), att = 0.002 * sr, rel = 0.02 * sr;
  for (let k = 1; k <= 16 && k * f < 7000; k++) {
    const ak = (amp * (k === 1 ? 1 : 0.85 / k) * Math.abs(Math.sin(Math.PI * k * 0.17))) / Math.sin(Math.PI * 0.17);
    const tau = t60 / 6.9 / (1 + 0.35 * (k - 1)), ph = rng() * 2 * Math.PI, w = (2 * Math.PI * k * f) / sr;
    for (let i = a; i < b; i++) { const n = i - a; buf[i] += ak * Math.min(1, n / att) * Math.exp(-n / sr / tau) * (i > b - rel ? (b - i) / rel : 1) * Math.sin(w * n + ph); }
  }
}
// the G string, 15 cents flat, then A7, D7 and E7 stabs strummed and an A5 let ring
function guitarTake(sr) {
  let s = 99;
  const rng = () => (s = (s * 16807) % 2147483647) / 2147483647, buf = new Float32Array(Math.round(5 * sr));
  pluck(buf, sr, 55, 0.2, 1.1, { cents: -15, rng });
  let t = 1.3;
  for (const [ms, d] of [[[45, 52, 55, 61, 64], 0.55], [[50, 57, 60, 66], 0.55], [[40, 47, 50, 56, 59, 64], 0.55], [[45, 52, 57], 1.2]]) { ms.forEach((m, i) => pluck(buf, sr, m, t + i * 0.012, d, { amp: 0.16, rng })); t += d + 0.15; }
  return buf.map((x) => x + (rng() - 0.5) * 0.001);
}
const sr = 48000, GUITAR = Array.from(guitarTake(sr)), HOWL = new Float32Array(sr * 3);
// (a howl: -60 dBFS, ringing up at 40 dB a second)
{ let ph = 0; for (let i = 0; i < HOWL.length; i++) { ph += (2 * Math.PI * 1830) / sr; HOWL[i] = 10 ** (Math.min(-3, -60 + (40 * i) / sr) / 20) * Math.SQRT2 * Math.sin(ph); } }

/* ------------------------------------------------------------------ inputs with names: each getUserMedia a page-made stream */
const NAMED = `(() => {
    const md = navigator.mediaDevices;
    window.__devs = window.__devs || { 'scarlett-1': 'Scarlett 2i2 USB', 'mbp-mic': 'MacBook Pro Microphone', default: 'Default - Scarlett 2i2 USB' };
    window.__gum = [];
    // (__blind: no grant yet, so one input with no id and no label, until the first getUserMedia)
    md.enumerateDevices = async () => (window.__blind ? [{ deviceId: '', label: '', kind: 'audioinput', groupId: '' }] : Object.entries(window.__devs).map(([deviceId, label]) => ({ deviceId, label, kind: 'audioinput', groupId: 'g' })));
    md.getUserMedia = async (c) => {
      window.__gum.push(c && c.audio);
      window.__blind = false;
      const app = window.overdub; await app.engine.start();
      const ctx = app.engine.ctx, want = c && c.audio && c.audio.deviceId, id = (want && (want.exact || want)) || 'default';
      if (!(id in window.__devs)) { const e = new Error('gone'); e.name = 'OverconstrainedError'; throw e; }
      if (!window.__bus || window.__bus.context !== ctx) window.__bus = ctx.createGain();
      const dest = ctx.createMediaStreamDestination();
      window.__bus.connect(dest);
      const tr = dest.stream.getAudioTracks()[0], settings = tr.getSettings.bind(tr);
      Object.defineProperty(tr, 'label', { value: window.__devs[id], configurable: true });
      tr.getSettings = () => ({ ...settings(), deviceId: id, channelCount: id === 'mbp-mic' ? 1 : 2 });
      return dest.stream;
    };
    window.__play = (x, sr) => { const ctx = window.overdub.engine.ctx, b = ctx.createBuffer(1, x.length, sr); b.copyToChannel(Float32Array.from(x), 0); const n = ctx.createBufferSource(); n.buffer = b; n.connect(window.__bus); n.start(); return n; };
  })();`;
const s = await open('/app/', { query: 'new' });
const { page } = s, E = (fn, a) => page.evaluate(fn, a), errs = [];
const boot = () => page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
const forget = () => E(() => localStorage.removeItem('overdub:input'));
const withTrack = async () => { await boot(); await E(async () => {
  const { store, engine } = window.overdub;
  window.__w = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__kept = () => JSON.parse(localStorage.getItem('overdub:input') || '{}').deviceId;
  window.__snap = () => { const a = window.overdub.input.audio, x = a.state; return { kind: x.inputKind, on: x.monitoring, by: x.monitorBy, off: x.monitorOff, line: x.monitorLine, real: x.realId, through: a.monitorTrack()?.name || null }; };
  await engine.start(); await engine.settled();
  if (!store.get().tracks.some((t) => t.kind === 'audio')) store.dispatch({ type: 'track.add', ref: 'g', track: { name: 'Guitar', kind: 'audio', arm: true } }, { by: 'you' });
  await engine.settled();
}); };

/* ---- on the real clock: heard at once */
async function live() {
  const r = await E(async ({ guitar, sr }) => {
    const { input, engine } = window.overdub, a = input.audio, w = window.__w;
    const id = window.overdub.store.get().tracks.find((t) => t.kind === 'audio').id;
    await a.open({ device: 'scarlett-1' }); await w(300);
    const out = { on: a.state.monitoring, before: engine.meters.tracks[id]?.peak ?? -120 };
    const t0 = performance.now(); window.__play(guitar.slice(sr * 0.2), sr);
    while ((engine.meters.tracks[id]?.peak ?? -120) < -40 && performance.now() - t0 < 2000) await w(5);
    out.heard = Math.round(performance.now() - t0);
    a.close();
    return out;
  }, { guitar: GUITAR, sr });
  T.ok(r.on && r.before < -60 && r.heard < 300, `real clock: a guitar through the Scarlett is monitored by itself and heard on its track ${r.heard} ms after it is played`);
}

/* ---- what starts monitoring, what stops it */
async function monitoring() {
  await forget(); await page.reload({ waitUntil: 'load' }); await withTrack();
  const r = await E(async ({ guitar, howl, sr }) => {
    const o = window.overdub, a = o.input.audio, w = window.__w, snap = window.__snap, out = {}, md = navigator.mediaDevices, toast = o.ui.toast;
    let toasts = 0; o.ui.toast = (...x) => { toasts++; return toast(...x); };
    // the capture's module failing to load once, as the input opens
    const c = o.engine.ctx, add = c.audioWorklet.addModule.bind(c.audioWorklet);
    let blips = 0;
    c.audioWorklet.addModule = (u, x) => (/cap-worklet/.test(String(u)) && blips++ < 2 ? Promise.reject(new Error('a blip')) : add(u, x));
    await a.open({ device: 'default', capture: true }); await w(80);
    out.def = { ...snap(), kept: window.__kept(), cap: a.state.firstFrame != null };
    const un = a.listen(() => {}); await w(300); out.def.later = a.state.firstFrame != null; un(); c.audioWorklet.addModule = add; a.close();
    await a.open({ device: 'scarlett-1' }); await w(30); out.early = a._monitorGain; await w(270); out.late = a._monitorGain; out.picked = snap();
    toasts = 0; window.__play(guitar, sr); await w(3000); const rang = window.__play(howl, sr); await w(1500); out.calm = [a.state.monitoring, toasts]; rang.stop();
    a.hush(); await o.engine.silence(); await w(120); out.kill = snap();
    a.close(); out.closed = a.state.monitoring; await a.open({ device: 'scarlett-1' }); await w(80); out.reopen = snap();
    a.hold('tuner'); await w(40); out.held = snap(); a.release('tuner'); await w(40); out.released = snap();
    await a.open({ device: 'mbp-mic' }); await w(80); out.mic = snap(); a.monitor(true); await w(40); a.hush(); await w(40); out.micKill = snap(); a.close();
    // the howl again, on the microphone, monitored by hand
    await a.open({ device: 'mbp-mic' }); a.monitor(true); await w(300); toasts = 0;
    const t1 = performance.now(); window.__play(howl, sr);
    while (a.state.monitoring && performance.now() - t1 < 3500) await w(10);
    out.howl = { ms: Math.round(performance.now() - t1) }; await w(100); Object.assign(out.howl, snap(), { toasts }); a.close();
    // two opens overlapping, then two openBests and an ensureOpen
    const gum = md.getUserMedia, en = md.enumerateDevices, got = [], running = () => got.filter((x) => x.getAudioTracks()[0].readyState === 'live').length;
    md.getUserMedia = async (x) => { const st = await gum.call(md, x); got.push(st); return st; };
    md.enumerateDevices = async () => { await w(30); return en.call(md); };
    await Promise.all([a.open({ device: 'scarlett-1', channel: '1' }), a.open({ device: 'scarlett-1', channel: '2' })]); await w(80);
    out.two = [running(), a.state.channel, a.monitorTrack()?.name]; a.close(); got.length = 0;
    await Promise.all([a.openBest({ role: 'instrument' }), a.openBest({ role: 'instrument' }), a.ensureOpen()]); await w(80);
    out.best = [running(), got.length]; a.close(); out.none = running();
    md.getUserMedia = gum; md.enumerateDevices = en;
    window.__gum = []; await a.open({ device: 'gone-1234' }); await w(40);
    out.stale = { real: a.state.realId, asks: window.__gum.map((x) => x?.deviceId?.exact || 'loose:' + (x?.deviceId || '')), dry: window.__gum.every((x) => x && x.echoCancellation === false && x.noiseSuppression === false && x.autoGainControl === false) };
    a.monitor(false); a.close(); await a.open({ device: 'scarlett-1' }); await w(80); out.byHand = snap(); a.monitor(true); a.close(); a.monitor(true);
    return out;
  }, { guitar: GUITAR, howl: Array.from(HOWL), sr });
  const thru = (x) => x.on && x.through === 'Guitar';
  T.ok(thru(r.def) && r.def.kind === 'interface' && r.def.real === 'scarlett-1' && r.def.kept === 'scarlett-1' && thru(r.picked) && r.early > 0.02 && r.early < 0.9 && r.late > 0.98,
    `an interface monitors by itself, picked or as the browser’s default (kept as ${r.def.kept}, not “default”), ramped in (${r.early?.toFixed(2)} at 30 ms, ${r.late?.toFixed(2)} at 300)`);
  T.ok(!r.def.cap && r.def.later, 'the capture’s module failing to load doesn’t keep the guitar from its rig, and it loads when next asked for');
  T.ok(r.calm[0] && !r.calm[1], 'through an interface neither a guitar nor a howl trips the feedback guard');
  T.ok(!r.howl.on && r.howl.off === 'feedback' && r.howl.line === FEEDBACK_LINE && r.howl.toasts === 1 && r.howl.ms < 1200, `on a microphone monitored by hand the same howl turns monitoring off in ${r.howl.ms} ms, with one toast`);
  T.ok(thru(r.kill) && r.closed && thru(r.reopen) && r.held.on && r.held.through === null && thru(r.released), 'the killswitch leaves an interface monitoring, closing decides nothing, and a hold mutes and gives back');
  T.ok(!r.mic.on && r.mic.off === 'mic' && r.mic.line === MIC_LINE && !r.micKill.on && r.micKill.by === 'hand' && !r.byHand.on, 'a microphone never starts it, and says why; the killswitch turns one off; off by hand stays off on the Scarlett too');
  T.ok(r.two.join() === '1,2,Guitar' && r.best.join() === '1,1' && r.none === 0, `opens that overlap leave one stream, the last asked for (${r.two}); two openBests ask once (${r.best}); closed, none runs`);
  T.ok(r.stale.real === 'scarlett-1' && r.stale.dry && r.stale.asks[0] === 'gone-1234' && r.stale.asks.at(-1) === 'scarlett-1' && !r.stale.asks.some((x) => /^loose/.test(x)), `a remembered id that’s gone is found again by its label (${r.stale.asks.join(', ')}), the browser’s voice processing off on every ask`);
  await page.reload({ waitUntil: 'load' }); await withTrack();
  const rem = await E(async () => { const a = window.overdub.input.audio; await a.open(); await window.__w(300); const x = window.__snap(); a.close(); return x; });
  await forget();
  await page.addInitScript(() => { window.__blind = true; window.__devs = { 'scarlett-1': 'Scarlett 2i2 USB', 'mbp-mic': 'MacBook Pro Microphone', default: 'Default - MacBook Pro Microphone' }; });
  await page.reload({ waitUntil: 'load' }); await withTrack();
  const b = await E(async () => { const a = window.overdub.input.audio, first = await a.choose({ role: 'instrument' }); await a.openBest({ role: 'instrument' }); await window.__w(80); const x = { why: first.why, ...window.__snap(), kept: window.__kept() }; a.close(); return x; });
  T.ok(rem.real === 'scarlett-1' && thru(rem) && b.why === 'blind' && b.real === 'scarlett-1' && thru(b) && b.kept === 'scarlett-1', `after a reload the remembered Scarlett monitors; a first visit, blind until the grant, then picks the Scarlett over the built-in microphone (${b.real})`);
}

/* ---- no audio track to monitor through, and the tuner on the input */
async function noTrack() {
  const r = await E(async ({ guitar, sr }) => {
    const { store, engine, input, ui } = window.overdub, a = input.audio, w = window.__w, said = [], toast = ui.toast;
    ui.toast = (t, o) => { said.push(String(t)); return toast(t, o); };
    const n = () => said.filter((x) => /monitor/i.test(x)).length;
    store.dispatch({ type: 'track.remove', track: store.get().tracks.find((t) => t.kind === 'audio').id }, { by: 'you' });
    const k = store.dispatch({ type: 'track.add', ref: 'k', track: { name: 'Keys', instrument: { device: 'core.keys' } } }, { by: 'you' }).created.k;
    await a.open({ device: 'scarlett-1' }); a.monitor(true);
    for (let i = 0; i < 20; i++) { store.dispatch({ type: 'track.set', track: k, patch: { gain: -6 - i / 10 } }, { by: 'you' }); await w(15); }
    const out = { before: [n(), a.state.monitoring, a.state.monitorWaiting, a.monitorTrack()?.id ?? null] };
    const id = store.dispatch({ type: 'track.add', ref: 'g', track: { name: 'Live guitar', kind: 'audio', arm: true } }, { by: 'you' }).created.g;
    await w(400); window.__play(guitar, sr);
    let peak = -120; const reads = [];
    for (let i = 0; i < 115; i++) { await w(40); peak = Math.max(peak, engine.meters.tracks[id]?.peak ?? -120); const x = a.tune({ lo: 440 * 2 ** ((40 - 69) / 12), hi: 440 * 2 ** ((86 - 69) / 12) }); if (x) reads.push([x.p, x.cents, !!x.stable]); }
    out.after = [n(), a.state.monitorWaiting, a.monitorTrack()?.id === id, Math.round(peak)]; a.close();
    return { ...out, reads };
  }, { guitar: GUITAR, sr });
  T.ok(r.before.join() === '1,true,true,' && r.after[0] === 1 && !r.after[1] && r.after[2] && r.after[3] > -60, `with no audio track monitoring says so once over 20 changes and waits; a track added, it plays through it (${r.after[3]} dBFS)`);
  const g = r.reads.filter((x) => x[2] && x[0] === 55).map((x) => x[1]), gc = median(g), low = r.reads.filter((x) => x[0] < 40), loose = r.reads.filter((x) => x[1] != null && (!x[2] || Math.abs(x[1]) > 50));
  T.ok(g.length >= 5 && Math.abs(gc + 15) <= 3 && !low.length && !loose.length, `the tuner reads the flat G (${gc} cents, tuned −15) and nothing under the low E in the chords after it (${low.length}), cents only once settled`);
}

/* ---- playing: keys, the pedal, taps, a hum, a take */
async function playing() {
  await E(() => { const o = window.overdub; o.store.load({ format: 'overdub/0', id: 'p_in', title: 'In', tempo: 120, meter: [4, 4], key: { root: 'A', scale: 'minor' }, loop: { on: false, start: 0, end: 16 }, tracks: ['t_a', 't_b'].map((id) => ({ id, name: id, kind: 'instrument', instrument: { device: 'core.keys', params: {} }, inserts: [], gain: -6, pan: 0, mute: false, solo: false, clips: id === 't_a' ? [{ id: 'c_a', kind: 'notes', start: 0, length: 4, notes: [{ id: 'n1', p: 60, t: 0, d: 1, v: 0.8 }] }] : [] })), sections: [], devices: {}, assets: {}, master: { gain: -6, inserts: [] }, meta: {} }, { by: 'overdub' }); return o.engine.settled(); });
  const ped = await E(async () => {
    const { engine, input, ui } = window.overdub, w = window.__w, m = input.midi, v = async () => { const x = (await engine.voices()).t_a; return [x.held, x.voices]; };
    ui.select({ track: 't_a' }); await w(100);
    m.message([0xb0, 64, 127]); m.message([0x90, 60, 100]); await w(200); m.message([0x80, 60, 0]); await w(200);
    const down = (await v())[1];
    ui.select({ track: 't_b' }); await w(100); m.message([0xb0, 64, 0]); await w(1500);
    const lift = await v();
    ui.select({ track: 't_a' }); await w(100); m.message([0x90, 62, 100]); await w(150); m.message([0x80, 62, 0]); await w(1500);
    return { down, lift, after: await v() };
  });
  T.ok(ped.down >= 1 && ped.lift.join() === '0,0' && ped.after.join() === '0,0', `the pedal let up with another track selected still lets go of the note it held (${ped.down} sounding, then ${ped.lift}), and the next note ends when let go (${ped.after})`);
  // musical typing: heard on the target, kept without R, one undo step
  await E(() => { const o = window.overdub, e = o.engine, q = o.input.qwerty; o.input.capture.flush(); q.setScaleLock(false); q.setQuantize(false); window.__spy = []; const on = e.liveNoteOn.bind(e), off = e.liveNoteOff.bind(e); e.liveNoteOn = (t, p, v) => { window.__spy.push(`+${t}:${p}`); return on(t, p, v); }; e.liveNoteOff = (t, p) => { window.__spy.push(`-${t}:${p}`); return off(t, p); }; });
  await page.keyboard.press('Backquote');
  for (const k of ['KeyA', 'KeyD', 'KeyG', 'KeyH']) { await page.keyboard.down(k); await page.waitForTimeout(149.3); await page.keyboard.up(k); await page.waitForTimeout(106.6); }   // (14 and 10 of the clock's steps)
  await page.keyboard.press('Backquote');
  const q = await E(async () => {
    const { store, engine, input } = window.overdub, cap = input.capture; cap.flush();
    const ph = cap.latest(), idea = cap.list()[0], song = () => JSON.stringify({ ...store.get(), meta: 0 }), before = song(), h = store.history.length;
    const notes = idea.notes.map((n) => [n.p, n.t, n.d]);
    const r = cap.keep(ph.id, { newTrack: { device: 'core.keys' } }), c = store.track(r.track).clips.find((x) => x.id === r.clip);
    const out = { spy: window.__spy, src: ph.src, notes, kept: [c.by, c.start, c.notes.map((n) => n.p).join(' ')], steps: store.history.length - h };
    store.undo(); out.undone = song() === before;
    // where a kept take goes, the playhead left in bar 7: an empty or new track, bar 1 (or the loop's start); one with
    // clips, the playhead's bar
    engine.seek(26);
    const id = () => cap.add({ src: 'qwerty', kind: 'notes', tempo: 120, notes: [{ p: 60, t: 0, d: 1, v: 0.8 }] }).id, put = (o) => { const k = cap.keep(id(), o), at = store.track(k.track).clips.find((x) => x.id === k.clip).start; store.undo(); return at; };
    out.at = [put({ newTrack: { device: 'core.keys' } }), put({ track: 't_b' }), put({ track: 't_a' })];
    store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 16, end: 32 } } }, { by: 'you' }); out.at.push(put({ track: 't_b' })); store.undo();
    return out;
  });
  const near = (a, b) => Math.abs(a - b) < 0.05;
  T.ok(q.spy.join(' ') === [60, 64, 67, 69].flatMap((p) => [`+t_a:${p}`, `-t_a:${p}`]).join(' '), `musical typing plays each key once on the selected track and lets each go (${q.spy.join(' ')})`);
  T.ok(q.src === 'qwerty' && q.notes.map((n) => n[0]).join() === '60,64,67,69' && q.notes.every((n, i) => near(n[1] - q.notes[0][1], i * 0.512) && near(n[2], 0.299)), `the phrase is there without R, as played: every 0.51 beats, 0.30 long (${q.notes.map((n) => `${n[0]}@${n[1].toFixed(2)}:${n[2].toFixed(2)}`).join(' ')})`);
  T.ok(q.kept.join() === 'you,0,60 64 67 69' && q.steps === 1 && q.undone, 'kept, it is a clip of yours at bar 1 in one step, and ⌘Z gives back the very song there was');
  T.ok(q.at.join() === '0,0,24,16', `a kept take lands at bar 1 on a new or empty track, at the playhead’s bar on one with clips, at the loop’s start with the loop on (beats ${q.at.join(', ')})`);
  // T, then taps
  await E(() => { window.overdub.engine.stop(); window.overdub.ui.setOpen?.('bottom', true); window.overdub.ui.show('sketch'); });
  await page.waitForSelector('.sk');
  await page.keyboard.press('KeyT'); await page.waitForTimeout(100);
  for (const k of ['KeyF', 'KeyK', 'KeyJ', 'KeyK']) { await page.keyboard.press(k); await page.waitForTimeout(250); }
  const tp = await E(() => { const o = window.overdub, t = o.input.tap.flush(), c = o.input.capture.get(t.id); return { mode: o.input.mode, kind: t.kind, ps: t.notes.map((n) => n.p).join(), ts: t.notes.map((n) => n.t - t.notes[0].t), song: c.song === o.store.get().id }; });
  T.ok(tp.mode === 'tap' && tp.kind === 'drums' && tp.ps === '36,42,38,42' && tp.ts.every((x, i) => near(x, i * 0.5)) && tp.song, `T, then F K J K: kick, hat, snare, hat, half a beat apart (${tp.ps} at ${tp.ts.map((x) => x.toFixed(2)).join(' ')})`);
  await page.keyboard.press('Escape');
  // a hum: snapped into the song's key and said, Undo gives back what was sung; on a song with no key nothing moves
  const hum = await E(async () => {
    const o = window.overdub, w = window.__w, sr = 48000;
    const sing = (mel) => { let tot = 0.3; const x = new Float32Array(sr * 6), at = mel.map(([m, b]) => { const r = [m, tot, tot + b / 2]; tot += b / 2; return r; }); let ph = 0; for (let i = 0; i < x.length; i++) { const t = i / sr, k = at.find((r) => t >= r[1] && t < r[2]), a = k ? 0.3 * Math.min(1, (t - k[1]) / 0.03) * Math.min(1, (k[2] - t) / 0.04 + 0.5) : 0; ph += (2 * Math.PI * 440 * 2 ** (((k ? k[0] : 60) - 69) / 12)) / sr; x[i] = a * (Math.sin(ph) + 0.35 * Math.sin(2 * ph)); } return o.input.hum.fromSamples(x.slice(0, Math.ceil((tot + 0.4) * sr)), sr); };
    const ps = (tk) => tk.result.notes.map((n) => n.p).join(), out = {};
    const a = await sing([[57, 1], [61, 1], [64, 2]]); await w(100); out.moved = [ps(a), a.result.moved.length];
    const toast = [...document.querySelectorAll('.ew-toast')].find((x) => /^Moved/.test(x.textContent.trim())); out.said = toast?.querySelector('.ew-toast-text')?.textContent || '';
    toast?.querySelector('.ew-toast-act')?.click(); await w(150);
    out.back = [ps(o.input.hum.take), o.input.capture.get(o.input.hum.take.capture).notes.map((n) => n.p).join()]; o.input.hum.options.snapKey = true;
    await o.exporter.newSong(); await w(250);
    out.fresh = [!!o.engine.playing, o.engine.beat, o.store.get().tracks.filter((t) => t.clips.some((c) => c.notes?.length)).length];
    const b = await sing([[57, 1], [60, 1], [64, 1], [60, 1], [57, 2]]); out.free = [ps(b), b.result.moved.length, `${b.opts.heard?.root} ${b.opts.heard?.scale}`];
    o.ui.show('sketch'); document.querySelector('.sk-mode[data-mode="hum"]').click(); await w(100);
    [...document.querySelectorAll('.sk-foot .sk-acts .ew-btn-primary')].find((x) => x.getClientRects().length)?.click(); await w(100);
    out.key = o.store.get().key; out.n = o.store.get().tracks.flatMap((t) => t.clips.flatMap((c) => c.notes.map((n) => n.p))).join();
    return out;
  });
  T.ok(/^57,6[02],64,1$/.test(hum.moved.join()) && /^Moved 1 note into A minor/.test(hum.said) && hum.back.join() === '57,61,64,57,61,64', `a hum is moved into the song’s key and says so; Undo gives back the notes as sung, in Takes too (${hum.moved[0]} → ${hum.back[0]})`);
  T.ok(!hum.fresh[0] && hum.fresh[1] < 0.01 && !hum.fresh[2] && hum.free.join('|') === '57,60,64,60,57|0|A minor' && hum.key?.root === 'A' && hum.key?.scale === 'minor' && hum.n === '57,60,64,60,57', `New song is empty and stopped at 1.1.1; there a hum keeps its own notes, and kept, gives the song its key (${hum.free.join(' | ')})`);
  // a recorded take is the input's own sound
  const take = await E(async ({ guitar, sr }) => {
    const { store, engine, input } = window.overdub, a = input.audio, w = window.__w;
    store.dispatch({ type: 'track.add', track: { name: 'Mic', kind: 'audio', arm: true } }, { by: 'you' });
    await engine.settled(); engine.stop(); await a.open({ device: 'scarlett-1' }); a.monitor(false); await w(200);
    await a.record({ countIn: false }); await w(300); const at = engine.ctx.currentTime; window.__play(guitar, sr); await w(1700);
    const r = await a.stopRecord(), c = store.track(r.track).clips.find((x) => x.id === r.clip), b = await engine.assets.get(r.asset), d = b.getChannelData(0);
    // the G's fundamental, by its period, in the take's second half second
    const from = Math.floor(b.sampleRate * 0.8), n = Math.floor(b.sampleRate * 0.4); let best = [0, -1];
    for (let lag = 150; lag < 400; lag++) { let x = 0, y = 0; for (let i = from; i < from + n; i++) { x += d[i] * d[i + lag]; y += d[i] * d[i]; } if (x / y > best[1]) best = [lag, x / y]; }
    a.close();
    return { by: c.by, kind: c.kind, secs: r.seconds, dur: b.duration, hz: b.sampleRate / best[0], sure: best[1], at };
  }, { guitar: GUITAR, sr });
  T.ok(take.kind === 'audio' && take.by === 'you' && take.secs > 1.5 && take.secs < 2.6 && Math.abs(take.hz - 194.3) < 3 && take.sure > 0.8, `a recorded take is a ${take.secs.toFixed(1)} s clip of yours with the guitar in it (${take.hz.toFixed(0)} Hz, the G)`);
}

/* ---- two fingers on a phone */
async function phone() {
  const cdp = await s.context.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.reload({ waitUntil: 'load' }); await withTrack();
  await E(async () => { const o = window.overdub, id = o.store.dispatch({ type: 'track.add', ref: 'k', track: { name: 'Keys', instrument: { device: 'core.keys' } } }, { by: 'you' }).created.k; o.ui.select({ track: id }); o.ui.setOpen('bottom', true); o.ui.show('sketch'); await window.__w(200); document.querySelector('.sk-mode[data-mode="play"]').click(); await window.__w(300); });
  const ks = await E(() => [...document.querySelectorAll('.sk-tk-k')].map((k) => { const r = k.getBoundingClientRect(); return [+k.dataset.p, r.left + r.width / 2, r.top, r.height]; }));
  const held = () => E(async () => { const v = await window.overdub.engine.voices(); return [Object.values(v).reduce((n, x) => n + (x.held || 0), 0), document.querySelectorAll('.sk-tk-k.on').length]; });
  const [a, b] = [ks[0], ks[4]];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a[1], y: a[2] + a[3] * 0.3, id: 1 }, { x: b[1], y: b[2] + b[3] * 0.8, id: 2 }] });
  await page.waitForTimeout(150); const down = await held();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300); const up = await held();
  const got = await E(() => { const c = window.overdub.input.capture; c.flush(); return c.list()[0]?.notes.map((n) => n.p).join(); });
  T.ok(ks.length >= 8 && down.join() === '2,2' && up.join() === '0,0' && got === `${a[0]},${b[0]}`, `on a phone two fingers play two keys at once and both let go (${down} then ${up}: voices held, keys lit), captured as played (${got})`);
}

const only = (process.env.ONLY || '').split(',').filter(Boolean);
const run = async (name, fn) => { if (only.length && !only.includes(name)) return; const t0 = performance.now(); try { await fn(); } catch (e) { T.ok(false, `${name} threw: ${e?.stack || e}`); } if (process.env.LAPS) T.note(`${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s`); };
await page.addInitScript(NAMED);
await page.reload({ waitUntil: 'load' }); await withTrack();
await run('live', live);
errs.push(...s.errors);
await fast(s); await withTrack();
await run('monitoring', monitoring);
await run('noTrack', noTrack);
await run('playing', playing);
await run('phone', phone);
errs.push(...s.errors);
const bad = errs.filter((e) => !/Failed to load resource/.test(e));
T.ok(!bad.length, `no page errors${bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''}`);
await s.close();
T.done();
