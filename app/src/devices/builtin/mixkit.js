// @ts-check
// The mixing kernel: a recorded drum kit with its microphones apart and a drum mix built in (Main Room, mainroom.js, and
// Red Light, redlight.js). mixKitKernel(opts) -> kernel source. It plays an .odk that tools/kits/studio.js built: each
// stroke is up to three stereo stems (close, over, room) cut from one moment, each sample { piece, stem, s, v, lv, gain }.
//
// What a stroke does. A velocity asks for a level: 20 * exp * log10(vel) dB under the piece's hardest. The strokes
// recorded nearest that velocity can answer, never either of the piece's last two; one is drawn from the seed and brought
// to the level asked for. So a ghost note is a softly hit drum, and a run of sixteenths never repeats a recording.
//
// Where it goes. Not into the voice's own output: every stroke plays into the kit's buses, in process(), and a voice
// lives only for the block its note starts in, long enough to say on which frame (a voice isn't told; it counts the
// frames it is asked for, and the block's length less that is where it began). The buses are the tracks of a drum
// session: kick, snare, toms, the hats' and the ride's own microphones, overheads, room.
//
// The mix. Each bus has an equalizer; kick, snare, toms, overheads and room a compressor; the close drums also feed a
// parallel compressor (SMASH); a bus compressor, a soft clip and a look-ahead limiter hold the whole kit. FINISH scales
// all of it at once: 100 is the finished mix, 0 the microphones as they were recorded, at the same balance.
//
// opts: note      MIDI note -> piece
//       pieces    piece -> { bus (kick snare toms hat ride, or null: no close microphone), pan, exp, db, level (its level
//                 param), choke? [group, ms], gate? [hold s, T60 s] (its close microphones, at DAMP 50) }
//       hats      [[openness, piece, T30 s, dB], ...], tight to open: what a hat note's mod (0..1) chooses from. It plays the
//                 next recording at least that open, closed down to the ring that openness asks for (T30: the seconds
//                 that recording takes to fall 30 dB; dB: how loud it plays at one velocity. Both measured, so neither
//                 the ring nor the level jumps where one recording hands over to the next)
//       second    { kick, snare }: the gain of the second close microphone (outside, bottom) at its fader's 0
//       cal       bus -> dB: what brings the kit's hard strokes to the level the mix expects
//       eq        bus -> [[type, Hz, dB, Q], ...]
//       clip      { kick, snare, master }: where the soft clips start to hold
//       lev       bus -> dB: the finished mix's balance
//       makeup    dB, the kit to the house's level, measured
import { kernel } from './lib.js';

/** @param {Record<string, any>} opts */
export function mixKitKernel(opts) {
  return kernel(String.raw`
const O = ${JSON.stringify(opts)};
const BUS = ['kick', 'snare', 'toms', 'hat', 'ride', 'over', 'room'];
const MAXB = 1024, STROKES = 40, TAPS = 8, PHASES = 256;
const db = (d) => Math.pow(10, d / 20);
const fad = (d) => (d <= -39.9 ? 0 : db(d));
// the interpolator: an 8-tap windowed sinc at 256 phases (the kits are 44.1 kHz, and a tune moves the rate)
const SINC = (() => {
  const t = new Float64Array((PHASES + 1) * TAPS);
  for (let p = 0; p <= PHASES; p++) {
    let s = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - 3 - p / PHASES, a = Math.PI * x, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / 4);
      const v = (Math.abs(x) < 1e-9 ? 1 : Math.sin(a) / a) * (Math.abs(x) >= 4 ? 0 : w);
      t[p * TAPS + k] = v; s += v;
    }
    for (let k = 0; k < TAPS; k++) t[p * TAPS + k] /= s;
  }
  return t;
})();

return {
  poly: 32,
  create({ sr, seed, data }) {
    const kit = data && data.kit;
    if (!kit || !kit.samples || !kit.samples.length) return { latency: Math.round(0.0015 * sr), voice() { return { start() {}, release() {}, render() { return false; } }; } };
    // piece -> { st: strokes soft to hard { v, lv, back, stem: [close, over, room] }, top: the hardest level, dB }
    const K = {}, ST = ['close', 'over', 'room'];
    for (const s of kit.samples) {
      const k = K[s.piece] || (K[s.piece] = { st: [], top: 0, h1: -1, h2: -1 });
      const q = k.st[s.s] || (k.st[s.s] = { v: s.v, lv: s.lv, back: db(-s.gain) / 32767, stem: [null, null, null] });
      q.stem[ST.indexOf(s.stem)] = { L: s.ch[0], R: s.ch[1], n: s.frames };
    }
    for (const p in K) {
      // (the level a full-strength note plays at: the mean of the strokes in the top eighth)
      let a = 0, c = 0;
      for (const q of K[p].st) if (q.v >= 111) { a += q.lv; c++; }
      K[p].top = c ? a / c : K[p].st[K[p].st.length - 1].lv;
    }
    const RR = new Uint32Array(1); RR[0] = (seed ^ 0x5eed) >>> 0 || 7;
    const draw = () => (RR[0] = (Math.imul(RR[0], 1664525) + 1013904223) >>> 0) / 4294967296;
    const NI = new Int32Array(5), ND = new Float64Array(5);
    function pick(k, v) {
      let c = 0;
      for (let i = 0; i < k.st.length; i++) {
        if (k.st.length > 2 && (i === k.h1 || i === k.h2)) continue;
        const d = Math.abs(k.st[i].v - v);
        let j = c < 5 ? c++ : d < ND[4] ? 4 : -1;
        if (j < 0) continue;
        while (j > 0 && ND[j - 1] > d) { ND[j] = ND[j - 1]; NI[j] = NI[j - 1]; j--; }
        ND[j] = d; NI[j] = i;
      }
      let m = Math.min(3, c);
      while (m < c && ND[m] <= 10) m++;
      const i = NI[Math.floor(draw() * m)];
      k.h2 = k.h1; k.h1 = i;
      return k.st[i];
    }

    // ---- the strokes that are ringing
    const pool = [];
    for (let i = 0; i < STROKES; i++) pool.push({ on: false, age: 0, piece: '', o: null, q: null, pos: 0, rate: 1, g: 0, t: 0, blk: -1, seen: 0, fade: 0, fadeN: 0, eh: 0, ek: 1, env: 1, hard: false, gh: 0, gk: 1, gate: 1, shut: 1, sk: 1 });
    let age = 0, blk = 0;
    const choke = (s, ms) => { const n = Math.max(1, Math.round(ms * 0.001 * sr)); if (!s.fadeN || n < s.fade) { s.fade = n; s.fadeN = n; } };
    // a hat note's openness: the recording at least that open, how much faster it must close (a gain a frame), and the dB
    // that brings it to the level between its neighbour's and its own
    const HATS = (O.hats || []).filter((h) => K[h[1]]), isHat = {};
    for (const h of HATS) isHat[h[1]] = true;
    function foot(w) {
      let i = 0;
      while (i < HATS.length - 1 && HATS[i][0] < w) i++;
      const b = HATS[i], a = HATS[i - 1] || b, u = b[0] > a[0] ? Math.min(1, Math.max(0, (w - a[0]) / (b[0] - a[0]))) : 1;
      const t = a[2] * Math.pow(b[2] / a[2], u);
      // (the 0.6: what closing it takes off the stroke's first 20 ms, given back, so only the ring is shorter)
      const c = 1 / t - 1 / b[2];
      return [b[1], Math.pow(10, (-1.5 * c) / sr), (a[3] - b[3]) * (1 - u) + 0.6 * c];
    }
    // (into, open: the same stroke again, now that its openness is known)
    function hit(pitch, vel, p, into, open) {
      const f = into ? foot(open) : null, piece = f ? f[0] : O.note[pitch], o = O.pieces[piece], k = K[piece];
      if (!o || !k) return null;
      const x = vel < 0.008 ? 0.008 : vel > 1 ? 1 : vel;
      const q = pick(k, x * 127);
      let s = into || null, same = 0, old = null;
      for (let i = 0; i < STROKES; i++) {
        const r = pool[i];
        if (into && r === into) continue;
        if (!r.on) { if (!s) s = r; continue; }
        if (!old || r.age < old.age) old = r;
        if (o.choke && r.o.choke && r.o.choke[0] === o.choke[0]) choke(r, o.choke[1]);
        else if (r.piece === piece && ++same > 5) choke(r, 60);
      }
      if (!s) s = old;
      const want = k.top + (20 * o.exp * Math.log10(x) * p.dynamics) / 100;
      let gain = want - q.lv + (o.db || 0) + (f ? f[2] : 0) + 0.3 * (2 * draw() - 1);
      s.on = true; s.age = ++age; s.piece = piece; s.o = o; s.q = q; s.pos = 0; s.t = 0; s.blk = blk; s.seen = 0; s.fade = 0; s.fadeN = 0; s.shut = 1; s.sk = f ? f[1] : 1;
      s.hard = x > 0.35 && (o.bus === 'kick' || o.bus === 'snare' || o.bus === 'toms');
      s.g = q.back * db(gain);
      s.rate = (kit.sr / sr) * Math.pow(2, p.tune / 12 + (3 * (2 * draw() - 1)) / 1200);
      // DAMP: the close microphones' gate. 0 leaves the drum ringing, 50 is the mix's, 100 a tea towel
      s.gate = 1; s.gh = 1e12; s.gk = 1;
      if (o.gate && p.damp > 0) { const z = Math.pow(4, (50 - p.damp) / 50); s.gh = Math.round(o.gate[0] * Math.sqrt(z) * sr); s.gk = Math.pow(10, -3 / (o.gate[1] * z * sr)); }
      s.env = 1; s.eh = 1e12; s.ek = 1;
      if (p.decay < 99.9) { const d = p.decay / 100; s.eh = Math.round((0.02 + 0.5 * d * d) * sr); s.ek = Math.pow(10, -3 / ((0.05 + 2 * d * d) * sr)); }
      return s;
    }
    const buf = {}; for (const b of BUS) buf[b] = [new Float64Array(MAXB), new Float64Array(MAXB)];
    // one stem of one stroke into a bus (a: the block's first frame it plays on)
    function play(s, x, B, a, n, gl, gr, el, er, gated) {
      const { L, R } = x, N = x.n, r = s.rate, BL = B[0], BR = B[1];
      let pos = s.pos, env = s.env, gate = s.gate, shut = s.shut, f = s.fade;
      for (let i = a; i < n; i++, pos += r) {
        const ip = Math.floor(pos);
        if (ip - 3 >= N) break;
        const ph = (pos - ip) * PHASES, p0 = Math.floor(ph), fr = ph - p0, c = p0 * TAPS;
        let l = 0, m = 0;
        for (let k = 0; k < TAPS; k++) {
          const j = ip - 3 + k;
          if (j < 0 || j >= N) continue;
          const w = SINC[c + k] + (SINC[c + TAPS + k] - SINC[c + k]) * fr;
          l += L[j] * w; m += R[j] * w;
        }
        const t = s.t + i - a;
        let e = 1;
        if (t >= s.eh) { env *= s.ek; e = env; }
        if (gated && t >= s.gh) { gate *= s.gk; e *= gate; }
        if (s.sk < 1) { shut *= s.sk; e *= shut; }
        if (s.fadeN) { if (f <= 0) break; const z = f / s.fadeN; e *= z * z; f--; }
        BL[i] += (l * gl + m * el) * e; BR[i] += (l * er + m * gr) * e;
      }
    }

    // ---- the mix
    const PRE = Math.round(0.0015 * sr);
    const band = (n, chans) => Array.from({ length: n * chans }, () => ({ b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, x1: 0, x2: 0, y1: 0, y2: 0 }));
    function coef(z, type, f, g, Q) {
      const A = Math.pow(10, g / 40), w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * Q);
      let b0, b1, b2, a0, a1, a2;
      if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
      else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
      else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
      else {
        const r = 2 * Math.sqrt(A) * al, k = type === 'ls' ? 1 : -1;
        b0 = A * (A + 1 - k * (A - 1) * c + r); b1 = k * 2 * A * (A - 1 - k * (A + 1) * c); b2 = A * (A + 1 - k * (A - 1) * c - r);
        a0 = A + 1 + k * (A - 1) * c + r; a1 = -k * 2 * (A - 1 + k * (A + 1) * c); a2 = A + 1 + k * (A - 1) * c - r;
      }
      z.b0 = b0 / a0; z.b1 = b1 / a0; z.b2 = b2 / a0; z.a1 = a1 / a0; z.a2 = a2 / a0;
    }
    const EQ = {}; for (const b in O.eq) EQ[b] = band(O.eq[b].length, 2);
    let fin = -1;
    function tuneEq(f) {
      fin = f;
      for (const b in O.eq) O.eq[b].forEach((e, i) => { for (let c = 0; c < 2; c++) coef(EQ[b][i * 2 + c], e[0], e[1], (e[2] || 0) * f, e[3] || 0.8); });
    }
    function run(z, x, n) {
      let { x1, x2, y1, y2 } = z;
      const { b0, b1, b2, a1, a2 } = z;
      for (let i = 0; i < n; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
      if (Math.abs(y1) < 1e-20) { y1 = 0; y2 = 0; }
      z.x1 = x1; z.x2 = x2; z.y1 = y1; z.y2 = y2;
    }
    function equalize(b, B, n) { const E = EQ[b]; for (let i = 0; i < E.length; i++) run(E[i], B[i & 1], n); }
    // a stereo-linked compressor with a 6 dB knee, smoothing the reduction itself; mk: its makeup, dB
    function Comp(thr, ratio, at, rl, mk) {
      const ka = 1 - Math.exp(-1000 / (at * sr)), kr = 1 - Math.exp(-1000 / (rl * sr)), sl = 1 - 1 / ratio, LOG = 20 / Math.LN10, floor = Math.pow(10, (thr - 3) / 20);
      let g = 0;
      return (B, n, amt, push) => {
        const L = B[0], R = B[1];
        for (let i = 0; i < n; i++) {
          let l = L[i], r = R[i];
          const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r) * push;
          let want = 0;
          if (a > floor) { const o = LOG * Math.log(a) - thr; want = (o > 3 ? o : ((o + 3) * (o + 3)) / 12) * sl; }
          g += (want - g) * (want > g ? ka : kr);
          const y = Math.exp(((mk - g) * amt) / LOG);
          L[i] = l * y; R[i] = r * y;
        }
      };
    }
    const cKick = Comp(-18, 4, 14, 90, 2.8), cSnare = Comp(-22.6, 4, 11, 100, 3.3), cToms = Comp(-14, 3, 18, 140, 3);
    const cOver = Comp(-20.4, 2.5, 20, 160, 1.4), cRoom = Comp(-37.6, 8, 4, 170, 10.8), cPar = Comp(-34, 10, 0.4, 70, 14.1), cBus = Comp(-14.4, 2, 30, 110, 0.6);
    const soft = (x, c) => { const a = x < 0 ? -x : x; if (a < c * 0.6) return x; const y = c * (0.6 + 0.4 * Math.tanh((a / c - 0.6) / 0.4)); return x < 0 ? -y : y; };
    const PAR = band(2, 2);
    for (let c = 0; c < 2; c++) { coef(PAR[c], 'ls', 110, 3, 0.8); coef(PAR[2 + c], 'hs', 6000, 3, 0.8); }
    const P = [new Float64Array(MAXB), new Float64Array(MAXB)];
    const CAL = {}; for (const b of BUS) CAL[b] = db(O.cal[b]);
    const M = {};       // each fader's gain, gliding
    const glide = (k, to) => { const from = k in M ? M[k] : to; M[k] = to; return from; };
    // the limiter: the least gain any of the next LA frames needs, held by a sliding minimum, averaged over LA, so it is
    // down by the time the peak arrives; it lets go over 60 ms
    const LA = Math.round(0.0015 * sr), CEIL = 0.83, HR = 1 - Math.exp(-1 / (0.06 * sr)), RL = 256;
    const dl = new Float64Array(RL), dr = new Float64Array(RL), box = new Float64Array(LA).fill(1);
    const qi = new Float64Array(RL), qv = new Float64Array(RL);
    let head = 0, tail = 0, w = 0, bsum = LA, rel = 1;
    let quiet = 1e9;
    // GATE: the room is open for a while after a drum is struck, then shuts. since: frames since the last such stroke
    let since = 1e9, open = 0;
    const KA = 1 - Math.exp(-1 / (0.0008 * sr)), KR = 1 - Math.exp(-1 / (0.028 * sr));
    // TONE: a shelf below 300 Hz and one above 2.8 kHz, turned against each other
    const TILT = band(2, 2);
    let tilt = 0;

    return {
      latency: LA,
      voice() {
        let s = null, b = -1, pi = 0, ve = 0;
        return {
          start(pitch, vel, p) { s = hit(pitch, vel, p); b = blk; pi = pitch; ve = vel; },
          release() {},
          stop() {},
          render(L, R, n, p, t) {
            if (b !== blk) return false;
            if (!s || s.blk !== blk) return true;
            // (a note's mod is only told here, before its first frame; a wheel resting a hair off 0 isn't one)
            if (!s.seen && t && t.mod > 0.02 && isHat[s.piece]) hit(pi, ve, p, s, t.mod);
            s.seen += n;
            return true;
          },
        };
      },
      process(L, R, n, p) {
        const F = p.finish / 100;
        if (F !== fin) tuneEq(F);
        for (const b of BUS) { buf[b][0].fill(0, 0, n); buf[b][1].fill(0, 0, n); }
        const flip = p.view === 0, wires = O.second.snare * fad(p.wires), out = O.second.kick * fad(p.beater);
        let live = false, struck = -1;
        for (let i = 0; i < STROKES; i++) {
          const s = pool[i];
          if (!s.on) continue;
          live = true;
          const a = s.blk === blk ? Math.max(0, n - s.seen) : 0, o = s.o, g = s.g * fad(p[o.level + '_level'] === undefined ? 0 : p[o.level + '_level']);
          // (a ghost note doesn't open the gate)
          if (s.blk === blk && s.hard && (struck < 0 || a < struck)) struck = a;
          const [c, ov, rm] = s.q.stem;
          let more = false;
          if (c && o.bus) {
            const G = g * CAL[o.bus];
            if (o.bus === 'kick') play(s, c, buf.kick, a, n, G, G * out, G * out, G, true);
            else if (o.bus === 'snare') play(s, c, buf.snare, a, n, G, G * wires, G * wires, G, true);
            else { const pan = ((flip ? -o.pan : o.pan) + 1) * Math.PI / 4; play(s, c, buf[o.bus], a, n, G * Math.cos(pan) * 1.19, 0, 0, G * Math.sin(pan) * 1.19, o.bus === 'toms'); }
            more = s.pos + (n - a) * s.rate < c.n + 4;
          }
          for (let j = 0; j < 2; j++) {
            const x = j ? rm : ov, bn = j ? 'room' : 'over';
            if (!x) continue;
            const G = g * CAL[bn];
            if (flip) play(s, x, buf[bn], a, n, 0, 0, G, G, false); else play(s, x, buf[bn], a, n, G, G, 0, 0, false);
            if (s.pos + (n - a) * s.rate < x.n + 4) more = true;
          }
          const m = n - a, t1 = s.t + m;
          if (t1 > s.eh) s.env *= Math.pow(s.ek, t1 - Math.max(s.eh, s.t));
          if (t1 > s.gh) s.gate *= Math.pow(s.gk, t1 - Math.max(s.gh, s.t));
          if (s.sk < 1) { s.shut *= Math.pow(s.sk, m); if (s.shut < 1e-4) more = false; }
          s.pos += m * s.rate; s.t = t1;
          if (s.fadeN) { s.fade -= m; if (s.fade <= 0) more = false; }
          if (s.env < 1e-4) more = false;
          s.on = more;
        }
        blk++;
        // (nothing ringing for four seconds: the mix has let go of everything, so there is nothing to work out)
        quiet = live ? 0 : quiet + n;
        if (quiet > 4 * sr) { for (let i = 0; i < n; i++) { L[i] = 0; R[i] = 0; } return; }

        const { kick, snare, toms, hat, ride, over, room } = buf;
        for (const b in EQ) equalize(b, buf[b], n);
        cKick(kick, n, F, 1); cSnare(snare, n, F, 1); cToms(toms, n, F, 1); cOver(over, n, F, 1); cRoom(room, n, F * p.crush / 100, 1);
        if (p.gate > 0) {
          const H = (0.1 + 0.45 * Math.pow(1 - p.gate / 100, 1.5)) * sr;
          for (let i = 0; i < n; i++) {
            since = i === struck ? 0 : since + 1;
            const to = since < H ? 1 : 0;
            open += (to - open) * (to ? KA : KR);
            room[0][i] *= open; room[1][i] *= open;
          }
        } else { since = 1e9; open = 1; }
        const V = O.lev;
        const g = {}, from = {};
        for (const b of BUS) { g[b] = fad(p[b]) * db(V[b]); from[b] = glide(b, g[b]); }
        g.smash = fad(p.smash) * db(V.smash) * F; from.smash = glide('smash', g.smash);
        // the close drums, and what they send to the parallel compressor (before their clips)
        const ck = O.clip.kick, cs = O.clip.snare;
        for (let i = 0; i < n; i++) {
          const u = (i + 1) / n, k = from.kick + (g.kick - from.kick) * u, s = from.snare + (g.snare - from.snare) * u, t = from.toms + (g.toms - from.toms) * u;
          for (let c = 0; c < 2; c++) {
            const a = kick[c][i], b = snare[c][i], d = toms[c][i] * t;
            P[c][i] = a * k + b * s + d;
            const dry = (a + (soft(a, ck) - a) * F) * k + (b + (soft(b, cs) - b) * F) * s + d + (soft(d, 0.6) - d) * F;
            const v = over[c][i];
            (c ? R : L)[i] = dry + (v + (soft(v, 0.42) - v) * F) * (from.over + (g.over - from.over) * u) + hat[c][i] * (from.hat + (g.hat - from.hat) * u) + ride[c][i] * (from.ride + (g.ride - from.ride) * u) + room[c][i] * (from.room + (g.room - from.room) * u);
          }
        }
        cPar(P, n, 1, 1);
        for (let c = 0; c < 2; c++) { const x = P[c]; for (let i = 0; i < n; i++) x[i] = soft(x[i], 0.5); run(PAR[c], x, n); run(PAR[2 + c], x, n); }
        for (let i = 0; i < n; i++) { const u = from.smash + ((g.smash - from.smash) * (i + 1)) / n; L[i] += P[0][i] * u; R[i] += P[1][i] * u; }
        if (p.tone !== tilt) {
          tilt = p.tone;
          for (let c = 0; c < 2; c++) { coef(TILT[c], 'ls', 300, -0.06 * tilt, 0.6); coef(TILT[2 + c], 'hs', 2800, 0.08 * tilt, 0.6); }
        }
        if (tilt) for (let c = 0; c < 2; c++) { run(TILT[c], c ? R : L, n); run(TILT[2 + c], c ? R : L, n); }
        if (p.drive > 0) {
          // (lopsided, so it adds the even harmonics a valve does; what the push adds in level is taken back)
          const d = p.drive / 100, g = 1 + 7 * d, b = 0.25 * d, z = Math.tanh(b), k = 1 / Math.pow(g, 0.62), m = Math.min(1, 3 * d);
          for (let c = 0; c < 2; c++) { const x = c ? R : L; for (let i = 0; i < n; i++) x[i] += ((Math.tanh(x[i] * g + b) - z) * k - x[i]) * m; }
        }
        cBus([L, R], n, F, 1);
        const mk = db(O.makeup) * db(p.level), m0 = glide('level', mk), cm = O.clip.master;
        for (let i = 0; i < n; i++) {
          const u = m0 + ((mk - m0) * (i + 1)) / n;
          let l = L[i], r = R[i];
          l = (l + (soft(l, cm) - l) * F) * u; r = (r + (soft(r, cm) - r) * F) * u;
          const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r), need = a > CEIL ? CEIL / a : 1;
          while (tail > head && qv[(tail - 1) % RL] >= need) tail--;
          qi[tail % RL] = w; qv[tail % RL] = need; tail++;
          if (qi[head % RL] <= w - LA - 1) head++;
          const lo = qv[head % RL];
          rel = lo < rel ? lo : rel + (lo - rel) * HR;
          const bi = w % LA; bsum += rel - box[bi]; box[bi] = rel;
          if (bi === 0) { bsum = 0; for (let k = 0; k < LA; k++) bsum += box[k]; }
          const y = Math.min(1, bsum / LA);
          dl[w % RL] = l; dr[w % RL] = r;
          const j = w >= LA ? (w - LA) % RL : 0;
          L[i] = w >= LA ? dl[j] * y : 0; R[i] = w >= LA ? dr[j] * y : 0;
          w++;
        }
      },
    };
  },
};
`);
}
