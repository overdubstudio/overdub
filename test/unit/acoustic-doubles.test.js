// Doubles in the front room (core/liveroom/guitar/acoustic.js ACOUSTIC_PANS; core/liveroom/double.js, the pan lane;
// core/liveroom/tight.js, the pair measured in the song's meter; ui/liveroom/guitar/takes-lines.js, the offer;
// video/cut.js, the split): two takes of a part, Guitar L and Guitar R, wide but not hard.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { planAcousticRoom, ACOUSTIC_PANS } from '../../app/src/core/liveroom/guitar/acoustic.js';
import { planGuitarRoom } from '../../app/src/core/liveroom/guitar/setup.js';
import { planPans, panLaneOps, planDouble } from '../../app/src/core/liveroom/double.js';
import { measurePair } from '../../app/src/core/liveroom/tight.js';
import { planTakeIn } from '../../app/src/ui/liveroom/guitar/parts-plans.js';
import { lineOf } from '../../app/src/ui/liveroom/guitar/takes-lines.js';
import { cutOf } from '../../app/src/video/cut.js';
import '../../app/src/devices/builtin/index.js';

const strip = (p) => JSON.stringify({ ...p, meta: null });
// a room with two parts (Verse, Chorus: four bars of 3/4 each) and Guitar L on both; Guitar R on the parts named
function song({ electric = false, doubled = ['s1'] } = {}) {
  const store = createStore(createProject({ tempo: 92 }));
  const plan = electric ? planGuitarRoom(store.get(), {}) : planAcousticRoom(store.get(), {});
  assert.ok(store.dispatch(plan.ops, { by: 'you' }).ok);
  assert.ok(store.dispatch([{ type: 'project.set', patch: { meter: [3, 4] } }], { by: 'you' }).ok);
  const p = store.get();
  const gl = p.room.tracks.guitarL;
  const gr = p.room.tracks.guitarR;
  const ops = [
    { type: 'section.add', section: { id: 's1', name: 'Verse', start: 0, length: 12 } },
    { type: 'section.add', section: { id: 's2', name: 'Chorus', start: 12, length: 12 } },
    { type: 'asset.add', asset: { id: 'a_l', name: 'L', sr: 48000, duration: 20, channels: 1 } },
    { type: 'asset.add', asset: { id: 'a_r', name: 'R', sr: 48000, duration: 20, channels: 1 } },
    { type: 'clip.add', track: gl, clip: { id: 'c_l1', kind: 'audio', start: 0, length: 12, asset: 'a_l' } },
    {
      type: 'clip.add',
      track: gl,
      clip: { id: 'c_l2', kind: 'audio', start: 12, length: 12, asset: 'a_l', offset: 7.8 },
    },
  ];
  for (const id of doubled) {
    const at = id === 's1' ? 0 : 12;
    ops.push({
      type: 'clip.add',
      track: gr,
      clip: { id: `c_r${id}`, kind: 'audio', start: at, length: 12, asset: 'a_r', offset: at ? 7.8 : 0 },
    });
  }
  assert.ok(store.dispatch(ops, { by: 'you' }).ok);
  return { store, gl, gr };
}
const trackOf = (p, id) => p.tracks.find((t) => t.id === id);

describe('the front room’s pans', () => {
  test('the setup: Guitar R at ACOUSTIC_PANS, Guitar L centred until a part is doubled; the house’s values', () => {
    assert.deepEqual(ACOUSTIC_PANS, { guitarL: -0.7, guitarR: 0.7 });
    const { store, gl, gr } = song({ doubled: [] });
    const p = store.get();
    assert.equal(trackOf(p, gr).pan, ACOUSTIC_PANS.guitarR);
    assert.equal(trackOf(p, gl).pan, 0);
    assert.equal(p.room.managed[gr].pan, ACOUSTIC_PANS.guitarR);
    assert.deepEqual(planPans(p).ops, []);
  });

  test('one part doubled: Guitar L’s lane at the mirror of R over it, centred over the single part; one step, undone exactly', () => {
    const { store, gl } = song({ doubled: ['s1'] });
    const before = strip(store.get());
    const pl = planPans(store.get());
    const lane = pl.ops.find((o) => o.type === 'auto.write');
    assert.ok(lane);
    assert.equal(lane.track, gl);
    assert.deepEqual([...new Set(lane.points.map((x) => x.v))], [ACOUSTIC_PANS.guitarL, 0]);
    assert.equal(lane.points[0].v, ACOUSTIC_PANS.guitarL);
    assert.equal(lane.points.at(-1).v, 0);
    assert.ok(store.dispatch(pl.ops, { by: 'you' }).ok);
    assert.ok(store.undo().ok);
    assert.equal(strip(store.get()), before);
  });

  test('every part doubled: no lane, Guitar L’s own pan at L70', () => {
    const { store, gl } = song({ doubled: ['s1', 's2'] });
    assert.deepEqual(panLaneOps(store.get()), [
      { type: 'track.set', track: gl, patch: { pan: ACOUSTIC_PANS.guitarL } },
    ]);
  });

  test('the club’s pair stays hard: L −1, R 1', () => {
    const { store, gl, gr } = song({ electric: true, doubled: ['s1', 's2'] });
    assert.equal(trackOf(store.get(), gr).pan, 1);
    assert.deepEqual(panLaneOps(store.get()), [{ type: 'track.set', track: gl, patch: { pan: -1 } }]);
  });

  test('Guitar R moved on the fader: the house keeps its own width, and the stage’s set-up puts R back there', () => {
    const { store, gl, gr } = song({ doubled: ['s1', 's2'] });
    assert.ok(store.dispatch([{ type: 'track.set', track: gr, patch: { pan: 0.2 } }], { by: 'you' }).ok);
    assert.deepEqual(panLaneOps(store.get()), [
      { type: 'track.set', track: gl, patch: { pan: ACOUSTIC_PANS.guitarL } },
    ]);
    const d = planDouble(store.get(), { section: 's1' });
    assert.ok(d.ops.some((o) => o.type === 'track.set' && o.track === gr && o.patch.pan === ACOUSTIC_PANS.guitarR));
  });
});

describe('the double’s take', () => {
  test('a take on Guitar R in the front room is the double in History', () => {
    const { store, gr } = song({ doubled: ['s1'] });
    const pl = planTakeIn(store.get(), { track: gr, clip: 'c_rs1', from: 0, section: 's1' });
    assert.equal(pl.label, 'Verse, the double');
    const club = song({ electric: true, doubled: ['s1'] });
    assert.equal(
      planTakeIn(club.store.get(), { track: club.gr, clip: 'c_rs1', from: 0, section: 's1' }).label,
      'Verse, the other side',
    );
  });

  test('the offer and the kept double, in the engineer’s words', () => {
    assert.equal(
      lineOf('gtake.double', { part: 'Verse', n: 1 }),
      'Kept: Verse has 1 take on Guitar L. Double it on Guitar R (D)?',
    );
    assert.match(
      lineOf('gtake.double', { part: 'Verse', n: 2, doubled: true }),
      /^Kept: Verse has 2 takes on Guitar L, .*Its double on Guitar R stays\.$/,
    );
    assert.equal(lineOf('gtake.doubled', { part: 'Verse', wide: 70 }), 'Kept. Verse is doubled, panned L70 and R70.');
    assert.equal(
      lineOf('gtake.pair', { verdict: 'fine', ms: 14, front: true }),
      'The double is in: within 14 ms of Guitar L. Keep it?',
    );
    assert.equal(
      lineOf('gtake.pair', { verdict: 'fine', ms: 14 }),
      'The other side is in: within 14 ms of your left. Keep it?',
    );
  });
});

describe('the pair measured in 3/4', () => {
  // strums on every beat (a short burst, seeded), the right a few ms behind and bar 3 of six well behind
  const SR = 48000;
  const BPM = 92;
  function strums(late = () => 0) {
    const spb = 60 / BPM;
    const x = new Float32Array(Math.round((18 * spb + 1) * SR));
    let s = 7;
    const r = () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648 - 0.5;
    };
    for (let b = 0; b < 18; b++) {
      const at = Math.round((b * spb + late(b) / 1000) * SR);
      for (let i = 0; i < SR * 0.25 && at + i < x.length; i++) x[at + i] += 0.5 * r() * Math.exp(-i / (SR * 0.03));
    }
    return x;
  }
  test('bpb 3 names the bar in threes', () => {
    const left = strums();
    const right = strums((b) => (Math.floor(b / 3) === 2 ? 45 : 4));
    const m = measurePair(left, right, { sr: SR, tempo: BPM, start: 0, bars: 6, grid: 4, place: 'acoustic', bpb: 3 });
    assert.equal(m.perBar.length, 6);
    assert.equal(m.verdict, 'bar');
    assert.equal(m.worst.bar, 3);
    assert.equal(m.worst.dir, 'late');
  });
  test('4/4 as it was: bpb defaults to 4', () => {
    const left = strums();
    const a = measurePair(
      left,
      strums(() => 4),
      { sr: SR, tempo: BPM, start: 0, bars: 4, grid: 4 },
    );
    const b = measurePair(
      left,
      strums(() => 4),
      { sr: SR, tempo: BPM, start: 0, bars: 4, grid: 4, bpb: 4 },
    );
    assert.deepEqual(a, b);
  });
});

describe('the cut', () => {
  test('a doubled part is a split, Guitar L then Guitar R; a single part one shot', () => {
    const { store, gl, gr } = song({ doubled: ['s1'] });
    const footage = { a_l: { id: 'f_l', at: 0.2, seconds: 30 }, a_r: { id: 'f_r', at: 0.1, seconds: 30 } };
    const c = cutOf(store.get(), (a) => footage[a] || null);
    const spb = 60 / 92;
    const split = c.segments.find((s) => s.layout === 'split');
    assert.ok(split);
    assert.deepEqual(split.shots, ['c_l1', 'c_rs1']);
    assert.ok(split.from < 0.01 && Math.abs(split.to - 12 * spb) < 0.01);
    const one = c.segments.find((s) => s.from >= 12 * spb - 0.01 && s.layout === 'one');
    assert.deepEqual(one?.shots, ['c_l2']);
    assert.deepEqual(
      c.shots.filter((s) => split.shots.includes(s.id)).map((s) => [s.track, s.trackName]),
      [
        [gl, 'Guitar L'],
        [gr, 'Guitar R'],
      ],
    );
  });
});
