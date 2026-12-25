// Flip a song (spec 0014 sections D-F, R8, R24-R28, R33), in one studio, a song after another: stems brought as files
// (the runner off); one file split on a fake runner (jobs/fake.js: nothing is ever downloaded), with the progress line,
// the map landing by the house, a whole-bar drag carrying it, the readings step and Export release; and the split
// asked first where there's no WebGPU, cancelled and skipped. What the words, the import's ops and the analysis say is
// test/unit/flip.test.js and analyze-flip.test.js. The songs are our own signal, made by tools/fake-song.js under
// tools/.out/flip/ (never committed).
//   node tools/flip-test.js
import fs from 'node:fs';
import path from 'node:path';
import { tally, OUTDIR } from './pw.js';
import { fakeSong, writeWav } from './fake-wav.js';
import { oneStudio, frames, pageErrors } from './one-studio.js';

const T = tally('flip');
const DIR = path.join(OUTDIR, 'flip');
// a band at 96 drifting a little, its four stems, and the mix that is their sum
const song = fakeSong({ seed: 4, bpm: 96, drift: 'live', sr: 44100, form: [['Intro', 2], ['Verse', 4], ['Chorus', 4], ['Verse', 4], ['Chorus', 4], ['Outro', 2]] });
const STEMS = ['vocals', 'drums', 'bass', 'other'];
const FILES = { mix: 'Night Bus.wav', ...Object.fromEntries(STEMS.map((k) => [k, `Night Bus (${k}).wav`])) };
fs.mkdirSync(DIR, { recursive: true });
for (const [k, f] of Object.entries(FILES)) writeWav(path.join(DIR, f), k === 'mix' ? song.mix : song.stems[k], song.sr);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol;

const S = await oneStudio();
try {
  const { page, errors } = await S.fresh('new');
  page.setDefaultTimeout(20000);
  const E = (f, a) => page.evaluate(f, a);
  const until = (f, a) => page.waitForFunction(f, a, { timeout: 30000 });
  await page.route('**/__flip/*', (r) => r.fulfill({ contentType: 'audio/wav', body: fs.readFileSync(path.join(DIR, decodeURIComponent(r.request().url().split('/__flip/')[1]))) }));
  await E(() => {
    const o = window.overdub;
    window.toasts$ = () => [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent).join(' | ');
    window.job$ = () => { const l = document.querySelector('.ar-job'); return l && !l.hidden ? { text: l.querySelector('.ar-job-t').textContent, acts: [...l.querySelectorAll('button')].map((b) => b.textContent).join() } : null; };
    window.state$ = () => {
      const p = o.store.get(), clips = p.tracks.filter((t) => t.kind === 'audio').map((t) => t.clips[0]);
      return { title: p.title, tempo: p.tempo, key: p.key, map: p.tempoMap || null, sections: p.sections.length, hist: o.store.history.map((x) => `${x.label} (${x.by})`), tracks: p.tracks.map((t) => t.name + (t.mute ? ' muted' : '')).join(), clips, assets: Object.keys(p.assets || {}).length,
        signed: p.tracks.filter((t) => t.kind === 'audio').map((t) => t.by).join(), grid: o.summarize({ detail: 'summary' }).split('\n')[1], step: o.start.step, click: o.engine.metronome };
    };
  });
  const state = async () => { await frames(page); return E(() => window.state$()); };
  const pick = async (...keys) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.st-way-b[data-way="Flip a song"]')]);
    await fc.setFiles(keys.map((k) => path.join(DIR, FILES[k])));
  };
  // the analysis has landed; the readings step it opens when it's unsure is closed (Back: nothing changes)
  const settle = async () => {
    await until(() => window.overdub.store.history.length >= 1 && window.overdub.flip.last());
    await E(() => window.overdub.flip.idle());
    await frames(page);
    if ((await state()).step === 'choose') await page.keyboard.press('Escape');
    return state();
  };
  // the fake runner, taught this song as the page decodes it
  const fakeJobs = (timings, stepMs) => E(async ([files, stemNames, timings, stepMs]) => {
    const app = window.overdub;
    await app.engine.start().catch(() => {});   // (the studio decodes at its audio context's rate)
    const { createJobs } = await import('/app/src/jobs/index.js'), { createFakeRunner } = await import('/app/src/jobs/fake.js');
    if (!window.known$) {
      const dec = async (n) => { const b = await app.importers.decodeAudio(await (await fetch('/__flip/' + encodeURIComponent(n))).arrayBuffer()); return { sr: b.sampleRate, channels: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)) }; };
      window.known$ = { input: await dec(files.mix), stems: {} };
      for (const k of stemNames) window.known$.stems[k] = (await dec(files[k])).channels;
    }
    window.fake$ = createFakeRunner({ known: [window.known$], steps: 5, stepMs, timings });
    app.flip.useJobs(createJobs({ runners: { stems: window.fake$ }, cache: null }));
  }, [FILES, STEMS, timings, stepMs]);
  const blank = () => E(async () => { await window.overdub.exporter.newSong(); document.querySelectorAll('.ew-toast').forEach((x) => x.remove()); });

  /* -------- the stems brought as files, no runner on this site */
  const ways = await E(() => [...document.querySelectorAll('.st-door .st-way-b')].map((b) => b.textContent.trim()).join());
  await pick('drums', 'vocals', 'mix', 'other', 'bass');
  await until(() => window.overdub.store.history.length >= 1);
  const own0 = await state();
  const own = await settle();
  T.ok(ways === 'Tap a beat,Hum a tune,Play the keys,Flip a song' && own0.hist.join() === 'Flip: Night Bus (you)' && own.tracks.startsWith('Original muted,Vocals,Drums muted,Bass muted,Other muted') && own.hist.join() === 'Flip: Night Bus (you),Grid, key and sections from Night Bus (overdub)' && own.clips.length === 5 && own.clips.every((c) => near(c.start, own.map?.clipStart, 1e-9)),
    `the door's fourth way takes the song and its stems, in any order: one step, the vocal playing, no split, and the grid under all five clips (${own.hist.join(' | ')})`);
  const off = await E(async () => (await (await import('/app/src/jobs/index.js')).pageJobs()).runner('stems').available);
  T.ok(off === false, 'with no stems entry in the site config the runner is off');

  /* -------- one file, split on the fake graphics card: nothing waits for it */
  await blank();
  await fakeJobs({ device: 'gpu', msPerSegment: 700 }, 200);
  await pick('mix');
  await until(() => window.overdub.store.history.length >= 1);
  const s0 = await state();
  await until(() => /^Splitting… [1-9]\d*%/.test(window.job$()?.text || ''));
  const mid = await E(() => {
    const o = window.overdub, job = window.job$();
    o.engine.play(0);
    const plays = !!(o.engine.playing || o.engine.starting), edit = o.store.dispatch({ type: 'section.add', section: { name: 'Mine', start: 0, length: 4 } }, { by: 'you' }).ok;
    o.store.undo();
    o.engine.stop();
    return { ...job, free: plays && edit && !document.querySelector('.st-stage') };
  });
  T.ok(s0.hist.join() === 'Flip: Night Bus (you)' && s0.title === 'Night Bus' && s0.tracks === 'Original' && s0.clips[0].offset === 0 && /About \d+ s on this computer's graphics card\./.test(mid.text) && mid.acts === 'Cancel' && mid.free, `one file is one step by you, playing as Original; while it splits a line says how long, and the song plays and takes edits ("${mid.text}")`);
  const s1 = await settle();
  T.ok(s1.hist.join(' | ') === 'Flip: Night Bus (you) | Stems from Night Bus (overdub) | Grid, key and sections from Night Bus (overdub)' && s1.tracks === 'Original muted,Vocals,Drums muted,Bass muted,Other muted,Chords muted' && s1.assets === 5 && s1.signed === 'you,overdub,overdub,overdub,overdub' && await E(() => window.fake$.calls) === 1,
    `the stems and the grid land as two steps by the house, the vocal playing, the rest on hand (${s1.tracks})`);
  const orig = s1.clips[0];
  T.ok(s1.map?.clip === orig.id && s1.map.anchors.length > 10 && s1.clips.every((c) => near(c.start, s1.map.clipStart, 1e-9) && c.offset === 0) && Math.abs(s1.tempo - 96) < 2 && s1.key && s1.sections >= 4 && /Grid follows Original: \d+(\.\d+)? BPM nominal.*; key [A-G]/.test(s1.grid), `the grid follows the recording, and get_project says so ("${s1.grid.slice(0, 90)}…", ${s1.sections} sections)`);
  const readout = await E(() => {
    const lab = document.querySelector('.tp-tempo .tp-lab')?.textContent, said = window.toasts$(), before = window.overdub.store.get().tempo;
    document.querySelector('.tp-tempo').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    return { lab, line: window.job$(), landed: /Flip: Night Bus is in\. Grid follows the recording/.test(said), kept: window.overdub.store.get().tempo === before, why: /The grid follows Original\. Clear the map to set a tempo\./.test(window.toasts$()) };
  });
  T.ok(readout.lab === 'Tempo, follows Original' && !readout.line && readout.landed && readout.kept && readout.why, `a toast says it landed; the tempo readout follows the recording and won't take a tempo, and says why (${JSON.stringify(readout)})`);

  /* -------- a whole bar's drag carries the grid; half a bar leaves it, and get_project says how far off */
  const drag = async (beats) => {
    await E((b) => { window.overdub.ui.state.snap = b; }, beats === 4 ? 4 : 1);
    const at = await E(([id, b]) => { const a = window.overdub.arranger, f = window.overdub.store.findClip(id); return { x0: a.xOf(f.clip.start + 1), x1: a.xOf(f.clip.start + 1 + b), y: a.yOf(f.track.id) + 6 }; }, [orig.id, beats]);
    await page.mouse.move(at.x0, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x1, at.y, { steps: 8 });
    await page.mouse.up();
    const s = await state();
    await E(() => window.overdub.store.undo());
    return s;
  };
  await E(() => window.overdub.arranger.fitSong());
  const bar = await drag(4), half = await drag(2);
  T.ok(bar.hist.length === s1.hist.length + 1 && near(bar.map.clipStart, s1.map.clipStart + 4) && near(bar.clips[0].start, orig.start + 4) && !/off its grid/.test(bar.grid) && JSON.stringify(half.map.anchors) === JSON.stringify(s1.map.anchors) && /Original is off its grid by \d+ ms/.test(half.grid),
    `a bar's drag moves the recording and its grid in one step; half a bar leaves the grid, and get_project says so ("${half.grid.match(/Original is off its grid by \d+ ms/)?.[0]}")`);

  /* -------- the readings (R27): each plays with the click; Back undoes the pick, Use this one keeps it */
  const before = await state();
  await E(() => window.overdub.flip.readings());
  await until(() => document.activeElement?.matches('.st-reading.sel'));
  await until(() => window.overdub.engine.playing || window.overdub.engine.starting);
  await page.setViewportSize({ width: 390, height: 844 });
  await frames(page);
  const rd = await E(() => { const u = document.querySelector('.st-use').getBoundingClientRect(); return { rows: [...document.querySelectorAll('.st-stage .st-reading')].map((x) => x.textContent), click: window.overdub.engine.metronome, fits: document.documentElement.scrollWidth <= 390 && u.bottom <= innerHeight && u.height >= 44 }; });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const picked = await state();
  await page.keyboard.press('Escape');
  const back = await state();
  T.ok(rd.rows.length >= 3 && /twice as fast/.test(rd.rows.join()) && /half as fast/.test(rd.rows.join()) && rd.click && rd.fits && picked.hist.length === before.hist.length + 1 && /\(you\)$/.test(picked.hist.at(-1)) && JSON.stringify(picked.map) !== JSON.stringify(before.map) && JSON.stringify(back.map) === JSON.stringify(before.map) && back.hist.length === before.hist.length && back.click === before.click,
    `the readings (found, double, half…) play with the click on and fit a phone; two picks are one step by you, and Back takes it out (${rd.rows.length} rows, ${picked.hist.at(-1)})`);
  await E(() => window.overdub.flip.readings());
  await until(() => document.activeElement?.matches('.st-reading.sel'));
  await page.keyboard.press('ArrowDown');
  await page.click('.st-stage .st-use');
  const used = await state(), want = await E(() => { const r = window.overdub.flip.last().result.readings[1]; return { tempo: r.tempo, start: r.start, n: r.anchors.length }; });
  await E(() => { window.overdub.engine.stop(); window.overdub.store.undo(); });
  T.ok(used.hist.length === before.hist.length + 1 && near(used.tempo, want.tempo, 0.01) && used.map.anchors.length === want.n && used.clips.every((c) => c.length > 0 && near(c.start, want.start, 1e-9)) && !used.step, `Use this one keeps the second reading, every clip on it, and the stage closes (${used.tempo} BPM)`);

  /* -------- Export release (R33) */
  const rel = await E(async () => {
    const o = window.overdub, { releaseTrim } = await import('/app/src/ui/export.js'), { lufs } = await import('/app/src/audio/measure.js');
    const wav = await o.exporter.exportRelease(), r = o.exporter.lastRelease();
    const only = await o.engine.render({ sr: 48000, tail: 6, tracks: [o.store.get().tracks.find((x) => x.name === 'Vocals').id] });
    document.querySelector('.sm-btn').click();
    const menu = !!document.querySelector('.sm-release');
    document.querySelector('.sm-btn').click();
    return { bytes: wav?.length || 0, lufs: r.lufs, vocal: lufs(releaseTrim(only)), trimmed: r.seconds < only.length / 48000, menu, said: window.toasts$() };
  });
  T.ok(rel.bytes > 44 && rel.trimmed && rel.menu && near(rel.lufs, rel.vocal, 0.1) && /Release: \d+:\d\d, −?\d+\.\d LUFS, peak −?\d+\.\d dBTP\. Night Bus \(release\)\.wav, 24-bit, 48 kHz\./.test(rel.said), `Export release leaves muted tracks out, trims, and says what it measured (${rel.lufs.toFixed(2)} LUFS, the vocal alone ${rel.vocal.toFixed(2)})`);

  /* -------- no WebGPU: the wait is asked about; Cancel, and Skip */
  await blank();
  await fakeJobs({ device: 'cpu', msPerSegment: null }, 800);
  const asked = async () => { await pick('mix'); await until(() => document.querySelectorAll('.ar-job:not([hidden]) button').length === 2); return E(() => window.job$()); };
  const ask = await asked();
  await page.click('.ar-job .ar-job-go');
  await until(() => /^Splitting…/.test(window.job$()?.text || ''));
  await page.click('.ar-job button');
  await until(() => !window.job$());
  await E(() => window.overdub.flip.idle());
  const stopped = await state();
  T.ok(/^Split it into stems\? Roughly \d+ (s|min) on this computer's processor\. No WebGPU here/.test(ask.text) && ask.acts === 'Split on the processor,Skip the split' && stopped.hist.length === 1 && !stopped.map && stopped.tracks === 'Original' && /Stopped the split\. What landed stays/.test(await E(() => window.toasts$())), `with no WebGPU it says the wait and asks; Cancel keeps the import and lands nothing else ("${ask.text.slice(0, 60)}…")`);
  await E(() => window.overdub.store.undo());
  await page.waitForSelector('.st-way-b[data-way="Flip a song"]');
  await asked();
  await page.click('.ar-job button:not(.ar-job-go)');
  await until(() => window.overdub.store.history.length === 2);
  const skipped = await settle();
  T.ok(skipped.hist.join(' | ') === 'Flip: Night Bus (you) | Grid, key and sections from Night Bus (overdub)' && skipped.tracks.split(',').includes('Original') && skipped.map, `Skip the split reads the grid from the recording, which keeps playing (${skipped.tracks})`);
  const errs = pageErrors(errors);
  T.ok(!errs.length, `no page errors ${errs.slice(0, 2).join(' | ')}`);
} catch (e) {
  T.ok(false, 'threw: ' + (e && e.stack || e));
} finally {
  await S.close();
}
T.done();
