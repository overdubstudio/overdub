// @ts-check
// Time-stretching: a recording played longer or shorter with its pitch kept, for an audio clip that follows the song's
// tempo (clip.warp; core/music.js warpPoints says where each moment of the recording goes). Pure JS, zero dependencies,
// deterministic (no Math.random, fixed order), so the studio's Worker and the Node render make the same samples.
//
//   stretch({ sr, channels }, points, { length? }) -> [Float32Array, ...]
//     channels: Float32Arrays; points: [[out s, source s], ...] rising in both, straight lines between (and on past the
//     ends at the first and last slope); the output runs from 0 to the last point's out time, or `length` samples.
//     Every line at a slope of 1 is a plain copy, sample for sample.
//
// How (Driedger, Müller, Ewert 2014, "Improving time-scale modification of music signals using harmonic-percussive
// separation"): the sound is split into what rings (level along time) and what hits (level along frequency) by median
// filters over a spectrogram; the two add up to the original exactly.
//   - What rings goes through a phase vocoder with the phases locked round each peak (Laroche and Dolson 1999). Each
//     frame is read twice, a hop apart, so a peak's phase moves by what the recording's did over that hop, and no
//     frequency has to be guessed. One turn is found from every channel together and given to all of them, so the
//     stereo picture stays.
//     A peak that jumps up is a new sound and starts with the recording's own phase.
//   - What hits is copied in short windows.
//   - Overlapping frames of a dense or noisy sound no longer agree and cancel in part (up to 3 dB of a distorted
//     guitar): what each band lost is measured against the recording's own frames and given back (refill, copyHits).
//   - Round each onset both run at the recording's own speed (RIGID), so an attack is neither smeared nor heard twice;
//     the time is made up between the hits.
import { dsin, dcos } from '../kernel/convolve.js';

const RIGID = [0.045, 0.06];   // seconds before and after an onset that are never stretched, where the hits leave room
const RISE = 16;                // a peak this much stronger (power) than a hop before is a new sound: it starts afresh
const GAP = 0.05;               // onsets closer than this are one
const pow2 = (x) => 1 << Math.max(5, Math.round(Math.log2(x)));
const windows = new Map();
function hann(n) {
  let w = windows.get(n);
  if (!w) { w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * dcos((2 * Math.PI * i) / n); windows.set(n, w); }
  return w;
}

// A complex FFT in place (radix 2), its twiddles from the sine series of kernel/convolve.js: the same doubles on every
// engine, as the rest of this file is + - * / and sqrt.
const plans = new Map();
function planOf(n) {
  let p = plans.get(n);
  if (p) return p;
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), swaps = [];
  for (let i = 0; i < n / 2; i++) { cos[i] = dcos((2 * Math.PI * i) / n); sin[i] = -dsin((2 * Math.PI * i) / n); }
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) swaps.push(i, j); }
  p = { cos, sin, swaps: Uint32Array.from(swaps) };
  plans.set(n, p);
  return p;
}
/** @param {Float64Array} re @param {Float64Array} im */
function fft(re, im) {
  const n = re.length, { cos, sin, swaps } = planOf(n);
  for (let s = 0; s < swaps.length; s += 2) { const i = swaps[s], j = swaps[s + 1]; let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  for (let i = 0; i < n; i += 4) {
    const ar = re[i] + re[i + 1], ai = im[i] + im[i + 1], br = re[i] - re[i + 1], bi = im[i] - im[i + 1];
    const cr = re[i + 2] + re[i + 3], ci = im[i + 2] + im[i + 3], dr = re[i + 2] - re[i + 3], di = im[i + 2] - im[i + 3];
    re[i] = ar + cr; im[i] = ai + ci; re[i + 2] = ar - cr; im[i + 2] = ai - ci;
    re[i + 1] = br + di; im[i + 1] = bi - dr; re[i + 3] = br - di; im[i + 3] = bi + dr;
  }
  for (let half = 4; half < n; half <<= 1) {
    const step = n / (2 * half);
    for (let i = 0; i < n; i += 2 * half) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, c = cos[k], d = sin[k];
        const xr = re[b] * c - im[b] * d, xi = re[b] * d + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

// a piecewise-linear map through points, as a function (from: 0 out -> source, 1 source -> out)
function lineOf(points, from = 0) {
  const to = 1 - from, n = points.length;
  let i = 0;
  return (x) => {
    if (x < points[i][from]) i = 0;
    while (i < n - 2 && x >= points[i + 1][from]) i++;
    const a = points[i], b = points[i + 1];
    return a[to] + ((x - a[from]) * (b[to] - a[to])) / (b[from] - a[from]);
  };
}

/** @param {Float64Array} x @param {number} at @param {Float64Array} w @param {Float64Array} out */
function frame(x, at, w, out) {
  const n = w.length, len = x.length;
  for (let i = 0; i < n; i++) { const k = at + i; out[i] = k >= 0 && k < len ? x[k] * w[i] : 0; }
}
function inverse(re, im) {
  // (the inverse of fft(re, im) is the forward one with the parts swapped, over n)
  fft(im, re);
  const g = 1 / re.length;
  for (let i = 0; i < re.length; i++) { re[i] *= g; im[i] *= g; }
}

// a window of the last `size` values with its median kept sorted
function slidingMedian(size) {
  const s = new Float64Array(size);
  let n = 0;
  const at = (v) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] < v) lo = m + 1; else hi = m; } return lo; };
  return {
    clear() { n = 0; },
    add(v) { const i = at(v); for (let j = n; j > i; j--) s[j] = s[j - 1]; s[i] = v; n++; },
    drop(v) { const i = at(v); n--; for (let j = i; j < n; j++) s[j] = s[j + 1]; },
    get mid() { return n ? s[n >> 1] : 0; },
  };
}

// What rings: { harmonic: [Float64Array] }, the rest of x is what hits.
function ringing(xs, sr) {
  const N = pow2(sr * 0.085), H = N / 4, nb = N / 2 + 1, len = xs[0].length;
  const w = hann(N), frames = Math.ceil((len + N) / H) + 1, first = -N / 2;
  const L = 2 * Math.round((0.2 * sr) / H / 2) + 1, half = L >> 1;           // 0.2 s along time
  const F = 2 * Math.round((250 * N) / sr) + 1, fh = F >> 1;                 // 500 Hz along frequency
  const re = new Float64Array(N), im = new Float64Array(N);
  const out = xs.map(() => new Float64Array(len)), norm = new Float64Array(len);
  // (a ring of the last L frames: their spectra, two channels to one FFT, and their levels)
  const ring = Array.from({ length: L }, () => ({ re: new Float64Array(N), im: new Float64Array(N), mag: new Float32Array(nb), f: -1 }));
  const meds = Array.from({ length: nb }, () => slidingMedian(L + 1)), fm = slidingMedian(F + 1);
  const mask = new Float64Array(nb), two = xs.length > 1;
  const load = (f) => {
    const r = ring[f % L];
    if (r.f >= 0) for (let k = 0; k < nb; k++) meds[k].drop(r.mag[k]);
    r.f = f;
    if (f >= frames) { r.mag.fill(0); r.re.fill(0); r.im.fill(0); } else {
      frame(xs[0], first + f * H, w, r.re);
      if (two) frame(xs[1], first + f * H, w, r.im); else r.im.fill(0);
      fft(r.re, r.im);
      for (let k = 0; k < nb; k++) {
        const m = (N - k) % N, a = r.re[k], b = r.im[k], c = r.re[m], d = r.im[m];
        r.mag[k] = Math.sqrt((a * a + b * b + c * c + d * d) / 2);            // both channels' power
      }
    }
    for (let k = 0; k < nb; k++) meds[k].add(r.mag[k]);
  };
  for (let f = 0; f < half; f++) load(f);
  for (let f = 0; f < frames; f++) {
    load(f + half);
    const r = ring[f % L];
    fm.clear();
    for (let k = 0; k < Math.min(fh, nb); k++) fm.add(r.mag[k]);
    for (let k = 0; k < nb; k++) {
      if (k + fh < nb) fm.add(r.mag[k + fh]);
      if (k - fh - 1 >= 0) fm.drop(r.mag[k - fh - 1]);
      const h = meds[k].mid, p = fm.mid, hh = h * h, pp = p * p;
      mask[k] = hh + pp > 0 ? hh / (hh + pp) : 0;
    }
    for (let k = 0; k < N; k++) { const g = mask[k < nb ? k : N - k]; re[k] = r.re[k] * g; im[k] = r.im[k] * g; }
    inverse(re, im);
    const s0 = first + f * H, a = Math.max(0, -s0), b = Math.min(N, len - s0);
    for (let i = a; i < b; i++) { out[0][s0 + i] += re[i] * w[i]; if (two) out[1][s0 + i] += im[i] * w[i]; norm[s0 + i] += w[i] * w[i]; }
  }
  for (const o of out) for (let i = 0; i < len; i++) o[i] /= norm[i] > 1e-6 ? norm[i] : 1;
  return out;
}

// The phase vocoder: xs (1 or 2 channels) read along src(out s), n samples out.
function vocode(xs, sr, src, n) {
  const N = pow2(sr * 0.085), H = N / 4, nb = N / 2 + 1, w = hann(N), two = xs.length > 1;
  const out = xs.map(() => new Float64Array(n)), norm = new Float64Array(n);
  const Ar = new Float64Array(N), Ai = new Float64Array(N), Br = new Float64Array(N), Bi = new Float64Array(N);
  const Yr = new Float64Array(N), Yi = new Float64Array(N), mag = new Float64Array(nb);
  const peaks = new Int32Array(nb);
  const from = -N / 2;
  let started = false;
  for (let f = 0; from + f * H < n; f++) {
    const at = from + f * H, a = Math.round(src((at + N / 2) / sr) * sr) - N / 2;
    frame(xs[0], a, w, Ar); if (two) frame(xs[1], a, w, Ai); else Ai.fill(0);
    fft(Ar, Ai);
    if (!started) { Yr.set(Ar); Yi.set(Ai); started = true; } else {
      frame(xs[0], a - H, w, Br); if (two) frame(xs[1], a - H, w, Bi); else Bi.fill(0);
      fft(Br, Bi);
      for (let k = 0; k < nb; k++) { const m = (N - k) % N; mag[k] = Ar[k] * Ar[k] + Ai[k] * Ai[k] + Ar[m] * Ar[m] + Ai[m] * Ai[m]; }
      let np = 0;
      for (let k = 0; k < nb; k++) {
        const v = mag[k];
        if (v > 0 && (k < 1 || v > mag[k - 1]) && (k < 2 || v > mag[k - 2]) && (k + 1 >= nb || v >= mag[k + 1]) && (k + 2 >= nb || v >= mag[k + 2])) peaks[np++] = k;
      }
      let k = 0;
      for (let q = 0; q < np; q++) {
        const p = peaks[q], m = (N - p) % N;
        // the turn at the peak: last frame's output against the recording a hop before this frame, both channels (the
        // packed spectrum's bin p holds L + iR at +p; bin N - p its mirror, which turns the other way)
        let cr = Yr[p] * Br[p] + Yi[p] * Bi[p] + Yr[m] * Br[m] + Yi[m] * Bi[m];
        let ci = Yi[p] * Br[p] - Yr[p] * Bi[p] - (Yi[m] * Br[m] - Yr[m] * Bi[m]);
        const g = Math.sqrt(cr * cr + ci * ci);
        const was = Br[p] * Br[p] + Bi[p] * Bi[p] + Br[m] * Br[m] + Bi[m] * Bi[m];
        if (g > 1e-18 && mag[p] < RISE * was) { cr /= g; ci /= g; } else { cr = 1; ci = 0; }
        // up to the quietest bin before the next peak
        let end = nb;
        if (q + 1 < np) { let lo = Infinity; end = p + 1; for (let j = p + 1; j < peaks[q + 1]; j++) if (mag[j] < lo) { lo = mag[j]; end = j; } }
        for (; k < end; k++) {
          const j = (N - k) % N, xr = Ar[k], xi = Ai[k], zr = Ar[j], zi = Ai[j];
          if (j === k) { Yr[k] = xr; Yi[k] = xi; continue; }                  // (DC and the top have no phase to turn)
          Yr[k] = xr * cr - xi * ci; Yi[k] = xr * ci + xi * cr;
          Yr[j] = zr * cr + zi * ci; Yi[j] = zi * cr - zr * ci;
        }
      }
      for (; k < nb; k++) { const j = (N - k) % N; Yr[k] = Ar[k]; Yi[k] = Ai[k]; Yr[j] = Ar[j]; Yi[j] = Ai[j]; }
    }
    Br.set(Yr); Bi.set(Yi);
    inverse(Br, Bi);
    const s = Math.max(0, -at), e = Math.min(N, n - at);
    for (let i = s; i < e; i++) { out[0][at + i] += Br[i] * w[i]; if (two) out[1][at + i] += Bi[i] * w[i]; norm[at + i] += w[i] * w[i]; }
  }
  for (const o of out) for (let i = 0; i < n; i++) o[i] /= norm[i] > 1e-6 ? norm[i] : 1;
  return out;
}

// What the vocoder lost to frames that disagree, given back band by band: each frame of `out` against the frame of the
// recording it was read from. Held to MAKE_UP, so a held note, which loses nothing, is left as it is.
const MAKE_UP = 1.5;
function refill(xs, out, sr, src, n) {
  const N = pow2(sr * 0.085), H = N / 4, nb = N / 2 + 1, w = hann(N), two = xs.length > 1, from = -N / 2;
  const Ar = new Float64Array(N), Ai = new Float64Array(N), Br = new Float64Array(N), Bi = new Float64Array(N);
  // bands a third of an octave or 200 Hz wide, whichever is wider
  const edge = [1];
  while (edge[edge.length - 1] < nb) { const e = edge[edge.length - 1]; edge.push(Math.min(nb, e + Math.max(Math.round((200 * N) / sr), Math.round(e * 0.26)))); }
  const nB = edge.length - 1, gain = new Float64Array(nB).fill(1), g = new Float64Array(nb).fill(1);
  const back = out.map(() => new Float64Array(n)), norm = new Float64Array(n);
  for (let f = 0; from + f * H < n; f++) {
    const at = from + f * H, a = Math.round(src((at + N / 2) / sr) * sr) - N / 2;
    frame(xs[0], a, w, Ar); if (two) frame(xs[1], a, w, Ai); else Ai.fill(0);
    frame(out[0], at, w, Br); if (two) frame(out[1], at, w, Bi); else Bi.fill(0);
    fft(Ar, Ai); fft(Br, Bi);
    // (a frame over either end has no full frame to be measured by: it keeps the last gains)
    if (at >= 0 && at + N <= n) for (let b = 0; b < nB; b++) {
      let ps = 0, po = 0;
      for (let k = edge[b]; k < edge[b + 1]; k++) { const m = (N - k) % N; ps += Ar[k] * Ar[k] + Ai[k] * Ai[k] + Ar[m] * Ar[m] + Ai[m] * Ai[m]; po += Br[k] * Br[k] + Bi[k] * Bi[k] + Br[m] * Br[m] + Bi[m] * Bi[m]; }
      const want = po > 1e-12 ? Math.min(MAKE_UP, Math.max(1, Math.sqrt(ps / po))) : 1;
      gain[b] += (want - gain[b]) * 0.5;
    }
    // (straight between the bands' middles)
    for (let b = 0, k = 0; k < nb; k++) {
      while (b < nB - 1 && k >= (edge[b + 1] + edge[b + 2]) / 2) b++;
      const c0 = (edge[b] + edge[b + 1]) / 2, c1 = b < nB - 1 ? (edge[b + 1] + edge[b + 2]) / 2 : c0;
      g[k] = c1 > c0 && k > c0 ? gain[b] + ((gain[b + 1] - gain[b]) * (k - c0)) / (c1 - c0) : gain[b];
    }
    for (let k = 0; k < N; k++) { const v = g[k < nb ? k : N - k]; Br[k] *= v; Bi[k] *= v; }
    inverse(Br, Bi);
    const s = Math.max(0, -at), e = Math.min(N, n - at);
    for (let i = s; i < e; i++) { back[0][at + i] += Br[i] * w[i]; if (two) back[1][at + i] += Bi[i] * w[i]; norm[at + i] += w[i] * w[i]; }
  }
  for (const o of back) for (let i = 0; i < n; i++) o[i] /= norm[i] > 1e-6 ? norm[i] : 1;
  return back;
}

// Where the hits are, in seconds: a jump in the level of what hits (2 ms steps), well over the level round it.
export function onsetsOf(xs, sr) {
  const hop = Math.max(1, Math.round(sr * 0.002)), n = Math.floor(xs[0].length / hop), e = new Float64Array(n);
  let top = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const x of xs) for (let j = i * hop; j < (i + 1) * hop; j++) s += x[j] * x[j];
    e[i] = s / (hop * xs.length);
    if (e[i] > top) top = e[i];
  }
  const out = [];
  if (!(top > 1e-10)) return out;
  const near = Math.round(GAP / 0.002);
  for (let i = 0; i < n; i++) {
    let was = 0;
    const a = Math.max(0, i - 12);
    for (let j = a; j < i; j++) was += e[j];
    was /= Math.max(1, i - a);
    const now = (e[i] + (e[i + 1] || 0)) / 2;
    if (now < top * 1e-3 || now < was * 6) continue;
    // (what was noticed may be the split smearing a hit a little early: the attack is where the level climbs most)
    let at = i, most = -1;
    for (let j = Math.max(1, i - 6); j <= Math.min(n - 1, i + near); j++) if (e[j] - e[j - 1] > most) { most = e[j] - e[j - 1]; at = j; }
    const t = (at * hop) / sr;
    if (out.length && t - out[out.length - 1] < near * 0.002) continue;
    out.push(t);
  }
  return out;
}

// The map with the recording's own speed kept round each onset.
function rigidMap(points, onsets, sr) {
  const back = lineOf(points, 1), fwd = lineOf(points, 0), o0 = points[0][0], o1 = points[points.length - 1][0];
  const hits = onsets.map((s) => ({ s, o: back(s) })).filter((h) => h.o > o0 && h.o < o1);
  const out = [[o0, fwd(o0)]];
  const push = (o, s) => { const l = out[out.length - 1]; if (o - l[0] > 1e-4 && s - l[1] > 1e-4) out.push([o, s]); };
  let k = 0;
  const knees = (upTo) => { for (; k < points.length && points[k][0] < upTo; k++) if (points[k][0] > o0) push(points[k][0], points[k][1]); };
  hits.forEach((h, i) => {
    const prev = hits[i - 1], next = hits[i + 1];
    const room = (a, b) => (b ? Math.abs(Math.min(Math.abs(b.o - a.o), Math.abs(b.s - a.s))) : Infinity);
    const pre = Math.min(RIGID[0], room(h, prev) * 0.3, (h.o - o0) * 0.5), post = Math.min(RIGID[1], room(h, next) * 0.5, (o1 - h.o) * 0.5);
    // (both edges on one whole-sample shift, so the copy between them is exact)
    const shift = Math.round((h.s - h.o) * sr) / sr;
    knees(h.o - pre);
    push(h.o - pre, h.o - pre + shift);
    while (k < points.length && points[k][0] <= h.o + post) k++;
    push(h.o + post, h.o + post + shift);
  });
  knees(o1);
  push(o1, fwd(o1));
  if (out.length < 2) out.push([o1, fwd(o1)]);
  return out;
}

// What hits, copied in 12 ms windows along the rigid map.
function copyHits(xs, sr, points, n) {
  const N = pow2(sr * 0.012), H = N / 2, w = hann(N), src = lineOf(points, 0);
  const out = xs.map(() => new Float64Array(n));
  for (let at = -H; at < n; at += H) {
    const a = Math.round(src((at + H) / sr) * sr) - H;
    xs.forEach((x, c) => { for (let i = Math.max(0, -at); i < Math.min(N, n - at); i++) { const k = a + i; if (k >= 0 && k < x.length) out[c][at + i] += x[k] * w[i]; } });
  }
  // (two windows of noise from different places add up short: each gets back what it lost)
  const gains = [];
  for (let at = -H; at < n; at += H) {
    const a = Math.round(src((at + H) / sr) * sr) - H;
    let ps = 0, po = 0;
    xs.forEach((x, c) => { for (let i = Math.max(0, -at); i < Math.min(N, n - at); i++) { const k = a + i, v = k >= 0 && k < x.length ? x[k] : 0, o = out[c][at + i]; ps += v * v * w[i]; po += o * o * w[i]; } });
    gains.push(po > 1e-12 ? Math.min(1.25, Math.max(1, Math.sqrt(ps / po))) : 1);
  }
  for (const o of out) for (let i = 0; i < n; i++) { const q = Math.floor(i / H), f = i / H - q; o[i] *= gains[q] * (1 - f) + (gains[q + 1] ?? gains[q]) * f; }
  return out;
}

/** @param {{ sr: number, channels: Float32Array[] }} input @param {number[][]} points @param {{ length?: number }} [opts] */
export function stretch({ sr, channels }, points, { length } = {}) {
  const end = points[points.length - 1][0], n = length ?? Math.max(1, Math.ceil(end * sr));
  // only the part of the recording the points reach, with room for the longest window either side
  const pad = Math.ceil(sr * 0.5), src = lineOf(points, 0);
  const lo = Math.max(0, Math.floor(src(0) * sr) - pad), hi = Math.min(channels[0].length, Math.ceil(src(n / sr) * sr) + pad);
  if (points.every((p, i) => !i || Math.abs(p[0] - points[i - 1][0] - (p[1] - points[i - 1][1])) < 0.25 / sr)) {
    const at = Math.round(src(0) * sr);
    return channels.map((x) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const k = at + i; if (k >= 0 && k < x.length) o[i] = x[k]; } return o; });
  }
  if (hi <= lo) return channels.map(() => new Float32Array(n));
  const moved = points.map(([o, s]) => [o, s - lo / sr]);
  const out = [];
  // (two channels at a time: a recording is mono or stereo)
  for (let c = 0; c < channels.length; c += 2) {
    const xs = channels.slice(c, c + 2).map((x) => Float64Array.from(x.subarray(lo, hi)));
    const rings = ringing(xs, sr), hits = xs.map((x, i) => x.map((v, j) => v - rings[i][j]));
    const map = rigidMap(moved, onsetsOf(hits, sr), sr);
    const src2 = lineOf(map, 0), a = vocode(rings, sr, src2, n), b = copyHits(hits, sr, map, n);
    a.forEach((x, k) => { for (let j = 0; j < n; j++) x[j] += b[k][j]; });
    // (the two together against the recording: what rang and what hit no longer agree with each other either)
    for (const x of refill(xs, a, sr, src2, n)) out.push(Float32Array.from(x));
  }
  return out;
}
