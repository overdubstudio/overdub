// The four players [core]: each writes its own bar from the same picture of the room (`X`), in nominal beats from the bar
// line; index.js swings, lays back and plays them. The picture is room() in index.js: the style, the key, how loud (level
// 0..1, tier 0..2), the bar of the eight (pos), where the player's hands usually are (habit, sixteen steps), the next
// change, each player's role and how busy they were asked to be, and `mem`, what each of them played lately.
import { cells, PIECE } from './styles.js';
import { voicePcs, voiced, near, fold, clamp, mod } from './theory.js';

const TIER = ['low', 'mid', 'high'];
const at = (t, tri, more) => ({ t, tri: tri && Math.abs(t * 3 - Math.round(t * 3)) < 1e-6 && Math.abs(t - Math.round(t)) > 1e-6, ...more });
const pickOf = (R, a) => a[Math.floor(R() * a.length) % a.length];

/* ---------------------------------------------------------------- the drummer: keeps time, listens with the right foot */
// the foot that suits the hands: the pattern that lands where the player does, off the snare
export function chooseKick(X, last) {
  const S = X.S, pool = X.tier === 2 && S.kickHigh ? S.kickHigh : S.kicks; let best = null;
  pool.forEach((row, i) => { let s = X.R() * 0.5 - (i === last ? 0.35 : 0) - Math.abs(i / Math.max(1, pool.length - 1) - (0.15 + 0.35 * X.tier)) * 0.9; const c = cells(row); if (X.mode !== 'quiet') for (const [t] of c) s += ((X.habit[Math.round(t * 4)] || 0) - 0.3) * 0.35; if (!best || s > best.s) best = { s, i, row }; });
  return best;
}
export function drumBar(X) {
  const { S, R, bar, tier, feel } = X, D = (X.slow && S.drums.slow) || S.drums, P = D[TIER[tier]], out = [], put = (piece, t, v, tri, more) => out.push(at(t, tri, { p: PIECE[piece] ?? piece, v, d: 0.12, voice: piece, ...more }));
  const jazz = X.style === 'jazz', lean = 0.62 + 0.42 * X.level;
  let kick = X.kick.split('|')[0], rows = { ...P };
  const backbeat = rows.snare ? 'snare' : 'rim';
  if (feel === 'half') { const tri = /^\S{3}(\s|$)/.test(X.kick.trim()); kick = tri ? 'X.. ..x ... ...' : X.style === 'reggae' ? 'X... .... .... ....' : bar % 2 ? 'X... .... .... ..x.' : 'X... ..x. .... ....'; rows[backbeat] = tri ? '... ... X.. ...' : '.... .... X... ....'; if (rows.hat) rows.hat = tri ? 'x.o x.o x.o x.o' : 'x.o. x.o. x.o. x.o.'; }
  if (feel === 'double' && !jazz) { kick = 'X... X... X... X...'; rows[backbeat] = '..X. ..X. ..X. ..X.'; if (rows.hat) rows.hat = 'x.x. x.x. x.x. x.x.'; }
  for (const [piece, row] of Object.entries(rows)) for (const [t, v, tri] of cells(row, bar)) {
    const soft = v < 0.42, name = piece === 'snare' && soft ? 40 : piece;
    // ghosts come and go; the backbeat never does
    if (piece === 'snare' && soft && !jazz && X.busyDrums <= 0.3 && R() < 0.22 + (X.role === 'space' ? 0.4 : 0)) continue;
    if (jazz && piece === 'snare' && R() < 0.35) continue;
    if (piece === 'hat' && soft && X.level < 0.25 && !tri) continue;
    out.push(at(t, tri, { p: PIECE[name] ?? name, v: v * lean * (piece === 'hat' || piece === 'ride' || piece === 'open' ? 0.86 : 1), d: piece === 'open' ? 0.4 : 0.12, voice: piece === 'open' ? 'hat' : piece, ghost: piece === 'snare' && soft }));
  }
  if (jazz && X.bridge) for (let i = out.length - 1; i >= 0; i--) if (out[i].voice === 'snare') out.splice(i, 1);
  if (jazz && X.bridge) put('rim', 3, 0.42 * lean); else if (jazz) { // comp with what they do on the "and"s
    if (X.mode !== 'quiet') for (const s of [6, 14, 10]) if (X.habit[s] > 0.6 && R() < 0.4 && !out.some((n) => n.t === s / 4 && n.voice === 'snare')) put('snare', s / 4, 0.4 * lean);
  } else if (rows.hat && tier < 2 && !X.slow && X.pos % 4 === 3 && !X.fill && R() < 0.55) { const h = out.find((n) => n.voice === 'hat' && Math.abs(n.t - 3.5) < 0.01); if (h) { h.p = PIECE.open; h.d = 0.4; } }
  const foot = cells(kick);
  // a push the player makes every bar gets a kick under it
  if (X.catch && !X.slow && feel === 'normal') { for (const s of X.catch) if (!foot.some(([t]) => Math.abs(t - s / 4) < 0.3) && !out.some((n) => n.voice === 'snare' && !n.ghost && Math.abs(n.t - s / 4) < 0.3)) { foot.push([s / 4, 0.6, false]); break; } }
  if (X.pos % 2 === 1 && feel === 'normal' && !X.fill && tier > 0 && !jazz && X.style !== 'reggae' && R() < 0.45) { const i = foot.findIndex(([t]) => t > 2.9); if (i >= 0) foot.splice(i, 1); else foot.push(foot[0][2] || X.slow || X.S.bass === 'boogie' ? [3 + 2 / 3, 0.6, true] : [3.5, 0.62, false]); }
  for (const [t, v, tri] of foot) put('kick', t, v * lean, tri);
  if (X.busyDrums < -0.3) { let k = 0; for (let i = out.length - 1; i >= 0; i--) { const n = out[i]; if (n.ghost || (n.voice === 'kick' && n.t % 1) || ((n.voice === 'hat' || n.voice === 'ride') && (n.t % 1 > 0.01 || k++ % 2))) out.splice(i, 1); } }
  if (X.busyDrums > 0.3 && !X.fill) { const tri = S.swing[1] > 0.6; for (const t of tri ? [1 + 2 / 3, 3 + 2 / 3] : [1.5, 2.5, 3.5]) if (!out.some((n) => n.voice === 'kick' && Math.abs(n.t - t) < 0.3)) put('kick', t, 0.55 * lean, tri); for (const t of tri ? [1 / 3, 2 / 3, 1 + 2 / 3, 2 + 1 / 3, 2 + 2 / 3, 3 + 2 / 3] : [0.25, 0.75, 1.75, 2.25, 2.75, 3.75]) if (!out.some((n) => Math.abs(n.t - t) < 0.05 && n.p !== 42)) out.push(at(t, tri, { p: 40, v: 0.26 * lean, d: 0.1, voice: 'snare', ghost: true })); for (const t of tri ? [1 / 3, 2 / 3, 4 / 3, 5 / 3] : [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75]) if (!out.some((n) => Math.abs(n.t - t) < 0.05 && (n.voice === 'hat' || n.voice === 'ride'))) out.push(at(t, tri, { p: rows.ride ? 51 : 42, v: 0.34 * lean, d: 0.1, voice: 'hat' })); }
  if (X.bridge && !jazz) for (const n of out) { if (n.p === 38) { n.p = PIECE.rim; n.v *= 0.8; } else if (n.p === 42 && X.style !== 'lofi') n.p = PIECE.ride; }
  if (X.fill) addFill(X, out);
  if (X.crash) { const i = out.findIndex((n) => (n.voice === 'hat' || n.voice === 'ride') && n.t < 0.01); if (i >= 0) out.splice(i, 1); put('crash', 0, 0.62 + 0.3 * X.level); if (!out.some((n) => n.voice === 'kick' && n.t < 0.01)) put('kick', 0, 0.85 * lean); }
  return tidy(out);
}
// fills: { beats: 1 | 2 | 4 }, written at the end of the bar over everything but the foot
function addFill(X, out, text = null) {
  const { S, R } = X, beats = X.fill, pool = S.fills[beats] || S.fills[1], row = text || pickOf(R, pool.length > 1 ? pool.filter((x) => x !== X.mem?.fill) : pool), from = 4 - beats, lean = 0.6 + 0.4 * X.level;
  if (X.mem) X.mem.fill = row; const small = X.style === 'lofi' ? 0.44 : 1; let left = small < 1 ? 3 : 99;
  if (!/^kick/.test(row)) for (let i = out.length - 1; i >= 0; i--) if (out[i].t >= from - 0.01 && out[i].voice !== 'kick' && out[i].voice !== 'pedal') out.splice(i, 1);
  for (const part of row.split('/')) { const m = /^\s*(\w+)\s+(.*)$/.exec(part); for (const [t, v, tri] of cells(m[2])) { if (m[1] === 'kick' && out.some((n) => n.voice === 'kick' && Math.abs(n.t - from - t) < 0.05)) continue; if (left-- <= 0) continue; const ghost = m[1] === 'snare' && v < 0.42; out.push(at(from + t, tri, { p: ghost ? 40 : PIECE[m[1]], v: Math.min(small, v * lean * (0.86 + 0.14 * (t / beats))), d: 0.15, voice: m[1] === 'kick' ? 'kick' : 'fill' })); } }
}
// two hands: at most two pieces struck at once (feet aside), and never the same piece twice
export function tidy(out) {
  const by = new Map(); for (const n of out.sort((a, b) => a.t - b.t || b.v - a.v)) { const k = Math.round(n.t * 48); if (!by.has(k)) by.set(k, []); const g = by.get(k), hand = n.p !== 36 && n.p !== 44; if (g.some((x) => x.p === n.p || ((x.p === 38 && n.p === 40) || (x.p === 40 && n.p === 38)))) continue; if (hand && g.filter((x) => x.p !== 36 && x.p !== 44).length >= 2) continue; g.push(n); }
  return [...by.values()].flat().sort((a, b) => a.t - b.t);
}

/* ---------------------------------------------------------------- the bass player: patient, on the foot, thinks ahead */
const DEG = { R: (c) => 0, 3: (c, X) => (X.blue ? 3 : c.third ?? c.sus ?? 7), 5: (c) => c.fifth, 6: (c) => 9, 7: (c) => c.sev ?? (c.third == null ? 12 : null), 8: () => 12 };
const S_WALK = new Set(['jazz']);
export function bassPitch(deg, ch, X) {
  const lo = X.style === 'reggae' ? 29 : 28, root = near(ch.bass ?? ch.root, 34), base = root < lo ? root + 12 : root > 39 ? root - 12 : root;
  // a walking line takes the root nearest where it is
  if (S_WALK.has(X.style) && X.last != null && (deg === 'R' || deg === '8')) { const n = near(ch.bass ?? ch.root, clamp(X.last, 31, 43)); return n < 28 ? n + 12 : n > 44 ? n - 12 : n; }
  if (deg === 'R') return base;
  const r = fold(near(ch.root, base), lo, 40);
  let iv = DEG[deg] ? DEG[deg](ch, X) : 0; if (iv == null) iv = S_WALK.has(X.style) ? 9 : X.K.set.has((ch.root + 10) % 12) || X.K.blues ? 10 : 12;
  if (deg === '6' && !X.K.set.has((ch.root + 9) % 12)) iv = X.K.set.has((ch.root + 10) % 12) ? 10 : 7;
  if (deg === '4' ) iv = 5;
  let p = r + iv; if (S_WALK.has(X.style) && X.last != null) { p = near(p % 12, clamp(X.last, 33, 44)); if (p === X.last) p = near((ch.root + (deg === '5' ? (ch.third ?? 7) : 7)) % 12, X.last); if (p > 45) p -= 12; } if (p > 50) p -= 12; if (p < 28) p += 12; return p;
}
// a note that leads to the next root: a step below or above, in the key when it can be, chromatic when the style likes it
export function leadTo(next, from, X) {
  const goal = bassPitch('R', next, X), up = from <= goal, chrom = ['jazz', 'blues', 'funk', 'neosoul'].includes(X.style), d = chrom && X.R() < 0.55 ? 1 : X.K.set.has(mod(goal + (up ? -2 : 2), 12)) ? 2 : 1;
  let p = goal + (up ? -d : d); if (p < 24) p = goal + d; return p;
}
// The same bar for the same chord twice in eight is a loop: keep the front of it, find another way out of the end. (Not in
// reggae, where the line that comes round the same is the tune.)
function freshTail(X, out) {
  const log = (X.mem.bass ||= []), id = X.chord.root + '|' + X.chord.third, sig = () => out.map((n) => Math.round(n.t * 12) + n.deg).join(' '), old = new Set(log.filter((x) => x.id === id && X.bar - x.bar < 8 && x.bar !== X.bar).map((x) => x.sig));
  const tri = X.S.swing[1] > 0.6 && X.S.bass === 'boogie', up = tri ? 3 + 2 / 3 : X.S.swing[0] === 16 ? 3.75 : 3.5, soft = X.style === 'lofi' || X.role === 'space';
  for (let k = 0; k < 7 && old.has(sig()); k++) {
    const tail = out.filter((n) => n.t >= 2 && n.deg !== 'lead'), n = tail[Math.floor(X.R() * tail.length)], way = Math.floor(X.R() * (soft ? 2 : 4));
    if (way === 0 && n) n.deg = ['5', '8', 'R', '3', '7'].filter((d) => d !== n.deg && (d !== '7' || X.S.rich))[Math.floor(X.R() * 4) % 4] || '5';
    else if (way === 1 && n && tail.length > 1 && n.t % 1) out.splice(out.indexOf(n), 1);
    else if (!out.some((x) => Math.abs(x.t - (way === 2 ? up : 2.5)) < 0.2)) out.push(at(way === 2 ? up : 2.5, tri, { deg: way === 2 ? ['5', '8'][k % 2] : 'R', d: 0.3, v: 0.56 * (0.68 + 0.34 * X.level), voice: 'bass' }));
    else if (n) n.deg = n.deg === '5' ? '8' : '5';
    out.sort((a, b) => a.t - b.t);
  }
  log.push({ bar: X.bar, id, sig: sig() }); if (log.length > 24) log.shift(); return out;
}
// Chords the same way: a rhythm may repeat once, then it moves.
function freshComp(X, who, out) {
  const m = (X.mem[who] ||= []), sig = () => out.map((n) => Math.round(n.t * 12)).join(' '), hits = out.filter((n) => n.d < 3);
  if (hits.length > 1 && m.length > 1 && m[m.length - 1] === sig() && m[m.length - 2] === sig()) {
    const l = hits[hits.length - 1], way = Math.floor(X.R() * 3), step = X.S.swing[0] === 16 ? 0.25 : 0.5;
    if (way === 0 && hits.length > 2) out.splice(out.indexOf(l), 1); else if (way === 1 && l.t + 0.5 < 3.8 && !out.some((x) => Math.abs(x.t - l.t - 0.5) < 0.05)) l.t += 0.5; else if (l.t < 3.2) out.push({ ...l, t: 3.5, d: 0.35, v: l.v * 0.85, tri: false }); else if (l.t - step > 0.3 && !out.some((x) => x !== l && Math.abs(x.t - l.t + step) < 0.2)) l.t -= step;
  }
  m.push(sig()); if (m.length > 4) m.shift(); return out.sort((a, b) => a.t - b.t);
}
export function bassBar(X) {
  const { S, R, tier } = X, out = [], put = (t, deg, d, v, tri) => out.push(at(t, tri, { deg, d, v: v * (0.68 + 0.34 * X.level), voice: 'bass' }));
  const foot = X.foot.filter((n) => n.v > 0).map((n) => ({ t: n.t, tri: n.tri })), H = X.hook, sparse = X.busyBass < -0.3 || X.role === 'space', change = X.next && X.next.beat - X.t0 <= 4 && X.next.beat > X.t0 ? X.next : null, lead = change && change.beat === X.t0 + 4 && change.conf >= 0.5;
  const tidyBass = () => {
    if (S.bass !== 'walk' && S.bass !== 'dub' && !X.pedal) freshTail(X, out); out.sort((a, b) => a.t - b.t || (b.deg === 'lead') - (a.deg === 'lead')); for (let i = out.length - 1; i > 0; i--) if (out[i].t - out[i - 1].t < 0.1) out.splice(i, 1); return out; };
  if (X.feel === 'half' || sparse || X.pedal) { put(0, 'R', X.feel === 'half' ? 2.2 : 1.7, 0.85); for (const f of foot) if (f.t > 0.4 && !sparse) put(f.t, f.t < 2 ? 'R' : '5', 0.5, 0.7, f.tri); if (sparse && !X.pedal) put(2.5, X.bar % 2 ? '5' : 'R', 1.2, 0.68); if (lead && !X.pedal) put(3.5, 'lead', 0.45, 0.7); return tidyBass(); }
  switch (S.bass) {
    case 'walk': {
      if (tier === 0 && !(X.busyBass > 0.3)) { put(0, 'R', 1.7, 0.8); put(2, lead ? '5' : X.bar % 2 ? '3' : '5', 1.6, 0.74); if (lead && R() < 0.5) { out[1].d = 1.3; put(3.5, 'lead', 0.45, 0.62); } break; }
      const lines = [['R', '3', '5', 'lead'], ['R', '5', '3', 'lead'], ['R', '7', '5', 'lead'], ['R', 's2', '3', 'lead'], ['8', '7', '5', 'lead'], ['R', '3', '5', 'lead']];
      let L = lines[Math.floor(R() * lines.length)]; if (L === X.mem.walk) L = lines[(lines.indexOf(L) + 1) % lines.length]; X.mem.walk = L;
      L.forEach((d, i) => put(i, d, 0.92, [0.84, 0.74, 0.8, 0.76][i])); if (R() < 0.25) put(R() < 0.5 ? 1.5 : 3.5, 'R', 0.3, 0.5); break;
    }
    case 'boogie': {
      if (X.slow) { put(0, 'R', 0.95, 0.88); if (tier > 0) put(2 / 3 + 0, 'R', 0.3, 0.55, true); put(1, X.bar % 2 ? '3' : '5', 0.9, 0.72); put(2, tier > 0 ? '6' : 'R', 0.9, 0.8); if (tier > 0 && X.bar % 2 === 0) put(2 + 2 / 3, '7', 0.3, 0.6, true); put(3, lead ? '5' : tier ? '7' : '5', lead ? 0.6 : 0.9, 0.74); if (lead) put(3 + 2 / 3, 'lead', 0.32, 0.66, true); break; }
      if (tier === 0) { ['R', '3', '5', lead ? 'lead' : '6'].forEach((d, i) => put(i, d, 0.85, i % 2 ? 0.7 : 0.82)); break; }
      const L = X.bar % 2 ? ['R', '3', '5', '6', '7', '6', '5', '3'] : ['R', 'R', '3', '3', '5', '5', '6', '5']; L.forEach((d, i) => { if (i % 2 && tier < 2 && i !== 7 && i !== 3) return; put(i / 2, i === 7 && lead ? 'lead' : d, i % 2 ? 0.32 : 0.5, i % 2 ? 0.62 : 0.84); }); break;
    }
    case 'dub': {
      const L = [[[0, 'R', 0.9], [1.5, '5', 0.4], [2, '8', 0.4], [2.5, '5', 0.9]], [[0, 'R', 0.45], [0.5, 'R', 0.4], [1.5, '3', 0.4], [2, '5', 1.2]], [[0.5, 'R', 0.4], [1, '3', 0.4], [1.5, '5', 0.4], [2, 'R', 1.3]]][H.i % 3];
      for (const [t, d, l] of L) put(t, d, l, t === 0 || t === 2 ? 0.86 : 0.72); if (X.bar % 2 && lead) put(3.5, 'lead', 0.4, 0.64); else if (X.bar % 2 && tier) put(3.5, '5', 0.35, 0.6); break;
    }
    case 'eighths': {
      if (tier === 0) { put(0, 'R', 1.8, 0.8); for (const f of foot) if (f.t >= 2) put(f.t, f.t === 2 ? 'R' : '5', 0.9, 0.7); if (lead) put(3.5, 'lead', 0.42, 0.62); break; }
      for (let i = 0; i < 8; i++) { const on = foot.some((f) => Math.abs(f.t - i / 2) < 0.05); if (tier === 1 && !on && i % 2 && R() < 0.4) continue; put(i / 2, i === 7 && lead ? 'lead' : i === 6 && X.pos % 4 === 3 ? '5' : i === 5 && X.bar % 4 === 1 ? '8' : 'R', tier === 2 ? 0.44 : 0.4, on ? 0.88 : 0.7); } break;
    }
    case 'pop': {
      put(0, 'R', 1.3, 0.85); for (const f of foot) if (f.t > 0.1 && f.t < 3.9) put(f.t, f.t < 1.9 ? 'R' : f.t > 2.9 ? '5' : H.tones[1], 0.8, 0.76); if (tier === 2) for (const t of [0.5, 1, 2.5, 3]) if (!out.some((n) => Math.abs(n.t - t) < 0.2)) put(t, 'R', 0.42, 0.62);
      if (lead && !out.some((n) => n.t > 3.4)) put(3.5, 'lead', 0.42, 0.66); break;
    }
    case 'soul': {
      put(0, 'R', 1.2, 0.84); let k = 0; for (const f of foot) if (f.t > 0.1) put(f.t, H.tones[1 + (k++ % 3)], f.t < 2 ? 0.6 : 0.8, 0.74);
      if (tier > 0 && X.bar % 2 === 1 && R() < 0.7) put(3.25, '5', 0.22, 0.52); if (lead && tier > 0 && !out.some((n) => n.t > 3.4)) put(3.75, 'lead', 0.22, 0.64); else if (tier > 0 && X.bar % 4 === 1 && !out.some((n) => n.t > 3.4)) put(3.5, '8', 0.3, 0.6); break;
    }
    default: {   // funk: the one is long, the rest is short and dances with the foot
      put(0, 'R', tier ? 0.6 : 1.2, 0.95); let k = 0; for (const f of foot) if (f.t > 0.1) put(f.t, H.tones[1 + (k++ % 3)], 0.25, 0.8);
      if (tier > 0) { if (X.bar % 2 && !out.some((n) => Math.abs(n.t - 1.75) < 0.2)) put(1.75, 'R', 0.15, 0.45); if (X.bar % 2) { put(3.25, H.tones[2], 0.2, 0.66); if (!out.some((n) => n.t > 3.4)) put(3.5, H.tones[2] === '7' ? '5' : '7', 0.22, 0.66); } }
      if (tier === 2 && X.bar % 2 === 0 && !out.some((n) => Math.abs(n.t - 3) < 0.2)) put(3, '8', 0.2, 0.7); if (lead && !out.some((n) => n.t > 3.6)) put(3.75, 'lead', 0.2, 0.74);
    }
  }
  if (X.busyBass > 0.3) for (const t of [1.5, 3]) if (!out.some((n) => Math.abs(n.t - t) < 0.2)) put(t, '8', 0.25, 0.68);
  return tidyBass();
}

/* ---------------------------------------------------------------- keys and guitar: chords */
const RICH = (S) => S.rich;
export function keysHit(ch, X, n, prev) {
  // over a low player, under a high one: never in their register
  const reg = X.mode === 'quiet' ? null : X.register, lo = reg == null ? 55 : reg >= 71 ? 52 : reg < 58 ? 58 : 64, hi = Math.min(X.style === 'lofi' ? 74 : 79, lo + (reg != null && reg >= 71 ? 17 : 19) + (X.visit ? 2 : -1)); if (X.mode === 'chords' && n > 3) n = 3;
  const v = voiced(voicePcs(ch, X.K, { rich: RICH(X.S), n: Math.max(3, n) }), [lo, hi], prev, hi - 3); return n === 2 ? v.slice(0, 2) : v;
}
export function guitarHit(ch, X, n, prev, kind) {
  if (kind === 'power') { const r = near(ch.root, 45), p = r < 40 ? r + 12 : r; return ch.fifth === 7 ? [p, p + 7, p + 12] : [p, p + 12]; }
  const range = kind === 'skank' ? [60, 76] : kind === 'chank' ? [62, 77] : kind === 'double' ? [59, 76] : [52, 70];
  let pcs = voicePcs(ch, X.K, { rich: RICH(X.S), n: Math.max(n, 3) }); if (pcs.length > 2 && kind !== 'arp') pcs = pcs.filter((x) => x !== ch.root);   // the root is the bass player's
  const v = voiced(pcs, range, prev, range[1] - 2); return n === 2 ? v.slice(-2) : v;
}
// keys: a rhythm kept for eight bars, moved out of the way of the player's hands
export function keysBar(X) {
  const { S, tier } = X, role = X.keysRole, out = []; if (role === 'out' || (X.busyKeys < -0.3 && X.bar % 2 && !X.pedal)) return out;
  const put = (t, d, v, n, kind = 'chord') => out.push(at(t, false, { d, v: v * (0.66 + 0.42 * X.level), n, kind, voice: 'keys' }));
  const nn = S.rich ? 4 : 3, change = X.next && X.next.beat > X.t0 && X.next.beat < X.t0 + 4 ? X.next.beat - X.t0 : null;
  // the organ bubble: soft and short on every "and", under the skank
  if (X.style === 'reggae' && role !== 'comp' && !X.pedal) { for (const t of tier === 0 ? [1.5, 3.5] : [0.5, 1.5, 2.5, 3.5]) put(t, 0.22, t % 2 === 1.5 ? 0.46 : 0.4, tier === 2 ? 3 : 2); return out; }
  // a strummer has the one: the keys come in just behind them, where the hands are open
  const behind = X.mode === 'chords' && !(S.gtr === 'power' && tier === 2) && !X.pedal && X.habit[0] > 0.6 ? [0.5, 1, 1.5, 0.75].filter((t) => S.swing[0] === 16 || t !== 0.75).find((t) => X.habit[Math.round(t * 4)] < 0.4) ?? 0 : 0;
  if (role === 'pad' && X.busyKeys <= 0.3) { put(behind, (change ?? 3.85) - behind, 0.5, Math.min(nn, 3)); if (change != null) put(change, 4 - change - 0.1, 0.48, Math.min(nn, 3)); return out; }
  let pat = X.keysPat[X.bar % X.keysPat.length].map((c) => c.slice());
  // sharing a register with a strummer: short chords go where their hands aren't
  if (X.mode === 'chords' && X.style !== 'reggae') pat = pat.map(([t, d, v]) => { if (t === 0 || d > 1.3) return [t, d, v]; const free = [t, t + 0.5, t - 0.5, t + 0.25, t - 0.25].filter((x) => x > 0.2 && x < 3.9 && (S.swing[0] === 16 || x % 0.5 === 0)); free.sort((a, b) => X.habit[Math.round(a * 4)] - X.habit[Math.round(b * 4)]); return X.habit[Math.round(t * 4)] - X.habit[Math.round(free[0] * 4)] > 0.35 ? [free[0], Math.min(d, 0.45), v] : [t, d, v]; });
  if (X.busyKeys > 0.3) for (const t of [0.5, 1.5, 2.5, 3.5]) if (!pat.some(([x]) => Math.abs(x - t) < 0.3)) pat.push([t, 0.3, 0.52]); if (X.busyKeys < -0.3) pat = pat.slice(0, 1);
  if (role === 'thin' && X.busyKeys <= 0.3) pat = pat.slice(0, Math.max(1, Math.ceil(pat.length / 2)));
  if (behind) pat = pat.map(([t, d, v]) => (t === 0 ? [behind, Math.max(0.3, d - behind), v] : [t, d, v])).filter((c, i, a) => a.findIndex((x) => Math.abs(x[0] - c[0]) < 0.3) === i);
  pat.sort((a, b) => a[0] - b[0]); const seen = new Set(); for (const [t, d, v] of pat) { if (seen.has(t)) continue; seen.add(t); put(t, change != null && t < change ? Math.min(d, change - t) : d, v, nn); }
  if (change != null && ![...seen].some((t) => Math.abs(t - change) < 0.3)) put(change, Math.min(1.2, 4 - change), 0.58, nn);
  return freshComp(X, 'keys', out.sort((a, b) => a.t - b.t));
}
export const picking = (X) => X.S.gtr === 'skank' && X.mode === 'chords' && X.habit[4] > 0.6 && X.habit[12] > 0.6 && X.habit[0] < 0.4;
// guitar: out, a colour (one long note), or its part in the groove
export function guitarBar(X) {
  const { S, tier } = X, role = X.gtrRole, out = []; if (role === 'out') return out;
  const put = (t, d, v, n, kind, more) => out.push(at(t, false, { d, v: v * (0.66 + 0.42 * X.level), n, kind, voice: 'guitar', ...more }));
  if (role === 'colour') {   // a slow line of its own over the changes: a long note a bar, moving by step, and a bar of rest to breathe in
    const k = X.pos % 4; if (k === 3 || (tier === 0 && k === 2)) return out; const c = X.next && X.next.beat > X.t0 && X.next.beat < X.t0 + 4 ? X.next.beat - X.t0 : null;
    if (c != null) put(c, 3.8 - c, 0.44, 1, 'guide'); else if (k === 0) put(1, 2.9, 0.44, 1, 'guide'); else if (k === 1) { put(0, 2.4, 0.42, 1, 'guide'); put(2.5, 1.4, 0.42, 1, 'guide', { walk: true }); } else put(0, 3.4, 0.46, 1, 'guide'); return out;
  }
  switch (S.gtr) {
    case 'chank': { const H = [[0.5, 1.25, 2.25, 3.5], [0.25, 1.5, 2.25, 3.25], [1.25, 1.5, 3.25]][X.gtrPat % 3].filter((t) => X.mode !== 'chords' || X.habit[Math.round(t * 4)] < 0.6); (H.length ? H : [1.25, 3.25]).forEach((t, i) => put(t, 0.12, i % 2 ? 0.48 : 0.62, 3, 'chank')); break; }
    case 'skank': {
      // the player is the skank already: mute the strings and double the bass line an octave up, clear of their chops
      if (picking(X) && X.line?.length) { for (const n of X.line) if (n.deg && n.deg !== 'lead' && n.t % 2 !== 1) put(n.t, Math.min(n.d, 0.28), n.t === 2 ? 0.5 : 0.44, 1, 'arp', { deg: n.deg }); if (out.length) break; }
      if (picking(X)) { (X.bar % 2 ? [[0.5, 0], [1.5, 2], [2, 1], [3.5, 0]] : [[0.5, 0], [1.5, 1], [2, 2]]).forEach(([t, i]) => put(t, 0.28, t === 2 ? 0.5 : 0.44, 1, 'arp', { idx: i })); break; }
      const L = tier === 2 && X.gtrPat % 2 ? [0.5, 1.5, 2.5, 3.5] : [1, 3]; L.forEach((t) => put(t, 0.18, 0.62, 3, 'skank')); break; }
    case 'power': { if (tier < 2) { put(0, 3.6, 0.52, 3, 'power'); if (X.bar % 2) put(3.5, 0.4, 0.44, 3, 'power'); } else for (const [t, d, v] of X.gtrPat % 2 ? [[0, 1.4, 0.78], [1.5, 1.4, 0.7], [3, 0.45, 0.72], [3.5, 0.4, 0.62]] : [[0, 0.9, 0.78], [1, 0.45, 0.6], [1.5, 0.95, 0.72], [2.5, 0.45, 0.6], [3, 0.9, 0.7]]) put(t, d, v, 3, 'power'); break; }
    case 'arp': { const n = tier === 2 ? 8 : 6, order = [[0, 2, 1, 3, 2, 1, 3, 2], [0, 1, 2, 3, 2, 3, 1, 2]][X.gtrPat % 2]; for (let i = 0; i < 8; i++) { if (n === 6 && (i === 3 || i === 7)) continue; put(i / 2, 0.7, i % 2 ? 0.42 : 0.52, 1, 'arp', { idx: order[i] }); } break; }
    default: { const L = X.slow ? [[2.5, 0.3, 0.46], [3, 0.8, 0.52]] : X.gtrPat % 2 ? [[1.5, 0.35, 0.5], [2, 0.9, 0.55]] : [[2.5, 0.35, 0.5], [3.5, 0.4, 0.46]]; if (X.bar % 2 || tier === 2) for (const [t, d, v] of L) put(t, d, v, 2, 'double'); else put(L[0][0], 0.9, 0.44, 2, 'double'); }
  }
  return S.gtr === 'skank' ? out : freshComp(X, 'guitar', out);
}
