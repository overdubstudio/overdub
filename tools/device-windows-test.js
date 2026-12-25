// The windows of the devices that have their own (app/src/ui/editors/): Scribble Strip (core.shaper) and Gaffer Tape
// (core.multiband), on one page each at 1440 and 390. For each: it opens; a drag is one undo step signed you and undo
// takes it back; the keyboard does it too; every control has a name; it moves while the song plays; an agent's change
// is said and flashes; agents read the device as text and set it; on a phone it's a full-width sheet a finger can work.
// How the devices sound is pinned (tools/golden-test.js), and measured in the lab (tools/lab/shaper.js, multiband.js).
//   node tools/device-windows-test.js
import { open, tally } from './pw.js';

const { ok, done } = tally('device-windows');
const ours = (errors) => errors.filter((e) => !/Failed to load resource|favicon|net::ERR|fonts\.g|AudioContext|getUserMedia/.test(e));
const near = (a, b, d) => Math.abs(a - b) < d;

// what both widths use: open a device's window on a track, read its params and the last step, wait for a thing to be so
function hands(page) {
  const E = (fn, arg) => page.evaluate(fn, arg);
  const until = (fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  return {
    E,
    until,
    add: async (device, find, params = {}) => {
      const at = await E(({ device, find, params }) => {
        const a = window.overdub, ts = a.store.get().tracks.filter((x) => x.kind === 'instrument');
        const t = ts.find((x) => x.name.toLowerCase().includes(find)) || ts[0];
        const r = a.store.dispatch({ type: 'insert.add', track: t.id, insert: { device, params }, ref: 'x' }, { by: 'you', label: 'add it' });
        a.plugin.open({ track: t.id, slot: r.created.x });
        return { track: t.id, fx: r.created.x };
      }, { device, find, params });
      await until((d) => document.querySelector('.pw')?.dataset.editor === d, device.slice(5));
      return at;
    },
    params: (at) => E(({ track, fx }) => { const a = window.overdub, i = a.store.insert(track, fx); return { ...Object.fromEntries(a.devices.getDevice(i.device).params.map((p) => [p.key, p.def])), ...i.params }; }, at),
    last: () => E(() => { const h = window.overdub.store.history, l = h[h.length - 1]; return { n: h.length, by: l?.by, label: l?.label || '' }; }),
    undo: () => E(() => window.overdub.store.undo()),
    centre: async (sel) => { await until((s) => document.querySelector(s)?.getClientRects().length, sel); return E((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); },
    unnamed: () => E(() => [...document.querySelectorAll('.pw button, .pw [role=slider], .pw [role=radio], .pw select, .pw [tabindex="0"]')].filter((x) => x.getClientRects().length && !(x.getAttribute('aria-label') || x.getAttribute('title') || x.getAttribute('aria-labelledby') || x.textContent.trim() || x.closest('label'))).length),
    status: () => E(() => document.querySelector('.pw .pw-status')?.textContent || ''),
  };
}
async function drag(page, a, b, steps = 6) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let k = 1; k <= steps; k++) await page.mouse.move(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps);
  await page.mouse.up();
}
// where a phase and level sit on Scribble Strip's canvas (the editor's geometry: a pass with room either side)
const spot = (E, ph, y) => E(({ ph, y }) => {
  const r = document.querySelector('.sh-field').getBoundingClientRect(), side = Math.min(72, Math.max(22, Math.round(r.width * 0.075))), top = 14, bottom = r.height - 24;
  return { x: r.left + side + ph * (r.width - 2 * side), y: r.top + bottom - y * (bottom - top) };
}, { ph, y });

const s = await open('/app/', { query: 'demo', width: 1440, height: 900 });
try {
  const { page, errors } = s, h = hands(page), { E, until } = h;
  page.setDefaultTimeout(15000);
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await E(() => document.querySelector('.ar-welcome-x')?.click());

  /* ================================================================ Scribble Strip */
  console.log('Scribble Strip');
  const sh = await h.add('core.shaper', 'bass');
  await page.waitForSelector('.sh-pt[data-i="2"]');
  const h0 = await h.last(), c1 = await spot(E, 0.5, 0.3);
  await page.mouse.click(c1.x, c1.y);
  await page.waitForSelector('.sh-pt[data-i="3"]');
  const p1 = await h.params(sh), h1 = await h.last();
  ok(p1.vol_n === 3 && near(p1.vol3_x, 0.5, 1e-6) && near(p1.vol3_y, 0.3, 0.02) && h1.n - h0.n === 1 && h1.by === 'you', `a click adds a point where it lands, on the grid (x ${p1.vol3_x}, y ${p1.vol3_y}), one step signed you ("${h1.label}")`);
  await drag(page, await h.centre('.sh-pt[data-i="3"]'), await spot(E, 0.75, 0.6));
  const p2 = await h.params(sh), h2 = await h.last();
  ok(near(p2.vol3_x, 0.75, 1e-6) && near(p2.vol3_y, 0.6, 0.02) && h2.n - h1.n === 1 && h2.by === 'you', `dragging it moves it (x ${p2.vol3_x}, y ${p2.vol3_y}), one step`);
  await h.undo();
  ok(near((await h.params(sh)).vol3_x, 0.5, 1e-6), 'one undo puts it back');
  await page.focus('.sh-pt[data-i="3"]');
  for (const k of ['ArrowRight', 'Enter']) await page.keyboard.press(k);
  const k1 = await h.params(sh);
  await page.keyboard.press('Delete');
  ok(near(k1.vol3_x, 0.5 + 1 / 16, 1e-6) && k1.vol3_s === 1 && (await h.params(sh)).vol_n === 2, 'the keys move a point a grid step, make it a step, and delete it');
  await page.click('.sh-pre-b[data-preset="Pump (quarter notes)"]');
  await E(() => document.querySelector('.sh-tools .pk-seg-b:nth-child(2)').click()); // the pencil
  const hp0 = await h.last();
  await drag(page, await spot(E, 0.02, 0.95), await spot(E, 0.48, 0.95), 10);
  const hp1 = await h.last(), pp = await h.params(sh);
  ok(hp1.n - hp0.n === 1 && hp1.by === 'you' && pp.vol_n > 3, `the pencil paints steps (${pp.vol_n} points) in one step ("${hp1.label}")`);
  await page.click('.sh-tab[data-lane="flt"]');
  ok((await h.unnamed()) === 0 && (await E(() => document.querySelector('.sh').dataset.lane)) === 'flt', 'a tab shows its lane; every control in the window has a name');
  await page.click('.sh-tab[data-lane="vol"]');
  await E(async () => { const a = window.overdub; await a.engine.start?.(); a.engine.play(0); });
  const moves = await until(() => { const ph = document.querySelector('.sh').dataset.phase; if (!ph) return false; window.__ph ??= ph; return ph !== window.__ph; });
  await E(() => window.overdub.engine.stop());
  ok(moves && (await until(() => document.querySelector('.sh').dataset.phase === '')), 'the playhead dot rides the line while the song plays, and leaves it when it stops');
  const drawn = await E(async ({ track, fx }) => {
    const { lanePatch } = await import('/app/src/devices/builtin/shaper.js');
    window.overdub.store.dispatch({ type: 'insert.set', track, insert: fx, patch: { params: lanePatch('vol', [{ x: 0, y: 0.2, c: -0.5 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }]) } }, { by: 'claude', label: 'a pump' });
  }, sh).then(() => until(() => document.querySelector('.sh-field').classList.contains('pk-flash') && /Claude drew the volume shape: 3 points/.test(document.querySelector('.pw .pw-status')?.textContent || '')));
  ok(drawn, `an agent's shape flashes the canvas and the window says what it drew ("${await h.status()}")`);
  const read = await E(async () => {
    const a = window.overdub, t = a.store.get().tracks.find((x) => /bass/i.test(x.name));
    const r = await a.tools.run('apply_ops', { label: 'a pump', ops: [{ type: 'insert.add', track: t.name, insert: { device: 'core.shaper', params: { vol_n: 3, vol1_x: 0, vol1_y: 0, vol1_c: -0.35, vol2_x: 0.6, vol2_y: 1, vol3_x: 1, vol3_y: 1, vol_depth: 100 } } }] }, { by: 'claude' });
    const g = await a.tools.run('get_project', { track: t.name }, { by: 'claude' });
    return { error: r.error, song: g.song || '' };
  });
  ok(!read.error && /volume every 1\/4, depth 100%: 0:0~-0\.35 0\.6:1 1:1/.test(read.song), `an agent sets a pump in one apply_ops call and get_project reads it back as text${read.error ? ': ' + read.error : ''}`);

  /* ================================================================ Gaffer Tape */
  console.log('Gaffer Tape');
  const mb = await h.add('core.multiband', 'drum');
  await page.waitForSelector('.mb-band[data-band="mid"] .mb-h[data-side="down"]');
  const all = await E(() => {
    const keys = new Set([...document.querySelectorAll('.pw .pk-ctl[data-key], .pw [data-key]')].map((x) => x.dataset.key));
    return { missing: window.overdub.devices.getDevice('core.multiband').params.map((p) => p.key).filter((k) => !keys.has(k) && !/_(down|up)_thresh$/.test(k)), handles: document.querySelectorAll('.pw .mb-h').length };
  });
  ok(!all.missing.length && all.handles === 6 && (await h.unnamed()) === 0, `every param has its control, six thresholds among them, and every control a name${all.missing.length ? ' (missing ' + all.missing.join(', ') + ')' : ''}`);
  const handle = '.mb-band[data-band="mid"] .mb-h[data-side="down"]', by = (c, dx) => ({ x: c.x + dx, y: c.y });
  const m0 = await h.params(mb), hm0 = await h.last(), at = await h.centre(handle);
  await drag(page, at, by(at, 40));
  const m1 = await h.params(mb), hm1 = await h.last();
  ok(m1.mid_down_thresh > m0.mid_down_thresh + 5 && hm1.n - hm0.n === 1 && hm1.by === 'you', `dragging the mid band's downward threshold raises it (${m0.mid_down_thresh} -> ${m1.mid_down_thresh} dB), one step signed you ("${hm1.label}")`);
  await h.undo();
  ok((await h.params(mb)).mid_down_thresh === m0.mid_down_thresh, 'one undo puts it back');
  const up = await h.centre('.mb-band[data-band="high"] .mb-h[data-side="up"]');
  await drag(page, up, by(up, 400));
  const lo = await h.centre('.mb-div[data-key="xover_lo"]');
  await drag(page, lo, by(lo, 900));
  const m2 = await h.params(mb);
  ok(m2.high_up_thresh === m2.high_down_thresh && m2.xover_lo > m0.xover_lo && m2.xover_lo <= m2.xover_hi / 1.5 + 1, `the thresholds can't cross (${m2.high_up_thresh} / ${m2.high_down_thresh} dB) and the splits keep apart (${m2.xover_lo} / ${m2.xover_hi} Hz)`);
  await page.focus(handle);
  for (const k of ['ArrowLeft', 'Shift+ArrowLeft', 'PageDown']) await page.keyboard.press(k);
  ok(near((await h.params(mb)).mid_down_thresh, m0.mid_down_thresh - 6.6, 1e-6), 'the keys move a threshold 0.5 dB, 0.1 with Shift and 6 with Page Down');
  // at depth 0 with OUTPUT at -6 dB the device is a 6 dB cut, and the window must read it so
  await E(({ track, fx }) => window.overdub.store.dispatch({ type: 'insert.set', track, insert: fx, patch: { params: { depth: 0, out_gain: -6 } } }, { by: 'you', label: 'cut' }), mb);
  await E(() => window.overdub.engine.play(0));
  const reads = await until(() => { const m = document.querySelector('.pw .mb').mbMap.readouts(); window.__lu = m.lu; return Math.abs(m.lu + 6) <= 0.3; }, null, 15000);
  ok(reads && /quieter than/.test(await E(() => document.querySelector('.pw').textContent)), `while the song plays it reads the loudness out against in: a 6 dB cut is ${(await E(() => window.__lu))?.toFixed(1)} LU`);
  await E(() => window.overdub.engine.stop());
  await E(({ track, fx }) => window.overdub.store.dispatch({ type: 'insert.set', track, insert: fx, patch: { params: { low_down_thresh: -24 } } }, { by: 'claude', label: 'more body' }), mb);
  ok(await until(() => document.querySelector('.mb-band[data-band="low"] .mb-h[data-side="down"]').classList.contains('pk-flash') && /Claude moved the low band's downward threshold/.test(document.querySelector('.pw .pw-status')?.textContent || '')), `an agent's threshold flashes and the window says so ("${await h.status()}")`);
  ok(!ours(errors).length, `1440: no page errors${ours(errors).length ? ': ' + ours(errors).slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  ok(false, '1440 threw: ' + ((e && e.stack) || e));
}
await s.close();

console.log('on a phone');
const p = await open('/app/', { query: 'demo', width: 390, height: 844 });
try {
  const { page, errors } = p, h = hands(page), { E } = h;
  page.setDefaultTimeout(15000);
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  // the sheet's width, and what a finger 20 px off a target's centre reaches
  const sheet = (q) => E((q) => {
    const w = document.querySelector('.pw'), r = w.getBoundingClientRect(), body = w.querySelector('.pw-body');
    const reach = [...w.querySelectorAll(q)].filter((x) => x.getClientRects().length).map((x) => {
      x.scrollIntoView({ block: 'center' });
      const b = x.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      return [-20, 20].some((d) => { const e = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, cx + d)), cy); return e && (e === x || x.contains(e)); });
    });
    return { full: Math.round(r.width) === innerWidth && body.scrollWidth - body.clientWidth <= 1, n: reach.length, reach: reach.every(Boolean) };
  }, q);
  for (const [device, find, q, n] of [['core.shaper', 'bass', '.sh-pt', 2], ['core.multiband', 'drum', '.mb-h, .mb-div', 8]]) {
    const at = await h.add(device, find);
    await page.waitForFunction((q) => [...document.querySelectorAll(q)].some((x) => x.getClientRects().length), q);
    const m = await sheet(q), h0 = await h.last();
    ok(m.full && m.n === n && m.reach, `${device}: a sheet the width of the screen, its ${m.n} handles a finger wide`);
    if (device === 'core.shaper') {
      await E(() => document.querySelector('.sh-field').scrollIntoView({ block: 'center' }));
      const f = await spot(E, 0.5, 0.5);
      await page.mouse.click(f.x, f.y);
    } else {
      await E(() => document.querySelector('.mb-band[data-band="mid"] .mb-h[data-side="down"]').scrollIntoView({ block: 'center' }));
      const c = await h.centre('.mb-band[data-band="mid"] .mb-h[data-side="down"]');
      await drag(page, c, { x: c.x + 40, y: c.y });
    }
    const h1 = await h.last();
    ok(h1.n - h0.n === 1 && h1.by === 'you', `...and it takes a touch: one step ("${h1.label}")`);
    void at;
  }
  ok(!ours(errors).length, `390: no page errors${ours(errors).length ? ': ' + ours(errors).slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  ok(false, '390 threw: ' + ((e && e.stack) || e));
}
await p.close();
done();
