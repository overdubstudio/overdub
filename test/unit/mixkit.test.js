// The mixing kernel (app/src/devices/builtin/mixkit.js) on a small made-up kit, so CI needs no download: what a note
// plays and when, that the microphones and the mix answer their faders, and that a render repeats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mixKitKernel } from '../../app/src/devices/builtin/mixkit.js';
import { mixParams, MIX_EQ } from '../../app/src/devices/builtin/mixkit-params.js';
import MAIN_KIT, { NOTE_MAP as MAIN, PIECES as MAIN_PIECES } from '../../app/src/devices/builtin/mainroom.js';
import RED_KIT, { NOTE_MAP as RED, PIECES as RED_PIECES } from '../../app/src/devices/builtin/redlight.js';
import { normParam, paramValues } from '../../app/src/devices/registry.js';
import { kernelSpecs } from '../../app/src/kernel/host.js';
import { isDrumDevice } from '../../app/src/core/transforms.js';
import { soundCredits } from '../../app/src/ui/provenance.js';
import { createCompiler } from './_mixkit-host.js';

const SR = 48000;
const ZERO = { kick: 0, snare: 0, toms: 0, hat: 0, ride: 0, over: 0, room: 0 };
// each stroke is a sine of its own pitch, all stored at one height (`gain` is what that took), so a render says which one played: stroke s of a piece is at base + 100 s Hz
function tone(hz, secs, amp) {
  const n = Math.round(secs * 44100);
  return Int16Array.from({ length: n }, (_, i) => Math.round(32767 * amp * Math.sin((2 * Math.PI * hz * i) / 44100)));
}
const silent = (x) => new Int16Array(x.length);
function kit() {
  const samples = [];
  const add = (piece, base, vs, secs, stems = ['close', 'over', 'room']) =>
    vs.forEach((v, s) => {
      for (const stem of stems) {
        const x = tone(base + 100 * s, stem === 'over' ? secs : secs / 2, 0.25);
        samples.push({
          id: `${piece}.${s}.${stem}`,
          piece,
          stem,
          s,
          v,
          lv: 20 * Math.log10(v / 127) - 12,
          gain: -20 * Math.log10(v / 127),
          frames: x.length,
          ch: [x, silent(x)],
        });
      }
    });
  add('snare', 1000, [20, 40, 60, 80, 100, 120], 0.4);
  add('hat', 3000, [30, 60, 90, 120], 0.2);
  add('open', 5000, [60, 80, 100, 120], 2);
  return { sr: 44100, samples };
}
const piece = (bus, more = {}) => ({ bus, pan: 0, exp: 1, ...more });
const OPTS = {
  note: { 38: 'snare', 42: 'hat', 46: 'open' },
  pieces: {
    snare: piece('snare', { gate: [0.13, 0.6] }),
    hat: piece('hat', { level: 'hats', choke: [1, 30] }),
    open: piece('hat', { level: 'hats', choke: [1, 70] }),
  },
  second: { kick: 1, snare: 1 },
  cal: ZERO,
  eq: { ...MIX_EQ, kick: [], snare: [['pk', 1000, 6]], over: [] },
  clip: { kick: 0.5, snare: 0.5, master: 0.6 },
  lev: { ...ZERO, smash: -11 },
  makeup: 0,
};
const DEV = { params: mixParams({ kick: '', beater: '', room: '' }).map(normParam) };
const DEFAULTS = paramValues(DEV, {});
const make = createCompiler(mixKitKernel(OPTS), SR, kernelSpecs(DEV));
const render = (notes, params = {}, secs = 1, opts = {}) =>
  make({ notes, params: { ...DEFAULTS, ...params }, secs, data: { kit: kit() }, ...opts });
const rms = (x, a = 0, b = x.length) => {
  let e = 0;
  for (let i = a; i < b; i++) e += x[i] * x[i];
  return Math.sqrt(e / (b - a));
};
const peak = (x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
const dB = (x) => 20 * Math.log10(x + 1e-12);
const first = (x) => x.findIndex((v) => Math.abs(v) > 1e-4);

test('a note plays, on its frame plus the declared latency, whatever the block', () => {
  const lat = render([], {}, 0.01).latency;
  for (const at of [0, 100, 777, 1300])
    for (const block of [64, 128]) {
      const r = render([{ at, p: 38, v: 1 }], { finish: 0 }, 0.3, { block });
      const f = first(r.L);
      assert.ok(Math.abs(f - (at + lat)) <= 4, `a note at ${at} (blocks of ${block}) began at ${f}, latency ${lat}`);
    }
});

test('a render repeats exactly, and the seed changes it', () => {
  const N = Array.from({ length: 12 }, (_, i) => ({ at: i * 3000, p: 38, v: 0.7 }));
  assert.deepEqual(render(N).L, render(N).L);
  assert.notDeepEqual(render(N).L, render(N, {}, 1, { seed: 9 }).L);
});

test('soft notes are quieter, in order, and DYNAMICS closes the distance', () => {
  const at = (v, d) => dB(rms(render([{ at: 0, p: 38, v }], { finish: 0, dynamics: d, level: -24 }, 0.2).L));
  const L = [0.1, 0.3, 0.6, 1].map((v) => at(v, 100));
  for (let i = 1; i < L.length; i++) assert.ok(L[i] > L[i - 1] + 2, L.join(' '));
  assert.ok(at(1, 0) - at(0.1, 0) < 1.5);
});

test('a repeated note never plays either of the last two strokes', () => {
  const N = Array.from({ length: 24 }, (_, i) => ({ at: i * 24000, p: 38, v: 0.62 }));
  const { L } = render(N, { finish: 0, damp: 0 }, 12.1);
  // which stroke: the strongest of the six pitches
  const which = N.map(({ at }) => {
    const pow = [0, 1, 2, 3, 4, 5].map((s) => {
      const w = (2 * Math.PI * (1000 + 100 * s)) / SR;
      let a = 0,
        b = 0;
      for (let i = 0; i < 4800; i++) {
        a += L[at + 200 + i] * Math.cos(w * i);
        b += L[at + 200 + i] * Math.sin(w * i);
      }
      return a * a + b * b;
    });
    return pow.indexOf(Math.max(...pow));
  });
  for (let i = 2; i < which.length; i++)
    assert.ok(which[i] !== which[i - 1] && which[i] !== which[i - 2], which.join(' '));
  assert.ok(new Set(which).size >= 3, which.join(' '));
});

test('a closed hat chokes an open one', () => {
  const open = render([{ at: 0, p: 46, v: 1 }], { finish: 0 }, 1.5).L;
  const shut = render(
    [
      { at: 0, p: 46, v: 1 },
      { at: 24000, p: 42, v: 0.3 },
    ],
    { finish: 0 },
    1.5,
  ).L;
  assert.ok(dB(rms(open, 48000, 60000)) > -40);
  assert.ok(dB(rms(shut, 48000, 60000)) < -80, String(dB(rms(shut, 48000, 60000))));
});

test('each fader moves its microphones, and -40 is off', () => {
  const only = (keep) =>
    Object.fromEntries(['kick', 'snare', 'toms', 'hat', 'ride', 'over', 'room'].map((b) => [b, b === keep ? 0 : -40]));
  const N = [{ at: 0, p: 38, v: 1 }];
  const none = render(N, { ...only('kick'), smash: -40 }, 0.3).L;
  assert.equal(peak(none), 0);
  for (const b of ['snare', 'over', 'room']) assert.ok(dB(rms(render(N, only(b), 0.3).L)) > -50, b);
});

test('AUDIENCE is DRUMMER, mirrored', () => {
  const N = [{ at: 0, p: 38, v: 1 }];
  const a = render(N, { finish: 0, view: 0, snare: -40 }, 0.3);
  const d = render(N, { finish: 0, view: 1, snare: -40 }, 0.3);
  assert.ok(rms(d.L) > 10 * rms(d.R));
  assert.deepEqual(a.R, d.L);
});

test('the limiter holds, however hard it is pushed, and everything ends', () => {
  const N = Array.from({ length: 40 }, (_, i) => ({ at: i * 1200, p: [38, 42, 46][i % 3], v: 1 }));
  const r = render(N, { level: 6, snare: 12, over: 12, room: 12, smash: 12, finish: 100 }, 7);
  assert.ok(r.L.every(Number.isFinite));
  assert.ok(peak(r.L) <= 0.8301);
  assert.equal(rms(r.L, r.L.length - 4800), 0);
});

test('without its samples it is silent, not broken', () => {
  const r = make({ notes: [{ at: 0, p: 38, v: 1 }], params: DEFAULTS, secs: 0.1, data: { kit: null } });
  assert.equal(rms(r.L), 0);
});

test('a song that uses a kit whose licence asks for credit says so, once', () => {
  const song = {
    tracks: [MAIN_KIT, MAIN_KIT, RED_KIT].map((d) => ({ name: 'Drums', instrument: { device: d.id }, inserts: [] })),
  };
  const c = soundCredits(song, (id) => [MAIN_KIT, RED_KIT].find((d) => d.id === id));
  assert.deepEqual(c, [MAIN_KIT.credit, RED_KIT.credit]);
  assert.ok(c.every((x) => /CC BY 4\.0/.test(x)));
  assert.deepEqual(
    soundCredits({ tracks: [] }, () => null),
    [],
  );
});

test('the note maps and presets name real pieces and knobs', () => {
  for (const [map, pieces] of [
    [MAIN, MAIN_PIECES],
    [RED, RED_PIECES],
  ]) {
    assert.equal(new Set(map.map(([n]) => n)).size, map.length);
    for (const [, p] of map) assert.ok(pieces[p], p);
    for (const p of Object.keys(pieces))
      assert.ok(
        map.some(([, q]) => q === p),
        p,
      );
  }
  const keys = new Map(DEV.params.map((p) => [p.key, p]));
  for (const pr of [...MAIN_KIT.presets, ...RED_KIT.presets])
    for (const [k, v] of Object.entries(pr.params)) {
      const s = keys.get(k);
      assert.ok(s && v >= s.min && v <= s.max, `${pr.name}: ${k} ${v}`);
    }
});

test('Arrange and the agents see both kits as drums', () => {
  for (const d of [MAIN_KIT, RED_KIT]) assert.ok(d.cat === 'drums' && isDrumDevice(d.id), d.id);
  assert.ok(!isDrumDevice('core.rooms') && !isDrumDevice('core.keys'));
});

test('GATE shuts the room after a drum, TONE tilts the kit, DRIVE thickens it; at 0 they do nothing', () => {
  const N = [{ at: 0, p: 38, v: 1 }];
  const room = { finish: 0, kick: -40, snare: -40, over: -40, smash: -40 };
  const ringing = (gate, notes = N) => dB(rms(render(notes, { ...room, gate }, 0.4).L, 8600, 9400));
  assert.ok(ringing(100) < ringing(0) - 20, 'shut 180 ms in');
  assert.ok(ringing(100, [...N, { at: 5000, p: 38, v: 1 }]) > ringing(100) + 20, 'and open again for the next');
  // two notes far apart in pitch: the snare's sine at 1 kHz up, the open hat's at 5 kHz up
  const lean = (tone) => {
    const at = (p) => dB(rms(render([{ at: 0, p, v: 0.5 }], { finish: 0, tone }, 0.2).L));
    return at(46) - at(38);
  };
  assert.ok(lean(100) > lean(0) + 2 && lean(-100) < lean(0) - 2);
  const crest = (drive) => {
    const x = render(N, { finish: 0, drive }, 0.4).L;
    return dB(peak(x)) - dB(rms(x));
  };
  assert.ok(crest(100) < crest(0) - 1);
  for (const more of [
    { tone: 100, drive: 100, gate: 100 },
    { tone: -100, drive: 100 },
  ])
    assert.ok(peak(render(N, more, 0.4).L) <= 0.831);
});

test('both kits have the same mixes, each its own level', () => {
  const bare = (kit) => kit.presets.map((x) => ({ ...x, params: { ...x.params, level: 0 } }));
  assert.deepEqual(bare(MAIN_KIT), bare(RED_KIT));
});

test("a hat note's mod opens it by degrees, and no mod plays the note as it always was", () => {
  const hats = {
    hats: [
      [0.15, 'hat', 0.15, 0],
      [1, 'open', 1.6, 0],
    ],
  };
  const play = createCompiler(mixKitKernel({ ...OPTS, ...hats }), SR, kernelSpecs(DEV));
  const go = (notes) => play({ notes, params: { ...DEFAULTS, finish: 0 }, secs: 1.5, data: { kit: kit() } }).L;
  const plain = [{ at: 100, p: 42, v: 1 }];
  assert.deepEqual(go(plain), render(plain, { finish: 0 }, 1.5).L);
  // (how far the ring has fallen a third of a second in)
  const left = [undefined, 0.3, 0.5, 0.7, 1].map((mod) =>
    dB(rms(go([{ ...plain[0], x: mod && { mod } }]), 16000, 20000)),
  );
  for (let i = 1; i < left.length; i++) assert.ok(left[i] > left[i - 1] + 2, left.map((x) => x.toFixed(1)).join(' '));
  // the snare doesn't read it
  assert.deepEqual(go([{ at: 0, p: 38, v: 1, x: { mod: 0.9 } }]), go([{ at: 0, p: 38, v: 1 }]));
});
