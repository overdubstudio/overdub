// What a new drum part starts with (app/src/core/newkit.js): the newer models, on new tracks only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEW_KIT, newKitParams } from '../../app/src/core/newkit.js';
import { getDevice, presetOf } from '../../app/src/devices/registry.js';
import '../../app/src/devices/builtin/index.js';
import { kitFor } from '../../app/src/core/grooves.js';
import { planStart } from '../../app/src/core/start.js';
import { createProject } from '../../app/src/core/project.js';
import * as devices from '../../app/src/devices/registry.js';
import { fakeApp } from './helpers/fake-app.js';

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

// ---- what an agent reads, and what its ops start with (agent/tools.js)
const OLD = { kit: 2, room: 0.3 };
function song() {
  const app = fakeApp({ getDevice: devices.getDevice, devices, project: createProject() });
  app.summarize = () => ''; // (the studio has one; get_project then writes its own, with the devices' words)
  const add = (name, device, params) =>
    app.store.dispatch({ type: 'track.add', track: { name, instrument: { device, params } } }, { by: 'you' });
  add('Old kit', 'core.drums', OLD);
  add('Plain kit', 'core.drums', {});
  add('Old room', 'core.drumroom', { mix_oh: -5 });
  add('Keys', 'core.keys', {});
  const at = (name) => app.store.get().tracks.find((t) => t.name === name).instrument;
  const run = async (ops) => {
    const r = await app.tools.run('apply_ops', { ops, label: 'test' }, { by: 'claude' });
    assert.ok(!r.error, r.error);
  };
  return { app, at, run };
}

test('an agent reads the models an old kit plays, so its copy plays them too', async () => {
  const { app, at, run } = song();
  for (const name of ['Old kit', 'Plain kit', 'Old room']) {
    const { device, params } = at(name);
    const { song: text } = await app.tools.run('get_project', { track: name }, { by: 'claude' });
    const line = text.split('\n').find((l) => l.includes(device));
    const read = JSON.parse(line.match(/\{.*?\}/)[0]);
    for (const k of Object.keys(NEW_KIT[device])) assert.equal(read[k], 0, `${name}: ${k} is said (${line})`);
    await run([{ type: 'track.add', track: { name: `${name} 2`, instrument: { device, params: read } } }]);
    const sound = (p) => devices.paramValues(devices.getDevice(device), p);
    assert.deepEqual(sound(at(`${name} 2`).params), sound(params), name);
  }
  await run([{ type: 'track.add', track: { name: 'New', instrument: { device: 'core.drums' } } }]);
  assert.deepEqual(at('New').params, NEW_KIT['core.drums'], 'a new part beside them starts new');
});

test('a second set in one call leaves the models the first one asked for', async () => {
  const set = (track, params) => ({ type: 'instrument.set', track, device: 'core.drums', params });
  const { at, run } = song();
  await run([set('Keys', { hat_model: 0, cym_model: 0 }), set('Keys', { kit: 2 })]);
  assert.deepEqual(at('Keys').params, { ...NEW_KIT['core.drums'], hat_model: 0, cym_model: 0, kit: 2 });
});
