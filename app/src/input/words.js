// @ts-check
// Words heard from singing [input; the singing sheet's, stream C] (docs/research/SINGING-SHEET.md §3.2, §3.3). Chrome's
// built-in speech recognition on the Mac, and only there: SpeechRecognition with processLocally: true (Google's
// on-device recognizer, after Chrome's one-time language pack, installed from a press). Never the cloud: processLocally
// is true on every recognizer this makes, and when on-device recognition isn't available the room says so plainly and
// typing still works. Nothing goes to an Overdub server (the CSP's connect-src doesn't change). What it hears is a
// draft for the paper, in pencil, never the sheet itself.
//
// Frozen in stream 0 as a stub that hears nothing; stream C fills it. The signature and the shapes don't change.
//
//   createWords({ track, langs = ['en-US'], phrases = [] }) -> words = {
//     available() -> Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
//         SpeechRecognition.available({ langs, processLocally: true }); 'unavailable' where the browser has no on-device
//         recognizer (Safari, Firefox, the checks' Chromium) or no SpeechRecognition at all. 'downloadable' can come
//         back with the pack already there (the spec's anti-fingerprinting mask): treat it as "maybe"
//     install() -> Promise<boolean>   SpeechRecognition.install({ langs, processLocally: true }), from a press only (a
//         user activation): true once the pack is in
//     start(track?) -> Promise<{ ok, error? }>   listen on a MediaStreamTrack (the voice take's own: the device the take
//         records from), continuous, interimResults off, phrases (contextual biasing, where supported: the words on the
//         paper, the section names, the title). track left out: the one createWords was given
//     stop() -> void   stop listening (what's in flight still arrives as a result)
//     on(type, fn) -> off()   'result' { text, at, start? }: a finished phrase; at, performance.now() ms when it
//         arrived; start, the phrase's start on the same clock, only where the browser gives speechStartTime (M159).
//         'error' { error } (the browser's error name: 'no-speech', 'language-not-supported', ...). 'end' {}: it stopped
//   }
//   WORDS_CANT   the line when it can't run: "This browser can’t hear words. Type them; the takes still line up by line."

//
// Built (stream C). Beside the frozen shape, additions:
//   WORDS_GET    the install line, said before the press that calls install() (no size: Chrome doesn't say one)
//   WORDS_GETTING  while Chrome is fetching the pack
//   WORDS_HERE   the small print under an offer to hear the words (§3.3)
//   wordsCtor(scope = globalThis) -> the recognizer's constructor when it can hear on this computer, else null: the
//                browser is Google Chrome (navigator.userAgentData.brands names it), and the recognizer has the static
//                available() and install() and processLocally on its prototype. Safari's webkitSpeechRecognition
//                (Siri's, through Apple's servers) has none of them, so it's never used; nor is a Chrome too old for
//                processLocally (its recognizer sends the audio to Google). Why the brand: Chromium without Google's
//                speech service (the checks' headless Chromium 151, measured) has the same API, and its renderer crashes
//                on the first available() call; the tab would go with it. Edge, Brave and the rest are left out until
//                someone has heard them do it
// How it listens: one recognizer per start, lang the first of langs, continuous, interimResults off, processLocally
// true (read back before start: a browser that doesn't keep it isn't started), phrases as SpeechRecognitionPhrase where
// the browser has them. A recognizer that ends by itself while the take still runs is started again on the same
// track (a few dozen times at most); a fatal error ('not-allowed', 'language-not-supported', 'service-not-allowed',
// 'audio-capture', 'phrases-not-supported') stops it. stop() lets what's in flight arrive, then 'end'.

export const WORDS_CANT = 'This browser can’t hear words. Type them; the takes still line up by line.';
export const WORDS_GET = 'Hearing words takes Chrome’s speech pack, downloaded once. After that it listens on this computer; nothing is sent.';
export const WORDS_GETTING = 'Chrome is fetching its speech pack. The words come in pencil once it’s in.';
export const WORDS_HERE = 'The words are heard on this computer; nothing is sent. They come in as a pencil draft for you to fix.';

const FATAL = new Set(['not-allowed', 'language-not-supported', 'service-not-allowed', 'audio-capture', 'phrases-not-supported']);
const RESTARTS = 40;
const STATES = new Set(['available', 'downloadable', 'downloading', 'unavailable']);
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** @param {any} [scope] @returns {any} */
export function wordsCtor(scope = globalThis) {
  const brands = scope?.navigator?.userAgentData?.brands;
  if (!Array.isArray(brands) || !brands.some((b) => b?.brand === 'Google Chrome')) return null;
  const C = scope?.SpeechRecognition || scope?.webkitSpeechRecognition || null;
  if (typeof C !== 'function') return null;
  if (typeof C.available !== 'function' || typeof C.install !== 'function') return null;
  if (!C.prototype || !('processLocally' in C.prototype)) return null;
  return C;
}

/**
 * @param {{ track?: MediaStreamTrack | null, langs?: string[], phrases?: string[], scope?: any }} [opts]
 *   scope: where the recognizer is found (the page's globalThis; a unit test's stub)
 */
export function createWords({ track = null, langs = ['en-US'], phrases = [], scope = globalThis } = {}) {
  const ls = (Array.isArray(langs) && langs.length ? langs : ['en-US']).map(String);
  const listeners = { result: new Set(), error: new Set(), end: new Set() };
  const emit = (type, e) => { for (const fn of [...listeners[type]]) { try { fn(e); } catch (err) { console.error('overdub words:', type, err); } } };
  let rec = null, want = false, live = null, restarts = 0, startedAt = 0;
  const opts = () => ({ langs: ls, processLocally: true });

  async function available() {
    const C = wordsCtor(scope);
    if (!C) return 'unavailable';
    try {
      const s = await C.available(opts());
      return STATES.has(s) ? s : 'unavailable';
    } catch { return 'unavailable'; }
  }

  async function install() {
    const C = wordsCtor(scope);
    if (!C) return false;
    try { return !!(await C.install(opts())); } catch { return false; }
  }

  // a recognizer, on this computer or not at all
  function make(C) {
    const r = new C();
    r.lang = ls[0];
    r.continuous = true;
    r.interimResults = false;
    try { r.maxAlternatives = 1; } catch { /* fine */ }
    r.processLocally = true;
    if (r.processLocally !== true) return null;
    const Phrase = scope?.SpeechRecognitionPhrase;
    const ps = (Array.isArray(phrases) ? phrases : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 100);
    if (ps.length && typeof Phrase === 'function' && 'phrases' in C.prototype) {
      try { r.phrases = ps.map((x) => new Phrase(x.slice(0, 200), 2)); } catch { /* biasing is a nicety */ }
    }
    r.onresult = (ev) => {
      const at = clock();
      const list = ev?.results || [];
      for (let i = ev?.resultIndex || 0; i < list.length; i++) {
        const res = list[i];
        if (!res || res.isFinal === false) continue;
        const text = String(res[0]?.transcript ?? res.item?.(0)?.transcript ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const e = { text, at };
        // (speechStartTime, M159: kept when it reads as a time on this clock since the start, else left out)
        const st = Number(res.speechStartTime ?? ev.speechStartTime);
        if (Number.isFinite(st) && st >= startedAt - 1000 && st <= at) e.start = st;
        emit('result', e);
      }
    };
    r.onerror = (ev) => {
      const error = String(ev?.error || 'unknown');
      if (FATAL.has(error)) want = false;
      emit('error', { error });
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      if (want && live && live.readyState !== 'ended' && restarts < RESTARTS) {
        restarts++;
        if (go(C, live)) return;
      }
      want = false;
      emit('end', {});
    };
    return r;
  }
  function go(C, t) {
    const r = make(C);
    if (!r) return false;
    try { r.start(t); } catch { return false; }
    rec = r;
    return true;
  }

  /** @param {MediaStreamTrack | null} [t] @returns {Promise<{ ok: boolean, error?: string }>} */
  async function start(t = null) {
    const use = t || track;
    if (rec) return { ok: false, error: 'Already listening.' };
    const C = wordsCtor(scope);
    if (!C) return { ok: false, error: WORDS_CANT };
    const s = await available();
    if (s === 'unavailable') return { ok: false, error: WORDS_CANT };
    if (s === 'downloading') return { ok: false, error: WORDS_GETTING };
    if (s !== 'available') return { ok: false, error: WORDS_GET };
    if (!use) return { ok: false, error: 'Nothing to listen to: no voice take is running.' };
    if (rec) return { ok: false, error: 'Already listening.' };
    want = true; live = use; restarts = 0; startedAt = clock();
    if (!go(C, use)) { want = false; live = null; return { ok: false, error: WORDS_CANT }; }
    return { ok: true };
  }

  function stop() {
    want = false;
    const r = rec;
    if (r) { try { r.stop(); } catch { /* gone */ } }
  }

  /** @param {'result' | 'error' | 'end'} type @param {(e: any) => void} fn @returns {() => void} */
  function on(type, fn) {
    const set = listeners[type];
    if (!set || typeof fn !== 'function') return () => {};
    set.add(fn);
    return () => set.delete(fn);
  }

  return { available, install, start, stop, on, listening: () => !!rec };
}
