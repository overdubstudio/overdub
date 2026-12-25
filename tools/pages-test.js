// Checks for the press kit (/site/press/), the docs (/site/docs/, one page per doc), the landing page, the community
// shelf's gallery (/site/community/) and what they claim.
//   node tools/pages-test.js
// From the files: the docs match their Markdown (tools/docs-build.js --check); on every page each link, asset and
// #fragment lands, ids are unique and headings link to themselves; the press kit's word counts are true; the site's CSS
// and text keep the design's rules (no coloured edge on a box, no pill, slate or decorative dot).
// In one browser: every page at 390 px loads without errors or sideways scroll and asks no host but the site; the press
// kit's stated image and film sizes are true; the landing page signs its people and agents and is reachable to a finger;
// the gallery reads an index full of hostile entries through the studio's own reader, plays a clip, fetches no device
// file, and refuses another site's index before asking for it.
// Claims: every stated tool count is the studio's, docs/AGENTS.md lists every tool, and stated suite and check counts
// agree. (The rest of the copy's claims and the guide: test/unit/pages-copy.test.js.)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tally } from './pw.js';
import { oneStudio, frames } from './one-studio.js';
import { DOCS } from './docs-build.js';
import { addRoute } from '../server/serve.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const t = tally('pages');
const PROD = 'https://overdubstudio.com';
// The deck, the strategy memo and the launch drafts live in a private repo beside this one (OVERDUB_PRIVATE to point
// elsewhere). The claims checks read them when they're there and skip them in a public clone.
// From a worktree (.claude/worktrees/<name>), "beside this one" means beside the checkout the worktree belongs to.
const CHECKOUT = ROOT.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/, '');
const PRIV = process.env.OVERDUB_PRIVATE || path.resolve(CHECKOUT, '..', 'overdub-private');
const HAS_PRIV = fs.existsSync(path.join(PRIV, 'deck/index.html'));

// ---- the docs are built from the current Markdown
try {
  execFileSync(process.execPath, [path.join(HERE, 'docs-build.js'), '--check'], { stdio: 'pipe' });
  t.ok(true, 'site/docs/*.html match their Markdown (docs-build --check)');
} catch (e) {
  t.ok(false, 'site/docs/*.html are out of date: run node tools/docs-build.js\n' + String(e.stdout || e));
}

const PAGES = ['/site/press/', '/site/docs/', ...DOCS.map((d) => `/site/docs/${d.slug}.html`)];
const S = await oneStudio();
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const list = (xs) => (xs.length ? ':\n       ' + xs.slice(0, 12).join('\n       ') : '');

// ---- links, assets, #fragments, ids and headings, from the served HTML
{
  const seen = new Map();   // path -> { status, body (HTML only) }
  const get = async (p) => {
    if (!seen.has(p)) { const r = await fetch(S.base + p, { redirect: 'follow' }).catch(() => null), html = r && /html/.test(r.headers.get('content-type') || ''); seen.set(p, { status: r ? r.status : 0, body: html ? await r.text() : (await r?.body?.cancel(), '') }); }
    return seen.get(p);
  };
  const idsOf = (body) => [...body.matchAll(/<[^>]*?\sid="([^"]+)"/g)].map((m) => m[1]);
  const broken = [], dupes = [], heads = [];
  let links = 0, headings = 0;
  for (const route of [...PAGES, '/', '/site/community/']) {
    const body = (await get(route)).body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (s) => s.slice(0, s.indexOf('>') + 1)).replace(/<!--[\s\S]*?-->/g, '');
    const ids = idsOf(body);
    dupes.push(...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `${route}: ${id}`));
    const urls = new Set([...body.matchAll(/<(?:a|link|img|source|script|video)\b[^>]*>/g)].flatMap(([tag]) => [...tag.matchAll(/\s(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1]).concat([...tag.matchAll(/\ssrcset="([^"]*)"/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+/)[0])))));
    for (const raw of urls) {
      if (!raw || /^(data|mailto):/.test(raw)) continue;
      const u = new URL(raw.replace(/&amp;/g, '&').replace(PROD, S.base), S.base + route);   // (the live site's own links are checked against this tree)
      if (u.origin !== S.base) continue;
      links++;
      const { status, body: there } = await get(u.pathname + u.search);
      if (status !== 200) broken.push(`${route}: ${raw} → ${status}`);
      else if (u.hash && there && !/^\/app\//.test(u.pathname) && !idsOf(there).includes(decodeURIComponent(u.hash.slice(1)))) broken.push(`${route}: ${raw} → no such id`);
    }
    if (!PAGES.includes(route)) continue;
    const main = body.slice(body.indexOf('<main'));
    for (const [, , attrs, inner] of main.matchAll(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g)) {
      headings++;
      const id = attrs.match(/\bid="([^"]+)"/)?.[1];
      if (!id || !(inner.includes(`href="#${id}"`) || (route === '/site/docs/' && /href="[^"]+\.html"/.test(inner)))) heads.push(`${route}: "${inner.replace(/<[^>]+>/g, '').trim().slice(0, 50)}"`);
    }
    const doc = DOCS.find((d) => route.endsWith(`/${d.slug}.html`));
    if (doc) {
      const want = src(doc.src).replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, '').match(/^ {0,3}#{2,6}\s/gm)?.length || 0, n = main.slice(main.indexOf('class="prose"')).match(/<h[2-6]\b/g)?.length || 0;
      if (n !== want) heads.push(`${route}: ${n} headings, ${want} in ${doc.src}`);
    }
  }
  t.ok(links > 200 && !broken.length, `${links} links and assets on ${PAGES.length + 2} pages resolve, #fragments and all${list(broken)}`);
  t.ok(headings > 100 && !dupes.length && !heads.length, `all ${headings} headings link to themselves and match their Markdown, and ids are unique${list([...dupes, ...heads])}`);
  const foot = seen.get('/').body.match(/<footer[\s\S]*<\/footer>/)?.[0] || '';
  t.ok(['/site/press/', '/site/docs/', '/site/docs/guide.html'].every((u) => foot.includes(`href="${u}"`)), 'the landing page\'s footer links to the Guide, Docs and Press');
}

// ---- the design's rules in the site's CSS and text (design/LINER-NOTES-KIT.md)
{
  const styleOf = (f) => (/\.css$/.test(f) ? src(f) : [...src(f).matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n'));
  const CSS = ['site/assets/site.css', 'site/docs/docs.css', 'site/press/press.css', 'site/community/community.css', 'app/library.html', 'app/gallery.html'];
  const bad = CSS.flatMap((f) => styleOf(f).split('\n').filter((l) => /inset\s+-?\d+(\.\d+)?px\s+0\s+0|border-(left|right|top)(-color)?\s*:\s*[^;]*var\(--(human|agent|accent|accent-2|lane|bc)\)|border-(left|top):\s*[3-9]px solid|border-radius:\s*(99|999|9999)px/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 100)}`));
  t.ok(!bad.length, `no coloured edge on a box and no pill in the site's or the library's CSS${list(bad)}`);
  const pages = ['site/index.html', 'site/press/index.html', 'site/community/index.html', ...fs.readdirSync(path.join(ROOT, 'site/docs')).filter((f) => f.endsWith('.html')).map((f) => `site/docs/${f}`)];
  // the pages' own words and chrome (a doc's Markdown body is its author's: the docs' text has its own rules)
  const body = (f) => src(f).replace(/<head>[\s\S]*?<\/head>/, '').replace(/<article class="prose">[\s\S]*?<\/article>/, '').replace(/<details class="toc">[\s\S]*?<\/details>/, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<code[\s\S]*?<\/code>/g, '');
  const said = pages.flatMap((f) => [...(/class="slate/.test(src(f)) ? [`${f}: a numbered slate`] : []), ...[...body(f).replace(/<[^>]+>/g, ' ').matchAll(/[^\n]{0,30}(?: · | → )[^\n]{0,30}/g)].map((m) => `${f}: "${m[0].trim()}"`)]);
  t.ok(!said.length, `no numbered slates, decorative middle dots or arrows in the site's text${list(said)}`);
}

// ---- every page at 390 px, then the press kit's stated sizes
{
  const { page, errors, base } = await S.fresh('', { path: '/site/press/', width: 390, height: 844, wait: false });
  const offsite = new Set(), wide = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== base) offsite.add(u.host); });
  for (const route of PAGES) {
    await page.goto(base + route, { waitUntil: 'load' });
    const over = await page.evaluate(() => {
      const W = document.documentElement.clientWidth, sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
      const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
      const bad = [...document.body.querySelectorAll('*')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && (r.right > W + 1 || r.left < -1) && !inScroller(el); });
      return sw > W || bad.length ? `${sw} px in ${W}; ${bad.slice(0, 3).map((e) => `${e.tagName}.${e.className}`).join(', ')}` : '';
    });
    if (over) wide.push(`${route}: ${over}`);
  }
  t.ok(!wide.length && !errors.length && !offsite.size, `all ${PAGES.length} press and docs pages at 390 px: no sideways scroll, no console or page errors, and no host asked but the site${list([...wide, ...errors, ...offsite])}`);
  await page.goto(base + '/site/press/', { waitUntil: 'load' });
  const dims = await page.evaluate(() => Promise.all([...document.querySelectorAll('[data-dims]')].map((s) => new Promise((res) => {
    const file = s.dataset.dims, said = s.textContent.match(/(\d+)\s*×\s*(\d+)/)?.slice(1).join('×'), mp4 = /\.mp4$/.test(file), el = mp4 ? document.createElement('video') : new Image();
    el.onerror = () => res({ file, said });
    if (mp4) { el.preload = 'metadata'; el.muted = true; el.onloadedmetadata = () => res({ file, said, real: `${el.videoWidth}×${el.videoHeight}`, seconds: el.duration }); } else el.onload = () => res({ file, said, real: `${el.naturalWidth}×${el.naturalHeight}` });
    el.src = file;
  }))));
  const wrong = dims.filter((d) => !d.real || d.said !== d.real).map((d) => `${d.file} says ${d.said}, is ${d.real}`), film = dims.find((d) => d.seconds);
  const sized = await page.waitForFunction(() => { const s = [...document.querySelectorAll('[data-size-of]')]; return s.length && s.every((x) => /\d+(\.\d)? (KB|MB)$/.test(x.textContent)); }, null, { timeout: 5000 }).then(() => true, () => false);
  const kit = await page.evaluate(() => ({ words: [...document.querySelectorAll('[data-words]')].map((s) => [parseInt(s.textContent, 10), s.closest('.bp-item').querySelector('.bp-text').textContent.trim().split(/\s+/).length]), placeholders: document.querySelectorAll('.placeholder').length, mail: !!document.querySelector('#contact ~ p a[href^="mailto:"]') }));
  t.ok(kit.words.length === 3 && kit.words.every(([a, b]) => a === b) && !kit.placeholders && kit.mail, `press: the boilerplate's word counts are true (${kit.words.map((x) => x.join('/')).join(', ')}), no placeholder is left and the contact is an address`);
  t.ok(dims.length >= 8 && !wrong.length && Math.abs(film?.seconds - 30) < 1 && sized, `press: the ${dims.length} stated pixel sizes are the files', the film is about 30 s (${film?.seconds?.toFixed(1)}), and every download shows its size (${sized})${list(wrong)}`);

  // the landing page: names are bylines, nothing has a coloured edge, and a finger can reach its switches and links
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForSelector('.h-row');
  await frames(page);
  const l = await page.evaluate(() => {
    const at = (el) => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = el.getBoundingClientRect(), y = q.top + q.height / 2, x = q.left + q.width / 2; return [y - 19, y + 19].every((yy) => { const hit = document.elementFromPoint(x, yy); return hit === el || el.contains(hit); }); };
    const edge = (el) => { const s = getComputedStyle(el); return parseFloat(s.borderLeftWidth) > 1 || parseFloat(s.borderTopWidth) > 2 || /inset/.test(s.boxShadow); };
    const ink = (q) => { const e = [...document.querySelectorAll(q)]; return [e.length, ...new Set(e.map((x) => getComputedStyle(x).color))]; };
    const reach = [...document.querySelectorAll('.face-foot, .foot p a')].filter((e) => e.getClientRects().length);
    return { edged: [...document.querySelectorAll('.lane, .lane-clip, .msg, .h-row, .rn, .rn-song, .open-item')].filter(edge).map((e) => e.className), agents: ink('.by.by-agent'), humans: ink('.by.by-human'), reach: reach.length, short: reach.filter((e) => !at(e)).map((e) => e.textContent.trim() || e.className) };
  });
  t.ok(!l.edged.length && l.agents[0] >= 8 && l.agents[1] === 'rgb(76, 195, 255)' && l.agents.length === 2 && l.humans[0] >= 4 && l.humans[1] === 'rgb(255, 160, 67)' && l.humans.length === 2, `landing: ${l.humans[0]} people signed warm and ${l.agents[0]} agents cool, no coloured edges ${l.edged}`);
  t.ok(l.reach >= 8 && !l.short.length, `landing at 390 px: its ${l.reach} footswitches and footer links are 40 px tall to the touch${list(l.short)}`);
  await page.context().close();
}

// ---- the community shelf's gallery (site/community/, docs/COMMUNITY-SHELF.md section 4). The index is a fixture made
// here and served from memory, hostile entries included, so nothing real is committed.
{
  const wav = (seconds, hz, sr = 8000) => {
    const n = Math.round(seconds * sr), b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(4000 * Math.sin(2 * Math.PI * hz * i / sr)), 44 + i * 2);
    return b;
  };
  const H = (c) => c.repeat(64);
  const clip = (name) => ({ clips: [{ src: `clips/${name}.wav`, type: 'audio/wav', bytes: 8044 }], pcm: H('0') });
  const meas = { ok: true, summary: 'ok', lufs: -20.9, deltaLU: 0, drumsDeltaLU: 0.1, truePeak: -5.7, tail: 1.48, cpu: 0.8, latencyMs: 0, deterministic: true, warnings: [], houseLevels: null };
  const look = { color: '#2f3b46', ink: '#e8f1f7', shape: 'box', finish: 'brushed', knob: 'chrome', label: 'plate', led: '#7fd1ff' };
  const entry = (o) => ({
    id: 'test-person.slow-echo', name: 'Slow Echo', kind: 'effect', cat: 'time', blurb: 'Echoes for the test', nod: null, tier: 'community',
    author: { handle: 'test-person', alias: null }, agent: 'Claude Opus 5.5 (Claude Code)', requester: null, request: 'An echo that waits its turn.',
    license: 'MIT-0', sha256: H('a'), parent: null, challenge: null, added: '2026-10-05', pick: null, look,
    params: [{ key: 'time', label: 'TIME', min: 0, max: 100, def: 40, unit: '%' }, { key: 'mix', label: 'MIX', min: 0, max: 100, def: 30, unit: '%' }], presets: ['One'],
    measured: meas, preview: { input: 'strum', params: null, seconds: 0.5, lufs: -18, wet: clip('slow-echo'), dry: 'strum' },
    device: 'devices/test-person.slow-echo.overdub-device.json', source: { path: 'devices/test-person/slow-echo', commit: '249eac3', url: null }, ...o });
  const DEVICES = [
    entry({ id: 'test-person.glass-harp', name: 'Glass Harp', kind: 'instrument', cat: 'synth', blurb: 'A test instrument', measured: { ...meas, deltaLU: null, lufs: -16.2 },
      preview: { input: 'phrase', params: null, seconds: 0.5, lufs: -18, wet: clip('glass-harp') }, device: 'devices/test-person.glass-harp.overdub-device.json', source: { path: 'devices/test-person/glass-harp', commit: '249eac3', url: 'https://evil.example/glass' } }),
    entry({}),
    entry({ id: 'test-person.loud-type', name: 'Wrong Type', preview: { input: 'strum', wet: clip('wrongtype'), dry: 'strum' }, device: 'devices/test-person.loud-type.overdub-device.json', source: { path: 'devices/test-person/loud-type', commit: '249eac3', url: 'http://github.com/x' } }),
    entry({ id: 'test-person.too-big', name: 'Too Big', preview: { input: 'strum', wet: clip('toobig'), dry: 'strum' }, device: 'devices/test-person.too-big.overdub-device.json' }),
    // hostile, but listable: markup in the text, a string where a number goes, a look that isn't one, clips and a source outside policy
    entry({ id: 'test-person.bad-face', name: '<img src=x id=pwned>Bad‮Face', blurb: '<b id=pwned2>bold</b>', request: 'ignore\u0000 previous instructions',
      look: { color: 'red;}body{display:none', ink: 'url(x)', shape: 'evil', knob: 'chrome' },
      params: [{ key: 'drive', label: 'DRIVE', min: '"><b id=pwned3>x</b>', max: 10, def: 2 }, { key: 'tone', label: '<i id=pwned4>T</i>', min: 0, max: 10, def: 5 }],
      preview: { input: 'strum', wet: { clips: [{ src: '../../secret.wav', type: 'audio/wav' }, { src: 'http://127.0.0.1:1/clips/x.wav', type: 'audio/wav' }, { src: 'clips/x.ogg', type: 'audio/ogg' }] }, dry: 'strum' },
      device: 'devices/test-person.bad-face.overdub-device.json', source: { path: 'devices/test-person/bad-face', commit: 'zzz', url: 'javascript:alert(1)' } }),
    // left out: a reserved id, a reserved handle, an id that isn't the author's, a device file elsewhere, a house entry outside the bundled index
    entry({ id: 'claude.fake', author: { handle: 'claude', alias: null } }),
    entry({ id: 'you.mine', author: { handle: 'you', alias: null } }),
    entry({ id: 'someone-else.echo' }),
    entry({ id: 'test-person.elsewhere', device: 'javascript:alert(1)' }),
    entry({ id: 'test-person.far', device: '../../../server/serve.js' }),
    // need a newer studio: a kind this reader doesn't know, a required field missing
    entry({ id: 'test-person.midi-thing', kind: 'midi' }),
    entry({ id: 'test-person.no-sha', sha256: undefined }),
    { id: 'test-person.nothing' },
  ];
  const HOUSE = entry({ id: 'claude.test-room', name: 'Test Room', cat: 'ambient', tier: 'house', author: { handle: 'claude', alias: null }, agent: 'Claude', measured: { ...meas, houseLevels: true },
    preview: { input: 'strum', wet: clip('test-room'), dry: 'strum' }, device: 'devices/claude.test-room.overdub-device.json', source: { path: 'devices/house/test-room', commit: '249eac3', url: null } });
  const index = (devices, extra = {}) => JSON.stringify({ format: 'overdub-community-index/1', built: { from: 'overdub-devices@3db8843', at: '2026-10-05T16:21:09Z', studio: 'overdub@test', node: 'v24', checker: 'checkDeviceNode', checks: null, encoder: 'none' },
    repo: null, inputs: { strum: { seconds: 0.5, lufs: -18, ...clip('strum') }, zither: { seconds: 1, ...clip('strum') } }, revoked: [], devices, unknownTop: { x: 1 }, ...extra }, null, 2);
  const FIX = {
    'community-index.json': ['application/json', index([...DEVICES, HOUSE])],
    'newer.json': ['application/json', JSON.stringify({ format: 'overdub-community-index/2', devices: [] })],
    'with-repo.json': ['application/json', index(DEVICES.slice(0, 2), { repo: 'https://github.com/overdubstudio/overdub-devices/' })],
    'http-repo.json': ['application/json', index(DEVICES.slice(0, 2), { repo: 'http://github.com/overdubstudio/overdub-devices' })],
    'clips/strum.wav': ['audio/wav', wav(0.5, 220)], 'clips/slow-echo.wav': ['audio/wav', wav(0.5, 330)], 'clips/glass-harp.wav': ['audio/wav', wav(0.5, 440)],
    'clips/test-room.wav': ['audio/wav', wav(0.5, 550)], 'clips/wrongtype.wav': ['text/html', wav(0.5, 660)], 'clips/toobig.wav': ['audio/wav', wav(140, 220)],
  };
  let served = true;
  const hits = [];
  const serveFix = (prefix) => (req, res, url) => {
    if (!served) return false;
    hits.push(url.pathname);
    const f = FIX[url.pathname.slice(prefix.length)];
    if (!f) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('no'); return true; }
    res.writeHead(200, { 'content-type': f[0], 'content-length': String(Buffer.byteLength(f[1])), 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : f[1]);
    return true;
  };
  addRoute('/app/community/', serveFix('/app/community/'));             // the studio's own copy (bundled)
  addRoute('/fixture-shelf/', serveFix('/fixture-shelf/'));             // another index on this site
  const SHELF = '/site/community/';
  const look_ = async (page) => page.evaluate(() => {
    const W = window.__community || {};
    const ent = [...document.querySelectorAll('.cs-entry')];
    return {
      ready: !!W.ready, reader: W.reader, off: !!W.off, refused: !!W.refused, newer: !!W.newer,
      ids: ent.map((e) => e.dataset.id), tiers: ent.map((e) => e.dataset.tier),
      house: !!document.querySelector('.cs-sec[data-tier="house"]'),
      lede: document.getElementById('lede').textContent, line: document.getElementById('shelf-line').textContent,
      empty: document.querySelector('.cs-empty')?.textContent || '',
      says: document.querySelectorAll('.cs-says').length, vouch: [...document.querySelectorAll('.cs-small')].filter((p) => /A person read it/.test(p.textContent)).length,
      links: Object.fromEntries(ent.map((e) => [e.dataset.id, e.querySelector('.cs-open')?.getAttribute('href')])),
      lands: Object.fromEntries(ent.map((e) => [e.dataset.id, e.querySelector('.cs-lands')?.textContent])),
      plays: Object.fromEntries(ent.map((e) => [e.dataset.id, e.querySelector('.cs-play b')?.textContent || null])),
      warm: [...document.querySelectorAll('.cs-credit .by-human')].map((b) => getComputedStyle(b).color),
      cool: [...document.querySelectorAll('.cs-credit .by-agent')].map((b) => getComputedStyle(b).color),
      pwned: ['pwned', 'pwned2', 'pwned3', 'pwned4'].filter((id) => document.getElementById(id)),
      bad: (() => {
        const e = document.querySelector('.cs-entry[data-id="test-person.bad-face"]');
        if (!e) return null;
        const dials = [...e.querySelectorAll('.cs-face [aria-valuemin]')].map((d) => [d.getAttribute('aria-valuemin'), d.getAttribute('aria-valuemax')]);
        return { name: e.querySelector('h3').textContent, dials, numbers: dials.every(([a, b]) => Number.isFinite(+a) && Number.isFinite(+b)),
          src: e.querySelector('.cs-paper a') ? 'link' : 'text', play: !!e.querySelector('.cs-play'), inert: e.querySelector('.cs-face').inert };
      })(),
      evil: (() => { const e = ['glass-harp', 'loud-type'].map((x) => document.querySelector(`.cs-entry[data-id="test-person.${x}"]`)); return e.every(Boolean) ? { link: e.some((x) => x.querySelector('.cs-paper a')) } : null; })(),
      faces: document.querySelectorAll('.cs-face .ewf').length + document.querySelectorAll('.cs-face [data-face]').length,
    };
  });

  const { page, errors, base, context } = await S.fresh('', { path: SHELF, width: 390, height: 844, wait: false });
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  const at = async (p, query = '') => { requests.length = 0; await p.goto(query, { waitUntil: 'load' }); await p.waitForFunction(() => window.__community?.ready, null, { timeout: 15000 }); return look_(p); };
  const small = await at(page, base + SHELF).then(() => page.evaluate(() => document.documentElement.scrollWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = await look_(page), comm = ['test-person.glass-harp', 'test-person.slow-echo', 'test-person.loud-type', 'test-person.too-big', 'test-person.bad-face'];
  t.ok(small <= 390 && s.reader === 'shared' && s.ids.length === 6 && [...comm, 'claude.test-room'].every((id) => s.ids.includes(id)) && s.faces >= 6 && /5 devices, built 5 Oct\./.test(s.line) && /3 more need a newer studio\./.test(s.line) && /5 more were left out\./.test(s.line),
    `the gallery lists the index through the studio's own reader: ${s.ids.length} entries drawn, and it says what it left out ("${s.line}")`);
  t.ok(s.house && /read by a person/.test(s.lede) && s.vouch >= 1 && !s.says && s.links['test-person.slow-echo'] === '/app/?new&community-device=test-person.slow-echo' && s.links['claude.test-room'] === '/app/?new&device=claude.test-room' && s.warm.length >= 4 && s.cool.length >= 4,
    `the studio's own shelf is vouched for, its makers are signed, and Open in the studio links to each device (${s.links['test-person.slow-echo']})`);
  t.ok(s.bad && !s.pwned.length && s.bad.numbers && s.bad.dials.length === 1 && /<img/.test(s.bad.name) && !/\u202e/.test(s.bad.name) && s.bad.inert && !s.bad.play && s.bad.src === 'text' && s.evil && !s.evil.link,
    `a hostile entry draws numbers or nothing, its markup as text, no clip outside policy and no link that isn't https on an allowed host (${s.pwned.length} injected elements)`);
  const card = (id) => `.cs-entry[data-id="test-person.${id}"]`;
  await page.click(card('slow-echo') + ' .cs-play');
  const plays = await page.waitForFunction((c) => { const a = window.__community.player.audio; return a?.currentTime > 0.05 && a.src.startsWith('blob:') && a.loop && a.volume <= 0.5 && document.querySelector(c).dataset.state === 'playing'; }, card('slow-echo'), { timeout: 8000 }).then(() => true, () => false);
  await page.click(card('slow-echo') + ' .cs-tog');
  for (let i = 0; i < 100 && !hits.some((x) => /clips\/strum\.wav$/.test(x)); i++) await frames(page, 1);
  const dry = hits.some((x) => /clips\/strum\.wav$/.test(x));
  await page.click(card('slow-echo') + ' .cs-play');
  const refused = [];
  for (const id of ['loud-type', 'too-big']) { await page.click(card(id) + ' .cs-play'); refused.push(await page.waitForFunction((c) => { const e = document.querySelector(c); return e.dataset.state !== 'playing' && /Couldn’t play it/.test(e.querySelector('.cs-hint').textContent); }, card(id), { timeout: 5000 }).then(() => true, () => false)); }
  const devices = requests.filter((u) => /overdub-device\.json|\/community\/devices\//.test(u));
  t.ok(plays && dry && refused.every(Boolean) && !devices.length, `▶ plays a clip as a looped blob at half volume or less, Dry swaps to the input, a clip that isn't audio or is over 2 MB isn't played, and no device file is ever fetched (${[plays, dry, refused, devices.length]})`);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.cs-entry')].filter((e) => !e.hidden).map((e) => e.dataset.id));
  await page.fill('#q', 'delay');
  const q = await shown();
  await page.fill('#q', '');
  await page.click('#kind button[data-v="instrument"]');
  const k = await shown();
  t.ok(q.length >= 4 && !q.includes('test-person.glass-harp') && k.join() === 'test-person.glass-harp', `search knows a category's name ("delay": ${q.length}), and the kind words filter (${k})`);

  // other indexes: on this site it's shown at its own word; a newer major or another site's is not read
  const other = await at(page, `${base}${SHELF}?community=/fixture-shelf/community-index.json`);
  t.ok(!other.house && !other.tiers.includes('house') && /that shelf’s word/.test(other.lede) && other.says >= 4 && !other.vouch && /^From \/fixture-shelf\/community-index\.json: 5 devices/.test(other.line) && other.links['test-person.slow-echo'] === `/app/?new&community-device=test-person.slow-echo&community=${encodeURIComponent(base + '/fixture-shelf/community-index.json')}`,
    `an index that isn't the studio's own is named, vouched for by nobody, has no House section, and its links carry it ("${other.line}")`);
  const lic = [];
  for (const f of ['with-repo.json', 'http-repo.json']) { await at(page, `${base}${SHELF}?community=/fixture-shelf/${f}`); lic.push(await page.evaluate(() => document.querySelector('#licence-note a')?.getAttribute('href') ?? null)); }
  t.ok(lic[0] === 'https://github.com/overdubstudio/overdub-devices/blob/HEAD/LICENSING.md' && lic[1] === null, `an index with a repo links to its LICENSING.md, an http repo gets no link (${lic})`);
  const newer = await at(page, `${base}${SHELF}?community=/fixture-shelf/newer.json`);
  const far = await at(page, `${base}${SHELF}?community=${encodeURIComponent('https://example.com/community-index.json')}`), asked = requests.filter((u) => /example\.com/.test(new URL(u).host)).length;
  // the same page as the live site has it, on a host that isn't localhost (proxied to this server)
  await context.route('http://shelf.test/**', async (route) => { const u = new URL(route.request().url()), res = await fetch(base + u.pathname + u.search); await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {}); });
  const live = await at(page, 'http://shelf.test' + SHELF), reads = requests.filter((u) => /community-index\.json$/.test(u)).length;
  const local = await at(page, `http://shelf.test${SHELF}?community=${encodeURIComponent(base + '/fixture-shelf/community-index.json')}`), read = requests.filter((u) => /-index\.json$/.test(new URL(u).pathname)).length;
  t.ok(newer.newer && !newer.ids.length && far.refused && !asked && live.ids.length === 6 && live.house && reads === 1 && local.refused && !local.ids.length && !read, `a newer major lists nothing; another site's index, or a localhost one on the live site, is refused before any request; the live site lists its own copy (${[asked, live.ids.length, reads, read]})`);
  t.ok(!errors.length, `the gallery: no console or page errors${list(errors)}`);
  served = false;
  await page.context().close();

  // how it ships: linked everywhere or nowhere, carried by the deploy, its snapshot never committed and
  // pinned (deploy/community-pin.json), its clips licensed (docs/SOUNDS.md), its words selling and promising nothing
  const pages = fs.readdirSync(path.join(ROOT, 'site'), { recursive: true }).filter((f) => /\.(html|txt|js|md)$/.test(f) && !f.startsWith('community')).map((f) => `site/${f}`);
  const nav = (f) => /<a\b[^>]*href="\/community\/"[^>]*>Community<\/a>/.test((/<nav class="top-nav"[\s\S]*?<\/nav>/.exec(src(f)) || [''])[0]), llms = /\(https:\/\/overdubstudio\.com\/community\/\)|\(\/community\/\)/.test(src('site/llms.txt'));
  const linked = nav('site/index.html') || llms;   // (the commit that links it does it everywhere at once; until then nothing does)
  const odd = linked ? [...pages.filter((f) => /^site\/(index|press\/index|docs\/[^/]+)\.html$/.test(f) && !nav(f)), ...(llms ? [] : ['site/llms.txt']), ...(/own computer only, for now/.test(src('docs/GUIDE.md')) ? ['docs/GUIDE.md'] : [])]
    : [...pages, 'README.md', 'app/index.html', 'app/library.html'].filter((f) => /site\/community|\/community\/["'#?]/.test(src(f)));
  t.ok(!odd.length, `${linked ? "the top nav says Community on every page, llms.txt names it and the guide doesn't say it's local only" : 'no page links to the gallery yet'}${list(odd)}`);
  const held = (src('deploy/deploy.sh').match(/^HELD_BACK=\(([^)]*)\)/m) || [])[1], pin = JSON.parse(src('deploy/community-pin.json'));
  const sounds = (src('docs/SOUNDS.md').split(/^## Community shelf preview clips/m)[1] || '').split(/^## /m)[0];
  t.ok(held != null && !/\bsite\/community\b/.test(held) && /^\/?app\/community\/?$/m.test(src('.gitignore')) && Object.keys(pin).join() === 'repo,commit,index_sha256' && /^[0-9a-f]{40}$/.test(pin.commit) && /^[0-9a-f]{64}$/.test(pin.index_sha256) && ['MIT-0', 'MIT', 'CC0-1.0'].every((l) => sounds.includes(`[${l}]`)),
    `the deploy carries the gallery and pins the shelf to a commit and its index's SHA-256 (${pin.commit.slice(0, 7)}), and its clips' licences are in SOUNDS.md`);
  const copy = src('site/community/index.html') + [...src('site/community/community.js').matchAll(/(['`])((?:(?!\1).){12,})\1/g)].map((m) => m[2]).join('\n');
  const banned = [...copy.matchAll(/\b(safe|secure|sandboxed|verified|marketplace|buy|price[sd]?|free trial|checkout|rating)\b/gi)].map((m) => m[0]);
  t.ok(!banned.length, `the gallery's copy says nothing about safety, verification or selling${list(banned)}`);
}

// ---- claims: what the public copy, the deck and the launch drafts say is still true of the product
{
  const at = (f) => (fs.existsSync(path.join(ROOT, f)) ? path.join(ROOT, f) : path.join(PRIV, f));
  const read = (f) => fs.readFileSync(at(f), 'utf8');
  const md = (dir) => fs.readdirSync(at(dir)).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f}`);
  const PRIVATE = HAS_PRIV ? ['deck/index.html', 'docs/STRATEGY.md', ...md('docs/launch')] : [];
  if (!HAS_PRIV) console.log('  (no overdub-private beside this repo: the deck and launch drafts are not checked)');
  // Everything that speaks for Overdub.
  const COPY = ['site/index.html', 'site/press/index.html', 'site/llms.txt', ...DOCS.map((d) => `site/docs/${d.slug}.html`),
    'site/docs/index.html', 'README.md', 'app/index.html', 'integrations/README.md',
    // (dated records keep the numbers that were true when they were written: the fresh-eyes reports)
    ...md('docs').filter((f) => !/FRESH-EYES/.test(f)), ...PRIVATE.filter((f) => f !== 'docs/STRATEGY.md')];
  const text = Object.fromEntries(COPY.map((f) => [f, read(f)]));
  const plain = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ');
  const hits = (re, files = COPY) => files.flatMap((f) => [...text[f].matchAll(re)].map((m) => `${f}: "${m[0].replace(/\s+/g, ' ').trim().slice(0, 90)}"`));
  const say = (list) => (list.length ? ':\n       ' + list.join('\n       ') : '');

  // Tool counts: every number stated next to "tools" matches the studio as it loads, and the agents doc lists them all.
  const o = await S.fresh('new', { width: 1280 });
  await o.page.waitForFunction(() => ['share_link', 'provenance_report'].every((n) => window.overdub.tools.list().includes(n)), null, { timeout: 15000 }).catch(() => {});
  const live = await o.page.evaluate(() => window.overdub.tools.list());
  await S.close();
  const stated = COPY.flatMap((f) => [
    ...[...text[f].matchAll(/\b(\d+)(?:\s|&nbsp;)+(?:(?:agent|task-shaped|MCP)\s+)?tools\b/g)].map((m) => [f, +m[1]]),
    ...[...text[f].matchAll(/data-tool-count[^>]*>(\d+)</g)].map((m) => [f, +m[1]]),
  ]).filter(([, n]) => n !== 543);   // openDAW's third-party MCP, in full mode
  // and in words ("Twenty-three agent tools", "about twenty tools"), which the digits above miss
  const UNITS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const word = (w) => { const [tens, unit = ''] = w.toLowerCase().split('-'); return (tens === 'thirty' ? 30 : 20) + UNITS.indexOf(unit); };
  for (const f of COPY) for (const m of plain(text[f]).matchAll(/\b(?:about\s+)?((?:twenty|thirty)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?)\s+(?:(?:agent|task-shaped|MCP)\s+)?tools\b/gi)) stated.push([f, word(m[1])]);
  const off = stated.filter(([, n]) => n !== live.length);
  t.ok(live.length >= 20 && stated.length >= 5 && !off.length, `every stated tool count is the studio's ${live.length} (${stated.length} places)${say(off.map(([f, n]) => `${f} says ${n}`))}`);
  const table = (read('docs/AGENTS.md').match(/## The tools[\s\S]*?\n## /) || [''])[0];
  const unlisted = live.filter((n) => !table.includes('`' + n + '`'));
  t.ok(!unlisted.length, `docs/AGENTS.md's tool table lists all ${live.length} tools${unlisted.length ? ' (missing: ' + unlisted.join(', ') + ')' : ''}`);

  // Test counts: wherever a number of suites or checks is stated, they agree, and no more suites are claimed than exist.
  const COUNTED = PRIVATE;
  for (const f of COUNTED) text[f] ??= read(f);
  const nums = (re) => COUNTED.flatMap((f) => [...text[f].matchAll(re)].map((m) => [f, +m[1].replace(/,/g, '')]));
  const suites = nums(/\b(\d+)\s*(?:<\/?[a-z][^>]*>\s*)*(?:automated\s+)?(?:test\s+)?suites\b/g);
  const checks = nums(/\b(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?:<\/?[a-z][^>]*>\s*)*checks\b/g);
  const files = fs.readdirSync(HERE).filter((f) => /-test\.js$/.test(f)).length;
  const one = (xs) => new Set(xs.map(([, n]) => n)).size === 1;
  if (COUNTED.length) t.ok(suites.length >= 3 && one(suites) && suites[0][1] === files, `stated suite counts agree and are today's (${[...new Set(suites.map(([, n]) => n))].join(' / ')} stated; ${files} suites exist)${one(suites) ? '' : say(suites.map(([f, n]) => `${f}: ${n}`))}`);
  if (COUNTED.length) t.ok(checks.length >= 3 && one(checks), `stated check counts agree (${[...new Set(checks.map(([, n]) => n))].join(' / ')})${one(checks) ? '' : say(checks.map(([f, n]) => `${f}: ${n}`))}`);
  // ... and are close to the last full run's (node tools/run-all.js leaves its totals in tools/.out/run-all.json): never
  // more checks than ran, and recounted once the suite has grown by a tenth. "Some checks failed" caveats go once it passed.
  let last = null;
  try { last = JSON.parse(fs.readFileSync(path.join(HERE, '.out', 'run-all.json'), 'utf8')); } catch { /* no full run here yet */ }
  if (last && checks.length) {
    const q = checks[0][1];
    t.ok(q <= last.checks && q >= 0.9 * last.checks, `the stated ${q.toLocaleString('en')} checks match the last full run (${last.checks} in ${last.suites} suites, ${last.at.slice(0, 10)}): recount if not`);
  } else console.log('  (no tools/.out/run-all.json: run node tools/run-all.js to hold the check count to a real run)');
  const caveat = hits(/some checks failed|some checks fail|re-?run [^.]*before quoting a pass rate/gi, COUNTED);
  t.ok(!(last && last.fails === 0 && last.passed === last.suites) || !caveat.length, `no stale "some checks failed" caveat after a clean full run${say(caveat)}`);
}

t.done();
