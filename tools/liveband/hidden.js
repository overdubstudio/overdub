// Performances kept back while the brains were written, for judging them (tools/liveband/blind.js) and, since, for
// holding the one that was chosen to more than the scenes it was tuned on.
import { parseChord } from '../../app/src/core/jam.js';
import { build, seqBars, near } from './scenes.js';
const m = (root) => ({ root, scale: 'minor' }), M = (root) => ({ root, scale: 'major' });
const root = (n, a) => near(parseChord(n).root, a);

export const HIDDEN = [
  () => build({ id: 'jazz-turn', title: 'Swinging two-five-ones, sparse shells, then a busy solo line over the same form', style: 'jazz', key: M('Bb'), bpm: 148, bars: 32, late: 0.01,
    chart: seqBars(['Cm7', 'F7', 'Bbmaj7', 'G7'], 32), energy: (b) => (b < 16 ? 0.4 : b < 28 ? 0.75 : 0.35),
    play: ({ comp, note, bars, energy, chordAt, R }) => { for (let b = 0; b < bars; b++) { const v = 0.3 + 0.55 * energy(b); if (b < 16 || b >= 28) { comp(b * 4, 0.9, v, 60); if (R() < 0.6) comp(b * 4 + 1.67, 0.3, v * 0.8, 60); continue; } const c = parseChord(chordAt(b * 4)); if (b % 4 === 3) { note(b * 4, near(c.pcs[1], 74), 1, v); continue; } for (let i = 0; i < 8; i++) if (R() < 0.85) note(b * 4 + (i >> 1) + (i % 2 ? 0.67 : 0), near(c.pcs[(i * 3 + b) % c.pcs.length], 70 + (i % 5)), 0.3, v); } } }),
  () => build({ id: 'skank', title: 'Offbeat reggae chops, a dub breakdown where the player all but stops, and back', style: 'reggae', key: m('F#'), bpm: 74, bars: 28,
    chart: [...seqBars(['F#m', 'F#m', 'Bm', 'C#m'], 12), ...seqBars(['D', 'D', 'E', 'E'], 8, 12), ...seqBars(['F#m', 'F#m', 'Bm', 'C#m'], 8, 20)], energy: (b) => (b < 12 ? 0.55 : b < 20 ? 0.15 : 0.7),
    play: ({ comp, bars, energy }) => { for (let b = 0; b < bars; b++) { const v = 0.3 + 0.6 * energy(b); if (b >= 12 && b < 20) { if (b % 2 === 0) comp(b * 4 + 1, 0.3, v, 64); continue; } for (const q of [1, 3]) { comp(b * 4 + q, 0.15, v, 64); if (b % 2) comp(b * 4 + q + 0.5, 0.1, v * 0.6, 64); } } } }),
  () => build({ id: 'half-bars', title: 'Rock in C sharp, two chords a bar, and a middle eight in the relative minor', style: 'rock', key: M('C#'), bpm: 138, bars: 32,
    chart: [...Array.from({ length: 12 }, (_, b) => [[b, b % 2 ? 'F#' : 'C#'], [b, b % 2 ? 'G#' : 'A#m', 2]]).flat(), ...seqBars(['A#m', 'F#', 'A#m', 'G#'], 8, 12), ...Array.from({ length: 12 }, (_, b) => [[20 + b, b % 2 ? 'F#' : 'C#'], [20 + b, b % 2 ? 'G#' : 'A#m', 2]]).flat()], energy: (b) => (b < 4 ? 0.35 : b < 12 ? 0.75 : b < 20 ? 0.45 : 0.95),
    play: ({ comp, bars, energy }) => { for (let b = 0; b < bars; b++) for (let s = 0; s < 8; s++) if (energy(b) > 0.5 || s % 2 === 0) comp(b * 4 + s / 2, 0.42, 0.3 + 0.6 * energy(b) - (s % 2 ? 0.12 : 0), 54); } }),
  () => build({ id: 'song-shape', title: 'A singer-songwriter: verse picked quietly, chorus strummed, twice, then a last line alone', style: 'pop', key: M('E'), bpm: 84, bars: 36,
    chart: [...seqBars(['E', 'G#m', 'C#m', 'A'], 8), ...seqBars(['A', 'B', 'E', 'C#m'], 8, 8), ...seqBars(['E', 'G#m', 'C#m', 'A'], 8, 16), ...seqBars(['A', 'B', 'E', 'C#m'], 8, 24), ...seqBars(['A', 'B', 'E', 'E'], 4, 32)], energy: (b) => (b < 8 ? 0.25 : b < 16 ? 0.8 : b < 24 ? 0.35 : b < 32 ? 0.9 : 0.15),
    play: ({ comp, note, bars, energy, chordAt }) => { for (let b = 0; b < bars; b++) { const v = 0.25 + 0.65 * energy(b), n = chordAt(b * 4), c = parseChord(n); if (energy(b) < 0.5) { note(b * 4, root(n, 45), 3.5, v); if (b < 32) [0.5, 1, 1.5, 2.5, 3, 3.5].forEach((t, i) => note(b * 4 + t, near(c.pcs[i % 3], 64), 0.6, v * 0.85)); } else for (const [t, k] of [[0, 1], [1, 0.8], [1.5, 0.7], [2.5, 0.75], [3, 0.9], [3.5, 0.7]]) comp(b * 4 + t, 0.45, v * k, 59); } } }),
  () => build({ id: 'riff', title: 'A blues-rock player with one two-bar riff in single notes, leaving the second half open', style: 'blues', key: m('E'), bpm: 112, bars: 24, late: -0.006,
    chart: [...seqBars(['E7', 'E7', 'E7', 'E7', 'A7', 'A7', 'E7', 'E7', 'B7', 'A7', 'E7', 'B7'], 24)], energy: (b) => (b < 12 ? 0.5 : 0.85),
    play: ({ note, bars, energy, chordAt }) => { for (let b = 0; b < bars; b++) { const r = root(chordAt(b * 4), 45), v = 0.35 + 0.55 * energy(b); const R2 = b % 2 === 0 ? [[0, 0], [0.67, 0], [1, 3], [1.67, 0], [2, 5], [2.67, 6], [3, 5], [3.67, 3]] : [[0, 0], [0.67, -2], [1, 0]]; R2.forEach(([t, i]) => note(b * 4 + t, r + i, 0.35, v)); } } }),
  () => build({ id: 'half-asleep', title: 'Lo-fi: two held chords, long silences, one late melody', style: 'lofi', key: m('C'), bpm: 72, bars: 24, late: 0.03, chart: seqBars(['Cm7', 'Cm7', 'Abmaj7', 'Gm7'], 24), energy: (b) => (b < 16 ? 0.25 : 0.5),
    play: ({ comp, note, bars, energy }) => { for (let b = 0; b < bars; b++) { const v = 0.3 + 0.5 * energy(b); if (b % 4 !== 1) comp(b * 4, 3, v, 61); if (b >= 16 && b % 2 === 0) [[1.5, 75], [2, 77], [2.75, 79], [3.5, 75]].forEach(([t, p]) => note(b * 4 + t, p, 0.5, v)); } } }),
];
export const hidden = (ids = null) => HIDDEN.map((f) => f()).filter((s) => !ids || ids.includes(s.id));
