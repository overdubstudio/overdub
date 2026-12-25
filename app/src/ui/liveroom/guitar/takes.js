// Takes and the part line [ui; the guitar room's TAKES stream] (docs/research/GUITAR-ROOM.md §2.5-§2.8; design/mock/
// guitar-room/ shots 04*-06*: the part line, the count-in, the recording view, the take landed, the other side; AJ:
// keep it or toss it after every take, stop and redo mid-take, hear what you just recorded, start from any part, insert
// a part before another, drag parts, delete any part, the take never cut at the part's end, its tail ringing under the
// next part, a metronome count-in into each part, on by default).
//
// What it owns: the recording view (R.el.over, ./takes-rec.js), the count-in into a part, recording on the deck
// (R.deck.take({ tailFrom }): what rings past the part is its tail, core/project.js clipTail), take review
// (R.sheet('review'), ./takes-review.js: the clip's in and out handles, clip.trim; Keep / Toss / Again; ↑↓ the takes),
// the other side on the same rig and both together (the front room's double: offered after a kept left take, called
// the double, the pair at ACOUSTIC_PANS, core/liveroom/guitar/acoustic.js), hear-back, and the part line (R.el.drawer.parts, ./parts-line.js:
// insert, drag, delete, play from, Home; ./parts-plans.js). It sets R.run ('count', 'take', 'play', 'idle') and moves the
// monitor to the side it records (gr.monitorSide, read by the room's monitorVia resolver), back to Guitar L when the take's in or tossed.
//
// Singing with it (the room's voice on, ./voice.js): the input is split before the count (R.voice.arm), the recorder
// makes a take on Voice with each guitar take in the same step, and the guitar's is the take (the part line counts it
// once; the review, ↑ ↓, the handles are its), its voice following it in every op that moves it (R.voice.follow:
// mute, trim, tail), so Keep keeps both and Toss (an undo of the one step) tosses both. gr.take.voice is its voice clip.
// The other side is the guitar alone (R.voice.drop: what the split put on Voice goes back out in the take's step).
//
// One step by you per take: the recorder's commit (the take, its asset) with the part joined to it (a new part's
// section and room.part.set, its tail; the drummer's beatOps for a new part; the sides' pans for the other side), and
// every handle moved and take picked in review joined to it too, so ⌘Z (or Toss) takes the whole take back out and
// leaves History as it was. Each part-line move is one step by you.
//
// Frozen:
//   mount(R) -> view = {
//     press(id) -> { ok, error? } | false     'record', 'again', 'stop', 'keep', 'toss', 'side', 'hear', 'home', 'play',
//                                             'take:up', 'take:down', 'card:<section id>' | 'card:new' | 'card:prev' |
//                                             'card:next', 'part:new', 'part:before', 'part:remove', 'part:left',
//                                             'part:right'
//     back() -> bool                          Esc: a take running is tossed (as Esc in rec), review closes (the take
//                                             kept as it is), playback stops
//     frame(now), unmount()
//     inReview() -> bool                      a take is waiting on Keep / Toss
//     part() -> section id | null             the part the next take is for (ui.state.liveRoom.card)
//     place(riff, { at }) -> Promise<{ ok, error?, section }>   a riff from the tape (the tape stream's) onto the part
//                                             line as a part at index `at` (0: before the first part; a section id: before
//                                             that part; null: at the end). riff: a riffs-db row ({ id, name }), or
//                                             riffs-db intoSong's result ({ ops, clip, beats, bars, tail }) with a name.
//                                             One step by you: the bars, the section, the riff's clip on Guitar L (its
//                                             ring kept as the clip's tail) and the drummer's beat for it
//   }
// Added beside the frozen API (for the room's strip and the tape's drag):
//     summary() -> { parts, bars, secs }      the part line in numbers (the strip's "Part line" chip); the bus says
//                                             'takes:parts' with the same whenever it changes
//     dropAt(clientX, clientY, { final, kind: 'riff' }) -> index | null   where a riff dragged there would land on the
//                                             part line, lighting that gap (./parts-line.js)
// The singing sheet's (docs/research/SINGING-SHEET.md §4.2, §4.6; frozen in its stream 0):
//     record(side, { section, punch } = {}) -> { ok, error? }   a take from a count-in, as R does: side 'L' | 'R' | 'V'
//                                             (V: the voice, a voice-only take on the room's Voice track, stream B);
//                                             section: the part (a section id, 'new' for a new part at the end; left
//                                             out: the selected card); punch: { from, to } in song beats, a line punch
//                                             (V only, stream D: the room counts in to `from`, the bars before
//                                             playing under the count, records from `from` and keeps what's sung up
//                                             to `to`: the deck's punch). V waits on the headphones question the
//                                             first time a visit: { ok: true, waiting: 'headphones' }
// Added for the V side (stream B):
//     press('record:V' | 'record:L' | 'record:R')   a take on that side of the selected part (⇧V: Sing over it); in
//                                             review, the take kept first. 'take:phones' / 'take:speakers' answer the
//                                             headphones question (Y or Space / N)
//     asking() -> 'headphones' | null          the headphones question is up, holding a voice take
// The voice side (V, the front room's: docs/research/SINGING-SHEET.md §4.2-§4.5): a voice-only take on the room's
// Voice track over a part's kept guitar (singing set over the guitar first when it's off, in the take's step), on the
// voice device (./voice.js away: the MacBook's mic unless gprefs.voiceInput names another), the input back on the
// guitar's after it, after Esc and after one that didn't go in (./voice.js home; Again keeps the voice device);
// headphones asked before the first one of a visit (gr.overlay 'phones', the take held until yes; skipped when the
// output's name says headphones), the answer kept per output as the kitchen keeps it (the live room's prefs
// outputs); the voice takes already on Voice held quiet while it records (a preview); Keep, Toss, Again and ↑ ↓ (the
// side last recorded, on the stage) as on the guitar's sides; every voice take is kept, several a part
//
// The count-in: the deck's (the engine's count on the audio clock, the song's bars before the part pre-rolling under
// it: "the parts around it play"), with the engine's sticks as its voice when the musician's count-in is on (prefs
// countIn, ⇧K; off: no voice, the bar before as the lead-in, none at the top). ONE count, the deck's: the drummer is
// told, just before it, with R.parts.drummer.countIn({ bars, bpm, from, beat, sounded, counted: true }) (counted: the
// count is already the takes stream's, so the drummer only plays under the take; sounded: true when the engine is
// sounding the sticks, so the drummer shows the count on the riser without a second voice). A drummer that sounds the
// count itself says so with R.parts.drummer.countsAloud === true, and the engine's voice is then 'none'. The drummer's
// jam is stopped first (R.parts.drummer.stop()), and stopped again when the pass is over.
//
// The drums under a take: a part's own (the drummer's beatOps clips) play from the song; where the song has none (a new
// part past the end), the drummer fills the bars from the part's 1 (its jam, kind 'take': jamOps through store.preview,
// never kept, never in History) until the transport stops. With no drummer mounted, the stream previews the room's
// beat itself, released when the take lands.

import { h, css } from '../../dom.js';
import { CSS } from './takes-style.js';
import { say as sayLine } from './takes-lines.js';
import * as PP from './parts-plans.js';
import { createPartLine } from './parts-line.js';
import { createRecView } from './takes-rec.js';
import { createReview } from './takes-review.js';
import { measurePair } from '../../../core/liveroom/tight.js';
import { planPans } from '../../../core/liveroom/double.js';
import { isAcousticRoom, voiceOf, planAcousticVoice } from '../../../core/liveroom/guitar/acoustic.js';
import { voiceTrack, saysHeadphones, VOICE_CH } from './voice-plans.js';
import { beatOps, jamOps, beatOf, grooveOfBeat } from '../../../core/liveroom/guitar/beats.js';
import { countPulse } from '../../../core/liveroom/guitar/guides.js';

const EPS = 1e-6;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// (the songs heard top to bottom in this page's life, by id: Send stays up for them)
const HEARD = new Set();

export function mount(R) {
  css('gr-takes', CSS);
  const { store, L, gr, app } = R;
  const eng = () => app.engine || null;
  const tell = (id, vars) => sayLine(R, id, vars);
  // (the front room: the other side is the double, said so, and the pair sits wide, not hard: core/liveroom/double.js)
  const front = () => isAcousticRoom(store.get());
  const offs = [];
  const err = (e, fallback = 'That didn’t go through.') => ({ ok: false, error: String(e?.message || e?.error || e || fallback) });
  const tapeKept = () => { try { return !!app.input?.tape?.state?.rolling; } catch { return false; } };
  let P = null;          // the pass: the count and the take running
  let gen = 0;
  let hearing = null;    // playback the room started: { until } (a beat it stops at), or null to play on
  let dirty = true;
  let lastSummary = '';
  let lineShape = '';     // the parts' ids, starts and lengths, as the last frame saw them
  let playAt = 0;        // when the room last started playback (the engine starts a beat later)
  let top = null;        // a play from the top: { song, reached } (heard to the end, Send comes up in the header)
  let phones = null;     // the headphones question up: the voice take it holds ({ section, punch })
  let outLabel = '';     // the output's name as the browser lists it ('External Headphones'), for the question

  /* ------------------------------------------------------------------------------------------- the views */
  const line = createPartLine(R, {
    pick: (id) => press(`card:${id}`),
    play: (id) => { L.card = id; return press('play'); },
    remove: (id) => { L.card = id; return press('part:remove'); },
    move: (id, to) => movePart(id, to),
    rename: (id, name) => rename(id, name),
    add: (at) => newPart(at),
    other: () => press('side'),
    key: (id) => press(id),
    sing: () => press('record:V'),
  });
  R.el.drawer.parts.append(line.el);
  const rec = createRecView(R);
  const review = createReview(R, {
    keep: () => press('keep'),
    toss: () => press('toss'),
    again: () => press('again'),
    trim: (which, beat, o) => trim(which, beat, o),
    partEnd: (bars) => partEnd(bars),
    stopHear: () => stopHear(),
  });
  offs.push(store.on('change', () => { dirty = true; }));
  offs.push(R.on('drawer', () => { dirty = true; }));

  /* ------------------------------------------------------------------------------------------- reading the song */
  const lineNow = () => PP.partLine(store.get());
  const sectionOf = (id) => lineNow().parts.find((x) => x.id === id) || null;
  const clipNow = (track, clip) => store.get().tracks.find((t) => t.id === track)?.clips.find((c) => c.id === clip) || null;
  const selected = () => { const id = L.card; return id && id !== 'new' ? sectionOf(id) : null; };
  function beatName(p, id) {
    try { const b = beatOf(p, id); const g = grooveOfBeat(p, b); return g?.name || (b === 'house/guide' ? 'The guide beat' : String(b).split('/').pop()); } catch { return 'The guide beat'; }
  }
  function drumsUnder(p, a, b) {
    const id = PP.partLine(p).roles.drums;
    const t = id ? p.tracks.find((x) => x.id === id) : null;
    return !!t && t.clips.some((c) => c.start < b - EPS && c.start + c.length > a + EPS);
  }
  // (the monitor plays through the side a take records: the room's monitorVia resolver reads gr.monitorSide, ./index.js)
  function monitor(track) { gr.monitorSide = track && track !== lineNow().roles.guitarL ? track : null; try { R.remonitor?.(); } catch (e) { console.error('takes: the monitor', e); } }
  const monitorHome = () => monitor(null);
  function relabel(txn, label, reason) {
    const last = store.history.at(-1);
    if (last && last.id === txn) { if (label) last.label = label; if (reason) last.reason = reason; }
  }
  const txnId = (t) => (typeof t === 'string' ? t : t?.id || null);
  // (the voice sung over a guitar take follows it: its mute, trim and tail, in the same step; ./voice.js)
  const follow = (ops) => (R.voice?.follow ? R.voice.follow(ops) : ops);

  /* ------------------------------------------------------------------------------------------- playing back */
  function playFrom(beat, { until = null } = {}) {
    const e = eng();
    if (!e) return { ok: false, error: 'No engine here.' };
    if (R.busy()) return { ok: false, error: 'A take is running.' };
    try { R.parts.drummer?.stop?.(); } catch (x) { console.error('takes: the drummer', x); }
    try { if (e.playing) e.stop(); e.play(Math.max(0, beat)); } catch (x) { return err(x); }
    L.run = 'play';
    playAt = performance.now();
    hearing = until != null ? { until } : null;
    top = beat <= EPS && until == null ? { song: songId(), reached: 0 } : null;
    return { ok: true };
  }
  // Send (the live room's, in the header: ui/liveroom/index.js .lr-send, the send screen): up once the song has been
  // heard from the top to its end, in this page's life, as the stage had it (§3.14); never while a take runs
  const songId = () => { const p = store.get(); return String(p?.meta?.id || p?.id || 'song'); };
  const sendBtn = () => R.el.root.closest('.lr')?.querySelector('.lr-send') || null;
  function showSend() {
    const b = sendBtn();
    if (!b) return;
    const on = HEARD.has(songId()) && !R.busy() && lineNow().parts.length > 0;
    if (b.hidden === on) b.hidden = !on;
  }
  function stopPlay() {
    const e = eng();
    top = null;
    try { if (e?.playing) e.stop(); } catch { /* fine */ }
    if (L.run === 'play') L.run = 'idle';
    hearing = null;
    if (gr.take) gr.take.hear = null;
    return { ok: true };
  }
  function stopHear() { if (gr.take?.hear || (L.run === 'play' && gr.take)) stopPlay(); }

  /* ------------------------------------------------------------------------------------------- a take */
  function record(side = 'L', target = undefined, { punch = null } = {}) {
    if (P || R.busy()) return { ok: false, error: 'A take is already going.' };
    if (side === 'V') return recordV(target, punch);
    if (gr.take) closeReview();
    stopPlay();
    const p = store.get(), ln = PP.partLine(p);
    const tgt = target === undefined ? L.card : target;
    const sec = tgt && tgt !== 'new' ? ln.parts.find((x) => x.id === tgt) || null : null;
    if (side === 'R' && (!sec || !sec.takes.L.length)) { tell('gtake.side', { front: front() }); return { ok: false, error: 'Play the part on the left first.' }; }
    const track = ln.roles[side === 'R' ? 'guitarR' : 'guitarL'];
    if (!track) return { ok: false, error: 'There’s no guitar track in this room.' };
    return begin({ side, sec, track, ln });
  }
  // the pass, counted in: the drums told, the recording view up, the input opened (a guitar's, or the voice's)
  function begin({ side, sec, track, ln, join = null, punch = null }) {
    const bpb = ln.bpb, bpm = ln.tempo || 120;
    const from = punch ? punch.from : sec ? sec.start : ln.end;
    const countOn = R.gprefs.get().countIn !== false;
    const bars = countOn ? (bpm >= 160 ? 2 : 1) : from > EPS ? 1 : 0;
    const i = sec ? ln.parts.indexOf(sec) : ln.parts.length;
    const P0 = {
      gen: ++gen, side, section: sec?.id || null, name: sec ? sec.name : ln.next, n: (sec ? PP.takesIn(store.get(), { section: sec.id, side }).length : 0) + 1,
      from, tailFrom: punch ? null : sec ? sec.start + sec.length : null, bars: sec ? sec.bars : null, count: countOn ? bars * bpb : 0, preBars: bars, pulse: countPulse(store.get()),
      bpb, bpm, prev: ln.parts[i - 1]?.name || null, countOn, front: front(), track, preview: null, landed: false, stopping: false, tossing: false, started: false, idleAt: null,
      join, punch, hold: null, again: false,
    };
    P = P0;
    try { R.parts.drummer?.stop?.(); } catch (e) { console.error('takes: the drummer', e); }
    L.run = 'count';
    L.side = side;
    if (sec) L.card = sec.id;
    if (side === 'R') monitor(track);
    rec.show(P0);
    go(P0);
    return { ok: true };
  }

  /* ------------------------------------------------------------------------------------------- a voice take (V) */
  // The front room's third side (docs/research/SINGING-SHEET.md §4.2-§4.4): a voice-only take on the room's Voice track,
  // over the kept guitar of a part that's there. Singing off, the first one sets it over the guitar (a step by you the
  // take joins: ⌘Z or Toss takes out both). Headphones first, once a visit: the take waits for yes. The input reopens on
  // the voice device for the take (the MacBook's mic unless gprefs.voiceInput names another; ./voice-plans.js
  // voiceDeviceOf) and goes back to the guitar's after it, after Esc and after a take that didn't go in. The voice takes
  // already in the part are held quiet while it records (a preview, never the song).
  function recordV(target, punch = null) {
    if (!front()) { tell('gtake.vhere'); return { ok: false, error: 'Voice takes are the front room’s.' }; }
    const p0 = store.get(), ln0 = PP.partLine(p0);
    const tgt = target === undefined ? L.card : target;
    const sec0 = tgt && tgt !== 'new' ? ln0.parts.find((x) => x.id === tgt) || null : null;
    if (!sec0 || !sec0.takes.L.length) { tell('gtake.vpart'); return { ok: false, error: 'Pick a part with a guitar take first.' }; }
    const pn = punch && Number.isFinite(+punch.from) && Number.isFinite(+punch.to) && +punch.to > +punch.from ? { from: +punch.from, to: +punch.to } : null;
    if (!phonesOn()) { if (gr.take) closeReview(); stopPlay(); askPhones({ section: sec0.id, punch: pn }); return { ok: true, waiting: 'headphones' }; }
    if (gr.take) closeReview();
    stopPlay();
    // singing off (or its track gone): over the guitar, a step by you the take's commit joins
    let join = null;
    if (!voiceTrack(store.get()) || voiceOf(store.get()) === 'none') {
      const pl = planAcousticVoice(store.get(), 'over');
      if (pl.error) { R.say(pl.error); return { ok: false, error: pl.error }; }
      if (pl.ops.length) {
        const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
        if (!r.ok) return { ok: false, error: String(r.error) };
        join = txnId(r.txn);
        if (pl.say) R.say(pl.say);
      }
    }
    const track = voiceTrack(store.get());
    if (!track) { tell('gtake.vhere'); return { ok: false, error: 'There’s no Voice track in this room.' }; }
    const ln = PP.partLine(store.get()), sec = ln.parts.find((x) => x.id === sec0.id) || null;
    if (!sec) return { ok: false, error: 'That part isn’t there any more.' };
    return begin({ side: 'V', sec, track, ln, join, punch: pn });
  }
  // the headphones: the output's own name says so (the MacBook's jack lists as External Headphones), or yes this visit
  const phonesOn = () => !!gr.said['phones.yes'] || saysHeadphones(outLabel);
  const sinkKey = () => { const sink = app.engine?.ctx?.sinkId; return String((typeof sink === 'string' && sink) || 'default'); };
  async function readOut() {
    try {
      const id = sinkKey();
      const all = (await navigator.mediaDevices?.enumerateDevices?.()) || [];
      outLabel = all.find((d) => d.kind === 'audiooutput' && d.deviceId === id)?.label || '';
    } catch { outLabel = ''; }
  }
  readOut();
  const onDevices = () => { readOut(); };
  try { navigator.mediaDevices?.addEventListener?.('devicechange', onDevices); offs.push(() => navigator.mediaDevices?.removeEventListener?.('devicechange', onDevices)); } catch { /* no devices here */ }
  const phonesEl = R.sheet('phones');
  phonesEl.setAttribute('role', 'dialog');
  phonesEl.setAttribute('aria-label', 'Headphones');
  function askPhones(hold) {
    phones = hold;
    const btn = (label, k, id, go) => h('button.grt-b' + (go ? '.grt-go' : ''), { type: 'button', onclick: () => press(id) }, label, h('kbd.grt-k', k));
    phonesEl.replaceChildren(h('div.grt-rv-h', h('h2', 'Headphones on?')), h('p', 'On speakers the guitar gets into the mic. A voice take needs headphones; the answer holds for this visit.'),
      h('div.grt-rv-f', btn('Yes, headphones', 'Y', 'take:phones', true), btn('No, speakers', 'N', 'take:speakers', false)));
    // (where the review sits: the drawer down, the question over the board)
    R.drawer(false);
    R.overlay('phones');
    tell('gtake.phones');
  }
  function closePhones({ drawer = true } = {}) {
    const was = !!phones;
    phones = null;
    if (gr.overlay === 'phones') R.overlay(null);
    phonesEl.replaceChildren();
    if (was && drawer) R.drawer(true);
  }
  function answerPhones(yes) {
    const hold = phones;
    if (!hold) return { ok: false, error: 'Nothing’s waiting on the headphones.' };
    closePhones({ drawer: !yes });
    try { R.lr?.prefs?.set?.({ outputs: { [sinkKey()]: yes ? 'headphones' : 'speakers' } }); } catch (e) { console.error('takes: the headphones answer', e); }
    if (!yes) { tell('gtake.speakers'); return { ok: true }; }
    gr.said['phones.yes'] = true;
    return recordV(hold.section, hold.punch);
  }
  // the voice device for this take, the guitar's input remembered once (an Again keeps it), and put back (./voice.js)
  const goHome = () => R.voice?.home?.();
  async function go(pass) {
    const a = app.input?.audio;
    if (pass.side === 'V') {
      // the voice device for the take (./voice-plans.js voiceDeviceOf), said once a visit for each device
      const v = R.voice?.away ? await R.voice.away({ still: () => P === pass }) : { ok: false, line: 'gtake.input' };
      // (called off meanwhile: done() sent the input home. Asked again here, it would come after the next take's away)
      if (P !== pass) return;
      if (!v.ok) { done(pass); monitorHome(); tell(v.line); return; }
      const said = `vdevice:${v.dev.id}:${v.dev.channel || 1}`;
      if (!gr.said[said]) { gr.said[said] = true; tell('gtake.vdevice', { label: v.dev.label, ch: v.dev.kind === 'interface' ? v.dev.channel || VOICE_CH : null }); }
      // the voice takes already on Voice held quiet while this one records: a preview, released when the pass is over
      const vt = store.get().tracks.find((t) => t.id === pass.track);
      if (vt?.clips?.some((c) => c.kind === 'audio')) { const h0 = store.preview([{ type: 'track.set', track: vt.id, patch: { mute: true } }], { by: 'overdub' }); pass.hold = h0.ok ? h0 : null; }
    } else {
      // (R before plugging in: the input every opener picks, and the channel that moves on the first strum, input/audioin.js)
      // (a voice take's mic still open, the guitar's input on its way back: the guitar's first)
      if (R.voice?.isAway?.()) { await R.voice.settled(); if (P !== pass) return; }
      if (a && !a.state?.open) { try { await (a.openBest ? a.openBest({ role: 'instrument', capture: true }) : a.ensureOpen?.()); } catch { /* said below */ } }
      if (P !== pass) return;
      if (!a?.state?.open) { done(pass); monitorHome(); tell('gtake.input'); return; }
      // the voice on: the input split for this take, the mic to Voice and the guitar to this side (./voice.js)
      if (R.voice?.on?.()) {
        try { await R.voice.arm(pass.track); } catch (e) { console.error('takes: the voice', e); }
        if (P !== pass) return;
      }
    }
    const drummer = R.parts.drummer;
    const loud = pass.countOn && !(drummer && drummer.countsAloud === true);
    // the drums under the take where the song has none (a new part past the end): the drummer's, told before the count
    // so its first bars are in the song before the transport starts (one count: the deck's, below); with no drummer,
    // the room's beat previewed here, heard and never kept
    try {
      const p = store.get(), beat = beatOf(p, pass.section);
      if (drummer?.countIn) {
        pass.drummer = true;
        Promise.resolve(drummer.countIn({ bars: pass.preBars, bpm: pass.bpm, from: pass.from, beat, sounded: loud, counted: true })).catch((e) => console.error('takes: the drummer under the take', e));
      } else {
        const to = pass.tailFrom ?? pass.from + 64 * pass.bpb;
        if (!drumsUnder(p, pass.from, to)) {
          const j = jamOps(p, { beat, from: pass.from, bars: Math.ceil((to - pass.from) / pass.bpb) + 16 });
          if (j?.ops?.length) pass.preview = store.preview(j.ops, { by: 'overdub' });
        }
      }
    } catch (e) { console.error('takes: the drums under the take', e); }
    let cnt, tk;
    try {
      cnt = R.deck.countIn({ from: pass.from, bars: pass.preBars, voice: loud ? 'sticks' : 'none', preroll: true, pulse: countPulse(store.get()) });
      tk = R.deck.take({ track: pass.track, from: pass.from, tailFrom: pass.tailFrom, anyChannel: true, ...(pass.join ? { join: pass.join } : {}), ...(pass.punch ? { punch: pass.punch } : {}) });
    } catch (e) { failed(pass, e); return; }
    Promise.resolve(cnt).then((c) => {
      if (P !== pass) return;
      if (c && c.ok === false) failed(pass, c);
    }, (e) => failed(pass, e));
    Promise.resolve(tk).then((r) => { if (P === pass && r && r.ok === false) failed(pass, r); }, (e) => failed(pass, e));
  }
  // the pass is over, whatever happened: the drums it heard out, the view down, the run idle
  function done(pass) {
    if (P === pass) P = null;
    if (pass.preview) { try { pass.preview.release(); } catch { /* gone */ } pass.preview = null; }
    if (pass.hold) { try { pass.hold.release(); } catch { /* gone */ } pass.hold = null; }
    // (a voice take's input back to the guitar's: after it, after Esc, after one that didn't go in; an Again keeps it)
    if (pass.side === 'V' && !pass.again) goHome();
    if (pass.drummer) { pass.drummer = false; try { R.parts.drummer?.stop?.(); } catch (e) { console.error('takes: the drummer', e); } }
    rec.hide();
    if (L.run === 'count' || L.run === 'take') L.run = 'idle';
  }
  function failed(pass, r) {
    if (P !== pass) return;
    done(pass);
    monitorHome();
    const msg = r?.error || (r instanceof Error ? r.message : '');
    if (msg && msg !== 'stopped') R.say(msg);
  }
  async function stopTake() {
    const pass = P;
    if (!pass || pass.stopping || pass.tossing) return { ok: true };
    pass.stopping = true;
    let r;
    try { r = await R.deck.stop({ at: 'now', keep: 'song' }); } catch (e) { failed(pass, e); return err(e); }
    landed(pass, r);
    return { ok: true };
  }
  function tossRec({ after = null, quiet = false } = {}) {
    const pass = P;
    if (!pass) return { ok: false };
    if (pass.tossing) return { ok: true };
    pass.tossing = true;
    pass.landed = true;
    Promise.resolve(R.deck.stop({ at: 'now', keep: 'capture' })).catch(() => null).then((r) => {
      done(pass);
      if (!after) monitorHome();
      if (!quiet) tell(r?.cancelled ? 'gtake.stopped' : 'gtake.esc', { tape: tapeKept() });
      if (after) after();
    });
    return { ok: true };
  }
  // the deck's commit, as the stream reads it: { txn, track, clip } | null
  function commitOf(r) {
    if (!isObj(r) || r.ok === false || !r.txn || !isObj(r.take) || !r.take.clip) return null;
    return { txn: txnId(r.txn), track: r.take.track, clip: r.take.clip };
  }
  // (a take that ended by itself: a hidden tab, the tempo moving; the deck says so)
  offs.push(R.deck.on?.('take', (r) => { if (P && !P.stopping && !P.tossing && commitOf(r)) landed(P, r); }) || (() => {}));
  offs.push(R.deck.on?.('empty', (r) => { if (P && !P.stopping && !P.tossing) landed(P, r); }) || (() => {}));

  function landed(pass, r) {
    if (pass.landed) return;
    pass.landed = true;
    done(pass);
    const c = commitOf(r);
    if (!c) {
      monitorHome();
      if (r?.cancelled) tell('gtake.stopped');
      else if (r?.kept === 'capture') tell('gtake.esc', { tape: tapeKept() });
      else if (r?.empty) tell('gtake.none');
      else if (r?.error) R.say(r.error);
      return;
    }
    // (the other side is the guitar alone: what the split put on Voice goes back out, in the take's step)
    if (pass.side === 'R' && R.voice?.drop) {
      try { const d = R.voice.drop(c.txn); if (d.length) { const j = store.dispatch(d, { by: 'you', join: c.txn }); if (!j.ok) console.error('takes: the other side’s voice', j.error); } } catch (e) { console.error('takes: the other side’s voice', e); }
    }
    const plan = PP.planTakeIn(store.get(), { track: c.track, clip: c.clip, from: pass.from, section: pass.section, name: pass.name });
    if (plan.error) { console.error('takes: the take’s part', plan.error); monitorHome(); return; }
    if (plan.ops.length) {
      const j = store.dispatch(follow(plan.ops), { by: 'you', join: c.txn, label: plan.label, reason: plan.reason });
      if (!j.ok) console.error('takes: the take’s part', j.error);
    } else relabel(c.txn, plan.label, plan.reason);
    if (plan.isNew) {
      try { const b = beatOps(store.get(), { section: plan.section }); if (b?.ops?.length) { const j = store.dispatch(b.ops, { by: 'you', join: c.txn }); if (!j.ok) console.error('takes: the part’s drums', j.error); } } catch (e) { console.error('takes: the part’s drums', e); }
    }
    if (pass.side === 'R') {
      try { const pp = planPans(store.get()); if (pp?.ops?.length) store.dispatch(pp.ops, { by: 'you', join: c.txn }); } catch (e) { console.error('takes: the sides’ pans', e); }
    }
    relabel(c.txn, plan.label, plan.reason);
    L.card = plan.section;
    const clip = clipNow(c.track, c.clip);
    // (the voice recorded with it, when the room's voice is on: the same take, its voice clip; a voice take has none)
    const voice = pass.side === 'V' ? null : R.voice?.partner?.(c.track, c.clip) || null;
    // (punch: a line sung again, its { from, to }: the review says what it covered, and its Again sings the line again)
    gr.take = { section: plan.section, side: pass.side, track: c.track, clip: c.clip, txn: c.txn, isNew: plan.isNew, take: plan.take, recEnd: clip ? clip.start + clip.length : null, landed: performance.now(), hear: null, pairWords: null, voice, punch: pass.side === 'V' && pass.punch ? { ...pass.punch } : null };
    R.drawer(false);
    R.overlay('review');
    review.render();
    R.emit('takes:landed', { section: plan.section, side: pass.side, track: c.track, clip: c.clip, txn: c.txn, isNew: plan.isNew, take: plan.take, voice });
    const sec = sectionOf(plan.section);
    const ln = lineNow(), nx = ln.parts[ln.parts.findIndex((x) => x.id === plan.section) + 1] || null;
    const bpb = ln.bpb;
    const ring = clip && sec ? Math.max(0, clip.start + clip.length - (sec.start + sec.length)) / bpb : 0;
    if (pass.side === 'R') pair(gr.take);
    else if (pass.side === 'V') {
      const g = PP.takeGroups(store.get(), { section: plan.section, side: 'L' }), gi = PP.playingTake(g);
      const secs = clip ? Math.max(0, Math.round(((clip.length - (Number(clip.tail) > 0 ? Number(clip.tail) : 0)) * 60) / (ln.tempo || 120))) : 0;
      tell('gtake.vin', { part: sec?.name || plan.label, take: plan.take, time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, guitar: gi >= 0 && g.length > 1 ? gi + 1 : null });
    } else if (plan.isNew) tell('gtake.newin', { part: sec?.name || plan.label, bars: sec ? sec.bars : 1, ring, voice: !!voice });
    else if (clip && sec && clip.start + clip.length < sec.start + sec.length - 1e-3) tell('gtake.short', { take: plan.take, stopped: Math.max(1, Math.floor((clip.start + clip.length - sec.start) / bpb) + 1), bars: sec.bars, voice: !!voice });
    else tell('gtake.in', { take: plan.take, bars: sec?.bars || 1, ring, next: nx?.name || null, voice: !!voice });
    hear();
  }
  // the other side is in: how tightly it sits on the left, bar by bar (core/liveroom/tight.js measurePair, the tight-pair
  // measure), said in the take's own line (gtake.pair: the review's question, Keep it?, not lines/double.js's punch-in
  // offer, which the guitar room doesn't have); with too little to measure, that it's in
  async function pair(T) {
    let said = false;
    try {
      const sec = sectionOf(T.section);
      const left = sec ? PP.takesIn(store.get(), { section: sec.id, side: 'L' }).find((x) => !x.mute) : null;
      const right = clipNow(T.track, T.clip);
      if (sec && left && right) {
        const di = async (c) => {
          const buf = eng()?.assets?.peek?.(c.asset) || (await eng()?.assets?.get?.(c.asset));
          if (!buf?.getChannelData) return null;
          const data = buf.getChannelData(0), sr = buf.sampleRate, spb = 60 / (store.get().tempo || 120);
          const at = Math.max(0, Math.round(((+c.offset || 0) + (sec.start - c.start) * spb) * sr));
          return { di: data.subarray(at), sr };
        };
        const [a, b] = [await di(left), await di(right)];
        if (gr.take !== T) return;
        if (a && b && a.sr === b.sr) {
          // (bars in the song's meter: the front room's 3/4 counts them in threes; the blues bar's attacks sit on
          // triplets)
          const bpb = lineNow().bpb, fr = front(), place = store.get().room?.place || 'metal';
          const m = measurePair(a.di, b.di, { sr: a.sr, tempo: store.get().tempo, start: 0, bars: Math.round(sec.length / bpb), grid: place === 'bluesbar' ? 3 : 4, place, bpb });
          if (gr.take !== T) return;
          if (m?.verdict) {
            const ms = m.verdict === 'bar' ? m.worst?.ms ?? m.median : m.median;
            tell('gtake.pair', { verdict: m.verdict, ms, bar: m.verdict === 'bar' ? m.worst?.bar : m.from, dir: m.worst?.dir, front: fr });
            said = true;
            const mm = Math.round(Math.abs(m.median ?? 0));
            const left = fr ? 'Guitar L' : 'your left', leftTake = fr ? 'Guitar L' : 'your left take';
            T.pairWords = m.verdict === 'bar' && m.worst ? `Bar ${m.worst.bar} runs ${m.worst.dir === 'early' ? 'early' : 'late'} against ${left}, about ${Math.max(5, Math.round(Math.abs(m.worst.ms) / 5) * 5)} ms.`
              : m.verdict === 'loose' ? `It wanders off ${left} from bar ${m.from || 1}.` : `Within ${Math.max(1, mm)} ms of ${leftTake}, on the median.`;
            review.render();
          }
        }
      }
    } catch (e) { console.error('takes: measuring the pair', e); }
    if (!said && gr.take === T) tell('gtake.pair', { verdict: null, front: front() });
  }
  // hear what you just played: the part from its 1 to the take's out, once (any press stops it)
  function hear() {
    const T = gr.take;
    if (!T) return { ok: false };
    if (T.hear) { stopPlay(); return { ok: true }; }
    const sec = sectionOf(T.section), c = clipNow(T.track, T.clip);
    if (!sec || !c) return { ok: false };
    const r = playFrom(sec.start, { until: c.start + c.length + 0.25 });
    if (r.ok) T.hear = { until: c.start + c.length + 0.25 };
    return r;
  }

  /* ------------------------------------------------------------------------------------------- review */
  function closeReview() {
    if (gr.overlay === 'review') R.overlay(null);
    gr.take = null;
  }
  function keep() {
    const T = gr.take;
    if (!T) return { ok: false, error: 'No take to keep.' };
    stopHear();
    closeReview();
    monitorHome();
    R.drawer(true);
    dirty = true;
    const sec = sectionOf(T.section);
    if (!sec) return { ok: true };
    if (T.side === 'V') {
      // (the fifth voice take of a part: the comp's offer, once; it blocks nothing)
      const n = PP.takesIn(store.get(), { section: sec.id, side: 'V' }).length, five = `vfive:${sec.id}`;
      if (n === 5 && !gr.said[five]) { gr.said[five] = true; tell('gtake.vfive', { part: sec.name }); } else tell('gtake.vkept', { part: sec.name, n });
    } else if (T.side === 'R') {
      // (the front room says where the pair sits: Guitar R's pan, L its mirror, as the inspector shows them)
      const Rt = store.get().tracks.find((t) => t.id === T.track);
      if (front()) tell('gtake.doubled', { part: sec.name, wide: Math.round(Math.abs(Rt?.pan ?? 1) * 100) });
      else tell('gtake.keptR', { part: sec.name });
      // both sides, wide: the part from its 1 to the end of its ring
      const c = clipNow(T.track, T.clip);
      playFrom(sec.start, { until: Math.max(sec.start + sec.length, c ? c.start + c.length : 0) + 0.25 });
    } else {
      const n = PP.takesIn(store.get(), { section: sec.id, side: 'L' }).length;
      // (the front room offers the double, one press: D, or the part line's button; a part doubled already keeps it)
      if (front()) tell('gtake.double', { part: sec.name, n, doubled: PP.takesIn(store.get(), { section: sec.id, side: 'R' }).length > 0 });
      else tell('gtake.kept', { part: sec.name, n });
    }
    return { ok: true };
  }
  function tossTake({ quiet = false } = {}) {
    const T = gr.take;
    if (!T) return { ok: false, error: 'No take to toss.' };
    stopHear();
    closeReview();
    const u = store.undo({ id: T.txn, redo: false });
    monitorHome();
    dirty = true;
    if (!u.ok) { R.say('That take is under later changes now, so it stays. ⌘Z takes them back first.'); return { ok: false, error: u.error }; }
    if (T.isNew) L.card = lineNow().parts.at(-1)?.id || 'new';
    if (!quiet) tell(T.side === 'V' ? 'gtake.vtossed' : 'gtake.tossed', { take: T.take, tape: tapeKept(), voice: !!T.voice });
    return { ok: true };
  }
  function trim(which, beat, { free = false } = {}) {
    const T = gr.take;
    if (!T) return { ok: false };
    const op = { type: 'clip.trim', track: T.track, clip: T.clip, [which === 'in' ? 'start' : 'end']: beat };
    if (!free) op.snap = 'beat';
    const r = store.dispatch(follow([op]), { by: 'you', join: T.txn });
    if (!r.ok) { R.say(String(r.error || 'That trim didn’t go through.')); review.render(); return r; }
    if (which === 'out') {
      const c = clipNow(T.track, T.clip), sec = sectionOf(T.section);
      if (c && sec) tell('gtake.trim', { ring: Math.max(0, c.start + c.length - (sec.start + sec.length)) / lineNow().bpb });
    }
    review.render();
    return { ok: true };
  }
  function partEnd(bars) {
    const T = gr.take;
    if (!T || !T.isNew) return { ok: false };
    const pl = PP.planPartEnd(store.get(), { section: T.section, track: T.track, clip: T.clip, bars });
    if (!pl.ops.length) { review.render(); return { ok: true }; }
    const r = store.dispatch(follow(pl.ops), { by: 'you', join: T.txn });
    if (!r.ok) { R.say(String(r.error)); return r; }
    try { const b = beatOps(store.get(), { section: T.section }); if (b?.ops?.length) store.dispatch(b.ops, { by: 'you', join: T.txn }); } catch (e) { console.error('takes: the part’s drums', e); }
    const sec = sectionOf(T.section);
    if (sec) tell('gtake.partlen', { part: sec.name, bars: sec.bars });
    review.render();
    return { ok: true };
  }
  function pick(dir) {
    const T = gr.take;
    const section = T ? T.section : selected()?.id || null;
    if (!section) return { ok: false, error: 'Pick a part first.' };
    // (on the stage, ↑ ↓ pick the side last recorded in the front room: the voice's after a voice take, else Guitar L's)
    const side = T ? T.side : L.side === 'V' && front() ? 'V' : 'L';
    const pl = PP.planPick(store.get(), { section, side, dir });
    const sec = sectionOf(section);
    if (!pl.ops.length) {
      if (pl.edge === 'one') tell('gtake.one', { part: sec?.name || 'That part' });
      else if (pl.edge) tell('gtake.edge', { part: sec?.name || 'That part', take: pl.take });
      return { ok: false, error: 'No other take that way.' };
    }
    const r = store.dispatch(follow(pl.ops), { by: 'you', label: pl.label, reason: pl.reason, ...(T ? { join: T.txn } : {}) });
    if (!r.ok) return r;
    tell(side === 'V' ? 'gtake.vpick' : 'gtake.pick', { part: sec?.name || 'It', take: pl.take });
    if (T) review.render();
    return { ok: true };
  }

  /* ------------------------------------------------------------------------------------------- the part line */
  const refuse = () => (R.busy() ? { ok: false, error: 'A take is running.' } : gr.take ? { ok: false, error: 'Keep or toss the take first.' } : null);
  function step(pl, { by = 'you' } = {}) {
    if (!pl?.ops?.length) return { ok: false, error: pl?.error || 'Nothing to change there.' };
    const r = store.dispatch(pl.ops, { by, label: pl.label, reason: pl.reason });
    dirty = true;
    return r.ok ? { ok: true, txn: r.txn } : { ok: false, error: r.error };
  }
  function newPart(at) {
    const no = refuse();
    if (no) return no;
    const pl = PP.planNewPart(store.get(), { at });
    const r = step(pl);
    if (!r.ok) return r;
    try { const b = beatOps(store.get(), { section: pl.section }); if (b?.ops?.length) store.dispatch(b.ops, { by: 'you', join: txnId(r.txn) }); } catch (e) { console.error('takes: the part’s drums', e); }
    L.card = pl.section;
    R.drawer(true);
    const ln = lineNow(), i = ln.parts.findIndex((x) => x.id === pl.section);
    tell('gpart.added', { part: ln.parts[i]?.name || 'a part', bars: pl.length / ln.bpb, where: PP.whereWords(ln, i) });
    return { ok: true };
  }
  function movePart(id, to) {
    const no = refuse();
    if (no) return no;
    const pl = PP.planMovePart(store.get(), { section: id, to });
    if (!pl.ops.length) return { ok: false, error: 'It’s already there.' };
    const r = step(pl);
    if (!r.ok) return r;
    L.card = id;
    const sec = sectionOf(id);
    tell('gpart.moved', { part: sec?.name || 'It', where: pl.where });
    return { ok: true };
  }
  function rename(id, name) {
    const sec = sectionOf(id);
    if (!sec || !name || name === sec.name) return { ok: false };
    const r = store.dispatch({ type: 'section.set', section: id, patch: { name: String(name).slice(0, 40) } }, { by: 'you', label: `Named it ${name}`, reason: `room:name:${id}` });
    dirty = true;
    if (r.ok) tell('gpart.named', { part: name });
    return r.ok ? { ok: true } : r;
  }
  function selectCard(which) {
    const ln = lineNow(), ps = ln.parts;
    const i = ps.findIndex((x) => x.id === L.card);
    let next = null;
    if (which === 'new') next = 'new';
    else if (which === 'prev') next = L.card === 'new' ? ps.at(-1)?.id || 'new' : ps[Math.max(0, i < 0 ? 0 : i - 1)]?.id || 'new';
    else if (which === 'next') next = i < 0 ? (L.card === 'new' ? 'new' : ps[0]?.id || 'new') : ps[i + 1]?.id || 'new';
    else if (which === 'first') next = ps[0]?.id || 'new';
    else if (which === 'last') next = ps.at(-1)?.id || 'new';
    else next = ps.some((x) => x.id === which) ? which : null;
    if (!next) return { ok: false, error: 'There’s no part like that.' };
    L.card = next;
    R.drawer(true);
    dirty = true;
    return { ok: true };
  }

  /* ------------------------------------------------------------------------------------------- press */
  const rec0 = () => !!P;
  function press(id) {
    const s = String(id || '');
    // (playing back after a take: any press stops it first, then does what it does)
    if (gr.take?.hear && s !== 'hear' && s !== 'stop') stopHear();
    if (s.startsWith('card:')) return selectCard(s.slice(5));
    // a take on a named side: 'record:V' (⇧V, Sing over it: a voice take over the selected part's kept guitar),
    // 'record:L', 'record:R'; in review, the take kept first (as D does)
    if (s.startsWith('record:')) {
      const side = s.slice(7);
      if (!['L', 'R', 'V'].includes(side)) return { ok: false, error: 'A side is L, R or V.' };
      if (rec0()) return { ok: false, error: 'A take is running.' };
      const T = gr.take;
      if (T) { const section = T.section; keep(); return record(side, section); }
      return record(side, side === 'L' ? undefined : selected()?.id || null);
    }
    if (s === 'take:phones') return answerPhones(true);
    if (s === 'take:speakers') return answerPhones(false);
    switch (s) {
      case 'record':
        if (rec0()) return press('again');
        if (gr.take) return press('again');
        return record('L');
      case 'again': {
        if (rec0()) {
          const pass = P;
          tell('gtake.again');
          // (a voice take again: the voice device stays open for the next one)
          if (pass.side === 'V') pass.again = true;
          return tossRec({ quiet: true, after: () => record(pass.side, pass.section || 'new', { punch: pass.punch }) });
        }
        const T = gr.take;
        if (T) {
          const target = T.isNew ? 'new' : T.section;
          tossTake({ quiet: true });
          return record(T.side, target, T.punch ? { punch: T.punch } : {});
        }
        return record('L');
      }
      case 'stop':
        if (rec0()) { stopTake(); return { ok: true }; }
        if (L.run === 'play' || eng()?.playing) return stopPlay();
        return { ok: false, error: 'Nothing’s playing.' };
      case 'toss':
        if (rec0()) return tossRec();
        return tossTake();
      case 'keep': return keep();
      case 'hear':
        if (gr.take) return hear();
        if (L.run === 'play') return stopPlay();
        return press('play');
      case 'side': {
        const T = gr.take;
        if (T) {
          if (T.side === 'R') return { ok: false, error: 'This is the other side already.' };
          const section = T.section;
          keep();
          return record('R', section);
        }
        if (rec0()) return { ok: false, error: 'A take is running.' };
        return record('R', selected()?.id || null);
      }
      case 'home': {
        if (rec0()) return { ok: false, error: 'A take is running.' };
        if (!lineNow().parts.length) { tell('gpart.empty'); return { ok: false, error: 'The part line’s empty.' }; }
        if (L.run === 'play') stopPlay();
        const r = playFrom(0);
        if (r.ok) tell('gpart.top');
        return r;
      }
      case 'play': {
        if (rec0()) return { ok: false, error: 'A take is running.' };
        // (from the selected part every time, playing or not, as Home is from the top: Space is what stops)
        if (L.run === 'play') stopPlay();
        const sec = selected();
        if (!lineNow().parts.length) { tell('gpart.empty'); return { ok: false, error: 'The part line’s empty.' }; }
        const r = playFrom(sec ? sec.start : 0);
        if (r.ok) tell(sec ? 'gpart.from' : 'gpart.top', { part: sec?.name });
        return r;
      }
      case 'take:up': return pick(-1);
      case 'take:down': return pick(1);
      case 'part:new': case 'part:before': {
        const ln = lineNow(), i = ln.parts.findIndex((x) => x.id === L.card);
        return newPart(s === 'part:before' ? Math.max(0, i) : i < 0 ? ln.parts.length : i + 1);
      }
      case 'part:remove': {
        const no = refuse();
        if (no) return no;
        const sec = selected();
        if (!sec) return { ok: false, error: 'Pick a part first.' };
        const ln = lineNow(), i = ln.parts.findIndex((x) => x.id === sec.id);
        const r = step(PP.planRemovePart(store.get(), { section: sec.id }));
        if (!r.ok) return r;
        const after = lineNow().parts;
        L.card = after[Math.min(i, after.length - 1)]?.id || 'new';
        tell('gpart.removed', { part: sec.name, n: after.length });
        return { ok: true };
      }
      case 'part:left': case 'part:right': {
        const sec = selected();
        if (!sec) return { ok: false, error: 'Pick a part first.' };
        const ln = lineNow(), i = ln.parts.findIndex((x) => x.id === sec.id);
        if (s === 'part:left' && i === 0) { tell('gpart.first'); return { ok: false, error: 'It’s the first part.' }; }
        if (s === 'part:right' && i === ln.parts.length - 1) { tell('gpart.last'); return { ok: false, error: 'It’s the last part.' }; }
        return movePart(sec.id, s === 'part:left' ? i - 1 : i + 2);
      }
      default: return false;
    }
  }

  /* ------------------------------------------------------------------------------------------- a riff onto the line */
  async function place(riff, { at = null } = {}) {
    const no = refuse();
    if (no) return no;
    if (!riff) return { ok: false, error: 'No riff to put there.' };
    let into = riff;
    if (!isObj(riff.clip)) {
      const db = await import('../riffs-db.js');
      into = await db.intoSong(riff.id || riff, { project: store.get() });
      if (!into?.ok) return { ok: false, error: into?.error || 'That riff isn’t here.' };
    }
    const p = store.get(), ln = PP.partLine(p);
    const track = ln.roles.guitarL;
    if (!track) return { ok: false, error: 'There’s no guitar track in this room.' };
    // (a section id: before that part; one that isn't there any more: at the end)
    const k = typeof at === 'string' ? ln.parts.findIndex((x) => x.id === at) : -1;
    const idx = typeof at === 'string' ? (k < 0 ? null : k) : at;
    const pl = PP.planRiffPart(p, { at: idx, riff: into, track, name: riff.name || into.clip?.name || null });
    if (pl.error) return { ok: false, error: pl.error };
    const r = step(pl);
    if (!r.ok) return r;
    try { const b = beatOps(store.get(), { section: pl.section }); if (b?.ops?.length) store.dispatch(b.ops, { by: 'you', join: txnId(r.txn) }); } catch (e) { console.error('takes: the part’s drums', e); }
    L.card = pl.section;
    R.drawer(true);
    const ln2 = lineNow(), i = ln2.parts.findIndex((x) => x.id === pl.section);
    tell('gpart.riff', { part: ln2.parts[i]?.name || 'The riff', bars: pl.length / ln2.bpb, where: PP.whereWords(ln2, i) });
    return { ok: true, section: pl.section };
  }

  /* ------------------------------------------------------------------------------------------- the loop */
  function summary() {
    const ln = lineNow();
    const bars = ln.parts.reduce((a, c) => a + c.bars, 0);
    return { parts: ln.parts.length, bars, secs: Math.round((bars * ln.bpb * 60) / (ln.tempo || 120)) };
  }
  function frame() {
    const e = eng();
    if (P) {
      // the run follows the deck: the count turns into the take at its 1
      const run = R.deck.state?.run;
      if (run === 'take') { P.started = true; if (L.run === 'count') L.run = 'take'; }
      // (the recorder let the take go by itself with nothing to commit: the transport stopped under it)
      if (P.started && run === 'idle' && !P.stopping && !P.tossing) {
        P.idleAt ??= performance.now();
        if (performance.now() - P.idleAt > 600) { const pass = P; done(pass); monitorHome(); tell('gtake.none'); }
      } else if (P) P.idleAt = null;
      if (P) rec.frame(P);
    }
    if (top && L.run === 'play' && e?.playing) top.reached = Math.max(top.reached, e.beat);
    if (L.run === 'play' && e && !e.playing && performance.now() - playAt > 1500) {
      // (stopped by itself at the song's end, from the top: heard top to bottom)
      const ln = lineNow();
      if (top && top.song === songId() && ln.parts.length && top.reached >= ln.end - 0.5 && !HEARD.has(top.song)) {
        HEARD.add(top.song);
        const sm = summary();
        tell('gpart.heard', { n: sm.parts, secs: sm.secs });
      }
      top = null;
      L.run = 'idle'; hearing = null; if (gr.take) gr.take.hear = null;
    }
    if (L.run !== 'play') top = null;
    showSend();
    if (L.run === 'play' && hearing && e?.playing && e.beat >= hearing.until) stopPlay();
    if (gr.take?.hear) review.frame();
    // the selection stays on something that's there
    if (dirty) {
      dirty = false;
      const p = store.get(), ln = PP.partLine(p);
      if (L.card && L.card !== 'new' && !ln.parts.some((x) => x.id === L.card)) L.card = ln.parts.at(-1)?.id || null;
      // (a hear-back is of bars where they were: a part added, moved or taken out under it stops it, rather than
      // playing on into whatever's there now; a play from a part or the top plays on through edits)
      const shape = ln.parts.map((x) => `${x.id}:${x.start}:${x.length}`).join('|');
      if (shape !== lineShape) { if (hearing && L.run === 'play' && !gr.take?.hear) stopPlay(); lineShape = shape; }
      if (gr.take && (!ln.parts.some((x) => x.id === gr.take.section) || !clipNow(gr.take.track, gr.take.clip))) { closeReview(); monitorHome(); }
      const beats = {};
      for (const c of ln.parts) beats[c.id] = beatName(p, c.id);
      const sel = selected();
      const fr = isAcousticRoom(p);
      if (!line.dragging()) line.render({ line: ln, sel: L.card, beats, song: p, canOther: !!(sel && sel.takes.L.length && !P && !gr.take), other: fr ? 'Double it on Guitar R' : null, canSing: !!(fr && sel && sel.takes.L.length && !P && !gr.take), voice: fr && !!voiceTrack(p) });
      if (gr.take && !review.dragging()) review.render();
      const sm = summary(), key = JSON.stringify(sm);
      if (key !== lastSummary) { lastSummary = key; R.emit('takes:parts', sm); }
    }
    line.frame(L.run === 'play' || L.run === 'take' ? e?.beat ?? null : null);
  }

  return {
    press,
    back() {
      if (phones) { closePhones(); return true; }
      if (P) { tossRec(); return true; }
      if (gr.overlay === 'review' && gr.take) { keep(); return true; }
      if (L.run === 'play') { stopPlay(); return true; }
      return false;
    },
    frame,
    unmount() {
      const pass = P;
      if (pass) { pass.tossing = true; pass.landed = true; Promise.resolve(R.deck.stop({ at: 'now', keep: 'capture' })).catch(() => {}); done(pass); }
      if (L.run === 'play') stopPlay();
      if (gr.take) closeReview();
      closePhones({ drawer: false });
      rec.hide();
      for (const off of offs.splice(0)) { try { off(); } catch { /* fine */ } }
      line.dispose();
      review.dispose();
      R.el.drawer.parts.replaceChildren();
      R.el.over.replaceChildren();
      const b = sendBtn();
      if (b) b.hidden = true;
    },
    inReview: () => !!gr.take && gr.overlay === 'review',
    part: () => (L.card && L.card !== 'new' ? L.card : null),
    place,
    summary,
    dropAt: (x, y, o) => line.dropAt(x, y, o || {}),
    record: (side, { section = undefined, punch = null } = {}) => {
      // (punch: V only, a line's: from, to in song beats; the room counts in to `from`, the bars before playing)
      if (side !== 'L' && side !== 'R' && side !== 'V') return { ok: false, error: 'A side is L, R or V.' };
      return record(side, section, side === 'V' ? { punch } : {});
    },
    // (the headphones question is up, holding a voice take)
    asking: () => (phones ? 'headphones' : null),
  };
}
