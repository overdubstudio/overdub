// @ts-check
// How many steps a bar of a beat is drawn and edited in [core; the guitar room]. Pure. Sixteenths, in the groove's own
// meter; but a shuffle's hits sit on the thirds of a beat, and on sixteenths they'd round to the wrong ones, so a
// groove in triplets has three steps to a beat.
//
//   STEPS = 16                 a 4/4 bar's sixteenths
//   isTriplet(g) -> bool       a groove in triplets: some hit of its first bar off the sixteenths, every one on the
//                              thirds. An edited card keeps its groove's answer (g.triplet: beats.js grooveOfBeat), so
//                              clearing its last off-beat hit doesn't turn its bar into sixteenths; one edited when
//                              every bar had sixteen steps, with a hit off the thirds, keeps its sixteen
//   stepsOf(g, { bpb }) -> n   the steps of a bar of g (its own meter's, or one of bpb beats): 16 in 4/4, 12 in 3/4 and
//                              6/8; in triplets 12 in 4/4, 9 in 3/4
//   perBeat(g) -> n            the steps in a beat, where the grid marks them: 4 (3 in triplets), 6 for 6/8's dotted one

import { beatsPerBar } from '../../music.js';

export const STEPS = 16;
const EPS = 1e-6;
const on = (t, d) => Math.abs(t * d - Math.round(t * d)) < 0.02;

export const onThirds = (hits) => (hits || []).every((x) => on(x.t, 3));
export function isTriplet(g) {
  if (!g) return false;
  if (typeof g.triplet === 'boolean') return g.triplet;
  const B = beatsPerBar(g.meter || [4, 4]);
  const bar = (g.hits || []).filter((x) => x.t < B - EPS);
  return bar.some((x) => !on(x.t, 4)) && onThirds(bar);
}
export const stepsOf = (g, { bpb = 0 } = {}) => Math.max(1, Math.round((bpb || beatsPerBar(g?.meter || [4, 4])) * (isTriplet(g) ? 3 : 4)));
export function perBeat(g) {
  const [n, d] = g?.meter || [4, 4];
  return isTriplet(g) ? 3 : d === 8 && n % 3 === 0 ? 6 : 4;
}
