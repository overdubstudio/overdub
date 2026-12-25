// The personal lexicon (agent/lexicon-personal.js; its data and storage are test/unit/lexicon.test.js): words people
// disagree on (warm, fat, tight) are asked once with two audible readings as A/B cards, the pick is kept as this person's
// meaning and used from then on without asking (and said). The adjust tool's side of it in Node, then the studio's once:
// the cards, hold to hear, the settings list (change it, forget it) and what an outside agent reads.
//
//   node tools/lexicon-test.js
import { tally } from './pw.js';
import { oneStudio, pageErrors } from './one-studio.js';
import { demoProject } from '../app/src/core/demo.js';

const t = tally('lexicon');
const KEY = 'overdub:lexicon-personal';

/* ------------------------------------------------------------------ 1. adjust through the tool boundary, in Node */
{
  const { createStore } = await import('../app/src/core/store.js');
  const tools = await import('../app/src/agent/tools.js');
  const P = await import('../app/src/agent/lexicon-personal.js');
  P.clear();
  const DEVS = {
    'core.keys': { id: 'core.keys', name: 'Keys', kind: 'instrument', cat: 'keys', params: [
      { key: 'bright', label: 'BRIGHT', role: 'tone', min: 0, max: 1, def: 0.5 },
      { key: 'body', label: 'BODY', role: 'level', min: 0, max: 1, def: 0.4 },
      { key: 'release', label: 'RELEASE', role: 'release', unit: 's', min: 0.01, max: 4, def: 0.5 },
    ] },
  };
  const getDevice = (id) => DEVS[id] || null;
  const store = createStore(null, { getDevice });
  store.dispatch([
    { type: 'track.add', ref: 'k', track: { name: 'Keys', instrument: { device: 'core.keys', params: { bright: 0.6 } } } },
    { type: 'clip.add', track: '$k', clip: { start: 0, length: 4, notes: 'C4@0.03:1 E4@1.02:1 G4@2:1' } },
  ], { by: 'you' });
  const events = [];
  const app = { store, devices: { getDevice }, ui: { emit: (n, x) => events.push([n, x]), toast() {} } };
  tools.installTools(app);
  const keys = () => store.get().tracks[0].instrument.params;

  const adjust = (input, by = 'claude') => app.tools.run('adjust', { target: { track: 'Keys' }, ...input }, { by });
  const asking = async () => { for (let i = 0; i < 200; i++) { const r = [...app.tools.requests.values()].find((x) => x.lexicon && x.status === 'pending'); if (r) return r; await new Promise((r2) => setImmediate(r2)); } return null; };
  const answer = (req, label) => app.tools.answer(req.id, label ? req.cards.find((c) => c.label === label).index : -1);

  // first "warmer": two cards, nothing changed until the pick
  const first = adjust({ axis: 'warmer', wait_seconds: 5 });
  const req = await asking();
  const labels = req.cards.filter((c) => !c.original).map((c) => c.label).sort().join(' | ');
  t.ok(labels === 'Darker top | Fuller low-mid' && req.cards.some((c) => c.original) && keys().bright === 0.6 && keys().body === undefined, `node: the first "warmer" asks with two readings and the original, and changes nothing yet (${labels})`);
  answer(req, 'Darker top');
  const r1 = await first, last = store.history.at(-1);
  t.ok(r1.ok && r1.picked === 'Darker top' && /darker top/.test(r1.learned || '') && keys().bright < 0.6 && last.label.startsWith('warmer (darker top)') && last.by === 'claude' && P.meaning('warm')?.reading === 'darker_top',
    `node: the pick is applied as one step by the agent, and learned (bright ${keys().bright}; "${last.label}")`);

  // from then on: no question, their meaning, said; the other way round for "colder"; each use counted
  const n0 = app.tools.requests.size, b0 = keys().bright;
  const r2 = await adjust({ axis: 'warmer' }), dimmed = keys().bright < b0;
  const chip = events.filter(([n, x]) => n === 'agent:tool' && x.phase === 'end' && x.name === 'adjust').at(-1)?.[1].chip;
  const r3 = await adjust({ axis: 'colder' }, 'mcp:probe');
  t.ok(!r2.asked && app.tools.requests.size === n0 && r2.personal === 'using your "warm": darker top' && dimmed && r2.ok && /using your "warm": darker top/.test(chip?.text || '')
    && r3.personal === 'using your "warm" the other way: brighter top' && r3.direction === 'more' && P.meaning('warm').uses === 2, `node: then it's used without asking, and said; "colder", from any agent, is the other way (${r2.personal}; ${r3.personal})`);

  // "Original" learns nothing; nor does a reading named for one call; a late pick is still applied and learned
  P.forget('warm');
  const asked = adjust({ axis: 'warm', wait_seconds: 5 });
  answer(await asking());
  const r4 = await asked;
  const r5 = await adjust({ axis: 'warmer', reading: 'fuller_lowmid' });
  const r6 = await adjust({ axis: 'warmer', reading: 'shiny' });
  t.ok(r4.ok && r4.picked === 'original' && r5.ok && !r5.asked && r5.reading === 'fuller_lowmid' && P.meaning('warm') === null && r6.error && /darker_top/.test(r6.hint), 'node: keeping the original, or naming a reading for one call, learns nothing; an unknown reading lists the real ones');
  const pend = await adjust({ axis: 'tighter', wait_seconds: 0 }, 'mcp:probe');
  answer(app.tools.requests.get(pend.id), 'Shorter tails');
  const late = await app.tools.run('get_variation_result', { id: pend.id }, { by: 'mcp:probe' });
  t.ok(pend.status === 'pending' && pend.readings.length === 2 && late.picked === 'Shorter tails' && P.meaning('tight')?.reading === 'shorter_tails', 'node: with no wait it answers "pending", and a pick made after is still applied and learned');
  P.clear();
}

/* ------------------------------------------------------------------ 2. the studio: cards, hold to hear, settings */
const S = await oneStudio(), short = demoProject();
short.tracks = short.tracks.filter((x) => x.name === 'Keys').map((x) => ({ ...x, clips: x.clips.slice(0, 1).map((c) => ({ ...c, start: 0, length: 4 })) }));
try {
  const { page, errors } = await S.fresh('demo');
  const E = (fn, arg) => page.evaluate(fn, arg);
  const run = (name, input, by = 'claude') => E(([n, i, b]) => window.overdub.tools.run(n, i, { by: b }), [name, input, by]);
  // (its Keys alone, for a bar: each reading is rendered and measured)
  await S.reset(page, short);
  await E(() => {
    window.bright = () => window.overdub.store.get().tracks.find((x) => x.name === 'Keys').instrument.params.bright;
    window.overdub.ui.show('agent');
    window.__first = window.overdub.tools.run('adjust', { axis: 'warmer', target: { track: 'Keys' }, wait_seconds: 60 }, { by: 'claude' });
  });
  await page.waitForSelector('.ag-vars', { timeout: 30000 });
  const card = await E(() => { const c = document.querySelector('.ag-vars'); return { head: c.querySelector('.ag-card-h').textContent.replace(/\s+/g, ' ').trim(), takes: [...c.querySelectorAll('.ag-take .ag-take-h b')].map((x) => x.textContent).sort().join(), hist: window.overdub.store.history.length, bright: window.bright() }; });
  t.ok(/asks which you mean/.test(card.head) && /“warmer” on the Keys/.test(card.head) && card.takes === 'Darker top,Fuller low-mid,Original', `the first "warmer" asks, two readings as A/B cards and Original: ${card.head}`);

  // hold to hear the darker one: a preview, not History; then keep it
  const take = page.locator('.ag-vars .ag-take', { hasText: 'Darker top' });
  await take.locator('.ag-hold').hover();
  await page.mouse.down();
  await page.waitForFunction((b) => window.bright() < b, card.bright, { timeout: 5000 }).catch(() => {});
  const held = await E(() => ({ bright: window.bright(), hist: window.overdub.store.history.length }));
  await page.mouse.up();
  await page.waitForFunction((b) => window.bright() === b, card.bright, { timeout: 5000 }).catch(() => {});
  const let_go = await E(() => window.bright());
  t.ok(held.bright < card.bright && held.hist === card.hist && let_go === card.bright, `hold to hear: bright ${card.bright} → ${held.bright} while held, back to ${let_go} on let-go, no History entry`);
  await take.locator('.ag-keep').click();
  const kept = await E(async (k) => { const r = await window.__first; return { r, words: JSON.parse(localStorage.getItem(k) || '{}').words, bright: window.bright(), said: [...document.querySelectorAll('.ag-card-done')].map((x) => x.textContent).join() }; }, KEY);
  t.ok(kept.r.ok && kept.r.picked === 'Darker top' && kept.bright < card.bright && kept.words?.warm?.reading === 'darker_top' && kept.words.warm.picks.darker_top === 1 && /Kept as your “warm”/.test(kept.said), `keeping it applies it, stores it in this browser and says so (${JSON.stringify(kept.words)})`);

  // the settings list: shown, changed, forgotten; and what an outside agent reads follows it
  await E(() => document.querySelector('.ag-hbtns button[aria-label="Agent settings"]').click());
  await page.selectOption('.ag-w[data-word="warm"] select', 'fuller_lowmid');
  const guide = async () => (await run('get_guide', { topic: 'lexicon' }, 'mcp:probe')).personal;
  const edited = (await guide()).words.warm?.means, used = await run('adjust', { axis: 'warmer', target: { track: 'Keys' } });
  t.ok(edited === 'fuller low-mid' && used.personal === 'using your "warm": fuller low-mid', `changed in Settings, it changes what "warmer" does and what get_guide tells outside agents (${used.personal})`);
  await page.click('.ag-w[data-word="warm"] .ag-w-x');
  const gone = await E((k) => ({ row: !!document.querySelector('.ag-w[data-word="warm"]'), stored: JSON.parse(localStorage.getItem(k) || '{}').words?.warm || null }), KEY);
  const g = await guide();
  t.ok(!gone.row && !gone.stored && !g.words.warm && g.asks.includes('warm'), 'forgotten, it is gone from the list, from storage and from what agents read, so the next "warmer" asks again');
  const errs = pageErrors(errors).filter((e) => !/EventSource|bridge/.test(e));
  t.ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
} catch (e) {
  t.ok(false, 'lexicon test threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
t.done();
process.exit(process.exitCode || 0);
