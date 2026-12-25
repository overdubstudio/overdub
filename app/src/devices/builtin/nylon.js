// @ts-check
// core.nylon: Rosette. A nylon-string classical guitar, sampled: Meta Open Sound's Meta Nylon Guitar (CC0), played by
// the sampled-instrument kernel (sampler.js). DI Box (core.guitar) has the synthesized one (NYLON); Flat Top
// (core.acoustic) is the sampled steel-string. docs/DEVICES.md "Melodic kits" is how; tools/fetch-kits.js builds the kit
// (tools/kits/meta-nylon.js pins the upstream zip and every file); docs/SOUNDS.md is its licence record.
//
// What it plays. 126 mono samples at 48 kHz: every semitone from the open low E (E2) to A#5, three dynamics, the soft
// one played with the fingers and the other two with a pick. A key alternates between its own sample and a neighbour's,
// so a repeated note never plays the same one twice running. The dynamics switch rather than crossfade: they are
// separate notes, and two at once sound like two guitars. The level follows a velocity curve scaled by DYNAMICS; a low
// note rings up to 5 s. Params: DYNAMICS, RELEASE (the hand damping the string: seconds to -60 dB), TUNE (cents), TONE
// (a tilt around 900 Hz) and LEVEL. A missing kit plays nothing, and the studio says so.
import { defineDevice } from '../registry.js';
import { samplerKernel, samplerParams } from './sampler.js';

// The kit this device plays: the SHA-256 of app/kits/<hex>.odk, built by tools/fetch-kits.js. A different kit is a new
// hash (and a new golden scene); songs carry only this.
export const NYLON_HASH = 'sha256-2b3cdb6f82ef8c4f9185ab62bb4dcf66c960f87d3b3566d1baef655b61b065a0';

export default defineDevice({
  id: 'core.nylon',
  name: 'Rosette',
  kind: 'instrument',
  cat: 'pluck',
  by: 'overdub',
  blurb: 'A real nylon-string classical guitar, sampled, fingers when you play softly',
  nod: 'Meta Nylon Guitar (Meta Open Sound, CC0): every note across six strings, fingers and two weights of pick',
  data: { kit: NYLON_HASH },
  params: samplerParams({ release: 0.25 }),
  presets: [
    { name: 'Classical', params: {}, blurb: 'the guitar as recorded' },
    { name: 'Let ring', params: { release: 2.5 }, blurb: 'strings ring on after each note, for arpeggios and open chords' },
    { name: 'Bossa', params: { dynamics: 60, release: 0.12 }, blurb: 'even and short, for chords that stop with the hand' },
    { name: 'Soft and close', params: { dynamics: 80, tone: -35, release: 0.8 }, blurb: 'darker, less attack' },
    { name: 'Bright', params: { tone: 40 }, blurb: 'more string, to cut through' },
  ],
  look: { color: '#d9a066', ink: '#2b1408', shape: 'wide', finish: 'gloss', knob: 'cream', label: 'script', led: '#ffb35a' },
  tail: 4,
  kernel: samplerKernel({ makeup: 3.4, poly: 16, xfade: 0 }),
});
