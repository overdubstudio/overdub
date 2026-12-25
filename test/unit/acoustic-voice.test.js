// Singing with the guitar in the front room (app/src/ui/liveroom/guitar/voice-plans.js): with the room's voice on
// (room.voice 'with', the Voice track on input 1, the guitars on input 2), a take is recorded on both at once
// (input/audioin.js open's split, the recorder's take on each channel) and the room treats the two as one take: the
// guitar's is the part's take, its voice following it when it's picked, trimmed or given its tail, and Toss (the one
// step undone) takes both out.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import {
  planAcousticRoom,
  planAcousticVoice,
  voiceOf,
  VOICES,
  VOICE_DB,
  VOICE_CHAIN,
  VOICE_MIC_DB,
  VOICE_MIC_PEAK,
  VOICE_MIC_SLOPE,
} from '../../app/src/core/liveroom/guitar/acoustic.js';
import { planLevel } from '../../app/src/core/liveroom/guitar/front-level.js';
import { readRoom } from '../../app/src/core/liveroom/session.js';
import { cleanProject } from '../../app/src/core/project.js';
import { planTake } from '../../app/src/input/recorder.js';
import {
  partLine,
  planNewPart,
  planPick,
  planTakeIn,
  takesIn,
  takeGroups,
  playingTake,
  roleOfSide,
} from '../../app/src/ui/liveroom/guitar/parts-plans.js';
import {
  VOICE_CH,
  GUITAR_CH,
  voiceOn,
  voiceTrack,
  splitFor,
  splitIs,
  sameRecording,
  partnersOf,
  withVoice,
  dropVoice,
  voiceWords,
  voiceDeviceOf,
  saysHeadphones,
  underVoiceTake,
} from '../../app/src/ui/liveroom/guitar/voice-plans.js';
import { splitTake as whichTake } from '../../app/src/core/liveroom/split-take.js';
import '../../app/src/devices/builtin/index.js';

// The contract's state, by the setup's own step (core/liveroom/guitar/acoustic.js planAcousticVoice, "Singing: Yes"):
// a Voice track on input 1 with role voice, the guitars on input 2, and room.voice 'with', one step by you
// (a song with a take already refuses that step, so there the same state goes in by hand: a voice turned on later, in
// the control room)
function sing(store) {
  const pl = planAcousticVoice(store.get(), 'with');
  const tr = store.get().room.tracks;
  const ops = pl.error
    ? [
        {
          type: 'track.add',
          ref: 'voice',
          track: { name: 'Voice', kind: 'audio', input: { device: 'default', channel: VOICE_CH } },
        },
        ...[tr.guitarL, tr.guitarR]
          .filter(Boolean)
          .map((id) => ({ type: 'track.set', track: id, patch: { input: { device: 'default', channel: GUITAR_CH } } })),
        { type: 'room.set', patch: { voice: 'with', tracks: { ...tr, voice: '$voice' } } },
      ]
    : pl.ops;
  assert.ok(ops.length, pl.error);
  const r = store.dispatch(ops, { by: 'you', label: pl.label, reason: pl.reason });
  assert.ok(r.ok, r.error);
  const p = store.get(),
    voice = p.room.tracks.voice;
  assert.equal(p.room.voice, 'with');
  assert.equal(p.tracks.find((t) => t.id === voice)?.input?.channel, VOICE_CH);
  for (const id of [p.room.tracks.guitarL, p.room.tracks.guitarR].filter(Boolean))
    assert.equal(p.tracks.find((t) => t.id === id)?.input?.channel, GUITAR_CH);
  return voice;
}
function front() {
  const store = createStore(createProject());
  const pl = planAcousticRoom(store.get(), {});
  assert.ok(store.dispatch(pl.ops, { by: 'you' }).ok);
  return store;
}
// a split take as the recorder commits it: one step, a take on Voice (input 1, the lowest channel's id) and one on the
// guitar (input 2, that id and b), lined up
function splitTake(store, { stamp, start, length, section = null, name = null, side = 'L' }) {
  const p = store.get(),
    v = voiceTrack(p),
    g = p.room.tracks[side === 'R' ? 'guitarR' : 'guitarL'];
  const assets = [`a_${stamp}`, `a_${stamp}b`];
  const plan = planTake(p, {
    id: `tk_${stamp}`,
    parts: [v, g].map((track, k) => ({
      track,
      kind: 'audio',
      mode: 'take',
      passes: [{ n: 0, audio: { asset: assets[k], offset: 0.03, start, length } }],
    })),
  });
  const ops = [
    ...assets.map((id) => ({
      type: 'asset.add',
      asset: { id, kind: 'audio', name: id, sr: 48000, channels: 1, duration: 10 },
    })),
    ...plan.ops,
  ];
  const r = store.dispatch(ops, { by: 'you', label: plan.label });
  assert.ok(r.ok, r.error);
  const clip = store
    .get()
    .tracks.find((t) => t.id === g)
    .clips.find((c) => c.asset === assets[1] && !c.mute);
  // the other side: the guitar alone, what the split put on Voice back out in the same step
  if (side === 'R') {
    const d = dropVoice(store.get(), store.history.at(-1));
    if (d.length) assert.ok(store.dispatch(d, { by: 'you', join: r.txn.id }).ok);
  }
  // the takes stream's part, joined to it (with the voice following)
  const pt = planTakeIn(store.get(), { track: g, clip: clip.id, from: start, section, name });
  if (pt.ops.length) assert.ok(store.dispatch(withVoice(store.get(), pt.ops), { by: 'you', join: r.txn.id }).ok);
  return { txn: r.txn.id, clip: clip.id, guitar: g, voice: v, section: pt.section };
}
const clipsOn = (store, track) => store.get().tracks.find((t) => t.id === track).clips;

describe('the contract', () => {
  test('voice off by default: no split, the guitar on whichever channel moves', () => {
    const store = front();
    assert.equal(voiceOn(store.get()), false);
    assert.equal(splitFor(store.get(), store.get().room.tracks.guitarL), null);
    assert.equal(voiceWords(store.get()), '');
  });
  test('voice with: the split is the mic on 1 to Voice (never monitored), the guitar on 2, its lead', () => {
    const store = front();
    const v = sing(store),
      g = store.get().room.tracks.guitarL;
    assert.ok(voiceOn(store.get()));
    const sp = splitFor(store.get(), g);
    assert.deepEqual(sp, { 1: { track: v, mic: true, monitor: false }, 2: { track: g, lead: true } });
    assert.ok(splitIs({ 1: v, 2: g }, sp));
    assert.ok(!splitIs({ 1: v, 2: store.get().room.tracks.guitarR }, sp));
    assert.ok(!splitIs(null, sp));
    assert.equal(splitFor(store.get(), v), null);
  });
  test('sameRecording: a split take’s recordings are named as one', () => {
    assert.ok(sameRecording('a_k3x9q2a1', 'a_k3x9q2a1b'));
    assert.ok(sameRecording('a_k3x9q2a1c', 'a_k3x9q2a1'));
    assert.ok(!sameRecording('a_k3x9q2a1', 'a_k3x9q2a1'));
    assert.ok(!sameRecording('a_k3x9q2a1', 'a_k3x9q2a2b'));
    assert.ok(!sameRecording('a_k3x9q2a1', 'a_k3x9q2a1z'));
    assert.ok(!sameRecording(null, 'a_x'));
  });
});

describe('one take, the voice with it', () => {
  test('a new part: the guitar’s take is the part’s, once on the part line; its voice lined up, its tail too', () => {
    const store = front();
    sing(store);
    const t = splitTake(store, { stamp: 'aa01', start: 0, length: 18.5 });
    const ln = partLine(store.get()),
      part = ln.parts[0];
    assert.equal(ln.parts.length, 1);
    assert.equal(part.length, 16);
    assert.equal(takesIn(store.get(), { section: part.id, side: 'L' }).length, 1);
    const [vc] = partnersOf(store.get(), { track: t.guitar, clip: t.clip });
    const gc = clipsOn(store, t.guitar).find((c) => c.id === t.clip);
    assert.ok(vc, 'the voice sung over it');
    assert.deepEqual([vc.start, vc.length, vc.offset, vc.tail], [gc.start, gc.length, gc.offset, gc.tail]);
    assert.equal(gc.tail, 2.5);
    assert.match(voiceWords(store.get()), /Verse 1 of 1/);
  });
  test('Toss: the one step undone takes both out', () => {
    const store = front();
    sing(store);
    const t0 = splitTake(store, { stamp: 'bb01', start: 0, length: 16 });
    const sec = t0.section;
    const t = splitTake(store, { stamp: 'bb02', start: 0, length: 16, section: sec });
    assert.equal(clipsOn(store, t.voice).length, 2);
    assert.ok(store.undo({ id: t.txn, redo: false }).ok);
    assert.deepEqual(
      clipsOn(store, t.voice).map((c) => [c.asset, !!c.mute]),
      [['a_bb01', false]],
    );
    assert.deepEqual(
      clipsOn(store, t.guitar).map((c) => [c.asset, !!c.mute]),
      [['a_bb01b', false]],
    );
  });
  test('↑ ↓: the take picked plays with its voice, the other goes quiet with its own', () => {
    const store = front();
    sing(store);
    const t1 = splitTake(store, { stamp: 'cc01', start: 0, length: 16 });
    const t2 = splitTake(store, { stamp: 'cc02', start: 0, length: 16, section: t1.section });
    const playing = () =>
      [t2.guitar, t2.voice].map((id) =>
        clipsOn(store, id)
          .filter((c) => !c.mute)
          .map((c) => c.asset)
          .join(),
      );
    assert.deepEqual(playing(), ['a_cc02b', 'a_cc02']);
    const pl = planPick(store.get(), { section: t1.section, side: 'L', dir: -1 });
    const ops = withVoice(store.get(), pl.ops);
    assert.ok(ops.length > pl.ops.length && ops.slice(pl.ops.length).every((o) => o.track === t2.voice));
    assert.ok(store.dispatch(ops, { by: 'you' }).ok);
    assert.deepEqual(playing(), ['a_cc01b', 'a_cc01']);
    // a take recorded with the voice off has none: picking it quiets the voice of the take it replaces
    const store2 = front();
    const g = store2.get().room.tracks.guitarL;
    const solo = planTake(store2.get(), {
      id: 'tk_dd00',
      parts: [
        {
          track: g,
          kind: 'audio',
          mode: 'take',
          passes: [{ n: 0, audio: { asset: 'a_dd00', offset: 0, start: 0, length: 16 } }],
        },
      ],
    });
    assert.ok(
      store2.dispatch([
        { type: 'asset.add', asset: { id: 'a_dd00', kind: 'audio', name: 'g', sr: 48000, channels: 1, duration: 9 } },
        ...solo.ops,
      ]).ok,
    );
    const pt = planNewPart(store2.get(), { at: 0, bars: 4 });
    assert.ok(store2.dispatch(pt.ops).ok);
    sing(store2);
    const t3 = splitTake(store2, { stamp: 'dd01', start: 0, length: 16, section: pt.section });
    const back = withVoice(store2.get(), planPick(store2.get(), { section: pt.section, side: 'L', dir: -1 }).ops);
    assert.ok(store2.dispatch(back, { by: 'you' }).ok);
    assert.deepEqual(
      clipsOn(store2, t3.voice).map((c) => !!c.mute),
      [true],
    );
  });
  test('a trim of the take trims its voice; an op on Voice, or on a take without one, adds nothing', () => {
    const store = front();
    sing(store);
    const t = splitTake(store, { stamp: 'ee01', start: 0, length: 18 });
    const op = { type: 'clip.trim', track: t.guitar, clip: t.clip, end: 16, snap: 'beat' };
    const ops = withVoice(store.get(), [op]);
    assert.equal(ops.length, 2);
    assert.ok(store.dispatch(ops, { by: 'you' }).ok);
    const gc = clipsOn(store, t.guitar).find((c) => c.id === t.clip),
      [vc] = partnersOf(store.get(), { track: t.guitar, clip: t.clip });
    assert.deepEqual([vc.start, vc.length, vc.offset], [gc.start, gc.length, gc.offset]);
    const onVoice = [{ type: 'clip.set', track: t.voice, clip: vc.id, patch: { mute: true } }];
    assert.equal(withVoice(store.get(), onVoice), onVoice);
    assert.equal(withVoice(front().get(), [op]).length, 1);
  });
  test('the other side is the guitar alone: the voice sung with the left take stays, and Toss leaves it as it was', () => {
    const store = front();
    sing(store);
    const l = splitTake(store, { stamp: 'ff01', start: 0, length: 16 });
    const before = JSON.stringify(clipsOn(store, l.voice));
    const assets = Object.keys(store.get().assets);
    const r = splitTake(store, { stamp: 'ff02', start: 0, length: 16, section: l.section, side: 'R' });
    assert.equal(JSON.stringify(clipsOn(store, l.voice)), before);
    assert.ok(!('a_ff02' in store.get().assets) && 'a_ff02b' in store.get().assets);
    assert.equal(clipsOn(store, r.guitar).length, 1);
    assert.ok(store.undo({ id: r.txn, redo: false }).ok);
    assert.equal(JSON.stringify(clipsOn(store, l.voice)), before);
    assert.deepEqual(Object.keys(store.get().assets), assets);
    assert.equal(clipsOn(store, r.guitar).length, 0);
  });
});

describe('which of a split take is the take (core/liveroom/split-take.js)', () => {
  // the recorder lists the first channel's first: the Voice, input 1
  const takes = [
    { track: 'voice', clip: 'v' },
    { track: 'guitar', clip: 'g' },
  ];
  test('the front room (anyChannel): the guitar’s is the take, and any channel’s bar keeps it', () => {
    const r = whichTake(takes, 'guitar', { any: true });
    assert.equal(r.take.clip, 'g');
    assert.deepEqual(
      r.judge.map((x) => x.clip),
      ['g', 'v'],
    );
  });
  test('the kitchen table (left out): the first channel’s is the take and alone decides, as it always was', () => {
    const r = whichTake(takes, 'guitar');
    assert.equal(r.take.clip, 'v');
    assert.deepEqual(
      r.judge.map((x) => x.clip),
      ['v'],
    );
  });
  test('one channel, an armed track not among them, nothing', () => {
    assert.equal(whichTake([takes[1]], 'guitar', { any: true }).take.clip, 'g');
    assert.equal(whichTake(takes, 'other', { any: true }).take.clip, 'v');
    assert.deepEqual(whichTake(null, 'guitar', { any: true }), { take: null, judge: [] });
    assert.deepEqual(whichTake([], 'guitar'), { take: null, judge: [] });
  });
});

// Singing over what's recorded (docs/research/SINGING-SHEET.md §4.1, stream 0): room.voice 'over' adds a Voice track and
// touches neither guitar, so it's allowed once the song has takes; 'with' (the split take, the guitars to input 2)
// stays refused after a take.
describe('singing over the guitar: room.voice "over"', () => {
  const bare = (p) => JSON.stringify({ ...p, meta: null });
  const take = (store, track, id) => {
    const r = store.dispatch(
      [
        { type: 'asset.add', asset: { id, kind: 'audio', name: id, sr: 48000, channels: 1, duration: 8 } },
        { type: 'clip.add', track, clip: { kind: 'audio', start: 0, length: 8, asset: id } },
      ],
      { by: 'you' },
    );
    assert.ok(r.ok, r.error);
  };
  const inputs = (p) =>
    [p.room.tracks.guitarL, p.room.tracks.guitarR].map((id) => p.tracks.find((t) => t.id === id).input);
  test('the value is appended to the ids', () => {
    assert.deepEqual(VOICES, ['none', 'with', 'over']);
  });
  test('allowed with a take: one step by you, a Voice track above the guitars on no channel, the guitars untouched', () => {
    const store = front();
    const gl = store.get().room.tracks.guitarL;
    take(store, gl, 'a_strum1');
    const before = bare(store.get()),
      guitarsBefore = JSON.stringify(inputs(store.get()));
    assert.ok(planAcousticVoice(store.get(), 'with').error, '"with" is refused once there’s a take');
    const pl = planAcousticVoice(store.get(), 'over');
    assert.equal(pl.error, undefined);
    assert.equal(pl.label, 'Singing over the guitar');
    assert.equal(
      pl.say,
      'Singing over the guitar: a Voice track with a low cut, a gentle squeeze and a touch of plate, at +10.1 dB for the MacBook’s mic. The guitars stay as they were recorded.',
    );
    const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
    assert.ok(r.ok, r.error);
    const p = store.get();
    assert.equal(p.room.voice, 'over');
    assert.equal(voiceOf(p), 'over');
    const vt = p.tracks.find((t) => t.id === p.room.tracks.voice);
    assert.equal(vt.name, 'Voice');
    assert.equal(vt.kind, 'audio');
    assert.deepEqual(vt.input, { device: 'default' });
    assert.equal(vt.gain, VOICE_MIC_DB, 'the MacBook mic’s fader, measured at a −18 dBFS peak');
    assert.deepEqual(
      vt.inserts.map((x) => x.device),
      VOICE_CHAIN.map((x) => x.device),
    );
    assert.ok(p.tracks.indexOf(vt) < p.tracks.findIndex((t) => t.id === gl), 'above the guitars');
    assert.deepEqual(p.room.managed[vt.id], { gain: VOICE_MIC_DB, pan: 0 });
    assert.equal(JSON.stringify(inputs(p)), guitarsBefore, 'the guitars’ inputs as they were');
    assert.deepEqual(planAcousticVoice(p, 'over').ops, [], 'again: nothing to do');
    assert.ok(planAcousticVoice(p, 'with').error, '"over" to "with" is refused once there’s a take');
    store.undo();
    assert.equal(bare(store.get()), before);
  });
  test('"over" to "none": allowed while the Voice track has no take, refused once it has one', () => {
    const store = front();
    take(store, store.get().room.tracks.guitarL, 'a_strum1');
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    const over = bare(store.get());
    const off = planAcousticVoice(store.get(), 'none');
    assert.equal(off.error, undefined);
    assert.ok(store.dispatch(off.ops, { by: 'you' }).ok);
    const q = store.get();
    assert.equal(q.room.voice, 'none');
    assert.ok(!q.room.tracks.voice && !q.tracks.some((t) => t.name === 'Voice'));
    store.undo();
    assert.equal(bare(store.get()), over);
    take(store, store.get().room.tracks.voice, 'a_sung1');
    const kept = planAcousticVoice(store.get(), 'none');
    assert.ok(kept.error && !kept.ops.length, kept.say);
    assert.equal(kept.say, 'Singing stays over the guitar: there’s a take, recorded that way.');
  });
  test('from "with" with a take it changes nothing: the split takes are the first voice takes', () => {
    const store = front();
    sing(store);
    take(store, store.get().room.tracks.guitarL, 'a_strum1');
    const pl = planAcousticVoice(store.get(), 'over');
    assert.equal(pl.error, undefined);
    assert.deepEqual(pl.ops, []);
    assert.equal(store.get().room.voice, 'with');
  });
  test('from "with" before any take: the Voice track off input 1, the guitars back on input 1; and back to "with"', () => {
    const store = front();
    sing(store);
    const was = bare(store.get());
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    const p = store.get();
    assert.equal(p.room.voice, 'over');
    assert.deepEqual(p.tracks.find((t) => t.id === p.room.tracks.voice).input, { device: 'default' });
    assert.equal(p.tracks.find((t) => t.id === p.room.tracks.voice).gain, VOICE_MIC_DB, 'the MacBook mic’s fader');
    assert.equal(p.room.managed[p.room.tracks.voice].gain, VOICE_MIC_DB);
    assert.ok(inputs(p).every((i) => i.channel === 1));
    const back = planAcousticVoice(p, 'with');
    assert.equal(back.error, undefined);
    assert.ok(store.dispatch(back.ops, { by: 'you' }).ok);
    const q = store.get();
    assert.equal(q.tracks.find((t) => t.id === q.room.tracks.voice).input.channel, VOICE_CH);
    assert.equal(
      q.tracks.find((t) => t.id === q.room.tracks.voice).gain,
      VOICE_DB,
      'back to the interface mic’s fader',
    );
    assert.equal(q.room.managed[q.room.tracks.voice].gain, VOICE_DB);
    assert.ok(inputs(q).every((i) => i.channel === GUITAR_CH));
    store.undo();
    store.undo();
    assert.equal(bare(store.get()), was);
  });
  test('a song singing over the guitar loads as it was', () => {
    const store = front();
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    const loaded = cleanProject(JSON.parse(JSON.stringify(store.get())));
    assert.equal(loaded.room.voice, 'over');
    assert.equal(voiceOf(loaded), 'over');
  });
});

// The V side (docs/research/SINGING-SHEET.md §4.2-§4.5, stream B): a voice-only take on the room's Voice track over a
// part's kept guitar, one recording of its own; several kept per part (line comping picks among them, stream D); ↑ ↓
// picks whole takes; Toss is the one step undone; a guitar picked never brings the scratch voice back over one.
describe('voice takes: a part’s V side', () => {
  // a voice-only take as the recorder commits it onto Voice (its own recording, the take folder muting what it covers),
  // then the takes stream's part joined to it
  let n = 0;
  function voiceTake(store, { section, start, length }) {
    const p = store.get(),
      v = voiceTrack(p);
    const id = `a_vo${++n}`;
    const plan = planTake(p, {
      id: `tk_voc${n}`,
      parts: [
        {
          track: v,
          kind: 'audio',
          mode: 'take',
          passes: [{ n: 0, audio: { asset: id, offset: 0.03, start, length } }],
        },
      ],
    });
    const r = store.dispatch(
      [
        { type: 'asset.add', asset: { id, kind: 'audio', name: id, sr: 48000, channels: 1, duration: 10 } },
        ...plan.ops,
      ],
      { by: 'you', label: plan.label },
    );
    assert.ok(r.ok, r.error);
    const clip = store
      .get()
      .tracks.find((t) => t.id === v)
      .clips.find((c) => c.asset === id && !c.mute);
    const pt = planTakeIn(store.get(), { track: v, clip: clip.id, from: start, section });
    assert.equal(pt.error, undefined);
    if (pt.ops.length)
      assert.ok(store.dispatch(withVoice(store.get(), pt.ops), { by: 'you', join: r.txn.id, label: pt.label }).ok);
    return { txn: r.txn.id, clip: clip.id, asset: id, plan: pt };
  }
  // the front room with a kept guitar take on a part, singing over it
  function overGuitar() {
    const store = front();
    const np = planNewPart(store.get(), { bars: 4, name: 'Chorus' });
    assert.ok(store.dispatch(np.ops, { by: 'you' }).ok);
    const g = store.get().room.tracks.guitarL;
    const r = store.dispatch(
      [
        {
          type: 'asset.add',
          asset: { id: 'a_strum', kind: 'audio', name: 'strum', sr: 48000, channels: 1, duration: 10 },
        },
        { type: 'clip.add', track: g, clip: { kind: 'audio', start: np.start, length: np.length, asset: 'a_strum' } },
      ],
      { by: 'you' },
    );
    assert.ok(r.ok, r.error);
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    return { store, section: np.section, start: np.start, length: np.length };
  }
  test('the side’s role: L and R the guitars, V the voice', () => {
    assert.deepEqual(['L', 'R', 'V'].map(roleOfSide), ['guitarL', 'guitarR', 'voice']);
  });
  test('a voice take lands on the part: named for it, one step by you, Toss takes it back out exactly', () => {
    const { store, section, start, length } = overGuitar();
    const before = JSON.stringify({ ...store.get(), meta: null });
    const t = voiceTake(store, { section, start, length });
    assert.equal(t.plan.label, 'Chorus: voice take 1');
    assert.equal(t.plan.side, 'V');
    assert.equal(t.plan.isNew, false);
    const c = store
      .get()
      .tracks.find((x) => x.id === voiceTrack(store.get()))
      .clips.find((x) => x.id === t.clip);
    assert.equal(c.name, 'Chorus · voice 1');
    assert.equal(store.history.at(-1).id, t.txn, 'one step');
    assert.equal(takesIn(store.get(), { section, side: 'L' }).length, 1, 'the guitar’s take as it was');
    const card = readRoom(store.get()).parts.find((x) => x.id === section);
    assert.deepEqual(card.takes.V, [t.clip]);
    assert.equal(card.playing.V, t.clip);
    assert.equal(card.takes.L.length, 1);
    store.undo({ id: t.txn, redo: false });
    assert.equal(JSON.stringify({ ...store.get(), meta: null }), before);
  });
  test('a voice take never makes a part', () => {
    const { store } = overGuitar();
    const v = voiceTrack(store.get());
    const r = store.dispatch(
      [
        { type: 'asset.add', asset: { id: 'a_x', kind: 'audio', name: 'x', sr: 48000, channels: 1, duration: 10 } },
        { type: 'clip.add', track: v, clip: { kind: 'audio', start: 64, length: 8, asset: 'a_x' } },
      ],
      { by: 'you' },
    );
    assert.ok(r.ok, r.error);
    const c = store
      .get()
      .tracks.find((x) => x.id === v)
      .clips.find((x) => x.asset === 'a_x');
    const pt = planTakeIn(store.get(), { track: v, clip: c.id, from: 64, section: null });
    assert.ok(pt.error && !pt.ops.length, pt.error);
  });
  test('several voice takes per part are kept, the newest plays; ↑ ↓ picks whole takes', () => {
    const { store, section, start, length } = overGuitar();
    const t1 = voiceTake(store, { section, start, length });
    const t2 = voiceTake(store, { section, start, length });
    const t3 = voiceTake(store, { section, start, length });
    assert.equal(t3.plan.label, 'Chorus: voice take 3');
    const gs = takeGroups(store.get(), { section, side: 'V' });
    assert.deepEqual(
      gs.map((g) => g.clips[0].asset),
      [t1.asset, t2.asset, t3.asset],
      'every take kept, in the order sung',
    );
    assert.equal(playingTake(gs), 2, 'the newest plays');
    const up = planPick(store.get(), { section, side: 'V', dir: -1 });
    assert.equal(up.label, 'Chorus: voice take 2');
    assert.ok(store.dispatch(withVoice(store.get(), up.ops), { by: 'you' }).ok);
    const after = takeGroups(store.get(), { section, side: 'V' });
    assert.equal(playingTake(after), 1);
    assert.equal(after.filter((g) => g.playing).length, 1, 'one take plays, the others quiet where it plays');
    assert.equal(takesIn(store.get(), { section, side: 'L' }).filter((c) => !c.mute).length, 1, 'the guitar untouched');
    assert.equal(planPick(store.get(), { section, side: 'V', dir: -1 }).label, 'Chorus: voice take 1');
  });
  test('a guitar picked doesn’t bring the scratch voice back under a voice-only take', () => {
    const store = front();
    sing(store);
    const a = splitTake(store, { stamp: 'vs01', start: 0, length: 16 });
    splitTake(store, { stamp: 'vs02', start: 0, length: 16, section: a.section });
    const v = voiceTrack(store.get());
    // a voice-only take over the part: its own recording, the take folder muting both scratch voices there
    const vo = voiceTake(store, { section: a.section, start: 0, length: 16 });
    const plays = () =>
      store
        .get()
        .tracks.find((t) => t.id === v)
        .clips.filter((c) => !c.mute)
        .map((c) => c.asset);
    assert.deepEqual(plays(), [vo.asset]);
    const scratch = store
      .get()
      .tracks.find((t) => t.id === v)
      .clips.find((c) => c.asset === 'a_vs01');
    assert.equal(underVoiceTake(store.get(), v, scratch), true);
    // ↑ on Guitar L: take 1's guitar plays, its scratch voice stays quiet under the voice-only take
    const up = planPick(store.get(), { section: a.section, side: 'L', dir: -1 });
    assert.ok(store.dispatch(withVoice(store.get(), up.ops), { by: 'you' }).ok);
    assert.deepEqual(plays(), [vo.asset], 'the voice-only take alone on Voice');
    assert.ok(
      store
        .get()
        .tracks.find((t) => t.id === a.guitar)
        .clips.some((c) => c.asset === 'a_vs01b' && !c.mute),
      'take 1’s guitar plays',
    );
    // with the voice-only take tossed, a guitar picked brings its own voice again
    store.undo({ id: vo.txn, redo: false });
    const down = planPick(store.get(), { section: a.section, side: 'L', dir: 1 });
    assert.ok(store.dispatch(withVoice(store.get(), down.ops), { by: 'you' }).ok);
    assert.deepEqual(plays(), ['a_vs02']);
  });
});

describe('the voice device and the headphones', () => {
  const list = [
    { id: 'default', label: 'Default - Scarlett Solo USB', kind: 'interface' },
    { id: 'iface', label: 'Scarlett Solo USB', kind: 'interface' },
    { id: 'mac', label: 'MacBook Pro Microphone', kind: 'mic' },
  ];
  test('the MacBook’s mic by default, never the browser’s default entry; the guitar stays on the interface', () => {
    assert.deepEqual(voiceDeviceOf(list, { pref: null, voice: 'over' }), {
      id: 'mac',
      label: 'MacBook Pro Microphone',
      channel: 1,
      kind: 'mic',
      why: 'mic',
    });
    assert.equal(
      voiceDeviceOf([{ id: 'default', label: 'Default - MacBook Pro Microphone', kind: 'mic' }, ...list.slice(1)], {})
        .id,
      'mac',
    );
  });
  test('the pref names another, by its label and input', () => {
    assert.deepEqual(voiceDeviceOf(list, { pref: { label: 'Scarlett Solo USB', channel: 1 }, voice: 'over' }), {
      id: 'iface',
      label: 'Scarlett Solo USB',
      channel: 1,
      kind: 'interface',
      why: 'pref',
    });
    assert.equal(
      voiceDeviceOf(list, { pref: { label: 'A mic that went away', channel: null } }).id,
      'mac',
      'a device that’s gone: the default',
    );
  });
  test('singing with the guitar too: the interface’s input 1; no mic: the interface; nothing: null', () => {
    assert.deepEqual(voiceDeviceOf(list, { voice: 'with' }), {
      id: 'iface',
      label: 'Scarlett Solo USB',
      channel: VOICE_CH,
      kind: 'interface',
      why: 'with',
    });
    assert.equal(voiceDeviceOf(list.slice(0, 2), {}).why, 'interface');
    assert.equal(voiceDeviceOf([], {}), null);
    assert.equal(voiceDeviceOf([{ id: 'default', label: 'Default input', kind: 'mic' }], {}), null);
  });
  test('an output whose name says headphones skips the question', () => {
    assert.ok(
      saysHeadphones('External Headphones') &&
        saysHeadphones('Default - AirPods Pro') &&
        saysHeadphones('Headset Earphone'),
    );
    assert.ok(!saysHeadphones('MacBook Pro Speakers') && !saysHeadphones('') && !saysHeadphones('default'));
  });
});

describe('the voice’s fader over the guitar (Sing a line)', () => {
  test('from a line sung into the MacBook’s mic: VOICE_MIC_DB at a −18 peak, moved by VOICE_MIC_SLOPE; the guitars stay', () => {
    const store = front();
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    const p = store.get(),
      v = p.room.tracks.voice,
      gl = p.tracks.find((t) => t.id === p.room.tracks.guitarL).gain;
    const at = planLevel(p, { voice: { ch: 1, peak: VOICE_MIC_PEAK, top: VOICE_MIC_PEAK, heard: true, seconds: 8 } });
    assert.deepEqual(at.ops, [], 'at the measured peak, nothing moves');
    assert.match(at.say, /^Your voice peaks at −18 dB\. The voice stays where it is\.$/);
    const quiet = planLevel(p, { voice: { ch: 1, peak: -24, top: -24, heard: true, seconds: 8 } });
    const want = Math.round((VOICE_MIC_DB + VOICE_MIC_SLOPE * (VOICE_MIC_PEAK + 24)) * 10) / 10;
    assert.ok(store.dispatch(quiet.ops, { by: 'you', label: quiet.label }).ok);
    const q = store.get();
    assert.equal(q.tracks.find((t) => t.id === v).gain, want);
    assert.equal(q.room.managed[v].gain, want);
    assert.equal(q.tracks.find((t) => t.id === q.room.tracks.guitarL).gain, gl, 'the guitars untouched');
    assert.match(quiet.say, /^Your voice peaks at −24 dB\. The voice comes up 4\.8 dB\.$/);
  });
  test('the guitars’ level from your playing leaves the voice over the guitar alone', () => {
    const store = front();
    assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
    const pl = planLevel(store.get(), { guitar: { ch: 1, peak: -14, top: -14, heard: true, seconds: 8 } });
    assert.ok(pl.ops.every((o) => o.type !== 'track.set' || o.track !== store.get().room.tracks.voice));
    assert.match(pl.say, /^Your strum peaks at −14 dB\. The guitars come up/);
  });
});
