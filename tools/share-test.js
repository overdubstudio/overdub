// Songs travel, and a first visit becomes a first take [share]. (core/share.js in Node, with hostile and wrong-shaped
// links, is test/unit/share.test.js and share-link.test.js; the trusted set of kernels is test/unit/trust-set.test.js.)
// Two browsers here:
//   1. the sender: a browser from before the trusted set (its own song's device is trusted once, as it boots), Share in
//      the Song menu, signed and copied; a song too big for a link; crafted links (a built-in's id, text and colours
//      that are code, a wrong-shaped song, a cut-off one) and a song file; "Take one", the coach
//   2. the listener, who has a song of their own: the link opens with the sender's devices held (not registered, not
//      sounding, none of their code on the audio thread) and asks; nothing is saved while listening; Keep them off,
//      Play them, Make it yours, a reload, and their own song still in the Song menu
import crypto from 'node:crypto';
import { tally } from './pw.js';
import { oneStudio, ready, pageErrors } from './one-studio.js';
import * as S from '../app/src/core/share.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import { demoProject } from '../app/src/core/demo.js';
import { richSong, signatures, stripBy, same, linkOf, EVIL, spinCycle } from '../test/unit/_share-fixtures.js';

const T = tally('share');
const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

// Each kernel below carries a mark, and a script in the page writes down every mark that reaches the audio thread (an
// AudioWorkletNode's options, a message to one, a worklet module), so a check can say none of their code ran.
const MARK_INST = `/*MARK-INST*/({ poly: 4, create({ sr }) { return { voice() { let ph = 0, f = 0, g = 0, on = false; return { start(p, v) { f = 440 * Math.pow(2, (p - 69) / 12) / sr; g = 0.25 * v; on = true; }, release() { on = false; }, render(L, R, n) { if (!on) return false; for (let i = 0; i < n; i++) { ph += f; const y = Math.sin(2 * Math.PI * ph) * g; L[i] += y; R[i] += y; } return true; } }; } }; } })`;
const HALF = '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.5; R[i] *= 0.5; } } }; } })';
const MARK_FX = '/*MARK-FX*/' + HALF;
const SAMS = ['sam.half-measure', 'sam.tin-whistle'];
const WATCH = () => {
  const seen = window.__kernels = [];
  const note = (x) => { try { const m = (typeof x === 'string' ? x : JSON.stringify(x))?.match(/MARK-[A-Z]+/g); if (m) seen.push(...m); } catch { /* not a kernel */ } };
  const AWN = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends AWN { constructor(c, name, o) { note(o && o.processorOptions); super(c, name, o); } };
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (m, ...rest) { note(m); return post.call(this, m, ...rest); };
  const add = Worklet.prototype.addModule;
  Worklet.prototype.addModule = function (url, ...rest) { note(String(url)); return add.call(this, url, ...rest); };
};
// what a browser had before this visit, put there once
const before = (song) => `if (!localStorage.getItem('test:before')) { localStorage.setItem('test:before', '1'); localStorage.setItem('overdub:project', ${JSON.stringify(JSON.stringify(song))}); }
(${WATCH})();`;
// Late Bus: a song with every kind of author, and two devices Sam wrote: an instrument on the Keys, and an effect that
// halves the level, alone on the Hook (no master chain, and the Hook well under the soft clip, so it measures as itself)
function lateBus() {
  const p = richSong();
  p.title = 'Late Bus';
  p.master.inserts = [];
  delete p.devices['you.half'];
  p.tracks.find((t) => t.id === 't_audio1').inserts = [];
  const keys = p.tracks.find((t) => t.name === 'Keys'), hook = p.tracks.find((t) => t.name === 'Hook');
  keys.instrument = { device: 'sam.tin-whistle', params: {} };
  keys.inserts = [];
  hook.gain = -6;
  hook.inserts = [{ id: 'fx_half01', device: 'sam.half-measure', on: true, params: {}, by: 'you' }];
  const dev = (id, name, kind, kernel) => { p.devices[id] = { id, name, kind, cat: 'utility', blurb: name, params: [], kernel, by: 'you', version: 1 }; };
  dev('sam.tin-whistle', 'Tin Whistle', 'instrument', MARK_INST);
  dev('sam.half-measure', 'Half Measure', 'effect', MARK_FX);
  return p;
}
const mine = (title, id, mark) => {
  const p = demoProject();
  p.title = title;
  p.tracks.find((t) => t.name === 'Hook').inserts = [{ id: 'fx_mine01', device: id, on: true, params: {}, by: 'you' }];
  p.devices[id] = { id, name: 'My Half', kind: 'effect', params: [], kernel: `/*MARK-${mark}*/${HALF}`, by: 'you', version: 1 };
  return p;
};

const Studio = await oneStudio();
const E = (page, fn, arg) => page.evaluate(fn, arg);
const saved = (page, key = 'overdub:project') => E(page, (k) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(k) || 'null'); }, key);   // (a page going away saves what's waiting)
const toast = (page, re) => page.waitForFunction((r) => [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).find((t) => new RegExp(r).test(t)), re.source, { timeout: 5000 }).then((h) => h.jsonValue(), () => '');
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
const songMenu = async (page, re) => { await page.click('.sm-btn'); await page.locator('.sm-i', { hasText: re }).click(); };
const trust = (page) => E(page, () => ({ held: (window.overdub.trust.held() || []).map((d) => d.id).sort().join(), reg: ['sam.tin-whistle', 'sam.half-measure'].map((id) => window.overdub.devices.getDevice(id)?.source || 'none').join(), ask: document.querySelector('.sh-held-text')?.textContent || '', sent: [...new Set(window.__kernels)].filter((m) => /INST|FX/.test(m)).join() }));
// what the song on screen sounds like: the Keys on a live note, and the Hook against itself with no effect on it
const probe = (page) => E(page, async () => {
  const app = window.overdub, M = await import('/app/src/audio/measure.js'), { renderProject } = await import('/app/src/engine/render.js');
  const p = app.store.get(), keys = p.tracks.find((t) => t.name === 'Keys').id, hook = p.tracks.find((t) => t.name === 'Hook').id;
  await app.engine.start(); await app.engine.settled();
  app.engine.liveNoteOn(keys, 64, 0.9);
  let peak = -200;
  for (let i = 0; i < 15 && peak < -60; i++) { await new Promise((r) => setTimeout(r, 30)); peak = Math.max(peak, app.engine.meters.tracks[keys]?.peak ?? -200); }
  app.engine.liveNoteOff(keys, 64);
  const dry = JSON.parse(JSON.stringify(p)); dry.tracks.find((t) => t.id === hook).inserts = [];
  const lufs = async (song) => M.measure(await renderProject(song, { from: 16, to: 20, tracks: [hook], tail: 0, assets: app.engine.assets })).lufs;
  return { peak: Math.round(peak), effect: +(await lufs(p) - await lufs(dry)).toFixed(2), kernels: [...new Set(window.__kernels)].filter((m) => /INST|FX/.test(m)).join() };
});

try {
  /* ================================================================ 1. the sender */
  const old = mine('Before', 'you.old', 'OLD');
  const A = await Studio.fresh('fast', { init: before(old) });
  const a = A.page;
  const mig = await E(a, () => ({ title: window.overdub.store.get().title, held: window.overdub.trust.held().length, reg: window.overdub.devices.getDevice('you.old')?.source, stored: JSON.parse(localStorage.getItem('overdub:trusted-kernels') || '{}').sha256 || [], coach: window.overdub.onboard.active || !!document.querySelector('.ob') }));
  T.ok(mig.title === 'Before' && !mig.held && mig.reg === 'project' && mig.stored.includes(sha(old.devices['you.old'].kernel)), `a browser from before the trusted set trusts the songs it kept, once: its own device plays, nothing asks (${mig.reg}, ${mig.stored.length} stored)`);

  await E(a, (song) => { window.overdub.store.load(song, { by: 'you' }); window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; }, lateBus());
  const sent = await E(a, () => JSON.parse(JSON.stringify(window.overdub.store.get())));
  await songMenu(a, 'Share a link');
  await a.waitForSelector('.sh-sheet');
  const asked = await until(a, () => /sh-name/.test(document.activeElement?.className)) && await E(a, () => !window.__copied.length && !document.querySelector('.sh-url')?.value);
  await a.fill('.sh-name', 'Sam');
  await a.click('.sh-copy');
  await until(a, () => window.__copied.length);
  const link = await E(a, () => window.__copied[0]);
  const from = (await S.decodeShare(link)).from?.name;
  T.ok(asked && /\/app\/#s=[A-Za-z0-9_-]+$/.test(link) && from === 'Sam', `the first Share asks whose name it carries before anything is copied, then copies the link signed with it (${link?.length} chars, signed ${from})`);
  await a.keyboard.press('Escape');
  const tool = await E(a, () => window.overdub.tools.run('share_link', {}, { by: 'claude' }));
  T.ok(/#s=/.test(tool?.url || '') && /audio clip/.test(tool.note), `an agent can make one, and says the recording stays behind ("${tool?.note}")`);
  const big = await E(a, async () => {
    const app = window.overdub;
    let s = 3;
    const notes = Array.from({ length: 9000 }, () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return `${30 + (s % 60)}@${(s % 5000) / 100}:${((s >>> 8) % 400) / 100 + 0.01}*${((s >>> 16) % 100) / 100}`; }).join(' ');
    app.store.dispatch([{ type: 'track.add', ref: 'b', track: { name: 'Huge' } }, { type: 'clip.add', track: '$b', clip: { start: 0, length: 64, notes } }], { by: 'you' });
    const r = await app.share.copy();
    app.store.undo();
    return r;
  });
  T.ok(!big.ok && /too big for a link/.test(await toast(a, /too big for a link.*Save the file/)), `a song too big for a link is refused, with the way out ("${big.error}")`);
  await a.keyboard.press('Escape');

  /* -------- crafted links, opened over the song on screen */
  const open = (hash) => E(a, (h) => window.overdub.share.open(h), hash);
  const leave = () => E(a, () => window.overdub.share.leave());
  {
    // a kernel under a built-in's id, signed as the house: the guest's own device, never the built-in
    const p = demoProject();
    p.devices['core.keys'] = { id: 'core.keys', name: 'Keys', kind: 'instrument', params: [], kernel: '({ create() { return { process() {} }; } })', by: 'overdub' };
    await open((await S.encodeShare(p, { from: { name: 'Mallory' } })).hash);
    const src = () => E(a, () => ['core.keys', 'guest.keys'].map((id) => window.overdub.devices.getDevice(id)?.source || 'none').join());
    const h = [await src(), await E(a, () => { const o = window.overdub; o.trust.play(['guest.keys']); return `${o.store.get().tracks.find((t) => t.name === 'Keys').instrument.device} ${o.devices.getDevice('guest.keys')?.by.split('-')[0]}`; }), await src()];
    await leave();
    h.push(await src());
    T.ok(same(h, ['builtin,none', 'guest.keys guest:mallory', 'builtin,project', 'builtin,none']), `a link's own core.keys is held, plays as the guest's when allowed, and goes with the link; the built-in stays the built-in (${h.join(' | ')})`);
  }
  {
    // text that is markup, colours that are addresses, a meter that froze the ruler
    const p = richSong(), beacons = [];
    a.on('request', (r) => { if (/\/beacon-/.test(r.url())) beacons.push(r.url()); });
    p.title = EVIL; p.tracks[0].name = EVIL; p.devices['you.half'].name = EVIL; p.devices['you.half'].blurb = EVIL;
    const url = (n) => `url("${Studio.base}/beacon-${n}.gif")`;
    for (const t of p.tracks) { t.color = url(t.id); for (const c of t.clips) c.color = url(c.id); }
    for (const s of p.sections) s.color = url('section');
    p.meter = [4, 2 ** 40];
    await open(await linkOf(S.shareable(p).song));
    const x = await E(a, async () => {
      const o = window.overdub, { h, rawHtml } = await import('/app/src/ui/dom.js');
      for (const tab of ['mixer', 'browser']) o.ui.show(tab);
      o.browser.search('you.half');
      o.ui.select({ track: o.store.get().tracks[0].id });
      for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
      const bad = '<img src=x onerror="window.__pwned=1">', dom = [h('b', { html: bad }).innerHTML, h('span', { onmouseover: 'window.__pwned=1' }).getAttribute('onmouseover'), h('p', { innerHTML: [bad] }).innerHTML, h('a', { href: ' java\tscript:window.__pwned=1' }).getAttribute('href'), h('i', { html: rawHtml('<u>ok</u>') }).innerHTML];
      return { pwned: window.__pwned || 0, imgs: document.querySelectorAll('img[onerror]').length, title: document.querySelector('.sh-title')?.textContent, rows: document.querySelectorAll('.br-row[data-device="you.half"]').length, meter: o.store.get().meter.join('/'), colors: o.store.get().tracks.every((t) => /^var\(--c-\d\)$/.test(t.color)), dom: dom.map((v) => v ?? '').join('|') };
    });
    T.ok(!x.pwned && !x.imgs && x.title === 'Untitled' && x.rows === 1 && x.dom === '||||<u>ok</u>', `a link whose text is markup draws it as text and runs nothing; only rawHtml() writes markup (${JSON.stringify(x)})`);
    T.ok(!beacons.length && x.colors && x.meter === '4/4', `its colours, which were addresses, fetch nothing (${beacons.length} requests), and its 4/2^40 meter opens in ${x.meter}`);
    await leave();
  }
  {
    await open(await linkOf({ title: 'Odd', tracks: [null, { clips: [null], inserts: 5 }], sections: {} }));
    const odd = await E(a, () => `${window.overdub.store.get().title} ${window.overdub.store.get().tracks.length}`);
    await leave();
    await E(a, () => { location.hash = '#s=AAAA'; });
    const why = await toast(a, /didn’t come through whole/);
    T.ok(odd === 'Odd 1' && why && await E(a, () => window.overdub.store.get().title === 'Late Bus'), `a wrong-shaped song opens as far as it goes (${odd}); a cut-off link says so, and the song you had stays`);
    await open((await spinCycle()).sentBack);
    const via = await E(a, () => ({ text: document.querySelector('.sh-held-text')?.textContent || '', by: [...document.querySelectorAll('.sh-held .by')].map((b) => b.textContent).join() }));
    T.ok(/an instrument Sam wrote, via Jo’s link: Tape Organ\./.test(via.text) && /if you trust Jo: /.test(via.text) && via.by === 'Sam,Jo,Jo', `a device that came through someone else's link names both, and asks about the one who sent it ("${via.text.slice(0, 70)}…")`);
    await leave();
  }

  /* -------- a song file asks the same way */
  await E(a, (t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], 'late-bus.overdub.json', { type: 'application/json' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, JSON.stringify({ ...lateBus(), title: 'From a file' }));
  await until(a, () => window.overdub.store.get().title === 'From a file' && document.querySelector('.sh-ask .sh-held-text'));
  const file = await trust(a);
  T.ok(file.held === SAMS.join() && file.reg === 'none,none' && !file.sent && /^This file brings 2 devices: Tin Whistle and Half Measure\. .*if you trust whoever gave you the file/.test(file.ask), `a song file dropped on the studio holds its devices and asks, naming no author it can't know (${JSON.stringify(file)})`);

  /* -------- "Take one", the coach: each step moves on the real action */
  const step = async (want) => (await until(a, (s) => window.overdub.onboard.step === s, want) ? want : 'stuck at ' + await E(a, () => window.overdub.onboard.step));
  await E(a, () => window.overdub.exporter.openDemo());
  const auto = await E(a, () => window.overdub.onboard.start());
  const steps = [await E(a, () => { window.overdub.agent.useMock(true); window.overdub.onboard.start({ force: true, restart: true }); return window.overdub.onboard.step; })];
  await E(a, async () => { await window.overdub.engine.start(); window.overdub.engine.play(0); });
  steps.push(await step('take'));
  await E(a, () => { window.overdub.engine.stop(); window.overdub.input.capture.add({ src: 'hum', kind: 'notes', notes: [{ p: 69, t: 0, d: 1, v: 0.8 }, { p: 72, t: 1, d: 1, v: 0.8 }, { p: 76, t: 2, d: 0.5, v: 0.8 }, { p: 74, t: 2.5, d: 1.5, v: 0.8 }], tempo: 92 }); });
  steps.push(await step('keep'));
  await E(a, () => { const c = window.overdub.input.capture; c.keep(c.latest().id, { newTrack: { device: 'core.keys' } }); });
  steps.push(await step('ask'));
  await a.click('.ob .ew-btn-agent');
  steps.push(await step('pick'));
  await E(a, () => { const t = window.overdub.tools, r = [...t.requests.values()].find((x) => x.status === 'pending'); t.answer(r.id, r.cards.find((c) => !c.original).index); });
  steps.push(await step('done'));
  const coach = await E(a, () => { const o = window.overdub, t = o.onboard.take; return { by: [...new Set(o.store.clip(t.track, t.clip).notes.map((n) => n.by))].sort().join(), state: o.onboard.state?.state }; });
  await a.click('.ob .ew-btn-primary');
  T.ok(!mig.coach && auto === false && steps.join() === 'listen,take,keep,ask,pick,done' && coach.by === 'claude,you' && coach.state === 'done' && await until(a, () => !window.overdub.onboard.active), `the coach never starts itself under automation; forced, play, a hum, Keep, an ask and a pick each move it on, and take one has both of you on it (${steps}; ${coach.by})`);
  const bugsA = pageErrors(A.errors);
  T.ok(!bugsA.length, 'no page errors (sender)' + bugsA.slice(0, 3).map((e) => ' | ' + e).join(''));
  await A.close();

  /* ================================================================ 2. the listener */
  // (their own song is saved here, and their trusted set has begun)
  const B = await Studio.fresh('', { init: before(mine('MY OWN SONG', 'you.mine', 'MINE')), hash: link.slice(link.indexOf('#')) });
  const b = B.page;
  await b.waitForSelector('.sh-banner');
  const st = await E(b, () => ({ listening: window.overdub.share.listening, banner: document.querySelector('.sh-banner').textContent, who: [...document.querySelectorAll('.sh-banner .sh-who')].map((e) => `${e.textContent} ${/k-(\w+)/.exec(e.className)?.[1]}`), song: JSON.parse(JSON.stringify(window.overdub.store.get())), renamed: window.overdub.share.incoming.devices?.renamed || {} }));
  T.ok(st.listening && /Listening to Late Bus — by /.test(st.banner) && /1 audio clip stayed with the sender/.test(st.banner) && ['Sam human', 'Claude agent', 'cursor agent'].every((w) => st.who.includes(w)), `the banner says what's playing, who played (${st.who}) and that a recording stayed behind`);
  // Claude's devices came in under guest ids: those put back, the song is the sender's to the note
  const back = Object.fromEntries(Object.entries(st.renamed).map(([k, v]) => [v, k]));
  const got = JSON.parse(JSON.stringify(st.song, (k, v) => ((k === 'device' || k === 'id') && back[v] ? back[v] : k === 'claimedBy' || k === 'via' ? undefined : v)));
  got.devices = Object.fromEntries(Object.entries(got.devices).map(([k, v]) => [back[k] || k, v]));
  const ex = S.shareable(sent).song, sa = signatures(ex), sb = signatures(got);
  T.ok(['tracks', 'devices', 'sections', 'master', 'tempo'].every((k) => same(stripBy(got[k]), stripBy(ex[k]))) && Object.keys(sa).every((k) => (sa[k] === 'you' ? /^guest:sam-/.test(sb[k]) : sa[k] === sb[k])),
    `every note, device, section and the mix arrived exactly, and every signature: the sender's as their guest, agents' and the house's as they were (${Object.keys(sa).length} signed things)`);
  const t0 = await trust(b), p0 = await probe(b);
  T.ok(t0.held === SAMS.join() && t0.reg === 'none,none' && !p0.kernels && p0.peak < -90 && Math.abs(p0.effect) < 0.05, `Sam's two devices are held: not registered, the instrument silent (${p0.peak} dBFS), the effect passing sound untouched (${p0.effect} dB), and none of their code on the audio thread (${p0.kernels || 'none'})`);
  T.ok(/^This song brings 2 devices Sam wrote: Tin Whistle and Half Measure\. They’re off now: .*Each is a small program that runs on this computer\. Play them if you trust Sam: that code then runs from now on, in this browser, in any song\.$/.test(t0.ask) && await E(b, () => [...document.querySelectorAll('.sh-banner .ew-btn-primary')].map((x) => x.textContent.trim()).join()) === 'Play them', `the ask says what they are, that they're off, and what Play them does, before the click ("${t0.ask.slice(0, 80)}…")`);
  // a phone: the ask and the timeline both in view
  await b.setViewportSize({ width: 390, height: 664 });
  const phone = await E(b, async () => { document.querySelector('.ar-welcome-x')?.click(); window.overdub.ui.setOpen('bottom', false); for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r)); const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const lanes = r('.ar-lanewrap'), sheet = r('.ew-region-bottom'); return { lanes: Math.round(Math.min(lanes.bottom, sheet?.top || innerHeight, innerHeight) - Math.max(lanes.top, r('.sh-banner').bottom)), wide: document.documentElement.scrollWidth, off: r('.sh-off')?.right }; });
  T.ok(phone.lanes >= 40 && phone.wide <= 390 && phone.off <= 390, `on a phone the ask fits and leaves the timeline in view (${JSON.stringify(phone)})`);
  await b.setViewportSize({ width: 1440, height: 900 });

  // an edit while listening is never saved over your own song
  await E(b, () => window.overdub.store.dispatch({ type: 'project.set', patch: { tempo: 101 } }, { by: 'you' }));
  const during = await saved(b);
  T.ok(during.title === 'MY OWN SONG' && /Not saved/.test(await E(b, () => document.querySelector('.sh-b-fine')?.textContent || '')), `an edit while listening leaves your saved song alone, and the banner says it isn't saved ("${during.title}")`);

  // Keep them off, then Make it yours: they stay off, and the song asks again when it's next opened
  await b.click('.sh-off');
  const kept = await trust(b);
  await b.click('.sh-fork');
  const forked = await toast(b, /is yours/);
  const fk = await saved(b);
  const now = await E(b, () => ({ listening: window.overdub.share.listening, banner: !!document.querySelector('.sh-banner'), hash: location.hash, origin: window.overdub.exporter.provenance().origin }));
  T.ok(kept.held === SAMS.join() && !/Play them if/.test(kept.ask) && !kept.sent, `Keep them off keeps them held, and stops asking (${kept.held})`);
  T.ok(!now.listening && !now.banner && !now.hash && fk.title === 'Late Bus' && fk.tempo === 101 && fk.devices['sam.tin-whistle'] && fk.meta.forkedFrom?.title === 'Late Bus' && fk.meta.forkedFrom.authors.some((x) => x.name === 'Sam' && x.kind === 'human') && /Forked from “Late Bus”/.test(now.origin || ''),
    `Make it yours: it's the saved song, your edit in it, and it says where it came from ("${now.origin}")`);
  await b.reload();
  await ready(b);
  const re = await E(b, () => { const o = window.overdub, r = o.store.dispatch({ type: 'notes.add', track: 't_mine01', clip: 'c_mine01', notes: 'E5@3:1' }); return { title: o.store.get().title, ok: r.ok, by: o.store.clip('t_mine01', 'c_mine01').notes.map((n) => o.store.author(n.by).name).join() }; });
  const t1 = await trust(b);
  T.ok(re.title === 'Late Bus' && re.by === 'Sam,Sam,Claude,You' && t1.held === SAMS.join() && !t1.sent && /^This song brings 2 devices Sam wrote/.test(t1.ask), `after a reload it's your song: its parts keep their names, your next note is yours (${re.by}), and its devices are still off, and ask (${t1.held})`);

  // Play them: they sound at once, with no reload, and this browser never asks about that code again
  await b.click('.sh-play');
  await until(b, () => !window.overdub.trust.held().length);
  const p1 = await probe(b), t2 = await trust(b);
  T.ok(!t2.held && t2.reg === 'project,project' && p1.peak > -60 && Math.abs(p1.effect + 6.02) < 0.5 && /FX/.test(p1.kernels) && /INST/.test(p1.kernels), `Play them plays them: the instrument sounds (${p1.peak} dBFS), the effect halves the level (${p1.effect} dB), their code is on the audio thread (${p1.kernels})`);
  const again = await E(b, async (h) => { await window.overdub.share.open(h); const r = { held: window.overdub.trust.held().length, ask: !!document.querySelector('.sh-held'), stored: JSON.parse(localStorage.getItem('overdub:trusted-kernels')).sha256 }; window.overdub.share.leave(); return r; }, link.slice(link.indexOf('#')));
  T.ok(!again.held && !again.ask && [MARK_INST, MARK_FX].every((k) => again.stored.includes(sha(k))), 'the same link again asks nothing: that code is trusted here, by its SHA-256');

  // and the song you had before the link is still in the Song menu
  await songMenu(b, 'Back to “MY OWN SONG”');
  T.ok(/MY OWN SONG/.test(forked) && await until(b, () => window.overdub.store.get().title === 'MY OWN SONG') && (await saved(b)).title === 'MY OWN SONG', `your own song survived it all: the Song menu brings it back ("${forked.slice(0, 80)}…")`);

  // New song while listening to a link: what goes into Recent songs is yours, not theirs, and a reload opens the new one
  const theirs = await E(b, async (h) => { await window.overdub.share.open(h); return window.overdub.share.listening && window.overdub.store.get().title; }, link.slice(link.indexOf('#')));
  await b.click('.sm-btn');
  await b.click('.sm-new');
  await b.click('.sm-confirm .ew-btn-primary');
  const blank = await until(b, () => window.overdub.store.get().title === 'Untitled' && !window.overdub.share.listening);
  const put = await saved(b), recent = await E(b, () => window.overdub.exporter.recent().map((r) => r.title));
  T.ok(blank && theirs === 'Late Bus' && put.title === 'Untitled' && recent[0] === 'MY OWN SONG' && recent.filter((t) => t === 'Late Bus').length < 2, `New song while listening to a link puts your own song in Recent songs, not theirs (your Late Bus from before is there too: ${recent.join(', ') || 'none'})`);
  const bugsB = pageErrors(B.errors);
  T.ok(!bugsB.length, 'no page errors (listener)' + bugsB.slice(0, 3).map((e) => ' | ' + e).join(''));
} catch (e) {
  T.ok(false, 'share test threw: ' + (e && e.stack || e));
} finally {
  await Studio.close();
}
T.done();
