// What a lab may say something costs: figures that mean the same on a busy machine as on a quiet one, so a lab can
// block a merge. The thread's CPU time is counted, not the wall clock's, and always against work that doesn't change,
// done just before and after on the same thread. How many turns are taken is fixed, whatever they read: the lowest of
// as many as it takes to pass would let through what costs too much, since a ratio also reads low when it is the
// reference that a busy machine slowed.
//
//   songCost(render)         a song render's share of real time on a quiet machine, in %: against Lamp Tines' GRAND, 16
//                            voices, which is 2.1%. The budgets for held voices were set against it. (pins.js reference()
//                            won't do for these: in a process that has rendered several devices GRAND itself reads 2.3 to
//                            2.8% by it, the engine's shared code being slower there, and the budgets would tighten)
//   cost(render)             the same for a kernel on its own, against pins.js reference()
//   msOf(work)               the same for work that isn't sound: ms on a quiet machine
//   times(work, ref)         how many times what `ref` costs `work` does. All four: the median of five turns
//   checkCost(def)           the device check's own figure (kernel/check.js: 4 s of its phrase, or of the DI strum)
//   checkDeviceNode(def, o)  engine/node/check.js's, its cpu read the same way. The check reads the wall clock, which a
//                            busy machine only makes longer: a reading inside the check's 25% stands, and one over it is
//                            taken again by checkCost, with the warning if that is over too
//   beside(work, ref)        times() for work whose slowing comes and goes (memory shared with other cores), against a
//                            ref slowed the same way: the least of each over 25 turns
//
// render() returns { secs }, or { length, sr }.
import { checkDeviceNode as check } from '../app/src/engine/node/check.js';
import { renderSong } from '../app/src/engine/node/render.js';
import { createProject } from '../app/src/core/project.js';
import { diStrum, drumPhrase, PHRASE_BPM, phrase } from '../app/src/audio/testsignals.js';
import { costOf, make, CPU_MAX } from './pins.js';

const CHECK_MAX = CPU_MAX * 100,
  TURNS = 5,
  GRAND_PCT = 2.1; // (measured on a quiet machine)
const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
const secsOf = (r) => r.secs ?? r.length / r.sr;
function ms(work) {
  const t = process.threadCpuUsage();
  const r = work();
  const u = process.threadCpuUsage(t);
  return [(u.user + u.system) / 1000, r];
}

const grandSong = {
  ...createProject(),
  tempo: 120,
  tracks: [
    {
      id: 't_grand',
      name: 'GRAND',
      kind: 'instrument',
      instrument: { device: 'core.keys', params: { voice: 1 } },
      inserts: [],
      clips: [{ id: 'c_grand', kind: 'notes', start: 0, length: 8, notes: Array.from({ length: 16 }, (_, k) => ({ id: 'n' + k, p: 36 + 3 * k, v: 0.8, t: 0, d: 8 })) }],
      gain: 0,
      pan: 0,
      mute: false,
      solo: false,
    },
  ],
};
const GRAND_SECS = 4,
  grand = () => renderSong(grandSong, { from: 0, to: 8, tail: 0 });

export function times(work, ref) {
  const got = [];
  let [before] = ms(ref);
  for (let k = 0; k < TURNS; k++) {
    const [took] = ms(work),
      [after] = ms(ref);
    got.push((2 * took) / (before + after));
    before = after;
  }
  return median(got);
}

export function songCost(render) {
  let secs = 0;
  const n = times(() => (secs = secsOf(render())), grand);
  return (n * GRAND_PCT * GRAND_SECS) / secs;
}

export const cost = (render) =>
  median(Array.from({ length: TURNS }, () => costOf(() => ({ secs: secsOf(render()) })).cpu * 100));

export const msOf = (work) => cost(() => (work(), { secs: 1 })) * 10;

const BEAT = 60 / PHRASE_BPM,
  SR = 48000,
  Q = 128,
  SECS = 4;
export function checkCost(def) {
  const inst = def.kind === 'instrument';
  const notes = inst ? (def.cat === 'drums' ? drumPhrase() : phrase()).filter((n) => n.t < 8) : [];
  const strum = inst ? null : diStrum(SECS, SR);
  return cost(() => {
    const { core } = make(def, {});
    for (const n of notes) {
      core.msg({ type: 'on', p: n.p, v: n.v, time: 0.05 + n.t * BEAT });
      core.msg({ type: 'off', p: n.p, time: 0.05 + n.t * BEAT + Math.max(0.02, Math.min(n.d, 8 - n.t) * BEAT) });
    }
    const L = new Float32Array(Q),
      R = new Float32Array(Q),
      x = new Float32Array(Q);
    for (let f = 0; f < SECS * SR; f += Q) {
      if (!inst) for (let i = 0; i < Q; i++) x[i] = strum[f + i];
      core.block(inst ? null : x, inst ? null : x, L, R, f);
    }
    return { secs: SECS };
  });
}

export async function checkDeviceNode(def, opts) {
  const report = await check(def, opts);
  if (!(report.cpu?.pct > CHECK_MAX)) return report;
  const read = checkCost(def),
    pct = Math.round(read * 10) / 10;
  const warnings = report.warnings.filter((w) => !/^cpu: /.test(w));
  if (read > CHECK_MAX) warnings.push(`cpu: 4 s take ${pct}% of real time on a quiet machine (the check read ${report.cpu.pct}%)`);
  return { ...report, warnings, cpu: { ...report.cpu, pct, ms: Math.round(pct * 40) } };
}

export function beside(work, ref) {
  let a = Infinity,
    b = Infinity;
  for (let k = 0; k < 25; k++) {
    a = Math.min(a, ms(work)[0]);
    b = Math.min(b, ms(ref)[0]);
  }
  return a / b;
}
