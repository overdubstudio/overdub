// tools/suite-map.js decides what the working loop may leave out (node tools/run-all.js --due), so these hold it to
// saying "due" whenever a change could reach a suite, and to leaving out what can't.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { changes, tokens, touched } from '../../tools/suite-map.js';

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../tools');

const SRC = `// a module
const K = 1;
export function used(a) { return a + K; }
export function unused(a) { return a / 2 / 1; }
export const shape = (a) => { const inner = () => a * 2; return inner(); };
`;
const at = (text, src = SRC) => `${src.indexOf(text)}-${src.indexOf(text) + text.length}`;
const USED = at('function used(a) { return a + K; }'),
  UNUSED = at('function unused(a) { return a / 2 / 1; }');
const SHAPE = at('(a) => { const inner = () => a * 2; return inner(); }'),
  INNER = at('() => a * 2');
const cover = { ran: [`0-${SRC.length}`, USED, SHAPE], idle: [UNUSED, INNER] };
const edit = (from, to, c = cover, k) => {
  assert.ok(SRC.includes(from));
  return touched(SRC, SRC.replace(from, to), c, k);
};

test('a change is due where its innermost function ran, or outside every function', () => {
  assert.match(edit('a + K', 'a - K'), /line 3, in a function it ran/);
  assert.match(edit('K = 1', 'K = 2'), /line 2, code every loader runs/);
  assert.match(edit('return inner()', 'return inner(1)'), /in a function it ran/);
  assert.equal(edit('a / 2 / 1', 'a / 3 / 1'), null);
  assert.match(
    edit('a * 2', 'a * 2, side()'),
    /in a function it ran/,
    'an arrow with no braces ends where its text says',
  );
  assert.equal(edit('a * 2', 'a * 3'), null, 'the function inside the one that ran, itself never called');
  assert.match(
    edit('a / 2 / 1; }', 'a; }\nexport const more = side();'),
    /every loader runs/,
    'a change that begins in an idle function and leaves it',
  );
  assert.match(
    edit('a / 2 / 1', 'a } side(); { 1'),
    /every loader runs/,
    'one that closes the idle function and opens another',
  );
  assert.match(
    edit('unused(a)', 'renamed(a)'),
    /every loader runs/,
    "an idle function's name is its module's business",
  );
  assert.match(edit('export function unused', 'poke();\nexport function unused'), /every loader runs/);
  assert.match(touched(SRC, SRC + 'poke();\n', cover), /every loader runs/);
  assert.match(edit('a / 2 / 1', 'a / 3 / 1', { ran: [], idle: [] }), /every loader runs/, 'nothing known: due');
});

test('comments and spacing are no change; a line break that ends a statement is', () => {
  assert.equal(edit('// a module', '// another\n/* word */'), null);
  assert.equal(edit('return a + K;', 'return   a +\n    K; /* sum */'), null);
  assert.ok(edit('return a + K;', 'return\na + K;'));
  assert.match(
    touched('const a = "// x";', 'const a = "// y";', { ran: [], idle: [] }),
    /loader/,
    'a string is not a comment',
  );
  assert.match(
    touched('x = /[/]"/; // q"', 'x = /[/]\'/; // q"', { ran: [], idle: [] }),
    /loader/,
    'nor is a regular expression',
  );
});

test('what it cannot read is due', () => {
  assert.equal(tokens('const a = `${b`'), null);
  assert.equal(changes('f(', 'f()'), null);
  assert.match(touched('f()', 'f(', { ran: [], idle: [] }), /unreadable/);
});

test('two changes in one file are both looked at', () => {
  const now = SRC.replace('a / 2 / 1', 'a / 9').replace('return inner()', 'return -inner()');
  assert.match(touched(SRC, now, cover), /line 5, in a function it ran/);
});

test("a kernel's text is due where it was compiled, and everywhere when no suite is known to have", () => {
  const body = 'return { create() { ' + 'let x = 0; '.repeat(12) + '} };';
  const src = 'export default defineDevice({ id: 1, kernel: `' + body + '` });',
    now = src.replace('x = 0', 'x = 1');
  const none = { ran: [], idle: [] },
    k = (known, any) => ({ known: () => known, any: () => any });
  assert.match(touched(src, now, none, k(true, true)), /a kernel it ran/);
  assert.equal(touched(src, now, none, k(true, false)), null);
  assert.match(touched(src, now, none, k(false, false)), /every loader/);
  assert.match(
    touched(src, src.replace('id: 1', 'id: 2'), none, k(true, false)),
    /every loader/,
    'the device around it is code',
  );
});

test('the tokens of every file in tools/ are readable', () => {
  const bad = fs
    .readdirSync(TOOLS)
    .filter((f) => f.endsWith('.js') && !tokens(fs.readFileSync(path.join(TOOLS, f), 'utf8')));
  assert.deepEqual(bad, []);
});

// the whole loop, with real processes: run-all records, --due reads
test('run-all --due: runs what a change reaches, nothing twice, and what failed until it passes', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'suite-map-'))),
    tools = path.join(dir, 'tools');
  try {
    fs.mkdirSync(tools);
    fs.mkdirSync(path.join(dir, 'app'));
    for (const f of ['run-all.js', 'suite-status.js', 'changed.js', 'suite-map.js', 'suite-trace.js', 'lab-map.js'])
      fs.copyFileSync(path.join(TOOLS, f), path.join(tools, f));
    const put = (f, text) => fs.writeFileSync(path.join(dir, f), text);
    put('package.json', '{"type":"module"}');
    put('tools/fetch-kits.js', '');
    put(
      'app/lib.js',
      'export function one() { return 1; }\nexport function two() { return 2; }\nexport const work = (n) => n * 3;\n',
    );
    put('app/words.json', '["a"]');
    put(
      'tools/one-test.js',
      "import { one } from '../app/lib.js';\nconsole.log(one() ? '  ok   one' : '  FAIL one');\n",
    );
    put(
      'tools/two-test.js',
      "import fs from 'node:fs';\nimport { two } from '../app/lib.js';\nJSON.parse(fs.readFileSync(new URL('../app/words.json', import.meta.url)));\nconsole.log(two() === 2 ? '  ok   two' : '  FAIL two');\nif (two() !== 2) process.exitCode = 1;\n",
    );
    put(
      'tools/work-test.js',
      "import { Worker, isMainThread, parentPort } from 'node:worker_threads';\nimport { spawnSync } from 'node:child_process';\nimport { work } from '../app/lib.js';\nif (process.argv[2]) console.log(work(1));\nelse if (isMainThread) { const w = new Worker(new URL(import.meta.url)); w.once('message', (m) => { console.log(m ? '  ok   work' : '  FAIL'); w.terminate(); }); }\nelse parentPort.postMessage(work(2));\n",
    );
    const env = { ...process.env };
    for (const k of [
      'CI',
      'NO_TRACE',
      'SUITE_TRACE_DIR',
      'SUITE_TIMES',
      'NODE_OPTIONS',
      'NODE_TEST_CONTEXT',
      'NODE_V8_COVERAGE',
    ])
      delete env[k];
    const old = new Date(Date.now() - 60000);
    const due = () => {
      for (const f of [
        'app/lib.js',
        'app/words.json',
        ...fs
          .readdirSync(tools)
          .filter((f) => f.endsWith('.js'))
          .map((f) => 'tools/' + f),
      ])
        fs.utimesSync(path.join(dir, f), old, old);
      const r = spawnSync(process.execPath, [path.join(tools, 'run-all.js'), '--due'], {
        cwd: dir,
        encoding: 'utf8',
        env,
      });
      return [...r.stdout.matchAll(/^(PASS|FAIL) {2}(\w+)-test/gm)]
        .map((m) => (m[1] === 'FAIL' ? '!' : '') + m[2])
        .sort()
        .join(' ');
    };
    const lib = fs.readFileSync(path.join(dir, 'app/lib.js'), 'utf8');
    assert.equal(due(), 'one two work', 'the first run is all of them');
    assert.equal(due(), '', 'and the next has nothing to do');
    put('app/lib.js', lib.replace('return 1', 'return 11'));
    assert.equal(due(), 'one');
    put('app/lib.js', lib.replace('return 1', 'return 11').replace('return 2', 'return 3'));
    assert.equal(due(), '!two');
    assert.equal(due(), '!two', 'a failure is due until it passes');
    put('app/lib.js', lib);
    assert.equal(due(), 'one two');
    put('app/lib.js', lib.replace('n * 3', 'n * 4'));
    assert.equal(due(), 'work', 'what only a worker ran');
    put('app/words.json', '["b"]');
    assert.equal(due(), 'two', 'a file read as data');
    put('tools/one-test.js', fs.readFileSync(path.join(tools, 'one-test.js'), 'utf8') + '// more\n');
    assert.equal(due(), 'one', 'a suite whose own file changed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
