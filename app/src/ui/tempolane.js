// The tempo lane [ui-arrange]: the last strip of the arranger's ruler, there while the song's grid follows a recording
// (project.tempoMap; Flip a song). It draws the tempo the recording was played at, bar by bar, and is where the grid is
// put right by hand. arranger.js owns the strip (its height, the scroll, the pointer); this file owns what is in it.
// core/regrid.js plans every change; each is one undo step by you, and none moves the recording against your notes.
//
//   the line: each bar's tempo, held to the next mark, between the slowest and the fastest; dotted where no pulse was
//     heard. A tick at each mark (an anchor: a downbeat of the recording's), the number on each bar when there is room
//   hover: that bar's tempo             drag a mark sideways: drop it on the hit it belongs to, and the bar line goes
//     there (only the bars either side change tempo; the ms are said as you drag)
//   right-click (touch: hold), or Tempo in the corner (the bar at the playhead): The 1 is here, the meter, a mark here
//     (10 ms earlier or later without a pointer) or none, the flip's other readings, One tempo again
import { beatsPerBar, hasTempoMap, mapSec, mapStats, mapTempo, posLabel } from '../core/music.js';
import { beatAt, planRegrid, planNudge, planMark, planUnmark, planOneTempo } from '../core/regrid.js';
import { palette, menu } from './arrange-kit.js';

export const TEMPO_H = 34;
const GRAB = 6;
const one = (x) => (Math.round(x * 10) / 10).toFixed(1);
export const METERS = [[4, 4], [3, 4], [6, 8], [2, 4], [5, 4], [7, 8], [12, 8]];

// The meter of a song whose grid follows a recording, or of any other: the 1 stays on the recording's first downbeat.
// The transport's Meter and this lane's menu both come through here.
export function setMeter(app, meter) {
  const p = app.store.get();
  if (!hasTempoMap(p)) return app.store.dispatch({ type: 'project.set', patch: { meter } }, { by: 'you', label: `meter ${meter.join('/')}` });
  return run(app, () => planRegrid(p, { meter }), `meter ${meter.join('/')}`);
}
function run(app, plan, label) {
  let pl;
  try { pl = plan(); } catch (e) { app.ui.toast(e.message, { kind: 'bad' }); return { ok: false, error: e.message }; }
  if (!pl.ops.length) { app.ui.toast(pl.summary); return { ok: true, plan: pl }; }
  const r = app.store.dispatch(pl.ops, { by: 'you', label });
  app.ui.toast(r.ok ? pl.summary : r.error, r.ok ? {} : { kind: 'bad' });
  return { ...r, plan: pl };
}

export function createTempoLane(app, { ppb, scrollX, redraw }) {
  const P = () => app.store.get();
  let drag = null, over = null;   // drag: { beat, sec0, x0, sec, ms }; over: the beat under the pointer
  const marks = () => P().tempoMap.anchors;
  // the mark within reach of content x (never the first: the grid starts at 0)
  function markAt(x, reach = GRAB) {
    const A = marks(), pb = ppb();
    let best = null, d = reach;
    for (let i = 1; i < A.length; i++) { const e = Math.abs(A[i].beat * pb - x); if (e <= d) { d = e; best = A[i]; } }
    return best;
  }
  const where = (beat) => { const [bar, b] = posLabel(beat + 1e-6, P().meter).split('.'); return b === '1' ? `Bar ${bar}` : `Bar ${bar}, beat ${b}`; };

  function draw(g, W, y0) {
    const p = P();
    if (!hasTempoMap(p)) return;
    const pal = palette(), A = marks(), pb = ppb(), sx = scrollX(), bpb = beatsPerBar(p.meter), st = mapStats(p);
    const top = y0 + 13, bot = y0 + TEMPO_H - 5;
    // (at least 2% either side of the nominal, so a steady player's line looks steady)
    const lo = Math.min(st.lo, st.nominal * 0.98), hi = Math.max(st.hi, st.nominal * 1.02);
    const yOf = (t) => bot - (Math.max(0, Math.min(1, (t - lo) / (hi - lo)))) * (bot - top);
    g.save();
    g.beginPath(); g.rect(0, y0, W, TEMPO_H); g.clip();
    g.fillStyle = pal.bg; g.fillRect(0, y0, W, TEMPO_H);
    g.fillStyle = pal.line; g.fillRect(0, y0, W, 1);
    const barPx = bpb * pb, last = A.length - 1;
    g.lineWidth = 1.5; g.font = `400 10.5px ${pal.ui}`; g.textBaseline = 'alphabetic';
    let prev = null, labelled = -1e9;
    for (let i = 0; i < A.length; i++) {
      const a = A[i], x0 = a.beat * pb - sx, x1 = i < last ? A[i + 1].beat * pb - sx : W + 2;
      const t = mapTempo(A, a.beat), y = Math.round(yOf(t)) + 0.5;
      if (x1 >= 0 && x0 <= W) {
        // (before the first downbeat, past the last, and where no pulse was heard: nobody played this tempo)
        const free = i === 0 || i === last || A[i + 1].beat - a.beat > bpb + 1e-6 && st.free.some(([f]) => Math.abs(f - a.beat) < 1e-6);
        g.strokeStyle = free ? pal.text3 : pal.text;
        g.setLineDash(free ? [2, 3] : []);
        g.beginPath();
        if (prev != null && !free) { g.moveTo(Math.round(x0) + 0.5, prev); g.lineTo(Math.round(x0) + 0.5, y); } else g.moveTo(x0, y);
        g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
        const grabbed = drag && Math.abs(drag.beat - a.beat) < 1e-6;
        if (i && barPx >= 10 && !grabbed) { g.fillStyle = over != null && !drag && Math.abs(over - a.beat) * pb <= GRAB ? pal.accent2 : pal.text2; g.fillRect(Math.round(x0), y0 + 1, 1, 6); }
        if (!free && barPx >= 44 && x0 - labelled >= 40 && !drag) { g.fillStyle = pal.text3; g.fillText(one(t), Math.round(x0) + 5, y0 + 10); labelled = x0; }
      }
      prev = y;
    }
    // hover, or a mark on its way: what it says, over a cleared patch
    const say = (x, text, ink) => {
      const w = Math.ceil(g.measureText(text).width) + 10, bx = Math.max(0, Math.min(W - w, Math.round(x) + 4));
      g.fillStyle = pal.text; g.fillRect(bx, y0 + 1, w, 14); g.fillStyle = ink || pal.bg; g.fillText(text, bx + 5, y0 + 11.5);
    };
    if (drag) {
      const x = drag.at * pb - sx;
      g.fillStyle = pal.accent2; g.fillRect(Math.round(x) - 0.5, y0, 1.5, TEMPO_H);
      say(x, `${where(drag.beat)}: ${drag.ms ? `${drag.ms > 0 ? '+' : '−'}${Math.abs(drag.ms)} ms` : 'onto its hit'}`);
    } else if (over != null) say(over * pb - sx, `${where(Math.floor(over / bpb + 1e-6) * bpb)} · ${one(mapTempo(A, over))} BPM`);
    g.restore();
  }

  // a mark dragged to content x: the bar line is wanted on what plays there now
  function to(d, x) {
    const p = P(), A = marks(), sec = mapSec(A, Math.max(0, d.beat + (x - d.x0) / ppb()));
    let pl;
    try { pl = planNudge(p, d.beat, sec); } catch { return; }
    d.plan = pl; d.ms = pl.ms;
    d.at = d.beat + (x - d.x0) / ppb();
  }

  function nudgeBy(beat, ms) {
    const a = marks().find((x) => Math.abs(x.beat - beat) < 1e-4);
    if (a) run(app, () => planNudge(P(), beat, a.sec + ms / 1000), `nudge ${where(beat).toLowerCase()}`);
  }

  function openMenu(at, beat) {
    const p = P(), A = marks(), bpb = beatsPerBar(p.meter), // (on the offbeat too when it is wide enough to point at)
      b = beatAt(beat, bpb, ppb() >= 32 ? 0.5 : 1), mark = A.find((a, i) => i && Math.abs(a.beat - b) < 1e-4);
    const flip = app.flip?.last?.(), again = flip?.result?.readings?.length > 1 && flip.clips.some((c) => c.clip === p.tempoMap.clip);
    const onOne = Math.abs(b / bpb - Math.round(b / bpb)) < 1e-6;
    menu(at, [
      { head: `${where(b)} · ${one(mapTempo(A, b))} BPM` },
      { label: 'The 1 is here', disabled: onOne, sub: onOne ? 'it is already' : 'the bar lines move', run: () => run(app, () => planRegrid(P(), { one: b }), `the 1 at ${where(b).toLowerCase()}`) },
      { label: 'The 1 is a beat later', run: () => run(app, () => planRegrid(P(), { one: Math.floor(b / bpb + 1e-6) * bpb + 1 }), 'the 1 a beat later') },
      { label: `Meter: ${p.meter.join('/')}…`, sub: '3/4, 6/8 and the rest', run: () => menu(at, [{ head: 'Time signature' }, ...METERS.map((m) => ({ label: m.join('/'), sub: m.join() === p.meter.join() ? '●' : '', run: () => setMeter(app, m) }))]) },
      ...(mark ? [
        { label: 'This mark 10 ms earlier', run: () => nudgeBy(mark.beat, -10) },
        { label: 'This mark 10 ms later', run: () => nudgeBy(mark.beat, 10) },
      ] : []),
      ...(b > 0 ? [mark
        ? { label: 'Take this mark out', disabled: A.length < 3, sub: 'the grid runs straight here', run: () => run(app, () => planUnmark(P(), b), 'a tempo mark out') }
        : { label: 'Put a mark here', sub: 'then drag it onto the hit', run: () => run(app, () => planMark(P(), b), 'a tempo mark') }] : []),
      ...(again ? [{ label: 'Other readings…', sub: 'half, double, another 1', run: () => app.flip.readings() }] : []),
      '-',
      { label: 'One tempo again', sub: `${one(p.tempo)} BPM throughout`, run: () => run(app, () => planOneTempo(P()), 'one tempo again') },
    ]);
  }

  return {
    get on() { return hasTempoMap(P()); },
    draw,
    menu: openMenu,
    // the pointer, in content x (px from beat 0)
    hover(x) { over = x == null ? null : Math.max(0, x / ppb()); redraw(); return x != null && markAt(x) ? 'ew-resize' : 'pointer'; },
    down(x, touch) { const m = markAt(x, touch ? 14 : GRAB); if (!m) return false; drag = { beat: m.beat, x0: m.beat * ppb(), grip: x - m.beat * ppb(), at: m.beat, ms: 0, plan: null }; redraw(); return true; },
    move(x) { if (drag) { to(drag, x - drag.grip); redraw(); } },
    up() { const d = drag; drag = null; redraw(); if (d?.plan?.ops.length) run(app, () => d.plan, `nudge ${where(d.beat).toLowerCase()}`); },
    cancel() { drag = null; over = null; redraw(); },
    // where the dragged mark is (a line down the lanes, over the waveform), or null
    get guide() { return drag ? drag.at : null; },
  };
}
