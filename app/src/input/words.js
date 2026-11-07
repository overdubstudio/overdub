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

export const WORDS_CANT = 'This browser can’t hear words. Type them; the takes still line up by line.';

/**
 * @param {{ track?: MediaStreamTrack | null, langs?: string[], phrases?: string[] }} [opts]
 */
export function createWords({ track = null, langs = ['en-US'], phrases = [] } = {}) {
  void track; void langs; void phrases;
  return {
    /** @returns {Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>} */
    available: async () => 'unavailable',
    /** @returns {Promise<boolean>} */
    install: async () => false,
    /** @param {MediaStreamTrack | null} [t] @returns {Promise<{ ok: boolean, error?: string }>} */
    start: async (t = null) => { void t; return { ok: false, error: WORDS_CANT }; },
    stop: () => {},
    /** @param {'result' | 'error' | 'end'} type @param {(e: any) => void} fn @returns {() => void} */
    on: (type, fn) => { void type; void fn; return () => {}; },
  };
}
