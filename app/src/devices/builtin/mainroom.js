// @ts-check
// core.mainroom: Main Room. A Yamaha Recording Custom kit in a studio live room (Naked Drums, Wilkinson Audio,
// CC BY 4.0), close, overhead and room microphones apart, through a finished drum mix.
// tools/kits/naked-drums.js names every upstream file, tools/kits/studio.js builds the kit, mixkit.js is the kernel and the
// mix, mixkit-params.js the knobs. docs/DEVICES.md "The mixed kits" is what it does.
import { defineDevice } from '../registry.js';
import { mixKitKernel } from './mixkit.js';
import { mixParams, MIX_EQ, mixPresets } from './mixkit-params.js';

// The kit this device plays: the SHA-256 of app/kits/<hex>.odk, built by tools/fetch-kits.js. A different kit is a new
// hash (and a new golden scene); songs carry only this.
export const MAINROOM_HASH = 'sha256-57bd9a1a44a9f5ff6d22437e23c5fa0cd6b5a899d779e4c651827ead4444898c';
// The one a phone plays: fewer strokes and shorter tails (tools/kits/light.js, kernel/light.js)
export const MAINROOM_LIGHT_HASH = 'sha256-0dc1fd15e6aff09ad5ad496513268d6624c820aabac24c7e6cd8e99788e2e16a';

// The note map: [MIDI note, piece, name], General MIDI's, with Studio A's half-open hats
export const NOTE_MAP = [
  [35, 'kick', 'Kick (35)'], [36, 'kick', 'Kick'],
  [38, 'snare', 'Snare'], [40, 'snare2', 'Snare 2, a deep 13 inch'], [37, 'stick', 'Side stick'],
  [42, 'hat', 'Hat closed'], [22, 'tight', 'Hat tight'], [44, 'pedal', 'Hat pedal'],
  [23, 'half', 'Hat 1/2 open (23)'], [24, 'half', 'Hat 1/2 open'], [46, 'open', 'Hat open'], [26, 'open', 'Hat open (26)'],
  [50, 'tom1', 'High tom'], [48, 'tom2', 'High-mid tom'], [47, 'tom2', 'Mid tom (47)'], [45, 'tom3', 'Low tom'], [43, 'tom3', 'Low tom (43)'], [41, 'tom4', 'Floor tom'],
  [49, 'crash1', 'Crash'], [57, 'crash2', 'Crash 2'], [52, 'china', 'China'], [55, 'splash', 'Splash'],
  [51, 'ride', 'Ride'], [59, 'ride', 'Ride (59)'], [53, 'bell', 'Ride bell'],
];
/** @type {Record<string, any>} */
export const PIECES = {
  kick: { bus: 'kick', pan: 0, exp: 1, gate: [0.11, 0.42] },
  snare: { bus: 'snare', pan: 0, exp: 1.55, gate: [0.13, 0.6] },
  snare2: { bus: 'snare', pan: 0, exp: 1.55, gate: [0.13, 0.6] },
  stick: { bus: 'snare', pan: 0, exp: 1.2, gate: [0.13, 0.6], db: -7 },
  tom1: { bus: 'toms', pan: -0.4, exp: 1.1, gate: [0.35, 1.4] },
  tom2: { bus: 'toms', pan: -0.1, exp: 1.1, gate: [0.35, 1.4] },
  tom3: { bus: 'toms', pan: 0.25, exp: 1.1, gate: [0.35, 1.4] },
  tom4: { bus: 'toms', pan: 0.55, exp: 1.1, gate: [0.35, 1.4] },
  hat: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30] },
  tight: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30], db: -3 },
  pedal: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30] },
  half: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 70] },
  open: { bus: 'hat', pan: -0.45, exp: 0.9, level: 'hats', choke: [1, 70] },
  ride: { bus: 'ride', pan: 0.4, exp: 1, level: 'rides' },
  bell: { bus: 'ride', pan: 0.4, exp: 1, level: 'rides', db: -1 },
  crash1: { bus: null, pan: 0, exp: 0.8, level: 'crashes' },
  crash2: { bus: null, pan: 0, exp: 0.8, level: 'crashes' },
  china: { bus: null, pan: 0, exp: 0.8, level: 'crashes' },
  splash: { bus: null, pan: 0, exp: 0.8, level: 'crashes' },
};

export default defineDevice({
  id: 'core.mainroom', name: 'Main Room', kind: 'instrument', cat: 'drums', by: 'overdub',
  blurb: 'A big studio kit, multi-miked and already mixed, with every microphone on a fader',
  nod: 'Naked Drums by Wilkinson Audio (CC BY 4.0): up to thirty-six strokes a drum, in a studio live room',
  credit: 'Drums: Naked Drums by Wilkinson Audio, CC BY 4.0', // its licence asks this of the songs too (docs/SOUNDS.md)
  heavy: true, // 48 to 49 MB: a list never fetches it for being looked at (ui/kitload.js)
  notes: Object.fromEntries([...NOTE_MAP.map(([n, , name]) => [n, name]), ['other', 'Not in this kit']]),
  data: { kit: MAINROOM_HASH },
  light: { kit: MAINROOM_LIGHT_HASH },
  params: mixParams({ kick: 'the microphone in the kick', beater: 'the kick\'s second microphone', room: 'the live room: a far pair and a closer microphone, arriving about 8 ms later' }),
  presets: mixPresets({ 'Dry and tight': 2.5, 'Big rock room': -2.1, 'Warm and vintage': -1.5, Gated: -1.5, Crunch: -3.2, 'Small club': 2.9, 'Bare microphones': 4.1 }),
  look: { color: '#1d2b33', ink: '#e9e2d0', shape: 'wide', finish: 'hammertone', knob: 'cream', label: 'plate', led: '#ff5a3c' },
  tail: 6,
  kernel: mixKitKernel({
    note: Object.fromEntries(NOTE_MAP.map(([n, piece]) => [n, piece])),
    pieces: PIECES,
    hats: [[0.05, 'tight', 0.12, -20.6], [0.15, 'hat', 0.18, -21.3], [0.5, 'half', 0.87, -24.8], [1, 'open', 1.75, -24.9]],
    second: { kick: 0.7, snare: 0.267 },
    cal: {kick: 0.3, snare: 6, toms: 1.3, hat: -9, ride: -22, over: 5, room: 5.7},
    eq: {
      ...MIX_EQ,
      kick: [['hp', 32], ['pk', 62, 4, 1.1], ['pk', 330, -7, 0.9], ['pk', 3800, 5, 0.8], ['hs', 8000, 2]],
      // (this snare rings at 264 Hz: held down where it is loudest)
      snare: [['hp', 85], ['pk', 264, -6, 7], ['pk', 200, 3, 1.1], ['pk', 520, -3, 1.2], ['pk', 4800, 3, 0.8], ['hs', 9000, 3]],
      over: [['pk', 264, -4, 7], ['hp', 150], ['pk', 420, -2.5, 0.8], ['hs', 7000, 2.5]],
    },
    clip: { kick: 0.42, snare: 0.55, master: 0.78 },
    lev: { kick: -2.5, snare: -0.5, toms: -1.5, hat: -3, ride: 0, over: -0.5, room: -0.5, smash: -11 },
    makeup: 1,   // (0.6 dB under Red Light: this kit is the punchier, and its peaks want the room)
  }),
});
