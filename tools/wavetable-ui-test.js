// Light Table's window (ui/editors/wavetable.js, docs/research/LIGHT-TABLE.md section 7) in one browser. The page's
// maths against the kernel's own renders is test/unit/wavetable-maths.test.js; here, that the window is wired to them:
//   desktop   it opens with its own editor, a control for each param; the lit frame it draws is the table's own at POS,
//             through the kernel's warp; the picker sets the table from the keyboard; an envelope drag is one undo step,
//             exactly undone; drag to modulate fills the first free slot, the ring's drag sets its amount and a
//             right-click empties it; with all 8 slots in use a drop changes nothing; an agent's change shows its ring;
//             the LFO's dot, the ghost frame and the filter move while the song plays
//   phone     each of the seven tabs shows its section with 44 px targets and nothing running out sideways; a patch
//             made across tabs with taps
//   node tools/wavetable-ui-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const t = tally('wavetable-ui');
const S = await oneStudio();
const ours = (errs) => pageErrors(errs).filter((e) => !/AudioContext|getUserMedia/.test(e));

// the studio with Light Table on a track, and its window open
async function lightTable(opts) {
  const s = await S.fresh('device=core.wavetable', opts), { page } = s;
  await page.evaluate(() => { document.querySelector('.ar-welcome-x')?.click(); const o = window.overdub; o.plugin.open({ track: o.store.get().tracks.find((x) => x.instrument?.device === 'core.wavetable').id, slot: 'instrument' }); });
  await page.waitForSelector('.pw[data-editor="wavetable"] .lt');
  await frames(page, 3);
  await page.evaluate(() => document.querySelectorAll('.ew-toast').forEach((x) => x.remove()));
  const E = (fn, arg) => page.evaluate(fn, arg);
  return { ...s, E,
    // the params as the device plays them (the defaults under what's set), and the history they made
    now: () => E(() => { const o = window.overdub, d = o.devices.getDevice('core.wavetable'), h = o.store.history; return { p: o.devices.paramValues(d, o.store.track(o.plugin.current.track).instrument.params), n: h.length, by: h.at(-1)?.by, label: h.at(-1)?.label }; }),
    set: async (params, by = 'you') => { await E(([p, b]) => { const o = window.overdub; o.store.dispatch({ type: 'instrument.set', track: o.plugin.current.track, params: p }, { by: b, label: 'wavetable-ui test' }); }, [params, by]); await frames(page); },
    undo: async () => { await E(() => window.overdub.store.undo()); await frames(page); },
    at: (sel) => E((q) => { const e = document.querySelector(q); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel),
    drag: async (a, b, held = null) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 6, a.y + (b.y - a.y) * i / 6); await frames(page); const got = held ? await held() : null; await page.mouse.up(); await frames(page); return got; },
  };
}
const slots = (f) => Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => { const [s, d, a] = f(n); return [[`m${n}_src`, s], [`m${n}_dst`, d], [`m${n}_amt`, a]]; }));

/* ------------------------------------------------------------------ the desktop */
{
  const { page, errors, close, E, now, set, undo, at, drag } = await lightTable({});
  const o = await E(() => {
    const body = document.querySelector('.pw-body'), keys = new Set([...body.querySelectorAll('.pk-ctl[data-key]')].map((x) => x.dataset.key));
    const want = window.overdub.devices.getDevice('core.wavetable').params.filter((p) => !p.hidden).map((p) => p.key);
    return { missing: want.filter((k) => !keys.has(k)), n: want.length, over: [body.scrollWidth - body.clientWidth, body.scrollHeight - body.clientHeight] };
  });
  t.ok(o.n > 100 && !o.missing.length && o.over.every((x) => x <= 1), `the window opens with its own editor, a control for each of its ${o.n} params${o.missing.length ? ': missing ' + o.missing.join(', ') : ''}, all of it on a 1440 x 900 screen`);

  // the drawn frame is what plays: the table's own at POS, then through the kernel's warp
  const lit = () => E(async () => {
    const { tables } = await import('/app/src/devices/builtin/wavetables.js'), { warpCycle } = await import('/app/src/devices/builtin/wavetable.js');
    const T = tables(), o = window.overdub, st = document.querySelector('.lt').__lt.osc('a'), P = o.devices.paramValues(o.devices.getDevice('core.wavetable'), o.store.track(o.plugin.current.track).instrument.params);
    const fr = T.frames(P.a_table, 256), at = P.a_pos * 48, f = Math.min(47, Math.floor(at)), src = fr[f].map((v, i) => v + (fr[f + 1][i] - v) * (at - f));
    const want = P.a_warp ? warpCycle(src, P.a_warp, P.a_warp_amt, { cycles: T.TABLES[P.a_table].cycles, out: new Float32Array(128) }) : src.filter((_, i) => i % 2 === 0);
    // (a warp's steep edges fall between points: 8 of them, as drawn)
    const idx = P.a_warp ? [5, 21, 37, 53, 69, 85, 101, 117] : [...Array(128).keys()];
    return { pos: P.a_pos, off: Math.max(...idx.map((i) => Math.abs(want[i] - st.lit[i]))), plain: Math.max(...idx.map((i) => Math.abs(src[2 * i] - st.lit[i]))) };
  });
  const l0 = await lit();
  await page.focus('.lt-osc[data-sec="osca"] .lt-tv canvas');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  await frames(page);
  const l1 = await lit();
  await page.click('.lt-osc[data-sec="osca"] .lt-warpw .pk-seg-b:nth-child(3)');   // BEND
  await set({ a_warp_amt: 0.6 });
  const l2 = await lit();
  t.ok(l0.off < 1e-5 && l1.off < 1e-5 && Math.abs(l1.pos - (Math.round(l0.pos * 48) + 6) / 48) < 0.003 && l2.off < 1e-6 && l2.plain > 0.02,
    `the lit frame is the table's own at POS (off by ${l0.off.toExponential(1)}), six arrow keys move it six frames (${l0.pos} -> ${l1.pos}), and BEND reshapes it by the kernel's phase map (off by ${l2.off.toExponential(1)}; the plain frame is ${l2.plain.toFixed(3)} away)`);

  // the picker, from the keyboard
  await set({ a_warp: 0, a_warp_amt: 0, a_table: 0 });
  const k0 = await now();
  await page.click('.lt-osc[data-sec="osca"] .lt-pick');
  await page.waitForSelector('.lt-pop .lt-opt');
  await frames(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await frames(page);
  const k1 = await now(), name = await E(() => document.querySelector('.lt-osc[data-sec="osca"] .lt-pick-n').textContent);
  t.ok(k1.p.a_table === 3 && name === 'VOWEL' && k1.n === k0.n + 1 && k1.by === 'you', `the picker sets the table with the arrow keys and Enter: ${name}, one undo step`);

  // an envelope's point: two params, one step, exactly undone
  const e0 = await now(), dh = await at('.lt-env .lt-eh[data-kind="decay"]');
  await drag(dh, { x: dh.x + 24, y: dh.y - 16 });
  const e1 = await now();
  await undo();
  const e2 = await now();
  t.ok(e1.p.env1_decay > e0.p.env1_decay && e1.p.env1_sustain > e0.p.env1_sustain && e1.n === e0.n + 1 && e1.by === 'you' && /decay .*sustain/.test(e1.label) && JSON.stringify(e2.p) === JSON.stringify(e0.p),
    `dragging the decay point sets decay and sustain in one step ("${e1.label}"), and undo takes back exactly that`);

  // drag to modulate: LFO 2's jack to RESO, the ring's amount, off again
  const m0 = await now(), rings = () => E(() => document.querySelector('.lt').__lt.rings('flt_res').length);
  const over = await drag(await at('.lt-lfo .lt-sock[data-src="5"]'), await at('.pk-knob[data-key="flt_res"] .pk-dial'), () => E(() => document.querySelector('.lt-over')?.dataset.key));
  const m1 = await now(), r1 = await rings();
  const h = await at('.pk-knob[data-key="flt_res"] .lt-ring-h');
  await drag(h, { x: h.x, y: h.y - 30 });
  const m2 = await now(), h2 = await at('.pk-knob[data-key="flt_res"] .lt-ring-h');
  await page.mouse.click(h2.x, h2.y, { button: 'right' });
  await frames(page);
  const m3 = await now(), r3 = await rings();
  await undo();
  const m4 = await now(), slot = (x) => [x.p.m1_src, x.p.m1_dst, x.p.m1_amt].join();
  t.ok(over === 'flt_res' && slot(m1) === '5,16,0.25' && m1.n === m0.n + 1 && m1.by === 'you' && r1 === 1, `dropping LFO 2 on RESO fills the first free slot (${slot(m1)}), one step ("${m1.label}"), and RESO wears its ring`);
  t.ok(Math.abs(m2.p.m1_amt - 0.5) < 1e-9 && m2.n === m1.n + 1 && slot(m3) === '0,0,0' && r3 === 0 && m3.n === m2.n + 1 && slot(m4) === slot(m2) && await rings() === 1,
    `the ring's drag sets the amount (${m2.p.m1_amt}), a right-click empties the slot, and undo puts it back`);

  // all 8 slots in use
  await set(slots((n) => [11, n, 0.1]));
  const f0 = await now();
  const say = await drag(await at('.lt-mac .lt-sock[data-src="12"]'), await at('.pk-knob[data-key="a_pan"] .pk-dial'), () => E(() => document.querySelector('.pw .pw-status')?.textContent));
  const f1 = await now();
  t.ok(/^All 8 mod slots are in use/.test(say) && f1.n === f0.n && JSON.stringify(f1.p) === JSON.stringify(f0.p), `with all 8 slots in use a drop changes nothing, and it says so ("${say}")`);

  // an agent's slot, and the song playing
  await set({ ...slots(() => [0, 0, 0]), m1_src: 4, m1_dst: 1, m1_amt: 0.35, m2_src: 2, m2_dst: 15, m2_amt: 0.3, lfo1_mode: 0, lfo1_sync: 9, lfo1_shape: 0 });
  await set({ m4_src: 6, m4_dst: 7, m4_amt: 0.4 }, 'claude');
  const ag = await E(() => ({ rings: document.querySelector('.lt').__lt.rings('b_pos'), status: document.querySelector('.pw .pw-status')?.textContent, row: document.querySelector('.lt-mx-row[data-slot="4"]')?.dataset.say }));
  t.ok(ag.rings.length === 1 && ag.rings[0].flash && /Claude/.test(ag.status) && ag.row === 'LFO 3 → B POS, +40%', `an agent's slot shows: its ring flashes on B POS, the window says who ("${ag.status}") and the matrix reads "${ag.row}"`);
  const live = () => E(() => { const L = document.querySelector('.lt').__lt; return { x: L.lfo().dot?.x, ghost: L.osc('a').ghostPos, fc: L.filter().live?.fc }; });
  await E(async () => { const e = window.overdub.engine; await e.start?.(); e.play(0); });
  await page.waitForFunction(() => { const L = document.querySelector('.lt').__lt; return L.lfo().dot && L.osc('a').ghostPos != null && L.filter().live; }, null, { timeout: 15000 });
  const p0 = await live();
  const went = await page.waitForFunction((a) => { const L = document.querySelector('.lt').__lt; return L.lfo().dot && Math.abs(L.lfo().dot.x - a.x) > 3 && Math.abs(L.osc('a').ghostPos - a.ghost) > 0.005; }, p0, { timeout: 15000 }).then(() => true, () => false);
  await E(() => window.overdub.engine.stop());
  t.ok(went && p0.fc > 0, 'while the song plays the LFO\'s dot runs along its shape, the ghost frame follows POS, and the filter draws where its cutoff is');
  t.ok(!ours(errors).length, `desktop: no page errors${ours(errors).length ? ': ' + ours(errors).slice(0, 3).join(' | ') : ''}`);
  await close();
}

/* ------------------------------------------------------------------ a phone */
{
  const { page, errors, close, E, now } = await lightTable({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const tab = async (i) => { await E((j) => document.querySelectorAll('.lt-ptabs .lt-tab')[j].click(), i); await frames(page); };
  const WANT = { 'Osc A': 'osca', 'Osc B': 'oscb', Filter: 'filter', Env: 'env', LFO: 'lfo', Mod: 'mod', FX: 'fx' }, bad = [];
  const words = await E(() => [...document.querySelectorAll('.lt-ptabs .lt-tab')].map((x) => x.textContent));
  for (const [i, w] of words.entries()) {
    await tab(i);
    const s = await E(() => {
      const root = document.querySelector('.lt'), body = document.querySelector('.pw-body');
      const ctl = [...root.querySelectorAll('button, select, [role=slider], .pk-dial')].filter((x) => x.getClientRects().length && !x.closest('.lt-stash'));
      // smaller than 44 px, it must reach 44 under a finger (a handle's own ::before, or its row)
      const reach = (x) => { const b = x.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2; return [[-20, 0], [20, 0], [0, -20], [0, 20]].every(([dx, dy]) => { const e = document.elementFromPoint(cx + dx, cy + dy); return !!e && (e === x || x.contains(e)); }); };
      const area = (x) => { const c = getComputedStyle(x, '::before'); return c.content !== 'none' && parseFloat(c.width) >= 44 && parseFloat(c.height) >= 44; };
      const tiny = ctl.filter((x) => { const b = x.getBoundingClientRect(); if ((b.width >= 44 && b.height >= 44) || (/lt-eh|lt-ring-h/.test(x.className) && area(x))) return false; x.scrollIntoView({ block: 'center' }); return !reach(x); }).map((x) => x.className || x.tagName);
      return { shown: [...root.querySelectorAll('.lt-sec')].filter((x) => x.getClientRects().length).map((x) => x.dataset.sec).join(' '), tiny, over: body.scrollWidth - body.clientWidth, n: ctl.length };
    });
    if (!s.shown.split(' ').includes(WANT[w]) || s.tiny.length || s.over > 1 || s.n <= 3) bad.push(`${w}: ${JSON.stringify(s).slice(0, 200)}`);
  }
  t.ok(words.join() === Object.keys(WANT).join() && !bad.length, `phone: each of the ${words.length} tabs shows its section, every control reaches 44 px and nothing runs out sideways${bad.length ? ': ' + bad.join('; ') : ''}`);
  await tab(4);
  await page.tap('.lt-lfo .lt-sock[data-src="4"]');
  await tab(0);
  // (a click, not a tap: ui/touch.js holds a touch on a knob back until it has been held 350 ms, so a quick tap here
  // doesn't make the patch the window's line says it will)
  await page.click('.lt-osc[data-sec="osca"] .pk-knob[data-key="a_pos"] .pk-dial');
  await frames(page);
  const { p } = await now();
  t.ok(p.m1_src === 4 && p.m1_dst === 1 && p.m1_amt > 0, `phone: a tap on LFO 1's jack, then the Osc A tab and a click on POS, makes the patch (${[p.m1_src, p.m1_dst, p.m1_amt].join()})`);
  t.ok(!ours(errors).length, `phone: no page errors${ours(errors).length ? ': ' + ours(errors).slice(0, 3).join(' | ') : ''}`);
  await close();
}

await S.close();
t.done();
