// Checks for OverdubBench (tools/bench/, docs/BENCH.md): the scorers discriminate and repeat.
// Every task has a hand-made solution (tools/bench/oracles/<task>.json) that scores at least 0.9, the do-nothing
// baseline scores under 0.5, the near misses (oracles/near-misses/) score under 0.5, a run replayed from an MCP
// tool-call log scores what its ops score, and every score comes out the same twice: fresh renders, fresh random ids.
// The sandbox checks (Node --permission child processes: run.js and render.js reading only what they need) stay in
// tools/bench-test.js. BENCH_ALL=1 scores every task.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadTask,
  listTasks,
  startSong,
  applyOps,
  scoreTask,
  transactionsOf,
  CHECK_KINDS,
  HERE,
} from '../../tools/bench/score.js';
import { T } from './_t.js';

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (task, input, opts) => {
  const start = startSong(task);
  const r = applyOps(start, input);
  if (!r.ok) return { error: r.error };
  return scoreTask(task, r.song, { start, ...opts });
};

const ids = listTasks();
test('the tasks are well formed', () => {
  T.ok(ids.length >= 12 && ids.length <= 16, `${ids.length} tasks (12-16)`);
  const fams = {};
  for (const id of ids) {
    const t = loadTask(id);
    fams[t.family] = (fams[t.family] || 0) + 1;
  }
  T.ok(
    ['mix', 'writing', 'device', 'editing'].every((f) => fams[f] >= 2),
    `every family has tasks (${Object.entries(fams)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')})`,
  );
  for (const id of ids) {
    const t = loadTask(id);
    const problems = [];
    if (t.id !== id) problems.push(`id "${t.id}" is not the file name`);
    if (!t.instruction || t.instruction.length < 40) problems.push('no instruction');
    if (!t.checks.some((c) => !c.gate)) problems.push('no scored check');
    const cids = new Set();
    for (const c of t.checks) {
      if (cids.has(c.id)) problems.push(`duplicate check id ${c.id}`);
      cids.add(c.id);
      if (!CHECK_KINDS.includes(c.kind)) problems.push(`unknown kind ${c.kind}`);
      if (!Array.isArray(c.target) || c.target.length !== 2) problems.push(`check ${c.id} has no [lo, hi] target`);
      if (!c.label) problems.push(`check ${c.id} has no label`);
    }
    let song = null;
    try {
      song = startSong(t);
    } catch (e) {
      problems.push(e.message);
    }
    // graph devices can't run in the canonical render: a task may only need kernels
    if (song)
      for (const tr of song.tracks)
        for (const x of [tr.instrument, ...tr.inserts].filter(Boolean))
          if (/^(pedal|amp)\./.test(x.device)) problems.push(`${tr.name} uses graph device ${x.device}`);
    if (!fs.existsSync(path.join(HERE, 'oracles', id + '.json'))) problems.push('no oracle');
    T.ok(
      !problems.length,
      `${id}: well formed, starting song builds, kernel devices only, has an oracle${problems.length ? ' — ' + problems.join('; ') : ''}`,
    );
  }
});
test('an MCP run, replayed', () => {
  const o = read(path.join(HERE, 'oracles', 'device-dotted-echo.json'));
  const calls = {
    calls: [
      { tool: 'get_project', input: { detail: 'full' } },
      { tool: 'define_device', input: { device: o.ops[0].device, use_on: { track: 'Snaps' }, label: 'dotted echo' } },
      { tool: 'render_and_measure', input: { tracks: ['Snaps'] } },
    ],
  };
  T.ok(transactionsOf(calls).length === 1, 'a tool-call log replays apply_ops and define_device and skips the rest');
  const s = run(loadTask('device-dotted-echo'), calls);
  const ops = run(loadTask('device-dotted-echo'), o);
  T.ok(
    !s.error && !ops.error && s.score === ops.score,
    `define_device with use_on scores what its ops score (${s.score})`,
  );
  const bad = applyOps(startSong(loadTask('mix-bass-under-kick')), [
    { type: 'track.set', track: 'Nobody', patch: { gain: -3 } },
  ]);
  T.ok(
    !bad.ok && /no track "Nobody"/.test(bad.error),
    `ops that fail are reported, not scored (${bad.error?.slice(0, 60)}…)`,
  );
});
// Every score is a render of the task's song, so an everyday run scores the tasks in QUICK (each family, every kind of
// check but the whole mix's loudness and width), and BENCH_ALL=1 scores all of them: run that after changing the scorer,
// a task, an oracle or a device the bench songs play.
const QUICK = [
  'device-decaying-instrument',
  'device-dotted-echo',
  'device-rumble-filter',
  'edit-quantize-swing',
  'mix-bass-under-kick',
  'write-bassline',
  'write-harmonize-hook',
];
const scored = process.env.BENCH_ALL ? ids : QUICK;
const oracleOf = (id) => read(path.join(HERE, 'oracles', `${id}.json`));
const strip = (s) => JSON.stringify({ ...s, checks: s.checks.map(({ label, ...c }) => c) });
const first = {};
test('oracles, baselines, near misses', () => {
  for (const id of scored) {
    const task = loadTask(id);
    const oracle = run(task, oracleOf(id));
    const base = run(task, []);
    first[id] = oracle;
    T.ok(
      !oracle.error && oracle.score >= 0.9,
      `${id}: the oracle scores ${oracle.error ? `nothing (${oracle.error})` : oracle.score.toFixed(3)} (≥ 0.9)`,
    );
    T.ok(!base.error && base.score < 0.5, `${id}: doing nothing scores ${base.score?.toFixed(3)} (< 0.5)`);
  }
  const nearDir = path.join(HERE, 'oracles', 'near-misses');
  for (const f of fs.readdirSync(nearDir).filter((x) => x.endsWith('.json'))) {
    const near = read(path.join(nearDir, f));
    if (!scored.includes(near.task)) continue;
    const s = run(loadTask(near.task), near);
    T.ok(!s.error && s.score < 0.5, `near miss ${f}: ${s.score?.toFixed(3)} (< 0.5): ${near.why}`);
  }
});
test("every oracle's ops apply, and what it wrote scores full marks on every check read off the notes", () => {
  const RENDERED = /^(measure|key|echoTime|echoLevel|dryKept|decayTime|decayPeak|toneGain)$/;
  for (const id of ids) {
    const task = loadTask(id);
    const s = run({ ...task, checks: task.checks.filter((c) => !RENDERED.test(c.kind)) }, oracleOf(id));
    const short = s.error || s.checks.filter((c) => c.score < 1).map((c) => `${c.id} ${c.value}`);
    T.ok(!short.length, `${id}: ${short}`);
  }
});
test('a wrong answer loses on the note checks: every note a semitone up, a line that rubs', () => {
  const notes = (song, only) =>
    song.tracks.filter((t) => !only || only(t)).flatMap((t) => t.clips.flatMap((c) => c.notes || []));
  const wrong = (id, kinds, spoil) => {
    const task = loadTask(id),
      start = startSong(task),
      { song } = applyOps(start, oracleOf(id));
    spoil(song, start);
    const s = scoreTask({ ...task, checks: task.checks.filter((c) => kinds.includes(c.kind)) }, song, { start });
    return s.checks.filter((c) => kinds.includes(c.kind));
  };
  const up = (song) => {
    for (const n of notes(song)) n.p += 1;
  };
  for (const id of ids.filter((x) => loadTask(x).checks.some((c) => c.kind === 'unchanged'))) {
    const cs = wrong(id, ['unchanged', 'transposed'], up);
    T.ok(cs.length && cs.every((c) => c.value === 0 && c.score === 0), `${id}: ${JSON.stringify(cs)}`);
  }
  const [rub] = wrong('write-counter-melody', ['clashes'], (song, start) => {
    const was = new Set(start.tracks.map((t) => t.id)),
      hook = song.tracks.find((t) => t.name === 'Hook');
    const line = song.tracks.find((t) => !was.has(t.id));
    line.clips = structuredClone(hook.clips).map((c) => ({ ...c, id: `${c.id}x` }));
    for (const n of notes(song, (t) => t === line)) n.p += 1;
  });
  T.ok(rub.value >= 4 && rub.score < 0.5, `the hook a semitone up rubs on the strong beats: ${JSON.stringify(rub)}`);
});
test('width and loudness, measured on one bar: the smeared bass is wide in the lows, the oracle makes it mono', () => {
  const task = loadTask('mix-mono-low-end');
  const bar = { ...task, checks: task.checks.map((c) => ({ ...c, scope: { tracks: ['Bass'], from: 0, to: 4 } })) };
  const at = (ops) => Object.fromEntries(run(bar, ops).checks.map((c) => [c.id, c]));
  const before = at([]),
    after = at(oracleOf(task.id));
  T.ok(before.lows.value > -30 && before.lows.score < 1, `before: ${before.lows.value} dB of side in the lows`);
  T.ok(after.lows.value <= -30 && after.lows.score === 1, `after: ${after.lows.value} dB`);
  T.ok(before.level.value === 0 && Math.abs(after.level.value) <= 1, `level against before: ${after.level.value} LU`);
});
test('determinism', () => {
  // (fresh renders and fresh random ids; the mixes and the longer songs under BENCH_ALL)
  const twice = process.env.BENCH_ALL ? ids : [...QUICK.slice(0, 4), 'write-bassline'];
  const differ = twice.filter((id) => strip(run(loadTask(id), oracleOf(id), { cache: false })) !== strip(first[id]));
  T.ok(!differ.length, `every oracle scores the same twice, check by check; differ: ${differ.join(', ')}`);
});
