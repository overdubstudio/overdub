// Notes and chords for the conversation band [core]: which pitches fit a chord in a key, voicings that move by step, and
// the way a chord symbol compares with another. Pure.
import { SCALES, parsePc } from '../../../music.js';
import { parseChord, QUALITIES, isMinorKey } from '../../../jam.js';
import { voice } from '../../../arrange.js';

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const mod = (x, n) => ((x % n) + n) % n;
export const near = (pc, at) => { let p = Math.round(at / 12) * 12 + pc; while (p - at > 6) p -= 12; while (at - p > 6) p += 12; return p; };
export const fold = (p, lo, hi) => { while (p < lo) p += 12; while (p > hi) p -= 12; return p; };

export function keyInfo(key) {
  const k = key && Number.isFinite(parsePc(key.root)) ? key : { root: 'C', scale: 'major' };
  const minor = isMinorKey(k) && k.scale !== 'blues', blues = k.scale === 'blues';
  // the chords of a blues are dominant, and its scale for chord-finding is mixolydian plus the blue notes
  const iv = blues ? [0, 2, 3, 4, 5, 7, 9, 10] : k.scale === 'minorPentatonic' ? SCALES.minor : k.scale === 'majorPentatonic' ? SCALES.major : (SCALES[k.scale] || SCALES.major);
  const tonic = parsePc(k.root), pcs = iv.map((i) => (tonic + i) % 12);
  return { key: k, tonic, minor, blues, iv, pcs, set: new Set(pcs) };
}
const cache = new Map();
export function chordOf(name, key) {
  const id = name + '|' + (key ? key.root + key.scale : '');
  if (!cache.has(id)) {
    const c = parseChord(name, key); if (!c) return null;
    const iv = (QUALITIES[c.quality] || QUALITIES['']).iv.map((i) => i % 12), has = (...a) => a.find((i) => iv.includes(i));
    // third: 3 | 4 | null (a power chord and a sus have none); sev: 10 | 11 | 9 (dim7, 6) | null
    c.iv = iv; c.third = has(4, 3) ?? null; if (iv.includes(4) && iv.includes(3)) c.third = 4;
    c.sev = has(10, 11) ?? null; c.six = iv.includes(9); c.fifth = has(7, 6, 8) ?? 7; c.sus = iv.includes(5) && c.third == null ? 5 : iv.includes(2) && c.third == null ? 2 : null;
    c.pcs = [...new Set(c.pcs)]; cache.set(id, c);
    if (cache.size > 900) cache.delete(cache.keys().next().value);
  }
  return cache.get(id);
}
// the same chord for the purposes of following a song: Am and Am7 are, A5 and A7 are, Am and A aren't
export const alike = (a, b) => !!a && !!b && a.root === b.root && (a.third === b.third || a.third == null || b.third == null);

// The scale a line walks over this chord: the key's notes, moved aside where the chord says otherwise.
export function lineScale(ch, K, style) {
  const s = new Set(K.pcs);
  if (style === 'blues' || K.blues) {
    s.clear(); for (const i of [0, 3, 5, 7, 10]) s.add((K.tonic + i) % 12);
    for (const pc of ch.pcs) { s.add(pc); }
  }
  for (const pc of ch.pcs) if (!s.has(pc)) { for (const o of [1, 11]) if (!ch.pcs.includes((pc + o) % 12)) s.delete((pc + o) % 12); s.add(pc); }
  return s;
}
// a scale tone sitting a semitone over a chord tone: fine to pass through, wrong to land on
export const avoid = (pc, ch) => !ch.pcs.includes(pc) && ch.pcs.some((x) => (pc - x + 12) % 12 === 1);
export function snap(p, set) { for (let d = 0; d < 7; d++) { if (set.has(mod(p - d, 12))) return p - d; if (set.has(mod(p + d, 12))) return p + d; } return p; }
export function stepBy(p, n, set) { let k = Math.abs(n), dir = Math.sign(n); p = snap(p, set); while (k > 0) { p += dir; if (set.has(mod(p, 12))) k--; } return p; }

// The notes of a voicing, by how rich the style likes its chords. n: how many. The root is the bass player's.
export function voicePcs(ch, K, { rich = false, n = 3, rootless = true } = {}) {
  const r = ch.root, at = (i) => (r + i) % 12, dia = (i) => K.set.has(at(i));
  const third = ch.third ?? (ch.sus ?? null), out = [];
  if (third == null) { out.push(r, at(7)); if (n > 2) out.push(rich && dia(2) ? at(2) : r); return [...new Set(out)]; }
  out.push(at(third));
  const sev = ch.sev ?? (K.blues && ch.third === 4 ? 10 : rich && ch.third === 3 && ch.fifth === 7 && dia(10) ? 10 : ch.six ? 9 : null);
  if (sev != null) out.push(at(sev)); else out.push(r);
  if (n > 2) out.push(at(ch.fifth));
  const nine = ch.iv.includes(2) || (rich && dia(2) && ch.fifth === 7);
  if (n > 3) out.push(nine ? at(2) : r);
  if (!rootless && !out.includes(r)) out.push(r);
  return [...new Set(out)].sort((a, b) => mod(a - r, 12) - mod(b - r, 12));
}
export const voiced = (pcs, range, prev, top) => voice(pcs, range, prev && prev.length ? prev : null, top);
// the chord tone to land on when the line is moving `dir`: never the note just played, if there is another nearby
export function land(p, pcs, dir, prev) { let best = null; for (let q = p - 6; q <= p + 6; q++) { if (!pcs.includes(mod(q, 12))) continue; const c = Math.abs(q - p) + (q === prev ? 4 : 0) + (dir && Math.sign(q - prev) !== dir ? 2.2 : 0); if (!best || c < best.c) best = { c, q }; } return best ? best.q : p; }
