// The demo shelf (app/src/core/demos/) in the studio: every demo opens by its link with its own title and no page errors,
// with nothing held (its devices are the studio's own code: devices/trust.js), from the shelf or from a link someone
// else made of it, and from the Song menu, which asks first; and those that need the page's own engine (a pedal in them)
// play there, as loud as a finished song and no louder.
// The documents (valid, seeded, signed, every device resolving, the lanes in range) are test/unit/demos.test.js. What
// they sound like is pinned: tools/golden-test.js renders each one that is a golden scene. Their mixes measured (loudness,
// peaks, each lead against the rest, the key) are the lab: run tools/lab/demos.js when you change one.
import fs from 'node:fs';
import { open, tally } from './pw.js';
import { quickOpts } from './pins.js';
import '../app/src/devices/builtin/index.js';
import { DEMOS, demoById } from '../app/src/core/demo.js';
import { encodeShare } from '../app/src/core/share.js';
import { MORE_DEMOS } from '../app/src/core/demos/index.js';

const t = tally('demos');
const real = (errors) => errors.filter((e) => !/Failed to load resource/.test(e));
const ready = (p) => p.waitForSelector('html[data-ready="1"]', { timeout: 30000 });

const { page, errors, base, close } = await open('/app/', { query: 'demo=night-shift' });
await ready(page);

// Nothing a demo brings is held: Night Shift's three devices and any other demo's are the studio's own code, so they
// play without asking, opened from the shelf (?demo= and the Song menu) or from a link someone else made of the demo
{
  const first = await page.evaluate(() => ({ title: window.overdub.store.get().title, held: window.overdub.trust ? window.overdub.trust.held().length : null, devices: Object.keys(window.overdub.store.get().devices || {}).length, ask: !!document.querySelector('.sh-held') }));
  const links = {};
  for (const d of DEMOS) links[d.id] = (await encodeShare(demoById(d.id), { from: { name: 'Sam' } })).hash;
  const r = await page.evaluate(async (links) => {
    const app = window.overdub, out = [];
    const held = () => (app.trust ? app.trust.held().map((d) => d.id) : null);
    for (const [id, hash] of Object.entries(links)) {
      await app.exporter.openDemo(id);
      const shelf = { title: app.store.get().title, held: held(), devices: Object.keys(app.store.get().devices || {}).length, ask: !!document.querySelector('.sh-held') };
      await app.share.open(hash);
      const link = { held: held(), listening: app.share.listening, ask: !!document.querySelector('.sh-held'), playing: Object.keys(app.store.get().devices || {}).filter((d) => app.devices.getDevice(d)?.source === 'project').length };
      out.push({ id, shelf, link });
    }
    return out;
  }, links);
  const bad = r.filter((x) => x.shelf.title !== demoById(x.id).title || !Array.isArray(x.shelf.held) || x.shelf.held.length || x.shelf.ask || !Array.isArray(x.link.held) || x.link.held.length || x.link.ask || !x.link.listening || x.link.playing !== x.shelf.devices);
  const errs = real(errors);
  t.ok(first.title === 'Night Shift' && first.held === 0 && first.devices === 3 && !first.ask && r.length === DEMOS.length && !bad.length && !errs.length,
    `every shipped demo opens with nothing held (Night Shift's ${first.devices} devices play from ?demo=, the Song menu and someone else's link; so do all ${DEMOS.length} demos' ${r.reduce((n, x) => n + x.shelf.devices, 0)})${bad.length ? `: ${JSON.stringify(bad[0])}` : ''}; no page errors ${errs.slice(0, 3).join(' | ')}`);
}

// the Song menu: Demos opens a list; picking one (and saying yes) replaces the song (and Undo is offered)
{
  await page.click('.sm-btn');
  await page.click('.sm-more');
  const items = await page.$$eval('.sm-demos .sm-i b', (els) => els.map((e) => e.textContent));
  t.ok(DEMOS.every((d) => items.includes(d.title)), 'the Demos list names every demo: ' + items.join(', '));
  await page.click(`.sm-demos .sm-i:has-text("${MORE_DEMOS[2].title}")`);
  await page.click('.sm-confirm .ew-btn-primary');   // (it asks first, the way New song does: ui/export.js)
  await page.waitForFunction((title) => window.overdub.store.get().title === title, MORE_DEMOS[2].title, { timeout: 30000 }).catch(() => {}); // (generous: the Node renders may still be running)
  const now = await page.evaluate(() => window.overdub.store.get().title);
  t.ok(now === MORE_DEMOS[2].title, `picking “${MORE_DEMOS[2].title}” opens it (now “${now}”)`);
  t.ok(!real(errors).length, 'no page errors in the menu ' + errors.slice(0, 3).join(' | '));
}

// every demo by its link (?demo=, a page load each, so three of them: the first, one with guitars, the last)
for (const d of new Set([MORE_DEMOS[0], MORE_DEMOS.find((x) => x.targets === 'metal') || MORE_DEMOS[1], MORE_DEMOS.at(-1)])) {
  const seen = errors.length;
  await page.goto(`${base}/app/?demo=${d.id}`, { waitUntil: 'load' });
  await ready(page);
  const title = await page.evaluate(() => window.overdub.store.get().title);
  const errs = real(errors.slice(seen));
  t.ok(title === d.title && !errs.length, `/app/?demo=${d.id} opens “${title}”, no page errors ${errs.slice(0, 3).join(' | ')}`);
}

// the demos with pedals in them aren't golden scenes (the Node renderer bypasses pedals): the page's own engine plays
// their busiest bars, at a finished song's loudness (tools/golden-test.js holds the others to the same)
{
  const pinned = new Set(Object.keys(JSON.parse(fs.readFileSync(new URL('./golden.json', import.meta.url), 'utf8')).scenes));
  const list = MORE_DEMOS.filter((d) => !pinned.has(`demo:${d.id}`)).map((d) => ({ id: d.id, title: d.title, opts: quickOpts({ name: `demo:${d.id}`, project: d.make(), opts: { to: d.make().loop.end } }) }));
  const r = await page.evaluate(async (list) => {
    const app = window.overdub;
    const { demoById } = await import('/app/src/core/demo.js');
    const { measure } = await import('/app/src/audio/measure.js');
    const out = [];
    for (const { id, opts } of list) {
      app.store.load(demoById(id), { by: 'overdub' });
      const m = measure(await app.engine.render({ from: opts.from, to: opts.to }));
      out.push({ lufs: m.lufs, tp: m.truePeak });
    }
    return out;
  }, list);
  t.ok(list.length > 0, `${list.length} demos play only in the page (${list.map((d) => d.title).join(', ')})`);
  list.forEach((d, i) => t.ok(r[i].lufs >= -13.5 && r[i].lufs <= -8 && r[i].tp <= -1, `${d.title}: beats ${d.opts.from}-${d.opts.to} at ${r[i].lufs} LUFS (-13.5..-8), ${r[i].tp} dBTP (<= -1)`));
}
t.ok(!real(errors).length, 'no page errors ' + real(errors).slice(0, 3).join(' | '));
await close();
t.done();
