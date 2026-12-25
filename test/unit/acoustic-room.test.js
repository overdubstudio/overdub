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
  ACOUSTIC_PINS_BY_METER,
  ACOUSTIC_EQ,
  acousticPins,
  ACOUSTIC_PANS,
  planAcousticSource,
  planAcousticVoice,
} from '../../app/src/core/liveroom/guitar/acoustic.js';
import { voiceOn, splitFor } from '../../app/src/ui/liveroom/guitar/voice-plans.js';
import { isGuitarRoom } from '../../app/src/core/liveroom/guitar/setup.js';
import { rigOf } from '../../app/src/core/liveroom/guitar/rig.js';
import { GUIDE, GUIDE_ID, grooveOfBeat, jamOps, beatOps } from '../../app/src/core/liveroom/guitar/beats.js';
import {
  guideFor,
  GUIDES,
  FRONT_BEATS,
  FRONT_IDS,
  frontBeat,
  countPulse,
  countSticks,
  countAt,
} from '../../app/src/core/liveroom/guitar/guides.js';
import { planPlace } from '../../app/src/core/liveroom/plans.js';
import {
  planMeter,
  METERS,
  meterName,
  rowsOf,
  riserOf,
  stepped,
} from '../../app/src/core/liveroom/guitar/beats-grid.js';
import { getGroove, library } from '../../app/src/core/grooves.js';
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
    // (a bar's sixteenths, twelve of them: in 3/4 a beat every four, in 6/8 an eighth every two)
    assert.deepEqual(grid(w), ['Hat 100010001000', 'Snare 000010001000', 'Kick 200000000000']);
    assert.deepEqual(grid(s), ['Hat 101010101010', 'Snare 000000200000', 'Kick 200000000000']);
    // (so a click lands on the sixteenth it's drawn at, on every one of them)
    for (const g of [w, s])
      for (let k = 1; k < 12; k++) {
        const kick = stepped(g, 'kick', k).filter((x) => x.row === 'kick');
        assert.deepEqual(
          kick.map((x) => x.t),
          [0, k / 4],
        );
      }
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
  test('round 4/4, 3/4, 6/8, one project.set each (in the front room, the riser’s cards with it)', () => {
    const store = room();
    const seen = [];
    for (let i = 0; i < METERS.length; i++) {
      const pl = planMeter(store.get(), 'next');
      assert.equal(pl.ops.length, 2);
      assert.equal(pl.ops[0].type, 'project.set');
      assert.equal(pl.ops[1].type, 'room.set');
      assert.ok(pl.cards);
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

// a bar of a beat as "t:piece", the pieces by letter (K kick, S snare, W the brush swirl, P the hat's foot, R ride, h hat)
const LETTER = { 36: 'K', 38: 'S', 33: 'W', 44: 'P', 51: 'R', 42: 'h' };
const bar = (p, beat) =>
  jamOps(p, { beat, from: 0, bars: 1 })
    .ops[0].clip.notes.map((n) => `${Math.round(n.t * 2) / 2}:${LETTER[n.p] || n.p}`)
    .join(' ');

describe('the front room’s cards in each meter', () => {
  test('3/4 and 6/8 have cards of their own, house beats in their meter, not in the book', () => {
    assert.deepEqual(Object.keys(ACOUSTIC_PINS_BY_METER), ['4/4', '3/4', '6/8']);
    assert.equal(ACOUSTIC_PINS_BY_METER['4/4'], ACOUSTIC_PINS, '4/4 keeps today’s cards');
    assert.equal(acousticPins([3, 4]), ACOUSTIC_PINS_BY_METER['3/4']);
    assert.equal(acousticPins('6/8'), ACOUSTIC_PINS_BY_METER['6/8']);
    assert.equal(acousticPins([5, 4]), null);
    const ids = new Set();
    for (const [k, pins] of Object.entries(ACOUSTIC_PINS_BY_METER)) {
      assert.equal(pins[0].groove, GUIDE_ID, `${k}: the guide first`);
      assert.equal(pins[0].id, 'p1');
      for (const x of pins.slice(1)) {
        assert.ok(!ids.has(x.id), `${x.id}: a pin id of one meter only`);
        ids.add(x.id);
      }
      if (k === '4/4') continue;
      assert.deepEqual(
        pins.slice(1).map((x) => x.groove),
        [...FRONT_IDS[k]],
      );
      for (const x of pins.slice(1)) {
        const g = frontBeat(x.groove);
        assert.ok(g, x.groove);
        assert.equal(meterName(g.meter), k, `${x.groove} is written in ${k}`);
        assert.equal(g.length, 3, 'a bar');
        assert.equal(getGroove(x.groove), null, 'not in the book');
        assert.ok(x.name.length <= 24);
      }
    }
    assert.equal(Object.keys(FRONT_BEATS).length, 6);
    assert.ok(!library().styles.some((s) => s.id === 'front'), 'the library has no style of the front room’s id');
  });
  test('each card plays its pattern in its meter, the kick on the 1', () => {
    const w = room([3, 4]).get(),
      e = room([6, 8]).get();
    assert.equal(bar(w, 'front/brush-waltz'), '0:K 1:P 1:W 2:P 2:W', 'boom-swish-swish');
    assert.equal(bar(w, 'front/jazz-waltz'), '0:R 0:K 1:R 1:P 1:K 1.5:R 2:R 2:K 2.5:S', 'ding, ding-da, ding');
    assert.equal(bar(w, 'front/kick-on-one'), '0:K 2:P');
    assert.equal(
      bar(e, 'front/6-8-ballad'),
      '0:W 0:K 0.5:W 1:W 1.5:W 1.5:S 2:W 2.5:W',
      'kick 1, snare 4, the eighths swirled',
    );
    assert.equal(bar(e, 'front/6-8-shuffle'), '0:K 0:h 1:h 1.5:h 1.5:S 2.5:h 2.5:K', 'long-short, the kick into the 1');
    assert.equal(bar(e, 'front/6-8-sparse'), '0:K 1.5:W 1.5:P');
    // the jazz waltz's kick feathered, under every hit of the others
    const jz = jamOps(w, { beat: 'front/jazz-waltz', from: 0, bars: 1 }).ops[0].clip.notes;
    assert.ok(jz.filter((n) => n.p === 36).every((n) => n.v <= 0.35));
    // two bars: the second starts on the kick, never across the bar line
    for (const [p, ids] of [
      [w, FRONT_IDS['3/4']],
      [e, FRONT_IDS['6/8']],
    ]) {
      for (const id of ids) {
        const n = jamOps(p, { beat: id, from: 0, bars: 2 }).ops[0].clip.notes;
        assert.ok(
          n.some((x) => x.p === 36 && Math.abs(x.t - 3) < 0.03),
          `${id}: bar 2 on the kick`,
        );
        assert.ok(n.every((x) => x.t < 6));
      }
    }
  });
  test('the same twice, and a part’s drums from a card are the card', () => {
    const store = room([6, 8]);
    store.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: 12 } }], {
      by: 'you',
    });
    const a = beatOps(store.get(), { section: 's_v', beat: 'front/6-8-ballad' }),
      b = beatOps(store.get(), { section: 's_v', beat: 'front/6-8-ballad' });
    assert.ok(!a.error);
    assert.deepEqual(a.ops, b.ops);
    const clip = a.ops.find((o) => o.type === 'clip.add').clip;
    // (humanised a few ms: to the nearest eighth)
    const ks = clip.notes
      .filter((n) => n.p === 36 || n.p === 38)
      .map((n) => `${Math.round(n.t * 2) / 2}:${LETTER[n.p]}`);
    assert.equal(ks.join(' '), '0:K 1.5:S 3:K 4.5:S 6:K 7.5:S 9:K 10.5:S');
  });
});

describe('the meter swaps the front room’s cards, one step by you', () => {
  test('4/4 to 3/4 to 6/8: the meter’s cards, the riser’s beat on the card in its place; one undo each', () => {
    const store = room();
    assert.ok(store.dispatch([{ type: 'room.set', patch: { beat: 'pin:p3' } }], { by: 'you' }).ok);
    const song = () => JSON.stringify({ ...store.get(), meta: null });
    const before = song();
    const n0 = store.history.length;
    const pl = planMeter(store.get(), '3/4');
    assert.ok(store.dispatch(pl.ops, { by: 'you', label: pl.label }).ok);
    let p = store.get();
    assert.equal(store.history.length, n0 + 1, 'one step');
    assert.equal(store.history.at(-1).label, 'Meter 3/4');
    assert.deepEqual(p.meter, [3, 4]);
    assert.deepEqual(
      p.room.pins.map((x) => x.groove),
      ACOUSTIC_PINS_BY_METER['3/4'].map((x) => x.groove),
    );
    assert.equal(p.room.beat, 'pin:p7', 'the third card: the jazz waltz');
    assert.deepEqual(
      riserOf(p).map((c) => c.name),
      ['Guide', 'Brush waltz', 'Jazz waltz', 'Kick on one'],
    );
    store.undo();
    assert.equal(song(), before, 'undo puts the meter, the cards and the beat back');
    store.redo();
    const p2 = planMeter(store.get(), 'next');
    assert.ok(store.dispatch(p2.ops, { by: 'you', label: p2.label }).ok);
    p = store.get();
    assert.deepEqual(p.meter, [6, 8]);
    assert.deepEqual(
      p.room.pins.map((x) => x.name),
      ['Guide', 'Ballad', 'Shuffle', 'Sparse'],
    );
    assert.equal(p.room.beat, 'pin:p10');
    // back to 4/4: today’s cards as they were
    const p3 = planMeter(store.get(), '4/4');
    assert.ok(store.dispatch(p3.ops, { by: 'you' }).ok);
    assert.deepEqual(
      store.get().room.pins,
      ACOUSTIC_PINS.map((x) => ({ ...x })),
    );
    assert.equal(store.get().room.beat, 'pin:p3');
  });
  test('the beat on the fifth card of 4/4 goes to the guide in 3/4; the guide stays the guide', () => {
    const store = room();
    store.dispatch([{ type: 'room.set', patch: { beat: 'pin:p5' } }], { by: 'you' });
    store.dispatch(planMeter(store.get(), '3/4').ops, { by: 'you' });
    assert.equal(store.get().room.beat, GUIDE_ID);
    const s2 = room();
    const pl = planMeter(s2.get(), '6/8');
    assert.ok(!('beat' in pl.ops[1].patch), 'on the guide: nothing to move');
  });
  test('a riser you changed keeps your cards; the club’s riser never changes with the meter', () => {
    const store = room();
    const mine = [...ACOUSTIC_PINS.map((x) => ({ ...x })).slice(0, 4), { id: 'p6', groove: 'rock/straight-eighths' }];
    store.dispatch([{ type: 'room.set', patch: { pins: mine } }], { by: 'you' });
    const pl = planMeter(store.get(), '3/4');
    assert.equal(pl.ops.length, 1);
    assert.ok(!pl.cards);
    const club = createStore(createProject());
    const cp = planPlace(club.get(), { place: 'metal' });
    assert.ok(club.dispatch(cp.ops, { by: 'you' }).ok);
    const cm = planMeter(club.get(), '6/8');
    assert.equal(cm.ops.length, 1);
    assert.equal(cm.ops[0].type, 'project.set');
  });
});

describe('the count-in in the front room', () => {
  test('6/8 counts two dotted-quarter sticks a bar; 3/4 three; 4/4 four; the club as it was', () => {
    assert.equal(countPulse(room([6, 8]).get()), 1.5);
    assert.equal(countSticks(room([6, 8]).get()), 2);
    assert.equal(countPulse(room([3, 4]).get()), 1);
    assert.equal(countSticks(room([3, 4]).get()), 3);
    assert.equal(countSticks(room().get()), 4);
    const club = createStore(createProject());
    club.dispatch(planPlace(club.get(), { place: 'metal' }).ops, { by: 'you' });
    club.dispatch([{ type: 'project.set', patch: { meter: [6, 8] } }], { by: 'you' });
    assert.equal(countPulse(club.get()), 1, 'nothing electric moves');
    assert.equal(countSticks(club.get()), 3);
    assert.equal(countPulse(createProject({ meter: [6, 8] })), 1, 'no room: the studio’s count');
  });
  test('the count’s numeral is one a stick: 6/8 says 1 2 a bar, never a 3, and nothing outside the count', () => {
    const at = (k, bpb, step = 0.5) => {
      const out = [];
      for (let b = k.from - 0.5; b < k.from + k.beats + 0.5; b += step) out.push(countAt(b, k, bpb)?.n ?? '-');
      return out.join('');
    };
    // a bar of 6/8 (3 beats), its sticks at 0 and 1.5: the numeral changes with them
    assert.equal(at({ from: 0, beats: 3, pulse: 1.5 }, 3), '-111222-');
    // two bars of it
    assert.deepEqual(
      [0, 1.5, 3, 4.5, 6].map((b) => countAt(b, { from: 0, beats: 6, pulse: 1.5 }, 3)?.n ?? null),
      [1, 2, 1, 2, null],
    );
    // 3/4 and 4/4: a beat apart, as before
    assert.deepEqual(
      [0, 1, 2, 3].map((b) => countAt(b, { from: 0, beats: 3, pulse: 1 }, 3)?.n ?? null),
      [1, 2, 3, null],
    );
    assert.deepEqual(
      [4, 5, 6, 7].map((b) => countAt(b, { from: 4, beats: 4 }, 4)?.n),
      [1, 2, 3, 4],
    );
    assert.equal(
      countAt(1, { from: 0, beats: 3, pulse: 1.5 }, 3)?.n,
      1,
      'beat 1 of a 6/8 count: still the first stick',
    );
    assert.equal(countAt(-0.1, { from: 0, beats: 3, pulse: 1.5 }, 3), null);
    assert.equal(countAt(0, null, 3), null);
  });
});
describe('the front room’s setup, all of it together', () => {
  test('a song in 3/4 with a take walks in with the 3/4 cards, and keeps its meter', () => {
    const store = createStore(createProject());
    const r = store.dispatch(
      [
        { type: 'project.set', patch: { meter: [3, 4] } },
        { type: 'asset.add', asset: { id: 'a_w001', kind: 'audio', name: 'g', sr: 48000, channels: 1, duration: 4 } },
        { type: 'track.add', ref: 't', track: { name: 'Take', kind: 'audio' } },
        { type: 'clip.add', track: '$t', clip: { kind: 'audio', asset: 'a_w001', start: 0, length: 6 } },
      ],
      { by: 'you' },
    );
    assert.ok(r.ok, r.error);
    const plan = planAcousticRoom(store.get(), {});
    assert.ok(store.dispatch(plan.ops, { by: 'you' }).ok);
    const p = store.get();
    assert.deepEqual(p.meter, [3, 4]);
    assert.deepEqual(
      p.room.pins.map((x) => x.id),
      ACOUSTIC_PINS_BY_METER['3/4'].map((x) => x.id),
    );
  });
  test('the pans, the cards, the pickup and the voice: each its own step, and each undone exactly', () => {
    const store = room();
    const tr = store.get().room.tracks;
    const pan = (id) => store.get().tracks.find((t) => t.id === id).pan;
    assert.equal(pan(tr.guitarR), ACOUSTIC_PANS.guitarR);
    const meter = planMeter(store.get(), '6/8');
    assert.ok(meter.cards);
    assert.ok(store.dispatch(meter.ops, { by: 'you' }).ok);
    const src = planAcousticSource(store.get(), 'pickup');
    assert.ok(store.dispatch(src.ops, { by: 'you' }).ok);
    const bare = (q) => JSON.stringify({ ...q, meta: null });
    const before = bare(store.get());
    const voice = planAcousticVoice(store.get(), 'with');
    assert.ok(store.dispatch(voice.ops, { by: 'you' }).ok);
    const p = store.get();
    assert.equal(p.room.voice, 'with');
    assert.equal(p.room.source, 'pickup');
    assert.deepEqual(
      p.room.pins.map((x) => x.id),
      ACOUSTIC_PINS_BY_METER['6/8'].map((x) => x.id),
    );
    assert.equal(pan(tr.guitarR), ACOUSTIC_PANS.guitarR, 'the pickup keeps the double’s pan');
    assert.equal(p.room.managed[tr.guitarR].pan, ACOUSTIC_PANS.guitarR);
    // (the voice builder's keeper reads what the setup wrote: on, and the split's tracks)
    assert.ok(voiceOn(p));
    assert.deepEqual(splitFor(p, tr.guitarL), {
      1: { track: p.room.tracks.voice, mic: true, monitor: false },
      2: { track: tr.guitarL, lead: true },
    });
    store.undo();
    assert.equal(bare(store.get()), before);
  });
});
