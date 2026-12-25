// The music video's pure parts: the footage found in sync with its take by ear (app/src/video/align.js), and the cut
// read off the song (app/src/video/cut.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { align, envelope } from '../../app/src/video/align.js';
import { cutOf } from '../../app/src/video/cut.js';
import { safe } from '../../app/src/video/index.js';
import { videoDir } from '../../server/mcp.js';
import { rng } from '../../app/src/core/transforms.js';

const SR = 48000;
// a guitar-ish take: plucks that decay, at uneven times, over a little noise (seeded)
function take(seconds, seed = 7) {
  const r = rng(seed),
    x = new Float32Array(Math.round(seconds * SR));
  let t = 0.2;
  while (t < seconds - 0.5) {
    const f = 82 + r() * 300,
      i0 = Math.round(t * SR);
    for (let i = 0; i < SR * 0.6 && i0 + i < x.length; i++)
      x[i0 + i] += 0.5 * Math.exp(-i / (SR * 0.15)) * Math.sin((2 * Math.PI * f * i) / SR);
    t += 0.18 + r() * 0.5;
  }
  for (let i = 0; i < x.length; i++) x[i] += (r() - 0.5) * 0.002;
  return x;
}
// the footage's sound: the take starting `at` seconds in, a little lower, a different noise, and a lossy-codec-ish
// smear (a 3-tap average)
function footage(ref, at, extra = 1, seed = 11) {
  const r = rng(seed),
    n = Math.round((ref.length / SR + at + extra) * SR),
    y = new Float32Array(n),
    o = Math.round(at * SR);
  for (let i = 0; i < ref.length; i++) if (o + i >= 0 && o + i < n) y[o + i] = 0.7 * ref[i];
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) z[i] = (y[i - 1] || 0) * 0.25 + y[i] * 0.5 + (y[i + 1] || 0) * 0.25 + (r() - 0.5) * 0.004;
  return z;
}

test('envelope: the mean level in each millisecond', () => {
  const e = envelope(new Float32Array(480).fill(-0.5), SR);
  assert.equal(e.length, 10);
  assert.ok(Math.abs(e[3] - 0.5) < 1e-6);
});

test('align finds the take in its footage to the sample, from a guess 300 ms out', () => {
  const ref = take(12),
    probe = footage(ref, 0.8123);
  const a = align(ref, probe, SR, { guess: 0.5123 });
  assert.equal(Math.round(a.at * SR), Math.round(0.8123 * SR));
  assert.ok(a.heard && a.score > 0.9, `score ${a.score}`);
});

test('align: footage that started after the take (a negative at)', () => {
  const ref = take(10, 3),
    probe = footage(ref, -0.25, 1, 5);
  const a = align(ref, probe, SR, { guess: -0.1 });
  assert.equal(Math.round(a.at * SR), Math.round(-0.25 * SR));
  assert.ok(a.heard);
});

test('align: a silent take or footage without its sound keeps the clocks’ guess', () => {
  const quiet = align(new Float32Array(SR * 5), footage(take(5), 0.3), SR, { guess: 0.31 });
  assert.deepEqual([quiet.at, quiet.heard], [0.31, false]);
  const deaf = align(take(5), new Float32Array(SR * 7), SR, { guess: 0.2 });
  assert.deepEqual([deaf.at, deaf.heard], [0.2, false]);
});

// a song: Guitar L and Guitar R double the verse, L alone has a chorus take with a tail, one take has no footage
const song = () => ({
  tempo: 120,
  meter: [4, 4],
  sections: [
    { id: 's_v', name: 'Verse', start: 0, length: 16 },
    { id: 's_c', name: 'Chorus', start: 16, length: 16 },
  ],
  tracks: [
    {
      id: 't_l',
      name: 'Guitar L',
      kind: 'audio',
      clips: [
        { id: 'c_l1', kind: 'audio', start: 0, length: 16, asset: 'a_l1', offset: 0.5 },
        { id: 'c_l2', kind: 'audio', start: 16, length: 20, tail: 4, asset: 'a_l2', offset: 0 },
        { id: 'c_l0', kind: 'audio', start: 0, length: 16, asset: 'a_l0', offset: 0, take: 'tk_1', mute: true },
      ],
    },
    {
      id: 't_r',
      name: 'Guitar R',
      kind: 'audio',
      clips: [{ id: 'c_r1', kind: 'audio', start: 0, length: 16, asset: 'a_r1', offset: 0.25 }],
    },
    {
      id: 't_d',
      name: 'Drums',
      kind: 'instrument',
      clips: [{ id: 'c_d', kind: 'notes', start: 0, length: 32, notes: [] }],
    },
    {
      id: 't_x',
      name: 'Scratch',
      kind: 'audio',
      clips: [{ id: 'c_x', kind: 'audio', start: 0, length: 8, asset: 'a_x', offset: 0 }],
    },
  ],
});
const FOOT = {
  a_l1: { id: 'v_l1', at: 1.5, seconds: 12 },
  a_l2: { id: 'v_l2', at: 1, seconds: 14 },
  a_l0: { id: 'v_l0', at: 1, seconds: 10 },
  a_r1: { id: 'v_r1', at: 0.75, seconds: 12 },
};
const of = (a) => FOOT[a] || null;

test('cutOf: the double is a split, the chorus one shot with its tail, the muted take and the unfilmed one left out', () => {
  const c = cutOf(song(), of);
  assert.equal(c.seconds, 18); // (36 beats at 120)
  assert.deepEqual(c.shots.map((s) => s.id).sort(), ['c_l1', 'c_l2', 'c_r1']);
  const l1 = c.shots.find((s) => s.id === 'c_l1');
  assert.deepEqual([l1.from, l1.to, l1.src], [0, 8, 2]); // at 1.5 + offset 0.5
  const l2 = c.shots.find((s) => s.id === 'c_l2');
  assert.deepEqual([l2.from, l2.to, l2.src], [8, 18, 1]); // the tail rings to 18 s, nothing after it on L
  assert.deepEqual(
    c.segments.map((s) => [s.from, s.to, s.layout, s.shots.join('+')]),
    [
      [0, 8, 'split', 'c_l1+c_r1'],
      [8, 18, 'one', 'c_l2'],
    ],
  );
  assert.deepEqual(
    c.sections.map((s) => [s.name, s.from, s.bar]),
    [
      ['Verse', 0, 1],
      ['Chorus', 8, 5],
    ],
  );
});

test('cutOf: only where the footage has picture; a muted track and a solo leave shots out', () => {
  const p = song();
  const short = cutOf(p, (a) => (a === 'a_r1' ? { id: 'v', at: 0, seconds: 3 } : null));
  // footage second = 0 + 0.25 + s: picture until s = 2.75
  assert.deepEqual(
    short.shots.map((s) => [s.id, s.from, s.to]),
    [['c_r1', 0, 2.75]],
  );
  assert.deepEqual(
    short.segments.map((s) => s.layout),
    ['one', 'none'],
  );
  p.tracks[1].mute = true;
  assert.ok(!cutOf(p, of).shots.some((s) => s.track === 't_r'));
  p.tracks[1].mute = false;
  p.tracks[1].solo = true;
  assert.deepEqual(
    cutOf(p, of).shots.map((s) => s.id),
    ['c_r1'],
  );
});

test('cutOf: a tail gives way to the next take on its track', () => {
  const p = song();
  p.tracks[0].clips.push({ id: 'c_l3', kind: 'audio', start: 32, length: 8, asset: 'a_l1', offset: 0 });
  const c = cutOf(p, of);
  assert.equal(c.shots.find((s) => s.id === 'c_l2').to, 16); // body end (32 beats), not the tail's 36
  assert.equal(c.shots.find((s) => s.id === 'c_l3').from, 16);
});

test('cutOf: a split take (the voice and the guitar, filmed once) is one shot, not a split of the same film', () => {
  const p = song();
  // a Voice track whose take was recorded with Guitar L's verse: the same film, lined up (the recorder's split)
  p.tracks.push({
    id: 't_v',
    name: 'Voice',
    kind: 'audio',
    clips: [{ id: 'c_v1', kind: 'audio', start: 0, length: 16, asset: 'a_l1b', offset: 0.5 }],
  });
  const foot = { ...FOOT, a_l1b: FOOT.a_l1 };
  const by = (a) => foot[a] || null;
  p.tracks[1].mute = true; // (Guitar R out: the verse is the one performance)
  const c = cutOf(p, by);
  assert.deepEqual(c.shots.map((s) => s.id).sort(), ['c_l1', 'c_l2', 'c_v1']); // both clips are shots
  assert.deepEqual(
    c.segments.map((s) => [s.from, s.to, s.layout, s.shots.join('+')]),
    [
      [0, 8, 'one', 'c_l1'],
      [8, 18, 'one', 'c_l2'],
    ],
  );
  // the guitar's take muted (another one picked), its voice still plays: the film shows once, as the voice's
  p.tracks[0].clips[0].mute = true;
  assert.deepEqual(cutOf(p, by).segments[0].shots, ['c_v1']);
  // the same film at another moment is a shot of its own
  p.tracks[0].clips[0].mute = false;
  p.tracks.at(-1).clips[0].offset = 2.5;
  const two = cutOf(p, by).segments[0];
  assert.deepEqual([two.layout, two.shots.join('+')], ['split', 'c_l1+c_v1']);
});

// the front room's song: a guitar take over two parts, and voice takes sung over it on the Voice track (above the
// guitars), each filmed; tempo 120, a beat half a second
const sungOver = (voice) => ({
  tempo: 120,
  meter: [4, 4],
  sections: [
    { id: 's_v', name: 'Verse', start: 0, length: 16 },
    { id: 's_c', name: 'Chorus', start: 16, length: 16 },
  ],
  tracks: [
    { id: 't_v', name: 'Voice', kind: 'audio', clips: voice },
    {
      id: 't_l',
      name: 'Guitar L',
      kind: 'audio',
      clips: [{ id: 'c_g', kind: 'audio', start: 0, length: 32, asset: 'a_g', offset: 0 }],
    },
  ],
});
const SUNG = {
  a_g: { id: 'v_g', at: 1, seconds: 30 },
  a_v1: { id: 'v_1', at: 2, seconds: 30 },
  a_v2: { id: 'v_2', at: 1.5, seconds: 30 },
  a_v3: { id: 'v_3', at: 1, seconds: 30 },
};
const sungOf = (a) => SUNG[a] || null;
// a piece of a voice take, as a comp leaves it: its recording from where the take's clip at beat 0 would be
const piece = (id, asset, start, end, mute = false) => ({
  id,
  kind: 'audio',
  start,
  length: end - start,
  asset,
  offset: 0.03 + start * 0.5,
  take: 'tk_comp',
  ...(mute ? { mute: true } : {}),
});

test('cutOf: a voice-only take over a guitar take, both filmed, is a split, the voice first', () => {
  const c = cutOf(sungOver([{ id: 'c_v', kind: 'audio', start: 0, length: 32, asset: 'a_v1', offset: 0.03 }]), sungOf);
  assert.deepEqual(
    c.segments.map((s) => [s.from, s.to, s.layout, s.shots.join('+')]),
    [[0, 16, 'split', 'c_v+c_g']],
  );
});

test('cutOf: a comped vocal’s picture follows the sound, cut at the line joins, no shot under half a second', () => {
  // the verse's lines from takes 1, 2, 1, 3 (joins at beats 3.6, 7.7, 11.6), the chorus all take 2; the others muted
  const voice = [
    piece('c_1a', 'a_v1', 0, 3.6),
    piece('c_2a', 'a_v2', 0, 3.6, true),
    piece('c_2b', 'a_v2', 3.6, 7.7),
    piece('c_1b', 'a_v1', 3.6, 7.7, true),
    piece('c_1c', 'a_v1', 7.7, 11.6),
    piece('c_3a', 'a_v3', 7.7, 11.6, true),
    piece('c_3b', 'a_v3', 11.6, 16),
    piece('c_2c', 'a_v2', 11.6, 32, true),
    piece('c_2d', 'a_v2', 16, 32),
  ];
  const c = cutOf(sungOver(voice), sungOf);
  assert.deepEqual(
    c.segments.map((s) => [s.from, s.to, s.shots[0]]),
    [
      [0, 1.8, 'c_1a'],
      [1.8, 3.85, 'c_2b'],
      [3.85, 5.8, 'c_1c'],
      [5.8, 8, 'c_3b'],
      [8, 16, 'c_2d'],
    ],
  );
  assert.ok(
    c.segments.every((s) => s.layout === 'split' && s.shots[1] === 'c_g'),
    'each beside the guitar',
  );
  // each shot shows its own take's film at the moment that line was sung: footage second = at + offset + into it
  const s2 = c.shots.find((s) => s.id === 'c_2b');
  assert.equal(s2.src, 1.5 + 0.03 + 1.8);
  assert.ok(c.segments.every((s) => s.to - s.from >= 0.5));
});

test('cutOf: a sliver at a join keeps the shot before it (never a flash under half a second)', () => {
  // take 2 plays a fifth of a second (0.4 beats) between two runs of take 1
  const voice = [piece('c_1a', 'a_v1', 0, 8), piece('c_2a', 'a_v2', 8, 8.4), piece('c_1b', 'a_v1', 8.4, 16)];
  const c = cutOf(sungOver(voice), sungOf);
  assert.deepEqual(
    c.segments.map((s) => [s.from, s.to, s.layout, s.shots.join('+')]),
    [
      [0, 4.2, 'split', 'c_1a+c_g'],
      [4.2, 8, 'split', 'c_1b+c_g'],
      [8, 16, 'one', 'c_g'],
    ],
  );
  assert.equal(c.shots.find((s) => s.id === 'c_1a').to, 4.2, 'take 1’s shot held on over the sliver');
  // a gap of a quarter second where one take's piece ends and the next begins: the shot before holds over it
  const gap = cutOf(sungOver([piece('c_1a', 'a_v1', 0, 8), piece('c_2a', 'a_v2', 8.5, 16)]), sungOf);
  assert.deepEqual(
    gap.segments.map((s) => [s.from, s.to, s.shots.join('+')]),
    [
      [0, 4.25, 'c_1a+c_g'],
      [4.25, 8, 'c_2a+c_g'],
      [8, 16, 'c_g'],
    ],
  );
  // a shot of half a second or more is a shot
  const half = cutOf(
    sungOver([piece('c_1a', 'a_v1', 0, 8), piece('c_2a', 'a_v2', 8, 9), piece('c_1b', 'a_v1', 9, 16)]),
    sungOf,
  );
  assert.deepEqual(
    half.segments.filter((s) => s.shots.includes('c_2a')).map((s) => [s.from, s.to]),
    [[4, 4.5]],
  );
  // where the shot before has no picture left for the sliver, the sliver stays as it is
  const short = { ...SUNG, a_v1: { id: 'v_1', at: 0, seconds: 4.1 } };
  const no = cutOf(sungOver(voice), (a) => short[a] || null);
  assert.ok(no.segments.some((s) => s.shots.includes('c_2a')));
});

test('a song called ".." exports into Overdub videos, not over it', () => {
  for (const t of ['..', '.', '...', ' .. ', '../..', '']) {
    assert.doesNotMatch(safe(t), /^\.|\//, t);
    assert.match(videoDir('', safe(t), '/home/me'), /^\/home\/me\/Downloads\/Overdub videos\/[^/]+$/, t);
    assert.match(videoDir('', t, '/home/me'), /^\/home\/me\/Downloads\/Overdub videos\/[^/.][^/]*$/, t);
  }
  assert.equal(safe('Mt. Sorrow vol. 2'), 'Mt. Sorrow vol. 2');
  assert.equal(videoDir('', 'Paper Moon', '/home/me'), '/home/me/Downloads/Overdub videos/Paper Moon');
});
