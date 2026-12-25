// The band's shelf (app/src/ui/liveband/shelf.js): a take in pieces is laid on the band's grid, and which jams go first
// when there are more than it keeps. The rest of it, in a browser with a guitar in: tools/liveband-test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinTake, surplus, createShelf } from '../../app/src/ui/liveband/shelf.js';

const ones = (n, v = 1) => new Float32Array(n).fill(v);

test('a take in two pieces lands on the grid, each by its own round trip, the gap silent', () => {
  // the band's 1 is at 10 s; the first piece came in from 9.5 s, 100 ms late; the second from 11.5 s, 200 ms late
  const segs = [
    { seg: 'a', f0: 9500, sr: 1000, x: ones(1500) },
    { seg: 'b', f0: 11500, sr: 1000, x: ones(5000, 2) },
  ];
  const t = joinTake({ segs, zero: 10, seconds: 4, lags: { a: 0.1, b: 0.2 } });
  assert.equal(t.x.length, 4000);
  assert.deepEqual([t.x[0], t.x[899], t.x[900], t.x[1299], t.x[1300], t.x[3999]], [1, 1, 0, 0, 2, 2]);
});

test('nothing recorded, or nothing inside the jam, is no take', () => {
  assert.equal(joinTake({ segs: [null], zero: 0, seconds: 4 }), null);
  assert.equal(joinTake({ segs: [{ seg: 'a', f0: 0, sr: 1000, x: ones(10) }], zero: 5, seconds: 4 }), null);
});

test('songs go first, then scraps, then the oldest; one being played never', () => {
  const j = (id, at, length, more) => ({ id, at, session: { length }, ...more });
  const all = [
    j('old', 1, 64),
    j('scrap', 5, 8),
    j('song', 6, 64, { kept: true }),
    j('new', 7, 64),
    j('live', 0, 64, { live: true }),
  ];
  assert.deepEqual(
    surplus(all, 2).map((x) => x.id),
    ['song', 'scrap', 'old'],
  );
  assert.deepEqual(surplus(all, 5), []);
  assert.ok(!surplus(all, 1, 'new').some((x) => x.id === 'new' || x.id === 'live'));
});

test('with no IndexedDB it keeps them for the visit, and deletes a recording only when no song has it', async () => {
  const gone = [];
  const shelf = createShelf({ assets: { remove: async (a) => gone.push(a) }, keep: 2 });
  const rec = (id, at, used) => ({ id, at, used, session: { length: 32, player: { asset: `take-${id}` } } });
  for (const r of [rec('a', 1, true), rec('b', 2), rec('c', 3), rec('d', 4)]) await shelf.save(r);
  assert.equal(await shelf.persistent(), false);
  await shelf.tidy();
  assert.deepEqual(
    (await shelf.list()).map((x) => x.id),
    ['d', 'c'],
  );
  assert.deepEqual(gone, ['take-b']);
});
