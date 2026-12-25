// A studio with no page and no speakers, for an agent under test: the song's store, the device registry, the studio's
// own agent tools (app/src/agent/tools.js and the tool modules that don't need a panel) and the Node renderer behind
// render_and_measure, adjust and the device check. What an agent reads and changes here is what it reads and changes
// in the studio; nothing is ever played.
//
//   const studio = await openStudio(song, { by: 'claude', person })
//   studio.schemas                      the whole catalog (what an agent is handed in the studio)
//   await studio.run(name, input)       -> the tool's result
//   studio.song()                       the song now
//   studio.asked                        how many times the person was asked (cards and questions)
//
// person: who answers a card or a question. The default is a person who says yes: they keep the first take on a card
// and pick the first option of a question. It is deterministic, and every ask is counted.
//
// Tools that are only a panel (the Jam room, the device window, share links, the reference compare, the community
// shelf) are in the catalog, as in the studio, and answer with an error that says so.
import * as devices from '../../app/src/devices/registry.js';
import { createStore } from '../../app/src/core/store.js';
import { summarize } from '../../app/src/core/project.js';
import { renderSong, songEnd } from '../../app/src/engine/node/render.js';
import { checkDeviceNode } from '../../app/src/engine/node/check.js';
import { installTools, catalogSchemas } from '../../app/src/agent/tools.js';
import installTransforms from '../../app/src/agent/transforms-tool.js';
import installArrangement from '../../app/src/agent/arrangement-tool.js';
import { ARRANGE_TOOL } from '../../app/src/agent/arrange-tool.js';
import { installGrooveTools } from '../../app/src/agent/grooves-tool.js';
import { installTabTools } from '../../app/src/agent/tabs-tool.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

// The song's own devices are registered while the song has them, as app/src/main.js does it.
function syncDevices(store) {
  const have = store.get().devices || {};
  for (const src of Object.values(have)) {
    const cur = devices.getDevice(src.id);
    if (cur && cur.source === 'project' && cur.version === src.version && cur.kernel === src.kernel) continue;
    devices.defineDevice({ ...src, source: 'project' }, { replace: true });
  }
  for (const d of devices.listDevices()) if (d.source === 'project' && !Object.hasOwn(have, d.id)) devices.removeDevice(d.id);
}

export async function openStudio(song, { by = 'claude', person = { card: () => 0, question: () => 0 }, onChange = null } = {}) {
  const catalog = await catalogSchemas();
  const store = createStore(clone(song), { getDevice: devices.getDevice });
  syncDevices(store);
  store.on('change', (e) => {
    if (e.kind === 'load' || e.reverted || (e.ops || []).some((o) => o.type?.startsWith('device.'))) syncDevices(store);
    onChange?.(store.get());
  });
  const stems = new Map();   // a track that hasn't changed isn't rendered twice
  const renderProject = async (p, { from = 0, to, tracks = null, sr = 48000, tail = 2, assets = null } = {}) =>
    renderSong(p, { from, to: to == null ? songEnd(p) : to, tracks, sr, tail, assets, stems });
  let asked = 0;
  const app = {
    store, devices, summarize: (o) => summarize(store.get(), { ...o, devices: devices.getDevice, held: devices.heldDevice }),   // (as app/src/main.js makes it: how get_project reads)
    ui: {
      state: { selection: {}, presence: [] }, keys: { add() {} }, toast() {},
      emit(type, e) {
        if (type !== 'agent:request' || e.req.status !== 'pending' || e.req._seen) return;
        e.req._seen = true; asked++;
        const answer = e.req.kind === 'variations' ? person.card(e.req) : person.question(e.req);
        setTimeout(() => app.tools.answer(e.id, answer), 20);
      },
    },
    presence: { highlight: () => true, status() {}, clear() {}, waiting: () => false },   // pointing works; nobody is looking
    engine: {
      silent: false, playing: false, beat: 0, assets: {}, renderProject,
      checkDevice: (def, o = {}) => checkDeviceNode(def, o),
      render: (o) => renderProject(store.get(), o),
      start() {}, stop() {}, seek() {},
      async play() {},     // (what an agent plays for the person, nobody hears here)
    },
  };
  installTools(app);
  installTransforms(app);
  installArrangement(app);
  app.tools.register(ARRANGE_TOOL);
  installGrooveTools(app);
  installTabTools(app);
  const has = new Set(app.tools.list());
  for (const t of catalog) {
    if (!has.has(t.name)) app.tools.register({ ...t, run: () => ({ error: `${t.name} needs the studio's window, which isn't open`, hint: 'do it another way: the song tools all work' }) });
  }
  return {
    app, by,
    schemas: app.tools.schemas(),
    run: (name, input) => app.tools.run(name, input, { by }),
    song: () => clone(store.get()),
    get asked() { return asked; },
  };
}
