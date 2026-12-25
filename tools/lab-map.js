// Which labs (tools/lab/*.js: how a device or a demo sounds, measured against what it is meant to be) a change calls
// for. Each lab says in its header what it judges, as paths from the repo's root; * is any run of characters within a
// folder, ** any depth, {a,b} either:
//   // Judges: app/src/devices/builtin/{cab,amp-lib}.js
//   // Judges, by ONLY: app/src/core/demos/*.js        it can judge these alone, ONLY=<file name>,... in its environment
// A file on both lines runs the lab whole. A lab, or a worker a lab names, runs on a change to itself.
// What no lab judges picks none: the engine and the helpers every device shares are held by golden (FULL=1).
// test/unit/lab-map.test.js holds the headers to what is there.
//
//   labsFor(files, labs)  -> Map(lab -> { why, only })   files: changed paths; labs: Map(path -> text), readLabs()'s
//                            only: null (run it whole) or the names for ONLY, e.g. ['sodium']
//   judges(text)          -> { whole: [RegExp], only: [RegExp], paths: [string] }  a lab's header; null without one
//   readLabs(root)        -> the Map labsFor takes
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'tools/lab/';

const toRe = (glob) =>
  new RegExp(
    '^' +
      glob.replace(/\*\*|[*{},]|[.+?^$()|[\]\\]/g, (c) => ({ '**': '.*', '*': '[^/]*', '{': '(?:', '}': ')', ',': '|' })[c] || '\\' + c) +
      '$',
  );

export function judges(text) {
  const read = (re) => [...text.matchAll(re)].flatMap((m) => m[1].trim().split(/\s+/));
  const whole = read(/^\/\/ Judges: (.+)$/gm),
    only = read(/^\/\/ Judges, by ONLY: (.+)$/gm);
  if (!whole.length && !only.length) return null;
  return { whole: whole.map(toRe), only: only.map(toRe), paths: [...whole, ...only] };
}

export function labsFor(files, labs) {
  const picked = new Map();
  for (const [lab, text] of labs) {
    const j = judges(text);
    if (!j) continue;
    const names = [];
    let whole = null,
      why = '';
    for (const f of files) {
      const own = f === lab || (f.startsWith(DIR) && text.includes('/' + path.posix.basename(f)));
      if (own || j.whole.some((re) => re.test(f))) whole ??= f;
      else if (j.only.some((re) => re.test(f))) {
        names.push(path.posix.basename(f, '.js'));
        why ||= f;
      }
    }
    if (whole) picked.set(lab, { why: `${whole} changed`, only: null });
    else if (names.length) picked.set(lab, { why: `${why} changed`, only: names });
  }
  return picked;
}

export function readLabs(root) {
  const names = fs.readdirSync(path.join(root, DIR)).filter((f) => f.endsWith('.js'));
  return new Map(names.sort().map((f) => [DIR + f, fs.readFileSync(path.join(root, DIR, f), 'utf8')]));
}
