// @ts-check
// The audio watch: when the studio's sound stops for good, start it again without a reload (docs/ARCHITECTURE.md,
// "When the audio stops"). Two things freeze a context that still says 'running':
//   - a device whose code never returns holds the audio thread. Nothing can interrupt it, and closing or suspending
//     that context would wait for the thread and freeze the page, so the engine starts on a new one (engine.restart)
//     with the song's own devices held (app.trust.hold): the studio's own kernels are checked before they ship, so the
//     ones that came with the song are the ones to suspect. Their Play it lets them run again;
//   - the output it plays through stopped answering (an interface unplugged). When a new context would run, the engine
//     moves to one; until then there is nothing to start, and it's said.
// Telling them apart: a node in the worklet (kernel/processor.js 'overdub-ping') answers from the audio thread, unless
// that thread is stuck. Either way a probe, a context of its own, must run before anything is torn down.
//
//   clockWatch() -> { push(now ms, currentTime | null) -> stuck }   pure: the clock stood still over STUCK_MS of steady
//                                                                   looking (a gap, the page asleep, starts over)
//   watchLine({ hung, held, ok }) -> string                         what's said, alone (pure)
//   createAudioWatch(app) -> { check(), stop(), last }

export const EVERY = 500, STUCK_MS = 1500, GAP_MS = 2500;
const PING_MS = 1000, PROBE_MS = 1500, AGAIN_MS = 5000, MAX = 3, WINDOW_MS = 120000;

export function clockWatch() {
  let at = 0, ct = -1, since = 0, looks = 0;
  return {
    push(/** @type {number} */ now, /** @type {number | null} */ t) {
      const dw = now - at, moved = t == null || ct < 0 || t < ct || t - ct > (dw / 1000) * 0.05;
      if (moved || dw > GAP_MS) { since = now; looks = 0; } else looks++;
      at = now; ct = t == null ? -1 : t;
      return looks >= 3 && now - since >= STUCK_MS;
    },
  };
}

/** @param {{ hung?: boolean, held?: string[], ok?: boolean }} o */
export function watchLine({ hung = false, held = [], ok = true } = {}) {
  if (!ok) return hung ? 'A device stopped the audio and it won’t start again here. Reload the page; the song is saved.' : 'The browser’s audio has stopped: the output it plays through isn’t answering. Check your sound output; the studio starts again when it’s back.';
  if (!hung) return 'The audio had stopped, so it was started again. Press play to carry on.';
  if (!held.length) return 'The audio got stuck, so it was started again. Press play to carry on, and reload when you can: the stuck part is still using the processor.';
  const one = held.length === 1, names = one ? held[0] : `${held.slice(0, -1).join(', ')} and ${held[held.length - 1]}`;
  return one ? `${names} stopped the audio, so it’s kept off and the rest is back. Reload when you can: its code is still using the processor.`
    : `One of ${names} stopped the audio, so they’re kept off and the rest is back. Reload when you can: that code is still using the processor.`;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** @param {any} app { engine, trust, ui } @param {{ load?: (c: any) => Promise<any> }} [o] load: the worklet module that has 'overdub-ping' */
export function createAudioWatch(app, { load } = {}) {
  const engine = app.engine;
  let clock = clockWatch(), busy = false, said = '', next = 0;
  /** @type {{ c: any, node: any, pongs: number } | null} */
  let ping = null;
  /** @type {number[]} */
  let restarts = [];
  /** @type {any} */
  let last = null;
  const say = (/** @type {any} */ o) => { const line = watchLine(o); if (line === said) return; said = line; app.ui?.toast?.(line, { kind: o.ok ? 'info' : 'bad', ms: 12000 }); };

  // the node on the engine's context, made as soon as there is one (it can't be once the thread is stuck)
  async function wire(/** @type {any} */ c) {
    if (ping && ping.c === c) return;
    const p = (ping = { c, node: null, pongs: 0 });
    try {
      await load?.(c);
      if (ping !== p) return;
      p.node = new AudioWorkletNode(c, 'overdub-ping', { numberOfInputs: 0, numberOfOutputs: 1 });
      p.node.port.onmessage = () => { p.pongs++; };
    } catch { /* no worklet: no kernel can hang it either */ }
  }
  // is the audio thread stuck? (unknown, with no node to ask: not said to be)
  async function threadStuck() {
    const p = ping;
    if (!p || !p.node) return false;
    const n = p.pongs;
    p.node.port.postMessage(0);
    for (const t0 = performance.now(); performance.now() - t0 < PING_MS;) { await sleep(50); if (p.pongs > n) return false; }
    return true;
  }
  // would a new context run?
  async function probe() {
    let c = null;
    try {
      c = new AudioContext();
      c.resume().catch(() => {});
      const t0 = performance.now();
      while (performance.now() - t0 < PROBE_MS) { await sleep(100); if (c.currentTime > 0.05) return true; }
      return false;
    } catch { return false; } finally { try { c?.close().catch(() => {}); } catch { /* never opened */ } }
  }
  async function recover() {
    const c = engine.ctx, t = c.currentTime;
    const hung = await threadStuck();
    const runs = await probe();
    if (engine.ctx !== c || c.state !== 'running' || c.currentTime - t > 0.1) return;   // (it came back by itself)
    const now = performance.now();
    restarts = restarts.filter((x) => now - x < WINDOW_MS);
    if (!runs || restarts.length >= MAX) { last = { ok: false, hung, held: [] }; say(last); return; }
    restarts.push(now);
    /** @type {string[]} */
    let held = [];
    await engine.restart({ before: () => { if (hung) held = app.trust?.hold?.() || []; } });
    last = { ok: true, hung, held };
    said = '';
    say(last);
  }
  async function check() {
    const c = engine.ctx, now = performance.now();
    if (busy || !engine.restart) return;
    if (c && c.state === 'running') wire(c);
    const stuck = clock.push(now, c && c.state === 'running' ? c.currentTime : null);
    if (!stuck) return;
    if (now < next) return;
    busy = true;
    try { await recover(); } catch (e) { console.error('overdub: the audio watch', e); } finally { busy = false; next = performance.now() + AGAIN_MS; clock = clockWatch(); }
  }
  const iv = setInterval(check, EVERY);
  return { check, stop() { clearInterval(iv); }, get last() { return last; } };
}
