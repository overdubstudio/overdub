// The paper [ui] (docs/research/LIVE-ROOM-MODE.md §6.1): the kitchen table's sheet of words and chords, typed or
// pasted, edited a line at a time through the sheet.* ops (core/liveroom/sheet-ops.js), each line signed by whoever
// wrote it. Real text on the brand's paper: selectable, read by a screen reader, editable.
//
//   createPaper({ app, store, say }) -> { el, frame(now), editing(), markTake(), paste(text), unmount() }
//     el: the paper (mount it where the screen wants it); frame(now): from the screen's frame, follows the playhead
//     (the pencil tick) and redraws when the song changed; editing(): a line is being edited (the screen's keys stand
//     aside); markTake(): the words as a take used them, for the crossings-out until the next take; paste(text): a
//     ChordPro or chords-over-words text read onto the paper (one step by you); say(lineId, vars): the talkback
//
// The singing sheet's options and slots (docs/research/SINGING-SHEET.md §2.2, §6; frozen in its stream 0, stream A
// draws them). Every one is additive: the kitchen passes none and sees the paper it had.
//   createPaper({ app, store, say, look = 'print', margin = null, lines = null, ensure = 'mount', follow = 'even',
//                 slots = null })
//     look      'print' (the kitchen's paper as it is) | 'hand' (the front room's: Kalam for the words and chords, the
//               figures in Atkinson, ruled lines, pencil marks; gprefs.printWords puts the words back in Atkinson)
//     margin    (sec, line) -> Element | null   the right margin beside a line: sec the sheet section, line one of its
//               lines; margin(sec, null) is the section's foot, under its lines ("Plays 2, 1, 2, 2."). The front room
//               passes ui/liveroom/guitar/sheet-margin.js marginFor(R) (the takes, stream D); the kitchen nothing
//     lines     the talkback's lines for the paper: { table, unknown, blank, capoAfter, read }. table: a lines table
//               (core/liveroom/lines/*.js LINES: { [id]: { text(vars) } }); the rest, ids in it: unknown (a chord
//               nobody reads, on its title), blank (a blank paper's hint), capoAfter (say: { takes, capo }), read (say:
//               { sections, lines, count, chords, capo }). Left out: the kitchen's (lines/kitchen.js, k.unknown,
//               k.paper.blank, k.capo.after, k.paper.read)
//     ensure    'mount' (a song with no paper gets a blank one as the paper opens, by the house: the kitchen's) |
//               'edit' (no step for opening it: the paper is made by the first edit or an offer; the front room's)
//     follow    'even' (the tick divides a section's bars evenly among its lines) | 'lines' (it moves on the part's
//               line times, room.parts[part].lines, a beat early; evenly where a part has none)
//     slots     (stream A, added beside the frozen options: the kitchen passes none) { head?() -> Element | null, offer?(sec)
//               -> Element | null }: head, the screen's own tools under the paper's header (the front room's Print the
//               words; Sing it all the way through and Hear it line by line when their streams land); offer, drawn under
//               a section that has no words yet (the front room's Sing Verse 2 and Type the words)
//   and, beside the API above:
//     stand({ beat } = {}) -> null | { part, section, name, bar, bars, now, next, nextChord, at, empty }   the singing
//         view's model (beat: read it there instead of at the playhead, whether or not anything plays: the count-in reads
//         its part's first line with beat = the part's first beat, and the checks read it anywhere)
//         (the music stand, §2.4) for whoever draws it (takes-rec.js on the V side, ./guitar/sheet-stand.js): part, the song section the
//         playhead is in; section and name, its sheet section; bar (1-based) and bars, where in the part; now and next,
//         the line being sung and the one after ({ id, text (the inline form: lineParts reads it), from, to (song
//         beats) }; next is the next section's first line at a section's last bar, null at the end); nextChord, the
//         next chord's symbol as written, or null; at, 0..1 through now; empty, the section has no words (its bars
//         alone). It turns a beat early. null while nothing plays or the paper has no section for the part
//     draft(sectionId, rows, { keep, fix } = {}) -> void   words heard from singing, drawn in pencil under a section's
//         lines ("heard: down by the water line", stream C): rows [{ line, text }], line the sheet line id it drafts
//         (null: an offered new line, after the section's last), text what was heard; Keep and Fix under the section
//         call keep() and fix(). rows null (or []) clears the section's draft. Drafts are never in the song
//         Drawn (stream C): each row under its line in pencil ("heard: ..."), the offered new lines after the last, then
//         Keep and Fix. Fix turns the rows into fields in pencil and writes what's typed back into each row object as
//         it's typed (the rows are the caller's, kept by reference), so keep() reads the words as fixed; Enter in one
//         keeps, Esc leaves the fields. While a draft is being fixed, editing() is true (the room's keys stand aside).
//         Additions to the third argument, each optional: note (a pencil line under the rows: why there's no draft, or
//         where the words are heard), get (a "Get it" button: Chrome's speech pack, input/words.js install(), from that
//         press), again (a "Hear the words again" button). rows [] with a note or a button shows those alone
//
// What the hand look draws (§2.1, §2.3), beside the print look's: the title in the hand and the slates in mono, the header
// held at the top while the page follows the playhead; each section's name in a hand-drawn box; ruled lines, the
// words in Kalam 400 and each chord over its syllable in Kalam 700, the figures falling through to Atkinson; the
// singer's marks in pencil (✓ after a word, ↑ ↓ ~ over it, an underline under a stressed one; the print look draws them
// too); a line's alternates in pencil above it, right (a press swaps one in: sheet.line.alts then sheet.line.set, one
// step by you); the margin's column beside each line and its foot under each section; the highlighter (--marker) on the
// line under the playhead; the marks' legend at the foot. data-words="print" on the element (the front room's Print
// the words) sets the words in --font-ui; the chords and marks stay in the hand. The print look is the kitchen's,
// pixel for pixel: everything new is under [data-look="hand"] or in classes the print look never draws.
//
// Every edit is one store.dispatch by 'you': sheet.line.set (the line in its inline form, each chord on its syllable),
// sheet.line.add, sheet.line.remove, sheet.section.add, sheet.set { capo }. The house's lines (by 'overdub') carry no
// byline; you carry none on your own paper either; anyone else's line ends with theirs, in the paper's inks.

import { h, css, byline } from '../dom.js';
import {
  parseSheet, pasteOps, lineParts, lineWords, chordsOf, isBars, readChord, chordRow, shapesKey, soundingKey,
  keyName, newVerse, describeSheet, transposeChord, marksOf, MARK_NAMES,
} from '../../core/liveroom/sheet-text.js';
import { roomOf, sheetOf } from '../../core/liveroom/model.js';
import { beatsPerBar } from '../../core/music.js';
import { LINES } from '../../core/liveroom/lines/kitchen.js';

const CSS = `
.pp { background: var(--paper); color: var(--ink); padding: 20px 24px 28px; min-height: 100%; box-sizing: border-box; overflow: auto;
  font: 400 18px/1.7 var(--font-ui); text-align: left; position: relative; }
.pp-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; margin-bottom: 6px; }
.pp-title { margin: 0; font: 800 26px/1.15 var(--font-display); font-variation-settings: var(--font-display-vars); flex: 1 1 auto; min-width: 8ch; }
.pp-title[contenteditable="true"]:focus { outline: 1px dashed var(--ink-3); outline-offset: 3px; }
.pp-slate { font: 600 12px/1.6 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-3); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pp-slate button { font: 600 13px/1 var(--font-mono); color: var(--ink); background: none; border: 1px solid var(--ink-3); min-width: 26px; height: 26px; padding: 0 6px; cursor: pointer; }
.pp-slate button:focus-visible, .pp-flow button:focus-visible, .pp-tools button:focus-visible, .pp-row button:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.pp-flow { display: flex; flex-wrap: wrap; gap: 4px 8px; margin: 2px 0 12px; font: 600 13px/1.6 var(--font-mono); color: var(--ink-3); }
.pp-flow span.pp-now { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.pp-sec { margin: 0 0 14px; }
.pp-sec h3 { margin: 0 0 2px; font: 600 13px/1.6 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-3); }
.pp-line { position: relative; padding: 0 0 0 18px; cursor: text; min-height: 1.7em; white-space: pre-wrap; word-break: break-word; }
.pp-line.pp-has-chords { padding-top: 1.15em; }
.pp-seg { position: relative; display: inline; }
.pp-chord { position: absolute; left: 0; top: -1.2em; font: 700 15px/1 var(--font-mono); color: var(--ink); white-space: nowrap; }
.pp-chord.pp-unknown { text-decoration: underline dotted; text-underline-offset: 3px; color: var(--ink-3); }
.pp-bars { font: 700 15px/1.7 var(--font-mono); white-space: pre-wrap; }
.pp-bars .pp-unknown { text-decoration: underline dotted; text-underline-offset: 3px; color: var(--ink-3); }
.pp-hint { color: var(--ink-3); }
.pp-struck { display: block; color: var(--ink-3); text-decoration: line-through; font-size: 15px; line-height: 1.3; padding-left: 18px; }
.pp-line .by { font-size: inherit; margin-left: 0.5ch; }
.pp-tick::before { content: ''; position: absolute; left: 2px; bottom: 0.55em; width: 10px; height: 2px; background: var(--ink); transform: rotate(-20deg); }
.pp-edit { display: block; padding-left: 18px; }
.pp-edit input { width: 100%; box-sizing: border-box; font: 400 18px/1.5 var(--font-ui); color: var(--ink); background: transparent; border: 0; border-bottom: 1px solid var(--ink-3); padding: 2px 0; outline: none; }
.pp-row { display: flex; gap: 4px; overflow-x: auto; padding: 2px 0 4px 18px; }
.pp-row button { flex: none; font: 700 14px/1 var(--font-mono); color: var(--ink); background: none; border: 1px solid var(--ink-3); min-width: 44px; height: 32px; padding: 0 8px; cursor: pointer; }
.pp-tools { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.pp-tools button { font: 400 14px/1 var(--font-ui); color: var(--ink); background: none; border: 1px solid var(--ink-3); height: 32px; padding: 0 12px; cursor: pointer; }
.pp-draft { display: block; padding-left: 18px; color: var(--ink-3); font-size: 15px; line-height: 1.4; margin: 0 0 4px; }
.pp-draft .pp-heard { font: 600 12px/1.4 var(--font-mono); letter-spacing: 0.06em; text-transform: uppercase; }
.pp-draft input { width: calc(100% - 8ch); box-sizing: border-box; font: 400 15px/1.4 var(--font-ui); color: var(--ink-2); background: transparent; border: 0; border-bottom: 1px dashed var(--ink-3); padding: 1px 0; outline: none; }
.pp-draft-note { display: block; padding-left: 18px; color: var(--ink-3); font-size: 15px; line-height: 1.4; margin: 2px 0 4px; }
.pp-draft-tools { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 0 6px 18px; }
.pp-draft-tools button { font: 400 14px/1 var(--font-ui); color: var(--ink); background: none; border: 1px dashed var(--ink-3); height: 30px; padding: 0 10px; cursor: pointer; }
.pp-draft-tools button:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.pp-paste { width: 100%; min-height: 12em; box-sizing: border-box; font: 400 15px/1.5 var(--font-mono); color: var(--ink); background: transparent; border: 1px solid var(--ink-3); padding: 8px; }
@media (max-width: 760px) { .pp { font-size: 14px; line-height: 17px; padding: 14px 16px 20px; } .pp-line { min-height: 2em; } .pp-edit input { font-size: 16px; } .pp-row button { height: 44px; } }
/* the singer's marks, the drafts heard from singing, the margin: in either look (the print look meets them only on a
   sheet that has them) */
.pp-mark { color: var(--ink-3); font-style: normal; }
.pp-m-after { font: 400 0.72em/1 var(--font-ui); margin-left: 0.25em; position: relative; top: -0.45em; }
.pp-m-over { position: relative; display: inline-block; width: 0; height: 1em; }
.pp-m-over > i { position: absolute; right: 0.05em; bottom: 1.05em; font: 700 0.85em/1 var(--font-hand); font-style: normal; white-space: nowrap; }
.pp-stress { text-decoration: underline; text-decoration-color: var(--ink-3); text-decoration-thickness: 2px; text-underline-offset: 4px; }
.pp-tick .pp-mark, .pp-tick .pp-stress { color: var(--ink-2); text-decoration-color: var(--ink-2); }
.pp-rowx { display: grid; grid-template-columns: minmax(0, 1fr) var(--pp-margin, 128px); align-items: end; }
.pp-margin { align-self: stretch; display: flex; align-items: flex-end; min-width: 0; padding: 0 0 4px 8px; }
.pp-colhead { display: grid; grid-template-columns: minmax(0, 1fr) var(--pp-margin, 128px); color: var(--ink-3); }
.pp-colhead > span:last-child { padding-left: 8px; }
.pp-foot { color: var(--ink-3); }
.pp-htools button, .pp-offer button { font: 600 13px/1 var(--font-ui); color: var(--ink); background: none; border: 1px solid var(--ink-3); border-radius: var(--r-press); min-height: 30px; padding: 0 10px; cursor: pointer; }
.pp-htools button[aria-pressed="true"] { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.pp-htools button:focus-visible, .pp-offer button:focus-visible, .pp-alt:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.pp-htools kbd { font: 600 10px/1 var(--font-mono); color: inherit; opacity: 0.7; border: 1px solid currentColor; border-radius: 3px; padding: 2px 4px; margin-left: 6px; }
/* the hand (SINGING-SHEET.md §2.3; the mock, design/mock/singing-sheet/): Kalam for the words and chords, the figures
   Atkinson's (fonts.css leaves Kalam's digits out), ruled lines on grained paper, pencil in --ink-3 at 15 px and up */
.pp[data-look="hand"] { --pp-pad: 54px; --pp-rule-x: 40px; --pp-margin: 128px; --pp-grain: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .3  0 0 0 0 .25  0 0 0 0 .18  0 0 0 .07 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
  background: var(--paper) var(--pp-grain); background-attachment: local; font: 400 21px/1.42 var(--font-hand); padding: 0 20px 26px 0; }
.pp[data-look="hand"] .pp-top { position: sticky; top: 0; z-index: 2; background: var(--paper) var(--pp-grain); padding: 14px 0 2px var(--pp-pad); border-bottom: 1px solid var(--paper-rule); margin-right: -20px; padding-right: 20px; }
.pp[data-look="hand"] .pp-head { gap: 2px 12px; margin: 0; }
.pp[data-look="hand"] .pp-title { font: 700 30px/1.1 var(--font-hand); font-variation-settings: normal; }
.pp[data-look="hand"] .pp-slate { font-size: 11px; width: 100%; }
.pp[data-look="hand"] .pp-slate button { width: 24px; min-width: 24px; height: 24px; font-size: 12px; }
.pp[data-look="hand"] .pp-flow { margin: 2px 0 6px; }
.pp[data-look="hand"] .pp-body { position: relative; padding-top: 6px; background: linear-gradient(var(--paper-rule), var(--paper-rule)) no-repeat var(--pp-rule-x) 0 / 1px 100%; }
.pp[data-look="hand"] .pp-htools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 0 4px var(--pp-pad); }
.pp[data-look="hand"] .pp-hint-p { margin: 8px 6px 4px var(--pp-pad); color: var(--ink-2); }
.pp[data-look="hand"] .pp-colhead { padding-left: var(--pp-pad); font: 300 15px/1 var(--font-hand); margin: 8px 0 -4px; }
.pp[data-look="hand"] .pp-sec { margin: 0 0 8px; }
.pp[data-look="hand"] .pp-sec h3 { margin: 10px 0 4px; padding-left: var(--pp-pad); font: 700 18px/1.25 var(--font-hand); letter-spacing: 0; text-transform: none; color: var(--ink); }
.pp-box { display: inline-block; border: 2px solid var(--ink); border-radius: 3px 6px 4px 5px; padding: 0 7px; transform: rotate(-1deg); }
.pp[data-look="hand"] .pp-line { padding: 0 6px 0 var(--pp-pad); min-height: 1.5em; border-bottom: 1px solid var(--paper-rule); }
.pp[data-look="hand"] .pp-line.pp-has-chords { padding-top: 1.05em; }
.pp[data-look="hand"] .pp-chord { font: 700 17px/1 var(--font-hand); top: -1.05em; }
.pp[data-look="hand"] .pp-bars { font: 700 18px/1.5 var(--font-hand); letter-spacing: 0.02em; word-spacing: 0.25em; }
.pp[data-look="hand"] .pp-hint { color: var(--ink-3); }
.pp[data-look="hand"] .pp-struck { padding-left: var(--pp-pad); font: 300 15px/1.2 var(--font-hand); margin-top: 4px; }
.pp[data-look="hand"] .pp-tick::before { left: 24px; bottom: 0.6em; width: 12px; }
.pp[data-look="hand"] .pp-tick { background: linear-gradient(transparent 52%, var(--marker) 52%, var(--marker) 90%, transparent 90%) no-repeat var(--pp-pad) 0 / calc(100% - var(--pp-pad) - 6px) 100%; }
.pp[data-look="hand"] .pp-margin { border-bottom: 1px solid var(--paper-rule); }
.pp[data-look="hand"] .pp-foot { padding: 4px 0 0 var(--pp-pad); font: 300 15px/1.35 var(--font-hand); }
.pp[data-look="hand"] .pp-draft, .pp[data-look="hand"] .pp-draft-note { padding-left: var(--pp-pad); font: 300 17px/1.3 var(--font-hand); }
.pp[data-look="hand"] .pp-draft input { font: 300 17px/1.3 var(--font-hand); }
.pp[data-look="hand"] .pp-draft .pp-heard { font: 600 11px/1.4 var(--font-mono); }
.pp[data-look="hand"] .pp-draft-tools { padding-left: var(--pp-pad); }
.pp[data-look="hand"] .pp-draft-tools button { font: 600 13px/1 var(--font-ui); border-radius: var(--r-press); }
.pp-alts { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0 16px; padding: 2px 10px 0 var(--pp-pad, 18px); }
.pp-alt { font: 300 15px/1.25 var(--font-hand); color: var(--ink-3); background: none; border: 0; padding: 0 2px; cursor: pointer; transform: rotate(-2.5deg); text-align: right; }
.pp-alt:hover { color: var(--ink); }
.pp-alt .by { font-weight: 400; }
.pp-offer { margin: 8px 6px 4px var(--pp-pad, 18px); padding: 10px 12px 12px; border: 1.5px dashed var(--ink-3); border-radius: 6px 3px 5px 4px; }
.pp-offer p { margin: 0 0 8px; font: 400 19px/1.3 var(--font-hand); }
.pp-offer .pp-btns { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pp-offer small { display: block; margin-top: 8px; font: 400 12px/1.35 var(--font-ui); color: var(--ink-3); }
.pp[data-look="hand"] .pp-tools { padding-left: var(--pp-pad); margin-top: 14px; }
.pp[data-look="hand"] .pp-tools button { font: 600 13px/1 var(--font-ui); border-radius: var(--r-press); height: 30px; padding: 0 10px; }
.pp-legend { margin: 16px 16px 0 var(--pp-pad, 18px); padding-top: 8px; border-top: 1px solid var(--paper-rule); font: 400 12px/1.6 var(--font-ui); color: var(--ink-3); }
.pp-legend b { font: 700 15px/1 var(--font-hand); color: var(--ink); margin-right: 3px; }
.pp-legend code { font: 400 12px/1 var(--font-mono); color: var(--ink-2); }
.pp[data-look="hand"] .pp-edit { padding-left: var(--pp-pad); }
.pp[data-look="hand"] .pp-edit input { font: 400 21px/1.42 var(--font-hand); }
.pp[data-look="hand"] .pp-row { padding-left: var(--pp-pad); }
.pp[data-look="hand"] .pp-row button { font: 700 15px/1 var(--font-hand); border-radius: var(--r-press); }
.pp[data-look="hand"] .pp-row button.pp-markb { color: var(--ink-3); font: 400 15px/1 var(--font-ui); min-width: 36px; }
.pp[data-look="hand"] .pp-paste { margin-left: var(--pp-pad); width: calc(100% - var(--pp-pad)); }
/* Print the words: the words in Atkinson at the same sizes; the chords, the marks and the title stay in the hand */
.pp[data-look="hand"][data-words="print"] .pp-line, .pp[data-look="hand"][data-words="print"] .pp-edit input, .pp[data-look="hand"][data-words="print"] .pp-struck,
.pp[data-look="hand"][data-words="print"] .pp-draft, .pp[data-look="hand"][data-words="print"] .pp-draft input, .pp[data-look="hand"][data-words="print"] .pp-alt, .pp[data-look="hand"][data-words="print"] .pp-offer p { font-family: var(--font-ui); }
@media (max-width: 760px) {
  .pp[data-look="hand"] { --pp-pad: 36px; --pp-rule-x: 26px; --pp-margin: 84px; font-size: 18px; line-height: 1.42; padding: 0 8px 22px 0; }
  .pp[data-look="hand"] .pp-top { position: static; margin-right: -8px; padding-right: 8px; border-bottom: 0; }
  .pp[data-look="hand"] .pp-title { font-size: 26px; }
  .pp[data-look="hand"] .pp-chord { font-size: 15px; }
  .pp[data-look="hand"] .pp-bars { font-size: 16px; word-spacing: 0.1em; }
  .pp[data-look="hand"] .pp-tick::before { left: 12px; }
  .pp[data-look="hand"] .pp-edit input { font-size: 18px; }
  .pp-alts { justify-content: flex-start; }
  .pp-alt { transform: none; }
}
`;

const flowWord = (name, n) => {
  const base = String(name || '').replace(/\s+\d+$/, '');
  if (/^verse/i.test(base)) return `V${n}`;
  if (/^chorus/i.test(base)) return 'C';
  if (/^bridge/i.test(base)) return 'B';
  if (/^pre/i.test(base)) return 'P';
  if (/^intro/i.test(base)) return 'Intro';
  if (/^outro|^end/i.test(base)) return 'End';
  return base.slice(0, 6);
};
const flat = (s) => String(s).replace(/b(?=\d|m|$|\/|s|a|d|M)/g, '♭').replace(/#/g, '♯');

// the singer's marks drawn over the word they follow (✓ sits after it, in the line; _ underlines the word after it)
const OVER = new Set(['↑', '↓', '~']);
const MARKS_SHOWN = ['✓', '↑', '↓', '~', '_'];
const sortedParts = (p) => (p.sections || []).slice().sort((a, b) => a.start - b.start);

export function createPaper({ app, store, say = () => {}, look = 'print', margin = null, lines = null, ensure: making = 'mount', follow: following = 'even', slots = null }) {
  css('lr-paper', CSS);
  const el = h('section.pp.paper', { 'aria-label': 'The paper', dataset: { look } });
  // (the talkback's lines for the paper: the kitchen's unless the screen brings its own)
  const L = { table: LINES, unknown: 'k.unknown', blank: 'k.paper.blank', capoAfter: 'k.capo.after', read: 'k.paper.read', ...(lines || {}) };
  const said = (id) => { try { return L.table[id] ? String(L.table[id].text({})) : ''; } catch { return ''; } };
  const hand = look === 'hand';
  const byLines = following === 'lines';
  let printed = '', editing = null, ticked = null, takeWords = new Map(), pasting = false;
  // (the words heard from singing, by sheet section: { rows, keep, fix, note, get, again, fixing }; never the song's)
  const drafts = new Map();

  const sheet = () => sheetOf(store.get());
  // what the paper draws from: the sheet, the song's parts and their line times; with a margin, the takes too (it draws
  // which take plays each line)
  const sig = (p) => JSON.stringify([sheetOf(p), p.title, p.sections, p.tempo, p.meter, roomOf(p)?.parts, margin ? (p.tracks || []).map((t) => (t.clips || []).map((c) => `${c.id}:${c.start}:${c.length}:${c.mute ? 1 : 0}`).join()).join('|') : 0]);
  const dispatch = (ops, label) => {
    const r = store.dispatch(ops, { by: 'you', label });
    if (!r.ok && r.error) console.warn('overdub paper:', r.error);
    return r;
  };
  // a song with no paper yet gets a blank one: a title line, capo none, one [VERSE] (§6.1 "Blank"); the house's
  function ensure() {
    const p = store.get();
    if (sheetOf(p)) return;
    store.dispatch([{ type: 'sheet.set', patch: { capo: 0 } }, { type: 'sheet.section.add', section: { name: 'Verse', lines: [{ text: '' }] } }], { by: 'overdub', label: 'A blank paper' });
  }

  function chordSpan(sym, key) {
    const ok = !!readChord(sym, key);
    return h(`span.pp-chord${ok ? '' : '.pp-unknown'}`, { title: ok ? null : said(L.unknown) }, flat(sym));
  }
  function lineEl(sec, line, key) {
    const text = line.text;
    const kids = [];
    if (isBars(text)) {
      const bars = h('span.pp-bars');
      for (const part of text.split(/(\s+)/)) {
        if (!part.trim() || part === '|' || part === '%' || part === '/') bars.append(part);
        else bars.append(readChord(part, key) ? flat(part) : h('span.pp-unknown', { title: said(L.unknown) }, part));
      }
      kids.push(bars);
    } else if (!text.trim()) {
      kids.push(h('span.pp-hint', sheet()?.sections.length === 1 && sec.lines.length === 1 ? said(L.blank) : ' '));
    } else {
      for (const part of lineParts(text)) {
        if (part.mark != null) { kids.push(markSeg(part)); continue; }
        const seg = h('span.pp-seg', part.chord != null ? chordSpan(part.chord, key) : null, part.text || (part.chord != null ? ' ' : ''));
        kids.push(seg);
      }
    }
    if (line.by && line.by !== 'you' && line.by !== 'overdub') { const b = byline(line.by, { app }); if (b) kids.push(' · ', b); }
    const was = takeWords.get(line.id);
    const struck = was != null && was !== lineWords(text) && was.trim() ? h('span.pp-struck', { 'aria-label': 'the words in the take' }, was) : null;
    // (a mark over a word needs the chords' headroom, as a chord does)
    const above = !isBars(text) && (chordsOf(text).length || marksOf(text).some((m) => OVER.has(m.mark)));
    const marks = marksOf(text).map((m) => MARK_NAMES[m.mark] || m.mark);
    const row = h(`div.pp-line${above ? '.pp-has-chords' : ''}`, { dataset: { line: line.id, section: sec.id }, tabIndex: 0, role: 'button', 'aria-label': `${lineWords(text) || text || 'empty line'}${marks.length ? ` (marked: ${marks.join(', ')})` : ''}: edit` }, ...kids);
    row.addEventListener('click', () => edit(sec.id, line.id));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); edit(sec.id, line.id); } });
    const alts = hand ? altsEl(sec, line) : null;
    if (!alts) return struck ? h('div', struck, row) : row;
    return h('div', alts, struck, row);
  }
  // a mark: ✓ after the word before it, ↑ ↓ ~ over that word's end, _ under the word after it (pencil; named for a
  // screen reader)
  function markSeg(part) {
    const m = part.mark, name = MARK_NAMES[m] || m;
    if (m === '_') {
      const w = /^(\s*)(\S+)([\s\S]*)$/.exec(part.text || '');
      return h('span.pp-seg', w ? [w[1], h('span.pp-stress', { title: name }, w[2]), w[3]] : part.text || '');
    }
    const glyph = OVER.has(m) ? h('span.pp-mark.pp-m-over', { role: 'img', 'aria-label': name, title: name }, h('i', m)) : h('span.pp-mark.pp-m-after', { role: 'img', 'aria-label': name, title: name }, m);
    return h('span.pp-seg', glyph, part.text || '');
  }
  // a line's alternates, in pencil above it: a press swaps one in, the line's words going to the margin in its place
  function altsEl(sec, line) {
    const alts = Array.isArray(line.alts) ? line.alts : [];
    if (!alts.length) return null;
    return h('div.pp-alts', ...alts.map((a, i) => {
      const by = a.by && a.by !== 'you' && a.by !== 'overdub' ? byline(a.by, { app }) : null;
      return h('button.pp-alt', { type: 'button', 'aria-label': `Swap in the other line: ${a.text}`, title: 'Swap it in (⌘Z swaps back)', onclick: (e) => { e.stopPropagation(); swapAlt(sec.id, line.id, i); } }, '↙ ', lineWords(a.text) || a.text, by ? [' · ', by] : null);
    }));
  }
  function swapAlt(section, lineId, i) {
    const { l } = find(section, lineId);
    const alt = l?.alts?.[i];
    if (!alt) return;
    const rest = l.alts.map((a, k) => (k === i ? (l.text.trim() ? { text: l.text } : null) : { text: a.text })).filter(Boolean);
    dispatch([{ type: 'sheet.line.alts', section, line: lineId, alts: rest.length ? rest : null }, { type: 'sheet.line.set', section, line: lineId, patch: { text: alt.text } }], 'The other line');
  }
  // a screen's slot (slots.head, slots.offer, the margin), never allowed to take the paper down with it
  function slot(which, ...args) {
    try {
      const fn = which === 'margin' ? margin : slots?.[which];
      const out = typeof fn === 'function' ? fn(...args) : null;
      return out instanceof Node ? out : null;
    } catch (e) { console.error('overdub paper:', which, e); return null; }
  }
  // the marks' legend, in small print at the foot (the hand): what each pencil mark means and how it's typed
  function legend() {
    const items = MARKS_SHOWN.map((m) => [h('b', m === '_' ? h('span.pp-stress', ' _ ') : m), MARK_NAMES[m]]);
    return h('p.pp-legend', 'Pencil marks, typed in a line in brackets (', h('code', 'night[*✓]'), '): ', ...items.flatMap((x, i) => (i ? [' · ', ...x] : x)));
  }

  function draw() {
    const p = store.get(), sh = sheetOf(p);
    printed = sig(p);
    if (pasting) return;
    // (a redraw replaces what has the focus: a take's button in the margin gets it back, by its data-focus)
    const held = el.contains(document.activeElement) ? /** @type {any} */ (document.activeElement).dataset?.focus : null;
    if (held) queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const b = [...el.querySelectorAll('[data-focus]')].find((x) => /** @type {any} */ (x).dataset.focus === held);
      /** @type {any} */ (b)?.focus({ preventScroll: true });
    });
    el.replaceChildren();
    // the header: the title, the slates (capo, the key it sounds in, the meter, the time once there's a take)
    const title = h('h2.pp-title', { contentEditable: 'true', spellcheck: 'false', 'aria-label': 'Title' }, p.title && p.title !== 'Untitled' ? p.title : 'Untitled');
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } e.stopPropagation(); });
    title.addEventListener('blur', () => { const t = title.textContent.trim().slice(0, 200); if (t && t !== p.title) dispatch([{ type: 'project.set', patch: { title: t } }], 'The title'); });
    const capo = sh?.capo || 0;
    // (the key it sounds in, once there's something to read it from: a chord on the paper, or a take; a blank song's
    // own key is nobody's yet)
    const heard = (p.tracks || []).some((t) => (t.clips || []).some((c) => c.kind === 'audio' || c.asset));
    const sk = sh && (heard || (sh.sections || []).some((x) => (x.lines || []).some((l) => chordsOf(l.text).length)) || sh.key) ? soundingKey(sh, p) : null;
    const room = roomOf(p);
    const slate = h('div.pp-slate',
      h('button', { 'aria-label': 'Capo down', onclick: () => setCapo(capo - 1), disabled: capo <= 0 }, '−'),
      h('span', capo ? `Capo ${capo}` : 'Capo —'),
      h('button', { 'aria-label': 'Capo up', onclick: () => setCapo(capo + 1), disabled: capo >= 11 }, '+'),
      sk ? h('span', `· Sounds in ${flat(sk.root)}${sk.scale === 'minor' ? ' minor' : ''}`) : null,
      Array.isArray(sh?.time) || (p.meter && beatsPerBar(p.meter) !== 4) ? h('span', `· ${(sh?.time || p.meter).join('/')}`) : null,
      room?.master ? h('span', `· ~${Math.round(p.tempo)} BPM`) : null);
    // (the hand: the header held at the top while the page follows the playhead, the rest under it on the ruled body;
    // the print look puts both straight on the paper, as it always has)
    const top = hand ? h('div.pp-top') : el, body = hand ? h('div.pp-body') : el;
    if (hand) el.append(top, body);
    top.append(h('div.pp-head', title, slate));
    // the flow: the song's parts in order, a run of one part as ×2
    const secs = (p.sections || []).slice().sort((a, b) => a.start - b.start);
    if (secs.length) {
      const flow = h('div.pp-flow', { 'aria-label': 'The song in order' });
      let verse = 0, prev = null;
      const words = [];
      for (const s of secs) {
        const ss = room?.parts?.[s.id]?.sheet || s.name;
        if (/^verse/i.test(s.name) && ss !== prev) verse++;
        if (ss === prev && words.length) { words[words.length - 1].n++; words[words.length - 1].ids.push(s.id); continue; }
        words.push({ w: flowWord(s.name, verse), n: 1, ids: [s.id] });
        prev = ss;
      }
      words.forEach((x, i) => { if (i) flow.append('·'); flow.append(h('span', { dataset: { sections: x.ids.join(' ') } }, x.n > 1 ? `${x.w} ×${x.n}` : x.w)); });
      top.append(flow);
    }
    const tools = () => h('div.pp-tools',
      h('button', { onclick: addVerse }, 'New verse'),
      h('button', { onclick: () => addSection('Chorus') }, 'Chorus'),
      h('button', { onclick: () => addSection('Bridge') }, 'Bridge'),
      h('button', { onclick: openPaste }, 'Paste a song'));
    if (hand) {
      const head = slot('head');
      if (head) body.append(h('div.pp-htools', head));
    }
    if (!sh) {
      // (the hand: nothing's written until the first edit, so the blank paper says how, and its tools make it)
      if (hand) body.append(h('p.pp-hint-p', said(L.blank)), tools(), legend());
      return;
    }
    const key = shapesKey(sh, p);
    // the margin beside each line (the takes): a column only when it has something in it
    const cells = new Map();
    if (margin) for (const sec of sh.sections) for (const line of sec.lines) { const c = slot('margin', sec, line); if (c) cells.set(line.id, c); }
    if (cells.size) body.append(h('div.pp-colhead', { 'aria-hidden': 'true' }, h('span'), h('span', 'takes')));
    for (const sec of sh.sections) {
      const box = h('div.pp-sec', { dataset: { section: sec.id } }, h('h3', hand ? h('span.pp-box', sec.name) : `[${sec.name}]`));
      for (const line of sec.lines) {
        const it = editing && editing.line === line.id ? editorEl(sec, line, key) : lineEl(sec, line, key);
        // (what was heard sits under the line, outside its row, so the margin stays beside the line itself)
        box.append(cells.size ? h('div.pp-rowx', it, h('div.pp-margin', cells.get(line.id) || null)) : it, ...draftEls(sec, line.id));
      }
      box.append(...draftEls(sec, null));
      if (hand && !sec.lines.some((l) => lineWords(l.text).trim()) && !(editing && editing.section === sec.id)) { const o = slot('offer', sec); if (o) box.append(o); }
      if (margin) { const f = slot('margin', sec, null); if (f) box.append(h('div.pp-foot', f)); }
      body.append(box);
    }
    body.append(tools());
    if (hand) body.append(legend());
    if (editing) queueMicrotask(() => { const i = el.querySelector('.pp-edit input'); if (i && document.activeElement !== i) { i.focus(); const at = editing.at ?? i.value.length; i.setSelectionRange(at, at); } });
  }

  // a section's draft, in pencil: the rows under a line (lineId), or (null) the offered new lines, the note and the
  // buttons after the last line
  function draftEls(sec, lineId) {
    const d = drafts.get(sec.id);
    if (!d) return [];
    const known = new Set(sec.lines.map((l) => l.id));
    const rows = d.rows.filter((r) => (lineId == null ? !r.line || !known.has(r.line) : r.line === lineId));
    const out = rows.map((r) => {
      if (!d.fixing) return h('span.pp-draft', { 'aria-label': `heard: ${r.text}` }, h('span.pp-heard', 'heard'), ' ', r.text);
      const input = h('input', { type: 'text', value: r.text, maxLength: 200, 'aria-label': `${sec.name}: heard`, spellcheck: 'true' });
      input.addEventListener('input', () => { r.text = input.value; });
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); d.fixing = false; d.keep?.(); }
        else if (e.key === 'Escape') { e.preventDefault(); d.fixing = false; draw(); }
      });
      return h('span.pp-draft', h('span.pp-heard', 'heard'), ' ', input);
    });
    if (lineId != null) return out;
    if (d.note) out.push(h('span.pp-draft-note', d.note));
    const btns = [];
    if (d.rows.length && d.keep) btns.push(h('button', { onclick: () => { d.fixing = false; d.keep(); } }, 'Keep'));
    if (d.rows.length && !d.fixing) btns.push(h('button', { onclick: () => { d.fixing = true; draw(); queueMicrotask(() => el.querySelector(`.pp-sec[data-section="${sec.id}"] .pp-draft input`)?.focus()); d.fix?.(); } }, 'Fix'));
    if (d.get) btns.push(h('button', { onclick: () => d.get() }, 'Get it'));
    if (d.again) btns.push(h('button', { onclick: () => d.again() }, 'Hear the words again'));
    if (btns.length) out.push(h('div.pp-draft-tools', { role: 'group', 'aria-label': `${sec.name}: the words heard` }, ...btns));
    return out;
  }
  function draft(sectionId, rows, { keep = null, fix = null, note = null, get = null, again = null } = {}) {
    const list = Array.isArray(rows) ? rows.filter((r) => r && typeof r.text === 'string') : [];
    if (!list.length && !note && !get && !again) drafts.delete(sectionId);
    else drafts.set(sectionId, { rows: list, keep, fix, note: note ? String(note) : null, get, again, fixing: false });
    if (!editing && !pasting) draw();
  }

  // a line being edited: its inline form ("Somewhere a [G]paper [Em]moon"), the chord row above it
  function editorEl(sec, line, key) {
    const input = h('input', { type: 'text', value: line.text, maxLength: 200, 'aria-label': `${sec.name}: a line`, spellcheck: 'true', dataset: { line: line.id } });
    const row = h('div.pp-row', { role: 'toolbar', 'aria-label': 'Chords' }, ...chordRow(sheet(), store.get()).map((sym) => h('button', {
      onmousedown: (e) => e.preventDefault(),
      onclick: () => { const a = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, a) + `[${sym}]` + input.value.slice(input.selectionEnd ?? a); const at = a + sym.length + 2; input.focus(); input.setSelectionRange(at, at); },
    }, flat(sym))));
    // (the hand: the three pencil marks at the end of the row, typed where the cursor is: ✓ breathe, ↑ ↓ the melody)
    if (hand) for (const m of ['✓', '↑', '↓']) row.append(h('button.pp-markb', {
      type: 'button', 'aria-label': `Mark: ${MARK_NAMES[m]}`, title: MARK_NAMES[m],
      onmousedown: (e) => e.preventDefault(),
      onclick: () => { const a = input.selectionStart ?? input.value.length; const t = `[*${m}]`; input.value = input.value.slice(0, a) + t + input.value.slice(input.selectionEnd ?? a); const at = a + t.length; input.focus(); input.setSelectionRange(at, at); },
    }, m));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(sec.id, line.id, input.value, { next: true, at: input.selectionStart }); }
      // (Esc stops editing and keeps what was typed: it's a sheet of words, and a line typed and then lost is worse
      // than one to take out again with ⌘Z)
      else if (e.key === 'Escape') { e.preventDefault(); commit(sec.id, line.id, input.value, {}); }
      else if (e.key === 'Backspace' && !input.value) { e.preventDefault(); removeLine(sec.id, line.id); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(sec.id, line.id, input.value, e.key === 'ArrowUp' ? -1 : 1); }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (editing && editing.line === line.id && !el.contains(document.activeElement)) commit(sec.id, line.id, input.value, {}); }, 0));
    return h('div.pp-edit', row, input);
  }

  function edit(section, line, at = null) { editing = { section, line, at }; draw(); }
  function find(section, line) { const sh = sheet(); const s = sh?.sections.find((x) => x.id === section); return { sh, s, l: s?.lines.find((x) => x.id === line) }; }
  function commit(section, line, typed, { next = false, at = null }) {
    const { s, l } = find(section, line);
    if (!s || !l) { editing = null; draw(); return; }
    // (the line as typed: the editor holds it in its inline form, "Somewhere a [G]paper [Em]moon", so a chord stays on
    // its syllable as the words round it change, and a chord taken out stays out)
    const text = String(typed).slice(0, 200);
    const ops = [];
    if (text !== l.text) ops.push({ type: 'sheet.line.set', section, line, patch: { text } });
    let nextId = null;
    if (next) {
      const idx = s.lines.indexOf(l);
      // Enter in the middle of the words splits the line there (the chords go with their words)
      ops.push({ type: 'sheet.line.add', section, line: { text: '' }, index: idx + 1, ref: 'nl' });
    }
    editing = null;
    if (ops.length) {
      const r = dispatch(ops, next ? 'A new line' : 'A line');
      nextId = r.ok && r.created ? r.created.nl : null;
    }
    if (nextId) edit(section, nextId); else draw();
  }
  function removeLine(section, line) {
    const { s } = find(section, line);
    if (!s) return;
    const idx = s.lines.findIndex((x) => x.id === line);
    const prev = s.lines[idx - 1];
    editing = null;
    if (s.lines.length > 1) dispatch([{ type: 'sheet.line.remove', section, line }], 'A line out');
    if (prev) edit(section, prev.id); else draw();
  }
  function move(section, line, typed, dir) {
    const sh = sheet();
    const all = sh.sections.flatMap((s) => s.lines.map((l) => ({ s: s.id, l: l.id })));
    const i = all.findIndex((x) => x.l === line);
    const to = all[i + dir];
    const { l } = find(section, line);
    const text = String(typed).slice(0, 200);
    if (l && text !== l.text) dispatch([{ type: 'sheet.line.set', section, line, patch: { text } }], 'A line');
    if (to) edit(to.s, to.l); else { editing = null; draw(); }
  }
  function setCapo(c) {
    const sh = sheet();
    if (!sh || c < 0 || c > 11) return;
    dispatch([{ type: 'sheet.set', patch: { capo: c } }], c ? `Capo ${c}` : 'No capo');
    // the takes made at another capo: as a fact, once
    const room = roomOf(store.get());
    const off = Object.entries(room?.takes || {}).filter(([, t]) => (t.capo || 0) !== c);
    if (off.length) {
      const p = store.get();
      const nums = off.map(([id]) => { for (const t of p.tracks) { const k = t.clips.find((x) => x.id === id); if (k) { const m = /take (\d+)/.exec(k.name || ''); return m ? +m[1] : null; } } return null; }).filter((x) => x != null);
      if (nums.length) say(L.capoAfter, { takes: nums, capo: off[0][1].capo || 0 });
    }
  }
  function addVerse() {
    const v = newVerse(sheet());
    const r = dispatch([{ type: 'sheet.section.add', section: v, ref: 'nv' }], v.name);
    const s = r.ok && sheet().sections.find((x) => x.id === r.created?.nv);
    if (s) edit(s.id, s.lines[0].id);
  }
  function addSection(name) {
    const have = (sheet()?.sections || []).filter((s) => s.name.replace(/\s+\d+$/, '') === name).length;
    const r = dispatch([{ type: 'sheet.section.add', section: { name: have ? `${name} ${have + 1}` : name, lines: [{ text: '' }] }, ref: 'ns' }], name);
    const s = r.ok && sheet().sections.find((x) => x.id === r.created?.ns);
    if (s) edit(s.id, s.lines[0].id);
  }
  function openPaste() {
    pasting = true;
    const ta = h('textarea.pp-paste', { 'aria-label': 'Paste a song: ChordPro, or chords over words', placeholder: '[Verse]\nG         Em\nSomewhere a paper moon…' });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { pasting = false; draw(); } });
    el.replaceChildren(h('div.pp-head', h('h2.pp-title', 'Paste a song')), ta, h('div.pp-tools',
      h('button', { onclick: () => { pasting = false; paste(ta.value); } }, 'Put it on the paper'),
      h('button', { onclick: () => { pasting = false; draw(); } }, 'Cancel')));
    ta.focus();
  }
  // a song's text onto the paper, in one step by you: "Read 3 sections, 14 lines, 5 chords: G, C, D, Em, Am. Capo 2."
  function paste(text) {
    const parsed = parseSheet(text);
    if (!parsed.sections.length) return { ok: false };
    const { ops } = pasteOps(store.get(), parsed);
    const r = dispatch(ops, 'The paper');
    if (r.ok) {
      const d = describeSheet(parsed);
      say(L.read, { sections: d.sections, lines: d.lines, count: d.chords.length, chords: d.chords.map(flat).slice(0, 8), capo: parsed.capo || 0 });
    }
    draw();
    return r;
  }

  // where the song is, on the paper: the part at beat b, its sheet section, and its lines in song beats
  // ([{ id, text, from, to }]). follow 'lines' reads the part's line times (room.parts[part].lines, beats from its first
  // beat) where it has them and spaces the rest evenly, never earlier than the line before; 'even' spaces them all
  function sheetFor(p, sh, s) {
    const ss = roomOf(p)?.parts?.[s.id]?.sheet;
    if (ss) return sh.sections.find((x) => x.id === ss) || null;
    const exact = sh.sections.find((x) => x.name === s.name);
    if (exact || !byLines) return exact || null;
    // (the front room's parts are named as the song names them, "Verse 2", and the paper may hold one "Verse")
    const base = (n) => String(n || '').replace(/\s+\d+$/, '').toLowerCase();
    return sh.sections.find((x) => base(x.name) === base(s.name)) || null;
  }
  function timesOf(p, s, sec) {
    const n = sec.lines.length, t = (byLines && roomOf(p)?.parts?.[s.id]?.lines) || {};
    const out = [];
    let prev = s.start;
    sec.lines.forEach((l, i) => {
      const at = Number.isFinite(t[l.id]) ? s.start + Math.min(Math.max(0, t[l.id]), s.length) : s.start + (i * s.length) / n;
      prev = Math.max(prev, at);
      out.push({ id: l.id, text: l.text, from: prev, to: 0 });
    });
    out.forEach((x, i) => { x.to = i + 1 < out.length ? out[i + 1].from : s.start + s.length; });
    return out;
  }
  const partAt = (p, b) => (p.sections || []).find((x) => b >= x.start && b < x.start + x.length) || null;
  // the line being sung at beat b. 'lines': by the line times, a beat early (it turns before the line starts, never
  // after), so at a part's last beat it's already the next part's first line. 'even': the kitchen's, as it was
  function lineAt(p, sh, b) {
    const s = (byLines && partAt(p, b + 1)) || partAt(p, b);
    const sec = s && sheetFor(p, sh, s);
    if (!sec || !sec.lines.length) return { s, sec: null, lines: [], i: -1 };
    if (!byLines) return { s, sec, lines: null, i: Math.min(sec.lines.length - 1, Math.floor(((b - s.start) / s.length) * sec.lines.length)) };
    const lines = timesOf(p, s, sec);
    let i = 0;
    lines.forEach((x, k) => { if (x.from <= b + 1 + 1e-9) i = k; });
    return { s, sec, lines, i };
  }

  // the pencil tick: the line under the playhead, the page following it
  function follow() {
    const engine = app?.engine;
    const p = store.get(), sh = sheetOf(p);
    let id = null;
    if (engine?.playing && sh && Number.isFinite(engine.beat)) {
      const b = engine.beat;
      const s = (p.sections || []).find((x) => b >= x.start && b < x.start + x.length);
      const at = lineAt(p, sh, b);
      if (at.sec && at.i >= 0) id = at.sec.lines[at.i].id;
      for (const f of el.querySelectorAll('.pp-flow span')) f.classList.toggle('pp-now', !!s && f.dataset.sections.split(' ').includes(s.id));
    }
    if (id === ticked) return;
    el.querySelector('.pp-tick')?.classList.remove('pp-tick');
    ticked = id;
    const row = id ? el.querySelector(`.pp-line[data-line="${id}"]`) : null;
    if (row) {
      row.classList.add('pp-tick');
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!hand) row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      else {
        // (the hand's paper is its own scroller beside the stage: it scrolls itself, never the room around it, and keeps
        // the line in the middle of what's under the held header)
        const a = el.getBoundingClientRect(), r = row.getBoundingClientRect(), head = el.querySelector('.pp-top')?.offsetHeight || 0;
        const to = el.scrollTop + (r.top - a.top) - head - (el.clientHeight - head) / 2 + r.height / 2;
        if (el.scrollHeight > el.clientHeight) el.scrollTo({ top: Math.max(0, to), behavior: reduce ? 'auto' : 'smooth' });
      }
    }
  }

  // the music stand's model (§2.4): the line now and the next, a beat early
  function stand({ beat } = {}) {
    const p = store.get(), sh = sheetOf(p), engine = app?.engine;
    const b = Number.isFinite(beat) ? beat : engine?.playing && Number.isFinite(engine.beat) ? engine.beat : null;
    if (b == null || !sh) return null;
    const s = partAt(p, b + 1) || partAt(p, b);
    const sec = s && sheetFor(p, sh, s);
    if (!sec || !sec.lines.length) return null;
    const lines = timesOf(p, s, sec);
    let i = 0;
    lines.forEach((x, k) => { if (x.from <= b + 1 + 1e-9) i = k; });
    const now = lines[i];
    let next = lines[i + 1] || null;
    if (!next) {
      // (the section's last line: the next part's first, as the stand shows it at a section's last bar)
      const after = sortedParts(p).find((x) => x.start >= s.start + s.length - 1e-6 && x.id !== s.id);
      const nsec = after && sheetFor(p, sh, after);
      if (nsec?.lines.length) next = timesOf(p, after, nsec)[0];
    }
    const bpb = beatsPerBar(p.meter);
    const bars = Math.max(1, Math.round(s.length / bpb));
    const bar = Math.min(bars, Math.max(1, Math.floor((b - s.start) / bpb + 1e-6) + 1));
    const at = Math.min(1, Math.max(0, (b - now.from) / Math.max(1e-6, now.to - now.from)));
    // the next chord: the first one past where the line is now (by the share of its words gone), else the next line's
    const words = lineWords(now.text).length;
    // (turned a beat early, the line hasn't started: its first chord is still ahead)
    const pos = b < now.from ? -1 : at * words;
    const ahead = isBars(now.text) ? null : chordsOf(now.text).find((c) => c.at > pos + 1e-9);
    const nextChord = ahead ? ahead.sym : next ? chordsOf(next.text)[0]?.sym || null : null;
    const empty = !sec.lines.some((l) => lineWords(l.text).trim());
    const copy = (x) => (x ? { id: x.id, text: x.text, from: x.from, to: x.to } : null);
    return { part: s.id, section: sec.id, name: s.name, bar, bars, now: copy(now), next: copy(next), nextChord, at, empty };
  }

  if (making !== 'edit') ensure();
  draw();
  const off = store.on('change', () => {
    const p = store.get();
    const now = sig(p);
    if (now !== printed && !editing && ![...drafts.values()].some((d) => d.fixing)) draw();
  });
  return {
    el,
    frame() { if (!editing && !pasting) follow(); },
    editing: () => !!editing || pasting || [...drafts.values()].some((d) => d.fixing),
    markTake() { takeWords = new Map(); for (const s of sheet()?.sections || []) for (const l of s.lines) takeWords.set(l.id, lineWords(l.text)); },
    paste,
    redraw: draw,
    stand,
    draft,
    unmount() { try { off?.(); } catch { /* gone */ } el.remove(); },
  };
}

export { keyName, transposeChord };
