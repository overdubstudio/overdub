// Where the song is. A section is a round of chords at a loudness; when the chords stop being the ones we know, or the
// player lifts, that is a new one, and when an old round comes back it is recognised, with the arrangement it had.
import { clamp } from './theory.js';

const LETTER = ['verse', 'chorus', 'bridge', 'part D', 'part E', 'part F'];
export class Form {
  constructor(H) { this.H = H; this.list = []; this.cur = null; this.start = 0; this.bars = []; this.told = null; this.changed = false; }
  // at each bar line, about the bar that just ended: its chords (labels per half bar), how loud it was, was the player in it
  bar(b, labs, e, played) {
    this.changed = false; this.bars[b] = { labs, e, played };
    if (!this.cur) { if (!played) return; this.open(b, e, 'verse'); return; }
    const S = this.cur, n = b - this.start; S.e += (e - S.e) * (n < 4 ? 0.3 : 0.12);
    for (const l of labs) S.set.set(l, (S.set.get(l) || 0) + 1);
    if (n < 4 || !played || (this.H.pads && !(this.H.proven >= 4) && Math.abs(e - S.home) < 0.24)) return;
    // chords this section has never had, or not in this order
    const known = (sec, bars) => bars.reduce((a, k) => a + (this.bars[k] && this.fits(sec, this.bars[k].labs, k) ? 1 : 0), 0);
    const strange = !this.seen(S, labs, b), e1 = this.bars[b - 1]?.e ?? e;
    if (strange) S.odd = (S.odd || 0) + 1; else S.odd = 0;
    // two bars into a new eight, a smaller lift will do: that is where people change
    const jump = Math.min(Math.abs(e - S.home), Math.abs(e1 - S.home)) > (n > 8 && n % 8 === 1 ? 0.1 : 0.24) && Math.sign(e - S.home) === Math.sign(e1 - S.home);
    const old = strange && n % 4 === 0 && this.list.find((x) => x !== S && x.first[0] && x.first[0][0] === labs[0]);
    if (old) { S.len = b - this.start; this.enter(old, b, e); return; }
    // a lift on the bar where a new section would start is believed at once; anywhere else it takes two
    const lift = !jump && n >= 8 && n % 8 === 0 && Math.abs(e - S.home) > 0.24;
    if (S.odd >= 2 || jump || lift) {
      const near4 = (x) => [x, x - 1, x + 1, x - 2].find((y) => (y - this.start) % 4 === 0), from = lift ? b : jump ? near4(b - 1) : (b - 1 - this.start) % 4 === 3 ? b : b - 1, back = this.list.filter((x) => x !== S).map((x) => ({ x, k: known(x, lift ? [b, b] : [b - 1, b]) - Math.abs(x.home - e) * 1.5 })).sort((p, q) => q.k - p.k)[0];
      S.len = from - this.start;
      if (back && back.k > (jump || lift ? 1.2 : 1.6)) this.enter(back.x, from, e); else if (this.list.length < 6 && (S.odd >= 2 ? this.settled(b) : true)) this.open(from, e, null);
    }
  }
  settled(b) { return b - this.start >= 6; }
  seen(S, labs, b) { if (S.first.length < Math.min(8, Math.max(4, b - this.start)) && b - this.start < 8) { S.first.push(labs); return true; } return this.fits(S, labs, b); }
  fits(S, labs) { return S.first.some((f) => f.join() === labs.join() || (f[0] === labs[0] && f.length === labs.length)); }
  open(b, e, name) {
    const louder = this.cur ? e - this.cur.home : 0, taken = new Set(this.list.map((x) => x.name));
    let nm = name || (louder > 0.1 && !taken.has('chorus') ? 'chorus' : !taken.has('bridge') ? 'bridge' : LETTER.find((x) => !taken.has(x)) || 'part F');
    const S = { id: this.list.length, name: nm, home: e, e, first: [], set: new Map(), startBar: b, len: null, seed: 7 + this.list.length * 13, visits: 1 };
    for (let k = b; k < this.bars.length; k++) if (this.bars[k]) S.first.push(this.bars[k].labs);
    this.list.push(S); this.cur = S; this.start = b; this.changed = true; S.homes = 0; this.mark(S, b);
  }
  enter(S, b, e) { this.cur = S; this.start = b; S.odd = 0; S.visits++; S.home += (e - S.home) * 0.3; this.changed = true; this.H.section = S.id; }
  mark(S, b) { this.H.marks.push({ id: S.id, cell: b * this.H.cpb }); this.H.section = S.id; }
  // the loudness a section settles at is learned over its first bars
  settle(b, e) { const S = this.cur; if (S && b - this.start < 6) S.home += (e - S.home) * 0.35; }
  // bars since the last place a phrase could turn (sections are counted in fours and eights from where they began)
  phase(b) { return b - this.start; }
  turn(b) { const n = this.phase(b + 1); const L = this.cur?.len; return (L && n === L) || (n > 0 && n % 8 === 0) ? 2 : n > 0 && n % 4 === 0 ? 1 : 0; }
  get count() { return this.list.length; }
}

