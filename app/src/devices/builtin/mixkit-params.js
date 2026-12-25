// @ts-check
// The knobs of the mixed kits (Main Room, mainroom.js; Red Light, redlight.js; the kernel is mixkit.js). One set, so a
// song can swap one kit for the other and keep its mix.
import { pieceLevel } from './drumsampler.js';

const fader = (key, label, desc, group = 'mics') => ({ key, label, min: -40, max: 12, def: 0, unit: 'dB', role: 'mix', group, desc: `${desc} (-40 is off)` });

/** @param {{ kick: string, beater: string, room: string }} words what this kit's microphones are */
export const mixParams = ({ kick, beater, room }) => [
  { key: 'finish', label: 'FINISH', min: 0, max: 100, def: 100, unit: '%', role: 'mix', group: 'mix', desc: 'how much of the drum mix is on: EQ and compression on every track, the parallel compressor, the bus. 0 is the bare microphones at the same balance' },
  fader('smash', 'SMASH', 'the parallel compressor under the close drums: density and sustain', 'mix'),
  { key: 'crush', label: 'CRUSH', min: 0, max: 100, def: 100, unit: '%', role: 'drive', group: 'mix', desc: 'the compressor on the room microphones: high, the room swells between the hits; 0, it is the room as recorded' },
  { key: 'gate', label: 'GATE', min: 0, max: 100, def: 0, unit: '%', role: 'decay', group: 'mix', desc: 'shuts the room microphones after each kick, snare or tom: 0 never, higher sooner (100 is a tenth of a second)' },
  { key: 'tone', label: 'TONE', min: -100, max: 100, def: 0, unit: '%', role: 'tone', group: 'mix', desc: 'the whole kit tilted, darker and fuller below 0, brighter and leaner above' },
  { key: 'drive', label: 'DRIVE', min: 0, max: 100, def: 0, unit: '%', role: 'drive', group: 'mix', desc: 'the whole kit pushed into a warm saturation, before the bus compressor' },
  { key: 'damp', label: 'DAMP', min: 0, max: 100, def: 50, unit: '%', role: 'decay', group: 'kit', desc: 'how soon the close microphones let go of a drum: 0 is its whole ring, higher is tighter' },
  { key: 'dynamics', label: 'DYNAMICS', min: 0, max: 100, def: 100, unit: '%', role: 'shape', group: 'kit', desc: 'how far soft notes fall under hard ones: 100% is a drummer; lower evens the levels, and a soft note still plays a soft stroke' },
  fader('kick', 'KICK', kick),
  fader('beater', 'BEATER', `${beater}, against KICK's`),
  fader('snare', 'SNARE', 'the microphone over the snare'),
  fader('wires', 'WIRES', 'the microphone under the snare: its rattle, against SNARE\'s'),
  fader('toms', 'TOMS', 'each tom\'s own microphone'),
  fader('hat', 'HAT', 'the hi-hat\'s own microphone'),
  fader('ride', 'RIDE', 'the ride\'s own microphone'),
  fader('over', 'OVERHEADS', 'the pair above the kit: the cymbals, and the whole kit from above'),
  fader('room', 'ROOM', room),
  { key: 'tune', label: 'TUNE', min: -12, max: 12, def: 0, unit: 'st', role: 'pitch', group: 'kit', desc: 'every piece up or down, semitones (by resampling: lower is longer)' },
  { key: 'decay', label: 'DECAY', min: 5, max: 100, def: 100, unit: '%', role: 'decay', group: 'kit', desc: 'how long everything rings, cymbals and room too: 100% is the recording' },
  { key: 'view', label: 'VIEW', opts: ['AUDIENCE', 'DRUMMER'], def: 1, role: 'width', group: 'kit', desc: 'where you hear it from: DRUMMER has the hi-hat on the left, AUDIENCE on the right' },
  { key: 'level', label: 'LEVEL', min: -24, max: 6, def: 0, unit: 'dB', role: 'level', group: 'kit', desc: 'the whole kit, into its limiter' },
  // (the pieces, in every microphone at once)
  pieceLevel('hats', 'the hi-hat, every way it is played, in every microphone'),
  pieceLevel('rides', 'the ride and its bell, in every microphone'),
  pieceLevel('crashes', 'the crashes, the china and the splash, in every microphone'),
];

// The finished mixes, ours, made on these knobs. Both kits have the same ones, so swapping kits keeps the mix; a kit gives
// each its own LEVEL, which brings it to within 0.3 LU of Record (measured on a rock and a funk groove): a mix is picked
// for its sound, and a louder one always seems better.
const MIXES = [
  { name: 'Record', params: {}, blurb: 'the finished mix: big, close and clear' },
  { name: 'Dry and tight', params: { room: -40, over: -5, damp: 82, decay: 58, smash: -6, wires: -3, tone: 15 }, blurb: 'no room, the drums short and close: for funk, soul and busy songs' },
  { name: 'Big rock room', params: { room: 9, damp: 25, smash: 3, over: 1, kick: -1, snare: -1, tone: 8, tune: -1 }, blurb: 'the room swelling between the hits: for loud choruses' },
  { name: 'Warm and vintage', params: { tone: -62, drive: 45, room: -7, over: 1, beater: -9, wires: -4, damp: 72, smash: -3, hats_level: -2, tune: -2 }, blurb: 'tuned down, damped, rounded by saturation: for soul and slow songs' },
  { name: 'Gated', params: { gate: 74, room: 11, tone: 48, over: -4, damp: 45, smash: 1, tune: -1 }, blurb: 'a huge room that slams shut after each drum: for synths and big fills' },
  { name: 'Crunch', params: { drive: 92, tone: -30, smash: 7, room: 4, dynamics: 62, damp: 62, decay: 48, over: -2 }, blurb: 'pushed until it breaks up, short and thick: for loops and beats' },
  { name: 'Small club', params: { finish: 32, kick: -6, snare: -8, toms: -5, over: 4, room: 5, crush: 0, smash: -40, damp: 0, tone: -12, tune: 2 }, blurb: 'mostly the microphones above the kit, dynamics left alone: for jazz and quiet songs' },
  { name: 'Bare microphones', params: { finish: 0, damp: 0, crush: 0 }, blurb: 'the recordings, balanced and nothing else: to mix yourself' },
];
/** @param {Record<string, number>} level each mix's LEVEL on this kit, dB */
export const mixPresets = (level) => MIXES.map((m) => ({ ...m, params: { ...m.params, ...(level[m.name] ? { level: level[m.name] } : {}) } }));

export const MIX_EQ = {
  toms: [['hp', 55], ['pk', 105, 3, 0.9], ['pk', 420, -6, 0.9], ['pk', 4200, 4, 0.8]],
  hat: [['hp', 420], ['hs', 9000, 1.5]],
  ride: [['hp', 420]],
  room: [['hp', 70], ['pk', 380, -3, 0.8], ['lp', 11000]],
};
