// The studio's chrome [shell], in one studio: what it does, not how it looks.
//   - the output meter reads the mix before the safety clip: under 0 dBFS a number, over it "Clipping 3.5 dB", and a
//     press pulls the master down 4 dB in one undo step, a master level lane with it
//   - the keys: M and S on the selected track (or the selected clip's) from any panel, 0 and ⌘E on the selected clips,
//     K the click, ⇧K the count-in; with nothing selected they say so and do nothing; All off stops everything
//   - a toast's action runs once, and the same words twice are one note, counted, with the newest's action
//   - no song is lost: a demo asks before it replaces the song, what it replaces is in Recent songs, a full list loses
//     none, Undo leaves no stale copy, New song during a take keeps the take, and a landing page's ?demo= link puts
//     the song saved here in Recent songs and doesn't come back on a reload
//   - the demo agent on a part that is muted, or near silence, says so and offers nothing
//   node tools/shell-test.js
import { frames, oneStudio, pageErrors, ready } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('shell');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const S = await oneStudio();
const { page, errors } = await S.fresh('new&agent=mock&fast', { init: () => localStorage.setItem('overdub:welcomed', '1') });
const E = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, ms = 15000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const clearToasts = () => E(() => document.querySelectorAll('.ew-toast').forEach((x) => x.remove()));

/* ------------------------------------------------------------------ the output meter, on a sine that peaks where its fader puts it */
const sine = await E(async () => {
  const o = window.overdub, sr = 48000, x = Float32Array.from({ length: sr * 4 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 220 * i / sr));
  await o.engine.start();
  await o.engine.assets.put('a_sine220', { sr, channels: [x, x] });
  o.store.dispatch([
    { type: 'project.set', patch: { tempo: 120, loop: { on: true, start: 0, end: 8 } } },
    { type: 'track.add', ref: 'a', track: { name: 'Sine', kind: 'audio', gain: 5 } },
    { type: 'clip.add', track: '$a', clip: { kind: 'audio', asset: 'a_sine220', start: 0, length: 8 } },
  ], { by: 'you', label: 'a sine' });
  o.ui.show('mixer');
  await o.engine.play(0);
  return o.store.get().tracks[0].id;
});
const meter = () => E(() => { const seen = (q) => { const el = document.querySelector(q); return el && !el.hidden && el.getClientRects().length ? el.textContent : null; }; return { db: seen('.tp-db'), over: seen('.tp-over'), mixer: document.querySelector('.mx-master .mx-loud span')?.textContent }; });
const master = () => E(() => { const o = window.overdub, m = o.store.get().master; return { gain: m.gain, lane: (m.auto?.gain?.points || []).map((x) => `${x.t}:${x.v}`).join(' '), n: o.store.history.length, label: o.store.history.at(-1)?.label }; });
const under = await until(() => document.querySelector('.tp-db').textContent === '−1.0 dB'), m0 = await meter();
await E((id) => window.overdub.store.dispatch({ type: 'track.set', track: id, patch: { gain: 9.5 } }, { by: 'you', label: 'hot' }), sine);
await until(() => /3\.5 dB/.test(document.querySelector('.tp-over')?.textContent || ''));
const m1 = await meter(), g1 = await master();
T.ok(under && !m0.over && m1.over === 'Clipping 3.5 dB' && !m1.db && m1.mixer === 'Clipping 3.5 dB', `a mix peaking at −1.0 dBFS reads ${m0.db}; at +3.5 dBFS the top bar and the mixer say "${m1.over}"`);
await page.click('.tp-over');
const fell = await until(() => document.querySelector('.tp-db').textContent === '−0.5 dB' && document.querySelector('.tp-over').hidden), g2 = await master();
await E(() => { const s = window.overdub.store; s.undo(); s.dispatch({ type: 'auto.write', track: 'master', param: 'gain', points: [{ t: 0, v: 0 }, { t: 4, v: -0.5 }, { t: 8, v: 0 }] }, { by: 'you', label: 'a master lane' }); });
await until(() => { const e = document.querySelector('.tp-over'); return !e.hidden && /3\.[3-5] dB/.test(e.textContent); });
const g3 = await master();
await page.click('.tp-over');
const g4 = await master();
await E(() => window.overdub.engine.stop());
T.ok(fell && g2.gain === -4 && g2.n === g1.n + 1 && g2.label === 'master down 4 dB', `a press on it pulls the master down 4 dB in one undo step, and the meter reads −0.5 dB`);
T.ok(g4.gain === -4 && g4.lane === '0:-4 4:-4.5 8:-4' && g4.n === g3.n + 1, `with a master level lane playing, the lane moves down with it, its shape kept (${g4.lane})`);

/* ------------------------------------------------------------------ the keys */
await E(() => window.overdub.exporter.openDemo('night-shift'));
const ids = await E(() => { const p = window.overdub.store.get(), t = (n) => p.tracks.find((x) => x.name === n); return { Bass: t('Bass').id, clip: t('Bass').clips[0].id, at: t('Bass').clips[0].start }; });
// one press, with something selected and a panel in focus: what History gained, the toast, the click and the count-in
const press = async (key, focus, sel = null) => {
  await clearToasts();
  await E(([f, s, id]) => {
    const o = window.overdub;
    document.activeElement?.blur?.();
    o.ui.state.focus = f;
    o.ui.select({ track: s === 'track' || s === 'clip' ? id.Bass : null, clip: s === 'clip' ? id.clip : null, notes: [], range: null });
    if (s === 'clip') { o.arranger.selectClips([id.clip]); o.engine.seek(id.at + 2); }
    window.__h0 = o.store.history.length;
  }, [focus, sel, ids]);
  await page.keyboard.press(key);
  await frames(page);
  return E(() => {
    const o = window.overdub, h = o.store.history.slice(window.__h0);
    return { did: h.map((x) => `${x.by}: ${x.label}`).join(), ops: h.flatMap((x) => x.ops.map((y) => y.type + (y.patch ? JSON.stringify(y.patch) : ''))).join(), toast: [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent).join(' | '), click: !!o.engine.metronome, countIn: o.input.recorder.countIn };
  });
};
const M1 = await press('KeyM', 'arranger', 'track'), M2 = await press('KeyM', 'pianoroll', 'clip'), S1 = await press('KeyS', 'mixer', 'track'), S2 = await press('KeyS', 'arranger', 'clip');
T.ok(M1.did === 'you: mute Bass' && M1.ops === 'track.set{"mute":true}' && M2.did === 'you: unmute Bass' && S1.did === 'you: solo Bass' && S1.ops === 'track.set{"solo":true}' && S2.did === 'you: unsolo Bass',
  `M mutes and S solos the selected track, or the selected clip's, from any panel (${[M1, M2, S1, S2].map((x) => x.did).join('; ')})`);
const none = [await press('KeyM', 'arranger'), await press('KeyS', 'arranger')];
T.ok(none.every((x) => !x.did) && none[0].toast === 'Select a track to mute it.' && none[1].toast === 'Select a track to solo it.', `with nothing selected they say so and do nothing ("${none.map((x) => x.toast).join('", "')}")`);
const z1 = await press('Digit0', 'arranger', 'clip'), z2 = await press('Digit0', 'arranger', 'clip'), before = await E(() => JSON.stringify(window.overdub.store.get().tracks)), sp = await press(`${MOD}+KeyE`, 'mixer', 'clip');
const cut = await E((id) => { const o = window.overdub, t = o.store.track(id.Bass), c = t.clips.filter((x) => x.start < id.at + 4).map((x) => x.start - id.at); o.store.undo(); return { c: c.join(), same: JSON.stringify(o.store.get().tracks) }; }, ids);
T.ok(z1.ops === 'clip.set{"mute":true}' && z2.ops === 'clip.set{"mute":false}' && /^you: split /.test(sp.did) && cut.c === '0,2' && cut.same === before, `0 mutes and unmutes the selected clip; ${MOD}+E splits it at the playhead (pieces at ${cut.c}), and undo joins it exactly`);
const k1 = await press('KeyK', 'arranger'), k2 = await press('KeyK', 'arranger'), q = [];
for (let i = 0; i < 3; i++) q.push((await press('Shift+KeyK', 'arranger')).countIn);
T.ok(k1.click && !k2.click && !k1.did && q.join() === '2,0,1', `K turns the click on and off, and ⇧K steps the count-in (${q.join()})`);
await E(() => window.overdub.engine.play(0));
await page.click('.tp-kill');
T.ok(await until(() => !window.overdub.engine.playing), 'All off stops the song');

/* ------------------------------------------------------------------ toasts */
const ts = await E(() => {
  document.querySelectorAll('.ew-toast').forEach((t) => t.remove());
  const u = window.overdub.ui, ran = [], act = (n) => ({ action: { label: 'Undo', run: () => ran.push(n) } });
  u.toast('Add an audio track.', act(1));
  const t = u.toast('Add an audio track.', act(2)), n = document.querySelectorAll('.ew-toast').length, count = t.querySelector('.ew-toast-n')?.textContent;
  t.querySelector('.ew-toast-act').click();
  return { n, count, ran: ran.join(), gone: !t.isConnected };
});
T.ok(ts.n === 1 && ts.count === '×2' && ts.ran === '2' && ts.gone, `the same toast twice is one note, counted (${ts.count}); its action, the newest's, runs once and it goes`);

/* ------------------------------------------------------------------ no song is lost */
await page.click('.sm-btn');
await page.click('.ew-pop .sm-more');
const halation = () => E(() => { [...document.querySelectorAll('.ew-pop .sm-demos .sm-i')].find((b) => /Halation/.test(b.textContent)).click(); });
const asks = () => page.waitForFunction(() => { const c = document.querySelector('.ew-pop .sm-confirm'); return c && !c.hidden && c.textContent; }).then((h) => h.jsonValue());
await halation();
const ask = await asks(), kept = await E(() => { const t = window.overdub.store.get().title; [...document.querySelectorAll('.ew-pop .sm-confirm button')].find((b) => b.textContent === 'Keep working').click(); return `${t}, ${window.overdub.store.get().title}`; });
await halation();
await asks();
await page.click('.ew-pop .sm-confirm .ew-btn-primary');
await until(() => window.overdub.store.get().title === 'Halation');
await page.click('.sm-btn');
await page.waitForSelector('.ew-pop .sm-recent');
const listed = await E(() => { const r = [...document.querySelectorAll('.ew-pop .sm-recent')].map((x) => x.querySelector('b').textContent); document.querySelector('.ew-pop .sm-recent').click(); return r; });
const again = await until(() => window.overdub.store.get().title === 'Night Shift');
T.ok(/Open the demo, “Halation”\?/.test(ask) && kept === 'Night Shift, Night Shift' && listed[0] === 'Night Shift' && !listed.includes('Halation') && again, 'a demo asks before it replaces the song; the song it replaced is first in Recent songs, and one click brings it back');

const rec = await E(async () => {
  const o = window.overdub, ex = o.exporter, raw = () => JSON.parse(localStorage.getItem('overdub:recent') || '[]').map((e) => e.title), open_ = (t) => ex.openRecent(ex.recent().findIndex((e) => e.title === t));
  const set = (patch) => o.store.dispatch({ type: 'project.set', patch }, { by: 'you', label: 'edit' }), out = {}, { DEMOS } = await import('/app/src/core/demo.js');
  localStorage.removeItem('overdub:recent');
  // six songs of mine, a seventh on screen; opening one from the full list loses none
  for (let i = 1; i <= 7; i++) { if (i > 1) await ex.newSong(); set({ title: `S${i}` }); }
  out.six = raw().join();
  await open_('S6');
  out.opened = raw().join();
  // trips out to a demo and back, each after an edit, push none of mine off, and leave no stale copy of the song on screen
  localStorage.setItem('overdub:recent', JSON.stringify(JSON.parse(localStorage.getItem('overdub:recent')).slice(0, 1)));
  for (let i = 1; i <= 7; i++) { set({ tempo: 90 + i }); await ex.openDemo(DEMOS[i % DEMOS.length].id); await open_('S6'); }
  out.trips = [o.store.get().title, o.store.get().tempo, raw().includes('S7'), raw().includes('S6')].join();
  // Undo on the toast puts the song back and takes its copy out of the list
  set({ tempo: 101 });
  await ex.openDemo('lido');
  [...document.querySelectorAll('.ew-toast button')].reverse().find((b) => b.textContent === 'Undo').click();
  out.undo = [o.store.get().title, o.store.get().tempo, raw().includes('S6')].join();
  return out;
});
T.ok(rec.six === 'S6,S5,S4,S3,S2,S1' && rec.opened === 'S7,S5,S4,S3,S2,S1', `opening a song from a full Recent songs loses none (${rec.six} -> ${rec.opened})`);
T.ok(rec.trips === 'S6,97,true,false' && rec.undo === 'S6,101,false', `seven trips out to a demo and back keep my other song, with no stale copy of the one on screen (${rec.trips}); nor after Undo on the toast (${rec.undo})`);

// New song while a take records: the take goes into the song first
const tk = await E(async () => {
  const o = window.overdub;
  await o.exporter.openDemo('night-shift');
  o.store.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you', label: 'loop off' });
  o.input.recorder.setCountIn(0);
  const k = o.store.get().tracks.find((t) => t.name === 'Keys');
  o.ui.select({ track: k.id, clip: null, notes: [], range: null });
  o.ui.state.focus = 'arranger';
  document.activeElement?.blur?.();
  return { id: k.id, clips: k.clips.length };
});
await page.keyboard.press('Backquote');
await page.keyboard.press('KeyR');
const rolling = await until(() => window.overdub.input.recorder.state === 'rec');
const beat = await E(() => window.overdub.engine.beat);
await page.keyboard.down('KeyA');
await until((b) => window.overdub.engine.beat > b + 0.25, beat);
await page.keyboard.up('KeyA');
await until((b) => window.overdub.engine.beat > b + 0.5, beat);
const took = await E(async (id) => {
  const o = window.overdub;
  await o.exporter.newSong();
  const r = JSON.parse(localStorage.getItem('overdub:recent'))[0];
  return { now: o.store.get().title, state: o.input.recorder.state, title: r.title, clips: r.song.tracks.find((t) => t.id === id).clips.length };
}, tk.id);
await page.keyboard.press('Backquote');
T.ok(rolling && took.now === 'Untitled' && took.state === 'idle' && took.title === 'Night Shift' && took.clips > tk.clips, `New song during a take: the take goes into Night Shift's copy in Recent songs first (Keys ${tk.clips} -> ${took.clips} clips)`);

/* ------------------------------------------------------------------ the demo agent on a part you can't hear */
const said = (patch, over) => E(async ([p, o_]) => {
  const o = window.overdub;
  await o.exporter.openDemo('night-shift');
  const bass = o.store.get().tracks.find((t) => t.name === 'Bass'), n = o.tools.requests.size;
  o.store.dispatch(o_ === 'clip' ? bass.clips.map((c) => ({ type: 'clip.set', track: bass.id, clip: c.id, patch: p })) : { type: 'track.set', track: bass.id, patch: p }, { by: 'you', label: 'quiet' });
  o.ui.select({ track: bass.id, clip: o_ === 'clip' ? bass.clips[0].id : null, notes: [] });
  let text = '';
  const off = o.agent.on('text', (e) => { text += e?.delta || ''; });
  await o.agent.send('Show me what you would do with this song');
  off?.();
  return { text: text.trim(), offered: o.tools.requests.size - n };
}, [patch, over]);
const mute = await said({ mute: true }, 'clip'), low = await said({ gain: -55 }, 'track');
T.ok(/muted/.test(mute.text) && !mute.offered && /near silence/.test(low.text) && !/fuller|boomier|Take kept/.test(low.text) && !low.offered, `on a muted part, or near silence, the demo agent says so and offers nothing ("${mute.text.slice(0, 80)}"; "${low.text.slice(0, 80)}")`);

/* ------------------------------------------------------------------ a landing page's demo link, over a song saved here */
await E(async () => { const o = window.overdub; await o.exporter.newSong(); o.store.dispatch([{ type: 'project.set', patch: { title: 'My Precious' } }, { type: 'track.add', track: { name: 'Keys', instrument: { device: 'core.keys' } } }], { by: 'you', label: 'mine' }); localStorage.removeItem('overdub:recent'); });
await page.goto(`${S.base}/app/?demo=lido`, { waitUntil: 'load' });
await ready(page);
const at = () => E(() => ({ title: window.overdub.store.get().title, kept: window.overdub.exporter.recent().some((e) => e.title === 'My Precious'), url: location.search }));
const land = await at();
await E(() => window.overdub.store.dispatch({ type: 'project.set', patch: { title: 'Lido, my mix' } }, { by: 'you', label: 'title' }));
await page.reload({ waitUntil: 'load' });
await ready(page);
const rel = await at();
T.ok(land.title === 'Lido' && land.kept && !/demo=/.test(land.url) && rel.title === 'Lido, my mix' && rel.kept, `?demo=lido puts the song saved here in Recent songs and leaves the address, so a reload opens my edits (${rel.title})`);

const errs = pageErrors(errors).filter((e) => !/ERR_CONNECTION|net::|AudioContext was not allowed/i.test(e));
T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
await S.close();
T.done();
