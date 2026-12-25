// The live band's gear [core]: which instrument each player picks up in a style, and where its fader sits. Pure data:
// no DOM, no engine. The host builds one strip a part from it, sim.js renders with it, song.js starts its mix from it.
//
//   rigFor(style, { player = 'keys' | 'guitar' | 'audio', light = false }) -> {
//     drums, bass, keys, guitar, you: { name, device, params, inserts: [{ device, params }], gain, pan },
//     master: { gain, inserts }, style, player, light, kits: [{ device, mb }] }
//
// player says what you are holding: a keyboard (or the pads), notes on a guitar sound, or a real input (you.device is
// null then: the inserts are the amp and the room your input goes through, and what is recorded is the dry signal).
// The band moves over: with you at a keyboard the band's keys pick up something else, so two pianos never fight.
//
// light: nothing to download, so it starts at once. The full rig swaps in the sampled bass, guitar and pianos; `kits`
// says which and how big (MB over the wire, as node tools/fetch-kits.js reports the packed file). The drums are the same kits in
// both: Gobo Kit and Studio A are synthesized and play every drum number in CONTRACT.md, and none of the sampled kits
// has a tambourine, a shaker or a clap (Virtuosity Kit has no rim either), so a band on one would lose those hits.
//
// Gains are measured, not guessed: each part's own test phrase (a dense one: real playing sits lower) rendered alone and
// set to its LUFS target under yours (LEVEL below), then the whole band rendered at full tilt to see what the limiter does.
// EQ keeps the parts out of each other's way: the bass owns under 150 Hz with the kick, the keys start above it, the
// guitar higher still, and both leave a little room around 2 kHz, where a lead is heard.

const fx = (device, params = {}) => ({ device, params });
const eq = (params) => fx('core.eq', params);
const verb = (size, decay, mix, extra = {}) => fx('core.verb', { size, decay, mix, lowcut: 220, ...extra });

// MB over the wire, packed (tools/fetch-kits.js)
export const KIT_MB = { 'core.ebass': 6.35, 'core.eguitar': 6.93, 'core.upright': 13.77, 'core.grand': 14.77 };

const DR = (params) => ({ name: 'Drums', device: 'core.drumroom', params });
const GOBO = (params) => ({ name: 'Drums', device: 'core.drums', params });
const DRUMS = {
  funk: DR({ kit: 0, decay: 0.75, mix_close: 1, mix_oh: -5, mix_room: -16, bleed: 0.2, room_size: 0.3 }),
  neosoul: DR({ kit: 4, mix_close: 1, mix_oh: -5, mix_room: -18, bleed: 0.25, room_size: 0.25 }),
  rock: DR({ kit: 3, mix_close: 0, mix_oh: -2, mix_room: -7, mix_crush: -16, room_size: 0.65 }),
  blues: DR({ kit: 0, mix_close: -1, mix_oh: -1, mix_room: -8, room_size: 0.45 }),
  pop: DR({ kit: 1, mix_close: 0, mix_oh: -3, mix_room: -11, bleed: 0.35 }),
  lofi: GOBO({ kit: 2, room: 0.2, tone: -0.2, decay: 0.95, drive: 0.35 }),
  jazz: DR({ kit: 2, mix_close: -3, mix_oh: -1, mix_room: -9, bleed: 0.7, room_size: 0.35 }),
  reggae: DR({ kit: 0, decay: 0.8, mix_close: 1, mix_oh: -5, mix_room: -12, room_size: 0.4 }),
};

// [light, full]: the synthesized bass, and the sampled five-string
const SAMPLED_BASS = (tone, dynamics = 85) => ({ name: 'Bass', device: 'core.ebass', params: { tone, dynamics } });
const FLAT = (params) => ({ name: 'Bass', device: 'core.bassguitar', params });
const ROUND = { name: 'Bass', device: 'core.bass', params: { wave: 0.05, sub: 0.75, cutoff: 420, reso: 0.15, envamt: 0.2, drive: 0.1, glide: 30, release: 0.08 } };
const BASS = {
  funk: [FLAT({ style: 1, tone: 0.45, pickup: 0.8, drive: 0.2 }), SAMPLED_BASS(20, 80)],
  neosoul: [FLAT({ style: 0, tone: 0.3, pickup: 0.2, sustain: 1.1, drive: 0.15 }), SAMPLED_BASS(-35)],
  rock: [FLAT({ style: 1, tone: 0.45, pickup: 0.35, drive: 0.5 }), SAMPLED_BASS(25, 70)],
  blues: [FLAT({ style: 0, tone: 0.35, pickup: 0.25, drive: 0.2 }), SAMPLED_BASS(-10)],
  pop: [FLAT({ style: 1, tone: 0.45, pickup: 0.35, drive: 0.3 }), SAMPLED_BASS(5, 70)],
  lofi: [FLAT({ style: 2, tone: 0.25, pickup: 0.2, drive: 0.1 }), SAMPLED_BASS(-60, 70)],
  jazz: [FLAT({ style: 0, tone: 0.3, pickup: 0.15, sustain: 1.3, drive: 0.05 }), SAMPLED_BASS(-45)],
  reggae: [ROUND, ROUND],
};

const EP = (params) => ({ name: 'E-piano', device: 'core.ep', params });
const ORGAN = (params) => ({ name: 'Organ', device: 'core.organ', params: { cab: 0.85, ...params } });
const PIANO = (params) => ({ name: 'Piano', device: 'core.piano', params });
const GRAND = (tone, dynamics = 80) => ({ name: 'Piano', device: 'core.grand', params: { tone, dynamics } });
const UPRIGHT = (tone, dynamics = 80, release = 0.4) => ({ name: 'Upright piano', device: 'core.upright', params: { tone, dynamics, release } });
const BARKY = EP({ voice: 0, voicing: 0.85, bright: 0.6, drive: 0.45, trem: 0 }), WURLI = EP({ voice: 1, voicing: 0.5, bright: 0.5, drive: 0.4, trem: 0.25, rate: 5.5 });
const SUITCASE = EP({ voice: 0, voicing: 0.5, bright: 0.45, decay: 1.1, drive: 0.2, trem: 0.25, rate: 4.5, release: 0.2 });
const DUSTY = EP({ voice: 0, voicing: 0.2, bright: 0.3, drive: 0.2, trem: 0.15 });
const SOFT_ORGAN = ORGAN({ reg: 1, perc: 0, click: 0.2, drive: 0.05, rotor: 0, tone: 0.4 });
// the band's keys when they are the only ones, and what they move to when you are at a keyboard; then your keyboard.
// Each is [light, full]
const same = (x) => [x, x];
const KEYS = {
  funk: { band: same(BARKY), beside: same(ORGAN({ reg: 2, perc: 1, click: 0.5, drive: 0.2, rotor: 0, tone: 0.5 })), you: same({ ...WURLI, name: 'Reed piano' }) },
  neosoul: { band: same(SUITCASE), beside: same(SOFT_ORGAN), you: same(SUITCASE) },
  rock: { band: same(ORGAN({ reg: 4, perc: 0, click: 0.5, drive: 0.5, rotor: 1, tone: 0.5 })), beside: same(ORGAN({ reg: 3, perc: 0, click: 0.4, drive: 0.4, rotor: 0, tone: 0.45 })), you: [PIANO({ tone: 0.8, touch: 0.35, room: 0.15 }), GRAND(35)] },
  blues: { band: same(ORGAN({ reg: 2, perc: 2, click: 0.4, drive: 0.2, rotor: 0, tone: 0.5 })), beside: same(ORGAN({ reg: 2, perc: 2, click: 0.4, drive: 0.2, rotor: 0, tone: 0.5 })), you: [PIANO({ tone: 0.6, touch: 0.45, room: 0.2 }), UPRIGHT(10)] },
  pop: { band: [PIANO({ tone: 0.7, touch: 0.35, room: 0.15 }), GRAND(20, 60)], beside: same(EP({ voice: 2, voicing: 0.5, bright: 0.45, drive: 0.1, trem: 0.15, rate: 3.2 })), you: [PIANO({ tone: 0.75, touch: 0.4, room: 0.2 }), GRAND(25)] },
  lofi: { band: same(DUSTY), beside: [PIANO({ tone: 0.15, touch: 0.5, decay: 0.8, hammer: 0.7, room: 0.35 }), UPRIGHT(-70, 70, 0.7)], you: same(DUSTY) },
  jazz: { band: [PIANO({ tone: 0.4, touch: 0.5, room: 0.25 }), GRAND(-25)], beside: same(EP({ voice: 0, voicing: 0.4, bright: 0.4, drive: 0.1, trem: 0.1 })), you: [PIANO({ tone: 0.5, touch: 0.5, room: 0.25 }), GRAND(-10, 100)] },
  reggae: { band: same(ORGAN({ reg: 1, perc: 1, click: 0.4, drive: 0, rotor: 0, tone: 0.55 })), beside: same(ORGAN({ reg: 1, perc: 1, click: 0.4, drive: 0, rotor: 0, tone: 0.55 })), you: [PIANO({ tone: 0.65, touch: 0.4, damper: 0.1, room: 0.15 }), UPRIGHT(20, 80, 0.15)] },
};

// guitars: DI Box (light) or the sampled hollow body (full), into an amp. cab 0 is the amp's own designed cab, which needs
// no file. YOUR_AMP is the player's, for a guitar sound or a real guitar in: a step louder and dirtier than the band's
const DI = { body: 0, pick: 0.3, pickup: 0.55, tone: 0.65, strum: 8, mute: 0 };
const amp = (id, params) => fx(id, { cab: 0, ...params });
const GUITAR = {
  funk: [{ ...DI, pick: 0.1, pickup: 0.4, tone: 0.75, mute: 1 }, 25, 60, amp('amp.clean', { gain: 4, bass: 3.5, treble: 6.5 })],
  neosoul: [{ ...DI, pick: 0.4, pickup: 0.85, tone: 0.5 }, -15, 70, amp('amp.clean', { gain: 4, treble: 5, level: 7.5 })],
  rock: [{ ...DI, pick: 0.15, pickup: 0, tone: 0.7 }, 20, 60, amp('amp.crunch', { gain: 5, bass: 4 })],
  blues: [{ ...DI, pick: 0.4, pickup: 0.85, tone: 0.5 }, 0, 80, amp('amp.bassman', { gain: 3.5, bass: 4, level: 7.5 })],
  pop: [{ ...DI }, 15, 60, amp('amp.jangle', { gain: 3.5, bass: 4, level: 8 })],
  lofi: [{ ...DI, pick: 0.45, pickup: 0.85, tone: 0.35 }, -45, 65, amp('amp.clean', { gain: 3.5, treble: 4, level: 9 })],
  jazz: [{ ...DI, pick: 0.5, pickup: 0.9, tone: 0.35 }, -45, 75, amp('amp.clean', { gain: 3.5, treble: 4, bass: 5, level: 9 })],
  reggae: [{ ...DI, pickup: 0.5, tone: 0.7, mute: 1 }, 20, 60, amp('amp.clean', { gain: 3.5, bass: 3, treble: 6.5 })],
};
// (an amp model is the dearest thing in the rig, about a seventh of a core on the machine that measured it, so the light
// rig's band guitar goes without: a speaker's shape from one EQ, and a drive where the style wants dirt. Yours keeps its amp)
const DIRT = { rock: { drive: 0.45, bias: 0.25, tone: 5000 } };
const YOUR_AMP = {
  funk: amp('amp.clean', { gain: 5, treble: 6.5 }), neosoul: amp('amp.dumble', { gain: 2.5, treble: 5.5, level: 8 }), rock: amp('amp.plexi', { gain: 5 }), blues: amp('amp.bassman', { gain: 6 }),
  pop: amp('amp.jangle', { gain: 5, level: 8 }), lofi: amp('amp.clean', { gain: 5, treble: 5, level: 8.5 }), jazz: amp('amp.clean', { gain: 4, treble: 4.5, level: 9.5 }), reggae: amp('amp.clean', { gain: 4.5, treble: 6 }),
};
// how wet you are: a room in funk, a hall round a ballad
const ROOM = { funk: [0.35, 1, 0.1], neosoul: [0.55, 1.8, 0.16], rock: [0.45, 1.4, 0.12], blues: [0.5, 1.8, 0.16], pop: [0.5, 1.8, 0.15], lofi: [0.45, 1.6, 0.15], jazz: [0.5, 1.6, 0.14], reggae: [0.5, 1.8, 0.16] };

// Where each part sits under you, LU, on its test phrase alone (the band's loudness, not its fader). The phrases are
// busier than a band is: with real brains on the scenes the drums and bass land 4 to 6 LU under you, the keys and
// guitar 8 to 13
export const LEVEL = {
  you: -19.5,
  funk: { drums: -0.5, bass: -2, keys: -4, guitar: -3.5 }, neosoul: { drums: -1.5, bass: -1.5, keys: -3.5, guitar: -4 },
  rock: { drums: 0.5, bass: -2.5, keys: -5.5, guitar: -2.5 }, blues: { drums: -1.5, bass: -2.5, keys: -4.5, guitar: -4 },
  pop: { drums: -0.5, bass: -2.5, keys: -4, guitar: -3.5 }, lofi: { drums: -1, bass: -2, keys: -3.5, guitar: -4 },
  jazz: { drums: -4, bass: -2, keys: -4, guitar: -4.5 }, reggae: { drums: -1, bass: -0.5, keys: -4.5, guitar: -3 },
};
// the faders those targets came to (dB), by style: [light, full] for each part; you: { keys, guitar, audio }, each
// [light, full]; beside: the band's keys when you are at a keyboard. Audio assumes an input recorded near -18 LUFS.
const GAIN = {
  funk: { you: {keys: [-0.9, -0.9], guitar: [-4.2, -0.9], audio: [-1.4, -1.4]}, drums: [-0.5, -0.6], bass: [-5, -0.1], keys: [-6.5, -6.1], guitar: [-6.2, 1.9], beside: [-6.4, -5.7] },
  neosoul: { you: {keys: [-0.6, -0.6], guitar: [-3, -3.1], audio: [-4, -4]}, drums: [-1, -1.1], bass: [-4.8, -2.3], keys: [-3.9, -3.5], guitar: [-4.1, 0.8], beside: [-5.9, -5.5] },
  rock: { you: {keys: [-2.2, -0.1], guitar: [0.3, -0.5], audio: [0.7, 0.7]}, drums: [-1.2, -1.3], bass: [-4.5, -0.4], keys: [-9.9, -8.5], guitar: [-3.1, 1.6], beside: [-7.7, -6.6] },
  blues: { you: {keys: [-1, -2.3], guitar: [0.6, -0.8], audio: [-1.4, -1.4]}, drums: [-1.8, -1.9], bass: [-5.6, -2], keys: [-6.9, -6.2], guitar: [-4.1, 1], beside: [-6.9, -6.2] },
  pop: { you: {keys: [-2, -0.4], guitar: [-3.2, -3.8], audio: [-4.4, -4.4]}, drums: [-1.4, -1.5], bass: [-5.3, -1.4], keys: [-5.7, -6.1], guitar: [-4.6, 1], beside: [-6.4, -6.2] },
  lofi: { you: {keys: [-0.5, -0.5], guitar: [-2.3, -4.4], audio: [-6.9, -6.9]}, drums: [-2.9, -2.9], bass: [-3.3, -4.4], keys: [-4.1, -3.9], guitar: [-3.7, -0.6], beside: [-0.8, -10] },
  jazz: { you: {keys: [-0.3, 1], guitar: [-1.5, -4.3], audio: [-7.1, -7.1]}, drums: [-3.6, -3.6], bass: [-5.7, -3.4], keys: [-3.4, -5.1], guitar: [-4, -0.5], beside: [-4.1, -3.7] },
  reggae: { you: {keys: [-1.4, -2.2], guitar: [0.4, 1], audio: [0.2, 0.2]}, drums: [-1.4, -1.4], bass: [-5.7, -4.9], keys: [-7, -6.6], guitar: [-4.2, 3.9], beside: [-7, -6.6] },
};

export const LIVE_STYLES = Object.keys(DRUMS);
const clone = (x) => JSON.parse(JSON.stringify(x));

export function rigFor(style, { player = 'keys', light = false } = {}) {
  const s = DRUMS[style] ? style : 'pop', i = light ? 0 : 1, G = GAIN[s], g = (row) => (row ? row[i] : 0);
  const who = ['keys', 'guitar', 'audio'].includes(player) ? player : 'keys', atKeys = who === 'keys';
  const K = KEYS[s], [di, tone, dynamics, bandAmp] = GUITAR[s];
  const axe = light ? { name: 'Guitar', device: 'core.guitar', params: di } : { name: 'Guitar', device: 'core.eguitar', params: { tone, dynamics } };
  const [size, decay, mix] = ROOM[s], room = verb(size, decay, mix);
  // every device costs a laptop 1.5 to 2% of a core while you play, so the light rig keeps the inserts that are the sound
  // (your room, the guitar's speaker) and leaves the tidying to where the parts are played; the drums skip the bleed too
  const tidy = (x) => (light ? [] : [eq(x)]), kit = DRUMS[s];
  const lead = atKeys ? { ...K.you[i], inserts: [...tidy({ hp: 60 }), room] }
    : { ...(who === 'audio' ? { device: null, params: {} } : { ...axe, params: light ? { ...di, mute: 0 } : { tone, dynamics: 100 } }), inserts: [YOUR_AMP[s], room] };
  const out = {
    drums: { ...kit, params: { ...kit.params, ...(light && kit.device === 'core.drumroom' ? { bleed: 0 } : {}) }, inserts: [], gain: g(G?.drums), pan: 0 },
    bass: { ...BASS[s][i], inserts: tidy({ hp: 32, lowf: 250, midf: 300, mid: -2 }), gain: g(G?.bass), pan: 0 },
    keys: { ...(atKeys ? K.beside : K.band)[i], inserts: tidy({ hp: 150, midf: 2000, mid: -2, q: 0.7 }), gain: g(atKeys ? G?.beside : G?.keys), pan: -0.3 },
    guitar: { ...axe, inserts: light ? [...(DIRT[s] ? [fx('core.drive', DIRT[s])] : []), eq({ hp: 190, midf: 2400, mid: 2, q: 0.8, highf: 3800, high: -5, lp: 5200 })] : [bandAmp, eq({ hp: 190, midf: 2200, mid: -1.5, q: 0.7 })], gain: g(G?.guitar), pan: 0.4 },
    you: { ...lead, name: 'You', gain: g(G?.you?.[who]), pan: 0 },
    // (a ceiling, not loudness: at a middling energy it does nothing, and it catches everyone landing at once)
    master: { gain: 0, inserts: [fx('core.limiter', { gain: 0, ceiling: -1, release: 120 })] },
  };
  const used = [...new Set(['drums', 'bass', 'keys', 'guitar', 'you'].map((k) => out[k].device))].filter((d) => KIT_MB[d] != null);
  return clone({ ...out, style: s, player: who, light: !!light, kits: used.map((device) => ({ device, mb: KIT_MB[device] })) });
}
