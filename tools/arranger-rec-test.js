// Recording and takes in the arranger, on the fast clock (tools/fast-clock.js), one demo song on light instruments:
//   arming      a click, ⌘-click and the R key; a click on empty space never moves where R records; in Hum it "Onto"
//               and the count-in's numeral are over the new track, never the drums
//   recording   the region and each hit are drawn as they land, at their beats, the loop staying in view; a microphone's
//               peaks too, and its take goes in
//   comping     the badge opens the lanes, a swipe comps on the grid, ⌘↑, ⌘E, Delete and Flatten each one step that
//               keeps what you hear; undoing them all gives back the very song
//   hands       the loop strip; a clip selection gives way; on a phone a swipe scrolls and edits nothing, a hold moves
// The folder's arithmetic: test/unit/arrangement*.test.js. Passes becoming takes: record-test.
//   node tools/arranger-rec-test.js
import { open, tally } from './pw.js';
import { fast, lightBand } from './fast-clock.js';

const T = tally('arranger-rec');
const s = await open('/tools/engine-test.html', { width: 1440, height: 900 });
await s.page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { const app = window.overdub; await app.engine.start(); const ctx = app.engine.ctx, o = ctx.createOscillator(), g = ctx.createGain(), d = ctx.createMediaStreamDestination(); o.frequency.value = 330; g.gain.value = 0; window.__mic = g.gain; o.connect(g); g.connect(d); o.start(); return d.stream; }; });
await fast(s, { to: '/app/?demo' });
const { page } = s, E = (fn, a) => page.evaluate(fn, a), wait = (ms) => page.waitForTimeout(ms), key = (k) => page.keyboard.press(k);
const until = (fn, a, ms = 12000) => page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false);
const beat = (b) => until((b) => window.overdub.engine.beat >= b - 0.015, b), state = (x) => until((x) => window.overdub.input.recorder.state === x, x), idle = async () => { await state('idle'); await wait(150); };
const x = (b) => E((b) => window.overdub.arranger.xOf(b), b), view = () => E(() => window.overdub.arranger.recView());
const song = () => E(() => JSON.stringify({ ...window.overdub.store.get(), meta: 0 })), hist = () => E(() => window.overdub.store.history.length);
const undoTo = (n) => E((n) => { const o = window.overdub; o.engine.stop(); while (o.store.history.length > n && o.store.canUndo()) o.store.undo(); document.querySelectorAll('.ew-toast').forEach((t) => t.remove()); }, n);
const menu = async (re) => { const ok = await E((re) => { const b = [...document.querySelectorAll('.ek-pop [role=menuitem]')].find((x) => new RegExp(re).test(x.textContent)); b?.click(); return !!b; }, re); await wait(150); return ok; };

try {
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await lightBand(page);
  await E(async () => { const o = window.overdub; await o.engine.start(); document.querySelector('.ar-welcome-x')?.click(); o.ui.setOpen?.('bottom', true); });
  await wait(250);
  const ids = await E(() => Object.fromEntries(window.overdub.store.get().tracks.map((t) => [t.name, t.id])));
  const head = async (n, mod) => { const b = await (await page.$(`.ar-head[data-track="${ids[n]}"] .ar-hname`)).boundingBox(); if (mod) await page.keyboard.down(mod); await page.mouse.click(b.x + 4, b.y + b.height / 2); if (mod) await page.keyboard.up(mod); await wait(400); };
  const armed = () => E(() => { const o = window.overdub, n = (id) => o.store.track(id)?.name; return { armed: o.arranger.armed().map(n).sort().join(), lit: [...document.querySelectorAll('.ar-head')].filter((r) => r.querySelector('.ar-hb-arm')?.getAttribute('aria-pressed') === 'true').map((r) => r.querySelector('.ar-hname').textContent).sort().join(), r: n(o.input.recorder.target), onto: document.querySelector('.tp-recto-v')?.textContent, title: document.querySelector('.tp-rec').title, sel: n(o.ui.state.selection.track) || null }; });
  const is = (a, ...n) => a.armed === n.join() && a.lit === n.join();

  /* ---- arming */
  const h0 = await hist();
  await head('Bass'); const a1 = await armed(), h1 = await hist();
  await head('Keys', 'Meta'); const a2 = await armed();
  await head('Drums'); const a3 = await armed();
  const arm = `.ar-head[data-track="${ids.Guitar}"] .ar-hb-arm`;
  await page.click(arm); await wait(100); const a4 = await armed(); await page.click(arm); await wait(100); const a5 = await armed();
  T.ok(is(a1, 'Bass') && a1.r === 'Bass' && h1 === h0 && is(a2, 'Bass', 'Keys') && a2.sel === 'Bass' && is(a3, 'Drums') && is(a4, 'Guitar') && is(a5, 'Drums'), `a click arms a track, ⌘-click one more, a plain click moves it, the R key arms its own alone and lets go (${[a1, a2, a3, a4, a5].map((a) => a.armed).join(' / ')})`);
  await head('Guitar');
  const spot = await E(() => { const hs = [...document.querySelectorAll('.ar-head')], b = hs.at(-1).getBoundingClientRect().bottom, sc = document.querySelector('.ar-scroll').getBoundingClientRect(); return [sc.left + 260, Math.min(sc.bottom - 12, b + 40)]; });
  await page.mouse.click(...spot); await wait(200); const b1 = await armed();
  await key('KeyR'); await state('count'); await wait(200); const v1 = await view(), live = await E(() => window.overdub.input.recorder.live()?.track); await key('KeyR'); await idle();
  T.ok(b1.sel === null && is(b1, 'Guitar') && b1.onto === 'Guitar' && /onto Guitar/.test(b1.title) && v1.track === ids.Guitar && live === ids.Guitar, `a click on empty space moves the marker, not where R records: the lamp, "Onto ${b1.onto}", the count-in and the take are all Guitar’s`);
  await E(() => { window.overdub.ui.show('sketch'); window.overdub.input.emit('sketch:mode', 'hum'); }); await head('Drums'); const c1 = await armed();
  await key('KeyR'); await state('count'); await wait(200); const v2 = await view(), l2 = await E(() => window.overdub.input.recorder.live()?.track ?? null); await key('KeyR'); await idle();
  await head('Keys'); const c2 = await armed(); await E(() => window.overdub.input.emit('sketch:mode', 'tap')); await head('Drums'); const c3 = await armed();
  T.ok(c1.onto === 'a new track' && v2.countOn === 'new' && !l2 && c2.onto === 'Keys' && c3.onto === 'Drums', `in Hum it with Drums armed, R is onto a new track, the numeral over its ghost lane; onto Keys once Keys is clicked; Drums again outside it (${[c1, c2, c3].map((c) => c.onto).join(' / ')})`);
  await undoTo(0);

  /* ---- drawn as it lands */
  await E(() => { const o = window.overdub; o.store.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you', label: 'loop off' }); o.input.recorder.setCountIn(1); o.engine.seek(16); o.arranger.zoomTo(8, 40); o.input.setMode('tap'); });
  await wait(100); await key('KeyR');
  await beat(16.5); await key('KeyJ'); await wait(60); const d1 = await view();
  await beat(17.25); await key('KeyK'); await beat(17.6); const d2 = await view(), band = d2.bands.find((b) => b.track === ids.Drums);
  // (the lane at the snare's beat, against the same spot an eighth on, where nothing was played)
  const ink = await E(async ({ band }) => { const cv = document.querySelector('.ar-lanes'), k = cv.width / cv.clientWidth, r = cv.getBoundingClientRect(), g = cv.getContext('2d'), at = (b) => [...g.getImageData(Math.round((window.overdub.arranger.xOf(b) - r.left + 2) * k), Math.round((band.y + 3 + ((band.h - 6) / 4) * 2.5) * k), 1, 1).data].slice(0, 3), a = at(16.5), b = at(16.9); return a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0); }, { band });
  await key('Space'); await idle();
  const mine = await E((d) => window.overdub.store.track(d).clips.flatMap((c) => c.notes.filter((n) => n.by === 'you').map((n) => `${n.p}@${c.start + n.t}`)).sort().join(' '), ids.Drums);
  T.ok(d1.marks === 1 && d2.marks === 2 && band.from === 16 && band.to > 17.25 && ink > 60 && mine === '38@16.5 42@17.25' && !(await view()), `the region grows from bar 5 and each hit is drawn at its beat as it lands; Space puts just those in (${mine})`);
  await E(() => window.overdub.input.setMode(null)); await undoTo(0);
  // the producer's view: the loop at its right edge, Follow on
  await head('Keys');
  await E(() => { const o = window.overdub; o.input.recorder.setCountIn(0); o.store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 32, end: 40 } } }, { by: 'you', label: 'loop' }); o.engine.seek(32); o.arranger.zoomTo(0, 40); });
  await wait(100); await key('KeyR'); await state('rec');
  const seen = []; for (let i = 0; i < 45; i++) { seen.push(await E(() => { const sc = document.querySelector('.ar-scroll'), z = window.overdub.ui.state.zoom.pxPerBeat; return [window.overdub.engine.beat, sc.scrollLeft / z, (sc.scrollLeft + sc.clientWidth) / z]; })); await wait(150); }
  await key('Space'); await idle();
  T.ok(seen.some((v, i) => i && v[0] < seen[i - 1][0] - 4) && seen.every((v) => v[1] <= 32.01 && v[2] >= 39.99), `recording round a loop at the edge of the view, the loop never leaves it (${seen.length} looks over the wrap)`);
  await undoTo(0);
  await E(() => { const o = window.overdub; o.store.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you', label: 'loop off' }); o.engine.seek(8); }); await head('Guitar');
  await key('KeyR'); await state('rec'); await wait(100);
  // (a player who hears beat 9 and plays with it: the sound reaches the input the input's own latency later)
  await E(() => { const o = window.overdub, e = o.engine, a = o.input.audio; window.__mic.setValueAtTime(0.4, e.ctx.currentTime + (9 - e.beat) * (60 / o.store.get().tempo) + a.latency.get() - a.outLatency()); });
  await wait(1500); const mv = await view(), meter = await E(() => document.querySelector('.ar-head.armed .ar-hin-fill')?.style.clipPath || '');
  await key('Space'); await idle(); await until((g) => window.overdub.store.track(g).clips.some((c) => c.kind === 'audio' && c.take && !c.mute), ids.Guitar);
  const au = await E(async (g) => { const o = window.overdub, cs = o.store.track(g).clips.filter((c) => c.kind === 'audio' && c.take && !c.mute), c = cs[0], b = await o.engine.assets.get(c.asset), d = b.getChannelData(0); return { n: cs.length, start: c.start, on: c.start + (d.findIndex((v) => Math.abs(v) > 0.02) / b.sampleRate - (c.offset || 0)) * o.store.get().tempo / 60, ms: 60000 / o.store.get().tempo }; }, ids.Guitar);
  T.ok(mv.peaks > 10 && mv.bands.some((b) => b.track === ids.Guitar) && +/inset\(0px? ([\d.]+)%/.exec(meter)?.[1] < 60 && au.n === 1 && au.start === 8 && Math.abs(au.on - 9) * au.ms < 4, `a microphone onto Guitar: its peaks drawn as they come in (${mv.peaks}), the header’s meter up, one take in at the marker, what was played with beat 9 on beat 9 (${((au.on - 9) * au.ms).toFixed(1)} ms off)`);
  await undoTo(0);

  /* ---- comping: three passes over bars 5–6, each note 1.2 beats long */
  const before = await song();
  await E(async (k) => {
    const o = window.overdub, { planTakeFolder } = await import('/app/src/core/arrangement.js');
    const pass = (p) => ({ start: 16, end: 24, notes: [0, 1.5, 3, 4.5, 6].map((t, i) => ({ p: p + i, t: 16 + t, d: 1.2, v: 0.8 })) });
    o.store.dispatch(planTakeFolder(o.store.get(), { track: k, kind: 'notes', start: 16, end: 24, take: 'tk_comp0001', passes: [pass(60), pass(64), pass(67)] }).ops, { by: 'you', label: 'three passes' });
    o.arranger.zoomTo(0, 36);
  }, ids.Keys);
  await wait(150);
  const F = () => E(async (k) => { const { takeFolders } = await import('/app/src/core/arrangement.js'), o = window.overdub, tr = o.store.track(k), fs = takeFolders(tr).filter((f) => f.start >= 16 && f.end <= 24 && f.lanes.length > 1), on = tr.clips.filter((c) => !c.mute && c.start >= 16 && c.start < 24); return { comp: fs.map((f) => f.comp.map((x) => `${f.lanes[x.lane]?.name}@${x.start ?? x.from}-${x.end ?? x.to}`).join()).join(' / '), n: fs.length, heard: on.flatMap((c) => c.notes.filter((n) => n.t < c.length - 1e-6).map((n) => `${n.p}@${+(c.start + n.t).toFixed(3)}:${+Math.min(n.d, c.length - n.t).toFixed(3)}`)).sort().join(' '), play: on.map((c) => `${c.name || tr.name}@${c.start}+${c.length}`).join(), clips: tr.clips.filter((c) => c.start >= 16 && c.start < 24).length, hist: o.store.history.length, last: o.store.history.at(-1)?.label, by: o.store.history.at(-1)?.by, toasts: [...document.querySelectorAll('.ew-toast .ew-toast-text')].map((x) => x.textContent), heads: [...document.querySelectorAll('.ar-takehead')].map((h) => `${h.querySelector('.ar-tkname').textContent}: ${h.querySelector('.ar-tkwhere').textContent}`).join(' | '), rows: o.arranger.takeRows() }; }, ids.Keys);
  const piece = (b) => E(([k, b]) => { const o = window.overdub, c = o.store.track(k).clips.find((c) => c.take && !c.mute && c.start <= b && c.start + c.length > b); o.arranger.selectClips([c.id]); o.ui.select({ track: k, clip: c.id, notes: [], range: null }); o.ui.state.focus = 'arranger'; document.querySelector('.ar-scroll').focus(); return c.id; }, [ids.Keys, b]);
  const at = await E((id) => window.overdub.arranger.badgeAt(id), await piece(17));
  await page.mouse.click(at.x, at.y); await wait(200);
  await E(() => document.querySelectorAll('.ew-toast').forEach((t) => t.remove()));
  const f0 = await F();
  const swipe = async (lane, a, b) => { const y = f0.rows[lane].mid, [p, q] = [await x(a), await x(b)]; await page.mouse.move(p, y); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(p + ((q - p) * i) / 6, y); await page.mouse.up(); await wait(150); return F(); };
  const f1 = await swipe(1, 16.05, 20.15), f2 = await swipe(2, 20.1, 22.4);
  T.ok(f0.rows.length === 4 && f1.play === 'Take 2@16+4,Take 4@20+4' && f1.hist === f0.hist + 1 && f1.by === 'you' && /Take 2 plays 5\.1–6\.1 on Keys, 1 note cut at 6\.1/.test(f1.last), `the badge opens a lane a take; a swipe comps from grid line to grid line in one step of yours ("${f1.last}")`);
  T.ok(f2.play === 'Take 2@16+4,Take 3@20+2.5,Take 4@22.5+1.5' && f2.toasts.filter((t) => /plays/.test(t)).length === 1 && f2.heads === 'Changes: not playing | Take 2: plays 5.1–6.1 | Take 3: plays 6.1–6.3.3 | Take 4: plays 6.3.3–7.1', `a second swipe comps on; the lanes’ heads say what plays where (${f2.heads})`);
  await piece(21); await key('Meta+ArrowUp'); await wait(150); const g1 = await F(); await key('Meta+z'); await wait(150); const g2 = await F();
  T.ok(/^Take 2@16\+6\.5,Take 4@22\.5/.test(g1.play) && g1.hist === f2.hist + 1 && g2.play === f2.play && g2.heard === f2.heard && g2.hist === f2.hist, `⌘↑ plays the take before in that stretch alone, the cuts joining up (${g1.play}), and ⌘Z goes back to the comp, note for note`);
  await piece(21); await E(() => window.overdub.engine.seek(21)); await key('Meta+KeyE'); await wait(200); const e1 = await F();
  T.ok(e1.n === 2 && e1.hist === g2.hist + 1 && e1.play === 'Take 2@16+4,Take 3@20+1,Take 3@21+1.5,Take 4@22.5+1.5', `⌘E splits every take there: two folders, the comp as it was (${e1.play})`);
  await E(() => window.overdub.store.undo()); await wait(100);
  await E(() => document.querySelectorAll('.ew-toast').forEach((t) => t.remove()));
  await page.mouse.click(await x(16.5), await E((k) => window.overdub.arranger.yOf(k) + 10, ids.Keys), { button: 'right' }); await wait(150);
  const m1 = await menu('^Takes \\(4\\)'), h3 = await hist(), m2 = await menu('^Flatten the comp'), fl = await F();
  T.ok(m1 && m2 && fl.heard === f2.heard && fl.play === 'Keys@16+8' && fl.clips === 1 && fl.hist === h3 + 1, `Flatten leaves one clip that plays what the comp played, note for note (${fl.heard.split(' ').length} notes), in one step`);
  await E(() => window.overdub.store.undo()); await wait(100); const back = await F();
  const gone = await piece(21); await key('Delete'); await wait(150); const de = await F();
  const cover = de.play.split(',').map((c) => /@([\d.]+)\+([\d.]+)/.exec(c).slice(1).map(Number)).sort((a, b) => a[0] - b[0]);
  T.ok(back.play === f2.play && back.heard === f2.heard && de.hist === back.hist + 1 && !(await E((id) => !!window.overdub.store.findClip(id), gone)) && cover[0][0] === 16 && cover.every((c, i) => c[0] + c[1] === (cover[i + 1]?.[0] ?? 24)), `Delete on a playing take takes it out in one step and another plays there, never silence (${de.play})`);
  await undoTo(0);
  T.ok((await song()) === before, 'undoing it all gives back the very song there was, to the note');
  // a folder with an empty take, and a leftover piece of it over other bars
  const gap = await E((b) => { const o = window.overdub, n = (start, name, mute, notes) => ({ type: 'clip.add', track: b, ref: name[0] + name.at(-1), clip: { kind: 'notes', start, length: 8, name, take: 'tk_gapfold1', mute, notes } }), v = { t: 0, d: 1, v: 0.8 }; const r = o.store.dispatch([n(64, 'Walk', true, [{ p: 40, ...v }]), n(64, 'Take 2', true, []), n(64, 'Take 3', false, [{ p: 43, ...v }]), n(56, 'Take 4', true, [{ p: 45, ...v }])], { by: 'you', label: 'gap' }).created; o.arranger.selectClips([r.T3]); o.ui.select({ track: b, clip: r.T3, notes: [], range: null }); o.ui.state.focus = 'arranger'; o.arranger.duplicateClip(r.T3); const copy = o.store.findClip(o.ui.state.selection.clip).clip.take ?? null; o.store.undo(); o.arranger.selectClips([r.T3]); o.ui.select({ track: b, clip: r.T3 }); return { n: o.arranger.takes(r.T3).n, copy }; }, ids.Bass);
  await key('Meta+ArrowUp'); await wait(150); const up = await E((b) => window.overdub.store.track(b).clips.filter((c) => c.take === 'tk_gapfold1' && !c.mute).map((c) => c.name).join(), ids.Bass);
  T.ok(gap.n === 3 && gap.copy === null && up === 'Walk', `⌘↑ passes over an empty take, a piece over other bars isn’t counted (${gap.n}), and ⌘D’s copy is a clip of its own`);
  await undoTo(0);

  /* ---- the loop strip, and a selection that gives way */
  await E(() => { const o = window.overdub; o.store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 0, end: 32 } } }, { by: 'you', label: 'loop' }); o.arranger.zoomTo(0, 36); }); await wait(100);
  const sy = await E(() => document.querySelector('.ar-ruler').getBoundingClientRect().top + 26), lp = [];
  for (const [a, b] of [[20.2, 23.8], [22, 26], [28, 30]]) { const [p, q] = [await x(a), await x(b)]; await page.mouse.move(p, sy); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(p + ((q - p) * i) / 6, sy); await page.mouse.up(); await wait(120); lp.push(await E(() => { const l = window.overdub.store.get().loop; return `${l.start}-${l.end}`; })); }
  T.ok(lp.join() === '20-24,24-28,24-30', `the loop strip: a drag draws a loop, its middle moves it, its end resizes it (${lp.join(', ')})`);
  const first = await E((k) => Math.min(...window.overdub.store.track(k).clips.map((c) => c.start)), ids.Keys);
  await page.mouse.click(await x(first + 0.5), await E((k) => window.overdub.arranger.yOf(k) + 10, ids.Keys)); await wait(100); const s1 = await E(() => !!window.overdub.ui.state.selection.clip); await head('Bass'); const s2 = await E(() => [window.overdub.ui.state.selection.clip, window.overdub.arranger.selectedClips().length]);
  T.ok(s1 && s2[0] === null && s2[1] === 0, 'another track’s header clicked, a clip selected elsewhere is let go: Delete can’t reach it');
  await undoTo(0);

  /* ---- a phone */
  const cdp = await s.context.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 }); await wait(300);
  await E(() => { document.querySelector('.ar-welcome-x')?.click(); window.overdub.arranger.zoomTo(0, 32); }); await wait(200);
  const touch = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.length ? [{ x: p[0], y: p[1], id: 1 }] : [] });
  const finger = async (x0, y0, x1, y1, hold = 30) => { await touch('touchStart', x0, y0); await wait(hold); for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8); await wait(16); } await touch('touchEnd'); await wait(300); return E((b) => ({ top: document.querySelector('.ar-scroll').scrollTop, n: window.overdub.store.history.length, song: window.overdub.store.get().tracks.map((t) => t.name + t.clips.map((c) => c.start)).join(), bass: window.overdub.store.track(b).clips.map((c) => c.start).join() }), ids.Bass); };
  const p0 = await E((b) => ({ song: window.overdub.store.get().tracks.map((t) => t.name + t.clips.map((c) => c.start)).join(), bass: window.overdub.store.track(b).clips.map((c) => c.start).join() }), ids.Bass), n0 = await hist();
  const ky = await E((k) => window.overdub.arranger.yOf(k) + 6, ids.Keys), kx = await x(6), p1 = await finger(kx, ky, kx, ky - 140);
  await E(() => { document.querySelector('.ar-scroll').scrollTop = 0; }); await wait(100);
  const by = await E((k) => window.overdub.arranger.yOf(k) + 6, ids.Bass), p2 = await finger(await x(20), by, await x(24), by, 750);
  T.ok(p1.n === n0 && p1.song === p0.song && p1.top > 20 && p2.n === n0 + 1 && p2.bass !== p0.bass, `on a phone a swipe on a clip scrolls (${p1.top} px) and edits nothing; held first, the drag moves it (${p0.bass} → ${p2.bass})`);
} catch (e) { T.ok(false, 'ran to the end: ' + (e?.stack || e)); }
const errs = s.errors.filter((e) => !/favicon|Failed to load resource/.test(e));
T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
await s.close();
T.done();
