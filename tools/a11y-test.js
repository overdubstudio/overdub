// Keyboard, touch and assistive-tech checks for the studio [ui], in one desktop studio and one phone: Enter presses the
// focused button and Space is the transport's, whatever the mouse last clicked (a text field still types it, an open
// menu owns it, a take counting in takes it back); tabs and menus take arrow keys; popovers and the "?" sheet take
// focus, keep it and give it back; clips and notes are reached, moved, renamed and deleted from the keyboard; single-key
// shortcuts can be switched off; every control on the first screen has a name; the "Take one" coach keeps focus and
// announces each step; reduced motion holds still; the panels' modules are fetched together. On the phone a touch hold
// opens the clip's menu (iOS sends no contextmenu) and the agent sheet is a modal dialog. (Find anything's own focus
// and names are tools/find-test.js.)
//   node tools/a11y-test.js
import { tally } from './pw.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('a11y');
const S = await oneStudio();
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const ours = (errors) => pageErrors(errors).filter((e) => !/net::ERR|AudioContext|getUserMedia|NotAllowedError|NotFoundError/.test(e));
// what the pages below are asked, by name
const HELP = () => {
  window.q$ = {
    until: async (f, ms = 3000) => { const end = performance.now() + ms; while (!f() && performance.now() < end) await new Promise((r) => setTimeout(r, 10)); return !!f(); },
    playing: () => !!window.overdub.engine.playing,
    stop: () => { const e = window.overdub.engine; if (e.playing) e.stop(); e.seek(0); },
    clips: () => window.overdub.store.get().tracks.reduce((a, t) => a + t.clips.length, 0),
    menu: () => document.querySelector('.ek-pop[role=menu]'),
    unnamed: () => {
      const nameOf = (e) => { const lb = e.getAttribute('aria-labelledby'); if (lb) return lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim(); return (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.querySelector?.('img[alt]')?.alt || (e.labels && e.labels[0]?.textContent) || e.getAttribute('placeholder') || '').trim(); };
      const vis = (e) => { if (!e.getClientRects().length || e.closest('[inert]')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden'; };
      return [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=slider], [role=spinbutton]')].filter(vis).filter((e) => !nameOf(e)).map((e) => e.outerHTML.slice(0, 80));
    },
  };
};

try {
  /* ======================================================================== desktop */
  const { page, errors } = await S.fresh('demo', { init: HELP });
  page.setDefaultTimeout(10000);
  const E = (fn, arg) => page.evaluate(fn, arg);
  const key = (k) => page.keyboard.press(k);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 4000 }).then(() => true, () => false);
  const boot = await E(() => { const at = (re) => performance.getEntriesByType('resource').find((r) => re.test(r.name)); return { last: at(/\/src\/analytics\.js$/)?.startTime, second: at(/\/src\/ui\/arranger\.js$/)?.responseEnd, unnamed: window.q$.unnamed() }; });
  T.ok(boot.last < boot.second + 5, `the panels' modules are fetched together: the last is asked for before the second has arrived (${Math.round(boot.last)} < ${Math.round(boot.second)} ms)`);
  T.ok(!boot.unnamed.length, `every control on the first screen has a name (${boot.unnamed.slice(0, 4).join(' | ') || 'all'})`);
  await E(async () => { document.querySelector('.ar-welcome-x')?.click(); await window.overdub.engine.start(); });

  /* -------- Enter presses the focused control; Space is the transport's */
  const toggle = async (k) => {
    await E(() => { window.q$.stop(); document.querySelector('.ew-toggles button[aria-label="Agent (A)"]').focus(); window.__was = window.overdub.ui.isOpen('right'); });
    await key(k);
    return E(async (k) => { await window.q$.until(() => (k === 'Space' ? window.q$.playing() : window.overdub.ui.isOpen('right') !== window.__was)); return `${window.overdub.ui.isOpen('right') !== window.__was ? 'pressed' : 'left'} ${window.q$.playing() ? 'playing' : 'still'}`; }, k);
  };
  const pressed = [await toggle('Enter'), await toggle('Space')];
  T.ok(pressed.join() === 'pressed still,left playing', `on a focused button, Enter presses it and Space plays the song (${pressed})`);
  await E(() => { window.q$.stop(); window.overdub.engine.seek(4); [...document.querySelectorAll('.ew-region-bottom > .ew-tabs [role=tab]')].find((x) => x.getAttribute('aria-selected') !== 'true').focus(); });
  await key('Enter');
  const tab = async () => E(() => { const a = document.activeElement, all = [...a.closest('.ew-tabs').querySelectorAll('[role=tab]')]; return { on: a.getAttribute('aria-selected') === 'true', name: a.textContent, stops: all.filter((t) => t.tabIndex === 0).length, beat: window.overdub.engine.beat }; });
  const t0 = await tab();
  await key('ArrowRight');
  const t1 = await tab();
  T.ok(t0.on && Math.abs(t0.beat - 4) < 1e-6 && t1.on && t1.name !== t0.name && t1.stops === 1, `Enter on a tab selects it (the playhead stays), → walks to the next, one tab stop per strip (${t0.name} → ${t1.name})`);

  // after a mouse click the control keeps focus: Space still plays and stops, and neither presses nor changes it
  await E(() => {
    const o = window.overdub, t = o.store.get().tracks.find((x) => x.kind === 'instrument');
    o.ui.select({ track: t.id, clip: t.clips[0].id, notes: [], range: null });
    o.ui.show('inspector');
    const d = document.createElement('div');
    d.id = 'probe';
    d.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:99999;display:flex;gap:16px;background:#fff';
    d.innerHTML = '<input type="checkbox" id="p-box"><details><summary id="p-sum">more</summary>x</details><input id="p-text"><div role="menu"><button role="menuitem" id="p-item">item</button></div>';
    document.body.append(d);
    window.__n = 0;
    d.querySelector('#p-item').addEventListener('click', () => { window.__n++; });
    window.look$ = (sel) => { const el = document.querySelector(sel); return JSON.stringify([document.activeElement === el, el.checked, el.value, el.closest('details')?.open, window.__n]); };
    window.rec$ = () => window.overdub.input.recorder.state;
  });
  await frames(page);
  const wrong = [];
  for (const [sel, after] of [['select.in-in', 'Escape'], ['input.in-range[aria-label="Level"]'], ['#p-box'], ['#p-sum']]) {
    await E(() => window.q$.stop());
    await page.locator(sel).first().click();
    if (after) await key(after);
    const was = await E((s) => window.look$(s), sel);
    await key('Space');
    const played = await until(() => window.q$.playing());
    await key('Space');
    const stopped = await until(() => !window.q$.playing());
    const is = await E((s) => window.look$(s), sel);
    if (!was.startsWith('[true') || !played || !stopped || is !== was) wrong.push(`${sel}: ${played}, ${stopped}, ${was} → ${is}`);
  }
  T.ok(!wrong.length, `after a mouse click on a select, a slider, a checkbox or a summary, Space plays and stops and leaves the control as it was (${wrong.join('; ') || 'all four'})`);

  // R from a clicked select counts a take in (no type-ahead); an open menu owns Space, but not while a take counts in
  await page.locator('select.in-in').first().click();
  await key('Escape');
  const sel0 = await E(() => window.look$('select.in-in'));
  await key('KeyR');
  const counts = await until(() => window.rec$() === 'count');
  await key('KeyR');
  const off = await until(() => window.rec$() === 'idle');
  T.ok(counts && off && await E(() => window.look$('select.in-in')) === sel0, `R from a clicked select counts a take in, R again calls it off, and the select keeps its value (${counts}, ${off})`);
  await E(() => { window.q$.stop(); document.querySelector('#p-item').focus(); });
  await key('Space');
  const item = [await until(() => window.__n === 1), await E(() => window.q$.playing())];
  await key('KeyR');
  await until(() => window.rec$() === 'count');
  await key('Space');
  item.push(await until(() => window.rec$() === 'idle'), await E(() => window.__n));
  await page.click('#p-text');
  await page.keyboard.type('a b');
  item.push(await E(() => `${document.querySelector('#p-text').value} ${window.q$.playing()}`));
  T.ok(item.join() === 'true,false,true,1,a b false', `Space picks an open menu's item, but calls off a take counting in; in a text field it types (${item})`);
  await E(() => document.querySelector('#probe').remove());

  /* -------- the lanes: a clip cursor, its menu, rename, delete, open */
  await E(() => { const o = window.overdub; o.ui.select({ track: null, clip: null, notes: [], range: null }); o.ui.state.focus = 'mixer'; document.querySelector('.ar-scroll').focus(); });
  await key('ArrowRight');
  const c1 = await E(async () => { const live = () => document.querySelector('.ar .sr-only[aria-live]')?.textContent || ''; await window.q$.until(() => /Track .+, clip/.test(live())); return { focus: window.overdub.ui.state.focus, sel: window.overdub.ui.state.selection, said: live() }; });
  await key('ArrowDown');
  const c2 = await E(() => window.overdub.ui.state.selection.track);
  T.ok(c1.focus === 'arranger' && c1.sel.clip && /Track .+, clip .+, bars? \d/.test(c1.said) && c2 && c2 !== c1.sel.track, `focus in the lanes arms their keys: → picks a clip and says which ("${c1.said}"), ↓ goes to the track below`);
  await key('ArrowLeft'); await key('ArrowRight');
  await key('Shift+F10');
  const cur = await E(() => ({ clip: window.overdub.ui.state.selection.clip, first: window.q$.menu()?.contains(document.activeElement) && document.activeElement.textContent }));
  await key('End');
  const last = await E(() => document.activeElement.textContent);
  await key('Escape');
  const back = await E(() => !window.q$.menu() && document.activeElement === document.querySelector('.ar-scroll'));
  T.ok(cur.clip && cur.first && last !== cur.first && /Delete/.test(last) && back, `Shift+F10 opens the clip's menu with focus in it, End goes to its last row, Esc gives focus back (${cur.first} → ${last}, ${back})`);
  await key('F2');
  const renaming = await E(() => document.activeElement?.classList.contains('ar-clipinput'));
  await key('Escape');
  const n0 = await E(() => { document.querySelector('.ar-scroll').focus(); return window.q$.clips(); });
  await key('Delete');
  const n1 = await E(() => window.q$.clips());
  await key(`${MOD}+KeyZ`);
  const n2 = await E(() => { const o = window.overdub; o.ui.select({ clip: null }); document.querySelector('.ar-scroll').focus(); return window.q$.clips(); });
  await key('ArrowRight');
  await key('Enter');
  const ed = await until(() => /pianoroll|drumgrid/.test(window.overdub.ui.active('bottom')));
  T.ok(renaming && n1 === n0 - 1 && n2 === n0 && ed, `F2 renames the clip, Delete removes it, undo brings it back, Enter opens its editor (${[renaming, n0, n1, n2, ed]})`);

  /* -------- the piano roll (chromatic: Scale lock off; panes-test checks it on) */
  await E(() => {
    const o = window.overdub;
    o.input.qwerty.setScaleLock(false);
    const t = o.store.get().tracks.find((x) => x.clips.some((c) => c.notes?.length > 2) && !/drum|beat/i.test(x.name + x.instrument?.device)), c = t.clips.find((x) => x.notes?.length > 2);
    o.ui.select({ track: t.id, clip: c.id, notes: [] });
    o.ui.show('pianoroll');
    window.notes$ = () => [...o.ui.state.selection.notes].map((id) => o.store.findClip(c.id).clip.notes.find((n) => n.id === id)?.p).join();
  });
  await frames(page);
  await E(() => document.querySelector('.pr-scroll').focus());
  await key('Alt+ArrowRight');
  const p0 = await E(() => window.notes$());
  await key('ArrowUp');
  const p1 = await E(() => window.notes$());
  await key('Alt+Shift+ArrowRight');
  const p2 = await E(() => window.notes$().split(',').length);
  T.ok(/^\d+$/.test(p0) && +p1 === +p0 + 1 && p2 === 2, `in the piano roll Alt+→ picks a note, ↑ moves it a semitone, Alt+Shift+→ adds the next (${p0} → ${p1}, ${p2} picked)`);

  /* -------- popovers take focus and give it back */
  const popover = async (sel, open) => {
    await E((s) => document.querySelector(s).focus(), sel);
    await key(open);
    const a = await E(async () => { const p = () => document.querySelector('.ew-pop, .band-pop'); await window.q$.until(() => p()?.contains(document.activeElement)); return { in: !!p()?.contains(document.activeElement), at: document.activeElement.textContent }; });
    await key(sel === '.sm-btn' ? 'ArrowDown' : 'ArrowRight');
    const moved = await E((at) => document.activeElement.textContent !== at, a.at);
    await key('Escape');
    return [a.in, moved, await E((s) => window.q$.until(() => !document.querySelector('.ew-pop, .band-pop') && document.activeElement === document.querySelector(s)), sel)].join();
  };
  const song = await popover('.sm-btn', 'Enter'), band = await popover('.ar-scroll', 'Shift+KeyB');
  T.ok(song === 'true,true,true' && band === 'true,true,true', `the Song menu and the band picker take focus, move with the arrows, and Esc gives it back (${song}; ${band})`);

  /* -------- "?" keeps Tab inside and owns its keys; single-key shortcuts can be switched off */
  await E(() => { window.q$.stop(); document.activeElement?.blur?.(); });
  await key('Shift+Slash');
  await page.waitForSelector('.tpk #tpk-single');
  const inside = [];
  for (const k of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) { await key(k); inside.push(await E(() => !!document.activeElement?.closest('.tpk'))); }
  const loop = () => E(() => window.overdub.store.get().loop.on);
  const l0 = await loop();
  await key('KeyL');
  const behind = await loop();
  await E(() => document.querySelector('#tpk-single').focus());
  await key('Space');
  const sw = await E(() => ({ on: document.querySelector('#tpk-single').checked, kept: JSON.parse(localStorage.getItem('overdub:keys')).single, playing: window.q$.playing() }));
  await key('Escape');
  const closed = await until(() => !document.querySelector('.tpk'));
  await E(() => document.activeElement?.blur?.());
  await key('KeyL');
  const lOff = await loop();
  await E(() => window.overdub.ui.keys.single(true));
  await key('KeyL');
  const lOn = await loop();
  T.ok(inside.every(Boolean) && behind === l0 && closed, `Tab stays inside the "?" sheet both ways, the studio's keys do nothing behind it, and Esc closes it (${inside.map((x) => (x ? 'in' : 'OUT')).join(' ')})`);
  T.ok(sw.on === false && sw.kept === false && !sw.playing && lOff === l0 && lOn !== l0, `Space on its switch turns single-key shortcuts off (remembered): L does nothing, and on again it loops (${JSON.stringify(sw)}, ${[l0, lOff, lOn]})`);

  /* -------- the coach keeps focus and talks */
  await E(() => { window.q$.stop(); window.overdub.onboard.start({ force: true, restart: true }); });
  await page.waitForSelector('.ob .ob-skip');
  await E(() => document.querySelector('.ob .ob-skip').focus());
  await key('Enter');
  const ob = await E(async () => { const say = () => document.querySelector('.ob .ob-live')?.textContent || '', title = () => document.querySelector('.ob .ob-t')?.textContent; await window.q$.until(() => say().startsWith(title()) && document.activeElement?.classList.contains('ob-t')); return { step: window.overdub.onboard.step, focus: document.activeElement?.className, said: say().startsWith(title()) && say().length > title().length, live: document.querySelectorAll('.ob [aria-live]').length, playing: window.q$.playing() }; });
  await E(() => window.overdub.onboard.stop());
  T.ok(ob.step === 'take' && ob.focus === 'ob-t' && ob.said && ob.live === 1 && !ob.playing, `Enter on the coach's Skip moves it on, with focus on the new step's title and the step announced once (${JSON.stringify(ob)})`);

  /* -------- reduced motion: loops stop, pseudo-elements included */
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await E(() => { const b = document.createElement('div'); b.innerHTML = '<span class="ag-chip-live"><span class="ag-chip-i">◌</span></span><span class="sk-live">Rolling</span>'; document.body.append(b); const a = [getComputedStyle(b.querySelector('.ag-chip-i')), getComputedStyle(b.querySelector('.sk-live'), '::before')].map((c) => `${parseFloat(c.animationDuration) < 0.01} ${c.animationIterationCount}`); b.remove(); return a.join(); });
  T.ok(still === 'true 1,true 1', `reduced motion stops the spinner and the "Rolling" pulse (${still})`);
  T.ok(!ours(errors).length, `desktop: no page errors ${ours(errors).slice(0, 3).join(' | ')}`);
  await page.context().close();

  /* ======================================================================== phone: touch */
  const ph = await S.fresh('demo', { width: 390, height: 844, hasTouch: true, isMobile: true, init: HELP });
  const P = (fn, arg) => ph.page.evaluate(fn, arg);
  await P(() => document.querySelector('.ar-welcome-x')?.click());
  const held = await P(async () => {
    const el = document.querySelector('.ar-scroll'), r = el.getBoundingClientRect(), z = window.overdub.ui.state.zoom, p = window.overdub.store.get();
    let at = null, native = 0;
    p.tracks.forEach((t, i) => { for (const c of t.clips) { const x = r.left + c.start * z.pxPerBeat - el.scrollLeft + Math.min(30, c.length * z.pxPerBeat / 2), y = r.top + (i + 0.6) * z.trackH - el.scrollTop; if (!at && x > r.left + 4 && x < r.right - 4 && y > r.top + 4 && y < r.bottom - 4) at = { x, y }; } });
    if (!at) return 'no clip on screen';
    window.addEventListener('contextmenu', () => { native++; }, true);
    const o = { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y, button: 0, buttons: 1 };
    el.dispatchEvent(new PointerEvent('pointerdown', o));
    const early = !!window.q$.menu();   // (a hold, not a touch)
    await window.q$.until(() => window.q$.menu());
    el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
    const n = window.q$.clips(), items = [...(window.q$.menu()?.querySelectorAll('[role=menuitem]') || [])];
    items.find((b) => /Delete/.test(b.textContent))?.click();
    const out = { early, native, dup: items.some((b) => /Duplicate/.test(b.textContent)), gone: n - window.q$.clips() };
    window.overdub.store.undo();
    return out;
  });
  T.ok(JSON.stringify(held) === '{"early":false,"native":0,"dup":true,"gone":1}', `phone: a touch held on a clip opens its menu with no contextmenu event, and Delete in it works (${JSON.stringify(held)})`);
  await P(() => { const u = window.overdub.ui; u.setOpen('right', false); u.setOpen('left', false); document.querySelector('.ew-t-panelRight').focus(); });
  const sheet = () => P(() => { const b = document.querySelector('.ew-region-right'), a = document.activeElement; return { open: window.overdub.ui.isOpen('right'), role: b.getAttribute('role'), modal: b.getAttribute('aria-modal'), label: b.getAttribute('aria-label'), inert: ['.ew-top', '.ew-main'].every((s) => document.querySelector(s).inert), in: b.contains(a), toggle: a === document.querySelector('.ew-t-panelRight') }; });
  await ph.page.keyboard.press('Enter');
  await P(() => window.q$.until(() => document.querySelector('.ew-region-right').contains(document.activeElement)));
  const s1 = await sheet();
  for (let i = 0; i < 3; i++) await ph.page.keyboard.press('Shift+Tab');
  const escaped = await P(() => !!document.activeElement?.closest?.('.ew-top, .ew-main'));
  await P(() => document.querySelector('.ew-region-right [role=tab][aria-selected=true]').focus());
  await ph.page.keyboard.press('Escape');
  await P(() => window.q$.until(() => document.activeElement === document.querySelector('.ew-t-panelRight')));
  const s2 = await sheet();
  T.ok(s1.open && s1.role === 'dialog' && s1.modal === 'true' && s1.label === 'Agent' && s1.inert && s1.in && !escaped && !s2.open && !s2.role && !s2.inert && s2.toggle, `phone: the agent sheet is a named modal dialog that takes focus, keeps it and gives it back on Esc (${JSON.stringify([s1, escaped, s2])})`);
  const un = await P(() => window.q$.unnamed());
  T.ok(!un.length && !ours(ph.errors).length, `phone: every control on the first screen has a name, and no page errors (${[...un, ...ours(ph.errors)].slice(0, 3).join(' | ') || 'none'})`);
} catch (e) {
  T.ok(false, 'a11y test threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
