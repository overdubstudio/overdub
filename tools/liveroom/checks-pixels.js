// The live room's checks: the rooms in pixels [stream E] (docs/research/LIVE-ROOM-MODE.md §3.1, §3.13, §3.18, §3.19,
// §11.6). No checks of its own: the Node canvas the unit tests draw the scenes into (test/unit/liveroom-scenes.test.js,
// liveroom-pixels.test.js, guitar-stage.test.js).
//
//   pixelBuffer(w, h) -> a canvas and its 2D context    toPNG(buf, scale) -> a PNG of it, to look at
//   isRed(r, g, b) -> the definition the no-red checks hold
import zlib from 'node:zlib';


/* ------------------------------------------------------------------------------------------------ the Node canvas */
// A 2D context with only what the scenes may use: fillStyle ('#rrggbb'), globalAlpha and fillRect at whole pixels,
// blended source-over the way Chromium's canvas does it (an 8-bit alpha, rounded). Anything else it's asked for is
// counted in bad (and a call to it does nothing), so a check can say what a scene used that it mustn't.
export function pixelBuffer(w, h) {
  const data = new Uint8ClampedArray(w * h * 4), bad = new Map();
  const flag = (what) => bad.set(what, (bad.get(what) || 0) + 1);
  let fill = [0, 0, 0], style = '#000000', ga = 1, calls = 0;
  const state = {
    width: w, height: h, data, bad,
    get calls() { return calls; },
    get fillStyle() { return style; },
    set fillStyle(c) {
      const m = /^#([0-9a-f]{6})$/i.exec(String(c));
      if (!m) { flag(`fillStyle ${c}`); return; }
      const n = parseInt(m[1], 16);
      fill = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; style = '#' + m[1].toLowerCase();
    },
    get globalAlpha() { return ga; },
    set globalAlpha(a) { if (typeof a === 'number' && a >= 0 && a <= 1) ga = a; else flag(`globalAlpha ${a}`); },
    fillRect(x, y, rw, rh) {
      calls++;
      if (![x, y, rw, rh].every(Number.isInteger)) flag('fillRect off the pixel grid');
      let x0 = Math.round(rw < 0 ? x + rw : x), y0 = Math.round(rh < 0 ? y + rh : y), x1 = x0 + Math.round(Math.abs(rw)), y1 = y0 + Math.round(Math.abs(rh));
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
      const A = Math.round(ga * 255);
      if (A <= 0) return;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 4;
        if (A >= 255) { data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = 255; continue; }
        const da = data[i + 3];
        if (da === 255) { for (let k = 0; k < 3; k++) data[i + k] = Math.round((fill[k] * A) / 255) + Math.round((data[i + k] * (255 - A)) / 255); continue; }
        const oa = A + (da * (255 - A)) / 255;
        for (let k = 0; k < 3; k++) data[i + k] = Math.round(((fill[k] * A) / 255 + ((data[i + k] * da) / 255) * ((255 - A) / 255)) * (255 / oa));
        data[i + 3] = Math.round(oa);
      }
    },
  };
  return new Proxy(state, {
    get(t, k) { if (k in t) return t[k]; if (typeof k === 'string') flag(k); return () => {}; },
    set(t, k, v) { if (k in t) { t[k] = v; return true; } flag(`${String(k)} =`); return true; },
  });
}

// a buffer as a PNG, each pixel scale x scale (for looking at, in tools/.out/liveroom)
export function toPNG(buf, scale = 1) {
  const w = buf.width * scale, h = buf.height * scale, raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = ((Math.floor(y / scale) * buf.width + Math.floor(x / scale)) * 4), d = y * (w * 4 + 1) + 1 + x * 4;
      raw[d] = buf.data[s]; raw[d + 1] = buf.data[s + 1]; raw[d + 2] = buf.data[s + 2]; raw[d + 3] = buf.data[s + 3];
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type), body]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([len, tb, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Red, as the record light is: a hue within 15 degrees of red, with chroma (the strongest channel over the weakest) of
// 64 or more and a saturation of 0.4 or more. Amber and ochre are further round the wheel; a brown, a dark wine or a
// pale pink has too little colour to read as one.
export function isRed(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
  if (c < 64 || c / max < 0.4 || max !== r) return false;
  const hue = (60 * (g - b)) / c; // -60..60 around red
  return Math.abs(hue) <= 15;
}
