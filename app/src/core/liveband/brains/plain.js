// The plain band [core]: the smallest brain that meets CONTRACT.md. It keeps one groove and moves to the chord it last
// heard. It is the baseline the real brain is measured against, and what the host is built on until there is one.
import { SCALES, parsePc } from '../../music.js';
import { parseChord, chordViterbi } from '../../jam.js';

const nearest = (pc, around) => { let p = Math.round(around / 12) * 12 + pc; while (p - around > 6) p -= 12; while (around - p > 6) p += 12; return p; };

export function createBrain({ tempo = 100, style = 'pop', key = null, meter = [4, 4] } = {}) {
  const bpb = meter[0] * 4 / meter[1], k = key || { root: 'C', scale: 'major' }, tonic = parsePc(k.root);
  const minor = (SCALES[k.scale] || SCALES.major).includes(3);
  let chord = parseChord(k.root + (minor ? 'm' : ''), k), w = new Float64Array(12), bass = -1, low = Infinity, energy = 0.4, on = true, done = false;
  const bars = [], directions = [];
  const read = () => {
    const total = w.reduce((a, b) => a + b, 0);
    if (w.filter((x) => x > 0.05 * total).length < 3) return;
    const { path, cands, NC } = chordViterbi([{ chroma: [...w], bass, total, first: true }], { qualities: ['', 'm', '7', 'm7', 'maj7'] });
    if (path[0] !== NC) { const c = cands[path[0]]; chord = { ...parseChord(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][c.root] + c.q, k) }; }
  };
  let last = -1;
  return {
    hear(ev) {
      if (ev.type === 'chord') { const c = parseChord(ev.name, k); if (c) chord = c; return; }
      if (ev.type === 'chroma') { for (let i = 0; i < 12; i++) w[i] = w[i] * 0.7 + ev.chroma[i]; if (ev.bass >= 0) bass = ev.bass; energy += (ev.level - energy) * 0.1; read(); return; }
      if (ev.type !== 'on' || ev.p == null) return;
      w[ev.p % 12] += ev.v; energy += (ev.v - energy) * 0.1;
      if (ev.p < low) { low = ev.p; bass = ev.p % 12; }
      read();
    },
    tell(d) { directions.push(d); if (d.do === 'ending') { on = false; done = true; } },
    plan(now, from) {
      const notes = [], b = Math.floor(from / bpb), s = Math.round((from - b * bpb) * 4);
      if (b !== last) { last = b; for (let i = 0; i < 12; i++) w[i] *= 0.3; low = Infinity; bars.push({ bar: b, chords: [{ beat: from, name: chord.name }], energy, section: null, feel: 'normal', playerLed: false }); }
      if (!on) return { notes };
      const n = (part, p, d, v) => notes.push({ part, p, t: from, d, v });
      if (s === 0 || s === 10) n('drums', 36, 0.2, 0.85);
      if (s === 4 || s === 12) n('drums', 38, 0.2, 0.85);
      if (s % 2 === 0) n('drums', 42, 0.1, s % 4 ? 0.45 : 0.6);
      if (s === 0 || s === 10) n('bass', nearest(chord.root, 38), s ? 1.4 : 2.3, 0.8);
      if (s === 0 || s === 6) for (const pc of chord.pcs) n('keys', nearest(pc, 62), 1.2, 0.5);
      return { notes };
    },
    state: () => ({ bar: Math.max(0, last), beat: 0, key: k, chord: chord.name, next: null, section: null, energy, style, feel: 'normal', ending: done, done, players: { drums: { on, doing: 'keeping time' }, bass: { on, doing: 'on the root' }, keys: { on, doing: 'holding the chord' }, guitar: { on: false, doing: 'laying out' } } }),
    log: () => ({ bars, directions }), tonic, tempo,
  };
}
