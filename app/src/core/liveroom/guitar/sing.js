// @ts-check
// Singing over the guitar, line by line [core; the singing sheet's seams] (docs/research/SINGING-SHEET.md §3.4, §4.6).
// Pure: no DOM, no store, no Math.random. Frozen in stream 0 as stubs that return nothing; stream C fills linesOf,
// stream D planLinePick and joinOf. The signatures, the arguments' shapes and the returns' shapes don't change.
// linesOf is built (stream C): the phrases are the segments split at a breath, matched to the lines by the dynamic
// programme under it (matchLines); ui/liveroom/guitar/heard.js runs it on each voice take and writes what it gives.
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

/**
 * @param {any} p
 * @param {{ part: string, line: string, levels?: ((asset: string, from: number, to: number) => Float32Array | null) | null }} where
 * @returns {{ beat: number, loud: boolean } | null}
 */
export function joinOf(p, { part, line, levels = null }) {
  void p; void part; void line; void levels;
  return null;
}

/**
 * @param {any} p
 * @param {{ part: string, line: string, take: string, levels?: ((asset: string, from: number, to: number) => Float32Array | null) | null }} pick
 * @returns {{ ops: any[], label: string, reason: string, say: string, error?: string }}
 */
export function planLinePick(p, { part, line, take, levels = null }) {
  void p; void line; void take; void levels;
  const error = 'Picking a take line by line isn’t in this studio yet.';
  return { ops: [], label: '', reason: `room:linepick:${part}`, say: error, error };
}
