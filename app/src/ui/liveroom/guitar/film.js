// The camera in the guitar room [ui; the frame's, beside the monitor lamp, not a stream] (input/camera.js, video/):
// the header's Camera (V) turns the webcam on or off for this visit, and while it's on every take is filmed with it.
// A small monitor in the top corner shows the picture (mirrored, as a mirror would: the film isn't), stays up through
// the recording view so you can see you're in frame, and says where the last take's film went. The room's lamp is
// amber, never a red light. Nothing here touches the song: the film is kept in this browser, under the take.
//
//   mountFilm(R) -> { toggle() -> { ok, error? }, unmount() }     (index.js presses 'film' here)

import { h, css } from '../../dom.js';

const CSS = `
.lr-tools .gr-film-btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font: 600 13px/1 var(--font-ui); color: var(--text-2); white-space: nowrap; padding: 6px 2px; }
.lr-tools .gr-film-btn:hover { color: var(--text); }
.lr-tools .gr-film-btn:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.gr-film-btn i { width: 8px; height: 8px; border-radius: 50%; background: #2a2620; box-shadow: inset 0 0 0 1px #555; }
.gr-film-btn[data-cam=on] i { background: var(--lamp); box-shadow: 0 0 8px 1px #ffc85acc; }
.gr-film-btn[data-cam=on] { color: var(--text); }
.gr-film-btn kbd { font: 600 10px/1 var(--font-mono); color: var(--text-3); border: 1px solid #3a352c; border-radius: 3px; padding: 2px 4px; }
.gr-film { position: absolute; z-index: 3; top: 10px; right: 12px; width: 192px; background: #0d0c0a; border: 1px solid #3a352c; border-radius: 4px; box-shadow: 0 12px 30px #000a; overflow: hidden; }
.gr-film[hidden] { display: none; }
.gr-film video { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: #000; transform: scaleX(-1); }
.gr-film-cap { display: flex; align-items: center; gap: 6px; padding: 6px 8px; font: 600 11px/1.3 var(--font-ui); color: var(--text-2); }
.gr-film-cap i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #5a5040; }
.gr-film[data-rolling] .gr-film-cap i { background: var(--lamp); box-shadow: 0 0 6px 1px #ffc85acc; }
.gr-film-cap span { flex: 1; min-width: 0; }
.gr-film-cap button { all: unset; cursor: pointer; color: var(--text-3); font: 600 11px/1 var(--font-ui); text-decoration: underline; text-underline-offset: 2px; }
.gr-film-cap button:hover { color: var(--text); }
.gr-film-cap button:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
@media (max-width: 720px) { .gr-film { width: 150px; top: 8px; right: 8px; } }
`;

export function mountFilm(R) {
  css('gr-film', CSS);
  const cam = R.app.input?.camera;
  if (!cam) return { toggle: () => ({ ok: false, error: 'This studio has no camera.' }), unmount() {} };
  const btn = h('button.gr-film-btn', { type: 'button', title: 'Camera: film every take while it’s on (V). The film stays in this browser.', onclick: (e) => { e.currentTarget.blur(); R.press('film'); } }, h('i'), 'Camera', h('kbd', 'V'));
  const video = h('video', { muted: true, playsinline: true, autoplay: true, 'aria-label': 'The camera, mirrored' });
  const say = h('span');
  const swap = h('button', { type: 'button', hidden: true, title: 'The next camera', onclick: () => next() }, 'Switch');
  const make = h('button', { type: 'button', hidden: true, title: 'Render the song with its filmed takes (Song ▸ Export ▸ Music video)', onclick: () => R.app.video?.make?.() }, 'Video');
  const box = h('div.gr-film', { hidden: true }, video, h('div.gr-film-cap', h('i'), say, swap, make));
  R.el.tools.append(btn);
  R.el.root.append(box);
  const off = [cam.attach(video)];
  let line = '', cams = [];

  async function next() {
    if (cams.length < 2) return;
    const i = cams.findIndex((c) => c.id === cam.state.deviceId);
    await cam.use(cams[(i + 1) % cams.length].id);
  }
  function draw() {
    const s = cam.state;
    btn.dataset.cam = s.on && s.open ? 'on' : 'off';
    btn.setAttribute('aria-pressed', String(!!s.on));
    box.hidden = !s.on;
    if (s.recording) box.dataset.rolling = ''; else delete box.dataset.rolling;
    say.textContent = s.error || (s.recording ? 'Filming this take.' : line || (s.open ? `${s.label || 'Camera'}, ${s.height ? s.height + 'p' : ''}. Every take is filmed.` : 'Opening the camera…'));
    swap.hidden = cams.length < 2 || !!s.recording;
    R.app.video?.has?.().then((n) => { make.hidden = !n || !!s.recording; }).catch(() => {});
  }
  off.push(cam.on('state', draw));
  off.push(cam.on('footage', (f) => {
    line = f.sync === 'heard' ? 'The take is on film, in sync.' : f.sync === 'clock' ? 'The take is on film. Lining it up…' : 'The take is on film, lined up by the clock.';
    draw();
  }));
  draw();

  async function toggle() {
    const on = !cam.state.on, filming = !on && !!cam.state.recording, counting = R.L?.run === 'count';
    const s = await cam.setOn(on);
    if (on && s.open) { cams = await cam.devices(); line = ''; }
    draw();
    if (s.error) R.say(s.error);
    else if (filming) R.say(counting ? 'Camera off. This take isn’t filmed.' : 'Camera off. The film of this take stops here; the take goes on.');
    return s.error ? { ok: false, error: s.error } : { ok: true, on: !!s.on };
  }

  return {
    toggle,
    unmount() {
      for (const f of off) { try { f(); } catch { /* ok */ } }
      // (the camera goes off with the room: its light shouldn't stay on behind the glass)
      if (cam.state.on) cam.setOn(false);
      btn.remove(); box.remove();
    },
  };
}
