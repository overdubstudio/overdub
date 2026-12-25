// The same bar, not the same bar [core]: a groove keeps its first half, which is what people recognise it by, and turns
// its second half over so that nothing comes round unchanged. Rows are the ones styles.js explains.
const cut = (row, i, ch) => row.slice(0, i) + ch + row.slice(i + 1);
const free = (row, i) => row[i] === '.' || row[i] === '-';
function clean(row) { let on = false, o = ''; for (const c of row) { if (c === '-' && !on) o += '.'; else o += c; if (c !== '-') on = c !== '.' && c !== 'g'; } return o; }   // (a hold with nothing to hold is a rest)

const SWAP = { 5: ['7', '8', '3', 'R'], 7: ['5', '6', '8'], 8: ['5', '7', 'R'], 3: ['5', 'R'], 6: ['5', '7'], R: ['8', '5', 'R'], A: ['A', '5', '7'] };
// one bar of a bass line with its tail changed
export function bassTail(row, R, wild = 0.5) {
  const n = row.length, half = n / 2, step = n === 12 ? 1 : 2; let s = row; const hits = () => [...s].map((c, i) => i).filter((i) => i >= half && !free(s, i));
  const moves = [
    () => { const h = hits(); if (!h.length) return; const i = h[Math.floor(R() * h.length)], o = SWAP[s[i]]; if (o) s = cut(s, i, o[Math.floor(R() * o.length)]); },
    () => { const o = []; for (let i = half + step; i < n; i += step) if (free(s, i)) o.push(i); if (o.length) s = cut(s, o[Math.floor(R() * o.length)], ['5', '8', '7', 'R', 'g'][Math.floor(R() * 5)]); },
    () => { const h = hits().filter((i) => i > half); if (h.length > 1 || (h.length && R() < 0.5)) s = cut(s, h[Math.floor(R() * h.length)], '-'); },
    () => { const h = hits().filter((i) => i > half && i + 1 < n); if (h.length) { const i = h[h.length - 1], j = i + (R() < 0.5 ? -step : step); if (j > half && j < n && free(s, j)) { const c = s[i]; s = cut(cut(s, i, s[i - 1] === '.' ? '.' : '-'), j, c); } } },
  ];
  const k = 1 + (R() < wild ? 1 : 0); for (let i = 0; i < k; i++) moves[Math.floor(R() * moves.length)](); return clean(s);
}
// one bar of comping with a hit moved, dropped or added after the middle; `keep`: only soften or drop (a skank is a skank)
export function compTail(row, R, keep = false) {
  const n = row.length, half = n / 2, h = [...row].map((c, i) => i).filter((i) => i >= half && !free(row, i)), r = R(); let s = row;
  if (keep) { const i = n - (n === 12 ? 1 : 2); return h.length && r < 0.45 ? cut(s, h[h.length - 1], '.') : free(s, i) ? cut(s, i, 'o') : clean(cut(s, i, '.')); }
  if (h.length && r < 0.35) { const i = h[Math.floor(R() * h.length)], j = i + (n === 12 ? [-1, 1, 3] : [-2, 2, 2])[Math.floor(R() * 3)]; if (j >= half && j < n && free(s, j)) s = cut(cut(s, i, '.'), j, s[i]); }
  else if (h.length > 1 && r < 0.6) s = cut(s, h[h.length - 1], '-'); else { const o = []; for (let i = half + (n === 12 ? 2 : 2); i < n; i += n === 12 ? 1 : 2) if (free(s, i) && (n !== 12 || i % 3 !== 1)) o.push(i); if (o.length) s = cut(s, o[Math.floor(R() * o.length)], 'o'); }
  return clean(s);
}
// a fill that has just been played, played another way: the same rhythm round the other drums
export function refill(rows, R) { const o = {}, to = { s: R() < 0.5 ? 'm2' : 's', m1: 's', m2: 't', t: 'm1' }; for (const [k, v] of Object.entries(rows)) { const j = to[k] || k; o[o[j] ? k : j] = v; } return o; }
