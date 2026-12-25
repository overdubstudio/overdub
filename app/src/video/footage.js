// Footage: what the camera filmed during a take (input/camera.js), kept in this browser beside the recordings. Like the
// samples behind audio clips (engine/assets.js) it never goes in the song: the song names a recording, and the footage
// is found by that recording's id. A share link, a song file and the cloud never carry it; it stays on this computer.
// IndexedDB 'overdub-video' (a storage name, forever); in memory for the session where IndexedDB is refused.
//
//   const footage = createFootage();
//   await footage.put(rec) -> rec          rec = { id (the take's 'tk_…'), assets: [recording ids] (a split take's
//                                          channels share one film), blob, mime, width, height, fps, seconds, at (the
//                                          footage second the recordings' first sample is at), sync ('heard': measured,
//                                          video/align.js; 'clock': the clocks' guess; 'none': it had no sound), score,
//                                          camera (its label), made (ms since 1970), song (the title then) }
//   await footage.get(id) / footage.of(assetId) -> rec | null       (of: the footage a recording was filmed with)
//   footage.peek(assetId) -> rec | null    synchronous, once loaded (list() or of() loads it): the cut reads it
//   footage.held(id) -> rec | null         the same, by the footage's own id
//   await footage.update(id, patch) -> rec | null
//   await footage.list() -> [rec without blob, with bytes]   newest first
//   await footage.remove(id) -> bool       only ever at the person's press (the shelf's films); false: it's still here
//   footage.on('change', fn) -> off

const DB = 'overdub-video', STORE = 'takes', VERSION = 1;

function openDB() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const rq = indexedDB.open(DB, VERSION);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('asset', 'assets', { multiEntry: true });
      };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
      rq.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    try {
      const t = db.transaction(STORE, mode), s = t.objectStore(STORE);
      const rq = fn(s);
      t.oncomplete = () => resolve(rq ? rq.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    } catch (e) { reject(e); }
  });
}

const meta = ({ blob, ...r }) => ({ ...r, bytes: blob ? blob.size : 0 });

export function createFootage() {
  const mem = new Map();      // id -> rec (with its blob), every one read or written this session
  const byAsset = new Map();  // recording id -> footage id
  const fns = new Set();
  let dbp = null;
  const db = () => (dbp || (dbp = openDB()));
  const keep = (r) => { mem.set(r.id, r); for (const a of r.assets || []) byAsset.set(a, r.id); return r; };
  const changed = (d) => { for (const fn of fns) { try { fn(d); } catch (e) { console.error('footage listener', e); } } };

  const api = {
    get persistent() { return db().then((d) => !!d); },
    on(t, fn) { if (t !== 'change') return () => {}; fns.add(fn); return () => fns.delete(fn); },

    async put(rec) {
      if (!rec || typeof rec.id !== 'string' || !rec.blob) throw new Error('footage.put: give { id, blob, assets, ... }');
      const r = keep({ assets: [], made: Date.now(), ...rec });
      const d = await db();
      if (d) { try { await tx(d, 'readwrite', (s) => s.put(r)); } catch (e) { console.warn('overdub footage: could not store', r.id, e && e.message); throw e; } }
      changed({ id: r.id, put: true });
      return r;
    },

    async get(id) {
      if (mem.has(id)) return mem.get(id);
      const d = await db();
      if (!d) return null;
      try { const r = await tx(d, 'readonly', (s) => s.get(id)); return r ? keep(r) : null; } catch { return null; }
    },

    peek(assetId) { const id = byAsset.get(assetId); return (id && mem.get(id)) || null; },
    held(id) { return mem.get(id) || null; },

    async of(assetId) {
      const hit = api.peek(assetId);
      if (hit) return hit;
      const d = await db();
      if (!d) return null;
      try { const r = await tx(d, 'readonly', (s) => s.index('asset').get(assetId)); return r ? keep(r) : null; } catch { return null; }
    },

    async update(id, patch) {
      const r = await api.get(id);
      if (!r) return null;
      Object.assign(r, patch, { id });
      keep(r);
      const d = await db();
      if (d) { try { await tx(d, 'readwrite', (s) => s.put(r)); } catch (e) { console.warn('overdub footage: could not update', id, e && e.message); } }
      changed({ id, update: Object.keys(patch) });
      return r;
    },

    async list() {
      const d = await db();
      if (d) { try { for (const r of (await tx(d, 'readonly', (s) => s.getAll())) || []) if (!mem.has(r.id)) keep(r); } catch { /* memory only */ } }
      return [...mem.values()].map(meta).sort((a, b) => (b.made || 0) - (a.made || 0));
    },

    async remove(id) {
      const r = mem.get(id) || (await api.get(id));
      const d = await db();
      if (d) { try { await tx(d, 'readwrite', (s) => s.delete(id)); } catch (e) { console.warn('overdub footage: could not delete', id, e && e.message); return false; } }
      mem.delete(id);
      for (const a of r?.assets || []) if (byAsset.get(a) === id) byAsset.delete(a);
      changed({ id, removed: true });
      return true;
    },
  };
  return api;
}

// The page's one footage store (app.input.camera.footage)
export const footage = createFootage();
