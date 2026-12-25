// @ts-check
// The grid put right after a recording came in (Flip a song, docs/ARCHITECTURE.md "The tempo map"): the meter, where
// the 1 is, one bar line nudged onto its hit, or no map at all. Pure: each returns ordinary ops (one undo step) and a
// sentence, and none of them moves the recording against the notes: what sounds together stays together.
//
//   planRegrid(p, { meter?, one? }) -> { ops, summary, shift, beat }
//     meter: the new one ([3, 4]); one: the song beat that is a 1 (left out: the recording's first downbeat stays one).
//     Everything moves right together (or left, when the first beats are empty) by less than a bar until that beat is
//     on a bar line; the map gets an anchor on each new bar line where it had a pulse, on the line it already ran, so
//     the grid itself doesn't change; the sections and the loop go to the new bar lines.
//     shift: how far everything moved, in beats; beat: where `one` is now
//   planNudge(p, beat, sec) -> { ops, summary, ms }    the anchor at `beat` to song second `sec` (held between its
//     neighbours at 20 to 400 BPM): only the bars either side of it change tempo, the rest stay on their hits, and
//     every recording stays where it was in time
//   planMark(p, beat) -> { ops, summary }     an anchor there, on the line the grid runs (something to nudge)
//   planUnmark(p, beat) -> { ops, summary }   the anchor there taken out: the grid runs straight between its neighbours
//   planOneTempo(p, tempo?) -> { ops, summary }   the map cleared: one tempo again (the nominal), every recording
//     playing the same seconds as before
//   beatAt(beat, bpb, step?) -> the beat a pointer at `beat` means: the bar's own beats (every `step`) or the next bar
//     line, whichever is nearest (in 7/8 a bar is three and a half beats)
//   firstOne(p) -> the song beat of the recording's first downbeat, or null without a map
import { beatsPerBar, beatToSec, hasTempoMap, mapBeat, mapInsert, mapRemove, mapSec, mapTempo, posLabel, validMeter, warpBpm, MAP_ANCHORS } from './music.js';
import { planTimeInsert, planTimeRemove } from './arrangement.js';
import { lanesOf } from './automation.js';

const EPS = 1e-6;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const mod = (a, b) => ((a % b) + b) % b;
const one1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const whereOf = (p, beat, meter = p.meter) => { const [bar, b] = posLabel(beat + EPS, meter).split('.'); return b === '1' ? `bar ${bar}` : `bar ${bar}, beat ${b}`; };
const mapOf = (p) => { if (!hasTempoMap(p)) throw new Error('this song has one tempo: there is no tempo map to change'); return p.tempoMap; };
const anchorAt = (A, beat) => A.findIndex((a) => Math.abs(a.beat - beat) < 1e-4);

export function beatAt(beat, bpb, step = 1) {
  const bar = Math.floor(Math.max(0, beat) / bpb + EPS) * bpb, into = Math.max(0, beat - bar), near = Math.round(into / step) * step;
  return near >= bpb || bpb - into < Math.abs(near - into) ? bar + bpb : bar + near;
}

export function firstOne(p) {
  if (!hasTempoMap(p)) return null;
  const m = p.tempoMap, from = Number.isFinite(m.clipStart) ? m.clipStart : EPS;
  const a = m.anchors.find((x) => x.beat > EPS && x.beat >= from - EPS) || m.anchors[1];
  return a.beat;
}

// The marks changed, and every recording (each piece of one, each stem, each take) still at the seconds it was: a clip
// starts on a beat, so where the grid moved under one it is put back. (A warped clip belongs to the grid, as notes do.)
function remap(p, anchors) {
  const m = p.tempoMap, put = (b) => r6(mapBeat(anchors, mapSec(m.anchors, b)));
  /** @type {any[]} */
  const ops = [{ type: 'tempo.map', map: { ...m, anchors, ...(Number.isFinite(m.clipStart) ? { clipStart: put(m.clipStart) } : {}) } }];
  for (const t of p.tracks) for (const c of t.clips) {
    if (c.kind !== 'audio' || warpBpm(c)) continue;
    const start = put(c.start), length = Math.max(0.25, r6(put(c.start + c.length) - start));
    if (Math.abs(start - c.start) < 2e-6 && Math.abs(length - c.length) < 2e-6) continue;
    ops.push({ type: 'clip.set', track: t.id, clip: c.id, patch: { start, length, ...(c.tail ? { tail: r6((c.tail * length) / c.length) } : {}) } });
  }
  return ops;
}

// nothing plays, and nothing is written, before beat `b` (so those beats can go)
function emptyBefore(p, b) {
  for (const t of p.tracks) for (const c of t.clips) {
    if (c.start >= b - EPS) continue;
    if (c.kind === 'audio' || c.notes.some((n) => c.start + n.t < b - EPS)) return false;
  }
  return !lanesOf(p).some((l) => l.lane.points.some((q) => q.t < b - EPS));
}

export function planRegrid(p, { meter = p.meter, one = null } = {}) {
  if (!validMeter(meter)) throw new Error('meter must be [beats, unit]: 1 to 32 beats, unit 1, 2, 4, 8, 16 or 32, e.g. [3, 4]');
  const old = beatsPerBar(p.meter), bpb = beatsPerBar(meter);
  const at = one ?? firstOne(p) ?? 0;
  if (!(at >= 0)) throw new Error('one is the song beat a bar starts on, 0 or more');
  const over = r4(mod(at, bpb)), off = over > EPS && bpb - over > EPS;
  const back = off && emptyBefore(p, over), shift = !off ? 0 : back ? -over : r4(bpb - over);
  // everything together, as inserting (or taking out) beats at the top moves it; the sections and the map are below
  const moved = !off ? [] : (back ? planTimeRemove(p, { at: 0, length: over }) : planTimeInsert(p, { at: 0, length: shift })).ops;
  const ops = moved.filter((o) => o.type !== 'tempo.map' && !o.type.startsWith('section.') && o.type !== 'project.set');
  const changed = meter[0] !== p.meter[0] || meter[1] !== p.meter[1];
  const bar = (x) => Math.round(x / bpb) * bpb;
  const lp = p.loop, ls = Math.max(0, bar(lp.start + shift)), le = Math.max(ls + bpb, bar(lp.end + shift));
  /** @type {any} */
  const patch = { ...(changed ? { meter: meter.slice() } : {}), ...(ls !== lp.start || le !== lp.end ? { loop: { on: !!lp.on, start: ls, end: le } } : {}) };
  if (Object.keys(patch).length) ops.push({ type: 'project.set', patch });
  if (hasTempoMap(p)) {
    const m = !off ? p.tempoMap : back ? mapRemove(p.tempoMap, 0, over) : mapInsert(p.tempoMap, 0, shift);
    // (beats put in at the top run at the tempo there: the anchor that marked them says nothing)
    const A = shift > 0 ? m.anchors.filter((a) => Math.abs(a.beat - shift) > EPS) : m.anchors, out = [{ ...A[0] }];
    const first = (firstOne(p) ?? 0) + shift;
    for (let i = 1; i < A.length; i++) {
      const a = A[i - 1], b = A[i];
      // (a stretch longer than a bar had no pulse: it stays one straight line, and still reads as free; so does the
      // run up to the first downbeat, which stays the first anchor in the recording)
      if (b.beat > first + EPS && b.beat - a.beat <= old + EPS) for (let x = (Math.floor(a.beat / bpb + EPS) + 1) * bpb; x < b.beat - EPS; x += bpb) out.push({ beat: x, sec: mapSec(A, x) });
      out.push({ ...b });
    }
    if ((off || out.length !== A.length) && out.length <= MAP_ANCHORS) ops.push({ type: 'tempo.map', map: { ...m, anchors: out } });
    else if (off) ops.push({ type: 'tempo.map', map: { ...m, anchors: A } });
  }
  let last = 0, secs = 0;
  for (const s of p.sections) {
    const a = Math.max(last, s.start < EPS ? 0 : bar(s.start + shift)), b = Math.max(a + bpb, bar(s.start + s.length + shift));
    last = b;
    if (Math.abs(a - s.start) > EPS || Math.abs(b - a - s.length) > EPS) { ops.push({ type: 'section.set', section: s.id, patch: { start: a, length: b - a } }); secs++; }
  }
  const beat = r4(at + shift);
  const bits = [changed ? `The meter is ${meter.join('/')}` : null, off || changed ? `the 1 is at ${whereOf(p, beat, meter)}${one == null && hasTempoMap(p) ? ', the recording’s first downbeat' : ''}` : null, secs ? `${secs} section${secs === 1 ? '' : 's'} moved to the new bar lines` : null].filter(Boolean);
  const text = bits.join('; ');
  return { ops, shift, beat, summary: text ? `${text[0].toUpperCase()}${text.slice(1)}.` : 'The grid is there already.' };
}

export function planNudge(p, beat, sec) {
  const m = mapOf(p), A = m.anchors, i = anchorAt(A, beat);
  if (i < 1) throw new Error(i ? `no bar line of the recording’s at ${whereOf(p, beat)} to nudge` : 'the grid starts at 0: nudge the next bar line');
  const a = A[i - 1], b = A[i], c = A[i + 1] || null;
  // (a hair inside 20..400, so rounding can't put it over)
  const least = (x) => (60 * x) / 399, most = (x) => (60 * x) / 20.05;
  let lo = a.sec + least(b.beat - a.beat), hi = a.sec + most(b.beat - a.beat);
  if (c) { lo = Math.max(lo, c.sec - most(c.beat - b.beat)); hi = Math.min(hi, c.sec - least(c.beat - b.beat)); }
  const to = Math.round(Math.min(hi, Math.max(lo, sec)) * 1e6) / 1e6, ms = Math.round((to - b.sec) * 1000);
  if (!(lo <= hi) || !ms) return { ops: [], ms: 0, summary: 'The bar line stays where it is.' };
  const anchors = A.map((x, j) => (j === i ? { beat: x.beat, sec: to } : { ...x }));
  return { ops: remap(p, anchors), ms, summary: `${whereOf(p, beat).replace(/^b/, 'B')} starts ${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'} in the recording.` };
}

export function planMark(p, beat) {
  const m = mapOf(p), A = m.anchors;
  if (!(beat > EPS)) throw new Error('the grid already starts at 0');
  if (anchorAt(A, beat) >= 0) return { ops: [], summary: 'There is a mark there already.' };
  if (A.length >= MAP_ANCHORS) throw new Error(`a tempo map holds up to ${MAP_ANCHORS} marks`);
  const anchors = [...A.map((a) => ({ ...a })), { beat, sec: mapSec(A, beat) }].sort((x, y) => x.beat - y.beat);
  return { ops: [{ type: 'tempo.map', map: { ...m, anchors } }], summary: `A mark at ${whereOf(p, beat)}: drag it onto the hit.` };
}

export function planUnmark(p, beat) {
  const m = mapOf(p), A = m.anchors, i = anchorAt(A, beat);
  if (i < 1) throw new Error(`no mark at ${whereOf(p, beat)}`);
  if (A.length < 3) throw new Error('a tempo map needs this mark: it has no other');
  return { ops: remap(p, A.filter((_, j) => j !== i).map((a) => ({ ...a }))), summary: `The grid runs straight through ${whereOf(p, beat)}.` };
}

export function planOneTempo(p, tempo = p.tempo) {
  const m = mapOf(p);
  /** @type {any[]} */
  const ops = [{ type: 'tempo.map', map: null, tempo }];
  // the pieces of a cut recording, and its stems, stay in step: clips whose recordings began at the same moment keep
  // their seconds apart, counted from the first of them, whatever was cut out between
  const sec = (b) => beatToSec(p, b), all = p.tracks.flatMap((t) => t.clips.filter((x) => x.kind === 'audio' && !warpBpm(x)).map((c) => ({ t, c, from: sec(c.start), zero: sec(c.start) - (+c.offset || 0) })));
  /** @type {typeof all} */
  const firsts = [];
  for (const x of all.sort((a, b) => a.from - b.from)) {
    const { t, c } = x;
    let first = firsts.find((f) => Math.abs(f.zero - x.zero) < 0.005);
    if (!first) firsts.push((first = x));
    const start = first === x ? c.start : r6(first.c.start + ((x.from - first.from) * tempo) / 60);
    const length = Math.max(0.25, r6(((sec(c.start + c.length) - x.from) * tempo) / 60));
    if (Math.abs(length - c.length) > EPS || Math.abs(start - c.start) > EPS) ops.push({ type: 'clip.set', track: t.id, clip: c.id, patch: { start, length, ...(c.tail ? { tail: r6((c.tail * length) / c.length) } : {}) } });
  }
  const A = m.anchors, away = A.length > 2 && A.some((_, i) => i && Math.abs(mapTempo(A, A[i - 1].beat) - tempo) > 0.5);
  return { ops, summary: `One tempo again, ${one1(tempo)} BPM.${away ? ' The recording drifts, so its bars won’t stay on the lines.' : ''}` };
}
