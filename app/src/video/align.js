// Where a take's recording sits in its footage, heard rather than guessed. The camera records the picked input as the
// footage's own sound (input/camera.js taps it, the same signal the recorder keeps), so the take's audio is in the
// footage's audio somewhere near where the clocks put it; this finds it to the sample: a coarse search over the two
// loudness envelopes (1 kHz) round the clocks' guess, then the raw samples round that. Pure, no browser: the unit
// test runs it in Node.
//
//   envelope(x, sr, rate = 1000) -> Float32Array      the mean of |x| in each 1/rate s block
//   align(ref, probe, sr, { guess = 0, span = 0.75, min = 0.5 }) -> { at, score, heard, coarse }
//     ref: the take's recording (Float32Array), probe: the footage's sound at the same rate. at: the seconds into the
//     probe where ref's first sample is (probe[at * sr + i] ≈ ref[i]); guess: the clocks' at, searched ± span seconds;
//     score: the normalised correlation at the match (0..1, raw samples); heard: score >= min. A take with nothing in
//     it (or footage without its sound) gives { at: guess, score: 0, heard: false }: the clocks' word stands.

const loudest = (e, w) => {
  // the start of the w-long window of e with the most in it
  if (e.length <= w) return 0;
  let s = 0;
  for (let i = 0; i < w; i++) s += e[i];
  let best = s, at = 0;
  for (let i = w; i < e.length; i++) {
    s += e[i] - e[i - w];
    if (s > best) { best = s; at = i - w + 1; }
  }
  return at;
};

export function envelope(x, sr, rate = 1000) {
  const n = Math.max(1, Math.round(sr / rate)), m = Math.floor(x.length / n), out = new Float32Array(m);
  for (let k = 0, i = 0; k < m; k++) {
    let s = 0;
    for (let j = 0; j < n; j++, i++) s += Math.abs(x[i]);
    out[k] = s / n;
  }
  return out;
}

// the normalised correlation of a[a0 .. a0+w) with b[a0+lag ..) (means taken out), over the part of that window both
// have; 0 when they share less than `least` of it
function ncc(a, a0, b, lag, w, least = 0.5) {
  const i0 = Math.max(a0, -lag, 0), i1 = Math.min(a0 + w, a.length, b.length - lag);
  const n = i1 - i0;
  if (n < Math.max(2, w * least)) return 0;
  let ma = 0, mb = 0;
  for (let i = i0; i < i1; i++) { ma += a[i]; mb += b[i + lag]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = i0; i < i1; i++) { const x = a[i] - ma, y = b[i + lag] - mb; sab += x * y; saa += x * x; sbb += y * y; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

export function align(ref, probe, sr, { guess = 0, span = 0.75, min = 0.5 } = {}) {
  const none = { at: guess, score: 0, heard: false, coarse: null };
  if (!ref?.length || !probe?.length || !(sr > 0)) return none;
  // coarse: the envelopes, over the loudest 20 s of the take, every millisecond of lag in guess ± span
  const RATE = 1000, er = envelope(ref, sr, RATE), ep = envelope(probe, sr, RATE);
  const w = Math.min(er.length, 20 * RATE);
  if (w < 50) return none;
  const r0 = loudest(er, w);
  let peak = 0;
  for (let i = r0; i < r0 + w; i++) if (er[i] > peak) peak = er[i];
  if (peak < 1e-4) return none;   // (nothing in the take to hear: under -80 dBFS throughout)
  const g = Math.round(guess * RATE), s = Math.round(span * RATE);
  let best = -2, lag = g;
  for (let L = g - s; L <= g + s; L++) {
    const c = ncc(er, r0, ep, L, w);
    if (c > best) { best = c; lag = L; }
  }
  if (best <= 0) return none;
  // fine: the raw samples, over the loudest second of that window, every sample within 3 ms of the coarse lag
  const n = Math.round(sr / RATE), fw = Math.min(sr, w * n);
  const e0 = r0 + loudest(er.subarray(r0, r0 + w), Math.min(w, Math.round(fw / n)));
  const f0 = Math.min(ref.length - fw, Math.max(0, e0 * n));
  const c0 = lag * n, fs = Math.round(0.003 * sr);
  let fbest = -2, flag = c0;
  for (let L = c0 - fs; L <= c0 + fs; L++) {
    const c = ncc(ref, f0, probe, L, fw);
    if (c > fbest) { fbest = c; flag = L; }
  }
  const score = Math.max(0, Math.min(1, fbest));
  return { at: flag / sr, score: Math.round(score * 1000) / 1000, heard: score >= min, coarse: { at: lag / RATE, score: Math.round(best * 1000) / 1000 } };
}
