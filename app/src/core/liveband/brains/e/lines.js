// The ear for a player with one line and no chords [core]: which of the key's chords does each bar of the melody lean on,
// heard together with the bars four, eight and twelve before it, since that is how songs go round. chords.js hears
// better as soon as there are chords to hear; harmony.js decides which of the two the band follows.
import { QUALITIES } from '../../../jam.js';
import { spellPc } from '../../../music.js';
import { chordOf, alike, keyInfo, mod } from './theory.js';
import { VAMP } from './styles.js';

const QS = ['', 'm', '7', 'maj7', 'm7', '5', 'sus4', 'sus2', 'm7b5', 'dim', 'dim7', 'aug', '6', 'm6', '9', 'm9', 'maj9', '7#9', 'add9', 'm11', '13', '7sus4', '7b9', '6/9'];
const TEMPLATES = QS.map((q) => ({ q, iv: [...new Set(QUALITIES[q].iv.map((i) => i % 12))], prior: QUALITIES[q].prior }));
// what can be told apart in a spectrum: no sixths or elevenths, which are other chords' overtones as often as not
const PLAIN = TEMPLATES.filter((t) => ['', 'm', '7', 'maj7', 'm7', '5', 'sus4', 'm7b5', 'dim', '9', 'm9', 'maj9'].includes(t.q));
const BLUES = [0, 5, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7], BLUES_LONG = [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7];

export function createHarmony({ key, style, tempo }) {
  let K = keyInfo(key), St = style, cur = null, bass = -1, bassAt = -99, planned = -1, told = null, said = -99, evidence = -99, changedAt = 0, sure = 0.3, doneStroke = -1, lastStrum = -99, strumBefore = -99;
  let trust = 0.75, bet = null;   // how often a change the band expected has come true lately
  let lastMove = 0, moved = null; const holds = [], memo = new Map(), heard = [], lineNotes = [], good = [], chroma = new Float64Array(12); let chromaW = 0, chromaAt = -99, chromaCand = null, chromaN = 0, restart = 0, attackAt = null;
  const name = (pc, q) => spellPc(mod(pc, 12), K.key) + q, C = (n) => chordOf(n, K.key);
  const homeQ = () => (St === 'blues' || K.blues ? (K.minor ? 'm7' : '7') : ['funk', 'neosoul', 'jazz', 'lofi'].includes(St) ? (K.minor ? 'm7' : 'maj7') : K.minor ? 'm' : '');
  const home = () => C(name(K.tonic, homeQ()));
  cur = home();
  const bluesOn = () => St === 'blues' || K.blues;
  // the blues everybody knows, checked against what has been heard; the quick change (IV in bar 2) if they play it
  function blues(beat) {
    const form = (F) => { let ok = 0, no = 0; for (let b = Math.max(0, planned - 48); b < planned; b++) { const h = heard[b]; if (!h || h.src !== 'strum') continue; (h.ch.root === mod(K.tonic + F[mod(Math.floor(b / 4), 12)], 12) ? ok++ : no++); } return { F, ok, no }; };
    const a = form(BLUES), b = form(BLUES_LONG), f = b.ok > a.ok || (a.ok === b.ok && tempo() > 100) ? b : a;
    if (f.no > 7 && f.no > f.ok) return null;
    const d = f.F[mod(Math.floor(beat / 4), 12)];
    return { ch: C(name(K.tonic + d, K.minor && d !== 7 ? 'm7' : '7')), conf: 0.72 };
  }
  function vamp(beat) { const v = VAMP[St === 'jazz' ? (K.minor ? 'jazzminor' : 'jazzmajor') : K.minor ? 'minor' : ['funk', 'neosoul', 'lofi'].includes(St) ? 'rich' : 'major'], [d, q] = v[mod(Math.floor(beat / 4), v.length)]; const plain = ['pop', 'rock', 'reggae'].includes(St) && q === 'm7' ? 'm' : q; return { ch: C(name(K.tonic + d, plain)), conf: 0.6 }; }

  const self = {
    get chord() { return cur; }, get K() { return K; }, get sure() { return sure; }, get changedAt() { return changedAt; }, heard, get lastStrum() { return lastStrum; }, loop: 16,
    setKey(k, moved = true) {
      const d = mod(keyInfo(k).tonic - K.tonic, 12); K = keyInfo(k); memo.clear(); if (evidence < 0) { cur = home(); return; } if (!moved || !d) return;
      // the song moves with its key
      const up = (c) => C(name(c.root + d, c.name.replace(/^[A-G][#b]?/, ''))) || c; cur = up(cur); for (const i in heard) heard[i] = { ...heard[i], ch: up(heard[i].ch) };
      for (const i in barW) barW[i] = { ...barW[i], w: barW[i].w.map((_, j) => barW[i].w[mod(j - d, 12)]) }; for (const n of lineNotes) n.p += d;
    }, setStyle(s) { St = s; if (evidence < 0) cur = home(); },
    round(bars, at) { told = bars ? { bars, at } : null; memo.clear(); },
    get told() { return told; },
    predictHome(n) { return C(n) || home(); }, home(ch, t) { cur = ch; sure = 1; changedAt = t; },
    // what comes at this beat: { ch, conf }. The longest stretch of the past that ends the way now does says what follows.
    predict(beat, lead = false) { const id = beat * 2 + (lead ? 1 : 0) + planned * 4096; let r = memo.get(id); if (!r) { if (memo.size > 200) memo.clear(); r = self.think(beat, lead); memo.set(id, r); } return r; },
    think(beat, lead) {
      if (told) { const b = told.bars[mod(Math.floor((beat - told.at) / 4), told.bars.length)], i = Math.min(b.length - 1, Math.floor(mod(beat - told.at, 4) / 4 * b.length)); if (beat >= told.at) return { ch: C(b[i].name) || b[i], conf: 0.97 }; }
      const end = planned, votes = new Map(); let tot = 0, best = null;
      const solid = heard[end] ?? null;
      if (solid && evidence >= 0) {
        for (let D = 4; D <= Math.min(128, end); D += 4) {
          let L = 0, miss = 0; for (let i = 0; i < 40; i++) { const a = heard[end - i], b = heard[end - i - D]; if (!a || !b) break; if (alike(a.ch, b.ch)) L += (b.src === 'guess' ? 0.4 : 1) * (miss ? 0.6 : 1); else if (++miss > 0 && i < 3) break; else if (miss > 1) break; }
          const p = beat - D <= end ? heard[beat - D] : null; if (!p || L < 1.5) continue;
          const w = Math.pow(L / 4, 1.5) * (D % 16 === 0 ? 1.9 : D % 8 === 0 ? 1.3 : 0.8) * (D <= 32 ? 1.1 : 1), k = p.ch.root + ':' + p.ch.third;
          const v = votes.get(k) || { w: 0, ch: p.ch, L: 0, D }; v.w += w; if (L >= v.L) { v.L = L; v.D = D; v.ch = p.ch; } votes.set(k, v); tot += w;
        }
        for (const v of votes.values()) if (!best || v.w > best.w) best = v;
      }
      if (bluesOn()) { const b = blues(beat); if (b && (!best || (best.w / tot) * Math.min(1, 0.3 + best.L / 12) < b.conf)) return b; }
      if (lastStrum < beat - 24 && evidence >= 0 && lineNotes.length) { const a = self.ahead(beat); if (a) return a; }
      let out = best ? { ch: best.ch, conf: (best.w / tot) * Math.min(1, 0.32 + best.L / 12) * (trust > 0.6 ? 1 : 0.4 + trust), D: best.D } : null;
      if (evidence < 0 && lead) return vamp(beat);
      if (!out || out.conf < 0.5) {   // nothing has come round yet: four and eight bars are where songs turn back to the top
        const b = Math.floor(beat / 4) - restart, first = heard[restart * 4 + mod(beat, 4)] || heard[restart * 4];
        if (b === 4 && first && Math.floor(end / 4) < Math.floor(beat / 4) && beat - end <= 4) { if (!out || alike(out.ch, first.ch) || out.conf < 0.45) out = { ch: first.ch, conf: 0.56 }; }
      }
      return out || { ch: cur, conf: evidence < 0 ? 0.3 : 0.34 };
    },
    // the next chord that isn't this one, within `far` beats
    next(from, far = 8, lead = false) { for (let b = Math.floor(from) + 1; b <= from + far; b++) { const p = self.predict(b, lead); if (p.ch && (p.ch.root !== cur.root || !alike(p.ch, cur))) return { beat: b, ...p }; } return null; },
    // does a change usually come on a bar line like this one? (when it isn't known which, the band waits a moment)
    restless(beat) { if (evidence < 0) return 0; if (holds.length > 1) { const h = holds.slice(-6).sort((a, b) => a - b); if (beat - lastMove < h[(h.length - 1) >> 1] - 1.6) return 0; } let c = 0, n = 0; for (let b = beat - 4; b >= Math.max(4, beat - 24); b -= 4) { if (!heard[b] || !heard[b - 1]) break; n++; if (!alike(heard[b].ch, heard[b - 1].ch)) c++; } return n >= 1 ? c / n : 0.4; },
    hear(ev) {
      if (ev.type === 'chord') { const c = C(ev.name); if (c) { said = ev.beat; lastStrum = ev.beat; take(c, ev.beat, 'strum', 1); } return; }
      if (ev.type === 'chroma') {
        if (ev.level < 0.04) return; const m = Math.max(...ev.chroma, 1e-6), dt = Math.min(1, Math.max(0, ev.beat - chromaAt)); chromaAt = ev.beat; const k = Math.exp(-dt / 0.45); chromaW = chromaW * k + 1;
        // each note brings its fifth and third along as overtones: take those back out
        const clean = ev.chroma.map((x, i) => Math.max(0, x - 0.26 * ev.chroma[(i + 5) % 12] - 0.1 * ev.chroma[(i + 8) % 12]) / m);
        for (let i = 0; i < 12; i++) chroma[i] = chroma[i] * k + clean[i];
        if (attackAt != null && ev.beat >= attackAt - 0.02) {   // one pitch standing alone just after an attack is a melody note
          const o = clean.map((x, i) => [x, i]).sort((a, b) => b[0] - a[0]); if (o[1][0] < 0.5 * o[0][0]) { const n = { p: 60 + o[0][1], t: attackAt, v: ev.level, id: null, e: attackAt + 0.5 }; lineNotes.push(n); if (lineNotes.length > 260) lineNotes.splice(0, 120); attackAt = null; self.onLine?.(n); } else if (ev.beat - attackAt > 0.5) attackAt = null;
        }
        if (ev.bass >= 0) { bass = ev.bass; bassAt = ev.beat; }
        const w = new Map(); chroma.forEach((x, i) => { const y = x / chromaW; if (y > 0.36) w.set(i, y); });
        if (w.size >= 2 && w.size < 7) { const r = nameSet(w, ev.beat, null, true); if (r && r.score > 0.6) { if (chromaCand && alike(chromaCand, r.ch)) chromaN++; else { chromaCand = r.ch; chromaN = 1; } if (chromaN >= 2) { lastStrum = ev.beat; if (!alike(r.ch, cur) || r.ch.pcs.length > cur.pcs.length) take(r.ch, ev.beat - 0.3, 'strum', 0.75); else confirm(ev.beat, 'strum'); } } }
        return;
      }
      if (ev.type === 'on' && ev.p == null) { attackAt = ev.beat; const f = 0.12; chromaW *= f; for (let i = 0; i < 12; i++) chroma[i] *= f; return; }
      if (ev.type === 'on') { lineNotes.push({ p: ev.p, t: ev.beat, v: ev.v ?? 0.6, id: ev.id }); if (lineNotes.length > 260) lineNotes.splice(0, 120); if (ev.p < 48) { bass = ev.p % 12; bassAt = ev.beat; } }
    },
    off(ev) { const n = lineNotes.findLast((x) => x.id === ev.id); if (n) n.e = ev.beat; },
    // weigh what has arrived; returns true when the chord moved under the band
    weigh(strokes, now) {
      const was = cur;
      for (let i = Math.max(0, strokes.length - 6); i < strokes.length; i++) {
        const s = strokes[i]; if (s.pad || s.t <= doneStroke) { if (!(s.t === doneStroke && s.ps.length > (s.read || 0))) continue; }
        if (s.t < planned - 4) continue;
        const pcs = new Map(); for (const p of s.ps) pcs.set(p % 12, 1);
        doneStroke = s.t; s.read = s.ps.length;
        const lowp = Math.min(...s.ps);
        if (pcs.size >= 3 || (pcs.size === 2 && s.ps.length >= 2)) {
          if (Math.abs(bassAt - s.t) < 0.6 && bass >= 0 && lowp < 48) pcs.set(bass, 1); else if (Math.abs(bassAt - s.t) < 0.2 && bass >= 0) pcs.set(bass, 1);
          const r = nameSet(pcs, s.t, s.ps); if (r && r.score > 0.35) { if (pcs.size >= 3 || r.power) { lastStrum = s.t; take(r.ch, s.t, 'strum', 0.9); } }
        }
      }
      // a pad held is a chord held: the change we expected didn't come, so go back to where they are
      if (moved && said > -1 && lastStrum === said && now > moved.beat + 0.3) { if (said < moved.beat - 0.6) { const m = moved; moved = null; trust *= 0.6; memo.clear(); cur = m.from; changedAt = now; sure = 0.8; for (let i = m.beat; i <= planned; i++) heard[i] = { ch: cur, src: 'strum' }; lastMove = holds.length ? m.beat - (holds.pop() || 0) : lastMove; } else moved = null; }
      if (now - lastStrum > 5 && said < 0) line(now);
      return was !== cur && !alike(was, cur) ? cur : null;
    },
    // the band moves into this beat: with the loop if it knows it, else staying where it is
    enter(beat, lead) {
      planned = beat; const p = self.predict0(beat, lead);
      if (p.ch && p.conf >= 0.44 && p.ch !== cur) { if (!alike(p.ch, cur)) { changedAt = beat; moved = { beat, from: cur }; if (evidence >= 0 && beat > lastMove) { holds.push(beat - lastMove); lastMove = beat; } } cur = p.ch; sure = p.conf; } else sure = Math.max(p.ch && alike(p.ch, cur) ? p.conf : 0.34, mod(beat, 4) ? 0.6 : 0);
      heard[beat] = { ch: cur, src: 'guess' }; memo.clear(); if (mod(beat, 4) === 0 && evidence >= 0) bet = { beat, ch: p.conf >= 0.44 ? p.ch : null };
      if (p.D) self.loop = p.D;
    },
    predict0(beat, lead) { planned = beat - 1; const p = self.predict(beat, lead); planned = beat; return p; },
    get lostAt() { return restart * 4; },
  };
  function confirm(t, src) { memo.clear(); const b = Math.max(0, Math.floor(t + 0.12)); evidence = Math.max(evidence, t); for (let i = b; i <= planned; i++) if (heard[i] && alike(heard[i].ch, cur)) heard[i].src = src; sure = Math.max(sure, 0.9); }
  function take(ch, t, src, s) { memo.clear(); if (told && t >= told.at - 0.3) return;   // they asked for a round: play the round
    if (bet && src === 'strum' && t > bet.beat - 0.15 && t < bet.beat + 2.1) { if (bet.ch) trust += alike(bet.ch, ch) ? 0.25 * (1 - trust) : -0.3 * trust; bet = null; }
    const f = t - Math.floor(t), same = alike(ch, cur); let b = Math.max(0, f > 0.42 ? Math.floor(t + 0.6) : Math.floor(t + 0.12));
    const quiet = strumBefore; if (src === 'strum') strumBefore = t;
    if (same) { if (ch.pcs.length >= cur.pcs.length || src === 'strum') { cur = ch; } for (let i = Math.max(0, Math.floor(t + 0.12)); i <= Math.max(planned, 0); i++) heard[i] = { ch, src }; sure = Math.max(sure, s); evidence = Math.max(evidence, t); return; }
    // a stroke from before the bar line that says what the last chord was is old news
    if (t < planned - 0.12 && heard[planned - 1] && alike(heard[planned - 1].ch, ch) && b <= planned - 1 + (f > 0.42 ? 1 : 0)) { heard[planned - 1].src = src; return; }
    // they left the one empty (a skank, a late stab): the change still belongs to the bar line, and is remembered there
    if (src === 'strum' && b % 4 && b % 4 < 3 && quiet < b - (b % 4) - 0.6 && quiet > b - (b % 4) - 3 && b <= planned) b -= b % 4;
    // the form they were in has been left: count bars from here
    const pb = Math.floor((b + 0.01) / 4); if (b % 4 === 0 && good.length > 3 && pb - restart >= 8 && pb % 4 === 0) { restart = pb; }
    if (src !== 'guess' && b > lastMove) { holds.push(b - lastMove); lastMove = b; }
    good.push(b); if (good.length > 8) good.shift();
    cur = ch; changedAt = Math.max(t, 0); sure = s; evidence = Math.max(evidence, t);
    for (let i = Math.min(b, planned < 0 ? b : Math.max(b, 0)); i <= Math.max(planned, b); i++) heard[i] = { ch, src };
  }
  function nameSet(pcs, t, ps = null, plain = false) {
    const S = [...pcs.keys()], pred = planned >= 0 ? self.predict(Math.floor(t + 0.12)).ch : null, low = ps ? Math.min(...ps) % 12 : -1, deep = Math.abs(bassAt - t) < 1.2 ? bass : -1;
    // a left hand and a tune, octaves apart, is not a power chord: the low note names the key's own chord there
    if (S.length === 2 && ps && Math.max(...ps) - Math.min(...ps) > 19 && Math.min(...ps) < 52) {
      const has = (i) => K.set.has((low + i) % 12), q = has(4) && has(7) ? '' : has(3) && has(7) ? 'm' : null, c = q == null ? null : C(name(low, q));
      if (!c || !S.every((x) => c.pcs.includes(x))) return null; return { ch: cur.root === c.root && cur.third === c.third ? cur : pred && pred.root === c.root ? pred : c, score: 0.6, power: true };
    }
    if (S.length === 2) { const d = mod(S[1] - S[0], 12); if (d !== 7 && d !== 5) return null; const r = d === 7 ? S[0] : S[1]; const c5 = C(name(r, '5')); if (cur.pcs.includes(S[0]) && cur.pcs.includes(S[1]) && !(ps && ps.length >= 2 && Math.min(...ps) < 55 && cur.root !== r)) return { ch: cur, score: 0.6, power: false }; return { ch: c5, score: 0.8, power: true }; }
    let best = null; const tot = [...pcs.values()].reduce((a, b) => a + b, 0);
    for (let r = 0; r < 12; r++) for (const T of plain ? PLAIN : TEMPLATES) {
      let inn = 0, extra = 0, n = 0; for (const [pc, w] of pcs) { if (T.iv.includes(mod(pc - r, 12))) inn += w; else extra += w; }
      let miss = 0; for (const i of T.iv) if (pcs.has((r + i) % 12)) n++; else miss += i === 0 ? 1.1 : i === 3 || i === 4 ? 0.9 : i === 7 ? 0.3 : 0.8;
      let s = (inn - 1.2 * extra) / tot - 0.3 * miss + T.prior * 0.6 + 0.02 * n;
      if (deep === r) s += 0.2; else if (low === r && ps && Math.min(...ps) < 53) s += 0.14;
      if (T.iv.every((i) => K.set.has((r + i) % 12))) s += 0.09; if (r === K.tonic) s += 0.03;
      if (T.q === '5' && S.length > 2) s -= 0.5; if (/^m?6/.test(T.q) && deep !== r) s -= 0.12;
      if (pred && pred.root === r) s += 0.1; if (cur.root === r) s += 0.05;
      if (!best || s > best.s) best = { s, r, q: T.q };
    }
    return best && { ch: C(name(best.r, best.q)), score: best.s };
  }
  // One line, no chords: which of the key's chords does this bar's melody lean on? Bars four apart are heard together,
  // since that is how songs go round, so the second time through the band already knows.
  const barW = [];
  function gather(bar, now) {
    const ns = lineNotes.filter((n) => n.t > bar - 0.15 && n.t < Math.min(now + 0.01, bar + 3.85)), w = new Float64Array(12); let tot = 0;
    ns.forEach((n, i) => { const x = (0.35 + Math.min(1.5, (n.e ?? now) - n.t)) * (Math.abs(n.t - Math.round(n.t)) < 0.12 ? 1.3 : 0.8) * (i ? 1 : 1.35); w[n.p % 12] += x; tot += x; });
    // the low note a line keeps landing on is a root, whatever is played over it
    let low = 99, lows = 0; for (const n of ns) { if (n.p < low) { low = n.p; lows = 0; } if (n.p === low) lows++; }
    return { w, tot, low: low < 56 && (lows > 1 || (ns[0].p === low && ns[0].t < bar + 0.15)) ? mod(low, 12) : -1, n: ns.length, last: ns.length ? ns[ns.length - 1].t : -9 };
  }
  function lineBest(bar, now) {
    const W = new Float64Array(12); let tot = 0; const g = now > bar ? gather(bar, now) : { w: W, tot: 0, n: 0 };
    for (let i = 0; i < 12; i++) W[i] = g.w[i]; tot = g.tot; let past = 0;
    for (const [d, k] of [[16, 0.85], [32, 0.6], [48, 0.4]]) { const o = barW[bar - d]; if (o && o.tot) { for (let i = 0; i < 12; i++) W[i] += o.w[i] * k; tot += o.tot * k; past++; } }
    if (tot < 0.6) return null; let best = null; const all = [];
    const prevCh = heard[bar - 1] && bar > 0 ? heard[bar - 1].ch : null;
    const rich = ['jazz', 'neosoul', 'lofi', 'funk'].includes(St);
    for (let d = 0; d < 12; d++) for (const q of rich ? ['7', 'm7', 'maj7'] : ['', 'm']) {
      const r = (K.tonic + d) % 12, c = C(name(r, q)), odd = c.pcs.filter((x) => !K.set.has(x)); if (odd.length > 1) continue;
      let s = 0; for (let i = 0; i < 12; i++) s += c.pcs.includes(i) ? W[i] : -0.75 * W[i]; s /= tot; s += 0.16 * (W[r] / tot) - (rich ? 0.09 : 0.12) * c.pcs.filter((x) => W[x] < 0.05 * tot).length;
      for (const x of odd) s -= W[x] > 0.12 * tot ? 0.03 : 0.3;
      if (g.low === r) s += 0.3; if (r === K.tonic) s += 0.05; else if (d === 5 || d === 7 || (K.minor ? d === 8 || d === 3 || d === 10 : d === 9)) s += 0.03; else s -= 0.05;
      if (prevCh && alike(prevCh, c)) s -= 0.04; const o = heard[bar - 16]; if (o && o.src === 'line' && alike(o.ch, c)) s += 0.1;
      all.push({ c, s }); if (!best || s > best.s) best = { c, s };
    }
    const now0 = all.find((x) => alike(x.c, cur)); return best && { ch: best.c, s: best.s, cur: now0 ? now0.s : -0.5, n: g.n, past, last: g.last };
  }
  function line(now) {
    if (bluesOn() || told || planned < 0 || now < 0.8) return;
    const bar = Math.floor(planned / 4) * 4, into = now - bar;
    if (into < 0.3 && bar >= 4) { const g = gather(bar - 4, bar); if (!barW[bar - 4]) { barW[bar - 4] = g; if (!g.tot) return; const b = lineBest(bar - 4, bar); barW[bar - 4] = g; if (b) for (let i = bar - 4; i < bar; i++) heard[i] = { ch: b.ch, src: 'line' }; memo.clear(); } return; }
    const b = lineBest(bar, now); if (!b || !b.n) return; evidence = Math.max(evidence, b.last);
    if (!alike(b.ch, cur) && b.s - b.cur > (into > 2.6 ? 9 : b.n >= 4 ? 0.1 : b.n >= 3 ? 0.18 : 0.34)) take(b.ch, bar, 'line', 0.62); else if (into > 1.4) sure = Math.max(sure, 0.62);
  }
  self.ahead = (beat) => {
    // a bar they leave empty every time: the turn back to the top, so the chord that leads there
    const b0 = Math.floor(beat / 4) * 4, was = barW[b0 - 16], next = heard[b0 - 12];
    if (was && !was.tot && next && next.src === 'line' && next.ch.root === K.tonic) return { ch: C(name(K.tonic + 7, ['pop', 'rock', 'reggae'].includes(St) ? '' : '7')), conf: 0.6 }; const b = lineBest(Math.floor(beat / 4) * 4, -1); return b && b.past ? { ch: b.ch, conf: 0.5 + 0.12 * b.past } : null; };
  return self;
}
