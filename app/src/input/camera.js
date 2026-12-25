// The camera: film every take while it's on, for the music video later. It follows the recorder and never decides
// anything about the song: a take that records audio (the count-in included) is filmed, and when the take goes in,
// or is kept in capture, its film is filed under the recordings it made (video/footage.js), in this browser only. A
// take called off, or one with no audio (keys, pads, a hum), keeps no film.
//
// In sync, heard: the film's own sound is the picked input itself (audio.tap into the film's soundtrack: the signal
// the recorder keeps), so where the recording sits in the film is found by ear (video/align.js), to the sample, round
// the audio clock's guess (the recording's first sample, the recorder's t0, less the clock when filming began). When
// it can't be heard (a silent take, an input that wasn't open), the clock's guess stands and sync says 'clock'. A
// split take (two channels, two recordings: the guitar room's voice and guitar) is one film filed under both; its
// sound is the input's lead channel, so each recording is tried against it and the one heard best places the film
// (they share their frames: where one is, both are).
//
//   camera = app.input.camera
//   camera.state  { supported, on, open, deviceId, label, error, recording (a take is being filmed: its id or ''),
//                   width, height, fps, mime, last: the newest film filed { id, assets, sync, at, seconds } | null }
//   camera.devices() -> Promise<[{ id, label }]>
//   camera.setOn(on, { deviceId? }) -> Promise<state>   on: asks for the camera (the browser asks the first time); off:
//                   lets it go (its light goes out; a take being filmed keeps its film up to there). Never on by itself: each visit turns it on (the device is
//                   remembered, localStorage overdub:camera { deviceId })
//   camera.use(deviceId) -> Promise<state>              another camera, reopened if on
//   camera.stream                                       the live MediaStream, or null
//   camera.attach(videoEl) -> off                       a preview: shows the camera whenever it's open, mirrored by CSS
//                                                       if the caller wants (the film never is)
//   camera.footage                                      the store (video/footage.js)
//   camera.on('state' | 'footage', fn) -> off           footage: { id, assets, sync, at, seconds, take } once it's
//                                                       filed, and again when its sync was measured (sync: 'heard')
//   camera.mimeType() -> the film's type: MP4 (H.264, AAC) where the browser records it, else WebM

import { footage } from '../video/footage.js';
import { align } from '../video/align.js';

const SAVE = 'overdub:camera';
const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function mimeType() {
  const MR = globalThis.MediaRecorder;
  if (!MR) return '';
  for (const t of TYPES) { try { if (MR.isTypeSupported(t)) return t; } catch { /* no */ } }
  return '';
}

export function createCamera(app, input) {
  const fns = new Map();
  const emit = (t, d) => { for (const fn of fns.get(t) || []) { try { fn(d); } catch (e) { console.error('camera listener', t, e); } } };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SAVE) || '{}') || {}; } catch { /* private mode */ }
  const md = globalThis.navigator?.mediaDevices;
  const state = { supported: !!(md?.getUserMedia && globalThis.MediaRecorder), on: false, open: false, deviceId: saved.deviceId || '', label: '', error: '', recording: '', width: 0, height: 0, fps: 0, mime: '', last: null };
  let stream = null, opening = null, asked = 0;   // (opening: { n, p }; asked: goes up at every close, so an open knows it was let go)
  const views = new Set();
  const changed = () => emit('state', { ...state });
  const remember = () => { try { localStorage.setItem(SAVE, JSON.stringify({ deviceId: state.deviceId })); } catch { /* ok */ } };

  async function open() {
    if (stream) return stream;
    if (opening?.n === asked) return opening.p;
    // (let go while the browser was still opening it: V again, the room left, another camera picked. Nobody holds that
    // stream, so its tracks stop here or its light stays on)
    const n = asked, over = () => n !== asked;
    const me = { n, p: (async () => {
      const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
      let s = null;
      try {
        s = await md.getUserMedia({ video: state.deviceId ? { ...want, deviceId: { exact: state.deviceId } } : want, audio: false });
      } catch (e) {
        // (a remembered camera that's gone: any camera)
        if (over()) return null;
        if (state.deviceId && /NotFound|Overconstrained/i.test(e?.name || '')) s = await md.getUserMedia({ video: want, audio: false });
        else throw e;
      }
      if (over()) { for (const t of s.getTracks()) t.stop(); return null; }
      const tr = s.getVideoTracks()[0], st = tr?.getSettings?.() || {};
      stream = s;
      Object.assign(state, { open: true, error: '', label: tr?.label || 'Camera', deviceId: st.deviceId || state.deviceId, width: st.width || 0, height: st.height || 0, fps: Math.round(st.frameRate || 30) });
      remember();
      tr?.addEventListener('ended', () => { if (stream === s) { close(); state.on = false; state.error = 'The camera went away.'; changed(); } });
      for (const v of views) show(v);
      changed();
      return s;
    })() };
    opening = me;
    try { return await me.p; } catch (e) { if (over()) return null; throw e; } finally { if (opening === me) opening = null; }
  }
  function close() {
    asked++;
    const s = stream;
    if (cur) halt(cur);
    stream = null;
    if (s) for (const t of s.getTracks()) { try { t.stop(); } catch { /* ok */ } }
    state.open = false;
    for (const v of views) show(v);
  }
  function show(v) { try { if (v.srcObject !== stream) v.srcObject = stream; if (stream) v.play?.().catch(() => {}); } catch { /* ok */ } }

  /* ---- a take on film */
  let cur = null;   // { take, mr, chunks, ctx, ctxStart, perfStart, untap, done }
  function begin(take) {
    if (!stream || cur?.take === take || typeof MediaRecorder === 'undefined') return;
    if (cur) drop(cur);
    const type = mimeType();
    const ctx = input.audio?.ctx || null;
    let dest = null, untap = null;
    if (ctx) {
      try { dest = ctx.createMediaStreamDestination(); dest.channelCount = 1; untap = input.audio.tap(dest); } catch { dest = null; }
    }
    const tracks = [...stream.getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])];
    const big = (state.width || 1280) * (state.height || 720) > 1280 * 720;
    let mr;
    try { mr = new MediaRecorder(new MediaStream(tracks), { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: big ? 8e6 : 5e6, audioBitsPerSecond: 160000 }); } catch (e) {
      untap && untap();
      state.error = 'The camera could not record: ' + (e?.message || e);
      changed();
      return;
    }
    const c = { take, mr, chunks: [], ctx, ctxStart: null, perfStart: null, untap, heard: !!dest };
    c.done = new Promise((res) => { mr.onstop = () => res(); });
    mr.ondataavailable = (e) => { if (e.data && e.data.size) c.chunks.push(e.data); };
    mr.onstart = () => { c.perfStart = performance.now(); c.ctxStart = ctx ? ctx.currentTime : null; };
    mr.onerror = () => { state.error = 'The camera stopped recording.'; changed(); };
    try { mr.start(1000); } catch (e) { untap && untap(); state.error = 'The camera could not record: ' + (e?.message || e); changed(); return; }
    cur = c;
    state.recording = take; state.mime = mr.mimeType || type;
    changed();
  }
  // The camera let go while a take is filmed (turned off, unplugged, another picked): the film stops there, and what it
  // has is kept for when the take goes in. The rest of the take isn't filmed, even with the camera back on.
  function halt(c) {
    if (c.stopped != null) return;
    c.stopped = performance.now();
    try { if (c.mr.state !== 'inactive') c.mr.stop(); } catch { /* stopped */ }
    c.untap && c.untap();
    c.untap = null;
    state.recording = '';
  }
  async function end(c) {
    if (cur === c) { cur = null; state.recording = ''; changed(); }
    try { if (c.mr.state !== 'inactive') c.mr.stop(); } catch { /* stopped */ }
    await c.done;
    c.untap && c.untap();
    return new Blob(c.chunks, { type: c.mr.mimeType || mimeType() || 'video/webm' });
  }
  function drop(c) { end(c).catch(() => {}); }

  async function file(c, res) {
    const au = res && res.audio;
    if (!au || !au.asset) { drop(c); return null; }
    const blob = await end(c);
    if (!blob.size) return null;
    const seconds = c.perfStart != null ? ((c.stopped ?? performance.now()) - c.perfStart) / 1000 : 0;
    const guess = au.t0 != null && c.ctxStart != null ? au.t0 - c.ctxStart : 0;
    // (stopped in the count, before the recording's first sample: there's no picture of the take)
    if (c.stopped != null && (c.perfStart == null || seconds <= guess)) return null;
    const rec = {
      id: c.take, assets: au.assets?.length ? au.assets : [au.asset], blob, mime: blob.type, width: state.width, height: state.height, fps: state.fps,
      seconds: Math.round(seconds * 1000) / 1000, at: Math.round(guess * 1e5) / 1e5, sync: c.heard ? 'clock' : 'none', score: 0, camera: state.label, made: Date.now(), song: app.store?.get()?.title || '',
    };
    try { await footage.put(rec); } catch (e) {
      state.error = 'The film could not be kept: ' + (e?.message || e);
      changed();
      return null;
    }
    state.last = { id: rec.id, assets: rec.assets, sync: rec.sync, at: rec.at, seconds: rec.seconds };
    changed();
    emit('footage', { ...state.last, take: c.take });
    if (c.heard) measure(rec).catch((e) => console.warn('overdub camera: sync not measured', e));
    return rec;
  }

  // where the recording is in the film, by ear (video/align.js), round the clocks' guess: each of a split take's
  // recordings tried, the best heard kept
  async function measure(rec) {
    const bufs = [];
    for (const id of rec.assets || []) { const b = await app.engine?.assets?.get(id); if (b && (!bufs.length || b.sampleRate === bufs[0].sampleRate)) bufs.push(b); }
    if (!bufs.length) return null;
    const sr = bufs[0].sampleRate;
    const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(await rec.blob.arrayBuffer());
    let r = null;
    for (const buf of bufs) {
      const x = align(buf.getChannelData(0), dec.getChannelData(0), sr, { guess: rec.at });
      if (!r || (x.heard && !r.heard) || (!!x.heard === !!r.heard && x.score > r.score)) r = x;
    }
    // (the film's length as decoded is truer than the wall clock's)
    const seconds = Math.round(Math.max(rec.seconds, dec.duration) * 1000) / 1000;
    const got = await footage.update(rec.id, r.heard ? { at: Math.round(r.at * 1e5) / 1e5, sync: 'heard', score: r.score, seconds } : { score: r.score, seconds });
    if (got && state.last?.id === rec.id) { state.last = { ...state.last, at: got.at, sync: got.sync, seconds: got.seconds }; changed(); }
    if (got) emit('footage', { id: got.id, assets: got.assets, sync: got.sync, at: got.at, seconds: got.seconds, take: got.id, score: got.score });
    return got;
  }

  // A take is filmed from when it counts in, once the input is open (R may open it during the count): the film's
  // soundtrack is the input from its first frame, so it can be heard in sync
  const rec = input.recorder;
  let want = null;
  const tryBegin = () => { if (want && state.on && stream && cur?.take !== want && input.audio?.ctx && input.audio.state?.open) begin(want); };
  rec.on('state', (d) => {
    if (d && d.take && (d.state === 'count' || d.state === 'rec')) { want = d.take; tryBegin(); } else if (d && d.state === 'idle') want = null;
  });
  input.on('audio', () => tryBegin());
  rec.on('commit', (res) => { const c = cur; if (c && res && res.take === c.take) file(c, res).catch((e) => console.warn('overdub camera: film not kept', e)); });
  rec.on('cancel', (d) => { const c = cur; if (c && d && d.take === c.take) drop(c); });

  const camera = {
    get state() { return state; },
    get stream() { return stream; },
    footage,
    mimeType,
    measure,
    on(t, fn) { if (!fns.has(t)) fns.set(t, new Set()); fns.get(t).add(fn); return () => fns.get(t).delete(fn); },
    async devices() {
      try { return (await md.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` })); } catch { return []; }
    },
    async setOn(on, { deviceId } = {}) {
      if (deviceId) state.deviceId = deviceId;
      if (!on) { close(); state.on = false; state.error = ''; changed(); return { ...state }; }
      if (!state.supported) { state.error = 'This browser can’t film.'; changed(); return { ...state }; }
      state.on = true; state.error = '';
      changed();
      try { await open(); tryBegin(); } catch (e) {
        state.on = false;
        state.error = /NotAllowed|denied/i.test(`${e?.name} ${e?.message}`) ? 'The camera is blocked. Allow it from the address bar, then turn it on again.' : /NotFound/i.test(e?.name || '') ? 'No camera found.' : 'The camera didn’t open: ' + (e?.message || e);
        changed();
      }
      return { ...state };
    },
    async use(deviceId) {
      state.deviceId = deviceId || '';
      remember();
      if (!state.on) { changed(); return { ...state }; }
      close();
      return camera.setOn(true);
    },
    attach(v) {
      views.add(v);
      try { v.muted = true; v.playsInline = true; v.autoplay = true; } catch { /* ok */ }
      show(v);
      return () => { views.delete(v); try { v.srcObject = null; } catch { /* ok */ } };
    },
  };
  return camera;
}
