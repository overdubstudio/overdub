// Recording from Sketch (app/src/ui/sketch.js, app/src/input/recorder.js, timing.js) and moves on a knob while it
// records (app/src/input/autorec.js), in the studio with real keys, taps and drags. What each piece works out on its own
// is in test/unit (timing, input-timing, rounds, snap-words, autorec, record); this is what a musician does end to end:
//   live     on the real clock: pads tapped along with the song are on the ruler where their keys went down, and the
//            pass line says how far off they were
//   desk     the strip (Record, Each pass, the count-in, Cancel); two passes of a loop; the keys snap to the grid and the
//            key by default, the line over them turns that off and is remembered; Put it in the song; Record's input is
//            the track's; the sheet at 1280 x 720; a knob and a fader recorded into lanes, heard, undone; Write it after
//   sloppy   a blank song: a beat tapped the way people tap (tools/sloppy.js), 150 ms behind the click, in their own
//            time with no click, and hummed: what they meant comes out, in one undo step
//   phone    Record in reach, pads whole while it records, a hum kept onto a new track and the song made 8 bars
//
// All but the first are on the fast clock (tools/fast-clock.js), three pages side by side.
//   node tools/sketch-rec-test.js
import path from 'node:path';
import { valueAt } from '../app/src/core/automation.js';
import { hands, studio } from './fast-page.js';
import { PROBE } from './probe-kernel.js';
import { open, OUTDIR, tally } from './pw.js';
import { perform, sloppyHum, wav } from './sloppy.js';

const t = tally('sketch-rec');
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const onGrid = (x) => near(x * 4, Math.round(x * 4), 1e-6);
const NAME = { 36: 'K', 38: 'S', 42: 'h' }, KEY = { 36: 'KeyF', 38: 'KeyJ', 42: 'KeyK' };
const text = (ns) => ns.map((n) => `${NAME[n.p] || n.p}@${n.t}`).sort().join(' ');
const MEL = [[60, 1], [64, 1], [67, 0.5], [69, 0.5, 1], [67, 1], [64, 0.5], [62, 0.5], [60, 2]];
const hummed = sloppyHum(MEL, { tempo: 100, sloppy: 0.06, seed: 3 });
const humFile = path.join(OUTDIR, 'sketch-sloppy-hum.wav');
const humSecs = wav(hummed.x, hummed.sr, humFile, { lead: 0.6, tail: 1.6 });
const part = async (name, run) => { try { await run(); } catch (e) { t.ok(false, `${name} threw: ${e?.stack || e}`); } };
const sketch = (s) => s.E(() => { const a = window.overdub; a.ui.setOpen('bottom', true); a.ui.show('sketch'); });
const idsOf = (s) => s.E(() => Object.fromEntries(window.overdub.store.get().tracks.map((x) => [x.name, x.id])));

/* ================================================================ live: the pads against the clock you hear */
async function live(s) {
  const { page, E, wait, until, press } = hands(s.page, s.errors);
  await page.waitForSelector('html[data-ready="1"]', { timeout: 20000 });
  await E(async () => { const a = window.overdub; await a.engine.start(); a.ui.setOpen('bottom', true); a.ui.show('sketch'); });
  await E(() => {
    window.__kd = [];
    window.addEventListener('keydown', (e) => { const en = window.overdub.engine; if (en.playing) window.__kd.push(en.beatAt(e.timeStamp)); }, true);
    const a = window.overdub;
    a.store.dispatch({ type: 'project.set', patch: { loop: { ...a.store.get().loop, on: false } } }, { by: 'you', label: 'loop off' });
    a.ui.select({ track: a.store.get().tracks.find((x) => x.name === 'Drums').id });
  });
  await page.keyboard.press('KeyT');
  await wait(100);
  await E(() => window.overdub.engine.play(8));
  for (const [b, k] of [[9, 'KeyF'], [10, 'KeyJ'], [11.5, 'KeyK']]) { await until(b); await press(k); }
  const r = await E(() => ({ r: window.overdub.sketch.ruler(), kd: window.__kd, spb: 60000 / window.overdub.store.get().tempo }));
  await E(() => window.overdub.engine.stop());
  await wait(150);
  const line = await E(() => document.querySelector('.sk-pass:not([hidden])')?.textContent || '');
  const ms = r.r.marks.filter((m) => m.kind === 'drums'), off = ms.map((m, i) => (m.raw - r.kd[i]) * r.spb);
  t.ok(r.r.from === 8 && ms.map((m) => `${m.row}@${m.t}`).join() === 'kick@9,snare@10,hat@11.5' && off.every((x) => Math.abs(x) < 4),
    `live: pads tapped along with the song are on the ruler where their keys went down, on the cells meant (${ms.map((m, i) => `${m.row}@${m.t}, ${off[i]?.toFixed(1)} ms off its key`).join('; ')})`);
  const want = ms.reduce((a, m) => a + (m.raw - m.t) * r.spb, 0) / 3, m = /^Pass 1: 3 hits, (?:(\d+) ms (late|early)|on the grid) on average/.exec(line);
  t.ok(m && near(m[1] ? +m[1] * (m[2] === 'late' ? 1 : -1) : 0, want, 1), `... and the pass line has their mean distance from the grid, ${want.toFixed(1)} ms ("${line}")`);
}

/* ================================================================ desk */
async function desk(b) {
  const s = await studio(b, { query: 'demo', light: true });
  const { page, E, wait, until, recorder, press, toast } = s;
  await sketch(s);
  const ids = await idsOf(s);
  const loop = (on, start, end, track, at) => E(([on, start, end, track, at]) => { const a = window.overdub; a.store.dispatch({ type: 'project.set', patch: { loop: { on, start, end } } }, { by: 'you', label: 'loop' }); a.ui.select({ track }); a.engine.seek(at); }, [on, start, end, track, at]);
  const undoAll = () => E(() => { const a = window.overdub; a.engine.stop(); while (a.store.canUndo()) a.store.undo(); });
  const clean = await E(() => JSON.stringify({ ...window.overdub.store.get(), meta: null }));

  // the strip: the track it records onto, how each pass records, the count-in, and Cancel
  await E((k) => { window.overdub.ui.select({ track: k }); window.overdub.input.emit('sketch:mode', 'play'); }, ids.Keys);
  await wait(100);
  const onto = await E(() => ({ now: document.querySelector('.sk-target').selectedOptions[0].textContent, all: [...document.querySelectorAll('.sk-target option')].map((o) => o.textContent) }));
  const modes = [];
  for (const which of ['first', 'last']) { await page.click(`.sk-each button:${which}-child`); modes.push(await E((k) => window.overdub.input.recorder.modeFor(k), ids.Keys)); }
  await page.click('.sk-recbtn');
  await wait(150);
  const count = await E(() => ({ s: window.overdub.input.recorder.state, label: document.querySelector('.sk-recbtn-l').textContent }));
  await page.click('.sk-recbtn');
  await recorder('idle');
  const cancelled = await E(() => ({ h: window.overdub.store.history.length, playing: window.overdub.engine.playing }));
  t.ok(/^Keys/.test(onto.now) && onto.all[0] === 'A new track' && !onto.all.includes('Drums') && modes.join() === 'layer,take' && count.s === 'count' && count.label === 'Cancel' && !cancelled.h && !cancelled.playing,
    `the strip records onto ${onto.now} (never the drums from the keys), Each pass sets ${modes.join(' then ')}, Record counts in and Cancel takes it back with nothing recorded`);

  // two passes of a one-bar loop on the pads
  await loop(true, 0, 4, ids.Drums, 0);
  await page.keyboard.press('KeyT');
  await page.keyboard.press('KeyR');
  await until(1, { grid: true }); await press('KeyF');
  await until(2, { grid: true }); await press('KeyJ');
  await until(7, { grid: true }); await press('KeyK');
  await wait(60);
  const two = await E(() => window.overdub.sketch.ruler().marks.map((m) => `${m.pass + 1}:${m.row}@${m.t}`).join(' '));
  await page.keyboard.press('Space');
  await recorder('idle');
  await wait(100);
  const passes = await E(() => ({ said: window.overdub.sketch.ruler().readouts.map((r) => r.text), hist: window.overdub.store.history.length }));
  t.ok(two === '1:kick@1 1:snare@2 2:hat@3' && passes.said.length === 2 && /^Pass 1: 2 hits, /.test(passes.said[0]) && /^Pass 2: 1 hit, /.test(passes.said[1]) && passes.hist === 2,
    `two passes of a loop: the first stays on the ruler under the second (${two}), a line for each (${passes.said.join(' | ')}), one undo step`);
  await undoAll();

  // the keys snap to the grid and the song's key by default; the line over them says so, and turns each off for good
  await loop(false, 0, 32, ids.Keys, 16);
  await E(() => { const a = window.overdub; a.input.recorder.setCountIn(0); a.input.emit('sketch:mode', 'play'); a.store.dispatch({ type: 'project.set', patch: { key: { root: 'C', scale: 'minor' } } }, { by: 'you', label: 'key' }); });
  await page.keyboard.press('Backquote');
  await page.keyboard.press('KeyR');
  await until(17.1); await press('KeyA', 200);
  await until(18.06); await press('KeyD', 200);
  await until(19.1); await press('KeyG', 200);
  const lineNow = () => E(() => document.querySelector('.ew-qw .ew-snap')?.textContent.replace(/\s+/g, ' ').trim());
  const say = await lineNow();
  await page.keyboard.press('Space');
  await recorder('idle');
  const mine = () => E((k) => window.overdub.store.track(k).clips.filter((c) => !c.mute).flatMap((c) => c.notes.filter((n) => n.by === 'you').map((n) => ({ p: n.p, t: c.start + n.t, d: n.d }))), ids.Keys);
  const snapped = await mine();
  t.ok(say === 'Snapping to 1/16, in C minor' && snapped.map((n) => `${n.p}@${n.t}`).join() === '60@17,63@18,67@19' && snapped.every((n) => onGrid(n.d)),
    `the keys land on the grid and in the key by default (${snapped.map((n) => `${n.p}@${n.t}`).join(' ')}), and the line over them says "${say}"`);
  await page.click('.ew-qw .ew-snap-grid');
  await page.click('.ew-qw .ew-snap-key');
  const spelled = await E(() => [...document.querySelectorAll('.ew-qw-k small')].map((x) => x.textContent).join(' '));
  await undoAll();
  await wait(1500);   // (saved)
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await E(async () => { const a = window.overdub; await a.engine.start(); a.ui.setOpen('bottom', true); a.ui.show('sketch'); a.input.emit('sketch:mode', 'play'); a.input.recorder.setCountIn(0); });
  await page.keyboard.press('Backquote');
  await wait(100);
  const kept = await lineNow();
  t.ok(kept === 'Your timing, every note' && /Eb/.test(spelled) && /Bb/.test(spelled) && !/#/.test(spelled), `a click on each part turns it off, and a reload keeps that ("${kept}"); C minor's keys are spelled Eb and Bb`);

  // your own timing, played along and put in the song after; Esc hands the keys back
  const from = await E((k) => { const a = window.overdub; a.store.dispatch({ type: 'project.set', patch: { loop: { on: false, start: 0, end: 32 } } }, { by: 'you', label: 'loop off' }); a.ui.select({ track: k }); a.engine.play(16); window.__kd = []; window.addEventListener('keydown', (e) => window.__kd.push(a.engine.beatAt(e.timeStamp)), true); return a.store.track(k).clips.map((c) => c.id); }, ids.Keys);
  await until(17.1); await press('KeyA', 150);
  await until(18.07); await press('KeyD', 150);
  await E(() => window.overdub.engine.stop());
  const kd = await E(() => window.__kd.slice(0, 2));
  await page.keyboard.press('Escape');
  await wait(60);
  const n0 = await E(() => ({ on: window.overdub.input.qwerty.on, held: window.overdub.input.held().length }));
  await page.keyboard.press('Shift+KeyR');
  await wait(150);
  const said = await toast();
  await E(() => window.overdub.store.undo());
  await wait(100);
  await page.click('.sk-idea.sk-new .sk-put');
  await wait(100);
  const put = await E(([k, from]) => window.overdub.store.track(k).clips.filter((c) => !from.includes(c.id)).map((c) => ({ start: c.start, ns: c.notes.map((n) => c.start + n.t) }))[0], [ids.Keys, from]);
  t.ok(!n0.on && !n0.held && put?.start === 16 && put.ns.length === 2 && put.ns.every((x, i) => near(x, kd[i], 0.01)) && /^Put in the song: 2 notes on Keys at bar 5/.test(said),
    `played along in your own timing, then Shift+R, or its card's Put it in the song: the notes are at the beats they were played (${put?.ns.map((x) => x.toFixed(3)).join(', ')}; keys at ${kd.map((x) => x.toFixed(3)).join(', ')}); Esc turned musical typing off`);
  await undoAll();

  // one input picker: Record's channel is the track's Input
  const gtr = await E(async () => { const a = window.overdub; const id = a.store.dispatch({ type: 'track.add', ref: 'g', track: { kind: 'audio', name: 'Gtr', arm: true } }, { by: 'you' }).created.g; a.input.emit('sketch:mode', 'rec'); await new Promise((r) => setTimeout(r, 150)); return id; });
  await page.selectOption('.sk-inch', '2');
  await wait(100);
  const inp = await E((id) => { const a = window.overdub, tr = a.store.track(id); return { set: tr.input, opens: a.input.audio.inputOf(tr).channel }; }, gtr);
  t.ok(inp.set?.channel === 2 && inp.opens === '2', `the channel picked in Sketch is the record track's Input, the one the recorder opens (${JSON.stringify(inp)})`);
  await undoAll();

  // the sheet on a laptop: the canvas, the line under it and the footer apart, Record on top of a toast
  await page.setViewportSize({ width: 1280, height: 720 });
  await E(() => { const c = window.overdub.input.capture; c.add({ src: 'tap', kind: 'drums', notes: [{ p: 36, t: 0, d: 0.25, v: 0.8 }], tempo: 92 }); window.overdub.input.emit('sketch:mode', 'tap'); });
  await loop(false, 0, 32, ids.Drums, 8);
  await E(() => window.overdub.engine.play(8));
  for (const k of ['KeyF', 'KeyJ', 'KeyK']) { await press(k); await wait(150); }
  await E(() => { window.overdub.engine.stop(); window.overdub.ui.toast('Take 2 is in on Wall, bars 2–5. One more underneath, muted. Undo takes it back.', { action: { label: 'Undo', run() {} } }); });
  await wait(250);
  const lay = await E(() => {
    const sk = document.querySelector('[data-panel="sketch"]'), r = (q) => sk.querySelector(q).getBoundingClientRect(), rec = r('.sk-recbtn');
    const order = [r('.sk-cap'), r('.sk-cv'), r('.sk-pass'), r('.sk-foot')];
    const over = ['cap/canvas', 'canvas/pass', 'pass/foot'].filter((_, i) => { const a = order[i], b = order[i + 1]; return a.bottom > b.top + 0.5 && b.bottom > a.top + 0.5 && a.right > b.left + 0.5 && b.right > a.left + 0.5; });
    return { over, rh: window.overdub.sketch.geom()?.rh, spill: sk.scrollHeight - sk.clientHeight, rec: sk.querySelector('.sk-recbtn').contains(document.elementFromPoint(rec.left + rec.width / 2, rec.top + rec.height / 2)) };
  });
  t.ok(!lay.over.length && lay.rh >= 11 && lay.spill <= 1 && lay.rec, `at 1280 x 720 nothing in the sheet is drawn over anything and Record is on top of a toast (${JSON.stringify(lay)})`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await undoAll();
  t.ok((await E(() => JSON.stringify({ ...window.overdub.store.get(), meta: null }))) === clean, 'all of it undone, the song is what it was, byte for byte');

  await moves(s, ids);
  if (process.env.STATS) console.log(JSON.stringify(await s.stats()));
  t.ok(!s.errs().length, `desk: no page errors${s.errs().length ? ': ' + s.errs().slice(0, 3).join(' | ') : ''}`);
}

/* ================================================================ a knob and a fader moved while it records */
async function moves(s, ids) {
  const { page, E, wait, until, recorder, toast } = s;
  const drag = async (q, dy, { hold = null, steps = 16 } = {}) => {
    const d = page.locator(q).first();
    await d.scrollIntoViewIfNeeded();
    const b = await d.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= steps; i++) { await page.mouse.move(x, y + (dy * i) / steps); await wait(30); }
    const got = hold ? await hold() : null;
    await page.mouse.up();
    return got;
  };
  // a probe: an effect whose output is its knob, so what is heard can be read
  const p = await E(async (PROBE) => {
    const a = window.overdub;
    (await import('/app/src/devices/registry.js')).defineDevice(PROBE, { replace: true });
    const { p: track, f: insert } = a.store.dispatch([{ type: 'project.set', patch: { loop: { on: true, start: 0, end: 4 } } }, { type: 'track.add', ref: 'p', track: { name: 'Probe', kind: 'audio' } }, { type: 'insert.add', track: '$p', ref: 'f', insert: { device: 'test.probe' } }], { by: 'you', label: 'probe' }).created;
    a.store.dispatch({ type: 'auto.write', track, insert, param: 'v', points: '0:0.2 4:0.2' }, { by: 'you' });
    a.ui.select({ track }); a.ui.show('rack'); a.engine.seek(0);
    await new Promise((r) => setTimeout(r, 300));
    const an = a.engine.ctx.createAnalyser(), buf = new Float32Array(512);
    an.fftSize = 512; an.channelCount = 1; an.channelCountMode = 'explicit'; an.channelInterpretation = 'discrete';
    a.engine.instance(track, insert).output.connect(an);
    window.__dc = () => { an.getFloatTimeDomainData(buf); return buf.reduce((x, y) => x + y, 0) / buf.length; };
    return { track, insert };
  }, PROBE);
  const read = () => E((p) => { const a = window.overdub; return { dc: window.__dc(), beat: a.engine.beat, hist: a.store.history.length, knob: +document.querySelector('.rk-card .kn[data-key="v"] .kn-dial').getAttribute('aria-valuenow'), own: a.store.track(p.track).inserts[0].params?.v ?? 0.5, lane: a.store.track(p.track).inserts[0].auto?.v?.points || [] }; }, p);
  const song = () => E(() => JSON.stringify({ ...window.overdub.store.get(), meta: null }));
  const before = await song(), r0 = await read();
  await E(() => window.overdub.input.recorder.record({ countIn: 0 }));
  await until(0.5);
  const dc0 = (await read()).dc;
  const hand = await drag('.rk-card .kn[data-key="v"] .kn-dial', -80, { hold: async () => { await wait(150); const x = await read(); await until(2); return x; } });
  await until(2.8);
  const back = await read();
  await until(4 + (hand.beat + 2) / 2, { grid: true });
  const next = await read();
  await E(() => window.overdub.input.recorder.stop());
  await recorder('idle');
  const end = await read(), top = await E(() => { const h = window.overdub.store.history.at(-1); return { by: h.by, label: h.label }; }), told = await toast();
  const at = (b) => valueAt(end.lane, b, { min: 0, max: 1 });
  t.ok(near(dc0, 0.2, 0.005) && hand.knob > 0.4 && near(hand.dc, hand.knob, 0.01) && near(back.dc, 0.2, 0.01) && near(next.dc, hand.knob, 0.02) && hand.hist === r0.hist,
    `a knob turned while it records is heard as it turns (${dc0.toFixed(2)} → ${hand.dc.toFixed(2)}), let go its lane plays again (${back.dc.toFixed(2)}), and the next pass plays the move (${next.dc.toFixed(2)})`);
  t.ok(end.hist === r0.hist + 1 && top.by === 'you' && /^V, bars? [\d–]+ \(recorded\)$/.test(top.label) && near(at(hand.beat), hand.knob, 0.02) && near(at(0.4), 0.2, 1e-6) && near(at(3.5), 0.2, 1e-6) && end.own === r0.own && /^Recorded into its lane: /.test(told),
    `the take is one step by you ("${top.label}"): the lane has the move where it was made and is as it was either side; the knob's own value is untouched`);
  await E(() => window.overdub.store.undo());
  t.ok((await song()) === before, 'undo takes the move back out exactly');

  // the mixer's fader, onto a track with no lane; then a knob moved with the song just playing, written into its lane after
  await E(() => { const a = window.overdub; a.ui.show('mixer'); a.engine.seek(0); });
  await wait(200);
  const gain = () => E((k) => { const tr = window.overdub.store.track(k); return { g: tr.gain, lane: tr.auto?.gain?.points || [] }; }, ids.Keys);
  const g0 = await gain();
  await E(() => window.overdub.input.recorder.record({ countIn: 0 }));
  await until(0.5);
  await drag(`.mx-strip[data-track="${ids.Keys}"] .mx-thumb`, 80, { steps: 10 });
  await E(() => window.overdub.input.recorder.stop());
  await recorder('idle');
  const g1 = await gain();
  t.ok(g1.g === g0.g && g1.lane.length > 2 && Math.min(...g1.lane.map((x) => x.v)) < g0.g - 6, `a fader pulled down while it records writes the level lane (${g1.lane.length} points), its own level still ${g1.g} dB`);
  await E((p) => { const a = window.overdub; a.store.undo(); a.ui.select({ track: p.track }); a.ui.show('rack'); a.engine.play(0); }, p);
  await until(0.5);
  await drag('.rk-card .kn[data-key="v"] .kn-dial', -60, { steps: 10 });
  await wait(150);
  const m = await read(), offer = await toast();
  await page.locator('.ew-toast .ew-toast-act', { hasText: 'Write it into the lane' }).last().click({ timeout: 5000 });
  await wait(100);
  const w = await read();
  await E(() => window.overdub.engine.stop());
  t.ok(m.hist === r0.hist + 1 && m.own > r0.own && /It stays where you left it\./.test(offer) && w.hist === m.hist + 1 && w.own === r0.own && near(Math.max(...w.lane.map((x) => x.v)), m.own, 0.01),
    `with the song just playing a knob stays where you left it (${m.own}), and Write it into the lane puts the move there instead (up to ${Math.max(...w.lane.map((x) => x.v)).toFixed(2)}, the knob back at ${w.own})`);
}

/* ================================================================ sloppy: what was meant comes out */
async function sloppy(b) {
  const s = await studio(b, { query: 'view=simple&new', fakeAudio: humFile });
  const { page, E, wait, until, recorder } = s;
  const song = () => E(() => { const a = window.overdub, p = a.store.get(); return { tempo: p.tempo, hist: a.store.history.length, said: a.input.recorder.last?.summary || '', tracks: p.tracks.map((x) => x.name), notes: p.tracks.flatMap((x) => x.clips.filter((c) => !c.mute).flatMap((c) => c.notes.map((n) => ({ p: n.p, t: +(c.start + n.t).toFixed(3) })))) }; });
  const fresh = () => E(async () => { const a = window.overdub; a.onboard.stop(); a.engine.stop(); await a.exporter.newSong(); });
  // keys at beats of the take's grid, each from the page at its time
  const play = (plan) => E(async (plan) => { const e = window.overdub.engine; for (const x of plan) { while (e.gridBeat < x.g) await new Promise((r) => setTimeout(r, 5)); for (const k of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(k, { code: x.code, key: x.code.slice(3).toLowerCase(), bubbles: true, cancelable: true })); } }, plan);

  // the first minute's beat: R late in a bar, two passes a little off with the snares rushed, one snare missed badly in
  // the first pass and played again in the second
  await E(() => window.overdub.onboard.firstMinute('tap'));
  await until(7.7, { grid: true });
  await page.keyboard.press('KeyR');
  await wait(30);
  const c = await E(() => { const a = window.overdub, L = a.input.recorder.live(); return { s: L.state, left: L.counting?.beats, g0: a.engine.gridBeat + (L.counting?.beats || 0), from: L.from, click: a.engine.click.on }; });
  const pat = [[0, 36], [1, 38], [2, 36], [3, 38], [4, 36], [5, 38], [6, 36], [7, 38]];
  const passes = [3, 4].map((seed) => perform(pat, { bpm: 120, bars: 1, bpb: 8, jitter: 0.02, rush: { 38: 0.03 }, start: 0, seed }));
  passes[0].find((h) => h.want === 1).t += 0.16;
  // ... and the first kick played in the second pass only, 30 ms before the loop comes round
  passes[0].splice(passes[0].findIndex((h) => h.want === 0), 1);
  passes[1].find((h) => h.want === 0).t = -0.03;
  await play(passes.flatMap((ps, k) => ps.map((h) => ({ g: c.g0 + k * 8 + h.t * 2, code: KEY[h.p] }))).sort((x, y) => x.g - y.g));
  await until(c.g0 + 16.1, { grid: true });
  const lines = await E(() => window.overdub.sketch.ruler().readouts.map((r) => r.text).join(' | '));
  await page.keyboard.press('Space');
  await recorder('idle');
  await wait(300);
  const a = await song(), meant = text(pat.map(([t, p]) => ({ p, t })));
  t.ok(c.s === 'count' && c.left >= 3.75 && c.from === 0 && c.click && a.tracks.join() === 'Drums' && text(a.notes) === meant && /replaced a miss/.test(lines),
    `R late in bar 2 still counts a whole bar in with the click, and 15 sloppy taps come out as what was meant (${text(a.notes)}), the bad miss replaced and the kick just before the loop's end on its downbeat (${lines})`);
  const tm = await E(async () => {
    const a = window.overdub, at = () => a.store.get().tracks[0].clips[0].notes.map((n) => n.t), out = {};
    for (const l of ['As played', 'Loose', 'Tight']) { [...document.querySelectorAll('.sk-band .sk-timing button')].find((x) => x.textContent === l).click(); await new Promise((r) => setTimeout(r, 60)); out[l] = at(); }
    out.steps = a.store.history.length;
    for (let i = 0; i < 4; i++) a.store.undo();
    return { ...out, left: a.store.get().tracks.length };
  });
  const dev = (xs) => Math.max(...xs.map((x) => Math.abs(x - Math.round(x))));
  t.ok(text(tm.Tight.map((x) => ({ p: 0, t: x }))) === text(pat.map(([x]) => ({ p: 0, t: x }))) && dev(tm['As played']) > 0.03 && near(dev(tm.Loose), dev(tm['As played']) / 2, 0.02) && tm.steps === a.hist + 3 && tm.left === 0,
    `its timing after: As played up to ${dev(tm['As played']).toFixed(2)} beats off, Loose half of that, Tight on the grid, a step each; one more undo takes the take and its Drums out together`);

  // someone who waits to hear the click: every hit 130 to 175 ms behind it
  await fresh();
  await E(() => window.overdub.onboard.firstMinute('tap'));
  await page.keyboard.press('KeyR');
  await recorder('rec');
  const lean = await E(async () => {
    const a = window.overdub, rec = a.input.recorder, L = rec.live(), g0 = a.engine.gridBeat - (L.now - L.from);
    [0.31, 0.26, 0.33, 0.27, 0.3, 0.35, 0.28, 0.3].forEach((o, b) => rec.hit(b % 2 ? 'snare' : 'kick', 0.8, { g: g0 + b + o }));
    const res = await rec.stop(), at = () => a.store.get().tracks[0].clips.filter((c) => !c.mute).flatMap((c) => c.notes.map((n) => ({ p: n.p, t: +(c.start + n.t).toFixed(3) })));
    const out = { tight: at(), ms: res.lean?.ms, said: res.summary };
    rec.retime('played'); out.played = at();
    return out;
  });
  t.ok(text(lean.tight) === meant && near(lean.ms, 150, 20) && /behind the click, so your hits are on their beats/.test(lean.said) && lean.played.every((n) => n.t % 1 > 0.2 && n.t % 1 < 0.4),
    `a beat played ${lean.ms} ms behind the click lands on its beats and says so; As played puts it back`);

  // the click off: in your own time, slowing down; the song's tempo comes from the playing
  await fresh();
  await page.keyboard.press('KeyT');
  await wait(200);
  await page.click('.sk-band .sk-bclick');
  await page.keyboard.press('KeyR');
  await wait(100);
  const free = await E(() => ({ s: window.overdub.input.recorder.state, playing: window.overdub.engine.playing }));
  const bar = [[0, 36], [0, 42], [0.5, 42], [1, 38], [1, 42], [1.5, 42], [2, 36], [2, 42], [2.5, 36], [2.5, 42], [3, 38], [3, 42], [3.5, 42]];
  const hits = perform(bar, { bpm: 92, bars: 2, jitter: 0.025, drift: -0.06, start: 0.3, seed: 21 });
  await E(async (hits) => { const t0 = performance.now(); for (const h of hits) { const w = t0 + h.ms - performance.now(); if (w > 0) await new Promise((r) => setTimeout(r, w)); for (const k of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(k, { code: h.code, key: h.code.slice(3).toLowerCase(), bubbles: true, cancelable: true })); } }, hits.map((h) => ({ ms: h.t * 1000, code: KEY[h.p] })));
  await wait(400);
  await page.keyboard.press('Space');
  await recorder('idle');
  await wait(300);
  const f = await song(), want = [...new Set(hits.map((h) => `${NAME[h.p]}@${h.want}`))].sort().join(' ');
  await E(() => window.overdub.store.undo());
  const u = await song();
  t.ok(free.s === 'rec' && !free.playing && text(f.notes) === want && near(f.tempo, 89, 3) && u.tracks.length === 0 && u.tempo === 120 && u.hist === 0,
    `with the click off, a beat in your own time (92 BPM slowing to 86) becomes bars at ${f.tempo} BPM with every hit where it was meant; one undo takes the beat, its track and the tempo`);

  // the same for a hum, through the mic
  await fresh();
  await E(() => { const a = window.overdub; a.ui.show('sketch'); a.input.emit('sketch:mode', 'hum'); });
  await wait(200);
  if (await E(() => window.overdub.input.recorder.captureClick)) await page.click('.sk-band .sk-bclick');
  await page.click('.sk-hum');
  await wait(humSecs * 1000 - 600);
  await page.click('.sk-hum');
  await s.holds(() => window.overdub.store.history.length > 0);
  const h = await song(), sung = hummed.want.map((w) => `${w.m}@${w.beat}`).join(' '), got = h.notes.map((n) => `${n.p}@${n.t}`).join(' ');
  t.ok(h.tracks.join() === 'Melody' && got === sung && near(h.tempo, 100, 4) && h.hist === 1, `a sloppy hum comes back as the tune and rhythm sung, on a new Melody at ${h.tempo} BPM, one undo step (${got}; sung ${sung})`);
  if (process.env.STATS) console.log(JSON.stringify(await s.stats()));
  t.ok(!s.errs().length, `sloppy: no page errors${s.errs().length ? ': ' + s.errs().slice(0, 3).join(' | ') : ''}`);
}

/* ================================================================ a phone */
async function phone(b) {
  const s = await studio(b, { query: 'new', phone: true });
  const { page, E, wait, recorder } = s;
  await E(() => window.overdub.onboard.firstMinute('tap'));
  await wait(300);
  await page.tap('.sk-recbtn');
  await recorder('rec');
  for (const r of ['kick', 'hat', 'snare', 'hat']) { await page.tap(`.sk-pad[data-row="${r}"]`); await wait(240); }
  // (the pinned row wrapped to two once and covered the pads' feet: a low tap on Kick hit Beatbox and opened the mic)
  const seen = await E(() => {
    const foot = document.querySelector('[data-panel="sketch"] .sk-foot').getBoundingClientRect(), hit = (q) => { const e = [...document.querySelectorAll(q)].find((x) => x.getClientRects().length), r = e.getBoundingClientRect(), on = document.elementFromPoint(r.left + r.width / 2, r.bottom - 6); return e.contains(on) ? Math.round(r.height) : 0; };
    return { pads: [...document.querySelectorAll('.sk-pad')].filter((x) => { const r = x.getBoundingClientRect(); return r.height && r.top >= 0 && r.bottom <= foot.top + 0.5; }).length, kick: hit('.sk-pad[data-row="kick"]'), rec: hit('.sk-recbtn'), tour: Math.round(document.querySelector('.ob')?.getBoundingClientRect().height || 0), wide: document.documentElement.scrollWidth };
  });
  await page.tap('.sk-recbtn');
  await recorder('idle');
  await wait(200);
  const n = await E(() => { const a = window.overdub; a.engine.stop(); a.onboard.stop(); return a.store.get().tracks.flatMap((x) => x.clips.flatMap((c) => c.notes)).length; });
  t.ok(seen.pads === 4 && seen.kick > 40 && seen.rec >= 44 && seen.tour <= 64 && seen.wide <= 390 && n === 4, `a phone, recording: four whole pads over a pinned Record (${seen.rec} px), the tour down to a line, and the ${n} taps are in (${JSON.stringify(seen)})`);

  // a 3-bar tune hummed over the 2-bar beat: Keep puts it on a new track, and the song is offered 8 bars
  await E(async () => {
    const a = window.overdub;
    a.input.emit('sketch:mode', 'hum');
    const sr = 48000, mel = [[64, 1], [64, 1], [67, 1], [69, 2], [69, 1], [67, 1], [64, 1], [62, 1], [64, 2]], x = new Float32Array(sr * 6.2);
    let ph = 0, at = 0.3;
    for (const [m, beats] of mel) { const n = beats * 0.5 * sr, i0 = Math.round(at * sr); for (let i = 0; i < n; i++) { ph += 2 * Math.PI * 440 * 2 ** ((m - 69) / 12) / sr; x[i0 + i] = 0.3 * Math.min(1, i / 1440, (n - i) / 1920 + 0.5) * (Math.sin(ph) + 0.35 * Math.sin(2 * ph)); } at += beats * 0.5; }
    await a.input.hum.fromSamples(x, sr);
  });
  // (once the panel has scrolled the hum's card into view)
  await s.holds(() => { const e = document.querySelector('.sk-take .btn-go'), r = e?.getBoundingClientRect(); return r && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, null, 2500);
  const keep = await E(() => { const e = document.querySelector('.sk-take .btn-go'), r = e.getBoundingClientRect(); return { label: e.innerText.trim(), on: e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), wide: [...document.querySelectorAll('[data-panel="sketch"] :is(button, select)')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().right > innerWidth + 0.5).length }; });
  await page.tap('.sk-take .btn-go');
  await wait(200);
  const eight = await E(() => {
    [...document.querySelectorAll('.ew-toast button')].find((x) => x.textContent === 'Make it 8 bars')?.click();
    return window.overdub.store.get().tracks.map((x) => `${x.name} ${x.clips.filter((c) => !c.mute).map((c) => `${c.start}+${c.length}`).join(',')}`).join('; ');
  });
  t.ok(keep.label === 'Keep on a new track' && keep.on && !keep.wide && eight === 'Drums 0+8,8+8,16+8,24+8; Melody 0+12,16+12', `a hum: "${keep.label}" in reach, and Make it 8 bars runs the beat and the 3-bar tune under each other (${eight})`);
  if (process.env.STATS) console.log(JSON.stringify(await s.stats()));
  t.ok(!s.errs().length, `phone: no page errors${s.errs().length ? ': ' + s.errs().slice(0, 3).join(' | ') : ''}`);
}

const ONLY = process.env.ONLY?.split(',');
const b = await open('/app/', { query: 'demo' });
try {
  const on = (n) => !ONLY || ONLY.includes(n);
  if (on('live')) await part('live', () => live(b));
  await b.page.goto('about:blank');
  await Promise.all([['desk', desk], ['sloppy', sloppy], ['phone', phone]].filter(([n]) => on(n)).map(([n, run]) => part(n, () => run(b))));
} finally { await b.close(); }
t.done();
