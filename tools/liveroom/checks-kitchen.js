// The live room's checks: the kitchen table [stream D] (docs/research/LIVE-ROOM-MODE.md §11.7). Run by
// tools/liveroom-test.js (ONLY=kitchen), whose header says what a checks module exports.
//   (the paper, the offered move and the two inputs' setup, which read no audio: test/unit/liveroom-kitchen.test.js)
//   1. the time and the chords (Node): the analyser on synthesized strummed takes, a voice 5 LU over the guitar, reads
//      the tempo within 3% or offers it as Half as fast, and the paper's chords land within a beat of where they were
//      played on 90% of changes or more; a chorus played twice offers Chorus ×2, a section left out is left out, nothing
//      plays where the paper has no chord; a stretch in free time is said, and the players rest there
//   2. the levels (Node, the canonical renderer; LEVELS=0 skips them): each player under the take by its LU (shaker
//      and cajón -12, bass -9, strings -14, within 1.5); the three finishes in their windows, under -1 dBTP
//   3. the table (muted Chromium on the fast clock, tools/fast-clock.js), three visits, each on its own fake input:
//      speakers   §2.5 end to end in 8 presses, from the door's kitchen table to the send screen: the balance heard from
//                 the input, the work tape with its quiet head trimmed, the read, the shaker kept; Again holds the band
//                 muted, with no count and no click; who wrote what, on the paper and in History; a finish
//      two        the same strums on both channels, then a voice alone, still need a pickup; once a guitar's on 2 it's
//                 offered; picked, a take is two takes lined up in one step by you; Again asks Both, or just the voice?,
//                 and just the voice is a pass on Voice alone over the guitar from the take before
//      counted    Count me in on headphones: the tempo set, a bar of sticks, the shaker under it, the chords read on the
//                 song's grid with no question about the time
import { parseSheet, sheetChords, pasteOps } from '../../app/src/core/liveroom/sheet-text.js';
import { readTape, alignChords, timeWords } from '../../app/src/core/liveroom/tape.js';
import { kitchenOps, planTime, planRead, planPlayer, planKitchenFinish, PLAYERS, PLAYER_ORDER, chordsTimeline, TAKE_LEVEL } from '../../app/src/core/liveroom/kitchen-plans.js';
import { LINES as KLINES } from '../../app/src/core/liveroom/lines/kitchen.js';
import { createStore } from '../../app/src/core/store.js';
import { createProject } from '../../app/src/core/project.js';
import '../../app/src/devices/builtin/index.js';
import { getDevice } from '../../app/src/devices/registry.js';
import { renderSong } from '../../app/src/engine/node/render.js';
import { measure } from '../../app/src/audio/measure.js';
import { strum, voice, mix, rng, SR } from './fake.js';
import { mapBeat, mapSec } from '../../app/src/core/music.js';
import { openRoom, withMark, hearMark, history, atOnce } from './harness.js';
import { offThread } from './work.js';

export const name = 'kitchen';
export const pages = true;

const r2 = (x) => Math.round(x * 100) / 100;

/* ------------------------------------------------------------------------------------------------ fixtures */
const UG = `Paper Moon chords
Capo 3

[Verse 1]
G         Em
Somewhere a paper moon is hanging
C                    D
over the roofs of the town

[Chorus]
C       G
Hold on hold on
D            G
until the morning

[Verse 2]
G           Em
Something about the way
C       D
it goes

[Chorus]
C       G
Hold on hold on
D            G
until the morning

[Bridge]
Am      C
Down the stairs
D               D
out into the rain
`;
// The sounding chords of the take as played: shapes plus the capo. One chord a bar.
const VOICINGS = { Bb: [46, 50, 53, 58, 62], Gm: [43, 50, 55, 58, 62], Eb: [51, 55, 58, 63, 67], F: [41, 48, 53, 57, 60, 65], Cm: [48, 51, 55, 60, 63], 'C#m': [49, 56, 61, 64, 68] };
const SCALE = [58, 60, 62, 63, 65, 67, 69, 70, 72];
const TONES = { Bb: [58, 62, 65, 70], Gm: [62, 67, 70], Eb: [63, 67, 70], F: [60, 65, 69, 72], Cm: [60, 63, 67], 'C#m': [61, 64, 68] };
// a take: bars of sounding chords, strummed at a tempo that drifts (bar by bar, `drift` of the tempo at most, a slow
// sine), a voice singing the chords' tones and steps between them `voiceLU` over the guitar; lead seconds before
export const takeOf = (bars, { bpm = 84, drift = 0, voiceLU = 5, seed = 1, lead = 2, free = null } = {}) => {
  const R = rng(seed);
  const parts = [], vparts = [], played = [];
  let t = lead;
  bars.forEach((c, i) => {
    const tempo = bpm * (1 + drift * Math.sin((2 * Math.PI * i) / Math.max(8, bars.length)));
    // free time: the bars in [a, b) are played out of time (each beat stretched or squeezed up to 30%)
    const loose = free && i >= free[0] && i < free[1];
    const spb = 60 / tempo;
    if (loose) {
      // out of time: one chord let ring, then the next whenever it comes (1.5 to 4 s apart), as a rubato intro is played
      const len = 1.5 + 2.5 * R();
      const s = strum([{ beat: 0, notes: VOICINGS[c], beats: 1 }], { bpm: 60 / len, seed: seed * 100 + i, tail: 0, pattern: [0] });
      parts.push({ buf: s.buf, at: t });
      played.push({ chord: c, at: t, free: true });
      t += len;
      return;
    }
    const s = strum([{ beat: 0, notes: VOICINGS[c], beats: 4 }], { bpm: tempo, seed: seed * 100 + i, tail: 0 });
    parts.push({ buf: s.buf, at: t });
    const tones = TONES[c];
    const v = voice([[0.5, tones[i % tones.length], 1.4], [2.5, SCALE[(i * 3) % SCALE.length], 1.2]], { bpm: tempo, seed: seed * 7 + i, tail: 0 });
    vparts.push({ buf: v.buf, at: t });
    played.push({ chord: c, at: t });
    t += 4 * spb;
  });
  const g = mix(parts, { length: Math.ceil((t + 1) * SR) }), vo = mix(vparts, { length: Math.ceil((t + 1) * SR) });
  // the voice set voiceLU over the guitar by loudness, then the two mixed to a -14 dBFS peak
  const lg = measure({ sr: SR, channels: [g] }).lufs, lv = measure({ sr: SR, channels: [vo] }).lufs;
  const gain = Number.isFinite(lv) ? 10 ** ((lg + voiceLU - lv) / 20) : 0;
  return { buf: mix([{ buf: g, at: 0 }, { buf: vo, at: 0, gain }], { peak: -14 }), played, end: t };
};
const V = ['Bb', 'Gm', 'Eb', 'F'], C = ['Eb', 'Bb', 'F', 'Bb'], B = ['Cm', 'Eb', 'F', 'F'];

/* ------------------------------------------------------------------------------------------------ helpers */
const ok = (r) => { if (!r.ok) throw new Error(r.error || 'dispatch refused'); return r; };
// a song at the kitchen with the paper pasted and a take on its track
function songWith(buf, paper = UG) {
  const st = createStore(createProject({ tempo: 84, title: 'Paper Moon' }), { getDevice });
  ok(st.dispatch(pasteOps(st.get(), parseSheet(paper)).ops, { by: 'you', label: 'The paper' }));
  ok(st.dispatch(kitchenOps(st.get(), { mic: 'one' }).ops, { by: 'overdub', label: 'The kitchen table' }));
  const track = st.get().room.tracks.take;
  const dur = buf.length / SR;
  const r = ok(st.dispatch([{ type: 'asset.add', asset: { id: 'tape1', kind: 'audio', name: 'take 1', sr: SR, channels: 1, duration: dur } }, { type: 'clip.add', track, ref: 'c', clip: { kind: 'audio', asset: 'tape1', start: 0, length: (dur * 84) / 60, name: 'Paper Moon · take 1 · capo 3' } }], { by: 'you', label: 'Take 1' }));
  return { st, track, clip: r.created.c };
}
// where the played changes fell on the song's beats, against where the alignment put them
function changesHit(changes, beats, played) {
  let hit = 0, total = 0;
  for (let i = 0; i < played.length; i++) {
    if (i && played[i].chord === played[i - 1].chord) continue;
    total++;
    // a change counts when the alignment changes to that chord within a beat of where it was played
    const spb = i + 1 < played.length ? (played[i + 1].at - played[i].at) / 4 : 0.7;
    if (changes.some((c) => c.sounding === played[i].chord && Math.abs(beats[c.beat] - played[i].at) <= spb + 0.02)) hit++;
  }
  return { hit, total, share: total ? hit / total : 0 };
}

/* ------------------------------------------------------------------------------------------------ the checks */
export async function run(T, ctx) {
  // (the Node half in a worker thread while the browsers go here; its lines print first: ./work.js)
  const work = offThread([{ module: import.meta.url, fn: 'node', args: [{ levels: ctx.levels }] }]);
  if (!ctx.pages) { (await work)[0](T); T.note('the table: skipped (PAGES=0)'); return; }
  const said = [], heard = { ok(cond, msg) { said.push(() => T.ok(cond, msg)); return !!cond; }, note(msg) { said.push(() => T.note(msg)); } };
  try {
    await atOnce(heard, [(T) => speakers(T, workTape()), (T) => twoFlow(T, twoTape()), (T) => countedFlow(T, workTape({ counted: true }))]);
  } finally {
    (await work)[0](T);
    for (const say of said) say();
  }
}

export function node(T, ctx) {
  // 1. the time and the chords. (72 reads as twice as fast, so its own tempo is the one offered; 120 drifts the most)
  for (const [bpm, drift, seed] of [[72, 0.02, 1], [120, 0.04, 5]]) {
    const tk = takeOf([...V, ...C, ...B, ...C], { bpm, drift, seed }), read = readTape(tk.buf, SR), readings = read.result.readings;
    const near = (x) => Math.abs(x - bpm) / bpm <= 0.03;
    const found = readings.find((r) => r.id === 'found'), offered = readings.find((r) => (r.id === 'double' || r.id === 'half') && near(r.tempo));
    T.ok(near(found.tempo) || !!offered, `the time: a take at ${bpm} drifting ${Math.round(drift * 100)}% reads ${r2(found.tempo)}${near(found.tempo) ? '' : `, offered as ${offered?.id} ${r2(offered?.tempo)}`}`);
    // the grid of the reading the musician keeps by ear: the one at the tempo they played
    const R = near(found.tempo) ? found : offered || readings[0];
    const s0 = mapSec(R.anchors, R.start), b0 = Math.ceil(R.start), b1 = Math.floor(mapBeat(R.anchors, s0 + read.result.duration));
    const beats = [];
    for (let b = b0; b <= b1; b++) beats.push(mapSec(R.anchors, b) - s0);
    const phase = (((-b0) % R.bpb) + R.bpb) % R.bpb;
    const hit = changesHit(alignChords(read.chroma, beats, sheetChords(parseSheet(UG), {}), { bpb: R.bpb, phase }), beats, tk.played);
    T.ok(hit.share >= 0.9, `the chords: at ${bpm}, ${hit.hit} of ${hit.total} changes within a beat of where they were played (${Math.round(hit.share * 100)}%)`);
  }
  {
    // the read into the song: the chorus played twice offers Chorus ×2; the bridge left out is left out; a stretch
    // that isn't on the paper (C#m) gets no chord, and the bass rests there
    const bars = [...V, ...C, ...C, 'C#m', 'C#m', 'C#m', 'C#m', ...V, ...C];
    const tk = takeOf(bars, { bpm: 90, seed: 12, drift: 0.02 });
    const read = readTape(tk.buf, SR);
    const { st, track, clip } = songWith(tk.buf);
    const take = { track, clip, read };
    const t = planTime(st.get(), { take, reading: 'found' });
    ok(st.dispatch(t.ops, { by: 'you', label: t.label }));
    const r = planRead(st.get(), { take });
    ok(st.dispatch(r.ops, { by: 'overdub', label: r.label }));
    const p = st.get();
    const names = p.sections.map((s) => s.name);
    T.ok(r.form.some((f) => /^Chorus/.test(f.name) && f.times === 2), `the chords: a chorus played twice offers Chorus ×2 (${names.join(', ')})`);
    T.ok(r.skipped.includes('Bridge') && !names.some((n) => /^Bridge/.test(n)), `the chords: the bridge left out is left out (skipped: ${r.skipped.join(', ') || 'none'})`);
    // the bars of C#m: where they were played, in song beats
    const s0 = clip && p.tempoMap ? p.tempoMap.anchors : null;
    const tl = chordsTimeline(p);
    const csm = tk.played.findIndex((x) => x.chord === 'C#m');
    const csmEnd = tk.played.findIndex((x, i) => i > csm && x.chord !== 'C#m');
    const cs = p.tracks.find((x) => x.id === track).clips[0];
    const off = mapSec(s0, cs.start);
    const a = mapBeat(s0, off + tk.played[csm].at) + 1, b = mapBeat(s0, off + tk.played[csmEnd].at) - 1;
    const chordThere = tl.filter((s) => s.b > a && s.a < b);
    const pb = planPlayer(p, { player: 'bass', section: p.sections.map((s) => s.id) });
    ok(st.dispatch(pb.ops, { by: 'you', label: pb.label }));
    const bt = st.get().tracks.find((x) => x.id === st.get().room.tracks.kbass);
    const bassThere = (bt?.clips || []).flatMap((c) => c.notes.map((n) => c.start + n.t)).filter((x) => x > a && x < b);
    T.ok(!chordThere.length && !bassThere.length, `the chords: nothing plays where the paper has no chord (beats ${r2(a)}-${r2(b)}: ${chordThere.length} chords, ${bassThere.length} bass notes)`);
    // the read is the house's; the time was yours
    const by = st.history.map((x) => `${x.label}:${x.by}`);
    T.ok(by.some((x) => /^On the beat.*:you$/.test(x)) && by.some((x) => /^The band read take 1:overdub$/.test(x)), `signing: the time a step by you, the read the house's (${by.slice(-2).join(' · ')})`);
  }

  {
    // where the time moves, the players rest: a take with a third of it in free time, the shaker kept over all of it
    const tk = takeOf([...V, ...V, ...C, ...C], { bpm: 84, seed: 9, free: [3, 9] });
    const read = readTape(tk.buf, SR);
    const tw = timeWords(read.result, 'found');
    const { st, track, clip } = songWith(tk.buf);
    const take = { track, clip, read }, time = planTime(st.get(), { take, reading: 'found' });
    T.ok(tw && tw.free > 0.2 && time.moves, `the time: a take a third in free time says so (free ${tw ? Math.round(tw.free * 100) : '?'}% of it)`);
    ok(st.dispatch(time.ops, { by: 'you' }));
    ok(st.dispatch(planRead(st.get(), { take }).ops, { by: 'overdub' }));
    const p = st.get();
    const pp = planPlayer(p, { player: 'shaker', section: p.sections.map((s) => s.id), free: read.result.free });
    ok(st.dispatch(pp.ops, { by: 'you' }));
    const q = st.get(), A = q.tempoMap.anchors, c = q.tracks.find((t) => t.id === track).clips[0];
    const s0 = mapSec(A, c.start) - (c.offset || 0);
    const spans = read.result.free.map(([a, b]) => [mapBeat(A, s0 + a), mapBeat(A, s0 + b)]);
    const sh = q.tracks.find((t) => t.id === q.room.tracks.shaker);
    const at = sh.clips.flatMap((cl) => cl.notes.map((n) => cl.start + n.t));
    const inFree = at.filter((t) => spans.some(([a, b]) => t >= a && t < b)).length;
    T.ok(spans.length > 0 && at.length > 0 && inFree === 0, `the time: the players rest where the time moves (${at.length} shaker notes, ${inFree} in ${spans.length} free span${spans.length === 1 ? '' : 's'})`);
  }

  // 2. the levels
  if (ctx.levels !== false) {
    const tk = takeOf([...V, ...V, ...C, ...C, ...B], { bpm: 84, seed: 21, drift: 0.02 }), read = readTape(tk.buf, SR);
    const { st, track, clip } = songWith(tk.buf), take = { track, clip, read };
    ok(st.dispatch(planTime(st.get(), { take, reading: 'found' }).ops, { by: 'you' }));
    ok(st.dispatch(planRead(st.get(), { take }).ops, { by: 'overdub' }));
    for (const id of PLAYER_ORDER) { const r = planPlayer(st.get(), { player: id }); if (r.ops.length) ok(st.dispatch(r.ops, { by: 'you', label: r.label })); }
    const p = st.get(), assets = { tape1: { sr: SR, channels: [tk.buf] } }, secs = p.sections;
    const span = (list) => [Math.min(...list.map((s) => s.start)), Math.max(...list.map((s) => s.start + s.length))], all = span(secs);
    // (the levels on the tracks, before the master's chain: each track rendered once, over the song, and read where it plays)
    const dry = { ...p, master: { ...p.master, inserts: [] } }, zero = mapSec(p.tempoMap.anchors, all[0]);
    const stem = (id) => { const r = renderSong(dry, { from: all[0], to: all[1], tracks: [id], tail: 0, assets }); return ([a, b]) => measure({ sr: r.sr, channels: r.channels.map((c) => c.subarray(...[a, b].map((x) => Math.round((mapSec(p.tempoMap.anchors, x) - zero) * r.sr)))) }).lufs; };
    const of = (re) => secs.filter((s) => re.test(s.name));
    const where = { shaker: of(/^Chorus/), cajon: of(/^Verse/), bass: of(/^(Chorus|Bridge)/), strings: of(/^Bridge/) };
    const own = stem(p.room.tracks.take), takeAll = own(all);
    T.ok(Math.abs(takeAll - TAKE_LEVEL) <= 1.5, `the levels: the take after its chain at ${r2(takeAll)} LUFS (${TAKE_LEVEL}, trimmed from ${r2(read.level)})`);
    for (const id of PLAYER_ORDER) {
      const P = PLAYERS[id], sp = span(where[id]), under = stem(p.room.tracks[P.role])(sp) - own(sp);
      T.ok(Math.abs(under - P.under) <= 1.5, `the levels: ${P.name} ${r2(under)} LU under the take (${P.under})`);
    }
    for (const [f, lo, hi] of [['bare', -16.5, -14], ['warm', -16, -13.5], ['close', -14, -12]]) {
      ok(st.dispatch(planKitchenFinish(st.get(), { finish: f }).ops, { by: 'you' }));
      const m = measure(renderSong(st.get(), { tail: 0.5, assets }));
      T.ok(m.lufs >= lo && m.lufs <= hi && m.truePeak <= -0.9, `the levels: ${f} at ${r2(m.lufs)} LUFS, ${r2(m.truePeak)} dBTP, PLR ${r2(m.truePeak - m.lufs)}`);
    }
  } else T.note('the levels: skipped (LEVELS=0)');
}

/* ------------------------------------------------------------------------------------------------ the table */
// §2.5 on the room's own deck, on the fast clock: the presses counted as a musician makes them, each at a known point in
// the fake file (the audio clock less where the file started: harness.js hearMark, its mark a second in). The deck's
// latency is set to 0 (the fake input has none) and its calls are logged.
const PAPER = `Paper Moon\nCapo 3\n\n[Verse]\nG       Em\nSomewhere a paper moon\nC          D\nover the roofs of town\n\n[Chorus]\nC       G\nHold on hold on\nD            G\nuntil the morning\n`;
const BARS = [...V, ...C, ...V, ...C];
const wavOf = (...channels) => ({ sr: SR, channels });

// the speakers' file: silence (the mark a second in), three seconds of strumming alone, a voice over it, silence, then
// the take. Counted: the take alone, played from beat 0 of a one-bar count at 96. Its points in seconds
function workTape({ counted = false } = {}) {
  const tk = takeOf(BARS, { bpm: 96, seed: counted ? 33 : 31, lead: counted ? 0 : 2 }), secs = tk.buf.length / SR;
  const T = counted ? { tape: 10, played: tk.played } : { strum: 3, sing: 6.3, tape: 14 };
  const parts = [{ buf: tk.buf, at: T.tape }];
  if (!counted) {
    const alone = strum(V.map((c, i) => ({ beat: i * 4, notes: VOICINGS[c], beats: 4 })), { bpm: 96, seed: 41, peak: -19, tail: 0 });
    const sung = takeOf(V, { bpm: 96, seed: 43, lead: 0 });
    parts.push({ buf: alone.buf.subarray(0, Math.round(3.3 * SR)), at: T.strum }, { buf: sung.buf.subarray(0, Math.round(5.7 * SR)), at: T.sing });
  }
  T.end = T.tape + secs;
  return withMark({ wav: wavOf(mix(parts, { length: Math.round((T.end + 4) * SR) })), T });
}

// the two inputs' file: the mark, the same strums on both for three seconds, then a voice on 1 alone, then a guitar on 2
// with it
function twoTape() {
  const bpm = 96, spb = 60 / bpm, bars = Array.from({ length: 24 }, (_, i) => [...V, ...C][i % 8]), T = { both: 2.2, voice: 5.7, guitar: 9 };
  const strums = (list, seed) => strum(list.map((c, i) => ({ beat: i * 4, notes: VOICINGS[c], beats: 4 })), { bpm, seed, peak: -14, tail: 0 }).buf;
  const both = strums(V, 61).subarray(0, 3 * SR), guitar = strums(bars, 51);
  const sung = voice(bars.flatMap((c, k) => [[k * 4 + 0.5, TONES[c][k % TONES[c].length], 1.4], [k * 4 + 2.5, SCALE[(k * 3) % SCALE.length], 1.2]]), { bpm, seed: 53, peak: -16, tail: 1 }).buf;
  const length = Math.round((T.guitar + bars.length * 4 * spb + 1) * SR);
  const tape = withMark({ wav: wavOf(mix([{ buf: both, at: T.both }, { buf: sung, at: T.voice }], { length }), mix([{ buf: both, at: T.both }, { buf: guitar, at: T.guitar }], { length })), T });
  // (the mark on both, or the two would have moved apart already)
  tape.wav.channels[1][SR] = tape.wav.channels[0][SR];
  return tape;
}

// in the page, before the door: the deck's calls logged (a counted take's count put at `countAt` s into the file, as it
// sounds: less the engine's delay compensation as it is when the count is handed over; the shaker's preview, put in
// after, adds a little more), the room's lines, and pos(): how far into the fake file the input is now, from where its
// mark was heard (harness.js hearMark; -1 until then)
const INSTALL = async () => {
  const o = window.overdub;
  const { createDeck } = await import('/app/src/ui/liveroom/deck.js');
  const m = await import('/app/src/ui/liveroom/kitchen.js');
  const deck = createDeck(o), K = (window.__k = { log: [], lines: [], countAt: null, deck });
  window.__kstate = m.kitchenState;
  // (the input's processor is here before the input opens, or the mark could go by unheard)
  await o.engine.start();
  await o.engine.ctx.audioWorklet.addModule('/app/src/input/cap-worklet.js');
  o.liveRoom.on('say', (e) => K.lines.push(e.text));
  K.pos = () => {
    const st = o.input.audio.state, c = o.engine.ctx, F = window.__lrFile;
    return st.open && F?.t0 != null && c ? c.currentTime - F.t0 : -1;
  };
  const entry = (kind, a = {}) => `${kind}${a.voice ? ':' + a.voice : ''}${a.bars != null ? ':' + a.bars : ''}`;
  const count = deck.countIn, take = deck.take, stop = deck.stop;
  deck.countIn = (a = {}) => {
    K.log.push(entry('countIn', a));
    if (a.voice === 'sticks' && K.countAt != null) a = { ...a, at: window.__lrFile.t0 + K.countAt - (o.engine.latency?.total || 0) };
    return count(a);
  };
  deck.take = (a = {}) => { K.log.push(entry('take')); return take(a); };
  deck.stop = (a = {}) => { K.log.push(entry('stop')); return stop(a); };
};

// a room at the kitchen table on its fake, up to Headphones on?: fn(S, h) runs the visit; whatever it throws is a FAIL
// line that says where the kitchen was. h: until(fn, arg) (a wait that takes the page's time), still(fn) (one that
// takes none: the read's worker is as slow as the machine), at(seconds into the file), key(k), room()
async function visit(T, name, tape, fn, before = null) {
  let S;
  try { S = await openRoom('/app/?room', { name: `kitchen-${name}`, fake: tape, clock: 'fast' }); } catch (e) { T.ok(false, `${name}: the room opened (${e.message})`); return; }
  const { page, E } = S;
  const until = (fn, arg = null, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms });
  const h = {
    until,
    still: async (fn, what) => {
      for (const end = Date.now() + 90000; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await E(fn)) return;
      throw new Error(`${what}: not in 90 s`);
    },
    at: (x) => until((x) => window.__k.pos() >= x, x, 90000),
    key: async (k) => { await page.keyboard.press(k); await page.waitForTimeout(120); },
    paper: () => E(async (text) => {
      const app = window.overdub, { parseSheet, pasteOps } = await import('/app/src/core/liveroom/sheet-text.js');
      app.store.dispatch(pasteOps(app.store.get(), parseSheet(text)).ops, { by: 'you', label: 'The paper' });
    }, PAPER),
    room: () => E(() => {
      const o = window.overdub, p = o.store.get(), R = p.room || {}, st = o.input.audio.state;
      const clips = (id) => (p.tracks.find((t) => t.id === id)?.clips || []).filter((c) => c.kind === 'audio').map((c) => ({ id: c.id, start: c.start, length: c.length, offset: c.offset || 0, mute: !!c.mute, name: c.name, by: c.by }));
      return { mic: R.mic, take: clips(R.tracks?.take), voice: clips(R.tracks?.voice), guitar: clips(R.tracks?.kguitar), master: R.master, tempo: p.tempo, split: st.split, channel: st.channel, channels: st.channels, steps: o.store.history.length, k: window.__kstate(), lines: window.__k.lines.slice() };
    }),
  };
  try {
    await E(INSTALL);
    await hearMark(page);
    if (before) await E(before.fn, before.arg);
    await page.waitForSelector('.lrd-card', { timeout: 15000 });
    // (held off the door while the guitar room is built, door.js OFFERED: picked by its id, as its card would)
    await E(() => window.overdub.liveRoom.press('place:kitchen'));
    await page.waitForSelector('.kt', { timeout: 10000 });
    await until(() => window.__k.pos() >= 0 && window.__kstate()?.step === 'phones');
    await E(() => { window.__k.deck.latency = 0; });
    await fn(S, h);
    const errs = (S.errors || []).map((x) => String(x.message || x).split('\n')[0]).filter((x) => !/Failed to load resource/.test(x));
    T.ok(!errs.length, `${name}: no page errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
    if (process.env.STATS) T.note(JSON.stringify(await page.stats()));
  } catch (e) {
    let why = '';
    try { why = ` ${JSON.stringify(await E(() => { const s = window.__kstate(); return s && { step: s.step, ask: s.ask, offer: s.offer, rolling: s.rolling, done: s.done, offered: s.offered?.id, pos: +window.__k.pos().toFixed(2), log: window.__k.log, lines: window.__k.lines.slice(-3) }; }))}`; } catch { /* the page is gone */ }
    T.ok(false, `${name}: ${String(e?.message || e).split('\n')[0]}${why}`);
  } finally { await S.close(); }
}

const speakers = (T, tape) => visit(T, 'speakers', tape, async (S, { until, still, at, key, paper, room }) => {
  const { page, E } = S;
  // presses 1 and 2: the door's kitchen table, and Allow (this browser has allowed it already)
  let presses = 2;
  const press = async (k) => { presses++; await key(k); };
  // (the balance hears from its first sound: the mark has rung out on the deck's meter before Headphones on? is answered)
  await until(() => window.__k.pos() > 1.2 && [window.__k.deck.level?.(), ...(window.__k.deck.level?.()?.channels || [])].every((c) => !(c?.db > -50)));
  const st0 = await room(), how = st0.lines.find((x) => /^How is it miked\?/.test(x)) || '';
  T.ok(st0.k.mic === 'laptop' && /The laptop’s mic/.test(how), `the flow: the input opened by itself, the mic picked from what the room sees (${how}), then Headphones on?`);
  // press 3: no headphones; the balance hears the strum, then a voice over it
  presses++;
  await page.click('[data-act="phones.no"]');
  await until(() => window.__kstate()?.step === 'paper');
  const tb = (await room()).lines.filter((x) => /^Good:|guitar’s louder|well over the guitar/.test(x)).at(-1) || '';
  T.ok(/^Good: your voice sits [3-8] dB over the guitar\.$/.test(tb), `the flow: the balance from the input, a voice over the strum (${tb})`);
  await paper();
  // presses 4 and 5: the tape in the quiet before the take, then the stop once it's played. The control room's click is on
  await E(() => { window.overdub.engine.click = { on: true }; });
  await at(tape.T.sing + 6);
  const rollingNow = (n) => E((n) => {
    const o = window.overdub, p = o.store.get(), r = p.room || {}, band = ['shaker', 'cajon', 'kbass', 'strings'].map((k) => p.tracks.find((t) => t.id === r.tracks?.[k])).filter(Boolean);
    return { rolling: window.__kstate()?.rolling, hold: window.__kstate()?.hold, counted: window.__lrPlays.slice(n).some((x) => x.opts?.countIn), click: !!o.engine.click?.on, band: band.filter((t) => t.clips.length).map((t) => !!t.mute) };
  }, n);
  const n0 = (await S.plays()).length;
  await press('Space');
  await page.waitForTimeout(400);
  const roll = await rollingNow(n0);
  T.ok(roll.rolling && !roll.counted && !roll.click && !roll.band.length, `the work tape rolls with no count, no click and no band (counted ${roll.counted}, click ${roll.click})`);
  await at(tape.T.end + 0.3);
  await press('Space');
  await until(() => window.overdub.store.get().tracks.some((t) => t.clips.some((c) => c.kind === 'audio')));
  const r1 = await room(), took = r1.take[0], head = took ? (took.offset * 60) / r1.tempo : 0;
  T.ok(r1.take.length === 1 && took.by === 'you' && took.start === 0 && head > 0 && (await E(() => window.__k.log.join(' '))).startsWith('countIn:none:0 take stop'),
    `the work tape goes in by you, through the deck, its quiet head trimmed (${head.toFixed(2)} s of it cut, “${took?.name}”)`);
  // the read, in a Worker; then the time question with the shaker on it. Press 6: On the beat
  await still(() => window.__kstate()?.ask === 'time', 'the read');
  const line = (await room()).lines.at(-1) || '', bpm = +/around (\d+)/.exec(line)?.[1];
  T.ok(/The band’s read it: around \d+/.test(line) && Math.abs(bpm - 96) <= 3, `the flow: the read's question (${line})`);
  await press('Space');
  await until(() => window.__kstate()?.offer === 'shaker' && window.__k.lines.includes('Want a shaker in the chorus?'));
  const said = (await room()).lines.slice(-3);
  T.ok(said.some((x) => /^The band has your chords: .+ in the (verse|chorus)\.$/.test(x)), `the flow: the chords line, then the shaker's offer (${said.join(' | ')})`);
  // press 7: Keep it, the shaker
  await press('Space');
  await until(() => window.__kstate()?.done.includes('shaker'));
  // (Again, with the shaker in the song: the band held muted for the whole take, given back after it)
  const n1 = (await S.plays()).length;
  await E(() => window.overdub.liveRoom.press('again'));
  await until(() => window.__kstate()?.rolling === true);
  await page.waitForTimeout(600);
  const during = await rollingNow(n1);
  await E(() => window.overdub.liveRoom.press('stop'));
  await until(() => window.__kstate()?.rolling === false);
  const after = await rollingNow(n1);
  T.ok(during.hold && during.band.length > 0 && during.band.every(Boolean) && !during.counted && !during.click && after.band.every((m) => !m) && after.click,
    `on speakers nothing of the band sounds during a take (the shaker held muted ${during.band.every(Boolean)}, no count ${!during.counted}, the click held off ${!during.click}; the shaker back after ${!after.band[0]}, the click ${after.click})`);
  // a finish (Bare is on): Warm pressed is answered at once, and its number, measured, follows
  await page.click('[data-act="finish.warm"]');
  await page.waitForTimeout(300);
  const now = await E(() => document.querySelector('.lr-tb-line')?.textContent || '');
  const numbered = /^Warm is on: the peaks rounded off, (about \d+ dB (louder|quieter) than Bare|as loud as Bare)\.$/;
  await until((re) => window.__k.lines.some((x) => new RegExp(re).test(x)), numbered.source, 15000).catch(() => {});
  const num = (await room()).lines.find((x) => numbered.test(x));
  T.ok(/^Warm is on: the peaks rounded off/.test(now) && !!num, `a finish: Warm answered at once (“${now}”), its number after (“${num}”)`);
  // press 8: Send a mix, the send screen
  presses++;
  await page.click('[data-act="send"]');
  await until(() => window.overdub.ui.state.liveRoom.screen === 'send').catch(() => {});
  const sent = await E(() => window.overdub.ui.state.liveRoom.screen === 'send');
  T.ok(presses === 8 && sent, `the flow: §2.5 in ${presses} presses, the last opening Send (${sent ? 'the send screen' : 'no send screen'})`);
  const H = await history(page), by = (re) => H.find((x) => re.test(x.label)), time = by(/^On the beat/);
  const clipBy = await E(() => { const p = window.overdub.store.get(); return [...new Set(p.tracks.find((x) => x.id === p.room.tracks.shaker)?.clips.map((c) => c.by))].join(); });
  T.ok(H[0]?.by === 'you' && /kitchen/i.test(H[0].label) && time?.by === 'you' && time.ops.includes('tempo.map') && by(/^The band read/)?.by === 'overdub' && by(/^Shaker/)?.by === 'you' && clipBy === 'overdub',
    `signing: the place, the time (tempo.map) and the shaker kept are by you, the read and the shaker's clips the house's (${H.map((x) => `${x.label}:${x.by}`).join(' · ')})`);
});

const twoFlow = (T, tape) => visit(T, 'two inputs', tape, async (S, { until, still, at, key, paper, room }) => {
  const { page, E } = S;
  const chip = () => E(() => { const b = document.querySelector('[data-act="mic.two"]'); return b ? { text: b.textContent, disabled: b.disabled, aria: b.getAttribute('aria-label') || '' } : null; });
  const needs = (c) => c?.disabled && /needs a guitar with a pickup/.test(c.text) && c.aria === KLINES['k.pickup.needed'].text();
  // one source on both channels (a mic on a stereo input, or Chromium's own fake), sampled as the room's frame reads it
  await at(tape.T.both + 0.3);
  const seen = await E((end) => new Promise((res) => {
    let both = 0, apart = 0;
    const tick = () => {
      const dbs = (window.__k.deck.level?.()?.channels || []).map((c) => (Number.isFinite(c.db) ? c.db : -120));
      if (dbs.length >= 2 && dbs.every((d) => d > -50)) both++;
      if (dbs.length >= 2 && Math.max(...dbs) > -50 && Math.max(...dbs) - Math.min(...dbs) >= 6) apart++;
      if (window.__k.pos() > end) res({ both, apart }); else requestAnimationFrame(tick);
    };
    tick();
  }), tape.T.both + 2.9);
  const c0 = await chip(), r0 = await room();
  T.ok(seen.both > 10 && seen.apart === 0 && needs(c0) && r0.mic === 'one' && r0.channels === 2, `two inputs: one source on both channels moves both (${seen.both} frames, never 6 dB apart); one mic is still the default (${r0.mic}) and the option says “${c0?.text}”`);
  await at(tape.T.guitar - 0.5);
  const c1 = await chip();
  await until(() => document.querySelector('[data-act="mic.two"]')?.disabled === false, null, 15000);
  const c2 = await chip();
  await page.click('[data-act="mic.two"]');
  await until(() => window.overdub.input.audio.state.split && window.overdub.store.get().room?.mic === 'two');
  await E(() => { window.__k.deck.latency = 0; });
  const r1 = await room();
  T.ok(needs(c1) && c2.text === 'A mic and a pickup' && r1.mic === 'two' && Object.keys(r1.split || {}).join() === '1,2', `two inputs: with only the voice moving it still needs a pickup; once both move apart it's “${c2.text}”, and picked, the input splits 1 and 2 to Voice and Guitar (${JSON.stringify(r1.split)})`);
  await key('Space');   // Headphones on? Yes
  await until(() => window.__kstate()?.step === 'balance');
  await page.click('[data-act="balance.skip"]');
  await until(() => window.__kstate()?.step === 'paper');
  await paper();
  // the take: both channels, 11 s or so
  await key('Space');
  await until(() => window.__kstate()?.rolling === true);
  await page.waitForTimeout(11000);
  const h0 = (await room()).steps;
  await key('Space');
  await until(() => window.__k.lines.some((x) => /^Take 1 is in/.test(x)));
  const r2 = await room(), H2 = (await history(page)).slice(h0), [v1] = r2.voice, [g1] = r2.guitar;
  const lined = v1 && g1 && v1.start === g1.start && v1.offset === g1.offset && v1.length === g1.length;
  T.ok(r2.voice.length === 1 && r2.guitar.length === 1 && lined && H2.length === 1 && H2[0].by === 'you' && /· voice$/.test(v1.name),
    `two inputs: a take is two takes, Voice and Guitar lined up (from beat ${g1?.start}, offset ${g1?.offset} s, ${g1?.length} beats each), in ${H2.length} step by ${H2[0]?.by} (“${H2[0]?.label}”)`);
  // the read is of the Guitar track; then on to Again, each player offered turned down with Esc
  await still(() => window.__kstate()?.ask === 'time', 'the read');
  await key('Space');
  for (let i = 0; i < 12; i++) {
    const o = await E(() => window.__kstate()?.offered?.id);
    if (o === 'again') break;
    if (o === 'keep') await key('Escape'); else if (/^offer\./.test(o || '')) await key('Space');
    await page.waitForTimeout(300);
  }
  const r3 = await room();
  T.ok(r3.master === g1?.id, `two inputs: the band reads the Guitar take, the master (${r3.master === g1?.id ? 'Guitar' : r3.master})`);
  await key('Space');   // Again
  await until(() => window.__kstate()?.ask === 'both');
  const q = await room(), chips = await E(() => [...document.querySelectorAll('.kt-choices .kt-chip')].map((b) => b.textContent));
  T.ok(q.lines.at(-1) === KLINES['k.both.or.voice'].text() && q.k.offered?.id === 'again.both' && chips.includes('Both') && chips.includes('Just the voice'), `two inputs: Again asks “${q.lines.at(-1)}” (${chips.join(' · ')}; Space is ${q.k.offered?.id})`);
  // just the voice: input 1 alone onto Voice, the guitar from take 1 playing under it
  await page.click('[data-act="again.voice"]');
  await until(() => window.__kstate()?.rolling === true);
  // (long enough that a bar of it is sung: under a bar isn't kept)
  await page.waitForTimeout(5600);
  const during = await room();
  await key('Space');
  await until(() => window.__k.lines.some((x) => /^Voice take \d+ is in/.test(x)) && !!window.overdub.input.audio.state.split);
  const r4 = await room(), H4 = (await history(page)).slice(during.steps), said = r4.lines.find((x) => /^Voice take 2 is in/.test(x));
  const v2 = r4.voice.find((c) => c.id !== v1.id && /take 2/i.test(c.name || ''));
  T.ok(!during.split && during.channel === '1' && r4.guitar.length === 1 && r4.guitar[0].id === g1.id && !r4.guitar[0].mute && v2 && !v2.mute && v2.start === 0 && r4.voice.find((c) => c.id === v1.id)?.mute
    && H4.length === 1 && H4[0].by === 'you' && /^Voice take 2 is in: \d+:\d\d, over the guitar from take 1\.$/.test(said || '') && Object.keys(r4.split || {}).join() === '1,2',
    `two inputs: just the voice records input ${during.channel} alone onto Voice, the guitar from take 1 kept and playing, voice take 1 muted under it; ${H4.length} step by ${H4[0]?.by} (“${H4[0]?.label}”); “${said}”; both channels split again after (${JSON.stringify(r4.split)})`);
});

const countedFlow = (T, tape) => visit(T, 'counted', tape, async ({ page, E }, { until, still, at, key, paper, room }) => {
  await key('Space');   // Headphones on? Yes
  await until(() => window.__kstate()?.step === 'balance');
  await page.click('[data-act="balance.skip"]');   // no singing
  await until(() => window.__kstate()?.step === 'paper');
  await paper();
  // 84 to 96: ⇧→ is ten, → is one
  const chip = () => E(() => document.querySelector('[data-act="count"]')?.textContent || ''), chip0 = await chip();
  await key('Shift+ArrowRight'); await key('ArrowRight'); await key('ArrowRight');
  const chip1 = await chip(), offered = (await room()).k.offered?.id;
  T.ok(chip0 === 'Count me in at 84' && chip1 === 'Count me in at 96' && offered === 'tape', `Count me in: beside the bare tape on headphones (${chip0} → ${chip1}; Space is still ${offered})`);
  await page.click('[data-act="count"]');
  await until(() => window.__kstate()?.rolling === true);
  const during = await E(() => { const p = window.overdub.store.get(), sh = p.tracks.find((t) => t.id === p.room?.tracks?.shaker); return { hold: window.__kstate().hold, shaker: sh ? sh.clips.reduce((a, c) => a + c.notes.length, 0) : 0, tempo: p.tempo, log: window.__k.log.join(' ') }; });
  T.ok(during.hold && during.shaker > 100 && during.tempo === 96 && /^countIn:sticks:1 take/.test(during.log), `Count me in: one bar of sticks, the shaker on 96 under the take (${during.log}; ${during.shaker} shaker notes, a preview)`);
  await at(tape.T.end + 0.3);
  await key('Space');   // That's a take
  await still(() => window.__kstate()?.offer === 'shaker', 'the read');
  const after = await E(async () => {
    const { chordsTimeline } = await import('/app/src/core/liveroom/kitchen-plans.js');
    const app = window.overdub, p = app.store.get(), take = p.tracks.find((t) => t.id === p.room.tracks.take).clips.find((c) => c.kind === 'audio');
    return { map: !!p.tempoMap, tempo: p.tempo, master: p.room.master === take?.id, name: take?.name, offset: take?.offset || 0, sections: p.sections.map((s) => s.name), chords: chordsTimeline(p).map((s) => ({ a: s.a, name: s.chord.name })), steps: app.store.history.map((x) => `${x.label}:${x.by}`) };
  });
  const changes = tape.T.played.filter((x, i, all) => !i || x.chord !== all[i - 1].chord);
  const hit = changes.filter((x) => after.chords.some((s) => s.name === x.chord && Math.abs(s.a - (x.at * 96) / 60) <= 1.01)).length;
  T.ok(!after.map && after.tempo === 96 && after.master && !after.steps.some((x) => /^On the beat/.test(x)) && after.sections.length >= 2 && hit / changes.length >= 0.9 && after.steps.some((x) => /^96 BPM:you$/.test(x)) && after.steps.some((x) => /^The band read take 1:overdub$/.test(x)),
    `Count me in: no question about the time, and the band has the chords on the song's own grid at 96 (${hit} of ${changes.length} changes within a beat; ${after.sections.join(', ')}; ${after.steps.slice(-3).join(' · ')})`);
  T.ok(/· take 1 · capo 3 · 96$/.test(after.name || '') && after.offset === 0, `Count me in: the take named with its tempo, nothing trimmed from a counted take (${after.name}, offset ${after.offset})`);
  // signing on the paper: an agent's line in --ink-agent, the house's chord lines unsigned
  await E(() => {
    const { store } = window.overdub, sh = store.get().sheet;
    store.dispatch([{ type: 'sheet.line.set', section: sh.sections[0].id, line: sh.sections[0].lines[0].id, patch: { text: 'Somewhere a [G]silver [Em]moon' } }], { by: 'mcp:test', label: 'A line' });
    store.dispatch([{ type: 'sheet.section.add', section: { name: 'Bridge', lines: [{ text: '| Am | C | D |' }] } }], { by: 'overdub', label: 'The chords from the take' });
  });
  await page.waitForTimeout(200);
  const ink = await E(() => {
    const by = document.querySelector('.pp .pp-line .by'), probe = document.createElement('span');
    probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--ink-agent').trim();
    document.body.append(probe);
    const want = getComputedStyle(probe).color, house = [...document.querySelectorAll('.pp .pp-line')].find((l) => /Am/.test(l.textContent));
    probe.remove();
    return { color: by ? getComputedStyle(by).color : null, want, text: by?.textContent || '', house: house ? !house.querySelector('.by') : null };
  });
  T.ok(ink.color && ink.color === ink.want && /test/i.test(ink.text) && ink.house === true, `signing: an mcp:test line carries its byline in --ink-agent (${ink.text} ${ink.color}); the house's chord lines are unsigned`);
}, { fn: (x) => { window.__k.countAt = x; }, arg: tape.T.tape - (4 * 60) / 96 });
