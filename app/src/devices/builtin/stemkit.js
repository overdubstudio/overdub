// @ts-check
// The stem kit kernel: a sampled drum kit whose microphones stay apart, so the player balances them (Shop Kit,
// shopkit.js, is the first). stemKitKernel(opts) -> kernel source. It plays an .odk whose samples carry { piece, layer,
// rr, vel, stem, gain, mono? } (tools/kits/stems.js builds one): each stroke is up to three stems, `close`, `over` and
// `room`, cut from one moment, so they sum in the time and the phase they were recorded in.
//
//   pieces    the pieces the kit file names
//   levelOf   piece -> the level param it answers to (`<name>_level`)
//   note      MIDI note -> piece; any other note plays nothing
//   choke     piece -> [group, ms]: a note of that piece fades whatever of its group is ringing within ms
//   offset    piece -> dB against the others; 0 is the recorded balance
//   mix       { close, over, room }: each stem's gain at its fader's 0 dB, dB (the kit's own mix, measured)
//   makeup    the linear gain that brings the kit to the house's level, measured
//   pre       seconds each stroke starts before its attack: declared as latency
//
// The stroke. The kit file's layers give the level curve: a velocity asks for the level a line through the layers'
// measured levels gives it (each layer's mean at its top velocity; a stroke's level is the RMS of its first 150 ms
// through the kit's own mix). The strokes nearest that level are the ones that can play: never either of the piece's
// last two, the nearest two of the rest, and up to two more within 3 dB. One is drawn from the seed and brought to the
// level asked for, with +-0.4 dB and +-4 cents of its own. DYNAMICS then scales how far the levels spread, about the
// piece's hardest layer: the stroke is still the one a drummer would play at that velocity, only its level moves.
//
// The room has its own bus: CRUSH runs a stereo-linked compressor on the room microphones alone (no attack time, so nothing slips past it; a
// release in time with the room), and its makeup holds the room's level as it closes. The host can't hear that bus in a
// voice, so a voice is `busy` while any of its stems still sounds.
//
// Params: tune, decay, level, dynamics, damp, view, close, over, room, crush, tone and each `<name>_level`. The output
// runs through the sampled kits' stereo-linked true-peak limiter (drumsampler.js). A missing kit plays nothing.
import { LIMITER_RUN, LIMITER_SETUP } from './drumsampler.js';
import { kernel } from './lib.js';

export function stemKitKernel({ pieces, levelOf, note, choke, offset, mix, makeup, pre, poly = 28 }) {
  return kernel(String.raw`
const PIECES = ${JSON.stringify(pieces)};
const LEVEL_OF = ${JSON.stringify(levelOf)};
const NOTE = ${JSON.stringify(note)};
const CHOKE = ${JSON.stringify(choke)};    // piece -> [group, ms]
const OFFSET = ${JSON.stringify(offset)};   // piece -> dB
const STEMS = ['close', 'over', 'room'];
const MIX = ${JSON.stringify([mix.close, mix.over, mix.room])}.map((d) => Math.pow(10, d / 20));
const MAKEUP = ${makeup};
const NEAR = 3;             // dB: how far from the level asked for a third and fourth stroke may be
const KN = 1 / 32768;       // 16-bit to float, exactly
const dbx = (d) => (d <= -39.9 ? 0 : Math.pow(10, d / 20));
const ceil = (x) => { const a = x < 0 ? -x : x; if (a <= 0.89) return x; const y = 0.89 + 0.1 * Math.tanh((a - 0.89) / 0.1); return x < 0 ? -y : y; };
// a 4-point Hermite read of an Int16Array (exactly x[i] when the position is whole)
const herm = (x, i, f, n) => {
  const x0 = i < n ? x[i] : 0;
  if (f === 0) return x0;
  const xm = i > 0 && i - 1 < n ? x[i - 1] : 0, x1 = i + 1 < n ? x[i + 1] : 0, x2 = i + 2 < n ? x[i + 2] : 0;
  const c1 = 0.5 * (x1 - xm), c2 = xm - 2.5 * x0 + 2 * x1 - 0.5 * x2, c3 = 0.5 * (x2 - xm) + 1.5 * (x0 - x1);
  return ((c3 * f + c2) * f + c1) * f + x0;
};

return {
  poly: ${poly},
  create({ sr, seed, data }) {
    const kit = data && data.kit;
    if (!kit || !kit.samples || !kit.samples.length) return { voice() { return { start() {}, release() {}, render() { return false; } }; } };
    const RATE = kit.sr / sr;
    // piece -> { top, lv (each layer's top velocity and mean level, dB), st: its strokes, soft to hard }
    const K = {};
    for (const s of kit.samples) {
      const k = K[s.piece] || (K[s.piece] = { top: [], lv: [], st: [], by: {} });
      const id = s.layer + '.' + s.rr;
      let q = k.by[id];
      if (!q) { q = k.by[id] = { layer: s.layer, lv: 0, back: Math.pow(10, -s.gain / 20), stem: [null, null, null] }; k.st.push(q); }
      k.top[s.layer] = s.vel / 127;
      q.stem[STEMS.indexOf(s.stem)] = { L: s.ch[0], R: s.mono ? s.ch[0] : s.ch[1], n: s.frames };
    }
    const W = Math.round(0.15 * kit.sr);
    for (const p in K) {
      const k = K[p], sum = k.top.map(() => 0), cnt = k.top.map(() => 0);
      for (const q of k.st) {
        let e = 1e-9;
        for (let i = 0; i < W; i++) {
          let l = 0, r = 0;
          for (let j = 0; j < 3; j++) { const x = q.stem[j]; if (x && i < x.n) { l += x.L[i] * MIX[j]; r += x.R[i] * MIX[j]; } }
          e += l * l + r * r;
        }
        q.lv = 10 * Math.log10(e / (2 * W)) + 20 * Math.log10(KN * q.back);
        sum[q.layer] += q.lv; cnt[q.layer]++;
      }
      k.lv = sum.map((x, i) => x / cnt[i]);
    }
    const levelAt = (k, v) => {
      const T = k.top, L = k.lv;
      if (v <= T[0]) return L[0] + 20 * Math.log10(Math.max(0.02, v) / T[0]);
      for (let i = 1; i < T.length; i++) if (v <= T[i]) return L[i - 1] + (L[i] - L[i - 1]) * (v - T[i - 1]) / (T[i] - T[i - 1]);
      return L[L.length - 1];
    };
    const RR = new Uint32Array(1); RR[0] = (seed ^ 0x5eed) >>> 0 || 7;
    const draw = () => (RR[0] = (Math.imul(RR[0], 1664525) + 1013904223) >>> 0) / 4294967296;
    const H1 = {}, H2 = {};      // each piece's last two strokes
    const NI = new Int32Array(4), ND = new Float64Array(4);
    // the stroke for a level: an index into the piece's strokes
    function pick(piece, k, want) {
      let c = 0;
      for (let i = 0; i < k.st.length; i++) {
        if (i === H1[piece] || i === H2[piece]) continue;
        const d = Math.abs(k.st[i].lv - want);
        let j = c < 4 ? c++ : d < ND[3] ? 3 : -1;
        if (j < 0) continue;
        while (j > 0 && ND[j - 1] > d) { ND[j] = ND[j - 1]; NI[j] = NI[j - 1]; j--; }
        ND[j] = d; NI[j] = i;
      }
      if (!c) return 0;
      let m = Math.min(2, c);
      while (m < c && ND[m] <= NEAR) m++;
      const i = NI[Math.floor(draw() * m)];
      H2[piece] = H1[piece]; H1[piece] = i;
      return i;
    }
    const FI = Math.round(0.0005 * sr), PRE = Math.round(${pre} * sr);
    const ringing = [];
    // the room's bus: every voice's room stem over this block, and the compressor's state
    const RL = new Float64Array(1024), RR_ = new Float64Array(1024), SENDERS = [];
    let blk = 0, env = 0;
    const cR = 1 - Math.exp(-1 / (0.11 * sr));
    let lpL = 0, lpR = 0;
    const aLP = 1 - Math.exp(-2 * Math.PI * 900 / sr);
${LIMITER_SETUP}

    function voice() {
      const rd = [0, 1, 2].map(() => ({ x: null, bus: 0, pos: 0, g: -1 }));
      let nr = 0, piece = '', rate = 1, gain = 1, env1 = 1, hold = 0, k = 1, fade = 0, fadeN = 0, on = false, t = 0;
      const SL = new Float64Array(1024), SR = new Float64Array(1024);
      const self = {
        piece: '', SL, SR, b: -1, c: 0, st: -1, busy: false,
        choke(ms) { if (!on) return; const n = Math.max(1, Math.round(ms * 0.001 * sr)); if (!fadeN || n < fade) { fade = n; fadeN = n; } },
        start(pitch, vel, p) {
          piece = NOTE[pitch] || ''; self.piece = piece; on = false; nr = 0; fade = 0; fadeN = 0; t = 0; env1 = 1;
          const at = ringing.indexOf(self); if (at >= 0) ringing.splice(at, 1);
          // (a voice taken for a new note mid-block: what it sent before goes into the room now, at the block's start)
          if (self.b === blk && self.c > 0) { for (let i = 0; i < self.c && i < 1024; i++) { RL[i] += SL[i]; RR_[i] += SR[i]; } self.c = 0; }
          self.st = blk;
          const kp = K[piece];
          if (!kp) return;
          const v = vel < 0 ? 0 : vel > 1 ? 1 : vel, want = levelAt(kp, v), q = kp.st[pick(piece, kp, want)], top = kp.lv[kp.lv.length - 1];
          const out = top + (want - top) * p.dynamics / 100;
          gain = MAKEUP * KN * q.back * Math.pow(10, (out - q.lv + (OFFSET[piece] || 0) + 0.4 * (2 * draw() - 1)) / 20);
          rate = RATE * Math.pow(2, p.tune / 12 + 4 * (2 * draw() - 1) / 1200);
          let len = 0;
          for (let j = 0; j < 3; j++) if (q.stem[j]) { const R = rd[nr++]; R.x = q.stem[j]; R.bus = j; R.pos = 0; R.g = -1; len = Math.max(len, R.x.n / kit.sr); }
          const d = p.decay / 100;
          if (piece === 'kick' && p.damp > 0) {
            // the kick's blanket: held for a moment, then a T60 from 1.2 s (barely there) down to 0.12 s
            const T = 1.2 * Math.pow(0.1, p.damp / 100);
            hold = Math.round(0.25 * T * sr); k = Math.pow(10, -3 / (T * sr));
          } else { hold = Infinity; k = 1; }
          if (d < 0.999) {
            const h2 = Math.round(d * d * len * 0.5 * sr), k2 = Math.exp(-1 / ((0.004 + d * d * len * 0.15) * sr));
            hold = Math.min(hold, h2); k = Math.min(k, k2);
          }
          const hc = CHOKE[piece];
          let same = 0;
          for (let j = ringing.length - 1; j >= 0; j--) {
            const o = ringing[j], oc = CHOKE[o.piece];
            if (hc && oc && oc[0] === hc[0]) o.choke(hc[1]);
            else if (o.piece === piece && ++same >= 3) o.choke(50);
          }
          ringing.push(self);
          on = true;
        },
        release() {},
        stop() { on = false; const i = ringing.indexOf(self); if (i >= 0) ringing.splice(i, 1); },
        render(Lo, Ro, n, p) {
          if (!on) return false;
          if (self.b !== blk) { self.b = blk; self.c = 0; SENDERS.push(self); }
          const c = self.c, lv = gain * dbx(p[LEVEL_OF[piece] + '_level']), swap = p.view === 1;
          for (let i = c; i < c + n && i < 1024; i++) { SL[i] = 0; SR[i] = 0; }
          let alive = false;
          for (let j = 0; j < nr; j++) {
            const R = rd[j], x = R.x, xn = x.n, xL = swap ? x.R : x.L, xR = swap ? x.L : x.R, room = R.bus === 2;
            const to = lv * (room ? 1 : MIX[R.bus] * dbx(R.bus ? p.over : p.close));
            if (R.g < 0) R.g = to;   // (a fader moved while the stroke rings glides over the block)
            const dg = (to - R.g) / n, oL = room ? SL : Lo, oR = room ? SR : Ro, oo = room ? c : 0;
            let pos = R.pos, g = R.g, e = env1, h = hold - t, f = fade;
            for (let i = 0; i < n; i++) {
              if (pos >= xn) break;
              g += dg;
              let a = g;
              if (t + i < FI) a *= (t + i) / FI;
              if (h <= 0) { e *= k; a *= e; } else h--;
              if (fadeN) { if (f <= 0) a = 0; else { a *= f / fadeN; f--; } }
              if (rate === 1) { oL[oo + i] += xL[pos] * a; oR[oo + i] += xR[pos] * a; pos += 1; }
              else { const ip = Math.floor(pos), fr = pos - ip; oL[oo + i] += herm(xL, ip, fr, xn) * a; oR[oo + i] += herm(xR, ip, fr, xn) * a; pos += rate; }
            }
            R.pos = pos; R.g = to;
            if (pos < xn) alive = true;
          }
          self.c = c + n;
          for (let i = 0; i < n; i++) { if (hold - t <= 0) env1 *= k; t++; if (fadeN && fade > 0) fade--; }
          if ((fadeN && fade <= 0) || env1 < 1e-4) alive = false;
          if (!alive) self.stop();
          self.busy = alive;
          return alive;
        },
      };
      return self;
    }
    let rg = -1, lg = -1;
    return {
      voice,
      latency: LA + TT + PRE,
      process(L, R, n, p) {
        // the room's bus (a voice that started in this block played its last frames), crushed, into the kit
        for (let s = 0; s < SENDERS.length; s++) { const o = SENDERS[s], off = o.st === blk ? n - o.c : 0; for (let i = 0; i < o.c && off + i < n; i++) if (off + i >= 0) { RL[off + i] += o.SL[i]; RR_[off + i] += o.SR[i]; } }
        SENDERS.length = 0;
        const C = p.crush / 100, rt = MIX[2] * dbx(p.room), lt = dbx(p.level);
        if (rg < 0) { rg = rt; lg = lt; }
        const drg = (rt - rg) / n, dlg = (lt - lg) / n;
        const thr = Math.pow(10, -(8 + 26 * C) / 20), pw = 0.9 * Math.min(1, 3 * C), up = Math.pow(10, CRUSH_UP(C) / 20);
        for (let i = 0; i < n; i++) {
          rg += drg;
          let l = RL[i], r = RR_[i];
          RL[i] = 0; RR_[i] = 0;
          const al = l < 0 ? -l : l, ar = r < 0 ? -r : r, a = al > ar ? al : ar;
          env = a > env ? a : env + cR * (a - env);
          if (C > 0) { const g = (env > thr ? Math.pow(thr / env, pw) : 1) * up; l *= g; r *= g; }
          L[i] += l * rg; R[i] += r * rg;
        }
        blk++;
        const T = p.tone / 100;
        const gh = Math.pow(10, T * 6 / 20), gl = 1 / gh, flat = T > -1e-4 && T < 1e-4;
        let hsum = 0; for (let k = 0; k < boxN; k++) hsum += hb[(lw - k) & LM];
        for (let i = 0; i < n; i++) {
          lg += dlg;
          let l = L[i] * lg, r = R[i] * lg;
          lpL += aLP * (l - lpL); lpR += aLP * (r - lpR);
          if (!flat) { l = lpL * gl + (l - lpL) * gh; r = lpR * gl + (r - lpR) * gh; }
${LIMITER_RUN}
        }
      },
    };
  },
};
// CRUSH's makeup, dB: what holds the room's loudness on the drum phrase within 1 LU as it closes, measured
function CRUSH_UP(c) { return 22.5 * c; }
`);
}
