// @ts-check
// A split take [core; the deck's] (input/audioin.js open's split: one stream, a take on each channel's track, all in
// one step; ui/liveroom/deck.js landed() reads it). Pure: which of its takes is the take, and which say whether it's
// kept (a bar over the deck's KEEP).
//
//   splitTake(takes, armed, { any }) -> { take, judge }   takes: the recorder's, in its order (the first is its audio
//       track's: split[0], input 1); armed: the track the deck armed. take: the one the deck reports; judge: the takes
//       read for the bar, take first.
//     any left out (the kitchen table's rule, as it always was): the first take is the take and alone decides. In the
//       kitchen's split that's the Voice, so a guitar-only pass with nothing sung is under a bar (take.short).
//     any: true (the front room singing with it, ui/liveroom/guitar/takes.js): the armed track's take (the guitar's) is
//       the take, and the take is kept when any channel has a bar (a bar sung over a guitar left quiet is a take).

/**
 * @param {any[] | null | undefined} takes
 * @param {string | null | undefined} armed
 * @param {{ any?: boolean }} [opts]
 * @returns {{ take: any, judge: any[] }}
 */
export function splitTake(takes, armed, { any = false } = {}) {
  const all = Array.isArray(takes) ? takes.filter(Boolean) : [];
  if (!any) return { take: all[0] || null, judge: all.slice(0, 1) };
  const take = (armed && all.find((x) => x.track === armed)) || all[0] || null;
  return { take, judge: take ? [take, ...all.filter((x) => x !== take)] : [] };
}
