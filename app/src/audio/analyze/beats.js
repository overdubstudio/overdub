// Beats (spec 0014 R13): dynamic programming over the onset envelope (Ellis 2007), each step held to the local
// tempogram's period; each beat then moved onto the attack it sits on (the steepest rise in level within 35 ms, in
// 64-sample blocks), and the beats smoothed: a median over the intervals finds the odd one, and a line through two
// bars either side puts each beat where its neighbours say. Beats where there is no pulse (the tempogram's salience
// low, or the envelope at the beats too weak against the song's) are dropped: those spans are free.
//
//   trackBeats(env, fps, tg) -> frames (the raw path)
//   steadyBeats(frames, env, fps, tg) -> frames (fractional) | null: a record made to a click is one straight line. The
//     path above may slide onto the offbeat and back where the backbeat is louder; when one period and one phase fit
//     nearly as well as the free path did, all the way through, they are the beats
//   refineBeats(frames, x, sr, fps) -> times (s); straight: one line fitted through the attacks
//   smoothBeats(times) -> times
//   thirdsOf(times, env, fps) -> { on, thirds, half, lesser }   what sounds a third and two thirds into the beat, and half way
//   freeOf(times, env, fps, tg, end) -> { keep: [bool], free: [[t0, t1]] }
// Pure, Float64, fixed order.
import { periodAt, FREE_SALIENCE } from './tempo.js';

const TIGHT = 100;

export function trackBeats(env, fps, tg) {
  const n = env.length;
  if (n < 4) return [];
  // the local score: the envelope smoothed by a Gaussian a 32nd of the beat wide
  const sig = Math.max(1, tg.global.lag / 32), R = Math.ceil(3 * sig), g = new Float64Array(2 * R + 1);
  for (let k = -R; k <= R; k++) g[k + R] = Math.exp(-0.5 * (k / sig) * (k / sig));
  const local = new Float64Array(n);
  for (let f = 0; f < n; f++) { let s = 0; for (let k = -R; k <= R; k++) { const j = f + k; if (j >= 0 && j < n) s += env[j] * g[k + R]; } local[f] = s; }
  const C = new Float64Array(n), P = new Int32Array(n);
  for (let f = 0; f < n; f++) {
    const tau = periodAt(tg, f / fps), lo = f - Math.round(2 * tau), hi = f - Math.round(tau / 2);
    let best = -Infinity, bp = -1;
    for (let p = Math.max(0, lo); p <= hi; p++) {
      const l = Math.log((f - p) / tau), s = C[p] - TIGHT * l * l;
      if (s > best) { best = s; bp = p; }
    }
    if (bp >= 0 && best > 0) { C[f] = local[f] + best; P[f] = bp; } else { C[f] = local[f]; P[f] = -1; }
  }
  // the last beat: the last local peak of the cumulative score that reaches half the median peak
  const peaks = [];
  for (let f = 1; f < n - 1; f++) if (C[f] > C[f - 1] && C[f] >= C[f + 1]) peaks.push(f);
  if (!peaks.length) return [];
  const pv = peaks.map((f) => C[f]).sort((a, b) => a - b), med = pv[pv.length >> 1];
  let last = peaks[peaks.length - 1];
  for (let i = peaks.length - 1; i >= 0; i--) if (C[peaks[i]] >= 0.5 * med) { last = peaks[i]; break; }
  const out = [];
  for (let f = last; f >= 0; f = P[f]) out.push(f);
  out.reverse();
  // trailing and leading beats with nothing under them (the tail of the last chord, the silence before the first)
  const at = out.map((f) => local[f]).sort((a, b) => a - b), mid = at[at.length >> 1] || 0;
  let a = 0, b = out.length - 1;
  while (a < b && local[out[a]] < 0.15 * mid) a++;
  while (b > a && local[out[b]] < 0.15 * mid) b--;
  return out.slice(a, b + 1);
}

// how well the straight line must do against the free path: over the song, and in the worst quarter of its 16-beat parts
export const STEADY = 0.7, STEADY_PART = 0.45;

// Does the path leave the line for good? A song that changes speed, or stops for breath, near one end fits one line
// nearly all the way through: what tells it is that the path still finds attacks at that end and the line does not. The
// first and last 16 beats say so (at the start only where the path's attacks are as strong as the song's: offbeat hats
// before the band comes in are not another tempo). Between them the line may miss for as long as it likes, if it meets
// the attacks again after: a breakdown on the offbeats, with the beat where it was. If the misses wander all round the
// beat instead, that stretch ran at another speed.
const LEAVES = 0.4, LOUD = 0.7;
function leaves(frames, at, phase, lag, ref) {
  const n = frames.length, on = (f) => at[Math.round(phase + Math.round((f - phase) / lag) * lag)] || 0;
  const path = (i) => frames.slice(i, i + 16).reduce((s, f) => s + at[f], 0);
  const low = (i) => path(i) > 0 && frames.slice(i, i + 16).reduce((s, f) => s + on(f), 0) < LEAVES * path(i);
  if (low(n - 16) || (low(0) && path(0) > LOUD * 16 * ref)) return true;
  // how far each beat of a long miss (28 or more) is from the line, as turns of a circle: one that stays put adds up.
  // (Not its first and last six: the path slides over to the offbeat and back.)
  for (let i = 0; i + 16 <= n; i += 4) {
    const from = i;
    while (i + 16 <= n && low(i)) i += 4;
    if (i - from < 16) continue;
    let x = 0, y = 0;
    const part = frames.slice(from + 6, i + 6);
    for (const f of part) { const a = (2 * Math.PI * (f - phase)) / lag; x += Math.cos(a); y += Math.sin(a); }
    if (Math.hypot(x, y) < 0.5 * part.length) return true;
  }
  return false;
}

export function steadyBeats(frames, env, fps, tg) {
  const n = frames.length;
  if (n < 32) return null;
  const a = frames[0], b = frames[n - 1], at = new Float64Array(env.length);
  // (the envelope's peak a frame either side: a line is held to a beat's place, not to one frame)
  for (let f = 0; f < env.length; f++) at[f] = Math.max(env[f], env[f - 1] || 0, env[f + 1] || 0);
  const sum = (lag, p0) => { let s = 0, k = 0; for (let x = p0; x < b + lag / 2; x += lag) { s += at[Math.round(x)] || 0; k++; } return k ? s / k : 0; };
  let best = 0, lag = 0, phase = 0;
  const g = tg.global.lag, step = (g / (b - a)) * 1.5;
  for (let l = g * 0.985; l <= g * 1.015; l += step) for (let p = 0; p < l; p += 1.5) { const s = sum(l, a - l / 2 + p); if (s > best) { best = s; lag = l; phase = a - l / 2 + p; } }
  // (a finer look round the best one)
  const l0 = lag, p0 = phase;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { const l = l0 + (i * step) / 4, p = p0 + j / 2, s = sum(l, p); if (s > best) { best = s; lag = l; phase = p; } }
  while (phase < 0) phase += lag;
  const line = [];
  for (let x = phase; x < b + lag / 2; x += lag) line.push(x);
  const ref = frames.reduce((s, f) => s + at[f], 0) / n;
  if (best < STEADY * ref) return null;
  const parts = [];
  if (leaves(frames, at, phase, lag, ref)) return null;
  for (let i = 0; i + 16 <= line.length; i += 16) {
    let s = 0, r = 0, k = 0;
    for (let j = i; j < i + 16; j++) s += at[Math.round(line[j])] || 0;
    for (const f of frames) if (f >= line[i] - lag / 2 && f < line[i + 15] + lag / 2) { r += at[f]; k++; }
    if (k && r / k > 0.25 * ref) parts.push(s / 16 / (r / k));
  }
  parts.sort((x, y) => x - y);
  return parts.length && parts[parts.length >> 2] >= STEADY_PART ? line : null;
}

// Each beat onto its attack: the 64-sample block within ±35 ms whose level rises most over the 15 ms before it.
// A beat with no clear attack (under 6 dB) moves by the median of the others' moves.
export function refineBeats(frames, x, sr, fps, straight = false) {
  const B = 64, back = 5, reach = Math.round((0.035 * sr) / B);
  const moved = [], times = frames.map((f) => f / fps);
  const blockE = (s) => { let e = 0; for (let i = s; i < s + B; i++) { const v = i >= 0 && i < x.length ? x[i] : 0; e += v * v; } return e / B; };
  for (let i = 0; i < times.length; i++) {
    const c = Math.round(times[i] * sr);
    let best = 0, bt = null;
    for (let k = -reach; k <= reach; k++) {
      const s = c + k * B, e = blockE(s);
      let pre = 0;
      for (let j = 1; j <= back; j++) pre += blockE(s - j * B);
      pre /= back;
      const rise = 10 * Math.log10((e + 1e-10) / (pre + 1e-10));
      if (rise > best) { best = rise; bt = s / sr; }
    }
    if (bt != null && best >= 6) { moved.push(bt - times[i]); times[i] = bt; } else times[i] = NaN;
  }
  const ms = moved.slice().sort((a, b) => a - b), shift = ms.length ? ms[ms.length >> 1] : 0;
  if (straight) {
    // one line through the attacks (those within 20 ms of it), so the period is right to the last bar
    let icpt = frames[0] / fps + shift, slope = (frames[frames.length - 1] - frames[0]) / fps / (frames.length - 1);
    for (let pass = 0; pass < 3; pass++) {
      let k = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i < times.length; i++) {
        if (Number.isNaN(times[i]) || Math.abs(times[i] - (icpt + slope * i)) > 0.02) continue;
        k++; sx += i; sy += times[i]; sxx += i * i; sxy += i * times[i];
      }
      const den = k * sxx - sx * sx;
      if (k < 16 || k < times.length / 6 || den < 1e-9) break;
      slope = (k * sxy - sx * sy) / den; icpt = (sy - slope * sx) / k;
    }
    return times.map((_, i) => icpt + slope * i);
  }
  return times.map((t, i) => (Number.isNaN(t) ? frames[i] / fps + shift : t));
}

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

// A median over the intervals (5 wide) marks the odd beat (an interval more than a quarter off); a line through the
// beats two bars (8 beats) either side, odd ones left out, puts each beat where its neighbours say. Runs split where
// an interval is far out of line (a missed or doubled beat) and are fitted apart.
export function smoothBeats(times) {
  const n = times.length;
  if (n < 5) return times.slice();
  const d = [];
  for (let i = 1; i < n; i++) d.push(times[i] - times[i - 1]);
  const md = d.map((_, i) => median(d.slice(Math.max(0, i - 2), Math.min(d.length, i + 3))));
  const odd = new Array(n).fill(false);
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i] - md[i]) > 0.25 * md[i]) { odd[i] = true; odd[i + 1] = true; }
  // runs: a break where an interval is far from the median (a skipped or doubled beat)
  const run = new Int32Array(n);
  for (let i = 1; i < n; i++) run[i] = run[i - 1] + (Math.abs(d[i - 1] - md[i - 1]) > 0.4 * md[i - 1] ? 1 : 0);
  const out = times.slice();
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0, k = 0;
    for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) {
      if (run[j] !== run[i] || odd[j]) continue;
      const xj = j - i;
      sx += xj; sy += times[j]; sxx += xj * xj; sxy += xj * times[j]; k++;
    }
    if (k < 4) continue;
    const den = k * sxx - sx * sx;
    if (Math.abs(den) < 1e-12) continue;
    const slope = (k * sxy - sx * sy) / den, icpt = (sy - slope * sx) / k;
    out[i] = icpt;
  }
  return out;
}

// Between the beats: the onset strength at a third and two thirds of the beat (thirds: the two together; lesser: the
// quieter of them, small in a shuffle, which leaves the first out) against half way. A beat in threes has next to
// nothing at the half.
export function thirdsOf(times, env, fps) {
  const near = (t) => { const f = Math.round(t * fps); return Math.max(env[f - 1] || 0, env[f] || 0, env[f + 1] || 0); };
  let o = 0, a = 0, b = 0, h = 0, k = 0;
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    if (d > 1.5) continue;
    o += near(times[i - 1]); a += near(times[i - 1] + d / 3); b += near(times[i - 1] + (2 * d) / 3); h += near(times[i - 1] + d / 2); k++;
  }
  k = Math.max(1, k);
  return { on: o / k, thirds: (a + b) / 2 / k, half: h / k, lesser: Math.min(a, b) / k };
}

// Free time: where the tempogram's salience is under FREE_SALIENCE, or the envelope at the beats (±2 beats) is under a
// quarter of its median at the beats. Returns which beats to keep and the free spans (s) between kept beats.
export function freeOf(times, env, fps, tg, end) {
  const n = times.length;
  const val = times.map((t) => { const f = Math.round(t * fps); let m = 0; for (let k = -2; k <= 2; k++) { const j = f + k; if (j >= 0 && j < env.length) m = Math.max(m, env[j]); } return m; });
  const mid = median(val);
  const sal = (t) => {
    const ws = tg.windows;
    if (!ws.length) return 1;
    let lo = 0;
    while (lo < ws.length - 1 && ws[lo + 1].t <= t) lo++;
    const a = ws[lo], b = ws[Math.min(ws.length - 1, lo + 1)];
    if (b === a || t <= a.t) return a.salience;
    return a.salience + ((b.salience - a.salience) * (t - a.t)) / (b.t - a.t);
  };
  const keep = times.map((t, i) => {
    let s = 0, k = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { s += val[j]; k++; }
    const clear = s / k >= 0.25 * mid;
    return clear && sal(t) >= FREE_SALIENCE;
  });
  // a lone kept beat inside free time, or a lone dropped one inside a pulse, follows its neighbours
  for (let i = 1; i < n - 1; i++) if (keep[i - 1] === keep[i + 1] && keep[i] !== keep[i - 1]) keep[i] = keep[i - 1];
  const free = [];
  let i = 0;
  while (i < n) {
    if (keep[i]) { i++; continue; }
    let j = i;
    while (j < n && !keep[j]) j++;
    const t0 = i > 0 ? times[i - 1] : 0, t1 = j < n ? times[j] : end;
    free.push([t0, t1]);
    i = j;
  }
  // (a song whose pulse starts well after its first second: the silence or the singing before it is free too)
  if (n > 1 && keep[0] && times[0] > 4 * (times[1] - times[0])) free.unshift([0, times[0]]);
  return { keep, free };
}
