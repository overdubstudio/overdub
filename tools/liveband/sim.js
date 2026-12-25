// The live band without a browser: a scene (scenes.js) plays, a brain answers, in the order a studio would have it.
// Causal: an event reaches the brain `latency` after it was played, and a plan is asked for `lead` beats before it sounds.
//   node tools/liveband/sim.js [--brain plain] [--scene funk-vamp,...] [--score] [--bars 0-8] [--wav DIR [--full]] [--json]
//     --brain: brain (the band's, the default), plain (the baseline), or a path to another; --score: print the parts bar by bar
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { scenes } from './scenes.js';
import { judge } from './judge.js';
import { rigFor } from '../../app/src/core/liveband/rigs.js';

const ROOT = resolve(import.meta.dirname, '../..');
export async function loadBrain(name) {
  const base = join(ROOT, 'app/src/core/liveband');
  const f = [resolve(name), join(base, name + '.js'), join(base, name, 'index.js')].find((x) => /\.js$/.test(x) && existsSync(x));
  if (!f) throw new Error(`no brain ${name}`);
  return (await import(pathToFileURL(resolve(f)).href)).createBrain;
}

export function simulate(createBrain, scene, { seed = 1, lead = 0.35, latency = 0.012 } = {}) {
  const brain = createBrain({ seed, meter: [4, 4], tempo: scene.tempo, style: scene.style, key: scene.key, lead });
  const notes = [], heard = [], states = [], tempo = [{ beat: 0, sec: 0, bpm: scene.tempo }], problems = [];
  const secAt = (b) => { let t = tempo[0]; for (const x of tempo) if (x.beat <= b) t = x; return t.sec + (b - t.beat) * 60 / t.bpm; };
  const beatAt = (s) => { let t = tempo[0]; for (const x of tempo) if (x.sec <= s) t = x; return t.beat + (s - t.sec) * t.bpm / 60; };
  const evs = [];
  scene.notes.forEach((n, i) => { if (!(scene.input === 'pads')) { evs.push({ sec: n.sec, ev: { type: 'on', id: 'p' + i, p: n.p, v: n.v } }, { sec: n.end, ev: { type: 'off', id: 'p' + i } }); } });
  scene.pads.forEach((c) => evs.push({ sec: Math.max(0, c.sec), ev: { type: 'chord', name: c.name } }));
  scene.tells.forEach((t) => evs.push({ beat: t.beat, tell: t.d }));
  evs.forEach((e) => { if (e.sec == null) e.sec = scene.secAt(e.beat); });
  evs.sort((a, b) => a.sec - b.sec);
  let i = 0, worst = 0, total = 0, done = null;
  const end = scene.bars * 4 + 8;
  for (let from = 0; from < end; from += 0.25) {
    const now = from - lead, nowSec = secAt(now);
    while (i < evs.length && evs[i].sec + (evs[i].tell ? 0 : latency) <= nowSec) {
      const e = evs[i++];
      if (e.tell) brain.tell({ at: 'bar', ...e.tell }); else { const ev = { ...e.ev, beat: beatAt(e.sec) }; heard.push(ev); brain.hear(ev); }
    }
    const a = performance.now(), r = brain.plan(now, from, from + 0.25), ms = performance.now() - a;
    worst = Math.max(worst, from > 4 ? ms : 0); total += ms;
    for (const n of r.notes || []) {
      if (!(n.t >= from - 1e-6 && n.t < from + 1.25) || !(n.d > 0) || !(n.v >= 0 && n.v <= 1) || !Number.isInteger(n.p) || !['drums', 'bass', 'keys', 'guitar'].includes(n.part)) problems.push({ from, n });
      notes.push({ ...n });
    }
    if (r.tempo && Math.abs(r.tempo - tempo[tempo.length - 1].bpm) > 1e-6) tempo.push({ beat: from, sec: secAt(from), bpm: r.tempo });
    if (from % 1 === 0) states.push({ at: from, ...brain.state() });
    if (brain.state().done && done == null) done = from;
  }
  // the player's notes on the band's grid, and the truth mapped there too
  const you = scene.notes.map((n) => ({ p: n.p, t: beatAt(n.sec), d: Math.max(0.05, beatAt(n.end) - beatAt(n.sec)), v: n.v }));
  const chart = scene.chart.map((c) => ({ beat: beatAt(scene.secAt(c.beat)), name: c.name }));
  return { scene, notes: notes.sort((a, b) => a.t - b.t), you, chart, states, tempo, log: brain.log(), problems, worst, mean: total / (end * 4), done, end };
}

const NN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], nm = (p) => NN[p % 12] + (Math.floor(p / 12) - 1);
const DR = { 36: 'kick', 35: 'kick', 38: 'snare', 40: 'ghost', 37: 'rim', 39: 'clap', 42: 'hat', 44: 'hat', 46: 'open', 49: 'crash', 57: 'crash', 51: 'ride', 53: 'ride', 54: 'tamb', 70: 'shake' };
const vel = (v) => String(Math.max(1, Math.min(9, Math.round(v * 9))));
// A bar as a musician can read it: 16 steps, drums as velocity digits 1-9, pitched parts as note names at their step.
export function score(run, [b0, b1] = [0, 999]) {
  const out = [];
  for (let b = b0; b <= Math.min(b1, run.scene.bars + 1); b++) {
    const st = run.states.find((s) => s.at === b * 4) || {}, inBar = (ns) => ns.filter((n) => Math.floor((n.t + 0.06) / 4) === b), step = (n) => Math.min(15, Math.max(0, Math.round((n.t - b * 4) * 4)));
    const truth = run.chart.filter((c) => Math.floor(c.beat / 4 + 0.02) === b).map((c) => c.name).join(' ');
    out.push(`bar ${b}  plays:${truth || '…'}  band thinks:${st.chord || '?'}  energy ${(+st.energy || 0).toFixed(2)}  ${st.feel || ''} ${st.section || ''}`);
    const row = (name, cells) => { if (cells.some((c) => c)) out.push('  ' + name.padEnd(6) + cells.map((c, i) => (i % 4 === 0 ? '|' : '') + (c || '.')).join(' ')); };
    const mel = (name, ns) => { const c = Array(16).fill(''); for (const n of ns.sort((x, y) => x.p - y.p)) { const s = step(n); c[s] += (c[s] ? '+' : '') + nm(n.p); } row(name, c); };
    mel('YOU', inBar(run.you));
    const D = {}; for (const n of inBar(run.notes.filter((x) => x.part === 'drums'))) { const k = DR[n.p] || 'tom'; (D[k] ||= Array(16).fill(''))[step(n)] = vel(n.v); }
    for (const k of Object.keys(D)) row(k, D[k]);
    for (const part of ['bass', 'keys', 'guitar']) mel(part, inBar(run.notes.filter((x) => x.part === part)));
    const say = Object.entries(st.players || {}).map(([k, v]) => `${k}: ${v.doing}`).join('; '); if (say) out.push('  (' + say + ')');
  }
  return out.join('\n');
}

// The rig of the scene's style (core/liveband/rigs.js): the one with nothing to download, or --full with the sampled kits
export function toProject(run, { player = 'keys', light = true } = {}) {
  const len = run.end, rig = rigFor(run.scene.style, { player, light }), ids = (id, xs) => xs.map((x, i) => ({ id: `fx_${id}${i}`, on: true, ...x }));
  const T = (id, ns) => ({ id: 't_' + id, name: id, kind: 'instrument', instrument: { device: rig[id].device, params: rig[id].params }, inserts: ids(id, rig[id].inserts), gain: rig[id].gain, pan: rig[id].pan, mute: false, solo: false, clips: [{ id: 'c_' + id, kind: 'notes', start: 0, length: len, by: 'overdub', notes: ns.map((n, i) => ({ id: 'n' + i.toString(36), p: n.p, t: n.t, d: n.d, v: n.v })) }] });
  return { tempo: run.scene.tempo, meter: [4, 4], master: { gain: rig.master.gain, inserts: ids('m', rig.master.inserts) }, tracks: ['you', 'drums', 'bass', 'keys', 'guitar'].map((id) => T(id, id === 'you' ? run.you : run.notes.filter((n) => n.part === id))) };
}
async function wav(run, file, light = true) {
  const { createProject } = await import('../../app/src/core/project.js'); const { renderSong } = await import('../../app/src/engine/node/render.js'); const { encodeWav } = await import('../../app/src/engine/node/io.js').catch(() => ({}));
  const r = renderSong({ ...createProject({}), ...toProject(run, { light }) }, { from: 0, to: run.end, tail: 1 });
  if (encodeWav) return writeFileSync(file, encodeWav(r));
  const n = r.channels[0].length, b = Buffer.alloc(44 + n * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(r.sr, 24); b.writeUInt32LE(r.sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 1]) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r.channels[c][i])) * 32767), 44 + i * 4 + c * 2);
  writeFileSync(file, b);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (k, d = null) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] == null ? true : process.argv[i + 1]; };
  const create = await loadBrain(arg('brain', 'brain')), only = arg('scene') ? String(arg('scene')).split(',') : null, rows = [];
  for (const s of scenes(only)) {
    const run = simulate(create, s), j = judge(run);
    if (arg('score')) console.log(`\n### ${s.id}: ${s.title} (${s.style}, ${s.key.root} ${s.key.scale}, ${s.tempo} BPM)\n` + score(run, String(arg('bars', '0-999')).split('-').map(Number)));
    if (arg('wav')) { mkdirSync(String(arg('wav')), { recursive: true }); await wav(run, join(String(arg('wav')), `${s.id}.wav`), !arg('full')); }
    rows.push({ scene: s.id, ...j });
  }
  console.log(arg('json') ? JSON.stringify(rows, null, 1) : rows.map((r) => `${r.scene.padEnd(13)} ${Object.entries(r).filter(([k]) => k !== 'scene').map(([k, v]) => `${k} ${v}`).join('  ')}`).join('\n'));
}
