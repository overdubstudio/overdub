// The front room's setup [ui; the front room's, beside the streams like the Camera, ./film.js] (AJ, 2026-11-05: "I use
// just a mic'd guitar and no singing. but I also have a plugin one and will sing w/ it. leave the options during the
// setup"). Only in the front room (room.place 'acoustic', core/liveroom/guitar/acoustic.js); in the club it shows
// nothing and its presses say so.
//
// Two questions, each one press with the default already picked (Mic'd, No), each answer one step by you
// (store.dispatch of acoustic.js planAcousticSource / planAcousticVoice):
//   Your guitar   Mic'd | Pickup                       room.source: the board, Slide Rule and the faders for it
//   Singing       No | Yes, with the guitar            room.voice: a Voice track on input 1, the guitars on input 2
// They're asked where you set up: the door's walk-in into the front room (this sheet, up by itself for a visitor whose
// Getting started is done; Getting started's own first visit asks them on its Plug in, ./start.js), and any time on the
// stage: the header's Setup button (O) opens the sheet. Once the song has a take they're refused, plainly (the takes
// were recorded that way), the way the drummer's meter is.
//
// The level from your playing ('front:level': the sheet's button, the LEVEL button on the stage's input meter, and
// Getting started's Plug in): the room listens for eight seconds (input/audioin.js levels(): every channel's peak,
// each frame; R.gr.front.level while it does), reads it (core/liveroom/guitar/front-level.js readPlaying: the guitar's
// channel, input 2 when you sing, else the one that moved; the voice's, input 1) and sets the faders so a take lands at
// the kitchen's take level (planLevel: one step by you), saying it in a line ("Your strum peaks at −14 dB. The guitars
// come up 2.1 dB."). Too quiet, clipped or silent: it says what to do with the interface's gain, and moves nothing.
//
//   mountFront(R) -> { press(id) -> { ok, error? } | false, back() -> bool, frame(now), unmount(), isOpen() -> bool,
//                      listening() -> seconds left | 0 }
//     ids: 'front' (the sheet up or down), 'front:source' | 'front:source:mic' | 'front:source:pickup',
//          'front:voice' | 'front:voice:none' | 'front:voice:with', 'front:level', 'front:done' (the sheet down)
//     (./index.js routes them here, and asks back() first on Esc; the keys are ./keys.js's: O on the stage, and in the
//     sheet M, P, N, Y, L, Enter, Esc)
//   optionsEl(R, { source, voice }) -> Element   the two questions as buttons (Getting started's Plug in uses it)
//   FRONT_WORDS                                   the fixed words (tools/liveroom/checks-front.js holds them to the
//                                                 room's copy rules)
// The door marks the walk-in (ui.state.liveRoom.walkIn = 'acoustic', ../door.js); this takes it on mount.

import { h, css } from '../../dom.js';
import { isAcousticRoom, sourceOf, voiceOf, planAcousticSource, planAcousticVoice, inputsWords } from '../../../core/liveroom/guitar/acoustic.js';
import { readPlaying, planLevel, LISTEN_MS } from '../../../core/liveroom/guitar/front-level.js';
import { hasTakes } from '../../../core/liveroom/guitar/beats-grid.js';

export const FRONT_WORDS = Object.freeze({
  title: 'The front room',
  ask: 'Two things first, one press each. O changes them later, until the first take.',
  guitar: 'Your guitar',
  mic: 'Mic’d',
  pickup: 'Pickup',
  voice: 'Singing',
  no: 'No',
  yes: 'Yes, with the guitar',
  locked: 'There’s a take, so these stay as it was recorded.',
  levelBtn: 'Set the faders from your playing',
  levelWhy: 'Eight seconds of you playing the way you will for the take.',
  listening: 'Listening…',
  levelGo: 'Play the way you will for the take. Eight seconds, from now.',
  levelGoSing: 'Play and sing the way you will for the take. Eight seconds, from now.',
  levelNoInput: 'The input didn’t open, so there was nothing to listen to. Plug in, then try it again.',
  levelWaits: 'The faders wait for the take.',
  waits: 'The setup changes once the take is in.',
  done: 'In',
  elsewhere: 'The setup options are the front room’s.',
  noInput: 'There’s no input here.',
  review: 'Keep or toss the take first.',
});
const W = FRONT_WORDS;

const CSS = `
.lr-tools .gr-fo-btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font: 600 13px/1 var(--font-ui); color: var(--text-2); white-space: nowrap; padding: 6px 2px; }
.lr-tools .gr-fo-btn:hover, .lr-tools .gr-fo-btn[aria-expanded="true"] { color: var(--text); }
.lr-tools .gr-fo-btn:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.lr-tools .gr-fo-btn[hidden] { display: none; }
.gr-fo-btn kbd, .gr-fo-lv kbd { font: 600 10px/1 var(--font-mono); color: var(--text-3); border: 1px solid #3a352c; border-radius: 3px; padding: 2px 4px; }
.gr-sheet[data-sheet="front"] { display: flex; justify-content: center; }
.gr-sheet[data-sheet="front"][hidden] { display: none; }
.gr-fo { width: min(560px, 100%); padding: 6px 0 4px; font: 400 14px/1.45 var(--font-ui); }
.gr-fo h2 { margin: 0 0 4px; font: 800 italic 22px/1.1 var(--font-display); font-variation-settings: var(--font-display-vars); letter-spacing: -.01em; }
.gr-fo p { margin: 6px 0; color: var(--text-2); }
.gr-fo-small { font-size: 12px; color: var(--text-3) !important; }
.gr-fo-q { display: grid; grid-template-columns: 96px 1fr; align-items: center; gap: 6px 10px; margin: 8px 0; }
.gr-fo-q > span { font: 700 12px/1.2 var(--font-ui); letter-spacing: .03em; }
.gr-fo-g { display: flex; flex-wrap: wrap; gap: 6px; }
.gr-fo-o { display: inline-flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 12px; border: 1px solid currentColor; border-radius: var(--r-press); background: none; color: inherit; opacity: .7;
  font: 600 13px/1 var(--font-ui); cursor: pointer; white-space: nowrap; }
.gr-fo-o:hover { opacity: 1; }
.gr-fo-o[aria-pressed="true"] { opacity: 1; background: var(--accent); border-color: #a8b84a; color: #1a1d10; }
.gr-fo-o:focus-visible, .gr-fo-act:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.gr-fo-o kbd, .gr-fo-act kbd { font: 400 11px/1 var(--font-mono); color: inherit; border: 1px solid currentColor; border-radius: var(--r-press); padding: 2px 4px; opacity: .72; }
.gr-fo-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0 4px; }
.gr-fo-act { display: inline-flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 12px; border: 1px solid var(--line-2, #3a352c); border-radius: var(--r-press); background: none; color: inherit;
  font: 600 13px/1 var(--font-ui); cursor: pointer; white-space: nowrap; }
.gr-fo-act.go { background: var(--accent); border-color: #a8b84a; color: #1a1d10; }
.gr-fo-act:disabled { opacity: .45; cursor: default; }
.gr-co .gr-fo-q { grid-template-columns: 84px 1fr; }
.gr-fo-lv { all: unset; position: absolute; z-index: 3; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 3px; background: linear-gradient(#34343a, #1c1c20);
  box-shadow: inset 0 1px 0 #ffffff1a, 0 3px 6px #0009; font: 700 10px/1 var(--font-ui); letter-spacing: .14em; color: #bdbdc4; white-space: nowrap; }
.gr-fo-lv:hover { color: #fff; }
.gr-fo-lv:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.gr-fo-lv[hidden] { display: none; }
.gr-fo-lv[data-on] { color: var(--lamp); box-shadow: inset 0 1px 0 #ffffff1a, 0 0 0 2px var(--lamp), 0 3px 6px #0009; }
`;

const opt = (label, key, pressed, onclick) => h('button.gr-fo-o', { type: 'button', 'aria-pressed': String(!!pressed), onclick }, label, key ? h('kbd', key) : null);

/** The two questions, as buttons: each press is the room's ('front:source:<x>', 'front:voice:<x>') */
export function optionsEl(R, { source = 'mic', voice = 'none' } = {}, { keys = false } = {}) {
  const press = (id) => (e) => { e?.currentTarget?.blur?.(); R.press(id); };
  return h('div.gr-fo-qs',
    h('div.gr-fo-q', h('span', W.guitar), h('div.gr-fo-g', { role: 'group', 'aria-label': W.guitar },
      opt(W.mic, keys ? 'M' : '', source !== 'pickup', press('front:source:mic')), opt(W.pickup, keys ? 'P' : '', source === 'pickup', press('front:source:pickup')))),
    h('div.gr-fo-q', h('span', W.voice), h('div.gr-fo-g', { role: 'group', 'aria-label': W.voice },
      opt(W.no, keys ? 'N' : '', voice !== 'with', press('front:voice:none')), opt(W.yes, keys ? 'Y' : '', voice === 'with', press('front:voice:with')))),
    h('p.gr-fo-small', inputsWords({ source, voice })));
}

const visitor = () => { try { return !navigator.webdriver; } catch { return true; } };

export function mountFront(R) {
  css('gr-front', CSS);
  const { store } = R;
  const song = () => store.get();
  const here = () => isAcousticRoom(song());
  const audio = () => R.app.input?.audio || null;
  const fail = (error) => ({ ok: false, error });
  R.gr.front = { level: null };
  let gone = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!gone) fn(); }, ms); timers.add(t); };

  /* ------------------------------------------------------------------------------------------- the header's Setup */
  const chipText = h('span');
  const chip = h('button.gr-fo-btn', { type: 'button', hidden: true, 'aria-expanded': 'false', title: 'The front room’s setup: mic’d or plugged in, singing, and the faders from your playing (O)', onclick: (e) => { e.currentTarget.blur(); R.press('front'); } }, chipText, h('kbd', 'O'));
  const placeChip = () => { if (R.el.tools && !chip.isConnected) R.el.tools.append(chip); };
  placeChip();

  /* ------------------------------------------------------------------------------------------- the level button, on the stage's input meter */
  const lvText = h('span', 'LEVEL');
  const lvBtn = h('button.gr-fo-lv', { type: 'button', hidden: true, title: 'Set the faders from eight seconds of your playing', 'aria-label': 'Set the faders from your playing', onclick: (e) => { e.currentTarget.blur(); R.press('front:level'); } }, lvText);
  R.el.stage.hot.append(lvBtn);
  let lvAt = '';

  /* ------------------------------------------------------------------------------------------- the sheet */
  const sheet = R.sheet('front');
  let sheetKey = '';
  function paint() {
    if (R.gr.overlay !== 'front') return;
    const p = song(), source = sourceOf(p), voice = voiceOf(p), took = hasTakes(p), left = listening();
    const key = JSON.stringify([source, voice, took, left]);
    if (key === sheetKey && sheet.childNodes.length) return;
    sheetKey = key;
    sheet.replaceChildren(h('div.gr-fo', { role: 'dialog', 'aria-label': W.title },
      h('h2', W.title), h('p', W.ask), optionsEl(R, { source, voice }, { keys: true }), took ? h('p.gr-fo-small', W.locked) : null,
      h('div.gr-fo-acts',
        h('button.gr-fo-act', { type: 'button', disabled: left ? true : null, onclick: () => R.press('front:level') }, left ? `${W.listening} ${left} s` : W.levelBtn, left ? null : h('kbd', 'L')),
        h('button.gr-fo-act.go', { type: 'button', onclick: () => R.press('front:done') }, W.done, h('kbd', 'Enter'))),
      h('p.gr-fo-small', W.levelWhy, ' ', h('kbd', 'Esc'), ' closes this.')));
  }
  function open() {
    if (!here()) return fail(W.elsewhere);
    if (R.gr.overlay === 'front') return { ok: true };
    if (R.gr.overlay === 'review') return fail(W.review);
    if (R.busy()) return fail(W.waits);
    // (what's open above the stage steps back first: Getting started pauses, the tape's sheet closes)
    for (let i = 0; i < 3 && R.gr.overlay && R.gr.overlay !== 'front'; i++) R.press('back');
    if (R.gr.overlay) return fail(W.waits);
    R.overlay('front');
    sheetKey = '';
    paint();
    chip.setAttribute('aria-expanded', 'true');
    return { ok: true };
  }
  function close() {
    if (R.gr.overlay !== 'front') return false;
    R.overlay(null);
    sheet.replaceChildren();
    sheetKey = '';
    chip.setAttribute('aria-expanded', 'false');
    return true;
  }
  const offOverlay = R.on('overlay', (d) => { if (d.was === 'front' && d.id !== 'front') { sheet.replaceChildren(); sheetKey = ''; chip.setAttribute('aria-expanded', 'false'); } });

  /* ------------------------------------------------------------------------------------------- the answers */
  function choose(kind, value) {
    if (!here()) return fail(W.elsewhere);
    if (R.busy()) { R.say(W.waits); return fail(W.waits); }
    const p = song();
    const now = kind === 'source' ? sourceOf(p) : voiceOf(p);
    const to = value || (kind === 'source' ? (now === 'pickup' ? 'mic' : 'pickup') : now === 'with' ? 'none' : 'with');
    const pl = kind === 'source' ? planAcousticSource(p, to) : planAcousticVoice(p, to);
    if (pl.error) { R.say(pl.error); paint(); return fail(pl.error); }
    if (!pl.ops.length) { paint(); return { ok: true }; }
    const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
    if (!r.ok) { R.say(r.error); return fail(r.error); }
    if (pl.say) R.say(pl.say);
    // (the monitor follows Guitar L, as ever: its chain may have changed)
    R.remonitor?.();
    paint();
    return { ok: true };
  }

  /* ------------------------------------------------------------------------------------------- the level from your playing */
  // R.gr.front.level = { at, from (ms: the input's first frame open, null before), frames: [{ t, db: [per channel] }] }
  function listening() {
    const L = R.gr.front.level;
    if (!L) return 0;
    return L.from == null ? Math.round(LISTEN_MS / 1000) : Math.max(1, Math.ceil((L.from + LISTEN_MS - performance.now()) / 1000));
  }
  function level() {
    if (!here()) return fail(W.elsewhere);
    if (R.busy()) { R.say(W.levelWaits); return fail(W.levelWaits); }
    if (R.gr.front.level) return { ok: true };
    const a = audio();
    if (!a) return fail(W.noInput);
    if (!a.state.open) a.openBest?.({ role: 'instrument', capture: true })?.catch?.(() => {});
    R.gr.front.level = { at: performance.now(), from: null, frames: [] };
    R.say(voiceOf(song()) === 'with' ? W.levelGoSing : W.levelGo);
    paint();
    return { ok: true };
  }
  function finish() {
    const L = R.gr.front.level;
    R.gr.front.level = null;
    if (!L) return;
    const reads = readPlaying(L.frames);
    const p = song(), sing = voiceOf(p) === 'with';
    // the guitar: input 2 when you sing (the voice is input 1), else the input that moved most
    const guitar = sing ? reads.find((x) => x.ch === 2) || reads[0] || null : reads.slice().sort((a, b) => b.top - a.top)[0] || null;
    const voice = sing ? reads.find((x) => x.ch === 1 && x !== guitar) || null : null;
    const pl = planLevel(p, { guitar, voice });
    if (pl.ops.length) {
      const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
      if (!r.ok) { R.say(r.error); paint(); return; }
    }
    R.say(pl.say);
    paint();
  }
  function levelFrame(now) {
    const L = R.gr.front.level;
    if (!L) return;
    if (R.busy() || !here()) { R.gr.front.level = null; paint(); return; }
    const a = audio();
    if (!a?.state.open) {
      if (now - L.at > 10000) { R.gr.front.level = null; R.say(W.levelNoInput); paint(); }
      return;
    }
    if (L.from == null) L.from = now;
    let lv = [];
    try { lv = a.levels?.() || []; } catch { lv = []; }
    if (lv.length) L.frames.push({ t: now, db: lv.map((x) => x.db) });
    if (now - L.from >= LISTEN_MS) finish();
  }

  /* ------------------------------------------------------------------------------------------- the walk-in */
  // (from the door, into the front room: the questions up by themselves, unless Getting started is about to come up
  // and ask them on its Plug in; a check opens the sheet by hand, as it does Getting started)
  const L0 = R.L;
  if (L0?.walkIn) {
    const w = L0.walkIn;
    delete L0.walkIn;
    const g = R.gprefs.get().gs;
    const gsFirst = !g.done && !g.step;
    if (w === 'acoustic' && visitor() && !gsFirst) later(() => { if (here() && !hasTakes(song()) && !R.gr.overlay && !R.busy() && R.gr.world === 'stage') open(); }, 500);
  }

  /* ------------------------------------------------------------------------------------------- the view */
  let chipKey = '';
  return {
    press(id) {
      if (id === 'front') return R.gr.overlay === 'front' ? (close(), { ok: true }) : open();
      if (id === 'front:done') { close(); return { ok: true }; }
      if (id === 'front:level') return level();
      const m = /^front:(source|voice)(?::(mic|pickup|none|with))?$/.exec(String(id));
      if (m) return choose(m[1], m[2] || null);
      return false;
    },
    back() { return close(); },
    frame(now) {
      if (gone) return;
      placeChip();
      const on = here();
      if (chip.hidden === on) chip.hidden = !on;
      if (on) {
        const p = song();
        const k = `${sourceOf(p)}|${voiceOf(p)}`;
        if (k !== chipKey) { chipKey = k; chipText.textContent = `${sourceOf(p) === 'pickup' ? 'Pickup' : 'Mic’d'} · ${voiceOf(p) === 'with' ? 'singing' : 'no singing'}`; }
      }
      // the LEVEL button, at the right end of the input meter (where the stage drew it: no amp, so on the wall)
      const m = on && R.gr.world === 'stage' ? R.parts.room?.rect?.('meter') : null;
      const left = listening();
      const at = m ? `${Math.round(m.x + m.w + 8)}|${Math.round(m.y)}|${left}` : '';
      if (at !== lvAt) {
        lvAt = at;
        lvBtn.hidden = !m;
        if (m) { lvBtn.style.left = `${m.x + m.w + 8}px`; lvBtn.style.top = `${m.y}px`; }
        lvText.textContent = left ? `LISTENING ${left} S` : 'LEVEL';
        if (left) lvBtn.dataset.on = ''; else delete lvBtn.dataset.on;
      }
      levelFrame(now);
      if (R.gr.overlay === 'front') paint();
    },
    unmount() {
      gone = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      offOverlay?.();
      if (R.gr.overlay === 'front') R.overlay(null);
      R.gr.front.level = null;
      chip.remove();
      lvBtn.remove();
      sheet.replaceChildren();
    },
    isOpen: () => R.gr.overlay === 'front',
    listening,
  };
}
