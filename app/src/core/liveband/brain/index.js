// The conversation band [core]: a brain for CONTRACT.md whose first job is to listen. While the player speaks the band
// stays under them; when they breathe, ONE of the four answers with something made of what they just said; over eight and
// sixteen bars the players trade who leads, who supports and who lays out.
//   listen.js   the player: strokes, phrases, energy, habits, motifs, clock      harmony.js  changes, and what comes next
//   chords.js   the ear under harmony.js: every chord weighed, half a beat at a time     lines.js  the ear for one line
//   rounds.js   the rounds and sections of this song, remembered     form.js  verse, chorus, and back
//   talk.js     answers made from motifs     players.js  each player's own bar     styles.js   what each style knows
//   index.js    the room: directions, the arc, who has the floor, sudden stops and hits, and the notes as they're played
import { rng } from '../../transforms.js';
import { parseProgression, parseKey } from '../../jam.js';
import { createListener } from './listen.js';
import { createHarmony } from './harmony.js';
import { Form } from './form.js';
import { STYLES, PIECE, cells } from './styles.js';
import { compose, sentence, drumSentence, TURN_WORDS } from './talk.js';
import { drumBar, tidy, chooseKick, bassBar, bassPitch, leadTo, keysBar, keysHit, guitarBar, guitarHit, picking } from './players.js';
import { clamp, mod, avoid, alike, snap, stepBy, lineScale, voicePcs } from './theory.js';

const PARTS = ['drums', 'bass', 'keys', 'guitar'], EPS = 1e-6;
// Who does what over a jam, four bars at a time: [keys, guitar, how far to lean in]. One of them always has less to do.
const ARC = [['comp', 'out', -0.03], ['comp', 'colour', 0], ['pad', 'part', 0.03], ['comp', 'part', 0.09], ['out', 'part', -0.05], ['comp', 'out', -0.02], ['thin', 'part', 0.05], ['comp', 'part', 0.12]];

export function createBrain({ seed = 1, meter = [4, 4], tempo = 100, style = 'pop', key = null, lead = 0.35 } = {}) {
  void meter;
  const R = rng(`band:${seed}:${style}`), Rh = rng(`hands:${seed}`);
  let St = STYLES[style] ? style : 'pop', S = STYLES[St], bpm = tempo, base = tempo;
  const swing8 = () => S.swing[0] === 8 && pct() > 0.57;
  const L = createListener({ swing8 }), H = createHarmony({ key, style: St, tempo: () => bpm });
  const form = new Form(H.core);
  H.onLine = (n) => L.pitched(n.t, n.p);
  let swingAt = null, pocket = 0, feel = 'normal', section = { name: null, from: 0 }, dyn = null, build = null, drop = null, brk = null, solo = null, trade = null, ending = null, done = false;
  const parts = Object.fromEntries(PARTS.map((p) => [p, { on: true, busy: 0, level: 0 }]));
  let late = 0.05;   // beats between playing something and the band having it
  const pend = [], bars = [], directions = [];
  let last = 0, bar = -1, t0 = 0, level = 0.35, heardE = 0.35, tier = 0, secStart = 0, stop = null, crashNext = false, fillLast = 0, cooled = 0;
  let queue = { drums: [], bass: [], keys: [], guitar: [] }, foot = [], kick = null, hook = null, pats = null, role = { keys: 'out', guitar: 'out', drums: 'groove' }, prevKeys = null, lastVoiced = null, prevGtr = null, lastBass = 36, bassAt = -9, keysAt = -9, leaning = -1, fullTill = -1, speech = null, lastSaid = -99, still = null, gone = null, breakdown = -99, toldAt = -99, wakeTo = -1, longest = 1, lastHeard = null, lastWho = null, bandMotif = null, turns = {}, waited = false, soloAt = null, said = 0, entered = { drums: 0, bass: 1, keys: 2, guitar: 4 };
  const hush = {}, mem = {}, run = { keys: 0, guitar: 0 }, down = new Set(), doing = { drums: 'listening', bass: 'listening for the key', keys: 'listening', guitar: 'listening' };

  const pct = () => (swingAt != null ? 0.5 + swingAt * (1 / 6) : S.swing[1]);
  const slow = () => St === 'blues' && bpm < 84;
  // the swing: a pair's second half moves back
  const warp = (t, tri) => { if (tri) return t; const pair = S.swing[0] === 8 ? 1 : 0.5, b = Math.floor(t / pair + EPS) * pair, x = (t - b) / pair, k = pct(); return b + pair * (x < 0.5 ? x * 2 * k : k + (x - 0.5) * 2 * (1 - k)); };
  const in_ = (p) => parts[p].on && bar >= entered[p];
  const talkerIs = (p, t) => speech && speech.who === p && t >= speech.from - 0.01 && t < speech.to - 0.01;
  const chordAhead = (t) => { const p = t < last + 0.99 ? { ch: H.chord } : H.predict(Math.floor(t + EPS), !L.any); return p.ch && (t < last + 0.99 || p.conf > 0.4) ? p.ch : H.chord; };

  /* ------------------------------------------------------------------------------------------ directions */
  function apply(d, t) {
    toldAt = t; if (gone && d.do !== 'ending') gone = null;
    const n = Math.max(1, Math.round(+d.bars || 0)), P = parts[d.part];
    switch (d.do) {
      case 'feel': if (['half', 'normal', 'double'].includes(d.feel)) { feel = d.feel; crashNext = tier > 0; } break;
      case 'dynamics': { const to = clamp(d.to != null ? +d.to : level + (+d.by || 0), 0.05, 1); if (Number.isFinite(to)) dyn = { to, e: L.energy }; break; }
      case 'section': if (d.name) { section = { name: d.name, from: t }; secStart = Math.floor(t / 4); if (d.name === 'chorus') crashNext = true; dyn = null; drop = null; pats = null; if (d.name !== 'intro') PARTS.forEach((p) => { entered[p] = 0; }); } break;
      case 'build': build = { from: t, to: Math.ceil(t / 4 - EPS) * 4 + (n || 4) * 4, at: level * 0.88 }; drop = null; break;
      case 'drop': drop = { from: t, e: L.energy }; build = null; speech = null; break;
      case 'full': wakeTo = Math.floor(t / 4) + 4; if (drop) fullTill = Math.floor(t / 4) + 8; still = null; drop = null; brk = null; solo = null; trade = null; stop = null; dyn = null; PARTS.forEach((p) => { parts[p].on = true; entered[p] = 0; if (parts[p].busy < 0) parts[p].busy = 0; }); crashNext = true; secStart = Math.floor(t / 4); section = { name: section.name === 'intro' ? null : section.name, from: t }; break;
      case 'break': brk = { from: t, to: t + n * 4 }; break;
      case 'part': if (P) { if (d.on != null) { P.on = !!d.on; if (d.on) entered[d.part] = 0; } if (d.busy != null) P.busy = clamp(+d.busy || 0, -1, 1); if (d.level != null) P.level = clamp(+d.level || 0, -1, 1); } break;
      case 'solo': soloAt = null; said = 0; solo = { part: d.part, from: t, to: t + (d.bars ? n : 8) * 4 }; trade = null; if (P) { P.on = true; entered[d.part] = 0; } speech = null; break;
      case 'trade': soloAt = null; said = 0; trade = { n: d.bars ? n : 4, from: t, i: 0 }; solo = null; speech = null; break;
      case 'swing': swingAt = clamp(+d.amount || 0, 0, 1); break;
      case 'pocket': pocket = clamp(+d.ms || 0, -30, 30); break;
      case 'style': if (STYLES[d.style]) { St = d.style; S = STYLES[St]; swingAt = null; H.setStyle(St); kick = null; pats = null; hook = null; prevKeys = prevGtr = null; crashNext = true; } break;
      case 'key': { const k = d.key && d.key.root ? d.key : typeof d.key === 'string' ? parseKey(d.key) : null; if (k && k.root) H.setKey(k); break; }
      case 'tempo': { const b = d.bpm != null ? +d.bpm : bpm + (+d.by || 0); if (Number.isFinite(b)) { bpm = clamp(b, 40, 240); base = bpm; } break; }
      case 'chords': { const p = parseProgression(d.text, H.K.key); if (p.bars) H.round(p.bars, Math.ceil(t / 4 - EPS) * 4); break; }
      case 'follow': H.round(null); break;
      case 'ending': { const from = Math.ceil(t / 4 - EPS) * 4; ending = { from, hit: from + (d.bars ? n : 2) * 4 }; build = drop = solo = trade = brk = null; speech = null; break; }
    }
  }

  /* ------------------------------------------------------------------------------------------ the arc */
  // every section leans on the arc from its own place, and comes back a step further on
  const arcAt = (pos) => ARC[(Math.floor(pos / 4) + (form.cur ? form.cur.id * 3 + form.cur.visits - 1 : 0)) % 8];
  const feelLevel = (b) => {
    const e = L.any ? L.energy : 0.33, pos = b - secStart, block = arcAt(pos);
    let v = 0.1 + 0.84 * e + (block[2] < 0 ? block[2] * clamp(1.5 - 1.9 * e, 0, 1) : block[2]) + (block[2] > 0.06 ? (pos % 4) * 0.025 : pos % 8 >= 6 ? 0.03 : 0);
    if (dyn) { v = dyn.to + (e - dyn.e) * 0.45 + block[2] * 0.4; if (Math.abs(e - dyn.e) > 0.4) dyn = null; }
    if (b < fullTill) v = Math.max(0.7, v + 0.1); if (section.name === 'chorus') v = Math.max(0.73, v + 0.17); if (section.name === 'verse') v = Math.min(0.56, v - 0.04); if (section.name === 'bridge') v = clamp(v, 0.4, 0.62); if (section.name === 'intro' || section.name === 'outro') v = Math.min(0.34, v);
    if (build) { const k = clamp((b * 4 - build.from + 4) / (build.to - build.from), 0, 1); v = Math.max(v, build.at) * (1 - k) + 1 * k; }
    if (drop) v = 0.14;
    if (ending && b * 4 >= ending.hit - 4) v = Math.max(v, 0.5);
    return clamp(v, 0.08, 1);
  };
  const toTier = (v) => (v > (tier === 2 ? 0.62 : 0.68) ? 2 : v > (tier >= 1 ? 0.32 : 0.38) ? 1 : 0);

  // the picture of the room every player writes from
  function room(now) {
    const b = bar - secStart, mode = L.mode(now), next = H.next(Math.max(last, t0), 8, !L.any), habit = L.habit(bar);
    return { S, style: St, K: H.K, R, bar, t0, level, tier, feel, slow: slow(), next, mode, habit, pos: mod(b, 8), register: L.register(now), role: role.drums, kick: kick ? kick.row : S.kicks[0], foot, hook, mem,
      keysRole: role.keys, gtrRole: role.guitar, keysPat: pats.keys, gtrPat: pats.gtr, busyKeys: parts.keys.busy, busyBass: parts.bass.busy, catch: mode === 'chords' ? [6, 10, 14, 3, 11].filter((s) => habit[s] > 0.8) : null, busyDrums: parts.drums.busy, bridge: section.name === 'bridge' || (St === 'jazz' && form.cur?.name === 'bridge' && !solo && !trade), visit: form.cur ? form.cur.visits - 1 : 0, chord: H.chord, blue: H.blueThird, fill: 0, crash: false, pedal: !!drop };
  }
  // Write the bar. off: from this beat of it on (a change of plan inside the bar keeps what was already played).
  function write(now, off = 0, { crashAt = null, fresh = true } = {}) {
    const b = bar - secStart, pos = mod(b, 8), was = tier;
    const to = feelLevel(bar);
    // the arc breathes: it steps back over a couple of bars, unless the player or a direction asked for the drop
    level = off || drop || dyn || stop || section.name || bar < 1 || (L.any && L.energy < heardE - 0.12) ? to : Math.max(to, level - 0.1); heardE = L.energy; tier = toTier(level); if (was === 2 && tier === 1 && b > 0 && b < 8 && level > 0.48 && !dyn && !stop && St === 'reggae' && form.cur?.name === 'chorus') { level = Math.max(level, 0.63); tier = 2; }   // a steppers chorus keeps its groove to its end if (drop) tier = 0;
    const arc = arcAt(b), mode = L.mode(now);
    if (!kick || pos === 0 || tier !== was) { kick = chooseKick({ S, R, tier, mode, habit: L.habit(bar) }, kick ? kick.i : -1); }
    if (!hook || (pos === 0 && fresh)) hook = { i: Math.floor(R() * 6), tones: pickHook() };
    if (!pats || (pos === 0 && fresh) || tier !== was) { const c = S.comp[['low', 'mid', 'high'][tier]]; const i = Math.floor(R() * c.length); pats = { keys: c.length > 1 ? (R() < 0.5 ? [c[i]] : [c[i], c[(i + 1) % c.length]]) : [c[0]], gtr: Math.floor(R() * 6) }; }
    // who has what to do
    let k = arc[0], g = arc[1];
    if (St === 'reggae' && g !== 'out') g = 'part'; if (St === 'reggae' && g === 'part' && k === 'comp') k = tier === 2 ? 'comp' : 'thin';
    if (tier === 0) { if (k !== 'out' && g === 'part') g = 'out'; if (k === 'out') g = St === 'rock' || St === 'funk' ? 'colour' : 'part'; }
    if (tier === 2) { if (g !== 'part') g = arc[1] === 'out' && S.gtr !== 'power' ? 'colour' : 'part'; if (k === 'out') k = 'pad'; }
    if (mode === 'line') { if (g === 'part' && tier < 2 && St !== 'reggae') g = k === 'out' ? 'part' : 'colour'; if (k === 'out' && tier < 2) { k = 'pad'; } }
    // under them while they speak, up a little when they breathe
    if (mode === 'line' && bar > 3 && tier < 2 && k === 'comp' && L.openness(t0, 4, H.loop) < 0.5) k = St === 'blues' || St === 'funk' || St === 'jazz' ? 'thin' : pos % 4 < 2 ? 'comp' : 'pad';
    if (mode === 'chords' && tier < 2 && k === 'comp' && g === 'part') g = 'colour';
    // never both of them busy under a line, and together under chords only where the arc arrives
    const peak = Math.floor(b / 4) % 4 === 3; if (tier === 2 && g === 'part' && k === 'comp' && S.gtr !== 'power') { if (mode === 'line') { if (Math.floor(b / 4) % 2) k = 'pad'; else g = 'colour'; } else if (!peak) k = 'thin'; }
    if (section.name === 'chorus') { g = 'part'; k = S.gtr === 'power' || S.gtr === 'skank' || Math.floor(b / 4) % 2 ? 'comp' : 'thin'; }
    if (section.name === 'bridge') { k = 'pad'; g = 'part'; } if (section.name === 'outro' || section.name === 'intro') { k = 'pad'; g = 'out'; }
    if (St === 'reggae' && !drop) { if (g === 'colour') g = 'part'; if (k === 'comp') k = 'thin'; }   // the bubble and the skank are the style
    if (St === 'jazz' && !section.name && form.cur?.name === 'bridge') { k = 'pad'; g = 'colour'; }   // the bridge gets another colour: held chords and a slow line
    if (solo || trade) { g = tier === 2 && (!solo || solo.part !== 'guitar') ? 'part' : 'out'; k = 'thin'; }
    if (parts.keys.busy < -0.3 && k === 'comp') k = 'thin'; if (parts.guitar.busy > 0.3) g = 'part'; if (parts.guitar.busy < -0.3 && g === 'part') g = 'colour';
    if (!in_('keys') && in_('guitar') && g !== 'part') g = 'part'; if (!in_('guitar') && in_('keys') && (k === 'out' || k === 'thin')) k = 'comp';
    if (bar < wakeTo) { if (k === 'out') k = 'comp'; if (g === 'out') g = 'part'; }
    // nobody plays all the time: after a long run of bars a chord player sits one out, if the other is there
    for (const [x, y] of [['guitar', 'keys'], ['keys', 'guitar']]) if (run[x] >= (St === 'reggae' ? 11 : 7) && run[y] && !solo && !trade && !section.name && bar >= wakeTo && in_(y) && parts[x].busy <= 0.3) { if (x === 'keys') { k = 'out'; if (g === 'out') g = 'colour'; } else { g = 'out'; if (k === 'out') k = 'pad'; } }
    if (drop) { k = 'pad'; g = 'out'; } if (still) { k = 'pad'; g = 'out'; level = Math.min(level, 0.3); }
    role = { keys: k, guitar: g, drums: drop ? 'space' : level < 0.25 ? 'space' : 'groove' };
    const X = room(now), nx = (bar + 1) * 4;
    // where a sentence of the song ends the drummer says so, unless somebody else is talking there
    const talking = speech && speech.to > t0 + 2.5 && speech.who !== 'drums', turnNow = build && build.to === nx, endNow = ending && ending.hit === nx;
    if (endNow) X.fill = 2; else if (turnNow) X.fill = 4; else if (brk && brk.to === nx) X.fill = 0; else if (!drop && bar > 1 && !talking && !(trade || solo)) { if (pos === 7 || form.turn(bar) === 2) X.fill = tier === 0 ? 1 : tier === 2 && R() < 0.35 ? 4 : 2; else if (pos === 3 && tier > 0 && R() < 0.6) X.fill = 1; }
    // a section they have played before ends where it ended before
    if (form.cur?.len && b < form.cur.len - 1 && pos === 7 && !turnNow && !endNow) X.fill = Math.min(X.fill, 1);
    if (St === 'lofi') X.fill = Math.min(X.fill, 2);
    // the space at the end of their phrase is for an answer, not for a fill as well
    if (X.fill && !endNow && !turnNow && mode === 'line' && bar > 4 && L.openness(t0 + 2, 2, H.loop) > 0.6) X.fill = 0;
    if (St === 'reggae' && X.fill === 4 && !turnNow) X.fill = 2;
    X.crash = off === 0 && (crashNext || (pos === 0 && b > 0 && tier === 2) || (pos === 0 && fillLast >= 2 && tier === 1 && level > 0.45 && !['lofi', 'reggae', 'jazz'].includes(St))); crashNext = false; fillLast = X.fill;
    const q = { drums: drumBar(X) };
    if (drop && St === 'reggae') q.drums = [{ t: 2, p: 36, v: 0.6, d: 0.2, voice: 'kick' }, { t: 2, p: 37, v: 0.5, d: 0.1, voice: 'rim' }]; else if (drop) q.drums = [0, 1, 2, 3].map((t) => ({ t, p: 44, v: 0.26, d: 0.1, voice: 'pedal' }));
    if (bar === 0 && !L.any && !drop) q.drums = q.drums.filter((n) => n.voice === 'hat' || n.voice === 'ride' || n.voice === 'pedal' || n.voice === 'rim');
    if (build && t0 < build.to && t0 >= build.from && !X.fill) { const left = (build.to - t0) / 4; if (left <= 2) for (let i = 0; i < 4; i++) if (!q.drums.some((n) => n.voice === 'snare' && Math.abs(n.t - i - 0.5) < 0.1)) q.drums.push({ t: i + 0.5, p: 38, v: 0.32 + 0.08 * i, d: 0.1, voice: 'snare' }); q.drums = tidy(q.drums); }
    X.riff = !drop && !ending && !build && feel === 'normal' && tier > 0 && bar > 3 && mode === 'line' && St !== 'jazz' && St !== 'reggae' && (X.register ?? 99) < 54 && (Math.floor(b / 4) % 4 !== 2) ? L.riff(bar, (x) => H.rootAt(x)) : null;
    X.foot = foot = q.drums.filter((n) => n.voice === 'kick' && (St !== 'jazz')).map((n) => ({ t: n.t, tri: n.tri, v: n.v }));
    if (St === 'reggae') X.foot = foot;
    if (drop && St === 'reggae') { const Y = { ...X, pedal: false, role: 'groove', level: 0.5 }; q.bass = bassBar(Y); } else q.bass = bassBar(X); q.keys = keysBar(X); q.guitar = guitarBar({ ...X, line: q.bass });
    if (drop && St === 'reggae') q.keys = bar % 2 ? [] : [{ t: 1.5, d: 0.3, v: 0.5, n: 3, kind: 'chord', voice: 'keys' }];   // a dub: bass and one drop, and a chord thrown in now and then
    if (still) { q.drums = []; q.bass = [{ t: 0, deg: 'R', d: 3.8, v: 0.5, voice: 'bass' }]; q.keys = [{ t: 0, d: 3.8, v: 0.36, n: 3, kind: 'chord', voice: 'keys' }]; q.guitar = []; }
    if (build && t0 >= build.from && t0 < build.to && St !== 'jazz') { q.bass = Array.from({ length: 8 }, (_, i) => ({ t: i / 2, deg: 'R', d: 0.4, v: 0.55 + 0.3 * level + 0.02 * i, voice: 'bass' })); }
    // not sure where this bar is going: bass and chords let the one go by and come in on what they heard
    waited = off === 0 && L.any && (still ? H.sure < 0.9 : H.unsure) && !ending && now - L.lastAt < 5;
    // (a moment: until something played on the one can have reached them)
    let hear = clamp(Math.ceil((lead + late - 0.02) * 2) / 2, 0.5, 1.5);
    // hands that never land on the one won't have said anything by then
    if (mode === 'chords' && X.habit[0] < 0.3 && H.sure < (breakdown > t0 - 21 ? 0.58 : 0.45)) { const f = X.habit.findIndex((x) => x > 0.5); if (f > 0 && f <= 4) hear = clamp(Math.ceil((f / 4 + lead + late - 0.02) * 2) / 2, hear, 1.5); }
    if (waited) for (const p of ['bass', 'keys', 'guitar']) { const e = q[p].filter((n) => n.t < hear - 0.05); if (e.length) { q[p] = q[p].filter((n) => !e.includes(n)); const w = q[p].find((n) => Math.abs(n.t - hear) < 0.2); if (w) { if (p === 'bass' && w.deg && e[0].deg === 'R') w.deg = 'R'; } else q[p].unshift({ ...e[0], t: hear, tri: false, d: Math.max(0.3, Math.min(e[0].d, 3.8 - hear)) }); } }
    if (crashAt != null && queue.drums.some((n) => n.p === PIECE.crash && n.at >= t0 - EPS && n.at < t0 + off)) crashAt = null;
    if (crashAt != null) { const c = q.drums.findIndex((n) => (n.voice === 'hat' || n.voice === 'ride') && Math.abs(n.t - crashAt) < 0.05); if (c >= 0) q.drums.splice(c, 1); q.drums.push({ t: crashAt, p: PIECE.crash, v: 0.85, d: 0.5, voice: 'crash' }); if (!q.drums.some((n) => n.voice === 'kick' && Math.abs(n.t - crashAt) < 0.05)) q.drums.push({ t: crashAt, p: 36, v: 0.88, d: 0.2, voice: 'kick' }); q.drums = tidy(q.drums); }
    // their riff back in the hole: all of it, then only its tail, then the drums have it
    const share = X.riff && L.openness(t0 + 1, 3, H.loop) > 0.6 ? (mem.riffs = (mem.riffs || 0) + 1) % 3 : 1.5;
    if (X.riff && share === 0) { for (const n of X.riff) if (n.t >= 2) { q.drums = q.drums.filter((x) => x.voice === 'kick' || x.voice === 'pedal' || Math.abs(x.t - n.t) > 0.2); q.drums.push({ t: n.t, p: n.iv > 4 ? 47 : 45, v: 0.5 + 0.2 * level, d: 0.2, voice: 'fill' }); } q.drums = tidy(q.drums); }
    else if (X.riff) { const own = share === 2 ? q.bass.filter((n) => n.t < 1.9) : []; q.bass = X.riff.filter((n) => share !== 2 || n.t >= 1.9).map((n, i, a) => ({ t: n.t, iv: n.iv, d: Math.max(0.2, ((a[i + 1] ? a[i + 1].t : 4) - n.t) * 0.85), v: (0.62 + 0.3 * level) * (n.t % 1 ? 0.88 : 1), voice: 'bass' })); q.bass = [...own, ...q.bass]; }
    for (const p of PARTS) queue[p] = [...(off ? queue[p].filter((n) => n.at < t0 + off - EPS) : []), ...q[p].filter((n) => n.t >= off - EPS).map((n) => ({ ...n, at: t0 + n.t }))];
    if (brk && t0 >= brk.from - EPS && t0 < brk.to) breakBar(brk.to === nx);
    if (trade) { const span = trade.n * 4, k2 = mod(t0 - trade.from, span * 2); if (k2 < span) { if (speech && speech.who) speech = null; } }
    if (!off) for (const p of ['keys', 'guitar']) run[p] = q[p].length && in_(p) ? run[p] + 1 : 0;
    say(X);
  }
  // stop-time: the one, and then nothing but the player
  function breakBar(lastBar) {
    const first = Math.abs(t0 - brk.from) < EPS || brk.to - brk.from > 8; speech = null;
    for (const p of PARTS) queue[p] = [];
    if (first) { queue.drums.push({ at: t0, t: 0, p: 36, v: 0.92, d: 0.2, voice: 'kick' }, { at: t0, t: 0, p: PIECE[St === 'jazz' || t0 !== brk.from ? 'snare' : 'crash'], v: 0.8, d: 0.4, voice: 'crash' }); queue.bass.push({ at: t0, t: 0, deg: 'R', d: 0.35, v: 0.88, voice: 'bass' }); queue.keys.push({ at: t0, t: 0, d: 0.35, v: 0.78, n: 4, kind: 'chord' }); if (in_('guitar')) queue.guitar.push({ at: t0, t: 0, d: 0.35, v: 0.7, n: 3, kind: S.gtr === 'power' ? 'power' : 'double' }); }
    if (lastBar) { queue.drums.push({ at: t0 + 3.5, t: 3.5, p: 38, v: 0.6, d: 0.1, voice: 'fill' }, { at: t0 + 3.75, t: 3.75, p: 38, v: 0.78, d: 0.1, voice: 'fill' }); crashNext = true; }
  }
  function pickHook() { const sets = St === 'neosoul' || St === 'lofi' ? [['R', '5', '8', '7'], ['R', '5', '7', '5'], ['R', '3', '5', '8']] : St === 'funk' ? [['R', '8', '7', '5'], ['R', '7', '8', '5'], ['R', 'R', '8', '7'], ['R', '5', '7', '8']] : [['R', '5', '8', '5'], ['R', 'R', '5', '8'], ['R', '3', '5', '8']]; return sets[Math.floor(R() * sets.length)]; }

  /* ------------------------------------------------------------------------------------------ conversation */
  const WANT = { guitar: 3, keys: 2.4, bass: 0.9, drums: 0.8 };
  function who(len, { only = null } = {}) {
    const can = PARTS.filter((p) => in_(p) && (only ? only.includes(p) : true) && p !== lastWho); const pool = can.length ? can : PARTS.filter((p) => in_(p) && (!only || only.includes(p))); if (!pool.length) return null;
    const w = pool.map((p) => WANT[p] * (turns[p] ? 1 / (1 + 0.35 * turns[p]) : 1.2) * (p === 'drums' && (len > 4.1 || tier === 0) ? 0.1 : 1) * (p === 'bass' && len > 4.1 ? 0.2 : 1)); let x = R() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x <= 0) return pool[i]; } return pool[0];
  }
  const TURN_FOR = { guitar: ['answer', 'climb', 'echo', 'head', 'tail', 'mirror'], keys: ['echo', 'answer', 'tail', 'mirror', 'climb'], bass: ['tail', 'head', 'answer'], drums: ['echo', 'head', 'tail'] };
  function speak(p, t, len, { recall = false, v = null, solo: isSolo = false, how = 0.5 } = {}) {
    const lines = L.motifs.filter((m) => m.moves), pool = lines.length ? lines : L.motifs; let motif = null, back = false;
    if (pool.length) { motif = pool[pool.length - 1]; const old = pool.slice(0, -2).filter((m) => t - m.at > 14 && m.notes.length >= 3); if (old.length && (recall || R() < 0.22)) { motif = old.sort((a, b) => a.used - b.used || b.notes.length - a.notes.length)[0]; back = true; } }
    if (motif && !motif.moves) back = false;
    if (!motif && bandMotif && bandMotif.used >= 2) bandMotif = null;   // said twice is a hook, three times is a rut
    if (!motif) motif = bandMotif;
    const n = (turns[p] = (turns[p] || 0) + 1), T = TURN_FOR[p], turn = motif && motif.used === 0 && !back ? T[0] : T[(n + (motif ? motif.used : 0)) % T.length];
    if (motif) motif.used++;
    const range = { guitar: [59, 79], keys: [62, St === 'lofi' ? 76 : 81], bass: [33, 48], drums: [55, 79] }[p], reg = L.register(last); let [lo, hi] = range;
    // out of the way of where they've been singing
    if (p === 'guitar' && reg != null && reg > 70) { lo = 55; hi = 74; } if (p === 'keys' && reg != null && reg > 70) { lo = 57; hi = 77; } else if (p === 'keys' && reg != null) { lo = 64; hi = St === 'lofi' ? 76 : 81; }
    const args = { chordAt: chordAhead, K: H.K, style: St, lo, hi, R, v: v ?? clamp(0.42 + 0.42 * level, 0.3, 0.92), swing8: S.swing[0] === 8 && pct() > 0.57, busy: parts[p].busy, fill: ({ jazz: 0.75, blues: 0.4, funk: 0.5, neosoul: 0.45 }[St] || 0.15) * (p === 'drums' ? 0.6 : 1) };
    // room for two sentences: the phrase, a breath, and then what follows from it
    const first = !isSolo && len >= 5 ? Math.max(3, Math.min(4, len / 2 + 0.5)) : len; let ns = isSolo && p === 'drums' ? drumSentence({ motif: said ? null : motif, from: t, len, how, fills: S.fills, R, v: args.v + 0.1, cells, piece: PIECE }) : isSolo ? sentence({ ...args, motif: motif !== bandMotif && (said % 2 === 0 || back) ? motif : null, from: t, len, how, prev: soloAt }) : compose({ motif, turn, from: t, len: first, ...args });
    if (isSolo && ns.length) { soloAt = p === 'drums' ? null : ns[ns.length - 1].p; said++; }
    if (!isSolo && len >= 5 && ns.length) { const at = Math.ceil(Math.max(t + first, ns[ns.length - 1].t + 1) - EPS); if (t + len - at >= 1.5) { const more = compose({ motif, turn: turn === 'climb' ? 'tail' : 'climb', from: at, len: t + len - at, ...args, v: args.v * 1.06 }); if (more.length > 1) { const k = ns.length - 1; ns[k].d = Math.min(ns[k].d, Math.max(0.3, more[0].t - ns[k].t - 0.3)); ns = [...ns, ...more]; } } }
    if (ns.length < 2) return false;
    if (!motif || motif === bandMotif) { bandMotif = { at: t, notes: ns.map((x) => ({ t: x.t - Math.floor(ns[0].t / 2) * 2, p: x.p, v: x.v, d: x.d })), moves: true, used: motif ? motif.used : 0, len: 2 }; }
    if (p === 'drums' && isSolo) ns = tidy(ns).map((x) => ({ ...x, voice: 'fill' })); else if (p === 'drums') { const top = Math.max(...ns.map((x) => x.p)), bot = Math.min(...ns.map((x) => x.p)); ns = ns.map((x, i) => { const h = top === bot ? 1 : (x.p - bot) / (top - bot); const vo = i === ns.length - 1 ? 'floor' : h > 0.66 ? 'snare' : h > 0.33 ? 'tom1' : 'tom2'; return { ...x, p: PIECE[vo], d: 0.2, voice: 'fill' }; }); }
    const end = Math.max(...ns.map((x) => x.t + 0.3)), from = ns[0].t;
    speech = { who: p, notes: ns, from: Math.min(from, t), to: p === 'drums' || p === 'bass' ? end : Math.max(end, Math.min(t + len, Math.ceil(end))), born: t, turn, back, solo: isSolo, own: !L.motifs.length };
    lastWho = p; lastSaid = speech.to;
    // the bass player keeps the one, whoever is talking
    if (p === 'bass') speech.notes = ns.filter((x) => Math.abs(mod(x.t, 4)) > 0.05);
    const say = isSolo ? (back ? 'out front, bringing back an early idea of yours' : motif && motif !== bandMotif ? 'out front, starting from your rhythm' : 'out front, taking the solo') : speech.own ? 'trying a small idea in the quiet' : back ? 'bringing back a phrase you played earlier' : motif && !motif.moves ? 'answering your rhythm' : `answering: ${TURN_WORDS[turn]}`;
    doing[p] = say; return true;
  }
  function converse(t, now) {
    if (speech && t >= speech.to - EPS) { hush[speech.who] = speech.who === 'keys' || speech.who === 'guitar' ? Math.ceil(t / 4 - EPS) * 4 : 0; speech = null; relabel(now); }
    if (speech && !speech.solo && L.lastAt > speech.born + 0.35 && L.mode(now) === 'line' && L.openness(t, 1.5, H.loop) < 0.75) { const keep = speech.notes.filter((n) => n.t < Math.floor(t) + 0.55); speech.notes = keep; speech.to = Math.min(speech.to, Math.floor(t) + 1); lastSaid = speech.to; doing[speech.who] = 'you came back in, so finishing the thought'; }
    if (speech || drop || ending || brk || stop || still || Math.abs(t * 2 - Math.round(t * 2)) > EPS) return;
    const inBar = mod(t, 4), b = bar - secStart, pos = mod(b, 8);
    if (solo && t >= solo.from - EPS) {
      if (t >= solo.to - EPS) { solo = null; crashNext = true; return; }
      if (solo.part === 'you' || !PARTS.includes(solo.part)) return;
      const left = solo.to - t, len = Math.min(left, [3.5, 6, 4.5, 7.5][Math.floor(R() * 4)]); if (len < 1.5) return;
      if (t > lastSaid + 0.45 || lastWho !== solo.part || t === solo.from) speak(solo.part, t, len, { solo: true, how: 1 - (left - len / 2) / (solo.to - solo.from), recall: R() < 0.3, v: clamp(0.55 + 0.35 * (1 - left / (solo.to - solo.from)) + 0.15 * level, 0, 0.95) }); return;
    }
    if (trade && t >= trade.from - EPS) {
      const span = trade.n * 4, k = mod(t - trade.from, span * 2); if (k < span) return;
      const left = span * 2 - k, turn = Math.floor((t - trade.from) / (span * 2)); if (left < 1.4) return;
      if (trade.i !== turn + 1) { trade.i = turn + 1; soloAt = null; const order = ['guitar', 'keys', 'drums', 'bass'].filter(in_); trade.who = order[turn % order.length]; }
      if (trade.who && t >= lastSaid) speak(trade.who, t, Math.min(left - 0.5, 7.5), { solo: true, how: 0.3 + 0.6 * (k / span - 1) }); return;
    }
    if (section.name === 'intro' || bar < 2 || t < lastSaid + 1) return;
    const mode = L.mode(now), rest = now - L.lastAt, loop = H.loop;
    if (!L.any || rest > 9) {   // nobody is playing: the four of them talk among themselves, quietly, one idea every few bars
      if (bar >= 4 && pos % 4 === 2 && inBar === 0 && t - lastSaid > 5) speak(who(5, { only: ['keys', 'guitar', 'bass'] }), t, 5.5, { v: 0.3 + 0.3 * level }); return;
    }
    if (mode === 'chords' || mode === 'rhythm') {   // they never stop: a word in the holes, after a lick of theirs or at a sentence's end
      if (t - lastSaid < 9) return; const m = L.motifs[L.motifs.length - 1], fresh = m && m.lick && m.moves && m.used === 0 && t - m.at < 7 && rest < 3;
      const lickThere = (x) => L.strokes.some((s) => s.n === 1 && !s.pad && s.t > x - loop - 0.1 && s.t < x - loop + 1.8);
      const real = rest > 1.3 && L.openness(t, 2, loop) > 0.5 && (rest > 2.2 || ![0, 1, 2, 3, 4, 5, 6, 7, 8].some((i) => L.expect(t + i / 4, loop) > 0.55));   // a real hole, not the space between two chops
      if (real || (fresh && inBar >= 1.5 && inBar <= 2.5) || (pos % 4 === 3 && inBar === 2 && level > 0.22 && !lickThere(t) && bar > 5 && R() < 0.75)) { if (lickThere(t) && !real) return; const p = who(2, { only: fresh || real ? ['guitar', 'keys'] : ['guitar', 'keys', 'bass'] }); if (p) speak(p, t, real ? 3 : 2, { recall: !fresh, v: clamp(0.36 + 0.4 * level, 0.3, 0.85) }); }
      return;
    }
    // a line with breath in it. Their silence is heard at once; a silence they always leave is seen coming.
    if (L.lastAt < cooled) return;
    const open = L.openness(t, 2, loop), known = bar >= 5 && L.openness(t, 1, loop) > 0.9 && open > 0.9 && rest > 0.6;
    if (!(known || (rest > 0.95 && (open > 0.4 || rest > 1.5)))) return;
    let len = 2; while (len < 7 && L.openness(t + len, 1, loop) > 0.55) len += 1; if (bar < 5) len = Math.min(len, 4); len = len >= 6 ? len - 1 : len; if (rest > 0.95 && len < 3) len = rest > 1.5 || open > 0.7 ? 3 : 2.5;
    const p = who(len, bar < 6 ? { only: ['guitar', 'keys'] } : {}) || who(len); if (p && speak(p, t, len, {})) cooled = t;
  }

  /* ------------------------------------------------------------------------------------------ surprises */
  // did the bar at b have half the hits, or fewer, of every one of the four before it?
  function thinned(b) { const n = (a) => L.strokes.filter((x) => x.t >= a - 0.12 && x.t < a + 3.88).length, k = n(b); return k > 0 && b >= 16 && [4, 8, 12, 16].every((d) => n(b - d) >= 2 * k); }
  // they have doubled what they play inside this bar: grow with them to the end of it, and land the next one
  function lean(from, now) {
    const off = from - t0; if (leaning === bar || tier === 2 || off < 1 || off > 2.5 || drop || still || stop || brk || solo || trade || ending || build || dyn || section.name || bar < 4 || St === 'jazz' || St === 'reggae' || now - L.lastAt > 0.5) return;
    const here = L.strokes.filter((s) => s.t >= t0 - 0.12), past = L.strokes.filter((s) => s.t >= t0 - 8.12 && s.t < t0 - 0.12), span = now - t0 + 0.12;
    if (here.length < 4 || here.length / span < 1.8 || !past.length || here.length / span < 2.4 * past.length / 8 || past.length / 8 > 1.1) return; leaning = bar;
    const up = (at) => 1 + 0.5 * (at - from + 0.5) / (4 - off);
    for (const p of PARTS) for (const n of queue[p]) if (n.at >= from - EPS) n.v = Math.min(0.92, n.v * up(n.at));
    for (const t of [2.5, 3, 3.25, 3.5, 3.75]) if (pct() < 0.55 || t % 0.5 === 0) if (t0 + t >= from - EPS && !queue.drums.some((n) => n.voice !== 'hat' && n.voice !== 'kick' && Math.abs(n.at - t0 - t) < 0.1)) queue.drums.push({ at: t0 + t, t, p: 38, v: 0.34 + 0.4 * (t - 2.75), d: 0.1, voice: 'fill' });
    crashNext = true; doing.drums = 'you picked up, so building into the next bar';
  }
  function surprises(t, now) {
    const off = t - t0, chords = L.mode(now) !== 'line';
    if (stop) {
      if (L.lastAt > stop.from + 0.1) { stop = null; crashNext = false; write(now, off, { crashAt: Math.ceil(off * 2 - EPS) / 2 < 4 ? Math.ceil(off * 2 - EPS) / 2 : null, fresh: false }); }
      return;
    }
    if (ending || brk || drop || solo || trade || gone || (still && down.size) || bar < 5 || off < 0.25 || Math.abs(t * 2 - Math.round(t * 2)) > EPS) return;
    // they were there on every bar and now they aren't
    if (now - L.lastAt > 0.32 && (level > 0.2 || still)) {
      if (breakdown > t0 - 17) return;
      let miss = 0; for (let x = Math.ceil((now - 1.3) * 4) / 4; x < now - 0.13; x += 0.25) if (x > L.lastAt + 0.13 && L.expect(x, H.loop) > 0.93) miss += Math.abs(mod(x, 4)) < 0.01 ? 2 : 1; else if (x > L.lastAt + 0.13 && Math.abs(mod(x, 4)) < 0.01 && bar % 4 === 0 && L.always(x)) miss += 3;
      // a stop they made once before makes the next one likelier, not harder to believe: a longer silence settles it
      let gap = 0; if (chords) for (let x = Math.ceil((now - 2.2) * 4) / 4; x < now - 0.13; x += 0.25) if (x > L.lastAt + 0.13 && L.expect(x, H.loop) > 0.78) gap++;
      if ((miss >= (chords ? 2 : 3) || gap >= 4) && off < 3) {
        const clear = () => { for (const p of PARTS) queue[p] = queue[p].filter((n) => n.at < t - EPS); speech = null; };
        // one note held where there was a groove: hold it with them, without the drums
        if (down.size && L.lastAt > t0 - 0.2) { clear(); still = { from: t }; level = Math.min(level, 0.3); role = { keys: 'pad', guitar: 'out', drums: 'space' }; if (in_('bass')) queue.bass.push({ at: Math.ceil(t * 2 - EPS) / 2, deg: 'R', d: t0 + 3.9 - t, v: 0.46, voice: 'bass' }); if (in_('keys')) queue.keys.push({ at: Math.ceil(t * 2 - EPS) / 2, d: t0 + 3.9 - t, v: 0.36, n: 3, kind: 'chord' }); doing.drums = 'out, so you can hold that'; doing.bass = doing.keys = 'holding it with you'; doing.guitar = 'laying out'; return; }
        // they had thinned out already: that is a breakdown, and it wants company, not an ending
        const one = L.strokes.filter((x) => x.t >= t0 - 4.12 && x.t < t0 - 0.12), goodbye = one.length && one.every((x) => x.t < t0 - 3.2) && H.rootAt(t0 - 1) === H.K.tonic;   // one last chord, at home, on the one
        if (off <= 3 && !goodbye && thinned(t0 - 4)) { breakdown = t0; relabel(now); return; }
        clear();
        // everybody landed at home on the one, and then nothing: that was the last hit, and it doesn't need another
        if (off <= 1.6 && (goodbye || H.rootAt(t0) === H.K.tonic) && !H.told && t - toldAt > 24) { gone = { at: t, hit: true, ring: bassAt < t0 - 0.1 }; queue = { drums: [], bass: [], keys: [], guitar: [] }; doing.drums = doing.bass = doing.keys = doing.guitar = 'letting that be the last one, unless you come back'; return; }
        stop = { from: L.lastAt, to: t0 + 4 };
        doing.drums = 'you stopped, so we stopped'; doing.bass = doing.keys = doing.guitar = 'holding the silence with you'; return; }
    }
    // a big hit, or a sudden lean in: don't wait for the bar line
    const s = L.strokes[L.strokes.length - 1]; if (!chords && L.motifs.length < 1) return; if (!s || now - s.t > 0.6 || off > 2.5) return;
    const before = L.strokes.filter((x) => x.t > s.t - 9 && x.t < t0 - 0.12), rec = L.strokes.filter((x) => x.t >= t0 - 0.12); if (before.length < 6) return;
    const jump = Math.max(...rec.map((x) => x.v)) - before.reduce((a, x) => a + x.v, 0) / before.length;
    if (jump > 0.24 && tier < 2 && level < 0.68 && !surprises[bar]) { surprises[bar] = true; L.tick(now); dyn = null; const lift = feelLevel(bar); if (lift > level + 0.02 || jump > 0.35) { for (let i = 0; i < 5; i++) L.tick(now); secStart = bar; write(now, off, { crashAt: Math.ceil(off - EPS), fresh: false }); doing.drums = 'catching that hit and lifting'; } }
  }
  // the chord moved and we only just heard it: bass first, then the chords
  function changed(t) {
    if (ending && t >= ending.hit - EPS) return; const at = Math.ceil(t * 2 - EPS) / 2;
    if (stop || (still && L.held.size) || (brk && t >= brk.from && t < brk.to)) return;
    if (in_('bass') && !talkerIs('bass', at)) { queue.bass = queue.bass.filter((n) => n.at < t - EPS || Math.abs(n.at - at) > 0.3); const nx = queue.bass.filter((n) => n.at > at).sort((a, b) => a.at - b.at)[0]; queue.bass.push({ at, deg: 'R', d: clamp((nx ? nx.at : t0 + 4) - at, 0.25, 1.4), v: 0.6 + 0.25 * level, voice: 'bass' }); }
    if (in_('keys') && role.keys !== 'out' && !talkerIs('keys', at) && at < t0 + 4 && St !== 'reggae' && !queue.keys.some((n) => n.at >= at - EPS && n.at < at + 0.8)) { const nx = queue.keys.filter((n) => n.at > at).sort((a, b) => a.at - b.at)[0]; queue.keys.push({ at, d: clamp((nx ? nx.at : t0 + 4) - at, 0.3, 2), v: 0.4 + 0.2 * level, n: 3, kind: 'chord' }); }
    if (in_('guitar') && role.guitar === 'part' && !talkerIs('guitar', at) && at < t0 + 4 && St !== 'reggae' && S.gtr !== 'arp' && !queue.guitar.some((n) => n.at >= at - EPS && n.at < at + 0.8)) queue.guitar.push({ at, d: 0.9, v: 0.4 + 0.25 * level, n: S.gtr === 'power' ? 3 : 2, kind: S.gtr === 'power' ? 'power' : 'double', voice: 'guitar' });
    const b = bars[bars.length - 1]; if (b) { const c = { beat: Math.max(t0, Math.round(H.changedAt * 4) / 4), name: H.chord.name }, i = b.chords.findIndex((x) => Math.abs(x.beat - c.beat) < 0.3); if (i >= 0) b.chords[i] = c; else b.chords.push(c); }
    if (doing.bass) doing.bass = `heard the change, going to ${H.chord.name}`;
  }

  /* ------------------------------------------------------------------------------------------ words on the screen */
  function say(X) {
    const c = H.chord.name, was = speech ? speech.who : null, quiet = L.any && L.talking(last - lead), set = (p, s) => { if (p !== was) doing[p] = s; };
    set('drums', !parts.drums.on ? 'laying out' : ending ? 'setting up the last hit' : brk ? 'stop-time: hit it and wait' : drop ? 'just the hat foot' : X.fill === 4 ? 'a full bar of fill to land the next section' : X.fill === 2 ? 'a fill into the next part' : build ? 'building to the downbeat' : feel === 'half' ? 'half-time, snare on three' : feel === 'double' ? 'double-time' : tier === 0 ? (St === 'jazz' ? 'soft ride, feathering the kick' : 'keeping it small, quiet hat') : tier === 2 ? 'leaning in with you' : X.catch && X.catch.length ? 'kick under your pushes' : St === 'jazz' ? 'swinging on the ride' : 'holding the pocket');
    set('bass', !parts.bass.on ? 'laying out' : !in_('bass') ? 'listening for the key' : ending ? `heading home to ${H.K.key.root}` : X.riff ? 'doubling your riff' : drop ? `one long ${c.replace(/^([A-G][#b]?).*/, '$1')}` : waited ? 'waiting a moment to hear your change' : S.bass === 'walk' && tier ? `walking through ${c}` : X.next && X.next.beat === t0 + 4 && X.next.conf > 0.5 ? `on ${c}, leading into ${X.next.ch.name}` : St === 'jazz' ? `two-feel on ${c}` : `with the kick on ${c}`);
    set('keys', !parts.keys.on || !in_('keys') ? (parts.keys.on ? 'listening before coming in' : 'laying out') : drop ? 'one held chord' : role.keys === 'out' ? 'laying out to make room' : role.keys === 'pad' ? `holding ${c} under you` : role.keys === 'thin' ? 'a few short chords, no more' : X.mode === 'chords' ? 'chords in the gaps you leave' : `comping on ${c}`);
    set('guitar', !parts.guitar.on || !in_('guitar') ? (parts.guitar.on ? 'listening before coming in' : 'laying out') : role.guitar === 'out' ? (quiet ? 'waiting for your next breath' : 'laying out, listening') : role.guitar === 'colour' ? (queue.guitar.some((n) => n.at >= t0 - EPS && n.at < t0 + 4) ? 'long notes, moving slowly over the chords' : 'leaving this bar to you') : { chank: 'short chops between your hits', skank: picking({ S, mode: L.mode(t0), habit: L.habit(bar) }) ? 'a muted line between your chops' : tier === 2 && pats.gtr % 2 ? 'the skank on every off beat' : 'the skank on two and four', power: 'big chords behind you', arp: 'picking through the chord', double: 'two-note chords, off the beat' }[S.gtr]);
    if (solo) { for (const p of PARTS) if (p !== solo.part && in_(p)) doing[p] = p === 'drums' || p === 'bass' ? `holding it down for ${solo.part === 'you' ? 'your' : `the ${solo.part}`} solo` : `making room for ${solo.part === 'you' ? 'you' : `the ${solo.part}`}`; }
    else if (trade && !speech) { const mine = mod(t0 - trade.from, trade.n * 8) < trade.n * 4; for (const p of ['keys', 'guitar']) if (in_(p)) doing[p] = mine ? 'your turn; listening' : 'our turn'; }
  }
  function relabel(now) { say(room(now)); }

  /* ------------------------------------------------------------------------------------------ playing it */
  // who is out front, and how far back that puts the rest
  const stage = (p, at) => (solo && at >= solo.from - EPS && at < solo.to ? (solo.part === p ? (p === 'drums' ? 1.3 : 1.16) : solo.part === 'you' ? 0.84 : 0.76) : trade && at >= trade.from - EPS ? (mod(at - trade.from, trade.n * 8) < trade.n * 4 ? 0.68 : 1.05) : 1);
  function play(p, n, out, from) {
    const ms = (n.voice === 'fill' ? 2 : S.lay[n.voice] ?? S.lay[p] ?? 0) + pocket * 1.25 + 2.5 * Rh() * (p === 'drums' ? 1.2 : 2), t = Math.max(from, Math.min(from + 1.2, t0off(n) + ms * bpm / 60000));
    const lv = (1 + 0.5 * parts[p].level) * stage(p, n.at), v = clamp(n.v * lv * (0.94 + 0.12 * Rh()), 0.04, 1), ch = n.at > from + 0.2 ? H.predict(Math.floor(n.at * 2 + EPS) / 2).ch : still ? underHeld(H.chord) : H.chord, add = (pp, d, vv = v, dt = 0) => out.push({ part: p, p: pp, t: t + dt, d: Math.max(0.05, d), v: clamp(vv, 0.04, 1) });
    if (p === 'drums') return add(n.p, n.d);
    if (p === 'bass') { if (Math.abs(t - bassAt) < 0.09) return; bassAt = t; }   // one string at a time
    // nothing long hangs over a change that is coming or that we aren't sure of
    let d = n.d; if (n.p == null) { const nx = H.next(n.at, 4, !L.any); const lim = nx && nx.conf > 0.3 ? nx.beat : t0 + 4; d = Math.max(0.1, Math.min(d, lim - n.at - 0.03)); if (H.sure < 0.5 && mod(n.at, 4) < 0.1 && L.any) d = Math.min(d, 0.85); }
    if (n.p != null) { let q = n.p; if (!alike(H.heard[t0 - 1], ch) && mod(n.at, 4) < 2 && !ch.pcs.includes(q % 12)) q = snap(q, new Set(ch.pcs));   // the chord has just moved: its own notes first
      if (Math.abs(n.at - Math.round(n.at)) < 0.05 && avoid(mod(q, 12), ch)) q = snap(q, new Set(ch.pcs)); if (p === 'bass') lastBass = q; return add(q, d); }
    if (p === 'bass') {
      let q; if (n.iv != null) { q = bassPitch('R', ch, bx()) + n.iv; if (q < 28) q += 12; if (q > 50) q -= 12; } else if (n.deg === 'lead') { const goal = H.predict(Math.floor(n.at) + 1), nx = goal.conf >= 0.45 ? goal : null; q = nx && (S.bass === 'walk' || !alike(nx.ch, ch)) ? leadTo(nx.ch, lastBass, { ...bx(), R }) : bassPitch(lastBass % 12 === (ch.root + ch.fifth) % 12 ? '3' : '5', ch, bx()); } else if (n.deg === 's2') q = stepBy(bassPitch('R', ch, bx()), 1, lineScale(ch, H.K, St)); else q = bassPitch(n.deg, ch, bx());
      if (n.deg === '3' && ch.third == null) q = bassPitch('5', ch, bx());
      if (S.bass === 'walk' && q === lastBass && mod(n.at, 4) > 2.9) q += q > 40 ? -2 : 2, q = snap(q, lineScale(ch, H.K, St)), q = q === lastBass ? q + 1 : q;
      lastBass = q; return add(q, d);
    }
    if (p === 'keys') { // a chord that stays put gets a new top now and then, as a hand would find
      if (prevKeys && ch === lastVoiced && mod(n.at, 4) < 1.01 && R() < 0.4) { const up = R() < 0.5 ? 3 : -3; prevKeys = prevKeys.map((q) => q + up); } lastVoiced = ch;
      const vs = keysHit(ch, { ...bx(), S, mode: L.mode(last), register: L.register(last) }, n.n || 3, prevKeys); if (Math.abs(t - keysAt) < 0.09) return; keysAt = t; prevKeys = vs; vs.forEach((q, i) => add(q, d, v * (i === vs.length - 1 ? 1.05 : 0.9), i * 0.006)); return; }
    if (n.kind === 'guide') {   // the nearest third, seventh or fifth of the chord that isn't the note it is on; between chords, a step
      const prev = prevGtr && prevGtr.length === 1 ? prevGtr[0] : 67, pool = voicePcs(ch, H.K, { rich: S.rich, n: 3 }); let q = null;
      if (n.walk) q = stepBy(prev, prev > 69 ? -1 : 1, lineScale(ch, H.K, St)); else { let best = 99; for (let x = 60; x <= 76; x++) if (pool.includes(x % 12)) { const c = Math.abs(x - prev) + (x === prev ? 2.5 : 0); if (c < best) { best = c; q = x; } } }
      if (avoid(mod(q, 12), ch)) q = snap(q, new Set(ch.pcs)); prevGtr = [q]; return add(q, d);
    }
    const vs = guitarHit(ch, { ...bx(), S }, n.n || 3, prevGtr && prevGtr.length > 1 ? prevGtr : null, n.kind); prevGtr = vs;
    if (n.deg) return add(bassPitch(n.deg, ch, bx()) + 12, d);   // the bass player's line, an octave up
    if (n.kind === 'arp') { const f = vs.length < 4 ? [...vs, vs[0] + 12] : vs; return add(f[n.idx % f.length], d); }
    vs.forEach((q, i) => add(q, d, v * (i ? 0.92 : 1), i * 0.012));
  }
  // one low note held is the bass note, whatever chord the round would have had there
  const underHeld = (ch) => {
    let low = null; for (const h of L.held.values()) if (low == null || h.p < low) low = h.p;
    if (low == null || L.held.size > 2 || low % 12 === ch.root || (low >= 55 && ch.pcs.includes(low % 12))) return ch;
    const pc = low % 12, minor = !H.K.set.has((pc + 4) % 12) && H.K.set.has((pc + 3) % 12); return H.on(pc, minor ? 'm' : '');
  };
  const bx = () => ({ blue: H.blueThird, visit: form.cur ? form.cur.visits - 1 : 0, K: H.K, style: St, S, R, last: lastBass });
  const t0off = (n) => { const b = Math.floor(n.at / 4 + EPS) * 4; return b + warp(n.at - b, n.tri); };

  function finale(t, out, soft = 0, resume = false) {   // the last hit, agreed, and let it ring
    const K = H.K, q = K.minor ? (S.rich ? 'm7' : 'm') : St === 'blues' ? '7' : S.rich ? 'maj7' : '', ch = resume && H.chord.root === K.tonic ? H.chord : H.predictHome(K.key.root + q), add = (part, p, v, d, dt = 0) => { if (parts[part].on) out.push({ part, p, t: t + dt, d, v }); };
    if (!resume) H.home(ch, t); const g = soft || 1;
    if (!still) { add('drums', 36, 0.92 * g, 0.3); if (!soft) add('drums', 49, 0.8, 4); } add('bass', bassPitch('R', ch, { ...bx(), last: null }), 0.88 * g, 4.5);
    keysHit(ch, { ...bx(), mode: 'quiet', register: null }, 4, prevKeys).forEach((p, i) => add('keys', p, 0.7 * g, 4.5, 0.008 * i)); guitarHit(ch, bx(), 3, null, S.gtr === 'power' ? 'power' : 'arp').forEach((p, i) => add('guitar', p, 0.66 * g, 4.2, 0.02 * i));
    for (const p of PARTS) doing[p] = parts[p].on ? 'letting the last one ring' : 'laying out';
  }

  // quiet for longer than they usually are between two chords: letting one ring
  function ringing(now) {
    const idle = now - L.lastAt; if (!L.any || idle < 2.4 || L.mode(now) === 'line') return false;
    if (L.mode(now) === 'rhythm') return true;   // through a microphone a chord that has died away says nothing: stay with the last one heard
    const s = L.strokes.slice(-7), gaps = s.slice(1).map((x, i) => x.t - s[i].t).sort((a, b) => a - b); return !gaps.length || idle > 1.15 * gaps[gaps.length >> 1];
  }
  let pressed = null;   // a chord they pressed since the last plan: it is the chord, now
  function plan(now, from, to) {
    pressed = null;
    const out = []; let tempoOut; last = from;
    if (done) return { notes: out };
    const beat = Math.floor(from + EPS), isBeat = Math.abs(from - beat) < EPS, isBar = isBeat && beat % 4 === 0;
    L.tick(now, 0.42);
    let told = false; for (let i = 0; i < pend.length; i++) if (pend[i].at <= from + EPS) { const { d } = pend.splice(i--, 1)[0]; const b0 = bpm; try { apply(d, from); } catch { /* one it can't do is let go */ } if (bpm !== b0) tempoOut = bpm; told = true; }
    const moved = H.step(from, now, ringing(now), L.strokes);
    if (build && from >= build.to - EPS) { build = null; section = { name: 'chorus', from }; secStart = beat / 4 | 0; crashNext = true; dyn = { to: 0.85, e: L.energy }; section.name = null; }
    if (brk && from >= brk.to - EPS) brk = null;
    // still playing one held note a bar? then so are we; more than that, and the groove comes back
    if (still && L.strokes.length && L.strokes.filter((x) => x.t > Math.max(now - 2.2, still.from)).length >= 3) { still = null; if (!isBar && bar >= 0) write(now, from - t0, { fresh: false }); }
    // a held last note let go of at home was the end
    if (still && bar >= 0 && !down.size && from - t0 >= 1 && L.lastAt < t0 - 0.3 && !ending && (H.rootAt(t0) === H.K.tonic || H.rootAt(t0 - 1) === H.K.tonic)) { gone = { at: from }; still = null; queue = { drums: [], bass: [], keys: [], guitar: [] }; }
    // they stopped and didn't come back: one last chord on the bar line, home, and leave it there until they play
    const last1 = L.lastAt; if (lastHeard !== last1) { if (lastHeard != null && bar > 1) longest = Math.max(longest, Math.min(16, last1 - lastHeard)); lastHeard = last1; if (gone && last1 > gone.at - 0.3) { const back = gone.hit && last1 - gone.at < 9, x = Math.ceil((from - t0) * 2 - EPS) / 2; gone = null; still = null; if (!isBar) write(now, from - t0, { fresh: false, crashAt: back && x < 4 ? x : null }); else if (back) crashNext = true; } }
    const over = L.any && !gone && !ending && !solo && !trade && !drop && !brk && !build && !H.told && from - toldAt > 24 && bar > 3 && !down.size && isBar && ((stop && from >= stop.to - EPS) || now - last1 > Math.max(breakdown > t0 - 21 || thinned(Math.floor(last1 / 4 + 0.03) * 4) ? 11 : 6, longest * 1.25 + 1));
    if (over) { gone = { at: from }; stop = null; speech = null; queue = { drums: [], bass: [], keys: [], guitar: [] }; finale(from, out, clamp(level, 0.3, 0.65), true); }
    else if (stop && from >= stop.to - EPS) stop = null;
    if (gone) { if (gone.ring && isBeat) { gone.ring = false; finale(from, out, 0.35, true); } if (isBar) { bar = beat / 4; t0 = beat; bars.push({ bar, chords: [{ beat: t0, name: H.chord.name }], energy: 0.1, section: null, feel, playerLed: false }); level = 0.1; if (from > gone.at) for (const p of PARTS) doing[p] = 'waiting for you'; } return { notes: out, tempo: tempoOut }; }
    if (solo && from >= solo.to - EPS) { solo = null; crashNext = true; }
    if (drop && from - drop.from > 7.9 && L.energy > drop.e + 0.16 && isBar) { drop = null; crashNext = true; secStart = from / 4; }
    if (ending && from >= ending.hit - EPS) { if (!ending.hitDone) { ending.hitDone = true; finale(from, out); queue = { drums: [], bass: [], keys: [], guitar: [] }; speech = null; } if (from >= ending.hit + 4 - EPS) done = true; return { notes: out, tempo: tempoOut }; }
    if (isBar) {
      if (bar >= 0) {   // the bar that just went by, for the shape of the song
        const k = bar * 8, labs = [H.core.label(k + 1), H.core.label(k + 5)], pe = L.energy; form.settle(bar, pe); form.bar(bar, labs, pe, L.lastAt > t0 - 0.2);
        if (form.changed && !section.name && !build && !told) {
          // a change is only sure a bar after it happened; the section still began where the phrase did
          const n = form.start - secStart, whole = Math.round(n / 4) * 4; if (n > 2 && Math.abs(whole - n) <= 1 && secStart + whole <= bar + 1) form.start = secStart + whole;
          secStart = form.start; pats = hook = null; if (form.count > 1 && pe > 0.5 && form.start > bar) crashNext = true;
        }
      }
      bar = beat / 4; t0 = beat;
      if (section.name && section.name !== 'chorus' && section.name !== 'verse' && from - section.from >= 32) section = { name: null, from };
      if (section.name === 'chorus' && from - section.from >= 32) { section = { name: 'verse', from }; secStart = bar; }
      write(now); bars.push({ bar, chords: [{ beat: t0, name: H.chord.name }], energy: Math.round(level * 100) / 100, section: section.name || (stop ? 'stop' : form.cur ? form.cur.name : null), feel, playerLed: L.any && now - L.lastAt < 6 });
    } else if (told && bar >= 0) write(now, from - t0, { fresh: false });
    if (bar < 0) { bar = Math.floor(from / 4); t0 = bar * 4; write(now, from - t0); }
    if (drop && !drop.pickup && pend.some((x) => x.d.do === 'full' && Math.abs(x.at - t0 - 4) < 0.01)) { drop.pickup = true; for (const [t, v] of [[3, 0.45], [3.5, 0.6], [3.75, 0.75]]) if (t0 + t >= from - EPS) queue.drums.push({ at: t0 + t, t, p: 38, v, d: 0.1, voice: 'fill' }); }
    surprises(from, now); lean(from, now);
    if (moved && !isBar) changed(from);
    converse(from, now);
    if (stop && from >= stop.from && isBar && !stop.quiet) stop.quiet = true;
    // a player who has the floor plays their line instead of their part; the other chord player thins out
    for (const p of PARTS) {
      if (!in_(p)) continue;
      const q = queue[p], due = q.filter((n) => n.at >= from - EPS && n.at < to - EPS + (pocket < 0 ? 0.25 : 0) && !n.gone).sort((a, b) => a.at - b.at);
      for (const n of due) {
        n.gone = true;
        if (stop && !stop.quiet && n.voice !== 'pedal' && n.voice !== 'fill') continue;
        if (still && n.at > t0 + 0.3 && L.lastAt < t0 - 0.3) continue;   // they didn't play this bar: neither do we
        if (talkerIs(p, n.at)) { if (p === 'keys' || p === 'guitar') continue; if (p === 'bass' && Math.abs(n.t) > 0.05) continue; if (p === 'drums' && n.voice !== 'kick' && n.voice !== 'pedal') continue; }
        else if (hush[p] > n.at + EPS) continue;
        else if (speech && !speech.solo && (p === 'keys' || p === 'guitar') && speech.who !== 'drums' && n.d < 1 && n.at >= speech.from - EPS && n.at < speech.to && St !== 'reggae') continue;
        else if (speech && !speech.solo && p === 'guitar' && role.guitar === 'colour' && n.at >= speech.from) continue;
        play(p, n, out, from);
      }
    }
    if (speech && in_(speech.who)) for (const n of speech.notes) if (!n.gone && n.t >= from - EPS && n.t < to - EPS) { n.gone = true; play(speech.who, { ...n, at: n.t, voice: speech.who === 'drums' ? 'fill' : speech.who }, out, from); }
    // follow a clock that drifts
    if (isBeat && beat > 8 && now - L.lastAt < 2.5 && !(ending && from >= ending.hit - 4)) { const x = L.drift(); if (Math.abs(x) > 0.0012) { const want = clamp(bpm * (1 + 0.8 * x), base * 0.8, base * 1.25), k = want / bpm - 1; bpm = want; L.took(k); tempoOut = Math.round(bpm * 100) / 100; } }
    if (ending && isBeat && from >= ending.hit - 2 - EPS && ['neosoul', 'lofi', 'jazz', 'blues'].includes(St)) { bpm *= 0.965; tempoOut = Math.round(bpm * 100) / 100; }
    return tempoOut ? { notes: out, tempo: tempoOut } : { notes: out };
  }

  return {
    hear(ev) {
      if (!ev) return;
      if ((ev.type === 'on' || ev.type === 'chord') && last > 0) late += (clamp(last + 0.125 - lead - ev.beat, 0.02, 0.7) - late) * 0.1;
      if (ev.type === 'on') { if (ev.p != null) down.add(ev.id); L.on(ev); H.hear(ev); } else if (ev.type === 'off') { down.delete(ev.id); L.off(ev); H.off(ev); } else if (ev.type === 'chroma') { L.chroma(ev); H.hear(ev); } else if (ev.type === 'chord') { pressed = ev.name; L.on({ beat: ev.beat, v: 0.58 }, []); H.hear(ev); }
    },
    tell(d) { if (!d || typeof d !== 'object') return; directions.push({ ...d, beat: last }); const t = last === 0 && bar < 0 ? 0 : last + 0.25; pend.push({ d, at: typeof d.at === 'number' ? Math.max(t, d.at) : d.at === 'now' ? t : Math.ceil(t / 4 - EPS) * 4 }); },
    plan,
    state() {
      const nx = H.next(last, 8, !L.any);
      return { bar: Math.max(0, bar), beat: Math.round((last - t0) * 100) / 100, key: H.K.key, chord: pressed || H.chord.name, next: nx && nx.conf >= 0.45 ? nx.ch.name : null, section: section.name || (build ? 'build' : drop ? 'drop' : solo ? 'solo' : trade ? 'trade' : form.cur ? form.cur.name : null), energy: Math.round(level * 100) / 100, style: St, feel, ending: !!ending, done, players: Object.fromEntries(PARTS.map((p) => [p, { on: in_(p) && !(p === 'keys' && role.keys === 'out' && !talkerIs(p, last)) && !(p === 'guitar' && role.guitar === 'out' && !talkerIs(p, last)), doing: doing[p] }])) };
    },
    log: () => ({ bars, directions }),
  };
}
