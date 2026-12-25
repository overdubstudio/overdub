// The studio kit builder: drum libraries recorded through a whole set of microphones, laid out for the mixing kernel
// (app/src/devices/builtin/mixkit.js). tools/fetch-kits.js calls it. A recipe (tools/kits/naked-drums.js,
// tools/kits/drskit.js) names the strokes; this mixes each stroke's microphones down to three stems and cuts them all
// from one moment, so they play back in the time and the phase they were recorded in.
//
// The stems. Every one has two channels, and what they hold depends on the piece:
//   close   the drum's own microphones, one a channel: a kick's inside and outside, a snare's top and bottom. A drum with
//           one microphone (toms, hats, the ride) has it on the left; its right is silent (packed, it costs nothing)
//   over    the overhead pair
//   room    the room: one pair, or a pair with a mono room microphone folded in
//
// What a recipe's piece gives:
//   id        the piece the kernel plays
//   strokes   [{ v?, lo?, hi?, f: { mic: path }, db: { mic: dB } }]: where each microphone's file is, and the dB upstream's own mapping
//             plays it at. lo..hi is the velocity range upstream gives its layer; without one, the stroke's own level
//             says how hard it was
//   exp       how the piece's level falls with velocity: 20 * exp * log10(v / 127) dB
//   ref       the microphone a stroke's strength is read from
//   stems     { name: { ch: [[[mic, gain, channel?], ...], [...]], max, fadeMs } }: what each channel sums
//             (gains are literals, signed: a flipped microphone has a negative one)
//
// What each sample's header says: { piece, stem, s (the stroke), v (the velocity it was recorded at, 1-127), lv (its
// strength, dB), gain (what its PCM was scaled by, dB) }. Each stroke is scaled on its own, to -1 dBFS on its loudest
// stem, so a ghost note has as many bits as a backbeat; the kernel takes the scale back out.
import crypto from 'node:crypto';
import { decodeFlac } from '../flac.js';
import { encodeOdk } from '../../app/src/kernel/odk.js';

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const r2 = (x) => Math.round(x * 100) / 100;
const WIN = 882; // 20 ms at 44.1 kHz
const FADE = 441;

/** Every upstream file a recipe plays, in order. */
export const studioFiles = (recipe) => [...new Set(recipe.pieces.flatMap((pc) => pc.strokes.flatMap((s) => Object.values(s.f))))];

export async function buildStudio(recipe, fetchFile) {
  const lic = await fetchFile(recipe, recipe.licenceFile.path, recipe.licenceFile.sha256);
  if (!/^Attribution 4\.0 International/.test(lic.toString('utf8').trim())) throw new Error('the pinned LICENSE is not CC BY 4.0');
  const out = [];
  let inFrames = 0;
  let outFrames = 0;
  for (const pc of recipe.pieces) {
    const strokes = [];
    for (const s of pc.strokes) {
      const mic = {};
      for (const [m, path] of Object.entries(s.f)) {
        const d = decodeFlac(await fetchFile(recipe, path));
        if (d.sr !== recipe.sr) throw new Error(`${path}: ${d.sr} Hz, the kit is ${recipe.sr} Hz`);
        inFrames += d.frames;
        const k = 10 ** ((s.db?.[m] || 0) / 20) / 2 ** (d.bits - 1);
        mic[m] = d.channels.map((c) => Float64Array.from(c, (v) => v * k));
      }
      const ref = mic[pc.ref][0];
      let e = 1e-14;
      const n = Math.min(ref.length, Math.round(0.08 * recipe.sr));
      for (let i = 0; i < n; i++) e += ref[i] * ref[i];
      strokes.push({ ...s, mic, lv: r2(10 * Math.log10(e / n)) });
    }
    // how hard each was hit: its place in its layer, or its own level against the hardest but one
    const byLevel = [...strokes].sort((a, b) => a.lv - b.lv);
    const top = byLevel[Math.max(0, byLevel.length - 2)].lv;
    for (const s of strokes) {
      if (s.hi) {
        const mates = byLevel.filter((q) => q.hi === s.hi);
        s.v = r2(s.lo + ((mates.indexOf(s) + 0.5) / mates.length) * (s.hi - s.lo));
      } else s.v = r2(Math.min(127, 127 * 10 ** ((s.lv - top) / (20 * pc.exp))));
    }
    strokes.sort((a, b) => a.v - b.v);
    for (const [si, s] of strokes.entries()) {
      const stems = Object.entries(pc.stems).map(([name, st]) => {
        const len = Math.max(...st.ch.flat().map(([m]) => s.mic[m][0].length));
        const ch = [0, 1].map((c) => {
          const o = new Float64Array(len);
          for (const [m, g, from = 0] of st.ch[c] || []) {
            const x = s.mic[m][from];
            for (let i = 0; i < x.length; i++) o[i] += x[i] * g;
          }
          return o;
        });
        return { name, st, ch };
      });
      let peak = 0;
      for (const q of stems) for (const c of q.ch) for (const v of c) peak = Math.max(peak, v < 0 ? -v : v);
      const scale = 0.8912509381337456 / peak;
      for (const { name, st, ch } of stems) {
        const pcm = ch.map((c) => Int16Array.from(c, (v) => Math.round(v * scale * 32767)));
        // the tail: after the last 20 ms at or above -72 dBFS, a 10 ms fade; one past `max`, its own longer fade
        const n = pcm[0].length;
        const T2 = 8.24 ** 2 * WIN;
        let end = 0;
        for (let a = Math.floor(n / WIN) * WIN; a >= 0 && !end; a -= WIN)
          for (const c of pcm) {
            let e = 0;
            for (let i = a; i < Math.min(n, a + WIN); i++) e += c[i] * c[i];
            if (e >= T2) end = Math.min(n, a + WIN);
          }
        let frames = Math.min(n, end + FADE);
        let F = FADE;
        const M = Math.round(st.max * recipe.sr);
        if (frames > M) {
          frames = M;
          F = Math.round((st.fadeMs * recipe.sr) / 1000);
        }
        const cut = pcm.map((c) => c.slice(0, frames));
        for (const c of cut)
          for (let i = Math.max(0, frames - F); i < frames; i++) {
            const x = (frames - i) / (F + 1);
            c[i] = Math.round(c[i] * x * x);
          }
        out.push({ id: `${pc.id}.${si}.${name}`, piece: pc.id, stem: name, s: si, v: s.v, lv: s.lv, gain: r2(20 * Math.log10(scale)), ch: cut });
        outFrames += frames;
      }
    }
  }
  const meta = { kind: 'drums', source: recipe.source, repo: recipe.repo, commit: recipe.commit, licence: recipe.licence, licenceUrl: recipe.licenceUrl, credit: recipe.credit, changes: recipe.changes };
  const bytes = encodeOdk({ name: recipe.name, sr: recipe.sr, bits: 16, channels: 2, meta, samples: out });
  return { bytes, hash: 'sha256-' + sha256(bytes), count: out.length, inFrames, outFrames };
}
