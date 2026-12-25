// The four players [core]: given one sixteenth and what the bandleader (index.js) has decided about the bar, each says
// what it plays there. Rows are in styles.js. A player never looks past what the band knows: a note is only as long as
// the chord is sure, and an unsure downbeat is left to whoever is leading.
import { voice } from '../../../arrange.js';
import { SCALES } from '../../../music.js';

const mod = (x, n) => ((x % n) + n) % n, clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const VEL = { X: 0.94, x: 0.72, o: 0.48, g: 0.23 };
export const PIECE = { k: 36, s: 38, x: 37, h: 42, o: 46, r: 51, b: 53, p: 44, t: 41, m1: 48, m2: 45, m: 54, y: 70, c: 39, C: 49 };

// The hits of a row that fall in the sixteenth starting at S. `per`: beats the row's one bar lasts; k: how fast it is read.
export function cells(row, S, t0, bar, bpb, { k = 1, span = 4 } = {}) {
  if (!row) return []; const segs = row.split('|'), out = [];
  let x = (S - t0) * k, b = bar; if (k === 2) { b = bar * 2 + Math.floor(x / bpb + 1e-6); x = mod(x, bpb); } else if (k === 0.5) { b = Math.floor(bar / 2); x += mod(bar, 2) * bpb / 2; }
  const seg = segs[mod(b, segs.length)], c = span / seg.length, w = 0.25 * k;
  for (let i = Math.ceil(x / c - 1e-6); i * c < x + w - 1e-6; i++) {
    const ch = seg[mod(i, seg.length)]; if (!ch || ch === '.' || ch === '-') continue;
    let n = 1; while (seg[mod(i, seg.length) + n] === '-') n++;
    out.push({ ch, at: S + (i * c - x) / k, d: n * c / k, i, first: i === 0, tri: seg.length % 3 === 0 });
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------ drums */
export function drums(C) {
  const { S, t0, bar, bpb, G, P, T, tier, lvl, R, hit, feelK, busyDrums: bz } = C, M = C.M.drums, q = [], beat = S - t0, put = (piece, at, v, tri) => q.push({ piece, at, v, tri });
  if (P.stop) {   // the player stopped: keep the time in one hand, and set up the way back in
    if (P.pick && beat >= bpb - 1) for (const c of cells('g.xx', S, t0 + bpb - 1, 0, bpb, { span: 1 })) put('s', c.at, VEL[c.ch] * 0.9);
    else if (beat % 1 === 0) put('p', S, 0.4);
    return emit(q, C);
  }
  if (P.roll) {   // a build: quarters, eighths, sixteenths, all the way up
    const u = (S - P.roll.from) / (P.roll.to - P.roll.from), left = P.roll.to - S, every = u < 0.4 ? 1 : left > 2 ? 0.5 : 0.25;
    if (S % every < 1e-6) put('s', S, 0.3 + 0.55 * u + (S % 1 === 0 ? 0.08 : 0)); if (S % 1 === 0) put('k', S, 0.55 + 0.35 * u); if (S % 0.5 === 0 && every !== 0.25) put(u > 0.5 ? 't' : 'h', S, 0.35 + 0.35 * u);
    return emit(q, C);
  }
  if (P.drop) { if (beat % 1 === 0) put(beat % 2 ? 'p' : 'h', S, 0.3); return emit(q, C); }
  if (C.out === 'drums' && beat % 2 === 0 && bpb === 4) {   // a drum solo is made of what they know: the groove, answered by longer and longer fills
    const u = (bar - (M.from ??= bar)) % 8, long = beat === 0 ? u % 4 === 3 || u > 5 : u % 2 === 1 || u > 3, L = T.fills[2], F4 = T.fills[4];
    if (beat === 0 && long && u % 2) M.run = { at: S, len: 4, rows: F4[Math.floor(R() * F4.length)] }; else if (long && !(M.run && S < M.run.at + M.run.len)) M.run = { at: S, len: 2, rows: L[Math.floor(R() * L.length)] };
  }
  if (C.out !== 'drums') M.from = M.run = null; else if (M.run && S < M.run.at + M.run.len) {
    for (const k of Object.keys(M.run.rows)) for (const c of cells(M.run.rows[k], S, M.run.at, 0, M.run.len, { span: M.run.len })) put(k, c.at, Math.min(1, VEL[c.ch] * 1.1), c.tri);
    if (!M.run.rows.k && beat % 1 === 0) put('k', S, 0.6); if (beat % 2 === 1) put('p', S, 0.4); if (S === M.run.at && M.ran === S) put('C', S, 0.8); M.ran = M.run.at + M.run.len; return emit(q, C);
  }
  const inFill = P.fill && S >= P.fill.at - 1e-6;
  if (!inFill) for (const k of Object.keys(G)) {
    if (k === 'bass' || k === 'lo' || k === 'hi') continue;
    for (const c of cells(G[k], S, t0, bar - P.base, bpb, { k: feelK })) {
      let v = VEL[c.ch]; if (v < 0.3 && (R() < 0.12 || C.busy > 3)) continue;
      if (k === 'k' && c.i > 0 && P.skipKick?.has(Math.round(c.at * 4))) continue;
      // told to simplify: the bones of the same groove; told to do more: the same groove with the gaps filled
      if (bz < -0.2 && (v < 0.3 || ('kpo'.includes(k) && (c.at - t0) % 1 > 0.01 && (bz < -0.5 || v < 0.6)) || ('hry'.includes(k) && (c.at - t0) % (bz < -0.5 ? 1 : 0.5) > 0.01))) continue;
      put(k, c.at, v, c.tri);
    }
  }
  if (!inFill && bz > 0.2) {
    const at = C.tri ? (beat % 1 === 0.25 ? S + 1 / 12 : null) : beat % 0.5 ? S : null, on = Math.round(beat * 4), cym = G.r ? 'r' : G.y ? 'y' : 'h';
    if (at != null && on % 4 === 3 && !C.tri && !q.some((x) => 'skx'.includes(x.piece)) && R() < 0.8 * bz) put(R() < 0.6 ? 's' : 'k', at, 0.29); else if (at != null && !q.some((x) => x.piece !== 'k')) { if (R() < 0.35 + 0.5 * bz) put(on % 4 === 3 || C.tri ? 's' : cym, at, 0.27, C.tri); else if (R() < bz * 0.5) put('k', at, 0.5, C.tri); }
    if (C.tri && beat % 1 === 0.5 && !q.length && R() < 0.4 + 0.5 * bz) put(R() < 0.5 ? 's' : 'k', S + 1 / 6, 0.4, true);
  }
  if (inFill) { for (const k of Object.keys(P.fill.rows)) for (const c of cells(P.fill.rows[k], S, P.fill.at, 0, P.fill.len, { span: P.fill.len })) put(k, c.at, VEL[c.ch] * (0.72 + 0.28 * (S - P.fill.at + 0.5) / P.fill.len) * P.fill.v, c.tri); if (!P.fill.rows.k && beat % 1 === 0 && P.fill.len > 1) put('k', S, 0.5); if (P.fill.len > 1 && beat % 1 === 0 && !P.fill.rows.k) put('p', S, 0.35); }
  // the player's own repeated accents: put a foot under them
  else if (P.lock?.has(Math.round(beat * 4)) && !q.some((x) => x.piece === 'k')) put('k', S, 0.62);
  // the turn of a phrase, small: an open hat or a pushed kick instead of a fill
  if (P.turn === 'open' && beat === bpb - 0.5 && !inFill && !C.tri) { for (let i = q.length - 1; i >= 0; i--) if (q[i].piece === 'h') q.splice(i, 1); put('o', S, 0.6); }
  if (P.turn === 'kick' && beat === bpb - 0.5 && !inFill && !q.some((x) => x.piece === 'k')) put('k', S, 0.6);
  if (C.H.push && beat === bpb - 0.5 && !inFill && !q.some((x) => x.piece === 'k')) put('k', S, 0.8);
  if (P.crash != null && Math.abs(S - P.crash) < 1e-6) { for (let i = q.length - 1; i >= 0; i--) if ('hrbo'.includes(q[i].piece)) q.splice(i, 1); put('C', S, tier > 1 ? 0.9 : 0.62); if (!q.some((x) => x.piece === 'k')) put('k', S, 0.9); }
  return emit(q, C);
  function emit(list, X) {
    // two hands: the loudest claims on them win
    const RANK = { s: 0, x: 0, C: 1, t: 2, m1: 2, m2: 2, o: 3, b: 4, r: 4, h: 5, c: 6, m: 7, y: 6 }, by = new Map();
    for (const n of list) { const k = Math.round(n.at * 24); if (!by.has(k)) by.set(k, []); const g = by.get(k); if (!g.some((x) => x.piece === n.piece)) g.push(n); }
    for (const g of by.values()) {
      const feet = g.filter((n) => 'kp'.includes(n.piece)), hands = g.filter((n) => !'kp'.includes(n.piece)).sort((a, b) => RANK[a.piece] - RANK[b.piece] || b.v - a.v).slice(0, 2);
      for (const n of [...feet, ...hands]) {
        const soft = n.v < 0.3, quiet = n.piece === 'x' ? 0.8 : 1; let v = n.v * quiet * (soft ? 0.8 + 0.35 * lvl : 0.5 + 0.55 * lvl);
        hit('drums', PIECE[n.piece], n.at, n.piece === 'C' ? 2 : n.piece === 'o' ? 0.35 : 0.12, v, { lay: n.piece, tri: n.tri });
      }
    }
  }
}

/* ------------------------------------------------------------------------------------------------ bass */
const lowOf = (pc) => 28 + mod(pc - 28, 12);
const seventh = (ch, keyPcs) => { for (const i of [10, 11, 9]) if (ch.pcs.includes((ch.root + i) % 12)) return i; return keyPcs.has((ch.root + 10) % 12) && !keyPcs.has((ch.root + 11) % 12) ? 10 : keyPcs.has((ch.root + 9) % 12) ? 9 : 7; };
const third = (ch) => (ch.pcs.includes((ch.root + 3) % 12) && !ch.pcs.includes((ch.root + 4) % 12) ? 3 : ch.pcs.includes((ch.root + 4) % 12) ? 4 : ch.pcs.includes((ch.root + 5) % 12) ? 5 : 7);
const fifth = (ch) => (ch.pcs.includes((ch.root + 7) % 12) ? 7 : ch.pcs.includes((ch.root + 6) % 12) ? 6 : ch.pcs.includes((ch.root + 8) % 12) ? 8 : 7);
function approach(from, target, key, R, jazz) {   // a step into the next root, by the shorter road
  let t = lowOf(target); if (from - t > 7) t += 12; if (t > 46) t -= 12; const opts = [];
  for (const d of [-2, -1, 1, 2]) { const p = t + d; if (p < 26) continue; opts.push({ p, s: (key.has(mod(p, 12)) ? 0 : jazz ? 0.6 : 1.3) + Math.abs(p - from) * 0.12 + (Math.sign(d) === Math.sign(from - t) ? 0 : 0.5) + (p === from ? 1 : 0) + R() * 0.3 }); }
  if (jazz) opts.push({ p: lowOf(target + 7) + (from > 42 ? 12 : 0), s: 0.8 + R() * 0.5 });
  return opts.sort((a, b) => a.s - b.s)[0].p;
}
export function bass(C, M) {
  const { S, t0, bar, bpb, line, P, tier, lvl, R, H, now, hit, feelK } = C, beat = S - t0; if (P.stop || P.drop) return;
  const at = H.at(S, now), ch = at.ch; if (!ch) return; const root = lowOf(ch.bass ?? ch.root), v0 = 0.52 + 0.42 * lvl;
  const nx = H.next(S, now, bpb * 1.01), left = nx ? nx.beat - S : 9;
  const say = (p, d, v, t = S, tri) => { hit('bass', clamp(p, 24, 60), t, d, v, { lay: 'bass', tri }); M.last = p; M.root = ch.root; M.free = t + d; M.bar = bar; if (C.guitar.dub && p + 12 >= 40) hit('guitar', p + 12, t, Math.min(d, 0.35), v * 0.62, { lay: 'guitar', tri }); };
  if (P.roll) { if (S % 0.5 === 0) say(root, 0.4, v0 * (0.8 + (S % 1 ? 0 : 0.1))); return; }
  const unsure = beat === 0 && at.conf < 0.5 && !H.led;
  if (unsure && C.restless > 0.45) { M.owe = true; return; }
  // the chord moved under us: be on it at the next eighth, not the next bar
  const caught = (M.owe && (C.known || beat >= 1)) || (M.root !== ch.root && M.root != null && beat > 0);
  if (caught && S % (C.tri ? 1 : 0.5) === 0 || caught && C.tri && beat % 1 === 0.5) { M.owe = false; M.caught = S; M.walkCh = ch.root; M.walkBar = bar; say(root, Math.min(left, C.tri && beat % 1 ? 0.3 : 0.45), v0); return; }
  const bz = C.busyBass; if (line === 'W') return walk();
  let cs = cells(line, S, t0, bar - P.base, bpb, { k: feelK });
  if (bz < -0.2) { cs = cs.filter((c) => c.ch !== 'g' && (c.at === t0 || c.ch === 'A' || (bz > -0.6 && (c.at - t0) % 1 === 0)) && !(c.ch === 'A' && bz < -0.6 && !nx)); if (cs.length && cs[0].at === t0) cs[0].d = C.out === 'drums' ? 0.8 : nx || bz < -0.6 ? bpb - 0.6 : 2; }
  else if (bz > 0.2 && !cs.length && (C.tri ? beat % 1 === 0.5 : beat % 1 !== 0) && left > 0.4 && R() < (!C.tri && beat % 0.5 ? 0.12 : 0.3) + 0.45 * bz) cs = [{ ch: R() < 0.35 ? 'g' : ['8', '5', 'R', '7'][Math.floor(R() * 4)], at: C.tri ? S + 1 / 6 : S, d: 0.25, i: 1, tri: C.tri }];
  if (H.push && beat === bpb - 0.5 && at.conf >= 0.5 && ch.root !== M.root && !P.fill?.rows.t) { say(root, 0.45, v0 * 1.05); return; }   // they push the change: go over the bar line with them
  if (!cs.length && P.lock?.has(Math.round(beat * 4)) && tier > 0 && S >= (M.free || 0) - 0.05) cs = [{ ch: 'g', at: S, d: 0.2 }];
  if (P.crash === S && beat === 0 && !cs.length && !unsure) cs = [{ ch: 'R', at: S, d: 0.9, i: 0 }];   // everyone on the one
  if (M.caught != null && S - M.caught < 0.3 && !C.tri) return;   // (it has just said it)
  for (const c of cs) {
    let iv = 0, v = v0, d = Math.min(c.d * (c.d > 0.8 ? 0.92 : 0.8), left - (c.at - S)); if (unsure) d = Math.min(d, 0.45);
    if (P.fill && S >= P.fill.at && P.fill.len >= 2 && R() < 0.5 && beat % 1) continue;
    if (c.ch === 'g') { if (R() < 0.75 + bz) { hit('bass', M.last ?? root, c.at, 0.09, v0 * 0.42, { lay: 'bass', tri: c.tri }); } continue; }
    if (c.ch === '8') { iv = 12; v *= 0.94; } else if (c.ch === '5') { iv = fifth(ch); if (root + iv > 45) iv -= 12; v *= 0.9; } else if (c.ch === '3') { iv = third(ch); v *= 0.9; } else if (c.ch === '7') { iv = seventh(ch, H.keyPcs); if (root + iv > 47) iv -= 12; v *= 0.9; } else if (c.ch === '6') { iv = H.keyPcs.has((ch.root + 9) % 12) || third(ch) === 4 ? 9 : 10; if (root + iv > 48) iv -= 12; v *= 0.88; }
    let p = root + iv; if (p < 26) p += 12;
    if (c.ch === 'A') {
      const n = H.at(t0 + bpb, now), to = n.conf >= 0.5 && n.ch ? n.ch.root : ch.root; if (n.conf < 0.5 && !H.led) p = root + fifth(ch) > 45 ? root + fifth(ch) - 12 : root + fifth(ch);
      else if (to === ch.root) p = root + (R() < 0.5 ? seventh(ch, H.keyPcs) - 12 : fifth(ch)); else p = approach(M.last ?? root, to, H.keyPcs, R, C.jazz); if (p < 26) p += 12; v *= 0.88; d = Math.min(d, 0.45);
    }
    // the chord's own root is not on the one if the round says it is about to change: lean into it only when sure
    if (d > 0.04) say(p, d, v * (beat === 0 ? 1.06 : 1), c.at, c.tri);
  }
  function walk() {
    if (bz < -0.2 && beat % 2) return;   // in two
    if (S % 1 !== 0) { if (Math.abs(beat % 1 - 0.5) < 0.01 && R() < (tier > 1 ? 0.14 : 0) + Math.max(0, bz) * 0.6) hit('bass', M.last ?? root, S + 1 / 6, 0.12, v0 * 0.45, { lay: 'bass', tri: true }); return; }
    const n = H.at(S + 1, now), cp = [ch.root, (ch.root + third(ch)) % 12, (ch.root + fifth(ch)) % 12, (ch.root + seventh(ch, H.keyPcs)) % 12], prev = M.last ?? root, changed = M.walkCh !== ch.root || M.walkBar === undefined;
    let p; const on = beat === 0 || changed;
    if (on) { const lo = root, hi = root + 12; p = Math.abs(prev - hi) < Math.abs(prev - lo) && hi <= 47 ? hi : lo; if (!changed && (bar - P.base) % 2 && R() < 0.55) { const o = near(mod(ch.root + (R() < 0.5 ? third(ch) : fifth(ch)), 12), prev); if (o !== prev) p = o; } M.dir = p > 42 ? -1 : p < 33 ? 1 : R() < 0.5 ? 1 : -1; }
    else if (n.ch && n.ch.root !== ch.root && n.conf >= 0.5) p = approach(prev, n.ch.root, H.keyPcs, R, true);
    else if (beat === bpb - 1 && n.ch) p = approach(prev, n.ch.root, H.keyPcs, R, true);
    else { let bst = null; for (let x = prev - 5; x <= prev + 5; x++) { if (x === prev || x < 28 || x > 50) continue; const pc = mod(x, 12), tone = cp.includes(pc), s = (tone ? 0 : H.keyPcs.has(pc) && Math.abs(x - prev) <= 2 ? (beat === 1 ? 0.35 : 0.8) : 3) + (Math.sign(x - prev) === M.dir ? 0 : 0.9) + Math.abs(x - prev) * 0.08 + (x === M.prev2 ? 0.7 : 0) + R() * 0.45; if (!bst || s < bst.s) bst = { x, s }; } p = bst.x; }
    if (p > 48) M.dir = -1; if (p < 31) M.dir = 1; M.prev2 = prev; M.walkCh = ch.root; M.walkBar = bar; say(p, Math.min(bz < -0.2 ? 1.8 : 0.88, left), v0 * (beat % 2 ? 1.04 : 0.96), S);
  }
}
const near = (pc, a) => { let p = Math.round(a / 12) * 12 + pc; while (p - a > 6) p -= 12; while (a - p > 6) p += 12; return p; };

/* ------------------------------------------------------------------------------------------------ keys and guitar */
// The notes a comping hand leaves out or adds: no root (the bass has it) and a colour where the style likes one, only
// if it is in the key and does not rub a chord tone; bare fifths stay bare.
export function colours(ch, C, n) {
  const key = C.H.keyPcs, rel = (i) => (ch.root + i) % 12, has = (i) => ch.pcs.includes(rel(i)), t = third(ch), out = [];
  if (ch.quality === '5' || (t === 7 && !has(4) && !has(3))) return [ch.root, rel(7)];
  const rich = { funk: 1, neosoul: 1, jazz: 1, lofi: 1 }[C.style], dom = has(10) && has(4);
  if (!rich && !(C.style === 'blues')) { const a = [ch.root, rel(t), rel(fifth(ch))]; if (has(10) || has(11)) a.push(rel(seventh(ch, key))); return a.slice(0, Math.max(3, n)); }
  out.push(rel(t)); const sv = [10, 11, 9].find(has); if (sv != null) out.push(rel(sv)); else if (key.has(rel(t === 3 ? 10 : 11)) && C.style !== 'funk') out.push(rel(t === 3 ? 10 : 11)); else out.push(ch.root);
  if (rich && key.has(rel(14)) && !(t === 3 && !key.has(rel(14)))) out.push(rel(14)); else out.push(rel(fifth(ch)));
  if (n > 3) out.push(dom && rich && key.has(rel(21)) && C.style !== 'funk' ? rel(21) : rel(fifth(ch))); return [...new Set(out)].slice(0, n);
}
function comp(C, M, part) {
  const { S, t0, bar, bpb, P, H, now, R, hit, lvl, feelK } = C, X = C[part], beat = S - t0; if (!X.on || M.busyTill > S) return;
  if (P.stop) return; const at = H.at(S, now), ch = at.ch; if (!ch) return;
  let row = X.row; if (P.drop) { if (part === 'keys' && beat === 0 && (bar - P.base) % 2 === 0) row = 'o---------------'; else return; }
  if (P.roll) { if (S % (S >= P.roll.to - bpb ? 0.5 : 1) !== 0) return; return stab(ch, S, 0.3, 0.5 + 0.35 * (S - P.roll.from) / (P.roll.to - P.roll.from)); }
  const unsure = beat === 0 && at.conf < 0.5 && !H.led; let cs = cells(row, S, t0, bar - P.base, bpb, { k: feelK });
  const bz = X.busy; if (bz < -0.2) { cs = cs.filter((c) => c.i === 0 || (bz > -0.6 && (c.at - t0) % 2 === 0)); if (!cs.length && beat === 0 && !/^x|^X|^o/.test(row)) cs = [{ ch: 'o', at: S, d: bpb - 0.3, i: 0 }]; else if (cs.length) cs = cs.map((c) => ({ ...c, d: Math.max(c.d, 1.8) })); if (beat > 0 || (bz < -0.6 && (bar - P.base) % 2 && M.ch === ch.root)) cs = []; }
  else if (bz > 0.2 && !cs.length && !(P.mask && C.ears.shape[Math.round(beat * 4) % 16] > 0.6) && beat % 1 !== 0 && (C.tri ? beat % 1 === 0.5 : true) && R() < (beat % 1 === 0.5 ? 0.3 : 0.12) + 0.4 * bz) cs = [{ ch: 'o', at: C.tri ? S + 1 / 6 : S, d: 0.3, i: 0, tri: C.tri }];
  if (unsure) { if (cs.length) M.owe = cs[0].d; return; }
  if (M.owe && (C.known || beat >= 1) && S % (C.tri ? 1 : 0.5) === 0) { if (!cs.length) cs = [{ ch: 'x', at: S, d: Math.max(0.3, M.owe - beat) }]; M.owe = 0; }
  // moved mid-hold: a held chord that has gone wrong is replaced, a stab is let go
  else if (!cs.length && H.push && beat === bpb - 0.5 && M.ch !== ch.root && at.conf >= 0.5) cs = [{ ch: 'x', at: S, d: 0.9, i: 0 }];
  else if (!cs.length && M.ch != null && M.ch !== ch.root && ((S < M.until && S % 0.5 === 0) || (S % 1 === 0 && part === 'keys' && X.row.includes('---')))) cs = [{ ch: 'x', at: S, d: Math.max(0.3, M.until - S, bpb - beat - 0.3) }];
  for (const c of cs) {
    const step = Math.round((c.at - t0) * 4) % 16, theirs = P.mask && C.ears.shape[step] > 0.6;
    if (part === 'guitar' && C.M.keys.hitAt === S && X.mode !== 'power' && X.mode !== 'green' && c.i > 0) continue;   // the keys have that one
    if (theirs && X.weave && c.i > 0) continue;   // that sixteenth is theirs
    const nx = H.next(S, now, 2 * bpb), left = nx ? nx.beat - c.at : 8, vague = !H.led && H.at(t0 + bpb, now).conf < 0.5 ? t0 + bpb - c.at : 8;
    let d = Math.min(c.d * (c.d > 0.6 ? 0.96 : 0.75), left - 0.02, vague); if (d < 0.05) continue;
    stab(ch, c.at, d, VEL[c.ch], c);
  }
  function stab(chord, t, d, v, c = {}) {
    const vel = v * (0.42 + 0.42 * lvl) * (X.vel || 1), mode = X.mode; let ps;
    if (mode === 'power') { const lo = X.lo ?? 40, r = lo + mod(chord.root - lo, 12); ps = [r, r + fifth(chord), r + 12]; if (d < 0.6 && v < 0.8) ps.pop(); }
    else if (mode === 'boogie') { const r = 40 + mod(chord.root - 40, 12), six = Math.floor(t - t0 + 0.01) % 2 === 1; ps = [r, r + (six ? 9 : 7)]; d = Math.min(d, 0.3); }
    else {
      const n = X.n, pcs = colours(chord, C, n), full = voice(mode === 'arp' ? chord.pcs.slice(0, 4) : pcs.length < 3 && part === 'keys' ? [...pcs, pcs[0]] : pcs, X.range, M.v); for (let i = 0; i + 1 < full.length; i++) if (full[i + 1] - full[i] === 1 && full[i] < 59) { full[i] += 12; full.sort((x, y) => x - y); break; }   // no seconds down in the mud
      M.v = full; ps = X.open && full.length > 2 ? [full[0], full[1] + 12, ...full.slice(2)].sort((a, b) => a - b) : full;
      if (mode === 'arp') { M.i = (M.i ?? -1) + 1; const cyc = full.length * 2 - 2 || 1, k = M.i % cyc; ps = [full[k < full.length ? k : cyc - k]]; d = Math.max(d, 0.45); }
      else if (mode === 'line') { M.i = (M.i ?? 0) + (R() < 0.5 ? 1 : 2); ps = [full[M.i % full.length]]; }
      else if (mode === 'dbl') { const top = full[full.length - 1]; ps = [full.filter((x) => top - x > 2 && top - x < 10).pop() ?? top, top]; }
    }
    ps = [...new Set(ps)].filter((p) => p >= 36 && p <= 88);
    const roll = part === 'guitar' && ps.length > 2 ? 0.012 : C.strum;
    ps.forEach((p, i) => hit(part, p, t, Math.max(0.05, d - i * roll), vel * (i === ps.length - 1 ? 1 : 0.9), { lay: part, tri: c.tri, late: i * roll })); M.ch = chord.root; M.until = t + d; M.hitAt = S;
  }
}
export const spreadOf = (pcs, range, prev) => voice(pcs, range, prev);
export const keys = (C, M) => comp(C, M, 'keys'), guitar = (C, M) => comp(C, M, 'guitar');

/* ------------------------------------------------------------------------------------------------ a line of their own */
// An answer or a solo: a short motif (the player's own rhythm if they just gave one), said, said again a little
// differently, and let go. Rhythm and shape are written here; the pitches are chosen as each note comes, so they fit
// the chord that is really there.
const CELLS16 = [[0, 0.5, 0.75, 1.5], [0, 0.75, 1, 1.5, 2.5], [0.5, 1, 1.5, 1.75, 2], [0, 0.25, 0.5, 1.5, 2], [0.5, 0.75, 1, 2, 2.5], [0, 1, 1.5, 2.5]];
const CELLS12 = [[0, 0.667, 1, 1.667], [0.667, 1, 1.667, 2], [0, 0.333, 0.667, 1, 2], [0.667, 1, 1.333, 1.667, 2.667], [0, 0.667, 1.667, 2, 2.667]];
export function phrase(from, to, { R, tri, motif = null, dense = 0.5, style }) {
  const out = [], pool = tri ? CELLS12 : CELLS16; let m = motif && motif.length >= 3 && motif.length <= 8 ? motif : pool[Math.floor(R() * pool.length)], a = from, n = 0;
  const shape = m.map((_, i) => (i === 0 ? 0 : [1, 1, -1, 2, -2, -1][Math.floor(R() * 6)]));
  while (a < to - 0.9) {
    const last = a + 4 >= to - 0.9, ts = m.filter((t) => a + t < to - 0.35);
    ts.forEach((t, i) => { const nx = ts[i + 1] ?? t + (i === ts.length - 1 ? 1.4 : 0.5), v = 0.62 + (i === 0 || i === ts.length - 1 ? 0.12 : 0) + dense * 0.15; out.push({ t: a + t, step: n % 2 && i === ts.length - 1 ? -shape[i] || 1 : shape[i], d: Math.min((nx - t) * 0.92, to - a - t), v, end: i === ts.length - 1, last: last && i === ts.length - 1, strong: Math.abs(t - Math.round(t)) < 0.05 }); });
    a += 4; n++; if (n % 2 === 0) m = pool[Math.floor(R() * pool.length)];
  }
  return out;
}
// A solo is built from two-bar sentences: a thought, the same thought turned, a breath. Each beat takes a rhythm word;
// they get longer runs as the solo goes on and as the band gets louder, and never the same word three times running.
const WORDS = {
  s16: { rest: [], long: [0], late: [0.5], two: [0, 0.5], push: [0, 0.75], drag: [0.25, 0.5], gallop: [0, 0.5, 0.75], turn: [0, 0.25, 0.5], run: [0, 0.25, 0.5, 0.75] },
  tri: { rest: [], long: [0], late: [0.667], two: [0, 0.667], push: [0.667], drag: [0.333, 0.667], gallop: [0, 0.667], turn: [0, 0.333, 0.667], run: [0, 0.333, 0.667] },
};
const SENTENCES = [
  ['late', 'two', 'push', 'long', 'rest', 'two', 'long', 'rest'], ['two', 'gallop', 'long', 'rest', 'two', 'gallop', 'push', 'long'], ['rest', 'drag', 'two', 'push', 'two', 'long', 'rest', 'late'],
  ['long', 'rest', 'late', 'two', 'gallop', 'two', 'long', 'rest'], ['push', 'two', 'late', 'two', 'turn', 'two', 'long', 'rest'],
];
const HOT = [['run', 'run', 'two', 'push', 'run', 'gallop', 'long', 'rest'], ['gallop', 'gallop', 'run', 'two', 'gallop', 'run', 'push', 'long'], ['late', 'run', 'run', 'two', 'run', 'run', 'long', 'rest']];
export function sentence(from, to, { R, tri, heat = 0.5, bpb = 4 }) {
  const out = [], W = tri ? WORDS.tri : WORDS.s16, pool = R() < heat ? HOT : SENTENCES, plan = pool[Math.floor(R() * pool.length)], n = Math.round(to - from), ts = []; let up = R() < 0.6 ? 1 : -1;
  for (let i = 0; i < n; i++) { const w = i === n - 1 && n >= 4 ? 'rest' : i === n - 2 && n >= 4 ? 'long' : plan[i % plan.length]; for (const t of W[w]) ts.push({ t: from + i + t, w }); }
  ts.forEach((x, i) => {
    const nx = ts[i + 1]?.t ?? Math.min(to, x.t + 2), gap = nx - x.t, end = gap >= 1.4 || i === ts.length - 1; if (i % 4 === 0 && R() < 0.55) up = -up;
    const leap = i === 0 ? 0 : gap > 0.9 || R() < 0.14 ? 2 : 1, on = Math.abs(x.t - Math.round(x.t)) < 0.05;
    out.push({ t: x.t, step: up * leap * (i && R() < 0.12 ? -1 : 1), d: Math.min(gap * (gap < 0.4 ? 0.85 : 0.93), 2.2), v: 0.6 + (on ? 0.08 : 0) + (end ? 0.12 : 0) + heat * 0.18 + (i / ts.length) * 0.08, end, last: i === ts.length - 1, strong: on && gap > 0.4 });
  });
  return out;
}
export function linePitch(ev, C, M) {
  const { H, S, now, style } = C, ch = H.at(S, now).ch, t = H.tonic().root, blue = style === 'blues' || style === 'rock' || style === 'funk', pent = (H.minor || style === 'blues' ? SCALES.minorPentatonic : SCALES.majorPentatonic).map((i) => (i + t) % 12);
  let set = style === 'jazz' || style === 'neosoul' ? [...H.keyPcs] : pent; if (ch) set = set.filter((p) => !ch.pcs.some((q) => mod(p - q, 12) === 1) || ch.pcs.includes(p) || (blue && !ev.strong && !ev.end)); if (!set.length) set = ch.pcs;
  const [lo, hi] = M.range || [60, 80]; const p = M.p ?? near(ch ? ch.pcs[Math.floor(C.R() * Math.min(3, ch.pcs.length))] : t, (lo + hi) / 2 | 0);
  let up = ev.step >= 0 ? 1 : -1; if (p > hi - 4) up = -1; if (p < lo + 4) up = 1;   // near the end of the neck, turn round; never leap back
  let k = Math.abs(ev.step), x = p; while (k > 0 && x > 30 && x < 90) { x += up; if (set.includes(mod(x, 12))) k--; }
  if (ch && (ev.strong || ev.end)) { const tones = ch.pcs; let b = null; for (let y = x - 4; y <= x + 4; y++) if (tones.includes(mod(y, 12))) { const s = Math.abs(y - x) + (ev.last && mod(y, 12) === ch.root ? -1 : 0) + (y === p && !ev.end ? 1 : 0); if (!b || s < b.s) b = { y, s }; } if (b) x = b.y; } else if (!set.includes(mod(x, 12))) while (!set.includes(mod(x, 12))) x++;
  M.p = x; return x;
}
