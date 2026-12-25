// Listening to the person: how hard they lean in, how busy they are and where in the bar, whether they play chords or a
// line, how long they usually breathe, and whether they rush or drag. No opinions here, only what was heard.
import { clamp, mod } from './theory.js';

export class Player {
  constructor(bpb) {
    this.bpb = bpb; this.on = []; this.vel = 0; this.loud = 0; this.fast = 0; this.dens = 0; this.last = -99; this.first = null; this.grid = new Float64Array(Math.round(bpb * 4)); this.pitch = 64; this.chordal = 0.5; this.gap = 1; this.audio = false; this.level = 0; this.held = new Map(); this.phrase = []; this.phraseStart = null; this.gaps = []; this.runs = []; this.leap = 0; this.n = 0;
  }
  note(ev) {
    const { p, v, beat } = ev, fresh = beat - this.last > 0.1, gap = beat - this.last;
    if (this.first == null) this.first = beat;
    if (fresh) {
      if (gap > 2.4 && gap < 24 && this.phraseStart != null) { this.gaps.push(gap); this.runs.push(this.last - this.phraseStart); if (this.gaps.length > 6) { this.gaps.shift(); this.runs.shift(); } }
      if (gap > 1.4 || this.phraseStart == null) { this.phraseStart = beat; this.prev = this.phrase; this.phrase = []; }
      this.n++; if (gap < 4) this.gap += (gap - this.gap) * 0.12;
      const s = mod(this.sixteenth(beat), this.grid.length); this.grid[s] = Math.min(1, this.grid[s] + 0.34);
      this.on.push({ beat, v, p, size: 1 }); if (this.on.length > 64) this.on.shift();
      const w = this.n < 3 ? 1 : 0.3, was = this.loud; this.fast = this.n < 2 ? v : this.fast + (v - this.fast) * 0.55; this.loud += (v - this.loud) * w;
      if (this.n > 6 && gap < 6 && this.fast - this.slow > 0.17 && beat - (this.leapAt || -99) > 8) { this.leap = 1; this.leapAt = beat; this.loud = v; } else if (this.n > 6 && gap < 6 && this.slow - this.fast > 0.2 && beat - (this.leapAt || -99) > 8) { this.leap = -1; this.leapAt = beat; this.loud = v; }
      this.slow = this.n < 3 ? v : (this.slow ?? was) + (v - (this.slow ?? was)) * 0.08;
    } else if (this.on.length) this.on[this.on.length - 1].size++;
    if (p != null) { this.pitch += (p - this.pitch) * 0.12; if (!fresh) this.chordal += (1 - this.chordal) * 0.25; else this.chordal *= 0.86; if (this.phrase.length < 40) this.phrase.push({ p, beat, v }); }
    if (fresh) this.last = beat;
  }
  // the sixteenth a note belongs to; in a shuffle a beat has three places, not four
  sixteenth(beat) { if (!this.triplet) return Math.round(beat * 4); const b = Math.floor(beat), f = beat - b; return b * 4 + (f < 0.17 ? 0 : f < 0.5 ? 1 : f < 0.84 ? 2 : 4); }
  noteOn(ev) { this.held.set(ev.id, ev.beat); this.note(ev); }
  off(ev) { this.held.delete(ev.id); }
  slice(ev) { this.audio = true; this.level += (ev.level - this.level) * 0.2; if (ev.level > 0.12) this.sound = ev.beat; }
  said(beat) { this.pads = true; if (this.first == null) this.first = beat; this.last = Math.max(this.last, beat); this.loud = this.loud || 0.55; this.fast = this.slow = this.loud; }
  // once a sixteenth
  tick(now) {
    while (this.on.length && this.on[0].beat < now - 16) this.on.shift();
    const near = this.on.filter((o) => o.beat > now - 4).length / 4; this.dens += (near - this.dens) * 0.1;
    if (mod(now, this.bpb) < 0.25) for (let i = 0; i < this.grid.length; i++) this.grid[i] *= 0.86;
  }
  get energy() { if (this.first == null) return null; const v = this.audio && !this.on.length ? this.level : this.loud; return clamp((v - 0.22) / 0.62 * 0.88 + clamp(this.dens / 4) * 0.14); }
  silence(now) { return this.first == null ? 99 : now - Math.max(this.last, this.sound ?? -99); }
  // are they in the middle of saying something
  busy(now) { return this.silence(now) < Math.max(0.8, this.gap * 1.6) && this.dens > 0.8; }
  get line() { return this.chordal < 0.35 && !this.pads; }
  // the gap they usually leave, once they have left two
  get breath() { return this.gaps.length < 1 ? null : [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1]; }
  // how likely they are to play on this sixteenth, from what they keep playing
  likes(s) { return this.grid[mod(s, this.grid.length)]; }
}

// The clock: a player who leans early all the time is laid back or on top; one whose lean keeps growing is moving. The
// first is left alone (it is their feel), the second is followed in small steps.
export class Clock {
  constructor(bpm) { this.bpm = this.home = this.free = bpm; this.base = new Float64Array(4); this.nb = new Float64Array(4); this.phase = 0; this.errs = []; this.sd = 0.012; this.count = 0; this.swing8 = null; this.nsw = 0; this.offset = 0; }
  hear(beat) {
    const pos = beat * 4, k = Math.round(pos), c = mod(k, 4); let e = (pos - k) / 4;
    const f = mod(beat - this.phase, 1); if (f > 0.42 && f < 0.75) { this.swing8 = this.swing8 == null ? f : this.swing8 + (f - this.swing8) * 0.08; this.nsw++; }
    // a player far enough ahead looks early for the next step: stay with the one they were heading for
    const wrap = e - this.base[c] - this.phase; if (wrap > 0.14) e -= 0.25; else if (wrap < -0.14) e += 0.25;
    if (this.nb[c] < 6) { this.nb[c]++; this.base[c] += (e - this.phase - this.base[c]) / this.nb[c]; }
    const r = e - this.base[c]; this.sd += (Math.min(0.08, Math.abs(r - this.phase)) - this.sd) * 0.06; this.errs.push([clamp(r, this.phase - 0.09, this.phase + 0.09), c === 0 ? 1 : c === 2 ? 0.6 : 0.4]); this.count++;
  }
  // once a beat: the tempo to play at, or null for no change. Their lean is steered out within a few beats, and what
  // keeps coming back is their tempo.
  step() {
    const w = this.errs.reduce((a, x) => a + x[1], 0), m = w ? this.errs.reduce((a, x) => a + x[0] * x[1], 0) / w : 0; this.errs = []; this.offset += (this.base[0] - this.offset) * 0.1;
    let to = this.free; if (w < 0.3) this.phase *= 0.7; else {
      this.phase += (m - this.phase) * clamp(0.4 + w * 0.15, 0.4, 0.8); const dead = Math.max(0.011, 1.1 * this.sd / Math.sqrt(Math.max(1, w))), x = Math.sign(this.phase) * Math.max(0, Math.abs(this.phase) - dead);
      if (this.count < 10) return null; this.free = clamp(this.free * (1 - 0.065 * x), this.home * 0.7, this.home * 1.4); to = this.free * (1 - 0.33 * x);
    }
    to = clamp(to, this.bpm * 0.985, this.bpm * 1.015); if (Math.abs(to / this.bpm - 1) < 0.0004) return null; this.bpm = to; return to;
  }
  set(bpm) { this.bpm = this.home = this.free = bpm; this.phase = 0; this.nb.fill(0); this.base.fill(0); this.count = 0; this.errs = []; }
}
