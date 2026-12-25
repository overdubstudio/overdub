// A worker for tools/golden-test.js. Renders are independent, so the test fans them out over a few cores; a worker is
// one V8 isolate in the same Node, so its renders are the main thread's, bit for bit. Jobs, by kind:
//   scene  { name, opts?, keep }   a golden scene, whole or with other opts; keep: send the samples back
//          -> { sha256, sha, rms, peak, length, sr, ms, warnings, skipped, lufs?, truePeak?, channels? }  (measured when whole)
//   pins   { id, labels? }         a device's cases (tools/pins.js), all or just those named -> { cases: [[label, result]], names; with first: cpu, latency, rings }
import { parentPort } from 'node:worker_threads';
import { renderSong } from '../app/src/engine/node/render.js';
import { sha256 } from '../app/src/engine/node/io.js';
import { measure } from '../app/src/audio/measure.js';
import { PINNED, CPU_MAX, cases, renderCase, latencyOf, rings, sum } from './pins.js';
import { scenes } from './golden-scenes.js';

let all = null;
const kinds = {
  scene({ name, opts, keep }) {
    all ||= scenes();
    const s = all.find((x) => x.name === name);
    const a = Date.now();
    const r = renderSong(s.project, { ...(opts || s.opts), assets: s.assets });
    const out = { ...sum(r.channels), sha256: sha256(r), length: r.length, sr: r.sr, ms: Date.now() - a, warnings: r.warnings, skipped: r.skipped };
    if (!opts || /^demo/.test(name)) {
      const m = measure({ sr: r.sr, channels: r.channels });
      Object.assign(out, { lufs: m.lufs, truePeak: m.truePeak, peakDb: m.peak });
    }
    if (keep) out.channels = r.channels;
    return out;
  },
  pins({ id, labels, first }) {
    const def = PINNED().find((d) => d.id === id);
    const list = cases(def);
    const want = labels ? new Set(labels) : null;
    // what the default costs, and every voice at once: a share of real time (this thread's CPU: the best of up to five,
    // so a busy machine's slow stretch isn't the device's)
    const dear = { cpu: 0, at: '' };
    for (const c of first ? list.filter((x) => x.label === 'default' || x.how?.held) : []) {
      let cpu = Infinity;
      for (let k = 0; k < 5 && cpu > CPU_MAX; k++) {
        const a = process.threadCpuUsage();
        const { secs } = renderCase(def, c.params, c.how || { long: true });
        const u = process.threadCpuUsage(a);
        cpu = Math.min(cpu, (u.user + u.system) / 1e6 / secs);
      }
      if (cpu > dear.cpu) Object.assign(dear, { cpu, at: c.label });
    }
    return {
      cpu: dear,
      latency: first && def.kind === 'effect' ? latencyOf(def) : null,
      names: list.map((c) => c.label),
      cases: list.filter((c) => !want || want.has(c.label)).map((c) => [c.label, renderCase(def, c.params, c.how || { long: c.label === 'default' })]),
      rings: first && def.kind === 'instrument' ? rings(def) : 0,
    };
  },
};
parentPort.on('message', ({ n, kind, ...job }) => {
  try {
    const ok = kinds[kind](job);
    parentPort.postMessage({ n, ok }, ok.channels ? ok.channels.map((c) => c.buffer) : []);
  } catch (e) {
    parentPort.postMessage({ n, error: String((e && e.stack) || e) });
  }
});
