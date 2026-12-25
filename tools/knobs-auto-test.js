// Knobs and faders on lanes [ui-mix] (docs/research/AUTOMATION.md 3.6): app/src/ui/faces.js, rack.js, mixer.js and the
// top bar's "Back to the lanes" (transport.js), with real pointers in one studio, on a song with three lanes. The lanes'
// own arithmetic (travel, reading, ramps) is test/unit/automation.test.js and automation-lanes.test.js. Here:
//   - a knob, the fader and the pan sit at their lane's value, say "auto", and move with the song while it plays
//   - turning one holds its lane in one undo step; it says "held", a toast says so, the top bar counts it, and the hold
//     is in the song; undo, the word "held" and the top bar each give the lane back
//   - right-click, the menu key and a long press open the menu; Automate opens the lane by its address
//   - a finger that drags at once turns nothing (it scrolls what the knob sits in); held still first, it turns the knob
//   node tools/knobs-auto-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('knobs-auto');
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const S = await oneStudio();
try {
  const { page, errors } = await S.fresh('demo');
  page.setDefaultTimeout(10000);
  const E = (fn, a) => page.evaluate(fn, a);
  const until = (fn, a) => page.waitForFunction(fn, a, { timeout: 5000 }).then(() => true, () => false);
  const setup = await E(async () => {
    document.querySelector('.ar-welcome-x')?.click();
    const o = window.overdub, st = o.store;
    st.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you' });
    const t = st.get().tracks.find((x) => x.kind === 'instrument' && x.instrument);
    const fx = st.dispatch({ type: 'insert.add', track: t.id, insert: { device: 'core.filter', params: { cutoff: 1000 } } }, { by: 'you' }).created.insert;
    const w = st.dispatch([
      { type: 'auto.write', track: t.id, insert: fx, param: 'cutoff', points: '0:200 16:8000' },
      { type: 'auto.write', track: t.id, param: 'gain', points: '0:-30 16:0' },
      { type: 'auto.write', track: t.id, param: 'pan', points: '0:-1 16:1' },
    ], { by: 'claude', label: 'lanes' });
    o.ui.select({ track: t.id, insert: null });
    o.ui.show('rack');
    o.transport.marker.set(8);
    const core = await import('/app/src/core/automation.js');
    const orig = o.arranger.showLane;
    window.shown$ = [];
    o.arranger.showLane = (a, b) => { const r = orig(a, b); window.shown$.push([(b && typeof b === 'object' ? b : a).insert || null, r?.param]); return r; };
    const track = () => st.get().tracks.find((x) => x.id === t.id), ins = () => track().inserts.find((x) => x.id === fx);
    // everything these checks look at: the knob, the fader, the pan, their lanes, the top bar and History
    window.look$ = () => {
      const kn = document.querySelector(`.rk-card[data-insert="${fx}"] .kn[data-key="cutoff"]`), dial = kn?.querySelector('.kn-dial'), el = document.querySelector(`.mx-strip[data-track="${t.id}"]`), mark = (e) => (e && !e.hidden ? e.dataset.mark : null), tr = track(), h = st.history;
      return {
        knob: +dial?.getAttribute('aria-valuenow'), says: dial?.getAttribute('aria-valuetext') || '', mark: mark(kn?.querySelector('.ewf-am')), stored: ins().params.cutoff,
        fader: +el?.querySelector('.mx-thumb').getAttribute('aria-valuenow'), faderMark: mark(el?.querySelector('.mx-dbrow .mx-am')), pan: +el?.querySelector('.mx-pan .mk').getAttribute('aria-valuenow'), panMark: mark(el?.querySelector('.mx-am-pan')),
        want: core.valueAt(tr.auto.gain, 8, core.MIXER.gain), wantPan: core.valueAt(tr.auto.pan, 8, core.MIXER.pan), off: [ins().auto.cutoff, tr.auto.gain, tr.auto.pan].map((l) => +!!l.off).join(''),
        bar: document.querySelector('.tp-g-held')?.hidden === false ? document.querySelector('.tp-held').getAttribute('aria-label') : null, n: h.length, ops: [...new Set(h.at(-1).ops.map((x) => x.type))].sort().join(), menu: [...document.querySelectorAll('.ew-automenu .ek-item')].map((b) => b.textContent),
      };
    };
    return { ok: w.ok, track: t.id, fx };
  });
  const { track: tid, fx } = setup;
  const look = async () => { await frames(page); return E(() => window.look$()); };
  const DIAL = `.rk-card[data-insert="${fx}"] .kn[data-key="cutoff"] .kn-dial`, PAN = `.mx-strip[data-track="${tid}"] .mx-pan .mk`, FADER = `.mx-strip[data-track="${tid}"] .mx-thumb`;
  const drag = async (sel, dy) => {
    const b = await page.locator(sel).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (dy) await page.mouse.move(x, y + dy, { steps: 6 });
    await page.mouse.up();
    return look();
  };
  await page.waitForSelector(DIAL);

  /* ---- a knob on its lane */
  const mid = Math.sqrt(200 * 8000);   // halfway along a log knob from 200 Hz to 8 kHz
  const a = await look();
  T.ok(setup.ok && near(a.knob, mid, mid / 100) && a.mark === 'auto' && /follows its lane/.test(a.says) && a.stored === 1000, `stopped at bar 3, Cutoff sits halfway along its lane's log travel, not on its stored 1000 Hz, and says "auto" (${a.knob} Hz, "${a.says}")`);
  const held = await drag(DIAL, -32);
  const toast = await E(() => [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent).join(' | '));
  T.ok(held.n === a.n + 1 && held.ops === 'auto.set,insert.set' && held.off === '100' && held.stored > mid * 1.05 && held.mark === 'held' && held.bar === 'Back to the lanes (1 held)' && /Cutoff is held at .+\. Its lane is off until you bring it back\./.test(toast),
    `turning it starts from the lane's value and holds the lane, one undo step, said on the knob, in the top bar and in a toast (${held.knob} Hz, ${held.ops}, "${held.bar}")`);
  await E(() => window.overdub.store.undo());
  const un = await look();
  await E(() => window.overdub.store.redo());
  const re = await look();
  await page.click(`.rk-card[data-insert="${fx}"] .kn[data-key="cutoff"] .ewf-am`);
  const back = await look();
  T.ok(un.off === '000' && un.stored === 1000 && un.mark === 'auto' && near(un.knob, mid, mid / 100) && !un.bar && re.off === '100' && back.off === '000' && back.mark === 'auto', `one undo gives back the lane and the stored value; redo holds it again; a click on "held" lets the lane play (${[un.off, re.off, back.off]})`);

  /* ---- its menu */
  await page.click(DIAL, { button: 'right' });
  const m1 = await look();
  await page.locator('.ew-automenu .ek-item').first().click();
  await page.focus(DIAL);
  await page.keyboard.press('Shift+F10');
  const m2 = await look();
  await page.keyboard.press('Escape');
  const opened = await E(() => window.shown$.splice(0));
  T.ok(/^Automate/.test(m1.menu[0]) && m1.menu.some((x) => x.startsWith('Hold it here')) && m2.menu.join() === m1.menu.join() && JSON.stringify(opened) === JSON.stringify([[fx, 'cutoff']]) && m2.n === back.n, `right-click and Shift+F10 open its menu, and Automate opens the Cutoff lane (${m1.menu.join(' / ')})`);

  /* ---- a finger */
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const box = await page.locator(DIAL).boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const touch = (type, dy = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx, y: cy + dy }] });
  const slide = async () => { for (let i = 1; i <= 10; i++) { await touch('touchMove', -i * 5); await frames(page, 1); } await touch('touchEnd'); return look(); };
  await touch('touchStart');
  const press = await until(() => document.querySelector('.ew-automenu'));
  await touch('touchEnd');
  const lp = await look();
  await page.keyboard.press('Escape');
  await touch('touchStart');
  const swipe = await slide();
  await touch('touchStart');
  await page.waitForTimeout(450);   // (the hold that picks a knob up is a length of time: ui/touch.js)
  const turned = await slide();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  T.ok(press && /^Automate/.test(lp.menu[0]) && lp.n === back.n && swipe.n === back.n && swipe.off === '000' && turned.off === '100' && turned.n === back.n + 1, `a long press opens the menu and turns nothing, a finger that drags at once turns nothing, one held still first turns the knob (${[lp.n, swipe.n, turned.n]} steps)`);
  await E(() => window.overdub.store.undo());

  /* ---- the mixer */
  await E(() => window.overdub.ui.show('mixer'));
  const m = await look();
  T.ok(near(m.fader, m.want, 1e-6) && near(m.pan, m.wantPan, 1e-6) && m.faderMark === 'auto' && m.panMark === 'auto', `the fader and the pan sit on their lanes and say "auto" (${m.fader.toFixed(2)} dB, ${m.pan})`);
  const still = await drag(PAN, 0);
  const f = await drag(FADER, 18);
  const p = await drag(PAN, -20);
  T.ok(still.n === m.n && f.n === m.n + 1 && f.ops === 'auto.set,track.set' && f.off === '010' && f.fader < m.fader && f.faderMark === 'held' && p.off === '011' && p.panMark === 'held' && p.bar === 'Back to the lanes (2 held)',
    `pulling the fader and turning the pan hold their lanes, a step each; a click that turns nothing holds nothing (${f.fader} dB, "${p.bar}")`);
  await page.click('.tp-held');
  const both = await look();
  T.ok(both.off === '000' && both.n === p.n + 1 && !both.bar && both.faderMark === 'auto' && near(both.fader, both.want, 1e-6) && near(both.pan, both.wantPan, 1e-6), 'the top bar gives both back in one step and goes away');
  await page.locator(`.mx-strip[data-track="${tid}"] .mx-groove`).click({ button: 'right', force: true });
  await page.locator('.ew-automenu .ek-item').first().click();
  await page.click(PAN, { button: 'right' });
  await page.locator('.ew-automenu .ek-item').first().click();
  const lanes = await E(() => window.shown$.splice(0));
  T.ok(JSON.stringify(lanes) === '[[null,"gain"],[null,"pan"]]' && (await look()).n === both.n, `right-click on the fader and the pan: Automate opens their lanes, and nothing moves (${JSON.stringify(lanes)})`);

  /* ---- a master lane has no row in the arranger: its menu clears it */
  const n0 = await E(() => { const o = window.overdub; o.store.dispatch({ type: 'auto.write', track: 'master', param: 'gain', points: '0:-6 16:-1' }, { by: 'claude' }); o.transport.marker.set(0); return o.store.history.length; });
  await frames(page);
  await page.locator('.mx-strip[data-track="master"] .mx-groove').click({ button: 'right', force: true });
  await page.locator('.ew-automenu .ek-item', { hasText: 'Clear its lane' }).click();
  const master = await E(() => { const st = window.overdub.store, look = () => [!!st.get().master.auto?.gain, st.get().master.gain, st.history.length]; const a = look(); st.undo(); return [a, look()[0]]; });
  T.ok(!master[0][0] && near(master[0][1], -6, 1e-6) && master[0][2] === n0 + 1 && master[1], `Clear its lane on the master fader keeps the value at the marker, one step, and undo brings the lane back (${JSON.stringify(master)})`);
  // the lanes' own menu, wired: its arithmetic is automation-lanes.test.js
  const ramp = await E(async ([tid, fx]) => {
    const o = window.overdub, st = o.store, shape = (points) => { st.dispatch({ type: 'auto.write', track: tid, insert: fx, param: 'cutoff', points, from: 0, to: 64 }, { by: 'you' }); const n = st.history.length; o.arranger.laneShape(tid, { insert: fx, param: 'cutoff' }, 'ramp-up', 8, 12); return st.history.length - n; };
    const r = [shape('0:2000 8:30 16:30'), shape('0:2000 8:253 12:18000 32:18000')];
    return { r, said: [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent).join(' | ') };
  }, [tid, fx]);
  T.ok(ramp.r.join() === '1,0' && /Cutoff already ramps up over bar 3.*Nothing changed\./.test(ramp.said), `a lane's Ramp up is one step, and says so when there's nothing to do (${ramp.r})`);

  /* ---- playing, they ride their lanes */
  const at0 = await E(async (id) => {
    const o = window.overdub, st = o.store;
    for (const x of [{ insert: id[1], param: 'cutoff', points: '0:200 16:8000' }]) st.dispatch({ type: 'auto.write', track: id[0], ...x, from: 0, to: 64 }, { by: 'you' });
    await o.engine.play(0);
    return window.look$();
  }, [tid, fx]);
  const rides = await until(([k, g]) => { const l = window.look$(); return l.fader > g + 0.5 && (!l.knob || l.knob >= k); }, [at0.knob, -30]);
  await E(() => window.overdub.ui.show('rack'));
  const k1 = (await look()).knob;
  const turns = await until((k) => window.look$().knob > k * 1.02, k1);
  await E(() => window.overdub.engine.stop());
  T.ok(rides && turns, `playing, the fader and the knob ride their lanes (${rides}, ${turns})`);
  const errs = pageErrors(errors).filter((e) => !/net::ERR/.test(e));
  T.ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  T.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
