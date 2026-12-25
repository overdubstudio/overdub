// Which notes are in a slice of spectrum [core]: a guitar's strings share overtones (a G's third one is a D, its fifth a
// B), so adding every peak to its pitch class hears notes nobody played. Here each note is a comb of overtones as this
// window blurs them, and the slice is explained as a sum of notes, none negative (Lee & Seung's multiplicative updates,
// Kullback-Leibler). What is left is what was fretted, near enough, and the lowest of it is the bass.
//   createNoteFit({ fs, size, len, lo, hi, partials, roll }) -> { fit(mag, iters) -> Float32Array (one weight a note from
//     MIDI lo), k0, k1 }
//     fs: the rate; size: the FFT's; len: how many samples were windowed (Hann) before the zeros
// Pure: runs in a worklet, a worker or Node.
export function createNoteFit({ fs, size, len, lo = 40, hi = 84, fLo = 75, fHi = 2100, partials = 12, roll = 0.8 }) {
  const bin = fs / size, k0 = Math.floor(fLo / bin), k1 = Math.min(size / 2 - 1, Math.ceil(fHi / bin)), K = k1 - k0 + 1, N = hi - lo + 1;
  // a Hann window's own spectrum, x bins of the unpadded length from its middle
  const lobe = (x) => { x = Math.abs(x); if (x >= 2) return 0; if (x < 1e-6) return 1; if (Math.abs(x - 1) < 1e-6) return 0.5; return Math.abs(Math.sin(Math.PI * x) / (Math.PI * x) / (1 - x * x)); };
  const at = [], w = [], sum = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    const f0 = 440 * Math.pow(2, (lo + n - 69) / 12), t = new Float32Array(K); let a = K, b = 0;
    for (let h = 1; h <= partials; h++) {
      const f = f0 * h * Math.sqrt(1 + 0.00008 * h * h); if (f > fHi) break;   // wound strings run a little sharp
      const half = Math.max(2 * size / len, f * 0.004 / bin + size / len);
      for (let k = Math.max(k0, Math.ceil(f / bin - half)); k <= Math.min(k1, Math.floor(f / bin + half)); k++) { t[k - k0] += Math.pow(roll, h - 1) * lobe((k - f / bin) * len / size); a = Math.min(a, k - k0); b = Math.max(b, k - k0); }
    }
    const idx = [], val = []; let s = 0; for (let k = a; k <= b; k++) if (t[k] > 0.01) { idx.push(k); val.push(t[k]); s += t[k]; }
    at.push(Int32Array.from(idx)); w.push(Float32Array.from(val)); sum[n] = s;
  }
  const act = new Float32Array(N), est = new Float32Array(K), rat = new Float32Array(K);
  return {
    k0, k1, lo, act,
    fit(mag, iters = 16) {   // mag: K values from bin k0
      let tot = 0; for (let k = 0; k < K; k++) tot += mag[k];
      if (!(tot > 0)) { act.fill(0); return act; }
      act.fill(1);
      for (let it = 0; it < iters; it++) {
        est.fill(1e-6 * tot / K);
        for (let n = 0; n < N; n++) { const a = act[n]; if (a < 1e-9) continue; const I = at[n], V = w[n]; for (let i = 0; i < I.length; i++) est[I[i]] += a * V[i]; }
        for (let k = 0; k < K; k++) rat[k] = mag[k] / est[k];
        for (let n = 0; n < N; n++) { if (act[n] < 1e-9) { act[n] = 0; continue; } const I = at[n], V = w[n]; let s = 0; for (let i = 0; i < I.length; i++) s += rat[I[i]] * V[i]; act[n] *= s / sum[n]; }
      }
      return act;
    },
  };
}
