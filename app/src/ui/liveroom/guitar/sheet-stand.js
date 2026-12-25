// The music stand [ui; the singing sheet's stream A] (docs/research/SINGING-SHEET.md §2.4; the mock,
// design/mock/singing-sheet/). While a voice take counts in and rolls (a part's V side), the recording view
// (./takes-rec.js) is the stand: a sheet of the same paper at the top of the stage, under the laptop's camera, with the
// line now big in the hand, its chords over it and the highlighter behind it, the next line under it in --ink-2, and a
// slate: the part and the bar (the count while it counts in) at the left, the next chord at the right. Drawn from the
// front room's paper's model (ui/liveroom/paper.js stand(), R.parts.sheet.paper), so it turns a beat early, as the paper
// does. Nothing on it takes a key or moves but its words; a line longer than about 40 characters wraps at a breath mark,
// or at the space nearest its middle.
//
//   createStand(R) -> { el, paint(P, beat, { counting, count }) }
//     P: the recording view's pass ({ name, from, ... }); beat: the transport's beat now; counting: in the count-in
//     (the stand reads the part's first line, at P.from); count: the count's numeral now, or null

import { h, css } from '../../dom.js';
import { lineParts, lineWords, isBars, MARK_NAMES } from '../../../core/liveroom/sheet-text.js';
import { lineOf } from './sheet-lines.js';

const CSS = `
.gst { width: min(820px, 100%); box-sizing: border-box; text-align: left; }
.gst-sheet { position: relative; background: var(--paper) url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .3  0 0 0 0 .25  0 0 0 0 .18  0 0 0 .07 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
  color: var(--ink); padding: 14px 28px 20px; box-shadow: var(--shadow-2); }
/* (the clip it hangs from) */
.gst-sheet::before { content: ''; position: absolute; left: 50%; top: -7px; width: 90px; height: 14px; transform: translateX(-50%); background: #3a3328; border-radius: 2px; }
.gst-slate { display: flex; align-items: baseline; gap: 10px; font: 600 12px/1.4 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-3); }
.gst-grow { flex: 1; }
.gst-nc { color: var(--ink); }
.gst-nc b { font: 700 18px/1 var(--font-hand); letter-spacing: 0; text-transform: none; margin-left: 6px; }
.gst-now { margin: 14px 0 0; font: 400 46px/1.9 var(--font-hand); }
.gst-now .gst-lit { background: linear-gradient(transparent 50%, var(--marker) 50%, var(--marker) 80%, transparent 80%); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.gst-w { position: relative; display: inline; }
.gst-c { position: absolute; left: 0; top: -0.62em; font: 700 31px/1 var(--font-hand); color: var(--ink); white-space: nowrap; }
.gst-m { color: var(--ink-2); font: 400 0.6em/1 var(--font-ui); margin-left: 0.15em; position: relative; top: -0.5em; }
.gst-stress { text-decoration: underline; text-decoration-color: var(--ink-2); text-decoration-thickness: 3px; text-underline-offset: 6px; }
.gst-bars { font: 700 34px/1.6 var(--font-hand); color: var(--ink-3); word-spacing: 0.25em; }
.gst-next { margin: 4px 0 0; font: 400 28px/1.9 var(--font-hand); color: var(--ink-2); }
.gst-next .gst-c { font-size: 20px; color: var(--ink-3); top: -0.72em; }
.gst-next .gst-bars { font-size: 22px; }
.gst-tag { font: 600 11px/1 var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-3); margin-right: 10px; vertical-align: 6px; }
.gst-note { margin: 6px 0 0; font: 300 17px/1.35 var(--font-hand); color: var(--ink-3); }
@media (max-width: 760px) {
  .gst-sheet { padding: 12px 16px 14px; }
  .gst-now { font-size: 30px; }
  .gst-c { font-size: 21px; }
  .gst-bars { font-size: 24px; }
  .gst-next { font-size: 20px; }
  .gst-next .gst-c { font-size: 15px; }
}
`;

const flat = (s) => String(s).replace(/b(?=\d|m|$|\/|s|a|d|M)/g, '♭').replace(/#/g, '♯');
const WRAP = 40;

// where a long line breaks: at a breath mark between a quarter and three quarters in, else at the space nearest the
// middle ({ i: the piece, at: the index in its words, breath }) or null for a line that fits
export function wrapOf(parts) {
  const total = parts.reduce((n, p) => n + (p.text || '').length, 0);
  if (total <= WRAP) return null;
  let n = 0;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].mark === '✓' && n > total * 0.25 && n < total * 0.75) return { i, at: 0, breath: true };
    n += (parts[i].text || '').length;
  }
  let best = null;
  n = 0;
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i].text || '';
    for (let k = 0; k < t.length; k++) if (t[k] === ' ' && n + k > 0) { const pos = n + k; if (!best || Math.abs(pos - total / 2) < Math.abs(best.pos - total / 2)) best = { i, at: k, pos, breath: false }; }
    n += t.length;
  }
  return best;
}

// a line in the stand's hand: each chord over its syllable, the marks in pencil-dark (they sit on the marker), wrapped
function lineKids(text) {
  if (isBars(text)) return [h('span.gst-bars', text.replace(/\s+/g, ' ').trim())];
  if (!lineWords(text).trim() && !/\[/.test(text)) return [];
  const parts = lineParts(text);
  const cut = wrapOf(parts);
  const out = [];
  parts.forEach((p, i) => {
    const kids = [];
    if (p.chord != null) kids.push(h('span.gst-c', flat(p.chord)));
    if (p.mark != null && p.mark !== '_') kids.push(h('span.gst-m', { role: 'img', 'aria-label': MARK_NAMES[p.mark] || p.mark }, p.mark));
    let t = p.text || '';
    if (cut && cut.i === i && cut.breath) kids.push(h('br'));
    if (cut && cut.i === i && !cut.breath) { kids.push(t.slice(0, cut.at), h('br')); t = t.slice(cut.at + 1); }
    if (p.mark === '_') { const w = /^(\s*)(\S+)([\s\S]*)$/.exec(t); if (w) kids.push(w[1], h('span.gst-stress', w[2]), w[3]); else kids.push(t); }
    else kids.push(t || (p.chord != null ? ' ' : ''));
    out.push(h('span.gst-w', ...kids));
  });
  return out;
}

export function createStand(R) {
  css('gr-stand', CSS);
  const where = h('span.gst-where');
  const nc = h('span.gst-nc');
  const now = h('p.gst-now');
  const next = h('p.gst-next');
  const note = h('p.gst-note', { hidden: true });
  const sheet = h('div.gst-sheet', { role: 'region', 'aria-label': 'The line you’re singing' }, h('div.gst-slate', where, h('span.gst-grow'), nc), now, next, note);
  const el = h('div.gst', { 'aria-live': 'off' }, sheet);
  let printed = '';

  function paint(P, beat, { counting = false, count = null } = {}) {
    let m = null;
    try { m = R.parts?.sheet?.paper?.stand?.({ beat: counting ? Math.max(beat, P.from) : beat }) || null; } catch (e) { console.error('the stand', e); m = null; }
    const key = JSON.stringify([m && [m.now?.id, m.now?.text, m.next?.id, m.next?.text, m.bar, m.bars, m.nextChord, m.empty, m.name], counting ? count : -1, P.name]);
    if (key === printed) return;
    printed = key;
    const name = m?.name || P.name || '';
    const nums = counting && count ? Array.from({ length: count }, (_, i) => i + 1).join(' ') : '';
    where.textContent = counting ? `${name} · count ${nums}`.trim() : m ? `${name} · bar ${m.bar} of ${m.bars}` : name;
    nc.replaceChildren(...(m?.nextChord ? ['next chord', h('b', flat(m.nextChord))] : []));
    if (!m) {
      now.replaceChildren();
      next.replaceChildren();
      note.hidden = false;
      note.textContent = lineOf('gsheet.stand.none');
      return;
    }
    const kids = lineKids(m.now.text);
    now.replaceChildren(...(kids.length && !m.empty ? [h('span.gst-lit', ...kids)] : kids));
    now.setAttribute('aria-label', `Now: ${lineWords(m.now.text) || m.now.text}`);
    const nk = m.next ? lineKids(m.next.text) : [];
    next.replaceChildren(...(nk.length ? [h('span.gst-tag', 'next'), ...nk] : []));
    next.hidden = !nk.length;
    note.hidden = !m.empty;
    note.textContent = m.empty ? lineOf('gsheet.stand.empty') : '';
  }
  return { el, paint };
}
