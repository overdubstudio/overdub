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
//   errors. Then singing over the guitar, with the two-device shim (fake.js twoDevices: a Scarlett and the MacBook's own
//   mic): a guitar take on the interface; ⇧V asks for headphones and N records nothing; ⇧V and Y count a voice take in
//   on the built-in mic, singing set over the guitar in the take's one step, the input back on the Scarlett once it's
//   in; a second doesn't ask, both kept, ↑ picks take 1; Esc mid-take puts the input back and nothing in; Yes, with the
//   guitar stays refused after a take. Screenshots tools/.out/liveroom/voice-*.png, voice-over-*.png
import path from 'node:path';
import { openRoom, press, history } from './harness.js';
import { voice, writeWav, rng, mix, twoDevices } from './fake.js';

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
  await singWith(T, ctx);
  await singOver(T, ctx);
}

async function singWith(T, ctx) {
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

// Singing over the guitar (docs/research/SINGING-SHEET.md §4.2-§4.5): the two-device shim (fake.js twoDevices: the
// Scarlett playing the guitar's plucks, the MacBook's own mic a sung line at −18 dBFS); the front room, a guitar take
// on the interface, kept; ⇧V asks for headphones first and records nothing on N; ⇧V and Y count a voice take in on the
// built-in mic (singing set over the guitar in the take's one step), the input back on the Scarlett once it's in;
// Keep; a second voice take doesn't ask, both kept, the newest playing, ↑ picks take 1; a third tossed with Esc while
// it records puts the input back and the song as it was; Yes, with the guitar stays refused after a take.
async function singOver(T, ctx) {
  const secs = 90;
  const wav = writeWav(path.join(ctx.out, 'voice-over.wav'), { sr: SR, channels: [plucks(secs, 29)] });
  const s = await openRoom('/app/?room', { fake: wav, name: 'voice-over', init: [twoDevices, { micPeak: -18 }] });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `voice-over-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  const said = () => E(() => (window.__vsaid || []).slice());
  const lastSaid = async (re) => (await said()).filter((t) => re.test(t)).at(-1) || '';
  const state = () => E(() => {
    const o = window.overdub, p = o.store.get(), room = p.room || {}, st = o.input.audio.state, R = document.querySelector('.gr')?.__gr;
    const clips = (id) => (p.tracks.find((t) => t.id === id)?.clips || []).filter((c) => c.kind === 'audio').map((c) => ({ id: c.id, asset: c.asset, start: c.start, length: c.length, mute: !!c.mute, name: c.name || '' }));
    return {
      voice: room.voice || 'none', voiceClips: clips(room.tracks?.voice), guitar: clips(room.tracks?.guitarL), label: st.label, kind: st.inputKind, open: st.open, monitoring: st.monitoring,
      run: o.ui.state.liveRoom.run, overlay: R?.gr.overlay || null, take: R?.gr.take ? { side: R.gr.take.side, clip: R.gr.take.clip, track: R.gr.take.track } : null,
      steps: o.store.history.length, mic: window.__twoDevices?.mic || 0, away: !!R?.gr.voiceAway, card: o.ui.state.liveRoom.card,
      outputs: JSON.parse(localStorage.getItem('overdub:room') || '{}').outputs || {},
      title: document.querySelector('.gr-sheet[data-sheet="review"] h2')?.textContent || '',
    };
  });
  // a take: the key, a few seconds once it records, Space, the review up
  async function take(key, ms = 4200) {
    await press(page, key);
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await page.waitForTimeout(ms);
    const during = await state();
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000);
    await page.waitForTimeout(150);
    return during;
  }
  const home = () => waitFor(() => { const st = window.overdub.input.audio.state; return st.open && st.label === 'Scarlett Solo USB' && !document.querySelector('.gr')?.__gr?.gr.voiceAway; }, null, 15000).catch(() => {});
  try {
    await E(FRONT);
    await waitFor(() => window.overdub.ui.state.liveRoom.screen === 'guitar' && !!document.querySelector('.gr')?.__gr?.parts?.takes, null, 15000).catch(() => {});
    await E(async () => {
      const o = window.overdub;
      await o.engine.start?.();
      await o.input.audio.openBest({ role: 'instrument', capture: true });
      document.querySelector('.gr').__gr.deck.latency = 0;
    });
    const st0 = await state();
    const devs = await E(async () => (await window.overdub.input.audio.devices()).map((d) => `${d.label} (${d.kind})`));
    T.ok(st0.open && st0.label === 'Scarlett Solo USB' && st0.kind === 'interface' && devs.includes('MacBook Pro Microphone (mic)'),
      `two inputs, as a MacBook with a Scarlett has: ${devs.join(', ')}; the guitar opens on ${st0.label} (${st0.kind})`);

    // a guitar take on the interface, kept
    await take('KeyR');
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    const st1 = await state();
    T.ok(st1.guitar.length === 1 && st1.voice === 'none' && st1.label === 'Scarlett Solo USB' && st1.mic === 0, `a guitar take on the Scarlett, kept (${st1.guitar.length} on Guitar L), the MacBook’s mic never opened`);

    // ⇧V: headphones first; N records nothing
    const h0 = st1.steps;
    await press(page, 'Shift+KeyV');
    await page.waitForTimeout(300);
    const ask = await state(), askLine = await lastSaid(/^Headphones on/);
    await shot('phones');
    T.ok(ask.overlay === 'phones' && ask.run === 'idle' && ask.mic === 0 && ask.steps === h0 && askLine === 'Headphones on? On speakers the guitar gets into the mic.',
      `⇧V on the part asks first, and nothing counts in (“${askLine}”; the run ${ask.run}, ${ask.steps - h0} steps)`);
    await press(page, 'KeyN');
    await page.waitForTimeout(300);
    const no = await state(), noLine = await lastSaid(/needs headphones/);
    T.ok(no.overlay === null && no.run === 'idle' && no.mic === 0 && no.steps === h0 && noLine === 'A voice take needs headphones: on speakers the guitar gets into the mic.' && no.outputs.default === 'speakers',
      `on speakers nothing records (“${noLine}”), the answer kept for the output as the kitchen keeps it (${JSON.stringify(no.outputs)})`);

    // ⇧V and Y: the voice take, on the built-in mic
    await press(page, 'Shift+KeyV');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'phones', null, 5000).catch(() => {});
    await press(page, 'KeyY');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await page.waitForTimeout(4200);
    const rec1 = await state();
    await shot('take');
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000);
    await page.waitForTimeout(200);
    const rv1 = await state(), in1 = await lastSaid(/^Voice take/);
    T.ok(rec1.label === 'MacBook Pro Microphone' && rec1.kind === 'mic' && !rec1.monitoring && rec1.mic >= 1 && rec1.voice === 'over' && rec1.outputs.default === 'headphones',
      `Y counts the voice take in on ${rec1.label} (${rec1.kind}, monitoring ${rec1.monitoring ? 'on' : 'off'}), singing set over the guitar; the output kept as headphones`);
    T.ok(rv1.take?.side === 'V' && rv1.voiceClips.length === 1 && rv1.voiceClips[0].name.endsWith('· voice 1') && rv1.steps === h0 + 1 && /voice take 1$/.test(rv1.title) && /^Voice take 1 is in: .+, \d:\d\d\. Keep it\?$/.test(in1),
      `it lands as one step by you, singing over the guitar and the take together (“${rv1.voiceClips[0]?.name}”, the review: “${rv1.title}”; “${in1}”)`);
    await home();
    const back1 = await state();
    T.ok(back1.label === 'Scarlett Solo USB' && back1.kind === 'interface' && !back1.away, `the input goes back to the guitar’s once the take’s in (${back1.label})`);
    await shot('review');
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    const kept1 = await lastSaid(/^Kept/);
    T.ok(/voice take\.$/.test(kept1), `Keep (“${kept1}”)`);

    // a second voice take: no question this visit
    const rec2 = await take('Shift+KeyV');
    const rv2 = await state();
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    await home();
    const st2 = await state();
    const plays = (xs) => xs.filter((c) => !c.mute).map((c) => c.asset);
    const card = await E(async () => {
      const { readRoom } = await import('/app/src/core/liveroom/session.js');
      const v = readRoom(window.overdub.store.get()), c = v.parts[0];
      return { V: c.takes.V.length, playing: c.playing.V, L: c.takes.L.length };
    });
    // (the takes by their names: the clips sit on the track in the order the take folder left them)
    const named = (xs, k) => xs.find((c) => c.name.endsWith(`· voice ${k}`))?.asset;
    T.ok(rec2.overlay !== 'phones' && rec2.label === 'MacBook Pro Microphone' && rv2.take?.side === 'V' && st2.voiceClips.length === 2 && plays(st2.voiceClips).length === 1 && plays(st2.voiceClips)[0] === named(st2.voiceClips, 2) && card.V === 2 && card.L === 1 && st2.label === 'Scarlett Solo USB',
      `a second voice take doesn’t ask; both kept (the part: L ${card.L}, V ${card.V}), the newest playing, the input back on ${st2.label}`);
    // ↑ on the stage picks voice take 1
    await press(page, 'ArrowUp');
    await page.waitForTimeout(300);
    const st3 = await state(), pick = await lastSaid(/voice take \d plays/);
    T.ok(plays(st3.voiceClips).length === 1 && plays(st3.voiceClips)[0] === named(st3.voiceClips, 1) && plays(st3.guitar).length === 1, `↑ picks voice take 1, the guitar as it was (“${pick}”)`);

    // a third, tossed with Esc while it records
    const before = JSON.stringify(st3.voiceClips);
    await press(page, 'Shift+KeyV');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await page.waitForTimeout(1500);
    const rec3 = await state();
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle', null, 10000).catch(() => {});
    await home();
    const st4 = await state();
    T.ok(rec3.label === 'MacBook Pro Microphone' && JSON.stringify(st4.voiceClips) === before && st4.label === 'Scarlett Solo USB' && st4.kind === 'interface',
      `Esc while a voice take records: nothing goes in, the input back on ${st4.label}`);

    // Again the moment a voice take lands, the guitar's input still on its way back (an interface takes a moment to open):
    // the next take is on the mic all through, and the guitar's input comes back after it
    await E(() => {
      const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
      window.__gum = gum;
      md.getUserMedia = async (c) => { const s = await gum(c); if (s.getAudioTracks()[0]?.label === 'Scarlett Solo USB') await new Promise((r) => setTimeout(r, 700)); return s; };
    });
    await take('Shift+KeyV');
    const inFlight = await state();
    await press(page, 'KeyR');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await page.waitForTimeout(1500);
    const again = await state();
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle', null, 10000).catch(() => {});
    await home();
    await page.waitForTimeout(900);
    const st5 = await state();
    await E(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
    T.ok(inFlight.label === 'MacBook Pro Microphone' && again.label === 'MacBook Pro Microphone' && st5.label === 'Scarlett Solo USB' && !st5.away,
      `Again straight after a voice take, the guitar's input still opening: the take is on ${again.label}, and after it the input is ${st5.label}`);

    // Sing a line at the setup, then Esc and a take before its eight seconds are up (once with the mic open, once still
    // opening): closing the setup ends the listen, so the take counts in and records on its own input.
    // (nothing here goes by the clock: the mic opens when the check says so, and a wait ends when the room is recording
    // and has no input left to change, however slow the machine; its limit is only for a room that's stuck)
    await E(() => {
      const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
      window.__gum = gum;
      window.__mic = { asked: 0, open: () => {}, hold: null };
      window.__holdMic = () => { window.__mic.hold = new Promise((r) => { window.__mic.open = r; }); };
      md.getUserMedia = async (c) => { const s = await gum(c); if (s.getAudioTracks()[0]?.label === 'MacBook Pro Microphone') { window.__mic.asked++; await window.__mic.hold; } return s; };
    });
    const STUCK = 60000;
    const asked = () => E(() => window.__mic.asked);
    const askedPast = (n) => waitFor((k) => window.__mic.asked > k, n, STUCK);
    const isIdle = () => waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle', null, STUCK).catch(() => {});
    const isHome = () => waitFor(() => { const st = window.overdub.input.audio.state; return st.open && st.label === 'Scarlett Solo USB' && !document.querySelector('.gr')?.__gr?.gr.voiceAway; }, null, STUCK).catch(() => {});
    const recording = async () => {
      await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, STUCK).catch(() => {});
      await E(() => document.querySelector('.gr').__gr.voice.settled());
      return state();
    };
    const cutShort = [];
    for (const [wait, key] of [[true, 'Shift+KeyV'], [false, 'Shift+KeyV'], [true, 'KeyR'], [false, 'KeyR']]) {
      const n = await asked();
      await press(page, 'KeyO');
      await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'front', null, STUCK);
      if (!wait) await E(() => window.__holdMic());
      await press(page, 'KeyS');
      if (wait) await waitFor(() => window.overdub.input.audio.state.label === 'MacBook Pro Microphone', null, STUCK);
      else await askedPast(n);
      const on = await E(() => !!document.querySelector('.gr').__gr.gr.front.sing);
      await press(page, 'Escape');
      const off = await E(() => !document.querySelector('.gr').__gr.gr.front.sing);
      await press(page, key);
      await E(() => window.__mic.open());
      const z = await recording();
      cutShort.push({ on, off, run: z.run, label: z.label, want: key === 'KeyR' ? 'Scarlett Solo USB' : 'MacBook Pro Microphone' });
      await press(page, 'Escape');
      await isIdle();
      await isHome();
      cutShort.at(-1).after = (await state()).label;
    }
    T.ok(cutShort.every((x) => x.on && x.off && x.run === 'take' && x.label === x.want && x.after === 'Scarlett Solo USB'),
      `Sing a line, Esc, then ⇧V or R within its eight seconds: the take records on its own input (${cutShort.map((x) => `listening after Esc ${!x.off}, the run ${x.run} on ${x.label}, then ${x.after}`).join('; ')})`);

    // ⇧V, Esc and ⇧V again while the mic is still opening: the second take counts in and records
    const n0 = await asked();
    await E(() => window.__holdMic());
    await press(page, 'Shift+KeyV');
    await askedPast(n0);
    const v1 = await state();
    await press(page, 'Escape');
    await isIdle();
    await press(page, 'Shift+KeyV');
    await E(() => window.__mic.open());
    const v2 = await recording();
    await press(page, 'Escape');
    await isIdle();
    await isHome();
    const v3 = await state();
    await E(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
    T.ok(v1.run === 'count' && v2.run === 'take' && v2.label === 'MacBook Pro Microphone' && v3.label === 'Scarlett Solo USB', `⇧V, Esc, ⇧V while the mic is still opening: the second take records (the run ${v2.run} on ${v2.label}), then the input is ${v3.label}`);

    // Yes, with the guitar stays refused once there's a take
    const w = await E(() => { const o = window.overdub, r = o.liveRoom.press('front:voice:with'); return { ok: !!r?.ok, error: r?.error || '', voice: o.store.get().room.voice }; });
    T.ok(!w.ok && w.voice === 'over' && /there’s a take/.test(w.error), `Yes, with the guitar is refused after a take (“${w.error}”)`);
    await E(() => window.overdub.liveRoom.close());
    await page.waitForTimeout(300);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `singing over it: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    const z = await state().catch(() => null), last = (await said().catch(() => [])).slice(-3);
    T.ok(false, `singing over it: ${String(e?.message || e).split('\n')[0]} (${z ? `the run ${z.run}, ${z.overlay || 'nothing'} up, the input ${z.open ? z.label : 'closed'}` : 'no page'}; said last: ${last.join(' / ')})`);
    await shot('fail');
  } finally { await s.close(); }
  await phonesByName(T, ctx);
}

// an output whose name says headphones (the MacBook's jack lists as External Headphones): no question, the take counts in
async function phonesByName(T, ctx) {
  const wav = writeWav(path.join(ctx.out, 'voice-phones.wav'), { sr: SR, channels: [plucks(30, 31)] });
  const s = await openRoom('/app/?room', { fake: wav, name: 'voice-phones', init: [twoDevices, { micPeak: -18, out: 'External Headphones' }] });
  const { page, E } = s;
  try {
    await E(FRONT);
    await page.waitForFunction(() => !!document.querySelector('.gr')?.__gr?.parts?.takes, null, { timeout: 15000 }).catch(() => {});
    await E(async () => {
      const o = window.overdub, st = o.store, R = document.querySelector('.gr').__gr;
      await o.engine.start?.();
      await o.input.audio.openBest({ role: 'instrument', capture: true });
      R.deck.latency = 0;
      const PP = await import('/app/src/ui/liveroom/guitar/parts-plans.js');
      const np = PP.planNewPart(st.get(), { bars: 4 });
      st.dispatch(np.ops, { by: 'you' });
      st.dispatch([{ type: 'asset.add', asset: { id: 'a_phones_g', name: 'take', sr: 48000, duration: 6, channels: 1 } }, { type: 'clip.add', track: st.get().room.tracks.guitarL, clip: { kind: 'audio', start: np.start, length: np.length, asset: 'a_phones_g' } }], { by: 'you' });
      o.ui.state.liveRoom.card = np.section;
    });
    await page.waitForTimeout(400);
    await press(page, 'Shift+KeyV');
    await page.waitForFunction(() => ['count', 'take'].includes(window.overdub.ui.state.liveRoom.run), null, { timeout: 10000, polling: 50 }).catch(() => {});
    const r = await E(() => ({ run: window.overdub.ui.state.liveRoom.run, overlay: document.querySelector('.gr').__gr.gr.overlay, asked: (window.__vsaid || []).some((t) => /^Headphones on/.test(t)) }));
    await press(page, 'Escape');
    await page.waitForFunction(() => window.overdub.input.audio.state.label === 'Scarlett Solo USB' && !document.querySelector('.gr')?.__gr?.gr.voiceAway, null, { timeout: 10000, polling: 50 }).catch(() => {});
    const back = await E(() => window.overdub.input.audio.state.label);
    T.ok(['count', 'take'].includes(r.run) && r.overlay !== 'phones' && !r.asked && back === 'Scarlett Solo USB', `an output named External Headphones: ⇧V counts straight in, no question (${r.run}); Esc and the input’s back on ${back}`);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `headphones by name: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    T.ok(false, `headphones by name: ${String(e?.message || e).split('\n')[0]}`);
  } finally { await s.close(); }
}
