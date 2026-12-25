// The studio's module list in app/index.html: a <link rel="modulepreload"> for every module a load of the studio
// imports, so the browser asks for them all at once. Without it, it finds each module only once the one importing it
// has arrived and been read, seven round trips deep, which on a phone is most of the wait.
//
//   node tools/preload.js            write the list into app/index.html (between its two markers)
//   node tools/preload.js --check    say whether it is current; exit 1 if not
//
// What boot can't draw anything without (src/main.js's own imports, the devices, the engine) comes first; the panels
// follow in MODULES order at low priority, so a server that sends by priority lets the frame through before them, and
// what only the live room uses is last: most loads open on the other side
// of the glass. A module missing from the list still loads, just later, so test/unit/preload.test.js fails only on a
// line whose file is gone and on a list that has fallen well behind.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const PAGE = path.join(APP, 'index.html');
const START = '<!-- preload: node tools/preload.js writes these -->';
const END = '<!-- /preload -->';
const LIVE_ROOM = './ui/liveroom/index.js';

const STATIC = /^[ \t]*(?:import|export|\})[^'"`;()]*?from\s*['"](\.[^'"]+)['"]|^[ \t]*import\s*['"](\.[^'"]+)['"]/gm;
function importsOf(file) {
  const out = [];
  for (const m of fs.readFileSync(file, 'utf8').matchAll(STATIC)) {
    const f = path.resolve(path.dirname(file), m[1] || m[2]);
    if (fs.existsSync(f)) out.push(f);
  }
  return out;
}

// Every module a load imports, in the order boot wants them: [{ href, low }]
export function wanted() {
  const main = path.join(APP, 'src/main.js');
  const src = fs.readFileSync(main, 'utf8');
  const list = (name) => {
    const body = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n?\\];`).exec(src)[1];
    return [...body.replace(/\/\/.*/g, '').matchAll(/'(\.\/[^']+\.js)'/g)].map((m) => m[1]);
  };
  const only = new Set(list('ON_ASK'));
  const panels = list('MODULES').filter((m) => !only.has(m));
  const boot = [...list('DEVICE_MODULES'), './engine/engine.js'];
  const seen = new Set();
  const out = [];
  const walk = (root, low) => {
    const todo = [root];
    while (todo.length) {
      const f = todo.shift();
      if (seen.has(f)) continue;
      seen.add(f);
      out.push({ href: './' + path.relative(APP, f).split(path.sep).join('/'), low });
      todo.push(...importsOf(f));
    }
  };
  walk(main, false);
  for (const r of boot) walk(path.resolve(APP, 'src', r), false);
  for (const r of panels.filter((m) => m !== LIVE_ROOM)) walk(path.resolve(APP, 'src', r), true);
  walk(path.resolve(APP, 'src', LIVE_ROOM), true);
  return out.filter((x) => x.href !== './src/main.js');
}

export function listed(html = fs.readFileSync(PAGE, 'utf8')) {
  return [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
}

const block = () =>
  [START, ...wanted().map((x) => `<link rel="modulepreload" href="${x.href}"${x.low ? ' fetchpriority="low"' : ''}>`), END].join('\n  ');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = fs.readFileSync(PAGE, 'utf8');
  const a = html.indexOf(START);
  const b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error('app/index.html has lost its preload markers');
  const next = html.slice(0, a) + block() + html.slice(b + END.length);
  const same = next === html;
  if (process.argv.includes('--check')) {
    console.log(same ? 'app/index.html preloads every module' : 'app/index.html is behind: node tools/preload.js');
    if (!same) process.exitCode = 1;
  } else {
    if (!same) fs.writeFileSync(PAGE, next);
    console.log(`${listed(next).length} modules${same ? ', no change' : ' written to app/index.html'}`);
  }
}
