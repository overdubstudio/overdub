// A big kit is moved to whoever plays it, never copied (kernel/data.js, kernel/host.js). When an export and the live
// studio wait on the same download, the first to wake takes the bytes: the other must read them again and still get a
// whole kit, whichever way round they asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// a file over the size that is moved, named by its own hash, served a moment after it is asked for
const BYTES = new Uint8Array(65e6);
BYTES[0] = 7;
const HEX = crypto.createHash('sha256').update(BYTES).digest('hex');
globalThis.fetch = async (url) => {
  await new Promise((r) => setTimeout(r, 5));
  return String(url).endsWith(`${HEX}.odk`) ? new Response(BYTES.slice()) : new Response('', { status: 404 });
};
globalThis.document ??= { hidden: false, addEventListener() {} };

// what each context's worklet was handed: the length its bytes had when they landed
const got = new Map();
const sink = () => ({
  connect() {},
  disconnect() {},
  gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} },
  delayTime: { value: 0, setValueAtTime() {} },
});
globalThis.AudioWorkletNode = class {
  constructor(c, name, options) {
    Object.assign(this, sink());
    const land = (data) => {
      for (const f of Object.values(data || {})) {
        if (!f?.bytes) continue;
        got.get(c).push(f.bytes.byteLength);
        // (a render gives it back when it ends)
        if (f.back) {
          const { back, bytes } = f;
          setTimeout(() => {
            back.postMessage(bytes.buffer, [bytes.buffer]);
            back.close();
          }, 50);
        }
      }
    };
    land(options.processorOptions.data);
    this.port = {
      onmessage: null,
      close() {},
      postMessage: (m, move = []) => {
        const { data } = structuredClone({ data: m.type === 'data' ? m.data : null }, { transfer: move });
        land(data);
      },
    };
  }
};
function context(offline) {
  const c = {
    sampleRate: 48000,
    currentTime: 0,
    length: 4800,
    audioWorklet: { addModule: async () => {} },
    createGain: sink,
    createDelay: sink,
    suspend: () => new Promise(() => {}),
    resume: async () => {},
    ...(offline ? { startRendering() {} } : {}),
  };
  got.set(c, []);
  return c;
}

for (const first of ['the export', 'the live studio'])
  test(`${first} asks first: both get the whole kit`, async () => {
    const { kernelInstance } = await import(`../../app/src/kernel/host.js?${first.length}`);
    const { giveData } = await import('../../app/src/kernel/data.js');
    giveData(`sha256-${HEX}`);
    const def = { id: 't.kit', kind: 'instrument', kernel: 'return {}', params: [], data: { kit: `sha256-${HEX}` } };
    const live = context(false),
      render = context(true);
    const order = first === 'the export' ? [render, live] : [live, render];
    const insts = await Promise.all(order.map((c) => kernelInstance(c, def, {})));
    for (let i = 0; i < 200 && !(got.get(live).length && got.get(render).length); i++)
      await new Promise((r) => setTimeout(r, 20));
    for (const inst of insts) inst.dispose();
    await new Promise((r) => setTimeout(r, 200));
    giveData(`sha256-${HEX}`);
    assert.deepEqual(got.get(live), [BYTES.length], 'the live studio');
    assert.deepEqual(got.get(render), [BYTES.length], 'the export');
  });
