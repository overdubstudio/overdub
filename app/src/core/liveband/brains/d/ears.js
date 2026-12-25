// The band's ears [core]: what the player is doing right now, from their attacks alone. How loud, how busy, where in the
// bar they lean, whether a phrase is under way or over, how far behind or ahead they sit, and how fast they are really
// going. Everything is measured on the band's grid; nothing here decides what to play.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), mod = (x, n) => ((x % n) + n) % n;

export function createEars({ bpb = 4, tempo = 100, s8 = 0.5 }) {
  const map = [{ beat: 0, sec: 0, bpm: tempo }];
  const segAt = (b) => { let t = map[0]; for (let i = map.length - 1; i >= 0; i--) if (map[i].beat <= b) { t = map[i]; break; } return t; };
  const secAt = (b) => { const t = segAt(b); return t.sec + (b - t.beat) * 60 / t.bpm; };
  const S = {
    onsets: [], held: new Map(), notes: [], first: null, last: -99, lastV: 0, energy: null, usual: 0.6, avgV: 0.6, swing: null, straight: 0,
    lean: new Float64Array(Math.round(bpb * 4)), shape: new Float64Array(Math.round(bpb * 4)), barsHeard: 0, offset: 0, spread: 0, chordal: 0, gaps: [], phraseStart: null, quiet: {}, level: null,
  };
  const cur = { bar: -1, steps: new Float64Array(Math.round(bpb * 4)) };
  let grid = s8;
  // the grid position an attack was aimed at: sixteenths, or the swung eighth and triplets when the groove swings
  function aim(b) {
    const q = Math.floor(b), f = b - q, tri = grid > 0.57, spots = tri ? [0, 1 / 3, grid, 1] : [0, 0.25, 0.5, 0.75, 1];
    let best = 0; for (const s of spots) if (Math.abs(s - f) < Math.abs(best - f)) best = s;
    return q + best;
  }
  function onset(ev) {
    S.last = ev.beat; const o = S.onsets[S.onsets.length - 1], v = ev.v == null ? 0.6 : ev.v;
    if (o && ev.beat - o.beat < 0.09) { o.v = Math.max(o.v, v); o.n++; if (ev.p != null) { o.lo = Math.min(o.lo, ev.p); o.hi = Math.max(o.hi, ev.p); } S.lastV = o.v; mark(o); return; }
    if (S.track == null || (o && ev.beat - o.beat > 5)) S.track = 0;
    const at = aim(ev.beat - S.track), n = { beat: ev.beat, sec: secAt(ev.beat), at, sure: grid <= 0.57 || Math.abs(at - Math.round(at)) < 0.01, v, n: 1, lo: ev.p ?? 60, hi: ev.p ?? 60 };
    if (S.first == null) S.first = ev.beat;
    if (o && ev.beat - o.beat > 1.6) { S.gaps.push({ from: o.beat, to: ev.beat }); if (S.gaps.length > 12) S.gaps.shift(); S.phraseStart = ev.beat; }
    if (S.phraseStart == null) S.phraseStart = ev.beat;
    if (n.sure) S.track = clamp(S.track + (ev.beat - at - S.track) * 0.3, -0.35, 0.35);   // (aimed from where they have been landing, so a player pulling away is not mistaken for one on the next sixteenth)
    S.onsets.push(n); if (S.onsets.length > 160) S.onsets.splice(0, 60);
    S.lastV = v; mark(n);
    // eighths: swung or straight? only an attack between .42 and .75 says
    const f = ev.beat - Math.floor(ev.beat); if (f > 0.4 && f < 0.72) S.swing = S.swing == null ? f : S.swing + (f - S.swing) * 0.15;
  }
  function mark(o) { const b = Math.floor(o.at / bpb + 1e-6); if (b === cur.bar) { const i = mod(Math.round((o.at - b * bpb) * 4), cur.steps.length); cur.steps[i] = Math.max(cur.steps[i], o.v); } }
  const since = (b, n) => S.onsets.filter((o) => o.beat > b - n && o.beat <= b);
  return {
    S, secAt, segAt,
    setGrid: (x) => { grid = x; },
    hear(ev) {
      if (ev.type === 'off') { const h = S.held.get(ev.id); if (h) h.end = ev.beat; S.held.delete(ev.id); return; }
      if (ev.type === 'chroma') { S.level = S.level == null ? ev.level : S.level + (ev.level - S.level) * 0.12; S.audio = ev.beat; return; }
      if (ev.type !== 'on') return;
      if (ev.p != null) { const n = { id: ev.id, p: ev.p, v: ev.v, beat: ev.beat, end: null }; S.held.set(ev.id, n); S.notes.push(n); if (S.notes.length > 260) S.notes.splice(0, 100); }
      onset(ev);
    },
    bar(b) {   // a bar went by: learn where the player leans, and whether this place in the cycle is a rest of theirs
      if (cur.bar >= 0 && cur.bar < b) {
        const any = cur.steps.some((x) => x > 0), rate = S.barsHeard < 2 ? 0.55 : 0.3;
        if (any) { const mean = [...cur.steps].filter((x) => x).reduce((a, x, _, l) => a + x / l.length, 0); for (let i = 0; i < cur.steps.length; i++) { S.shape[i] += ((cur.steps[i] ? 1 : 0) - S.shape[i]) * rate; S.lean[i] += (cur.steps[i] / mean - S.lean[i]) * rate; } S.barsHeard++; }
        S.quiet[cur.bar] = !any || cur.steps.reduce((a, x) => a + (x ? 1 : 0), 0) <= 1;
      }
      cur.bar = b; cur.steps.fill(0); for (const o of S.onsets) mark(o);
    },
    // attacks a beat, and loudness, over the last few beats
    density: (now) => since(now, 4).length / 4,
    // How hard they are playing: loudness first, busyness a little, read against the way people actually play (0.3 to
    // 0.95 velocity). It jumps up at once and lets go slowly, because a breath between phrases is not a diminuendo.
    listen(now) {
      const r = since(now, 3); if (!r.length) { if (S.energy != null && now - S.last > 6) S.energy += (0.3 - S.energy) * 0.01; return S.energy; }
      let w = 0, x = 0; for (const o of r) { const k = Math.exp(-(now - o.beat) / 2) * (0.4 + o.v); w += k; x += k * o.v; }
      const v = x / w, d = Math.min(1, S.onsets.length ? since(now, 4).length / 14 : 0), e = clamp((v - 0.3) / 0.62, 0, 1) * 0.82 + d * 0.2;
      S.avgV += (v - S.avgV) * 0.01;
      // two attacks running that are plainly somewhere else: that is a decision, not a wobble
      const two = S.onsets.slice(-2), jump = two.length === 2 && now - two[0].beat < 3 && two.every((o) => Math.abs(o.v - S.usual) > 0.2 && Math.sign(o.v - S.usual) === Math.sign(two[1].v - S.usual)); if (jump) { const x = clamp(((two[0].v + two[1].v) / 2 - 0.3) / 0.62, 0, 1) * 0.82 + d * 0.2; S.energy = S.energy == null ? x : S.energy + (x - S.energy) * 0.5; S.usual += (v - S.usual) * 0.1; return S.energy; }
      S.usual += (v - S.usual) * 0.06; S.energy = S.energy == null ? e : S.energy + (e - S.energy) * (e > S.energy ? 0.22 : 0.1);
      return S.energy;
    },
    active: (t) => t - S.last < 1.1,
    since: (now) => now - S.last,
    // Would they be resting in this bar, going by the last times round? (2, 4 or 8 bar cycles, seen at least twice)
    restingAt(b) { for (const c of [4, 2, 8]) { const q = [b - c, b - 2 * c]; if (q.every((x) => S.quiet[x] === true)) return true; if (q.every((x) => S.quiet[x] === false)) return false; } return S.quiet[b - 4] === true && S.quiet[b - 3] !== S.quiet[b - 4]; },
    // (over a swing groove only the attacks on the beat count: a straight eighth and a late one can't be told apart)
    // the player's own tempo and where they sit, from a line through their last attacks (grid beat against seconds)
    clock(now) {
      const r = S.onsets.filter((o) => o.sure && o.beat > now - 11 && o.beat <= now); if (r.length < (grid > 0.57 ? 6 : 7) || r[r.length - 1].beat - r[0].beat < 5) return null;
      let sw = 0, sx = 0, sy = 0; const W = (o) => (Math.abs(o.at - Math.round(o.at)) < 1e-6 ? 1 : 0.45) * Math.exp((o.beat - now) / 7);
      for (const o of r) { const w = W(o); sw += w; sx += w * o.sec; sy += w * o.at; } const mx = sx / sw, my = sy / sw;
      let a = 0, b = 0; for (const o of r) { const w = W(o); a += w * (o.sec - mx) * (o.at - my); b += w * (o.sec - mx) ** 2; } if (b < 1e-6) return null;
      const rate = a / b; let e = 0; for (const o of r) e += W(o) * (o.at - (my + rate * (o.sec - mx))) ** 2;
      const near = r.slice(-6), off = near.map((o) => o.beat - o.at).sort((x, y) => x - y)[near.length >> 1];
      return { bpm: rate * 60, sd: Math.sqrt(e / sw) / rate, offset: off };
    },
    setTempo(from, bpm) { const s = secAt(from); map.push({ beat: from, sec: s, bpm }); if (map.length > 400) map.splice(0, 100); },
  };
}
