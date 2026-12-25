// The ears at work, off the page's thread: blocks come straight from the audio thread (ears-worklet.js), core/liveband/
// ears.js reads them, and what it heard goes to the page as events stamped in the audio clock's seconds. It also keeps
// the take: the raw blocks from the moment the band starts, handed over whole when the jam stops, and written to the
// band's shelf (shelf.js) every second or so as they come, so a page that goes away doesn't take them with it.
import { done } from '../liveroom/idb.js';
import { openShelf } from './shelf.js';

let ears = null, sr = 48000, take = null, cost = 0, blocks = 0, level = 0;
const whole = (bs) => { const f = bs[0].f, last = bs[bs.length - 1], x = new Float32Array(last.f + last.d.length - f); for (const b of bs) x.set(b.d, b.f - f); return { f, x }; };
async function shelve(t) {
  const bs = t.b.slice(t.saved);
  if (!bs.length || t.full) return;
  t.saved = t.b.length;
  try {
    const db = await openShelf();
    if (!db) { t.full = true; return; }
    const { f, x } = whole(bs), tx = db.transaction('blocks', 'readwrite');
    tx.objectStore('blocks').add({ jam: t.jam, seg: t.seg, f, sr, x });
    await done(tx);
  } catch (e) { t.full = true; console.warn('band: the take isn’t on the shelf', e); }     // (it is still here, whole)
}
const flush = async (id) => {
  const t = take; take = null;
  // (the end of it goes on the shelf too, then nothing more: once the take is handed over the page may clear its blocks)
  if (t) { await t.writing; if (t.jam) await shelve(t); t.full = true; }
  if (!t || !t.b.length) { postMessage({ type: 'take', id, x: null }); return; }
  const { f: f0, x } = whole(t.b);      // (placed by frame: a gap in the capture is a gap in the take)
  postMessage({ type: 'take', id, x, f0, sr }, [x.buffer]);
};
function block({ f, d, ref }) {
  const a = performance.now();
  let pk = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; }
  level = Math.max(pk, level * 0.85);
  if (take) { take.b.push({ f, d }); if (take.jam && take.b.length - take.saved >= 94) take.writing = Promise.all([take.writing, shelve(take)]); }
  if (ears) {
    try {
      ears.push(d, f / sr, ref || undefined);
      const evs = ears.take();
      if (evs && evs.length) postMessage({ type: 'heard', evs });
    } catch (e) { ears = null; postMessage({ type: 'error', message: String(e && e.message || e) }); }
  }
  cost += performance.now() - a;
  if (++blocks % 8 === 0) postMessage({ type: 'level', level, ms: cost / blocks });
}
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'open') {
    sr = m.sr;
    e.ports[0].onmessage = (x) => block(x.data);
    try { ears = (await import('../../core/liveband/ears.js')).createEars({ sr }); postMessage({ type: 'open', ears: true }); } catch (err) { postMessage({ type: 'open', ears: false, message: String(err && err.message || err) }); }
  }
  if (m.type === 'record') take = { b: [], saved: 0, jam: m.jam, seg: m.seg };
  if (m.type === 'stop') flush(m.id);
};
