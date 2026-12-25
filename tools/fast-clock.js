// The fast clock: a page tools/pw.js opened, on a clock the test drives, so a bar of music costs what it takes to render
// and not what it takes to hear. It launches nothing: pw.js does, muted, as for every suite.
//
//   const s = await fast(await open('/app/', { query: 'demo' }));      // open is pw.js's; the same session comes back
//
// The studio's own code runs unchanged. What stands in for the browser's, in the page, before any of its scripts:
//   AudioContext      a native OfflineAudioContext, rendered a few quanta at a time (suspend / resume), that reads
//                     'running', has a live context's latencies and isn't `instanceof OfflineAudioContext`: every node,
//                     param and worklet is the browser's own, at the real sample rate, and currentTime is the frames
//                     rendered. The engine's scheduler, the kernels and the taps can't tell.
//   the page's clock  performance.now, Date, event timeStamps, setTimeout / setInterval, requestAnimationFrame (one
//                     every 32 ms) and requestIdleCallback, all on the audio's time: they move together, a step at a time.
//   the fake mic      getUserMedia still opens Chromium's fake device (its labels, settings and constraints), time
//                     standing still while it does, and the sound comes from `fakeAudio`'s file, on the audio's time from when it opened; a stream made with
//                     createMediaStreamDestination carries its node's sound, as it does live. A second input a check
//                     makes (__vt.stream(buffer)) plays its buffer the same way.
//   a film            a MediaRecorder is the real one (its sound here is silence), and slow to start on a busy machine:
//                     time stands still from start() until it says it has, so a take's film begins where the take does.
//
// Time stands still unless something waits for it: a page.evaluate whose promise is pending, waitForTimeout,
// waitForFunction, waitForSelector, or until(). So a key goes down at exactly the beat the test stopped at, however busy
// the machine is, and what the app does about it is the app's own arithmetic: a take placed 20 ms off, a note never
// released, a double trigger are as wrong here as they are live.
// What it can't see is lateness that comes from the machine: a scheduler that can't keep up, an event handled long
// after it happened, a device's own latency. Those stay on pw.js's open (the real clock), one check of each at least.
import fs from 'node:fs';

/* c8 ignore start: runs in the page */
function install({ rate, fakeUrl }) {
  const RealOAC = window.OfflineAudioContext, RealAC = window.AudioContext, RealDate = Date;
  const perf = performance, realNow = perf.now.bind(perf);
  const rSet = window.setTimeout.bind(window);
  const QUANTUM = 128, STEP = 4 * QUANTUM, FRAME_MS = 32, SECONDS = 900;
  const t0 = realNow(), d0 = RealDate.now() - t0;
  let v = t0;                               // the page's now, in ms
  const log = [[t0, t0]];                   // [real, virtual] at each step, for event timestamps
  const ctxs = new Set();
  /* ---- the clock */
  perf.now = () => v;
  function VDate(...a) { return new.target ? Reflect.construct(RealDate, a.length ? a : [VDate.now()], new.target) : new RealDate(VDate.now()).toString(); }
  VDate.prototype = RealDate.prototype; VDate.UTC = RealDate.UTC; VDate.parse = RealDate.parse; VDate.now = () => Math.round(d0 + v);
  window.Date = VDate;
  const stampOf = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get;
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() {
    const r = stampOf.call(this);
    let a = 0, b = log.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (log[m][0] <= r) a = m; else b = m - 1; }
    return log[a][1];
  } });
  /* ---- timers */
  let nextId = 1000000;
  const timers = new Map(), frames = new Map();
  // biome-ignore lint/security/noGlobalEval: a timer given a string, as the browser's own takes one
  const timer = (every) => (fn, ms = 0, ...args) => { const id = nextId++, d = Math.max(0, +ms || 0); timers.set(id, { id, at: v + d, every: every ? Math.max(1, d) : 0, fn: typeof fn === 'function' ? () => fn(...args) : () => (0, eval)(fn) }); return id; };
  window.setTimeout = timer(false); window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = nextId++; frames.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  window.requestIdleCallback = (fn) => window.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 40 }), 1);
  window.cancelIdleCallback = window.clearTimeout;
  const guard = (fn, ...a) => { try { fn(...a); } catch (e) { rSet(() => { throw e; }, 0); } };
  // a turn of the event loop: messages, promises and events that are ready run
  const turns = [], mc = new MessageChannel();
  mc.port1.onmessage = () => turns.shift()();
  const turn = () => new Promise((r) => { turns.push(r); mc.port2.postMessage(0); });
  // what the network or a decoder is busy with takes real time: while it does, the clock keeps to the real one
  let loading = 0;
  const loads = (o, k) => { const f = o[k]; o[k] = function (...a) { loading++; const p = f.apply(this, a); Promise.resolve(p).catch(() => {}).finally(() => { loading--; }); return p; }; };
  loads(window, 'fetch'); loads(Response.prototype, 'arrayBuffer'); loads(Response.prototype, 'json'); loads(Response.prototype, 'text');
  // an echo from the audio thread: once it's back, everything that thread sent before it (captured blocks, meters, the
  // kernels' words) has been heard. Without it a busy machine lets time run on ahead of them, and a take ends short
  const addModule = Worklet.prototype.addModule;
  loads(BaseAudioContext.prototype, 'decodeAudioData'); loads(Worklet.prototype, 'addModule');
  // (and so does a kernel compiling in the worklet, until its first word back: the app gives a device 8 s to build)
  const RealNode = window.AudioWorkletNode;
  if (RealNode) window.AudioWorkletNode = class AudioWorkletNode extends RealNode {
    constructor(c, name, o) {
      super(c, name, o);
      if (name !== 'overdub-kernel') return;
      loading++;
      const up = () => { if (!up.done) { up.done = true; loading--; } };
      this.port.addEventListener('message', up, { once: true }); rSet(up, 8000);
    }
  };
  // the app's tickers (the engine's scheduler, the monitor guard) are a setInterval in a worker made from a string, which
  // would beat in real time: refused one, they use the page's own setInterval, which is this clock's
  const RealWorker = window.Worker;
  window.Worker = class Worker extends RealWorker { constructor(url, o) { if (/^blob:/.test(String(url))) throw new Error('fast-clock: no workers from strings'); super(url, o); } };
  /* ---- the audio */
  class OfflineAudioContext extends RealOAC {}
  window.OfflineAudioContext = OfflineAudioContext;
  const nodeOf = new WeakMap();             // a fake stream's track -> (ctx) => its sound
  let shadow = null;                        // a real context, never heard: only for the MediaStream objects it can make
  // (fed, if with nothing: a destination nobody plays into sends no frames, and a MediaRecorder waits for them)
  const silence = () => {
    shadow ||= new RealAC();
    const d = shadow.createMediaStreamDestination(), z = shadow.createConstantSource();
    z.offset.value = 0; z.connect(d); z.start();
    return d.stream;
  };
  function AudioContext(o = {}) {
    const sr = o.sampleRate || rate, c = new RealOAC({ numberOfChannels: 2, length: SECONDS * sr, sampleRate: sr });
    const S = { c, sr, v0: v, frame: 0, state: 'suspended', begun: false, hear: new EventTarget() };
    const own = (k, d) => Object.defineProperty(c, k, { configurable: true, ...d });
    const say = (s) => { if (S.state === s) return; S.state = s; const e = new Event('statechange'); S.hear.dispatchEvent(e); if (typeof c.onstatechange === 'function') guard(c.onstatechange.bind(c), e); };
    own('state', { get: () => S.state });
    own('baseLatency', { get: () => 2 * QUANTUM / sr });
    own('outputLatency', { get: () => 0 });
    own('startRendering', { value: undefined });   // (how the app tells an export from the live engine: kernel/host.js)
    own('onstatechange', { value: null, writable: true });
    own('addEventListener', { value: (k, ...a) => (k === 'statechange' ? S.hear : EventTarget.prototype).addEventListener.call(k === 'statechange' ? S.hear : c, k, ...a) });
    own('removeEventListener', { value: (k, ...a) => EventTarget.prototype.removeEventListener.call(k === 'statechange' ? S.hear : c, k, ...a) });
    const run = () => { if (S.state === 'suspended') { S.v0 = v - S.frame / sr * 1000; say('running'); } };
    own('resume', { value: async () => { if (S.state === 'closed') throw new DOMException('closed', 'InvalidStateError'); run(); } });
    own('suspend', { value: async () => { if (S.state === 'running') say('suspended'); } });
    own('close', { value: async () => { say('closed'); ctxs.delete(S); } });
    own('getOutputTimestamp', { value: () => ({ contextTime: c.currentTime, performanceTime: v }) });
    own('createMediaStreamDestination', { value: () => {
      const g = c.createGain(), stream = silence();
      Object.defineProperty(g, 'stream', { value: stream });
      nodeOf.set(stream.getAudioTracks()[0], (into) => (into === c ? g : null));
      return g;
    } });
    own('createMediaStreamSource', { value: (stream) => {
      const track = stream.getAudioTracks()[0], from = nodeOf.get(track), g = c.createGain();
      if (!from) throw new Error('fast-clock: a stream it did not make');
      const n = from(c, S);
      if (n) n.connect(g);
      Object.defineProperty(g, 'mediaStream', { value: stream });
      return g;
    } });
    S.advance = () => {
      if (S.state !== 'running') return null;
      const f = Math.round((v - S.v0) / 1000 * sr / QUANTUM) * QUANTUM;
      if (f <= S.frame) return null;
      if (f >= SECONDS * sr) throw new Error(`fast-clock: over ${SECONDS} s on one context`);
      S.frame = f;
      const p = c.suspend(f / sr);
      if (S.begun) RealOAC.prototype.resume.call(c); else { S.begun = true; RealOAC.prototype.startRendering.call(c).catch(() => {}); }
      return p;
    };
    const suspend = RealOAC.prototype.suspend;
    const adv = S.advance; S.advance = () => { const own1 = Object.getOwnPropertyDescriptor(c, 'suspend'); delete c.suspend; try { return adv(); } finally { Object.defineProperty(c, 'suspend', own1); } };
    void suspend;
    const heard = [];
    S.echo = () => {};
    addModule.call(c.audioWorklet, '/tools/test-worklets.js').then(() => {
      const n = S.echoNode = new RealNode(c, 'fast-clock-echo', { numberOfInputs: 0 });
      n.port.onmessage = () => heard.shift()?.();
      S.echo = () => (S.state === 'closed' ? null : new Promise((r) => { heard.push(r); n.port.postMessage(0); }));
    }, (e) => console.error('fast-clock: no echo from the audio thread', e));
    ctxs.add(S);
    queueMicrotask(run);
    return c;
  }
  AudioContext.prototype = RealAC.prototype;
  window.AudioContext = AudioContext;
  /* ---- the fake mic */
  // a track that plays a buffer round and round, from now
  const plays = (track, x) => {
    const opened = v;
    nodeOf.set(track, (ctx) => {
      const s = ctx.createBufferSource(), at = (v - opened) / 1000;
      s.buffer = x; s.loop = true;
      s.start(ctx.currentTime, at % x.duration);
      const stop = track.stop.bind(track);
      track.stop = () => { stop(); try { s.stop(); } catch { /* stopped */ } };
      return s;
    });
  };
  if (fakeUrl && navigator.mediaDevices) {
    const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    const file = window.fetch(fakeUrl).then((r) => r.arrayBuffer());
    // (time stands still while the device opens, up to 10 s of it: it opens as fast as the machine does, and a file that
    // plays from then would come in late against a count-in on a busy one)
    md.getUserMedia = async (c) => {
      let held = true;
      const on = () => { if (held) { held = false; still--; } };
      still++; rSet(on, 10000);
      try {
        const stream = await gum(c), track = stream.getAudioTracks()[0];
        // (a check's own second input has its sound already: vt.stream, liveroom/fake.js twoDevices)
        if (!track || nodeOf.has(track)) return stream;
        plays(track, await new RealOAC(1, 1, rate).decodeAudioData((await file).slice(0)));
        return stream;
      } finally { on(); }
    };
  }
  /* ---- the pump */
  let holds = 1, pumping = false, nextFrame = 0;   // (running from the start: the studio boots)
  let booting = true;
  async function step() {
    const r0 = realNow();
    v += STEP / 48;
    log.push([realNow(), v]);
    const p0 = realNow();
    await Promise.all([...ctxs].map(async (S) => { const p = S.advance(); if (p) { await p; const e0 = realNow(); await S.echo(); T.echoMax = Math.max(T.echoMax, realNow() - e0); } }));
    const p1 = realNow(); T.audio += p1 - p0;
    await turn();
    const due = [...timers.values()].filter((t) => t.at <= v).sort((a, b) => a.at - b.at || a.id - b.id);
    for (const t of due) {
      if (!timers.has(t.id)) continue;
      if (t.every) t.at = Math.max(t.at + t.every, v); else timers.delete(t.id);
      guard(t.fn);
      await turn();
    }
    const p2 = realNow(); T.timers += p2 - p1;
    if (v >= nextFrame) { nextFrame = v + FRAME_MS - 1; const fs = [...frames.values()]; frames.clear(); for (const f of fs) guard(f, v); await turn(); }
    T.frames += realNow() - p2; T.steps++;
    if (loading || booting) { const left = STEP / 48 - (realNow() - r0); if (left > 1) await new Promise((r) => rSet(r, left)); }
  }
  const T = { echoMax: 0, audio: 0, timers: 0, frames: 0, steps: 0 };
  let stepping = null, still = 0;           // (still: over 0, time stands however many wait for it)
  async function pump() {
    if (pumping) return;
    pumping = true;
    try { while (holds > 0) { while (still) await new Promise((r) => rSet(r, 2)); stepping = step(); await stepping; await turn(); } } finally { pumping = false; }
  }
  const boot = () => { if (booting) { booting = false; holds--; } };
  const vt = {
    hold() { holds++; pump(); }, release() { holds--; boot(); },
    // time runs while p is pending
    during(p) {
      if (!p || typeof p.then !== 'function') return p;
      let done = false;
      const q = Promise.resolve(p).finally(() => { done = true; });
      return (async () => { for (let i = 0; i < 3 && !done; i++) await turn(); if (done) { boot(); return q; } vt.hold(); try { return await q; } finally { vt.release(); } })();
    },
    // time runs until fn() is truthy (looked at after every step), or ms of it have gone by
    async until(fn, ms = 30000) {
      const end = v + ms;
      let x = await fn();
      if (x) return x;
      vt.hold();
      try { while (!x) { if (v >= end) return null; await stepping; await turn(); x = await fn(); } } finally { vt.release(); }
      return x;
    },
    sleep(ms) { const end = v + ms - 0.001; return vt.until(() => v >= end, Infinity); },
    // an input of a check's own: a MediaStream whose sound is buffer, round and round, in any context that opens it
    stream(buffer) {
      const stream = silence();
      plays(stream.getAudioTracks()[0], buffer);
      return stream;
    },
    now: () => v, realNow, stats: () => ({ virtual: v - t0, real: realNow() - t0, holds, ...T }),
  };
  window.__vt = vt;
  if (window.MediaRecorder) {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...a) {
      let held = true;
      const on = () => { if (held) { held = false; still--; } };
      for (const k of ['start', 'stop', 'error']) this.addEventListener(k, on, { once: true });
      still++;
      rSet(on, 10000);
      try { return start.apply(this, a); } catch (e) { on(); throw e; }
    };
  }
  pump();
}
/* c8 ignore stop */

const src = (fn) => (typeof fn === 'function' ? `(${String(fn)})` : null);
// a function Playwright sends to the page as `text`
const inPage = (text) => { const f = () => {}; f.toString = () => text; return f; };
const later = (ms) => new Promise((r) => setTimeout(r, ms));

export function drive(page) {
  const o = {};
  for (const k of ['evaluate', 'evaluateHandle', 'waitForSelector', 'goto', 'reload', 'click', 'hover', 'fill', 'press', 'type', 'dblclick', 'dragAndDrop', 'check', 'selectOption', 'setInputFiles', 'waitForEvent']) o[k] = page[k].bind(page);
  const wrapEval = (k) => (fn, arg) => o[k](inPage(typeof fn === 'function'
    ? `(arg) => { const r = ${src(fn)}(arg); return window.__vt ? window.__vt.during(r) : r; }`
    : `() => { const r = (0, eval)(${JSON.stringify(String(fn))}); return window.__vt ? window.__vt.during(r) : r; }`), arg);
  page.evaluate = wrapEval('evaluate');
  page.evaluateHandle = wrapEval('evaluateHandle');
  // an action that waits for the page: time stands still for the first `grace` ms, then runs (long for a click,
  // whose own checks take real time on a busy machine, and which must land at the beat it was aimed at)
  const waiting = (k, grace) => async (...a) => {
    let done = false, held = false;
    const p = o[k](...a).finally(() => { done = true; });
    p.catch(() => {});
    await Promise.race([p.catch(() => {}), later(grace)]);
    if (!done) held = await o.evaluate(() => { if (!window.__vt) return false; window.__vt.hold(); return true; }).catch(() => false);
    try { return await p; } finally { if (held) await o.evaluate(() => window.__vt?.release()).catch(() => {}); }
  };
  for (const k of ['click', 'hover', 'fill', 'press', 'type', 'dblclick', 'dragAndDrop', 'check', 'selectOption', 'setInputFiles']) page[k] = waiting(k, 5000);
  page.waitForSelector = waiting('waitForSelector', 5);
  page.waitForTimeout = (ms) => o.evaluate((ms) => window.__vt.sleep(ms), ms);
  page.waitForFunction = async (fn, arg, { timeout = 30000 } = {}) => {
    const text = typeof fn === 'function' ? `${src(fn)}(arg)` : `(0, eval)(${JSON.stringify(String(fn))})`;
    const h = await o.evaluateHandle(inPage(`([arg, ms]) => window.__vt.until(() => ${text}, ms)`), [arg, timeout || Infinity]);
    if (!(await h.evaluate((x) => !!x))) throw new Error(`page.waitForFunction: Timeout ${timeout}ms exceeded.`);
    return h;
  };
  // one step after a key or the mouse: the frame that draws what it did
  page.stats = () => o.evaluate(() => window.__vt.stats());
  return page;
}

// s: a session tools/pw.js open() made (it launches the browser; nothing here does). The page is loaded again, on the
// fast clock: what open's `init` and its route were still hold. to: a route to go to instead, so a suite with nothing to
// do on the real clock can open a page that costs nothing and boot the studio once.
export async function fast(s, { fakeAudio = null, rate = 48000, to = null } = {}) {
  if (to) s.url = s.base + to;
  if (fakeAudio) await s.context.route('**/__fake-capture.wav', (r) => r.fulfill({ contentType: 'audio/wav', body: fs.readFileSync(fakeAudio) }));
  await s.context.addInitScript(install, { rate, fakeUrl: fakeAudio ? '/__fake-capture.wav' : null });
  drive(s.page);
  await s.page.goto('about:blank');
  s.errors.length = 0;
  await s.page.goto(s.url, { waitUntil: 'load' });
  return s;
}

// The song as it is, on instruments that cost little to render: the same tracks, clips and ids, every instrument but the
// drums on core.pluck and no inserts. For the checks that are about notes, takes and the transport; one about how the
// song sounds keeps the song's own band. Loaded, not edited: History stays empty.
export async function lightBand(page) {
  await page.evaluate(async () => {
    const o = window.overdub, p = JSON.parse(JSON.stringify(o.store.get()));
    for (const t of p.tracks) { t.inserts = []; if (t.instrument && t.instrument.device !== 'core.drums') t.instrument = { device: 'core.pluck', params: {} }; }
    p.master = { ...p.master, inserts: [] };
    o.store.load(p);
    await o.engine.settled?.();
  });
}
