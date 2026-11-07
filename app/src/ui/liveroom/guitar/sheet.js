// The paper in the front room [ui; the singing sheet's stream A] (docs/research/SINGING-SHEET.md §2, §2.5; the mock,
// design/mock/singing-sheet/). The kitchen table's paper (ui/liveroom/paper.js), moved into the front room (room.place
// 'acoustic') and written in the hand: a column to the right of the stage on a desktop, under it on a phone, always
// there in the front room and never in the club. Nothing is written by opening it (ensure: 'edit'): the first edit, or
// New verse, makes the paper, one step by you. The tick follows the part's line times a beat early (follow: 'lines');
// the margin beside each line is the takes' (./sheet-margin.js marginFor(R), stream D); a section with no words offers
// Sing it (the takes view's record('V', { section }), stream B; the small print where the words are heard, ./heard.js) and Type the words. W folds the column away and back
// (the width goes back to the stage, the camera refits); Print the words sets the words in Atkinson. Both are this
// browser's (./prefs.js paperFolded, printWords), never the song's. While a line is being typed the room's keys stand
// aside (editing(), read by ./keys.js through ./index.js).
//
//   mount(R) -> { press(id), frame(now), unmount(), paper, editing(), shown(), fold(folded?), printWords(on?) }
//     press      'words' (W: fold the paper away or bring it back; in the club it says the paper's in the front room)
//     paper      createPaper's API (made once, at mount, so it's there for the other streams: stream C's drafts reach it
//                as R.parts.sheet.paper.draft, the stand reads R.parts.sheet.paper.stand)
//     editing()  a line, the title or the paste is being typed
//     shown()    the column is up (the front room, not folded)
//     fold(f?)   fold (true), unfold (false) or flip (no arg); returns whether it's folded now
//     printWords(on?)   the words in Atkinson (true) or the hand (false), or flip; returns it

import { h, css } from '../../dom.js';
import { createPaper } from '../paper.js';
import { isAcousticRoom } from '../../../core/liveroom/guitar/acoustic.js';
import { lineWords } from '../../../core/liveroom/sheet-text.js';
import { marginFor } from './sheet-margin.js';
import { LINES, lineOf } from './sheet-lines.js';
import { WORDS_CANT, WORDS_HERE } from '../../../input/words.js';

const CSS = `
.gr-side { flex: none; width: clamp(360px, 42vw, 600px); min-width: 0; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid #000; background: var(--paper); }
.gr-side[hidden] { display: none; }
.gr-side > .pp { flex: 1 1 auto; min-height: 0; height: 100%; overflow: auto; overscroll-behavior: contain; }
.lr-tools .gr-sh-btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font: 600 13px/1 var(--font-ui); color: var(--text-2); white-space: nowrap; padding: 6px 2px; }
.lr-tools .gr-sh-btn:hover, .lr-tools .gr-sh-btn[aria-pressed="true"] { color: var(--text); }
.lr-tools .gr-sh-btn:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.lr-tools .gr-sh-btn[hidden] { display: none; }
.gr-sh-btn kbd { font: 600 10px/1 var(--font-mono); color: var(--text-3); border: 1px solid #3a352c; border-radius: 3px; padding: 2px 4px; }
@media (max-width: 760px) {
  .gr[data-paper="1"] .gr-main { flex-direction: column; }
  .gr[data-paper="1"] .gr-main > .gr-view { flex: 0 0 auto; height: 44%; min-height: 220px; }
  .gr-side { width: auto; flex: 1 1 auto; border-left: 0; border-top: 1px solid #000; }
  /* (a voice take on a phone: the stand is the paper, so it takes the room's whole height, the keys under it) */
  .gr[data-paper="1"][data-singing="1"] .gr-main > .gr-view { flex: 1 1 auto; height: auto; }
  .gr[data-paper="1"][data-singing="1"] .gr-side { display: none; }
  /* (a phone's header is full already: the chip shows only to bring a folded paper back) */
  .lr-tools .gr-sh-btn[aria-pressed="true"] { display: none; }
}
`;

export function mount(R) {
  css('gr-sheet', CSS);
  const { store, gprefs } = R;
  const side = R.el.side || null;
  const tell = (id, vars) => { const t = lineOf(id, vars); if (t) R.say(t); };
  const front = () => isAcousticRoom(store.get());

  // the paper's own tools, under its header: Print the words and the fold (stream B and D add theirs beside them)
  const printBtn = h('button', { type: 'button', 'aria-pressed': 'false', title: 'The words in print instead of the hand (the chords stay in the hand)', onclick: () => printWords() }, 'Print the words');
  const foldBtn = h('button', { type: 'button', title: 'Fold the paper away; W brings it back', onclick: () => fold(true) }, 'Fold it away', h('kbd', 'W'));
  // (Hear it line by line, the comp's listen-back, beside them once a part has a voice take: ./sheet-comp.js tool())
  const head = () => { let comp = null; try { comp = R.parts.comp?.tool?.() || null; } catch (e) { console.error('the paper: the comp’s tool', e); } return h('span', { style: { display: 'contents' } }, comp, printBtn, foldBtn); };
  // under a section with no words: sing it (a voice take of the part that plays it), or type them
  function offer(sec) {
    const part = partOf(sec);
    const sing = part && typeof R.parts.takes?.record === 'function'
      ? h('button', { type: 'button', onclick: () => { const r = R.parts.takes.record('V', { section: part.id }); if (r && !r.ok && r.error) R.say(r.error); } }, `Sing ${sec.name}`)
      : null;
    const type = h('button', { type: 'button', onclick: () => { const l = sec.lines.find((x) => !lineWords(x.text).trim()) || sec.lines[0]; const row = l && paper.el.querySelector(`.pp-line[data-line="${l.id}"]`); row?.click(); } }, 'Type the words');
    // (the small print: where the words are heard, ./heard.js; this browser can't, and it says so)
    let st = null;
    try { st = R.heard?.status?.() ?? null; } catch { st = null; }
    const small = R.heard ? h('small', st === 'unavailable' ? WORDS_CANT : WORDS_HERE) : null;
    return h('div.pp-offer', h('p', lineOf('gsheet.offer')), h('div.pp-btns', sing, type), small);
  }
  // the song's part that plays a sheet section: linked, or by name (Verse for Verse 2), the first in the song
  function partOf(sec) {
    const p = store.get(), parts = (p.sections || []).slice().sort((a, b) => a.start - b.start);
    const base = (n) => String(n || '').replace(/\s+\d+$/, '').toLowerCase();
    return parts.find((s) => p.room?.parts?.[s.id]?.sheet === sec.id) || parts.find((s) => s.name === sec.name) || parts.find((s) => base(s.name) === base(sec.name)) || null;
  }

  const paper = createPaper({
    app: R.app, store, say: tell, look: 'hand', ensure: 'edit', follow: 'lines', margin: marginFor(R), slots: { head, offer },
    lines: { table: LINES, unknown: 'gsheet.unknown', blank: 'gsheet.blank', capoAfter: 'gsheet.capo.after', read: 'gsheet.read' },
  });
  if (side) side.append(paper.el);

  // the header's chip: the paper, up or folded (the front room only)
  const chip = h('button.gr-sh-btn', { type: 'button', hidden: true, 'aria-pressed': 'true', title: 'The paper: fold it away or bring it back (W)', onclick: (e) => { e.currentTarget.blur(); R.press('words'); } }, 'The paper', h('kbd', 'W'));
  if (R.el.tools) R.el.tools.append(chip);

  let shown = null, g = gprefs.get(), read = 0;
  function sync(now = 0) {
    // (this browser's prefs, read again a second at a time from the frame, so another tab's choice comes through)
    if (!now || now - read > 1000) { g = gprefs.get(); read = now; }
    const isFront = front(), up = isFront && !g.paperFolded && !!side;
    paper.el.dataset.words = g.printWords ? 'print' : 'hand';
    printBtn.setAttribute('aria-pressed', String(!!g.printWords));
    chip.hidden = !isFront;
    chip.setAttribute('aria-pressed', String(up));
    if (chip.isConnected === false && R.el.tools) R.el.tools.append(chip);
    if (up === shown) return;
    shown = up;
    if (side) side.hidden = !up;
    R.el.root.dataset.paper = up ? '1' : '';
    if (up) paper.redraw();
    // (the stage gets the width back, or gives it up: the camera refits from its ResizeObserver; once more here in case)
    queueMicrotask(() => { try { R.camera.refit(); } catch { /* fine */ } });
  }
  function fold(f) {
    const was = !!gprefs.get().paperFolded;
    const next = f === undefined ? !was : !!f;
    if (next !== was) gprefs.set({ paperFolded: next });
    sync();
    if (next && !was) tell('gsheet.fold');
    return next;
  }
  function printWords(on) {
    const next = on === undefined ? !gprefs.get().printWords : !!on;
    gprefs.set({ printWords: next });
    sync();
    return next;
  }
  sync();

  return {
    paper,
    editing: () => paper.editing(),
    shown: () => !!shown,
    fold,
    printWords,
    press(id) {
      if (id !== 'words') return false;
      if (!front()) { tell('gsheet.club'); return { ok: false, error: lineOf('gsheet.club') }; }
      fold();
      return { ok: true };
    },
    frame(now) {
      sync(now);
      // (a voice take's stand up: the phone's layout gives it the room, ./takes-rec.js grt-voice)
      const singing = !!R.el.over && !R.el.over.hidden && R.el.over.classList.contains('grt-voice');
      if ((R.el.root.dataset.singing === '1') !== singing) R.el.root.dataset.singing = singing ? '1' : '';
      if (shown) paper.frame(now);
    },
    unmount() {
      paper.unmount();
      chip.remove();
      if (side) { side.hidden = true; side.replaceChildren(); }
      if (R.el.root) R.el.root.dataset.paper = '';
    },
  };
}
