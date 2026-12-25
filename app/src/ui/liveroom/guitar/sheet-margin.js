// The take margin [ui; the singing sheet's, stream D] (docs/research/SINGING-SHEET.md §2.1, §4.6): beside each line of
// the front room's paper, the numbers of the voice takes that sang it, the one that plays it circled (a tap circles
// another: core/liveroom/guitar/sing.js planLinePick, one step by you), a scratch take's number in pencil, the comp
// marks (✗ ♯ ♭ ?, room.part.set { marks }) and an amber dot on the take recording now; under each section, a pencil
// foot saying what plays ("Plays 2, 1, 2, 2.").
//
// Frozen in stream 0 as a stub that draws nothing; stream D fills it. The signature and the shapes don't change.
//
//   marginFor(R) -> (sec, line) => Element | null   what the front room's paper takes as its margin option
//       (ui/liveroom/paper.js createPaper({ margin })): R the guitar room (ui/liveroom/guitar/index.js); sec a sheet
//       section, line one of its lines (the margin beside it), or null (the section's foot). Which part's takes it
//       shows, when the section is sung in several parts (the Chorus twice), is the margin's: the part under the
//       playhead, else the selected part (R.parts.takes.part()), else the first part that plays the section.
//
// Built (stream D). A take's number is a button: a tap circles it for the line (R.parts.comp.pick, ./sheet-comp.js:
// one step by you, the talkback says which, ⌘Z puts it back) and makes that line the one Hear it line by line starts
// on. Its accessible name says the take and what's on it ("Take 2: plays this line, marked a little flat"). Until the
// part has line times (a voice take gives them, ./heard.js) the numbers are drawn without a circle and a tap says why;
// ↑ ↓ on the stage picks the whole take meanwhile. The take recording now (a voice take rolling on the part shown,
// over the line, or every line of it) is the next number with an amber dot. What's drawn is read fresh each time the
// paper draws: the paper redraws when the song changes, and ./sheet-comp.js asks it to when the part shown, the line
// selected or the take rolling changes. Not drawn yet: a scratch take's number in pencil (nothing in the song says a
// take is scratch so far; SINGING-SHEET.md §3.2 step 6, §4.5).
//
// Added beside the frozen marginFor (read by ./sheet-comp.js):
//   shownPart(R, sheetSectionId) -> part id | null   the rule above
//   partsSinging(p, sheetSectionId) -> [section]     the song's parts that sing a sheet section, in song order
//   levelsFor(R) -> (asset, from, to) -> Float32Array | null   a take's level every 10 ms from the decoded recording
//       (the engine's asset cache; null while it isn't decoded), what the planner moves a join with
//   MARK_GLYPH, MARK_SAID                            the comp marks drawn (✗ ♯ ♭ ?) and said ("a little flat")

import { h, css } from '../../dom.js';
import { lineTakes, sheetSectionOf, levelsOf } from '../../../core/liveroom/guitar/sing.js';
import { roomOf } from '../../../core/liveroom/model.js';

export const MARK_GLYPH = Object.freeze({ no: '✗', sharp: '♯', flat: '♭', unsure: '?' });
export const MARK_SAID = Object.freeze({ no: 'no', sharp: 'a little sharp', flat: 'a little flat', unsure: 'not sure' });

const CSS = `
.grm { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 2px 4px; min-height: 26px; }
.grm-n { all: unset; box-sizing: border-box; position: relative; display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 28px; padding: 0 2px; font: 400 18px/1 var(--font-hand); color: var(--ink-2); cursor: pointer; border-radius: 4px; }
.grm-n:hover { color: var(--ink); background: rgba(0, 0, 0, 0.04); }
.grm-n:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.grm-pick { color: var(--ink); font-weight: 700; }
.grm-pick::before { content: ''; position: absolute; inset: 0 -2px 1px -2px; border: 2px solid var(--ink); border-radius: 52% 46% 50% 44% / 50% 54% 44% 52%; transform: rotate(-8deg); pointer-events: none; }
.grm-n sup { font: 700 17px/1 var(--font-ui); color: var(--ink); position: absolute; right: -9px; top: -4px; }
.grm-n.grm-m { margin-right: 9px; }
.grm-live { display: inline-flex; align-items: center; min-width: 22px; height: 28px; font: 700 18px/1 var(--font-hand); color: var(--ink); }
.grm-live::after { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--lr-lamp, #ffc85a); box-shadow: 0 0 0 1px #8a6a1e; margin-left: 3px; }
.grm[data-sel="1"] { background: color-mix(in srgb, var(--ink-3) 9%, transparent); border-radius: 4px; }
.grm[data-hear="1"] .grm-n[data-hearing="1"] { background: var(--marker); }
.grm-foot { display: block; }
@media (max-width: 760px) { .grm-n { min-width: 24px; height: 30px; font-size: 16px; } }
`;

// the song's parts that sing a sheet section, in song order
export function partsSinging(p, sheetSectionId) {
  return (p?.sections || []).slice().sort((a, b) => a.start - b.start).filter((s) => sheetSectionOf(p, s.id)?.id === sheetSectionId);
}
export function shownPart(R, sheetSectionId) {
  const p = R.store.get(), parts = partsSinging(p, sheetSectionId);
  if (!parts.length) return null;
  const e = R.app?.engine;
  if (e?.playing && Number.isFinite(e.beat)) {
    const at = parts.find((s) => e.beat >= s.start && e.beat < s.start + s.length);
    if (at) return at.id;
  }
  let sel = null;
  try { sel = R.parts.takes?.part?.() ?? null; } catch { sel = null; }
  if (sel && parts.some((s) => s.id === sel)) return sel;
  return parts[0].id;
}
export function levelsFor(R) {
  return (asset, from, to) => {
    let buf = null;
    try { buf = R.app?.engine?.assets?.peek?.(asset) || null; } catch { buf = null; }
    if (!buf?.getChannelData) return null;
    return levelsOf(buf.getChannelData(0), buf.sampleRate, from, to);
  };
}

/** @param {any} R @returns {(sec: any, line: any) => Element | null} */
export function marginFor(R) {
  css('gr-sheet-margin', CSS);
  const levels = levelsFor(R);
  // (one paper draw asks for every line: what the part's takes are is read once a draw, then let go)
  let memo = null;
  const takesOf = (part) => {
    if (!memo) { memo = new Map(); queueMicrotask(() => { memo = null; }); }
    if (!memo.has(part)) {
      // (while Hear it line by line holds a take as a preview, the song as it is: what's circled is what's kept)
      let lt = null;
      try { lt = R.parts.comp?.held?.(part) || lineTakes(R.store.get(), part, { levels }); } catch (e) { console.error('the take margin', e); }
      memo.set(part, lt);
    }
    return memo.get(part);
  };
  // the voice take rolling on a part: { n, punch } or null
  const rolling = (part, lt) => {
    const L = R.L || {};
    if (!(L.run === 'count' || L.run === 'take') || L.side !== 'V' || L.card !== part) return null;
    let punch = null;
    try { punch = R.parts.comp?.state?.().rec?.part === part ? R.parts.comp.state().rec : null; } catch { punch = null; }
    return { n: (lt?.takes.length || 0) + 1, punch };
  };
  return (sec, line) => {
    const part = shownPart(R, sec.id);
    if (!part) return null;
    const lt = takesOf(part);
    if (!lt) return null;
    const live = rolling(part, lt);
    if (!lt.takes.length && !live) return null;
    const name = lt.sec.name;
    if (line == null) {
      if (!lt.timed || !lt.takes.length) return null;
      const plays = lt.spans.map((s) => (s.plays == null ? '–' : String(s.plays)));
      return h('span.grm-foot', { 'aria-label': `${name}: the takes that play its lines, in order: ${plays.join(', ')}` }, `Plays ${plays.join(', ')}.`);
    }
    const sp = lt.spans.find((s) => s.line === line.id);
    if (!sp) return null;
    const marks = roomOf(R.store.get())?.parts?.[part]?.marks?.[line.id] || {};
    let st = null;
    try { st = R.parts.comp?.state?.() || null; } catch { st = null; }
    const sel = !!st?.sel && st.sel.part === part && st.sel.line === line.id;
    const hear = !!st?.open && st.part === part && st.line === line.id;
    const words = [];
    const cells = lt.takes.filter((tk) => sp.sung.includes(tk.n)).map((tk) => {
      const plays = lt.timed && sp.plays === tk.n;
      const mark = marks[tk.asset] || null;
      const said = `Take ${tk.n}${plays ? ': plays this line' : ''}${mark ? `${plays ? ',' : ':'} marked ${MARK_SAID[mark] || mark}` : ''}`;
      words.push(`${tk.n}${plays ? ' plays' : ''}${mark ? ` ${MARK_SAID[mark] || mark}` : ''}`);
      return h(`button.grm-n${plays ? '.grm-pick' : ''}${mark ? '.grm-m' : ''}`, {
        type: 'button', 'aria-label': said, title: plays ? `${said}` : `${said}. Play it on this line`,
        // (focus: the paper puts it back on this button after a redraw. A mouse's press gives the keys back to the room;
        // a keyboard's stays, so the next take is one Tab away)
        dataset: { take: String(tk.n), hearing: hear && st.take === tk.asset ? '1' : '', focus: `take:${part}:${line.id}:${tk.asset}` },
        onclick: (e) => { e.stopPropagation(); if (e.detail > 0) e.currentTarget.blur(); pick(part, line.id, tk.asset); },
      }, String(tk.n), mark ? h('sup', { 'aria-hidden': 'true' }, MARK_GLYPH[mark] || '?') : null);
    });
    const over = live && (!live.punch || (sp.from != null && sp.from < live.punch.to - 1e-6 && (sp.to ?? Infinity) > live.punch.from + 1e-6));
    if (over) { cells.push(h('span.grm-live', { 'aria-label': `Take ${live.n}: recording now` }, String(live.n))); words.push(`${live.n} recording now`); }
    if (!cells.length) return null;
    return h('div.grm', { role: 'group', 'aria-label': `Takes: ${words.join(', ')}`, dataset: { part, line: line.id, sel: sel ? '1' : '', hear: hear ? '1' : '' } }, ...cells);
  };
  function pick(part, line, asset) {
    const comp = R.parts.comp;
    if (comp?.pick) return comp.pick(part, line, asset);
    return null;
  }
}
