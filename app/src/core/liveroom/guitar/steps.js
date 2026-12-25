// @ts-check
// How many steps a bar of a beat is drawn and edited in [core; the guitar room]. Pure. A shuffle's hits sit on the
// thirds of a beat: on sixteen steps they'd round to the wrong ones, so its bar has twelve.
//
//   STEPS = 16                 a bar's steps (sixteenths in 4/4)
//   isTriplet(g) -> bool       a groove in triplets: some hit of its first bar off the sixteenths, every one on the
//                              thirds. An edited card keeps its groove's answer (g.triplet: beats.js grooveOfBeat), so
//                              clearing its last off-beat hit doesn't turn its bar into sixteenths; one edited when
//                              every bar had sixteen steps, with a hit off the thirds, keeps its sixteen
//   stepsOf(g, bpb) -> n       12 for a triplet groove in a bar of four beats, else STEPS
//   perBeat(n) -> n            the steps in a beat of a bar of four (3 or 4): where the grid marks its beats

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
export const stepsOf = (g, bpb = 4) => (Math.abs(bpb - 4) < EPS && isTriplet(g) ? 12 : STEPS);
export const perBeat = (n) => (n === 12 ? 3 : 4);
