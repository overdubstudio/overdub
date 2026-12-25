// Hands. Keys: rootless or triad voicings chosen for the smallest move from the last one, open at the bottom, with a top
// line that steps. Guitar: shapes that lie under a hand on six strings in standard tuning. Both ask the harmony how
// likely each note is to belong, and leave out the ones that might not.
import { clamp, mod } from './theory.js';

const RICH = new Set(['jazz', 'neosoul', 'lofi', 'funk']);
// the pitch classes worth playing, most telling first
export function tones(v, c, n) {
  const K = c.H.key, pcs = [], r = v.root, rich = RICH.has(c.style), has = (iv) => v.set.has((r + iv) % 12), add = (iv, min = 0.42) => { const pc = (r + iv) % 12; if (!pcs.includes(pc) && v.memb[pc] >= min) pcs.push(pc); };
  const colour = (iv) => { const pc = (r + iv) % 12; if (!pcs.includes(pc) && K.pcs.has(pc) && v.clash[pc] < 0.12 && v.conf > 0.8) pcs.push(pc); };
  if (v.third) add(v.third); if (has(10)) add(10); if (has(11)) add(11); if (has(9)) add(9);
  if (rich) { if (!has(10) && !has(11) && !has(9) && v.q !== '5' && v.q !== 'sus4') { if (K.pcs.has((r + 10) % 12)) colour(10); else colour(11); } if (v.q !== 'm7b5' && v.q !== 'dim7') colour(2); }
  if (has(5)) add(5); if (has(7)) add(7); if (has(6)) add(6); if (has(8)) add(8);
  if (pcs.length < n || !rich) add(0);
  if (!rich && c.style === 'pop' && c.section !== 'verse' && v.q === '') colour(2);
  if (pcs.length < 2) { const by = [...v.memb].map((m, i) => [m, i]).sort((a, b) => b[0] - a[0]); for (const [, i] of by) { if (pcs.length >= 2) break; if (!pcs.includes(i)) pcs.push(i); } }
  return pcs.slice(0, n);
}
export function voice(pcs, prev, centre, lo = 48, hi = 79) {
  const out = []; let best = null, bc = Infinity;
  const rec = (i, low, used) => { if (i === pcs.length) { out.push([...used]); return; } void low; };
  void rec;
  const P = [...pcs];
  for (let base = lo; base <= hi - 7; base++) {
    if (!P.includes(mod(base, 12))) continue;
    // close position from here, then the same with the second voice from the top dropped or the second lifted
    const close = [base]; const rest = P.filter((x) => x !== mod(base, 12)).map((x) => base + mod(x - base, 12)).sort((a, b) => a - b); close.push(...rest);
    const alts = [close]; if (close.length >= 4) { const d = [...close]; const x = d.splice(d.length - 2, 1)[0] - 12; if (x >= lo) alts.push([x, ...d].sort((a, b) => a - b)); } if (close.length === 3) alts.push([close[0], close[2], close[1] + 12]);
    for (const a of alts) {
      if (a[a.length - 1] > hi) continue; let k = Math.abs(a.reduce((x, y) => x + y, 0) / a.length - centre) * 0.32;
      if (prev && prev.length) { for (const p of a) k += Math.min(...prev.map((q) => Math.abs(q - p))) * 0.55; for (const q of prev) k += Math.min(...a.map((p) => Math.abs(q - p))) * 0.35; const top = Math.abs(a[a.length - 1] - prev[prev.length - 1]); k += top * 0.6 + (top > 4 ? 2 : 0); }
      for (let i = 1; i < a.length; i++) { const g = a[i] - a[i - 1]; if (a[i - 1] < 52 && g < 5) k += 2.5; if (g === 1) k += i === a.length - 1 ? 3 : 0.7; if (g > 12) k += 2; }
      if (k < bc) { bc = k; best = a; }
    }
  }
  return best || P.map((x) => 60 + x);
}

// shapes as [string's open pitch, offsets above the root on that string]
const SH = {
  '': [[40, [0, 7, 12, 16, 19, 24]], [45, [0, 7, 12, 16, 19]], [50, [0, 7, 12, 16]]], m: [[40, [0, 7, 12, 15, 19, 24]], [45, [0, 7, 12, 15, 19]], [50, [0, 7, 12, 15]]],
  7: [[40, [0, 7, 10, 16, 19, 24]], [45, [0, 7, 10, 16, 19]], [50, [0, 7, 10, 16]]], m7: [[40, [0, 7, 10, 15, 19, 24]], [45, [0, 7, 10, 15, 19]], [50, [0, 7, 10, 15]]],
  maj7: [[40, [0, 11, 16, 19]], [45, [0, 7, 11, 16, 19]], [50, [0, 7, 11, 16]]], m7b5: [[40, [0, 10, 15, 18]], [45, [0, 6, 10, 15]], [50, [0, 6, 10, 15]]], dim7: [[40, [0, 9, 15, 18]], [45, [0, 6, 9, 15]], [50, [0, 6, 9, 15]]],
  sus4: [[40, [0, 7, 12, 17, 19, 24]], [45, [0, 7, 12, 17, 19]], [50, [0, 7, 12, 17]]], 5: [[40, [0, 7, 12]], [45, [0, 7, 12]], [50, [0, 7, 12]]], aug: [[40, [0, 8, 12, 16]], [45, [0, 8, 12, 16]], [50, [0, 8, 12, 16]]],
};
export function guitarShape(v, kind, prev, c) {
  let q = v.q, best = null, bc = Infinity; if (kind === 'power' && !(c.level < 2 && c.e < 0.45)) q = '5';
  if (v.conf < 0.6) q = v.third && v.memb[(v.root + v.third) % 12] > 0.6 ? (v.minor ? 'm' : '') : '5';
  if (kind === 'power' && q !== '5') kind = 'top4';
  for (const [open, iv] of SH[q]) for (let f = mod(v.root - open, 12); f <= 14; f += 12) {
    let a = iv.map((i) => open + f + i); if (kind === 'top3') a = a.slice(-3); else if (kind === 'top4') a = a.slice(-4); else if (kind === 'shell') a = iv.length > 3 ? [a[0], ...(iv.includes(10) || iv.includes(11) || iv.includes(9) ? [open + f + (iv.find((i) => i === 9 || i === 10 || i === 11)), open + f + (iv.find((i) => i > 11 && i < 18 && i !== 12) ?? 16)] : a.slice(2, 4))] : a;
    if (kind === 'power' && a[0] > 52) continue; const ctr = a.reduce((x, y) => x + y, 0) / a.length; if (a[a.length - 1] > 84) continue;
    const aim = kind === 'power' ? 46 : kind === 'shell' ? 54 : c.gtrAt; let k = Math.abs(ctr - aim) * 0.35 + (prev ? Math.abs(ctr - prev.reduce((x, y) => x + y, 0) / prev.length) * 0.7 : 0);
    if (kind === 'top3' && a[0] < 50) k += 3; if (k < bc) { bc = k; best = a; }
  }
  return [...new Set(best || [52, 59])];
}
export const mid = (a) => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : 60);
export { clamp };
