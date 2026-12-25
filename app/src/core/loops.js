// @ts-check
// A loop's own tempo, and the clip that follows the song's with it (clip.warp, core/music.js warpPlan). Pure.
//
//   tempoInName('Dusty Break 95bpm.wav') -> 95 | null     a tempo written in a file's name (only with "bpm" beside it)
//   barsOf(seconds, { bpb, near }) -> [{ bars, beats, bpm }]   the whole-bar lengths the audio could be (1, 2, 3, 4, 6,
//       8, 12, 16, 24, 32 bars at 50 to 220 BPM), the ones closest to the tempo `near` first (half and double count as close)
//   readLoop(seconds, { name, heard, song, bpb }) -> { bpm, bars | null, from: 'name' | 'ear' | 'length' }
//       its tempo: from its name; else what was heard in it, put on whole bars when it is within 4% of some; else the
//       whole-bar length closest to the song's tempo
//   isLoop(seconds, bpm, bpb) -> true when it lasts whole bars at that tempo (within 1%)
//   rides(p, clip) -> true for a recording the song's grid follows already (the conformed clip, and its stems)
//   planFollow(p, { track, clip, bpm }) -> { ops, summary }    the clip follows the song's tempo from its own (bpm), or
//       plays as recorded again (bpm: null); it keeps the same part of the recording, so its length in beats changes
import { beatToSec, clipSecs, hasTempoMap, secToBeat, warpBpm } from './music.js';

const BARS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const one = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, '');

export function tempoInName(name) {
  const m = /(?:^|[^\d.])(\d{2,3}(?:\.\d{1,2})?)[\s_-]*bpm|bpm[\s_-]*(\d{2,3}(?:\.\d{1,2})?)(?!\d)/i.exec(String(name || ''));
  const v = m ? Number(m[1] || m[2]) : NaN;
  return v >= 40 && v <= 300 ? v : null;
}

const apart = (a, b) => Math.min(...[0.5, 1, 2].map((k) => Math.abs(Math.log2((a * k) / b))));
export function barsOf(seconds, { bpb = 4, near = 120 } = {}) {
  return BARS.map((bars) => ({ bars, beats: bars * bpb, bpm: (bars * bpb * 60) / seconds }))
    .filter((x) => x.bpm >= 50 && x.bpm <= 220)
    // (of two an octave apart, the one nearer the tempo itself)
    .sort((a, b) => apart(a.bpm, near) - apart(b.bpm, near) || Math.abs(Math.log2(a.bpm / near)) - Math.abs(Math.log2(b.bpm / near)));
}
export function isLoop(seconds, bpm, bpb = 4) {
  const bars = (seconds * bpm) / 60 / bpb;
  return bars > 0.99 && Math.abs(bars - Math.round(bars)) < 0.01 * Math.max(1, Math.min(4, bars));
}

export function readLoop(seconds, { name = '', heard = null, song = 120, bpb = 4 } = {}) {
  const named = tempoInName(name);
  if (named) return isLoop(seconds, named, bpb) ? onBars(seconds, named, bpb, 'name') : { bpm: named, bars: null, from: 'name' };
  if (heard) {
    const best = barsOf(seconds, { bpb, near: heard }).filter((x) => apart(x.bpm, heard) < Math.log2(1.04));
    // (heard at half or double: the one nearer the song's tempo stretches least)
    best.sort((a, b) => Math.abs(Math.log2(a.bpm / song)) - Math.abs(Math.log2(b.bpm / song)));
    return best.length ? { bpm: r4(best[0].bpm), bars: best[0].bars, from: 'ear' } : { bpm: r4(heard), bars: null, from: 'ear' };
  }
  const x = barsOf(seconds, { bpb, near: song }).sort((a, b) => Math.abs(Math.log2(a.bpm / song)) - Math.abs(Math.log2(b.bpm / song)))[0];
  return x ? { bpm: r4(x.bpm), bars: x.bars, from: 'length' } : null;
}
// (a name rounds its tempo; the file's own length says it exactly)
function onBars(seconds, bpm, bpb, from) { const bars = Math.round((seconds * bpm) / 60 / bpb); return { bpm: r4((bars * bpb * 60) / seconds), bars, from }; }

export function rides(p, clip) {
  if (!hasTempoMap(p) || !p.tempoMap.clip || warpBpm(clip)) return false;
  if (clip.id === p.tempoMap.clip) return true;
  for (const t of p.tracks) for (const c of t.clips) if (c.id === p.tempoMap.clip) return Math.abs((beatToSec(p, clip.start) - (clip.offset || 0)) - (beatToSec(p, c.start) - (c.offset || 0))) < 0.002;
  return false;
}

export function planFollow(p, { track, clip, bpm = null }) {
  const t = p.tracks.find((x) => x.id === track), c = t?.clips.find((x) => x.id === clip);
  if (!t || !c) throw new Error('that clip is gone');
  if (c.kind !== 'audio') throw new Error('notes follow the song’s tempo already');
  if (rides(p, c)) throw new Error('The grid follows this recording, so it is in time already.');
  if (bpm != null && !(bpm >= 20 && bpm <= 400)) throw new Error('a tempo is 20 to 400 BPM');
  const secs = clipSecs(p, c, c.length, c.start);
  let length = bpm ? (secs * bpm) / 60 : secToBeat(p, beatToSec(p, c.start) + secs) - c.start;
  if (bpm && Math.abs(length - Math.round(length)) < 0.02) length = Math.round(length);
  length = Math.max(0.25, r4(length));
  const patch = { warp: bpm ? { bpm } : null, ...(Math.abs(length - c.length) > 1e-6 ? { length } : {}), ...(c.tail ? { tail: r4((c.tail * length) / c.length) } : {}) };
  const name = c.name || t.name, tempo = hasTempoMap(p) ? 'the grid' : `${one(p.tempo)} BPM`;
  return { ops: [{ type: 'clip.set', track, clip, patch }], length, summary: bpm ? `${name} follows ${tempo}, stretched from its own ${one(bpm)}.` : `${name} plays as it was recorded.` };
}
