// The Grooves tab (app/src/ui/grooves.js) and tap-to-find, in one studio:
//   - tap-to-find: a dozen grooves across the library, each found first from its own jittered taps, from a shifted start
//     (tools/grooves-taps.js; in Node)
//   - hearing a groove: the engine plays its kick, snare and hat on a preview track that is never in History, with the
//     song's own drums muted for it, and Stop puts everything back; a tab closed while one plays comes back without it
//   - putting one at a bar, or dragging it onto the arranger: a clip on the drums signed by you, one undo step
//   - taps on the pads find the beat that was tapped, at its tempo; F J K play the pads until Esc
//   - Build drums for the song says its plan, changing nothing, then builds it: one clip per section, one undo step
//   - the demo agent's beat comes from the library as cards, and a kept one is the agent's
// The library, feel, the song creator's plans and the agents' tools are test/unit/grooves.test.js and
// grooves-tools.test.js.
//   node tools/grooves-test.js
import { inThread } from './grooves-taps.js';
import { frames, oneStudio, pageErrors, ready } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('grooves');
const sweep = inThread('from a shifted start (the taps begin on beat 2 and a half)', { skip: 1.5, sample: 12 });
sweep.catch(() => {}); // (awaited below)
const S = await oneStudio();
const { page, errors } = await S.fresh('demo', { width: 1600, height: 1000, init: () => localStorage.setItem('overdub:welcomed', '1') });
const E = (fn, a) => page.evaluate(fn, a);
const until = (fn, arg, ms = 15000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const song = () => E(() => { const { tracks, sections } = window.overdub.store.get(); return JSON.stringify([tracks, sections, window.overdub.store.history.length]); });

await E(() => { const o = window.overdub; o.ui.setOpen('bottom', true); o.ui.setOpen('left', false); return o.engine.start(); });
await page.click('#ew-tab-grooves');
await page.click('.gv-style[data-style="funk"]');
await page.click('.gv-row[data-groove="funk/ghost-notes"]');
const tab = await E(() => ({ title: document.querySelector('.gv-title').textContent, rows: [...document.querySelectorAll('.gv-row')].map((r) => r.dataset.groove) }));
const s0 = await song();

/* ------------------------------------------------------------------ hearing one */
const heard = await E(async () => {
  const o = window.overdub, drums = () => o.store.get().tracks.filter((t) => t.instrument?.device === 'core.drums' && !/^Hearing /.test(t.name)).map((t) => !!t.mute).join();
  const r = await o.grooves.hear('funk/ghost-notes', { alone: false }), a = o.grooves.hearing(), inst = o.engine.instance(a.track, 'instrument'), on0 = inst.noteOn, ons = new Set();
  inst.noteOn = function (p, ...x) { ons.add(p); return on0.call(this, p, ...x); };
  for (const t0 = performance.now(); performance.now() - t0 < 10000 && ![36, 38, 42].every((p) => ons.has(p));) await new Promise((w) => setTimeout(w, 30));
  const out = { ok: r.ok, ons: [...ons].sort().join(), during: drums(), name: o.store.track(a.track).name };
  o.grooves.stop();
  return { ...out, after: drums(), playing: o.engine.playing };
});
T.ok(tab.title === 'Funk, Ghost notes' && tab.rows.length > 3 && tab.rows.every((id) => id.startsWith('funk/')) && heard.ok && ['36', '38', '42'].every((p) => heard.ons.split(',').includes(p)) && /^Hearing /.test(heard.name),
  `the tab opens on a style's grooves; Hear plays one: the engine gets its kick, snare and hat (${heard.ons}) on "${heard.name}"`);
T.ok(heard.during === 'true' && heard.after === 'false' && !heard.playing && await song() === s0, 'the song\'s drums are muted for it, and Stop puts the song back exactly, with nothing in History');

/* ------------------------------------------------------------------ putting one */
await page.fill('.gv-at input', '5');
await page.dispatchEvent('.gv-at input', 'change');
await page.fill('.gv-for input', '2');
await page.dispatchEvent('.gv-for input', 'change');
await page.click('.gv-put');
const clip = (name) => E((n) => { const o = window.overdub, f = o.store.get().tracks.flatMap((t) => t.clips.map((c) => ({ t, c }))).find((x) => x.c.name === n), l = o.store.history.at(-1); return f && [f.t.name, f.c.start, f.c.length, f.c.by, l.by, f.c.notes.length > 8, o.store.history.length].join(); }, name);
const n0 = JSON.parse(s0)[2], put = await clip('Funk, Ghost notes');
await E(() => window.overdub.store.undo());
const back = await song();
await E(() => {
  const o = window.overdub, d = o.store.get().tracks.find((t) => t.instrument?.device === 'core.drums'), x = o.arranger.xOf(32.1), y = o.arranger.yOf(d.id);
  const row = document.querySelector('.gv-row[data-groove="funk/open-hats"]'), r = row.getBoundingClientRect();
  for (const [type, cx, cy] of [['pointerdown', r.left + 20, r.top + 10], ['pointermove', r.left + 40, r.top - 20], ['pointermove', x, y], ['pointerup', x, y]]) row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, buttons: 1, clientX: cx, clientY: cy }));
});
await until(() => window.overdub.store.get().tracks.some((t) => t.clips.some((c) => c.name === 'Funk, Open hats')));
const dragged = await clip('Funk, Open hats');
await E(() => window.overdub.store.undo());
T.ok(put === `Drums,16,8,you,you,true,${n0 + 1}` && back === s0, `Put it at bar 5 for 2 bars: a clip on Drums signed by you (${put}), and one undo takes it out`);
T.ok(dragged?.startsWith('Drums,32,') && dragged.includes(',you,you,true,') && await song() === s0, `a groove dragged onto the arranger lands on the bar and track it's dropped on (${dragged})`);

/* ------------------------------------------------------------------ tap-to-find */
const ROCK = [[0, ['kick', 'hat']], [0.5, ['hat']], [1, ['snare', 'hat']], [1.5, ['hat']], [2, ['kick', 'hat']], [2.5, ['kick', 'hat']], [3, ['snare', 'hat']], [3.5, ['hat']]];
await page.click('.gv-style[data-style="jazz"]');
// (two bars at 100 BPM, given their times: Playwright's own aren't a drummer's)
const found = await E((rh) => {
  const o = window.overdub, t0 = performance.now();
  for (let bar = 0; bar < 2; bar++) for (const [b, vs] of rh) for (const v of vs) o.grooves.tap(v, t0 + (bar * 4 + b) * 600);
  o.grooves.find();
  const out = { rows: [...document.querySelectorAll('.gv-row')].map((r) => r.dataset.groove), head: document.querySelector('.gv-listhead').textContent, picked: o.grooves.selected(), plan: o.grooves.plan()?.summary || '' };
  o.grooves.clearTaps();
  return out;
}, ROCK);
T.ok(found.rows.length === 5 && found.rows.some((id) => /straight|eighths/.test(id)) && /taps at about (9\d|10\d) BPM/.test(found.head), `taps find the beat that was tapped, at its tempo: ${found.rows.join(', ')} ("${found.head.trim()}")`);
await page.click('.gv-pad[data-voice="kick"]');
for (const k of ['KeyJ', 'KeyK', 'KeyF', 'Escape', 'KeyK']) await page.keyboard.press(k);
const pads = await E(() => { const o = window.overdub, r = [o.grooves.taps().map((t) => t.voice).join(' '), !!o.engine.metronome]; o.grooves.clearTaps(); return r; });
await page.keyboard.press('KeyK');
T.ok(pads[0] === 'kick snare hat kick' && pads[1], `a tap on a pad and then F J K play the pads (${pads[0]}); after Esc, K is the click again`);

/* ------------------------------------------------------------------ Build drums for the song */
await page.click('.gv-style[data-style="pop"]');
await page.click('.gv-build');
await page.waitForSelector('.gv-plansay');
const say = () => E(() => ({ say: document.querySelector('.gv-plansay').textContent, notes: window.overdub.grooves.plan().plan.sections.map((x) => x.notes).join(), ending: window.overdub.grooves.plan().plan.ending?.bars.join() || 'none' }));
const loops = await say();
await page.click('.gv-end[data-end="ending"]');
const ends = await say(), still = await song();
await page.click('.gv-buildit');
await until((n) => window.overdub.store.history.length > n, n0);
const built = await E(() => { const o = window.overdub, p = o.store.get(), t = p.tracks.at(-1); return { name: t.name, at: t.clips.map((c) => `${c.start}+${c.length}`).join(), secs: p.sections.map((s) => `${s.start}+${s.length}`).join(), notes: t.clips.map((c) => c.notes.length).join(), by: [o.store.history.at(-1).by, ...t.clips.map((c) => c.by)].every((b) => b === 'you'), n: o.store.history.length }; });
await E(() => window.overdub.store.undo());
T.ok(/^Pop, verse groove in bars 1–4 and chorus groove in 5–8; fills at 4; no ending, so the loop goes round\. On a new track, Drums 2/.test(loops.say) && loops.ending === 'none' && ends.ending === '7,8' && still === s0, `Build drums says what it will do first, changing nothing: "${loops.say.slice(0, 120)}"; Ring out puts an ending in bars ${ends.ending}`);
T.ok(built.name === 'Drums 2' && built.at === built.secs && built.notes === ends.notes && built.by && built.n === n0 + 1 && await song() === s0, `then it builds that plan: ${built.name}, one clip per section (${built.at}; ${built.notes} notes), one undo step by you`);

/* ------------------------------------------------------------------ the demo agent */
const mock = await E(async () => {
  const o = window.overdub, { runMock } = await import('/app/src/agent/mock.js'), h = o.store.history.length;
  const run = runMock(o, 'give me a funk beat', { fast: true, emit: () => {}, setStatus: () => {} });
  let req = null;
  while (!req) { await new Promise((r) => setTimeout(r, 30)); req = [...o.tools.requests.values()].find((x) => x.kind === 'variations' && x.status === 'pending'); }
  const cards = req.cards.filter((c) => !c.original);
  o.tools.answer(req.id, { index: cards[0].index });
  await run;
  const c = o.store.get().tracks.at(-1).clips[0], out = { cards: cards.length, steps: o.store.history.length - h, by: c.by, name: c.name };
  o.store.undo();
  return out;
});
T.ok(mock.cards === 3 && mock.steps === 1 && mock.by === 'claude' && /^Funk, /.test(mock.name), `the demo agent's funk beat is ${mock.cards} cards from the library, and the one kept is a clip by the agent (${mock.name})`);

/* ------------------------------------------------------------------ a tab closed mid-listen: the save has the preview in it */
const during = await E(async () => {
  const o = window.overdub, saved = () => JSON.parse(localStorage.getItem('overdub:project') || '{"tracks":[]}').tracks;
  await o.grooves.hear('rock/straight-eighths', { alone: false });
  while (!saved().some((t) => /^Hearing /.test(t.name))) await new Promise((r) => setTimeout(r, 50));
  return saved().filter((t) => t.mute).map((t) => t.name).join();
});
await page.reload({ waitUntil: 'load' });
await ready(page);
await frames(page);
const after = await E(() => { const o = window.overdub, p = o.store.get(); return { tracks: p.tracks.map((t) => t.name + (t.mute ? ' (muted)' : '')).join(), hist: o.store.history.length }; });
T.ok(/Drums/.test(during) && after.tracks === JSON.parse(s0)[0].map((t) => t.name).join() && after.hist === 0, `a reload mid-listen comes back without the preview, the drums unmuted (${after.tracks})`);

const errs = pageErrors(errors).filter((e) => !/net::ERR|AudioContext|getUserMedia|NotAllowedError|NotFoundError/.test(e));
T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
await S.close();
for (const [c, m] of await sweep) T.ok(c, m);
T.done();
