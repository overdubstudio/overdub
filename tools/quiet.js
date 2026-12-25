// No browser a check opens may make a sound on the machine it runs on: people play music and take calls while the
// suites run. This makes that true of the launch itself, for every engine, headless or not, so a suite, a tool or a
// one-off script can't forget it. tools/pw.js imports it, and so covers everything that imports pw.js, including what
// finds playwright by itself: playwright is one object per process, and it is that object's launches that are muted.
//
//   Chromium  --mute-audio: only what reaches the speakers goes quiet; the graph, its taps and captures run as before
//   Firefox   media.volume_scale 0, the same thing as a preference, and the page's half below
//   WebKit    has no switch, so the page's own way out is closed: what a page connects to its speakers goes through a
//             gain of 0 first, and media elements stay muted while reading as the page set them
//
// It also keeps server/mcp.js from opening the person's own browser (OVERDUB_NO_OPEN), whose studio would play out loud.
// There is no switch to turn the sound back on: to listen, run node server/serve.js and open the studio.
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

process.env.OVERDUB_NO_OPEN = '1';

const require = createRequire(import.meta.url);
const PLACES = [process.env.PLAYWRIGHT_CORE, 'playwright-core', path.join(os.homedir(), 'Code/xenobotany/node_modules/playwright-core')].filter(Boolean);

// Runs in the page before any of its scripts, in every frame (it is sent as text, so it holds everything it needs).
export function closeSpeakers() {
  const Dest = window.AudioDestinationNode, Node = window.AudioNode, Offline = window.OfflineAudioContext;
  if (Dest && Node && !Node.prototype.__quiet) {
    Object.defineProperty(Node.prototype, '__quiet', { value: true });
    const { connect, disconnect } = Node.prototype, gates = new WeakMap();
    // an offline render has no speakers, and its samples are what the checks read
    const speakers = (d) => d instanceof Dest && !(Offline && d.context instanceof Offline);
    const gate = (d) => {
      // (kept by context: WebKit can hand out another object for the same destination)
      let g = gates.get(d.context);
      if (!g) {
        g = d.context.createGain();
        g.gain.value = 0;
        connect.call(g, d);
        gates.set(d.context, g);
      }
      return g;
    };
    Node.prototype.connect = function (to, ...rest) {
      if (!speakers(to)) return connect.call(this, to, ...rest);
      connect.call(this, gate(to), ...rest.slice(0, 1));
      return to;
    };
    Node.prototype.disconnect = function (...a) {
      if (speakers(a[0])) a[0] = gate(a[0]);
      return disconnect.apply(this, a);
    };
  }
  const Media = window.HTMLMediaElement, muted = Media && Object.getOwnPropertyDescriptor(Media.prototype, 'muted');
  if (muted?.set && !Media.prototype.__quiet) {
    Object.defineProperty(Media.prototype, '__quiet', { value: true });
    const asked = new WeakMap();
    const hush = (el) => {
      if (!asked.has(el)) asked.set(el, muted.get.call(el));
      muted.set.call(el, true);
    };
    Object.defineProperty(Media.prototype, 'muted', {
      ...muted,
      get() { return asked.has(this) ? asked.get(this) : muted.get.call(this); },
      set(v) { asked.set(this, !!v); muted.set.call(this, true); },
    });
    const play = Media.prototype.play;
    Media.prototype.play = function () { hush(this); return play.call(this); };
    // (one that plays by its autoplay attribute never calls play())
    for (const ev of ['loadstart', 'play']) document.addEventListener(ev, (e) => { if (e.target instanceof Media) hush(e.target); }, true);
  }
}

// Makes every launch of this playwright silent, once. -> the same playwright
export function quiet(pw) {
  for (const kind of ['chromium', 'webkit', 'firefox']) {
    const type = pw[kind];
    if (!type || type.__quiet) continue;
    Object.defineProperty(type, '__quiet', { value: true });
    const options = (o = {}) => {
      if (kind === 'chromium') return { ...o, args: [...(o.args || []).filter((a) => a !== '--mute-audio'), '--mute-audio'], ignoreDefaultArgs: Array.isArray(o.ignoreDefaultArgs) ? o.ignoreDefaultArgs.filter((a) => a !== '--mute-audio') : o.ignoreDefaultArgs };
      if (kind === 'firefox') return { ...o, firefoxUserPrefs: { ...o.firefoxUserPrefs, 'media.volume_scale': '0.0' } };
      return o;
    };
    const { launch, launchPersistentContext } = type;
    type.launch = async function (o) {
      const browser = await launch.call(this, options(o));
      if (kind !== 'chromium') {
        const { newContext } = browser; // (browser.newPage makes its context through this too)
        browser.newContext = async function (...a) {
          const context = await newContext.apply(this, a);
          await context.addInitScript(closeSpeakers);
          return context;
        };
      }
      return browser;
    };
    type.launchPersistentContext = async function (dir, o) {
      const context = await launchPersistentContext.call(this, dir, options(o));
      if (kind !== 'chromium') await context.addInitScript(closeSpeakers);
      return context;
    };
    // a browser someone else launched, or a server of them, can't be vouched for
    for (const n of ['connect', 'connectOverCDP', 'launchServer']) if (type[n]) type[n] = async () => { throw new Error(`${kind}.${n}: a check launches its own browser, so that it is silent (tools/quiet.js)`); };
  }
  return pw;
}

// The first playwright this machine has, silenced. Every copy that resolves is, so a file with its own lookup gets one too.
export function findPlaywright() {
  let first = null;
  for (const p of PLACES) {
    try {
      const pw = quiet(require(p));
      globalThis.__suiteTrace?.(pw); // (tools/suite-trace.js, when run-all is recording what a suite uses)
      first ??= pw;
    } catch { /* not here */ }
  }
  return first;
}
findPlaywright();
