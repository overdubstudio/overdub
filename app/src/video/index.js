// The music video (app.video): the takes filmed by the camera (input/camera.js, video/footage.js), cut to the song as it
// plays (video/cut.js), made two ways. The studio renders a first cut (video/render.js: Song ▸ Export ▸ Music video,
// downloaded); and export_video, a local MCP client's tool like export_take, writes the makings to a folder on that
// machine (the mix, every film the cut uses, and cut.json saying where each sits), so an agent can cut it itself.
//
//   app.video = { footageOf(project?) -> Promise<fn>, cut(project?) -> Promise<cutOf's>, has(project?) -> Promise<n>,
//                 render({ onProgress, signal }) -> Promise<{ blob, mime, seconds, frames, late }>, make(), busy,
//                 exportVideo(input, callId) (the bridge runs it for export_video), TOOL }
//   footageOf: loads the film behind every recording the song names; the function it gives is synchronous.
//
// The footage never leaves this browser except as the files export_video writes on this machine, or the video you
// download: never in the song, a share link, the song zip or the cloud.

import { cutOf } from './cut.js';
import { renderVideo } from './render.js';
import { footage } from './footage.js';
import { TOOL } from './tool.js';

export { TOOL };


// a title as a file or folder name (never one of dots alone, or hidden: ".." is a song's title and a folder's parent)
export const safe = (x) => String(x || '').replace(/[^\w .-]+/g, '-').replace(/\s+/g, ' ').replace(/^[. ]+/, '').slice(0, 60).replace(/[. ]+$/, '');
const extOf = (mime) => (/mp4/.test(mime || '') ? 'mp4' : 'webm');
const r3 = (x) => Math.round(x * 1000) / 1000;

export default function (app) {
  const store = app.store;
  let busy = null;

  async function footageOf(p = store.get()) {
    const ids = new Set();
    for (const t of p.tracks || []) for (const c of t.clips || []) if (c.kind === 'audio' && c.asset) ids.add(c.asset);
    await Promise.all([...ids].map((a) => footage.of(a)));
    return (a) => footage.peek(a);
  }
  async function cut(p = store.get()) { return cutOf(p, await footageOf(p)); }
  const mixOf = () => app.engine.render({ sr: 48000, tail: 2 });

  async function render({ onProgress, signal } = {}) {
    const p = store.get(), c = await cut(p);
    if (!c.shots.length) return { error: 'No filmed takes play in this song.', hint: 'turn the camera on (the guitar room’s Camera, or the transport’s) and record a take' };
    const mix = await mixOf();
    return renderVideo({ cut: c, mix, footage: (id) => footage.held(id), title: p.title || '', onProgress, signal });
  }

  // Song ▸ Export ▸ Music video: the first cut, downloaded
  async function make() {
    const ui = app.ui;
    if (busy) return ui.toast('The video is still rendering.');
    const p = store.get(), c = await cut(p);
    if (!c.shots.length) {
      ui.toast('No filmed takes play in this song yet. Turn the camera on, then record.', { kind: 'info', ms: 5000 });
      return null;
    }
    const ac = new AbortController();
    busy = ac;
    const mins = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
    // (a take is its film: a split take's voice and guitar are one)
    const films = new Set(c.shots.map((s) => s.footage)).size;
    ui.toast(`Rendering the video: ${films} filmed ${films === 1 ? 'take' : 'takes'}, ${mins(c.seconds)}. It plays through once, so keep this tab in front.`, { ms: 6000 });
    try {
      const r = await render({ signal: ac.signal });
      if (!r || r.error) { if (r?.error) ui.toast(r.error, { kind: 'info' }); return null; }
      const name = `${safe(p.title) || 'Overdub'} (first cut).${extOf(r.mime)}`;
      const url = URL.createObjectURL(r.blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      ui.toast(`Exported ${name} · ${mins(r.seconds)}, ${Math.round(r.blob.size / 1e6)} MB.`, { kind: 'ok', ms: 5000 });
      return r;
    } catch (e) {
      console.error(e);
      ui.toast('The video didn’t render: ' + (e?.message || e), { kind: 'bad' });
      return null;
    } finally { busy = null; }
  }

  // export_video: each file onto the bridge for this call (POST /bridge/file?id=<call>&n=<k>), then the answer names them
  async function exportVideo(input = {}, callId = '') {
    const p = store.get(), c = await cut(p);
    if (!c.shots.length) {
      const any = (await footage.list()).length;
      return { error: 'No filmed takes play in this song.', hint: any ? `this browser has ${any} film${any === 1 ? '' : 's'}, but none behind a clip that plays here (a muted take, another song?)` : 'turn the camera on in the studio (the guitar room’s Camera) and record a take' };
    }
    const files = [];
    const put = async (name, body, what) => {
      const n = files.length;
      const r = await fetch(`/bridge/file?id=${encodeURIComponent(callId)}&n=${n}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
      if (!r.ok) throw new Error(`the studio couldn't hand ${name} over (HTTP ${r.status})`);
      files.push({ id: callId, n, name, what });
    };
    try {
      const mix = await mixOf();
      // (the first cut renders before any file goes over: the bridge keeps a file 10 minutes)
      let rendered = null, cutBlob = null;
      if (input.render) {
        const r = await renderVideo({ cut: c, mix, footage: (id) => footage.held(id), title: p.title || '' });
        if (r?.blob) { cutBlob = r; rendered = { seconds: r3(r.seconds), frames: r.frames, late_frames: r.late }; }
      }
      await put('mix.wav', app.exporter.encodeWav(mix, { bits: 24 }), 'the mix from bar 1, 24-bit');
      const used = [...new Set(c.shots.map((s) => s.footage))];
      const films = {};
      for (const id of used) {
        const asset = c.shots.find((s) => s.footage === id).asset, f = footage.peek(asset);
        const sh = c.shots.filter((s) => s.footage === id), first = sh[0];
        const file = `footage/${safe(first.trackName) || 'Take'} - ${safe(first.clipName) || 'bar ' + Math.round(first.from)} (${id}).${extOf(f.mime)}`;
        await put(file, f.blob, 'a take on film, whole');
        films[id] = { file, at: f.at, sync: f.sync, score: f.score, seconds: f.seconds, width: f.width, height: f.height, fps: f.fps, mime: f.mime, camera: f.camera, made: new Date(f.made).toISOString() };
      }
      if (cutBlob) await put(`first-cut.${extOf(cutBlob.mime)}`, cutBlob.blob, 'the studio’s first cut');
      const sheet = {
        song: p.title || '', tempo: p.tempo, meter: p.meter, seconds: c.seconds, mix: { file: 'mix.wav', sample_rate: mix.sampleRate, seconds: r3(mix.duration), from: 'bar 1 (song second 0)' },
        how: 'film second = shot.src + (song second - shot.from); song second 0 is mix.wav sample 0',
        sections: c.sections,
        films,
        shots: c.shots.map((s) => ({ ...s, file: films[s.footage].file, sync: films[s.footage].sync })),
        segments: c.segments,
      };
      await put('cut.json', new TextEncoder().encode(JSON.stringify(sheet, null, 1)), 'where each film sits in the song');
      return {
        folder: safe(p.title) || 'Overdub',
        files: files.map(({ id, n, name, what }) => ({ id, n, name, what })),
        song: p.title || '', seconds: c.seconds, sections: c.sections.length, shots: c.shots.length, films: used.length,
        layouts: c.segments.reduce((o, s) => ((o[s.layout] = r3((o[s.layout] || 0) + s.to - s.from)), o), {}),
        sync: Object.values(films).map((f) => f.sync),
        ...(rendered ? { first_cut: rendered } : {}),
      };
    } catch (e) { return { error: String(e?.message || e), hint: 'export_video works through a local Overdub server and its MCP (server/mcp.js) only' }; }
  }

  app.video = { footageOf, cut, async has(p) { return (await cut(p)).shots.length; }, render, make, exportVideo, TOOL, get busy() { return !!busy; } };
  return app.video;
}
