// Keyboard, touch and assistive-tech checks for the studio [ui]: Enter presses the focused button (not the transport)
// and checks a checkbox; Space is the transport's whatever the mouse last clicked (a button, select, range, checkbox,
// link, summary) and through a take, a text field still types it, and an open modal or menu owns it only while no take
// runs; so are R and Esc (a clicked select doesn't type-ahead on R); tabs and menus take arrow keys, popovers take focus and give it back, the "?" sheet keeps Tab inside,
// clips and notes can be reached from the keyboard, a touch hold opens the clip and track menus (iOS sends no
// contextmenu), the inspector deletes and duplicates without a gesture, reduced motion holds still, toasts with an
// action wait, single-letter keys can be switched off, labels name their track, and the "Take one" coach keeps focus,
// announces each step and fits a phone. Also: the panels' modules are fetched together, not one after another. And the
// studio's Find anything: every control on its first screen has a name, its note is a status line, and Find opens
// from the keyboard with focus inside, a combobox over a named listbox, and gives focus back on Esc, on a desktop and a
// phone. And edits without a mouse or a screen: the Beat grid's squares and the piano roll's notes, from the arranger and
// back, each change said.
//   node tools/a11y-test.js      (screenshots: tools/.out/a11y-*.png)
import path from 'node:path';
import { open, tally, OUTDIR } from './pw.js';

const T = tally('a11y');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ignorable = (e) => /Failed to load resource|favicon|net::ERR|fonts\.g|AudioContext|getUserMedia|NotAllowedError|NotFoundError/.test(e);
// Each block below is a studio of its own (its own server and browser, nothing shared but the helpers), so they run in
// four lanes at once, one after another in a lane (the space block, the longest, in one of its own): each block's lines
// are held and said in the file's order at the end.
const blocks = [];
const LANES = [[5], [0, 3, 1], [2, 6], [4, 7]];   // desktop, coach, coach by keyboard, band picker, phone, space, find, edits

/* ======================================================================== desktop: keyboard */
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo' });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(400);
  const E = (fn, arg) => page.evaluate(fn, arg);
  const playing = () => E(() => !!overdub.engine.playing);
  const stopAll = () => E(() => { if (overdub.engine.playing) overdub.engine.stop(); overdub.engine.seek(0); });
  await E(() => document.querySelector('.ar-welcome-x')?.click());

  /* -------- boot: the panels' graphs are fetched together */
  const boot = await E(() => {
    const rs = performance.getEntriesByType('resource');
    const at = (re) => rs.find((r) => re.test(r.name));
    const a = at(/\/src\/ui\/transport\.js$/), b = at(/\/src\/ui\/onboard\.js$/), c = at(/\/src\/analytics\.js$/), arr = at(/\/src\/ui\/arranger\.js$/);
    return { a: a?.startTime, b: b?.startTime, c: c?.startTime, arrEnd: arr?.responseEnd, loading: document.querySelectorAll('.ew-loading').length };
  });
  T.ok(boot.a != null && boot.c != null && boot.c < boot.arrEnd + 5, `the last module (analytics.js) is requested before the second (arranger.js) has arrived: all at once (${Math.round(boot.c - boot.a)} ms after transport.js; arranger.js done at +${Math.round(boot.arrEnd - boot.a)} ms)`);
  T.ok(boot.loading === 0, 'the "Setting up the room…" placeholders are gone once the studio is ready');
  // (a key added with first: true goes to the front of the list whenever it's added: Start a song's Space on its hum
  // step is one, so the order that says when a key was registered is the rest of them)
  T.ok(await E(() => { const ks = overdub.ui.keys.list().filter((k) => !k.first); return ks.findIndex((k) => k.key === 'KeyZ' && k.mod === 'mod') < ks.findIndex((k) => k.key === 'Space'); }), '⌘Z is registered before the panels load');

  /* -------- Enter presses the focused button, never the transport (issue: the key handler took it first); Space is the
     transport's whatever has focus, outside a text field (the Space block at the end, after mouse clicks) */
  await stopAll();
  const toggle = async (key) => {
    await E(() => document.querySelector('.ew-toggles button[aria-label="Agent (A)"]').focus());
    const before = await E(() => overdub.ui.isOpen('right'));
    await page.keyboard.press(key);
    await sleep(120);
    return { flipped: (await E(() => overdub.ui.isOpen('right'))) !== before, playing: await playing() };
  };
  let r = await toggle('Enter');
  T.ok(r.flipped && !r.playing, `Enter on the focused "Agent (A)" toggle presses it (${JSON.stringify(r)})`);
  r = await toggle('Space');
  T.ok(!r.flipped && r.playing, `Space on it plays the song and leaves the toggle alone: Space is the transport's (${JSON.stringify(r)})`);
  await stopAll();
  const beat0 = await E(() => { overdub.engine.seek(4); return overdub.engine.beat; });
  await E(() => { const t = [...document.querySelectorAll('.ew-region-bottom > .ew-tabs [role=tab]')].find((x) => x.getAttribute('aria-selected') !== 'true'); t.dataset.probe = '1'; t.focus(); });
  await page.keyboard.press('Enter');
  await sleep(120);
  const tab = await E(() => ({ sel: document.querySelector('[data-probe="1"]').getAttribute('aria-selected'), beat: overdub.engine.beat }));
  T.ok(tab.sel === 'true' && Math.abs(tab.beat - beat0) < 1e-6, `Enter on a tab selects it and doesn't send the playhead home (${JSON.stringify(tab)})`);
  // arrows walk the tabs
  const tabs0 = await E(() => [...document.querySelectorAll('.ew-region-bottom > .ew-tabs [role=tab]')].map((t) => t.textContent));
  await page.keyboard.press('ArrowRight');
  await sleep(80);
  const walked = await E(() => ({ dbg: [...document.querySelectorAll('.ew-region-bottom > .ew-tabs [role=tab]')].map((t) => t.textContent + ':' + t.tabIndex + ':' + t.getAttribute('aria-selected')).join(' '), on: document.activeElement.getAttribute('role') === 'tab' && document.activeElement.getAttribute('aria-selected') === 'true', name: document.activeElement.textContent, tabbable: [...document.querySelectorAll('.ew-region-bottom > .ew-tabs [role=tab]')].filter((t) => t.tabIndex === 0).length }));
  T.ok(walked.on && walked.tabbable === 1, `→ on a tab moves to the next one and shows it; one tab stop per strip (${walked.name} of ${tabs0.length}${walked.on && walked.tabbable === 1 ? '' : '; ' + walked.dbg})`);
  await E(() => { document.querySelector('[data-probe="1"]')?.removeAttribute('data-probe'); });
  // a toast's action, by keyboard
  await E(() => { window.__acted = 0; overdub.ui.toast('Probe', { action: { label: 'Do it', run: () => { window.__acted++; } } }); });
  await E(() => [...document.querySelectorAll('.ew-toast button')].at(-1).focus());
  await page.keyboard.press('Enter');
  await sleep(80);
  T.ok((await E(() => window.__acted)) === 1 && !(await playing()), 'Enter on a toast\'s action runs it');
  // Space with nothing focused still plays (the transport keeps its key)
  await E(() => document.activeElement?.blur?.());
  await page.mouse.click(700, 500);
  await E(() => { overdub.engine.seek(0); document.activeElement?.blur?.(); });
  await page.keyboard.press('Space');
  await sleep(300);
  T.ok(await playing(), 'Space with no control focused still plays');
  await page.keyboard.press('Space');
  await sleep(150);
  await stopAll();

  /* -------- keyboard focus arms a panel's keys, and the lanes have a clip cursor */
  await E(() => { overdub.ui.state.focus = 'mixer'; document.querySelector('.ar-scroll').focus(); });
  T.ok((await E(() => overdub.ui.state.focus)) === 'arranger', 'keyboard focus moving into the arranger makes it the focused panel (focusin, not only a click)');
  const vis = await E(() => { const el = document.querySelector('.ar-scroll'); return { fv: el.matches(':focus-visible'), o: getComputedStyle(el).outlineStyle }; });
  T.ok(!vis.fv || vis.o === 'solid', `the lanes show a focus ring when focused from the keyboard (${JSON.stringify(vis)})`);
  await E(() => overdub.ui.select({ track: null, clip: null, notes: [], range: null }));
  await page.keyboard.press('ArrowRight');
  await sleep(120);
  const c1 = await E(() => ({ sel: overdub.ui.state.selection.clip, said: document.querySelector('.ar .sr-only[aria-live]')?.textContent || '' }));
  await sleep(80);
  const said1 = await E(() => document.querySelector('.ar .sr-only[aria-live]')?.textContent || '');
  T.ok(!!c1.sel && /Track .+, clip .+, bars? \d/.test(said1), `→ in the lanes picks a clip and says which ("${said1}")`);
  await page.keyboard.press('ArrowDown');
  await sleep(150);
  const c2 = await E(() => ({ clip: overdub.ui.state.selection.clip, track: overdub.ui.state.selection.track }));
  const t1 = await E((id) => overdub.store.findClip(id)?.track.id, c1.sel);
  T.ok(c2.track && c2.track !== t1, `↓ moves to the track below (${t1} → ${c2.track})`);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
  await sleep(80);
  // the menu from the keyboard, and back
  const cur = await E(() => overdub.ui.state.selection.clip);
  if (cur) {
    await page.keyboard.press('Shift+F10');
    await sleep(150);
    const m = await E(() => { const p = document.querySelector('.ek-pop[role=menu]'); return { open: !!p, label: p?.getAttribute('aria-label'), inside: !!p && p.contains(document.activeElement), item: document.activeElement?.getAttribute('role'), items: p ? [...p.querySelectorAll('[role=menuitem]')].map((b) => b.textContent) : [] }; });
    T.ok(m.open && m.inside && m.item === 'menuitem' && m.items.some((x) => /Delete/.test(x)), `Shift+F10 opens the clip's menu with focus on its first item (${m.label}: ${m.items.length} items)`);
    const f0 = await E(() => document.activeElement.textContent);
    await page.keyboard.press('ArrowDown');
    const f1 = await E(() => document.activeElement.textContent);
    await page.keyboard.press('End');
    const f2 = await E(() => document.activeElement.textContent);
    T.ok(f0 !== f1 && /Delete/.test(f2) && (await E(() => overdub.ui.state.selection.clip)) === cur, `↓ and End move through the menu, and don't move the clip cursor (${f0} → ${f1} → ${f2})`);
    await page.keyboard.press('Escape');
    await sleep(80);
    T.ok(await E(() => !document.querySelector('.ek-pop') && document.activeElement === document.querySelector('.ar-scroll')), 'Esc closes it and focus goes back to the lanes');
    await page.keyboard.press('F2');
    await sleep(80);
    T.ok(await E(() => document.activeElement?.classList.contains('ar-clipinput')), 'F2 renames the clip');
    await page.keyboard.press('Escape');
    const n0 = await E(() => overdub.store.get().tracks.reduce((a, t) => a + t.clips.length, 0));
    await E(() => document.querySelector('.ar-scroll').focus());
    await page.keyboard.press('Delete');
    await sleep(80);
    const n1 = await E(() => overdub.store.get().tracks.reduce((a, t) => a + t.clips.length, 0));
    T.ok(n1 === n0 - 1, `Delete removes the clip under the cursor (${n0} → ${n1})`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyZ' : 'Control+KeyZ');
    await sleep(80);
    await E(() => { overdub.ui.select({ clip: null }); document.querySelector('.ar-scroll').focus(); });
    await page.keyboard.press('ArrowRight');
    await sleep(50);
    await page.keyboard.press('Enter');
    await sleep(200);
    const ed = await E(() => ({ pr: overdub.ui.active('bottom') }));
    T.ok(/pianoroll|drumgrid/.test(ed.pr), `Enter opens the clip in its editor (${ed.pr})`);
  } else T.ok(false, 'a clip under the cursor');

  /* -------- the piano roll from the keyboard (chromatic: Scale lock off; panes-test checks it on) */
  const pr = await E(() => {
    overdub.input.qwerty.setScaleLock(false);
    const t = overdub.store.get().tracks.find((x) => x.clips.some((c) => c.kind === 'notes' && c.notes.length > 2) && !/drum|beat/i.test(x.name + x.instrument?.device));
    const c = t.clips.find((x) => x.kind === 'notes' && x.notes.length > 2);
    overdub.ui.select({ track: t.id, clip: c.id, notes: [] });
    overdub.ui.show('pianoroll');
    return { t: t.id, c: c.id };
  });
  await sleep(200);
  await E(() => document.querySelector('.pr-scroll').focus());
  T.ok((await E(() => overdub.ui.state.focus)) === 'pianoroll', 'tabbing into the piano roll arms its keys (focus is pianoroll)');
  await page.keyboard.press('Alt+ArrowRight');
  await sleep(80);
  const pick = await E((x) => { const ids = [...overdub.ui.state.selection.notes]; const n = overdub.store.findClip(x.c).clip.notes.find((q) => q.id === ids[0]); return { n: ids.length, p: n?.p, id: n?.id }; }, pr);
  T.ok(pick.n === 1, `Alt+→ picks a note (${pick.n} selected)`);
  await page.keyboard.press('ArrowUp');
  await sleep(80);
  const moved = await E((x) => overdub.store.findClip(x.c).clip.notes.find((q) => q.id === x.id)?.p, { ...pr, id: pick.id });
  T.ok(moved === pick.p + 1, `↑ then moves it up a semitone (${pick.p} → ${moved})`);
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await sleep(50);
  T.ok((await E(() => overdub.ui.state.selection.notes.size)) === 2, 'Alt+Shift+→ adds the next note');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyZ' : 'Control+KeyZ');

  /* -------- popovers take focus and give it back; the Song menu takes arrows */
  await E(() => document.querySelector('.sm-btn').focus());
  await page.keyboard.press('Enter');
  await sleep(150);
  const sm = await E(() => { const p = document.querySelector('.ew-pop'); return { open: !!p, label: p?.getAttribute('aria-label'), inside: !!p && p.contains(document.activeElement) }; });
  T.ok(sm.open && sm.inside && sm.label === 'Song', `Enter on Song opens its menu with focus inside, named (${JSON.stringify(sm)})`);
  const s0 = await E(() => document.activeElement.textContent);
  await page.keyboard.press('ArrowDown');
  T.ok((await E(() => document.activeElement.textContent)) !== s0 && !(await playing()), '↓ moves through the Song menu');
  await page.keyboard.press('Escape');
  await sleep(80);
  T.ok(await E(() => !document.querySelector('.ew-pop') && document.activeElement === document.querySelector('.sm-btn')), 'Esc closes it and focus goes back to Song');

  /* -------- "?" keeps Tab inside, and single-letter keys can be switched off */
  await E(() => document.activeElement?.blur?.());
  await page.keyboard.press('Shift+Slash');
  await sleep(250);
  const inside = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); inside.push(await E(() => !!document.activeElement?.closest('.tpk'))); }
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Shift+Tab'); inside.push(await E(() => !!document.activeElement?.closest('.tpk'))); }
  T.ok(inside.every(Boolean), `Tab and Shift+Tab stay inside the "?" sheet (${inside.map((x) => (x ? 'in' : 'OUT')).join(' ')})`);
  const toggleBox = await E(() => !!document.querySelector('.tpk #tpk-single'));
  T.ok(toggleBox, 'the sheet has a "Single-key shortcuts" switch');
  // a modal dialog owns its keys while it's up (no take running): Space checks its checkbox, and Enter does too
  const box = async (key) => { await E(() => document.querySelector('.tpk #tpk-single').focus()); const a = await E(() => document.querySelector('.tpk #tpk-single').checked); await page.keyboard.press(key); await sleep(60); return { flipped: (await E(() => document.querySelector('.tpk #tpk-single').checked)) !== a, single: await E(() => overdub.ui.keys.single() === document.querySelector('.tpk #tpk-single').checked), playing: await playing() }; };
  const bxE = await box('Enter'), bxS = await box('Space');
  T.ok(bxE.flipped && bxE.single && !bxE.playing && bxS.flipped && bxS.single && !bxS.playing, `in the "?" sheet, Enter checks the switch and so does Space, and the song stays stopped (${JSON.stringify({ enter: bxE, space: bxS })})`);
  const l0 = await E(() => overdub.store.get().loop.on);
  await page.keyboard.press('KeyL');
  T.ok((await E(() => overdub.store.get().loop.on)) === l0, 'behind the open sheet, L does nothing');
  await page.keyboard.press('Escape');
  await sleep(250);
  const loop0 = await E(() => overdub.store.get().loop.on);
  await E(() => { overdub.ui.keys.single(false); document.activeElement?.blur?.(); });
  await page.keyboard.press('KeyL');
  await sleep(60);
  const off = await E(() => overdub.store.get().loop.on);
  await E(() => overdub.ui.keys.single(true));
  await page.keyboard.press('KeyL');
  await sleep(60);
  const on = await E(() => overdub.store.get().loop.on);
  T.ok(off === loop0 && on !== loop0, `with single-key shortcuts off, L does nothing; on again, it loops (${loop0} → ${off} → ${on})`);
  T.ok(await E(() => { try { return JSON.parse(localStorage.getItem('overdub:keys')).single === true; } catch { return false; } }), 'the switch is remembered (overdub:keys)');
  if (on !== loop0) await page.keyboard.press('KeyL');

  /* -------- labels that say which track, and a tempo with a value */
  const lab = await E(() => {
    const t = overdub.store.get().tracks[0];
    const row = document.querySelector(`.ar-head[data-track="${t.id}"]`);
    const tp = document.querySelector('.tp-tempo');
    return { mute: row.querySelector('.ar-hb-mute').getAttribute('aria-label'), name: t.name, now: tp.getAttribute('aria-valuenow'), text: tp.getAttribute('aria-valuetext'), tempo: overdub.store.get().tempo };
  });
  T.ok(lab.mute === `Mute: ${lab.name}`, `track buttons name their track ("${lab.mute}")`);
  T.ok(+lab.now === lab.tempo && lab.text === `${lab.tempo} BPM`, `the tempo spin button has a value (${lab.now}, "${lab.text}")`);
  await E(() => { const t = overdub.store.get().tracks.find((x) => x.inserts.length); overdub.ui.select({ track: t.id, clip: null }); overdub.ui.show('rack'); });
  await sleep(400);
  const rx = await E(() => [...document.querySelectorAll('[data-panel="rack"] .rk-x')].map((b) => b.getAttribute('aria-label')));
  T.ok(rx.length > 0 && rx.every((l) => /^Remove .+/.test(l) && l !== 'Remove (Delete)') && new Set(rx).size === rx.length, `each Remove names its device (${rx.slice(0, 3).join(', ')})`);

  /* -------- Sketch's Record view never prints "null" */
  await E(async () => {
    const st = overdub.store;
    const ops = st.get().tracks.filter((t) => t.kind === 'audio').map((t) => ({ type: 'track.set', track: t.id, patch: { arm: false } }));
    st.dispatch([...ops, { type: 'track.add', track: { kind: 'audio', name: 'Gtr', arm: true } }], { by: 'you' });
    try { await overdub.input.audio.open(); } catch { /* fake device */ }
    overdub.ui.show('sketch');
    overdub.input.emit('sketch:mode', 'rec');
  });
  await sleep(500);
  const rec = await E(() => document.querySelector('.sk-recside')?.innerText || '');
  T.ok(rec && !/\bnull\b/.test(rec), `Record view for an armed track with no inserts has no "null" (${rec.replace(/\s+/g, ' ').slice(0, 60)}…)`);

  /* -------- reduced motion: loops stop, pseudo-elements included */
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await E(() => {
    const box = document.createElement('div');
    box.id = 'rm-probe';
    box.innerHTML = '<span class="ag-chip-live"><span class="ag-chip-i">◌</span></span><span class="sk-live">Rolling</span><button class="tp-btn tp-rec on">r</button>';
    document.body.append(box);
  });
  const frames = await E(() => new Promise((res) => {
    const el = document.querySelector('#rm-probe .ag-chip-i'), out = [];
    const tick = () => { out.push(getComputedStyle(el).transform); if (out.length < 12) requestAnimationFrame(tick); else res(out); };
    requestAnimationFrame(tick);
  }));
  T.ok(new Set(frames).size === 1, `reduced motion: the working spinner holds still (${new Set(frames).size} distinct transforms in 12 frames)`);
  const pse = await E(() => { const cs = getComputedStyle(document.querySelector('#rm-probe .sk-live'), '::before'); return { d: cs.animationDuration, n: cs.animationIterationCount }; });
  T.ok(pse.n === '1' && parseFloat(pse.d) < 0.01, `reduced motion reaches ::before ("Rolling" pulse: ${pse.d} × ${pse.n})`);
  await E(() => document.getElementById('rm-probe').remove());
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* -------- a toast with an action waits */
  await E(() => { document.querySelectorAll('.ew-toast').forEach((t) => t.remove()); overdub.ui.toast('Plain'); overdub.ui.toast('With an action', { action: { label: 'Undo', run: () => {} } }); });
  await sleep(4200);
  const ts = await E(() => [...document.querySelectorAll('.ew-toast:not(.out)')].map((t) => t.textContent));
  T.ok(!ts.some((t) => /Plain/.test(t)) && ts.some((t) => /With an action/.test(t)), `after 4 s the plain toast is gone and the one with Undo is still there (${ts.join(' | ')})`);

  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `desktop: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

/* ======================================================================== desktop: the coach keeps focus and talks */
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo&coach' });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await page.waitForSelector('.ob');
  const E = (fn, arg) => page.evaluate(fn, arg);
  const st0 = await E(() => overdub.onboard.step);
  await E(() => document.querySelector('.ob .ob-skip').focus());
  await page.keyboard.press('Enter');
  await sleep(150);
  const a = await E(() => ({ step: overdub.onboard.step, act: document.activeElement?.className, tag: document.activeElement?.tagName, playing: !!overdub.engine.playing }));
  T.ok(a.step !== st0, `Enter on "Skip this step" moves the tour on (${st0} → ${a.step})`);
  T.ok(a.act === 'ob-t' && !a.playing, `focus lands on the new step's title, not <body> (${a.tag}.${a.act})`);
  await sleep(150);
  const said = await E(() => document.querySelector('.ob .ob-live')?.textContent || '');
  const title = await E(() => document.querySelector('.ob .ob-t')?.textContent || '');
  T.ok(said.startsWith(title) && said.length > title.length, `the step is announced in a live region that lasts ("${said.slice(0, 70)}…")`);
  T.ok(await E(() => document.querySelectorAll('.ob [aria-live]').length === 1), 'one live region in the card, not one per paint');
  await E(() => { const k = document.querySelector('.ob .ob-skip'); window.__skips = 0; k.addEventListener('click', () => { window.__skips++; }); k.focus(); });
  await page.keyboard.press('Space');
  await sleep(300);
  const b = await E(() => ({ skips: window.__skips, playing: !!overdub.engine.playing }));
  T.ok(b.skips === 0 && b.playing, `Space on Skip plays the song and doesn't skip: Space is the transport's, Enter the button's (${JSON.stringify(b)})`);
  await E(() => { if (overdub.engine.playing) overdub.engine.stop(); overdub.engine.seek(0); });
  // the shortcut to the card
  await E(() => document.querySelector('.ar-scroll').focus());
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+KeyT' : 'Control+Alt+KeyT');
  T.ok(await E(() => document.activeElement?.classList.contains('ob-t')), '⌘⌥T takes focus to the tour card');

  // holding a variation card is a preview, not a kept take: the tour waits on 'pick'
  await E(() => overdub.onboard.start({ force: true, restart: true }));
  await E(() => {
    const st = overdub.store;
    const t = st.get().tracks.find((x) => x.kind === 'instrument');
    st.dispatch({ type: 'clip.add', track: t.id, clip: { kind: 'notes', start: 64, length: 4, notes: [{ p: 60, t: 0, d: 1, v: 0.8 }, { p: 64, t: 1, d: 1, v: 0.8 }] } }, { by: 'you', label: 'probe take' });
  });
  await sleep(100);
  const ask = await E(() => overdub.onboard.step);
  const req = await E(async () => {
    const t = overdub.store.get().tracks.find((x) => x.kind === 'instrument');
    return overdub.tools.run('propose_variations', { variations: [
      { label: 'up', ops: [{ type: 'clip.add', track: t.id, clip: { kind: 'notes', start: 72, length: 4, notes: [{ p: 67, t: 0, d: 1, v: 0.8 }] } }] },
      { label: 'down', ops: [{ type: 'clip.add', track: t.id, clip: { kind: 'notes', start: 72, length: 4, notes: [{ p: 55, t: 0, d: 1, v: 0.8 }] } }] },
    ], wait_seconds: 0 }, { by: 'mcp:probe' });
  });
  await sleep(150);
  const pickStep = await E(() => overdub.onboard.step);
  await E((id) => overdub.tools.audition(id, 0, true), req.id);
  await sleep(150);
  const held = await E(() => overdub.onboard.step);
  await E((id) => overdub.tools.audition(id, 0, false), req.id);
  T.ok(ask === 'ask' && pickStep === 'pick' && held === 'pick', `holding a card doesn't finish the tour (${ask} → ${pickStep} → held: ${held})`);

  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `coach: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

/* ======================================================================== desktop: the coach's path by keyboard */
// Play the keys → Show me → Enter on Keep → Enter on the menu → the agent's take → Enter on Keep: the strip never
// covers Keep, and focus never falls to <body>
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo&coach', width: 1440, height: 900 });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await page.waitForSelector('.ob');
  const E = (fn, arg) => page.evaluate(fn, arg);
  const btnIn = (label) => E((l) => { const b = [...document.querySelectorAll('.ob button')].find((x) => x.textContent.trim() === l); b?.focus(); return !!b; }, label);
  await E(() => { overdub.onboard.start({ force: true, restart: true }); if (overdub.onboard.step === 'listen') overdub.onboard.skip(); });
  await btnIn('Play the keys');
  await page.keyboard.press('Enter');
  await sleep(200);
  for (const k of ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG']) { await page.keyboard.down(k); await sleep(90); await page.keyboard.up(k); await sleep(40); }
  await page.waitForFunction(() => overdub.onboard.step === 'keep', null, { timeout: 8000 }).catch(() => {});
  const k0 = await E(() => ({ step: overdub.onboard.step, typing: overdub.input.qwerty.on }));
  await btnIn('Show me');
  await page.keyboard.press('Enter');
  await sleep(700);
  const k1 = await E(() => {
    const a = document.activeElement, r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { keep: a.classList.contains('sk-keep'), clear: !!hit && a.contains(hit), inView: r.bottom <= innerHeight && r.top >= 0, typing: overdub.input.qwerty.on, note: document.querySelector('.ob .ob-note')?.textContent || '' };
  });
  T.ok(k0.step === 'keep' && k0.typing && k1.keep && k1.clear && k1.inView, `coach: Show me lands on Keep, in view and not under the musical-typing strip (typing ${k1.typing ? 'on' : 'off'}${k1.note ? `: "${k1.note}"` : ''})`);
  await page.keyboard.press('Enter');
  await sleep(150);
  const inMenu = await E(() => document.activeElement?.getAttribute('role') === 'menuitem');
  await page.keyboard.press('Enter');
  await sleep(300);
  const k2 = await E(() => ({ step: overdub.onboard.step, tag: document.activeElement?.tagName, cls: document.activeElement?.className }));
  T.ok(inMenu && k2.step === 'ask' && k2.tag !== 'BODY', `coach: keeping from the menu by keyboard keeps focus (${k2.step}: ${k2.tag}.${k2.cls})`);
  // the next Tab stop after Keep is Sketch's "Hand it to the agent" (Agent on the take's card): with no key, mid-tour,
  // it does what the tour's "Ask the demo agent" does, not open the key card
  const handoff = await E(() => {
    const a = document.activeElement;
    const b = a?.closest?.('.sk-idea')?.querySelector('.ew-btn-agent') || [...document.querySelectorAll('[data-panel="sketch"] .ew-btn-agent')].find((x) => x.getClientRects().length);
    b?.focus();
    return { found: document.activeElement === b, provider: overdub.agent?.provider || null, tour: [...document.querySelectorAll('.ob button')].some((x) => x.textContent.trim() === 'Ask the demo agent') };
  });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => overdub.onboard.step === 'pick', null, { timeout: 20000 }).catch(() => {});
  const ho = await E(() => ({ step: overdub.onboard.step, provider: overdub.agent?.provider, keyCard: !!document.querySelector('.ag-kc, .ag-key:not([hidden])') }));
  T.ok(handoff.found && handoff.tour && !handoff.provider && ho.step === 'pick' && ho.provider === 'mock', `coach: with no key, Sketch's "Hand it to the agent" on "Now the overdub" asks the demo agent, as the tour does (${JSON.stringify({ ...handoff, ...ho })})`);
  const keepBtn = await E(() => { const b = [...document.querySelectorAll('.ag-vars .ag-keep')].find((x) => x.textContent === 'Keep'); b?.focus(); return document.activeElement === b; });
  const title = await E(() => document.querySelector('.ag-vars .ag-card-t')?.textContent || '');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => overdub.onboard.step === 'done', null, { timeout: 8000 }).catch(() => {});
  await sleep(300);
  const k3 = await E(() => ({ step: overdub.onboard.step, tag: document.activeElement?.tagName, cls: document.activeElement?.className }));
  T.ok(keepBtn && k3.step === 'done' && k3.tag !== 'BODY', `coach: Keep on the agent's take keeps focus (${k3.step}: ${k3.tag}.${k3.cls})`);
  T.ok(!/bars (\d+)–\1\b/.test(title), `the agent's card names its range plainly ("${title}")`);
  await page.waitForFunction(() => !overdub.agent.busy, null, { timeout: 20000 }).catch(() => {});

  // a tapped beat is hits, all the way through
  await E(() => {
    overdub.onboard.start({ force: true, restart: true });
    if (overdub.onboard.step === 'listen') overdub.onboard.skip();
    overdub.input.capture.add({ src: 'tap', kind: 'drums', notes: [0, 1, 2, 3, 4, 5].map((i) => ({ p: 36, t: i * 0.5, d: 0.25, v: 0.9 })), tempo: 120 });
  });
  await sleep(150);
  const h1 = await E(() => document.querySelector('.ob')?.textContent || '');
  await E(() => { const c = overdub.input.capture; c.keep(c.latest().id, { newTrack: { device: 'core.drums' } }); });
  await sleep(150);
  const h2 = await E(() => document.querySelector('.ob')?.textContent || '');
  T.ok(/6 hits, tapped/.test(h1) && /Your 6 hits are on a track/.test(h2) && !/6 notes/.test(h2), `coach: a tapped beat is "hits" in every step ("${(/Your[^.]*\./.exec(h2) || [''])[0]}")`);

  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `coach by keyboard: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

/* ======================================================================== the band picker: focus in, arrows, focus back */
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo', width: 1440, height: 900 });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  const E = (fn, arg) => page.evaluate(fn, arg);
  await E(() => {
    const t = overdub.store.get().tracks.find((x) => x.kind === 'instrument' && x.clips.some((c) => c.notes?.length) && !/drum/.test(x.instrument?.device || ''));
    const c = t.clips.find((x) => x.notes?.length);
    overdub.ui.select({ track: t.id, clip: c.id, notes: [] });
    document.querySelector('.ar-scroll').focus();
  });
  await page.keyboard.press('Shift+KeyB');
  await sleep(200);
  const b0 = await E(() => ({ open: !!document.querySelector('.band-pop'), on: document.activeElement?.dataset?.style, tabs: [...document.querySelectorAll('.band-pop [role=radio]')].filter((x) => x.tabIndex === 0).length }));
  await page.keyboard.press('ArrowRight');
  await sleep(80);
  const b1 = await E(() => ({ on: document.querySelector('.band-pop [role=radio][aria-checked=true]')?.dataset.style, focus: document.activeElement?.dataset?.style }));
  await page.keyboard.press('Escape');
  await sleep(120);
  const b2 = await E(() => ({ open: !!document.querySelector('.band-pop'), back: document.activeElement?.classList.contains('ar-scroll') }));
  T.ok(b0.open && b0.on && b0.tabs === 1, `band picker: opens with focus on the chosen style, one tab stop for the styles (${b0.on})`);
  T.ok(b1.on && b1.on !== b0.on && b1.focus === b1.on, `band picker: → picks and focuses the next style (${b0.on} → ${b1.on})`);
  T.ok(!b2.open && b2.back, 'band picker: Escape closes it and focus goes back to the arranger');
  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `band picker: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

/* ======================================================================== phone: touch */
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo', width: 390, height: 844 });
  const ctx = await s.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e && e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const E = (fn, arg) => page.evaluate(fn, arg);
  const count = () => E(() => overdub.store.get().tracks.reduce((a, t) => a + t.clips.length, 0));
  // a touch held still, sent as pointer events only (no contextmenu: what iOS Safari does)
  const hold = (sel, x, y) => E(({ sel, x, y }) => new Promise((res) => {
    const el = document.querySelector(sel);
    let ctx = 0;
    const cm = () => { ctx++; };
    window.addEventListener('contextmenu', cm, true);
    const o = { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 };
    el.dispatchEvent(new PointerEvent('pointerdown', o));
    setTimeout(() => {
      const p = document.querySelector('.ek-pop[role=menu]');
      const items = p ? [...p.querySelectorAll('[role=menuitem]')].map((b) => b.textContent) : [];
      const kbd = p ? [...p.querySelectorAll('.ek-kbd')].map((k) => k.textContent) : [];
      el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
      window.removeEventListener('contextmenu', cm, true);
      res({ open: !!p, items, kbd, ctx });
    }, 650);
  }), { sel, x, y });

  await page.goto(s.base + '/app/?demo', { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(400);
  await E(() => document.querySelector('.ar-welcome-x')?.click());
  // a clip on screen
  const at = await E(() => {
    const sc = document.querySelector('.ar-scroll'), r = sc.getBoundingClientRect(), z = overdub.ui.state.zoom;
    const p = overdub.store.get();
    for (let i = 0; i < p.tracks.length; i++) for (const c of p.tracks[i].clips) {
      const x = r.left + c.start * z.pxPerBeat - sc.scrollLeft + Math.min(30, c.length * z.pxPerBeat / 2), y = r.top + (i + 0.6) * z.trackH - sc.scrollTop;
      if (x > r.left + 4 && x < r.right - 4 && y > r.top + 4 && y < r.bottom - 4) return { x, y, clip: c.id, track: p.tracks[i].id };
    }
    return null;
  });
  if (at) {
    const m = await hold('.ar-scroll', at.x, at.y);
    T.ok(m.open && m.items.some((x) => /Delete/.test(x)) && m.items.some((x) => /Duplicate/.test(x)) && m.ctx === 0, `phone: a touch held on a clip opens its menu with no contextmenu event (${m.items.join(', ')})`);
    T.ok(m.open && !m.kbd.length && m.items.some((x) => /^Duplicate after.*right after it/.test(x)), `phone: the clip menu shows no keyboard shortcuts on a touch screen, its sub-lines instead (${m.kbd.join(' ') || 'no keys'})`);
    const n0 = await count();
    await E(() => [...document.querySelectorAll('.ek-pop [role=menuitem]')].find((b) => /Delete/.test(b.textContent)).click());
    await sleep(100);
    T.ok((await count()) === n0 - 1, `phone: and Delete in it removes the clip (${n0} → ${await count()})`);
    await E(() => overdub.store.undo());
  } else T.ok(false, 'phone: a clip on screen to hold');
  const hrow = await E(() => { const r = document.querySelector('.ar-head .ar-hname').getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; });
  const hm = await hold('.ar-head .ar-hname', hrow.x, hrow.y);
  T.ok(hm.open && hm.items.some((x) => /Delete track/.test(x)) && hm.items.some((x) => /Duplicate track/.test(x)), `phone: a touch held on a track's header opens the track menu (${hm.items.join(', ')})`);
  await page.keyboard.press('Escape');
  T.ok(!(await page.$('.ek-pop')), 'phone: Esc closes it');
  // a short tap is still a tap
  if (at) {
    const tap = await E(({ x, y }) => new Promise((res) => {
      const el = document.querySelector('.ar-scroll');
      const o = { bubbles: true, cancelable: true, pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 };
      el.dispatchEvent(new PointerEvent('pointerdown', o));
      setTimeout(() => el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })), 120);
      setTimeout(() => res({ menu: !!document.querySelector('.ek-pop[role=menu]') }), 800);
    }), at);
    T.ok(!tap.menu, 'phone: a quick tap opens no menu');
  }
  // without any gesture: the inspector's buttons
  if (at) {
    await E((a) => { overdub.ui.select({ track: a.track, clip: a.clip, notes: [] }); overdub.ui.show('inspector'); }, at);
    await sleep(300);
    const btns = await E(() => [...document.querySelectorAll('[data-panel="inspector"] [data-act]')].map((b) => b.dataset.act));
    T.ok(['clip-dup', 'clip-del'].every((x) => btns.includes(x)), `the inspector has Duplicate and Delete for the clip (${btns.join(', ')})`);
    const n0 = await count();
    await E(() => document.querySelector('[data-panel="inspector"] [data-act="clip-dup"]').click());
    await sleep(100);
    const n1 = await count();
    await E(() => document.querySelector('[data-panel="inspector"] [data-act="clip-del"]').click());
    await sleep(100);
    const n2 = await count();
    T.ok(n1 === n0 + 1 && n2 === n0, `inspector: Duplicate adds a clip, Delete takes one away (${n0} → ${n1} → ${n2})`);
    const tr0 = await E(() => overdub.store.get().tracks.length);
    await E((a) => overdub.ui.select({ track: a.track, clip: null, notes: [] }), at);
    await sleep(200);
    await E(() => document.querySelector('[data-panel="inspector"] [data-act="track-del"]').click());
    await sleep(100);
    const tr1 = await E(() => overdub.store.get().tracks.length);
    T.ok(tr1 === tr0 - 1 && (await E(() => [...document.querySelectorAll('.ew-toast')].some((t) => /Deleted/.test(t.textContent) && t.querySelector('button')))), `inspector: Delete track removes it, with Undo in the toast (${tr0} → ${tr1})`);
    await E(() => overdub.store.undo());
  }

  /* -------- the agent and browser sheets are dialogs on a phone */
  // focus goes in, the studio under it is inert, Esc closes it, and focus comes back to the toggle
  await E(() => { overdub.ui.setOpen('right', false); overdub.ui.setOpen('left', false); document.querySelector('.ew-t-panelRight').focus(); });
  await page.keyboard.press('Enter');
  await sleep(250);
  const sh1 = await E(() => {
    const b = document.querySelector('.ew-region-right'), a = document.activeElement;
    return { open: overdub.ui.isOpen('right'), role: b.getAttribute('role'), modal: b.getAttribute('aria-modal'), label: b.getAttribute('aria-label'), inside: b.contains(a), focus: a?.id || a?.className,
      inert: document.querySelector('.ew-top').inert && document.querySelector('.ew-main').inert && document.querySelector('.ew-region-left').inert, expanded: document.querySelector('.ew-t-panelRight').getAttribute('aria-expanded') };
  });
  T.ok(sh1.open && sh1.role === 'dialog' && sh1.modal === 'true' && sh1.label === 'Agent' && sh1.inert && sh1.expanded === 'true', `phone: the agent sheet is a named modal dialog over an inert studio (${JSON.stringify(sh1)})`);
  T.ok(sh1.inside, `phone: opening it moves focus into the sheet (${sh1.focus})`);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
  const sh2 = await E(() => { const a = document.activeElement; return { behind: !!a?.closest?.('.ew-top, .ew-main'), what: a?.className || a?.tagName }; });
  T.ok(!sh2.behind, `phone: Shift+Tab doesn't reach the hidden controls behind it (${sh2.what})`);
  await E(() => document.querySelector('.ew-region-right [role=tab][aria-selected=true]')?.focus());
  await page.keyboard.press('Escape');
  await sleep(200);
  const sh3 = await E(() => ({ open: overdub.ui.isOpen('right'), back: document.activeElement === document.querySelector('.ew-t-panelRight'), role: document.querySelector('.ew-region-right').getAttribute('role'), inert: document.querySelector('.ew-main').inert, expanded: document.querySelector('.ew-t-panelRight').getAttribute('aria-expanded') }));
  T.ok(!sh3.open && sh3.back && !sh3.role && !sh3.inert && sh3.expanded === 'false', `phone: Esc closes it, the studio comes back and focus returns to the Agent toggle (${JSON.stringify(sh3)})`);
  await E(() => document.querySelector('.ew-t-panelLeft').focus());
  await page.keyboard.press('Enter');
  await sleep(200);
  await E(() => document.querySelector('.ew-region-left .ew-sheet-x').focus());
  await page.keyboard.press('Enter');
  await sleep(200);
  const sh4 = await E(() => ({ open: overdub.ui.isOpen('left'), focus: document.activeElement?.className || document.activeElement?.tagName }));
  T.ok(!sh4.open && /ew-t-panelLeft/.test(sh4.focus), `phone: the browser sheet's ✕ closes it and focus goes back to the Browser toggle, not <body> (${sh4.focus})`);

  /* -------- Sketch's Tap panel on a touch screen: the pads, no key hints */
  await E(() => { overdub.ui.show('sketch'); overdub.input.emit('sketch:mode', 'tap'); overdub.input.setMode?.('tap'); });
  await sleep(250);
  const tp = await E(() => { const v = document.querySelector('[data-panel="sketch"]'); return { chip: [...v.querySelectorAll('.sk-chip')].some((c) => /F J K L/.test(c.textContent)), kbd: v.querySelectorAll('.sk-pad kbd').length, pads: v.querySelectorAll('.sk-pad').length, status: v.querySelector('.sk-status')?.textContent || '' }; });
  T.ok(tp.pads === 4 && !tp.chip && !tp.kbd && !/\bF \(kick\)/.test(tp.status), `phone: Sketch's Tap panel shows the pads with no F J K L hints ("${tp.status}")`);
  await E(() => overdub.input.setMode?.(null));

  /* -------- the coach on a phone */
  await page.goto(s.base + '/app/?demo&coach', { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await page.waitForSelector('.ob');
  const c1 = await E(() => ({ step: overdub.onboard.step, text: document.querySelector('.ob').textContent, kbd: document.querySelectorAll('.ob kbd').length }));
  T.ok(/Tap ▶/.test(c1.text) && !/Space/.test(c1.text) && c1.kbd === 0, `phone coach: step 1 says "Tap ▶", not Space (${c1.text.slice(0, 80)}…)`);
  await E(() => overdub.onboard.skip());
  await sleep(100);
  const c2 = await E(() => ({ step: overdub.onboard.step, kbd: document.querySelectorAll('.ob kbd').length }));
  T.ok(c2.step === 'take' && c2.kbd === 0, `phone coach: the take step lists no keyboard keys (${c2.kbd} kbd)`);
  // a tapped take, then "Show me"
  await E(async () => { overdub.ui.show('sketch'); overdub.input.emit('sketch:mode', 'tap'); overdub.input.setMode?.('tap'); });
  await sleep(200);
  await E(async () => { const tp = overdub.input.tap; for (let i = 0; i < 4; i++) { tp.hit(i % 2 ? 'snare' : 'kick', 0.8); await new Promise((r) => setTimeout(r, 120)); } tp.flush(); });
  await page.waitForFunction(() => overdub.onboard.step === 'keep', null, { timeout: 5000 }).catch(() => {});
  T.ok((await E(() => overdub.onboard.step)) === 'keep', 'phone coach: a tapped take moves it to "keep"');
  await E(() => [...document.querySelectorAll('.ob button')].find((b) => /Show me/.test(b.textContent))?.click());
  await sleep(900);
  const keep = await E(() => {
    const b = document.querySelector('.ob-glow');
    if (!b) return { found: false };
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { found: true, y: Math.round(r.top), inView: r.top >= 0 && r.bottom <= innerHeight, hits: !!hit && (hit === b || b.contains(hit)), focused: document.activeElement === b };
  });
  T.ok(keep.found && keep.inView && keep.hits && keep.focused, `phone coach: "Show me" brings the Keep button into view, uncovered and focused (${JSON.stringify(keep)})`);
  await page.screenshot({ path: path.join(OUTDIR, 'a11y-phone-keep.png') }).catch(() => {});
  // the last card isn't under the agent drawer
  await E(() => { overdub.ui.setOpen('right', true); for (let i = 0; i < 5 && overdub.onboard.step !== 'done'; i++) overdub.onboard.skip(); });
  await sleep(150);
  const done = await E(() => {
    const c = document.querySelector('.ob'), r = c.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 12);
    return { step: overdub.onboard.step, drawer: overdub.ui.isOpen('right'), seen: !!hit && c.contains(hit), focus: document.activeElement?.className };
  });
  T.ok(done.step === 'done' && !done.drawer && done.seen, `phone coach: "That's an overdub." isn't hidden under the agent drawer (${JSON.stringify(done)})`);
  T.ok(done.focus === 'ob-t', `phone coach: closing the drawer for the last step puts focus on its title, not the drawer's toggle (${done.focus})`);
  await page.screenshot({ path: path.join(OUTDIR, 'a11y-phone-done.png') }).catch(() => {});

  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `phone: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await ctx.close();
  await s.close();
});

/* ======================================================================== Space after a mouse click: the transport's */
// AJ, on guitar: "space doesn't usually work... some element can take focus and space just selects that element". A
// control the mouse clicked keeps focus, and Space must still play and stop the song (and stop a take), never press,
// open or toggle that control, on keydown or keyup. Real controls where the studio has them (Fit, the inspector's
// Instrument select and Level slider), probes for the kinds its first screen doesn't show (a checkbox, a link, a
// summary, a menu). An open menu owns Space only while no take runs; a text field always types it.
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo' });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(400);
  const E = (fn, arg) => page.evaluate(fn, arg);
  const stopAll = () => E(() => { if (overdub.engine.playing) overdub.engine.stop(); overdub.engine.seek(0); });
  await E(() => document.querySelector('.ar-welcome-x')?.click());
  await E(async () => {
    await overdub.engine.start();
    const o = overdub, t = o.store.get().tracks.find((x) => x.kind === 'instrument');
    o.ui.select({ track: t.id, clip: t.clips?.[0]?.id || null, notes: [], range: null });
    o.ui.show('inspector');
    const d = document.createElement('div');
    d.id = 'space-probe';
    d.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:99999;display:flex;gap:16px;align-items:center;padding:8px;background:#fff;color:#000';
    d.innerHTML = '<input type="checkbox" id="sp-box" aria-label="Probe box"><a href="#sp" id="sp-link">Probe link</a><details id="sp-det"><summary id="sp-sum">Probe summary</summary>more</details><input type="text" id="sp-text" aria-label="Probe text"><div role="menu" aria-label="Probe menu"><button type="button" role="menuitem" id="sp-item">Probe item</button></div>';
    document.body.append(d);
    window.__hits = { link: 0, item: 0, fit: 0, change: 0, input: 0 };
    d.querySelector('#sp-link').addEventListener('click', (e) => { e.preventDefault(); window.__hits.link++; });
    d.querySelector('#sp-item').addEventListener('click', () => { window.__hits.item++; });
    document.querySelector('.ar-tool[title="Fit the whole song in view"]').addEventListener('click', () => { window.__hits.fit++; });
    document.addEventListener('change', () => { window.__hits.change++; }, true);
    document.addEventListener('input', () => { window.__hits.input++; }, true);
    // (added after the shell's: what the browser is left to do with each Space)
    window.__keys = [];
    for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { if (e.code === 'Space') window.__keys.push(t + (e.defaultPrevented ? ':taken' : ':left')); }, true);
  });
  await sleep(400);
  const look = (sel) => E((q) => { const el = document.querySelector(q); return { focused: !!el && document.activeElement === el, state: JSON.stringify({ c: el?.checked, v: el?.value, o: el?.closest('details')?.open, h: window.__hits }) }; }, sel);
  const clickOn = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };
  const state = () => E(() => overdub.input.recorder.state);
  const waitState = async (want, ms) => { for (let i = 0; i < ms / 50 && (await state()) !== want; i++) await sleep(50); return state(); };

  /* -------- a click, then Space, Space: the song plays and stops, the control stays as it was */
  const kinds = [
    ['a button (Fit)', '.ar-tool[title="Fit the whole song in view"]'],
    ['a select (Instrument)', 'select.in-in', () => page.keyboard.press('Escape')],
    ['a range input (Level)', 'input.in-range[aria-label="Level"]'],
    ['a checkbox', '#sp-box'],
    ['a link', '#sp-link'],
    ['a summary', '#sp-sum'],
  ];
  for (const [name, sel, after] of kinds) {
    await stopAll();
    await clickOn(sel);
    if (after) await after();
    await sleep(150);
    await E(() => { window.__keys = []; });
    const a = await look(sel);
    await page.keyboard.press('Space');
    await sleep(400);
    const b = { ...(await look(sel)), playing: await E(() => !!overdub.engine.playing) };
    await page.keyboard.press('Space');
    await sleep(250);
    const c = { ...(await look(sel)), playing: await E(() => !!overdub.engine.playing), keys: await E(() => window.__keys.join(' ')) };
    T.ok(a.focused && b.playing && !c.playing && b.state === a.state && c.state === a.state && c.focused && c.keys === 'keydown:taken keyup:taken keydown:taken keyup:taken',
      `after a mouse click on ${name} (it keeps focus), Space plays and Space stops, and the control isn't pressed, opened or toggled (${JSON.stringify({ focused: a.focused, playing: [b.playing, c.playing], same: b.state === a.state && c.state === a.state, keys: c.keys })}${b.state === a.state ? '' : ` ${a.state} → ${b.state}`})`);
  }
  await stopAll();

  /* -------- the take keys too: R from a clicked select, range or button counts a take in and the select keeps its
     value (no type-ahead), R again calls it off, and Esc from one leaves musical typing */
  for (const [name, sel] of [['a select (Instrument)', 'select.in-in'], ['a range input (Level)', 'input.in-range[aria-label="Level"]'], ['a button (Fit)', '.ar-tool[title="Fit the whole song in view"]']]) {
    await stopAll();
    await clickOn(sel);
    await sleep(150);
    const a = await look(sel);
    await page.keyboard.press('KeyR');
    const counting = await waitState('count', 2000);
    const b = await look(sel);
    await page.keyboard.press('KeyR');
    const off = await waitState('idle', 2000);
    await stopAll();
    // (the probe's menu would hold musical typing's Esc, which waits while any menu is up)
    await E(() => { document.querySelector('#space-probe > div').removeAttribute('role'); overdub.input.qwerty.toggle(true); });
    const on = await E(() => !!overdub.input.qwerty.on);
    await page.keyboard.press('Escape');
    await sleep(100);
    const c = { ...(await look(sel)), qwerty: await E(() => !!overdub.input.qwerty.on) };
    await E(() => { overdub.input.qwerty.toggle(false); document.querySelector('#space-probe > div').setAttribute('role', 'menu'); });
    T.ok(a.focused && counting === 'count' && b.focused && b.state === a.state && off === 'idle' && on && !c.qwerty && c.focused && c.state === a.state,
      `after a mouse click on ${name}, R counts a take in and R again calls it off, Esc leaves musical typing, and the control keeps its value (${JSON.stringify({ focused: a.focused, counting, off, qwerty: [on, c.qwerty], same: b.state === a.state && c.state === a.state })}${b.state === a.state ? '' : ` ${a.state} → ${b.state}`})`);
  }
  await stopAll();

  /* -------- an open menu owns Space while no take runs; a take counting in or recording takes it back */
  await clickOn('#sp-item');
  await sleep(100);
  const it0 = await E(() => window.__hits.item);
  await page.keyboard.press('Space');
  await sleep(200);
  const it1 = { item: await E(() => window.__hits.item), playing: await E(() => !!overdub.engine.playing) };
  T.ok(it1.item === it0 + 1 && !it1.playing, `no take running: Space on a menu's item picks it, as a menu's keys do (${JSON.stringify(it1)})`);
  await page.keyboard.press('KeyR');
  const cnt = await waitState('count', 2000);
  const itC = await E(() => window.__hits.item);
  await page.keyboard.press('Space');
  await sleep(250);
  const cancelled = { st: await state(), playing: await E(() => !!overdub.engine.playing), item: await E(() => window.__hits.item) };
  T.ok(cnt === 'count' && cancelled.st === 'idle' && !cancelled.playing && cancelled.item === itC, `counting in (R) with a menu's item focused: Space calls the take off, and the item stays unpressed (${cnt} → ${JSON.stringify(cancelled)})`);
  await stopAll();
  await sleep(200);
  await page.keyboard.press('KeyR');
  const rec = await waitState('rec', 8000);
  const itR = await E(() => window.__hits.item);
  await E(() => { window.__keys = []; });
  await page.keyboard.press('Space');
  await waitState('idle', 4000);
  const kept = { st: await state(), playing: await E(() => !!overdub.engine.playing), item: await E(() => window.__hits.item), focused: await E(() => document.activeElement?.id), keys: await E(() => window.__keys.join(' ')) };
  T.ok(rec === 'rec' && kept.st === 'idle' && !kept.playing && kept.item === itR && kept.keys === 'keydown:taken keyup:taken', `recording (the fake input) with a menu's item focused: Space stops the take and keeps it, and the item stays unpressed (${rec} → ${JSON.stringify(kept)})`);
  await stopAll();

  /* -------- a text field types its space, even while a take records */
  await clickOn('#sp-text');
  await page.keyboard.type('a b');
  await sleep(150);
  const typed = { v: await E(() => document.querySelector('#sp-text').value), playing: await E(() => !!overdub.engine.playing) };
  T.ok(typed.v === 'a b' && !typed.playing, `in a text field, Space types a space and the song stays stopped (${JSON.stringify(typed)})`);
  await clickOn('.ar-tool[title="Fit the whole song in view"]');
  await sleep(150);
  await page.keyboard.press('KeyR');
  const rec2 = await waitState('rec', 8000);
  await clickOn('#sp-text');
  await page.keyboard.press('Space');
  await sleep(200);
  const typing = { v: await E(() => document.querySelector('#sp-text').value), st: await state() };
  await clickOn('.ar-tool[title="Fit the whole song in view"]');
  await page.keyboard.press('Space');
  await waitState('idle', 4000);
  const ended = { st: await state(), playing: await E(() => !!overdub.engine.playing) };
  T.ok(rec2 === 'rec' && typing.v === 'a b ' && typing.st === 'rec' && ended.st === 'idle' && !ended.playing, `while a take records, a text field still types its space (the take runs on), and Space from a clicked button stops it (${JSON.stringify({ rec2, typing, ended })})`);

  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `space: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

/* ======================================================================== Find anything: the first screen and Find */
// (each in-page function carries its own accessible name, roughly as the browser computes it: labelledby, aria-label,
// the words, title, an image's alt, a field's label or placeholder)
const unnamed = () => {
  const nameOf = (e) => { const lb = e.getAttribute('aria-labelledby'); if (lb) return lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim(); return (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.querySelector?.('img[alt]')?.alt || (e.labels && e.labels[0]?.textContent) || e.getAttribute('placeholder') || '').trim(); };
  const vis = (e) => { if (!e.getClientRects().length || e.closest('[inert]')) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && cs.visibility !== 'hidden'; };
  return [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=slider], [role=spinbutton]')].filter(vis).filter((e) => !nameOf(e)).map((e) => e.outerHTML.slice(0, 80));
};
// Find's state: its button (in the top bar, or at the end of the agent pane's tab row), the field, the listbox and the
// option the field points at
const findState = () => {
  const btn = [...document.querySelectorAll('.ws-find-btn')].find((x) => x.getClientRects().length);
  const inp = [...document.querySelectorAll('input[role=combobox]')].find((i) => i.getClientRects().length);
  if (!inp) return { open: false, expanded: btn?.getAttribute('aria-expanded'), focusFind: !!btn && document.activeElement === btn, keys: btn?.getAttribute('aria-keyshortcuts') || null };
  const dlg = inp.closest('[role=dialog]');
  const list = document.getElementById(inp.getAttribute('aria-controls') || '');
  const act = document.getElementById(inp.getAttribute('aria-activedescendant') || '');
  return { open: true, dialog: !!dlg && !!dlg.getAttribute('aria-label'), focusIn: !!dlg && dlg.contains(document.activeElement), inputName: inp.getAttribute('aria-label') || inp.placeholder || '', expanded: btn?.getAttribute('aria-expanded'),
    listbox: list?.getAttribute('role') === 'listbox' && !!list.getAttribute('aria-label'), options: list ? list.querySelectorAll('[role=option]').length : 0,
    active: act ? { role: act.getAttribute('role'), selected: act.getAttribute('aria-selected'), text: act.textContent.trim().slice(0, 40) } : null };
};
blocks.push(async (T) => {
  const s = await open('/app/', { width: 1440, height: 900 });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(500);
  const E = (fn, arg) => page.evaluate(fn, arg);
  T.ok(await E(() => window.overdub.ui.workspace?.view?.()) === 'full', 'find: the studio opens as one full studio');
  const nn = await E(unnamed);
  T.ok(!nn.length, `find: every control on the first screen has a name${nn.length ? ' (' + nn.slice(0, 4).join(' | ') + ')' : ''}`);
  const st = await E(() => { const n = document.querySelector('.ew-ws [role=status]') || document.querySelector('.ew-top [role=status]'); return { role: n?.getAttribute('role'), live: n?.getAttribute('aria-live') || 'polite' }; });
  T.ok(st.role === 'status' && st.live !== 'off', `find: the note slot is a status line the screen reader reads (${JSON.stringify(st)})`);
  // Find from the keyboard
  await E(() => [...document.querySelectorAll('.ws-find-btn')].find((x) => x.getClientRects().length)?.focus());
  const m0 = await E(findState);
  T.ok(/K$/.test(m0.keys || ''), `find: its button names its shortcut (aria-keyshortcuts ${m0.keys})`);
  await page.keyboard.press('Enter');
  await sleep(300);
  const m1 = await E(findState);
  T.ok(m0.expanded === 'false' && m1.open && m1.expanded === 'true', `find: Enter on Find opens it, and its button says so (aria-expanded ${m0.expanded} → ${m1.expanded})`);
  T.ok(m1.open && m1.focusIn && m1.dialog, `find: a named dialog, focus inside (${JSON.stringify({ dialog: m1.dialog, focusIn: m1.focusIn })})`);
  T.ok(m1.open && /\S/.test(m1.inputName || '') && m1.listbox && m1.options > 0, `find: its field has a name and controls a named listbox of ${m1.options} options ("${m1.inputName}")`);
  await page.keyboard.type('mix');
  await sleep(200);
  await page.keyboard.press('ArrowDown');
  await sleep(100);
  const m2 = await E(findState);
  T.ok(m2.open && m2.focusIn && m2.active?.role === 'option' && m2.active.selected === 'true', `find: the arrows move the active option, which the field points at (${JSON.stringify(m2.active)})`);
  await page.keyboard.press('Escape');
  await sleep(250);
  const m3 = await E(findState);
  T.ok(!m3.open && m3.focusFind && m3.expanded === 'false', `find: Esc closes it and focus goes back to its button (${JSON.stringify(m3)})`);
  await page.screenshot({ path: path.join(OUTDIR, 'a11y-find.png') }).catch(() => {});
  const errs = errors.filter((e) => !ignorable(e));
  T.ok(!errs.length, `find: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);

  // on a phone: the Find sheet takes focus and gives it back
  const ctx = await s.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['microphone'] });
  const pg = await ctx.newPage();
  const perr = [];
  pg.on('pageerror', (e) => perr.push('pageerror: ' + (e && e.stack || e)));
  await pg.goto(s.base + '/app/', { waitUntil: 'load' });
  await pg.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(500);
  const pnn = await pg.evaluate(unnamed);
  T.ok(!pnn.length, `find phone: every control on the first screen has a name${pnn.length ? ' (' + pnn.slice(0, 4).join(' | ') + ')' : ''}`);
  // (a phone's top bar has no room for Find: it is the Song menu's row, and the end of the agent sheet's tab row)
  const centre = (sel, words) => pg.evaluate(([sel, words]) => { const b = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && (!words || x.textContent.includes(words))); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [sel, words]);
  const sb = await centre('.ew-region-top .sm-btn');
  if (sb) { await pg.touchscreen.tap(sb[0], sb[1]); await sleep(400); }
  const fr = await centre('.sm-i', 'Find anything');
  if (fr) { await pg.touchscreen.tap(fr[0], fr[1]); await sleep(400); }
  const p1 = await pg.evaluate(findState);
  T.ok(!!fr && p1.open && p1.focusIn, `find phone: Song, then Find anything, opens its sheet with focus inside (${JSON.stringify({ row: !!fr, open: p1.open, focusIn: p1.focusIn })})`);
  await pg.keyboard.press('Escape');
  await sleep(250);
  const p2 = await pg.evaluate(() => ({ open: !![...document.querySelectorAll('input[role=combobox]')].find((i) => i.getClientRects().length), focus: document.activeElement?.className || '', visible: !!document.activeElement?.getClientRects().length }));
  T.ok(!p2.open && p2.visible && /sm-btn|ws-find-btn/.test(p2.focus), `find phone: Esc closes the sheet and focus goes back to the Song button (${JSON.stringify(p2)})`);
  await pg.screenshot({ path: path.join(OUTDIR, 'a11y-find-phone.png') }).catch(() => {});
  T.ok(!perr.length, `find phone: no page errors${perr.length ? ': ' + perr.slice(0, 3).join(' | ') : ''}`);
  await ctx.close();
  await s.close();
});

/* ======================================================================== edits by keyboard, each one said */
blocks.push(async (T) => {
  const s = await open('/app/', { query: 'demo' });
  const { page, errors } = s;
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await sleep(400);
  const E = (fn, arg) => page.evaluate(fn, arg);
  await E(() => { document.querySelector('.ar-welcome-x')?.click(); document.querySelector('.ar-scroll').focus(); });
  const press = async (...keys) => { for (const k of keys) { await page.keyboard.press(k); await sleep(120); } };
  const now = () => E(() => {
    const f = document.activeElement, c = overdub.store.get().tracks[0].clips[0];
    const live = f.closest('.dg, .pr, .ar')?.querySelector('.sr-only[aria-live]') || document.querySelector('.sr-only[aria-live]');
    return { focus: f.className, drums: c.notes.length, notes: overdub.store.get().tracks[1].clips[0].notes.map((n) => n.p).join(), said: live?.textContent || '' };
  });
  await press('ArrowRight', 'Enter', 'ArrowRight');
  const a = await now();
  T.ok(/dg-cellwrap/.test(a.focus) && /bar 1, beat 1, sixteenth 2: empty/.test(a.said), `edits: Enter on a drum clip goes to its squares, and the arrows say each one (${JSON.stringify(a.said)})`);
  await press('Enter');
  const b = await now();
  await press('Shift+Enter');
  const c = await now();
  await press('Delete');
  const d = await now();
  T.ok(b.drums === a.drums + 1 && /: hit\./.test(b.said) && c.drums === b.drums && /: (ghost|accent)\./.test(c.said) && d.drums === a.drums && /: empty\./.test(d.said), `edits: Enter adds a hit, Shift+Enter changes its level, Delete clears it, each said (${[b, c, d].map((x) => x.said).join(' ')})`);
  await press('Escape', 'ArrowDown', 'Enter', 'Alt+ArrowRight');
  const e = await now();
  await press('ArrowUp');
  const f = await now();
  T.ok(/pr-scroll/.test(f.focus) && f.notes !== e.notes && /beat/.test(f.said) && f.said !== e.said, `edits: Esc goes back to the arrangement; a note picked in the next clip and moved up is said where it lands (${JSON.stringify([e.said, f.said])})`);
  // a note put in from the keyboard, one over it for a chord, and both longer: a step of History each, said
  const line = () => E(() => { const o = overdub, x = o.store.get().tracks[1].clips[0]; return { n: x.notes.length, last: x.notes.filter((q) => o.ui.state.selection.notes.has(q.id)).map((q) => [q.p, q.t, q.d]), hist: o.store.history.length, said: document.querySelector('.pr .sr-only')?.textContent }; });
  // (held: the key's repeats add nothing)
  const hold = async (k) => { for (let i = 0; i < 4; i++) await page.keyboard.down(k); await page.keyboard.up(k); await sleep(120); };
  const n0 = await line();
  await hold('Enter');
  const n1 = await line();
  await page.keyboard.down('Shift');
  await hold('Enter');
  await page.keyboard.up('Shift');
  await press('Alt+Shift+ArrowUp');
  const n2 = await line();
  T.ok(n1.n === n0.n + 1 && n1.last[0][0] === n0.last[0][0] && n1.last[0][1] >= n0.last[0][1] + n0.last[0][2] && /^Added /.test(n1.said) && n2.n === n0.n + 2 && n2.last.length === 2 && n2.last[0][1] === n2.last[1][1] && n2.last.every((q) => q[2] > n1.last[0][2]) && n2.hist === n0.hist + 3, `edits: Enter, even held, adds one note after the picked one, Shift+Enter one over it, Alt+Shift+↑ makes them longer (${JSON.stringify([n0.last, n1.last, n2.last])}, "${n1.said}")`);
  // a bar picked by its number with the mouse stays picked: Clear and Delete take that bar, not the keyboard's square
  await E(() => { const t = overdub.store.get().tracks[0]; overdub.ui.select({ track: t.id, clip: t.clips[0].id }); overdub.ui.show('drumgrid'); overdub.drumgrid.setPage(0); });
  await sleep(300);
  const perBar = () => E(() => { const n = Array(8).fill(0); for (const x of overdub.store.get().tracks[0].clips[0].notes) n[Math.floor(x.t / 4 + 0.02)]++; return n; });
  const box = await page.locator('.dg-cellwrap').boundingBox();
  const was = await perBar(), bar2 = [box.x + (box.width / await E(() => overdub.drumgrid.perPage())) * 1.5, box.y + 6];
  await page.locator('.dg-btn', { hasText: 'Copy' }).click();
  await page.mouse.click(...bar2);
  await page.locator('.dg-btn', { hasText: 'Clear' }).click();
  const cleared = await perBar();
  await press('ControlOrMeta+z');
  await page.mouse.click(...bar2);
  await press('Delete');
  const deleted = await perBar();
  const want = was.map((n, i) => (i === 1 ? 0 : n)).join();
  T.ok(cleared.join() === want && deleted.join() === want, `edits: a bar picked by its number is the one Clear and Delete empty (${was} → ${cleared} and ${deleted})`);
  const names = await E(async () => { overdub.ui.show('mixer'); await new Promise((r) => setTimeout(r, 300)); return [...document.querySelectorAll('.mx-b')].map((x) => x.getAttribute('aria-label')); });
  T.ok(names.length > 3 && new Set(names).size === names.length, `edits: every mute, solo and arm in the mixer names its track (${names.slice(0, 3).join(' | ')})`);
  const errs = errors.filter((x) => !ignorable(x));
  T.ok(!errs.length, `edits: no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  await s.close();
});

const held = blocks.map(() => ({ lines: [], ok(c, m) { this.lines.push([!!c, m]); return !!c; } }));
const thrown = await Promise.all(LANES.map(async (lane) => { try { for (const i of lane) await blocks[i](held[i]); } catch (e) { return e; } }));
for (const h of held) for (const [c, m] of h.lines) T.ok(c, m);
if (thrown.some(Boolean)) throw thrown.find(Boolean);
T.done();
