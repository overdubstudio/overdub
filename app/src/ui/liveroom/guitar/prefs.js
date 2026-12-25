// @ts-check
// The guitar room's memory in this browser [ui; the guitar room's foundation, frozen]: localStorage overdub:guitar-room
// (the key is forever), the musician's own settings, never the song's. Read again on every call, so two tabs agree;
// with storage blocked, unreadable or full it works for the page load, in memory. Keys a newer studio writes are kept.
//
//   gprefs.get() -> { v: 1, countIn: true, gs: { done, step, skipped }, tuning: null, tunerStyle: 'needle', snap: true,
//                     voiceInput: null, printWords: false, paperFolded: false }
//     countIn     a metronome count-in into each take (AJ: on by default, can be off)            [takes, drummer]
//     gs          Getting started: done (finished or skipped: it isn't shown again by itself), step (where it was
//                 left), skipped ([step ids])                                                    [start]
//     tuning      the tuner's tuning (input/tuner.js TUNER_TUNINGS id), null for the song's      [start]
//     tunerStyle  'needle' | 'strobe'                                                            [start]
//     snap        the tape's handles snap to bar lines                                            [tape]
//   The singing sheet's (docs/research/SINGING-SHEET.md; frozen in its stream 0):
//     voiceInput  the voice device for a voice-only take (a part's V side), { label, channel } or null: label, the
//                 device's name as the browser lists it (200 characters at most; device ids never: they're per origin
//                 and change), channel, its input (1-32) or null for the device's own mono mix. null: the MacBook's
//                 own mic, the first audio input of kind 'mic' (input/audioin.js inputKind) whose label doesn't start
//                 "Default - "; the guitar stays on the interface (livepath.js chooseInput)          [voice: stream B]
//     printWords  "Print the words": the paper's words in Atkinson instead of the hand (chords and marks stay in
//                 the hand)                                                                          [sheet: stream A]
//     paperFolded the front room's paper folded away (W)                                             [sheet: stream A]
//   gprefs.set(patch) -> the same, after (a key it doesn't know is kept as given: a stream's own setting goes in
//                 under its own key)
//   gprefs.key   'overdub:guitar-room'

const KEY = 'overdub:guitar-room';
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const fresh = () => ({ v: 1, countIn: true, gs: { done: false, step: null, skipped: [] }, tuning: null, tunerStyle: 'needle', snap: true, voiceInput: null, printWords: false, paperFolded: false });

function clean(x) {
  const out = fresh();
  if (!isObj(x)) return out;
  for (const [k, v] of Object.entries(x)) if (k !== '__proto__' && !(k in out)) out[k] = v;
  if (typeof x.countIn === 'boolean') out.countIn = x.countIn;
  if (isObj(x.gs)) {
    out.gs.done = x.gs.done === true;
    if (typeof x.gs.step === 'string' && x.gs.step.length <= 16) out.gs.step = x.gs.step;
    if (Array.isArray(x.gs.skipped)) out.gs.skipped = x.gs.skipped.filter((s) => typeof s === 'string' && s.length <= 16).slice(0, 16);
  }
  if (typeof x.tuning === 'string' && /^[a-z0-9-]{1,32}$/.test(x.tuning)) out.tuning = x.tuning;
  if (x.tunerStyle === 'needle' || x.tunerStyle === 'strobe') out.tunerStyle = x.tunerStyle;
  if (typeof x.snap === 'boolean') out.snap = x.snap;
  if (isObj(x.voiceInput) && typeof x.voiceInput.label === 'string' && x.voiceInput.label.trim() && x.voiceInput.label.length <= 200) {
    const ch = x.voiceInput.channel;
    out.voiceInput = { label: x.voiceInput.label, channel: Number.isInteger(ch) && ch >= 1 && ch <= 32 ? ch : null };
  } else out.voiceInput = null;
  for (const k of ['printWords', 'paperFolded']) if (typeof x[k] === 'boolean') out[k] = x[k];
  return out;
}

let mem = null;
function read() {
  try { const s = localStorage.getItem(KEY); if (s != null) return clean(JSON.parse(s)); } catch { /* blocked or unreadable */ }
  return clean(mem);
}

export const gprefs = {
  key: KEY,
  get: () => read(),
  set(patch) {
    const next = clean({ ...read(), ...(isObj(patch) ? patch : {}), ...(isObj(patch?.gs) ? { gs: { ...read().gs, ...patch.gs } } : {}) });
    mem = next;
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* memory for the page */ }
    return clean(next);
  },
};
