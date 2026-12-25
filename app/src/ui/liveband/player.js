// What you can play in the Band room with nothing plugged in, and the stand-in that plays when nobody does [ui, pure].
//
//   padsFor(key, style) -> 7 chords, one on each note of the key: { name, roman, degree }, in the style's own colour
//       (sevenths in funk, soul, jazz and lo-fi; dominant sevenths on I, IV and V in a blues; plain triads in rock)
//   voicing(name, sound) -> pitches, low to high, as a hand would hold them ('guitar': a bass note and strings over it;
//       'keys': a root in the left hand, the chord round middle C)
//   leadNotes(key, n, lo) -> [{ p, name }] n rising notes that sit over every chord of the key (its pentatonic; a blues
//       key's keeps the blue note)
//   standIn({ key, style, bars, seed }) -> [{ t, p, d, v }]   a scripted player, in beats: a verse that leaves room, a lead
//       line, a chorus that leans in, two bars of silence, a softer last verse. It says nothing to the band but its notes.
import { SCALES, parsePc, scalePcs } from '../../core/music.js';
import { parseChord, isMinorKey, spellIn, pentatonicFor } from '../../core/jam.js';
import { rng } from '../../core/transforms.js';

const SEVENTHS = new Set(['funk', 'neosoul', 'jazz', 'lofi']);
// a blues has its own seven: dominant sevenths on the changes and on the flat third and seventh, two minors between
const BLUES = [[0, '7', 'I'], [2, 'm7', 'ii'], [3, '7', 'bIII'], [5, '7', 'IV'], [7, '7', 'V'], [9, 'm7', 'vi'], [10, '7', 'bVII']];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function padsFor(key, style = 'pop') {
  const k = key || { root: 'C', scale: 'major' }, root = parsePc(k.root), minor = isMinorKey(k), blues = style === 'blues' || k.scale === 'blues';
  // (a five or six note scale has no chord on every step: the seven note one it sits in does)
  if (k.scale === 'blues') return BLUES.map(([iv, q, roman], i) => ({ name: spellIn((root + iv) % 12, k) + q, roman, degree: i + 1 }));
  const sc = SCALES[k.scale]?.length === 7 ? SCALES[k.scale] : minor ? SCALES.minor : SCALES.major;
  return sc.map((iv, i) => {
    const at = (n) => (sc[(i + n) % 7] - iv + 24) % 12, third = at(2), fifth = at(4), seventh = at(6);
    let q = fifth === 6 ? 'dim' : third === 3 ? 'm' : '';
    if (blues && [0, 3, 4].includes(i)) q = minor && i !== 4 ? 'm7' : '7';
    else if (SEVENTHS.has(style)) q = fifth === 6 ? 'm7b5' : third === 3 ? 'm7' : seventh === 11 ? 'maj7' : '7';
    const low = q.startsWith('m') && !q.startsWith('maj') || q === 'dim';
    return { name: spellIn((root + iv) % 12, k) + q, roman: (low ? ROMAN[i].toLowerCase() : ROMAN[i]) + (q === 'dim' || q === 'm7b5' ? '°' : ''), degree: i + 1 };
  });
}

const near = (pc, a) => { let p = Math.round(a / 12) * 12 + pc; while (p - a > 6) p -= 12; while (a - p >= 6) p += 12; return p; };
export function voicing(name, sound = 'guitar') {
  const c = parseChord(name);
  if (!c) return [];
  if (sound === 'keys') return [...new Set([near(c.bass, 45), ...c.pcs.map((pc) => near(pc, 62))])].sort((a, b) => a - b);
  // a guitar's: the bass on the low strings (E2 to D#3), its fifth, then the chord up from there, a string each
  let low = 40; while (low % 12 !== c.bass) low++;
  const fifth = c.pcs.find((pc) => (pc - c.root + 12) % 12 === 7), out = [low];
  let p = low + 5;
  for (let s = 1; s < 6 && p < 77; s++) {
    let q = p; const fits = (x) => c.pcs.includes(x % 12) && !(s === 1 && fifth != null && x % 12 !== fifth && x - low < 8);
    while (!fits(q) && q < p + 12) q++;
    out.push(q); p = q + 3;
  }
  return out.filter((x) => x <= 76);
}

export function leadNotes(key, n = 12, lo = 60) {
  const k = key || { root: 'C', scale: 'major' }, root = parsePc(k.root);
  const pcs = k.scale === 'blues' ? scalePcs(k) : pentatonicFor(k).pcs, out = [];
  let p = lo; while (p % 12 !== root) p++;
  if (p - lo > 7) p -= 12;
  for (; out.length < n; p++) if (pcs.includes(p % 12)) out.push({ p, name: spellIn(p % 12, k), root: p % 12 === root });
  return out;
}

const COMP = {
  funk: [[0, 0.3, 1], [0.75, 0.15, 0.7], [1.5, 0.15, 0.8], [2.5, 0.2, 0.85], [2.75, 0.15, 0.6], [3.5, 0.2, 0.7]], neosoul: [[0, 1.6, 1], [1.75, 0.9, 0.75], [3.25, 0.5, 0.6]],
  rock: [[0, 0.45, 1], [0.5, 0.4, 0.75], [1, 0.45, 0.85], [1.5, 0.4, 0.75], [2, 0.45, 0.95], [2.5, 0.4, 0.75], [3, 0.45, 0.85], [3.5, 0.4, 0.8]], blues: [[0, 0.6, 1], [0.67, 0.3, 0.7], [2, 0.6, 0.9], [2.67, 0.3, 0.7]],
  pop: [[0, 0.9, 1], [1, 0.4, 0.7], [1.5, 0.4, 0.75], [2.5, 0.4, 0.8], [3, 0.4, 0.7], [3.5, 0.4, 0.75]], lofi: [[0, 1.8, 1], [2.5, 1.2, 0.75]], jazz: [[0, 0.7, 0.9], [1.67, 0.3, 0.8], [3, 0.7, 0.7]], reggae: [[1, 0.2, 0.9], [2, 0.2, 0.8], [3, 0.2, 0.9]],
};
const VERSE = { minor: [0, 0, 3, 3], major: [0, 4, 5, 3], blues: [0, 3, 0, 0] }, CHORUS = { minor: [5, 6, 0, 0], major: [3, 4, 0, 5], blues: [3, 3, 0, 4] };

export function standIn({ key, style = 'pop', bars = 32, seed = 1, sound = 'guitar' }) {
  const R = rng(`stand-in:${style}:${seed}`), pads = padsFor(key, style), mode = style === 'blues' ? 'blues' : isMinorKey(key) ? 'minor' : 'major', comp = COMP[style] || COMP.pop, out = [];
  const lead = leadNotes(key, 11, 62), add = (t, p, d, v) => out.push({ t: Math.max(0, t + (R() + R() - 1) * 0.02), p, d: d * (0.92 + 0.12 * R()), v: Math.max(0.1, Math.min(1, v * (0.93 + 0.14 * R()))) });
  let at = 4;
  for (let b = 0; b < bars; b++) {
    const s = b % 32, chorus = s >= 16 && s < 24, line = s >= 8 && s < 16, rest = s === 24 || s === 25;
    if (rest) continue;                                   // (two bars of nothing: what does the band do?)
    const chord = pads[(chorus ? CHORUS : VERSE)[mode][b % 4]].name, hard = chorus ? 0.88 : s >= 26 ? 0.42 : 0.5 + 0.012 * s;
    if (line && b % 4 !== 3) {
      for (const t of [0, 0.5, 1.5, 2, 2.5, 3.5]) if (t === 0 || R() < 0.7) { at = Math.max(0, Math.min(lead.length - 1, at + [-2, -1, -1, 1, 1, 2][Math.floor(R() * 6)])); add(b * 4 + t, lead[at].p, 0.45, hard); }
      continue;
    }
    const v = voicing(chord, sound);
    for (const [t, d, a] of comp) if (t === 0 || chorus || R() < 0.85) v.forEach((p, i) => add(b * 4 + t + i * 0.012, p, d, hard * a));
  }
  return out.sort((a, b) => a.t - b.t);
}
