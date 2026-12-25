// The rooms in pixels (docs/research/LIVE-ROOM-MODE.md §3.1, §3.13, §3.18, §11.6): each signal moves what it drives and
// nothing else, reduced motion holds everything but the lamps, and the phone's window frames what the step is about.
// That every scene paints all of itself, the same view gives the same pixels, nothing is red and the crops and covers
// fill their size is liveroom-pixels.test.js.
import { test } from 'node:test';
import { checks } from './helpers/check.js';
import * as px from '../../app/src/ui/liveroom/pixels/index.js';
import * as sc from '../../app/src/ui/liveroom/pixels/scenes.js';
import { LEDGE_PARTS } from '../../app/src/ui/liveroom/pixels/gear.js';
import { pixelBuffer } from '../../tools/liveroom/checks-pixels.js';

const PLACES = ['metal', 'basement', 'bluesbar', 'kitchen'];
function draw(place, view = {}, now = 0) {
  const b = pixelBuffer(px.W, px.H);
  px.sceneOf(place).draw(b, { place, reduced: false, ...view }, now);
  return b;
}
const same = (a, b) => Buffer.from(a.data.buffer).equals(Buffer.from(b.data.buffer));
// the box round every pixel two buffers differ in, and how many: { n, x0, y0, x1, y1 } (n 0: the same)
function diff(a, b) {
  const A = a.data,
    B = b.data,
    { width: w, height: h } = a;
  const d = { n: 0, x0: Infinity, y0: Infinity, x1: -1, y1: -1, px: [] };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) {
        d.n++;
        d.x0 = Math.min(d.x0, x);
        d.y0 = Math.min(d.y0, y);
        d.x1 = Math.max(d.x1, x);
        d.y1 = Math.max(d.y1, y);
        if (d.px.length < 4096) d.px.push([x, y]);
      }
    }
  return d;
}
const inBox = (x, y, r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const touches = (d, r) => d.px.some(([x, y]) => inBox(x, y, r));
const within = (d, rs) => d.px.every(([x, y]) => rs.some((r) => inBox(x, y, r)));
const grow = (r, m = 6) => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const bbox = (d) => (d.n ? `${d.n} px in x ${d.x0}-${d.x1}, y ${d.y0}-${d.y1}` : 'nothing');
test("signals, reduced motion and the phone's window", async () => {
  const T = checks();
  /* ---------------------------------------------------------------------------------------------- 2. signals */
  {
    const moved = [];
    for (const place of PLACES) {
      const q = { plugged: true, bar: 4, beat: 12 };
      const a = draw(place, q),
        b = draw(place, { ...q, beat: 13.5 }),
        c = draw(place, { ...q, beat: 12 }, 5000);
      if (!same(a, b) || !same(a, c)) moved.push(place);
    }
    T.ok(
      !moved.length,
      `a quiet room holds still: with no signal, another beat or another moment changes no pixel${moved.length ? ' (moved: ' + moved.join(', ') + ')' : ''}`,
    );

    // each signal against a base, where it lands, and (where it's the only thing it drives) that nothing else moved
    const base = { plugged: true, bar: 4, beat: 12, heard: false };
    const lines = [],
      wrong = [];
    for (const place of PLACES) {
      const L = sc.LAYOUT[place],
        B = draw(place, base);
      const reelsBox = {
        metal: { x: 12, y: 118, w: 56, h: 22 },
        basement: { x: 4, y: 86, w: 30, h: 14 },
        bluesbar: { x: 222, y: 44, w: 30, h: 14 },
        kitchen: { x: 138, y: 58, w: 38, h: 30 },
      }[place];
      const cases = [
        [
          'your input',
          { live: { input: 0.9 } },
          place === 'kitchen' ? { x: 140, y: 60, w: 34, h: 22 } : grow(L.ampL),
          place === 'metal' ? null : [place === 'kitchen' ? { x: 140, y: 60, w: 34, h: 22 } : grow(L.ampL, 8)],
        ],
        place === 'kitchen'
          ? ['the tape rolling', [base, { ...base, rolling: true }], reelsBox, [reelsBox]]
          : [
              'the tape rolling a beat on',
              [
                { ...base, rolling: true },
                { ...base, rolling: true, beat: 13 },
              ],
              reelsBox,
              [reelsBox],
            ],
        ['the talkback lamp', { talk: true }, LEDGE_PARTS.talk, [grow(LEDGE_PARTS.talk, 4)]],
        ['the master', { live: { master: [0.9, 0.8] } }, LEDGE_PARTS.vu[0], LEDGE_PARTS.vu],
        [
          'the counter',
          { bar: 17 },
          LEDGE_PARTS.counter,
          [LEDGE_PARTS.counter, ...(place === 'kitchen' ? [reelsBox] : [])],
        ],
        ['the count', { count: 3 }, place === 'kitchen' ? reelsBox : L.kit, [place === 'kitchen' ? reelsBox : L.kit]],
      ];
      if (place !== 'kitchen') {
        cases.push(['the kick', { live: { kick: 1 } }, L.kit, null]);
        cases.push(['the crash', { live: { crash: 1 } }, L.kit, null]);
        cases.push(['the bass', { live: { bass: 0.9 } }, grow(L.bass), [grow(L.bass, 8)]]);
        cases.push([
          'the left amp while you play the right',
          { side: 'R', doubled: true, live: { L: 0.9 } },
          grow(L.ampL),
          null,
        ]);
      }
      if (place === 'metal' || place === 'basement')
        cases.push(['the dust cover off', { doubled: true }, L.ampR, [grow(L.ampR, 3)]]);
      if (place !== 'kitchen' && place !== 'bluesbar')
        cases.push([
          'the right amp with its own level',
          [
            { ...base, doubled: true },
            { ...base, doubled: true, live: { R: 0.9 } },
          ],
          grow(L.ampR),
          [grow(L.ampR, 8)],
        ]);
      if (place === 'bluesbar') {
        cases.push([
          'the neon on your first note',
          { heard: true },
          { x: 90, y: 0, w: 76, h: 50 },
          [{ x: 100, y: 0, w: 56, h: 50 }],
        ]);
        cases.push([
          'the neon on the snare',
          [
            { ...base, heard: true },
            { ...base, heard: true, live: { snare: 1 } },
          ],
          { x: 104, y: 14, w: 48, h: 14 },
          null,
        ]);
        cases.push([
          'LAST CALL on the ending',
          { ending: true },
          { x: 196, y: 6, w: 50, h: 28 },
          [{ x: 192, y: 0, w: 60, h: 40 }],
        ]);
      }
      if (place === 'basement') {
        cases.push(['the bulb on the kick', { live: { kick: 1 } }, { x: 76, y: 0, w: 60, h: 60 }, null]);
        cases.push([
          'the flyer with the title',
          { title: 'Void Weather' },
          { x: 36, y: 30, w: 30, h: 26 },
          [{ x: 36, y: 30, w: 30, h: 26 }],
        ]);
      }
      if (place === 'kitchen') {
        cases.push(['the lamp on the shaker', { live: { shaker: 1 } }, { x: 96, y: 0, w: 48, h: 40 }, null]);
        cases.push(['the cajón on its hits', { live: { cajon: 1 } }, L.kit, [L.kit]]);
        cases.push(['the bass invited', { invited: { bass: true } }, L.bass, [grow(L.bass, 4)]]);
        cases.push([
          'the strings invited',
          { invited: { strings: true } },
          { x: 8, y: 66, w: 26, h: 64 },
          [{ x: 8, y: 66, w: 26, h: 64 }],
        ]);
        cases.push([
          'the shaker invited',
          { invited: { shaker: true } },
          { x: 176, y: 74, w: 12, h: 12 },
          [{ x: 176, y: 74, w: 12, h: 12 }],
        ]);
      }
      let ok = 0;
      for (const [what, v, at, only] of cases) {
        const [va, vb] = Array.isArray(v) ? v : [base, { ...base, ...v }];
        const d = diff(Array.isArray(v) ? draw(place, va) : B, draw(place, vb));
        const lands = d.n > 0 && touches(d, at),
          stays = !only || within(d, only);
        if (lands && stays) ok++;
        else
          wrong.push(
            `${place}: ${what} ${!lands ? `doesn't move what it drives (${bbox(d)})` : `moves more than it drives (${bbox(d)})`}`,
          );
      }
      lines.push(`${place} ${ok}/${cases.length}`);
    }
    T.ok(
      !wrong.length,
      `each signal moves what it drives and nothing else: ${lines.join(', ')}${wrong.length ? '; ' + wrong.slice(0, 6).join('; ') : ''}`,
    );
    const cover = PLACES.slice(0, 2).map((p) => {
      const ls = sc.LAYOUT[p].ampR,
        a = draw(p, {}),
        b = draw(p, { cards: [{ takes: { L: ['c1'], R: ['c2'] }, band: [] }] }),
        c = draw(p, { cards: [{ takes: { L: ['c1'], R: [] }, band: [] }] });
      return touches(diff(a, b), ls) && same(a, c);
    });
    T.ok(
      cover.every(Boolean),
      `the second amp's dust cover comes off once a card has a right take, read from the room's cards (${PLACES.slice(0, 2).join(', ')})`,
    );
  }

  /* ---------------------------------------------------------------------------------------------- 3. reduced motion */
  {
    const still = [],
      lit = [],
      lamps = [],
      held = [];
    for (const place of PLACES) {
      const base = { reduced: true, plugged: true, rolling: true, bar: 6, beat: 20 };
      const a = draw(place, base),
        b = draw(place, {
          ...base,
          beat: 22.5,
          count: null,
          live: { kick: 1, snare: 1, hat: 1, crash: 1, tom: 1, shaker: 1, cajon: 1 },
        });
      if (!same(a, b)) still.push(`${place} (${bbox(diff(a, b))})`);
      const lv = { live: { input: 0.9, L: 0.8, R: 0.8, bass: 0.9, master: [0.9, 0.9] }, doubled: true };
      const c = draw(place, { ...base, doubled: true }),
        d = draw(place, { ...base, ...lv });
      const dd = diff(c, d),
        lights = sc.lightsOf(place);
      if (!within(dd, lights))
        lit.push(
          `${place} (${dd.px.filter(([x, y]) => !lights.some((r) => inBox(x, y, r))).length} px outside the lamps)`,
        );
      if (!dd.n) lamps.push(place);
      const e = draw(place, { ...base, reduced: false, doubled: true }),
        f = draw(place, { ...base, reduced: false, ...lv });
      if (place !== 'kitchen' && within(diff(e, f), lights)) held.push(place);
    }
    T.ok(
      !still.length,
      `reduced motion: hits and the beat change nothing (no pump, sway, swing, shake or turning reel)${still.length ? ': ' + still.join(', ') : ''}`,
    );
    T.ok(
      !lit.length && !lamps.length,
      `reduced motion: the lamps still light with their levels, and only the lamps, meters and counter change${lit.length ? ': ' + lit.join(', ') : ''}${lamps.length ? '; nothing lit in ' + lamps.join(', ') : ''}`,
    );
    T.ok(
      !held.length,
      `without reduced motion the same levels move the gear too (cones, needles; the kitchen has none), so the mode is holding something${held.length ? ': not in ' + held.join(', ') : ''}`,
    );
  }

  /* ---------------------------------------------------------------------------------------------- 6. the phone's window */
  {
    const bad = [];
    const fits = (wnd, b) => b.x >= wnd.x && b.x + b.w <= wnd.x + wnd.w && b.y >= wnd.y && b.y + b.h <= wnd.y + wnd.h;
    for (const place of PLACES.slice(0, 3)) {
      const L = sc.LAYOUT[place];
      const tries = [
        ['soundcheck', { step: 'soundcheck' }, [L.ampL]],
        ['the other side', { step: 'double' }, [L.ampL, L.ampR]],
        ['playing the right', { side: 'R' }, [L.ampR]],
        ['a feel', { step: 'feel' }, [L.kit]],
        ['the bass', { focus: 'bass' }, [L.bass]],
      ];
      for (const [what, v, boxes] of tries) {
        const w = px.windowFor({ place, reduced: true, ...v });
        const shape =
          w.w === 192 &&
          w.h === 108 &&
          [w.x, w.y].every(Number.isInteger) &&
          w.x >= 0 &&
          w.y >= 0 &&
          w.x + w.w <= px.W &&
          w.y + w.h <= px.H;
        if (!shape || !boxes.every((b) => fits(w, b))) bad.push(`${place} ${what}: ${JSON.stringify(w)}`);
      }
      const k = px.windowFor({ place, step: 'feel', reduced: true });
      if (k.y !== px.H - 108) bad.push(`${place}: the kit's window leaves the ledge out (y ${k.y})`);
    }
    for (const place of [null, 'nowhere', '__proto__', 'toString']) {
      try {
        const w = px.windowFor({ place, step: 'double', reduced: true });
        if (w.w !== 192 || w.h !== 108) bad.push(`${place}: ${JSON.stringify(w)}`);
        const c = pixelBuffer(168, 96);
        px.drawCrop(c, place, { w: 168, h: 96 });
      } catch (e) {
        bad.push(`${place} threw: ${e.message}`);
      }
    }
    const kw = px.windowFor({ place: 'kitchen', reduced: true }),
      K = sc.LAYOUT.kitchen;
    if (!(kw.w === 192 && kw.h === 72 && kw.y === 72 && fits(kw, K.kit))) bad.push(`kitchen: ${JSON.stringify(kw)}`);
    T.ok(
      !bad.length,
      `the phone's window is 192 x 108 (the kitchen's strip 192 x 72), whole pixels, framed on all of what the step is about: your amp and its lamps in the soundcheck, both amps for the other side, the kit for a feel (with the ledge), the bass; no place, or a place that isn't one, the whole room's middle${bad.length ? ': ' + bad.join('; ') : ''}`,
    );
    px.windowFor({ place: 'metal', step: 'soundcheck', now: 1000, reduced: false });
    const xs = [],
      ys = [];
    for (let t = 1000; t <= 1240; t += 20) {
      const w = px.windowFor({ place: 'metal', step: 'feel', now: t, reduced: false });
      xs.push(w.x);
      ys.push(w.y);
    }
    const from = px.windowFor({ place: 'metal', step: 'soundcheck', reduced: true }).x,
      to = px.windowFor({ place: 'metal', step: 'feel', reduced: true }).x;
    const mono = xs.every(
      (x, i) =>
        Number.isInteger(x) &&
        Number.isInteger(ys[i]) &&
        (i === 0 || ((to >= from ? x >= xs[i - 1] : x <= xs[i - 1]) && ys[i] >= ys[i - 1])),
    );
    T.ok(
      from !== to &&
        xs[0] === from &&
        xs.at(-1) === to &&
        xs[5] !== from &&
        xs[5] !== to &&
        mono &&
        xs.indexOf(to) <= 11,
      `the window pans in whole pixels over 200 ms from the amp to the kit (x ${xs.join(' ')}; y ${ys.join(' ')})`,
    );
    px.windowFor({ place: 'metal', step: 'soundcheck', now: 2000, reduced: false });
    const cut = px.windowFor({ place: 'metal', step: 'feel', now: 2010, reduced: true }).x,
      cut2 =
        (px.windowFor({ place: 'metal', step: 'soundcheck', now: 3000, reduced: false }),
        px.windowFor({ place: 'metal', step: 'feel' }).x);
    T.ok(
      cut === to && cut2 === to,
      `under reduced motion (or with no time) the window cuts instead of panning (x ${cut}, ${cut2})`,
    );
  }

  T.done();
});
