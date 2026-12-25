// Which pulse is the beat. The tempogram's strongest period is often the dotted one (three against two) or half or twice
// the beat, and its onsets alone can't say so. What can is the bar: counted at the right tempo, the accents and the
// harmony fall into the same place bar after bar; counted at two thirds of it, they drift round and average out. So the
// likely tempos are each tracked and folded into bars (downbeats.js), and the best on three counts wins: how plainly
// the bar repeats, how strong the pulse is, and how near a walking tempo it runs. The tempogram's own choice starts
// ahead, so a near tie leaves it. (The weights are round numbers set by hand; on real songs their neighbours do as well.)
//
//   pulseOf(env, fps, tg, { bands, chroma }) -> { tg (at the tempo chosen), frames (the raw path at it: beats.js) }
// Pure, Float64, fixed order.
import { trackBeats } from './beats.js';
import { downbeatsOf } from './downbeats.js';

const TIMES = [1, 1 / 2, 2, 2 / 3, 3 / 2, 3 / 4, 4 / 3, 1 / 3, 3];
const LO = 48, HI = 215, WALK = 115;
const BAR = 0.8, TOP = 4, PULSE = 3, FAR = 3, STAY = 0.6;
// three beats where the tempogram had two, in the same bar: 3/4 and 6/8 fold alike, so it has to be plainly better
const SAME_BAR = 1;

export function pulseOf(env, fps, tg, ctx) {
  const all = TIMES.map((k) => {
    const lag = tg.global.lag * k, bpm = tg.global.bpm / k, oct = Math.log2(bpm / WALK);
    const pulse = Math.max(tg.strength(lag * 0.99), tg.strength(lag), tg.strength(lag * 1.01));
    return { k, bpm, score: PULSE * pulse - FAR * oct * oct + (k === 1 ? STAY : 0) };
  }).filter((c) => c.k === 1 || (c.bpm >= LO && c.bpm <= HI));
  // (the tempogram's own first, then the likeliest: one that couldn't win with the plainest bar isn't tracked)
  all.sort((a, b) => Number(b.k === 1) - Number(a.k === 1) || b.score - a.score || a.k - b.k);
  let best = null;
  for (const c of all) {
    if (best && c.score + BAR * TOP <= best.score) continue;
    const t = c.k === 1 ? tg : tg.at(c.k), frames = trackBeats(env, fps, t);
    if (!best) best = { tg: t, frames, score: -Infinity };
    if (frames.length < 16) continue;
    const { scores } = downbeatsOf(frames.map((f) => f / fps), { ...ctx, fps }), three = Math.max(...scores[3]), four = Math.max(...scores[4]);
    const score = c.score + BAR * Math.min(TOP, Math.max(three, four)) - (c.k === 2 / 3 && three > four ? SAME_BAR : 0);
    if (score > best.score) best = { tg: t, frames, score };
  }
  return best;
}
