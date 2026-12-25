// Keys and guitar: the two chord players. They split the space between them and with the person: whoever is busiest in a
// register or a rhythm, the others move. A held chord ends where the next one is expected; when the change isn't sure
// they wait half a beat and come in on what was really played.
import { clamp, mod } from './theory.js';
import { pair, styleOf } from './styles.js';
import { guitarShape, tones, voice } from './voicing.js';

// a slow blues wants an organ: long chords that swell into the next one
const SLOW = [[['H...............', 'H...............'], ['H...............', 'H.......h.......']], [['H...............', 'H.............S.'], ['..H.............', 'H.......H.......']], [['H.........S...S.', 'H.......H.....S.'], ['H.....S.H.......', '..S...S.H.....S.']]];
class Comper {
  constructor(R, part) { this.R = R; this.part = part; this.prev = null; this.until = -1; this.id = -1; this.doing = 'laying out'; this.owe = false; this.arp = 0; }
  row(c) {
    const S = styleOf(c.style), P = c.P, i = this.part;
    let L = c.level + Math.round(c.busy[i]); if (c.solo && c.solo !== i) L--; if (P.chordal > 0.45 && P.dens > 1.8 && (i === 'guitar') === (c.vary % 2 === 0)) L--; if (c.lead && c.lead !== i) L--;
    if (i === 'keys' && c.style === 'blues' && c.bpm < 80) { this.L = clamp(L, 0, 2); return SLOW[this.L][Math.floor(c.phase / 4) % 2][c.phase % 2]; }
    this.L = clamp(L, 0, 2); return this.pr(c)[c.phase % 2];
  }
  // the two chord players change ideas four bars apart, so the ground never moves all at once
  pr(c) { return pair(c.style, this.part, this.L, this.part === 'guitar' ? c.vary4 : c.vary); }
  cell(c, row, s) { if (!row) return '.'; const k = c.feel === 'half' ? (c.bar % 2) * 8 + s / 2 : s; return Number.isInteger(k) ? row[k % row.length] || '.' : '.'; }
  changed(c) { const v = c.v; return v.root !== this.cr || (v.minor !== this.cm && v.third && this.cq !== '5'); }
  step(c, s) {
    const S = styleOf(c.style), v = c.v, t = c.t, P = c.P, i = this.part, R = this.R, N = c.N, left = N ? N.beat - t : 99, g = i === 'guitar', lay = S.lay[i];
    if (c.hit) { if (s === 0) this.play(c, v, c.hit === 'ring' ? 5 : 0.22, 0.86, lay); return; }
    if (c.thin) { if (c.thin === 'time' && !g && s === 0 && c.held) { this.play(c, v, clamp(left, 1, 3.6), 0.36, lay); this.doing = 'one quiet chord'; } else if (s === 0) this.doing = 'laying out'; return; }
    const row = this.row(c); let tok = this.cell(c, row, s);
    if (tok === '.' && this.skip === t) this.skip = null;
    // the forecast isn't sure: let the player say the one, answer on the and
    if (tok === 'H' && s === 0 && v.conf < 0.62 && !c.settled) { this.owe = true; if (this.L === 0 || !g) return; tok = 'S'; }
    if (this.skip === t) { this.skip = null; if (!this.changed(c)) return; }
    const ringing = this.until > t + 0.2, turned = this.changed(c) && this.cr != null && v.conf > 0.55;
    if (tok === '.' && ((this.owe && s % 2 === 0 && v.conf > 0.5) || (turned && s % 2 === 0 && (ringing || s % 8 === 0) && row && this.pr(c).join('').match(/[HS]/)))) { this.owe = false; const nx = this.next(c, row, s); this.play(c, v, g && S.gtr !== 'power' ? 0.3 : clamp(Math.min(nx, left), 0.4, 3.5), 0.6, lay); return; }
    // lean into the next chord an eighth early, now and then, when it is certain
    if (s === 14 && !g && c.level > 0 && N && Math.abs(left - 0.5) < 0.01 && N.view.conf > 0.93 && !c.fill && !c.pads && (c.style === 'jazz' || c.style === 'neosoul') && this.cell(c, this.pr(c)[(c.phase + 1) % 2], 0) === 'H' && R() < 0.35) { this.play(c, N.view, 1.6, 0.68, lay); this.skip = t + 0.5; return; }
    if (s === 0 && tok === '.' && this.until < t + 0.1) this.doing = c.style === 'reggae' ? this.doing : 'waiting for the offbeat';
    if (tok === '.') return;
    // where their chop already is, the scratching hand stays on dead strings and speaks in between
    if (g && c.style === 'funk' && P.chordal > 0.4 && P.likes(s) > 0.45 && !c.solo && (tok === 's' || tok === 'S')) tok = 'm';
    // under a line, half of these would only be in its way
    if (tok === 'S' && P.line && s > 2 && c.style !== 'reggae' && !c.solo && P.busy(c.now) && R() < 0.42) return;
    if (g && S.gtr === 'shell' && P.chordal > 0.45 && !P.pads) { this.doing = 'laying out, there are chords enough'; return; }
    if ((tok === 'h' || (tok === 's' && !(g && S.gtr === 'shell'))) && (P.busy(c.now) ? P.likes(s) > 0.25 || R() < 0.45 : R() < 0.25)) return;
    if (tok === 'S' && i === 'keys' && P.busy(c.now) && P.chordal > 0.4 && P.likes(s) > 0.55 && s && c.style !== 'reggae') return;
    // two people chopping the same sixteenth is one chop too many
    if (s && P.chordal > 0.4 && P.likes(s) > 0.6 && (tok === 'H' || tok === 'S') && ['jazz', 'neosoul', 'lofi', 'funk'].includes(c.style) && !c.solo && R() < 0.65) return;
    const acc = s === 0 ? 1 : s % 4 === 0 ? 0.92 : 0.84;
    if (tok === 'm') { if (P.chordal > 0.4 && !c.solo && R() < 0.55) return; const a = this.shape(c, v, g); for (const p of a.slice(-2, -1)) c.put(i, p, 0.05, 0.16 + 0.1 * c.e, lay); return; }
    if (tok === 'n') { const a = this.shape(c, v, g), o = [0, 2, 1, 3, 2, 1, 3, 2], p = a[o[this.arp++ % 8] % a.length]; if (s === 0) this.arp = 1; c.put(i, s === 0 ? a[0] : p, Math.min(left, 0.9), (0.3 + 0.22 * c.e) * acc, lay); this.note(v); if (s === 0) this.doing = 'picking through the chord'; return; }
    const nx = this.next(c, row, s), long = tok === 'H' || tok === 'h';
    let d = long ? Math.min(nx, left, 3.9) * (g && S.gtr === 'power' ? 0.94 : 0.96) : S.kind === 'bubble' && !g ? 0.16 : g && S.gtr === 'power' ? (c.level === 1 ? 0.26 : 0.4) : g && S.gtr === 'shell' ? 0.42 : 0.2;
    if (long && !c.settled) { d = Math.min(d, 0.45); this.owe = nx > 0.6; }
    this.play(c, v, Math.max(0.1, d), (long ? 0.62 : 0.66) * acc, lay);
  }
  say(c, long, S, g, v = c.v) {
    this.doing = c.level < 1 && this.L === 0 && !long ? 'a light chop' : g ? (S.gtr === 'power' ? (c.level === 2 ? 'big open power chords' : c.e < 0.4 ? 'letting chords ring' : 'palm-muted eighths') : c.style === 'reggae' ? 'chopping two and four' : c.style === 'jazz' ? 'four to the bar, soft' : c.style === 'funk' ? 'scratching between your hits' : 'small chords up high')
      : c.style === 'reggae' ? 'bubbling between the chops' : long ? (c.v.conf < 0.6 ? 'holding notes that fit both ways' : `holding ${v.name}`) : `short chords in your gaps`;
  }
  next(c, row, s) { for (let k = 1; k <= 32; k++) { const q = s + k, r = q < c.steps ? row : this.pr(c)[(c.phase + 1) % 2]; if (/[HS]/.test(this.cell({ ...c, bar: c.bar + Math.floor(q / c.steps) }, r, q % c.steps))) return k / 4; } return 4; }
  note(v) { this.cr = v.root; this.cm = v.minor; this.cq = v.q; }
  shape(c, v, g) {
    const key = `${c.solo === 'keys'}:${v.id}:${Math.round(v.conf * 5)}:${c.level}:${c.section}:${c.alone ? c.phase >> 1 & 1 : 0}`; if (this.key === key) return this.prev; this.key = key;
    if (g) return (this.prev = guitarShape(v, styleOf(c.style).gtr, this.prev, c));
    const n = styleOf(c.style).kind === 'clav' ? 3 : c.e < 0.35 ? 3 : 4; return (this.prev = voice(c.alone && c.phase >> 1 & 1 && !['blues', 'rock', 'reggae'].includes(c.style) ? (v.minor ? [2, 5, 10] : [2, 4, 9]).map((x) => (v.root + x) % 12) : tones(v, c, n), this.prev, c.keysAt, 50, c.solo === 'keys' ? 66 : c.chorus ? 81 : 77));
  }
  play(c, v, d, vel, lay) {
    const g = this.part === 'guitar', a = this.shape(c, v, g), vol = vel * (0.56 + 0.44 * c.e) * (0.95 + 0.08 * this.R()), power = g && styleOf(c.style).gtr === 'power', roll = g ? (power ? 3 : 7) : d > 1.2 && c.e < 0.6 ? 6 : 2;
    a.forEach((p, k) => c.put(this.part, p, d, clamp(vol * (k === a.length - 1 ? 1.06 : 0.92)), lay + k * roll)); this.until = c.t + d; this.note(v); if (!c.hit) this.say(c, d > 0.9, styleOf(c.style), g);
  }
}
export { Comper };
void mod;
