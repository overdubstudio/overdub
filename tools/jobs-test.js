// The job layer and the local stems runner [jobs] (app/src/jobs/, spec 0014 section C: R19-R23, R29). Nothing here
// downloads a model: the runner is driven by a fake ONNX Runtime (an identity network) and a fake model (bytes of our
// own), and the jobs by fake.js. The estimate's words, the site config's rules, the jobs' cache, cancel and refusals are
// test/unit/jobs.test.js.
//   1. Node: identity networks through the segments and back; the runner end to end on the fake runtime (the model
//      checked against its hash first, WebGPU then the CPU, resampling, mono); the local server's stems env; what a
//      deploy stages (deploy/stage-stems.js) and refuses; no weights, runtimes or foreign audio tracked in git.
//   2. The studio, under its own policy: no stems config, no request for a model or runtime; the worker pool gives the
//      same samples as Node, byte for byte; IndexedDB ('overdub-jobs') answers a second run and a cancel leaves nothing;
//      the runner splits on a runtime from this site, keeps the model, and refuses a bad hash or another site's runtime.
//   node tools/jobs-test.js
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tally } from './pw.js';
import { oneStudio, pageErrors } from './one-studio.js';
import { fakeMix, fakeSong } from './fake-song.js';
import { SR, SEG, SOURCES, separate, offsetsOf } from '../app/src/jobs/stems/dsp.js';
import { inlinePool } from '../app/src/jobs/stems/pool.js';
import { createStemsRunner, OFF, sha256 } from '../app/src/jobs/stems/runner.js';
import { stemsConfig, STEMS_RUNTIME } from '../app/src/site-config.js';
import { planStems, stageStems, manifestOf, RUNTIME_FILES, RUNTIME_PATH } from '../deploy/stage-stems.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = tally('jobs');
const ok = T.ok;
const db = (x) => (x === 0 ? -Infinity : 10 * Math.log10(x));
// error energy over signal energy, in dB, over [a, b) of each planar channel
function errDb(got, want, L, a = 0, b = L, channels = 2) {
  let e = 0, p = 0;
  for (let c = 0; c < channels; c++) for (let i = a; i < b; i++) { const d = got[c * L + i] - want[c * L + i]; e += d * d; p += want[c * L + i] ** 2; }
  return db(e / p);
}
// identity networks: the spectral branch alone (zx = the input's spectrogram, xt = 0), or the time branch alone
const spectralNet = (gains = [1, 1, 1, 1]) => async (seg, mag) => {
  const zx = new Float32Array(4 * mag.length);
  gains.forEach((g, k) => { for (let i = 0; i < mag.length; i++) zx[k * mag.length + i] = g * mag[i]; });
  return { zx, xt: new Float32Array(8 * SEG) };
};
const timeNet = (gains = [1, 1, 1, 1]) => async (seg, mag) => {
  const xt = new Float32Array(8 * SEG);
  gains.forEach((g, k) => { for (let i = 0; i < 2 * SEG; i++) xt[k * 2 * SEG + i] = g * seg[i]; });
  return { zx: new Float32Array(4 * mag.length), xt };
};

/* ------------------------------------------------------------------ the DSP (R21): 9 s, two segments */
const SECONDS = 9;
const { mix: MIX, L } = fakeMix({ seconds: SECONDS, sr: SR, seed: 1 });
const hashOf = async (f32) => sha256(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
const G = [0.1, 0.2, 0.3, 0.4], node = {};
{
  const offs = offsetsOf(L), progress = [];
  const time = await separate({ network: timeNet(G), mix: MIX, L, pool: inlinePool(), onProgress: (d, n) => progress.push(`${d}/${n}`) });
  const worst = Math.max(...G.map((g, s) => errDb(time.subarray(s * 2 * L, (s + 1) * 2 * L), MIX.map((x) => g * x), L)));
  const spectral = await separate({ network: spectralNet(), mix: MIX, L, pool: inlinePool() });
  const mid = errDb(spectral.subarray(0, 2 * L), MIX, L, offs[1] + 8192, offs[1] + 60000);   // (a segment's edges are the network's, as in demucs)
  node.time = await hashOf(time); node.spectral = await hashOf(spectral);
  ok(offs.length === 2 && progress.join() === '1/2,2/2' && worst <= -100 && mid <= -100, `two segments and their crossfade put an identity network's answer back together, each source in its own place: ${worst.toFixed(1)} dB over the whole song, the spectral branch ${mid.toFixed(1)} dB (gate −100 dB)`);
}

/* ------------------------------------------------------------------ a fake ONNX Runtime and a fake model */
const MODEL = new TextEncoder().encode('not a model: bytes for the jobs test '.repeat(64));
const MODEL_SHA = await sha256(MODEL);
function fakeOrt({ failGpu = false, clock = null, msPerRun = 700, net = timeNet() } = {}) {
  const log = { creates: [], runs: 0 };
  const tensor = (data) => ({ data, getData: async () => data, dispose() {} });
  return {
    log,
    env: { wasm: {} },
    Tensor: class { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } },
    InferenceSession: {
      async create(bytes, opts) {
        const ep = opts.executionProviders[0];
        log.creates.push(ep);
        if (ep === 'webgpu' && failGpu) throw new Error('no adapter for you');
        return {
          async run({ mix, mag }) {
            log.runs++;
            if (clock) clock.t += msPerRun;
            const { zx, xt } = await net(mix.data, mag.data);
            return { zx: tensor(zx), xt: tensor(xt) };
          },
        };
      },
    },
  };
}
const SITE = 'https://studio.example.com';
function harness({ sha = MODEL_SHA, bytes = MODEL.length, gpu = true, failGpu = false, deviceMemory = 16, msPerRun = 700 } = {}) {
  const calls = { fetch: [], runtime: [] }, clock = { t: 0 };
  const ort = fakeOrt({ failGpu, clock, msPerRun });
  const deps = {
    fetch: async (url) => { calls.fetch.push(url); return new Response(MODEL, { headers: { 'content-length': String(MODEL.length) } }); },
    loadRuntime: async (url) => { calls.runtime.push(url); return ort; },
    gpu: gpu ? { requestAdapter: async () => ({}) } : undefined,
    deviceMemory, cores: 10, isolated: false, now: () => clock.t, pool: () => inlinePool(), caches: undefined, origin: SITE,
  };
  // (the studio's own origin: the runtime defaults to vendor/ort/ort.webgpu.min.mjs beside the config file)
  const config = stemsConfig({ model: 'vendor/models/htdemucs.onnx', sha256: sha, bytes }, SITE + '/app/site-config.json');
  return { runner: createStemsRunner(config, deps), calls, ort, clock, config };
}

/* ------------------------------------------------------------------ the runner, end to end on the fake (R21, R22) */
{
  const H = harness();
  await H.runner.estimate({ seconds: 180 });
  const quiet = !H.calls.fetch.length && !H.calls.runtime.length, stages = new Set(), n = 4 * SR, input = { sr: SR, channels: [MIX.slice(0, n), MIX.slice(L, L + n)] }, dry = new Float32Array(2 * n);
  input.channels.forEach((c, i) => dry.set(c, i * n));
  const res = await H.runner.run(input, { onProgress: (p) => stages.add(p.stage) });
  const worst = Math.max(...SOURCES.map((name) => { const got = new Float32Array(2 * n); res.stems[name].forEach((c, i) => got.set(c, i * n)); return errDb(got, dry, n); }));
  const after = await H.runner.estimate({ seconds: 180 });
  await H.runner.run({ sr: SR, channels: [new Float32Array(SR)] });
  ok(quiet && H.config.runtime === `${SITE}/app/${STEMS_RUNTIME}` && H.calls.fetch.join() === H.config.model && H.calls.runtime.join() === H.config.runtime && H.ort.env.wasm.wasmPaths === SITE + '/app/vendor/ort/',
    'an estimate fetches nothing; a split asks once for the model and the runtime the site config names, and a second reuses them');
  ok(H.ort.log.creates.join() === 'webgpu' && res.device === 'gpu' && [...stages].join() === 'download,prepare,split' && worst <= -100 && after.measured && Math.abs(after.wait - offsetsOf(180 * SR).length * 0.7) < 0.05, `on the graphics card every stem comes back as the input, normalising and all (${worst.toFixed(1)} dB), and the wait is then timed from the warm-up ("${after.text}")`);
}
{
  const H = harness({ failGpu: true, msPerRun: 5000 }), { mix, L: n } = fakeMix({ seconds: 2, sr: 48000, seed: 3 }), mono = mix.slice(0, n);
  const res = await H.runner.run({ sr: 48000, channels: [mono] }), s = res.stems.vocals, d = errDb(s[0], mono, n, 4800, n - 4800, 1), e = await H.runner.estimate({ seconds: 180 });
  ok(H.ort.log.creates.join() === 'webgpu,wasm' && res.device === 'cpu' && s.length === 1 && s[0].length === n && d < -85 && /^About \d+ min on this computer's processor\. No WebGPU here/.test(e.text), `WebGPU refused: the processor carries on, and a mono 48 kHz file comes back mono, at its rate and length (${d.toFixed(1)} dB; "${e.text}")`);
  const B = harness({ sha: 'ab'.repeat(32) }), err = await B.runner.run({ sr: SR, channels: [new Float32Array(SR)] }).catch((x) => x);
  ok(/doesn't match its pinned SHA-256/.test(err?.message) && B.calls.fetch.length === 1 && !B.calls.runtime.length && !B.ort.log.creates.length, `a model that doesn't match its hash is refused before the runtime is even loaded ("${err?.message}")`);
}

/* ------------------------------------------------------------------ deploy/stage-stems.js: the runtime staged on the site */
{
  const dist = Object.fromEntries(RUNTIME_FILES.map((f, i) => [f, Buffer.from(`// ${f}: stand-in bytes ${i}\n`)]));
  const hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const manifest = manifestOf(Object.fromEntries(RUNTIME_FILES.map((f) => [f, hex(dist[f])])));
  const pin = hex(manifest);
  const FROM = 'https://cdn.example.com/npm/onnxruntime-web@1.30.0/dist';
  const fetched = [];
  const fake = async (u) => { fetched.push(u); const f = u.slice(FROM.length + 1); return dist[f] ? new Response(dist[f]) : new Response('', { status: 404 }); };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'overdub-stems-'));
  try {
    let runs = 0;
    const run = async (stems) => {
      const stage = path.join(tmp, 'stage-' + runs++), cfgFile = path.join(stage, 'app/site-config.json');
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
      fs.writeFileSync(cfgFile, JSON.stringify({ stems }));
      let e = null, lines = null;
      try { lines = await stageStems({ configFile: cfgFile, stage, cacheDir: path.join(tmp, 'cache'), fetch: fake }); } catch (x) { e = x; }
      return { e, lines, stage, cfg: JSON.parse(fs.readFileSync(cfgFile, 'utf8')) };
    };
    const good = await run({ model: 'vendor/models/m.onnx', sha256: 'b'.repeat(64), runtimeFrom: FROM, runtimeSha256: pin });
    const staged = RUNTIME_FILES.every((f) => Buffer.compare(fs.readFileSync(path.join(good.stage, 'app/vendor/ort', f)), dist[f]) === 0);
    ok(!good.e && staged && good.cfg.stems.runtime === RUNTIME_PATH && !('runtimeFrom' in good.cfg.stems) && !('runtimeSha256' in good.cfg.stems) && fetched.length === RUNTIME_FILES.length,
      `deploy: runtimeFrom and the manifest's SHA-256 stage all ${RUNTIME_FILES.length} files at app/vendor/ort/ and point the shipped config there ("${good.lines?.[0]}")`);
    const again = await run({ model: 'vendor/models/m.onnx', sha256: 'b'.repeat(64), runtimeFrom: FROM + '/', runtimeSha256: Object.fromEntries(RUNTIME_FILES.map((f) => [f, hex(dist[f])])) });
    ok(!again.e && fetched.length === RUNTIME_FILES.length, 'per-file hashes pin it too, and a second deploy reads its cache (nothing fetched again)');
    dist['ort-wasm-simd-threaded.jsep.wasm'] = Buffer.from('tampered');
    fs.rmSync(path.join(tmp, 'cache'), { recursive: true, force: true });
    const bad = await run({ model: 'vendor/models/m.onnx', sha256: 'b'.repeat(64), runtimeFrom: FROM, runtimeSha256: pin });
    ok(bad.e && /manifest SHA-256 is [0-9a-f]{64}, not the pinned/.test(bad.e.message) && /ort-wasm-simd-threaded\.jsep\.wasm/.test(bad.e.message) && !fs.existsSync(path.join(bad.stage, 'app/vendor/ort')) && bad.cfg.stems.runtimeFrom,
      'a file that changed upstream stops the deploy, stages nothing and prints the manifest to compare');
    const refused = [
      [{ runtimeFrom: 'http://cdn.example.com/dist/', runtimeSha256: pin }, /plain https: URL/],
      [{ runtimeFrom: FROM }, /needs stems\.runtimeSha256/],
      [{ runtimeFrom: FROM, runtimeSha256: { 'ort.webgpu.min.mjs': pin } }, /needs stems\.runtimeSha256/],
      [{ modelFrom: 'https://m.example.com/x.onnx' }, /needs stems\.sha256/],
    ];
    ok(refused.every(([s, re]) => { try { planStems(s); return false; } catch (e) { return re.test(e.message); } }) && planStems({ model: 'x', sha256: pin }) === null,
      `and ${refused.length} wrong ones are refused with a sentence (plain http, no pin, a partial pin, a model with no hash); a config that names its own paths stages nothing`);
    // the model from a private bucket (deploy/live-config.json): s3://<bucket>/<key>, copied by aws s3 cp (faked here),
    // checked against the pin like an https: one, and cached; a dry run copies nothing and stages a stand-in
    const model = Buffer.from('a stand-in model'), mpin = hex(model), S3 = 's3://overdub-models-000000000000/m.onnx', copied = [];
    const s3 = (u, file) => { copied.push(u); fs.writeFileSync(file, u === S3 ? model : Buffer.from('another file')); };
    const runModel = async (stems, opts = {}) => {
      const stage = path.join(tmp, 'stage-' + runs++), cfgFile = path.join(stage, 'app/site-config.json');
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
      fs.writeFileSync(cfgFile, JSON.stringify({ stems }));
      let e = null, lines = null;
      try { lines = await stageStems({ configFile: cfgFile, stage, cacheDir: path.join(tmp, 'cache-s3'), fetch: fake, s3, ...opts }); } catch (x) { e = x; }
      return { e, lines, stage, cfg: JSON.parse(fs.readFileSync(cfgFile, 'utf8')) };
    };
    const dryM = await runModel({ sha256: mpin, modelFrom: S3 }, { dry: true });
    ok(!dryM.e && !copied.length && dryM.cfg.stems.model === `vendor/models/${mpin}.onnx` && fs.statSync(path.join(dryM.stage, 'app', dryM.cfg.stems.model)).size === 0 && /dry run: .*aws s3 cp/.test(dryM.lines?.[0]),
      `deploy, dry: an s3:// model isn't copied; an empty stand-in is staged and the line says a deploy would copy it ("${dryM.lines?.[0]}")`);
    const s3M = await runModel({ sha256: mpin, modelFrom: S3 });
    ok(!s3M.e && copied.join() === S3 && Buffer.compare(fs.readFileSync(path.join(s3M.stage, 'app', s3M.cfg.stems.model)), model) === 0 && !('modelFrom' in s3M.cfg.stems) && s3M.cfg.stems.bytes === model.length,
      `deploy: modelFrom s3://<bucket>/<key> is copied with aws s3 cp, checked against stems.sha256 and staged at app/vendor/models/ ("${s3M.lines?.[0]}")`);
    const s3Bad = await runModel({ sha256: hex(Buffer.from('nope')), modelFrom: 's3://overdub-models-000000000000/other.onnx' });
    ok(s3Bad.e && /is [0-9a-f]{64}, not the pinned/.test(s3Bad.e.message) && !fs.existsSync(path.join(tmp, 'cache-s3/models', `${hex(Buffer.from('nope'))}.onnx`)),
      'an s3:// model whose SHA-256 isn\'t the pin stops the deploy, and isn\'t kept in the cache');
    ok([['s3:///m.onnx'], ['s3://bucket/'], ['ftp://bucket/m.onnx']].every(([u]) => { try { planStems({ modelFrom: u, sha256: mpin }); return false; } catch (e) { return /https: URL or s3:/.test(e.message); } }),
      'a model source that is neither https: nor s3://<bucket>/<key> is refused');
    // the CLI as deploy.sh runs it: a copy that fails stops a live deploy; on --next (--warn) it's a warning, and the
    // preview ships with no stems entry
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'aws'), '#!/bin/sh\necho "no credentials" >&2\nexit 255\n', { mode: 0o755 });
    const cli = (...extra) => {
      const stage = path.join(tmp, 'stage-' + runs++), cfgFile = path.join(stage, 'app/site-config.json');
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
      fs.writeFileSync(cfgFile, JSON.stringify({ other: 1, stems: { sha256: hex(Buffer.from('elsewhere')), modelFrom: 's3://overdub-models-000000000000/x.onnx' } }));
      const r = spawnSync(process.execPath, [path.join(ROOT, 'deploy/stage-stems.js'), cfgFile, stage, path.join(tmp, 'cache-cli'), ...extra],
        { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, DRY_RUN: '' } });
      return { status: r.status, out: r.stdout + r.stderr, cfg: JSON.parse(fs.readFileSync(cfgFile, 'utf8')) };
    };
    const hard = cli(), soft = cli('--warn');
    ok(hard.status === 1 && /^not deploying: s3:\/\/overdub-models-000000000000\/x\.onnx: aws s3 cp failed \(no credentials\)/m.test(hard.out)
      && soft.status === 0 && /^warning: .*aws s3 cp failed.*\(a live deploy would stop\); stems: off on this site/m.test(soft.out) && JSON.stringify(soft.cfg) === '{"other":1}',
      `stage-stems.js: a model it can't copy stops a live deploy (exit ${hard.status}); with --warn (the preview) it's a warning and the stems entry is dropped (${JSON.stringify(soft.cfg)})`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/* ------------------------------------------------------------------ nothing committed that shouldn't be (R29) */
{
  const tracked = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).stdout.split('\0').filter(Boolean);
  const bad = tracked.filter((f) => /\.(onnx|ort|safetensors|pt|th)$/i.test(f) || /(^|\/)(ort[.-][^/]*\.(m?js|wasm)|onnxruntime[^/]*)$/i.test(f) || /(^|\/)onnxruntime(-web)?\//i.test(f) || (f.startsWith('tools/fixtures/flip/') && /\.(wav|mp3|m4a|aac|flac|ogg|opus|aif|aiff|f32)$/i.test(f)));
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  ok(tracked.length > 100 && !bad.length && /^\*\.onnx$/m.test(ignore) && /^\*\.safetensors$/m.test(ignore), `no model weights, ONNX Runtime or flipped audio in git, and .gitignore keeps weights out ${bad.join(', ')}`);
}

/* ------------------------------------------------------------------ the studio, under its own policy */
  const FAKE_ORT = `
    export const env = { wasm: {} };
    export class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
    const SEG = 343980;
    const t = (data) => ({ data, getData: async () => data, dispose() {} });
    export const InferenceSession = { async create(bytes, opts) {
      (globalThis.__ortCreates ||= []).push(opts.executionProviders[0] + ':' + bytes.length);
      return { async run({ mix, mag }) {
        const xt = new Float32Array(8 * SEG); for (let k = 0; k < 4; k++) xt.set(mix.data, k * 2 * SEG);
        return { zx: t(new Float32Array(4 * mag.data.length)), xt: t(xt) };
      } };
    } };`;

const ortDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overdub-ort-'));
fs.writeFileSync(path.join(ortDir, 'ort.webgpu.min.mjs'), FAKE_ORT);
const S = await oneStudio();
try {
  const hits = [];
  const { page, context, base, errors } = await S.fresh('new', { wait: true });
  await context.route('**/fake-models/model.onnx', (route) => { hits.push('model'); return route.fulfill({ contentType: 'application/octet-stream', body: Buffer.from(MODEL) }); });
  page.on('request', (r) => { if (/\.onnx|\/ort[.-]|onnxruntime/i.test(r.url())) hits.push(new URL(r.url()).pathname); });
  const E = (f, a) => page.evaluate(f, a);

  // no stems config: off, and nothing asked for. (The local server names one only from OVERDUB_STEMS_*, and serves the
  // runtime, one plain file name at a time.)
  const off = await E(async () => { const j = await (await import('/app/src/jobs/index.js')).pageJobs(); return j.run({ kind: 'stems', input: { sr: 44100, channels: [new Float32Array(4410)] } }).then(() => 'ran', (e) => `${j.runner('stems').available} ${e.message}`); });
  ok(off === `false ${OFF}` && !hits.length, `the studio with no stems config: the runner is off ("${off}") and nothing is fetched for it (${hits.length})`);
  const env = { OVERDUB_STEMS_MODEL: 'http://127.0.0.1:9/htdemucs.onnx', OVERDUB_STEMS_SHA256: 'a'.repeat(64), OVERDUB_STEMS_RUNTIME_DIR: ortDir };
  const config = async () => stemsConfig((await (await fetch(base + '/app/site-config.json')).json()).stems, base + '/app/site-config.json');
  const none = await config();
  Object.assign(process.env, env);
  const named = await config(), js = await fetch(base + '/app/vendor/ort/ort.webgpu.min.mjs'), climb = await fetch(base + '/app/vendor/ort/..%2F..%2Fpackage.json');
  ok(!none && (fs.existsSync(path.join(ROOT, 'app/site-config.json')) || named?.model === env.OVERDUB_STEMS_MODEL) && js.status === 200 && /javascript/.test(js.headers.get('content-type')) && (await js.text()) === FAKE_ORT && climb.status === 404, `the local server names a model only from OVERDUB_STEMS_*, and serves its runtime and nothing above it (${js.status}, ${climb.status})`);

  // the worker pool, byte for byte against Node
  const pooled = await E(async ({ seconds, G }) => {
    const { separate, SEG } = await import('/app/src/jobs/stems/dsp.js'), { makePool } = await import('/app/src/jobs/stems/pool.js'), { sha256 } = await import('/app/src/jobs/stems/runner.js'), { fakeMix } = await import('/tools/fake-song.js');
    const { mix, L } = fakeMix({ seconds, sr: 44100, seed: 1 }), pool = makePool(4), h = (f) => sha256(new Uint8Array(f.buffer, f.byteOffset, f.byteLength));
    const time = async (seg, mag) => { const xt = new Float32Array(8 * SEG); G.forEach((g, k) => { for (let i = 0; i < 2 * SEG; i++) xt[k * 2 * SEG + i] = g * seg[i]; }); return { zx: new Float32Array(4 * mag.length), xt }; };
    const spectral = async (seg, mag) => { const zx = new Float32Array(4 * mag.length); for (let k = 0; k < 4; k++) zx.set(mag, k * mag.length); return { zx, xt: new Float32Array(8 * SEG) }; };
    const r = { time: await h(await separate({ network: time, mix, L, pool })), spectral: await h(await separate({ network: spectral, mix, L, pool })), workers: pool.size };
    pool.close();
    return r;
  }, { seconds: SECONDS, G });
  ok(pooled.time === node.time && pooled.spectral === node.spectral, `${pooled.workers} module workers give the same samples as Node, byte for byte`);

  // the IndexedDB cache, and a cancel
  const song = fakeSong({ seed: 3, bpm: 110, form: [['Verse', 2]], sr: 22050 });
  const idb = await E(async (n) => {
    const { createJobs } = await import('/app/src/jobs/index.js'), { createJobsCache, jobKey } = await import('/app/src/jobs/cache.js'), { createFakeRunner } = await import('/app/src/jobs/fake.js');
    const tone = (hz) => Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / 22050)), known = (hz) => ({ input: { sr: 22050, channels: [tone(hz)] }, stems: Object.fromEntries(['drums', 'bass', 'other', 'vocals'].map((k, i) => [k, tone(hz * (i + 2))])) });
    const [one, two] = [known(110), known(97)], fake = createFakeRunner({ known: [one, two], steps: 8, stepMs: 10 });
    const run = (input, opts) => createJobs({ runners: { stems: fake }, cache: createJobsCache() }).run({ kind: 'stems', input }, opts);
    const a = await run(one.input), b = await run(one.input), ac = new AbortController();
    const name = await run(two.input, { signal: ac.signal, onProgress: () => ac.abort() }).then(() => 'ran', (e) => e.name);
    return { mode: await createJobsCache().mode(), cached: `${a.cached} ${b.cached}`, same: Object.keys(one.stems).every((k) => b.result.stems[k][0].length === n && b.result.stems[k][0].every((x, i) => x === a.result.stems[k][0][i])), calls: fake.calls, name, left: await createJobsCache().get(await jobKey('stems', two.input, fake.model)) };
  }, song.mix.length);
  ok(idb.mode === 'idb' && idb.cached === 'false true' && idb.same && idb.calls === 2 && idb.name === 'AbortError' && idb.left == null, `a second run is answered by IndexedDB with the same samples, and a cancelled one leaves nothing there (${JSON.stringify(idb)})`);

  // the runner under the studio's policy: what broke when a runtime on a CDN was imported ("Failed to fetch dynamically
  // imported module")
  hits.length = 0;
  const real = await E(async ({ sha, other }) => {
    const { createStemsRunner } = await import('/app/src/jobs/stems/runner.js'), { stemsConfig } = await import('/app/src/site-config.js');
    const cfg = (more) => stemsConfig({ model: '/fake-models/model.onnx', sha256: sha, ...more }), kept = async () => !!(await (await caches.open('overdub-models')).match(location.origin + '/fake-models/model.onnx'));
    const sr = 44100, x = [220, 330].map((hz) => Float32Array.from({ length: sr * 3 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / sr))), out = {};
    out.bad = await createStemsRunner(cfg({ sha256: 'cd'.repeat(32) })).run({ sr, channels: x }).then(() => 'ran', (e) => e.message);
    out.keptBad = await kept(); out.early = (globalThis.__ortCreates || []).length;
    const r = createStemsRunner(cfg()), first = await r.estimate({ seconds: 60 }), res = await r.run({ sr, channels: x });
    let e = 0, p = 0;
    for (const s of Object.values(res.stems)) s.forEach((c, k) => c.forEach((v, i) => { e += (v - x[k][i]) ** 2; p += x[k][i] ** 2; }));
    Object.assign(out, { stems: Object.keys(res.stems).join(), db: 10 * Math.log10(e / p), creates: globalThis.__ortCreates.length, first: first.firstTime, kept: await kept(), second: (await createStemsRunner(cfg()).estimate({ seconds: 60 })).firstTime });
    const away = other + '/app/vendor/ort/ort.webgpu.min.mjs';
    out.cross = await import(away).then(() => 'loaded', (x2) => x2.message);
    out.far = createStemsRunner(cfg({ runtime: away })).offReason;
    return out;
  }, { sha: MODEL_SHA, other: base.replace('localhost', '127.0.0.1') });
  const runtimes = hits.filter((u) => u === '/app/vendor/ort/ort.webgpu.min.mjs').length;
  ok(/doesn't match its pinned SHA-256/.test(real.bad) && !real.keptBad && real.early === 0, `a bad hash in the browser: refused, not kept, no session ("${real.bad}")`);
  ok(real.stems === 'drums,bass,other,vocals' && real.db <= -100 && real.creates === 1 && runtimes >= 1 && real.first && real.kept && !real.second, `the site's own runtime imports under the studio's policy and splits, every stem the input (${real.db.toFixed(1)} dB), and the model is kept for next time`);
  ok(real.cross !== 'loaded' && /its runtime \(http:\/\/127\.0\.0\.1:\d+\/app\/vendor\/ort\/ort\.webgpu\.min\.mjs\) is on another site/.test(real.far || ''), `the policy refuses a runtime on another origin, and the runner says so before it tries ("${real.cross.slice(0, 60)}")`);
  const errs = pageErrors(errors).filter((e) => !/Content Security Policy|violates/.test(e));
  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
} finally {
  for (const k of ['OVERDUB_STEMS_MODEL', 'OVERDUB_STEMS_SHA256', 'OVERDUB_STEMS_RUNTIME_DIR']) delete process.env[k];
  await S.close();
  fs.rmSync(ortDir, { recursive: true, force: true });
}
T.done();
