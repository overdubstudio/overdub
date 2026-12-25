// The Jam room in the studio (app/src/ui/jam.js, core/jam.js, core/fretboard.js, the engine's practice speed and Band
// level). The chord timeline, the neck's places, the jam tracks and the tips are pure and in test/unit (jam, fretboard,
// core-take-jam, tuner); this is what a guitarist and an agent do in the room, once each:
//   room     the song plays on into the room and the stage follows it; a tone, the loop and the practice speed; the
//            tools' contracts and what they refuse; R records the keys onto the Guitar, never a hum
//   guitar   a guitar plugged in (a plucked string on the fake mic): placed 3 dB over the band, by Match the band too; R at a
//            practice speed records at full speed; heard through the room's tone, and still there in the next song
//   rig      the pedalboard on both guitars, one undo step an edit; the Band level turns the band down in the room and
//            never the song or a render
//   phone    the neck in view, a thumb's swipe that scrolls and never plays or turns a knob, a tap that plays
//
// All on the fast clock (tools/fast-clock.js), side by side in one browser.
//   node tools/jam-test.js        (ONLY=room,rig picks parts)
import path from 'node:path';
import { BARE, studio } from './fast-page.js';
import { lightBand } from './fast-clock.js';
import { open, OUTDIR, tally } from './pw.js';
import { wav } from './sloppy.js';

const t = tally('jam');
const near = (a, b, tol) => Math.abs(a - b) <= tol;
// a plucked A2 (Karplus-Strong, seeded) every half second for four seconds, looped by the fake mic
function pluck(file) {
  const sr = 48000, x = new Float32Array(sr * 4);
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  for (let t0 = 0; t0 < x.length; t0 += sr / 2) {
    const line = Float32Array.from({ length: Math.round(sr / 110) }, () => rnd() * 0.5);
    for (let i = 0, j = 0; i < sr / 2; i++) { const y = line[j]; line[j] = 0.5 * (y + line[(j + 1) % line.length]) * 0.998; j = (j + 1) % line.length; x[t0 + i] = y; }
  }
  wav(x, sr, file, { lead: 0, tail: 0, gain: 0.3 });
  return file;
}
async function jam(b, opts = {}) {
  const s = await studio(b, { query: 'demo', ...opts });
  await s.holds(() => !!window.overdub.jam?.rigs);
  await s.E(() => { document.querySelector('.ar-welcome-x')?.click(); });
  const last = () => s.E(() => { const h = window.overdub.store.history, l = h.at(-1); return { n: h.length, label: l?.label || '', by: l?.by || '', reason: l?.reason }; });
  const chains = () => s.E(() => { const g = window.overdub.jam.guitars(); return [g.keys, g.audio].map((x) => (x ? x.inserts.map((i) => i.device).join('>') : null)); });
  const run = (name, input) => s.E(([n, i]) => window.overdub.tools.run(n, i, { by: 'mcp:test' }), [name, input]);
  const enter = async () => { await s.page.click('#ew-tab-jam'); await s.holds(() => !document.querySelector('[data-panel="jam"]').hidden); await s.frames(); };
  const leave = async () => { await s.page.click('#ew-tab-arranger'); await s.holds(() => !document.querySelector('[data-panel="arranger"]').hidden); await s.wait(100); };
  return { ...s, last, chains, run, enter, leave };
}
// the band is rendered to be measured against, over and over: on instruments that cost little, and 6 dB down, as it has no
// master chain left to keep it off the clip
async function light(s) {
  await lightBand(s.page);
  await s.E(() => { const o = window.overdub; o.store.dispatch(o.store.get().tracks.filter((t) => t.clips.length).map((t) => ({ type: 'track.set', track: t.id, patch: { gain: (t.gain || 0) - 6 } })), { by: 'overdub', label: 'light' }); });
}
const noErrors = async (name, s) => { if (process.env.STATS) console.log(name, JSON.stringify(await s.stats())); t.ok(!s.errs().length, `${name}: no page errors${s.errs().length ? ': ' + s.errs().slice(0, 3).join(' | ') : ''}`); };

/* ================================================================ the room */
async function room(b) {
  const s = await jam(b, { fakeAudio: pluck(path.join(OUTDIR, 'jam-room-mic.wav')) });   // (a mic, so a hum could start)
  const { page, E, wait, frames, until, recorder, last, run } = s;
  // the song plays across, and the stage has the playhead's chord
  await E(() => window.overdub.transport.playStop());
  await until(0.3);
  await s.enter();
  await until(4.3);
  const st = await E(() => ({ playing: window.overdub.engine.playing, now: document.querySelector('.jm-now-name').textContent, next: document.querySelector('.jm-next-name').textContent }));
  t.ok(st.playing && st.now === 'Fmaj7' && st.next === 'C', `the Jam tab opens the room with the song playing on, and the stage follows it (bar 2: ${st.now}, then ${st.next})`);
  // the practice speed: the transport's, never the song's; gone on leaving
  await page.$eval('.jm-speed', (el) => { el.value = '70'; for (const k of ['input', 'change']) el.dispatchEvent(new Event(k, { bubbles: true })); });
  await wait(400);   // (what was handed over at full speed plays out first)
  const speed = await E(async () => { const o = window.overdub, b0 = o.engine.beat, t0 = performance.now(); await new Promise((r) => setTimeout(r, 1000)); return { bps: (o.engine.beat - b0) / ((performance.now() - t0) / 1000), tempo: o.store.get().tempo, hist: o.store.history.length, sec: o.engine.beatToSec(4) }; });
  await s.leave();
  const out = await E(() => ({ rate: window.overdub.engine.rate, playing: window.overdub.engine.playing }));
  await E(() => window.overdub.transport.playStop());
  t.ok(near(speed.bps / (92 * 0.7 / 60), 1, 0.03) && speed.tempo === 92 && !speed.hist && near(speed.sec, 240 / 92, 1e-9) && out.rate === 1 && out.playing, `70% practice speed plays at ${speed.bps.toFixed(3)} beats a second with the song still 92 BPM and nothing in History; leaving the room it is full speed again, playing on`);
  await s.enter();

  // a tone and the loop: ops by you, flips you pass through are one step, undo puts the song's own chain back
  const gtr = () => E(() => window.overdub.jam.guitar().inserts.map((x) => x.device).join('>'));
  const own = await gtr();
  await page.click('#jm-view-rig');
  await frames();
  await E(() => document.querySelector('.jm-tone-row').focus());
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await wait(700);
  const tone = await E(() => { const r = window.overdub.jam.tone(); return { name: r.name, chain: r.chain.map((x) => x.device).join('>'), says: document.querySelector('.jm-tone-name').textContent }; });
  const h1 = await last(), on = await gtr();
  await page.click('#jm-view-neck');
  await page.click('.jm-loop');
  const l = await E(() => window.overdub.store.get().loop), h2 = await last();
  await E(() => { window.overdub.store.undo(); window.overdub.store.undo(); });
  t.ok(on === tone.chain && on !== own && tone.says === tone.name && h1.n === 1 && h1.by === 'you' && l.on && l.start === 0 && l.end === 16 && h2.label === 'loop Verse' && (await gtr()) === own, `three quick flips load the tone you rest on (${tone.name}) in one step, the loop takes the section you're in, and undo puts the song's own chain back`);

  // the neck draws the tuning you are in: Am7 on the low string is at the 3rd and 5th frets (G, A), in drop D the 5th and 7th
  const lit = (f) => E((f) => { const n = window.overdub.jam.neck, cv = document.querySelector('.jm-neck-cv'), k = cv.width / n.geometry.W, { x, y } = n.at(0, f), d = cv.getContext('2d').getImageData(Math.round(x * k), Math.round((y - 6) * k), 1, 1).data; return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2] > 200; }, f);
  await E(() => window.overdub.transport.marker.set(0));
  await frames();
  const roots = [await lit(3), await lit(5), await lit(7)];
  await page.selectOption('.jm-tuning', 'drop-d');
  await frames();
  roots.push(await lit(3), await lit(5), await lit(7));
  await page.selectOption('.jm-tuning', 'standard');
  t.ok(roots.join() === 'true,true,false,false,true,true', `the neck marks the chord where the tuning puts it (Am7 on the low string: the 3rd and 5th frets, in drop D the 5th and 7th; ${roots.join()})`);

  // the tools
  const g = await run('get_jam', {}), h0 = await last();
  const found = await run('set_tone', { search: 'funk envelope' }), h3 = await last();
  const set = await run('set_tone', { rig: 'gr-clucky', track: 'guitar', reason: 'cluckier' }), h4 = await last();
  const same = await run('set_tone', { rig: 'gr-clucky', track: 'guitar' }), h5 = await last();
  t.ok(g.song.key === 'A minor' && g.chords.slice(0, 2).map((c) => c.chord).join() === 'Am7,Fmaj7' && g.now.bar === 1 && g.scale.box === '5th fret' && g.tips.length >= 3 && found.matches.some((m) => m.id === 'gr-shakedown') && h3.n === h0.n
    && set.ok && set.tone.name === 'Get Clucky' && h4.n === h0.n + 1 && h4.by === 'mcp:test' && h4.reason === 'cluckier' && same.unchanged && h5.n === h4.n, 'get_jam reads the song, the bar and the box; set_tone searches without a change, loads a rig signed by the agent with its reason, and asked again changes nothing');
  const show = await run('show_on_fretboard', { label: 'the lick', notes: '6:5 6:8 5:5 5:7', play: true });
  await frames();
  const drawn = await E(() => ({ marks: window.overdub.jam.neck.marks().map((m) => m.text).join(' '), label: document.querySelector('.jm-neck-label').textContent, agent: !!document.querySelector('.jm-neck-label .by.by-agent') })), h6 = await last();
  t.ok(show.ok && show.played && show.shown.places.map((x) => x.note).join(' ') === 'A2 C3 D3 E3' && drawn.marks === '1 2 3 4' && /the lick/.test(drawn.label) && drawn.agent && h6.n === h5.n, `show_on_fretboard puts a line on the neck in order, signed by the agent, and plays it without touching the song (${show.shown?.places.map((x) => x.note).join(' ')})`);
  const refused = [];
  for (const [tool, input] of [['set_tone', { rig: 'no such rig' }], ['set_tone', { rig: 'blues', track: 'Nope' }], ['show_on_fretboard', { label: 'x', chord: 'H#9' }], ['show_on_fretboard', { label: 'x', notes: '7:3 C9' }], ['make_jam_track', { style: 'polka' }], ['make_jam_track', { style: 'funk', progression: 'Em7 Xq' }]]) refused.push(await run(tool, input));
  const linked = await E(async () => { const o = window.overdub; o.share.listening = true; try { return await o.tools.run('make_jam_track', { style: 'funk' }, { by: 'mcp:test' }); } finally { o.share.listening = false; } });
  t.ok(refused.every((r) => r.error && r.hint) && /came from a link/.test(linked.error) && (await E(() => window.overdub.store.get().title)) === 'Night Shift' && (await last()).n === h6.n, `what they can't do they refuse with a hint, the song as it was: ${refused.map((r) => r.error).join('; ')}; ${linked.error}`);
  const mk = await run('make_jam_track', { style: 'blues', key: 'E', tempo: 70 });
  await run('undo', {});
  await frames();
  const made = await E(() => { const o = window.overdub, p = o.store.get(); return { title: p.title, tempo: p.tempo, by: p.tracks[0].clips[0].by, recent: o.exporter.recent()[0].title, keys: o.ui.state.selection.track === o.jam.guitar().id, stage: document.querySelector('.jm-now-name').textContent }; });
  t.ok(mk.ok && /^E7 A7 E7 B7 A7 E7 B7$/.test(mk.sections[0].chords) && made.title === 'Blues shuffle in E' && made.tempo === 70 && made.by === 'mcp:test' && made.recent === 'Night Shift' && made.keys && made.stage === 'E7', `make_jam_track opens "${made.title}" signed by the agent, its Guitar under the keys; the old song is in Recent songs and an agent's undo doesn't bring it back`);

  // R in the room records the guitar, never a hum, whatever Sketch is on
  await E(() => { const o = window.overdub; o.ui.setOpen('bottom', true); o.ui.show('sketch'); o.input.sketchMode = 'hum'; o.transport.click.set({ on: false }); o.input.recorder.setCountIn(0); o.transport.marker.set(0); document.activeElement?.blur?.(); });
  await page.keyboard.press('r');
  await recorder('rec');
  await wait(300);
  const hum = await E(() => !!window.overdub.input.hum?.active);
  for (const p of [64, 67, 69]) { await E((p) => window.overdub.input.noteOn('test', p, 0.8, 'midi'), p); await wait(200); await E((p) => window.overdub.input.noteOff('test', p, 'midi'), p); await wait(60); }
  const held = await E(() => window.overdub.input.held().length);
  await E(() => window.overdub.input.recorder.stop());
  await recorder('idle');
  const take = await E(() => { const c = window.overdub.jam.guitar().clips[0]; return c && { by: c.by, start: c.start, ps: c.notes.map((n) => n.p).join(' ') }; });
  t.ok(!hum && !held && take?.by === 'you' && take.start === 0 && take.ps === '64 67 69', `R in the room records what the keys play onto the Guitar (${take?.ps}), with no hum though Sketch is on Hum it`);
  await noErrors('room', s);
}

/* ================================================================ a guitar plugged in */
async function guitar(b) {
  const s = await jam(b, { query: 'view=full&new', fakeAudio: pluck(path.join(OUTDIR, 'jam-fake-guitar.wav')), width: 1280, height: 800 });
  const { page, E, wait, holds, recorder, last, chains } = s;
  await E(() => window.overdub.jam.openTrack({ style: 'blues' }));
  await light(s);
  await s.enter();
  const fit = await E(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return !window.overdub.ui.isOpen('bottom') && r('.jm-now-name').top >= 0 && r('.jm-neck-scroll').bottom <= innerHeight; });
  await page.click('.jm-open');
  await holds(() => window.overdub.input.audio.state.open);
  await E(() => window.overdub.jam.levelled);
  await wait(100);
  const levels = () => E(() => { const o = window.overdub, g = o.jam.guitars().audio, a = o.input.audio.state; return { mon: a.monitoring, gain: g?.gain, arm: !!g?.arm, peak: o.engine.meters.tracks[g?.id]?.peak ?? -120, n: o.store.get().tracks.filter((x) => x.kind === 'audio').length, title: o.store.get().title, toasts: [...document.querySelectorAll('.ew-toast')].filter((x) => /monitor/i.test(x.textContent)).length }; });
  const d = await levels();
  t.ok(fit && !d.mon && d.gain && d.gain <= 6 && d.gain >= -18, `on a laptop the chord and the whole neck are in view; the browser's own mic opens unmonitored, its Live guitar's fader measured against the band (${d.gain} dB)`);
  // Match the band: from your own playing
  await E(() => { const o = window.overdub; o.store.dispatch({ type: 'track.set', track: o.jam.guitars().audio.id, patch: { gain: -10 } }, { by: 'you', label: 'down for the test' }); });
  const h2 = await last();
  await page.click('.jm-match');
  await holds(() => window.overdub.jam.state.match?.phase === 'done', null, 60000);
  const h3 = await last(), m = await E(() => ({ ...window.overdub.jam.state.match, gain: window.overdub.jam.guitars().audio.gain, others: window.overdub.store.get().tracks.length }));
  const back = await E(() => { const o = window.overdub; o.store.undo(); const g = o.jam.guitars().audio.gain; o.store.redo(); return g; });
  t.ok(h3.n === h2.n + 1 && h3.by === 'you' && m.tp <= -1 && (m.held || m.top || near(m.over, 3, 0.3)) && m.gain !== -10 && m.gain <= 6 && back === -10, `Match the band listens, then puts your guitar ${m.over} dB over it (${m.gain} dB, from -10; the master ${m.tp} dBTP), one step ("${h3.label}")`);
  // R at a practice speed records at the song's, and the speed comes back
  await E(() => { const o = window.overdub; o.jam.setSpeed(75, { say: false }); o.transport.click.set({ on: false }); o.input.recorder.setCountIn(0); o.transport.marker.set(0); document.activeElement?.blur?.(); });
  await page.keyboard.press('r');
  await recorder('rec');
  await wait(1200);
  const rate = await E(() => window.overdub.engine.rate);
  await E(() => window.overdub.input.recorder.stop());
  await recorder('idle');
  await wait(300);
  const rec = await E(async () => { const o = window.overdub, c = o.jam.guitars().audio.clips.at(-1); if (!c) return { rate: o.engine.rate }; const d = (await o.engine.assets.get(c.asset)).getChannelData(0); return { rate: o.engine.rate, start: c.start, secs: d.length / 48000, peak: d.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }; });
  t.ok(rate === 1 && near(rec.rate, 0.75, 1e-9) && near(rec.start, 0, 0.1) && rec.secs > 1 && rec.peak > 0.05, `R at 75% records your guitar at full speed (${rec.secs?.toFixed(2)} s from beat ${rec.start}, peak ${rec.peak?.toFixed(2)}), then goes back to 75%`);
  // heard through the room's tone, and still there in the next song, armed, in its tone
  await page.locator('.jm-input .tog', { hasText: 'Monitor' }).click();
  await wait(500);
  const on = await levels(), h0 = await last();
  await page.click('#jm-view-rig');
  await page.click('.jm-tone-row .jm-flip:last-child');
  await wait(700);
  const h1 = await last(), both = await chains();
  t.ok(on.mon && on.peak > -60 && both[0] && both[0] === both[1] && h1.n === h0.n + 1 && /^Guitar and Live guitar: /.test(h1.label), `Monitor on, you hear your guitar (${on.peak} dBFS); a tone goes on the keys' Guitar and yours in one step ("${h1.label}")`);
  await page.click('#jm-view-neck');
  await E(async () => { for (const x of document.querySelectorAll('.ew-toast')) x.remove(); const o = window.overdub; o.jam.setSpeed(75, { say: false }); o.jam.show({ scale: 'A minor pentatonic', frets: [5, 8], label: 'box 1' }); await o.jam.openTrack({ style: 'funk' }); });
  await wait(900);
  await E(() => window.overdub.jam.levelled);
  await wait(300);
  const f = await levels(), fc = await chains(), gone = await E(() => ({ rate: window.overdub.engine.rate, shown: window.overdub.jam.state.shown }));
  t.ok(f.title !== d.title && f.n === 1 && f.arm && f.mon && f.peak > -60 && fc[1] === fc[0] && !f.toasts && gone.rate === 1 && !gone.shown, `the next jam track with the input open: one Live guitar, armed, in its tone and still heard (${f.peak} dBFS); the last song's speed and marks are gone`);
  await noErrors('guitar', s);
}

/* ================================================================ the rig and the Band level */
async function rig(b) {
  const s = await jam(b, { query: 'view=full&new', width: 1280, height: 800 });
  const { page, E, wait, frames, last, chains } = s;
  await E(() => window.overdub.jam.openTrack({ style: 'blues' }));
  await light(s);
  await s.enter();
  const name = await E(async () => { const j = window.overdub.jam; j.ensureKeysGuitar({ select: false }); j.ensureAudioGuitar({ by: 'you' }); await j.levelled; const r = j.rigs.RIGS.find((x) => x.chain.findIndex((c) => /^amp\./.test(c.device)) >= 2); j.setTone(r.id, { toast: false }); return r.name; });
  await page.click('#jm-view-rig');
  await wait(300);
  const board = await E(() => { const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1; }; const kn = [...document.querySelectorAll('.jm-amp-face .amp-knobs .kn-dial')]; return { order: [...document.querySelectorAll('.jm-board > [data-slot]')].map((x) => x.dataset.fx || x.dataset.amp).join() === window.overdub.jam.guitar().inserts.map((x) => x.id).join(), knobs: kn.length, seen: kn.every(vis) && vis(document.querySelector('.jm-add')) }; });
  // a knob, a bypass, then add, take off and move a pedal: one step each, the same on both guitars, undone in turn
  const steps = [], hist = async () => { const h = await last(); steps.push({ ...h, c: await chains() }); };
  await hist();
  const d = await page.locator('.jm-amp-face .amp-knobs .kn-dial').first().boundingBox();
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2 - i * 5); await wait(16); }
  await page.mouse.up(); await wait(200); await hist();
  await page.click('.jm-board .jm-fx .pd-sw:not(.pd-sw2)'); await wait(100);
  const off = await E(() => window.overdub.jam.guitar().inserts[0].on); await hist();
  await page.click('.jm-board .jm-add'); await wait(200);
  await page.click('.rk-picker .rk-prow'); await wait(200); await hist();
  await E(() => { const i = window.overdub.jam.guitar().inserts.findIndex((x) => /^amp\./.test(x.device)) - 1; document.querySelector(`.jm-board [data-slot="${i}"] .jm-fx-x`).click(); }); await wait(200); await hist();
  await page.focus('.jm-board .jm-fx .jm-grip'); await page.keyboard.press('ArrowRight'); await wait(200); await hist();
  const [c0, c1, c2, c3, c4, c5] = steps.map((x) => x.c[0].split('>')), undone = [];
  for (let i = 0; i < 5; i++) { await E(() => window.overdub.store.undo()); undone.push((await chains())[0]); }
  t.ok(board.order && board.knobs >= 5 && board.seen && steps.every((x, i) => x.n === steps[0].n + i && x.by === 'you' && x.c[0] === x.c[1]) && off === false
    && c1.join() === c0.join() && c2.join() === c0.join() && c3.length === c0.length + 1 && /^amp\./.test(c3[c0.findIndex((x) => /^amp\./.test(x)) + 1]) && c4.join() === c0.join() && c5[0] === c0[1] && c5[1] === c0[0] && undone.join('|') === [c4, c3, c2, c1, c0].map((x) => x.join('>')).join('|'),
    `the rig (${name}) in signal order with every knob on screen; ${steps.slice(1).map((x) => x.label).join(', ')}: each one step by you, on both guitars, undone in turn`);

  // the Band level: live, the band only; never the song, History or a render
  const ids = await E(() => { const o = window.overdub, g = o.jam.guitars(); return { keys: g.keys.id, band: o.store.get().tracks.find((x) => x.id !== g.keys.id && x.id !== g.audio.id && x.clips.length).id }; });
  const gainOf = (id) => E(async ([id, keys]) => {
    // what the strip passes: its meter branch's energy over its chain's end, the same second of both
    const e = window.overdub.engine, c = e.masterTap.context, tap = e.chainTaps(id), got = [[], []];
    await c.audioWorklet.addModule('/app/src/input/cap-worklet.js').catch(() => {});
    const sp = c.createChannelSplitter(2), rec = got.map((g) => { const n = new AudioWorkletNode(c, 'ew-cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { channels: 1 } }); n.port.onmessage = (m) => g.push(m.data.d[0]); return n; });
    tap.chain.connect(sp); sp.connect(rec[0], 0); tap.strip.msplit.connect(rec[1], 0);
    if (id === keys) e.audition(keys, 52, 0.9, 1); else { e.seek(0); await e.play(0); }
    await new Promise((r) => setTimeout(r, 600));
    for (const n of rec) n.port.postMessage('off');
    e.stop();
    await new Promise((r) => setTimeout(r, 200));
    tap.chain.disconnect(sp); tap.strip.msplit.disconnect(rec[1]);
    const sum = got.map((g) => g.reduce((k, x) => { for (const v of x) k += v * v; return k; }, 0));
    return sum[0] > 1e-4 ? 10 * Math.log10(sum[1] / sum[0]) : null;
  }, [id, ids.keys]);
  const all = async () => [await gainOf(ids.band), await gainOf(ids.keys)];
  const doc = () => E(() => JSON.stringify([window.overdub.store.get(), window.overdub.store.history.length]));
  const render = () => E(async () => { const x = await window.overdub.engine.render({ from: 0, to: 1, tail: 0.1 }); return [...x.getChannelData(0)].filter((_, i) => i % 7 === 0); });
  const doc0 = await doc(), r0 = await render(), g0 = await all();
  await page.$eval('.jm-band', (el) => { el.value = '-12'; for (const k of ['input', 'change']) el.dispatchEvent(new Event(k, { bubbles: true })); });
  await wait(300);
  const g1 = await all(), r1 = await render(), doc1 = await doc(), flag = await E(() => document.querySelector('.jm-bandflag').textContent);
  await s.leave();
  const lv = await E(() => window.overdub.engine.bandLevel.db);
  const diff = r0.reduce((m, v, i) => Math.max(m, Math.abs(v - r1[i])), 0);
  t.ok(g0.every((x) => x != null) && near(g0[0] - g1[0], 12, 0.5) && near(g0[1], g1[1], 0.3) && /−12 dB/.test(flag) && doc1 === doc0 && diff < 1e-4 && r0.some((v) => Math.abs(v) > 0.01) && lv === 0,
    `the Band level at −12 dB turns the band down ${(g0[0] - g1[0]).toFixed(1)} dB live and leaves the guitar (${(g0[1] - g1[1]).toFixed(1)} dB); the song, History and a render are the same; leaving the room puts it back`);
  await frames();
  await noErrors('rig', s);
}

/* ================================================================ a phone */
async function phone(b) {
  const s = await jam(b, { phone: true });
  const { page, E, wait, frames, last } = s;
  await page.tap('#ew-tab-jam');
  await wait(500);
  const cdp = await s.context.newCDPSession(page);
  const swipe = async (x, y, dx, dy, hold = 0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (hold) await wait(hold);
    for (let k = 1; k <= 12; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * k) / 12, y: y + (dy * k) / 12 }] }); await wait(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(400);
  };
  const v = await E(() => { const n = document.querySelector('.jm-neck-scroll'), r = n.getBoundingClientRect(); window.__notes = 0; window.overdub.input.on('note', () => { window.__notes++; }); return { x: r.left + 160, y: r.top + r.height / 2, seen: r.top >= document.querySelector('.jm-now-name').getBoundingClientRect().top && r.bottom <= document.querySelector('.ew-region-bottom').getBoundingClientRect().top, sideways: n.scrollWidth > n.clientWidth + 300, page: document.documentElement.scrollWidth }; });
  await swipe(v.x, v.y, 0, -260);
  const sw = await E(() => { const p = document.querySelector('[data-panel="jam"]'), top = p.scrollTop; p.scrollTop = 0; return { top, notes: window.__notes, keys: !!window.overdub.jam.guitars().keys }; });
  // (a fling runs on in the browser's compositor, in real time whatever the page's clock: back at the top, and still there)
  for (let i = 0, still = 0; i < 100 && still < 4; i++) {
    still = (await E(() => { const p = document.querySelector('[data-panel="jam"]'), at = p.scrollTop; p.scrollTop = 0; return at === 0; })) ? still + 1 : 0;
    await new Promise((r) => setTimeout(r, 40));
  }
  await frames();
  const a = await E(() => { const c = document.querySelector('.jm-neck-cv').getBoundingClientRect(), n = window.overdub.jam.neck.at(3, 2); return { x: c.left + n.x, y: c.top + n.y }; });
  await page.touchscreen.tap(a.x, a.y);
  await wait(400);
  const tp = await E(() => ({ dev: window.overdub.jam.guitars().keys?.instrument.device, heard: document.querySelector('.jm-heard').textContent, held: window.overdub.input.held().length }));
  t.ok(v.seen && v.sideways && v.page <= 390 && sw.top > 60 && !sw.notes && !sw.keys, `a phone: the whole neck in view under the chord, scrolling sideways in itself; a swipe that starts on it scrolls the room (${Math.round(sw.top)} px) and plays nothing`);
  t.ok(tp.dev === 'core.guitar' && /^You A: the root of Am7/.test(tp.heard) && !tp.held, `a tap on it plays a guitar and says the note ("${tp.heard}"), let go after`);
  // the board: a swipe from a knob scrolls it, held still first the knob turns
  await E(() => window.overdub.jam.setTone('gr-clucky', { toast: false }));
  await page.tap('#jm-view-rig');
  await wait(500);
  const knob = () => E(() => { const d = document.querySelector('.jm-board .jm-fx .kn-dial'); d.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, v: d.getAttribute('aria-valuenow'), left: document.querySelector('.jm-board').scrollLeft }; });
  await E(() => { document.querySelector('.jm-board').scrollLeft = 0; });
  const k0 = await knob(), h0 = await last();
  await swipe(k0.x, k0.y, -160, 0);
  const left = await E(() => document.querySelector('.jm-board').scrollLeft), h1 = await last();
  await E(() => { document.querySelector('.jm-board').scrollLeft = 0; });
  const k1 = await knob();
  await swipe(k1.x, k1.y, 0, -40, 450);
  const k2 = await knob(), h2 = await last();
  t.ok(left > k0.left + 60 && h1.n === h0.n && k1.v === k0.v && h2.n === h0.n + 1 && k2.v !== k1.v, `on the pedalboard a swipe from a knob scrolls it (${Math.round(left)} px) and turns nothing; held still first, the knob turns, one step ("${h2.label}")`);
  await noErrors('phone', s);
}

const ONLY = process.env.ONLY?.split(',');
const b = await open(BARE);
try {
  await Promise.all([room, guitar, rig, phone].filter((f) => !ONLY || ONLY.includes(f.name)).map(async (f) => {
    try { await f(b); } catch (e) { t.ok(false, `${f.name} threw: ${e?.stack || e}`); }
  }));
} finally { await b.close(); }
t.done();
