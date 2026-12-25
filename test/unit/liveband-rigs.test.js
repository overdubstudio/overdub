// The live band's gear (core/liveband/rigs.js): every style, player and weight of rig names devices the studio has, with
// params they take, a drummer who has every drum the contract names, and nothing to download in the light one.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../../app/src/devices/builtin/index.js';
import '../../app/src/devices/guitar/index.js';
import { getDevice } from '../../app/src/devices/registry.js';
import { kitNotes } from '../../app/src/core/music.js';
import { rigFor, LIVE_STYLES, KIT_MB } from '../../app/src/core/liveband/rigs.js';

const DRUMS = [36, 38, 37, 40, 42, 44, 46, 49, 57, 51, 53, 41, 43, 45, 47, 48, 50, 54, 70, 39];
const PARTS = ['drums', 'bass', 'keys', 'guitar', 'you'];
const all = LIVE_STYLES.flatMap((style) =>
  ['keys', 'guitar', 'audio'].flatMap((player) =>
    [true, false].map((light) => ({ style, player, light, rig: rigFor(style, { player, light }) })),
  ),
);

test('the eight styles of the contract each have a rig', () => {
  assert.deepEqual([...LIVE_STYLES].sort(), ['blues', 'funk', 'jazz', 'lofi', 'neosoul', 'pop', 'reggae', 'rock']);
  assert.deepEqual(rigFor('polka'), rigFor('pop'));
});

test('every device exists, runs as a kernel (so Node renders the song) and takes the params it is given', () => {
  for (const { style, player, light, rig } of all)
    for (const x of [
      ...PARTS.flatMap((p) => [{ device: rig[p].device, params: rig[p].params, inst: true }, ...rig[p].inserts]),
      ...rig.master.inserts,
    ]) {
      if (x.inst && x.device === null) {
        assert.equal(player, 'audio');
        continue;
      }
      const where = `${style}/${player}/${light ? 'light' : 'full'} ${x.device}`,
        def = getDevice(x.device);
      assert.ok(def, where);
      assert.ok(!def.build, `${where} is a graph device`);
      for (const [k, v] of Object.entries(x.params)) {
        const p = def.params.find((q) => q.key === k);
        assert.ok(p, `${where} has no ${k}`);
        assert.ok(v >= (p.min ?? 0) && v <= (p.max ?? p.opts.length - 1), `${where} ${k} = ${v}`);
      }
    }
});

test('the drums play every number the band may send', () => {
  for (const { style, rig } of all) {
    const names = kitNotes(getDevice(rig.drums.device));
    for (const p of DRUMS) assert.ok(names[p], `${style}: ${rig.drums.device} has no ${p}`);
  }
});

test('light needs no kit; full says which it needs', () => {
  for (const { style, player, light, rig } of all) {
    const needs = PARTS.map((p) => rig[p].device).filter((d) => d && getDevice(d).data);
    if (light) assert.deepEqual([needs, rig.kits], [[], []], `${style}/${player}`);
    else assert.deepEqual(rig.kits.map((k) => k.device).sort(), [...new Set(needs)].sort());
    for (const p of PARTS)
      for (const x of rig[p].inserts)
        if (getDevice(x.device).data)
          assert.equal(x.params.cab, 0, `${x.device} plays its own cab, so it never waits for a file`);
    for (const k of rig.kits) assert.equal(k.mb, KIT_MB[k.device]);
  }
});

test("faders are sane, you are in the middle, and a rig is nobody else's to change", () => {
  for (const { rig } of all) {
    for (const p of PARTS) assert.ok(rig[p].gain > -16 && rig[p].gain <= 6 && Number.isFinite(rig[p].pan));
    assert.equal(rig.you.pan, 0);
    assert.ok(rig.keys.pan * rig.guitar.pan < 0);
  }
  rigFor('funk').bass.params.tone = 99;
  assert.notEqual(rigFor('funk').bass.params.tone, 99);
});

test('the band never picks up the keyboard you are playing', () => {
  for (const s of LIVE_STYLES)
    for (const light of [true, false]) {
      const r = rigFor(s, { light });
      assert.notEqual(r.keys.device, r.you.device, s);
    }
});
