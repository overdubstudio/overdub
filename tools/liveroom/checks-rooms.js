// The live room's checks: the basement and the blues bar as guitar rooms (core/liveroom/guitar/rooms.js,
// ui/liveroom/guitar/room-places.js). Run by tools/liveroom-test.js (ONLY=rooms), whose header says what a checks module
// exports.
//   (the setups, the cards and the triplet grid: test/unit/guitar-places.test.js)
//   Node: each room's pixels: brushes only, the same every time, not the club's, no red pixel
//   LEVELS: the drums, in Node: the verse groove on Studio A reads as the room's old kit within a LU, every card within
//     6 LU of that one (the fader is set on it; the blues bar's Ride, a ride and a cross-stick, is the quiet card);
//     the guitars, offline in muted Chromium: each stack at its fader reads as the old Half Stack at its own on the room's
//     reference DI, within half a LU
//   muted Chromium: each room from its card at the door: the guitar room, one step by you, its amp on the stage, its name
//     on the kick, its cards; a shuffle's card drawn in twelve; the header and the bottom bar at 320, 360 and
//     390 px; the drummer jams and stops with nothing in History; the shop's shelf and the talkback; a reload comes back
//     to it; no page errors
import path from 'node:path';
import { openRoom, press } from './harness.js';
import { perform } from './band-scene.js';
import { pixelBuffer, isRed } from './checks-pixels.js';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import '../../app/src/devices/builtin/index.js';
import { ROOMS, planRoom } from '../../app/src/core/liveroom/guitar/rooms.js';
import * as B from '../../app/src/core/liveroom/guitar/beats.js';
import { setupOf } from '../../app/src/core/liveroom/places.js';
import { renderSong } from '../../app/src/engine/node/render.js';
import { lufs } from '../../app/src/audio/measure.js';
import * as px from '../../app/src/ui/liveroom/guitar/room-pixels.js';
import { PX, MARGIN, STAGE } from '../../app/src/ui/liveroom/guitar/layout.js';

export const name = 'rooms';
export const pages = true;

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));
const PLACES = ['basement', 'bluesbar', 'latekitchen'];
// (the kitchen after hours was never on the old stage: the front room's take level, -17, and its drums the 5.4 LU under
// it the front room's backbeat sits)
const LEVEL = { latekitchen: { guitar: -17, drums: -22.4 } };
const KEY = { basement: 'Digit2', bluesbar: 'Digit3', latekitchen: 'Digit5' };

// the drums alone, the master out, eight bars of a beat; old: on the kit the old stage had when the rooms' faders and
// finishes were measured, its first cymbals, hats and snare (a newer model on it would move the mark, not the room)
const MODELS = ['hat_model', 'cym_model', 'snare_model', 'snare_voice'];
function drums(place, beat, old = false) {
  const st = createStore(createProject());
  st.dispatch(planRoom(st.get(), { place }).ops, { by: 'you' });
  st.dispatch([{ type: 'section.add', section: { id: 's_v', name: 'Verse', start: 0, length: 32 } }], { by: 'you' });
  st.dispatch(B.beatOps(st.get(), { section: 's_v', beat }).ops, { by: 'you' });
  const p = JSON.parse(JSON.stringify(st.get())), id = p.room.tracks.drums, t = p.tracks.find((x) => x.id === id);
  p.master.inserts = []; p.master.clip = 'clean';
  if (old) {
    const o = setupOf(place).tracks.find((x) => x.role === 'drums');
    const params = Object.fromEntries(Object.entries(o.instrument.params).filter(([k]) => !MODELS.includes(k)));
    Object.assign(t, { instrument: { ...o.instrument, params }, inserts: o.inserts.map((x, i) => ({ id: `fx_old_${i}`, by: 'overdub', ...x })), gain: o.gain });
  }
  return lufs(renderSong(p, { from: 0, to: 32, tracks: [id], tail: 0.5 }));
}

export async function run(T, ctx) {
  /* ---------------------------------------------------------------------------------------- Node */
  const stage = (view) => { const b = pixelBuffer((STAGE.w + MARGIN.x * 2) / PX, (STAGE.h + MARGIN.y * 2) / PX); px.drawStage(px.shifted(b, MARGIN.x / PX, MARGIN.y / PX), view); return b; };
  const same = (a, b) => Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;
  const reds = (b) => { let n = 0; for (let i = 0; i < b.data.length; i += 4) if (isRed(b.data[i], b.data[i + 1], b.data[i + 2])) n++; return n; };
  const club = stage({});
  for (const place of PLACES) {
    const a = stage({ place }), hov = stage({ place, doorHover: true });
    T.ok(!a.bad.size && same(a, stage({ place })) && !same(a, club) && !same(a, hov) && !reds(a) && !reds(hov), `${place}: brushes only, the same every time, not the club's, the door lights, no red pixel (${reds(a)}; ${a.calls} rects)`);
  }

  if (ctx.levels) {
    for (const place of PLACES) {
      const D = ROOMS[place], was = LEVEL[place]?.drums ?? drums(place, D.pins[1].groove, true);
      const lv = D.pins.map((x) => ({ n: x.name, l: drums(place, x.groove) }));
      T.ok(Math.abs(lv[1].l - was) <= 1, `${place}: the drums' fader is measured: ${lv[1].n} at ${D.gain.drums} dB reads ${f1(lv[1].l)} LUFS, ${LEVEL[place] ? 'aimed at' : 'the old kit'} ${f1(was)}`);
      T.ok(lv.every((x) => Math.abs(x.l - lv[1].l) <= 6), `${place}: every card within 6 LU of ${lv[1].n}, the one the fader is set on (${lv.map((x) => `${x.n} ${f1(x.l)}`).join(', ')})`);
    }
  } else T.note('LEVELS=0: the rooms’ level renders skipped');

  if (!ctx.pages) return;
  /* ---------------------------------------------------------------------------------------- muted Chromium */
  const s = await openRoom('/app/?room', { name: 'rooms', webdriver: false });
  const { page, E } = s;
  try {
    if (ctx.levels) for (const place of PLACES) {
      const lv = await E(async ({ x, place, aim }) => {
        const R = await import('/app/src/devices/registry.js');
        const M = await import('/app/src/audio/measure.js');
        const { setupOf } = await import('/app/src/core/liveroom/places.js');
        const { roomSetup } = await import('/app/src/core/liveroom/guitar/rooms.js');
        const SR = 48000, data = Float32Array.from(x);
        async function level(t) {
          const c = new OfflineAudioContext(2, data.length, SR), src = c.createBufferSource(), b = c.createBuffer(1, data.length, SR);
          b.copyToChannel(data, 0); src.buffer = b;
          let at = src;
          const made = [];
          for (const [k, l] of t.inserts.entries()) {
            const inst = await R.instantiate(c, l.device, { uid: `rl${k}`, params: l.params || {}, on: l.on !== false, bpm: 120 });
            await inst.ready; made.push(inst); at.connect(inst.input); at = inst.output;
          }
          at.connect(c.destination); src.start(0);
          const r = await c.startRendering();
          for (const i of made) i.dispose();
          return M.lufs(r) + t.gain;
        }
        const now = roomSetup(place).tracks[0];
        return { old: aim ?? await level(setupOf(place).tracks[0]), now: await level(now), gain: now.gain };
      }, { x: Array.from(perform(place, 1, { peak: -12 }).subarray(0, 48000 * 11)), place, aim: LEVEL[place]?.guitar ?? null });
      T.ok(Math.abs(lv.now - lv.old) <= 0.5, `${place}: the guitars' fader is measured: its amp at ${lv.gain} dB reads ${f1(lv.now)} LUFS on the room's DI, ${LEVEL[place] ? 'aimed at' : 'the old Half Stack at its fader'} ${f1(lv.old)}`);
    }

    for (const place of PLACES) {
      await E(async () => {
        const o = window.overdub;
        while (o.store.history.length && o.store.undo()) { /* back to a blank song */ }
        if (o.liveRoom.isOpen()) o.liveRoom.close();
        o.liveRoom.open({ screen: 'door' });
        await new Promise((r) => setTimeout(r, 200));
      });
      await press(page, KEY[place]);
      await page.waitForFunction(() => window.overdub.ui.state.liveRoom.screen === 'guitar' && !!document.querySelector('.gr')?.__gr?.parts?.drummer, null, { timeout: 15000 });
      await page.waitForTimeout(300);
      const at = await E(() => {
        const o = window.overdub, p = o.store.get(), R = document.querySelector('.gr').__gr;
        return { place: p.room?.place, steps: o.store.history.length, by: o.store.history.at(-1)?.by, stack: p.room?.stack?.id, amp: R.rig.now()?.amp ? R.rig.now().chain[R.rig.now().amp.slot].device : null,
          cards: [...document.querySelectorAll('.grd-card b')].map((x) => x.textContent), minis: [...document.querySelectorAll('.grd-card .grd-mini')].map((x) => x.childElementCount / 3),
          rows: [...document.querySelectorAll('.grd-card .grd-mini')].map((x) => getComputedStyle(x).gridTemplateColumns.split(' ').length) };
      });
      const D = ROOMS[place];
      T.ok(at.place === place && at.steps === 1 && at.by === 'you' && at.stack === D.stack.id && D.stack.chain.some((l) => l.device === at.amp), `${KEY[place].slice(-1)} at the door: the ${place}, one step by you, on the guitar room (${at.amp}, ${at.stack})`);
      T.ok(at.cards.join() === D.pins.map((x) => x.name).join(), `${place}: its beat cards on the riser (${at.cards.join(', ')})`);
      const want = place === 'bluesbar' ? [16, 12, 12, 12, 12] : [16, 16, 16, 16, 16];
      T.ok(at.minis.join() === want.join() && at.rows.join() === want.join(), `${place}: the cards' little bars in the steps they play (${at.minis.join(', ')}; columns ${at.rows.join(', ')})`);
      await page.screenshot({ path: path.join(ctx.out, `gr-room-${place}.png`) }).catch(() => {});

      // a phone: every button in the header on screen, the way out and the shelf among them, and no sideways scroll; along
      // the bottom, what's said, Talk to Claude and the riffs' button clear of each other
      const was = page.viewportSize(), heads = [];
      for (const [width, height] of [[320, 640], [360, 740], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        heads.push(await E(() => {
          const bs = [...document.querySelectorAll('.lr-top button')].filter((b) => b.getClientRects().length);
          const off = bs.filter((b) => { const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.left < 0 || r.right > innerWidth + 0.5 || b.scrollWidth > b.clientWidth + 1 || !(t && b.contains(t)); });
          const strip = [...document.querySelectorAll('.gr-strip button')].filter((b) => b.getClientRects().length).map((b) => ({ t: b.textContent.trim().slice(0, 16), r: b.getBoundingClientRect() }));
          const hit = [];
          strip.forEach((a, i) => {
            if (a.r.left < 0 || a.r.right > innerWidth + 0.5 || a.r.bottom > innerHeight + 0.5) hit.push(`${a.t} off`);
            for (const b of strip.slice(i + 1)) if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) hit.push(`${a.t} over ${b.t}`);
          });
          return { strip: strip.map((x) => x.t), hit, said: Math.round(document.querySelector('.gr-strip .lr-talkback')?.getBoundingClientRect().width || 0), w: innerWidth, n: bs.length, way: !!document.querySelector('.lr-top .lr-glass') && !!document.querySelector('.lr-top .lr-shelf'), off: off.map((b) => b.textContent.trim()), over: document.documentElement.scrollWidth - innerWidth };
        }));
        await page.screenshot({ path: path.join(ctx.out, `gr-room-${place}-${width}.png`) }).catch(() => {});
      }
      await page.setViewportSize(was);
      await page.waitForTimeout(300);
      T.ok(heads.every((x) => x.way && x.over <= 0 && !x.off.length), `${place}: the header fits a phone: ${heads.map((x) => `${x.w} px, ${x.n} buttons, ${x.off.length ? `off: ${x.off.join(', ')}` : 'all on screen'}, ${x.over} px over`).join('; ')}`);
      T.ok(heads.every((x) => x.strip.length >= 2 && !x.hit.length && x.said >= 60), `${place}: the bar along the bottom fits a phone (${heads[0].strip.join(', ')}): ${heads.map((x) => `${x.w} px, ${x.hit.length ? x.hit.join(', ') : 'all apart'}, ${x.said} px for the line`).join('; ')}`);

      // the drummer: on and off, nothing kept
      await press(page, 'Space');
      const on = await page.waitForFunction(() => window.overdub.engine.playing && document.querySelector('.gr').__gr.gr.jam.on, null, { timeout: 20000 }).then(() => true, () => false);
      await page.waitForTimeout(400);
      await press(page, 'Space');
      await page.waitForFunction(() => !document.querySelector('.gr').__gr.gr.jam.on, null, { timeout: 8000 }).catch(() => {});
      const jam = await E(() => { const o = window.overdub, p = o.store.get(); return { on: document.querySelector('.gr').__gr.gr.jam.on, steps: o.store.history.length, clips: p.tracks.reduce((n, t) => n + t.clips.length, 0) }; });
      T.ok(on && !jam.on && jam.steps === 1 && jam.clips === 0, `${place}: Space starts the drummer and stops them, nothing left in the song (${JSON.stringify(jam)})`);

      if (place === 'bluesbar') {
        // a card in 4/4 edited in a 3/4 song: the step you click is the step that turns, and its fourth beat stays
        const ed = await E(async () => {
          const o = window.overdub, R = document.querySelector('.gr').__gr, wait = (ms) => new Promise((r) => setTimeout(r, ms));
          o.store.dispatch([{ type: 'project.set', patch: { meter: [3, 4] } }], { by: 'you', label: '3/4' });
          R.press('cam:kit'); await wait(600);
          const row = () => [...document.querySelectorAll('.grd-pin[data-pin="p2"] .grd-grid button[data-k^="step:p2:snare:"]')].map((b) => (/h[12]/.test(b.className) ? 'x' : '.')).join('');
          const was = row();
          document.querySelector('.grd-grid button[data-k="step:p2:snare:7"]')?.click(); await wait(200);
          const now = row();
          while (o.store.history.length > 1) o.store.undo();
          R.press('cam:home');
          return { was, now };
        });
        T.ok(ed.was.length === 12 && ed.now === `${ed.was.slice(0, 7)}x${ed.was.slice(8)}` && ed.was !== ed.now && ed.was.slice(9).includes('x'), `a shuffle card edited in a 3/4 song: the step clicked turns, the rest stay (snare ${ed.was} to ${ed.now})`);
      }

      // the shop's shelf: this room's amp first
      await E(() => { const R = document.querySelector('.gr').__gr; R.press('shop'); R.press('rack'); });
      const first = await page.waitForFunction(() => document.querySelector('.grs-unit')?.dataset.id || null, null, { timeout: 8000 }).then((x) => x.jsonValue(), () => null);
      T.ok(first === D.stack.id, `${place}: the shop's house shelf starts with this room's amp (${first})`);
    }

    // the song saved in the last room opens there again, its Guitar L deleted or not
    await E(() => { const o = window.overdub; o.store.dispatch([{ type: 'track.remove', track: o.store.get().room.tracks.guitarL }], { by: 'you', label: 'Guitar L deleted' }); });
    await page.waitForTimeout(900);
    await page.goto(page.url().replace(/\/app\/.*/, '/app/'));
    await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
    const back = await page.waitForFunction(() => window.overdub?.ui.state.liveRoom?.screen === 'guitar' && window.overdub.store.get().room?.place, null, { timeout: 10000 }).then((x) => x.jsonValue(), () => null);
    T.ok(back === PLACES.at(-1), `a kitchen song with its Guitar L deleted comes back to the guitar room (${back})`);
    T.ok(!s.errors.length, `the rooms: no page errors${s.errors.length ? ': ' + s.errors.slice(0, 2).join(' | ') : ''}`);
  } finally { await s.close(); }
}
