// @ts-check
// Singing over the guitar, line by line [core; the singing sheet's seams] (docs/research/SINGING-SHEET.md §3.4, §4.6).
// Pure: no DOM, no store, no Math.random. Frozen in stream 0 as stubs that return nothing; stream C fills linesOf,
// stream D planLinePick and joinOf. The signatures, the arguments' shapes and the returns' shapes don't change.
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
  void segments; void lineCount; void part;
  return null;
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
