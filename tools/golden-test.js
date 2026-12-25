// The canonical renderer's checks: "deterministic" has one definition, and this is where it is held.
//
//   node tools/golden-test.js                    the pins, and the browser against Node
//   FULL=1 node tools/golden-test.js             also every golden scene whole, and every one in the browser (minutes)
//   NODE_ONLY=1 node tools/golden-test.js        skip the browser part
//   ONLY=core.poly,demo:sodium ...               only those devices, and the scenes whose names hold one of these
//   UPDATE_GOLDEN=1 node tools/golden-test.js    rewrite tools/golden.json (READ THE RULE BELOW FIRST)
//   UPDATE_GOLDEN=fx:core.verb,demo ...          rewrite only those scenes (and their pins)
//   UPDATE_PINS=core.verb,core.poly ...          rewrite only those devices' pins in tools/pins.json (1: all of them)
//
// 1. The pins (tools/pins.js): every kernel device at its defaults, on every preset and with every param at its ends
//    renders to the hash tools/pins.json holds; nothing it makes is NaN or over +24 dBFS, it costs no more than the device
//    check's CPU budget with every voice held, its latency is the one it declares, and an instrument's voices end once its notes are let go. A device with no pins, or with params or presets its pins don't know, FAILs.
// 2. The golden scenes (tools/golden-scenes.js): the ones about the engine (automation, keys, the clean ceiling, a
//    tempo map, overlapping takes) whole, to golden.json's hash; the songs for their busiest eight beats and each
//    device's scene for its first two, to their pins. FULL=1 renders every one whole, to golden.json.
// 3. The browser's OfflineAudioContext render (engine/render.js, the studio's preview) matches Node's within -90 dBFS,
//    sample for sample, on a scene of each kind (PARITY); FULL=1 plays every kernel-only scene. A scene marked
//    `exact: true` (Echo Chamber's, whose numbers never pass through Math.exp or sin) is held bit for bit (spec 0006
//    R34, nothing relaxed): the effect alone and the whole scene. The one known last-bit difference on these scenes is
//    an audio clip's 3 ms fade-in (Chrome's linear ramp against render.js's clipVoice); golden-scenes.js starts the
//    strum after it.
// 4. The renderer's own promises (a bypassed effect is the dry signal, graph devices are named), and the CLI.
//
// A device's sound measured against what it is meant to be (a 909's clap, a Reese's sweep) is a lab: tools/lab/. Run
// the device's lab when you change its sound on purpose, then pin it.
//
// THE RULE: golden.json is never regenerated casually. A hash that moves means the sound moved. Regenerate a scene only
// when a change to that sound is intended (a device's DSP was changed on purpose, a new scene was added), regenerate
// just those scenes, and say which ones and why in the commit. Never regenerate to make a red check green. The hashes
// are bound to the JS engine they were made with (golden.json "made": Node major and CPU arch): another V8 can round
// Math.exp / Math.pow differently in the last bit, so on a different Node major or arch the hashes are reported, not
// enforced, and each scene's loudness and true peak must still match to 0.05 dB. (clawd-o-matic keeps the same rule
// for web/tools/compat-golden.json.) The same rule holds for tools/pins.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { tally, OUTDIR } from './pw.js';
import { scenes, missingScenes } from './golden-scenes.js';
import { PINNED, CPU_MAX, fetched, cases, quickOpts, pinOf, read, near } from './pins.js';
import { renderSong } from '../app/src/engine/node/render.js';
import { sha256, encodeWav, decodeWav, writeWav } from '../app/src/engine/node/io.js';
import { run as runEffect } from './amp-scenes.js';
import { getDevice } from '../app/src/devices/registry.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(HERE, 'golden.json');
const PINS = path.join(HERE, 'pins.json');
const OUT = path.join(OUTDIR, 'golden');
fs.mkdirSync(OUT, { recursive: true });
const t = tally('golden');
const PARITY_DB = -90;
// a scene of each kind, for the browser: synths, a sampled piano, a kernel from a song, effects (one with kernel data,
// one bit for bit), a whole mix, and the engine's own scenes
const PARITY = [
  /^inst:core\.(poly|drums|wavetable)$/,
  /^inst:core\.grand#/,
  /^inst:claude\.firefly$/,
  /^fx:core\.(verb|delay|comp)$/,
  /^fx:core\.stack:cab#/,
  /^fx:core\.rooms#/,
  /^(demo-kernels|automation|sidechain|master-clean|flip:tempo-map|takes:overlap)$/,
];
const ENGINE = { node: process.versions.node, v8: process.versions.v8, arch: process.arch, platform: process.platform };
const major = (v) => String(v || '').split('.')[0];
const dbfs = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const fmtDb = (x) => (x === -Infinity ? '-inf' : x.toFixed(1));
const json = (f, or) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : or);
// an env list: undefined (not asked), null (all of them) or the set named
const listed = (v) => (v ? (v === '1' || v === 'all' ? null : new Set(v.split(',').map((s) => s.trim()))) : undefined);

const golden = json(GOLDEN, { scenes: {} });
const pinned = json(PINS, { scenes: {}, devices: {} });
const updating = listed(process.env.UPDATE_GOLDEN);
const repin = listed(process.env.UPDATE_PINS);
const FULL = !!process.env.FULL || updating !== undefined;
const asked = (set, name) => set !== undefined && (set === null || set.has(name));
const engineIs = (made) => made && major(made.node) === major(ENGINE.node) && made.arch === ENGINE.arch;
const sameEngine = engineIs(golden.made);

// ------------------------------------------------------------------------------------------------ Node renders
console.log('canonical renders (Node ' + ENGINE.node + ', ' + ENGINE.arch + ')');
if (golden.made && !sameEngine) t.note(`golden.json was made on Node ${golden.made.node} ${golden.made.arch}: hashes are reported, not enforced; levels must match to 0.05 dB`);
const ONLY = listed(process.env.ONLY) || null;
const every = scenes();
const short = (s) => /^(inst|fx):/.test(s.name);
const played = (s) => FULL || !short(s) || PARITY.some((re) => re.test(s.name)); // (a device's scene is its pins again, but for the browser's)
const all = ONLY ? every.filter((s) => played(s) && [...ONLY].some((x) => s.name.split('#')[0] === x || s.name.split('#')[0].endsWith(`:${x}`) || s.name.includes(`:${x}:`))) : every.filter(played);
const missing = missingScenes();
for (const name of missing) t.note(`${name}: skipped, its samples haven't been fetched (node tools/fetch-kits.js)`);
// Everything renders on a pool of worker threads (tools/golden-worker.js), the longest jobs first.
// As many as the machine has cores to spare, three at least and eight at most.
const CORES = os.availableParallelism();
const WORKERS = Number(process.env.GOLDEN_WORKERS) || Math.min(CORES, 8, Math.max(3, Math.round(CORES - 2 - os.loadavg()[0])));
function renderPool(size) {
  const queue = [],
    pending = new Map(),
    workers = [];
  let count = 0;
  const next = (w) => {
    const job = queue.shift();
    w.busy = !!job;
    if (job) w.postMessage(job);
  };
  const settle = (w, n, how, x) => {
    const k = pending.get(n);
    pending.delete(n);
    k[how](x);
    next(w);
  };
  const add = () => {
    const w = new Worker(new URL('./golden-worker.js', import.meta.url));
    w.on('message', (m) => (m.error ? settle(w, m.n, 'reject', new Error(m.error)) : settle(w, m.n, 'resolve', m.ok)));
    w.on('error', (e) => {
      for (const k of pending.values()) k.reject(e);
      pending.clear();
    });
    workers.push(w);
    return w;
  };
  return {
    render(job) {
      const n = count++;
      const done = new Promise((resolve, reject) => pending.set(n, { resolve, reject }));
      done.catch(() => {}); // (read, and thrown, where the checks await it)
      queue.push({ n, ...job });
      const idle = workers.find((w) => !w.busy) || (workers.length < size ? add() : null);
      if (idle) next(idle);
      return done;
    },
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}
// four minutes of one bass: a note every eight beats, in four long clips. The other
// scenes are heard for a few bars from wherever they start; this one is where a song's far end is held
const LONG = {
  ...every.find((s) => s.name === 'inst:core.bass').project,
  tracks: [{ ...every.find((s) => s.name === 'inst:core.bass').project.tracks[0], clips: [0, 1, 2, 3].map((k) => ({ id: `c_long${k}`, kind: 'notes', start: 120 * k, length: 120, by: 'you', notes: Array.from({ length: 15 }, (_, i) => ({ id: `n${k}_${i}`, p: 40, t: 8 * i, d: 1, v: 0.8 })) })) }],
};
const LONG_OPTS = { from: 0, to: 480, tail: 0.5 };
// the level of each of its notes, dB
const beatsOf = (channels, sr) => Array.from({ length: 60 }, (_, i) => {
  const a = Math.round((i * 8 * 60 * sr) / LONG.tempo), n = Math.round((60 * sr) / LONG.tempo);
  let e = 0;
  for (let k = a; k < a + n; k++) e += channels[0][k] ** 2;
  return 10 * Math.log10(e / n + 1e-30);
});
const evenly = (db) => Math.max(...db) - Math.min(...db) < 1 && db[0] > -60;
const t0 = Date.now();
const pool = renderPool(WORKERS);

// the jobs: the scenes, then the devices (Light Table's many cases in parts)
const inBrowser = (s) => s.browser && (FULL || PARITY.some((re) => re.test(s.name)));
const opts = new Map(all.map((s) => [s.name, pinned.scenes[s.name] && !asked(updating, s.name) && repin === undefined ? pinned.scenes[s.name].opts : FULL && repin === undefined && !PARITY.some((re) => re.test(s.name)) && short(s) ? null : quickOpts(s)])); // (null: whole, golden.json's hash alone)
const job = (s, whole) => pool.render({ kind: 'scene', name: s.name, opts: whole ? null : opts.get(s.name), keep: (inBrowser(s) && (!FULL || whole || !opts.get(s.name))) || (s.name === 'demo' && !whole) });
const quick = new Map();
const whole = new Map();
for (const s of all) if (!short(s)) quick.set(s.name, job(s, !opts.get(s.name)));
for (const s of all) if (short(s)) quick.set(s.name, job(s, false)); // (before the devices: the browser is waiting for them)
const registered = PINNED();
const defs = registered.filter((d) => !ONLY || ONLY.has(d.id));
if (ONLY) t.note(`only ${defs.map((d) => d.id).join(', ') || 'no device'}; ${all.map((s) => s.name).join(', ') || 'no scene'}`);
if (ONLY && !defs.length && !all.length) t.ok(false, 'ONLY names no device and no scene');
const devices = new Map();
const PART = 24;
for (const def of defs) {
  if (!fetched(def)) {
    t.note(`${def.id}: skipped, its samples haven't been fetched (node tools/fetch-kits.js)`);
    continue;
  }
  const had = pinned.devices[def.id];
  const labels = had && !asked(repin, def.id) ? Object.keys(had.pins) : cases(def).map((c) => c.label);
  const parts = [];
  for (let i = 0; i < labels.length; i += PART) parts.push(pool.render({ kind: 'pins', id: def.id, labels: labels.slice(i, i + PART), first: i === 0 }));
  devices.set(def, Promise.all(parts));
}
if (FULL) for (const s of all) whole.set(s.name, opts.get(s.name) ? job(s, true) : quick.get(s.name));
const parity = !process.env.NODE_ONLY && updating === undefined && repin === undefined ? browserParity() : null;
parity?.catch(() => {}); // (thrown below, where its checks are read)

// ------------------------------------------------------------------------------------------------ 1. the devices' pins
const samePins = engineIs(pinned.made);
const newPins = { scenes: {}, devices: {} };
const costs = [];
// library devices whose def says no latency though the kernel does (3, 1.5 and 8 ms): known, and no others
const UNDECLARED = new Set(['claude.charity-shop', 'claude.leading-edge', 'claude.night-bus']);
for (const [def, work] of devices) {
  const parts = await work;
  const got = parts.flatMap((p) => p.cases);
  costs.push([`${def.id} (${parts[0].cpu.at})`, parts[0].cpu.cpu]);
  const lat = parts[0].latency;
  if (lat && Math.abs(lat.says - lat.is) >= 1 && !UNDECLARED.has(def.id)) t.ok(false, `${def.id}: declares ${lat.says} samples of latency and its kernel reports ${lat.is}: bypassing it moves its track in time`);
  const bad = got.filter(([, r]) => r.bad || r.errs.length || r.peak > 24);
  const sick = bad.length ? `${bad[0][0]}: ${bad[0][1].errs[0] || (bad[0][1].bad ? 'NaN or infinite samples' : `${bad[0][1].peak} dBFS`)}` : '';
  t.ok(!bad.length && parts[0].rings !== Infinity, `${def.id}: ${got.length} settings render finite and under +24 dBFS${def.kind === 'instrument' ? `, its voices end ${parts[0].rings === Infinity ? 'NEVER' : `by ${parts[0].rings.toFixed(1)} s`}` : ''}${sick ? ` (${bad.length} don't: ${sick})` : ''}`);
  if (asked(repin, def.id)) {
    // (a setting that sounds exactly like one already pinned pins nothing more: it's counted, not kept)
    const seen = new Set();
    const pins = {};
    for (const [label, r] of got) if (!seen.has(r.sha)) pins[label] = (seen.add(r.sha), pinOf(r));
    newPins.devices[def.id] = { of: parts[0].names.length, pins };
    continue;
  }
  const had = pinned.devices[def.id];
  if (!had) {
    t.ok(false, `${def.id}: no pins (a new device? run its lab, then UPDATE_PINS=${def.id} node tools/golden-test.js, and say why in the commit)`);
    continue;
  }
  const gone = Object.keys(had.pins).filter((k) => !parts[0].names.includes(k));
  t.ok(!gone.length && parts[0].names.length === had.of, `${def.id}: its params and presets are the ones pinned (${had.of} settings)${gone.length ? `: gone or moved: ${gone.slice(0, 3).join('; ')}` : parts[0].names.length !== had.of ? `: now ${parts[0].names.length}. UPDATE_PINS=${def.id}, and say why in the commit` : ''}`);
  const moved = got.filter(([label, r]) => (samePins ? read(had.pins[label]).sha !== r.sha : !near(had.pins[label], r)));
  const said = moved.slice(0, 4).map(([label, r]) => `${label} (${read(had.pins[label]).rms} -> ${r.rms} dB)`);
  t.ok(!moved.length, `${def.id}: ${moved.length ? `${moved.length} of ${got.length} settings sound different: ${said.join('; ')}${moved.length > 4 ? '; ...' : ''} (intended? see THE RULE in this file)` : `${got.length} settings ${samePins ? 'bit for bit' : 'to 0.05 dB'}`}`);
}
{
  const ids = new Set(registered.map((d) => d.id));
  const gone = Object.keys(pinned.devices).filter((id) => !ids.has(id));
  costs.sort((a, b) => b[1] - a[1]);
  const pct = ([id, c]) => `${id} ${(100 * c).toFixed(1)}%`;
  if (costs.length) t.ok(costs[0][1] <= CPU_MAX, `every device plays its defaults, and all its voices at once, inside the check's budget, ${100 * CPU_MAX}% of real time (the dearest: ${costs.slice(0, 3).map(pct).join(', ')})`);
  t.ok(!gone.length, `every pinned device is still registered${gone.length ? ` (gone: ${gone.join(', ')}; ids are forever)` : ''}`);
}

// ------------------------------------------------------------------------------------------------ 2. the golden scenes
const fresh = {};
const renders = new Map();
for (const s of all) {
  const g = golden.scenes[s.name];
  const o = opts.get(s.name);
  if (s.data || g?.data) t.ok(JSON.stringify(s.data) === JSON.stringify(g?.data), `${s.name}: plays the kit golden.json names`);
  const q = await quick.get(s.name);
  renders.set(s.name, q);
  if (o) {
    const had = pinned.scenes[s.name];
    const beats = `beats ${o.from}-${o.to}`;
    if (asked(updating, s.name) || asked(repin, s.name)) newPins.scenes[s.name] = { opts: o, pin: pinOf(q) };
    else if (!had) t.ok(false, `${s.name}: no pin (UPDATE_PINS=${s.name} node tools/golden-test.js)`);
    else t.ok(samePins ? read(had.pin).sha === q.sha : near(had.pin, q), `${s.name}: ${beats} ${samePins ? 'bit for bit' : 'to 0.05 dB'} (${q.rms} dB, pinned ${read(had.pin).rms})`);
  }
  // a demo's busiest bars, as loud as a finished song's and no louder (the genre targets and the leads: tools/lab/demos.js,
  // genre-demos.js). Unlike the pin, this is still here when a demo is changed on purpose
  if (o && q.lufs !== undefined) {
    const hot = /service-lift|boiler-room/.test(s.name) ? -5 : -8;
    t.ok(q.truePeak <= -1 && q.lufs <= hot && q.lufs >= hot - 5.5, `${s.name}: beats ${o.from}-${o.to} at ${q.lufs} LUFS (${hot - 5.5}..${hot}), ${q.truePeak} dBTP (<= -1)`);
  }
  const r = o ? await whole.get(s.name) : q;
  if (!r) continue;
  if (!FULL && o) continue;
  fresh[s.name] = { sha256: r.sha256, frames: r.length, lufs: r.lufs, truePeak: r.truePeak, peak: r.peakDb, ...(s.data ? { data: s.data } : {}) };
  const tag = `${s.name}: ${r.lufs} LUFS, ${r.truePeak} dBTP, ${(r.length / r.sr).toFixed(1)} s in ${r.ms} ms`;
  if (asked(updating, s.name)) {
    t.note(`${tag} -> ${r.sha256.slice(0, 16)} (${g ? (g.sha256 === r.sha256 ? 'unchanged' : 'CHANGED from ' + g.sha256.slice(0, 16)) : 'new'})`);
    continue;
  }
  if (!g) {
    t.ok(false, `${tag}: no golden hash (a new scene? UPDATE_GOLDEN=${s.name} node tools/golden-test.js, and say why in the commit)`);
    continue;
  }
  if (sameEngine) t.ok(r.sha256 === g.sha256 && r.length === g.frames, `${tag}: sha256 ${r.sha256.slice(0, 16)}${r.sha256 === g.sha256 ? ' matches' : ' != golden ' + g.sha256.slice(0, 16) + ' (the sound changed: if that was intended, see THE RULE in this file)'}`);
  else t.ok(r.length === g.frames && Math.abs(r.lufs - g.lufs) <= 0.05 && Math.abs(r.truePeak - g.truePeak) <= 0.05, `${tag}: within 0.05 dB of golden (${g.lufs} LUFS, ${g.truePeak} dBTP)`);
}
await pool.close();
t.note(`${all.length} scenes and ${devices.size} devices in ${((Date.now() - t0) / 1000).toFixed(1)} s (${WORKERS} workers)`);

if (updating !== undefined || repin !== undefined) {
  const made = { ...ENGINE, date: new Date().toISOString().slice(0, 10) };
  if (updating !== undefined) {
    const next = { ...golden, scenes: { ...golden.scenes } };
    for (const [k, v] of Object.entries(fresh)) if (asked(updating, k)) next.scenes[k] = v;
    for (const k of Object.keys(next.scenes)) if (!fresh[k] && !missing.includes(k)) delete next.scenes[k];
    fs.writeFileSync(GOLDEN, JSON.stringify({ rule: next.rule, hash: next.hash, renderer: next.renderer, made, scenes: next.scenes }, null, 2) + '\n');
  }
  const next = { scenes: { ...pinned.scenes, ...newPins.scenes }, devices: { ...pinned.devices, ...newPins.devices } };
  const rule = 'The rule of tools/golden.json: a pin that moves means the sound moved. Repin only what changed on purpose (UPDATE_PINS=<device or scene,...> node tools/golden-test.js) and say which and why in the commit. See tools/pins.js.';
  fs.writeFileSync(PINS, JSON.stringify({ rule, made: repin === null ? made : pinned.made || made, ...next }, null, 1) + '\n');
  console.log(`wrote ${updating !== undefined ? 'tools/golden.json, ' : ''}tools/pins.json (${[...Object.keys(newPins.devices), ...Object.keys(newPins.scenes)].length} pinned)`);
}

// ------------------------------------------------------------------------------------------------ 4. the renderer
// the demo: its graph devices (the guitar's pedals) reported and bypassed, nothing else touched; its amp (a kernel)
// renders
if (!ONLY) {
  const r = renders.get('demo');
  const graph = r.warnings.filter((w) => w.kind === 'graph').map((w) => w.device).sort();
  t.ok(graph.join() === 'pedal.chorus,pedal.gate' && r.warnings.length === 2 && r.skipped.inserts.length === 2 && !r.skipped.tracks.length, `demo: the guitar's graph devices are reported (${graph.join(', ')}) and bypassed, and nothing else is`);
  let threw = null;
  try {
    renderSong(all.find((x) => x.name === 'demo').project, { to: 1, graph: 'error' });
  } catch (e) {
    threw = e.message;
  }
  t.ok(threw && /graph device/.test(threw), `graph: 'error' refuses a song with graph devices (${threw && threw.slice(0, 70)}...)`);
  const warned = all.filter((x) => x.browser && renders.get(x.name).warnings.length);
  t.ok(!warned.length, `the kernel-only scenes render without a warning${warned.length ? `: ${warned[0].name} ${JSON.stringify(renders.get(warned[0].name).warnings)}` : ''}`);
}

if (!ONLY) {
  const r = renderSong(LONG, LONG_OPTS), db = beatsOf(r.channels, r.sr);
  t.ok(evenly(db), `a four-minute song plays to its end: 60 notes, one like another, ${Math.min(...db).toFixed(1)} to ${Math.max(...db).toFixed(1)} dB (the last ${db[59].toFixed(1)})`);
}

// a bypassed trails effect at load is the dry signal (it used to feed the kernel too: +6 dB)
if (!ONLY) {
  const { project, assets } = all.find((x) => x.name === 'fx:core.verb');
  const s = JSON.parse(JSON.stringify(project));
  s.tracks[0].inserts[0].on = false;
  const off = sha256(renderSong(s, { from: 0, to: 2, tail: 0.5, assets }));
  s.tracks[0].inserts = [];
  const dry = sha256(renderSong(s, { from: 0, to: 2, tail: 0.5, assets }));
  t.ok(off === dry, 'a bypassed Stairwell (trails) renders exactly the dry track');
}

// the CLI: a song file in, a 24-bit WAV and the same hash out; an audio clip's samples from --assets
if (!ONLY) {
  const s = all.find((x) => x.name === 'demo'), o = opts.get('demo');
  const song = path.join(OUT, 'demo.json'), wav = path.join(OUT, 'demo.wav');
  fs.writeFileSync(song, JSON.stringify(s.project));
  // an effect scene from files: the DI strum as a float WAV in an assets folder
  const fx = all.find((x) => x.name === 'fx:core.delay'), fo = opts.get(fx.name);
  const dir = path.join(OUT, 'assets'); fs.mkdirSync(dir, { recursive: true });
  for (const [id, a] of Object.entries(fx.assets)) writeWav(path.join(dir, id + '.wav'), a, { float: true });
  const fxSong = path.join(OUT, 'delay.json'); fs.writeFileSync(fxSong, JSON.stringify(fx.project));
  // the runs are independent processes (only the first writes a file), so they run at once
  const run = (...a) => new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(HERE, 'render.js'), ...a]);
    let stdout = '', stderr = '';
    c.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    c.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    c.on('close', (status) => { let j = null; try { j = JSON.parse(stdout); } catch { /* checked below */ } resolve({ status, j, stderr }); });
  });
  const span = (x) => ['--from', x.from, '--to', x.to, '--tail', x.tail].map(String);
  const [r, part, fr] = await Promise.all([
    run(song, ...span(o), '--out', wav, '--hash', '--measure', '--json'),
    run(song, '--tracks', 'Bass,Keys', '--to', '4', '--no-wav', '--json', '--strict'),
    run(fxSong, '--assets', dir, ...span(fo), '--hash', '--no-wav', '--json', '--strict'),
  ]);
  const want = renders.get('demo');
  t.ok(r.status === 0 && r.j?.sha256 === want.sha256 && Number.isFinite(r.j.measure?.lufs), `tools/render.js demo.json --hash --measure: ${r.j?.sha256?.slice(0, 16)}, ${r.j?.measure?.lufs} LUFS (exit ${r.status})`);
  t.ok(/graph device/.test(r.stderr), 'the bypassed graph devices are warned about on stderr');
  const w = fs.existsSync(wav) ? fs.readFileSync(wav) : null;
  const back = w && decodeWav(w);
  let err = 0;
  if (back) for (let c = 0; c < 2; c++) for (let i = 0; i < want.length; i++) err = Math.max(err, Math.abs(want.channels[c][i] - back.channels[c][i]));
  t.ok(w && w.readUInt16LE(34) === 24 && back.sr === 48000 && back.channels[0].length === want.length && err < 2 / 8388607, `the WAV is 24-bit, 48 kHz, and holds the render to 24 bits (worst error ${fmtDb(dbfs(err))} dBFS)`);
  t.ok(part.status === 0 && part.j && part.j.warnings.length === 0 && part.j.seconds > 2, `--tracks Bass,Keys --strict: ${part.j?.seconds} s, no warnings (the guitar isn't built)`);
  t.ok(fr.status === 0 && fr.j?.sha256 === renders.get(fx.name).sha256, `--assets: the DI strum from a WAV renders fx:core.delay to its hash (${fr.j?.sha256?.slice(0, 16)})`);
  const strict = await run(song, '--strict', '--no-wav', '--to', '1');
  t.ok(strict.status === 1, `--strict exits 1 when graph devices were bypassed (exit ${strict.status})`);
  const enc = decodeWav(encodeWav({ sr: 48000, channels: [Float32Array.of(0, 0.5, -0.5, 1, -1)] }));
  t.ok(enc.channels[0][1] > 0.49999 && enc.channels[0][4] === -1 * 8388607 / 8388608, 'WAV encode/decode round-trips');
}

// ------------------------------------------------------------------------------------------------ 3. browser parity
// It runs beside the Node renders above (started there, each scene's comparison waiting for that scene's Node render)
// and its checks are kept and printed here, in the order they were made.
if (!parity) {
  t.note('browser parity skipped (' + (process.env.NODE_ONLY ? 'NODE_ONLY' : 'updating') + ')');
} else {
  console.log(`browser preview vs canonical (OfflineAudioContext in Chromium; within ${PARITY_DB} dBFS)`);
  for (const [kind, ...a] of await parity) t[kind](...a);
}
t.done();

async function browserParity() {
  const said = [];
  const t = { ok: (...a) => said.push(['ok', ...a]), note: (...a) => said.push(['note', ...a]) };
  const { open } = await import('./pw.js');
  // (a page with nothing on it but the devices: the studio, drawing itself beside the renders, cost twice what they do)
  const { page, close, errors } = await open('/app/src/devices/registry.js');
  try {
    await page.evaluate(() => Promise.all(['builtin', 'library', 'guitar'].map((x) => import(`/app/src/devices/${x}/index.js`))));
    const b64 = (f) => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64');
    const unb64 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
    let exact = 0, n = 0;
    const t0 = Date.now();
    for (const s of all.filter(inBrowser)) {
      
      const span = FULL || !opts.get(s.name) ? s.opts : opts.get(s.name);
      const r = await (FULL ? whole : quick).get(s.name);
      const assets = Object.fromEntries(Object.entries(s.assets).map(([k, a]) => [k, { sr: a.sr, channels: a.channels.map(b64) }]));
      const out = await page.evaluate(async ({ project, opts, assets }) => {
        const { renderProject } = await import('/app/src/engine/render.js');
        const { cleanProject } = await import('/app/src/core/project.js');
        const reg = await import('/app/src/devices/registry.js');
        for (const d of Object.values(project.devices || {})) reg.defineDevice({ ...d, source: 'project' }, { replace: true });
        const dec = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
        const bufs = {};
        for (const [k, a] of Object.entries(assets)) {
          const ch = a.channels.map(dec);
          const ab = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: a.sr });
          ch.forEach((c, i) => ab.copyToChannel(c, i));
          bufs[k] = ab;
        }
        const report = [];
        const buf = await renderProject(cleanProject(project), { ...opts, assets: { get: async (id) => bufs[id] || null }, report: (e) => report.push(e) });
        const enc = (f) => { const u = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
        return { report, len: buf.length, sr: buf.sampleRate, ch: [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))] };
      }, { project: s.project, opts: span, assets });
      const ch = out.ch.map(unb64);
      let worst = 0, diff = 0, first = null;
      for (let c = 0; c < 2; c++) {
        const a = ch[c], b = r.channels[c], m = Math.min(a.length, b.length);
        for (let i = 0; i < m; i++) { const d = Math.abs(a[i] - b[i]); if (d) { diff++; if (d > worst) worst = d; if (!first || i < first.i) first = { c, i, browser: a[i], node: b[i] }; } }
      }
      n++; if (!diff) exact++;
      const same = out.len === r.length && out.sr === r.sr && !out.report.length;
      if (s.exact) {
        // the effect on its own: the scene's input (its clip, then the tail's silence) and its params, in 128-frame
        // blocks through the worklet (Chromium) and KernelCore (Node), bit for bit
        const ins = s.project.tracks[0].inserts[0], src = Object.values(s.assets)[0].channels[0];
        const x = new Float32Array(r.length); x.set(src.subarray(0, Math.min(src.length, r.length)));
        const [nL, nR] = runEffect(getDevice(ins.device), ins.params, x);
        const dev = await page.evaluate(async ({ id, params, x }) => {
          const { kernelInstance } = await import('/app/src/kernel/host.js');
          const { getDevice } = await import('/app/src/devices/registry.js');
          const dec = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
          const input = dec(x), c = new OfflineAudioContext(2, input.length, 48000);
          const inst = await kernelInstance(c, getDevice(id), { seed: 1, params });
          await inst.ready;
          const b = c.createBuffer(2, input.length, 48000); b.copyToChannel(input, 0); b.copyToChannel(input, 1);
          const src = c.createBufferSource(); src.buffer = b; src.connect(inst.input); src.start(0);
          inst.output.connect(c.destination);
          const buf = await c.startRendering();
          const errors = inst.errors.slice(); inst.dispose();
          const enc = (f) => { const u = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
          return { errors, data: inst.data && inst.data.state, ch: [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))] };
        }, { id: ins.device, params: ins.params, x: b64(x) });
        const dch = dev.ch.map(unb64);
        let dd = 0, dw = 0, df = null;
        for (const [a, b, c] of [[dch[0], nL, 0], [dch[1], nR, 1]]) for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) { dd++; const d = Math.abs(a[i] - b[i]); if (d > dw) dw = d; if (!df || i < df.i) df = { c, i, browser: a[i], node: b[i] }; }
        t.ok(!dd && !dev.errors.length && dev.data === 'ready', `${s.name}: the effect is bit-identical in Chromium's worklet and Node's KernelCore (exact; ${(x.length / 48000).toFixed(0)} s, bank ${dev.data})${dd ? ': ' + dd + ' samples differ, worst ' + fmtDb(dbfs(dw)) + ' dBFS, the first at frame ' + df.i + ' (channel ' + df.c + ': browser ' + df.browser + ', Node ' + df.node + ')' : ''}${dev.errors.length ? ' ERRORS ' + dev.errors.join(' | ') : ''}`);
        // and the whole scene, through the song path, bit for bit too (R34: nothing is relaxed; any difference FAILs)
        t.ok(same && !diff, `${s.name}: the whole scene is bit-identical in the browser and Node (exact)${diff ? ': ' + diff + ' samples differ, worst ' + fmtDb(dbfs(worst)) + ' dBFS, the first at frame ' + first.i + ' (channel ' + first.c + ': browser ' + first.browser + ', Node ' + first.node + ')' : ''}${out.report.length ? ' REPORT ' + JSON.stringify(out.report) : ''}`);
        continue;
      }
      t.ok(same && dbfs(worst) <= PARITY_DB,
        `${s.name}: browser and Node differ by at most ${fmtDb(dbfs(worst))} dBFS (${diff ? diff + ' samples differ' : 'bit-identical'})${out.report.length ? ' REPORT ' + JSON.stringify(out.report) : ''}`);
    }
    if (!ONLY) {
      const db = await page.evaluate(async ({ project, opts, n, tempo }) => {
        const { renderProject } = await import('/app/src/engine/render.js');
        const { cleanProject } = await import('/app/src/core/project.js');
        const b = await renderProject(cleanProject(project), { ...opts, assets: { get: async () => null } }), x = b.getChannelData(0), len = Math.round((60 * b.sampleRate) / tempo);
        return Array.from({ length: n }, (_, i) => { let e = 0; const a = Math.round((i * 8 * 60 * b.sampleRate) / tempo); for (let k = a; k < a + len; k++) e += x[k] ** 2; return 10 * Math.log10(e / len + 1e-30); });
      }, { project: LONG, opts: LONG_OPTS, n: 60, tempo: LONG.tempo });
      t.ok(evenly(db), `and in the browser: ${Math.min(...db).toFixed(1)} to ${Math.max(...db).toFixed(1)} dB (the last ${db[59].toFixed(1)})`);
    }
    // and every other device by itself: it runs in the worklet, whose scope has less in it than Node's, as it does here
    // (the sampled ones share a kernel: Grand's scene above stands for them, and tools/kits-test.js plays another)
    const alone = defs.filter((d) => !Object.keys(d.data || {}).includes('kit') && fetched(d) && registered.includes(d));
    const played = await page.evaluate(async (ids) => {
      const { kernelInstance } = await import('/app/src/kernel/host.js');
      const { getDevice } = await import('/app/src/devices/registry.js');
      const out = [];
      for (const id of ids) {
        const def = getDevice(id);
        if (!def) continue;
        const c = new OfflineAudioContext(2, 24000, 48000);
        try {
          const inst = await kernelInstance(c, def, { seed: 7, params: {}, bpm: 120 });
          await inst.ready;
          inst.output.connect(c.destination);
          if (def.kind === 'instrument') [48, 60, 67].forEach((p, i) => { inst.noteOn(p, 0.8, 0.05 * i); inst.noteOff(p, 0.3); });
          else { const o = new OscillatorNode(c, { type: 'sawtooth', frequency: 220 }), g = new GainNode(c, { gain: 0.2 }); o.connect(g).connect(inst.input); o.start(0); }
          const b = await c.startRendering();
          await new Promise((r) => setTimeout(r, 0)); // (what the kernel said arrives)
          let e = 0, bad = 0;
          for (const k of [0, 1]) for (const v of b.getChannelData(k)) { if (!Number.isFinite(v)) bad++; e += v * v; }
          const r = { id, errors: inst.errors.map((x) => x.message), bad, rms: 10 * Math.log10(e / 48000 + 1e-30) };
          inst.dispose();
          // switched off, an effect is what went in, later by the latency it declares, and nothing else
          if (def.kind === 'effect') {
            const c2 = new OfflineAudioContext(2, 24000, 48000);
            const off = await kernelInstance(c2, def, { seed: 7, params: {}, bpm: 120, on: false });
            await off.ready;
            off.output.connect(c2.destination);
            const x = new AudioBuffer({ length: 24000, numberOfChannels: 2, sampleRate: 48000 });
            for (const k of [0, 1]) { const d = x.getChannelData(k); for (let i = 0; i < 12000; i++) d[i] = 0.4 * Math.sin(i * (0.05 + 0.02 * k)); }
            const src = new AudioBufferSourceNode(c2, { buffer: x });
            src.connect(off.input);
            src.start(0);
            const y = await c2.startRendering(), lat = (+def.latency || 0) * 48000, late = Math.floor(lat + 1e-6), fr = Math.max(0, lat - late); // (a half sample: between two)
            r.leak = 0;
            for (const k of [0, 1]) { const a = x.getChannelData(k), b = y.getChannelData(k); for (let i = late + 1; i < 24000; i++) r.leak = Math.max(r.leak, Math.abs(b[i] - (a[i - late] * (1 - fr) + a[i - late - 1] * fr))); }
            off.dispose();
          }
          out.push(r);
        } catch (e) { out.push({ id, errors: [String(e.message || e)] }); }
      }
      return out;
    }, alone.map((d) => d.id));
    const ill = played.filter((x) => x.errors.length || x.bad || !(x.rms > -90));
    if (alone.length) t.ok(!ill.length, `${played.length} devices each play in the browser's worklet${ill.length ? `; not: ${ill.slice(0, 4).map((x) => `${x.id} (${x.errors[0] || (x.bad ? 'NaN' : `${x.rms.toFixed(0)} dB`)})`).join(', ')}` : ''}`);
    const leaky = played.filter((x) => x.leak > 10 ** (PARITY_DB / 20));
    if (played.some((x) => x.leak !== undefined)) t.ok(!leaky.length, `each effect switched off is its dry signal, in time${leaky.length ? `; not: ${leaky.slice(0, 5).map((x) => `${x.id} (${fmtDb(dbfs(x.leak))} dBFS off)`).join(', ')}` : ''}`);
    t.note(`${exact} of ${n} scenes bit-identical between Chromium and Node (the rest differ by a last-bit rounding: Chromium's V8 and Node's round Math.exp, sin, tanh... differently for a few % of inputs) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    t.ok(!errors.length, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  } finally { await close(); }
  return said;
}
