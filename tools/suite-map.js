// Which suites a change can reach, from what each suite used the last time it passed (tools/suite-trace.js records it).
//
// The map (tools/.out/suite-map/) keeps one entry per suite that passed: the files it used as they were then, and of
// each JavaScript file the functions that ran. A suite is due again when something it used is different now:
//   - a file it read, was served without running it as a script (a style, a worklet, a kit), or looked for and didn't
//     find; a folder it listed that lists differently; its own file: any change at all;
//   - a script it ran: a change inside a function that ran in it, or outside every function (every loader runs that).
//     A change to comments or spacing is none. A change inside a kernel's source (a template string some suite compiled)
//     is due where that kernel was compiled;
//   - when it can't tell (no entry, a recorder cut off, a process it couldn't see into, another Node): due.
// So the question is never "what changed since main" but "is the last pass still about this code", and an edit made
// twice, or undone, costs nothing twice. The full suite on the Mac mini stays the gate: this is for the working loop.
//
//   mapStore(root, dir)  -> { due(suite) -> why | null, record(suite, traceDir, stamp), forget(suite), stamp() }
//   touched(before, now, { ran, idle }, kernels?)  -> why | null    one script, by offsets into `before`
//   tokens(text)  -> [{ t, a, b, tpl? }]    JavaScript's tokens, comments and spacing left out (null: it lost its place)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const VERSION = 1;
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 32);
const JS = /\.(js|mjs)$/;

/* ------------------------------------------------------------ JavaScript, as far as this needs it */

const WORD = /\p{ID_Continue}|[$#@\\]|\u200c|\u200d/u;
// a slash after one of these begins a regular expression, not a division
const BEFORE_RE = /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
// a line break after one of these can end the statement, so it is part of what the code says
const BREAKS = /^(return|break|continue|throw|yield|async)$/;

export function tokens(src) {
  const out = [], stack = [];   // stack: what each open bracket is ('(' with whether it follows if/while/for, '{', '`')
  let i = 0, prev = null, line = false;
  const push = (a, b, tpl) => { const t = (line && prev && (BREAKS.test(prev.t) || /^(\+\+|--)$/.test(src.slice(a, a + 2))) ? '\n' : '') + src.slice(a, b); prev = { t, a, b, ...(tpl ? { tpl: true } : {}) }; out.push(prev); line = false; };
  // the text of a template from i to its end or its next ${
  const chunk = () => {
    const a = i;
    while (i < src.length) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '`') { if (i > a) push(a, i, true); push(i, ++i); return true; }
      if (src[i] === '$' && src[i + 1] === '{') { if (i > a) push(a, i, true); push(i, i += 2); stack.push('`'); return true; }
      i++;
    }
    return false;
  };
  let closedIf = false; // the last ')' closed an if/while/for's: a slash after it begins a regular expression
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line = true; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return null; if (src.slice(i, e).includes('\n')) line = true; i = e + 2; continue; }
    if (c === '#' && i === 0 && src[1] === '!') { while (i < src.length && src[i] !== '\n') i++; continue; }
    const a = i;
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) { if (src[i] === '\n') return null; i += src[i] === '\\' ? 2 : 1; }
      if (i >= src.length) return null;
      push(a, ++i);
      continue;
    }
    if (c === '`') { push(i, ++i); if (!chunk()) return null; continue; }
    if (WORD.test(c)) { while (i < src.length && (WORD.test(src[i]) || (src[i] === '.' && /\d/.test(c)))) i++; push(a, i); continue; }
    if (c === '/') {
      const p = prev?.t.trim();
      const re = !p || (p === ')' ? closedIf : p === ']' ? false : p === '}' ? prev.block : BEFORE_RE.test(p) ? out.at(-2)?.t !== '.' : !(WORD.test(p.at(-1)) || /["'`]$/.test(p) || prev.re));
      if (re) {
        let cls = false;
        i++;
        while (i < src.length && (cls || src[i] !== '/')) { if (src[i] === '\n') return null; if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i += src[i] === '\\' ? 2 : 1; }
        if (i >= src.length) return null;
        i++;
        while (i < src.length && /[a-z]/.test(src[i])) i++;
        push(a, i);
        prev.re = true;
        continue;
      }
    }
    if (c === '(' || c === '[') { stack.push(c === '(' && /^(if|while|for)$/.test(prev?.t.trim() || '') ? 'if(' : c); push(i, ++i); continue; }
    // (a brace after one of these opens an object, after anything else a block: only a slash right after the brace that
    // closes it reads the difference)
    if (c === '{') { stack.push(/^([=(,:?[&|]|=>|return|\$\{)$/.test(prev?.t.trim() || '') && prev?.t !== '=>' ? '{o' : '{'); push(i, ++i); continue; }
    if (c === ')' || c === ']' || c === '}') {
      const o = stack.pop();
      if (!o || (c === ')' && !/\($/.test(o)) || (c === ']' && o !== '[') || (c === '}' && !/^(\{o?|`)$/.test(o))) return null;
      push(i, ++i);
      if (c === ')') closedIf = o === 'if(';
      if (c === '}') { if (o === '`') { if (!chunk()) return null; } else prev.block = o === '{'; }
      continue;
    }
    if ((c === '+' || c === '-') && src[i + 1] === c) i += 2;
    else if (c === '=' && src[i + 1] === '>') i += 2;
    else i++;
    push(a, i);
  }
  return stack.length ? null : out;
}

// Where `before` and `now` differ, token by token: [{ a, b, tok }] in `before`'s offsets (a === b: something was put in
// there), or null when either can't be read. A greedy walk: after a difference it looks for the nearest place both agree
// again for RUN tokens, so it can call more changed than a shortest diff would, never less.
const RUN = 4, FAR = 4000;
// whether these tokens close no bracket they didn't open and leave none open: what they stand in can't end inside them
const level = (ts) => {
  let n = 0;
  for (const { t, tpl } of ts) {
    if (tpl) continue;
    const c = t.trim();
    if (c === '(' || c === '[' || c === '{' || c === '${') n++;
    else if (c === ')' || c === ']' || c === '}') { if (--n < 0) return false; }
    else if (c === '`') return false;
  }
  return n === 0;
};
export function changes(before, now) {
  const A = tokens(before), B = tokens(now);
  if (!A || !B) return null;
  const out = [];
  let n = A.length, m = B.length;
  while (n && m && A[n - 1].t === B[m - 1].t) { n--; m--; }
  const same = (i, j) => { for (let k = 0; k < RUN; k++) { if (i + k >= n && j + k >= m) return i + k === n && j + k === m; if (i + k >= n || j + k >= m || A[i + k].t !== B[j + k].t) return false; } return true; };
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i].t === B[j].t) { i++; j++; continue; }
    let di = n - i, dj = m - j;
    find: for (let d = 1; d <= Math.min(FAR, n - i + m - j); d++) {
      for (let x = Math.max(0, d - (m - j)); x <= Math.min(d, n - i); x++) if (same(i + x, j + d - x)) { di = x; dj = d - x; break find; }
    }
    // a replaced or removed run is its tokens; one put in is the gap it went into
    const inside = level(A.slice(i, i + di)) && level(B.slice(j, j + dj));
    if (di) out.push({ a: A[i].a, b: A[i + di - 1].b, inside, tok: di === 1 && dj === 1 ? A[i] : null });
    else out.push({ a: i ? A[i - 1].b : 0, b: i < A.length ? A[i].a : before.length, inside, gap: true, tok: null });
    i += di; j += dj;
  }
  return out;
}

// the first token at or after an offset
const firstAt = (ts, at) => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m].a < at) lo = m + 1; else hi = m; } return lo; };
const parse = (rs) => (rs || []).map((r) => r.split('-').map(Number));
// `ran` and `idle`: the functions of `before`, as 'start-end'. A script's own code is the range that begins at 0 and
// holds everything, or no range at all. kernels: { any(text) -> did this suite compile a kernel with this text,
// known(text) -> did any suite }
export function touched(before, now, { ran, idle }, kernels = null) {
  if (before === now) return null;
  const diff = changes(before, now);
  if (!diff) return 'changed (unreadable as JavaScript)';
  // smallest first (the script's own range, which holds everything, left out); a range both ways ran
  const around = [...parse(ran).map((r) => [...r, true]), ...parse(idle).map((r) => [...r, false])]
    .filter((r) => !(r[0] === 0 && r[1] >= before.length)).sort((x, y) => (x[1] - x[0]) - (y[1] - y[0]) || y[2] - x[2]);
  // where a function's body begins, and whether it is a block: after its parameters, at the { or past the =>
  const toks = tokens(before), bodies = new Map();
  const bodyOf = (r) => {
    if (!bodies.has(r)) {
      let depth = 0, found = null;
      for (let i = firstAt(toks, r[0]); i < toks.length && toks[i].a < r[1] && !found; i++) {
        const c = toks[i].t.trim();
        if (depth === 0 && c === '{') found = { from: toks[i].b, block: true };
        else if (depth === 0 && c === '=>') found = toks[i + 1]?.t.trim() === '{' ? { from: toks[i + 1].b, block: true } : { from: toks[i].b, block: false };
        else if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
      }
      bodies.set(r, found);
    }
    return bodies.get(r);
  };
  const line = (at) => before.slice(0, at).split('\n').length;
  for (const d of diff) {
    // From the innermost function around it outward. One that ran makes it due; one that didn't ends it, when the change
    // is in its body and can't reach out of it. (A function's name and parameters belong to the code around it.)
    let best = null, idleIn = false;
    for (const r of around) {
      if (!(d.gap ? r[0] < d.a && d.b < r[1] : r[0] <= d.a && d.b <= r[1])) continue;
      if (r[2]) { best = r; break; }
      const body = bodyOf(r);
      if (body && d.inside && d.a >= body.from && (d.b < r[1] || (d.tok && !body.block))) { idleIn = true; break; }
    }
    if (idleIn) continue;
    // a kernel's text: due where it was compiled, when it is known to be one
    if (d.tok?.tpl && kernels) {
      const text = before.slice(d.tok.a, d.tok.b).trim();
      if (text.length > 80 && kernels.known(text)) { if (kernels.any(text)) return `line ${line(d.a)}, a kernel it ran`; continue; }
    }
    return best ? `line ${line(d.a)}, in a function it ran` : `line ${line(d.a)}, code every loader runs`;
  }
  return null;
}

/* ------------------------------------------------------------ the map */

export function mapStore(root, dir) {
  const blobs = path.join(dir, 'blobs'), entries = path.join(dir, 'suites');
  const abs = (f) => path.join(root, f);
  const seen = new Map(); // file -> its hash now, read once a process
  const hashNow = (f) => {
    if (!seen.has(f)) { let h = null; try { h = sha(fs.readFileSync(abs(f))); } catch { /* not there, or a folder */ } seen.set(f, h); }
    return seen.get(f);
  };
  const listNow = (f) => { try { return sha(fs.readdirSync(abs(f)).filter((n) => n !== '.out' && n !== '.DS_Store').sort().join('\n')); } catch { return null; } };
  const blob = (h) => fs.readFileSync(path.join(blobs, h), 'utf8');
  const keep = (h, data) => { const at = path.join(blobs, h); if (!fs.existsSync(at)) { fs.mkdirSync(blobs, { recursive: true }); const tmp = `${at}.${process.pid}`; fs.writeFileSync(tmp, data); fs.renameSync(tmp, at); } };
  const load = (suite) => { try { const e = JSON.parse(fs.readFileSync(path.join(entries, suite + '.json'), 'utf8')); return e.v === VERSION ? e : null; } catch { return null; } };

  // which kernels each suite compiled, as text; `known` is any suite's
  let everyKernel = null;
  const texts = new Map();
  const kernelText = (h) => { if (!texts.has(h)) { let t = ''; try { t = blob(h); } catch { /* gone */ } texts.set(h, t); } return texts.get(h); };
  const allKernels = () => {
    if (!everyKernel) { everyKernel = new Set(); try { for (const f of fs.readdirSync(entries)) for (const h of load(f.replace(/\.json$/, ''))?.kernels || []) everyKernel.add(h); } catch { /* none */ } }
    return everyKernel;
  };
  const has = (set, text) => { for (const h of set) if (kernelText(h).includes(text)) return true; return false; };
  const diffs = new Map();

  function due(suite) {
    const e = load(suite);
    if (!e) return 'no pass recorded';
    if (e.node !== process.version) return `it last passed on Node ${e.node}`;
    if (e.why) return e.why;
    for (const [f, h] of Object.entries(e.whole)) if (hashNow(f) !== h) return `${f} changed`;
    for (const [f, h] of Object.entries(e.list)) if (listNow(f) !== h) return `${f}/ has other files`;
    for (const f of e.gone) if (fs.existsSync(abs(f))) return `${f} is new`;
    const kernels = { any: (t) => has(e.kernels, t), known: (t) => has(allKernels(), t) };
    for (const [f, s] of Object.entries(e.scripts)) {
      const h = hashNow(f);
      if (h === s.h) continue;
      if (h == null) return `${f} is gone`;
      const key = `${f}:${s.h}`;
      let pair = diffs.get(key);
      if (!pair) diffs.set(key, (pair = [blob(s.h), fs.readFileSync(abs(f), 'utf8')]));
      const why = touched(pair[0], pair[1], s, kernels);
      if (why) return `${f}: ${why}`;
    }
    return null;
  }

  // What the working tree is before a run, so a file edited while its suites ran can't be recorded as what they passed on
  const stamp = () => Date.now();

  function record(suite, traceDir, since) {
    const at = path.join(entries, suite + '.json');
    fs.rmSync(at, { force: true });
    const e = { v: VERSION, at: new Date().toISOString(), node: process.version, why: null, whole: {}, list: {}, gone: [], scripts: {}, kernels: [] };
    const read = new Set(['tools/' + suite]), served = new Set(), ran = {}, idle = {}, gone = new Set(), list = new Set(), kernels = new Set(), lost = new Set();
    let blind = false, opened = 0;
    for (const name of fs.readdirSync(traceDir)) {
      if (!name.endsWith('.jsonl')) continue;
      let done = false;
      const mine = new Set();
      for (const l of fs.readFileSync(path.join(traceDir, name), 'utf8').split('\n')) {
        if (!l) continue;
        let o;
        try { o = JSON.parse(l); } catch { done = false; continue; }
        if (o.open === 'node') opened++;
        if (o.open === 'popup') blind = true;
        if (o.done) done = true;
        if (o.blind) blind = true;
        for (const f of o.read || []) read.add(f);
        for (const f of o.whole || []) read.add(f);
        for (const f of o.served || []) served.add(f);
        for (const f of o.gone || []) gone.add(f);
        for (const f of o.list || []) list.add(f);
        for (const k of o.kernels || []) kernels.add(k);
        for (const c of o.opaque || []) e.why ??= `it runs ${c.split(' ')[0]}, which can't be seen into`;
        for (const [into, from] of [[ran, o.ran], [idle, o.idle]]) for (const [f, rs] of Object.entries(from || {})) { mine.add(f); const s = (into[f] ??= new Set()); for (const r of rs) s.add(r); }
      }
      if (!done) for (const f of mine) lost.add(f);
    }
    if (!opened) return false;
    // a script no coverage reached (a worklet, a browser without any) counts whole, as does one whose recorder was cut off
    for (const f of served) if (blind || !JS.test(f) || !(ran[f] || idle[f])) read.add(f);
    for (const f of lost) read.add(f);
    const files = new Set([...read, ...Object.keys(ran), ...Object.keys(idle)]);
    for (const f of files) {
      let st, data;
      try { st = fs.statSync(abs(f)); if (st.isDirectory()) { list.add(f); continue; } data = fs.readFileSync(abs(f)); } catch { gone.add(f); continue; }
      if (st.mtimeMs > since) return false;
      const h = sha(data);
      if (read.has(f) || !JS.test(f)) e.whole[f] = h;
      else { keep(h, data); e.scripts[f] = { h, ran: [...(ran[f] || [])], idle: [...(idle[f] || [])].filter((r) => !ran[f]?.has(r)) }; }
    }
    for (const f of list) { const h = listNow(f); if (h) e.list[f] = h; }
    e.gone = [...gone].filter((f) => !fs.existsSync(abs(f)));
    for (const k of kernels) { try { keep(k, fs.readFileSync(path.join(traceDir, k + '.kernel'))); e.kernels.push(k); } catch { return false; } }
    fs.mkdirSync(entries, { recursive: true });
    fs.writeFileSync(`${at}.${process.pid}`, JSON.stringify(e));
    fs.renameSync(`${at}.${process.pid}`, at);
    everyKernel = null;
    return true;
  }
  // a suite that failed has no pass to stand on
  const forget = (suite) => fs.rmSync(path.join(entries, suite + '.json'), { force: true });
  return { due, record, forget, stamp, load };
}
