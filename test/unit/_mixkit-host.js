// Plays notes into a kernel instrument through the KernelCore the AudioWorklet runs, for test/unit/mixkit.test.js.
// Not a test file.
import { kernelCore, kernelCompiler } from '../../app/src/kernel/worklet.js';
import { makeDsp } from '../../app/src/kernel/dsp.js';

// createCompiler(source, sr, params) -> render({ notes: [{ at (frame), p, v, x?: { mod } }], params, secs, data, seed, block }) -> { L, R, latency }
export function createCompiler(source, sr, specs) {
  const Core = kernelCore(sr, makeDsp(sr), kernelCompiler);
  return ({ notes, params, secs, data, seed = 1, block = 128 }) => {
    const errs = [];
    const c = new Core({ source, kind: 'instrument', params: specs, values: params, seed, data }, (m) => {
      if (m.type === 'error') errs.push(m.message);
    });
    for (const { at, p, v, x } of notes) c.msg({ type: 'on', p, v, time: at / sr, ...(x && { x }) });
    const n = Math.ceil((secs * sr) / block) * block,
      L = new Float32Array(n),
      R = new Float32Array(n);
    for (let f = 0; f < n; f += block) c.block(null, null, L.subarray(f, f + block), R.subarray(f, f + block), f);
    if (errs.length) throw new Error(errs.join('; '));
    return { L, R, latency: c.cur.latency };
  };
}
