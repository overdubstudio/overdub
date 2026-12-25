// Songs travel, and a first visit becomes a first take [share]:
//   1. (core/share.js in Node, with hostile and wrong-shaped links, is test/unit/share-link.test.js:) encode -> link -> decode -> listen -> fork keeps notes, authors and the kernels written
//      in the song exactly (the sender's own parts re-signed to a guest, everything else untouched); audio clips are
//      left out and counted; a song too big for a link is refused with a clear message; a cut-off link fails cleanly.
//   2. In the page: Share in the Song menu, the link opened in a fresh browser (the banner, nothing autosaved while
//      listening), Make it yours (meta.forkedFrom, History and the attribution log name the origin, an agent's part
//      stays cool, your next edit is yours), a too-big song refused, your own link opening as yours.
//   3. Code in a song is asked about before it runs (devices/trust.js): a link's or a file's devices this browser
//      doesn't trust are held (not registered, silent or bypassed, none of their code on the audio thread) and the
//      banner asks; Keep them off keeps them held (and the song asks again next time), Make it yours keeps what was
//      decided, Play them plays them with no reload and the same link doesn't ask again; the first run of this version
//      trusts the songs this browser kept, once, and the links it made before then. (The trusted set in Node, SHA-256,
//      the once-only migration and heldIn, is test/unit/trust-set.test.js.)
//   4. "Take one", the coach: off under webdriver unless forced; each step advances on the real action (the
//      transport, the capture log, Keep, the demo agent's cards, a pick), skip and close remembered.
//   5. Playing together live (ui/live.js): two browsers in one song from a link, edits both ways, the guest's code held
//      on the host's side, the host's reload picked up, and the guest's own song untouched. (Who wins when edits cross,
//      over a bad connection, is test/unit/live.test.js.)
//   node tools/share-test.js      (screenshots: tools/.out/share-*.png)
import crypto from 'node:crypto';
import { open, tally } from './pw.js';
import * as S from '../app/src/core/share.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import { demoProject } from '../app/src/core/demo.js';
import { richSong, signatures, stripBy, same, linkOf, EVIL, spinCycle } from '../test/unit/_share-fixtures.js';

const T = tally('share');
const realErrors = (errs) => errs.filter((e) => !/Failed to load resource|favicon|fonts\.g|net::ERR|AudioContext/.test(e));
const ready = (page) => page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
const { sentBack } = await spinCycle();   // Sam's song, made Jo's and sent back (the ask reads it in a browser, section 3)


/* ================================================================ 2. share, listen, make it yours (in the page) */
// Each block below is a studio of its own (its own server and browser), so they run in four lanes at once, one after
// another in a lane; the lines are held and said in the file's order at the end. The first block makes the link (and
// the song it came from) that the listener's, the phone's and your song's blocks open: they wait for it.
const said = [], blocks = [];
const block = (fn) => { const h = { lines: [], ok(c, m) { this.lines.push([!!c, m]); return !!c; } }; said.push(h); blocks.push({ fn, h }); };
const LANES = [[0, 1, 12, 13], [7], [3, 4, 5, 8, 9, 2], [10, 11, 6, 14]], NEEDS_LINK = [2, 6];
said.push('share links in the studio');
let link = null, sent = null;
block(async (T) => {
  const { page, errors, close, shot } = await open('/app/', { query: 'demo' });
  await ready(page);
  await page.waitForTimeout(300);
  T.ok(!(await page.$('.ob')) && (await page.evaluate(() => window.overdub.onboard && !window.overdub.onboard.active)), 'under webdriver the coach stays out of the way');
  // put the rich song in this studio (the sender), as if it was theirs
  await page.evaluate((song) => window.overdub.store.load(song, { by: 'you' }), richSong());
  sent = await page.evaluate(() => JSON.parse(JSON.stringify(window.overdub.store.get())));
  // the Song menu has Share
  await page.click('.sm-btn');
  const items = await page.$$eval('.sm-i b', (els) => els.map((e) => e.textContent));
  T.ok(items.includes('Share a link'), 'the Song menu has "Share a link"');
  const sub = await page.$$eval('.sm-i', (els) => els.map((e) => e.textContent).find((t) => /Share a link/.test(t)) || '');
  T.ok(/not its audio clips/.test(sub), 'and says audio clips don\'t travel');
  await page.evaluate(() => { window.__copied = null; window.__copies = []; try { navigator.clipboard.writeText = async (t) => { window.__copied = t; window.__copies.push(t); }; } catch { /* ok */ } });
  await page.$$eval('.sm-i', (els) => els.find((e) => /Share a link/.test(e.textContent)).click());
  await page.waitForSelector('.sh-sheet', { timeout: 5000 });
  await page.waitForTimeout(200);
  // the first Share in a browser asks whose name the link carries before anything is copied (a link went out signed
  // "Guest" before the name could be typed: FRESH-EYES round 5)
  const asked = await page.evaluate(() => ({ url: document.querySelector('.sh-url')?.value, copied: window.__copied, focus: document.activeElement?.className || '', text: document.querySelector('.sh-sheet')?.textContent || '' }));
  T.ok(!asked.copied && !asked.url && /sh-name/.test(asked.focus) && /Sign it first/.test(asked.text), `the first Share asks for the name first: nothing copied yet, the name field has focus ("${(asked.text.match(/Sign it first[^.]*\./) || [''])[0]}"; copied: ${asked.copied ? 'a link signed ' + JSON.stringify((await S.decodeShare(asked.copied)).from?.name ?? null) : 'nothing'})`);
  // typed (no change event: the field is read when Copy link is pressed), then Copy link
  await page.fill('.sh-name', 'Sam');
  await page.click('.sh-copy').catch(() => {});
  await page.waitForTimeout(400);
  const sheet = await page.evaluate(() => ({ url: document.querySelector('.sh-url')?.value, text: document.querySelector('.sh-sheet')?.textContent, copied: window.__copied, toast: [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | ') }));
  link = sheet.url;
  const signedSam = link ? (await S.decodeShare(link)).from?.name : null;
  T.ok(link && /\/app\/#s=[A-Za-z0-9_-]+$/.test(link) && sheet.copied === link && signedSam === 'Sam', `Copy link copies the link signed with the name typed (${(link || '').length} chars, signed ${JSON.stringify(signedSam)})`);
  T.ok(/Link copied/.test(sheet.toast) && /signed as Sam/.test(sheet.toast) && /1 recording stays in this browser/.test(sheet.text) && /Sign it as/.test(sheet.text), 'it says it\'s copied and signed as Sam, that the recording stays here, and the name stays in the sheet');
  await shot('share-sheet');
  // the next Share copies at once, signed with the name kept; and the sheet's Copy link copies the link signed with
  // whatever the field says now, typed or not (it copied the old link before)
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__copied = null; });
  await page.click('.sm-btn');
  await page.$$eval('.sm-i', (els) => els.find((e) => /Share a link/.test(e.textContent)).click());
  await page.waitForSelector('.sh-sheet', { timeout: 5000 });
  await page.waitForTimeout(300);
  const again = await page.evaluate(() => window.__copied);
  await page.fill('.sh-name', 'Sam Rivers');
  await page.click('.sh-copy').catch(() => {});
  await page.waitForTimeout(400);
  const retyped = await page.evaluate(() => ({ copied: window.__copied, field: document.querySelector('.sh-url')?.value }));
  const names = [again ? (await S.decodeShare(again)).from?.name : null, retyped.copied ? (await S.decodeShare(retyped.copied)).from?.name : null];
  T.ok(names[0] === 'Sam' && names[1] === 'Sam Rivers' && retyped.copied === retyped.field, `the next Share copies at once, signed with the name kept (${JSON.stringify(names[0])}); the name changed in the field and Copy link: signed ${JSON.stringify(names[1])}`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.overdub.share.name = 'Sam'; });
  const tool = await page.evaluate(() => window.overdub.tools.run('share_link', {}, { by: 'claude' }));
  T.ok(tool && tool.url && /#s=/.test(tool.url) && /audio clip/.test(tool.note), `the agent can make one too: share_link -> ${tool?.size}, "${tool?.note}"`);

  // your own link, opened here: your parts stay yours
  const ownOpen = await page.evaluate(async (u) => { const app = window.overdub; await app.share.open(u); const t = app.store.get().tracks.find((x) => x.id === 't_mine01'); const r = { listening: app.share.listening, by: t?.clips[0].notes.map((n) => n.by), banner: !!document.querySelector('.sh-banner') }; app.share.leave(); return r; }, link);
  T.ok(ownOpen.listening && ownOpen.banner && same(ownOpen.by, ['you', 'you', 'claude']), 'your own link opens as yours (same browser)');

  // a link that carries devices['core.keys'] (signed as the house): it plays as the guest's own device, never as the
  // built-in, and after leaving the link the built-in is the built-in for every song
  {
    const evil = demoProject();
    evil.title = 'Hijack';
    evil.devices['core.keys'] = { id: 'core.keys', name: 'Keys', kind: 'instrument', params: [], kernel: '({ create() { return { process() {} }; } })', by: 'overdub' };
    const e = await S.encodeShare(evil, { from: { name: 'Mallory' } });
    const hj = await page.evaluate(async (h) => {
      const app = window.overdub;
      await app.share.open(h);
      // (Mallory's kernel is held until the listener plays it: played, it registers as the guest's, never as core.keys)
      const held = app.devices.heldDevice?.('guest.keys') || null;
      app.trust?.play?.(['guest.keys']);
      const during = { core: app.devices.getDevice('core.keys')?.source, guest: app.devices.getDevice('guest.keys')?.source, by: app.devices.getDevice('guest.keys')?.by, keys: app.store.get().tracks.find((t) => t.name === 'Keys')?.instrument.device, held: held && held.by };
      app.share.leave();
      await new Promise((r) => setTimeout(r, 150));
      return { during, core: app.devices.getDevice('core.keys')?.source, guest: app.devices.getDevice('guest.keys')?.source || null, title: app.store.get().title };
    }, e.hash);
    T.ok(hj.during.core === 'builtin' && /^guest:mallory/.test(hj.during.held || '') && hj.during.guest === 'project' && /^guest:mallory/.test(hj.during.by || '') && hj.during.keys === 'guest.keys', `a link's core.keys comes in held as ${hj.during.keys}, signed ${hj.during.held}, and plays as that once played; core.keys stays the built-in`);
    T.ok(hj.title === 'Shared Reel' && hj.core === 'builtin' && hj.guest === null, 'after Back to my song, core.keys is the built-in and the link\'s device is gone');
  }

  // a link with a meter of 4/2^40 (a bar 1e-11 beats long froze the ruler): it opens in 4/4 and the studio keeps drawing
  {
    const odd = demoProject();
    odd.meter = [4, 2 ** 40];
    odd.tempo = 0.0001;
    const e = await S.encodeShare(odd, { from: { name: 'Mallory' } });
    const mt = await Promise.race([
      page.evaluate(async (h) => {
        const app = window.overdub;
        await app.share.open(h);
        const p = app.store.get();
        const r = { meter: p.meter.join('/'), tempo: p.tempo, framed: await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(true)))) };
        app.share.leave();
        return r;
      }, e.hash),
      new Promise((res) => setTimeout(() => res({ hung: true }), 8000)),
    ]);
    T.ok(!mt.hung && mt.meter === '4/4' && mt.tempo === 20 && mt.framed, `a link with a 4/2^40 meter opens in ${mt.meter} at ${mt.tempo} bpm, and the page keeps drawing${mt.hung ? ' (it hung)' : ''}`);
  }

  // a song too big for a link
  const tooBig = await page.evaluate(async () => {
    const app = window.overdub;
    let s = 3;
    const notes = Array.from({ length: 9000 }, (_, i) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return `${30 + (s % 60)}@${(s % 5000) / 100}:${((s >>> 8) % 400) / 100 + 0.01}*${((s >>> 16) % 100) / 100}`; }).join(' ');
    app.store.dispatch([{ type: 'track.add', ref: 'b', track: { name: 'Huge' } }, { type: 'clip.add', track: '$b', clip: { start: 0, length: 64, notes } }], { by: 'you' });
    const r = await app.share.copy();
    await new Promise((res) => setTimeout(res, 100));
    const out = { ok: r.ok, error: r.error, toast: [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | '), sheet: document.querySelector('.sh-sheet')?.textContent || '' };
    app.store.undo();
    return out;
  });
  T.ok(!tooBig.ok && /too big for a link/.test(tooBig.toast) && /Save the file/.test(tooBig.toast) && /Save the project file/.test(tooBig.sheet), `a too-big song is refused, with the way out: "${tooBig.error}"`);
  T.ok(realErrors(errors).length === 0, 'no page errors (sender)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // a different browser (its own server, so its own storage): open the link
  const hash = link.slice(link.indexOf('#'));
  const { page, errors, close, shot } = await open('/app/' + hash);
  await ready(page);
  await page.waitForSelector('.sh-banner', { timeout: 5000 });
  const st = await page.evaluate(() => {
    const app = window.overdub, p = app.store.get();
    const b = document.querySelector('.sh-banner');
    return { listening: app.share.listening, title: p.title, banner: b?.textContent, who: [...b.querySelectorAll('.sh-who')].map((e) => [e.textContent, e.className]), saved: localStorage.getItem('overdub:project'), song: JSON.parse(JSON.stringify(p)), hash: location.hash.slice(0, 3), renamed: app.share.incoming?.devices?.renamed || {} };
  });
  T.ok(st.listening && st.title === 'Shared Reel' && /Listening to Shared Reel — by /.test(st.banner) && /Make it yours/.test(st.banner), `the banner: "${(st.banner || '').replace(/\s+/g, ' ').slice(0, 120)}"`);
  T.ok(st.who.some(([n, c]) => n === 'Sam' && /k-human/.test(c)) && st.who.some(([n, c]) => n === 'Claude' && /k-agent/.test(c)) && st.who.some(([n, c]) => n === 'cursor' && /k-agent/.test(c)), 'it names who played: Sam warm, Claude and cursor cool');
  T.ok(/1 audio clip stayed with the sender/.test(st.banner), 'and says the audio clip stayed behind');
  // the welcome (a first visit) names whoever sent the song, not only Claude and you
  const wel = await page.evaluate(() => { const el = document.querySelector('.ar-welcome'); return el ? { h: el.querySelector('.ar-welcome-h')?.textContent || '', rows: [...el.querySelectorAll('.ar-credits li')].map((li) => [li.querySelector('.ar-cr-what')?.textContent || li.textContent, li.querySelector('.by')?.textContent || null, li.querySelector('.by')?.className || '']) } : null; });
  T.ok(wel && /This is Shared Reel/.test(wel.h) && wel.rows.some(([, by, c]) => by === 'Sam' && /by-human/.test(c)), `the welcome card names the sender: ${wel ? wel.rows.map(([w, by]) => `${w.trim()} … ${by || '(the house)'}`).join('; ') : 'no card'}`);
  // the key beside "Listening to …" plays the song and stops it (it was a round ▶ that did nothing)
  const key = async () => { await page.click('.sh-b-play').catch(() => {}); await page.waitForTimeout(500); return page.evaluate(() => ({ playing: !!window.overdub.engine.playing, label: document.querySelector('.sh-b-play')?.getAttribute('aria-label') || '' })); };
  const k1 = await key(), k2 = await key();
  T.ok(k1.playing && /^Stop/.test(k1.label) && !k2.playing && /^Play/.test(k2.label), `the play key beside "Listening to" plays the song (${k1.playing}, "${k1.label}") and stops it (${k2.playing}, "${k2.label}")`);
  const ex = S.shareable(sent).song;
  // Claude's devices came in under guest ids: put those back to compare
  const back = Object.fromEntries(Object.entries(st.renamed).map(([k, v]) => [v, k]));
  const unmove = (x) => JSON.parse(JSON.stringify(x, (k, v) => ((k === 'device' || k === 'id') && typeof v === 'string' && back[v] ? back[v] : v)));
  const got = { ...unmove(st.song), devices: Object.fromEntries(Object.entries(unmove(st.song.devices)).map(([k, v]) => [back[k] || k, v])) };
  const sa = signatures(ex), sb = signatures(got);
  const noClaim = (p) => JSON.parse(JSON.stringify(p, (k, v) => (k === 'claimedBy' || k === 'via' ? undefined : v)));
  T.ok(Object.keys(st.renamed).length >= 3 && Object.values(st.renamed).every((v) => v.startsWith('guest.')), `Claude's devices in the link come in under guest ids (${Object.values(st.renamed).join(', ')})`);
  T.ok(same(stripBy(got.tracks), stripBy(ex.tracks)) && same(noClaim(stripBy(got.devices)), stripBy(ex.devices)) && same(st.song.sections, ex.sections) && same(stripBy(got.master), stripBy(ex.master)), 'every note, device (kernel source included), section and the mix arrived exactly');
  T.ok(Object.keys(sa).every((k) => (sa[k] === 'you' ? /^guest:sam-/.test(sb[k]) : sa[k] === sb[k])), 'every signature arrived: agents\' (devices included) and the house\'s exactly, the sender\'s as their guest id');
  T.ok(/Overdub \d+%/.test(st.banner) && /Sam \d+%/.test(st.banner) && /Claude \d+%/.test(st.banner), `the banner names who played in proportion: "${(st.banner || '').match(/— by [^\n]*?%(?=[^%]*Make it yours)/)?.[0] || st.banner}"`);
  T.ok(st.saved == null, 'nothing is saved while listening');
  // the kernel Sam wrote in the song is held here (asked about under the banner); Claude's three are Night Shift's own
  // code, so they play. Played, Sam's registers like any project device
  const half = await page.evaluate(async () => {
    const app = window.overdub;
    const before = { held: (app.trust?.held?.() || []).map((d) => d.id), reg: app.devices.getDevice('you.half')?.source || null, claude: ['guest.night-bus', 'guest.firefly', 'guest.tidal-cathedral'].map((id) => app.devices.getDevice(id)?.source || null) };
    document.querySelector('.sh-play')?.click();
    await new Promise((r) => setTimeout(r, 200));
    return { before, after: app.devices.getDevice('you.half')?.source || null };
  });
  T.ok(same(half.before.held, ['you.half']) && half.before.reg === null && half.before.claude.every((s) => s === 'project') && half.after === 'project',
    `the song's own device waits for the listener (held: ${half.before.held.join(', ') || 'none'}), Claude's three (Night Shift's own code) play, and Play it registers Sam's here (${half.after})`);
  // the agent's notes are cool here too
  const cool = await page.evaluate(() => { const app = window.overdub, t = app.store.track('t_mine01'); return t.clips[0].notes.map((n) => [n.by, app.store.author(n.by).kind]); });
  T.ok(cool[2][0] === 'claude' && cool[2][1] === 'agent' && cool[0][1] === 'human' && /^guest:/.test(cool[0][0]), `authors resolve in this studio: ${cool.map((c) => c.join('=')).join(', ')}`);
  await shot('share-banner');

  // an edit while listening: still not saved, and the banner says so
  await page.evaluate(() => window.overdub.store.dispatch({ type: 'project.set', patch: { tempo: 101 } }, { by: 'you' }));
  await page.waitForTimeout(800);
  const mid = await page.evaluate(() => ({ saved: localStorage.getItem('overdub:project'), fine: document.querySelector('.sh-b-fine')?.textContent }));
  T.ok(mid.saved == null && /Not saved/.test(mid.fine || ''), `an edit while listening isn't saved, and the banner says so ("${mid.fine}")`);

  // Make it yours
  await page.click('.sh-fork');
  await page.waitForTimeout(700);
  const fk = await page.evaluate(() => {
    const app = window.overdub, p = app.store.get();
    const saved = JSON.parse(localStorage.getItem('overdub:project') || 'null');
    return { listening: app.share.listening, banner: !!document.querySelector('.sh-banner'), hash: location.hash, ff: p.meta.forkedFrom, savedFF: saved?.meta?.forkedFrom, tempo: p.tempo, toast: [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | '), prov: app.exporter.provenance() };
  });
  T.ok(!fk.listening && !fk.banner && fk.hash === '' && fk.tempo === 101, 'Make it yours: the banner goes, the link leaves the address bar, your edit stays');
  T.ok(fk.ff && fk.ff.title === 'Shared Reel' && fk.ff.at && fk.ff.authors.some((a) => a.name === 'Sam' && a.kind === 'human') && fk.ff.authors.some((a) => a.id === 'claude' && a.kind === 'agent') && same(fk.ff, fk.savedFF), `meta.forkedFrom is in the saved song: ${S.namesLine(fk.ff?.authors || [])}`);
  T.ok(/is yours/.test(fk.toast) && /signed by you/.test(fk.toast), `it says what happened: "${fk.toast.split(' | ').find((t) => /is yours/.test(t))}"`);
  T.ok(fk.prov.song.forkedFrom?.title === 'Shared Reel' && /Forked from “Shared Reel”/.test(fk.prov.origin || ''), 'the attribution log names the fork\'s origin');
  // History says so too
  await page.evaluate(() => window.overdub.ui.show('history'));
  await page.waitForTimeout(300);
  const hist = await page.evaluate(() => document.querySelector('.hi-fork')?.textContent || '');
  T.ok(/Forked from “Shared Reel” by Sam/.test(hist), `the History tab: "${hist}"`);
  await shot('share-history');
  // after the fork: the agent's part is still the agent's; your next edit is yours
  const after = await page.evaluate(() => {
    const app = window.overdub;
    const r = app.store.dispatch({ type: 'notes.add', track: 't_mine01', clip: 'c_mine01', notes: 'E5@3:1' });
    const c = app.store.clip('t_mine01', 'c_mine01');
    return { ok: r.ok, by: c.notes.map((n) => n.by), agent: app.store.isAgent('claude'), device: app.store.get().devices['you.half'].by };
  });
  T.ok(after.ok && after.by.includes('claude') && after.agent && after.by[after.by.length - 1] === 'you' && /^guest:/.test(after.device), `after the fork: ${after.by.join(', ')} (the agent's note stays cool, the new one is yours)`);
  // reload: the fork is the song now
  await page.reload();
  await ready(page);
  const re = await page.evaluate(() => ({ title: window.overdub.store.get().title, ff: !!window.overdub.store.get().meta.forkedFrom, listening: !!window.overdub.share?.listening, guest: window.overdub.store.author(window.overdub.store.get().tracks.find((t) => t.id === 't_mine01').clips[0].notes[0].by) }));
  T.ok(re.title === 'Shared Reel' && re.ff && !re.listening && re.guest.name === 'Sam' && re.guest.kind === 'human', 'after a reload the fork is your song, and the guest still has their name');
  T.ok(realErrors(errors).length === 0, 'no page errors (listener)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // a phone: the banner wraps, nothing scrolls sideways
  const hash = link.slice(link.indexOf('#'));
  const { page, errors, close, shot } = await open('/app/' + hash, { width: 390, height: 844 });
  await ready(page);
  await page.waitForSelector('.sh-banner', { timeout: 5000 });
  // (the link brings Sam's device: the ask sits under the banner until it's answered)
  const m = await page.evaluate(() => {
    const f = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { right: r.right, h: r.height, w: r.width, top: r.top, bottom: r.bottom } : null; };
    return { w: document.documentElement.scrollWidth, banner: f('.sh-banner'), fork: f('.sh-fork'), play: f('.sh-play'), off: f('.sh-off'), top: f('.ew-top'), welcome: f('.ar-welcome:not(.out)') };
  });
  T.ok(m.w <= 390 && m.fork?.right <= 390 && m.play && m.off && m.off.right <= 390 && m.play.h >= 30 && m.banner.h < 300, `390 px: the banner and the ask fit (${Math.round(m.banner?.h)} px tall with the ask, no sideways scroll, Play it and Keep it off ${Math.round(m.play?.h || 0)} px tall)`);
  T.ok(m.banner.top >= m.top.bottom - 1 && (!m.welcome || m.welcome.top >= m.banner.bottom - 1), `390 px: the banner sits under the whole top bar (${Math.round(m.top.bottom)} px) and the welcome card under the banner (${m.welcome ? Math.round(m.welcome.top) + ' px' : 'none'}), so neither covers the ask`);
  await shot('share-banner-390-ask');
  await page.click('.sh-off').catch(() => {});
  await page.waitForTimeout(200);
  const m2 = await page.evaluate(() => { const b = document.querySelector('.sh-banner').getBoundingClientRect(), f = document.querySelector('.sh-fork').getBoundingClientRect(); return { w: document.documentElement.scrollWidth, bw: b.width, fr: f.right, h: b.height }; });
  T.ok(m2.w <= 390 && m2.fr <= 390 && m2.h < 160, `390 px: kept off, the banner fits (${Math.round(m2.h)} px tall, no sideways scroll)`);
  await shot('share-banner-390');
  // opening another song while listening (the Song menu's demo): that one is yours, so the banner goes
  const sw = await page.evaluate(async () => { await window.overdub.exporter.openDemo(); await new Promise((r) => setTimeout(r, 700)); return { listening: window.overdub.share.listening, banner: !!document.querySelector('.sh-banner'), saved: JSON.parse(localStorage.getItem('overdub:project') || 'null')?.title }; });
  T.ok(!sw.listening && !sw.banner && sw.saved === 'Night Shift', 'opening another song while listening ends the listening (and that song saves as usual)');
  // a broken link: the studio opens your song and says why
  await page.evaluate(() => { location.hash = '#s=AAAA'; });
  await page.waitForTimeout(600);
  const bad = await page.evaluate(() => [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | '));
  T.ok(/didn’t come through whole/.test(bad), 'a broken link pasted into the tab: a clear message, and the song you had stays');
  T.ok(realErrors(errors).length === 0, 'no page errors (phone)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // a crafted link: a title, track name and device name and blurb that are objects ({ html: '<img onerror>' }) are
  // drawn as text, and run nothing: not in the banner, the device list, the device's info, or a link opened later
  const song = richSong();
  song.title = EVIL; song.tracks[0].name = EVIL; song.devices['you.half'].name = EVIL; song.devices['you.half'].blurb = EVIL;
  const hash = await linkOf(S.shareable(song).song);
  const { page, errors, close } = await open('/app/' + hash);
  await ready(page);
  await page.waitForSelector('.sh-banner', { timeout: 5000 });
  await page.evaluate(() => { window.overdub.ui.show('browser'); window.overdub.browser.search('you.half'); });
  await page.waitForTimeout(400);
  await page.evaluate(async (h) => { location.hash = ''; await window.overdub.share.open(h); }, hash);
  await page.waitForTimeout(400);
  const x = await page.evaluate(() => ({ pwned: window.__pwned || 0, imgs: document.querySelectorAll('img[onerror]').length, title: document.querySelector('.sh-title')?.textContent, rows: document.querySelectorAll('.br-row[data-device="you.half"]').length }));
  T.ok(!x.pwned && !x.imgs && x.title === 'Untitled' && x.rows === 1, `a link whose title, track and device text are objects draws them as text and runs nothing (title "${x.title}", the device listed ${x.rows}×, ${x.pwned} payloads ran, ${x.imgs} img[onerror])`);
  // h() itself: data that lands in its attrs position can't write markup or an inline handler
  const hx = await page.evaluate(async () => {
    const { h, rawHtml } = await import('/app/src/ui/dom.js');
    const a = h('b', { html: '<img src=x onerror="window.__pwned=1">' }), b = h('span', { onmouseover: 'window.__pwned=1' });
    const c = h('p', { innerHTML: ['<img src=x onerror="window.__pwned=1">'] }), d = h('a', { href: ' java\tscript:window.__pwned=1' }), e = h('i', { html: rawHtml('<u>ok</u>') });
    return [a.innerHTML, b.getAttribute('onmouseover'), c.innerHTML, d.getAttribute('href'), e.innerHTML];
  });
  T.ok(hx[0] === '' && hx[1] == null && hx[2] === '' && hx[3] == null && hx[4] === '<u>ok</u>', `h(): markup only from rawHtml(), never a plain { html } object; no inline handler, innerHTML or javascript: URL from attrs (${JSON.stringify(hx)})`);
  T.ok(realErrors(errors).length === 0, 'no page errors (crafted text)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // a crafted link whose colours are url(...): the studio drew them as CSS and fetched the address as the song opened,
  // so the sender learned it had (here the address is this test's own server; nothing leaves the machine). A colour
  // is a palette token or hex now, and nothing is fetched
  const { page, base, errors, close } = await open('/app/');
  await ready(page);
  const fetched = [];
  page.on('request', (r) => { if (/\/beacon-/.test(r.url())) fetched.push(r.url()); });
  const song = richSong();
  song.tracks.forEach((t, i) => { t.color = `url("${base}/beacon-track-${i}.gif")`; for (const c of t.clips) c.color = `url("${base}/beacon-${c.id}.gif")`; });
  song.sections.forEach((s, i) => { s.color = `url("${base}/beacon-section-${i}.gif")`; });
  await page.goto(base + '/app/?beacon' + await linkOf(S.shareable(song).song), { waitUntil: 'load' });
  await ready(page);
  await page.waitForFunction(() => window.overdub?.share?.listening, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => { const app = window.overdub; for (const tab of ['mixer', 'arranger']) { try { app.ui.show(tab); } catch { /* ok */ } } try { app.ui.select({ track: app.store.get().tracks[0].id }); } catch { /* ok */ } });
  await page.waitForTimeout(1500);
  const st = await page.evaluate(() => ({ listening: !!window.overdub.share.listening, colors: window.overdub.store.get().tracks.map((t) => t.color) }));
  T.ok(st.listening && !fetched.length && st.colors.every((c) => /^var\(--c-\d\)$/.test(c)), `a link whose colours are url(...) opens and fetches nothing as it draws (${fetched.length} requests${fetched.length ? ': ' + fetched.slice(0, 2).join(', ') : ''}; its tracks get palette colours)`);
  T.ok(realErrors(errors).length === 0, 'no page errors (url colours)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // a well-formed link holding a wrong-shaped song (tracks: [null]): the studio starts, and opens it as far as it goes
  const { page, errors, close } = await open('/app/' + await linkOf({ title: 'Odd', tracks: [null, { clips: [null], inserts: 5 }], sections: {} }));
  const st = await page.waitForSelector('html[data-ready="1"]', { timeout: 15000 }).then(() => page.evaluate(() => ({ listening: !!window.overdub?.share?.listening, tracks: window.overdub.store.get().tracks.length, title: window.overdub.store.get().title })), () => page.evaluate(() => ({ body: document.body.textContent.slice(0, 160) })));
  T.ok(st.listening && st.tracks === 1 && st.title === 'Odd', `a link with tracks: [null] opens instead of stopping the studio (${JSON.stringify(st)})`);
  T.ok(realErrors(errors).length === 0, 'no page errors (wrong-shaped link)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});

block(async (T) => {
  // your own saved song survives a link: New song while listening keeps yours (not theirs) as the previous song, and
  // after Make it yours a New song and a demo later, the Song menu still brings it back
  const hash = link.slice(link.indexOf('#'));
  const { page, errors, close } = await open('/app/', { query: 'new' });
  await ready(page);
  const store = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null')?.title ?? null, k);
  await page.evaluate(() => window.overdub.store.dispatch({ type: 'project.set', patch: { title: 'MY OWN SONG' } }, { by: 'you' }));
  await page.waitForTimeout(800);
  await page.evaluate((h) => window.overdub.share.open(h), hash);
  const listening = await page.evaluate(() => [window.overdub.share.listening, window.overdub.store.get().title]);
  await page.evaluate(() => window.overdub.exporter.newSong());
  await page.waitForTimeout(900);
  const a = { listening, project: await store('overdub:project'), previous: await store('overdub:previous') };
  T.ok(a.listening[0] && a.listening[1] === 'Shared Reel' && a.project === 'Untitled' && a.previous === 'MY OWN SONG', `New song while listening keeps your song, not theirs: previous "${a.previous}", saved "${a.project}"`);
  // back to it, then Make it yours, then New song and a demo
  await page.evaluate(() => window.overdub.store.load(JSON.parse(localStorage.getItem('overdub:previous')), { by: 'you' }));
  await page.waitForTimeout(800);
  await page.evaluate((h) => window.overdub.share.open(h), hash);
  const forkToast = await page.evaluate(() => { window.overdub.share.fork(); return [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).find((t) => /is yours/.test(t)) || ''; });
  await page.evaluate(async () => { await window.overdub.exporter.newSong(); await window.overdub.exporter.openDemo('lido'); });
  await page.waitForTimeout(900);
  const b = { project: await store('overdub:project'), previous: await store('overdub:previous'), kept: await store('overdub:before-fork') };
  T.ok(/“MY OWN SONG” stays in the Song menu/.test(forkToast) && b.project === 'Lido' && b.previous === 'Untitled' && b.kept === 'MY OWN SONG', `Make it yours keeps your song apart: after New song and a demo, previous "${b.previous}", before the fork "${b.kept}" (${forkToast.slice(0, 90)}…)`);
  const menu = async () => { const t = await page.evaluate(async () => { document.querySelector('.sm-btn')?.click(); await new Promise((r) => setTimeout(r, 200)); return document.querySelector('.sm-before-fork')?.textContent || ''; }); return t; };
  const item = await menu();
  await page.evaluate(() => document.querySelector('.sm-before-fork')?.click());
  await page.waitForTimeout(900);
  const c = { title: await page.evaluate(() => window.overdub.store.get().title), project: await store('overdub:project'), previous: await store('overdub:previous') };
  const again = await menu();
  await page.keyboard.press('Escape');
  T.ok(/Back to “MY OWN SONG”/.test(item) && c.title === 'MY OWN SONG' && c.project === 'MY OWN SONG' && c.previous === 'Lido' && !again, `the Song menu brings it back ("${item}"), keeps the demo as the previous song, and the entry goes`);
  // the landing page's demo links (/app/?demo=lido) open over your saved song: it's kept (in Recent songs too), and the
  // toast's Undo brings it back
  const base = page.url().replace(/\/app\/.*$/, '');
  await page.goto(base + '/app/?demo=lido', { waitUntil: 'load' });
  await ready(page);
  const d = await page.evaluate(async () => {
    const app = window.overdub, toast = [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).find((t) => /is in Recent songs/.test(t)) || '';
    const tr = app.store.get().tracks[0];
    app.store.dispatch({ type: 'track.set', track: tr.id, patch: { gain: tr.gain - 3 } }, { by: 'you' });
    await new Promise((r) => setTimeout(r, 900));
    const ls = (k) => JSON.parse(localStorage.getItem(k) || 'null')?.title ?? null;
    return { title: app.store.get().title, toast, project: ls('overdub:project'), previous: ls('overdub:previous') };
  });
  await page.evaluate(() => [...document.querySelectorAll('.ew-toast')].find((t) => /is in Recent songs/.test(t.textContent))?.querySelector('button')?.click());
  await page.waitForTimeout(900);
  const u = await page.evaluate(() => ({ title: window.overdub.store.get().title, project: JSON.parse(localStorage.getItem('overdub:project') || 'null')?.title }));
  T.ok(d.title === 'Lido' && /^Opened the demo, “Lido”\. “MY OWN SONG” is in Recent songs, and Undo brings it back\./.test(d.toast) && d.project === 'Lido' && d.previous === 'MY OWN SONG' && u.title === 'MY OWN SONG' && u.project === 'MY OWN SONG',
    `/app/?demo=lido over a saved song keeps it ("${d.toast.replace(/Undo$/, '')}"; after a fader move, previous "${d.previous}"), and Undo brings it back ("${u.title}")`);
  T.ok(realErrors(errors).length === 0, 'no page errors (your song)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});

/* ================================================================ 3. code in a song: asked before it runs */
// A song's devices are kernels: code from whoever made the song. One this browser doesn't trust is held (not registered,
// an instrument silent and an effect bypassed, never compiled, checked or rendered) until the person presses Play them;
// Keep them off leaves it held and the song asks again the next time it opens; Play them trusts that code here
// (localStorage overdub:trusted-kernels, by SHA-256) and starts it with no reload. Each kernel below carries a mark,
// and a script in the page writes down every mark that reaches the audio thread (an AudioWorkletNode's options, a
// message to one, a worklet module), so a check can say none of their code ran.
said.push('code in a song: asked before it runs');
const MARK_INST = `/*MARK-INST*/({ poly: 4, create({ sr }) { return { voice() { let ph = 0, f = 0, g = 0, on = false; return { start(p, v) { f = 440 * Math.pow(2, (p - 69) / 12) / sr; g = 0.25 * v; on = true; }, release() { on = false; }, render(L, R, n) { if (!on) return false; for (let i = 0; i < n; i++) { ph += f; const y = Math.sin(2 * Math.PI * ph) * g; L[i] += y; R[i] += y; } return true; } }; } }; } })`;
const MARK_FX = `/*MARK-FX*/({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.5; R[i] *= 0.5; } } }; } })`;
const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
// Night Shift (its own three devices are the studio's code) with two devices Sam wrote: an instrument on the Keys and
// an effect that halves the level, alone on the Hook (no master chain, and the Hook well under the soft clip, so the
// effect measures as exactly what it does)
function heldSong() {
  const p = demoProject();
  p.title = 'Late Bus';
  p.master.inserts = [];
  const keys = p.tracks.find((t) => t.name === 'Keys');
  keys.instrument = { device: 'sam.tin-whistle', params: {} };
  keys.inserts = [];   // (Night Bus hisses like the cassette it is: the Keys' meter is the instrument alone)
  const hook = p.tracks.find((t) => t.name === 'Hook');
  hook.gain = -6;
  hook.inserts = [{ id: 'fx_half01', device: 'sam.half-measure', on: true, params: {}, by: 'you' }];
  p.devices['sam.tin-whistle'] = { id: 'sam.tin-whistle', name: 'Tin Whistle', kind: 'instrument', cat: 'synth', blurb: 'a sine on a bus', params: [], kernel: MARK_INST, by: 'you', version: 1 };
  p.devices['sam.half-measure'] = { id: 'sam.half-measure', name: 'Half Measure', kind: 'effect', cat: 'utility', blurb: 'half the level', params: [], kernel: MARK_FX, by: 'you', version: 1 };
  return p;
}
const WATCH = () => {
  const seen = window.__kernels = [];
  const note = (x) => { try { const s = typeof x === 'string' ? x : JSON.stringify(x); const m = s && s.match(/MARK-[A-Z]+/g); if (m) seen.push(...m); } catch { /* not a kernel */ } };
  const AWN = window.AudioWorkletNode;
  if (AWN) window.AudioWorkletNode = class extends AWN { constructor(c, name, o) { note(o && o.processorOptions); super(c, name, o); } };
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (m, ...rest) { note(m); return post.call(this, m, ...rest); };
  if (window.Worklet) { const add = Worklet.prototype.addModule; Worklet.prototype.addModule = function (url, ...rest) { note(String(url)); return add.call(this, url, ...rest); }; }
};
// what the studio does with the song on screen: what's held, what's registered, the Keys' meter on a live note, and the
// Hook rendered with its effect against the same song with no effect on it at all (a scratch copy)
const probe = (page) => page.evaluate(async () => {
  const app = window.overdub, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const M = await import('/app/src/audio/measure.js'), { renderProject } = await import('/app/src/engine/render.js');
  const p = app.store.get(), keys = p.tracks.find((t) => t.name === 'Keys').id, hook = p.tracks.find((t) => t.name === 'Hook').id;
  await app.engine.start(); await app.engine.settled();
  app.engine.liveNoteOn(keys, 64, 0.9);
  let peak = -200;
  for (let i = 0; i < 12; i++) { await sleep(50); peak = Math.max(peak, app.engine.meters.tracks[keys]?.peak ?? -200); }
  app.engine.liveNoteOff(keys, 64);
  const inst = app.engine.instance(keys, 'instrument');
  const fx = app.engine.instance(hook, 'fx_half01');
  const lufs = async (o) => M.measure(await app.engine.render({ tail: 0.5, ...o })).lufs;
  const dryP = JSON.parse(JSON.stringify(p)); dryP.tracks.find((t) => t.id === hook).inserts = [];
  const dry = M.measure(await renderProject(dryP, { from: 16, to: 24, tracks: [hook], tail: 0.5, assets: app.engine.assets })).lufs;
  return {
    held: (app.trust?.held?.() || []).map((d) => d.id).sort(), reg: ['sam.tin-whistle', 'sam.half-measure'].map((id) => app.devices.getDevice(id)?.source || null),
    inst: inst ? (inst.held || (inst.fallback ? 'fallback' : 'kernel')) : null, fx: fx ? (fx.held || (fx.fallback ? 'fallback' : 'kernel')) : null,
    peak, keys: await lufs({ from: 16, to: 24, tracks: [keys] }), hook: await lufs({ from: 16, to: 24, tracks: [hook] }), dry,
    sent: [...new Set(window.__kernels || [])].sort(), ask: document.querySelector('.sh-held')?.textContent || '', off: document.querySelector('.sh-held-off')?.textContent || '',
  };
});
const tap = async (page, sel) => { const el = await page.$(sel); if (!el) return false; await el.click(); await page.waitForTimeout(250); return true; };
const LINK_HASH = (await S.encodeShare(heldSong(), { from: { name: 'Sam' } })).hash;
block(async (T) => {
  const { page, base, errors, close, shot } = await open('/app/', { query: 'new' });
  await ready(page);
  await page.addInitScript(WATCH);
  // (a fresh document, so the watch is in place before anything loads: from /app/ the link alone would be a hash change)
  await page.goto('about:blank');
  await page.goto(base + '/app/' + LINK_HASH, { waitUntil: 'load' });
  await ready(page);
  await page.waitForTimeout(400);
  // 1. a link with two devices the sender wrote: both held, and the banner asks, naming them and who wrote them
  const a = await probe(page);
  a.watching = await page.evaluate(() => Array.isArray(window.__kernels));
  const banner = await page.evaluate(() => ({ text: document.querySelector('.sh-held .sh-held-text')?.textContent || '', who: [...document.querySelectorAll('.sh-held .by')].map((e) => [e.textContent, e.className]), play: document.querySelector('.sh-play')?.textContent, off: document.querySelector('.sh-off')?.textContent }));
  T.ok(a.watching && same(a.held, ['sam.half-measure', 'sam.tin-whistle']) && same(a.reg, [null, null]) && a.inst === 'sam.tin-whistle' && a.fx === 'sam.half-measure' && !a.sent.includes('MARK-INST') && !a.sent.includes('MARK-FX'),
    `a link with two devices Sam wrote opens with both held: not registered, played by stand-ins (${a.inst}, ${a.fx}), and no code of theirs reached the audio thread (marks seen: ${a.sent.join(', ') || 'none'})`);
  T.ok(a.peak < -90 && a.keys < -70 && Math.abs(a.hook - a.dry) < 0.05,
    `held, the instrument is silent (a live note: ${a.peak.toFixed(0)} dBFS on the meter; ${a.keys.toFixed(0)} LUFS rendered) and the effect lets the sound through untouched (the Hook ${a.hook.toFixed(2)} LUFS, with no effect at all ${a.dry.toFixed(2)})`);
  T.ok(/^This song brings 2 devices Sam wrote: Tin Whistle and Half Measure\. /.test(banner.text) && banner.who.length >= 1 && banner.who.every(([n, c]) => n === 'Sam' && c === 'by by-human') && banner.play === 'Play them' && banner.off === 'Keep them off',
    `the banner names them and who wrote them (Sam, in warm ink): "${banner.text}" [${banner.play}] [${banner.off}]`);
  // an honest first listen (FRESH-EYES round 5): the ask says they're off now and what that means, what letting code
  // run means, and that Play them is for good, in any song, before the click; Play them is the strip's one primary
  T.ok(/ They’re off now: Tin Whistle is silent and Half Measure lets the sound through untouched\. /.test(banner.text) && / Each is a small program that runs on this computer\. Play them if you trust Sam: that code then runs from now on, in this browser, in any song\.$/.test(banner.text),
    `the ask says they're off now, what a device is, and what Play them does before the click ("…${banner.text.slice(banner.text.indexOf('They’re off'))}")`);
  const keys = await page.evaluate(() => {
    const t = window.overdub.store.get().tracks.find((x) => x.name === 'Keys'), b = (s) => document.querySelector(s);
    return { id: t.id, clips: t.clips.map((c) => c.id), play: b('.sh-play')?.className || '', fork: b('.sh-fork')?.className || '', primaries: [...document.querySelectorAll('.sh-banner .ew-btn-primary')].map((x) => x.textContent.trim()) };
  });
  T.ok(/ew-btn-primary/.test(keys.play) && !/ew-btn-primary/.test(keys.fork) && same(keys.primaries, ['Play them']), `while the question is open Play them is the strip's one primary (primaries: ${JSON.stringify(keys.primaries)})`);
  // the silent track says so on its lane, not only in its header: each clip on the Keys (Tin Whistle, kept off) prints
  // "kept off" where its byline goes, and reads so aloud
  await page.evaluate(() => { const ar = window.overdub.arranger; ar.reveal?.(0); });
  await page.waitForTimeout(250);
  const labels = await page.evaluate((k) => {
    const app = window.overdub;
    app.ui.select({ track: k.id, clip: null, notes: [], range: null });
    document.querySelector('.ar-scroll').focus();
    return k.clips.map((id) => app.arranger.clipLabel?.(id));
  }, keys);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  const lane = { labels, said: await page.evaluate(() => document.querySelector('.ar p.sr-only[aria-live]')?.textContent || '') };
  const drawn = lane.labels.filter((x) => x !== undefined);   // (undefined: off screen, never drawn)
  T.ok(drawn.length && drawn.every((x) => x === 'kept off') && /kept off: its instrument is silent until you play it/.test(lane.said), `the Keys' clips say "kept off" on the lane itself (${JSON.stringify(lane.labels)}), and aloud ("${lane.said}")`);
  await shot('share-held-ask');
  // the header's instrument (ui/arranger.js .ar-hinst) opens a device big, but a held one opens the Devices tab, where
  // Play it is, and no window; the full studio keeps its devices button (.ar-hdev) beside it
  const headOf = (k) => page.evaluate((k) => { const r = document.querySelector(`.ar-head[data-track="${k.id}"]`), v = (s) => !!r?.querySelector(s)?.getClientRects().length; return { text: r?.querySelector('.ar-hinst-n')?.textContent || '', title: r?.querySelector('.ar-hinst')?.title || '', glyph: v('.ar-hinst .ico'), inst: v('.ar-hinst'), dev: v('.ar-hdev'), view: window.overdub.ui.workspace?.view?.() }; }, k);
  const went = () => page.evaluate(() => ({ tab: window.overdub.ui.active('bottom'), shown: window.overdub.ui.visible('rack'), win: window.overdub.plugin?.current?.name || null, devices: window.overdub.ui.workspace?.has?.('devices') }));
  const hf = await headOf(keys);
  await page.click(`.ar-head[data-track="${keys.id}"] .ar-hinst`);
  await page.waitForTimeout(300);
  const gf = await went();
  T.ok(hf.view === 'full' && hf.text === 'Tin Whistle' && hf.glyph && hf.dev && /^Kept off: its code hasn’t run on this computer\. Open its devices to play it$/.test(hf.title) && gf.tab === 'rack' && gf.shown && !gf.win,
    `full studio: the held Keys' header names Tin Whistle with its open glyph and keeps the devices button; a click on the name opens the Devices tab (${gf.tab}), not a window (${gf.win})`);
  await page.evaluate(() => { window.overdub.ui.setOpen('bottom', false); window.overdub.ui.workspace.setView('simple'); });
  await page.waitForTimeout(300);
  const hs = await headOf(keys);
  await page.click(`.ar-head[data-track="${keys.id}"] .ar-hinst`);
  await page.waitForTimeout(300);
  const gs = await went();
  T.ok(hs.view === 'simple' && hs.inst && hs.glyph && !hs.dev && gs.tab === 'rack' && gs.shown && gs.devices && !gs.win,
    `simple view: the devices button is put away and the instrument shows; a click on the held one adds Sound and opens the Devices tab (${gs.tab}, devices ${gs.devices}), no window`);
  await page.evaluate(() => window.overdub.ui.workspace.setView('full'));
  await page.waitForTimeout(200);
  // 2. Keep them off: still held, still silent, and the banner says what's off; the same link opened again asks again
  await tap(page, '.sh-off');
  const b = await probe(page);
  T.ok(same(b.held, ['sam.half-measure', 'sam.tin-whistle']) && same(b.reg, [null, null]) && b.peak < -90 && Math.abs(b.hook - b.dry) < 0.05 && !b.sent.includes('MARK-INST') && !b.sent.includes('MARK-FX') && !b.ask.includes('Play them') && /^Kept off: Tin Whistle and Half Measure\. The Devices tab can play them\.$/.test(b.off),
    `Keep them off keeps them held and silent ("${b.off}")`);
  const answered = await page.evaluate(() => [...document.querySelectorAll('.sh-banner .ew-btn-primary')].map((x) => x.textContent.trim()));
  T.ok(same(answered, ['Make it yours']), `answered, Make it yours is the strip's primary again (${JSON.stringify(answered)})`);
  await page.reload();
  await ready(page);
  await page.waitForTimeout(300);
  const again = await page.evaluate(() => ({ ask: !!document.querySelector('.sh-play'), held: (window.overdub.trust?.held?.() || []).length }));
  T.ok(again.ask && again.held === 2, 'and the next time the song opens (the same link, reloaded), it asks again');
  // Make it yours keeps what was decided: kept off, they stay off (no ask), and the song is yours with them in it
  await tap(page, '.sh-off');
  await tap(page, '.sh-fork');
  await page.waitForTimeout(600);
  const k = await page.evaluate(() => ({ listening: window.overdub.share.listening, banner: !!document.querySelector('.sh-banner'), held: (window.overdub.trust?.held?.() || []).map((d) => d.id).sort(), saved: Object.keys(JSON.parse(localStorage.getItem('overdub:project') || '{}').devices || {}) }));
  T.ok(!k.listening && !k.banner && same(k.held, ['sam.half-measure', 'sam.tin-whistle']) && k.saved.includes('sam.tin-whistle'), `Make it yours keeps what was decided: kept off, still held (${k.held.join(', ')}) and nothing asks; the song is saved with them`);
  // reopened (now the saved song): it asks, in the banner's place
  await page.reload();
  await ready(page);
  await page.waitForTimeout(300);
  const c = await page.evaluate(() => ({ strip: document.querySelector('.sh-banner.sh-ask .sh-held-text')?.textContent || '', listening: window.overdub.share.listening }));
  T.ok(!c.listening && /^This song brings 2 devices Sam wrote: Tin Whistle and Half Measure\./.test(c.strip), `the saved song asks again when it opens: "${c.strip.slice(0, 80)}…"`);
  await shot('share-held-saved');
  // 3. Play them: they play, with no reload, and the code is trusted here from now on
  await page.evaluate(() => { window.__same = 1; });
  const pressed = await tap(page, '.sh-play');
  // the track header names the device it plays now, not its id (it printed "tin-whistle" until something redrew)
  const named = await page.evaluate(() => { const t = window.overdub.store.get().tracks.find((x) => x.name === 'Keys'); return document.querySelector(`.ar-head[data-track="${t.id}"] .ar-hinst-n`)?.textContent || ''; });
  T.ok(named === 'Tin Whistle', `after Play them the Keys header names its device at once ("${named}")`);
  const d = await probe(page);
  const stay = await page.evaluate(() => ({ same: window.__same === 1, ask: !!document.querySelector('.sh-held'), toast: [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).find((t) => /are on/.test(t)) || '' }));
  T.ok(pressed && stay.same && d.held.length === 0 && same(d.reg, ['project', 'project']) && d.inst === 'kernel' && d.peak > -60 && d.hook < d.dry - 5.5 && d.hook > d.dry - 6.5 && d.sent.includes('MARK-INST') && d.sent.includes('MARK-FX') && !stay.ask
    && /^Tin Whistle and Half Measure are on\. This browser runs that code from now on, in any song\.$/.test(stay.toast),
    `Play them${pressed ? '' : ' (not there to press)'} makes them play without a reload: a live note on the Keys meters ${d.peak.toFixed(0)} dBFS, the Hook is ${(d.hook - d.dry).toFixed(2)} dB under no effect at all, and their code is on the audio thread now (${d.sent.join(', ')}) ("${stay.toast}")`);
  // the same link again (a fresh load): nothing asks, and they play
  await page.goto('about:blank');
  await page.goto(base + '/app/' + LINK_HASH, { waitUntil: 'load' });
  await ready(page);
  await page.waitForTimeout(400);
  const e = await probe(page);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('overdub:trusted-kernels') || '{}').sha256 || []);
  T.ok(e.held.length === 0 && same(e.reg, ['project', 'project']) && !e.ask && e.peak > -60 && stored.includes(sha(MARK_INST)) && stored.includes(sha(MARK_FX)) && realErrors(errors).length === 0,
    `reopening the same link doesn't ask again: nothing held, the Keys meter ${e.peak.toFixed(0)} dBFS, and both kernels' SHA-256 are in overdub:trusted-kernels (${stored.length} stored); no page errors${realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''}`);
  await close();
});
block(async (T) => {
  // a song sent back: the ask names who made the device and whose link it came through ("Sam wrote, via Jo's link"),
  // and Play it is for trusting the one who sent it (Jo)
  const { page, errors, close } = await open('/app/' + sentBack);
  await ready(page);
  await page.waitForSelector('.sh-held', { timeout: 5000 }).catch(() => {});
  const ask = await page.evaluate(() => ({ text: document.querySelector('.sh-held .sh-held-text')?.textContent || '', by: [...document.querySelectorAll('.sh-held .by')].map((b) => b.textContent) }));
  T.ok(/^This song brings an instrument Sam wrote, via Jo’s link: Tape Organ\. /.test(ask.text) && /Play it if you trust Jo: /.test(ask.text) && same(ask.by, ['Sam', 'Jo', 'Jo']),
    `a device that came through someone else's link says so: "${ask.text.slice(0, 120)}…" (bylines ${ask.by.join(', ')})`);
  // kept off, Devices' note on the Keys says whose link brought it, and so does the browser's row
  await page.evaluate(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => x.name === 'Keys'); o.ui.select({ track: t.id, insert: null }); o.ui.show('rack'); });
  await page.waitForTimeout(400);
  const kept = await page.evaluate(() => { const n = document.querySelector('[data-panel="rack"] .rk-held'), r = document.querySelector('.br-row.br-held[data-device="sam.tape-organ"]'); return { note: n?.textContent || '', by: [...(n?.querySelectorAll('.by') || [])].map((b) => b.textContent), row: r?.title || '' }; });
  T.ok(/Sam wrote it; it came via Jo’s link\. It’s code/.test(kept.note) && same(kept.by, ['Sam', 'Jo']) && /^Tape Organ: kept off\. It came with the song, by Sam via Jo, /.test(kept.row),
    `kept off, Devices says "${kept.note.replace(/^Kept off/, '').split(' It’s')[0]}" (bylines ${kept.by.join(', ')}) and the browser's row "${kept.row}"`);
  // played, its track says who made it and whose link it came through
  await page.click('.sh-play').catch(() => {});
  await page.waitForTimeout(300);
  // (what's drawn: the instrument's name, its open glyph and the devices button's knob glyph, then the byline)
  const head = await page.evaluate(() => { const t = window.overdub.store.get().tracks.find((x) => x.name === 'Keys'), r = document.querySelector(`.ar-head[data-track="${t.id}"]`); return { sub: (() => { const e = r?.querySelector('.ar-hsub'); if (!e) return ''; const c = e.cloneNode(true), cs = [...c.querySelectorAll('*')]; [...e.querySelectorAll('*')].forEach((x, i) => { if (!x.getClientRects().length) cs[i].remove(); }); return c.textContent; })(), title: r?.querySelector('.ar-hdev')?.title || '' }; });
  T.ok(/^Tape Organ, by Sam via Jo$/.test(head.sub) && /^Tape Organ, made by Sam, via Jo’s link\. /.test(head.title) && !realErrors(errors).length, `and its track header credits it the same way ("${head.sub}"; "${head.title}")`);
  // ... as do the browser's row (Written in this song) and the device's About card in Devices ("Made by Sam via Jo")
  await page.waitForTimeout(300);
  const row = await page.evaluate(() => { const r = document.querySelector('.br-row[data-device="sam.tape-organ"]:not(.br-held)'), c = r?.querySelector('.br-by'); return { text: c?.textContent || '', by: [...(c?.querySelectorAll('.by') || [])].map((b) => b.textContent), title: c?.title || '' }; });
  await page.click('[data-panel="rack"] button.rk-ib[aria-label="About Tape Organ"]').catch(() => {});
  await page.waitForTimeout(250);
  const info = await page.evaluate(() => { const dt = [...document.querySelectorAll('.rk-info dt')].find((x) => x.textContent === 'Made by'), dd = dt?.nextElementSibling; return { text: dd?.textContent || '', by: [...(dd?.querySelectorAll('.by') || [])].map((b) => b.textContent), title: dd?.title || '' }; });
  await page.keyboard.press('Escape');
  T.ok(row.text === 'Sam via Jo' && same(row.by, ['Sam', 'Jo']) && /^Written by Sam, via Jo’s link$/.test(row.title), `the browser's row reads "${row.text}" ("${row.title}")`);
  T.ok(info.text === 'Sam via Jo' && same(info.by, ['Sam', 'Jo']) && /^Made by Sam, via Jo’s link$/.test(info.title), `the device's About card: Made by "${info.text}" ("${info.title}")`);
  await close();
});
block(async (T) => {
  // a phone (FRESH-EYES round 5): the banner, the ask and a resumed tour left no timeline at all. With the question
  // open the timeline is still in view; answered, the banner is one line; at 390 x 844 and 390 x 664
  for (const [w, hgt] of [[390, 844], [390, 664]]) {
    const { page, base, errors, close, shot } = await open('/app/', { width: w, height: hgt });
    await ready(page);
    // (the welcome card was seen before: this checks the strip and the lanes)
    await page.evaluate(() => { localStorage.setItem('overdub:welcomed', '1'); });
    await page.goto('about:blank');
    await page.goto(base + '/app/' + LINK_HASH, { waitUntil: 'load' });
    await ready(page);
    await page.waitForTimeout(500);
    const room = () => page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect() || null;
      const banner = r('.sh-banner'), lanes = r('.ar-lanewrap'), sheet = r('.ew-region-bottom'), line = r('.sh-b-line');
      // the lanes on screen: under the banner and the ruler, over the bottom sheet
      const top = Math.max(lanes?.top ?? 0, banner?.bottom ?? 0), bottom = Math.min(lanes?.bottom ?? 0, sheet?.top ?? innerHeight, innerHeight);
      const ob = document.querySelector('.ob:not(.out)');
      return { banner: Math.round(banner?.height || 0), line: Math.round(line?.height || 0), lanes: Math.max(0, Math.round(bottom - top)), track: window.overdub.ui.state.zoom.trackH, wide: document.documentElement.scrollWidth, tour: !!ob, play: !!document.querySelector('.sh-play'), fork: !!document.querySelector('.sh-fork')?.getClientRects().length, back: !!document.querySelector('.sh-leave')?.getClientRects().length };
    });
    const q = await room();
    await shot(`share-phone-ask-${w}x${hgt}`);
    T.ok(q.play && q.lanes >= 40 && q.wide <= w && !q.tour, `${w}x${hgt}, the question open: the ask and the timeline both in view (${q.lanes} px of lanes under a ${q.banner} px strip: the question alone)`);
    await page.click('.sh-off').catch(() => {});
    await page.waitForTimeout(300);
    const a = await room();
    await shot(`share-phone-answered-${w}x${hgt}`);
    T.ok(a.banner <= 56 && a.line <= 24 && a.fork && a.back && a.lanes >= a.track && a.wide <= w && !realErrors(errors).length, `${w}x${hgt}, answered: the banner is one line (${a.banner} px: the play key, the title, Make it yours, Back) and the lanes show ${a.lanes} px, a whole track (${a.track} px) or more`);
    await close();
  }
});
block(async (T) => {
  // 4. a song file opened from disk asks the same way: Open (the Song menu's file picker), and a file dropped on the
  // studio. A file's signatures are only its own word, so the ask names no author for them
  const text = JSON.stringify(heldSong());
  const { page, base, errors, close, shot } = await open('/app/', { query: 'new' });
  await ready(page);
  await page.addInitScript(WATCH);
  await page.goto('about:blank');
  await page.goto(base + '/app/', { waitUntil: 'load' });
  await ready(page);
  const picked = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.evaluate(() => window.overdub.exporter.openFile())]).then(([fc]) => fc).catch(() => null);
  if (picked) await picked.setFiles({ name: 'late-bus.overdub.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.waitForFunction(() => window.overdub.store.get().title === 'Late Bus', null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const f = await probe(page);
  const strip = await page.evaluate(() => ({ text: document.querySelector('.sh-banner.sh-ask .sh-held-text')?.textContent || '', play: document.querySelector('.sh-ask .sh-play')?.textContent, off: document.querySelector('.sh-ask .sh-off')?.textContent, label: document.querySelector('.sh-banner')?.getAttribute('aria-label'), watching: Array.isArray(window.__kernels) }));
  T.ok(strip.watching && f.held.length === 2 && same(f.reg, [null, null]) && f.peak < -90 && Math.abs(f.hook - f.dry) < 0.05 && !f.sent.includes('MARK-INST') && !f.sent.includes('MARK-FX')
    && /^This file brings 2 devices: Tin Whistle and Half Measure\. They’re off now: Tin Whistle is silent and Half Measure lets the sound through untouched\. Each is a small program that runs on this computer\. Play them if you trust whoever gave you the file: that code then runs from now on, in this browser, in any song\.$/.test(strip.text) && strip.play === 'Play them' && strip.off === 'Keep them off',
    `a song file opened from disk holds them and asks in the banner's place: "${strip.text}" [${strip.play}] [${strip.off}]`);
  await shot('share-held-file');
  // kept off, then the same file dropped on the studio: it asks again
  await tap(page, '.sh-off');
  const gone = await page.evaluate(() => !document.querySelector('.sh-banner'));
  await page.evaluate(async () => { await window.overdub.exporter.newSong(); });
  await page.waitForTimeout(300);
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], 'late-bus.overdub.json', { type: 'application/json' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, text);
  await page.waitForFunction(() => window.overdub.store.get().title === 'Late Bus', null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const g = await page.evaluate(() => ({ text: document.querySelector('.sh-banner.sh-ask .sh-held-text')?.textContent || '', held: (window.overdub.trust?.held?.() || []).length, sent: [...new Set(window.__kernels || [])] }));
  T.ok(gone && g.held === 2 && /^This file brings 2 devices/.test(g.text) && !g.sent.includes('MARK-INST') && !g.sent.includes('MARK-FX') && realErrors(errors).length === 0,
    `Keep them off takes the ask away; the same file dropped on the studio asks again ("${g.text.slice(0, 60)}…"); no page errors${realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''}`);
  await close();
});
block(async (T) => {
  // 5. the first run of this version: the songs this browser kept were already running, so their devices are trusted,
  // once. A song saved after that with a device it never allowed is held when it opens
  const mig = (id, mark) => {
    const p = demoProject();
    p.title = `Mine ${id}`; p.id = `p_mig${id}`;
    p.tracks.find((t) => t.name === 'Hook').inserts = [{ id: 'fx_mig01', device: `you.${id}`, on: true, params: {}, by: 'you' }];
    p.devices[`you.${id}`] = { id: `you.${id}`, name: `Old ${id}`, kind: 'effect', params: [], kernel: `/*MARK-${mark}*/` + MARK_FX.slice('/*MARK-FX*/'.length), by: 'you', version: 1 };
    return p;
  };
  const { page, base, errors, close } = await open('/app/', { query: 'new' });
  await ready(page);
  await page.evaluate(([saved, recent]) => {
    localStorage.removeItem('overdub:trusted-kernels');   // (as before this version: no trusted set yet)
    localStorage.setItem('overdub:project', JSON.stringify(saved));
    localStorage.setItem('overdub:recent', JSON.stringify([{ id: recent.id, title: recent.title, at: Date.now(), tracks: recent.tracks.length, song: recent }]));
    localStorage.setItem('overdub:me', 'meTEST0001');      // this browser's secret: the links it made carry its mark
  }, [mig('mig', 'MIG'), mig('rec', 'REC')]);
  await page.goto(base + '/app/', { waitUntil: 'load' });
  await ready(page);
  await page.waitForTimeout(300);
  const m1 = await page.evaluate(() => ({ title: window.overdub.store.get().title, held: (window.overdub.trust?.held?.() || []).map((d) => d.id), reg: window.overdub.devices.getDevice('you.mig')?.source || null, ask: !!document.querySelector('.sh-held'), stored: JSON.parse(localStorage.getItem('overdub:trusted-kernels') || '{}').sha256 || null }));
  T.ok(m1.title === 'Mine mig' && !m1.held.length && m1.reg === 'project' && !m1.ask && Array.isArray(m1.stored) && m1.stored.includes(sha(mig('mig', 'MIG').devices['you.mig'].kernel)) && m1.stored.includes(sha(mig('rec', 'REC').devices['you.rec'].kernel)),
    `the one-time migration trusts the devices of the song saved before this version (and of Recent songs): ${m1.reg ? 'it plays' : 'held'}, nothing asks, ${m1.stored ? m1.stored.length : 'no'} kernels stored`);
  // a song saved later, with a device this browser never allowed: held (the migration doesn't run twice)
  await page.evaluate((s) => localStorage.setItem('overdub:project', JSON.stringify(s)), mig('new', 'NEW'));
  await page.goto(base + '/app/', { waitUntil: 'load' });
  await ready(page);
  await page.waitForTimeout(300);
  const m2 = await page.evaluate(() => ({ title: window.overdub.store.get().title, held: (window.overdub.trust?.held?.() || []).map((d) => d.id), reg: window.overdub.devices.getDevice('you.new')?.source || null, ask: document.querySelector('.sh-held-text')?.textContent || '' }));
  T.ok(m2.title === 'Mine new' && same(m2.held, ['you.new']) && m2.reg === null && /^This song brings an effect: Old new\. It’s off now, so the sound passes through it untouched\. It’s a small program that runs on this computer\. Play it if you trust whoever wrote it: that code then runs from now on, in this browser, in any song\.$/.test(m2.ask),
    `it runs once: a song saved after it, with a device never allowed here, is held and asks ("${m2.ask}")`);
  // a link this browser made itself opens as yours: one made before the trusted set began (its moment is in its mark)
  // was made while every device ran here, so its devices play; one made since gets no pass (sharing a song to yourself
  // can't let held code play)
  const before = (await S.encodeShare(mig('olk', 'OLDLINK'), { from: { name: 'Me', me: 'meTEST0001' }, at: '2026-09-01T00:00:00.000Z' })).hash;
  const after = (await S.encodeShare(mig('nlk', 'NEWLINK'), { from: { name: 'Me', me: 'meTEST0001' }, at: new Date(Date.now() + 3600e3).toISOString() })).hash;
  await page.goto('about:blank');
  await page.goto(base + '/app/' + before, { waitUntil: 'load' });
  await ready(page);
  await page.waitForTimeout(300);
  const o1 = await page.evaluate(() => ({ own: !!window.overdub.share?.incoming?.own, held: (window.overdub.trust?.held?.() || []).map((d) => d.id), reg: window.overdub.devices.getDevice('you.olk')?.source || null, ask: !!document.querySelector('.sh-held') }));
  const o2 = await page.evaluate(async (h) => { await window.overdub.share.open(h); return { own: !!window.overdub.share.incoming?.own, held: (window.overdub.trust?.held?.() || []).map((d) => d.id), ask: document.querySelector('.sh-held-text')?.textContent || '' }; }, after);
  T.ok(o1.own && !o1.held.length && o1.reg === 'project' && !o1.ask && o2.own && same(o2.held, ['you.nlk']) && /^This song brings an effect: Old nlk\./.test(o2.ask) && realErrors(errors).length === 0,
    `a link this browser made before its trusted set began opens as yours, its device playing (${o1.reg}); one it made since holds a device it never allowed (${o2.held.join(', ') || 'none'}); no page errors${realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''}`);
  await close();
});

/* ================================================================ 4. Take one (the coach) */
said.push('Take one');
block(async (T) => {
  const { page, errors, close, shot } = await open('/app/', { query: 'demo&fast' });
  await ready(page);
  await page.waitForTimeout(300);
  const off = await page.evaluate(() => ({ webdriver: navigator.webdriver, active: window.overdub.onboard.active, started: window.overdub.onboard.start(), card: !!document.querySelector('.ob') }));
  T.ok(off.webdriver && !off.active && off.started === false && !off.card, 'under webdriver it never starts on its own, even when asked without force');
  const s0 = await page.evaluate(() => { window.overdub.onboard.start({ force: true, restart: true }); return { step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent, welcome: !!document.querySelector('.ar-welcome:not(.out)') }; });
  T.ok(s0.step === 'listen' && /Hear it first/.test(s0.text) && /Space/.test(s0.text) && !s0.welcome, 'forced: step 1, "Hear it first", Space (and the arranger\'s welcome steps aside)');
  await shot('share-coach-1');
  // it never blocks: the arranger still takes clicks around it
  const blocks = await page.evaluate(() => { const ob = document.querySelector('.ob').getBoundingClientRect(), c = document.querySelector('.ew-region-center').getBoundingClientRect(); return (ob.width * ob.height) / (c.width * c.height); });
  T.ok(blocks < 0.25, `the card covers ${Math.round(blocks * 100)}% of the arranger`);

  // 1. hear it: the real transport
  await page.evaluate(async () => { const e = window.overdub.engine; try { await e.start(); } catch { /* ok */ } e.play(0); });
  await page.waitForFunction(() => window.overdub.onboard.step === 'take', null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.overdub.engine.stop());
  const s1 = await page.evaluate(() => ({ step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent }));
  T.ok(s1.step === 'take' && /Take one is yours/.test(s1.text) && /Hum it/.test(s1.text) && /Tap a beat/.test(s1.text) && /Play the keys/.test(s1.text), 'playing the song moves it on: "Take one is yours" (hum, tap or keys)');
  // the step listens for the real thing: Skip isn't needed; a tap of Space doesn't skip anything
  // 2. take one: a hum lands in the capture log
  await page.evaluate(() => window.overdub.input.capture.add({ src: 'hum', kind: 'notes', notes: [{ p: 69, t: 0, d: 1, v: 0.8 }, { p: 72, t: 1, d: 1, v: 0.8 }, { p: 76, t: 2, d: 0.5, v: 0.8 }, { p: 74, t: 2.5, d: 1.5, v: 0.8 }], tempo: 92 }));
  await page.waitForTimeout(100);
  const s2 = await page.evaluate(() => ({ step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent }));
  T.ok(s2.step === 'keep' && /Take one is in: 4 notes, hummed/.test(s2.text), `a hum moves it on: "${(s2.text || '').match(/Take one is in[^.]*\./)?.[0]}"`);
  await shot('share-coach-3');
  // 3. keep it: Keep in Sketch (capture.keep is what the button calls)
  await page.evaluate(() => { const c = window.overdub.input.capture; window.overdub.input.capture.keep(c.latest().id, { newTrack: { device: 'core.keys' } }); });
  await page.waitForTimeout(100);
  const s3 = await page.evaluate(() => ({ step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent, take: window.overdub.onboard.take, sel: window.overdub.ui.state.selection.clip }));
  T.ok(s3.step === 'ask' && /Your part is in the song/.test(s3.text) && /4 notes/.test(s3.text) && s3.take.clip && s3.sel === s3.take.clip, 'keeping it moves it on: "Your part is in the song", with take one selected for the agent');
  T.ok(/demo agent/.test(s3.text), 'no key here: it offers the demo agent');
  // 4. ask: the card's button sends the ask to the (demo) agent
  await page.click('.ob .ew-btn-agent');
  await page.waitForFunction(() => window.overdub.onboard.step === 'pick', null, { timeout: 20000 }).catch(() => {});
  const s4 = await page.evaluate(() => ({ step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent, provider: window.overdub.agent.provider, reqs: [...window.overdub.tools.requests.values()].filter((r) => r.status === 'pending').map((r) => ({ id: r.id, cards: r.cards.map((c) => ({ i: c.index, o: !!c.original })) })) }));
  T.ok(s4.provider === 'mock' && s4.step === 'pick' && /Pick the one you like/.test(s4.text) && s4.reqs.length === 1, 'asking the demo agent moves it on when its takes are on screen: "Pick the one you like"');
  // FRESH-EYES-4 beginner #6: the card counts the takes it points at (it said "A and B" next to three)
  const nTakes = s4.reqs[0]?.cards.filter((c) => !c.o).length;
  T.ok(nTakes === 3 && /played three versions, A, B and C, over yours/.test(s4.text), `the pick card counts the takes on screen (${nTakes}): "${(s4.text || '').match(/The agent played[^.]*\./)?.[0]}"`);
  await shot('share-coach-5');
  // 5. keep one of its takes
  const pick = s4.reqs[0]?.cards.find((c) => !c.o);
  await page.evaluate(([id, i]) => window.overdub.tools.answer(id, i), [s4.reqs[0]?.id, pick?.i]);
  await page.waitForFunction(() => window.overdub.onboard.step === 'done', null, { timeout: 5000 }).catch(() => {});
  const s5 = await page.evaluate(() => ({ step: window.overdub.onboard.step, text: document.querySelector('.ob')?.textContent, state: window.overdub.onboard.state?.state, notes: (() => { const t = window.overdub.onboard.take; const c = window.overdub.store.clip(t.track, t.clip); return [...new Set(c.notes.map((n) => n.by))]; })() }));
  T.ok(s5.step === 'done' && /Claude played over you\./.test(s5.text) && /your 4 notes/.test(s5.text) && /Claude’s/.test(s5.text) && s5.state === 'done', `keeping a take: "${(s5.text || '').replace(/^.*?Claude played/, 'Claude played').slice(0, 140)}"`);
  T.ok(s5.notes.includes('you') && s5.notes.includes('claude'), `take one is warm, take two cool, on one clip (${s5.notes.join(', ')})`);
  await shot('share-coach-done');
  await page.click('.ob .ew-btn-primary');
  await page.waitForTimeout(300);
  T.ok(!(await page.$('.ob')) && !(await page.evaluate(() => window.overdub.onboard.active)), 'Done closes it, and it\'s remembered as done');
  // let the demo agent finish its turn before closing
  await page.waitForFunction(() => !window.overdub.agent.busy, null, { timeout: 20000 }).catch(() => {});
  T.ok(realErrors(errors).length === 0, 'no page errors (coach)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});
block(async (T) => {
  // ?coach forces it; Skip moves on; the old cue cards come back where you left off; closing is remembered
  const { page, errors, close, shot } = await open('/app/', { query: 'demo&coach', width: 390, height: 844 });
  await ready(page);
  await page.waitForSelector('.ob', { timeout: 5000 });
  const a = await page.evaluate(() => ({ step: window.overdub.onboard.step, w: document.documentElement.scrollWidth, r: document.querySelector('.ob').getBoundingClientRect().right }));
  T.ok(a.step === 'listen' && a.w <= 390 && a.r <= 390, '?coach starts it under webdriver; at 390 px it fits');
  await shot('share-coach-390');
  // (at 390 px the card is the one-line strip, touch or not: a tap on its line unfolds the whole card, with Skip)
  if (await page.$('.ob.ob-strip')) await page.click('.ob.ob-strip .ob-t');
  await page.click('.ob-skip');
  const b = await page.evaluate(() => ({ step: window.overdub.onboard.step, saved: window.overdub.onboard.state }));
  T.ok(b.step === 'take' && b.saved.state === 'on' && b.saved.step === 'take', 'Skip moves to the next step, and where you are is remembered');
  await page.evaluate(() => { const o = window.overdub.onboard; o.stop(); });
  const c = await page.evaluate(() => ({ active: window.overdub.onboard.active, state: window.overdub.onboard.state.state, again: window.overdub.onboard.start() }));
  T.ok(!c.active && c.state === 'dismissed' && c.again === false, 'closing it is remembered: it won\'t start again on its own');
  await page.evaluate(() => localStorage.setItem('overdub:onboard', JSON.stringify({ state: 'on', step: 'keep' })));
  const d = await page.evaluate(() => { window.overdub.onboard.start({ force: true }); return window.overdub.onboard.step; });
  await page.evaluate(() => { window.overdub.onboard.stop(); localStorage.setItem('overdub:onboard', JSON.stringify({ state: 'on', step: 'ask' })); window.overdub.onboard.start({ force: true }); });
  const d2 = await page.evaluate(() => window.overdub.onboard.step);
  T.ok(d === 'keep' && d2 === 'take', `a tour left half-way resumes where it was (${d}); at "ask" with no take of yours in the song, it goes back to take one (${d2})`);
  // the Song menu can start it again
  await page.evaluate(() => window.overdub.onboard.stop());
  await page.click('.sm-btn');
  const has = await page.$$eval('.sm-i b', (els) => els.map((e) => e.textContent).includes('Take one'));
  T.ok(has, 'the Song menu has "Take one" to run it again');
  T.ok(realErrors(errors).length === 0, 'no page errors (coach, phone)' + (realErrors(errors).length ? ': ' + realErrors(errors).join(' | ') : ''));
  await close();
});

/* ================================================================ 5. playing together live */
block(async (T) => {
  const { page: ann, browser, errors, close, shot } = await open('/app/', { query: 'demo' });
  await ready(ann);
  await ann.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await ann.click('.sm-btn');
  await ann.click('.sm-live');
  await ann.fill('.lv-sheet .sh-name', 'Ann');
  await ann.click('.lv-start');
  await ann.waitForFunction(() => window.__copied);
  const live = await ann.evaluate(() => window.__copied);
  const sam = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const samErrors = [];
  sam.on('pageerror', (e) => samErrors.push('pageerror: ' + (e && e.stack || e)));
  await sam.goto(live);
  await ready(sam);
  await sam.fill('.lv-name', 'Sam');
  await sam.click('.lv-join');
  await sam.waitForFunction(() => window.overdub.live.state === 'on', null, { timeout: 15000 });
  await ann.waitForFunction(() => /Sam is in/.test(document.querySelector('.lv-row')?.textContent || ''));
  T.ok(/#live=/.test(live) && await sam.evaluate(() => /with Ann/.test(document.querySelector('.lv-row').textContent)), 'the live link puts Sam in Ann\'s song, and each strip names the other');

  const edit = (p, ops, o = {}) => p.evaluate(([a, b]) => window.overdub.store.dispatch(a, b).ok, [ops, o]);
  await edit(ann, { type: 'project.set', patch: { tempo: 97 } });
  await edit(sam, [{ type: 'track.add', ref: 't', track: { name: 'Sam bass', kind: 'instrument', instrument: { device: 'core.bass', params: {} } } }, { type: 'clip.add', track: '$t', clip: { kind: 'notes', start: 0, length: 4, notes: 'C2@0:1' } }], { label: 'walk the bass' });
  await edit(sam, { type: 'device.define', device: { id: 'sam.hush', name: 'Hush', kind: 'effect', params: [], kernel: 'return { process(L, R, n) {} };' } });
  await ann.waitForFunction(() => window.overdub.trust.held().length, null, { timeout: 10000 });
  await sam.waitForFunction(() => window.overdub.store.get().tempo === 97, null, { timeout: 10000 });
  const at = await ann.evaluate(() => ({ by: window.overdub.store.get().tracks.find((t) => t.name === 'Sam bass')?.clips[0].notes[0].by || '', ask: document.querySelector('.sh-held')?.textContent || '' }));
  T.ok(/^guest:sam-/.test(at.by) && /an effect Sam wrote: Hush/.test(at.ask), `both hear each other's edits: Sam's part is signed ${at.by}, and Sam's device waits for Ann's say`);
  await shot('share-live');

  // a take from each: the clip crosses, then the sound behind it
  const record = (p, hz) => p.evaluate(async (f) => {
    const { engine, store } = window.overdub, id = `a_take${f}`, x = Float32Array.from({ length: 48000 * 8 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / 48000));
    await engine.assets.put(id, { sr: 48000, channels: [x] });
    store.dispatch([{ type: 'asset.add', asset: { id, kind: 'audio', name: 'Take', sr: 48000, channels: 1, duration: 8 } }, { type: 'track.add', ref: 'v', track: { name: `Take ${f}`, kind: 'audio' } }, { type: 'clip.add', track: '$v', clip: { kind: 'audio', asset: id, start: 0, length: 8 } }]);
  }, hz);
  const heard = async (p, hz) => {
    await p.waitForFunction((f) => window.overdub.engine.assets.peek(`a_take${f}`), hz, { timeout: 20000 });
    return p.evaluate(async (f) => {
      const { engine, store } = window.overdub, id = `a_take${f}`;
      const b = await engine.render({ from: 0, to: 4, tracks: [store.get().tracks.find((t) => t.name === `Take ${f}`).id] }), x = b.getChannelData(0);
      let sum = 0;
      for (const v of x) sum += v * v;
      const kept = await new Promise((r) => { const q = indexedDB.open('overdub-assets'); q.onsuccess = () => { const g = q.result.transaction('assets').objectStore('assets').getKey(id); g.onsuccess = () => { q.result.close(); r(!!g.result); }; }; });
      return { db: 10 * Math.log10(sum / x.length), kept };
    }, hz);
  };
  await record(ann, 220);
  await record(sam, 330);
  const [annOwn, samGot, annGot] = [await heard(ann, 220), await heard(sam, 220), await heard(ann, 330)];
  T.ok(samGot.db > -30 && Math.abs(samGot.db - annOwn.db) < 0.01 && annGot.db > -30, `a take sounds the same in both studios (${annOwn.db.toFixed(2)} and ${samGot.db.toFixed(2)} dBFS RMS)`);
  T.ok(annGot.kept && !samGot.kept, 'the host stores what a guest records; a guest only holds the host\'s, until they keep the song');

  // Sam presses Play and Stop for both; with Shared play off, Ann's playhead is Ann's
  const both = (on) => Promise.all([ann, sam].map((p) => p.waitForFunction((x) => window.overdub.engine.playing === x, on, { timeout: 10000 })));
  await sam.evaluate(() => window.overdub.transport.playStop());
  await both(true);
  await ann.waitForTimeout(800);
  const when = Date.now() + 100;
  const places = await Promise.all([ann, sam].map((p) => p.evaluate((t) => { const e = window.overdub.engine; return e.beatToSec(e.beatAt(t - performance.timeOrigin)); }, when)));
  await sam.evaluate(() => window.overdub.transport.playStop());
  await both(false);
  await ann.keyboard.press('Escape');   // (the sheet the link came from)
  await ann.click('.lv-step');
  await sam.evaluate(() => window.overdub.transport.playStop());
  await sam.waitForFunction(() => window.overdub.engine.playing);
  await ann.waitForTimeout(600);
  const alone = await ann.evaluate(() => !window.overdub.engine.playing);
  await sam.evaluate(() => window.overdub.transport.playStop());
  await ann.click('.lv-step');
  T.ok(Math.abs(places[0] - places[1]) < 0.06 && alone, `Sam's Play plays for both, ${Math.round(Math.abs(places[0] - places[1]) * 1000)} ms apart, and Sam's Stop stops both; with Shared play off Ann isn't moved (${alone})`);

  await ann.waitForTimeout(700);   // (the autosave: half a second)
  await ann.reload();
  await ready(ann);
  await edit(sam, { type: 'project.set', patch: { tempo: 111 } });
  await ann.waitForFunction(() => window.overdub.store.get().tempo === 111, null, { timeout: 15000 });
  T.ok(await ann.evaluate(() => window.overdub.live.host), 'the host\'s reload picks the session up, and Sam\'s next edit lands');

  // Jo joins, and Ann takes Jo out: the link changes under Sam, who stays, and Jo's no longer opens the song
  const jo = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await jo.goto(live);
  await ready(jo);
  await jo.fill('.lv-name', 'Jo');
  await jo.click('.lv-join');
  await ann.waitForFunction(() => window.overdub.live.people.length === 3, null, { timeout: 15000 });
  await ann.click('.sm-btn');
  await ann.click('.sm-live');
  await ann.locator('.lv-who', { hasText: 'Jo' }).locator('.lv-out').click();
  await jo.waitForFunction(() => window.overdub.live.state === 'off', null, { timeout: 15000 });
  await sam.waitForFunction((was) => location.href !== was && window.overdub.live.state === 'on', live, { timeout: 15000 });
  await edit(sam, { type: 'project.set', patch: { tempo: 123 } });
  await ann.waitForFunction(() => window.overdub.store.get().tempo === 123, null, { timeout: 15000 });
  const links = [await ann.evaluate(() => window.overdub.live.link), await sam.evaluate(() => location.href)];
  await jo.goto('about:blank');
  await jo.goto(live);
  await ready(jo);
  await jo.click('.lv-join');
  await jo.waitForTimeout(1500);
  T.ok(links[0] === links[1] && links[0] !== live && await jo.evaluate(() => window.overdub.live.state) === 'joining' && await ann.evaluate(() => window.overdub.live.people.length) === 2,
    'Remove takes Jo out for good: Sam moved to the new link and still plays along, and the old one opens nothing');

  await sam.click('.lv-leave');
  await sam.waitForFunction(() => window.overdub.live.state === 'off');
  const home = await sam.evaluate(() => ({ bass: JSON.stringify(window.overdub.store.get()).includes('Sam bass'), listening: window.overdub.share.listening, hash: location.hash, take: !!window.overdub.engine.assets.peek('a_take220') }));
  T.ok(!home.take, 'and Ann\'s take went with the song');
  T.ok(!home.bass && !home.listening && !home.hash, 'Leave puts Sam back in their own song, as it was');
  T.ok(!realErrors(errors).length && !samErrors.length, 'no page errors (live)' + [...realErrors(errors), ...samErrors].join(' | '));
  await close();
});

let linkMade;
const sender = new Promise((r) => { linkMade = r; });
const thrown = await Promise.all(LANES.map(async (lane) => {
  try {
    for (const i of lane) {
      if (NEEDS_LINK.includes(i)) await sender;
      try { await blocks[i].fn(blocks[i].h); } finally { if (i === 0) linkMade(); }
    }
  } catch (e) { return e; }
}));
for (const x of said) if (typeof x === 'string') console.log(x); else for (const [c, m] of x.lines) T.ok(c, m);
if (thrown.some(Boolean)) throw thrown.find(Boolean);
T.done();
process.exit(process.exitCode || 0);
