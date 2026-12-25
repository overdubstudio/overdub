// Overdub outside Chrome [compat]: what a browser's engine can break, in Chromium, WebKit (Safari) and Firefox at once.
// What is the same JavaScript in all three is checked once, in Chromium, by the other suites. In each engine:
//   the studio    boots with no errors, its CSS and colours there; the first gesture starts the audio; every pane opens;
//                 the FFT and the convolver compute Node's doubles; every device with nothing to download, and one with
//                 a sampled kit, renders finite sound; a new kernel compiles; the song plays, on its meter, while a take
//                 records from the fake input; a share link is packed there and read in Node; a reload brings back the
//                 song, the kernel and the recording; Sketch says so where there is no Web MIDI
//   its policy    (docs/SECURITY.md) no violation in all of that, every worklet module a file on the site, no other host
//                 asked for anything; an injected inline script, an <iframe srcdoc> with a data: script and a worklet
//                 from a data: or blob: URL are refused
//   the pages     the landing page and its film (Range requests); the community shelf's gallery, a clip from a blob: URL.
//                 library.html and gallery.html under their policies: Chromium
// And an iPhone's engine (webkit-phone: WebKit, touch, 390x664 and on its side): the sizes tools/phone-test.js holds
// Chromium to (tools/phone-kit.js), the sheet's handle, play by finger, a share link's ask. The journeys are phone-test's.
//
//   node tools/compat-test.js                        all four: chromium, webkit, firefox, webkit-phone
//   node tools/compat-test.js webkit firefox         some of them (also BROWSERS=webkit,firefox)
//
// WebKit and Firefox come from Playwright's cache (~/Library/Caches/ms-playwright/webkit-*, firefox-*). Missing one?
//   node <playwright-core>/cli.js install webkit firefox      (the playwright-core tools/pw.js resolves)
// A browser that isn't installed is reported and skipped, not failed, unless REQUIRE_ALL=1.
// Screenshots: tools/.out/compat-<browser>-*.png
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { startServer, ready, byteRange, addRoute } from '../server/serve.js';
import { OUTDIR, tally, QUIET, TEXT } from './pw.js';
import { band, floor, short, topBar } from './phone-kit.js';
import { FIXED_TWIDDLES_SHA, FIXED_CONVOLUTION_SHA } from './fixtures/convolve-fixed.js';
import * as Share from '../app/src/core/share.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import { demoProject } from '../app/src/core/demo.js';

const require = createRequire(import.meta.url);
// The browsers run side by side (each its own browser, context and pages; they share only the server). What each one
// checks is held in its own list and printed in one piece, in the order asked for, when it is done.
const tallied = tally('compat');
const held = new AsyncLocalStorage();
const T = {
  ok(cond, msg) { const h = held.getStore(); if (!h) return tallied.ok(cond, msg); h.push(['ok', cond, msg]); return !!cond; },
  note(msg) { const h = held.getStore(); if (!h) return tallied.note(msg); h.push(['note', msg]); },
  done: () => tallied.done(),
};
const flush = (h) => { for (const [k, ...a] of h) tallied[k](...a); };
const ALL = ['chromium', 'webkit', 'firefox', 'webkit-phone'];
const want = (process.argv.slice(2).length ? process.argv.slice(2) : (process.env.BROWSERS || ALL.join(',')).split(',')).map((s) => s.trim()).filter(Boolean);
const HEADED = !!process.env.HEADED;
const ignorable = (e) => /Failed to load resource|favicon|net::ERR|fonts\.g|NS_BINDING_ABORTED|the server responded with a status of 404/.test(e);

// ------------------------------------------------------------------------------------------------ the browsers
// Same resolution as tools/pw.js (PLAYWRIGHT_CORE, then a local install, then the copy already on this machine).
function findPlaywright() {
  const tries = [process.env.PLAYWRIGHT_CORE, 'playwright-core', path.join(os.homedir(), 'Code/xenobotany/node_modules/playwright-core')].filter(Boolean);
  for (const t of tries) { try { return require(t); } catch { /* next */ } }
  throw new Error('playwright-core not found: set PLAYWRIGHT_CORE or `npm i --no-save playwright-core`');
}
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const cands = [];
  if (fs.existsSync(base)) for (const d of fs.readdirSync(base)) {
    if (d.startsWith('chromium_headless_shell')) cands.push(path.join(base, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'));
    if (d.startsWith('chromium-')) cands.push(path.join(base, d, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'), path.join(base, d, 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium'));
  }
  return cands.find((p) => fs.existsSync(p));
}

// Launch one engine with the flags each needs for audio without a gesture and a fake microphone:
//   chromium: --autoplay-policy=no-user-gesture-required, --use-fake-ui-for-media-stream, --use-fake-device-for-media-stream
//   webkit:   Playwright's WebKit has mock capture devices; granting 'microphone' answers getUserMedia with
//             "Mock audio device 1". Autoplay has no switch: an AudioContext made without a gesture is "interrupted"
//             (Safari's own state) until the first click, so the checks click once, like a person would.
//   firefox:  prefs: media.navigator.streams.fake (a fake mic), media.navigator.permission.disabled (no prompt),
//             media.autoplay.default=0 + media.autoplay.block-webaudio=false (sound without a gesture).
//             On Linux it plays through PulseAudio, and with no sound server its AudioContext never starts (the demo
//             silent, the take empty). FIREFOX_PULSE_SERVER names one for Firefox alone (CI starts one with a null
//             sink): Chromium's checks are timed against its own fake output and fail through PulseAudio.
async function launch(kind) {
  const pw = findPlaywright();
  const phone = kind.endsWith('-phone');
  const engine = kind.replace(/-phone$/, '');
  const ctxOpts = phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: engine !== 'firefox' }
    : { viewport: { width: 1440, height: 900 } };
  let browser;
  if (engine === 'chromium') {
    const args = ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...QUIET, ...TEXT];
    browser = await pw.chromium.launch({ headless: !HEADED, executablePath: HEADED ? undefined : findChromium(), args });
    ctxOpts.permissions = ['microphone'];
  } else if (engine === 'webkit') {
    browser = await pw.webkit.launch({ headless: !HEADED });
    ctxOpts.permissions = ['microphone'];
  } else if (engine === 'firefox') {
    browser = await pw.firefox.launch({
      headless: !HEADED,
      ...(process.env.FIREFOX_PULSE_SERVER && { env: { ...process.env, PULSE_SERVER: process.env.FIREFOX_PULSE_SERVER } }),
      firefoxUserPrefs: {
        'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true,
        'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0, 'media.autoplay.block-webaudio': false,
        'dom.webmidi.enabled': true, 'midi.testing': false,
      },
    });
  } else throw new Error('unknown browser ' + kind);
  const context = await browser.newContext(ctxOpts);
  return { browser, context, phone, engine, ctxOpts };
}

async function openPage(b, base, route, size = null) {
  const page = await b.context.newPage();
  if (size) await page.setViewportSize(size);
  const errors = [], warns = [];
  // every request the page makes to a host other than the site's: none (fonts included: they're the site's own)
  const offsite = [];
  page.on('request', (r) => { try { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.host !== new URL(base).host) offsite.push(u.host + u.pathname.slice(0, 40)); } catch { /* data:, blob: */ } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e && (e.stack || e.message) || e)));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error') errors.push('console: ' + t);
    else if (m.type() === 'warning' && /^overdub:/.test(t)) warns.push(t);
  });
  page.setDefaultTimeout(60000);
  // every content security policy violation, from the first byte (the pages' policies: app/index.html says why), and
  // every worklet module the page loads (Chromium raises no violation for a refused one: addModule just rejects)
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${String(e.blockedURI).slice(0, 80)} (${String(e.sourceFile || '').replace(/^.*\/app\//, 'app/')}:${e.lineNumber})`));
    window.__worklets = [];
    if (window.AudioWorklet) {
      const add = AudioWorklet.prototype.addModule;
      AudioWorklet.prototype.addModule = function (url, o) { window.__worklets.push(String(url)); return add.call(this, url, o); };
    }
  });
  await page.goto(base + route, { waitUntil: 'load' });
  return { page, errors, warns, offsite };
}
const hostsOf = (offsite) => [...new Set(offsite.map((x) => x.split('/')[0]))].join(', ');
const real = (errs) => errs.filter((e) => !ignorable(e));
const list = (a, n = 3) => (a.length ? ': ' + a.slice(0, n).join(' | ').slice(0, 600) : '');

// The page's policy, after the session the checks above ran: the violations it raised (none, or a browser refused
// something the studio does), then whether it is in force at all: a script added inline, as an injection would add
// one, must not run. Then what markup alone could run if it got into the page (no script of its own): an
// <iframe srcdoc> whose script is a data: URL runs on this origin, the API key's, wherever script-src allows data:
// (srcdoc), and worklet modules made from strings (wdata, wblob). (Last thing on a page: each refusal is a console
// error of its own.)
async function policy(page) {
  return page.evaluate(async () => {
    const seen = window.__csp.slice();
    const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    const s = document.createElement('script');
    s.textContent = 'window.__inlineRan = true';
    document.head.append(s);
    await new Promise((r) => setTimeout(r, 100));
    const refused = window.__csp.length > seen.length;
    window.__srcdocRan = false;
    const box = document.createElement('div');
    box.innerHTML = `<iframe srcdoc="<script src='data:text/javascript,top.__srcdocRan = true'></script>"></iframe>`;
    const frame = box.firstElementChild;
    const loaded = new Promise((r) => { frame.addEventListener('load', () => r(true), { once: true }); setTimeout(() => r(false), 5000); });
    document.body.append(box);
    const srcdocLoaded = await loaded;
    await new Promise((r) => setTimeout(r, 200));
    box.remove();
    const c = new OfflineAudioContext(1, 128, 44100);
    const add = (u) => c.audioWorklet.addModule(u).then(() => true, () => false);
    const proc = (n) => `registerProcessor('${n}', class extends AudioWorkletProcessor { process() { return false; } })`;
    const wdata = await add('data:text/javascript;charset=utf-8,' + encodeURIComponent(proc('policy-a')));
    const wblob = await add(URL.createObjectURL(new Blob([proc('policy-b')], { type: 'text/javascript' })));
    return { seen, first: !!meta && document.head.firstElementChild === meta, ran: !!window.__inlineRan, refused,
      srcdoc: !!window.__srcdocRan, srcdocLoaded, wdata, wblob };
  });
}
// what the srcdoc and string-worklet probes found, for a check's message
const probes = (pol) => `an <iframe srcdoc> with a data: script ${pol.srcdoc ? 'RAN' : pol.srcdocLoaded ? 'loaded and did not run' : 'did not run (it never loaded)'}; a worklet module from a data: URL ${pol.wdata ? 'loaded' : 'refused'}, from a blob: URL ${pol.wblob ? 'loaded' : 'refused'}`;

// ------------------------------------------------------------------------------------------------ the studio, desktop
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const booted = (page) => page.waitForSelector('html[data-ready="1"]', { state: 'attached', timeout: 45000 }).then(() => true, () => false);
const awake = (page) => until(page, () => window.overdub.engine.ctx?.state === 'running');
async function studio(b, base, tag) {
  const { page, errors, warns, offsite } = await openPage(b, base, '/app/?demo&autostart&agent=mock&fast');
  const E = (fn, arg) => page.evaluate(fn, arg);
  if (!await booted(page)) { T.ok(false, `${tag}: the studio boots${list([...warns, ...real(errors)])}`); await page.close(); return; }
  const look = await E(async () => {
    const k = await import('/app/src/ui/arrange-kit.js'), cols = window.overdub.store.get().tracks.map((t) => k.resolveColor(t.color));
    const css = [['selector(:has(a))'], ['container-type: inline-size'], ['color', 'color-mix(in srgb, red 50%, blue)']].filter((a) => !CSS.supports(...a)).map(String);
    // (the tokens' colours and not the fallback: the stylesheets were in before the canvases read them)
    return { css, tokens: new Set(cols).size >= 4 && !cols.includes('#b190f2') };
  });
  T.ok(!warns.length && !look.css.length && look.tokens, `${tag}: the studio boots, every module started, its CSS supported and its colours read from the tokens${list([...warns, ...look.css, ...(look.tokens ? [] : ['the fallback colours'])])}`);

  // the first gesture (autostart has made the audio context without one: WebKit leaves it "interrupted" till then)
  if (await page.isVisible('.ar-welcome-x')) await page.click('.ar-welcome-x', { timeout: 5000 }).catch(() => {});
  else await page.mouse.click(700, 880);
  const runs = await awake(page);
  const st = await E(() => ({ state: window.overdub.engine.ctx?.state, sr: window.overdub.engine.ctx?.sampleRate, worklet: !!window.overdub.engine.ctx?.audioWorklet }));
  T.ok(runs && st.worklet, `${tag}: audio runs after the first gesture (${st.state}, ${st.sr} Hz)`);

  // dsp.fft and dsp.convolver: the same doubles in this engine as in Node (the pinned hashes, tools/convolver-test.js)
  const conv = await E(async () => {
    const c = await import('/app/src/kernel/convolve.js'), f = await import('/tools/fixtures/convolve-fixed.js');
    const hex = async (a) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', a.buffer))].map((x) => x.toString(16).padStart(2, '0')).join('');
    return { tw: await hex(f.fixedTwiddles(c.fft)), cv: await hex(f.fixedConvolution(c.convolver)) };
  });
  T.ok(conv.tw === FIXED_TWIDDLES_SHA && conv.cv === FIXED_CONVOLUTION_SHA, `${tag}: the FFT's twiddles and a fixed convolution hash as they do in Node (${conv.tw.slice(0, 12)}, ${conv.cv.slice(0, 12)})`);

  // the devices, on an OfflineAudioContext, where their worklet modules load too: every built-in, showcase and library one
  // that brings no samples, and the flute (its kit's download, hash and unpacking are the browser's); of the guitar gear,
  // a pedal for each of its worklet modules and three amps (all of it, at its levels: tools/guitar-test.js)
  const devs = await E(async () => {
    const R = await import('/app/src/devices/registry.js');
    const mods = new Set(), amps = [];
    const all = R.listDevices().filter((d) => {
      if (d.data) return d.id === 'core.flute';
      if (d.id.startsWith('amp.')) return amps.push(d.id) <= 3;
      if (!d.id.startsWith('pedal.')) return true;
      const news = Object.keys(d.worklets || {}).filter((n) => !mods.has(n));
      for (const n of news) mods.add(n);
      return news.length > 0;
    }), bad = [], quiet = [], SR = 44100, t0 = performance.now();
    let i = 0;
    async function one(d) {
      const c = new OfflineAudioContext(2, Math.round(SR * 0.4), SR), inst = await R.instantiate(c, d.id, { uid: 'compat-' + (i++), params: {} });
      await inst.ready;
      if (d.kind === 'instrument') { for (const p of [38, 69]) { inst.noteOn(p, 0.8, 0.02); inst.noteOff?.(p, 0.2); } inst.output.connect(c.destination); }
      else {
        const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 110; g.gain.value = 0.25;
        o.connect(g); g.connect(inst.input); inst.output.connect(c.destination); o.start(0);
      }
      const r = await c.startRendering();
      let pk = 0;
      for (let ch = 0; ch < 2; ch++) for (const v of r.getChannelData(ch)) if (!Number.isFinite(v)) return NaN; else if (Math.abs(v) > pk) pk = Math.abs(v);
      try { inst.dispose(); } catch { /* fine */ }
      return pk;
    }
    const queue = all.slice();
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const d = queue.shift();
        try {
          const go = () => Promise.race([one(d), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 20000))]);
          const pk = await go();
          if (Number.isNaN(pk)) bad.push(d.id + ' NaN'); else if (pk < 1e-5) quiet.push(d.id);
        } catch (e) { bad.push(d.id + ' ' + (e && e.message || e)); }
      }
    }));
    // (a silent one is rendered again by itself, twice at most: a render waits 2 s and no more for a kernel to have its
    // notes, kernel/host.js offlineBarrier, and six at once on a busy machine can take longer)
    for (const id of quiet.splice(0)) { let pk = 0; for (let k = 0; k < 2 && pk < 1e-5; k++) pk = await one(R.getDevice(id)); if (!(pk >= 1e-5)) quiet.push(id); }
    return { n: all.length, bad, quiet, ms: Math.round(performance.now() - t0) };
  });
  T.ok(devs.n > 70 && !devs.bad.length && !devs.quiet.length, `${tag}: ${devs.n} devices render finite sound${list([...devs.bad, ...devs.quiet.map((d) => d + ' is silent')], 6)} (${devs.ms} ms)`);

  // a kernel written now, onto the bass: compiled, checked and run by this engine
  const kern = await E(async () => {
    const o = window.overdub, r = await o.tools.run('define_device', { device: { id: 'claude.compat-tilt', name: 'Compat Tilt', kind: 'effect', cat: 'eq', blurb: 'a one-pole tilt, for the compat check',
      params: [{ key: 'tilt', label: 'TILT', min: -1, max: 1, def: 0.3 }],
      kernel: '({ create({ sr, dsp }) { let zl = 0, zr = 0; return { process(L, R, n, p) { const a = 0.2; for (let i = 0; i < n; i++) { zl += a * (L[i] - zl); zr += a * (R[i] - zr); L[i] = L[i] + p.tilt * (L[i] - zl); R[i] = R[i] + p.tilt * (R[i] - zr); } } }; } })' } }, { by: 'claude' });
    const t = o.store.get().tracks.find((x) => x.name === 'Bass'), put = o.store.dispatch({ type: 'insert.add', track: t.id, insert: { device: 'claude.compat-tilt' } }, { by: 'you' });
    await o.engine.settled?.();
    return { ok: !r.error && r.ok !== false && put.ok, e: r.error || put.error || (r.report?.errors || r.errors || []).join?.('; ') || '' };
  });
  T.ok(kern.ok, `${tag}: a new kernel compiles through define_device, onto a track${kern.e ? ': ' + kern.e : ''}`);

  // (Seen twice in Chromium on a very busy machine: beat 0.00 and an empty take with the meter up. An output latency
  // reported seconds too long does exactly that, so the line says what was reported.)
  // live: the song plays, heard on its meter, while the input's worklet (src/input/cap-worklet.js) records the fake mic
  const live = await E(async () => {
    const o = window.overdub, out = {}, w = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      await Promise.race([o.input.audio.open(), w(5000)]);
      const t = o.store.get().tracks.find((x) => x.kind === 'audio');
      await o.input.audio.record({ track: t.id, countIn: 0 });
      out.peak = -200;
      let got = 0;
      const off = o.input.audio.listen((m) => { got += m.d?.[0]?.length || 0; }), t0 = performance.now();
      // (till 1.8 s has come in from the input: a take is as long as what arrived, however busy the machine is)
      while (got < 1.8 * o.engine.ctx.sampleRate && performance.now() - t0 < 20000) { await w(50); out.late = Math.max(out.late || 0, o.engine.ctx.outputLatency || 0); out.peak = Math.max(out.peak, o.engine.meters.master.peak); }
      out.took = Math.round(performance.now() - t0); out.got = got;
      out.playing = o.engine.playing; out.beat = o.engine.beat;
      out.missing = o.store.get().tracks.flatMap((x) => [...(x.instrument && !o.engine.instance(x.id, 'instrument') ? [`${x.name}: its instrument`] : []), ...x.inserts.filter((f) => !o.engine.instance(x.id, f.id)).map((f) => `${x.name}: ${f.device}`)]);
      const res = await o.input.audio.stopRecord();
      off();
      o.engine.stop();
      out.asset = res?.asset;
    } catch (e) { out.err = String(e?.message || e); }
    out.said = [o.input.audio.state.error, ...(out.asset ? [] : [...document.querySelectorAll('.ew-toast')].map((t) => t.innerText))].filter(Boolean).join(' | ');
    return out;
  });
  const heard = (asset) => E(async (a) => { const buf = a && await window.overdub.engine.assets.get(a); if (!buf) return { secs: 0, db: -200 }; let pk = 0; for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) pk = Math.max(pk, Math.abs(v)); return { secs: buf.duration, db: pk > 0 ? 20 * Math.log10(pk) : -200 }; }, asset);
  const take = await heard(live.asset);
  T.ok(live.playing && live.beat > 1 && live.peak > -50 && !live.missing.length, `${tag}: the song plays live, every device in it up (beat ${live.beat?.toFixed(2)}, master peak ${live.peak?.toFixed(1)} dBFS; output latency up to ${Math.round((live.late || 0) * 1000)} ms, ${live.got} samples in from the input in ${live.took} ms)${list(live.missing || [])}${live.err ? ' ' + live.err : ''}`);
  T.ok(take.secs > 1.5 && take.db > -60, `${tag}: and a take records from the fake input beside it (${take.secs.toFixed(1)} s, peak ${take.db.toFixed(1)} dBFS)${live.said ? ' (says: ' + live.said + ')' : ''}`);

  // every pane opens; Sketch's Play it says what to do where the browser has no Web MIDI (Safari)
  const panes = await E(async () => {
    const o = window.overdub, bad = [], frame = () => new Promise((r) => requestAnimationFrame(r));
    for (const r of ['left', 'right', 'bottom']) o.ui.setOpen(r, true);
    o.ui.select({ track: o.store.get().tracks.find((t) => t.inserts.length > 1).id });
    const ids = [...document.querySelectorAll('.ew-tab')].map((t) => t.id.replace('ew-tab-', ''));
    for (const id of ids) { o.ui.show(id); await frame(); await frame(); const r = document.querySelector(`[data-panel="${id}"]`)?.getBoundingClientRect(); if (!r || r.width < 100 || r.height < 60) bad.push(`${id} is ${r ? `${Math.round(r.width)}x${Math.round(r.height)}` : 'missing'}`); }
    if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
    o.ui.show('arranger'); o.ui.show('sketch'); document.querySelector('.sk-mode[data-mode="play"]').click(); await frame(); await frame();
    return { n: ids.length, bad, midi: !!navigator.requestMIDIAccess, says: document.querySelector('.sk-midinote')?.innerText || '' };
  });
  T.ok(panes.n >= 10 && !panes.bad.length && (panes.midi || /MIDI keyboard/.test(panes.says)), `${tag}: all ${panes.n} panes open; Web MIDI is ${panes.midi ? 'there' : `absent, and Sketch ${panes.says ? `says so ("${panes.says}")` : 'says nothing'}`}${list(panes.bad)}`);

  // a share link: packed by this browser's own deflate, read by Node's
  const packed = await E(async () => { const S = await import('/app/src/core/share.js'), p = window.overdub.store.get(); return { hash: (await S.encodeShare(p, { from: { name: 'Sam' } })).hash, notes: p.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes || [])).length }; });
  const got = await Share.decodeShare(packed.hash).catch((e) => ({ err: String(e?.message || e) }));
  const notes = (got.song || got.project)?.tracks?.flatMap((t) => t.clips.flatMap((c) => c.notes || [])).length;
  T.ok(notes === packed.notes && got.from?.name === 'Sam', `${tag}: a share link packed here opens in Node, all ${packed.notes} notes${got.err ? ': ' + got.err : ''}`);

  // what this session loaded and tripped, before the reload wipes the page's own record of it
  const mods = await E(() => { const all = [...new Set(window.__worklets)].map((u) => new URL(u, location.href)); return { off: all.filter((u) => u.origin !== location.origin || !u.pathname.startsWith('/app/')).map((u) => u.href.slice(0, 60)), paths: all.map((u) => u.pathname.replace('/app/', '')), csp: window.__csp.slice() }; });
  const gone = ['src/kernel/processor.js', 'src/devices/worklets/end.js', 'src/input/cap-worklet.js'].filter((p) => !mods.paths.includes(p)), pedals = mods.paths.filter((p) => p.startsWith('src/devices/guitar/gear/worklets/')).length;
  T.ok(!mods.off.length && !gone.length && pedals >= 40, `${tag}: every worklet module loaded is a file on the studio's origin (${mods.paths.length}, ${pedals} of them the pedals')${list([...mods.off, ...gone.map((p) => 'not ' + p)], 4)}`);

  // the reload: this browser's storage gives back the song exactly, the kernel and the recording (IndexedDB)
  const song = () => E(() => JSON.stringify(window.overdub.store.get()));
  await E(() => window.overdub.store.dispatch({ type: 'project.set', patch: { title: 'Kept Here', tempo: 101 } }, { by: 'you' }));
  const was = await song();
  await page.goto(base + '/app/', { waitUntil: 'load' });
  const up = await booted(page);
  await page.mouse.click(700, 880);
  await awake(page);
  const back = await heard(live.asset), kept = await E(() => window.overdub.devices.getDevice('claude.compat-tilt')?.source || 'none'), now = await song();
  T.ok(up && now === was && kept === 'project' && back.secs > 0 && Math.abs(back.secs - take.secs) < 0.001 && Math.abs(back.db - take.db) < 0.1, `${tag}: a reload brings back the song exactly ("${JSON.parse(now).title}", ${now.length} characters${now === was ? '' : `, was ${was.length}`}), its kernel (${kept}) and the recording (${back.secs.toFixed(1)} s, ${back.db.toFixed(1)} dBFS)`);
  await page.screenshot({ path: path.join(OUTDIR, `compat-${tag}-studio.png`) });

  const errs = real(errors);
  T.ok(!errs.length, `${tag}: no console or page errors in the studio, before or after the reload${list(errs, 5)}`);
  const pol = await policy(page), seen = [...mods.csp, ...pol.seen];
  T.ok(!seen.length && pol.first && !pol.ran && pol.refused && pol.srcdocLoaded && !pol.srcdoc && !pol.wdata && !pol.wblob, `${tag}: the studio's policy: no violation in all of that; a script injected inline ${pol.ran ? 'RAN' : pol.refused ? 'refused' : 'not run, no violation'}; ${probes(pol)}${list(seen, 5)}`);
  T.ok(!offsite.length, `${tag}: the whole session asked no host but the site for anything, its fonts included${offsite.length ? ' (asked ' + hostsOf(offsite) + ')' : ''}`);
  await page.close();
}

// ------------------------------------------------------------------------------------------------ library and gallery
// The other two pages on the studio's origin (its localStorage, the API key in it) carry the policy too, their one
// inline script allowed by its hash: each runs, a kernel device plays in the library, and nothing is refused.
async function pages(b, base, tag) {
  {
    const { page, offsite } = await openPage(b, base, '/app/library.html');
    const ok = await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 }).then(() => true, () => false);
    if (ok) await page.click('.lb-hero h1').catch(() => {});   // a first gesture, for WebKit's audio
    const demo = ok ? await page.evaluate(async () => {
      const L = window.__library;
      await L.play('claude.night-bus');
      const c = L.cards.find((x) => x.dataset.id === 'claude.night-bus');
      L.stop();
      return { lufs: Number(c.dataset.lufs), hint: c.querySelector('.lb-hint').textContent };
    }) : null;
    const pol = await policy(page);
    T.ok(ok && Number.isFinite(demo?.lufs) && demo.lufs > -40 && !pol.seen.length && pol.first && !pol.ran && pol.refused,
      `${tag}: library.html runs under its policy (its script by hash), renders a kernel device's demo (${demo ? demo.lufs + ' LUFS' : 'never ready'}) and refuses an injected inline script; no violation${list(pol.seen, 5)}`);
    T.ok(pol.srcdocLoaded && !pol.srcdoc && !pol.wdata && !pol.wblob, `${tag}: markup in library.html can't run script through its policy: ${probes(pol)}`);
    T.ok(!offsite.length, `${tag}: library.html asked no host but the site for anything, the faces' fonts included${offsite.length ? ' (asked ' + hostsOf(offsite) + ')' : ''}`);
    await page.close();
  }
  {
    const { page, offsite } = await openPage(b, base, '/app/gallery.html?size=both');
    const ok = await page.waitForFunction(() => window.__gallery?.ready, null, { timeout: 30000 }).then(() => true, () => false);
    const faces = await page.evaluate(() => window.__faces?.length || 0);
    const pol = await policy(page);
    T.ok(ok && faces > 100 && !pol.seen.length && pol.first && !pol.ran && pol.refused && pol.srcdocLoaded && !pol.srcdoc,
      `${tag}: gallery.html runs under its policy (its script by hash), draws ${faces} faces and refuses an injected inline script and a srcdoc's data: script; no violation${list(pol.seen, 5)}`);
    T.ok(!offsite.length, `${tag}: gallery.html asked no host but the site for anything${offsite.length ? ' (asked ' + hostsOf(offsite) + ')' : ''}`);
    await page.close();
  }
}

// ------------------------------------------------------------------------------------------------ the community shelf's gallery
// site/community/ is another page on the key's origin (docs/COMMUNITY-SHELF.md section 4): its policy is in force, its
// faces draw from an index, and a clip plays from a blob: URL in each browser. The index is a one-entry fixture served
// from memory as the studio's own copy (/app/community/), so nothing real is committed.
const SHELF_FIX = (() => {
  const sr = 8000, n = sr, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(3000 * Math.sin(2 * Math.PI * 330 * i / sr)), 44 + i * 2);
  const index = JSON.stringify({ format: 'overdub-community-index/1', built: { from: 'overdub-devices@test', at: '2026-10-05T00:00:00Z' }, repo: null,
    inputs: { strum: { seconds: 1, lufs: -18, clips: [{ src: 'clips/strum.wav', type: 'audio/wav' }] } }, revoked: [],
    devices: [{ id: 'test-person.slow-echo', name: 'Slow Echo', kind: 'effect', cat: 'time', blurb: 'Echoes for the test', tier: 'community', author: { handle: 'test-person', alias: null },
      agent: 'Claude', license: 'MIT-0', sha256: 'a'.repeat(64), added: '2026-10-05', look: { color: '#2f3b46', shape: 'box' },
      params: [{ key: 'mix', label: 'MIX', min: 0, max: 100, def: 30, unit: '%' }], presets: [], measured: { ok: true, deltaLU: 0, truePeak: -6, tail: 1, cpu: 1 },
      preview: { input: 'strum', seconds: 1, lufs: -18, wet: { clips: [{ src: 'clips/slow-echo.wav', type: 'audio/wav' }] }, dry: 'strum' },
      device: 'devices/test-person.slow-echo.overdub-device.json', source: { path: 'devices/test-person/slow-echo', commit: '249eac3', url: null } }] });
  return { 'community-index.json': ['application/json', index], 'clips/strum.wav': ['audio/wav', wav], 'clips/slow-echo.wav': ['audio/wav', wav] };
})();
addRoute('/app/community/', (req, res, url) => {
  const f = SHELF_FIX[url.pathname.slice('/app/community/'.length)];
  if (!f) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('no'); return true; }
  res.writeHead(200, { 'content-type': f[0], 'content-length': String(Buffer.byteLength(f[1])) });
  res.end(req.method === 'HEAD' ? undefined : f[1]);
  return true;
});
async function shelf(b, base, tag) {
  const { page, errors, offsite } = await openPage(b, base, '/site/community/');
  const ok = await page.waitForFunction(() => window.__community?.ready, null, { timeout: 30000 }).then(() => true, () => false);
  const faces = await page.evaluate(() => document.querySelectorAll('.cs-face [data-face]').length);
  let played = null;
  if (ok) {
    await page.click('.cs-entry[data-id="test-person.slow-echo"] .cs-play').catch(() => {});
    played = await page.waitForFunction(() => { const a = window.__community.player.audio; return a && a.currentTime > 0.05 && { blob: a.src.startsWith('blob:'), t: a.currentTime }; }, null, { timeout: 10000 }).then((h) => h.jsonValue(), () => null);
    await page.evaluate(() => window.__community.stop());
  }
  // (the page probes for the shared reader, app/src/devices/community.js, until Work package 1 lands: Firefox reports
  // the missing module as a disallowed MIME type)
  const readerThere = fs.existsSync(new URL('../app/src/devices/community.js', import.meta.url));
  const errs = real(errors).filter((e) => readerThere || !/devices\/community\.js[\s\S]*MIME type/.test(e));
  await page.screenshot({ path: path.join(OUTDIR, `compat-${tag}-community.png`) });
  const pol = await policy(page);
  T.ok(ok && faces === 1 && played?.blob && !errs.length && !pol.seen.length && pol.first && !pol.ran && pol.refused && pol.srcdocLoaded && !pol.srcdoc && !pol.wdata && !pol.wblob,
    `${tag}: the community gallery runs under its policy, draws its face, plays a clip from a blob: URL (${played ? played.t.toFixed(2) + ' s' : 'no'}) and refuses injected script; no violation or error${list([...pol.seen, ...errs], 5)}`);
  T.ok(!offsite.length, `${tag}: the community gallery asked no host but the site for anything${offsite.length ? ' (asked ' + hostsOf(offsite) + ')' : ''}`);
  await page.close();
}

// ------------------------------------------------------------------------------------------------ the landing page
async function landing(b, base, tag) {
  const { page, errors, offsite } = await openPage(b, base, '/');
  const r = await page.evaluate(async () => {
    const v = document.querySelector('video.demo-film');
    const w = document.querySelector('canvas');
    const out = { video: !!v, canPlay: v ? v.canPlayType('video/mp4; codecs="avc1.42E01E"') : '', title: document.title, h1: !!document.querySelector('h1'), canvas: !!w, sw: document.documentElement.scrollWidth, vw: innerWidth };
    if (v) {
      v.scrollIntoView();
      v.muted = true;
      try { await Promise.race([v.play(), new Promise((r) => setTimeout(r, 5000))]); } catch (e) { out.playErr = e.name; }
      for (let i = 0; i < 100 && out.canPlay && !v.error && !(v.readyState >= 2 && v.currentTime > 0.2); i++) await new Promise((r) => setTimeout(r, 50));
      out.ready = v.readyState; out.t = v.currentTime; out.err = v.error && v.error.code;
    }
    return out;
  });
  T.ok(r.h1 && r.canvas && r.sw <= r.vw + 1, `${tag}: the landing page draws (${r.title}; the Weave canvas; no sideways scroll)`);
  if (!r.video) T.ok(false, `${tag}: the landing page has its film`);
  else if (!r.canPlay) T.note(`${tag}: this build can't decode H.264 (Playwright's ${b.engine}); the film shows its poster`);
  else T.ok(r.ready >= 2 && !r.err && r.t > 0.2, `${tag}: the film plays (readyState ${r.ready}, ${r.t.toFixed(2)} s in${r.playErr ? ', play(): ' + r.playErr : ''}${r.err ? ', error ' + r.err : ''})`);
  await page.screenshot({ path: path.join(OUTDIR, `compat-${tag}-landing.png`) });
  const errs = real(errors);
  T.ok(!errs.length, `${tag}: no console or page errors on the landing page${list(errs)}`);
  T.ok(!offsite.length, `${tag}: the landing page asked no host but the site for anything, its fonts included${offsite.length ? ' (asked ' + hostsOf(offsite) + ')' : ''}`);
  await page.close();
}

// ------------------------------------------------------------------------------------------------ an iPhone's engine
// Safari's visible page on an iPhone 13 is 390x664 upright and 750x342 on its side. Playwright's WebKit takes real taps,
// so these are taps; a finger's drags and holds are tools/phone-test.js's (Chromium's touch points).
async function iphone(b, base, tag) {
  const { page, errors, warns, offsite } = await openPage(b, base, '/app/?demo', { width: 390, height: 664 });
  const E = (fn, arg) => page.evaluate(fn, arg);
  const drawn = () => E(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r)); });
  const tap = async (sel) => { const r = await page.locator(sel).first().boundingBox({ timeout: 8000 }); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await drawn(); };
  const clean = (bad, msg) => T.ok(!bad.length, `${tag}: ${msg}${list(bad, 5)}`);
  if (!await booted(page)) { T.ok(false, `${tag}: the studio boots${list([...warns, ...real(errors)])}`); await page.close(); return; }
  // (where it stays: the arranger's first frame puts it under the top row, and it has slid in)
  await until(page, () => { const c = document.querySelector('.ar-welcome'); return !!c?.style.top && !c.getAnimations().length; });
  const card = await short(page, [['.ar-welcome-x', 40]]);
  await tap('.ar-welcome-x');
  const shut = await until(page, () => !document.querySelector('.ar-welcome'));
  const bar = [['.tp-play', 40], ['.sm-btn', 40], ['.tp-g-play .tp-btn:first-child', 44], ['.tp-rec', 44], ['.ew-brand', 44], ['.ew-t-panelLeft', 40], ['.ew-t-panelRight', 40]];
  clean([...warns, ...card, ...(shut ? [] : ['the welcome stayed']), ...await topBar(page, { keys: bar }), ...await short(page, [['.ew-region-bottom .ew-tab', 44, { all: true }], ['.ar-head .ar-hb-mute', 40], ['.ar-tool.ar-follow', 44]])], 'boots at 390x664; a tap puts the welcome away; the top bar, the sheet’s tabs and the track keys are on screen, 40 and 44 px, nothing over anything');
  await tap('.tp-play');
  const plays = await until(page, () => window.overdub.engine.playing && window.overdub.engine.beat > 0.5 && window.overdub.engine.meters.master.peak > -50);
  await tap('.tp-play');
  T.ok(plays && await until(page, () => !window.overdub.engine.playing), `${tag}: a tap on play wakes the audio and plays the song, heard on its meter; another stops it`);

  const bad = [], tabs = await E(() => [...document.querySelectorAll('.ew-region-bottom .ew-tab')].map((t) => t.id));
  for (const id of tabs) { await tap('#' + id); bad.push(...await floor(page, '.ew-region-bottom')); }
  await tap('#ew-tab-mixer');
  bad.push(...await short(page, [['.mx-strip:not(.mx-master) .mx-mute', 44], ['.mx-strip:not(.mx-master) .mx-solo', 44], ['.mx-strip:not(.mx-master) .mx-arm', 44]]));
  // (WebKit sends no click after a pointerdown the drag took: the handle's tap has a way of its own, ui/shell.js)
  await tap('.ew-grip');
  const tucked = await E(() => !window.overdub.ui.isOpen('bottom'));
  await tap('.ew-grip');
  const again = await E(() => window.overdub.ui.isOpen('bottom'));
  clean([...bad, ...(tucked && again ? [] : [`the handle: tucked ${tucked}, back ${again}`])], `each of the sheet’s ${tabs.length} tabs opens and reads; the mixer’s keys are 44 px; a tap on the handle tucks the sheet away and brings it back`);
  const sheets = [];
  for (const [key, side] of [['.ew-t-panelRight', 'right'], ['.ew-t-panelLeft', 'left']]) {
    await tap(key);
    await until(page, (s) => { const x = document.querySelector(`.ew-region-${s} .ew-sheet-x`), r = x?.getBoundingClientRect(); return !!r?.width && x.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, side);
    // (Safari zooms the whole page into a field under 16 px)
    sheets.push(...await short(page, [[`.ew-region-${side} .ew-sheet-x`, 44]]), ...await floor(page, `.ew-region-${side}`), ...await E((s) => [...document.querySelectorAll(`.ew-region-${s} :is(input, textarea)`)].filter((f) => f.getClientRects().length && !/checkbox|radio|range/.test(f.type) && parseFloat(getComputedStyle(f).fontSize) < 16).map((f) => `a ${getComputedStyle(f).fontSize} field: ${f.className}`), side));
    await tap(`.ew-region-${side} .ew-sheet-x`);
    if (!await until(page, (s) => !window.overdub.ui.isOpen(s), side)) sheets.push(`the ${side} sheet didn’t close`);
  }
  clean(sheets, 'the agent and the browser open as sheets with a 44 px close and 16 px fields, and close');

  const song = demoProject();
  song.title = 'Late Bus';
  song.devices['sam.half'] = { id: 'sam.half', name: 'Half Measure', kind: 'effect', cat: 'utility', blurb: 'half', params: [], kernel: '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.5; R[i] *= 0.5; } } }; } })', by: 'you', version: 1 };
  song.tracks[0].inserts = [{ id: 'fx_half01', device: 'sam.half', on: true, params: {}, by: 'you' }];
  const { hash } = await Share.encodeShare(song, { from: { name: 'Sam' } });
  await E((h) => { document.querySelectorAll('.ew-toast').forEach((t) => t.remove()); location.hash = h; }, hash);
  const asked = await until(page, () => !!document.querySelector('.sh-banner .sh-play') && window.overdub.store.get().title === 'Late Bus');
  await drawn();
  const link = asked ? await short(page, [['.sh-play', 40], ['.sh-off', 40]]) : ['the link didn’t open'];
  link.push(...await E(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), px = Math.min(r('.ar-lanewrap').bottom, r('.ew-region-bottom').top) - Math.max(r('.ar-lanewrap').top, document.querySelector('.sh-banner')?.getBoundingClientRect().bottom ?? 0); return px >= 40 ? [] : [`${Math.round(px)} px of lanes in view`]; }));
  await tap('.sh-play');
  const on = await until(page, () => !window.overdub.trust.held().length && window.overdub.devices.getDevice('sam.half')?.source === 'project');
  clean([...link, ...(on ? [] : ['Play them didn’t let the device in'])], 'a share link unpacks here and asks, both answers on screen with the lanes in view; a tap on Play them lets its device in');

  await page.setViewportSize({ width: 750, height: 342 });
  await drawn();
  const bd = await band(page);
  clean([...await topBar(page, { title: 13 }), ...(bd.center >= 100 && bd.lanes >= 24 ? [] : [`the song has ${bd.center} px, its lanes ${bd.lanes}`])], 'turned on its side: one row, the title whole, 40 px keys, the song in view over the sheet');
  const errs = real(errors);
  T.ok(!errs.length && !offsite.length, `${tag}: no console or page errors, and no host but the site asked for anything${list([...errs, ...offsite], 5)}`);
  await page.close();
}

// ------------------------------------------------------------------------------------------------ the server
{
  T.ok(JSON.stringify(byteRange('bytes=0-99', 1000)) === '[0,99]' && JSON.stringify(byteRange('bytes=900-', 1000)) === '[900,999]'
    && JSON.stringify(byteRange('bytes=-100', 1000)) === '[900,999]' && byteRange('bytes=1000-', 1000) === false && byteRange(undefined, 10) === null
    && JSON.stringify(byteRange('bytes=10-5000', 1000)) === '[10,999]' && byteRange('bytes=0-1,5-6', 1000) === null, 'serve.js parses byte ranges (a-b, a-, -n; past the end is 416; several ranges get the whole file)');
  await ready;
  const srv = await startServer({ port: 0, quiet: true });
  const film = '/site/assets/overdub-demo.mp4';
  const full = await fetch(srv.url + film);
  const size = Number(full.headers.get('content-length')); await full.arrayBuffer();
  const part = await fetch(srv.url + film, { headers: { range: 'bytes=0-1' } });
  const pb = new Uint8Array(await part.arrayBuffer());
  const tail = await fetch(srv.url + film, { headers: { range: `bytes=${size - 10}-` } }); const tb = await tail.arrayBuffer();
  const bad = await fetch(srv.url + film, { headers: { range: `bytes=${size + 5}-` } }); await bad.arrayBuffer();
  const head = await fetch(srv.url + '/app/', { method: 'HEAD' });
  T.ok(full.status === 200 && full.headers.get('accept-ranges') === 'bytes' && size > 1000, `the server says it takes ranges (200, accept-ranges: bytes, ${size} bytes)`);
  T.ok(part.status === 206 && part.headers.get('content-range') === `bytes 0-1/${size}` && pb.length === 2, `a Range request gets 206 and just those bytes (${part.headers.get('content-range')})`);
  T.ok(tail.status === 206 && tb.byteLength === 10 && bad.status === 416 && bad.headers.get('content-range') === `bytes */${size}`, 'an open-ended range gets the rest; one past the end gets 416');
  T.ok(head.status === 200 && Number(head.headers.get('content-length')) > 100, 'HEAD answers with the length and no body');
  await srv.close();
}

// ------------------------------------------------------------------------------------------------ the inline scripts
// library.html and gallery.html allow their one inline script by its sha256, so an edit to the script needs the new
// hash in the page's policy (or the page stops running): this says which.
{
  const crypto = await import('node:crypto');
  for (const f of ['library.html', 'gallery.html']) {
    const html = fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const want = inline.map((s) => `'sha256-${crypto.createHash('sha256').update(s, 'utf8').digest('base64')}'`);
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] || '';
    const ok = inline.length === 1 && want.every((x) => csp.includes(x));
    T.ok(ok, `app/${f}: its policy allows its inline script by hash${ok ? '' : ` (the script's hash is ${want.join(' ')}: put it in script-src at the top of the page)`}`);
  }
}

// ------------------------------------------------------------------------------------------------ fonts and styles: the site's
// The pages' policies name no font or stylesheet host: fonts and styles are files on the site (app/style/fonts.css), so
// font-src is 'self' and style-src names no host; the provenance report, a blob page, takes its fonts inline (data:).
// And no page's head links or preconnects to another host.
{
  const cspOf = (text) => /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(text)?.[1] || '';
  const dir = (csp, d) => (new RegExp(`(?:^|;)\\s*${d} ([^;]*)`).exec(csp)?.[1] || '').trim();
  const pages = ['index.html', 'library.html', 'gallery.html'].map((f) => [`app/${f}`, cspOf(fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8'))]);
  const bad = pages.filter(([, c]) => !c || /googleapis|gstatic|https?:\/\/fonts/.test(c) || dir(c, 'font-src') !== "'self'" || dir(c, 'style-src') !== "'self' 'unsafe-inline'").map(([f, c]) => `${f}: font-src ${dir(c, 'font-src') || '(none)'}; style-src ${dir(c, 'style-src') || '(none)'}`);
  T.ok(!bad.length, `the studio's, the library's and the gallery's policies: font-src 'self', style-src 'self' 'unsafe-inline', no font host${bad.length ? ' (' + bad.join(' | ') + ')' : ''}`);
  // the provenance report (a page the studio writes): its fonts by URL from the studio's origin, in its tab, or inline
  const { createStore } = await import('../app/src/core/store.js');
  const { provenanceModel, provenanceHtml } = await import('../app/src/ui/provenance.js');
  const model = provenanceModel(createStore(null).get(), {});
  const report = cspOf(provenanceHtml(model)), tabbed = cspOf(provenanceHtml(model, { fonts: '', fontSrc: 'https://overdubstudio.com' }));
  T.ok(dir(report, 'default-src') === "'none'" && dir(report, 'style-src') === "'unsafe-inline'" && dir(report, 'font-src') === 'data:' && dir(tabbed, 'font-src') === 'https://overdubstudio.com' && ![report, tabbed].some((c) => /googleapis|gstatic/.test(c)),
    `the provenance report's policy: default-src 'none', no font host; its fonts inline (${dir(report, 'font-src')}) or the studio's own (${dir(tabbed, 'font-src')})`);
  const heads = ['site/index.html', 'site/press/index.html', ...fs.readdirSync(new URL('../site/docs/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => `site/docs/${f}`), 'app/index.html', 'app/library.html', 'app/gallery.html']
    .map((f) => [f, (/<head>([\s\S]*?)<\/head>/.exec(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')) || ['', ''])[1]])
    .filter(([, h]) => /<link[^>]+href="(https?:)?\/\/|@import url\(['"]?https?:/.test(h)).map(([f]) => f);
  const tokens = fs.readFileSync(new URL('../app/style/tokens.css', import.meta.url), 'utf8');
  T.ok(!heads.length && !/@import url\(['"]?https?:/.test(tokens), `no page's head links, preconnects or imports another host, and tokens.css imports only the site's fonts.css${heads.length ? ' (' + heads.join(', ') + ')' : ''}`);
}

// ------------------------------------------------------------------------------------------------ run
await ready;
const srv = await startServer({ port: 0, quiet: true });
async function one(kind) {
  let b;
  try { b = await launch(kind); } catch (e) {
    const msg = String(e && e.message || e).split('\n')[0];
    if (process.env.REQUIRE_ALL) T.ok(false, `${kind}: launches (${msg})`);
    else T.note(`${kind}: not available here, skipped (${msg}). Install: node <playwright-core>/cli.js install ${kind.replace(/-phone$/, '')}`);
    return;
  }
  const t0 = Date.now();
  try {
    if (b.phone) await iphone(b, srv.url, kind);
    // (the studio last: Playwright's WebKit often never sends the first request of a page opened after the studio's reload)
    else for (const f of [landing, shelf, ...(kind === 'chromium' ? [pages] : []), studio]) await f(b, srv.url, kind);
  } catch (e) { T.ok(false, `${kind}: the run finished (${String(e && e.stack || e).split('\n').slice(0, 3).join(' ')})`); }
  T.note(`${kind}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await b.browser.close().catch(() => {});
}
try {
  const runs = want.map((kind) => { const h = []; return { kind, h, done: held.run(h, () => one(kind)) }; });
  for (const r of runs) {
    await r.done;
    console.log(`\n${r.kind}`);
    flush(r.h);
  }
} finally { await srv.close(); }
T.done();
