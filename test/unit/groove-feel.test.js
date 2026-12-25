// What a new drum part is played with (realize's rules: 'drummer') and a drum grid's feel: 'played'. The loop as written
// must stay exactly as it was for everything that doesn't ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../app/src/core/grooves.js';
import { parseGrid } from '../../app/src/core/music.js';
import { createProject } from '../../app/src/core/project.js';

const play = (id, o = {}) => G.realize(id, { tempo: 110, seed: 5, length: 64, rules: 'drummer', ...o });
const bars = (notes, fams = ['kick', 'snare']) => {
  const out = Array.from({ length: 16 }, () => []);
  for (const n of notes)
    if (fams.includes(G.familyOf(n.p)))
      out[Math.min(15, Math.floor((n.t + 0.1) / 4))].push(`${n.p}@${Math.round(n.t * 4) % 16}`);
  return out.map((b) => b.sort().join(' '));
};

test('a part varies across four bars and its first bar is the groove as written', () => {
  const b = bars(play('rock/straight-eighths'));
  const written = bars(G.realize('rock/straight-eighths', { tempo: 110, human: 0, length: 64 }));
  for (const k of [0, 4, 8, 12]) assert.equal(b[k], written[k], `bar ${k + 1} is as written`);
  const changed = b.filter((x, i) => x !== written[i]).length;
  assert.ok(changed >= 2 && changed <= 11, `${changed} of 16 bars change`);
});

test('the same seed is the same part, another seed another, and human 0 is the bare loop', () => {
  assert.deepEqual(play('funk/ghost-notes'), play('funk/ghost-notes'));
  assert.notDeepEqual(play('funk/ghost-notes'), play('funk/ghost-notes', { seed: 6 }));
  assert.deepEqual(
    play('funk/ghost-notes', { human: 0 }),
    G.realize('funk/ghost-notes', { tempo: 110, seed: 5, length: 64, human: 0 }),
  );
});

test('the downbeat kick and the backbeats are never lost, and every note is sound', () => {
  for (const g of G.GROOVES()) {
    const at = (n, t, fam) => n.some((x) => G.familyOf(x.p) === fam && Math.abs(x.t - t) < 0.2);
    const length = Math.max(16, g.length),
      n = G.realize(g.id, { tempo: g.tempo[0], seed: 2, length, rules: 'drummer' }),
      w = G.realize(g.id, { tempo: g.tempo[0], seed: 2, length, human: 0 });
    for (const x of n)
      assert.ok(x.t >= 0 && x.t + x.d <= length + 1e-6 && x.v >= 0.05 && x.v <= 1, `${g.id}: ${JSON.stringify(x)}`);
    for (const h of w) {
      if (G.familyOf(h.p) === 'kick' && h.t % 4 < 0.01) assert.ok(at(n, h.t, 'kick'), `${g.id}: the one at ${h.t}`);
      if (G.familyOf(h.p) === 'snare' && h.v > 0.9) assert.ok(at(n, h.t, 'snare'), `${g.id}: the snare at ${h.t}`);
    }
  }
});

test('a machine keeps to its loop', () => {
  const b = bars(play('house/jack')),
    w = bars(G.realize('house/jack', { tempo: 110, human: 0, length: 64 }));
  assert.ok(b.filter((x, i) => x !== w[i]).length <= 2);
});

test('fills grow, and go from hand to hand', () => {
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  let rise = 0,
    fills = 0;
  for (const g of G.GROOVES().filter((x) => x.part === 'fill')) {
    const v = (rules) =>
      G.realize(g.id, { tempo: g.tempo[0], seed: 3, rules })
        .filter((n) => ['snare', 'tom'].includes(G.familyOf(n.p)))
        .map((n) => n.v);
    const a = v('drummer'),
      b = v(null);
    if (a.length < 6) continue;
    const half = (x) => mean(x.slice(x.length >> 1)) / mean(x.slice(0, x.length >> 1));
    fills++;
    rise += half(a) > half(b) ? 1 : 0;
  }
  assert.ok(fills > 20 && rise / fills > 0.7, `${rise} of ${fills} fills grow more`);
});

test('what is put in a song is played by the drummer', () => {
  const r = G.planPut(createProject(), { groove: 'rock/straight-eighths', bars: 8, seed: 5 });
  const clip = r.ops.find((o) => o.type === 'clip.add').clip;
  assert.deepEqual(
    clip.notes,
    G.realize('rock/straight-eighths', { tempo: createProject().tempo, seed: 5, length: 32, rules: 'drummer' }),
  );
});

test('a grid is exact unless it asks to be played', () => {
  const grid = { steps: 16, step: 0.25, rows: { kick: 'x...x...', snare: '....X.oo', hat: 'xxxxxxxx' } };
  const plain = parseGrid(grid),
    played = parseGrid({ ...grid, feel: 'played' });
  assert.deepEqual(
    plain.filter((n) => n.p === 42).map((n) => [n.t, n.v]),
    [...Array(8)].map((_, i) => [i * 0.25, 0.8]),
  );
  assert.deepEqual(played, parseGrid({ ...grid, feel: 'played' }), 'the same grid is the same performance');
  assert.equal(played.length, plain.length);
  const hats = played.filter((n) => n.p === 42).map((n) => n.v);
  assert.equal(new Set(hats).size, 8);
  for (const n of played) {
    const w = plain.reduce((a, b) =>
      b.p === n.p && (a.p !== n.p || Math.abs(b.t - n.t) < Math.abs(a.t - n.t)) ? b : a,
    );
    assert.ok(Math.abs(w.t - n.t) < 0.05, 'within a few thousandths of a beat');
  }
  const sn = played.filter((n) => n.p === 38);
  assert.ok(sn[0].v > 0.85 && sn[1].v < 0.6 && sn[2].v < 0.6, 'a ghost stays a ghost');
  assert.throws(() => parseGrid({ ...grid, feel: 'groovy' }), /feel/);
});

test('a played bar stays one bar long, and its accented hats stay accents', () => {
  let over = 0,
    lost = 0,
    pairs = 0;
  for (let i = 0; i < 100; i++) {
    const kick = `x${'.'.repeat(i % 12)}x`;
    const grid = { steps: 16, step: 0.25, feel: 'played', rows: { hat: 'x.X.x.X.x.X.x.Xx', kick } };
    const notes = parseGrid(grid);
    if (Math.max(...notes.map((n) => n.t + n.d)) > 4 + 1e-9) over++;
    const hats = notes.filter((n) => n.p === 42);
    for (let j = 0; j < 8; j += 2, pairs++) if (hats[j + 1].v <= hats[j].v) lost++;
  }
  assert.equal(over, 0);
  assert.ok(lost / pairs < 0.03, `${lost} of ${pairs} accents under the plain hit before them`);
});

test('the mixed kits play half-open hats and a flam as two strokes; a kit without them gets General MIDI', () => {
  assert.equal(G.articulationsOf('core.drumroom'), true);
  assert.equal(G.articulationsOf('core.drums'), false);
  const half = G.GROOVES().find((g) => g.art?.open === 24);
  const flam = G.GROOVES().find((g) => g.hits.some((h) => (h.mark === 'f' || h.mark === 'F') && h.p === 38));
  for (const device of ['core.mainroom', 'core.redlight']) {
    const articulations = G.articulationsOf(device);
    const open = G.realize(half, { seed: 3, articulations, rules: 'drummer' }).filter((n) => n.p === 24);
    assert.ok(open.length && open.every((n) => n.mod >= 0.3 && n.mod <= 0.85));
    assert.ok(G.realize(flam, { seed: 3, articulations }).every((n) => n.p !== 31));
  }
  assert.ok(G.realize(half, { seed: 3, rules: 'drummer' }).every((n) => n.p !== 24 && n.mod === undefined));
});

test('a drummer plays ghosts well under the backbeat', () => {
  const sn = G.realize(G.getGroove('funk/ghost-notes'), { seed: 2, length: 32, rules: 'drummer' }).filter(
    (n) => n.p === 38,
  );
  const mid = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const ratio = mid(sn.filter((n) => n.v < 0.5).map((n) => n.v)) / mid(sn.filter((n) => n.v > 0.75).map((n) => n.v));
  assert.ok(ratio > 0.22 && ratio < 0.36, `ghosts at ${ratio.toFixed(2)} of the backbeat`);
});
