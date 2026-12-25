// The killswitch, clip mute and taming a long take (docs/ARCHITECTURE.md, "The killswitch" and "Muted clips"), in one
// studio: engine.silence() on a song with long reverb and delay tails, held notes, an audition and the metronome reaches
// -90 dBFS at the speakers within 50 ms, nothing comes back when the feed opens, and the next play sounds as the first
// did; a muted clip is absent from engine.render; the keys (0, Shift+Esc), the clip menu (Mute on a selection, Trim to
// the loop), the trim handle, the transport's button and a Sketch take's Stop. (Mute in the song, a link, DAWproject and
// the Node render: test/unit/silence.test.js.)
//
//   node tools/silence-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const t = tally('silence');
const S = await oneStudio();
const { page, errors } = await S.fresh('');
page.setDefaultTimeout(8000);
try {
await page.evaluate(() => {
  // record what a live node sends (both channels, with the audio time of the first block) until stop()
  window.__cap = async (ctx, node) => {
    // ('cap-sil', from a file on the studio's origin: its policy refuses a worklet made from a string)
    if (!ctx.__cap) ctx.__cap = ctx.audioWorklet.addModule('/tools/test-worklets.js');
    await ctx.__cap;
    const cap = new AudioWorkletNode(ctx, 'cap-sil', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    const chunks = [];
    let done = null;
    cap.port.onmessage = (e) => { if (e.data === 'end') done && done(); else chunks.push(e.data); };
    const z = ctx.createGain(); z.gain.value = 0; cap.connect(z); z.connect(ctx.destination);
    node.connect(cap);
    return { stop: () => new Promise((res) => {
      done = () => {
        try { node.disconnect(cap); } catch { /* ok */ }
        cap.disconnect(); z.disconnect();
        const n = chunks.reduce((a, c) => a + c[0].length, 0), L = new Float32Array(n), R = new Float32Array(n);
        let w = 0; for (const [l, r] of chunks) { L.set(l, w); R.set(r, w); w += l.length; }
        res({ L, R, t0: chunks.length ? chunks[0][2] : 0, sr: ctx.sampleRate });
      };
      cap.port.postMessage('stop');
    }) };
  };
  const idx = (c, t) => Math.max(0, Math.min(c.L.length, Math.round((t - c.t0) * c.sr)));
  window.__peak = (c, a, b) => { let pk = 0; for (let i = idx(c, a); i < idx(c, b); i++) pk = Math.max(pk, Math.abs(c.L[i]), Math.abs(c.R[i])); return pk; };
  window.__rms = (c, a, b) => { let s = 0, n = 0; for (let i = idx(c, a); i < idx(c, b); i++) { s += c.L[i] * c.L[i] + c.R[i] * c.R[i]; n += 2; } return Math.sqrt(s / Math.max(1, n)); };
  // the last moment after t that the capture was over thr (seconds after t), or 0
  window.__lastOver = (c, t, thr) => { let last = -1; for (let i = idx(c, t); i < c.L.length; i++) if (Math.abs(c.L[i]) > thr || Math.abs(c.R[i]) > thr) last = i; return last < 0 ? 0 : (last / c.sr + c.t0) - t; };
  window.__sleep = (ms) => new Promise((r) => setTimeout(r, ms));
});

// a song made to ring: a pad into a 20 s reverb and a 0.9 feedback delay, a bass, held and auditioned notes, the click
const kill = await page.evaluate(async () => {
  const { store, engine } = window.overdub;
  const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
  store.load({
    format: 'overdub/0', id: 'p_ring01', title: 'Ring', tempo: 120, meter: [4, 4], key: null, loop: { on: true, start: 0, end: 16 },
    tracks: [
      { id: 't_pad001', name: 'Pad', kind: 'instrument', instrument: { device: 'core.pad', params: {} },
        inserts: [{ id: 'fx_verb01', device: 'core.verb', on: true, params: { decay: 20, mix: 0.6 } }, { id: 'fx_dly001', device: 'core.delay', on: true, params: { feedback: 0.9, mix: 0.5 } }],
        clips: [{ id: 'c_pad001', kind: 'notes', start: 0, length: 16, notes: [{ id: 'n1', p: 60, t: 0, d: 16, v: 0.9 }, { id: 'n2', p: 64, t: 0, d: 16, v: 0.9 }, { id: 'n3', p: 67, t: 0, d: 16, v: 0.9 }] }], gain: 0, pan: 0, mute: false, solo: false },
      { id: 't_keys01', name: 'Keys', kind: 'instrument', instrument: { device: 'core.keys', params: {} }, inserts: [{ id: 'fx_verb02', device: 'core.verb', on: true, params: { decay: 12, mix: 0.5 } }],
        clips: [{ id: 'c_keys01', kind: 'notes', start: 0, length: 16, notes: Array.from({ length: 16 }, (_, i) => ({ id: 'n' + i, p: 72 + (i % 4) * 3, t: i, d: 0.5, v: 0.8 })) }], gain: 0, pan: 0, mute: false, solo: false },
    ],
    sections: [], devices: {}, assets: {}, master: { gain: 0, inserts: [{ id: 'fx_mverb', device: 'core.verb', on: true, params: { decay: 8, mix: 0.3 } }] }, meta: {},
  }, { by: 'overdub' });
  await engine.start();
  await engine.settled();
  const ctx = engine.ctx;
  let silences = 0; const off = engine.on('silence', () => silences++);
  engine.metronome = true;
  const instOf = () => ({ pad: engine.instance('t_pad001'), verb: engine.instance('t_pad001', 'fx_verb01'), dly: engine.instance('t_pad001', 'fx_dly001'), mverb: engine.instance('master', 'fx_mverb') });
  const insts0 = instOf();
  const c1 = await window.__cap(ctx, engine._monitor);
  const tPlay1 = ctx.currentTime;
  await engine.play(0);
  await window.__sleep(1000);
  engine.liveNoteOn('t_keys01', 48, 0.9);            // held: no note-off ever comes
  engine.audition('t_pad001', 55, 0.9, 64);          // a long audition
  await window.__sleep(400);
  const tKill = ctx.currentTime, t0 = performance.now();
  let renewMs = 0;
  const job = engine.silence().then(() => { renewMs = performance.now() - t0; });
  const stoppedAtOnce = !engine.playing;
  await window.__sleep(400);
  const r1 = await c1.stop();
  await job;
  const insts = instOf();
  // the feed is open again: nothing may come back (tails were reset with the devices)
  const c2 = await window.__cap(ctx, engine._monitor);
  await window.__sleep(200);
  const tPlay2 = ctx.currentTime;
  await engine.play(0);
  await window.__sleep(1400);
  engine.stop();
  const r2 = await c2.stop();
  engine.metronome = false;
  await engine.silence();
  off();
  const thr = Math.pow(10, -90 / 20);
  return {
    before: db(window.__peak(r1, tKill - 0.4, tKill)),
    after50: db(window.__peak(r1, tKill + 0.05, tKill + 0.4)),
    toMinus90: window.__lastOver(r1, tKill, thr) * 1000,
    after30: db(window.__peak(r1, tKill + 0.03, tKill + 0.4)),
    reopened: db(window.__peak(r2, r2.t0, tPlay2 + 0.05)),
    rms1: db(window.__rms(r1, tPlay1 + 0.3, tPlay1 + 1.2)), rms2: db(window.__rms(r2, tPlay2 + 0.3, tPlay2 + 1.2)),
    pk2: db(window.__peak(r2, tPlay2, tPlay2 + 1.4)),
    stoppedAtOnce, silences, renewMs, playing: engine.playing, rebuilt: !!(insts.verb && insts.dly && insts.pad && insts.mverb && insts.verb !== insts0.verb && insts.pad !== insts0.pad),
  };
});
t.ok(kill.before > -30 && kill.stoppedAtOnce && kill.silences >= 1 && kill.after50 <= -90 && kill.toMinus90 <= 50, `ringing at ${kill.before.toFixed(1)} dBFS, the transport stops at once and silence reaches -90 dBFS ${kill.toMinus90.toFixed(1)} ms after the killswitch (peak from 50 ms on: ${kill.after50.toFixed(1)} dBFS; from 30 ms: ${kill.after30.toFixed(1)}) with a 20 s reverb, a 0.9 feedback delay, a held note, an audition and the click going`);
t.ok(kill.reopened <= -90, `the speakers open again ${kill.renewMs.toFixed(0)} ms after the killswitch, on fresh devices, and no tail comes back (${kill.reopened.toFixed(1)} dBFS until the next play)`);
t.ok(kill.pk2 > -30 && Math.abs(kill.rms1 - kill.rms2) < 3 && kill.rebuilt, `the next play sounds as the first did, on rebuilt devices (rms ${kill.rms2.toFixed(2)} vs ${kill.rms1.toFixed(2)} dBFS over the same 0.9 s; the pad's modulation runs on the audio clock, so not bit for bit)`);

// engine.render: a muted clip is absent
const off = await page.evaluate(async () => {
  const { store, engine } = window.overdub;
  const pk = async () => { const b = await engine.render({ from: 0, to: 2, tail: 0.2, tracks: ['t_keys01'] }); let m = 0; for (let c = 0; c < b.numberOfChannels; c++) for (const x of b.getChannelData(c)) m = Math.max(m, Math.abs(x)); return m > 1e-9 ? 20 * Math.log10(m) : -180; };
  const a = await pk();
  store.dispatch({ type: 'clip.set', track: 't_keys01', clip: 'c_keys01', patch: { mute: true } }, { by: 'you' });
  return { a, b: await pk() };
});
t.ok(off.a > -40 && off.b <= -120, `engine.render: the keys clip peaks ${off.a.toFixed(1)} dBFS, muted ${off.b.toFixed(1)}`);

// keys and menus in the arranger
await page.evaluate(() => {
  const { store } = window.overdub;
  store.load({
    format: 'overdub/0', id: 'p_keys01', title: 'Keys', tempo: 120, meter: [4, 4], key: null, loop: { on: false, start: 4, end: 8 },
    tracks: [
      { id: 't_a00001', name: 'Lead', kind: 'instrument', instrument: { device: 'core.keys', params: {} }, inserts: [],
        clips: [{ id: 'c_long01', kind: 'notes', start: 0, length: 16, name: 'Long take', notes: Array.from({ length: 16 }, (_, i) => ({ id: 'n' + (i + 1), p: 60 + (i % 5), t: i, d: 0.5, v: 0.8 })) }], gain: 0, pan: 0, mute: false, solo: false },
      { id: 't_b00001', name: 'Bass', kind: 'instrument', instrument: { device: 'core.bass', params: {} }, inserts: [],
        clips: [{ id: 'c_bass02', kind: 'notes', start: 0, length: 8, notes: [{ id: 'n1', p: 36, t: 0, d: 1, v: 0.8 }] }], gain: 0, pan: 0, mute: false, solo: false },
    ],
    sections: [], devices: {}, assets: {}, master: { gain: 0, inserts: [] }, meta: {},
  }, { by: 'overdub' });
  window.overdub.ui.show?.('arranger');
});
await frames(page);
const song = () => page.evaluate(() => { const s = window.overdub.store, h = s.history, [a, b] = s.get().tracks.map((x) => x.clips[0]); return { long: a, bass: b, n: h.length, last: h.length ? `${h.at(-1).label} by ${h.at(-1).by}` : '', doc: JSON.stringify({ ...s.get(), meta: null }) }; });
const undo = (n = 1) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.overdub.store.undo(); }, n);
const menu = async (label) => {
  await page.focus('.ar-scroll');
  await page.keyboard.press('Shift+F10');
  await page.locator('[role=menu] [role=menuitem]', { hasText: label }).click();
  return song();
};
await page.focus('.ar-scroll');
await page.keyboard.press('ArrowRight');               // the cursor: the first clip, selected
const s0 = await song();
await page.keyboard.press('Digit0');
const s1 = await song();
await page.keyboard.press('Digit0');
const s2 = await song();
t.ok(s1.long.mute === true && !s1.bass.mute && /mute.* by you/i.test(s1.last) && s2.doc === s0.doc, `0 mutes the selected clip ("${s1.last}"), and 0 again leaves the song as it was`);
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
const both = await menu('Mute 2 clips'), none = await menu('Unmute 2 clips');
t.ok(both.long.mute === true && both.bass.mute === true && both.n === s2.n + 1 && none.doc === s0.doc, 'the clip menu mutes the whole selection in one undo step, and Unmute brings it back with no flag left');

// Trim to the loop: the long take keeps bar 2 (beats 4-8), notes where they sound
await page.evaluate(() => window.overdub.store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 4, end: 8 } } }, { by: 'you' }));
await page.focus('.ar-scroll');
await page.keyboard.press('Escape');
await page.keyboard.press('ArrowRight');
const trim = (await menu('Trim to the loop')).long;
await undo(2);
const undone = await song();
t.ok(trim.start === 4 && trim.length === 4 && trim.notes.length === 12 && trim.notes[0].t === 0 && trim.notes[0].p === 64 && undone.doc === s0.doc, `Trim to the loop cuts the 16-beat take to beats 4-8, its notes where they sounded, and undo puts it back exactly (${trim.start}, ${trim.length}, ${trim.notes.length} notes)`);
const edge = await page.evaluate(() => {
  const r = document.querySelector('.ar-scroll').getBoundingClientRect(), a = window.overdub.arranger;
  return { x: a.xOf(16) - 3, x8: a.xOf(8), y: r.top + 30, right: r.right };
});
await page.mouse.move(edge.x, edge.y);
await page.mouse.down();
await page.mouse.move(edge.x8, edge.y, { steps: 6 });
await page.mouse.up();
const drag = (await song()).long;
await undo();
t.ok(drag.start === 0 && Math.abs(drag.length - 8) < 0.26, `dragging the clip's right edge trims the take (length ${drag.length})`);

// the killswitch: Shift+Esc (even from a text field), the transport's button, and a Sketch take's Hear
const ks = await page.evaluate(async () => {
  const o = window.overdub, { engine } = o;
  let n = 0;
  const off2 = engine.on('silence', () => n++), got = [];
  await engine.play(0);
  const inp = document.createElement('input');
  document.body.append(inp);
  inp.focus();
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', shiftKey: true, bubbles: true }));
  inp.remove();
  got.push(n, engine.playing);
  await engine.play(0);
  const kill = document.querySelector('.tp-kill');
  kill.click();
  got.push(n, engine.playing, /silence everything/i.test(kill.getAttribute('aria-label')));
  off2();
  o.ui.show('sketch');
  const ph = o.input.capture.add({ src: 'qwerty', kind: 'notes', label: 'Typed', track: 't_a00001', notes: Array.from({ length: 32 }, (_, i) => ({ p: 60 + (i % 7), t: i * 0.5, d: 0.4, v: 0.8 })) });
  const btn = () => document.querySelector(`.sk-hear[data-id="${ph.id}"]`), on = async (want) => { const end = performance.now() + 3000; while (btn()?.getAttribute('aria-pressed') !== want && performance.now() < end) await new Promise((r) => setTimeout(r, 10)); return btn()?.getAttribute('aria-pressed') === want; };
  const hear = [await on('false')];
  btn().click(); hear.push(await on('true'));
  btn().click(); hear.push(await on('false'));
  btn().click(); hear.push(await on('true'));
  await o.transport.silence(); hear.push(await on('false'));
  return { got: got.join(), hear: hear.join() };
});
t.ok(ks.got === '1,false,2,false,true', `Shift+Esc is the killswitch, from inside a text field too, and so is the transport's "All off" (${ks.got})`);
t.ok(ks.hear === 'true,true,true,true,true', `a take's Hear button is Stop while it plays, and the killswitch stops it too (${ks.hear})`);
const real = pageErrors(errors);
t.ok(!real.length, 'no page errors' + (real.length ? ': ' + real.slice(0, 3).join(' | ') : ''));
} catch (e) {
  t.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
t.done();
