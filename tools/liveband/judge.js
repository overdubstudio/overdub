// What can be counted about how a band played with someone (tools/liveband/sim.js run -> numbers). Counting finds what is
// wrong; it can't say what is good. Ranges a real band sits in are in the comments, and a number outside them is a
// question, not a verdict.
import { parseChord } from '../../app/src/core/jam.js';
import { scalePcs } from '../../app/src/core/music.js';

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
function corr(a, b) { const ma = mean(a), mb = mean(b); let n = 0, x = 0, y = 0; a.forEach((v, i) => { n += (v - ma) * (b[i] - mb); x += (v - ma) ** 2; y += (b[i] - mb) ** 2; }); return x > 1e-9 && y > 1e-9 ? n / Math.sqrt(x * y) : NaN; }

export function judge(run) {
  const { notes, you, chart, scene } = run, bars = scene.bars, N = (part) => notes.filter((n) => n.part === part && n.t < bars * 4);
  const pitched = notes.filter((n) => n.part !== 'drums' && n.t < bars * 4), drums = N('drums'), bass = N('bass');
  const chordAt = (t) => { let c = chart[0]; for (const x of chart) if (x.beat <= t + 0.1) c = x; return parseChord(c.name); };
  const key = new Set(scalePcs(scene.key));
  // rub: share of accompaniment time (strong or long notes) a semitone from the chord really being played, and not in it
  let rub = 0, wt = 0, right = 0, rw = 0;
  for (const n of pitched) { const c = chordAt(n.t), pc = n.p % 12, w = Math.min(2, n.d) * (Math.abs(n.t - Math.round(n.t)) < 0.1 ? 1 : 0.4); wt += w; if (!c.pcs.includes(pc) && (!key.has(pc) || c.pcs.some((x) => (pc - x + 12) % 12 === 1))) rub += w; if (n.part === 'bass' && Math.abs(n.t % 4) < 0.15) { rw++; if (pc === c.root || pc === c.bass) right++; } }
  // how long after a chord change the bass has it (beats; under 1 is following, near 0 is knowing)
  const lag = chart.slice(1).filter((c, i) => c.name !== chart[i].name && c.beat < bars * 4 - 4).map((c) => { const ch = parseChord(c.name), h = bass.find((n) => n.t >= c.beat - 0.3 && n.t < c.beat + 8 && n.p % 12 === ch.root); return h ? Math.max(0, h.t - c.beat) : 8; });
  // does the band rise and fall with the player: notes x loudness per bar against the player's energy
  const perBar = (ns) => Array.from({ length: bars }, (_, b) => ns.filter((n) => Math.floor(n.t / 4) === b).reduce((a, n) => a + n.v, 0));
  const E = Array.from({ length: bars }, (_, b) => scene.energyAt(b * 4)), warm = 4;
  const follow = corr(perBar(notes).slice(warm), E.slice(warm));
  // room: do keys and guitar play less while the player does (ratio of their attacks per beat with the player / without)
  const busy = (b) => you.some((n) => n.t < b + 1 && n.t >= b); let a = 0, an = 0, q = 0, qn = 0;
  const comp = pitched.filter((n) => n.part !== 'bass'), at = new Set(comp.map((n) => n.part + Math.round(n.t * 4)));
  const cnt = (b) => [...at].filter((k) => { const t = +k.replace(/\D+/, '') / 4; return t >= b && t < b + 1; }).length;
  for (let b = 16; b < bars * 4; b++) { if (busy(b)) { a += cnt(b); an++; } else { q += cnt(b); qn++; } }
  // the groove: how alike neighbouring bars are (0.6-0.92 a groove; 1 a loop; under 0.5 a drummer lost)
  const cells = (b) => new Set(drums.filter((n) => Math.floor((n.t + 0.06) / 4) === b).map((n) => n.p + ':' + Math.round((n.t - b * 4) * 4)));
  const like = []; for (let b = 1; b < bars; b++) { const x = cells(b - 1), y = cells(b); if (x.size && y.size) like.push([...x].filter((k) => y.has(k)).length / Math.max(x.size, y.size)); }
  // bass attacks on a kick
  const kicks = drums.filter((n) => n.p === 36 || n.p === 35), lock = mean(bass.map((n) => (kicks.some((k) => Math.abs(k.t - n.t) < 0.07) ? 1 : 0)));
  // can hands and feet do it: at most two hand hits at once, bass one note at a time, keys within ten notes, guitar six
  const group = (ns, tol = 0.03) => { const g = []; for (const n of ns) { const l = g[g.length - 1]; if (l && n.t - l[0].t < tol) l.push(n); else g.push([n]); } return g; };
  const hand = group(drums.filter((n) => ![36, 35, 44].includes(n.p))).filter((g) => new Set(g.map((n) => n.p)).size > 2).length;
  const cannot = hand + group(bass).filter((g) => g.length > 1).length + group(N('guitar')).filter((g) => g.length > 6 || Math.max(...g.map((n) => n.p)) - Math.min(...g.map((n) => n.p)) > 28).length + group(N('keys')).filter((g) => g.length > 10).length
    + bass.filter((n) => n.p < 23 || n.p > 62).length + N('guitar').filter((n) => n.p < 40 || n.p > 88).length;
  const sd = (ns) => { const v = ns.map((n) => n.v), u = mean(v); return Math.sqrt(mean(v.map((x) => (x - u) ** 2))); };
  return {
    rub: r2(rub / wt), root: r2(right / rw), lag: r2(mean(lag)), follow: r2(follow), room: r2((a / an) / (q / qn)), groove: r2(mean(like)), lock: r2(lock), cannot,
    perBar: r2(notes.length / bars), vels: [drums, bass, comp].map((x) => r2(sd(x))).join('/'), bpmEnd: r2(run.tempo[run.tempo.length - 1].bpm), done: run.done, bad: run.problems.length, ms: r2(run.worst),
  };
}
