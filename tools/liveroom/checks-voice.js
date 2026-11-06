// The live room's checks: singing with the guitar in the front room [guitar room] (ui/liveroom/guitar/voice.js,
// voice-plans.js; the takes stream's hooks in takes.js; docs/ARCHITECTURE.md "The guitar room"). Run by
// tools/liveroom-test.js (ONLY=voice), whose header says what a checks module exports.
//   muted Chromium, a two-channel fake (a voice on input 1, a guitar's plucks on input 2: an interface's mic and
//   instrument inputs): the front room, and Singing: Yes pressed on the stage (the setup's step: a Voice track on input
//   1 with role voice, the guitars on input 2, room.voice 'with'); the input splits by itself (1 to Voice, never
//   through the speakers; 2 to Guitar L, the input's lead); the voice's meter by the mic moves; V films, R records one
//   take onto both tracks in one step by you, lined up, the guitar's the take and its voice in the review; Keep keeps
//   both; a second take kept, ↑ picks take 1 and its voice with it; the other side (D) is the guitar alone, Voice as it
//   was; a third take tossed takes both out; the film is
//   filed under both recordings and cuts as one shot; the voice off lets the input go back to one channel; no page
//   errors. Screenshots tools/.out/liveroom/voice-*.png
import path from 'node:path';
import { openRoom, press, history } from './harness.js';
import { voice, writeWav, rng, mix } from './fake.js';

export const name = 'voice';
export const pages = true;

const SR = 48000;
// the guitar: plucks at uneven times (seeded), so the film's soundtrack has one place it fits
function plucks(seconds, seed = 17) {
  const r = rng(seed), x = new Float32Array(Math.round(seconds * SR));
  let t = 0.1;
  while (t < seconds - 0.3) {
    const f = 98 + r() * 300, i0 = Math.round(t * SR);
    for (let i = 0; i < SR * 0.6 && i0 + i < x.length; i++) x[i0 + i] += 0.4 * Math.exp(-i / (SR * 0.15)) * Math.sin((2 * Math.PI * f * i) / SR);
    t += 0.15 + r() * 0.45;
  }
  return x;
}
// the voice: a sung line all the way, two notes a bar at 92
function sung(seconds) {
  const notes = [], scale = [62, 64, 66, 67, 69, 71, 69, 67];
  for (let k = 0; k * 2 * (60 / 92) < seconds; k++) notes.push([k * 2 + 0.25, scale[k % scale.length], 1.6]);
  return voice(notes, { bpm: 92, seed: 23, peak: -14, tail: 0.5 }).buf;
}

// the front room, then "Singing: Yes, with the guitar" pressed on the stage (front.js, acoustic.js planAcousticVoice):
// one step by you puts in the Voice track on input 1 and the guitars on input 2
const FRONT = async () => {
  const o = window.overdub, st = o.store;
  const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
  if (o.liveRoom.isOpen()) o.liveRoom.close();
  const pl = A.planAcousticRoom(st.get(), {});
  st.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  o.liveRoom.open({ screen: 'guitar' });
  window.__vsaid = [];
  o.liveRoom.on('say', (e) => window.__vsaid.push(e.text));
};
const SING = () => {
  const o = window.overdub, st = o.store, h = st.history.length;
  const r = o.liveRoom.press('front:voice:with');
  const p = st.get(), tr = p.room.tracks || {}, input = (id) => p.tracks.find((t) => t.id === id)?.input?.channel;
  const last = st.history.at(-1);
  return { ok: !!r?.ok, error: r?.error || null, voice: tr.voice, guitarL: tr.guitarL, guitarR: tr.guitarR, room: p.room.voice, inputs: [input(tr.voice), input(tr.guitarL), input(tr.guitarR)], steps: st.history.length - h, by: last?.by, label: last?.label };
};

export async function run(T, ctx) {
  if (!ctx.pages) return;
  const secs = 90;
  const wav = writeWav(path.join(ctx.out, 'voice-two.wav'), { sr: SR, channels: [mix([{ buf: sung(secs), at: 0.2 }], { length: secs * SR }), plucks(secs)] });
  const s = await openRoom('/app/?room', { fake: wav, name: 'voice' });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `voice-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  // (every line the room says, as it says it: the talkback shows one at a time)
  const said = () => E(() => (window.__vsaid || []).slice());
  // the song's two tracks, as the checks read them
  const state = () => E(() => {
    const o = window.overdub, p = o.store.get(), room = p.room || {}, st = o.input.audio.state;
    const clips = (id) => (p.tracks.find((t) => t.id === id)?.clips || []).filter((c) => c.kind === 'audio').map((c) => ({ id: c.id, asset: c.asset, start: c.start, length: c.length, offset: c.offset || 0, tail: c.tail || 0, mute: !!c.mute }));
    const R = document.querySelector('.gr')?.__gr;
    return { voice: clips(room.tracks?.voice), guitar: clips(room.tracks?.guitarL), right: clips(room.tracks?.guitarR), split: st.split, channel: st.channel, channels: st.channels, steps: o.store.history.length, take: R?.gr?.take ? { clip: R.gr.take.clip, voice: R.gr.take.voice, section: R.gr.take.section } : null, last: R?.deck?.state?.last?.take?.track || null };
  });
  // a take: R, a few seconds, Space, the review up
  let shotTake = false, splitR = null;
  async function take(ms = 4200, { side = false } = {}) {
    if (side) await E(() => window.overdub.liveRoom.press('side'));
    else await press(page, 'KeyR');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await page.waitForTimeout(ms);
    if (side) splitR = await E(() => window.overdub.input.audio.state.split);
    if (!shotTake) { shotTake = true; await shot('take'); }
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000);
    await page.waitForTimeout(150);
  }
  try {
    await E(FRONT);
    await waitFor(() => window.overdub.ui.state.liveRoom.screen === 'guitar' && !!document.querySelector('.gr')?.__gr?.parts?.takes, null, 15000).catch(() => {});
    const set = await E(SING);
    T.ok(set.ok && set.room === 'with' && !!set.voice && set.inputs.join() === '1,2,2' && set.steps === 1 && set.by === 'you',
      `Singing: Yes pressed on the stage: room.voice ${set.room}, a Voice track on input ${set.inputs[0]}, the guitars on ${set.inputs[1]} and ${set.inputs[2]}, one step by ${set.by} (“${set.label}”)${set.error ? ` (${set.error})` : ''}`);
    await E(async () => {
      const o = window.overdub;
      await o.engine.start?.();
      await o.input.audio.open({ channel: '1', capture: true });
      o.ui.state.liveRoom.gr && (document.querySelector('.gr').__gr.deck.latency = 0);
    });
    const st0 = await state();
    if (st0.channels < 2) { T.note(`the voice: Chromium's fake capture gave ${st0.channels} channel${st0.channels === 1 ? '' : 's'}, so the page part is skipped; the plans are held in Node (test/unit/acoustic-voice.test.js)`); return; }
    // the input splits by itself, the guitar its lead
    await waitFor((v) => { const sp = window.overdub.input.audio.state.split; return !!sp && sp['1'] === v.voice && sp['2'] === v.guitarL; }, set, 15000).catch(() => {});
    const st1 = await state();
    T.ok(st1.split?.['1'] === set.voice && st1.split?.['2'] === set.guitarL && st1.channel === '2', `the input splits by itself: input 1 to Voice, input 2 to Guitar L, the input's own channel the guitar's (${JSON.stringify(st1.split)}, channel ${st1.channel})`);
    // the voice's meter by the mic
    await page.waitForTimeout(1200);
    const mt = await E(() => {
      const m = document.querySelector('.gr-v-meter'), spot = document.querySelector('.gr-r-spot');
      if (!m) return null;
      const a = m.getBoundingClientRect(), b = spot?.getBoundingClientRect();
      return { hidden: m.hidden, lit: m.querySelectorAll('i.gr-on').length, text: m.querySelector('.gr-r-db')?.textContent, label: m.getAttribute('aria-label'), over: b ? a.left >= b.left && a.right <= b.right + 40 && a.top >= b.top - 10 && a.bottom <= b.bottom : false };
    });
    T.ok(!!mt && !mt.hidden && mt.lit > 0 && mt.over && /dBFS/.test(mt.text || ''), `the voice's meter by the mic: ${mt?.lit} lamps lit, ${mt?.text}, over the spot's boom stand (${mt?.label})`);
    await shot('stage');

    // take 1, filmed
    await press(page, 'KeyV');
    await waitFor(() => window.overdub.input.camera.state.open, null, 10000).catch(() => {});
    const h0 = (await history(page)).length;
    await take();
    const st2 = await state(), H = (await history(page)).slice(h0);
    const [v1] = st2.voice, [g1] = st2.guitar;
    const lined = v1 && g1 && Math.abs(v1.start - g1.start) < 1e-6 && Math.abs(v1.length - g1.length) < 1e-6 && Math.abs(v1.offset - g1.offset) < 1e-6 && v1.tail === g1.tail;
    T.ok(st2.voice.length === 1 && st2.guitar.length === 1 && lined && g1.asset === `${v1.asset}b` && H.length === 1 && H[0].by === 'you',
      `R and Space: one take on both tracks, lined up (from beat ${g1?.start}, ${g1?.length} beats, tail ${g1?.tail}), one step by you (“${H[0]?.label}”)`);
    const lane = await E(() => !!document.querySelector('.grt-tl.grt-two'));
    const line = (await said()).filter((t) => /^(Take \d|.+ is in)/.test(t)).at(-1) || '';
    T.ok(st2.take?.clip === g1?.id && st2.take?.voice === v1?.id && st2.last === set.guitarL && lane && /the voice with it/.test(line),
      `the guitar's is the take (the review's, the deck's), its voice in the review beside it (“${line}”)`);
    await shot('review');
    await waitFor(() => !!window.overdub.input.camera.state.last, null, 20000).catch(() => {});
    await page.waitForTimeout(800);
    const film = await E(async (a) => {
      const o = window.overdub, F = o.input.camera.footage;
      const fg = await F.of(a.g), fv = await F.of(a.v);
      const { cutOf } = await import('/app/src/video/cut.js');
      const c = cutOf(o.store.get(), (x) => F.peek(x));
      return { same: !!fg && fg.id === fv?.id, sync: fg?.sync, at: fg?.at, shots: c.shots.length, layouts: c.segments.map((x) => x.layout) };
    }, { g: g1?.asset, v: v1?.asset });
    T.ok(film.same && film.shots === 2 && !film.layouts.includes('split') && film.layouts.includes('one'),
      `the take on film: one film under both recordings (sync ${film.sync}, at ${film.at} s); the cut shows it once (${film.layouts.join(', ')}), never the same film side by side`);
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    const st3 = await state();
    T.ok(st3.voice.length === 1 && st3.guitar.length === 1 && !st3.voice[0].mute && !st3.guitar[0].mute && !st3.take, `Keep keeps both (${st3.voice.length} on Voice, ${st3.guitar.length} on Guitar L)`);

    // take 2, kept; ↑ picks take 1, its voice with it
    await take();
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    await E(() => window.overdub.liveRoom.press('take:up'));
    await page.waitForTimeout(200);
    const st4 = await state();
    const plays = (xs) => xs.filter((c) => !c.mute).map((c) => c.asset).join();
    T.ok(st4.guitar.length === 2 && st4.voice.length === 2 && plays(st4.guitar) === `${plays(st4.voice)}b` && plays(st4.voice) === v1.asset,
      `a second take kept, ↑ picks take 1: its guitar and its voice play, take 2's both go quiet (${plays(st4.guitar)} / ${plays(st4.voice)})`);

    // the other side: the guitar alone, the voice sung with the left take stays
    await take(4200, { side: true });
    await press(page, 'Enter');
    await page.waitForTimeout(500);
    const stR = await state();
    T.ok(splitR?.['2'] === set.guitarR && stR.right.length === 1 && JSON.stringify(stR.voice) === JSON.stringify(st4.voice) && JSON.stringify(stR.guitar) === JSON.stringify(st4.guitar),
      `the other side (D) is the guitar alone: input 2 to Guitar R while it records (${JSON.stringify(splitR)}), its take on Guitar R, Voice as it was (${stR.voice.length} takes, ${plays(stR.voice)} playing)`);
    await E(() => window.overdub.liveRoom.press('stop'));

    // take 3, tossed: both out, the song as it was
    const before = JSON.stringify([stR.voice, stR.guitar]);
    await take();
    const st5 = await state();
    await E(() => window.overdub.liveRoom.press('toss'));
    await page.waitForTimeout(300);
    const st6 = await state(), tossed = (await said()).filter((t) => /^Tossed/.test(t)).at(-1) || '';
    T.ok(st5.voice.length === 3 && JSON.stringify([st6.voice, st6.guitar]) === before && /its voice/.test(tossed), `a third take, tossed: the guitar's and the voice's both out, the song as it was (“${tossed}”)`);

    // the voice off: the input goes back to one channel (the setup refuses it once there's a take, so the room's field
    // by hand, as the control room would)
    const off = await E(() => window.overdub.store.dispatch([{ type: 'room.set', patch: { voice: 'none' } }], { by: 'you' }).ok);
    T.ok(off, 'room.set takes voice: none');
    await waitFor(() => !window.overdub.input.audio.state.split && window.overdub.input.audio.state.open, null, 15000).catch(() => {});
    const st7 = await state(), hidden = await E(() => document.querySelector('.gr-v-meter')?.hidden);
    T.ok(!st7.split && hidden === true, `the voice off: the input is one channel again (${st7.channel}), the voice's meter gone`);
    await E(() => window.overdub.liveRoom.close());
    await page.waitForTimeout(300);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `singing with it: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    T.ok(false, `singing with it: ${String(e?.message || e).split('\n')[0]}`);
    await shot('fail');
  } finally { await s.close(); }
}
