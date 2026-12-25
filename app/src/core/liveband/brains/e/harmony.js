// What the four players ask about chords [core]: what it is, how sure, what comes next. The hearing is chords.js (a
// filter over every chord, half a beat at a time) or, while the player has only a line, lines.js; this file keeps the band's own chord objects over it, holds a round
// it was told to play, moves what it knows into a new key, and vamps when nobody has played.
import { Harmony } from './chords.js';
import { createHarmony as createLines } from './lines.js';
import { NC, NQ, makeKey } from './chordmath.js';
import { chordOf, alike, keyInfo, mod } from './theory.js';
import { spellPc } from '../../../music.js';
import { VAMP } from './styles.js';

const BLUES = [0, 5, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7];
export function createHarmony({ key, style, tempo }) {
  let K = keyInfo(key), St = style, cur = null, sure = 0.3, at = 0, changedAt = 0, forced = false, chart = null, moves = 0;
  const core = new Harmony({ key: K.key, style, bpb: 4 }), heard = [], named = new Map(), seen = [];
  core.sure = !!key; const ear = createLines({ key, style, tempo }); ear.onLine = (n) => self.onLine?.(n); let alone = false;   // alone: a line, and no chords to go with it
  const C = (n) => chordOf(n, K.key), name = (pc, q) => spellPc(mod(pc, 12), K.key) + q;
  const of = (v) => { const id = v.id + '|' + v.name; if (!named.has(id)) { if (named.size > 300) named.clear(); const c = C(v.name); named.set(id, v.bass !== v.root && c.bass == null ? { ...c, bass: v.bass } : c); } return named.get(id); };
  const quiet = () => !core.pcAll && !core.pads;
  const homeQ = () => (St === 'blues' || K.blues ? (K.minor ? 'm7' : '7') : ['funk', 'neosoul', 'jazz', 'lofi'].includes(St) ? (K.minor ? 'm7' : 'maj7') : K.minor ? 'm' : '');
  // nobody has played: a plain round in the key and the style
  function vamp(beat) {
    const b = Math.floor(beat / 4); if (St === 'blues' || K.blues) { const d = BLUES[mod(b, 12)]; return C(name(K.tonic + d, K.minor && d !== 7 ? 'm7' : '7')); }
    const v = VAMP[St === 'jazz' ? (K.minor ? 'jazzminor' : 'jazzmajor') : K.minor ? 'minor' : ['funk', 'neosoul', 'lofi'].includes(St) ? 'rich' : 'major'], [d, q] = v[mod(b, v.length)]; return C(name(K.tonic + d, ['pop', 'rock', 'reggae'].includes(St) && q === 'm7' ? 'm' : q));
  }
  function told(beat) { if (!chart || beat < chart.at - 1e-6) return null; const b = chart.bars[mod(Math.floor((beat - chart.at) / 4 + 1e-6), chart.bars.length)], i = Math.min(b.length - 1, Math.floor(mod(beat - chart.at, 4) / 4 * b.length + 1e-6)); return C(b[i].name) || cur; }
  // { ch, conf } at a beat, now or a few bars off
  function look(beat, lead = quiet()) {
    const t = told(beat); if (t) return { ch: t, conf: 0.97 };
    if (lead && quiet()) return { ch: vamp(beat), conf: 0.6 };
    if (alone) { const p = beat <= at + 1e-6 ? { ch: ear.chord, conf: ear.sure } : ear.predict(Math.floor(beat + 1e-6)); if (p.ch) return { ch: p.ch, conf: p.conf }; }
    const v = beat <= at + 1e-6 ? core.now(beat) : core.ahead(beat); return { ch: of(v), conf: v.conf };
  }
  cur = vamp(0);
  const self = {
    core, heard, get chord() { return cur; }, get K() { return K; }, get sure() { return sure; }, get changedAt() { return changedAt; }, get told() { return chart; },
    // how long the round is that they seem to be playing, in beats
    get loop() { if (alone) return ear.loop; let b = null; for (const e of core.experts) if (e.L > 1 && (!b || e.w > b.w)) b = e; return b && b.w > 0.1 ? b.L * 4 : 16; },
    setKey(k) {
      const was = K.tonic; K = keyInfo({ root: k.root, scale: k.scale || K.key.scale }); core.setKey(makeKey(K.key)); core.sure = true; named.clear(); ear.setKey(K.key);
      // the song moves with its key: everything remembered is remembered up or down there
      const d = mod(K.tonic - was, 12); if (d && core.pcAll) { core.flush(); const turn = (F) => { if (!F) return F; const o = new Float64Array(NC); for (let i = 0; i < NC; i++) o[(i + d * NQ) % NC] = F[i]; return o; }; for (const c of core.cells) { c.F = turn(c.F); c.E = turn(c.E); c.pred = turn(c.pred); c.lab = null; c.v = null; c.over = true; c.keep = null; } core.forecast = null; core.rec = null; core.held.clear(); }
    },
    setStyle(s) { St = s; core.setStyle(s); ear.setStyle(s); }, round(bars, from) { chart = bars ? { bars, at: from } : null; },
    predictHome: (n) => C(n) || cur, home(ch, t) { cur = ch; sure = 1; changedAt = t; forced = true; },
    homeName: () => name(K.tonic, homeQ()),
    on: (pc, q) => C(name(pc, q)) || cur,
    // a chord this song hasn't had yet: a guess that wants more proof than one that has
    get isNew() { if (!core.pcAll) return false; for (let i = Math.floor(at) - 1; i >= 0; i--) if (heard[i] && alike(heard[i], cur)) return false; return true; },
    // worth letting the one go by for? (a line says little in half a beat, so there only when a change is due)
    get unsure() { return alone ? sure < 0.44 && ear.restless(Math.floor(at)) >= 0.5 : sure < (self.isNew ? 0.85 : 0.62); }, get alone() { return alone; },
    predict: look,
    next(from, far = 8) { const i0 = Math.floor(from * 2 + 1e-6); for (let i = i0 + 1; i <= i0 + far * 2; i++) { if (i % 2 && !chart) continue; const p = look(i / 2); if (!alike(p.ch, cur)) return { beat: i / 2, ...p }; } return null; },
    rootAt(beat) { return (heard[beat] || cur).root; },
    // the third they are really playing: a riff that leans on the flat third over a seventh chord
    get blueThird() { if (cur.third !== 4 || !(K.minor || K.blues || St === 'blues')) return false; let lo = 0, hi = 0; for (const s of seen) { const iv = mod(s - cur.root, 12); if (iv === 3) lo++; else if (iv === 4) hi++; } return lo > hi && lo > 0; },
    hear(ev) {
      ear.hear(ev);
      if (ev.type === 'chord') return core.said(ev.name, ev.beat);
      if (ev.type === 'chroma') {
        return core.chroma(ev);
      }
      if (ev.type === 'on') { if (ev.p != null) { core.note(ev.id, ev.p, ev.v ?? 0.6, ev.beat); seen.push(ev.p % 12); if (seen.length > 24) seen.shift(); } }
    },
    off(ev) { core.off(ev.id); ear.off(ev); },
    // called once a sixteenth: true when the chord moved under the band
    step(from, now, ringing = false, strokes = []) {
      at = from; if (forced) return false; 
      ear.weigh(strokes, now);
      if (Number.isInteger(from)) {
        ear.enter(from, quiet()); let n = 0; for (let i = core.cells.length - 1; i >= Math.max(0, core.cells.length - 48); i--) if (core.cells[i].has >= 2) n++;
        alone = !quiet() && !core.pads && n < (core.cells.some((c) => c.a) ? 3 : 1);
        // nobody said what key it is in, and now we have heard
        if (!key && core.key.given && (core.key.root !== K.tonic || core.key.minor !== !!K.minor)) { K = keyInfo(core.key.given); named.clear(); ear.setKey(K.key, false); }
      }
      if (!quiet()) { core.tick(now); } const was = cur; let p = look(from);
      // they are letting a chord ring: it is still that chord until we know better
      if (ringing && !chart && p.ch !== cur && p.conf < 0.8) p = { ch: cur, conf: 0.55 }; sure = p.conf;
      if (p.ch !== cur) { cur = p.ch; if (!alike(was, cur)) { changedAt = from; moves++; } } if (Number.isInteger(from)) heard[from] = cur; else heard[Math.floor(from)] = cur;
      return !alike(was, cur);
    },
    get moves() { return moves; },
  };
  return self;
}
