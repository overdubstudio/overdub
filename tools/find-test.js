// One studio and Find anything [find] (app/src/ui/workspace.js, app/src/ui/find.js). Which view a load opens in, the
// registry and the copy are test/unit/find-workspace.test.js, the order of Find's rows test/unit/find-rows.test.js.
// In one studio, opened by someone who had the simple view saved: the full studio with nothing put away, said once;
// Find (⌘K) maps the studio, goes to a panel, runs a key's action, points at a control, tries a sound, asks Claude when
// nothing matches, takes focus and gives it back, and is never an undo step; the demo agent answers "where is the
// mixer"; the simple view (kept for one release) reveals what a key reaches for; the top bar holds at narrow widths and
// on a phone.
//   node tools/find-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('find');
const PANELS = ['pianoroll', 'drumgrid', 'grooves', 'jam', 'rack', 'browser', 'mixer', 'reference', 'history', 'inspector'];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const S = await oneStudio();
try {
  const seed = () => { if (!localStorage.getItem('overdub:workspace')) localStorage.setItem('overdub:workspace', JSON.stringify({ v: 1, view: 'simple', added: { mixer: 'you' } })); };
  const { page, errors } = await S.fresh('agent=mock&fast&demo', { init: seed });
  page.setDefaultTimeout(10000);
  const E = (fn, arg) => page.evaluate(fn, arg);
  const key = (k) => page.keyboard.press(k);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 }).then(() => true, () => false);
  await E(() => {
    window.vis$ = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0;
    window.btn$ = (sel) => [...document.querySelectorAll(sel)].find(window.vis$);
    window.put$ = () => [...document.documentElement.classList].filter((c) => c.startsWith('ws-off-')).length + (document.querySelector('style[data-css="workspace-off"]') ? 1 : 0);
    window.toasts$ = () => [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent.trim());
    // Find's popover: its rows, its no-match line and its place
    window.find$ = () => {
      const inp = window.btn$('input[role=combobox]');
      if (!inp) return null;
      const box = inp.closest('[role=dialog]'), r = box.getBoundingClientRect(), list = document.getElementById(inp.getAttribute('aria-controls')), act = document.getElementById(inp.getAttribute('aria-activedescendant') || '');
      return { focus: box.contains(document.activeElement), whole: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, heads: [...box.querySelectorAll('.ws-head')].map((x) => x.textContent.trim()).join(), none: box.querySelector('.ws-none')?.textContent.trim() || '',
        named: !!box.getAttribute('aria-label') && !!(inp.getAttribute('aria-label') || inp.placeholder) && list?.getAttribute('role') === 'listbox' && !!list.getAttribute('aria-label'), active: act?.getAttribute('aria-selected') === 'true' ? act.querySelector('.ws-row-t')?.textContent.trim() : null,
        rows: [...box.querySelectorAll('[role=option]')].map((x) => ({ kind: x.dataset.kind, ws: x.dataset.ws, title: x.querySelector('.ws-row-t')?.textContent.trim(), key: x.querySelector('.ws-row-key')?.textContent.trim() || null })) };
    };
    window.composed$ = [];
    window.overdub.ui.on('agent:compose', (d) => window.composed$.push(`${d.text} ${d.send}`));
  });
  // walk to the row, as a person does, and press Enter on it
  const go = async (query, row) => {
    await E((q) => window.overdub.find.open({ query: q }), query);
    await frames(page);
    const at = await E((r) => window.find$().rows.findIndex((x) => Object.entries(r).every(([k, v]) => x[k] === v)), row);
    for (let i = 0; i < at; i++) await key('ArrowDown');
    const active = await E(() => window.find$().active);
    await key('Enter');
    await until(() => !window.find$());
    return at >= 0 ? active : null;
  };

  /* -------- one studio: whoever had the simple view gets the full one, and is told once */
  const one = await E((ids) => ({ view: window.overdub.ui.workspace.view(), saved: JSON.parse(localStorage.getItem('overdub:workspace')).view, put: window.put$(), said: window.toasts$().filter((t) => /^One studio now: /.test(t)).length, once: localStorage.getItem('overdub:start.merged'), missing: ids.filter((id) => !window.overdub.ui.panels.has(id)), tabs: ['mixer', 'pianoroll', 'drumgrid', 'history'].every((t) => window.vis$(document.getElementById('ew-tab-' + t))) }), PANELS);
  T.ok(one.view === 'full' && one.saved === 'full' && !one.put && one.said === 1 && one.once === '1' && !one.missing.length && one.tabs, `a saved simple view opens the full studio, nothing put away, and says so once; every panel Find names exists (${JSON.stringify(one)})`);

  /* -------- Find */
  const h0 = await E(() => { document.querySelector('.ar-welcome-x')?.click(); return window.overdub.store.history.length; });
  await E(() => window.btn$('.ws-find-btn').focus());
  await key(`${MOD}+KeyK`);
  await until(() => window.find$()?.focus);
  const map = await E(() => ({ ...window.find$(), expanded: window.btn$('.ws-find-btn').getAttribute('aria-expanded') }));
  T.ok(map.focus && map.whole && map.named && map.expanded === 'true' && map.heads === 'Make,Sound,Balance,Song,Recording,Agent,Files,Layout' && map.rows.length === 21 && map.rows.every((r) => r.kind === 'go'),
    `⌘K opens Find, a named dialog, field and list, focused and whole on screen; empty, it maps the studio (${map.rows.length} places under ${map.heads})`);
  await key('Escape');
  const back = await until(() => !window.find$() && document.activeElement === window.btn$('.ws-find-btn') && document.activeElement.getAttribute('aria-expanded') === 'false');
  await E(() => window.btn$('.ws-find-btn').click());
  await page.keyboard.type('piano');
  await frames(page);
  const piano = await E(() => window.find$());
  await key('Enter');
  const notes = await until(() => !window.find$() && window.overdub.ui.active('bottom') === 'pianoroll' && window.overdub.ui.isOpen('bottom'));
  T.ok(back && piano.rows[0].ws === 'notes' && piano.active === piano.rows[0].title && piano.rows.at(-1).title === 'Ask Claude: “piano”' && notes, `Esc gives focus back to its button; "piano", Enter goes to Notes, and the last row asks Claude (${piano.rows.slice(0, 3).map((r) => r.title).join(', ')})`);
  const loop0 = await E(() => !!window.overdub.store.get().loop?.on);
  const did = await go('loop', { kind: 'do', key: 'L' });
  const loop1 = await E(() => !!window.overdub.store.get().loop?.on);
  const pointed = await go('loop', { kind: 'go', ws: 'loop' }) && await until(() => /\bloop\b/.test(document.querySelector('.ws-pointed')?.closest('[data-feature]')?.dataset.feature || ''));
  T.ok(did && loop1 !== loop0 && pointed && await E((n) => window.overdub.store.history.length - n, h0) === 1, `"loop": Do turns it ${loop1 ? 'on' : 'off'}, Go to points at its button, and only the loop is an undo step (${did})`);

  // a sound, with the Browser closed: the trial must not be the Browser's, which ends when its pane isn't showing
  const pick = await E(() => { const o = window.overdub, t = o.store.get().tracks.find((x) => x.kind === 'instrument'), d = o.devices.listDevices().find((x) => x.kind === 'instrument' && x.name && x.id !== t.instrument?.device); o.ui.setOpen('left', false); o.ui.select({ track: t.id }); return { track: t.id, device: d.id, name: d.name }; });
  await go(pick.name, { kind: 'sound', title: pick.name });
  await until(() => window.overdub.sounds.trying());
  await frames(page, 4);
  const trying = await E(() => window.overdub.sounds.trying());
  const words = await E(() => ['reverb', 'church', 'convolution'].every((w) => window.overdub.find.search(w).some((r) => r.id === 'sound:core.rooms')));
  T.ok(trying?.track === pick.track && trying.device === pick.device && words, `a sound's row tries it on the track, Browser closed or not; Echo Chamber comes up for what it is (${JSON.stringify(trying)})`);

  // no match: the one row asks Claude, and ⌘Enter sends it
  await E(() => window.overdub.find.open({ query: 'zzqx' }));
  await frames(page);
  const none = await E(() => window.find$());
  await key(`${MOD}+Enter`);
  const sent = await until(() => !window.find$() && window.composed$.join() === 'zzqx true');
  await until(() => !window.overdub.agent.busy);
  await E(() => window.overdub.find.open({ query: 'piano' }));   // (with matches too, whatever row is lit)
  await frames(page);
  await key(`${MOD}+Enter`);
  const past = await until(() => !window.find$() && window.composed$.join() === 'zzqx true,piano true');
  T.ok(none.none === 'Nothing called that. Ask Claude where it is.' && none.rows.map((r) => r.kind).join() === 'ask' && sent && past, `nothing called that: it says so, and ⌘Enter asks Claude, as it does over matches (${none.none})`);
  await until(() => !window.overdub.agent.busy);

  /* -------- the agent: "where is the mixer" shows it */
  await E(() => { window.said$ = ''; window.overdub.agent.on('text', (e) => { window.said$ += e?.delta || ''; }); });
  await page.fill('.ag-input', 'where is the mixer');
  await page.press('.ag-input', 'Enter');
  const shown = await until(() => window.overdub.ui.active('bottom') === 'mixer' && /under the song/.test(window.said$));
  T.ok(shown && !await E(() => window.overdub.tools.list().includes('workspace')), `"where is the mixer" shows it and says where ("${await E(() => window.said$.trim())}"); with nothing put away, there's no workspace tool`);

  /* -------- the simple view, kept for one release: a key brings its part in, and Full studio is one click */
  await E(() => { window.overdub.ui.workspace.setView('simple'); document.activeElement?.blur?.(); document.querySelector('.ar-scroll').focus(); });
  const simple = await E(() => window.put$() > 1 && !window.vis$(document.querySelector('.tp-loop')));
  await key('KeyL');
  const revealed = await until(() => window.vis$(document.querySelector('.tp-loop')) && [...document.querySelectorAll('[role=status]')].some((n) => /^Loop is in your studio now\./.test(n.textContent.trim())));
  await E(() => [...document.querySelectorAll('button')].find((b) => window.vis$(b) && b.textContent.trim() === 'Full studio').click());
  const full = await until(() => window.overdub.ui.workspace.view() === 'full' && !/ws-off-/.test(document.documentElement.className) && JSON.parse(localStorage.getItem('overdub:workspace')).view === 'full');
  T.ok(simple && revealed && full, `the simple view puts parts away, L brings the Loop in with a note, and Full studio brings everything back (${[simple, revealed, full]})`);

  /* -------- narrow windows and a phone */
  const over = [];
  for (const width of [641, 800, 899]) {
    await page.setViewportSize({ width, height: 800 });
    await frames(page);
    over.push(...await E(() => {
      const kill = document.querySelector('.tp-kill'), k = kill?.getBoundingClientRect();
      if (!k?.width) return [`${innerWidth}: no All off`];
      return [...document.querySelectorAll('.ew-top button, .ew-top input, .ew-top a')].filter((e) => e !== kill && window.vis$(e)).filter((e) => { const b = e.getBoundingClientRect(); return b.left < k.right - 0.5 && k.left < b.right - 0.5 && b.top < k.bottom - 0.5 && k.top < b.bottom - 0.5; }).map((e) => `${innerWidth}: ${e.className}`);
    }));
  }
  T.ok(!over.length, `at 641, 800 and 899 px nothing in the top bar covers All off (${over.join(', ') || 'clear'})`);
  await page.setViewportSize({ width: 390, height: 844 });
  await frames(page);
  const small = await E(() => ({ wide: document.documentElement.scrollWidth, off: ['.tp-title', '.tp-play', '.tp-rec', '.sm-btn'].filter((s) => { const r = window.btn$(s)?.getBoundingClientRect(); return !r || r.left < 0 || r.right > innerWidth; }) }));
  await page.click('.ew-region-top .sm-btn');
  await page.locator('.sm-i', { hasText: 'Find anything' }).click();
  const opened = await until(() => window.find$()?.focus && window.find$().whole);
  // (missed once on the CI machine and never here: what was on screen instead, so the next miss says why)
  const instead = opened ? '' : await E(() => { const b = document.querySelector('.ws-findpop'), r = b?.getBoundingClientRect(); return `; Find ${b ? `at ${[r.left, r.top, r.right, r.bottom].map(Math.round)} of ${innerWidth}x${innerHeight}` : 'is shut'}, the Song menu ${document.querySelector('.sm-i') ? 'open' : 'shut'}, focus on ${document.activeElement?.outerHTML.slice(0, 120)}`; });
  await key('Escape');
  const home = await until(() => !window.find$() && /sm-btn|ws-find-btn/.test(document.activeElement?.className) && window.vis$(document.activeElement));
  T.ok(small.wide <= 390 && !small.off.length && opened && home, `on a phone the title, Play, Record and Song fit, Song › Find anything opens it with focus inside, and Esc gives focus back (${JSON.stringify(small)}, ${opened}, ${home}${instead})`);
  const errs = pageErrors(errors).filter((e) => !/net::|AudioContext was not allowed/.test(e));
  T.ok(!errs.length, `no page or console errors ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  T.ok(false, 'find test threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
