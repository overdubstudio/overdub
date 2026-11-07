// Words heard from singing, in the front room [ui; the singing sheet's stream C] (docs/research/SINGING-SHEET.md §3.2-
// §3.4). While a voice take rolls (a take whose run records onto the room's Voice track, the voice 'over' or 'with': a
// split take sung with the guitar records onto the guitar's track, so it isn't one; whoever starts it,
// the takes view's record('V') or the paper's Sing), the take's own input is listened to on this computer
// (input/words.js, Chrome's on-device recognizer: never the cloud) through a MediaStreamAudioDestinationNode the input
// is tapped into (input/audioin.js tap: it follows the voice device's reopen). Each phrase that comes back is filed
// under the part the transport was in when it was sung (./heard-plans.js fileHeard: its arrival less HEARD_LAG), and
// when the take lands the phrases are kept in this browser under the take's recording (IndexedDB 'overdub-heard', a
// storage name, forever: like the camera's footage, never in the song, a share link or the cloud) and shown on the
// paper in pencil under each section's lines (ui/liveroom/paper.js draft). Keep is one step by you (heard-plans.js
// planKeep): words go on lines that have none, and in the margin as an alternate beside words you typed; never over
// them. Closing the tab doesn't lose a draft: the drafts of the song's voice takes come back when the room opens.
//
// And the line times (§3.4): when a voice take lands, its recording is read (input/hum.js hear(): the sung segments)
// and each part it covers gets where each of its sheet section's lines starts (core/liveroom/guitar/sing.js linesOf,
// through heard-plans.js timesOf and planTimes: room.part.set { lines }). They ride in the take's own step, by you,
// while it's the newest step (so Toss, an undo of that step, takes them out with the take); after something else, once
// the take's review is closed, as a step of their own by the house. They touch no line's words or author.
//
// When the browser can't hear words on this computer (Safari, Firefox, a Chrome without the pack), the paper says so
// under the section that was sung (WORDS_CANT, once a visit; typing works as it is). When Chrome has the pack to fetch,
// it says so there with a Get it button: input/words.js install(), from that press. With the pack in, a section's
// "Hear the words again" plays its voice take, silently, into the recognizer (real time) and files what comes back.
//
//   mountHeard(R, { words = createWords, store = createHeard() } = {}) -> heard = {
//     status() -> 'available' | 'downloadable' | 'downloading' | 'unavailable' | null   (null until first asked: the
//                                          browser is asked only when a voice take starts or a press needs it)
//     refresh() -> Promise<status>
//     install() -> Promise<boolean>        from a press: Chrome's speech pack (says what happened)
//     again(sectionId) -> Promise<{ ok, error? }>   listen to a sheet section's voice take again
//     keep(sectionId) -> { ok, error? }    Keep the section's draft (as its button does)
//     drafts() -> { [sheet section id]: rows }   what the paper is showing
//     attach(paper)                        the paper to draw on (default: R.parts.sheet.paper, the front room's, once
//                                          the singing sheet's stream A mounts it)
//     listening() -> bool                  words are being heard now
//     frame(now), unmount()
//   }
//   createHeard() -> { put(rec), get(id), update(id, patch), list(), remove(id) }   the drafts' store; rec = { id (the
//     take's recording, an asset id), v: 1, made (ms since 1970), song (the title then), heard ([{ text, at, beat, part,
//     section }], heard-plans.js fileHeard's), kept ([sheet section ids] kept or put aside) }. In memory for the visit
//     where IndexedDB is refused.

import { opener, done, req } from '../idb.js';
import { createWords, WORDS_CANT, WORDS_GET, WORDS_GETTING } from '../../../input/words.js';
import { hear } from '../../../input/hum.js';
import { roomOf, sheetOf } from '../../../core/liveroom/model.js';
import { voiceOf } from '../../../core/liveroom/guitar/acoustic.js';
import { lineWords } from '../../../core/liveroom/sheet-text.js';
import { beatToSec } from '../../../core/music.js';
import { HEARD_LAG, beatAt, fileHeard, draftRows, planKeep, timesOf, planTimes, sheetSectionOf } from './heard-plans.js';
import { LINES } from './heard-lines.js';

const DB = 'overdub-heard', STORE = 'takes', VERSION = 1;
// how long after a take lands its last phrases may still come back (the lag, and the recognizer's own end)
const SETTLE_MS = Math.round(HEARD_LAG * 1000) + 1400;

export function createHeard() {
  const open = opener(DB, VERSION, (db) => { if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); });
  const mem = new Map();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  async function put(rec) {
    const r = clone(rec);
    mem.set(r.id, r);
    const db = await open();
    if (db) { try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(r); await done(tx); } catch (e) { console.warn('overdub heard: could not keep', e && e.message); } }
    return r;
  }
  async function get(id) {
    const db = await open();
    if (db) { try { const r = await req(db.transaction(STORE).objectStore(STORE).get(id)); if (r) { mem.set(id, r); return r; } } catch { /* the visit's */ } }
    return mem.get(id) || null;
  }
  async function update(id, patch) { const r = await get(id); return r ? put({ ...r, ...patch }) : null; }
  async function list() {
    const db = await open();
    if (db) { try { const all = await req(db.transaction(STORE).objectStore(STORE).getAll()); for (const r of all) mem.set(r.id, r); } catch { /* the visit's */ } }
    return [...mem.values()].sort((a, b) => (b.made || 0) - (a.made || 0));
  }
  async function remove(id) {
    mem.delete(id);
    const db = await open();
    if (db) { try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(id); await done(tx); } catch { /* gone */ } }
  }
  return { put, get, update, list, remove };
}

export function mountHeard(R, { words: makeWords = createWords, store: db = createHeard() } = {}) {
  const app = R.app, store = R.store, deck = R.deck;
  let armed = false, status = null, attached = null, cur = null, again = null, told = new Set(), shown = new Map(), timesWait = [], lastAssets = '';
  const tell = (id, vars) => { const L = LINES[id]; if (L) R.say(L.text(vars || {})); };
  const paper = () => attached || R.parts?.sheet?.paper || null;
  const audio = () => app?.input?.audio || null;
  const engine = () => app?.engine || null;
  const secName = (p, id) => sheetOf(p)?.sections.find((s) => s.id === id)?.name || 'the section';

  async function refresh() {
    try { status = await makeWords().available(); } catch { status = 'unavailable'; }
    return status;
  }

  // the words on the paper, the section names and the title: what the recognizer is told to expect
  function phrasesOf(p) {
    const sh = sheetOf(p), out = [];
    if (p.title && p.title !== 'Untitled') out.push(p.title);
    for (const s of sh?.sections || []) { out.push(s.name); for (const l of s.lines) { const w = lineWords(l.text).trim(); if (w) out.push(w); } }
    return [...new Set(out)].slice(0, 100);
  }
  // (the V side records onto the Voice track in either mode: 'over', or 'with' where a voice-only take is the interface's
  // input 1; a split take records the guitar's track, so the deck's run track tells them apart)
  const voiceTrack = (p) => (voiceOf(p) !== 'none' ? roomOf(p)?.tracks?.voice || null : null);

  /* --------------------------------------------------------------------------------------- listening */
  // a stream of the input as it records: the take's own device, followed through a reopen
  function tapInput() {
    const a = audio(), ctx = a?.ctx;
    if (!a || !ctx || typeof ctx.createMediaStreamDestination !== 'function') return null;
    const dest = ctx.createMediaStreamDestination();
    const off = a.tap(dest);
    const track = dest.stream.getAudioTracks()[0] || null;
    return track ? { track, close() { try { off(); } catch { /* gone */ } try { track.stop(); } catch { /* gone */ } } } : (off(), null);
  }
  async function begin(trackId) {
    const p = store.get();
    const s = cur = { trackId, results: [], tl: [], w: null, src: null, lastT: 0, done: false };
    if (status !== 'available') await refresh();
    if (cur !== s || status !== 'available') return;
    const src = tapInput();
    if (!src) return;
    const w = makeWords({ phrases: phrasesOf(p) });
    w.on('result', (e) => s.results.push(e));
    s.w = w; s.src = src;
    const r = await w.start(src.track);
    if (!r.ok) { src.close(); s.w = null; s.src = null; }
  }
  function abandon() {
    const s = cur;
    cur = null;
    if (!s) return;
    try { s.w?.stop(); } catch { /* gone */ }
    s.src?.close();
  }
  async function finish(res) {
    const s = cur;
    cur = null;
    const asset = res?.take?.asset, clipId = res?.take?.clip;
    if (asset) timesFor(asset, res.txn, clipId);
    if (!s) return;
    try { s.w?.stop(); } catch { /* gone */ }
    // (what's in flight comes back after the stop: wait for it, then file it all)
    await new Promise((r) => setTimeout(r, s.w ? SETTLE_MS : 0));
    s.src?.close();
    if (!asset) return;
    const p = store.get();
    const heard = s.w ? fileHeard(p, s.results, (ms) => beatAt(s.tl, ms)) : [];
    const sung = sectionsSung(p, res.take);
    if (s.w) {
      await db.put({ id: asset, v: 1, made: Date.now(), song: p.title || '', heard, kept: [] });
      showAll();
      const n = sung.map((id) => ({ id, rows: draftRows(p, id, heard) }));
      const first = n.find((x) => x.rows.length);
      if (first) tell('heard.in', { section: secName(p, first.id), n: first.rows.length });
      else if (sung[0]) tell('heard.none', { section: secName(p, sung[0]) });
    } else noteWhy(sung);
  }
  // the sheet sections a take sang: the parts its clip covers
  function sectionsSung(p, take) {
    const from = +take?.start, to = from + (+take?.length || 0);
    if (!Number.isFinite(from)) return [];
    const ids = (p.sections || []).filter((s) => s.start < to && s.start + s.length > from).sort((a, b) => a.start - b.start).map((s) => sheetSectionOf(p, s.id)).filter(Boolean);
    return [...new Set(ids)];
  }
  // no words this take: the paper says why, under the first section sung (once a visit for each reason)
  function noteWhy(sung) {
    const pp = paper(), id = sung[0];
    if (!id || told.has(status)) return;
    told.add(status);
    if (status === 'downloadable') { pp?.draft(id, [], { note: WORDS_GET, get: install }); if (!pp) tell('heard.get'); }
    else if (status === 'downloading') { pp?.draft(id, [], { note: WORDS_GETTING }); tell('heard.getting'); }
    else if (status === 'unavailable') { pp?.draft(id, [], { note: WORDS_CANT }); tell('heard.cant'); }
  }

  async function install() {
    let ok = false;
    try { ok = await makeWords().install(); } catch { ok = false; }
    await refresh();
    tell(ok ? 'heard.got' : 'heard.nogot');
    // (the note asking for it goes: a section sung before can be heard again now)
    showAll(true);
    return ok;
  }

  /* --------------------------------------------------------------------------------------- the drafts */
  // the song's voice takes, newest first: { asset, clips }
  function voiceTakes(p) {
    const tid = roomOf(p)?.tracks?.voice;
    const t = (p.tracks || []).find((x) => x.id === tid);
    const by = new Map();
    for (const c of t?.clips || []) if (c.asset) { if (!by.has(c.asset)) by.set(c.asset, []); by.get(c.asset).push(c); }
    return [...by].map(([asset, clips]) => ({ asset, clips }));
  }
  // every section's draft from the song's takes: the newest take that heard something there and isn't kept there
  async function showAll(offerAgain = false) {
    const p = store.get(), pp = paper();
    const takes = voiceTakes(p);
    const recs = (await Promise.all(takes.map((t) => db.get(t.asset)))).filter(Boolean).sort((a, b) => (b.made || 0) - (a.made || 0));
    const now = new Map();
    for (const sec of sheetOf(store.get())?.sections || []) {
      for (const r of recs) {
        if ((r.kept || []).includes(sec.id)) continue;
        const rows = draftRows(store.get(), sec.id, r.heard);
        if (rows.length) { now.set(sec.id, { asset: r.id, rows }); break; }
      }
    }
    for (const id of shown.keys()) if (!now.has(id)) { pp?.draft(id, null); shown.delete(id); }
    for (const [id, d] of now) {
      const was = shown.get(id);
      if (was && was.asset === d.asset && JSON.stringify(was.rows) === JSON.stringify(d.rows) && !offerAgain) continue;
      shown.set(id, d);
      pp?.draft(id, d.rows, { keep: () => keep(id), again: status === 'available' ? () => hearAgain(id) : null });
    }
    // (with the pack just in: the sections sung with nothing heard yet can be heard again)
    if (offerAgain && status === 'available') {
      const sung = new Set(takes.flatMap((t) => t.clips.flatMap((c) => sectionsSung(p, c))));
      for (const id of sung) if (!now.has(id)) pp?.draft(id, [], { again: () => hearAgain(id) });
    }
  }
  function keep(sectionId) {
    const d = shown.get(sectionId);
    if (!d) return { ok: false, error: 'No words heard there.' };
    const p = store.get();
    const plan = planKeep(p, sectionId, d.rows);
    const name = secName(p, sectionId);
    if (plan.ops.length) {
      const r = store.dispatch(plan.ops, { by: 'you', label: plan.label, reason: 'room:words' });
      if (!r.ok) { R.say(String(r.error || 'Those words didn’t go on the paper.')); return { ok: false, error: r.error }; }
      tell('heard.kept', { section: name, set: plan.set, alts: plan.alts, added: plan.added, full: plan.full });
    } else tell('heard.same', { section: name });
    // (kept: this take's draft for the section is done, here and after a reload)
    db.get(d.asset).then((rec) => rec && db.put({ ...rec, kept: [...new Set([...(rec.kept || []), sectionId])] })).then(() => showAll());
    shown.delete(sectionId);
    paper()?.draft(sectionId, null);
    return { ok: true };
  }

  /* --------------------------------------------------------------------------------------- hearing again */
  // a section's voice take played silently into the recognizer, in real time, and what comes back filed into its draft
  async function hearAgain(sectionId) {
    const p = store.get();
    const name = secName(p, sectionId);
    if (R.busy() || cur || again) { tell('heard.busy'); return { ok: false, error: 'busy' }; }
    if (status !== 'available') await refresh();
    if (status !== 'available') { noteWhy([sectionId]); return { ok: false, error: status === 'unavailable' ? WORDS_CANT : WORDS_GET }; }
    // the part sung from that section with a voice take playing in it (the first), and that take's clip
    const tid = voiceTrack(p);
    const t = (p.tracks || []).find((x) => x.id === tid);
    let part = null, clip = null;
    for (const s of (p.sections || []).slice().sort((a, b) => a.start - b.start)) {
      if (sheetSectionOf(p, s.id) !== sectionId) continue;
      const c = (t?.clips || []).find((k) => k.asset && !k.mute && k.start < s.start + s.length && k.start + k.length > s.start);
      if (c) { part = s; clip = c; break; }
    }
    if (!part || !clip) { tell('heard.notake', { section: name }); return { ok: false, error: 'no take' }; }
    const a = audio(), ctx = a?.ctx || engine()?.ctx;
    const buf = await engine()?.assets?.get?.(clip.asset);
    if (!ctx || !buf || typeof ctx.createMediaStreamDestination !== 'function') { tell('heard.notake', { section: name }); return { ok: false, error: 'no audio' }; }
    const t0s = (+clip.offset || 0) + beatToSec(p, part.start) - beatToSec(p, clip.start);
    const dur = beatToSec(p, part.start + part.length) - beatToSec(p, part.start);
    const dest = ctx.createMediaStreamDestination(), src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(dest);
    const track = dest.stream.getAudioTracks()[0];
    const w = makeWords({ phrases: phrasesOf(p) });
    const results = [];
    w.on('result', (e) => results.push(e));
    const r = await w.start(track);
    if (!r.ok) { try { track.stop(); } catch { /* gone */ } noteWhy([sectionId]); return r; }
    const startAt = performance.now();
    src.start(0, Math.max(0, t0s), dur + 0.5);
    again = { sectionId, stop: () => { try { src.stop(); } catch { /* done */ } } };
    tell('heard.again', { section: name, secs: dur });
    await new Promise((res) => { src.onended = res; });
    w.stop();
    await new Promise((res) => setTimeout(res, SETTLE_MS));
    try { track.stop(); src.disconnect(); } catch { /* gone */ }
    again = null;
    const tl = [{ t: startAt, beat: part.start }, { t: startAt + dur * 1000, beat: part.start + part.length }];
    const heardNow = fileHeard(store.get(), results, (ms) => beatAt(tl, ms)).map((x) => ({ ...x, part: part.id, section: sectionId }));
    const rec = (await db.get(clip.asset)) || { id: clip.asset, v: 1, made: Date.now(), song: p.title || '', heard: [], kept: [] };
    // (what this part heard before is replaced; the section's draft is offered again)
    await db.put({ ...rec, heard: [...(rec.heard || []).filter((x) => x.part !== part.id), ...heardNow], kept: (rec.kept || []).filter((x) => x !== sectionId) });
    shown.delete(sectionId);
    await showAll();
    if (!heardNow.length) tell('heard.none', { section: name });
    else tell('heard.in', { section: name, n: draftRows(store.get(), sectionId, heardNow).length });
    return { ok: true };
  }

  /* --------------------------------------------------------------------------------------- the line times */
  async function timesFor(asset, txn, clipId) {
    const buf = await waitAsset(asset);
    if (!buf) return;
    const p0 = store.get();
    const tid = voiceTrack(p0) || roomOf(p0)?.tracks?.voice;
    const clips = ((p0.tracks || []).find((x) => x.id === tid)?.clips || []).filter((c) => c.asset === asset);
    if (!clips.length) return;
    const sr = buf.sampleRate, x = buf.getChannelData(0);
    // (the recording from the first clip's offset to the last one's end: what the parts can sit in)
    const lo = Math.max(0, Math.floor(Math.min(...clips.map((c) => +c.offset || 0)) * sr) - Math.round(2 * sr));
    const segs = hear(x.subarray(lo), sr).segs.map((s) => ({ ...s, t0: s.t0 + lo / sr, t1: s.t1 + lo / sr }));
    const p = store.get();
    const ops = [];
    for (const c of clips) {
      for (const s of (p.sections || []).filter((k) => k.start < c.start + c.length && k.start + k.length > c.start)) {
        // (a part the take covers from its 1: a take that came in halfway gives that part no times)
        if (c.start > s.start + 1e-6) continue;
        const sid = sheetSectionOf(p, s.id);
        const sec = sid && sheetOf(p)?.sections.find((k) => k.id === sid);
        if (!sec) continue;
        const lines = timesOf(segs, p, { part: s.id, clip: c, sheetLines: sec.lines.map((l) => l.id) });
        // (only the lines the take reached: a take that stopped short, or a line's punch from the part's 1, says nothing
        // about where the lines past its end fall; SINGING-SHEET.md §4.6)
        const end = c.start + c.length - (Number(c.tail) > 0 ? Number(c.tail) : 0) - s.start;
        if (lines) for (const [k, t] of Object.entries(lines)) if (!(t < end - 0.5)) delete lines[k];
        if (!ops.some((o) => o.section === s.id)) ops.push(...planTimes(p, s.id, lines));
      }
    }
    if (!ops.length) return;
    const newest = store.history[store.history.length - 1];
    if (txn && newest && newest.id === txn && newest.by === 'you' && !store.canRedo()) {
      const r = store.dispatch(ops, { by: 'you', join: txn });
      if (r.ok) return;
    }
    timesWait.push({ ops, asset, clipId });
  }
  async function waitAsset(asset) {
    for (let i = 0; i < 20; i++) {
      try { const b = await engine()?.assets?.get?.(asset); if (b) return b; } catch { /* not yet */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  }
  // the times that missed the take's step: as the house's own, once the take's review is closed, if the take stayed
  function timesLater() {
    if (!timesWait.length || R.busy() || R.gr?.take) return;
    const list = timesWait;
    timesWait = [];
    for (const w of list) {
      const p = store.get();
      const tid = roomOf(p)?.tracks?.voice;
      if (!((p.tracks || []).find((x) => x.id === tid)?.clips || []).some((c) => c.asset === w.asset)) continue;
      // (planned again on the song as it is: the ops' maps are whole)
      const fresh = w.ops.flatMap((o) => planTimes(p, o.section, o.patch.lines));
      if (fresh.length) store.dispatch(fresh, { by: 'overdub', label: 'Line times', reason: 'room:lines' });
    }
  }

  /* --------------------------------------------------------------------------------------- the deck */
  const offs = [];
  if (deck?.on) {
    offs.push(deck.on('state', () => {
      const st = deck.state || {};
      if (st.run === 'count' || st.run === 'take') {
        // (once a run: the deck says which track it records on by the count, or by the take at the latest)
        const tid = voiceTrack(store.get());
        if (!armed && !cur && tid && st.track === tid) { armed = true; begin(tid); }
        if (st.run === 'take' && cur) cur.rolled = true;
      } else if (st.run === 'idle') {
        armed = false;
        // (stopped in its count, Esc before the 1: nothing was recorded, so nothing's coming; let go now)
        if (cur && !cur.rolled && !cur.done) { abandon(); return; }
        // (stopped with nothing landing yet: the deck's 'take' may still come; give it the settle time)
        const s = cur;
        if (s && !s.done && !s.dropAt) s.dropAt = setTimeout(() => { if (cur === s) abandon(); }, SETTLE_MS + 4000);
      }
    }));
    offs.push(deck.on('take', (res) => {
      const tid = voiceTrack(store.get());
      if (tid && res?.take?.track === tid) { if (cur) cur.done = true; finish(res); }
    }));
    offs.push(deck.on('thrown', () => abandon()));
    offs.push(deck.on('empty', () => abandon()));
  }
  // the song changed: a take tossed or brought back changes which drafts there are
  const offStore = store.on('change', () => {
    const key = voiceTakes(store.get()).map((t) => t.asset).join(' ');
    if (key !== lastAssets) { lastAssets = key; showAll(); }
  });
  lastAssets = voiceTakes(store.get()).map((t) => t.asset).join(' ');
  queueMicrotask(() => showAll());

  return {
    status: () => status,
    refresh,
    install,
    again: hearAgain,
    keep,
    drafts: () => Object.fromEntries([...shown].map(([id, d]) => [id, d.rows])),
    attach(pp) { attached = pp || null; shown.clear(); showAll(); },
    listening: () => !!(cur?.w || again),
    frame() {
      // the transport while words are heard: when each phrase was sung is read back from here
      const s = cur, e = engine();
      if (s && s.w && e?.playing && Number.isFinite(e.beat)) {
        const t = performance.now();
        if (t - s.lastT >= 50) { s.tl.push({ t, beat: e.beat }); s.lastT = t; }
      }
      timesLater();
    },
    unmount() {
      for (const off of offs) { try { off?.(); } catch { /* gone */ } }
      try { offStore?.(); } catch { /* gone */ }
      abandon();
      again?.stop();
    },
  };
}
