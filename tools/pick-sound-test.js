// Picking a sound (docs/INSTRUMENTS-UX.md, section 6.1): a new idea is a new track, and you pick its sound by hearing it.
// One blank song in the simple view, then the same song in the full studio, on the fast clock (tools/fast-clock.js):
//   the path    Tap a beat, R, taps; Hum it, R: the hum is a new Melody in the heard key, never on Drums, the card up
//   trials      ↓ previews (nothing in History), Back, Keep (one entry), ⌘Z; a held ↓ starts two trials at most
//   their ends  an agent reading the song sees the real sound; R keeps the sound first, ⌘Z takes take and sound apart;
//               another track selected puts it back, with Keep it
//   agents      suggest_sounds: a signed row, kept by you with the reason, refused for a bad id and while recording
//   typing      musical typing after a beat makes Keys and sounds there; a hum through Beatbox offers a melody
//   the heal    a reload mid-trial puts the real sound back
//   the browser a mismatch asks, a click tries, Back and a double-click's keep leave the song's loop alone
//   samples     a sampled sound on a slow network: the take waits and plays from its first note; a held key sounds late
// What a take is (kindOfTake), which sounds are offered, the aim and the tool's catalog: test/unit/pick-sound.test.js.
//   node tools/pick-sound-test.js
import path from 'node:path';
import { open, tally, OUTDIR } from './pw.js';
import { fast } from './fast-clock.js';
import { humWav } from './fake-wav.js';

const T = tally('pick-sound');
const HUM = humWav(path.join(OUTDIR, 'pick-sound', 'hum.wav'));
const C_MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);   // the hummed line's key
const s = await open('/tools/engine-test.html', { fakeAudio: HUM });
await fast(s, { fakeAudio: HUM, to: '/app/?view=simple' });
const { page } = s, E = (fn, a) => page.evaluate(fn, a), wait = (ms) => page.waitForTimeout(ms);
const until = (fn, a, ms = 8000) => page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false);
const ready = () => page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
const idle = () => until(() => window.overdub.input.recorder.state === 'idle');
const ST = () => E(() => {
  const o = window.overdub, p = o.store.get(), h = o.store.history, l = h.at(-1);
  return {
    dev: Object.fromEntries(p.tracks.map((t) => [t.name, t.instrument?.device])), notes: Object.fromEntries(p.tracks.map((t) => [t.name, t.clips.flatMap((c) => c.notes.map((n) => n.p))])),
    sel: o.store.track(o.ui.state.selection.track)?.name, hist: h.length, last: l && { by: l.by, label: l.label, reason: l.reason || '', audition: !!l.audition }, trying: o.sounds.trying()?.device || null,
    card: !!o.sounds.current && !!document.querySelector('.snd-card'), focus: document.activeElement?.closest?.('.ledger-row')?.textContent || '', loop: JSON.stringify(p.loop),
  };
});
const tryOn = async (name, device) => { await E(([n, d]) => { const o = window.overdub, id = o.store.get().tracks.find((t) => t.name === n).id; o.ui.select({ track: id }); o.sounds.offer({ track: id, from: 'header' }); return o.sounds.try(id, { device: d }); }, [name, device]); return until((d) => window.overdub.sounds.trying()?.device === d, device); };

try {
  await ready();
  // (the two smallest kits, each held on its way until it's let go, as on a slow network, once `slow`; no other comes at all)
  const gates = {};
  let slow = false;
  const kitOf = (id) => E((d) => window.overdub.devices.getDevice(d).data.kit.slice(7), id);
  for (const id of ['core.flute', 'core.cello']) { let go; const p = new Promise((r) => { go = r; }); gates[await kitOf(id)] = { id, p, go }; }
  const letIn = (id) => Object.values(gates).find((g) => g.id === id).go();
  await page.route(/\/app\/kits\/[0-9a-f]{64}\.odkz?$/, async (r) => { const g = gates[r.request().url().match(/([0-9a-f]{64})\.odkz?$/)[1]]; if (!g || !slow) return r.abort().catch(() => {}); await g.p; await r.continue().catch(() => {}); });
  /* ---- the path */
  await E(() => window.overdub.onboard.firstMinute('tap'));
  await until(() => window.overdub.engine.playing);
  await page.keyboard.press('r');
  await until(() => window.overdub.input.recorder.state === 'rec');
  for (const k of ['f', 'k', 'j', 'k', 'f', 'k', 'j', 'k']) { await page.keyboard.press(k); await wait(250); }
  await page.keyboard.press('Space');
  await idle();
  const beat = await ST();
  await E(() => { const o = window.overdub; o.engine.stop(); o.ui.show('sketch'); o.input.emit('sketch:mode', 'hum'); o.input.recorder.setCountIn(0); });
  await wait(100);
  await page.keyboard.press('r');
  await wait(4500);
  await page.keyboard.press('Space');
  await idle();
  await until(() => !!window.overdub.sounds.current && !!document.activeElement?.closest('.ledger-row'));
  const h = await ST(), ps = h.notes.Melody || [];
  T.ok(beat.notes.Drums.length >= 6 && h.notes.Drums.length === beat.notes.Drums.length && ps.length >= 4 && ps.every((p) => C_MAJOR.has(p % 12)) && h.sel === 'Melody',
    `Tap a beat, then Hum it: the hum is a new track, Melody, selected, in the key heard, and Drums is as it was (Drums ${h.notes.Drums?.length}, Melody ${ps.join(' ')})`);
  T.ok(h.card && h.dev.Melody === 'core.keys' && /Lamp Tines/.test(h.focus), `the card comes up on it by itself, the sound it has now in focus ("${h.focus}")`);

  /* ---- trials */
  await page.keyboard.press('ArrowDown');
  await until(() => window.overdub.sounds.trying()?.device === 'core.wavetable');
  const a = await ST();
  await page.keyboard.press('Escape');
  await until(() => !window.overdub.sounds.trying());
  const b = await ST();
  T.ok(a.trying === 'core.wavetable' && a.dev.Melody === 'core.wavetable' && a.hist === h.hist && b.dev.Melody === 'core.keys' && b.hist === h.hist, `↓ previews the next sound and Esc puts Lamp Tines back, nothing in History (${a.dev.Melody} → ${b.dev.Melody})`);
  await tryOn('Melody', 'core.wavetable');
  await until(() => !!document.querySelector('.snd-card')?.contains(document.activeElement));
  await page.keyboard.press('Enter');
  await until((n) => window.overdub.store.history.length > n, h.hist);
  const c = await ST();
  await page.keyboard.press('Meta+z');
  await wait(100);
  const d = await ST();
  T.ok(c.hist === h.hist + 1 && c.last.by === 'you' && !c.last.audition && c.last.label === 'Melody: Light Table (was Lamp Tines)' && d.dev.Melody === 'core.keys' && d.hist === h.hist && d.notes.Melody.join() === ps.join(),
    `Enter keeps it: one entry by you ("${c.last.label}"), and one ⌘Z puts the sound back, the notes untouched`);
  await E(() => { const o = window.overdub; o.__pv = 0; o.store.on('change', (e) => { if (e.kind === 'preview' && (e.ops || []).some((x) => x.type === 'instrument.set' && !x._restore)) o.__pv++; }); o.sounds.offer({ track: o.ui.state.selection.track, from: 'header' }); });
  await until(() => !!document.querySelector('.snd-card')?.contains(document.activeElement));
  for (let i = 0; i < 8; i++) { await page.keyboard.down('ArrowDown'); await wait(50); }
  await page.keyboard.up('ArrowDown');
  await wait(400);
  const pv = await E(() => { const n = window.overdub.__pv; window.overdub.sounds.back(); return n; });
  T.ok(pv >= 1 && pv <= 2, `a held ↓ starts two trials at most, not one a row (${pv})`);

  /* ---- what ends a trial */
  await tryOn('Melody', 'core.wavetable');
  const read = await E(async () => { const o = window.overdub, r = await o.tools.run('get_project', {}, { by: 'claude' }); return { sees: /Lamp Tines/.test(r.song || JSON.stringify(r)), trying: !!o.sounds.trying() }; });
  T.ok(read.sees && !read.trying && (await ST()).dev.Melody === 'core.keys', 'an agent that reads the song mid-trial sees the sound it really has, and the trial is over');
  await tryOn('Melody', 'core.wavetable');
  await page.keyboard.press('r');
  await until(() => window.overdub.input.recorder.state === 'rec');
  await wait(2500);
  await page.keyboard.press('Space');
  await idle();
  await until((n) => window.overdub.store.history.length >= n, d.hist + 2);
  const r0 = await ST();
  await page.keyboard.press('Meta+z'); await wait(100);
  const r1 = await ST();
  await page.keyboard.press('Meta+z'); await wait(100);
  const r2 = await ST();
  T.ok(r0.hist === d.hist + 2 && r1.dev.Melody === 'core.wavetable' && r1.notes.Melody.join() === ps.join() && r2.dev.Melody === 'core.keys' && r2.hist === d.hist,
    `R mid-trial keeps the sound, then records: ⌘Z takes the take, a second ⌘Z the sound (${r0.dev.Melody}, ${r1.dev.Melody}, ${r2.dev.Melody}; History +${r0.hist - d.hist})`);
  await tryOn('Melody', 'core.wavetable');
  await E(() => { const o = window.overdub; o.ui.select({ track: o.store.get().tracks.find((t) => t.name === 'Drums').id }); });
  await until(() => [...document.querySelectorAll('.ew-toast button')].some((x) => /Keep it/.test(x.textContent)));
  const away = await ST();
  await E(() => [...document.querySelectorAll('.ew-toast button')].find((x) => /Keep it/.test(x.textContent))?.click());
  await wait(200);
  const kept = await ST();
  T.ok(away.dev.Melody === 'core.keys' && away.dev.Drums === beat.dev.Drums && kept.dev.Melody === 'core.wavetable' && kept.hist === away.hist + 1, 'another track selected mid-trial puts the sound back, and the toast’s Keep it keeps it after all, in one step');
  await tryOn('Melody', 'core.strings');
  await page.keyboard.press('Meta+z'); await wait(500);
  const un = await ST();
  T.ok(un.dev.Melody === 'core.keys' && !un.trying && un.hist === away.hist, `⌘Z of a kept sound while another is tried: the trial goes back first and the undo holds (${un.dev.Melody})`);
  await E(() => window.overdub.store.redo());
  await E(() => window.overdub.store.undo());

  /* ---- an agent's suggestion */
  const sg = await E(async () => {
    const o = window.overdub, id = o.store.get().tracks.find((t) => t.name === 'Melody').id, w = (ms) => new Promise((r) => setTimeout(r, ms));
    o.ui.select({ track: id });
    const ok = await o.tools.run('suggest_sounds', { sounds: [{ device: 'core.brass', why: 'bright, cuts through' }] }, { by: 'claude' });
    await w(150);
    const row = [...document.querySelectorAll('.ledger-row')].find((x) => /Brass Rail/.test(x.textContent));
    const signed = !!row?.querySelector('.by-agent') && /bright, cuts through/.test(row.textContent);
    o.sounds.try(id, { device: 'core.brass' }); await w(400);
    o.sounds.keep(); await w(100);
    const l = o.store.history.at(-1), res = await o.tools.run('get_variation_result', { id: ok.id }, { by: 'claude' });
    const bad = await o.tools.run('suggest_sounds', { sounds: [{ device: 'x', why: 'y' }] }, { by: 'claude' });
    o.store.undo();
    await o.input.recorder.record({ countIn: 0 });
    const rec = await o.tools.run('suggest_sounds', { sounds: [{ device: 'core.brass', why: 'b' }] }, { by: 'claude' });
    o.input.recorder.cancel?.(); await o.input.recorder.stop?.(); o.sounds.close?.();
    return { signed, by: l.by, reason: l.reason || '', kept: res.kept, picked: res.picked?.device, bad: bad.error, rec: rec.error };
  });
  T.ok(sg.signed && sg.by === 'you' && /Claude/.test(sg.reason) && sg.kept && sg.picked === 'core.brass' && sg.bad === 'no instrument "x"' && sg.rec === 'the person is recording',
    `suggest_sounds adds a signed row; kept, it's by you for Claude's reason and the agent is told; a bad id and a take running are refused (${JSON.stringify(sg)})`);

  /* ---- a hum through Beatbox, and musical typing over a beat */
  await E(() => { const o = window.overdub; o.engine.stop(); o.store.dispatch({ type: 'track.remove', track: o.store.get().tracks.find((t) => t.name === 'Melody').id }, { by: 'you' }); o.ui.select({ track: o.store.get().tracks[0].id }); o.ui.show('sketch'); o.input.emit('sketch:mode', 'tap'); });
  await until(() => !!document.querySelector('.sk-bb')?.getClientRects().length);
  await E(() => document.querySelector('.sk-bb').click());
  await wait(4500);
  await E(() => document.querySelector('.sk-bb').click());
  await until(() => [...document.querySelectorAll('button')].some((x) => x.textContent.trim() === 'Make it a melody'));
  await E(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Make it a melody')?.click());
  await until(() => window.overdub.store.get().tracks.some((t) => t.name === 'Melody'));
  const bb = await ST();
  T.ok(bb.notes.Melody?.length >= 4 && bb.notes.Drums.length === beat.notes.Drums.length, `a tune hummed into Beatbox is offered as a melody, and lands on a track of its own (${bb.notes.Melody?.join(' ')})`);
  await E(() => { const o = window.overdub; o.sounds.close?.(); o.ui.select({ track: o.store.get().tracks.find((t) => t.name === 'Drums').id }); o.__live = []; const f = o.engine.liveNoteOn; o.engine.liveNoteOn = function (t, ...x) { o.__live.push(o.store.track(t)?.name); return f.call(this, t, ...x); }; o.input.setMode(null); o.input.qwerty.toggle(true); });
  await page.keyboard.press('a');
  await until(() => window.overdub.__live.length > 0);
  const mt = await ST(), live = await E(() => { window.overdub.input.qwerty.toggle(false); return window.overdub.__live; });
  T.ok(mt.dev.Keys === 'core.keys' && mt.sel === 'Keys' && live.length && live.every((x) => x === 'Keys'), `musical typing with Drums selected makes Keys and the note sounds there, never on the drums (${live.join()})`);

  /* ---- a reload mid-trial, into the full studio */
  await tryOn('Keys', 'core.wavetable');
  const left = await until(() => !!localStorage.getItem('overdub:sound-trying'));
  await wait(600);
  slow = true;
  await page.goto(s.base + '/app/?view=full', { waitUntil: 'load' });
  await ready();
  const heal = await ST();
  T.ok(left && heal.dev.Keys === 'core.keys' && heal.notes.Melody?.join() === bb.notes.Melody.join() && !(await E(() => localStorage.getItem('overdub:sound-trying'))), `a reload mid-trial: the song comes back with the sound it had, the trial forgotten (${heal.dev.Keys})`);

  /* ---- the browser */
  await E(() => { const o = window.overdub; o.store.dispatch({ type: 'project.set', patch: { loop: { on: true, start: 16, end: 24 } } }, { by: 'you', label: 'loop' }); o.ui.select({ track: o.store.get().tracks.find((t) => t.name === 'Drums').id }); o.ui.show('browser'); });
  const row = '.br-row[data-device="core.wavetable"]';
  await until((q) => !!document.querySelector(q)?.getClientRects().length, row);
  const w0 = await ST();
  await page.click(row);
  const asked = await until(() => [...document.querySelectorAll('[role=menuitem]')].some((x) => /New track with Light Table/.test(x.textContent)));
  const w1 = await ST();
  await page.keyboard.press('Escape');
  await E(() => { const o = window.overdub; o.ui.select({ track: o.store.get().tracks.find((t) => t.name === 'Keys').id }); });
  await wait(100);
  await page.click(row);
  await until(() => window.overdub.sounds.trying()?.device === 'core.wavetable');
  const w2 = await ST();
  await E(() => window.overdub.sounds.back());
  await wait(200);
  const w3 = await ST();
  T.ok(asked && w1.dev.Drums === w0.dev.Drums && w1.hist === w0.hist && w2.dev.Keys === 'core.wavetable' && w3.dev.Keys === 'core.keys' && w3.hist === w0.hist, 'the browser: a synth clicked with Drums selected asks and changes nothing; with Keys selected it is a trial, and Back leaves nothing in History');
  await E(() => window.overdub.engine.stop());
  await page.dblclick(row);
  await wait(500);
  const w4 = await ST();
  T.ok(w4.dev.Keys === undefined ? w4.dev['Light Table'] === 'core.wavetable' : w4.dev.Keys === 'core.wavetable', 'a double-click keeps the sound on the track');
  T.ok(w4.hist === w0.hist + 1 && [w2, w3, w4].every((x) => x.loop === w0.loop), `in one undo step, and the song's own loop is never moved by a trial (${w4.loop})`);

  /* ---- a sampled sound on a slow network */
  const add = (name, device, ops = []) => E(([name, device, ops]) => window.overdub.store.dispatch([{ type: 'track.add', ref: 't', track: { name, instrument: { device } } }, ...ops], { by: 'you' }).created.t, [name, device, ops]);
  const peak = (id) => E(async (id) => { const o = window.overdub; let a = -180; for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 60)); a = Math.max(a, (await o.engine.voices())[id]?.peak ?? -180); } return a; }, id);
  const kit = (id, state) => until(([id, state]) => window.overdub.engine.instance(id)?.data?.state === state, [id, state], 30000);
  await E(() => { const o = window.overdub; o.engine.stop(); o.sounds.close?.(); });
  const ch = await add('Chords', 'core.keys', [{ type: 'clip.add', track: '$t', clip: { start: 0, length: 8, notes: 'C5@0:4' } }]);
  await E((t) => { const o = window.overdub; window.__on = []; window.__waited = 0; o.engine.on('kitwait', () => window.__waited++); o.engine.on('transport', (e) => { if (e.playing) window.__on.push(e.beat); }); o.ui.select({ track: t }); o.sounds.offer({ track: t, from: 'header' }); o.sounds.try(t, { device: 'core.flute' }); }, ch);
  await until(() => /^Loading .* samples/.test(document.querySelector('.snd-status')?.textContent || ''));
  await wait(600);
  const ld = await E(() => ({ playing: window.overdub.engine.playing, status: document.querySelector('.snd-status')?.textContent || '' }));
  letIn('core.flute');
  await until(() => window.__on.length > 0, null, 30000);
  const chord = await peak(ch); await E(() => { const o = window.overdub; o.sounds.back(); o.sounds.close?.(); o.engine.stop(); });
  T.ok(!ld.playing && /once they’re in/.test(ld.status) && chord > -50, `a sampled sound tried while its samples load says so and waits; the take then starts from its first note, heard ("${ld.status}"; ${chord.toFixed(0)} dBFS)`);
  const gt = await add('Cello', 'core.cello');
  await kit(gt, 'loading');
  await E((g) => window.overdub.engine.liveNoteOn(g, 48, 0.9), gt);
  await wait(200);
  const before = await peak(gt);
  letIn('core.cello');
  await kit(gt, 'ready');
  const key = await peak(gt), waited = await E((g) => { window.overdub.engine.liveNoteOff(g, 48); return window.__waited; }, gt);
  T.ok(before < -100 && waited === 1 && key > -50, `a key pressed while its instrument's samples load, still down, sounds once they're in (${before.toFixed(0)}, then ${key.toFixed(0)} dBFS)`);

  const errs = s.errors.filter((e) => !/favicon|net::|Failed to load resource|fonts\.g/i.test(e));
  T.ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
} catch (e) { T.ok(false, 'ran to the end: ' + (e?.stack || e)); } finally { await s.close(); }
T.done();
