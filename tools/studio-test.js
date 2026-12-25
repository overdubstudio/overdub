// The studio's first impression [ui], in one desktop studio and one phone: the welcome card on a first visit (the song's
// credits, the agent, the tour) and never again; Space plays and the playhead moves; every panel opens and draws without
// a page error, sideways scroll or text over text; a kept take and a built band land in view, flash in their author's
// colour and play from the take's first bar; a pill says "waiting for you" while a card waits. (Keys, focus and the "?"
// sheet: a11y-test.js.)
//   node tools/studio-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors, ready } from './one-studio.js';

const T = tally('studio');
const ours = (errors) => pageErrors(errors).filter((e) => !/net::ERR|AudioContext/.test(e));

// Text that draws on top of other text: leaf text elements inside `root` whose visible boxes intersect.
function overlaps(rootSel) {
  const root = document.querySelector(rootSel);
  if (!root) return ['(no ' + rootSel + ')'];
  const vis = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    }
    return true;
  };
  const clipBox = (el) => {
    const r = el.getBoundingClientRect();
    let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (/(hidden|auto|scroll|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) {
        const p = e.getBoundingClientRect();
        x0 = Math.max(x0, p.left); y0 = Math.max(y0, p.top); x1 = Math.min(x1, p.right); y1 = Math.min(y1, p.bottom);
      }
    }
    return x1 - x0 > 1 && y1 - y0 > 1 ? { x0, y0, x1, y1 } : null;
  };
  const texty = [...root.querySelectorAll('*')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && vis(el));
  const boxes = texty.map((el) => ({ el, b: clipBox(el) })).filter((x) => x.b);
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const A = boxes[i], B = boxes[j];
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    const w = Math.min(A.b.x1, B.b.x1) - Math.max(A.b.x0, B.b.x0), hh = Math.min(A.b.y1, B.b.y1) - Math.max(A.b.y0, B.b.y0);
    if (w > 3 && hh > 3) out.push(`"${A.el.textContent.trim().slice(0, 30)}" × "${B.el.textContent.trim().slice(0, 30)}"`);
  }
  return out;
}

// every panel shown in turn: what is empty, too wide, or drawn over
async function everyPanel(page) {
  const out = [], ids = await page.evaluate(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => /guitar/i.test(x.name)); o.ui.select({ track: t.id }); return [...o.ui.panels.values()].filter((p) => p.tab).map((p) => p.id || p.def.id); });
  for (const id of ids) {
    await page.evaluate((i) => window.overdub.ui.show(i), id);
    await frames(page);
    const r = await page.evaluate((i) => { const e = document.querySelector(`[data-panel="${i}"]`); return { drawn: !!e && e.getClientRects().length > 0 && e.childElementCount > 0, over: document.documentElement.scrollWidth - innerWidth }; }, id);
    if (!r.drawn) out.push(`${id} is empty`);
    if (r.over > 0) out.push(`${id} scrolls ${r.over} px sideways`);
    if (['sketch', 'inspector'].includes(id)) out.push(...(await page.evaluate(overlaps, `[data-panel="${id}"]`)).slice(0, 2).map((x) => `${id}: ${x}`));
  }
  return { n: ids.length, out };
}

const S = await oneStudio();
try {
  const { page, errors } = await S.fresh('demo');
  page.setDefaultTimeout(10000);
  const E = (fn, a) => page.evaluate(fn, a);
  const until = (fn, a, timeout = 5000) => page.waitForFunction(fn, a, { timeout }).then(() => true, () => false);
  const CARD = '.ar-welcome:not(.out)';

  /* -------- the welcome */
  const card = await E(() => { const el = document.querySelector('.ar-welcome'); return el && { text: el.textContent, rows: [...el.querySelectorAll('.ar-credits li')].map((li) => `${li.textContent}|${li.querySelector('.by')?.className || ''}`) }; });
  const row = (re) => card?.rows.find((r) => re.test(r)) || '';
  T.ok(/This is Night Shift\./.test(card?.text) && /Space\s*plays it/.test(card.text) && /\|$/.test(row(/came with the song/)) && /Claude\|.*by-agent/.test(row(/Fireflies/)) && /you\|.*by-human/.test(row(/Your takes, in Sketch/)), `a first visit gets the welcome: the song, then its credits, Claude's parts by Claude and your takes by you (${card?.rows.length} rows)`);
  await E(() => { window.overdub.ui.setOpen('right', false); window.overdub.ui.show('history'); });
  await page.click('.ar-welcome button.ar-link-agent');
  const agent = await E((c) => window.overdub.ui.isOpen('right') && window.overdub.ui.active('right') === 'agent' && !!document.querySelector(c), CARD);
  await page.keyboard.press('Space');
  const plays = await until(() => window.overdub.engine.playing && window.overdub.engine.beat > 0.5);
  const x0 = await E(() => document.querySelector('.ar-playhead').getBoundingClientRect().left);
  const moves = await until((x) => document.querySelector('.ar-playhead').getBoundingClientRect().left > x + 2 && document.querySelector('.tp-pos-bar').textContent !== '1.1.1', x0);
  const stays = await E((c) => !!document.querySelector(c + ' .ar-welcome-own'), CARD);
  await page.keyboard.press('Space');
  T.ok(agent && plays && moves && stays && await until(() => !window.overdub.engine.playing), `"ask the agent" opens the Agent tab; Space plays, the playhead and the position move, Space stops; the card is still there after a listen (${[agent, plays, moves, stays]})`);
  await page.click('.ar-welcome-tour');
  const tour = await until((c) => window.overdub.onboard.active && document.querySelector('.ob') && !document.querySelector(c), CARD);
  await E(() => window.overdub.onboard.stop());
  await page.reload({ waitUntil: 'load' });
  await ready(page);
  await frames(page);
  T.ok(tour && !(await page.$('.ar-welcome')), 'the tour starts Take one and the card makes way; it does not come back on the next visit');

  /* -------- every panel */
  const wide = await everyPanel(page);
  T.ok(wide.n >= 10 && !wide.out.length, `1440 px: all ${wide.n} panels open and draw, nothing over anything (${wide.out.slice(0, 4).join('; ') || 'clean'})`);
  await E(() => window.overdub.ui.show('rack'));
  await frames(page);
  const rk = await E(() => { const b = document.querySelector('[data-panel="rack"] .rk-board'), r = b.getBoundingClientRect(), f = [...b.querySelectorAll('.rk-face')].map((x) => x.getBoundingClientRect()); return { n: f.length, cut: f.filter((x) => x.bottom > r.bottom + 1 || x.top < r.top - 1).length, scrolls: b.scrollWidth > b.clientWidth + 4, more: getComputedStyle(document.querySelector('.rk-more-rb')).display !== 'none' }; });
  T.ok(rk.n >= 4 && !rk.cut && (!rk.scrolls || rk.more), `every face of the Guitar chain fits the pane's height, and a chain wider than it shows a "more" edge (${JSON.stringify(rk)})`);

  /* -------- a kept take, then a band around it */
  const view = (ids) => E((ids) => ids.map((id) => {
    const o = window.overdub, sc = document.querySelector('.ar-scroll'), f = o.store.findClip(id), z = o.ui.state.zoom, x = f.clip.start * z.pxPerBeat, y = o.store.get().tracks.findIndex((t) => t.id === f.track.id) * z.trackH;
    return { x: x >= sc.scrollLeft - 1 && x <= sc.scrollLeft + sc.clientWidth - 20, y: y >= sc.scrollTop - 1 && y < sc.scrollTop + sc.clientHeight, flash: o.arranger.flashing(id) || '' };
  }), ids);
  // the scroll glides: look until the first of them is in view, or it never will be
  const seen = async (ids) => { let v; for (let i = 0; i < 40; i++) { v = await view(ids); if (v.every((b) => b.x) && v.some((b) => b.y)) break; await frames(page); } return v; };
  await E(() => { const o = window.overdub, sc = document.querySelector('.ar-scroll'); o.ui.show('arranger'); o.engine.seek(0); o.arranger.zoomTo(0, 8); sc.scrollLeft = sc.scrollWidth; sc.scrollTop = 0; });
  await frames(page);
  const kept = await E(() => { const o = window.overdub, p = o.input.capture.add({ src: 'hum', kind: 'notes', notes: [60, 63, 67, 65].map((n, i) => ({ p: n, t: i, d: 0.9, v: 0.8 })), tempo: o.store.get().tempo }), before = o.store.get().tracks.flatMap((t) => t.clips.map((c) => c.id)), r = o.input.capture.keep(p.id, { newTrack: { name: 'Hum' } }); return { ...r, before }; });
  const [k] = await seen([kept.clip]), human = await E(() => getComputedStyle(document.documentElement).getPropertyValue('--human').trim());
  T.ok(kept.ok && k.x && k.y && k.flash === human, `a kept take scrolls into view and flashes in your colour (${JSON.stringify(k)})`);
  const build = async () => {
    const n = await E((t) => { const o = window.overdub; o.band.open(t); return o.store.history.length; }, { track: kept.track, clip: kept.clip });
    await page.click('.band-go');
    await until((n) => window.overdub.store.history.length > n && [...document.querySelectorAll('.ew-toast')].some((t) => /Band in/.test(t.textContent)), n, 30000);
    await frames(page, 3);
  };
  await E(() => { const sc = document.querySelector('.ar-scroll'); sc.scrollLeft = sc.scrollWidth; });
  await build();
  const band = await E(([seed, before]) => { const o = window.overdub; return { ids: o.store.get().tracks.flatMap((t) => t.clips.map((c) => c.id)).filter((id) => id !== seed && !before.includes(id)), at: o.engine.beat - o.store.findClip(seed).clip.start, playing: o.engine.playing }; }, [kept.clip, kept.before]);
  const bv = await seen(band.ids);
  T.ok(band.playing && band.at >= -0.01 && band.at < 8 && bv.length >= 2 && bv.every((b) => b.x && b.flash) && bv.some((b) => b.y), `Build the band plays the take back from its first bar, its ${bv.length} clips in view and flashing (beat ${band.at.toFixed(2)} of it)`);
  await E(async () => { const o = window.overdub; o.store.undo(); o.engine.stop(); await o.engine.play(32); });
  await build();
  const on = await E(() => { const e = window.overdub.engine, r = { playing: e.playing, beat: e.beat }; e.stop(); return r; });
  T.ok(on.playing && on.beat > 32, `a band built while the song plays leaves the playhead alone (beat ${on.beat.toFixed(2)})`);

  /* -------- "waiting for you" */
  const pills = await E(async () => {
    const o = window.overdub, by = 'mcp:probe', frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), text = (s) => [...document.querySelectorAll(s)].map((p) => p.textContent).join(' | ');
    o.ui.setOpen('right', false); o.presence.join(by, { name: 'Probe' }); o.presence.status('Waiting for your pick…', by);
    await frame();
    const a = text('.ew-presence-pill:not([hidden])');
    o.presence.status('reading the song', by);
    await frame();
    const b = text('.ew-presence-pill:not([hidden])'), t = o.store.get().tracks.find((x) => x.kind === 'instrument'), v = (label, p) => ({ label, ops: [{ type: 'clip.add', track: t.id, clip: { kind: 'notes', start: 64, length: 4, notes: [{ p, t: 0, d: 1, v: 0.8 }] } }] });
    await o.tools.run('propose_variations', { variations: [v('up', 67), v('down', 55)], wait_seconds: 0 }, { by });
    o.presence.status('working on it', by); o.ui.setOpen('right', true); o.ui.show('agent');
    await frame();
    return [a, b, text('.ag-pill.mcp')];
  });
  T.ok(/Probe\s*waiting for you/.test(pills[0]) && !/waiting/.test(pills[1]) && /waiting for you/.test(pills[2]), `an agent waiting on your pick says "waiting for you", a working one doesn't, and one with an A/B card up does (${pills.join(' / ')})`);
  T.ok(!ours(errors).length, `1440 px: no page errors ${ours(errors).slice(0, 3).join(' | ')}`);
  await page.context().close();

  /* -------- a phone */
  const ph = await S.fresh('demo', { width: 390, height: 844, hasTouch: true, isMobile: true });
  const edits = await ph.page.evaluate(async (c) => {
    const o = window.overdub, up = () => !!document.querySelector(c), frame = () => new Promise((r) => setTimeout(r, 50)), a = up();
    o.store.dispatch({ type: 'project.set', patch: { tempo: o.store.get().tempo + 1 } }, { by: 'overdub' }); await frame();
    const b = up();
    o.store.dispatch({ type: 'project.set', patch: { loop: { on: !o.store.get().loop.on } } }, { by: 'you' }); await frame();
    return [a, b, up()];
  }, CARD);
  T.ok(edits.join() === 'true,true,false', `390 px: the welcome shows, an edit by the house leaves it up, your first one puts it away (${edits})`);
  const small = await everyPanel(ph.page);
  T.ok(small.n >= 10 && !small.out.length && !ours(ph.errors).length, `390 px: all ${small.n} panels open with no sideways scroll, nothing over anything, no page errors (${[...small.out, ...ours(ph.errors)].slice(0, 4).join('; ') || 'clean'})`);
} catch (e) {
  T.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
