// Run every check in tools/ (each *-test.js prints ok/FAIL lines and exits 1 on failure) and summarise.
//   node tools/run-all.js            all of them, three at a time
//   node tools/run-all.js core mix   only those whose name contains one of the words
//   node tools/run-all.js mix-test.js   a whole file name picks that file alone
//   node tools/run-all.js --changed [BASE]   only the suites a change can affect, since the merge base with BASE
//                                           (default origin/main), the working tree included: tools/changed.js says
//                                           which and why; a change to the studio or the harness still runs them all.
//                                           The labs (tools/lab/) that judge what changed run beside them, and count:
//                                           a device's sound is measured when that device changes (tools/lab-map.js)
//   node tools/run-all.js --due      the working loop: only the suites whose last pass here isn't about this code any
//                                    more, whatever changed since. Every run on a person's machine records what each
//                                    suite that passed used, down to the functions that ran (tools/suite-map.js), so an
//                                    edit is due only where it can matter, and a second --due after a green one runs
//                                    nothing. The first one runs them all. NO_TRACE=1 records nothing
//
// These are the integration suites (browsers, servers, renders), and the unit tests as one more (tools/unit-test.js).
// The suites workflow runs them on the Mac mini for every push to a branch, as the check "suites" main requires; that
// job is the only thing that sets it, and a run anywhere else says nothing to GitHub. CI runs the unit tests alone
// (node --test "test/unit/*.test.js"); the deploy-live workflow runs all of this on the Mac mini again before
// production.
//
// First it makes sure the sampled kits are here (app/kits/, gitignored): a kit a device pins and this checkout hasn't
// built fails suites far from the cause, so a missing one is fetched and built (tools/fetch-kits.js) before anything
// runs, and the run stops if that fails.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { failureLines, mayRetry } from './suite-status.js';
import { changedFiles, pick, toolsTexts } from './changed.js';
import { mapStore } from './suite-map.js';
import { labsFor, readLabs } from './lab-map.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const args = process.argv.slice(2);
const changed = args[0] === '--changed';
const dueOnly = args[0] === '--due';
const only = changed || dueOnly ? [] : args;
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' });
const every = fs.readdirSync(HERE).filter((f) => /-test\.js$/.test(f)).sort();
const labs = new Map();   // 'lab/cab.js' -> the devices or demos it runs for (null: all of it)
let tests = every.filter((f) => !only.length || only.some((w) => (/-test\.js$/.test(w) ? f === w : f.includes(w))));
// a name that picks nothing is a typo, not a pass
const unknown = only.filter((w) => !every.some((f) => (/-test\.js$/.test(w) ? f === w : f.includes(w))));
if (unknown.length) {
  console.log(`no suite is called ${unknown.map((w) => `"${w}"`).join(' or ')} (tools/*-test.js)`);
  process.exit(1);
}
// --changed: the suites this change can reach, each with why; git that can't say runs them all
if (changed) {
  const base = args[1] && !args[1].startsWith('-') ? args[1] : 'origin/main';
  let picked;
  try {
    const files = changedFiles(base, ROOT);
    for (const [lab, { why, only: names }] of labsFor(files, readLabs(ROOT))) {
      labs.set(lab.replace(/^tools\//, ''), names);
      console.log(`  ${lab.replace(/^tools\//, '').padEnd(24)} ${why}${names ? ` (${names.join(', ')})` : ''}`);
    }
    picked = pick({ files, suites: every, tools: toolsTexts(ROOT) });
  } catch (e) {
    picked = { all: true, why: `git can't say what changed since ${base} (${e.message})`, suites: new Map(every.map((f) => [f, ''])) };
  }
  if (picked.all) console.log(`changed since ${base}: every suite, as ${picked.why}`);
  else {
    console.log(`changed since ${base}: ${picked.suites.size} of ${every.length} suites`);
    for (const [f, why] of picked.suites) console.log(`  ${f.padEnd(24)} ${why}`);
    console.log(`  (${every.length - picked.suites.size} left out: nothing this change touched names them)`);
  }
  tests = [...every.filter((f) => picked.suites.has(f)), ...labs.keys()];
  if (!tests.length) {
    console.log('\nno suite to run');
    process.exit(0);
  }
}
const OUT = path.join(HERE, '.out');
const map = mapStore(ROOT, path.join(OUT, 'suite-map'));
// CI's runs are clean checkouts that keep no map, and time their suites with nothing extra in them
const trace = !process.env.CI && process.env.NO_TRACE !== '1';
if (dueOnly) {
  const why = new Map(every.map((f) => [f, map.due(f)]));
  tests = every.filter((f) => why.get(f));
  console.log(`due: ${tests.length} of ${every.length} suites; the rest last passed on what they would run now`);
  for (const f of tests) console.log(`  ${f.padEnd(24)} ${why.get(f)}`);
  if (!tests.length) process.exit(0);
}
// The longest first, by how long each took here last time (one never timed counts as long), so the run doesn't end
// waiting on one that started late
const timesFile = path.join(process.env.SUITE_TIMES || OUT, 'suite-times.json');
let times = {};
try { times = JSON.parse(fs.readFileSync(timesFile, 'utf8')); } catch { /* the first run here */ }
tests.sort((a, b) => (times[b] ?? 60) - (times[a] ?? 60) || a.localeCompare(b));
const PAR = Number(process.env.PAR || 3);

// the kits, before anything runs
{
  const fetchKits = (...a) => spawnSync(process.execPath, [path.join(HERE, 'fetch-kits.js'), ...a], { cwd: ROOT, encoding: 'utf8' });
  const check = fetchKits('--check');
  if (check.status !== 0) {
    const missing = check.stdout.split('\n').filter((l) => /not fetched|missing|wrong/.test(l));
    console.log(`kits: ${missing.length || 'some'} not here, fetching them first (node tools/fetch-kits.js)\n${missing.map((l) => '      ' + l).join('\n')}`);
    const got = spawnSync(process.execPath, [path.join(HERE, 'fetch-kits.js')], { cwd: ROOT, stdio: 'inherit' });
    if (got.status !== 0) {
      console.log('kits: the fetch failed, so the suites that play them would too. Fix that first (the lines above say why).');
      process.exit(1);
    }
  }
}

function run(file) {
  return new Promise((resolve) => {
    const t0 = Date.now(), started = map.stamp();
    const lab = labs.has(file), only = labs.get(file);
    const traceDir = trace && !lab ? fs.mkdtempSync(path.join(os.tmpdir(), 'overdub-trace-')) : null;
    const p = spawn(process.execPath, [...(traceDir ? ['--import', new URL('./suite-trace.js', import.meta.url).href] : []), path.join(HERE, file)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...(traceDir ? { SUITE_TRACE_DIR: traceDir } : {}), ...(only ? { ONLY: only.join() } : {}) } });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code, signal) => {
      const fails = (out.match(/^\s*FAIL /gm) || []).length, oks = (out.match(/^\s*ok /gm) || []).length;
      // its exit code alone isn't enough: a FAIL line is a failure, and a suite that checked nothing hasn't passed
      const passed = code === 0 && !fails && oks > 0;
      if (traceDir) {
        try { if (passed) map.record(file, traceDir, started); else map.forget(file); } catch (e) { map.forget(file); console.log(`      (${file}: what it used wasn't recorded: ${e.message})`); }
        fs.rmSync(traceDir, { recursive: true, force: true });
      }
      if (passed) times[file] = Math.round((Date.now() - t0) / 100) / 10;
      resolve({ file, code: code === 0 && !passed ? 1 : code, signal, oks, fails, secs: ((Date.now() - t0) / 1000).toFixed(1), out });
    });
  });
}

// the commit this run is of, and whether the tree matched it when the run began (gitignored output doesn't count)
const sha = git('rev-parse', 'HEAD').stdout?.trim() || '';
const dirty = (git('status', '--porcelain').stdout || '').trim() !== '';
const results = [];
const queue = tests.slice();
await Promise.all(Array.from({ length: Math.min(PAR, queue.length) }, async () => {
  while (queue.length) {
    const f = queue.shift();
    const r = await run(f);
    results.push(r);
    console.log(`${r.code === 0 ? 'PASS' : 'FAIL'}  ${f.padEnd(24)} ${String(r.oks).padStart(4)} ok ${String(r.fails).padStart(3)} failed  ${r.secs}s`);
    if (r.code !== 0) console.log(failureLines(r.out).map((l) => '      ' + l).join('\n'));
    // a suite that exits non-zero without a FAIL line crashed or was killed: its last lines say how
    if (r.code !== 0 && !r.fails) console.log(`      (exit ${r.code}${r.signal ? ', ' + r.signal : ''}, no FAIL line; its last lines:)\n` + r.out.trimEnd().split('\n').slice(-30).map((l) => '      | ' + l).join('\n'));
  }
}));
// A real-time suite (suite-status.js) that failed with others running beside it runs once more on its own: its checks
// can miss when three suites share the machine. One that passes alone counts as passed but is named as retried, here and
// in the posted status, and its first failure stays in the log above. No other suite gets this: a retry is a tolerance
// for load, not for a wrong result. (Fix a check that keeps turning up here.)
for (const r of results.filter((x) => x.code !== 0 && mayRetry(x.file))) {
  const again = await run(r.file);
  console.log(`${again.code === 0 ? 'PASS' : 'FAIL'}  ${r.file.padEnd(24)} ${String(again.oks).padStart(4)} ok ${String(again.fails).padStart(3)} failed  ${again.secs}s  (run again, alone)`);
  if (again.code !== 0) console.log(failureLines(again.out).map((l) => '      ' + l).join('\n'));
  results[results.indexOf(r)] = { ...again, retried: true };
}
const bad = results.filter((r) => r.code !== 0);
try { fs.mkdirSync(path.dirname(timesFile), { recursive: true }); fs.writeFileSync(timesFile, JSON.stringify(times, null, 1) + '\n'); } catch { /* only an order */ }
const retried = results.filter((r) => r.retried && r.code === 0);
if (retried.length) console.log(`\nretried alone and passed: ${retried.map((r) => r.file).join(', ')}`);
console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
// A full run leaves its totals behind, so tools/pages-test.js can hold the quoted counts (deck, launch drafts) to them.
// A run that left suites out (named some, or --changed picked fewer) isn't one.
if (!only.length && !labs.size && tests.length === every.length) {
  const oks = results.reduce((s, r) => s + r.oks, 0), fails = results.reduce((s, r) => s + r.fails, 0);
  try {
    fs.mkdirSync(path.join(HERE, '.out'), { recursive: true });
    fs.writeFileSync(path.join(HERE, '.out', 'run-all.json'), JSON.stringify({ at: new Date().toISOString(), sha: sha || null, dirty, suites: results.length, passed: results.length - bad.length, checks: oks + fails, oks, fails, retried: retried.map((r) => r.file) }, null, 2) + '\n');
  } catch { /* the totals are a convenience */ }
  console.log(`${oks + fails} checks in ${results.length} suites (${fails} failed)`);
}
if (bad.length) process.exitCode = 1;
