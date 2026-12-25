// What a suite used, recorded while it runs, for tools/suite-map.js to pick by. Loaded into the suite's own process by
// tools/run-all.js (node --import tools/suite-trace.js with SUITE_TRACE_DIR set), and by this file into the Node
// processes and worker threads the suite starts. Nothing here runs without SUITE_TRACE_DIR.
//
// Each process, thread and browser writes one JSON file a line at a time (appended as it goes, so one that is killed
// still leaves what it had). A line holds any of
//   ran, idle   { file: ['start-end', ...] }  the functions that ran and those that were loaded and didn't, by their
//               offsets in the file (V8's precise coverage: node:inspector here, the CDP Profiler in Chromium)
//   read        files read as data; gone: paths looked for and not there; list: folders listed
//   served      files a studio server in this process sent (a page's modules, and what no coverage reaches: worklets,
//               styles, songs, kits)
//   kernels     the kernel sources compiled, here or by a page's audio worklet
//   opaque      a command that isn't Node: what it reads can't be seen
//   open, done  the file's first and last line. A recorder with no `done` was cut off, and may have run more than it
//               says: suite-map.js then goes by whole files for it
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { Session } from 'node:inspector';
import { fileURLToPath } from 'node:url';
import { syncBuiltinESMExports } from 'node:module';
import { parentPort, threadId } from 'node:worker_threads';

const DIR = process.env.SUITE_TRACE_DIR;
const SELF = fileURLToPath(import.meta.url);
const ROOT = path.join(path.dirname(SELF), '..');
const { appendFileSync, writeFileSync, existsSync } = fs;

// a path in the checkout as its repo-relative name, or null (outside it, in .git or in tools/.out)
function rel(p) {
  try {
    if (p instanceof URL) p = fileURLToPath(p);
    else if (typeof p === 'string' && p.startsWith('file:')) p = fileURLToPath(p);
    if (typeof p !== 'string') return null;
    const r = path.relative(ROOT, path.resolve(p)).split(path.sep).join('/');
    return !r || r.startsWith('..') || path.isAbsolute(r) || /^(\.git|node_modules|tools\/\.out)(\/|$)/.test(r) ? null : r;
  } catch {
    return null;
  }
}

let files = 0;
function recorder(kind) {
  const out = path.join(DIR, `${process.pid}-${threadId}-${files++}.jsonl`);
  const say = (o) => { try { appendFileSync(out, JSON.stringify(o) + '\n'); } catch { /* no `open`, or no `done`: read as cut off */ } };
  say({ open: kind });
  const said = new Set();
  return {
    say,
    // one path or word under a heading, said once
    note(what, v) {
      const k = what + ':' + v;
      if (v == null || said.has(k)) return;
      said.add(k);
      say({ [what]: [v] });
    },
    // V8's coverage result, its new functions only
    cover(result, fileOf) {
      const ran = {}, idle = {};
      for (const s of result) {
        const f = fileOf(s.url);
        if (!f) continue;
        for (const fn of s.functions) {
          const r = fn.ranges[0], k = `${r.startOffset}-${r.endOffset}`, on = r.count > 0;
          if (said.has(`ran:${f}:${k}`) || said.has(`${on ? 'ran' : 'idle'}:${f}:${k}`)) continue;
          said.add(`${on ? 'ran' : 'idle'}:${f}:${k}`);
          ((on ? ran : idle)[f] ??= []).push(k);
        }
      }
      if (Object.keys(ran).length || Object.keys(idle).length) say({ ran, idle });
    },
    kernel(text) {
      const sha = createHash('sha256').update(text).digest('hex').slice(0, 32);
      if (said.has('kernel:' + sha)) return;
      said.add('kernel:' + sha);
      const at = path.join(DIR, sha + '.kernel');
      try { if (!existsSync(at)) writeFileSync(at, text); } catch { /* suite-map.js reads a missing one as any kernel */ }
      say({ kernels: [sha] });
    },
  };
}

function traceNode() {
  const R = recorder('node');
  const v8 = new Session();
  v8.connect();
  const post = (method, params) => { let res = null; v8.post(method, params, (err, r) => { res = err ? null : r; }); return res; };
  post('Profiler.enable');
  post('Profiler.startPreciseCoverage', { callCount: false, detailed: false });

  // a kernel is compiled by `new Function`, a script with no url: its text is asked for once
  const asked = new Set();
  const flush = () => {
    const r = post('Profiler.takePreciseCoverage');
    if (!r) return;
    R.cover(r.result, (url) => (url.startsWith('file:') && url !== import.meta.url ? rel(url) : null));
    const fresh = r.result.filter((s) => !s.url && !asked.has(s.scriptId));
    if (!fresh.length) return;
    post('Debugger.enable');
    for (const s of fresh) {
      asked.add(s.scriptId);
      const text = post('Debugger.getScriptSource', { scriptId: s.scriptId })?.scriptSource;
      if (text && text.length > 80) R.kernel(text);
    }
    post('Debugger.disable');
  };

  // files read as data. The studio's server streams what it sends, which is told apart: a page's modules are the
  // page's to account for
  const serving = () => /[\\/]server[\\/]serve\.js/.test(new Error().stack || '');
  // (Node's module loader reads through fs too: those are the scripts, which coverage accounts for)
  // and one fs call makes another (readFileSync opens the file): the outer one is the one that counts
  const caller = () => (new Error().stack || '').split('\n')[4] || '';
  const wrap = (obj, name, note) => {
    const f = obj[name];
    if (typeof f !== 'function') return;
    obj[name] = Object.assign(function (p, ...rest) { note(p); return f.call(this, p, ...rest); }, f);
  };
  const read = (p) => {
    const r = rel(p), by = r ? caller() : '';
    if (r && !/node:(internal\/)?fs/.test(by) && !(/\.m?js$/.test(r) && /node:internal\/modules\//.test(by))) R.note('read', r);
  };
  const list = (p) => { const r = rel(p); if (r) R.note('list', r); };
  const look = (p) => { const r = rel(p); if (r && !existsSync(p)) R.note('gone', r); };
  for (const n of ['readFileSync', 'readFile', 'openSync', 'open', 'copyFileSync', 'copyFile']) wrap(fs, n, read);
  for (const n of ['readFile', 'open', 'copyFile']) wrap(fs.promises, n, read);
  for (const o of [fs, fs.promises]) { wrap(o, 'readdir', list); wrap(o, 'cp', list); }
  wrap(fs, 'readdirSync', list);
  wrap(fs, 'cpSync', list);
  wrap(fs, 'existsSync', look);
  wrap(fs, 'statSync', look);
  wrap(fs, 'createReadStream', (p) => { const r = rel(p); if (r) R.note(serving() ? 'served' : 'read', r); });

  // what it starts: Node carries this file on; anything else can't be seen into
  const child = (name) => {
    const f = childProcess[name];
    childProcess[name] = Object.assign(function (cmd, ...rest) {
      const args = Array.isArray(rest[0]) ? rest[0].map(String) : [];
      for (const a of args) if (!a.startsWith('-') && a.length < 1000) { const r = rel(a); if (r && existsSync(a)) R.note('read', r); }
      const isNode = cmd === process.execPath || /(^|\/)node$/.test(String(cmd));
      if (!isNode) { if (rel(String(cmd)) && !existsSync(cmd)) R.note('gone', rel(String(cmd))); else if (!/ms-playwright|chrom|webkit|firefox/i.test(String(cmd))) R.note('opaque', [path.basename(String(cmd)), ...args].join(' ').slice(0, 160)); return f.call(this, cmd, ...rest); }
      // (a child under Node's permission model couldn't read this file: what it was given to run is what's known)
      if (args.some((a) => /^--(experimental-)?permission$/.test(a))) { for (const a of args) { const r = rel(a); if (r && existsSync(a)) R.note('whole', r); } return f.call(this, cmd, ...rest); }
      const at = rest.findIndex((x, i) => x && typeof x === 'object' && !Array.isArray(x) && i < 2);
      const opts = at >= 0 ? rest[at] : {};
      const env = { ...(opts.env || process.env), SUITE_TRACE_DIR: DIR };
      if (!String(env.NODE_OPTIONS || '').includes('suite-trace')) env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} --import ${import.meta.url}`.trim();
      const next = { ...opts, env };
      if (at >= 0) rest[at] = next;
      else rest.splice(Array.isArray(rest[0]) ? 1 : 0, 0, next);
      return f.call(this, cmd, ...rest);
    }, f);
  };
  for (const n of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) child(n);
  syncBuiltinESMExports();

  // a worker is often terminated once it has answered: what it had run by then is what the answer rests on
  if (parentPort) {
    const send = parentPort.postMessage;
    parentPort.postMessage = function (...a) { flush(); R.say({ done: 1 }); return send.apply(this, a); };
  } else setInterval(flush, 1000).unref();
  process.on('exit', () => { flush(); R.say({ done: 1 }); });
}

// The browser's half: tools/pw.js hands each playwright it finds here before anything is launched with it.
function traceBrowsers(pw) {
  for (const n of ['webkit', 'firefox']) wrapLaunch(pw[n], (b) => { recorder(n).say({ blind: 1, done: 1 }); return b; });
  let patched = false;
  wrapLaunch(pw.chromium, async (browser) => {
    if (!patched) {
      patched = true;
      const c = await browser.newContext(), p = await c.newPage();
      patch(Object.getPrototypeOf(browser), Object.getPrototypeOf(c), Object.getPrototypeOf(p));
      await c.close();
    }
    return browser;
  });
}
function wrapLaunch(type, then) {
  if (!type || type.__traced) return;
  type.__traced = true;
  const launch = type.launch;
  type.launch = async function (...a) { return then(await launch.apply(this, a)); };
}

const pages = new Map(); // page -> { cdp, R } | null while it attaches
const watched = new WeakSet();
const pageFile = (url) => { try { const u = new URL(url); return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) ? rel(path.join(ROOT, decodeURIComponent(u.pathname))) : null; } catch { return null; } };
async function take(page, last) {
  const t = pages.get(page);
  if (!t) return;
  if (last) pages.delete(page);
  try {
    const { result } = await t.cdp.send('Profiler.takePreciseCoverage');
    t.R.cover(result, pageFile);
    if (last) t.R.say({ done: 1 });
  } catch { /* gone: no `done` */ }
}
const takeAll = (which) => {
  const mine = [...pages.keys()].filter(which);
  return Promise.race([Promise.all(mine.map((p) => take(p, true))), new Promise((r) => setTimeout(r, 5000).unref())]);
};
async function attach(page) {
  if (pages.has(page)) return;
  pages.set(page, null);
  const R = recorder('page');
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
    pages.set(page, { cdp, R });
  } catch { pages.delete(page); }
}
// (in the page) every kernel its worklets are handed
const HEAR = `(() => { const N = window.AudioWorkletNode; if (!N || !window.__suiteKernel) return; const say = window.__suiteKernel; window.AudioWorkletNode = new Proxy(N, { construct(T, a, nt) { try { for (const v of Object.values(a[2]?.processorOptions || {})) if (typeof v === 'string' && v.length > 80) say(v); } catch {} return Reflect.construct(T, a, nt === window.AudioWorkletNode ? T : nt); } }); })();`;
async function watch(context) {
  if (watched.has(context)) return;
  watched.add(context);
  const R = recorder('kernels');
  try {
    await context.exposeFunction('__suiteKernel', (text) => R.kernel(String(text)));
    await context.addInitScript({ content: HEAR });
    R.say({ done: 1 });
  } catch { /* closed already */ }
  // a page the studio opens itself (a popup): what it ran before this caught it is unknown, so it never says `done`
  context.on('page', (p) => { if (!pages.has(p)) setTimeout(() => { if (!pages.has(p) && !p.isClosed()) recorder('popup'); }, 1000).unref(); });
}
function patch(B, C, P) {
  const over = (o, name, make) => { const f = o[name]; o[name] = make(f); };
  over(B, 'newContext', (f) => async function (...a) { const c = await f.apply(this, a); await watch(c); return c; });
  over(C, 'newPage', (f) => async function (...a) { const p = await f.apply(this, a); await attach(p); return p; });
  over(P, 'close', (f) => async function (...a) { await take(this, true); return f.apply(this, a); });
  over(C, 'close', (f) => async function (...a) { await takeAll((p) => p.context() === this); return f.apply(this, a); });
  over(B, 'close', (f) => async function (...a) { await takeAll((p) => p.context().browser() === this); return f.apply(this, a); });
  for (const n of ['goto', 'reload']) over(P, n, (f) => async function (...a) { await take(this); return f.apply(this, a); });
}

if (DIR) {
  traceNode();
  globalThis.__suiteTrace = traceBrowsers;
}
