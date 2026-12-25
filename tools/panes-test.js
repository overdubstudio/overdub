// What the panes do [ui], in one studio (how they look is test/unit/panes-static.test.js): Sketch's ways in, stepping
// back while the Jam room records, and its takes, numbered and signed, with your raw taps drawn as ticks; bylines on the
// shelf and the mixer, and the agent pointing; Beat and Notes with nothing picked; Draw a beat, from a blank song to a
// kick on beat 1, its bars numbered as the song numbers them; Notes keeping what you draw in the key (Scale lock, one
// switch with Sketch's), its rows named for the key; the jargon said in one plain line where it is.
//   node tools/panes-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('panes');
const S = await oneStudio();
try {
  const { page, errors } = await S.fresh('demo');
  page.setDefaultTimeout(8000);
  const E = (fn, a) => page.evaluate(fn, a);
  const show = async (id) => { await E((i) => window.overdub.ui.show(i), id); await frames(page); };
  const plain = (x, word, what) => typeof x === 'string' && x.startsWith(word + ':') && what.test(x) && !/\n/.test(x) && x.length <= 120;
  await E(() => {
    document.querySelector('.ar-welcome-x')?.click();
    window.sk$ = () => { const root = document.querySelector('[data-panel="sketch"] .sk'), strip = root.querySelector('.sk-strip'); return { ways: [...root.querySelectorAll('.sk-rail .sk-mode')].filter((b) => !b.hidden).map((b) => b.textContent.trim()).join(), mode: root.dataset.mode, strip: !!strip?.getClientRects().length, note: root.querySelector('.sk-jamnote')?.textContent || '' }; };
  });

  /* -------- Sketch */
  await show('sketch');
  await E(() => window.overdub.input.emit('sketch:mode', 'hum'));
  await show('jam');
  const jam = await E(() => window.sk$());
  await show('arranger');
  const back = await E(() => window.sk$());
  T.ok(jam.ways === 'Tap it,Play it' && jam.mode === 'play' && !jam.strip && /The Jam room records what you play onto the Guitar track/.test(jam.note) && back.ways === 'Hum it,Tap it,Play it,Record' && back.mode === 'hum' && back.strip && !back.note, `with the Jam room open Sketch leaves recording to it and says so; back in Arrange it is as it was (${jam.ways} / ${back.ways})`);
  await page.click('.sk-mode[data-mode="tap"]');
  await E(async () => {
    const t = window.overdub.input.tap, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const r of ['kick', 'hat', 'snare', 'hat']) { t.hit(r, 0.8); await wait(120); }
    t.flush();
    for (const [r, ms] of [['kick', 200], ['snare', 180], ['kick', 230], ['snare', 0]]) { t.hit(r, 0.8); await wait(ms); }   // (off the grid)
    t.flush();
  });
  await frames(page, 3);
  const takes = await E(() => {
    const cv = document.querySelector('.sk-grid'), gm = window.overdub.sketch.geom(), row = Math.round((gm.T + gm.rh * 0.5) * (cv.height / gm.h)), d = cv.getContext('2d').getImageData(0, row, cv.width, 1).data;
    let ticks = 0, run = 0;
    for (let x = 0; x < cv.width; x++) { if (d[x * 4] > 225 && d[x * 4 + 1] > 215 && d[x * 4 + 2] > 190) run++; else { if (run >= 1 && run <= 8) ticks++; run = 0; } }
    const rows = [...document.querySelectorAll('.sk-ideas-list .sk-idea')];
    return { n: rows.map((r) => r.querySelector('.sk-idea-n')?.textContent).join(), who: rows.map((r) => r.querySelector('.sk-idea-who .by.by-human') && r.querySelector('.sk-idea-who').textContent).join(), meta: rows[0]?.querySelector('.sk-idea-meta')?.textContent, ticks };
  });
  T.ok(takes.n === '2,1' && takes.who === 'tapped by you,tapped by you' && /^4 hits, 1 bar/.test(takes.meta) && takes.ticks >= 2, `two tapped takes, the newest first, each signed by you, with a tick on the grid where each raw tap fell (${JSON.stringify(takes)})`);

  /* -------- bylines, and the agent pointing */
  await show('mixer');
  const by = await E(async () => {
    const o = window.overdub, out = { shelf: [...document.querySelectorAll('.br-row .by.by-agent')][0]?.textContent, strips: [...document.querySelectorAll('.mx-strip:not(.mx-master) .mx-name .by')].map((x) => x.textContent) };
    const at = () => document.querySelector('.mx-pres')?.closest('.mx-strip')?.dataset.track, id = o.store.get().tracks[1].id, point = async (x) => { o.ui.state.presence = x; o.ui.emit('presence', x); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return at(); };
    out.points = await point([{ by: 'claude', track: id, note: 'listening' }]) === id;
    out.gone = !await point([]);
    return out;
  });
  T.ok(by.shelf === 'Claude' && by.strips.includes('Claude') && by.points && by.gone, `what Claude wrote is signed Claude on the shelf and the mixer, and the strip the agent points at is marked while it does (${JSON.stringify(by)})`);

  /* -------- the jargon, each in one plain line where it is */
  await E(() => { const o = window.overdub, k = o.store.get().tracks.find((t) => t.name === 'Keys'); o.ui.select({ track: k.id, clip: k.clips[0].id }); o.ui.show('sketch'); o.input.emit('sketch:mode', 'play'); o.input.qwerty.toggle(true); });
  await frames(page);
  const titles = (sel) => E((s) => Object.fromEntries([...document.querySelectorAll(s)].map((b) => [b.textContent.trim(), b.title])), sel);
  const tipA = { ...(await titles('.sk-each button')), lock: await E(() => document.querySelector('.ew-qw .ew-snap-key')?.title) };
  await E(() => window.overdub.input.qwerty.toggle(false));
  await show('pianoroll');
  const tipB = await E(() => ({ vel: document.querySelector('.pr-velcorner')?.title, tx: [...document.querySelectorAll('.pr-tool')].find((b) => b.textContent === 'Transform')?.title, ghosts: document.querySelector('.pr-ghost')?.title, lock: document.querySelector('.pr-lock')?.title }));
  await show('rack');
  const rigs = (await titles('.rk-hb')).Rigs;
  T.ok(plain(tipA.Layer, 'Layer', /added to what’s there/) && plain(tipA['New take'], 'New take', /take of its own/) && [tipA.lock, tipB.lock].every((x) => plain(x, 'Scale lock', /only .+, so no note sounds wrong/)) && plain(tipB.vel, 'Velocity', /how hard/) && plain(tipB.tx, 'Transform', /selected notes, or the whole clip/) && plain(tipB.ghosts, 'Ghosts', /other tracks’ notes/) && plain(rigs, 'Rigs', /pedals and an amp/), `the jargon has a plain one-line tooltip each ("${tipB.lock}")`);

  /* -------- nothing picked, then Draw a beat */
  await E(() => window.overdub.ui.select({ track: null, clip: null, notes: [] }));
  await show('pianoroll');
  const none = await E(() => { const c = document.querySelector('.pr-empty-card'); return [c?.querySelector('p')?.textContent, c?.querySelectorAll('button.btn').length]; });
  const fresh = () => E(async () => { await window.overdub.exporter.newSong(); document.querySelectorAll('.ew-toast').forEach((x) => x.remove()); });
  await fresh();
  await show('drumgrid');
  const blank = await E(() => ({ door: [...document.querySelectorAll('.ar-empty-card button')].map((b) => b.textContent.trim()), says: document.querySelector('.dg-empty-card p')?.textContent }));
  await page.locator('.dg-empty-card button', { hasText: 'Draw a beat' }).click();
  await frames(page);
  const drawn = await E(() => {
    const o = window.overdub, t = o.store.get().tracks, c = t[0]?.clips[0], r = document.querySelector('.dg-cellwrap').getBoundingClientRect(), css = getComputedStyle(document.querySelector('.dg-labels')), hint = document.querySelector('.dg-hint');
    return { what: [t.map((x) => x.name), t[0]?.instrument?.device, c?.start, c?.length, o.ui.state.selection.clip === c?.id, o.store.history.at(-1)?.by].join(), hint: !hint.hidden && hint.textContent, x: r.left + 6, y: r.top + parseFloat(css.getPropertyValue('--head')) + parseFloat(css.getPropertyValue('--rh')) / 2 };
  });
  await page.mouse.click(drawn.x, drawn.y);
  await frames(page);
  const hit = await E(() => [window.overdub.store.get().tracks[0].clips[0].notes.map((n) => `${n.p}@${n.t}`).join(), document.querySelector('.dg-hint').hidden].join());
  T.ok(/Pick a clip/.test(none[0]) && none[1] >= 1 && blank.door.includes('Tap a beat') && blank.door.includes('Draw a beat') && /clicking squares/.test(blank.says) && drawn.what === 'Drums,core.drums,0,8,true,you' && /Click a square/.test(drawn.hint) && hit === '36@0,true', `empty panes say what to do; Draw a beat makes Drums and a two-bar beat by you, and a click on the first square is a kick on beat 1 (${drawn.what}; ${hit})`);
  const later = (bars) => E(async (bars) => {
    const o = window.overdub, t = o.store.get().tracks[0], frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = o.store.dispatch({ type: 'clip.add', track: t.id, ref: 'c', clip: { kind: 'notes', start: 8, length: bars * 4, notes: [{ p: 36, t: 0, d: 0.25, v: 0.9 }] } }, { by: 'you' });
    o.ui.select({ track: t.id, clip: r.created.c, notes: [] });
    await frame();
    document.querySelectorAll('.ew-toast').forEach((x) => x.remove());
    o.drumgrid.copyBar();
    const out = { head: document.querySelector('.dg-page')?.textContent, copied: document.querySelector('.ew-toast')?.textContent || '', per: o.drumgrid.perPage() };
    o.store.undo();
    return out;
  }, bars);
  const b2 = await later(2), b8 = await later(8);
  await E(() => window.overdub.ui.select({ track: null, clip: null, notes: [] }));
  await show('sketch');
  await page.click('.sk-modes .sk-draw');
  await frames(page);
  const via = await E(() => { const o = window.overdub, c = o.store.get().tracks[0].clips; return o.ui.visible('drumgrid') && o.ui.state.selection.clip === c[0].id && c.length === 1; });
  T.ok(b2.head === 'Bars 3–4' && /^Copied bar 3 \(1 hit\)/.test(b2.copied) && b8.per < 8 && b8.head === `Bars 3–${2 + b8.per} of 3–10` && via, `the Beat tab numbers bars as the song does ("${b2.head}", "${b8.head}"), and Sketch's Draw a beat opens the beat that's there`);

  /* -------- Notes, in key */
  await fresh();
  await E(() => { const o = window.overdub, r = o.store.dispatch({ type: 'track.add', ref: 't', track: { name: 'Baby Grand', kind: 'instrument', instrument: { device: 'core.keys' } } }, { by: 'you' }); o.ui.select({ track: r.created.t, clip: null, notes: [] }); });
  await show('pianoroll');
  await page.click('.pr-empty-card button.btn:not(.btn-txt)');
  await page.waitForSelector('.pr-spacer');
  const roll = async () => {
    await frames(page);
    return E(() => { const o = window.overdub, sc = document.querySelector('.pr-scroll'), r = sc.getBoundingClientRect(), k = o.store.get().key; return { x: r.left, y: r.top, w: sc.clientWidth, h: sc.clientHeight, key: `${k?.root} ${k?.scale}`, sketch: o.input.qwerty.scaleLock, lock: document.querySelector('.pr-lock').getAttribute('aria-pressed'), locked: o.pianoroll.locked(), rows: o.pianoroll.rows(), notes: (o.store.findClip(o.ui.state.selection.clip)?.clip.notes || []).slice().sort((a, b) => a.t - b.t).map((n) => n.p), picked: [...o.ui.state.selection.notes].map((id) => o.store.findClip(o.ui.state.selection.clip).clip.notes.find((n) => n.id === id)?.p).join(), chord: document.querySelector('.pr-chord')?.textContent }; });
  };
  // every C named, the root marked, the key's own notes named and spelled for it, the rest shaded
  const named = (rows, root, inKey) => rows.every((r) => (r.p % 12 !== 0 || /^C-?\d$/.test(r.label)) && r.root === (r.p % 12 === root) && (!r.inKey || !!r.label) && r.shaded === !r.inKey) && rows.some((r) => r.label === inKey);
  const r0 = await roll(), whole = (r) => r.y >= 0 && r.y + r.h <= r0.h;
  const line = r0.rows.filter(whole).reverse().slice(0, 8);
  for (let i = 0; i < line.length; i++) await page.mouse.click(r0.x + 12 + i * 50, r0.y + line[i].y + line[i].h / 2);
  const r1 = await roll(), minor = [0, 2, 3, 5, 7, 8, 10];
  T.ok(r0.key === 'C minor' && r0.lock === 'true' && r0.sketch === true && named(r0.rows, 0, 'Eb4') && line.some((r) => !r.inKey) && r1.notes.length === 8 && r1.notes.every((p, i) => minor.includes(p % 12) && (!i || p >= r1.notes[i - 1])), `a new song's Notes has Scale lock on: eight rows clicked in a rising line, in the key or not, land in C minor, still rising (${r1.notes})`);
  const select = (pc) => E((pc) => { const o = window.overdub, n = o.store.findClip(o.ui.state.selection.clip).clip.notes.find((x) => x.p % 12 === pc); o.ui.select({ notes: n ? [n.id] : [] }); document.querySelector('.pr-scroll').focus(); return n?.p; }, pc);
  await select(3);
  const eb = (await roll()).chord;
  const c = await select(0);
  await page.keyboard.press('ArrowUp');
  const up = (await roll()).picked;
  await page.click('.pr-lock');
  const free = await roll(), outRow = free.rows.find((r) => !r.inKey && whole(r));
  await page.mouse.click(free.x + free.w - 40, free.y + outRow.y + outRow.h / 2);
  const r2 = await roll();
  await E(() => window.overdub.input.qwerty.setScaleLock(true));
  const on = await roll();
  T.ok(/^Eb\d$/.test(eb || '') && +up === c + 2 && free.lock === 'false' && free.sketch === false && +r2.picked === outRow.p && r2.notes.length === 9 && on.lock === 'true', `Eb is called Eb, ↑ moves C to D; the lock off in Notes is off in Sketch, a click then lands on the row clicked, and on in Sketch lights it in Notes (${eb}, ${c} → ${up}, ${r2.picked})`);
  await E(() => window.overdub.store.dispatch({ type: 'project.set', patch: { key: { root: 'E', scale: 'minor' } } }, { by: 'you' }));
  const e = await roll();
  await E(() => { const o = window.overdub, r = o.store.dispatch([{ type: 'track.add', ref: 'd', track: { name: 'Drums', kind: 'instrument', instrument: { device: 'core.drums' } } }, { type: 'clip.add', track: '$d', ref: 'c', clip: { kind: 'notes', start: 0, length: 4, notes: [] } }], { by: 'you' }); o.ui.select({ track: r.created.d, clip: r.created.c, notes: [] }); });
  const d = await roll();
  T.ok(named(e.rows, 4, 'F#4') && d.locked === false && !d.rows.some((r) => r.shaded), 'in E minor the rows are named for E minor; a drum clip ignores the lock and shades no rows');
  const errs = pageErrors(errors).filter((x) => !/net::ERR/.test(x));
  T.ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  T.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
