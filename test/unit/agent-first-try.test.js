// What an agent sends first, taken as it was meant. Each of these came back refused in OverdubBench runs (docs/BENCH.md,
// "Running Claude") and cost the agent another go: an op named under "op", the master's fader set as a track's, a fade
// on the whole mix, the master read by name, a device looked for with several words, targets given as a list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeApp } from './helpers/fake-app.js';
import { catalogSchemas } from '../../app/src/agent/tools.js';
import { openStudio } from '../../tools/bench/studio.js';
import { loadTask, startSong } from '../../tools/bench/score.js';

const mk = () =>
  fakeApp({
    setup: [
      { type: 'track.add', ref: 'b', track: { name: 'Bass', instrument: { device: 'core.bass' } } },
      {
        type: 'clip.add',
        track: '$b',
        ref: 'c',
        clip: { start: 0, length: 16, notes: 'A1@0:4 F1@4:4 C2@8:4 G1@12:4' },
      },
    ],
  });
const by = { by: 'claude' };

test('the tools say an op is named under "type"', async () => {
  const all = await catalogSchemas();
  const item = all.find((t) => t.name === 'apply_ops').input_schema.properties.ops.items;
  assert.deepEqual(item.required, ['type']);
  const take = all.find((t) => t.name === 'propose_variations').input_schema.properties.variations.items;
  assert.deepEqual(take.properties.ops.items.required, ['type']);
});

test('an op named under "op" is applied; one with no name is still refused', async () => {
  const app = mk();
  const r = await app.tools.run(
    'apply_ops',
    { label: 'down', ops: [{ op: 'track.set', track: 'Bass', patch: { gain: -3 } }] },
    by,
  );
  assert.ok(r.ok, r.error);
  assert.equal(app.store.get().tracks[0].gain, -3);
  const no = await app.tools.run('apply_ops', { label: 'x', ops: [{ track: 'Bass', patch: { gain: -9 } }] }, by);
  assert.match(no.error, /has no "type"/);
  // the ops an agent may not send are refused by either name
  const kept = await app.tools.run('apply_ops', { label: 'x', ops: [{ op: 'device.define', device: {} }] }, by);
  assert.match(kept.error, /can't be sent by an agent/);
});

test('while a take records, an op named under "op" is held back as any other', async () => {
  const app = mk();
  app.input = { recorder: { state: 'recording', tracks: [app.store.get().tracks[0].id] } };
  for (const key of ['type', 'op']) {
    const r = await app.tools.run('apply_ops', { label: 'x', ops: [{ [key]: 'time.insert', at: 0, length: 4 }] }, by);
    assert.equal(r.error, 'recording', `named under "${key}"`);
  }
});

test('one note is changed or taken out by where it is', async () => {
  const app = mk();
  const clip = app.store.get().tracks[0].clips[0];
  const notes = () => app.store.get().tracks[0].clips[0].notes.map((n) => `${n.p}@${n.t}`);
  const ops = [
    { type: 'notes.set', track: 'Bass', clip: clip.id, notes: [{ id: 'F1@4', p: 'G1' }] },
    { type: 'notes.remove', track: 'Bass', clip: clip.id, ids: ['C2@8:4*0.8'] },
  ];
  const r = await app.tools.run('apply_ops', { label: 'fix', ops }, by);
  assert.ok(r.ok, r.error);
  assert.deepEqual(notes(), ['33@0', '31@4', '31@12']);
  assert.deepEqual(r.edited, ['Bass: notes in bars 2–3 of the song']);
  const no = await app.tools.run('apply_ops', { label: 'x', ops: [{ ...ops[1], ids: ['C2@9'] }] }, by);
  assert.match(no.error, /no note C2@9 in clip/);
  assert.match(no.hint, /A1@0:4/);
});

test('a clip is moved where it was said, or refused', async () => {
  const app = mk();
  const clip = () => app.store.get().tracks[0].clips[0];
  const move = (extra) =>
    app.tools.run(
      'apply_ops',
      { label: 'm', ops: [{ type: 'clip.move', track: 'Bass', clip: clip().id, ...extra }] },
      by,
    );
  assert.ok((await move({ to: 16 })).ok);
  assert.equal(clip().start, 16);
  const no = await move({ when: 0 });
  assert.match(no.error, /nowhere to move to/);
  assert.equal(clip().start, 16);
});

test('a new lane says what it does to the rest of the song', async () => {
  const app = mk();
  const write = (points) =>
    app.tools.run(
      'apply_ops',
      { label: 'pan', ops: [{ type: 'auto.write', track: 'Bass', param: 'pan', points }] },
      by,
    );
  const r = await write('8:-0.7 16:0.7');
  assert.match(r.lanes[0], /beats 0–8 now plays -0\.7 \(it was 0\)/);
  const fix = r.lanes[0].match(/"(0:[^"]+)"/)[1];
  await app.tools.run('undo', {}, by);
  const again = await write(`${fix} 8:-0.7 16:0.7`);
  assert.equal(again.lanes, undefined);
});

test('a moved section label says the music stayed', async () => {
  const app = mk();
  await app.tools.run(
    'apply_ops',
    { label: 's', ops: [{ type: 'section.add', section: { name: 'Verse', start: 0, length: 8 } }] },
    by,
  );
  const r = await app.tools.run(
    'apply_ops',
    { label: 's', ops: [{ type: 'section.set', section: 'Verse', patch: { start: 8 } }] },
    by,
  );
  assert.match(r.sections_note, /the label only/);
});

test('a device on no track says so', async () => {
  const studio = await openStudio(startSong(loadTask('device-tremolo')));
  const device = {
    id: 'claude.half',
    name: 'Half',
    kind: 'effect',
    cat: 'utility',
    params: [],
    kernel:
      '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.9; R[i] *= 0.9; } } }; } })',
  };
  const loose = await studio.run('define_device', { device });
  assert.match(loose.not_in_use, /no track has it yet/);
  const on = await studio.run('define_device', { device, use_on: { track: 'Bell' } });
  assert.equal(on.not_in_use, undefined);
});

test('the master answers where a track does', async () => {
  const app = mk();
  const set = await app.tools.run(
    'apply_ops',
    { label: 'm', ops: [{ type: 'track.set', track: 'master', patch: { gain: -2 } }] },
    by,
  );
  assert.ok(set.ok, set.error);
  assert.equal(app.store.get().master.gain, -2);
  assert.match((await app.tools.run('get_project', { track: 'master' }, by)).song, /master/);
  assert.match((await app.tools.run('get_project', { track: 'Nobody' }, by)).error, /no track "Nobody"/);
  const less = await app.tools.run('adjust', { axis: 'level', direction: 'less', target: { track: 'master' } }, by);
  assert.ok(less.ok, less.error);
  assert.ok(app.store.get().master.gain < -2);
});

test('a fade on the master fades the song, and one undo takes it out', async () => {
  const app = mk();
  const r = await app.tools.run(
    'adjust',
    { axis: 'level', target: { track: 'master' }, over: { bars: [3, 4] }, shape: 'fade_out' },
    by,
  );
  assert.ok(r.ok, r.error);
  const lane = app.store.get().master.auto?.[0] ?? Object.values(app.store.get().master.auto || {})[0];
  assert.ok(lane, 'the master has a lane');
  assert.deepEqual([lane.points[0].t, lane.points[0].v, lane.points.at(-1).t, lane.points.at(-1).v], [8, 0, 16, -60]);
  await app.tools.run('undo', {}, by);
  assert.equal(Object.keys(app.store.get().master.auto || {}).length, 0);
});

test('several words find the devices that have the most of them', async () => {
  const app = mk();
  app.devices = await import('../../app/src/devices/registry.js');
  await import('../../app/src/devices/builtin/index.js');
  const r = await app.tools.run('list_devices', { kind: 'effect', query: 'width mono' }, by);
  assert.match(r.devices, /core\.width/);
  assert.match(r.note, /as it stands/);
  assert.equal((await app.tools.run('list_devices', { query: 'zzz qqq' }, by)).count, 0);
});

test('a phrase can be tried on a track without touching the song', async () => {
  const { openStudio } = await import('../../tools/bench/studio.js');
  const app = mk();
  const studio = await openStudio(app.store.get());
  const was = JSON.stringify(studio.song());
  const soft = await studio.run('render_and_measure', { tracks: ['Bass'], notes: 'A2@0:1*0.2', compare_to: 'none' });
  const hard = await studio.run('render_and_measure', { tracks: ['Bass'], notes: 'A2@0:1*1', compare_to: 'none' });
  assert.match(soft.scope, /Bass playing 1 test note/);
  assert.ok(hard.lufs > soft.lufs + 1, `soft ${soft.lufs}, hard ${hard.lufs}`);
  const bad = await studio.run('render_and_measure', { tracks: ['Bass'], notes: 'zz' });
  assert.match(bad.error, /^could not read note/);
  assert.match((await studio.run('render_and_measure', { notes: 'A2@0:1' })).error, /one instrument track/);
  assert.equal(JSON.stringify(studio.song()), was);
});

test('the master, measured, is the mix', async () => {
  const studio = await openStudio(startSong(loadTask('device-tremolo')));
  const mix = await studio.run('render_and_measure', { bars: [1, 1] });
  const master = await studio.run('render_and_measure', { bars: [1, 1], tracks: ['master'] });
  assert.equal(master.lufs, mix.lufs);
  assert.match(master.scope, /the mix/);
});
