// The recording's timing and the audio watch, the pure parts: how late a note comes in (input/latency.js lateOf), a
// measured round trip on another output (createLatency get), and when a clock counts as stopped (engine/watch.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lateOf, createLatency } from '../../app/src/input/latency.js';
import { clockWatch, watchLine } from '../../app/src/engine/watch.js';

test('lateOf: the round trip in the room, only the chain through the studio', () => {
  assert.equal(lateOf({ roundTrip: 0.03 }), 0.03);
  assert.equal(lateOf({ roundTrip: 0.03, monitored: true, chain: 0.004 }), -0.004);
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
