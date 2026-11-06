// The live room's checks: doubles in the front room [guitar room] (core/liveroom/guitar/acoustic.js ACOUSTIC_PANS;
// core/liveroom/double.js, the pan lane; ui/liveroom/guitar/takes.js, the other side, which the front room calls the
// double; video/cut.js, the split). Run by tools/liveroom-test.js (ONLY=doubles), whose header says what a checks module
// exports. The unit tests hold the detail: test/unit/acoustic-doubles.test.js.
//   Node: the front room's pans (Guitar R at ACOUSTIC_PANS from the setup, Guitar L centred, its lane at the mirror
//     once a part is doubled; the club's pair still hard); the offer's lines keep to the room's copy rules
//   LEVELS (muted Chromium: the board's pedals are graph devices): two strummed takes of the same part (different
//     seeds: a few ms apart, as two passes are) through the board at ACOUSTIC_DB, panned 50 to 100 each way; at
//     ACOUSTIC_PANS the pair reads within 1.5 LU of the single take centred, the channels within 0.5 dB of each other,
//     its correlation between the hard pair's and 0.9 (wide, not hard and not mono), no clipping
//   muted Chromium: the front room in 3/4, the camera on, the input on a fake strummed guitar. R records a part on
//     Guitar L, Space, Enter keeps it: the talkback offers the double ("Double it on Guitar R (D)?") and the part line's
//     button says so. One press (the button) counts the double in on Guitar R with the same count (three sticks) and
//     the drummer told the same beat; Space, the review is the double's; Enter keeps it: the talkback says where the
//     pair sits (L70 and R70), the pans are on the song (Guitar L at L70, Guitar R at R70), both takes filmed, and the
//     cut (app.video.cut) a split of Guitar L and Guitar R over the part. No page errors. Screenshots
//     tools/.out/liveroom/doubles-*.png
import path from 'node:path';
import { openRoom, press, history } from './harness.js';
import { strum, writeWav } from './fake.js';
import { breaks } from './checks-copy.js';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import '../../app/src/devices/builtin/index.js';

export const name = 'doubles';
export const pages = true;

const W = '../../app/src/';
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : String(x));
const BPM = 92;

// a strummed acoustic in 3/4 at 92 (checks-acoustic.js's: open chords, five strums a bar), `bars` bars from its seed
const V = { G: [43, 47, 50, 55, 59, 67], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66], Em: [40, 47, 52, 55, 59, 64] };
const PROG = ['G', 'C', 'D', 'G', 'Em', 'C', 'D', 'G'];
const strummed = (peak, seed, bars = 8) => strum(Array.from({ length: bars }, (_, i) => ({ beat: i * 3, notes: V[PROG[i % PROG.length]], beats: 3 })), { bpm: BPM, seed, peak, bpb: 3, pattern: [0, 1, 1.5, 2, 2.5], tail: 1 });

export async function run(T, ctx) {
  /* ---------------------------------------------------------------------------------------- Node */
  const A = await import(W + 'core/liveroom/guitar/acoustic.js');
  const D = await import(W + 'core/liveroom/double.js');
  const { planGuitarRoom } = await import(W + 'core/liveroom/guitar/setup.js');
  const { LINES, lineOf } = await import(W + 'ui/liveroom/guitar/takes-lines.js');
  {
    const make = (plan, doubled) => {
      const store = createStore(createProject({ tempo: BPM }));
      const pl = plan(store.get(), {});
      store.dispatch(pl.ops, { by: 'you' });
      const p = store.get(), gl = p.room.tracks.guitarL, gr = p.room.tracks.guitarR;
      const ops = [{ type: 'section.add', section: { id: 's1', name: 'Verse', start: 0, length: 12 } }, { type: 'section.add', section: { id: 's2', name: 'Chorus', start: 12, length: 12 } },
        { type: 'asset.add', asset: { id: 'a1', name: 'take', sr: 48000, duration: 20, channels: 1 } },
        { type: 'clip.add', track: gl, clip: { kind: 'audio', start: 0, length: 12, asset: 'a1' } }, { type: 'clip.add', track: gl, clip: { kind: 'audio', start: 12, length: 12, asset: 'a1' } }];
      for (const at of doubled) ops.push({ type: 'clip.add', track: gr, clip: { kind: 'audio', start: at, length: 12, asset: 'a1' } });
      store.dispatch(ops, { by: 'you' });
      return { p: store.get(), gl, gr };
    };
    const one = make(A.planAcousticRoom, [0]), both = make(A.planAcousticRoom, [0, 12]), club = make(planGuitarRoom, [0, 12]);
    const pan = (x, id) => x.p.tracks.find((t) => t.id === id)?.pan;
    const lane = D.planPans(one.p).ops.find((o) => o.type === 'auto.write');
    const vals = [...new Set((lane?.points || []).map((x) => x.v))];
    const all = D.panLaneOps(both.p), hard = D.panLaneOps(club.p);
    T.ok(pan(one, one.gr) === A.ACOUSTIC_PANS.guitarR && pan(one, one.gl) === 0 && vals.join() === `${A.ACOUSTIC_PANS.guitarL},0` && all[0]?.patch?.pan === A.ACOUSTIC_PANS.guitarL && hard[0]?.patch?.pan === -1 && pan(club, club.gr) === 1,
      `the front room's pans: Guitar R at ${pan(one, one.gr)} from the setup, Guitar L centred, its lane ${vals.join(' / ')} with one part doubled, ${all[0]?.patch?.pan} with every part; the club's pair still ${hard[0]?.patch?.pan} and ${pan(club, club.gr)}`);
    const bad = [];
    for (const id of ['gtake.double', 'gtake.doubled', 'gtake.pair', 'gtake.side']) {
      for (const v of [{ part: 'Verse', n: 1, front: true, wide: 70 }, { part: 'Chorus', n: 3, doubled: true, front: true, wide: 70, verdict: 'bar', ms: 31, bar: 3, dir: 'late' }, { part: 'Verse', n: 1, verdict: 'tight', ms: 4 }]) {
        const t = lineOf(id, v);
        for (const b of breaks(id, t)) bad.push(`${id} "${t}": ${b.why}`);
      }
    }
    T.ok(!bad.length && !!LINES['gtake.double'] && /Double it on Guitar R \(D\)\?$/.test(lineOf('gtake.double', { part: 'Verse', n: 1 })),
      `the double's lines keep to the room's copy rules ("${lineOf('gtake.double', { part: 'Verse', n: 1 })}" / "${lineOf('gtake.doubled', { part: 'Verse', wide: 70 })}")${bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''}`);
  }

  /* ---------------------------------------------------------------------------------------- LEVELS */
  if (ctx.levels && ctx.pages) {
    const a = strummed(-9, 61), b = strummed(-9, 62);
    const s = await openRoom('/app/?room', { name: 'doubles-levels' });
    try {
      const lv = await s.E(async ({ x, y }) => {
        const o = window.overdub;
        const { createProject } = await import('/app/src/core/project.js');
        const { createStore } = await import('/app/src/core/store.js');
        const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
        const M = await import('/app/src/audio/measure.js');
        const { renderProject } = await import('/app/src/engine/render.js');
        await o.engine.assets.put('a_dbl_l', { sr: 48000, channels: [Float32Array.from(x)] });
        await o.engine.assets.put('a_dbl_r', { sr: 48000, channels: [Float32Array.from(y)] });
        const st = createStore(createProject({ tempo: 92 }));
        const pl = A.planAcousticRoom(st.get(), {});
        st.dispatch(pl.ops, { by: 'you' });
        st.dispatch([{ type: 'project.set', patch: { meter: [3, 4] } }], { by: 'you' });
        const len = 24, p0 = st.get(), gl = p0.room.tracks.guitarL, gr = p0.room.tracks.guitarR;
        st.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: len } },
          { type: 'asset.add', asset: { id: 'a_dbl_l', name: 'L', sr: 48000, duration: x.length / 48000, channels: 1 } },
          { type: 'asset.add', asset: { id: 'a_dbl_r', name: 'R', sr: 48000, duration: y.length / 48000, channels: 1 } },
          { type: 'clip.add', track: gl, clip: { kind: 'audio', start: 0, length: len, asset: 'a_dbl_l', name: 'Take 1' } },
          { type: 'clip.add', track: gr, clip: { kind: 'audio', start: 0, length: len, asset: 'a_dbl_r', name: 'Take 1' } }], { by: 'you' });
        const db = (ch) => { let s = 0; for (const v of ch) s += v * v; return 10 * Math.log10(s / ch.length + 1e-20); };
        const mix = async (w, tracks) => {
          const p = JSON.parse(JSON.stringify(st.get()));
          p.master.inserts = []; p.master.clip = 'clean';
          for (const t of p.tracks) if (t.id === gl) t.pan = -w; else if (t.id === gr) t.pan = w;
          const buf = await renderProject(p, { from: 0, to: len, tracks, sr: 48000, tail: 0.5, assets: o.engine.assets });
          const m = M.measure(buf);
          const ch = [0, 1].map((i) => buf.getChannelData(i));
          return { lufs: m.lufs, peak: m.truePeak, corr: m.correlation, side: m.sideDb, l: db(ch[0]), r: db(ch[1]) };
        };
        const out = { single: await mix(0, [gl]), pair: {} };
        for (const w of [0.5, 0.6, 0.7, 0.8, 1]) out.pair[w] = await mix(w, [gl, gr]);
        out.at = await mix(A.ACOUSTIC_PANS.guitarR, [gl, gr]);
        return out;
      }, { x: Array.from(a.buf), y: Array.from(b.buf) });
      const at = lv.at, hard = lv.pair[1];
      const rows = Object.entries(lv.pair).map(([w, m]) => `${Math.round(w * 100)}: ${f1(m.lufs)} LUFS, corr ${f2(m.corr)}, side ${f1(m.side)} dB`).join('; ');
      T.ok(Math.abs(at.lufs - lv.single.lufs) <= 1.5 && Math.abs(at.l - at.r) <= 0.5 && at.corr > hard.corr + 0.1 && at.corr < 0.9 && at.peak < -1,
        `the double's pans are measured: at L${Math.round(A.ACOUSTIC_PANS.guitarR * 100)} R${Math.round(A.ACOUSTIC_PANS.guitarR * 100)} the pair reads ${f1(at.lufs)} LUFS (the take alone centred ${f1(lv.single.lufs)}), channels ${f1(at.l)} and ${f1(at.r)} dB, correlation ${f2(at.corr)} (hard ${f2(hard.corr)}), side ${f1(at.side)} dB under the mid, ${f1(at.peak)} dBTP (${rows})`);
      T.ok(!s.errors.length, `the double's renders: no page errors${s.errors.length ? ': ' + s.errors.slice(0, 2).join(' | ') : ''}`);
    } finally { await s.close(); }
  } else T.note('LEVELS=0 or PAGES=0: the double’s level renders skipped');

  if (!ctx.pages) return;
  /* ---------------------------------------------------------------------------------------- muted Chromium */
  const wav = writeWav(path.join(ctx.out, 'doubles-strum.wav'), strummed(-12, 71, 40).buf);
  const s = await openRoom('/app/?room', { fake: wav, name: 'doubles' });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `doubles-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  const settle = (ms = 150) => page.waitForTimeout(ms);
  // a take: the count, until the engine's past `to` (a beat), then Space and the review
  const take = async (to, n) => {
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000).catch(() => {});
    await shot(`${n}-take`);
    await waitFor((b) => window.overdub.engine.beat >= b, to, 30000).catch(() => {});
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000).catch(() => {});
    await settle(300);
  };
  try {
    const set = await E(async () => {
      const o = window.overdub;
      const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
      const until = async (fn, ms) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
      window.__db = { said: [], takes: [], drummer: [] };
      o.liveRoom.on('say', (e) => window.__db.said.push(e.text));
      if (o.liveRoom.isOpen()) o.liveRoom.close();
      const pl = A.planAcousticRoom(o.store.get(), {});
      const r = o.store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
      o.store.dispatch([{ type: 'project.set', patch: { meter: [3, 4] } }], { by: 'you', label: 'Meter 3/4' });
      await o.engine.start?.();
      await o.input.audio.open({ channel: '1', capture: true, monitor: false });
      await until(() => o.input.audio.state.open, 15000);
      o.liveRoom.open({ screen: 'guitar' });
      await until(() => document.querySelector('.gr')?.__gr?.parts?.takes, 15000);
      const R = document.querySelector('.gr').__gr;
      const take = R.deck.take.bind(R.deck);
      R.deck.take = (a = {}) => { window.__db.takes.push({ track: a.track, from: a.from, tailFrom: a.tailFrom ?? null }); return take(a); };
      const dr = R.parts.drummer;
      if (dr?.countIn) { const ci = dr.countIn.bind(dr); dr.countIn = (a) => { window.__db.drummer.push({ bars: a.bars, from: a.from, beat: a.beat, sounded: a.sounded }); return ci(a); }; }
      const p = o.store.get();
      return { ok: r.ok, place: p.room.place, meter: p.meter.join('/'), gl: p.room.tracks.guitarL, gr: p.room.tracks.guitarR };
    });
    T.ok(set.ok && set.place === 'acoustic' && set.meter === '3/4', `the front room in 3/4, the input open on a fake strummed guitar (${set.gl}, ${set.gr})`);
    await settle(300);
    await press(page, 'KeyV');
    await waitFor(() => window.overdub.input.camera.state.open, null, 10000).catch(() => {});

    /* a part on Guitar L, kept: the offer */
    const plays0 = (await s.plays()).length;
    await press(page, 'KeyR');
    await take(7.5, 'left');
    await waitFor(() => !!window.overdub.input.camera.state.last, null, 20000).catch(() => {});
    await press(page, 'Enter');
    await settle(400);
    const offer = await E(() => {
      const o = window.overdub, p = o.store.get(), sec = (p.sections || []).at(-1);
      const L = p.tracks.find((t) => t.id === p.room.tracks.guitarL);
      return { said: window.__db.said.at(-1) || '', button: document.querySelector('.grt-other')?.textContent || '', sec: sec ? { id: sec.id, name: sec.name, start: sec.start, length: sec.length } : null, L: L.clips.map((c) => ({ id: c.id, start: c.start, length: c.length, asset: c.asset })) };
    });
    await shot('offer');
    T.ok(!!offer.sec && offer.sec.length % 3 === 0 && offer.L.length === 1 && /^Kept: .+ has 1 take on Guitar L\. Double it on Guitar R \(D\)\?$/.test(offer.said) && /^Double it on Guitar R/.test(offer.button),
      `a kept take on Guitar L (${offer.sec?.name}, ${offer.sec ? offer.sec.length / 3 : '?'} bars of 3/4): the talkback offers the double ("${offer.said}"), the part line's button too ("${offer.button}")`);

    /* one press: the double on Guitar R */
    await page.click('.grt-other');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'count' || window.overdub.ui.state.liveRoom.run === 'take', null, 10000).catch(() => {});
    await settle(200);
    const counting = await E(() => document.querySelector('.grt-rec-top span')?.textContent || [...document.querySelectorAll('.grt-rec-top')].map((x) => x.textContent).join(''));
    await shot('count');
    await take(offer.sec.start + offer.sec.length + 0.5, 'right');
    const counts = (await s.plays()).slice(plays0).map((x) => x.opts?.countIn?.beats).filter((x) => x != null);
    const rv = await E(() => ({ title: document.querySelector('.gr-sheet[data-sheet="review"] h2')?.textContent || '', takes: window.__db.takes.slice(), drummer: window.__db.drummer.slice() }));
    await waitFor(() => window.__db.said.some((x) => /^The double is in/.test(x)), null, 10000).catch(() => {});
    const pairSaid = (await E(() => window.__db.said.filter((x) => /^The double is in/.test(x)))).at(-1) || '';
    await shot('review');
    const [tl, tr] = rv.takes, [dl, dr] = rv.drummer;
    T.ok(tl?.track === set.gl && tr?.track === set.gr && tr.from === offer.sec.start && tr.tailFrom === offer.sec.start + offer.sec.length && counts.length >= 2 && counts[0] === 3 && counts.at(-1) === counts[0] && (!dl || (dr && dr.beat === dl.beat && dr.bars === dl.bars)),
      `one press records the double: the button counts Guitar R in from the part's 1 (beat ${tr?.from}), the same count (${counts.join(', ')} beats, three sticks) and the drummer told the same beat (${dl?.beat ?? 'the song’s'}); "${counting}"`);
    T.ok(/the double: take 1$/.test(rv.title) && /^The double is in.*Keep it/.test(pairSaid), `the review is the double's ("${rv.title}"), measured against Guitar L ("${pairSaid}")`);

    /* kept: the pans, the film, the cut */
    await waitFor(() => !!window.overdub.input.camera.state.last, null, 20000).catch(() => {});
    await press(page, 'Enter');
    await settle(500);
    const kept = await E(async () => {
      const o = window.overdub, p = o.store.get();
      const L = p.tracks.find((t) => t.id === p.room.tracks.guitarL), R = p.tracks.find((t) => t.id === p.room.tracks.guitarR);
      const films = await Promise.all([...L.clips, ...R.clips].map((c) => o.input.camera.footage.of(c.asset).then((f) => (f ? f.sync : null))));
      const cut = await o.video.cut();
      return { said: window.__db.said.filter((x) => /doubled/.test(x)).at(-1) || '', Lpan: L.pan, lane: L.auto?.pan?.points?.length || 0, Rpan: R.pan, R: R.clips.map((c) => ({ id: c.id, start: c.start })), L: L.clips.map((c) => c.id), films,
        segs: cut.segments.map((x) => ({ layout: x.layout, from: x.from, to: x.to, shots: x.shots })), shots: cut.shots.map((x) => ({ id: x.id, trackName: x.trackName })), run: o.ui.state.liveRoom.run };
    });
    await shot('kept');
    await press(page, 'Space');
    const h = await history(page);
    T.ok(/is doubled, panned L70 and R70\.$/.test(kept.said) && kept.Lpan === -0.7 && !kept.lane && kept.Rpan === 0.7 && kept.R.length === 1 && kept.R[0].start <= offer.sec.start && h.some((x) => /, the double$/.test(x.label) && x.by === 'you'),
      `Enter keeps the double: "${kept.said}"; Guitar L at ${kept.Lpan}, Guitar R at ${kept.Rpan}, one step by you ("${h.find((x) => /the double/.test(x.label))?.label}"), the pair playing back (${kept.run})`);
    const split = kept.segs.find((x) => x.layout === 'split');
    const names = split ? split.shots.map((id) => kept.shots.find((x) => x.id === id)?.trackName) : [];
    T.ok(kept.films.length === 2 && kept.films.every(Boolean) && !!split && names.join() === 'Guitar L,Guitar R' && split.shots[0] === kept.L[0] && split.shots[1] === kept.R[0].id,
      `both takes filmed (${kept.films.join(', ')}); the cut is a split of ${names.join(' and ')} over the part (${split ? `${f2(split.from)} to ${f2(split.to)} s` : 'none'}; ${kept.segs.map((x) => x.layout).join(', ')})`);
    await E(() => window.overdub.liveRoom.close());
    await settle(300);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `the double: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally { await s.close(); }
}
