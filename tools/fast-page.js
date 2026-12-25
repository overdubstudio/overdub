// More studios on the fast clock (tools/fast-clock.js) in one browser: a page each, with a context (its own storage) of
// its own. The browser is tools/pw.js's, muted, as everywhere.
//
//   const b = await open(BARE);                                    // a browser on a page that boots nothing
//   const s = await studio(b, { query: 'demo' });                  // { page, E, until, frames, press, errors, close }
//   const p = await studio(b, { query: 'demo', phone: true });     // 390 x 844, a finger
//
// fakeAudio: a WAV the mic plays from when it is opened. light: the song on instruments that cost little to render.
import path from 'node:path';
import { OUTDIR } from './pw.js';
import { fast, lightBand } from './fast-clock.js';

export const BARE = '/app/site-config.json';
const ignorable = (e) => /favicon|net::|fonts\.g|Failed to load resource/i.test(e);

// what the suites do with a page, on either clock
export function hands(page, errors) {
  const E = (fn, arg) => page.evaluate(fn, arg);
  return {
    page, E,
    errs: () => errors.filter((e) => !ignorable(e)),
    wait: (ms) => page.waitForTimeout(ms),
    // until fn holds in the page; on a timeout the check after it says what it saw
    holds: (fn, arg, ms = 12000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false),
    // until the audible beat (grid: the transport's own count, on across loop wraps) is b
    until: (b, { grid = false, ms = 20000 } = {}) => page.waitForFunction(([b, grid]) => { const e = window.overdub.engine; return e.playing && ((grid ? e.gridBeat : e.beat) ?? -1e9) >= b - 0.01; }, [b, grid], { timeout: ms }),
    recorder: (state, ms = 20000) => page.waitForFunction((s) => window.overdub.input.recorder.state === s, state, { timeout: ms }),
    frames: () => E(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))),
    press: async (code, ms = 60) => { await page.keyboard.down(code); await page.waitForTimeout(ms); await page.keyboard.up(code); },
    toast: () => E(() => [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent).pop() || ''),
    shot: (name) => page.screenshot({ path: path.join(OUTDIR, name + '.png') }),
  };
}

export async function studio(b, { route = '/app/', query = '', width = 1440, height = 900, phone = false, init = null, fakeAudio = null, light = false } = {}) {
  const context = await b.browser.newContext({ permissions: ['microphone'], ...(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width, height } }) });
  if (init) await context.addInitScript(init);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e?.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const s = { context, page, errors, url: b.base + route + (query ? '?' + query : '') };
  await fast(s, { fakeAudio });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1' && document.fonts.status === 'loaded', null, { timeout: 45000 });
  if (light) await lightBand(page);
  await page.evaluate(async () => { await window.overdub.engine.start(); });
  return { ...s, ...hands(page, errors), stats: () => page.stats(), close: () => context.close() };
}
