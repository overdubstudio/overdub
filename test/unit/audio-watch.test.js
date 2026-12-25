// The recording's timing and the audio watch, the pure parts: how late a note comes in (input/latency.js lateOf), a
// measured round trip on another output (createLatency get), and when a clock counts as stopped (engine/watch.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inTheAir, lateOf, createLatency } from '../../app/src/input/latency.js';
import { clockWatch, createAudioWatch, watchLine } from '../../app/src/engine/watch.js';

test('lateOf: the round trip in the room, only the chain through the studio', () => {
  assert.equal(lateOf({ roundTrip: 0.03 }), 0.03);
  assert.equal(lateOf({ roundTrip: 0.03, monitored: true, chain: 0.004 }), -0.004);
});

test('inTheAir: the front room’s guitar on a mic, not plugged in, and only its own tracks', () => {
  const room = (/** @type {any} */ x) => ({ room: { place: 'acoustic', tracks: { guitarL: 'g' }, ...x } });
  assert.equal(inTheAir(room({}), 'g'), true);
  assert.equal(inTheAir(room({ source: 'pickup' }), 'g'), false);
  assert.equal(inTheAir(room({}), 'other'), false);
  assert.equal(inTheAir({}, 'g'), false);
});

test('a round trip measured on one output follows the output', () => {
  const ctx = { baseLatency: 0.005, outputLatency: 0.012 };
  const lat = createLatency({ ctx, state: { deviceId: 'watch-test', settings: {} } });
  lat.set(25);
  ctx.outputLatency = 0.018; // (wandering)
  assert.equal(lat.get(), 0.025);
  ctx.outputLatency = 0.192; // (wireless headphones)
  assert.ok(Math.abs(lat.get() - 0.205) < 1e-9);
  lat.set(205);
  ctx.outputLatency = 0.012;
  assert.ok(Math.abs(lat.get() - 0.025) < 1e-9);
});

test('the clock watch: stopped after 1.5 s still, never over a gap or a slow clock', () => {
  const run = (/** @type {[number, number | null][]} */ xs) => {
    const w = clockWatch();
    return xs.map(([now, t]) => w.push(now, t));
  };
  const at = (/** @type {number[]} */ ms, /** @type {(t: number) => number | null} */ f) => ms.map((x) => [x, f(x)]);
  const steady = Array.from({ length: 12 }, (_, i) => i * 500);
  assert.ok(run(at(steady, (x) => x / 1000)).every((x) => !x));
  assert.deepEqual(run(at(steady.slice(0, 6), () => 2)), [false, false, false, true, true, true]);
  assert.ok(run(at(steady, () => null)).every((x) => !x));
  assert.ok(run(at([0, 5000, 10000, 15000], () => 2)).every((x) => !x));
  assert.match(watchLine({ hung: true, held: ['Tar Pit'] }), /^Tar Pit stopped the audio, so it’s kept off/);
  assert.match(watchLine({ hung: true, ok: false }), /Reload the page/);
  assert.match(
    watchLine({ hung: true, held: ['Tar Pit'], waits: true }),
    /^Tar Pit stopped .* kept off\. Click or press a key/,
  );
});

test('the audio stopped is said again when it stops again, and once each time', async () => {
  const G = /** @type {any} */ (globalThis);
  const was = { window: G.window, AudioContext: G.AudioContext, now: performance.now };
  let now = 0;
  performance.now = () => now;
  G.window = { addEventListener() {}, removeEventListener() {} };
  G.AudioContext = function () {
    throw new Error('no output');
  };
  const said = [];
  const ctx = { state: 'running', currentTime: 0 };
  const engine = { ctx, restart: async () => {} };
  const watch = createAudioWatch({ engine, ui: { toast: (/** @type {string} */ x) => said.push(x) } });
  const run = async (/** @type {number} */ s, /** @type {boolean} */ moving) => {
    for (let i = 0; i < s * 2; i++) {
      now += 500;
      if (moving) ctx.currentTime += 0.5;
      await watch.check();
    }
  };
  try {
    await run(2, true);
    await run(20, false);
    assert.equal(said.length, 1);
    await run(5, true);
    await run(20, false);
    assert.equal(said.length, 2);
  } finally {
    watch.stop();
    performance.now = was.now;
    G.window = was.window;
    G.AudioContext = was.AudioContext;
  }
});

test('a hang that nothing can follow names its device again at the next try', async () => {
  const G = /** @type {any} */ (globalThis);
  const keep = ['window', 'AudioContext', 'AudioWorkletNode', 'setTimeout'];
  const was = keep.map((k) => G[k]);
  const realNow = performance.now;
  let now = 0;
  performance.now = () => now;
  G.window = { addEventListener() {}, removeEventListener() {} };
  G.AudioContext = function () {
    throw new Error('no more');
  };
  G.AudioWorkletNode = function () {
    return { port: { postMessage() {} } }; // (the thread is stuck: it never answers)
  };
  G.setTimeout = (/** @type {() => void} */ fn, ms = 0) => {
    now += ms;
    queueMicrotask(fn);
  };
  const holds = [['Tar Pit'], []]; // (held once: the second try finds nothing left to hold)
  const said = [];
  const app = {
    engine: { ctx: { state: 'running', currentTime: 1 }, restart: async () => {} },
    trust: { hold: () => holds.shift() || [] },
    ui: { toast: (/** @type {string} */ x) => said.push(x) },
  };
  const watch = createAudioWatch(app);
  try {
    for (let i = 0; i < 40; i++) {
      now += 500;
      await watch.check();
    }
    assert.equal(holds.length, 0);
    assert.equal(said.length, 1);
    assert.match(said[0], /^Tar Pit stopped/);
    assert.deepEqual(watch.last?.held, ['Tar Pit']);
  } finally {
    watch.stop();
    performance.now = realNow;
    keep.forEach((k, i) => {
      G[k] = was[i];
    });
  }
});
