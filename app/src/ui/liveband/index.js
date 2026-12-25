// The Band room [ui]: app.liveBand, the panel beside Arrange and Jam where four players follow you. CONTRACT.md
// (core/liveband/) is the seam; this file is the session: what you play goes to the brain as it lands on the band's
// grid, what you say goes to it as directions, and what everyone played is kept when it stops. engine.js puts the notes
// on the audio clock, room.js draws the room, player.js has the pads and the stand-in.
//
// Nothing here is in the song on screen. The band has its own strips (never tracks), its notes never pass through the
// store, and a jam becomes a song only when you ask, opened the way any new song is (the one on screen goes to Recent
// songs, with an Undo). Until then it is on the shelf (shelf.js), with the few before it: starting another, a reload or
// a pulled cable never takes one away.
//
//   app.liveBand = {
//     open(), start({ style, key, tempo, seed, standIn, count }), listen() (count it in by playing), stop(),
//     tell(words | direction) -> { asked, reply, unsure }, hear(event | { type, p, v, name }),
//     state(), session(), stats(), guitar: { open(), close(), monitor(on) }, replay(), makeSong(), keepRaw(), set(settings),
//     jams() (the shelf, newest first), openJam(id) }
//   state().mode: 'idle' | 'loading' | 'count' | 'listen' | 'playing' | 'ringing' | 'done' | 'replay'
import { css } from '../dom.js';
import { createHost, createCountIn, createGrid, sessionToRaw, summarize, PARTS } from '../../core/liveband/host.js';
import { createBrain } from '../../core/liveband/brain/index.js';
import { createProject, newId } from '../../core/project.js';
import { isMinorKey } from '../../core/jam.js';
import { SCALES, noteName } from '../../core/music.js';
import { createBandEngine } from './engine.js';
import { padsFor, voicing, standIn as standInPart } from './player.js';
import { mountRoom, STYLES } from './room.js';
import { createShelf, joinTake } from './shelf.js';

const PREFS = 'overdub:band';
// parts of the band other files bring; the room works without any of them, and says less
const optional = (path) => import(path).catch((e) => { console.info(`band: ${path} isn’t here (${e.message})`); return null; });
const SOUND = { drums: ['core.drums', -5], bass: ['core.bassguitar', -6], keys: ['core.ep', -7], guitar: ['core.eguitar', -9], you: ['core.guitar', 3] };
const plainRig = () => ({ ...Object.fromEntries(Object.entries(SOUND).map(([k, [device, gain]]) => [k, { name: k, device, params: {}, inserts: [], gain, pan: 0 }])), master: { gain: 0, inserts: [] } });

// The one-tap directions, and the words they answer to when words.js isn't there
export const TAPS = [
  { id: 'half', label: 'Half-time', d: () => [{ do: 'feel', feel: 'half' }], alt: { when: (s) => s?.feel === 'half', label: 'Normal time', d: () => [{ do: 'feel', feel: 'normal' }] }, re: /half.?time/i },
  { id: 'chorus', label: 'Chorus', d: () => [{ do: 'section', name: 'chorus' }], alt: { when: (s) => s?.section === 'chorus', label: 'Verse', d: () => [{ do: 'section', name: 'verse' }] }, re: /chorus/i },
  { id: 'build', label: 'Build', d: () => [{ do: 'build', bars: 4 }], re: /build/i },
  { id: 'break', label: 'Break', d: () => [{ do: 'break', bars: 1 }], re: /break|stop.?time/i },
  { id: 'dnb', label: 'Just drums and bass', d: () => [{ do: 'part', part: 'keys', on: false }, { do: 'part', part: 'guitar', on: false }], re: /(just|only).*(drums|bass)/i },
  { id: 'trade', label: 'Trade fours', d: () => [{ do: 'trade', bars: 4 }], re: /trade/i },
  { id: 'solo', label: 'You solo', title: 'You step out front: the band makes room for you', d: () => [{ do: 'solo', part: 'you', bars: 8 }], re: /\b(i|my|me|you) solo\b/i },
  { id: 'full', label: 'Full band', d: () => [{ do: 'full' }], re: /full|every(one|body)|all in/i },
  { id: 'end', label: 'End it', d: () => [{ do: 'ending', bars: 2 }], re: /\b(end|finish|wrap)\b/i },
];
const plainWords = (text) => { const t = TAPS.find((x) => x.re.test(text)); return t ? { directions: t.d(), reply: '', unsure: false } : { directions: [], reply: '', unsure: true }; };
const PLAYER = { drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar', you: 'You' };
export function nameOf(d) {
  const part = PLAYER[d.part] || '';
  if (d.do === 'feel') return { half: 'Half-time', normal: 'Normal time', double: 'Double time' }[d.feel] || 'Feel';
  if (d.do === 'section') return d.name ? d.name[0].toUpperCase() + d.name.slice(1) : 'Section';
  if (d.do === 'build') return `Build, ${d.bars || 4} bars,`;
  if (d.do === 'part') return typeof d.on === 'boolean' ? `${part} ${d.on ? 'in' : 'out'}` : d.busy != null ? `${part} ${d.busy > 0 ? 'busier' : 'simpler'}` : `${part} ${d.level > 0 ? 'louder' : 'quieter'}`;
  if (d.do === 'solo') return d.part === 'you' ? 'Your solo' : `${part} solo`;
  if (d.do === 'dynamics') return (d.by ?? (d.to - 0.5)) > 0 ? 'Bigger' : 'Softer';
  if (d.do === 'trade') return `Trading ${d.bars === 4 ? 'fours' : d.bars === 2 ? 'twos' : `${d.bars || 4} bars`}`;
  if (d.do === 'tempo') return d.bpm ? `${Math.round(d.bpm)} BPM` : d.by > 0 ? 'Faster' : 'Slower';
  if (d.do === 'key') return `${d.key?.root || ''} ${d.key?.scale || ''}`.trim();
  if (d.do === 'style') return STYLES[d.style]?.label || d.style;
  if (d.do === 'chords') return `The changes, ${d.text},`;
  return { drop: 'Drop', full: 'Full band', break: 'Break', swing: 'Swing', pocket: d.ms > 0 ? 'Laid back' : 'On top', follow: 'Following you', ending: 'The ending' }[d.do] || d.do;
}

export default function (app) {
  if (app.liveBand) return app.liveBand;
  const { ui, engine } = app;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(PREFS) || '{}') || {}; } catch { saved = {}; }
  const style0 = STYLES[saved.style] ? saved.style : 'funk';
  const B = {
    mode: 'idle', style: style0, key: saved.key?.root && SCALES[saved.key.scale] ? saved.key : { ...STYLES[style0].key }, tempo: Number.isFinite(saved.tempo) ? saved.tempo : STYLES[style0].tempo, sound: saved.sound === 'keys' ? 'keys' : 'guitar',
    rig: null, session: null, sessionBeat: 0, asked: [], reply: '', error: '', seed: 0, standIn: false, chord: null, hits: { drums: [], bass: [], keys: [], guitar: [], you: [] }, load: '',
    guitar: { open: false, ears: null, monitor: false, level: 0, earMs: 0, error: '', label: '' }, all: [], replay: null, replayBeat: 0, taps: [], asking: false, heard: { n: 0, at: 0, label: '' }, plan: null, onto: null, jam: null, jams: [],
  };
  let brain = createBrain, host = null, script = null, words = null, director = null, song = null, rigs = null, jam = null, prior = null, view = null, countIn = null, startGen = 0, ringT = 0, lastStats = null, idN = 0, asks = 0;
  const parts = Promise.all([optional('../../core/liveband/words.js').then((m) => { words = m; }), optional('../../core/liveband/song.js').then((m) => { song = m; }), optional('../../core/liveband/rigs.js').then((m) => { rigs = m; }), optional('../../agent/liveband-director.js').then((m) => { director = m; })]);
  const save = () => { try { localStorage.setItem(PREFS, JSON.stringify({ style: B.style, key: B.key, tempo: B.tempo, sound: B.sound })); } catch { /* private mode */ } };
  const changed = () => view?.update();
  const mode = (m) => { B.mode = m; changed(); topBar(); };
  function topBar() { const on = !['idle', 'done'].includes(B.mode), b = document.querySelector('.tp-play'); document.documentElement.classList.toggle('lb-live', on); if (b) { b.title = on ? 'Stop the band (Space)' : 'Play from the marker (Space)'; b.setAttribute('aria-label', on ? 'Stop the band (Space)' : 'Play (Space)'); } }

  const E = createBandEngine({ engine, onTick: tick, onNote: (n) => { const l = B.hits[n.part]; l.push({ p: n.p, v: n.v, on: n.on, off: n.off, script: n.script }); if (l.length > 160) l.splice(0, 80); } });
  const heardBeat = (perf) => (host ? host.grid.beatAt(E.heardSec(perf)) : 0);

  /* ------------------------------------------------------------------------------------------- the sounds */
  function rigNow(light = false) {
    if (!rigs?.rigFor) return plainRig();
    try { return rigs.rigFor(B.style, { player: B.guitar.open ? 'audio' : B.sound, light }); } catch (e) { console.warn('band: the rig', e); return plainRig(); }
  }
  // the strips built for the style and what you play; samples that don't come are swapped for the rig that needs none
  async function tune() {
    await parts;
    let rig = rigNow();
    const r = await E.ready(rig);
    if (r?.missing?.length && rigs?.rigFor) { rig = rigNow(true); await E.ready(rig); }
    B.rig = rig;
    return rig;
  }
  // (as the room opens, once sound is allowed: so Start starts)
  const warm = () => { if (engine.ctx?.state === 'running' && !host && ['idle', 'done'].includes(B.mode)) tune().catch((e) => console.warn('band: the sounds', e)); };

  /* ------------------------------------------------------------------------------------------- start, count, stop */
  async function start(o = {}) {
    if (['playing', 'count', 'loading', 'listen', 'ringing'].includes(B.mode)) stop();
    if (B.mode === 'replay') endReplay();
    const my = ++startGen;
    brain = o.createBrain || createBrain;   // (tools and checks bring their own)
    set(o);
    clearTimeout(ringT);
    Object.assign(B, { error: '', reply: '', asked: [], replyBy: null, heard: { n: 0, at: 0, label: '' }, plan: null, onto: null, standIn: !!o.standIn, seed: o.seed ?? (Date.now() % 100000) + 1, chord: o.chord || null });
    for (const k of Object.keys(B.hits)) B.hits[k] = [];
    if (B.jam) prior = B.jam;
    show(null);
    mode('loading');
    try {
      await tune();
      if (engine.playing) engine.stop();
    } catch (e) {
      if (my === startGen) { B.error = `The band couldn’t start: ${e.message}`; none(); }
      return { ok: false, error: String(e.message || e) };
    }
    if (my !== startGen) return { ok: false, error: 'stopped before it started' };
    if (o.listen) { countIn = createCountIn(); mode('listen'); return { ok: true, mode: 'listen' }; }
    const spb = 60 / B.tempo, count = o.count ?? 4;
    go({ sec0: E.ctx.currentTime + 0.12 + count * spb, count });
    return { ok: true, tempo: B.tempo, key: B.key, style: B.style };
  }
  function go({ sec0, count = 0 }) {
    B.all = [];
    host = createHost({ createBrain: brain, seed: B.seed, style: B.style, key: B.key, tempo: B.tempo, sec0, rig: B.rig, lead: (0.13 * B.tempo) / 60 });
    const spb = 60 / B.tempo;
    for (let i = count; i > 0; i--) { const t = sec0 - i * spb; E.at('drums', 37, i === count ? 0.7 : 0.5, t, t + 0.1); B.hits.drums.push({ p: 37, v: 0.6, on: t, off: t + 0.1 }); }
    if (B.standIn) script = { notes: standInPart({ key: B.key, style: B.style, bars: 32, seed: B.seed, sound: B.sound }), i: 0, due: [], told: false }; else script = null;
    jam = { id: newId('jam'), at: Date.now(), segs: [], lags: {}, zero: sec0, wrote: 0, letGo: null };
    jam.letGo = shelf.hold(jam.id);
    record();
    if (B.chord) { host.hear({ type: 'chord', beat: 0, name: B.chord }); heardYou(B.chord); }
    E.begin(host);
    mode(count ? 'count' : 'playing');
  }
  const listen = (o = {}) => start({ ...o, listen: true });

  function tick(now, ahead) {
    if (!host) return;
    const heard = heardBeat();
    if (B.mode === 'count' && heard >= -0.02) mode('playing');
    if (script) playScript(now + ahead, heard);
    if (heard >= 1 && performance.now() - jam.wrote > 3000) checkpoint(heard);
    for (const a of B.asked) if (!a.landed && heard >= a.lands - 0.02) { a.landed = true; if (B.asked.every((x) => x.landed) && !B.asking) B.reply = ''; changed(); }
    if (B.asked.length && B.asked[0].landed && heard > B.asked[0].lands + 8) { B.asked.shift(); changed(); }
    if (host.done && B.mode !== 'ringing' && heard >= host.endBeat - 0.05) {
      const h = host; mode('ringing'); E.end({ ring: true }); lastStats = null; keepStats(h);
      changed(); ringT = setTimeout(() => finish(h, h.endBeat), 2400);
    }
  }
  const keepStats = (h) => { lastStats = { ...E.stats, host: { ...h.stats } }; };

  function stop() {
    startGen++;
    clearTimeout(ringT);
    if (B.mode === 'replay') { endReplay(); return B.session; }
    const h = host, beat = h ? heardBeat() : 0;
    if (h) keepStats(h);
    E.end(); letGo();
    if (!h) { none(); return B.session; }
    if (B.mode === 'ringing') return finish(h, h.endBeat);
    return finish(h, beat);
  }
  // the jam's kept: what was heard, and the take if a guitar was in. (nothing kept when it never got to a beat: the one
  // before it comes back)
  function finish(h, beat) {
    const j = jam;
    host = null; script = null; jam = null; B.reply = ''; B.asking = false;
    if (beat < 1) { endTake(j); j.letGo(); Promise.all(j.segs).then(() => shelf.drop(j.id)).catch(() => {}); none(); return null; }
    const s = snapshot(h, beat);
    j.session = s; j.live = false; j.audio = !!(ear || j.segs.length);
    j.taking = j.audio ? keepTake(h, j) : shelve(j);
    show(j);
    prior = null;
    mode('done');
    (j.audio ? j.taking : Promise.resolve()).then(() => setTimeout(() => { if (B.session === s && !host) arrange(); }, 60));
    return s;
  }
  function snapshot(h, beat) {
    const s = h.session({ beat });
    // (one set of instruments a session: the ones most of it was played on)
    if (B.onto && B.onto.beat < beat / 2) { s.style = B.onto.style; s.rig = B.onto.rig; }
    s.asked = B.all.filter((a) => a.lands < beat).map((a) => ({ beat: a.lands, label: a.label, by: a.by, d: a.d }));
    if (B.standIn) s.player.standIn = true;
    return s;
  }

  /* ------------------------------------------------------------------------------------------- the jams kept */
  const shelf = createShelf({ assets: engine.assets });
  const recOf = (j) => ({ id: j.id, at: j.at, live: !!j.live, cut: !!j.cut, used: !!j.used, kept: !!j.kept, unstored: !!j.unstored, zero: j.zero, lags: j.lags, wrote: Date.now(), session: j.session });
  // which jam the screen has: the one just played, or one taken off the shelf
  function show(j) { B.jam = j; B.session = j?.session || null; B.taking = j?.taking || null; if (!j) B.plan = null; }
  // nothing new came of it: the last jam is still the one in the room
  function none() { if (!B.jam && prior) { show(prior); prior = null; } mode(B.session ? 'done' : 'idle'); if (B.session) setTimeout(() => { if (B.session && !host) arrange(); }, 60); }
  function checkpoint(beat) { jam.wrote = performance.now(); if (ear?.seg) jam.lags[ear.seg] = lagNow(); shelf.save({ ...recOf({ ...jam, session: snapshot(host, beat) }), live: true }).catch((e) => console.warn('band: the shelf', e)); }
  async function shelve(j) {
    let saved = false;
    try { saved = await shelf.save(recOf(j)); j.letGo?.(); await shelf.tidy(B.jam?.id || j.id); } catch (e) { console.warn('band: the shelf', e); }
    await relist();
    return saved;
  }
  async function relist() { try { B.fleeting = !(await shelf.persistent()); B.jams = (await shelf.list()).map((j) => ({ id: j.id, at: j.at, cut: j.cut, kept: j.kept, style: j.session.style, key: j.session.key, audio: j.session.player.kind === 'audio', ...(({ bars, seconds }) => ({ bars, seconds }))(summarize(j.session)) })); } catch (e) { console.warn('band: the shelf', e); } changed(); }
  // what a reload or a crash cut off: the notes as last written down, and the guitar from its blocks
  // (one tab at a time: two reopened together would each take the other's pieces)
  const recover = () => (navigator.locks ? navigator.locks.request('overdub:band-recover', recoverAll) : recoverAll());
  async function recoverAll() {
    for (const j of await shelf.lost()) {
      try {
        if (!j.session) { await shelf.drop(j.id); continue; }
        j.live = false; j.cut = true;
        await setTake(j, await shelf.blocks(j.id));
        await settle(j);
      } catch (e) { console.warn('band: a jam that was cut off', e); }
    }
    for (const j of await shelf.list()) if (j.unstored) await restore(j).catch((e) => console.warn('band: the take', e));
    await shelf.sweep(); await shelf.tidy(); await relist();
  }
  // on the shelf for good: only then do the pieces of its take go
  async function settle(j) { if ((await shelf.save(recOf(j))) && !j.unstored) await shelf.wipe(j.id); }
  // a recording the disk had no room for, made again from its pieces, under the id a song may know it by
  async function restore(j) {
    const segs = await shelf.blocks(j.id);
    if (!(await setTake(j, segs))) return false;
    await settle(j);
    return true;
  }
  async function openJam(id) {
    if (host || !['idle', 'done', 'replay'].includes(B.mode)) return false;
    if (B.jam?.id === id) return true;
    if (B.mode === 'replay') endReplay();
    const j = await shelf.get(id);
    if (!j?.session || host || !['idle', 'done'].includes(B.mode)) return false;
    const p = j.session.player;
    if (p.kind === 'audio' && !(await engine.assets.get(p.asset)) && !(await restore(j))) { p.kind = 'notes'; j.session.takeLost = true; }
    if (host || !['idle', 'done'].includes(B.mode)) return false;
    B.plan = null; B.error = ''; show(j); mode('done'); setTimeout(() => { if (B.session === j.session && !host) arrange(); }, 60);
    return true;
  }
  const hush = () => { const t = E.ctx ? E.heardSec() : 0; for (const k of Object.keys(B.hits)) B.hits[k] = B.hits[k].filter((n) => n.on <= t).map((n) => (n.off > t ? { ...n, off: t } : n)); };
  function letGo() { hush(); for (const p of [...sounding.keys()]) release(p); }

  /* ------------------------------------------------------------------------------------------- what you play */
  const sounding = new Map();     // pitch -> { id }
  function stepIn() {             // you play: the stand-in makes way
    if (!script) return;
    for (const d of script.due) if (d.off) { try { E.you.off(d.p); } catch { /* gone */ } }
    script = null; B.standIn = false; B.reply = 'You’re in. The stand-in steps out.'; changed();
  }
  // what went to the band just now, for the screen: set only where the host is told
  const heardYou = (label) => { B.heard = { n: B.heard.n + 1, at: performance.now(), label }; };
  function press(p, v = 0.75, perf = performance.now(), kept = false) {
    stepIn();
    if (!E.strip('you')) { tune().then(() => E.you.on(p, v)).catch(() => {}); }
    if (sounding.has(p)) release(p, perf);
    E.you.on(p, v);
    const id = `y${++idN}`, t = E.heardSec(perf);
    sounding.set(p, { id, kept });
    B.hits.you.push({ p, v, on: t, off: Infinity }); if (B.hits.you.length > 160) B.hits.you.splice(0, 80);
    if (B.mode === 'listen') counted(perf / 1000);
    if (host) { host.hear({ type: 'on', id, p, v, beat: host.grid.beatAt(t), kept }); if (!kept) heardYou(noteName(p)); }
  }
  function release(p, perf = performance.now()) {
    const s = sounding.get(p);
    if (!s) return;
    sounding.delete(p);
    E.you.off(p);
    const t = E.heardSec(perf);
    for (let i = B.hits.you.length - 1; i >= 0; i--) if (B.hits.you[i].p === p && B.hits.you[i].off === Infinity) { B.hits.you[i].off = t; break; }
    if (host) host.hear({ type: 'off', id: s.id, beat: host.grid.beatAt(t), kept: s.kept });
  }
  // (counted on the page's clock, which is even; only the 1 it comes to is put on the audio's)
  function counted(sec) {
    const r = countIn?.push(sec);
    if (!r) { changed(); return; }
    B.tempo = Math.max(50, Math.min(200, r.bpm)); save();
    go({ sec0: E.heardSec(r.one * 1000), count: 0 });
  }
  // a pad: the chord said outright (it starts now), and strummed. It rings until the next one, a long hold's end, or 8 beats
  let strumT = [], padHeld = null, padAt = 0;
  function pad(name, v = 0.75, perf = performance.now()) {
    padUp(true);
    const ps = voicing(name, B.sound);
    B.chord = name;
    if (host) { host.hear({ type: 'chord', beat: heardBeat(perf), name, v }); heardYou(name); }
    if (!ps.length) return;
    padHeld = ps; padAt = perf;
    const gap = B.sound === 'keys' ? 4 : 13;
    press(ps[0], v, perf, true);
    strumT = ps.slice(1).map((p, i) => setTimeout(() => press(p, v * (0.95 - 0.03 * i), performance.now(), true), (i + 1) * gap));
    strumT.push(setTimeout(() => padUp(true), (8 * 60000) / B.tempo));
    // nobody playing yet: a chord is the way in. It rings, two clicks, and they're on it
    if (B.mode === 'idle' && here()) { const gen0 = startGen; engine.start().then(() => { if (startGen === gen0 && B.mode === 'idle') return start({ chord: name, count: 2 }); }).catch(() => {}); }
    changed();
  }
  function padUp(now = false) { if (!padHeld || (!now && performance.now() - padAt < 350)) return; strumT.forEach(clearTimeout); strumT = []; for (const p of padHeld) release(p); padHeld = null; }

  // The stand-in: sounded ahead like the band's notes, and told to the brain only once each is heard, as you would be
  function playScript(until, heard) {
    const S = script, g = host.grid;
    while (S.i < S.notes.length && g.secAt(S.notes[S.i].t) < until) {
      const n = S.notes[S.i++], on = g.secAt(n.t), off = g.secAt(n.t + n.d), id = `s${S.i}`;
      E.at('you', n.p, n.v, on, off);
      B.hits.you.push({ p: n.p, v: n.v, on, off, script: true });
      S.due.push({ beat: n.t, ev: { type: 'on', id, p: n.p, v: n.v, beat: n.t } }, { beat: n.t + n.d, p: n.p, off: true, ev: { type: 'off', id, beat: n.t + n.d } });
    }
    S.due.sort((a, b) => a.beat - b.beat);
    while (S.due.length && S.due[0].beat <= heard) host.hear(S.due.shift().ev);
    if (!S.told && heard >= 31 * 4) { S.told = true; tell({ do: 'ending', bars: 1 }, { by: 'overdub' }); B.reply = 'The stand-in called the ending.'; }
    if (heard > 40 * 4) setTimeout(() => stop(), 0);
  }

  /* ------------------------------------------------------------------------------------------- a real guitar */
  let ear = null, segN = 0, lent = false, takeJobs = new Map(), takeN = 0;
  const guitar = {
    async open() {
      const audio = app.input?.audio;
      if (!audio) { B.guitar.error = 'No audio input here.'; changed(); return false; }
      B.guitar.error = '';
      try {
        await engine.start();
        audio.hold('band');            // (the room plays you through the band's strip, not a track of the song's)
        lent = !audio.state.open;      // (one that was open already is left open)
        if (lent) await audio.openBest({ role: 'instrument' });
        if (!audio.state.open) throw new Error(audio.state.error || 'the input didn’t open');
        const c = engine.ctx;
        c.__lbEars ||= c.audioWorklet.addModule(new URL('./ears-worklet.js', import.meta.url).href);
        await c.__lbEars;
        const node = new AudioWorkletNode(c, 'lb-ears', { numberOfInputs: 2, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
        const worker = new Worker(new URL('./ears-worker.js', import.meta.url), { type: 'module' }), ch = new MessageChannel(), my = { node, worker, offs: [], mon: null, seg: null };
        worker.onmessage = (e) => fromEars(e.data, my);
        worker.onerror = (e) => { console.warn('band: the ears', e.message); if (ear === my) { B.guitar.ears = false; B.guitar.error = 'The band’s ears stopped. Unplug and plug in again.'; changed(); } };
        node.port.postMessage('to', [ch.port1]);
        worker.postMessage({ type: 'open', sr: c.sampleRate }, [ch.port2]);
        ear = my; ear.offs.push(audio.tap(node));
        Object.assign(B.guitar, { open: true, note: '', label: audio.state.label || 'Audio in', kind: audio.state.inputKind });
        await tune();
        if (audio.state.inputKind !== 'interface') { const m = E.strip('master').out; m.connect(node, 0, 1); ear.offs.push(() => { try { m.disconnect(node); } catch { /* gone */ } }); }   // (a microphone hears the band as well: the ears are told what it played)
        guitar.monitor(audio.state.inputKind === 'interface');
        if (host) record();
        changed();
        return true;
      } catch (e) { guitar.close(); B.guitar.error = /denied|NotAllowed/i.test(String(e)) ? 'The input is blocked. Allow it from the address bar, then try again.' : `The guitar didn’t open: ${e.message || e}`; changed(); return false; }
    },
    monitor(on = !B.guitar.monitor) {
      if (!ear) return;
      ear.mon?.(); ear.mon = null;
      if (on) { const s = E.strip('you'); if (s) ear.mon = app.input.audio.tap(s.input); }
      B.guitar.monitor = !!ear.mon; changed();
    },
    close() {
      const gone = ear;
      if (gone) {
        gone.mon?.(); for (const f of gone.offs) f(); try { gone.node.port.postMessage('off'); gone.node.disconnect(); } catch { /* gone */ }
        // (what it holds of the jam is handed over before it goes)
        if (jam && gone.seg) { endTake(jam); B.guitar.note = 'Unplugged. What you played is kept with the jam.'; }
        ear = null;
        Promise.all(gone.jobs || []).then(() => gone.worker.terminate());
      }
      if (lent) { lent = false; try { app.input.audio.close(); app.input.audio.role?.(''); } catch { /* gone */ } }
      app.input?.audio?.release?.('band');
      Object.assign(B.guitar, { open: false, ears: null, monitor: false, level: 0 });
      changed();
    },
  };
  // an input's second on the audio clock, back to the band's: less the round trip (measured for this input, else the
  // browser's own figures) and the band's own delay, so a note played with the beat lands on it
  const inputSec = (sec) => sec - (app.input.audio.latency.get() || 0) - E.comp - (E.strip('master')?.latency() || 0);
  function fromEars(m, from) {
    if (m.type === 'take') { takeJobs.get(m.id)?.(m); takeJobs.delete(m.id); return; }
    if (from !== ear) return;
    if (m.type === 'open') { B.guitar.ears = m.ears; if (!m.ears) B.guitar.error = 'The band hears your level but not your notes: its ears didn’t load.'; changed(); }
    if (m.type === 'level') { B.guitar.level = m.level; B.guitar.earMs = m.ms; }
    if (m.type === 'error') { B.guitar.ears = false; B.guitar.error = 'The band’s ears stopped. Unplug and plug in again.'; console.warn('band: ears', m.message); changed(); }
    if (m.type === 'heard') for (const e of m.evs) {
      const t = inputSec(e.sec);
      if (e.type === 'on') { stepIn(); if (B.mode === 'listen') counted(performance.now() / 1000 + t - E.heardSec()); B.hits.you.push({ p: e.p ?? 52, v: e.v ?? 0.6, on: E.heardSec(), off: E.heardSec() + 0.25 }); if (B.hits.you.length > 160) B.hits.you.splice(0, 80); }
      if (host) { const { sec, ...ev } = e; host.hear({ ...ev, ...(ev.id != null ? { id: `g${ev.id}` } : {}), beat: host.grid.beatAt(t) }); if (e.type === 'on') heardYou(e.p != null ? noteName(e.p) : 'a chord'); }
    }
  }
  // The take. A jam can have more than one piece of it (a cable pulled and put back): each is asked of the Worker that
  // has it as the piece ends, and they are laid on the band's grid when the jam does
  const lagNow = () => (app.input.audio.latency.get() || 0) + E.comp + (E.strip('master')?.latency() || 0);
  function record() { if (!ear || !jam) return; ear.seg = `s${++segN}`; jam.lags[ear.seg] = lagNow(); ear.worker.postMessage({ type: 'record', jam: jam.id, seg: ear.seg }); }
  function endTake(j) {
    if (!ear?.seg) return;
    const id = ++takeN, seg = ear.seg, w = ear.worker;
    j.lags[seg] = lagNow(); ear.seg = null;
    const job = new Promise((r) => { takeJobs.set(id, r); w.postMessage({ type: 'stop', id }); setTimeout(() => { if (takeJobs.delete(id)) r(null); }, 15000); }).then((t) => (t?.x?.length ? { seg, f0: t.f0, sr: t.sr, x: t.x } : null));
    j.segs.push(job); (ear.jobs ||= []).push(job);
  }
  // the pieces as one recording, its first sample what you played on the band's 1, and the session's player from then on
  async function setTake(j, segs) {
    const s = j.session, g = createGrid(s.tempo[0].bpm, 0);
    for (const t of s.tempo.slice(1)) g.setTempo(t.beat, t.bpm);
    const t = joinTake({ segs, zero: j.zero, seconds: g.secAt(s.length), lags: j.lags });
    if (!t) return false;
    const asset = s.player.asset || newId('a');
    // (a full disk: its pieces on the shelf are the only copy a reload would find, so they stay)
    j.unstored = !(await engine.assets.put(asset, { sr: t.sr, channels: [t.x] })).stored;
    s.player = { kind: 'audio', asset, start: 0, length: s.length, offset: 0, notes: s.player.notes, sound: s.player.sound, assetInfo: { sr: t.sr, channels: 1, duration: t.x.length / t.sr } };
    return true;
  }
  async function keepTake(h, j) {
    endTake(j);
    let ok = false;
    try {
      const segs = await Promise.all(j.segs);
      // (a Worker that never answered: what it had written down is on the shelf)
      if (segs.includes(null)) { const got = segs.filter(Boolean); for (const b of await shelf.blocks(j.id)) if (!got.some((x) => x.seg === b.seg)) got.push(b); ok = await setTake(j, got); } else ok = await setTake(j, segs);
    } catch (e) { console.warn('band: the take', e); }
    j.segs = [];
    if (!ok) { j.session.takeLost = true; ui.toast('Your guitar’s recording didn’t save. The band’s part did.', { kind: 'bad' }); }
    const saved = await shelve(j);
    if (saved && ok && !j.unstored) shelf.wipe(j.id).catch(() => {});
    if (ok && !B.fleeting && (j.unstored || !saved)) ui.toast('This browser has no room to store your guitar’s recording. Make some room, or export the song before you close the page.', { kind: 'bad' });
    return ok ? j.session.player.asset : null;
  }

  /* ------------------------------------------------------------------------------------------- directing */
  function tell(x, { by = 'you' } = {}) {
    if (typeof x === 'string') {
      const text = x.trim();
      if (!text) return { asked: [], reply: '', unsure: true };
      let r;
      try { r = words?.parseWords ? words.parseWords(text, { state: host ? { ...host.state(), tempo: host.grid.bpmAt(heardBeat()) } : null }) : plainWords(text); } catch (e) { console.warn('band: the words', e); r = plainWords(text); }
      const asked = (r.directions || []).map((d) => ask(d, by)).filter(Boolean);
      B.replyBy = null;
      B.reply = r.reply || (asked.length ? '' : host ? 'Didn’t catch that. Try “half-time”, “keys out” or “build for four”.' : 'Start the band first, then tell them.');
      changed();
      if (r.unsure && host && director?.direct) askDirector(text, asked.length > 0);
      return { asked, reply: B.reply, unsure: !!r.unsure };
    }
    const asked = (Array.isArray(x) ? x : [x]).map((d) => ask(d, by)).filter(Boolean);
    changed();
    return { asked, reply: '', unsure: false };
  }
  // what the words didn't get goes to a Claude of your own, if there is one: its answer is directions too, signed
  async function askDirector(text, partly) {
    const h = host, n = ++asks;
    B.asking = true; changed();
    try {
      const r = await director.direct(text, { app, state: h.state(), log: h.brain.log(), alive: () => host === h });
      if (host !== h || n !== asks || !r) return;
      (r.directions || []).forEach((d) => ask(d, 'claude'));
      if (r.reply && !(partly && r.dropped === 'not connected')) { B.reply = r.reply; B.replyBy = r.dropped === 'not connected' ? null : 'claude'; }
    } catch (e) { console.warn('band: the director', e); } finally { if (n === asks) { B.asking = false; changed(); } }
  }
  // a new style is new instruments too, on a bar line. Your own sound stays as it is under your hands
  async function restyle(style, lands) {
    const h = host, was = B.rig;
    B.style = style; save(); changed();
    try {
      let rig = rigNow(), at = await E.swap(rig, lands);
      if (at == null && host === h && B.style === style && rigs?.rigFor) at = await E.swap(rig = rigNow(true), lands);
      if (at == null || host !== h) return;
      B.rig = { ...rig, you: was.you, master: was.master }; B.onto = { style, rig: B.rig, beat: at }; changed();
    } catch (e) { console.warn('band: the instruments', e); }
  }
  function ask(d, by = 'you') {
    if (!d || !host) return null;
    const r = host.tell(d), a = { label: nameOf(d), d, lands: r.lands, bar: r.bar, landed: false, by };
    if (d.do === 'key' && d.key?.root) { B.key = typeof d.key === 'string' ? B.key : { root: d.key.root, scale: SCALES[d.key.scale] ? d.key.scale : 'major' }; save(); }
    B.asked = B.asked.filter((o) => o.landed || o.d.do !== d.do || o.d.part !== d.part);
    if (d.do === 'style' && STYLES[d.style]) restyle(d.style, r.lands);
    B.all.push(a); B.asked.push(a);
    if (B.asked.length > 5) B.asked.shift();
    return a;
  }

  /* ------------------------------------------------------------------------------------------- after */
  function replay() {
    const s = B.session;
    if (!s) return false;
    if (host) stop();
    if (engine.playing) engine.stop();
    const sec0 = E.ctx.currentTime + 0.2, g = createGrid(s.tempo[0].bpm, sec0);
    for (const t of s.tempo.slice(1)) g.setTempo(t.beat, t.bpm);
    const all = [];
    for (const p of PARTS) for (const n of s.band[p]) all.push({ ...n, part: p });
    if (s.player.kind !== 'audio') for (const n of s.player.notes || []) all.push({ ...n, part: 'you', script: !!s.player.standIn });
    all.sort((a, b) => a.t - b.t);
    for (const k of Object.keys(B.hits)) B.hits[k] = [];
    let i = 0;
    B.replay = { grid: g, end: s.length };
    if (s.player.kind === 'audio') Promise.resolve(engine.assets.get(s.player.asset)).then((b) => { if (b && B.replay?.grid === g) E.audio(b, g.secAt(s.player.start), Math.max(0, E.ctx.currentTime - g.secAt(s.player.start))); });
    E.replay((until) => {
      const out = [];
      for (; i < all.length && g.secAt(all[i].t) < until; i++) { const n = all[i]; out.push({ part: n.part, p: n.p, v: n.v, script: n.script, on: g.secAt(n.t), off: g.secAt(n.t + n.d) }); }
      B.replayBeat = g.beatAt(E.heardSec());
      if (B.replayBeat > s.length + 1) setTimeout(endReplay, 0);
      return out;
    });
    mode('replay');
    return true;
  }
  function endReplay() { if (B.mode !== 'replay') return; E.end(); B.replay = null; mode('done'); }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  async function openAs(project, said) {
    if (B.mode === 'replay') endReplay();
    if (!app.exporter?.openSong) { B.error = 'The studio can’t open a song yet. Try again in a moment.'; changed(); return false; }
    // (the song has the recording too, so the shelf never deletes it)
    const j = B.jam;
    if (j) { j.used = true; await shelf.save(recOf(j)).catch(() => {}); }
    const ok = await app.exporter.openSong(project, { from: 'band', name: project.title, said });
    if (ok && j) { j.kept = true; shelf.save(recOf(j)).then(relist).catch(() => {}); }
    if (ok) ui.show('arranger');
    return ok;
  }
  // The song this jam would be, worked out as soon as it's over, so the screen can show it before it's asked for
  let made = null;
  const takeOf = (s) => { const b = s.player.kind === 'audio' ? engine.assets.peek(s.player.asset) : null; return b ? { [s.player.asset]: { sr: b.sampleRate, channels: [b.getChannelData(0)] } } : null; };
  function arrange() {
    const s = B.session;
    if (!s || !song?.sessionToSong) return null;
    if (made?.s === s && made.kind === s.player.kind) return made.r;
    const r = song.sessionToSong(s, { seed: s.seed, assets: takeOf(s) });
    if (!r?.project) throw new Error('no song came back');
    // (a script played it: the song doesn't call that You)
    if (s.player.standIn) for (const t of r.project.tracks) if (t.id === 't_you' || t.name === 'You') { t.name = 'Stand-in'; for (const c of t.clips) c.name = 'Stand-in'; }
    made = { s, r, kind: s.player.kind };
    B.plan = { ...r.plan, title: r.project.title, summary: [].concat(r.summary?.text || r.summary || []) };
    changed();
    return r;
  }
  async function makeSong() {
    await B.taking;
    if (!B.session) return false;
    if (!song?.sessionToSong) { B.error = 'The arranger for jams isn’t here. Keep the raw jam as tracks instead.'; changed(); return false; }
    try {
      const r = arrange(), ok = await openAs(r.project, `The jam is a song: “${r.project.title}”.`);
      if (ok) { try { engine.seek(0); await engine.play(0); } catch (e) { console.warn('band: play', e); } }
      return ok;
    } catch (e) { console.error('band: the song', e); B.error = `The song didn’t come together: ${e.message}. The jam is still here.`; changed(); return false; }
  }
  async function keepRaw() {
    await B.taking;
    const s = B.session;
    if (!s) return false;
    const n = summarize(s), title = `${STYLES[s.style]?.label || 'Band'} jam${s.key ? ` in ${s.key.root}${isMinorKey(s.key) && s.key.scale !== 'blues' ? ' minor' : ''}` : ''}`;
    const p = sessionToRaw(s, { createProject, title });
    return openAs({ ...p, id: newId('p') }, `The raw jam is in: ${plural(p.tracks.length, 'track')}, ${plural(n.bars, 'bar')}.`);
  }

  function set(o = {}) {
    if (o.style && STYLES[o.style] && o.style !== B.style) { B.style = o.style; if (o.key === undefined && !o.keep) B.key = { ...STYLES[o.style].key }; if (o.tempo == null) B.tempo = STYLES[o.style].tempo; }
    if (o.key?.root) B.key = { root: o.key.root, scale: SCALES[o.key.scale] ? o.key.scale : 'major' };
    if (Number.isFinite(+o.tempo) && o.tempo != null) B.tempo = Math.max(50, Math.min(200, Math.round(+o.tempo * 10) / 10));
    if (o.sound) B.sound = o.sound === 'keys' ? 'keys' : 'guitar';
    save(); changed(); warm();
    if (!host && B.guitar.monitor) guitar.monitor(true);
  }
  function tapTempo(perf) {
    const t = B.taps; if (t.length && perf - t[t.length - 1] > 1600) t.length = 0;
    t.push(perf); if (t.length > 6) t.shift();
    if (t.length > 2) set({ tempo: (60000 * (t.length - 1)) / (t[t.length - 1] - t[0]) });
    return t.length;
  }

  const api = app.liveBand = {
    open: () => ui.show('band'), start, listen, stop, tell, guitar, replay, makeSong, keepRaw, set, tapTempo, pad, padUp, press, release,
    hear(ev) { if (ev?.type === 'chord') return pad(ev.name, ev.v); if (ev?.type === 'on') return Number.isFinite(ev.beat) ? host?.hear({ id: `h${++idN}`, ...ev }) : press(ev.p, ev.v); if (ev?.type === 'off') return release(ev.p); return host?.hear(ev); },
    session: () => B.session, jams: () => B.jams, openJam,
    ready: () => parts.then(tune), get taking() { return B.taking || Promise.resolve(null); },
    state: () => ({ mode: B.mode, style: B.style, key: B.key, tempo: host ? host.grid.bpmAt(heardBeat()) : B.tempo, sound: B.sound, standIn: B.standIn && !!script, beat: host ? heardBeat() : null, asked: B.asked.map((a) => ({ label: a.label, bar: a.bar, landed: a.landed, by: a.by })), plan: B.plan, reply: B.reply, error: B.error, guitar: { ...B.guitar }, band: host?.state() || null }),
    stats: () => (host ? E.stats : lastStats || E.stats),
    _: { B, E, get ear() { return ear; }, get host() { return host; }, heardBeat, taps: TAPS, pads: () => padsFor(B.key, B.style), counting: () => countIn?.count || 0, words: () => !!words, song: () => !!song },
  };

  /* ------------------------------------------------------------------------------------------- the panel */
  const here = () => !!ui.visible?.('band') && !app.liveRoom?.isOpen?.();
  // on a phone the arranger's tools need the width: the tab shows only while the room does (Jam and Start both lead here)
  css('liveband-tab', '@media (max-width: 640px) { #ew-tab-band:not(.on) { display: none; } }');
  ui.panel({ id: 'band', region: 'center', title: 'Band', order: 20, mount(el) { view = mountRoom(el, app, api); return { frame: (now) => view.frame(now), update: () => {} }; } });
  ui.keys.add({ key: 'Space', first: true, when: here, run: () => { if (['idle', 'done'].includes(B.mode)) start(); else stop(); }, label: 'Start or stop the band', group: 'Band' });
  ui.keys.add({ key: 'Slash', first: true, when: here, run: (e) => { e?.preventDefault?.(); view?.say(); }, label: 'Tell the band', group: 'Band' });
  const padDown = new Map();
  for (let i = 0; i < 7; i++) ui.keys.add({ key: `Digit${i + 1}`, first: true, when: here, run: (e) => { if (e?.repeat) return; const c = padsFor(B.key, B.style)[i]; if (c) { padDown.set(`Digit${i + 1}`, 1); pad(c.name, 0.75, e?.timeStamp || performance.now()); } }, label: `Chord ${i + 1} of the key`, group: 'Band' });
  window.addEventListener('keyup', (e) => { if (padDown.delete(e.code)) padUp(); });

  app.input?.on?.('audio', () => { if (ear && !app.input.audio.state.open && !app.input.audio.state.opening) { const mid = !!(jam && ear.seg); lent = false; guitar.close(); B.guitar.error = `The input went away.${mid ? ' What you played is kept.' : ''} Plug it back in, then press Plug in a guitar.`; changed(); } });
  // MIDI and musical typing play the band's own sound here, and never make a track in the song to do it
  if (app.input) {
    const I = app.input, on = I.noteOn, off = I.noteOff, ex = I.expr, kt = I.recorder?.keysTrack;
    I.noteOn = (src, p, v = 0.8, kind = 'midi') => { if (!here()) return on(src, p, v, kind); press(p, v); I.emit('note', { src, kind, p, v, on: true, track: null }); };
    I.noteOff = (src, p, kind = 'midi') => { if (sounding.has(p) && !padHeld?.includes(p)) release(p); return off(src, p, kind); };
    I.expr = (src, x, kind) => (here() ? E.you.expr(x) : ex(src, x, kind));
    if (kt) I.recorder.keysTrack = (...a) => (here() ? null : kt(...a));
  }
  // The top bar is the song's. While the band plays its one square stops the band, whoever presses it; a song started any
  // other way stops the band too, so only one of them is ever playing
  const bandOn = () => !!host || ['loading', 'listen', 'replay', 'ringing'].includes(B.mode);
  if (app.transport?.playStop) { const ps = app.transport.playStop; app.transport.playStop = (...a) => { if (here() && bandOn()) { stop(); return Promise.resolve(); } return ps(...a); }; }
  engine.on('transport', () => { if (engine.playing && (host || B.mode === 'replay')) stop(); });
  engine.on('silence', () => { if (host || B.mode === 'replay') stop(); E.renew(); });

  // Coming in, the detail pane steps aside, as it does for the Jam room (which is handed the pane if you go there next);
  // leaving stops the band and lets the input go: nothing plays that the screen doesn't show
  let inRoom = false, tucked = false, looked = false;
  const centerBox = ui.regions?.center?.parentElement;
  function enter() {
    if (inRoom) return;
    inRoom = true; centerBox?.classList.add('lb-on');
    if (ui.isOpen?.('bottom')) { tucked = true; ui.setOpen('bottom', false); }
    warm();
    if (!looked) { looked = true; relist().then(recover).catch((e) => console.warn('band: the shelf', e)); }
  }
  function leave(to) {
    if (!inRoom) return;
    inRoom = false; centerBox?.classList.remove('lb-on');
    if (host || ['loading', 'listen', 'replay'].includes(B.mode)) { const s = stop(); if (s) ui.toast('The band stopped. The jam is kept in the Band room.', { kind: 'ok' }); }
    padUp(true); if (B.guitar.open) Promise.resolve(B.taking).then(() => { if (!inRoom) guitar.close(); });
    if (tucked) { tucked = false; if (to === 'jam' && ui.state.jam) ui.state.jam.pane = 'tucked'; else if (!ui.isOpen?.('bottom')) ui.setOpen('bottom', true); }
  }
  ui.on('show', (e) => { if (e.region === 'center') { document.documentElement.classList.toggle('lb-on', e.id === 'band'); if (e.id === 'band') enter(); else leave(e.id); } });
  if (ui.active?.('center') === 'band') enter();
  window.addEventListener('pointerdown', () => { if (here()) setTimeout(warm, 60); }, true);
  const fromHash = () => { if (!/^#band\b/.test(location.hash)) return; if (app.liveRoom?.isOpen?.()) app.liveRoom.close?.(); ui.show('band'); };
  ui.workspace?.addFind?.({ title: 'Band', purpose: 'Four players that follow what you play; keep the jam as a song', aliases: ['band', 'live band', 'jam with a band', 'drummer', 'bassist'], run: () => ui.show('band') });
  window.addEventListener('hashchange', fromHash);
  ui.on('ready', fromHash);
  return api;
}
