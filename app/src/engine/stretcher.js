// @ts-check
// The stretched copies of audio clips that follow the song's tempo (clip.warp; core/music.js warpPlan says how each is
// stretched, audio/stretch.js does it), for the live engine and the browser's renders. Made in a Worker, one at a time,
// so the studio stays free; kept in memory by plan (the same loop repeated is stretched once), never in the song.
//
//   const s = stretcherOf(assets)  the one for this asset store (the engine and every render share it)
//   s.want(project)               the plans the song has now are made ahead; ones it no longer has leave the queue. One
//                                 whose recording isn't here yet is made when it comes (assets.came)
//   s.peek(clip, plan)            { buffer, at } if it is ready (it starts `at` seconds in), else null (synchronous: the
//                                 scheduler's). A longer copy that holds this one serves too, so a trim plays on
//   s.ensure(clip, plan)          a clip is waiting for it: made unless it is on its way, or has failed three times
//   s.get(clip, plan) -> Promise<AudioBuffer | null>    made now, ahead of the queue (null: no such asset)
//   s.report = fn({ kind, asset, message })
import { warpPlan } from '../core/music.js';

const KEEP = 48e6;   // samples kept past what the song wants (about 190 MB)

const made = new WeakMap();
export function stretcherOf(assets) {
  let s = made.get(assets);
  if (!s) { s = createStretcher(assets); made.set(assets, s); }
  return s;
}

/** @param {any} assets */
function createStretcher(assets) {
  const ready = new Map();     // plan key -> AudioBuffer (oldest first)
  const plans = new Map();     // plan key -> { asset, points } of what is ready
  const failed = new Map();    // plan key -> how many times it failed
  const missing = new Map();   // plan key -> its job: the recording isn't here (it may be on its way)
  const jobs = new Map();      // plan key -> { asset, plan, promise, resolve, asked }
  /** @type {Set<string>} */
  let wanted = new Set();
  /** @type {any} */
  let worker = null, busy = null, seq = 0;

  const sizeOf = (b) => b.length * b.numberOfChannels;
  function trim() {
    let n = 0;
    for (const b of ready.values()) n += sizeOf(b);
    for (const [k, b] of ready) { if (n <= KEEP) break; if (wanted.has(k)) continue; ready.delete(k); plans.delete(k); n -= sizeOf(b); }
  }
  // where in a ready copy of the same recording this plan's sound is (the same stretch, with more round it), or null
  function within(asset, points) {
    for (const [k, q] of plans) {
      const Q = q.points, end = Q.length - 1;
      if (q.asset !== asset || points[0][1] < Q[0][1] - 1e-4 || points[points.length - 1][1] > Q[end][1] + 1e-4) continue;
      const out = (P, s) => { let i = 1; while (i < P.length - 1 && P[i][1] < s) i++; const [t0, s0] = P[i - 1], [t1, s1] = P[i]; return t0 + ((s - s0) * (t1 - t0)) / (s1 - s0); };
      const at = out(Q, points[0][1]) - points[0][0], lo = points[0][1], hi = points[points.length - 1][1];
      const same = points.every((x) => Math.abs(out(Q, x[1]) - x[0] - at) < 1e-3) && Q.every((x) => x[1] <= lo || x[1] >= hi || Math.abs(x[0] - out(points, x[1]) - at) < 1e-3);
      if (same) return { buffer: ready.get(k), at: Math.max(0, at) };
    }
    return null;
  }
  async function make(plan, buf) {
    const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)), sr = buf.sampleRate;
    let out;
    if (typeof Worker === 'undefined') out = (await import('../audio/stretch.js')).stretch({ sr, channels }, plan.points);
    else {
      worker = worker || new Worker(new URL('../audio/stretch-worker.js', import.meta.url), { type: 'module' });
      const w = worker, id = ++seq;
      out = await new Promise((resolve, reject) => {
        w.onmessage = (e) => { if (e.data?.id !== id) return; if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data.channels); };
        w.onerror = (e) => { worker = null; reject(new Error(e.message || 'the stretch worker failed')); };
        w.postMessage({ id, sr, channels, points: plan.points });
      });
    }
    const b = new AudioBuffer({ length: out[0].length, numberOfChannels: out.length, sampleRate: sr });
    out.forEach((x, i) => b.copyToChannel(x, i));
    return b;
  }
  async function pump() {
    if (busy) return;
    const next = [...jobs.entries()].sort((a, b) => Number(b[1].asked) - Number(a[1].asked))[0];
    if (!next) return;
    const [key, job] = next;
    busy = key;
    let b = null;
    try {
      const buf = (await assets.get(job.asset)) || assets.peek?.(job.asset);
      if (buf) b = await make(job.plan, buf); else missing.set(key, job);
    } catch (e) { failed.set(key, (failed.get(key) || 0) + 1); api.report?.({ kind: 'stretch', asset: job.asset, message: `a clip couldn't be stretched to the tempo: ${e instanceof Error ? e.message : e}` }); }
    jobs.delete(key);
    if (b) { ready.set(key, b); plans.set(key, { asset: job.asset, points: job.plan.points }); failed.delete(key); trim(); }
    job.resolve(b);
    busy = null;
    pump();
  }
  function add(clip, plan, asked) {
    let j = jobs.get(plan.key);
    if (!j) {
      /** @type {any} */
      let resolve = null;
      const promise = new Promise((r) => { resolve = r; });
      j = { asset: clip.asset, plan, promise, resolve, asked };
      jobs.set(plan.key, j);
    }
    if (asked) j.asked = true;
    return j;
  }

  // a recording that comes in after its clip did (a guest's take in a live session) is stretched then, not at first Play
  assets.came?.add((id) => {
    for (const [key, job] of missing) {
      if (job.asset !== id) continue;
      missing.delete(key);
      if (wanted.has(key)) add(job, job.plan, false);
    }
    pump();
  });

  const api = {
    /** @type {((e: any) => void) | null} */
    report: null,
    want(p) {
      wanted = new Set();
      missing.clear();
      for (const t of p.tracks || []) for (const c of t.clips || []) {
        const plan = c.asset ? warpPlan(p, c) : null;
        if (!plan) continue;
        wanted.add(plan.key);
        if (!ready.has(plan.key)) add(c, plan, false);
      }
      for (const [k, j] of jobs) if (!j.asked && !wanted.has(k) && k !== busy) { jobs.delete(k); j.resolve(null); }
      trim();
      pump();
    },
    peek(clip, plan) {
      const b = ready.get(plan.key);
      return b ? { buffer: b, at: 0 } : within(clip.asset, plan.points);
    },
    ensure(clip, plan) { if (!ready.has(plan.key) && !jobs.has(plan.key) && (failed.get(plan.key) || 0) < 3) { add(clip, plan, true); pump(); } },
    get(clip, plan) {
      const b = ready.get(plan.key);
      if (b) return Promise.resolve(b);
      const j = add(clip, plan, true);
      pump();
      return j.promise;
    },
  };
  return api;
}
