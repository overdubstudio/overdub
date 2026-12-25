// Studio A's window (ui/editors/drumroom.js), the drawn kit you play, in one browser:
//   - it opens with a control for every param; a click on each of the 16 pieces plays its note on the track and lets it
//     go; where you hit picks the stroke (rim, edge, bell, pedal), Alt the other one (side stick, chokes), lower is
//     louder; the word under a piece plays it too
//   - a drag up opens the hats and letting go closes them; holding the Roll key holds the roll, and no note is left on
//   - the song lights what it plays and nothing else; an agent's change flashes the piece it moved
//   - a knob drag and a kit picked are one undo step each by you; the keyboard plays the pieces, Space the song
//   - a Studio A clip's Beat rows say what Studio A plays, a Gobo clip's what Gobo plays; get_device has the map
//   - at a phone's width a finger's tap plays, a cymbal held down is choked
// (The drawing's layout, the kernel's sizes and the note names are test/unit/drumroom-source.test.js.)
//   node tools/drumroom-ui-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('drumroom-ui');
const S = await oneStudio();
const init = () => localStorage.setItem('overdub:welcomed', '1');
const quiet = (errs) => pageErrors(errs).filter((e) => !/net::ERR|AudioContext|getUserMedia/.test(e));
const { page, context, errors } = await S.fresh('demo', { hasTouch: true, init });
page.setDefaultTimeout(15000);
const E = (fn, a) => page.evaluate(fn, a);
// a Studio A track with a beat (kick, hat, snare, crash) and a Gobo track, Studio A's window open, every live note kept
const made = await page.evaluate(() => {
  const a = window.overdub, beat = [[36, 0], [42, 0.5], [38, 1], [42, 1.5], [36, 2], [49, 2.5], [38, 3], [40, 3.5]].map(([p, t]) => ({ p, t, d: 0.25, v: 0.9 }));
  const track = (ref, name, device, notes) => [{ type: 'track.add', ref, track: { name, kind: 'instrument', instrument: { device, params: {} } } }, { type: 'clip.add', track: `$${ref}`, ref: `${ref}c`, clip: { start: 0, length: 4, name, notes } }];
  const r = a.store.dispatch([...track('kit', 'Kit A', 'core.drumroom', beat), ...track('gobo', 'Gobo', 'core.drums', [{ p: 40, t: 0, d: 0.25, v: 0.8 }, { p: 52, t: 1, d: 0.25, v: 0.8 }])], { by: 'you', label: 'kits' });
  window.__n = [];
  const on = a.engine.liveNoteOn, off = a.engine.liveNoteOff;
  a.engine.liveNoteOn = (t, p, v) => { window.__n.push([p, t, +(+v).toFixed(3)]); return on.call(a.engine, t, p, v); };
  a.engine.liveNoteOff = (t, p) => { window.__n.push([-p, t]); return off.call(a.engine, t, p); };
  a.plugin.open({ track: r.created.kit, slot: 'instrument' });
  return r.created;
});
await page.waitForSelector('.pw[data-editor="drumroom"] .dr-stage canvas');
await frames(page, 4);
const notes = () => E(() => window.__n.splice(0));
const steps = () => E(() => window.overdub.store.history.length);

const every = await E(() => window.overdub.devices.getDevice('core.drumroom').params.filter((p) => !document.querySelector(`.pw-body .pk-ctl[data-key="${p.key}"]`)).map((p) => p.key).join());
T.ok(!every && await E(() => document.querySelectorAll('.pw .dr-pc').length) === 16, `Studio A opens in its own window: 16 pieces and a control for every param${every ? ' but ' + every : ''}`);

/* ------------------------------------------------------------------ the song lights what it plays */
const lit = await E(async () => {
  const a = window.overdub, d = a.drumroom, ps = ['kick', 'snare', 'hat', 'crash1', 'china', 'tom1'], max = {}, tick = () => new Promise((r) => setTimeout(r, 20));
  await a.engine.start();
  a.engine.play(0);
  for (const t0 = performance.now(); performance.now() - t0 < 10000 && !(a.engine.beat > 4);) { for (const k of ps) max[k] = Math.max(max[k] || 0, d.lit(k)); await tick(); }
  a.engine.stop();
  return max;
});
T.ok(['kick', 'snare', 'hat', 'crash1'].every((k) => lit[k] > 0.5) && lit.china === 0 && lit.tom1 === 0, `the song lights the pieces it plays and nothing else (${Object.entries(lit).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')})`);

/* ------------------------------------------------------------------ where you hit */
const hit = async (piece, o = {}, alt = false) => {
  const p = await E(([x, z]) => window.overdub.drumroom.point(x, z), [piece, o]);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.click(p.x, p.y);
  if (alt) await page.keyboard.up('Alt');
  await frames(page, 1);
  return notes();
};
const MAIN = { kick: 36, snare: 38, hat: 42, tom1: 50, tom2: 47, tom3: 45, tom4: 43, crash1: 49, crash2: 57, ride: 51, china: 52, splash: 55, tamb: 54, cowbell: 56, shaker: 70, clap: 39 };
const wrong = [];
await notes();
for (const [piece, p] of Object.entries(MAIN)) { const got = await hit(piece, piece === 'ride' ? { zone: 'bow' } : {}); if (got[0]?.[0] !== p || got[0][1] !== made.kit || !got.some((n) => n[0] === -p && n[1] === made.kit)) wrong.push(`${piece}: ${JSON.stringify(got)}`); }
T.ok(!wrong.length, `a click on each of the 16 pieces plays its note on the track and lets it go${wrong.length ? '; wrong: ' + wrong.join(' | ') : ''}`);
const ZONES = [['snare', 'edge', 34], ['snare', 'rim', 40], ['snare', 'center', 37, 'Alt'], ['hat', 'edge', 22], ['hat', 'pedal', 44], ['hat', 'pedal', 21, 'Alt'], ['ride', 'bell', 53], ['ride', 'edge', 59],
  ['crash1', null, 27, 'Alt'], ['crash2', null, 28, 'Alt'], ['ride', 'bow', 25, 'Alt'], ['china', null, 29, 'Alt'], ['splash', null, 30, 'Alt']];
const off = [];
for (const [piece, zone, p, alt] of ZONES) { const got = (await hit(piece, { zone }, !!alt))[0]?.[0]; if (got !== p) off.push(`${alt ? 'Alt ' : ''}${piece} ${zone || ''}: ${got}, not ${p}`); }
T.ok(!off.length, `where you hit picks the stroke, and Alt the other one or a choke (${ZONES.length} of them)${off.length ? ': ' + off.join('; ') : ''}`);
const vel = [];
for (const at of [0.05, 0.5, 0.95]) vel.push((await hit('snare', { zone: 'center', at }))[0]?.[2]);
const names = await E((ps) => { const d = window.overdub.drumroom; return ps.filter((p) => { const n = d.name(p), at = (x) => d.hit(x, n.y, { touch: false })?.piece; return !n || [n.x, n.x - n.w / 2 + 2, n.x + n.w / 2 - 2].some((x) => at(x) !== p); }).join(); }, Object.keys(MAIN));
T.ok(vel[0] <= 0.3 && Math.abs(vel[1] - 0.6) < 0.05 && vel[2] >= 0.9 && !names, `lower on the snare is louder (${vel.join(', ')}), and every piece's name plays that piece${names ? ', but not ' + names : ''}`);

/* ------------------------------------------------------------------ held things let go */
const hp = await E(() => window.overdub.drumroom.point('hat', { zone: 'tip', at: 0.6 }));
await page.mouse.move(hp.x, hp.y);
await page.mouse.down();
for (let i = 1; i <= 6; i++) { await page.mouse.move(hp.x, hp.y - i * 6); await frames(page, 1); }
await page.waitForFunction(() => window.overdub.drumroom.hat() === 1, null, { timeout: 5000 }).catch(() => {});
const open = [await E(() => window.overdub.drumroom.hat()), ...(await notes()).filter((n) => n[0] > 0).map((n) => n[0])];
await page.mouse.up();
await page.waitForFunction(() => window.overdub.drumroom.hat() === 0, null, { timeout: 5000 }).catch(() => {});
const shut = [await E(() => window.overdub.drumroom.hat()), ...(await notes()).filter((n) => n[0] > 0).map((n) => n[0])];
await hit('snare');
const rp = await E(() => { const b = document.querySelector('.dr-sel:not([hidden]) .dr-art[data-note="33"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await page.mouse.move(rp.x, rp.y);
await page.mouse.down();
await frames(page, 4);
const held = (await notes()).map((n) => n[0]).join();
await page.mouse.up();
await frames(page);
const let_ = (await notes()).map((n) => n[0]).join();
T.ok(open[0] === 1 && open[1] === 42 && open.includes(46) && shut[0] === 0 && shut.includes(44), `a drag up on the hats opens them (${open.slice(1)}), and letting go closes them with the foot (${shut.slice(1)})`);
T.ok(held === '33' && let_ === '-33', `the Roll key rolls while it is held and stops when it is let go (${held} then ${let_})`);

/* ------------------------------------------------------------------ edits */
const n0 = await steps(), kd = await E(() => { const d = document.querySelector('.dr-sel:not([hidden]) .pk-ctl[data-key="snare_tune"] [role=slider]'); d.scrollIntoView({ block: 'nearest' }); const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const P = (k) => E(([t, x]) => window.overdub.store.track(t).instrument.params[x] ?? 0, [made.kit, k]);
await page.mouse.move(kd.x, kd.y);
await page.mouse.down();
await page.mouse.move(kd.x, kd.y - 48, { steps: 8 });
await page.mouse.up();
await frames(page);
const tuned = [await P('snare_tune'), await steps() - n0, await E(() => window.overdub.store.history.at(-1).by)];
await E(() => window.overdub.store.undo());
const untuned = await P('snare_tune');
await page.click('.dr-kit .pk-seg-b:nth-child(2)');
await frames(page);
const kit = [await P('kit'), await steps() - n0, await E(() => window.overdub.drumroom.look.kit)];
T.ok(tuned[0] > 0 && tuned[1] === 1 && tuned[2] === 'you' && untuned === 0 && kit.join() === '1,1,BIRCH', `the snare's tune, dragged, is one step by you (+${tuned[0]} st) and undone in one; the kit picker changes the kit and the drawing (${kit[2]})`);
const flash = await E((t) => { const a = window.overdub; a.store.dispatch({ type: 'instrument.set', track: t, params: { snare_tune: 3 } }, { by: 'claude', label: 'a higher snare' }); return [a.drumroom.flashing('snare'), a.drumroom.flashing('kick')].map(Boolean).join(); }, made.kit);
await E(() => document.querySelector('.dr-pc[data-piece="snare"]').focus());
await notes();
await page.keyboard.press('Enter');
await page.keyboard.press('Space');
await page.waitForFunction(() => window.overdub.engine.playing, null, { timeout: 5000 }).catch(() => {});
const keyed = (await notes()).map((n) => n[0]).join(), song = await E(() => window.overdub.engine.playing);
await E(() => window.overdub.engine.stop());
await page.keyboard.press('ArrowRight');
const next = await E(() => [document.activeElement?.dataset.piece, window.overdub.drumroom.selected]);
T.ok(flash === 'true,false' && keyed === '38,-38' && song && next[0] && next[0] !== 'snare' && next[0] === next[1], `an agent's change flashes the snare alone; Enter plays the focused piece and Space the song (${keyed}); → goes on to the next (${next[0]})`);

/* ------------------------------------------------------------------ the names a kit gives its notes */
const rows = async (track, clip) => { await E(([t, c]) => { const a = window.overdub; a.plugin.close(); a.ui.select({ track: t, clip: c, notes: [] }); a.ui.show('drumgrid'); }, [track, clip]); await frames(page, 3); return E(() => Object.fromEntries([...document.querySelectorAll('[data-panel="drumgrid"] .dg-row')].map((b) => [b.dataset.p, b.querySelector('.dg-rowname').textContent]))); };
const gobo = await rows(made.gobo, made.goboc), kitA = await rows(made.kit, made.kitc);
await page.click('[data-panel="drumgrid"] .dg-more');
await page.click('.ek-pop[role=menu] .ek-item:has-text("Flam")');
await frames(page);
const flam = await E(() => window.overdub.drumgrid.rows().some((r) => r.p === 31 && r.name === 'Flam'));
const map = await E(async () => { const get = async (id) => (await window.overdub.tools.run('get_device', { id }, { by: 'claude' })).notes; return [(await get('core.drumroom'))[40], (await get('core.drums'))[40], await get('core.bass')].map(String).join(); });
T.ok(gobo[40] === 'Snare (40)' && gobo[52] === 'Crash (52)' && kitA[40] === 'Rimshot' && kitA[45] === 'Floor tom 1' && flam && map === 'Rimshot,Snare (40),undefined', `each clip's Beat rows say what its own kit plays (40: Gobo "${gobo[40]}", Studio A "${kitA[40]}"), More rows adds the flam, and get_device tells the agent the same (${map})`);

/* ------------------------------------------------------------------ a phone's width, and a finger */
await page.setViewportSize({ width: 390, height: 844 });
await E((t) => { const a = window.overdub; a.plugin.open({ track: t, slot: 'instrument' }); }, made.kit);
await page.waitForSelector('.pw.pw-phone[data-editor="drumroom"] .dr-stage canvas');
await frames(page, 4);
const cdp = await context.newCDPSession(page);
// (held until the note `until` is played, or let go at once)
const touch = async (piece, until = 0) => {
  const p = await E((x) => { window.__n.length = 0; return window.overdub.drumroom.point(x, { zone: x === 'ride' ? 'bow' : null, touch: true }); }, piece);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  if (until) await page.waitForFunction((n) => window.__n.some((x) => x[0] === n), until, { timeout: 5000 }).catch(() => {});
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frames(page, 3);
  return (await notes()).filter((n) => n[0] > 0).map((n) => n[0]).join();
};
const got = [await touch('snare'), await touch('crash1'), await touch('crash1', 27), await touch('ride', 25)];
T.ok(got.join(' | ') === '38 | 49 | 49,27 | 51,25', `a phone: a tap plays, and a cymbal held down is choked (${got.join(' | ')})`);
T.ok(!quiet(errors).length, `no page errors${quiet(errors).length ? ': ' + quiet(errors).slice(0, 3).join(' | ') : ''}`);
await S.close();
T.done();
