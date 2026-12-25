// Chord and scale arithmetic for band B: the chords it can hear, what each style and key makes likely, the round of
// chords people tend to play, and which notes are safe over what. Pure tables and small functions.
import { SCALES, parsePc } from '../../../music.js';

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mod = (x, m) => ((x % m) + m) % m;
export const near = (pc, around) => { const p = Math.round(around) + mod(pc - Math.round(around), 12); return p - around > 6 ? p - 12 : p; };
// the lowest-cost octave of a pitch class inside a range, close to `around`
export const inRange = (pc, around, lo, hi) => { let p = near(pc, around); while (p < lo) p += 12; while (p > hi) p -= 12; return p; };

export const QS = ['', 'm', '7', 'maj7', 'm7', 'm7b5', 'dim7', 'sus4', '5', 'aug'];
const IV = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], sus4: [0, 5, 7], 5: [0, 7], aug: [0, 4, 8] };
export const NQ = QS.length, NC = 12 * NQ;
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SHARP_KEYS = new Set([7, 2, 9, 4, 11, 6]);
export const CH = [];
for (let r = 0; r < 12; r++) for (const q of QS) { const iv = IV[q]; CH.push({ i: CH.length, root: r, q, iv, pcs: iv.map((i) => (r + i) % 12), set: new Set(iv.map((i) => (r + i) % 12)), minor: iv.includes(3), third: iv.includes(3) ? 3 : iv.includes(4) ? 4 : null }); }
export const chordId = (root, q) => mod(root, 12) * NQ + QS.indexOf(q);

// any quality a player can name, folded onto the ones the band listens for (its colours stay in `name`)
export function foldQuality(q) {
  if (QS.includes(q)) return q;
  if (/^(m9|m11|m13)$/.test(q)) return 'm7';
  if (q === 'm6') return 'm';
  if (/^maj/.test(q)) return 'maj7';
  if (q === 'dim') return 'm7b5';
  if (/sus/.test(q)) return 'sus4';
  if (/^(6|add9|6\/9)$/.test(q)) return '';
  return /^(7|9|11|13)/.test(q) ? '7' : '';
}

export const isMinor = (scale) => /minor|dorian|phrygian|locrian|blues/i.test(scale || '') && !/major/i.test(scale || '');
export function makeKey(k) {
  const root = parsePc(k.root), scale = SCALES[k.scale] ? k.scale : 'major';
  // the notes the band may colour with: a blues or pentatonic key is five or six notes of a bigger scale
  const iv = scale === 'blues' ? SCALES.mixolydian : scale === 'minorPentatonic' ? SCALES.minor : scale === 'majorPentatonic' || scale === 'chromatic' ? SCALES.major : SCALES[scale];
  const minor = isMinor(scale) && scale !== 'blues', rel = minor ? (root + 3) % 12 : root;
  return { root, scale, minor, blues: scale === 'blues', pcs: new Set(iv.map((i) => (root + i) % 12)), given: k, sharp: SHARP_KEYS.has(rel) || (rel === 0 && false) };
}
export const nameOf = (c, key) => (key && key.sharp ? SHARP : FLAT)[c.root] + c.q;

// how likely a chord is before a note of it is heard: the key, then what the style likes to add
const LIKES = {
  funk: { 7: 0.5, m7: 0.6, '': -0.3, m: -0.2, maj7: -0.3 }, neosoul: { maj7: 0.7, m7: 0.7, 7: 0.3, '': -0.4, m: -0.4 }, rock: { '': 0.5, 5: 0.4, m: 0.3, 7: -0.3, maj7: -1, m7: -0.6 },
  blues: { 7: 1, '': -0.2, m7: 0, maj7: -1.2 }, pop: { '': 0.6, m: 0.6, 7: -0.5, maj7: -0.4, m7: -0.3 }, lofi: { maj7: 0.7, m7: 0.7, 7: 0.1, '': -0.4, m: -0.3 }, jazz: { maj7: 0.6, m7: 0.7, 7: 0.7, m7b5: 0.4, '': -0.8, m: -0.7 }, reggae: { '': 0.5, m: 0.6, 7: -0.3, m7: 0, maj7: -0.4 },
};
const QUIRK = { m7b5: -0.9, dim7: -1.8, sus4: -1.2, 5: -1.4, aug: -2.4 };
export function chordPrior(key, style) {
  const lp = new Float64Array(NC), L = LIKES[style] || LIKES.pop;
  for (const c of CH) {
    const out = c.pcs.filter((p) => !key.pcs.has(p)).length, deg = mod(c.root - key.root, 12);
    let s = [0, -1.3, -2.8, -4.2, -5][out] + (L[c.q] || 0) + (QUIRK[c.q] || 0) + (key.pcs.has(c.root) ? 0 : -0.8);
    if (deg === 0) s += 0.7; else if (deg === 5 || deg === 7) s += 0.35;
    if ((style === 'blues' || style === 'funk') && c.q === '7' && (deg === 0 || deg === 5 || deg === 7)) s = 0.9 + (deg === 0 ? 0.6 : 0.3) - (key.minor && deg === 0 ? 1.6 : 0);
    if (key.minor && deg === 7 && (c.q === '7' || c.q === '')) s = -0.2;
    lp[c.i] = s;
  }
  return normal(lp);
}
export function normal(lp) { let m = -Infinity; for (const x of lp) if (x > m) m = x; let t = 0; const out = new Float64Array(lp.length); for (let i = 0; i < lp.length; i++) { out[i] = Math.exp(lp[i] - m); t += out[i]; } for (let i = 0; i < out.length; i++) out[i] /= t; return out; }

// Rounds of chords people play, as [semitones above the tonic, major|minor|...] a bar each. They start as faint guesses
// and are believed only as far as the player proves them.
const P = (s) => s.split(' ').map((x) => { const m = /^(1[01]|\d)(.*)$/.exec(x); return [+m[1], m[2]]; });
const MAJOR = { pop: ['0 7 9m 5', '0 9m 5 7', '9m 5 0 7', '0 5 9m 7', '0 5 7 5', '0 0 5 7', '0 7 5 5', '5 7 0 9m'], rock: ['0 5 7 5', '0 10 5 0', '0 0 5 7', '0 7 9m 5', '0 7 5 5', '5 0 7 7'], jazz: ['2m7 77 0maj7 0maj7', '0maj7 9m7 2m7 77', '2m7 77 0maj7 97', '4m7 97 2m7 77', '0maj7 0maj7 2m7 77'], neosoul: ['0maj7 9m7 2m7 77', '5maj7 4m7 2m7 0maj7', '2m7 77 0maj7 9m7', '5maj7 4m7 9m7 9m7', '0maj7 4m7 5maj7 5maj7'], reggae: ['0 5 0 5', '0 7 9m 5', '0 5 7 5', '0 2m 0 2m', '0 0 5 5'], funk: ['07 07 57 07', '07 57', '07 07 57 57', '2m7 77'] };
const MINOR = { pop: ['0m 8 3 10', '0m 10 8 10', '0m 5m 8 10', '0m 3 10 8', '0m 8 10 0m', '0m 10 8 7'], rock: ['0m 10 8 10', '0m 3 10 5', '0m 8 10 0m', '0m 10 8 7', '0m 8 3 10'], jazz: ['2m7b5 77 0m7 0m7', '0m7 5m7 2m7b5 77', '0m7 0m7 5m7 0m7'], neosoul: ['0m7 5m7', '8maj7 7m7 5m7 0m7', '0m7 8maj7 5m7 7m7', '5m7 7m7 0m7 0m7', '0m7 57'], reggae: ['0m 5m', '0m 10', '0m 0m 5m 0m', '0m 10 8 7', '0m 5m 0m 7m'], funk: ['0m7 57', '0m7 0m7 57 57', '0m7 0m7 0m7 57', '0m7 5m7'] };
const BLUES = ['07 57 07 07 57 57 07 07 77 57 07 77', '07 07 07 07 57 57 07 07 77 57 07 77', '07 07 07 07 57 57 07 07 77 57 07 07'], MBLUES = ['0m7 5m7 0m7 0m7 5m7 5m7 0m7 0m7 87 77 0m7 77', '0m7 0m7 0m7 0m7 5m7 5m7 0m7 0m7 87 77 0m7 0m7', '0m7 5m7 0m7 0m7 5m7 5m7 0m7 0m7 77 5m7 0m7 77'];
export function rounds(key, style) {
  const st = style === 'lofi' ? 'neosoul' : style, set = style === 'blues' ? (key.minor ? MBLUES : BLUES) : (key.minor ? MINOR : MAJOR)[st] || MAJOR.pop;
  return set.map((s, n) => ({ w: style === 'blues' ? [0.5, 0.3, 0.1][n] : 0.4 / set.length, bars: P(s).map(([d, q]) => smear((key.root + d) % 12, q, style)) }));
}
// 'Am' in a round means the family: Am, Am7, and a little of A5
export function smear(root, q, style = 'pop') {
  const d = new Float64Array(NC), minor = /^m(?!aj)/.test(q), L = LIKES[style] || LIKES.pop, fam = q === 'm7b5' ? ['m7b5', 'm7'] : q === '7' ? ['7', '', '5', 'sus4'] : minor ? ['m', 'm7', '5'] : ['', 'maj7', '7', '5'];
  let t = 0; for (const f of fam) { const w = Math.exp((L[f] || 0) + (f === q ? 1 : 0) - (f === '5' || f === 'sus4' ? 1.5 : 0)); d[chordId(root, f)] = w; t += w; }
  for (let i = 0; i < NC; i++) d[i] /= t; return d;
}
