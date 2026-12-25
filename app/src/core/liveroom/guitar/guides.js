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
//
// The front room's cards in 3/4 and 6/8 (AJ, 2026-11-05: "more" in the front room; core/liveroom/guitar/acoustic.js
// ACOUSTIC_PINS_BY_METER puts them on the riser). House beats like the guide, not the library's: written for Rusty
// Brushes (core.brushkit: 'roll' is its snare swirl, held; 'pedal' the hat's foot), in the meter they're played in, so
// realize plays them bar for bar. Their ids ('front/<slug>') go into songs (room.pins[].groove, room.beat): forever.
// Not in the book (core/grooves.js's library, its counts and find_grooves are unchanged), as the guide isn't.
//   FRONT_BEATS                         { id: groove } the six, frozen; ids FRONT_IDS['3/4'] and ['6/8'], in card order
//   frontBeat(id) -> groove | null      one of them (beats.js grooveOfBeat looks here before the library)
//   FRONT_TEXT                          { '3/4', '6/8' } -> the groove format (parseGrooves)
// What they play (X accent, x a hit, o light, g feathered, . rest; a group per beat in 3/4, a bar of eighths in 6/8):
//   3/4  Brush waltz   boom-swish-swish: kick X . . · swirl . x x · the hat's foot . o o
//        Jazz waltz    the ride's ding, ding-da, ding (triplets: x.. x.x x..), the kick feathered on every beat, the
//                      hat's foot on 2, a feathered snare on the last triplet of the bar
//        Kick on one   the kick on the 1 and the hat's foot on 3, nothing else
//   6/8  6/8 ballad    kick X..... · snare ...X.. · the eighths swirled (x o o x o o)
//        6/8 shuffle   12/8 in two: the hat long-short (x.xx.x), kick X....o (the pick-up into the 1), snare on the 4
//        6/8 sparse    the kick on the 1, a swirl and the hat's foot on the 4
// Their levels: measured on Rusty Brushes at acoustic.js DRUMS_DB (acoustic.js ACOUSTIC_PINS_BY_METER's comment).
//
// The count-in (the front room's, in a compound meter): two dotted-quarter sticks a bar in 6/8, not three quarters.
//   countPulse(p) -> beats              the sticks' spacing: 1.5 in the front room in n/8 with n a multiple of 3 (6/8,
//                                       9/8, 12/8), else 1 (every beat: 4/4, 3/4, and every electric place as it was)
//   countSticks(p) -> n                 the sticks a bar of the count has (6/8 in the front room: 2; 3/4: 3; 4/4: 4)
//   countAt(beat, { from, beats, pulse }, bpb) -> { n, i, u } | null   the count's numeral at a beat, one a stick: n
//                                       (1 to the sticks a bar), i the stick's index from the count's start, u the
//                                       position in sticks; null before the count or after it. The drummer's plate and
//                                       the recording view's big numeral both count with it, so the screen says what
//                                       the sticks play (6/8: 1 2, never a 3 with no stick under it)

import { parseGrooves } from '../../grooves.js';
import { validMeter, beatsPerBar } from '../../music.js';
import { roomOf } from '../model.js';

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

/* ------------------------------------------------------------------------------------------------ the front room's cards */
// (velocities: the marks, then `accent` per row scales them, measured into place: acoustic.js ACOUSTIC_PINS_BY_METER)
const FRONT_HEAD = ['style front  The front room', 'tempo  50-200', 'kit  acoustic', 'human  4ms 5%'];
export const FRONT_TEXT = Object.freeze({
  '3/4': [
    ...FRONT_HEAD,
    'meter  3/4',
    'blurb  brushes in three, for a waltz',
    'verse  Brush waltz  1 bar',
    '  kick    X . .',
    '  roll    . x x',
    '  pedal   . o o',
    'verse  Jazz waltz  1 bar',
    '  accent  ride 1 .8 .8 .8 .8',
    '  ride    x.. x.x x..',
    '  kick    g g g',
    '  pedal   . x .',
    '  snare   ... ... ..g',
    'verse  Kick on one  1 bar',
    '  kick    X . .',
    '  pedal   . . o',
  ].join('\n'),
  '6/8': [
    ...FRONT_HEAD,
    'meter  6/8',
    'blurb  brushes in two threes, for a ballad',
    'verse  6/8 ballad  1 bar',
    '  roll    xooxoo',
    '  snare   ...X..',
    '  kick    X.....',
    'verse  6/8 shuffle  1 bar',
    '  accent  hat 1 .85 .85 .85 .85',
    '  hat     x.xx.x',
    '  snare   ...X..',
    '  kick    X....o',
    'verse  6/8 sparse  1 bar',
    '  accent  pedal .72',
    '  roll    ...x..',
    '  pedal   ...X..',
    '  kick    X.....',
  ].join('\n'),
});
const FRONT = (() => {
  const out = {}, ids = {};
  for (const [k, text] of Object.entries(FRONT_TEXT)) {
    const parsed = parseGrooves(text, { file: `front ${k}` });
    if (parsed.errors.length) throw new Error(`guides.js: the front room's ${k} cards: ${parsed.errors.join('; ')}`);
    ids[k] = Object.freeze(parsed.grooves.map((g) => g.id));
    for (const g of parsed.grooves) out[g.id] = Object.freeze(g);
  }
  return { beats: Object.freeze(out), ids: Object.freeze(ids) };
})();
export const FRONT_BEATS = FRONT.beats;
export const FRONT_IDS = FRONT.ids;
export const frontBeat = (id) => (typeof id === 'string' && Object.hasOwn(FRONT_BEATS, id) ? FRONT_BEATS[id] : null);

/* ------------------------------------------------------------------------------------------------ the count-in */
const compound = (m) => validMeter(m) && m[1] === 8 && m[0] % 3 === 0 && m[0] >= 6;
export function countPulse(p) {
  return roomOf(p)?.place === 'acoustic' && compound(p?.meter) ? 1.5 : 1;
}
export function countSticks(p) {
  return Math.max(1, Math.round(beatsPerBar(validMeter(p?.meter) ? p.meter : [4, 4]) / countPulse(p)));
}
export function countAt(beat, k, bpb) {
  if (!Number.isFinite(beat) || !k || !Number.isFinite(k.from) || !(k.beats > 0)) return null;
  const pu = k.pulse > 0 ? k.pulse : 1, u = (beat - k.from) / pu, i = Math.floor(u + 1e-6);
  if (i < 0 || i * pu >= k.beats - 1e-6) return null;
  const per = Math.max(1, Math.round((bpb > 0 ? bpb : 4) / pu));
  return { n: (i % per) + 1, i, u };
}
