// The front room's setup options (core/liveroom/guitar/acoustic.js planAcousticSource / planAcousticVoice, room.source
// and room.voice; front-level.js, the level from your playing; start-plan.js, Getting started's front room words;
// keys.js, the setup's keys). Pure: no DOM, no audio. tools/liveroom/checks-front.js measures the levels and drives the
// room in muted Chromium.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, cleanProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { ORDER, cleanRoom } from '../../app/src/core/liveroom/model.js';
import { lowCut } from '../../app/src/core/liveroom/places.js';
import {
  planAcousticRoom,
  planAcousticSource,
  planAcousticVoice,
  sourceOf,
  voiceOf,
  lowCutOf,
  inputsWords,
  SOURCES,
  PICKUP_ROOM,
  PICKUP_EQ,
  PICKUP_DB,
  ACOUSTIC_DB,
  ACOUSTIC_EQ,
  VOICE_DB,
  VOICE_PEAK,
  VOICE_CHAIN,
} from '../../app/src/core/liveroom/guitar/acoustic.js';
import { readPlaying, planLevel, MAX_MOVE } from '../../app/src/core/liveroom/guitar/front-level.js';
import { rigOf } from '../../app/src/core/liveroom/guitar/rig.js';
import { planGuitarRoom } from '../../app/src/core/liveroom/guitar/setup.js';
import { tourOf, TOUR, shotOf, frontSoundSays, frontPlugAsk } from '../../app/src/ui/liveroom/guitar/start-plan.js';
import { KEYS, contextOf } from '../../app/src/ui/liveroom/guitar/keys.js';
import '../../app/src/devices/builtin/index.js';

// the song without its modified time (an undo puts everything else back)
const same = (p) => {
  const { meta: _m, ...rest } = JSON.parse(JSON.stringify(p));
  return JSON.stringify(rest);
};
function room() {
  const store = createStore(createProject());
  const pl = planAcousticRoom(store.get(), {});
  assert.ok(store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason }).ok);
  return store;
}
function step(store, pl) {
  assert.ok(!pl.error, pl.error);
  const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  assert.ok(r.ok, r.error);
  return r;
}
const track = (p, role) => p.tracks.find((t) => t.id === p.room.tracks[role]);
const eqOf = (t) => t.inserts.find((x) => x.device === 'core.eq8');
const take = (store, role) =>
  store.dispatch(
    [
      { type: 'asset.add', asset: { id: 'a_t', name: 't', sr: 48000, duration: 2, channels: 1 } },
      {
        type: 'clip.add',
        track: store.get().room.tracks[role],
        clip: { kind: 'audio', start: 0, length: 3, asset: 'a_t' },
      },
    ],
    { by: 'you' },
  );

describe('the two room fields', () => {
  test('source and voice come after stack; a loaded song keeps them, and a newer answer as it came', () => {
    assert.deepEqual(ORDER.room.slice(-3), ['stack', 'source', 'voice']);
    assert.deepEqual(cleanRoom({ v: 1, place: 'acoustic', source: 'pickup', voice: 'with' }), {
      v: 1,
      place: 'acoustic',
      source: 'pickup',
      voice: 'with',
    });
    assert.equal(cleanRoom({ v: 1, source: 'contact-mic' }).source, 'contact-mic');
    assert.equal(cleanRoom({ v: 1, source: 3, voice: { x: 1 } }).source, undefined);
  });
  test('room.set takes them, checked; absent means mic and none', () => {
    const store = room();
    assert.equal(sourceOf(store.get()), 'mic');
    assert.equal(voiceOf(store.get()), 'none');
    assert.ok(!store.dispatch([{ type: 'room.set', patch: { source: 'banjo' } }], { by: 'you' }).ok);
    assert.ok(!store.dispatch([{ type: 'room.set', patch: { voice: 'yes' } }], { by: 'you' }).ok);
    assert.ok(store.dispatch([{ type: 'room.set', patch: { source: 'pickup', voice: 'with' } }], { by: 'you' }).ok);
    assert.equal(sourceOf(store.get()), 'pickup');
    assert.equal(voiceOf(store.get()), 'with');
  });
});

describe('Your guitar: Mic’d or Pickup', () => {
  test('Pickup is one step: the pickup board on both guitars, Slide Rule whole, the faders; undo puts it all back', () => {
    const store = room(),
      was = same(store.get());
    const pl = planAcousticSource(store.get(), 'pickup');
    assert.equal(pl.label, 'Guitar: pickup');
    assert.equal(pl.reason, 'room:source');
    step(store, pl);
    const p = store.get(),
      rig = rigOf(p);
    assert.equal(store.history.length, 2);
    assert.equal(p.room.source, 'pickup');
    assert.deepEqual(p.room.stack, { id: PICKUP_ROOM.id, name: PICKUP_ROOM.name });
    assert.ok(rig.same);
    assert.deepEqual(
      rig.chain.map((l) => [l.device, l.params, l.on]),
      PICKUP_ROOM.chain.map((l) => [l.device, l.params, l.on]),
    );
    for (const id of rig.tracks) {
      const t = p.tracks.find((x) => x.id === id);
      assert.deepEqual(eqOf(t).params, { ...ACOUSTIC_EQ, ...PICKUP_EQ });
      assert.equal(t.gain, PICKUP_DB);
      assert.equal(p.room.managed[id].gain, PICKUP_DB);
    }
    assert.ok(store.undo().ok);
    assert.equal(same(store.get()), was);
  });
  test('Mic’d again takes the pickup’s bands out: Slide Rule is the mic’s, exactly', () => {
    const store = room();
    const fresh = eqOf(track(store.get(), 'guitarL')).params;
    step(store, planAcousticSource(store.get(), 'pickup'));
    step(store, planAcousticSource(store.get(), 'mic'));
    const p = store.get();
    assert.deepEqual(eqOf(track(p, 'guitarL')).params, fresh);
    assert.equal(track(p, 'guitarL').gain, ACOUSTIC_DB);
    assert.equal(p.room.source, 'mic');
  });
  test('the answer already in place is no step; a take, or another room, refuses', () => {
    const store = room();
    assert.equal(planAcousticSource(store.get(), 'mic').ops.length, 0);
    assert.ok(planAcousticSource(store.get(), 'nylon').error);
    take(store, 'guitarL');
    const r = planAcousticSource(store.get(), 'pickup');
    assert.match(r.error, /set once there’s a take/);
    assert.equal(r.ops.length, 0);
    const club = createStore(createProject());
    club.dispatch(planGuitarRoom(club.get(), {}).ops, { by: 'you' });
    assert.ok(planAcousticSource(club.get(), 'pickup').error);
  });
});

describe('Singing: No or Yes, with the guitar', () => {
  test('Yes is one step: a Voice track on input 1 before the guitars, the guitars on input 2; undo exactly', () => {
    const store = room(),
      was = same(store.get());
    const pl = planAcousticVoice(store.get(), 'with');
    assert.equal(pl.reason, 'room:voice');
    step(store, pl);
    const p = store.get(),
      v = track(p, 'voice');
    assert.equal(p.room.voice, 'with');
    assert.equal(v.name, 'Voice');
    assert.equal(v.kind, 'audio');
    assert.deepEqual(v.input, { device: 'default', channel: 1 });
    assert.equal(v.gain, VOICE_DB);
    assert.deepEqual(
      v.inserts.map((x) => x.device),
      VOICE_CHAIN.map((l) => l.device),
    );
    assert.deepEqual(p.room.managed[v.id], { gain: VOICE_DB, pan: 0 });
    assert.ok(p.tracks.indexOf(v) < p.tracks.indexOf(track(p, 'guitarL')));
    for (const role of ['guitarL', 'guitarR']) assert.equal(track(p, role).input.channel, 2);
    assert.ok(store.undo().ok);
    assert.equal(same(store.get()), was);
  });
  test('No takes the Voice track out and puts the guitars on input 1; undo puts it back exactly', () => {
    const store = room();
    step(store, planAcousticVoice(store.get(), 'with'));
    const withIt = same(store.get());
    step(store, planAcousticVoice(store.get(), 'none'));
    const p = store.get();
    assert.equal(p.room.voice, 'none');
    assert.equal(p.room.tracks.voice, undefined);
    assert.ok(!p.tracks.some((t) => t.name === 'Voice'));
    for (const role of ['guitarL', 'guitarR']) assert.equal(track(p, role).input.channel, 1);
    assert.ok(store.undo().ok);
    assert.equal(same(store.get()), withIt);
  });
  test('No when there was never a voice is no step; a take refuses either way; a loaded song keeps it', () => {
    const store = room();
    assert.equal(planAcousticVoice(store.get(), 'none').ops.length, 0);
    step(store, planAcousticVoice(store.get(), 'with'));
    take(store, 'voice');
    assert.match(planAcousticVoice(store.get(), 'none').error, /set once there’s a take/);
    assert.equal(cleanProject(JSON.parse(JSON.stringify(store.get()))).room.voice, 'with');
  });
  test('where things plug in, in a line', () => {
    assert.match(inputsWords({ source: 'pickup', voice: 'with' }), /voice on input 1.*input 2/);
    assert.match(inputsWords({}), /whichever input moves/);
  });
});

describe('the tuner keeps the front room’s low cut', () => {
  test('the source’s, whatever the tuning; the club’s follows the tuning', () => {
    const store = room();
    assert.equal(lowCutOf(store.get(), 'drop-c'), ACOUSTIC_EQ.b1_freq);
    step(store, planAcousticSource(store.get(), 'pickup'));
    assert.equal(lowCutOf(store.get(), 'drop-c'), PICKUP_EQ.b1_freq);
    assert.equal(SOURCES.pickup.lowCut, PICKUP_EQ.b1_freq);
    assert.equal(lowCutOf(createProject(), 'drop-c'), lowCut('drop-c'));
  });
});

describe('the level from your playing', () => {
  const frames = (fn, n = 480) => Array.from({ length: n }, (_, i) => ({ t: i * 16.7, db: fn(i) }));
  test('readPlaying: each second’s peak, a slap doesn’t set it; clipped and heard per channel', () => {
    const r = readPlaying(frames((i) => [-80, i === 100 ? -3 : -14 - (i % 4), i === 50 ? 0 : -20]));
    assert.deepEqual(
      r.map((x) => x.ch),
      [1, 2, 3],
    );
    assert.equal(r[0].heard, false);
    assert.equal(r[1].peak, -14);
    assert.equal(r[1].top, -3);
    assert.equal(r[1].clipped, false);
    assert.equal(r[2].clipped, true);
    assert.deepEqual(readPlaying([]), []);
  });
  test('planLevel: the faders from the peak, one step, the line says it', () => {
    const store = room();
    const pl = planLevel(store.get(), { guitar: { ch: 1, peak: -14, top: -12, heard: true, clipped: false } });
    assert.equal(pl.say, 'Your strum peaks at −14 dB. The guitars come up 5.0 dB.');
    assert.equal(pl.moves.guitar, 5);
    step(store, pl);
    const p = store.get();
    for (const role of ['guitarL', 'guitarR']) assert.equal(track(p, role).gain, ACOUSTIC_DB + 5);
    assert.equal(p.room.managed[p.room.tracks.guitarL].gain, ACOUSTIC_DB + 5);
    const again = planLevel(store.get(), { guitar: { ch: 1, peak: -14, heard: true } });
    assert.equal(again.say, 'Your strum peaks at −14 dB. The guitars stay where they are.');
  });
  test('planLevel with a voice: each channel on its own', () => {
    const store = room();
    step(store, planAcousticVoice(store.get(), 'with'));
    step(store, planAcousticSource(store.get(), 'pickup'));
    const pl = planLevel(store.get(), {
      guitar: { ch: 2, peak: -6, heard: true },
      voice: { ch: 1, peak: -15, heard: true },
    });
    assert.equal(pl.moves.guitar, -3);
    assert.equal(pl.moves.voice, VOICE_PEAK + 15);
    assert.equal(
      pl.say,
      'Your strum peaks at −6 dB, your voice at −15. The guitars come down 3.0 dB, the voice up 6.0 dB.',
    );
    const voiceOnly = planLevel(store.get(), {
      guitar: { ch: 2, peak: -90, heard: false },
      voice: { ch: 1, peak: -12, heard: true },
    });
    assert.match(
      voiceOnly.say,
      /^Your voice peaks at −12 dB\. The voice comes up 3\.0 dB; nothing came in from the guitar on input 2\.$/,
    );
  });
  test('too quiet, clipped, silent: the interface’s gain, and nothing moves; a big move is capped', () => {
    const store = room();
    for (const r of [
      { peak: -40, heard: true },
      { peak: -2, top: 0, heard: true, clipped: true },
      { peak: -100, heard: false },
    ]) {
      const pl = planLevel(store.get(), { guitar: { ch: 2, ...r } });
      assert.equal(pl.ops.length, 0);
      assert.match(pl.say, /interface|cable/);
    }
    const capped = planLevel(store.get(), { guitar: { ch: 2, peak: -26, heard: true } });
    assert.equal(capped.moves.guitar, MAX_MOVE);
    assert.match(capped.say, /as far as they go; turn input 2 up on the interface too\.$/);
  });
});

describe('Getting started in the front room', () => {
  test('the tour skips the amp and the cab for the spot; the club’s is as it was', () => {
    const stops = tourOf('acoustic');
    assert.deepEqual(
      stops.map((s) => s.id),
      ['spot', ...TOUR.map((s) => s.id).filter((id) => id !== 'head' && id !== 'cab')],
    );
    assert.equal(tourOf('metal'), TOUR);
    const rect = (n) => ({ x: 100, y: 100, w: 80, h: 60, n });
    assert.equal(shotOf('tour', { rect, tour: 0, place: 'acoustic' }).side, 'right');
    assert.deepEqual(
      shotOf('tour', { rect, tour: 99, place: 'acoustic' }),
      shotOf('tour', { rect, tour: stops.length - 1, place: 'acoustic' }),
    );
    assert.match(stops[0].text({ source: 'pickup' }), /No amp in here: the guitar plugs in/);
  });
  test('Your sound and Plug in say what’s there', () => {
    assert.equal(
      frontSoundSays({ pedals: ['Pearl Press', 'Lobster Plate'] }),
      'That’s the front room’s board: Pearl Press and Lobster Plate, then Slide Rule cutting the rumble and the box. No amp: the guitar goes straight to the desk.',
    );
    assert.match(
      frontSoundSays({ source: 'pickup', pedals: ['Pearl Press'] }),
      /pickup board: Pearl Press, then Slide Rule putting the body back/,
    );
    assert.match(frontPlugAsk({ source: 'pickup', voice: 'with' }), /input 2, your vocal mic into input 1/);
    assert.doesNotMatch(frontPlugAsk({}), /amp/);
  });
});

describe('the setup’s keys', () => {
  test('O on the stage; in the setup M P N Y L Enter and Esc', () => {
    const ctx = contextOf({ overlay: 'front', world: 'stage' }, 'idle');
    assert.ok(ctx.front && !ctx.stage);
    const of = (code, c) => KEYS.find((k) => k.code === code && !k.mod && k.in.includes(c))?.press;
    assert.equal(of('KeyO', 'stage'), 'front');
    assert.equal(of('KeyP', 'front'), 'front:source:pickup');
    assert.equal(of('KeyM', 'front'), 'front:source:mic');
    assert.equal(of('KeyY', 'front'), 'front:voice:with');
    assert.equal(of('KeyN', 'front'), 'front:voice:none');
    assert.equal(of('KeyL', 'front'), 'front:level');
    assert.equal(of('Enter', 'front'), 'front:done');
    assert.equal(of('Escape', 'front'), 'back');
    assert.ok(!contextOf({ overlay: 'front' }, 'take').front);
  });
});
