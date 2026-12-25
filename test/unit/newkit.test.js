// What a new drum part starts with (app/src/core/newkit.js): the newer models, on new tracks only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEW_KIT, newKitParams } from '../../app/src/core/newkit.js';
import { getDevice, presetOf } from '../../app/src/devices/registry.js';
import '../../app/src/devices/builtin/index.js';
import { kitFor } from '../../app/src/core/grooves.js';
import { planStart } from '../../app/src/core/start.js';
import { createProject } from '../../app/src/core/project.js';

test('every param a new kit is given is one the device has, and the defaults never moved', () => {
  for (const [id, params] of Object.entries(NEW_KIT)) {
    const d = getDevice(id);
    assert.ok(d, `${id} is a device`);
    for (const [k, v] of Object.entries(params)) {
      const p = d.params.find((x) => x.key === k);
      assert.ok(p, `${id} has ${k}`);
      assert.ok(Number.isInteger(v) && p.opts[v], `${id} ${k} ${v} is one of its options`);
      assert.equal(p.def, 0, `${id} ${k}: a stored song without it still plays the original`);
    }
  }
});

test('Gobo Kit gives a new part AUTO, by name', () => {
  const d = getDevice('core.drums');
  for (const [k, v] of Object.entries(NEW_KIT['core.drums']))
    assert.equal(d.params.find((x) => x.key === k).opts[v], 'AUTO');
});

test('what was asked for wins, and any other device gets only that', () => {
  assert.deepEqual(newKitParams('core.drums', { kit: 2, hat_model: 0 }), {
    ...NEW_KIT['core.drums'],
    kit: 2,
    hat_model: 0,
  });
  assert.deepEqual(newKitParams('core.keys'), {});
  assert.deepEqual(newKitParams('core.keys', { voice: 1 }), { voice: 1 });
  assert.deepEqual(newKitParams(null), {});
  assert.notEqual(newKitParams('core.drums'), NEW_KIT['core.drums'], 'a copy, so a track never holds the table');
});

test("a new kit is its device's first preset", () => {
  for (const id of Object.keys(NEW_KIT))
    assert.equal(presetOf(getDevice(id), newKitParams(id))?.name, getDevice(id).presets[0].name);
});

test('a tapped beat and a groove from the library both start on the new models', () => {
  const add = planStart(createProject(), { notes: [], bpm: 100 }).ops.find((o) => o.type === 'track.add');
  assert.deepEqual(add.track.instrument, { device: 'core.drums', params: newKitParams('core.drums') });
  assert.equal(kitFor('rock').params.hat_model, NEW_KIT['core.drums'].hat_model);
  assert.equal(kitFor('rock', { studioA: true }).params.cym_model, NEW_KIT['core.drumroom'].cym_model);
});
