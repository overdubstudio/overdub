// The samples the studio's sampled devices play (kernel/data.js; docs/DEVICES.md): nothing is fetched until something
// needs a kit; then it comes once, packed (.odkz), plays what the Node renderer plays, and is kept in IndexedDB; a wrong
// byte is caught by the hash (the plain .odk is fetched instead, or, without it, the kit plays nothing and the console
// says which file was wrong); a server with only the .odk still serves it, and so does a plain copy an earlier visit kept.
// On the rack a device says its samples are loading until they arrive, and that they're missing when the server hasn't
// got them, and so does the engine.
//   node tools/kits-test.js
// Each kit's own keys, tuning, velocity layers and budget are the lab (tools/lab/sampler.js, drumkit.js, metalkit.js,
// rooms.js); how each device sounds is pinned (tools/golden-test.js).
import fs from 'node:fs';
import { open, tally } from './pw.js';
import { getDevice } from '../app/src/devices/registry.js';
import '../app/src/devices/builtin/index.js';
import { dataPath } from '../app/src/engine/node/data.js';
import { renderSong } from '../app/src/engine/node/render.js';
import { createProject } from '../app/src/core/project.js';

const t = tally('kits');
const kitOf = (id) => Object.values(getDevice(id).data)[0];
const KITS = { play: 'core.flute', corrupt: 'core.handkit', gone: 'core.trumpet', plain: 'core.barisax', old: 'core.cello', slow: 'core.vibes', missing: 'core.ensemble' };
const unfetched = Object.values(KITS).filter((id) => !fs.existsSync(dataPath(kitOf(id))));
if (unfetched.length) {
  t.note(`${unfetched.join(', ')}: not fetched (node tools/fetch-kits.js), so nothing here can run`);
  t.done();
  process.exit();
}
const size = (id) => fs.statSync(dataPath(kitOf(id))).size;
const song = (id) => ({
  ...createProject(), id: 'p_kits', title: 'kits', tempo: 120,
  tracks: [{ id: 't_kit', name: 'Kit', kind: 'instrument', instrument: { device: id, params: {} }, inserts: [], gain: 0, pan: 0, mute: false, solo: false, arm: false, by: 'you',
    clips: [{ id: 'c_kit', kind: 'notes', start: 0, length: 4, by: 'you', notes: [72, 76, 79, 84].map((p, i) => ({ id: 'n' + i, p, t: i / 2, d: 1, v: 0.4 + 0.2 * i, by: 'you' })) }] }],
});

const { page, close, errors } = await open('/app/', { query: 'new' });
try {
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  // what the server does with each kit, by hash; everything asked for is noted
  const asked = [], warned = [], does = {};
  let release;
  const held = new Promise((r) => (release = r));
  for (const [k, id] of Object.entries(KITS)) does[kitOf(id).slice(7)] = k;
  page.on('console', (m) => m.type() === 'warning' && warned.push(m.text()));
  await page.route(/\/kits\/[0-9a-f]+\.odkz?$/, async (route) => {
    const [, hash, ext] = /([0-9a-f]+)\.(odkz?)$/.exec(route.request().url()), what = does[hash];
    asked.push(`${what} ${ext}`);
    const none = () => route.fulfill({ status: 404, body: 'not found' });
    if (what === 'missing' || (what === 'gone' && ext === 'odk') || ((what === 'plain' || what === 'old') && ext === 'odkz')) return none();
    if (ext === 'odkz' && (what === 'corrupt' || what === 'gone')) {
      const b = Buffer.from(await (await route.fetch()).body());
      b[b.length - 1000] ^= 0x01; // one bit of one sample
      return route.fulfill({ status: 200, body: b, headers: { 'content-type': 'application/octet-stream' } });
    }
    if (what === 'slow') await held;
    return route.continue();
  });
  const of = (k) => asked.filter((x) => x.startsWith(k + ' ')).map((x) => x.split(' ')[1]).join();
  const load = (k) => page.evaluate(async (h) => { const D = await import('/app/src/kernel/data.js'); const b = await D.loadData(h); return { state: D.dataState(h), n: b ? b.byteLength ?? b.length : 0 }; }, kitOf(KITS[k]));

  // a render fetches it, once, packed, and is Node's render
  const p = song(KITS.play), node = renderSong(p, { from: 0, to: 4, tail: 1 });
  const out = await page.evaluate(async ({ p, h }) => {
    const { renderProject } = await import('/app/src/engine/render.js');
    const { cleanProject } = await import('/app/src/core/project.js');
    const D = await import('/app/src/kernel/data.js');
    const before = D.dataState(h) || 'none';
    const go = () => renderProject(cleanProject(p), { from: 0, to: 4, tail: 1, assets: { get: async () => null } });
    const b = await go();
    await go();
    return { before, after: D.dataState(h), ch: [0, 1].map((c) => { const u = new Uint8Array(b.getChannelData(c).buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }) };
  }, { p, h: kitOf(KITS.play) });
  let worst = 0, peak = 0;
  out.ch.forEach((s, c) => { const b = Buffer.from(s, 'base64'), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); for (let i = 0; i < node.length; i++) { worst = Math.max(worst, Math.abs(x[i] - node.channels[c][i])); peak = Math.max(peak, Math.abs(x[i])); } });
  t.ok(out.before === 'none' && out.after === 'ready' && of('play') === 'odkz', `nothing is fetched until a render needs the kit (${out.before} -> ${out.after}); then it is, once, packed (${of('play')})`);
  t.ok(peak > 0.01 && 20 * Math.log10(worst + 1e-12) <= -90, `the page plays it as the Node renderer does, within -90 dBFS (worst ${(20 * Math.log10(worst + 1e-12)).toFixed(1)} dBFS)`);

  // the transfer
  const bad = await load('corrupt');
  t.ok(bad.state === 'ready' && bad.n === size(KITS.corrupt) && of('corrupt') === 'odkz,odk' && warned.some((w) => /\.odkz is not the file its name says/.test(w)), `a wrong byte in the .odkz is caught by the hash, and the plain .odk fetched instead (${of('corrupt')})`);
  const gone = await load('gone');
  t.ok(gone.state === 'missing' && gone.n === 0, `a wrong byte and no .odk: the kit plays nothing (${gone.state})`);
  const plain = await load('plain');
  t.ok(plain.state === 'ready' && plain.n === size(KITS.plain) && of('plain') === 'odkz,odk', `a server with only the .odk: it loads from there (${of('plain')})`);
  // a plain copy an earlier visit left in IndexedDB
  await page.evaluate(async (h) => {
    const bytes = await (await fetch('/app/kits/' + h.slice(7) + '.odk')).arrayBuffer();
    await new Promise((res, rej) => {
      const q = indexedDB.open('overdub-kits', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('kits', { keyPath: 'hash' });
      q.onerror = () => rej(q.error);
      q.onsuccess = () => { const tx = q.result.transaction('kits', 'readwrite'); tx.objectStore('kits').put({ hash: h, bytes, at: Date.now() }); tx.oncomplete = () => { q.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
    });
  }, kitOf(KITS.old));
  asked.length = 0;
  const old = await load('old');
  t.ok(old.state === 'ready' && old.n === size(KITS.old) && !asked.length, `a plain .odk an earlier visit kept in IndexedDB still loads, nothing fetched (${asked.length} requests)`);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  asked.length = 0;
  const kept = await load('play');
  t.ok(kept.state === 'ready' && kept.n === size(KITS.play) && !asked.length, `after a reload the kit comes from IndexedDB (${asked.length} requests)`);

  // live, on the rack
  const says = (re, title) => page.waitForFunction(([a, b]) => [...document.querySelectorAll('.rk-data')].some((el) => !el.hidden && new RegExp(a).test(el.textContent) && new RegExp(b).test(el.title)), [re, title], { timeout: 10000 }).then(() => true, () => false);
  const track = (id) => page.evaluate(async (id) => {
    const a = window.overdub;
    if (!window.__kitErr) { window.__kitErr = []; a.engine.on('error', (e) => window.__kitErr.push(e)); }
    await a.engine.start();
    const r = a.store.dispatch({ type: 'track.add', track: { kind: 'instrument', name: id, instrument: { device: id, params: {} } } }, { by: 'you' });
    a.ui.select({ track: r.created.track, insert: null });
    a.ui.show('rack');
    return r.created.track;
  }, id);
  const tid = await track(KITS.slow);
  const loading = await says('Loading samples', 'plays once');
  release();
  const ready = await page.waitForFunction((id) => [...document.querySelectorAll('.rk-data')].every((el) => el.hidden) && window.overdub.engine.instance(id)?.data?.state === 'ready', tid, { timeout: 20000 }).then(() => true, () => false);
  t.ok(loading && ready, 'while its samples load the device says so beside its name; then the line goes and the track has its kit');
  await track(KITS.missing);
  const said = await says('No samples', 'aren’t on this server');
  const err = await page.waitForFunction(() => window.__kitErr.find((e) => e.kind === 'data')?.message, null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  t.ok(said && /plays nothing/.test(err || ''), `a kit the server hasn't got: the device says so, and so does the engine ("${err}")`);
  const real = errors.filter((e) => !/404|Failed to load resource/.test(e));
  t.ok(!real.length, `no page errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
} finally { await close(); }
t.done();
