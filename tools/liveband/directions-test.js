// Does a brain do what it is told? For every direction in CONTRACT.md: the same steady strumming, one thing said in the
// middle of bar 8, and the band's notes counted before and after. Written from the contract alone, so any brain can be
// held to it: a check asks for the thing named (drums off: no drums from the bar line), never for one way of playing it.
//   node tools/liveband/directions-test.js --brain brain[,plain] [--only feel,part] [--styles pop,funk] [--seeds 1,2]
//        [--json] [--min 0.8]      --brain model: the small reference in this file, which shows every check can be met
// One line a direction: its score 0..1 (checks passed over seeds and styles), then what failed and how often. Exits 1
// under --min (default 0: it is a judge, not a gate). The last lines: the mean, broken notes, the slowest plan.
import { pathToFileURL } from 'node:url';
import { build, seqBars } from './scenes.js';
import { simulate, loadBrain } from './sim.js';
import { parseChord } from '../../app/src/core/jam.js';
import { scalePcs } from '../../app/src/core/music.js';

const S = 32, SAID = 30.5;   // the bar line the band is told before, and when it is told
const PARTS = ['drums', 'bass', 'keys', 'guitar'];
const sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => (a.length ? sum(a) / a.length : 0);
const D = (o, beat = SAID) => ({ beat, d: o });

// The player: told's strumming. rest(beat) -> true where they lay out; chart: [[bar, name]...] when they change chords
function scene({ style, tells, bars = 20, rest = () => false, chart = null, tempo = 108, loud = () => 0.55 }) {
  return build({ id: `dir:${style}`, title: 'steady strumming', style, key: { root: 'D', scale: 'major' }, bpm: tempo, bars, tells, energy: () => 0.55,
    chart: chart || seqBars(['D', 'A', 'Bm', 'G'], bars),
    play: ({ comp, bars: n }) => { for (let b = 0; b < n; b++) for (const [t, d, v] of [[0, 0.9, 0.15], [1, 0.4, -0.05], [1.5, 0.4, 0], [2.5, 0.4, 0], [3, 0.4, -0.05], [3.5, 0.4, -0.05]]) if (!rest(b * 4 + t)) comp(b * 4 + t, d, loud(b) + v, 60); } });
}

/* what can be read off the notes. A window is [a, b) in beats, with a hair of slack for laid-back and pushed notes */
const EPS = 0.07;
const W = (run, part, a, b) => run.notes.filter((n) => (part === '*' || n.part === part || (Array.isArray(part) && part.includes(n.part))) && n.t >= a - EPS && n.t < b - EPS);
const force = (run, part, a, b) => sum(W(run, part, a, b).map((n) => n.v)) / ((b - a) / 4);                          // loudness x density, a bar
const attacks = (run, part, a, b) => new Set(W(run, part, a, b).map((n) => (n.part === 'drums' ? n.p : '') + n.part + Math.round(n.t * 8))).size / ((b - a) / 4);
const hitAt = (run, t, tol = 0.15) => PARTS.filter((p) => run.notes.some((n) => n.part === p && Math.abs(n.t - t) <= tol));
const stateAt = (run, beat) => [...run.states].reverse().find((s) => s.at <= beat) || {};
const SNARE = [37, 38, 39, 40];
// the backbeat: the loudest snares of a stretch, by where they fall in the bar
function backbeat(run, a, b) {
  const sn = W(run, 'drums', a, b).filter((n) => SNARE.includes(n.p)); if (!sn.length) return { n: 0, two4: 0, three: 0, off: 0 };
  const top = Math.max(...sn.map((n) => n.v)), hits = sn.filter((n) => n.v >= top * 0.72), at = (n) => Math.round((((n.t % 4) + 4) % 4) * 4) / 4 % 4;
  const share = (f) => hits.filter((n) => f(at(n))).length / hits.length;
  return { n: hits.length / ((b - a) / 4), two4: share((x) => x === 1 || x === 3), three: share((x) => x === 2), off: share((x) => x % 1 === 0.5) };
}
// (a straight sixteenth at .75 is not a late eighth, so the eighths are read up to .72)
// how far the weak eighths (or weak sixteenths) sit past the middle, in beats, against the strong ones
function swung(run, a, b) {
  const at = (unit) => { const f = W(run, '*', a, b).map((n) => (((n.t / unit) % 1) + 1) % 1), strong = f.filter((x) => x < 0.2 || x > 0.88).map((x) => (x > 0.5 ? x - 1 : x)), weak = f.filter((x) => x >= 0.4 && x < (unit === 1 ? 0.72 : 0.8)); return weak.length >= 6 ? (mean(weak) - 0.5 - mean(strong)) : 0; };
  return Math.max(at(1), at(0.5));
}
// where a part sits against the grid in ms: the notes on the beat, which swing doesn't move
const sits = (run, part, a, b) => { const x = W(run, part, a, b).map((n) => n.t - Math.round(n.t)).filter((e) => Math.abs(e) < 0.12); return x.length >= 4 ? mean(x) * 60000 / 108 : null; };
const cells = (run, part, a, b) => { const c = new Map(); for (const n of W(run, part, a, b)) { const k = `${n.part}${n.part === 'drums' ? n.p : ''}:${Math.round((n.t % 4) * 4) % 16}`; c.set(k, (c.get(k) || 0) + 1); } return c; };
const alike = (x, y) => { const keys = new Set([...x.keys(), ...y.keys()]); let lo = 0, hi = 0; for (const k of keys) { lo += Math.min(x.get(k) || 0, y.get(k) || 0); hi += Math.max(x.get(k) || 0, y.get(k) || 0); } return hi ? lo / hi : 1; };
const inPcs = (ns, pcs) => { const w = ns.filter((n) => n.part !== 'drums'); return w.length ? sum(w.map((n) => (pcs.includes(n.p % 12) ? Math.min(2, n.d) : 0))) / sum(w.map((n) => Math.min(2, n.d))) : 0; };
// does the bass say these chords: a list of [beat, name]; the first bass note of each is its root (a chord tone counts half)
const roots = (run, list, len) => mean(list.map(([t, name]) => { const c = parseChord(name), ns = W(run, 'bass', t, t + len).sort((a, b) => a.t - b.t); if (!ns.length) return 0; return ns.some((n) => n.t < t + 1.1 && n.p % 12 === c.root) ? 1 : c.pcs.includes(ns[0].p % 12) ? 0.5 : 0; }));

/* the tests: name -> { tells, scene?, check(run, base) -> [[what, passed, number]] }. base: the same scene with nothing said */
const more = (a, b, k) => a >= b * k + 1e-9 && a > 0, less = (a, b, k) => a <= b * k + 1e-9;
const T = {};
T['feel half'] = { tells: [D({ do: 'feel', feel: 'half' })], check: (r) => { const a = backbeat(r, S - 16, S), b = backbeat(r, S, S + 24), first = backbeat(r, S, S + 4); return [
  ['the backbeat was on 2 and 4', a.two4 >= 0.6, a.two4], ['it moves to 3', b.three >= 0.6, b.three], ['from the first bar', first.three >= 0.5 || (first.n === 0 && b.three >= 0.6), first.three], ['state says half', stateAt(r, S + 8).feel === 'half']]; } };
T['feel normal'] = { tells: [D({ do: 'feel', feel: 'half' }), D({ do: 'feel', feel: 'normal' }, 46.5)], check: (r) => { const a = backbeat(r, S, S + 16), b = backbeat(r, S + 16, S + 32); return [['half first', a.three >= 0.6, a.three], ['back on 2 and 4', b.two4 >= 0.6, b.two4], ['state says normal', stateAt(r, S + 24).feel === 'normal']]; } };
T['feel double'] = { tells: [D({ do: 'feel', feel: 'double' })], check: (r) => { const a = backbeat(r, S - 16, S), b = backbeat(r, S, S + 24), x = attacks(r, 'drums', S - 16, S), y = attacks(r, 'drums', S, S + 24); return [['twice the backbeats (or on the ands)', b.off >= 0.4 || more(b.n, a.n, 1.6), b.off], ['the kit does not thin to nothing', more(y, x, 0.5), y / x], ['state says double', stateAt(r, S + 8).feel === 'double']]; } };
const BEFORE = [S - 16, S], F = (r, p, a, b) => force(r, p, a, b), up = (r, a, b, p = '*') => F(r, p, a, b) / (F(r, p, ...BEFORE) || 1e-9);
T['dynamics to 0.1'] = { tells: [D({ do: 'dynamics', to: 0.1 })], check: (r) => { const k = up(r, S, S + 16), k0 = up(r, S, S + 4); return [['the band comes down', less(k, 1, 0.8), k], ['in the first bar', less(k0, 1, 0.9), k0], ['it is still playing', W(r, '*', S, S + 16).length >= 8]]; } };
T['dynamics to 1'] = { tells: [D({ do: 'dynamics', to: 1 })], check: (r) => { const k = up(r, S, S + 16), k0 = up(r, S, S + 8); return [['the band comes up', more(k, 1, 1.15), k], ['within two bars', more(k0, 1, 1.1), k0]]; } };
T['dynamics by'] = { tells: [D({ do: 'dynamics', by: -0.35 }), D({ do: 'dynamics', by: 0.6 }, S + 16 - 1.5)], check: (r) => { const k = up(r, S, S + 16), j = F(r, '*', S + 16, S + 32) / (F(r, '*', S, S + 16) || 1e-9); return [['down', less(k, 1, 0.9), k], ['then up past it', more(j, 1, 1.2), j]]; } };
T['section chorus'] = { tells: [D({ do: 'section', name: 'chorus' })], check: (r, b) => { const k = up(r, S, S + 16), vs = F(r, '*', S, S + 16) / F(b, '*', S, S + 16); return [['it lifts', more(k, 1, 1.08), k], ['more than with nothing said', more(vs, 1, 1.05), vs], ['state says chorus', stateAt(r, S + 4).section === 'chorus']]; } };
T['section verse'] = { tells: [D({ do: 'section', name: 'chorus' }), D({ do: 'section', name: 'verse' }, S + 16 - 1.5)], check: (r) => { const k = F(r, '*', S + 16, S + 32) / F(r, '*', S, S + 16); return [['it sits down after the chorus', less(k, 1, 0.92), k], ['state says verse', stateAt(r, S + 20).section === 'verse']]; } };
T['section bridge'] = { tells: [D({ do: 'section', name: 'bridge' })], check: (r) => { const k = up(r, S, S + 16), a = alike(cells(r, '*', ...BEFORE), cells(r, '*', S, S + 16)), b0 = alike(cells(r, '*', S - 16, S - 8), cells(r, '*', S - 8, S)); return [['something changes', Math.abs(k - 1) >= 0.08 || a <= b0 - 0.08, a], ['state says bridge', stateAt(r, S + 4).section === 'bridge']]; } };
T['build 4'] = { tells: [D({ do: 'build', bars: 4 })], check: (r) => { const f = [0, 1, 2, 3].map((i) => F(r, '*', S + i * 4, S + i * 4 + 4)), g = f[3] / f[0], hit = W(r, 'drums', S + 16, S + 16.3).filter((n) => ![42, 44].includes(n.p)); return [
  ['bar 4 over bar 1', more(g, 1, 1.15), g], ['the second half over the first', more(f[2] + f[3], f[0] + f[1], 1.06), (f[2] + f[3]) / (f[0] + f[1])], ['it lands on the downbeat', hit.length >= 1 && hitAt(r, S + 16).length >= 2, hit.length]]; } };
T.drop = { tells: [D({ do: 'drop' })], check: (r) => { const k = F(r, '*', S + 1, S + 9) / F(r, '*', ...BEFORE); return [['almost nothing', less(k, 1, 0.4), k], ['less than two thirds, at least', less(k, 1, 0.66), k], ['no kick and snare groove', attacks(r, 'drums', S + 1, S + 9) <= attacks(r, 'drums', ...BEFORE) * 0.5]]; } };
T.full = { tells: [D({ do: 'drop' }), D({ do: 'full' }, 46.5)], check: (r) => { const lo = F(r, '*', S + 1, S + 15), k = up(r, S + 16, S + 32); return [['it was down', less(lo, F(r, '*', ...BEFORE), 0.66), lo], ['everyone is back', more(k, 1, 0.8), k], ['together on the 1', hitAt(r, S + 16).length >= 2, hitAt(r, S + 16).length], ['who played before plays again', PARTS.every((p) => W(r, p, ...BEFORE).length < 4 || W(r, p, S + 16, S + 32).length > 0)]]; } };
T['break 2'] = { tells: [D({ do: 'break', bars: 2 })], check: (r) => { const q = W(r, '*', S + 0.7, S + 7), q1 = q.filter((n) => n.v > 0.35), ring = r.notes.filter((n) => n.t < S + 0.7 && n.t + n.d > S + 3).length, b = hitAt(r, S + 8); return [
  ['they hit the 1', hitAt(r, S).length >= 2, hitAt(r, S).length], ['then silence', q.length === 0, q.length], ['or near it', q1.length <= 2, q1.length], ['nothing rings through it', ring === 0, ring], ['back in together', b.length >= 2, b.length], ['and playing', more(up(r, S + 8, S + 16), 1, 0.6)]]; } };   // the last beat may hold a pickup
for (const p of PARTS) T[`${p} off, on`] = { tells: [D({ do: 'part', part: p, on: true }, 10.5), D({ do: 'part', part: p, on: false }), D({ do: 'part', part: p, on: true }, 46.5)], check: (r) => { const n = r.notes.filter((x) => x.part === p && x.t >= S - 0.02 && x.t < S + 16 - EPS), pick = n.filter((x) => x.t < S + 14.9), others = PARTS.filter((q) => q !== p && W(r, q, ...BEFORE).length > 3 && !W(r, q, S, S + 16).length); return [
  ['it was playing', W(r, p, ...BEFORE).length >= 2], ['nothing from the bar line', pick.length === 0, pick.length], ['back after', W(r, p, S + 16, S + 24).length >= 1, W(r, p, S + 16, S + 24).length], ['the others carry on', others.length === 0], ['state says off, then on', stateAt(r, S + 8).players?.[p]?.on === false && stateAt(r, S + 24).players?.[p]?.on === true]]; } };
for (const p of ['drums', 'bass', 'keys']) for (const [w, x] of [['busier', 0.8], ['simpler', -0.8]]) T[`${p} ${w}`] = { tells: [D({ do: 'part', part: p, busy: x })], check: (r, b) => { const k = attacks(r, p, S, S + 16) / (attacks(r, p, ...BEFORE) || 1e-9), vs = attacks(r, p, S, S + 16) / (attacks(b, p, S, S + 16) || 1e-9); return [[`its own notes ${x > 0 ? 'thicken' : 'thin out'}`, x > 0 ? more(k, 1, 1.12) : less(k, 1, 0.88), k], ['against nothing said', x > 0 ? more(vs, 1, 1.1) : less(vs, 1, 0.9), vs], ['it still plays', W(r, p, S, S + 16).length > 0]]; } };
for (const p of ['drums', 'bass', 'keys']) for (const [w, x] of [['louder', 0.8], ['softer', -0.8]]) T[`${p} ${w}`] = { tells: [D({ do: 'part', part: p, level: x })], check: (r, b) => { const v = (run, q, y, z) => mean(W(run, q, y, z).map((n) => n.v)), a = v(r, p, ...BEFORE), c = v(r, p, S, S + 16), o = PARTS.filter((q) => q !== p), k = c / (a || 1e-9), rel = (c / (v(b, p, S, S + 16) || 1e-9)) / ((v(r, o, S, S + 16) / (v(b, o, S, S + 16) || 1e-9)) || 1e-9); return [[w, W(r, p, S, S + 16).length > 0 && (x > 0 ? more(k, 1, 1.08) : less(k, 1, 0.92)), k], ['more than the others move', W(r, p, S, S + 16).length > 0 && (x > 0 ? more(rel, 1, 1.05) : less(rel, 1, 0.95)), rel]]; } };
for (const p of ['guitar', 'keys', 'bass', 'drums']) T[`solo ${p} 8`] = { bars: 24, tells: [D({ do: 'solo', part: p, bars: 8 })], check: (r, b) => { const O = PARTS.filter((q) => q !== p), me = F(r, p, S, S + 32), was = Math.max(F(r, p, ...BEFORE), 0.01), oth = F(r, O, S, S + 32) / (F(b, O, S, S + 32) || 1e-9), after = F(r, p, S + 36, S + 52), share = me / (me + F(r, O, S, S + 32)), had = was / (was + F(r, O, ...BEFORE)); return [
  ['it steps out front', more(me, was, 1.15) || more(share, had, 1.25), me / was], ['the others make room', less(oth, 1, 0.97), oth], ['a bigger share of the band', more(share, had, 1.15), share / had], ['then it steps back', less(after, me, 0.92), after / me]]; } };
T['solo you 8'] = { bars: 24, tells: [D({ do: 'solo', part: 'you', bars: 8 })], check: (r, b) => { const C = ['keys', 'guitar'], k = F(r, C, S, S + 32) / (F(r, C, ...BEFORE) || 1e-9), vs = F(r, '*', S, S + 32) / F(b, '*', S, S + 32), t = attacks(r, C, S, S + 32) / (attacks(b, C, S, S + 32) || 1e-9); return [['keys and guitar make room', less(k, 1, 0.92) || less(t, 1, 0.9), k], ['the band is under you', less(vs, 1, 0.97), vs], ['it still holds the groove', W(r, 'drums', S, S + 32).length + W(r, 'bass', S, S + 32).length >= 24]]; } };
// The contract doesn't say who goes first, so both are played (you first, the band first) and the better one counts
T['trade 4'] = { bars: 28, tells: [D({ do: 'trade', bars: 4 })], variants: [0, 1].map((ph) => ({ rest: (b) => b >= S && Math.floor((b - S) / 16) % 2 !== ph, ph })), check: (r, b, v) => { const yours = [], theirs = []; for (let i = 0; i < 4; i++) (i % 2 === v.ph ? yours : theirs).push([S + i * 16, S + i * 16 + 16]); const P = ['bass', 'keys', 'guitar', 'drums'], f = (w) => mean(w.map(([x, y]) => F(r, P, x, y - 1))), lead = (w) => mean(w.map(([x, y]) => attacks(r, ['keys', 'guitar'], x, y - 1))), y = f(yours), t = f(theirs), each = yours.every(([p, q]) => F(r, P, p, q - 1) < t * 0.9); return [
  ['your bars are opener than theirs', less(y, t, 0.8), y / t], ['every time round', each], ['somebody answers in theirs', more(lead(theirs), Math.max(lead(yours), 1), 1.1), lead(theirs) / (lead(yours) || 1)]]; } };
T['trade, then full'] = { bars: 28, tells: [D({ do: 'trade', bars: 2 }), D({ do: 'full' }, S + 30.5)], check: (r) => { const f0 = Array.from({ length: 4 }, (_, i) => F(r, '*', S + i * 8, S + i * 8 + 7)), f = Array.from({ length: 5 }, (_, i) => F(r, '*', S + 32 + i * 8, S + 40 + i * 8)), k = up(r, S + 32, S + 64); return [['it was trading', Math.min(...f0) <= Math.max(...f0) * 0.8, Math.min(...f0) / Math.max(...f0)], ['everyone is back', more(k, 1, 0.75), k], ['and it stops alternating', Math.min(...f) >= Math.max(...f) * 0.55, Math.min(...f) / Math.max(...f)]]; } };
T['swing 0.7'] = { tells: [D({ do: 'swing', amount: 0 }, 2.5), D({ do: 'swing', amount: 0.7 })], check: (r) => { const a = swung(r, S - 16, S), b = swung(r, S, S + 24); return [['the off notes move late', b - a >= 0.05, b - a], ['far enough to hear', b >= 0.07, b]]; } };
T['swing 0'] = { tells: [D({ do: 'swing', amount: 0.7 }, 2.5), D({ do: 'swing', amount: 0 })], check: (r) => { const a = swung(r, S - 16, S), b = swung(r, S, S + 24); return [['it was swung', a >= 0.07, a], ['it straightens', b <= 0.045, b]]; } };
for (const [w, ms] of [['behind', 25], ['ahead', -25]]) T[`pocket ${w}`] = { tells: [D({ do: 'pocket', ms: 0 }, 2.5), D({ do: 'pocket', ms })], check: (r) => { const mv = PARTS.map((p) => { const a = sits(r, p, ...BEFORE), b = sits(r, p, S, S + 24); return a == null || b == null ? null : (b - a) * Math.sign(ms); }).filter((x) => x != null), top = Math.max(...mv, -99); return [['somebody sits there (8 ms or more)', top >= 8, top], ['somebody leans that way at all', top >= 3, top], ['nobody goes the other way', mv.every((x) => x > -8), Math.min(...mv, 99)]]; } };
T['style reggae'] = { bars: 24, tells: [D({ do: 'style', style: 'reggae' })], check: (r) => { const a = alike(cells(r, '*', S - 16, S), cells(r, '*', S + 4, S + 20)), b0 = alike(cells(r, '*', S - 16, S - 8), cells(r, '*', S - 8, S)), chop = (x, y) => { const n = W(r, ['keys', 'guitar'], x, y); return n.length ? n.filter((m) => { const f = ((m.t % 1) + 1) % 1, q = Math.round(m.t) % 4; return (f > 0.4 && f < 0.75) || (f < 0.12 && (q === 1 || q === 3)); }).length / n.length : 0; }, kick1 = (x, y) => W(r, 'drums', x, y).filter((n) => n.p === 36 && Math.abs(n.t % 4) < 0.1).length / ((y - x) / 4); return [
  ['the groove changes', a <= b0 - 0.12 || a < 0.5, a], ['chops on the off beats, or the one drops', chop(S + 4, S + 20) >= 0.6 || kick1(S + 4, S + 20) <= 0.35, chop(S + 4, S + 20)], ['state says reggae', stateAt(r, S + 8).style === 'reggae']]; } };
T['style jazz'] = { bars: 24, tells: [D({ do: 'style', style: 'jazz' })], check: (r) => { const ride = (x, y) => W(r, 'drums', x, y).filter((n) => [51, 53, 59, 44].includes(n.p)).length / ((y - x) / 4), sw = swung(r, S + 4, S + 20), bq = attacks(r, 'bass', S + 4, S + 20); return [['ride or foot hat', ride(S + 4, S + 20) >= 2, ride(S + 4, S + 20)], ['it swings, or the bass walks', sw >= 0.06 || bq >= 3.5, sw], ['state says jazz', stateAt(r, S + 8).style === 'jazz']]; } };
// The player lays out from the bar line, so nothing they play argues with what they asked for
const out = (b) => b >= S;
T['key Bb'] = { rest: out, tells: [D({ do: 'key', key: { root: 'Bb', scale: 'major' } })], check: (r) => { const ns = W(r, '*', S + 4, S + 28), n = inPcs(ns, scalePcs({ root: 'Bb', scale: 'major' })), o = inPcs(ns, scalePcs({ root: 'D', scale: 'major' })); return [['the notes are in Bb', n >= 0.85, n], ['and no longer in D', o < n - 0.15, o], ['state says Bb', /^(Bb|A#)$/.test(stateAt(r, S + 8).key?.root || '')]]; } };
const LOOP = ['Am', 'F', 'C', 'G'];
T.chords = { rest: out, tells: [D({ do: 'chords', text: 'Am F C G' })], check: (r) => { const l = Array.from({ length: 8 }, (_, i) => [S + i * 4, LOOP[i % 4]]), b = roots(r, l, 4), fit = mean(l.map(([t, n]) => inPcs(W(r, ['keys', 'guitar', 'bass'], t, t + 3.4), parseChord(n).pcs))), first = roots(r, l.slice(0, 4), 4); return [['the bass has every root', b >= 0.85, b], ['from the first time round', first >= 0.85, first], ['the rest agree', fit >= 0.65, fit]]; } };
T['chords, two in a bar'] = { rest: out, tells: [D({ do: 'chords', text: 'Am F | C G' })], check: (r) => { const l = Array.from({ length: 16 }, (_, i) => [S + i * 2, LOOP[i % 4]]), b = roots(r, l, 2); return [['the bass has every root', b >= 0.75, b], ['most of them', b >= 0.55, b]]; } };
// a new round while the player keeps strumming the old one: what was said wins, until follow
const CHG = [...seqBars(['D', 'A', 'Bm', 'G'], 12), ...seqBars(['Gm', 'Eb', 'Bb', 'F'], 12, 12)];
T.follow = { bars: 24, chart: CHG, tells: [D({ do: 'chords', text: 'D A Bm G' }, 14.5), D({ do: 'follow' }, 54.5)], check: (r) => { const l = CHG.filter(([b]) => b >= 16 && b < 22).map(([b, n]) => [b * 4, n]), ok = mean(l.map(([t, n]) => (W(r, 'bass', t, t + 4).some((x) => x.p % 12 === parseChord(n).root) ? 1 : 0))), held = roots(r, Array.from({ length: 4 }, (_, i) => [32 + i * 4, ['D', 'A', 'Bm', 'G'][i]]), 4); return [['it held the round', held >= 0.8, held], ['then it follows you', ok >= 0.65, ok]]; } };
const bpmAt = (r, b) => [...r.tempo].reverse().find((x) => x.beat <= b).bpm;
T['tempo 126'] = { rest: out, tells: [D({ do: 'tempo', bpm: 126 })], check: (r) => [['it gets there in four bars', Math.abs(bpmAt(r, S + 16) - 126) <= 2, bpmAt(r, S + 16)], ['and stays', Math.abs(bpmAt(r, S + 40) - 126) <= 3, bpmAt(r, S + 40)], ['not before it was told', Math.abs(bpmAt(r, SAID - 1) - 108) <= 2]] };
T['tempo by -12'] = { rest: out, tells: [D({ do: 'tempo', by: -12 })], check: (r) => { const was = bpmAt(r, SAID - 1), b = bpmAt(r, S + 16); return [['it slows by about that', Math.abs(b - (was - 12)) <= 3, b], ['it slows', b <= was - 5, b]]; } };
T['ending 2'] = { rest: (b) => b > S + 8, tells: [D({ do: 'ending', bars: 2 })], check: (r) => { const all = r.notes, last = Math.max(...all.map((n) => n.t)), fin = all.filter((n) => n.t > last - 0.3), long = Math.max(...fin.map((n) => n.d)); return [
  ['it ends: state is done', r.done != null, r.done], ['in time (bars 2 to 5)', r.done != null && r.done >= S + 4 && r.done <= S + 20, r.done], ['nothing after the last hit', all.every((n) => n.t <= S + 12.3), last], ['a last hit together', new Set(fin.map((n) => n.part)).size >= 2, new Set(fin.map((n) => n.part)).size], ['near where it was asked', last >= S + 3.5 && last <= S + 12.3, last], ['it rings', long >= 1, long]]; } };
T['at a beat'] = { tells: [D({ do: 'part', part: 'drums', on: false, at: 40 })], check: (r) => [['they play up to it', W(r, 'drums', S, 40).length >= 8], ['and stop on it', r.notes.filter((n) => n.part === 'drums' && n.t >= 39.98 && n.t < 56).length === 0]] };
T['at now'] = { tells: [D({ do: 'part', part: 'drums', on: false, at: 'now' }, 29)], check: (r) => { const n = r.notes.filter((x) => x.part === 'drums' && x.t > 30 && x.t < 46).length; return [['drums stop inside a beat', n === 0, n]]; } };
// Garbage in the middle of a groove: no throw, no broken notes, and the band plays on
T.nonsense = { tells: [{}, { do: 'juggle' }, { do: 'part', part: 'kazoo', on: false }, { do: 'dynamics' }, { do: 'chords', text: 'H Q%' }, { do: 'chords' }, { do: 'key', key: 'nope' }, { do: 'style', style: 'polka' }, { do: 'tempo', bpm: NaN }, { do: 'section', name: 'attic' }].map((d) => D(d)), check: (r) => { const k = up(r, S, S + 16); return [['it plays on', k >= 0.3, k], ['no broken notes', r.problems.length === 0, r.problems.length]]; } };

/* a small brain that does each thing the plainest way: it proves the checks can all be met. It is not a musician */
export function modelBrain({ tempo = 100, style = 'pop', key = { root: 'C', scale: 'major' } } = {}) {
  const s = { feel: 'normal', gain: 0.6, section: null, on: { drums: true, bass: true, keys: true, guitar: true }, busy: { drums: 0, bass: 0, keys: 0, guitar: 0 }, level: { drums: 0, bass: 0, keys: 0, guitar: 0 }, swing: 0, pocket: 0, style, key: { ...key } }, q = [], log = [];
  let chord = parseChord(key.root), loop = null, drop = false, brk = null, build_ = null, solo = null, trade = null, end = null, done = false, bpm = tempo, w = new Map(), last = -1, now0 = 0, pos = 0;
  const near = (pc, a) => { let p = Math.round(a / 12) * 12 + pc; while (p - a > 6) p -= 12; while (a - p > 6) p += 12; return p; };
  const apply = (d, at) => { const P = PARTS.includes(d.part);
    if (d.do === 'feel') s.feel = d.feel; else if (d.do === 'dynamics') { if (Number.isFinite(d.to)) s.gain = d.to; else if (Number.isFinite(d.by)) s.gain = Math.max(0.05, Math.min(1, s.gain + d.by)); } else if (d.do === 'section') { s.section = d.name; s.gain = { chorus: 0.85, verse: 0.5, bridge: 0.35 }[d.name] ?? s.gain; } else if (d.do === 'build') build_ = [at, at + (d.bars || 4) * 4]; else if (d.do === 'drop') drop = true; else if (d.do === 'full') { drop = false; trade = solo = null; PARTS.forEach((p) => { s.on[p] = true; }); } else if (d.do === 'break') brk = [at, at + (d.bars || 1) * 4];
    else if (d.do === 'part' && P) { if ('on' in d) s.on[d.part] = d.on; if (d.busy) s.busy[d.part] = d.busy; if (d.level) s.level[d.part] = d.level; } else if (d.do === 'solo') solo = { part: d.part, to: at + (d.bars || 8) * 4 }; else if (d.do === 'trade') trade = { at, n: (d.bars || 4) * 4 }; else if (d.do === 'swing') s.swing = d.amount || 0; else if (d.do === 'pocket') s.pocket = d.ms || 0; else if (d.do === 'style' && d.style !== 'polka') s.style = d.style;
    else if (d.do === 'key' && d.key?.root) { s.key = d.key; chord = parseChord(d.key.root); } else if (d.do === 'tempo') { const t = d.bpm ?? bpm + d.by; if (Number.isFinite(t)) bpm = t; } else if (d.do === 'chords') { const bars = String(d.text || '').includes('|') ? d.text.split('|').map((x) => x.trim().split(/\s+/)) : String(d.text || '').split(/\s+/).map((x) => [x]); if (bars.flat().every((c) => parseChord(c))) loop = { at, bars }; } else if (d.do === 'follow') loop = null; else if (d.do === 'ending') end = at + (d.bars || 2) * 4; };
  return {
    hear(ev) { if (ev.type === 'on' && ev.p != null) { const b = Math.floor((ev.beat + 0.1) / 4); if (b !== last) { last = b; w = new Map(); } w.set(ev.p % 12, 1); if (w.size >= 3) { for (const r of w.keys()) for (const m of ['', 'm']) { const c = parseChord(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][r] + m); if (c.pcs.every((x) => w.has(x))) chord = c; } } } if (ev.type === 'chord') chord = parseChord(ev.name) || chord; },
    tell(d) { log.push(d); const at = d.at === 'now' ? now0 + 0.5 : Number.isFinite(d.at) ? d.at : Math.ceil((now0 + 0.4) / 4) * 4; q.push({ d, at }); q.sort((a, b) => a.at - b.at); },
    // ahead of the beat, a sixteenth is planned one stretch early: a note may not land before the stretch that asks for it
    plan(now, from) { const notes = [], to = s.pocket < 0 ? from + 0.25 : from; while (pos <= to) { notes.push(...this.step(pos).notes); pos += 0.25; } return { notes: notes.map((n) => ({ ...n, t: Math.max(from, n.t) })), tempo: bpm }; },
    step(from) {
      now0 = from; while (q.length && q[0].at <= from + 1e-6) { const x = q.shift(); apply(x.d, x.at); }
      const notes = [], st = ((from * 4) % 16 + 16) % 16; if (done) return { notes };
      let g = s.gain; if (build_ && from < build_[1] && from >= build_[0]) g *= 0.6 + 0.9 * (from - build_[0]) / (build_[1] - build_[0]); if (solo && from >= solo.to) solo = null;
      const yours = trade && Math.floor((from - trade.at) / trade.n) % 2 === 0, late = s.pocket * bpm / 60000;
      let ch = chord; if (loop) { const bb = loop.bars[Math.floor((from - loop.at) / 4) % loop.bars.length]; ch = parseChord(bb[Math.floor((((from - loop.at) % 4) / 4) * bb.length)]); }
      const put = (part, p, d, v) => { if (!s.on[part] || (drop && !(part === 'keys' && st === 0)) || (yours && part !== 'drums') || (yours && p !== 42)) return; const k = solo ? (solo.part === part ? 1.4 : 0.7) : 1; const sw = st % 4 === 2 ? s.swing * 0.17 : 0; notes.push({ part, p, t: from + sw + late, d, v: Math.max(0.02, Math.min(1, v * (0.35 + g) * k * (1 + 0.4 * s.level[part]))) }); };
      if (end != null && from >= end) { for (const [a, p] of [['drums', 49], ['bass', near(ch.root, 36)], ['keys', near(ch.root, 60)]]) put(a, p, 4, 0.9); done = true; return { notes }; }
      if (brk && from >= brk[0] && from < brk[1]) { if (from === brk[0]) { put('drums', 36, 0.2, 0.9); put('bass', near(ch.root, 36), 0.3, 0.9); } return { notes }; }
      const half = s.feel === 'half', dbl = s.feel === 'double', reg = s.style === 'reggae', jz = s.style === 'jazz';
      if (jz ? false : reg ? st === 8 : dbl ? st % 4 === 0 : st === 0 || st === 10) put('drums', 36, 0.2, 0.8); if (jz ? st === 12 : half || reg ? st === 8 : dbl ? st % 4 === 2 : st === 4 || st === 12) put('drums', 38, 0.2, 0.8);
      if (st % 2 === 0 ? !(s.busy.drums < 0 && st % 4) : s.busy.drums > 0) put('drums', jz ? 51 : 42, 0.1, 0.5);
      if (solo?.part === 'drums' && st % 2 === 0) put('drums', 45, 0.1, 0.8);
      const chg = loop && loop.bars.some((x) => x.length > 1) && st === 8, sb = s.busy.bass; if (jz ? st % 4 === 0 : st === 0 || chg || (st === 8 && sb >= 0) || (sb > 0 && st % 4 === 2) || (solo?.part === 'bass' && st % 2 === 0)) put('bass', near(ch.root, 38), 0.5, 0.8);
      for (const p of ['keys', 'guitar']) { const b = s.busy[p], sl = solo?.part === p; if (reg ? st % 8 === 4 : st === 0 || (st === 6 && b >= 0) || (b > 0 && st % 4 === 2) || (st === 12 && b >= 0) || (sl && st % 2 === 0)) ch.pcs.slice(0, 3).forEach((pc) => put(p, near(pc, p === 'keys' ? 62 : 55), 0.4, 0.5)); }
      return { notes };
    },
    state: () => ({ bar: Math.floor(now0 / 4), beat: now0 % 4, key: s.key, chord: chord.name, next: null, section: s.section, energy: s.gain, style: s.style, feel: s.feel, ending: end != null, done, players: Object.fromEntries(PARTS.map((p) => [p, { on: s.on[p], doing: '' }])) }),
    log: () => ({ bars: [], directions: log }),
  };
}

export function runDirections(createBrain, { seeds = [1, 2], styles = ['pop', 'funk'], only = null } = {}) {
  const rows = []; let worst = 0, broken = 0;
  for (const [name, t] of Object.entries(T)) {
    if (only && !only.some((o) => name.includes(o))) continue;
    const fails = new Map(); let got = 0, runs = 0;
    for (const style of styles) for (const seed of seeds) {
      const go = (v, tells) => simulate(createBrain, scene({ style, tells, bars: t.bars || 20, rest: v.rest || t.rest, chart: t.chart }), { seed });
      let best = null;
      for (const v of t.variants || [{}]) {
        let checks; try { const r = go(v, t.tells); worst = Math.max(worst, r.worst); broken += r.problems.length; checks = t.check(r, t.check.length > 1 ? go(v, []) : null, v); } catch (e) { checks = [[`threw: ${String(e.message).slice(0, 80)}`, false]]; }
        const sc = checks.filter((c) => c[1]).length / checks.length; if (!best || sc > best.sc) best = { sc, checks };
      }
      runs++; got += best.sc; for (const [w, ok, x] of best.checks) if (!ok) { const f = fails.get(w) || []; f.push(Number.isFinite(x) ? Math.round(x * 100) / 100 : null); fails.set(w, f); }
    }
    rows.push({ direction: name, score: Math.round(got / runs * 100) / 100, runs, fails: [...fails].map(([what, xs]) => ({ what, times: xs.length, got: xs.filter((x) => x != null) })) });
  }
  return { rows, mean: Math.round(mean(rows.map((r) => r.score)) * 1000) / 1000, whole: rows.filter((r) => r.score >= 0.999).length, worst: Math.round(worst * 100) / 100, broken };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (k, d = null) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] == null || process.argv[i + 1].startsWith('--') ? true : process.argv[i + 1]; }, list = (k, d) => (arg(k) ? String(arg(k)).split(',') : d);
  let low = 1; const json = {};
  for (const b of list('brain', ['brain'])) {
    const r = runDirections(b === 'model' ? modelBrain : await loadBrain(b), { seeds: list('seeds', ['1', '2']).map(Number), styles: list('styles', ['pop', 'funk']), only: list('only', null) });
    low = Math.min(low, r.mean); json[b] = r;
    if (arg('json')) continue;
    console.log(`\nbrain ${b}`);
    for (const x of r.rows) console.log(`${x.score.toFixed(2)}  ${x.direction.padEnd(21)}${x.fails.map((f) => `${f.what} (${f.times}/${x.runs}${f.got.length ? `: ${[...new Set(f.got)].slice(0, 3).join(', ')}` : ''})`).join('; ')}`);
    console.log(`mean ${r.mean}  whole ${r.whole}/${r.rows.length}  broken notes ${r.broken}  slowest plan ${r.worst} ms`);
  }
  if (arg('json')) console.log(JSON.stringify(json, null, 1));
  process.exit(low < Number(arg('min', 0)) ? 1 : 0);
}
