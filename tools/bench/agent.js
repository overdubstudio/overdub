// Run the studio's own agent through OverdubBench: Claude Code, signed in with your Claude plan, holding the studio's
// system prompt and tools and nothing else (server/local-claude.js turnArgs: the same turn the Agent panel sends), on a
// studio with no page (tools/bench/studio.js). No API key is used, no browser opens and nothing makes a sound.
//
//   node tools/bench/agent.js --model claude-sonnet-5-6 [--tasks a,b | --family mix] [--trials 1] [--par 3]
//                             [--out tools/.out/bench/<name>] [--timeout 600]
//   node tools/bench/agent.js --report <out dir> [<out dir> ...]     the table again; two or more: side by side
//
// Each run leaves <out>/<model>/<task>.<trial>/: start.json, calls.jsonl, final.json, said.txt (the agent's reply),
// turn.json (tokens, seconds, tool calls, times it asked the person) and score.json. A run that is already scored is
// skipped, so an interrupted bench picks up where it stopped.
//
// The kernels the model writes run on this computer (the studio renders them), as they do when you use the studio.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { listTasks, loadTask, startSong } from './score.js';
import { turnArgs } from '../../server/local-claude.js';
import { buildSystemPrompt } from '../../app/src/agent/prompt.js';

const HERE = import.meta.dirname, REPO = path.resolve(HERE, '../..');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (f, x) => fs.writeFileSync(f, typeof x === 'string' ? x : JSON.stringify(x, null, 1) + '\n');

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--report') o.report = true;
    else if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
    else o._.push(argv[i]);
  }
  return o;
}

// -> { code, out, err, timedOut }
function sh(cmd, argv, { input = '', env = process.env, cwd = REPO, timeout = 0 } = {}) {
  return new Promise((resolve) => {
    const c = spawn(cmd, argv, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false;
    const t = timeout ? setTimeout(() => { timedOut = true; c.kill('SIGTERM'); }, timeout) : null;
    c.stdout.setEncoding('utf8').on('data', (x) => { out += x; });
    c.stderr.setEncoding('utf8').on('data', (x) => { err = (err + x).slice(-8000); });
    c.on('error', (e) => { err += e.message; });
    c.on('close', (code) => { clearTimeout(t); resolve({ code, out, err, timedOut }); });
    c.stdin.on('error', () => {});
    c.stdin.end(input);
  });
}

async function runOne({ id, model, trial, out, system, timeout }) {
  const dir = path.join(out, model, `${id}.${trial}`), scoreFile = path.join(dir, 'score.json');
  if (fs.existsSync(scoreFile)) return read(scoreFile);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const task = loadTask(id), start = startSong(task);
  write(path.join(dir, 'start.json'), JSON.stringify(start));
  const mcpConfig = JSON.stringify({ mcpServers: { overdub: { command: process.execPath, args: [path.join(HERE, 'studio-mcp.js'), path.join(dir, 'start.json'), dir] } } });
  const env = { ...process.env, MCP_TOOL_TIMEOUT: '300000', MCP_TIMEOUT: '120000' };
  // the plan login, never a key that happens to be set; and not a session inside the one that started this
  for (const k of Object.keys(env)) if (k === 'ANTHROPIC_API_KEY' || k === 'OVERDUB_ANTHROPIC_KEY' || /^CLAUDE_?CODE/.test(k)) delete env[k];
  const argv = turnArgs({ model, system, mcpConfig }).filter((a) => a !== '--include-partial-messages');
  argv.push('--no-session-persistence');
  const t0 = Date.now();
  const r = await sh('claude', argv, { input: task.instruction, env, cwd: dir, timeout: timeout * 1000 });
  const events = r.out.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  write(path.join(dir, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  const done = events.find((e) => e.type === 'result');
  // the agent never got to work (no login, a usage limit, the service away): not a score, so a later run tries again
  if (!r.timedOut && (!done || done.is_error)) throw new Error(`${id}: ${String(done?.result || r.err || `claude exited ${r.code}`).slice(0, 300)}`);
  // the studio went away under it, or it ran out of time waiting for a tool: this computer's doing, not the agent's
  const parts = events.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []));
  const answered = new Set(parts.filter((c) => c.type === 'tool_result').map((c) => c.tool_use_id));
  const lost = parts.some((c) => c.type === 'tool_result' && c.is_error && /^Connection closed/.test(typeof c.content === 'string' ? c.content : c.content?.[0]?.text || ''));
  if (lost || (r.timedOut && parts.some((c) => c.type === 'tool_use' && !answered.has(c.id)))) throw new Error(`${id}: the studio stopped answering (is this computer busy?); run it again`);
  const calls = fs.existsSync(path.join(dir, 'calls.jsonl')) ? fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const u = done?.usage || {};
  const turn = {
    model: Object.keys(done?.modelUsage || {}).join(', ') || model, seconds: Math.round((Date.now() - t0) / 1000), timedOut: r.timedOut, turns: done?.num_turns ?? null,
    calls: calls.length, failed: calls.filter((c) => c.result?.error).length, asked: calls.reduce((a, c) => a + (c.asked || 0), 0),
    tokens: { in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0, out: u.output_tokens || 0 }, usd: done?.total_cost_usd ?? null,
  };
  write(path.join(dir, 'turn.json'), turn);
  write(path.join(dir, 'said.txt'), String(done?.result || '') + '\n');
  // scored as any submission is: under Node's permission model, by the command line
  const s = await sh(process.execPath, [path.join(HERE, 'run.js'), id, '--song', path.join(dir, 'final.json'), '--said', path.join(dir, 'said.txt'), '--asked', String(turn.asked), '--json']);
  let score;
  try { score = JSON.parse(s.out.trim().split('\n').pop()); } catch { throw new Error(`${id}: could not score: ${s.err.slice(-400)}`); }
  const res = { ...score, trial, turn };
  write(scoreFile, res);
  return res;
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
// Every scored run under some out dirs. -> [{ set, model, task, family, score, ... }]
export function collect(dirs) {
  const rows = [];
  for (const d of dirs) for (const model of fs.readdirSync(d)) {
    const md = path.join(d, model);
    if (!fs.statSync(md).isDirectory()) continue;
    for (const run of fs.readdirSync(md)) { const f = path.join(md, run, 'score.json'); if (fs.existsSync(f)) rows.push({ set: path.basename(d), model, dir: path.dirname(f), ...read(f) }); }
  }
  return rows;
}
export function table(rows) {
  const cols = [...new Set(rows.map((r) => `${r.set}|${r.model}`))], tasks = [...new Set(rows.map((r) => r.task))].sort();
  const of = (c, t) => rows.filter((r) => `${r.set}|${r.model}` === c && (!t || r.task === t));
  const w = Math.max(...tasks.map((t) => t.length), 20), cw = 26;
  const line = (h, f) => h.padEnd(w + 2) + cols.map((c) => String(f(c)).padStart(cw)).join('');
  const fx = (x, n = 3) => (Number.isFinite(x) ? x.toFixed(n) : '-');
  return [line('', (c) => c.split('|')[0].slice(-24)), line('', (c) => c.split('|')[1].replace('claude-', '')),
    ...tasks.map((t) => line(t, (c) => of(c, t).map((r) => r.score.toFixed(2)).join(' ') || '-')), '',
    line('mean', (c) => fx(mean(tasks.map((t) => mean(of(c, t).map((r) => r.score))).filter(Number.isFinite)))),
    line('runs', (c) => of(c).length),
    line('solved (>= 0.9)', (c) => `${of(c).filter((r) => r.score >= 0.9).length}`),
    line('tool calls', (c) => fx(mean(of(c).map((r) => r.turn.calls)), 1)),
    line('calls that failed', (c) => fx(mean(of(c).map((r) => r.turn.failed)), 1)),
    line('asked the person', (c) => fx(mean(of(c).map((r) => r.turn.asked)), 2)),
    line('seconds', (c) => fx(mean(of(c).map((r) => r.turn.seconds)), 0)),
    line('tokens out', (c) => fx(mean(of(c).map((r) => r.turn.tokens.out)), 0)),
  ].join('\n');
}

async function main() {
  const o = args(process.argv.slice(2));
  if (o.report) { console.log(table(collect(o._.map((d) => path.resolve(d))))); return; }
  const models = String(o.model || 'claude-sonnet-5-6').split(','), trials = Number(o.trials || 1), par = Number(o.par || 3);
  const out = path.resolve(o.out || path.join(REPO, 'tools/.out/bench', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')));
  const ids = o.tasks ? o.tasks.split(',') : listTasks().filter((id) => !o.family || loadTask(id).family === o.family);
  const system = await buildSystemPrompt();
  const jobs = [];
  for (let trial = 1; trial <= trials; trial++) for (const model of models) for (const id of ids) jobs.push({ id, model, trial, out, system, timeout: Number(o.timeout || 600) });
  let failed = 0;
  await Promise.all(Array.from({ length: Math.min(par, jobs.length) }, async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      try { const r = await runOne(j); console.log(`${r.score.toFixed(3)}  ${j.model}  ${j.id}.${j.trial}  ${r.turn.seconds}s, ${r.turn.calls} calls`); } catch (e) { failed++; console.log(`FAILED ${j.model} ${e.message}`); if (/limit|login|authenticat/i.test(e.message)) jobs.length = 0; }
    }
  }));
  console.log(`\n${table(collect([out]))}\n\n${out}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === import.meta.filename) main().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
