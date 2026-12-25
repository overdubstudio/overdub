// The transport under your hands, on the fast clock (tools/fast-clock.js), one demo song on light instruments:
//   the marker  (docs/research/CAPTURE-AND-LAYERING.md) a lane drag and a ruler click set it, Space plays from it and
//               stop comes back to it (a loop, the killswitch and an agent's play too), Shift+Space plays on, a reload
//               keeps it
//   the click   Shift+K steps the count-in, K the click, the options kept over a reload, an old setting carried over
//   the keys    while musical typing or Tap holds the letters, L, S and K play and command nothing
//   R           at the marker on bar 5: a bar of count-in, then a take from bar 5 with the keys where they were played;
//               the controls lock and unlock, the click sounds for the take only; while playing, a whole bar to come
//               in on; R again calls it off; on a blank song the same press makes the track
//   the bar     holds everything at 1280, 1366 and 1440
// The first minute: onboard-test, pick-sound-test. Where a take lands in real time, passes and punches: record-test.
//   node tools/transport-rec-test.js
import { open, tally } from './pw.js';
import { fast, lightBand } from './fast-clock.js';

const T = tally('transport-rec');
const s = await open('/tools/engine-test.html', { width: 1440, height: 900 });
await fast(s, { to: '/app/?demo' });
const { page } = s, E = (fn, a) => page.evaluate(fn, a), wait = (ms) => page.waitForTimeout(ms), key = (k) => page.keyboard.press(k);
const until = (fn, a, ms = 12000) => page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false);
const rec = (st) => until((st) => window.overdub.input.recorder.state === st, st);
const neutral = () => E(() => { document.activeElement?.blur?.(); document.querySelector('.ar-scroll')?.focus({ preventScroll: true }); });
const ready = async () => { await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 }); await wait(300); await E(() => { const u = window.overdub.ui, a = u.announce; window.__said = []; u.announce = (t) => { window.__said.push(String(t)); return a(t); }; }); };
const loop = (l) => E((l) => window.overdub.store.dispatch({ type: 'project.set', patch: { loop: l } }, { by: 'you', label: 'loop' }), l);
const st = () => E(() => { const o = window.overdub, r = o.input.recorder, c = o.engine.click; return { marker: o.transport.marker.beat, beat: o.engine.beat, playing: o.engine.playing, rec: r.state, from: r.live()?.from, pos: document.querySelector('.tp-pos-bar')?.textContent, ink: !!document.querySelector('.tp-pos')?.classList.contains('counting'), n: o.arranger.recView?.()?.count ?? null, lamp: document.querySelector('.tp-rec').className, met: document.querySelector('.tp-met').classList.contains('on'), click: c.on, takes: o.transport.click.get().takes, level: c.level, count: r.countIn, locked: document.querySelector('.tp-tempo').classList.contains('tp-locked'), loop: JSON.stringify(o.store.get().loop), hist: o.store.history.length, solo: o.store.get().tracks.filter((t) => t.solo).length, stop: o.transport.marker.lastStop }; });
const x = (b) => E((b) => window.overdub.arranger.xOf(b), b);
const stop = async () => { await neutral(); await key('Space'); await until(() => !window.overdub.engine.playing); await wait(100); return st(); };
const play = async (ms) => { await neutral(); await key('Space'); await wait(ms); return st(); };

try {
  await ready(); await lightBand(page);
  await loop({ on: false });
  await E(async () => { await window.overdub.engine.start(); window.overdub.arranger.zoomTo?.(0, 48); });
  await wait(200);
  const box = await (await page.$('.ar-rulerwrap')).boundingBox(), ruler = async (b) => { await page.mouse.click(await x(b), box.y + box.height - 8); await wait(120); return st(); };

  /* ---- the marker */
  const y = await E(() => { const o = window.overdub; return o.arranger.yOf(o.store.get().tracks.find((t) => !t.clips.some((c) => c.start < 20 && c.start + c.length > 12)).id); });
  const [x4, x5] = [await x(12.2), await x(15.8)];
  await page.mouse.move(x4, y); await page.mouse.down(); await page.mouse.move((x4 + x5) / 2, y, { steps: 3 }); await page.mouse.move(x5, y, { steps: 3 }); await page.mouse.up(); await wait(150);
  const a0 = await st(), a1 = await play(1000), a2 = await stop();
  T.ok(a0.marker === 12 && a0.beat === 12 && a1.playing && a1.beat > 12.5 && a2.beat === 12 && a2.pos.startsWith('4.1.1'), `a drag over bar 4 puts the marker there; Space plays from it (${a1.beat.toFixed(2)}) and Space again comes back to it (${a2.pos})`);
  await key('Shift+Space'); await wait(300);
  const a3 = await st(), a4 = await stop();
  T.ok(a3.playing && a3.beat > a2.stop && a3.beat < a2.stop + 1.5 && a4.beat === 12, `Shift+Space plays on from where it stopped (${a2.stop.toFixed(2)} → ${a3.beat.toFixed(2)}), the marker staying put`);
  const b0 = await ruler(30.4); await play(300); const b1 = await ruler(37), b2 = await stop();
  T.ok(b0.marker === 28 && b0.beat === 28 && b1.playing && b1.marker === 36 && b1.beat >= 36 && b1.beat < 38 && b2.beat === 36, `a click anywhere in bar 8 of the ruler is bar 8; clicked while playing, the song jumps there and stop comes back there (${b1.beat.toFixed(2)}, ${b2.beat})`);
  await key('Home'); await wait(100); const home = await st();
  await loop({ on: true, start: 8, end: 12 });
  const c0 = await ruler(5), c1 = await play(200);
  const wraps = await E(async () => { let n = 0; const o = window.overdub, off = o.engine.on('transport', (e) => { if (e.why === 'loop') n++; }); for (let i = 0; i < 100 && n < 1; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 200)); off(); return [n, o.engine.beat]; });
  const c2 = await stop(); await loop({ on: false });
  T.ok(home.marker === 0 && home.beat === 0 && c0.marker === 4 && c1.beat >= 4 && c1.beat < 6 && wraps[0] === 1 && wraps[1] >= 8 && wraps[1] < 12 && c2.beat === 4, `Home is bar 1; with a loop ahead Space still plays from the marker, cycles once in it (${wraps[1].toFixed(2)}), and stops back on the marker`);
  await E(() => window.overdub.engine.play(48)); await wait(300); const d0 = await st();
  await neutral(); await key('Shift+Escape'); await until(() => !window.overdub.engine.playing); await wait(300); const d1 = await st();
  T.ok(d0.beat >= 48 && d0.marker === 4 && !d1.playing && d1.beat === 4, `an agent's play leaves the marker, and the killswitch comes back to it (${d1.beat})`);

  /* ---- the ball and the click */
  await play(400);
  const ball = []; for (let i = 0; i < 6; i++) { ball.push(await E(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => { const o = window.overdub, b = o.transport.ball; r([o.engine.beat, b.beat, b.cell, [...document.querySelectorAll('.tp-ball .tp-beats i')].findIndex((e) => e.classList.contains('now'))]); }))))); await wait(180); }
  await stop();
  T.ok(ball.every(([e, b, c, lit]) => Math.abs(e - b) < 0.25 && c === Math.floor(b % 4 + 1e-9) && lit === c) && new Set(ball.map((b) => b[2])).size >= 3, `the ball is on the beat you hear (${ball.map((b) => `${b[0].toFixed(2)}→${b[2] + 1}`).join(' ')})`);
  const ci = []; for (let i = 0; i < 3; i++) { await key('Shift+KeyK'); await wait(60); ci.push((await st()).count); }
  await key('KeyK'); await wait(60); const k1 = await st(); await key('KeyK'); await wait(60); const k2 = await st();
  T.ok(ci.join() === '2,0,1' && k1.click && k1.met && !k2.click, `Shift+K steps the count-in (${ci.join(', ')} bars) and K turns the click on and off`);
  await page.click('.tp-caret'); await page.waitForSelector('.tp-clickpop');
  await page.click('.tp-clickpop .tog:nth-of-type(2)'); await page.click('.tp-clickpop [role=radio]:nth-of-type(2)');
  await E(() => { const r = document.querySelector('.tp-clickpop input[type=range]'); r.value = '-9'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('.tp-clickpop .tog:nth-of-type(1)'); await key('Escape');
  await E(() => window.overdub.engine.seek(20)); await wait(700);
  await page.reload({ waitUntil: 'load' }); await ready(); const e0 = await st();
  await E(() => localStorage.setItem('overdub:click', JSON.stringify({ on: true, whileRecording: true, level: 0 })));
  await page.reload({ waitUntil: 'load' }); await ready(); const e1 = await st();
  T.ok(e0.click && !e0.takes && e0.level === -9 && e0.count === 2 && e0.met && e0.marker === 20 && e0.beat === 20, `the click's options and the marker are kept over a reload (${JSON.stringify([e0.click, e0.takes, e0.level, e0.count, e0.marker])})`);
  T.ok(!e1.click && e1.takes, 'the old "only while recording" setting becomes the click off, on for takes');
  await lightBand(page); await loop({ on: false });
  const keys = await E(async () => { const o = window.overdub; o.transport.click.set({ on: false, whileRecording: false, level: 0, takes: true }); o.transport.click.setCountIn(1); await o.engine.start(); const id = o.store.get().tracks.find((t) => t.name === 'Keys').id; o.ui.select({ track: id }); o.transport.marker.set(16); return id; });

  /* ---- the letter keys, held */
  await neutral(); const h0 = await st();
  await E(() => { const o = window.overdub; window.__n = []; o.input.on('note', (e) => { if (e.on) window.__n.push(`${e.src}:${e.p}`); }); o.input.tap.on('hit', (e) => window.__n.push(e.row)); });
  await key('Backquote'); await wait(100); const lamp = await E(() => document.querySelector('.tp-hold').textContent);
  for (const k of ['KeyL', 'KeyS', 'KeyK']) { await key(k); await wait(80); }
  await page.click('.tp-hold'); await wait(100); const freed = await E(() => [window.overdub.input.qwerty.on, document.querySelector('.tp-hold').hidden]);
  await E(() => { window.overdub.ui.show('sketch'); window.overdub.input.setMode('tap'); }); await wait(100); await key('KeyK'); await wait(80);
  const h1 = await st(), hn = await E(() => { window.overdub.input.setMode(null); return window.__n; });
  T.ok(/^Keys play/.test(lamp) && freed.join() === 'false,true' && hn.length === 4 && hn.slice(0, 3).every((n) => /^qwerty:/.test(n)) && hn[3] === 'hat' && h1.loop === h0.loop && h1.click === h0.click && h1.solo === h0.solo && h1.hist === h0.hist, `while typing or Tap holds the letters they play and command nothing (${hn.join(' ')}), and the bar says so ("${lamp}")`);

  /* ---- R at the marker, bar 5 */
  await neutral(); await key('KeyR');
  const cs = [await st()]; while (cs.at(-1).rec === 'count' && cs.length < 80) { await wait(60); cs.push(await st()); }
  const cnt = cs.filter((c) => c.rec === 'count' && c.beat < 16), pos = [...new Set(cnt.map((c) => c.pos))], ns = [...new Set(cnt.map((c) => c.n).filter((n) => n != null))];
  T.ok(cnt.every((c) => c.beat >= 11.95 && c.ink && c.met && /\bcounting\b/.test(c.lamp)) && pos.join(' ') === '−1.4 −1.3 −1.2 −1.1' && ns.join() === '4,3,2,1', `R on bar 5 counts in over bar 4: the position (${pos.join(' ')}), one numeral (${ns.join(' ')}), both lamps`);
  await until(() => window.overdub.engine.beat >= 17); const r0 = await st();
  await key('KeyL'); await E(() => { const q = window.overdub.input.qwerty; q.setQuantize(false); q.setScaleLock(false); }); await key('Backquote');
  const at = []; for (const k of ['KeyA', 'KeyG']) { at.push((await st()).beat); await page.keyboard.down(k); await wait(200); await page.keyboard.up(k); await wait(300); }
  const r1 = await st(); await key('Space'); await rec('idle'); await wait(800); const r2 = await st();
  const tk = await E((id) => { const o = window.overdub, c = o.store.track(id).clips.find((c) => c.take && !c.mute); return { start: c?.start, len: c?.length, by: c?.by, notes: (c?.notes || []).filter((n) => n.by === 'you').map((n) => [n.p, c.start + n.t]), said: window.__said.join(' | ') }; }, keys);
  const lat = tk.notes.map((n, i) => Math.abs(n[1] - at[i]));
  T.ok(r0.rec === 'rec' && r0.locked && r0.click && r0.met && /\bon\b/.test(r0.lamp) && r1.rec === 'rec' && r1.loop === h0.loop, 'then it records: tempo locked, the click on for the take, L leaving the loop alone');
  T.ok(tk.start === 16 && tk.by === 'you' && tk.notes.map((n) => n[0]).join() === '60,67' && lat.every((d) => d < 0.03), `Space keeps it: a take from bar 5, its two notes where they were played (${tk.notes.map((n, i) => `${n[1].toFixed(2)} for ${at[i].toFixed(2)}`).join(', ')})`);
  T.ok(!r2.locked && !r2.click && !r2.met && !/\b(on|counting|keeping)\b/.test(r2.lamp) && !r2.playing && r2.beat === 16 && /Counting in, 1 bar\. Recording on Keys from bar 5\./.test(tk.said) && /Take kept\./.test(tk.said), 'afterwards everything unlocks, the click is off, the playhead is on the marker, and a screen reader heard both ends');
  await key('Backquote');
  // no click for takes: the count-in still clicks
  await E(() => window.overdub.transport.click.set({ takes: false })); await neutral(); await key('KeyR'); await wait(250); const q0 = await st();
  await key('KeyR'); await rec('idle'); await wait(200); const q1 = await st(); await E(() => window.overdub.transport.click.set({ takes: true }));
  T.ok(q0.rec === 'count' && !q0.click && q0.met && !q1.met && q1.hist === r2.hist, 'with no click for takes the count-in still clicks; R again calls it off and leaves nothing');

  /* ---- R while it plays: a whole bar to come in on */
  await E(() => window.overdub.engine.play(17.5)); await until(() => window.overdub.engine.beat >= 18.1);
  await neutral(); await key('KeyR');
  const ps = [await st()]; while (ps.at(-1).rec === 'count' && ps.length < 160) { await wait(50); ps.push(await st()); }
  const lab = [...new Set(ps.filter((c) => c.rec === 'count' && c.beat < 24).map((c) => c.pos))], end = ps.at(-1);
  T.ok(ps[0].from === 24 && lab.join(' ') === '−2.2 −2.1 −1.4 −1.3 −1.2 −1.1' && ps.filter((c) => /^−2/.test(c.pos)).every((c) => c.n == null) && end.rec === 'rec' && end.beat >= 23.9 && end.beat < 24.6, `R late in bar 5 counts to bar 7 (${lab.join(' ')}) and records from there (beat ${end.beat.toFixed(2)})`);
  await key('Space'); await rec('idle'); await wait(300);
  await E(() => window.overdub.engine.play(17.5)); await wait(150); await neutral(); await key('KeyR'); await wait(100); const p0 = await st(); await key('KeyR'); await wait(120); const p1 = await st(); await E(() => window.overdub.engine.stop());
  T.ok(p0.rec === 'count' && p1.rec === 'idle' && p1.playing && !p1.ink, 'R again inside that count cancels it and the song plays on');

  /* ---- a blank song: R makes the track and records in one press */
  await E(() => window.overdub.exporter.newSong()); await wait(300);
  await neutral(); await key('Backquote'); await wait(60); await neutral(); await key('KeyR'); await wait(60); const n0 = await st();
  await rec('rec'); await wait(200); await page.keyboard.down('KeyD'); await wait(200); await page.keyboard.up('KeyD'); await wait(200); await key('Space'); await rec('idle'); await wait(300);
  const nb = await E(() => { const o = window.overdub, f = () => o.store.get().tracks.map((t) => `${t.name}:${t.clips.flatMap((c) => c.notes.map((n) => n.p)).join('+')}`).join(), a = f(); while (o.store.canUndo()) o.store.undo(); return [a, f()]; });
  T.ok(n0.rec === 'count' && /^Keys\S*:64$/.test(nb[0]) && nb[1] === '', `on a blank song one press of R makes Keys and records on it (${nb[0]}), and undo leaves the song blank ("${nb[1]}")`);

  /* ---- the bar holds */
  const fit = [];
  for (const w of [1280, 1366, 1440]) { await page.setViewportSize({ width: w, height: 800 }); await wait(200); fit.push(await E(() => { const row = document.querySelector('.tp-row'), r = row.getBoundingClientRect(), vis = (q) => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }; return [Math.round(Math.max(...[...row.children].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect().right)) - r.right), vis('.tp-loop'), vis('.tp-rec'), vis('.tp-kill')].join(); })); }
  T.ok(fit.every((f) => /^(-\d+|0),true,true,true$/.test(f)), `at 1280, 1366 and 1440 the bar fits with the loop, R and All off on it (${fit.join(' / ')})`);
} catch (e) { T.ok(false, 'ran to the end: ' + (e?.stack || e)); }
const errs = s.errors.filter((e) => !/Failed to load resource|favicon|net::ERR|fonts\.g/.test(e));
T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
await s.close();
T.done();
