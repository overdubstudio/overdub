// The ears [core]: what a guitar just did, from its sound, for the live band (CONTRACT.md). Blocks go in as they come;
// attacks, note ends and the harmony come out, each saying when it happened, not when it was found.
//   createEars({ sr }) -> { push(block, sec, ref?), take() -> events, reset(), stats }
//     push: mono samples (any length), the time of the first, and, when a microphone can hear the band, what the band
//           sent to the speakers over the same samples (ears/leak.js finds the delay and takes it out)
//     take: [{ type: 'on', id, p, v, sec } | { type: 'off', id, sec } | { type: 'chroma', chroma[12], bass, level, sec }]
//           p: the note when one clear note was played, null for a chord, a chug or a doubt. One id sounds at a time
//           chroma: adds up to 1 (all zeros when nothing sounds). level: from the edge of hearing (0) to as loud as this
//           player gets (1), in dB. bass: -1 unless something low is there
//     reset: forget the playing; the room (the way from the speakers to the microphone) is kept
//     stats: { attacks, named, harmonies, floorDb, loudDb, leak: { on, delay (s), sure 0..1 } }
//   How. Everything is read at about 12 kHz. An attack is a rise across the spectrum over the last hundredth or two of a
//   second, against the room's own floor and against how loud this player plays. The notes in it are the ones that grew
//   between just before and just after, in a sum of notes that explains the spectrum (ears/notes.js); if it was one, it is
//   named. The harmony is the same sum over a longer slice, holding only sound made since the last attack, so an old
//   chord's tail has no say in the new one.
// No DOM, no clock, no Math.random. It imports only pure modules, so an AudioWorklet module, a worker or Node can run
// it. A worker is the place: a harmony read is about a millisecond in one go, learning the room several, and an event is
// 60 ms old by nature.
import { fft, yin, ftom } from '../../input/pitch.js';
import { createNoteFit } from './ears/notes.js';
import { createLeak } from './ears/leak.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const hannOf = (n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n));

export function createEars({ sr = 48000, ...tune } = {}) {
  // Set by tools/liveband/ears-bench.js, on made guitars; `tune` is how it tried others.
  const T = {
    thresh: 0.1, typical: 1.2, mean: 0.5,   // a rise has to beat this, plus so much of the last eighth of a second's middle and mean
    strum: 0.09, near: 0.7, mask: 0.25, fade: 0.06,   // strings of one strum land within `strum`: only a much bigger rise is new there
    lag: 4, bands: 0.2,          // frames compared across; how much whole bands rising counts beside single partials
    room: 3, left: 4, young: 4,  // how far over the room's floor, and over what may be left of the band (further while its way back is being learned)
    hard: 2.5,                   // and how loud, against the same, before a rise is somebody playing
    wait: 0.058, share: 0.55, sure: 0.85,   // s after an attack before it is named; how much of what grew must be one note
    first: 0.09, second: 0.04, every: 0.1,  // s: the first harmony after an attack, the next one, and the rest
    roll: 0.8, white: 0.5, ...tune,
  };
  const D = Math.max(1, Math.round(sr / 12000)), fs = sr / D, RN = 8192, RM = RN - 1, F = 4096;
  /* the attack's window: 43 ms, looked at every 5 */
  const N = 512, H = 64, SUB = 16, B = N / 2 - 6, K0 = Math.ceil(80 * N / fs);
  /* the harmony's windows, and the short one that says what an attack added */
  const slice = (sec, o) => { const len = Math.round(fs * sec); return { len, han: hannOf(len), nf: createNoteFit({ fs, size: F, len, roll: T.roll, ...o }) }; };
  const long = [0.085, 0.12, 0.17].map((s) => slice(s)), short = slice(0.05, { fHi: 3000 });
  const TAPS = D * 8 + 1, lp = Float32Array.from({ length: TAPS }, (_, i) => { const x = i - (TAPS - 1) / 2, c = 0.9 / D; return c * (x ? Math.sin(Math.PI * c * x) / (Math.PI * c * x) : 1) * (0.54 + 0.46 * Math.cos(2 * Math.PI * x / TAPS)); });
  const TN = 256, inM = new Float32Array(TN), inR = new Float32Array(TN);
  const ring = new Float32Array(RN), gone = new Float32Array(RN), han = hannOf(N), re = new Float32Array(N), im = new Float32Array(N), Re = new Float32Array(F), Im = new Float32Array(F), magL = new Float32Array(F / 2), env = new Float32Array(F / 2);
  const pw = Array.from({ length: 8 }, () => new Float32Array(B + 2)), weight = Float32Array.from({ length: B + 2 }, (_, k) => (k < K0 ? 0 : 1 / Math.sqrt(k)));
  const EDGE = Array.from({ length: 14 }, (_, i) => Math.round(K0 * Math.pow((B - 1) / K0, (i + 1) / 14)));
  let wsum = 0; for (const x of weight) wsum += x;
  const smooth = new Float32Array(B + 2), mins = Array.from({ length: 8 }, () => new Float32Array(B + 2)), left = new Float32Array(B + 2), subs = new Float32Array(32), was = new Float32Array(short.nf.act.length), up = new Float32Array(short.nf.act.length);
  const win = new Float32Array(N), yo = {}, leak = createLeak(fs);
  const stats = { attacks: 0, named: 0, harmonies: 0, floorDb: -120, loudDb: -120, leak: { on: false, delay: null, sure: 0 } };
  let out = [], ids = 0, raw, n, t0, next, fr, loud, noise, sinceMin, minI, past, peak, pend, on, lastOn, chromaAt, second, subE, subX, subI, lv, known;

  function reset() {
    out = []; raw = 0; n = 0; t0 = 0; next = null; fr = 0; loud = 0; noise = 0; sinceMin = 0; minI = 0; past = []; peak = 0; pend = null; on = null; lastOn = -1e9; chromaAt = 0; second = false; subE = 0; subX = 0; subI = 0; lv = 0; known = 0;
    inM.fill(0); inR.fill(0); ring.fill(0); gone.fill(0); pw.forEach((a) => a.fill(0)); smooth.fill(0); mins.forEach((a) => a.fill(Infinity)); left.fill(0); subs.fill(0);
  }
  const secOf = (i) => t0 + i / fs;

  function push(block, sec, ref = null) {
    const len = block.length; if (!len) return;
    if (next == null) t0 = sec; else if (Math.abs(sec - next) > 0.02) { close(secOf(n)); const keep = out; reset(); out = keep; t0 = sec; } else t0 += (sec - next) * 0.02;   // the host's clock may breathe
    for (let i = 0; i < len; i++) {
      inM[raw & (TN - 1)] = block[i]; inR[raw & (TN - 1)] = ref ? ref[i] || 0 : 0; raw++;
      if (raw % D) continue;
      let a = 0, b = 0; for (let k = 0; k < TAPS; k++) { const j = (raw - 1 - k) & (TN - 1); a += lp[k] * inM[j]; b += lp[k] * inR[j]; }
      const x = leak.step(a, b), d = x - subX; subX = x; ring[n & RM] = x; gone[n & RM] = leak.last; subE += d * d; n++;
      if (n % SUB === 0) { subs[subI = (subI + 1) & 31] = subE / SUB; subE = 0; }
      if (n % H === 0) frame();
    }
    next = sec + len / sr;
  }

  /* ---------------------------------------------------------------- attacks */
  function frame() {
    const cur = pw[fr & 7], old = pw[(fr - T.lag) & 7], f0 = fr++;
    for (let i = 0; i < N; i++) { const j = (n - N + i) & RM; re[i] = ring[j] * han[i]; im[i] = gone[j] * han[i]; }
    fft(re, im);
    let all = 0, fl = 0, sum = 0;
    const m = mins[minI], turn = ++sinceMin >= 3 * fs / H;
    for (let k = 1; k <= B; k++) {   // two in one transform: the playing, and what was taken out of it
      const j = N - k, a = (re[k] + re[j]) / 2, b = (im[k] - im[j]) / 2, c = (im[k] + im[j]) / 2, d = (re[j] - re[k]) / 2, p = a * a + b * b, q = c * c + d * d;
      cur[k] = p; left[k] = Math.max(q, left[k] * 0.93); sum += p; if (f0 < 8) continue; smooth[k] += (p - smooth[k]) * (f0 < 12 ? 0.5 : 0.12); if (smooth[k] < m[k]) m[k] = smooth[k];
    }
    const dead = sum < 1e-9 * N; if (dead) { lv = 0; past.push(0); if (past.length > 24) past.shift(); for (let k = 1; k <= B; k++) if (m[k] < 1e-9) m[k] = Infinity; if (f0 >= 8) fr = Math.max(fr, 64); }   // true silence: the room is known to be empty
    if (f0 < 9 || dead) { if (on && !pend) close(secOf(n)); if (pend) read(false); if (n - chromaAt >= fs * 0.1) harmony(1); return; }   // digital silence, or a window not yet full: nothing to know the room by
    if (turn) { sinceMin = 0; minI = (minI + 1) & 7; mins[minI].set(smooth); }
    let flux = 0, res = 0, hit = 0, band = 0, ec = 0, eo = 0, nb = 0;
    const doubt = T.left * (1 + T.young / (1 + 20 * leak.report().sure)), hush = Math.max(1e-6 * N, loud * 3e-5);
    for (let k = K0; k < B; k++) {
      // the room is the quietest each bin has been in the last several seconds; a rise has to clear it, a little of the
      // player's own loudness, and whatever of the band may be left where it was just taken out
      let f = Infinity; for (let i = 0; i < 8; i++) if (mins[i][k] < f) f = mins[i][k];
      if (f === Infinity) f = 0;
      const r = doubt * left[k], c = cur[k], w = Math.max(old[k - 1], old[k], old[k + 1]), g = T.room * f + hush * 0.02 + r;
      fl += f; res += left[k]; all += Math.max(0, c - 2.5 * f - 0.25 * left[k]); hit += Math.max(0, c - 2.5 * f - T.hard * left[k]); if (c > w) flux += weight[k] * Math.log((c + g) / (w + g)); ec += c + g; eo += old[k] + g; if (k === EDGE[nb]) { nb++; if (ec > eo) band += Math.log(ec / eo); ec = eo = 0; }
    }
    flux = flux / wsum + T.bands * band / EDGE.length; past.push(flux); if (past.length > 24) past.shift();
    noise = fl; lv = all; loud = Math.max(loud, fl * 60); const top = all * (known < 4 ? 4 : 1); if (top > loud) loud += (top - loud) * (known ? 0.5 : 1); else if (on) loud *= 0.9997;   // the first notes say little about how loud this player gets
    const quiet = Math.max(1e-6 * N, loud * 3e-5, fl * (f0 < 60 ? 12 : 3), res * 0.05), gap = (n - lastOn) / fs;   // under `quiet`, nobody is playing
    const bar = T.thresh + T.typical * middle(past) + T.mean * past.reduce((a, b) => a + b, 0) / past.length + peak * (gap < T.strum ? T.near : T.mask * Math.exp((T.strum - gap) / T.fade));
    if (f0 > 11 && hit > Math.max(quiet, 0.1 * T.hard * res) && flux > bar && gap > 0.055) attack(flux);
    if (pend) { peak = Math.max(peak, flux); read(false); }
    if (on && !pend) { on.peak = Math.max(on.peak * 0.9995, all); if (all < on.peak * 0.004 || all < quiet) close(secOf(n - (N >> 1))); }
    // the harmony: as soon as there is enough of the new sound, again when there is half as much more, then steadily
    const age = n - lastOn;
    if (chromaAt < lastOn + fs * T.first) { if (age > fs * T.first || n - chromaAt >= fs * T.every && age < fs * 0.04) { harmony(quiet); second = age > fs * T.first; } }
    else if (n - chromaAt >= fs * (second ? T.second : T.every)) { harmony(quiet); second = false; }
  }
  const sorted = new Float32Array(24);
  const middle = (a) => { const s = sorted.subarray(0, a.length); s.set(a); s.sort(); return s[a.length >> 1]; };
  function attack(flux) {
    if (pend) read(true);
    // where it began: the steepest step in the last few hundredths, in steps of about a millisecond
    let best = 0, bj = 8; for (let j = 3; j < 26; j++) { let a = 0, b = 0; for (let k = 0; k < 3; k++) { a += subs[(subI - j + k) & 31]; b += subs[(subI - j - 1 - k) & 31]; } const r = (a - b) * a / (b + a * 0.02 + 1e-15); if (r > best) { best = r; bj = j; } }
    lastOn = Math.max(lastOn + Math.round(fs * 0.05), Math.floor(n / SUB) * SUB - (bj + 1) * SUB); peak = flux; pend = { at: lastOn };
  }

  /* ---------------------------------------------------------------- one clear note, or not */
  // YIN names a period; two strings a fifth apart, or an old one still ringing, make a false one. So the notes that grew
  // across the attack have to say there was one, and which; YIN is the second opinion.
  function read(now) {
    const a = pend.at, have = n - a; if (!now && have < fs * T.wait) return;
    let p = null;
    if (have > fs * 0.04) {
      was.set(heard(short, a - Math.round(fs * 0.001))); const act = heard(short, n);
      let g = 0, bi = -1, bg = 0; for (let i = 0; i < act.length; i++) { const d = up[i] = Math.max(0, act[i] - 0.9 * was[i]); g += d; if (d > bg) { bg = d; bi = i; } }
      let same = 0; for (const o of [-12, -1, 0, 1, 12]) same += up[bi + o] || 0;   // a semitone or an octave beside it is the same string, blurred
      const y = look(), top = short.nf.lo + bi;
      // the fit knows the octave better than the period does, except down low, where this window blurs the overtones together
      if (g > 0 && (same > T.sure * g || (y && Math.abs(y.p - top) % 12 === 0 && same > T.share * g))) p = y && y.p === top - 12 && y.ap < 0.1 && top < 60 && same < 0.6 * g ? y.p : top;
    }
    const sec = secOf(a), m = Math.min(have, N); close(sec);
    let e = 0; for (let i = 0; i < m; i++) { const v = ring[(a + i) & RM]; e += v * v; }
    const v = clamp(0.95 + 10 * Math.log10(Math.max(1e-12, e / Math.max(1, m) * N * N * 0.19 / (loud + 1e-12))) / 36, 0.08, 1);
    on = { id: 'e' + ids++, peak: lv }; out.push({ type: 'on', id: on.id, p, v, sec }); pend = null; stats.attacks++; known++; if (p != null) stats.named++;
  }
  function look() {
    let e = 0; for (let i = 0; i < N; i++) { const v = ring[(n - N + i) & RM]; win[i] = v; e += v * v; }
    if (e < 1e-14) return null;
    const g = 0.2 / Math.sqrt(e / N); for (let i = 0; i < N; i++) win[i] *= g;
    const y = yin(win, fs, { lo: 72, hi: 1400, out: yo }); return y.hz > 0 ? { p: Math.round(ftom(y.hz)), ap: y.ap } : null;
  }
  function close(sec) { if (on) out.push({ type: 'off', id: on.id, sec }); on = null; }

  /* ---------------------------------------------------------------- the harmony */
  function harmony(quiet) {
    chromaAt = n;
    const have = n - lastOn - Math.round(fs * 0.004), f = have >= long[2].len ? long[2] : have >= long[1].len ? long[1] : long[0], level = lv <= quiet ? 0 : clamp(Math.log(lv / quiet) / Math.log(Math.max(4 * quiet, loud) / quiet), 0, 1), chroma = new Array(12).fill(0);
    if (!level) { out.push({ type: 'chroma', chroma, bass: -1, level: 0, sec: secOf(n) }); return; }
    const act = heard(f, n, 16), { lo } = f.nf; let mx = 0, sum = 0, bass = -1;
    for (const a of act) mx = Math.max(mx, a);
    for (let i = 0; i < act.length; i++) { const a = act[i]; if (a < 0.06 * mx) continue; chroma[(lo + i) % 12] += a; sum += a; if (bass < 0 && a > 0.3 * mx && lo + i <= 57) bass = (lo + i) % 12; }
    if (sum > 0) for (let i = 0; i < 12; i++) chroma[i] /= sum;
    stats.harmonies++; out.push({ type: 'chroma', chroma, bass, level, sec: secOf(n - Math.min(f.len, Math.max(have, 1)) / 2) });
  }
  function heard({ len, han, nf }, end, iters = 12) {   // the notes in the `len` samples before `end`
    Re.fill(0); Im.fill(0);
    for (let i = 0; i < len; i++) { const j = (end - len + i) & RM; Re[i] = ring[j] * han[i]; }
    fft(Re, Im);
    for (let k = nf.k0; k <= nf.k1; k++) { magL[k] = Math.sqrt(Re[k] * Re[k] + Im[k] * Im[k]); }
    // even out the colour of the instrument and the microphone, part of the way
    const mag = magL.subarray(nf.k0, nf.k1 + 1), K = mag.length, R = Math.round(180 * F / fs); let s = 0, c = 0, tot = 0; for (let k = 0; k < K; k++) tot += mag[k];
    for (let k = -R; k < K; k++) { if (k + R < K) { s += mag[k + R]; c++; } if (k - R - 1 >= 0) { s -= mag[k - R - 1]; c--; } if (k >= 0) env[k] = s / c; }
    for (let k = 0; k < K; k++) mag[k] /= Math.pow(env[k] + 0.05 * tot / K + 1e-12, T.white);
    return nf.fit(mag, iters);
  }

  reset();
  return { push, reset, stats, take() { const o = out; out = []; const d = (x) => 10 * Math.log10(x / N / N / 0.19 + 1e-12); stats.floorDb = d(noise); stats.loudDb = d(loud); stats.leak = leak.report(); return o; } };
}
