// Slide Rule (core.eq8), the eight-band EQ you drag over a live spectrum: its window (app/src/ui/editors/eq8.js) in one
// browser. The kernel, bit-exact at its defaults, its measured response, solo, clicks, auto gain and the banded plan agents' adjust uses are
// test/unit/eq-slide-rule.test.js; here is what needs a browser:
//   - from the rack's Open: a double-click adds a band where it lands; a node's drag is one undo step by you, undone
//     exactly; Alt-drag turns its Q and nothing else; the menu changes its shape; the arrows move it; Delete frees it
//   - solo is held on the playing device and never in the song, and is let go when it is turned off or the window closes
//   - an agent's change moves the node; the agent's adjust uses the Slide Rule already there; two fingers turn a Q
//   node tools/eq-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('eq');
const S = await oneStudio();
const { page, errors } = await S.fresh('demo', { hasTouch: true, init: () => localStorage.setItem('overdub:welcomed', '1') });
page.setDefaultTimeout(15000);
const E = (fn, a) => page.evaluate(fn, a);

const at = await E(() => {
  const a = window.overdub, t = a.store.get().tracks.find((x) => x.kind === 'instrument' && !x.inserts.length), r = a.store.dispatch({ type: 'insert.add', track: t.id, insert: { device: 'core.eq8' }, ref: 'q' }, { by: 'you', label: 'an EQ' });
  a.ui.select({ track: t.id, clip: null, insert: r.created.q }); a.ui.show('rack');
  return { track: t.id, fx: r.created.q };
});
await page.click(`[data-panel="rack"] .rk-card[data-insert="${at.fx}"] .rk-open`);
await page.waitForSelector('.pw[data-editor="eq8"] .eq8-plot');
await frames(page, 4);
// the band's params as the device plays them (the defaults under what the song holds)
const P = () => E(({ track, fx }) => { const d = window.overdub.devices; return d.paramValues(d.getDevice('core.eq8'), window.overdub.store.insert(track, fx).params); }, at);
const steps = () => E(() => window.overdub.store.history.length);
const node = (n) => E((k) => { const r = document.querySelector(`.eq8-node[data-band="${k}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, n);
const drag = async (n, dx, dy, alt = false) => { const c = await node(n); if (alt) await page.keyboard.down('Alt'); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + dx, c.y + dy, { steps: 8 }); await page.mouse.up(); if (alt) await page.keyboard.up('Alt'); await frames(page); };

/* ------------------------------------------------------------------ bands under a hand */
const n0 = await steps(), spot = await E(() => document.querySelector('.eq8').eq8Map.xy(1200, 6));
await page.mouse.dblclick(spot.x, spot.y);
await frames(page);
const p0 = await P(), added = await E(() => [...document.querySelectorAll('.eq8-node')].filter((n) => !n.hidden).map((n) => n.dataset.band).join());
T.ok(added === '5' && p0.b5_on === 1 && p0.b5_type === 0 && Math.abs(Math.log2(p0.b5_freq / 1200)) < 0.03 && Math.abs(p0.b5_gain - 6) < 0.3 && await steps() === n0 + 1, `a double-click at 1.2 kHz, +6 dB puts a bell there, one step (band ${added}: ${p0.b5_freq} Hz, ${p0.b5_gain} dB)`);
await drag(5, 120, -60);
const p1 = await P(), d1 = await steps() - n0, by = await E(() => window.overdub.store.history.at(-1).by);
await E(() => window.overdub.store.undo());
await frames(page);
const back = JSON.stringify(await P()) === JSON.stringify(p0);
await drag(5, 0, -60, true);
const p2 = await P();
T.ok(p1.b5_freq > p0.b5_freq * 1.5 && p1.b5_gain > p0.b5_gain + 2 && d1 === 2 && by === 'you' && back, `a node dragged right and up raises its frequency and gain (${p1.b5_freq} Hz, ${p1.b5_gain} dB) in one step by you, undone exactly`);
T.ok(p2.b5_q > p0.b5_q * 1.5 && Math.abs(p2.b5_freq / p0.b5_freq - 1) < 0.01 && p2.b5_gain === p0.b5_gain, `Alt-drag up narrows it and leaves its frequency and gain (Q ${p0.b5_q} -> ${p2.b5_q})`);
await E(({ track, fx }) => window.overdub.store.dispatch({ type: 'insert.set', track, insert: fx, patch: { params: { b3_on: 1, b3_gain: -4, b3_q: 2 } } }, { by: 'you', label: 'band 3' }), at);
await frames(page);
const menu = async (sel) => { const c = await node(3); await page.mouse.click(c.x, c.y, { button: 'right' }); await page.click(`.eq8-menu ${sel}`); await frames(page); };
const n1 = await steps();
await menu('[data-shape="notch"]');
const notch = [(await P()).b3_type, await steps() - n1].join();
await menu('[data-shape="bell"]');
await E(() => document.querySelector('.eq8-node[data-band="3"]').focus());
const k0 = await P();
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowUp');
const k1 = await P();
T.ok(notch === '9,1' && Math.abs(Math.log2(k1.b3_freq / k0.b3_freq) - 1 / 12) < 0.01 && Math.abs(k1.b3_gain - k0.b3_gain - 0.5) < 1e-6, `Notch from the node's menu is one step (type ${notch}); → moves it a semitone, ↑ half a dB (${k1.b3_freq} Hz, ${k1.b3_gain} dB)`);

/* ------------------------------------------------------------------ solo: the playing device's, never the song's */
const live = await E(async ({ track, fx }) => {
  const a = window.overdub;
  await a.engine.start();
  for (const t0 = performance.now(); performance.now() - t0 < 5000 && !a.engine.instance(track, fx);) await new Promise((r) => setTimeout(r, 20));
  const inst = a.engine.instance(track, fx);
  if (!inst) return false;
  window.__solo = [];
  const auto = inst.auto.bind(inst), clear = inst.autoClear.bind(inst);
  inst.auto = (g) => { window.__solo.push(`${g.key} ${g.b * 8}`); return auto(g); };
  inst.autoClear = (k, t, rel) => { window.__solo.push(`${k} let go ${rel}`); return clear(k, t, rel); };
  return true;
}, at);
const heard = () => E(() => window.__solo.splice(0).join(', ')), before = JSON.stringify(await P());
await menu('[data-act="solo"]');
const on = await heard(), same = JSON.stringify(await P()) === before;
await menu('[data-act="solo"]');
const off = await heard();
await menu('[data-act="solo"]');
await heard();
await E(() => window.overdub.plugin.close());
await frames(page);
const closed = await heard();
T.ok(live && /^solo 3\b/.test(on) && same, `Solo holds the playing device on band 3 (${on}) and the song is untouched`);
T.ok(/solo let go true/.test(off) && /solo let go true/.test(closed), `it is let go when it is turned off (${off}) and when the window closes (${closed})`);

/* ------------------------------------------------------------------ the agent, a finger, and Delete */
await E(({ track, fx }) => window.overdub.plugin.open({ track, slot: fx }), at);
await page.waitForSelector('.pw[data-editor="eq8"] .eq8-plot');
await frames(page, 4);
const was = await node(3);
await E(({ track, fx }) => window.overdub.store.dispatch({ type: 'insert.set', track, insert: fx, patch: { params: { b3_freq: 2400, b3_gain: 3 } } }, { by: 'claude', label: 'presence' }), at);
await frames(page, 3);
const is = await node(3), said = await E(() => document.querySelector('.eq8-node[data-band="3"]').getAttribute('aria-label'));
T.ok(is.x > was.x + 50 && is.y < was.y - 20 && said === 'Band 3, bell, 2.4 kHz, plus 3 dB', `an agent's change moves the node and its words ("${said}")`);
const q0 = (await P()).b3_q, cdp = await page.context().newCDPSession(page);
const touch = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: dx == null ? [] : [{ x: is.x, y: is.y, id: 1 }, { x: is.x + dx, y: is.y, id: 2 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: is.x, y: is.y, id: 1 }] });
await touch('touchStart', 40);
for (const dx of [60, 80, 100, 120, 140]) await touch('touchMove', dx);
await touch('touchEnd');
await frames(page);
const q1 = (await P()).b3_q;
await E(() => document.querySelector('.eq8-node[data-band="5"]').focus());
await page.keyboard.press('Delete');
await frames(page);
const gone = [(await P()).b5_on, await E(() => document.querySelector('.eq8-node[data-band="5"]').hidden)].join();
T.ok(q1 < q0 / 1.5 && gone === '0,true', `two fingers spreading on a node widen it (Q ${q0} -> ${q1}); Delete frees a band`);
const adj = await E(async ({ track }) => {
  const a = window.overdub, r = await a.tools.run('adjust', { axis: 'mud', direction: 'less', amount: 'a_bit', target: { track }, bars: [1, 2] }, { by: 'claude' }), l = a.store.track(track).inserts, p = l[0].params;
  const n = [1, 2, 3, 4, 5, 6, 7, 8].find((k) => p[`b${k}_on`] === 1 && Math.abs((p[`b${k}_freq`] ?? 0) - 300) < 1 && p[`b${k}_gain`] < 0);
  return { n, chain: l.map((x) => x.device).join(), r: JSON.stringify(r).slice(0, 300) };
}, at);
T.ok(adj.n && adj.chain === 'core.eq8', `the agent's "less mud" cuts 300 Hz on a free band of the Slide Rule that is there (band ${adj.n}; ${adj.chain})${adj.n ? '' : ': ' + adj.r}`);
const bad = pageErrors(errors).filter((e) => !/net::ERR|AudioContext/.test(e));
T.ok(!bad.length, `no page errors${bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''}`);
await S.close();
T.done();
