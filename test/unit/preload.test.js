// app/index.html's modulepreload list (tools/preload.js writes it): every line names a file that is there, once, and
// the list still covers nearly all of what a load imports. A few new modules missing from it only load a little later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { listed, wanted } from '../../tools/preload.js';

test('the studio page preloads files that exist, each once', () => {
  const list = listed();
  assert.equal(new Set(list).size, list.length, 'no module twice');
  const gone = list.filter((href) => !fs.existsSync(new URL(`../../app/${href}`, import.meta.url)));
  assert.deepEqual(gone, [], 'run node tools/preload.js');
});

test('the list covers what a load imports', () => {
  const list = new Set(listed());
  const want = wanted().map((x) => x.href);
  const missing = want.filter((href) => !list.has(href));
  assert.ok(want.length > 300, `the import walk found ${want.length} modules`);
  assert.ok(
    missing.length <= want.length * 0.05,
    `${missing.length} missing (node tools/preload.js): ${missing.slice(0, 5).join(', ')}`,
  );
});
