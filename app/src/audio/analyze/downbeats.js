// Downbeats and the meter (spec 0014 R13): which beat is the 1, and 3 or 4 beats a bar, decided together. Every beat gets
// a few independent readings: how hard the lows hit, how hard the whole mix hits, the lows against the rest (a kick on
// the 1 and 3, a snare or a comping hand on the others), and how far the harmony moves there (the chroma of the beat
// against the beat before, two beats against two, and the bass's own beat against beat). Each reading becomes a rank
// among the 24 beats either side, so one crash or one loud passage counts for its place in the order and no more. Each
// of the seven answers (3 beats and three places for the 1, 4 beats and four) is scored by how the average bar of each
// reading, folded that way, looks like a bar that starts on the 1. A bar folded the wrong way averages out flat, which
// is why the meter needs no test of its own. The score is in spreads of the reading per beat, scaled so three and four
// beats a bar have the same noise. Few weights, set by hand in round numbers.
//
//   downbeatsOf(times, { bands, fps, chroma }) -> { bpb, cum (beat count per beat: gaps counted in beats), phase
//       (cum % bpb at the 1), alt, altBpb (the runner-up), margin (how far ahead), sure (it would bet on it),
//       scores: { 3: [3 phases], 4: [4 phases] } }
// Pure, Float64.

const WEIGH = { low: 1, full: 0.5, kit: 0.5, harm: 1.5 };
// what a bar looks like from the 1, for each reading: accents fall away most on the 2, a chord change is on the 1
const unit = (t) => { const m = t.reduce((a, b) => a + b, 0) / t.length, c = t.map((x) => x - m), r = Math.sqrt(c.reduce((a, b) => a + b * b, 0)); return c.map((x) => x / r); };
const ACCENT = { 3: unit([1, -0.65, -0.35]), 4: unit([1, -0.7, 0.1, -0.4]) };
const SHAPE = {
  low: ACCENT, full: ACCENT,
  kit: { 3: unit([1, -0.5, -0.5]), 4: unit([1.2, -1, 0.8, -1]) },
  harm: { 3: unit([1, -0.5, -0.5]), 4: unit([1, -0.4, -0.2, -0.4]) },
};
// sure when the lead is this wide. Rhythm and harmony pulling apart narrows it by a share of the dissent, and a song
// under 100 beats has said less
const SURE = 0.6, DISSENT = 0.5, BEATS = 100;
// most songs are in four, so a near tie goes there
const FOUR = 0.2;
const NEAR = 24;

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

// each value's place among its neighbours, -1..1
function ranks(xs) {
  const n = xs.length, w = 2 * NEAR + 1;
  return xs.map((x, i) => {
    const a = Math.max(0, Math.min(i - NEAR, n - w)), b = Math.min(n, a + w);
    let lo = 0, eq = 0;
    for (let j = a; j < b; j++) { if (xs[j] < x - 1e-12) lo++; else if (xs[j] <= x + 1e-12) eq++; }
    return (2 * lo + eq) / (b - a) - 1;
  });
}

function away(A, B) {
  let ab = 0, aa = 0, bb = 0;
  for (let k = 0; k < 12; k++) { ab += A[k] * B[k]; aa += A[k] * A[k]; bb += B[k] * B[k]; }
  return aa > 1e-9 && bb > 1e-9 ? 1 - ab / Math.sqrt(aa * bb) : 0;
}

function readings(times, { bands, fps, chroma }) {
  const n = times.length, end = (i) => (i < n - 1 ? times[i + 1] : 2 * times[n - 1] - times[n - 2]);
  const hit = bands.map((band) => {
    const p = times.map((t) => { const f = Math.round(t * fps); let m = 0; for (let j = Math.max(0, f - 2); j <= f + 2 && j < band.length; j++) if (band[j] > m) m = band[j]; return m; });
    const level = (median(p) + p.reduce((a, b) => a + b, 0) / n) / 2 + 1e-9;
    return p.map((x) => Math.log(1 + (3 * x) / level));
  });
  // a beat's chroma as shares, square-rooted so one loud note is not the whole chord
  const share = (c, t0, t1) => { const v = c.sum(t0, t1); let s = 0; for (let p = 0; p < 12; p++) s += v[p]; for (let p = 0; p < 12; p++) v[p] = s > 1e-9 ? Math.sqrt(v[p] / s) : 0; return v; };
  const treble = times.map((t, i) => share(chroma.treble, t + 0.06, end(i)));
  const bass = times.map((t, i) => { const d = end(i) - t; return share(chroma.bass, t + 0.12 * d + 0.05, t + 0.85 * d + 0.03); });
  const two = (i) => treble[i].map((x, p) => x + treble[i + 1][p]);
  const t1 = ranks(times.map((_, i) => (i ? away(treble[i - 1], treble[i]) : 0)));
  const t2 = ranks(times.map((_, i) => (i < 2 || i > n - 2 ? 0 : away(two(i - 2), two(i)))));
  const b1 = ranks(times.map((_, i) => (i ? away(bass[i - 1], bass[i]) : 0)));
  const r = hit.map(ranks);
  return {
    low: r[0],
    full: ranks(times.map((_, i) => hit[0][i] + hit[1][i] + hit[2][i] + hit[3][i])),
    kit: r[0].map((x, i) => x - (r[1][i] + r[2][i] + r[3][i]) / 3),
    harm: t1.map((x, i) => x + 0.5 * t2[i] + 0.5 * b1[i]),
  };
}

export function downbeatsOf(times, ctx) {
  const n = times.length;
  // the beat count: a gap of more than one beat (free time, a missed beat) counts the beats it would hold
  const cum = new Array(n).fill(0);
  const d = times.map((t, i) => (i ? t - times[i - 1] : 0));
  for (let i = 1; i < n; i++) {
    const loc = median(d.slice(Math.max(1, i - 4), Math.min(n, i + 5))) || d[i];
    cum[i] = cum[i - 1] + Math.max(1, Math.round(d[i] / loc));
  }
  if (n < 8) return { bpb: 4, cum, phase: 0, alt: null, altBpb: 4, margin: 0, sure: false, scores: { 3: [0, 0, 0], 4: [0, 0, 0, 0] } };
  const R = readings(times, ctx);
  const all = [];
  for (const m of [3, 4]) for (let p = 0; p < m; p++) all.push({ m, p, beat: 0, harm: 0, sum: 0 });
  for (const k of Object.keys(WEIGH)) {
    const x = R[k], spread = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / n) || 1;
    for (const m of [3, 4]) {
      const bar = new Float64Array(m), count = new Float64Array(m);
      for (let i = 0; i < n; i++) { bar[cum[i] % m] += x[i] / spread; count[cum[i] % m]++; }
      for (const h of all) {
        if (h.m !== m) continue;
        let z = 0;
        for (let j = 0; j < m; j++) { const q = (h.p + j) % m; z += (SHAPE[k][m][j] * bar[q]) / Math.max(1, count[q]); }
        h[k === 'harm' ? 'harm' : 'beat'] += WEIGH[k] * z * Math.sqrt(4 / m);
      }
    }
  }
  for (const h of all) h.sum = h.beat + h.harm + (h.m === 4 ? FOUR : 0);
  const [a, b] = all.slice().sort((x, y) => y.sum - x.sum || y.m - x.m || x.p - y.p);
  const lead = a.sum - b.sum, dissent = Math.max(0, b.beat - a.beat, b.harm - a.harm);
  const margin = Math.max(0, lead - DISSENT * dissent) * Math.min(1, Math.sqrt(n / BEATS));
  const scores = { 3: all.slice(0, 3).map((h) => h.sum), 4: all.slice(3).map((h) => h.sum) };
  return { bpb: a.m, cum, phase: a.p, alt: b.p, altBpb: b.m, margin, sure: margin >= SURE, scores };
}
