// The preset menu [ui-mix] (app/src/ui/rack.js; presetOf in app/src/devices/registry.js), with real clicks and keys in
// one studio: a face with presets names the one it's on; a pick is one undo step with the whole sound; a knob turned off
// it reads "edited" and picking it again goes back; undo walks the names back; the keyboard opens, moves, picks and
// leaves; what an agent sets lands on the same name; an effect with presets works the same way. (What agents read and
// apply is test/unit/agent-presets.test.js.)
//   node tools/presets-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('presets');
const S = await oneStudio();
try {
  const { page, errors } = await S.fresh('demo');
  page.setDefaultTimeout(8000);
  const E = (fn, a) => page.evaluate(fn, a);
  const keys = await E(() => {
    document.querySelector('.ar-welcome-x')?.click();
    const o = window.overdub, t = o.store.get().tracks.find((x) => x.name === 'Keys'), track = () => o.store.get().tracks.find((x) => x.id === t.id);
    o.store.dispatch({ type: 'instrument.set', track: t.id, device: 'core.piano' }, { by: 'you' });
    o.ui.select({ track: t.id, clip: null, insert: null });
    o.ui.show('rack');
    window.face$ = (sel = '.rk-inst .rk-pre') => { const b = document.querySelector(sel), h = o.store.history; return { name: b.dataset.preset, edited: b.dataset.edited === '1', text: b.textContent.trim(), label: b.getAttribute('aria-label'), open: b.getAttribute('aria-expanded'), params: { ...track().instrument.params }, n: h.length, last: `${h.at(-1)?.label} by ${h.at(-1)?.by}` }; };
    window.menu$ = () => { const m = document.querySelector('.rk-presets'), rows = [...(m?.querySelectorAll('.rk-pi') || [])]; return m && { role: m.getAttribute('role'), names: rows.map((r) => r.dataset.preset), on: rows.filter((r) => r.classList.contains('sel-print')).map((r) => `${r.dataset.preset} ${r.getAttribute('aria-checked')} ${/edited/.test(r.textContent)}`).join(), focus: document.activeElement?.dataset?.preset }; };
    return t.id;
  });
  await page.waitForSelector('.rk-inst .rk-pre');
  const face = async (sel) => { await frames(page); return E((s) => window.face$(s), sel); };
  const pick = async (name, sel = '.rk-inst .rk-pre') => { await page.click(sel); await page.waitForSelector('.rk-presets'); const m = await E(() => window.menu$()); await page.click(`.rk-presets .rk-pi[data-preset="${name}"]`); return m; };
  const { names, felt } = await E(() => { const p = window.overdub.devices.getDevice('core.piano').presets; return { names: p.map((x) => x.name), felt: p.find((x) => x.name === 'Felt').params }; });
  const isFelt = (f) => f.name === 'Felt' && !f.edited && Object.keys(felt).every((k) => f.params[k] === felt[k]);

  const f0 = await face();
  const m0 = await pick('Felt');
  const f1 = await face();
  T.ok(f0.name === 'Concert' && !f0.edited && /Baby Grand preset: Concert/.test(f0.label) && m0.role === 'menu' && m0.names.join() === names.join() && m0.on === 'Concert true false' && m0.focus === 'Concert', `a fresh Baby Grand says Concert; a click lists its presets in order, the current one checked and focused (${m0.names.join(', ')})`);
  const dialAt = () => E(() => +document.querySelector('.rk-inst [data-key="tone"] .kn-dial').getAttribute('aria-valuenow'));
  T.ok(isFelt(f1) && f1.n === f0.n + 1 && /Felt.* by you/.test(f1.last) && f1.open !== 'true' && Math.abs(await dialAt() - felt.tone) < 1e-6 && !(await page.$('.rk-presets')), `picking Felt sets the whole sound in one step by you, the knobs move with it, and the list closes ("${f1.last}")`);

  const b = await page.locator('.rk-inst [data-key="tone"] .kn-dial').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 30, { steps: 5 });
  await page.mouse.up();
  const f2 = await face();
  const m2 = await pick('Felt');
  const f3 = await face();
  T.ok(f2.params.tone > felt.tone && f2.name === 'Felt' && f2.edited && /Felt, edited/.test(f2.text) && /Felt, edited/.test(f2.label) && m2.on === 'Felt false true' && isFelt(f3) && f3.n === f2.n + 1, `a knob turned off it reads "${f2.text}"; picking Felt again puts it back exactly, one step`);
  const walk = [];
  for (const op of ['undo', 'undo', 'undo', 'redo']) { await E((o) => window.overdub.store[o](), op); const f = await face(); walk.push(f.name + (f.edited ? ' edited' : '')); }
  T.ok(walk.join() === 'Felt edited,Felt,Concert,Felt', `undo walks the names back, redo forward (${walk.join(', ')})`);

  // the keyboard
  await page.focus('.rk-inst .rk-pre');
  await page.keyboard.press('Enter');
  const k0 = await E(() => window.menu$()?.focus);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const f4 = await face();
  await page.focus('.rk-inst .rk-pre');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  const k1 = await E(() => window.menu$()?.focus);
  await page.keyboard.press('Escape');
  await frames(page);
  const f5 = await face(), left = await E(() => !document.querySelector('.rk-presets') && document.activeElement?.classList.contains('rk-pre'));
  T.ok(k0 === 'Felt' && f4.name === names[names.indexOf('Felt') + 1] && k1 === names.at(-1) && left && f5.n === f4.n, `Enter opens it on the current one, ↓ and Enter pick the next (${f4.name}), End goes to the last, Esc gives focus back and changes nothing`);

  // an agent's own set, then your edit on it
  const run = (name, input) => E(([n, i]) => window.overdub.tools.run(n, i, { by: 'claude' }), [name, input]);
  const bright = (await run('get_device', { id: 'core.piano' })).presets.find((p) => p.name === 'Bright pop');
  await run('apply_ops', { ops: [{ type: 'instrument.set', track: 'Keys', params: bright.params }], label: 'bright keys' });
  const f6 = await face();
  await E((id) => window.overdub.store.dispatch({ type: 'instrument.set', track: id, params: { room: 0.9 } }, { by: 'you' }), keys);
  const f7 = await face(), told = (await run('get_project', { track: 'Keys' })).presets || [];
  T.ok(f6.name === 'Bright pop' && !f6.edited && f7.edited && !told.some((x) => x.startsWith('Keys:')), `the rack names what the agent set (${f6.name}); once you edit it the face says "${f7.text}" and get_project claims no preset`);

  // an effect with presets
  const KERNEL = '({ create({ sr }) { let z = 0; return { process(L, R, n, p) { const a = Math.exp(-2 * Math.PI * p.tone / sr); for (let i = 0; i < n; i++) { z = L[i] + (z - L[i]) * a; L[i] = z * p.level; R[i] = z * p.level; } } }; } })';
  const made = await run('define_device', { device: { id: 'claude.preset-tone', name: 'Preset Tone', kind: 'effect', cat: 'filter', blurb: 'a one-pole lowpass with presets', params: [{ key: 'tone', label: 'TONE', min: 200, max: 12000, def: 3000, curve: 'log', unit: 'Hz', role: 'tone' }, { key: 'level', label: 'LEVEL', min: 0, max: 1, def: 0.8, role: 'level' }], presets: [{ name: 'Open', params: {} }, { name: 'Dark', params: { tone: 600 } }], kernel: KERNEL }, use_on: { track: 'Keys' }, label: 'a filter with presets' });
  const fx = await E((id) => window.overdub.store.get().tracks.find((t) => t.id === id).inserts.find((f) => f.device === 'claude.preset-tone')?.id, keys);
  const FX = `.rk-card[data-insert="${fx}"] .rk-pre`;
  await page.waitForSelector(FX);
  const e0 = await face(FX);
  await pick('Dark', FX);
  const e1 = await face(FX), p = await E(([id, f]) => window.overdub.store.get().tracks.find((t) => t.id === id).inserts.find((x) => x.id === f).params, [keys, fx]);
  T.ok(made.ok && e0.name === 'Open' && e1.name === 'Dark' && p.tone === 600 && p.level === 0.8 && e1.n === e0.n + 1 && ((await run('get_project', { track: 'Keys' })).presets || []).includes(`Keys (${fx}): Preset Tone, Dark`), `an agent's effect with presets has the same menu, and get_project names it (${JSON.stringify(p)}) ${made.error || ''}`);
  const errs = pageErrors(errors).filter((e) => !/net::ERR/.test(e));
  T.ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  T.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
