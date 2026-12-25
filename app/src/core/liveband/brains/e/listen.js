// The band's attention to the player [core]: attacks grouped into strokes, how hard they lean in, whether they are
// mid-phrase, breathing or done, where in the bar their hands usually are (so the band can plan round them), the motifs
// they play, and how their clock drifts against the band's.
import { clamp } from './theory.js';

export function createListener({ swing8 = () => false } = {}) {
  const strokes = [], held = new Map(), motifs = [], hist = new Map();
  let energy = 0.35, level = 0, levelAt = -99, any = false, firstAt = null, phraseFrom = 0, lastStroke = -99, soundTill = -99, bank = 0, lickAt = -99;
  // the player's clock: phase (beats late) and rate (beats late per beat), an alpha-beta filter fed by their attacks
  let lean = 0, spread = 0.01, phase = null, rate = 0, clockAt = 0, seen = 0;

  function clock(t, line) {
    // where they are against the grid, counted on from where they were heading (so a rush can pass a sixteenth unlost)
    const q = swing8() ? 1 : 4, dt = phase == null ? 0 : clamp(t - clockAt, 0, 4), want = phase == null ? 0 : phase + rate * dt, e = t - Math.round((t - want) * q) / q, miss = e - want;
    if (Math.abs(miss) > (line && q === 1 ? 0.13 : 0.1)) return;
    seen++; clockAt = t; if (phase == null) { phase = e; return; }
    // misses that all lean one way are a drift; misses both ways are hands
    lean = lean * 0.75 + 0.25 * miss; spread = spread * 0.75 + 0.25 * Math.abs(miss); const k = spread > 1e-5 ? Math.min(1, Math.abs(lean) / spread) ** 2 : 0;
    phase += rate * dt + (0.16 + 0.25 * k) * miss; rate = clamp(rate + (0.012 + 0.16 * k) * miss * Math.min(1, dt * 1.5), -0.03, 0.03);
  }
  function mark(t, v) { const s = Math.round(t * 4), b = Math.floor(s / 16); if (!hist.has(b)) hist.set(b, new Float32Array(16)); const h = hist.get(b); h[s - b * 16] = Math.max(h[s - b * 16], v); if (hist.size > 160) hist.delete(hist.keys().next().value); }

  const self = {
    strokes, held, motifs,
    on(ev, pcs = null) {
      const v = clamp(ev.v ?? 0.6, 0, 1), t = ev.beat; any = true; firstAt ??= t;
      const l = strokes[strokes.length - 1];
      if (l && t - l.t < 0.12) { l.v = Math.max(l.v, v); if (ev.p != null) l.ps.push(ev.p); l.n = l.ps.length; if (ev.id != null && ev.p != null) held.set(ev.id, { p: ev.p, t, v }); return l; }
      const s = { t, v, ps: ev.p != null ? [ev.p] : [], n: 1, pad: !!pcs, end: null, i: strokes.length };
      if (pcs) s.n = 3;
      if (ev.id != null && ev.p != null) held.set(ev.id, { p: ev.p, t, v });
      // a phrase begins after a breath
      if (t - Math.max(lastStroke, 0) > 1.4 || !strokes.length) phraseFrom = t;
      strokes.push(s); lastStroke = t; mark(t, v); if (!pcs) clock(t, true);
      if (strokes.length > 1200) strokes.splice(0, 400);
      return s;
    },
    // an ear heard which pitch an attack was, a moment later
    pitched(t, p) { const s = strokes.findLast((x) => Math.abs(x.t - t) < 0.03); if (s && !s.ps.length) { const l = strokes[strokes.indexOf(s) - 1], at = l && l.ps.length ? l.ps[0] : 67; let q = p; while (q - at > 6) q -= 12; while (at - q > 6) q += 12; s.ps.push(q < 55 ? q + 12 : q > 84 ? q - 12 : q); } },
    off(ev) { const h = held.get(ev.id); if (h) { held.delete(ev.id); soundTill = Math.max(soundTill, ev.beat); h.e = ev.beat; const s = strokes.findLast((x) => Math.abs(x.t - h.t) < 0.13); if (s) s.end = Math.max(s.end ?? 0, ev.beat); } },
    chroma(ev) { level = ev.level; levelAt = ev.beat; if (ev.level > 0.06) { any = true; firstAt ??= ev.beat; } },
    get energy() { return energy; }, get any() { return any; }, get firstAt() { return firstAt; }, get lastAt() { return lastStroke; }, get phraseFrom() { return phraseFrom; },
    rest: (now) => now - lastStroke,
    // called once a sixteenth
    tick(now, prior = 0.38) {
      const near = strokes.filter((s) => s.t > now - 5), hot = near.filter((s) => s.t > now - 1.1);
      let e = null;
      if (near.length) { let a = 0, w = 0; for (const s of near) { const k = Math.exp(-(now - s.t) / 2); a += s.v * k; w += k; } e = clamp((a / w - 0.28) / 0.6, 0, 1) * 0.82 + 0.18 * Math.min(1, near.length / 14); if (hot.length >= 2) e = Math.max(e, clamp((Math.max(...hot.map((s) => s.v)) - 0.3) / 0.62, 0, 1) * 0.85); }
      else if (now - levelAt < 1) e = clamp(level, 0, 1);
      if (e == null) energy += (Math.min(energy, prior) - energy) * (now - lastStroke > 6 ? 0.05 : 0.015);
      else energy += (e - energy) * (e > energy ? 0.3 : 0.075);
      lick(now);
      // a phrase that has ended goes in the memory
      if (now - lastStroke > 0.95 && bank < lastStroke && strokes.length) { bank = lastStroke; self.keep(phraseFrom, lastStroke); }
      else if (now - Math.max(bank, phraseFrom) > 8.3) { const to = Math.floor(now * 4) / 4 - 0.25; self.keep(Math.max(bank, phraseFrom), to); bank = to; }
    },
    // remember what they just said: its rhythm (sixteenths or triplets from its own bar line), and its line
    keep(from, to) {
      const ss = strokes.filter((s) => s.t >= from - 0.02 && s.t <= to + 0.02); if (!ss.length) return;
      // a lick inside comping: the last run of single notes; else the phrase, by its top notes
      let run = [], best = []; for (const s of ss) { if (s.n <= 2 && s.ps.length && !s.pad) { if (run.length && s.t - run[run.length - 1].t > 1.3) run = []; run.push(s); if (run.length >= best.length) best = run.slice(); } else run = []; }
      const lick = best.length >= 3, src = lick ? best : ss.filter((s) => s.ps.length); if (src.length < 2) return;
      let tail = src.filter((s) => s.t > src[src.length - 1].t - 3.6).slice(-8); if (tail.length < 3) tail = src.slice(-4); const t0 = tail[0].t, home = Math.floor(t0 / 2 + 0.03) * 2;
      const notes = tail.map((s, i) => ({ t: quant(s.t, swing8()) - home, p: Math.max(...s.ps), v: s.v, d: clamp((s.end ?? s.t + 0.4) - s.t, 0.1, 2) }));
      const out = notes.filter((n, i) => i === 0 || n.t > notes[i - 1].t);
      if (out.length < 2) return;
      motifs.push({ at: t0, notes: out, lick, moves: new Set(out.map((n) => n.p)).size > 1, used: 0, len: out[out.length - 1].t - out[0].t });
      if (motifs.length > 24) motifs.splice(6, 1);
    },
    // how likely an attack is at this beat (0..1), from what they did there lately and one form ago
    expect(beat, loop = 16) {
      const s = Math.round(beat * 4), b = Math.floor(s / 16), k = s - b * 16; let a = 0, w = 0;
      for (const [d, x] of [[1, 1], [2, 1.1], [3, 0.6], [4, 1.8], [8, 1.2], [loop / 4, 1.6]]) { const past = b - d; if (past < Math.floor((firstAt ?? 0) / 4) || past * 4 + 3.9 > lastKnown()) continue; const h = hist.get(past); a += x * (h && h[k] > 0 ? 1 : 0); w += x; }
      return w ? a / w : 0.3;
    },
    // they were there every time this place in the four bars came round
    always(beat) { const s = Math.round(beat * 4), b = Math.floor(s / 16); return [4, 8, 12].every((d) => { const h = hist.get(b - d); return h && h[s - b * 16] > 0; }); },
    // the chance they leave [from, from+len) open
    openness(from, len, loop) {
      let m = 0, n = 0, a = 0, k = 0; for (let t = from; t < from + len - 1e-6; t += 0.25) { m += self.expect(t, loop); n++; const s = Math.round(t * 4) - 64; if (s / 4 >= (firstAt ?? 0) - 0.1) { k++; const h = hist.get(Math.floor(s / 16)); if (h && h[((s % 16) + 16) % 16] > 0) a++; } }
      // what they did four bars ago says more about a silence than the average does
      const all = 1 - clamp((m / n) * 3.2, 0, 1); return k === n ? 0.35 * all + 0.65 * (1 - clamp((a / n) * 3.2, 0, 1)) : all;
    },
    // where their hands always are: steps played in most of the last bars
    habit(bar) { const out = new Float32Array(16); let n = 0; for (let d = 1; d <= 6; d++) { const h = hist.get(bar - d); if (bar - d < 0) break; n++; if (h) for (let i = 0; i < 16; i++) out[i] += h[i] > 0 ? 1 : 0; } if (n) for (let i = 0; i < 16; i++) out[i] /= n; return out; },
    // a riff: the same low line three bars running, as intervals over each bar's root, or null
    riff(bar, rootAt) {
      const of = (b) => { const m = new Map(), r = rootAt(b * 4); for (const s of strokes) if (s.ps.length && s.t > b * 4 - 0.12 && s.t < b * 4 + 3.88) { const k = quant(s.t - b * 4, swing8()); let iv = Math.min(...s.ps) - r; iv = ((iv % 12) + 12) % 12; m.set(k, iv); } return m; };
      const A = of(bar - 1), B = of(bar - 2), C = of(bar - 3); if (A.size < 3) return null;
      const same = [...A].filter(([k, iv]) => B.get(k) === iv || C.get(k) === iv); if (same.length < 3 || same.length < A.size * 0.75) return null;
      return same.map(([t, iv]) => ({ t, iv })).sort((a, b) => a.t - b.t);
    },
    // comping (chords), or one line
    mode(now) { const r = strokes.filter((s) => s.t > now - 9); if (!r.length) return 'quiet'; const c = r.reduce((a, s) => a + (s.n >= 3 || s.pad ? 1 : s.n === 2 ? 0.6 : 0), 0); return c / r.length > 0.28 ? 'chords' : r.some((s) => s.ps.length) ? 'line' : 'rhythm'; },
    talking(now) { return now - lastStroke < 1.05; },
    register(now) { const r = strokes.filter((s) => s.t > now - 8 && s.ps.length); if (!r.length) return null; const top = r.map((s) => Math.max(...s.ps)).sort((a, b) => a - b); return top[top.length >> 1]; },
    // a small correction to the tempo, or 0: follow the rate, and close a gap wider than a pocket
    drift() { if (seen < 14 || phase == null) return 0; const gap = Math.abs(phase) > 0.045 ? (phase - Math.sign(phase) * 0.03) * 0.13 : 0; return clamp(-(rate + gap), -0.02, 0.02); },
    // the band took the correction: the player's clock is measured against the new one
    took(x) { rate += x; }, get phase() { return phase; },
  };
  // a lick over their own chords: the top note walks while the hand keeps going. Remembered the moment it ends.
  function lick(now) {
    const n = strokes.length; if (n < 4) return; let i = n - 1; const top = (s) => (s.ps.length && !s.pad ? Math.max(...s.ps) : null);
    if (now - strokes[i].t < 0.55 && top(strokes[i]) === top(strokes[i - 1])) i--; else if (now - strokes[i].t < 0.55) return;
    const run = [strokes[i]]; while (i > 0 && strokes[i].t - strokes[i - 1].t <= 1.02 && run.length < 9 && top(strokes[i]) != null && top(strokes[i - 1]) != null && top(strokes[i]) !== top(strokes[i - 1])) run.unshift(strokes[--i]);
    if (run.length < 4 || run[0].t <= lickAt + 0.05 || !run.some((s) => s.n >= 3)) return; lickAt = run[run.length - 1].t;
    if (self.mode(now) !== 'chords') return; const t0 = run[0].t, home = Math.floor(t0 / 2 + 0.03) * 2;
    motifs.push({ at: lickAt, notes: run.map((s) => ({ t: quant(s.t, swing8()) - home, p: top(s), v: s.v, d: 0.25 })), lick: true, moves: true, used: 0, len: lickAt - t0 });
  }
  function lastKnown() { return Math.max(lastStroke + 40, 0); }
  return self;
}
// nominal positions: straight sixteenths, or in a swung style the triplet a long-short pair lands on (.5 is its "and")
export function quant(t, swing8) {
  const b = Math.floor(t + 0.09), f = t - b, c = swing8 ? [[0, 0], [1 / 3, 1 / 3], [0.5, 0.5], [2 / 3, 0.5], [1, 1]] : [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]];
  let best = c[0]; for (const x of c) if (Math.abs(x[0] - f) < Math.abs(best[0] - f)) best = x;
  return b + best[1];
}
