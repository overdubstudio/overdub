// Device windows (ui/plugin.js, ui/plugin-kit.js, ui/editors/generic.js), in one studio: every built-in, a guitar pedal,
// an amp and the house shelf open whole, with a control for every param; the rack's Open, Esc and focus; a knob drag is
// one op by you and one undo; an agent's change moves the window; a lane held and given back; presets; A/B (a flip is
// one undo step, and an undo flips the letter back); a song's device never gets an editor of its own choosing; the
// custom-editor contract with a tiny editor served to this page alone; the kit's widgets from the keyboard; the
// keyboard strip and Space; the show_device tool; a phone's full-height sheet; no page errors.
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('plugin');
const ok = T.ok;
const S = await oneStudio();

// the tiny editors this page alone is served (page.route): one that keeps the contract, one that throws in mount,
// and one a song's device names (it must never be fetched)
const EDITORS = {
  'pk-test': `
export function mount(el, ctx) {
  const log = window.__pk = { keys: Object.keys(ctx), updates: [], updated: 0, frames: 0, unmounted: false };
  const tone = ctx.param('tone');
  const k = ctx.kit.knob(tone, { value: ctx.params().tone, name: ctx.def.name, onInput: (v, o) => ctx.set({ tone: v }, { gesture: o.commit ? 'end' : 'move' }) });
  k.el.id = 'pk-test-knob';
  const ctl = ctx.control('decay');
  ctl.id = 'pk-test-ctl';
  el.append(k.el, ctl);
  const off = ctx.on((e) => { log.updates.push({ keys: e.keys, by: e.by, kind: e.kind }); if (e.keys && e.keys.includes('tone')) k.set(e.params.tone); });
  window.__pkDrag = () => { ctx.set({ tone: 0.21 }, { gesture: 'move' }); ctx.set({ tone: 0.31 }, { gesture: 'move' }); return ctx.set({ tone: 0.41 }, { gesture: 'end' }).ok; };
  return { update() { log.updated++; }, frame() { log.frames++; }, unmount() { log.unmounted = true; off(); } };
}`,
  'pk-broken': 'export function mount() { throw new Error("this editor is broken on purpose"); }',
  'pk-trap': 'export function mount(el) { window.__trap = true; return {}; }',
};
const hits = {};

try {
  const { page, errors } = await S.fresh('demo');
  page.setDefaultTimeout(15000);
  for (const [name, body] of Object.entries(EDITORS)) {
    hits[name] = 0;
    await page.route(`**/src/ui/editors/${name}.js`, (route) => { hits[name]++; route.fulfill({ status: 200, contentType: 'text/javascript', body }); });
  }
  const E = (fn, arg) => page.evaluate(fn, arg);
  await E(() => {
    document.querySelector('.ar-welcome-x')?.click();
    const a = window.overdub;
    window.t$ = {   // what the checks below ask for by name
      inst: a.store.get().tracks.find((t) => t.kind === 'instrument' && t.instrument?.device?.startsWith('core.')).id,
      do: (op, label = 'plugin test', by = 'you') => a.store.dispatch(op, { by, label }),
      open: (slot = 'instrument', track = window.t$.inst) => a.plugin.open({ track, slot }),
      device: (device) => { window.t$.do({ type: 'instrument.set', track: window.t$.inst, device }); return window.t$.open(); },
      params: () => a.store.track(window.t$.inst).instrument.params,
      dial: (key) => document.querySelector(`.pw .pk-knob[data-key="${key}"] .pk-dial`),
      until: async (f, n = 200) => { for (let i = 0; i < n && !f(); i++) await new Promise((r) => setTimeout(r, 10)); return f(); },
    };
  });

  /* -------- every built-in, a pedal, an amp, the house shelf */
  const opened = await E(async () => {
    const a = window.overdub, out = [], { until, inst } = window.t$;
    const all = a.devices.listDevices().filter((d) => d.kind === 'instrument' || d.kind === 'effect');
    const one = (f) => all.filter(f).slice(0, 1);
    const devs = [...all.filter((d) => d.source === 'builtin' && d.id.startsWith('core.')), ...one((d) => d.id.startsWith('pedal.') && d.params.length >= 4), ...one((d) => d.cat === 'amp'),
      ...one((d) => d.source === 'library' && d.kind === 'instrument'), ...one((d) => d.source === 'library' && d.kind === 'effect')];
    for (const d of devs) {
      const isInst = d.kind === 'instrument';
      const r = window.t$.do(isInst ? { type: 'instrument.set', track: inst, device: d.id } : { type: 'insert.add', track: inst, insert: { device: d.id }, ref: 'x' });
      window.t$.open(isInst ? 'instrument' : r.created.x);
      const want = a.plugin.editorFor(d) || 'generic';   // (a built-in's own editor loads after the generic one)
      await until(() => document.querySelector('.pw')?.dataset.editor === want);
      const el = document.querySelector('.pw'), body = el?.querySelector('.pw-body'), b = el?.getBoundingClientRect();
      const keys = new Set([...(body?.querySelectorAll('.pk-ctl[data-key]') || [])].map((x) => x.dataset.key));
      const wrong = [];
      const say = (bad, what) => { if (bad) wrong.push(what); };
      if (!el) wrong.push('did not open');
      else {
        say(el.dataset.device !== d.id || el.querySelector('.pw-name')?.textContent !== d.name, 'another device');
        say(el.dataset.editor !== want, `editor ${el.dataset.editor}, not ${want}`);
        say(d.params.some((p) => !p.hidden && !keys.has(p.key)), 'no control for ' + d.params.filter((p) => !p.hidden && !keys.has(p.key)).map((p) => p.key));
        say([...el.querySelectorAll('button, [role=slider], [role=radio], select, [tabindex="0"]')].some((x) => x.getClientRects().length && !(x.getAttribute('aria-label') || x.textContent.trim() || x.getAttribute('aria-labelledby'))), 'a control with no name');
        say(!!el.querySelector('.pw-code') !== (typeof d.kernel === 'string'), 'Code key');
        say(want === 'generic' && !!el.querySelector('.pw-keys:not([hidden]) .pk-keys') !== isInst, 'keyboard strip');
        say(body.scrollWidth - body.clientWidth > 1 || b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight, 'off its window or the screen');
      }
      out.push({ id: d.id, cat: d.cat, own: want !== 'generic', wrong });
      a.plugin.close();
      a.store.undo();
    }
    return out;
  });
  const bad = opened.filter((x) => x.wrong.length);
  ok(opened.length >= 30 && opened.some((x) => x.own) && opened.some((x) => x.id.startsWith('pedal.')) && opened.some((x) => x.cat === 'amp') && !bad.length,
    `${opened.length} devices' windows open whole: name, editor (${opened.filter((x) => x.own).length} have their own), a named control for every param, on screen${bad.map((x) => `; ${x.id}: ${x.wrong}`).join('')}`);

  /* -------- the rack's way in, Esc and focus */
  await E(() => { const a = window.overdub; a.ui.select({ track: window.t$.inst, clip: null, insert: null }); a.ui.show('rack'); });
  await page.click('[data-panel="rack"] .rk-card.rk-inst .rk-open');
  const inWin = await E(async () => ({ in: await window.t$.until(() => !!document.activeElement?.closest('.pw')), focus: window.overdub.ui.state.focus, cur: window.overdub.plugin.current?.track === window.t$.inst }));
  await page.keyboard.press('Escape');
  const back = await E(() => window.t$.until(() => !window.overdub.plugin.current && document.activeElement?.classList.contains('rk-open')));
  ok(inWin.in && inWin.cur && inWin.focus === 'plugin' && back, `the rack's Open opens it with focus inside; Esc closes it and focus goes back to Open (${JSON.stringify(inWin)}, ${back})`);

  /* -------- a knob drag: one op, signed you, one undo */
  await E(() => window.t$.device('core.poly'));
  await frames(page);
  const kn = await E(() => { const d = window.t$.dial('cutoff'); d.scrollIntoView({ block: 'nearest' }); const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, n: window.overdub.store.history.length, v: +d.getAttribute('aria-valuenow') }; });
  await page.mouse.move(kn.x, kn.y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(kn.x, kn.y - i * 12);
  await page.mouse.up();
  const drag = await E((k) => {
    const s = window.overdub.store, last = s.history.at(-1), d = window.t$.dial('cutoff'), v = window.t$.params().cutoff, reads = +d.getAttribute('aria-valuenow');
    const out = { steps: s.history.length - k.n, by: last.by, label: last.label, want: `${window.overdub.plugin.current.name}: cutoff ${d.getAttribute('aria-valuetext')}`, up: v > k.v && reads === v };
    s.undo();
    return { ...out, undone: +window.t$.dial('cutoff').getAttribute('aria-valuenow') === k.v };
  }, kn);
  ok(drag.up && drag.steps === 1 && drag.by === 'you' && drag.label === drag.want && drag.undone, `a knob drag turns it up, one step by you that says where it was left; one undo puts song and knob back (${JSON.stringify(drag)})`);

  /* -------- an agent turns a knob: the window follows and says who */
  const ag = await E(() => {
    window.t$.do({ type: 'instrument.set', track: window.t$.inst, params: { reso: 0.62 } }, 'more bite', 'claude');
    const d = window.t$.dial('reso'), bar = document.querySelector('.pw .pw-status');
    return { v: +d.getAttribute('aria-valuenow'), flash: d.closest('.pk-knob').classList.contains('pk-flash'), said: bar.textContent, by: bar.querySelector('.by')?.className };
  });
  ok(ag.v === 0.62 && ag.flash && /Claude set Reso to 0\.620/.test(ag.said) && /by-agent/.test(ag.by || ''), `an agent's change moves the knob, flashes it and is signed ("${ag.said}")`);

  /* -------- automation: a knob follows its lane, a hand holds it, the menu gives it back */
  const lane = await E(async () => {
    window.overdub.engine.seek?.(0);
    window.t$.do({ type: 'auto.write', track: window.t$.inst, insert: 'instrument', param: 'cutoff', points: '0:500 16:8000' });
    const d = window.t$.dial('cutoff');
    await window.t$.until(() => Math.abs(+d.getAttribute('aria-valuenow') - 500) < 1);
    d.focus();
    return { v: +d.getAttribute('aria-valuenow'), mark: d.closest('.pk-knob').querySelector('.pk-am')?.dataset.mark, n: window.overdub.store.history.length };
  });
  await page.keyboard.press('ArrowUp');
  const held = await E((n) => { const s = window.overdub.store; return { steps: s.history.length - n, ops: s.history.at(-1).ops.map((o) => o.type).join(), off: s.track(window.t$.inst).instrument.auto?.cutoff?.off === true, mark: window.t$.dial('cutoff').closest('.pk-knob').querySelector('.pk-am')?.dataset.mark }; }, lane.n);
  await page.click('.pw .pk-knob[data-key="cutoff"] .pk-dial', { button: 'right' });
  await page.click('.ek-pop[role=menu] .ek-item:has-text("Back to the lane")');
  const given = await E(() => window.t$.until(() => window.overdub.store.track(window.t$.inst).instrument.auto?.cutoff?.off !== true && window.t$.dial('cutoff').closest('.pk-knob').querySelector('.pk-am')?.dataset.mark === 'auto'));
  ok(Math.abs(lane.v - 500) < 1 && lane.mark === 'auto' && held.steps === 1 && held.ops === 'instrument.set,auto.set' && held.off && held.mark === 'held' && given,
    `a knob shows its lane's value; a hand on it holds the lane in the same step; the menu gives it back (${JSON.stringify([lane, held, given])})`);

  /* -------- presets, then A/B: two snapshots; each flip one undo step; an undo flips the letter back */
  await E(() => window.t$.device('core.piano'));
  await page.click('.pw .pw-pre .pw-key[aria-label="Next preset"]');
  const pre = await E(() => {
    const a = window.overdub, label = () => document.querySelector('.pw .pw-pre-n').textContent, now = a.devices.presetOf('core.piano', window.t$.params())?.name;
    const out = { now, label: label(), rack: a.rack.presetOf(window.t$.inst, 'instrument')?.name };
    window.t$.do({ type: 'instrument.set', track: window.t$.inst, params: { tone: 0.123 } });
    return { ...out, moved: label() };
  });
  ok(pre.now && pre.label.startsWith(pre.now) && pre.rack === pre.now && /edited/.test(pre.moved), `› steps to the next preset, the rack agrees, and a knob moved off it says so (${JSON.stringify(pre)})`);
  const ab = await E(() => {
    const s = window.overdub.store, w = document.querySelector('.pw'), key = (k) => [...w.querySelectorAll('.pw-ab-b')].find((b) => b.textContent === k), out = [];
    const at = (n) => out.push(`${[...w.querySelectorAll('.pw-ab-b')].find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent} ${window.t$.params().tone} ${s.history.length - n}`);
    const tone = (v) => window.t$.do({ type: 'instrument.set', track: window.t$.inst, params: { tone: v } });
    tone(0.3);
    let n = s.history.length;
    key('B').click(); at(n);
    tone(0.8); n = s.history.length;
    key('A').click(); at(n);
    s.undo(); at(n);
    s.redo(); at(n);
    key('B').click(); at(n);
    w.querySelector('.pw-ab-copy').click(); key('A').click();
    out.push(window.t$.params().tone);
    return out.join(', ');
  });
  ok(ab === 'B 0.3 0, A 0.3 1, B 0.8 0, A 0.3 1, B 0.8 2, 0.8', `A/B: B starts as a copy, a flip is one step, an undo takes the letter back too, Copy makes them the same (${ab})`);

  /* -------- the keyboard strip plays the track; Space is the transport's */
  await E(() => { const e = window.overdub.engine; window.__notes = []; for (const [k, on] of [['liveNoteOn', 'on'], ['liveNoteOff', 'off']]) { const real = e[k]; e[k] = (...x) => { window.__notes.push([on, x[0] === window.t$.inst, x[1]]); return real.apply(e, x); }; } });
  const key = await E(() => { const k = document.querySelector('.pw .pk-key-w[data-p="60"]'), r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.85 }; });
  await page.mouse.move(key.x, key.y); await page.mouse.down(); await page.mouse.up();
  await E(() => document.querySelector('.pw .pk-key[data-p="62"]').focus());
  await page.keyboard.press('Enter');
  const notes = await E(() => window.__notes.map(String).join(' '));
  ok(notes === 'on,true,60 off,true,60 on,true,62 off,true,62', `a click on the strip, and Enter on a key, play the track and let go (${notes})`);
  await page.focus('.pw .pk-knob .pk-dial');
  await page.keyboard.press('Space');
  const went = await E(() => window.t$.until(() => window.overdub.engine.playing));
  await page.keyboard.press('Space');
  const stopped = await E(() => window.t$.until(() => !window.overdub.engine.playing));
  await E(() => { window.overdub.ui.state.focus = 'arranger'; document.activeElement?.blur(); });
  await page.keyboard.press('Escape');
  const stayed = await E(() => !!window.overdub.plugin.current);
  await page.click('.pw .pw-x');
  ok(went && stopped && stayed && await E(() => !window.overdub.plugin.current && !document.querySelector('.pw')), `Space plays and stops with a knob focused; Esc from the arranger leaves the window; × closes it (${[went, stopped, stayed]})`);

  /* -------- a song's device that names an editor gets the generic one */
  const trap = await E(async () => {
    const a = window.overdub;
    const src = { id: 'claude.pk-trap', name: 'Trap Door', kind: 'effect', cat: 'filter', editor: 'pk-trap', blurb: 'an effect that names an editor', params: [{ key: 'drive', label: 'DRIVE', min: 0, max: 1, def: 0.5, role: 'drive' }], kernel: '({ create() { return { process(L, R, n, p) { for (let i = 0; i < n; i++) { L[i] *= p.drive; R[i] *= p.drive; } } }; } })' };
    a.store.addAuthor('guest:Jo-x1', { kind: 'human', name: 'Jo' });   // (it came through Jo's link)
    window.t$.do({ type: 'device.define', device: { ...src, by: 'claude', via: 'guest:Jo-x1' } }, 'wrote a trap', 'claude');
    const r = window.t$.do({ type: 'insert.add', track: window.t$.inst, insert: { device: src.id }, ref: 'f' }, 'tried it', 'claude');
    const def = a.devices.getDevice(src.id);
    window.t$.open(r.created.f);
    await window.t$.until(() => window.__trap, 20);
    const who = document.querySelector('.pw .pw-who');
    const out = { source: def?.source, named: def?.editor, rule: a.plugin.editorFor(def), editor: document.querySelector('.pw')?.dataset.editor, ran: !!window.__trap, who: who?.textContent, bys: [...(who?.querySelectorAll('.by') || [])].map((b) => /by-(\w+)/.exec(b.className)?.[1]).join() };
    a.plugin.close();
    a.store.undo(); a.store.undo();
    return out;
  });
  ok(trap.source === 'project' && trap.named === 'pk-trap' && trap.rule === null && trap.editor === 'generic' && !trap.ran && hits['pk-trap'] === 0, `a song's device that names an editor gets the generic one, and its module is never fetched (${JSON.stringify(trap)})`);
  ok(/made by Claude, via Jo’s link/.test(trap.who || '') && trap.bys === 'agent,human', `a device that came through someone's link says whose, each in their ink ("${trap.who}")`);

  /* -------- the custom-editor contract, with a tiny editor served to this page alone */
  const ce = await E(async () => {
    const a = window.overdub, base = a.devices.getDevice('core.pluck'), { until, inst } = window.t$;
    for (const n of ['test', 'broken']) a.devices.defineDevice({ ...base, id: `overdub.pk-${n}`, name: `Bench ${n}`, editor: `pk-${n}`, presets: [] });
    window.t$.device('overdub.pk-test');
    await until(() => document.querySelector('.pw')?.dataset.editor === 'pk-test' && window.__pk?.frames > 1);
    const log = window.__pk, h0 = a.store.history.length, out = { ctx: log.keys, frames: log.frames > 1 };
    window.__pkDrag();
    out.drag = `${a.store.history.length - h0} ${a.store.history.at(-1).by} ${window.t$.params().tone} ${document.querySelector('#pk-test-knob .pk-dial').getAttribute('aria-valuenow')}`;
    const u0 = log.updated;
    window.t$.do({ type: 'instrument.set', track: inst, params: { decay: 2.5 } }, 'longer', 'claude');
    out.agent = log.updated > u0 && log.updates.some((x) => x.by === 'claude' && x.keys.includes('decay')) && document.getElementById('pk-test-ctl').classList.contains('pk-flash');
    a.store.undo();
    out.undo = log.updates.some((x) => x.kind === 'undo');
    window.t$.do({ type: 'auto.write', track: inst, insert: 'instrument', param: 'tone', points: '0:0.05 2:0.95' });
    await a.engine.start();
    a.engine.play(0);
    out.lane = await until(() => log.updates.some((x) => x.kind === 'lane' && x.keys.includes('tone')), 500);
    a.engine.stop();
    a.plugin.close();
    out.unmounted = log.unmounted;
    window.t$.device('overdub.pk-broken');
    await until(() => document.querySelector('.pw')?.dataset.editor === 'generic');
    out.broken = `${document.querySelector('.pw')?.dataset.editor} ${document.querySelectorAll('.pw .pk-ctl[data-key]').length > 0}`;
    a.plugin.close();
    return out;
  });
  ok(hits['pk-test'] === 1 && ['addr', 'app', 'def', 'kit', 'keyboard', 'meter', 'on', 'params', 'set', 'control'].every((k) => ce.ctx.includes(k)) && ce.frames && ce.unmounted, `a built-in's own editor is fetched once, mounted with the whole ctx, drawn every frame and unmounted (${ce.ctx})`);
  ok(ce.drag === '1 you 0.41 0.41' && ce.agent && ce.undo && ce.lane, `its set() makes a gesture one step by you; on() and update() hear itself, an agent, an undo and a lane (${JSON.stringify(ce)})`);
  ok(ce.broken === 'generic true', `an editor that throws falls back to the generic one (${ce.broken})`);

  /* -------- the kit's widgets from the keyboard, labelled */
  const kit = await E(async () => {
    const k = await import('/app/src/ui/plugin-kit.js'), box = document.createElement('div'), got = {};
    document.body.append(box);
    const p = (key, min, max, def, more) => ({ key, label: key.toUpperCase(), min, max, def, ...more });
    const secs = { curve: 'log', unit: 's' };
    const knob = k.knob(p('cut', 40, 18000, 2400, { curve: 'log', unit: 'Hz' }), { value: 1000, name: 'Kit', onInput: (v, o) => { got.knob = v > 1000 && o.commit; } });
    const sl = k.slider(p('mix', 0, 100, 50, { unit: '%' }), { value: 50, onInput: (v) => { got.slider = v > 50; } });
    const tg = k.toggle({ label: 'Sync', onChange: (on) => { got.toggle = on; } });
    const sg = k.segmented({ key: 'w', label: 'WAVE', opts: ['SAW', 'SQR', 'TRI'], def: 0 }, { value: 0, onChange: (i) => { got.seg = i === 1; } });
    const se = k.select({ key: 'd', label: 'DIV', opts: ['1/4', '1/8', '1/16', '1/32', '1/2', '1/1'], def: 0 }, { value: 0, onChange: (i) => { got.sel = i === 2; } });
    const xy = k.xy({ x: p('x', 0, 1, 0.5), y: p('y', 0, 1, 0.5), onInput: (v) => { got.xy = v[0] > 0.5 && v[1] > 0.5; } });
    const env = k.envelope({ attack: p('a', 0.001, 4, 0.01, secs), decay: p('d', 0.01, 4, 0.3, secs), sustain: p('s', 0, 1, 0.7), release: p('r', 0.01, 8, 0.4, secs), onInput: (v) => { got.env = v.a > 0.01; } });
    const keys = k.keys({ lo: 60, hi: 72, onNote: (n, v, on) => { got.keys = (got.keys || '') + n + on; } });
    box.append(knob.el, sl.el, tg.el, sg.el, se.el, xy.el, env.el, keys.el);
    const press = (el, key, type = 'keydown') => el.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    press(knob.dial, 'ArrowUp'); press(sl.dial, 'ArrowRight'); tg.el.click(); press(sg.row.querySelector('[aria-checked="true"]'), 'ArrowRight');
    const sel = se.el.querySelector('select'); sel.value = '2'; sel.dispatchEvent(new Event('change'));
    press(xy.puck, 'ArrowRight'); press(xy.puck, 'ArrowUp'); press(env.el.querySelector('.pk-env-h'), 'ArrowRight');
    const key = keys.el.querySelector('[data-p="64"]'); press(key, 'Enter'); press(key, 'Enter', 'keyup');
    got.named = [...box.querySelectorAll('[role=slider], [role=radio], button, select, .pk-key')].every((el) => el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent.trim()) && /Hz/.test(knob.dial.getAttribute('aria-valuetext'));
    box.remove();
    return got;
  });
  ok(['knob', 'slider', 'toggle', 'seg', 'sel', 'xy', 'env', 'named'].every((k) => kit[k] === true) && kit.keys === '64true64false', `the kit's knob, slider, toggle, switch, list, XY pad, envelope and keys all work from the keyboard, each named (${JSON.stringify(kit)})`);

  /* -------- the tool */
  const tool = await E(async () => {
    const a = window.overdub, run = (x) => a.tools.run('show_device', x, { by: 'claude' });
    document.querySelector('.ew-toggles button')?.focus();
    const was = document.activeElement, r = await run({ track: a.store.track(window.t$.inst).name });
    const out = { shown: r.ok && a.plugin.current?.track === window.t$.inst && r.sections?.length >= 1, kept: document.activeElement === was };
    const nope = await run({ track: 'No Such Track' });
    out.nope = /no track/.test(nope.error) && /tracks:/.test(nope.hint);
    await run({ close: true });
    return { ...out, closed: !a.plugin.current };
  });
  ok(Object.values(tool).every(Boolean), `show_device opens a window without taking the person's focus, explains an unknown track, and closes (${JSON.stringify(tool)})`);

  /* -------- a phone: a full-height sheet, and its × under a thumb */
  await page.setViewportSize({ width: 390, height: 844 });
  await E(() => window.t$.device('core.poly'));
  const m = await E(async () => { await window.t$.until(() => document.querySelector('.pw').getBoundingClientRect().top === 0); const r = document.querySelector('.pw').getBoundingClientRect(), x = document.querySelector('.pw .pw-x').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.width, innerHeight - r.height, Math.min(x.width, x.height)].map(Math.round); });
  await page.click('.pw .pw-x');
  ok(m.slice(0, 4).every((v) => v === 0) && m[4] >= 44 && await E(() => !window.overdub.plugin.current), `phone: the window is a full-height sheet with a 44 px × that closes it (${m})`);

  const errs = pageErrors(errors).filter((e) => !/broken on purpose|net::ERR/.test(e));
  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  ok(false, 'plugin test threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
