// tools/lab-map.js picks the labs a change calls for, from what each lab's header says it judges. A header that has
// fallen behind the tree would leave a lab unrun and say nothing, so the headers are held to the tree here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judges, labsFor, readLabs } from '../../tools/lab-map.js';
import { MORE_DEMOS } from '../../app/src/core/demos/index.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LABS = readLabs(ROOT);
const BUILTIN = 'app/src/devices/builtin/';
const pick = (...files) =>
  Object.fromEntries([...labsFor(files, LABS)].map(([lab, { only }]) => [path.basename(lab, '.js'), only]));

// shared by every device, or a list of them: a lab for one says nothing, FULL=1 golden holds them all
const NO_LAB = ['index.js', 'lib.js'];

test('a change picks the labs that judge it, and nothing else', () => {
  assert.deepEqual(pick(BUILTIN + 'cab.js'), { cab: null });
  assert.deepEqual(pick(BUILTIN + 'chorus.js'), { sounds: ['chorus'] });
  assert.deepEqual(pick('app/src/core/demos/sodium.js'), { demos: ['sodium'] });
  assert.deepEqual(pick('app/src/core/demos/lido.js', 'app/src/core/demos/boiler-room.js'), {
    demos: ['lido', 'boiler-room'],
    'genre-demos': ['boiler-room'],
  });
  assert.deepEqual(
    pick('app/src/core/demos/lido.js', 'app/src/core/demos/lib.js'),
    { demos: null, 'genre-demos': null },
    'what the demos share runs them whole',
  );
  assert.deepEqual(pick('tools/lab/cab.js'), { cab: null }, "a lab's own change");
  assert.deepEqual(pick('tools/lab/demo-sound-worker.js'), { demos: null }, "its worker's");
  assert.deepEqual(pick(BUILTIN + 'lib.js', 'app/src/ui/rack.js', 'README.md', 'tools/golden-test.js'), {});
});

test('patterns: * stays in its folder, ** does not, a dot is a dot', () => {
  const labs = new Map([['tools/lab/x.js', '// Judges: a/*.js b/**\n// Judges, by ONLY: c/{d,e}.js']]);
  const got = (f) => labsFor([f], labs).get('tools/lab/x.js')?.only;
  assert.equal(got('a/b.js'), null);
  assert.equal(got('a/b/c.js'), undefined);
  assert.equal(got('a/bxjs'), undefined);
  assert.equal(got('b/c/d.txt'), null);
  assert.deepEqual(got('c/e.js'), ['e']);
  assert.equal(judges('// a lab that judges nothing'), null);
});

test('every lab says what it judges, and all of it is there', () => {
  const files = fs.readdirSync(path.join(ROOT, 'app/src'), { recursive: true }).map((f) => 'app/src/' + f);
  for (const [lab, text] of LABS) {
    const j = judges(text);
    if (/-worker\.js$/.test(lab)) {
      assert.ok(labsFor([lab], LABS).size, `${lab}: no lab names it`);
      continue;
    }
    assert.ok(j, `${lab} has no "// Judges: " line`);
    // (each name in a {a,b} on its own, so one that's gone doesn't hide behind the others)
    for (const p of j.paths) {
      const m = /\{([^}]*)\}/.exec(p);
      for (const one of m ? m[1].split(',').map((x) => p.replace(m[0], x)) : [p]) {
        const [re] = judges('// Judges: ' + one).whole;
        assert.ok(
          files.some((f) => re.test(f)),
          `${lab} judges ${one}, which isn't there`,
        );
      }
    }
    if (j.only.length) assert.match(text, /process\.env\.ONLY/, `${lab} says it takes ONLY`);
  }
});

test('every built-in device and every demo has a lab', () => {
  for (const f of fs.readdirSync(path.join(ROOT, BUILTIN)).filter((x) => !NO_LAB.includes(x)))
    assert.ok(
      labsFor([BUILTIN + f], LABS).size,
      `no lab judges ${BUILTIN}${f}: name it in one's "// Judges" line (sounds.js takes any device)`,
    );
  for (const d of MORE_DEMOS) {
    const labs = pick(`app/src/core/demos/${d.id}.js`);
    assert.deepEqual(labs.demos, [d.id]);
    assert.equal('genre-demos' in labs, !!d.targets, `${d.id}: genre-demos judges the demos that have targets`);
  }
});

test("a lab that judges a device judges the device's own helpers", () => {
  for (const [lab, text] of LABS) {
    const whole = judges(text)?.whole || [];
    for (const f of fs.readdirSync(path.join(ROOT, BUILTIN))) {
      if (!whole.some((re) => re.test(BUILTIN + f))) continue;
      const src = fs.readFileSync(path.join(ROOT, BUILTIN, f), 'utf8');
      for (const [, g] of src.matchAll(/^import .* from '\.\/([\w-]+\.js)'/gm))
        if (!NO_LAB.includes(g))
          assert.ok(
            whole.some((re) => re.test(BUILTIN + g)),
            `${lab} judges ${f}, which imports ${g}`,
          );
    }
  }
});
