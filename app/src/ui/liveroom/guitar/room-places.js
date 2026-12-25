// The basement's, the blues bar's and the kitchen's pixels [ui; the guitar room] (docs/BRAND.md "The live room"; the old stage's scenes,
// ../pixels/scenes.js, whose colours and props these carry). Each is the club's frame (the riser, the tape machine, the
// door to the shop under NO STAIRWAY, a sign over the kit: ./room-pixels.js PIX) in another room. Same brushes, same
// rules: whole pixels, seeded, no red (red is the record light's), no people.
//
//   createPlaces(kit) -> { basement(g, view), bluesbar(g, view), latekitchen(g, view) }   kit: room-pixels.js's own constants and helpers
//       ({ PIX, X0, Y0, W, H, sign, signWidth, door, flyer, frame })

import { rect, px, disc, oval, line, alpha, glow, dither, rnd, text, textWidth } from '../pixels/paint.js';
import { crate } from '../pixels/gear.js';

const LAMP = '#ffc85a', LAMP_HI = '#ffe2a0', CREAM = '#e8e0cc', INK = '#16130f';

export function createPlaces({ PIX, X0, Y0, W, H, sign, signWidth, door, flyer, frame }) {
  const F = PIX.floorY, wide = W - 2 * X0;
  const pool = (g, x, top, k, a) => alpha(g, a, () => { for (let y = top; y < F + 10; y++) { const half = Math.round(4 + (y - top) * k); rect(g, x - half, y, half * 2, 1, LAMP); } });
  // the shop's door and its sign, and the shadows under the gear, as in every room
  function through(g, view) {
    door(g, PIX.door, view);
    const sw = signWidth('NO STAIRWAY') + 6, sx = Math.min(PIX.door.x + Math.floor((PIX.door.w - sw) / 2), W - 4 - sw);
    rect(g, sx, 43, sw, 10, CREAM); rect(g, sx, 52, sw, 1, '#9a917e');
    rect(g, sx + 4, 40, 1, 3, '#77736c'); rect(g, sx + sw - 5, 40, 1, 3, '#77736c');
    sign(g, 'NO STAIRWAY', sx + 3, 45, INK);
    alpha(g, 0.4, () => { rect(g, 14, 134, 126, 3, '#000000'); rect(g, 4, 198, 352, 3, '#000000'); });
  }

  /* ---------------------------------------------------------------------------------------------- the basement */
  function basement(g, view) {
    const R = rnd(23), T = PIX.tape;
    // cinder block, painted once, a long time ago
    rect(g, X0, Y0, wide, F - Y0, '#3a3d44');
    for (let y = Y0, row = 0; y < F; y += 9, row++) {
      rect(g, X0, y, wide, 1, '#2f3238');
      for (let x = X0 - (row % 2 ? 10 : 0); x < W - X0; x += 20) {
        rect(g, x, y, 1, 9, '#2f3238');
        const r = R();
        if (r < 0.28) rect(g, x + 1, y + 1, 19, 8, r < 0.14 ? '#40444b' : '#353840');
      }
    }
    // damp coming up from the floor
    for (let i = 0; i < 3; i++) alpha(g, 0.16, () => { for (let x = X0; x < W - X0; x += 6) { const hh = 5 + Math.floor(R() * 9); rect(g, x, F - hh, 6, hh, '#22262a'); } });
    // the joists of somebody's floor, a copper pipe along them and down the wall, a grey duct
    rect(g, X0, Y0, wide, 4 - Y0, '#241a13');
    for (let x = X0 + 6; x < W - X0; x += 30) { rect(g, x, Y0, 9, 9 - Y0, '#38281c'); rect(g, x, Y0, 1, 9 - Y0, '#4a3626'); rect(g, x, 8, 9, 1, '#1a120c'); }
    rect(g, X0, 10, 154 - X0, 2, '#9a6030'); rect(g, X0, 10, 154 - X0, 1, '#c98a50');
    for (const x of [30, 92, 142]) rect(g, x, 9, 2, 4, '#77736c');
    rect(g, 264, 4, W - X0 - 264, 9, '#565b61'); rect(g, 264, 4, W - X0 - 264, 1, '#7a8086'); for (let x = 284; x < W - X0; x += 26) rect(g, x, 4, 1, 9, '#44494f');
    // the high window, the street's light in it
    rect(g, 16, 18, 42, 18, '#23262b'); rect(g, 18, 20, 38, 14, '#1d2b44');
    alpha(g, 0.55, () => dither(g, 18, 20, 38, 14, '#3a5578', 4));
    rect(g, 36, 20, 1, 14, '#23262b'); rect(g, 14, 36, 46, 2, '#4c5058');
    for (const [x, hh] of [[21, 5], [23, 8], [25, 4], [44, 7], [47, 4], [50, 6]]) rect(g, x, 34 - hh, 1, hh, '#14202c');
    // gig posters, photocopied on whatever paper there was
    const paper = [[202, 36, 20, 27, '#d9c94a', ['LOUD', 'FAST', 'FREE']], [226, 40, 26, 20, '#5f9ec4', ['THREE', 'CHORDS']], [116, 24, 18, 20, '#8fbf7a', ['ALL', 'AGES']]];
    for (const [x, y, w, hh, c, ls] of paper) { flyer(g, x, y, w, hh, c, ls, INK); }
    // the water heater, the pilot blue
    const hx = 259;
    rect(g, hx + 5, 13, 3, 47, '#9a6030'); rect(g, hx + 5, 13, 1, 47, '#c98a50');
    rect(g, hx, 58, 17, F - 58, '#8a9096'); rect(g, hx, 58, 17, 2, '#b8bdc2'); rect(g, hx + 2, 60, 2, F - 62, '#a4aab0'); rect(g, hx + 15, 60, 2, F - 60, '#6e747a');
    // the bedsheet over the kit, the name in house paint
    const B = PIX.banner;
    line(g, B.x - 6, 9, B.x, B.y, '#c9b98a'); line(g, B.x + B.w + 5, 9, B.x + B.w - 1, B.y, '#c9b98a');
    rect(g, B.x, B.y, B.w, B.h + 2, '#cfc8b4'); dither(g, B.x, B.y, B.w, B.h + 2, '#c4bca6', 4);
    for (let i = 0; i < B.w; i += 9) rect(g, B.x + i, B.y + B.h + 2, 5, 1, '#cfc8b4');
    for (const i of [17, 41, 66]) rect(g, B.x + i, B.y, 1, B.h + 2, '#b4ac96');
    const word = 'SUMP PUMP', tw = signWidth(word, 2, 1), bx = B.x + Math.floor((B.w - tw) / 2);
    sign(g, word, bx, B.y + 3, '#22385e', 2, 1);
    for (const [i, d] of [[9, 3], [38, 2], [70, 4]]) rect(g, bx + i, B.y + 13, 1, d, '#22385e');
    // the slab, a crack or two, the drain, and the rug that came down with somebody
    rect(g, X0, F, wide, H - F - Y0, '#2d3035');
    for (let x = X0; x < W - X0; x += 7) if (R() < 0.6) rect(g, x, F + 3 + Math.floor(R() * (H - F - Y0 - 6)), 4 + Math.floor(R() * 8), 1, '#26292d');
    line(g, 196, 166, 236, 178, '#1f2226'); line(g, 236, 178, 262, 174, '#1f2226');
    oval(g, 248, 154, 7, 2, '#1a1c1f'); for (let x = 243; x < 254; x += 2) px(g, x, 154, '#4c5058');
    const rug = { x: 4, y: F + 4, w: 140, h: 17 };
    rect(g, rug.x, rug.y, rug.w, rug.h, '#4e3f5e'); rect(g, rug.x + 2, rug.y + 2, rug.w - 4, rug.h - 4, '#3a4a6a');
    for (let i = rug.x + 5; i < rug.x + rug.w - 5; i += 8) { rect(g, i, rug.y + 5, 4, 1, '#c9a24a'); rect(g, i + 2, rug.y + 11, 4, 1, '#c9a24a'); }
    // the riser: two pallets with a board on them
    const Rz = PIX.riser;
    rect(g, Rz.x - 2, Rz.y - 2, Rz.w + 4, 3, '#8a6a48'); rect(g, Rz.x - 2, Rz.y - 2, Rz.w + 4, 1, '#a8845c');
    rect(g, Rz.x, Rz.y + 1, Rz.w, Rz.h, '#1c1712');
    for (let y = Rz.y + 2; y < Rz.y + Rz.h - 3; y += 7) { rect(g, Rz.x, y, Rz.w, 5, '#4e3a28'); rect(g, Rz.x, y, Rz.w, 1, '#644c36'); }
    for (const x of [0, 45, 67, 92, Rz.w - 5]) rect(g, Rz.x + x, Rz.y + 1, 5, Rz.h, '#3e2d1e');
    rect(g, Rz.x, Rz.y + Rz.h, Rz.w, 1, '#0e0c10');
    // the tape machine on the washing machine
    rect(g, T.x - 2, 104, T.w + 4, 35, '#a8aca8'); rect(g, T.x - 2, 104, T.w + 4, 1, '#d0d4d0'); rect(g, T.x + T.w + 1, 105, 1, 34, '#7a7e7a');
    rect(g, T.x, 107, T.w, 5, '#8a8e8a'); disc(g, T.x + 4, 109, 1, '#3a3d44'); disc(g, T.x + 9, 109, 1, '#3a3d44'); rect(g, T.x + 18, 108, 10, 2, '#5a5e5a');
    disc(g, T.x + 16, 125, 10, '#7a7e7a'); disc(g, T.x + 16, 125, 8, '#23303a'); alpha(g, 0.5, () => disc(g, T.x + 13, 122, 3, '#5a7a8a'));
    // the bare bulbs
    const bulbs = [150, 292];
    for (const x of bulbs) pool(g, x, 28, 0.55, 0.06);
    for (const x of bulbs) { rect(g, x, 8, 1, 14, '#14110e'); rect(g, x - 1, 22, 3, 2, '#77736c'); disc(g, x, 26, 2, '#fff1c2'); glow(g, x, 26, 9, LAMP, 0.35); }
    alpha(g, 0.12, () => { for (const x of bulbs) oval(g, x, F + 14, 44, 8, LAMP); });
    // a wide window: the stairs up to the house, the paint cans
    for (let i = 0; i < 9; i++) { rect(g, X0 + 4, F - 10 - i * 14, 46 - i * 4, 3, '#5a4532'); rect(g, X0 + 4, F - 7 - i * 14, 46 - i * 4, 1, '#2c2119'); }
    crate(g, 368, F - 14, 26, 14, '#2a5f9e');
    rect(g, 372, F - 25, 9, 11, '#9aa0a6'); rect(g, 372, F - 21, 9, 4, '#8fbf7a'); rect(g, 383, F - 23, 8, 9, '#9aa0a6'); rect(g, 383, F - 20, 8, 3, '#d9c94a');
    flyer(g, 368, 40, 24, 28, '#d9c94a', ['MIND', 'YOUR', 'HEAD'], INK);
    through(g, view);
  }

  /* ---------------------------------------------------------------------------------------------- the blues bar */
  function bluesbar(g, view) {
    const R = rnd(31), T = PIX.tape, rail = 88;
    // panelling to the ceiling, a rail, the wainscot
    rect(g, X0, Y0, wide, F - Y0, '#4a2f1f');
    for (let x = X0, i = 0; x < W - X0; x += 10, i++) {
      if (i % 2) rect(g, x, Y0, 10, F - Y0, '#513523');
      rect(g, x, Y0, 1, F - Y0, '#332015');
      if (R() < 0.6) rect(g, x + 3 + Math.floor(R() * 4), 14 + Math.floor(R() * 60), 1, 8 + Math.floor(R() * 14), '#432a1b');
    }
    rect(g, X0, rail, wide, F - rail, '#382316');
    for (let x = X0; x < W - X0; x += 30) { rect(g, x + 3, rail + 6, 24, F - rail - 12, '#3f281a'); rect(g, x + 3, rail + 6, 24, 1, '#2a1a10'); rect(g, x + 3, F - 7, 24, 1, '#553826'); }
    rect(g, X0, rail - 2, wide, 4, '#6b4a2b'); rect(g, X0, rail - 2, wide, 1, '#8c6640');
    // pictures of nobody: a river, a road, a moon
    const picture = (x, y, w, hh, sky, land) => {
      rect(g, x - 2, y - 2, w + 4, hh + 4, '#24160d'); rect(g, x - 2, y - 2, w + 4, 1, '#c9a24a');
      rect(g, x, y, w, hh, sky); rect(g, x, y + hh - 7, w, 7, land); disc(g, x + w - 7, y + 6, 2, '#e9dfc4');
      line(g, x + 5, y + hh - 1, x + Math.floor(w / 2), y + hh - 7, '#8c7a5a');
    };
    picture(20, 26, 30, 21, '#2c3c4a', '#3a3a26'); picture(64, 22, 20, 26, '#3a3450', '#2a2c24'); picture(100, 28, 26, 18, '#4a4a3a', '#2a3426');
    // the neon over the kit: BLUES, its tube and its glow on the boards
    const B = PIX.banner, word = 'BLUES', k = 2, tw = textWidth(word, k), nx = B.x + Math.floor((B.w - tw) / 2);
    alpha(g, 0.9, () => rect(g, B.x + 12, B.y, B.w - 24, B.h, '#1e120b'));
    rect(g, B.x + 12, B.y, B.w - 24, 1, '#3a2416'); rect(g, B.x + 20, B.y - 14, 1, 14, '#1a100a'); rect(g, B.x + B.w - 21, B.y - 14, 1, 14, '#1a100a');
    glow(g, B.x + Math.floor(B.w / 2), B.y + 7, 34, '#6a7cff', 0.2);
    text(g, word, nx, B.y + 3, '#b4c0ff', k);
    alpha(g, 0.7, () => { rect(g, B.x + 15, B.y + 3, 4, 1, '#7f8cff'); rect(g, B.x + 15, B.y + 11, 4, 1, '#7f8cff'); rect(g, B.x + B.w - 19, B.y + 3, 4, 1, '#7f8cff'); rect(g, B.x + B.w - 19, B.y + 11, 4, 1, '#7f8cff'); });
    // the back bar behind the tape machine: a mirror, two shelves, the bottles
    rect(g, 256, 16, 44, 46, '#24160d'); rect(g, 258, 18, 40, 42, '#3a3a34'); alpha(g, 0.35, () => dither(g, 258, 18, 40, 42, '#5a5a48', 4));
    const C = ['#3a5a3a', '#8a6a2a', '#3a4a5a', '#c9a66b', '#5a4a6a'];
    for (const [sy, n] of [[37, 6], [58, 6]]) {
      for (let i = 0; i < n; i++) { const bx = 260 + i * 6, bh = 8 + Math.floor(R() * 6), c = C[Math.floor(R() * C.length)]; rect(g, bx, sy - bh, 4, bh, c); rect(g, bx + 1, sy - bh - 3, 2, 3, c); px(g, bx, sy - bh + 2, CREAM); rect(g, bx + 1, sy - 5, 2, 3, '#e9dfc4'); }
      rect(g, 256, sy, 44, 2, '#6b4a2b'); rect(g, 256, sy, 44, 1, '#9a7148');
    }
    // the floor: worn planks, a round rug where the riser's front meets it
    rect(g, X0, F, wide, H - F - Y0, '#33211a');
    for (let y = F, i = 0; y < H - Y0; y += 6, i++) {
      rect(g, X0, y, wide, 1, '#241611');
      for (let x = X0 + ((i * 23) % 44); x < W - X0; x += 44) { rect(g, x, y + 1, 1, 5, '#241611'); if (R() < 0.3) rect(g, x + 8, y + 3, 18, 1, '#3e2a20'); }
    }
    oval(g, 76, F + 13, 72, 8, '#2a3426'); oval(g, 76, F + 13, 68, 6, '#3c4a32'); oval(g, 76, F + 13, 56, 4, '#46563a');
    // the riser: a low stage with a brass edge
    const Rz = PIX.riser;
    rect(g, Rz.x - 2, Rz.y - 2, Rz.w + 4, 3, '#8a6a30'); rect(g, Rz.x - 2, Rz.y - 2, Rz.w + 4, 1, '#c9a24a');
    rect(g, Rz.x, Rz.y + 1, Rz.w, Rz.h, '#2a1a12');
    for (let x = Rz.x; x < Rz.x + Rz.w; x += 8) rect(g, x, Rz.y + 1, 1, Rz.h, '#1e120c');
    rect(g, Rz.x, Rz.y + Rz.h, Rz.w, 1, '#0e0c10');
    // the end of the bar, the tape machine on it, a glass beside it
    rect(g, T.x - 4, 108, T.w + 8, 31, '#3e2717'); rect(g, T.x - 6, 104, T.w + 12, 4, '#7a5234'); rect(g, T.x - 6, 104, T.w + 12, 1, '#a87c50');
    for (let x = T.x - 1; x < T.x + T.w + 2; x += 11) { rect(g, x, 112, 8, 22, '#33200f'); rect(g, x, 112, 8, 1, '#553826'); }
    rect(g, T.x - 4, 136, T.w + 8, 1, '#c9a24a');
    // string lights along the ceiling
    for (let x = X0 + 4; x < W - X0; x += 13) {
      const y = 5 + Math.round(4 * Math.abs(Math.sin((x / 78) * Math.PI)));
      line(g, x, y, x + 13, 5 + Math.round(4 * Math.abs(Math.sin(((x + 13) / 78) * Math.PI))), '#1a100a');
      rect(g, x, y + 1, 1, 1, '#1a100a'); disc(g, x, y + 3, 1, LAMP_HI); glow(g, x, y + 3, 5, LAMP, 0.18);
    }
    for (const x of [72, 208, 300]) pool(g, x, 12, 0.42, 0.045);
    alpha(g, 0.14, () => { for (const x of [72, 208, 300]) oval(g, x, F + 14, 40, 7, LAMP); });
    // a wide window: a jukebox one side, a stool and tonight's board the other
    rect(g, -40, F - 52, 30, 52, '#5a3a26'); oval(g, -25, F - 52, 15, 8, '#5a3a26'); oval(g, -25, F - 50, 11, 6, '#c9a24a'); rect(g, -36, F - 46, 22, 12, '#1e120b'); rect(g, -34, F - 44, 18, 2, '#c9a24a'); rect(g, -34, F - 40, 18, 2, '#7f8cff'); for (let x = -36; x < -14; x += 3) rect(g, x, F - 28, 1, 22, '#c9a66b');
    frame(g, 367, 34, 28, 36, '#1c2420');
    ['TONITE', '12', 'BARS'].forEach((l, i) => text(g, l, 367 + Math.floor((28 - textWidth(l)) / 2), 40 + i * 9, '#d8d2c0'));
    oval(g, 380, F - 26, 9, 2, '#7a5234'); line(g, 374, F - 24, 371, F, '#4a321c'); line(g, 386, F - 24, 389, F, '#4a321c');
    through(g, view);
  }

  /* ---------------------------------------------------------------------------------------------- the kitchen */
  // after midnight: the lamp over the counter, the window, everything else off
  function latekitchen(g, view) {
    const R = rnd(41), T = PIX.tape, top = 92;
    rect(g, X0, Y0, wide, F - Y0, '#26383a');
    // square tiles over the counter, a few that caught the light
    for (let y = 56; y < top; y += 9) for (let x = X0; x < W - X0; x += 9) { const v = R(); rect(g, x, y, 8, 8, v < 0.12 ? '#4c6a66' : v < 0.5 ? '#3f5a58' : '#3a5452'); }
    rect(g, X0, 54, wide, 2, '#4c6a66');
    // the window: the house over the road, one light on
    rect(g, 18, 12, 64, 38, '#d8cfb8'); rect(g, 20, 14, 60, 34, '#141d33'); alpha(g, 0.5, () => dither(g, 20, 14, 60, 34, '#1e2b4a', 4));
    disc(g, 68, 21, 3, '#e8e0cc'); disc(g, 66, 20, 3, '#141d33');
    rect(g, 24, 32, 30, 16, '#0d1424'); for (let i = 0; i < 9; i++) rect(g, 24 + i * 2, 32 - Math.min(i, 8), 30 - i * 4 > 0 ? 30 - i * 4 : 1, 1, '#0d1424');
    rect(g, 40, 37, 5, 5, LAMP); rect(g, 49, 14, 2, 34, '#d8cfb8'); rect(g, 16, 50, 68, 2, '#efe6cf');
    // the cupboards, shut
    for (let x = 96; x < 150; x += 27) { rect(g, x, 10, 26, 38, '#5a6f5a'); rect(g, x + 2, 12, 22, 34, '#647c64'); rect(g, x + 20, 38, 2, 5, '#c9a24a'); }
    // the counter and the cupboards under it
    rect(g, X0, top, wide, 4, '#a87c50'); rect(g, X0, top, wide, 1, '#c99a68'); rect(g, X0, top + 4, wide, F - top - 4, '#4e624e');
    for (let x = X0 + 2; x < W - X0; x += 30) { rect(g, x + 2, top + 8, 25, F - top - 13, '#5a6f5a'); rect(g, x + 22, top + 12, 2, 5, '#c9a24a'); }
    // the shelf over the kit: mugs, a kettle, a plant; the clock at ten to one
    const B = PIX.banner;
    rect(g, B.x, 36, B.w, 2, '#a87c50'); rect(g, B.x, 36, B.w, 1, '#c99a68');
    for (const [i, c] of [[6, '#e8e0cc'], [17, '#5f8ea8'], [28, '#d9b24a'], [62, '#e8e0cc'], [73, '#8fae7a']]) { rect(g, B.x + i, 29, 7, 7, c); rect(g, B.x + i + 7, 31, 2, 3, c); }
    rect(g, B.x + 42, 27, 12, 9, '#9aa0a6'); rect(g, B.x + 42, 27, 12, 1, '#c8ced4'); rect(g, B.x + 46, 24, 4, 2, '#16130f'); rect(g, B.x + 54, 29, 3, 2, '#9aa0a6');
    disc(g, 240, 15, 8, '#16130f'); disc(g, 240, 15, 7, '#efe6cf'); line(g, 240, 15, 242, 11, INK); line(g, 240, 15, 235, 13, INK);
    // the fridge, its magnets and a list
    const fx = 257;
    rect(g, fx, 44, 20, F - 44, '#c8ccc0'); rect(g, fx, 44, 20, 1, '#e8ece0'); rect(g, fx, 70, 20, 1, '#8a8e84'); rect(g, fx + 2, 60, 1, 7, '#77736c'); rect(g, fx + 2, 74, 1, 12, '#77736c');
    rect(g, fx + 7, 50, 8, 10, '#efe6cf'); for (const y of [52, 54, 56]) rect(g, fx + 8, y, 5, 1, '#8a8478'); px(g, fx + 10, 49, '#5f8ea8'); px(g, fx + 16, 64, '#d9b24a');
    // the floor: checked lino
    rect(g, X0, F, wide, H - F - Y0, '#2e3230');
    for (let y = F, r = 0; y < H - Y0; y += 7, r++) for (let x = X0 + (r % 2) * 14; x < W - X0; x += 28) rect(g, x, y, 14, 7, '#3a403c');
    // the riser: a rag rug on the boards
    const Rz = PIX.riser;
    rect(g, Rz.x - 2, Rz.y - 2, Rz.w + 4, 3, '#b08a5a'); rect(g, Rz.x, Rz.y + 1, Rz.w, Rz.h, '#2a2620');
    for (let x = Rz.x, i = 0; x < Rz.x + Rz.w; x += 6, i++) rect(g, x, Rz.y + 1, 5, Rz.h - 1, ['#4a5a6a', '#6a5a3a', '#4e624e'][i % 3]);
    rect(g, Rz.x, Rz.y + Rz.h, Rz.w, 1, '#0e0c10');
    // the tape machine on the cooker
    rect(g, T.x - 2, 104, T.w + 4, 35, '#d8d2c0'); rect(g, T.x - 2, 104, T.w + 4, 1, '#f0ead8'); for (let i = 0; i < 4; i++) disc(g, T.x + 4 + i * 8, 109, 1, '#3a3d44');
    rect(g, T.x + 1, 114, T.w - 2, 18, '#8a8478'); rect(g, T.x + 3, 116, T.w - 6, 13, '#1e1a16'); rect(g, T.x + 2, 113, T.w - 4, 1, '#77736c');
    // two lamps on their flexes, low
    const lamps = [89, 209];
    for (const x of lamps) pool(g, x, 12, 0.5, 0.06);
    for (const x of lamps) { rect(g, x, Y0, 1, 4 - Y0, '#16130f'); rect(g, x - 5, 4, 11, 3, '#c9803a'); rect(g, x - 7, 7, 15, 2, '#d9944a'); rect(g, x - 3, 9, 7, 1, LAMP_HI); glow(g, x, 10, 9, LAMP, 0.3); }
    alpha(g, 0.12, () => { for (const x of lamps) oval(g, x, F + 14, 44, 8, LAMP); });
    // a wide window: a chair with a coat on it, a calendar
    rect(g, -36, F - 40, 3, 40, '#8a6a48'); rect(g, -36, F - 20, 22, 3, '#a8845c'); rect(g, -17, F - 18, 3, 18, '#8a6a48'); rect(g, -39, F - 42, 9, 26, '#4a5a6a');
    flyer(g, 368, 36, 24, 32, CREAM, ['BINS', 'THU'], INK);
    through(g, view);
  }
  return { basement, bluesbar, latekitchen };
}
