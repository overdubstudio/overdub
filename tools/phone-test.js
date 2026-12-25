// The studio on a phone [phone]: real fingers (touch points through Chromium's DevTools protocol) in one browser, on
// three phones side by side. The other suites check a phone here and there; the journeys and the sizes of the core
// controls are held here and nowhere else.
//   arrange  the demo song at 390x844: the welcome, the top bar (at 430x932, 390x664 and 360x640 too), the Song menu and
//            its Metronome, the track headers, a clip held for its menu, rename fields; play and stop; a clip tapped, its
//            notes opened by a double tap, a note drawn, moved and swiped past; the bottom sheet, its handle and every tab;
//            the Beat grid and the mixer under a swipe, a tap and a hold. Then turned on its side (844x390, and an
//            iPhone's 750x342): the bar, the headers, Devices, a device window, the song in view however the sheet goes
//   sheets   Devices paged and turned by finger, the pickers; the browser (a tap never swaps an instrument out); the
//            agent asked, heard, kept, its sheet dragged; a take recorded with the touch keys; a share link opened,
//            its ask answered, and left; the tour's strip and the toasts
//   simple   ?view=simple on a blank song: few controls, Find as a bottom sheet, Full studio; the coach strip and its styles
// On every screen: no sideways scroll, no text under 12 px where you'd read it, each core key at least 40 or 44 px, on
// screen, with nothing over it. What is measured and how: tools/phone-kit.js. An iPhone's engine (WebKit) is held to the
// same sizes by tools/compat-test.js. Desktop panels at 390 px: tools/studio-test.js.
//
//   node tools/phone-test.js                  all three
//   ONLY=arrange node tools/phone-test.js     some of them (arrange, sheets, simple)
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';
import { band, fingers, floor, short, topBar } from './phone-kit.js';
import * as Share from '../app/src/core/share.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import { demoProject } from '../app/src/core/demo.js';

const T = tally('phone');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const BAR = [['.tp-play', 40], ['.sm-btn', 40], ['.tp-g-play .tp-btn:first-child', 44], ['.tp-rec', 44], ['.ew-brand', 44], ['.ew-t-panelLeft', 40], ['.ew-t-panelRight', 40]];

/* ------------------------------------------------------------------ one phone, and what a hand does with it */
const Studio = await oneStudio();
async function phone(name, query) {
  const s = await Studio.fresh(query, PHONE), { page } = s, F = await fingers(page), out = [];
  const E = (fn, arg) => page.evaluate(fn, arg);
  const until = (fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const mid = async (sel) => { const r = await page.locator(sel).first().boundingBox({ timeout: 8000 }); return [r.x + r.width / 2, r.y + r.height / 2]; };
  return {
    ...s, F, E, until, mid, out,
    // a tap where the control is; what it did has been drawn
    tap: async (sel) => { const [x, y] = await mid(sel); await page.touchscreen.tap(x, y); await frames(page, 3); },
    // a check: nothing in the list, or said what
    clean: (bad, msg) => out.push([!bad.length, `${msg}${bad.length ? ': ' + bad.slice(0, 5).join('; ') : ''}`]),
    ok: (c, msg) => { out.push([!!c, msg]); return !!c; },
    size: async (width, height) => { await page.setViewportSize({ width, height }); await frames(page, 6); await F.still(); },
    toasts: () => E(() => [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | ')),
    hush: () => E(() => document.querySelectorAll('.ew-toast').forEach((t) => t.remove())),
    errs: () => { const bad = pageErrors(s.errors); out.push([!bad.length, `${name}: no console or page errors${bad.length ? ': ' + bad.slice(0, 3).join(' | ').slice(0, 500) : ''}`]); },
  };
}

// the welcome is where it stays: the arranger's first frame puts it under the top row, and it has slid in
const settled = () => { const c = document.querySelector('.ar-welcome'); return !!c?.style.top && !c.getAnimations().length; };

/* ------------------------------------------------------------------ arrange: the song, its notes, the beat, the mixer */
async function arrange(P) {
  const { page, F, E, tap, until, clean, ok, size, toasts, hush } = P;
  const first = await E(() => document.activeElement?.className || '');
  await until(settled);
  const card = await E(() => {
    const r = (s) => document.querySelector(s)?.getBoundingClientRect(), c = r('.ar-welcome'), t = r('#ew-tab-jam');
    if (!c) return ['no welcome card'];
    const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
    return [c.left < 0 || c.right > innerWidth || c.bottom > innerHeight ? 'the card runs off the screen' : '', c.top < r('[data-panel="arranger"] .ar-bar').bottom || !hit?.closest('#ew-tab-jam') ? 'the card covers the Arrange | Jam row' : ''].filter(Boolean);
  });
  clean([...card, ...(/ew-t-panel/.test(first) ? [`focus starts on ${first}`] : []), ...await short(page, [['.ar-welcome-x', 40], ['.ar-welcome .ar-link', 44, { reach: true }]]), ...await floor(page, '.ar-welcome')],
    'the welcome is whole under the Arrange | Jam row, its links and its close within a finger’s reach');
  await tap('.ar-welcome-x');
  const shut = await until(() => !document.querySelector('.ar-welcome'));

  const bars = [];
  for (const [w, h] of [[430, 932], [390, 664], [360, 640], [390, 844]]) {
    await size(w, h);
    // (380 px and under: stop gives its room to play, which stops too; the title may step its type down)
    for (const x of [...await topBar(page, { title: w < 390 ? 12 : 15, keys: w > 380 ? BAR : BAR.filter(([k]) => !/first-child/.test(k)) }), ...await short(page, [['.ew-region-bottom .ew-tab', 44, { all: true }], ['.ew-grip', 18, { w: 44 }]])]) bars.push(`${w}x${h} ${x}`);
  }
  clean([...bars, ...(shut ? [] : ['the welcome stayed up'])], 'its close puts it away; the top bar and the sheet’s tabs fit four phones (430x932 to 360x640), 40 and 44 px keys, nothing over anything');

  /* ---- the Song menu */
  await tap('.sm-btn');
  const click0 = await E(() => window.overdub.engine.metronome);
  const menu = [...await short(page, [['.ew-pop .sm-i', 44]]), ...await floor(page, '.ew-pop'), ...await E(() => { const r = document.querySelector('.ew-pop')?.getBoundingClientRect(); return !r || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight ? ['the menu runs off the screen'] : []; })];
  await tap('.ew-pop .sm-met');
  const click1 = await E(() => { const on = window.overdub.engine.metronome; window.overdub.engine.metronome = false; return on; });
  if (await page.isVisible('.ew-pop')) await page.keyboard.press('Escape');
  clean([...menu, ...(click1 === !click0 ? [] : ['Metronome didn’t turn the click over'])], 'the Song menu opens on screen, every item 44 px, and a tap on Metronome turns the click on');

  /* ---- the lanes: headers, a held clip's menu, the rename fields */
  const heads = await E(() => {
    const h = document.querySelector('.ar-head').getBoundingClientRect(), b = document.querySelector('.ar-head .ar-hbtns').getBoundingClientRect(), z = window.overdub.ui.state.zoom.trackH, out = [];
    if (h.width > 120 || h.height < 64 || z < 64) out.push(`headers ${h.width} px wide, lanes ${z} px tall`);
    if (b.right > h.right + 0.5) out.push('M and S run out of the header');
    // the section + sits in a 20 px row: every point of the 40 px square that ends at its right edge is the button
    const r = document.querySelector('.ar-secadd').getBoundingClientRect();
    for (let dx = 1; dx < 40; dx += 6) for (let dy = 1; dy < 40; dy += 6) if (!document.elementFromPoint(r.right - dx, r.top + dy)?.closest('.ar-secadd')) { out.push(`the Sections + misses at -${dx},${dy}`); return out; }
    return out;
  });
  clean([...heads, ...await short(page, [['.ar-head .ar-hb-mute', 40], ['.ar-head .ar-hb-solo', 40], ['.ar-tool.ar-follow', 44]]), ...await floor(page, '.ew-region-center')], 'the arranger reads: narrow headers, tall lanes, M, S and the Sections + 40 px, Follow 44 px');
  const clip = await E(() => {
    const o = window.overdub, p = o.store.get(), t = p.tracks.find((x) => x.name === 'Bass'), c = t.clips[0], z = o.ui.state.zoom, sc = document.querySelector('.ar-scroll');
    o.arranger.reveal(c.start);
    const i = p.tracks.indexOf(t); if ((i + 1) * z.trackH > sc.scrollTop + sc.clientHeight) sc.scrollTop = i * z.trackH - 20;
    const r = sc.getBoundingClientRect();
    return { track: t.id, clip: c.id, x: r.left + c.start * z.pxPerBeat - sc.scrollLeft + 40, y: r.top + (i + 0.6) * z.trackH - sc.scrollTop };
  });
  await frames(page, 3);
  await F.down(clip.x, clip.y);
  const held = await until(() => !!document.querySelector('.ek-pop .ek-item'));
  await F.up();
  const cm = held ? await short(page, [['.ek-pop .ek-item', 44]]) : ['no menu'];
  await page.keyboard.press('Escape');
  await E(() => document.querySelectorAll('.ek-pop').forEach((p) => p.remove()));
  const field = async (sel) => { await page.keyboard.press('F2'); await until((s) => document.activeElement === document.querySelector(s), sel, 3000); const bad = await E((s) => { const el = document.querySelector(s); if (!el || document.activeElement !== el) return [`${s} didn’t open`]; const px = parseFloat(getComputedStyle(el).fontSize), h = el.getBoundingClientRect().height; return px >= 16 && h >= 32 ? [] : [`${s} is ${px} px, ${h} tall`]; }, sel); await page.keyboard.press('Escape'); return bad; };
  await E((c) => { const o = window.overdub; o.ui.select({ track: c.track, clip: c.clip, notes: [] }); o.arranger.selectClips([c.clip]); document.querySelector('.ar-scroll').focus(); }, clip);
  const names = await field('.ar-clipinput');
  await E(() => document.querySelector('.ar-rulerwrap').focus());
  await page.keyboard.press('Home');
  names.push(...await field('.ar-secinput'));
  clean([...cm, ...names], 'a finger held on a clip opens its menu, 44 px a row; renaming a clip or a section opens a 16 px field (Safari zooms into less)');
  await E(() => { window.overdub.arranger.selectClips([]); window.overdub.ui.select({ track: null, clip: null, range: null }); document.activeElement?.blur?.(); });

  /* ---- play and stop */
  await tap('.tp-play');
  const heard = await until(() => window.overdub.engine.playing && window.overdub.engine.beat > 0.5 && window.overdub.engine.meters.master.peak > -50);
  await tap('.tp-play');
  const stopped = await until(() => !window.overdub.engine.playing, null, 3000);
  ok(heard && stopped, `a tap on play plays the song, heard on its meter; another stops it (${heard}, ${stopped})`);

  /* ---- a clip's notes: tap, double tap, draw, move, swipe */
  await page.touchscreen.tap(clip.x, clip.y);
  const picked = await until((id) => window.overdub.ui.state.selection.clip === id, clip.clip, 3000);
  await page.waitForTimeout(450);   // (so this tap isn't the first of the double tap below)
  await page.touchscreen.tap(clip.x, clip.y); await page.touchscreen.tap(clip.x, clip.y);
  const opened = await until(() => { const p = document.querySelector('[data-panel="pianoroll"]'); return !!p && !p.hidden && !!p.querySelector('.pr-scroll')?.clientHeight; });
  ok(picked && opened, `a tap on a clip picks it, a double tap opens its notes (${picked}, ${opened})`);
  await frames(page, 4);
  const roll = (id) => E(({ track, clip, id }) => {
    const o = window.overdub, c = o.store.clip(track, clip), m = o.store.get().meter, sc = document.querySelector('[data-panel="pianoroll"] .pr-scroll'), r = sc.getBoundingClientRect(), sp = sc.firstElementChild;
    // the roll's geometry (ui/pianoroll.js): 128 rows, 127 at the top; the spacer spans whole bars past the clip
    const bpb = m[0] * 4 / m[1], rowH = sp.offsetHeight / 128, ppb = sp.offsetWidth / (Math.ceil((c.length + bpb * 2) / bpb) * bpb);
    const used = new Set(c.notes.filter((n) => n.t < 2).map((n) => n.p));
    let p = Math.round(127 - (sc.scrollTop + sc.clientHeight / 2) / rowH);
    while (used.has(p) || used.has(p + 1) || used.has(p - 1)) p--;
    return { p, rowH, ppb, x: r.left - sc.scrollLeft, y: r.top + (127 - p + 0.5) * rowH - sc.scrollTop, l: sc.scrollLeft, t: sc.scrollTop, box: [r.left, r.top, sc.clientWidth, sc.clientHeight], ids: c.notes.map((n) => n.id).join(), note: c.notes.find((n) => n.id === id) || c.notes.at(-1), hist: o.store.history.length };
  }, { ...clip, id });
  const r0 = await roll();
  await page.touchscreen.tap(r0.x + 0.5 * r0.ppb + 3, r0.y);
  await until((n) => window.overdub.store.history.length > n, r0.hist, 3000);
  const drawn = await E(({ track, clip, ids }) => window.overdub.store.clip(track, clip).notes.filter((n) => !ids.split(',').includes(n.id)), { ...clip, ids: r0.ids });
  const n = drawn[0] || { t: 0.5, d: 0.5, p: 0 }, nx = r0.x + (n.t + Math.min(n.d, 0.5) / 2) * r0.ppb;
  await F.drag(nx, r0.y, nx + r0.ppb, r0.y - r0.rowH * 2);
  const r1 = await roll(n.id);
  ok(drawn.length === 1 && n.by === 'you' && n.p === r0.p && Math.abs(r1.note.t - n.t - 1) < 0.3 && r1.note.p === n.p + 2 && r1.hist === r0.hist + 2, `a tap on an empty spot draws a note, yours, and a finger moves it a beat and two rows, a step each (${n.p} at ${n.t} → ${r1.note.p} at ${r1.note.t}, ${r1.hist - r0.hist} steps)`);
  const [bx, by, bw, bh] = r1.box;
  await F.drag(bx + bw * 0.7, by + bh * 0.3, bx + bw * 0.7 - 120, by + bh * 0.3 + 70);
  const r2 = await roll();
  const lane = await E(() => { const o = window.overdub, sc = document.querySelector('.ar-scroll'), r = sc.getBoundingClientRect(), z = o.ui.state.zoom; o.store.undo(); o.store.undo(); sc.scrollLeft = 0; sc.scrollTop = 0; const i = o.store.get().tracks.findIndex((t) => !t.clips.some((c) => c.start < 2)); sc.scrollTop = Math.max(0, (i + 1) * z.trackH - sc.clientHeight); return { i, x: r.left + 200, y: r.top + (i + 0.5) * z.trackH - sc.scrollTop, hist: o.store.history.length, notes: JSON.stringify(o.store.get().tracks).length }; });
  await frames(page, 3);
  await F.drag(lane.x, lane.y, lane.x - 150, lane.y);
  const pan = await E(() => ({ l: Math.round(document.querySelector('.ar-scroll').scrollLeft), range: window.overdub.ui.state.selection.range, hist: window.overdub.store.history.length }));
  ok((r2.l !== r1.l || r2.t !== r1.t) && r2.ids === r1.ids && r2.hist === r1.hist && lane.i >= 0 && pan.l > 60 && !pan.range && pan.hist === lane.hist, `a swipe scrolls the notes and draws none; on an empty lane it scrolls the song (${pan.l} px) and selects nothing`);

  /* ---- the bottom sheet: every tab, then the handle */
  const sheet = () => E(() => ({ open: window.overdub.ui.isOpen('bottom'), h: Math.round(document.querySelector('.ew-region-bottom > .ew-content').getBoundingClientRect().height), top: Math.round(document.querySelector('.ew-grip').getBoundingClientRect().top), reach: !!document.elementFromPoint(innerWidth / 2, document.querySelector('.ew-grip').getBoundingClientRect().top - 14)?.closest('.ew-grip') }));
  await E(() => window.overdub.ui.select({ track: null, clip: null, notes: [] }));
  const tabs = await E(() => [...document.querySelectorAll('.ew-region-bottom .ew-tab')].map((t) => t.id.replace('ew-tab-', '')));
  const bad = tabs.length >= 5 ? [] : [`${tabs.length} tabs`];
  for (const id of tabs) {
    await tap(`#ew-tab-${id}`);
    const shown = await until((id) => { const el = document.querySelector(`[data-panel="${id}"]`), r = el?.getBoundingClientRect(); return !!r && !el.hidden && r.width >= innerWidth - 2 && r.height > 100; }, id, 5000);
    bad.push(...(shown ? [] : [`${id} didn’t open`]), ...await floor(page, '.ew-region-bottom'));
    if (id === 'pianoroll') { const say = await E(() => document.querySelector('.pr-empty-card p')?.textContent || ''); if (!/Tap one/.test(say) || /click/i.test(say)) bad.push(`Notes, empty, says "${say}"`); }
  }
  clean(bad, `a tap on each of the sheet’s ${tabs.length} tabs opens it, the width of the phone, readable`);
  const s0 = await sheet();
  await F.drag(195, s0.top + 10, 195, Math.max(140, s0.top - 260));
  const s1 = await sheet();
  await F.drag(195, s1.top + 10, 195, 824);
  const s2 = await sheet(), left = await short(page, [['.ew-region-bottom .ew-tab', 44]]);
  await tap('.ew-grip');
  const s3 = await sheet();
  await tap('.ew-grip');
  // (not the Mixer's tab: opened in a tall sheet its faders keep that height when the sheet shrinks, an app bug as of
  // December 2026, and the mixer's own checks below would drag a fader that runs off the screen)
  await tap('#ew-tab-sketch');
  const s4 = await sheet();
  clean([...left, ...(s0.reach ? [] : ['the handle’s reach']), ...(s1.open && s1.h > s0.h + 150 ? [] : ['up']), ...(!s2.open ? [] : ['down']), ...(s3.open && s3.h > 150 ? [] : ['tapped']), ...(s4.open ? [] : ['a tab'])], `the sheet’s handle: dragged up it grows (${s0.h} → ${s1.h} px), dragged down it tucks to its tabs, a tap or a tab brings it back`);
  await F.drag(195, s4.top + 10, 195, 464);   // (back to a little under half the screen)

  /* ---- the Beat grid: a swipe scrolls, a tap adds one, a hold paints */
  await E(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => x.clips.some((c) => c.kind === 'drums' || /drum|kit|beat/i.test(x.name))); o.ui.select({ track: t.id, clip: t.clips[0].id, notes: [] }); o.beat.draw(); });
  await until(() => !!document.querySelector('.dg-cellwrap')?.getClientRects().length && window.overdub.drumgrid.scroller().clientHeight > 0);
  await frames(page, 4);
  const grid = () => E(() => { const o = window.overdub, f = o.store.findClip(o.ui.state.selection.clip), r = document.querySelector('.dg-cellwrap').getBoundingClientRect(), sc = o.drumgrid.scroller(), v = sc.getBoundingClientRect(); return { n: f.clip.notes.length, hist: o.store.history.length, rh: o.drumgrid.rowH(), st: Math.round(sc.scrollTop), x: r.left, w: r.width, top: r.top, y: Math.round((v.top + Math.min(v.bottom, innerHeight)) / 2) }; });
  const g0 = await grid();
  await F.drag(g0.x + g0.w * 0.55, g0.y + 50, g0.x + g0.w * 0.55, g0.y - 60);
  const g1 = await grid(), gy = Math.max(g0.y, g1.top + 30);
  await page.touchscreen.tap(g0.x + 6, gy);
  await until((n) => window.overdub.store.history.length > n, g1.hist, 3000);
  const g2 = await grid();
  await E(() => window.overdub.store.undo());
  await hush();
  await F.drag(g0.x + 6, gy, g0.x + 6 + g0.w * 5 / 16, gy, { hold: 520, n: 10 });
  const g3 = await grid(), says = await toasts();
  await E(() => window.overdub.store.undo()); await hush();
  ok(g0.rh >= 32 && g1.n === g0.n && g1.hist === g0.hist && g1.st > g0.st, `a swipe on the Beat grid scrolls its ${g0.rh} px rows (${g0.st} → ${g1.st}) and paints nothing (${g0.n} → ${g1.n} hits)`);
  ok(Math.abs(g2.n - g1.n) === 1 && g2.hist === g1.hist + 1 && Math.abs(g3.n - g1.n) >= 3 && g3.hist === g1.hist + 1 && /Holding a square/.test(says), `a tap on a square changes one hit; a hold, then a drag paints ${Math.abs(g3.n - g1.n)} in one step, and says so the first time`);

  /* ---- the mixer */
  await tap('#ew-tab-mixer');
  const strip = '.mx-strip:not(.mx-master)';
  const keys = [[`${strip} .mx-mute`, 44], [`${strip} .mx-solo`, 44], [`${strip} .mx-arm`, 44], [`${strip} .mx-pan .mk`, 44]];
  // the master, stuck to the right, sits over no strip's S or ●, and a phone with room for one strip shows the next one's edge
  const cut = () => E((strip) => { const m = document.querySelector('.mx-master').getBoundingClientRect(), w = document.querySelector(strip).getBoundingClientRect().width; return [...document.querySelectorAll(`${strip} :is(.mx-solo, .mx-arm)`)].filter((e) => { const r = e.getBoundingClientRect(); return r.left < m.left - 0.5 && r.right > m.left + 0.5; }).map(() => 'the master cuts a key').concat(w < m.left - 40 ? [] : [`a strip takes ${w} of ${m.left} px`]); }, strip);
  const mb = [...await short(page, keys), ...await cut()];
  await size(360, 640); mb.push(...await cut()); await size(390, 844);
  const mix = () => E(() => {
    const o = window.overdub, t = o.store.get().tracks.find((x) => { const r = document.querySelector(`.mx-strip[data-track="${x.id}"]`)?.getBoundingClientRect(); return r && r.left >= 0 && r.right <= innerWidth; }), s = document.querySelector(`.mx-strip[data-track="${t.id}"]`), at = (sel) => { const r = s.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.height]; };
    return { id: t.id, v: [t.gain ?? 0, t.pan ?? 0].join(), gain: t.gain ?? 0, mute: !!t.mute, hist: o.store.history.length, sl: Math.round(document.querySelector('.mx').scrollLeft), fader: at('.mx-track'), pan: at('.mx-pan .mk') };
  });
  await tap(`${strip} .mx-mute`);
  const muted = await E(() => { const o = window.overdub, on = o.store.get().tracks[0].mute; o.store.undo(); return on; });
  clean([...mb, ...(muted ? [] : ['a tap on M didn’t mute the track'])], 'the mixer’s M, S, ● and pan are 44 px, the master over none of them (at 360 px too), and a tap on M mutes');
  const m0 = await mix(), [fx, fy, fh] = m0.fader, [px, py] = m0.pan;
  await F.drag(fx, fy + fh * 0.3, fx, fy - fh * 0.3);
  const told = await toasts();
  await F.drag(px, py + 30, px, py - 30);
  const m1 = await mix();
  await F.drag(fx, fy, fx - 120, fy);
  const m2 = await mix();
  await E(() => { document.querySelector('.mx').scrollLeft = 0; }); await hush(); await frames(page, 3);
  await F.drag(fx, fy, fx, fy - 40, { hold: 450, n: 8 });
  const m3 = await mix(), hint = await toasts();
  await E(() => window.overdub.store.undo()); await hush();
  ok(m1.v === m0.v && m1.hist === m0.hist && /Hold the fader still for a moment to pick it up, then drag/.test(told) && m2.sl > m0.sl && m2.hist === m0.hist, `a swipe over a fader or a pan knob moves neither and says how to; sideways it scrolls the strips (${m0.sl} → ${m2.sl} px; "${told.slice(0, 60)}")`);
  ok(m3.id === m0.id && m3.gain > m0.gain && m3.hist === m0.hist + 1 && /Holding a fader/.test(hint), `held still first, the fader moves (${m0.gain} → ${m3.gain} dB, one step), and the first hold says so`);

  /* ---- on its side: turned, not reopened */
  const side = [['.tp-play', 40], ['.tp-g-play .tp-btn:first-child', 40], ['.tp-rec', 40], ['.tp-kill', 40], ['.sm-btn', 40], ['.ew-t-panelLeft', 40], ['.ew-t-panelRight', 40], ['.ar-head .ar-hb-mute', 40, { size: true }], ['.ar-head .ar-hb-solo', 40, { size: true }], ['.ar-head .ar-hb-arm', 40, { size: true }], ['.ar-tool.ar-follow', 40]];
  const roomy = (b, when) => (b.center >= 100 && b.lanes >= 24 ? [] : [`${when} the song has ${b.center} px, its lanes ${b.lanes}`]);
  const turned = [];
  for (const [w, h] of [[750, 342], [844, 390]]) {
    await size(390, 844); await size(w, h);
    const more = await E(() => { const top = document.querySelector('.ew-top').getBoundingClientRect().height, el = document.querySelector('.ar-hint'), hint = el?.getClientRects().length ? el.textContent : ''; return [...(top <= 60 ? [] : [`the bar is ${top} px tall`]), ...(/click/i.test(hint) ? [`it says "${hint}"`] : [])]; });
    for (const x of [...await topBar(page, { title: 13, keys: side }), ...roomy(await band(page), 'turned'), ...more]) turned.push(`${w}x${h} ${x}`);
  }
  clean(turned, 'turned on its side (844x390, and an iPhone’s 750x342): one row, the title whole, 40 px keys, M S R too, the song in view over the sheet');
  const b0 = await band(page);
  await F.drag(422, b0.sheet + 11, 422, 2);
  const b1 = await band(page);
  await F.drag(422, b1.sheet + 11, 422, b1.sheet + 91);
  const b2 = await band(page), open = await E(() => { const on = window.overdub.ui.isOpen('bottom'); window.overdub.ui.setOpen('bottom', true); return on; });
  clean([...roomy(b1, 'dragged up'), ...(b2.sheet - b1.sheet >= 40 || !open ? [] : [`80 px down moved it ${b2.sheet - b1.sheet}`])], 'on its side the sheet dragged all the way up stops short of the song, and the drag back down moves it');
  await E(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => x.kind === 'instrument' && !x.inserts.length) || o.store.get().tracks[0]; o.ui.select({ track: t.id, clip: null, insert: null }); });
  await tap('#ew-tab-rack');
  await until(() => !!document.querySelector('[data-panel="rack"] .rk-ask'));
  await frames(page, 4);
  const rack = await E(() => {
    const board = document.querySelector('[data-panel="rack"] .rk-board'), d = [...board.querySelectorAll('.kn-dial')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect().width), ask = board.querySelector('.rk-ask');
    // only what a finger can scroll is scrolled; then how much of the key every box around it lets through
    const up = []; for (let p = ask.parentElement; p && p !== document.documentElement; p = p.parentElement) up.push([p, getComputedStyle(p)]);
    for (const [p, cs] of up) { const r = ask.getBoundingClientRect(), pr = p.getBoundingClientRect(); if (/(auto|scroll)/.test(cs.overflowY)) p.scrollTop += Math.max(0, r.bottom - pr.bottom + 2); if (/(auto|scroll)/.test(cs.overflowX)) p.scrollLeft += Math.max(0, r.right - pr.right + 2); }
    const r = ask.getBoundingClientRect(); let top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    for (const [p, cs] of up) if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') { const pr = p.getBoundingClientRect(); top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
    return [...(d.length && Math.min(...d) >= 40 ? [] : [`knobs of ${Math.min(...d)} px`]), ...(bottom - top >= r.height - 1 ? [] : [`${Math.round(bottom - top)} of the agent key's ${Math.round(r.height)} px can be seen`])];
  });
  // a device window: its head is one row, and the device gets the rest; a swipe on a strip scrolls it, a hold moves it
  const kit = await E(() => { const o = window.overdub, r = o.store.dispatch({ type: 'track.add', ref: 'sa', track: { name: 'Studio A', kind: 'instrument', instrument: { device: 'core.drumroom', params: {} } } }, { by: 'you' }); o.plugin.open({ track: r.created.sa, slot: 'instrument' }); return r.created.sa; });
  await until(() => !!document.querySelector('.pw .pk-ctl[data-key="mix_room"] .pk-sl'));
  await frames(page, 4);
  const win = await E(() => { const w = document.querySelector('.pw'), h = (s) => { const e = w.querySelector(s); return e?.getClientRects().length ? e.getBoundingClientRect().height : 0; }, head = h('.pw-head') + h('.pw-bar'); return head <= 72 && h('.pw-body') >= innerHeight * 0.55 && !h('.pw-credit') && !h('.pw-live') ? [] : [`the window's head is ${head} px, the device ${h('.pw-body')} of ${innerHeight}`]; });
  clean([...rack, ...win, ...await short(page, [['.pw .pw-x', 40], ['.pw .pw-pre-n', 40], ['.pw .pw-ab-b', 40]])], 'on its side Devices keeps 40 px knobs and scrolls to the agent’s key; a device window’s head is one row of 40 px keys');
  const room = () => E((id) => { const sl = document.querySelector('.pw .pk-ctl[data-key="mix_room"] .pk-sl'), b = document.querySelector('.pw .pw-body'), r = sl.getBoundingClientRect(), v = b.getBoundingClientRect(), y0 = Math.max(r.top, v.top), y1 = Math.min(r.bottom, v.bottom); return { x: r.left + r.width / 2, y: (y0 + y1) / 2, st: Math.round(b.scrollTop), v: window.overdub.store.track(id).instrument.params?.mix_room ?? null, hist: window.overdub.store.history.length }; }, kit);
  await E(() => document.querySelector('.pw .pk-ctl[data-key="mix_room"] .pk-sl').scrollIntoView({ block: 'center', behavior: 'instant' })); await frames(page, 3);
  const w0 = await room();
  await F.drag(w0.x, w0.y, w0.x, w0.y + (w0.st > 60 ? 130 : -130));
  const w1 = await room();
  await E(() => document.querySelector('.pw .pk-ctl[data-key="mix_room"] .pk-sl').scrollIntoView({ block: 'center', behavior: 'instant' })); await frames(page, 3);
  const w2 = await room();
  await F.drag(w2.x, w2.y, w2.x, w2.y - 30, { hold: 450, n: 8 });
  const w3 = await room();
  ok(w1.v === w0.v && w1.hist === w0.hist && Math.abs(w1.st - w0.st) >= 40 && w3.v != null && w3.v !== w2.v && w3.hist === w2.hist + 1, `in a device window a thumb that starts on a slider scrolls (${w0.st} → ${w1.st} px) and turns nothing; held first, it moves it, in one step (${w2.v ?? 'default'} → ${w3.v})`);
}

/* ------------------------------------------------------------------ sheets: devices, browser, agent, record, a link */
async function sheets(P) {
  const { page, F, E, tap, until, clean, ok, hush } = P;
  await until(settled);
  await tap('.ar-welcome-x');
  /* ---- Devices: a device a page, turned by a finger that holds first */
  await E(() => { const o = window.overdub, t = o.store.get().tracks[0]; o.store.dispatch(['core.crush', 'core.drive', 'core.rooms'].map((device) => ({ type: 'insert.add', track: t.id, insert: { device } })), { by: 'you' }); o.ui.select({ track: t.id }); });
  await tap('#ew-tab-rack');
  await until(() => document.querySelectorAll('[data-panel="rack"] .rk-card').length >= 4);
  const paged = [], seen = [];
  for (let i = 0; i < 4; i++) {
    await F.still(); await frames(page, 3);
    const d = await E(() => {
      const board = document.querySelector('[data-panel="rack"] .rk-board'), br = board.getBoundingClientRect(), out = [];
      const card = [...board.querySelectorAll('.rk-card')].find((c) => { const r = c.getBoundingClientRect(); return r.right > br.left + 2 && r.left < br.right - 2; });
      if (!card) return { name: '', out: ['a blank page'] };
      const f = card.querySelector('.rk-face'), r = f.getBoundingClientRect(), z = parseFloat(getComputedStyle(f).zoom) || 1, cr = card.querySelector('.rk-cap').getBoundingClientRect();
      const px = (sel) => Math.min(99, ...[...card.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => parseFloat(getComputedStyle(e).fontSize) * z));
      const dial = Math.min(...[...card.querySelectorAll('.kn-dial')].map((x) => x.getBoundingClientRect().width));
      const vs = [...card.querySelectorAll('.kn-v')].map((e) => e.getBoundingClientRect()).filter((x) => x.width);
      if (r.left < br.left - 0.5 || r.right > br.right + 0.5 || r.width < br.width * 0.6) out.push(`its face is ${Math.round(r.width)} of ${Math.round(br.width)} px`);
      if (dial < 44 || px('.kn-l') < 12 || px('.kn-v') < 12) out.push(`knob ${dial}, label ${px('.kn-l')}, value ${px('.kn-v')} px`);
      if (vs.some((a, i) => vs.slice(i + 1).some((b) => Math.abs(a.top - b.top) < 4 && a.right > b.left - 3 && b.right > a.left - 3))) out.push('its readouts touch');
      if (cr.top - br.top + r.top - cr.bottom > 24) out.push('empty wood over it');
      const l = card.querySelector('.rk-line'), lr = l?.getBoundingClientRect();
      if (l && (lr.left < br.left - 0.5 || lr.right > br.right + 0.5 || [...l.children].some((e) => parseFloat(getComputedStyle(e).fontSize) < 12))) out.push('the line under it runs off');
      return { name: card.querySelector('.rk-name').textContent, out };
    });
    seen.push(d.name); paged.push(...d.out.map((x) => `${d.name}: ${x}`));
    if (i < 3) await tap('[data-panel="rack"] .rk-more-rb svg');
  }
  clean([...paged, ...(new Set(seen).size === 4 ? [] : [`paged ${seen}`]), ...await floor(page, '.ew-region-bottom'), ...await short(page, [['[data-panel="rack"] .rk-card .rk-ib', 44, { size: true }]])], `Devices pages one whole device at a time (${seen.join(', ')}), 44 px knobs and keys, 12 px words apart from each other`);
  const knob = () => E(() => { const b = document.querySelector('[data-panel="rack"] .rk-board'), br = b.getBoundingClientRect(); let k = b.querySelector('.kn[data-probe]'); if (!k) { k = [...b.querySelectorAll('.kn')].find((x) => { const d = x.querySelector('.kn-dial'), r = d?.getBoundingClientRect(); return r && r.left >= br.left && r.right <= br.right && r.top >= br.top && r.bottom <= innerHeight - 60 && d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }); k.dataset.probe = '1'; } const r = k.querySelector('.kn-dial').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, v: parseFloat(k.style.getPropertyValue('--kv')), hist: window.overdub.store.history.length }; });
  const k0 = await knob(), dir = k0.v > 0.5 ? 48 : -48;
  await F.drag(k0.x, k0.y, k0.x, k0.y + dir);
  const k1 = await knob();
  await F.drag(k1.x, k1.y, k1.x, k1.y + dir, { hold: 450 });
  const k2 = await knob();
  const moved = Math.abs(k2.v - k1.v);
  ok(k1.v === k0.v && k1.hist === k0.hist && moved > 0.08 && moved < 0.25 && k2.hist === k1.hist + 1, `a finger dragged over a device knob turns nothing; held still first, 48 px move it ${(moved * 100).toFixed(0)}% of its range (half a mouse’s), in one step`);
  await tap('[data-panel="rack"] .rk-track');
  const picks = await short(page, [['.ew-pop .rk-mi', 44]]);
  await page.keyboard.press('Escape'); await until(() => !document.querySelector('.ew-pop'), null, 3000);
  await tap('[data-panel="rack"] .rk-head .rk-hb:not(.btn-txt):not(.ew-btn-agent)');
  await until(() => !!document.querySelector('.rk-picker .rk-q'), null, 3000);
  picks.push(...await E(() => { const q = document.querySelector('.rk-picker .rk-q'); return q && document.activeElement !== q && document.activeElement?.closest('.ew-pop') && parseFloat(getComputedStyle(q).fontSize) >= 16 ? [] : ['Add an effect’s search takes focus (the keyboard covers the list), or is under 16 px']; }));
  await page.keyboard.press('Escape');
  const studioA = await E(() => { const o = window.overdub, r = o.store.dispatch({ type: 'track.add', ref: 'sa', track: { name: 'Studio A', kind: 'instrument', instrument: { device: 'core.drumroom', params: {} } } }, { by: 'you' }); o.ui.select({ track: r.created.sa, insert: null }); return r.created.sa; });
  await until(() => !!document.querySelector('[data-panel="rack"] .rk-inst .rk-face .ewf-menu select'));
  await frames(page, 4);
  picks.push(...await short(page, [['[data-panel="rack"] .rk-inst .rk-face .ewf-menu select', 44, { reach: true, into: true }], ['[data-panel="rack"] .rk-inst .rk-face .ms-b', 44, { reach: true, into: true }]]));
  clean(picks, 'the track picker’s rows and Studio A’s menu and lever are 44 px; Add an effect opens with no keyboard over its list');

  /* ---- the browser: a tap tries a sound, and never swaps a drum kit for a synth */
  await tap('.ew-t-panelLeft');
  await until(() => window.overdub.ui.isOpen('left'));
  await F.still();
  const full = await E(() => { const r = document.querySelector('.ew-region-left').getBoundingClientRect(), say = document.querySelector('.br-target')?.textContent || ''; return [...(r.top <= 0 && r.bottom >= innerHeight && r.width >= innerWidth - 1 ? [] : ['it isn’t the whole screen']), ...(/^Tap tries a kit on Studio A\./.test(say) && !/drag|click/i.test(say) ? [] : [`it says "${say}"`])]; });
  clean([...full, ...await short(page, [['.ew-region-left .ew-sheet-x', 44], ['.ew-region-left .ew-tab', 44]]), ...await floor(page, '.ew-region-left')], 'the browser opens over the whole phone, 44 px close and tabs, and says what a tap does');
  const at = () => E((id) => { const o = window.overdub, ts = o.store.get().tracks; return { n: ts.length, hist: o.store.history.length, kit: o.store.track(id).instrument.device, last: ts.at(-1).instrument?.device, id: ts.at(-1).id, ask: [...document.querySelectorAll('.ek-pop .ek-item')].map((b) => b.textContent).join(' / '), line: document.querySelector('.br-target')?.textContent || '' }; }, studioA);
  const row = async (id) => { const sel = `.br-row[data-device="${id}"]`; await E((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), sel); await frames(page); await tap(sel); };
  const d0 = await at();
  await row('core.wavetable');
  await until(() => !!document.querySelector('.ek-pop .ek-item'), null, 3000);
  const d1 = await at();
  await tap('.ek-pop .ek-item');
  await until((n) => window.overdub.store.get().tracks.length > n, d0.n, 3000);
  const d2 = await at();
  ok(/^New track with Light Table.* \/ On Studio A anyway/.test(d1.ask) && d1.hist === d0.hist && d1.kit === 'core.drumroom' && d2.n === d0.n + 1 && d2.last === 'core.wavetable' && d2.kit === 'core.drumroom', `a tap on a synth with a drum track picked asks, a new track first, and changes nothing until you say (${d1.ask})`);
  await E((id) => window.overdub.ui.select({ track: id, insert: null }), d2.id); await frames(page, 3);
  const d3 = await at();
  await row('core.keys');
  await until((id) => window.overdub.store.track(id).instrument.device === 'core.keys', d2.id, 3000);
  const d4 = await at(), keep = await short(page, [['.br-target .br-keep', 40], ['.br-target .br-back', 40, { w: 30 }]]);
  await tap('.br-target .br-back');
  await until((id) => window.overdub.store.track(id).instrument.device === 'core.wavetable', d2.id, 3000);
  const d5 = await at();
  clean([...keep, ...(d4.last === 'core.keys' && d4.hist === d3.hist && !d4.ask && /^Trying /.test(d4.line) ? [] : [`trying: ${JSON.stringify(d4)}`]), ...(d5.last === 'core.wavetable' && d5.hist === d3.hist ? [] : [`Back: ${d5.last}`])], 'on a pitched track a tap tries the sound, with Keep and Back in reach; Back puts the old one back, nothing in History');
  await tap('#ew-tab-inspector');
  const insp = await floor(page, '.ew-region-left');
  await tap('.ew-region-left .ew-sheet-x');
  const gone = await until(() => !window.overdub.ui.isOpen('left') && !document.querySelector('.ew-region-left').getClientRects().length, null, 3000);
  clean([...insp, ...(gone ? [] : ['the close didn’t close it'])], 'the Inspector beside it reads, and the close key closes the sheet');

  /* ---- the agent: asked, heard, kept; its sheet dragged */
  await E(() => { const o = window.overdub, b = o.store.get().tracks.find((x) => x.name === 'Bass'); o.ui.select({ track: b.id, clip: b.clips[0].id, notes: [] }); });
  const ag = () => E(() => { const el = document.querySelector('.ew-region-right'), r = el.getBoundingClientRect(), g = el.querySelector('.ew-agent-grip')?.getBoundingClientRect(), l = document.querySelector('.ar-lanewrap').getBoundingClientRect(); return { open: window.overdub.ui.isOpen('right') && !!el.getClientRects().length, top: Math.round(r.top), foot: r.bottom >= innerHeight && r.width >= innerWidth - 1, lanes: Math.round(Math.min(l.bottom, r.top) - l.top), gy: g ? g.top + g.height / 2 : 0 }; });
  await tap('.ew-t-panelRight');
  await F.still();
  const a0 = await ag();
  clean([...(a0.open && a0.foot && a0.top >= 844 * 0.2 && a0.top <= 844 * 0.42 && a0.lanes > 40 ? [] : [`the sheet: ${JSON.stringify(a0)}`]), ...await short(page, [['.ew-region-right .ew-sheet-x', 44], ['.ew-region-right .ew-tab', 44, { w: 36 }], ['.ag-hbtn', 40], ['.ag-ctx-x', 40, { reach: true }], ['.ag-send', 40]]), ...await floor(page, '.ew-region-right')], `the agent opens at about 70% of the height (from ${a0.top} px), the lanes in view over it, its keys in reach`);
  await tap('.ag-input');
  await page.keyboard.type('Make this groove more');
  await tap('.ag-send');
  const offered = await until(() => !!document.querySelector('.ag-vars .ag-take .ag-keep'), null, 20000);
  await F.still();
  const cards = offered ? [...await short(page, [['.ag-vars .ag-hold', 40, { into: true }], ['.ag-vars .ag-keep', 40, { into: true }], ['.ag-card-foot .ag-link', 40, { into: true }]]), ...await floor(page, '.ew-region-right')] : ['no takes came'];
  clean(cards, 'asked by finger, the agent answers with takes to hear, keep or refuse, 40 px each');
  const hold = '.ag-vars .ag-take:not(.ag-take-orig) .ag-hold', on = () => E(() => !!document.querySelector('.ag-take.on'));
  await E((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), hold); await hush(); await frames(page, 3);
  await tap(hold);
  const h1 = await until(() => !!document.querySelector('.ag-take.on') && window.overdub.engine.playing, null, 3000), t1 = Date.now(), tip = await E(() => [...document.querySelectorAll('.ag-take-tip')].map((e) => e.textContent).join(''));
  const h2 = await until(() => !document.querySelector('.ag-take.on'), null, 4000), ms = Date.now() - t1;
  await F.down(...await P.mid(hold));
  await until(() => !!document.querySelector('.ag-take.on'), null, 3000);
  await page.waitForTimeout(700);
  const h3 = await on();
  await F.up();
  const h4 = await until(() => !document.querySelector('.ag-take.on'), null, 1200);
  ok(h1 && h2 && ms > 1000 && /hold to keep listening/i.test(tip) && h3 && h4, `a tap on Hold to hear plays the take two seconds and lets go by itself; held, it plays until the finger lifts (${ms} ms; ${[h1, h2, h3, h4]})`);
  const l0 = await E(() => window.overdub.store.history.length), keepSel = '.ag-vars .ag-take:not(.ag-take-orig) .ag-keep';
  await E((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), keepSel); await frames(page, 3);
  await tap(keepSel);
  const kept = await until((n) => window.overdub.store.history.length === n + 1 && window.overdub.store.history.at(-1).by === 'claude' && !window.overdub.agent.busy, l0, 20000);
  await tap('#ew-tab-history');
  const hist = [...await short(page, [['.hi-filters .hi-filter', 40, { reach: true }], ['.hi-row .hi-undo', 40, { reach: true, into: true }]]), ...await floor(page, '.ew-region-right')];
  await tap('.hi-row .hi-undo');
  const undone = await until((n) => window.overdub.store.history.length !== n + 1 || window.overdub.store.history.at(-1).by !== 'claude', l0, 3000);
  clean([...hist, ...(kept ? [] : ['Keep didn’t put it in as Claude’s']), ...(undone ? [] : ['Undo this did nothing'])], 'a tap on Keep puts the take in the song, signed by Claude, in one step; History undoes it by finger');
  await tap('.ew-region-right .ew-tab');
  const a1 = await ag();
  await F.drag(195, a1.gy, 195, Math.max(4, a1.gy - 300));
  const a2 = await ag();
  await F.drag(195, a2.gy, 195, 834);
  const down = await until(() => !window.overdub.ui.isOpen('right'), null, 3000);
  await F.still();
  await tap('.ew-t-panelRight'); await F.still();
  const a3 = await ag();
  await tap('.ew-region-right .ew-sheet-x');
  ok(a2.top <= 2 && down && a3.open && Math.abs(a3.top - a0.top) <= 4 && await until(() => !window.overdub.ui.isOpen('right'), null, 3000), `the agent’s sheet: dragged up it takes the whole height, dragged down it closes, and it comes back at ${a3.top} px; its × closes it`);

  /* ---- record: the touch keys, onto the track that's picked */
  await E(() => { const o = window.overdub; o.ui.setOpen('right', false); o.store.dispatch({ type: 'project.set', patch: { tempo: 200 } }, { by: 'you' }); const t = o.store.dispatch({ type: 'track.add', ref: 'k', track: { name: 'Touch', instrument: { device: 'core.keys' } } }, { by: 'you' }).created.k; o.ui.select({ track: t, clip: null }); window.__t = t; });
  await hush();
  await tap('#ew-tab-sketch');
  const rec = [];
  for (const m of ['tap', 'hum', 'play']) {
    await tap(`.sk-mode[data-mode="${m}"]`);
    await until((m) => window.overdub.input.mode === m || !!document.querySelector(`.sk-mode[data-mode="${m}"][aria-selected="true"]`), m, 3000);
    await frames(page, 4);
    // each pad and the dial whole over the pinned Record row
    rec.push(...await floor(page, '[data-panel="sketch"]'), ...(m === 'play' ? await short(page, [['[data-panel="sketch"] .sk-tk-bar .ew-snap-p', 44, { reach: true }]]) : await E((m) => { const foot = document.querySelector('[data-panel="sketch"] .sk-foot').getBoundingClientRect(), els = [...document.querySelectorAll(`[data-panel="sketch"] ${m === 'tap' ? '.sk-pad' : '.sk-spiral'}`)].filter((x) => x.getClientRects().length); return els.length && els.every((x) => { const r = x.getBoundingClientRect(); return r.bottom <= foot.top + 0.5 && x.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 3)); }) ? [] : [`${m}: the Record row covers it`]; }, m)));
    if (m === 'hum') rec.push(...await short(page, [['[data-panel="sketch"] .sk-head .sk-opts :is(.sk-chip, .sk-seg button)', 44, { reach: true }]]));
  }
  clean(rec, 'Sketch’s pads and dial sit whole over its Record row; its chips and the line over the touch keys are 44 px to a finger');
  await tap('.tp-rec');
  const counted = await until(() => window.overdub.input.recorder.state === 'count', null, 5000);
  const rolling = await until(() => window.overdub.input.recorder.state === 'rec' && window.overdub.engine.playing, null, 8000);
  const [kx, ky] = await P.mid('.sk-tk-k'), pitch = await E(() => +document.querySelector('.sk-tk-k').dataset.p);
  await F.down(kx, ky); await page.waitForTimeout(250); await F.up();
  await page.waitForTimeout(300);
  const recKeys = await short(page, [['.tp-rec', 44], ['.tp-play', 40]]);
  await tap('.tp-play');
  const took = await until(() => window.overdub.input.recorder.state === 'idle' && window.overdub.store.track(window.__t).clips.length === 1, null, 5000);
  const take = await E(() => { const t = window.overdub.store.track(window.__t), c = t.clips[0]; return { notes: (c?.notes || []).map((n) => [n.p, n.by, +n.d.toFixed(2)]), hist: window.overdub.store.history.at(-1)?.by, playing: window.overdub.engine.playing }; });
  clean([...recKeys, ...(counted && rolling && took ? [] : [`count ${counted}, rolling ${rolling}, in the song ${took}`]), ...(take.notes.length === 1 && take.notes[0][0] === pitch && take.notes[0][1] === 'you' && take.notes[0][2] > 0.1 && !take.playing ? [] : [`the take: ${JSON.stringify(take)}`])], 'a tap on ● counts in and records the touch keys onto the picked track; a tap on play stops it, and the note is in the song, yours');

  /* ---- a share link, and its ask */
  const sam = demoProject(); sam.title = 'Late Bus';
  sam.devices['sam.half'] = { id: 'sam.half', name: 'Half Measure', kind: 'effect', cat: 'utility', blurb: 'half', params: [], kernel: '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.5; R[i] *= 0.5; } } }; } })', by: 'you', version: 1 };
  sam.tracks[0].inserts = [{ id: 'fx_half01', device: 'sam.half', on: true, params: {}, by: 'you' }];
  const { hash } = await Share.encodeShare(sam, { from: { name: 'Sam' } });
  const mine = await E(() => window.overdub.store.get().title);
  await hush();
  await E((h) => { window.overdub.engine.stop(); location.hash = h; }, hash);
  const arrived = await until(() => !!document.querySelector('.sh-banner .sh-play') && window.overdub.store.get().title === 'Late Bus');
  const link = arrived ? [] : ['the link didn’t open'];
  const lanes = (min) => E((min) => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(), b = r('.sh-banner'), l = r('.ar-lanewrap'), sheet = r('.ew-region-bottom'), px = Math.round(Math.min(l.bottom, sheet.top, innerHeight) - Math.max(l.top, b.bottom)); return [...(b.top >= r('.ew-top').bottom - 1 ? [] : ['the strip is over the top bar']), ...(px >= min ? [] : [`${px} px of lanes in view`])]; }, min);
  link.push(...await lanes(40), ...await short(page, [['.sh-play', 40], ['.sh-off', 40]]), ...await floor(page, '.sh-banner'));
  clean(link, 'a share link opens with its question under the top bar, both answers 40 px on screen, and the lanes still in view');
  await tap('.sh-off');
  await until(() => !document.querySelector('.sh-play'), null, 3000);
  await frames(page, 4);
  const said = await E(() => { const o = window.overdub, b = document.querySelector('.sh-banner')?.getBoundingClientRect(); return [...(b && b.height <= 56 ? [] : [`the strip is ${b?.height} px`]), ...(o.trust.held().length === 1 && !o.devices.getDevice('sam.half') ? [] : ['its device isn’t held'])]; });
  said.push(...await lanes(await E(() => window.overdub.ui.state.zoom.trackH)), ...await short(page, [['.sh-fork', 40], ['.sh-leave', 40]]), ...await floor(page, '.sh-banner'));
  await tap('.sh-leave');
  const home = await until((t) => window.overdub.store.get().title === t && !document.querySelector('.sh-banner'), mine, 5000);
  clean([...said, ...(home ? [] : ['Back didn’t give your song back'])], 'answered with Keep them off, the strip is one line, the device stays off, and Back gives your own song back');

  /* ---- the tour's strip, and toasts */
  await hush();
  await E(() => { const ob = window.overdub.onboard; ob.start({ force: true, restart: true }); if (ob.step === 'listen') ob.skip(); window.overdub.ui.toast('Probe: a take is in.', { ms: 20000, action: { label: 'Undo', run() { window.__undid = true; } } }); });
  await frames(page, 6);
  const tour = await E(() => { const c = document.querySelector('.ob:not(.out)'), r = c?.getBoundingClientRect(), s = document.querySelector('.ew-region-bottom').getBoundingClientRect(), l = document.querySelector('.ar-lanewrap').getBoundingClientRect(); return !c ? ['no tour'] : [...(c.classList.contains('ob-strip') && r.height <= 120 && r.bottom <= s.top + 1 && r.top - l.top >= 80 ? [] : [`the strip: ${r.height} px, ends at ${r.bottom}, the sheet from ${s.top}`]), ...([...document.querySelectorAll('.ew-toasts .ew-toast')].some((t) => t.getClientRects().length) || !/Probe: a take is in/.test(c.querySelector('.ob-said')?.textContent || '') ? ['the toast floats over the song'] : [])]; });
  if (!tour.length) await tap('.ob .ob-said-act');
  if (!await E(() => !!window.__undid)) tour.push('its Undo did nothing');
  tour.push(...await short(page, [['.ob .ob-x', 40], ['.ob .ob-mini-row > .ew-btn', 40]]));
  await tap('.ob .ob-t');
  tour.push(...await short(page, [['.ob .ob-x', 40], ['.ob .ob-skip', 40], ['.ob .ob-acts .ew-btn', 40], ['.ob .ob-fold', 40]]), ...await floor(page, '.ob'));
  await E(() => window.overdub.onboard.stop());
  clean(tour, 'the tour is a strip over the sheet with the lanes in view, says a toast itself, and opens to a whole card, 40 px keys');
  const ts = await E(async () => { const u = window.overdub.ui, up = () => [...document.querySelectorAll('.ew-toast:not(.out)')]; u.toast('Probe: again'); u.toast('Probe: again', { action: { label: 'Undo', run() {} } }); u.toast('Probe: again'); const n = up().filter((t) => /again/.test(t.textContent)).length; for (const x of ['one', 'two']) u.toast(`Probe: ${x}`); const t = u.toast('Probe: three', { action: { label: 'Undo', run() {} } }); const through = [getComputedStyle(t).pointerEvents, getComputedStyle(t.querySelector('button')).pointerEvents].join(); for (let i = 0; i < 20 && up().length > 2; i++) await new Promise((r) => setTimeout(r, 50)); return { n, through, up: up().map((x) => x.textContent).join(' | '), many: up().length }; });
  ok(ts.n <= 2 && ts.many <= 2 && /three/.test(ts.up) && ts.through === 'none,auto', `a phone shows two toasts at most, the newest among them, and a finger goes through all but their buttons (${ts.up})`);
}

/* ------------------------------------------------------------------ simple: a blank song, Find, and the coach strip */
async function simple(P) {
  const { page, E, tap, until, clean } = P;
  const first = await E(() => {
    const seen = [...document.querySelectorAll('button, a[href], a[role], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=slider], [role=spinbutton]')].filter((e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return e.getClientRects().length && !e.closest('[inert]') && r.width && r.height && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && cs.visibility !== 'hidden' && Number(cs.opacity) > 0; });
    const vis = (e) => !!e?.getClientRects().length && getComputedStyle(e).visibility !== 'hidden', o = window.overdub;
    return [...(o.ui.workspace.view() === 'simple' && !o.store.get().tracks.length ? [] : ['not the simple view on a blank song']), ...(seen.length <= 18 ? [] : [`${seen.length} controls`]), ...([...document.querySelectorAll('.ew-top .sm-btn')].some(vis) || [...document.querySelectorAll('[data-panel="transport"] .tp-lab')].some((x) => vis(x) && /^(Tempo|Key)$/.test(x.textContent.trim())) ? ['the Song menu, Tempo or Key is on the bar'] : [])];
  });
  clean([...first, ...await short(page, [['.tp-g-play .tp-btn:first-child', 40], ['.tp-play', 40], ['.tp-rec', 40], ['.ew-t-panelRight', 40], ['.ws-find-btn', 40], ['.tp-title', 16]]), ...await floor(page, '.ew-shell')], 'the simple view: 18 controls or fewer, its top row 40 px and on screen, the rest in Find');
  await tap('.ws-find-btn');
  await until(() => [...document.querySelectorAll('input')].some((i) => /^Find anything/.test(i.placeholder || '') && i.getClientRects().length));
  await P.F.still();
  const find = await E(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => /^Find anything/.test(i.placeholder || '') && i.getClientRects().length);
    if (!inp) return ['Find didn’t open'];
    let b = inp.parentElement; while (b !== document.body && !(b.getAttribute('role') === 'dialog' || ['fixed', 'absolute'].includes(getComputedStyle(b).position))) b = b.parentElement;
    b.dataset.probe = 'find';
    const r = b.getBoundingClientRect(), t = b.innerText, at = [/Full studio/, /\bSong\b/, /Tempo/, /\bKey\b/].map((x) => t.search(x)), make = t.search(/(^|\n)Make(\n|$)/);
    return [...(r.left >= 0 && r.right <= innerWidth && Math.abs(innerHeight - r.bottom) <= 2 && r.height <= innerHeight * 0.7 + 1 ? [] : [`the sheet is ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`]), ...(at.every((x) => x >= 0 && (make < 0 || x < make)) ? [] : [`its first rows: ${at}, Make at ${make}`]), ...(parseFloat(getComputedStyle(inp).fontSize) >= 16 ? [] : ['its field is under 16 px'])];
  });
  if (!find.length) find.push(...await short(page, [['[data-probe="find"] .ws-row', 40, { w: 40 }]]), ...await floor(page, '[data-probe="find"]'));
  await tap('.ws-q-view');
  const whole = await until(() => window.overdub.ui.workspace.view() === 'full' && !document.querySelector('[data-probe="find"]')?.getClientRects().length, null, 5000);
  clean([...find, ...(whole ? [] : ['Full studio didn’t open it'])], 'Find is a bottom sheet, 70% of the screen at most, 40 px rows and a 16 px field, and its Full studio opens the full studio');

  // a beat tapped on the stage (the pads' own path), landed, and the coach strip docks over the song
  await E(() => { const st = window.overdub.start, t0 = performance.now(); st.open({ kind: 'tap' }); for (let r = 0; r < 3; r++) for (const [b, row] of [[0, 'kick'], [1, 'snare'], [2, 'kick'], [2.5, 'kick'], [3, 'snare']]) st.tap(row, t0 + (r * 4 + b) * 600); st.done(); });
  await until(() => window.overdub.store.get().tracks.some((t) => t.clips.length));
  await E(() => window.overdub.start.close({ to: 'song' }));
  await until(() => !!document.querySelector('.cs .cs-go')?.getClientRects().length);
  await P.F.still();
  const strip = [...await short(page, [['.cs .cs-go', 44]]), ...await floor(page, '.cs')];
  await E(() => window.overdub.coach.go('band'));
  await frames(page, 4);
  await tap('.cs .cs-go');
  await until(() => !!document.querySelector('.cs-sheetwrap .cs-go')?.getClientRects().length);
  // (the sheet is drawn again as its styles come in)
  await until(() => { const k = document.querySelector('.cs-sheetwrap .cs-go'), r = k?.getBoundingClientRect(); return !!r && k.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, null, 5000);
  strip.push(...await E(() => { const r = document.querySelector('.cs-sheetwrap')?.getBoundingClientRect(); return r && Math.abs(innerHeight - r.bottom) <= 1 && r.height <= innerHeight * 0.7 + 1 && r.left >= 0 && r.right <= innerWidth ? [] : [`the styles' sheet: ${r && [r.top, r.bottom].map(Math.round)}`]; }), ...await short(page, [['.cs-sheetwrap .cs-go', 44]]), ...await floor(page, '.cs-sheetwrap'));
  await tap('.cs-sheetwrap .cs-x');
  if (!await until(() => !document.querySelector('.cs') && window.overdub.ui.state.coach === null, null, 3000)) strip.push('× didn’t end the run');
  clean(strip, 'after a beat the coach strip docks, its key 44 px; the band’s styles are a bottom sheet with Keep on screen, and × ends it');
}

/* ------------------------------------------------------------------ run: the three phones side by side */
const PHONES = [['arrange', arrange, 'demo'], ['sheets', sheets, 'demo&agent=mock&fast'], ['simple', simple, 'view=simple']];
try {
  const lines = await Promise.all(PHONES.filter(([n]) => !ONLY.length || ONLY.includes(n)).map(async ([name, fn, query]) => {
    const t0 = Date.now();
    let P;
    try { P = await phone(name, query); await fn(P); } catch (e) { (P ??= { out: [] }).out.push([false, `${name}: the run finished (${String(e?.stack || e).split('\n').slice(0, 4).join(' ')})`]); }
    P.errs?.();
    await P.close?.();
    return { name, secs: (Date.now() - t0) / 1000, out: P.out };
  }));
  for (const { name, secs, out } of lines) { console.log(`\n${name}`); for (const [c, msg] of out) T.ok(c, msg); T.note(`${secs.toFixed(1)} s`); }
} finally { await Studio.close(); }
T.done();
