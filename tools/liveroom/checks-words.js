// The live room's checks: the words heard from singing, and the line times [the singing sheet's stream C]
// (app/src/input/words.js, app/src/ui/liveroom/guitar/heard.js, heard-plans.js, heard-lines.js; the paper's draft in
// app/src/ui/liveroom/paper.js; docs/research/SINGING-SHEET.md §3.2-§3.4). Run by tools/liveroom-test.js (ONLY=words),
// whose header says what a checks module exports. (Stream A's checks-sing.js holds the paper in the front room; this
// one holds the words, so the two don't share a file.)
//   Node: the words' lines keep the room's copy rules (./checks-copy.js breaks()), rendered with every kind of value;
//   input/words.js never makes a recognizer that isn't on this computer (processLocally is never false, there's no
//   fetch, socket or beacon in it); the drafts' store is IndexedDB 'overdub-heard'.
//   muted Chromium, a fake voice on the input and a stubbed SpeechRecognition (the checks' Chromium has no on-device
//   recognizer: the real one is checked by hand on AJ's Chrome): the front room singing over the guitar, a paper beside
//   it (createPaper, attached to the room's words as stream A's sheet.js will attach it). A voice take where the browser
//   can't hear words: nothing is made, the paper says so in pencil under the verse and the talkback says it. Chrome with
//   the pack to fetch: the next take's paper offers it (Get it), and the press fetches it. Then a take heard: the
//   recognizer made with processLocally on the take's own track, the phrases filed under the verse by when they were
//   sung, in pencil under the lines; the room closed and opened again, the draft is back from this browser; Keep is one
//   step by you, words on the lines that had none, the typed line kept with the heard one in its margin. And the take's
//   line times on the verse, in the take's own step. No page errors. Screenshots tools/.out/liveroom/words-*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openRoom } from './harness.js';
import { voice, writeWav } from './fake.js';
import { breaks } from './checks-copy.js';

export const name = 'words';
export const pages = true;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SR = 48000;

// the stubbed recognizer, before the page's own scripts: Chrome's shape (static available() and install(), an instance
// with processLocally, start(track)), its state set by the check (window.__sr.state), every recognizer it made logged
const STUB = () => {
  const log = (window.__sr = { state: 'unavailable', made: [], asked: [], installs: 0, live: null });
  class SpeechRecognition {
    constructor() { this._local = false; this.continuous = false; this.interimResults = true; this.lang = ''; log.made.push(this); }
    get processLocally() { return this._local; }
    set processLocally(v) { this._local = !!v; }
    start(track) { this.track = track; this.local = this._local; this.running = true; log.live = this; }
    stop() { this.running = false; if (log.live === this) log.live = null; setTimeout(() => this.onend?.({}), 30); }
    static async available(o) { log.asked.push(JSON.parse(JSON.stringify(o))); return log.state; }
    static async install(o) { log.installs++; log.asked.push(JSON.parse(JSON.stringify(o))); log.state = 'available'; return true; }
  }
  Object.defineProperty(SpeechRecognition.prototype, 'phrases', { value: [], writable: true });
  window.SpeechRecognition = SpeechRecognition;
  // (Google Chrome, as words.js asks: the checks' Chromium names itself otherwise, and its own recognizer crashes)
  const brands = [{ brand: 'Google Chrome', version: '156' }, { brand: 'Chromium', version: '156' }];
  Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ brands, mobile: false, platform: 'macOS' }), configurable: true });
  window.webkitSpeechRecognition = SpeechRecognition;
  // (the browser's side: a finished phrase comes back now)
  window.__srSay = (text) => { const r = log.live; if (!r) return false; r.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] }); return true; };
};

// a voice singing all the way: a phrase of four notes every bar at 96, a breath between
function sung(seconds) {
  const notes = [], spb = 60 / 96;
  for (let bar = 0; bar * 4 * spb < seconds; bar++) [62, 64, 66, 64].forEach((p, i) => notes.push([bar * 4 + i * 0.7, p, 0.7]));
  return voice(notes, { bpm: 96, seed: 31, peak: -14, tail: 0.5 }).buf;
}

// the front room, singing over the guitar, with a short song: Verse (two bars) and Chorus (two bars), a paper with a
// verse of chords alone and a typed chorus; a paper beside the stage, attached to the room's words
const SETUP = async () => {
  const o = window.overdub, st = o.store;
  const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
  if (o.liveRoom.isOpen()) o.liveRoom.close();
  let pl = A.planAcousticRoom(st.get(), {});
  st.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  st.dispatch([{ type: 'project.set', patch: { tempo: 96 } }], { by: 'you' });
  pl = A.planAcousticVoice(st.get(), 'over');
  const v = st.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  const r = st.dispatch([
    { type: 'section.add', ref: 'v', section: { name: 'Verse', start: 0, length: 8 } },
    { type: 'section.add', ref: 'c', section: { name: 'Chorus', start: 8, length: 8 } },
    { type: 'sheet.set', patch: { capo: 0 } },
    { type: 'sheet.section.add', section: { id: 'ss_v', name: 'Verse', lines: [{ id: 'sl_v1', text: '[G]   [Em]' }, { id: 'sl_v2', text: 'Down by the [C]water' }] } },
    { type: 'sheet.section.add', section: { id: 'ss_c', name: 'Chorus', lines: [{ id: 'sl_c1', text: 'Hold [C]on' }] } },
  ], { by: 'you', label: 'The song' });
  o.liveRoom.open({ screen: 'guitar' });
  window.__wsaid = [];
  o.liveRoom.on('say', (e) => window.__wsaid.push(e.text));
  return { voice: v.ok, song: r.ok, error: v.error || r.error || null, room: st.get().room?.voice, track: st.get().room?.tracks?.voice, verse: r.created?.v };
};
const PAPER = async () => {
  const o = window.overdub, R = document.querySelector('.gr')?.__gr;
  const { createPaper } = await import('/app/src/ui/liveroom/paper.js');
  document.querySelector('.wtest-paper')?.remove();
  const box = document.createElement('div');
  box.className = 'wtest-paper';
  box.style.cssText = 'position:fixed;right:0;top:60px;width:520px;bottom:120px;z-index:2147483647;overflow:auto';
  // (inside the room's own element: the screen sits over the page)
  (R.el?.root || document.body).append(box);
  const paper = createPaper({ app: o, store: o.store, ensure: 'edit' });
  box.append(paper.el);
  window.__paper = paper;
  R.heard.attach(paper);
  return !!R.heard;
};

export async function run(T, ctx) {
  // ---- Node
  const { LINES } = await import('../../app/src/ui/liveroom/guitar/heard-lines.js');
  const VARS = [{}, { section: 'Verse 2', n: 3, set: 2, alts: 1, added: 1, full: 1, secs: 24 }, { section: 'Chorus', n: 1, set: 1, alts: 0, added: 0, full: 0, secs: 8.4 }];
  const bad = [];
  for (const [id, L] of Object.entries(LINES)) for (const v of VARS) { const t = L.text(v); for (const b of breaks(id, t)) bad.push(`${id} "${t}": ${b.why}`); if (/\bI\b/.test(t)) bad.push(`${id} "${t}": says I (the house is unsigned)`); }
  T.ok(!bad.length, `the words' lines keep the room's copy rules (${Object.keys(LINES).length} lines, each said three ways)${bad.length ? `: ${bad.join('; ')}` : ''}`);
  const src = fs.readFileSync(path.join(ROOT, 'app/src/input/words.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const cloud = /processLocally\s*[=:]\s*false|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/.exec(src);
  T.ok(!cloud && /processLocally = true/.test(src) && /processLocally: true/.test(src), `input/words.js: every recognizer on this computer (processLocally true, never false), nothing sent anywhere${cloud ? `: found ${cloud[0]}` : ''}`);
  const heardSrc = fs.readFileSync(path.join(ROOT, 'app/src/ui/liveroom/guitar/heard.js'), 'utf8');
  T.ok(/const DB = 'overdub-heard'/.test(heardSrc), "the drafts are kept in IndexedDB 'overdub-heard' (a storage name: forever)");
  if (!ctx.pages) return;

  // ---- muted Chromium
  const secs = 120;
  const wav = writeWav(path.join(ctx.out, 'words-voice.wav'), { sr: SR, channels: [sung(secs)] });
  const s = await openRoom('/app/?room', { fake: wav, name: 'words', init: STUB });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `words-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  const said = () => E(() => (window.__wsaid || []).slice());
  const sr = () => E(() => { const l = window.__sr; return { state: l.state, made: l.made.length, local: l.made.map((r) => r.local), tracks: l.made.map((r) => (r.track ? `${r.track.constructor.name}:${r.track.kind}` : null)), asked: l.asked, installs: l.installs, live: !!l.live }; });
  // a voice take on the Voice track from the verse's 1, as the takes view's record('V') will make one (stream B): the
  // deck's count and take, then a stop on the bar after `beats`; `sing` phrases said by the recognizer at their beats
  async function take({ beats = 8, sing = [] } = {}) {
    await E(async ({ beats, sing }) => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, p = o.store.get();
      const track = p.room.tracks.voice;
      const lag = 0.8, bps = p.tempo / 60;
      const t = R.deck.take({ track, from: 0 });
      const wait = (fn) => new Promise((res) => { const go = () => (fn() ? res() : setTimeout(go, 20)); go(); });
      await wait(() => R.deck.state.run === 'take' && o.engine.playing && o.engine.beat >= 0);
      for (const [beat, text] of sing) {
        // (said as the recognizer would: its lag after the phrase was sung)
        await wait(() => o.engine.beat >= beat + lag * bps);
        window.__srSay(text);
      }
      await wait(() => o.engine.beat >= beats - 0.5);
      await R.deck.stop({ at: 'bar' });
      await t;
    }, { beats, sing });
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle' || document.querySelector('.gr').__gr.deck.state.run === 'idle', null, 20000).catch(() => {});
    await page.waitForTimeout(2600);
  }
  const voiceClips = () => E(() => { const p = window.overdub.store.get(); return (p.tracks.find((t) => t.id === p.room.tracks.voice)?.clips || []).filter((c) => c.asset).map((c) => ({ id: c.id, asset: c.asset, start: c.start, length: c.length })); });
  const drafts = () => E(() => [...document.querySelectorAll('.wtest-paper .pp-sec')].map((sec) => ({
    id: sec.dataset.section,
    rows: [...sec.querySelectorAll('.pp-draft')].map((d) => d.textContent),
    note: sec.querySelector('.pp-draft-note')?.textContent || null,
    buttons: [...sec.querySelectorAll('.pp-draft-tools button')].map((b) => b.textContent),
    pencil: (() => { const d = sec.querySelector('.pp-draft, .pp-draft-note'); if (!d) return null; const cs = getComputedStyle(d); return { color: cs.color, size: parseFloat(cs.fontSize) }; })(),
  })).filter((x) => x.rows.length || x.note));
  try {
    const set = await E(SETUP);
    T.ok(set.voice && set.song && set.room === 'over' && !!set.track, `the front room singing over the guitar: a Voice track, room.voice ${set.room}${set.error ? ` (${set.error})` : ''}`);
    await waitFor(() => !!document.querySelector('.gr')?.__gr?.heard, null, 15000).catch(() => {});
    const attached = await E(PAPER);
    T.ok(attached, 'the room’s words are up (R.heard), a paper attached to them');
    await E(async () => {
      const o = window.overdub, R = document.querySelector('.gr').__gr;
      await o.engine.start?.();
      await o.input.audio.open({ capture: true });
      R.deck.latency = 0;
    });
    const ink3 = await E(() => { const d = document.createElement('i'); d.style.color = 'var(--ink-3)'; document.querySelector('.wtest-paper .pp').append(d); const c = getComputedStyle(d).color; d.remove(); return c; });

    // 1. the browser can't hear words: nothing made, the paper and the talkback say so
    await E(() => document.querySelector('.gr').__gr.heard.refresh());
    const h0 = await E(() => window.overdub.store.history.length);
    await take({ beats: 8, sing: [[1, 'should not be heard']] });
    const c1 = await voiceClips(), d1 = await drafts(), r1 = await sr(), said1 = await said();
    const cant = 'This browser can’t hear words. Type them; the takes still line up by line.';
    T.ok(c1.length === 1, `a voice take on the Voice track from the verse’s 1 (${c1.length} clip${c1.length === 1 ? '' : 's'}, ${c1[0]?.length} beats)`);
    T.ok(r1.made === 0 && d1.some((x) => x.id === 'ss_v' && x.note === cant && !x.rows.length) && said1.includes(cant),
      `where it can’t hear words nothing is made (${r1.made} recognizers) and the room says so plainly, in pencil under the verse and in the talkback (“${d1[0]?.note}”)`);
    T.ok(r1.asked.length > 0 && r1.asked.every((o) => o.processLocally === true), `every question asked of the browser is on-device (${r1.asked.length} asked, processLocally ${[...new Set(r1.asked.map((o) => o.processLocally))].join()})`);
    // the take's line times, in the take's own step (the fake voice sings a phrase a bar)
    const lt = await E((verse) => { const o = window.overdub, p = o.store.get(); const last = o.store.history.at(-1); return { lines: p.room.parts?.[verse]?.lines || null, last: { by: last.by, label: last.label, ops: last.ops.map((x) => x.type) } }; }, set.verse);
    const H1 = await E((h) => window.overdub.store.history.length - h, h0);
    T.ok(lt.lines && Object.keys(lt.lines).length >= 1 && lt.last.ops.includes('room.part.set') && lt.last.by === 'you' && H1 === 1,
      `the take’s line times on the verse (${JSON.stringify(lt.lines)}), riding in the take’s own step by ${lt.last.by} (“${lt.last.label}”: ${[...new Set(lt.last.ops)].join(', ')}), ${H1} step for the take`);

    // 2. Chrome has the pack to fetch: the next take's paper offers it, and the press fetches it
    await E(() => { window.__sr.state = 'downloadable'; return document.querySelector('.gr').__gr.heard.refresh(); });
    await take({ beats: 8 });
    const d2 = await drafts();
    const offer = d2.find((x) => x.id === 'ss_v');
    T.ok(!!offer && /speech pack/.test(offer.note || '') && offer.buttons.includes('Get it') && (await sr()).installs === 0,
      `Chrome with the pack to fetch: the paper offers it under the verse (“${offer?.note}”, ${offer?.buttons.join(', ')}), nothing fetched before the press`);
    await shot('get');
    await page.click('.wtest-paper .pp-draft-tools button:has-text("Get it")');
    await waitFor(() => window.__sr.installs === 1 && window.__sr.state === 'available', null, 5000).catch(() => {});
    await page.waitForTimeout(300);
    const r2 = await sr(), said2 = await said();
    T.ok(r2.installs === 1 && said2.some((t) => /speech pack is in/.test(t)), `Get it fetches the pack, from that press (${r2.installs} install), and the room says so (“${said2.find((t) => /speech pack/.test(t) && /is in/.test(t))}”)`);

    // 3. a take heard: the phrases under the verse by when they were sung, in pencil
    const m0 = r2.made;
    await take({ beats: 12, sing: [[0.5, 'Somewhere a paper moon.'], [4.5, 'down by the water line'], [8.5, 'hold on']] });
    const r3 = await sr(), d3 = await drafts();
    const made = r3.local.slice(m0), tracks = r3.tracks.slice(m0);
    T.ok(made.length >= 1 && made.every((x) => x === true) && tracks.every((x) => x === 'MediaStreamTrack:audio'),
      `the take heard on this computer: ${made.length} recognizer${made.length === 1 ? '' : 's'}, processLocally ${made.join()}, started on the take’s own track (${tracks.join(', ')})`);
    const v3 = d3.find((x) => x.id === 'ss_v'), c3 = d3.find((x) => x.id === 'ss_c');
    T.ok(!!v3 && v3.rows.length === 2 && /Somewhere a paper moon$/.test(v3.rows[0]) && /down by the water line$/.test(v3.rows[1]) && c3?.rows.length === 1 && /hold on$/.test(c3.rows[0]),
      `the phrases filed by when they were sung, one a line: the verse’s (${JSON.stringify(v3?.rows)}), the chorus’s (${JSON.stringify(c3?.rows)})`);
    T.ok(!!v3 && v3.pencil && v3.pencil.color === ink3 && v3.pencil.size >= 15 && v3.buttons.includes('Keep') && v3.buttons.includes('Fix'),
      `in pencil (${v3?.pencil?.color}, the paper’s --ink-3 ${ink3}; ${v3?.pencil?.size} px), with Keep and Fix`);
    await shot('draft');

    // the room closed and opened again: the draft is back, from this browser
    await E(() => { const o = window.overdub; o.liveRoom.close(); o.liveRoom.open({ screen: 'guitar' }); });
    await waitFor(() => !!document.querySelector('.gr')?.__gr?.heard, null, 15000).catch(() => {});
    await E(PAPER);
    await page.waitForTimeout(600);
    const d4 = await drafts();
    T.ok(JSON.stringify(d4.find((x) => x.id === 'ss_v')?.rows) === JSON.stringify(v3?.rows), `the room closed and opened again: the draft is back from IndexedDB (${JSON.stringify(d4.find((x) => x.id === 'ss_v')?.rows)})`);

    // Keep: one step by you; words on the line with none, the typed line kept and the heard one in its margin
    const before = await E(() => ({ n: window.overdub.store.history.length }));
    await page.click('.wtest-paper .pp-sec[data-section="ss_v"] .pp-draft-tools button:has-text("Keep")');
    await page.waitForTimeout(300);
    const k = await E((n) => {
      const o = window.overdub, st = o.store, sec = st.get().sheet.sections.find((x) => x.id === 'ss_v');
      return { steps: st.history.length - n, last: { by: st.history.at(-1).by, label: st.history.at(-1).label }, lines: sec.lines.map((l) => ({ text: l.text, by: l.by, alts: l.alts || null })), left: document.querySelectorAll('.wtest-paper .pp-sec[data-section="ss_v"] .pp-draft').length };
    }, before.n);
    const said3 = await said();
    T.ok(k.steps === 1 && k.last.by === 'you' && k.lines[0].text === '[G]Somewhere a [Em]paper moon' && k.lines[1].text === 'Down by the [C]water' && k.lines[1].alts?.[0]?.text === 'down by the water line' && k.left === 0,
      `Keep: one step by ${k.last.by} (“${k.last.label}”): the line of chords has the words (${k.lines[0].text}), the typed line kept (${k.lines[1].text}) with the heard one in its margin (${k.lines[1].alts?.[0]?.text}); the draft goes (“${said3.at(-1)}”)`);
    await shot('kept');
    await E(() => window.overdub.store.undo());
    const u = await E(() => window.overdub.store.get().sheet.sections.find((x) => x.id === 'ss_v').lines.map((l) => l.text));
    T.ok(u[0] === '[G]   [Em]' && u[1] === 'Down by the [C]water', `⌘Z puts the paper back as it was (${JSON.stringify(u)})`);
    T.ok(!s.errors.length, `no page errors${s.errors.length ? `: ${s.errors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await s.close();
  }
}
