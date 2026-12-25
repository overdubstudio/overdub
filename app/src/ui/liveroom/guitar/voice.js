// Singing with the guitar [ui; the guitar room's voice, beside the frame like the camera, not a stream] (AJ,
// 2026-11-05: "I also have a plugin one and will sing w/ it"). While the room's voice is on (room.voice 'with', the
// setup's step: ./voice-plans.js voiceOn), the input stays split two ways (input/audioin.js open's split): input 1, the
// mic, to the Voice track, never through the speakers (you hear yourself in the air; the interface's direct monitor
// is there for headphones); input 2, the guitar, to the side a take records (gr.monitorSide, else Guitar L), through
// its strip as ever, and the input's lead (the stage's meter, the tuner, the tape and the film's sound follow the
// guitar). So R records both: the recorder makes a take on each channel in the one step, and the takes stream treats
// them as one take (./voice-plans.js withVoice). The other side (D) is the guitar alone: its split take's voice goes
// back out in the same step (dropVoice), so the voice sung with the left take is the part's. With the voice off, an input this split is let go back to one channel
// (the one that moves on the first strum, as the room always had it). On a one-channel input there's nothing to split:
// a take is the guitar alone, and the room says so once.
//
// The stage shows the voice's level by the mic (the spot's boom stand in the front room; under the input meter with an
// amp), from the input's channel 1 (audio.levels()), while the voice is on.
//
//   mountVoice(R) -> voice   (./index.js: R.voice)
//     voice.on() -> bool                       the voice is on in this song
//     voice.arm(track) -> Promise<{ ok, split }>   before a take onto `track`: the input split for it (reopened when it
//                                              isn't already); split false when the voice is off or can't be split
//     voice.peak() -> 0..1 | null              the voice's channel's peak now (null: the voice off, the input closed)
//     voice.partner(track, clip) -> clip id | null   the voice sung over that guitar clip
//     voice.follow(ops) -> ops                 ./voice-plans.js withVoice on the song now
//     voice.drop(txn id) -> ops                ./voice-plans.js dropVoice for that step (the other side's take: the
//                                              guitar alone)
//     voice.frame(now), voice.unmount()   (unmount: an input this module split is one channel again)
//   The voice device, for a voice-only take (a part's V side, ./takes.js) and the setup's Sing a line (./front.js)
//   (docs/research/SINGING-SHEET.md §4.3): the room holds one input at a time, so the input reopens on it and back.
//     voice.device() -> Promise<{ id, label, channel, kind, why } | null>   which one (./voice-plans.js voiceDeviceOf:
//                                              gprefs.voiceInput, else the MacBook's mic)
//     voice.devices() -> Promise<[{ id, label, kind }]>   every input the browser lists (the setup's choice)
//     voice.away({ still }) -> Promise<{ ok, dev?, line?, gone? }>   the input on the voice device (monitoring off for
//                                              it), the guitar's input as it was remembered once; still(): asked after
//                                              the device list comes in (false: nothing opens, gone)
//     voice.home() -> Promise   the guitar's input back as it was (a plugged-in interface on its channel; one that
//                                              wasn't open: the room's choice, livepath.js chooseInput)
//                                              (away and home run one at a time, in the order asked: an Again the moment
//                                              a voice take lands waits for the guitar's input, then takes the mic)
//     voice.settled() -> Promise   once the last of them asked for is done
//     voice.isAway() -> bool    the input is on the voice device (gr.voiceAway: the split above leaves it alone)

import { h, css } from '../../dom.js';
import { createLevel } from '../../../input/level.js';
import { rigTracks } from '../../../core/liveroom/guitar/rig.js';
import { say as sayLine } from './takes-lines.js';
import { GUITAR_CH, VOICE_CH, voiceOn, splitFor, splitIs, partnersOf, withVoice, dropVoice, voiceDeviceOf } from './voice-plans.js';
import { voiceOf } from '../../../core/liveroom/guitar/acoustic.js';

const CSS = `
.gr-v-meter { gap: 6px; padding: 4px 7px; font-size: 9px; }
.gr-v-meter .gr-r-leds i { width: 4px; height: 10px; }
.gr-v-meter .gr-r-db { min-width: 52px; font-size: 10px; }
`;
const LEDS = 16, FLOOR = -48, STEP = 3;   // -48 to 0 dBFS, 3 dB a lamp

export function mountVoice(R) {
  css('gr-voice', CSS);
  const { app, store, gr } = R;
  const audio = () => app.input?.audio || null;
  const leds = Array.from({ length: LEDS }, (_, i) => h('i' + (FLOOR + i * STEP >= -3 ? '.gr-r-over' : '')));
  const dbEl = h('span.gr-r-db', '–');
  const meter = h('div.gr-r-meter.gr-v-meter', { role: 'meter', 'aria-label': 'Voice level, input 1', 'aria-valuemin': FLOOR, 'aria-valuemax': 0, hidden: true, dataset: { voice: '' } }, 'VOICE', h('span.gr-r-leds', leds), dbEl);
  const level = createLevel();
  let mine = false;          // the split open now is this module's
  let opening = null;        // a reopen on its way
  let lastTry = -1e9, lastPlace = -1e9, lastKeep = -1e9, shown = { n: -1, text: '', on: null };

  const guitarNow = () => gr.monitorSide || rigTracks(store.get())[0] || null;

  async function split(guitar) {
    const a = audio(), p = store.get(), sp = splitFor(p, guitar);
    if (!a || !sp) return false;
    if (a.state.open && splitIs(a.state.split, sp)) return true;
    if (a.state.open && a.state.channels < 2) { once('gtake.voice.one'); return false; }
    if (opening) { await opening.catch(() => {}); if (a.state.open && splitIs(a.state.split, sp)) return true; }
    lastTry = performance.now();
    opening = a.open({ device: a.state.deviceId || '', split: sp, capture: true, role: 'instrument' });
    try { await opening; mine = true; } catch (e) { console.warn('guitar room: the voice’s input', e?.message || e); return false; } finally { opening = null; }
    if (a.state.channels < 2) { once('gtake.voice.one'); return false; }
    return splitIs(a.state.split, sp);
  }
  // the voice off: an input this module split goes back to one channel, the one that moves
  async function unsplit() {
    const a = audio();
    mine = false;
    if (!a?.state?.open || !a.state.split) return;
    lastTry = performance.now();
    try { opening = a.open({ device: a.state.deviceId || '', channel: String(GUITAR_CH), capture: true, role: 'instrument', listen: true }); await opening; } catch (e) { console.warn('guitar room: the input', e?.message || e); } finally { opening = null; }
  }
  function once(id) {
    if (gr.said[id]) return;
    gr.said[id] = true;
    sayLine(R, id);
  }

  // the input follows the song's voice, between takes (a take arms it itself, ./takes.js)
  function keep(now) {
    if (now - lastKeep < 250) return;
    lastKeep = now;
    const a = audio();
    // (a voice take's input on the voice device, ./takes.js: the takes stream puts the guitar's back, then this splits it)
    if (!a?.state?.open || a.state.opening || opening || R.busy() || gr.voiceAway || now - lastTry < 2500) return;
    const p = store.get();
    if (voiceOn(p)) {
      const sp = splitFor(p, guitarNow());
      if (sp && !splitIs(a.state.split, sp)) split(guitarNow());
    } else if (mine && a.state.split) unsplit();
  }

  // the meter by the mic
  function place(now) {
    if (now - lastPlace < 500 && meter.isConnected) return;
    lastPlace = now;
    const room = R.parts.room, gear = R.el.stage.gear;
    if (!meter.isConnected) gear.append(meter);
    const spot = room?.el?.('cab'), box = room?.rect?.('cab');
    let x, y;
    if (spot?.classList?.contains('gr-r-spot') && box) {
      // (the spot's boom stand: its mic's head at about 0.65 of the spot across, a fifth down; the meter over it)
      x = box.x + box.w * 0.47; y = box.y + box.h * 0.2;
    } else {
      const m = room?.rect?.('meter') || { x: 76, y: 22, h: 22 };
      x = m.x; y = m.y + m.h + 8;
    }
    meter.style.left = `${Math.round(x)}px`;
    meter.style.top = `${Math.round(y)}px`;
  }
  function draw(now) {
    const on = voiceOn(store.get());
    if (on !== shown.on) { shown.on = on; meter.hidden = !on; }
    if (!on) return;
    place(now);
    const a = audio(), open = !!a?.state?.open;
    let pk = null;
    if (open) { try { pk = a.levels?.()?.[VOICE_CH - 1]?.peak ?? null; } catch { pk = null; } }
    const st = level.push(pk ?? 0, now);
    const db = open && pk != null ? st.db : -100, hold = open && pk != null ? st.hold : -100;
    const n = leds.reduce((k, _, i) => k + (FLOOR + i * STEP <= db ? 1 : 0), 0);
    if (n !== shown.n) { shown.n = n; leds.forEach((l, i) => l.classList.toggle('gr-on', i < n)); }
    const text = !open ? 'no input' : hold > FLOOR ? `${Math.round(hold) < 0 ? '−' : ''}${Math.abs(Math.round(hold))} dBFS` : '–';
    if (text !== shown.text) { shown.text = text; dbEl.textContent = text; meter.setAttribute('aria-valuetext', text); meter.setAttribute('aria-valuenow', String(Math.round(Math.max(FLOOR, hold)))); }
  }

  /* ------------------------------------------------------------------------------------------- the voice device */
  let home = null;   // the guitar's input before the voice device opened: { open, device, channel, monitoring }
  // one at a time, in the order asked. An input takes a moment to open, and until it has audio.state is still the last
  // one's: an away() that read it then remembered the mic as the guitar's input, and took it for already open
  let turns = Promise.resolve(), aways = 0;
  const inTurn = (fn) => { const r = turns.then(fn); turns = r.catch(() => {}); return r; };
  async function devices() { try { return (await audio()?.devices?.()) || []; } catch { return []; } }
  async function device() { return voiceDeviceOf(await devices(), { pref: R.gprefs.get().voiceInput, voice: voiceOf(store.get()) }); }
  function away(o = {}) {
    aways++;
    return inTurn(() => { aways--; return goAway(o); });
  }
  async function goAway({ still = () => true } = {}) {
    if (!still()) return { ok: false, gone: true };
    const a = audio();
    if (!a) return { ok: false, line: 'gtake.input' };
    const dev = await device();
    if (!still()) return { ok: false, gone: true };
    if (!dev) return { ok: false, line: 'gtake.vnomic' };
    if (!home) home = { open: !!a.state.open, device: a.state.deviceId || '', channel: String(a.state.channel || '1'), monitoring: !!a.state.monitoring };
    gr.voiceAway = true;
    const ch = String(dev.channel || 1);
    if (a.state.open && !a.state.split && a.state.realId === dev.id && String(a.state.channel) === ch) return { ok: true, dev };
    // (never through the speakers: monitoring off for this open, as a mic's always is; the picker follows it for the
    // take, so the recorder records what's open, and goes back with the guitar's input)
    try { await (opening || Promise.resolve()).catch(() => {}); await a.open({ device: dev.id, channel: ch, capture: true, role: 'instrument', monitor: false }); } catch (e) { console.warn('guitar room: the voice’s mic', e?.message || e); }
    if (!a.state.open || (a.state.realId && a.state.realId !== dev.id)) return { ok: false, line: 'gtake.vmic', dev };
    return { ok: true, dev };
  }
  const goHome = () => inTurn(comeHome);
  async function comeHome() {
    const was = home;
    home = null;
    const a = audio();
    if (!a || !was) { if (!aways) gr.voiceAway = false; return; }
    try {
      if (was.open && was.device) await a.open({ device: was.device, channel: was.channel, capture: true, role: 'instrument', monitor: was.device === a.state.realId ? was.monitoring : 'auto' });
      else await a.openBest?.({ role: 'instrument', capture: true });
    } catch (e) { console.warn('guitar room: the guitar’s input back', e?.message || e); } finally { if (!aways) gr.voiceAway = false; }
    lastTry = performance.now() - 2000;
    try { R.remonitor?.(); } catch { /* fine */ }
  }

  return {
    device, devices, away, home: goHome, settled: () => turns, isAway: () => !!gr.voiceAway,
    on: () => voiceOn(store.get()),
    async arm(track) {
      if (!voiceOn(store.get())) return { ok: true, split: false };
      const ok = await split(track);
      return { ok: true, split: ok };
    },
    peak() {
      const a = audio();
      if (!a?.state?.open || !voiceOn(store.get())) return null;
      try { return a.levels?.()?.[VOICE_CH - 1]?.peak ?? null; } catch { return null; }
    },
    partner(track, clip) { return partnersOf(store.get(), { track, clip })[0]?.id || null; },
    follow: (ops) => withVoice(store.get(), ops),
    drop: (txn) => dropVoice(store.get(), store.history.find((x) => x.id === txn) || null),
    frame(now) {
      try { keep(now); } catch (e) { console.error('guitar room: the voice’s input', e); }
      try { draw(now); } catch (e) { console.error('guitar room: the voice’s meter', e); }
    },
    // (out of the room, the input is one channel again: the studio records what its tracks ask for)
    unmount() { meter.remove(); if (home) goHome(); else if (mine && audio()?.state?.split) unsplit(); },
  };
}
