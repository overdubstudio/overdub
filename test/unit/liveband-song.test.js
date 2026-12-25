// The jam becomes a song (core/liveband/song.js): on every simulated session the project opens as it is, your part is what
// you played, the sections add up, the chorus has more in it than the verse, and it ends on a hit.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../../app/src/devices/builtin/index.js';
import '../../app/src/devices/guitar/index.js';
import { getDevice } from '../../app/src/devices/registry.js';
import { cleanProject, validateProject, songSize, sizeError, HOUSE } from '../../app/src/core/project.js';
import { beatToSec } from '../../app/src/core/music.js';
import { sessionToSong, summaryLines } from '../../app/src/core/liveband/song.js';
import { createBrain } from '../../app/src/core/liveband/brain/index.js';
import { rigFor } from '../../app/src/core/liveband/rigs.js';
import { simulate } from '../../tools/liveband/sim.js';
import { scenes } from '../../tools/liveband/scenes.js';
import { toSession } from '../../tools/liveband/session.js';

const runs = new Map(scenes().map((s) => [s.id, toSession(simulate(createBrain, s))]));
const songs = new Map([...runs].map(([id, s]) => [id, sessionToSong(s, { seed: 1 })]));
const track = (p, name) => p.tracks.find((t) => t.name === name),
  json = (x) => JSON.parse(JSON.stringify(x));
const notesOf = (t) => (t ? t.clips.flatMap((c) => c.notes.map((n) => ({ ...n, t: n.t + c.start }))) : []);

function opens(id, { project: p, summary, plan }) {
  assert.deepEqual(validateProject(p), [], id);
  assert.equal(sizeError(songSize(p)), null, id);
  const warned = [],
    c = cleanProject(json(p), { warn: (w) => warned.push(w.message) });
  assert.deepEqual(warned, [], id);
  assert.deepEqual(json(c.tracks), json(p.tracks), `${id}: cleaning changes nothing`);
  assert.deepEqual(json(c.sections), json(p.sections));
  assert.deepEqual(json(c.master), json(p.master));
  let at = 0;
  for (const s of p.sections) {
    assert.equal(s.start, at, `${id}: ${s.name} starts where the last one ended`);
    at += s.length;
  }
  assert.equal(at, (plan.bars * (p.meter[0] * 4)) / p.meter[1]);
  for (const t of p.tracks) {
    if (t.instrument) assert.ok(getDevice(t.instrument.device), `${id}: ${t.instrument.device}`);
    for (const x of t.inserts) {
      const d = getDevice(x.device);
      assert.ok(d, x.device);
      for (const k of Object.keys(x.params))
        assert.ok(
          d.params.some((q) => q.key === k),
          `${x.device} ${k}`,
        );
    }
    let end = -1;
    for (const k of t.clips) {
      assert.ok(k.start >= end - 1e-3, `${id}: ${t.name}'s clips overlap`);
      end = k.start + k.length;
      for (const n of k.notes || [])
        assert.ok(
          n.t >= 0 && n.t < k.length + 1e-6 && n.d > 0 && n.v > 0 && n.v <= 1 && n.p >= 0 && n.p < 128,
          `${id}: ${t.name} ${JSON.stringify(n)}`,
        );
    }
    assert.ok(end <= at + 1e-3, `${id}: ${t.name} runs past the end`);
    assert.ok(t.gain >= -24 && t.gain <= 8, `${id}: ${t.name} at ${t.gain} dB`);
  }
  for (const s of summary) assert.match(s, /^[A-Z0-9].*\.$/s, s);
  assert.doesNotMatch(summary.join(' '), /!|undefined|NaN|null/);
}

test('every session opens as a song, the same one twice', () => {
  for (const [id, song] of songs) {
    opens(id, song);
    const again = sessionToSong(runs.get(id), { seed: 1 });
    assert.deepEqual(json(again.project.tracks), json(song.project.tracks), id);
    assert.deepEqual(again.summary, song.summary);
  }
});

test('a real jam comes out between about a minute and three and a half', () => {
  for (const [id, { plan }] of songs)
    if (id !== 'nobody') assert.ok(plan.seconds > 75 && plan.seconds < 215, `${id}: ${plan.seconds}`);
});

test('your part is what you played: the same notes, cut and placed, and what moved is counted', () => {
  for (const [id, { project, plan }] of songs) {
    const yours = track(project, 'You'),
      jam = runs.get(id).player.notes;
    if (!yours) {
      assert.equal(id, 'nobody');
      continue;
    }
    assert.ok(yours.by === 'you' && yours.clips.every((c) => c.by === 'you'));
    let moved = 0,
      n = 0;
    const at = [];
    for (const s of plan.sections) {
      let k = s.bar - 1;
      for (const [a, z] of s.from) {
        at.push({ song: k * 4, jam: (a - 1) * 4, len: (z - a + 1) * 4 });
        k += z - a + 1;
      }
    }
    for (const x of notesOf(yours)) {
      const from = at.filter((r) => x.t >= r.song - 0.13 && x.t < r.song + r.len);
      n++;
      const d = Math.min(
        ...from.map((r) =>
          Math.min(
            9,
            ...jam
              .filter((y) => y.p === x.p && Math.abs(y.d - x.d) < 0.001 && Math.abs(y.v - x.v) < 0.001)
              .map((y) => Math.abs(y.t - r.jam - (x.t - r.song))),
          ),
        ),
      );
      assert.ok(d < 0.07, `${id}: a note at ${x.t} you never played there`);
      if (d > 0.002) moved++;
    }
    assert.ok(n > 0 && (moved === 0) === (plan.tidied === 0), `${id}: ${moved} moved, ${plan.tidied} said`);
  }
});

test('the chorus lifts: more notes, played harder, than the first verse', () => {
  for (const [id, { project: p, plan }] of songs) {
    const weight = (s) =>
      p.tracks
        .filter((t) => t.name !== 'You')
        .reduce(
          (a, t) =>
            a +
            notesOf(t)
              .filter((n) => n.t >= (s.bar - 1) * 4 && n.t < (s.bar - 1 + s.bars) * 4)
              .reduce((x, n) => x + n.v * n.v, 0),
          0,
        ) / s.bars;
    const v = plan.sections.find((s) => s.role === 'verse'),
      c = plan.sections.filter((s) => s.role === 'chorus').at(-1);
    assert.ok(weight(c) > weight(v) * 1.2, `${id}: ${weight(c)} over ${weight(v)}`);
  }
});

test('everyone lands the last hit, and nothing is played after it', () => {
  for (const [id, { project: p, plan }] of songs) {
    const t = (plan.sections.at(-1).bar - 1) * 4;
    for (const name of ['Drums', 'Bass']) {
      const ns = notesOf(track(p, name)).filter((n) => n.t >= t - 0.001);
      assert.ok(ns.length && ns.every((n) => n.t < t + 0.1), `${id}: ${name}`);
    }
  }
});

test('a chorus you called is the chorus', () => {
  const s = runs.get('told'),
    { plan, summary } = sessionToSong({
      ...s,
      log: { ...s.log, directions: [{ do: 'section', name: 'chorus', beat: 46.6 }] },
    });
  const c = plan.sections.find((s) => s.role === 'chorus');
  assert.ok(
    c.from.every(([a]) => a >= 13),
    JSON.stringify(c.from),
  );
  assert.match(summary.join(' '), /where you called it/);
});

test('twenty seconds, one bar, nobody and nothing are songs too', () => {
  const s = runs.get('funk-vamp'),
    cut = (bars) => ({
      ...s,
      length: bars * 4,
      player: { ...s.player, notes: s.player.notes.filter((n) => n.t < bars * 4) },
      band: Object.fromEntries(Object.entries(s.band).map(([k, ns]) => [k, ns.filter((n) => n.t < bars * 4)])),
      log: { ...s.log, bars: s.log.bars.slice(0, bars) },
    });
  for (const bars of [1, 2, 3, 5, 8]) {
    const r = sessionToSong(cut(bars));
    opens(`${bars} bars`, r);
    assert.ok(r.plan.seconds < 80);
  }
  opens('nothing', sessionToSong({}));
  opens('no band', sessionToSong({ ...s, band: {} }));
  opens('no log', sessionToSong({ ...s, log: {} }));
  opens('three four', sessionToSong({ ...s, meter: [3, 4] }));
  const quiet = songs.get('nobody');
  assert.equal(track(quiet.project, 'You'), undefined);
  assert.match(quiet.summary[0], /sat this one out/);
  assert.ok(track(sessionToSong({}).project, 'Drums'));
  const stand = sessionToSong({ ...s, player: { ...s.player, standIn: true } });
  assert.equal(track(stand.project, 'You').by, HOUSE);
});

test('a recording is cut, never stretched: the song keeps its seconds', () => {
  const s = {
      ...runs.get('speeds-up'),
      tempo: Array.from({ length: 28 }, (_, i) => ({
        beat: i ? 3 + i * 4 : 0,
        bpm: 90 + 8 * Math.min(1, Math.max(0, (i - 8) / 8)),
      })),
    },
    offset = 0.4,
    sec = (b) => {
      let t = 0;
      s.tempo.forEach((x, i) => {
        const z = Math.min(b, s.tempo[i + 1]?.beat ?? Infinity);
        if (z > x.beat) t += ((z - x.beat) * 60) / x.bpm;
      });
      return t;
    };
  const beatAt = (x) => {
    let lo = 0,
      hi = s.length;
    for (let i = 0; i < 50; i++) {
      const m = (lo + hi) / 2;
      if (sec(m) < x) lo = m;
      else hi = m;
    }
    return lo;
  };
  const r = sessionToSong({
      ...s,
      rig: rigFor(s.style, { player: 'audio' }),
      player: {
        kind: 'audio',
        asset: 'a_x',
        start: 0,
        length: s.length,
        offset,
        assetInfo: { duration: sec(s.length) + 1 },
      },
    }),
    p = r.project;
  opens('audio', r);
  const you = track(p, 'You');
  assert.equal(you.kind, 'audio');
  assert.ok(p.assets.a_x && p.tempoMap);
  for (const c of you.clips) {
    // where the recording's bar lines fall while this clip plays, in seconds, against the song's
    const t0 = beatToSec(p, c.start),
      src = beatAt(c.offset - offset),
      first = Math.ceil(src / 4 - 0.02) * 4;
    for (let k = 0; first + k < src + c.length - 0.5; k++)
      assert.ok(
        Math.abs(sec(first + k) + offset - c.offset - (beatToSec(p, Math.round(c.start) + k) - t0)) < 0.004,
        `clip at ${c.start}, beat ${k}`,
      );
  }
  assert.match(r.summary.join(' '), /the song moves with you/);
});

test('the last word: a tag, a second verse that is not the first, nothing a semitone off a chord you hold, and lines that are true', () => {
  for (const [id, { project: p, plan, summary }] of songs) {
    assert.deepEqual(summaryLines(runs.get(id), { seed: 1 }), summary);
    assert.doesNotMatch(summary.join(' '), /solo/i);
    const you = notesOf(track(p, 'You') || { clips: [] }),
      tag = plan.sections.find((s) => s.role === 'tag');
    assert.equal(!!tag, /falls away/.test(summary.join(' ')), id);
    assert.equal(/on mallets/.test(summary.join(' ')), !!track(p, 'Double')?.clips.some((c) => c.start === 0), id);
    const chords = [];
    for (const n of you.slice().sort((a, b) => a.t - b.t)) {
      const g = chords.at(-1);
      if (g && n.t - g[0].t < 0.09) g.push(n);
      else chords.push([n]);
    }
    for (const g of chords.filter((x) => new Set(x.map((n) => n.p % 12)).size >= 3))
      for (const name of ['Keys', 'Guitar', 'Strings', 'Horns', 'Pad'])
        for (const n of notesOf(track(p, name) || { clips: [] })) {
          const over = Math.min(n.t + n.d, ...g.map((x) => x.t + x.d)) - Math.max(n.t, g[0].t);
          if (over < 0.6 || g.some((x) => (x.p - n.p) % 12 === 0)) continue;
          assert.ok(
            !g.some((x) => [1, 11].includes((((x.p - n.p) % 12) + 12) % 12)),
            `${id}: ${name} ${n.p} at ${n.t}`,
          );
        }
  }
});
