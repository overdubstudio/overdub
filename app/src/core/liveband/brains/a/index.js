// The live band, brain A [core]: the rhythm section first. It keeps CONTRACT.md. Four modules listen and play
// (ears.js, harmony.js, players.js, styles.js); this one is the bandleader: it takes directions, decides each bar what
// everybody is doing and how hard, follows the player's clock, and hands each sixteenth to the players in turn.
import { rng } from '../../../transforms.js';
import { STYLES } from './styles.js';
import { createEars } from './ears.js';
import { createHarmony } from './harmony.js';
import * as play from './players.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), num = (x, d) => (Number.isFinite(+x) && x !== null && x !== '' ? +x : d);
const PARTS = ['drums', 'bass', 'keys', 'guitar'];
const LIFT = { chorus: 0.28, verse: -0.08, bridge: 0.02, intro: -0.16, outro: -0.1 };

export function createBrain({ seed = 1, meter = [4, 4], tempo = 100, style = 'pop', key = null } = {}) {
  const bpb = Math.max(1, meter[0] * 4 / meter[1]), R = rng(`band-a:${seed}`), Rt = rng(`band-a-hands:${seed}`);
  let st = STYLES[style] ? style : 'pop', T = STYLES[st], bpm = num(tempo, 100), s8 = 0.5, s16 = 0.5;
  const swingFor = () => { s8 = T.s8 ? clamp(T.s8 - Math.max(0, bpm - (st === 'jazz' ? 130 : 110)) * 0.0011, 0.54, 0.68) : 0.5; s16 = T.s16 || (T.s8 ? 0.5 : 0.5); }; swingFor();
  const ears = createEars({ bpb, tempo: bpm, s8 }), H = createHarmony({ key, style: st, bpb, tempo: bpm }), E = ears.S;
  const D = { feel: 'normal', dyn: null, section: null, saidLvl: null, build: null, drop: null, brk: null, solo: null, trade: null, swing: null, pocket: 0, ending: null, hold: -99, lift: null,
    part: Object.fromEntries(PARTS.map((p) => [p, { on: true, busy: 0, level: 0 }])) };
  const M = { drums: {}, bass: {}, keys: {}, guitar: {} }, queue = [], lines = [], barsLog = [], directions = [];
  const doing = { drums: 'listening', bass: 'listening', keys: 'listening', guitar: 'listening' }, sounding = { drums: 0, bass: 0, keys: 0, guitar: 0 };
  let floor = 0, step16 = 0, base = bpm, far = 0, bar = -1, P = { base: 0 }, tier = 0, lvl = 0.35, lastTier = 0, now = 0, pos = 0, section = 'intro', entered = { drums: 0, bass: null, keys: null, guitar: null }, G = null, lineRow = null, pick = {}, lay = 0, done = false, turnOf = 0, lastLick = -99, stopped = false, returned = -99, notes = [], drift = null, crashAt = null, picks = -1;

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
    ears.bar(b); bar = b; const t0 = b * bpb, was = P;
    if (barsLog.length) { const l = barsLog[barsLog.length - 1]; l.chords = H.chordsIn(l.bar * bpb, (l.bar + 1) * bpb); }
    lvl += (level(S) - lvl) * 0.8; const t = tierOf(lvl, tier), pb = b - was.base, fresh = !G || pb % 8 === 0 || t !== tier; lastTier = tier; tier = t;
    P = { base: was.base, base0: was.base }; if (crashAt != null && crashAt >= t0 - 1e-6 && crashAt < t0 + bpb) { P.crash = crashAt; } crashAt = null;
    // come in one at a time: the drummer first, the bass when the root is known, then a chord, then the guitar
    const heard = E.first != null, loud = (E.energy ?? 0) > 0.7, need = heard ? { bass: 1, keys: loud ? 1 : 2, guitar: loud ? 1 : 4 } : { bass: 1, keys: 2, guitar: 6 };
    for (const p of ['bass', 'keys', 'guitar']) if (entered[p] == null && b >= need[p]) entered[p] = b;
    if (section === 'intro' && b >= 4 && !D.section) section = 'verse';
    if (D.section && Math.abs((E.energy ?? 0.4) - (D.section.e ??= E.energy ?? 0.4)) > 0.3 && b * bpb - D.section.at > 4 * bpb) { D.section = null; }
    if (!D.section && b >= 4) { const u = t >= 2 && lastTier < t ? 'chorus' : t <= 1 && lastTier > t ? 'verse' : section; if (u !== section) { section = u; if ((b - P.base) % 4 === 0) P.base = b; } if (H.settledOnce && H.wrongAt() >= t0 - bpb && section !== 'chorus' && !H.led) { section = section === 'bridge' ? 'verse' : 'bridge'; P.base = b; G = null; H.settledOnce = false; } if (H.settled()) H.settledOnce = true; }
    if (D.solo && t0 >= D.solo.to) { D.solo = null; G = null; } if (D.solo && t0 >= D.solo.from) P.solo = D.solo.part;
    if (D.trade && t0 >= D.trade.from) P.trade = Math.floor((b - D.trade.from / bpb) / D.trade.bars) % 2 === 0 ? 'band' : 'you';
    P.front = P.trade ? (P.trade === 'band' ? 'guitar' : null) : P.solo && P.solo !== 'you' ? P.solo : null; P.room = P.trade === 'you' ? 0.72 : P.solo === 'you' ? 0.84 : 1; if (P.front !== was.front || P.trade !== was.trade || P.solo !== was.solo) G = null;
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
    if (was.tierUp) { P.crash ??= t0; }
    // how the bar turns the corner
    const q = b - P.base, form = st === 'blues' ? 12 : 8, soon = lines.length === 0 && D.next && D.next.some((x) => Math.abs(x - (t0 + bpb)) < 0.3), quietly = tier === 0 && !soon;
    if (!P.roll && !P.drop && !brk && D.part.drums.on) {
      let n = q % form === form - 1 ? [1, 1, 2, 4][tier] : q % 4 === 3 ? [0, 1, 1, 2][tier] : 0; if (soon) n = Math.max(n, tier > 1 ? 2 : 1); if (end && t0 + bpb === end.at) n = Math.max(2, tier > 2 ? 4 : 2); if (P.trade && (b + 1 - D.trade.from / bpb) % D.trade.bars === 0) n = Math.max(n, 1); if (b === 0 || (b < 3 && !soon)) n = 0; if (n === 4 && bpb < 4) n = 2;
      if (n === 1 && !soon && !end && R() < 0.3) { n = 0; P.turn = R() < 0.5 ? 'open' : 'kick'; }
      if (n && (!quietly || R() < 0.6 || end)) { const L = T.fills[n], i = ((pick['f' + n] ?? -1) + 1 + (L.length > 2 && R() < 0.3 ? 1 : 0)) % L.length, f = L[i]; pick['f' + n] = i; P.fill = { at: t0 + bpb - n, len: n, rows: f, v: 0.75 + 0.1 * tier }; }
      else if (q % 2 === 1 && tier > 0 && R() < 0.4) P.turn = R() < 0.5 ? 'open' : 'kick';
      if (q % form === 0 && q > 0 && was.fill && tier >= 2) P.crash ??= t0; if (was.fill && was.fill.len >= 2 && tier >= 2) P.crash ??= t0;
    }
    // the player's repeated accents, where the pattern has nothing: at most two, never on top of the backbeat
    if (!T.tri && bpb === 4 && E.barsHeard >= 2 && tier > 0 && D.feel === 'normal') { const k = G.k.split('|'), kr = k[(b - P.base) % k.length] || k[0], c = []; for (let i = 1; i < 16; i++) if (i % 8 !== 4 && kr[i] === '.' && E.shape[i] > 0.7 && E.lean[i] > 0.6 && i % 4 !== 1) c.push([E.lean[i] * E.shape[i] + (i % 4 ? 0.1 : 0), i]); P.lock = new Set(c.sort((x, y) => y[0] - x[0]).slice(0, 2).map((x) => x[1])); }
    barsLog.push({ bar: b, chords: H.chordsIn(t0, t0 + bpb), energy: Math.round(lvl * 100) / 100, section, feel: D.feel, playerLed: !H.led && E.first != null });
  }

  /* ---- playing a note: swing, the pocket, the hand */
  const ctx = { bpb, R, H, ears: E, hit(part, p, at, d, v, { lay: k, tri, late = 0 } = {}) {
    if (!(d > 0)) return; const o = D.part[part], b = Math.floor(at + 1e-6), f = at - b; let g = f;
    if (T.s8 || s8 > 0.52 || tri) g = f < s8Base(tri) ? f / s8Base(tri) * s8 : s8 + (f - s8Base(tri)) / (1 - s8Base(tri)) * (1 - s8); else { const h = f < 0.5 ? 0 : 0.5, x = f - h; g = h + (x < 0.25 ? x / 0.25 * s16 / 2 : s16 / 2 + (x - 0.25) / 0.25 * (0.5 - s16 / 2)); }
    const ms = (T.lay[k] ?? 0) + lay * 1000 + D.pocket + (Rt() + Rt() - 1) * 4; let t = b + g + ms / 1000 * bpm / 60 + late; if (D.pocket >= 0) t = Math.max(t, b + g); if (t < floor) t = floor;
    const vel = clamp(v * (P.room ?? 1) * (!P.front ? 1 : P.front === part ? 1.12 : 0.78) * (1 + o.level * 0.5) * (0.95 + 0.1 * Rt()), 0.03, 1); sounding[part] = at; notes.push({ part, p, t, d: Math.max(0.03, d), v: vel });
  } };
  const s8Base = (tri) => (tri ? 2 / 3 : 0.5);

  function step(S) {
    const b = Math.floor(S / bpb + 1e-6), t0 = b * bpb, beat = S - t0;
    for (let i = 0; i < queue.length;) if (queue[i].at <= S + 1e-6) apply(queue.splice(i, 1)[0].d, S); else i++;
    D.next = queue.map((q) => q.at);
    if (S % 1 === 0) H.beat(S); H.update(Math.max(0, now), held());
    if (b !== bar) newBar(b, S);
    const L = level(S); if (Math.abs(L - lvl) > 0.02) lvl += (L - lvl) * (Math.abs(L - lvl) > 0.12 ? 0.6 : 0.2);
    // a jump in how hard they play is answered now, not at the next bar line
    const t = tierOf(lvl, tier); if (S % 1 === 0 && beat > 0 && beat < bpb - 1 && t >= tier + 1 && lvl > [0, TH[0], TH[1], TH[2]][t] + 0.06 && !P.roll && !D.drop && b > 1) { tier = t; G = choose(T.tiers[tier], 'g' + tier, overlap); lineRow = G.bass[Math.floor(R() * G.bass.length)]; pick.keys = choose(T.keys[tier].map((x) => ({ x })), 'kc')?.x; pick.guitar = choose(T.guitar[tier].map((x) => ({ x })), 'gc')?.x; if (t > 1) P.crash = S; H.newPart(t0, true); if (section === 'verse' && t > 1 && !D.section) section = 'chorus'; }
    if (E.energy != null && loudNow() && b >= 1) for (const p of ['bass', 'keys', 'guitar']) entered[p] ??= b;
    // something is coming on the next bar line (they said so): lead into it
    if (beat === Math.max(0, bpb - 1) && !P.fill && !P.roll && !P.stop && !P.brk && D.part.drums.on && b > 0 && queue.some((q) => q.at === t0 + bpb && ['section', 'full', 'feel', 'style', 'ending', 'part'].includes(q.d.do) && !(q.d.do === 'part' && q.d.on !== true))) { const L = T.fills[1]; P.fill = { at: S, len: 1, rows: L[Math.floor(R() * L.length)], v: 0.8 }; P.drop = false; }
    if (D.ending && S >= D.ending.at) return finish(S);
    follow(S);
    // they stopped dead where they always play: stop with them
    const quiet = now - E.last, chordal = now - H.lastStab() < 3 * bpb;
    if (!stopped && E.barsHeard > 3 && chordal && E.shape[0] > 0.6 && now > t0 + 0.3 && beat < 2.1 && E.last < t0 - 0.2 && E.held.size === 0 && steadyHand() && S - returned > 2 * bpb && !P.solo) { stopped = { bar: b }; }
    if (stopped) { if (quiet < 0.6 || b > stopped.bar + 1 || (b > stopped.bar && beat >= 1.5)) { if (quiet < 0.6) returned = S; else tier = Math.min(tier, 1); if (b === stopped.bar) P.crash = Math.ceil(S); stopped = false; P.stop = false; G ??= T.tiers[tier][0]; if (quiet >= 0.6) G = choose(T.tiers[tier], 'g' + tier); returned = S; } else { P.stop = b === stopped.bar; P.pick = true; if (b > stopped.bar && beat === 0) P.crash = t0; } }
    if (P.brk && !(beat === 0 && t0 === P.brk.from)) { for (const p of PARTS) doing[p] = 'out until the break ends'; if (S >= P.brk.to - 1) play.drums(context(S, b, t0, { P: { ...P, stop: true, pick: S >= P.brk.to - 1 && lvl > 0.2, base: P.base } })); return; }
    if (P.brk) { hitAll(S, 0.5); return; }
    const C = context(S, b, t0, {}); say(C);
    if (D.part.drums.on) play.drums(C); talk(C); if (D.part.bass.on && entered.bass != null && !(M.bass.busyTill > S + 0.01)) play.bass(C, M.bass);
    play.keys(C, M.keys); play.guitar(C, M.guitar);
  }
  const steadyHand = () => { const o = E.onsets.slice(-24); return o.length > 11 && o.every((x, i) => !i || x.beat - o[i - 1].beat < 1.3); };   // (someone who never leaves a beat empty)
  const loudNow = () => (E.energy ?? 0) > 0.8;
  const held = () => { const o = [...E.held.values()]; for (let i = E.notes.length - 1, k = 0; i >= 0 && k < 12; i--, k++) if (E.notes[i].end != null && now - E.notes[i].end < 0.05) o.push(E.notes[i]); return o; };
  // how likely a change is on this bar line, from how long they have been staying on chords
  const restless = () => { const c = H.changes; if (!c.length) return 0; const last = c[c.length - 1].beat, k = Math.round((bar * bpb - last) / bpb), ds = c.slice(1).map((x, i) => Math.max(1, Math.round((x.beat - c[i].beat) / bpb))).slice(-8), n = ds.filter((d) => d >= k).length, m = ds.filter((d) => d === k).length; return (m + 0.35) / (n + 1); };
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
    const compers = st === 'jazz' && !D.solo, dub = st === 'reggae' && P.mask && E.shape[4] > 0.6 && E.shape[12] > 0.6 && full('guitar') && !out && D.part.bass.on;
    const spare = !P.mask || st === 'jazz' || T.gmode === 'power' || !gRow ? 9 : [...gRow.split('|')[0]].filter((x, i, a) => x !== '.' && x !== '-' && !(E.shape[Math.round(i * 16 / a.length) % 16] > 0.6)).length + (T.tri ? 1 : 0);
    // the same for the guitar once the tune is up: two notes ringing over the top, where it would have cut
    const ring = (spare <= 2 || (dense && gt < 2 && T.gmode !== 'skank' && T.gmode !== 'green')) && (tier > 1 || (tier > 0 && (chordal || D.part.guitar.asked))) && !dub && !lineLead && !out && st !== 'jazz'; if (ring) gRow = T.tri ? (tier < 2 ? '......x-----|............' : 'x-----x-----|x--------x--') : tier < 2 ? '........x-------|................' : tier > 2 ? 'x-------x-------|x-------x---x---' : '........x-------|........x---x---';
    const gOn = full('guitar') && !!gRow && (spare > 2 || ring) && !dub && !(compers && tier < 2 && !chordal) && !((lineLead || out) && gt < 3) && !(dense && !ring && gt < 2 && T.gmode !== 'skank' && T.gmode !== 'green');
    return { ...ctx, M, T, S, bar: b, t0, now, G: G || T.tiers[0][0], line: lineRow || G?.bass[0], P, tier, lvl, style: st, tri: !!T.tri, jazz: st === 'jazz', strum: st === 'neosoul' || st === 'lofi' ? 0.015 : 0.003, feelK: D.feel === 'double' ? 2 : 1, busyDrums: D.part.drums.busy, busyBass: out === 'drums' ? -1 : D.part.bass.busy, busy: den, active, known: H.lastStab() >= t0 - 0.6, restless: restless(),
      keys: { on: full('keys') && out !== 'keys' && !(compers && chordal && active && tier < 3 && !D.part.keys.asked), busy: D.part.keys.busy, row: out === 'drums' ? 'x...............' : keyRow || T.keys[1][0], mode: 'keys', n: tier > 1 && !dense ? 4 : 3, range: mids ? [48, 64] : keyR, open: mids, weave: !lineLead, vel: thin ? 0.85 : 1 },
      guitar: { on: gOn && out !== 'guitar', busy: D.part.guitar.busy, dub, row: gRow || '', mode: ring ? 'dbl' : st === 'rock' && c != null && c < 57 ? 'power' : T.gmode, n: 3, range: gR, lo: c != null && c < 57 ? 52 : 40, weave: !(T.gmode === 'power' && tier > 1), vel: dense ? 0.85 : 1 }, chordal, lineLead, out, ...over };
  }
  // an answer in the player's gap, a solo, a trade: one voice at a time
  function talk(C) {
    const { S, t0, bar: b } = C, beat = S - t0, quiet = now - E.last;
    if (lines.length && lines[0].reply && quiet < 0.5) { lines.length = Math.min(lines.length, 0); }   // they came back in: stop talking
    if (C.out && C.out !== 'you' && C.out !== 'drums' && beat === 0 && !lines.length && !D.drop) { const n = P.trade ? D.trade.bars - ((b - D.trade.from / bpb) % D.trade.bars) : Math.max(1, Math.min(2, Math.round((D.solo.to - S) / bpb))); start(C.out, S, S + n * bpb, false, null); }
    else if (!C.out && !lines.length && E.first != null && !C.chordal && !P.stop && !D.drop && !P.roll && quiet >= 0.95 && quiet < 6 && S - lastLick > 3 && b > 1 && S % 1 === 0) {
      const ph = E.onsets.filter((o) => o.beat >= (E.phraseStart ?? 0)), room = ears.restingAt(b) || quiet > 1.6, more = ears.restingAt(b + 1), to = t0 + bpb * (more ? 2 : 1) - 0.4;
      if (ph.length >= 3 && room && to - S >= 1.4) { const tail = ph.slice(-5), m = tail.map((o) => Math.round((o.at - Math.floor(tail[0].at)) * 12) / 12); const who = ['guitar', 'keys'].filter((p) => D.part[p].on && entered[p] != null); if (who.length) start(who[turnOf++ % who.length], S, to, true, m); }
    }
    while (lines.length && lines[0].t < S + 0.25 - 1e-6) { const n = lines.shift(), m = M[n.part]; if (n.part === 'bass') m.range = [38, 57]; else m.range = n.part === 'guitar' ? [62, 81] : [64, 82]; ctx.hit(n.part, play.linePitch(n, C, m.line ??= { range: m.range }), n.t, n.d, n.v * (P.front ? 0.72 + 0.4 * lvl : 0.55 + 0.45 * lvl), { lay: n.part, tri: !!T.tri }); lastLick = S; }
  }
  function start(part, from, to, reply, motif) {
    if (part === 'drums') return; const gone = D.solo ? (from - D.solo.from) / (D.solo.to - D.solo.from) : 0.4;
    const ns = reply ? play.phrase(from, to, { R, tri: !!T.tri, motif, dense: lvl, style: st }) : play.sentence(Math.floor(from), Math.ceil(to), { R, tri: !!T.tri, heat: clamp(lvl * 0.7 + gone * 0.5 - 0.15, 0, 1), bpb }).filter((n) => n.t >= from);
    for (const n of ns) lines.push({ ...n, part, reply }); lines.sort((x, y) => x.t - y.t); M[part].busyTill = to; if (M[part].line && !D.solo) M[part].line.p = null; doing[part] = reply ? 'answering your phrase' : 'out front';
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

  return {
    hear(ev) {
      if (!ev || !Number.isFinite(ev.beat)) return; if (ev.type === 'chord') { ears.hear({ type: 'on', id: 'c' + ev.beat, p: null, v: 0.6, beat: ev.beat }); H.said(ev.name, ev.beat); return; }
      ears.hear(ev); if (ev.type === 'on' && ev.p != null) { H.note(ev.p, ev.v ?? 0.6, ev.beat, E.held); if (!H.given && E.notes.length > 7 && E.notes.length % 12 === 8) H.guessKey(E.notes); } else if (ev.type === 'chroma') { const n = H.changes.length; H.chroma(ev); if (H.changes.length !== n) H.guessKeyFromChords(); }
    },
    tell(d) { if (!d || typeof d !== 'object') return; const at = d.at === 'now' ? pos : typeof d.at === 'number' ? Math.max(pos, Math.ceil(d.at * 4) / 4) : Math.ceil(pos / bpb - 1e-6) * bpb; directions.push({ ...d, beat: at }); queue.push({ d, at }); queue.sort((a, b) => a.at - b.at); },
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
