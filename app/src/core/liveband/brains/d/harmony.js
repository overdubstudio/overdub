// What the band believes about the chords [core], as the players ask for it. Two minds are asked: chords.js, which holds
// every chord as a probability and forecasts the next cell from several ideas of the form, and memory.js, which names what
// was struck and remembers changes by the beat. The second is one of the first one's advisers, trusted as far as it has
// been right. What comes out: at(t) = the chord and how sure, next(t) = the first change ahead.
import { parseKey, parseChord } from '../../../jam.js';
import { Harmony } from './chords.js';
import { createMemory, same } from './memory.js';
import { nameOf, makeKey, mod, smear, foldQuality } from './theory.js';

export { same };
const MINORISH = (q) => /^m(?!aj)|dim/.test(q);
export function createHarmony({ key, style, bpb, tempo }) {
  const A = createMemory({ key, style, bpb, tempo }), K0 = (k) => (k ? parseKey(k) || k : null);
  const B = new Harmony({ key: K0(key), style, bpb }); let now0 = 0, st = style, changes = [], pos = 0, told = !!key, struck = null, names = new Map();
  // memory's word on a cell, as a spread over the chord's family; silent when it isn't sure
  B.own = (i) => { const c = B.cells[i]; if (c && c.own !== undefined) return c.own; let g = null; const a = A.at(i / 2, now0), mid = i % B.cpb !== 0, p = mid ? A.at((i - 1) / 2, now0) : null; if (a.ch && a.conf >= 0.5 && (!mid || (same(p.ch, A.chord) && !same(p.ch, a.ch)))) g = smear(a.ch.root, foldQuality(a.ch.quality), st).map((x, k) => 0.8 * x + 0.2 * B.prior[k]); if (c) c.own = g; return g; };
  const chordOf = (v) => {
    const c = A.chord; if (c && c.root === v.root && MINORISH(c.quality) === v.minor && (c.quality.length >= v.q.length || v.q === '5')) return c;
    const k = v.name + (v.said ? '*' : ''); if (!names.has(k)) names.set(k, parseChord(v.name, B.key.given) || { root: v.root, pcs: v.pcs, quality: v.q, name: v.name }); return names.get(k);
  };
  // one low note, held alone, is the root: the chord on it in the key
  const onNote = (p) => { const r = p % 12, K = B.key.pcs, q = K.has((r + 4) % 12) || !K.has((r + 3) % 12) ? '' : K.has((r + 7) % 12) || !K.has((r + 6) % 12) ? 'm' : 'dim'; return parseChord(nameOf({ root: r, q }, B.key), B.key.given); };
  const look = (t) => (Math.floor(t * 2 + 1e-6) < B.cells.length ? B.now(t) : B.ahead(t));
  const self = {
    A, B, get chord() { return B.cells.length ? self.at(pos).ch : null; }, get key() { return B.key.given; }, get keyPcs() { return B.key.pcs; }, get minor() { return B.key.minor; }, get given() { return told; },
    get push() { return A.push; }, get led() { return !!B.chart || (A.led && now0 < 0) || !B.pcAll && !B.pads; }, get trust() { return A.trust; }, get chart() { return B.chart; }, changes,
    lastStab: () => A.lastStab(), wrongAt: () => A.wrongAt(), settled: () => A.settled(), newPart: (b, l) => A.newPart(b, l),
    tonic: () => { const r = B.key.root; for (let i = changes.length - 1; i >= 0; i--) if (changes[i].ch.root === r && changes[i].conf > 0.7) return changes[i].ch; return parseChord(B.key.given.root + (st === 'blues' && !B.key.minor ? '7' : B.key.minor ? 'm' : ''), B.key.given); },
    setStyle(s) { st = s; A.setStyle(s); B.setStyle(s); },
    setKey(k, beat) { const K = makeKey(k), up = mod(K.root - B.key.root + (K.minor === B.key.minor ? 0 : K.minor ? 3 : -3), 12); A.setKey(k, beat); if (up) B.move(up); B.setKey(K); B.sure = true; told = true; },
    setTempo(t) { A.setTempo(t); },
    play(text, beat) { if (!A.play(text, beat)) return false; B.setChart(A.chart.bars.map((b) => (Array.isArray(b) ? b : [b])), beat); return true; },
    follow() { A.follow(); B.setChart(null); },
    note(id, p, v, beat, held) { A.note(p, v, beat, held); B.note(id, p, v, beat); }, off(id) { B.off(id); },
    said(n, beat) { A.said(n, beat); B.said(n, beat); }, chroma(ev) { A.chroma(ev); B.chroma(ev); },
    guessKey(ns) { A.guessKey(ns); }, guessKeyFromChords() { A.guessKeyFromChords(); },
    update(now, held) { now0 = now; A.update(now, held); const k = A.strike; if (k && k !== struck) { struck = k; B.name(k.ch, k.at, k.s); } B.tick(now); },
    beat(b) { A.beat(b); },
    // the band is about to play at S: write down what it takes the chord to be, for the log and for how often they move
    step(S) { pos = S; B.now(S); if (S % 0.5) return; const v = self.at(S), l = changes[changes.length - 1]; if (v.ch && (!l || !same(l.ch, v.ch))) { if (l && S - l.beat < 0.6) { l.ch = v.ch; l.conf = v.conf; } else changes.push({ beat: S, ch: v.ch, conf: v.conf }); if (changes.length > 400) changes.splice(0, 100); } else if (l && v.ch) { l.ch = v.ch; l.conf = Math.max(l.conf, v.conf); } },
    pedal: null,
    at(t) {
      if (A.push && !B.chart && mod(t, bpb) >= bpb - 0.51 && t > now0) t = Math.ceil(t / bpb) * bpb;
      if (A.chart && t >= A.chart.from - 0.01) return { ...A.at(t, now0), heard: true };   // (they told us the chords: that is what they are)
      if (self.pedal != null && self.pedal < 55 && !B.chart) { const u = look(Math.max(0, now0)); return { ch: u.root === self.pedal % 12 ? chordOf(u) : onNote(self.pedal) || chordOf(u), conf: 0.9, heard: true }; }
      const v = look(Math.max(0, t)), i = Math.floor(t * 2 + 1e-6); let heard = !!B.chart; for (let j = i - mod(i, B.cpb); j <= i && !heard; j++) heard = !!B.cells[j]?.has;
      // we have been wrong lately and they haven't spoken in this bar: stay on what they last played
      if (!heard && B.doubt > 0.4 && !B.pads) { let j = Math.min(i, B.cells.length - 1); while (j > 0 && !B.cells[j].has) j--; if (B.cells[j]?.has && i - j > 5) { const u = B.now(j / 2); return { ch: chordOf(u), conf: Math.min(0.5, u.conf), heard }; } }
      return { ch: chordOf(v), conf: heard ? v.conf : v.conf * (1 - 0.45 * (B.doubt || 0)) * (!changes.some((x) => x.ch.root === v.root) ? 0.55 : 1), heard };   // (a chord they have never played is a guess, however likely)
    },
    next(t, now, span = 2 * bpb) { const c = self.at(t).ch; for (let b = Math.floor(t * 2 + 1e-6) / 2 + 0.5; b <= t + span; b += 0.5) { const g = self.at(b); if (g.ch && g.conf >= 0.5 && !same(g.ch, c)) return { beat: b, ch: g.ch, conf: g.conf }; } return null; },
    chordsIn(a, b) { const out = []; let c = null; for (const x of changes) if (x.beat <= a + 0.01) c = x; if (c) out.push({ beat: a, name: c.ch.name }); for (const x of changes) if (x.beat > a + 0.01 && x.beat < b) out.push({ beat: x.beat, name: x.ch.name }); return out; },
  };
  return self;
}
