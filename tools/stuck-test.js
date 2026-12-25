// Stop: nothing may keep sounding after it, and it stops only what was asked (app/src/engine/engine.js, "Stop" and "The
// polite stop"; the watchdog in app/src/kernel/host.js). The kernel host's own rules, and the fuzz of its queue, are
// test/unit/stuck.test.js. Here, the studio:
//   1. Live keys, on the REAL clock (render quanta turn as they do under a player): a key let go before the engine was
//      up never sounds; musical typing lets go on blur, on Cmd let go (macOS sends no keyup) and when the page hides,
//      offs in the same quantum as their ons included.
//   The rest on the fast clock (tools/fast-clock.js), which is held first to being live to the app and not an export:
//   2. Every instrument at once, on long overlapping chords, a pitch that overlaps itself and sixteenths, stopped after
//      seeks, loops, tempo changes, replays, auditions and stop-plays: 1 s on nothing is held, 5 s on all is silent,
//      and the watchdog never had to step in. Then, on every kernel: a tap inside one quantum lets go by its own off,
//      and the watchdog catches a note-on the host never knew of.
//   3. The polite stop: the tail rings, then goes (below -60 dBFS within 3.5 s); a key played through it and Play
//      during it carry on.
//   4. The song's end: a bar after the last note, back to the marker, but not under a take, past the end or in a loop.
//   5. Only what was asked: the chord you hold outlives the song's end and an agent's stop and play, your own Stop lets
//      it go; Play waiting on the killswitch loses to the killswitch, Space and a cancelled count; a take and your own
//      playback outlive an agent's play; a monitored guitar coming back in is never faded.
//   6. In 7/8 the click starts every bar and a 1-bar count-in is one bar.
//   node tools/stuck-test.js            STUCK_TRIALS=60 for a long fuzz (default 2: each kind of act once), STUCK_SEED=n
import { open, tally } from './pw.js';
import { fast } from './fast-clock.js';

const t = tally('stuck');
const TRIALS = Math.max(2, +process.env.STUCK_TRIALS || 2), SEED = +process.env.STUCK_SEED || 20261001;
const real = (errors) => errors.filter((e) => !/Failed to load resource|favicon/i.test(e));
const s = await open('/app/', { query: 'new' });
const { page } = s;
const ready = (page = s.page) => page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
const errs = [];

/* ------------------------------------------------------------------ 1. live keys, the real clock */
async function liveKeys() {
  await ready();
  const k = await page.evaluate(async () => {
    const { engine, input, store, ui } = window.overdub, w = (ms) => new Promise((r) => setTimeout(r, ms));
    const id = store.dispatch([{ type: 'track.add', ref: 't', track: { name: 'Keys', instrument: { device: 'core.keys' } } }], { by: 'you' }).created.t;
    ui.select({ track: id });
    const out = { cold: !engine.ctx };
    engine.liveNoteOn(id, 61, 0.8); engine.liveNoteOff(id, 61);
    await engine.start(); await engine.settled(); await w(300);
    const held = async () => Object.values(await engine.voices()).reduce((a, r) => a + (r.held || 0), 0);
    out.race = await held();
    const q = input.qwerty, key = (type, code, o = {}) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, ...o }));
    q.toggle(true);
    // A goes down in one render quantum; the rest happens inside the next: the blur lets A go, then A again, let go by
    // Cmd, at the same frame (the off used to land before its on)
    key('keydown', 'KeyA');
    for (const a = engine.ctx.currentTime, b = performance.now(); engine.ctx.currentTime === a && performance.now() - b < 1000;) await w(1);
    key('keydown', 'KeyD'); out.down = q.held().length;
    window.dispatchEvent(new Event('blur')); out.blur = q.held().length;
    key('keydown', 'KeyA'); key('keydown', 'MetaLeft', { key: 'Meta', metaKey: true }); key('keyup', 'MetaLeft', { key: 'Meta' });
    out.meta = q.held().length;
    key('keydown', 'KeyS');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    out.hidden = q.held().length;
    await w(400);
    const v = await engine.voices();
    out.voices = await held(); out.wd = Object.values(v).reduce((a, r) => a + (r.stuck || 0), 0);
    q.toggle(false);
    return out;
  });
  t.ok(k.cold && k.race === 0, `a key tapped and let go before the audio engine was up does not stick (${k.race} held once it is)`);
  t.ok(k.down === 2 && !k.blur && !k.meta && !k.hidden, `musical typing lets every key go on blur, when Cmd is let go and when the page hides (${k.down} down; ${k.blur}, ${k.meta}, ${k.hidden} after)`);
  t.ok(k.voices === 0 && k.wd === 0, `and no voice is held after, keys let go in the quantum they were pressed in included (${k.voices} held, ${k.wd} caught by the watchdog)`);
}

/* ------------------------------------------------------------------ the fast clock's helpers */
const prep = (page = s.page) => page.evaluate(async () => {
  window.__w = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
  // the peak of every render quantum a node sends, with its audio time, until stop() ('stop-pk': tools/test-worklets.js)
  window.__peaks = async (ctx, node) => {
    await (ctx.__pk ||= ctx.audioWorklet.addModule('/tools/test-worklets.js'));
    const cap = new AudioWorkletNode(ctx, 'stop-pk', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' }), rows = [];
    let done = null;
    cap.port.onmessage = (e) => { if (e.data === 'end') done?.(); else rows.push(e.data); };
    const z = ctx.createGain(); z.gain.value = 0; cap.connect(z); z.connect(ctx.destination); node.connect(cap);
    return { rows, stop: () => new Promise((res) => { done = () => { node.disconnect(cap); cap.disconnect(); z.disconnect(); res(rows); }; cap.port.postMessage('stop'); }) };
  };
  window.__over = (rows, a, b) => window.__db(rows.reduce((m, [x, p]) => (x >= a && x < b && p > m ? p : m), 0));
  const inst = (device, params = {}) => ({ device, params });
  window.__tr = (id, dev, clips = [], params = {}) => ({ id, name: id, kind: 'instrument', instrument: inst(dev, params), inserts: [], gain: -6, pan: 0, mute: false, solo: false, clips: clips.map((c) => ({ ...c, id: 'c' + id })) });
  window.__song = (id, tracks, o = {}) => ({ format: 'overdub/0', id, title: id, tempo: 120, meter: [4, 4], key: null, loop: { on: false, start: 0, end: 16 }, tracks, sections: [], devices: {}, assets: {}, master: { gain: -6, inserts: [] }, meta: {}, ...o });
  window.__clip = (length, notes) => [{ id: 'c1', kind: 'notes', start: 0, length, notes: notes.map(([p, t, d], i) => ({ id: 'n' + i, p, t, d, v: 0.8 })) }];
  window.__load = async (p) => { const o = window.overdub; o.store.load(p, { by: 'overdub' }); await o.engine.settled(); o.engine.metronome = false; };
  await window.overdub.engine.start();
});

/* ------------------------------------------------------------------ the fast clock itself: the app must take it for live */
// (kernel/host.js builds a kernel for an export on an offline context: no transport ticks, no watchdog. Were the fast
// clock's context ever read as one, every suite on it would check the export's side and call it the studio's)
async function clockIsLive() {
  const r = await page.evaluate(async () => {
    const { engine } = window.overdub, w = window.__w;
    await window.__load(window.__song('p_live', [window.__tr('t_live', 'core.keys', window.__clip(16, [[60, 0, 1]]))]));
    for (let i = 0; i < 300 && !engine.instance('t_live')?.node; i++) await w(100);   // (a stand-in plays until the kernel is built)
    const n = engine.instance('t_live'), post = n.node.port.postMessage.bind(n.node.port), ticks = [];
    n.node.port.postMessage = (m, ...a) => { if (m?.type === 'transport' && m.playing) ticks.push(m.beat); return post(m, ...a); };
    await engine.play(0); await w(1100); engine.stop(); await w(600);
    delete n.node.port.postMessage;
    const out = { ticks: ticks.length, onward: ticks.slice(2).every((b, i) => b > ticks[i + 1]), held: null };
    const t0 = performance.now();
    n.on('stuck', (d) => { out.held ??= { why: d.why, p: d.p, ms: Math.round(performance.now() - t0) }; });
    post({ type: 'on', p: 77, v: 0.7, time: engine.ctx.currentTime });
    await w(900);
    return out;
  });
  t.ok(r.ticks >= 15 && r.ticks <= 30 && r.onward, `on the fast clock a kernel is told where the song is as it plays, as live (${r.ticks} ticks in 1.1 s, each further on)`);
  t.ok(r.held?.why === 'held' && r.held.p === 77 && r.held.ms < 600, `and its watchdog runs: a held note nobody holds is let go (${JSON.stringify(r.held)})`);
}

/* ------------------------------------------------------------------ 2. every instrument */
async function everyInstrument(page) {
  const r = await page.evaluate(async ({ trials, seed }) => {
    const { store, engine, devices } = window.overdub, w = window.__w;
    const defs = devices.listDevices({ kind: 'instrument' }).filter((d) => !/^engine\./.test(d.id)), notes = [];
    for (let b = 0; b < 32; b += 8) for (const p of [48, 55, 60]) notes.push([p, b, 9]);              // long chords over the bar lines
    for (let b = 0; b < 32; b++) notes.push([64, b, 1.5]);                                            // a pitch that overlaps itself
    for (let b = 0; b < 32; b += 0.25) notes.push([69 + (Math.round(b * 4) % 7), b, 0.2]);            // sixteenths: the lookahead always holds some
    // (releases at most 0.25 s, so 1 s after a stop is past any of them)
    const tracks = defs.map((d, i) => window.__tr('t_s' + i, d.id, window.__clip(32, notes), Object.fromEntries((d.params || []).filter((p) => p.role === 'release' && p.max > 0.25).map((p) => [p.key, Math.max(p.min, Math.min(0.25, p.def))]))));
    tracks.push(window.__tr('t_sfall', 'nobody.not-here', window.__clip(32, notes)));                 // no such device: the stand-in plays
    for (const x of tracks) x.gain = -12;
    await window.__load(window.__song('p_stuck1', tracks, { tempo: 132, loop: { on: false, start: 0, end: 32 }, master: { gain: -12, inserts: [] } }));
    const ids = tracks.map((x) => x.id), dev = Object.fromEntries(tracks.map((x) => [x.id, x.instrument.device]));
    const out = { ids: ids.length, held: [], ringing: [], wd: 0, moments: 0, acts: 0, sounding: 0 };
    // (every sampled kit's samples in first: one still loading plays nothing, and would prove nothing)
    const state = (id) => engine.instance(id).data?.state || 'none';
    for (let i = 0; i < 600 && ids.some((id) => state(id) === 'loading'); i++) await w(100);
    out.missing = ids.filter((id) => state(id) === 'missing').map((id) => dev[id]);
    await engine.voices();   // (its meters are on every output from here)
    let x = seed >>> 0 || 1;
    const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
    const end = engine.songEnd(), base = 132, bt = (q) => Math.floor(rnd() * end * q) / q;
    const kinds = ['seek', 'tempo', 'loop', 'replay', 'audition', 'stopplay'];
    for (let i = 0; i < trials; i++) {
      await engine.play(bt(4));
      for (let j = 0; j < 3; j++) {
        await w(30 + rnd() * 400);
        const a = kinds[(3 * i + j) % kinds.length]; out.acts++;
        if (a === 'seek') engine.seek(bt(8));
        else if (a === 'tempo') store.dispatch({ type: 'project.set', patch: { tempo: Math.round(base * (0.6 + rnd() * 0.9)) } }, { by: 'you' });
        else if (a === 'loop') { const b = Math.max(0, engine.beat); store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: Math.max(0, Math.floor(b) - 2), end: Math.floor(b * 4 + 1 + rnd() * 3) / 4 + 0.25 } } }, { by: 'you' }); }
        else if (a === 'replay') await engine.play(bt(4));
        else if (a === 'audition') for (const id of ids) engine.audition(id, 50 + Math.floor(rnd() * 30), 0.8, 0.25 + rnd() * 2);
        else { engine.stop(); await w(rnd() * 120); await engine.play(); }
      }
      await w(20 + rnd() * 700);
      if (!i) { const v = await engine.voices(); out.sounding = ids.filter((id) => v[id].peak > -70).length; }
      engine.stop(); await w(1000);
      let v = await engine.voices();
      for (const id of ids) { out.moments++; if ((v[id].held ?? v[id].voices) > 0) out.held.push(`${dev[id]} (stop ${i + 1})`); }
      if (i === trials - 1) { await w(4000); v = await engine.voices(); for (const id of ids) if (v[id].voices > 0 || v[id].peak > -90) out.ringing.push(`${dev[id]} ${v[id].peak.toFixed(0)} dBFS`); }
      if (i === trials - 1 || out.held.length) { for (const id of ids) out.wd += v[id].stuck || 0; if (out.held.length) break; }
      store.dispatch({ type: 'project.set', patch: { tempo: base, loop: { on: false, start: 0, end: 16 } } }, { by: 'you' });
    }
    // a tap inside one quantum (its off at its on's own time), twice over on one pitch, on every kernel
    const ks = ids.filter((id) => engine.instance(id).node && !out.missing.includes(dev[id]));
    const s0 = await engine.voices();
    for (const id of ks) { engine.liveNoteOn(id, 60, 0.8); engine.liveNoteOff(id, 60); engine.liveNoteOn(id, 64, 0.8); engine.liveNoteOn(id, 64, 0.8); engine.liveNoteOff(id, 64); }
    await w(700);
    const s1 = await engine.voices();
    out.kernels = ks.length;
    out.tap = ks.filter((id) => s1[id].held || s1[id].stuck !== s0[id].stuck).map((id) => dev[id]);
    // a note-on that reaches the worklet behind the host's back, as a lost off would leave it. (The kits get the stroke
    // that lasts: a crash, a roll, a stir, a riser)
    const hit = { 'core.drums': 49, 'core.drumkit': 49, 'core.metalkit': 49, 'core.drumroom': 33, 'core.brushkit': 73, 'core.handkit': 33, 'core.clubkit': 34 };
    const at = {}, t0 = performance.now();
    for (const id of ks) { const n = engine.instance(id), p = hit[dev[id]] || 77; n.on('stuck', (d) => { at[id] ||= [d.why === 'held' && d.p === p, performance.now() - t0]; }); n.node.port.postMessage({ type: 'on', p, v: 0.7, time: engine.ctx.currentTime }); }
    await w(900);
    const s2 = await engine.voices();
    out.dog = ks.filter((id) => !(at[id]?.[0] && at[id][1] < 600 && s2[id].held === 0)).map((id) => `${dev[id]} (${at[id] || 'never'}, ${s2[id].held} held)`);
    return out;
  }, { trials: TRIALS, seed: SEED });
  if (r.missing.length) t.note(`(samples not on this checkout, so silent here: ${r.missing.join(', ')})`);
  t.ok(r.ids >= 15 && r.kernels >= 14 && r.sounding >= r.ids - r.missing.length - 2 && !r.held.length, `${r.ids} instruments at once (${r.sounding} heard playing), ${TRIALS} stops after ${r.acts} seeks, loops, tempo changes, replays, auditions and stop-plays: none holds a voice 1 s later (${r.held.length} of ${r.moments}${r.held.length ? ': ' + r.held.join(', ') : ''})`);
  t.ok(!r.ringing.length, `5 s after a stop every one is silent: no voices, under -90 dBFS${r.ringing.length ? ' (still sounding: ' + r.ringing.join(', ') + ')' : ''}`);
  t.ok(r.wd === 0, `and the watchdog never had to step in (${r.wd} voices caught)`);
  t.ok(!r.tap.length, `a live note let go in the quantum it was pressed in is released by its own off, on all ${r.kernels} kernels${r.tap.length ? ' (not on ' + r.tap.join(', ') + ')' : ''}`);
  t.ok(!r.dog.length, `the watchdog, live, lets go of a voice nobody holds within 0.6 s, on all ${r.kernels}${r.dog.length ? ' (not on ' + r.dog.join(', ') + ')' : ''}`);
}

/* ------------------------------------------------------------------ 3. the polite stop */
async function politeStop() {
  const r = await page.evaluate(async () => {
    const { store, engine } = window.overdub, w = window.__w, ctx = engine.ctx;
    const { demoById } = await import('/app/src/core/demo.js');
    const stop = async (id, from, ms) => {
      await window.__load(demoById(id));
      const c = await window.__peaks(ctx, engine._monitor);
      await engine.play(from); await w(ms);
      const at = ctx.currentTime; engine.stop(); await w(4500);
      const rows = await c.stop(), o = (a, b) => window.__over(rows, at + a, at + b);
      return { playing: o(-0.5, 0), at05: o(0.4, 0.6), at15: o(1.4, 1.6), ring: o(1.9, 2), low: o(2.85, 2.95), after: o(3.5, 4.5) };
    };
    const out = { night: await stop('night-shift', 0, 1500) };
    // (Night Shift's cassette hiss stops with the tape)
    out.hiss = engine.meters.tracks[store.get().tracks.find((x) => x.name === 'Keys').id].peak;
    out.hal = await stop('halation', 4, 2500);
    // a key played into the fade, on a track that rang; the others renewed under it
    const id = (n) => store.get().tracks.find((x) => x.name === n).id, pad = id('Pad'), glide = id('Glide');
    await engine.play(4); await w(2000); engine.stop(); await w(1200);
    const p0 = engine.instance(pad), g0 = engine.instance(glide);
    engine.liveNoteOn(pad, 64, 0.9); await w(2600);
    out.key = { same: engine.instance(pad) === p0, peak: (await engine.voices())[pad].peak, renewed: engine.instance(glide) !== g0 };
    engine.liveNoteOff(pad, 64);
    // Play inside the fade (2 s of ring, then 1 s)
    await engine.play(4); await w(1500); engine.stop(); await w(2300);
    const c = await window.__peaks(ctx, engine._monitor), at = ctx.currentTime;
    await engine.play(4); await w(1200); engine.stop();
    out.back = window.__over(await c.stop(), at + 0.6, at + 1.2);
    return out;
  });
  const f = (x) => x.toFixed(0);
  for (const [n, d] of [['Night Shift', r.night], ['Halation', r.hal]]) t.ok(d.playing > -30 && d.after <= -60, `${n}: ${f(d.playing)} dBFS playing, below -60 from 3.5 s after Stop (${f(d.after)})`);
  t.ok(r.hal.at05 > -45 && r.hal.at15 > -60, `and its tail is not cut: Halation rings on (${f(r.hal.at05)} dBFS at 0.5 s, ${f(r.hal.at15)} at 1.5 s)`);
  t.ok(r.hal.low < r.hal.ring - 20, `then it is faded over a second, not cut (${f(r.hal.ring)} dBFS at 2 s, ${f(r.hal.low)} just before 3 s)`);
  t.ok(r.hiss <= -100, `Night Bus’s hiss stops with the tape (the Keys strip at ${f(r.hiss)} dBFS)`);
  t.ok(r.key.same && r.key.peak > -40 && r.key.renewed, `a key played 1.2 s after Stop sounds on through the fade (${f(r.key.peak)} dBFS) while the other tracks that rang are renewed`);
  t.ok(r.back > -30, `Play during the fade brings the song straight back (${f(r.back)} dBFS from 0.6 s)`);
}

/* ------------------------------------------------------------------ 4. the song's end */
async function songEnd() {
  const r = await page.evaluate(async () => {
    const { store, engine, transport } = window.overdub, w = window.__w, out = {};
    // the last note ends at beat 5.5: the song at bar 3 (beat 8), and playback a bar later
    await window.__load(window.__song('p_ends01', [window.__tr('t_keys01', 'core.keys', window.__clip(8, [[60, 0, 1], [64, 4, 1.5]]))], { tempo: 240 }));
    transport.marker.set(4); await w(50);
    const stops = [], off = engine.on('transport', (e) => { if (e.why === 'stop') stops.push(e.beat); });
    await engine.play(4);
    for (let i = 0; i < 200 && engine.playing; i++) await w(20);
    await w(100);
    out.at = stops[0]; out.back = engine.beat;
    await engine.play(4); engine.recording = true; await w(2600);
    out.rec = engine.playing && engine.beat; engine.stop();
    await engine.play(16); await w(800); out.past = engine.playing; engine.stop();
    store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 0, end: 8 } } }, { by: 'you' });
    await engine.play(0); await w(2600); out.loop = engine.playing && engine.beat < 8; engine.stop(); off();
    transport.marker.set(0);
    return out;
  });
  t.ok(r.at >= 11.9 && r.at <= 12.3 && Math.abs(r.back - 4) < 1e-6, `loop off, playback stops by itself a bar after the last note (beat ${r.at?.toFixed(2)}) and goes back to the marker (${r.back})`);
  t.ok(r.rec > 12 && r.past && r.loop, `but runs on while recording (beat ${(+r.rec).toFixed(1)}), when started past the end, and round a loop`);
}

/* ------------------------------------------------------------------ 5. only what was asked */
async function onlyAsked() {
  const r = await page.evaluate(async () => {
    const { engine, input, ui, transport, tools } = window.overdub, w = window.__w, out = {};
    const pad = () => window.__load(window.__song('p_stop5a', [window.__tr('t_a', 'core.pad', window.__clip(4, [[60, 0, 4]]))]));
    const held = async () => (await engine.voices()).t_a?.held ?? -1;
    const claude = (n, a = {}) => tools.run(n, a, { by: 'claude' });
    await pad();
    await engine.play(0); await w(1500);
    engine.liveNoteOn('t_a', 48); engine.liveNoteOn('t_a', 55);
    for (let i = 0; i < 60 && engine.playing; i++) await w(100);
    await w(300);
    out.end = [engine.playing, await held()];
    engine.liveNoteOff('t_a', 48); await w(500); out.end.push(await held());
    await claude('stop'); await w(400); out.agentStop = await held();
    engine.liveNoteOff('t_a', 55); await w(500);
    await engine.play(0); await w(300); engine.liveNoteOn('t_a', 64); await w(200);
    await claude('play', { from: 0, to: 4 }); await w(500); out.agentPlay = await held();
    engine.stop(); await w(500); out.ownStop = await held(); engine.liveNoteOff('t_a', 64);
    // Play waiting on the killswitch: the killswitch again; Space again; R's count, cancelled
    await engine.play(0); await w(300);
    engine.silence(); const pa = transport.playStop(); await w(20); await Promise.all([pa, engine.silence()]); await w(200);
    out.kill = engine.playing;
    await engine.play(0); await w(300);
    const sb = engine.silence(), pb = transport.playStop(); out.waiting = engine.starting; await w(5); transport.playStop();
    await Promise.all([pb, sb]); await w(300); out.space = engine.playing;
    ui.select({ track: 't_a' });
    const sc = engine.silence(); input.recorder.record(); await w(5); out.count = [input.recorder.state]; input.recorder.cancel();
    await sc; await w(300); out.count.push(engine.playing, input.recorder.state);
    // an agent's 2 s play: a take begun over it, then the musician's own playback, both run on past its end
    await window.__load(window.__song('p_stop5b', [window.__tr('t_k', 'core.keys')]));
    ui.select({ track: 't_k' });
    await claude('play', { bars: [1, 1] }); await w(500);
    transport.record();
    for (let i = 0; i < 80 && input.recorder.state !== 'rec'; i++) await w(50);
    for (let i = 0; i < 12; i++) { input.noteOn('midi:t', 60 + (i % 5), 0.8, 'midi'); await w(120); input.noteOff('midi:t', 60 + (i % 5), 'midi'); await w(100); }
    out.take = [input.recorder.state, engine.playing];
    await input.recorder.stop(); engine.stop(); await w(300);
    await claude('play', { bars: [1, 1] }); await w(500);
    transport.playStop(); await w(50); transport.playStop(); await w(3000);
    out.mine = engine.playing; engine.stop();
    // a guitar through a 20 s reverb, back in as the fade starts (2.3 s after Stop); then monitored, silent all through it
    await window.__load(window.__song('p_stop5c', [{ id: 't_g', name: 'Gtr', kind: 'audio', instrument: null, inserts: [{ id: 'i_v', device: 'core.verb', params: { decay: 20, mix: 0.6 } }], gain: 0, pan: 0, mute: false, solo: false, clips: [] }, window.__tr('t_k', 'core.keys', window.__clip(4, [[60, 0, 1]]))]));
    await w(1600);
    const ctx = engine.ctx, osc = ctx.createOscillator(), gate = ctx.createGain(), fx = () => engine.instance('t_g', 'i_v'), level = () => engine.meters.tracks.t_g?.peak ?? -120;
    osc.frequency.value = 196; osc.connect(gate); gate.connect(engine.inputNode('t_g')); osc.start();
    await engine.play(0); await w(1000);
    const g0 = fx(); gate.gain.setValueAtTime(0, ctx.currentTime);
    engine.stop(); await w(2300);
    gate.gain.setValueAtTime(1, ctx.currentTime); await w(150);
    let low = 0; for (let i = 0; i < 35; i++) { await w(40); low = Math.min(low, level()); }
    out.gtr = { low, same: fx() === g0 };
    engine.monitored('t_g');
    await engine.play(0); await w(600);
    const g1 = fx(); gate.gain.setValueAtTime(0, ctx.currentTime);
    engine.stop(); await w(4200);
    gate.gain.setValueAtTime(1, ctx.currentTime); await w(300);
    out.mon = { back: level(), same: fx() === g1 };
    engine.monitored(null); osc.stop(); gate.disconnect();
    return out;
  });
  t.ok(r.end.join() === 'false,2,1' && r.agentStop === 1 && r.agentPlay === 2 && r.ownStop === 0, `the chord you hold outlives the song’s end (${r.end[1]} held), an agent’s stop (${r.agentStop}) and an agent’s play (${r.agentPlay}, with the song’s own); your own Stop lets it go (${r.ownStop})`);
  t.ok(r.waiting === true && !r.kill && !r.space && r.count.join() === 'count,false,idle', `Play waiting on the killswitch loses to the killswitch, to Space and to a cancelled count (${JSON.stringify([r.kill, r.space, r.count])})`);
  t.ok(r.take.join() === 'rec,true' && r.mine, `a take begun over an agent’s play, and your own playback after Space twice, run on past its end (${r.take.join()}, ${r.mine})`);
  t.ok(r.gtr.low > -12 && r.gtr.same && r.mon.back > -30 && r.mon.same, `a guitar coming back in as the fade starts is not faded (lowest ${r.gtr.low.toFixed(0)} dBFS), and a monitored one keeps its chain through a whole one`);
}

/* ------------------------------------------------------------------ 6. the click in 7/8 */
async function sevenEight() {
  const r = await page.evaluate(async () => {
    const { engine, input, ui, transport } = window.overdub, w = window.__w;
    await window.__load(window.__song('p_stop6', [window.__tr('t_k', 'core.keys')], { meter: [7, 8], loop: { on: false, start: 0, end: 14 } }));
    await w(1600);
    ui.select({ track: 't_k' });
    const c = await window.__peaks(engine.ctx, engine._monitor);
    engine.click = { on: true, level: 0 };
    transport.marker.set(3.5); input.recorder.setCountIn(1); input.recorder.record();
    await w(300);
    const k = engine.counting; await w(4000);
    const end = engine.ctx.currentTime; input.recorder.cancel();
    // (a click: over -35 dBFS after 100 ms under it)
    const on = []; let loud = -1;
    for (const [x, p] of await c.stop()) if (x < end && p > 0.018) { if (x - loud > 0.1) on.push(x); loud = x; }
    return { beats: k?.beats, gaps: on.slice(1).map((x, i) => Math.round((x - on[i]) * 1000)).slice(0, 8) };
  });
  // at 120 bpm: 0, 1, 2, 3, then the next bar's downbeat an eighth after the last
  const want = [500, 500, 500, 250, 500, 500, 500, 250];
  t.ok(r.beats === 3.5 && r.gaps.length === 8 && r.gaps.every((g, i) => Math.abs(g - want[i]) < 15), `7/8: a 1-bar count-in is ${r.beats} beats and the click starts every bar (${r.gaps.join(' ')} ms)`);
}

const only = (process.env.ONLY || '').split(',').filter(Boolean);
const run = async (name, fn) => { if (only.length && !only.includes(name)) return; const a = performance.now(); try { await fn(); } catch (e) { t.ok(false, `${name} threw: ${e?.stack || e}`); } if (process.env.LAPS) t.note(`${name}: ${((performance.now() - a) / 1000).toFixed(1)} s`); };
await run('keys', liveKeys);
errs.push(...s.errors);
// (every instrument at once is half the suite: in a browser of its own, beside the rest)
const every = run('every', async () => {
  const s2 = await open('/app/', { query: 'new' });
  try { await fast(s2); await ready(s2.page); await prep(s2.page); await everyInstrument(s2.page); } finally { errs.push(...s2.errors); await s2.close(); }
});
await fast(s); await ready(); await prep();
await run('clock', clockIsLive);
await run('polite', politeStop);
await run('end', songEnd);
await run('asked', onlyAsked);
await run('seven', sevenEight);
await every;
errs.push(...s.errors);
t.ok(!real(errs).length, 'no page errors' + (real(errs).length ? ': ' + real(errs).slice(0, 3).join(' | ') : ''));
await s.close();
t.done();
