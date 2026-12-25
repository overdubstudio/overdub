// @ts-check
// Singing over the guitar, line by line [core; the singing sheet's seams] (docs/research/SINGING-SHEET.md §3.4, §4.6).
// Pure: no DOM, no store, no Math.random. Frozen in stream 0 as stubs that return nothing; stream C fills linesOf,
// stream D planLinePick and joinOf. The signatures, the arguments' shapes and the returns' shapes don't change.
// linesOf is built (stream C): the phrases are the segments split at a breath, matched to the lines by the dynamic
// programme under it (matchLines); ui/liveroom/guitar/heard.js runs it on each voice take and writes what it gives.
// joinOf and planLinePick are built (stream D): a line's pick is the take folder's own comp (core/arrangement.js
// planTakeComp: the folder's lanes cut where the take changes, one lane's piece unmuted in each stretch, cuts that no
// longer change the take joined up again), run on every folder the line's bars cross, so the ops are clip.set,
// clip.add and clip.remove with their ids written in, and the store's undo puts the song back exactly. The take folders
// are the recorder's (input/recorder.js planTake): every voice take is one, and a later take over the same bars joins
// it, so a part's voice takes are lanes of one folder (or of a few, where a take stopped short cut one at its end).
//
//   linesOf(segments, lineCount, part) -> (number | null)[] | null   [stream C]
//       Where each line of a sheet section starts in the part it was sung in. segments: input/hum.js hear()'s segs,
//       [{ t0, t1, midi, conf, db }], t0 and t1 in seconds from the take's first sample. lineCount: the sheet
//       section's lines (in order). part: { from, length, spb }: from, the part's first beat in seconds from the take's
//       first sample (the take starts at the count-in, so from > 0); length, the part's length in beats; spb, seconds
//       a beat. The segments are grouped into phrases at the silences and matched to the lines in order (a monotonic
//       match: a line can be one melisma, or a breath can split one). Returns one entry per line, in beats from the
//       part's first beat, rounded to 1/1000, 0 to the part's length (a line sung before the part's 1 is 0); null for
//       a line nothing was matched to. null when nothing could be matched at all (or no segments). What comes back
//       goes on the part as room.part.set { section: part, patch: { lines: { [sheet line id]: beats } } }, the nulls
//       left out, by the house.
//
//   joinOf(p, { part, line, levels }) -> { beat, loud } | null   [stream D]
//       Where a line's cut falls on every take of a part: the line's start in that part (room.parts[part].lines[line],
//       beats from the part's first beat), moved back to the quietest 50 ms in the beat before it across the part's
//       voice takes, so the join lands in a breath. part: a song section id; line: a sheet line id. levels: optional,
//       (asset, from, to) -> Float32Array | null, a take's level in dBFS every 10 ms from `from` to `to` (seconds into
//       the asset); left out (or null for every take), the join is the line's start as written. beat: the join, in
//       song beats (absolute, where clip.split cuts); loud: the quietest 50 ms was over −45 dBFS on some take (the
//       singer ran the lines together: "That line runs into the one before; the join may click."). null when the part
//       has no time for that line (no lines entry), or the line is the part's first (its join is the part's start).
//       (Named joinOf, not cutOf: cutOf is video/cut.js's.)
//
//   planLinePick(p, { part, line, take, levels }) -> { ops, label, reason, say, error? }   [stream D]
//       Circle a take for one line of a part: part, a song section id; line, a sheet line id; take, the take's
//       recording (an asset id: one recording is one take, ui/liveroom/guitar/parts-plans.js takeGroups); levels as
//       joinOf's. Splits each voice take of that part at the line's join and at the next line's (clip.split) where it
//       isn't split there already, unmutes the chosen take's piece there and mutes the others' (clip.set { mute }).
//       Existing ops only, so the store's undo of the step puts the song back exactly. label "Line 2 of the chorus:
//       take 1"; reason 'room:linepick:<part>'; say: the talkback's line for the step, or why it was refused; error
//       (with ops []) when it can't: no voice takes in the part, the take isn't one of them, the line has no time.
//
// Added beside the frozen three (stream D; the margin, ui/liveroom/guitar/sheet-margin.js, and the listen-back,
// sheet-comp.js, read the song through them):
//   voiceTakesOf(p, part) -> [{ asset, clips, playing, n }]   a part's voice takes (the room's Voice track), one per
//       recording, in the order they were sung (the song's assets, oldest first): n the take's number (1-based), clips
//       its pieces in the part, playing whether one of them plays. The same takes, in the same order, as the takes
//       view's ↑ ↓ (ui/liveroom/guitar/parts-plans.js takeGroups side V: test/unit/sing-comp.test.js holds them equal)
//   sheetSectionOf(p, part) -> sheet section | null   the paper's section a part sings: linked (room.parts[part].sheet),
//       else the same name, else the same name less its number ("Verse 2" sings "Verse"), as the paper reads it
//   lineSpans(p, part, { levels } = {}) -> null | { sec, sheet, timed, spans: [{ line, i, from, to, loud }] }   each line's
//       bars in the part, in song beats: the first line from the part's 1, each later one from its join (joinOf), to the
//       next line's join (the last to the part's end). A line with no time has from and to null (it's sung inside the
//       line before it, whose span runs on over it). timed: the part has line times at all (none: no line can be picked
//       on its own; whole takes with ↑ ↓ are the comp). null when the part sings no section of the paper
//   lineTakes(p, part, { levels } = {}) -> null | { takes, spans: [{ line, i, from, to, loud, sung: [n], plays: n | null }] }
//       for each line, the takes that sang it (n, take numbers: a piece of the take covers at least half the line, or a
//       beat of it) and the one that plays it (the take with the most of its bars unmuted there; null: none)
//   planLineMark(p, { part, line, take, mark }) -> { ops, label, reason, say, error? }   a comp mark on one take of one
//       line (COMP_MARKS: 'no' | 'sharp' | 'flat' | 'unsure'), room.part.set { marks } whole; the same mark again takes it
//       off; mark null takes the take's mark off. They're notes: nothing about what plays changes
//   punchLine(p, part, punch) -> number | null   which line of the part a line punch sings (1-based): the line whose
//       span starts nearest the punch's `from` (song beats), within a beat; null when none does (the recording view's
//       and the review's words for a line sung again)
//   levelsOf(data, sr, from, to) -> Float32Array   a recording's level in dBFS every 10 ms (RMS) from `from` to `to`
//       seconds (-Infinity past its ends): what joinOf's `levels` returns, from a decoded take
//   QUIET_DB = -45                     a join over this (dBFS, the quietest 50 ms) is loud: it may click

import { roomOf, sheetOf, COMP_MARKS } from '../model.js';
import { clipBodyEnd } from '../../project.js';
import { beatToSec, secToBeat } from '../../music.js';
import { takeFolders, planTakeComp } from '../../arrangement.js';
import { applyOp } from '../../ops.js';

/**
 * @param {{ t0: number, t1: number, midi?: number, conf?: number, db?: number }[]} segments
 * @param {number} lineCount
 * @param {{ from: number, length: number, spb: number }} part
 * @returns {(number | null)[] | null}
 */
export function linesOf(segments, lineCount, part) {
  const n = Math.floor(+lineCount || 0);
  const from = +part?.from, length = +part?.length, spb = +part?.spb;
  if (!Array.isArray(segments) || !segments.length || n < 1 || !Number.isFinite(from) || !(length > 0) || !(spb > 0)) return null;
  const phrases = phrasesOf(segments, { from, length, spb });
  if (!phrases.length) return null;
  const pick = matchLines(phrases, n, length);
  const out = pick.map((j) => (j == null ? null : Math.round(Math.max(0, Math.min(length, phrases[j].s)) * 1000) / 1000));
  return out.some((x) => x != null) ? out : null;
}

// The sung phrases in a part: the segments in time order, joined across the short gaps inside a phrase (a consonant, a
// note changing) and split at a breath, BREATH or more of silence (a fifth of a second, or a quarter of a beat at a
// slow tempo). Only the part's: a phrase that starts in it, or one that starts up to PICKUP beats before its 1 and runs
// into it (the pickup, "Somewhere a" before the bar: its line starts at 0). Each is { s, e (beats from the part's 1),
// gap (the silence before it, beats; Infinity for the first) }.
const PICKUP = 2;
function phrasesOf(segments, { from, length, spb }) {
  const breath = Math.max(0.2, 0.25 * spb);
  const segs = segments.filter((x) => x && Number.isFinite(x.t0) && Number.isFinite(x.t1) && x.t1 > x.t0).slice().sort((a, b) => a.t0 - b.t0);
  const runs = [];
  for (const x of segs) {
    const last = runs[runs.length - 1];
    if (last && x.t0 - last.t1 < breath) last.t1 = Math.max(last.t1, x.t1);
    else runs.push({ t0: x.t0, t1: x.t1, gap: last ? x.t0 - last.t1 : Infinity });
  }
  const end = from + length * spb;
  const kept = runs.filter((r) => r.t0 < end && (r.t0 >= from || (r.t0 >= from - PICKUP * spb && r.t1 > from - 0.1)));
  return kept.map((r, i) => ({ s: (r.t0 - from) / spb, e: (r.t1 - from) / spb, gap: i === 0 ? Infinity : r.gap / spb }));
}

// The monotonic match: each line starts on a phrase, in order, or on none (null). A phrase that starts no line is part
// of the line before it (a breath inside a line, or a melisma's second wind), and costs the silence before it, so the
// lines start at the longest silences; a phrase before the first line costs JUNK (a count sung along, a cough); a line
// with no phrase costs SKIP; each line's start costs its distance from where an even split of the part would put it
// (PRIOR, in lines, squared), which breaks the ties when the breaths are alike. Dynamic programming over (line, the
// phrase the last matched line started on), O(lines x phrases²) with prefix sums: a section is a few dozen phrases.
const JUNK = 2, SKIP = 2, PRIOR = 0.6, GAP_CAP = 4;
function matchLines(ph, n, length) {
  const M = ph.length, per = length / n;
  // interior[j]: what phrase j costs inside a line (the silence before it, capped); pre[k] = interior[0..k-1]
  const pre = new Float64Array(M + 1);
  for (let j = 0; j < M; j++) pre[j + 1] = pre[j] + Math.min(GAP_CAP, Number.isFinite(ph[j].gap) ? ph[j].gap : GAP_CAP);
  const inner = (a, b) => (b > a ? pre[b] - pre[a] : 0);   // phrases a..b-1 inside the line before them
  const prior = (i, j) => { const d = Math.min(3, Math.abs(ph[j].s - i * per) / per); return PRIOR * d * d; };
  // dp over states: index 0 = nothing matched yet, index j + 1 = the last matched line started on phrase j
  let dp = new Float64Array(M + 1).fill(Infinity);
  dp[0] = 0;
  const back = [];
  for (let i = 0; i < n; i++) {
    const next = new Float64Array(M + 1).fill(Infinity), from = new Int32Array(M + 1).fill(-2);
    for (let s = 0; s <= M; s++) {
      if (dp[s] === Infinity) continue;
      // line i on no phrase
      if (dp[s] + SKIP < next[s]) { next[s] = dp[s] + SKIP; from[s] = s; }
      // line i on phrase k, after the last matched one (s - 1)
      for (let k = s; k < M; k++) {
        const between = s === 0 ? k * JUNK : inner(s, k);
        const c = dp[s] + between + prior(i, k);
        if (c < next[k + 1]) { next[k + 1] = c; from[k + 1] = s; }
      }
    }
    back.push(from);
    dp = next;
  }
  // what's after the last matched line is inside it; with nothing matched, every phrase is junk
  let best = Infinity, at = 0;
  for (let s = 0; s <= M; s++) {
    if (dp[s] === Infinity) continue;
    const c = dp[s] + (s === 0 ? M * JUNK : inner(s, M));
    if (c < best) { best = c; at = s; }
  }
  const out = new Array(n).fill(null);
  for (let i = n - 1; i >= 0; i--) {
    const prev = back[i][at];
    if (prev !== at) out[i] = at - 1;
    at = prev;
  }
  return out;
}


/* ------------------------------------------------------------------------------------------------ comping by line */
const EPS = 1e-6;
const MIN_CLIP = 0.25;          // the shortest clip (ops.js clip.set), so the shortest piece a line can be
const FRAME = 0.01;             // levels: one value every 10 ms
const QUIET_W = 5;              // the quietest 50 ms: five frames
export const QUIET_DB = -45;
const r4 = (x) => Math.round(x * 10000) / 10000;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * @param {Float32Array | number[]} data @param {number} sr @param {number} from @param {number} to
 * @returns {Float32Array}
 */
export function levelsOf(data, sr, from, to) {
  const n = Math.max(0, Math.round((to - from) / FRAME));
  const out = new Float32Array(n);
  const len = data?.length || 0, w = Math.max(1, Math.round(FRAME * sr));
  for (let k = 0; k < n; k++) {
    const i0 = Math.round((from + k * FRAME) * sr), i1 = i0 + w;
    if (i1 <= 0 || i0 >= len) { out[k] = -Infinity; continue; }
    let e = 0, m = 0;
    for (let i = Math.max(0, i0); i < Math.min(len, i1); i++) { e += data[i] * data[i]; m++; }
    out[k] = m && e > 0 ? 10 * Math.log10(e / m) : -Infinity;
  }
  return out;
}

/** @param {any} p @param {string} part */
export function sheetSectionOf(p, part) {
  const sh = sheetOf(p), s = (p?.sections || []).find((x) => x.id === part);
  if (!sh || !s) return null;
  const id = roomOf(p)?.parts?.[part]?.sheet;
  if (id) return sh.sections.find((x) => x.id === id) || null;
  const base = (n) => String(n || '').replace(/\s+\d+$/, '').toLowerCase();
  return sh.sections.find((x) => x.name === s.name) || sh.sections.find((x) => base(x.name) === base(s.name)) || null;
}

const voiceTrackOf = (p) => { const id = roomOf(p)?.tracks?.voice; return (p?.tracks || []).find((t) => t.id === id) || null; };

/** @param {any} p @param {string} part */
export function voiceTakesOf(p, part) {
  const s = (p?.sections || []).find((x) => x.id === part), t = voiceTrackOf(p);
  if (!s || !t) return [];
  // the pieces in the part's bars (its body: a take's ring past the part before is that part's), as the takes view
  // reckons them; a recording all of whose pieces here are muted and short (under half the part) is no take of it when
  // it began before the part (a sliver of the part before's take a later one cut off); one that began in the part (a
  // line sung again, the deck's punch) is a take of it however short, so a line can swap back to it
  const ov = (c) => Math.min(clipBodyEnd(c), s.start + s.length) - Math.max(c.start, s.start);
  const began = (k) => t.clips.reduce((m, c) => ((c.asset || c.id) === k ? Math.min(m, c.start) : m), Infinity);
  const mine = t.clips.filter((c) => c.kind === 'audio' && ov(c) > 0.25 && (c.start >= s.start - 0.5 || ov(c) > s.length / 2));
  const keys = Object.keys(p.assets || {});
  const at = (c) => { const k = keys.indexOf(c.asset); return k < 0 ? Infinity : k; };
  const sorted = mine.map((c, i) => ({ c, i })).sort((a, b) => at(a.c) - at(b.c) || a.i - b.i).map((x) => x.c);
  /** @type {Map<string, any[]>} */
  const by = new Map();
  for (const c of sorted) { const k = c.asset || c.id; if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
  const groups = [...by.entries()].filter(([k, cs]) => cs.some((c) => !c.mute) || began(k) >= s.start - 0.5 || cs.reduce((a, c) => a + ov(c), 0) >= s.length / 2);
  return groups.map(([asset, clips], i) => ({ asset, clips: clips.slice().sort((a, b) => a.start - b.start), playing: clips.some((c) => !c.mute), n: i + 1 }));
}

// The quietest 50 ms between song beats lo and hi across the takes that cover all of it: { beat (its middle), db }, or
// null with no levels to read
function quietest(p, takes, lo, hi, levels) {
  if (typeof levels !== 'function' || !(hi - lo > EPS)) return null;
  const s0 = beatToSec(p, lo), s1 = beatToSec(p, hi);
  const M = Math.floor((s1 - s0) / FRAME + 1e-9);
  if (M < QUIET_W) return null;
  const comb = new Float64Array(M).fill(-Infinity);
  let got = false;
  for (const tk of takes) {
    const c = tk.clips.find((x) => x.start <= lo + EPS && clipBodyEnd(x) >= hi - EPS);
    if (!c) continue;
    const a0 = (+c.offset || 0) + s0 - beatToSec(p, c.start);
    let arr = null;
    try { arr = levels(tk.asset, a0, a0 + M * FRAME); } catch { arr = null; }
    if (!arr || !arr.length) continue;
    got = true;
    for (let k = 0; k < M; k++) { const v = k < arr.length && Number.isFinite(arr[k]) ? arr[k] : -Infinity; if (v > comb[k]) comb[k] = v; }
  }
  if (!got) return null;
  let best = Infinity, bk = 0;
  for (let k = 0; k + QUIET_W <= M; k++) {
    let e = 0;
    for (let j = k; j < k + QUIET_W; j++) e += Number.isFinite(comb[j]) ? 10 ** (comb[j] / 10) : 0;
    const db = e > 0 ? 10 * Math.log10(e / QUIET_W) : -Infinity;
    // (the latest of the quietest: nearest the line as written)
    if (db <= best + 1e-9) { best = db; bk = k; }
  }
  return { beat: r4(secToBeat(p, s0 + (bk + QUIET_W / 2) * FRAME)), db: best };
}
// the level of the 50 ms around song beat b, the loudest take there (dBFS), or null with no levels
function levelAt(p, takes, b, levels) {
  const half = (QUIET_W / 2) * FRAME;
  const s = beatToSec(p, b);
  const lo = secToBeat(p, s - half), hi = secToBeat(p, s + half);
  const q = quietest(p, takes, lo, hi, levels);
  return q ? q.db : null;
}

/**
 * @param {any} p
 * @param {{ part: string, line: string, levels?: ((asset: string, from: number, to: number) => Float32Array | null) | null }} where
 * @returns {{ beat: number, loud: boolean } | null}
 */
export function joinOf(p, { part, line, levels = null }) {
  const s = (p?.sections || []).find((x) => x.id === part);
  const sec = s && sheetSectionOf(p, part);
  const times = roomOf(p)?.parts?.[part]?.lines;
  if (!s || !sec || !isObj(times)) return null;
  const i = sec.lines.findIndex((l) => l.id === line);
  if (i <= 0 || !Number.isFinite(times[line])) return null;
  const start = s.start + Math.min(Math.max(0, times[line]), s.length);
  // the line before it that has a time (the part's 1 for the first): the join never goes back past it
  let prev = s.start;
  for (let k = i - 1; k >= 0; k--) if (Number.isFinite(times[sec.lines[k].id])) { prev = Math.max(prev, s.start + times[sec.lines[k].id]); break; }
  const lo = Math.max(start - 1, prev + MIN_CLIP, s.start + MIN_CLIP), hi = Math.min(start, s.start + s.length - MIN_CLIP);
  if (!(hi > lo - EPS)) return null;
  const takes = voiceTakesOf(p, part);
  // a cut the takes have there already (a line picked before, a take that stopped there): the join stays on it, so a
  // pick never leaves a sliver of a take between two cuts a few milliseconds apart
  let cut = null;
  for (const tk of takes) for (const c of tk.clips) for (const x of [c.start, clipBodyEnd(c)]) {
    if (x <= s.start + EPS || x >= s.start + s.length - EPS || x < lo - EPS || x > start + MIN_CLIP + EPS) continue;
    if (cut == null || Math.abs(x - start) < Math.abs(cut - start)) cut = x;
  }
  if (cut != null) {
    const db = levelAt(p, takes, cut, levels);
    return { beat: r4(cut), loud: db != null && db > QUIET_DB };
  }
  const q = quietest(p, takes, lo, hi, levels);
  if (!q) return { beat: r4(start), loud: false };
  return { beat: q.beat, loud: q.db > QUIET_DB };
}

/** @param {any} p @param {string} part @param {{ levels?: any }} [o] */
export function lineSpans(p, part, { levels = null } = {}) {
  const s = (p?.sections || []).find((x) => x.id === part);
  const sec = s && sheetSectionOf(p, part);
  if (!s || !sec) return null;
  const times = roomOf(p)?.parts?.[part]?.lines;
  const timed = isObj(times) && Object.keys(times).length > 0;
  const spans = sec.lines.map((l, i) => {
    if (!timed) return { line: l.id, i, from: null, to: null, loud: false };
    if (i === 0) return { line: l.id, i, from: s.start, to: null, loud: false };
    const j = joinOf(p, { part, line: l.id, levels });
    return { line: l.id, i, from: j ? j.beat : null, to: null, loud: !!j?.loud };
  });
  // each line runs to the next line that has a time (the part's end for the last)
  let next = s.start + s.length;
  for (let k = spans.length - 1; k >= 0; k--) {
    if (spans[k].from == null) continue;
    spans[k].to = Math.max(spans[k].from, next);
    next = spans[k].from;
  }
  return { sec: s, sheet: sec, timed, spans };
}

/** @param {any} p @param {string} part @param {{ levels?: any }} [o] */
export function lineTakes(p, part, { levels = null } = {}) {
  const ls = lineSpans(p, part, { levels });
  if (!ls) return null;
  const takes = voiceTakesOf(p, part);
  const over = (c, a, b) => Math.max(0, Math.min(clipBodyEnd(c), b) - Math.max(c.start, a));
  const spans = ls.spans.map((sp) => {
    const a = sp.from ?? ls.sec.start, b = sp.to ?? ls.sec.start + ls.sec.length;
    const len = Math.max(EPS, b - a);
    const sung = takes.filter((tk) => tk.clips.reduce((x, c) => x + over(c, a, b), 0) >= Math.min(1, len / 2) - EPS).map((tk) => tk.n);
    let plays = null, most = 0;
    for (const tk of takes) {
      const on = tk.clips.filter((c) => !c.mute).reduce((x, c) => x + over(c, a, b), 0);
      if (on > most + EPS) { most = on; plays = tk.n; }
    }
    if (most < Math.min(0.5, len / 4)) plays = null;
    return { ...sp, sung, plays };
  });
  return { takes, timed: ls.timed, sec: ls.sec, sheet: ls.sheet, spans };
}

/**
 * @param {any} p
 * @param {{ part: string, line: string, take: string, levels?: ((asset: string, from: number, to: number) => Float32Array | null) | null }} pick
 * @returns {{ ops: any[], label: string, reason: string, say: string, error?: string, take?: number, from?: number, to?: number, loud?: boolean }}
 */
export function planLinePick(p, { part, line, take, levels = null }) {
  const reason = `room:linepick:${part}`;
  const no = (error) => ({ ops: [], label: '', reason, say: error, error });
  const s = (p?.sections || []).find((x) => x.id === part);
  if (!s) return no('That part isn’t in the song.');
  const t = voiceTrackOf(p);
  const takes = voiceTakesOf(p, part);
  if (!t || !takes.length) return no(`${s.name} has no voice takes to pick from.`);
  const tk = takes.find((x) => x.asset === take);
  if (!tk) return no(`That take isn’t one of ${s.name}’s voice takes.`);
  const ls = lineSpans(p, part, { levels });
  const sp = ls?.spans.find((x) => x.line === line);
  if (!ls || !sp) return no(`That line isn’t on ${s.name}’s paper.`);
  const n = sp.i + 1;
  if (!ls.timed || sp.from == null) return no(`Line ${n} of ${s.name} has no time yet: a voice take of the part gives it one. Until then, ↑ ↓ picks the whole take.`);
  const a = sp.from, b = sp.to;
  // the take folders the line's bars cross, each comped to the take there (on a copy, folder by folder, so each plan
  // reads the song as the one before left it)
  const q = JSON.parse(JSON.stringify(p));
  const ctx = { by: 'you', refs: {}, getDevice: null, doc: q, restore: false, noteSeq: { n: 0 } };
  /** @type {any[]} */
  const ops = [];
  let reached = 0, foldered = 0;
  const ids = takeFolders(t).filter((f) => f.start < b - EPS && f.end > a + EPS).map((f) => f.id);
  for (const id of ids) {
    const tq = q.tracks.find((x) => x.id === t.id);
    const f = takeFolders(tq).find((x) => x.id === id);
    if (!f) continue;
    const li = f.lanes.findIndex((l) => l.clips.some((c) => c.asset === take));
    const x0 = Math.max(a, f.start), x1 = Math.min(b, f.end);
    if (x1 - x0 < MIN_CLIP - EPS) continue;
    foldered++;
    if (li < 0) continue;
    const lane = f.lanes[li];
    const cover = lane.clips.reduce((x, c) => x + Math.max(0, Math.min(clipBodyEnd(c), x1) - Math.max(c.start, x0)), 0);
    if (cover < MIN_CLIP - EPS) continue;
    reached += cover;
    let plan;
    try { plan = planTakeComp(q, { track: t.id, take: f.id, lane: li, start: x0, end: x1 }, ctx); } catch (e) { return no(String(e?.message || e)); }
    for (const o of plan.ops) {
      try { applyOp(q, o, ctx); } catch (e) { return no(String(e?.message || e)); }
      ops.push(o);
    }
  }
  if (!foldered) return no(`Take ${tk.n} can’t be picked line by line here; ↑ ↓ picks it for the whole of ${s.name}.`);
  if (reached < Math.min(1, (b - a) / 2) - EPS) return no(`Take ${tk.n} doesn’t reach line ${n} of ${s.name}.`);
  const loud = sp.loud || !!ls.spans.find((x) => x.i > sp.i && x.from != null)?.loud;
  const label = `${s.name}, line ${n}: take ${tk.n}`;
  if (!ops.length) return { ops, label, reason, say: `${s.name}, line ${n} is take ${tk.n} already.`, take: tk.n, from: a, to: b, loud };
  const say = `${label}.${loud ? ' That line runs into the one before; the join may click.' : ''}`;
  return { ops, label, reason, say, take: tk.n, from: a, to: b, loud };
}

/** @param {any} p @param {string} part @param {{ from: number, to?: number } | null | undefined} punch */
export function punchLine(p, part, punch) {
  const at = +(punch?.from ?? NaN);
  const ls = Number.isFinite(at) ? lineSpans(p, part) : null;
  if (!ls) return null;
  let best = null, d = Infinity;
  for (const sp of ls.spans) if (sp.from != null && Math.abs(sp.from - at) < d) { d = Math.abs(sp.from - at); best = sp; }
  return best && d <= 1 + EPS ? best.i + 1 : null;
}

const MARK_WORDS = { no: 'no', sharp: 'sharp', flat: 'flat', unsure: 'not sure' };
/** @param {any} p @param {{ part: string, line: string, take: string, mark: string | null }} m */
export function planLineMark(p, { part, line, take, mark }) {
  const reason = `room:linemark:${part}`;
  const no = (error) => ({ ops: [], label: '', reason, say: error, error });
  const s = (p?.sections || []).find((x) => x.id === part);
  if (!s) return no('That part isn’t in the song.');
  if (mark != null && !COMP_MARKS.includes(mark)) return no(`A mark is one of ${COMP_MARKS.join(', ')}.`);
  const tk = voiceTakesOf(p, part).find((x) => x.asset === take);
  if (!tk) return no(`That take isn’t one of ${s.name}’s voice takes.`);
  const sec = sheetSectionOf(p, part);
  const i = sec ? sec.lines.findIndex((l) => l.id === line) : -1;
  if (i < 0) return no(`That line isn’t on ${s.name}’s paper.`);
  const had = roomOf(p)?.parts?.[part]?.marks || {};
  // (only the marks on lines still on this part's paper, for recordings the song still has: a line taken off the paper,
  // or pasted again with new ids, leaves its marks behind, and room.part.set refuses a map that names them. They go in
  // this step, so its undo puts them back)
  /** @type {Record<string, Record<string, string>>} */
  const next = {};
  const onPaper = new Set(sec.lines.map((l) => l.id));
  for (const [lid, m] of Object.entries(isObj(had) ? had : {})) {
    if (!onPaper.has(lid) || !isObj(m)) continue;
    const kept = Object.entries(m).filter(([asset]) => isObj(p.assets) && Object.hasOwn(p.assets, asset));
    if (kept.length) next[lid] = Object.fromEntries(kept);
  }
  const was = next[line]?.[take] ?? null;
  const set = mark != null && was !== mark ? mark : null;
  if (set == null && was == null) return { ops: [], label: '', reason, say: '' };
  if (set == null) { delete next[line][take]; if (!Object.keys(next[line]).length) delete next[line]; } else (next[line] ||= {})[take] = set;
  const label = set ? `${s.name}, line ${i + 1}: take ${tk.n}, ${MARK_WORDS[set]}` : `${s.name}, line ${i + 1}: take ${tk.n}, unmarked`;
  return { ops: [{ type: 'room.part.set', section: part, patch: { marks: Object.keys(next).length ? next : null } }], label, reason, say: `${label}.` };
}
