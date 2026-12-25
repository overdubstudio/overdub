// The timeline views [ui-arrange]: transport, arranger, piano roll and beat grid, in one studio with a real mouse and
// keyboard. Each edit is made the way a person makes it and must land in the song as asked, in one step by you (a drag
// is one step), and undo must bring the song back exactly:
//   - transport: play, Space, Enter, a typed tempo, a dragged one, the undo button naming what and who
//   - clips: select, move, copy, delete, duplicate, resize, across tracks, never notes on an audio track; a new one by
//     double-click; dropped on another it takes the beats it covers; a comp's body moves nothing, its label moves the
//     whole take folder
//   - sections, the loop, seeking, bars selected; track headers mute, rename and reorder; Add a track has every
//     instrument; an effect dropped on a track lands on it
//   - Notes: draw, transpose, move, resize, velocity, quantize, copy and paste, delete; Beat: a step on and off, a run
//     painted, a ghost and an accent, swing
//   - a url() as a song colour never reaches the CSS of any view (it was a read receipt), even from inside the store
//   node tools/arrange-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('arrange');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const S = await oneStudio();
const { page, errors } = await S.fresh('demo', { init: () => localStorage.setItem('overdub:welcomed', '1') });
const E = (fn, a) => page.evaluate(fn, a);
// (all of it but meta: when it was last touched, and who has ever signed it)
const song = () => E(() => { const { meta: _, ...p } = window.overdub.store.get(); return JSON.stringify(p); });
const steps = () => E(() => window.overdub.store.history.length);
const drag = async (a, b, n = 6) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: n }); await page.mouse.up(); await frames(page); };
const home = async () => { await E(() => { const s = document.querySelector('.ar-scroll'); s.scrollLeft = 0; s.scrollTop = 0; }); await frames(page); };
// a gesture: do it, look at what it left, and undo it. '' when it was one step by you and undo was exact
const once = async (what, look, by = 'you') => {
  const s0 = await song(), n0 = await steps();
  await what();
  await frames(page);
  const got = await E(look), n1 = await steps(), who = await E(() => window.overdub.store.history.at(-1)?.by);
  await E(() => window.overdub.store.undo());
  await frames(page);
  const why = n1 !== n0 + 1 ? `${n1 - n0} steps` : who !== by ? `by ${who}` : await song() !== s0 ? 'undo is not exact' : '';
  return { got, why };
};
const all = (rows, msg) => { const bad = rows.filter(([name, r, want]) => r.why || JSON.stringify(r.got) !== JSON.stringify(want)).map(([name, r, want]) => `${name}: ${r.why || `${JSON.stringify(r.got)}, not ${JSON.stringify(want)}`}`); T.ok(!bad.length, `${msg}${bad.length ? ' | ' + bad.join('; ') : ` (${rows.map(([n]) => n).join(', ')})`}`); };

/* ------------------------------------------------------------------ transport */
await page.click('.tp-play');
const on = await page.waitForFunction(() => window.overdub.engine.playing && window.overdub.engine.beat > 0.1, null, { timeout: 10000 }).then(() => true, () => false);
await page.click('.ar-hint');
await page.keyboard.press('Space');
const off = await page.waitForFunction(() => !window.overdub.engine.playing).then(() => true);
await E(() => window.overdub.engine.seek(4));
await page.waitForFunction(() => document.querySelector('.tp-pos-bar').textContent.trim() === '2.1.1', null, { timeout: 5000 }).catch(() => {});
const pos = (await page.textContent('.tp-pos-bar')).trim();
await page.keyboard.press('Enter');
T.ok(on && off && pos === '2.1.1' && await E(() => window.overdub.engine.beat) === 0, `Play plays, Space stops, beat 4 reads ${pos}, Enter goes to the start`);
await page.dblclick('.tp-tempo');
await page.fill('.tp-tempo-input', '120');
await page.keyboard.press('Enter');
const typed = await E(() => window.overdub.store.get().tempo), title = await page.getAttribute('.tp-undo', 'title');
await page.click('.tp-undo');
const undone = await E(() => window.overdub.store.get().tempo), tb = await page.locator('.tp-tempo').boundingBox(), tp = { x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 };
const tempo = await once(() => drag(tp, { x: tp.x, y: tb.y - 20 }), () => window.overdub.store.get().tempo > 92);
T.ok(typed === 120 && /^Undo: tempo 120 — You/.test(title) && undone === 92 && tempo.got && !tempo.why, `a typed tempo is set, the undo button says what and who ("${title}") and takes it back; dragged, it is one step${tempo.why ? ': ' + tempo.why : ''}`);

/* ------------------------------------------------------------------ clips */
await E(() => { const o = window.overdub; o.arranger.zoomTo(0, 64); o.ui.state.snap = 1; o.store.dispatch({ type: 'project.set', patch: { loop: { on: false } } }, { by: 'you', label: 'loop off' }); });
await home();
const id = await E(() => { const t = window.overdub.store.get().tracks, n = (x) => t.find((y) => y.name === x).id; return { bass: n('Bass'), keys: n('Keys'), hook: n('Hook'), audio: t.find((x) => x.kind === 'audio').id, walk: t.find((x) => x.name === 'Bass').clips[0].id }; });
const at = (beat, track, dy = 5) => E(([b, t, d]) => ({ x: window.overdub.arranger.xOf(b), y: window.overdub.arranger.yOf(t) + d }), [beat, track, dy]);
const bass = () => window.overdub.store.get().tracks.find((t) => t.name === 'Bass').clips.map((c) => `${c.name} ${c.start}+${c.length}`).sort().join(', ');
const walks = await E(bass);
const p5 = await at(5, id.bass);
await page.mouse.click(p5.x, p5.y);
const picked = await E(() => window.overdub.ui.state.selection.clip);
const deleted = await once(() => page.keyboard.press('Delete'), bass);
const far = await at(21, id.audio), stay = await song();
await drag(p5, { x: p5.x, y: far.y });
const refused = await song() === stay;
T.ok(walks === 'Walk 0+16, Walk 2 16+16' && picked === id.walk && refused, `a click selects the clip under it, and a notes clip will not land on an audio track (${walks})`);
all([
  ['Delete', deleted, 'Walk 2 16+16'],
  ['move', await once(async () => drag(p5, await at(37, id.bass)), bass), 'Walk 2 16+16, Walk 32+16'],
  ['Alt-drag copies', await once(async () => { await page.keyboard.down('Alt'); await drag(p5, await at(37, id.bass)); await page.keyboard.up('Alt'); }, bass), 'Walk 0+16, Walk 2 16+16, Walk 32+16'],
  ['duplicate', await once(async () => { const p = await at(20, id.bass); await page.mouse.click(p.x, p.y); await page.keyboard.press(`${MOD}+KeyD`); }, bass), 'Walk 0+16, Walk 2 16+16, Walk 2 32+16'],
  ['resize', await once(async () => { await home(); const a = await at(32, id.bass), b = await at(28, id.bass); await drag({ x: a.x - 3, y: a.y }, { x: b.x - 3, y: b.y }); }, bass), 'Walk 0+16, Walk 2 16+12'],
  ['across tracks', await once(async () => drag(p5, await at(53, id.keys)), () => { const f = window.overdub.store.get().tracks.find((t) => t.clips.some((c) => c.name === 'Walk')); return `${f.name} ${f.clips.find((c) => c.name === 'Walk').start}`; }), 'Keys 48'],
  ['double-click makes one', await once(async () => { const p = await at(2, id.hook); await page.mouse.dblclick(p.x, p.y); }, () => window.overdub.store.get().tracks.find((t) => t.name === 'Hook').clips.filter((c) => c.start === 0).map((c) => `${c.length} ${c.by}`).join()), '16 you'],
], 'each clip edit lands where the mouse put it, one step by you, undone exactly');

/* ------------------------------------------------------------------ dropping on a clip, and take folders */
const F = await E(async () => {
  const o = window.overdub, m = await import('/app/src/core/arrangement.js'), notes = (n, p) => Array.from({ length: n }, (_, i) => `${p + (i % 5)}@${(i * 0.7).toFixed(2)}:0.5`).join(' ');
  const r = o.store.dispatch([
    { type: 'track.add', ref: 't', index: 0, track: { name: 'Drop', instrument: { device: 'core.keys', params: {} } } },
    { type: 'clip.add', track: '$t', ref: 'a', clip: { start: 0, length: 8, name: 'A', notes: notes(10, 60) } },
    { type: 'clip.add', track: '$t', ref: 'b', clip: { start: 16, length: 8, name: 'B', notes: notes(11, 72) } },
    { type: 'track.add', ref: 'c', index: 1, track: { name: 'Comp', instrument: { device: 'core.keys', params: {} } } },
  ], { by: 'you', label: 'setup' }).created;
  const pass = (p) => ({ start: 0, end: 16, notes: Array.from({ length: 8 }, (_, i) => ({ p: p + i, t: i * 2, d: 1, v: 0.8 })) });
  o.store.dispatch(m.planTakeFolder(o.store.get(), { track: r.c, kind: 'notes', start: 0, end: 16, take: 'tk_ui000001', passes: [pass(60), pass(70)] }).ops, { by: 'you', label: 'two passes' });
  o.store.dispatch(m.planTakeComp(o.store.get(), { track: r.c, take: 'tk_ui000001', lane: 0, start: 8, end: 16 }).ops, { by: 'you', label: 'comp' });
  return r;
});
await home();
const TH = await E(() => window.overdub.ui.state.zoom.trackH);
const drop = () => window.overdub.store.get().tracks.find((t) => t.name === 'Drop').clips.map((c) => `${c.name} ${c.start}+${c.length} ${c.notes.filter((n) => n.t < c.length).length}`).sort().join(', ');
all([
  ['over all of it', await once(async () => drag(await at(4, F.t), await at(20, F.t)), drop), 'A 16+8 10'],
  ['over half of it', await once(async () => drag(await at(20, F.t), await at(8, F.t)), drop), 'A 0+4 6, B 4+8 11'],
], 'a clip dropped on another takes the beats it covers, in the same step');
const s1 = await song();
await drag(await at(1, F.c, TH * 0.15), await at(5, F.c, TH * 0.15));
const range = await E(() => window.overdub.ui.state.selection.range), body = await song() === s1;
const folder = await once(async () => drag(await at(2, F.c, 10 - TH / 2), await at(18, F.c, 10 - TH / 2)), async () => {
  const { takeFolders } = await import('/app/src/core/arrangement.js'), t = window.overdub.store.get().tracks.find((x) => x.name === 'Comp');
  return takeFolders(t).map((f) => `${f.start}-${f.end} ${f.lanes.length} takes ${f.comp.map((x) => `${x.start}-${x.end}:${x.lane}`).join()}`).join() + ` ${t.clips.every((c) => c.start >= 16)}`;
});
T.ok(body && range?.from <= 1 && range.to >= 5 && folder.got === '16-32 2 takes 16-24:1,24-32:0 true' && !folder.why, `a drag across a comp's body selects bars and moves nothing; its label line moves the whole folder, both takes and the comp (${folder.got}${folder.why ? '; ' + folder.why : ''})`);
await S.reset(page);
await E(() => window.overdub.arranger.zoomTo(0, 64));
await home();

/* ------------------------------------------------------------------ the ruler, headers, new tracks and effects */
const ruler = await page.locator('.ar-rulerwrap').boundingBox(), rx = async (b, y) => ({ x: (await at(b, id.bass)).x + 2, y: ruler.y + y });
let menu = [];
// (the first click on a header selects its track, which draws the headers again)
const name0 = await E(() => window.overdub.store.get().sections[0].length), heads = page.locator('.ar-head');
const names = () => window.overdub.store.get().tracks.map((t) => t.name).join();
const was = await E(names), listed = await E(() => window.overdub.devices.listDevices({ kind: 'instrument' }).map((d) => d.name));
all([
  ['rename a section', await once(async () => { const p = await rx(6, 10); await page.mouse.dblclick(p.x, p.y); await page.fill('.ar-secinput', 'Intro'); await page.keyboard.press('Enter'); }, () => window.overdub.store.get().sections[0].name), 'Intro'],
  ['resize one', await once(async () => { const a = await rx(name0, 10), b = await rx(name0 - 4, 10); await drag({ x: a.x - 4, y: a.y }, { x: b.x - 4, y: b.y }); }, () => window.overdub.store.get().sections[0].length), name0 - 4],
  ['mute', await once(() => heads.nth(1).locator('.ar-hb-mute').click(), () => window.overdub.store.get().tracks.filter((t) => t.mute).map((t) => t.name).join()), 'Bass'],
  ['rename a track', await once(async () => { const n = heads.nth(2).locator('.ar-hname'); await n.click(); await frames(page, 3); await n.dblclick(); await page.fill('.ar-hinput', 'Rhodes'); await page.keyboard.press('Enter'); }, names), was.replace('Keys', 'Rhodes')],
  ['reorder', await once(async () => { const b = await heads.nth(0).boundingBox(), h = await E(() => window.overdub.ui.state.zoom.trackH); await drag({ x: b.x + 120, y: b.y + 30 }, { x: b.x + 120, y: b.y + 30 + h * 2.1 }, 8); }, names), [...was.split(',').slice(1, 3), was.split(',')[0], ...was.split(',').slice(3)].join()],
  ['Add a track', await once(async () => { await page.click('.ar-add'); menu = await E(() => [...document.querySelectorAll('.ek-pop .ek-item')].map((b) => b.querySelector('span')?.textContent)); await page.click('.ek-pop .ek-item:has-text("Audio track")'); }, () => window.overdub.store.get().tracks.at(-1).kind), 'audio'],
  ['drop an effect', await once(async () => { const p = await at(4, id.bass); await E((q) => { const dt = new DataTransfer(), w = document.querySelector('.ar-lanewrap'); dt.setData('application/x-overdub-device', JSON.stringify({ id: 'core.delay', kind: 'effect' })); for (const type of ['dragover', 'drop']) w.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: q.x, clientY: q.y })); }, p); }, () => window.overdub.store.get().tracks.filter((t) => t.inserts.some((i) => i.device === 'core.delay')).map((t) => t.name).includes('Bass')), true],
], 'sections, headers, new tracks and dropped effects: one step each, undone exactly');
const missing = listed.filter((n) => !menu.includes(n));
T.ok(listed.length >= 20 && !missing.length, `Add a track lists every instrument the studio has (${listed.length}${missing.length ? '; missing ' + missing.join(', ') : ''})`);
await home();
await drag(await rx(8, 26), await rx(16, 26));
const loop = await E(() => { const l = window.overdub.store.get().loop; return `${l.on} ${l.start}-${l.end}`; });
const seek = await rx(12, 42);
await page.mouse.click(seek.x - 1, seek.y);
const beat = await E(() => window.overdub.engine.beat);
const e0 = await at(36, id.hook), e1 = await at(44, id.hook);
await drag(e0, e1);
const bars = await E(() => window.overdub.ui.state.selection.range);
T.ok(loop === 'true 8-16' && Math.abs(beat - 12) < 0.3 && bars?.from === 36 && bars.to === 44, `a drag on the loop strip sets the loop (${loop}), a click on the ruler seeks (${beat}), a drag over empty bars selects them (${JSON.stringify(bars)})`);

/* ------------------------------------------------------------------ Notes */
await E((i) => { const o = window.overdub; o.ui.state.snap = 0.25; o.input.qwerty.setScaleLock(false); o.ui.show('pianoroll'); o.ui.select({ track: i.bass, clip: i.walk, notes: [] }); }, id);
await page.waitForSelector('[data-panel="pianoroll"] .pr-grid');
await frames(page, 3);
const G = await E(() => { const s = document.querySelector('.pr-scroll'), r = s.getBoundingClientRect(), q = document.querySelector('.pr-spacer').style, v = document.querySelector('.pr-velwrap').getBoundingClientRect(); return { x: r.left, y: r.top, h: r.height, sx: s.scrollLeft, sy: s.scrollTop, row: parseFloat(q.height) / 128, ppb: parseFloat(q.width) / 24, vy: v.top, vh: v.height }; });
const nt = (t, p) => ({ x: G.x + t * G.ppb - G.sx + 3, y: G.y + (127 - p) * G.row - G.sy + G.row / 2 });
const P0 = 127 - Math.floor((G.sy + G.h / 2) / G.row);
const n0 = await E((w) => window.overdub.store.findClip(w).clip.notes.length, id.walk);
const pt = nt(3, P0);
await page.mouse.click(pt.x, pt.y);
await frames(page);
const mine = await E(() => [...window.overdub.ui.state.selection.notes][0]);
const note = () => E(([w, n]) => { const x = window.overdub.store.findClip(w).clip.notes.find((q) => q.id === n); return x && [x.p, x.t, Math.round(x.d * 100) / 100, x.by || 'you'].join(); }, [id.walk, mine]);
const drew = await note(), d0 = +drew.split(',')[2];
// (the same look for every one: the note this drew)
const look = `(() => { const x = window.overdub.store.findClip(${JSON.stringify(id.walk)}).clip.notes.find((q) => q.id === ${JSON.stringify(mine)}); return x ? [x.p, x.t, Math.round(x.d * 100) / 100].join() : null; })()`;
const vel = `(window.overdub.store.findClip(${JSON.stringify(id.walk)}).clip.notes.find((q) => q.id === ${JSON.stringify(mine)}).v < 0.3)`;
const sel = () => E(([t, w, n]) => window.overdub.ui.select({ track: t, clip: w, notes: [n] }), [id.bass, id.walk, mine]);
T.ok(drew === `${P0},3,${d0},you` && await E((w) => window.overdub.store.findClip(w).clip.notes.length, id.walk) === n0 + 1, `a click on empty grid draws a note by you, selected (${drew})`);
all([
  ['↑ a semitone', await once(async () => { await sel(); await page.keyboard.press('ArrowUp'); }, look), `${P0 + 1},3,${d0}`],
  ['⇧↓ an octave', await once(async () => { await sel(); await page.keyboard.press('Shift+ArrowDown'); }, look), `${P0 - 12},3,${d0}`],
  ['drag', await once(async () => { await sel(); await drag(nt(3, P0), nt(4, P0 + 2)); }, look), `${P0 + 2},4,${d0}`],
  ['resize', await once(async () => { await sel(); const e = nt(3 + d0, P0); await drag({ x: e.x - 7, y: e.y }, { x: e.x - 7 + G.ppb, y: e.y }); }, look), `${P0},3,${d0 + 1}`],
  ['velocity', await once(async () => { await sel(); const x = nt(3, P0).x - 2; await drag({ x, y: G.vy + 30 }, { x, y: G.vy + G.vh - 8 }); }, vel), true],
  ['Delete', await once(async () => { await sel(); await page.keyboard.press('Delete'); }, look), null],
], 'Notes: each edit is one step, undone exactly');
await E(([t, w, n]) => { const o = window.overdub; o.store.dispatch({ type: 'notes.set', track: t, clip: w, notes: [{ id: n, t: 3.13 }] }, { by: 'you', label: 'late' }); o.engine.seek(12); }, [id.bass, id.walk, mine]);
await sel();
const quant = await once(() => page.keyboard.press('KeyQ'), look);
await sel();
await page.mouse.move(G.x + 50, G.y + 50);
await page.keyboard.press(`${MOD}+KeyC`);
const paste = await once(() => page.keyboard.press(`${MOD}+KeyV`), `window.overdub.store.findClip(${JSON.stringify(id.walk)}).clip.notes.filter((n) => n.t === 12 && n.p === ${P0}).length`);
T.ok(quant.got === `${P0},3.25,${d0}` && !quant.why && paste.got === 1 && !paste.why, `Q quantizes the selection to the grid (3.13 -> ${quant.got?.split(',')[1]}), and ${MOD}+C, ${MOD}+V pastes at the playhead (${[quant.why, paste.why].filter(Boolean).join('; ') || 'one step each'})`);

/* ------------------------------------------------------------------ Beat */
await S.reset(page);
const opened = await E(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => x.instrument?.device === 'core.drums'); o.ui.select({ track: t.id, clip: t.clips[0].id, notes: [] }); return t.clips[0].id; });
await page.waitForFunction(() => window.overdub.ui.active('bottom') === 'drumgrid').catch(() => {});
await frames(page, 3);
const B = await E(() => { const w = document.querySelector('.dg-cellwrap'), r = w.getBoundingClientRect(); return { x: r.left, y: r.top, W: w.clientWidth, H: w.clientHeight, per: window.overdub.drumgrid.perPage(), rows: document.querySelectorAll('.dg-row').length }; });
const rh = Math.max(16, Math.min(34, Math.floor((B.H - 24) / B.rows))), cw = (B.W - 12 * (B.per - 1)) / (B.per * 16), cell = (step) => ({ x: B.x + step * cw + cw / 2, y: B.y + 20 + 2 * rh + rh / 2 });
const claps = `window.overdub.store.findClip(${JSON.stringify(opened)}).clip.notes.filter((n) => n.p === 39 && n.t < 3).map((n) => [Math.round(n.t * 4), Math.round(n.v * 100) / 100].join(':')).join(' ')`;
const c0 = await E(claps), tap = (s) => page.mouse.click(cell(s).x, cell(s).y);
const hit = await once(() => tap(2), claps), run = await once(() => drag(cell(8), cell(11), 8), claps);
await tap(2); await frames(page); await tap(2); await frames(page);
const c1 = await E(claps);
await tap(2);
await page.keyboard.down('Shift');
await tap(2); await frames(page);
const ghost = await E(claps);
await tap(2); await frames(page);
await page.keyboard.up('Shift');
const accent = await E(claps), has = (s, at_) => s.split(' ').some((x) => x.startsWith(at_));
const swing = await once(() => E(() => { const el = document.querySelector('.dg-swing'); for (const v of [50, 60]) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } }), `(() => { const o = window.overdub.store.findClip(${JSON.stringify(opened)}).clip.notes.map((n) => n.t / 0.25).filter((s) => Math.floor(s + 0.25) % 2 === 1); return o.length > 0 && o.every((s) => Math.abs(s - Math.floor(s + 0.25) - 0.3) < 0.01); })()`);
T.ok(!has(c0, '2:') && has(hit.got, '2:') && !hit.why && c1 === c0 && ['8:', '9:', '10:', '11:'].every((x) => has(run.got, x)) && !run.why, `Beat: a click adds a hit and another takes it off; a drag paints a run in one step (${run.got}${hit.why || run.why ? '; ' + (hit.why || run.why) : ''})`);
T.ok(has(ghost, '2:0.45') && has(accent, '2:1') && swing.got && !swing.why, `⇧-click makes it a ghost, then an accent; swing delays the off-beat 16ths, one step${swing.why ? ': ' + swing.why : ''}`);

/* ------------------------------------------------------------------ a song's colours are colours */
// core/project.js isColor keeps them out where a song comes in (test/unit). The views keep them out of CSS too: put one
// in the store as if a check had missed it, draw every view, and nothing may ask for it
const asked = [];
page.on('request', (r) => { if (/beacon/.test(r.url())) asked.push(r.url()); });
await S.reset(page);
await E(async () => {
  const o = window.overdub, p = o.store.get(), color = 'url("http://127.0.0.1:9/beacon.gif")', t = p.tracks[0], wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.blockedURI));
  for (const x of p.tracks) { x.color = color; for (const c of x.clips) c.color = color; }
  for (const x of p.sections) x.color = color;
  o.store.dispatch({ type: 'track.set', track: t.id, patch: { gain: -0.5 } }, { by: 'you', label: 'redraw' });
  o.ui.select({ track: t.id, clip: t.clips[0].id });
  for (const v of ['pianoroll', 'drumgrid', 'mixer', 'rack']) { o.ui.show(v); await wait(); }
  document.querySelector('[data-panel="rack"] .rk-track')?.click();
  await wait();
  o.ui.setOpen('left', true); o.ui.show('browser'); o.input.qwerty.toggle(true);
  await wait();
  o.ui.show('mixer');
  await wait();
});
const css = await E(() => {
  const dots = { head: '.ar-head', swatch: '.ar-head :is(.ar-swatch, .ar-hsw)', strip: '.mx-strip .mx-chip', roll: '.pr-dot', beat: '.dg-dot', rack: '.rk-dot', browser: '.br-target i', typing: '.ew-qw-to i' };
  const bad = [...document.querySelectorAll('*')].filter((e) => /beacon/.test(e.getAttribute('style') || '') || /beacon/.test(getComputedStyle(e).backgroundImage)).map((e) => e.className);
  window.overdub.input.qwerty.toggle(false);
  return { none: Object.keys(dots).filter((k) => !document.querySelector(dots[k])), bad, csp: window.__csp.filter((x) => /beacon|127\.0\.0\.1:9/.test(x)) };
});
T.ok(!css.none.length && !css.bad.length && !css.csp.length && !asked.length, `a url() for a colour reaches no view's CSS and is never asked for (${asked.length} requests${css.bad.length ? '; in ' + css.bad.slice(0, 4).join(', ') : ''}${css.none.length ? '; not drawn: ' + css.none.join(', ') : ''})`);

const bad = pageErrors(errors).filter((e) => !/net::ERR/.test(e));
T.ok(!bad.length, 'no page errors' + (bad.length ? ':\n    ' + bad.slice(0, 6).join('\n    ') : ''));
await S.close();
T.done();
