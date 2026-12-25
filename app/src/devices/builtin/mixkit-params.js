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

export const MIX_PRESETS = [
  { name: 'Record', params: {}, blurb: 'the finished mix: big, close and clear' },
  { name: 'Tight', params: { room: -5, over: -1, damp: 62, smash: -2 }, blurb: 'the room pulled back, the drums short: for funk, soul and busy songs' },
  { name: 'Big room', params: { room: 5, damp: 35, smash: 2 }, blurb: 'the room up front, swelling between the hits: for loud choruses' },
  { name: 'Dead and dry', params: { room: -40, over: -4, damp: 78, smash: -4, wires: -4 }, blurb: 'no room, tea towels on the drums: the seventies' },
  { name: 'Natural', params: { finish: 45, crush: 30, damp: 20, smash: -8 }, blurb: 'half the mix: open drums with their dynamics left alone' },
  { name: 'Overheads', params: { finish: 40, kick: -9, snare: -11, toms: -8, over: 3, crush: 0, smash: -40, damp: 0 }, blurb: 'mostly the pair above the kit: for jazz and brushes-soft songs' },
  { name: 'Smashed', params: { smash: 8, crush: 100, room: 4, dynamics: 70, damp: 40 }, blurb: 'the parallel compressor up as far as it is fun' },
  { name: 'Bare microphones', params: { finish: 0, damp: 0, crush: 0 }, blurb: 'the recordings, balanced and nothing else: to mix yourself' },
];

export const MIX_EQ = {
  toms: [['hp', 55], ['pk', 105, 3, 0.9], ['pk', 420, -6, 0.9], ['pk', 4200, 4, 0.8]],
  hat: [['hp', 420], ['hs', 9000, 1.5]],
  ride: [['hp', 420]],
  room: [['hp', 70], ['pk', 380, -3, 0.8], ['lp', 11000]],
};
