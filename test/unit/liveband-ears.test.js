// The live band's ears (app/src/core/liveband/ears.js) on strings made here: what must always hold. How well they do on
// the studio's guitars, in a room, under the band, is measured by tools/liveband/ears-bench.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createEars } from '../../app/src/core/liveband/ears.js';
import { rng } from '../../app/src/core/transforms.js';

const SR = 48000;
// a plucked string: overtones dying faster the higher they are, a tick of pick, stopped at the end
function pluck(y, sr, { p, t, d = 0.5, v = 0.3 }) {
  const f = 440 * Math.pow(2, (p - 69) / 12),
    a = Math.round(t * sr),
    n = Math.min(y.length - a, Math.round((d + 0.03) * sr)),
    R = rng(`pick:${p}:${t}`);
  for (let i = 0; i < n; i++) {
    const s = i / sr;
    let x = 0;
    for (let h = 1; h <= 12 && f * h < sr * 0.45; h++)
      x += (Math.sin(2 * Math.PI * f * h * s + h) * Math.exp(-s * (1.2 + 0.7 * h)) * Math.sin(0.7 * h)) / h;
    if (s < 0.004) x += (R() - 0.5) * 0.6;
    y[a + i] += v * x * Math.min(1, s / 0.0015) * (s > d ? Math.max(0, 1 - (s - d) / 0.03) : 1);
  }
}
const play = (secs, notes, sr = SR) => {
  const y = new Float32Array(Math.round(secs * sr));
  for (const n of notes) pluck(y, sr, n);
  return y;
};
const chord = (ps, t, d, v = 0.2) => ps.map((p, i) => ({ p, t: t + i * 0.008, d, v }));
const hiss = (n, amp, seed = 'h') => {
  const R = rng(seed),
    y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = (R() + R() - 1) * amp;
  return y;
};
const add = (...xs) => xs[0].map((_, i) => xs.reduce((a, x) => a + x[i], 0));
function hear(x, { sr = SR, block = 480, ref = null, ears = createEars({ sr }), from = 0 } = {}) {
  const out = [];
  for (let i = 0; i < x.length; i += block) {
    ears.push(x.subarray(i, i + block), from + i / sr, ref ? ref.subarray(i, i + block) : undefined);
    const at = from + Math.min(x.length, i + block) / sr;
    for (const e of ears.take()) out.push({ ...e, at });
  }
  return out;
}
const ons = (evs) => evs.filter((e) => e.type === 'on');
const LINE = [40, 47, 52, 55, 59, 64, 67, 71, 76, 45].map((p, i) => ({ p, t: 0.3 + i * 0.25, d: 0.2 }));

describe("the live band's ears", () => {
  test('a line: every note once, named, placed within 12 ms, heard within 100', () => {
    const got = ons(hear(play(3, LINE)));
    assert.deepEqual(
      got.map((e) => e.p),
      LINE.map((n) => n.p),
    );
    got.forEach((e, i) => {
      assert.ok(Math.abs(e.sec - LINE[i].t) < 0.012, `placed ${e.sec} for ${LINE[i].t}`);
      assert.ok(e.at - LINE[i].t < 0.1);
      assert.ok(e.v > 0 && e.v <= 1);
    });
  });
  test('the block size, the rate and the level change nothing that matters', () => {
    const want = LINE.map((n) => n.p),
      x = play(3, LINE);
    for (const block of [1, 128, 441, 4096])
      assert.deepEqual(
        ons(hear(x, { block })).map((e) => e.p),
        want,
        `block ${block}`,
      );
    for (const sr of [44100, 96000])
      assert.deepEqual(
        ons(hear(play(3, LINE, sr), { sr })).map((e) => e.p),
        want,
        `rate ${sr}`,
      );
    for (const g of [0.01, 3])
      assert.deepEqual(
        ons(hear(x.map((s) => s * g))).map((e) => e.p),
        want,
        `level x${g}`,
      );
  });
  test('a chord is an attack with no one note, and its harmony is there within 150 ms', () => {
    const x = play(2.2, [...chord([43, 47, 50, 55, 59, 67], 0.3, 0.9), ...chord([45, 52, 57, 60, 64], 1.3, 0.8)]),
      evs = hear(x);
    assert.deepEqual(
      ons(evs).map((e) => e.p),
      [null, null],
    );
    for (const [t, pcs, bass] of [
      [0.3, [7, 11, 2], 7],
      [1.3, [9, 0, 4], 9],
    ]) {
      const c = evs.find((e) => e.type === 'chroma' && e.at > t + 0.08);
      assert.ok(c.at < t + 0.15, `at ${c.at - t}`);
      const top = c.chroma
        .map((v, i) => [v, i])
        .sort((a, b) => b[0] - a[0])
        .slice(0, 3)
        .map((a) => a[1])
        .sort();
      assert.deepEqual(top, [...pcs].sort());
      assert.equal(c.bass, bass);
      assert.ok(Math.abs(c.chroma.reduce((a, b) => a + b, 0) - 1) < 1e-6 && c.level > 0.3);
    }
  });
  test('harmony comes about ten times a second, whatever is played', () => {
    for (const x of [new Float32Array(SR * 4), play(4, LINE)]) {
      const n = hear(x).filter((e) => e.type === 'chroma').length;
      assert.ok(n >= 36 && n <= 60, `${n}`);
    }
  });
  test('silence, hiss and hum are nobody playing', () => {
    const n = SR * 8,
      hum = Float32Array.from(
        { length: n },
        (_, i) =>
          0.01 *
          (Math.sin((2 * Math.PI * 60 * i) / SR) +
            0.6 * Math.sin((2 * Math.PI * 180 * i) / SR) +
            0.3 * Math.sin((2 * Math.PI * 300 * i) / SR)),
      );
    for (const [name, x] of [
      ['silence', new Float32Array(n)],
      ['hiss', hiss(n, 0.01)],
      ['hum', hum],
    ]) {
      const evs = hear(x);
      assert.equal(ons(evs).length, 0, name);
      assert.ok(
        evs.filter((e) => e.type === 'chroma' && e.sec > 1).every((e) => e.level < 0.15),
        name,
      );
    }
  });
  test('and a line through them is still the line', () => {
    const x = play(
      4,
      LINE.map((n) => ({ ...n, t: n.t + 0.7 })),
    );
    assert.deepEqual(
      ons(hear(add(x, hiss(x.length, 0.004)))).map((e) => e.p),
      LINE.map((n) => n.p),
    );
  });
  test('a note ends when it is stopped, and one id sounds at a time', () => {
    const evs = hear(
        play(2, [
          { p: 52, t: 0.3, d: 0.4 },
          { p: 57, t: 1.2, d: 0.3 },
        ]),
      ),
      seq = evs.filter((e) => e.type !== 'chroma');
    assert.deepEqual(
      seq.map((e) => e.type),
      ['on', 'off', 'on', 'off'],
    );
    assert.equal(seq[0].id, seq[1].id);
    assert.notEqual(seq[0].id, seq[2].id);
    assert.ok(seq[1].sec > 0.68 && seq[1].sec < 0.85, `${seq[1].sec}`);
  });
  test('harder is louder', () => {
    const v = ons(
      hear(
        play(
          4,
          [0.3, 0.05, 0.3, 0.1, 0.02].map((v, i) => ({ p: 57, t: 0.3 + i * 0.7, d: 0.5, v })),
        ),
      ),
    ).map((e) => e.v);
    assert.equal(v.length, 5);
    assert.ok(v[2] > v[3] && v[3] > v[1] && v[1] > v[4], v.join(' '));
  });
  test('told what the speakers played, it does not answer the band; not told, it does', () => {
    const secs = 16,
      band = play(
        secs,
        Array.from({ length: 38 }, (_, i) =>
          chord(
            [
              [48, 52, 55],
              [41, 45, 48],
              [43, 47, 50],
            ][i % 3],
            0.2 + i * 0.4,
            0.3,
            0.3,
          ),
        ).flat(),
      ),
      late = Math.round(0.05 * SR);
    const air = Float32Array.from(band, (_, i) => 0.3 * (band[i - late] || 0) + 0.1 * (band[i - late - 700] || 0)),
      room = hiss(band.length, 0.0005),
      after = (evs) => ons(evs).filter((e) => e.sec > 5).length;
    const ears = createEars({ sr: SR });
    assert.equal(after(hear(add(air, room), { ref: band, ears })), 0);
    const { leak } = ears.stats;
    assert.ok(leak.on && Math.abs(leak.delay - 0.046) < 0.006, JSON.stringify(leak));
    assert.ok(after(hear(add(air, room))) > 15);
    const you = LINE.map((n) => ({ ...n, t: n.t + 8.07 })),
      x = add(play(secs, you), air, room),
      got = ons(hear(x, { ref: band })).filter((e) => e.sec > 5);
    assert.ok(
      you.filter((n) => got.some((e) => e.p === n.p && Math.abs(e.sec - n.t) < 0.03)).length >= 8,
      JSON.stringify(got.map((e) => [e.p, e.sec])),
    );
  });
  test('on headphones the band it is told about is left alone', () => {
    const x = play(3, LINE),
      band = play(3, chord([48, 52, 55], 0.1, 2.8));
    assert.deepEqual(
      ons(hear(add(x, hiss(x.length, 0.0005)), { ref: band })).map((e) => e.p),
      LINE.map((n) => n.p),
    );
  });
  test('a hole in the stream ends the note and starts again; reset forgets', () => {
    const ears = createEars({ sr: SR }),
      a = play(0.6, [{ p: 57, t: 0.2, d: 0.5 }]),
      one = hear(a, { ears }),
      two = hear(play(0.6, [{ p: 60, t: 0.2, d: 0.3 }]), { ears, from: 5 });
    assert.deepEqual(
      ons(one).map((e) => e.p),
      [57],
    );
    const off = two.find((e) => e.type === 'off');
    assert.ok(off.sec < 0.7);
    assert.deepEqual(
      ons(two).map((e) => e.p),
      [60],
    );
    assert.ok(Math.abs(ons(two)[0].sec - 5.2) < 0.012);
    ears.push(a.subarray(0, 24000), 0);
    ears.reset();
    assert.deepEqual(ears.take(), []);
  });
});
