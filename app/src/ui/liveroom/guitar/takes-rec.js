// The recording view [ui; the guitar room's TAKES stream] (docs/research/GUITAR-ROOM.md §2.6; design/mock/guitar-room/
// shots 05a-05c, 06a; AJ: "the recording view dims the studio, with a tasteful overlay of big controls"). In R.el.over,
// over the whole room but the strip (the talkback stays readable): the part, the count or the bar, what's coming in on
// the bar grid as it's played, and the three things a foot or one key can do, in words big enough to read from where
// you stand. Nothing on it takes a key: the room's key table holds every key but Space, R, Esc and ⌘G while a count or a
// take runs (./keys.js 'rec'); its words are buttons for a mouse too, never focused.
//
//   createRecView(R) -> { show(pass), hide(), frame(pass), shown() }
//     pass = { side, name, n (the take's number on its side), from (the part's 1, beats), bars (the part's, or null for a
//       new one), count (the count's beats, 0 for none), bpb, prev (the part before, or null), countOn, front (the front
//       room: the other side is called the double), pulse (the count's sticks apart, beats: guides.js countPulse) }
//     frame(pass): from the shell's loop: the count's numeral or the bar, and the strip (the input's level, read now,
//       laid on the grid where the transport is: what you play, where you play it; the part's end marked; with the
//       room's voice on, the voice's level under it, dimmer: R.voice.peak())
//   A voice take (pass.side 'V', the singing sheet's: docs/research/SINGING-SHEET.md §2.4) is the music stand instead
//   (./sheet-stand.js, drawn from the front room's paper): the line now big at the top of the stage under the laptop's
//   camera, the next line and the next chord, the part and the bar or the count on its slate; the three keys under it.

import { countAt } from '../../../core/liveroom/guitar/guides.js';
import { punchLine } from '../../../core/liveroom/guitar/sing.js';
import { h, css } from '../../dom.js';
import { createStand } from './sheet-stand.js';

// (a voice take: the stand at the top, the room dimmed under it, the keys and the line under the stand)
const VOICE_CSS = `
.gr-over.grt-rec.grt-voice { justify-content: flex-start; padding-top: 22px; }
.gr-over.grt-voice .gst { order: -1; align-self: flex-start; width: min(820px, calc(100% - 200px)); }
.gr-over.grt-voice .grt-rec-top { font-size: 15px; }
@media (max-width: 760px) { .gr-over.grt-rec.grt-voice { padding: 14px 12px; } .gr-over.grt-voice .gst { width: 100%; } }
`;

export function createRecView(R) {
  css('grt-voice', VOICE_CSS);
  const over = R.el.over;
  const stand = createStand(R);
  stand.el.hidden = true;
  const lamp = h('i.grt-lampx', { 'aria-hidden': 'true' });
  const top = h('span');
  const part = h('p.grt-rec-part');
  const count = h('div.grt-rec-count', { 'aria-live': 'off' });
  const bar = h('div.grt-rec-bar', { 'aria-live': 'off' });
  const cv = h('canvas', { 'aria-hidden': 'true' });
  const strip = h('div.grt-rec-strip', cv);
  const key = (k, word, id) => h('button.grt-rk', { type: 'button', tabindex: -1, dataset: { act: id }, onpointerdown: (e) => e.preventDefault(), onclick: () => R.press(id) }, h('kbd', k), word);
  const kStop = key('Space', 'Stop', 'stop'), kAgain = key('R', 'Start again', 'again'), kToss = key('Esc', 'Toss it', 'toss');
  const note = h('p.grt-rec-note');
  const sub = h('p.grt-rec-note');
  const box = h('div.grt-rec-box', { role: 'dialog', 'aria-label': 'Recording', style: { display: 'contents' } },
    h('div.grt-rec-top', lamp, top), stand.el, part, count, bar, strip, sub, h('div.grt-rec-keys', kStop, kAgain, kToss), note);
  let on = false, phase = null, cols = [], lastBeat = null, size = { w: 0, h: 0, d: 1 };

  function show(P) {
    if (!box.isConnected) over.replaceChildren(box);
    over.classList.add('grt-rec');
    over.dataset.takes = '1';
    over.hidden = false;
    on = true;
    phase = null;
    cols = [];
    lastBeat = null;
    paint(P, true);
  }
  function hide() {
    if (!on) return;
    on = false;
    over.hidden = true;
    over.classList.remove('grt-rec', 'grt-voice');
    delete over.dataset.takes;
  }
  function paint(P, force = false) {
    const e = R.app.engine;
    const b = Number.isFinite(e?.beat) ? e.beat : P.from;
    const counting = R.L.run === 'count' || !e?.playing || b < P.from - 1e-6;
    const ph = counting ? 'count' : 'take';
    const voice = P.side === 'V';
    if (voice) {
      // (the stand: the count's numeral on its slate, the line now, the next; the rest of the view stands aside)
      const c = ph === 'count' && e?.playing && P.count ? countAt(b, e.counting || { from: P.from - P.count, beats: P.count, pulse: P.pulse || 1 }, P.bpb) : null;
      stand.paint(P, b, { counting: ph === 'count', count: c ? c.n : null });
    }
    if (ph !== phase || force) {
      phase = ph;
      lamp.classList.toggle('grt-recl', ph === 'take');
      // (the front room's other side is the double: the same part again on Guitar R, Guitar L playing under it)
      // (a voice take, side V: the voice over the kept guitar, on the voice device)
      const side = P.side === 'V' ? 'the voice' : P.side !== 'R' ? '' : P.front ? 'the double' : 'the other side';
      top.textContent = ph === 'count'
        ? P.side === 'V' ? 'Counting in: a voice take. The guitar plays under it.' : side ? (P.front ? 'Counting in: the double, on Guitar R. Guitar L plays under it.' : 'Counting in: the other side. Your left take plays under it.') : P.count && P.prev ? `Counting in over the end of ${P.prev}` : P.count ? 'Counting in' : P.prev ? `In over the end of ${P.prev}` : 'Straight in'
        : P.side === 'V' ? `Recording voice take ${P.n}` : `Recording ${side ? `${side}, ` : ''}take ${P.n}`;
      part.textContent = P.name + (side ? `, ${side}` : '');
      count.hidden = ph !== 'count';
      bar.hidden = strip.hidden = ph !== 'take';
      over.classList.toggle('grt-voice', voice);
      stand.el.hidden = !voice;
      if (voice) {
        top.textContent = ph === 'count' ? `Counting in: voice take ${P.n}, ${P.name}.` : `Recording voice take ${P.n}`;
        part.hidden = count.hidden = bar.hidden = strip.hidden = true;
      } else part.hidden = false;
      kStop.classList.toggle('grt-dim', ph === 'count');
      sub.textContent = ph === 'count' ? (P.countOn ? `The metronome counts ${P.count > P.bpb ? 'two bars' : 'one bar'}. The parts around it play.` : 'The count-in is off (⇧K turns it on). The parts around it play.') : '';
      sub.hidden = !sub.textContent;
      // (a line sung again, the deck's punch, ends itself at the line's end: it says so, and not the part's words)
      const pl = voice && P.punch ? punchLine(R.store.get(), P.section, P.punch) : null;
      note.textContent = voice && P.punch ? `${pl ? `Line ${pl}` : 'The line'} again: it stops itself at the line’s end; the rest of the part stays as it is.`
        : voice ? 'It doesn’t stop itself at the part’s end. Sing past it if you like: you trim afterwards.' : 'It doesn’t stop itself at the part’s end. Play past it if you like: you trim afterwards.';
    }
    if (voice) return;
    if (ph === 'count') {
      if (!e?.playing || !P.count) { count.textContent = ''; return; }
      // (one numeral a stick, as the sticks are played: the engine's count when it has one, its pulse 1.5 in the front
      // room's 6/8 (two a bar), else the pass's own count at its pulse; the drummer's plate counts the same way)
      const c = countAt(b, e.counting || { from: P.from - P.count, beats: P.count, pulse: P.pulse || 1 }, P.bpb);
      count.textContent = c ? String(c.n) : '';
      return;
    }
    const n = Math.floor((b - P.from) / P.bpb + 1e-6) + 1;
    const past = P.bars ? n - P.bars : 0;
    bar.replaceChildren(...(P.bars && past > 0
      ? [h('span', `Bar ${n} `), h('span.grt-past', `· ${past} past the end, still recording`)]
      : P.bars ? [h('span', `Bar ${n} `), h('span.grt-of', `of ${P.bars}`)] : [h('span', `Bar ${Math.max(1, n)}`)]));
    // the strip: the input's level where the transport is
    let pk = 0, vk = null;
    try { pk = R.deck.level()?.peak || 0; } catch { pk = 0; }
    try { vk = P.side === 'V' ? null : (R.voice?.peak?.() ?? null); } catch { vk = null; }
    if (lastBeat == null || b > lastBeat + 1e-6) { cols.push([b, pk, vk]); lastBeat = b; if (cols.length > 6000) cols.splice(0, cols.length - 6000); }
    draw(P, b);
  }
  function draw(P, b) {
    const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * d)), hh = Math.max(1, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    size = { w, h: hh, d };
    const g = cv.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(over);
    const C = (k, f) => css.getPropertyValue(k).trim() || f;
    g.clearRect(0, 0, w, hh);
    const el = (b - P.from) / P.bpb;
    const span = Math.max((P.bars || 4) + 2, Math.ceil(el) + 1);
    const X = (bars) => (bars / span) * w;
    for (let k = 0; k <= span; k++) {
      const end = P.bars && k === P.bars;
      g.fillStyle = end ? C('--text', '#f4ead6') : C('--line-2', '#46413a');
      g.fillRect(Math.round(X(k)), 0, end ? 2 * d : 1, hh);
    }
    if (P.bars) {
      g.fillStyle = C('--text-3', '#9a8f7c'); g.font = `${11 * d}px ${C('--font-mono', 'monospace')}`; g.textBaseline = 'top';
      g.fillText('the part’s end', X(P.bars) + 5 * d, 2 * d);
    }
    // the guitar, and under it the voice when it's recorded too (a lane a third as tall, dimmer, named)
    const sung = cols.some((x) => x[2] != null);
    const gh = sung ? hh * 0.66 : hh, mid = gh / 2, amp = gh / 2 - 4 * d;
    const vmid = gh + (hh - gh) / 2, vamp = (hh - gh) / 2 - 2 * d;
    let lastX = -1;
    for (const [bb, pk, vk] of cols) {
      const x = Math.round(X((bb - P.from) / P.bpb));
      if (x < 0 || x === lastX) continue;
      lastX = x;
      const v = Math.max(1, Math.sqrt(Math.min(1, pk)) * amp);
      g.fillStyle = C('--text', '#f4ead6');
      g.fillRect(x, Math.round(mid - v), Math.max(1, 2 * d - 1), Math.round(v * 2));
      if (sung && vk != null) {
        const w2 = Math.max(1, Math.sqrt(Math.min(1, vk)) * vamp);
        g.fillStyle = C('--text-3', '#9a8f7c');
        g.fillRect(x, Math.round(vmid - w2), Math.max(1, 2 * d - 1), Math.round(w2 * 2));
      }
    }
    if (sung) {
      g.fillStyle = C('--text-3', '#9a8f7c'); g.font = `${11 * d}px ${C('--font-mono', 'monospace')}`; g.textBaseline = 'middle';
      // (at the right end: the take fills the strip from the left)
      g.textAlign = 'right'; g.fillText('voice', w - 5 * d, vmid); g.textAlign = 'left';
    }
    // (where the take is now: red stays the record light's alone, by the words above)
    g.fillStyle = C('--accent', '#d9f36a');
    g.fillRect(Math.round(X(Math.max(0, el))), 0, 2 * d, hh);
  }
  return {
    show, hide,
    frame(P) { if (on && P) paint(P); },
    shown: () => on,
    size: () => size,
  };
}
