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
//   ACOUSTIC_PINS                  the riser's cards in 4/4: the guide, then four soft grooves from the library
//   ACOUSTIC_PINS_BY_METER, acousticPins(meter)   the cards in each meter the plate offers (3/4 and 6/8: the guide,
//                                  then the front room's own house beats, guides.js); planAcousticRoom puts in the
//                                  song's meter's, and the plate's meter button swaps them (beats-grid.js planMeter)
//   acousticSetup({ tuning, stack }) -> a setup (core/liveroom/places.js setupOf's shape) for planPlace
//   planAcousticRoom(p, { tuning, stack }) -> { ops, label: 'Into the front room', reason: 'room:place' }
//   isAcousticRoom(p) -> bool      the song's room is the front room
//
// The options at the setup (AJ, 2026-11-05: "I use just a mic'd guitar and no singing. but I also have a plugin one
// and will sing w/ it. leave the options during the setup"). Two room fields, each set only by a step by you, each
// answer one step (ui/liveroom/guitar/front.js asks them at the door's walk-in, in Getting started's Plug in, and on
// the stage's Setup button, O):
//   room.source 'mic' | 'pickup' (absent: 'mic')   how the guitar comes in. SOURCES[source] = { stack, eq, db, peak,
//                                  lowCut }: the board (a stack's chain), Slide Rule's params, the guitars' fader and
//                                  the peak it was measured from (dBFS), the low cut (Hz: the tuner keeps it)
//     FRONT_ROOM, ACOUSTIC_EQ, ACOUSTIC_DB      the mic'd guitar (below)
//     PICKUP_ROOM, PICKUP_EQ, PICKUP_DB         the guitar plugged in (a piezo: thin, quacky and spiky, so the body
//                                  put back, the quack cut, the top tamed, the spikes held harder, a little more plate)
//   room.voice 'none' | 'with' | 'over' (absent: 'none')    singing with the guitar: a Voice track (role 'voice',
//                                  audio, input { device: 'default', channel: 1 }: the mic) with VOICE_CHAIN at
//                                  VOICE_DB, and the guitars' input channel 2 (the instrument input). A take records
//                                  both at once (input/audioin.js's split). 'none': no Voice track, the guitar on
//                                  whichever channel moves (input 1 on the track). 'over' (docs/research/SINGING-SHEET.md
//                                  §4.1): singing over what's already recorded, a voice take of its own (a part's V
//                                  side): the Voice track (input { device: 'default' }, no channel: the room opens the
//                                  voice device for the take), the guitars' inputs as they were
//   sourceOf(p) -> 'mic' | 'pickup'; voiceOf(p) -> 'none' | 'with' | 'over'
//   planAcousticSource(p, source) -> { ops, label, reason: 'room:source', say, error? }   the board made the source's
//       (rig.js planChain, both guitars), Slide Rule's params whole (a band only the other source used goes), the
//       guitars' fader and room.managed, room.set { source, stack }. Refused once the song has a take
//   planAcousticVoice(p, voice) -> { ops, label, reason: 'room:voice', say, error? }   'with': the Voice track (before
//       the guitars), the guitars on input 2, room.set { voice, tracks, managed }; 'none': the Voice track removed, the
//       guitars on input 1, room.set { voice: 'none', tracks, managed }; 'over': the Voice track (before the guitars,
//       no channel) unless it's there, room.set { voice: 'over', tracks, managed }, the guitars untouched. 'with' and
//       'none' are refused once the song has a take, but for 'over' to 'none' with no take on the Voice track; 'over'
//       is allowed with takes (from 'with' with a take it changes nothing: the split takes are the first voice takes).
//       The Voice track 'over' makes is at VOICE_MIC_DB (the MacBook's mic: the voice device a V take opens), 'with''s
//       at VOICE_DB (a mic on the interface's input 1); a switch between them before any take moves its fader too
//     (say: the talkback's line for the step, or why it was refused)
//   lowCutOf(p, tuning) -> Hz        the guitars' low cut for a tuning: the front room's own (its source's), else the
//                                    electric places' (places.js lowCut)
//   inputsWords({ source, voice }) -> string   where each thing plugs in, in a line
// Both plans' steps undo exactly: the store's undo of the step puts the song back as it was.

import { planPlace } from '../plans.js';
import { setupOf, lowCut } from '../places.js';
import { finishChain } from '../kitchen-plans.js';
import { roomOf } from '../model.js';
import { GUIDE_ID } from './beats.js';
import { planChain, rigTracks } from './rig.js';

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
// The riser's cards in each meter the drummer's plate offers (AJ, 2026-11-05: the 4/4 cards above, cut at the bar line,
// were all the front room had in 3/4 and 6/8). The guide card is p1 in every meter (the guide is the meter's own,
// guides.js); the others are the front room's house beats in that meter (guides.js FRONT_BEATS), their pin ids the
// meter's own, so a 'pin:<id>' never comes to mean a card of another meter. The plate's meter button swaps them in the
// same step as the meter (beats-grid.js planMeter), while the riser is one of these sets as written.
// Their levels, measured (Rusty Brushes, its Brushes preset, at DRUMS_DB, the drums alone, eight bars at 92 rendered
// in Node, BS.1770; the guide in 3/4 reads -25.1 LUFS and in 6/8 -23.3 to -23.6): 3/4 Brush waltz -30.8 (5.7 under the
// guide), Jazz waltz -29.8 (4.7), Kick on one -31.6 (6.5); 6/8 ballad -29.7 (6.2), 6/8 shuffle -28.9 (5.4), 6/8 sparse
// -29.9 (6.6). The 4/4 cards against the 4/4 guide's -22.5: Eighths and Boom-chick -27.9 (5.4), Two-feel -28.9 (6.4),
// Rim -32.0 (9.5). tools/liveroom/checks-acoustic.js measures the new ones again (3 to 7 LU under the guide).
export const ACOUSTIC_PINS_BY_METER = Object.freeze({
  '4/4': ACOUSTIC_PINS,
  '3/4': Object.freeze([
    ACOUSTIC_PINS[0],
    Object.freeze({ id: 'p6', groove: 'front/brush-waltz', name: 'Brush waltz' }),
    Object.freeze({ id: 'p7', groove: 'front/jazz-waltz', name: 'Jazz waltz' }),
    Object.freeze({ id: 'p8', groove: 'front/kick-on-one', name: 'Kick on one' }),
  ]),
  '6/8': Object.freeze([
    ACOUSTIC_PINS[0],
    Object.freeze({ id: 'p9', groove: 'front/6-8-ballad', name: 'Ballad' }),
    Object.freeze({ id: 'p10', groove: 'front/6-8-shuffle', name: 'Shuffle' }),
    Object.freeze({ id: 'p11', groove: 'front/6-8-sparse', name: 'Sparse' }),
  ]),
});
// the front room's cards for a meter ([n, d] or 'n/d'), or null for a meter the plate doesn't offer
export function acousticPins(meter) {
  const k = Array.isArray(meter) ? meter.join('/') : String(meter || '4/4');
  return Object.hasOwn(ACOUSTIC_PINS_BY_METER, k) ? ACOUSTIC_PINS_BY_METER[k] : null;
}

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
  // (the riser's cards in the meter the song will have: the setup's 4/4 unless a take holds the song's own)
  const meterSet = plan.ops.find((o) => o.type === 'project.set' && Array.isArray(o.patch?.meter))?.patch.meter;
  if (!Array.isArray(room?.pins) || !room.pins.length) extra.pins = (acousticPins(meterSet || p.meter) || ACOUSTIC_PINS).map((x) => ({ ...x }));
  if (!room?.stack) extra.stack = stack?.id ? { id: stack.id, ...(stack.name ? { name: stack.name } : {}) } : { id: FRONT_ROOM.id, name: FRONT_ROOM.name };
  if (Object.keys(extra).length) ops.push({ type: 'room.set', patch: extra });
  return { ops, label: 'Into the front room', reason: 'room:place' };
}

export function isAcousticRoom(p) {
  return roomOf(p)?.place === PLACE;
}

/* ------------------------------------------------------------------------------------------------ the options */
// The guitar plugged in: a piezo under the saddle sounds thin (little body), quacky (a honk around 1-2 kHz) and spiky
// (every pick attack a sharp peak), its top glassy. So: the same three pedals, Pearl Press squeezing the spikes harder
// (PEAK RED 5, more of it wet), Lobster Plate a little bigger and darker (the room a mic would have heard), then Slide
// Rule putting the body back at 160 Hz, taking the quack out at 1.4 kHz and the glass off over 6.5 kHz.
export const PICKUP_ROOM = Object.freeze({
  id: 'house.acoustic.pickup',
  name: 'The front room’s pickup board',
  chain: Object.freeze([
    { device: 'pedal.pearl', params: { peak: 5, gain: 0, blend: 8, mode: 0 }, on: true },
    { device: 'pedal.lobsterplate', params: { decay: 4, tone: 4, pre: 20, mix: 3 }, on: true },
    { device: 'pedal.delay', params: { time: 2, fb: 3, mix: 3 }, on: false },
  ].map((l) => Object.freeze(l))),
});
// Slide Rule on a pickup: band 1 a LOW CUT 12 at 70 Hz, band 2 a bell +3 dB at 160 Hz (the body), band 3 a bell -4 dB
// at 1.4 kHz (the quack), band 7 a HIGH SHELF -3 dB over 6.5 kHz (the glass)
export const PICKUP_EQ = Object.freeze({
  b1_on: 1, b1_type: 3, b1_freq: 70, b1_q: 0.7,
  b2_on: 1, b2_type: 0, b2_freq: 160, b2_gain: 3, b2_q: 0.8,
  b3_on: 1, b3_type: 0, b3_freq: 1400, b3_gain: -4, b3_q: 1.2,
  b7_on: 1, b7_type: 2, b7_freq: 6500, b7_gain: -3, b7_q: 0.7,
});
// The guitars' fader on a pickup, dB: measured, not guessed, the way ACOUSTIC_DB was. A pickup strum (tools/liveroom/
// fake.js piezo: the same open chords thinned under 200 Hz, a honk at 1.4 kHz, a glassy top, a click on every pick
// attack) coming in at a −9 dBFS peak, on Guitar L through the pickup board and Slide Rule, rendered offline in
// Chromium (the pedals are graph devices), BS.1770: -18.4 LUFS at 4.7 dB, so at this fader it reads -17.0 (peak
// -3.9 dBTP), the kitchen's take level. Its peaks sit higher over its loudness than the mic's (the clicks), and the
// firmer squeeze takes a little more off a hotter guitar: played at −14 it lands at -16.6, at −5 at -17.7, from the
// faders front-level.js sets. tools/liveroom/checks-front.js measures it again.
export const PICKUP_DB = 6.1;

// The voice, when you sing with the guitar (the kitchen table's voice chain, core/liveroom/kitchen-plans.js, with the
// front room's plate for its room): Slide Rule's low cut at 100 Hz, Squeeze Box gently on the loudest words, a touch
// of Lobster Plate.
export const VOICE_CHAIN = Object.freeze([
  { device: 'core.eq8', params: { b1_on: 1, b1_type: 3, b1_freq: 100, b1_gain: 0, b1_q: 0.7, out_gain: 0 }, on: true },
  { device: 'core.comp', params: { threshold: -22, ratio: 2.5, attack: 12, release: 140, knee: 6, auto: 0, makeup: 2, mix: 1 }, on: true },
  { device: 'pedal.lobsterplate', params: { decay: 3, tone: 5, pre: 30, mix: 1.5 }, on: true },
].map((l) => Object.freeze(l)));
// The voice's fader, dB, measured: a sung line (tools/liveroom/checks-front.js: fake.js voice, three phrases over the
// strum's eight bars of 3/4 at 92) coming in at a −9 dBFS peak, on the Voice through VOICE_CHAIN, rendered offline in
// Chromium: -19.1 LUFS at 0 dB, so at this fader it reads -14.0 (peak -4.2 dBTP), VOICE_OVER over the guitars' take
// level, where a voice sits over its own guitar. tools/liveroom/checks-front.js measures it again.
export const VOICE_DB = 5.1;
// (the sung line's true peak; the level check, front-level.js readPlaying, reads eight seconds of it, anywhere in it,
// at −9.0: the same measure, so the fader it sets from your singing is this one's)
export const VOICE_PEAK = -9;
// How far the voice's loudness follows its peak, LU a dB, measured: Squeeze Box (−22 dB, 2.5:1) holds a hotter line
// down, so a voice 5 dB quieter comes out about 2.3 LU quieter, not 5. The same line at −14 and −5 dBFS, the fader
// moved the whole difference, read −11.3 (2.7 LU over where it should) and −16.3 (2.3 under); so 0.45, and the fader
// the level check sets is VOICE_DB + VOICE_SLOPE × (VOICE_PEAK − your peak). checks-front.js renders both again.
export const VOICE_SLOPE = 0.45;
// where the voice sits over the guitar, LU (over the kitchen's take level, where the guitars land)
export const VOICE_OVER = 3;
// The voice sung over the guitar (room.voice 'over', a part's V side: docs/research/SINGING-SHEET.md §4.3), on the
// MacBook's own mic: the Voice's fader, dB, measured the same way at a built-in mic's level, the same sung line at a
// −18 dBFS peak through VOICE_CHAIN, rendered offline in Chromium, BS.1770: -24.1 LUFS at 0 dB, so at this fader it
// reads -14.0 (peak -5.7 dBTP), VOICE_OVER over the take level, where the split take's voice sits. A quieter line is
// under the squeeze's threshold, so the loudness follows the peak more closely than VOICE_SLOPE: the same line at −22
// and −14 read -27.7 and -21.4 at 0 dB (0.79 LU a dB; −26 read -31.7, −12 -20.4). The Voice track 'over' makes starts
// here, and the setup's Sing a line sets it from your singing as VOICE_MIC_DB + VOICE_MIC_SLOPE × (VOICE_MIC_PEAK −
// your peak) (front-level.js planLevel): a line peaking from −24 to −14 lands within 1 LU of −14 (at −24, −14.8; at −14,
// −14.5), past that a little more under (−12: −15.1; −26: −15.2). tools/liveroom/checks-front.js renders it again.
export const VOICE_MIC_DB = 10.1;
export const VOICE_MIC_PEAK = -18;
export const VOICE_MIC_SLOPE = 0.8;

// (peak: the calibration strum's true peak. The level check, front-level.js readPlaying, reads eight seconds of each,
// anywhere in it, as the analyser hands them over: mic'd −9.0 to −9.6, the pickup −9.0 to −9.4, the same measure.
// slope: how far the guitar's loudness follows its peak, LU a dB, measured with the fader moved the whole difference:
// mic'd, at −14 and −5 dBFS it read −17.0 and −17.2 (1.0); the pickup's firmer squeeze, −16.2 and −17.3 (0.88). The
// fader the level check sets is db + slope × (peak − your peak); tools/liveroom/checks-front.js renders it again)
export const SOURCES = Object.freeze({
  mic: Object.freeze({ stack: FRONT_ROOM, eq: ACOUSTIC_EQ, db: ACOUSTIC_DB, peak: -9, slope: 1, lowCut: ACOUSTIC_EQ.b1_freq }),
  pickup: Object.freeze({ stack: PICKUP_ROOM, eq: PICKUP_EQ, db: PICKUP_DB, peak: -9, slope: 0.88, lowCut: PICKUP_EQ.b1_freq }),
});
// (the ids are forever: 'over' added for the singing sheet, SINGING-SHEET.md §4.1)
export const VOICES = Object.freeze(['none', 'with', 'over']);

export const sourceOf = (p) => (roomOf(p)?.source === 'pickup' ? 'pickup' : 'mic');
export const voiceOf = (p) => { const v = roomOf(p)?.voice; return v === 'with' || v === 'over' ? v : 'none'; };

export function lowCutOf(p, tuning) {
  return isAcousticRoom(p) ? SOURCES[sourceOf(p)].lowCut : lowCut(tuning);
}

export function inputsWords({ source = 'mic', voice = 'none' } = {}) {
  if (voice === 'with') return source === 'pickup' ? 'Your voice on input 1, the mic; the guitar plugged into input 2.' : 'Your voice on input 1; the guitar’s mic on input 2.';
  if (voice === 'over') return 'The guitar stays on the interface; your voice goes on the MacBook’s mic for each voice take, on headphones.';
  return source === 'pickup' ? 'The guitar plugged in, on whichever input moves.' : 'The guitar’s mic, on whichever input moves.';
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const trackOf = (p, id) => (p.tracks || []).find((t) => t.id === id) || null;
const hasTake = (p) => (p.tracks || []).some((t) => (t.clips || []).some((c) => c.kind === 'audio'));
const hasTakeOn = (t) => !!t && (t.clips || []).some((c) => c.kind === 'audio');
const r1 = (x) => Math.round(x * 10) / 10;
export const fmtDb = (x) => `${r1(x) > 0 ? '+' : r1(x) < 0 ? '−' : ''}${Math.abs(r1(x)).toFixed(1)} dB`;
const nope = (label, reason, error) => ({ ops: [], label, reason, say: error, error });
// (the front room's Slide Rule on a guitar track: the first core.eq8, after the gear)
const eqOf = (t) => (t?.inserts || []).find((fx) => fx.device === 'core.eq8') || null;

export function planAcousticSource(p, source) {
  const label = source === 'pickup' ? 'Guitar: pickup' : 'Guitar: mic’d', reason = 'room:source';
  if (!isAcousticRoom(p)) return nope(label, reason, 'The guitar’s source is the front room’s.');
  if (!SOURCES[source]) return nope(label, reason, 'The guitar is mic’d or plugged in: "mic" or "pickup".');
  const room = roomOf(p);
  if (sourceOf(p) === source) return { ops: [], label, reason, say: '' };
  // (what happened and why: it stays as the take was recorded)
  if (hasTake(p)) return nope(label, reason, `The guitar stays ${sourceOf(p) === 'pickup' ? 'on the pickup' : 'mic’d'}: there’s a take, recorded that way.`);
  const S = SOURCES[source], other = SOURCES[source === 'pickup' ? 'mic' : 'pickup'];
  const tracks = rigTracks(p);
  if (!tracks.length) return nope(label, reason, 'There’s no guitar in this room.');
  // the board, on both guitars (what's the same stays, set in place)
  const chain = planChain(p, S.stack.chain.map((l) => ({ device: l.device, params: { ...l.params }, on: l.on })), { label });
  const ops = [...chain.ops];
  // Slide Rule, whole: the source's bands, and a band only the other one used taken out
  const params = {};
  for (const k of Object.keys(other.eq)) params[k] = null;
  Object.assign(params, S.eq);
  const managed = isObj(room.managed) ? JSON.parse(JSON.stringify(room.managed)) : {};
  for (const id of tracks) {
    const t = trackOf(p, id), eq = eqOf(t);
    if (eq) ops.push({ type: 'insert.set', track: id, insert: eq.id, patch: { params } });
    else ops.push({ type: 'insert.add', track: id, insert: { device: 'core.eq8', params: { ...S.eq }, on: true } });
    if (t.gain !== S.db) ops.push({ type: 'track.set', track: id, patch: { gain: S.db } });
    managed[id] = { ...(isObj(managed[id]) ? managed[id] : {}), gain: S.db };
  }
  ops.push({ type: 'room.set', patch: { source, stack: { id: S.stack.id, name: S.stack.name }, managed } });
  const say = source === 'pickup'
    ? `The guitar’s plugged in. Slide Rule puts the body back and takes the quack out, the board holds the spikes down; the guitars at ${fmtDb(S.db)}.`
    : `The guitar’s on a mic. A soft squeeze, a little plate, the rumble cut under ${S.lowCut} Hz; the guitars at ${fmtDb(S.db)}.`;
  return { ops, label, reason, say };
}

export function planAcousticVoice(p, voice) {
  const label = voice === 'with' ? 'Singing with the guitar' : voice === 'over' ? 'Singing over the guitar' : 'No singing', reason = 'room:voice';
  if (!isAcousticRoom(p)) return nope(label, reason, 'Singing with the guitar is the front room’s.');
  if (!VOICES.includes(voice)) return nope(label, reason, 'Singing is "none", "with" or "over".');
  const room = roomOf(p);
  const roles = isObj(room.tracks) ? { ...room.tracks } : {};
  const managed = isObj(room.managed) ? JSON.parse(JSON.stringify(room.managed)) : {};
  const vt = roles.voice ? trackOf(p, roles.voice) : null;
  const guitars = rigTracks(p);
  const input = (ch) => ({ device: 'default', channel: ch });
  const onInput = (ch) => guitars.every((id) => { const i = trackOf(p, id)?.input; return isObj(i) && i.device === 'default' && i.channel === ch; });
  const now = voiceOf(p);
  if (voice === 'over') {
    if (now === 'over' && vt) return { ops: [], label, reason, say: '' };
    // (from 'with' with a take: the split takes are the first voice takes, and the guitars stay on input 2)
    if (now === 'with' && hasTake(p)) return { ops: [], label, reason, say: '' };
  } else {
    if (now === voice && (voice === 'with') === !!vt && onInput(voice === 'with' ? 2 : 1)) return { ops: [], label, reason, say: '' };
    // (the takes were recorded on the inputs they were: a Voice track with a take on it, or a guitar's, stays as it is;
    // a Voice track sung over the guitar with no take on it yet can go)
    const overEmpty = now === 'over' && voice === 'none' && !hasTakeOn(vt);
    if (hasTake(p) && !overEmpty) return nope(label, reason, `Singing stays ${now === 'none' ? 'off' : now === 'over' ? 'over the guitar' : 'on'}: there’s a take, recorded that way.`);
  }
  const ops = [];
  const setInputs = (ch) => {
    for (const id of guitars) {
      const was = trackOf(p, id)?.input;
      if (!(isObj(was) && was.device === 'default' && was.channel === ch)) ops.push({ type: 'track.set', track: id, patch: { input: { ...(isObj(was) ? was : {}), ...input(ch) } } });
    }
  };
  if (voice === 'with') {
    if (!vt) {
      const at = guitars.length ? (p.tracks || []).findIndex((t) => t.id === guitars[0]) : -1;
      ops.push({
        type: 'track.add', ref: 'voice', ...(at >= 0 ? { index: at } : {}),
        track: { name: 'Voice', kind: 'audio', inserts: VOICE_CHAIN.map((l) => ({ device: l.device, params: { ...l.params }, on: l.on })), gain: VOICE_DB, pan: 0, input: input(1), by: 'you' },
      });
      roles.voice = '$voice';
      managed.$voice = { gain: VOICE_DB, pan: 0 };
    } else if (!(isObj(vt.input) && vt.input.device === 'default' && vt.input.channel === 1)) {
      // (the Voice track 'over' made, before any take: onto input 1, the mic, at the interface's mic's fader)
      ops.push({ type: 'track.set', track: vt.id, patch: { input: { ...(isObj(vt.input) ? vt.input : {}), ...input(1) }, ...(now === 'over' && vt.gain !== VOICE_DB ? { gain: VOICE_DB } : {}) } });
      if (now === 'over') managed[vt.id] = { ...(isObj(managed[vt.id]) ? managed[vt.id] : {}), gain: VOICE_DB, pan: 0 };
    }
    setInputs(2);
    ops.push({ type: 'room.set', patch: { voice: 'with', tracks: roles, managed } });
    // (a mic'd guitar with a vocal mic takes two mic inputs: on a Scarlett Solo input 2 is the instrument jack only)
    const mic = sourceOf(p) === 'mic' ? ', its mic on a mic input of its own' : '';
    return { ops, label, reason, say: `Singing: your voice on input 1, the mic, the guitar on input 2${mic}. A Voice track with a low cut, a gentle squeeze and a touch of plate, at ${fmtDb(VOICE_DB)}.` };
  }
  if (voice === 'over') {
    // a voice sung over what's there: its own takes, on the voice device the room opens for them (no channel here)
    if (!vt) {
      const at = guitars.length ? (p.tracks || []).findIndex((t) => t.id === guitars[0]) : -1;
      ops.push({
        type: 'track.add', ref: 'voice', ...(at >= 0 ? { index: at } : {}),
        track: { name: 'Voice', kind: 'audio', inserts: VOICE_CHAIN.map((l) => ({ device: l.device, params: { ...l.params }, on: l.on })), gain: VOICE_MIC_DB, pan: 0, input: { device: 'default' }, by: 'you' },
      });
      roles.voice = '$voice';
      managed.$voice = { gain: VOICE_MIC_DB, pan: 0 };
    } else if (now === 'with') {
      // (from 'with' before any take: the Voice track off input 1, the guitars back on whichever input moves, the
      // voice's fader the MacBook mic's: the voice device the room opens for a V take)
      const { channel: _ch, ...rest } = isObj(vt.input) ? vt.input : {};
      ops.push({ type: 'track.set', track: vt.id, patch: { input: { ...rest, device: 'default' }, ...(vt.gain !== VOICE_MIC_DB ? { gain: VOICE_MIC_DB } : {}) } });
      managed[vt.id] = { ...(isObj(managed[vt.id]) ? managed[vt.id] : {}), gain: VOICE_MIC_DB, pan: 0 };
      setInputs(1);
    }
    ops.push({ type: 'room.set', patch: { voice: 'over', tracks: roles, managed } });
    const guitarsSay = now === 'with' ? 'The guitar’s back on whichever input moves.' : 'The guitars stay as they were recorded.';
    return { ops, label, reason, say: `Singing over the guitar: a Voice track with a low cut, a gentle squeeze and a touch of plate, at ${fmtDb(VOICE_MIC_DB)} for the MacBook’s mic. ${guitarsSay}` };
  }
  delete roles.voice;
  if (vt) delete managed[vt.id];
  ops.push({ type: 'room.set', patch: { voice: 'none', tracks: Object.keys(roles).length ? roles : null, managed: Object.keys(managed).length ? managed : null } });
  if (vt) ops.push({ type: 'track.remove', track: vt.id });
  // (from 'over' the guitars were never moved, and with their takes they stay where they were recorded)
  if (now !== 'over') setInputs(1);
  return { ops, label, reason, say: 'Just the guitar: the Voice track’s gone, and the guitar’s on whichever input moves.' };
}
