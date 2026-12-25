// Tab in the studio, on the fast clock (tools/fast-clock.js), one demo song:
//   the lane    Suggest a riff's takes; Hold to hear is a preview that always lets go; Keep is the song's, one undo
//   playing     the lane and the neck follow the song; what you play is judged in time, by the stream and by a key;
//               Learn it waits on each note
//   the agent   write_tab lands in free bars and asks over notes, also on a song from a link; suggest_riff's takes;
//               nothing is written under a recording
//   Notes' Tab  a fret picked, moved, typed (Scale lock), Drop D: pitches kept, one undo each
//   a phone     the lane scrolls with the song, inside the screen, 44 px controls
// Tab text, places through ops/split/save, the riff writer and the judge: test/unit/tabs*.test.js.
//   node tools/tabs-test.js
import { open, tally } from './pw.js';
import { fast, lightBand } from './fast-clock.js';
import * as FB from '../app/src/core/fretboard.js';

const T = tally('tabs');
const s = await open('/tools/engine-test.html');
await fast(s, { to: '/app/?demo' });
const { page } = s, E = (fn, a) => page.evaluate(fn, a), wait = (ms) => page.waitForTimeout(ms);
const until = (fn, a, ms = 15000) => page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false);
const run = (n, i, by = 'mcp:test') => E(([n, i, by]) => window.overdub.tools.run(n, i, { by }), [n, i, by]);
const song = () => E(() => JSON.stringify({ ...window.overdub.store.get(), meta: 0 }));
const boot = async () => { await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 }); await until(() => !!window.overdub.jam?.rigs && !!window.overdub.tabs); await E(() => { const o = window.overdub; document.querySelector('.ar-welcome-x')?.click(); o.transport.click.set({ on: false }); o.input.recorder.setCountIn(0); }); await page.click('#ew-tab-jam'); await wait(300); };
const now = () => E(() => { const o = window.overdub, g = o.jam.guitars().keys; return { clips: g?.clips.length ?? 0, playing: o.engine.playing || !!o.engine.starting, hist: o.store.history.length, shows: o.tabs.describe().shows, takes: o.tabs.state.takes?.items.length ?? 0, from: o.tabs.state.takes?.from ?? null, last: o.store.history.at(-1)?.label }; });

try {
  await boot(); await lightBand(page);
  await E(() => window.overdub.engine.start());

  /* ---- the lane */
  await page.click('.tb-suggest'); await until(() => window.overdub.tabs.state.takes?.items.length === 3); await E(() => window.overdub.jam.levelled); await wait(100);
  const a0 = await now(), s0 = await song();
  const box = await (await page.$('.tb-take[data-i="1"] .tb-hold')).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await until(() => window.overdub.engine.playing); const a1 = await now();
  await page.mouse.up(); await until(() => !window.overdub.engine.playing && !window.overdub.jam.guitars().keys.clips.length, null, 4000); const a2 = await now(), s2 = await song();
  await E(() => { const t = window.overdub.tabs; t.hold(2, true); t.hold(2, false); }); await wait(800); const a3 = await now(), s3 = await song();
  T.ok(a0.takes === 3 && a0.from === 'house' && a0.clips === 0 && a1.clips === 1 && a1.playing && /^Take B/.test(a1.shows) && a1.hist === a0.hist && [a2, a3].every((a) => !a.playing && !a.clips && a.hist === a0.hist) && s2 === s0 && s3 === s0, `Suggest a riff offers three takes; Hold to hear plays one as a preview ("${a1.shows}"), and let go, even at once, it has stopped and the song is as it was`);
  await page.click('.tb-take[data-i="0"] .tb-take-pick'); await page.click('.tb-keep'); await wait(150);
  const k = await E(() => { const o = window.overdub, c = o.jam.guitars().keys.clips[0]; return { n: c?.notes.length, placed: c?.notes.every((n) => Number.isInteger(n.s) && Number.isInteger(n.f)), by: c?.by, start: c?.start, kept: o.store.history.at(-1).keptBy }; }), s4 = await song();
  await E(() => window.overdub.store.undo()); const s5 = await song(); await E(() => window.overdub.store.redo());
  T.ok(k.n > 8 && k.placed && k.by === 'overdub' && k.kept === 'you' && k.start === 0 && s5 === s0 && await song() === s4, `Keep puts it on the Guitar track, ${k.n} notes with their places, signed by the house and kept by you; one undo gives back the very song, redo the riff`);
  const txt = await E(() => window.overdub.tabs.text());
  T.ok(FB.parseTab(txt).notes.length === k.n, 'Copy tab’s text reads back to as many notes');

  /* ---- playing along */
  // (onto a track that is there: a key with none to play makes one, and an edit starts the pass's marks again)
  await E(() => { const o = window.overdub; o.ui.select({ track: o.store.get().tracks.find((t) => t.name === 'Keys').id }); });
  await page.click('.tb-loop'); const loop = await E(() => window.overdub.store.get().loop);
  const gs = await E(() => window.overdub.tabs.part().groups.map((g) => ({ i: g.i, t: g.t, p: g.p })));
  const passes = await E(() => window.overdub.tabs.passes.length);
  await E(() => window.overdub.transport.playStop()); await until(() => window.overdub.engine.playing);
  const heard = await E(async (gs) => {
    const o = window.overdub, mpb = 60000 / o.store.get().tempo, out = [], { windowsOf } = await import('/app/src/core/playalong.js');
    // (a hit; then early and late by a little more than a hit allows, and said at once: past the window the note is missed)
    const off = (k) => { const w = windowsOf(gs, k, mpb); return w.hit + (w.late - w.hit) / 4; };
    for (const [k, ms] of [[0, 0], [1, -off(1)], [2, off(2)]]) { const at = gs[k].t + ms / mpb; while (o.engine.beat < Math.max(gs[k].t, at)) await new Promise((r) => setTimeout(r, 5)); out.push(o.tabs.hear({ p: gs[k].p, beat: at, src: 'guitar' })?.mark); }
    const g = gs.find((x) => x.t > o.engine.beat + 0.3); while (o.engine.beat < g.t) await new Promise((r) => setTimeout(r, 5));
    o.input.noteOn('test', g.p, 0.8, 'qwerty'); await new Promise((r) => setTimeout(r, 100)); o.input.noteOff('test', g.p, 'qwerty');
    return { out, key: o.tabs.follow.marks.get(g.i) };
  }, gs);
  const look = []; for (let i = 0; i < 5; i++) { await wait(300); look.push(await E(() => { const o = window.overdub, b = o.engine.beat, pt = o.tabs.part(), on = pt.notes.filter((n) => b >= pt.start + n.t - 0.1 && b < pt.start + n.t + Math.max(0.12, n.d) + 0.1).map((n) => `${n.s}:${n.f}`), geo = o.tabs.geometry, cv = document.querySelector('.tb-cv'), k = cv.width / geo.W; let green = 0; for (let d = -10; d <= 10; d++) { const p = cv.getContext('2d').getImageData(Math.round((geo.xOf(b) + d) * k), Math.round((geo.yOf(0) + 5) * k), 1, 1).data; green = Math.max(green, p[1] - p[2]); } const neck = (o.jam.state.tabNow || []).map((x) => `${x.s}:${x.f}`); return { green, neck: neck.length, ok: neck.every((x) => on.includes(x)) }; })); }
  T.ok(loop.on && loop.start === 0 && loop.end === 16 && look.every((l) => l.green > 60 && l.ok) && look.some((l) => l.neck), 'Loop the riff and play: the lane’s playhead is on the beat and the neck lights the note sounding');
  T.ok(heard.out.join() === 'hit,early,late' && heard.key?.mark === 'hit' && Math.abs(heard.key.ms) < 60, `what is played along is judged in time: ${heard.out.join(', ')}; a key on the beat, ${heard.key?.mark} (${heard.key?.ms} ms)`);
  const over = await until((n) => window.overdub.tabs.passes.length > n, passes, 20000), pass = await E(() => window.overdub.tabs.passes.at(-1));
  T.ok(over && pass.hit === 2 && pass.early === 1 && pass.late === 1, `the pass is counted at the loop’s wrap ("${pass?.line}")`);
  await E(() => window.overdub.transport.playStop()); await until(() => !window.overdub.engine.playing);
  await page.click('.tb-learn'); await E(() => window.overdub.transport.marker.set(0)); await page.click('.tb-play');
  const L = () => E(() => { const o = window.overdub; return { ...o.tabs.learning, playing: o.engine.playing, hushed: o.engine.hushed.length }; });
  await until(() => window.overdub.tabs.learning.waiting); const l1 = await L();
  await E((p) => window.overdub.tabs.hear({ p: p + 1, src: 'keys' }), gs[0].p); await wait(250); const l2 = await L();
  await E((p) => { window.overdub.input.noteOn('test', p, 0.8, 'qwerty'); window.overdub.input.noteOff('test', p, 'qwerty'); }, gs[0].p);
  await until(() => window.overdub.tabs.learning.i === 1 && window.overdub.tabs.learning.waiting); const l3 = await L(); await page.click('.tb-learn'); const l4 = await L();
  T.ok(l1.waiting && !l1.playing && l1.i === 0 && l1.hushed === 1 && l2.waiting && l2.i === 0 && !l2.playing && l3.i === 1 && Math.abs(l3.at - gs[1].t) < 1e-6 && l4.hushed === 0, `Learn it stops at a note with the riff silent, a wrong one doesn’t move it, the right one takes it to the next (beat ${l3.at}); off, the riff is heard again`);
  await E(() => { if (window.overdub.engine.playing) window.overdub.transport.playStop(); });

  /* ---- the agent's tab */
  const TAB = `  |1e+a2e+a3e+a4e+a|1e+a2e+a3e+a4e+a|
e |----------------|----------------|
B |----------------|----------------|
G |--------2===----|----------------|
D |----2=3=----2=0=|2=======--------|
A |0===--------3=--|----------------|
E |----------------|----------------|`;
  const tf = await run('tab_for', { track: 'Keys guitar' });
  const w = await run('write_tab', { tab: TAB, at_bar: 5, name: 'Chorus riff', reason: 'a riff for the chorus' });
  const wc = await E((id) => { const c = window.overdub.store.findClip(id)?.clip; return c && { start: c.start, by: c.by, places: c.notes.map((n) => `${n.s}:${n.f}`).join(' ') }; }, w.clip?.id);
  T.ok(tf.notes.length === k.n && tf.fingering.places_kept === k.n && w.landed === 'clip' && wc.start === 16 && wc.by === 'mcp:test' && wc.places.startsWith('1:0 2:2') && wc.places.split(' ').length === 8, `tab_for reads the riff with its places; write_tab lands in free bars at bar 5, signed (${wc?.places})`);
  const s6 = await song(), c1 = await run('write_tab', { tab: TAB, at_bar: 1 }), s7 = await song();
  await page.click('.tb-keep'); await wait(200); const c2 = await run('get_variation_result', { id: c1.id }), first = await E(() => { const c = window.overdub.jam.guitars().keys.clips.find((c) => c.start === 0); return `${c.by} ${c.notes.length}`; });
  await E(() => window.overdub.store.undo()); const s8 = await song(); await E(() => window.overdub.store.redo());
  T.ok(c1.landed === 'card' && c1.status === 'pending' && s7 === s6 && c2.kept === true && first === 'mcp:test 8' && s8 === s6, 'over notes it changes nothing and asks on a card; Keep on the lane replaces them, and one undo gives the bars back');
  const link = await E(async (tab) => { const o = window.overdub; o.share.listening = true; try { const a = await o.tools.run('write_tab', { tab, at_bar: 7 }, { by: 'mcp:test' }), b = await o.tools.run('write_tab', { tab, at_bar: 1 }, { by: 'mcp:test' }); return [a.landed, b.landed]; } finally { o.share.listening = false; for (const r of o.tools.requests.values()) if (r.status === 'pending') o.tools.answer(r.id, -1); } }, TAB);
  T.ok(link.join() === 'clip,card', `on a song from a link, the same: free bars take it, bars with notes wait for the person (${link})`);
  const sr = await run('suggest_riff', { section: 'Chorus', style: 'funk', takes: 3, reason: 'riffs' });
  await until((id) => document.querySelectorAll(`.ag-vars[data-id="${id}"] .ag-letter.num`).length >= 3, sr.id, 5000);
  const same = await E((id) => { const l = window.overdub.tabs.state.takes.items.map((x) => `${x.letter}:${x.label}`).sort().join(), c = [...document.querySelectorAll(`.ag-vars[data-id="${id}"] .ag-take`)].filter((e) => e.querySelector('.ag-letter.num')).map((e) => `${e.querySelector('.ag-letter.num').textContent.trim()}:${e.querySelector('.ag-take-h b')?.textContent}`).sort().join(); return l === c; }, sr.id);
  await page.click('.tb-take[data-i="1"] .tb-take-pick'); await page.click('.tb-keep'); await wait(200);
  const sk = await run('get_variation_result', { id: sr.id }), sc = await E(() => window.overdub.jam.guitars().keys.clips.find((c) => c.start === 16));
  T.ok(sr.status === 'pending' && sr.takes.length === 3 && same && sk.picked && sc?.by === 'mcp:test' && /Funk/.test(sc.name), `suggest_riff’s three takes have the same letters on the lane and the agent’s card, and the one kept lands ("${sc?.name}")`);
  await E(() => { const o = window.overdub; o.transport.marker.set(0); o.ui.select({ track: o.jam.guitars().keys.id }); }); await page.keyboard.press('r'); await until(() => window.overdub.input.recorder.state === 'rec');
  const s9 = await song(), rec = await Promise.all([run('write_tab', { tab: TAB, at_bar: 7 }), run('suggest_riff', {})]), s10 = await song();
  await E(() => (window.overdub.input.recorder.cancel || window.overdub.input.recorder.stop).call(window.overdub.input.recorder)); await until(() => window.overdub.input.recorder.state === 'idle'); await wait(200);
  T.ok(rec.every((r) => r.error === 'recording') && s10 === s9, 'while the person records on that track, neither writes a thing');

  /* ---- the Notes panel's tab */
  await E(() => { const o = window.overdub; if (o.engine.playing) o.transport.playStop(); const g = o.jam.guitars().keys, c = [...g.clips].sort((a, b) => b.notes.length - a.notes.length)[0]; o.ui.select({ track: g.id, clip: c.id, notes: [] }); o.ui.show('pianoroll'); }); await wait(300);
  const STD = [40, 45, 50, 55, 59, 64], AMIN = [9, 11, 0, 2, 4, 5, 7];
  const pick = await E((S) => { const o = window.overdub, pt = o.pianoroll.tab.part(), n = pt.notes.find((n) => n.s < 5 && n.p >= S[n.s + 1] && !pt.notes.some((x) => x !== n && x.s === n.s + 1 && x.t < n.t + Math.max(0.06, n.d) && n.t < x.t + Math.max(0.06, x.d))), sc = document.querySelector('.prt-scroll'); sc.scrollLeft = Math.max(0, o.pianoroll.tab.at(n.id).x - sc.getBoundingClientRect().left - 200); return { id: n.id, p: n.p, s: n.s }; }, STD);
  const at = await E((id) => window.overdub.pianoroll.tab.at(id), pick.id), note = () => E((id) => { const o = window.overdub, n = o.store.findClip(o.ui.state.selection.clip).clip.notes.find((x) => x.id === id); return { p: n.p, s: n.s, f: n.f, h: o.store.history.length }; }, pick.id);
  const t0 = await song(), n0 = await note();
  await page.mouse.click(at.x, at.y); await wait(100); await page.keyboard.press('ArrowUp'); await wait(100); const n1 = await note();
  await page.keyboard.press('Digit1'); await page.keyboard.press('Digit0'); await wait(100); const n2 = await note(); await wait(1000);
  await page.keyboard.press(`Digit${[1, 2, 3, 4, 5, 6, 7, 8, 9].find((f) => !AMIN.includes((STD[n1.s] + f) % 12))}`); await wait(100); const n3 = await note();
  T.ok(n1.p === pick.p && n1.s === pick.s + 1 && n1.f === pick.p - STD[n1.s] && n1.h === n0.h + 1 && n2.f === 10 && n2.s === n1.s && n2.p === STD[n1.s] + 10 && n2.h === n1.h + 1 && JSON.stringify(n3) === JSON.stringify(n2), `a fret clicked, ↑ moves it a string at the same pitch, typing 1 0 puts it on the 10th fret in one step, and a fret out of the key is refused (string ${n0.s} to ${n1.s}, ${n1.p} to ${n2.p})`);
  const ps = () => E(() => { const o = window.overdub, c = o.store.findClip(o.ui.state.selection.clip).clip, pt = o.pianoroll.tab.part(); return { p: c.notes.map((n) => n.p).join(), tuning: c.tuning, fits: pt.notes.every((n) => [38, 45, 50, 55, 59, 64][n.s] + n.f === n.p) }; }), q0 = await ps();
  await page.selectOption('.prt-tuning', 'drop-d'); await wait(100); const q1 = await ps();
  await E((n) => { const o = window.overdub; while (o.store.history.length > n) o.store.undo(); }, n0.h);
  T.ok(q1.tuning === 'drop-d' && q1.p === q0.p && q1.fits && await song() === t0, 'Drop D re-fingers the tab and moves no pitch; undoing it all gives back the very song');

  /* ---- a phone */
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload({ waitUntil: 'load' }); await boot();
  await E(async () => { const o = window.overdub; await o.engine.start(); await o.tabs.suggest({ agent: false }); }); await until(() => window.overdub.tabs.state.takes?.items.length); await wait(200);
  const lay = await E(() => ({ wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.tb button, .tb select')].filter((e) => !e.closest('[hidden]') && e.getClientRects().length).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.className) }));
  await E(() => { const o = window.overdub; o.tabs.keep(0); o.tabs.loopRiff(); o.transport.playStop(); }); await until(() => window.overdub.engine.beat > 1);
  const left = []; for (let i = 0; i < 3; i++) { left.push(await E(() => Math.round(document.querySelector('.tb-scroll').scrollLeft))); await wait(1200); }
  T.ok(lay.wide <= 0 && !lay.small.length && left[2] > left[1] && left[1] >= left[0], `on a phone the lane fits, its controls are 44 px and it scrolls with the song (${left.join(', ')} px)${lay.small.length ? ' small: ' + lay.small.slice(0, 4) : ''}`);
} catch (e) { T.ok(false, 'ran to the end: ' + (e?.stack || e)); }
const errs = s.errors.filter((e) => !/favicon|Failed to load resource|net::ERR|fonts\.g/.test(e));
T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
await s.close();
T.done();
