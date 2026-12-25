// Bringing outside material in [imports], in one studio on one small song:
//   - a .mid dropped on the arranger lands with its notes, tempo, sections and instruments as the file has them, in one
//     undo step by you that undoes to nothing; one with a hostile time signature keeps the studio's meter, and one with
//     too many notes is refused with the count
//   - a WAV dropped on the lanes is an audio clip where it was dropped (a new audio track, then the one it's on) that
//     renders there and nowhere else; Song menu → Import audio… does the same from the keyboard
//   - a file dropped on the Reference tab is measured once and stays out of the song and its render; the agent's
//     compare_to_reference points the right way on a darker and a quieter copy; A/B plays it loudness-matched
// The parsers, the import plan and the comparison's words are test/unit/imports.test.js.
//   node tools/imports-test.js
import { frames, oneStudio, pageErrors } from './one-studio.js';
import { tally } from './pw.js';

const T = tally('imports');
const near = (a, b, eps) => Math.abs(a - b) <= eps;

/* ------------------------------------------------------------------ SMF by hand */
const vlq = (n) => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
const txt = (s) => [...Buffer.from(s, 'utf8')];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type, bytes) => [...txt(type), ...u32(bytes.length), ...bytes];
const meta = (type, data) => [0xff, type, ...vlq(data.length), ...data];
const tempoBytes = (bpm) => { const us = Math.round(60e6 / bpm); return [(us >> 16) & 255, (us >> 8) & 255, us & 255]; };
const smfFile = (format, ppq, tracks) => [...chunk('MThd', [0, format, 0, tracks.length, (ppq >> 8) & 255, ppq & 255]), ...tracks.flatMap((t) => chunk('MTrk', t))];
// a track from [delta, ...bytes] events (bytes written as given, so running status is literal)
const trk = (events) => [...events.flatMap(([dt, ...bytes]) => [...vlq(dt), ...bytes]), 0, ...meta(0x2f, [])];
// type 1, ppq 480: a tempo map (100 then 140 bpm), 4/4, markers; Keys (program 0), Beat (channel 10, no program),
// Lead (no program, high notes), Sub Bass (no program: named)
const Q = 480;
const type1 = smfFile(1, Q, [
  trk([[0, ...meta(0x03, txt('Song Title'))], [0, ...meta(0x51, tempoBytes(100))], [0, ...meta(0x58, [4, 2, 24, 8])], [0, ...meta(0x06, txt('Verse'))], [4 * Q, ...meta(0x51, tempoBytes(140))], [4 * Q, ...meta(0x06, txt('Chorus'))]]),
  trk([[0, ...meta(0x03, txt('Keys'))], [0, 0xc0, 0], [0, 0x90, 60, 90], [0, 64, 90], [0, 67, 90], [2 * Q, 0x80, 60, 0], [0, 64, 0], [0, 67, 0], [6 * Q, 0x90, 62, 70], [Q, 62, 0]]),
  trk([[0, ...meta(0x03, txt('Beat'))], [0, 0x99, 36, 120], [Q / 4, 0x89, 36, 0], [Q * 3 / 4, 0x99, 38, 100], [Q / 4, 38, 0]]),
  trk([[0, ...meta(0x03, txt('Lead'))], [8 * Q, 0x92, 76, 100], [Q / 2, 0x82, 76, 0], [0, 0x92, 79, 100], [Q / 2, 79, 0]]),
  trk([[0, ...meta(0x03, txt('Sub Bass'))], [0, 0x93, 33, 110], [4 * Q, 0x83, 33, 0]]),
]);

const S = await oneStudio();
const { page, errors } = await S.fresh('new');
const E = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, ms = 20000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
await E(() => { const o = window.overdub; o.ui.state.snap = 1; return o.engine.start(); });
// bytes: an array, or the name of a window variable holding a Uint8Array (big files stay in the page)
const drop = (selector, bytes, name, type, where = null) => E(({ selector, bytes, name, type, where }) => {
  const el = document.querySelector(selector), r = el.getBoundingClientRect();
  const clientX = r.left + (where ? where.x : r.width / 2), clientY = r.top + (where ? where.y : r.height / 2), dt = new DataTransfer();
  dt.items.add(new File([typeof bytes === 'string' ? window[bytes] : new Uint8Array(bytes)], name, { type }));
  const target = document.elementFromPoint(clientX, clientY) || el;
  for (const ev of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(ev, { dataTransfer: dt, bubbles: true, cancelable: true, clientX, clientY }));
}, { selector, bytes, name, type, where });
const song = () => E(() => { const { tracks, tempo, meter, sections, assets, reference } = window.overdub.store.get(); return JSON.stringify({ tracks, tempo, meter, sections, assets, reference }); });

/* ------------------------------------------------------------------ MIDI */
const s0 = await song();
await drop('.ar-lanewrap', type1, 'Night Drive.mid', 'audio/midi');
await until(() => window.overdub.store.get().tracks.length === 4);
const m = await E(() => {
  const s = window.overdub.store, p = s.get();
  return { tracks: p.tracks.map((t) => ({ name: t.name, drums: /drum|kit|beat/i.test(t.instrument?.device || ''), by: t.by, notes: t.clips.flatMap((c) => c.notes.map((n) => [n.p, c.start + n.t, n.d])).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map((n) => n.join(':')).join(' ') })),
    tempo: p.tempo, sections: p.sections.map((x) => `${x.name}@${x.start}`).join(), hist: s.history.map((h) => `${h.by}: ${h.label}`), toast: [...document.querySelectorAll('.ew-toast')].map((t) => t.textContent).join(' | ') };
});
const NOTES = { Keys: '60:0:2 64:0:2 67:0:2 62:8:1', Beat: '36:0:0.25 38:1:0.25', Lead: '76:8:0.5 79:8.5:0.5', 'Sub Bass': '33:0:4' };
T.ok(m.tracks.map((t) => t.name).join() === Object.keys(NOTES).join() && m.tracks.every((t) => t.notes === NOTES[t.name] && t.by === 'you') && m.tracks[1].drums,
  `a dropped .mid makes a track per part with its notes where the file has them: ${m.tracks.map((t) => `${t.name} ${t.notes}`).join('; ')}`);
T.ok(m.tempo === 100 && m.sections === 'Verse@0,Chorus@8' && /4 tracks, 9 notes/.test(m.toast), `with its first tempo (${m.tempo}) and its markers as sections (${m.sections}); the toast counts what came in`);
const un = await E(() => { const s = window.overdub.store; s.undo(); return s.history.length; }), s1 = await song();
await E(() => window.overdub.store.redo());
T.ok(m.hist.length === 1 && /^you: .*import Night Drive\.mid/.test(m.hist[0]) && un === 0 && s1 === s0, `one undo step by you ("${m.hist[0]}"), and undo leaves the song as it was`);
const refused = await E(async (bytes) => {
  const o = window.overdub, h = o.store.history.length;
  const r = await o.importers.importMidi(new Uint8Array(bytes), { name: 'hostile.mid', adopt: true, quiet: true }), meter = o.store.get().meter.join('/');
  o.store.undo();
  const N = 50001, ev = new Uint8Array(N * 8 + 4), head = [77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107];
  for (let i = 0; i < N; i++) ev.set([0, 0x90, 60, 90, 1, 0x80, 60, 0], i * 8);
  ev.set([0, 0xff, 0x2f, 0], N * 8);
  const len = ev.length, big = await o.importers.importMidi(new Uint8Array([...head, len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...ev]), { name: 'dense.mid', quiet: true });
  return { ok: r.ok, meter, big: big.ok, error: big.error, same: o.store.history.length === h };
}, smfFile(0, 96, [trk([[0, ...meta(0x58, [4, 40, 24, 8])], [0, 0x90, 60, 100], [96, 0x80, 60, 0]])]));
T.ok(refused.ok && refused.meter === '4/4' && !refused.big && /dense\.mid has 50,001 notes; Overdub imports up to 50,000 at a time\./.test(refused.error) && refused.same,
  `a 4/2^40 time signature is left out (${refused.meter}); a file one note over the limit is refused with the count and changes nothing`);

/* ------------------------------------------------------------------ audio */
const wav = '__wav', wav64 = await E(() => {
  const n = 48000, x = Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 220 * i / n) * Math.min(1, i / 480, (n - i) / 480));
  window.__wav = window.overdub.exporter.encodeWav({ sampleRate: n, channels: [x, x] }, { bits: 16 });
  return btoa(Array.from(window.__wav, (b) => String.fromCharCode(b)).join(''));
});
const zoom = await E(() => ({ h: window.overdub.ui.state.zoom.trackH, ppb: window.overdub.ui.state.zoom.pxPerBeat }));
const audio = () => E(() => window.overdub.store.get().tracks.filter((t) => t.kind === 'audio').map((t) => `${t.name}: ${t.clips.map((c) => c.start).join()}`).join(' | '));
const clips = (n) => until((k) => window.overdub.store.get().tracks.filter((t) => t.kind === 'audio').reduce((a, t) => a + t.clips.length, 0) === k, n);
await drop('.ar-lanewrap', wav, 'sine take.wav', 'audio/wav', { x: Math.round(8.2 * zoom.ppb), y: Math.round(4.5 * zoom.h) });
await clips(1);
const a = await E(async () => {
  const o = window.overdub, p = o.store.get(), t = p.tracks.find((x) => x.kind === 'audio'), c = t.clips[0], { measure } = await import('/app/src/audio/measure.js');
  const lufs = async (from) => measure(await o.engine.render({ from, to: from + 1, tracks: [t.id], tail: 0 })).lufs;
  return { name: t.name, by: t.by, start: c.start, length: c.length, secs: p.assets[c.asset]?.duration, steps: o.store.history.length, here: await lufs(8), after: await lufs(12) };
});
T.ok(a.name === 'sine take' && a.by === 'you' && a.start === 8 && near(a.length, 100 / 60, 1e-3) && near(a.secs, 1, 1e-3) && a.steps === 2, `a dropped WAV is a clip on a new audio track where it was dropped (beat ${a.start}, ${a.length.toFixed(3)} beats), one undo step`);
T.ok(a.here > -30 && a.after <= -100, `and it renders there (${a.here} LUFS in its beat, ${a.after} after it)`);
await drop('.ar-lanewrap', wav, 'second.wav', 'audio/wav', { x: Math.round(16.1 * zoom.ppb), y: Math.round(4.5 * zoom.h) });
await clips(2);
const onIt = await audio();
// Song menu → Import audio… from the keyboard: a file chooser, then a clip at the playhead's bar on a new audio track
await E(() => { const o = window.overdub; o.ui.select({ track: null, clip: null, notes: [] }); o.engine.seek(25); document.querySelector('.sm-btn').click(); });
await until(() => { const b = [...document.querySelectorAll('.sm-i')].find((x) => /Import audio…/.test(x.textContent)); b?.focus(); return !!b && document.activeElement === b; });
const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20000 }), page.keyboard.press('Enter')]);
await chooser.setFiles({ name: 'menu take.wav', mimeType: 'audio/wav', buffer: Buffer.from(wav64, 'base64') });
await clips(3);
const all = await audio();
T.ok(onIt === 'sine take: 8,16' && all === 'sine take: 8,16 | menu take: 24', `a drop on an audio track's lane lands on that track; Song menu → Import audio… works from the keyboard, at the playhead's bar (${all})`);

/* ------------------------------------------------------------------ the reference, against bars 1-3 of this song */
const none = await E(async () => {
  const o = window.overdub, by = { by: 'claude' };
  o.store.undo(); o.store.undo(); o.store.undo(); o.engine.seek(0); o.ui.show('reference');
  const a_ = await o.tools.run('compare_to_reference', {}, by), b = await o.tools.run('apply_ops', { ops: [{ type: 'reference.set', reference: { name: 'x' } }], label: 'p' }, by);
  return { none: a_.error, bad: b.error, ref: o.store.get().reference || null };
});
T.ok(/no reference/.test(none.none || '') && none.bad && !none.ref, `with no reference the agent is told so, and can't set one that was never measured ("${(none.bad || '').slice(0, 60)}")`);
await E(async () => {
  const o = window.overdub;
  o.store.dispatch({ type: 'master.set', patch: { gain: -4 } }, { by: 'you', label: 'room for the match' });   // (so A/B's gain isn't held by its -1 dBTP ceiling)
  const b = await o.engine.render({ from: 0, to: 12, tail: 1 }), k = 1 - Math.exp(-2 * Math.PI * 1200 / b.sampleRate);
  const ch = [0, 1].map((c) => { let s = 0, u = 0; return b.getChannelData(c).map((v) => { s += k * (v - s); u += k * (s - u); return u; }); });
  window.__song = b;
  window.__dark = o.exporter.encodeWav({ sampleRate: b.sampleRate, channels: ch }, { bits: 24 });
});
const was = JSON.parse(await song());
await frames(page);
await drop('.rf', '__dark', 'darker copy.wav', 'audio/wav', { x: 60, y: 40 });
await until(() => !!window.overdub.store.get().reference, null, 30000);
const r1 = await E(async () => {
  const o = window.overdub, { reference, ...p } = o.store.get(), { measure } = await import('/app/src/audio/measure.js');
  const cmp = await o.tools.run('compare_to_reference', { bars: [1, 3] }, { by: 'claude' });
  return { name: reference.name, by: reference.by, profile: Number.isFinite(reference.profile?.lufs) && reference.profile.centroid > 0, label: o.store.history.at(-1).label, song: JSON.stringify([p.tracks, p.assets]),
    before: measure(window.__song).lufs, after: measure(await o.engine.render({ from: 0, to: 12, tail: 1 })).lufs, d: cmp.deltas, words: cmp.summary || cmp.error };
});
T.ok(r1.name === 'darker copy.wav' && r1.by === 'you' && r1.profile && /reference: darker copy\.wav/.test(r1.label) && r1.song === JSON.stringify([was.tracks, was.assets]) && near(r1.before, r1.after, 0.05),
  `a file dropped on the Reference tab is measured and kept, no track or asset of the song, and not in its render (${r1.before} -> ${r1.after} LUFS)`);
T.ok(r1.d?.centroidPct > 8 && r1.d.bands.presence > 1.5 && r1.d.bands.air > 1.5 && /brighter/.test(r1.words), `against a darker copy the song reads brighter (centre ${r1.d?.centroidPct}%, presence ${r1.d?.bands?.presence} dB): ${r1.words}`);
await until(() => document.querySelectorAll('.rf-b-mix').length === 7 && /darker copy\.wav/.test(document.querySelector('.rf-id')?.textContent || ''), null, 30000);
const r2 = await E(async () => {
  const o = window.overdub, R = o.reference, b = window.__song, buf = new AudioBuffer({ length: b.length, numberOfChannels: 2, sampleRate: b.sampleRate });
  const drawn = [document.querySelectorAll('.rf-row').length, document.querySelectorAll('.rf-b-mix').length].join();
  for (const c of [0, 1]) buf.copyToChannel(b.getChannelData(c).map((v) => v * 0.5), c);
  await R.set({ name: 'quieter copy', buffer: buf }, { quiet: true });
  const cmp = await o.tools.run('compare_to_reference', { bars: [1, 3] }, { by: 'claude' });
  await R.measureMix();
  await R.ab.start('B');
  const on = { ...R.ab.state }, want = R.mix.profile.lufs - o.store.get().reference.profile.lufs;
  R.ab.side('A');
  const a_ = R.ab.state?.side;
  R.ab.stop(); o.engine.stop();
  const over = R.ab.state;
  o.store.undo();
  const back = o.store.get().reference?.name;
  o.store.undo();
  return { drawn, lufs: cmp.deltas?.lufs, words: cmp.summary, on, want, a: a_, over, back, gone: !o.store.get().reference };
});
T.ok(r2.drawn === '7,7' && near(r2.lufs, 6.02, 0.1) && /6 LU louder/.test(r2.words) && /close in tone/.test(r2.words), `the tab draws both profiles; against a −6 dB copy: ${r2.lufs} LU, "${r2.words}"`);
T.ok(r2.on.side === 'B' && r2.a === 'A' && !r2.on.limited && r2.want > 3 && near(r2.on.gainDb, r2.want, 0.01) && r2.over === null && r2.back === 'darker copy.wav' && r2.gone, `A/B plays the reference loudness-matched (${r2.on.gainDb} dB), switches and stops; undo walks the references back`);

const errs = pageErrors(errors);
T.ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await S.close();
T.done();
