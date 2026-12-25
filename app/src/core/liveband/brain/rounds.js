// What a song's changes do, remembered as a row of chords two beats apart [core]. The longest stretch of the past that
// ends the way now does says what comes next, a section that comes back brings its round with it, and a guess that fails
// is dropped until something is known again. On chord pads, where what was pressed is certain, this is the whole ear
// (harmony.js); for chords that are heard it is one of the voices in chords.js.
const LONGEST = 48;

// same(a, b): are two chord ids one chord? (over another bass it still is)
export function createRounds(same = (a, b) => a === b) {
  const X = [];                 // X[i]: the chord id in half-bar i
  let segs = [{ s: 0, end: null }], last = null, ahead = null, trust = 0.8;
  const cellOf = (beat) => { const b = Math.floor(beat / 4 + 1e-6) * 4, x = beat - b; return b / 2 + (x < 1.45 ? 0 : x < 2.75 ? 1 : 2); };

  // how far back the row before `n` and the row before `j` agree; one slip in a long stretch is a slip
  function agree(V, n, j) { let L = 0, slips = 0; for (let i = 1; i <= LONGEST && j - i >= 0; i++) { if (same(V[n - i], V[j - i])) L++; else { if (i < 5 || slips * 8 + 8 > i) break; slips++; } } return L; }

  // the half-bar after V[0..n): { id, conf, L, door }, id null when nothing says
  function next(V, n) {
    const votes = new Map(), S = segs[segs.length - 1], into = n - S.s; let top = 0, all = 0, best = null;
    const vote = (id, w, L, door = false) => { const v = votes.get(id) || { id, w: 0, L: 0, door: false }; v.w += w; v.L = Math.max(v.L, L); v.door ||= door; votes.set(id, v); all += w; };
    for (let j = n - 2; j > 0; j -= 2) { let L = agree(V, n, j); if (L < 2) continue; const lag = (n - j) / 2;
      if (j - L <= S.s && j > S.s && lag % 4 === 0) L += 4;   // all the way back to the top of the section: this is its second time round
      // the section they are in knows more about itself than the ones before it do
      const mine = segs.length < 2 || j >= S.s; vote(V[j], L ** 2.5 * (lag % 4 ? 1 : 1.6) * 0.985 ** lag * (mine ? 1 : 0.35), mine ? L : Math.min(L, into)); top = Math.max(top, L); }
    // a section heard before, from its top; and what followed it, once it is as long as it was
    let known = null, door = false;
    if (into >= 2) for (let k = segs.length - 2; k >= 0; k--) {
      const g = segs[k]; if (g.end - g.s < 8) continue; let alike = true; for (let i = 0; alike && i < Math.min(into, g.end - g.s); i++) alike = same(V[g.s + i], V[S.s + i]);
      if (!alike) continue;
      if (into < g.end - g.s) { if (!known) { known = g; vote(V[g.s + into], (into + 6) ** 2.5, Math.min(into + 6, LONGEST)); } } else if (into === g.end - g.s && segs[k + 1] && V[segs[k + 1].s] != null) { vote(V[segs[k + 1].s], 2 * all + 60, Math.max(top, 8), true); break; }
    }
    // four bars are where a new round turns back to its top
    if (into === 8 && top < 6) vote(V[S.s], segs.length > 1 ? 40 : 12, 5);
    // sections tend to be as long as the last one was: the round may stop here
    if (into >= 16 && segs.length > 1 && into === segs[segs.length - 2].end - segs[segs.length - 2].s && ![...votes.values()].some((v) => v.door)) door = true;
    for (const v of votes.values()) if (!best || v.w > best.w) best = v;
    if (!best) return { id: null, conf: 0, L: 0, door: false };
    return { id: best.id, conf: (best.w / all) * Math.min(1, 0.42 + 0.1 * best.L) * (0.45 + 0.6 * trust) * (best.L < 9 ? even(V, n) : 1) * (door ? 0.55 : 1) * (segs.length > 1 && !known && into < 8 ? 0.6 : 1), L: best.L, door: best.door, known: best.door || (!!known && into >= 4 && best.id === V[known.s + into]) };
  }
  // how evenly they change: a hand that holds this one two beats and that one nine says little about what comes next
  function even(V, n) { const by = new Map(); let run = 0, all = 0; for (let i = Math.max(0, n - 40); i < n; i++) { run++; if (i + 1 < n && V[i + 1] !== V[i]) { by.set(run, (by.get(run) || 0) + 1); all++; run = 0; } } return all < 3 ? 1 : Math.min(1, 0.35 + Math.max(...by.values()) / all); }
  // is a change due? (nothing known: once this chord has lasted as long as they usually do)
  function due(V, n) { const holds = []; let run = 0; for (let i = Math.max(0, n - 32); i < n; i++) { run++; if (i + 1 === n || V[i + 1] !== V[i]) { holds.push(run); run = 0; } } const now = holds.pop() || 0; if (!holds.length) return now >= 2 && now % 4 < 2 ? 0.5 : 0; const m = holds.sort((a, b) => a - b)[holds.length >> 1]; return now < m ? 0 : now > 2.5 * m ? 0.2 : 0.7; }

  const self = {
    begin(n) { segs[0].s = n % 2 ? n - 1 : n; },
    get length() { return X.length; }, cellOf,
    // the band moves into half-bar n: what it will be, before they have played it
    enter(n) {
      if (!X.length || X.length > n) { if (!X.length) for (let i = 0; i <= n; i++) X.push(null); return null; }
      const held = X[n - 1], g = next(X, n), stay = 1 - due(X, n), sure = g.id != null && g.conf >= 0.5;
      const id = sure ? g.id : held; X.push(id); ahead = null;
      return last = { n, id, guess: g, moved: id !== held, conf: sure ? Math.min(0.97, g.conf + 0.1) : n % 2 === 0 ? Math.min(0.9, stay) : 0.8, from: held };
    },
    // they pressed: it is this chord from half-bar n on
    set(n, id, one = false) { if (one && n < X.length) { if (X[n] !== id) { X[n] = id; ahead = null; } return; } for (let i = 0; i < n && X[i] == null; i++) X[i] = id; while (X.length < n) X.push(X[X.length - 1] ?? id); for (let i = n; i < Math.max(X.length, n + 1); i++) X[i] = id; ahead = null; },
    // a half-bar is settled: was the guess about it right?
    settle(e) {
      const id = X[e.n], g = e.guess; if (g.id == null) return; const ok = same(g.id, id); if (g.conf >= 0.5 && (id !== e.from || g.id !== e.from)) trust += ((ok ? 1 : 0) - trust) * 0.25;
      const S = segs[segs.length - 1]; if (e.n % 2 || e.n - S.s < 8) return;
      // a round that had been going round and stopped, on a bar line, is a new section
      if ((!ok && (g.L >= 6 || ((e.n - S.s) % 8 === 0 && !same(X[S.s], id) && segs.some((k) => k !== S && same(X[k.s], id))))) || (ok && g.door)) { S.end = e.n; segs.push({ s: e.n, end: null }); if (segs.length > 40) segs.shift(); ahead = null; }
    },
    // some bars off: the row played on from here
    look(beat) {
      const n = Math.floor(beat / 2 + 1e-6); if (n < X.length) return { id: X[n], known: !!last && n === last.n && last.guess.known, conf: n === X.length - 1 && last ? last.conf : 0.95, said: !last || n < X.length - 1 || last.guess.id != null };
      ahead ||= { V: X.slice(), conf: [], known: [] };
      while (ahead.V.length <= n) { const k = ahead.V.length, g = next(ahead.V, k), prev = ahead.conf[k - 1] ?? 0.97; if (g.id != null && g.conf >= 0.5) { ahead.V.push(g.id); ahead.known[k] = g.known; ahead.conf[k] = Math.min(prev, g.conf + 0.1); } else { ahead.V.push(ahead.V[k - 1]); ahead.conf[k] = Math.min(prev, k % 2 ? 0.8 : 1 - due(ahead.V, k)); } }
      return { id: ahead.V[n], known: !!ahead.known[n], conf: ahead.conf[n], said: ahead.conf[n] > 0.5 };
    },
    // the length of the round they are on, in beats
    get loop() { const n = X.length; let best = 8, L = 0; for (let j = n - 4; j > Math.max(0, n - 34); j -= 2) { const a = agree(X, n, j); if (a > L + 2) { L = a; best = n - j; } } return best * 2; },
    // one key up or down: the ids are the caller's
    rename(f) { for (let i = 0; i < X.length; i++) X[i] = f(X[i]); ahead = null; },
  };
  return self;
}
