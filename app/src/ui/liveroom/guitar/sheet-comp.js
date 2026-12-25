// Comping by line [ui; the singing sheet's stream D] (docs/research/SINGING-SHEET.md §4.6; AJ, 7 Nov 2026: "it is very
// smart to have many takes per line available to swap out"). The guitar room's stream module `comp`, mounted after the
// paper (./index.js ORDER): the take margin's actions (./sheet-margin.js), Hear it line by line, the marks, and the
// line punch. Everything that changes the song is one step by you through the core's planners
// (core/liveroom/guitar/sing.js planLinePick, planLineMark); what's only heard is a preview (store.preview), never kept.
//
//   Hear it line by line (the paper's tool, under its header; R.press('comp')): a sheet over the board (gr.overlay
//   'comp', its own key context, ./keys.js) for one line of one part: it plays that line from take 1, then the others
//   as you step (← →), each with the bar before it for context, the line's pick held as a preview while it plays. Enter
//   circles the one playing (one step by you), a digit circles that take, ↑ ↓ go to the line before or after, X marks
//   the one playing no, ⇧↑ sharp, ⇧↓ flat, ? not sure (the same mark again takes it off), Space plays it again or stops
//   it, ⌘Z and ⇧⌘Z stop it and undo or redo, R sings the line again (the punch below), Esc closes it. It starts on the line last touched in the margin, else
//   the first line two takes sang.
//   The line punch (R in the listen-back, or its Sing this line again): a voice take of that part through the takes
//   view's frozen record('V', { section, punch: { from, to } }): counted in to the bar before the line's join with the
//   song playing, it keeps only what's sung from the join to the next line's. It lands as the newest take of the part,
//   playing in that line; the margin shows it on that line alone.
//
//   mount(R) -> { press(id), back(), frame(now), unmount(), pick(part, line, asset), open({ part, line }), close(),
//                 state(), tool() }
//     press      'comp' (open), 'comp:prev' | 'comp:next' (the take before or after: ← →), 'comp:up' | 'comp:down' (the
//                line before or after), 'comp:pick' (Enter), 'comp:take:<n>' (a digit), 'comp:mark:<no|sharp|flat|unsure>',
//                'comp:punch' (R), 'comp:space' (Space), 'comp:done' (Esc)
//     pick       a take circled for a line from the margin: one step by you, said; the line becomes the one selected
//     state()    { open, part, line, take (an asset id), playing, sel: { part, line } | null, rec: { part, from, to } | null }
//     held(part) the part's lineTakes as the song has them while a line's pick is held as a preview (else null): the
//                margin draws that, so what's circled is always what's kept
//     tool()     the paper's Hear it line by line button (./sheet.js draws it under the paper's header), or null while no
//                part of the song has a voice take

import { h, css } from '../../dom.js';
import { lineTakes, planLinePick, planLineMark, voiceTakesOf } from '../../../core/liveroom/guitar/sing.js';
import { sheetOf } from '../../../core/liveroom/model.js';
import { beatsPerBar } from '../../../core/music.js';
import { lineWords } from '../../../core/liveroom/sheet-text.js';
import { shownPart, partsSinging, levelsFor, MARK_SAID } from './sheet-margin.js';
import { lineOf } from './sheet-lines.js';

const CSS = `
.gr-sheet[data-sheet="comp"] { margin: 0 16px 12px; border: var(--rule-2); background: var(--bg); box-shadow: var(--shadow-2); padding: 14px 18px; display: flex; flex-direction: column; gap: 10px; max-height: none; overflow: visible; }
.grc-line { margin: 0; font: 400 22px/1.3 var(--font-hand); color: var(--text); }
.grc-takes { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.grc-t { all: unset; box-sizing: border-box; cursor: pointer; min-width: 44px; min-height: 40px; padding: 0 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: var(--rule-2); border-radius: var(--r-press); color: var(--text-2); font-weight: 600; }
.grc-t:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.grc-t[aria-current="true"] { color: var(--text); border-color: var(--text); }
.grc-t[data-plays="1"]::after { content: 'plays'; font: 400 11px/1 var(--font-mono); color: var(--text-3); }
.grc-t[data-hearing="1"]::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--lr-lamp, #ffc85a); }
.grc-keys { margin: 0; font: 400 13px/1.5 var(--font-ui); color: var(--text-3); }
.grc-keys kbd { font: 400 12px/1 var(--font-mono); color: var(--text-2); border: var(--rule-2); border-radius: var(--r-press); padding: 2px 4px; }
`;

export function mount(R) {
  css('gr-comp', CSS);
  const { store, L, gr, app } = R;
  const levels = levelsFor(R);
  const eng = () => app?.engine || null;
  const tell = (id, vars) => { const t = lineOf(id, vars); if (t) R.say(t); };
  const el = R.sheet('comp');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Hear it line by line');
  let C = null;     // the listen-back: { part, line, take (asset), hold, until, playing }
  let sel = null;   // the line last touched in the margin: { part, line }
  let rec = null;   // a line punch this started: { part, from, to }
  let stale = false; // the song changed under the listen-back: drawn again on the next frame
  const offChange = store.on('change', (e) => { if (e?.kind !== 'preview') stale = true; });
  let key = '';     // what the margin draws from beside the song (./sheet-margin.js)

  /* ------------------------------------------------------------------------------------------- reading the song */
  const lt = (part) => { try { return lineTakes(store.get(), part, { levels }); } catch (e) { console.error('comp: the lines', e); return null; } };
  const spanOf = (part, line) => lt(part)?.spans.find((s) => s.line === line) || null;
  const sungTakes = (part, line) => {
    const l = lt(part), sp = l?.spans.find((s) => s.line === line);
    return l && sp ? l.takes.filter((t) => sp.sung.includes(t.n)) : [];
  };
  const lineText = (part, line) => {
    const sec = lt(part)?.sheet;
    const l = sec?.lines.find((x) => x.id === line);
    return l ? lineWords(l.text) || l.text : '';
  };
  // a line worth hearing first: the margin's, else the first line two takes sang (the part shown for its section)
  function firstLine() {
    const sh = sheetOf(store.get());
    for (const sec of sh?.sections || []) {
      const part = shownPart(R, sec.id);
      const l = part && lt(part);
      if (!l?.timed) continue;
      const sp = l.spans.find((s) => s.from != null && s.sung.length >= 2);
      if (sp) return { part, line: sp.line };
    }
    return null;
  }

  /* ------------------------------------------------------------------------------------------- hearing a line */
  function release() { if (C?.hold) { try { C.hold.release(); } catch { /* gone */ } C.hold = null; } if (C) C.snap = null; }
  function stopListen() {
    if (!C) return;
    if (C.playing) {
      C.playing = false;
      const e = eng();
      try { if (e?.playing) e.stop(); } catch { /* fine */ }
      if (L.run === 'play') L.run = 'idle';
    }
    release();
  }
  // someone changed the song while a line played (an agent, a word on the paper, History's Undo): the store let the
  // preview go first (core/store.js yields), so the line stops
  const yielded = () => { stopListen(); stale = true; };
  function play() {
    if (!C) return { ok: false };
    if (R.busy()) { tell('gcomp.busy'); return { ok: false, error: lineOf('gcomp.busy') }; }
    stopListen();
    const pl = planLinePick(store.get(), { part: C.part, line: C.line, take: C.take, levels });
    if (pl.error) { R.say(pl.say); render(); return { ok: false, error: pl.error }; }
    // (the margin and the sheet go on showing the song as it is, not the preview: what's circled is what's kept)
    C.snap = lt(C.part);
    if (pl.ops.length) { const hd = store.preview(pl.ops, { by: 'overdub', yields: yielded }); C.hold = hd.ok ? hd : null; }
    const e = eng();
    if (!e) { release(); return { ok: false, error: 'No engine here.' }; }
    const bpb = beatsPerBar(store.get().meter || [4, 4]);
    try { R.parts.drummer?.stop?.(); } catch { /* fine */ }
    try { if (e.playing) e.stop(); e.play(Math.max(0, pl.from - bpb)); } catch (x) { release(); return { ok: false, error: String(x?.message || x) }; }
    L.run = 'play';
    C.playing = true;
    C.until = pl.to;
    render();
    return { ok: true };
  }
  function open({ part = null, line = null } = {}) {
    if (R.busy()) { tell('gcomp.busy'); return { ok: false, error: lineOf('gcomp.busy') }; }
    const at = part && line ? { part, line } : sel && spanOf(sel.part, sel.line) ? sel : firstLine();
    if (!at) {
      const any = (store.get().sections || []).find((s) => voiceTakesOf(store.get(), s.id).length);
      if (any && !lt(any.id)?.timed) { tell('gcomp.untimed', { part: any.name }); return { ok: false, error: lineOf('gcomp.untimed', { part: any.name }) }; }
      tell('gcomp.none');
      return { ok: false, error: lineOf('gcomp.none') };
    }
    const takes = sungTakes(at.part, at.line);
    if (!takes.length) { tell('gcomp.none'); return { ok: false, error: lineOf('gcomp.none') }; }
    const sp = spanOf(at.part, at.line);
    if (sp?.from == null) { const nm = lt(at.part)?.sec.name || 'That part'; tell('gcomp.untimed', { part: nm }); return { ok: false, error: lineOf('gcomp.untimed', { part: nm }) }; }
    if (gr.take && R.parts.takes?.inReview?.()) { R.say('Keep or toss the take first.'); return { ok: false, error: 'Keep or toss the take first.' }; }
    stopListen();
    // (from take 1: the research's listen-back goes through them in order)
    C = { part: at.part, line: at.line, take: takes[0].asset, hold: null, until: null, playing: false, drawer: !!gr.drawer };
    sel = { part: at.part, line: at.line };
    R.drawer(false);
    R.overlay('comp');
    play();
    return { ok: true };
  }
  function close() {
    if (!C) return false;
    stopListen();
    const drawer = C.drawer;
    C = null;
    if (gr.overlay === 'comp') R.overlay(null);
    if (drawer) R.drawer(true);
    el.replaceChildren();
    return true;
  }
  function step(d) {
    if (!C) return { ok: false };
    const takes = sungTakes(C.part, C.line);
    if (!takes.length) return { ok: false };
    const i = takes.findIndex((t) => t.asset === C.take);
    const j = Math.max(0, Math.min(takes.length - 1, (i < 0 ? 0 : i) + d));
    C.take = takes[j].asset;
    return play();
  }
  function goLine(d) {
    if (!C) return { ok: false };
    const l = lt(C.part);
    if (!l) return { ok: false };
    const i = l.spans.findIndex((s) => s.line === C.line);
    for (let k = i + d; k >= 0 && k < l.spans.length; k += d) {
      const sp = l.spans[k];
      if (sp.from == null || !sp.sung.length) continue;
      C.line = sp.line;
      sel = { part: C.part, line: sp.line };
      const takes = l.takes.filter((t) => sp.sung.includes(t.n));
      C.take = (takes.find((t) => t.n === sp.plays) || takes[0]).asset;
      return play();
    }
    return { ok: false };
  }

  /* ------------------------------------------------------------------------------------------- the song's steps */
  function pick(part, line, asset) {
    if (R.busy()) { tell('gcomp.busy'); return { ok: false, error: lineOf('gcomp.busy') }; }
    sel = { part, line };
    // (whichever line is playing: its preview's out before the song changes. Letting a preview go puts the clips back as
    // they were when it began, so one still in would take this pick's cuts with it)
    stopListen();
    if (C && C.part === part && C.line === line) C.take = asset;
    const pl = planLinePick(store.get(), { part, line, take: asset, levels });
    if (pl.error) { R.say(pl.say); render(); return { ok: false, error: pl.error }; }
    if (pl.ops.length) {
      const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
      if (!r.ok) { R.say(String(r.error)); return { ok: false, error: String(r.error) }; }
    }
    R.say(pl.say);
    render();
    return { ok: true };
  }
  function pickNumber(n) {
    if (!C) return { ok: false };
    const tk = sungTakes(C.part, C.line).find((t) => t.n === n);
    const sp = spanOf(C.part, C.line);
    if (!tk) { tell('gcomp.notsung', { take: n, n: (sp?.i ?? 0) + 1 }); return { ok: false, error: lineOf('gcomp.notsung', { take: n, n: (sp?.i ?? 0) + 1 }) }; }
    return pick(C.part, C.line, tk.asset);
  }
  function mark(m) {
    if (!C) return { ok: false };
    const pl = planLineMark(store.get(), { part: C.part, line: C.line, take: C.take, mark: m });
    if (pl.error) { R.say(pl.say); return { ok: false, error: pl.error }; }
    if (!pl.ops.length) return { ok: true };
    // (a mark while the line plays: the preview's out first, so the step lands on the song as it is, then back in)
    const was = !!C.hold;
    release();
    const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
    if (was && C.playing) { C.snap = lt(C.part); const p2 = planLinePick(store.get(), { part: C.part, line: C.line, take: C.take, levels }); if (p2.ops.length) { const hd = store.preview(p2.ops, { by: 'overdub', yields: yielded }); C.hold = hd.ok ? hd : null; } }
    if (!r.ok) return { ok: false, error: String(r.error) };
    R.say(pl.say);
    render();
    return { ok: true };
  }
  // ⌘Z and ⇧⌘Z while a line plays: its preview's out first, as a pick's is
  function undo(redo = false) {
    stopListen();
    const r = redo ? store.redo() : store.undo();
    R.say(r.ok ? `${redo ? 'Redid' : 'Undid'} “${r.txn.label}”.` : `${redo ? 'Nothing to redo' : 'Nothing to undo'}.`);
    render();
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  function punch() {
    if (!C) return { ok: false };
    const sp = spanOf(C.part, C.line);
    if (!sp || sp.from == null) return { ok: false };
    const part = C.part;
    close();
    rec = { part, from: sp.from, to: sp.to, at: performance.now(), started: false };
    const r = R.parts.takes?.record?.('V', { section: part, punch: { from: sp.from, to: sp.to } }) || { ok: false, error: 'There’s no takes view here.' };
    if (!r.ok) { rec = null; if (r.error) R.say(r.error); }
    return r;
  }

  /* ------------------------------------------------------------------------------------------- the sheet */
  function render() {
    if (!C) return;
    const l = (C.hold && C.snap) || lt(C.part);
    const sp = l?.spans.find((s) => s.line === C.line);
    if (!l || !sp) { close(); return; }
    const takes = l.takes.filter((t) => sp.sung.includes(t.n));
    const marks = store.get().room?.parts?.[C.part]?.marks?.[C.line] || {};
    // (the take heard is gone, undone or deleted: the first of those left; none left, and there's nothing to hear)
    if (!takes.length) { close(); return; }
    const cur = takes.find((t) => t.asset === C.take) || takes[0];
    if (cur.asset !== C.take) { C.take = cur.asset; stopListen(); }
    const btn = (t) => h('button.grc-t', {
      type: 'button', 'aria-current': String(t.asset === cur?.asset), dataset: { plays: sp.plays === t.n ? '1' : '', hearing: C.playing && t.asset === cur?.asset ? '1' : '' },
      'aria-label': `Take ${t.n}${sp.plays === t.n ? ', plays the line' : ''}${marks[t.asset] ? `, marked ${MARK_SAID[marks[t.asset]]}` : ''}: hear it`,
      onclick: (e) => { e.currentTarget.blur(); C.take = t.asset; play(); },
    }, `Take ${t.n}`);
    const kb = (k, w) => [h('kbd', k), ` ${w}`];
    const sep = () => ' · ';
    const goBtn = (label, k, fn, go) => h('button.grt-b' + (go ? '.grt-go' : ''), { type: 'button', onclick: fn }, label, h('kbd.grt-k', k));
    el.replaceChildren(
      h('div.grt-rv-h', h('h2', `${l.sec.name}, line ${sp.i + 1}`), h('span.grt-meta', `${cur ? `Take ${cur.n} of ${takes.length}` : ''}${C.playing ? ', playing from the bar before' : ''}`)),
      h('p.grc-line', lineText(C.part, C.line) || ' '),
      h('div.grc-takes', ...takes.map(btn)),
      h('p.grc-keys', ...kb('← →', 'the takes'), sep(), ...kb('↑ ↓', 'the lines'), sep(), ...kb('X', 'no'), sep(), ...kb('⇧↑ ⇧↓', 'sharp, flat'), sep(), ...kb('?', 'not sure'), sep(), ...kb('Space', 'again')),
      h('div.grt-rv-f', goBtn(cur ? `Circle take ${cur.n}` : 'Circle it', 'Enter', () => press('comp:pick'), true), goBtn('Sing this line again', 'R', () => press('comp:punch'), false), h('span.grt-gap'), goBtn('Done', 'Esc', () => press('comp:done'), false)),
    );
  }

  /* ------------------------------------------------------------------------------------------- the frame */
  function press(id) {
    if (id === 'comp') return open();
    if (!String(id).startsWith('comp:')) return false;
    const a = String(id).slice(5);
    if (a === 'done') return { ok: close() };
    if (!C) return { ok: false, error: 'Hear it line by line isn’t open.' };
    if (a === 'prev') return step(-1);
    if (a === 'next') return step(1);
    if (a === 'up') return goLine(-1);
    if (a === 'down') return goLine(1);
    if (a === 'pick') return pick(C.part, C.line, C.take);
    if (a === 'space') { if (C.playing) { stopListen(); render(); return { ok: true }; } return play(); }
    if (a === 'punch') return punch();
    if (a === 'undo' || a === 'redo') return undo(a === 'redo');
    if (a.startsWith('take:')) return pickNumber(Number(a.slice(5)));
    if (a.startsWith('mark:')) return mark(a.slice(5));
    return false;
  }
  function frame() {
    if (stale) { stale = false; render(); }
    if (C?.playing) {
      const e = eng();
      if (!e?.playing || (Number.isFinite(e.beat) && e.beat >= C.until)) { stopListen(); render(); }
    }
    // (a punch this started is over once the takes view's run is)
    // (or never began: the headphones answered no, the count let go)
    if (rec) {
      if (L.run === 'count' || L.run === 'take') rec.started = true;
      else if (rec.started || (gr.overlay !== 'phones' && performance.now() - rec.at > 3000)) rec = null;
    }
    // the margin draws from more than the song: the part shown for each section, the line selected, the take rolling
    const sheet = R.parts.sheet;
    if (!sheet?.shown?.()) return;
    const sh = sheetOf(store.get());
    const shown = (sh?.sections || []).map((s) => (partsSinging(store.get(), s.id).length > 1 ? shownPart(R, s.id) : '')).join();
    const k = [shown, L.run === 'count' || L.run === 'take' ? `${L.side}:${L.card}` : '', sel ? `${sel.part}:${sel.line}` : '', C ? `${C.part}:${C.line}:${C.take}:${C.playing ? 1 : 0}` : '', rec ? `${rec.from}` : '', !!voiced()].join('|');
    if (k !== key) { key = k; if (!sheet.editing?.()) { try { sheet.paper.redraw(); } catch (e) { console.error('comp: the paper', e); } } }
  }
  const voiced = () => (store.get().sections || []).some((s) => voiceTakesOf(store.get(), s.id).length);
  function tool() {
    if (!voiced()) return null;
    return h('button', { type: 'button', title: 'Hear each take of a line, the bar before it for context, and circle the one that plays', onclick: (e) => { e.currentTarget.blur(); const r = press('comp'); if (r && !r.ok && r.error) console.warn(r.error); } }, 'Hear it line by line');
  }

  return {
    press,
    back: () => close(),
    frame,
    pick,
    open,
    close,
    tool,
    state: () => ({ open: !!C, part: C?.part || null, line: C?.line || null, take: C?.take || null, playing: !!C?.playing, sel, rec }),
    // (the part's lines as the song has them, while a line's pick is only a preview: what the margin draws then)
    held: (part) => (C?.hold && C.snap && C.part === part ? C.snap : null),
    unmount() { offChange(); close(); el.replaceChildren(); },
  };
}
