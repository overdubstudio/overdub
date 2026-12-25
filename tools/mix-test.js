// The mixing panes [ui-mix], in one studio with a real mouse and keyboard. Each move must reach the song in one step
// signed you, and undo must bring the song back exactly:
//   - the rack: the selected track's chain; a knob's drag, the footswitch, a drag by the grip, Alt+→, ×, + Effect by
//     search, an instrument's knob, a drop from the browser; a device the agent wrote signed, its code shown read-only
//   - the browser: a guitar rig in one step; an instrument on trial leaves nothing in History, Back leaves nothing at
//     all, Keep is one step; on a drum track another instrument asks first
//   - the mixer: fader, pan, mute, solo and a typed level reach the song, and what the engine plays (its live meters)
//   - the inspector's Transpose; the Song menu's project file, MIDI, log and mix, each read back; New song and its Undo;
//     a file that isn't a song refused
//   - a shared song's kept-off devices: Devices opens on the first track that has one, and its picker names them
// (The WAV, MIDI and zip encoders are test/unit/export-formats.test.js; the parsers are test/unit/helpers/formats.js.)
//   node tools/mix-test.js
import fs from 'node:fs';
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';
import { encodeShare } from '../app/src/core/share.js';
import '../app/src/devices/builtin/index.js';
import '../app/src/devices/library/index.js';
import { parseWav, parseMidi } from '../test/unit/helpers/formats.js';
import { demoProject } from '../app/src/core/demo.js';

const T = tally('mix');
const S = await oneStudio();
const { page, errors } = await S.fresh('demo', { init: () => localStorage.setItem('overdub:welcomed', '1') });
page.setDefaultTimeout(15000);
const E = (fn, a) => page.evaluate(fn, a);
// (all of it but meta: when it was last touched, and who has ever signed it)
const song = () => E(() => { const { meta: _, ...p } = window.overdub.store.get(); return JSON.stringify(p); });
const steps = () => E(() => window.overdub.store.history.length);
const undo = async () => { await E(() => window.overdub.store.undo()); await frames(page); };
const drag = async (a, b, n = 8) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: n }); await page.mouse.up(); await frames(page); };
const mid = (sel) => E((q) => { const el = document.querySelector(q); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
// a gesture: do it, look at what it left, undo it. why: '' when it was one step by you and undo was exact
const once = async (what, look, arg) => {
  const s0 = await song(), n0 = await steps();
  await what();
  await frames(page);
  const got = await E(look, arg), n1 = await steps(), last = await E(() => { const x = window.overdub.store.history.at(-1); return { by: x?.by, type: x?.ops[0]?.type, label: x?.label }; });
  await undo();
  return { got, last, why: n1 !== n0 + 1 ? `${n1 - n0} steps` : last.by !== 'you' ? `by ${last.by}` : await song() !== s0 ? 'undo is not exact' : '' };
};
const all = (rows, msg) => { const bad = rows.filter(([, r, fine]) => r.why || !fine(r.got, r.last)).map(([name, r]) => `${name}: ${r.why || JSON.stringify(r.got)}`); T.ok(!bad.length, `${msg}${bad.length ? ' | ' + bad.join('; ') : ` (${rows.map(([n]) => n).join(', ')})`}`); };

/* ------------------------------------------------------------------ the rack */
const G = await E(() => { const a = window.overdub, t = a.store.get().tracks.find((x) => x.kind === 'audio' && x.inserts.length >= 3); a.ui.select({ track: t.id, clip: null, notes: [], insert: null }); a.ui.show('rack'); return { id: t.id, ids: t.inserts.map((x) => x.id) }; });
await page.waitForSelector('.rk-card:not(.rk-inst) .ewf, .rk-card:not(.rk-inst) .pf');
await frames(page, 3);
const cards = await E(() => [...document.querySelectorAll('.rk-card:not(.rk-inst)')].map((c) => c.dataset.insert).join());
const knob = await E(() => { const c = document.querySelector('.rk-card:not(.rk-inst) .kn-dial, .rk-card:not(.rk-inst) .mk'); return { fx: c.closest('.rk-card').dataset.insert, key: c.closest('[data-key]').dataset.key }; });
const chain = (id) => window.overdub.store.track(id).inserts.map((x) => x.id).join();
const sw = await E(() => document.querySelector('.rk-card:not(.rk-inst) :is(.pd-sw, .pf-sw)').closest('.rk-card').dataset.insert);
const [i0, i1, ...rest] = G.ids, swapped = [i1, i0, ...rest].join(), lastId = G.ids.at(-1);
const kv = await E(({ g, k }) => { const f = window.overdub.store.insert(g, k.fx); return f.params[k.key] ?? null; }, { g: G.id, k: knob });
T.ok(cards === G.ids.join(), `the rack shows the selected track's chain in order (${G.ids.length} devices)`);
all([
  ['a knob', await once(async () => { const p = await mid(`.rk-card[data-insert="${knob.fx}"] [data-key="${knob.key}"] :is(.kn-dial, .mk), .rk-card[data-insert="${knob.fx}"] .mk`); await drag(p, { x: p.x, y: p.y - 48 }); }, ({ g, k }) => window.overdub.store.insert(g, k.fx).params[k.key], { g: G.id, k: knob }), (v, l) => typeof v === 'number' && v !== kv && l.type === 'insert.set'],
  ['the footswitch', await once(() => page.click(`.rk-card[data-insert="${sw}"] :is(.pd-sw, .pf-sw)`), ({ g, i }) => [window.overdub.store.insert(g, i).on, document.querySelector(`.rk-card[data-insert="${i}"]`).classList.contains('off')].join(), { g: G.id, i: sw }), (v) => v === 'false,true'],
  ['the grip', await once(async () => { const p = await E(() => { const cs = [...document.querySelectorAll('.rk-card:not(.rk-inst)')]; cs[0].scrollIntoView({ inline: 'start' }); const a = cs[0].querySelector('.rk-grip').getBoundingClientRect(), b = cs[1].getBoundingClientRect(); return { x: a.left + a.width / 2, y: a.top + a.height / 2, to: b.left + b.width * 0.8 }; }); await drag(p, { x: p.to, y: p.y + 2 }, 10); }, chain, G.id), (v) => v === swapped],
  ['Alt+→', await once(async () => { await E((i) => { const a = window.overdub; a.ui.select({ insert: i }); a.ui.state.focus = 'rack'; }, i0); await page.keyboard.press('Alt+ArrowRight'); }, chain, G.id), (v) => v === swapped],
  ['×', await once(async () => { await mid(`.rk-card[data-insert="${lastId}"] .rk-x`); await page.click(`.rk-card[data-insert="${lastId}"] .rk-x`); }, chain, G.id), (v) => v === G.ids.slice(0, -1).join()],
  ['+ Effect', await once(async () => { await page.click('.rk-head button:has-text("Effect")'); await page.waitForSelector('.rk-picker .rk-q'); await page.keyboard.type('chorus'); await frames(page); await page.keyboard.press('Enter'); }, (g) => { const l = window.overdub.store.track(g).inserts; return `${l.length} ${l.at(-1).device} ${window.overdub.devices.getDevice(l.at(-1).device).name}`; }, G.id), (v) => +v.split(' ')[0] === G.ids.length + 1 && /chorus/i.test(v)],
  ['a drop', await once(() => E(() => { const dt = new DataTransfer(), b = document.querySelector('.rk-board'), r = b.getBoundingClientRect(), o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + r.height / 2 }; dt.setData('application/x-overdub-device', JSON.stringify({ id: 'core.delay', kind: 'effect' })); b.dispatchEvent(new DragEvent('dragover', o)); b.dispatchEvent(new DragEvent('drop', o)); }), (g) => window.overdub.store.track(g).inserts.map((x) => x.device), G.id), (v) => v.length === G.ids.length + 1 && v[0] === 'core.delay'],
], 'the rack: each move is one step by you, undone exactly');

// a device the agent wrote in this song: signed, and its code read-only
await E((g) => {
  const a = window.overdub, kernel = '({ create() { return { process(L, R, n, p) { for (let i = 0; i < n; i++) { L[i] = Math.tanh(L[i] * (1 + 9 * p.drive)); R[i] = Math.tanh(R[i] * (1 + 9 * p.drive)); } } }; } })';
  a.store.dispatch({ type: 'device.define', device: { id: 'claude.mix-test-fuzz', name: 'Test Fuzz', kind: 'effect', cat: 'fuzz', blurb: 'a fuzz', params: [{ key: 'drive', label: 'DRIVE', min: 0, max: 1, def: 0.5, role: 'drive' }], kernel } }, { by: 'claude', label: 'wrote a fuzz' });
  a.store.dispatch({ type: 'insert.add', track: g, insert: { device: 'claude.mix-test-fuzz' } }, { by: 'claude', label: 'tried it' });
}, G.id);
await frames(page, 3);
const fuzz = await E((g) => window.overdub.store.track(g).inserts.at(-1).id, G.id);
await mid(`.rk-card[data-insert="${fuzz}"] .rk-ib[title="View its code"]`);
await page.click(`.rk-card[data-insert="${fuzz}"] .rk-ib[title="View its code"]`);
await page.waitForSelector('.rk-sheet .rk-code');
const code = await E((f) => ({ by: !!document.querySelector(`.rk-card[data-insert="${f}"] .badge-agent`), src: document.querySelector('.rk-code').textContent, edit: !!document.querySelector('.rk-code textarea, .rk-code [contenteditable]') }), fuzz);
await E(() => document.querySelector('.rk-sheet .ew-iconbtn').click());
T.ok(code.by && /tanh/.test(code.src) && !code.edit, 'a device the agent wrote wears its author, and View code shows its kernel read-only');
await undo(); await undo();

/* ------------------------------------------------------------------ the browser */
await E(() => { window.overdub.ui.show('browser'); [...document.querySelectorAll('.br-sec')].filter((b) => /Guitar rigs|Instruments/i.test(b.textContent) && b.getAttribute('aria-expanded') === 'false').forEach((b) => b.click()); });
await frames(page);
await E(() => [...document.querySelectorAll('.br-group')].find((g) => /Guitar rigs/i.test(g.textContent))?.querySelector('.br-sub.closed .br-subh')?.click());
await page.waitForSelector('.br-row.br-rig');
const row = async (sel) => { await mid(sel); await page.click(sel); await frames(page); };
const rig = await once(() => row('.br-row.br-rig'), (g) => window.overdub.store.track(g).inserts.length, G.id);
const K = await E(() => { const a = window.overdub, k = a.store.get().tracks.find((x) => x.name === 'Keys'), d = a.devices.listDevices({ kind: 'instrument' }).find((x) => x.cat !== 'drums' && x.id !== k.instrument.device && document.querySelector(`.br-row[data-device="${x.id}"]`)); a.ui.select({ track: k.id, clip: null, insert: null }); return { id: k.id, dev: d.id, name: d.name, was: k.instrument.device }; });
await frames(page);
const plays = () => E((i) => window.overdub.store.track(i).instrument.device, K.id), pick = `.br-row[data-device="${K.dev}"]`;
const s0 = await song(), n0 = await steps();
await row(pick);
const trying = [await plays(), await steps() - n0];
await page.click('.br-target .br-back');
await frames(page);
const back = await song() === s0 && await steps() === n0;
await row(pick);
await page.click('.br-target .br-keep');
await frames(page);
const kept = [await plays(), await steps() - n0, await E(() => window.overdub.store.history.at(-1).by)];
await undo();
T.ok(rig.got >= 2 && !rig.why && /^rig: /.test(rig.last.label), `a rig puts its whole chain on the track in one step, undone exactly ("${rig.last.label}", ${rig.got} devices${rig.why ? '; ' + rig.why : ''})`);
T.ok(trying.join() === `${K.dev},0` && back && kept.join() === `${K.dev},1,you` && await plays() === K.was, `${K.name} on Keys is a trial: it plays and History has nothing; Back leaves the song as it was; Keep is one step by you, undone in one (${trying}; ${kept})`);
const drums = await E(() => { const a = window.overdub, t = a.store.get().tracks.find((x) => x.instrument?.device === 'core.drums'); a.ui.select({ track: t.id, clip: null, insert: null }); return t.id; });
await frames(page);
await row(pick);
const asks = [await E(() => document.querySelectorAll('.ek-pop .ek-item').length), await song() === s0];
const own = await once(() => page.keyboard.press('Enter'), (d) => { const p = window.overdub.store.get(); return [p.tracks.at(-1).instrument.device, window.overdub.store.track(d).instrument.device].join(); }, drums);
T.ok(asks.join() === '2,true' && own.got === `${K.dev},core.drums` && !own.why, `on the drum track it asks first and changes nothing; Enter gives it a track of its own, the kit untouched (${own.got}${own.why ? '; ' + own.why : ''})`);
// an instrument's knob, and the inspector's Transpose
await E((k) => { const a = window.overdub; a.ui.select({ track: k, insert: null }); a.ui.show('rack'); }, K.id);
await page.waitForSelector('.rk-card.rk-inst .rk-face :is(.kn-dial, .mk)');
await frames(page);
const chord = `window.overdub.store.track(${JSON.stringify(K.id)}).clips[0].notes.slice(0, 3).map((n) => n.p).join()`, before = await E(chord);
all([
  ['an instrument knob', await once(async () => { const p = await mid('.rk-inst .kn-dial, .rk-inst .mk'); await drag(p, { x: p.x, y: p.y - 30 }, 4); }, () => 1), (v, l) => l.type === 'instrument.set'],
  ['Transpose +1', await once(async () => { await E((k) => { const a = window.overdub, c = a.store.track(k).clips[0]; a.ui.select({ track: k, clip: c.id, notes: c.notes.slice(0, 3).map((n) => n.id) }); a.ui.show('inspector'); }, K.id); await frames(page); await page.click('.in-btns button:has-text("+1")'); }, chord), (v) => v === before.split(',').map((x) => +x + 1).join()],
], 'the instrument and its notes: one step each, undone exactly');

/* ------------------------------------------------------------------ the mixer, and what it does to the sound */
const { a: ta, b: tb } = await E(async () => {
  const o = window.overdub, { createProject } = await import('/app/src/core/project.js');
  o.store.load(createProject({ title: 'Two Tones' }));
  const track = (ref, name) => [{ type: 'track.add', ref, track: { name, kind: 'instrument', instrument: { device: 'core.keys', params: {} } } }, { type: 'clip.add', track: `$${ref}`, clip: { start: 0, length: 400, notes: Array.from({ length: 800 }, (_, i) => ({ p: ref === 'a' ? 57 : 64, t: i / 2, d: 0.5, v: 0.9 })) } }];
  const r = o.store.dispatch([...track('a', 'Low'), ...track('b', 'High')], { by: 'you', label: 'two tones' });
  o.ui.show('mixer');
  await o.engine.start();
  o.engine.play(0);
  return r.created;
});
const strip = (id, q) => `.mx-strip[data-track="${id}"] ${q}`;
await page.waitForSelector(strip(ta, '.mx-thumb'));
// the loudest peak each track sends on over a third of a second (more than a note), once each is within its [from, to]
const LOUD = [-50, 20], SILENT = [-200, -80];
const heard = (...want) => E(async ([a, b, w]) => {
  const o = window.overdub, fine = (x) => x.every((v, i) => v > w[i][0] && v < w[i][1]);
  let m = [-120, -120];
  for (const t0 = performance.now(); performance.now() - t0 < 8000;) {
    m = [-120, -120];
    for (const t1 = performance.now(); performance.now() - t1 < 330;) { [a, b].forEach((id, i) => { m[i] = Math.max(m[i], o.engine.meters.tracks[id]?.peak ?? -120); }); await new Promise((r) => setTimeout(r, 15)); }
    if (fine(m)) break;
  }
  return m.map((x) => Math.round(x * 10) / 10);
}, [ta, tb, want]);
const loud = await heard(LOUD, LOUD);
await page.click(strip(ta, '.mx-mute'));
const muted = await heard(SILENT, LOUD), isMuted = await E((i) => window.overdub.store.track(i).mute, ta);
await page.click(strip(ta, '.mx-mute'));
await page.click(strip(ta, '.mx-solo'));
const solo = await heard(LOUD, SILENT), isSolo = await E((i) => window.overdub.store.track(i).solo, ta);
await page.click(strip(ta, '.mx-solo'));
// (each track at 0 dB, as loud as it has been heard: the first window can catch the first note coming up)
const full = [Math.max(loud[0], solo[0]), Math.max(loud[1], muted[1])];
await page.click(strip(ta, '.mx-db'));
await page.keyboard.press('ControlOrMeta+A');
await page.keyboard.type('-20');
await page.keyboard.press('Enter');
const typed = await E((i) => window.overdub.store.track(i).gain, ta), low = await heard([-200, full[0] - 18], LOUD);
T.ok(loud.every((x) => x > -50) && isMuted && muted[0] < -80 && muted[1] > -50 && isSolo && solo[0] > -50 && solo[1] < -80, `M silences its track and S every other, in the song and in what plays (peaks: ${loud}; muted ${muted}; solo ${solo} dBFS)`);
T.ok(typed === -20 && Math.abs(full[0] - low[0] - 20) < 3 && Math.abs(full[1] - low[1]) < 3, `a level typed on the strip is the song's and the sound's: -20 dB plays ${(full[0] - low[0]).toFixed(1)} dB lower, the other track the same (${full} -> ${low} dBFS)`);
await E(() => window.overdub.engine.stop());
all([
  ['pan', await once(async () => { const p = await mid(strip(ta, '.mk')); await drag(p, { x: p.x, y: p.y - 25 }, 4); }, (i) => window.overdub.store.track(i).pan, ta), (v) => v > 0 && v <= 1],
  ['the M key', await once(async () => { await E((i) => { const a = window.overdub; a.ui.select({ track: i }); a.ui.state.focus = 'mixer'; document.activeElement?.blur?.(); }, tb); await page.keyboard.press('m'); }, (i) => window.overdub.store.track(i).mute, tb), (v, l) => v === true && l.label === 'mute High'],
  ['double-click', await once(() => page.dblclick(strip(ta, '.mx-track'), { position: { x: 3, y: 12 } }), (i) => window.overdub.store.track(i).gain, ta), (v) => v === 0],
  ['the fader', await once(async () => { const p = await mid(strip(ta, '.mx-thumb')); await drag(p, { x: p.x, y: p.y - 20 }, 6); }, (i) => window.overdub.store.track(i).gain, ta), (v) => v > -20],
], 'the mixer: each move is one step by you, undone exactly');

/* ------------------------------------------------------------------ the Song menu */
await E(() => { const o = window.overdub, t = o.store.get().tracks[0]; o.store.dispatch([{ type: 'clip.set', track: t.id, clip: t.clips[0].id, patch: { length: 2 } }, { type: 'track.remove', track: o.store.get().tracks[1].id }, { type: 'project.set', patch: { title: 'Short One' } }], { by: 'claude', label: 'made it short' }); });
const dl = async (label) => {
  if (!await page.isVisible('.sm')) await page.click('.sm-btn');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(`.sm-i:has(b:text-is("${label}"))`)]);   // exact: "MIDI" is not "Import MIDI…"
  return { name: d.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(await d.path())) };
};
const now = await song(), json = (b) => JSON.parse(new TextDecoder().decode(b));
const pj = await dl('Save the project file'), md = await dl('MIDI'), lg = await dl('Attribution log'), mx = await dl('Mix');
const saved = json(pj.bytes), log = json(lg.bytes), wav = parseWav(mx.bytes), midi = parseMidi(md.bytes);
const peak = wav ? wav.ch.reduce((m, c) => c.reduce((x, y) => Math.max(x, Math.abs(y)), m), 0) : 0;
T.ok(/\.overdub\.json$/.test(pj.name) && JSON.stringify(saved.tracks) === JSON.stringify(JSON.parse(now).tracks) && /\.mid$/.test(md.name) && midi?.format === 1 && log.format === 'overdub-provenance/0' && log.history.at(-1)?.by === 'claude' && log.history.at(-1).label === 'made it short', `the Song menu saves the project whole (${pj.name}), its MIDI (${md.name}) and a log of who did what`);
T.ok(/\.wav$/.test(mx.name) && wav?.bits === 24 && wav.sr === 48000 && wav.channels === 2 && wav.frames > 48000 && peak > 0.001, `Mix renders ${mx.name}: 24-bit, 48 kHz, stereo, ${(wav?.frames / 48000).toFixed(1)} s with sound in it (peak ${peak.toFixed(3)})`);
await page.click('.sm-btn');
await page.click('.sm-i:has-text("New song")');
const asked = await page.isVisible('.sm-confirm') && await song() === now;
await page.click('.sm-confirm .ew-btn-primary');
await page.waitForFunction(() => window.overdub.store.get().tracks.length === 0).catch(() => {});
const blank = await E(() => window.overdub.store.get().tracks.length);
await page.click('.ew-toast:has-text("New song") button:has-text("Undo")');
await page.waitForFunction(() => window.overdub.store.get().tracks.length > 0).catch(() => {});
const returned = await song() === now;
const refused = await E(() => window.overdub.exporter.loadText('{"format":"overdub-provenance/0","history":[]}', 'log.json')), unmoved = await song() === now;
const opened = await E((s) => window.overdub.exporter.loadText(JSON.stringify({ ...JSON.parse(s), title: 'Opened Again' }), 'x.overdub.json'), now);
T.ok(asked && blank === 0 && returned, `New song asks first, empties the studio, and its Undo brings the old song back exactly (${asked}, ${blank} tracks, ${returned})`);
T.ok(refused === false && unmoved && opened === true && await E(() => window.overdub.store.get().title) === 'Opened Again', 'a file that is not a song is refused and nothing changes; a project file opens');
const bad = pageErrors(errors);
T.ok(!bad.length, 'no page errors' + (bad.length ? ':\n    ' + bad.slice(0, 6).join('\n    ') : ''));

/* ------------------------------------------------------------------ a shared song's kept-off devices */
{
  const p = demoProject(), keys = p.tracks.find((t) => t.name === 'Keys'), hook = p.tracks.find((t) => t.name === 'Hook');
  const def = (id, name, kind, kernel) => { p.devices[id] = { id, name, kind, cat: kind === 'effect' ? 'utility' : 'synth', blurb: name, params: [], kernel, by: 'you', version: 1 }; };
  def('sam.tin-whistle', 'Tin Whistle', 'instrument', '({ poly: 1, create() { return { voice() { return { start() {}, release() {}, render() { return false; } }; } }; } })');
  def('sam.half-measure', 'Half Measure', 'effect', '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.5; R[i] *= 0.5; } } }; } })');
  keys.instrument = { device: 'sam.tin-whistle', params: {} };
  keys.inserts = [];
  hook.inserts = [{ id: 'fx_half01', device: 'sam.half-measure', on: true, params: {}, by: 'you' }];
  const k = await S.fresh('', { hash: (await encodeShare(p, { from: { name: 'Sam' } })).hash });
  await k.page.click('.sh-off');
  await k.page.click('#ew-tab-rack');
  await k.page.waitForSelector('[data-panel="rack"] .rk-track b');
  await frames(k.page, 3);
  const at = await k.page.evaluate(() => [document.querySelector('[data-panel="rack"] .rk-track b').textContent, !!document.querySelector('[data-panel="rack"] .rk-held .rk-play')].join());
  await k.page.click('[data-panel="rack"] .rk-track');
  await k.page.waitForSelector('.ew-pop .rk-mi');
  const off = await k.page.evaluate(() => [...document.querySelectorAll('.ew-pop .rk-mi')].filter((r) => r.querySelector('.rk-mi-off')).map((r) => r.querySelector('.rk-mi-n').textContent).join());
  T.ok(at === 'Keys,true' && off === 'Keys,Hook', `with a link's devices kept off, Devices opens on the first track that has one, with its Play it, and the picker marks both (${at}; ${off})`);
  T.ok(!pageErrors(k.errors).length, `kept off: no page errors (${pageErrors(k.errors).slice(0, 3).join(' | ')})`);
}
await S.close();
T.done();
