// The live room's checks: the front room, the guitar room's acoustic place [guitar room] (core/liveroom/guitar/
// acoustic.js, guides.js; docs/ARCHITECTURE.md "The guitar room"). Run by tools/liveroom-test.js (ONLY=acoustic), whose
// header says what a checks module exports.
//   Node: the front room's pixels (the room and the spot where the stack would stand: brushes only, the same every
//     time, no red pixel, not the club's); the setup (one step by you, no amp, the brushes, the guide); the drummer's
//     bars in 3/4 and 6/8 (the kick on each 1, never across the bar line); the riser's cards in each meter (the
//     plate's meter swaps them with the meter in one step by you, undone exactly; each card's two bars start on the
//     kick; a riser you changed keeps its cards); the count's sticks (two a bar in 6/8)
//   LEVELS (muted Chromium: the board's pedals are graph devices): a strummed acoustic at a -9 dBFS peak through the
//     front room's board and EQ at ACOUSTIC_DB reads the kitchen's take level (-17 LUFS, within 1 LU); the guide on
//     the brushes at DRUMS_DB sits 8 LU under it in 3/4 (within 1.5), and under it in 4/4 and 6/8. In Node (the brushes
//     are a kernel): the cards of 3/4 and 6/8 read 3 to 7 LU under their meter's guide
//   muted Chromium: the door offers the front room (2 picks it: one step by you, the guitar room comes up, its header
//     says so); the stage draws the spot and the meter with no amp, and the board's three pedals; ⇧T twice is 6/8
//     with the 6/8 cards on the riser, the drummer counts in two sticks a bar a dotted quarter apart, the recording
//     view's big numeral counting 1 2 with them (never a 2 or a 3 with no stick under it), and two undos
//     put 4/4 and its cards back; ⇧T sets 3/4 (one step by you, the plate says 3/4, the 3/4 cards); the drummer's jam plays the waltz (the kick on each bar's 1); V turns the
//     camera on, R records a new part counted in with three sticks, Space stops it: the take lands on Guitar L, its
//     part whole bars of 3/4 with the waltz under it, the take filmed and filed; no page errors. Screenshots
//     tools/.out/liveroom/acoustic-*.png
import path from 'node:path';
import { openRoom, press, history } from './harness.js';
import { strum, writeWav, rng } from './fake.js';
import { pixelBuffer, isRed } from './checks-pixels.js';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import '../../app/src/devices/builtin/index.js';

export const name = 'acoustic';
export const pages = true;

const W = '../../app/src/';
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));
const KS = { 36: 'K', 38: 'S' };
const shape = (notes) => notes.filter((n) => KS[n.p]).map((n) => `${Math.round(n.t * 100) / 100}:${KS[n.p]}`).join(' ');
const SR = 48000;
const beatsPer = (m) => m[0] * (4 / m[1]);
const cardNames = () => [...document.querySelectorAll('.grd-card b')].map((x) => x.textContent);

// a strummed acoustic in 3/4 at 92: open chords, five strums a bar, peaking at `peak` dBFS
const V = { G: [43, 47, 50, 55, 59, 67], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66], Em: [40, 47, 52, 55, 59, 64] };
const strummed = (peak) => strum(['G', 'C', 'D', 'G', 'Em', 'C', 'D', 'G'].map((c, i) => ({ beat: i * 3, notes: V[c], beats: 3 })), { bpm: 92, seed: 61, peak, bpb: 3, pattern: [0, 1, 1.5, 2, 2.5], tail: 1 });
// the take's fake: plucks at uneven times (seeded), so the film's soundtrack has one place it fits (tools/video-test.js)
function plucks(seconds, seed = 7) {
  const r = rng(seed), x = new Float32Array(Math.round(seconds * SR));
  let t = 0.1;
  while (t < seconds - 0.3) {
    const f = 98 + r() * 300, i0 = Math.round(t * SR);
    for (let i = 0; i < SR * 0.6 && i0 + i < x.length; i++) x[i0 + i] += 0.4 * Math.exp(-i / (SR * 0.15)) * Math.sin((2 * Math.PI * f * i) / SR);
    t += 0.15 + r() * 0.45;
  }
  return x;
}

export async function run(T, ctx) {
  /* ---------------------------------------------------------------------------------------- Node */
  const px = await import(W + 'ui/liveroom/guitar/room-pixels.js');
  const { PX, MARGIN, STAGE } = await import(W + 'ui/liveroom/guitar/layout.js');
  const Wd = (STAGE.w + MARGIN.x * 2) / PX, Hd = (STAGE.h + MARGIN.y * 2) / PX;
  const draw = (fn, w, hh) => { const b = pixelBuffer(w, hh); fn(b); return b; };
  const stage = (view) => draw((b) => px.drawStage(px.shifted(b, MARGIN.x / PX, MARGIN.y / PX), view), Wd, Hd);
  const reds = (b) => { let n = 0; for (let i = 0; i < b.data.length; i += 4) if (isRed(b.data[i], b.data[i + 1], b.data[i + 2])) n++; return n; };
  const same = (x, y) => Buffer.compare(Buffer.from(x.data), Buffer.from(y.data)) === 0;
  const a = stage({ place: 'acoustic' }), a2 = stage({ place: 'acoustic' }), club = stage({}), hov = stage({ place: 'acoustic', doorHover: true });
  const spot = draw((b) => px.drawSpot(b), px.SPOT.w, px.SPOT.h);
  T.ok(!a.bad.size && !spot.bad.size && same(a, a2) && !same(a, club) && !same(a, hov) && !reds(a) && !reds(hov) && !reds(spot) && spot.calls > 30,
    `the front room's pixels and its spot: brushes only, the same every time, not the club's, the door lights, no red pixel (${reds(a)}, ${reds(spot)}; ${a.calls} and ${spot.calls} rects)`);

  const A = await import(W + 'core/liveroom/guitar/acoustic.js');
  const B = await import(W + 'core/liveroom/guitar/beats.js');
  const { rigOf } = await import(W + 'core/liveroom/guitar/rig.js');
  const front = (meter = null) => {
    const store = createStore(createProject());
    const pl = A.planAcousticRoom(store.get(), {});
    const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
    if (meter) store.dispatch([{ type: 'project.set', patch: { meter } }], { by: 'you' });
    return { store, r, pl };
  };
  {
    const { store, r, pl } = front();
    const p = store.get(), R = rigOf(p), drums = p.tracks.find((t) => t.id === p.room.tracks.drums);
    T.ok(r.ok && store.history.length === 1 && p.room.place === 'acoustic' && !R.amp && R.same && R.tracks.length === 2 && drums?.instrument?.device === 'core.brushkit' && p.room.beat === B.GUIDE_ID,
      `the front room's setup is one step by you (${pl.ops.length} ops): both guitars on ${R?.board.map((s) => s.device + (s.on ? '' : ' (off)')).join(' → ')} and no amp, the drums on ${drums?.instrument?.device}, the guide on the riser`);
    const bars = (meter, beat = null) => { const { store: s } = front(meter); return shape(B.jamOps(s.get(), { beat, from: 0, bars: 2 }).ops[0]?.clip.notes || []); };
    const w = bars([3, 4]), e = bars([6, 8]), c = bars([3, 4], 'pin:p3'), four = bars([4, 4]);
    T.ok(w === '0:K 1:S 2:S 3:K 4:S 5:S' && e === '0:K 1.5:S 3:K 4.5:S' && four === '0:K 1:S 2:K 3:S 4:K 5:S 6:K 7:S' && /(^| )3(\.0\d)?:K/.test(c) && !/(^| )3(\.0\d)?:S/.test(c),
      `the drummer's two bars: 3/4 ${w}; 6/8 ${e}; 4/4 as it was; a 4/4 card in 3/4 starts its second bar on the kick (${c})`);
  }
  {
    // the riser's cards follow the meter, one step by you, undone exactly
    const G = await import(W + 'core/liveroom/guitar/beats-grid.js');
    const H = await import(W + 'core/liveroom/guitar/guides.js');
    const { store } = front();
    store.dispatch([{ type: 'room.set', patch: { beat: 'pin:p2' } }], { by: 'you' });
    const song = () => JSON.stringify({ ...store.get(), meta: null });
    const before = song(), n0 = store.history.length, seen = [];
    let steps = true;
    for (const to of ['3/4', '6/8', '4/4']) {
      const pl = G.planMeter(store.get(), to);
      const r = store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: 'room:meter' });
      steps = steps && r.ok && store.history.length === n0 + seen.length + 1 && store.history.at(-1).by === 'you';
      const p = store.get();
      seen.push(`${G.meterName(p.meter)} ${G.riserOf(p).map((c) => c.name).join(', ')} (on ${p.room.beat})`);
    }
    const want = (k) => A.ACOUSTIC_PINS_BY_METER[k].map((x) => x.name).join(', ');
    const ok = seen[0] === `3/4 ${want('3/4')} (on pin:p6)` && seen[1] === `6/8 ${want('6/8')} (on pin:p9)` && seen[2] === `4/4 ${want('4/4')} (on pin:p2)`;
    for (let i = 0; i < 3; i++) store.undo();
    T.ok(steps && ok && song() === before, `the meter's button swaps the front room's cards in the same step: ${seen.join('; ')}; three undos put the song back as it was`);
    // each card in its meter: two bars, the kick on each 1
    const bad = [];
    for (const k of ['3/4', '6/8']) {
      const { store: s } = front(k.split('/').map(Number));
      for (const x of A.ACOUSTIC_PINS_BY_METER[k].slice(1)) {
        const n = B.jamOps(s.get(), { beat: x.groove, from: 0, bars: 2 }).ops[0]?.clip.notes || [];
        const kicks = n.filter((q) => q.p === 36).map((q) => q.t);
        if (!kicks.some((t) => t < 0.03) || !kicks.some((t) => Math.abs(t - 3) < 0.03) || n.some((q) => q.t >= 6)) bad.push(`${k} ${x.name}`);
      }
    }
    const mp = front().store;
    mp.dispatch([{ type: 'room.set', patch: { pins: [...A.ACOUSTIC_PINS.slice(0, 2).map((x) => ({ ...x })), { id: 'p6', groove: 'rock/straight-eighths' }] } }], { by: 'you' });
    const kept = G.planMeter(mp.get(), '3/4');
    T.ok(!bad.length && kept.ops.length === 1 && !kept.cards, `every 3/4 and 6/8 card starts both its bars on the kick${bad.length ? ` (not: ${bad.join(', ')})` : ''}; a riser you changed keeps your cards (${kept.ops.map((o) => o.type).join(', ')})`);
    const s68 = front([6, 8]).store, s34 = front([3, 4]).store;
    T.ok(H.countPulse(s68.get()) === 1.5 && H.countSticks(s68.get()) === 2 && H.countSticks(s34.get()) === 3 && H.countSticks(front().store.get()) === 4,
      `the count's sticks: 6/8 two a bar, ${H.countPulse(s68.get())} beats apart; 3/4 three; 4/4 four`);
  }

  if (ctx.levels) {
    // the cards' levels, in Node (Rusty Brushes is a kernel): 3 to 7 LU under their meter's guide, as the 4/4 cards
    const M = await import(W + 'audio/measure.js');
    const { renderSong } = await import(W + 'engine/node/render.js');
    const loud = (meter, beat) => {
      const { store: st } = front(meter);
      const len = 8 * beatsPer(meter), dr = st.get().room.tracks.drums;
      st.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: len } }], { by: 'you' });
      st.dispatch(B.beatOps(st.get(), { section: 's_v', beat }).ops, { by: 'you' });
      const p = JSON.parse(JSON.stringify(st.get()));
      p.master.inserts = []; p.master.clip = 'clean';
      return M.lufs(renderSong(p, { from: 0, to: len, tracks: [dr], sr: 48000, tail: 0.5 }));
    };
    const rows = [], off = [];
    for (const k of ['3/4', '6/8']) {
      const m = k.split('/').map(Number), guide = loud(m, B.GUIDE_ID);
      for (const x of A.ACOUSTIC_PINS_BY_METER[k].slice(1)) {
        const u = guide - loud(m, x.groove);
        rows.push(`${x.name} ${f1(u)}`);
        if (!(u >= 3 && u <= 7)) off.push(x.name);
      }
      rows.push(`(the ${k} guide ${f1(guide)} LUFS)`);
    }
    T.ok(!off.length, `the front room's cards on the brushes at ${A.DRUMS_DB} dB sit 3 to 7 LU under their meter's guide: ${rows.join(', ')}${off.length ? `; out: ${off.join(', ')}` : ''}`);
  }

  /* ---------------------------------------------------------------------------------------- LEVELS */
  if (ctx.levels && ctx.pages) {
    const g = strummed(-9);
    const s = await openRoom('/app/?room', { name: 'acoustic-levels' });
    try {
      const lv = await s.E(async ({ x }) => {
        const o = window.overdub;
        const { createProject } = await import('/app/src/core/project.js');
        const { createStore } = await import('/app/src/core/store.js');
        const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
        const B = await import('/app/src/core/liveroom/guitar/beats.js');
        const M = await import('/app/src/audio/measure.js');
        const { renderProject } = await import('/app/src/engine/render.js');
        await o.engine.assets.put('a_strum_check', { sr: 48000, channels: [Float32Array.from(x)] });
        const out = { guide: {} };
        for (const meter of [[3, 4], [4, 4], [6, 8]]) {
          const st = createStore(createProject({ tempo: 92 }));
          const pl = A.planAcousticRoom(st.get(), {});
          st.dispatch(pl.ops, { by: 'you' });
          st.dispatch([{ type: 'project.set', patch: { meter } }], { by: 'you' });
          const len = 8 * meter[0] * (4 / meter[1]);
          const p0 = st.get(), gl = p0.room.tracks.guitarL, dr = p0.room.tracks.drums;
          const ops = [{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: len } }];
          const strumHere = meter[0] === 3 && meter[1] === 4;
          if (strumHere) ops.push({ type: 'asset.add', asset: { id: 'a_strum_check', name: 'strum', sr: 48000, duration: x.length / 48000, channels: 1 } }, { type: 'clip.add', track: gl, clip: { kind: 'audio', start: 0, length: len, asset: 'a_strum_check', name: 'Take 1' } });
          st.dispatch(ops, { by: 'you' });
          st.dispatch(B.beatOps(st.get(), { section: 's_v' }).ops, { by: 'you' });
          const p = JSON.parse(JSON.stringify(st.get()));
          p.master.inserts = []; p.master.clip = 'clean';
          out.guide[meter.join('/')] = M.lufs(await renderProject(p, { from: 0, to: len, tracks: [dr], sr: 48000, tail: 0.5, assets: o.engine.assets }));
          if (strumHere) {
            const gb = await renderProject(p, { from: 0, to: len, tracks: [gl], sr: 48000, tail: 0.5, assets: o.engine.assets });
            const m = M.measure(gb);
            out.guitar = m.lufs; out.peak = m.truePeak ?? m.peak;
          }
        }
        return out;
      }, { x: Array.from(g.buf) });
      const { TAKE_LEVEL } = await import(W + 'core/liveroom/kitchen-plans.js');
      const under = (k) => lv.guitar - lv.guide[k];
      T.ok(Math.abs(lv.guitar - TAKE_LEVEL) <= 1 && lv.peak < -1, `the guitars' fader is measured: a strum peaking at -9 dBFS through the front room's board at ${A.ACOUSTIC_DB} dB reads ${f1(lv.guitar)} LUFS (the kitchen's take level, ${TAKE_LEVEL}), ${f1(lv.peak)} dBTP`);
      T.ok(Math.abs(under('3/4') - 8) <= 1.5 && under('4/4') >= 3 && under('6/8') >= 3, `the brushes' fader is measured: the guide at ${A.DRUMS_DB} dB sits under the guitar by ${f1(under('3/4'))} LU in 3/4 (8), ${f1(under('4/4'))} in 4/4, ${f1(under('6/8'))} in 6/8 (${Object.entries(lv.guide).map(([k, v]) => `${k} ${f1(v)}`).join(', ')} LUFS)`);
      T.ok(!s.errors.length, `the level renders: no page errors${s.errors.length ? ': ' + s.errors.slice(0, 2).join(' | ') : ''}`);
    } finally { await s.close(); }
  } else T.note('LEVELS=0 or PAGES=0: the front room’s level renders skipped');

  if (!ctx.pages) return;
  /* ---------------------------------------------------------------------------------------- muted Chromium */
  const wav = writeWav(path.join(ctx.out, 'acoustic-plucks.wav'), plucks(24));
  const s = await openRoom('/app/?room', { fake: wav, name: 'acoustic' });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `acoustic-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  try {
    // the door
    const door = await E(async () => {
      const o = window.overdub;
      if (o.liveRoom.isOpen()) o.liveRoom.close();
      o.liveRoom.open({ screen: 'door' });
      await new Promise((r) => setTimeout(r, 200));
      return [...document.querySelectorAll('.lrd-card')].filter((c) => c.offsetParent).map((c) => ({ place: c.dataset.place, name: c.querySelector('.lrd-name')?.textContent, slate: c.querySelector('.lrd-slate')?.textContent, kick: c.querySelector('.lrd-kick')?.textContent }));
    });
    const card = door.find((c) => c.place === 'acoustic');
    T.ok(door.map((c) => c.place).join() === 'metal,basement,bluesbar,acoustic,latekitchen' && card?.name === 'The front room' && card.kick === 'HUSH', `the door offers the front room beside the club ("${card?.name}", "${card?.slate}", ${card?.kick} on the kick)`);
    await shot('door');
    await press(page, 'Digit4');
    await waitFor(() => window.overdub.ui.state.liveRoom.screen === 'guitar' && !!document.querySelector('.gr')?.__gr?.parts?.takes, null, 15000).catch(() => {});
    await page.waitForTimeout(300);
    const opened = await E(() => {
      const o = window.overdub, p = o.store.get(), h = o.store.history;
      return { screen: o.ui.state.liveRoom.screen, place: p.room?.place, steps: h.length, by: h.at(-1)?.by, label: h.at(-1)?.label, where: document.querySelector('.lr-where')?.textContent || '',
        head: !!document.querySelector('.gr-r-head'), spot: !!document.querySelector('.gr-r-spot'), meter: !!document.querySelector('.gr-r-meter'),
        board: [...document.querySelectorAll('.gr-r-slot[data-device]')].map((x) => x.dataset.device) };
    });
    T.ok(opened.screen === 'guitar' && opened.place === 'acoustic' && opened.steps === 1 && opened.by === 'you' && /front room/i.test(opened.where),
      `2 at the door: the front room, one step by you ("${opened.label}"), on the guitar room ("${opened.where}")`);
    T.ok(!opened.head && opened.spot && opened.meter && opened.board.join() === 'pedal.pearl,pedal.lobsterplate,pedal.delay', `the stage with no amp: the spot where the stack would stand, the input meter, the board (${opened.board.join(', ')})`);
    const cams = [];
    for (const t of ['head', 'cab', 'board', 'kit']) cams.push(await E((t) => window.overdub.liveRoom.press(`cam:${t}`).ok, t), await E(() => window.overdub.liveRoom.press('back').ok));
    T.ok(cams.every(Boolean), `the camera goes to the spot (H, C), the board and the kit, and back (${cams.join(', ')})`);
    await page.waitForTimeout(800);
    await shot('stage');

    // 6/8: the cards follow, the drummer counts two sticks a bar, and two undos put 4/4 back
    const cards44 = await E(cardNames);
    await press(page, 'Shift+KeyT');
    await press(page, 'Shift+KeyT');
    await page.waitForTimeout(150);
    const six = await E(async () => {
      const o = window.overdub, d = document.querySelector('.gr')?.__gr?.parts?.drummer;
      const out = { meter: o.store.get().meter?.join('/'), plate: document.querySelector('.grd-meter b')?.textContent, cards: [...document.querySelectorAll('.grd-card b')].map((x) => x.textContent), labels: o.store.history.slice(-2).map((x) => `${x.label} by ${x.by}`) };
      if (!d?.countIn) return { ...out, error: 'no drummer' };
      await o.engine.start?.();
      const r = await d.countIn({ from: 0, bars: 1 });
      // (the bar of the count on the audio clock, then a little)
      const left = r?.downbeat != null && o.engine.ctx ? r.downbeat - o.engine.ctx.currentTime : 2.5;
      await new Promise((res) => setTimeout(res, Math.max(0, left) * 1000 + 400));
      const k = o.engine.lastCount;
      d.stop?.();
      o.engine.stop?.();
      await new Promise((res) => setTimeout(res, 200));
      return { ...out, ok: !!r?.ok, beats: k?.beats, pulse: k?.pulse, sticks: (k?.sounded || []).map((x) => x.i), gaps: (k?.sounded || []).slice(1).map((x, i) => Math.round(((x.at - k.sounded[i].at) / k.spb) * 100) / 100) };
    });
    T.ok(six.meter === '6/8' && six.plate === '6/8' && six.cards.join() === A.ACOUSTIC_PINS_BY_METER['6/8'].map((x) => x.name).join() && six.ok && six.pulse === 1.5 && six.beats === 3 && six.sticks?.join() === '0,1' && six.gaps?.join() === '1.5',
      `⇧T twice: 6/8 (${six.labels?.join(', ')}), the riser ${six.cards?.join(', ')}; the drummer counts a bar in with ${six.sticks?.length} sticks, ${six.gaps?.join()} beats apart${six.error ? ` (${six.error})` : ''}`);
    // the recording view's big numeral in 6/8: one a stick (1 at beat 0, 2 at 1.5), the same as the sticks and the
    // plate, never a 2 at beat 1 or a 3 at beat 2; with the engine's count and from the pass's own pulse alike
    const recCount = await E(async () => {
      const { createRecView } = await import('/app/src/ui/liveroom/guitar/takes-rec.js');
      const { countPulse } = await import('/app/src/core/liveroom/guitar/guides.js');
      const pulse = countPulse(window.overdub.store.get());
      const eng = { playing: true, beat: 0, counting: null };
      const over = document.createElement('div');
      over.hidden = true;
      document.body.append(over);
      const R = { el: { over }, app: { engine: eng }, L: { run: 'count' }, press: () => {}, deck: { level: () => ({ peak: 0 }) } };
      const v = createRecView(R);
      const P = { side: 'L', name: 'Verse', n: 1, from: 3, bars: null, count: 3, bpb: 3, prev: null, countOn: true, front: true, pulse };
      const walk = (counting) => {
        v.show(P);
        const seen = [];
        for (let b = 0; b < 3; b += 0.5) { eng.beat = b; eng.counting = counting; v.frame(P); seen.push(`${b}:${over.querySelector('.grt-rec-count')?.textContent}`); }
        v.hide();
        return seen.join(' ');
      };
      const out = { pulse, engine: walk({ from: 0, until: 3, beats: 3, pulse }), pass: walk(null) };
      over.remove();
      return out;
    });
    const sixWant = '0:1 0.5:1 1:1 1.5:2 2:2 2.5:2';
    T.ok(recCount.pulse === 1.5 && recCount.engine === sixWant && recCount.pass === sixWant,
      `the recording view counts 6/8 in with the sticks, one numeral a dotted quarter: ${recCount.engine} (the engine's count), ${recCount.pass} (the pass's pulse)`);
    await E(() => { window.overdub.store.undo(); window.overdub.store.undo(); });
    await page.waitForTimeout(150);
    const back = await E(() => ({ meter: window.overdub.store.get().meter?.join('/'), cards: [...document.querySelectorAll('.grd-card b')].map((x) => x.textContent) }));
    T.ok(back.meter === '4/4' && back.cards.join() === cards44.join(), `two undos: ${back.meter} and its cards back (${back.cards.join(', ')})`);

    // the meter
    await press(page, 'Shift+KeyT');
    await page.waitForTimeout(100);
    const m = await E(() => {
      const o = window.overdub, h = o.store.history.at(-1);
      return { meter: o.store.get().meter, label: h?.label, by: h?.by, plate: document.querySelector('.grd-meter b')?.textContent, said: [...document.querySelectorAll('.lr-talk *')].map((x) => x.textContent).filter((t) => /^3\/4[.:,]/.test(t)).at(-1) || '', cards: [...document.querySelectorAll('.grd-card b')].map((x) => x.textContent) };
    });
    T.ok(m.meter?.join('/') === '3/4' && m.by === 'you' && m.label === 'Meter 3/4' && m.plate === '3/4' && m.cards.join() === A.ACOUSTIC_PINS_BY_METER['3/4'].map((x) => x.name).join(), `⇧T on the stage: 3/4, one step by you ("${m.label}"), the plate says ${m.plate}, the riser ${m.cards.join(', ')}${m.said ? ` ("${m.said}")` : ''}`);
    // the drummer's jam: the waltz
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'jam' && window.overdub.store.get().tracks.some((t) => t.clips.some((c) => c.name === 'Jam')), null, 15000).catch(() => {});
    const jam = await E(() => {
      const p = window.overdub.store.get(), d = p.tracks.find((t) => t.id === p.room.tracks.drums), c = d?.clips.find((x) => x.name === 'Jam');
      return c ? { start: c.start, length: c.length, notes: c.notes.filter((n) => n.p === 36 || n.p === 38).map((n) => ({ t: n.t, p: n.p })) } : null;
    });
    await shot('jam');
    await press(page, 'Space');
    const kicks = (jam?.notes || []).filter((n) => n.p === 36).map((n) => n.t);
    T.ok(!!jam && jam.length % 3 === 0 && kicks.length && kicks.every((t) => Math.abs(t / 3 - Math.round(t / 3)) < 0.02) && (jam.notes || []).every((n) => n.p !== 38 || Math.abs(n.t / 3 - Math.round(n.t / 3)) > 0.2),
      `the drummer's jam in 3/4: the kick on each bar's 1 and nowhere else, no snare on a 1 (${shape(jam?.notes || []).split(' ').slice(0, 9).join(' ')} …)`);

    // a take, filmed
    await E(async () => {
      const o = window.overdub;
      const until = async (fn, ms) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
      await o.engine.start?.();
      await o.input.audio.open({ channel: '1', capture: true, monitor: false });
      await until(() => o.input.audio.state.open, 15000);
    });
    await page.waitForTimeout(300);
    await press(page, 'KeyV');
    await waitFor(() => window.overdub.input.camera.state.open && !document.querySelector('.gr-film')?.hidden, null, 10000).catch(() => {});
    const camOn = await E(() => document.querySelector('.gr-film-btn')?.dataset.cam);
    const plays0 = (await s.plays()).length;
    await press(page, 'KeyR');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000).catch(() => {});
    await page.waitForTimeout(5200);
    const rolling = await E(() => ({ run: window.overdub.ui.state.liveRoom.run, filming: !!window.overdub.input.camera.state.recording }));
    await shot('take');
    const count = (await s.plays()).slice(plays0).map((x) => x.opts?.countIn?.beats).find((b) => b != null);
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000).catch(() => {});
    await waitFor(() => !!window.overdub.input.camera.state.last, null, 20000).catch(() => {});
    const took = await E(async () => {
      const o = window.overdub, p = o.store.get(), L = p.tracks.find((t) => t.id === p.room?.tracks?.guitarL), D = p.tracks.find((t) => t.id === p.room?.tracks?.drums);
      const c = L?.clips?.at(-1), sec = (p.sections || []).at(-1), f = c ? await o.input.camera.footage.of(c.asset) : null;
      const under = D?.clips.find((x) => x.name !== 'Jam' && sec && Math.abs(x.start - sec.start) < 1e-6);
      return { clip: c ? { start: c.start, length: c.length } : null, sec: sec ? { name: sec.name, start: sec.start, length: sec.length } : null, film: f ? { sync: f.sync, at: f.at, seconds: f.seconds } : null,
        drums: under ? under.notes.filter((n) => n.p === 36 || n.p === 38).map((n) => ({ t: n.t, p: n.p })) : null, by: o.store.history.at(-1)?.by };
    });
    await shot('review');
    T.ok(camOn === 'on' && rolling.run === 'take' && rolling.filming && count === 3, `V turns the camera on (${camOn}); R counts a take in with three sticks (${count} beats) and it's filmed while it rolls`);
    T.ok(!!took.clip && !!took.sec && took.sec.length % 3 === 0 && took.sec.length >= 3 && took.by === 'you', `Space stops it: the take on Guitar L, its part “${took.sec?.name}” ${took.sec ? took.sec.length / 3 : '?'} bars of 3/4 (${took.sec?.length} beats), one step by you`);
    const dk = (took.drums || []).filter((n) => n.p === 36).map((n) => n.t);
    T.ok(!!took.drums && dk.length && dk.every((t) => Math.abs(t / 3 - Math.round(t / 3)) < 0.02), `the part's drums are the waltz: the kick on each bar's 1 (${shape(took.drums || []).split(' ').slice(0, 6).join(' ')} …)`);
    T.ok(!!took.film && (took.film.sync === 'heard' || took.film.sync === 'clock'), `the take is on film, filed under its recording (sync ${took.film?.sync}, at ${took.film?.at} s, ${took.film?.seconds} s long)`);
    await press(page, 'Enter');
    await page.waitForTimeout(300);
    const kept = await history(page);
    T.ok(kept.length >= 3 && kept.every((x) => x.by === 'you' || x.by === 'overdub'), `History in the front room: ${kept.map((x) => `“${x.label}” by ${x.by}`).join(', ')}`);
    await E(() => window.overdub.liveRoom.close());
    await page.waitForTimeout(300);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `the front room: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally { await s.close(); }
}
