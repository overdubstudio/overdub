// Performances for the live band to play with: what a person plays, in seconds, with the truth beside it (the chord at
// every beat, how hard they lean in, the words they say). Seeded: the same scene every run. Used by sim.js.
import { rng } from '../../app/src/core/transforms.js';
import { parseChord } from '../../app/src/core/jam.js';

const near = (pc, a) => { let p = Math.round(a / 12) * 12 + pc; while (p - a > 6) p -= 12; while (a - p > 6) p += 12; return p; };
const voiceOf = (name, at = 62) => { const c = parseChord(name); return [...new Set(c.pcs.map((pc) => near(pc, at)))].sort((a, b) => a - b); };

// build({ bpm (number | beat -> bpm), chart: [[bar, 'Em7', inBar?]...], bars, energy: bar -> 0..1, play(ctx) })
//   ctx: { note(beat, p, d, v), comp(beat, d, v, at?), R, energy, chordAt, bars }
function build({ id, title, style, key, bpm, chart, bars, energy = () => 0.5, play, tells = [], late = 0, loose = 0.008, input = 'midi', say = [], count = true }) {
  const R = rng(`scene:${id}`), notes = [], tempoAt = typeof bpm === 'function' ? bpm : () => bpm;
  const ch = chart.map(([bar, name, off = 0]) => ({ beat: bar * 4 + off, name }));
  const chordAt = (b) => { let c = ch[0]; for (const x of ch) if (x.beat <= b + 1e-6) c = x; return c.name; };
  // the performer's own clock: seconds at a beat of theirs
  const sec = [0]; for (let i = 0; i < bars * 16 + 64; i++) sec.push(sec[i] + 15 / tempoAt(i / 4));
  const secAt = (b) => { const i = Math.max(0, Math.min(sec.length - 2, Math.floor(b * 4))); return sec[i] + (sec[i + 1] - sec[i]) * (b * 4 - i); };
  const note = (b, p, d, v) => { const e = (R() + R() - 1) * loose; const t = Math.max(0, secAt(b) + late + e); notes.push({ p, sec: t, end: t + Math.max(0.05, secAt(b + d) - secAt(b)), v: Math.max(0.05, Math.min(1, v * (0.94 + 0.12 * R()))) }); };
  const comp = (b, d, v, at = 62) => voiceOf(chordAt(b + 0.05), at).forEach((p, i) => note(b + i * 0.008, p, d, v));
  play({ note, comp, R, energy, chordAt, bars });
  notes.sort((a, b) => a.sec - b.sec);
  const pads = input === 'pads' ? ch.map((c) => ({ sec: secAt(c.beat) + (R() - 0.5) * 0.12, name: c.name })) : [];
  return { id, title, style, key, tempo: tempoAt(0), bars, chart: ch, chordAt, energyAt: (b) => energy(Math.floor(b / 4)), notes, pads, tells, secAt, say, input, count };
}
const seqBars = (names, bars, from = 0) => Array.from({ length: bars }, (_, i) => [from + i, names[i % names.length]]);
const m = (root) => ({ root, scale: 'minor' }), M = (root) => ({ root, scale: 'major' });

export const SCENES = [
  () => build({ id: 'funk-vamp', title: 'Clavinet-ish funk vamp on two chords, laid back 18 ms', style: 'funk', key: m('E'), bpm: 98, bars: 24, late: 0.018,
    chart: seqBars(['Em7', 'Em7', 'A7', 'A7'], 24), energy: (b) => (b < 8 ? 0.45 : b < 16 ? 0.75 : 0.55),
    play: ({ comp, note, bars, energy, R }) => { for (let b = 0; b < bars; b++) { const v = 0.35 + 0.55 * energy(b); for (const s of [0, 3, 6, 10, 11, 14]) if (s === 0 || R() < 0.75) comp(b * 4 + s / 4, s === 0 ? 0.4 : 0.15, v * (s ? 0.8 : 1), 64); if (b % 4 === 3) [[2.5, 71], [2.75, 74], [3, 76], [3.5, 74]].forEach(([t, p]) => note(b * 4 + t, p, 0.25, v)); } } }),
  () => build({ id: 'soul-bridge', title: 'Neo-soul chords round and round, a bridge nobody announced, and back', style: 'neosoul', key: M('Eb'), bpm: 78, bars: 32, late: 0.012,
    chart: [...seqBars(['Abmaj7', 'Gm7', 'Fm7', 'Ebmaj7'], 16), ...seqBars(['Cm7', 'F7', 'Fm7', 'Bb7'], 8, 16), ...seqBars(['Abmaj7', 'Gm7', 'Fm7', 'Ebmaj7'], 8, 24)], energy: (b) => (b < 16 ? 0.4 : b < 24 ? 0.7 : 0.4),
    play: ({ comp, note, bars, energy, chordAt, R }) => { for (let b = 0; b < bars; b++) { const v = 0.3 + 0.5 * energy(b); note(b * 4, near(parseChord(chordAt(b * 4)).root, 43), 2, v); comp(b * 4, 1.6, v, 63); comp(b * 4 + 1.75, 0.8, v * 0.8, 63); if (R() < 0.5) comp(b * 4 + 3.25, 0.5, v * 0.7, 65); } } }),
  () => build({ id: 'melody-only', title: 'One hand, one line, no chords at all, with gaps', style: 'pop', key: m('A'), bpm: 104, bars: 24,
    chart: seqBars(['Am', 'F', 'C', 'G'], 24), energy: (b) => (b < 8 ? 0.35 : b < 16 ? 0.55 : 0.8),
    play: ({ note, bars, energy, chordAt, R }) => { for (let b = 0; b < bars; b++) { if (b % 4 === 3) { note(b * 4, near(parseChord(chordAt(b * 4)).root, 71), 2, 0.5); continue; } const c = parseChord(chordAt(b * 4)), v = 0.4 + 0.5 * energy(b); [0, 1, 1.5, 2.5, 3, 3.5].forEach((t, i) => { if (R() < 0.8 || i === 0) note(b * 4 + t, near(c.pcs[(i + b) % c.pcs.length], 72) + (i === 2 ? 2 : 0), 0.45, v); }); } } }),
  () => build({ id: 'rock-stop', title: 'Rock: quiet verse, loud chorus, a bar of silence, back in', style: 'rock', key: M('A'), bpm: 124, bars: 28,
    chart: [...seqBars(['A5', 'A5', 'D5', 'E5'], 12), ...seqBars(['D', 'A', 'E', 'E'], 8, 12), ...seqBars(['A5', 'A5', 'D5', 'E5'], 8, 20)], energy: (b) => (b < 12 ? 0.3 : b < 20 ? 0.95 : b === 20 ? 0 : 0.8),
    play: ({ comp, bars, energy }) => { for (let b = 0; b < bars; b++) { if (b === 20) continue; const e = energy(b); for (let s = 0; s < 8; s++) if (e > 0.5 || s % 2 === 0) comp(b * 4 + s / 2, e > 0.5 ? 0.45 : 0.3, 0.25 + 0.7 * e - (s % 2 ? 0.1 : 0), 50); } } }),
  () => build({ id: 'blues-talk', title: 'Slow blues lead: two bars of phrase, two bars of room', style: 'blues', key: { root: 'A', scale: 'blues' }, bpm: 66, bars: 24, late: 0.02,
    chart: [0, 12].flatMap((o) => ['A7', 'D7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'].map((n, i) => [o + i, n])), energy: (b) => 0.4 + 0.5 * (b / 24),
    play: ({ note, bars, energy, R }) => { const P = [69, 72, 74, 75, 76, 79, 81]; for (let b = 0; b < bars; b++) { if (b % 4 >= 2) continue; let i = 2 + (b % 3); for (const t of [0.67, 1, 1.67, 2, 2.67, 3, 3.67]) if (R() < 0.75) { i = Math.max(0, Math.min(6, i + (R() < 0.5 ? -1 : 1))); note(b * 4 + t, P[i], 0.5, 0.35 + 0.6 * energy(b)); } } } }),
  () => build({ id: 'first-timer', title: 'A beginner on the chord pads: late, uneven, changes when they feel like it', style: 'pop', key: M('G'), bpm: 92, bars: 24, input: 'pads', loose: 0.05,
    chart: [[0, 'G'], [2, 'C'], [4, 'G'], [5, 'D'], [7, 'Em'], [8, 'C'], [11, 'D'], [12, 'G'], [13, 'Em', 2], [15, 'C'], [18, 'D', 1], [20, 'G']], energy: () => 0.5,
    play: ({ comp, chordAt, bars }) => { let last = ''; for (let q = 0; q < bars * 4; q++) if (chordAt(q) !== last) { last = chordAt(q); comp(q, 3, 0.7, 62); } } }),
  () => build({ id: 'told', title: 'Steady strumming; the band is told what to do', style: 'pop', key: M('D'), bpm: 108, bars: 36,
    chart: seqBars(['D', 'A', 'Bm', 'G'], 36), energy: () => 0.55,
    tells: [{ beat: 30.5, d: { do: 'feel', feel: 'half' } }, { beat: 46.5, d: { do: 'feel', feel: 'normal' } }, { beat: 46.6, d: { do: 'section', name: 'chorus' } }, { beat: 78.5, d: { do: 'part', part: 'drums', on: false } }, { beat: 94.5, d: { do: 'full' } }, { beat: 101, d: { do: 'build', bars: 2 } }, { beat: 126, d: { do: 'ending', bars: 2 } }],
    play: ({ comp, bars }) => { for (let b = 0; b < bars; b++) for (const [t, d, v] of [[0, 0.9, 0.7], [1, 0.4, 0.5], [1.5, 0.4, 0.55], [2.5, 0.4, 0.55], [3, 0.4, 0.5], [3.5, 0.4, 0.5]]) comp(b * 4 + t, d, v, 60); } }),
  () => build({ id: 'speeds-up', title: 'A player who rushes from 90 to 98 as they get excited', style: 'funk', key: m('G'), bpm: (b) => 90 + 8 * Math.max(0, Math.min(1, (b - 32) / 32)), bars: 28,
    chart: seqBars(['Gm7', 'C7'], 28), energy: (b) => 0.4 + 0.4 * Math.min(1, b / 20),
    play: ({ comp, bars, energy }) => { for (let b = 0; b < bars; b++) for (const s of [0, 4, 6, 8, 11, 14]) comp(b * 4 + s / 4, 0.2, 0.35 + 0.5 * energy(b), 62); } }),
  () => build({ id: 'nobody', title: 'Nobody plays anything', style: 'lofi', key: m('D'), bpm: 82, bars: 12, chart: [[0, 'Dm']], energy: () => 0, play: () => {} }),
];
export const scenes = (ids = null) => SCENES.map((f) => f()).filter((s) => !ids || ids.includes(s.id));
export { build, seqBars, near, voiceOf };
