// The camera and the music video (input/camera.js, video/): in muted Chromium with its fake camera and a fake guitar
// on the input. A take filmed while the camera is on is filed under its recording and found in sync by ear.
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { open, tally, OUTDIR } from './pw.js';
import { openRoom, press } from './liveroom/harness.js';
import { writeWav, SR } from './fake-wav.js';
import { rng } from '../app/src/core/transforms.js';
import { cutOf, MIN_SHOT } from '../app/src/video/cut.js';
import { createProject } from '../app/src/core/project.js';
import { createStore } from '../app/src/core/store.js';
import { planAcousticRoom, planAcousticVoice } from '../app/src/core/liveroom/guitar/acoustic.js';
import { planLinePick, lineTakes } from '../app/src/core/liveroom/guitar/sing.js';
import { planTake } from '../app/src/input/recorder.js';
import { beatToSec } from '../app/src/core/music.js';
import '../app/src/devices/builtin/index.js';

const T = tally('video');

// the fake guitar: plucks at uneven times (seeded), so the film's soundtrack has one place it fits
function guitar(seconds, seed = 7) {
  const r = rng(seed), x = new Float32Array(Math.round(seconds * SR));
  let t = 0.1;
  while (t < seconds - 0.3) {
    const f = 82 + r() * 300, i0 = Math.round(t * SR);
    for (let i = 0; i < SR * 0.6 && i0 + i < x.length; i++) x[i0 + i] += 0.4 * Math.exp(-i / (SR * 0.15)) * Math.sin((2 * Math.PI * f * i) / SR);
    t += 0.15 + r() * 0.45;
  }
  return x;
}

const wav = writeWav(path.join(OUTDIR, 'video-guitar.wav'), guitar(20));
const { page, errors, close, base } = await open('/app/', { query: 'new&autostart', fakeAudio: wav });
try {
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  const r = await page.evaluate(async () => {
    const { store, engine, input } = window.overdub, cam = input.camera;
    const w = (ms) => new Promise((res) => setTimeout(res, ms));
    const g = { id: 't_g', name: 'Guitar', kind: 'audio', instrument: null, inserts: [], gain: 0, pan: 0, mute: false, solo: false, arm: true, clips: [] };
    store.load({ format: 'overdub/0', id: 'p_vid', title: 'Film test', tempo: 120, meter: [4, 4], key: null, loop: { on: false, start: 0, end: 16 }, tracks: [g], sections: [], devices: {}, assets: {}, master: { gain: 0, inserts: [] }, meta: {} }, { by: 'overdub' });
    await engine.start(); await engine.settled();
    await input.audio.open({ monitor: false });
    const on = await cam.setOn(true);
    const events = [];
    cam.on('footage', (f) => events.push(f));
    input.recorder.record({ countIn: 1 });
    await w(4500);
    const res = await input.recorder.stop();
    for (let i = 0; i < 100 && !events.some((e) => e.sync === 'heard'); i++) await w(100);
    const list = await cam.footage.list();
    const clip = store.get().tracks[0].clips[0] || null;
    const filmed = clip ? await cam.footage.of(clip.asset) : null;
    // a take called off in its count keeps no film
    input.recorder.record({ countIn: 1 });
    await w(600);
    input.recorder.cancel();
    await w(800);
    const after = await cam.footage.list();
    await cam.setOn(false);
    return { on: { open: on.open, width: on.width, height: on.height, error: on.error }, mime: filmed?.mime, events, list: list.map(({ blob, ...x }) => x), after: after.length, clip, take: res?.take, filmed: filmed ? { id: filmed.id, assets: filmed.assets, bytes: filmed.blob.size, sync: filmed.sync, at: filmed.at, score: filmed.score, seconds: filmed.seconds } : null, off: cam.state.open };
  });
  T.ok(r.on.open && r.on.width > 0, `the camera opens (${r.on.width}×${r.on.height}${r.on.error ? ', ' + r.on.error : ''})`);
  T.ok(r.filmed && r.filmed.id === r.take && r.filmed.assets.includes(r.clip?.asset) && r.filmed.bytes > 10000, `the take's film is filed under its recording (${r.filmed ? `${Math.round(r.filmed.bytes / 1024)} KB, ${r.mime}` : 'none'})`);
  T.ok(r.filmed?.sync === 'heard' && r.filmed.score > 0.6 && r.filmed.at > -1 && r.filmed.at < 4, `the recording is found in the film by ear (sync ${r.filmed?.sync}, score ${r.filmed?.score}, at ${r.filmed?.at} s; events ${r.events.map((e) => e.sync).join(', ')})`);
  T.ok(r.after === r.list.length && r.list.length === 1, `a take called off in its count keeps no film (${r.after} filed)`);
  T.ok(!r.off, 'turned off, the camera lets go');

  // A double: a second take on Guitar R over the same bars. The cut is a split there; the first cut renders (as long as
  // the song) with picture in it; and export_video writes the mix, both films and cut.json through the MCP server.
  const d = await page.evaluate(async () => {
    const { store, input, video } = window.overdub, cam = input.camera;
    const w = (ms) => new Promise((res) => setTimeout(res, ms));
    store.dispatch([{ type: 'track.set', track: 't_g', patch: { arm: false } }, { type: 'track.add', ref: 'r', track: { name: 'Guitar R', kind: 'audio', arm: true, pan: 0.6 } }], { by: 'you' });
    await cam.setOn(true);
    const before = (await cam.footage.list()).length;
    store.dispatch({ type: 'loop.set', patch: { on: false } }, { by: 'you' });
    window.overdub.engine.seek?.(0);
    input.recorder.record({ countIn: 1 });
    await w(4500);
    await input.recorder.stop();
    for (let i = 0; i < 100 && (await cam.footage.list()).filter((f) => f.sync === 'heard').length < before + 1; i++) await w(100);
    const c = await video.cut();
    const t0 = performance.now();
    const r = await video.render();
    const ms = performance.now() - t0;
    // the render's middle frame: picture, not the title card
    const v = document.createElement('video');
    v.muted = true; v.src = URL.createObjectURL(r.blob);
    await new Promise((res) => { v.onloadeddata = res; v.onerror = res; });
    v.currentTime = Math.min(2, r.seconds / 3);
    await new Promise((res) => { v.onseeked = res; setTimeout(res, 3000); });
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
    const g = cv.getContext('2d'); g.drawImage(v, 0, 0, 64, 36);
    const px = g.getImageData(0, 0, 64, 36).data;
    // (Chromium's fake camera is green; the card is the room's graphite)
    let red = 0, green = 0;
    for (let i = 0; i < px.length; i += 4) { red += px[i]; green += px[i + 1]; }
    const bytes = new Uint8Array(await r.blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await cam.setOn(false);
    return { segments: c.segments, shots: c.shots.length, render: { seconds: r.seconds, frames: r.frames, late: r.late, bytes: r.blob.size, mime: r.mime, ms: Math.round(ms), w: v.videoWidth, h: v.videoHeight, red: Math.round(red / (px.length / 4)), green: Math.round(green / (px.length / 4)), b64: btoa(bin) } };
  });
  const split = d.segments.filter((s) => s.layout === 'split');
  T.ok(d.shots === 2 && split.length >= 1 && split[0].to - split[0].from > 2, `the double cuts as a split (${d.segments.map((s) => `${s.layout} ${s.from}–${s.to}`).join(', ')})`);
  T.ok(d.render.bytes > 20000 && d.render.w === 1280 && d.render.h === 720 && d.render.frames > d.render.seconds * 20, `the first cut renders in real time: ${d.render.seconds.toFixed(1)} s of ${d.render.mime} in ${(d.render.ms / 1000).toFixed(1)} s, ${d.render.frames} frames, ${Math.round(d.render.bytes / 1024)} KB, ${d.render.w}×${d.render.h}`);
  T.ok(d.render.late <= d.render.frames * 0.15, `its shots hold to the mix (${d.render.late} of ${d.render.frames} frames more than 1/15 s off)`);
  T.ok(d.render.green - d.render.red > 40, `the render's middle frame is the films, not the card (red ${d.render.red}, green ${d.render.green}; tools/.out/video-first-cut.mp4)`);
  fs.writeFileSync(path.join(OUTDIR, 'video-first-cut.' + (/mp4/.test(d.render.mime) ? 'mp4' : 'webm')), Buffer.from(d.render.b64, 'base64'));

  // export_video through the MCP server, into a folder here
  const HERE = path.dirname(fileURLToPath(import.meta.url)), dir = path.join(OUTDIR, 'video-export');
  fs.rmSync(dir, { recursive: true, force: true });
  const child = spawn(process.execPath, [path.join(HERE, '../server/mcp.js')], { env: { ...process.env, OVERDUB_URL: base, OVERDUB_NO_OPEN: '1', OVERDUB_OPEN_WAIT: '20' }, stdio: ['pipe', 'pipe', 'pipe'] });
  const got = new Map();
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); if (m.id != null) got.get(m.id)?.(m); } catch { /* not ours */ } } });
  let seq = 0;
  const rpc = (method, params) => new Promise((res, rej) => { const id = ++seq; const t = setTimeout(() => rej(new Error(method + ' timed out')), 120000); got.set(id, (m) => { clearTimeout(t); res(m); }); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'video-test', version: '1' } });
    const list = await rpc('tools/list', {});
    T.ok(list.result?.tools?.some((x) => x.name === 'export_video'), 'the MCP server lists export_video');
    const m = await rpc('tools/call', { name: 'export_video', arguments: { to: dir } });
    const res = JSON.parse(m.result?.content?.at(-1)?.text || '{}');
    const sheet = fs.existsSync(path.join(dir, 'cut.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'cut.json'), 'utf8')) : null;
    const films = fs.existsSync(path.join(dir, 'footage')) ? fs.readdirSync(path.join(dir, 'footage')) : [];
    const mix = fs.existsSync(path.join(dir, 'mix.wav')) ? fs.statSync(path.join(dir, 'mix.wav')).size : 0;
    T.ok(!m.result?.isError && res.folder === dir && films.length === 2 && mix > 100000 && sheet?.shots?.length === 2 && sheet.shots.every((s) => fs.existsSync(path.join(dir, s.file))),
      `export_video writes mix.wav (${Math.round(mix / 1024)} KB), ${films.length} films and cut.json (${sheet?.shots?.length} shots, sync ${sheet ? Object.values(sheet.films).map((f) => f.sync).join(', ') : '-'})${res.error ? ': ' + res.error : ''}`);
  } finally { child.kill(); }

  // the camera turned off while a take is filmed (a slip on V, or meant): it lets go at once, and the film up to there
  // is kept under the take; turned off in the count, before the recording's first sample, there's nothing to keep
  const cut = await page.evaluate(async () => {
    const { store, input } = window.overdub, cam = input.camera;
    const w = (ms) => new Promise((res) => setTimeout(res, ms));
    const go = async (before, after) => {
      const had = new Set((await cam.footage.list()).map((f) => f.id));
      await cam.setOn(true);
      window.overdub.engine.seek?.(0);
      input.recorder.record({ countIn: 1 });
      await w(before);
      const filming = cam.state.recording;
      await cam.setOn(false);
      const off = { open: cam.state.open, recording: cam.state.recording };
      await w(after);
      const res = await input.recorder.stop();
      await w(2500);
      const f = (await cam.footage.list()).find((x) => !had.has(x.id)) || null;
      return { filming: !!filming, off, take: res?.take, clip: !!store.get().tracks.some((t) => t.clips.some((c) => c.asset && f?.assets.includes(c.asset))), film: f && { id: f.id, bytes: f.bytes, seconds: f.seconds, at: f.at, sync: f.sync } };
    };
    return { mid: await go(4300, 2500), count: await go(900, 3500) };
  });
  T.ok(cut.mid.filming && !cut.mid.off.open && !cut.mid.off.recording && cut.mid.film?.id === cut.mid.take && cut.mid.clip && cut.mid.film.bytes > 10000 && cut.mid.film.seconds > 2.5 && cut.mid.film.seconds < 5.5,
    `the camera off mid-take keeps the film up to there (${cut.mid.film ? `${cut.mid.film.seconds} s, sync ${cut.mid.film.sync}, at ${cut.mid.film.at}` : 'no film'}), the camera let go at once`);
  T.ok(cut.count.filming && !cut.count.off.open && !cut.count.film, `the camera off in the count keeps no film (${cut.count.film ? `${cut.count.film.seconds} s, at ${cut.count.film.at}` : 'none'})`);

  const errs = errors.filter((e) => !/Failed to load resource/.test(e));
  T.ok(!errs.length, `no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
} finally { await close(); }

// The guitar room: V turns the camera on (the header's lamp lit, the monitor up), R records a part with it rolling (the
// monitor stays up over the recording view), Space keeps the take and its film is filed; leaving the room lets the
// camera go. Screenshots tools/.out/video-room-rec.png, video-room-review.png.
{
  const s2 = await openRoom('/app/?room', { fake: wav, name: 'video-room' });
  const { page: pg, E } = s2;
  const waitFor = (fn, arg, ms = 30000) => pg.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  try {
    await E(async () => {
      const o = window.overdub;
      const { planGuitarRoom } = await import('/app/src/core/liveroom/guitar/setup.js');
      const until = async (fn, ms) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
      if (o.liveRoom.isOpen()) o.liveRoom.close();
      const pl = planGuitarRoom(o.store.get(), { tuning: null });
      o.store.dispatch(pl.ops, { by: 'you', label: pl.label });
      await o.engine.start?.();
      await o.input.audio.open({ channel: '1', capture: true, monitor: false });
      await until(() => o.input.audio.state.open, 15000);
      o.liveRoom.open({ screen: 'guitar' });
      await until(() => document.querySelector('.gr')?.__gr?.parts?.takes, 10000);
    });
    await pg.waitForTimeout(400);
    await press(pg, 'KeyV');
    await waitFor(() => window.overdub.input.camera.state.open && !document.querySelector('.gr-film')?.hidden, null, 10000);
    const lit = await E(() => ({ lamp: document.querySelector('.gr-film-btn')?.dataset.cam, said: document.querySelector('.gr-film-cap span')?.textContent }));
    T.ok(lit.lamp === 'on', `the room: V turns the camera on, its lamp lit and the monitor up ("${lit.said}")`);
    await press(pg, 'KeyR');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take', null, 20000);
    await pg.waitForTimeout(2600);
    const rolling = await E(() => ({ rec: window.overdub.input.camera.state.recording, over: !document.querySelector('.gr-over')?.hidden, film: (() => { const b = document.querySelector('.gr-film').getBoundingClientRect(), x = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!x?.closest('.gr-film'); })() }));
    await pg.screenshot({ path: path.join(OUTDIR, 'video-room-rec.png') });
    T.ok(rolling.rec && rolling.over && rolling.film, `a take in the room is filmed, and the monitor is on top of the recording view (filming ${rolling.rec || 'nothing'})`);
    await press(pg, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 20000).catch(() => {});
    await waitFor(() => window.overdub.input.camera.state.last?.sync === 'heard', null, 20000).catch(() => {});
    const filed = await E(async () => {
      const o = window.overdub, p = o.store.get(), L = p.tracks.find((t) => t.id === p.room?.tracks?.guitarL);
      const c = L?.clips?.at(-1), f = c ? await o.input.camera.footage.of(c.asset) : null;
      return { clip: !!c, film: f ? { sync: f.sync, at: f.at, seconds: f.seconds } : null, said: document.querySelector('.gr-film-cap span')?.textContent };
    });
    await pg.screenshot({ path: path.join(OUTDIR, 'video-room-review.png') });
    T.ok(filed.film?.sync === 'heard', `the room's take is on film, in sync (at ${filed.film?.at} s; the monitor says "${filed.said}")`);
    await E(() => window.overdub.liveRoom.close());
    await pg.waitForTimeout(300);
    T.ok(await E(() => !window.overdub.input.camera.state.open), 'leaving the room lets the camera go');
    // a camera slow to open (they take a second or so), let go before it has: nothing keeps filming, no light left on
    const slow = await E(async () => {
      const o = window.overdub, cam = o.input.camera, md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
      const w = (ms) => new Promise((res) => setTimeout(res, ms));
      const got = [];
      md.getUserMedia = async (c) => { const s = await gum(c); if (c.video) { got.push(...s.getVideoTracks()); await w(500); } return s; };
      const live = () => got.filter((t) => t.readyState === 'live').length;
      const out = {};
      cam.setOn(true); await w(50); cam.setOn(false); await w(1200);
      out.twice = { asked: got.length, live: live(), on: cam.state.on, open: cam.state.open };
      cam.setOn(true); await w(50); cam.setOn(false); await w(50); await cam.setOn(true); await w(1200);
      out.thrice = { live: live(), on: cam.state.on, open: cam.state.open, error: cam.state.error };
      await cam.setOn(false);
      out.off = live();
      o.liveRoom.open({ screen: 'guitar' });
      for (let i = 0; i < 100 && !document.querySelector('.gr')?.__gr?.parts?.takes; i++) await w(50);
      const n = got.length;
      document.querySelector('.gr').__gr.press('film'); await w(50);
      o.liveRoom.close(); await w(1200);
      out.left = { asked: got.length - n, live: live(), on: cam.state.on, open: cam.state.open };
      md.getUserMedia = gum;
      return out;
    });
    T.ok(slow.twice.asked === 1 && !slow.twice.live && !slow.twice.on && !slow.twice.open, `V twice before the camera has opened: it's let go (${slow.twice.live} live)`);
    T.ok(slow.thrice.live === 1 && slow.thrice.on && slow.thrice.open && !slow.thrice.error && slow.off === 0, `on, off and on again: one camera (${slow.thrice.live} live), and off lets it go (${slow.off})`);
    T.ok(slow.left.asked === 1 && !slow.left.live && !slow.left.on && !slow.left.open, `leaving the room before the camera has opened lets it go (${slow.left.live} live)`);
    const errs = s2.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `the room with the camera: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally { await s2.close(); }
}
// The front room's voice takes on film (Node: the song's own plans, the cut read off it; docs/research/SINGING-SHEET.md
// §5): a voice-only take over a guitar take, both filmed, cuts as a split, the voice first; with the vocal comped line by
// line (core/liveroom/guitar/sing.js planLinePick), the picture follows the sound, cut at each line's join to the take
// that sings it, and no shot is under MIN_SHOT.
{
  try {
    const store = createStore(createProject());
    const go = (ops, by = 'you') => { const r = store.dispatch(ops, { by }); if (!r.ok) throw new Error(r.error); return r; };
    go(planAcousticRoom(store.get(), {}).ops);
    go([{ type: 'project.set', patch: { tempo: 90, meter: [4, 4] } }, { type: 'section.add', ref: 'ch', section: { name: 'Chorus', start: 0, length: 16 } }]);
    const part = store.get().sections[0].id, g = store.get().room.tracks.guitarL;
    go([{ type: 'room.part.set', section: part, patch: { reps: 1 } }, { type: 'asset.add', asset: { id: 'a_gtr', kind: 'audio', name: 'gtr', sr: SR, channels: 1, duration: 20 } }, { type: 'clip.add', track: g, clip: { kind: 'audio', start: 0, length: 16, asset: 'a_gtr' } }]);
    go(planAcousticVoice(store.get(), 'over').ops);
    go([{ type: 'sheet.set', patch: { capo: 0 } }, { type: 'sheet.section.add', section: { name: 'Chorus', lines: ['Come home the long way', 'Down by the water line', 'I’ll keep the light on', 'One more time'].map((text) => ({ text })) } }]);
    const sec = store.get().sheet.sections[0], lines = sec.lines.map((l) => l.id);
    go([{ type: 'room.part.set', section: part, patch: { sheet: sec.id, lines: { [lines[0]]: 0.5, [lines[1]]: 4.5, [lines[2]]: 8.5, [lines[3]]: 12.5 } } }], 'overdub');
    const v = store.get().room.tracks.voice;
    const takes = [1, 2, 3].map((k) => {
      const id = `a_vt${k}`, plan = planTake(store.get(), { id: `tk_vt000${k}`, parts: [{ track: v, kind: 'audio', mode: 'take', passes: [{ n: 0, audio: { asset: id, offset: 0.03, start: 0, length: 16 } }] }] });
      go([{ type: 'asset.add', asset: { id, kind: 'audio', name: id, sr: SR, channels: 1, duration: 20 } }, ...plan.ops]);
      return id;
    });
    const films = { a_gtr: { id: 'f_gtr', at: 1, seconds: 30 }, a_vt1: { id: 'f_1', at: 0.8, seconds: 30 }, a_vt2: { id: 'f_2', at: 1.2, seconds: 30 }, a_vt3: { id: 'f_3', at: 0.9, seconds: 30 } };
    const of = (a) => films[a] || null;
    const one = cutOf(store.get(), of);
    const vClip = store.get().tracks.find((t) => t.id === v).clips.find((c) => !c.mute);
    T.ok(one.segments.length === 1 && one.segments[0].layout === 'split' && one.segments[0].shots[0] === vClip.id && one.shots.find((s) => s.id === one.segments[0].shots[1])?.track === g,
      `a voice-only take over a guitar take, both filmed, cuts as a split, the voice first (${one.segments.map((s) => `${s.layout} ${s.shots.map((id) => one.shots.find((x) => x.id === id)?.trackName).join(' | ')}`).join(', ')})`);
    // the comp: lines 1-4 from takes 1, 2, 3, 1
    [[0, 0], [1, 1], [2, 2], [3, 0]].forEach(([i, k]) => { const pl = planLinePick(store.get(), { part, line: lines[i], take: takes[k] }); if (pl.error) throw new Error(pl.error); if (pl.ops.length) go(pl.ops); });
    const lt = lineTakes(store.get(), part);
    const c = cutOf(store.get(), of);
    const voiceOf = (seg) => c.shots.find((s) => s.id === seg.shots[0])?.asset;
    const joins = lt.spans.slice(1).map((sp) => Math.round(beatToSec(store.get(), sp.from) * 1e4) / 1e4);
    const cuts = c.segments.slice(1).map((s) => s.from);
    const short = c.segments.filter((s) => s.to - s.from < MIN_SHOT);
    T.ok(lt.spans.map((s) => s.plays).join() === '1,2,3,1' && c.segments.map(voiceOf).join() === [0, 1, 2, 0].map((k) => takes[k]).join() && cuts.join() === joins.join() && c.segments.every((s) => s.layout === 'split') && !short.length,
      `a vocal comped by line (takes ${lt.spans.map((s) => s.plays).join(', ')}) cuts at its joins (${cuts.map((x) => `${x} s`).join(', ')}), each line's shot the take that sings it, none under ${MIN_SHOT} s (shortest ${Math.min(...c.segments.map((s) => s.to - s.from)).toFixed(2)} s)`);
  } catch (e) {
    T.ok(false, `the front room's voice takes on film: ${String(e?.message || e).split('\n')[0]}`);
  }
}
T.done();
