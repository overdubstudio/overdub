// Band B: a band that knows where the song is going. CONTRACT.md is the seam; the work is split:
//   harmony.js  which chord it is and which comes next, as probabilities; form.js  sections and when they turn
//   player.js   how the person plays, and the clock that follows them; styles.js  the grooves, as text
//   drums.js bass.js comp.js (keys, guitar) lead.js (answers, solos)   the players; voicing.js  their hands
// This file is the bandleader: every sixteenth it decides how loud, how full, who is in, whether a turn is coming, and
// what the directions said; the players do the rest. Bar lines are where plans are made, sixteenths where they change.
import { rng } from '../../../transforms.js';
import { parseKey, parseProgression } from '../../../jam.js';
import { Harmony } from './harmony.js';
import { Clock, Player } from './player.js';
import { Form } from './form.js';
import { Drummer } from './drums.js';
import { Bassist } from './bass.js';
import { Comper } from './comp.js';
import { Lead } from './lead.js';
import { NC, chordId, clamp, makeKey, mod } from './theory.js';
import { STYLES, styleOf } from './styles.js';

const PARTS = ['drums', 'bass', 'keys', 'guitar'];
const LIFT = { verse: 0.4, chorus: 0.82, bridge: 0.55, intro: 0.22, outro: 0.36 };

export function createBrain({ seed = 1, meter = [4, 4], tempo = 100, style = 'pop', key = null, lead = 0.35 } = {}) {
  const bpb = meter[0] * 4 / meter[1], steps = Math.round(bpb * 4), R = rng(`b:${seed}`), Rh = rng(`b:hands:${seed}`);
  if (!STYLES[style]) style = 'pop';
  const H = new Harmony({ key: key && parseKey(key), style, bpb }), P = new Player(bpb), clock = new Clock(tempo), form = new Form(H);
  const drums = new Drummer(rng(`b:d:${seed}`)), bass = new Bassist(rng(`b:b:${seed}`)), keys = new Comper(rng(`b:k:${seed}`), 'keys'), gtr = new Comper(rng(`b:g:${seed}`), 'guitar'), line = new Lead(rng(`b:l:${seed}`));
  const queue = [], bars = [], directions = [], drift = { drums: 0, bass: 0, keys: 0, guitar: 0 };
  const M = { feel: 'normal', dyn: null, by: 0, section: null, build: null, drop: null, brk: null, on: {}, busy: { drums: 0, bass: 0, keys: 0, guitar: 0 }, lvl: {}, solo: null, trade: null, swing: null, pocket: 0, end: null, wake: null };
  const E = { e: 0.32, level: 0, thin: 'time', gen: 0, bar: -1, crash: false, fill: null, done: false, tempo: null, back: 0, chordBars: 0, lastRoot: -1, stop: null, view: null, N: null, half: null };
  let out = [], c = null, lowest = 0;

  /* ------------------------------------------------------------------ hearing and being told */
  function hear(ev) {
    if (ev.type === 'on') { P.noteOn(ev); clock.hear(ev.beat, ev.v); if (ev.p != null) H.note(ev.id, ev.p, ev.v, ev.beat); if (line.on && !M.solo && !M.trade && ev.beat > line.q[0].t - 0.4) line.stop(); } else if (ev.type === 'off') { P.off(ev); H.off(ev.id); } else if (ev.type === 'chroma') { P.slice(ev); H.chroma(ev); } else if (ev.type === 'chord') { P.said(ev.beat); H.said(ev.name, ev.beat); }
  }
  function tell(d) {
    if (!d || !d.do) return; directions.push(d);
    const t = E.gen, at = d.at === 'now' ? t : typeof d.at === 'number' ? Math.max(t, d.at) : Math.ceil(t / bpb - 1e-6) * bpb; queue.push({ d, at }); queue.sort((a, b) => a.at - b.at);
    // a change of scene is worth setting up, if there is still room in the bar
  }
  function apply(d, t) {
    const b = Math.round(t / bpb);
    switch (d.do) {
      case 'feel': M.feel = ['half', 'double'].includes(d.feel) ? d.feel : 'normal'; E.crash = E.e > 0.4; break;
      case 'dynamics': if (d.to != null) { M.dyn = { to: clamp(+d.to), from: P.energy ?? E.e }; M.by = 0; } else M.by = clamp(M.by + (+d.by || 0), -1, 1); M.section = d.to != null ? null : M.section; break;
      case 'section': M.section = { name: d.name, e: LIFT[d.name] ?? 0.5, at: b }; M.dyn = null; M.drop = null; E.crash = d.name === 'chorus'; wake('chorus' === d.name); break;
      case 'build': { const n = Math.max(1, +d.bars || 4); M.build = { from: t, to: t + n * bpb, e: E.e }; M.drop = null; break; }
      case 'drop': M.drop = { at: t, e: P.energy ?? 0.4 }; break;
      case 'full': M.drop = null; M.brk = null; M.trade = null; M.solo = null; M.on = {}; M.wake = { at: t, e: Math.max(0.62, E.e) }; E.crash = true; line.stop(); if (M.dyn && M.dyn.to < 0.5) M.dyn = null; break;
      case 'break': M.brk = { from: t, to: t + Math.max(1, +d.bars || 1) * bpb }; break;
      case 'part': if (PARTS.includes(d.part)) { if (d.on != null) M.on[d.part] = !!d.on; if (d.busy != null) M.busy[d.part] = clamp(+d.busy, -1, 1); if (d.level != null) M.lvl[d.part] = clamp(+d.level, -1, 1); } break;
      case 'solo': M.solo = { part: d.part, bars: Math.max(1, +d.bars || 8), at: b, to: t + Math.max(1, +d.bars || 8) * bpb }; M.trade = null; if (PARTS.includes(d.part)) M.on[d.part] = true; line.stop(); break;
      case 'trade': M.trade = { bars: Math.max(1, +d.bars || 4), at: b }; M.solo = null; line.stop(); break;
      case 'swing': M.swing = clamp(+d.amount || 0); break;
      case 'pocket': M.pocket = clamp(+d.ms || 0, -30, 30); break;
      case 'style': if (STYLES[d.style]) { style = d.style; H.setStyle(style); keys.key = gtr.key = null; E.crash = E.e > 0.4; } break;
      case 'key': { const k = parseKey(d.key, H.key.given); if (k) { H.setKey(makeKey(k)); H.sure = true; H.setChart(null); } break; }
      case 'tempo': { const bpm = clamp(d.bpm != null ? +d.bpm : clock.bpm + (Math.abs(+d.by) < 1 ? clock.bpm * d.by : +d.by || 0), 40, 260); if (Number.isFinite(bpm)) { clock.set(bpm); E.tempo = bpm; } break; }
      case 'chords': { const p = parseProgression(d.text, H.key.given); if (p.bars) H.setChart(p.bars, t); break; }
      case 'follow': H.setChart(null); break;
      case 'ending': { let n = +d.bars || 0; if (!n) { n = 2; for (const k of [2, 3, 4]) if (H.ahead(t + k * bpb).root === H.key.root) { n = k; break; } } M.end = { from: t, at: t + n * bpb }; M.drop = M.brk = M.trade = M.solo = null; line.stop(); break; }
      default:
    }
  }
  const wake = (hard) => { E.back = hard ? 1 : 0; };

  /* ------------------------------------------------------------------ the leader */
  function energy(t) {
    const pe = P.energy, sil = P.silence(now0), alone = pe == null; let x = alone ? 0.3 : pe;
    if (M.dyn) x = clamp(M.dyn.to + (x - M.dyn.from) * 0.4);
    if (M.section) x = clamp(M.section.e * 0.7 + x * 0.3);
    if (!alone && !P.pads && sil > 6 && !P.line) x = Math.min(x, 0.42);
    // the jam grows a little as it goes round, and more on the third and fourth time through
    if (!alone && !M.section && !M.dyn && x > 0.25) x += Math.min(0.1, form.phase(E.bar) / 32 * 0.12 + (form.cur?.visits > 1 ? 0.04 : 0));
    x = clamp(x + M.by * 0.5);
    if (M.wake) { if (t - M.wake.at < 8 * bpb) x = Math.max(x, M.wake.e); else M.wake = null; }
    if (M.build) { const f = clamp((t - M.build.from) / (M.build.to - M.build.from)); x = M.build.e + (0.95 - M.build.e) * f ** 1.3; }
    if (M.end && !M.dyn && M.by >= 0) x = Math.max(x, 0.5);
    const cap = styleOf(style).ceiling || 1, up = x > E.e; E.e += (Math.min(cap, x) - E.e) * (M.build || P.leap > 0 ? 0.8 : up ? 0.16 : sil > 1 ? 0.05 : 0.09);
    if (P.leap < 0) { P.leap = 0; E.e += (Math.min(cap, x) - E.e) * 0.6; } else if (P.leap) { P.leap = 0; E.e = Math.max(E.e, Math.min(cap, x)); if (t - (E.leapt ?? -99) > 8) { E.leapt = t; E.hot = true; } }
    // three ways of playing, with a little stickiness so nobody flickers between them
    // and in the first section something is kept in hand, or there is nowhere to go when the chorus comes
    const L = E.level, top = form.count < 2 && !M.section && !M.build && !M.wake ? 0.69 : 0.62; E.level = L === 0 ? (E.e > top + 0.02 ? 2 : E.e > 0.36 ? 1 : 0) : L === 1 ? (E.e > top ? 2 : E.e < 0.27 ? 0 : 1) : E.e < 0.27 ? 0 : E.e < 0.52 ? 1 : 2;
  }
  // stop, breathe, or play on: what a silence means depends on who is being silent
  function room(t, s) {
    const sil = P.silence(now0), first = P.first != null, b = E.bar;
    if (first && !P.pads && !P.line && !M.solo && !M.trade && b >= 2 && P.held.size === 0 && P.n > 8) {
      if (!E.stop && sil > Math.max(1.05, P.gap * 2.4) && sil < 4) { const from = Math.max(P.last, now0 - sil); E.stop = { at: t, bar: Math.floor((from + 0.55) / bpb), hard: E.e > 0.5 }; }
      if (E.stop && sil < 0.6) { E.stop = null; E.crash = E.e > 0.45; E.hot = true; E.half = null; } else if (E.stop && t >= (E.stop.bar + 1) * bpb && !E.stop.over) E.stop.over = true;
      if (E.stop && t - E.stop.at > bpb * 2) E.stop.long = true;
    } else if (sil < 0.6) E.stop = null;
    let thin = null;
    if (E.stop && !E.stop.long) thin = E.stop.over ? (t < (E.stop.bar + 1) * bpb + 1 ? null : 'time') : E.stop.hard ? 'air' : 'time';
    if (E.stop?.long) thin = null;
    if (M.drop) { thin = 'foot'; if (t - M.drop.at > bpb && ((P.energy ?? 0) > M.drop.e + 0.14 || E.hot)) { M.drop = null; thin = null; E.crash = true; M.wake = { at: t, e: 0.7 }; } }
    if ((M.section?.name === 'intro' || M.section?.name === 'outro') && !thin && M.section.e < 0.3 && E.level === 0) thin = 'time';
    void s; return thin;
  }
  // who has joined yet: the drummer finds the pulse, the bass the root, then the chords
  function present(t) {
    const enter = styleOf(style).enter, f = P.first ?? (t >= bpb ? 0 : null), b0 = f == null ? 99 : Math.floor((f + 0.3) / bpb), b = Math.floor(t / bpb + 1e-6), n = b - b0, big = (P.energy ?? 0) > 0.6, in4 = P.first == null;
    return { drums: n >= (big ? 0 : enter), bass: (!in4 || H.told) && n >= (big ? 0 : in4 ? 1 : enter) || (n === enter - 1 && c && c.s >= steps / 2 && c.v.conf > 0.9 && !P.line), keys: (!in4 || H.told) && n >= (big ? 1 : 2) || E.level === 2, guitar: n >= (big ? 1 : in4 ? 99 : 4) || E.level === 2 };
  }
  let now0 = 0; const struck = { t: -1, set: new Set() };
  function newBar(t, b) {
    if (E.bar >= 0) {
      const k = E.bar * H.cpb, labs = [H.label(k + 1), H.label(k + H.cpb / 2 + 1)].map((x) => x), played = P.on.some((o) => o.beat >= t - bpb - 0.2) || P.pads;
      form.settle(E.bar, P.energy ?? E.e); form.bar(E.bar, labs, P.energy ?? E.e, played);
      if (form.changed) { keys.key = gtr.key = null; if (M.section && b - M.section.at >= 8) M.section = null; if (E.e > 0.5 && form.count > 1) E.crash = E.crash || form.start >= E.bar; }
    }
    E.bar = b; const v = H.now(t); E.chordBars = v.root === E.lastRoot ? E.chordBars + 1 : 0; E.lastRoot = v.root;
    if (E.fill && E.fill.cells.length >= 8 && E.e > 0.42) E.crash = true; E.fill = null;
    if (M.build && t >= M.build.to - 1e-6) { M.wake = { at: t, e: 0.86 }; M.build = null; E.crash = true; }
    if (M.brk && t >= M.brk.to - 1e-6) { M.brk = null; E.crash = true; }
    if (M.solo && t >= M.solo.to - 1e-6) { M.solo = null; line.stop(); E.crash = E.e > 0.5; }
  }
  // is this bar the last of a phrase, and how much does the turn deserve
  function planFill(t, b, s) {
    const left = steps - s; if (E.fill || left < 4 || M.brk) return; const soon = queue.find((q) => q.at > t + 1e-6 && q.at <= (b + 1) * bpb + 1e-6 && ['section', 'full', 'feel', 'style', 'break', 'drop'].includes(q.d.do));
    let len = 0; const turn = form.cur ? form.turn(b) : (b + 1) % 4 === 0 ? 1 : 0;
    if (s === 0) { if (turn === 2) len = E.level === 2 && E.e > 0.75 ? 16 : 8; else if (turn === 1 && b > 1) len = 4; if (M.build && t + bpb >= M.build.to - 1e-6) len = 16; if (M.end && t + bpb >= M.end.at - 1e-6) len = E.level ? 8 : 4; }
    if (soon && soon.d.do !== 'drop') len = Math.max(len, left >= 8 && soon.d.name !== 'verse' ? 8 : 4);
    if (E.stop && E.stop.bar === b && s <= steps - 4 && E.stop.hard) len = 4;
    if (len && len <= left) E.fill = drums.choose(c, len);
  }
  const VIEW = (root, q) => { const F = new Float64Array(NC); F[chordId(root, q)] = 1; return H.view(F); };
  function home() { const r = H.key.root; for (let i = H.cells.length - 1; i >= 0; i--) { const x = H.cells[i]; if (x.has && x.v && x.v.v.root === r && x.v.v.conf > 0.7) return VIEW(r, x.v.v.q); } return VIEW(r, style === 'blues' ? '7' : H.key.minor ? 'm' : ''); }
  function put(part, p, d, v, lay = 0) {
    if (part !== 'drums') { const k = part + p; if (struck.t !== c.t) { struck.t = c.t; struck.set.clear(); } if (struck.set.has(k)) return; struck.set.add(k); } // one finger per key
    if (M.on[part] === false || (E.muted?.[part] && !(line.now && line.part === part))) return; const lv = M.lvl[part] || 0, S = styleOf(style), beat = clock.bpm / 60000;
    const sit = clamp(clock.offset / beat, 0, 26) * 0.55, ms = lay * (M.swing === 0 ? 0.6 : 1) + sit + drift[part] + Rh() * S.hum * 0.7 + Math.max(0, M.pocket);
    const t = Math.max(E.from, c.t + c.sw + Math.max(-0.001, ms * beat) + (M.pocket < 0 ? M.pocket * beat : 0));
    out.push({ part, p, t, d: Math.max(0.04, Math.min(d, 16)), v: clamp(v * (1 + 0.4 * lv), 0.05, 0.99) });
  }
  function swingAt(s) {
    const S = styleOf(style), k = mod(s, 4); let e = S.e, x = S.x;
    if (S.e > 0.5) { if (style === 'jazz') e = clamp(0.68 - (clock.bpm - 90) * 0.0008, 0.56, 0.68); if (clock.nsw > 8 && clock.swing8) e += clamp((clamp(clock.swing8, 0.5, 0.68) - e) * 0.7, -0.17, 0.05); if (M.swing != null) e = 0.5 + 0.18 * M.swing; } else if (M.swing != null) x = 0.5 + 0.17 * M.swing;
    if (e > 0.5) return [0, e / 2 - 0.25, e - 0.5, e + (1 - e) / 2 - 0.75][k]; return k % 2 ? (x - 0.5) / 2 : 0;
  }

  function step(t) {
    const b = Math.floor(t / bpb + 1e-6), s = Math.round((t - b * bpb) * 4);
    while (queue.length && queue[0].at <= t + 1e-6) { try { apply(queue.shift().d, t); } catch { /* a direction nobody can follow is left alone */ } }
    if (E.done) return;
    H.tick(now0); if (s === 0) newBar(t, b);
    if (s % 4 === 0) { const bpm = clock.step(); if (bpm && !M.end) E.tempo = bpm; }
    P.triplet = styleOf(style).e > 0.62; P.tick(now0); energy(t);
    if (M.end && t >= M.end.at + bpb - 1e-6) { E.done = true; return; }
    const S = styleOf(style), v = M.end && t >= M.end.at - 1e-6 ? home() : H.now(t), N = M.end && t >= M.end.at - 1.01 && t < M.end.at ? { beat: M.end.at, view: home() } : H.next(t, bpb + 1);
    const name = M.section?.name || form.cur?.name || (P.first == null ? 'intro' : 'verse'), pit = P.pitch, busy = M.busy;
    c = { t, s, bar: b, steps, bpb, phase: form.cur ? form.phase(b) : b, style, S, bpm: clock.bpm, e: E.e, level: E.level, v, N: N && N.view.conf > 0.3 ? N : null, H, P, now: now0, feel: M.feel, section: name, chorus: (name === 'chorus' || E.e > 0.86) && E.level === 2, fill: null, fillAt: null, thin: null, hit: null, busy, solo: null, lead: null, pads: P.pads, sw: swingAt(s), put, held: true, alone: P.first == null && !H.chart, crash: E.crash, settled: v.conf > 0.74, sameChord: E.chordBars > 0, vary: (form.cur?.id || 0) + Math.floor((form.cur ? form.phase(b) : b) / 8), vary4: (form.cur?.id || 0) + Math.floor(((form.cur ? form.phase(b) : b) + 4) / 8), barsOnChord: E.chordBars, reg: false,
      keysAt: M.solo?.part === 'keys' ? 56 : pit > 67 || P.first == null ? 59 : pit > 56 ? (P.chordal > 0.4 ? 68 : 58) : 65, gtrAt: pit > 67 || P.first == null ? 66 : pit > 56 ? 62 : 69 };
    c.thin = room(t, s);
    const inn = present(t); E.muted = { drums: false, bass: !inn.bass, keys: !inn.keys, guitar: !inn.guitar };
    if (!inn.drums && !c.thin) c.thin = 'time';
    if (t < bpb && P.first == null) c.held = false;
    if (M.brk && t >= M.brk.from - 1e-6) { c.hit = 'stab'; if (t >= M.brk.to - 1.01) { E.fill ||= drums.choose({ ...c }, 4); } }
    if (M.end && t >= M.end.at - 1e-6) c.hit = 'ring';
    planFill(t, b, s); c.fill = E.fill; if (c.thin && !(E.stop && E.stop.bar === b)) c.fill = null;
    if (M.end && t >= M.end.at - bpb && t < M.end.at && s % 4 === 0 && clock.bpm < 100 && (S.x > 0.52 || S.e > 0.5)) E.tempo = Math.round(clock.bpm * (1 - 0.018 * (s / 4 + 1)) * 100) / 100;
    leadLine(t, b, s);
    if (E.hot && s % 4 === 0) { if (E.level === 2 && !c.thin && s) c.crashNow = true; E.hot = false; }

    /* the drummer */
    if (s === 0) for (const k of PARTS) drift[k] += (Rh() * 3 - drift[k]) * 0.3;
    if (s === 0 || E.planLevel !== E.level || E.planFeel !== M.feel || E.planStyle !== style) { if (s % 4 === 0) { c.fillAt = E.fill; drums.bar({ ...c, bassRow: bass.row(c), level: clamp(E.level + Math.round(busy.drums), 0, 2) }); E.planLevel = E.level; E.planFeel = M.feel; E.planStyle = style; } }
    if (c.hit) { if (s === 0) { put('drums', 36, 0.2, 0.6 + 0.35 * E.e, S.lay.k); put('drums', 49, 2, 0.5 + 0.4 * E.e, S.lay.k); if (c.hit !== 'ring') put('drums', 38, 0.2, 0.55 + 0.35 * E.e, S.lay.k); } else if (E.fill && c.hit !== 'ring') drums.step({ ...c, fill: E.fill, thin: s >= E.fill.at ? null : 'air' }, s); } else {
      drums.step({ ...c, crash: c.crash && !c.thin }, s);
    }
    if (s === 0) { E.crash = false; drums.doing = c.hit === 'ring' ? 'letting the last crash ring' : c.hit ? 'hitting the one, then out' : c.thin === 'air' ? 'stopped with you' : c.thin === 'foot' ? 'just the hat foot' : c.thin ? 'quiet time on the hat' : c.crash ? 'crash, and into it' : M.build ? 'building' : E.fill ? 'setting up the turn' : M.feel === 'half' ? 'half time, backbeat on three' : M.feel === 'double' ? 'double time' : E.level === 0 ? 'holding the hat back' : E.level === 1 ? 'in the pocket' : drums.plan?.g.r ? 'on the ride, wide open' : 'digging in'; } else if (E.fill && s === E.fill.at && !c.hit) drums.doing = 'a fill into the turn';
    const n0 = out.length; if (line.on && line.part === 'bass') bass.until = t + 0.25; else if (!(c.solo === 'bass' && s && bass.until > t - 0.5)) bass.step(c, s);
    // they are playing the skank already: the guitar leaves it to them and shadows the bass an octave up, muted
    const skank = style === 'reggae' && P.chordal > 0.4 && Math.min(P.likes(4), P.likes(12)) > 0.6 && !c.hit;
    if (skank && !E.muted.guitar && !c.thin && E.level > 0) { gtr.doing = 'doubling the bass, muted'; const x = out[n0]; if (x && x.part === 'bass') put('guitar', x.p + (x.p < 28 ? 24 : 12) , 0.16, 0.42 + 0.2 * E.e, S.lay.guitar); }
    // a drum solo: the band marks the top of every other bar and otherwise stands back
    const back = c.solo === 'drums' && !c.hit && (s > 0 || (b - M.solo.at) % 2); if (back) keys.doing = gtr.doing = 'marking the top, then out of the way';
    if (!back && !(line.on && line.part === 'keys' && !M.solo)) keys.step(c.solo === 'drums' && !c.hit ? { ...c, hit: 'stab' } : c, s);
    if (!back && !skank && !(line.part === 'guitar' && (line.on || c.solo === 'guitar'))) gtr.step(c, s);
    line.now = true; line.step(c, line.part === 'bass' ? 36 : line.part === 'keys' ? (c.solo ? 67 : 64) : 57, line.part === 'bass' ? 57 : line.part === 'keys' ? 86 : 81); line.now = false;
    if (s === 0) bars[b] = { bar: b, chords: [], energy: E.e, section: name, feel: M.feel, playerLed: P.first != null && P.silence(now0) < bpb * 2 };
    const L = bars[b]?.chords; if (L) { const nm = v.name; if (!L.length || (L[L.length - 1].name !== nm && s % 2 === 0)) { if (L.length && t - L[L.length - 1].beat < 0.6) L[L.length - 1].name = nm; else L.push({ beat: t, name: nm }); } }
    E.view = v; E.N = c.N;
  }
  // answers in the gaps, solos, trades
  function leadLine(t, b, s) {
    const S = c.S, axe = ['jazz', 'neosoul', 'lofi'].includes(style) ? 'keys' : 'guitar';
    if (M.trade) { const n = mod(Math.floor((b - M.trade.at) / M.trade.bars), 2), mine = n === 1; c.lead = mine ? axe : 'you'; c.solo = mine ? axe : 'you'; if (mine && s === 0) line.phrase(c, t, bpb - (mod(b - M.trade.at, M.trade.bars) === M.trade.bars - 1 ? 1 : 0.5), { part: axe, borrow: mod(b - M.trade.at, M.trade.bars) === 0 && P.line ? P.phrase : null, heat: E.e, solo: true, arc: 0.3 + 0.5 * mod(b - M.trade.at, M.trade.bars) / M.trade.bars }); return; }
    if (M.solo) { c.solo = c.lead = M.solo.part; if (M.solo.part === 'drums') { const k = b - M.solo.at; if (s === 0) E.fill = drums.solo(c, k); c.fill = E.fill; c.thin = null; } else if (M.solo.part !== 'you' && s === 0) { line.part = M.solo.part; const k = b % 4, left = (M.solo.to - t) / bpb; line.phrase(c, t, k === 1 ? bpb * 0.7 : k === 3 && left > 1 ? bpb * 0.55 : bpb, { part: M.solo.part, heat: clamp(E.e + 0.15 - left * 0.02), solo: true, arc: clamp(1 - (left - 1) / M.solo.bars) }); } return; }
    // an answer: they have stopped, they usually take about this long, and there is something to say
    if (line.on || c.thin || c.hit || b < 2 || P.pads || !P.line || E.fill && s >= E.fill.at || s % 2 || E.asked === P.last) return;
    const sil = P.silence(now0); if (sil < Math.max(0.9, P.gap * 1.7) || sil > 6 || P.dens < 0.25) return;
    const last = P.runs.length ? P.runs[P.runs.length - 1] : (P.last - (P.phraseStart ?? P.last)), breath = P.breath ?? Math.max(2, Math.ceil((last + 0.5) / bpb) * bpb - mod(P.last, bpb) + bpb * 0.5), left = P.last + breath - t - 0.4;
    if (left < 1.4) return; E.asked = P.last; if (P.breath != null && R() < 0.2) return;
    line.at = Math.round(clamp(P.pitch > 70 ? P.pitch - 7 : P.pitch + 4, 60, 78)); line.phrase(c, s % 4 ? t + (4 - s % 4) / 4 : t, Math.min(left - (s % 4 ? (4 - s % 4) / 4 : 0), 6), { part: axe, borrow: P.phrase, heat: E.e });
    if (axe === 'guitar') gtr.doing = 'answering your phrase'; else keys.doing = 'answering your phrase';
  }

  function plan(now, from, to) {
    out = []; E.from = from; E.tempo = null; now0 = now;
    const goal = to + (M.pocket < 0 ? 0.25 : 0); while (E.gen < goal - 1e-6) { if (E.gen >= from - 1e-6) step(E.gen); E.gen += 0.25; }
    lowest = from; const r = { notes: out }; if (E.tempo) r.tempo = E.tempo; return r;
  }
  function state() {
    const who = { drums, bass, keys, guitar: gtr }, players = {}, waiting = c && P.first == null;
    for (const k of PARTS) { const on = !E.done && M.on[k] !== false && (!E.muted?.[k] || (line.on && line.part === k)) && !(k !== 'drums' && k !== 'bass' && c && c.thin && !c.held); const soloing = (M.solo?.part === k || (M.trade && line.on && line.part === k)); players[k] = { on, doing: E.done ? 'done' : M.on[k] === false ? 'sitting out' : E.muted?.[k] && !(line.on && line.part === k) ? (waiting ? 'waiting for you' : 'listening') : c?.hit === 'ring' ? 'letting it ring' : c?.hit ? 'hitting the one, then out' : soloing ? 'out front' : line.on && line.part === k ? 'answering your phrase' : who[k].doing }; }
    const t = lowest, b = Math.max(0, Math.floor(t / bpb + 1e-6)), K = H.key.given;
    return { bar: b, beat: t - b * bpb, key: { root: K.root, scale: K.scale }, chord: E.view ? E.view.name : '', next: E.N ? E.N.view.name : null, section: c ? c.section : null, energy: clamp(E.e), style, feel: M.feel, ending: !!M.end, done: E.done, players };
  }
  return { hear, tell, plan, state, log: () => ({ bars: bars.filter(Boolean).map((x) => ({ ...x, chords: x.chords.map((q) => ({ ...q })) })), directions }), _debug: { H, P, form, clock, E, M } };
}
