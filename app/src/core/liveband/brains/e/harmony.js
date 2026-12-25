// What the four players ask about chords [core]: what it is, how sure, what comes next. The hearing is chords.js (a
// filter over every chord, half a beat at a time), lines.js while the player has only a line, or, on chord pads, no
// hearing at all: what was pressed, and rounds.js for what will be. This file picks between them, keeps the band's own
// chord objects, holds a round it was told to play, moves what it knows into a new key, and vamps when nobody has played.
import { Harmony } from './chords.js';
import { createHarmony as createLines } from './lines.js';
import { createRounds } from './rounds.js';
import { NC, NQ, makeKey } from './chordmath.js';
import { chordOf, alike, keyInfo, mod } from './theory.js';
import { spellPc } from '../../../music.js';
import { VAMP } from './styles.js';

const BLUES = [0, 5, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7];
export function createHarmony({ key, style, tempo }) {
  let K = keyInfo(key), St = style, cur = null, sure = 0.3, at = 0, changedAt = 0, forced = false, chart = null;
  const core = new Harmony({ key: K.key, style, bpb: 4 }), heard = [], named = new Map(), seen = [];
  core.sure = !!key; const ear = createLines({ key, style, tempo }); ear.onLine = (n) => self.onLine?.(n); let taps = createRounds(), tapped = -1, open = [], alone = false, chorded = 0;   // alone: a line, and no chords to go with it
  const C = (n) => chordOf(n, K.key), name = (pc, q) => spellPc(mod(pc, 12), K.key) + q;
  const of = (v) => { const id = v.id + '|' + v.name; if (!named.has(id)) { if (named.size > 300) named.clear(); const c = C(v.name); named.set(id, v.bass !== v.root && c.bass == null ? { ...c, bass: v.bass } : c); } return named.get(id); };
  // the same chord over the note the player has under it
  const slashed = new Map(), over = (c, bass) => { if (bass < 0 || bass === c.root) return c; const id = c.name + '/' + bass; if (!slashed.has(id)) slashed.set(id, { ...c, bass }); return slashed.get(id); };
  const quiet = () => !core.pcAll && !core.pads;
  // nobody has played: a plain round in the key and the style
  function vamp(beat) {
    const b = Math.floor(beat / 4); if (St === 'blues' || K.blues) { const d = BLUES[mod(b, 12)]; return C(name(K.tonic + d, K.minor && d !== 7 ? 'm7' : '7')); }
    const v = VAMP[St === 'jazz' ? (K.minor ? 'jazzminor' : 'jazzmajor') : K.minor ? 'minor' : ['funk', 'neosoul', 'lofi'].includes(St) ? 'rich' : 'major'], [d, q] = v[mod(b, v.length)]; return C(name(K.tonic + d, ['pop', 'rock', 'reggae'].includes(St) && q === 'm7' ? 'm' : q));
  }
  function told(beat) { if (!chart || beat < chart.at - 1e-6) return null; const b = chart.bars[mod(Math.floor((beat - chart.at) / 4 + 1e-6), chart.bars.length)], i = Math.min(b.length - 1, Math.floor(mod(beat - chart.at, 4) / 4 * b.length + 1e-6)); return C(b[i].name) || cur; }
  // chord pads: what they pressed is the chord, and rounds.js knows when the next press is coming. One that was expected
  // and doesn't come is taken back.
  function press(ev) {
    const c = C(ev.name); if (!c) return; const n = taps.cellOf(ev.beat); if (tapped < 0) taps.begin(n); tapped = ev.beat;
    while (taps.length <= n) enterTaps(taps.length); taps.set(n, ev.name); tapSure = 0.97;
    open = open.filter((e) => { if (e.n > n) return true; taps.settle(e); return false; });
  }
  function enterTaps(n) { const e = taps.enter(n); if (e) { open.push(e); tapSure = e.conf; } }
  function stepTaps(from, now) {
    if (Number.isInteger(from / 2)) { tapSure = 0.97; const n = from / 2; if (taps.length <= n) while (taps.length <= n) enterTaps(taps.length); else { const e = open.find((x) => x.n === n); if (e && !pressedIn(n)) tapSure = e.conf; } }
    open = open.filter((e) => { if (now < e.n * 2 + 0.5) return true; if (e.moved) taps.set(e.n, e.from); taps.settle(e); return false; });
  }
  const pressedIn = (n) => tapped >= 0 && taps.cellOf(tapped) === n;
  let tapSure = 0.97;
  // { ch, conf } at a beat, now or a few bars off
  function look(beat, lead = quiet()) {
    const t = told(beat); if (t) return { ch: t, conf: 0.97 };
    if (lead && quiet()) return { ch: vamp(beat), conf: 0.6 };
    if (tapped >= 0) { const now = beat < at + 2 && Math.floor(beat / 2 + 1e-6) === Math.floor(at / 2 + 1e-6), v = taps.look(beat), c = C(v.id); if (c) return { ch: c, conf: now ? tapSure : v.conf }; }
    if (alone) { const p = beat <= at + 1e-6 ? { ch: ear.chord, conf: ear.sure } : ear.predict(Math.floor(beat + 1e-6)); if (p.ch && !(p.conf < 0.6 && core.song.length > 24)) return { ch: p.ch, conf: p.conf }; const v = beat <= at + 1e-6 ? core.now(beat) : core.ahead(beat); if (p.ch) return v.conf > p.conf + 0.1 ? { ch: of(v), conf: v.conf } : { ch: p.ch, conf: p.conf }; }
    const v = beat <= at + 1e-6 ? core.now(beat) : core.ahead(beat); return { ch: over(of(v), core.bassAt(beat, v.root)), conf: v.conf };
  }
  cur = vamp(0);
  const self = {
    core, heard, get chord() { return cur; }, get K() { return K; }, get sure() { return sure; }, get changedAt() { return changedAt; }, get told() { return chart; },
    // how long the round is that they seem to be playing, in beats
    get loop() { if (tapped >= 0) return taps.loop; if (alone) return ear.loop; let b = null; for (const e of core.experts) if (e.L > 1 && (!b || e.w > b.w)) b = e; return b && b.w > 0.1 ? b.L * 4 : 16; },
    setKey(k) {
      const was = K.tonic; K = keyInfo({ root: k.root, scale: k.scale || K.key.scale }); core.setKey(makeKey(K.key)); core.sure = true; named.clear(); ear.setKey(K.key); if (tapped >= 0) taps.rename((n) => { const c = C(n); return c ? name(c.root + K.tonic - was, n.replace(/^[A-G][#b]?/, '').replace(/\/.*$/, '')) : n; });
      // the song moves with its key: everything remembered is remembered up or down there
      const d = mod(K.tonic - was, 12); if (d && core.pcAll) { core.flush(); const turn = (F) => { if (!F) return F; const o = new Float64Array(NC); for (let i = 0; i < NC; i++) o[(i + d * NQ) % NC] = F[i]; return o; }; for (const c of core.cells) { c.F = turn(c.F); c.E = turn(c.E); c.pred = turn(c.pred); c.lab = null; c.v = null; c.over = true; c.keep = null; } core.forecast = null; core.rec = null; core.held.clear(); core.like.clear(); core.song.rename((l) => (l == null ? l : mod((l % 24) + 2 * d, 24) + (l < 24 ? 0 : 24 * (1 + mod(Math.floor(l / 24) - 1 + d, 12))))); }
    },
    setStyle(s) { St = s; core.setStyle(s); ear.setStyle(s); }, round(bars, from) { chart = bars ? { bars, at: from } : null; },
    predictHome: (n) => C(n) || cur, home(ch, t) { cur = ch; sure = 1; changedAt = t; forced = true; },
    on: (pc, q) => C(name(pc, q)) || cur,
    // a chord this song hasn't had yet: a guess that wants more proof than one that has
    get isNew() { if (!core.pcAll) return false; for (let i = Math.floor(at) - 1; i >= 0; i--) if (heard[i] && alike(heard[i], cur)) return false; return true; },
    // worth letting the one go by for? (a line says little in half a beat, so there only when a change is due)
    get unsure() { return tapped >= 0 ? sure < 0.55 : alone ? sure < 0.44 && ear.restless(Math.floor(at)) >= 0.5 : sure < (self.isNew ? 0.85 : 0.62); }, get alone() { return alone; },
    predict: look,
    next(from, far = 8) { const i0 = Math.floor(from * 2 + 1e-6); for (let i = i0 + 1; i <= i0 + far * 2; i++) { if (i % 2 && !chart) continue; const p = look(i / 2); if (!alike(p.ch, cur)) return { beat: i / 2, ...p }; } return null; },
    rootAt(beat) { return (heard[beat] || cur).root; },
    // the third they are really playing: a riff that leans on the flat third over a seventh chord
    get blueThird() { if (cur.third !== 4 || (K.minor && St !== 'blues' && cur.root === (K.tonic + 7) % 12) || !(K.minor || K.blues || St === 'blues')) return false; let lo = 0, hi = 0; for (const s of seen) { const iv = mod(s - cur.root, 12); if (iv === 3) lo++; else if (iv === 4) hi++; } return lo > hi && lo > 0; },
    hear(ev) {
      ear.hear(ev);
      if (ev.type === 'chord') { press(ev); return core.said(ev.name, ev.beat); }
      if (ev.type === 'chroma') return core.chroma(ev);
      if (ev.type === 'on') { if (ev.p != null) { core.note(ev.id, ev.p, ev.v ?? 0.6, ev.beat); seen.push(ev.p % 12); if (seen.length > 24) seen.shift(); } }
    },
    off(ev) { core.off(ev.id); ear.off(ev); },
    // called once a sixteenth: true when the chord moved under the band
    step(from, now, ringing = false, strokes = []) {
      at = from; if (forced) return false;
      if (tapped >= 0) { stepTaps(from, now); if (strokes.filter((x) => x.t > tapped + 0.5 && x.n >= 3 && !x.pad).length > 2) { tapped = -1; open = []; taps = createRounds(); core.pads = false; } }   // off the pads and onto the keys
      ear.weigh(strokes, now);
      if (Number.isInteger(from)) {
        ear.enter(from, quiet()); let n = 0; for (let i = core.cells.length - 1; i >= Math.max(0, core.cells.length - (chorded > 7 ? 192 : 48)); i--) if (core.cells[i].has >= 2) n++; if (n > chorded) chorded = n;
        alone = !quiet() && !core.pads && n < (core.cells.some((c) => c.a) ? 3 : 1);
        // nobody said what key it is in, and now we have heard
        if (!key && core.key.given && (core.key.root !== K.tonic || core.key.minor !== !!K.minor)) { K = keyInfo(core.key.given); named.clear(); ear.setKey(K.key, false); }
      }
      if (!quiet()) { core.tick(now); } const was = cur; let p = look(from);
      // they are letting a chord ring: it is still that chord until we know better
      if (ringing && !chart && p.ch !== cur && p.conf < 0.8) p = { ch: cur, conf: 0.55 }; sure = p.conf;
      if (p.ch !== cur) { cur = p.ch; if (!alike(was, cur)) { changedAt = from; } } if (Number.isInteger(from)) heard[from] = cur; else heard[Math.floor(from)] = cur;
      return !alike(was, cur);
    },
  };
  return self;
}
