// @ts-check
// The level from your playing [core; the front room's] (AJ, 2026-11-05: the front room's fader was set from a
// synthetic strum peaking at −9 dBFS; a real guitar on a real interface comes in where its gain knob puts it). Pure:
// no DOM, no audio; ui/liveroom/guitar/front.js listens for about eight seconds (input/audioin.js levels(): each
// channel's peak, every frame) and dispatches what this plans, one step by you.
//
// The guitars' faders were measured from a strum at a known peak (core/liveroom/guitar/acoustic.js SOURCES[source]
// { db, peak }: at db, a strum peaking at peak reads the kitchen's take level, −17 LUFS, after the chain; the board's
// compressor only touches the loudest strums, so a guitar played x dB hotter reads x dB louder). So the fader that puts
// your playing there is db + (peak − your peak); the voice's the same from VOICE_DB and VOICE_PEAK (3 LU over).
// tools/liveroom/checks-front.js renders a strum at −14 and −5 dBFS through the chain at the faders this sets and
// measures each landing within 1 LU of the take level.
//
//   LISTEN_MS                       how long the room listens (8 s)
//   readPlaying(frames) -> [{ ch, peak, top, clipped, heard }]   frames: [{ t (ms), db: [each channel's peak this
//       frame, dBFS] }]. Per channel: top, the highest peak; peak, your strum's (each second's highest, the third
//       highest of eight: one slap or a knock on the body doesn't set it); clipped, a peak at full scale; heard, top
//       over −50
//   planLevel(p, { guitar, voice }) -> { ops, label: 'The level from your playing', reason: 'room:level', say, error?,
//       moves: { guitar?: dB, voice?: dB } }   guitar, voice: a channel's reading with its input number { ch, peak,
//       clipped, heard } (voice: only when the room's voice is 'with'). The faders (both guitars, the Voice) set where
//       the reading puts them, at most MAX_MOVE from where the house measured them, and room.managed with them. A
//       channel that clipped, came in too quiet to set from, or was silent moves nothing: say says what to do with
//       the interface's gain instead. say is the talkback's line ("Your strum peaks at −14 dB. The guitars come up
//       2.1 dB.")
//   MAX_MOVE (12 dB), QUIET (−30 dBFS), CLIP_DB (−0.1 dBFS)

import { roomOf } from '../model.js';
import { rigTracks } from './rig.js';
import { SOURCES, VOICE_DB, VOICE_PEAK, isAcousticRoom, sourceOf, voiceOf } from './acoustic.js';

export const LISTEN_MS = 8000;
export const MAX_MOVE = 12;
export const QUIET = -30;
export const CLIP_DB = -0.1;
const HEARD = -50;

const isObj = (/** @type {any} */ x) => !!x && typeof x === 'object' && !Array.isArray(x);
const r1 = (/** @type {number} */ x) => Math.round(x * 10) / 10;
const clamp = (/** @type {number} */ x, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, x));
const minus = (/** @type {number} */ x) => `${x < 0 ? '−' : ''}${Math.abs(x)}`;
const dbWord = (/** @type {number} */ x) => `${minus(Math.round(x))} dB`;
// (how far to turn the knob, rounded to 3 dB, as input/level.js says it)
const turnBy = (/** @type {number} */ d) => Math.max(3, Math.round(Math.abs(d) / 3) * 3);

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
    const each = [...secs.values()].sort((a, b) => b - a);
    const peak = each[Math.min(each.length - 1, Math.floor(each.length / 4))];
    out.push({ ch: c + 1, peak: r1(peak), top: r1(top), clipped: top >= CLIP_DB, heard: top > HEARD });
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
  const vt = voiceOf(p) === 'with' && room.tracks?.voice ? trackOf(room.tracks.voice) : null;
  /** @type {any[]} */
  const ops = [];
  const managed = isObj(room.managed) ? JSON.parse(JSON.stringify(room.managed)) : {};
  /** @type {{ guitar?: number, voice?: number }} */
  const moves = {};
  const heard = [], told = [];
  // one channel: where its faders go, or what to do with the interface's gain
  const one = (/** @type {any} */ r, /** @type {string[]} */ ids, /** @type {number} */ db, /** @type {number} */ ref, /** @type {'guitar' | 'voice'} */ who) => {
    const what = who === 'guitar' ? 'strum' : 'voice', input = r?.ch ? `input ${r.ch}` : 'that input';
    // (told: the whole line when nothing else was heard, and a clause for the end of one that was)
    if (!r || !r.heard) {
      told.push(who === 'guitar'
        ? { line: `Nothing came in on ${input}. Check the cable and the input, then play again.`, clause: `nothing came in from the guitar on ${input}` }
        : { line: `Nothing came in from your voice on ${input}. Sing while it listens, or check the mic’s cable.`, clause: `nothing came in from your voice on ${input}` });
      return;
    }
    if (r.clipped) { told.push({ line: `Your ${what} hit full scale on ${input}. Turn its gain down on the interface, about 6 dB, then play again.`, clause: `your ${what} hit full scale: turn ${input} down about 6 dB` }); return; }
    if (r.peak < QUIET) {
      const up = turnBy(-12 - r.peak);
      told.push({ line: `Your ${what} peaks at ${dbWord(r.peak)}: too quiet to set from. Turn ${input} up on the interface, about ${up} dB, then play again.`, clause: `your ${what} is too quiet to set from: turn ${input} up about ${up} dB` });
      return;
    }
    const want = clamp(db + (ref - r.peak), db - MAX_MOVE, db + MAX_MOVE);
    const target = r1(want), now = trackOf(ids[0])?.gain ?? db;
    moves[who] = r1(target - now);
    for (const id of ids) {
      if (trackOf(id)?.gain !== target) ops.push({ type: 'track.set', track: id, patch: { gain: target } });
      managed[id] = { ...(isObj(managed[id]) ? managed[id] : {}), gain: target };
    }
    heard.push({ who, peak: r.peak, move: moves[who], capped: Math.abs(db + (ref - r.peak) - want) > 0.05, input, hot: r.peak > -3 });
  };
  if (guitars.length) one(guitar, guitars, S.db, S.peak, 'guitar');
  if (vt) one(voice, [vt.id], VOICE_DB, VOICE_PEAK, 'voice');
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
