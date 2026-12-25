// Automation lanes in the arranger [ui-arrange] (app/src/ui/lanes.js, the rows in app/src/ui/arranger.js), with real
// pointer and key events. Every gesture is one undo step signed by you, and the lanes come back exactly:
//   - E opens the selected track's lane under it; a click adds a point (and one at bar 1 with the fader's value); a drag
//     moves it on the grid and stops short of its neighbour; Alt-drag bends and Alt-double-click straightens; a
//     double-click deletes; Draw paints and thins; bars selected in a lane take the menu's Swell
//   - the arrows walk the points and move the value, Delete removes one, Enter on an empty lane's name starts it
//   - showLane (a knob's Automate) opens an instrument param's lane; Clear leaves the knob at the lane's value
//   - an agent's +12 dB stays +12 when it is moved; a lane two people wrote keeps each point's credit
//   - ⌘C and ⌘V paste at the playhead, never onto a hidden lane; the master has lanes too
//   - moving a clip takes the lane under it along, in the same step; with Lanes follow clips off it stays
//   - a control moved while R records opens its lane, and stopping writes the move into it
//   - a finger at a phone's width: a tap adds a point, and a swipe across a dense lane scrolls and edits nothing
// The maths, the ops and the tip's decimals are test/unit/automation-lanes.test.js, lanes.test.js and lanes-tip.test.js.
//   node tools/lanes-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('lanes');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const S = await oneStudio();
const welcomed = () => localStorage.setItem('overdub:welcomed', '1');
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// the studio's lanes, as a hand and a reader of the song need them
function hands(page) {
  const E = (fn, a) => page.evaluate(fn, a);
  const A = {
    E,
    xy: (key, b, v) => E(([k, b_, v_]) => { const a = window.overdub.arranger; return [a.xOf(b_), v_ == null ? a.laneRows().find((r) => r.key === k).mid : a.laneY(k, v_)]; }, [key, b, v]),
    // "t:v t:v" of a lane ('' without one)
    pts: (key) => E((k) => { const [t, a, b] = k.split('/'), o = window.overdub, tr = t === 'master' ? o.store.get().master : o.store.track(t), l = (b ? tr.instrument : tr).auto?.[b || a]; return (l?.points || []).map((p) => `${p.t}:${Math.round(p.v * 10) / 10}`).join(' '); }, key),
    tracks: () => E(() => { const { tracks, master } = window.overdub.store.get(); return JSON.stringify([tracks, master]); }),
    steps: () => E(() => window.overdub.store.history.length),
    last: () => E(() => { const x = window.overdub.store.history.at(-1); return `${x.by}: ${x.label}`; }),
    undo: async () => { await E(() => window.overdub.store.undo()); await frames(page); },
    // (the whole lane, whatever was in it; with `more` a write over its from..to alone)
    write: (track, param, points, by = 'you', more = null) => E(([t, p, pt, b, m]) => { const s = window.overdub.store; s.dispatch([...(!m && s.track(t).auto?.[p] ? [{ type: 'auto.clear', track: t, param: p }] : []), { type: 'auto.write', track: t, param: p, points: pt, ...m }], { by: b, label: 'test lane' }); }, [track, param, points, by, more]).then(() => frames(page)),
    rows: () => E(() => window.overdub.arranger.laneRows().map((r) => r.key).join(' ')),
    // (a press on the same spot within 400 ms of the last is a double-click)
    drag: async ([x0, y0], [x1, y1]) => { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 }); await page.mouse.move(x1, y1, { steps: 3 }); await page.mouse.up(); await frames(page); },
  };
  return A;
}

{
  const { page, context, errors } = await S.fresh('demo', { hasTouch: true, init: welcomed });
  const { E, xy, pts, tracks, steps, last, undo, write, rows, drag } = hands(page);
  const tid = await E(() => {
    const o = window.overdub, t = o.store.get().tracks.find((x) => x.kind === 'instrument' && !x.auto?.gain && x.clips.some((c) => c.length >= 4));
    o.store.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you', label: 'loop off' });
    o.arranger.zoomTo(0, 48); o.ui.state.snap = 1;
    o.ui.select({ track: t.id, clip: null, notes: [] }); o.ui.state.focus = 'arranger'; document.activeElement?.blur?.();
    return t.id;
  });
  const g = `${tid}/gain`, fader = await E((id) => window.overdub.store.track(id).gain, tid);
  const s0 = await tracks(), n0 = await steps();
  await page.keyboard.press('e');
  await frames(page);
  const open = await rows();
  await page.mouse.click(...await xy(g, 8.1, -24));
  await frames(page);
  const made = await E((id) => window.overdub.store.track(id).auto.gain, tid), did = await last(), n1 = await steps();
  await undo();
  const gone = await tracks();
  await E(() => window.overdub.store.redo());
  T.ok(open === g && made.points.length === 2 && made.points[0].t === 0 && near(made.points[0].v, fader, 1e-6) && made.points[1].t === 8 && near(made.points[1].v, -24, 2.5) && made.by === 'you',
    `E opens the track's Level lane; a click at bar 3 adds a point there on the beat, and one at bar 1 with the fader's value (${JSON.stringify(made.points)})`);
  T.ok(n1 === n0 + 1 && /^you: /.test(did) && gone === s0, `in one step by you ("${did}"), and undo takes it all back`);

  // a point, dragged: on the grid, and never past its neighbour
  await write(tid, 'gain', '0:-30 16:-30 32:-30');
  const flat = await tracks();
  await drag(await xy(g, 16, -30), await xy(g, 20.3, -48));
  const d1 = await pts(g);
  await undo();
  const same1 = await tracks() === flat;
  const [x0, y0] = await xy(g, 0, -30);
  await drag([x0 + 1, y0], await xy(g, 24, -30));
  const d2 = await pts(g);
  await undo();
  T.ok(/^0:-30 20:-(4[5-9]|5[01])(\.\d)? 32:-30$/.test(d1) && same1 && d2 === '15:-30 16:-30 32:-30' && await tracks() === flat, `a dragged point lands on the beat (${d1}) and stops a step short of its neighbour (${d2}); one undo each`);

  // Alt bends a segment and straightens it; a double-click deletes a point
  await page.keyboard.down('Alt');
  const [xb, yb] = await xy(g, 8.5, -30);
  await drag([xb, yb], [xb, yb - 14]);
  const bent = await E((id) => window.overdub.store.track(id).auto.gain.points.map((p) => p.c || 0), tid);
  await page.mouse.dblclick(...await xy(g, 4, -30));   // (elsewhere on the segment: a third press where it was bent is a drag)
  await page.keyboard.up('Alt');
  await frames(page);
  const straight = await E((id) => window.overdub.store.track(id).auto.gain.points.map((p) => p.c || 0), tid);
  await page.mouse.dblclick(...await xy(g, 16, -30));
  await frames(page);
  const del = await pts(g);
  T.ok(bent.length === 3 && bent[0] !== 0 && straight.join() === '0,0,0' && del === '0:-30 32:-30', `Alt-drag bends the segment (c ${bent[0]}), Alt-double-click straightens it, and a double-click deletes a point (${del})`);

  // Draw, and a shape over bars
  await page.click(`.ar-lhead[data-lane="${g}"] .ar-ldraw`);
  const s2 = await tracks(), row = await E((k) => { const r = window.overdub.arranger.laneRows().find((x) => x.key === k); return [r.top, r.bottom]; }, g), [xa] = await xy(g, 8), [xz] = await xy(g, 20);
  await page.mouse.move(xa, row[1] - 8);
  await page.mouse.down();
  for (let k = 1; k <= 40; k++) { const f = k / 40; await page.mouse.move(xa + (xz - xa) * f, row[1] - 8 - (row[1] - row[0] - 16) * (f < 0.7 ? f / 0.7 : (1 - f) / 0.3)); }
  await page.mouse.up();
  await frames(page);
  const drawn = await E((id) => window.overdub.store.track(id).auto.gain.points.filter((p) => p.t >= 8 && p.t <= 20), tid), stroke = await last(), n2 = await steps();
  await undo();
  const top = Math.max(...drawn.map((p) => p.v));
  T.ok(drawn.length >= 3 && drawn.length < 14 && top > drawn[0].v + 10 && top > drawn.at(-1).v + 10 && /^you: .*Level/.test(stroke) && await tracks() === s2 && await steps() === n2 - 1, `Draw paints a stroke and thins it (40 moves, ${drawn.length} points), one step ("${stroke}"), exactly undone`);
  await page.click(`.ar-lhead[data-lane="${g}"] .ar-ldraw`);
  const [x8] = await xy(g, 8.2), [x16] = await xy(g, 15.8);
  await drag([x8, row[0] + 6], [x16, row[0] + 6]);
  const sel = await E(() => window.overdub.arranger.laneSel());
  await page.mouse.click((x8 + x16) / 2, row[0] + 6, { button: 'right' });
  await page.locator('.ek-pop .ek-item', { hasText: 'Swell' }).click();
  await frames(page);
  const at = await E(async (id) => { const { valueAt, MIXER } = await import('/app/src/core/automation.js'), l = window.overdub.store.track(id).auto.gain; return [4, 8, 12, 16, 24].map((b) => valueAt(l, b, MIXER.gain)); }, tid);
  T.ok(sel?.key === g && sel.from === 8 && sel.to === 16 && at[2] > at[1] + 3 && at[2] > at[3] + 3 && [0, 1, 4].every((i) => near(at[i], -30, 0.01)), `a drag across empty lane selects bars 3-4, and Swell rises and falls over them alone (${at.map((v) => v.toFixed(1)).join(', ')} dB)`);
  await undo();

  // the keyboard
  await write(tid, 'gain', '0:-30 16:-20 32:-10');
  await E((id) => { window.overdub.arranger.selectLaneRange(id, { param: 'gain' }, 0, 0); document.querySelector('.ar-scroll').focus(); }, tid);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  const up = await pts(g);
  await page.keyboard.press('Delete');
  await frames(page);
  T.ok(/^0:-30 16:-1\d(\.\d)? 32:-10$/.test(up) && await pts(g) === '0:-30 32:-10', `→ picks the next point, ↑ raises it (${up}), Delete removes it`);

  // more than the lane draws, and whose points they are
  await write(tid, 'gain', '0:-6 8:12 16:12 24:-6', 'claude');
  await drag(await xy(g, 16, 12).then(([x, y]) => [x, y + 1]), await xy(g, 18, 12).then(([x, y]) => [x, y + 1]));
  const hot = await pts(g);
  await write(tid, 'gain', '0:-30 16:-30');
  await write(tid, 'gain', '32:-30 48:-60', 'claude', { from: 32, to: 48 });
  const credit = await E((id) => { const l = window.overdub.store.track(id).auto.gain; return l.points.map((p) => `${p.t}:${p.by || l.by}`).join(' ') + ' | ' + document.querySelector(`.ar-lhead[data-lane="${id}/gain"] .ar-lby`)?.textContent; }, tid);
  T.ok(hot === '0:-6 8:12 18:12 24:-6', `the agent's +12 dB point dragged sideways stays +12 (${hot})`);
  T.ok(/0:you 16:you .*48:claude \| .*you and Claude/.test(credit), `a lane you and the agent both wrote keeps each point's credit (${credit})`);

  // copy and paste: at the playhead, and never onto a lane that is hidden
  await write(tid, 'gain', '0:-30 4:-6 8:-24 16:-30');
  const other = await E((id) => window.overdub.store.get().tracks.find((t) => t.id !== id && !t.auto?.gain && t.kind === 'instrument').id, tid);
  await E((id) => { const o = window.overdub; o.arranger.selectLaneRange(id, { param: 'gain' }, 0, 8); o.ui.state.focus = 'arranger'; document.querySelector('.ar-scroll').focus(); }, tid);
  await page.keyboard.press(`${MOD}+c`);
  await E(() => window.overdub.engine.seek(40));
  const n3 = await steps();
  await page.keyboard.press(`${MOD}+v`);
  await frames(page);
  const pasted = await pts(g), n4 = await steps();
  await undo();
  const kept = await pts(g);
  await E(([a, b]) => { const o = window.overdub; o.arranger.selectLaneRange(a, { param: 'gain' }, 4, 4); o.arranger.toggleLanes(a, false); o.arranger.toggleLanes(b, true); o.engine.seek(64); o.ui.state.focus = 'arranger'; document.querySelector('.ar-scroll').focus(); }, [tid, other]);
  await page.keyboard.press(`${MOD}+v`);
  await frames(page);
  const elsewhere = await pts(`${other}/gain`);
  T.ok(/40:-30 44:-6 48:-24/.test(pasted) && n4 === n3 + 1 && kept === '0:-30 4:-6 8:-24 16:-30', `⌘C and ⌘V paste the selected points at the playhead (${pasted}), one step`);
  T.ok(await pts(g) === kept && /64:-30 68:-6 72:-24/.test(elsewhere), `with that lane hidden, ⌘V leaves it alone and pastes on the one showing (${elsewhere})`);
  await undo();
  await E((id) => { const o = window.overdub; o.arranger.toggleLanes(id, false); o.engine.seek(8); return o.arranger.showLane(id, { param: 'gain' }); }, other);
  await frames(page);
  await page.focus(`.ar-lhead[data-lane="${other}/gain"] .ar-lname`);
  await page.keyboard.press('Enter');
  const first = await pts(`${other}/gain`), knob = await E((id) => Math.round(window.overdub.store.track(id).gain * 10) / 10, other);
  await undo();

  // an instrument param's lane (a knob's Automate), Clear, and the master's
  const p = await E((id) => { const o = window.overdub, q = o.devices.getDevice(o.store.track(id).instrument.device).params.find((x) => !x.opts && x.auto !== false && !(x.step > 0)); return { key: q.key, row: o.arranger.showLane(id, { insert: 'instrument', param: q.key })?.key, no: o.arranger.showLane(id, { insert: 'instrument', param: 'no_such' }), min: q.min, max: q.max }; }, tid);
  await frames(page);
  const [xi] = await xy(p.row, 12), ri = await E((k) => window.overdub.arranger.laneRows().find((r) => r.key === k).top, p.row);
  await page.mouse.click(xi, ri + 8);
  await frames(page);
  const own = await pts(p.row), sI = await tracks();
  await E(() => window.overdub.engine.seek(12));
  await page.mouse.click((await xy(p.row, 20))[0], ri + 20, { button: 'right' });
  await page.locator('.ek-pop .ek-item', { hasText: 'Clear' }).click();
  await frames(page);
  const cleared = await pts(p.row), left = await E(([id, k]) => window.overdub.store.track(id).instrument.params[k], [tid, p.key]);
  await undo();
  T.ok(first === `8:${knob}` && p.row === `${tid}/instrument/${p.key}` && p.no === null && own.split(' ').length === 2 && /12:/.test(own), `Enter on an empty lane's name starts it at the playhead with the knob's value (${first}); showLane opens an instrument param's lane, and a click writes it (${p.key}: ${own})`);
  T.ok(cleared === '' && near(left, +own.split('12:')[1], 0.06) && left > (p.min + p.max) / 2 && await tracks() === sI, `Clear takes the lane off and leaves the knob at its value at the playhead (${left}); undo brings it back`);
  await E(() => { const o = window.overdub; o.arranger.showLane('master', { param: 'gain' }); });
  await frames(page);
  await E(() => { const sc = document.querySelector('.ar-scroll'), r = window.overdub.arranger.laneRows().find((x) => x.key === 'master/gain'); sc.scrollTop += Math.max(0, r.bottom - sc.getBoundingClientRect().bottom + 20); });
  await frames(page);
  await page.mouse.click(...await xy('master/gain', 8, -40));
  await frames(page);
  const ml = await pts('master/gain');
  T.ok(/ 8:-(3[7-9]|4[0-3])/.test(ml), `a click on the master's Level lane writes the master fader's lane (${ml})`);
  await undo();
  await E(() => { window.overdub.arranger.toggleLanes('master', false); document.querySelector('.ar-scroll').scrollTop = 0; });

  // a clip takes the lane under it along
  const mv = await E((id) => { const o = window.overdub, c = o.store.track(id).clips.filter((x) => x.length >= 4).sort((a, b) => a.start - b.start)[0]; return { id: c.id, start: c.start, end: c.start + c.length }; }, tid);
  await write(tid, 'gain', `${mv.start + 1}:-30 ${mv.end - 1}:-6`);
  const s5 = await tracks(), n5 = await steps();
  const move = async () => { const [a, b, y] = await E(([t, s]) => { const r = window.overdub.arranger; return [r.xOf(s + 2), r.xOf(s + 18), r.yOf(t) + 6]; }, [tid, mv.start]); await drag([a, y], [b, y]); return [await E((c) => window.overdub.store.findClip(c).clip.start, mv.id), await pts(g)]; };
  const went = await move(), n6 = await steps();
  await undo();
  const same5 = await tracks() === s5;
  await E(() => window.overdub.arranger.lanesFollow(false));
  const alone = await move();
  await undo();
  await E(() => window.overdub.arranger.lanesFollow(true));
  T.ok(went[0] === mv.start + 16 && went[1].includes(`${mv.start + 17}:-30`) && went[1].includes(`${mv.end + 15}:-6`) && n6 === n5 + 1 && same5, `moving a clip takes the lane under it along (${went.join('; ')}), one step, and undo brings both back`);
  T.ok(alone[0] === mv.start + 16 && alone[1] === `${mv.start + 1}:-30 ${mv.end - 1}:-6`, `with Lanes follow clips off, the clip moves and the lane stays (${alone[1]})`);

  // a control moved while R records
  const rolling = await E(async (id) => {
    const o = window.overdub;
    await o.engine.start();
    o.input.recorder.setCountIn(0);
    o.ui.select({ track: id, clip: null, notes: [] });
    o.transport.marker.set(4); o.engine.seek(4); o.transport.record();
    const until = async (f) => { for (const t0 = performance.now(); !f() && performance.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 20)); };
    await until(() => o.input.recorder.state === 'rec');
    const state = o.input.recorder.state, hidden = !o.arranger.laneRows().some((r) => r.key === `${id}/pan`), from = o.engine.beat;
    for (let i = 0; i < 12; i++) { o.store.dispatch({ type: 'track.set', track: id, patch: { pan: Math.round(Math.sin(i / 3) * 80) / 100 } }, { by: 'you', coalesce: `track:${id}:pan` }); await new Promise((r) => setTimeout(r, 50)); }
    const shown = o.arranger.laneRows().some((r) => r.key === `${id}/pan`), to = o.engine.beat;
    o.transport.record();
    await until(() => o.input.recorder.state === 'idle' && o.store.track(id).auto?.pan);
    o.engine.stop();
    const l = o.store.track(id).auto?.pan?.points || [];
    return { state, hidden, shown, from, to, n: l.length, max: Math.max(...l.map((q) => q.v)), at: l.find((q) => q.v > 0.7)?.t };
  }, tid);
  T.ok(rolling.state === 'rec' && rolling.hidden && rolling.shown && rolling.n > 2 && near(rolling.max, 0.8, 0.05) && rolling.at > rolling.from - 0.3 && rolling.at < rolling.to + 0.3, `a control moved while R records opens its lane, and stopping writes the move where it was made (${rolling.n} points, ${rolling.max} at beat ${rolling.at?.toFixed(2)})`);

  /* ---------------- a finger, at a phone's width */
  const cdp = await context.newCDPSession(page), touch = (type, at_) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at_ ? [{ x: at_[0], y: at_[1], radiusX: 4, radiusY: 4, force: 1, id: 1 }] : [] });
  await S.reset(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const pid = await E(() => { const o = window.overdub, t = o.store.get().tracks[0]; o.arranger.zoomTo(0, 16); o.arranger.showLane(t.id, { param: 'gain' }); return t.id; }), pg = `${pid}/gain`;
  await frames(page, 4);
  await touch('touchStart', await xy(pg, 4.1, -20));
  await touch('touchEnd');
  await page.waitForFunction((id) => window.overdub.store.track(id).auto?.gain, pid, { timeout: 5000 }).catch(() => {});
  const tap = await pts(pg);
  await write(pid, 'gain', Array.from({ length: 33 }, (_, b) => `${b}:${(-6 + 4 * Math.sin(b)).toFixed(2)}`).join(' '));
  const dense = await pts(pg), n7 = await steps(), [xs, ys] = await xy(pg, 2);
  await touch('touchStart', [xs, ys]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [xs, ys - 15 * k]); await frames(page, 1); }
  await touch('touchEnd');
  await frames(page);
  const top_ = await E(() => document.querySelector('.ar-scroll').scrollTop);
  T.ok(/^0:\S+ 4:\S+$/.test(tap), `a finger at 390 px: a tap on the lane adds a point at bar 2 (${tap})`);
  T.ok(top_ > 20 && await pts(pg) === dense && await steps() === n7, `a finger at 390 px: a swipe across a dense lane scrolls the arranger (${top_} px) and edits nothing`);
  const bad = pageErrors(errors).filter((e) => !/net::ERR/.test(e));
  T.ok(!bad.length, `no page errors (${bad.slice(0, 3).join(' | ')})`);
}
await S.close();
T.done();
