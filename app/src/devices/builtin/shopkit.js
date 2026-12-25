// @ts-check
// core.shopkit: Shop Kit. The kit Virtuosity Kit plays (Virtuosity Drums, CC0: a jazz kit in a Boston drum shop,
// played by Austin McMahon), here with its microphones on faders: the close ones, the overheads and the room, each
// recorded at the same moment, so they add up in the time and the phase they had in the room. tools/kits/virtuosity-mics.js
// names every upstream file and says why each was taken; tools/kits/stems.js builds the kit; stemkit.js is the kernel,
// and how a velocity finds its stroke. docs/DEVICES.md "Shop Kit" is what it does.
import { defineDevice } from '../registry.js';
import { pieceLevel } from './drumsampler.js';
import { stemKitKernel } from './stemkit.js';

// The kit this device plays: the SHA-256 of app/kits/<hex>.odk, built by tools/fetch-kits.js. A different kit is a new
// hash (and a new golden scene); songs carry only this.
export const SHOPKIT_HASH = 'sha256-0fd0bfe23cf24f0012b427212155850eeae86aab24d7f6b63d403338961a746d';

// The note map: [MIDI note, piece, name], on Studio A's numbers where this kit has the piece, and the nearest one where
// it doesn't (two toms play for six, one crash for two).
export const NOTE_MAP = [
  [35, 'kick', 'Kick (35)'], [36, 'kick', 'Kick'],
  [38, 'snare', 'Snare'], [40, 'rim', 'Rimshot'], [37, 'stick', 'Side stick'],
  [42, 'hat', 'Hat closed'], [22, 'hat', 'Hat closed (22)'], [44, 'hatpedal', 'Hat pedal'],
  [23, 'hathalf', 'Hat 1/2 open (23)'], [24, 'hathalf', 'Hat 1/2 open'], [46, 'hatopen', 'Hat open'], [26, 'hatopen', 'Hat open (26)'],
  [50, 'tomhi', 'High tom'], [48, 'tomhi', 'High tom (48)'], [47, 'tomhi', 'High tom (47)'],
  [45, 'tomlo', 'Low tom'], [43, 'tomlo', 'Low tom (43)'], [41, 'tomlo', 'Low tom (41)'],
  [49, 'crash', 'Crash'], [57, 'crash', 'Crash (57)'],
  [51, 'ride', 'Ride'], [59, 'ride', 'Ride (59)'], [53, 'bell', 'Ride bell'],
];
const NOTE_NAMES = Object.fromEntries([...NOTE_MAP.map(([n, , name]) => [n, name]), ['other', 'Not in this kit']]);
export const PIECES = ['kick', 'snare', 'rim', 'stick', 'hat', 'hathalf', 'hatopen', 'hatpedal', 'tomhi', 'tomlo', 'ride', 'bell', 'crash'];
export const LEVEL_OF = {
  kick: 'kick', snare: 'snare', rim: 'snare', stick: 'snare', hat: 'hat', hathalf: 'hat', hatopen: 'hat', hatpedal: 'hat',
  tomhi: 'toms', tomlo: 'toms', ride: 'ride', bell: 'ride', crash: 'crash',
};

// the kernel's shape beyond the note map (stemkit.js has the words for each)
export const KIT_OPTIONS = {
  choke: { hat: [1, 30], hatpedal: [1, 30], hathalf: [1, 80], hatopen: [1, 80] },
  // each piece against its recorded level, dB. The drums and the crash stay within 3 dB of the recording; the hats, the
  // ride and the side stick, which a jazz drummer plays far under the snare, come up 3 to 5
  offset: { kick: 0, snare: 0, rim: -1.5, stick: 3, hat: 5, hathalf: 3, hatopen: 1, hatpedal: 1, tomhi: 0, tomlo: -3, ride: 3, bell: 5, crash: 1 },
  // the room pair 6 dB under the others at its fader's 0: soloed, the room is 8 LU under the kit on the drum phrase
  mix: { close: 0, over: 0, room: -6 },
  makeup: 1.2,   // the drum phrase at -17.0 LUFS, true peak -1.5 dBTP
  pre: 0.001,
};

const mic = (key, label, desc) => ({ key, label, min: -40, max: 12, def: 0, unit: 'dB', role: 'mix', group: 'mics', desc: `${desc} (-40 is off)` });

export default defineDevice({
  id: 'core.shopkit', name: 'Shop Kit', kind: 'instrument', cat: 'drums', by: 'overdub',
  blurb: 'A real jazz kit with its close, overhead and room mics on faders',
  nod: 'Virtuosity Drums (Versilian Studios and Karoryfer Samples, CC0): up to twenty strokes a drum, through eight microphones',
  notes: NOTE_NAMES,
  data: { kit: SHOPKIT_HASH },
  params: [
    mic('close', 'CLOSE', 'the microphones on the kick and the snare, and the pair in front of the toms; hats and cymbals have none'),
    mic('over', 'OVERHEADS', 'the pair above the kit: the cymbals, and the whole kit from above'),
    mic('room', 'ROOM', 'the pair out in the room, arriving about 8 ms later'),
    { key: 'crush', label: 'CRUSH', min: 0, max: 100, def: 0, unit: '%', role: 'drive', group: 'mics', desc: 'a compressor on the room microphones alone: they pump and swell behind the kit, at about the same level' },
    { key: 'damp', label: 'DAMP', min: 0, max: 100, def: 0, unit: '%', role: 'decay', group: 'kit', desc: 'a blanket in the kick: 0 is the recording, which rings for over a second; higher is shorter and tighter' },
    { key: 'dynamics', label: 'DYNAMICS', min: 0, max: 100, def: 80, unit: '%', role: 'shape', group: 'kit', desc: 'how far soft notes fall under hard ones: 100% is as recorded, lower evens the levels; a soft note still plays a soft stroke' },
    { key: 'tune', label: 'TUNE', min: -12, max: 12, def: 0, unit: 'st', role: 'pitch', group: 'kit', desc: 'every piece up or down, semitones (by resampling: lower is longer)' },
    { key: 'decay', label: 'DECAY', min: 5, max: 100, def: 100, unit: '%', role: 'decay', group: 'kit', desc: 'how long each stroke rings: 100% is the recording, lower gates it shorter' },
    { key: 'tone', label: 'TONE', min: -100, max: 100, def: 0, unit: '%', role: 'tone', group: 'kit', desc: 'a tilt around 900 Hz: below 0 darker, above 0 brighter (up to 6 dB each way at the ends); 0 is the recording' },
    { key: 'view', label: 'VIEW', opts: ['AUDIENCE', 'DRUMMER'], def: 1, role: 'width', group: 'kit', desc: 'where you hear it from: DRUMMER has the hi-hat on the left, AUDIENCE on the right' },
    { key: 'level', label: 'LEVEL', min: -24, max: 6, def: 0, unit: 'dB', role: 'level', group: 'kit', desc: 'the whole kit' },
    pieceLevel('kick', 'the kick'),
    pieceLevel('snare', 'the snare: centre, rimshot and side stick'),
    pieceLevel('hat', 'the hi-hat, every way it is played'),
    pieceLevel('toms', 'both toms'),
    pieceLevel('ride', 'the ride and its bell'),
    pieceLevel('crash', 'the crash'),
  ],
  presets: [
    { name: 'Balanced', params: {}, blurb: 'every microphone up, the room behind' },
    { name: 'Overheads', params: { close: -10, room: -8, dynamics: 100, level: 4 }, blurb: 'the pair above the kit leads, at the recorded dynamics: for jazz' },
    { name: 'Close and dry', params: { over: -5, room: -40, damp: 55, dynamics: 65 }, blurb: 'the room off, the kick damped: for a tight, dense mix' },
    { name: 'Big room', params: { close: -3, over: -2, room: 7 }, blurb: 'the room up front, the kit further away' },
    { name: 'Crushed room', params: { room: 5, crush: 65, damp: 35, dynamics: 65 }, blurb: 'the room microphones squeezed hard under a close kit' },
    { name: 'Dead seventies', params: { room: -40, damp: 75, decay: 55, tune: -2, tone: -25, dynamics: 60 }, blurb: 'low, short and dark, as if under tea towels' },
  ],
  look: { color: '#5a2c24', ink: '#f1e4cf', shape: 'wide', finish: 'wood', knob: 'cream', label: 'plate', led: '#ffb347' },
  tail: 6,
  kernel: stemKitKernel({ pieces: PIECES, levelOf: LEVEL_OF, note: Object.fromEntries(NOTE_MAP.map(([n, piece]) => [n, piece])), ...KIT_OPTIONS }),
});
