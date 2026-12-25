// @ts-check
// Singing with the guitar: the plans [ui, pure; the guitar room's voice] (AJ, 2026-11-05: "I use just a mic'd guitar
// and no singing. but I also have a plugin one and will sing w/ it"). With the room's voice on (room.voice 'with', set
// by a step by you at the setup: core/liveroom/guitar/acoustic.js), the song has a Voice track (room.tracks.voice, an
// audio track on input 1, the mic) and the guitars are on input 2 (the instrument input); a take records both at once
// (input/audioin.js open's split, the recorder's take on each channel), and the room treats the two as one take: the
// guitar's is the part's take (the part line, ↑ ↓, the review's handles), and its voice follows it (kept, tossed,
// picked and trimmed with it). Pure: no DOM, no store; it lives beside the takes stream's plans because it is theirs.
//
//   VOICE_CH = 1, GUITAR_CH = 2           the interface's inputs (a Scarlett Solo: the XLR, then the instrument jack)
//   voiceTrack(p) -> track id | null      the room's Voice track, when it's an audio track the song has
//   voiceOn(p) -> bool                    the room's voice is on (room.voice 'with') and its track is there
//   splitFor(p, guitar) -> split | null   input/audioin.js open's split for a take onto `guitar`: input 1 to Voice (a mic:
//                                         never through the speakers, the feedback guard on it), input 2 to the guitar,
//                                         its lead (the meter, the tuner, the tape and the film's sound read it)
//   splitIs(stateSplit, split) -> bool    the input is split that way now (audio.state.split: { [ch]: track id })
//   sameRecording(a, b) -> bool           two recordings made in one split take: the recorder names a split's
//                                         recordings as one (the lowest channel's id, then that id and b, c, …:
//                                         input/recorder.js finishAudio)
//   partnersOf(p, { track, clip }) -> [clip]   the voice sung over a guitar clip: the clips on Voice from the same
//                                         recording that overlap it (the pieces a later short take cut it into among them)
//   withVoice(p, ops) -> ops              the ops, and the voice following each guitar clip's: its mute (a take picked
//                                         plays with its voice, the others' go quiet with them), its trim and its tail
//                                         (onto a voice clip lined up with it). Ops on Voice, or on a clip with no voice,
//                                         add nothing; computed against p, appended after (one dispatch, one step).
//                                         A guitar picked brings its voice back only where no voice-only take (the V
//                                         side's, a recording of its own on Voice) plays (underVoiceTake)
//   underVoiceTake(p, voiceTrackId, clip) -> bool   a voice-only take plays (unmuted) over that voice clip's body
//   dropVoice(p, txn) -> ops              the other side (D) is the guitar alone: what a split take put on Voice (its
//                                         clip, what it muted there, its recording's description) taken back out, the
//                                         txn's own inverse ops for Voice, so the voice sung with the left take stays.
//                                         Dispatched joined to the take's step; [] when the take put nothing there
//   voiceWords(p) -> string               a sentence for Claude in the room (talk-room.js): what a take is now, and how
//                                         many of each part's takes have their voice
//   voiceDeviceOf(list, { pref, voice }) -> { id, label, channel, kind, why } | null   the voice device for a part's V
//                                         side (below)
//   saysHeadphones(label) -> bool         an output's name says headphones

import { roomOf } from '../../../core/liveroom/model.js';
import { partLine, takeGroups } from './parts-plans.js';

export const VOICE_CH = 1;
export const GUITAR_CH = 2;
const EPS = 1e-4;

/** @param {any} p */
export function voiceTrack(p) {
  const id = roomOf(p)?.tracks?.voice;
  const t = id ? (p?.tracks || []).find((/** @type {any} */ x) => x.id === id) : null;
  return t && t.kind === 'audio' ? t.id : null;
}

/** @param {any} p */
export function voiceOn(p) {
  return roomOf(p)?.voice === 'with' && !!voiceTrack(p);
}

/** @param {any} p @param {string | null} guitar */
export function splitFor(p, guitar) {
  const v = voiceTrack(p);
  if (!voiceOn(p) || !v || !guitar || guitar === v) return null;
  return { [VOICE_CH]: { track: v, mic: true, monitor: false }, [GUITAR_CH]: { track: guitar, lead: true } };
}

/** @param {any} st @param {any} split */
export function splitIs(st, split) {
  if (!st || !split) return false;
  const want = Object.entries(split).map(([ch, o]) => [String(ch), String(o && typeof o === 'object' ? o.track : o)]);
  return Object.keys(st).length === want.length && want.every(([ch, t]) => String(st[ch]) === t);
}

/** @param {unknown} a @param {unknown} b */
export function sameRecording(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a === b) return false;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return l.length === s.length + 1 && l.startsWith(s) && /[b-h]$/.test(l) && /^a_/.test(s);
}

/** @param {any} p @param {{ track?: string | null, clip?: string | null }} at */
export function partnersOf(p, { track = null, clip = null } = {}) {
  const v = voiceTrack(p);
  if (!v || !track || track === v) return [];
  const c = (p?.tracks || []).find((/** @type {any} */ t) => t.id === track)?.clips?.find((/** @type {any} */ x) => x.id === clip);
  if (!c || c.kind !== 'audio' || !c.asset) return [];
  const vt = p.tracks.find((/** @type {any} */ t) => t.id === v);
  const a = c.start, b = c.start + c.length;
  return (vt?.clips || []).filter((/** @type {any} */ x) => x.kind === 'audio' && sameRecording(x.asset, c.asset) && Math.min(b, x.start + x.length) - Math.max(a, x.start) > 0.25);
}

// A voice-only take (a part's V side, SINGING-SHEET.md §4.2: a recording of its own on Voice, no guitar's partner) that
// plays (unmuted) over a voice clip's body: there, a guitar picked doesn't bring the voice sung with it back over it
/** @param {any} p @param {string} v @param {any} x */
export function underVoiceTake(p, v, x) {
  const vt = (p?.tracks || []).find((/** @type {any} */ t) => t.id === v);
  const guitarAssets = (p?.tracks || []).filter((/** @type {any} */ t) => t.id !== v).flatMap((/** @type {any} */ t) => (t.clips || []).map((/** @type {any} */ c) => c.asset)).filter(Boolean);
  const own = (/** @type {any} */ c) => c.kind === 'audio' && c.asset && !guitarAssets.some((/** @type {string} */ a) => sameRecording(a, c.asset));
  const body = (/** @type {any} */ c) => [c.start, c.start + c.length - (Number(c.tail) > 0 ? Number(c.tail) : 0)];
  const [a, b] = body(x);
  return (vt?.clips || []).some((/** @type {any} */ c) => c.id !== x.id && !c.mute && own(c) && (() => { const [c0, c1] = body(c); return Math.min(b, c1) - Math.max(a, c0) > 0.25; })());
}

const lined = (/** @type {any} */ x, /** @type {any} */ c) => Math.abs(x.start - c.start) < EPS && Math.abs(x.length - c.length) < EPS && Math.abs((+x.offset || 0) - (+c.offset || 0)) < 1e-3;

/** @param {any} p @param {any[]} ops */
export function withVoice(p, ops) {
  const v = voiceTrack(p);
  if (!v || !Array.isArray(ops) || !ops.length) return ops;
  /** @type {any[]} */
  const more = [];
  for (const o of ops) {
    if (!o || o.track === v || typeof o.clip !== 'string') continue;
    const c = (p.tracks || []).find((/** @type {any} */ t) => t.id === o.track)?.clips?.find((/** @type {any} */ x) => x.id === o.clip);
    if (!c) continue;
    const ps = partnersOf(p, { track: o.track, clip: o.clip });
    if (!ps.length) continue;
    if (o.type === 'clip.set' && o.patch) {
      for (const x of ps) {
        /** @type {Record<string, any>} */
        const patch = {};
        // (the voice follows the guitar's pick only where no voice-only take plays: picking a guitar take never brings
        // the scratch voice back over one)
        if ('mute' in o.patch && !!x.mute !== !!o.patch.mute && !(!o.patch.mute && underVoiceTake(p, v, x))) patch.mute = o.patch.mute;
        if ('tail' in o.patch && lined(x, c) && (x.tail ?? null) !== (o.patch.tail ?? null)) patch.tail = o.patch.tail;
        if (Object.keys(patch).length) more.push({ type: 'clip.set', track: v, clip: x.id, patch });
      }
    } else if (o.type === 'clip.trim') {
      for (const x of ps) if (lined(x, c)) more.push({ ...o, track: v, clip: x.id });
    }
  }
  return more.length ? [...ops, ...more] : ops;
}

/** @param {any} p @param {any} txn */
export function dropVoice(p, txn) {
  const v = voiceTrack(p);
  if (!v || !txn || !Array.isArray(txn.ops) || !Array.isArray(txn.inverse)) return [];
  const assets = new Set(txn.ops.filter((o) => o?.type === 'clip.add' && o.track === v && o.clip?.asset).map((o) => o.clip.asset));
  if (!assets.size) return [];
  return txn.inverse.filter((o) => o?.track === v || (o?.type === 'asset.remove' && assets.has(o.id)));
}

// The voice device for a voice-only take (a part's V side, docs/research/SINGING-SHEET.md §4.3, AJ's answer 2): the one
// gprefs.voiceInput names, by its label as the browser lists it; else, singing with the guitar too ('with': the split
// takes were sung into the interface's input 1), the interface's input 1; else the MacBook's own mic, the first input
// of kind 'mic' (input/audioin.js inputKind) that isn't the browser's "Default - " entry; else the first interface's
// input 1; else the first input there is. Device ids never leave the browser: they're per origin.
//   list: audio.devices()'s [{ id, label, kind }]; pref: { label, channel } | null; voice: room.voice
//   -> { id, label, channel (1-32), kind, why: 'pref' | 'with' | 'mic' | 'interface' | 'any' } | null
const ALIAS_ID = /^(default|communications)$/;
const ALIAS_LABEL = /^(default|communications)\s*[-–:]/i;
/** @param {any[]} list @param {{ pref?: { label: string, channel?: number | null } | null, voice?: string }} o */
export function voiceDeviceOf(list, { pref = null, voice = 'over' } = {}) {
  const real = (Array.isArray(list) ? list : []).filter((d) => d && d.id && !ALIAS_ID.test(d.id) && !ALIAS_LABEL.test(String(d.label || '')));
  const out = (/** @type {any} */ d, /** @type {number} */ channel, /** @type {string} */ why) => ({ id: d.id, label: String(d.label || 'the input'), channel, kind: d.kind || '', why });
  if (pref && typeof pref.label === 'string') {
    const d = real.find((x) => x.label === pref.label);
    if (d) return out(d, Number.isInteger(pref.channel) && /** @type {number} */ (pref.channel) >= 1 ? /** @type {number} */ (pref.channel) : 1, 'pref');
  }
  if (voice === 'with') { const d = real.find((x) => x.kind === 'interface'); if (d) return out(d, VOICE_CH, 'with'); }
  const mic = real.find((x) => x.kind === 'mic');
  if (mic) return out(mic, 1, 'mic');
  const iface = real.find((x) => x.kind === 'interface');
  if (iface) return out(iface, 1, 'interface');
  return real[0] ? out(real[0], 1, 'any') : null;
}
// The output's name says headphones (the kitchen table's rule, ui/liveroom/kitchen.js SAYS_OUTPUT: the MacBook's jack
// lists as "External Headphones"; AirPods, earbuds, a headset)
/** @param {string} label */
export const saysHeadphones = (label) => /headphone|airpods|earbud|buds|headset/i.test(String(label || ''));

/** @param {any} p */
export function voiceWords(p) {
  if (!voiceOn(p)) return '';
  const line = partLine(p);
  const counts = line.parts.map((s) => {
    const gs = takeGroups(p, { section: s.id, side: 'L' });
    const sung = gs.filter((g) => g.clips.some((c) => partnersOf(p, { track: line.roles.guitarL, clip: c.id }).length)).length;
    return gs.length ? `${s.name} ${sung} of ${gs.length}` : '';
  }).filter(Boolean);
  return `They sing as they play: each take records the guitar (input 2) and their voice (input 1, on the Voice track) at once, as one take; keeping, tossing or picking a take does the same to its voice.${counts.length ? ` Takes with their voice: ${counts.join(', ')}.` : ''}`;
}
