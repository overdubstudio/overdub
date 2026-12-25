// @ts-check
// core.redlight: Red Light. A handmade DRSDrums kit, every stroke recorded through thirteen microphones at once
// (DRSKit, the DrumGizmo team, CC BY 4.0), through a finished drum mix.
// tools/kits/drskit.js names every upstream file, tools/kits/studio.js builds the kit, mixkit.js is the kernel and the
// mix, mixkit-params.js the knobs. docs/DEVICES.md "The mixed kits" is what it does.
import { defineDevice } from '../registry.js';
import { mixKitKernel } from './mixkit.js';
import { mixParams, MIX_EQ, mixPresets } from './mixkit-params.js';

// The kit this device plays: the SHA-256 of app/kits/<hex>.odk, built by tools/fetch-kits.js. A different kit is a new
// hash (and a new golden scene); songs carry only this.
export const REDLIGHT_HASH = 'sha256-bb22cacc368b4d743e0485b5f897dfdd45bc7179f5dad21f2b069ed952d7b3e0';
// The one a phone plays: fewer strokes and shorter tails (tools/kits/light.js, kernel/light.js)
export const REDLIGHT_LIGHT_HASH = 'sha256-04b5b72ea0fb905757332e7cc8c811745909196761bbe65823d4d133a91c7507';

// The note map: [MIDI note, piece, name], General MIDI's, with Studio A's half-open hats
export const NOTE_MAP = [
  [35, 'kick', 'Kick (35)'], [36, 'kick', 'Kick'],
  [38, 'snare', 'Snare'], [40, 'snare', 'Snare (40)'], [37, 'stick', 'Side stick'],
  [42, 'hat', 'Hat closed'], [22, 'tight', 'Hat tight'], [44, 'pedal', 'Hat pedal'],
  [23, 'half', 'Hat 1/2 open (23)'], [24, 'half', 'Hat 1/2 open'], [46, 'open', 'Hat open'], [26, 'open', 'Hat open (26)'],
  [50, 'tom1', 'High tom'], [48, 'tom1', 'High tom (48)'], [47, 'tom2', 'Low tom (47)'], [45, 'tom2', 'Low tom'], [43, 'tom3', 'Floor tom (43)'], [41, 'tom3', 'Floor tom'],
  [49, 'crash1', 'Crash'], [57, 'crash2', 'Crash 2'],
  [51, 'ride', 'Ride'], [59, 'edge', 'Ride edge'], [53, 'bell', 'Ride bell'],
];
/** @type {Record<string, any>} */
export const PIECES = {
  kick: { bus: 'kick', pan: 0, exp: 1, gate: [0.11, 0.42] },
  snare: { bus: 'snare', pan: 0, exp: 1.55, gate: [0.13, 0.6] },
  edge: { bus: 'ride', pan: 0.4, exp: 0.9, level: 'rides' },
  stick: { bus: 'snare', pan: 0, exp: 1.2, gate: [0.13, 0.6] },
  tom1: { bus: 'toms', pan: -0.25, exp: 1.1, gate: [0.35, 1.4] },
  tom2: { bus: 'toms', pan: 0.35, exp: 1.1, gate: [0.35, 1.4] },
  tom3: { bus: 'toms', pan: 0.6, exp: 1.1, gate: [0.35, 1.4] },
  hat: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30] },
  tight: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30] },
  pedal: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 30], db: 7 },
  half: { bus: 'hat', pan: -0.45, exp: 1, level: 'hats', choke: [1, 70] },
  open: { bus: 'hat', pan: -0.45, exp: 0.9, level: 'hats', choke: [1, 70] },
  ride: { bus: 'ride', pan: 0.4, exp: 1, level: 'rides', db: 3 },
  bell: { bus: 'ride', pan: 0.4, exp: 1, level: 'rides', db: 1 },
  crash1: { bus: null, pan: 0, exp: 0.8, level: 'crashes', db: 2 },
  crash2: { bus: null, pan: 0, exp: 0.8, level: 'crashes', db: 4 },
};

export default defineDevice({
  id: 'core.redlight', name: 'Red Light', kind: 'instrument', cat: 'drums', by: 'overdub',
  blurb: 'A handmade kit with a woody, open sound, multi-miked and already mixed',
  nod: 'DRSKit by the DrumGizmo team and DRSDrums (CC BY 4.0): up to forty strokes a drum, thirteen microphones on each',
  credit: 'Drums: DRSKit by the DrumGizmo team, CC BY 4.0', // its licence asks this of the songs too (docs/SOUNDS.md)
  heavy: true, // 48 to 49 MB: a list never fetches it for being looked at (ui/kitload.js)
  notes: Object.fromEntries([...NOTE_MAP.map(([n, , name]) => [n, name]), ['other', 'Not in this kit']]),
  data: { kit: REDLIGHT_HASH },
  light: { kit: REDLIGHT_LIGHT_HASH },
  params: mixParams({ kick: 'the microphone behind the kick', beater: 'the microphone in front of the kick', room: 'the pair further back in the room, arriving about 8 ms later' }),
  presets: mixPresets({ 'Dry and tight': 2.2, 'Big rock room': -1.5, 'Warm and vintage': -2.3, Gated: -0.2, Crunch: -3.3, 'Small club': 1.3, 'Bare microphones': 0.5 }),
  look: { color: '#6b2a1e', ink: '#f4e6cf', shape: 'wide', finish: 'wood', knob: 'cream', label: 'plate', led: '#ff3b30' },
  tail: 6,
  kernel: mixKitKernel({
    note: Object.fromEntries(NOTE_MAP.map(([n, piece]) => [n, piece])),
    pieces: PIECES,
    hats: [[0.05, 'tight', 0.16, -27.7], [0.15, 'hat', 0.27, -22.8], [0.5, 'half', 0.92, -21.5], [1, 'open', 2.05, -22.8]],
    second: { kick: 0.55, snare: 0.55 },
    cal: {kick: 0.7, snare: 2, toms: -3.6, hat: -7.9, ride: -7, over: 0.25, room: 8.3},
    eq: {
      ...MIX_EQ,
      kick: [['hp', 32], ['pk', 62, 4, 1.1], ['pk', 330, -7, 0.9], ['pk', 125, -3, 1], ['pk', 3800, 5, 0.8], ['hs', 8000, 2]],
      snare: [['hp', 85], ['pk', 200, -2.5, 1.1], ['pk', 520, -3, 1.2], ['pk', 4800, 3, 0.8], ['hs', 9000, 3]],
      over: [['hp', 150], ['pk', 420, -2.5, 0.8], ['hs', 7000, 5]],
    },
    clip: { kick: 0.42, snare: 0.5, master: 0.6 },
    lev: { kick: -2.5, snare: -2.5, toms: -1.5, hat: -3, ride: 0, over: -0.5, room: -2.5, smash: -11 },
    makeup: 2.1,   // the drum phrase at -17 LUFS
  }),
});
