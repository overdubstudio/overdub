// The live band's host without a page (core/liveband/host.js): the grid, the lead, the loop that asks the brain for each
// 16th, directions and the bar they land on, a stall, the count-in, and the session; and what a hand can play in the
// Band room (ui/liveband/player.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGrid,
  createLead,
  createHost,
  createCountIn,
  sessionToRaw,
  summarize,
  PARTS,
} from '../../app/src/core/liveband/host.js';
import { createBrain } from '../../app/src/core/liveband/plain.js';
import { createProject, cleanProject } from '../../app/src/core/project.js';
import { checkAnchors, inScale } from '../../app/src/core/music.js';
import { parseChord } from '../../app/src/core/jam.js';
import { padsFor, voicing, leadNotes, standIn } from '../../app/src/ui/liveband/player.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is ${b}`);
const RIG = Object.fromEntries(
  [...PARTS, 'you'].map((p) => [
    p,
    { name: p, device: 'core.poly', params: {}, inserts: [{ device: 'core.eq', params: {} }], gain: -3, pan: 0 },
  ]),
);
const E = { root: 'E', scale: 'minor' };
// plays the host on a pretend clock: a tick every `gap` s until `sec`
const play = (host, { sec, gap = 0.02, ahead = 0.08, from = 0, stalls = [] }) => {
  const out = [];
  for (let t = from; t < sec; t += gap) {
    if (stalls.some(([a, b]) => t >= a && t < b)) continue;
    out.push(...host.advance({ now: t, until: t + ahead, heard: host.grid.beatAt(t - 0.03) }));
  }
  return out;
};
const make = (o = {}) =>
  createHost({
    createBrain,
    style: 'funk',
    key: E,
    tempo: 120,
    sec0: 0.1,
    rig: { ...RIG, master: { gain: 0, inserts: [] } },
    ...o,
  });

test('the grid holds through a change of speed, both ways', () => {
  const g = createGrid(120, 1);
  near(g.secAt(4), 3);
  g.setTempo(4, 60);
  near(g.secAt(5), 4);
  near(g.beatAt(4), 5);
  near(g.beatAt(2), 2);
  near(g.secAt(-1), 0.5);
  assert.equal(g.setTempo(2, 90), false, 'never rewrites what was already played');
  assert.deepEqual(g.list(), [
    { beat: 0, bpm: 120 },
    { beat: 4, bpm: 60 },
  ]);
});

test('every 16th is asked for once, in order, before it sounds, with now behind it', () => {
  const asked = [],
    brain = {
      plan(now, from, to) {
        asked.push([now, from, to]);
        return { notes: [{ part: 'drums', p: 42, t: from, d: 0.1, v: 0.5 }] };
      },
      state: () => ({}),
      log: () => ({ bars: [], directions: [] }),
      hear() {},
      tell() {},
    };
  const host = make({ createBrain: () => brain }),
    notes = play(host, { sec: 6 });
  asked.forEach(([now, from, to], i) => {
    near(from, i * 0.25);
    near(to - from, 0.25);
    assert.ok(now <= from);
  });
  assert.equal(host.stats.late, 0);
  notes.forEach((n) => near(n.on, host.grid.secAt(n.beat)));
});

test('a stall loses hits, never the grid', () => {
  const host = make(),
    notes = play(host, { sec: 8, stalls: [[3, 3.6]] });
  assert.ok(host.stats.late > 0 && host.stats.dropped > 0);
  const after = notes.filter((n) => n.part === 'drums' && n.on > 4);
  assert.ok(after.length > 10);
  after.forEach((n) => near(n.on, host.grid.secAt(n.beat)));
  near(host.frontier % 0.25, 0);
});

test('the lead opens at a hiccup and closes again', () => {
  const l = createLead();
  let t = 0;
  for (let i = 0; i < 100; i++) l.tick((t += 20));
  l.tick((t += 180));
  assert.ok(l.value > 0.2, `${l.value}`);
  for (let i = 0; i < 1500; i++) l.tick((t += 20));
  assert.ok(l.value <= 0.07, `${l.value}`);
});

test('the brain’s tempo is the grid’s from that 16th on, and the session has it', () => {
  const host = make({
    createBrain: (o) => {
      const b = createBrain(o);
      return { ...b, plan: (n, f, t) => ({ ...b.plan(n, f, t), ...(f === 8 ? { tempo: 100 } : {}) }) };
    },
  });
  play(host, { sec: 9 });
  assert.deepEqual(host.session().tempo, [
    { beat: 0, bpm: 120 },
    { beat: 8, bpm: 100 },
  ]);
});

test('a direction says the bar it lands on; a player sat out is silent from there and back when asked', () => {
  const host = make();
  play(host, { sec: 2.6 });
  const r = host.tell({ do: 'part', part: 'bass', on: false });
  assert.equal(r.lands, 8);
  assert.equal(r.bar, 3);
  assert.equal(host.isOff('bass'), true);
  play(host, { from: 2.6, sec: 8.6 });
  const back = host.tell({ do: 'full' });
  play(host, { from: 8.6, sec: 14 });
  const b = host.session().band.bass;
  assert.ok(b.some((n) => n.t < 8) && !b.some((n) => n.t >= 8 && n.t < back.lands) && b.some((n) => n.t >= back.lands));
  assert.equal(host.isOff('bass'), false);
});

test('a brain that throws doesn’t stop the clock', () => {
  const host = make({
    createBrain: (o) => {
      const b = createBrain(o);
      return {
        ...b,
        plan: (n, f, t) => {
          if (f === 2) throw new Error('no');
          return b.plan(n, f, t);
        },
        tell() {
          throw new Error('no');
        },
      };
    },
  });
  assert.doesNotThrow(() => {
    play(host, { sec: 4 });
    host.tell({ do: 'drop' });
  });
  assert.equal(host.stats.errors, 2);
  assert.ok(host.frontier > 7);
});

test('counting it in: four even beats give the speed and the 1; a stray start doesn’t', () => {
  const c = createCountIn(),
    at = (ts) => ts.map((t) => c.push(t));
  let r = at([10, 10.02, 10.5, 11, 11.02, 11.5]).at(-1);
  near(r.bpm, 120, 0.1);
  near(r.one, 12, 1e-6);
  r = at([0, 0.9, 1.4, 1.91, 2.4]);
  assert.ok(r.slice(0, 4).every((x) => !x));
  near(r[4].one, 2.9, 0.02);
  assert.equal(at([20, 25, 30, 35]).at(-1), null, 'four notes far apart aren’t a count');
});

test('the session is the contract’s, cut where the player stopped, and becomes a song that loads', () => {
  const host = make({
    createBrain: (o) => {
      const b = createBrain(o);
      return { ...b, plan: (n, f, t) => ({ ...b.plan(n, f, t), ...(f === 4 ? { tempo: 112 } : {}) }) };
    },
  });
  host.hear({ type: 'on', id: 1, p: 52, v: 0.8, beat: 1 });
  host.hear({ type: 'off', id: 1, beat: 2 });
  host.hear({ type: 'on', id: 2, p: 55, v: 0.8, beat: 9 });
  play(host, { sec: 6 });
  const s = host.session({ beat: 10 });
  for (const k of ['style', 'seed', 'meter', 'key', 'tempo', 'length', 'rig', 'player', 'band', 'log'])
    assert.ok(k in s, k);
  assert.equal(s.length, 12);
  assert.deepEqual(
    s.player.notes.map((n) => [n.p, n.t, n.d]),
    [
      [52, 1, 1],
      [55, 9, 1],
    ],
  );
  for (const p of PARTS) assert.ok(s.band[p].every((n) => n.t < 10));
  assert.equal(summarize(s).bars, 3);
  const p = sessionToRaw(s, { createProject }),
    clean = cleanProject(JSON.parse(JSON.stringify(p)));
  assert.equal(checkAnchors(p.tempoMap.anchors), null);
  assert.deepEqual(clean.tempoMap.anchors, p.tempoMap.anchors);
  assert.deepEqual(
    clean.tracks.map((t) => t.name),
    ['You', 'Drums', 'Bass', 'Keys'],
  );
  assert.equal(clean.tracks[0].clips[0].by, 'you');
  assert.equal(clean.tracks[1].clips[0].by, 'overdub');
  assert.equal(clean.tracks[1].clips[0].notes.length, s.band.drums.length);
});

test('a recorded take is an audio track with its asset named', () => {
  const host = make();
  play(host, { sec: 4 });
  const s = host.session({
      player: {
        kind: 'audio',
        asset: 'a_take',
        start: 0,
        length: 8,
        offset: 0,
        assetInfo: { sr: 48000, channels: 1, duration: 4 },
      },
    }),
    p = cleanProject(sessionToRaw(s, { createProject }));
  assert.equal(p.tracks[0].kind, 'audio');
  assert.equal(p.tracks[0].clips[0].asset, 'a_take');
  assert.equal(p.assets.a_take.duration, 4);
});

test('the pads are real chords in the key, playable, and the lead sits in it', () => {
  for (const style of ['funk', 'neosoul', 'rock', 'pop', 'lofi', 'jazz', 'reggae'])
    for (const key of [E, { root: 'Bb', scale: 'major' }, { root: 'D', scale: 'dorian' }]) {
      const pads = padsFor(key, style);
      assert.equal(pads.length, 7);
      for (const c of pads) {
        const ch = parseChord(c.name);
        assert.ok(ch, c.name);
        assert.ok(
          ch.pcs.every((pc) => inScale(pc, key)),
          `${c.name} in ${key.root} ${key.scale}`,
        );
        for (const sound of ['guitar', 'keys']) {
          const v = voicing(c.name, sound);
          assert.ok(
            v.length >= 4 && v[0] >= 38 && v.at(-1) <= 80 && v.every((p) => ch.pcs.includes(p % 12)),
            `${c.name}: ${v}`,
          );
          assert.ok(
            ch.pcs.every((pc) => v.some((p) => p % 12 === pc)),
            `${c.name} whole on ${sound}: ${v}`,
          );
        }
      }
      assert.ok(leadNotes(key, 12).every((n) => inScale(n.p, key)));
    }
  assert.deepEqual(
    padsFor({ root: 'A', scale: 'blues' }, 'blues')
      .map((c) => c.name)
      .filter((n) => /^[ADE]/.test(n)),
    ['A7', 'D7', 'E7'],
  );
});

test('the stand-in is the same every time for a seed, and leaves its two bars', () => {
  const a = standIn({ key: E, style: 'funk', seed: 3 }),
    b = standIn({ key: E, style: 'funk', seed: 3 });
  assert.deepEqual(a, b);
  assert.ok(!a.some((n) => n.t > 96.1 && n.t < 103.9));
  assert.ok(a.every((n, i) => !i || n.t >= a[i - 1].t));
});
