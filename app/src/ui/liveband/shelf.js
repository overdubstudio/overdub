// The last jams, kept until there are newer ones [ui/liveband]: a jam is on this shelf from its first bars, so starting
// another, a reload or a crash never takes it away. Its own IndexedDB ('overdub-band'), never the song's:
//   jams     one record a jam { id, at, live, cut, used, kept, zero, lags, session }, rewritten every few seconds as it goes
//   blocks   its guitar as it comes in { jam, seg, f, sr, x }, written by the ears' Worker (ears-worker.js) and dropped
//            once the take is whole in engine.assets
// Where the browser refuses IndexedDB the shelf is the page's memory, and says so (persistent()).
//
//   const shelf = createShelf({ assets, keep })
//   shelf.save(rec), shelf.get(id), shelf.list() (newest first, live ones left out), shelf.drop(id), shelf.tidy(but)
//   shelf.hold(id) -> let go()   this tab is playing it: no other tab takes it for a crash
//   shelf.lost() -> [records a reload or a crash cut off], shelf.blocks(id) -> [{ seg, f0, sr, x }], shelf.wipe(id), shelf.sweep()
//   joinTake({ segs, zero, seconds, lags }) -> { x, sr } | null     the pieces of a take on the band's grid, 1st sample = beat 0
import { opener, done, req } from '../liveroom/idb.js';

export const openShelf = opener('overdub-band', 1, (db) => {
  db.createObjectStore('jams', { keyPath: 'id' });
  db.createObjectStore('blocks', { autoIncrement: true }).createIndex('jam', 'jam');
});
export const KEEP = 5;
const lockName = (id) => `overdub:band:${id}`;

// Which jams go when there are more than `keep`: the ones already opened as songs, then the ones under four bars, then
// the oldest
export function surplus(list, keep = KEEP, but = null) {
  const cost = (j) => (j.kept ? 0 : (j.session?.length || 0) < 16 ? 1 : 2);
  const go = [...list].filter((j) => j.id !== but && !j.live).sort((a, b) => cost(a) - cost(b) || a.at - b.at);
  return go.slice(0, Math.max(0, list.length - keep));
}

export function joinTake({ segs, zero, seconds, lags = {} }) {
  const good = (segs || []).filter((s) => s?.x?.length);
  if (!good.length || !(seconds > 0)) return null;
  const sr = good[0].sr, n = Math.max(1, Math.round(seconds * sr)), x = new Float32Array(n);
  let any = false;
  for (const s of good) {
    const from = Math.round((zero + (lags[s.seg] || 0)) * sr) - s.f0;    // the sample of this piece that is beat 0
    const a = Math.max(0, from), z = Math.min(s.x.length, from + n);
    if (z > a) { x.set(s.x.subarray(a, z), a - from); any = true; }
  }
  return any ? { x, sr } : null;
}

export function createShelf({ assets, keep = KEEP }) {
  const mem = new Map();
  const all = async () => {
    const db = await openShelf();
    if (!db) return [...mem.values()];
    const got = await req(db.transaction('jams').objectStore('jams').getAll());
    return [...got, ...[...mem.values()].filter((m) => !got.some((g) => g.id === m.id))];
  };
  const held = async () => { try { return new Set(((await navigator.locks.query()).held || []).map((l) => l.name)); } catch { return null; } };
  const wipe = async (id) => {
    const db = await openShelf();
    if (!db) return;
    const tx = db.transaction('blocks', 'readwrite'), s = tx.objectStore('blocks');
    for (const k of await req(s.index('jam').getAllKeys(id))) s.delete(k);
    await done(tx);
  };
  const api = {
    persistent: async () => !!(await openShelf()),
    // (a full disk: the page still has it, and the caller is told)
    async save(rec) {
      const db = await openShelf();
      if (!db) { mem.set(rec.id, rec); return false; }
      try { const tx = db.transaction('jams', 'readwrite'); tx.objectStore('jams').put(rec); await done(tx); mem.delete(rec.id); return true; } catch (e) { console.warn('band: the shelf', e); mem.set(rec.id, rec); return false; }
    },
    get: async (id) => (await all()).find((j) => j.id === id) || null,
    list: async () => (await all()).filter((j) => !j.live && j.session).sort((a, b) => b.at - a.at),
    async lost() {
      const live = (await all()).filter((j) => j.live);
      if (!live.length) return [];
      const h = await held();
      // (no Locks here: one that hasn't been written for 20 s isn't being played)
      return live.filter((j) => (h ? !h.has(lockName(j.id)) : Date.now() - (j.wrote || 0) > 20000));
    },
    hold(id) {
      let off = () => {};
      try { navigator.locks.request(lockName(id), () => new Promise((r) => { off = r; })).catch(() => {}); } catch { /* no Locks */ }
      return () => off();
    },
    async blocks(id) {
      const db = await openShelf();
      if (!db) return [];
      const rows = await req(db.transaction('blocks').objectStore('blocks').index('jam').getAll(id)), segs = new Map();
      for (const r of rows) { if (!segs.has(r.seg)) segs.set(r.seg, []); segs.get(r.seg).push(r); }
      return [...segs].map(([seg, bs]) => {
        bs.sort((a, b) => a.f - b.f);
        const f0 = bs[0].f, last = bs[bs.length - 1], x = new Float32Array(last.f + last.x.length - f0);
        for (const b of bs) x.set(b.x, b.f - f0);
        return { seg, f0, sr: bs[0].sr, x };
      });
    },
    wipe,
    // blocks of a jam that was cut off before anything else of it was written down
    async sweep() {
      const db = await openShelf(), h = db && (await held());
      if (!db || !h) return;
      const ids = new Set(), known = new Set((await all()).map((j) => j.id)), cur = db.transaction('blocks').objectStore('blocks').index('jam').openKeyCursor(null, 'nextunique');
      await new Promise((r, no) => { cur.onsuccess = () => { const c = cur.result; if (!c) return r(); ids.add(c.key); c.continue(); }; cur.onerror = () => no(cur.error); });
      for (const id of ids) if (!known.has(id) && !h.has(lockName(id))) await wipe(id);
    },
    async drop(id) {
      const j = await api.get(id);
      mem.delete(id);
      const db = await openShelf();
      if (db) { const tx = db.transaction('jams', 'readwrite'); tx.objectStore('jams').delete(id); await done(tx); }
      await wipe(id);
      // (a recording a song was made with is the song's too)
      const a = j?.session?.player?.asset;
      if (a && !j.used) await assets.remove(a);
    },
    async tidy(but = null) { for (const j of surplus((await all()).filter((x) => !x.live), keep, but)) await api.drop(j.id); },
  };
  return api;
}
