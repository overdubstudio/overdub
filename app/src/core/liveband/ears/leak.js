// The band in the microphone [core]: the host hands over what it sent to the speakers, and this takes out of the
// microphone what of it came back. Everything is at the ears' own rate (about 12 kHz).
//   createLeak(fs) -> { step(mic, ref) -> the microphone without the band, last (its guess at the band),
//     report() -> { delay (s), on, sure 0..1 (how much it has heard) } }
//   How. Twice or three times a second it compares two thirds of a second of both: where they line up is the delay
//   (speakers, air, buffers: up to a third of a second), and the average of one against the other, bin by bin, is the
//   path between them (a Wiener estimate over the last ten seconds or so). The player is in the microphone too, but their
//   phase has nothing to do with the band's, so it averages out: there is no step size to diverge when both play at once.
//   The path becomes a filter an eighth of a second long, used only while what it predicts really is in the microphone
//   (headphones: it isn't).
// What it can't take out: a speaker's own distortion, the room after that eighth of a second, and the first seconds.
import { fft } from '../../../input/pitch.js';

export function createLeak(fs) {
  const N = 8192, HOP = Math.round(fs * 0.36), L = Math.round(fs * 0.128), PRE = Math.round(fs * 0.004), RN = N * 2, RM = RN - 1, MAXD = Math.round(fs * 0.34), KEEP = 0.96;
  const mic = new Float32Array(RN), ref = new Float32Array(RN), re = new Float32Array(N), im = new Float32Array(N), r2 = new Float32Array(N), i2 = new Float32Array(N);
  const xr = new Float64Array(N / 2 + 1), xi = new Float64Array(N / 2 + 1), cr = new Float64Array(N / 2 + 1), ci = new Float64Array(N / 2 + 1), pr = new Float64Array(N / 2 + 1), pm = new Float64Array(N / 2 + 1), keep = new Float32Array(N / 2 + 1);
  const han = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), h = new Float32Array(L), x = new Float32Array(L * 2);
  let n = 0, xp = 0, delay = -1, frames = 0, seen = 0, on = false, there = 0, said = 0, alive = 0;
  const api = { step, last: 0, report: () => ({ delay: delay < 0 ? null : delay / fs, on, sure: Math.max(0, Math.min(1, frames / 20)) }) };

  function step(m, r) {
    mic[n & RM] = m; ref[n & RM] = r; n++;
    if (r > 1e-7 || r < -1e-7) alive = N * 2; else if (alive > 0) alive--;
    if (!alive) { api.last = 0; return m; }
    let y = 0;
    if (delay >= 0) {   // a doubled line, so the sum runs straight through memory
      const v = ref[(n - 1 - delay) & RM]; xp = xp ? xp - 1 : L - 1; x[xp] = x[xp + L] = v;
      if (frames > 1) for (let i = 0; i < L; i++) y += h[i] * x[xp + i];
    }
    there += (m * y - there) * 3e-5; said += (y * y - said) * 3e-5;
    if (n % HOP === 0 && n >= N) learn();
    // how much of what it predicts is really there, lately: that much is taken out (none of it, on headphones)
    const part = frames > 1 && said > 0 ? Math.min(1, there / said) : 0; on = part > (on ? 0.1 : 0.2);
    api.last = part > 0.03 ? y : 0; return on ? m - y * part : m;
  }
  function learn() {
    let e = 0; for (let i = 0; i < N; i++) { const j = n - N + i, r = ref[j & RM]; re[i] = mic[j & RM] * han[i]; im[i] = r * han[i]; e += r * r; }
    if (e < 1e-7 * N) return;
    fft(re, im);
    // two real signals in one transform: pull them apart, cross them, and keep only how the phases differ
    const D = 0.85; let top = 0;
    for (let k = 1; k <= N / 2; k++) { const j = N - k, ar = (re[k] + re[j]) / 2, ai = (im[k] - im[j]) / 2, br = (im[k] + im[j]) / 2, bi = (re[j] - re[k]) / 2, a = ar * br + ai * bi, b = ai * br - ar * bi; xr[k] = xr[k] * D + a; xi[k] = xi[k] * D + b; r2[k] = ar; i2[k] = ai; }
    for (let k = 0; k < N; k++) re[k] = im[k] = 0;
    for (let k = Math.round(100 * N / fs); k < N * 0.42; k++) { const g = 1 / (Math.hypot(xr[k], xi[k]) + 1e-12); re[k] = xr[k] * g; im[k] = -xi[k] * g; top++; }   // conjugated: a forward transform is then the inverse
    fft(re, im);
    let best = 0, at = 0; for (let i = 0; i < MAXD; i++) if (Math.abs(re[i]) > best) { best = Math.abs(re[i]); at = i; }
    const sure = best / Math.sqrt(top / 2), d = Math.max(0, at - PRE);
    if (sure > 7 && Math.abs(d - delay) > PRE / 2) { if (delay < 0 || ++api.moved > 2) { delay = d; frames = 0; cr.fill(0); ci.fill(0); pr.fill(0); pm.fill(0); seen = 0; api.moved = 0; } } else api.moved = 0;
    api.sure = sure; if (delay < 0) return;
    for (let i = 0; i < N; i++) { re[i] = ref[(n - N + i - delay) & RM] * han[i]; im[i] = 0; }
    fft(re, im);
    let all = 0;
    for (let k = 1; k <= N / 2; k++) { const br = re[k], bi = im[k]; cr[k] = cr[k] * KEEP + r2[k] * br + i2[k] * bi; ci[k] = ci[k] * KEEP + i2[k] * br - r2[k] * bi; pr[k] = pr[k] * KEEP + br * br + bi * bi; pm[k] = pm[k] * KEEP + r2[k] * r2[k] + i2[k] * i2[k]; all += pr[k]; }
    frames++; seen = seen * KEEP + 1; const eps = 0.003 * all / (N / 2);
    // a bin the two agree on no better than chance would (one part in `seen`) says nothing yet: lean towards no path there
    for (let k = 1; k <= N / 2; k++) { const g = (cr[k] * cr[k] + ci[k] * ci[k]) / (pr[k] * pm[k] + 1e-30); keep[k] = Math.max(0, 1 - (1 - g) / (Math.max(g, 1e-6) * Math.max(0.5, seen - 1))); }
    for (let k = 0; k < N; k++) re[k] = im[k] = 0;
    for (let k = 1; k <= N / 2; k++) { const g = (keep[Math.max(1, k - 1)] + keep[k] + keep[Math.min(N / 2, k + 1)]) / 3 / (pr[k] + eps); re[k] = cr[k] * g; im[k] = -ci[k] * g; }
    fft(re, im);
    for (let i = 0; i < L; i++) h[i] = 2 * re[i] / N * (i > L * 0.8 ? (L - i) / (L * 0.2) : 1);
  }
  api.moved = 0;
  return api;
}
