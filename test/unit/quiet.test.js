// tools/quiet.js: no browser a check opens may make a sound. The launches are held with a stand-in for playwright, and
// the page's half (WebKit, Firefox) with a stand-in for the Web Audio graph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { quiet, closeSpeakers } from '../../tools/quiet.js';

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../tools');

function fakePlaywright() {
  const asked = [],
    scripts = [];
  const context = (kind) => ({
    addInitScript: async (f) => {
      scripts.push([kind, f]);
    },
  });
  const type = (kind) => ({
    launch: async (o) => {
      asked.push([kind, o]);
      return { newContext: async () => context(kind) };
    },
    launchPersistentContext: async (_dir, o) => {
      asked.push([kind, o]);
      return context(kind);
    },
    connect: async () => 'connected',
  });
  return { asked, scripts, pw: { chromium: type('chromium'), webkit: type('webkit'), firefox: type('firefox') } };
}

test('Chromium is launched muted whatever the caller passes, once', async () => {
  const { pw, asked } = fakePlaywright();
  quiet(quiet(pw));
  await pw.chromium.launch();
  await pw.chromium.launch({ headless: false, args: ['--a', '--mute-audio'] });
  await pw.chromium.launchPersistentContext('dir', { args: ['--b'], ignoreDefaultArgs: ['--mute-audio', '--c'] });
  assert.deepEqual(
    asked.map(([, o]) => o.args),
    [['--mute-audio'], ['--a', '--mute-audio'], ['--b', '--mute-audio']],
  );
  assert.deepEqual(asked[2][1].ignoreDefaultArgs, ['--c']);
});

test('WebKit and Firefox close every page’s way to the speakers; Firefox’s volume is 0 as well', async () => {
  const { pw, asked, scripts } = fakePlaywright();
  quiet(pw);
  for (const k of ['webkit', 'firefox']) {
    await (await pw[k].launch({ firefoxUserPrefs: { 'media.volume_scale': '1.0', x: 1 } })).newContext();
    await pw[k].launchPersistentContext('dir');
  }
  assert.deepEqual(scripts, [
    ['webkit', closeSpeakers],
    ['webkit', closeSpeakers],
    ['firefox', closeSpeakers],
    ['firefox', closeSpeakers],
  ]);
  const ff = asked.filter(([k]) => k === 'firefox').map(([, o]) => o.firefoxUserPrefs);
  assert.deepEqual(ff, [{ 'media.volume_scale': '0.0', x: 1 }, { 'media.volume_scale': '0.0' }]);
});

test('a browser this process did not launch is refused', async () => {
  const { pw } = fakePlaywright();
  quiet(pw);
  await assert.rejects(pw.chromium.connect('ws://x'), /silent/);
});

test('in the page: only a gain of 0 ever reaches the speakers; other nodes and offline renders are untouched', () => {
  const wires = [];
  const listeners = {};
  const sandbox = vm.createContext({
    document: {
      addEventListener: (n, f) => {
        listeners[n] = f;
      },
    },
  });
  sandbox.window = sandbox;
  vm.runInContext(
    `
    class AudioNode { constructor(c) { this.context = c; } connect(to, ...r) { wire(this, to, r); return to; } disconnect(to) { wire(this, to ?? null, 'off'); } }
    class AudioDestinationNode extends AudioNode {}
    class BaseContext { constructor() { this.destination = new AudioDestinationNode(this); } createGain() { const g = new AudioNode(this); g.gain = { value: 1 }; return g; } }
    class AudioContext extends BaseContext {}
    class OfflineAudioContext extends BaseContext {}
    class HTMLMediaElement { #m = false; get muted() { return this.#m; } set muted(v) { this.#m = v; } get real() { return this.#m; } play() { return 'playing'; } }
    Object.assign(window, { AudioNode, AudioDestinationNode, AudioContext, OfflineAudioContext, HTMLMediaElement });
  `,
    Object.assign(sandbox, { wire: (...w) => wires.push(w) }),
  );
  vm.runInContext(`(${closeSpeakers})()`, sandbox);
  const live = new sandbox.AudioContext(),
    a = new sandbox.AudioNode(live),
    b = new sandbox.AudioNode(live);
  assert.equal(a.connect(live.destination, 1), live.destination, 'connect still answers with where it went');
  b.connect(live.destination);
  a.connect(b);
  a.disconnect(live.destination);
  const intoSpeakers = wires.filter(([, to, r]) => to === live.destination && r !== 'off');
  assert.equal(intoSpeakers.length, 1, 'one way in, however many connect');
  const gate = intoSpeakers[0][0];
  assert.equal(gate.gain.value, 0);
  assert.ok(
    wires.some(([f, t, r]) => f === a && t === gate && r[0] === 1),
    'the output index is kept',
  );
  assert.ok(
    wires.some(([f, t]) => f === a && t === b),
    'node to node is as it was',
  );
  assert.ok(
    wires.some(([f, t, r]) => f === a && t === gate && r === 'off'),
    'disconnecting from the speakers leaves the gate',
  );
  const off = new sandbox.OfflineAudioContext(),
    c = new sandbox.AudioNode(off);
  c.connect(off.destination);
  assert.ok(
    wires.some(([f, t]) => f === c && t === off.destination),
    'an offline render goes straight through',
  );

  const el = new sandbox.HTMLMediaElement();
  assert.equal(el.play(), 'playing');
  el.muted = false;
  assert.deepEqual([el.real, el.muted], [true, false], 'muted, and reading as the page set it');
  const auto = new sandbox.HTMLMediaElement();
  listeners.play({ target: auto });
  assert.equal(auto.real, true, 'one that plays by itself too');
});

test('every tool that launches a browser goes through it', () => {
  const files = fs
    .readdirSync(TOOLS, { recursive: true })
    .filter((f) => /\.m?js$/.test(f) && !/^(\.out|node_modules)/.test(f));
  const launching = files.filter((f) =>
    /playwright|\b(chromium|webkit|firefox)\b[^\n]{0,20}\.launch/.test(
      fs.readFileSync(path.join(TOOLS, f), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, ''),
    ),
  );
  assert.ok(launching.length > 5, `found them (${launching.length})`);
  const loud = launching.filter(
    (f) =>
      !/(import|imp)\b[^\n]*['"/](pw|quiet)\.js'/.test(fs.readFileSync(path.join(TOOLS, f), 'utf8')) &&
      f !== 'quiet.js' &&
      f !== 'suite-trace.js', // wraps the launches quiet.js has already muted; starts none itself
  );
  assert.deepEqual(loud, [], 'these launch a browser without tools/quiet.js');
});
