// The jam becomes a song [core] (CONTRACT.md "Session"): what you played, cut to its best passages and given a shape,
// with the band re-arranged and mixed around it. Pure and seeded: no DOM, no engine, the same session gives the same song.
//
//   sessionToSong(session, { seed = 1, assets = null }) -> { project, summary, plan }
//     project   opens in the studio (core/project.js): one You track, the four players, what a producer added, sections,
//               automation, a master
//     summary   [sentence]: what was done, all of it true of the project
//     plan      { bars, seconds, tempo, chords: [{ beat, name }], sections: [{ name, role, bar (from 1), bars, from: [[bar,
//               bar]] (the jam's bars your part came from, from 1), chords, bandFrom }], unused: bars, tidied, tempoFrom }
//     assets    { [id]: { sr, channels } }, when there is a recording to look at: how hard each bar was played is then read
//               from it instead of from what the band thought it heard
//
// Your part is never rewritten. A take of notes is cut at bar lines and placed; the most that happens to a note is a
// tidy-up (one landing far off the grid moves half way back, and the summary says how many). A recording is only cut:
// a hair before a bar line, never stretched, and the song's tempo map follows whatever tempo you had there.
//
// How it hears the form: bars are described (chords, how hard, how busy, how steady), grouped into units of 4, 8 or 12
// from the bar where the changes line up, and units with the same changes are the same part of the song. What you told
// the band ("chorus") wins; otherwise the chorus is the part played hardest, the verse the one played most.
import { createProject, cleanProject, stableIds, idNotes, HOUSE } from '../project.js';
import { parsePc, scalePcs, checkAnchors, mapNominal } from '../music.js';
import { parseChord, chordViterbi, isMinorKey } from '../jam.js';
import { voice, nearestPitch } from '../arrange.js';
import { rng } from '../transforms.js';
import { rigFor } from './rigs.js';

const PARTS = ['drums', 'bass', 'keys', 'guitar'], NAME = { drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar' };
const LEAN = 0.12;               // a note this many beats early belongs to the bar it leans into
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => (a.length ? sum(a) / a.length : 0);
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const r4 = (x) => Math.round(x * 1e4) / 1e4, r1 = (x) => Math.round(x * 10) / 10;
const finite = (ns) => (Array.isArray(ns) ? ns : []).filter((n) => n && Number.isFinite(n.p) && Number.isFinite(n.t) && n.t >= -1 && Number.isFinite(n.d) && n.d > 0).map((n) => ({ p: Math.round(n.p), t: Math.max(0, n.t), d: n.d, v: clamp(Number.isFinite(n.v) ? n.v : 0.7, 0.02, 1) })).sort((a, b) => a.t - b.t || a.p - b.p);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------------------------------------------ hearing the jam */
function readSession(session) {
  const s = session || {}, meter = Array.isArray(s.meter) && s.meter.length === 2 ? s.meter : [4, 4], bpb = (meter[0] * 4) / meter[1];
  const tempo = (Array.isArray(s.tempo) ? s.tempo : [{ beat: 0, bpm: +s.tempo || 100 }]).filter((x) => x && Number.isFinite(x.beat) && x.bpm > 0).map((x) => ({ beat: Math.max(0, x.beat), bpm: clamp(x.bpm, 30, 260) })).sort((a, b) => a.beat - b.beat);
  if (!tempo.length) tempo.push({ beat: 0, bpm: 100 });
  tempo[0].beat = 0; let sec = 0;
  tempo.forEach((x, i) => { if (i) sec += ((x.beat - tempo[i - 1].beat) * 60) / tempo[i - 1].bpm; x.sec = sec; });
  const secAt = (b) => { let t = tempo[0]; for (const x of tempo) if (x.beat <= b + 1e-9) t = x; return t.sec + ((b - t.beat) * 60) / t.bpm; };
  const bpmOver = (a, b) => ((b - a) * 60) / (secAt(b) - secAt(a));
  const player = s.player || { kind: 'notes', notes: [] }, audio = player.kind === 'audio' && !!player.asset;
  const you = finite(player.notes), band = Object.fromEntries(PARTS.map((p) => [p, finite(s.band?.[p])]));
  // (a session with no band on it at all still gets one: a plain groove on whatever chords there are)
  let end = +s.length || 0; if (!(end > 0)) for (const n of [...you, ...PARTS.flatMap((p) => band[p])]) end = Math.max(end, n.t + 0.25);
  const n = Math.max(1, Math.round(Math.ceil(end / bpb - 0.02)));
  return { s, meter, bpb, tempo, secAt, bpmOver, player, audio, you, band, n, style: s.style || 'pop', log: s.log || {} };
}

// Loudness (dB, relative) and onsets a bar, from the recording itself
function readAudio(J, asset) {
  if (!asset?.channels?.[0]) return null;
  const { sr, channels } = asset, x = channels[0], at = (beat) => (J.player.offset || 0) + J.secAt(beat) - J.secAt(J.player.start || 0), hop = Math.max(1, Math.round(sr * 0.01));
  return Array.from({ length: J.n }, (_, b) => {
    const from = Math.round(at(b * J.bpb) * sr), to = Math.min(x.length, Math.round(at((b + 1) * J.bpb) * sr)); if (to - from < hop * 4 || from < 0) return { rms: 0, onsets: 0 };
    let e = 0, last = 0, slow = 0, on = 0, wait = 0;
    for (let i = from; i < to; i += hop) { let q = 0; for (let k = i; k < Math.min(to, i + hop); k++) q += x[k] * x[k]; e += q; const r = Math.sqrt(q / hop); if (r > 0.004 && r > slow * 1.6 && r > last && wait <= 0) { on++; wait = 8; } wait--; slow += (r - slow) * 0.25; last = r; }
    return { rms: Math.sqrt(e / (to - from)), onsets: on };
  });
}

// (three notes at once: they are playing chords, so their notes say which)
const chordal = (ns) => ns.filter((n) => ns.filter((m) => m !== n && Math.abs(m.t - n.t) < 0.09).length >= 2).length * 2 > ns.length;
const gripsOf = (ns) => { const out = []; for (const n of ns) { const g = out[out.length - 1]; if (g && n.t - g[0].t < 0.12) g.push(n); else out.push([n]); } return out; };
// What a grip is called: by a name the band used around then when it fits (it heard the bass too), else by its own notes
function readGrip(g, pcs, named, key, keyPcs) {
  const low = g.reduce((a, x) => (x.p < a.p ? x : a)).p, fits = named.filter((c) => pcs.every((x) => c.pcs.includes(x)) && pcs.length >= Math.min(3, c.pcs.length)); if (fits.length) return fits[0];
  const chroma = Array(12).fill(0); for (const x of g) chroma[x.p % 12] += x.v;
  const v = chordViterbi([{ chroma, bass: low < 55 ? low % 12 : -1, total: sum(chroma), first: true }], { keyPcs: new Set(keyPcs), qualities: ['', 'm', '7', 'm7', 'maj7', '5', 'sus4'] }), c = v.cands[v.path[0]];
  return c ? parseChord(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][c.root] + c.q, key) : null;
}

function readBars(J, assets) {
  const { bpb, n, you, band, log } = J, logged = new Map((Array.isArray(log.bars) ? log.bars : []).filter((b) => b && Number.isInteger(b.bar)).map((b) => [b.bar, b]));
  const inBar = (ns, lean = LEAN) => { const out = Array.from({ length: n }, () => []); for (const x of ns) { const b = Math.floor((x.t + lean) / bpb); if (b >= 0 && b < n) out[b].push(x); } return out; };
  const mine = inBar(you), theirs = Object.fromEntries(PARTS.map((p) => [p, inBar(band[p], p === 'drums' ? 0.03 : 0.06)]));
  const rec = J.audio ? readAudio(J, assets && (assets[J.player.asset] || assets.get?.(J.player.asset))) : null;
  const key = J.s.key && Number.isFinite(parsePc(J.s.key.root)) ? { root: J.s.key.root, scale: J.s.key.scale || 'major' } : null, keyPcs = key ? scalePcs(key) : [];
  let last = parseChord(key ? key.root + (isMinorKey(key) ? 'm' : '') : 'C', key);
  const bars = [];
  for (let b = 0; b < n; b++) {
    const L = logged.get(b), chords = [];
    for (const c of L?.chords || []) { const ch = parseChord(c.name, key); if (!ch) continue; let off = Number.isFinite(c.beat) ? c.beat : 0; if (off >= b * bpb - 1) off -= b * bpb; chords.push({ off: clamp(Math.round(off * 2) / 2, 0, bpb - 0.5), ch }); }
    if (!chords.length || chords[0].off > 0) chords.unshift({ off: 0, ch: last });
    // hindsight: where you play whole chords, the chart is what you played and when, not when the band had worked it out
    const w = new Float64Array(12); for (const x of mine[b]) w[x.p % 12] += Math.min(2, x.d) * x.v;
    const total = sum([...w]), next = (logged.get(b + 1)?.chords || []).map((c) => parseChord(c.name, key)).filter(Boolean), named = [...chords.map((c) => c.ch), ...next];
    let heard = false;
    // (and a chord you are still holding from the bar before is the chord until you let go or change)
    const o0 = b * bpb, held = you.filter((x) => x.t < o0 - LEAN && x.t > o0 - 3 * bpb && x.t + x.d > o0 + 1), still = [...new Set(held.map((x) => x.p % 12))].length >= 3 && !mine[b].some((x) => x.t < o0 + 0.6);
    if (still && !chordal(mine[b])) { const until = Math.max(...held.map((x) => x.t + x.d)) - o0, after = chords.filter((c) => c.off >= Math.min(until, bpb)); heard = chords[0].ch.root !== last.root; chords.length = 0; chords.push({ off: 0, ch: last }, ...after.filter((c) => c.off > 0)); }
    if (chordal(mine[b])) {
      const grips = []; for (const g of gripsOf(mine[b])) { const pcs = [...new Set(g.map((x) => x.p % 12))]; if (pcs.length < 3) continue; const t = g[0].t - b * bpb, off = t < 0.6 ? 0 : clamp(Math.round(t * 2) / 2, 0, bpb - 0.5), ch = readGrip(g, pcs, named, key, keyPcs); if (ch && grips[grips.length - 1]?.ch.root !== ch.root) grips.push({ off, ch }); }
      if (grips.length) {
        // (chops on two and four are the bar's chord all bar; a first grip later than that, or one that ends a held chord, is a change)
        const rung = you.some((x) => x.t < o0 - LEAN && x.t > o0 - 3 * bpb && x.t + x.d > o0 + 0.5) || mine[b][0].t < o0 + grips[0].off - 0.3;
        if (grips[0].off > (rung ? 0 : 1) && grips[0].ch.root !== last.root) grips.unshift({ off: 0, ch: last });
        grips[0].off = 0; const at = (list, off) => { let c = list[0].ch; for (const x of list) if (x.off <= off) c = x.ch; return c; };
        heard = [0, bpb / 2].some((o) => at(grips, o).root !== at(chords, o).root); chords.length = 0; chords.push(...grips);
      }
    }
    // a chord picked one note at a time says as much: the bar's notes are a chord from around here with its root at the
    // bottom, and not the one on the chart
    else if (total && !still) {
      const pcs = [...w.keys()].filter((x) => w[x] > total * 0.08), low = mine[b].reduce((a, x) => (x.p < a.p ? x : a)), off = pcs.filter((x) => !chords.some((c) => c.ch.pcs.includes(x))).length;
      if (pcs.length === 3 && off && low.t < o0 + 1) { const ch = [...named, ...keyPcs.flatMap((x) => ['', 'm'].map((q) => parseChord(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][x] + q, key)))].find((c) => c && c.root === low.p % 12 && pcs.every((x) => c.pcs.includes(x))); if (ch) { heard = true; chords.length = 0; chords.push({ off: 0, ch }); } }
    }
    last = chords[chords.length - 1].ch;
    const ons = []; for (const x of mine[b]) if (!ons.length || x.t - ons[ons.length - 1].t > 0.09) ons.push({ t: x.t, v: x.v, n: 1 }); else { const o = ons[ons.length - 1]; o.v = Math.max(o.v, x.v); o.n++; }
    const off = (t) => { const f = t - Math.floor(t), g = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1]; return Math.min(...g.map((y) => Math.abs(f - y))); };
    const playing = J.audio ? (rec ? rec[b].rms > 0.004 : L ? L.playerLed !== false || L.energy > 0.15 : true) : ons.length > 0;
    const hard = J.audio ? (rec ? 20 * Math.log10(rec[b].rms + 1e-4) + rec[b].onsets * 0.4 : 40 * (L?.energy ?? 0.5)) : ons.length ? 20 * Math.log10(mean(ons.map((o) => o.v))) + 5 * Math.log10(sum(ons.map((o) => Math.sqrt(o.n)))) : -60;
    const cs = new Set([...chords.flatMap((c) => c.ch.pcs), ...keyPcs]);
    bars.push({ b, chords, heard, playing, hard, onsets: J.audio ? rec?.[b].onsets ?? 4 : ons.length, poly: ons.length ? mean(ons.map((o) => o.n)) : 1, high: mine[b].length ? median(mine[b].map((x) => x.p)) : 0,
      wrong: total ? 1 - sum([...cs].map((pc) => w[pc])) / total : 0, loose: ons.length ? mean(ons.map((o) => off(o.t))) : 0, steps: new Set(ons.map((o) => Math.round((o.t - b * bpb) * 4))),
      section: L?.section || null, feel: L?.feel || 'normal', energy: L?.energy ?? null, mine: mine[b], band: Object.fromEntries(PARTS.map((p) => [p, theirs[p][b]])), bpm: J.bpmOver(b * bpb, (b + 1) * bpb) });
  }
  const H = bars.filter((x) => x.playing).map((x) => x.hard).sort((x, y) => x - y), lo = H[Math.floor(H.length * 0.1)] ?? 0, hi = H[Math.floor(H.length * 0.9)] ?? 1;
  // (a spread under 6 dB is one level: a player who strums the same all night has no loud half to find)
  for (const x of bars) x.e = x.playing ? clamp((x.hard - lo) / Math.max(6, hi - lo), 0, 1) : 0;
  const plain = !PARTS.some((p) => band[p].length);
  if (plain) for (const x of bars) Object.assign(x.band, plainBar(x, bpb, J.style));
  return { bars, key, keyPcs, plain, rec };
}

function plainBar(bar, bpb, style) {
  const o = bar.b * bpb, ring = bar.chords.map((c, i) => [c, (bar.chords[i + 1]?.off ?? bpb) - c.off]), n = (p, t, d, v) => ({ p, t: o + t, d, v }), soft = ['jazz', 'lofi', 'neosoul'].includes(style), drums = [n(36, 0, 0.2, 0.8)];
  for (let t = 0; t < bpb; t += 0.5) drums.push(n(42, t, 0.1, t % 1 ? 0.35 : 0.5)); for (let t = 1; t < bpb; t += 2) drums.push(n(soft || style === 'reggae' ? 37 : 38, t, 0.2, 0.7)); if (bpb > 2.5) drums.push(n(36, 2.5, 0.2, 0.65));
  return { drums, bass: ring.flatMap(([c, d]) => [n(nearestPitch(c.ch.root, 36, 28, 47), c.off, Math.min(d, 1.4), 0.75), ...(d > 2.5 ? [n(nearestPitch(c.ch.root, 36, 28, 47), c.off + 2.5, d - 2.5, 0.65)] : [])]), keys: ring.flatMap(([c, d]) => voice(c.ch.pcs.slice(0, 4), [52, 72], null).map((p) => n(p, c.off, d * 0.95, 0.5))), guitar: [] };
}

const chordOf = (bar, off = 0) => { let c = bar.chords[0]; for (const x of bar.chords) if (x.off <= off + 1e-6) c = x; return c.ch; };
function simChord(a, b) { if (a.root === b.root && a.pcs.length === b.pcs.length && a.pcs.every((x) => b.pcs.includes(x))) return 1; const both = a.pcs.filter((x) => b.pcs.includes(x)).length / Math.max(a.pcs.length, b.pcs.length); return a.root === b.root ? 0.75 + 0.2 * both : 0.55 * both; }
const simBar = (x, y, bpb) => (simChord(chordOf(x), chordOf(y)) + simChord(chordOf(x, bpb / 2), chordOf(y, bpb / 2))) / 2;
const wordsOf = (bars) => bars.map((b) => b.chords.filter((c, i, a) => !i || c.ch.name !== a[i - 1].ch.name).map((c) => c.ch.name).join(' '));

// Which bars you asked to be what: a section you named lasts until the next thing you named
function toldBars(J) {
  const out = new Map(); let ending = null;
  const logged = new Map((Array.isArray(J.log.bars) ? J.log.bars : []).map((b) => [b?.bar, b?.section]));
  for (const d of Array.isArray(J.log.directions) ? J.log.directions : []) {
    const beat = Number.isFinite(d.beat) ? d.beat : Number.isFinite(d.at) ? d.at : null; if (d.do === 'ending') { ending = d; continue; }
    if (d.do !== 'section') continue;
    // (a brain that didn't write down when: where its own chart says that section is)
    if (beat == null) { for (let b = 0; b < J.n; b++) if (logged.get(b) === d.name) out.set(b, d.name); continue; }
    for (let b = Math.ceil(beat / J.bpb - 0.05); b < J.n; b++) out.set(b, d.name);
  }
  return { told: out, ending };
}

/* ------------------------------------------------------------------------------------------ finding the form */
function findUnits(J, R, told) {
  const { bars } = R, { bpb, n } = J, lag = (L) => { const v = []; for (let i = 0; i + L < n; i++) if (bars[i].playing || bars[i + L].playing) v.push(simBar(bars[i], bars[i + L], bpb)); return v.length >= Math.min(4, L) ? mean(v) : 0; };
  let U = 4;
  const s4 = lag(4), s8 = lag(8), s12 = lag(12);
  if (n >= 13 && (J.style === 'blues' || s12 > 0.9) && s12 > s4 + 0.08 && s12 > s8 + 0.08) U = 12; else if (n >= 16 && s8 > s4 + 0.2 && s8 > 0.75) U = 8;
  if (n < 6) U = Math.max(1, Math.min(4, n >= 4 ? 4 : n));
  // where a unit starts: where things change (the level, the changes, a name you gave), and where the changes come round
  const level = (a, z) => mean(bars.slice(Math.max(0, a), z).map((x) => x.e));
  const news = (b) => (b <= 0 || b >= n ? 0 : (b > 2 && b < n - 2 ? 1.5 * Math.abs(level(b, b + 4) - level(b - 4, b)) : 0) + (told.get(b) !== told.get(b - 1) ? 1.5 : 0) + (bars[b].playing && !bars[b - 1].playing ? 0.4 : 0) + (b >= U && simBar(bars[b], bars[b - U], bpb) < 0.6 && simBar(bars[b - 1], bars[Math.max(0, b - 1 - U)], bpb) > 0.8 ? 0.8 : 0));
  let phase = 0, best = -Infinity;
  for (let f = 0; f < Math.min(U, Math.max(1, n - U + 1)); f++) { let q = f === 0 ? 0.6 + 0.12 * (n / U) : 0; for (let b = f; b < n; b += U) q += news(b) + (R.key && chordOf(bars[b]).root === parsePc(R.key.root) ? 0.08 : 0); if (q > best + 1e-9) { best = q; phase = f; } }
  const units = [];
  for (let b = phase; b + U <= n; b += U) units.push({ i: units.length, from: b, bars: bars.slice(b, b + U) });
  if (!units.length) units.push({ i: 0, from: 0, bars: bars.slice(0, Math.min(U, n)) });
  const typical = median(bars.map((x) => x.band.drums.length).filter((x) => x)) || 1, tempo = median(bars.map((x) => x.bpm));
  const hsim = (a, b) => (a.bars.length === b.bars.length ? mean(a.bars.map((x, k) => simBar(x, b.bars[k], bpb))) : 0);
  for (const u of units) {
    const B = u.bars, on = B.filter((x) => x.playing);
    u.e = on.length ? mean(on.map((x) => x.e)) : 0; u.play = on.length / B.length;
    u.mono = on.length ? mean(on.map((x) => (x.poly < 1.35 ? 1 : 0))) : 0; u.high = on.length ? mean(on.map((x) => x.high)) : 0;
    const rep = Math.max(0, ...units.filter((x) => x !== u).map((x) => hsim(u, x)));
    // a passage worth keeping: they are playing, on the grid, in the harmony, and it comes back. What marks a false
    // start: the band hasn't found them yet, the first bar is empty, the chord was only understood afterwards
    u.q = clamp(0.32 * Math.min(1, u.play / 0.5) + 0.22 * (1 - clamp(mean(on.map((x) => x.loose)) / 0.12, 0, 1)) + 0.2 * (1 - clamp(2 * mean(on.map((x) => x.wrong)), 0, 1)) + 0.16 * rep + 0.1 * u.e
      - (mean(B.map((x) => x.band.drums.length)) < typical * 0.5 ? 0.1 : 0) - (u.from === 0 ? 0.05 : 0) - 0.05 * B.filter((x) => x.heard).length - (B[0].playing ? 0 : 0.12)
      - 0.1 * new Set(B.map((x) => x.feel)).size + 0.1, 0, 1);
    const names = B.map((x) => told.get(x.b)).filter(Boolean); u.told = names.length * 2 > B.length ? names[names.length >> 1] : null;
    // (the drums sitting out for a unit, or half time: a bridge the jam already had)
    u.bare = typical > 4 && mean(B.map((x) => x.band.drums.length)) < typical * 0.3 && u.from > 0 && !B.some((x) => x.b < 4);
    u.half = B.filter((x) => x.feel === 'half').length * 2 > B.length; u.off = Math.abs(u.bars[0].bpm / tempo - 1);
  }
  // the same changes are the same part of the song
  const groups = [];
  for (const u of units) { let g = groups.map((x) => [x, mean(x.units.map((y) => hsim(u, y)))]).sort((a, b) => b[1] - a[1])[0]; if (g && g[1] > 0.72) g[0].units.push(u); else groups.push({ units: [u] }); }
  for (const g of groups) for (const u of g.units) u.g = g;
  return { U, phase, units, groups, hsim };
}

function castParts(F, J) {
  const good = F.units.filter((u) => u.play > 0 && u.q > 0.35), use = good.length ? good : F.units, by = (f) => use.slice().sort((a, b) => f(b) - f(a) || a.i - b.i);
  const score = (g, f) => mean(g.units.filter((u) => use.includes(u)).map(f)) || 0, groups = F.groups.filter((g) => g.units.some((u) => use.includes(u)));
  const cast = { chorus: [], verse: [], bridge: [], why: '' }, told = (n) => use.filter((u) => u.told === n);
  if (told('chorus').length) { cast.chorus = told('chorus'); cast.why = 'told'; } else {
    // another set of changes, played harder, that comes back or lasts: a chorus. One set all night: its hardest half
    const main = groups.slice().sort((a, b) => b.units.length - a.units.length || a.units[0].i - b.units[0].i)[0];
    const other = groups.filter((g) => g !== main).map((g) => [g, score(g, (u) => u.e) - score(main, (u) => u.e) + 0.1 * Math.min(2, g.units.length)]).sort((a, b) => b[1] - a[1])[0];
    if (other && other[1] > 0.25) { cast.chorus = other[0].units.filter((u) => use.includes(u)); cast.why = 'changes'; } else {
      const es = main ? main.units.filter((u) => use.includes(u)) : use, cut = median(es.map((u) => u.e)), top = es.filter((u) => u.e > cut + 0.12);
      cast.chorus = top.length ? top : by((u) => u.e + 0.02 * u.i).slice(0, Math.max(1, Math.floor(use.length / 2))); cast.why = top.length ? 'harder' : 'arranged';
    }
  }
  const rest = use.filter((u) => !cast.chorus.includes(u)), rg = groups.filter((g) => rest.some((u) => u.g === g)).sort((a, b) => b.units.filter((u) => rest.includes(u)).length - a.units.filter((u) => rest.includes(u)).length || a.units[0].i - b.units[0].i);
  cast.verse = told('verse').length ? told('verse') : rg.length ? rest.filter((u) => u.g === rg[0]) : cast.chorus;
  const third = told('bridge').length ? told('bridge') : rg.length > 1 ? rest.filter((u) => u.g !== rg[0]) : [];
  const aside = use.filter((u) => u.half || u.bare), left = cast.chorus.filter((u) => !aside.includes(u));
  if (left.length > 1) cast.chorus = left;
  cast.bridge = third.length ? third : aside; cast.use = use;
  return cast;
}

// How many bars of song this much jam can carry, and which sections it is made of
function layOut(J, R, F, cast) {
  const secs = (60 * J.bpb) / median(R.bars.map((b) => b.bpm)), U = F.U, two = U * 2 * secs <= 34 && U < 12 ? 2 : 1, have = cast.use.length * U, never = !cast.use.some((u) => u.play > 0);
  const S = (role, units, name) => ({ role, units, name }), intro = J.n * secs < 25 ? 2 : 4, shapes = [
    ['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus', 'chorus'], ['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus'], ['verse', 'chorus', 'verse', 'bridge', 'chorus'],
    ['verse', 'chorus', 'bridge', 'chorus'], ['verse', 'chorus', 'verse', 'chorus'], ['verse', 'chorus', 'chorus'], ['verse', 'chorus'],
  ];
  let pick = null;
  for (const n of [two, 1]) for (const m of n > 1 ? [1, 2] : [1]) for (const sh of shapes) {
    if (m > 1 && !sh.includes('bridge')) continue;
    const bars = intro + 2 + sum(sh.map((r) => (r === 'bridge' ? m : n) * U)), used = bars - intro - 2, time = bars * secs;
    // repeats are what songs are made of, but under two and a half times the jam, or it is a loop
    if (used > have * (never ? 3 : 2.4) + 1e-6 && !(sh.length === 2 && n === 1)) continue;
    if (time > 215 && !(sh.length === 2 && n === 1)) continue;
    const cost = (time < 90 ? (90 - time) * 1.5 : time > 175 ? (time - 175) * 1.2 : 0) + (used > have * 1.6 ? (used / have - 1.6) * 40 : 0) + (sh.includes('bridge') && !cast.bridge.length && cast.use.length < 4 ? 25 : 0) + (sh.filter((r) => r === 'verse').length > 1 ? 0 : 8) + (sh.includes('bridge') ? 0 : 6) + (n === 1 && U < 8 ? 14 : 0) + (m > 1 ? 5 : 0) + sum(['verse', 'chorus'].map((r) => 14 * Math.max(0, (sh.filter((x) => x === r).length * n) / Math.max(1, cast[r].length) - 2)));
    if (!pick || cost < pick.cost) pick = { cost, sh, n, m };
  }
  const list = [S('intro', 0, 'Intro')], count = { verse: 0, chorus: 0 }, total = { verse: pick.sh.filter((r) => r === 'verse').length, chorus: pick.sh.filter((r) => r === 'chorus').length };
  for (const r of pick.sh) { if (r === 'bridge') { list.push(S('bridge', pick.m, 'Bridge')); continue; } count[r]++; list.push(S(r, pick.n, (r === 'verse' ? 'Verse' : 'Chorus') + (total[r] > 1 ? ` ${count[r]}` : ''))); }
  list.push(S('ending', 0, 'Ending')); list[0].bars = intro;
  list.at(-2).last = true; return { list, secs };
}

// Which passage goes where. Neighbours in the jam stay neighbours (fewer cuts), a passage is used again only when there
// is no other, and the best chorus is kept for the end
function placeTakes(J, F, cast, L) {
  const used = new Map(), run = (from, n) => { const us = []; for (let k = 0; k < n; k++) us.push(F.units[from.i + k]); return us; };
  const mainOf = (pool) => F.groups.map((g) => [g, pool.filter((u) => u.g === g).length]).sort((a, b) => b[1] - a[1])[0][0];
  const cost = (us, want, spot) => { let q = 0; const main = mainOf(want); us.forEach((u, k) => { if (!u) { q -= 5; return; } q += u.q + (want.includes(u) ? 0.8 : u.told === (spot.role === 'verse' ? 'chorus' : 'verse') ? -1 : 0) - 0.6 * (used.get(u.i) || 0) - (us.indexOf(u) !== k ? 0.7 : 0) - (spot.role !== 'bridge' && u.g !== main && !u.told ? 0.9 : 0) - (J.audio ? 3 * u.off : 0) + (spot.role === 'chorus' ? 0.35 * u.e + (spot.last ? 0.25 * u.e : 0) : spot.role === 'verse' ? -0.25 * u.e : 0.3 * u.mono) + ((u.half || u.bare) ? (spot.role === 'bridge' ? 0.4 : -0.3) : 0); if (k && F.units[us[k - 1]?.i + 1] !== u) q -= 0.12; }); return q / us.length - (spot.role === 'verse' ? 0.004 * (us[0]?.i || 0) : 0); };
  const spots = L.list.filter((x) => x.units), order = [...spots.filter((x) => x.last), ...spots.filter((x) => !x.last)];
  for (const s of order) {
    const pool = cast[s.role].length ? cast[s.role] : cast.use.filter((u) => !cast.chorus.includes(u)).length ? cast.use.filter((u) => !cast.chorus.includes(u)) : cast.use, tries = [];
    for (const u of cast.use) { tries.push(run(u, s.units)); if (s.units === 2) for (const w of pool) tries.push([u, w]); }
    s.take = tries.map((us) => [us, cost(us, pool, s)]).sort((a, b) => b[1] - a[1])[0][0].filter(Boolean);
    while (s.take.length < s.units) s.take.push(s.take[0]);
    for (const u of s.take) used.set(u.i, (used.get(u.i) || 0) + 1);
    s.src = s.take.flatMap((u) => u.bars.map((b) => b.b));
    s.bars = s.src.length;
  }
  // the same part of the song comes in the order you played it (the last chorus stays last)
  for (const role of ['verse', 'chorus']) { const at = spots.filter((x) => x.role === role && !x.last), sorted = at.map((x) => ({ take: x.take, src: x.src })).sort((a, b) => a.src[0] - b.src[0]); at.forEach((x, i) => Object.assign(x, sorted[i])); }
  // ... unless the second verse would then be the smaller one: a song goes up
  const vs = spots.filter((x) => x.role === 'verse'), hot = (x) => mean(x.take.map((u) => u.e));
  if (vs.length > 1 && hot(vs[0]) > hot(vs.at(-1)) + 0.1) { const up = vs.map((x) => ({ take: x.take, src: x.src })).sort((a, b) => hot(a) - hot(b)); vs.forEach((x, i) => Object.assign(x, up[i])); }
  return used;
}

// The hook: the four bars at the top of a phrase in the last chorus where your top line says most. The intro gives it away,
// and it comes back on its own at the end
const topLine = (ns) => gripsOf(ns).map((g) => g.reduce((a, x) => (x.p > a.p ? x : a)));
function findHook(J, R, L) {
  const last = L.list.find((s) => s.last), tries = []; if (J.audio || !last?.src || J.n < 8) return null;
  for (let i = 0; i + 4 <= last.src.length; i += 4) { const src = last.src.slice(i, i + 4), line = src.flatMap((b) => topLine(R.bars[b].mine)), kinds = new Set(line.map((n) => n.p)).size; if (line.length >= 4 && kinds >= 3 && R.bars[src[0]].playing) tries.push([src, Math.min(12, line.length) + 2 * Math.min(6, kinds) + (i ? 0 : 3)]); }
  return tries.sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/* ------------------------------------------------------------------------------------------ the band, re-arranged */
// Live, a comping hand sometimes lands on the chord it expected. Here the chord is known: a grip with less than half its
// notes in the chord moves to the nearest ones that are
function settle(ns, want) {
  const out = [];
  for (let i = 0; i < ns.length;) {
    let j = i + 1; while (j < ns.length && ns[j].t - ns[i].t < 0.06) j++;
    const g = ns.slice(i, j), ch = chordOf(want, Math.max(0, g[0].t) + 0.02), pcs = [...new Set(g.map((n) => n.p % 12))]; i = j;
    if (g.length < 2 || pcs.filter((x) => ch.pcs.includes(x)).length * 2 >= pcs.length) { out.push(...g); continue; }
    const used = new Set(); for (const n of g) { const p = ch.pcs.map((pc) => nearestPitch(pc, n.p, 40, 88)).sort((a, b) => Math.abs(a - n.p) - Math.abs(b - n.p)).find((q) => !used.has(q)); if (p != null) { used.add(p); out.push({ ...n, p }); } }
  }
  return out;
}

const STYLE = {
  // lift: what the chorus's drums gain; pad: what holds the chords under it; stabs: horns that answer instead
  funk: { lift: [54, [4, 12]], horns: true }, neosoul: { lift: [70, [0, 2, 4, 6, 8, 10, 12, 14]], pad: ['Strings', 'core.strings', { attack: 0.5, release: 0.9, bright: 0.4, hall: 0.35 }] },
  rock: { lift: [54, [4, 12]], pad: ['Organ bed', 'core.organ', { reg: 3, perc: 0, click: 0.1, drive: 0.3, rotor: 1, tone: 0.4 }] }, blues: { lift: null, horns: true },
  pop: { lift: [54, [2, 6, 10, 14]], pad: ['Strings', 'core.strings', { attack: 0.35, release: 0.8, bright: 0.55, hall: 0.3 }] }, lofi: { lift: [70, [2, 6, 10, 14]], pad: ['Pad', 'core.pad', { tone: 1400, attack: 0.6, release: 1.6, space: 0.4 }] },
  jazz: { lift: null, pad: ['Strings', 'core.strings', { attack: 0.6, release: 1, bright: 0.35, hall: 0.35 }] }, reggae: { lift: [70, [2, 6, 10, 14]], horns: true },
};
const FILLS = {
  rock: [[[8, 38, 0.75], [10, 38, 0.8], [11, 38, 0.7], [12, 50, 0.85], [13, 50, 0.75], [14, 47, 0.85], [15, 43, 0.95]], [[12, 38, 0.8], [13, 38, 0.7], [14, 43, 0.9], [15, 43, 0.9]]],
  pop: [[[10, 38, 0.7], [12, 50, 0.8], [13, 47, 0.75], [14, 45, 0.8], [15, 43, 0.85]], [[12, 38, 0.75], [14, 38, 0.8], [15, 38, 0.85]]],
  funk: [[[11, 40, 0.4], [12, 38, 0.8], [13, 40, 0.45], [14, 38, 0.8], [15, 38, 0.9]], [[10, 38, 0.7], [12, 50, 0.75], [13, 47, 0.75], [15, 45, 0.85]]],
  neosoul: [[[13, 40, 0.35], [14, 38, 0.65], [15, 40, 0.4]], [[11, 38, 0.5], [14, 47, 0.6], [15, 43, 0.65]]], lofi: [[[14, 38, 0.55], [15, 40, 0.35]], [[11, 38, 0.45], [14, 38, 0.6]]],
  blues: [[[12, 38, 0.65], [13.33, 38, 0.6], [14.67, 43, 0.75]], [[10.67, 38, 0.5], [12, 50, 0.65], [13.33, 47, 0.65], [14.67, 43, 0.75]]], jazz: [[[12, 38, 0.45], [14.67, 38, 0.55]], [[10.67, 38, 0.4], [12, 48, 0.5], [14.67, 45, 0.55]]],
  reggae: [[[12, 37, 0.6], [13, 37, 0.5], [14, 48, 0.75], [15, 45, 0.8]], [[13, 48, 0.7], [14, 48, 0.7], [15, 43, 0.8]]],
};
const CRASH = new Set([49, 57]), HATS = new Set([42, 44, 46]);
const triplet = (ns) => { const f = ns.map((n) => n.t - Math.floor(n.t)); return f.filter((x) => Math.abs(x - 2 / 3) < 0.05).length > f.filter((x) => Math.abs(x - 0.5) < 0.05).length; };

// A part's bar moved from the chord it was played on to the one that is wanted: roots to roots, thirds to thirds
function reharm(ns, from, to, part) {
  if (from.root === to.root && from.pcs.every((x) => to.pcs.includes(x))) return ns;
  const used = new Set();
  return ns.map((n) => {
    const pc = n.p % 12, i = from.pcs.indexOf(pc), want = i >= 0 ? to.pcs[Math.min(i, to.pcs.length - 1)] : part === 'bass' ? to.root : to.pcs.slice().sort((a, b) => Math.min((a - pc + 12) % 12, (pc - a + 12) % 12) - Math.min((b - pc + 12) % 12, (pc - b + 12) % 12))[0];
    let p = nearestPitch(want, n.p, part === 'bass' ? 28 : 40, part === 'bass' ? 55 : 88);
    const k = Math.round(n.t * 16); while (used.has(k + ':' + p) && p < 84) p += 12; used.add(k + ':' + p);
    return { ...n, p };
  });
}

function arrangeBand(J, R, F, L, seed) {
  const { bpb } = J, { bars } = R, rand = rng(`song:${seed}:${J.style}`), st = STYLE[J.style] || STYLE.pop, out = Object.fromEntries(PARTS.map((p) => [p, []])), extra = { pad: [], horns: [] }, did = { fixed: 0, fills: 0 };
  // (does this bassist play the one? Then a bar that comes in late on it is a bar they were still finding the chord in)
  const onOne = mean(bars.filter((b) => b.band.bass.length).map((b) => (b.band.bass.some((n) => Math.abs(n.t - b.b * bpb) < 0.3) ? 1 : 0))) > 0.7;
  const rootAt = (bar) => { const ns = bar.band.bass.filter((n) => Math.abs(n.t - bar.b * bpb) < 0.3), c = chordOf(bar); return (!ns.length && !onOne) || ns.some((n) => n.p % 12 === c.root || n.p % 12 === c.bass); };
  const full = Object.fromEntries(PARTS.map((p) => [p, median(bars.map((b) => b.band[p].length).filter((x) => x)) || 0]));
  // the jam's bar this part is best taken from: the one you were playing over, unless the band wasn't there yet or was on
  // another chord; then the nearest thing it played well, moved to your chord
  const fills = (b) => b.band.drums.filter((n) => [41, 43, 45, 47, 48, 50].includes(n.p)).length >= 3;
  const source = (part, want, pos, hot) => {
    const ok = (b) => b.band[part].length >= Math.max(1, full[part] * (hot ? 0.6 : 0.4)) && (part !== 'bass' || rootAt(b)) && (part !== 'drums' || pos % 4 === 3 || !fills(b)) && !b.heard;
    if (ok(want)) return want;
    const c = bars.filter((b) => ok(b) && b.feel === want.feel).map((b) => [b, simBar(b, want, bpb) * 1.2 + ((b.b - F.phase) % 4 === pos % 4 ? 0.4 : 0) - Math.abs((b.energy ?? b.e) - (want.energy ?? want.e)) * 0.8 - Math.abs(b.b - want.b) * 0.004]).sort((x, y) => y[1] - x[1])[0];
    if (!c) return want; did.fixed++; return c[0];
  };
  const take = (part, srcBar, want, at, f) => { let ns = srcBar.band[part].map((n) => ({ ...n, t: n.t - srcBar.b * bpb })); if (part !== 'drums') { ns = ns.flatMap((n) => reharm([n], chordOf(srcBar, n.t), chordOf(want, n.t), part)); if (part !== 'bass') ns = settle(ns, want); } for (const n of ns) { const m = f ? f(n) : n; if (m) out[part].push({ ...m, t: Math.max(0, at * bpb + m.t), v: clamp(m.v, 0.04, 1) }); } };
  const shuffle = triplet(bars.flatMap((b) => b.band.drums)), snap = (x) => (shuffle && Math.abs(x % 4 - 2) < 0.01 ? x + 0.667 : x) / 4;
  // which comping part carries the first verse alone: the one that said more in the jam, so the room is real
  const says = (p) => sum(bars.map((b) => new Set(b.band[p].map((n) => Math.round(n.t * 4))).size)), lead = says('keys') >= says('guitar') * 0.6 ? 'keys' : 'guitar', other = lead === 'keys' ? 'guitar' : 'keys';
  const chordsAt = [];
  let at = 0, prevPad = null;
  const verse = L.list.find((x) => x.role === 'verse'), last = L.list.find((x) => x.last);
  for (const [si, s] of L.list.entries()) {
    s.at = at; if (s.role === 'intro') { const v = L.hook || verse.src; s.src = L.hook ? v.slice(0, s.bars) : v.slice(v.length >= s.bars ? v.length - s.bars : 0).slice(0, s.bars); while (s.src.length < s.bars) s.src.push(v[s.src.length % v.length]); s.mine = false; } else if (s.role === 'ending') continue; else if (s.role !== 'tag') s.mine = s.take.some((u) => u.play > 0);
    const nth = L.list.slice(0, si).filter((x) => x.role === s.role).length, next = L.list[si + 1];
    for (let i = 0; i < s.bars; i++) {
      const brk0 = s.role === 'bridge', want = bars[s.src[i]], b = at + i, half = i < s.bars / 2, end = i === s.bars - 1, hot = s.role === 'chorus';
      for (const c of want.chords) chordsAt.push({ beat: b * bpb + c.off, name: c.ch.name, ch: c.ch });
      // the drums
      const unit = brk0 && s.take[Math.floor(i / F.U)], d = unit?.bare ? want : source('drums', want, i, hot), quiet = s.role === 'verse' && nth === 0, brk = s.role === 'bridge';
      const tag = s.role === 'tag', inBreak = (brk && half && s.bars >= 4) || tag, second = s.role === 'verse' && nth > 0, climb = brk && !half ? 0.85 + (0.3 * (i - s.bars / 2 + 1)) / (s.bars / 2) : 1;
      if (!(s.role === 'intro' && half && s.bars >= 4 && J.style !== 'reggae')) take('drums', d, want, b, (n) => {
        if (CRASH.has(n.p) && !(hot && i === 0)) return null;                                    // (crashes are the arrangement's to give)
        if (inBreak && n.p !== 36 && !HATS.has(n.p) && n.p !== 51 && n.p !== 37) return null;     // the bridge drops to time and air
        if (inBreak) return n.p === 36 && n.t > 0.2 ? null : { ...n, v: n.v * 0.75 };
        if (quiet && half) return n.p === 46 ? { ...n, p: 42, v: n.v * 0.8 } : n.p === 40 ? null : { ...n, v: n.v * 0.86 };
        return { ...n, v: n.v * (hot ? (s.last ? 1.12 : 1.07) : s.role === 'intro' ? 0.85 : 0.94) * climb };
      }); else if (i > 0 || s.bars < 4) take('drums', d, want, b, (n) => (HATS.has(n.p) || n.p === 51 || n.p === 70 ? { ...n, v: n.v * 0.8 } : null));
      if (hot && st.lift) for (const k of s.last ? [0, 2, 4, 6, 8, 10, 12, 14] : st.lift[1]) if (k / 4 < bpb) out.drums.push({ p: st.lift[0], t: b * bpb + snap(k), d: 0.1, v: (k % 4 === 0 ? 0.5 : 0.4) * (0.94 + 0.12 * rand()) });
      if (s.last && ['funk', 'pop', 'reggae'].includes(J.style)) for (const k of [4, 12]) if (k / 4 < bpb) out.drums.push({ p: 39, t: b * bpb + k / 4, d: 0.1, v: 0.6 });
      if (second && J.style !== 'jazz') for (const k of [2, 6, 10, 14]) if (k / 4 < bpb) out.drums.push({ p: 70, t: b * bpb + snap(k), d: 0.1, v: 0.32 * (0.94 + 0.12 * rand()) });
      if (i === 0 && (hot || second || tag)) { out.drums = out.drums.filter((n) => !(CRASH.has(n.p) && Math.abs(n.t - b * bpb) < 0.1) && !(HATS.has(n.p) && Math.abs(n.t - b * bpb) < 0.06)); out.drums.push({ p: 49, t: b * bpb, d: 1, v: hot ? 0.85 : 0.6 }); if (!out.drums.some((n) => n.p === 36 && Math.abs(n.t - b * bpb) < 0.1)) out.drums.push({ p: 36, t: b * bpb, d: 0.2, v: 0.85 }); }
      if (s.last && s.bars >= 8 && i === s.bars / 2) out.drums.push({ p: 57, t: b * bpb, d: 1, v: 0.75 });
      // a fill into the next section, unless the drummer already played one there
      const busy = d.band.drums.filter((n) => [41, 43, 45, 47, 48, 50].includes(n.p) || (n.p === 38 && n.t - d.b * bpb > bpb - 1.05)).length >= 3;
      if (end && !busy && bpb === 4) {
        const set = FILLS[J.style] || FILLS.pop, f = set[next.role === 'chorus' || next.role === 'ending' ? 0 : 1], from = b * bpb + Math.min(...f.map((x) => x[0])) / 4 - 0.05; did.fills++;
        out.drums = out.drums.filter((n) => n.t < from || n.t >= (b + 1) * bpb || n.p === 36);
        for (const [k, p, v] of f) out.drums.push({ p, t: b * bpb + (shuffle && Number.isInteger(k) && k % 4 === 2 ? k + 0.667 : k) / 4, d: 0.2, v: v * (0.95 + 0.1 * rand()) * (s.role === 'intro' ? 0.85 : 1) });
        if (!f.some(([k]) => k === 12)) out.drums.push({ p: 36, t: b * bpb + 3, d: 0.2, v: 0.6 });
      }
      // the bass comes in half way through the intro, holds long notes in the bridge
      if (!(s.role === 'intro' && half && s.bars >= 4)) { if (inBreak) for (const c of want.chords) out.bass.push({ p: nearestPitch(c.ch.root, 36, 28, 47), t: b * bpb + c.off, d: ((want.chords[want.chords.indexOf(c) + 1]?.off ?? bpb) - c.off) * 0.95, v: 0.6 }); else take('bass', source('bass', want, i, hot), want, b, (n) => ({ ...n, v: n.v * (hot ? 1.04 : 0.96) })); }
      // one comping part in verse one, both after; the bridge's first half leaves only what holds the chord
      for (const p of [lead, other]) {
        if (tag && p === lead && !J.audio && chordal(want.mine) && out.bass.length) continue;    // (your chords are the harmony there)
        if (p === other && ((s.role === 'verse' && nth === 0) || s.role === 'intro' || inBreak)) continue;
        take(p, source(p, want, i, hot && p === lead), want, b, (n) => ({ ...n, v: n.v * (hot ? 1.1 : inBreak ? 0.8 : 0.95) * climb }));
      }
      // what holds the chords: the choruses, the bridge, the second half of a second verse
      if (st.pad && (hot || brk || tag || (second && !half)) && !(hot && nth === 0 && L.list.filter((x) => x.role === 'chorus').length > 2 && half)) want.chords.forEach((c, k) => { const v = voice(c.ch.pcs.slice(0, 4), [55, 76], prevPad); prevPad = v; const len = (want.chords[k + 1]?.off ?? bpb) - c.off; for (const p of v) extra.pad.push({ p, t: b * bpb + c.off, d: len * 0.98, v: hot ? 0.55 : 0.42 }); });
      if (st.horns && (hot || (second && i % 4 === 3))) { const c = (off) => voice([...new Set([chordOf(want, off).root, ...chordOf(want, off).pcs])].slice(0, 4), [58, 77], prevPad), hits = i % 4 === 3 ? [[2, 0.3, 0.7], [shuffle ? 2.667 : 2.5, 1.2, 0.8]] : i % 2 === 0 ? [[0, 0.3, 0.75]] : []; for (const [t, d2, v] of hits) { const ps = c(t); prevPad = ps; for (const p of ps) extra.horns.push({ p, t: b * bpb + t, d: d2, v }); } }
    }
    at += s.bars;
  }
  // a breath before the two entrances that matter: the band clears out from under the fill, a beat before verse one, two
  // before the last chorus
  for (const [s, len] of [[L.list.find((x) => x.role === 'verse'), 1], [last, bpb >= 4 ? 2 : 1]]) {
    const z = s.at * bpb, a = z - len; if (s.at < 2) continue;
    for (const [k, ns] of [...PARTS.slice(1).map((p) => [p, out[p]]), ...Object.entries(extra)]) { const left = ns.filter((n) => n.t < a - 0.05 || n.t >= z - 0.05); for (const n of left) if (n.t < a && n.t + n.d > a) n.d = Math.max(0.05, a - n.t); if (out[k]) out[k] = left; else extra[k] = left; }
  }
  // the ending: everyone on the one, once, and it rings
  const E = L.list.at(-1), lastBar = bars[last.src.at(-1)], tonic = R.key ? parsePc(R.key.root) : chordOf(bars[last.src[0]]).root;
  const said = E.src ? chordOf(bars[E.src[0]]) : null, home = said || bars.flatMap((b) => b.chords.map((c) => c.ch)).filter((c) => c.root === tonic).sort((a, b) => a.pcs.length - b.pcs.length)[0] || (R.key ? parseChord(R.key.root + (isMinorKey(R.key) ? 'm' : ''), R.key) : chordOf(lastBar));
  E.at = at; E.bars = 2; E.home = home; const t = at * bpb, ring = 2 * bpb - 0.5;
  chordsAt.push({ beat: t, name: home.name, ch: home });
  out.drums.push({ p: 36, t, d: 0.3, v: 0.95 }, { p: 49, t, d: 4, v: 0.9 }, { p: ['jazz', 'lofi', 'neosoul'].includes(J.style) ? 51 : 57, t, d: 4, v: 0.7 });
  const low = nearestPitch(home.root, 33, 28, 45); out.bass.push({ p: low, t, d: ring, v: 0.9 });
  const near = (p) => out[p].filter((n) => n.t > t - 2 * bpb).map((n) => n.p);
  for (const p of ['keys', 'guitar']) if (out[p].length) { const v = voice(home.pcs.slice(0, 4), p === 'keys' ? [52, 74] : [52, 72], near(p).length ? [...new Set(near(p))].slice(-4) : null); v.forEach((q, k) => out[p].push({ p: q, t: t + (p === 'guitar' ? k * 0.02 : 0), d: ring, v: 0.75 })); }
  if (extra.pad.length) for (const q of voice(home.pcs.slice(0, 4), [55, 76], prevPad)) extra.pad.push({ p: q, t, d: ring, v: 0.6 });
  if (extra.horns.length) for (const q of voice(home.pcs.slice(0, 4), [58, 77], prevPad)) extra.horns.push({ p: q, t, d: 0.5, v: 0.85 });
  // one hit at a time a drum, one note at a time a bass
  for (const p of PARTS) { const seen = new Map(); out[p] = out[p].sort((a, b) => a.t - b.t || a.p - b.p).filter((n) => { const k = n.p, x = seen.get(k); if (x != null && n.t - x < 0.04) return false; seen.set(k, n.t); return true; }); }
  out.bass.forEach((n, i) => { const m = out.bass[i + 1]; if (m && n.t + n.d > m.t && m.t > n.t + 0.03) n.d = Math.max(0.05, m.t - n.t); });
  return { out, extra, chordsAt, bars: at + 2, lead, other, did, style: st };
}

// The last word on harmony is what your hands were on: under a chord you hold, a band note a semitone from one of yours
// that isn't in your chord either moves to the nearest note that is
function yieldTo(B, mine) {
  const grips = gripsOf(mine.slice().sort((a, b) => a.t - b.t)).filter((g) => new Set(g.map((n) => n.p % 12)).size >= 3).map((g) => ({ a: g[0].t, z: median(g.map((n) => n.t + n.d)), pcs: [...new Set(g.map((n) => n.p % 12))] }));
  let moved = 0;
  for (const [part, ns] of [...PARTS.slice(1).map((p) => [p, B.out[p]]), ...Object.entries(B.extra)]) for (const n of ns) {
    const pc = n.p % 12, hit = grips.find((g) => Math.min(g.z, n.t + n.d) - Math.max(g.a, n.t) > Math.min(0.3, n.d * 0.6) && !g.pcs.includes(pc) && g.pcs.some((x) => [1, 11].includes((x - pc + 12) % 12)));
    if (!hit) continue;
    // (held over from before your change: let go at the change instead)
    if (n.t < hit.a - 0.3) { n.d = Math.max(0.05, hit.a - n.t); moved++; continue; }
    n.p = hit.pcs.map((x) => nearestPitch(x, n.p, part === 'bass' ? 28 : 40, part === 'bass' ? 55 : 88)).sort((x, y) => Math.abs(x - n.p) - Math.abs(y - n.p))[0]; moved++;
  }
  for (const k of ['keys', 'guitar']) { const seen = new Set(); B.out[k] = B.out[k].filter((n) => { const id = Math.round(n.t * 32) + ':' + n.p; return !seen.has(id) && seen.add(id); }); }
  return moved;
}

/* ------------------------------------------------------------------------------------------ your take */
// The runs of your part that are one piece of tape: [{ from (jam bar), to, at (song bar) }]
function runsOf(J, L) {
  const runs = [];
  for (const s of L.list) if (s.src && (s.mine || s.role === 'ending')) s.src.forEach((b, i) => { const at = s.at + i, r = runs[runs.length - 1]; if (r && r.to === b && r.at + (r.to - r.from) === at) r.to = b + 1; else runs.push({ from: b, to: b + 1, at }); });
  return runs;
}
function placeNotes(J, runs, songBars) {
  const { bpb, you } = J, clips = []; let tidied = 0, most = 0;
  // what counts as a slip: against their own feel (a player 20 ms behind all night is a player, not a mistake)
  const grid = (t) => { const f = t - Math.floor(t); let best = 0, d = 9; for (const g of [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1]) if (Math.abs(f - g) < d) { d = Math.abs(f - g); best = g; } return Math.floor(t) + best; };
  const offs = you.map((n) => [n.t, n.t - grid(n.t)]), leanAt = (t) => median(offs.filter((x) => Math.abs(x[0] - t) < 6).map((x) => x[1])) || 0;
  for (const [k, r] of runs.entries()) {
    const a = r.from * bpb, z = r.to * bpb; let ns = you.filter((n) => n.t >= a - LEAN && n.t < z - LEAN).map((n) => ({ ...n, t: n.t - a }));
    // one chord moves as one: by its first note
    for (let i = 0; i < ns.length;) { let j = i + 1; while (j < ns.length && ns[j].t - ns[i].t < 0.09) j++; const off = ns[i].t - grid(ns[i].t) - leanAt(ns[i].t + a); if (Math.abs(off) > 0.085 && Math.abs(off) < 0.125) { for (let m = i; m < j; m++) ns[m].t -= off / 2; tidied++; most = Math.max(most, Math.abs(off / 2)); } i = j; }
    const early = r.at > 0 && ns.some((n) => n.t < 0) ? 0.125 : 0, next = runs[k + 1], start = r.at * bpb - early;
    const stop = next ? next.at * bpb : songBars * bpb, hold = Math.max(z - a, Math.min(stop - r.at * bpb, Math.max(0, ...ns.map((n) => n.t + n.d))));
    ns = ns.map((n) => ({ ...n, t: Math.max(0, r4(n.t + early)) })); if (!ns.length) continue;
    clips.push({ start, length: r4(hold + early), notes: ns });
  }
  for (let i = 0; i + 1 < clips.length; i++) clips[i].length = r4(Math.min(clips[i].length, clips[i + 1].start - clips[i].start));
  return { clips, tidied, most };
}

// A recording can't be moved to another tempo, so the song has yours: each bar takes the seconds it took you, and the bars
// you aren't in take their neighbour's
function tempoOf(J, L, runs, songBars) {
  const { bpb } = J, src = new Array(songBars).fill(null);
  for (const r of runs) for (let b = r.from; b < r.to; b++) if (r.at + b - r.from < songBars) src[r.at + b - r.from] = b;
  if (!J.audio || J.tempo.length < 2) { const from = runs.length ? runs.flatMap((r) => Array.from({ length: r.to - r.from }, (_, i) => J.bpmOver((r.from + i) * bpb, (r.from + i + 1) * bpb))) : [J.tempo[0].bpm]; return { tempo: Math.round(median(from) * 10) / 10, map: null, range: [Math.min(...from), Math.max(...from)] }; }
  const known = src.map((b, i) => (b == null ? null : i)).filter((x) => x != null), near = (i) => (known.length ? src[known.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))] : 0);
  const anchors = [{ beat: 0, sec: 0 }]; let sec = 0; const add = (beat, s) => { const a = anchors[anchors.length - 1]; if (beat - a.beat > 1e-6) anchors.push({ beat: r4(beat), sec: s }); };
  for (let i = 0; i < songBars; i++) {
    const b = src[i], a = (b ?? near(i)) * bpb;
    if (b != null) for (const x of J.tempo) if (x.beat > a + 0.01 && x.beat < a + bpb - 0.01) add(i * bpb + x.beat - a, sec + J.secAt(x.beat) - J.secAt(a));
    sec += J.secAt(a + bpb) - J.secAt(a); add((i + 1) * bpb, sec);
  }
  // (anchors that say nothing new go: a straight line needs two)
  const keep = anchors.filter((x, i, A) => { if (!i || i === A.length - 1) return true; const p = A[i - 1], q = A[i + 1]; return Math.abs((x.sec - p.sec) / (x.beat - p.beat) - (q.sec - x.sec) / (q.beat - x.beat)) > 1e-7; });
  const bpm = keep.slice(1).map((x, i) => ((x.beat - keep[i].beat) * 60) / (x.sec - keep[i].sec));
  if (keep.length < 3 || checkAnchors(keep)) return { tempo: median(bpm), map: null, range: [Math.min(...bpm), Math.max(...bpm)] };
  return { tempo: mapNominal(keep), map: { anchors: keep }, range: [Math.min(...bpm), Math.max(...bpm)] };
}
function placeAudio(J, runs, T, songBars) {
  const { bpb, player } = J, pre = 0.02, clips = [], at0 = player.start || 0, end = at0 + (player.length || J.n * bpb), secs = +player.assetInfo?.duration || Infinity;
  for (const r of runs) {
    const a = Math.max(at0, r.from * bpb), z = Math.min(end, r.to * bpb); if (z - a < 0.25) continue;
    let start = r.at * bpb + (a - r.from * bpb), off = (player.offset || 0) + J.secAt(a) - J.secAt(at0), len = z - a;
    // a hair early, so the pick isn't cut off the downbeat (in beats, at the tempo the song has just there)
    const lead = start > 0 && off >= pre ? (pre * J.bpmOver(a, a + 1)) / 60 : 0; start -= lead; off -= lead ? pre : 0; len += lead;
    if (off >= secs) continue;
    clips.push({ start: r4(start), length: r4(len), offset: Math.round(off * 1e5) / 1e5 });
  }
  for (let i = 0; i + 1 < clips.length; i++) clips[i].length = r4(Math.min(clips[i].length, clips[i + 1].start - clips[i].start));
  if (clips.length) { const c = clips[clips.length - 1]; c.length = r4(Math.min(c.length, songBars * bpb - c.start)); }
  return clips;
}

/* ------------------------------------------------------------------------------------------ the mix */
// How loud a part will be before anyone has rendered it, in LU over the test phrase its rig's fader was set with (rigs.js
// LEVEL): its notes' energy a second where it plays. TOUCH is how much louder an instrument gets as it is played harder
// (energy goes as velocity to this power), fitted to renders at three velocities; an amp that is breaking up evens it out.
// PHRASE is the phrase's own energy at power 2 and its velocity. OVER is where the song sits each part against its
// level under you in the jam: you forward, the comping back. Real parts land within about 2 LU of it.
const TOUCH = { 'core.ep': 2.9, 'core.piano': 3.8, 'core.grand': 3, 'core.upright': 3, 'core.organ': 0.6, 'core.guitar': 2, 'core.eguitar': 3, 'core.bassguitar': 1.2, 'core.ebass': 0.7, 'core.bass': 1.2, 'core.drumroom': 1.6, 'core.drums': 1.5 };
const PHRASE = { drums: [1.25, 0.65], bass: [-2.39, 0.75], keys: [1.13, 0.6], guitar: [-3.26, 0.6], you: [0.38, 0.65] }, OVER = { you: 2.2, drums: 1.5, bass: 2, keys: 0.5, guitar: -0.5 };
function louder(part, notes, spb, bpb, gear = {}) {
  if (!notes.length) return -60;
  const k = (gear.inserts || []).some((x) => /^amp\./.test(x.device)) ? 1 : TOUCH[gear.device] ?? 2, live = new Set(notes.map((n) => Math.floor(n.t / bpb))).size * bpb * spb, [e, v] = PHRASE[part];
  const size = (n) => (part !== 'drums' ? Math.min(1.2, n.d * spb + 0.12) : HATS.has(n.p) || n.p === 70 || n.p === 54 ? 0.06 : n.p === 36 ? 0.8 : 0.5);
  return 10 * Math.log10(sum(notes.map((n) => n.v ** k * size(n))) / live) - (e + 10 * (k - 2) * Math.log10(v));
}

/* ------------------------------------------------------------------------------------------ the song */
export function sessionToSong(session, { seed = 1, assets = null } = {}) {
  const J = readSession(session), R = readBars(J, assets), { told, ending } = toldBars(J), never = !R.bars.some((b) => b.playing);
  const F = findUnits(J, R, told), cast = castParts(F, J), L = layOut(J, R, F, cast), used = placeTakes(J, F, cast, L), { bpb } = J;
  if (never) L.list = L.list.map((s) => ({ ...s, name: s.name }));
  // an ending you called: the bar the band hit together is the song's, with what you played on it
  const E = L.list.at(-1), hit = endBar(J, R, ending); if (hit != null && !never) E.src = hit + 1 < J.n ? [hit, hit + 1] : [hit];
  L.hook = never ? null : findHook(J, R, L);
  // no ending called: the band falls away, the first two bars of the hook come round once more, and then the last hit
  const lastC = L.list.find((s) => s.last), bye = (L.hook || lastC.src || []).slice(0, 2);
  if (!never && hit == null && J.n >= 12 && bye.length === 2 && bye.some((b) => R.bars[b].playing)) L.list.splice(-1, 0, { role: 'tag', name: 'Tag', src: bye, bars: 2, mine: true });
  const B = arrangeBand(J, R, F, L, seed), runs = never ? [] : runsOf(J, L), T = tempoOf(J, L, runs, B.bars), spb = 60 / T.tempo;
  const rig = session?.rig?.drums?.device ? session.rig : rigFor(J.style, { player: J.audio ? 'audio' : 'keys', light: true }), r0 = rigFor(J.style, { player: J.audio ? 'audio' : 'keys', light: true });
  const mine = J.audio ? { clips: placeAudio(J, runs, T, B.bars), tidied: 0, most: 0 } : placeNotes(J, runs, B.bars);
  if (!J.audio) yieldTo(B, mine.clips.flatMap((c) => c.notes.map((n) => ({ ...n, t: n.t + c.start, d: Math.min(n.d, c.length - n.t) }))));
  const P = build(J, R, L, B, T, { rig, r0, mine, never, spb });
  const plan = { bars: B.bars, seconds: P.seconds, tempo: T.tempo, tempoFrom: T.range.map(r1), chords: B.chordsAt.map(({ beat, name }) => ({ beat, name })), unused: 0, tidied: mine.tidied,
    sections: L.list.map((s) => ({ name: s.name, role: s.role, bar: s.at + 1, bars: s.bars, from: s.src && (s.mine || s.role === 'ending') && !never ? spans(s.src) : [], bandFrom: s.src ? spans(s.src) : [], chords: s.src && s.role !== 'ending' ? wordsOf(s.src.map((b) => R.bars[b])) : [B.chordsAt.at(-1).name] })) };
  const kept = new Set(L.list.filter((s) => s.src && s.role !== 'intro').flatMap((s) => s.src)); plan.unused = R.bars.filter((b) => b.playing && !kept.has(b.b)).length;
  return { project: P.project, summary: tell(J, R, F, L, B, T, { cast, mine, plan, never, hit, kept, extras: P.extras, used }), plan };
}
const spans = (src) => { const out = []; for (const b of src) { const l = out[out.length - 1]; if (l && l[1] === b) l[1] = b + 1; else out.push([b + 1, b + 1]); } return out; };

// The bar of the agreed last hit: where the band's last crash or its last long note landed, if you were still there
function endBar(J, R, ending) {
  if (!ending) return null; const { bars } = R;
  for (let b = bars.length - 1; b > Math.max(0, bars.length - 6); b--) { if (bars.slice(b + 1).some((y) => y.onsets > 1)) return null; const x = bars[b], on = (n) => Math.abs(n.t - b * J.bpb) < 0.15; if (x.playing && (J.audio || x.mine.some(on)) && (x.band.drums.some((n) => CRASH.has(n.p) && on(n)) || x.band.bass.some((n) => n.d >= 2 && on(n)))) return b; }
  return null;
}

function build(J, R, L, B, T, { rig, r0, mine, never, spb }) {
  const { bpb } = J, end = B.bars * bpb, ids = (list) => (list || []).map((x) => ({ device: x.device, params: { ...x.params }, on: x.on !== false, by: HOUSE, ...(x.key ? { key: x.key } : {}) })), tracks = [], extras = [];
  const nid = (ns, by) => idNotes({ id: 'c_x', notes: ns.map((n) => ({ p: n.p, t: r4(n.t), d: r4(Math.max(0.03, n.d)), v: Math.round(n.v * 1000) / 1000, ...(by ? { by } : {}) })) }).notes;
  // a clip a section, named for it, so the arrangement can be read and moved
  const cut = (ns, name) => L.list.map((s) => { const a = s.at * bpb, z = a + s.bars * bpb, x = ns.filter((n) => n.t >= a - 1e-6 && n.t < z - 1e-6).map((n) => ({ ...n, t: n.t - a })); return x.length ? { id: 'c', kind: 'notes', start: a, length: s.bars * bpb, by: HOUSE, name: `${name}: ${s.name.toLowerCase()}`, notes: nid(x) } : null; }).filter(Boolean);
  // (set by the choruses: that is where everyone plays at once)
  const loud = L.list.filter((s) => s.role === 'chorus'), inLoud = (n) => loud.some((s) => n.t >= s.at * bpb - LEAN && n.t < (s.at + s.bars) * bpb - LEAN);
  const G = (part, notes, gear) => { const hot = notes.filter(inLoud); return r1(clamp((gear.gain || 0) + clamp(OVER[part] - louder(part, hot.length ? hot : notes, spb, bpb, gear), -8, 8), -24, 8)); };
  const lane = (points) => ({ points: points.map(([t, v, c]) => ({ t: r4(Math.max(0, t)), v: r1(v), ...(c ? { c } : {}) })), by: HOUSE });
  // a fader that sits back in the verses, a little less in the second, climbs through the bridge, comes up a beat before
  // each chorus and keeps its last bit for the last one
  const seat = (s, i) => (s.last || s.role === 'ending' ? 0 : s.role === 'chorus' ? 0.25 : s.role === 'verse' && L.list.slice(0, i).some((x) => x.role === 'verse') ? 0.8 : s.role === 'tag' ? 0.7 : 1);
  const ride = (g, back) => { const p = []; let v = g; L.list.forEach((s, i) => { const to = g - back * seat(s, i), t = s.at * bpb; if (i) p.push([t - (to > v ? 1 : 0.01), v]); p.push([t, to]); v = to; if (s.role === 'bridge') { v = g - back * 0.4; p.push([t + (s.bars * bpb) / 2, to], [t + s.bars * bpb - 1.01, v]); } }); return lane(p); };
  const you = rig.you?.inserts || rig.you?.device ? rig.you : r0.you, by = J.player.standIn ? HOUSE : 'you';
  // your fader, ridden by section: a little under half of the difference to the choruses back, so a soft verse is still heard, and never
  // so far up that the choruses don't stand well over it (4 dB as the velocities
  // read, less as it renders: a driven sound evens out how hard you played)
  const db = (b) => 20 * Math.log10(R.rec[b].rms + 1e-5), follow = (g, notes) => { const e = L.list.map((s) => (!s.mine ? null : J.audio ? mean(s.src.filter((b) => db(b) > -50).map(db)) : louder('you', notes.filter((n) => n.t >= s.at * bpb - LEAN && n.t < (s.at + s.bars) * bpb - LEAN), spb, bpb, you))), ref = L.list.map((s, i) => (s.role === 'chorus' ? e[i] : null)).filter((x) => x != null && x > -50), mid = ref.length ? mean(ref) : 0, p = []; L.list.forEach((s, i) => { const d = !ref.length || e[i] == null || e[i] <= -50 ? 0 : s.role === 'tag' ? -2 : clamp(s.role === 'chorus' ? (mid - e[i]) * 0.45 : Math.min((mid - e[i]) * 0.35, mid - e[i] - 4), -3, 3); if (i) p.push([s.at * bpb - 0.5, p[p.length - 1][1]]); p.push([s.at * bpb, g + d]); }); return p.some((x) => Math.abs(x[1] - g) > 0.4) ? { auto: { gain: lane(p) } } : {}; };
  // where you play the chorus no harder than the verse, the band has to make the difference
  const part = (role) => { const x = J.audio ? [] : mine.clips.flatMap((c) => c.notes.map((n) => ({ ...n, t: n.t + c.start }))).filter((n) => L.list.some((s) => s.role === role && n.t >= s.at * bpb - LEAN && n.t < (s.at + s.bars) * bpb - LEAN)); return x.length ? louder('you', x, spb, bpb, you) : null; };
  const pv = part('verse'), pc = part('chorus'), more = never || pv == null || pc == null ? 0.8 : clamp(0.6 * (3 - (pc - pv)), 0, 2.4);
  if (!never && mine.clips.length) {
    // a recording is trimmed to the level the rig's amp was set for (rigs.js: about -18 LUFS in), so it breaks up as it should
    const trim = J.audio && R.rec ? r1(clamp(-18 - (median(L.list.filter((x) => x.mine && x.role === 'chorus').flatMap((x) => x.src.filter((b) => db(b) > -50).map(db))) || -18), -12, 12)) : 0;
    if (J.audio) tracks.push({ id: 't_you', name: 'You', kind: 'audio', inserts: ids(you.inserts), gain: r1((you.gain || 0) + OVER.you), pan: 0, by, ...(R.rec ? follow(r1((you.gain || 0) + OVER.you)) : {}), clips: mine.clips.map((c) => ({ id: 'c', kind: 'audio', ...c, asset: J.player.asset, gain: trim, by, name: 'Your take' })) });
    else { const all = mine.clips.flatMap((c) => c.notes.map((n) => ({ ...n, t: n.t + c.start }))), sound = J.player.sound?.device ? J.player.sound : you; tracks.push({ id: 't_you', name: 'You', kind: 'instrument', instrument: { device: sound.device || 'core.ep', params: { ...(sound.params || {}) } }, inserts: ids(you.inserts), gain: G('you', all, you), pan: 0, by, ...follow(G('you', all, you), all), clips: mine.clips.map((c) => ({ id: 'c', kind: 'notes', start: r4(c.start), length: c.length, by, name: 'Your take', notes: nid(c.notes) })) }); }
  }
  for (const p of PARTS) {
    const ns = B.out[p]; if (!ns.length) continue; const gear = rig[p]?.device ? rig[p] : r0[p], g = G(p, ns, gear), inserts = ids(gear.inserts);
    if (p === 'drums') inserts.push({ device: 'core.drumbus', params: { attack: 5, squash: 0.3, comp_attack: 25, comp_release: 180, drive: 0.1, mix: 0.8 }, on: true, by: HOUSE });
    // the bass gives way to the kick for a moment, so both are heard
    if (p === 'bass') inserts.push({ device: 'core.ducker', params: { mode: 0, depth: 3, attack: 2, hold: 10, release: 110, thresh: -30, key_lo: 30, key_hi: 150 }, on: true, by: HOUSE, key: { track: 't_drums' } });
    tracks.push({ id: `t_${p}`, name: NAME[p], kind: 'instrument', instrument: { device: gear.device, params: { ...gear.params } }, inserts, gain: g, pan: gear.pan || 0, by: HOUSE, clips: cut(ns, NAME[p]), ...(p === 'drums' ? { auto: { gain: ride(g, 2.2 + more) } } : p === 'bass' ? { auto: { gain: ride(g, 1.8 + more) } } : { auto: { gain: ride(g, 2.4 + more) } }) });
  }
  const air = () => ({ device: 'core.verb', params: { size: 0.6, decay: 2.2, mix: 0.22, lowcut: 300 }, on: true, by: HOUSE });
  if (B.extra.pad.length) { const [name, device, params] = B.style.pad, g = PAD_GAIN[device] ?? -14; extras.push(name.toLowerCase()); tracks.push({ id: 't_pad', name, kind: 'instrument', instrument: { device, params: { ...params } }, inserts: [{ device: 'core.eq', params: { hp: 260, midf: 2000, mid: -2, q: 0.7 }, on: true, by: HOUSE }, { device: 'core.width', params: { width: 1.3 }, on: true, by: HOUSE }], gain: g, pan: 0, by: HOUSE, clips: cut(B.extra.pad, name), auto: { gain: lane(L.list.flatMap((s) => (s.role === 'verse' ? [[s.at * bpb, g - 5], [(s.at + s.bars) * bpb - 0.01, g - 3]] : s.role === 'tag' ? [[s.at * bpb, g - 3]] : s.role === 'bridge' ? [[s.at * bpb, g - 4], [(s.at + s.bars) * bpb - 0.01, g + 1]] : s.role === 'chorus' ? [[s.at * bpb, g - (s.last ? 0 : 1.5)], [(s.at + s.bars) * bpb - 0.01, g]] : s.role === 'ending' ? [[s.at * bpb, g], [end, g - 6]] : []))) } }); }
  if (B.extra.horns.length) { extras.push('horns'); tracks.push({ id: 't_horns', name: 'Horns', kind: 'instrument', instrument: { device: 'core.brass', params: { horn: 0, players: 1, bite: 0.6, scoop: 0.25, breath: 0.3, vibrato: 0.1, attack: 0.02, release: 0.1 } }, inserts: [{ device: 'core.eq', params: { hp: 220 }, on: true, by: HOUSE }, air()], gain: PAD_GAIN.horns, pan: -0.15, by: HOUSE, clips: cut(B.extra.horns, 'Horns') }); }
  // the hook's own sound: your top line, quoted in the intro before you come in and tucked under you at the top of each
  // chorus; the last chorus has all of your part on it, an octave away
  const last = L.list.find((s) => s.last);
  if (!J.audio && !never && mine.clips.length) {
    const all = mine.clips.flatMap((c) => c.notes.map((n) => ({ ...n, t: n.t + c.start }))), within = (s, bars = s.bars) => all.filter((n) => n.t >= s.at * bpb - LEAN && n.t < (s.at + bars) * bpb - LEAN).map((n) => ({ ...n, t: Math.max(0, n.t - s.at * bpb) })), full = within(last);
    const dev = J.player.sound?.device === 'core.mallets' ? 'core.ep' : 'core.mallets', clips = [];
    if (full.length) {
      const put = (s, ns, v) => { const up = median(ns.map((n) => n.p)) < 70 ? 12 : 0; if (ns.length) clips.push({ id: 'c', kind: 'notes', start: s.at * bpb, length: s.bars * bpb, by: HOUSE, name: `Double: ${s.name.toLowerCase()}`, notes: nid(ns.map((n) => ({ ...n, p: Math.min(100, n.p + up), v: clamp(n.v * v, 0.05, 1) }))) }); };
      const intro = L.list[0], line = L.hook ? L.hook.slice(0, intro.bars).flatMap((b, i) => topLine(R.bars[b].mine).map((n) => ({ ...n, t: Math.max(0, n.t - b * bpb + i * bpb) }))) : [];
      put(intro, line.filter((n) => n.t < intro.bars * bpb - 1).map((n) => ({ ...n, d: Math.min(n.d, intro.bars * bpb - 1 - n.t) })), 0.85); if (line.length) extras.push('hook');
      const early = L.list.filter((s) => s.role === 'chorus' && !s.last); for (const s of early) put(s, topLine(within(s, Math.min(4, s.bars))), 1); if (early.some((s) => within(s, 4).length)) extras.push('tops');
      put(last, full, 0.7); extras.push('double');
      tracks.push({ id: 't_double', name: 'Double', kind: 'instrument', instrument: { device: dev, params: dev === 'core.ep' ? { voice: 0, trem: 0.1 } : DOUBLE[J.style] || DOUBLE.pop }, inserts: [{ device: 'core.eq', params: { hp: 250 }, on: true, by: HOUSE }, air()], gain: r1(PAD_GAIN.double - clamp(louder('you', full, spb, bpb), -4, 6)), pan: 0.25, by: HOUSE, clips });
    }
  }
  for (const t of tracks) { t.mute = false; t.solo = false; t.arm = false; }
  const mapSecs = T.map ? T.map.anchors.at(-1).sec : end * spb;
  const project = createProject({ title: `${{ neosoul: 'Neo-soul', lofi: 'Lo-fi' }[J.style] || J.style[0].toUpperCase() + J.style.slice(1)} jam${R.key ? ` in ${R.key.root}${isMinorKey(R.key) ? ' minor' : ''}` : ''}`, tempo: T.tempo, meter: J.meter.slice(), key: R.key || { root: 'C', scale: 'major' }, tracks, loop: { on: false, start: 0, end },
    sections: L.list.map((s) => ({ id: 's', name: s.name, start: s.at * bpb, length: s.bars * bpb })), ...(T.map ? { tempoMap: T.map } : {}),
    ...(J.audio ? { assets: { [J.player.asset]: { kind: 'audio', name: 'Your take', ...(J.player.assetInfo || {}) } } } : {}),
    master: { gain: 0, clip: 'clean', inserts: [{ device: 'core.comp', params: { threshold: -12, ratio: 1.4, attack: 30, release: 220, knee: 8, auto: 0, makeup: 0 }, on: true, by: HOUSE }, { device: 'core.limiter', params: { gain: MASTER_PUSH, ceiling: -1.2, release: 120 }, on: true, by: HOUSE }] } });
  project.meta.authors = { [HOUSE]: { kind: 'house' }, ...(by === 'you' ? { you: { kind: 'human' } } : {}) };
  let k = 0; for (const t of project.tracks) for (const c of t.clips) c.id = `c_${k++}`;
  return { project: cleanProject(stableIds(project, `liveband:${J.style}:${J.n}:${J.you.length}`)), extras, seconds: mapSecs };
}
const PAD_GAIN = { 'core.strings': -8, 'core.pad': -9, 'core.organ': -10, horns: -9, double: -4 }, MASTER_PUSH = 1;
const DOUBLE = { funk: { }, pop: { } };

// The summary alone, for a screen or an agent that only wants to say what was done
export const summaryLines = (session, opts) => sessionToSong(session, opts).summary;

/* ------------------------------------------------------------------------------------------ what was done, in words */
function tell(J, R, F, L, B, T, { cast, mine, plan, never, hit, kept, extras }) {
  const out = [], bar = (b) => b + 1, time = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`, list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
  const chorus = L.list.find((s) => s.role === 'chorus'), verse = L.list.find((s) => s.role === 'verse'), last = L.list.find((s) => s.last), where = (s) => list([...new Set(spans(s.src).map(([a, z]) => (a === z ? `bar ${a}` : `bars ${a} to ${z}`)))]);
  const shape = list(L.list.map((s) => s.name.toLowerCase()));
  if (never) { out.push(`You sat this one out, so it is the band on its own: ${plan.bars} bars, ${time(plan.seconds)}, with room on top for you.`); out.push(`It goes ${shape}.`); } else {
    out.push(`${plan.bars} bars, ${time(plan.seconds)}, made from ${plural(J.n, 'bar')} of jam: ${shape}.`);
    out.push(cast.why === 'told' ? `The chorus is where you called it, ${where(chorus)}.` : cast.why === 'changes' ? `The chorus is ${where(chorus)}: other chords${mean(cast.chorus.map((u) => u.e)) > mean(cast.verse.map((u) => u.e)) + 0.1 ? ', and you lean in there' : ''}.` : cast.why === 'harder' ? `The chorus is ${where(chorus)}, where you played hardest.` : `You played one part all the way, so the band makes the chorus: it is your ${where(chorus)} with more under it.`);
    const times = new Map(); for (const b of L.list.filter((s) => s.mine && s.src).flatMap((s) => s.src)) times.set(b, (times.get(b) || 0) + 1); const again = [...times.values()].filter((x) => x > 1).length;
    out.push(`Your part is as you played it${mine.tidied ? `, apart from ${plural(mine.tidied, 'late or early hit')} moved half way to the beat, ${Math.round((mine.most * 60000) / T.tempo)} ms at most` : ''}${again ? `; ${plural(again, 'bar')} of it ${again === 1 ? 'is' : 'are'} used more than once` : ''}.${plan.unused ? ` ${plural(plan.unused, 'bar')} of the jam didn't make it.` : ''}`);
  }
  const one = NAME[B.lead].toLowerCase(), adds = extras.filter((x) => !['double', 'hook', 'tops'].includes(x)), v2 = L.list.filter((s) => s.role === 'verse')[1], also = [...B.extra.pad, ...B.extra.horns].some((n) => v2 && n.t >= v2.at * J.bpb && n.t < (v2.at + v2.bars) * J.bpb), bits = [];
  if (B.out[B.lead].length && B.out[B.other].length) bits.push(`only ${one}, bass and drums ${never ? 'in the first verse' : 'behind you in the first verse'}`);
  if (adds.length) bits.push(`${adds[0] === 'horns' ? 'horns' : adds[0] === 'organ bed' ? 'an organ bed' : adds[0] === 'pad' ? 'a pad' : 'strings'} in ${list([...(also ? ['verse 2'] : []), L.list.filter((s) => s.role === 'chorus').length > 1 ? 'the choruses' : 'the chorus', ...(L.list.some((s) => s.role === 'bridge') && adds[0] !== 'horns' ? ['the bridge'] : [])])}`);
  if (extras.includes('double')) bits.push(`your part doubled in the last chorus`);
  if (extras.includes('hook')) out.push(`The intro quotes your top line from ${where({ src: L.hook.slice(0, L.list[0].bars) })} on ${J.player.sound?.device === 'core.mallets' ? 'electric piano' : 'mallets'} before you come in.`);
  if (bits.length) out.push(`${bits.length > 1 ? 'The band is thinned and thickened to give it a shape' : 'The arrangement'}: ${list(bits)}.`);
  const br = L.list.find((s) => s.role === 'bridge'); if (br) out.push(`The bridge drops to time and long bass notes for ${plural(Math.ceil(br.bars / 2), 'bar')}, then the band comes back in and climbs.`);
  const tag = L.list.find((s) => s.role === 'tag'); if (tag) out.push(`After the last chorus the band falls away and ${where(tag)} of yours ${tag.src.length === 1 ? 'comes' : 'come'} round once more.`);
  if (T.range[1] / T.range[0] > 1.02) out.push(T.map ? `You moved between ${r1(T.range[0])} and ${r1(T.range[1])} BPM, and the song moves with you.` : `You moved between ${r1(T.range[0])} and ${r1(T.range[1])} BPM; the song sits at ${r1(T.tempo)}.`);
  out.push(hit != null && !never ? `It ends on the hit you called, bar ${bar(hit)}, and rings.` : `It ends on ${B.chordsAt.at(-1).name}, the band on the one together, and rings.`);
  return out;
}
