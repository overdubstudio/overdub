// What the phone checks measure with, in the page and under a finger: tools/phone-test.js (Chromium) and the iPhone's
// pass in tools/compat-test.js (WebKit) hold the studio to the same sizes. It opens nothing; each function takes a page.

// Every control in `want` that falls short, in words (an empty list is a pass). want: [selector, px, how?]
//   the first visible match is whole on screen, and a finger on its middle lands on it (nothing drawn over it);
//   every visible match is at least px each way (or by reach: a finger px/2 over and under its middle still lands on it).
//   how: { reach: true }  held to reach, not to its drawn size     { into: true }  scrolled into view first
//        { w: px }        a width of its own                       { all: true }   every match whole on screen
//        { size: true }   only its size: where it is is another check's (a lane half under the sheet, a page not shown)
export const short = (page, want) => page.evaluate((want) => want.flatMap(([sel, min, how = {}]) => {
  const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  if (!els.length) return [`${sel} is missing`];
  const out = [], name = (e) => `${sel} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 18)}"`;
  const lands = (e, x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
  els.forEach((e, i) => {
    if (how.into) e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = e.getBoundingClientRect(), x = r.left + (how.reach ? Math.min(r.width / 2, 20) : r.width / 2), y = r.top + r.height / 2;
    if (how.reach) { if (!lands(e, x, y - min / 2 + 1) || !lands(e, x, y + min / 2 - 1)) out.push(`${name(e)} drawn ${Math.round(r.height)} px, short of ${min} to the touch`); }
    else if (r.height < min - 0.5 || r.width < (how.w ?? min) - 0.5) out.push(`${name(e)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}, wants ${how.w ?? min}x${min}`);
    if (how.size || (i && !how.all)) return;
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push(`${name(e)} off screen (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
    else if (!lands(e, x, y)) { const t = document.elementFromPoint(x, y); out.push(`${name(e)} is under ${t ? t.tagName.toLowerCase() + '.' + String(t.className?.baseVal ?? t.className).split(' ')[0] : 'nothing'}`); }
  });
  return out;
}), want);

// The page scrolls sideways, or text a person would read inside `scope` is under 12 px. (Device faces, .ewf, are drawn
// gear and keep their printed sizes; text behind a sheet isn't being read.)
export const floor = (page, scope) => page.evaluate((scope) => {
  const out = new Set(), wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (wide > innerWidth || scrollX) out.add(`the page scrolls sideways (${wide} px in ${innerWidth})`);
  const root = document.querySelector(scope);
  if (!root) return [`${scope} is missing`];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el || el.closest('.ewf, .sr-only, .ew-announce, [hidden], [aria-hidden="true"], svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= innerWidth || r.bottom <= 0 || r.top >= innerHeight) continue;
    const cs = getComputedStyle(el), px = parseFloat(cs.fontSize);
    if (px >= 11.95 || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const top = document.elementFromPoint(Math.min(Math.max(r.left + Math.min(r.width, 20) / 2, 1), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1));
    if (top && !el.contains(top) && !top.contains(el) && !root.contains(top)) continue;
    out.add(`${px} px text in ${scope}: ${el.className || el.tagName} "${n.textContent.trim().slice(0, 18)}"`);
  }
  return [...out].slice(0, 6);
}, scope);

// The top bar: its keys a thumb's size and on screen, the title whole at `title` px or more, the panes in words, nothing
// over anything else
export const TOP_KEYS = [['.tp-play', 40], ['.sm-btn', 40], ['.tp-kill', 40], ['.ew-t-panelLeft', 40], ['.ew-t-panelRight', 40]];
export async function topBar(page, { title = 15, keys = TOP_KEYS } = {}) {
  const bar = await page.evaluate((title) => {
    const out = [], t = document.querySelector('.tp-title'), r = t?.getBoundingClientRect(), px = t ? parseFloat(getComputedStyle(t).fontSize) : 0;
    if (!r?.width || r.left < 0 || r.right > innerWidth || t.scrollWidth > t.clientWidth + 1 || px < title) out.push(`the title "${t?.textContent}" isn't whole at ${title} px (${px} px, ${t?.scrollWidth} in ${t?.clientWidth})`);
    const words = ['.ew-t-panelLeft', '.ew-t-panelRight'].map((s) => document.querySelector(s)?.innerText.trim()).join();
    if (words !== 'Browser,Agent') out.push(`the panes' keys say "${words}"`);
    const seen = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const items = [...document.querySelectorAll('.ew-brand, .tp-title, .tp-row button, .ew-region-top .sm-btn, .ew-toggles > button')].filter(seen).map((el) => [el, el.getBoundingClientRect()]);
    for (const [i, [a, x]] of items.entries()) for (const [b, y] of items.slice(i + 1)) if (!a.contains(b) && !b.contains(a) && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) out.push(`${a.className} is over ${b.className}`);
    return out;
  }, title);
  return [...bar, ...await short(page, keys), ...await floor(page, '.ew-top')];
}

// The song keeps a band in view over the bottom sheet: the ruler and the top of the lanes
export const band = (page) => page.evaluate(() => {
  const c = document.querySelector('.ew-region-center').getBoundingClientRect(), lw = document.querySelector('.ar-lanewrap').getBoundingClientRect(), s = document.querySelector('.ew-split-v').getBoundingClientRect();
  return { center: Math.round(Math.min(c.bottom, s.top) - c.top), lanes: Math.round(Math.min(lw.bottom, s.top) - lw.top), sheet: Math.round(s.top) };
});

// One finger, real touch points (Chromium's DevTools protocol): down at the first point, held `hold` ms, along the rest
// 16 ms apart, and up. Resolves once what it threw has stopped moving.
export async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1], radiusX: 4, radiusY: 4, force: 1, id: 1 }] : [] });
  const still = () => page.evaluate(async () => {
    const at = () => [...document.querySelectorAll('.ar-scroll, .pr-scroll, .rk-board, .mx, .pw-body, .ew-region-bottom, .ew-region-right')].map((e) => { const r = e.getBoundingClientRect(); return `${e.scrollLeft},${e.scrollTop},${r.top}`; }).join();
    for (let was = '', same = 0, i = 0; same < 3 && i < 120; i++) { await new Promise((r) => requestAnimationFrame(r)); const now = at(); same = now === was ? same + 1 : 0; was = now; }
  });
  async function finger(pts, hold = 0) {
    // (a swipe's first move is on its way before the touch is answered: on a busy machine the answer can take longer than
    // the hold that would pick a control up)
    const on = send('touchStart', pts[0]);
    if (hold) { await on; await wait(hold); }
    for (const p of pts.slice(1)) { await send('touchMove', p); await wait(16); }
    await on; await send('touchEnd'); await still();
  }
  const drag = (x0, y0, x1, y1, { hold = 0, n = 12 } = {}) => finger(Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]), hold);
  // down and up in two halves, for what is read while a finger is down
  const down = (x, y) => send('touchStart', [x, y]), up = async () => { await send('touchEnd'); await still(); };
  return { finger, drag, down, up, still };
}
