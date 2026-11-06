// @ts-check
// The front room's setup [core; the guitar room's second place] (AJ, 2026-11-05: acoustic guitar in 3/4, with the
// webcam, for music videos: "on top of this branch we just mock up an acoustic recording room?"). Pure.
//
// The front room is the guitar room's frame (ui/liveroom/guitar/: takes, the part line, the tape, the talkback, the
// Camera) with a quiet setup: no amp and no cab on the guitars, a soft compressor and a little plate on the board, the
// room's Slide Rule EQ cutting the rumble and the box, the drummer on brushes, and a gentle finish. Picking it at the
// door is one step by you (core/liveroom/plans.js planPlace with this setup): the tempo and the meter (92, 4/4: the
// drummer's plate sets 3/4 or 6/8), Guitar L and Guitar R (audio, both on the front room's board, then the EQ), the
// Drums (Rusty Brushes, the house's), the master's Bare finish (the kitchen table's: core/liveroom/kitchen-plans.js
// finishChain), and the room: place 'acoustic', tuning, the tracks by role, the riser's beat (the guide, in the song's
// meter: ./guides.js) and its cards. No rig id (the amp's settings are the electric places'), no bass, no parts.
//
//   FRONT_ROOM = { id: 'house.acoustic.front', name: 'The front room’s board', chain }   Pearl Press (a gentle
//       compressor, half dry), Lobster Plate (a short plate, a little wet), Echo Reef (a delay, off)
//   ACOUSTIC_EQ                    Slide Rule's params on an acoustic: a 12 dB low cut at 80 Hz (band 1, where the tuner
//                                  moves a guitar's low cut), 2.5 dB out of the box at 250 Hz, a little air over 8 kHz
//   ACOUSTIC_DB                    the guitars' fader, measured (below; tools/liveroom/checks-acoustic.js measures it
//                                  again)
//   DRUMS_DB                       the brushes' fader, measured: the guide sits under the guitar (below)
//   ACOUSTIC_PANS                  the double's pans, L70 and R70: Guitar R's from the setup, Guitar L's once a part
//                                  has both sides (measured, below; tools/liveroom/checks-doubles.js)
//   ACOUSTIC_PINS                  the riser's cards: the guide, then four soft grooves from the library (4/4: in 3/4
//                                  or 6/8 a card plays the top of each of its bars, beats.js)
//   acousticSetup({ tuning, stack }) -> a setup (core/liveroom/places.js setupOf's shape) for planPlace
//   planAcousticRoom(p, { tuning, stack }) -> { ops, label: 'Into the front room', reason: 'room:place' }
//   isAcousticRoom(p) -> bool      the song's room is the front room

import { planPlace } from '../plans.js';
import { setupOf } from '../places.js';
import { finishChain } from '../kitchen-plans.js';
import { roomOf } from '../model.js';
import { GUIDE_ID } from './beats.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
export const PLACE = 'acoustic';

export const FRONT_ROOM = Object.freeze({
  id: 'house.acoustic.front',
  name: 'The front room’s board',
  chain: Object.freeze([
    // a soft squeeze on the strum's peaks, half of it dry (PEAK RED low: a couple of dB on the loudest strums)
    { device: 'pedal.pearl', params: { peak: 3, gain: 0, blend: 6, mode: 0 }, on: true },
    // a short plate, a little wet: the room around the guitar, not a hall
    { device: 'pedal.lobsterplate', params: { decay: 3, tone: 5, pre: 20, mix: 2 }, on: true },
    { device: 'pedal.delay', params: { time: 2, fb: 3, mix: 3 }, on: false },
  ].map((l) => Object.freeze(l))),
});

// Slide Rule (core.eq8): band 1 a LOW CUT 12 at 80 Hz, band 3 a bell, band 7 a HIGH SHELF
export const ACOUSTIC_EQ = Object.freeze({
  b1_on: 1, b1_type: 3, b1_freq: 80, b1_q: 0.7,
  b3_on: 1, b3_type: 0, b3_freq: 250, b3_gain: -2.5, b3_q: 0.9,
  b7_on: 1, b7_type: 2, b7_freq: 8000, b7_gain: 1.5, b7_q: 0.7,
});

// The guitars' fader, dB: measured, not guessed. A strummed acoustic (tools/liveroom/fake.js strum: open chords, five
// strums a bar in 3/4 at 92) coming in at a -9 dBFS peak (the middle of input/level.js's window, -12 to -6), on Guitar
// L through the front room's board and EQ, rendered offline in Chromium (the pedals are graph devices), BS.1770: -24.7
// LUFS at 0 dB in from a -12 peak, so at this fader it reads -17.1 (peak -4.2 dBTP), the kitchen table's take level
// (kitchen-plans.js TAKE_LEVEL, -17: where the house puts an acoustic under the Bare finish). A guitar played softer
// or louder lands that much lower or higher: the board's compressor only touches the loudest strums.
// tools/liveroom/checks-acoustic.js measures it again.
export const ACOUSTIC_DB = 4.7;
// The brushes' fader, dB: measured the same way, the drums alone (the master out). The guide on Rusty Brushes (its
// Brushes preset) in 3/4 reads -25.1 LUFS at this fader, 8 LU under that guitar (the kitchen's players sit 9 to 14
// under the take; the guide a little nearer, so it's heard); in 4/4, with its backbeat, -22.5 (5.4 under); in 6/8
// -23.5. The cards read 3 to 7 LU under the guide (the rim card quietest).
export const DRUMS_DB = -3.3;

// The double's pans (two takes of a part, Guitar L and Guitar R): wide, not hard. Guitar R sits at R70 from the setup
// and Guitar L at L70 once a part has both sides (the pan lane mirrors R's: core/liveroom/double.js; a part on one
// side plays centred). Measured: two strummed takes of the same part (seeded apart, a few ms off each other, as two
// passes are), each at a -9 dBFS peak through the board at ACOUSTIC_DB, rendered offline in Chromium, BS.1770. The
// pair at 70 reads -16.4 LUFS against the take alone centred at -17.1 (the pan law keeps a side at full level, so the
// double adds 0.7 LU and the fader stays), its channels within 0.1 dB, correlation 0.73, the side 8.1 dB under the
// mid. At 60: 0.85 and -11.0 dB, narrower; at 80: 0.55 and -5.3; hard (100): -0.01 and 0.1 dB, two guitars in
// two speakers with a hole between. tools/liveroom/checks-doubles.js measures it again.
export const ACOUSTIC_PANS = Object.freeze({ guitarL: -0.7, guitarR: 0.7 });

export const ACOUSTIC_PINS = Object.freeze([
  Object.freeze({ id: 'p1', groove: GUIDE_ID, name: 'Guide' }),
  Object.freeze({ id: 'p2', groove: 'pop/eighths', name: 'Eighths' }),
  Object.freeze({ id: 'p3', groove: 'country/boom-chick', name: 'Boom-chick' }),
  Object.freeze({ id: 'p4', groove: 'pop/rim-and-floor', name: 'Rim' }),
  Object.freeze({ id: 'p5', groove: 'jazz/two-feel', name: 'Two-feel' }),
]);

const BRUSHES = { tune: 0, decay: 100, tone: 0, level: 0, kick_level: -4, snare_level: 4, swirl_level: 6, hat_level: 0, toms_level: -3, ride_level: 8, crash_level: -2 };

export function acousticSetup({ tuning = null, stack = null } = {}) {
  // (the electric places' frame for the role tracks' names, colours and pans; everything that sounds is the front room's)
  const S = setupOf('metal', { tuning: tuning || 'standard' });
  const chain = clone((stack && Array.isArray(stack.chain) ? stack.chain : null) || FRONT_ROOM.chain);
  const eq = { device: 'core.eq8', params: { ...ACOUSTIC_EQ }, on: true };
  const tracks = [];
  for (const t of S.tracks) {
    if (t.role === 'guitarL' || t.role === 'guitarR') tracks.push({ ...clone(t), inserts: [...clone(chain), clone(eq)], gain: ACOUSTIC_DB, ...(t.role === 'guitarR' ? { pan: ACOUSTIC_PANS.guitarR } : {}) });
    else if (t.role === 'drums') tracks.push({ ...clone(t), instrument: { device: 'core.brushkit', params: { ...BRUSHES } }, inserts: [], gain: DRUMS_DB });
  }
  const names = Object.fromEntries(tracks.map((t) => [t.role, t.name]));
  return { ...S, tempo: 92, range: [40, 200], meter: [4, 4], tuning: tuning || 'standard', tracks, names, master: finishChain('bare'), finish: 'bare', finishes: ['bare', 'warm', 'close'], rig: null, rigs: [], form: [], kick: 'HUSH' };
}

export function planAcousticRoom(p, { tuning = null, stack = null } = {}) {
  const setup = acousticSetup({ tuning, stack });
  const plan = planPlace(p, { place: PLACE, tuning: setup.tuning, setup });
  // (no amp, so no rig: planPlace names the place's first rig, and the front room has none)
  const ops = plan.ops.map((o) => {
    if (o.type !== 'room.set' || o.patch?.place !== PLACE || !('rig' in o.patch)) return o;
    const { rig: _rig, ...patch } = o.patch;
    return { ...o, patch };
  });
  const room = roomOf(p);
  const extra = {};
  if (!room?.beat) extra.beat = GUIDE_ID;
  if (!Array.isArray(room?.pins) || !room.pins.length) extra.pins = ACOUSTIC_PINS.map((x) => ({ ...x }));
  if (!room?.stack) extra.stack = stack?.id ? { id: stack.id, ...(stack.name ? { name: stack.name } : {}) } : { id: FRONT_ROOM.id, name: FRONT_ROOM.name };
  if (Object.keys(extra).length) ops.push({ type: 'room.set', patch: extra });
  return { ops, label: 'Into the front room', reason: 'room:place' };
}

export function isAcousticRoom(p) {
  return roomOf(p)?.place === PLACE;
}
