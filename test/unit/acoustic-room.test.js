// The front room, the guitar room's acoustic place (core/liveroom/guitar/acoustic.js; docs/ARCHITECTURE.md "The guitar
// room"): its setup as one step by you, no amp on the guitars, the brushes; the guide in the song's meter
// (core/liveroom/guitar/guides.js) and the drummer's bars cut at the bar line; the meter from the drummer's plate
// (beats-grid.js planMeter).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { PLACE_IDS, NAMES, FINISHES } from '../../app/src/core/liveroom/model.js';
import {
  planAcousticRoom,
  acousticSetup,
  isAcousticRoom,
  FRONT_ROOM,
  ACOUSTIC_DB,
  DRUMS_DB,
  ACOUSTIC_PINS,
  ACOUSTIC_EQ,
} from '../../app/src/core/liveroom/guitar/acoustic.js';
import { isGuitarRoom } from '../../app/src/core/liveroom/guitar/setup.js';
import { rigOf } from '../../app/src/core/liveroom/guitar/rig.js';
import { GUIDE, GUIDE_ID, grooveOfBeat, jamOps, beatOps } from '../../app/src/core/liveroom/guitar/beats.js';
import { guideFor, GUIDES } from '../../app/src/core/liveroom/guitar/guides.js';
import { planMeter, METERS, meterName, rowsOf, riserOf } from '../../app/src/core/liveroom/guitar/beats-grid.js';
import { getGroove } from '../../app/src/core/grooves.js';
import '../../app/src/devices/builtin/index.js';

const NAME = { 36: 'K', 38: 'S', 42: 'h' };
// a bar's kick and snare as "t:K t:S ..."
const shape = (notes) =>
  notes
    .filter((n) => n.p === 36 || n.p === 38)
    .map((n) => `${Math.round(n.t * 100) / 100}:${NAME[n.p]}`)
    .join(' ');
function room(meter = null) {
  const store = createStore(createProject());
  const plan = planAcousticRoom(store.get(), {});
  const r = store.dispatch(plan.ops, { by: 'you', label: plan.label, reason: plan.reason });
  assert.ok(r.ok, r.error);
  if (meter) assert.ok(store.dispatch([{ type: 'project.set', patch: { meter } }], { by: 'you' }).ok);
  return store;
}

describe('the front room’s setup', () => {
  test('a new place id, named in a sentence, with the kitchen’s finishes', () => {
    assert.ok(PLACE_IDS.includes('acoustic'));
    assert.equal(NAMES.place.acoustic, 'the front room');
    assert.deepEqual([...FINISHES.acoustic], ['bare', 'warm', 'close']);
  });
  test('one step by you: two guitars on the board with no amp, the brushes, the guide and its cards', () => {
    const store = room();
    const p = store.get();
    assert.equal(store.history.length, 1);
    assert.equal(store.history[0].by, 'you');
    assert.equal(store.history[0].label, 'Into the front room');
    assert.ok(isAcousticRoom(p) && !isGuitarRoom(p));
    assert.equal(p.room.place, 'acoustic');
    assert.equal(p.room.rig, undefined, 'no amp, so no rig');
    assert.equal(p.room.finish, 'bare');
    assert.equal(p.room.beat, GUIDE_ID);
    assert.deepEqual(
      p.room.pins.map((x) => x.groove),
      ACOUSTIC_PINS.map((x) => x.groove),
    );
    assert.deepEqual(p.room.stack, { id: FRONT_ROOM.id, name: FRONT_ROOM.name });
    assert.equal(p.tempo, 92);
    assert.deepEqual(p.meter, [4, 4]);
    const R = rigOf(p);
    assert.equal(R.amp, null);
    assert.equal(R.tracks.length, 2);
    assert.ok(R.same);
    assert.deepEqual(
      R.board.map((s) => s.device),
      FRONT_ROOM.chain.map((l) => l.device),
    );
    for (const id of R.tracks) {
      const t = p.tracks.find((x) => x.id === id);
      assert.equal(t.gain, ACOUSTIC_DB);
      assert.ok(!t.inserts.some((fx) => /^(amp|cab)\.|^core\.(stack|cab)$/.test(fx.device)), 'no amp, no cab');
      const eq = t.inserts.at(-1);
      assert.equal(eq.device, 'core.eq8');
      assert.equal(eq.params.b1_freq, ACOUSTIC_EQ.b1_freq);
    }
    const drums = p.tracks.find((t) => t.id === p.room.tracks.drums);
    assert.equal(drums.instrument.device, 'core.brushkit');
    assert.equal(drums.gain, DRUMS_DB);
    assert.ok(!p.tracks.some((t) => /bass/i.test(t.name)));
    assert.deepEqual(
      p.master.inserts.map((x) => x.device),
      ['core.comp', 'core.limiter'],
    );
    // undone exactly
    store.undo();
    assert.equal(store.get().room, undefined);
    assert.equal(store.get().tracks.length, 0);
  });
  test('the setup is the same twice, and every card’s groove exists', () => {
    assert.deepEqual(acousticSetup(), acousticSetup());
    for (const pin of ACOUSTIC_PINS) assert.ok(pin.groove === GUIDE_ID || getGroove(pin.groove), pin.groove);
  });
});

describe('the guide in the song’s meter', () => {
  test('4/4 is the guide it always was; 3/4 a waltz; 6/8 two threes', () => {
    assert.equal(guideFor([4, 4]), null);
    assert.equal(grooveOfBeat(room().get(), GUIDE_ID), GUIDE);
    const w = guideFor([3, 4]),
      s = guideFor([6, 8]);
    assert.equal(w.id, GUIDE_ID);
    assert.deepEqual(w.meter, [3, 4]);
    assert.equal(w.length, 3);
    assert.equal(s.length, 3);
    assert.deepEqual(Object.keys(GUIDES), ['3/4', '6/8']);
    const grid = (g) => rowsOf(g).map((r) => `${r.label} ${r.cells.join('')}`);
    // (16 steps over the bar: in 3/4 a beat is every 5 and a third steps, so 0, 5, 11)
    assert.deepEqual(grid(w), ['Hat 1000010000010000', 'Snare 0000010000010000', 'Kick 2000000000000000']);
    // (in 6/8 the eighths fall on steps 0, 3, 5, 8, 11, 13)
    assert.deepEqual(grid(s), ['Hat 1001010010010100', 'Snare 0000000020000000', 'Kick 2000000000000000']);
    assert.equal(grooveOfBeat(room([3, 4]).get(), GUIDE_ID), w);
    assert.equal(grooveOfBeat(room([3, 4]).get(), 'pin:p1'), w, 'the riser’s Guide card is the guide');
    assert.equal(riserOf(room([6, 8]).get())[0].g, s);
  });
  test('two bars of 3/4: the kick on each 1, never across the bar line', () => {
    const p = room([3, 4]).get();
    const guide = jamOps(p, { from: 0, bars: 2 }).ops[0].clip;
    assert.equal(guide.length, 6);
    assert.equal(shape(guide.notes), '0:K 1:S 2:S 3:K 4:S 5:S');
    // a 4/4 card in 3/4: the top of each of its bars, cut at the song's bar line
    const eighths = jamOps(p, { beat: 'pin:p2', from: 0, bars: 2 }).ops[0].clip.notes;
    assert.ok(eighths.every((n) => n.t < 6));
    assert.ok(
      eighths.some((n) => n.p === 36 && Math.abs(n.t - 3) < 0.02),
      'the second bar starts on a kick',
    );
    assert.ok(!eighths.some((n) => n.p === 38 && Math.abs(n.t - 3) < 0.02), 'not on a snare');
  });
  test('6/8: the kick on the 1, the snare on the 4, hats on the eighths', () => {
    const p = room([6, 8]).get();
    const notes = jamOps(p, { from: 0, bars: 2 }).ops[0].clip.notes;
    assert.equal(shape(notes), '0:K 1.5:S 3:K 4.5:S');
    assert.equal(notes.filter((n) => n.p === 42).length, 12);
  });
  test('4/4 is untouched: the club’s guide as it was', () => {
    const p = room().get();
    assert.equal(shape(jamOps(p, { from: 0, bars: 2 }).ops[0].clip.notes), '0:K 1:S 2:K 3:S 4:K 5:S 6:K 7:S');
  });
  test('a part’s drums in 3/4 are the waltz, the same twice', () => {
    const store = room([3, 4]);
    store.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: 12 } }], {
      by: 'you',
    });
    const a = beatOps(store.get(), { section: 's_v' }),
      b = beatOps(store.get(), { section: 's_v' });
    assert.deepEqual(a.ops, b.ops);
    const clip = a.ops.find((o) => o.type === 'clip.add').clip;
    assert.equal(clip.length, 12);
    assert.equal(shape(clip.notes), '0:K 1:S 2:S 3:K 4:S 5:S 6:K 7:S 8:S 9:K 10:S 11:S');
  });
});

describe('the meter from the drummer’s plate', () => {
  test('round 4/4, 3/4, 6/8, one project.set each', () => {
    const store = room();
    const seen = [];
    for (let i = 0; i < METERS.length; i++) {
      const pl = planMeter(store.get(), 'next');
      assert.equal(pl.ops.length, 1);
      assert.equal(pl.ops[0].type, 'project.set');
      assert.ok(store.dispatch(pl.ops, { by: 'you', label: pl.label }).ok);
      seen.push(meterName(store.get().meter));
    }
    assert.deepEqual(seen, ['3/4', '6/8', '4/4']);
    assert.deepEqual(planMeter(store.get(), '3/4').ops[0].patch, { meter: [3, 4] });
    assert.equal(planMeter(store.get(), '4/4').ops.length, 0);
    assert.ok(planMeter(store.get(), '5/0').error);
  });
  test('refused once there’s a part or a take: their bars were laid out in the meter they have', () => {
    const store = room();
    store.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: 16 } }], {
      by: 'you',
    });
    const pl = planMeter(store.get(), '3/4');
    assert.equal(pl.ops.length, 0);
    assert.match(pl.error, /first part/);
  });
});
