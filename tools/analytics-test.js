// Analytics checks: counting, not tracking (app/src/analytics.js, site/assets/analytics.js). The rules and the URLs are
// pure (test/unit/analytics.test.js), and so are the deploys' refusals and the HCL (test/unit/deploy-sites.test.js).
// Here:
//   1. off the live site, or for a browser that asked not to be counted (Do Not Track, Global Privacy Control,
//      automation), a real page sends nothing: the landing page, and the studio's own module on the same page
//   2. on a faked production host (https://overdubstudio.com answered from this checkout) a sitting in the studio sends
//      exactly the right URLs, with no referrer, no cookie and nothing of the song; so does a share link opened there
//   3. deploy/deploy.sh, dry, once for each site (a stub aws on PATH, no credentials, one small kit): the right bucket,
//      the named ref, and a site config made of the committed files and nothing else
//   4. the studio served the preview's config wears the Preview ribbon and counts nothing
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tally } from './pw.js';
import { oneStudio, ready } from './one-studio.js';
import { resolvePath } from '../server/serve.js';
import { HOST } from '../app/src/analytics.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const t = tally('analytics');
const PROD = 'https://' + HOST;
const NEXT = 'https://next.' + HOST;
const BEACON = /\/e\.gif$/;
const BLANK = { path: '/site/llms.txt', wait: false };

// A browser that thinks it's a person's, unless told otherwise. A worklet's module is fetched where Playwright's routes
// can't see it, so on a faked host it would come from the real site: it's refused here (nothing below listens).
const person = ({ webdriver = false, dnt = false, gpc = false } = {}) => {
  const set = (k, v) => Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true });
  if (!webdriver) set('webdriver', false);
  if (dnt) set('doNotTrack', '1');
  if (gpc) set('globalPrivacyControl', true);
  if (window.AudioWorklet) AudioWorklet.prototype.addModule = () => Promise.reject(new Error('no worklets on a faked host'));
};
// `origin` answered from this checkout's files (and `config` as its site-config.json); every count is kept, not sent.
// Anything else that tries to leave the machine is refused.
async function faked(S, origin, who = {}, config = null) {
  const s = await S.fresh('', { ...BLANK, init: [person, who] });
  const beacons = [];
  await s.context.route((u) => u.hostname !== 'localhost' && u.hostname !== '127.0.0.1', async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (BEACON.test(u.pathname)) {
      const h = await req.allHeaders();
      beacons.push({ url: u.pathname + u.search, referer: h.referer || '', cookie: h.cookie || '', method: req.method() });
      return route.fulfill({ status: 200, contentType: 'image/gif', body: '' });
    }
    if (u.origin !== origin) return route.abort();
    if (u.pathname === '/app/site-config.json') return config ? route.fulfill({ json: config }) : route.fulfill({ status: 404, body: '' });
    const file = resolvePath(u.pathname);
    return file && fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
  });
  return { ...s, beacons, urls: () => beacons.map((b) => b.url).join(' ') };
}
// every count the page says it sent has arrived
const arrived = async (s, n) => { for (let i = 0; i < 100 && s.beacons.length < n; i++) await s.page.waitForTimeout(20); };

// Everything a person (and their agents) might do in one sitting. Returns what each step should count.
async function doThings(page) {
  return page.evaluate(async () => {
    const app = window.overdub;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const steps = [];
    const step = async (name, fn) => { await fn(); steps.push(name); };
    await step('play', async () => { await app.engine.start(); await app.engine.play(0); app.engine.stop(); await app.engine.play(0); app.engine.stop(); });
    await step('agent:demo', async () => { app.agent.useMock(true); app.agent.send('hello'); await wait(0); app.agent.stop(); });
    await step('agent:mcp', async () => { await app.tools.run('get_project', {}, { by: 'mcp:test' }); await app.tools.run('get_selection', {}, { by: 'mcp:test' }); await app.tools.run('get_project', {}, { by: 'mcp:other' }); });
    await step('agent:claude.ai', async () => { await app.tools.run('get_project', {}, { by: 'claude.ai' }); await app.tools.run('get_project', {}, { by: 'claude' }); });
    const KERNEL = '({ create({ sr, dsp }) { return { process(L, R, n, p) { for (let i = 0; i < n; i++) { L[i] *= p.level; R[i] *= p.level; } } }; } })';
    const dev = (id) => ({ id, name: 'Quiet ' + id.slice(-1), kind: 'effect', cat: 'utility', blurb: 'a level', params: [{ key: 'level', label: 'LEVEL', min: 0, max: 1, def: 0.8, role: 'level' }], kernel: KERNEL });
    await step('device:you', async () => { app.store.dispatch({ type: 'device.define', device: { ...dev('you.quiet-a'), by: 'you', version: 1, created: Date.now() } }, { by: 'you', label: 'a device' }); });
    // (the device.define an agent's define_device dispatches: under the faked production host below, the device check
    // can't load the kernel worklet, whose module fetch a Playwright route never sees, so the op is dispatched as the
    // tool would; the count is what this suite checks)
    await step('device:agent', async () => { app.store.dispatch({ type: 'device.define', device: { ...dev('test.quiet-b'), by: 'mcp:test', version: 1, created: Date.now() } }, { by: 'mcp:test', label: 'a device' }); });
    await step('undo+redo', async () => { app.store.undo(); app.store.redo(); app.store.load(JSON.parse(JSON.stringify(app.store.get())), { by: 'you' }); });
    await step('export', async () => { app.exporter.exportMidi(); app.exporter.saveProject(); app.exporter.exportLog(); });
    let link = null;
    await step('share', async () => {
      const r = app.share?.copy ? await app.share.copy({ anchor: null }) : null; // the Song menu's Share
      link = r && r.url;
      await app.tools.run('share_link', {}, { by: 'mcp:test' });                  // an agent makes one
      app.ui.emit('share', { kind: 'embed' });
      app.ui.emit('share', { kind: 'a song called <secret>' });
    });
    let hum = null;
    await step('hum', async () => {
      hum = app.input.capture.add({ src: 'hum', kind: 'notes', notes: [{ p: 60, t: 0, d: 1, v: 0.8 }, { p: 64, t: 1, d: 1, v: 0.8 }], tempo: 120 });
      app.input.capture.add({ src: 'tap', kind: 'drums', notes: [{ p: 36, t: 0, d: 0.25, v: 0.8 }], tempo: 120 });
    });
    await step('keep:idea', async () => { const r = app.input.capture.keep(hum.id, { newTrack: { name: 'Hum' } }); if (!r.ok) throw new Error('keep: ' + r.error); });
    await step('keep:take', async () => {
      const vars = (n) => [{ label: 'slower', ops: [{ type: 'project.set', patch: { tempo: 90 + n } }] }, { label: 'faster', ops: [{ type: 'project.set', patch: { tempo: 130 + n } }] }];
      const a = await app.tools.run('propose_variations', { variations: vars(0), wait_seconds: 0 }, { by: 'mcp:test' });
      const ra = app.tools.requests.get(a.id);
      app.tools.answer(a.id, ra.cards.find((c) => !c.original).index);
      const b = await app.tools.run('propose_variations', { variations: vars(1), wait_seconds: 0 }, { by: 'mcp:test' });
      const rb = app.tools.requests.get(b.id);
      app.tools.answer(b.id, rb.cards.find((c) => c.original).index); // "as it was": not a keep
    });
    window.__link = link;
    return steps;
  });
}
const EXPECTED = [
  '/app/e.gif?e=play',
  '/app/e.gif?e=agent&p=demo',
  '/app/e.gif?e=agent&p=mcp',
  '/app/e.gif?e=agent&p=claude.ai',
  '/app/e.gif?e=device&p=you',
  '/app/e.gif?e=device&p=agent',
  '/app/e.gif?e=export&p=midi', '/app/e.gif?e=export&p=song', '/app/e.gif?e=export&p=log',
  '/app/e.gif?e=share&p=link', '/app/e.gif?e=share&p=agent', '/app/e.gif?e=share&p=embed', '/app/e.gif?e=share&p=other',
  '/app/e.gif?e=hum',
  '/app/e.gif?e=keep&p=idea',
  '/app/e.gif?e=keep&p=take',
];

const S = await oneStudio();
try {
  /* ---------------------------------------------------------------- 1. nothing sent */
  for (const [label, origin, who] of [['localhost', S.base, {}], ['the preview', NEXT, {}], ['Do Not Track', PROD, { dnt: true }],
    ['Global Privacy Control', PROD, { gpc: true }], ['automation', PROD, { webdriver: true }]]) {
    const s = await faked(S, origin, who);
    const asked = [];
    s.page.on('request', (r) => { if (BEACON.test(new URL(r.url()).pathname)) asked.push(r.url()); });
    await s.page.goto(origin + '/', { waitUntil: 'load' });
    // the studio's module, handed the real page: off, and its count() sends nothing
    const studio = await s.page.evaluate(async () => {
      const app = {};
      (await import('/app/src/analytics.js')).default(app);
      return [app.analytics.enabled, app.analytics.count('play'), app.analytics.sent.length, (window.__overdub_site_counts || []).length];
    });
    t.ok(String(studio) === 'false,false,0,0' && !asked.length && !s.beacons.length, `${label}: neither the landing page nor the studio counts (${studio}; ${asked.length} sent)`);
    await s.close();
  }

  /* ---------------------------------------------------------------- 2. faked production */
  {
    const s = await faked(S, PROD);
    const { page, beacons, errors } = s;
    await page.goto(PROD + '/', { waitUntil: 'load', referer: 'https://www.google.com/search?q=my+song+title' });
    await arrived(s, 1);
    t.ok(s.urls() === '/site/e.gif?e=view&r=google.com', 'landing: one view, with the referring host only: ' + s.urls());

    beacons.length = 0;
    await page.goto(PROD + '/app/?demo', { waitUntil: 'load' });
    await ready(page);
    await doThings(page);
    const want = ['/app/e.gif?e=open&p=demo', ...EXPECTED];
    await arrived(s, want.length);
    t.ok(s.urls() === want.join(' '), `studio: one open, then exactly the expected ${EXPECTED.length} counts, in order: ${s.urls() === want.join(' ') ? 'yes' : s.urls()}`);
    t.ok(beacons.every((b) => b.method === 'GET' && !b.referer && !b.cookie), 'every count is a GET with no referrer and no cookie');
    t.ok(await page.evaluate(async () => { const c = await window.overdub.site.ready; return c.env === 'production' && !c.preview && !document.querySelector('.preview-slip'); }), 'production wears no Preview ribbon');

    // a share link: opening it, then making it yours. The song rides in the hash, and never reaches a count
    const link = await page.evaluate(() => window.__link);
    beacons.length = 0;
    await page.goto('about:blank');
    await page.goto(link, { waitUntil: 'load', referer: 'https://app.slack.com/client/T0/C0' });
    await ready(page);
    await page.evaluate(() => window.overdub.share.fork());
    await arrived(s, 2);
    t.ok(link.startsWith(PROD + '/app/#') && s.urls() === '/app/e.gif?e=open&p=link&r=app.slack.com /app/e.gif?e=share&p=fork' && beacons.every((b) => !b.referer),
      'a share link: open p=link, then share p=fork, and nothing of the song: ' + s.urls());
    t.ok(!errors.some((e) => e.startsWith('pageerror')), 'production: no page errors ' + errors.filter((e) => e.startsWith('pageerror')).join(' | '));
    await s.close();
  }

  /* ---------------------------------------------------------------- 3. the two sites' deploys, dry */
  // deploy.sh finds the repo from its own path, so it runs here from a folder that stands in for this checkout, with one
  // small kit (each is hashed and unpacked: about 1 GB in all, which nothing here is about). It ships committed files
  // (git archive), as ever. A stub aws comes first on PATH and there are no credentials: nothing reaches AWS.
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dry-deploy-')));
  let nextCfg = null;
  const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const ref = git('rev-parse', '--short', 'HEAD~1');
  try {
    const root = path.join(tmp, 'root'), bin = path.join(tmp, 'bin');
    fs.mkdirSync(path.join(root, 'app/kits'), { recursive: true });
    fs.mkdirSync(bin);
    // (deploy/ is copied: stage-stems.js asks whether it is the script being run, which a link hides. Its cache of the
    // model stays behind: a dry run stages stand-ins)
    fs.cpSync(path.join(ROOT, 'deploy'), path.join(root, 'deploy'), { recursive: true, filter: (f) => !f.endsWith('.cache') });
    for (const f of ['.git', 'tools', 'app/src']) fs.symlinkSync(path.join(ROOT, f), path.join(root, f));
    const kits = path.join(ROOT, 'app/kits');
    const smallest = (fs.existsSync(kits) ? fs.readdirSync(kits) : []).filter((f) => /^[0-9a-f]{64}\.odk$/.test(f))
      .map((f) => [fs.statSync(path.join(kits, f)).size, f]).sort((a, b) => a[0] - b[0])[0]?.[1];
    if (smallest) for (const f of [smallest, smallest + 'z']) fs.symlinkSync(path.join(kits, f), path.join(root, 'app/kits', f));
    for (const c of ['aws', 'gzip']) fs.writeFileSync(path.join(bin, c), `#!/bin/sh\necho "${c} was called: $*" >&2\nexit 97\n`, { mode: 0o755 });
    const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, DRY_RUN: '1', AWS_CONFIG_FILE: '/dev/null', AWS_SHARED_CREDENTIALS_FILE: '/dev/null', COMMUNITY_PIN: '/dev/null' };
    for (const k of ['AWS_PROFILE', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'REF', 'SITE_CONFIG', 'NEXT_CONFIG', 'LIVE_DISTRIBUTION', 'LOCAL_LIVE_DEPLOY', 'GITHUB_ACTIONS']) delete env[k];
    const deploy = (extra, ...args) => {
      const r = spawnSync('bash', [path.join(root, 'deploy/deploy.sh'), '--skip-tests', ...args], { cwd: ROOT, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000 });
      const out = r.stdout + r.stderr;
      let cfg = null;
      try { cfg = JSON.parse(/^app\/site-config\.json: (.*)$/m.exec(out)[1]); } catch { /* none printed */ }
      return { out, cfg, ok: r.status === 0 && !/(aws|gzip) was called/.test(out), status: r.status };
    };
    const show = (f) => JSON.parse(git('show', `HEAD~1:${f}`) || 'null');

    // the live site, as deploy-live.yml runs it: a named ref, and the committed deploy/live-config.json
    const live = deploy({}, 'HEAD~1'), liveJson = show('deploy/live-config.json');
    t.ok(live.ok && new RegExp(`^live: ${ref} \\(HEAD~1\\)`, 'm').test(live.out) && /\+ aws s3 sync \S+ s3:\/\/overdubstudio\.com --only-show-errors --delete/.test(live.out)
      && !/next\.overdubstudio\.com/.test(live.out), `a live deploy ships the named ref (${ref}) to s3://overdubstudio.com only, and calls no AWS (exit ${live.status})`) || t.note(live.out.slice(-1500));
    t.ok(live.cfg && liveJson && live.cfg.stems?.model === `vendor/models/${liveJson.stems.sha256}.onnx` && !('modelFrom' in live.cfg.stems)
      && String(Object.keys(live.cfg)) === String(Object.keys(liveJson)) && !('cloud' in live.cfg) && !('accounts' in live.cfg) && !('preview' in live.cfg),
      `its config is the committed one, the model staged on the site, with no cloud, accounts or preview key (${Object.keys(live.cfg || {})})`);
    t.ok(!smallest || live.out.includes(`s3://overdubstudio.com/app/kits/${smallest} `) && live.out.indexOf(smallest) < live.out.indexOf('--include *.html'), 'a kit that hashes to its name goes up before the code');

    // the preview: its overlay over the base one whole key at a time, its own keys last, a retired "toggles" dropped
    const base = path.join(tmp, 'base.json');
    fs.writeFileSync(base, JSON.stringify({ cloud: { api: 'https://old.example', keep: 1 }, other: 1, preview: false, toggles: { relay: 'on' } }));
    const next = deploy({ SITE_CONFIG: base }, '--next', 'HEAD~1'), nextJson = show('deploy/next-config.json');
    nextCfg = next.cfg;
    t.ok(next.ok && new RegExp(`^next: ${ref} \\(HEAD~1\\)`, 'm').test(next.out) && /\+ aws s3 sync \S+ s3:\/\/next\.overdubstudio\.com --only-show-errors --delete/.test(next.out)
      && /\+ aws cloudfront create-invalidation --distribution-id \S+ --paths \/\*/.test(next.out) && !/s3:\/\/overdubstudio\.com/.test(next.out), `deploy --next ships it to the preview's bucket only, and invalidates (exit ${next.status})`);
    t.ok(nextCfg && nextJson?.cloud?.api === 'https://api.next.overdubstudio.com' && JSON.stringify(nextCfg.cloud) === JSON.stringify(nextJson.cloud) && nextCfg.other === 1
      && !('toggles' in nextCfg) && nextCfg.preview === true && nextCfg.env === 'preview' && nextCfg.ref === ref, `its config: the base, the committed overlay over it, then its own keys (${JSON.stringify(nextCfg)})`);
    const bad = path.join(tmp, 'bad.json');
    fs.writeFileSync(bad, '[1]');
    const badO = deploy({ NEXT_CONFIG: bad }, '--next', 'HEAD~1');
    t.ok(badO.status === 1 && /not deploying: .*bad\.json is not a JSON object/.test(badO.out) && !/\+ aws/.test(badO.out), `an overlay that isn't a JSON object stops it (exit ${badO.status})`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  /* ---------------------------------------------------------------- 4. the studio on the preview */
  {
    const s = await faked(S, NEXT, {}, nextCfg || {});
    const { page } = s;
    await page.goto(NEXT + '/app/?demo', { waitUntil: 'load' });
    await ready(page);
    await page.waitForSelector('.preview-slip', { timeout: 10000 }).catch(() => null);
    const slip = () => page.evaluate(() => {
      const el = document.querySelector('.preview-slip'), r = el?.getBoundingClientRect();
      return el && { shown: el.innerText.replace(/\s+/g, ' ').trim().toLowerCase(), title: document.title, pe: getComputedStyle(el).pointerEvents, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.height <= 16 };
    });
    const desk = await slip();
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await slip();
    t.ok(desk && desk.shown === `preview · ${ref}` && desk.title.startsWith('Preview · ') && phone.shown === 'preview' && [desk, phone].every((x) => x.pe === 'none' && x.inside),
      `the preview wears its ribbon, on a desktop and a phone, and it takes no clicks (${JSON.stringify([desk, phone])})`);
    await doThings(page);
    t.ok(!s.beacons.length && await page.evaluate(() => window.overdub.analytics.enabled === false && !window.overdub.analytics.sent.length), `a whole sitting there counts nothing (${s.beacons.length})`);
    t.ok(!s.errors.some((e) => e.startsWith('pageerror')), 'the preview: no page errors ' + s.errors.filter((e) => e.startsWith('pageerror')).join(' | '));
    await s.close();
  }
} catch (e) {
  t.ok(false, 'analytics test crashed: ' + (e && e.stack || e));
} finally {
  await S.close();
}
t.done();
