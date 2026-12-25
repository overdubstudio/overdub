// Getting started, and the tuner [ui; the guitar room's START stream] (docs/research/GUITAR-ROOM.md §2.1, §2.10;
// design/mock/guitar-room-2/ shots 01a-01k and 03f; AJ: "onboarding happening in the room").
//
// Getting started walks you in on the stage itself, on the gauges (ui/gauges/{level,tuner,timing}.js): the camera goes
// to what each step is about, the engineer's slate stands beside it (R.el.callout, never over it), and a pool of light
// lands on it (R.el.stage.spot) while the rest of the stage dims. The steps (./start-plan.js STEPS):
//   1. Plug in   the input opened (the one you used last, else your interface), the channel that moves on the first
//                strum picked (audioin pickChannel; or press one), the meter against the −12 to −6 dBFS window and what
//                to do with the interface's gain (input/level.js); the jack on the board lights
//   2. Tune      the Tuna Fork pedal, first on the board (the room's; its panel ./start-tuner.js): stomp it (its footswitch, or U) and the
//                camera goes to it, you're muted (audio.hold('tuner'): a hold, released when it goes off), each
//                string of the tuning lights as it comes in, and a low string that isn't in the tuning asks which
//                tuning it is (a song tuning is one step by you: room.set { tuning } and the guitars' low cut)
//   3. Timing    eight clicks to strum along to, the round trip measured and kept for the interface (input/calibrate.js)
//   4. Your sound   the stack on the stage, keep it or go through the door to the shop
//   5. The tour  the amp, the cab, the board, the drummer, the tape, the shop's door, the strip
// In the front room (room.place 'acoustic'): Plug in asks how the guitar comes in (Mic'd / Pickup) and whether you sing
// (No / Yes, with the guitar), one press each and one step by you (./front.js optionsEl; core/liveroom/guitar/
// acoustic.js), and once the input's open it can set the faders from eight seconds of your playing ('front:level');
// singing, the meter reads input 2, the guitar's. Your sound says what's there (the board and Slide Rule, no amp), and
// the tour skips the amp and the cab for the spot (start-plan.js tourOf). A tuning keeps the front room's low cut.
// It comes up by itself once (the first time the room opens in a visitor's browser, gprefs gs.done false and no step
// begun); every step is skippable; Esc pauses it where it is (the header's Getting started button carries on); the
// button opens it again any time. While it's up, the room's keys are the 'gs' context's (./keys.js): Enter is the
// slate's primary button, U the tuner, 1-8 stomp, Space the drummer, Esc pauses.
//
// The tuner pedal is the room's own (not a device in the song): the room draws it, first on the board (./stage.js),
// and this stream reads the input for it, putting the reading at R.gr.tuner.reading ({ note, octave, cents, string,
// inTune, held, input }) for the pedal to show; its zoom's side panel is R.panel('tuner'). The tuner never leaves you
// muted: its mute is a hold on the monitor (input/audioin.js hold / release), never a decision, so off, unmounted, a take
// starting, or Getting started closing, the hold goes and monitoring is what it was.
// The input opens the way every opener does (input/audioin.js openBest, role 'instrument': the one you used last, else
// your interface, never the browser's "Default - " entry for it), and a chip opens that device (the "Default - " one
// resolves to the device it names).
//
// Frozen:
//   mount(R) -> view = {
//     press(id) -> { ok, error? } | false     'gs', 'gs:next', 'gs:skip', 'tuner'
//     back() -> bool                          Esc: the tuner off (it mutes you); else Getting started paused
//     frame(now), unmount()
//     open(step?) -> void                     Getting started from a step ('plug' | 'tune' | 'time' | 'sound' | 'tour')
//     done() -> bool                          finished or skipped (R.gprefs.get().gs.done)
//     tuner(on?) -> bool                      the tuner pedal on or off (no arg: flip); on mutes the monitor
//   }
// Added (this stream's API, for the others and the checks):
//     isOpen() -> bool                        Getting started is up
//     step() -> step id | null                the step it's on
//     pedal() -> Element                      the Tuna Fork pedal (the room's el('tuner'))
//     close({ done }) -> void                 put it away (done: as finished)
// While Timing's eight clicks sound, R.gr.sticks = { count (1-8), tap (0..1) }: the drummer clicks their sticks on the
// riser with them (./drummer.js draws the count on the kick head); null otherwise.
// Bus events: 'start:gs' { step } (step null: closed), 'start:tuner' { on }, 'start:plug' { in: true } (the cable
// went in: the room may draw the plug home).

import { h, css } from '../../dom.js';
import { mountLevel } from '../../gauges/level.js';
import { mountTiming } from '../../gauges/timing.js';
import { pickChannel } from '../../../input/audioin.js';
import { READING_NONE, TUNER_TUNINGS, tuningName, tuningOf } from '../../../input/tuner.js';
import { TUNINGS } from '../../../core/fretboard.js';
import { roomOf } from '../../../core/liveroom/model.js';
import { lowCutOf, isAcousticRoom, sourceOf, voiceOf } from '../../../core/liveroom/guitar/acoustic.js';
import { REGIONS } from './layout.js';
import { STEPS, stepAfter, tourOf, shotOf, W, tuningLabel, soundSays, frontSoundSays, plugSays, frontPlugAsk, strumsWord } from './start-plan.js';
import { FRONT_WORDS, optionsEl } from './front.js';
import { createTunerPanel } from './start-tuner.js';
import { CSS } from './start-style.js';

const SLATE_W = 380;
const GUITARS = ['guitarL', 'guitarR', 'guitar', 'lead'];
const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const visitor = () => { try { return !navigator.webdriver; } catch { return true; } };

export function mount(R) {
  css('gr-start', CSS);
  const { app, store, gr, gprefs } = R;
  const audio = () => app.input?.audio || null;
  const room = () => R.parts.room || null;
  const rect = (name) => { try { return room()?.rect?.(name) || (REGIONS[name] ? { ...REGIONS[name] } : null); } catch { return REGIONS[name] ? { ...REGIONS[name] } : null; } };
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  let gone = false;

  /* ------------------------------------------------------------------------------------------- the tuning */
  // the tuner reads the tuning you picked on it (gprefs), else the song's (room.tuning), else standard
  const songTuning = () => roomOf(store.get())?.tuning || null;
  // the front room's (room.place 'acoustic'): its tour skips the amp and the cab, its Plug in asks how the guitar comes
  // in and whether you sing (./front.js), its Your sound says what's there
  const front = () => isAcousticRoom(store.get());
  const tour = () => tourOf(roomOf(store.get())?.place);
  const tuningId = () => { const g = gprefs.get().tuning; return (g && TUNER_TUNINGS[g] ? g : null) || (TUNER_TUNINGS[songTuning()] ? songTuning() : null) || 'standard'; };
  const tuningWords = () => tuningName(tuningOf(tuningId()));
  function chooseTuning(id) {
    if (!TUNER_TUNINGS[id]) return { ok: false, error: `There’s no tuning called ${id}.` };
    const p = store.get(), rm = roomOf(p);
    if (TUNINGS[id] && rm) {
      // a tuning the song knows is the song's: one step by you (the guitars' low cut follows it)
      gprefs.set({ tuning: null });
      if (rm.tuning !== id) {
        const ops = [{ type: 'room.set', patch: { tuning: id } }];
        // (the front room keeps its own low cut, its source's, whatever the tuning: acoustic.js lowCutOf)
        const hz = lowCutOf(p, id);
        for (const role of GUITARS) {
          const t = (p.tracks || []).find((x) => x.id === rm.tracks?.[role]);
          const eq = t?.inserts?.find((fx) => fx.device === 'core.eq8' && fx.params?.b1_on);
          if (eq && eq.params.b1_freq !== hz) ops.push({ type: 'insert.set', track: t.id, insert: eq.id, patch: { params: { b1_freq: hz } } });
        }
        const r = store.dispatch(ops, { by: 'you', label: `Tuned to ${tuningLabel(tuningName(TUNER_TUNINGS[id]))}`, reason: 'room:tuning' });
        if (!r.ok) return { ok: false, error: r.error };
      }
    } else gprefs.set({ tuning: id });
    panel?.setTuning(tuningId());
    R.say(W.sayTuned(tuningName(TUNER_TUNINGS[id])));
    if (G.step) paintSlate();
    return { ok: true };
  }

  /* ------------------------------------------------------------------------------------------- the tuner pedal */
  // (one Tuna Fork on the stage: the room's, first on its board. This stream reads the input and puts the reading at
  // R.gr.tuner.reading, which the room's pedal shows: the note, its octave, the string, the cents as shown)
  let readKey = '';
  const pedal = {
    el: null,
    update(rd, { on, input }) {
      const r = on ? rd || READING_NONE : READING_NONE;
      const reading = on && r.p ? { note: r.note, octave: r.octave, cents: r.shown ?? null, string: r.string?.number ?? null, inTune: !!r.inTune, held: !!r.held, input } : { note: null, input };
      const k = JSON.stringify(reading);
      if (k === readKey) return;
      readKey = k;
      gr.tuner.reading = reading;
    },
  };
  const ring = h('div.gr-gs-ring', { hidden: true, 'aria-hidden': 'true' });
  const dim = h('div.gr-gs-dim', { hidden: true, 'aria-hidden': 'true' });
  const pools = h('div', { 'aria-hidden': 'true', style: 'position:absolute;inset:0;pointer-events:none' });
  R.el.stage.spot.append(ring, dim, pools);
  let placeAt = -1e9;
  const placePedal = (now = 0) => { if (now - placeAt < 400) return; placeAt = now; const j = rect('jack'); if (j) Object.assign(ring.style, { left: `${j.x + j.w - 22}px`, top: `${j.y + j.h / 2 - 14}px`, width: '28px', height: '28px' }); };
  placePedal();

  let panel = null;
  const panelEl = R.panel('tuner');
  function ensurePanel() {
    if (panel) return panel;
    panel = createTunerPanel(panelEl, {
      source: audio(), tuning: tuningId(), style: gprefs.get().tunerStyle,
      onStomp: () => R.press('tuner'),
      onTuning: (id) => chooseTuning(id),
      onStyle: (s) => { gprefs.set({ tunerStyle: s }); panel?.setStyle(s); },
      on: () => gr.tuner.on,
      input: () => !!audio()?.state.open,
    });
    return panel;
  }
  // the camera's tuner target while Getting started is up: the pedal as it's drawn, the slate's room kept on the left
  // (registered on open, and the room's own put back on close)
  let offTarget = null;
  const tunerTarget = () => {
    offTarget?.();
    offTarget = R.camera.target('tuner', { world: 'stage', rect: () => { const t = rect('tuner'); return t ? { x: t.x - 50, y: t.y - 40, w: t.w + 100, h: t.h + 80 } : REGIONS.tuner; }, right: 380, left: G.step ? SLATE_W + 24 : 0 });
  };

  // the monitor: held while the tuner's on (a hold, not a decision: an input opened meanwhile is held too, and nothing
  // is left off when it goes). unmute -> true if you were heard through the rig before (the line says you're back)
  function mute() {
    const a = audio();
    if (!a || !gr.tuner.on) return;
    try { a.hold?.('tuner'); } catch (e) { console.error('the tuner: hold', e); }
  }
  function unmute() {
    const a = audio();
    if (!a) return false;
    const held = (a.state.monitorHolds || []).includes('tuner');
    try { a.release?.('tuner'); } catch (e) { console.error('the tuner: release', e); }
    return held && !!a.state.open && !!a.state.monitoring;
  }
  function tuner(on, { quiet = false, camera = true } = {}) {
    const want = on === undefined ? !gr.tuner.on : !!on;
    if (want === gr.tuner.on) return gr.tuner.on;
    if (want) {
      if (R.busy()) { if (!quiet) R.say(W.sayTunerWaits); return false; }
      gr.tuner.on = true;
      ensurePanel().resetDone();
      const a = audio();
      mute();
      if (a && !a.state.open) openInput();
      if (camera && gr.world === 'stage' && gr.cam !== 'tuner') R.camera.zoomTo('tuner');
      if (!quiet) R.say(W.sayTunerOn);
    } else {
      gr.tuner.on = false;
      const was = unmute();
      if (G.step === 'tune') G.tuned = true;
      if (camera && gr.cam === 'tuner') { if (G.step) gsCam(); else R.camera.back(); }
      if (!quiet) R.say(was ? W.sayTunerOff : W.sayTunerOffQuiet);
    }
    pedal.update(null, { on: gr.tuner.on, input: !!audio()?.state.open });
    R.emit('start:tuner', { on: gr.tuner.on });
    if (G.step) paintSlate();
    return gr.tuner.on;
  }

  /* ------------------------------------------------------------------------------------------- the input */
  let opening = null;
  function openInput({ device = null, channel = null } = {}) {
    const a = audio();
    if (!a) return Promise.resolve(false);
    if (opening) return opening;
    G.err = '';
    opening = (async () => {
      try {
        // (the input every opener picks, input/livepath.js chooseInput; a chip: that device, the channel that moves
        // on the first strum found as ever)
        if (device != null) await a.open({ device, channel: channel || '1', capture: true, role: 'instrument', listen: true });
        else await a.openBest({ role: 'instrument', capture: true });
        if (gone) return false;
        G.openedAt = performance.now(); G.picked = a.state.channels < 2 ? 1 : null; G.byHand = false; G.holds = []; G.together = 0;
        G.devices = await a.devices().catch(() => []);
        level?.reset?.();
        level?.setDevice?.(a.state.label);
        R.emit('start:plug', { in: true });
        if (G.step === 'plug') {
          G.close = true;
          ring.hidden = false; ring.classList.remove('gr-pulse'); void ring.offsetWidth; ring.classList.add('gr-pulse');
          R.say(W.sayPlugged(where()));
          gsCam();
          later(() => { if (G.step === 'plug') { G.close = false; gsCam(); } }, reducedMotion() ? 400 : 1700);
        }
        return true;
      } catch (e) {
        G.err = String(a.state.error || e?.message || e);
        return false;
      } finally {
        opening = null;
        if (G.step && !gone) paintSlate();
      }
    })();
    if (G.step) paintSlate();
    return opening;
  }
  const where = () => { const a = audio()?.state; return a ? `${a.label || 'The input'}${a.channels >= 2 ? `, input ${a.channel}` : ''}` : 'The input'; };
  // the channel that moves on the first strum (an interface's other inputs quiet), as the live room's lamps picked it
  function pickFrame(now) {
    const a = audio();
    // (singing turned on or off in the front room: the channel is picked again)
    const sing = front() ? voiceOf(store.get()) : '';
    if (sing !== G.sing) { G.sing = sing; if (!G.byHand) { G.picked = null; G.holds = []; } }
    if (!a?.state.open || G.picked || G.byHand) return;
    let lv = [];
    try { lv = a.levels(); } catch { lv = []; }
    if (lv.length < 2) { G.picked = +a.state.channel || 1; return; }
    // (singing in the front room: the guitar is input 2, the voice input 1, so the meter reads the guitar's)
    if (front() && voiceOf(store.get()) === 'with') {
      G.picked = 2;
      if (String(a.state.channel) !== '2') { a.useChannel(2, { auto: true }); level?.reset?.(); }
      if (G.step === 'plug') paintSlate();
      return;
    }
    G.holds.push({ t: now, v: lv.map((x) => x.db) });
    while (G.holds.length && G.holds[0].t < now - 500) G.holds.shift();
    const hold = lv.map((_, i) => Math.max(...G.holds.map((x) => x.v[i] ?? -Infinity)));
    let ch = pickChannel(hold);
    const top = Math.max(...hold);
    if (!ch && top >= -50) { if (!G.together) G.together = now; else if (now - G.together >= 1000) ch = hold.indexOf(top) + 1; } else if (!ch) G.together = 0;
    if (!ch) return;
    G.picked = ch;
    if (String(a.state.channel) !== String(ch)) { a.useChannel(ch); level?.reset?.(); if (lv.length >= 2) R.say(W.sayInput(ch)); }
    if (G.step === 'plug') paintSlate();
  }

  /* ------------------------------------------------------------------------------------------- Getting started */
  // (the session's own: what the slate shows; the step itself is gr.gs.step, and gprefs gs remembers it)
  const G = { step: null, tour: 0, close: false, tuned: false, err: '', openedAt: 0, picked: null, byHand: false, holds: [], together: 0, devices: [], side: 'right', sing: '' };
  let level = null, timing = null, slateKey = '', goNow = null;
  let lastNext = null;   // (the slate's Next as the frame last lit it; null after a repaint: light it again)
  const callout = R.el.callout;
  callout.classList.add('gr-co');
  callout.setAttribute('role', 'dialog');
  callout.setAttribute('aria-label', 'Getting started');

  function unmountGauges() {
    try { level?.unmount(); } catch { /* gone */ }
    try { timing?.stop(); timing?.unmount(); } catch { /* gone */ }
    level = null; timing = null;
  }
  const btn = (label, onclick, { go = false, kbd = '', cls = '', disabled = false } = {}) => h('button.gr-co-b' + (go ? '.go' : '') + (cls ? '.' + cls : ''), { type: 'button', onclick, disabled: disabled || null }, label, kbd ? h('kbd', kbd) : null);
  const skipBtn = () => btn(G.step === 'tour' ? 'End the tour' : 'Skip', () => R.press('gs:skip'), { cls: 'gr-co-skip' });

  function rigWords() {
    const rg = R.rig.now();
    const nameOf = (d) => R.getDevice(d)?.name || '';
    const amp = rg?.amp ? nameOf(rg.amp.device) : '';
    let cab = '';
    try { const d = R.getDevice(rg.amp.device), p = d?.params?.find((x) => x.key === 'cab'), v = Math.round(rg.amp.params?.cab ?? p?.def ?? -1); cab = p?.opts?.[v] || ''; if (/^(its own|own|none|the amp’s own)/i.test(cab)) cab = ''; } catch { cab = ''; }
    const pedals = (rg?.board || []).filter((s) => s.on && (rg.amp ? s.slot < rg.amp.slot : true)).map((s) => { const d = R.getDevice(s.device); const k = String(d?.kindLabel || '').toLowerCase(); return k ? `a ${k}` : d?.name || ''; });
    const st = roomOf(store.get())?.stack;
    return { stack: st?.name ? (/^the /i.test(st.name) ? st.name[0].toLowerCase() + st.name.slice(1) : st.name) : 'your stack', amp, cab, pedals };
  }

  // the slate: drawn again when what it says changes (the gauges in it move by themselves, in frame)
  function paintSlate() {
    if (!G.step) { callout.hidden = true; return; }
    const a = audio(), open = !!a?.state.open, step = G.step, idx = STEPS.findIndex((s) => s.id === step);
    const fr = front() ? { source: sourceOf(store.get()), voice: voiceOf(store.get()), listening: !!gr.front?.level } : null;
    const key = JSON.stringify([step, G.tour, open, a?.state.label, a?.state.channel, a?.state.channels, !!a?.state.monitoring, G.picked, G.err, gr.tuner.on, G.tuned, G.devices.length, opening ? 1 : 0, tuningId(), G.side, fr]);
    if (key === slateKey && callout.childNodes.length) return;
    slateKey = key;
    lastNext = null;
    const keep = new Set();
    const steps = h('ol.gr-co-steps', { 'aria-label': 'Getting started' }, STEPS.map((s, i) => h('li' + (i < idx ? '.done' : i === idx ? '.now' : ''), { 'aria-current': i === idx ? 'step' : null }, h('i'), s.label)));
    let body = [];
    goNow = null;
    if (step === 'plug') {
      const pick = h('div.gr-co-chips', { role: 'group', 'aria-label': 'Interface' }, G.devices.length > 1 ? G.devices.map((d) => h('button.gr-co-chip', { type: 'button', 'aria-pressed': String(d.id === a.state.deviceId), title: d.label, onclick: () => openInput({ device: d.id, channel: '1' }) }, d.label)) : null);
      // (the front room asks how the guitar comes in and whether you sing, first: one press each, ./front.js)
      const opts = fr ? [h('p.gr-co-small', W.plugFront), optionsEl(R, fr)] : [];
      if (!open) {
        goNow = () => openInput();
        body = [h('h2', 'Plug in'), h('p', fr ? frontPlugAsk(fr) : plugSays({ open: false })), ...opts, G.err ? h('p.gr-co-v', G.err) : null,
          h('div.gr-co-acts', btn(opening ? 'Opening…' : 'Plug in', goNow, { go: true, kbd: 'Enter', disabled: !!opening }), skipBtn())];
      } else {
        goNow = () => next();
        const gauge = h('div.gr-co-gauge');
        keep.add('level');
        // (and, once you're in, the faders from eight seconds of your playing: ./front.js, core/liveroom/guitar/front-level.js)
        const listen = fr ? h('p.gr-co-small', btn(fr.listening ? FRONT_WORDS.listening : FRONT_WORDS.levelBtn, () => R.press('front:level'), { disabled: fr.listening, cls: 'gr-co-level' }), ' ', FRONT_WORDS.levelWhy) : null;
        body = [h('h2', 'Plug in'), h('p.gr-co-from', plugSays({ open: true, label: a.state.label, input: +a.state.channel || null, channels: a.state.channels, monitoring: !!a.state.monitoring })), ...opts, h('p', W.plugIn), gauge,
          h('p.gr-co-small', W.plugKnob), listen, G.devices.length > 1 ? pick : null,
          h('div.gr-co-acts', btn('Next: tune', () => next(), { go: true, kbd: 'Enter', cls: 'gr-co-next' }), skipBtn())];
        // (the meter, kept across paints: it listens over seconds)
        if (!level) level = mountLevel(gauge, { source: a, device: a.state.label, onPickChannel: (ch) => { G.byHand = true; G.picked = ch; a.useChannel(ch); level?.reset(); paintSlate(); } });
        else gauge.append(level.el);
      }
    } else if (step === 'tune') {
      const t = tuningWords(), T = tuningOf(tuningId()), n = panel?.done.size || 0;
      if (G.tuned && !gr.tuner.on) {
        goNow = () => next();
        body = [h('h2', 'Tune'), h('p', n ? W.tuneDone(strumsWord(n, T.strings.length), t) : W.tuneNone(t)),
          n ? h('div.gr-co-strings', T.strings.map((m, i) => h('span' + (panel?.done.has(i) ? '.ok' : ''), String(TUNER_TUNINGS[tuningId()]?.notes?.split(' ')[i] || ''), h('small', String(T.strings.length - i))))) : null,
          h('div.gr-co-acts', btn('Next: timing', goNow, { go: true, kbd: 'Enter' }), btn('Stomp it again', () => R.press('tuner'), { kbd: 'U' }), skipBtn())];
      } else if (gr.tuner.on) {
        goNow = () => R.press('tuner');
        body = [h('h2', 'Tune'), h('p', W.tuneOn), h('div.gr-co-acts', btn('Stomp it off', goNow, { go: true, kbd: 'U' }), skipBtn())];
      } else {
        goNow = () => R.press('tuner');
        body = [h('h2', 'Tune'), h('p', W.tuneAsk(t)), h('div.gr-co-acts', btn('Stomp the tuner', goNow, { go: true, kbd: 'U' }), skipBtn())];
      }
    } else if (step === 'time') {
      if (!open) {
        goNow = () => openInput();
        body = [h('h2', 'Timing'), h('p', W.timeClosed), h('div.gr-co-acts', btn('Plug in', goNow, { go: true, kbd: 'Enter' }), skipBtn())];
      } else {
        keep.add('timing');
        const gauge = h('div.gr-co-gauge');
        goNow = () => { const st = timing?.cal.state; if (st && (st.kept || st.measured) && st.phase !== 'listening') next(); else if (st && st.phase !== 'listening') timing.start(); };
        // (Enter strums along until a round trip is kept, then it's Next: the hint goes with it, the same rule as the
        // frame's below. A run too loose to measure leaves Enter on the clicks, as the hint says: Next is the button)
        body = [h('h2', 'Timing'), h('p', W.timeAsk), gauge, h('p.gr-co-tkey', h('kbd', 'Enter'), ' starts the clicks.'),
          h('div.gr-co-acts', btn('Next: your sound', () => next(), { go: true, kbd: 'Enter', cls: 'gr-co-next' }), skipBtn())];
        if (!timing) timing = mountTiming(gauge, { latency: a.latency, label: () => where() });
        else gauge.append(timing.el);
      }
    } else if (step === 'sound') {
      goNow = () => next();
      // (the front room: the board and Slide Rule, no amp; the club: its stack)
      const says = fr ? frontSoundSays({ source: fr.source, pedals: (R.rig.now()?.board || []).filter((s) => s.on).map((s) => R.getDevice(s.device)?.name || '') }) : soundSays(rigWords());
      body = [h('h2', 'Your sound'), h('p', says), h('p', fr ? W.soundMoreFront : W.soundMore),
        h('div.gr-co-acts.one', btn('Keep this one', goNow, { go: true, kbd: 'Enter' }), btn('Through the door', () => toShop()), skipBtn())];
    } else if (step === 'tour') {
      const stops = tour(), s = stops[Math.min(G.tour, stops.length - 1)];
      goNow = () => next();
      const amp = (() => { const rg = R.rig.now(); return rg?.amp ? R.getDevice(rg.amp.device)?.name || '' : ''; })();
      body = [h('h2', s.title), h('p', s.text({ amp, source: fr?.source })), h('p.gr-co-small', `${G.tour + 1} of ${stops.length}`),
        h('div.gr-co-acts', G.tour > 0 ? btn('Back', () => { G.tour--; gr.gs.tour = G.tour; paintSlate(); gsCam(); }) : null, btn(G.tour >= stops.length - 1 ? 'Done' : 'Next', goNow, { go: true, kbd: 'Enter' }), skipBtn())];
    }
    if (!keep.has('level') && level) { try { level.unmount(); } catch { /* gone */ } level = null; }
    if (!keep.has('timing') && timing) { try { timing.stop(); timing.unmount(); } catch { /* gone */ } timing = null; }
    const esc = h('p.gr-co-esc', h('kbd', 'Esc'), ' ', W.esc);
    // (the gauges' elements move into the new slate: replaceChildren would take them out with the old one first)
    const lvEl = level?.el, tmEl = timing?.el;
    callout.replaceChildren(steps, ...body.filter(Boolean), esc);
    if (lvEl && !lvEl.isConnected) callout.querySelector('.gr-co-gauge')?.append(lvEl);
    if (tmEl && !tmEl.isConnected) callout.querySelector('.gr-co-gauge')?.append(tmEl);
    callout.dataset.side = gr.cam === 'tuner' ? 'left' : G.side;
    callout.dataset.step = step;
    callout.hidden = false;
  }

  // the camera for a step: the shot's rect, the slate's side kept clear
  let offGs = null;
  function gsCam() {
    if (!G.step || gr.world !== 'stage') return;
    const shot = shotOf(G.step, { rect, tour: G.tour, close: G.close, place: roomOf(store.get())?.place });
    G.side = shot.side;
    const top = shot.side === 'top' ? (callout.offsetHeight || 200) + 24 : 0;
    offGs?.();
    offGs = R.camera.target('gs', { world: 'stage', rect: () => shot.R, right: shot.side === 'right' ? SLATE_W + 24 : 0, left: shot.side === 'left' ? SLATE_W + 24 : 0, top, pad: 20 });
    if (gr.cam !== 'gs') R.camera.zoomTo('gs', { push: false });
    else R.camera.refit();
    callout.dataset.side = shot.side;
    spot(shot.at);
    // (a slate on top: its height is known once it's drawn; frame again under it)
    if (shot.side === 'top') later(() => { if (G.step && gr.cam === 'gs') { const t2 = (callout.offsetHeight || 200) + 24; if (t2 !== top) { offGs?.(); offGs = R.camera.target('gs', { world: 'stage', rect: () => shot.R, top: t2, pad: 20 }); R.camera.refit(); } } }, 30);
  }
  // the spotlight: the stage dimmed but for a soft pool on each thing (world units, so it glides with the camera)
  function spot(at) {
    const strip = at === 'strip';
    R.el.strip?.el?.classList.toggle('gr-gs-lit', strip && !!G.step);
    if (!G.step || gr.world !== 'stage' || gr.cam === 'tuner') { dim.hidden = true; pools.replaceChildren(); return; }
    const rs = strip ? [] : at;
    const ox = -2400, oy = -1600, k = 0.58, e = 12;
    const masks = rs.map((r) => `radial-gradient(${(r.w * k + e).toFixed(0)}px ${(r.h * k + e).toFixed(0)}px at ${(r.x + r.w / 2 - ox).toFixed(0)}px ${(r.y + r.h / 2 - oy).toFixed(0)}px, transparent 0 74%, #000 100%)`);
    dim.style.maskImage = masks.length ? masks.join(', ') : 'none';
    dim.style.webkitMaskImage = dim.style.maskImage;
    dim.style.maskComposite = 'intersect';
    dim.hidden = false;
    pools.replaceChildren(...rs.map((r) => h('div.gr-gs-pool', { style: { left: `${r.x + r.w / 2 - (r.w * k + e)}px`, top: `${r.y + r.h / 2 - (r.h * k + e)}px`, width: `${(r.w * k + e) * 2}px`, height: `${(r.h * k + e) * 2}px` } })));
  }

  function open(step) {
    const id = STEPS.some((s) => s.id === step) ? step : 'plug';
    if (R.busy()) { R.say(W.sayWaits); return { ok: false, error: W.sayWaits }; }
    if (gr.overlay === 'review') return { ok: false, error: W.sayReview };
    // (what's open above the stage steps back first: the tape's sheet, the library, the talkback's field)
    for (let i = 0; i < 3 && gr.overlay && gr.overlay !== 'gs'; i++) R.press('back');
    if (gr.world === 'shop') { R.camera.zoomTo('stage'); later(() => open(id), (reducedMotion() ? 30 : 600) + 60); return { ok: true }; }
    G.step = id; G.close = false; G.err = '';
    if (id === 'tour') G.tour = Math.max(0, Math.min(tour().length - 1, gr.gs.tour || 0));
    if (id === 'tune') G.tuned = false;
    gr.gs.step = id; gr.gs.tour = G.tour;
    gprefs.set({ gs: { step: id } });
    R.overlay('gs');
    tunerTarget();
    slateKey = '';
    if (audio()?.state.open && !G.devices.length) audio().devices().then((l) => { G.devices = l || []; if (G.step) paintSlate(); }).catch(() => {});
    paintSlate();
    gsCam();
    paintButton();
    R.emit('start:gs', { step: id });
    return { ok: true };
  }
  function close({ done = false, quiet = false } = {}) {
    if (!G.step) return;
    const was = G.step;
    if (gr.tuner.on) tuner(false, { quiet: true, camera: false });
    G.step = null; gr.gs.step = null;
    if (done) gprefs.set({ gs: { done: true, step: null } });
    else gprefs.set({ gs: { step: was } });
    unmountGauges();
    callout.hidden = true; callout.replaceChildren(); slateKey = '';
    spot([]);
    R.el.strip?.el?.classList.remove('gr-gs-lit');
    if (gr.overlay === 'gs') R.overlay(null);
    offGs?.(); offGs = null;
    // (the tuner's camera target is the room's again: this stream's only keeps the slate's side clear while it's up)
    offTarget?.(); offTarget = null;
    if (!quiet && gr.world === 'stage') R.camera.home();
    paintButton();
    R.emit('start:gs', { step: null });
  }
  function next(skip = false) {
    if (!G.step) return { ok: false, error: 'Getting started isn’t up.' };
    if (skip) { const sk = new Set(gprefs.get().gs.skipped); sk.add(G.step); gprefs.set({ gs: { skipped: [...sk] } }); }
    if (G.step === 'tour' && !skip && G.tour < tour().length - 1) { G.tour++; gr.gs.tour = G.tour; paintSlate(); gsCam(); return { ok: true }; }
    if (gr.tuner.on) tuner(false, { quiet: true, camera: false });
    if (timing?.cal.state.phase === 'listening') timing.stop();
    const after = G.step === 'tour' ? null : stepAfter(G.step);
    if (!after) { close({ done: true }); R.say(W.sayDone); return { ok: true }; }
    G.step = after; G.close = false; gr.gs.step = after;
    if (after === 'tour') { G.tour = 0; gr.gs.tour = 0; }
    if (after === 'tune') G.tuned = false;
    gprefs.set({ gs: { step: after } });
    paintSlate();
    gsCam();
    R.emit('start:gs', { step: after });
    return { ok: true };
  }
  function pause() {
    const was = G.step;
    close({ quiet: false });
    gprefs.set({ gs: { step: was } });
    R.say(W.sayPaused);
  }
  function toShop() {
    // (the sound's kept; the tour waits: the button carries on with it)
    G.step = 'tour'; G.tour = 0; gr.gs.tour = 0;
    close({ quiet: true });
    R.press('shop');
  }

  // the header's button: Getting started, or carry on where it was left
  const gsBtn = h('button.gr-gs-btn', { type: 'button', 'aria-expanded': 'false', onclick: (e) => { e.currentTarget.blur(); R.press('gs'); } }, 'Getting started');
  function paintButton() {
    const g = gprefs.get().gs;
    gsBtn.textContent = !G.step && g.step ? 'Getting started: carry on' : 'Getting started';
    gsBtn.setAttribute('aria-expanded', String(!!G.step));
  }
  const tools = () => R.el.tools;
  function placeButton() { const t = tools(); if (t && !gsBtn.isConnected) t.append(gsBtn); }
  placeButton(); paintButton();

  /* ------------------------------------------------------------------------------------------- the bus */
  const offs = [];
  const spotNow = () => { if (G.step && gr.cam === 'gs') spot(shotOf(G.step, { rect, tour: G.tour, close: G.close, place: roomOf(store.get())?.place }).at); else spot([]); };
  // the camera taken elsewhere while Getting started is up (a click on the gear): it waits, quietly
  offs.push(R.on('cam', (d) => {
    if (G.step && d.to !== 'gs' && d.to !== 'tuner' && d.to !== 'stage') close({ quiet: true });
    if (d.to === 'tuner' || d.from === 'tuner') { spotNow(); if (G.step) { callout.dataset.side = d.to === 'tuner' ? 'left' : G.side; } }
    if (d.to === 'tuner') ensurePanel();
  }));
  offs.push(R.on('rig', () => { placeAt = -1e9; if (G.step === 'sound') { slateKey = ''; paintSlate(); } }));
  const offAudio = app.input?.on?.('audio', () => { if (G.step === 'plug' || G.step === 'time') paintSlate(); });

  // once, by itself: a visitor's first time in the room (a check opens it by hand)
  const g0 = gprefs.get().gs;
  if (!g0.done && !g0.step && visitor()) later(() => { if (!gone && !G.step && !gr.overlay && !R.busy() && gr.world === 'stage') open('plug'); }, 450);

  /* ------------------------------------------------------------------------------------------- the view */
  let tunAt = 0;
  const sticksAt = { step: -1, t: 0 };
  return {
    press(id) {
      if (id === 'gs') { if (G.step) { gsCam(); return { ok: true }; } const g = gprefs.get().gs; return open(g.step || 'plug'); }
      if (id === 'gs:next') { if (!G.step) return { ok: false, error: 'Getting started isn’t up.' }; if (goNow) { goNow(); return { ok: true }; } return next(); }
      if (id === 'gs:skip') return next(true);
      if (id === 'tuner') { const was = gr.tuner.on, now = tuner(); return now !== was ? { ok: true } : { ok: false, error: W.sayTunerWaits }; }
      return false;
    },
    back() {
      if (gr.tuner.on) { tuner(false); return true; }
      if (G.step) { pause(); return true; }
      return false;
    },
    frame(now) {
      if (gone) return;
      placePedal(now);
      placeButton();
      const a = audio(), input = !!a?.state.open;
      // (the jack is lit while the cable's in: the input open)
      if (ring.hidden === input) ring.hidden = !input;
      // the tuner: off for a take (its hold goes with it)
      if (gr.tuner.on && R.busy()) tuner(false, { quiet: true });
      // (the song's tuning undone or changed elsewhere: the tuner follows)
      if (panel && now - tunAt > 500) { tunAt = now; if (panel.tuningId !== tuningId()) panel.setTuning(tuningId()); }
      const rd = panel ? panel.frame(now, gr.tuner.on && input) : null;
      pedal.update(rd, { on: gr.tuner.on, input });
      if (G.step !== 'time' && gr.sticks) gr.sticks = null;
      if (!G.step) return;
      if (G.step === 'plug') {
        // (the front room's answers and its level check change the slate: paintSlate keeps it when nothing did)
        if (front()) paintSlate();
        pickFrame(now);
        level?.frame(now);
        // (Next lights once the strum has held in the window)
        const ok = (level?.state?.good || 0) > 1000 ? '1' : '';
        if (ok !== lastNext) { lastNext = ok; const b = callout.querySelector('.gr-co-next'); if (b) b.classList.toggle('go', !!ok || !level); }
      } else if (G.step === 'time') {
        timing?.frame(now);
        // (the drummer clicks their sticks on the riser with the clicks: the count on the kick head, R.gr.sticks)
        const cs = timing?.cal.state;
        if (cs?.phase === 'listening' && cs.step >= 0) {
          if (sticksAt.step !== cs.step) { sticksAt.step = cs.step; sticksAt.t = now; }
          gr.sticks = { count: cs.step + 1, tap: Math.max(0, 1 - (now - sticksAt.t) / 180) };
        } else if (gr.sticks) { gr.sticks = null; sticksAt.step = -1; }
        const st = timing?.cal.state, ok = st && (st.kept || st.measured) && st.phase !== 'listening' ? '1' : '';
        if (ok !== lastNext) {
          lastNext = ok;
          const b = callout.querySelector('.gr-co-next'), k = b?.querySelector('kbd'), t = callout.querySelector('.gr-co-tkey');
          if (b) b.classList.toggle('go', !!ok);
          if (k) k.hidden = !ok;
          if (t) t.hidden = !!ok || st?.phase === 'listening';
        }
        const tk = callout.querySelector('.gr-co-tkey');
        if (tk && !ok && tk.hidden !== (st?.phase === 'listening')) tk.hidden = st?.phase === 'listening';
      }
    },
    unmount() {
      gone = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      // (never muted after the room goes)
      if (gr.tuner.on) { gr.tuner.on = false; unmute(); }
      unmountGauges();
      for (const off of offs) off();
      offAudio?.();
      offGs?.(); offTarget?.();
      panel?.unmount();
      R.el.strip?.el?.classList.remove('gr-gs-lit');
      callout.replaceChildren(); callout.hidden = true;
      gsBtn.remove();
      delete gr.tuner.reading;
      gr.sticks = null;
      ring.remove(); dim.remove(); pools.remove();
    },
    open: (step) => { open(step); },
    done: () => !!gprefs.get().gs.done,
    tuner: (on) => tuner(on),
    isOpen: () => !!G.step,
    step: () => G.step,
    pedal: () => R.parts.room?.el?.('tuner') || null,
    close: (o = {}) => close(o),
  };
}

