// @ts-check
// The guitar room's other electric rooms [core]: the basement (punk, 172) and the blues bar (a shuffle, 96), rebuilt the
// way the metal club was (./setup.js; AJ, 2026-10-26: "hold the basement, blues bar and kitchen" until the guitarist's
// room was right; 2026-12-24: "I like more rooms"). Pure.
//
// Each is the club's frame with its own amp, kit, cards and finish, picked at the door in one step by you
// (core/liveroom/plans.js planPlace with this setup): the tempo and the meter, Guitar L and Guitar R (audio, both on the
// room's stack, then its Slide Rule EQ for the tuning), the Drums (Studio A on the preset the room's groove style names,
// the house's; no Drum Riser), the master's first finish (core/liveroom/places.js), and the room: place, tuning, the tracks by role, the
// riser's beat (the guide) and its cards. No bass, no parts and no rig id (the Half Stack's settings are the old
// stage's), as in the club. The double is hard left and right in the basement, like the club's; in the blues bar the two
// sit at 40, two players in one small room.
//
// The third, 'latekitchen', is the kitchen after hours (2026-12-24): a small clean amp turned low, a compressor in
// front of it and a slow harmonic tremolo behind, tea towels on the drums (Studio A's Dead 70s) and the neo-soul
// grooves at 78. Not the kitchen table ('kitchen', an acoustic and a voice on their own screen, still held).
//
//   ROOMS = { basement, bluesbar, latekitchen }     each { place, stack: { id, name, chain }, rig, gain: { guitar, drums }, pan, kit,
//                                      pins, label, what (the talkback's words for the amp and the kit) }
//                                      base: a room that was never one of places.js's: its tempo, range and finishes
//   GUITAR_PLACES                      the places the guitar room is the screen of: the club, these three, the front room
//   isGuitarPlace(room) -> bool        a song's room is one of them. A basement or blues bar song from before this
//                                      (its takes on the old stage's tracks, no stack) keeps the old stage
//   houseStackOf(place) -> { id, name, chain }   the stack a guitar place comes with (the club's for the club; the front
//                                      room's board for the front room)
//   houseStackById(id) -> { ...stack, place, rig } | null
//   houseRack(place) -> [stack ids]    the shop's house shelf: the room's own first, then the other rooms', then the
//                                      Half Stack's three metal settings
//   roomSetup(place, { tuning, stack }) -> a setup (places.js setupOf's shape) for planPlace
//   planRoom(p, { place, tuning, stack }) -> { ops, label, reason }

import { planPlace } from '../plans.js';
import { setupOf, gtrEq } from '../places.js';
import { finishChain } from '../kitchen-plans.js';
import { roomOf } from '../model.js';
import { GUIDE_ID } from './beats.js';
import { CLUB_STACK } from './setup.js';
import { FRONT_ROOM } from './acoustic.js';
import { presetParams } from '../../../devices/registry.js';
import DRUMROOM from '../../../devices/builtin/drumroom.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const deep = (x) => { if (x && typeof x === 'object') { Object.values(x).forEach(deep); Object.freeze(x); } return x; };

// The faders, dB: measured, not guessed, each new sound against the one its room was balanced on (places.js setupOf, the
// old stage's Half Stack and kit), so the finishes' measured windows still hold. BS.1770, rendered offline.
//   guitar   the room's reference DI (tools/liveroom/band-scene.js: power-chord eighths at 172, a boogie at 96) at a
//            -12 dBFS peak. Basement: the old Hard rock at +6 reads -15.2 LUFS, this stack -19.4 at 0. Blues bar: the
//            old Crunch at +6 reads -15.0, this one -21.2 at 0 (it breathes more: a crest of 11 dB against 7)
//   drums    the room's verse groove, the drums alone, the master out. Basement: the old kit -20.3, Birch modern -18.1
//            at 0 and its cards within 1.1 LU of each other (through the old Drum Riser on Smash they spread to 4.5, so
//            it's left out). Blues bar: the old kit -20.4, Maple 70s -21.2 at 0; Ride is the quiet card, 5 LU under
//            the guide
// The kitchen after hours was never on the old stage, so its two are aimed where the front room's sit (it has the same
// finishes): the guitar at the take level, -17 LUFS (soul chords and slid sixths at 78 read -20.8 at 0), the drums'
// first card 5.4 under it (Behind, on Dead 70s, -21.4 at 0).
// tools/liveroom/checks-rooms.js measures both again.
export const ROOMS = deep({
  basement: {
    place: 'basement',
    label: 'Into the basement',
    what: { amp: 'one loud British head', kit: 'a dry birch kit' },
    rig: 'room',
    // Shell Shock turned up, a treble booster biting into it, the gate for the stops
    stack: {
      id: 'house.basement.room', name: 'The basement’s amp',
      chain: [
        { device: 'pedal.gate', params: { th: -62 }, on: true },
        { device: 'pedal.mantisboost', params: { boost: 5, range: 0 }, on: true },
        { device: 'amp.plexi', params: { gain: 7.5, bass: 4.5, mid: 6, treble: 6.5, presence: 5.5, level: 6 }, on: true },
        { device: 'pedal.delay', params: { time: 2, fb: 3, mix: 3 }, on: false },
        { device: 'pedal.springsquid', params: {}, on: false },
      ],
    },
    gain: { guitar: 4.2, drums: -2.2 },
    pan: 1,
    kit: 'Birch modern',
    pins: [
      { id: 'p1', groove: GUIDE_ID, name: 'Guide' },
      { id: 'p2', groove: 'punk/straight-punk', name: 'Straight' },
      { id: 'p3', groove: 'punk/skank-beat', name: 'Skank' },
      { id: 'p4', groove: 'punk/open-eighths', name: 'Open' },
      { id: 'p5', groove: 'punk/half-time', name: 'Half-time' },
    ],
  },
  bluesbar: {
    place: 'bluesbar',
    label: 'Into the blues bar',
    what: { amp: 'a small tweed amp', kit: 'a maple kit' },
    rig: 'bar',
    // Driftwood on the edge of breaking up into a 2x10, a little spring behind it; Blue Tang waits for the solo
    stack: {
      id: 'house.bluesbar.bar', name: 'The bar’s amp',
      chain: [
        { device: 'pedal.bluetang', params: { gain: 4, tone: 5, level: 6 }, on: false },
        { device: 'amp.bassman', params: { gain: 5, bass: 5, mid: 6, treble: 6, presence: 5, level: 7.5, cab: 4 }, on: true },
        { device: 'pedal.springsquid', params: {}, on: true },
        { device: 'pedal.delay', params: { time: 2, fb: 2, mix: 3 }, on: false },
      ],
    },
    gain: { guitar: 6.2, drums: 0.8 },
    pan: 0.4,
    kit: 'Maple 70s',
    pins: [
      { id: 'p1', groove: GUIDE_ID, name: 'Guide' },
      { id: 'p2', groove: 'shuffle/shuffle', name: 'Shuffle' },
      { id: 'p3', groove: 'shuffle/double-shuffle', name: 'Double' },
      { id: 'p4', groove: 'shuffle/ride-and-stick', name: 'Ride' },
      { id: 'p5', groove: 'shuffle/slow-twelve-eight', name: 'Slow 12/8' },
    ],
  },
  latekitchen: {
    place: 'latekitchen',
    label: 'Into the kitchen',
    what: { amp: 'a small clean amp turned low', kit: 'a kit with tea towels on the heads' },
    rig: 'counter',
    // (a room of its own, not one of the old stage's: its frame here, its finish the kitchen table's)
    base: { tempo: 78, range: [60, 110], finish: 'warm', finishes: ['warm', 'bare', 'close'] },
    // Sea Glass low into an open 1x12, a compressor holding the chords up, a slow harmonic tremolo, a little spring
    stack: {
      id: 'house.latekitchen.counter', name: 'The amp on the counter',
      chain: [
        { device: 'pedal.squish', params: { sustain: 4, attack: 5, tone: 5, level: 5 }, on: true },
        { device: 'amp.clean', params: { gain: 4, bass: 5, mid: 6, treble: 4.5, presence: 4, level: 8.5, cab: 2 }, on: true },
        { device: 'pedal.browncrab', params: { speed: 5, depth: 3, split: 5 }, on: true },
        { device: 'pedal.springsquid', params: { dwell: 4, tone: 4, mix: 3 }, on: true },
      ],
    },
    gain: { guitar: 3.8, drums: -1 },
    pan: 0.6,
    kit: 'Dead 70s',
    pins: [
      { id: 'p1', groove: GUIDE_ID, name: 'Guide' },
      { id: 'p2', groove: 'neosoul/behind-the-beat', name: 'Behind' },
      { id: 'p3', groove: 'neosoul/leaning-kick', name: 'Leaning' },
      { id: 'p4', groove: 'neosoul/shaker-and-rim', name: 'Shaker' },
      { id: 'p5', groove: 'neosoul/half-time-drag', name: 'Half-time' },
    ],
  },
});

export const GUITAR_PLACES = Object.freeze(['metal', 'basement', 'bluesbar', 'acoustic', 'latekitchen']);
export function isGuitarPlace(room) {
  if (!room || !GUITAR_PLACES.includes(room.place)) return false;
  if (!Object.hasOwn(ROOMS, room.place)) return true;
  // (the old stage never keeps a stack; the guitar room's setup always does. The stack alone: Guitar L can be deleted)
  return !!room.stack;
}

export function houseStackOf(place) {
  return Object.hasOwn(ROOMS, place) ? ROOMS[place].stack : place === 'acoustic' ? FRONT_ROOM : CLUB_STACK;
}
export function houseStackById(id) {
  if (id === CLUB_STACK.id) return { ...CLUB_STACK, place: 'metal', rig: 'club' };
  const r = Object.values(ROOMS).find((x) => x.stack.id === id);
  return r ? { ...r.stack, place: r.place, rig: r.rig } : null;
}
export function houseRack(place) {
  const own = houseStackOf(place).id, amps = [CLUB_STACK.id, ...Object.values(ROOMS).map((r) => r.stack.id)];
  return [...(amps.includes(own) ? [own] : []), ...amps.filter((id) => id !== own), 'house.metal.modern', 'house.metal.djent', 'house.metal.thrash'];
}

export function roomSetup(place, { tuning = null, stack = null } = {}) {
  const D = ROOMS[place], B = D.base || null;
  const S = B ? { ...setupOf('metal', { tuning: tuning || 'standard' }), tempo: B.tempo, range: [...B.range], master: finishChain(B.finish), finish: B.finish, finishes: [...B.finishes] } : setupOf(place, { tuning });
  // (the electric places' frame for the two guitars' names and colours; the blues bar's old setup has a Guitar and a Lead)
  const G = setupOf('metal', { tuning: S.tuning }).tracks;
  const chain = clone((stack && Array.isArray(stack.chain) ? stack.chain : null) || D.stack.chain);
  const eq = { device: 'core.eq8', params: gtrEq(S.tuning), on: true };
  const tracks = [];
  for (const role of ['guitarL', 'guitarR']) {
    const t = clone(G.find((x) => x.role === role));
    tracks.push({ ...t, inserts: [...clone(chain), clone(eq)], gain: D.gain.guitar, ...(role === 'guitarR' ? { pan: D.pan } : {}) });
  }
  const drums = clone(S.tracks.find((x) => x.role === 'drums'));
  tracks.push({ ...drums, instrument: { device: 'core.drumroom', params: { ...(presetParams(DRUMROOM, D.kit) || {}) } }, inserts: [], gain: D.gain.drums });
  const names = Object.fromEntries(tracks.map((t) => [t.role, t.name]));
  return { ...S, tracks, names, rig: null, form: [] };
}

export function planRoom(p, { place, tuning = null, stack = null } = /** @type {any} */ ({})) {
  const D = ROOMS[place], setup = roomSetup(place, { tuning, stack });
  const plan = planPlace(p, { place, tuning: setup.tuning, setup });
  // (its amp is its stack: planPlace names the old stage's first rig, and these rooms have none)
  const ops = plan.ops.map((o) => {
    if (o.type !== 'room.set' || o.patch?.place !== place || !('rig' in o.patch)) return o;
    const { rig: _rig, ...patch } = o.patch;
    return { ...o, patch };
  });
  const room = roomOf(p), extra = {};
  if (!room?.beat) extra.beat = GUIDE_ID;
  if (!Array.isArray(room?.pins) || !room.pins.length) extra.pins = clone(D.pins);
  if (!room?.stack) extra.stack = stack?.id ? { id: stack.id, ...(stack.name ? { name: stack.name } : {}) } : { id: D.stack.id, name: D.stack.name };
  if (Object.keys(extra).length) ops.push({ type: 'room.set', patch: extra });
  return { ops, label: D.label, reason: 'room:place' };
}
