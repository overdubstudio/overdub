// Comping a vocal by line (docs/research/SINGING-SHEET.md §4.6; core/liveroom/guitar/sing.js joinOf, planLinePick,
// planLineMark, lineTakes): several voice takes of a part, each line of the paper playing the take circled for it. A
// pick is one step by you and its undo puts the song back exactly; every line picked from one take is the same song as
// ↑ ↓ picking that take; lines swap back and forth, and all of them back on one take leave one clip per take again; a
// join moves back into the breath before its line, and says so when there's none; the marks are notes on the part.
// Rendered in Node: a comped song is bit-exact to the same song with its pieces cut and muted by hand, the level at
// each join on fake.js voice is under −45 dBFS, and the sharpest sample-to-sample step at a join is no larger than the
// take's own.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, clipBodyEnd } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { planAcousticRoom, planAcousticVoice } from '../../app/src/core/liveroom/guitar/acoustic.js';
import { planTake } from '../../app/src/input/recorder.js';
import { planNewPart, planTakeIn, planPick, takeGroups } from '../../app/src/ui/liveroom/guitar/parts-plans.js';
import { voiceTrack, withVoice } from '../../app/src/ui/liveroom/guitar/voice-plans.js';
import {
  joinOf,
  planLinePick,
  planLineMark,
  lineTakes,
  lineSpans,
  voiceTakesOf,
  sheetSectionOf,
  levelsOf,
  QUIET_DB,
} from '../../app/src/core/liveroom/guitar/sing.js';
import { renderSong } from '../../app/src/engine/node/render.js';
import { voice as fakeVoice, rng, SR } from '../../tools/liveroom/fake.js';
import '../../app/src/devices/builtin/index.js';

const TEMPO = 90,
  SPB = 60 / TEMPO,
  LEAD = 0.03;
// the lines start half a beat into each bar of the 4-bar chorus; a breath of a beat before each
const LINE_AT = [0.5, 4.5, 8.5, 12.5];
// (the song without meta, keys in order: an optional field an undo puts back lands last among its clip's keys)
const canon = (x) =>
  JSON.stringify(x, (k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((kk) => [kk, v[kk]]),
        )
      : v,
  );
const song = (store) => canon({ ...store.get(), meta: null });

// a sung chorus: three notes a line, a beat's breath between lines (or none: ran together), the recorder's 30 ms lead,
// a built-in mic's floor of hiss at −60 dBFS
function sung({ seed = 3, vowel = 'a', breath = true, floor = -60 } = {}) {
  const notes = [];
  LINE_AT.forEach((b, i) => {
    const m = 60 + i;
    const len = breath ? 1 : 4 / 3;
    // (ran together: each note held on into the next, no gap anywhere)
    for (let k = 0; k < 3; k++) notes.push([b + k * len, m + (k % 2 ? 2 : 0), breath ? len : len * 1.3]);
  });
  const v = fakeVoice(notes, { bpm: TEMPO, seed, vowel, peak: -16, tail: 2 });
  const lead = Math.round(LEAD * SR);
  const out = new Float32Array(lead + v.buf.length + SR * 2);
  const r = rng(seed + 100),
    g = 10 ** (floor / 20) * Math.sqrt(3);
  for (let i = 0; i < out.length; i++) out[i] = (r() * 2 - 1) * g;
  for (let i = 0; i < v.buf.length; i++) out[lead + i] += v.buf[i];
  return out;
}

// the front room with a chorus of four bars, its guitar kept, singing over it, the paper's chorus of four lines linked
// to the part with its line times
function chorus({ times = LINE_AT } = {}) {
  const store = createStore(createProject());
  assert.ok(store.dispatch(planAcousticRoom(store.get(), {}).ops, { by: 'you' }).ok);
  assert.ok(store.dispatch([{ type: 'project.set', patch: { tempo: TEMPO, meter: [4, 4] } }], { by: 'you' }).ok);
  const np = planNewPart(store.get(), { bars: 4, name: 'Chorus' });
  assert.ok(store.dispatch(np.ops, { by: 'you' }).ok);
  const g = store.get().room.tracks.guitarL;
  assert.ok(
    store.dispatch(
      [
        {
          type: 'asset.add',
          asset: { id: 'a_strum', kind: 'audio', name: 'strum', sr: SR, channels: 1, duration: 20 },
        },
        { type: 'clip.add', track: g, clip: { kind: 'audio', start: np.start, length: np.length, asset: 'a_strum' } },
      ],
      { by: 'you' },
    ).ok,
  );
  assert.ok(store.dispatch(planAcousticVoice(store.get(), 'over').ops, { by: 'you' }).ok);
  const words = ['Come home the long way', 'Down by the water line', 'I’ll keep the light on', 'One more time'];
  assert.ok(
    store.dispatch(
      [
        { type: 'sheet.set', patch: { capo: 0 } },
        { type: 'sheet.section.add', section: { name: 'Chorus', lines: words.map((text) => ({ text })) } },
      ],
      { by: 'you' },
    ).ok,
  );
  const sec = store.get().sheet.sections[0];
  const lines = times
    ? Object.fromEntries(sec.lines.map((l, i) => [l.id, times[i]]).filter(([, t]) => t != null))
    : null;
  assert.ok(
    store.dispatch(
      [{ type: 'room.part.set', section: np.section, patch: { sheet: sec.id, ...(lines ? { lines } : {}) } }],
      {
        by: 'overdub',
      },
    ).ok,
  );
  return { store, part: np.section, start: np.start, length: np.length, lines: sec.lines.map((l) => l.id) };
}

// a voice-only take as the recorder commits it (the take folder over the bars it covers), the part joined to it
let n = 0;
function voiceTake(store, { part, start = 0, length = 16, tail = 2 }) {
  const p = store.get(),
    v = voiceTrack(p);
  const id = `a_vc${++n}`;
  const plan = planTake(p, {
    id: `tk_vc${String(n).padStart(4, '0')}`,
    parts: [
      {
        track: v,
        kind: 'audio',
        mode: 'take',
        passes: [{ n: 0, audio: { asset: id, offset: LEAD, start, length: length + tail, ...(tail ? { tail } : {}) } }],
      },
    ],
  });
  const r = store.dispatch(
    [{ type: 'asset.add', asset: { id, kind: 'audio', name: id, sr: SR, channels: 1, duration: 30 } }, ...plan.ops],
    { by: 'you', label: 'Voice take' },
  );
  assert.ok(r.ok, r.error);
  const clip = store
    .get()
    .tracks.find((t) => t.id === v)
    .clips.find((c) => c.asset === id && !c.mute);
  const pt = planTakeIn(store.get(), { track: v, clip: clip.id, from: start, section: part });
  assert.equal(pt.error, undefined);
  if (pt.ops.length) assert.ok(store.dispatch(withVoice(store.get(), pt.ops), { by: 'you', join: r.txn.id }).ok);
  return id;
}
const pick = (store, o) => {
  const pl = planLinePick(store.get(), o);
  assert.equal(pl.error, undefined, pl.error);
  assert.ok(pl.ops.length, `a pick with ops (${pl.say})`);
  const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  assert.ok(r.ok, r.error);
  return pl;
};
// what plays on Voice every 1/20 beat across the part: the recording and where in it (seconds)
function heard(store, { start = 0, length = 16 } = {}) {
  const p = store.get(),
    t = p.tracks.find((x) => x.id === voiceTrack(p));
  const out = [];
  for (let b = start; b < start + length - 1e-9; b += 0.05) {
    const on = t.clips.filter((c) => !c.mute && c.start <= b + 1e-9 && clipBodyEnd(c) > b + 1e-9);
    out.push(on.map((c) => `${c.asset}@${((+c.offset || 0) + (b - c.start) * SPB).toFixed(3)}`).join('+'));
  }
  return out;
}
const voiceClips = (store) => store.get().tracks.find((x) => x.id === voiceTrack(store.get())).clips;

describe('the part’s voice takes and lines', () => {
  test('voiceTakesOf is the takes view’s V side, in the same order, before and after a comp', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part }), voiceTake(store, { part })];
    const same = () =>
      assert.deepEqual(
        voiceTakesOf(store.get(), part).map((t) => [t.asset, t.clips.map((c) => c.id).sort(), t.playing]),
        takeGroups(store.get(), { section: part, side: 'V' }).map((g) => [
          g.clips[0].asset,
          g.clips.map((c) => c.id).sort(),
          g.playing,
        ]),
      );
    same();
    assert.deepEqual(
      voiceTakesOf(store.get(), part).map((t) => t.asset),
      a,
    );
    pick(store, { part, line: lines[1], take: a[0] });
    pick(store, { part, line: lines[3], take: a[1] });
    same();
    assert.equal(
      voiceTakesOf(store.get(), part).length,
      3,
      'every take still a take of the part, its pieces all with it',
    );
  });
  test('the paper’s section a part sings: linked, by name, or by name less its number', () => {
    const { store, part } = chorus();
    assert.equal(sheetSectionOf(store.get(), part)?.name, 'Chorus');
  });
  test('the lines’ spans: the first from the part’s 1, each to the next; no times, no spans', () => {
    const { store, part, lines } = chorus();
    voiceTake(store, { part });
    const ls = lineSpans(store.get(), part);
    assert.deepEqual(
      ls.spans.map((s) => [s.line, s.from, s.to]),
      [
        [lines[0], 0, 4.5],
        [lines[1], 4.5, 8.5],
        [lines[2], 8.5, 12.5],
        [lines[3], 12.5, 16],
      ],
    );
    const bare = chorus({ times: null });
    voiceTake(bare.store, { part: bare.part });
    const lt = lineTakes(bare.store.get(), bare.part);
    assert.equal(lt.timed, false);
    assert.ok(lt.spans.every((s) => s.from == null && s.sung.length === 1 && s.plays === 1));
    const pl = planLinePick(bare.store.get(), { part: bare.part, line: bare.lines[1], take: lt.takes[0].asset });
    assert.ok(pl.error && !pl.ops.length && /no time yet/.test(pl.say), pl.say);
  });
});

describe('picking a take for a line', () => {
  test('one step by you, labelled; undone, the song exactly as it was', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    const before = song(store),
      steps = store.history.length;
    const pl = pick(store, { part, line: lines[1], take: a[0] });
    assert.equal(pl.label, 'Chorus, line 2: take 1');
    assert.equal(pl.reason, `room:linepick:${part}`);
    assert.equal(store.history.length, steps + 1);
    assert.equal(store.history.at(-1).by, 'you');
    assert.deepEqual(
      lineTakes(store.get(), part).spans.map((s) => s.plays),
      [2, 1, 2, 2],
    );
    store.undo();
    assert.equal(song(store), before);
    store.redo();
    assert.deepEqual(
      lineTakes(store.get(), part).spans.map((s) => s.plays),
      [2, 1, 2, 2],
    );
  });
  test('every line from one take is the same song as ↑ ↓ picking that take', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part }), voiceTake(store, { part })];
    const whole = createStore(JSON.parse(JSON.stringify(store.get())));
    for (;;) {
      const up = planPick(whole.get(), { section: part, side: 'V', dir: -1 });
      if (!up.ops.length) break;
      assert.ok(whole.dispatch(up.ops, { by: 'you' }).ok);
    }
    for (const line of lines) pick(store, { part, line, take: a[0] });
    assert.deepEqual(heard(store), heard(whole));
    assert.ok(heard(store).every((x) => x.startsWith(`${a[0]}@`)));
  });
  test('several takes per line, each line its own, swapped back and forth; all back on one, one clip a take again', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part }), voiceTake(store, { part })];
    const n0 = voiceClips(store).length;
    const plays = () => lineTakes(store.get(), part).spans.map((s) => s.plays);
    pick(store, { part, line: lines[0], take: a[0] });
    pick(store, { part, line: lines[1], take: a[1] });
    pick(store, { part, line: lines[3], take: a[0] });
    assert.deepEqual(plays(), [1, 2, 3, 1]);
    pick(store, { part, line: lines[1], take: a[2] });
    assert.deepEqual(plays(), [1, 3, 3, 1]);
    pick(store, { part, line: lines[1], take: a[1] });
    assert.deepEqual(plays(), [1, 2, 3, 1]);
    const again = planLinePick(store.get(), { part, line: lines[1], take: a[1] });
    assert.ok(!again.error && !again.ops.length && /already/.test(again.say), again.say);
    for (const line of [lines[0], lines[1], lines[3]]) pick(store, { part, line, take: a[2] });
    assert.deepEqual(plays(), [3, 3, 3, 3]);
    assert.equal(voiceClips(store).length, n0, 'the cuts that no longer change the take are joined up again');
    // (the guitar under it untouched throughout)
    assert.equal(takeGroups(store.get(), { section: part, side: 'L' }).length, 1);
  });
  test('a take that stopped short: picked where it sang, refused where it didn’t', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part, length: 8, tail: 0 })];
    const lt = lineTakes(store.get(), part);
    assert.deepEqual(
      lt.spans.map((s) => s.sung),
      [[1, 2], [1, 2], [1], [1]],
    );
    const no = planLinePick(store.get(), { part, line: lines[3], take: a[1] });
    assert.ok(no.error && /doesn’t reach line 4/.test(no.say), no.say);
    pick(store, { part, line: lines[0], take: a[0] });
    assert.deepEqual(
      lineTakes(store.get(), part).spans.map((s) => s.plays),
      [1, 2, 1, 1],
    );
  });
  test('refused plainly: a take that isn’t the part’s, a line with no time, a part with no voice takes', () => {
    const { store, part, lines } = chorus({ times: [0.5, 4.5, null, 12.5] });
    let pl = planLinePick(store.get(), { part, line: lines[1], take: 'a_nothing' });
    assert.ok(pl.error && /no voice takes/.test(pl.say), pl.say);
    voiceTake(store, { part });
    pl = planLinePick(store.get(), { part, line: lines[1], take: 'a_nothing' });
    assert.ok(pl.error && /isn’t one of Chorus’s voice takes/.test(pl.say), pl.say);
    const a = voiceTakesOf(store.get(), part)[0].asset;
    pl = planLinePick(store.get(), { part, line: lines[2], take: a });
    assert.ok(pl.error && /Line 3 of Chorus has no time yet/.test(pl.say), pl.say);
    // (a line with no time is sung inside the one before it: that line's span runs on over it)
    assert.deepEqual(
      lineSpans(store.get(), part).spans.map((s) => [s.from, s.to]),
      [
        [0, 4.5],
        [4.5, 12.5],
        [null, null],
        [12.5, 16],
      ],
    );
  });
});

describe('where a line’s join falls', () => {
  // levels from real buffers: each take its fake.js voice
  const bufs = new Map();
  const levels = (asset, from, to) => (bufs.has(asset) ? levelsOf(bufs.get(asset), SR, from, to) : null);
  test('without levels, the line’s start as written; the first line has none (the part’s 1)', () => {
    const { store, part, lines } = chorus();
    voiceTake(store, { part });
    assert.deepEqual(joinOf(store.get(), { part, line: lines[2] }), { beat: 8.5, loud: false });
    assert.equal(joinOf(store.get(), { part, line: lines[0] }), null);
  });
  test('with levels, back into the breath before the line; ran together, it says the join may click', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    bufs.set(a[0], sung({ seed: 3 }));
    bufs.set(a[1], sung({ seed: 9, vowel: 'o' }));
    for (const i of [1, 2, 3]) {
      const j = joinOf(store.get(), { part, line: lines[i], levels });
      assert.ok(
        j.beat < LINE_AT[i] && j.beat >= LINE_AT[i] - 1,
        `line ${i + 1}: the join at ${j.beat}, in the beat before ${LINE_AT[i]}`,
      );
      assert.equal(j.loud, false);
    }
    const run = chorus();
    const b = [voiceTake(run.store, { part: run.part }), voiceTake(run.store, { part: run.part })];
    bufs.set(b[0], sung({ seed: 3, breath: false }));
    bufs.set(b[1], sung({ seed: 9, vowel: 'o', breath: false }));
    const j = joinOf(run.store.get(), { part: run.part, line: run.lines[2], levels });
    assert.equal(j.loud, true);
    const pl = planLinePick(run.store.get(), { part: run.part, line: run.lines[2], take: b[0], levels });
    assert.match(pl.say, /runs into the one before; the join may click/);
  });
  test('a cut already there holds the join (no sliver between two cuts a hair apart)', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    bufs.set(a[0], sung({ seed: 3 }));
    bufs.set(a[1], sung({ seed: 9, vowel: 'o' }));
    const first = pick(store, { part, line: lines[1], take: a[0], levels });
    // (a third take: the quietest point moves, the cut stays)
    const c = voiceTake(store, { part });
    bufs.set(c, sung({ seed: 21, vowel: 'e' }));
    assert.equal(joinOf(store.get(), { part, line: lines[1], levels }).beat, first.from);
  });
});

describe('the comp marks', () => {
  test('a mark on a take of a line, the same again takes it off; one step each, undone exactly; per part', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    const before = song(store);
    let pl = planLineMark(store.get(), { part, line: lines[2], take: a[0], mark: 'flat' });
    assert.equal(pl.label, 'Chorus, line 3: take 1, flat');
    assert.ok(store.dispatch(pl.ops, { by: 'you', label: pl.label }).ok);
    assert.deepEqual(store.get().room.parts[part].marks, { [lines[2]]: { [a[0]]: 'flat' } });
    const plays = heard(store);
    pl = planLineMark(store.get(), { part, line: lines[2], take: a[1], mark: 'unsure' });
    assert.ok(store.dispatch(pl.ops, { by: 'you' }).ok);
    pl = planLineMark(store.get(), { part, line: lines[2], take: a[0], mark: 'flat' });
    assert.ok(store.dispatch(pl.ops, { by: 'you' }).ok);
    assert.deepEqual(store.get().room.parts[part].marks, { [lines[2]]: { [a[1]]: 'unsure' } });
    assert.deepEqual(heard(store), plays, 'a mark changes nothing that plays');
    store.undo();
    store.undo();
    store.undo();
    assert.equal(song(store), before);
    const bad = planLineMark(store.get(), { part, line: lines[2], take: a[0], mark: 'great' });
    assert.ok(bad.error && !bad.ops.length);
  });
  test('a marked line taken off the paper doesn’t jam the part’s marks; undone, all of it comes back', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    let pl = planLineMark(store.get(), { part, line: lines[1], take: a[0], mark: 'no' });
    assert.ok(store.dispatch(pl.ops, { by: 'you' }).ok);
    const sec = store.get().sheet.sections[0].id;
    assert.ok(store.dispatch([{ type: 'sheet.line.remove', section: sec, line: lines[1] }], { by: 'you' }).ok);
    const before = song(store);
    pl = planLineMark(store.get(), { part, line: lines[2], take: a[1], mark: 'sharp' });
    const r = store.dispatch(pl.ops, { by: 'you' });
    assert.ok(r.ok, r.error);
    assert.deepEqual(store.get().room.parts[part].marks, { [lines[2]]: { [a[1]]: 'sharp' } });
    // (the stale mark went in the same step: its undo puts it back, and the line's undo after it)
    const u = store.undo();
    assert.ok(u.ok, u.error);
    assert.equal(song(store), before);
    assert.ok(store.undo().ok);
    assert.deepEqual(store.get().room.parts[part].marks, { [lines[1]]: { [a[0]]: 'no' } });
  });
});

describe('a line sung again (a punch) stays a take of the part', () => {
  test('swapped from the punch to another take and back, the punch is still in the margin and on ↑ ↓', () => {
    const { store, part, lines } = chorus();
    const a = [voiceTake(store, { part }), voiceTake(store, { part })];
    // line 3 sung again: from its join to the next line's, the deck's punch, with the ring the recorder keeps
    const p3 = voiceTake(store, { part, start: LINE_AT[2], length: 4, tail: 4 });
    const asset = (t) => t.asset;
    assert.deepEqual(voiceTakesOf(store.get(), part).map(asset), [...a, p3]);
    assert.equal(lineTakes(store.get(), part).spans[2].plays, 3);
    pick(store, { part, line: lines[2], take: a[0] });
    assert.equal(lineTakes(store.get(), part).spans[2].plays, 1);
    assert.deepEqual(voiceTakesOf(store.get(), part).map(asset), [...a, p3], 'the punch is still a take of the part');
    assert.equal(takeGroups(store.get(), { section: part, side: 'V' }).length, 3);
    pick(store, { part, line: lines[2], take: p3 });
    assert.equal(lineTakes(store.get(), part).spans[2].plays, 3);
    // (a take of the part before, its ring muted in this one, is still no take of it)
    assert.equal(lineTakes(store.get(), part).spans[0].plays, 2);
  });
});

describe('rendered (Node)', () => {
  const take = [sung({ seed: 3 }), sung({ seed: 9, vowel: 'o' }), sung({ seed: 21, vowel: 'e' })];
  function sungChorus({ dry = false } = {}) {
    const c = chorus();
    const a = take.map(() => voiceTake(c.store, { part: c.part }));
    const assets = Object.fromEntries(a.map((id, i) => [id, { sr: SR, channels: [take[i]] }]));
    assets.a_strum = { sr: SR, channels: [new Float32Array(SR * 20)] };
    const bufs = new Map(a.map((id, i) => [id, take[i]]));
    const levels = (asset, from, to) => (bufs.has(asset) ? levelsOf(bufs.get(asset), SR, from, to) : null);
    // (dry: the Voice track without its chain, so a step at a join is the clips' own and nothing the chain did)
    if (dry) {
      const v = voiceTrack(c.store.get());
      const ins = c.store.get().tracks.find((t) => t.id === v).inserts;
      if (ins.length)
        assert.ok(
          c.store.dispatch(
            ins.map((x) => ({ type: 'insert.remove', track: v, insert: x.id })),
            { by: 'you' },
          ).ok,
        );
    }
    return { ...c, a, assets, levels };
  }
  const render = (p, assets) => renderSong(p, { assets, tail: 1 }).channels;
  const same = (x, y) =>
    x.length === y.length && x.every((ch, k) => ch.length === y[k].length && ch.every((v, i) => Object.is(v, y[k][i])));

  test('a comped song renders bit-exact to the same song with its pieces cut and muted by hand', () => {
    const c = sungChorus();
    const hand = createStore(JSON.parse(JSON.stringify(c.store.get())));
    // the comp: line 2 from take 1, line 4 from take 2 (take 3 plays the rest)
    const p2 = pick(c.store, { part: c.part, line: c.lines[1], take: c.a[0], levels: c.levels });
    const p4 = pick(c.store, { part: c.part, line: c.lines[3], take: c.a[1], levels: c.levels });
    // by hand: the folder split at each join (Split splits every take in it), then each piece muted or not
    const v = voiceTrack(hand.get());
    for (const at of [p2.from, p2.to, p4.from]) {
      const clip = hand
        .get()
        .tracks.find((t) => t.id === v)
        .clips.find((x) => !x.mute && x.start < at - 0.25 && clipBodyEnd(x) > at + 0.25);
      assert.ok(hand.dispatch([{ type: 'clip.split', track: v, clip: clip.id, at }], { by: 'you' }).ok);
    }
    const want = (x) => {
      const mid = x.start + 0.5;
      const w = mid >= p2.from && mid < p2.to ? c.a[0] : mid >= p4.from ? c.a[1] : c.a[2];
      return x.asset === w;
    };
    const mutes = hand
      .get()
      .tracks.find((t) => t.id === v)
      .clips.filter((x) => x.kind === 'audio' && !!x.mute === want(x))
      .map((x) => ({ type: 'clip.set', track: v, clip: x.id, patch: { mute: !want(x) } }));
    assert.ok(hand.dispatch(mutes, { by: 'you' }).ok);
    assert.deepEqual(heard(c.store), heard(hand), 'the same pieces play');
    const A = render(c.store.get(), c.assets),
      B = render(hand.get(), c.assets);
    assert.ok(same(A, B), 'bit-exact');
  });

  test('the joins are click-free on fake.js voice: under −45 dBFS, no step sharper than the take’s own', () => {
    const c = sungChorus({ dry: true });
    const picks = [
      pick(c.store, { part: c.part, line: c.lines[1], take: c.a[0], levels: c.levels }),
      pick(c.store, { part: c.part, line: c.lines[2], take: c.a[1], levels: c.levels }),
      pick(c.store, { part: c.part, line: c.lines[3], take: c.a[0], levels: c.levels }),
    ];
    const joins = picks.map((x) => x.from);
    // the level at each join, on every take there: the quietest 50 ms the join sits in (the recordings themselves)
    const atJoin = joins.map((b) => {
      const s = b * SPB;
      return Math.max(
        ...c.a.map((id) => Math.max(...levelsOf(take[c.a.indexOf(id)], SR, LEAD + s - 0.025, LEAD + s + 0.025))),
      );
    });
    // the render: the sharpest sample-to-sample step within 10 ms of each join, against the takes' own sharpest
    const L = render(c.store.get(), c.assets)[0];
    const step = (x, a, b) => {
      let m = 0;
      for (let i = Math.max(1, a); i < Math.min(x.length, b); i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
      return m;
    };
    const own = Math.min(
      ...c.a.map((id, i) => {
        const solo = JSON.parse(JSON.stringify(c.store.get()));
        for (const t of solo.tracks) if (t.id === voiceTrack(solo)) for (const x of t.clips) x.mute = x.asset !== id;
        const r = render(solo, c.assets)[0];
        return step(r, 0, r.length);
      }),
    );
    const steps = joins.map((b) => {
      const k = Math.round(b * SPB * SR);
      return step(L, k - SR / 100, k + SR / 100);
    });
    const db = (x) => (20 * Math.log10(x)).toFixed(1);
    console.log(
      `# joins at beats ${joins.join(', ')}: level ${atJoin.map((x) => x.toFixed(1)).join(', ')} dBFS; peak step ${steps.map(db).join(', ')} dBFS against the takes' own ${db(own)} dBFS`,
    );
    assert.ok(
      atJoin.every((x) => x < QUIET_DB),
      `every join under ${QUIET_DB} dBFS (${atJoin.map((x) => x.toFixed(1)).join(', ')})`,
    );
    assert.ok(
      steps.every((x) => x <= own),
      `no step at a join sharper than the take's own (${steps.map(db).join(', ')} vs ${db(own)} dBFS)`,
    );
  });
});
