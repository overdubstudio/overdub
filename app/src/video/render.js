// The first cut: the song's mix with its footage cut to the takes as they play (video/cut.js), rendered in this tab to
// one video file. It plays the mix into a recorder alongside a canvas that draws each moment's shots, so it takes as
// long as the song, and the tab has to stay in front (a hidden tab's frames stop). The footage plays on its own clock;
// each frame it's held to the mix's by its playback rate (the films are muted, so nobody hears it), and seeked when it's
// further out than a quarter second: once, to where the mix will be when the seek lands, and left alone until it has.
// Nothing here is the canonical render of the sound: the mix is engine.render's, as Export mix makes it.
//
//   renderVideo({ cut, mix, footage, title, width = 1280, height = 720, fps = 30, onProgress?, signal? })
//     -> Promise<{ blob, mime, seconds, frames, late }>
//     cut: cutOf's; mix: an AudioBuffer from beat 0 (its length is the video's); footage: id -> { blob } (the store's
//     records); title: the card shown where nothing filmed plays. late: frames drawn with a shot more than 1/15 s off
//     the mix (seeks catching up), for the check to read.
//   drawShots(ctx, frames, layout, w, h)    the layouts: one fills the frame, split two halves, grid four quarters;
//                                           each picture cropped to fill its box (never letterboxed)

import { mimeType } from '../input/camera.js';

const css = (name, dflt) => { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || dflt; } catch { return dflt; } };

export function boxes(layout, w, h, n) {
  if (layout === 'one' || n === 1) return [[0, 0, w, h]];
  if (layout === 'split' || n === 2) return [[0, 0, w / 2, h], [w / 2, 0, w / 2, h]];
  return [[0, 0, w / 2, h / 2], [w / 2, 0, w / 2, h / 2], [0, h / 2, w / 2, h / 2], [w / 2, h / 2, w / 2, h / 2]].slice(0, Math.max(3, n));
}

export function drawShots(ctx, frames, layout, w, h) {
  const bx = boxes(layout, w, h, frames.length);
  frames.forEach((v, i) => {
    const b = bx[i];
    if (!b || !v || !v.videoWidth) return;
    const [x, y, bw, bh] = b, vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.max(bw / vw, bh / vh), sw = bw / s, sh = bh / s;
    ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, x, y, bw, bh);
  });
  // a hairline between pictures
  if (bx.length > 1) {
    ctx.fillStyle = css('--bg', '#141210');
    if (bx.length >= 2) ctx.fillRect(w / 2 - 1, 0, 2, h);
    if (bx.length > 2) ctx.fillRect(0, h / 2 - 1, w, 2);
  }
}

function card(ctx, w, h, title) {
  ctx.fillStyle = css('--bg', '#141210');
  ctx.fillRect(0, 0, w, h);
  if (!title) return;
  ctx.fillStyle = css('--text', '#f4ead6');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(h / 9)}px ${css('--font-display', 'Archivo, Arial Black, sans-serif')}`;
  ctx.fillText(title, w / 2, h / 2, w * 0.86);
}

const once = (el, ev) => new Promise((res) => el.addEventListener(ev, res, { once: true }));

export async function renderVideo({ cut, mix, footage, title = '', width = 1280, height = 720, fps = 30, onProgress = null, signal = null }) {
  if (!mix || !cut) throw new Error('renderVideo: give the cut and the mix');
  const type = mimeType();
  if (!type) throw new Error('This browser can’t record video.');
  const seconds = mix.duration;
  const segs = cut.segments.slice();
  const lastTo = segs.length ? segs[segs.length - 1].to : 0;
  if (seconds > lastTo + 1e-3) segs.push({ from: lastTo, to: seconds, layout: 'none', shots: [] });
  const shots = new Map(cut.shots.map((s) => [s.id, s]));

  // one <video> a shot, over one URL a film
  const urls = new Map(), els = new Map();
  for (const s of cut.shots) {
    const f = footage(s.footage);
    if (!f?.blob) continue;
    if (!urls.has(s.footage)) urls.set(s.footage, URL.createObjectURL(f.blob));
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = urls.get(s.footage);
    els.set(s.id, v);
  }
  await Promise.all([...els.values()].map((v) => (v.readyState >= 1 ? null : Promise.race([once(v, 'loadedmetadata'), once(v, 'error'), new Promise((r) => setTimeout(r, 8000))]))));

  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d');
  card(g, width, height, title);
  const ac = new AudioContext({ sampleRate: mix.sampleRate });
  const src = ac.createBufferSource(); src.buffer = mix;
  const dest = ac.createMediaStreamDestination();
  src.connect(dest);
  const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6, audioBitsPerSecond: 256000 });
  const chunks = [];
  mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const stopped = once(mr, 'stop');

  // the first shots wait at their first frame
  const first = segs[0];
  await Promise.all((first?.shots || []).map(async (id) => { const v = els.get(id), s = shots.get(id); if (!v) return; v.currentTime = Math.max(0, s.src + (first.from - s.from)); await Promise.race([once(v, 'seeked'), new Promise((r) => setTimeout(r, 3000))]); }));
  await ac.resume();
  mr.start(1000);
  const t0 = ac.currentTime + 0.15;
  src.start(t0);

  const want = (s, t) => s.src + (t - s.from);
  let frames = 0, late = 0, si = 0;
  let lands = 0.05;   // how long a seek takes here, in seconds: the last ones', smoothed
  const seek = (v, to) => {
    const at = performance.now();
    v.addEventListener('seeked', () => { lands += (Math.min(0.5, (performance.now() - at) / 1000) - lands) * 0.5; }, { once: true });
    v.currentTime = Math.max(0, to);
    v.playbackRate = 1;
  };
  const hold = (v, s, t) => {
    const to = want(s, t);
    if (v.seeking || to < 0) return;   // (a seek on its way; a film that hasn't started yet)
    const d = v.currentTime - to;
    if (Math.abs(d) > 0.25) seek(v, to + lands);
    else v.playbackRate = Math.abs(d) < 1 / 120 ? 1 : 1 - Math.max(-0.35, Math.min(0.35, d * 3));
    if (v.paused) v.play().catch(() => {});
  };
  await new Promise((resolve) => {
    const tick = () => {
      if (signal?.aborted) return resolve();
      const t = ac.currentTime - t0;
      if (t >= seconds) return resolve();
      while (si < segs.length - 1 && t >= segs[si].to) si++;
      const seg = segs[si], next = segs[si + 1];
      const on = new Set(t >= 0 ? seg.shots : []);
      // the next segment's shots start rolling 0.6 s before their cut
      if (next && t >= next.from - 0.6) for (const id of next.shots) if (!on.has(id)) { const v = els.get(id); if (v) hold(v, shots.get(id), t); }
      const vids = [];
      for (const id of seg.shots) {
        const v = els.get(id), s = shots.get(id);
        if (!v || t < 0) continue;
        hold(v, s, t);
        if (Math.abs(v.currentTime - want(s, t)) > 1 / 15) late++;
        vids.push(v);
      }
      // the shots behind us stop decoding
      for (const [id, v] of els) if (!on.has(id) && !(next && next.shots.includes(id)) && !v.paused) v.pause();
      if (seg.layout === 'none' || !vids.length) card(g, width, height, title);
      else { g.fillStyle = '#000'; g.fillRect(0, 0, width, height); drawShots(g, vids, seg.layout, width, height); }
      frames++;
      if (onProgress && frames % 15 === 0) { try { onProgress({ seconds: Math.max(0, t), of: seconds }); } catch { /* ok */ } }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  try { src.stop(); } catch { /* ended */ }
  mr.stop();
  await stopped;
  for (const v of els.values()) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ok */ } }
  for (const u of urls.values()) URL.revokeObjectURL(u);
  ac.close().catch(() => {});
  if (signal?.aborted) return null;
  const blob = new Blob(chunks, { type: mr.mimeType || type });
  return { blob, mime: blob.type, seconds, frames, late };
}
