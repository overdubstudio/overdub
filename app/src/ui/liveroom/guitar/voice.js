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

import { h, css } from '../../dom.js';
import { createLevel } from '../../../input/level.js';
import { rigTracks } from '../../../core/liveroom/guitar/rig.js';
import { say as sayLine } from './takes-lines.js';
import { GUITAR_CH, VOICE_CH, voiceOn, splitFor, splitIs, partnersOf, withVoice, dropVoice } from './voice-plans.js';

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
    if (!a?.state?.open || a.state.opening || opening || R.busy() || now - lastTry < 2500) return;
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

  return {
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
    unmount() { meter.remove(); if (mine && audio()?.state?.split) unsplit(); },
  };
}
