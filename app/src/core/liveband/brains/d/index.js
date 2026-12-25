// The live band, brain D [core]: a rhythm section that knows the changes and answers back. It keeps CONTRACT.md.
// ears.js and listen.js hear the player; harmony.js asks chords.js and memory.js what the chord is and what is next;
// form.js knows the section; players.js plays, from styles.js, never the same bar twice (vary.js); talk.js writes the
// answers. This one is the bandleader: it takes directions, decides each bar what
// everybody is doing and how hard, follows the player's clock, and hands each sixteenth to the players in turn.
import { rng } from '../../../transforms.js';
import { STYLES } from './styles.js';
import { createEars } from './ears.js';
import { createHarmony } from './harmony.js';
import * as play from './players.js';
import { Form } from './form.js';
import { createListener } from './listen.js';
import { compose, TURN_WORDS } from './talk.js';
import { keyInfo } from './scales.js';
import { bassTail, compTail, refill } from './vary.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), num = (x, d) => (Number.isFinite(+x) && x !== null && x !== '' ? +x : d);
const PARTS = ['drums', 'bass', 'keys', 'guitar'];
const LIFT = { chorus: 0.28, verse: -0.08, bridge: 0.02, intro: -0.16, outro: -0.1 };

export function createBrain({ seed = 1, meter = [4, 4], tempo = 100, style = 'pop', key = null } = {}) {
  const bpb = Math.max(1, meter[0] * 4 / meter[1]), R = rng(`band-d:${seed}`), Rt = rng(`band-d-hands:${seed}`);
  let st = STYLES[style] ? style : 'pop', T = STYLES[st], bpm = num(tempo, 100), s8 = 0.5, s16 = 0.5;
  const swingFor = () => { s8 = T.s8 ? clamp(T.s8 - Math.max(0, bpm - (st === 'jazz' ? 130 : 110)) * 0.0011, 0.54, 0.68) : 0.5; s16 = T.s16 || (T.s8 ? 0.5 : 0.5); }; swingFor();
  const ears = createEars({ bpb, tempo: bpm, s8 }), H = createHarmony({ key, style: st, bpb, tempo: bpm }), E = ears.S, F = new Form(H.B), L2 = createListener({ swing8: () => s8 > 0.57 });
  const D = { feel: 'normal', dyn: null, section: null, saidLvl: null, build: null, drop: null, brk: null, solo: null, trade: null, swing: null, pocket: 0, ending: null, hold: -99, lift: null,
    part: Object.fromEntries(PARTS.map((p) => [p, { on: true, busy: 0, level: 0 }])) };
  const M = { drums: {}, bass: {}, keys: {}, guitar: {} }, queue = [], lines = [], barsLog = [], directions = [];
  const doing = { drums: 'listening', bass: 'listening', keys: 'listening', guitar: 'listening' }, sounding = { drums: 0, bass: 0, keys: 0, guitar: 0 };
  let floor = 0, step16 = 0, base = bpm, far = 0, bar = -1, P = { base: 0 }, tier = 0, lvl = 0.35, lastTier = 0, now = 0, pos = 0, section = 'intro', entered = { drums: 0, bass: null, keys: null, guitar: null }, G = null, lineRow = null, pick = {}, lay = 0, done = false, lastLick = -99, stopped = false, returned = -99, notes = [], drift = null, crashAt = null, choruses = 0, away = null, hush = false, speech = null, lastSaid = -9, lastWho = null, turns = {}, lastFill = null, lastOff = -99, askedAt = -99, hushAt = -99;
  const recentBass = [], compWas = { keys: [], guitar: [] };

  /* ---- directions */
  function apply(d, at) {
    const b = Math.ceil(at / bpb - 1e-6), onBar = b * bpb;
    switch (d.do) {
      case 'feel': if (['half', 'normal', 'double'].includes(d.feel)) { D.feel = d.feel; G = null; if (at % bpb === 0) crashAt = lvl > 0.35 ? at : null; } break;
      case 'dynamics': { const was = lvl, to = d.to != null ? num(d.to, was) : was + num(d.by, 0); D.dyn = { to: clamp(to, 0.02, 1), e: E.energy }; D.section = null; D.lift = null; G = null; break; }
      case 'section': if (d.name in LIFT) { const up = d.name === 'chorus'; D.section = { name: d.name, at }; D.lift = null; section = d.name; D.dyn = null; D.drop = null; P.base = Math.floor(at / bpb); G = null; if (up) crashAt = at; } break;
      case 'build': D.build = { from: onBar, to: onBar + clamp(Math.round(num(d.bars, 2)), 1, 16) * bpb }; D.drop = null; break;
      case 'drop': D.drop = { at, e: E.energy ?? 0.4 }; D.build = null; break;
      case 'full': { const was = D.drop || D.brk || D.trade || D.solo || PARTS.some((p) => !D.part[p].on); D.drop = D.brk = D.trade = D.solo = D.build = null; for (const p of PARTS) { D.part[p].on = true; entered[p] = Math.min(entered[p] ?? 0, Math.floor(at / bpb)); } G = null; if (was) crashAt = at; break; }
      case 'break': D.brk = { from: onBar, to: onBar + clamp(Math.round(num(d.bars, 1)), 1, 8) * bpb }; break;
      case 'part': { const p = D.part[d.part]; if (!p) break; if (d.on != null) { p.on = !!d.on; p.asked = p.on; if (p.on) entered[d.part] = Math.min(entered[d.part] ?? 1e9, Math.floor(at / bpb)); else for (let i = lines.length - 1; i >= 0; i--) if (lines[i].part === d.part) lines.splice(i, 1); } if (d.busy != null) p.busy = clamp(num(d.busy, 0), -1, 1); if (d.on == null && (d.busy != null || d.level != null)) p.asked = true; if (d.level != null) p.level = clamp(num(d.level, 0), -1, 1); G = null; break; }
      case 'solo': { const n = clamp(Math.round(num(d.bars, 8)), 1, 64); D.trade = null; D.solo = { part: d.part, from: onBar, to: onBar + n * bpb }; if (d.part in D.part) { D.part[d.part].on = true; entered[d.part] = Math.min(entered[d.part] ?? 1e9, b); } break; }
      case 'trade': D.solo = null; D.trade = { from: onBar, bars: clamp(Math.round(num(d.bars, 4)), 1, 16) }; break;
      case 'swing': D.swing = clamp(num(d.amount, 0), 0, 1); break;
      case 'pocket': D.pocket = clamp(num(d.ms, 0), -30, 30); break;
      case 'style': if (STYLES[d.style]) { st = d.style; T = STYLES[st]; D.swing = null; swingFor(); H.setStyle(st); G = null; pick = {}; M.keys = {}; M.guitar = {}; P.base = Math.floor(at / bpb); crashAt = lvl > 0.4 ? at : null; } break;
      case 'key': { const k = typeof d.key === 'string' ? parseKeyWord(d.key) : d.key; if (k && k.root) H.setKey({ root: k.root, scale: k.scale || H.key.scale }, at); break; }
      case 'tempo': { const to = clamp(num(d.bpm, bpm + num(d.by, 0)), 40, 260); if (to !== bpm) { base = bpm = to; drift = to; D.hold = at + 16; swingFor(); H.setTempo(bpm); } break; }
      case 'chords': H.play(d.text, at); break;
      case 'follow': H.follow(); break;
      case 'ending': {
        let n = d.bars != null ? clamp(Math.round(num(d.bars, 2)), 1, 16) : 2; if (d.bars == null) { const home = H.tonic().root; for (let k = 2; k <= 5; k++) { const g = H.at(onBar + k * bpb, now); if (g.conf >= 0.5 && g.ch && g.ch.root === home) { n = k; break; } } }
        D.ending = { from: onBar, at: onBar + n * bpb }; D.drop = D.brk = D.build = D.trade = D.solo = null; for (const p of PARTS) if (!D.part[p].on) D.part[p].on = false; break;
      }
      default: break;
    }
  }
  const parseKeyWord = (w) => { const m = /^\s*([A-Ga-g][#b]?)\s*(m(?:in(?:or)?)?|maj(?:or)?|\w+)?/.exec(w); if (!m) return null; const s = (m[2] || '').toLowerCase(); return { root: m[1][0].toUpperCase() + m[1].slice(1), scale: /^m(in(or)?)?$/.test(s) ? 'minor' : /^maj/.test(s) || !s ? 'major' : s }; };

  /* ---- the bar: who plays, what, how hard */
  function level(S) {
    const e = ears.listen(now); let x = e == null ? 0.38 : e;
    if (D.dyn) x = clamp(D.dyn.to + (D.dyn.e == null || e == null ? 0 : (e - D.dyn.e) * 0.6), 0, 1);
    if (D.section) x += LIFT[D.section.name] || 0; if (D.lift) { x += D.lift.by * clamp((D.lift.to - S) / (4 * bpb), 0, 1); if (S > D.lift.to) D.lift = null; }
    if (D.build && S >= D.build.from) x += 0.45 * clamp((S - D.build.from) / (D.build.to - D.build.from), 0, 1);
    if (D.drop) x = Math.min(x, 0.22); if (e == null) x += 0.05 * Math.sin((S / bpb) * Math.PI / 8);
    return clamp(x, 0.05, 1);
  }
  const TH = [0.27, 0.5, 0.75], tierOf = (x, t) => { let k = 0; for (let i = 0; i < 3; i++) if (x > TH[i] + (t > i ? -0.05 : 0.015)) k = i + 1; return k; };
  const fits = (g) => (g.lo == null || bpm >= g.lo) && (g.hi == null || bpm < g.hi);
  function choose(list, name, score = null) {   // stay on the one you were on unless there is a reason: a groove is a promise
    const c = list.filter(fits), L = c.length ? c : list; if (!L.length) return null; let w = L.map((g, i) => (score ? score(g) : 0) + R() * 0.5 + (pick[name] === i ? -0.15 : 0)); const i = w.indexOf(Math.max(...w)); pick[name] = i; return L[i];
  }
  const overlap = (g) => { if (T.tri || E.barsHeard < 2) return 0; const k = g.k.split('|')[0]; let s = 0; for (let i = 0; i < 16; i++) if (k[i] !== '.' && k[i] != null) s += (E.lean[i] || 0) > 0.5 ? 0.4 : -0.15; return s; };
  function newBar(b, S) {
    ears.bar(b); bar = b; const t0 = b * bpb, was = P; let moved = false;
    if (barsLog.length) { const l = barsLog[barsLog.length - 1]; l.chords = H.chordsIn(l.bar * bpb, (l.bar + 1) * bpb); }
    if (b > 0 && !P.trade && !D.solo) {   // what the bar that ended says about where the song is
      const k = (b - 1) * H.B.cpb, labs = [H.B.label(k + 1), H.B.label(k + H.B.cpb / 2 + 1)], heardIt = E.onsets.some((o) => o.beat >= t0 - bpb - 0.2) || H.B.pads, e = E.energy ?? 0.4; F.settle(b - 1, e); F.bar(b - 1, labs, e, heardIt); 
      if (F.changed && F.count > 1) { moved = true; if (F.cur.name === 'chorus') choruses++; }
    }
    lvl += (level(S) - lvl) * 0.8; let t = tierOf(lvl, tier); if (t < tier && F.cur?.name === 'chorus' && !D.dyn && !D.drop && !away && (E.energy ?? 0) > F.cur.home - 0.1 && quietFor() < 3) t = tier;   // (a chorus sags only if they do)
    const pb = b - was.base, fresh = !G || pb % 8 === 0 || t !== tier; lastTier = tier; tier = t;
    P = { base: was.base, base0: was.base }; if (crashAt != null && crashAt >= t0 - 1e-6 && crashAt < t0 + bpb) { P.crash = crashAt; } crashAt = null;
    // come in one at a time: the drummer first, the bass when the root is known, then a chord, then the guitar
    const heard = E.first != null, loud = (E.energy ?? 0) > 0.7, need = heard ? { bass: 1, keys: loud ? 1 : 2, guitar: loud ? 1 : 4 } : { bass: 1, keys: 2, guitar: 6 };
    for (const p of ['bass', 'keys', 'guitar']) if (entered[p] == null && b >= need[p]) entered[p] = b;
    if (section === 'intro' && b >= 4 && !D.section) section = 'verse';
    if (D.section && Math.abs((E.energy ?? 0.4) - (D.section.e ??= E.energy ?? 0.4)) > 0.3 && b * bpb - D.section.at > 4 * bpb) { D.section = null; }
    if (!D.section && b >= 4 && F.cur) section = /^part/.test(F.cur.name) ? 'bridge' : F.cur.name;
    if (moved && !D.section) { P.base = F.start; G = null; }
    if (D.solo && t0 >= D.solo.to) { D.solo = null; G = null; } if (D.solo && t0 >= D.solo.from) P.solo = D.solo.part;
    if (D.trade && t0 >= D.trade.from) P.trade = Math.floor((b - D.trade.from / bpb) / D.trade.bars) % 2 === 0 ? 'band' : 'you';
    P.front = P.trade ? (P.trade === 'band' ? 'guitar' : null) : P.solo && P.solo !== 'you' ? P.solo : null; P.room = P.trade === 'you' ? 0.72 : P.solo === 'you' ? 0.72 : 1; if (P.front !== was.front || P.trade !== was.trade || P.solo !== was.solo) G = null;
    if (fresh || !G) {
      G = D.feel === 'half' && T.half ? T.half[0] : choose(T.tiers[P.trade === 'you' || (P.front && P.front !== 'drums') ? Math.max(0, tier - 1) : tier], 'g' + tier, overlap);
      // a bridge changes the room before it changes the volume: the hand goes to the ride, the foot keeps two and four
      if (section === 'bridge' && G.h && !G.r && !T.tri && D.feel === 'normal') G = { ...G, h: null, o: null, r: 'x.x.x.x.x.x.x.x.', p: '....x.......x...' }; else if (section === 'bridge' && T.tri && D.feel === 'normal') G = G.r ? { ...G, r: null, h: G.r, x: '.........x..' } : { ...G, h: null, o: null, r: G.h, p: '...x.....x..' };
      lineRow = G.bass[Math.floor(R() * G.bass.length)];
      pick.keys = choose(T.keys[tier].map((x) => ({ x })), 'kc')?.x; pick.guitar = choose(T.guitar[tier].map((x) => ({ x })), 'gc')?.x;
    }
    P.mask = now - E.last < 1.6 && ears.density(now) > 0.45;
    const end = D.ending, brk = D.brk && t0 >= D.brk.from && t0 < D.brk.to ? D.brk : null; if (D.brk && t0 >= D.brk.to) { P.crash = t0; D.brk = null; } P.brk = brk;
    if (D.build && t0 >= D.build.to) { P.crash = t0; D.lift = { by: 0.22, to: t0 + 8 * bpb }; D.build = null; P.base = b; G = null; tier = Math.max(tier, 2); G = choose(T.tiers[tier], 'g' + tier, overlap); lineRow = G.bass[0]; }
    if (D.build && t0 >= D.build.from) P.roll = D.build;
    if (D.drop) { P.drop = true; if (E.energy > Math.max(D.drop.e + 0.12, 0.45) && t0 - D.drop.at >= bpb) { D.drop = null; P.drop = false; P.crash = t0; } }
    if (st === 'lofi' && tier < 3) P.crash = null;
    // how the bar turns the corner
    const q = b - P.base, form = st === 'blues' ? 12 : 8, soon = lines.length === 0 && D.next && D.next.some((x) => Math.abs(x - (t0 + bpb)) < 0.3), quietly = tier === 0 && !soon;
    if (!P.roll && !P.drop && !brk && D.part.drums.on) {
      const turn = F.cur && b - F.start < 200 && !D.section ? F.turn(b) : q % form === form - 1 ? 2 : q % 4 === 3 ? 1 : 0; let n = turn === 2 ? [1, 1, 2, 4][tier] : turn === 1 ? [0, 1, 1, 2][tier] : 0; if (st === 'lofi') n = Math.min(n, 2); if (D.solo && D.solo.from === t0 + bpb) n = 0; if (soon) n = Math.max(n, tier > 1 ? 2 : 1); if (end && t0 + bpb === end.at) n = Math.max(2, tier > 2 ? 4 : 2); if (P.trade && (b + 1 - D.trade.from / bpb) % D.trade.bars === 0) n = Math.max(n, 1); if (b === 0 || (b < 3 && !soon)) n = 0; if (n === 4 && bpb < 4) n = 2;
      if (n === 1 && !soon && !end && R() < 0.3) { n = 0; P.turn = R() < 0.5 ? 'open' : 'kick'; }
      if (n && (!quietly || R() < 0.6 || end)) { let L = T.fills[n]; const i = ((pick['f' + n] ?? -1) + 1 + (L.length > 2 && R() < 0.3 ? 1 : 0)) % L.length; let f = L[i]; pick['f' + n] = i; if (JSON.stringify(f) === lastFill) f = refill(f, R); lastFill = JSON.stringify(f); P.fill = { at: t0 + bpb - n, len: n, rows: f, v: 0.75 + 0.1 * tier, soft: st === 'lofi' }; }
      else if (q % 2 === 1 && tier > 0 && R() < 0.4) P.turn = R() < 0.5 ? 'open' : 'kick';
      if (st !== 'lofi' && was.fill && was.fill.len >= 2 && tier >= 2 && !(P.solo && !was.solo)) P.crash ??= t0; if (moved && F.start === b && tier >= 2 && st !== 'lofi' && !P.solo) P.crash ??= t0;
    }
    // the player's repeated accents, where the pattern has nothing: at most two, never on top of the backbeat
    if (!T.tri && bpb === 4 && E.barsHeard >= 2 && tier > 0 && D.feel === 'normal') { const k = G.k.split('|'), kr = k[(b - P.base) % k.length] || k[0], c = []; for (let i = 1; i < 16; i++) if (i % 8 !== 4 && kr[i] === '.' && E.shape[i] > 0.7 && E.lean[i] > 0.6 && i % 4 !== 1) c.push([E.lean[i] * E.shape[i] + (i % 4 ? 0.1 : 0), i]); P.lock = new Set(c.sort((x, y) => y[0] - x[0]).slice(0, 2).map((x) => x[1])); }
    barsLog.push({ bar: b, chords: H.chordsIn(t0, t0 + bpb), energy: Math.round(lvl * 100) / 100, section, feel: D.feel, playerLed: !H.led && E.first != null });
  }

  // No bar comes round unchanged where a hand would have turned it: the bass keeps its first half and turns the second,
  // and a comping row that has just been played is played another way.
  function bassRow(b) {
    const src = lineRow || G?.bass[0]; if (P.low) return st === 'reggae' ? 'R-----......' : T.tri ? 'R---........' : 'R-----..........'; if (!src || src === 'W' || D.feel !== 'normal') return src; if (P.bassSrc === src) return P.bassRow; P.bassSrc = src;
    const segs = src.split('|'), root = H.at(b * bpb + 0.01, now).ch?.root, seen = (x) => recentBass.some((o) => o.b >= b - 8 && o.b < b && o.row === x && H.at(o.b * bpb + bpb / 2 + 0.1).ch?.root === root); let row = segs[(((b - P.base) % segs.length) + segs.length) % segs.length]; const seg = row;
    for (let k = 0; k < 14 && seen(row); k++) row = bassTail(k > 6 ? row : seg, R, 0.3 + k * 0.05); recentBass.push({ b, row }); if (recentBass.length > 12) recentBass.shift(); return (P.bassRow = row);
  }
  function compRow(part, src, b, hold) {
    if (!src || D.feel !== 'normal' || D.part[part].busy < -0.2) return src; const m = compWas[part], c = m.find((x) => x.b === b && x.src === src); if (c) return c.row;
    const segs = src.split('|'); let row = segs[(((b - P.base) % segs.length) + segs.length) % segs.length]; const run = (x) => m.some((o) => o.b === b - 1 && o.row === x), pad = !/[xXo]/.test(row.slice(1));
    if (run(row) && (!pad || R() < 0.4)) for (let k = 0; k < 6 && run(row); k++) row = compTail(row, R, hold); m.push({ b, src, row }); if (m.length > 6) m.shift(); return row;
  }

  /* ---- playing a note: swing, the pocket, the hand */
  const ctx = { bpb, R, H, ears: E, hit(part, p, at, d, v, { lay: k, tri, late = 0 } = {}) {
    if (!(d > 0)) return; const o = D.part[part], b = Math.floor(at + 1e-6), f = at - b; let g = f;
    if (T.s8 || s8 > 0.52 || tri) g = f < s8Base(tri) ? f / s8Base(tri) * s8 : s8 + (f - s8Base(tri)) / (1 - s8Base(tri)) * (1 - s8); else { const h = f < 0.5 ? 0 : 0.5, x = f - h; g = h + (x < 0.25 ? x / 0.25 * s16 / 2 : s16 / 2 + (x - 0.25) / 0.25 * (0.5 - s16 / 2)); }
    const ms = (T.lay[k] ?? 0) + lay * 1000 + D.pocket + (Rt() + Rt() - 1) * 4; let t = b + g + ms / 1000 * bpm / 60 + late; if (D.pocket >= 0) t = Math.max(t, b + g); if (t < floor) t = floor;
    const vel = clamp(v * (P.room ?? 1) * (!P.front ? 1 : P.front === part ? 1.12 : 0.78) * (1 + o.level * 0.5) * (0.95 + 0.1 * Rt()), 0.03, 1); sounding[part] = at; notes.push({ part, p, t, d: Math.max(0.03, d), v: vel });
  } };
  const s8Base = (tri) => (tri ? 2 / 3 : 0.5);

  /* ---- when they go quiet */
  const quietFor = () => (E.held.size ? 0 : now - Math.max(E.last, lastOff));
  // their longest ordinary wait between attacks, lately: a silence only means something against that
  const usualWait = () => { const o = E.onsets.slice(-24); if (o.length < 6) return 9; const g = o.slice(1).map((x, i) => x.beat - o[i].beat).sort((a, b) => a - b); return Math.max(g[Math.floor(g.length * 0.92)], ...o.slice(1).map((x, i) => (x.beat - o[i].beat)).filter((x) => x > 2)); };
  // chords, and then one long note: the kit steps out from under it
  function oneNote() {
    const o = E.onsets, l = o[o.length - 1]; if (!l || l.n > 2 || E.held.size > 2 || (hush ? l.beat > hushAt + 0.1 && l.beat - o[o.length - 2].beat < 1.6 : !E.held.size || now - l.beat < 0.8)) return false; if (hush) return true;
    const back = o.slice(-14).filter((x) => x.beat < l.beat - 0.1), g = back.slice(1).map((x, i) => x.beat - back[i].beat).sort((a, b) => a - b); return back.length > 5 && g[g.length >> 1] < 1.1 && back.filter((x) => x.n > 2).length > back.length * 0.4;
  }
  function silence(S, t0) {
    if (away && (now - E.last < 0.6 || E.held.size)) { away = null; G ??= T.tiers[tier][0]; returned = S; P.fill = null; if (E.energy > 0.45 && S === t0 && st !== 'lofi') P.crash = S; }
    const was = hush; hush = !away && !D.solo && !D.trade && !D.ending && !P.roll && !P.brk && !H.B.pads && oneNote(); if (hush && !was) hushAt = E.last; H.pedal = hush && E.held.size ? Math.min(...[...E.held.values()].map((n) => n.p)) : null; if (hush) { P.fill = null; P.crash = null; }
    // the one note was the last one, and they have let it go: the bar line that just went by was the goodbye
    if (was && S - t0 >= 0.5 && S - t0 < 1 && quietFor() > 0.35 && now - E.last > 1.6 && bar > 3) { hush = false; H.pedal = null; leave(S, M.bass.root === H.tonic().root ? t0 : null); return; }
    if (away || D.solo || D.trade || D.ending || D.build || D.brk || D.drop || H.chart || H.B.pads || E.first == null || E.audio > now - 2 || S < askedAt + 24 || bar < 3) return;
    const w = usualWait(), q = quietFor(), due = Math.max(1.6, Math.min(w * 1.15 + 0.4, 12)); if (S - t0 < 0.4 || q < due || (q < 6 && (ears.restingAt(bar) || ears.restingAt(Math.floor(E.last / bpb + 0.1))))) return;
    leave(S);
  }
  function leave(S, ring = null) { const l = H.at(Math.max(0, E.last), now).ch, home = l && l.root === H.tonic().root; away = { at: S, ring: ring ?? Math.ceil(S / bpb - 1e-6) * bpb + (home ? 0 : 4 * bpb), ch: home ? l : H.tonic() }; if (ring == null && homeHit(Math.floor(S / bpb) * bpb)) away.ring = Math.floor(S / bpb) * bpb; P.fill = null; P.crash = null; P.stop = false; stopped = false; lines.length = 0; speech = null; }
  // did the band land on home with them on this bar line? then that was the ending
  const homeHit = (t0) => M.bass.root === H.tonic().root && M.bass.at >= t0 - 0.01 && M.bass.at < t0 + 0.6 && E.last < t0 + 0.6;
  // A quiet pulse while they might come back, then the home chord, once, and nothing more until they do.
  function wait(S, beat) {
    if (S < away.ring) { if (beat % 2 === 1 && D.part.drums.on) ctx.hit('drums', 44, S, 0.1, 0.3, { lay: 'p' }); for (const p of PARTS) doing[p] = p === 'drums' ? 'keeping a quiet pulse in case you come back' : 'waiting for you'; return; }
    if (S === away.ring) { away.rung = true; const ch = away.ch, C = context(S, bar, S, {}), v = 0.34 + 0.2 * lvl; if (D.part.bass.on && entered.bass != null) ctx.hit('bass', 28 + (((ch.root - 28) % 12) + 12) % 12, S, 2 * bpb - 0.5, v + 0.12, { lay: 'k' }); if (D.part.keys.on && entered.keys != null) for (const p of voiced(ch, C, [52, 69])) ctx.hit('keys', p, S, 2 * bpb - 0.5, v, { lay: 'k' }); }
    for (const p of PARTS) doing[p] = S < away.ring + 2 * bpb ? 'letting it ring' : 'waiting for you';
  }

  function step(S) {
    const b = Math.floor(S / bpb + 1e-6), t0 = b * bpb, beat = S - t0;
    for (let i = 0; i < queue.length;) if (queue[i].at <= S + 1e-6) apply(queue.splice(i, 1)[0].d, S); else i++;
    D.next = queue.map((q) => q.at);
    if (S % 1 === 0) H.beat(S); H.update(Math.max(0, now), held()); H.step(S); 
    if (b !== bar) newBar(b, S);
    const L = level(S); if (Math.abs(L - lvl) > 0.02) lvl += (L - lvl) * (Math.abs(L - lvl) > 0.12 ? 0.6 : 0.2);
    // a jump in how hard they play is answered now, not at the next bar line
    const t = tierOf(lvl, tier); if (S % 1 === 0 && beat > 0 && beat < bpb - 1 && t >= tier + 1 && lvl > [0, TH[0], TH[1], TH[2]][t] + 0.06 && !P.roll && !D.drop && b > 1) { tier = t; G = choose(T.tiers[tier], 'g' + tier, overlap); lineRow = G.bass[Math.floor(R() * G.bass.length)]; pick.keys = choose(T.keys[tier].map((x) => ({ x })), 'kc')?.x; pick.guitar = choose(T.guitar[tier].map((x) => ({ x })), 'gc')?.x; if (t > 1 && st !== 'lofi') crashAt = t0 + bpb; H.newPart(t0, true); if (section === 'verse' && t > 1 && !D.section) section = 'chorus'; }
    if (E.energy != null && loudNow() && b >= 1) for (const p of ['bass', 'keys', 'guitar']) entered[p] ??= b;
    // something is coming on the next bar line (they said so): lead into it
    if (beat === Math.max(0, bpb - 1) && !P.fill && !P.roll && !P.stop && !P.brk && D.part.drums.on && b > 0 && queue.some((q) => q.at === t0 + bpb && ['section', 'full', 'feel', 'style', 'ending', 'part'].includes(q.d.do) && !(q.d.do === 'part' && q.d.on !== true))) { const L = T.fills[1]; P.fill = { at: S, len: 1, rows: L[Math.floor(R() * L.length)], v: 0.8 }; P.drop = false; }
    if (D.ending && S >= D.ending.at) return finish(S);
    follow(S); L2.tick(now); silence(S, t0); if (away) return wait(S, beat);
    // they stopped dead where they always play: stop with them
    const quiet = now - E.last, chordal = now - H.lastStab() < 3 * bpb;
    if (!stopped && E.barsHeard > 3 && chordal && E.shape[0] > 0.6 && now > t0 + 0.3 && beat < 2.1 && E.last < t0 - 0.2 && E.held.size === 0 && steadyHand() && S - returned > 2 * bpb && !P.solo && !P.trade && !D.ending && !H.chart && S > askedAt + 4 * bpb) { stopped = { bar: b }; }
    if (stopped) { if (quiet < 0.6 || b > stopped.bar + 1 || (b > stopped.bar && beat >= 1.5)) { if (quiet < 0.6) returned = S; else { stopped = false; P.stop = false; P.crash = null; away = { at: S, ring: Math.ceil(S / bpb) * bpb, ch: H.tonic() }; if (homeHit(t0)) away.ring = t0; return wait(S, beat); } if (b === stopped.bar) P.crash = Math.ceil(S); stopped = false; P.stop = false; G ??= T.tiers[tier][0]; if (quiet >= 0.6) G = choose(T.tiers[tier], 'g' + tier); returned = S; } else { P.stop = b === stopped.bar; P.pick = returned > 0; } }
    if (P.brk && !(beat === 0 && t0 === P.brk.from)) { for (const p of PARTS) doing[p] = 'out until the break ends'; if (S >= P.brk.to - 1) play.drums(context(S, b, t0, { P: { ...P, stop: true, pick: S >= P.brk.to - 1 && lvl > 0.2, base: P.base } })); return; }
    if (P.brk) { hitAll(S, 0.5); return; }
    const C = context(S, b, t0, {}); say(C);
    if (D.part.drums.on && !hush) play.drums(C); talk(C); if (D.part.bass.on && entered.bass != null && !(M.bass.busyTill > S + 0.01)) play.bass(C, M.bass);
    play.keys(C, M.keys); play.guitar(C, M.guitar);
  }
  const steadyHand = () => { const o = E.onsets.slice(-24); return o.length > 11 && o.every((x, i) => !i || x.beat - o[i - 1].beat < 1.3); };   // (someone who never leaves a beat empty)
  const loudNow = () => (E.energy ?? 0) > 0.8;
  const held = () => { const o = [...E.held.values()]; for (let i = E.notes.length - 1, k = 0; i >= 0 && k < 12; i--, k++) if (E.notes[i].end != null && now - E.notes[i].end < 0.05) o.push(E.notes[i]); return o; };
  // how likely a change is on this bar line, from how long they have been staying on chords
  const restless = () => { const c = H.changes; if (!c.length) return 0; const last = c[c.length - 1].beat, k = Math.round((bar * bpb - last) / bpb), ds = c.slice(1).map((x, i) => Math.max(1, Math.round((x.beat - c[i].beat) / bpb))).slice(-8), n = ds.filter((d) => d >= k).length, m = ds.filter((d) => d === k).length; return (m + 0.35) / (n + 1); };
  // the third they are playing over this root, when it isn't the chord's: a minor-third riff over a seventh chord
  const theirThird = (root) => { let a = 0, z = 0; for (let i = E.notes.length - 1; i >= 0 && E.notes[i].beat > now - 16; i--) { const iv = (E.notes[i].p - root + 120) % 12; if (iv === 3) a++; else if (iv === 4) z++; } return a > 1 && a > z ? 3 : z > a ? 4 : null; };
  const centre = () => { const n = E.notes.slice(-24); return n.length < 3 ? null : n.reduce((a, x) => a + x.p, 0) / n.length; };
  function context(S, b, t0, over) {
    const den = ears.density(now), active = ears.active(now), chordal = now - H.lastStab() < 2 * bpb, c = centre(), lineLead = active && !chordal && E.first != null, out = P.solo || (P.trade === 'you' ? 'you' : P.trade === 'band' ? 'guitar' : null);
    const keyR = c == null ? [52, 70] : c < 57 ? [58, 76] : c < 67 ? [50, 67] : [50, 66], gR = c == null ? [62, 78] : c < 57 ? [64, 80] : c < 67 ? [67, 82] : [55, 70];
    const mids = chordal && (c == null || (c >= 57 && c < 68));   // (chord pads name no pitches, and sound around the middle)
    const full = (p) => D.part[p].on && entered[p] != null, thin = lineLead || (out && out !== 'you') || out === 'you', dense = active && den > 1.3;
    const kt = clamp(tier - (thin ? 1 : 0), 0, 3), gt = tier;
    let keyRow = thin ? T.keys[Math.min(kt, 1)][0] : pick.keys; let gRow = T.guitar[gt]?.length ? pick.guitar : null;
    // if the player has all the places the keys would stab, the keys hold instead: one part cuts, one part lasts
    if (P.mask && keyRow && st !== 'jazz' && !/---/.test(keyRow) && [...keyRow.split('|')[0]].filter((x, i, a) => x !== '.' && x !== '-' && !(i && E.shape[Math.round(i * 16 / a.length) % 16] > 0.6)).length < 3) keyRow = T.tri ? 'x-----------|x-------x---' : 'x---------------|x---------x-----';
    // a player who never rests is a loop: from the second phrase on somebody sits one out, unless it is all hands
    const phr = Math.max(0, Math.floor((b - F.start) / 4)), last = (b - F.start) % 8 === 7, calm = b > 7 && !out && PARTS.every((q) => D.part[q].on) && !D.build && !P.roll, sit = (p) => !D.part[p].asked && calm && full('keys') && full('guitar') && gRow && (tier === 3 ? p === 'keys' && last : p === 'guitar' ? (st === 'jazz' ? phr % 2 === 0 : phr % 4 === 1) && st !== 'reggae' && T.gmode !== 'power' : phr % 4 === 2 && (chordal || !active));
    const talking = speech && S < speech.to ? speech.who : null, up = section === 'chorus' && choruses > 1 ? 4 : 0;
    const solo1 = L2.mode(now) === 'line'; P.low = solo1 && E.first != null && c != null && c < 54 && L2.openness(t0, 3, 16) < 0.8 && !D.part.bass.asked && b > 2;
    const lift = ([a, z], top) => [Math.min(a + up, top - 14), Math.min(z + up, top)];
    const compers = st === 'jazz' && !D.solo, dub = st === 'reggae' && P.mask && E.shape[4] > 0.6 && E.shape[12] > 0.6 && full('guitar') && !out && D.part.bass.on;
    const spare = !P.mask || st === 'jazz' || T.gmode === 'power' || !gRow ? 9 : [...gRow.split('|')[0]].filter((x, i, a) => x !== '.' && x !== '-' && !(E.shape[Math.round(i * 16 / a.length) % 16] > 0.6)).length + (T.tri ? 1 : 0);
    // the same for the guitar once the tune is up: two notes ringing over the top, where it would have cut
    const ring = (spare <= 2 || (dense && gt < 2 && T.gmode !== 'skank' && T.gmode !== 'green')) && (tier > 1 || (tier > 0 && (chordal || D.part.guitar.asked))) && !dub && !lineLead && !out && st !== 'jazz'; if (ring) gRow = T.tri ? (tier < 2 ? '......x-----|............' : 'x-----x-----|x--------x--') : tier < 2 ? '........x-------|................' : tier > 2 ? 'x-------x-------|x-------x---x---' : '........x-------|........x---x---';
    const gOn = full('guitar') && !!gRow && !hush && !sit('guitar') && !(talking && talking !== 'guitar') && (spare > 2 || ring) && !dub && !(compers && tier < 2 && !chordal) && !((lineLead || out) && gt < 3) && !(dense && !ring && gt < 2 && T.gmode !== 'skank' && T.gmode !== 'green');
    return { ...ctx, M, T, S, bar: b, t0, now, G: G || T.tiers[0][0], line: bassRow(b), P, tier, lvl, style: st, tri: !!T.tri, jazz: st === 'jazz', strum: st === 'neosoul' || st === 'lofi' ? 0.015 : 0.003, feelK: D.feel === 'double' ? 2 : 1, busyDrums: D.part.drums.busy, busyBass: out === 'drums' ? -1 : D.part.bass.busy, busy: den, active, known: H.lastStab() >= t0 - 0.6, restless: restless(),
      P, talking, hush, spoke: E.last > t0 - 0.3 || S - t0 >= 1, solo1, keys: { on: full('keys') && out !== 'keys' && !(compers && chordal && active && tier < 3 && !D.part.keys.asked), busy: hush || (talking && talking !== 'keys') ? -0.7 : D.part.keys.busy, row: out === 'drums' ? 'x...............' : sit('keys') ? (T.tri ? 'x-----------|............' : 'x---------------|................') : compRow('keys', keyRow || T.keys[1][0], b, st === 'reggae'), mode: 'keys', n: tier > 1 && !dense ? 4 : 3, range: lift(mids ? [48, 64] : keyR, st === 'lofi' ? 72 : 79), open: mids, weave: !lineLead, vel: thin ? 0.85 : 1 },
      guitar: { on: gOn && out !== 'guitar', busy: D.part.guitar.busy, dub, row: compRow('guitar', P.low && !out ? (T.tri ? '............|...x....x...' : '................|....x.....x.....') : gRow || '', b, ['skank', 'green', 'boogie', 'power'].includes(T.gmode)), mode: ring || (P.low && !out) ? 'dbl' : st === 'rock' && c != null && c < 57 ? 'power' : T.gmode, n: 3, range: lift(gR, 84), rootless: D.part.bass.on && entered.bass != null, lo: c != null && c < 57 ? 52 : 40, weave: !(T.gmode === 'power' && tier > 1), vel: dense ? 0.85 : 1 }, chordal, lineLead, out, theirThird, ...over };
  }
  // an answer in the player's gap, a solo, a trade: one voice at a time
  function talk(C) {
    const { S, t0, bar: b } = C, beat = S - t0, quiet = now - E.last;
    if (speech && (S >= speech.to || !lines.length)) { lastSaid = Math.max(lastSaid, Math.min(S, speech.to)); if (S >= speech.to) speech = null; }
    // they came back in: finish the beat, not the thought
    if (speech && lines.length && E.last > speech.born + 0.3 && quiet < 0.5 && !speech.cut) { speech.cut = true; for (let i = lines.length - 1; i >= 0; i--) if (lines[i].reply && lines[i].t > S + 0.55) lines.splice(i, 1); speech.to = S + 1; M[speech.who].busyTill = S + 1; }
    if (C.out && C.out !== 'you' && C.out !== 'drums' && beat === 0 && !lines.length && !D.drop) { const n = P.trade ? D.trade.bars - ((b - D.trade.from / bpb) % D.trade.bars) : Math.max(1, Math.min(2, Math.round((D.solo.to - S) / bpb))); start(C.out, S, S + n * bpb); }
    else converse(C, beat);
    while (lines.length && lines[0].t < S + 0.25 - 1e-6) { const n = lines.shift(), m = M[n.part]; if (n.part === 'bass') m.range = [38, 57]; else m.range = n.part === 'guitar' ? [62, 81] : [64, 82]; ctx.hit(n.part, n.p != null ? fitting(n, S) : play.linePitch(n, C, m.line ??= { range: m.range }), n.t, n.d, n.v * (P.front ? 0.72 + 0.4 * lvl : 0.55 + 0.45 * lvl), { lay: n.part, tri: n.p != null ? Math.abs(n.t % 1 - 1 / 3) < 0.02 : !!T.tri }); lastLick = S; }
  }
  // a written note meets the chord that is really there
  const fitting = (n, S) => { const ch = H.at(S, now).ch; if (!ch || ch.pcs.includes(n.p % 12) || (Math.abs(n.t - Math.round(n.t)) > 0.05 && n.d < 0.6)) return n.p; if (!ch.pcs.some((x) => (n.p - x + 12) % 12 === 1) && H.keyPcs.has(n.p % 12)) return n.p; for (let k = 1; k < 5; k++) for (const p of [n.p - k, n.p + k]) if (ch.pcs.includes(p % 12)) return p; return n.p; };
  // One of us answers, in the hole they leave, with what they just said: one voice, and not the one that spoke last.
  const WANT = { guitar: 3, keys: 2.4, bass: 0.9 }, TURNS_OF = { guitar: ['answer', 'climb', 'echo', 'head', 'tail', 'mirror'], keys: ['echo', 'answer', 'tail', 'mirror', 'climb'], bass: ['tail', 'head', 'answer'] };
  function converse(C, beat) {
    if (C.out || lines.length || speech || E.first == null || S0(C.S) || P.stop || P.drop || P.roll || hush || away || D.ending || bar < 2 || C.S < lastSaid + 1) return;
    const S = C.S, rest = now - E.last, open = L2.openness(S, 2, 16), r0 = centre(), low = r0 != null && r0 < 54; let len = 0;
    if (C.solo1 || C.lineLead) {
      const known = bar >= 5 && L2.openness(S, 1, 16) > 0.9 && open > 0.9 && rest > 0.6; if (rest > 6 || !(known || (rest > 0.95 && (open > 0.4 || rest > 1.5)))) return;
      len = 2; while (len < 7 && L2.openness(S + len, 1, 16) > 0.55) len += 1; if (bar < 5) len = Math.min(len, 4); if (len >= 6) len -= 1; if (rest > 0.95 && len < 3) len = rest > 1.5 || open > 0.7 ? 3 : 2.5;
    } else {   // they never stop: a word in a real hole, now and then
      if (S - lastSaid < 7 || rest < 1.3 || rest > 6 || open < 0.5 || (rest < 2.2 && [0, 1, 2, 3, 4, 5, 6, 7].some((i) => L2.expect(S + i / 4, 16) > 0.55))) return; len = 3;
    }
    const can = ['guitar', 'keys', 'bass'].filter((p) => D.part[p].on && entered[p] != null && !(D.part[p].busy < -0.2) && (p !== 'bass' || (len < 5 && bar > 3 && t0Left(S) >= 1.5))), pool = can.length > 1 ? can.filter((p) => p !== lastWho) : can; if (!pool.length) return;
    const w = pool.map((p) => (p === 'bass' && low ? 4 : WANT[p]) / (1 + 0.35 * (turns[p] || 0))); let x = R() * w.reduce((a, b) => a + b, 0), who = pool[0]; for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x <= 0) { who = pool[i]; break; } }
    for (let x = 0.5; x < len; x += 0.25) if (L2.expect(S + x, 16) > 0.55) { len = x - 0.1; break; }   // done before they are back
    if (who === 'bass') len = Math.min(len, t0Left(S)); if (len < 1.3) return;
    const ms = L2.motifs.filter((m) => m.moves); let m = ms[ms.length - 1] || L2.motifs[L2.motifs.length - 1] || null; const old = ms.slice(0, -2).filter((q) => S - q.at > 14 && q.notes.length > 2); let back = false; if (old.length && R() < 0.2) { m = old.sort((a, b) => a.used - b.used)[0]; back = true; }
    const n = (turns[who] = (turns[who] || 0) + 1), list = TURNS_OF[who], turn = m && !m.used && !back ? list[0] : list[(n + (m ? m.used : 0)) % list.length]; if (m) m.used++;
    // out of the way of where they have been singing
    let [lo, hi] = { guitar: [60, 80], keys: [62, 77], bass: [33, 52] }[who]; if (who === 'guitar' && r0 > 70) { lo = 55; hi = 72; } if (who === 'keys') { if (r0 > 70) { lo = 55; hi = 72; } else if (r0 != null && r0 > 57) lo = 66; } if (st === 'lofi' && who !== 'bass') hi = Math.min(hi, 74);
    const K = keyInfo(H.key), ns = compose({ motif: m, turn, from: S, len, chordAt: (t) => H.at(t, now).ch, K, style: st, lo, hi, R, v: 0.72, swing8: s8 > 0.57, busy: D.part[who].busy, fill: { jazz: 0.75, blues: 0.4, funk: 0.5, neosoul: 0.45 }[st] || 0.15 }).filter((x) => x.t < S + len && !(who === 'bass' && Math.abs(x.t % bpb) < 0.05));
    if (ns.length < 2) return; const end = Math.max(...ns.map((x) => x.t + 0.3)); for (const x of ns) lines.push({ ...x, part: who, reply: true }); lines.sort((a, b) => a.t - b.t);
    speech = { who, born: S, to: who === 'bass' ? end : Math.max(end, Math.min(S + len, Math.ceil(end))) }; lastWho = who; M[who].busyTill = speech.to; void beat; doing[who] = !m ? 'trying a small idea in the quiet' : back ? 'bringing back a phrase you played earlier' : m.moves ? `answering: ${TURN_WORDS[turn]}` : 'answering your rhythm';
  }
  const S0 = (S) => S % 0.5 !== 0, t0Left = (S) => (bar + 1) * bpb - S;
  function start(part, from, to) {
    if (part === 'drums') return; const gone = D.solo ? (from - D.solo.from) / (D.solo.to - D.solo.from) : 0.4;
    const ns = play.sentence(Math.floor(from), Math.ceil(to), { R, tri: !!T.tri, heat: clamp(lvl * 0.7 + gone * 0.5 - 0.15, 0, 1), bpb }).filter((n) => n.t >= from);
    for (const n of ns) lines.push({ ...n, part }); lines.sort((x, y) => x.t - y.t); M[part].busyTill = to; if (M[part].line && !D.solo) M[part].line.p = null; doing[part] = 'out front';
  }
  function hitAll(S, d) {
    const ch = H.at(S, now).ch || H.tonic(), r = 28 + ((ch.root - 28) % 12 + 12) % 12; if (D.part.drums.on) { ctx.hit('drums', 36, S, 0.2, 0.9, { lay: 'k' }); ctx.hit('drums', lvl > 0.3 ? 49 : 51, S, 2, 0.5 + 0.45 * lvl, { lay: 'k' }); }
    if (!D.ending && !H.led && H.at(S, now).conf < 0.5) return;   // a wrong chord on a stop-time hit is worse than the drums alone
    if (D.part.bass.on) ctx.hit('bass', r, S, d, 0.85, { lay: 'k' }); M.bass.root = ch.root; const C = context(S, Math.floor(S / bpb), S, {});
    if (D.part.keys.on) for (const p of voiced(ch, C, [50, 69])) ctx.hit('keys', p, S, d, 0.5 + 0.35 * lvl, { lay: 'k' }); if (D.part.guitar.on) { const g = 40 + ((ch.root - 40) % 12 + 12) % 12; for (const p of [g, g + 7, g + 12]) ctx.hit('guitar', p, S, d, 0.5 + 0.35 * lvl, { lay: 'k' }); }
  }
  const voiced = (ch, C, range) => play.spreadOf(ch.quality === '5' ? [ch.root, (ch.root + 7) % 12] : D.ending ? ch.pcs.slice(0, 4) : play.colours(ch, C, 4), range, M.keys.v);
  function finish(S) {
    if (!D.ending.hit) { D.ending.hit = true; const save = H.at; H.at = () => ({ ch: H.tonic(), conf: 1 }); hitAll(S, 2 * bpb - 0.5); H.at = save; section = 'outro'; for (const p of PARTS) doing[p] = 'letting the last one ring'; }
    if (S >= D.ending.at + bpb) { done = true; for (const p of PARTS) doing[p] = 'finished'; }
  }
  // the player's clock: go where they are going, a little at a time, and sit where they sit
  function follow(S) {
    if (S % 1 !== 0) return; const c = ears.clock(now); if (!c) return; const sec = c.offset * 60 / bpm, steady = c.sd < 0.075 && c.sd * 60 / bpm < 0.04;
    lay += (clamp(steady ? sec : 0, 0, 0.032) - lay) * 0.2; if (S < D.hold || !steady) return;
    // two things kept apart: the tempo they are at (believed only when it has been different for a few beats), and a
    // passing nudge that closes the distance when they have got ahead of us or fallen too far behind to be a pocket
    const off = c.bpm / base - 1; far = Math.abs(off) > 0.007 && Math.abs(off) < 0.2 && Math.sign(off) === Math.sign(far || off) ? far + Math.sign(off) : 0;
    if (Math.abs(far) >= 2) base *= 1 + clamp(off * 0.45, -0.02, 0.02); else if (Math.abs(far) === 0) base *= 1 + clamp(off * 0.03, -0.001, 0.001);
    const k = bpm / 60, err = c.offset - clamp(c.offset, -0.012 * k, 0.035 * k), to = clamp(base * (1 - clamp(err, -0.1, 0.1) / 4), bpm * 0.98, bpm * 1.02);
    if (Math.abs(to - bpm) > (Math.abs(to / base - 1) < 1e-6 ? 0.02 : 0.05) && (Math.abs(to / bpm - 1) > 0.002 || err)) { bpm = drift = Math.round(to * 100) / 100; H.setTempo(bpm); }
  }
  // what a musician would say they are doing
  function say(C) {
    if (C.S % 1 !== 0) return; const lead = H.led, g = G || {}, hat = g.b ? 'on the bell' : g.r ? 'on the ride' : g.o && tier > 2 ? 'opening the hats' : g.y ? 'on a shaker' : 'on the hats', ch = C.H.at(C.S, now).ch;
    doing.drums = !D.part.drums.on ? 'sitting out' : C.out === 'drums' ? 'out front' : P.stop ? 'waiting for you to come back in' : P.roll ? 'building into the downbeat' : P.drop ? 'just the hat' : P.fill && C.S >= P.fill.at - 1 ? 'turning the corner' : bar === 0 ? 'keeping time quietly' : D.feel === 'half' ? 'half-time, backbeat on three' : D.feel === 'double' ? 'double time' : P.lock?.size ? `kick on your accents, ${hat}` : st === 'reggae' && tier < 2 ? 'one drop' : tier === 0 ? `holding back, ${hat}` : tier === 3 ? `digging in, ${hat}` : `in the pocket, ${hat}`;
    doing.bass = !D.part.bass.on ? 'sitting out' : C.out === 'bass' ? 'out front' : C.out === 'drums' && !P.stop ? 'marking the one for the drums' : D.part.bass.busy < -0.2 && !P.stop && !P.drop && !P.roll && entered.bass != null ? 'keeping it to the root' : entered.bass == null ? 'finding your root' : P.stop || P.drop ? 'laying out' : P.roll ? 'pumping the root' : M.bass.owe ? 'waiting to hear the change' : lineRow === 'W' ? 'walking' : C.H.next(C.S, now, bpb) ? 'moving into the next chord' : lead ? 'holding down the changes' : `on ${ch ? ch.name : 'the root'} with the kick`;
    for (const p of ['keys', 'guitar']) { if (M[p].busyTill > C.S) continue; const X = C[p]; doing[p] = !D.part[p].on ? 'sitting out' : entered[p] == null ? 'listening' : P.stop || (P.drop && p === 'guitar') ? 'laying out' : p === 'guitar' && X.dub ? 'doubling the bass line' : !X.on ? (C.lineLead || C.out ? 'leaving you room' : 'laying out') : P.drop ? 'one soft chord' : p === 'keys' && C.out === 'drums' ? 'marking the one for the drums' : p === 'keys' ? (/-----/.test(X.row) || X.busy < -0.2 ? 'holding the chord' : 'stabs in your gaps') : { chop: 'scratching up high', dbl: 'two-note fills', power: 'power chords', boogie: 'shuffle on the low strings', arp: 'picking through the chord', line: 'a few single notes', green: 'four to the bar', skank: 'the skank' }[X.mode]; }
  }

  const L2S = (ev) => { if (ev.type === 'on') L2.on(ev); else if (ev.type === 'off') L2.off(ev); else if (ev.type === 'chroma') L2.chroma(ev); };
  return {
    hear(ev) {
      if (!ev || !Number.isFinite(ev.beat)) return; if (ev.type === 'chord') { ears.hear({ type: 'on', id: 'c' + ev.beat, p: null, v: 0.6, beat: ev.beat }); H.said(ev.name, ev.beat); return; }
      ears.hear(ev); L2S(ev); if (ev.type === 'off') { H.off(ev.id); lastOff = Math.max(lastOff, ev.beat); } if (ev.type === 'on' && ev.p != null) { H.note(ev.id, ev.p, ev.v ?? 0.6, ev.beat, E.held); if (!H.given && E.notes.length > 7 && E.notes.length % 12 === 8) H.guessKey(E.notes); } else if (ev.type === 'chroma') { const n = H.changes.length; H.chroma(ev); if (H.changes.length !== n) H.guessKeyFromChords(); }
    },
    tell(d) { if (!d || typeof d !== 'object') return; const at = d.at === 'now' ? pos : typeof d.at === 'number' ? Math.max(pos, Math.ceil(d.at * 4) / 4) : Math.ceil(pos / bpb - 1e-6) * bpb; askedAt = at; if (away) { away = null; G = null; } directions.push({ ...d, beat: at }); queue.push({ d, at }); queue.sort((a, b) => a.at - b.at); },
    plan(at, from, to) {
      now = at; notes = []; pos = from; drift = null; if (done) return { notes };
      if (D.swing != null) { s8 = T.s8 || D.swing > 0 ? 0.5 + 0.18 * D.swing : 0.5; s16 = T.s8 ? 0.5 : 0.5; } else if (E.swing != null && E.barsHeard > 2) { const base = T.s8 || 0.5; if (T.s8) s8 += (clamp(E.swing, 0.5, 0.68) - s8) * 0.02; else if (E.swing > 0.6) s8 += (E.swing - s8) * 0.02; }
      ears.setGrid(s8);
      // to sit ahead of the beat a sixteenth has to be thought of before it comes: then the hands work one step early
      floor = from; step16 = Math.max(step16, Math.round(from * 4)); const g1 = Math.round(to * 4) + (D.pocket < 0 ? 1 : 0); for (; step16 < g1; step16++) { pos = Math.max(from, step16 / 4); step(step16 / 4); }
      pos = to; for (const n of notes) { if (n.t >= from + 1.2) n.t = from + 1.2; if (n.t < from) n.t = from; }
      if (drift != null) { ears.setTempo(from, bpm); return { notes, tempo: bpm }; } return { notes };
    },
    state() {
      const b = Math.max(0, bar), c = H.at(Math.max(0, pos - 0.25), now).ch || H.chord, nx = H.next(pos, now, 2 * bpb);
      return { bar: b, beat: Math.max(0, pos - b * bpb), key: H.key, chord: c ? c.name : null, next: nx ? nx.ch.name : null, section, energy: lvl, style: st, feel: D.feel, ending: !!D.ending, done, players: Object.fromEntries(PARTS.map((p) => [p, { on: D.part[p].on && (p === 'drums' || entered[p] != null) && !done, doing: doing[p] }])) };
    },
    log() { if (barsLog.length) { const l = barsLog[barsLog.length - 1]; l.chords = H.chordsIn(l.bar * bpb, (l.bar + 1) * bpb); } return { bars: barsLog.map((b) => ({ ...b })), directions: directions.slice() }; },
  };
}
