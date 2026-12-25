// The live room's runner [liveroom] (docs/research/LIVE-ROOM-MODE.md §11) over tools/liveroom/checks-*.js. Each checks
// module exports
//   name                 its name, for ONLY= (checks-stage.js: 'stage')
//   pages                whether run() opens a browser when ctx.pages lets it (muted headless Chromium, tools/pw.js)
//   run(T, ctx)          its checks, on the suite's one tally (T.ok(cond, line), T.note(line)); ctx: { pages (false
//                        under PAGES=0: open nothing), levels (false under LEVELS=0: skip the slow renders), out (where
//                        its screenshots and fakes go: tools/.out/liveroom) }
// They run one after another in ORDER, then any others by name; one that fails to load or throws is a FAIL line and the
// rest still run. A new checks-*.js is found by its name; LIBRARIES are the ones other checks import, with no run().
//
// Three suites run them, so tools/run-all.js can run the parts side by side: tools/liveroom-door-test.js and
// tools/liveroom-kitchen-test.js the modules PARTS names (they still play in real time and render levels, so they are
// long), and tools/liveroom-test.js every other, a new one included.
//
//   node tools/liveroom-test.js                    that suite's checks
//   ONLY=tape,stage node tools/liveroom-test.js    some, by name, whichever suite has them
//   PAGES=0                                        no browser: the Node checks only
//   LEVELS=0                                       no level renders
//
// checks-tape.js runs first, with nothing beside it: it's held to the real clock (the tape's grab to half a millisecond).
// stage and club run on the fast clock (harness.js openRoom's clock: 'fast'), where a busy machine can't be heard.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tally, OUTDIR } from '../pw.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORDER = ['tape', 'stage', 'club', 'library', 'shelf', 'door', 'guitar', 'kitchen'];
const PARTS = { 'liveroom-door': ['door', 'guitar'], 'liveroom-kitchen': ['kitchen'] };
const LIBRARIES = ['copy', 'pixels'];

export async function runSuite(label) {
  const only = (process.env.ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
  const ctx = { pages: process.env.PAGES !== '0', levels: process.env.LEVELS !== '0', out: path.join(OUTDIR, 'liveroom') };
  fs.mkdirSync(ctx.out, { recursive: true });

  const T = tally(label);
  const rank = (n) => (ORDER.includes(n) ? ORDER.indexOf(n) : ORDER.length);
  const all = fs.readdirSync(HERE).map((f) => /^checks-([a-z0-9-]+)\.js$/.exec(f)?.[1]).filter((n) => n && !LIBRARIES.includes(n)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const elsewhere = Object.values(PARTS).flat();
  const mine = (n) => (only.length ? only.includes(n) : PARTS[label] ? PARTS[label].includes(n) : !elsewhere.includes(n));
  for (const n of only.length ? only : ORDER) if (!all.includes(n)) T.ok(false, `${n}: there is no tools/liveroom/checks-${n}.js to run`);

  for (const n of all.filter(mine)) {
    let mod;
    try { mod = await import(pathToFileURL(path.join(HERE, `checks-${n}.js`)).href); } catch (e) { T.ok(false, `checks-${n}.js loads: ${String(e?.message || e).split('\n')[0]}`); continue; }
    if (typeof mod.run !== 'function') { T.ok(false, `checks-${n}.js exports run(T, ctx)`); continue; }
    console.log(`-- ${n}${mod.pages && !ctx.pages ? ' (PAGES=0: its browser part skipped)' : ''}`);
    try { await mod.run(T, ctx); } catch (e) { T.ok(false, `${n}: ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ').slice(0, 600)}`); }
  }
  T.done();
  process.exit(process.exitCode || 0);
}
