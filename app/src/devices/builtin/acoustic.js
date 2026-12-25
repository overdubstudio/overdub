// @ts-check
// core.acoustic: Flat Top. A steel-string acoustic guitar, sampled: Meta Open Sound's Meta Steel Guitar (CC0), played by
// the sampled-instrument kernel (sampler.js). DI Box (core.guitar) has the synthesized one (STEEL) and Hollow Body
// (core.eguitar) is the sampled electric. docs/DEVICES.md "Melodic kits" is how; tools/fetch-kits.js builds the kit
// (tools/kits/meta-steel.js pins the upstream zip and every file); docs/SOUNDS.md is its licence record.
//
// What it plays. 69 mono samples at 48 kHz: every second semitone from the open low E (E2) to C6, three dynamics. A
// key alternates between its two nearest samples, so a repeated note never plays the same pick twice running. The
// dynamics switch rather than crossfade: they are separate picks, and two at once sound like two guitars. The level
// follows a velocity curve scaled by DYNAMICS; a low note rings up to 5 s. Params: DYNAMICS, RELEASE (the hand damping
// the string: seconds to -60 dB), TUNE (cents), TONE (a tilt around 900 Hz) and LEVEL. A missing kit plays nothing, and
// the studio says so.
import { defineDevice } from '../registry.js';
import { samplerKernel, samplerParams } from './sampler.js';

// The kit this device plays: the SHA-256 of app/kits/<hex>.odk, built by tools/fetch-kits.js. A different kit is a new
// hash (and a new golden scene); songs carry only this.
export const ACOUSTIC_HASH = 'sha256-52ba966f3e588348bcd9bd743576b12160648c87e31058aadfb08f290aafde6d';

export default defineDevice({
  id: 'core.acoustic',
  name: 'Flat Top',
  kind: 'instrument',
  cat: 'pluck',
  by: 'overdub',
  blurb: 'A real steel-string acoustic guitar, sampled, picked',
  nod: 'Meta Steel Guitar (Meta Open Sound, CC0): 23 notes across six strings, three dynamics',
  data: { kit: ACOUSTIC_HASH },
  params: samplerParams({ release: 0.25 }),
  presets: [
    { name: 'Picked', params: {}, blurb: 'the guitar as recorded' },
    { name: 'Let ring', params: { release: 2.5 }, blurb: 'strings ring on after each note, for fingerpicking and open chords' },
    { name: 'Strummed', params: { dynamics: 60, release: 0.6, tone: 15 }, blurb: 'evener and a little brighter, to sit under a voice' },
    { name: 'Soft and close', params: { dynamics: 80, tone: -35, release: 0.8 }, blurb: 'darker, less pick' },
    { name: 'Damped', params: { release: 0.08, tone: -20 }, blurb: 'the hand stops each string at once' },
  ],
  look: { color: '#c98a45', ink: '#2a1a0e', shape: 'wide', finish: 'gloss', knob: 'black', label: 'script', led: '#ffcf5a' },
  tail: 4,
  kernel: samplerKernel({ makeup: 2.0, poly: 16, xfade: 0 }),
});
