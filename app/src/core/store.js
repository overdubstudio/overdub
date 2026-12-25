// @ts-check
// The store: the one place a song changes. Every change is a transaction of ops (core/ops.js): atomic, attributed to
// an author (a person or an agent), logged, and undoable. The GUI, the in-app agent and outside agents all come
// through dispatch(), so there is one history and one truth.
//
//   const store = createStore(project, { getDevice });
//   store.dispatch(ops, { by: 'claude', label: 'walking bassline', coalesce?: 'knob:fx_1:drive', kept? })
//     -> { ok: true, txn, created } | { ok: false, error } | { ok: false, held: true, error, hold }
//   store.dispatch(ops, { ..., join: txnId })  the change and that transaction are one undo step, when it is still the
//     newest (nothing done after it, nothing undone) and by the same author: a take onto the track made for it (the
//     track at the count-in, its hits at the stop) undoes in one step. Otherwise it is a transaction of its own.
//   store.guard = (ops, { by, label, reason, as }) -> null | { error, hold }   a hold: the change isn't applied (kept
//     skips it); as: [op], what the ops are as one op (an arrangement move dispatched as its plan), for the guard to read
//     (undo passes over a step someone else in a live session has since changed or built on, and says so: passed, the
//     step, or an error the first time)
//   store.undo({ by?, id?, redo? }) / store.redo() / store.canUndo() / store.canRedo()
//   store.on('change', fn)  fn({ txn, ops, by, kind: 'do' | 'undo' | 'redo' | 'load' | 'preview' | 'remote', again? })
//   store.live              what a live session stands on (core/live.js): hearing each change as exact ops, applying
//     someone else's, putting them under the changes still on their way. A change from someone else is in the history
//     with who: undo() and redo() are about your side's changes and pass over it.
//   store.history           the done transactions, oldest first
//   store.authors / store.author(id) / store.addAuthor(id, { kind, name })

import { applyOp, fieldsOf, putsIn, takesOut, withoutFields } from './ops.js';
import { createProject, cleanProject, idNotes, songSize, sizeError, namedAuthor, looseName, STUDIO_NAMES } from './project.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const COALESCE_MS = 1500;
// One undoable step in the history: the ops as sent, the ops that undo them, who and why.
/**
 * @typedef {{ id: string, at: number, by: string, label: string, ops: object[], inverse: object[], coalesce?: string,
 *   reason?: string, audition?: boolean, who?: string, key?: string }} Txn
 * @typedef {{ ops: object[], inverse: object[], by: string, txn?: string, label?: string }} Change  a change on its way
 */

const HISTORY_MAX = 500;

export function createStore(project, { getDevice = null } = {}) {
  let doc = project ? cleanProject(project) : createProject();
  const listeners = new Map(); // type -> Set
  const done = [];   // transactions that can be undone (oldest first)
  let undone = [];   // transactions that can be redone (most recent last)
  let seq = 0;
  // clip id -> the next note number to hand out (project.js idNotes): ids are never reused while history can name them
  const noteSeq = /** @type {Map<string, number> & { lane?: number[] | null }} */ (new Map());
  const seedNoteIds = (fresh = true) => { if (fresh) noteSeq.clear(); for (const t of doc.tracks) for (const c of t.clips) if (c.kind === 'notes') idNotes(c, noteSeq); };
  seedNoteIds();
  const authors = {
    you: { kind: 'human', name: 'You' },
    claude: { kind: 'agent', name: 'Claude' },
    overdub: { kind: 'house', name: 'Overdub' }, // demo content: neither yours nor an agent's
  };
  const OWN = new Set(Object.keys(authors));
  // Anyone else is named by this session or by the song, and both can be a link's word (ui/share.js teaches the session
  // the song's names), so every answer goes through project.js namedAuthor: the kind is the id's form, and a name is
  // shown only when it is no one else's. Taken: the studio's own and those of the agents that joined this session (only
  // presence.js puts an mcp: id in this table). Answers are kept while what they were made from is unchanged: the piano
  // roll asks for every note it draws.
  const named = new Map();
  let joined = 0;
  function takenBesides(id) {
    const out = new Set(STUDIO_NAMES);
    for (const [k, a] of Object.entries(authors)) if (k !== id && k.startsWith('mcp:') && typeof a?.name === 'string') out.add(looseName(a.name));
    return out;
  }

  function emit(type, detail) {
    for (const fn of listeners.get(type) || []) {
      try { fn(detail); } catch (e) { console.error('store listener', type, e); }
    }
  }

  // Apply ops in order, all or nothing: if one throws, the song goes back exactly as it was and the error is rethrown.
  // The ops already applied are rolled back by their inverses (so the objects the GUI holds stay the same objects);
  // if anything still differs (an op that threw halfway), the song is put back from a snapshot taken before.
  // restore: undo, redo and reverts put back what was there, so they don't re-check devices (a song may hold devices
  // this browser hasn't loaded: they're kept, and deleting one must be undoable).
  // capped: a restore held to the size limits all the same (someone else's change, core/live.js).
  const backTo = (before) => {
    if (JSON.stringify(doc) === before) return;
    for (const k of Object.keys(doc)) delete doc[k];
    Object.assign(doc, JSON.parse(before)); // (the same doc object: store.get() and ctx.doc hand it out)
  };
  function run(ops, by, { restore = false, capped = !restore } = {}) {
    const ctx = { by, refs: {}, getDevice, doc, restore, noteSeq };
    const inverse = [];
    const created = {};
    const applied = [];
    const before = JSON.stringify(doc);
    // (the backstop on growth, core/project.js LIMITS: an op that takes the song past one is refused like any bad op.
    // Undo, redo and reverts put back a song that was already here, so they aren't held to it.)
    const size0 = capped ? songSize(doc) : null;
    try {
      for (const op of ops) {
        const r = applyOp(doc, op, ctx);
        inverse.unshift(...r.inverse); // the inverse of [a, b] is [b⁻¹, a⁻¹]
        if (size0) { const why = sizeError(songSize(doc), size0); if (why) throw new Error(why); }
        applied.push(op);
        if (r.created) for (const [k, v] of Object.entries(r.created)) created[k] = v;
      }
    } catch (e) {
      const rb = { by, refs: {}, getDevice: null, restore: true, noteSeq };
      for (const inv of inverse) { try { applyOp(doc, inv, rb); } catch { /* the snapshot below puts it right */ } }
      backTo(before);
      const i = applied.length;
      const err = /** @type {Error & { index?: number }} */ (new Error(`op ${i + 1} of ${ops.length} (${ops[i]?.type}) failed: ${e.message} — nothing was changed${i ? ` (the ${i} op${i > 1 ? 's' : ''} before it ${i > 1 ? 'were' : 'was'} rolled back)` : ''}`));
      err.index = i;
      throw err;
    }
    return { inverse, created };
  }

  function touch(by) {
    doc.meta.modified = new Date().toISOString();
    if (by && authors[by] && !doc.meta.authors[by]) doc.meta.authors[by] = { ...authors[by] };
  }

  // Live (core/live.js). tap: hears every change made here as ops that make exactly it anywhere, ids and authors included.
  // An op as sent leaves ids to be made as it runs, so two copies of a song would name the same clip differently; the
  // inverse of its inverse names them, so that is what's told: the change is taken out and put back, before anyone is
  // told of it.
  let tap = null;
  const previews = []; // what's being auditioned now (preview), oldest first: { ops, inverse, by }
  // (an inverse's _expect refuses to undo over someone's later work; a change going to another copy, or taken out and
  // put straight back, has nothing to guard)
  const unguarded = (ops) => ops.map((op) => { const { _expect, ...rest } = op; return rest; });
  function tell(change, { made = false } = {}) {
    if (!tap) return;
    let { ops, inverse } = change;
    if (made) {
      try {
        ops = run(inverse, change.by, { restore: true }).inverse;
        inverse = run(ops, change.by, { restore: true }).inverse;
      } catch (e) { console.error('store: a change with no exact form', e); tap(null); return; } // (the session sends the song)
    }
    tap({ ...change, ops: clone(unguarded(ops)), inverse: clone(unguarded(inverse)) });
  }
  // What's being auditioned goes back on top of the song after it changed underneath (a change that no longer fits is
  // let go: its release has nothing to take out)
  function rehear() {
    for (const v of previews) {
      try {
        const back = run(v.ops, v.by, { restore: true }).inverse;
        v.ops = run(back, v.by, { restore: true }).inverse;
        v.inverse = run(v.ops, v.by, { restore: true }).inverse;
      } catch { v.inverse = []; }
    }
  }
  // The changes undo({ by }) and revertAuthor are about: this side's, or everything by one person from the other side
  const theirs = (t, by) => !!t.who && t.who !== by;
  const lastHere = () => { for (let i = done.length - 1; i >= 0; i--) if (!done[i].who) return done[i]; return undefined; };
  const keep = (txn) => { done.push(txn); if (done.length > HISTORY_MAX) done.splice(0, done.length - HISTORY_MAX); };

  // What undoes done[i] now: its inverse, without the fields someone else has set since, and leaving what another person
  // in the session has put something in. Theirs stand; it only takes back what still is this author's.
  function takesBack(i) {
    const txn = done[i], since = new Set();
    for (const t of done.slice(i + 1)) if (t.by !== txn.by || t.who !== txn.who) for (const op of t.inverse) for (const f of fieldsOf(op)) since.add(f);
    const held = new Set(done.slice(i + 1).filter((t) => t.who !== txn.who).flatMap((t) => t.ops.flatMap(putsIn)));
    const left = since.size ? txn.inverse.map((op) => withoutFields(op, since)).filter(Boolean) : txn.inverse;
    return held.size ? left.filter((op) => !held.has(takesOut(op))) : left;
  }
  const stuck = new WeakSet();   // steps someone else's change stands in the way of: said once, then passed over
  const spent = (i) => stuck.has(done[i]) || (done[i].inverse.length > 0 && !takesBack(i).length);   // (nothing of it is this author's any more)

  // A step put back by a redo: the same step, with the inverse that undoes it now. It keeps why it was made (reason) and
  // that it was an audition, so History and the agents read a redone step as they read the step itself.
  function redone(txn, inverse) {
    const back = /** @type {Txn} */ ({ id: txn.id, at: Date.now(), by: txn.by, label: txn.label, ops: txn.ops, inverse });
    if (txn.reason) back.reason = txn.reason;
    if (txn.audition) back.audition = true;
    return back;
  }

  // Redo a revert (revertAuthor's one redo step): its changes go back in, oldest first, each one its own History line
  // again. All or nothing: if one can't go back, the ones before it are taken out again and the song is as it was.
  function redoRevert(entry) {
    const back = [];
    try {
      for (const x of entry.revert) {
        const r = run(x.forward, x.by, { restore: true });
        back.push(redone(x, r.inverse));
      }
    } catch (e) {
      for (const b of back.slice().reverse()) { try { run(b.inverse, b.by, { restore: true }); } catch (e2) { console.error('store: redo of a revert, rolling back', e2); } }
      undone = [];
      return { ok: false, error: 'could not redo: ' + e.message };
    }
    done.push(...back);
    if (done.length > HISTORY_MAX) done.splice(0, done.length - HISTORY_MAX);
    for (const [i, b] of back.entries()) tell({ ops: entry.revert[i].forward, inverse: b.inverse, by: b.by, label: b.label, txn: b.id });
    touch(entry.by);
    const last = back[back.length - 1];
    emit('change', { txn: last, ops: entry.revert.flatMap((x) => x.forward), by: entry.by, kind: 'redo', restored: back });
    return { ok: true, txn: last, restored: back.length };
  }

  const store = {
    get: () => doc,
    get history() { return done; },
    get redoable() { return undone; },
    authors,
    author(id) {
      const key = String(id);
      if (OWN.has(key)) return authors[key];
      // what this session says about them, else what the song does (a guest from a share link, an agent the sender
      // worked with)
      const song = doc.meta?.authors;
      const said = (Object.hasOwn(authors, key) && authors[key]) || (song && Object.hasOwn(song, key) && song[key]) || null;
      const was = named.get(key);
      if (was && was.said === said && was.kind === said?.kind && was.name === said?.name && was.joined === joined) return was.out;
      const out = namedAuthor(key, said, takenBesides(key));
      named.set(key, { said, kind: said?.kind, name: said?.name, joined, out });
      return out;
    },
    addAuthor(id, info) { authors[id] = { kind: info.kind || 'agent', name: info.name || id }; joined++; },
    isAgent(id) { return store.author(id).kind === 'agent'; },

    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },

    // guard: set by the app (agent/keep.js): a change it holds isn't applied, and nothing is emitted; the caller gets
    // { ok: false, held: true, error, hold }. kept: the person said yes to exactly these ops (a card's Keep), so the
    // guard isn't asked. as: the same change as one op (core/arrangement.js plans dispatched as their primitives), which
    // the guard reads for what the change is.
    guard: null,

    dispatch(opOrOps, { by = 'you', label = '', reason = '', coalesce = null, silent = false, audition = false, kept = false, as = null, join = null } = {}) {
      const ops = (Array.isArray(opOrOps) ? opOrOps : [opOrOps]).map(clone);
      if (!ops.length) return { ok: true, txn: null, created: {} };
      if (!kept && typeof store.guard === 'function') {
        let g = null;
        try { g = store.guard(ops, { by, label, reason, as: Array.isArray(as) ? as.map(clone) : null }); } catch (e) { console.error('store guard', e); }
        if (g) return { ok: false, held: true, error: g.error || 'held: this change waits for the person to keep it', hold: g.hold || null };
      }
      let r;
      try { r = run(ops, by); } catch (e) { return { ok: false, error: e.message, index: e.index }; }
      touch(by);
      const last = lastHere();
      let txn;
      if (join && last && last.id === join && last.by === by && !undone.length) {
        last.ops.push(...ops);
        last.inverse = [...r.inverse, ...last.inverse];
        last.at = Date.now();
        if (label) last.label = label;
        if (reason) last.reason = reason;
        txn = last;
      } else if (coalesce && last && last.coalesce === coalesce && last.by === by && Date.now() - last.at < COALESCE_MS && !undone.length) {
        last.ops.push(...ops);
        last.inverse = [...r.inverse, ...last.inverse];
        last.at = Date.now();
        txn = last;
      } else {
        txn = /** @type {Txn} */ ({ id: 'x' + (++seq), at: Date.now(), by, label: label || describe(ops), ops, inverse: r.inverse, coalesce });
        if (reason) txn.reason = reason;
        if (audition) txn.audition = true;
        done.push(txn);
        if (done.length > HISTORY_MAX) done.shift();
      }
      undone = [];
      tell({ ops, inverse: r.inverse, by, label: txn.label, txn: txn.id }, { made: true });
      if (!silent) emit('change', { txn, ops, by, kind: 'do', created: r.created });
      return { ok: true, txn, created: r.created };
    },

    // Hear ops without keeping them (hold-to-audition): applies them silently to the song and returns release(),
    // which takes them back out exactly. Nothing reaches the history. Listeners get kind 'preview' both ways.
    preview(opOrOps, { by = 'you' } = {}) {
      const ops = (Array.isArray(opOrOps) ? opOrOps : [opOrOps]).map(clone);
      let r;
      try { r = run(ops, by); } catch (e) { return { ok: false, error: e.message, release() {} }; }
      const held = { ops, inverse: r.inverse, by };
      previews.push(held);
      emit('change', { txn: null, ops, by, kind: 'preview' });
      let done_ = false;
      // release() -> { ok, skipped }: if a later edit made the exact inverse impossible (the track is gone), each inverse
      // op is put back on its own and the ones that can't apply are skipped, so as little of the preview as possible stays.
      return { ok: true, created: r.created, release() {
        if (done_) return { ok: true, skipped: 0 }; done_ = true;
        const at = previews.indexOf(held);
        if (at >= 0) previews.splice(at, 1);
        const inverse = held.inverse; // (a live session's changes went in under it: live.apply)
        let skipped = 0;
        try { run(inverse, by, { restore: true }); } catch (e) {
          for (const inv of inverse) { try { run([inv], by, { restore: true }); } catch { skipped++; } }
          console.error('preview release failed', e);
        }
        emit('change', { txn: null, ops: inverse, by, kind: 'preview' });
        return { ok: skipped === 0, skipped };
      } };
    },

    canUndo(by) { for (let i = done.length - 1; i >= 0; i--) if ((by ? done[i].by === by && !theirs(done[i], by) : !done[i].who) && !spent(i)) return true; return false; },

    // Revert everything one author did (since a transaction id, if given), newest first, keeping everyone else's
    // edits. Transactions that can't be undone any more (later edits built on them) are skipped and reported.
    // A `since` that isn't in the history (undone, aged out, mistyped) reverts nothing: it never widens to everything.
    // A revert is an undo, so one redo puts the whole of it back (History's Revert all, then ⌘⇧Z).
    revertAuthor(by, { since = null } = {}) {
      const start = since ? done.findIndex((t) => t.id === since) : 0;
      if (start < 0) return { ok: false, reverted: 0, skipped: [], error: `no change ${since} in the history (it was undone, or is older than the last ${HISTORY_MAX} changes); nothing was reverted` };
      const targets = done.slice(start).filter((t) => t.by === by && !theirs(t, by)).reverse();
      const reverted = [], skipped = [], back = [];
      for (const txn of targets) {
        const i = done.indexOf(txn);
        try { const back1 = takesBack(i), r = run(back1, txn.by, { restore: true }); done.splice(i, 1); reverted.push(txn); back.unshift({ ...txn, forward: r.inverse }); tell({ ops: back1, inverse: r.inverse, by: txn.by, label: `undid ${txn.label}`, txn: 'u' + txn.id }); } catch (e) { skipped.push({ txn, error: e.message }); }
      }
      if (reverted.length) {
        undone.push({ id: 'v' + (++seq), at: Date.now(), by, label: back.length === 1 ? back[0].label : `${back.length} changes`, revert: back });
        touch(by);
        emit('change', { txn: null, ops: [], by, kind: 'undo', reverted });
      }
      return { ok: skipped.length === 0, reverted: reverted.length, skipped };
    },
    canRedo: () => undone.length > 0,

    // Undo the latest transaction, or the latest by one author (which may not be the latest overall: if later
    // changes depend on it, this can fail, and nothing changes), or the one with this id. redo: false takes it out
    // without leaving it to redo (a call rolled back to go to the person as one card: agent/tools.js). forward: the
    // ops that put it back exactly, ids and authors included.
    undo({ by = null, id = null, redo = true } = {}) {
      let i = done.length - 1, passed = null;
      if (id) i = done.findIndex((t) => t.id === id);
      else while (i >= 0 && ((by ? done[i].by !== by || theirs(done[i], by) : done[i].who) || spent(i))) { if (done[i].by === (by || 'you') && !done[i].who && !stuck.has(done[i])) { passed = passed || done[i]; stuck.add(done[i]); } i--; }
      if (i < 0) return { ok: false, error: id ? `no change ${id} to undo` : by ? `nothing by ${by} to undo` : 'nothing to undo' };
      const txn = done[i], ops = takesBack(i), others = done.slice(i + 1).some((t) => t.who !== txn.who);
      if (txn.inverse.length && !ops.length) return { ok: false, error: 'someone has changed or built on that since' };
      let r;
      try { r = run(ops, txn.by, { restore: true }); } catch (e) {
        if (!others) return { ok: false, error: 'could not undo: ' + e.message };
        stuck.add(txn);
        return { ok: false, error: `“${txn.label}” stays: someone here has changed it since${id ? '' : '. Undo again for the one before it'}` };
      }
      done.splice(i, 1);
      // redoing re-applies exactly what was undone (with the same ids): the inverse of the inverse. An undo out of order
      // (one author's latest, History's Undo, with later edits kept) redoes too: redo is last in, first out, and any new
      // edit clears it, so each redo meets the song exactly as its undo left it.
      if (redo) undone.push({ ...txn, inverse: txn.inverse, forward: r.inverse });
      tell({ ops, inverse: r.inverse, by: txn.by, label: `undid ${txn.label}`, txn: 'u' + txn.id });
      touch(txn.by);
      emit('change', { txn, ops, by: txn.by, kind: 'undo' });
      return { ok: true, txn, forward: r.inverse, ...(passed ? { passed } : {}) };
    },

    redo() {
      const txn = undone.pop();
      if (!txn) return { ok: false, error: 'nothing to redo' };
      if (txn.revert) return redoRevert(txn);
      let r;
      try { r = run(txn.forward, txn.by, { restore: true }); } catch (e) { undone = []; return { ok: false, error: 'could not redo: ' + e.message }; }
      const back = redone(txn, r.inverse);
      done.push(back);
      tell({ ops: txn.forward, inverse: r.inverse, by: txn.by, label: txn.label, txn: txn.id });
      touch(txn.by);
      emit('change', { txn: back, ops: txn.forward, by: txn.by, kind: 'redo' });
      return { ok: true, txn: back };
    },

    load(project, { by = 'you', keepHistory = false } = {}) {
      doc = cleanProject(project);
      if (!keepHistory) { done.length = 0; undone = []; }
      previews.length = 0;
      seedNoteIds(!keepHistory); // (history kept: so are the counters it may name)
      emit('change', { txn: null, ops: [], by, kind: 'load' });
      return doc;
    },

    // What a live session needs of the store (core/live.js drives it; nothing else calls these).
    live: {
      // tap(fn | null, lane): fn hears each change made here, as Change; lane [n, of]: the note ids this copy hands out
      // (n mod of), so two people adding notes to one clip at once never give two notes one id
      tap(fn, lane = null) { tap = fn; noteSeq.lane = lane; },
      // the song without what's being auditioned here (previews are never told to anyone)
      settled() {
        const copy = clone(doc);
        for (const v of previews.slice().reverse()) for (const op of v.inverse) { try { applyOp(copy, clone(op), { by: 'you', refs: {}, getDevice: null, restore: true, noteSeq: new Map() }); } catch { /* its place is gone */ } }
        return copy;
      },
      // Someone else's change, under this copy's own changes that are still on their way (pending, oldest first): those
      // come out, theirs goes in, those go back on top. check(doc) -> why the song can't take it, or null. One of
      // the pending that no longer fits is lost, and leaves the history. change null: only drop pending[0].
      // -> { ok: true, lost } | { ok: false, error, broken? }   (broken: this copy needs the whole song again)
      apply(change, { pending = [], check = null, drop = false } = {}) {
        // (what's being auditioned is on top of everything: it comes out first and goes back last)
        for (const v of previews.slice().reverse()) { try { v.ops = run(v.inverse, v.by, { restore: true }).inverse; } catch { for (const op of v.inverse) { try { run([op], v.by, { restore: true }); } catch { /* its place is gone */ } } } }
        try { for (const p of pending.slice().reverse()) run(p.inverse, p.by, { restore: true }); } catch (e) { rehear(); return { ok: false, broken: true, error: e.message, lost: [] }; }
        const lost = [], before = change ? JSON.stringify(doc) : '';
        let error = null, txn = null;
        const ops = change ? clone(change.ops) : [];
        if (change) {
          try {
            const r = run(ops, change.by, { restore: true, capped: true });
            error = check ? check(doc) : null;
            if (error) backTo(before);
            else {
              const last = done[done.length - 1];
              if (change.key && last && last.key === change.key) { last.ops.push(...ops); last.inverse = [...r.inverse, ...last.inverse]; last.at = Date.now(); txn = last; } else {
                txn = /** @type {Txn} */ ({ id: 'x' + (++seq), at: Date.now(), by: change.by, label: change.label || describe(ops), ops, inverse: r.inverse, who: change.who, key: change.key });
                keep(txn);
              }
              touch(change.by);
            }
          } catch (e) { error = e.message; backTo(before); }
        }
        const back = drop ? pending.slice(1) : pending;
        if (drop && pending[0]) lost.push(pending[0]);
        for (const p of back) { try { p.inverse = unguarded(run(p.ops, p.by, { restore: true }).inverse); } catch { lost.push(p); } }
        rehear();
        for (const p of lost) { const i = done.findIndex((t) => t.id === p.txn); if (i >= 0) done.splice(i, 1); }
        if (txn || lost.length) emit('change', { txn, ops: [...(txn ? ops : []), ...lost.flatMap((p) => p.inverse)], by: change ? change.by : 'you', kind: 'remote', who: change?.who });
        return error ? { ok: false, error, lost } : { ok: true, lost, txn };
      },
      // The whole song as the host has it, with the pending changes put back on top -> the ones that no longer fit
      // (it's this song again, put right: what's armed here and what it listens to, the reference and what's being tried
      // stay, and whoever listens hears a 'remote' change with again: true, not another song's 'load')
      adopt(project, pending = []) {
        for (const v of previews.slice().reverse()) { try { v.ops = run(v.inverse, v.by, { restore: true }).inverse; } catch { /* its place is gone */ } }
        const was = doc;
        doc = cleanProject(project);
        for (const t of doc.tracks) { const w = was.tracks.find((x) => x.id === t.id); if (w && w.kind === t.kind) { t.arm = w.arm; if (w.input) t.input = w.input; } }
        if (was.reference) doc.reference = was.reference;
        undone = [];
        seedNoteIds(false);
        const lost = [];
        for (const p of pending) { try { p.inverse = unguarded(run(p.ops, p.by, { restore: true }).inverse); } catch { lost.push(p); } }
        rehear();
        emit('change', { txn: null, ops: [], by: 'you', kind: 'remote', again: true });
        return lost;
      },
    },

    // finders
    track: (id) => doc.tracks.find((t) => t.id === id) || null,
    clip: (trackId, clipId) => store.track(trackId)?.clips.find((c) => c.id === clipId) || null,
    insert: (trackId, insertId) => (trackId === 'master' ? doc.master.inserts : store.track(trackId)?.inserts || []).find((x) => x.id === insertId) || null,
    findClip(clipId) {
      for (const t of doc.tracks) { const c = t.clips.find((x) => x.id === clipId); if (c) return { track: t, clip: c }; }
      return null;
    },
  };
  return store;
}

// A short human label for a transaction ("add track Bass", "4 notes", ...).
export function describe(ops) {
  if (ops.length === 1) {
    const o = ops[0];
    switch (o.type) {
      case 'track.add': return `add track ${o.track?.name || ''}`.trim();
      case 'track.remove': return 'remove track';
      case 'track.set': return 'track ' + Object.keys(o.patch || {}).join(', ');
      case 'clip.add': return 'add clip';
      case 'clip.remove': return 'delete clip';
      case 'clip.move': return 'move clip';
      case 'clip.set': return 'clip ' + Object.keys(o.patch || {}).join(', ');
      case 'notes.add': return 'add notes';
      case 'notes.remove': return `delete ${o.ids?.length || ''} note${o.ids?.length === 1 ? '' : 's'}`;
      case 'notes.set': return `edit ${o.notes?.length || ''} note${o.notes?.length === 1 ? '' : 's'}`;
      case 'notes.replace': return 'rewrite notes';
      case 'insert.add': return `add ${o.insert?.device || 'effect'}`;
      case 'insert.remove': return 'remove effect';
      case 'insert.set': return o.patch && 'on' in o.patch && !o.patch.params ? (o.patch.on ? 'effect on' : 'effect off') : 'tweak effect';
      case 'instrument.set': return o.device ? `instrument ${o.device}` : 'tweak instrument';
      case 'project.set': return Object.keys(o.patch || {}).join(', ');
      case 'device.define': return `write device ${o.device?.name || o.device?.id || ''}`.trim();
      // the live room's (core/liveroom/room-ops.js, sheet-ops.js) and its move (core/arrangement.js)
      case 'room.set': return o.clear ? 'clear the room' : 'room ' + Object.keys(o.patch || {}).join(', ');
      case 'room.part.set': return o.remove ? 'clear a part' : 'part ' + Object.keys(o.patch || {}).join(', ');
      case 'sheet.set': return o.clear ? 'clear the sheet' : 'sheet ' + Object.keys(o.patch || {}).join(', ');
      case 'sheet.section.add': return `add ${o.section?.name || 'a section'} to the sheet`;
      case 'sheet.section.set': return 'rename a section of the sheet';
      case 'sheet.section.remove': return 'remove a section of the sheet';
      case 'sheet.line.add': return 'add a line';
      case 'sheet.line.set': return 'edit a line';
      case 'sheet.line.remove': return 'delete a line';
      case 'section.move': return 'move section';
      default: return o.type;
    }
  }
  const kinds = [...new Set(ops.map((o) => o.type.split('.')[0]))];
  return `${ops.length} changes (${kinds.join(', ')})`;
}
