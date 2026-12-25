// The stem drum builder, for a kit whose microphones stay apart so the player can balance them (Shop Kit,
// tools/kits/virtuosity-mics.js). tools/fetch-kits.js calls it. Where blend.js mixes a stroke's microphones into one
// stereo sample, this one writes each microphone (or pair) as its own sample, all cut from the same moment, so they
// play back in the time and the phase they were recorded in. Integer output and one fixed order of arithmetic, so the
// same upstream bytes always build the same .odk.
//
// What a piece gives:
//   id                 the piece the kernel plays
//   layers             [{ vel, takes: [name, ...] }]: the layer's top velocity (MIDI 0-127) and its strokes, soft to hard
//   dir                the upstream folder its strokes are in
//   mics               { stem: { from, mono?, max?, fadeMs? } }: the stems it has; `from` the upstream microphone, `mono`
//                      folds a pair to one channel, `max` and `fadeMs` a longer stem's cut (seconds) and its fade
//   trim               dBFS after scaling (default -66): a stem's tail is cut after the last 960-frame window at or above
//                      it (either channel), then faded over 480 frames
//   onset              the stem the stroke's attack is read from (default the first)
//
// Every stem of every stroke of a piece is scaled by one factor, which brings the loudest of them to -1 dBFS: the
// microphones keep their recorded balance and the strokes their recorded distance. `gain` in the piece's samples is
// that factor in dB, so the kernel can put the pieces back at their recorded levels against each other.
//
// Every stem of a stroke is cut from one frame, PRE before the stroke's attack in its `onset` stem (the first frame
// within 20 dB of that stem's peak), so `start` is 0 and the kernel declares PRE as latency. The overheads and the
// room arrive later than the close microphone by the air between them, as they did in the room.
// A one-channel stem has a silent second channel (it costs nothing once packed), and says `mono: 1`.
import crypto from 'node:crypto';
import { decodeFlac } from '../flac.js';
import { encodeOdk } from '../../app/src/kernel/odk.js';
import { qaInstrument, qaSample } from './qa.js';

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const WIN = 960;
const FADE = 480;

export const stemPath = (pc, mic, take) => `Samples/${mic.from}/${pc.dir}/${mic.from}_${take}.flac`;

// every upstream file a recipe's pieces name, in order (the recipe's `files` must pin each one)
export function stemFiles(recipe) {
  const out = [];
  for (const pc of recipe.pieces)
    for (const L of pc.layers) for (const t of L.takes) for (const m of Object.values(pc.mics)) out.push(stemPath(pc, m, t));
  return out;
}

export async function buildStems(recipe, fetchFile) {
  const lic = await fetchFile(recipe, recipe.licenceFile.path, recipe.licenceFile.sha256);
  if (!/CC0 1\.0 Universal/.test(lic.toString('utf8'))) throw new Error('the pinned LICENSE is not CC0 1.0 Universal');
  for (const f of stemFiles(recipe)) if (!recipe.files[f]) throw new Error(`the recipe names ${f} but doesn't pin it`);
  const sr = recipe.sr;
  const PRE = Math.round(recipe.pre * sr);
  const out = [];
  const rows = [];
  let inFrames = 0;
  let outFrames = 0;
  for (const [pi, pc] of recipe.pieces.entries()) {
    const strokes = [];
    let peak = 0;
    for (const [li, L] of pc.layers.entries()) {
      for (const [ri, take] of L.takes.entries()) {
        const stems = {};
        for (const [name, m] of Object.entries(pc.mics)) {
          const file = stemPath(pc, m, take);
          const b = await fetchFile(recipe, file);
          const d = decodeFlac(b);
          if (d.sr !== sr) throw new Error(`${file}: ${d.sr} Hz, the kit is ${sr} Hz`);
          if (d.bits !== 24) throw new Error(`${file}: ${d.bits}-bit; this builder takes 24-bit sources`);
          let ch = d.channels;
          // (a pair folded to one channel: the sum, halved when it is scaled)
          if (m.mono && ch.length > 1) ch = [Float64Array.from(ch[0], (v, i) => (v + d.channels[1][i]) / 2)];
          for (const c of ch) for (const v of c) peak = Math.max(peak, v < 0 ? -v : v);
          inFrames += d.frames;
          stems[name] = { m, ch, frames: d.frames, file, hash: sha256(b) };
        }
        strokes.push({ li, ri, vel: L.vel, stems });
      }
    }
    const scale = (32767 * 0.8912509381337456) / peak; // (-1 dBFS: a literal, so no engine's pow can move a rounding)
    const gain = Math.round(2000 * Math.log10((scale * 8388608) / 32768)) / 100;
    const T2 = (32768 * 10 ** ((pc.trim ?? -66) / 20)) ** 2 * WIN;
    for (const s of strokes) {
      const ref = s.stems[pc.onset || Object.keys(pc.mics)[0]];
      let pk = 0;
      for (const c of ref.ch) for (const v of c) pk = Math.max(pk, v < 0 ? -v : v);
      let att = 0;
      while (!ref.ch.some((c) => Math.abs(c[att]) * 10 >= pk)) att++;
      const from = Math.max(0, att - PRE);
      const id = `${pc.id}.${s.li}.${s.ri}`;
      for (const [name, st] of Object.entries(s.stems)) {
        const n = st.frames - from;
        const ch = st.ch.map((c) => {
          const o = new Int16Array(n);
          for (let i = 0; i < n; i++) o[i] = Math.round(c[from + i] * scale);
          return o;
        });
        if (st === ref) {
          const q = [...ch, ...(ch.length < 2 ? [ch[0]] : [])].map((c) => Int32Array.from(c));
          rows.push({ id, key: pi, layer: s.li, rr: s.ri, hash: st.hash, qa: qaSample({ ch: q, bits: 16, sr }, { key: 60, tuning: false }) });
        }
        // the tail: after the last window at or above the trim, a 480-frame fade; one past `max`, its own fade
        let end = 0;
        for (let a = Math.floor(n / WIN) * WIN; a >= 0 && !end; a -= WIN) {
          for (const c of ch) {
            let e = 0;
            for (let i = a; i < Math.min(n, a + WIN); i++) e += c[i] * c[i];
            if (e >= T2) end = Math.min(n, a + WIN);
          }
        }
        let frames = Math.min(n, end + FADE);
        let F = FADE;
        const M = st.m.max ? Math.round(st.m.max * sr) : 0;
        if (M && frames > M) {
          frames = M;
          F = Math.round(((st.m.fadeMs ?? 50) * sr) / 1000);
        }
        const cut = ch.map((c) => c.slice(0, frames));
        for (const c of cut) for (let i = Math.max(0, frames - F); i < frames; i++) c[i] = Math.round((c[i] * (frames - i)) / (F + 1));
        const mono = cut.length < 2;
        if (mono) cut.push(new Int16Array(frames));
        out.push({ id: `${id}.${name}`, piece: pc.id, layer: s.li, rr: s.ri, vel: s.vel, stem: name, ...(mono ? { mono: 1 } : {}), gain, start: 0, src: st.file, ch: cut });
        outFrames += frames;
      }
    }
  }
  const meta = {
    kind: 'drums', source: recipe.source, repo: recipe.repo, commit: recipe.commit, licence: recipe.licence, credit: recipe.credit,
    trim: recipe.trimNote, stems: recipe.stemNote, onset: `each stroke starts ${recipe.pre * 1000} ms before its attack, every microphone from the same moment`,
  };
  const bytes = encodeOdk({ name: recipe.name, sr, bits: 16, channels: 2, meta, samples: out });
  return { bytes, hash: 'sha256-' + sha256(bytes), count: out.length, inFrames, outFrames, qa: qaInstrument(rows, recipe.waive || [], { drums: true }) };
}
