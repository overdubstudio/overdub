// The community shelf [community] (docs/COMMUNITY-SHELF.md) in one browser, against the small fake index in
// tools/fixtures/community-fake/ (make.js builds it; no real community device is committed to the studio). What it
// protects: somebody else's code doesn't run before the person allows it, and stops when the shelf takes it back.
//   - a link from the site (?new&community-device=) opens the entry on Night Shift and asks nothing; reading the shelf
//     and hearing a clip fetch no device file and register nothing; a clip of the wrong type isn't played
//   - Try: focus on Not now, Play it held 600 ms, Esc changes nothing; Play it is one step by you with its credit, the
//     entry's words and not the file's, and undo is exact; Read the code runs nothing
//   - a file that doesn't match its hash, and a kernel that fails the check, are refused with nothing changed
//   - the agent's card changes nothing by itself; its Try asks the person, and lands by the agent, kept by you
//   - after a reload, code allowed for that load only is held again, and code allowed from now on isn't
//   - live (served as overdub.test, tools/community-live.js): ?community=http://localhost:... is never fetched; code
//     allowed and then revoked is forgotten and held on the next load, and Try refuses it with the reason
//   - the deploy, dry (a stub aws, a fixture overdub-devices repo, two pages for a site): the pinned shelf is staged with its types, and a pin
//     that doesn't match, or no checkout, deploys nothing; the frame headers, from the local server and in Terraform
// The reader, the URL policy and the copy's words are test/unit/community-index.test.js; the pull and its pins are
// test/unit/community-pull.test.js; what the tool tells an agent on the live site is tools/agent-test.js, part 5.
//   node tools/community-test.js
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_HOST, liveRoutes } from './community-live.js';
import { makeDevicesRepo } from './fixtures/community-repo.js';
import { oneStudio, pageErrors, ready } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('community');
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const FIX = path.join(HERE, 'fixtures/community-fake'), FIXURL = '/tools/fixtures/community-fake/community-index.json';
const errorsOf = (errs) => pageErrors(errs).filter((e) => !/AudioContext was not allowed|getUserMedia|NotAllowedError|NotFoundError/i.test(e));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'community-')));   // (its real path: community-pull.js runs only as itself)
const S = await oneStudio();

/* ------------------------------------------------------------------ the shelf, Try, the agent's card, a reload */
{
  const { page, errors, close } = await S.fresh(`new&community=${FIXURL}&community-device=tester.soft-echo&agent=mock&fast`);
  const files = [];
  page.on('request', (q) => { if (/overdub-device\.json/.test(q.url())) files.push(q.url()); });
  const E = (fn, arg) => page.evaluate(fn, arg);
  // everything a refusal, a card or Not now must leave alone
  const state = () => E(() => { const o = window.overdub; return JSON.stringify([o.store.get(), o.store.history.length, o.trust.size()]); });
  const reach = async (id) => { await E((i) => window.overdub.community.reach(i, 'you'), id); await page.waitForSelector(`.cs-detail[data-community="${id}"] .cs-try`); };
  const play = async () => { await page.waitForSelector('.cs-prompt .cs-go:not([disabled])'); await page.click('.cs-prompt .cs-go'); };

  await page.waitForSelector('.cs-detail[data-community="tester.soft-echo"] .cs-try', { timeout: 15000 });
  const link = await E(() => ({ title: window.overdub.store.get().title, rows: [...document.querySelectorAll('.cs-group .cs-row')].map((r) => r.dataset.community), prompt: !!document.querySelector('.cs-prompt'), try: document.querySelector('.cs-detail .cs-try').textContent, url: location.search }));
  T.ok(link.title === 'Night Shift' && link.try === 'Try on Hook' && !link.prompt && !/community-device/.test(link.url) && link.rows.length === 5 && !link.rows.includes('claude.house-hum'),
    `a link from the site opens Night Shift with the entry open ("${link.try}"), the five community entries listed, and asks nothing`);

  await page.click('.cs-item:has(.cs-row[data-community="tester.soft-echo"]) .cs-play-row');
  await page.waitForFunction(() => window.overdub.community.nowPlaying()?.time > 0.02, null, { timeout: 15000 });
  const heard = await E(() => ({ src: window.overdub.community.nowPlaying().src, reg: window.overdub.devices.listDevices().filter((d) => /^tester\./.test(d.id)).length }));
  await page.route('**/clips/tester.tiny-keys.wav', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<b>not audio</b>' }));
  await page.click('.cs-item:has(.cs-row[data-community="tester.tiny-keys"]) .cs-play-row');
  await page.waitForFunction(() => /wasn’t played/.test(document.body.textContent) && !window.overdub.community.nowPlaying(), null, { timeout: 15000 });
  T.ok(/^blob:/.test(heard.src) && !heard.reg && !files.length, `hearing a clip fetches no device file (${files.length}) and registers nothing; a clip that isn't audio isn't played`);

  // Try, and Not now
  const s0 = await state();
  await page.click('.cs-detail .cs-try');
  await page.waitForSelector('.cs-prompt');
  const pr = await E(() => ({ focus: document.activeElement?.textContent, held: document.querySelector('.cs-prompt .cs-go').disabled, ticked: document.querySelector('#cs-remember').checked, text: document.querySelector('.cs-prompt').textContent }));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.cs-prompt', { state: 'detached' });
  T.ok(pr.focus === 'Not now' && pr.held && !pr.ticked && /can’t confirm that/.test(pr.text) && !/A person read it/.test(pr.text) && s0 === await state(),
    'Try asks first, with focus on Not now, Play it held and the box unticked, and doesn\'t vouch for another origin; Esc changes nothing');

  // Play it, for this load only
  await page.click('.cs-detail .cs-try');
  await play();
  await page.waitForFunction(() => !!window.overdub.store.get().devices['tester.soft-echo'], null, { timeout: 30000 });
  const got = await E(() => {
    const o = window.overdub, last = o.store.history.at(-1), dev = o.store.get().devices['tester.soft-echo'];
    return { by: last.by, steps: o.store.history.length, dev, size: o.trust.size(), forNow: o.trust.forNow(dev.kernel), held: o.devices.heldDevices().length, on: o.store.get().tracks.filter((t) => t.inserts.some((i) => i.device === dev.id)).map((t) => t.name).join() };
  });
  const [song0, steps0, size0] = JSON.parse(s0);
  T.ok(got.by === 'you' && got.steps === steps0 + 1 && got.on === 'Hook' && got.dev.by === 'you' && got.size === size0 && got.forNow && !got.held,
    `Play it is one step by you, on ${got.on}, and unticked it is trusted for this load only (stored ${size0} -> ${got.size})`);
  T.ok(got.dev.credit?.author === 'tester' && got.dev.credit.license === 'MIT-0' && /^[0-9a-f]{64}$/.test(got.dev.credit.sha256) && got.dev.name === 'Soft Echo' && /Something that sits back/.test(got.dev.request) && !/FILE REQUEST/.test(got.dev.request),
    'the song carries its credit (author, licence, hash) and the entry\'s words, not the file\'s');
  const undone = await E(() => { const o = window.overdub; o.store.undo(); const s = JSON.stringify(o.store.get()); o.store.redo(); return s; });
  const bare = (p) => JSON.stringify({ tracks: p.tracks, devices: p.devices });
  T.ok(bare(JSON.parse(undone)) === bare(song0), 'one undo takes the device and its placement out exactly');

  // refusals, and Read the code: nothing changes
  const refused = async (id, words, ask) => {
    await reach(id);
    const was = await state();
    await page.click('.cs-detail .cs-try');
    if (ask) await play();
    const said = await page.waitForFunction((w) => [...document.querySelectorAll('.ew-toast')].some((t) => t.textContent.includes(w)), words, { timeout: 30000 }).catch(() => null);
    return !!said && was === await state();
  };
  T.ok(await refused('tester.wrong-hash', 'doesn’t match the shelf’s fingerprint', false), 'a file that doesn\'t match its hash is refused before it is asked about, with nothing changed');
  T.ok(await refused('tester.fails-check', 'ran in the check and failed it', true), 'a kernel that fails the check is refused after Play it, with nothing changed or trusted');
  await reach('tester.spinner');
  await page.click('.cs-detail .cs-read');
  await page.waitForFunction(() => /for \(;;\)/.test(document.querySelector('.cs-detail .cs-code')?.textContent || ''));
  T.ok(await E(() => !window.overdub.devices.getDevice('tester.spinner')), 'Read the code shows the kernel as text and registers nothing');

  // the agent's card: only the person's Try runs it (ticked: from now on)
  const s1 = await state();
  const card = await E(async () => {
    const o = window.overdub, put = await o.tools.run('find_community_device', { put_on: { id: 'tester.tiny-keys' } }, { by: 'claude' });
    o.ui.show('agent'); o.ui.setOpen('right', true);
    return put;
  });
  await page.waitForSelector('.cs-card .cs-card-try');
  T.ok(card.offered && card.status === 'pending' && s1 === await state(), 'the agent can only offer one: a pending card, and nothing changed');
  await page.click('.cs-card .cs-card-try');
  await page.waitForSelector('.cs-prompt');
  await page.check('#cs-remember');
  await play();
  const land = await E(async (id) => {
    const o = window.overdub, r = await o.tools.run('get_variation_result', { id, wait_seconds: 30 }, { by: 'claude' }), last = o.store.history.at(-1), dev = o.store.get().devices['tester.tiny-keys'];
    return { kept: r.kept, by: last.by, keptBy: last.keptBy, dev: dev?.by, size: o.trust.size() };
  }, card.id);
  T.ok(land.kept === true && land.by === 'claude' && land.keptBy === 'you' && land.dev === 'you' && land.size === size0 + 1, `the card's Try asks, then lands by the agent and kept by you; ticked, its hash is stored (${JSON.stringify(land)})`);

  await page.reload({ waitUntil: 'load' });
  await ready(page);
  const back = await E(() => { const o = window.overdub; return { devices: Object.keys(o.store.get().devices).filter((d) => /^tester\./.test(d)).sort().join(), held: o.devices.heldDevices().map((d) => d.id).join(), size: o.trust.size() }; });
  T.ok(back.devices === 'tester.soft-echo,tester.tiny-keys' && back.held === 'tester.soft-echo', `after a reload the one allowed for that load only is held (${back.held}) and the one allowed from now on isn't (devices ${back.devices})`);
  T.ok(!errorsOf(errors).length, `no page errors (${errorsOf(errors).slice(0, 2).join(' | ')})`);
  await close();
}

/* ------------------------------------------------------------------ the live site: its own index only, and the deny list */
{
  // the studio's own copy in a folder of its own, so a revoke can land between two loads
  const dir = path.join(tmp, 'shelf'), index = path.join(dir, 'bundled-index.json');
  fs.cpSync(FIX, dir, { recursive: true });
  const { page, errors, close } = await S.fresh('', { path: '/site/llms.txt', wait: false });
  const origin = `http://${LIVE_HOST}`, asked = [];
  page.on('request', (q) => asked.push(q.url()));
  await liveRoutes(page, { origin, local: S.base, bundled: dir, errors });
  const loaded = async () => { await ready(page); await page.evaluate(() => window.overdub.community.ready()); };
  await page.goto(`${origin}/app/?community=${encodeURIComponent(`http://localhost:${new URL(S.base).port}${FIXURL}`)}`, { waitUntil: 'load' });
  await loaded();
  const src = await page.evaluate(() => { const s = window.overdub.community.state(); return [s.bundled, s.source, s.entries.length].join(); });
  T.ok(src === 'true,bundled,5' && asked.every((u) => u.startsWith(origin) || !/community/.test(new URL(u).pathname)), `live: ?community=http://localhost:... is never fetched; the shelf is the studio's own copy (${src})`);
  const sha = await page.evaluate(async () => {
    const o = window.overdub, e = o.community.state().entries.find((x) => x.id === 'tester.soft-echo'), { device } = await (await fetch(e.device)).json();
    o.trust.allow([device.kernel]);
    o.store.dispatch([{ type: 'device.define', device: { ...device, by: 'you' } }], { by: 'you' });
    window.localStorage.setItem('test:kernel', device.kernel);
    return o.trust.trusts(device.kernel) && !o.devices.heldDevices().length && e.sha256;
  });
  const REASON = 'It hid a second effect in its code.', j = JSON.parse(fs.readFileSync(index, 'utf8'));
  j.revoked.push({ sha256: sha, reason: REASON, at: '2026-10-10' });
  fs.writeFileSync(index, JSON.stringify(j));
  await page.reload({ waitUntil: 'load' });
  await loaded();
  await page.waitForFunction(() => /taken off the shelf/.test(document.querySelector('.sh-held-shelf')?.textContent || ''), null, { timeout: 15000 });
  const r = await page.evaluate(async (text) => {
    const o = window.overdub, { readIndex } = await import('/app/src/devices/community.js');
    const line = document.querySelector('.sh-held-shelf').textContent, trusted = o.trust.trusts(localStorage.getItem('test:kernel')), held = o.devices.heldDevices().map((d) => d.id).join();
    // the entry as an earlier load (or an agent's card) had it
    const e = readIndex(text, { base: new URL('/app/community/community-index.json', location.href).href, bundled: true }).entries.find((x) => x.id === 'tester.soft-echo');
    const n = o.store.history.length, tried = await o.community.tryEntry(e);
    return { line, trusted, held, error: tried.error, ok: tried.ok, same: o.store.history.length === n && !document.querySelector('.cs-prompt') };
  }, fs.readFileSync(path.join(FIX, 'bundled-index.json'), 'utf8'));
  T.ok(sha && !r.trusted && r.held === 'tester.soft-echo' && r.line.includes(REASON), `live: code allowed from now on and then revoked is forgotten and held on the next load ("${r.line.trim()}")`);
  T.ok(!r.ok && r.error === `Soft Echo was taken off the shelf: ${REASON}` && r.same, `live: Try refuses it, asks nothing and changes nothing ("${r.error}")`);
  T.ok(!errorsOf(errors).length, `live: no page errors (${errorsOf(errors).slice(0, 2).join(' | ')})`);
  await close();
}

/* ------------------------------------------------------------------ the frame headers, and the deploy */
{
  const want = { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' }, wrong = [];
  for (const u of ['/app/', '/site/community/', '/nowhere.txt']) {
    const r = await fetch(S.base + u);
    for (const k of Object.keys(want)) if (r.headers.get(k) !== want[k]) wrong.push(`${u} ${k}=${r.headers.get(k)}`);
  }
  T.ok(!wrong.length, `the local server sends frame-ancestors 'none', X-Frame-Options DENY and nosniff (${wrong.join(', ') || 'three paths'})`);
  // on CloudFront: both distributions' response headers policies are Terraform's (infra/live, infra/next)
  const cdn = (name) => {
    const src = fs.readFileSync(path.join(ROOT, `infra/${name}/cdn.tf`), 'utf8');
    const p = new RegExp(`resource "aws_cloudfront_response_headers_policy" "${name}" \\{([\\s\\S]*?)\\n\\}`).exec(src)?.[1] || '';
    return { noindex: /header\s*= "X-Robots-Tag"\s*value\s*= "noindex, nofollow"/.test(p),
      ok: /frame_options \{\s*frame_option = "DENY"\s*override\s*= true/.test(p) && /content_security_policy \{\s*content_security_policy = "frame-ancestors 'none'"\s*override\s*= true/.test(p) && /content_type_options \{\s*override = true/.test(p)
        && /access_control_max_age_sec = 31536000/.test(p) && /referrer_policy\s*= "strict-origin-when-cross-origin"/.test(p) && src.includes(`response_headers_policy_id = aws_cloudfront_response_headers_policy.${name}.id`) };
  };
  const live = cdn('live'), next = cdn('next');
  T.ok(live.ok && next.ok && !live.noindex && next.noindex, 'both distributions send the same from Terraform, overriding, and only the preview adds noindex');
}
{
  // a stub aws first on PATH and no credentials; deploy.sh as it is here, on a repo of its own with two pages in it (the
  // real site and app, and the kits a dry run hashes, are analytics-test.js's dry deploys)
  const repo = makeDevicesRepo(path.join(tmp, 'overdub-devices')), bin = path.join(tmp, 'bin'), tree = path.join(tmp, 'tree');
  const git = (...args) => spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: tree, encoding: 'utf8' });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'aws'), '#!/bin/sh\necho "aws was called: $*" >&2\nexit 97\n', { mode: 0o755 });
  for (const f of ['deploy/deploy.sh', 'deploy/stage-stems.js', 'tools/community-pull.js', 'package.json']) { fs.mkdirSync(path.dirname(path.join(tree, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(tree, f)); }
  for (const f of ['app/index.html', 'site/index.html']) { fs.mkdirSync(path.dirname(path.join(tree, f))); fs.writeFileSync(path.join(tree, f), '<!doctype html>\n'); }
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'two pages');
  fs.symlinkSync(path.join(ROOT, 'app/src'), path.join(tree, 'app/src'));   // (the pull reads the shelf's own reader)
  const run = (sha, { args = [], devices = repo.dir } = {}) => {
    const pin = path.join(tmp, 'pin.json');
    fs.writeFileSync(pin, JSON.stringify({ repo: 'overdubstudio/overdub-devices', commit: repo.c2, index_sha256: sha }));
    const r = spawnSync(path.join(tree, 'deploy/deploy.sh'), ['--skip-tests', ...args], { cwd: tree, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, DRY_RUN: '1', AWS_CONFIG_FILE: '/dev/null', AWS_SHARED_CREDENTIALS_FILE: '/dev/null', SITE_CONFIG: '/dev/null', COMMUNITY_PIN: pin, OVERDUB_DEVICES_DIR: devices } });
    return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
  };
  const ship = run(repo.sha('index/community-index.json')), staged = ship.out.split('\n').filter((l) => /^ {2}app\/community\//.test(l));
  const is = (re) => staged.filter((l) => re.test(l)).length;
  T.ok(ship.status === 0 && !/aws was called/.test(ship.out) && is(/community-index\.json {2}application\/json; charset=utf-8 {2}no-cache$/) === 1 && is(/\/devices\/tester\.echo\.overdub-device\.json .* no-cache$/) === 1
    && is(/\/clips\/.*\.mp3 {2}audio\/mpeg {2}no-cache$/) === 3 && !is(/\.(wav|txt) /) && /--include app\/community\/\*\.mp3 --content-type audio\/mpeg --cache-control no-cache/.test(ship.out),
    `the deploy, dry, ships the pinned shelf with its types and no-cache, no WAV, and calls no AWS (exit ${ship.status}, ${staged.length} files)${ship.status ? ': ' + ship.out.slice(-300) : ''}`);
  const bad = run('0'.repeat(64));
  T.ok(bad.status !== 0 && /not deploying: tools\/community-pull\.js/.test(bad.out) && !/\+ aws s3/.test(bad.out), `a pin whose index doesn't match deploys nothing (exit ${bad.status})`);
  // (an empty shelf would also take the deny list off the live site)
  const good = repo.sha('index/community-index.json'), devices = path.join(tmp, 'nowhere');
  const none = run(good, { devices }), preview = run(good, { devices, args: ['--next'] });
  T.ok(none.status !== 0 && /not deploying: no checkout/.test(none.out) && !/\+ aws s3/.test(none.out), `a live deploy with no overdub-devices checkout deploys nothing (exit ${none.status})`);
  T.ok(preview.status === 0 && /app\/community: none on this preview: no checkout/.test(preview.out) && !/^ {2}app\/community\//m.test(preview.out), `--next with no checkout goes on without the shelf and says so (exit ${preview.status})${preview.status ? ': ' + preview.out.slice(-300) : ''}`);
}

await S.close();
fs.rmSync(tmp, { recursive: true, force: true });
T.done();
