// The Band room in the page [liveband]: ui/liveband/ and core/liveband/host.js on the real audio clock.
//   1. #band opens it; Start starts it; four strips and a master carry sound; the pads (1-7), the lead strip and musical
//      typing play your sound, reach the brain and light; nothing is dispatched, no track made, nothing saved
//   2. directions by tap, by word and on a player, each with the bar it lands on; a player sat out goes quiet
//   3. time: the lead, the lateness and the page's own time, measured; a page that stalls comes back on the grid; what
//      one 16th would cost as previewed clips instead
//   4. stop keeps the session; play it back; the raw jam opens as a new song with the last one kept; a song when
//      core/liveband/song.js is there
//   5. counting it in by playing; the stand-in, which steps out when you play; the killswitch; leaving the room
//   6. a guitar (a fake input): the ears' Worker hears it, it's recorded on the grid, the take is the player's part
//      no take is lost: Space twice, the input closed or gone mid-jam, a Worker that never answers, a reload mid-jam,
//      a full disk, three tabs coming back at once
//   7. a phone: one column, no sideways pan, 44 px targets, the pads in view; 8. no page errors
// usage: node tools/liveband-test.js [room|guitar|phone]     (one part of it; screenshots: tools/.out/liveband-*.png)
import { open, tally, OUTDIR } from './pw.js';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const T = tally('liveband'), only = process.argv[2];
const ignorable = (e) => /Failed to load resource|favicon|net::ERR|the server responded with a status of 404/.test(e);
const step = async (name, fn) => { try { await fn(); } catch (e) { T.ok(false, `${name}: ${String((e && e.message) || e).split('\n')[0].slice(0, 200)}`); } };
const boot = async (opts = {}) => {
  const s = await open('/app/', { query: 'demo', width: 1280, height: 800, ...opts });
  await s.page.waitForSelector('html[data-ready="1"]', { timeout: 60000 });
  await s.page.evaluate(() => { location.hash = '#band'; });
  await s.page.waitForSelector('.lb-start', { timeout: 10000 });
  return { ...s, E: (fn, a) => s.page.evaluate(fn, a), sleep: (ms) => s.page.waitForTimeout(ms), shot: (n) => s.page.screenshot({ path: path.join(OUTDIR, `liveband-${n}.png`) }),
    until: (fn, a, ms = 20000) => s.page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false) };
};
const modeIs = (m) => window.overdub.liveBand.state().mode === m;
// strummed E minors on every beat at 100, a plucked string each (seeded), looped by the browser
function fakeGuitar(file) {
  const sr = 48000, n = Math.round(sr * 4.8), x = new Float32Array(n); let seed = 5;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  for (let k = 0; k < 8; k++) for (const [i, p] of [40, 47, 52, 55, 59, 64].entries()) {
    const t0 = Math.round(k * 0.6 * sr + i * 0.008 * sr), N = Math.round(sr / (440 * 2 ** ((p - 69) / 12))), line = Float32Array.from({ length: N }, () => rnd() * 0.12);
    for (let q = t0, j = 0; q < Math.min(n, t0 + 0.58 * sr); q++) { const y = line[j]; line[j] = 0.5 * (y + line[(j + 1) % N]) * 0.997; j = (j + 1) % N; x[q] += y; }
  }
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, b);
  return file;
}

if (!only || only === 'room') {
  const { page, E, sleep, until, shot, errors, close } = await boot();
  await step('starting', async () => {
    T.ok(await E(() => window.overdub.ui.visible('band') && !document.querySelector('.lb-hello').hidden), '#band opens the room on its one button');
    await shot('idle');
    await E(() => { window.__song = JSON.stringify(window.overdub.store.get()); window.__ops = 0; window.overdub.store.on('change', () => window.__ops++); });
    await page.click('.lb-start');
    T.ok(await until(modeIs, 'playing', 40000), 'Start the band counts in and plays');
    await page.keyboard.press('1'); await sleep(900); await page.keyboard.press('4');
    T.ok(await E(() => /^Am/.test(window.overdub.liveBand.state().band.chord)), 'pad 4 is the chord the brain has at once');
    T.ok(await until(() => [...document.querySelectorAll('.lb-pad.on')].some((e) => /^Am/.test(e.dataset.chord)), null, 1500), 'the pad lights while it sounds');
    await sleep(500);
    // (a player may lay out for a bar: up to ten seconds to hear all of them)
    const m = await E(() => { const e = window.overdub.liveBand._.E, pk = Object.fromEntries(['drums', 'bass', 'keys', 'you', 'master'].map((k) => [k, -120])); return new Promise((r) => { let n = 0; const iv = setInterval(() => { for (const k in pk) pk[k] = Math.max(pk[k], e.meter(k).peak); if ((++n > 40 && Object.values(pk).every((x) => x > -60)) || n > 250) { clearInterval(iv); r(pk); } }, 40); }); });
    T.ok(Object.values(m).every((x) => x > -60 && x < 6), `every strip is sounding: ${JSON.stringify(m)}`);
    await shot('playing');
    const box = await page.locator('.lb-lead').boundingBox(), before = await E(() => window.overdub.liveBand._.host.session().player.notes.length);
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.5, box.y + 20, { steps: 12 });
    T.ok(await until(() => document.querySelectorAll('.lb-note.on').length === 1, null, 1500), 'a slide along the lead strip lights the one note under it');
    await page.mouse.up();
    T.ok(await E((n) => window.overdub.liveBand._.host.session().player.notes.length - n, before) >= 5, 'and plays each note on the way');
    await E(() => window.overdub.input.qwerty.toggle(true));
    await page.keyboard.down('KeyG'); await sleep(150); await page.keyboard.up('KeyG');
    T.ok(await E((n) => window.overdub.liveBand._.host.session().player.notes.length > n + 5, before), 'musical typing feeds the band');
    await E(() => window.overdub.input.qwerty.toggle(false));
  });
  await step('directing', async () => {
    const off = await E(() => { const b = window.overdub.liveBand, f = b._.host.frontier; document.querySelector('[data-part=bass] .lb-p-hit').click(); const a = b.state().asked.at(-1); return { ...a, f }; });
    T.ok(off.label === 'Bass out' && off.bar === Math.ceil(off.f / 4 - 1e-6) + 1, `a tap on the bass says when they stop: bar ${off.bar}`);
    await page.keyboard.press('Slash');
    T.ok(await E(() => document.activeElement?.classList.contains('lb-say')), '/ goes to the line you talk to them on');
    await page.keyboard.type('half time'); await page.keyboard.press('Enter');
    T.ok(await E(() => window.overdub.liveBand.state().asked.some((a) => a.label === 'Half-time')), 'words become a direction');
    await until(() => /at bar \d+, in \d/.test(document.querySelector('.lb-asked').textContent), null, 1500);
    T.ok(await E(() => /Half-time at bar \d+/.test(document.querySelector('.lb-asked').textContent)), 'and the screen says the bar');
    await shot('told');
    await E(() => document.activeElement.blur());
    await until((bar) => window.overdub.liveBand.state().beat > bar * 4 - 1, off.bar, 8000);
    const quiet = await E((lands) => window.overdub.liveBand._.host.session().band.bass.filter((n) => n.t >= lands).length, (off.bar - 1) * 4);
    T.ok(quiet === 0, 'the bass is silent from that bar');
    for (const b of ['Chorus', 'Build', 'Break', 'Just drums and bass', 'Trade fours', 'You solo', 'Full band']) await page.locator('.lb-dir', { hasText: b }).first().click();
    T.ok(await E(() => window.overdub.liveBand._.host.stats.errors === 0), 'every one-tap direction is taken without a fault');
  });
  await step('time', async () => {
    await sleep(3000);
    const s = await E(() => window.overdub.liveBand.stats()), f = (x) => x.toFixed(1);
    T.note(`lead (16th's start heard, less when it was planned): median ${f(s.leadMs.median)} ms, p95 ${f(s.leadMs.p95)}; of it output ${f(s.latencyMs.out)}, devices ${f(s.latencyMs.devices)}, master ${f(s.latencyMs.master)}`);
    T.note(`spare time before a 16th is due: median ${f(s.marginMs.median)} ms, worst ${f(s.marginMs.worst)}; late ${s.host.late} of ${s.host.notes}, left out ${s.host.dropped}`);
    T.note(`page: a tick ${s.tickMs.work.toFixed(2)} ms (p95 ${s.tickMs.workP95.toFixed(2)}, worst ${f(s.tickMs.workWorst)}), ${s.mainPercent.toFixed(2)}% of the thread; the brain's worst plan ${s.host.planWorst.toFixed(2)} ms; longest gap between ticks ${f(s.tickMs.gapWorst)} ms`);
    T.ok(s.leadMs.median < 250, 'the band is planned less than a quarter second before it is heard');
    T.ok(s.host.late <= s.host.notes * 0.03, `late notes: ${s.host.late} of ${s.host.notes}`);
    T.ok(s.mainPercent < 6, 'the loop costs the page under 6% of its time');
    const d = await E(() => { const v = window.overdub.ui.panels.get('band').view, a = performance.now(); for (let i = 0; i < 60; i++) v.frame(performance.now() + i * 16); return (performance.now() - a) / 60; });
    T.note(`drawing a frame: ${d.toFixed(2)} ms`);
    // the same page stalls three times, 180 ms each
    const st = await E(async () => { const h = window.overdub.liveBand._.host, a = { ...h.stats }; for (let i = 0; i < 3; i++) { const t = performance.now(); while (performance.now() - t < 180); await new Promise((r) => setTimeout(r, 700)); } const b = { ...h.stats }; return { late: b.late - a.late, dropped: b.dropped - a.dropped, notes: b.notes - a.notes, ahead: window.overdub.liveBand.stats().aheadMs, on: window.overdub.liveBand.state().mode, gap: h.grid.secAt(h.frontier) - window.overdub.liveBand._.E.ctx.currentTime }; });
    T.note(`three 180 ms stalls: ${st.late} of ${st.notes} notes late, ${st.dropped} left out; the lead opened to ${f(st.ahead)} ms`);
    T.ok(st.on === 'playing' && st.gap > 0, 'after stalls the band is still on its grid, ahead of the sound');
    T.ok(st.dropped <= st.notes * 0.25, 'and most of it was heard');
    const pv = await E(async () => { const { store } = window.overdub, ts = store.get().tracks.filter((t) => t.kind === 'instrument').slice(0, 4).map((t) => t.id), c = []; for (let i = 0; i < 24; i++) { const a = performance.now(), r = store.preview(ts.map((track) => ({ type: 'clip.add', track, clip: { kind: 'notes', start: 200 + i / 4, length: 0.25, by: 'overdub', name: 'Jam', notes: [{ p: 60, t: 0, d: 0.2, v: 0.5 }, { p: 64, t: 0, d: 0.2, v: 0.5 }] } })), { by: 'overdub' }); r.release?.(); c.push(performance.now() - a); await new Promise((q) => setTimeout(q, 20)); } c.sort((a, b) => a - b); return { ok: true, med: c[12], worst: c[23] }; });
    T.note(`one 16th as a previewed clip on four tracks, put in and taken out: ${pv.med.toFixed(1)} ms median, ${pv.worst.toFixed(1)} worst, and it needs the engine's 145 ms on top`);
  });
  await step('stopping', async () => {
    const r = await E(() => { const { store } = window.overdub; return { same: JSON.stringify(store.get().tracks) === JSON.stringify(JSON.parse(window.__song).tracks) }; });
    T.ok(r.same, 'the song on screen is as it was: no track, no note, nothing to undo');
    await E(() => document.activeElement?.blur());
    await page.keyboard.press('Space');
    T.ok(await until(modeIs, 'done', 3000), 'Space stops it');
    const s = await E(() => { const x = window.overdub.liveBand.session(); return { keys: Object.keys(x), n: Object.values(x.band).map((v) => v.length), you: x.player.notes.length, len: x.length, bars: x.log.bars.length, sorted: Object.values(x.band).every((v) => v.every((n, i) => !i || n.t >= v[i - 1].t)) }; });
    T.ok(['style', 'seed', 'meter', 'key', 'tempo', 'length', 'rig', 'player', 'band', 'log'].every((k) => s.keys.includes(k)) && s.sorted && s.len % 4 === 0 && s.n[0] > 40 && s.you > 10, `the session is kept: ${JSON.stringify(s.n)} notes, you ${s.you}, ${s.len / 4} bars`);
    await sleep(300);
    // (the loudest over a while, never one look: between two hits a drum strip reads as low as silence does)
    const loudest = (id, ms) => E(async ([d, n]) => { let m = -120; const t = performance.now(); while (performance.now() - t < n) { m = Math.max(m, window.overdub.liveBand._.E.meter(d).peak); await new Promise((r) => setTimeout(r, 30)); } return m; }, [id, ms]);
    await sleep(700);
    const left = await loudest('master', 700);
    T.ok(left < -40, `and the room goes quiet: ${left.toFixed(0)} dB at most`);
    await shot('done');
    await page.locator('.lb-after .btn', { hasText: 'Play it back' }).click(); await sleep(300);
    const back = await loudest('drums', 1500);
    T.ok(back > -20 && await E(() => window.overdub.liveBand.state().mode) === 'replay', `Play it back plays it: drums to ${back.toFixed(0)} dB`);
    await page.keyboard.press('Space'); await until(modeIs, 'done', 2000);
    const title = await E(() => window.overdub.store.get().title);
    const has = await E(() => window.overdub.liveBand._.song());
    if (has) {
      await page.locator('.lb-after .btn-go').click(); await until((t) => window.overdub.store.get().title !== t || document.querySelector('.lb-bad')?.textContent, title, 15000);
      const g = await E(() => ({ title: window.overdub.store.get().title, tracks: window.overdub.store.get().tracks.length, err: window.overdub.liveBand.state().error, recent: window.overdub.exporter.recent().map((x) => x.title) }));
      T.ok(await until(() => window.overdub.engine.playing, null, 5000), 'and it plays'); await E(() => window.overdub.engine.stop());
      T.ok(!g.err && g.title !== title && g.tracks >= 3 && g.recent.includes(title), `Make it a song: “${g.title}”, ${g.tracks} tracks; “${title}” is in Recent songs ${g.err}`);
      await E(() => window.overdub.ui.show('band'));
    } else T.note('core/liveband/song.js isn’t here yet: Make it a song says so');
    const was = await E(() => window.overdub.store.get().title);
    await page.locator('.lb-after .btn', { hasText: 'Keep the raw jam' }).click(); await until((t) => window.overdub.store.get().title !== t, was, 8000);
    const raw = await E(() => { const { store, exporter, ui } = window.overdub, p = store.get(); return { title: p.title, tracks: p.tracks.map((t) => t.name), recent: exporter.recent().map((x) => x.title), at: ui.active('center') }; });
    T.ok(raw.tracks.includes('Drums') && raw.tracks.includes('You') && raw.recent.includes(was) && raw.at === 'arranger', `the raw jam opens as tracks: ${raw.title}, ${raw.tracks.join(', ')}; “${was}” is in Recent songs`);
  });
  await step('a chord is the way in, a new style, and the top bar', async () => {
    await E(() => { const { ui, engine } = window.overdub; engine.stop(); ui.show('band'); const b = window.overdub.liveBand; b._.B.session = null; b._.B.mode = 'idle'; b.set({ style: 'funk' }); });
    await page.locator('.lb-pad').nth(3).click();
    T.ok(await until(modeIs, 'playing', 20000) && await E(() => /^Am/.test(window.overdub.liveBand.state().band.chord)), 'a tapped chord brings the band in on it');
T.ok(await until(() => /^(Heard you|Last heard): Am/.test(document.querySelector('.lb-heard').textContent), null, 1500), 'and the screen says what it heard');
    await sleep(3000);
    const sw = await E(async () => { const b = window.overdub.liveBand, e = b._.E, old = e.strip('drums'); b.tell({ do: 'style', style: 'rock' }, { by: 'claude' }); const a = b.state().asked.at(-1), t0 = performance.now(); await new Promise((r) => setTimeout(r, 200)); const signed = document.querySelector('.lb-asked .by-agent')?.textContent; let last = t0, gap = 0; while (performance.now() - t0 < 7000) { await new Promise((r) => setTimeout(r, 25)); const t = performance.now(); if (Math.max(e.meter('drums').peak, e.meter('bass').peak) > -45) last = t; gap = Math.max(gap, t - last); } return { a, moved: e.strip('drums') !== old, beat: b._.B.onto?.beat, gap, late: b.stats().host.late, signed }; });
    T.ok(sw.moved && sw.beat % 4 === 0 && sw.gap < 600, `a new style is new instruments from bar ${sw.beat / 4 + 1} (asked for bar ${sw.a.bar}); the longest quiet ${Math.round(sw.gap)} ms, ${sw.late} late`);
    T.ok(sw.a.by === 'claude' && sw.signed === 'Claude', `what Claude asked for is signed ${sw.signed}`);
    T.ok(await E(() => /Stop the band/.test(document.querySelector('.tp-play').title)), 'the top bar’s square says it stops the band');
    await page.click('.tp-play');
    T.ok(await until(modeIs, 'done', 2000) && await E(() => !window.overdub.engine.playing), 'and does, without starting the song');
    T.ok(await until(() => document.querySelectorAll('.lb-sec').length > 1, null, 4000), 'the end shows the song it would make');
    await shot('plan');
    await E(() => window.overdub.liveBand.start()); await until(modeIs, 'playing', 20000); await E(() => window.overdub.engine.play(0));
    T.ok(await until(modeIs, 'idle', 2000) || await E(() => window.overdub.liveBand.state().mode === 'done'), 'starting the song stops the band');
    await E(() => window.overdub.engine.stop());
  });
  await step('counting in and the stand-in', async () => {
    await E(() => window.overdub.ui.show('band'));
    await E(() => window.overdub.liveBand.listen()); await until(modeIs, 'listen', 20000);
    await E(async () => { const b = window.overdub.liveBand, t0 = performance.now() + 100; for (let i = 0; i < 4; i++) { while (performance.now() < t0 + i * 500) await new Promise((r) => setTimeout(r, 4)); b.press(52, 0.8, t0 + i * 500); setTimeout(() => b.release(52), 200); } });
    const c = await E(() => window.overdub.liveBand.state());
    T.ok(c.mode === 'playing' && Math.abs(c.tempo - 120) < 2, `four notes at 120 start them at ${c.tempo}`);
    await E(() => window.overdub.liveBand.stop());
    await E(() => window.overdub.liveBand.start({ standIn: true, seed: 7 })); await until(modeIs, 'playing', 20000); await sleep(2600); await shot('standin');
    T.ok(await E(() => window.overdub.liveBand.state().standIn && /stand-in/.test(document.querySelector('.lb-now').textContent) && window.overdub.liveBand._.host.session().player.notes.length > 8), 'the stand-in plays, the band hears it, and the screen says who it is');
    await page.keyboard.press('2');
    T.ok(await E(() => !window.overdub.liveBand.state().standIn), 'you play, and it steps out');
    await page.keyboard.press('Shift+Escape'); await sleep(300);
    T.ok(await E(() => window.overdub.liveBand.state().mode === 'done'), 'All off stops the band');
    await sleep(500);
    await E(() => window.overdub.liveBand.start()); await until(modeIs, 'playing', 20000); await sleep(1500);
    await E(() => window.overdub.liveBand.tell({ do: 'ending', bars: 1 }));
    T.ok(await until(modeIs, 'done', 20000), 'End it ends, by itself');
    await E(() => window.overdub.liveBand.start()); await until(modeIs, 'playing', 20000); await sleep(1500); await E(() => window.overdub.ui.show('arranger')); await sleep(200);
    T.ok(await E(() => window.overdub.liveBand.state().mode === 'done' && !window.overdub.liveBand._.E.running), 'leaving the room stops it and keeps the jam');
  });
  const bad = errors.filter((e) => !ignorable(e));
  T.ok(!bad.length, `no page errors ${bad.slice(0, 3).join(' | ')}`);
  await close();
}
if (!only || only === 'guitar') {
  const { page, E, sleep, until, shot, errors, close } = await boot({ fakeAudio: fakeGuitar(path.join(os.tmpdir(), `lb-guitar-${process.pid}.wav`)) });
  await step('a guitar', async () => {
    await E(() => window.overdub.liveBand.guitar.open());
    const g = await E(() => window.overdub.liveBand.state().guitar);
    T.ok(g.open && !g.error, `the input opens: ${g.label || g.error}`);
    const tracks = await E(() => window.overdub.store.get().tracks.length);
    await E(() => window.overdub.liveBand.start({ style: 'funk', key: { root: 'E', scale: 'minor' }, tempo: 100 })); await until(modeIs, 'playing', 40000);
    await sleep(6000); await shot('guitar');
    const s = await E(() => { const b = window.overdub.liveBand, st = b.state(); return { ears: st.guitar.ears, ms: st.guitar.earMs, level: st.guitar.level, chord: st.band.chord, heard: b._.B.hits.you.length, tracks: window.overdub.store.get().tracks.length }; });
    if (s.ears) { T.ok(s.heard > 4, `the ears hear ${s.heard} attacks (${s.ms.toFixed(2)} ms a 10.7 ms block, off the page); the band has ${s.chord}`); } else T.note('core/liveband/ears.js isn’t here: the level only');
    T.ok(s.level > 0.01, 'its level moves'); T.ok(s.tracks === tracks, 'and no track was made for it');
    await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    const a = await E(async () => { const p = window.overdub.liveBand.session().player, b = p.asset && await window.overdub.engine.assets.get(p.asset); if (!b) return p; const x = b.getChannelData(0); let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); return { kind: p.kind, length: p.length, sec: b.duration, pk }; });
    T.ok(a.kind === 'audio' && a.pk > 0.05 && Math.abs(a.sec - a.length * 0.6) < 0.4, `the take is kept, cut to the grid: ${JSON.stringify(a)}`);
    await E(() => window.overdub.liveBand.keepRaw()); await sleep(300);
    T.ok(await E(() => { const t = window.overdub.store.get().tracks[0]; return t.kind === 'audio' && t.clips[0].by === 'you'; }), 'and it is your audio track in the raw jam');
    T.ok(await until(() => !window.overdub.input.audio.state.open, null, 5000), 'leaving the room lets the input go');
  });
  await step('no take is lost', async () => {
    const jams = () => E(() => window.overdub.liveBand.jams().map((j) => ({ id: j.id, audio: j.audio, cut: !!j.cut, bars: j.bars })));
    // the player's recording: how loud each beat of it is
    const beats = () => E(async () => { const b = window.overdub.liveBand, s = b.session(), p = s.player, a = p.asset && await window.overdub.engine.assets.get(p.asset); if (!a) return []; const x = a.getChannelData(0), n = (x.length / s.length) | 0; return Array.from({ length: s.length }, (_, k) => { let e = 0; for (let i = k * n; i < (k + 1) * n; i++) e += x[i] * x[i]; return Math.sqrt(e / n); }); });
    const go = async (ms) => { await E(() => window.overdub.liveBand.start({ style: 'funk', key: { root: 'E', scale: 'minor' }, tempo: 120, count: 1 })); await until(modeIs, 'playing', 40000); await sleep(ms); };
    await E(async () => { window.overdub.ui.show('band'); await window.overdub.liveBand.guitar.open(); });
    await go(3200); await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    const one = await E(() => window.overdub.liveBand._.B.jam.id), a1 = await E(() => window.overdub.liveBand.session().player.asset);
    await E(() => { document.activeElement?.blur(); });
    await page.keyboard.press('Space'); await sleep(250); await page.keyboard.press('Space');
    T.ok(await until((id) => window.overdub.liveBand._.B.jam?.id === id && window.overdub.liveBand.state().mode === 'done', one, 4000), 'Space twice by mistake: the last jam is still there');
    await go(2200); await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    T.ok(await until((id) => [...document.querySelectorAll('.lb-jam')].some((e) => e.dataset.jam === id && /with your guitar/.test(e.textContent)), one, 4000), 'a new jam leaves the last one on the shelf, guitar and all');
    await shot('shelf');
    await page.locator(`.lb-jam[data-jam="${one}"]`).click();
    T.ok(await until((id) => window.overdub.liveBand._.B.jam?.id === id, one, 4000) && await E(async (a) => window.overdub.liveBand.session().player.asset === a && !!(await window.overdub.engine.assets.get(a)), a1), 'and a press brings it back');
    // Unplug in the middle, plug in again, stop: both pieces, on the grid, the gap between them silent
    await go(2500); await E(() => window.overdub.liveBand.guitar.close()); await sleep(2000);
    T.ok(await E(() => window.overdub.liveBand.state().mode === 'playing' && /kept with the jam/.test(document.querySelector('.lb-plug').textContent)), 'Unplug mid-jam: the band plays on, and the screen says the take is kept');
    await E(() => window.overdub.liveBand.guitar.open()); await sleep(2500); await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    const b = await beats(), loud = b.map((v) => v > 0.01), gap = loud.indexOf(false);
    T.ok(loud[1] && gap > 2 && loud.indexOf(true, gap) > gap + 1, `both pieces are in the one take, with the gap: ${b.map((v) => v.toFixed(2)).join(' ')}`);
    // the cable
    await go(2500); await E(() => { const i = window.overdub.input; i.audio.close(); i.emit('audio'); });
    T.ok(await until(() => /What you played is kept/.test(window.overdub.liveBand.state().guitar.error), null, 3000), 'the input goes away mid-jam: it says so, and that what you played is kept');
    await sleep(600); await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    const c = await beats(); T.ok(c[1] > 0.01 && c[2] > 0.01, `and it is: ${c.map((v) => v.toFixed(2)).join(' ')}`);
    // a Worker that dies with the take in its hands: what it wrote down as it went
    await E(() => window.overdub.liveBand.guitar.open()); await go(4500);
    await E(() => { const w = window.overdub.liveBand._.ear.worker, st = window.setTimeout; w.terminate(); window.setTimeout = (f, ms, ...a) => st(f, ms === 15000 ? 200 : ms, ...a); window.overdub.liveBand.stop(); window.setTimeout = st; });
    await E(() => window.overdub.liveBand.taking); const d = await beats();
    T.ok(d[1] > 0.01 && d[3] > 0.01, `the ears die mid-jam: the take comes off the shelf: ${d.map((v) => v.toFixed(2)).join(' ')}`);
    await E(() => window.overdub.liveBand.guitar.close());
    // a reload in the middle
    await E(() => window.overdub.liveBand.guitar.open()); await go(7000);
    const id = await E(() => { window.__cost = 0; return window.overdub.liveBand._.B.jams.length; });
    await page.reload(); await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 }); await E(() => { location.hash = '#band'; window.overdub.ui.show('band'); });
    T.ok(await until(() => window.overdub.liveBand.jams().some((j) => j.cut && j.audio), null, 8000), `a reload mid-jam: it is on the shelf, cut off, with the guitar (${id} before)`);
    await shot('recovered');
    await page.locator('.lb-jam', { hasText: 'cut off' }).click(); await until(modeIs, 'done', 4000);
    const e = await beats(); T.ok(e.length >= 8 && e[1] > 0.01 && e[4] > 0.01, `and plays from where it was last written down: ${e.map((v) => v.toFixed(2)).join(' ')}`);
    T.ok(await until(() => document.querySelectorAll('.lb-sec').length > 0, null, 4000), 'and can still be a song');
    // the disk is full for the recording: the pieces stay, and the next visit makes the take from them under the same id
    await E(() => { const P = IDBObjectStore.prototype, put = P.put; P.put = function (...a) { if (this.name === 'assets') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); }; });
    await E(() => window.overdub.liveBand.guitar.open()); await go(3500); await E(() => window.overdub.liveBand.stop()); await E(() => window.overdub.liveBand.taking);
    const full = await E(() => ({ id: window.overdub.liveBand._.B.jam.id, asset: window.overdub.liveBand.session().player.asset, said: [...document.querySelectorAll('.ew-toast')].some((e) => /no room to store/.test(e.textContent)) })), f0 = await beats();
    T.ok(full.said && full.asset, 'no room for the recording: it says so');
    const back = async (p) => { await p.waitForSelector('html[data-ready="1"]', { timeout: 60000 }); await p.evaluate(() => window.overdub.ui.show('band')); };
    await page.reload(); await back(page);
    T.ok(await until((id) => window.overdub.liveBand.jams().some((j) => j.id === id && j.audio), full.id, 8000), 'after a reload the jam still has its guitar');
    await sleep(500); await E((id) => window.overdub.liveBand.openJam(id), full.id);
    const f1 = await beats(), same = await E(() => window.overdub.liveBand.session().player.asset);
    T.ok(same === full.asset && f1.length === f0.length && f0.every((v, i) => Math.abs(v - f1[i]) < 0.01), `the same take, whole: ${f1.map((v) => v.toFixed(2)).join(' ')}`);
    // a crash with three tabs coming back at once: one of them puts it together
    await E(() => window.overdub.liveBand.guitar.open()); await go(5500);
    const was = await E(() => window.overdub.liveBand.jams().map((j) => j.id)), url = page.url(), ctx = page.context();
    await page.goto('about:blank');
    const tabs = [page, await ctx.newPage(), await ctx.newPage()];
    await Promise.all(tabs.map((p) => p.goto(url))); await Promise.all(tabs.map(back));
    await sleep(2500);
    const seen = await Promise.all(tabs.map((p) => p.evaluate(async (was) => { const b = window.overdub.liveBand, j = b.jams().find((x) => !was.includes(x.id)); if (!j) return 'none'; await b.openJam(j.id); const p = b.session()?.player; return `${j.cut ? 'cut' : ''} ${p?.kind} ${p?.asset}`; }, was)));
    T.ok(/^cut audio a/.test(seen[0]) && new Set(seen).size === 1, `three tabs at once: one take, the same in each (${seen.join('; ')})`);
    for (const p of tabs.slice(1)) await p.close();
    const left = await E(() => new Promise((r) => { const q = indexedDB.open('overdub-band'); q.onsuccess = () => { const n = q.result.transaction('blocks').objectStore('blocks').count(); n.onsuccess = () => { q.result.close(); r(n.result); }; }; }));
    T.ok((await jams()).length <= 5 && left === 0, `five jams at most, and no loose pieces: ${(await jams()).length}, ${left}`);
  });
  // a microphone in the room with the band and nobody playing: the band's own sound, late and quieter, is all it gets
  await step('an open microphone', async () => {
    const hear = async (told) => E(async (told) => {
      const { liveBand: b, input, ui } = window.overdub, tap = input.audio.tap; ui.show('band');
      input.audio.tap = () => () => {};
      try { await b.guitar.open(); } finally { input.audio.tap = tap; }
      const c = b._.E.ctx, m = b._.E.strip('master').out, d = c.createDelay(1), g = c.createGain(), node = b._.ear.node; d.delayTime.value = 0.07; g.gain.value = 0.25;
      if (!told) { try { m.disconnect(node); } catch { /* an interface: never joined */ } }
      m.connect(d); d.connect(g); g.connect(node, 0, 0);
      await b.start({ style: 'funk', tempo: 100, seed: 3 }); while (b.state().mode !== 'playing') await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 5000)); const n0 = b._.B.heard.n; await new Promise((r) => setTimeout(r, 8000));
      const n = b._.B.heard.n - n0, kind = b.state().guitar.kind; b.stop(); m.disconnect(d); g.disconnect(); await b.taking; b.guitar.close(); return { n, kind };
    }, told);
    const w = await hear(true), wo = await hear(false);
    T.note(`a ${w.kind}: in 8 s of band and no player, ${w.n} attacks taken for you when the ears are told what the band played, ${wo.n} when not`);
    T.ok(w.kind !== 'interface' && w.n <= wo.n * 0.25, 'the band in the microphone isn’t taken for you');
  });
  const bad = errors.filter((e) => !ignorable(e));
  T.ok(!bad.length, `no page errors with a guitar in ${bad.slice(0, 3).join(' | ')}`);
  await close();
}
if (!only || only === 'phone') {
  const { E, sleep, until, shot, errors, close } = await boot({ width: 390, height: 844 });
  await step('a phone', async () => {
    await shot('phone-idle');
    await E(() => window.overdub.liveBand.start({ standIn: true, seed: 7 })); await until(modeIs, 'playing', 40000); await sleep(2500); await shot('phone');
    const m = await E(() => { const r = (q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()), lb = document.querySelector('.lb'); return { wide: lb.scrollWidth - lb.clientWidth, small: [...r('.lb-pad'), ...r('.lb-dir'), ...r('.lb-stop')].filter((b) => b.height < 44 || b.width < 40).length, lead: r('.lb-note').filter((b) => b.width < 36 || b.height < 44).length, pads: r('.lb-pad').every((b) => b.top > 0 && b.bottom <= innerHeight), text: [...lb.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim() && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 12).length }; });
    T.ok(m.wide <= 0 && !m.small && !m.lead && m.pads && !m.text, `no sideways pan, 44 px targets, pads in view, 12 px text: ${JSON.stringify(m)}`);
  });
  const bad = errors.filter((e) => !ignorable(e));
  T.ok(!bad.length, `no page errors on a phone ${bad.slice(0, 3).join(' | ')}`);
  await close();
}
T.done();
process.exit(process.exitCode || 0);
