// @ts-check
// The built-ins' shared DSP, as kernel source. Each built-in kernel is `kernel(body)`: this prelude followed by the
// device's own body, wrapped into one expression. Built-ins carry their DSP with them (rather than leaning on every
// corner of kernel/dsp.js) so they stay exactly as measured whatever the stdlib grows into, and so an agent reading
// one to learn from (or forking it into "claude.my-verb") gets something that runs on its own.
//
// Everything here is plain, allocation-free per sample, and deterministic: randomness comes from rng(seed).
//
// Speed: what keeps a number between samples keeps it in an object's field or a typed array, never in a closure's
// variable. V8 boxes a number stored in a closure's variable (an allocation at every store), and a closure's methods are
// new functions for every filter made, so a line that runs four filters calls four different functions and inlines none.
// A class's method is one function, inlined where it is called. The arithmetic is what makes the sound: change its order
// and every golden hash moves.

export const LIB = String.raw`
const TAU = Math.PI * 2;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const dbg = (d) => Math.pow(10, d / 20);
// soft clip: a rational tanh (exact enough, cheap, flat to +-1 beyond +-3)
const sat = (x) => (x <= -3 ? -1 : x >= 3 ? 1 : (x * (27 + x * x)) / (27 + 9 * x * x));
// a transparent safety for instrument outputs: exactly linear below 0.6 (-4.4 dBFS), then a smooth knee that
// never passes 0.88 (-1.1 dBFS) (only the odd transient of a big chord ever reaches it)
const knee = (x) => { const a = x < 0 ? -x : x; if (a <= 0.6) return x; const y = 0.6 + 0.28 * Math.tanh((a - 0.6) / 0.28); return x < 0 ? -y : y; };
// a seeded generator, -1..1 (a linear congruential one: plenty for noise, and the same every render)
function rng(seed) { const s = new Uint32Array(1); s[0] = (seed >>> 0) || 0x9e3779b9; return () => { const v = (Math.imul(s[0], 1664525) + 1013904223) >>> 0; s[0] = v; return (v / 4294967296) * 2 - 1; }; }
// polyBLEP: the band-limiting step for saws and pulses
const blep = (t, dt) => { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; };
// a 4096-point sine table, linearly interpolated (phase 0..1)
const SIN = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) SIN[i] = Math.sin((TAU * i) / 4096);
const sinT = (ph) => { const x = ph * 4096, i = x | 0, f = x - i, j = i & 4095; return SIN[j] + (SIN[j + 1] - SIN[j]) * f; };
// one-pole coefficient for a time constant in seconds
const coef = (sec, sr) => (sec <= 0 ? 0 : Math.exp(-1 / (sec * sr)));

// A per-sample smoother for a value that arrives once a block (gains, mixes): no zipper.
class LibGlide {
  constructor(a, v0) { this.a = a; this.y = v0; this.first = true; }
  next(x) { if (this.first) { this.y = x; this.first = false; } return (this.y = x + (this.y - x) * this.a); }
  get v() { return this.y; }
  snap(x) { this.y = x; this.first = false; }
}
const glide = (ms, sr, v0 = 0) => new LibGlide(coef(ms / 1000, sr), v0);

// Topology-preserving state-variable filter (Zavalishin / Simper, trapezoidal). Stable under fast modulation.
// set(fc, q) then tick(x): lp, bp, hp (and the EQ outputs, via the m0/m1/m2 mixes of shelf() / bell()).
class LibSvf {
  constructor(sr) {
    this.sr = sr; this.ic1 = 0; this.ic2 = 0; this.k = 1; this.a1 = 1; this.a2 = 0; this.a3 = 0; this.m0 = 0; this.m1 = 0; this.m2 = 1;
    this.lp = 0; this.bp = 0; this.hp = 0;
  }
  setG(g, q) { const k = 1 / Math.max(0.05, q), a1 = 1 / (1 + g * (g + k)), a2 = g * a1; this.k = k; this.a1 = a1; this.a2 = a2; this.a3 = g * a2; return this; }
  set(fc, q) { return this.setG(Math.tan(Math.PI * clamp(fc, 5, this.sr * 0.49) / this.sr), q); }
  tick(v0) {
    const ic1 = this.ic1, ic2 = this.ic2, a2 = this.a2;
    const v3 = v0 - ic2, v1 = this.a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - ic1; this.ic2 = 2 * v2 - ic2;
    this.lp = v2; this.bp = v1; this.hp = v0 - this.k * v1 - v2;
    return v2;
  }
  // EQ shapes (Simper): out = m0*x + m1*bp + m2*lp
  shelfLo(fc, q, dbGain) { const A = Math.pow(10, dbGain / 40); this.setG(Math.tan(Math.PI * clamp(fc, 5, this.sr * 0.49) / this.sr) / Math.sqrt(A), q); this.m0 = 1; this.m1 = this.k * (A - 1); this.m2 = A * A - 1; return this; }
  shelfHi(fc, q, dbGain) { const A = Math.pow(10, dbGain / 40); this.setG(Math.tan(Math.PI * clamp(fc, 5, this.sr * 0.49) / this.sr) * Math.sqrt(A), q); this.m0 = A * A; this.m1 = this.k * (1 - A) * A; this.m2 = 1 - A * A; return this; }
  bell(fc, q, dbGain) { const A = Math.pow(10, dbGain / 40); this.setG(Math.tan(Math.PI * clamp(fc, 5, this.sr * 0.49) / this.sr), q * A); this.m0 = 1; this.m1 = this.k * (A * A - 1); this.m2 = 0; return this; }
  eq(x) { this.tick(x); return this.m0 * x + this.m1 * this.bp + this.m2 * this.lp; }
  reset() { this.ic1 = this.ic2 = 0; }
}
const svf = (sr) => new LibSvf(sr);

// One-pole low / high pass.
class LibPole {
  constructor(sr) { this.sr = sr; this.a = 0; this.y = 0; }
  set(fc) { this.a = Math.exp(-TAU * clamp(fc, 1, this.sr * 0.49) / this.sr); return this; }
  lp(x) { return (this.y = x + (this.y - x) * this.a); }
  hp(x) { const y = x + (this.y - x) * this.a; this.y = y; return x - y; }
  reset() { this.y = 0; }
}
const onepole = (sr) => new LibPole(sr);
// DC blocker (~10 Hz)
function dcblock(sr) { const R = Math.exp(-TAU * 10 / sr), z = new Float64Array(2); return (x) => { const y = x - z[0] + R * z[1]; z[0] = x; z[1] = y; return y; }; }

// ADSR with analog-style curves. Attack heads for 1.3 and stops at 1 (a fast, slightly convex rise); decay and
// release are exponential. Retriggering starts the attack from wherever it is (no click). times in seconds.
class LibAdsr {
  constructor(sr) { this.sr = sr; this.st = 0; this.y = 0; this.ka = 0; this.kd = 0; this.kr = 0; this.s = 1; this.lastA = -1; this.lastD = -1; this.lastR = -1; }
  get v() { return this.y; }
  get stage() { return this.st; }
  gate(on) { if (on) this.st = 1; else if (this.st) this.st = 4; }
  kill() { this.st = 4; this.kr = coef(0.004, this.sr); }
  set(a, d, sus, r) {
    if (a !== this.lastA) { this.ka = 1 - coef(Math.max(0.0005, a) / 1.2, this.sr); this.lastA = a; }
    if (d !== this.lastD) { this.kd = coef(Math.max(0.001, d) / 4, this.sr); this.lastD = d; }
    if (r !== this.lastR) { this.kr = coef(Math.max(0.002, r) / 4, this.sr); this.lastR = r; }
    this.s = sus;
  }
  next() {
    const st = this.st;
    let v = this.y;
    if (st === 1) { v += (1.3 - v) * this.ka; if (v >= 1) { v = 1; this.st = 2; } }
    else if (st === 2) { v = this.s + (v - this.s) * this.kd; }
    else if (st === 4) { v *= this.kr; if (v < 1e-5) { v = 0; this.st = 0; } }
    this.y = v;
    return v;
  }
  active() { return this.st !== 0; }
}
const adsr = (sr) => new LibAdsr(sr);

// A fractional delay line (power-of-two ring, linear or cubic read).
class LibDelay {
  constructor(maxSamples) { let n = 1; while (n < maxSamples + 4) n <<= 1; this.buf = new Float32Array(n); this.mask = n - 1; this.w = 0; }
  write(x) { const w = this.w; this.buf[w] = x; this.w = (w + 1) & this.mask; }
  // d samples ago (d >= 1)
  read(d) { const buf = this.buf, mask = this.mask, r = this.w - d, i = Math.floor(r), f = r - i, b = buf[i & mask]; return b + (buf[(i + 1) & mask] - b) * f; }
  cubic(d) {
    const buf = this.buf, mask = this.mask, r = this.w - d, i = Math.floor(r), f = r - i;
    const y0 = buf[(i - 1) & mask], y1 = buf[i & mask], y2 = buf[(i + 1) & mask], y3 = buf[(i + 2) & mask];
    const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    return ((c3 * f + c2) * f + c1) * f + y1;
  }
  tap(d) { return this.buf[(this.w - d) & this.mask]; }
  clear() { this.buf.fill(0); }
}
const delayLine = (maxSamples) => new LibDelay(maxSamples);

// 2x oversampled waveshaper: a 31-tap Kaiser halfband up, fn() at 2x, the same filter down. Latency: 15 samples
// (os.latency), so a dry path mixed back in must be delayed by that much.
const HB = (() => {
  const L = 31, c = 15, beta = 7, h = new Float64Array(L);
  const i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (x / 2 / k) * (x / 2 / k); s += t; } return s; };
  let sum = 0;
  for (let j = 0; j < L; j++) { const t = j - c, u = t / c, w = i0(beta * Math.sqrt(Math.max(0, 1 - u * u))) / i0(beta); h[j] = (t === 0 ? 0.5 : Math.sin(Math.PI * t / 2) / (Math.PI * t)) * w; sum += h[j]; }
  for (let j = 0; j < L; j++) h[j] /= sum;
  return h;
})();
const HB_EVEN = new Float64Array(16), HB_ODD = new Float64Array(15); // (its even taps and its odd ones)
for (let k = 0; k < 16; k++) { HB_EVEN[k] = HB[2 * k]; if (k < 15) HB_ODD[k] = HB[2 * k + 1]; }
function os2(fn) {
  // each ring is written twice, half its length apart, so a filter reads straight back from the newest sample
  const x = new Float64Array(32), u = new Float64Array(64);
  let xi = 0, ui = 0;
  const f = function (v) {
    x[xi] = v; x[xi + 16] = v; const xs = xi + 16; xi = (xi + 1) & 15;
    // up: the even 2x sample uses the even taps, the odd one the odd taps (zero-stuffed input, gain 2)
    let a = 0, b = 0;
    for (let k = 0; k < 15; k++) { const xv = x[xs - k]; a += HB_EVEN[k] * xv; b += HB_ODD[k] * xv; }
    a += HB_EVEN[15] * x[xs - 15];
    const y0 = fn(2 * a), y1 = fn(2 * b);
    // down: filter the 2x stream at the even sample (keeps the delay a whole 15 samples), then queue the odd one
    u[ui] = y0; u[ui + 32] = y0;
    const us = ui + 32;
    let s = 0;
    for (let j = 0; j < 31; j++) s += HB[j] * u[us - j];
    u[ui + 1] = y1; u[ui + 33] = y1; ui = (ui + 2) & 31;
    return s;
  };
  f.latency = 15;
  return f;
}

// Schroeder allpass (a diffuser): len in samples, g about 0.5..0.75.
function allpass(len, g) {
  const buf = new Float32Array(Math.max(1, len | 0)); let i = 0;
  return (x) => { const d = buf[i], v = x + g * d; buf[i] = v; i++; if (i >= buf.length) i = 0; return d - g * v; };
}

// An 8-line feedback delay network (Householder mixing, a damping low-pass and a slowly wandering read in every
// line, so the tail is dense and smooth rather than metallic). tick(l, r) leaves the WET signal in .l and .r.
// set(size 0..1, T60 seconds, damp 0..1). The line lengths are mutually prime-ish and scale with size.
class LibFdn {
  constructor(sr, seed) {
    const N = 8, k = sr / 48000, rr = rng(seed ^ 0xf00d);
    this.sr = sr; this.k = k; this.l = 0; this.r = 0; this.a = 0; this.depth = 6 * k; this.lastS = -1; this.lastT = -1; this.lastD = -1;
    this.len = new Float64Array(N); this.g = new Float64Array(N); this.lp = new Float64Array(N); this.x = new Float64Array(N);
    this.mph = new Float64Array(N); this.mdt = new Float64Array(N);
    // the eight lines in one buffer (line i at i * size), one write head
    let size = 1; while (size < Math.ceil(FDN_BASE[N - 1] * 1.8 * k) + 64 + 4) size <<= 1;
    this.size = size; this.w = 0; this.buf = new Float32Array(size * N);
    for (let i = 0; i < N; i++) { this.mph[i] = (rr() + 1) / 2; this.mdt[i] = (0.07 + 0.11 * i / N + 0.03 * rr()) / sr; }
  }
  set(size, t60, damp) {
    if (size === this.lastS && t60 === this.lastT && damp === this.lastD) return this;
    this.lastS = size; this.lastT = t60; this.lastD = damp;
    const sc = (0.3 + 1.45 * clamp(size, 0, 1)) * this.k, sr = this.sr;
    for (let i = 0; i < 8; i++) { this.len[i] = FDN_BASE[i] * sc; this.g[i] = Math.pow(10, -3 * this.len[i] / (Math.max(0.05, t60) * sr)); }
    this.a = Math.exp(-TAU * (16000 * Math.pow(0.05, clamp(damp, 0, 1))) / sr);
    this.depth = (3 + 9 * clamp(size, 0, 1)) * this.k;
    return this;
  }
  tick(inL, inR) {
    const N = 8, buf = this.buf, size = this.size, mask = size - 1, w = this.w, a = this.a, depth = this.depth;
    const len = this.len, g = this.g, lp = this.lp, x = this.x, mph = this.mph, mdt = this.mdt;
    let sum = 0;
    for (let i = 0; i < N; i++) {
      let p = mph[i] + mdt[i]; if (p >= 1) p -= 1; mph[i] = p;
      // (LibDelay's cubic, on line i)
      const r = w - (len[i] + depth * (1 + sinT(p))), j = Math.floor(r), f = r - j, o = i * size;
      const y0 = buf[o + ((j - 1) & mask)], y1 = buf[o + (j & mask)], y2 = buf[o + ((j + 1) & mask)], y3 = buf[o + ((j + 2) & mask)];
      const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      const v = ((c3 * f + c2) * f + c1) * f + y1;
      const l = v + (lp[i] - v) * a;            // damping in the loop
      lp[i] = l;
      const xv = l * g[i]; x[i] = xv; sum += xv;
    }
    sum *= 2 / N;
    for (let i = 0; i < N; i++) buf[i * size + w] = x[i] - sum + ((i & 1) ? inR : inL);
    this.w = (w + 1) & mask;
    this.l = x[0] - x[2] + x[4] - x[6] + 0.5 * (x[1] - x[5]);
    this.r = x[1] - x[3] + x[5] - x[7] + 0.5 * (x[2] - x[6]);
    return this.l;
  }
  clear() { this.buf.fill(0); this.lp.fill(0); }
}
const FDN_BASE = [1031, 1327, 1523, 1801, 2111, 2437, 2741, 3089];
const fdn = (sr, seed) => new LibFdn(sr, seed);

// Equal-power pan, -1..1 -> [gl, gr] (unity in the middle on both sides: 0.7071 * sqrt2)
function panLR(p) { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4; return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2]; }
// Note divisions for tempo sync: label -> beats
const DIVS = [['1/32', 0.125], ['1/16T', 1 / 6], ['1/16', 0.25], ['1/16D', 0.375], ['1/8T', 1 / 3], ['1/8', 0.5], ['1/8D', 0.75], ['1/4T', 2 / 3], ['1/4', 1], ['1/4D', 1.5], ['1/2', 2], ['1/2D', 3], ['1 BAR', 4], ['2 BARS', 8]];
`;

export const DIV_LABELS = ['1/32', '1/16T', '1/16', '1/16D', '1/8T', '1/8', '1/8D', '1/4T', '1/4', '1/4D', '1/2', '1/2D', '1 BAR', '2 BARS'];

// The kernel source for a built-in: the prelude, then the device's body, which ends by returning the kernel object.
export const kernel = (body) => `(() => {\n${LIB}\n${body}\n})()`;
