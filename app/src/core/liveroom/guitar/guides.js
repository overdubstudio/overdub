// @ts-check
// The house's guide beat in the song's meter [core; the guitar room's DRUMMER stream, beside beats.js] (AJ, 2026-11-05:
// acoustic guitar in 3/4, and every groove the drummer had was in 4/4, so two bars of 3/4 came out kick, snare, kick,
// snare across the bar line). Pure: no DOM, no store, nothing random (the guide has no humanising).
//
// beats.js's GUIDE_ID ('house/guide') names the guide whatever the meter: grooveOfBeat(p, GUIDE_ID) is beats.js GUIDE
// in 4/4 (the metronome with a backbeat it always was, unchanged) and guideFor(p.meter) in any other, so a song in 3/4
// hears a waltz. The same goes for the riser's Guide card ({ groove: GUIDE_ID }).
//
//   guideFor(meter) -> groove | null    the guide for a meter other than 4/4 ([n, d]); null for 4/4 or no meter
//                                       (beats.js GUIDE is that one); a groove in core/grooves.js's shape with its own
//                                       meter, id GUIDE_ID, so realize plays it bar for bar
//   guideText(meter) -> string | null   the same, in the groove format (parseGrooves)
//   GUIDES                              the other meters the room offers, and what each guide plays (for the docs and
//                                       the checks): { '3/4', '6/8' } -> { text }
//
// The guides, one bar each, a row per piece, a cell per beat of the meter's unit (X accent, x a hit, o light, . rest):
//   3/4  hat x x x · snare . o o · kick X . .                   a waltz: the kick on the 1, the hat on every beat, a
//                                                               light snare (a brush tap on the brush kit) on 2 and 3
//   6/8  hat x o o x o o · snare . . . X . . · kick X . . . . .   two pulses of three eighths: the kick on the 1, the
//                                                               snare on the 4, the hat on every eighth, leaning on 1 and 4
//   any other: the hat on every unit, the kick on the 1, a light snare on the rest (n/8 with n a multiple of 3: the
//   snare on each dotted quarter after the first, the hat on the eighths)

import { parseGrooves } from '../../grooves.js';
import { validMeter } from '../../music.js';

const HEAD = ['style house  The room', 'human  0ms 0%', 'tempo  40-260'];
const cells = (n, at) => Array.from({ length: n }, (_, i) => at(i)).join('');

export function guideText(meter) {
  const [n, d] = validMeter(meter) ? meter : [4, 4];
  if (n === 4 && d === 4) return null;
  let hat, snare, kick, blurb;
  if (d === 8 && n % 3 === 0 && n >= 6) {
    // compound: a pulse every three eighths
    hat = cells(n, (i) => (i % 3 === 0 ? 'x' : 'o'));
    snare = cells(n, (i) => (i > 0 && i % 3 === 0 ? 'X' : '.'));
    kick = cells(n, (i) => (i === 0 ? 'X' : '.'));
    blurb = `${n}/8 in threes: the kick on the 1, the snare on each pulse after it, the hat on every eighth`;
  } else {
    hat = cells(n, () => 'x');
    snare = cells(n, (i) => (i === 0 ? '.' : 'o'));
    kick = cells(n, (i) => (i === 0 ? 'X' : '.'));
    blurb = n === 3 ? 'a waltz: the kick on the 1, the hat on every beat, a light snare on 2 and 3' : `${n}/${d}: the kick on the 1, the hat on every beat, a light snare on the rest`;
  }
  return [...HEAD, `meter  ${n}/${d}`, `blurb  ${blurb}`, 'verse  Guide  1 bar', `  hat    ${hat}`, `  snare  ${snare}`, `  kick   ${kick}`].join('\n');
}

const made = new Map();
export function guideFor(meter) {
  const [n, d] = validMeter(meter) ? meter : [4, 4];
  if (n === 4 && d === 4) return null;
  const key = `${n}/${d}`;
  if (!made.has(key)) {
    const parsed = parseGrooves(String(guideText([n, d])), { file: 'house' });
    const g = parsed.styles?.[0]?.grooves?.[0] || null;
    made.set(key, g ? Object.freeze(g) : null);
  }
  return made.get(key);
}

export const GUIDES = Object.freeze(Object.fromEntries(['3/4', '6/8'].map((k) => [k, Object.freeze({ text: guideText(k.split('/').map(Number)) })])));
