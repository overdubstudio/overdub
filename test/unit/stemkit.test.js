// The stem kit kernel (app/src/devices/builtin/stemkit.js), on a made-up kit whose every microphone of every stroke is
// a sine of its own, so what plays can be read back from the output. Shop Kit (core.shopkit) is the device that runs it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../app/src/devices/builtin/index.js';
import { planArrangement } from '../../app/src/core/arrange.js';
import { createProject } from '../../app/src/core/project.js';
import { isDrumDevice } from '../../app/src/core/transforms.js';
import shopkit, { KIT_OPTIONS, LEVEL_OF, NOTE_MAP, PIECES } from '../../app/src/devices/builtin/shopkit.js';
import { listDevices } from '../../app/src/devices/registry.js';
import { decodeOdk, encodeOdk } from '../../app/src/kernel/odk.js';
import { RECIPE } from '../../tools/kits/virtuosity-mics.js';
import { stemFiles } from '../../tools/kits/stems.js';
import { amp, db, off, on, play, rms, SR, tone } from './_sampler-kit.js';

// a piece of three layers, `n` strokes each: stroke i plays 300 + 40i Hz close, 2000 + 40i over, 5000 + 40i in the room,
// the layers 10 dB apart. The close microphone is mono, the overheads are on the left alone, the room on the right
const N = 4;
const HZ = { close: 300, over: 2000, room: 5000 };
function piece(id, stems) {
  const out = [];
  for (let l = 0; l < 3; l++)
    for (let r = 0; r < N; r++)
      for (const stem of stems) {
        const x = tone(0.8, [[HZ[stem] + 40 * (l * N + r), 0.5 * 10 ** ((l - 2) / 2)]]);
        const none = new Int16Array(x.length);
        out.push({
          id: `${id}.${l}.${r}.${stem}`,
          piece: id,
          layer: l,
          rr: r,
          vel: [42, 85, 127][l],
          stem,
          gain: 0,
          start: 0,
          ...(stem === 'close' ? { mono: 1 } : {}),
          ch: stem === 'room' ? [none, x] : [x, none],
        });
      }
  return out;
}
const kit = decodeOdk(
  encodeOdk({
    name: 'test',
    sr: SR,
    bits: 16,
    channels: 2,
    meta: {},
    samples: [
      ...piece('kick', ['close', 'over', 'room']),
      ...piece('hatopen', ['over', 'room']),
      ...piece('hat', ['over', 'room']),
    ],
  }),
);
const hit = (events, params = {}, o = {}) =>
  play(events, {
    kit,
    src: shopkit.kernel,
    specs: shopkit.params,
    poly: 28,
    params: { view: 0, level: -12, ...params },
    ...o,
  });
const PRE = 0.01;
// which stroke of twelve a hit at `at` seconds was, by its overheads
const which = (r, at) => {
  let best = -1;
  let top = 0;
  for (let i = 0; i < 3 * N; i++) {
    const a = amp(r.channels[0], HZ.over + 40 * i, at + PRE, at + PRE + 0.1);
    if (a > top) {
      top = a;
      best = i;
    }
  }
  return best;
};
// (over 40 ms, wide enough to take in the stroke's own few cents)
const level = (r, c, f) => {
  let top = 0;
  for (let i = 0; i < 3 * N; i++) top = Math.max(top, amp(r.channels[c], f + 40 * i, PRE, PRE + 0.04));
  return db(top);
};

test('each microphone answers to its own fader, and only to it', () => {
  const base = hit([on(36, 1)]);
  const at = (r) => ({ close: level(r, 0, HZ.close), over: level(r, 0, HZ.over), room: level(r, 1, HZ.room) });
  const b = at(base);
  for (const m of ['close', 'over', 'room']) {
    const low = at(hit([on(36, 1)], { [m]: -6 }));
    const off = at(hit([on(36, 1)], { [m]: -40 }));
    for (const k of ['close', 'over', 'room']) {
      const want = k === m ? -6 : 0;
      assert.ok(
        Math.abs(low[k] - b[k] - want) < 0.1,
        `${m} at -6 moves ${k} by ${want} dB (${(low[k] - b[k]).toFixed(2)})`,
      );
    }
    assert.ok(off[m] < b[m] - 60, `${m} at -40 is off`);
  }
  assert.ok(
    Math.abs(b.over - b.room - (KIT_OPTIONS.mix.over - KIT_OPTIONS.mix.room)) < 0.5,
    "at 0 the faders give the kit's own mix",
  );
});

test('no stroke is one of the last two on its piece, and each velocity finds strokes of its own strength', () => {
  const events = Array.from({ length: 24 }, (_, i) => on(36, 0.98, 0.2 * i));
  const r = hit(events, { room: -40, close: -40, damp: 100 }, { secs: 5 });
  const seq = events.map((e) => which(r, e.time));
  for (let i = 1; i < seq.length; i++)
    assert.ok(seq[i] !== seq[i - 1] && seq[i] !== seq[i - 2], `hit ${i}: ${seq.join(' ')}`);
  assert.ok(
    seq.every((s) => s >= 2 * N),
    `hard hits play the hard layer: ${seq.join(' ')}`,
  );
  assert.ok(new Set(seq).size === N, 'every stroke of the layer takes a turn');
  assert.ok(which(hit([on(36, 0.3)]), 0) < N, 'a soft hit plays the soft layer');
});

test('dynamics scales how far soft notes fall, not which stroke plays', () => {
  const lv = (v, dynamics) => db(rms(hit([on(36, v)], { dynamics }).channels[0], PRE, 0.15));
  const full = lv(1, 100) - lv(42 / 127, 100);
  const half = lv(1, 50) - lv(42 / 127, 50);
  assert.ok(Math.abs(full - 20) < 1.2, `at 100 the layers keep their 20 dB (${full.toFixed(1)})`);
  assert.ok(Math.abs(half - 10) < 1.2, `at 50, half of it (${half.toFixed(1)})`);
  assert.ok(which(hit([on(36, 0.3)], { dynamics: 0 }), 0) < N, 'at 0 a soft note still plays a soft stroke');
});

test('a closed hat stops an open one in every microphone, the room included', () => {
  const r = hit([on(46, 1), on(42, 0.2, 0.2)]);
  const alone = hit([on(46, 1)]);
  const open = (x, c, f) =>
    Math.max(...Array.from({ length: 3 * N }, (_, i) => amp(x.channels[c], f + 40 * i, 0.4, 0.44)));
  for (const [c, f] of [
    [0, HZ.over],
    [1, HZ.room],
  ])
    assert.ok(
      db(open(r, c, f)) < db(open(alone, c, f)) - 10,
      `channel ${c}: ${db(open(r, c, f)).toFixed(1)} against ${db(open(alone, c, f)).toFixed(1)}`,
    );
});

test('view swaps the sides, damp shortens the kick alone', () => {
  const a = hit([on(36, 1)], { close: -40, room: -40 });
  const d = hit([on(36, 1)], { close: -40, room: -40, view: 1 });
  assert.deepEqual(a.channels[0], d.channels[1]);
  const tail = (p, damp) => db(rms(hit([on(p, 1)], { damp }).channels[0], 0.5, 0.7));
  assert.ok(tail(36, 80) < tail(36, 0) - 20, 'the kick');
  assert.ok(Math.abs(tail(46, 80) - tail(46, 0)) < 0.01, 'not the hat');
});

test('crush evens the room without lifting it', () => {
  const beat = Array.from({ length: 8 }, (_, i) => on(36, i % 2 ? 0.35 : 1, 0.25 * i));
  const swing = (crush) => {
    const r = hit(beat, { close: -40, over: -40, room: 12, crush, damp: 60 }, { secs: 2 });
    const [loud, soft] = [0, 0.25].map((t) => db(rms(r.channels[1], t + PRE, t + 0.1)));
    return loud - soft;
  };
  assert.ok(
    swing(100) < swing(0) - 4,
    `loud against soft: ${swing(0).toFixed(1)} dB open, ${swing(100).toFixed(1)} crushed`,
  );
});

test('a render repeats exactly, across the block a note lands in, and the seed changes the strokes', () => {
  const ev = Array.from({ length: 12 }, (_, i) => on(i % 3 ? 36 : 46, 0.4 + 0.05 * i, 0.1307 * i));
  const [a, b, c] = [1, 1, 2].map((seed) => hit(ev, { crush: 40 }, { seed }));
  assert.deepEqual(a.channels, b.channels);
  assert.notDeepEqual(a.channels, c.channels);
  assert.ok(a.channels.every((x) => x.every(Number.isFinite)));
});

test('with no kit file it is silent', () => {
  const r = hit([on(36, 1)], {}, { kit: null });
  assert.ok(r.channels.every((x) => x.every((v) => v === 0)));
});

test("Shop Kit's map, levels and recipe name the same pieces, and every file is pinned", () => {
  const made = RECIPE.pieces.map((p) => p.id).sort();
  assert.deepEqual([...PIECES].sort(), made);
  assert.deepEqual(Object.keys(LEVEL_OF).sort(), made);
  assert.deepEqual(Object.keys(KIT_OPTIONS.offset).sort(), made);
  assert.deepEqual([...new Set(NOTE_MAP.map(([, p]) => p))].sort(), made);
  const files = stemFiles(RECIPE);
  assert.equal(new Set(files).size, files.length, 'no file twice');
  assert.deepEqual(Object.keys(RECIPE.files).sort(), [...files].sort());
  assert.ok(Object.values(RECIPE.files).every((h) => /^[0-9a-f]{64}$/.test(h)));
});

// ---- the room, which the host can't hear in the voice (stemkit.js)
const ROOM_ONLY = { close: -40, over: -40, room: 0 };
test('with only the room up, a stroke rings on after its note ends, as it does while the note is held', () => {
  const short = hit([on(36, 1), off(36, 0.05)], ROOM_ONLY, { secs: 1 });
  const held = hit([on(36, 1)], ROOM_ONLY, { secs: 1 });
  const at = (r, t) => db(rms(r.channels[1], t, t + 0.05));
  for (const t of [0.2, 0.4, 0.6, 0.7]) {
    const [a, b] = [at(short, t), at(held, t)];
    assert.ok(b > -80 && Math.abs(a - b) < 0.01, `${t} s: ${a.toFixed(1)} dB against ${b.toFixed(1)} held`);
  }
  assert.equal(short.core.cur.live(), 0, 'and its voice is free once the recording ends');
});

test('every drum kit of ours is known by its id, so Arrange never adds a second drum part to a beat', () => {
  for (const d of listDevices().filter((x) => x.kind === 'instrument' && /^core\./.test(x.id)))
    assert.equal(isDrumDevice(d.id), d.cat === 'drums', d.id);
  const instrument = { device: 'core.shopkit', params: {} };
  const notes = [0, 1, 2, 3].map((t) => ({ id: `n${t}`, p: t % 2 ? 38 : 36, t, d: 0.25, v: 0.8 }));
  const clips = [{ id: 'c1', kind: 'notes', start: 0, length: 8, notes }];
  const beat = { id: 't1', name: 'Shop', kind: 'instrument', instrument, clips };
  const r = planArrangement({ ...createProject(), tracks: [beat] }, { track: 't1', clip: 'c1' });
  assert.equal(r.kind, 'drums');
  assert.ok(!r.tracks.some((t) => t.part === 'drums'));
});
