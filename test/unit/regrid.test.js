// The grid put right after a flip, and loops that follow the song (core/regrid.js, core/loops.js, clip.warp and
// audio/stretch.js), in Node: whatever moves, the recording stays on the notes written to it; a stretched hit lands
// where the map puts it and sounds as it did.
import { test } from 'node:test';
import { createStore } from '../../app/src/core/store.js';
import { createProject, cleanProject } from '../../app/src/core/project.js';
import { beatToSec, beatsPerBar, warpPlan, warpBpm } from '../../app/src/core/music.js';
import {
  beatAt,
  planRegrid,
  planNudge,
  planMark,
  planUnmark,
  planOneTempo,
  firstOne,
} from '../../app/src/core/regrid.js';
import { readLoop, planFollow, tempoInName } from '../../app/src/core/loops.js';
import { stretch } from '../../app/src/audio/stretch.js';
import { createAssets } from '../../app/src/engine/assets.js';
import { stretcherOf } from '../../app/src/engine/stretcher.js';
import { T } from './_t.js';

const ok = T.ok;
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const ops = (s, o, label = 'x') => {
  const r = s.dispatch(o, { by: 'you', label });
  if (!r.ok) throw new Error(r.error);
  return r;
};
// what must not change: how far into the recording each note sounds
const against = (p) => {
  const rec = p.tracks.find((t) => t.id === 't_rec').clips[0];
  const at = (b) => beatToSec(p, b) - beatToSec(p, rec.start) + (rec.offset || 0);
  return p.tracks.find((t) => t.id === 't_keys').clips.flatMap((c) => c.notes.map((n) => at(c.start + n.t)));
};
// a waltz read as 4/4: 24 bars of three, 0.6 s a beat give or take, its first downbeat 1.3 s in, on bar 2
function waltz() {
  const s = createStore(createProject({ title: 'Waltz' }));
  const anchors = [
    { beat: 0, sec: 0 },
    { beat: 4, sec: 2.5 },
  ];
  for (let b = 8; b <= 72; b += 4)
    anchors.push({ beat: b, sec: anchors[anchors.length - 1].sec + 2.4 + 0.03 * Math.sin(b) });
  ops(s, [
    { type: 'asset.add', asset: { id: 'a_rec', name: 'Waltz.wav', duration: 45, sampleRate: 44100, channels: 1 } },
    { type: 'track.add', track: { id: 't_rec', name: 'Original', kind: 'audio' } },
    { type: 'track.add', track: { id: 't_keys', name: 'Keys', kind: 'instrument' } },
    { type: 'tempo.map', map: { anchors, clip: 'c_rec', clipStart: 2 } },
    {
      type: 'clip.add',
      track: 't_rec',
      clip: { id: 'c_rec', kind: 'audio', asset: 'a_rec', start: 2, length: 66, offset: 0 },
    },
    {
      type: 'clip.add',
      track: 't_keys',
      clip: {
        id: 'c_keys',
        kind: 'midi',
        start: 4,
        length: 32,
        notes: [0, 3, 6, 9.5, 21].map((t) => ({ p: 60, t, d: 1, v: 0.8 })),
      },
    },
    { type: 'section.add', section: { name: 'Verse', start: 4, length: 16 } },
  ]);
  return s;
}

test('the meter and the 1 go right after an import, and nothing moves against the recording', () => {
  const s = waltz();
  const before = JSON.stringify({ ...s.get(), meta: 0 });
  const heard = against(s.get());
  const same = () => against(s.get()).every((x, i) => near(x, heard[i], 1e-3));

  const pl = planRegrid(s.get(), { meter: [3, 4] });
  ops(s, pl.ops);
  let p = s.get();
  ok(
    p.meter.join() === '3,4' && near(firstOne(p) % 3, 0, 1e-3),
    `3/4, the first downbeat on a bar line: ${pl.summary}`,
  );
  ok(same(), 'every note still sounds with the moment of the recording it was played to');
  ok(
    p.sections.every((x) => near(x.start % 3, 0) && near(x.length % 3, 0)),
    'the sections are whole bars of three',
  );
  ok(
    p.tempoMap.anchors.slice(1).some((a) => a.beat % 12 === 3),
    'and the new bar lines have marks to nudge',
  );
  s.undo();
  ok(JSON.stringify({ ...s.get(), meta: 0 }) === before, 'one undo puts all of it back');

  ops(s, planRegrid(s.get(), { one: 6 }).ops);
  p = s.get();
  const beat = planRegrid(p, {}).beat;
  ok(same() && near(beat % beatsPerBar(p.meter), 0), 'the 1 is where it was put, the notes still on the recording');
  s.undo();

  // one bar line onto its hit: only the bars either side of it change
  const A = s.get().tempoMap.anchors;
  const n = planNudge(s.get(), 12, A[3].sec + 0.04);
  ops(s, n.ops);
  p = s.get();
  ok(n.ms === 40 && near(beatToSec(p, 12), A[3].sec + 0.04), `a nudge: ${n.summary}`);
  ok(near(beatToSec(p, 8), A[2].sec) && near(beatToSec(p, 40), A[10].sec), 'the other bar lines stay on their hits');
  ok(planNudge(p, 12, 99).ops[0].map.anchors[3].sec < A[4].sec, 'a mark never passes the next one');
  ops(s, planMark(p, 14).ops);
  ops(s, planUnmark(s.get(), 14).ops);
  ok(s.get().tempoMap.anchors.length === A.length, 'a mark put in comes out again');
  const plays = beatToSec(p, 68) - beatToSec(p, 2);
  ops(s, planOneTempo(s.get()).ops);
  const c = s.findClip('c_rec').clip;
  ok(
    !s.get().tempoMap && near((c.length * 60) / s.get().tempo, plays, 0.01),
    'one tempo again: the recording plays the same seconds',
  );
});

test('a recording stays where it was in time, cut or whole, whatever its marks do', () => {
  const s = waltz();
  ops(s, { type: 'clip.split', track: 't_rec', clip: 'c_rec', at: 20 });
  const pieces = (p) => p.tracks.find((t) => t.id === 't_rec').clips;
  // where each piece's own first sample sounds, and where it ends, in song seconds
  const spans = (p) => pieces(p).map((c) => [beatToSec(p, c.start), beatToSec(p, c.start + c.length)]);
  const was = spans(s.get());
  const stays = (what) => {
    const now = spans(s.get());
    ok(
      now.every((x, i) => x.every((v, j) => near(v, was[i][j], 1e-4))),
      `${what}: ${JSON.stringify(now)}`,
    );
  };
  const A = s.get().tempoMap.anchors;
  ops(s, planNudge(s.get(), 4, A[1].sec + 0.04).ops);
  stays('the first mark moved');
  ok(near(beatToSec(s.get(), 4), A[1].sec + 0.04), 'and the bar line is on the hit');
  s.undo();
  ops(s, planNudge(s.get(), 20, A[5].sec + 0.04).ops);
  stays('the mark at the cut moved');
  s.undo();
  ops(s, planUnmark(s.get(), 20).ops);
  stays('the mark at the cut out');
  s.undo();
  ops(s, planOneTempo(s.get()).ops);
  const [a, b] = pieces(s.get());
  ok(near(a.start + a.length, b.start, 1e-4), 'one tempo again: the second piece starts where the first ends');
});

test('one tempo again: a stem with a hole in it stays in step with the rest', () => {
  const s = waltz();
  const clip = { id: 'c_vox', kind: 'audio', asset: 'a_vox', start: 2, length: 66, offset: 0 };
  ops(s, [
    { type: 'asset.add', asset: { id: 'a_vox', name: 'Vocals.wav', duration: 45, sampleRate: 44100, channels: 1 } },
    { type: 'track.add', track: { id: 't_vox', name: 'Vocals', kind: 'audio' } },
    { type: 'clip.add', track: 't_vox', clip },
  ]);
  const vox = () => s.get().tracks.find((t) => t.id === 't_vox').clips;
  ops(s, { type: 'clip.split', track: 't_vox', clip: 'c_vox', at: 20 });
  ops(s, { type: 'clip.split', track: 't_vox', clip: vox()[1].id, at: 40 });
  ops(s, { type: 'clip.remove', track: 't_vox', clip: vox()[1].id });
  ops(s, planOneTempo(s.get()).ops);
  const p = s.get();
  const zero = (c) => beatToSec(p, c.start) - (c.offset || 0);
  const apart = vox().map((c) => Math.abs(zero(c) - zero(s.findClip('c_rec').clip)));
  ok(vox().length === 2 && Math.max(...apart) < 1e-3, `both pieces with the recording (${apart} s apart)`);
});

test('every bar line of 7/8 can be pointed at', () => {
  ok(
    [3.4, 7.1, 10.6].every((x, i) => beatAt(x, 3.5) === (i + 1) * 3.5) && beatAt(4.6, 3.5) === 4.5,
    'the bar lines at 3.5, 7 and 10.5, and the beats counted from them',
  );
  ok(beatAt(5.4, 4) === 5 && beatAt(7.6, 4) === 8 && beatAt(5.4, 4, 0.5) === 5.5, 'whole beats in 4/4 as before');
});

test('a stretch is asked for again when its recording comes late, and a trimmed clip plays the copy there is', async () => {
  const had = globalThis.AudioBuffer;
  globalThis.AudioBuffer = /** @type {any} */ (
    class {
      constructor(o) {
        Object.assign(this, o);
        this.ch = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
      }
      copyToChannel(x, i) {
        this.ch[i].set(x);
      }
      getChannelData(i) {
        return this.ch[i];
      }
    }
  );
  try {
    let buf = null;
    const st = stretcherOf({ get: async () => buf });
    const p = createProject({ title: 'x' });
    const clip = { id: 'c', kind: 'audio', asset: 'a', start: 0, length: 4, offset: 0, warp: { bpm: 100 } };
    const plan = warpPlan(p, clip);
    ok((await st.get(clip, plan)) === null && !st.peek(clip, plan), 'no recording yet');
    buf = new AudioBuffer({ length: 8000 * 3, numberOfChannels: 1, sampleRate: 8000 });
    st.ensure(clip, plan);
    await st.get(clip, plan);
    ok(st.peek(clip, plan)?.at === 0, 'asked again, it is there');
    const cut = { ...clip, start: 1, length: 2, offset: 0.6 };
    const got = st.peek(cut, warpPlan(p, cut));
    ok(got && near(got.at, 0.5, 1e-3), `a trimmed clip starts ${got?.at} s into the copy there is`);
    const other = { ...cut, warp: { bpm: 90 } };
    ok(!st.peek(other, warpPlan(p, other)), 'another speed does not');
    // a recording that comes in after its clip (a guest's take): stretched when it comes, before anyone presses Play
    const assets = createAssets();
    const late = stretcherOf(assets);
    p.tracks = [{ clips: [clip] }];
    late.want(p);
    await new Promise((r) => setTimeout(r, 20));
    await assets.put('a', buf);
    for (let i = 0; i < 100 && !late.peek(clip, plan); i++) await new Promise((r) => setTimeout(r, 20));
    ok(late.peek(clip, plan)?.at === 0, 'ready without an edit or a Play');
  } finally {
    globalThis.AudioBuffer = had;
  }
});

test('a loop follows the song: read, placed in whole bars, split on its own beats', () => {
  ok(tempoInName('Dusty Break 95 bpm.wav') === 95 && tempoInName('Take 2.wav') === null, 'a tempo in a file name');
  const secs = (8 * 60) / 95;
  const r = readLoop(secs, { heard: 189.3, song: 104, bpb: 4 });
  ok(r.bars === 2 && near(r.bpm, 95, 0.01), 'heard at double time, it still reads as 2 bars at 95');

  const s = waltz();
  ops(s, { type: 'tempo.map', map: null, tempo: 104 });
  ops(s, [
    { type: 'asset.add', asset: { id: 'a_loop', name: 'Break.wav', duration: secs, sampleRate: 44100, channels: 1 } },
    {
      type: 'clip.add',
      track: 't_rec',
      clip: { id: 'c_loop', kind: 'audio', asset: 'a_loop', start: 100, length: (secs * 104) / 60, offset: 0 },
    },
  ]);
  ops(s, planFollow(s.get(), { track: 't_rec', clip: 'c_loop', bpm: 95 }).ops);
  const c = s.findClip('c_loop').clip;
  ok(near(c.length, 8, 1e-3) && warpBpm(c) === 95, 'two bars at 95 are two bars of the song');
  const P = warpPlan(s.get(), c).points;
  const end = P[P.length - 1];
  ok(near(end[0] / end[1], 104 / 95, 1e-3) || near(end[1] / end[0], 104 / 95, 1e-3), 'the stretch is 95 over 104');
  ok(
    cleanProject(JSON.parse(JSON.stringify(s.get()))).tracks[0].clips.some((x) => warpBpm(x) === 95),
    'it is saved with the song',
  );
  ops(s, { type: 'project.set', patch: { tempo: 120 } });
  ok(near(s.findClip('c_loop').clip.length, 8, 1e-3), 'and still two bars at another tempo');
});

test('the stretcher: hits land exactly and come out as they went in; a held note keeps its pitch', () => {
  const sr = 44100;
  const x = new Float32Array(sr * 2);
  const hits = [0.25, 0.75, 1.25, 1.75];
  for (const h of hits)
    for (let i = 0; i < 4000; i++)
      x[Math.round(h * sr) + i] += Math.exp(-i / 700) * Math.sin(i * (0.02 + 0.1 * Math.exp(-i / 200)));
  const k = 1.12;
  const go = (y) =>
    stretch({ sr, channels: [y] }, [
      [0, 0],
      [2 * k, 2],
    ])[0];
  const y = go(x);
  let worst = 1;
  for (const h of hits) {
    const a = Math.round(h * sr);
    const b = Math.round(h * k * sr);
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < 1200; i++) {
      xy += x[a + i] * y[b + i];
      xx += x[a + i] ** 2;
      yy += y[b + i] ** 2;
    }
    worst = Math.min(worst, xy / Math.sqrt(xx * yy));
  }
  ok(worst > 0.98, `every hit is on its beat and is the same hit (correlation ${worst.toFixed(4)})`);
  const again = go(x);
  ok(
    y.every((v, i) => v === again[i]),
    'the same audio every time, bit for bit',
  );
  const tone = go(Float32Array.from({ length: sr * 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr)));
  let up = 0;
  let rms = 0;
  for (let i = sr * 0.5; i < sr * 1.5; i++) {
    if (tone[i] <= 0 && tone[i + 1] > 0) up++;
    rms += tone[i] ** 2;
  }
  ok(
    Math.abs(up - 440) <= 1 && near(Math.sqrt(rms / sr), 0.5 / Math.SQRT2, 0.01),
    `A is still A, at its level (${up} Hz)`,
  );
  // (noise is the worst case for overlapping frames: they never agree)
  let q = 7;
  const hiss = Float32Array.from({ length: sr * 2 }, () => {
    q = (Math.imul(q, 1664525) + 1013904223) >>> 0;
    return 0.3 * (q / 2 ** 31 - 1);
  });
  const level = (z) => 10 * Math.log10(z.subarray(sr / 2, sr * 1.5).reduce((a, v) => a + v * v, 0) / sr);
  const lost = level(go(hiss)) - level(hiss);
  ok(Math.abs(lost) < 0.5, `a dense sound keeps its level (${lost.toFixed(2)} dB)`);
});
