// One browser and one server for a whole suite. tools/pw.js's open() starts both, once; every section after that takes
// a fresh context (its own storage, viewport and touch) on the same browser, or puts the open page's song back through
// the store, which costs nothing. A studio boot is about a second of CPU, and a page left open about a third of a core.
//
//   const S = await oneStudio();                                    // boots nothing yet
//   const { page, errors, close } = await S.fresh('demo');         // a ready studio: /app/?demo in its own context
//   await S.reset(page);                                           // the demo song again, nothing selected, no dialogs
//   await frames(page);                                            // what changed is drawn (instead of a sleep)
//   await S.close();
import { open } from './pw.js';

export const ready = (page) => page.waitForSelector('html[data-ready="1"]', { state: 'attached', timeout: 30000 });
// n frames drawn: the shell's one loop has seen the change, and the browser has painted it
export const frames = (page, n = 2) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
export const pageErrors = (errs) => errs.filter((e) => !/Failed to load resource|favicon|fonts\.g/.test(e));

// Headless Chromium draws at the display's rate, 120 frames a second on a laptop, and a studio nobody watches spends most
// of its CPU on them (10 s open: 6.6 s of CPU at 120, 3.4 s at 30). A page here draws at most `fps` frames a second: real
// frames, only fewer. fps: 0 leaves the rate alone, for a check that times frames.
const capped = (fps) => `{
  const real = window.requestAnimationFrame.bind(window), gap = 1000 / ${Number(fps)} - 2;
  let last = -1e9, waiting = new Map(), on = false, id = 0;
  const tick = (now) => {
    if (now - last < gap) { real(tick); return; }
    last = now; on = false;
    const run = waiting; waiting = new Map();
    for (const [k, f] of run) { if (gone.delete(k)) continue; try { f(now); } catch (e) { reportError(e); } }
    gone.clear();
    if (waiting.size && !on) { on = true; real(tick); }
  };
  const gone = new Set();
  window.requestAnimationFrame = (f) => { waiting.set(++id, f); if (!on) { on = true; real(tick); } return id; };
  window.cancelAnimationFrame = (k) => { if (!waiting.delete(k)) gone.add(k); };
}`;

// opts: open()'s (fakeAudio...), for the browser itself
export async function oneStudio(opts = {}) {
  const first = await open('/site/llms.txt', opts);   // (any small page: the browser and the server are what's wanted)
  await first.page.close();
  const { browser, base } = first;
  return {
    browser, base,
    // query: 'demo', 'new', 'demo&agent=mock&fast'...; hash: a share link's '#s=...'; init: a function, [function, arg]
    // or text that runs before the page's own scripts; the rest are newContext's (hasTouch, isMobile...)
    async fresh(query = 'demo', { width = 1440, height = 900, init = null, hash = '', path = '/app/', wait = true, fps = 30, ...context } = {}) {
      const ctx = await browser.newContext({ viewport: { width, height }, permissions: ['microphone'], ...context });
      if (fps) await ctx.addInitScript({ content: capped(fps) });
      if (init) await (typeof init === 'string' ? ctx.addInitScript({ content: init }) : Array.isArray(init) ? ctx.addInitScript(init[0], init[1]) : ctx.addInitScript(init));
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push('pageerror: ' + (e && e.stack || e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
      await page.goto(base + path + (query ? '?' + query : '') + hash, { waitUntil: 'load' });
      if (wait) await ready(page);
      return { page, context: ctx, errors, base, close: () => ctx.close() };
    },
    // The demo song (or a demo by id, or a project) loaded over what's there: no history, nothing selected
    async reset(page, song = null) {
      await page.evaluate(async (s) => {
        const o = window.overdub, { demoById, demoProject } = await import('/app/src/core/demo.js');
        o.engine.stop?.();
        o.store.load(s && typeof s === 'object' ? s : s ? demoById(s) : demoProject(), { by: 'you' });
        o.ui.select({ track: null, clip: null, notes: [], range: null });
      }, song);
      await frames(page);
    },
    close: first.close,
  };
}
