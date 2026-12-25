// A studio with no page: the song, the real device registry (built-ins, the guitar room, the house shelf), the agent's
// tools, its presence and the agent itself (claude.js, with the scripted demo behind ?agent=mock), and the canonical
// Node renderer (engine/node/render.js) where the page has its OfflineAudioContext. What an agent is told, what it
// changes and what it measures are checked here; tools/agent-test.js keeps what needs a browser: the panels, keys,
// focus, the worklet, held devices and the bridges. tools/agent-node-test.js runs on it.
//
//   const app = await headless({ project: demoProject() });
//   const r = await app.tools.run('adjust', { ... }, { by: 'claude' });
//   const turn = await app.ask('make it brighter');     // { text, fine, moves, live, chips, cards, ... }
//
// The demo agent types its words out and pauses as it "thinks", for a person to watch. Nobody watches here, so while
// a turn runs every wait under PACE_MS is no wait at all; longer ones (a wait on a pick, a deadline) are what they are.
import { createHash } from 'node:crypto';
import installArrange from '../app/src/agent/arrange-tool.js';
import installArrangement from '../app/src/agent/arrangement-tool.js';
import { createAgent } from '../app/src/agent/claude.js';
import { installPresence } from '../app/src/agent/presence.js';
import { chipFor, installTools, scopeLabel } from '../app/src/agent/tools.js';
import installTransforms from '../app/src/agent/transforms-tool.js';
import { beatToSec } from '../app/src/core/music.js';
import { songEnd, summarize } from '../app/src/core/project.js';
import { createStore } from '../app/src/core/store.js';
import * as devices from '../app/src/devices/registry.js';
import { checkDeviceNode } from '../app/src/engine/node/check.js';
import { renderSong } from '../app/src/engine/node/render.js'; // (registers every device library too)

const PACE_MS = 250;

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}
const stand = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

// The song's own devices (project.devices) in the registry, in step with the song. (Which of them may run is main.js's
// and devices/trust.js's business, checked in the browser: here every one of them does.)
function syncDevices(store) {
  const have = store.get().devices || {};
  for (const src of Object.values(have)) {
    const cur = devices.getDevice(src.id);
    if (cur?.source === 'project' && cur.version === src.version && cur.kernel === src.kernel) continue;
    devices.defineDevice({ ...src, source: 'project' }, { replace: true });
  }
  for (const d of devices.listDevices())
    if (d.source === 'project' && !Object.hasOwn(have, d.id)) devices.removeDevice(d.id);
}

// The canonical render gives the same samples for the same song every time (tools/golden-test.js), so one asked for
// again (the "before" of the next move is the "after" of the last) is the one already done. Everything the sound can
// come from is in the key: the song, its devices' kernels and the range. The last few only: a bar of stereo is ~1 MB.
const KEEP = 24;
const done = new Map();
function rendered(p, opts) {
  const { meta: _meta, ...song } = p;
  const key = createHash('sha256')
    .update(JSON.stringify([song, opts]))
    .digest('hex');
  let r = done.get(key);
  done.delete(key);
  r ||= renderSong(p, opts);
  done.set(key, r);
  if (done.size > KEEP) done.delete(done.keys().next().value);
  return r;
}

// An engine that renders and keeps a playhead, and makes no sound.
function nodeEngine(store) {
  const engine = {
    silent: false,
    playing: false,
    beat: 0,
    gen: 0,
    assets: { get: async () => null },
    seek(b) {
      engine.beat = b;
    },
    async play(from = engine.beat) {
      engine.beat = from;
      engine.playing = true;
      engine.gen++;
    },
    stop() {
      engine.playing = false;
    },
    on: () => () => {},
    songEnd: () => songEnd(store.get()),
    beatToSec: (b) => beatToSec(store.get(), b),
    render: (opts = {}) => engine.renderProject(store.get(), opts),
    async renderProject(p, { from = 0, to = songEnd(p), tracks = null, sr = 48000, tail = 2, latencyMax = 0 } = {}) {
      const opts = { from, to, tracks, sr, tail, latencyMax };
      const r = rendered(p, opts);
      return {
        sampleRate: r.sr,
        length: r.length,
        duration: r.length / r.sr,
        numberOfChannels: r.channels.length,
        getChannelData: (c) => r.channels[c],
        latency: r.latency,
      };
    },
  };
  return engine;
}

function headlessUi() {
  const fns = new Map();
  const ui = {
    state: { selection: { track: null, clip: null, notes: new Set(), range: null, insert: null }, presence: [] },
    toasts: [],
    keys: { add() {}, list: () => [] },
    events: [],
    on(name, fn) {
      if (!fns.has(name)) fns.set(name, new Set());
      fns.get(name).add(fn);
      return () => fns.get(name).delete(fn);
    },
    emit(name, d) {
      ui.events.push([name, d]);
      for (const fn of fns.get(name) || []) fn(d);
    },
    toast: (text) => ui.toasts.push(String(text)),
    // (the shell's rules, ui/shell.js select: what isn't named stays, notes are a set)
    select(sel) {
      const s = { ...ui.state.selection, ...sel };
      s.notes = new Set(s.notes || []);
      ui.state.selection = s;
      ui.emit('select', s);
    },
  };
  return ui;
}

// -> app. project: the song it opens; props: anything else the app carries (share, trust, input...); check: false leaves
// the device check to the page's (which can't run here), true runs it in Node's child process, as `node tools/` do.
export async function headless({ project = null, mock = true, check = true, props = {} } = {}) {
  stand('localStorage', memoryStorage());
  stand('sessionStorage', memoryStorage());
  const search = mock ? '?agent=mock&fast' : '';
  stand('location', {
    search,
    hostname: 'localhost',
    origin: 'http://localhost',
    pathname: '/app/',
    hash: '',
    href: `http://localhost/app/${search}`,
  });
  const store = createStore(project, { getDevice: devices.getDevice });
  syncDevices(store);
  store.on('change', () => syncDevices(store));
  // (the song as text, as main.js hands it to the tools)
  const said = (o) => summarize(store.get(), { ...o, devices: devices.getDevice, held: devices.heldDevice });
  const app = { store, devices, engine: nodeEngine(store), ui: headlessUi(), summarize: said, ...props };
  if (check) app.checkDevice = checkDeviceNode;
  installPresence(app);
  installTools(app);
  installTransforms(app);
  installArrange(app);
  installArrangement(app);
  app.agent = createAgent(app);
  app.run = (name, input = {}, by = 'claude') => app.tools.run(name, input, { by });
  app.track = (name) => store.get().tracks.find((t) => t.name === name);
  app.mine = (by = 'claude') => store.history.filter((x) => x.by === by);
  // select a track's clip as a click on it does: the first with notes, or the one `pick` says
  app.selectClip = (name, pick = (c) => c.notes?.length) => {
    const t = app.track(name);
    const c = t.clips.find(pick);
    app.ui.select({ track: t.id, clip: c.id, notes: [], range: null });
    return { track: t, clip: c };
  };
  app.selectNone = () => app.ui.select({ track: null, clip: null, notes: [], range: null });
  app.pending = () => [...app.tools.requests.values()].find((r) => r.status === 'pending') || null;
  app.settle = () => {
    for (const r of app.tools.requests.values()) if (r.status === 'pending') app.tools.answer(r.id, -1);
  };
  app.ask = (text, opts) => ask(app, text, opts);
  return app;
}

// Say `text` to the agent and wait the turn out, keeping what the panel would draw (agent/panel.js listens to the same
// events). onPick(req): called when the turn waits on a card, to answer it; with none the card is let go (as it was).
// -> { text, fine, moves, live, chips, cards: the takes offered ([{ label, why, ops, diff }]) or null, question }
async function ask(app, text, { onPick = null } = {}) {
  const out = { text: '', fine: '', moves: [], live: false, chips: [], cards: null, question: null, errors: [] };
  const offs = [
    app.agent.on('text', ({ delta }) => {
      out.text += delta;
    }),
    app.agent.on('fine', (e) => {
      out.fine += (out.fine ? ' ' : '') + e.text;
    }),
    app.agent.on('moves', ({ moves, live }) => {
      out.moves.push(...(moves || []).slice(0, 5).map(String));
      out.live ||= !!live;
    }),
    app.agent.on('error', (e) => out.errors.push(e.message)),
    app.ui.on('agent:tool', (e) => {
      if (e.phase !== 'start') out.chips.push(chipFor(app, e.name, e.input, e.result));
    }),
    app.ui.on('agent:request', ({ req }) => {
      if (!req || req.status !== 'pending') return;
      if (req.kind === 'variations') out.cards = req.cards.filter((c) => !c.original);
      if (req.kind === 'question') out.question = { text: req.question, options: req.options };
      setImmediate(() => (onPick ? onPick(req) : app.tools.answer(req.id, -1)));
    }),
  ];
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => real(fn, ms < PACE_MS ? 0 : ms, ...args);
  try {
    const scope = scopeLabel(app);
    await app.agent.send(text, { context: scope ? `The human has selected: ${scope}.` : null, scope });
  } finally {
    globalThis.setTimeout = real;
    for (const off of offs) off();
  }
  return out;
}
