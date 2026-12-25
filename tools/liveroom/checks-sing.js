// The live room's checks: the singing sheet's paper in the front room [the singing sheet's stream A]
// (docs/research/SINGING-SHEET.md §2, §6 stream A; ui/liveroom/paper.js look 'hand', ui/liveroom/guitar/sheet.js,
// sheet-stand.js; the mock, design/mock/singing-sheet/). Run by tools/liveroom-test.js (ONLY=sing), whose header says
// what a checks module exports.
//   Node: the paper's lines (ui/liveroom/guitar/sheet-lines.js) keep the room's copy rules, rendered both ways; W is in
//     the key table on the stage and routes to the sheet; the stand wraps a long line at its breath mark, else near
//     its middle; the hand's face is declared with no digit in its range (figures fall through to Atkinson)
//   muted Chromium (1440 x 900): the paper is in the front room, beside the stage, and opening it adds no History step;
//     Kalam loads, the words and chords are set in it and the figures fall through to Atkinson (a run of 1s measures
//     the same in the hand as in Atkinson; a run of ls doesn't); Print the words sets the words in Atkinson, the
//     chords stay in the hand, and it's kept in this browser across a visit; a mark typed as [*✓] draws in pencil
//     (--ink-3) and isn't a chord; an alternate swaps in, one step by you, and ⌘Z swaps it back; the stand's model
//     turns a beat early, the next line is the next part's at a part's last line, the next chord is the one ahead,
//     a section of bars alone is empty; the stand on a voice pass (the recording view, side V) shows the line now and
//     the next; a draft heard from singing draws in pencil and Keep calls back; W folds the paper away (the stage takes
//     the width back) and brings it back, in this browser, no History step; the club has no paper, and W there says
//     so; a blank song's paper is made by New verse, one step by you; the kitchen's paper is the print look still (no
//     Kalam in it); no page errors
//   muted Chromium (390 x 844): the paper under the stage, no sideways scroll on the page or the paper
//   where the streams meet (the merge's; a Scarlett and the MacBook's mic, the output named External Headphones): the
//     paper's Sing Verse 2 counts in a voice take of the part (side V, on the MacBook's mic) and the recording view is
//     the stand reading the paper; the offer's small print says where words are heard; the words heard write on the
//     front room's paper (this Chromium can't hear on the computer, so a note in pencil, in the hand); no page errors
//   comping by line (stream D; three voice takes of the first Chorus, each its four lines sung with a breath between,
//     decoded in the engine): the take margin draws 1 2 3 beside each line, the newest circled, the foot "Plays 3, 3, 3,
//     3."; a tap on line 2's 1 circles it, one step by you, said in the talkback, the foot "Plays 3, 1, 3, 3.", and ⌘Z
//     puts the song back exactly; Hear it line by line (the paper's tool) opens on that line and plays it from take 1
//     with the bar before its join, → steps to take 2, Enter circles it, X and ⇧↓ mark it, ↓ goes to the next line, Esc closes it and stops the
//     transport, the preview let go (the song is what the steps made, nothing more); R in it sings the line again: a
//     voice take of the part counted in with the deck's punch from the line's join to the next, the margin's amber dot on
//     that line alone, Esc tosses it; no page errors. Screenshot tools/.out/sing-comp.png (1440 x 900)
//   Screenshots: tools/.out/singing-sheet-room-desktop.png, -room-phone.png, -stand.png (beside the mock's
//   singing-sheet-desktop.png and -phone.png), and tools/.out/liveroom/sing-*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openRoom, press } from './harness.js';
import { writeWav, strum, twoDevices } from './fake.js';
import { breaks } from './checks-copy.js';
import { OUTDIR } from '../pw.js';

export const name = 'sing';
export const pages = true;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const W = '../../app/src/';
const J = (x) => JSON.stringify(x);

// the song on the paper (the mock's): Verse 1, Chorus, Verse 2 (its chords, no words yet), Chorus again
const SHEET = [
  { name: 'Verse 1', lines: ['[G]Left the porch light [Em]on for you[*✓]', '[C]Moths are keeping [D]time', '[G]Kettle’s cold, the [Em]radio’s low', '[C]Playing [D]half[*↑] a [G]rhyme'] },
  { name: 'Chorus', lines: ['[C]Come home the [G][*_]long way', '[D]Down by the [Em]water line[*✓]', '[C]I’ll keep the [G]light on', '[D]One more [G]time[*~]'] },
  { name: 'Verse 2', lines: ['| G | Em | C | D |', '| G | Em | C | D G |'] },
];

// the front room with that song: four parts of 8 bars in 3/4 at 96, the paper written, the second chorus the same
// sheet section, the first chorus's line times; then the guitar room opened (run in the page)
async function frontRoom({ sheet = true, alt = true } = {}) {
  const o = window.overdub;
  const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
  const until = async (fn, ms) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
  localStorage.setItem('overdub:guitar-room', JSON.stringify({ v: 1, countIn: true, gs: { done: true, step: null, skipped: [] } }));
  if (o.liveRoom.isOpen()) o.liveRoom.close();
  const pl = A.planAcousticRoom(o.store.get(), {});
  o.store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  o.store.dispatch([{ type: 'project.set', patch: { meter: [3, 4], tempo: 96, title: 'Porch Light Waltz' } }], { by: 'you', label: 'The song' });
  const parts = ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'];
  o.store.dispatch(parts.map((name, i) => ({ type: 'section.add', section: { name, start: i * 24, length: 24 }, ref: `p${i}` })), { by: 'you', label: 'The parts' });
  if (sheet) {
    o.store.dispatch([{ type: 'sheet.set', patch: { capo: 2 } }, ...window.__SHEET.map((s) => ({ type: 'sheet.section.add', section: { name: s.name, lines: s.lines.map((text) => ({ text })) } }))], { by: 'you', label: 'The paper' });
    const p = o.store.get(), sh = p.sheet, ch = sh.sections[1], secs = p.sections.slice().sort((a, b) => a.start - b.start);
    // (the chorus's line times: the lines start on bars 1, 3, 5 and 7, the first a beat in)
    o.store.dispatch([
      { type: 'room.part.set', section: secs[1].id, patch: { sheet: ch.id, lines: { [ch.lines[0].id]: 1, [ch.lines[1].id]: 6, [ch.lines[2].id]: 12, [ch.lines[3].id]: 18 } } },
      { type: 'room.part.set', section: secs[3].id, patch: { sheet: ch.id } },
    ], { by: 'overdub', label: 'Where the lines fall' });
    if (alt) o.store.dispatch([{ type: 'sheet.line.alts', section: sh.sections[0].id, line: sh.sections[0].lines[1].id, alts: [{ text: 'The moths don’t mind' }] }], { by: 'claude', label: 'Another line' });
  }
  o.liveRoom.open({ screen: 'guitar' });
  await until(() => document.querySelector('.gr')?.__gr?.parts?.sheet, 15000);
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 400));
  return { steps: o.store.history.length };
}

export async function run(T, ctx) {
  /* ---------------------------------------------------------------------------------------- Node */
  {
    const { LINES } = await import(W + 'ui/liveroom/guitar/sheet-lines.js');
    const bad = [];
    const VARS = [{ takes: [2], capo: 3, sections: 3, lines: 10, count: 4, chords: ['G', 'Em', 'C', 'D'] }, { takes: [1, 3], capo: 0, sections: 1, lines: 1, count: 1, chords: [] }];
    for (const [id, line] of Object.entries(LINES)) for (const v of VARS) {
      let text = '';
      try { text = String(line.text(v)); line.text({}); } catch (e) { bad.push(`${id}: throws ${e?.message}`); continue; }
      for (const b of breaks(id, text)) bad.push(`${id}: ${b.why} ("${text}")`);
      if (/(^|\s)I(\s|’)/.test(text)) bad.push(`${id}: the house says "I" ("${text}")`);
    }
    T.ok(Object.keys(LINES).length >= 8 && !bad.length, `the front room's paper lines keep the room's copy rules, unsigned and never "I" (${Object.keys(LINES).length} lines)${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''}`);
  }
  {
    const { KEYS } = await import(W + 'ui/liveroom/guitar/keys.js');
    const src = fs.readFileSync(path.join(ROOT, 'app/src/ui/liveroom/guitar/index.js'), 'utf8');
    const w = KEYS.filter((k) => k.code === 'KeyW' && !k.mod);
    T.ok(w.length === 1 && w[0].press === 'words' && w[0].in.join() === 'stage' && w[0].global && /words: 'sheet'/.test(src) && /'takes', 'sheet', 'tape'/.test(src),
      `W is the paper's, on the stage (${w.map((k) => `${k.press} in ${k.in.join(', ')}`).join('; ')}), routed to the sheet stream, mounted after the takes`);
  }
  {
    const { lineParts } = await import(W + 'core/liveroom/sheet-text.js');
    // (sheet-stand.js imports dom.js, which needs no document to load)
    const { wrapOf } = await import(W + 'ui/liveroom/guitar/sheet-stand.js');
    const short = wrapOf(lineParts('[D]Down by the [Em]water line[*✓]'));
    const breath = wrapOf(lineParts('[G]Somewhere a paper moon is [Em]hanging[*✓] over the [C]town we [D]used to know'));
    const mid = wrapOf(lineParts('[G]Somewhere a paper moon is hanging over the town we used to know so well'));
    T.ok(short === null && breath?.breath === true && mid && !mid.breath && Math.abs(mid.pos - 37) <= 6,
      `the stand wraps a line over 40 characters at its breath mark (${J(breath)}), else at the space nearest its middle (at ${mid?.pos} of 73); a short line stays whole`);
  }
  {
    const css = fs.readFileSync(path.join(ROOT, 'app/style/fonts.css'), 'utf8');
    const kalam = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((b) => /'Kalam'/.test(b));
    const digit = kalam.some((b) => (/unicode-range:\s*([^;]+);/.exec(b)?.[1] || 'U+0-10FFFF').split(',').some((x) => { const [a, z = a] = x.trim().replace(/^U\+/i, '').split('-').map((n) => parseInt(n, 16)); return a <= 0x39 && z >= 0x30; }));
    const tok = fs.readFileSync(path.join(ROOT, 'app/style/tokens.css'), 'utf8');
    T.ok(kalam.length === 3 && !digit && /--font-hand: 'Kalam', var\(--font-ui\)/.test(tok) && fs.existsSync(path.join(ROOT, 'app/style/fonts/kalam/OFL.txt')),
      `the hand: Kalam at ${kalam.length} weights from app/style/fonts/kalam/ (with its OFL), no digit in its range, --font-hand over --font-ui`);
  }

  if (!ctx.pages) return;
  /* ---------------------------------------------------------------------------------------- muted Chromium */
  const s = await openRoom('/app/?room', { name: 'sing', width: 1440, height: 900, init: [(sheet) => { window.__SHEET = sheet; }, SHEET] });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `sing-${n}.png`) }).catch(() => {});
  try {
    const before = await E(() => window.overdub.store.history.length);
    const set = await E(frontRoom);
    const open = await E(() => {
      const R = document.querySelector('.gr').__gr, side = document.querySelector('.gr-side'), pp = side?.querySelector('.pp');
      const b = side?.getBoundingClientRect(), v = R.el.view.getBoundingClientRect();
      return { shown: R.parts.sheet.shown(), visible: !!pp && !side.hidden && b.width > 300, look: pp?.dataset.look, beside: b && Math.abs(b.left - v.right) < 2 && b.top === v.top, w: Math.round(b?.width || 0), lines: side?.querySelectorAll('.pp-line').length, steps: window.overdub.store.history.length };
    });
    T.ok(open.shown && open.visible && open.look === 'hand' && open.beside && open.lines === 10 && open.steps === set.steps,
      `the paper is in the front room, a ${open.w} px column beside the stage, in the hand (${open.lines} lines); opening it added no History step (${set.steps} before, ${open.steps} after; ${set.steps - before} were the setup)`);
    await page.screenshot({ path: path.join(OUTDIR, 'singing-sheet-room-desktop.png') });
    await shot('desktop');

    // the face: Kalam for words and chords, the figures Atkinson's
    const face = await E(async () => {
      await document.fonts.ready;
      const fam = (sel) => getComputedStyle(document.querySelector(sel)).fontFamily;
      const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${String(f.family).replace(/["']/g, '')} ${f.weight}`);
      const c = document.createElement('canvas').getContext('2d');
      const wd = (font, t) => { c.font = font; return c.measureText(t).width; };
      return {
        line: fam('.gr-side .pp-line'), chord: fam('.gr-side .pp-chord'), title: fam('.gr-side .pp-title'),
        kalam: loaded.filter((x) => /^Kalam/.test(x)),
        ones: [wd("21px Kalam, 'Atkinson Hyperlegible Next'", '1111'), wd("21px 'Atkinson Hyperlegible Next'", '1111')],
        ells: [wd("21px Kalam, 'Atkinson Hyperlegible Next'", 'llll'), wd("21px 'Atkinson Hyperlegible Next'", 'llll')],
      };
    });
    T.ok(/^Kalam/.test(face.line) && /^Kalam/.test(face.chord) && /^Kalam/.test(face.title) && face.kalam.length >= 2 && Math.abs(face.ones[0] - face.ones[1]) < 0.01 && Math.abs(face.ells[0] - face.ells[1]) > 0.5,
      `Kalam loads (${face.kalam.join(', ')}) and sets the words, chords and title; the figures fall through to Atkinson ("1111" ${face.ones.map((x) => x.toFixed(1)).join(' = ')} px; "llll" ${face.ells.map((x) => x.toFixed(1)).join(' vs ')})`);

    // Print the words: the words in Atkinson, the chords in the hand, kept in this browser across a visit
    const printed = await E(async () => {
      const btn = [...document.querySelectorAll('.gr-side .pp-htools button')].find((b) => /Print the words/.test(b.textContent));
      btn.click();
      await new Promise((r) => setTimeout(r, 50));
      const fam = (sel) => getComputedStyle(document.querySelector(sel)).fontFamily;
      const on = { words: document.querySelector('.gr-side .pp').dataset.words, line: fam('.gr-side .pp-line'), chord: fam('.gr-side .pp-chord'), pressed: btn.getAttribute('aria-pressed'), kept: JSON.parse(localStorage.getItem('overdub:guitar-room')).printWords };
      const o = window.overdub;
      o.liveRoom.close();
      o.liveRoom.open({ screen: 'guitar' });
      await new Promise((r) => setTimeout(r, 300));
      const again = document.querySelector('.gr-side .pp')?.dataset.words;
      [...document.querySelectorAll('.gr-side .pp-htools button')].find((b) => /Print the words/.test(b.textContent)).click();
      await new Promise((r) => setTimeout(r, 50));
      return { ...on, again, off: document.querySelector('.gr-side .pp').dataset.words, steps: o.store.history.length };
    });
    T.ok(printed.words === 'print' && /^"?Atkinson/.test(printed.line) && /^Kalam/.test(printed.chord) && printed.pressed === 'true' && printed.kept === true && printed.again === 'print' && printed.off === 'hand' && printed.steps === set.steps,
      `Print the words sets the words in ${printed.line.split(',')[0]}, the chords stay in ${printed.chord.split(',')[0]}; kept in this browser (printWords ${printed.kept}) across a visit (${printed.again}); off again puts the hand back; no History step`);

    // a mark typed as [*✓]: pencil, not a chord
    const mark = await E(() => {
      const line = document.querySelector('.gr-side .pp-sec .pp-line');
      const m = line.querySelector('.pp-mark'), tok = getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim();
      const toRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
      const chords = [...line.querySelectorAll('.pp-chord')].map((c) => c.textContent);
      const over = document.querySelector('.gr-side .pp-m-over i'), stress = document.querySelector('.gr-side .pp-stress');
      return { text: m?.textContent, label: m?.getAttribute('aria-label'), color: m && getComputedStyle(m).color, ink3: toRgb(tok), chords, over: over?.textContent, stress: stress?.textContent, legend: document.querySelector('.gr-side .pp-legend')?.textContent || '' };
    });
    T.ok(mark.text === '✓' && mark.label === 'breathe' && mark.color === mark.ink3 && mark.chords.join() === 'G,Em' && mark.over === '↑' && mark.stress === 'long' && /breathe/.test(mark.legend),
      `a mark typed as [*✓] draws in pencil (${mark.color}, --ink-3), named "${mark.label}", and isn't a chord (the line's chords: ${mark.chords.join(', ')}); ↑ sits over its word, [*_] underlines "${mark.stress}"; the legend says what each means`);

    // an alternate, swapped in: one step by you, ⌘Z swaps it back
    const swap = await E(async () => {
      const o = window.overdub, n0 = o.store.history.length;
      const b = document.querySelector('.gr-side .pp-alt');
      const shown = b?.textContent || '';
      b?.click();
      await new Promise((r) => setTimeout(r, 50));
      const sh = o.store.get().sheet, l = sh.sections[0].lines[1];
      const after = { text: l.text, alts: l.alts, steps: o.store.history.length - n0, label: o.store.history.at(-1)?.label, by: o.store.history.at(-1)?.by };
      o.store.undo();
      const back = o.store.get().sheet.sections[0].lines[1];
      return { shown, after, back: { text: back.text, alts: back.alts } };
    });
    T.ok(/The moths don’t mind · Claude/.test(swap.shown) && swap.after.text === 'The moths don’t mind' && swap.after.alts?.[0]?.text === '[C]Moths are keeping [D]time' && swap.after.steps === 1 && swap.after.by === 'you'
      && swap.back.text === '[C]Moths are keeping [D]time' && swap.back.alts?.[0]?.by === 'claude',
      `an alternate ("${swap.shown}") swaps in, one step by you ("${swap.after.label}"), the old line kept in the margin; ⌘Z swaps it back, Claude's byline kept`);

    // the stand's model: a beat early, the next part's first line at a part's last, the next chord ahead, empty bars
    const st = await E(() => {
      const P = document.querySelector('.gr').__gr.parts.sheet.paper, at = (beat) => P.stand({ beat });
      const w = (m) => m && { name: m.name, bar: m.bar, now: m.now?.text, next: m.next?.text, nextChord: m.nextChord, at: Math.round(m.at * 100) / 100, empty: m.empty };
      return { idle: P.stand(), early: w(at(24 + 4.9)), turned: w(at(24 + 5.1)), mid: w(at(24 + 8)), last: w(at(24 + 22)), v2: w(at(48 + 3)), verse: w(at(2)), pickup: w(at(24.2)) };
    });
    T.ok(st.idle === null && st.early.now === SHEET[1].lines[0] && st.turned.now === SHEET[1].lines[1] && st.turned.next === SHEET[1].lines[2] && st.turned.name === 'Chorus' && st.turned.bar === 2 && st.turned.nextChord === 'D' && st.early.nextChord === 'D'
      && st.mid.nextChord === 'Em' && st.last.now === SHEET[1].lines[3] && st.last.next === SHEET[2].lines[0] && st.v2.empty && !st.verse.empty && st.verse.bar === 1,
      `the stand: nothing while nothing plays; in the chorus a beat before line 2 (beat 5.1 of 6) it's already "${st.turned.now}" (at 4.9 still the first), bar ${st.turned.bar} of 8, next "${st.turned.next}", next chord ${st.turned.nextChord}, the line's first (${st.mid.nextChord} once it's under way); on the last line the next is Verse 2's "${st.last.next}"; Verse 2's bars alone read as empty`);

    // the stand drawn on a voice pass (the recording view, side V), the transport in the chorus's second line
    const stand = await E(async () => {
      const R = document.querySelector('.gr').__gr, o = window.overdub;
      const { createRecView } = await import('/app/src/ui/liveroom/guitar/takes-rec.js');
      const rv = createRecView(R);
      await o.engine.start?.();
      const P = { side: 'V', name: 'Chorus', n: 3, from: 24, bars: 8, count: 3, bpb: 3, prev: 'Verse 1', countOn: true, front: true, pulse: 1 };
      o.engine.play(24 + 7);
      R.run('take');
      rv.show(P);
      const t0 = performance.now();
      while (performance.now() - t0 < 600) { rv.frame(P); await new Promise((r) => requestAnimationFrame(r)); }
      const g = (sel) => document.querySelector(sel)?.textContent || '';
      const box = document.querySelector('.gst')?.getBoundingClientRect(), view = R.el.view.getBoundingClientRect();
      const words = (sel) => { const e = document.querySelector(sel)?.cloneNode(true); if (!e) return ''; e.querySelectorAll('.gst-c, .gst-tag').forEach((x) => x.remove()); return e.textContent; };
      const out = { slate: g('.gst-slate'), now: words('.gst-now'), next: words('.gst-next'), size: parseFloat(getComputedStyle(document.querySelector('.gst-now')).fontSize), lit: !!document.querySelector('.gst-now .gst-lit'), top: Math.round((box?.top || 0) - view.top), voice: R.el.over.classList.contains('grt-voice'), keys: g('.grt-rec-keys'), part: document.querySelector('.grt-rec-part')?.hidden };
      window.__singRv = rv;
      return out;
    });
    await page.screenshot({ path: path.join(OUTDIR, 'singing-sheet-room-stand.png') });
    await shot('stand');
    await E(() => { const o = window.overdub, R = document.querySelector('.gr').__gr; o.engine.stop(); R.run('idle'); window.__singRv.hide(); });
    T.ok(stand.voice && /bar 3 of 8/i.test(stand.slate) && /next chordEm/i.test(stand.slate) && stand.now === 'Down by the water line✓' && stand.next === 'I’ll keep the light on' && stand.size >= 40 && stand.lit && stand.top >= 0 && stand.top < 60 && stand.part && /Stop/.test(stand.keys),
      `on a voice pass the recording view is the stand, at the top of the stage (${stand.top} px down): "${stand.slate}", now "${stand.now}" at ${stand.size} px under the highlighter, next "${stand.next}"; Space, R and Esc under it`);

    // a draft heard from singing: pencil rows under the lines, Keep calls back (stream C fills it)
    const draft = await E(async () => {
      const R = document.querySelector('.gr').__gr, P = R.parts.sheet.paper, o = window.overdub, sec = o.store.get().sheet.sections[1];
      let kept = 0;
      const n0 = o.store.history.length;
      P.draft(sec.id, [{ line: sec.lines[0].id, text: 'come home the long way' }, { line: null, text: 'and the porch light too' }], { keep: () => { kept++; } });
      const rows = [...document.querySelectorAll(`.gr-side .pp-sec[data-section="${sec.id}"] .pp-draft`)].map((x) => x.textContent);
      const color = getComputedStyle(document.querySelector('.gr-side .pp-draft')).color;
      [...document.querySelectorAll('.gr-side .pp-draft-tools button')].find((b) => b.textContent === 'Keep').click();
      P.draft(sec.id, null);
      return { rows, color, kept, gone: document.querySelectorAll('.gr-side .pp-draft').length, steps: o.store.history.length - n0 };
    });
    T.ok(draft.rows.length === 2 && /^heard /.test(draft.rows[0]) && draft.kept === 1 && draft.gone === 0 && draft.steps === 0,
      `a draft heard from singing draws in pencil (${draft.color}) under its lines ("${draft.rows.join('" / "')}"), Keep calls back; cleared, it's gone; the paper wrote nothing itself`);

    // W folds it away and back: this browser's, no History step, the stage takes the width
    const w0 = await E(() => Math.round(document.querySelector('.gr').__gr.el.view.getBoundingClientRect().width));
    const n1 = await E(() => window.overdub.store.history.length);
    await press(page, 'KeyW');
    await page.waitForTimeout(150);
    const folded = await E(() => ({ side: document.querySelector('.gr-side').hidden, view: Math.round(document.querySelector('.gr').__gr.el.view.getBoundingClientRect().width), pref: JSON.parse(localStorage.getItem('overdub:guitar-room')).paperFolded, steps: window.overdub.store.history.length }));
    await shot('folded');
    await press(page, 'KeyW');
    await page.waitForTimeout(150);
    const unfolded = await E(() => ({ side: document.querySelector('.gr-side').hidden, pref: JSON.parse(localStorage.getItem('overdub:guitar-room')).paperFolded }));
    T.ok(folded.side && folded.view > w0 + 300 && folded.pref === true && !unfolded.side && unfolded.pref === false && folded.steps === n1,
      `W folds the paper away (the stage ${w0} → ${folded.view} px wide, paperFolded kept in this browser) and brings it back; no History step`);

    // a line typed: the room's keys stand aside (W types a w)
    const typed = await E(async () => {
      const line = document.querySelector('.gr-side .pp-line');
      line.click();
      await new Promise((r) => setTimeout(r, 50));
      return { editing: document.querySelector('.gr').__gr.parts.sheet.editing(), input: document.activeElement?.tagName };
    });
    await press(page, 'KeyW');
    const typedAfter = await E(() => ({ side: document.querySelector('.gr-side').hidden, value: document.activeElement?.value || '' }));
    await press(page, 'Escape');
    await E(() => { const o = window.overdub; if (o.store.history.at(-1)?.label === 'A line') o.store.undo(); });
    T.ok(typed.editing && typed.input === 'INPUT' && !typedAfter.side && /w$/.test(typedAfter.value), `while a line is typed the room's keys stand aside: W types a w ("…${typedAfter.value.slice(-12)}"), the paper stays up`);

    // the phone: the paper under the stage, no sideways scroll
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const phone = await E(() => {
      const side = document.querySelector('.gr-side'), view = document.querySelector('.gr').__gr.el.view, pp = side.querySelector('.pp');
      const a = side.getBoundingClientRect(), v = view.getBoundingClientRect();
      return { under: a.top >= v.bottom - 1 && a.width > 350, page: document.documentElement.scrollWidth - window.innerWidth, paper: pp.scrollWidth - pp.clientWidth, body: document.body.scrollWidth - window.innerWidth, vh: Math.round(v.height), ph: Math.round(a.height) };
    });
    await page.screenshot({ path: path.join(OUTDIR, 'singing-sheet-room-phone.png') });
    await shot('phone');
    // (every button in the room's header can be reached by touch, the way out and the shelf among them)
    const heads = [];
    for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1024, 768]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      heads.push(await E(() => {
        const bs = [...document.querySelectorAll('.lr-top button')].filter((b) => b.getClientRects().length);
        const off = bs.filter((b) => { const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.left < 0 || r.right > innerWidth + 0.5 || !(t && b.contains(t)); });
        return { w: innerWidth, n: bs.length, way: bs.some((b) => b.matches('.lr-glass')) && bs.some((b) => b.matches('.lr-shelf')), off: off.map((b) => b.textContent.trim()), h: Math.round(document.querySelector('.lr-top').getBoundingClientRect().height) };
      }));
    }
    // (the bar along the bottom: its buttons clear of each other, and what's said has room to be read)
    const strips = [];
    for (const width of [320, 360, 390, 768]) {
      await page.setViewportSize({ width, height: 780 });
      await page.waitForTimeout(250);
      strips.push(await E(() => {
        const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
        const talk = box('.gr-tk-btn'), riffs = box('.gr-r-chip'), said = box('.gr-strip .lr-talkback');
        return { w: innerWidth, apart: talk.r <= riffs.l || talk.b <= riffs.t, inside: [talk, riffs].every((x) => x.l >= 0 && x.r <= innerWidth && x.b <= innerHeight), said: Math.round(said.w) };
      }));
    }
    T.ok(strips.every((x) => x.apart && x.inside && x.said >= 60), `the bar along the bottom: Talk to Claude and Riffs clear of each other, with room for what's said (${strips.map((x) => `${x.w} px wide: ${x.apart ? 'apart' : 'overlapping'}, ${x.said} px for the line`).join('; ')})`);
    T.ok(heads.every((x) => x.way && !x.off.length), `the header's buttons are all on screen, Control room and Shelf too: ${heads.map((x) => `${x.w} px wide, ${x.n} buttons${x.off.length ? `, off: ${x.off.join(', ')}` : ''}, ${x.h} px tall`).join('; ')}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    // (the stand on the phone: over the stage, the whole width, nothing sideways)
    const pstand = await E(async () => {
      const R = document.querySelector('.gr').__gr, o = window.overdub, rv = window.__singRv;
      const P = { side: 'V', name: 'Chorus', n: 3, from: 24, bars: 8, count: 3, bpb: 3, prev: 'Verse 1', countOn: true, front: true, pulse: 1 };
      o.engine.play(24 + 7);
      R.run('take');
      rv.show(P);
      for (let i = 0; i < 12; i++) { rv.frame(P); await new Promise((r) => requestAnimationFrame(r)); }
      const g = document.querySelector('.gst'), b = g.getBoundingClientRect();
      const out = { w: Math.round(b.width), over: g.scrollWidth - g.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth };
      return out;
    });
    await shot('stand-phone');
    await E(() => { const o = window.overdub, R = document.querySelector('.gr').__gr; o.engine.stop(); R.run('idle'); window.__singRv.hide(); });
    T.ok(phone.under && phone.page <= 0 && phone.body <= 0 && phone.paper <= 0 && pstand.over <= 0 && pstand.page <= 0, `at 390 px the paper sits under the stage (stage ${phone.vh} px, paper ${phone.ph} px) with no sideways scroll (page ${phone.page}, paper ${phone.paper}); the stand ${pstand.w} px wide, nothing sideways`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);

    // the club: no paper; W says it's the front room's
    const club = await E(async () => {
      const o = window.overdub, S = await import('/app/src/core/liveroom/guitar/setup.js');
      o.liveRoom.close();
      const pl = S.planGuitarRoom(o.store.get(), {});
      o.store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
      o.liveRoom.open({ screen: 'guitar' });
      await new Promise((r) => setTimeout(r, 400));
      const R = document.querySelector('.gr').__gr;
      const r = R.press('words');
      return { place: o.store.get().room.place, side: document.querySelector('.gr-side').hidden, chip: document.querySelector('.gr-sh-btn')?.hidden, r };
    });
    T.ok(club.place === 'metal' && club.side && club.chip && !club.r.ok && /front room/.test(club.r.error), `the club has no paper (${club.place}); W there says "${club.r.error}"`);

    // a blank song: opening writes nothing; New verse makes the paper, one step by you
    const blank = await E(async () => {
      const o = window.overdub;
      o.liveRoom.close();
      o.store.load?.((await import('/app/src/core/project.js')).createProject());
      return true;
    });
    void blank;
    const set2 = await E(frontRoom, { sheet: false });
    const made = await E(async () => {
      const o = window.overdub, n0 = o.store.history.length;
      const hint = document.querySelector('.gr-side .pp-hint-p')?.textContent || '';
      [...document.querySelectorAll('.gr-side .pp-tools button')].find((b) => b.textContent === 'New verse').click();
      await new Promise((r) => setTimeout(r, 50));
      document.activeElement?.blur?.();
      await new Promise((r) => setTimeout(r, 50));
      return { hint, sheet: !!o.store.get().sheet, steps: o.store.history.length - n0, by: o.store.history.at(-1)?.by, n0 };
    });
    T.ok(made.n0 === set2.steps && /No words yet/.test(made.hint) && made.sheet && made.steps === 1 && made.by === 'you', `a blank song's paper: opening wrote nothing (${set2.steps} steps), it says "${made.hint}"; New verse makes it, one step by you`);

    // the kitchen's paper is the print look still: no Kalam in it
    const kitchen = await E(async () => {
      const { createPaper } = await import('/app/src/ui/liveroom/paper.js');
      const paper = createPaper({ app: window.overdub, store: window.overdub.store, say: () => {} });
      document.body.append(paper.el);
      const fams = [...paper.el.querySelectorAll('*')].map((x) => getComputedStyle(x).fontFamily);
      const out = { look: paper.el.dataset.look, kalam: fams.filter((f) => /Kalam/.test(f)).length, title: getComputedStyle(paper.el.querySelector('.pp-title')).fontFamily, h3: paper.el.querySelector('.pp-sec h3')?.textContent };
      paper.unmount();
      return out;
    });
    T.ok(kitchen.look === 'print' && kitchen.kalam === 0 && /^Archivo/.test(kitchen.title) && /^\[/.test(kitchen.h3 || '['), `the kitchen's paper is the print look still: no Kalam in it, the title in ${kitchen.title.split(',')[0]}, sections as ${kitchen.h3 || '[Verse]'}`);

    await E(() => window.overdub.liveRoom.close());
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `the singing sheet's paper: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally { await s.close(); }  await meets(T, ctx);
  await comp(T, ctx);
}

// where the streams meet (the merge's): the paper's Sing Verse 2 (A) starts a voice take of the part that plays it (B),
// the recording view is the stand reading the paper (A), and the words heard (C) write on the front room's paper: on
// this Chromium, which can't hear words on the computer, a note in pencil under the section instead of a draft
async function meets(T, ctx) {
  const wav = writeWav(path.join(ctx.out, 'sing-meets.wav'), strum(Array.from({ length: 16 }, (_, i) => ({ beat: i * 3, notes: [43, 47, 50, 55, 59, 67], beats: 3 })), { bpm: 96, bpb: 3, pattern: [0, 1, 2] }).buf);
  const init = `(${twoDevices})(${J({ micPeak: -18, out: 'External Headphones' })}); window.__SHEET = ${J(SHEET)};`;
  const s = await openRoom('/app/?room', { fake: wav, name: 'sing-meets', width: 1440, height: 900, init });
  const { page, E } = s;
  try {
    await E(frontRoom);
    // a guitar take in Verse 2 (the part the paper's Verse 2 has chords for and no words)
    await E(async () => {
      const o = window.overdub, st = o.store, R = document.querySelector('.gr').__gr;
      await o.engine.start?.();
      await o.input.audio.openBest({ role: 'instrument', capture: true });
      R.deck.latency = 0;
      const v2 = st.get().sections.find((x) => x.name === 'Verse 2');
      st.dispatch([{ type: 'asset.add', asset: { id: 'a_meet_g', name: 'take', sr: 48000, duration: 16, channels: 1 } }, { type: 'clip.add', track: st.get().room.tracks.guitarL, clip: { kind: 'audio', start: v2.start, length: v2.length, asset: 'a_meet_g' } }], { by: 'you' });
    });
    await E(() => { window.__msaid = []; window.overdub.liveRoom.on('say', (e) => window.__msaid.push(e.text)); });
    await page.waitForTimeout(300);
    const offer = await E(() => {
      const o = document.querySelector('.gr-side .pp-offer');
      return { buttons: [...(o?.querySelectorAll('button') || [])].map((b) => b.textContent), small: o?.querySelector('small')?.textContent || null };
    });
    await E(() => [...document.querySelectorAll('.gr-side .pp-offer button')].find((b) => /^Sing /.test(b.textContent))?.click());
    await page.waitForFunction(() => ['count', 'take'].includes(window.overdub.ui.state.liveRoom.run), null, { timeout: 10000, polling: 50 }).catch(() => {});
    await page.waitForTimeout(250);
    const rec = await E(() => {
      const R = document.querySelector('.gr').__gr, over = R.el.over, gst = over.querySelector('.gst');
      return { run: window.overdub.ui.state.liveRoom.run, side: window.overdub.ui.state.liveRoom.side, voice: over.classList.contains('grt-voice') && !over.hidden, stand: !!gst && !gst.hidden && gst.getBoundingClientRect().height > 40, text: gst?.textContent.replace(/\s+/g, ' ').trim().slice(0, 90) || '', label: window.overdub.input.audio.state.label, singing: R.el.root.dataset.singing };
    });
    await page.screenshot({ path: path.join(ctx.out, 'sing-meets-stand.png') }).catch(() => {});
    T.ok(offer.buttons.includes('Sing Verse 2') && rec.side === 'V' && ['count', 'take'].includes(rec.run) && rec.voice && rec.stand && /G/.test(rec.text) && rec.singing === '1',
      `the paper's Sing Verse 2 counts in a voice take of Verse 2 (${rec.run}, side ${rec.side}, on ${rec.label}); the recording view is the stand reading the paper ("${rec.text}")${rec.run === 'idle' ? ` [offer: ${offer.buttons.join(', ')}; said: ${(await E(() => window.__msaid)).join(' | ')}]` : ''}`);
    T.ok(offer.small === 'The words are heard on this computer; nothing is sent. They come in as a pencil draft for you to fix.' || offer.small === 'This browser can’t hear words. Type them; the takes still line up by line.',
      `the offer's small print says where the words are heard ("${offer.small}")`);
    await press(page, 'Escape');
    await page.waitForFunction(() => window.overdub.ui.state.liveRoom.run === 'idle' && !document.querySelector('.gr')?.__gr?.gr.voiceAway, null, { timeout: 10000, polling: 50 }).catch(() => {});
    // the words heard: this Chromium can't hear on the computer, so Hear the words again writes why on the paper
    const heard = await E(async () => {
      const R = document.querySelector('.gr').__gr, st = window.overdub.store, sh = st.get().sheet.sections.find((x) => x.name === 'Verse 2');
      const r = await R.heard.again(sh.id);
      await new Promise((res) => setTimeout(res, 100));
      const note = document.querySelector(`.gr-side .pp-sec[data-section="${sh.id}"] .pp-draft-note`);
      return { ok: r.ok, status: R.heard.status(), note: note?.textContent || null, font: note ? getComputedStyle(note).fontFamily : null };
    });
    T.ok(!heard.ok && heard.status === 'unavailable' && heard.note === 'This browser can’t hear words. Type them; the takes still line up by line.' && /^Kalam/.test(heard.font || ''),
      `the words heard write on the front room's paper: this Chromium can't hear on the computer (${heard.status}), and the paper says so in pencil under Verse 2, in the hand ("${heard.note}")`);
    await E(() => window.overdub.liveRoom.close());
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `where the streams meet: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    T.ok(false, `where the streams meet: ${String(e?.message || e).split('\n')[0]}`);
  } finally { await s.close(); }
}

// comping by line (stream D): three voice takes on the first Chorus, decoded in the engine, each line sung with a breath
// before the next (the chorus's line times are frontRoom's: bars 1, 3, 5 and 7, the first a beat in)
async function comp(T, ctx) {
  const wav = writeWav(path.join(ctx.out, 'sing-comp.wav'), strum(Array.from({ length: 16 }, (_, i) => ({ beat: i * 3, notes: [43, 47, 50, 55, 59, 67], beats: 3 })), { bpm: 96, bpb: 3, pattern: [0, 1, 2] }).buf);
  const init = `(${twoDevices})(${J({ micPeak: -18, out: 'External Headphones' })}); window.__SHEET = ${J(SHEET)};`;
  const s = await openRoom('/app/?room', { fake: wav, name: 'sing-comp', width: 1440, height: 900, init });
  const { page, E } = s;
  try {
    await E(frontRoom);
    const set = await E(async () => {
      const o = window.overdub, st = o.store, R = document.querySelector('.gr').__gr;
      const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
      const { planTake } = await import('/app/src/input/recorder.js');
      const PP = await import('/app/src/ui/liveroom/guitar/parts-plans.js');
      await o.engine.start?.();
      const ch = st.get().sections.slice().sort((a, b) => a.start - b.start)[1];
      // the guitar's take in the chorus, then singing over it
      st.dispatch([{ type: 'asset.add', asset: { id: 'a_comp_g', name: 'take', sr: 48000, duration: 16, channels: 1 } }, { type: 'clip.add', track: st.get().room.tracks.guitarL, clip: { kind: 'audio', start: ch.start, length: ch.length, asset: 'a_comp_g' } }], { by: 'you' });
      st.dispatch(A.planAcousticVoice(st.get(), 'over').ops, { by: 'you', label: 'Singing over the guitar' });
      const v = st.get().room.tracks.voice, sr = 48000, spb = 60 / st.get().tempo;
      const at = [1, 6, 12, 18];
      const assets = [];
      for (let k = 1; k <= 3; k++) {
        // a sung line: a buzz at a pitch per line for three beats from each line's time (less a hair), a breath after it
        let seed = 7 * k;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        const x = new Float32Array(Math.round((0.03 + 26 * spb) * sr));
        for (let i = 0; i < x.length; i++) x[i] = (rnd() * 2 - 1) * 0.001;
        at.forEach((b, li) => {
          const f = 196 * 2 ** ((li * 2 + k) / 12), i0 = Math.round((0.03 + (b - 0.1 * k) * spb) * sr), n = Math.round(3 * spb * sr);
          for (let i = 0; i < n && i0 + i < x.length; i++) { const env = Math.min(1, i / 1400, (n - i) / 2800); x[i0 + i] += 0.2 * env * (((f * i) / sr) % 1 - 0.5); }
        });
        const id = `a_comp_v${k}`;
        await o.engine.assets.put(id, { sr, channels: [x] });
        const plan = planTake(st.get(), { id: `tk_comp${k}x`, parts: [{ track: v, kind: 'audio', mode: 'take', passes: [{ n: 0, audio: { asset: id, offset: 0.03, start: ch.start, length: ch.length } }] }] });
        const r = st.dispatch([{ type: 'asset.add', asset: { id, kind: 'audio', name: id, sr, channels: 1, duration: x.length / sr } }, ...plan.ops], { by: 'you', label: `Voice take ${k}` });
        const clip = st.get().tracks.find((t) => t.id === v).clips.find((c) => c.asset === id && !c.mute);
        const pt = PP.planTakeIn(st.get(), { track: v, clip: clip.id, from: ch.start, section: ch.id });
        if (pt.ops.length) st.dispatch(pt.ops, { by: 'you', join: r.txn.id });
        assets.push(id);
      }
      R.deck.latency = 0;
      window.__csaid = [];
      o.liveRoom.on('say', (e) => window.__csaid.push(e.text));
      return { part: ch.id, assets, sheet: st.get().sheet.sections[1].id };
    });
    await page.waitForTimeout(400);
    const readMargin = (sid) => E((sid) => {
      const sec = document.querySelector(`.gr-side .pp-sec[data-section="${sid}"]`);
      return { rows: [...(sec?.querySelectorAll('.grm') || [])].map((g) => ({ nums: [...g.querySelectorAll('.grm-n')].map((b) => b.dataset.take + (b.classList.contains('grm-pick') ? '*' : '') + (b.querySelector('sup')?.textContent || '')).join(' '), live: g.querySelector('.grm-live')?.textContent || null })), foot: sec?.querySelector('.pp-foot')?.textContent || null, head: !!document.querySelector('.gr-side .pp-colhead') };
    }, sid);
    const m0 = await readMargin(set.sheet);
    T.ok(m0.head && m0.rows.length === 4 && m0.rows.every((r) => r.nums === '1 2 3*') && m0.foot === 'Plays 3, 3, 3, 3.',
      `the take margin: beside each of the chorus's lines its voice takes, the newest circled (${m0.rows.map((r) => r.nums).join(' | ')}); the foot "${m0.foot}"`);
    // a tap on line 2's take 1
    const tap = await E(async ({ sid }) => {
      const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((kk) => [kk, v[kk]])) : v));
      const st = window.overdub.store, n0 = st.history.length, song0 = canon({ ...st.get(), meta: null });
      const row = document.querySelectorAll(`.gr-side .pp-sec[data-section="${sid}"] .grm`)[1];
      row.querySelector('.grm-n[data-take="1"]').click();
      await new Promise((r) => setTimeout(r, 120));
      const last = st.history.at(-1);
      const out = { steps: st.history.length - n0, by: last.by, label: last.label, said: window.__csaid.at(-1) || '' };
      st.undo();
      await new Promise((r) => setTimeout(r, 120));
      out.back = canon({ ...st.get(), meta: null }) === song0;
      st.redo();
      await new Promise((r) => setTimeout(r, 120));
      return out;
    }, { sid: set.sheet });
    const m1 = await readMargin(set.sheet);
    T.ok(tap.steps === 1 && tap.by === 'you' && tap.label === 'Chorus, line 2: take 1' && /^Chorus, line 2: take 1\./.test(tap.said) && m1.rows[1].nums === '1* 2 3' && m1.foot === 'Plays 3, 1, 3, 3.' && tap.back,
      `a tap on line 2's take 1 circles it: one step by you ("${tap.label}"), said ("${tap.said}"), the foot "${m1.foot}"; ⌘Z puts the song back exactly (${tap.back})`);
    // the same by the keyboard: the button keeps the focus through the paper's redraw, and through ⌘Z's
    const keyed = await E((sid) => { const b = document.querySelectorAll(`.gr-side .pp-sec[data-section="${sid}"] .grm`)[1].querySelector('.grm-n[data-take="2"]'); b.focus(); return document.activeElement === b; }, set.sheet);
    const at = () => E(() => { const a = document.activeElement, g = a?.closest?.('.grm'); return g ? `${[...g.closest('.pp-sec').querySelectorAll('.grm')].indexOf(g) + 1}:${a.dataset.take}` : a?.tagName || ''; });
    await press(page, 'Enter');
    await page.waitForTimeout(200);
    const kFocus = await at(), kPlays = (await readMargin(set.sheet)).rows[1].nums;
    await E(() => window.overdub.store.undo());
    await page.waitForTimeout(200);
    const kUndo = await at(), kBack = (await readMargin(set.sheet)).rows[1].nums;
    await E(() => document.activeElement?.blur?.());
    T.ok(keyed && kFocus === '2:2' && kPlays === '1 2* 3' && kUndo === '2:2' && kBack === '1* 2 3', `Enter on line 2's take 2 circles it and the focus stays on that button (line:take ${kFocus}; ${kPlays}), and after an undo (${kUndo}; ${kBack})`);
    // Hear it line by line: the paper's tool
    const hear0 = await E(async () => {
      const st = window.overdub.store, R = document.querySelector('.gr').__gr;
      window.__comp0 = st.history.length;
      [...document.querySelectorAll('.gr-side .pp-htools button')].find((b) => b.textContent === 'Hear it line by line')?.click();
      await new Promise((r) => setTimeout(r, 300));
      const c = R.parts.comp.state();
      const { lineSpans } = await import('/app/src/core/liveroom/guitar/sing.js');
      const join = lineSpans(st.get(), c.part, { levels: (await import('/app/src/ui/liveroom/guitar/sheet-margin.js')).levelsFor(R) }).spans.find((x) => x.line === c.line)?.from;
      return { join, overlay: R.gr.overlay, open: c.open, line: c.line, take: c.take, playing: c.playing && window.overdub.engine.playing, run: window.overdub.ui.state.liveRoom.run, title: document.querySelector('.gr-sheet[data-sheet="comp"] h2')?.textContent, from: window.__lrPlays.at(-1)?.from };
    });
    await press(page, 'ArrowRight');
    await page.waitForTimeout(200);
    const hear1 = await E(() => {
      const c = document.querySelector('.gr').__gr.parts.comp.state(), row = [...document.querySelectorAll('.gr-side .pp-sec')][1]?.querySelectorAll('.grm')[1];
      return { take: c.take, playing: c.playing, meta: document.querySelector('.gr-sheet[data-sheet="comp"] .grt-meta')?.textContent, plays: document.querySelector('.gr-sheet[data-sheet="comp"] .grc-t[data-plays="1"]')?.textContent || null, circled: row?.querySelector('.grm-pick')?.dataset.take || null, hearing: row?.querySelector('.grm-n[data-hearing="1"]')?.dataset.take || null };
    });
    await page.screenshot({ path: path.join(ctx.out, 'sing-comp-hear.png') }).catch(() => {});
    await press(page, 'Enter');
    await press(page, 'KeyX');
    await press(page, 'Shift+ArrowDown');
    await page.waitForTimeout(150);
    const marked = await E(({ part }) => { const st = window.overdub.store; return { marks: st.get().room.parts[part].marks || null, steps: st.history.length - window.__comp0, labels: st.history.slice(window.__comp0).map((t) => t.label) }; }, { part: set.part });
    await press(page, 'ArrowDown');
    await page.waitForTimeout(200);
    const hear2 = await E(() => document.querySelector('.gr').__gr.parts.comp.state());
    await press(page, 'Escape');
    await page.waitForTimeout(300);
    const shut = await E(async ({ part }) => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, { lineTakes } = await import('/app/src/core/liveroom/guitar/sing.js');
      const lt = lineTakes(o.store.get(), part);
      return { overlay: R.gr.overlay, open: R.parts.comp.state().open, playing: o.engine.playing, run: o.ui.state.liveRoom.run, plays: lt.spans.map((x) => x.plays).join(','), steps: o.store.history.length - window.__comp0 };
    }, { part: set.part });
    const lines = await E(() => window.overdub.store.get().sheet.sections[1].lines.map((l) => l.id));
    T.ok(hear0.overlay === 'comp' && hear0.open && hear0.line === lines[1] && hear0.take === set.assets[0] && hear0.playing && hear0.run === 'play' && /^Chorus, line 2$/.test(hear0.title || '') && hear0.join < 30 && Math.abs(hear0.from - (hear0.join - 3)) < 1e-6,
      `Hear it line by line opens on the line last tapped ("${hear0.title}"), playing take 1 from the bar before its join (from beat ${hear0.from?.toFixed?.(2)}; the join at ${hear0.join?.toFixed?.(2)}, back from the line's 30 into the breath)`);
    T.ok(hear1.take === set.assets[1] && hear1.playing && /^Take 2 of 3/.test(hear1.meta || '') && hear1.plays === 'Take 1' && hear1.circled === '1' && hear1.hearing === '2',
      `→ steps to take 2 ("${hear1.meta}"); while it's only heard, the margin still circles take ${hear1.circled}, the one kept, and marks take ${hear1.hearing} as the one playing`);
    T.ok(marked.steps === 3 && marked.labels[0] === 'Chorus, line 2: take 2' && marked.marks?.[lines[1]]?.[set.assets[1]] === 'flat' && marked.labels[1] === 'Chorus, line 2: take 2, no' && marked.labels[2] === 'Chorus, line 2: take 2, flat',
      `Enter circles it, X marks it no and ⇧↓ flat: three steps by you (${marked.labels.join('; ')})`);
    T.ok(hear2.line === lines[2] && hear2.take === set.assets[2] && hear2.playing, `↓ goes to line 3 and plays it (take ${set.assets.indexOf(hear2.take) + 1}, the one circled there)`);
    T.ok(shut.overlay === null && !shut.open && !shut.playing && shut.run === 'idle' && shut.plays === '3,2,3,3' && shut.steps === 3,
      `Esc closes it and stops the transport; the preview let go, the song is what the steps made (plays ${shut.plays}, ${shut.steps} steps)`);
    // a richer comp for the picture: line 4 from take 2, take 1 of line 3 marked not sure
    await E(({ part, assets }) => {
      const R = document.querySelector('.gr').__gr, st = window.overdub.store, ls = st.get().sheet.sections[1].lines.map((l) => l.id);
      R.parts.comp.pick(part, ls[3], assets[1]);
      return import('/app/src/core/liveroom/guitar/sing.js').then(({ planLineMark }) => { const pl = planLineMark(st.get(), { part, line: ls[2], take: assets[0], mark: 'unsure' }); st.dispatch(pl.ops, { by: 'you', label: pl.label }); });
    }, set);
    await page.waitForTimeout(300);
    const m2 = await readMargin(set.sheet);
    await page.screenshot({ path: path.join(OUTDIR, 'sing-comp.png') });
    T.ok(m2.foot === 'Plays 3, 2, 3, 2.' && m2.rows[1].nums === '1 2*♭ 3' && m2.rows[2].nums === '1? 2 3*' && m2.rows[3].nums === '1 2* 3', `the margin after a comp: ${m2.rows.map((r) => r.nums).join(' | ')}; "${m2.foot}" (tools/.out/sing-comp.png)`);
    // a change to another line while a line's preview plays: the preview's out before it, so the comp is what was picked
    const other = await E(async ({ part, assets }) => {
      const st = window.overdub.store, R = document.querySelector('.gr').__gr, c = R.parts.comp, ls = st.get().sheet.sections[1].lines.map((l) => l.id);
      const { lineTakes, planLinePick } = await import('/app/src/core/liveroom/guitar/sing.js');
      const { levelsFor } = await import('/app/src/ui/liveroom/guitar/sheet-margin.js');
      const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, v[q]])) : v));
      const song = () => canon({ ...st.get(), meta: null }), plays = () => lineTakes(st.get(), part).spans.map((x) => x.plays).join(',');
      const was = song(), steps = st.history.length;
      // what the pick makes with nothing playing, taken back out
      st.dispatch(planLinePick(st.get(), { part, line: ls[2], take: assets[0], levels: levelsFor(R) }).ops, { by: 'you' });
      const want = song(), wantPlays = plays();
      st.undo();
      c.open({ part, line: ls[1] });   // line 2 plays take 2: hearing its take 1 is a preview
      const held = song() !== was;
      const r = c.pick(part, ls[2], assets[0]);
      c.close();
      const got = song(), gotPlays = plays(), added = st.history.length - steps;
      st.undo();
      return { held, ok: r.ok, same: got === want, wantPlays, gotPlays, added, back: song() === was, backPlays: plays() };
    }, set);
    T.ok(other.held && other.ok && other.same && other.added === 1 && other.back,
      `circling line 3's take 1 in the margin while line 2 plays a preview: one step, the song the pick makes with nothing playing (plays ${other.gotPlays}, wanted ${other.wantPlays}), and undo puts it back (${other.back}, plays ${other.backPlays})`);
    await E(({ part, assets }) => {
      const st = window.overdub.store, c = document.querySelector('.gr').__gr.parts.comp, ls = st.get().sheet.sections[1].lines.map((l) => l.id);
      window.__compWas = JSON.stringify(st.get().tracks);
      c.pick(part, ls[2], assets[0]);
      c.open({ part, line: ls[1] });
    }, set);
    await press(page, 'Meta+KeyZ');
    await press(page, 'Escape');
    await page.waitForTimeout(200);
    const undone = await E(async ({ part }) => {
      const st = window.overdub.store, { lineTakes } = await import('/app/src/core/liveroom/guitar/sing.js');
      return { plays: lineTakes(st.get(), part).spans.map((x) => x.plays).join(','), clips: st.get().tracks.find((t) => t.id === st.get().room.tracks.voice).clips.length, was: JSON.parse(window.__compWas).find((t) => t.id === st.get().room.tracks.voice).clips.length };
    }, set);
    T.ok(undone.plays === '3,2,3,2' && undone.clips === undone.was, `⌘Z while a preview plays takes back the last pick and nothing else (plays ${undone.plays}; ${undone.clips} clips on Voice, ${undone.was} before)`);
    // someone else's change to the Voice while a line plays (an agent's): the preview's out before it, so the change is
    // the one it makes with nothing playing, it undoes, and the line stops
    const agent = await E(async ({ part }) => {
      const st = window.overdub.store, c = document.querySelector('.gr').__gr.parts.comp, ls = st.get().sheet.sections[1].lines.map((l) => l.id);
      const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, v[q]])) : v));
      const song = () => canon({ ...st.get(), meta: null }), was = song(), track = st.get().room.tracks.voice;
      const ops = () => st.get().tracks.find((t) => t.id === track).clips.map((x) => ({ type: 'clip.set', track, clip: x.id, patch: { gain: -4, mute: !x.mute } }));
      const change = ops();
      st.dispatch(change, { by: 'claude' });
      const want = song();
      st.undo();
      c.open({ part, line: ls[1] });
      const held = song() !== was;
      const r = st.dispatch(change, { by: 'claude' }), got = song(), still = c.state().playing;
      const u = st.undo(), back = song() === was;
      c.close();
      return { held, ok: r.ok, error: r.error || '', same: got === want, still, undo: u.ok, back, end: song() === was };
    }, set);
    T.ok(agent.held && agent.ok && agent.same && !agent.still && agent.undo && agent.back && agent.end, `an agent's change to the Voice while a line plays lands whole (${agent.same}${agent.error}), stops the line, and undoes exactly (${agent.back})`);
    // the take being heard goes (undone, or deleted): the listen-back goes to one that's there
    const lost = await E(async ({ part, assets }) => {
      const st = window.overdub.store, c = document.querySelector('.gr').__gr.parts.comp, ls = st.get().sheet.sections[1].lines.map((l) => l.id), track = st.get().room.tracks.voice;
      const gone = st.get().tracks.find((t) => t.id === track).clips.filter((x) => x.asset === assets[2]).map((x) => ({ type: 'clip.remove', track, clip: x.id }));
      c.open({ part, line: ls[1] });
      while (c.state().take !== assets[2]) { const t = c.state().take; c.press('comp:next'); if (c.state().take === t) break; }
      const on = c.state().take;
      const r = st.dispatch(gone, { by: 'you' });
      await new Promise((ok) => setTimeout(ok, 200));
      const z = c.state(), shown = document.querySelector('.gr-sheet[data-sheet="comp"] .grc-t[aria-current="true"]')?.textContent || '';
      const enter = c.press('comp:mark:no');
      if (enter.ok) st.undo();
      c.close();
      st.undo();
      return { on: assets.indexOf(on) + 1, ok: r.ok, now: assets.indexOf(z.take) + 1, open: z.open, playing: z.playing, shown, enter: enter.ok };
    }, set);
    T.ok(lost.on === 3 && lost.ok && lost.open && lost.now > 0 && lost.now < 3 && !lost.playing && lost.enter, `the take being heard deleted: the sheet goes from take ${lost.on} to one that's there (${lost.shown}), and its keys work on it (${lost.enter})`);
    // the line punch: R in the listen-back sings line 3 again
    await E(({ part }) => { const R = document.querySelector('.gr').__gr, ls = window.overdub.store.get().sheet.sections[1].lines.map((l) => l.id); R.parts.comp.open({ part, line: ls[2] }); }, set);
    await page.waitForTimeout(200);
    await press(page, 'KeyR');
    await page.waitForFunction(() => ['count', 'take'].includes(window.overdub.ui.state.liveRoom.run), null, { timeout: 10000, polling: 50 }).catch(() => {});
    await page.waitForTimeout(300);
    const pun = await E(async ({ part }) => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, { lineSpans } = await import('/app/src/core/liveroom/guitar/sing.js');
      const sp = lineSpans(o.store.get(), part).spans[2];
      const rows = [...document.querySelectorAll('.gr-side .pp-sec')][1].querySelectorAll('.grm');
      return { run: o.ui.state.liveRoom.run, side: o.ui.state.liveRoom.side, punch: R.deck.state.punch, span: [sp.from, sp.to], live: [...rows].map((g) => g.querySelector('.grm-live')?.textContent || ''), note: R.el.over.querySelector('.grt-rec-keys + .grt-rec-note')?.textContent || '' };
    }, set);
    await page.screenshot({ path: path.join(ctx.out, 'sing-comp-punch.png') }).catch(() => {});
    T.ok(['count', 'take'].includes(pun.run) && pun.side === 'V' && pun.punch && Math.abs(pun.punch.from - pun.span[0]) < 1e-6 && Math.abs(pun.punch.to - pun.span[1]) < 1e-6 && pun.live.join() === ',,4,',
      `R in the listen-back sings line 3 again: a voice take (${pun.run}) with the deck's punch ${pun.punch ? `${pun.punch.from}–${pun.punch.to}` : 'none'} (the line's ${pun.span.join('–')}), take 4's amber dot on that line alone (${pun.live.map((x) => x || '·').join(' ')})`);
    T.ok(pun.note === 'Line 3 again: it stops itself at the line’s end; the rest of the part stays as it is.', `the recording view says the line punch stops itself, not the part's "sing past it" ("${pun.note}")`);
    // it ends itself at the line's end and lands in the review, which says what the punch covered
    await page.waitForFunction(() => !!document.querySelector('.gr')?.__gr?.gr.take && window.overdub.ui.state.liveRoom.run === 'idle', null, { timeout: 25000, polling: 100 }).catch(() => {});
    const landed = await E(async ({ part }) => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, T = R.gr.take;
      const { voiceTakesOf } = await import('/app/src/core/liveroom/guitar/sing.js');
      return { take: !!T, punch: T?.punch || null, meta: document.querySelector('.gr-sheet[data-sheet="review"] .grt-meta')?.textContent || '', takes: voiceTakesOf(o.store.get(), part).length };
    }, set);
    await page.screenshot({ path: path.join(ctx.out, 'sing-comp-punch-review.png') }).catch(() => {});
    T.ok(landed.take && landed.punch && /^Line 3 of Chorus, sung again: [\d.]+ bars?\. The rest of the part stays as it is\.$/.test(landed.meta) && landed.takes === 4,
      `the punch lands by itself and the review says what it covered ("${landed.meta}"; ${landed.takes} voice takes of the part)`);
    // Again in the review sings the line again, not the whole part
    await press(page, 'KeyR');
    await page.waitForFunction(() => ['count', 'take'].includes(window.overdub.ui.state.liveRoom.run), null, { timeout: 10000, polling: 50 }).catch(() => {});
    await page.waitForTimeout(200);
    const again = await E(() => ({ run: window.overdub.ui.state.liveRoom.run, punch: document.querySelector('.gr').__gr.deck.state.punch }));
    await press(page, 'Escape');
    await page.waitForFunction(() => window.overdub.ui.state.liveRoom.run === 'idle', null, { timeout: 10000, polling: 50 }).catch(() => {});
    T.ok(['count', 'take'].includes(again.run) && again.punch && Math.abs(again.punch.from - pun.punch.from) < 1e-6 && Math.abs(again.punch.to - pun.punch.to) < 1e-6,
      `Again in the punch's review sings line 3 again (${again.run}, the deck's punch ${again.punch ? `${again.punch.from}–${again.punch.to}` : 'none: the whole part'})`);
    await E(() => window.overdub.liveRoom.close());
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `comping by line: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    T.ok(false, `comping by line: ${String(e?.message || e).split('\n')[0]}`);
  } finally { await s.close(); }
}
