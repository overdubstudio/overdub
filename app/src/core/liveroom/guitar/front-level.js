// @ts-check
// The level from your playing [core; the front room's] (AJ, 2026-11-05: the front room's fader was set from a
// synthetic strum peaking at −9 dBFS; a real guitar on a real interface comes in where its gain knob puts it). Pure:
// no DOM, no audio; ui/liveroom/guitar/front.js listens for about eight seconds (input/audioin.js levels(): each
// channel's peak, every frame) and dispatches what this plans, one step by you.
//
// The guitars' faders were measured from a strum at a known peak (core/liveroom/guitar/acoustic.js SOURCES[source]
// { db, peak }: at db, a strum peaking at peak reads the kitchen's take level, −17 LUFS, after the chain; the board's
// compressor only touches the loudest strums, so a mic'd guitar played x dB hotter reads about x dB louder; the
// pickup's firmer squeeze and the voice's hold a hotter one down, SOURCES[source].slope and VOICE_SLOPE, LU a dB,
// measured). So the fader that puts your playing there is db + slope × (peak − your peak); the voice's the same from
// VOICE_DB, VOICE_PEAK and VOICE_SLOPE (3 LU over). The
// peak read here and the one they were measured at are the same measure: the loudest of your playing (one slap or a
// knock on the body left out), which on the calibration's own fakes, as an analyser hands them over (60 frames a
// second, each the last 2048 samples' peak), reads within 0.6 dB of the fake's true peak in any eight seconds of it
// (mic'd −9.0 to −9.6, pickup −9.0 to −9.4, the sung line −9.0; tools/liveroom/checks-front.js reads them again).
// tools/liveroom/checks-front.js plays a strum (mic'd and on the pickup) and a sung line at −14 and −5 dBFS into
// readPlaying, sets the faders from that reading with planLevel, renders each through the chain and measures it
// landing within 1 LU of where the house wants it (the take level; the voice VOICE_OVER over it).
//
//   LISTEN_MS                       how long the room listens (8 s)
//   readPlaying(frames) -> [{ ch, peak, top, clipped, heard, seconds }]   frames: [{ t (ms), db: [each channel's peak
//       this frame, dBFS] }]. Per channel: top, the highest peak; seconds, how many seconds had your playing in them
//       (a second whose peak is over −50 and within 24 dB of top); peak, your strum's: the loudest of those seconds'
//       peaks, but one that stands more than SLAP dB over their median (a slap, a knock on the body) gives way to the
//       next (null when no second had you in it); clipped, a peak at full scale; heard, top over −50
//   planLevel(p, { guitar, voice }) -> { ops, label: 'The level from your playing', reason: 'room:level', say, error?,
//       moves: { guitar?: dB, voice?: dB } }   guitar, voice: a channel's reading with its input number { ch, peak,
//       clipped, heard, seconds } (voice: when the room's voice is 'with', or 'over' and a voice reading is given: the
//       setup's Sing a line, on the voice device, from VOICE_MIC_DB, VOICE_MIC_PEAK and VOICE_MIC_SLOPE; guitar may then
//       be left out, and the guitars don't move). The faders (both guitars, the Voice)
//       set where the reading puts them, at most MAX_MOVE from where the house measured them, and room.managed with
//       them. A channel that clipped, came in for under MIN_SECONDS of the eight (play or sing right through), came in
//       too quiet to set from, or was silent moves nothing: say says what to do instead (the interface's gain at most
//       MAX_TURN). say is the talkback's line ("Your strum peaks at −14 dB. The guitars come up 2.1 dB.")
//   MAX_MOVE (12 dB), QUIET (−30 dBFS), CLIP_DB (−0.1 dBFS), SLAP (6 dB), MIN_SECONDS (3), MAX_TURN (30 dB)

import { roomOf } from '../model.js';
import { rigTracks } from './rig.js';
import { SOURCES, VOICE_DB, VOICE_PEAK, VOICE_SLOPE, VOICE_MIC_DB, VOICE_MIC_PEAK, VOICE_MIC_SLOPE, isAcousticRoom, sourceOf, voiceOf } from './acoustic.js';

export const LISTEN_MS = 8000;
export const MAX_MOVE = 12;
export const QUIET = -30;
export const CLIP_DB = -0.1;
export const SLAP = 6;
export const MIN_SECONDS = 3;
export const MAX_TURN = 30;
const HEARD = -50;
// (a second has your playing in it when it's this close to the loudest: a noisy preamp's hiss between strums isn't you)
const PLAYED = 24;

const isObj = (/** @type {any} */ x) => !!x && typeof x === 'object' && !Array.isArray(x);
const r1 = (/** @type {number} */ x) => Math.round(x * 10) / 10;
const clamp = (/** @type {number} */ x, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, x));
const minus = (/** @type {number} */ x) => `${x < 0 ? '−' : ''}${Math.abs(x)}`;
const dbWord = (/** @type {number} */ x) => `${minus(Math.round(x))} dB`;
// (how far to turn the knob, rounded to 3 dB, as input/level.js says it, and never past what an interface's knob has)
const turnBy = (/** @type {number} */ d) => Math.min(MAX_TURN, Math.max(3, Math.round(Math.abs(d) / 3) * 3));

/** @param {{ t: number, db: number[] }[]} frames */
export function readPlaying(frames) {
  const fs = (Array.isArray(frames) ? frames : []).filter((f) => isObj(f) && Number.isFinite(f.t) && Array.isArray(f.db));
  if (!fs.length) return [];
  const n = Math.max(...fs.map((f) => f.db.length)), t0 = fs[0].t;
  const out = [];
  for (let c = 0; c < n; c++) {
    /** @type {Map<number, number>} */
    const secs = new Map();
    let top = -Infinity;
    for (const f of fs) {
      const v = Number.isFinite(f.db[c]) ? f.db[c] : -120;
      top = Math.max(top, v);
      const k = Math.floor((f.t - t0) / 1000);
      secs.set(k, Math.max(secs.get(k) ?? -Infinity, v));
    }
    // the seconds with you in them, loudest first; a slap standing over the rest gives way to the next
    const floor = Math.max(HEARD, top - PLAYED);
    const each = [...secs.values()].filter((v) => v > floor).sort((a, b) => b - a);
    const med = each.length ? each[Math.floor(each.length / 2)] : -Infinity;
    const peak = each.find((v) => v <= med + SLAP) ?? null;
    out.push({ ch: c + 1, peak: peak == null ? null : r1(peak), top: r1(top), clipped: top >= CLIP_DB, heard: top > HEARD, seconds: each.length });
  }
  return out;
}

/**
 * @param {any} p
 * @param {{ guitar?: any, voice?: any }} readings
 */
export function planLevel(p, { guitar = null, voice = null } = {}) {
  const label = 'The level from your playing', reason = 'room:level';
  const none = (/** @type {string} */ say) => ({ ops: [], label, reason, say, error: say, moves: {} });
  if (!isAcousticRoom(p)) return none('The level from your playing is the front room’s.');
  const room = roomOf(p);
  const S = SOURCES[sourceOf(p)];
  const guitars = rigTracks(p);
  const trackOf = (/** @type {string} */ id) => (p.tracks || []).find((/** @type {any} */ t) => t.id === id) || null;
  // (the voice: sung with the guitar, on the interface's input 1; or over it, on the voice device a V take opens, the
  // MacBook's mic by default: its own measured numbers, acoustic.js VOICE_MIC_*)
  const vMode = voiceOf(p);
  const vt = (vMode === 'with' || vMode === 'over') && room.tracks?.voice ? trackOf(room.tracks.voice) : null;
  /** @type {any[]} */
  const ops = [];
  const managed = isObj(room.managed) ? JSON.parse(JSON.stringify(room.managed)) : {};
  /** @type {{ guitar?: number, voice?: number }} */
  const moves = {};
  const heard = [], told = [];
  // one channel: where its faders go, or what to do with the interface's gain
  const one = (/** @type {any} */ r, /** @type {string[]} */ ids, /** @type {number} */ db, /** @type {number} */ ref, /** @type {number} */ slope, /** @type {'guitar' | 'voice'} */ who) => {
    const what = who === 'guitar' ? 'strum' : 'voice', input = r?.ch ? `input ${r.ch}` : 'that input';
    // (told: the whole line when nothing else was heard, and a clause for the end of one that was)
    if (!r || !r.heard) {
      told.push(who === 'guitar'
        ? { line: `Nothing came in on ${input}. Check the cable and the input, then play again.`, clause: `nothing came in from the guitar on ${input}` }
        : { line: `Nothing came in from your voice on ${input}. Sing while it listens, or check the mic’s cable.`, clause: `nothing came in from your voice on ${input}` });
      return;
    }
    if (r.clipped) { told.push({ line: `Your ${what} hit full scale on ${input}. Turn its gain down on the interface, about 6 dB, then play again.`, clause: `your ${what} hit full scale: turn ${input} down about 6 dB` }); return; }
    // (playing for a second or two of the eight: too little to set from, whatever its peak; say so, move nothing)
    if ((Number.isFinite(r.seconds) && r.seconds < MIN_SECONDS) || r.peak == null || !Number.isFinite(r.peak)) {
      const n = Number.isFinite(r.seconds) ? r.seconds : 0, secs = `${n === 1 ? 'one second' : `${n} seconds`} of the eight`;
      told.push(who === 'guitar'
        ? { line: `Your strum came in for ${secs}: too little to set from. Play right through while it listens, then try again.`, clause: `your strum came in for ${secs}: play right through` }
        : { line: `Your voice came in for ${secs}: too little to set from. Sing right through while it listens, then try again.`, clause: `your voice came in for ${secs}: sing right through` });
      return;
    }
    if (r.peak < QUIET) {
      const up = turnBy(-12 - r.peak);
      told.push({ line: `Your ${what} peaks at ${dbWord(r.peak)}: too quiet to set from. Turn ${input} up on the interface, about ${up} dB, then play again.`, clause: `your ${what} is too quiet to set from: turn ${input} up about ${up} dB` });
      return;
    }
    const free = db + slope * (ref - r.peak), want = clamp(free, db - MAX_MOVE, db + MAX_MOVE);
    const target = r1(want), now = trackOf(ids[0])?.gain ?? db;
    moves[who] = r1(target - now);
    for (const id of ids) {
      if (trackOf(id)?.gain !== target) ops.push({ type: 'track.set', track: id, patch: { gain: target } });
      managed[id] = { ...(isObj(managed[id]) ? managed[id] : {}), gain: target };
    }
    heard.push({ who, peak: r.peak, move: moves[who], capped: Math.abs(free - want) > 0.05, input, hot: r.peak > -3 });
  };
  if (guitars.length && !(vMode === 'over' && voice && !guitar)) one(guitar, guitars, S.db, S.peak, S.slope ?? 1, 'guitar');
  if (vt && (vMode === 'with' || voice)) {
    if (vMode === 'over') one(voice, [vt.id], VOICE_MIC_DB, VOICE_MIC_PEAK, VOICE_MIC_SLOPE, 'voice');
    else one(voice, [vt.id], VOICE_DB, VOICE_PEAK, VOICE_SLOPE, 'voice');
  }
  if (!heard.length) return none(told[0]?.line || 'There’s nothing in this room to set.');
  if (ops.length) ops.push({ type: 'room.set', patch: { managed } });
  // the line: what came in, then what moved
  const g = heard.find((x) => x.who === 'guitar'), v = heard.find((x) => x.who === 'voice');
  const came = g && v ? `Your strum peaks at ${dbWord(g.peak)}, your voice at ${minus(Math.round(v.peak))}.` : g ? `Your strum peaks at ${dbWord(g.peak)}.` : `Your voice peaks at ${dbWord(/** @type {any} */ (v).peak)}.`;
  const by = (/** @type {any} */ x) => `${x.move > 0 ? 'up' : 'down'} ${Math.abs(x.move).toFixed(1)} dB`;
  const still = (/** @type {any} */ x) => Math.abs(x.move) < 0.05;
  const parts = [];
  if (g) parts.push(still(g) ? 'The guitars stay where they are' : `The guitars come ${by(g)}${g.capped ? ', as far as they go' : ''}`);
  if (v) {
    const vs = still(v) ? 'stays where it is' : `${g ? '' : 'comes '}${by(v)}${v.capped ? ', as far as it goes' : ''}`;
    parts.push(g ? `the voice ${vs}` : `The voice ${vs}`);
  }
  // (two sentences: what came in, then what moved and anything the interface's gain should do)
  const capped = heard.find((x) => x.capped);
  const also = told.length ? told[0].clause
    : capped ? `turn ${capped.input} ${capped.peak < -12 ? 'up' : 'down'} on the interface too`
      : heard.some((x) => x.hot) ? 'a touch less gain on the interface would leave some room' : '';
  const say = `${came} ${parts.join(', ')}${also ? `; ${also}` : ''}.`;
  return { ops, label, reason, say, moves };
}
