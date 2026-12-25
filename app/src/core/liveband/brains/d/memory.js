// The band's memory for chords [core]: which chord it is, which comes next, and how sure to be. Three ways to know: the player
// plays or names a chord; a line implies one; or nobody has said and the band offers a loop of its own. It remembers
// every change by the beat, so a round heard once is arrived at together the second time, and a broken one is dropped.
import { parsePc, SCALES } from '../../../music.js';
import { parseChord, parseRoman, parseProgression, isMinorKey, QUALITIES } from '../../../jam.js';
import { LOOPS, VAMPS, BLUES12 } from './styles.js';

const mod = (x, n) => ((x % n) + n) % n;
const CAND = ['', 'm', '7', 'maj7', 'm7', 'm7b5', 'dim', 'sus4', 'sus2', '5', '6', 'm6', '9', 'maj9', 'm9', 'add9', '7sus4', 'aug', 'dim7', '7#9', '13'];
const COST = { '': 0, m: 0, 7: 0.03, maj7: 0.03, m7: 0.03, 5: 0, m7b5: 0.08, dim: 0.12, sus4: 0.1, sus2: 0.14, 6: 0.3, m6: 0.3, 9: 0.08, maj9: 0.08, m9: 0.08, add9: 0.1, '7sus4': 0.12, aug: 0.2, dim7: 0.12, '7#9': 0.1, 13: 0.14 };
const isMin = (q) => !!QUALITIES[q]?.minor;
const KIND = Object.fromEntries(Object.keys(QUALITIES).map((q) => [q, q === '5' || /sus/.test(q) ? 0 : isMin(q) ? 1 : 2]));   // open, minor, major
export const same = (a, b) => a === b ? !!a : !!a && !!b && a.root === b.root && (KIND[a.quality] === KIND[b.quality] || !KIND[a.quality] || !KIND[b.quality]);

export function createMemory({ key, style, bpb, tempo }) {
  let K = key || null, given = !!key, st = style, minor = true, diat = [], keyPcs = new Set();
  let formCache = null;
  const NAMES = () => K;
  function setKey(k) {
    formCache = null;
    K = k || { root: 'C', scale: /jazz|pop|rock/.test(st) ? 'major' : 'minor' }; minor = isMinorKey(K) || (SCALES[K.scale] || []).includes(3);
    if (K.scale === 'blues' && st === 'blues') minor = false;
    const t = parsePc(K.root), sc = SCALES[K.scale]?.length === 7 ? SCALES[K.scale] : minor ? SCALES.minor : K.scale === 'blues' ? SCALES.mixolydian : SCALES.major;
    keyPcs = new Set(sc.map((i) => (i + t) % 12)); if (K.scale === 'blues') for (const i of SCALES.blues) keyPcs.add((i + t) % 12);
    diat = sc.map((_, i) => { const r = (t + sc[i]) % 12, th = mod(sc[(i + 2) % 7] - sc[i], 12), f = mod(sc[(i + 4) % 7] - sc[i], 12); return parseChord(name(r, f === 6 ? 'dim' : th === 3 ? 'm' : ''), K); });
    if (st === 'blues' && !minor) diat = ['I7', 'IV7', 'V7'].map((x) => parseRoman(x, K));
    if (minor && st !== 'blues') diat.push(parseRoman('V7', K));
  }
  const NN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], name = (r, q) => NN[r] + q;
  setKey(key);
  const loopOf = (table) => String(table[minor ? 'minor' : 'major'][st] || table.minor.pop).split(' ').map((x) => parseRoman(x, K));
  const blues = (k) => { formCache ??= {}; return (formCache[k] ??= BLUES12[k].split(' ').map((x) => parseRoman(x, K))); };
  let loop = null, chart = null, cur = null, sure = 0, heard = false, lastHeard = -99, lastStab = -99, changes = [], mem = [], best = null, bestAt = -1, trust = 0.6, wrongAt = -99, offered = false, misses = 0;
  let lowSays = null, part = -999, hard = false, push = 0, evidence = -99, pend = -99, mid = 60;
  let strike = null, cluster = null, said = -99, frames = null, origin = 0;
  const offer = (now, vamp) => { const form = st === 'blues' ? blues(minor ? 'minor' : tempo < 80 ? 'slow' : 'fast') : loopOf(vamp ? VAMPS : LOOPS); loop = { bars: form, from: Math.floor(now / bpb) * bpb, vamp }; if (st === 'blues') loop.from = Math.floor(origin / bpb) * bpb; };

  const loopAt = (L, b) => { const bars = L.bars, x = mod(Math.floor((b - L.from) / bpb + 1e-6), bars.length), B = bars[x]; if (!Array.isArray(B)) return B; const i = Math.min(B.length - 1, Math.floor(mod(b - L.from, bpb) / bpb * B.length + 1e-6)); return B[i]; };
  function change(ch, beat, how) {
    if (!ch) return; const was = cur; let at = Math.max(0, beat);
    if (how !== 'said' || true) { const near = Math.round(at); at = Math.abs(at - near) < 0.3 ? near : Math.floor(at * 2 + 0.5) / 2; const bar = Math.ceil(at / bpb - 1e-6) * bpb; if (bar - at <= 0.5 && bar > at) { at = bar; if (how === 'heard') push += ((beat < bar - 0.3 ? 1 : 0) - push) * 0.4; } else if (how === 'heard') { if (mod(at, bpb) === 0) push *= 0.6; const line = Math.floor(at / bpb) * bpb; if (at - line <= 1.5 && at > line && evidence < line - 0.55 && !(was && how === 'said')) at = line; } }   // (a player who only plays the backbeat changes on the bar line all the same)   // a push belongs to the bar it lands on
    if (same(was, ch)) { const L = (c) => QUALITIES[c.quality]?.iv.length || 3; const guessed = changes[changes.length - 1]?.how === 'loop', other = how === 'heard' && L(ch) > 3 && ch.pcs.some((p) => !was.pcs.includes(p)); if (L(ch) > L(was) || was.quality === '5' || how === 'said' || other || (guessed && how === 'heard')) { cur = ch; const l = changes[changes.length - 1]; if (l) { l.ch = ch; l.how = how; } } heard = heard || how !== 'loop'; return; }
    // scoring the memory: did it see this coming?
    if (how !== 'loop' && was && !chart) { const g = guess(at, true); if (g && g.conf >= 0.5) { if (same(g.ch, ch)) trust += (1 - trust) * 0.25; else { trust *= 0.72; misses++; wrongAt = at; const l = lag(Math.max(0, Math.ceil(at) - 1)); if (l && l.moves >= 3 && at % bpb === 0) newPart(at, false); } } }
    cur = ch; heard = how !== 'loop'; while (changes.length && changes[changes.length - 1].beat >= at - 1e-6) changes.pop();
    if (!changes.length || !same(changes[changes.length - 1].ch, ch)) changes.push({ beat: at, ch, how });
    mem.length = Math.min(mem.length, Math.floor(at + 0.7)); if (how !== 'loop') fill(Math.floor(at + 0.7)); bestAt = -1;
  }
  function fill(n) { while (mem.length <= n) { const b = mem.length; let c = null; for (const x of changes) if (x.beat <= b + 0.3) c = x.ch; mem.push(c); } }
  // The next chord by memory: the lag (in bars) at which the last while matches what came before it the longest. One
  // matching change is a hunch, three are a form. Lags that make phrases are likelier than lags of 5 or 7 bars.
  function lag(n) {
    if (bestAt === n) return best; bestAt = n; best = null; fill(n); const all = [];
    for (let L = 1; L <= 32; L++) {
      const g = L * bpb; if (n - g < 0) break; let i = n, moves = 0;
      while (i - g >= 0 && i > n - 96 && same(mem[i], mem[i - g])) { if (i > 0 && (i - g === 0 || !same(mem[i - 1], mem[i]))) moves++; i--; }
      const run = n - i, full = run >= g; if (!moves || (L < 2 && moves < 3)) continue;
      const shape = L % 4 === 0 ? 0 : L % 2 === 0 ? 0.35 : 1, s = moves + (full ? 1.5 : 0) + Math.min(2, run / (4 * bpb)) - shape - L * 0.02;
      const c = { L: g, s, moves, full }; all.push(c); if (!best || s > best.s) best = c;
    }
    if (best) best.all = all.filter((c) => c.s > best.s - 1.1);
    return best;
  }
  // the twelve bars: everyone at a blues jam knows them, so if what has been played fits the form so far, so will the rest
  function twelve(t, n) {
    const o = Math.floor(origin / bpb) * bpb, hits = Object.keys(BLUES12).filter((k) => (k === 'minor') === minor).map(blues).filter((F) => { let miss = 0; for (let i = o; i <= n; i++) if (mem[i] && !same(mem[i], F[Math.floor((i - o) / bpb) % 12])) miss++; return miss <= Math.floor((n - o) / (12 * bpb)); });
    if (n - o < bpb - 1 || !hits.length) return null; const at = hits.map((F) => F[mod(Math.floor((t - o) / bpb + 1e-6), 12)]); if (!at.every((c) => same(c, at[0]))) return n - o < bpb ? null : { ch: at[0], conf: 0.4 };
    return { ch: at[0], conf: Math.min(0.95, 0.55 + 0.05 * (n - o) / bpb), lag: -2 };
  }
  // no round to go by, but this chord has gone to the same place every time so far
  function habit(t, n) {
    const cl = changes.filter((x) => x.beat <= n + 0.6), last = cl[cl.length - 1]; if (!last || cl.length < 5) return null; const ahead = t - last.beat; if (ahead <= 0 || ahead > 4 * bpb) return null; const seen = [];
    for (let i = 0; i < cl.length - 1; i++) if (same(cl[i].ch, last.ch) && Math.abs(mod(cl[i].beat, bpb) - mod(last.beat, bpb)) < 0.1) { const q = Math.floor(cl[i].beat + ahead + 0.1); if (q < last.beat && mem[q]) seen.push(mem[q]); }
    if (seen.length < 2) return null; const c = seen[seen.length - 1], k = seen.filter((x) => same(x, c)).length / seen.length; return k > 0.74 ? { ch: c, conf: Math.min(0.75, 0.45 + 0.08 * seen.length), lag: -1, n: seen.length } : null;
  }
  // the tune went somewhere else (the round broke, or the playing jumped): what came before says little about what is next
  function newPart(beat, loud) { if (beat - part < (loud ? 1 : 4) * bpb) { hard ||= loud; bestAt = -1; return; } part = beat; hard = loud; bestAt = -1; }
  const spread = (a, b) => { const out = []; for (let i = Math.max(0, a); i < b; i++) if (mem[i] && !out.some((c) => same(c, mem[i]))) out.push(mem[i]); return out.length; };
  function guess(t, before = false) {
    if (chart) return { ch: loopAt(chart, t), conf: 1 };
    if (before) fill(Math.max(0, Math.ceil(t) - 1)); if (!mem.length) return null; const n = Math.min(Math.max(0, before ? Math.ceil(t) - 1 : Math.floor(t)), mem.length - 1);
    const f = st === 'blues' && twelve(t, n); if (f) return f;
    const m = lag(n);
    if (m) {
      // several times round may each have a say in what comes next: go with most of them
      const votes = []; for (const c of m.all) { let q = Math.floor(t + 1e-6); while (q > n) q -= c.L; if (q < 0 || !mem[q] || !(n - c.L >= part || c.moves >= 3 || t - part > 8 * bpb)) continue; const w = c.s - m.s + 1.2, v = votes.find((x) => same(x.ch, mem[q])); if (v) v.w += w; else votes.push({ ch: mem[q], w, s: c.s }); }
      if (votes.length) { votes.sort((x, y) => y.w - x.w); const tot = votes.reduce((x, v) => x + v.w, 0), v = votes[0], conf = Math.min(1, 0.32 + 0.16 * v.s) * (0.45 + 0.55 * trust) * (0.75 + 0.25 * v.w / tot); if (conf >= 0.5) return { ch: v.ch, conf, lag: m.L }; }
    }
    const h = habit(t, n); if (h && (t - part > 8 * bpb || (!hard && h.n > 2))) return h;
    // a first time round: a fourth bar that hasn't come home yet probably does now
    const s0 = Math.max(Math.floor(part / bpb), changes.length ? Math.floor(changes[0].beat / bpb) : 0), bar = Math.floor(t / bpb + 1e-6);
    if (t >= bar * bpb && (bar - s0) % 4 === 0 && bar - s0 >= 4 && bar === Math.floor(n / bpb) + 1) {
      const back = (bar - 4) * bpb; if (spread(back, bar * bpb) >= 2 && !changes.some((c) => c.beat > back && c.beat % bpb > 0.01)) return { ch: mem[back], conf: 0.55 * (0.5 + 0.6 * trust) };
    }
    return null;
  }

  // a chord from notes struck together (or held under each other): the simplest name that explains all of them
  function identify(w, bass, bias, low = 40) {
    let tot = 0; for (const x of w) tot += x; if (tot < 1e-6) return null; let top = null, second = -9;
    const roots = []; for (let r = 0; r < 12; r++) if (w[r] > 0.03 * tot || r === bass) roots.push(r);
    for (const r of roots) for (const q of CAND) {
      const iv = QUALITIES[q].iv; let inn = 0, miss = 0; const seen = new Set();
      for (const i of iv) { const pc = (r + i) % 12; seen.add(pc); if (w[pc] > 0.04 * tot) inn += w[pc]; else miss += i === 3 || i === 4 ? 0.5 : i === 0 ? 0.4 : i === 7 ? 0.08 : 0.3; }
      let s = (inn - 1.4 * (tot - inn)) / tot - miss - (COST[q] || 0) + (bass === r ? (low < 53 ? 0.2 : 0.06) : 0); if (keyPcs.size && [...seen].every((p) => keyPcs.has(p))) s += 0.05;
      if (bias && q !== '6' && q !== 'm6') for (const b of bias) if (b && b.root === r && (isMin(b.quality) === isMin(q))) { s += 0.12; break; }
      if (!top || s > top.s) { second = top && top.r !== r ? top.s : second; top = { r, q, s }; } else if (r !== top.r && s > second) second = s;
    }
    return top && { ch: parseChord(name(top.r, top.q), K), s: top.s, margin: top.s - second };
  }
  const window = new Float64Array(12); let winFrom = 0, winW = 0, winLow = null;
  const decay = (k) => { for (let i = 0; i < 12; i++) window[i] *= k; winW *= k; };
  function lineFit(ch) { let s = 0; for (let i = 0; i < 12; i++) if (window[i]) s += window[i] * (ch.pcs.includes(i) ? (i === ch.root ? 1.05 : 1) : ch.pcs.some((q) => mod(i - q, 12) === 1) ? -0.9 : -0.3); return winW ? s / winW : 0; }

  return {
    get chord() { return cur; }, get strike() { return strike; }, get sure() { return sure; }, get key() { return K; }, get keyPcs() { return keyPcs; }, get minor() { return minor; }, get loop() { return loop; }, get chart() { return chart; }, get trust() { return trust; }, get push() { return push > 0.6; },
    get led() { return !!chart || (!!loop && !heard); }, get given() { return given; }, changes, lastHeard: () => lastHeard, lastStab: () => Math.max(lastStab, said), wrongAt: () => wrongAt, tonic: () => (st === 'blues' && !minor ? parseRoman('I7', K) : parseChord(K.root + (minor ? 'm' : ''), K)),
    setStyle(s) { st = s; if (loop) { offer(loop.from, loop.vamp); } setKey(K); },
    setKey(k, beat) { const home = (x) => parsePc(x.root) + (isMinorKey(x) || SCALES[x.scale]?.includes(3) ? 0 : 9), up = mod(home(k) - home(K), 12), move = (c) => parseChord(name((c.root + up) % 12, c.quality), k); given = true; if (loop) loop.bars = loop.bars.map((c) => move(c)); if (chart) chart.bars = chart.bars.map((b) => (Array.isArray(b) ? b.map(move) : move(b))); setKey(k); mem = []; changes.length = 0; const c = cur && move(cur); cur = null; bestAt = -1; if (c) change(c, beat, 'loop'); },
    setTempo(t) { tempo = t; },
    play(text, beat) { const r = parseProgression(String(text), K); if (r.error) return false; chart = { bars: r.bars, from: beat }; return true; },
    follow() { chart = null; loop = null; trust = 0.6; },
    // a note arrived
    note(p, v, beat, held) {
      if (origin === 0 && !changes.length) origin = beat > bpb ? beat : 0;
      const pc = mod(p, 12); if (!cluster || beat - cluster.at > 0.13) { cluster = { at: beat, ns: [], done: false }; evidence = pend; pend = beat; } cluster.ns.push({ p, v }); cluster.done = false;
      const on = Math.abs(beat - Math.round(beat)) < 0.1; const w = (0.4 + v) * (on ? 1.3 : 0.6) * (Math.abs(mod(beat + 0.1, bpb) - 0.1) < 0.1 ? 1.4 : 1); window[pc] += w; winW += w; if (p < 52 && on) winLow = { pc, beat }; lastHeard = beat;
      mid += (p - mid) * 0.08; if (on && p <= 52 && p < mid - 5) lowSays = { pc, beat };
    },
    said(nm, beat) { const c = parseChord(nm, K); if (!c) return; said = lastHeard = beat; loop = null; if (!chart) change(c, beat, 'said'); sure = 1; },
    chroma(ev) {
      if (!frames) frames = { w: new Float64Array(12), n: 0, same: 0, last: null }; if (ev.level < 0.04) return;
      let top = 0; for (let i = 0; i < 12; i++) top = Math.max(top, ev.chroma[i]); if (top <= 0) return;
      const fl = frames; for (let i = 0; i < 12; i++) { const x = ev.chroma[i] / top; fl.w[i] = fl.w[i] * 0.62 + (x > 0.22 ? x : 0); } lastHeard = ev.beat;
      const g = guess(ev.beat), id = identify(fl.w, ev.bass, [cur, g && g.ch]); if (!id || id.s < 0.45) { fl.same = 0; return; }
      if (fl.last && same(fl.last, id.ch)) fl.same++; else { fl.same = 1; fl.since = ev.beat; } fl.last = id.ch;
      if (fl.same >= (id.margin > 0.12 ? 2 : 4) && !chart) { if (!same(cur, id.ch)) { loop = null; change(id.ch, fl.since - 0.1, 'heard'); fl.w.fill(0); } heard = true; lastStab = ev.beat; sure = 1; }
    },
    // think again, at `now`, about the chord sounding from here on
    update(now, sounding) {
      const n = Math.max(0, Math.floor(now + 1e-6)), known = Math.max(0, Math.floor(now - 0.4));
      if (cluster && !cluster.done) {
        cluster.done = true; const w = new Float64Array(12); let lo = 200, hi = 0; for (const x of cluster.ns) { w[mod(x.p, 12)] += 0.5 + x.v; lo = Math.min(lo, x.p); hi = Math.max(hi, x.p); }
        for (const h of sounding) if (cluster.at - h.beat < 2.5 && h.p < lo - 4 && cluster.at > h.beat) { lo = h.p; w[mod(h.p, 12)] += 0.5; }
        const k = w.filter((x) => x > 0).length, g = guess(cluster.at);
        const five = k === 2 && lo < 64 ? w.findIndex((x, i) => x && w[(i + 7) % 12]) : -1;
        if (cluster.ns.length > 1 && (k >= 3 || five >= 0)) {
          const id = five >= 0 ? { s: 1, ch: parseChord(name(five, '5'), K) } : identify(w, mod(lo, 12), [cur, g && g.ch], lo); if (id && id.s > 0.55) { lastStab = cluster.at; strike = { ch: id.ch, at: cluster.at, s: Math.min(1, id.s) * (five >= 0 ? 0.7 : 1) }; if (!chart) { loop = null; change(id.ch, cluster.at, 'heard'); } sure = 1; winW = 0; window.fill(0); }
        }
      }
      // a hand that plays its own bass note names the chord with it: the one the round expects, one heard before on that
      // root, or the key's own. A fifth or a third under the same chord is just the bass moving.
      if (lowSays && !chart) {
        const { pc, beat } = lowSays; lowSays = null; const down = mod(beat + 0.12, bpb) < 0.25;
        if (cur && pc === cur.root) { if (down && !loop) lastStab = Math.max(lastStab, beat); }
        else if (lastStab < beat - 0.2 && (down || !cur || !cur.pcs.includes(pc))) { const g = guess(beat), c = (g && g.ch.root === pc && g.ch) || [...changes].reverse().map((x) => x.ch).find((x) => x.root === pc) || diat.find((x) => x.root === pc); if (c) { loop = null; winW = 0; window.fill(0); change(c, beat, 'heard'); lastStab = beat; sure = 1; } }
      }
      if (chart) { const c = loopAt(chart, now); if (!same(c, cur) || c.quality !== cur.quality) change(c, now, 'loop'); fill(known); return; }
      const chords = now - lastStab < 3 * bpb || now - said < 8 * bpb;
      if (!chords && !loop && !(cur && mem.length && lag(mem.length - 1)) && now - said > 8 * bpb) offer(now, lastHeard < 0);
      if (loop && loop.vamp && lastHeard > 0) offer(now, false);
      if (!cur) { change(loop ? loopAt(loop, now) : null, 0, 'loop'); }
      if (!chords && loop) {
        // a line over the band's own loop: it holds unless the line plainly says otherwise (over the twelve bars everyone knows, it
        // takes a low root to say so: blues licks lean on every chord alike)
        const c = loopAt(loop, now); let pick = c;
        if (winW > 3 && winFrom <= now) { let bs = lineFit(c) + 0.55; for (const d of diat) { if (st === 'blues' && !(winLow && winLow.pc === d.root)) continue; const s = lineFit(d) + (winLow && winLow.pc === d.root && now - winLow.beat < 4 ? 0.5 : 0); if (s > bs) { bs = s; pick = d; } } }
        if (!same(pick, cur)) change(pick, now, 'loop');
      } else if (!chords && winLow && now - winLow.beat < 1 && winLow.pc !== cur.root && winW > 1.2) {
        const d = diat.find((x) => x.root === winLow.pc); if (d && lineFit(d) > lineFit(cur) + 0.3) change(d, winLow.beat, 'heard');
      } else if (winW > 2.2) {   // broken chords: three or more notes of one, spread over the beat
        const id = identify(window, winLow && now - winLow.beat < 3 ? winLow.pc : -1, [cur, guess(now)?.ch]); if (id && id.s > 0.75 && !same(id.ch, cur) && lineFit(id.ch) > lineFit(cur) + 0.45) { change(id.ch, Math.max(winFrom, now - 0.5), 'heard'); lastStab = now; }
      }
      const g = guess(n); fill(known);
      if (!loop && g && g.lag && g.conf >= 0.5 && !same(g.ch, cur) && Math.floor(now) > (changes[changes.length - 1]?.beat ?? -1) && lastStab < n - 0.35 && now - n < 0.3) change(g.ch, n, 'loop');
    },
    beat(b) { if (mod(b, bpb) === 0) { decay(0); window.fill(0); winLow = null; winFrom = b; } else decay(0.85); },
    // the chord to play at t (t may be ahead of the playhead), and how sure that is
    at(t, now) {
      if (push > 0.6 && !chart && mod(t, bpb) >= bpb - 0.51 && t > now) t = Math.ceil(t / bpb) * bpb;
      if (chart) return { ch: loopAt(chart, t), conf: 1 };
      if (loop && !(now - lastStab < 3 * bpb)) { const c = loopAt(loop, t), here = Math.floor(t / bpb + 1e-6) === Math.floor(now / bpb + 1e-6); return { ch: here && cur && !same(c, cur) && winW > 3 ? cur : c, conf: 0.95 }; }
      const n = Math.floor(now + 1e-6), last = changes[changes.length - 1]; if (!cur) return { ch: null, conf: 0 };
      if (t <= Math.max(now, last ? last.beat : 0) + 0.01 || (Math.floor(t) === n && now - n > 0.03)) return { ch: cur, conf: sure };
      const g = guess(t); if (g && g.conf >= 0.5) return g.lag == null && !same(g.ch, cur) ? g : { ch: same(g.ch, cur) && Math.floor(t) === n ? cur : g.ch, conf: g.conf };
      const line = mod(t, bpb) < 0.01 || Math.floor(t / bpb) > Math.floor(now / bpb); return { ch: cur, conf: line ? 0.35 : 0.75 };
    },
    // the first change after t, looking no further than `span` beats
    next(t, now, span = 2 * bpb) { const c = this.at(t, now).ch; for (let b = Math.floor(t) + 1; b <= t + span; b++) { const g = this.at(b, now); if (g.conf >= 0.5 && g.ch && !same(g.ch, c)) return { beat: b, ch: g.ch, conf: g.conf }; } return null; },
    newPart, settled: () => { const g = mem.length ? lag(mem.length - 1) : null; return !!g && g.moves >= 3; },
    chordsIn(a, b) { const out = []; let c = null; for (const x of changes) if (x.beat <= a + 0.01) c = x; if (c) out.push({ beat: a, name: c.ch.name }); for (const x of changes) if (x.beat > a + 0.01 && x.beat < b) out.push({ beat: x.beat, name: x.ch.name }); return out; },
    guessKeyFromChords() { if (!given && changes.length > 3 && changes.length % 4 === 0) this.guessKey(changes.slice(-12).flatMap((c) => c.ch.pcs.map((p, i) => ({ p, beat: 0, end: i ? 1 : 1.6 })))); },
    guessKey(notes) {   // no key given: the scale that holds the most of what was played, home where they rest
      const w = new Float64Array(12); for (const n of notes) w[mod(n.p, 12)] += 0.3 + Math.min(2, (n.end ?? n.beat + 0.5) - n.beat); let bst = null;
      for (let r = 0; r < 12; r++) for (const sc of ['major', 'minor']) { const s = SCALES[sc]; let x = 0; for (let i = 0; i < 12; i++) x += w[i] * (s.includes(mod(i - r, 12)) ? 1 : -1.2); x += w[r] * 0.6 + w[(r + 7) % 12] * 0.25; if (changes[0] && changes[0].ch.root === r && isMin(changes[0].ch.quality) === (sc === 'minor')) x += 1.5; if (!bst || x > bst.x) bst = { x, r, sc }; }
      setKey({ root: NN[bst.r], scale: bst.sc });
    },
    NAMES,
  };
}
