// The light kits: Main Room and Red Light for a phone, whose browser closes a tab that holds too much. Made from the full
// kit's own .odk (tools/kits/studio.js built it), never from upstream again: fewer strokes a drum and shorter tails, every
// microphone still there, so the same mix plays it and a song sounds like itself.
//
//   await buildLight(recipe, fullKit) -> { bytes, hash, count, inFrames, outFrames }
//   recipe.light: { keep: { piece: strokes }, tail: { piece or '*': { close, over, room } (seconds, the longest) } }
//
// The strokes kept are the softest, the hardest and the ones spread evenly between, by velocity. A tail cut short gets a
// longer fade (two fifths of what is left), squared like the full kit's, so a cymbal dies away and doesn't stop.
import crypto from 'node:crypto';
import { decodeOdk, encodeOdk } from '../../app/src/kernel/odk.js';

/** Which of n strokes, soft to hard, k of them are. */
export function spread(n, k) {
  if (k >= n) return Array.from({ length: n }, (_, i) => i);
  if (k < 2) return [n - 1];
  return Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / (k - 1)));
}

export async function buildLight(recipe, fullKit) {
  const kit = decodeOdk(await fullKit());
  const { keep, tail } = recipe.light;
  const strokes = {};
  for (const s of kit.samples) strokes[s.piece] = Math.max(strokes[s.piece] || 0, s.s + 1);
  const at = Object.fromEntries(
    Object.entries(strokes).map(([p, n]) => {
      if (!keep[p]) throw new Error(`the light ${recipe.name} doesn't say how many strokes of ${p} it keeps`);
      return [p, new Map(spread(n, keep[p]).map((from, to) => [from, to]))];
    }),
  );
  const samples = [];
  let inFrames = 0;
  let outFrames = 0;
  for (const { at: _at, frames, ch, ...s } of kit.samples) {
    inFrames += frames;
    const to = at[s.piece].get(s.s);
    if (to === undefined) continue;
    const max = Math.round((tail[s.piece]?.[s.stem] ?? tail['*'][s.stem]) * kit.sr);
    const n = Math.min(frames, max);
    const F = n < frames ? Math.round(0.4 * n) : 0;
    const cut = ch.map((c) => {
      const o = c.slice(0, n);
      for (let i = n - F; i < n; i++) {
        const x = (n - i) / (F + 1);
        o[i] = Math.round(o[i] * x * x);
      }
      return o;
    });
    samples.push({ ...s, id: `${s.piece}.${to}.${s.stem}`, s: to, ch: cut });
    outFrames += n;
  }
  const meta = { ...kit.meta, changes: `${kit.meta.changes}; for phones, fewer strokes and shorter tails` };
  const bytes = encodeOdk({ name: `${kit.name} (light)`, sr: kit.sr, bits: 16, channels: 2, meta, samples });
  return { bytes, hash: 'sha256-' + crypto.createHash('sha256').update(bytes).digest('hex'), count: samples.length, inFrames, outFrames };
}
