// The basement and the blues bar as guitar rooms (core/liveroom/guitar/rooms.js; docs/ARCHITECTURE.md "The guitar
// room"): each one step by you on its own amp, kit and cards, undone exactly; which songs the guitar room opens; the
// house's stacks; and a shuffle's bar on twelve steps (core/liveroom/guitar/steps.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { getGroove } from '../../app/src/core/grooves.js';
import { planPlace } from '../../app/src/core/liveroom/plans.js';
import { readRoom } from '../../app/src/core/liveroom/session.js';
import { labelOf } from '../../app/src/core/liveroom/label.js';
import {
  ROOMS,
  GUITAR_PLACES,
  isGuitarPlace,
  houseRack,
  houseStackById,
  planRoom,
} from '../../app/src/core/liveroom/guitar/rooms.js';
import { rigOf } from '../../app/src/core/liveroom/guitar/rig.js';
import { GUIDE_ID, grooveOfBeat, beatOps } from '../../app/src/core/liveroom/guitar/beats.js';
import { rowsOf, miniOf, stepped, shelves } from '../../app/src/core/liveroom/guitar/beats-grid.js';
import { isTriplet, stepsOf, perBeat } from '../../app/src/core/liveroom/guitar/steps.js';
import '../../app/src/devices/builtin/index.js';

const into = (place) => {
  const store = createStore(createProject()),
    before = JSON.stringify(store.get().tracks);
  const pl = planRoom(store.get(), { place });
  const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  assert.ok(r.ok, r.error);
  return { store, p: store.get(), before };
};
const trackOf = (p, role) => p.tracks.find((t) => t.id === p.room.tracks[role]);

describe('the rooms', () => {
  for (const [place, tempo, finish, pan] of [
    ['basement', 172, 'raw', 1],
    ['bluesbar', 96, 'bar', 0.4],
    ['latekitchen', 78, 'warm', 0.6],
  ]) {
    test(`${place}: one step, both guitars on its amp, a drummer and nothing else`, () => {
      const { store, p, before } = into(place),
        D = ROOMS[place];
      assert.equal(store.history.length, 1);
      assert.deepEqual([p.tempo, p.meter, p.room.place, p.room.finish], [tempo, [4, 4], place, finish]);
      assert.equal(p.room.rig, undefined);
      assert.deepEqual(p.room.stack, { id: D.stack.id, name: D.stack.name });
      assert.equal(p.room.beat, GUIDE_ID);
      assert.deepEqual(Object.keys(p.room.tracks).sort(), ['drums', 'guitarL', 'guitarR']);
      assert.equal(p.tracks.length, 3);
      const L = trackOf(p, 'guitarL'),
        R = trackOf(p, 'guitarR');
      const chain = (t) => t.inserts.map((x) => [x.device, x.on !== false]);
      assert.deepEqual(chain(L), [...D.stack.chain.map((x) => [x.device, x.on]), ['core.eq8', true]]);
      assert.deepEqual(chain(L), chain(R));
      assert.deepEqual([L.gain, R.gain, L.pan, R.pan], [D.gain.guitar, D.gain.guitar, 0, pan]);
      assert.equal(trackOf(p, 'drums').instrument.device, 'core.drumroom');
      assert.ok(rigOf(p).amp);
      store.undo();
      assert.equal(JSON.stringify(store.get().tracks), before);
      assert.equal(store.get().room, undefined);
    });
    test(`${place}: every card is a groove, and plays`, () => {
      const { store } = into(place);
      store.dispatch([{ type: 'section.add', section: { id: 's', name: 'Verse', start: 0, length: 16 } }], {
        by: 'you',
      });
      for (const x of store.get().room.pins) {
        assert.ok(grooveOfBeat(store.get(), x.groove), x.groove);
        const r = store.dispatch(beatOps(store.get(), { section: 's', beat: `pin:${x.id}` }).ops, { by: 'you' });
        assert.ok(r.ok, r.error);
        assert.ok(trackOf(store.get(), 'drums').clips[0].notes.length > 8);
      }
    });
    test(`${place}: a take on either side is a take of its part`, () => {
      const { store } = into(place);
      const { guitarL, guitarR } = store.get().room.tracks;
      const clip = { kind: 'audio', start: 0, length: 16, asset: 'a1' };
      const r = store.dispatch(
        [
          { type: 'section.add', section: { id: 's', name: 'Verse', start: 0, length: 16 } },
          { type: 'asset.add', asset: { id: 'a1', name: 'x', sr: 48000, duration: 10, channels: 1 } },
          { type: 'clip.add', track: guitarL, clip },
          { type: 'clip.add', track: guitarR, clip },
        ],
        { by: 'you' },
      );
      assert.ok(r.ok, r.error);
      const { takes } = readRoom(store.get()).cards[0];
      assert.deepEqual([takes.L.length, takes.R.length], [1, 1]);
    });
  }

  test('the guitar room opens its own songs; one from the old stage keeps the old stage', () => {
    assert.deepEqual([...GUITAR_PLACES], ['metal', 'basement', 'bluesbar', 'acoustic', 'latekitchen']);
    for (const place of ['basement', 'bluesbar']) {
      assert.ok(isGuitarPlace(into(place).p.room));
      const old = createStore(createProject());
      old.dispatch(planPlace(old.get(), { place }).ops, { by: 'you' });
      assert.equal(isGuitarPlace(old.get().room), false);
    }
    assert.ok(isGuitarPlace({ place: 'metal' }) && isGuitarPlace({ place: 'acoustic' }));
    assert.ok(isGuitarPlace(into('latekitchen').p.room));
    // (the kitchen table is another room, on its own screen)
    assert.ok(!isGuitarPlace({ place: 'kitchen' }) && !isGuitarPlace(null));
  });

  test('a room with its Guitar L deleted is still the guitar room, saved and loaded', () => {
    for (const place of Object.keys(ROOMS)) {
      const { store, p } = into(place);
      assert.ok(store.dispatch([{ type: 'track.remove', track: p.room.tracks.guitarL }], { by: 'you' }).ok);
      const back = createStore(JSON.parse(JSON.stringify(store.get()))).get();
      assert.equal(back.room.tracks.guitarL, undefined);
      assert.ok(isGuitarPlace(back.room), place);
    }
  });

  test('the tape box: a part with one side in wants its other', () => {
    for (const place of Object.keys(ROOMS)) {
      const { store, p } = into(place);
      const take = (role) => ({
        type: 'clip.add',
        track: p.room.tracks[role],
        clip: { kind: 'audio', asset: `a_${role}`, start: 0, length: 16 },
      });
      const verse = { type: 'section.add', section: { name: 'Verse', start: 0, length: 16 } };
      const r = store.dispatch([verse, take('guitarL')], { by: 'you' });
      assert.ok(r.ok, r.error);
      assert.deepEqual(
        [labelOf(store.get()).note, labelOf(store.get()).finished],
        ['Verse wants its other side.', false],
      );
      store.dispatch([take('guitarR')], { by: 'you' });
      assert.deepEqual([labelOf(store.get()).note, labelOf(store.get()).finished], ['Verse doubled.', true]);
    }
    // (a blues bar song from the old stage has one Guitar: its take is the part)
    const old = createStore(createProject());
    old.dispatch(planPlace(old.get(), { place: 'bluesbar' }).ops, { by: 'you' });
    const clip = { kind: 'audio', asset: 'a_g', start: 0, length: 16 };
    const ops = [
      { type: 'section.add', section: { name: 'Head', start: 0, length: 16 } },
      { type: 'clip.add', track: old.get().room.tracks.guitar, clip },
    ];
    assert.ok(old.dispatch(ops, { by: 'you' }).ok);
    assert.deepEqual([labelOf(old.get()).note, labelOf(old.get()).finished], ['Head in.', true]);
  });

  test('the shop’s house shelf starts with the room’s own amp', () => {
    assert.equal(houseRack('metal')[0], 'house.metal.club');
    assert.equal(houseRack('basement')[0], 'house.basement.room');
    assert.equal(houseRack('bluesbar')[0], 'house.bluesbar.bar');
    assert.equal(new Set(houseRack('bluesbar')).size, 7);
    assert.equal(houseStackById('house.bluesbar.bar').place, 'bluesbar');
    assert.equal(houseStackById('nope'), null);
    assert.equal(shelves('bluesbar')[0].id, 'shuffle');
    assert.equal(shelves('basement')[0].id, 'punk');
    assert.equal(shelves('latekitchen')[0].id, 'neosoul');
    assert.equal(shelves()[0].id, 'modernmetal');
  });
});

describe('a shuffle on twelve steps', () => {
  const shuffle = getGroove('shuffle/shuffle');
  test('triplets are told from sixteenths', () => {
    assert.ok(isTriplet(shuffle) && !isTriplet(getGroove('punk/straight-punk')) && !isTriplet(null));
    assert.deepEqual(
      [stepsOf(shuffle), stepsOf(getGroove('punk/skank-beat')), stepsOf(shuffle, { bpb: 3 })],
      [12, 16, 9],
    );
  });
  test('the front room’s jazz waltz is in triplets too: nine steps, its ride ding, ding-da, ding', () => {
    const waltz = grooveOfBeat({}, 'front/jazz-waltz');
    assert.deepEqual([stepsOf(waltz), perBeat(waltz)], [9, 3]);
    const ride = rowsOf(waltz).find((r) => r.row === 'ride').cells;
    assert.equal(ride.map((x) => (x ? 'x' : '.')).join(''), 'x..x.xx..');
    const six = grooveOfBeat({}, 'front/6-8-shuffle');
    assert.deepEqual([stepsOf(six), perBeat(six)], [12, 6]);
  });
  test('drawn where it plays: the hat long, short', () => {
    const hat = rowsOf(shuffle).find((r) => r.row === 'hat').cells;
    assert.equal(hat.map((x) => (x ? 'x' : '.')).join(''), 'x.xx.xx.xx.x');
    assert.equal(miniOf(shuffle).top.length, 12);
  });
  test('a step lands on its triplet, and the card stays in triplets when its last one goes', () => {
    const hits = stepped(shuffle, 'snare', 5);
    assert.ok(hits.some((x) => x.row === 'snare' && Math.abs(x.t - 5 / 3) < 1e-3));
    const store = into('bluesbar').store;
    const straight = [{ t: 0, row: 'kick', v: 0.8 }];
    const pins = store.get().room.pins.map((x) => (x.id === 'p2' ? { ...x, hits: straight } : x));
    assert.ok(store.dispatch([{ type: 'room.set', patch: { pins } }], { by: 'you' }).ok);
    assert.equal(stepsOf(grooveOfBeat(store.get(), 'pin:p2')), 12);
  });
  test('a card edited when every bar had sixteen steps is drawn on the sixteen it was edited on', () => {
    const store = into('bluesbar').store;
    const hits = [
      ...stepped(shuffle, 'snare', 5).filter((x) => Math.abs(x.t - 5 / 3) > 0.01),
      { t: 2.75, row: 'snare', v: 0.8 },
    ];
    const pins = store.get().room.pins.map((x) => (x.id === 'p2' ? { ...x, hits } : x));
    assert.ok(store.dispatch([{ type: 'room.set', patch: { pins } }], { by: 'you' }).ok);
    const cells = rowsOf(grooveOfBeat(store.get(), 'pin:p2')).find((r) => r.row === 'snare').cells;
    assert.equal(cells.length, 16);
    assert.equal(cells[11], 1);
  });
});
