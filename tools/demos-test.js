// The demo shelf (app/src/core/demos/) in the studio: every demo opens by its link with its own title and no page errors,
// with nothing held (its devices are the studio's own code: devices/trust.js), from the shelf or from a link someone
// else made of it, and from the Song menu, which asks first; and one that needs the page's own engine (a pedal in it)
// plays there.
// The documents (valid, seeded, signed, every device resolving, the lanes in range) are test/unit/demos.test.js. What
// they sound like is pinned: tools/golden-test.js renders each one that is a golden scene. Their mixes measured (loudness,
// peaks, each lead against the rest, the key) are the lab: run tools/lab/demos.js when you change one.
import { open, tally } from './pw.js';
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
  const bad = r.filter((x) => !Array.isArray(x.shelf.held) || x.shelf.held.length || x.shelf.ask || !Array.isArray(x.link.held) || x.link.held.length || x.link.ask || !x.link.listening || x.link.playing !== x.shelf.devices);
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
for (const d of [MORE_DEMOS[0], MORE_DEMOS.find((x) => x.targets === 'metal') || MORE_DEMOS[1], MORE_DEMOS.at(-1)]) {
  const seen = errors.length;
  await page.goto(`${base}/app/?demo=${d.id}`, { waitUntil: 'load' });
  await ready(page);
  const title = await page.evaluate(() => window.overdub.store.get().title);
  const errs = real(errors.slice(seen));
  t.ok(title === d.title && !errs.length, `/app/?demo=${d.id} opens “${title}”, no page errors ${errs.slice(0, 3).join(' | ')}`);
}

// a demo with a pedal in it plays in the page's own engine (the Node renderer bypasses pedals)
{
  const d = MORE_DEMOS.find((x) => x.make().tracks.some((tr) => tr.inserts.some((f) => f.device.startsWith('pedal.'))));
  const r = await page.evaluate(async (id) => {
    const app = window.overdub;
    const { demoById } = await import('/app/src/core/demo.js');
    const { measure } = await import('/app/src/audio/measure.js');
    app.store.load(demoById(id), { by: 'overdub' });
    const p = app.store.get(), s = p.sections[Math.floor(p.sections.length / 2)];
    const m = measure(await app.engine.render({ from: s.start, to: s.start + Math.min(16, s.length) }));
    return { lufs: m.lufs, tp: m.truePeak };
  }, d.id);
  t.ok(r.lufs > -20 && r.lufs < -6 && r.tp <= -1, `${d.title}, with its pedals, renders in the page: ${r.lufs} LUFS, ${r.tp} dBTP (<= -1) in its middle section`);
}
t.ok(!real(errors).length, 'no page errors ' + real(errors).slice(0, 3).join(' | '));
await close();
t.done();
