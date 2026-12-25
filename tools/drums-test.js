// Every drum kit in the registry, found by its category, so a new one is held to this the day it is added:
//   - every key it names sounds, on each of its kits, at a level a mix can use, and no two names are one sound (heard only
//     when they are the same to a scale: Gobo Kit's rim is a little different on every key, so there golden's pins hear it)
//   - its chokes choke: a closed or pedal hat stops an open one, "Crash choke" stops "Crash", a muted conga an open one.
//     The pairs are read from the names
//   - its voices end, and it falls silent, once everything is let go
//   - a groove on each of its kits is as loud as a kit should be, and clean
//   node tools/drums-test.js [core.drums ...]     Node only. How each sounds, exactly: golden-test's pins
import { tally } from './pw.js';
import { make, fetched } from './pins.js';
import { listDevices, getDevice } from '../app/src/devices/registry.js';
import { kitNotes } from '../app/src/core/music.js';
import { drumPhrase } from '../app/src/audio/testsignals.js';
import { measure } from '../app/src/audio/measure.js';

const SR = 48000,
  Q = 128;
const t = tally('drums');
const only = process.argv.slice(2);
const dB = (x) => 20 * Math.log10(x + 1e-9);
const r1 = (x) => x.toFixed(1);
const kits = listDevices()
  .map((d) => getDevice(d.id))
  .filter((d) => d.cat === 'drums' && d.kind === 'instrument' && (!only.length || only.includes(d.id)));
t.ok(kits.length >= (only.length || 7), `${kits.length} drum kits in the registry (${kits.map((d) => d.id).join(', ')})`);

// hits ([{ p, t, v?, d? }], seconds) on a fresh kit, for `secs`, or until enough(peak so far, seconds) says so
function play(def, params, hits, secs, enough = null) {
  const { core, errs, got } = make(def, params);
  for (const h of hits) {
    core.msg({ type: 'on', p: h.p, v: h.v ?? 0.9, time: h.t });
    core.msg({ type: 'off', p: h.p, time: h.t + (h.d ?? 0.1) });
  }
  const n = Math.ceil((secs * SR) / Q) * Q;
  const L = new Float32Array(n),
    R = new Float32Array(n);
  const last = new Float32Array(32); // the last 85 ms, a peak for each block
  let peak = 0,
    end = n;
  for (let f = 0; f < n; f += Q) {
    core.block(null, null, L.subarray(f, f + Q), R.subarray(f, f + Q), f);
    let p = 0;
    for (let i = f; i < f + Q; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i]), Number.isFinite(L[i] + R[i]) ? 0 : Infinity);
    last[(f / Q) % 32] = p;
    peak = Math.max(peak, p);
    if (enough?.(peak, (f + Q) / SR, core, got, last)) {
      end = f + Q;
      break;
    }
  }
  return { L: L.subarray(0, end), R: R.subarray(0, end), peak, errs, secs: end / SR };
}
const power = (r, from, to) => {
  let e = 0;
  const a = Math.round(from * SR),
    b = Math.min(r.L.length, Math.round(to * SR));
  for (let i = a; i < b; i++) e += r.L[i] ** 2 + r.R[i] ** 2;
  return e / (2 * (b - a));
};

// a key's name without what tells two keys of one sound apart: 'Crash (57)' plays the Crash, and a choke begins as its
// cymbal does (that it stops is held below)
const said = (name) => name.replace(/ (\(.*\)|choke)$/i, '');
const borrows = (a) => said(a) !== a; // (its name says whose sound it is)
const sameSound = (a, b) => said(a) === said(b) || (borrows(a) && said(b).startsWith(said(a))) || (borrows(b) && said(a).startsWith(said(b)));

// the same sound at another place in the stereo field, or another level: one side is the other's, scaled
function alike(a, b) {
  const n = Math.min(a.length, b.length);
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < n; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab > 0 && ab * ab > (1 - 1e-6) * aa * bb;
}

// [what rings, what stops it], from the names: keys, by number
function chokes(names) {
  const keys = Object.keys(names).filter((k) => k !== 'other').map(Number);
  const has = (re) => keys.filter((k) => re.test(names[k]) && !/\(\d+\)/.test(names[k]));
  const pairs = [];
  const open = has(/^(?=.*\bhat\b)(?=.*\bopen\b)(?!.*\b(edge|1\/\d))/i)[0];
  if (open !== undefined) for (const k of has(/^(hat|hat closed.*|hat tight|pedal hat|hat pedal)$/i)) pairs.push([open, k]);
  for (const k of has(/ choke$/i)) {
    const of = names[k].replace(/ choke$/i, '');
    pairs.push([keys.find((q) => names[q] === of) ?? keys.find((q) => q !== k && names[q].startsWith(of)), k]);
  }
  for (const k of has(/, muted$/i)) pairs.push([keys.find((q) => names[q] === names[k].replace(/muted$/i, 'open')), k]);
  return { open, pairs };
}

for (const def of kits) {
  if (!fetched(def)) {
    t.note(`${def.id}: skipped, its samples haven't been fetched (node tools/fetch-kits.js)`);
    continue;
  }
  const names = kitNotes(def);
  if (!t.ok(names, `${def.id}: names its keys (its def's \`notes\`)`)) continue;
  const keys = Object.keys(names).filter((k) => k !== 'other').map(Number);
  const kit = def.params.find((p) => p.key === 'kit' && p.opts);
  const each = kit ? kit.opts.map((name, i) => ({ name: ` ${name}`, params: { kit: kit.min + i } })) : [{ name: '', params: {} }];
  const loud = [];
  for (const { name, params } of each) {
    // each key alone: until it sounds, and 60 ms more
    const bad = [],
      heard = new Map();
    for (const p of keys) {
      let at = null;
      const r = play(def, params, [{ p, t: 0, d: 1 }], 1.5, (peak, s) => {
        if (at === null && dB(peak) > -40) at = s;
        return at !== null && s > at + 0.06;
      });
      if (r.errs.length || at === null || !(dB(r.peak) < 0)) bad.push(`${p} ${names[p]} ${r.errs[0] || `peaks at ${r1(dB(r.peak))} dBFS`}`);
      const twin = keys.find((k) => heard.has(k) && !sameSound(names[p], names[k]) && alike(r.L, heard.get(k)));
      if (at !== null && twin !== undefined) bad.push(`${p} ${names[p]} is ${twin} ${names[twin]}`);
      heard.set(p, r.L);
    }
    t.ok(!bad.length, `${def.id}${name}: its ${keys.length} keys all sound, each its own${bad.length ? `; not: ${bad.slice(0, 5).join(', ')}` : ''}`);

    const { open, pairs } = chokes(names);
    const held = [],
      over = [],
      rung = new Set();
    for (const [ring, stop] of pairs) {
      if (params.kit > kit?.min && rung.has(ring)) continue; // (every pair on its first kit, on the others each ring once)
      rung.add(ring);
      if (ring === undefined) {
        over.push(`${names[stop]} stops nothing`);
        continue;
      }
      // how much of a loud ring is left once a soft stroke has stopped it (a cymbal's choke is a hit, then the hand)
      const at = 0.1,
        from = at + (/ choke$/i.test(names[stop]) ? 0.35 : 0.1),
        ringing = { p: ring, t: 0, v: 1 },
        stopping = { p: stop, t: at, v: 0.15 };
      const [a, b, both] = [[ringing], [stopping], [ringing, stopping]].map((hits) => power(play(def, params, hits, from + 0.2), from, from + 0.2));
      const left = Math.max(0, both - b) / a; // (100% when nothing stops it)
      (left <= 0.5 ? held : over).push(`${names[ring]} ${Math.round(100 * left)}% left by ${names[stop]}`);
    }
    if (pairs.length || open !== undefined) t.ok(pairs.length && !over.length, `${def.id}${name}: its chokes choke (${[...over.map((x) => `NOT ${x}`), ...held].join(', ') || 'nothing closes its open hat'})`);

    const beats = params.kit > kit?.min ? 4 : 8;
    const groove = play(def, params, drumPhrase().filter((n) => n.t < beats).map((n) => ({ p: n.p, v: n.v, t: n.t / 2, d: n.d / 2 })), beats / 2);
    const m = measure({ sr: SR, channels: [groove.L, groove.R] });
    loud.push([name, m.lufs, m.truePeak]);
  }
  const off = loud.filter(([, l, p]) => !(l >= -23 && l <= -11 && p <= -0.5));
  t.ok(!off.length, `${def.id}: a groove at ${loud.map(([n, l, p]) => `${r1(l)} LUFS, ${r1(p)} dBTP${n && ` (${n.trim()})`}`).join('; ')} (-23..-11, <= -0.5)`);

  // everything at once, let go. (A tail is where a sound is 60 dB down; its voice is free a while later)
  const limit = 2 * (+def.tail || 0) + 2;
  let voices = null,
    left = 0;
  const r = play(def, {}, keys.map((p, i) => ({ p, t: i * 0.01, d: 0.3 })), limit, (_, s, core, got, last) => {
    if (s < 1 || Math.round((s * SR) / Q) % 64) return false;
    core.msg({ type: 'stats' });
    voices = got.stats.voices;
    left = dB(Math.max(...last));
    return !voices && left < -60;
  });
  t.ok(voices === 0 && left < -60, `${def.id}: its voices end and it falls silent (all ${keys.length} keys at once${voices || left >= -60 ? `: ${voices} voices and ${r1(left)} dBFS after ${r1(limit)} s` : `, by ${r1(r.secs)} s`})`);
}
t.done();
