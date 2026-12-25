// Playing together live [share]: the Song menu's "Play together live" makes a link, whoever opens it is in this song
// too, and both studios stay the same (core/live.js keeps them so, core/live-wire.js carries it). This is the page's
// side: the sheet the link comes from, the strip under the top bar (drawn in ui/share.js's banner: row()), joining,
// and leaving. The host's song is theirs and saves as ever; a guest's own song is put by, as when listening to a link
// (app.share.listening: nothing autosaves, an agent's deletions and new devices wait for Keep), until Keep a copy.
//
// app.live = {
//   state: 'off' | 'invited' | 'joining' | 'on' | 'away'   away: this studio, or the host's, has dropped out for now
//   on, host, people, link, invited, session                 session: core/live.js's, while there is one
//   coming                               recordings on their way in: { ids, done: 0..1 }, or null
//   start({ name }) -> { ok, link }      host the song on screen        join({ name })     into the link's session
//   stop()                               end it (host) or leave it (a guest goes back to their own song)
//   remove(id)                           host: takes a person out. The link changes, and everyone else moves with it
//   keep()                               a guest's copy of the song, theirs, and out of the session
//   sheet(anchor), row()
// }
// Recordings follow their clips (core/live-audio.js). A guest holds the ones that arrive in memory, and stores them when
// the song is kept.
// A host's reload picks the session up again (sessionStorage 'overdub:live'); a guest's reload finds the link in the
// address. Off where the page can't seal messages (crypto.subtle: https or localhost).

import { h, css, icon, byline } from './dom.js';
import { popover } from './rack.js';
import { RELAY, relayOverride } from '../agent/remote.js';
import { browserId, guestId } from '../core/share.js';
import { createLive } from '../core/live.js';
import { createLiveAudio } from '../core/live-audio.js';
import { openWire, newBox, boxFor, newSecret, newPeer, liveSecret } from '../core/live-wire.js';

const KEPT = 'overdub:live';
// The live site and its preview meet at the relay; a studio served from anywhere else (this machine) at its own server
const base = () => relayOverride() || (/(^|\.)overdubstudio\.com$/.test(location.hostname) ? RELAY : location.origin);
const kept = {
  get() { try { return JSON.parse(sessionStorage.getItem(KEPT) || 'null'); } catch { return null; } },
  set(v) { try { if (v) sessionStorage.setItem(KEPT, JSON.stringify(v)); else sessionStorage.removeItem(KEPT); } catch { /* blocked: a reload ends it */ } },
};
// "Sam", "Sam and Jo", "Sam, Jo and Kit", as bylines
const names = (list, app) => list.flatMap((p, i) => [i ? (i === list.length - 1 ? ' and ' : ', ') : '', byline(p.id, { app, name: p.name })]);

export default function (app) {
  const { store, ui, share } = app;
  if (!globalThis.crypto?.subtle || !share) return;
  css('live', CSS);
  let S = null;          // the session: { live, wire, host, secret, song, checks }
  let state = 'off', last = null, secret = null;
  const paint = () => share.paint();
  const set = (s) => { if (s !== state) { state = s; ui.emit('live:state', { state }); } paint(); };
  const others = () => (S?.live.people || []).filter((p) => p.id !== S.live.me.id);
  const linkOf = (s) => `${location.origin}${location.pathname}#live=${s}`;

  // Who the others see: the name links are signed with, and a mark of this browser that says nothing about it
  async function whoAmI() {
    const raw = new TextEncoder().encode(`overdub-live-mark/v1:${browserId() || newPeer()}`);
    const mark = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw)).slice(0, 3)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const name = share.name || 'Guest';
    return { id: guestId({ name, mark }), name };
  }

  async function open(host, key) {
    const me = await whoAmI(), peer = newPeer(), box = await newBox();
    const s = S = { host, secret: key, song: host ? store.get().id : null, live: null, audio: null, wire: null, box, checks: 0 };
    s.live = createLive({ store, host, me, peer, pk: box.pub, on: (type, d) => { if (S === s) heard(type, d); }, send: (m) => s.wire?.send(m) });
    s.audio = createLiveAudio({ peer, song: () => store.get(), assets: app.engine.assets, session: !host, on: (type, d) => { if (S === s) sound(type, d); }, send: (m) => s.wire?.send(m) });
    if (host) s.audio.look(true);
    await connect(s);
    s.checks = setInterval(() => { s.live.check(); if (s.live.joined) s.audio.check(); }, 1500);
    return s;
  }
  async function connect(s) {
    const key = s.secret;
    s.wire = await openWire({
      base: base(), secret: key, peer: s.live.peer,
      onMessage: (m) => { if (!s.audio.receive(m)) s.live.receive(m); },
      onOpen: () => { if (s.secret !== key) return; s.live.connected(); if (S === s && state === 'away') set('on'); },
      onDown: () => { if (S === s && s.secret === key && state === 'on') set('away'); },
      onGone: (p) => { if (s.secret === key) { s.live.gone(p); s.audio.gone(p); } },
      onRefused: (code) => { if (S === s && s.secret === key) refused(code); },
      beat: () => { if (s.secret === key) s.live.flush(); },
    });
  }
  // The same session in another room, under another link
  async function move(s, key) {
    const old = s.wire;
    s.secret = key;
    if (s.host) kept.set({ secret: key, song: s.song }); else { secret = key; try { history.replaceState(null, '', `#live=${key}`); } catch { /* the old link stays in the address */ } }
    await old?.close();
    if (S === s) await connect(s);
  }
  function close({ quiet = false } = {}) {
    const s = S;
    S = null;
    if (!s) return;
    clearInterval(s.checks);
    s.audio.stop();
    if (!quiet) s.live.stop();
    s.wire?.close();
    if (s.host) kept.set(null);
    last = null;
  }

  /* ---------------------------------------------------------------- hosting */
  async function start({ name = null, resume = null } = {}) {
    if (S) return { ok: true, link: linkOf(S.secret) };
    if (share.listening) return { ok: false, error: 'This song came from a link. Make it yours first, then play in it together.' };
    if (name != null) share.name = name;
    const key = resume || newSecret();
    await open(true, key);
    kept.set({ secret: key, song: store.get().id });
    set('on');
    return { ok: true, link: linkOf(key) };
  }

  // Whoever is out still has the link, so the link has to change: each studio that stays gets the new one sealed for it
  // alone, and the old room is left empty.
  async function remove(id) {
    const s = S, who = others().find((p) => p.id === id);
    if (!s?.host || !who) return { ok: false, error: 'they’re not in the session' };
    const key = newSecret(), stay = s.live.expel(id);
    for (const { peer, pk } of stay) {
      const box = pk && await boxFor(pk, { secret: key }).catch(() => null);
      if (box) s.wire.send({ t: 'move', to: peer, box, peer: s.live.peer });
    }
    await move(s, key);
    ui.toast([byline(id, { app, name: who.name }), ' is out, and the old link no longer works. Their parts stay.'], { kind: 'ok', ms: 6000 });
    return { ok: true, link: linkOf(key) };
  }

  /* ---------------------------------------------------------------- joining */
  async function join({ name = null } = {}) {
    if (!secret) return { ok: false, error: 'There’s no live link here.' };
    if (S) close();
    if (name != null) share.name = name;
    app.engine?.start?.()?.catch?.(() => {});   // (the press that joins may be the page's first)
    set('joining');
    await open(false, secret);
    return { ok: true };
  }
  function invite(key) {
    secret = key;
    if (S || !key) return;
    set('invited');
  }
  function decline() { secret = null; clearHash(); set('off'); }
  const clearHash = () => { if (liveSecret(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ok */ } } };

  /* ---------------------------------------------------------------- what the session says */
  function heard(type, d) {
    if (type === 'song') {
      if (d.first) { S.song = d.id; share.enterLive({ id: d.id, host: d.host?.id || null }); }
      else ui.select({ track: null, clip: null, notes: [], insert: null, range: null });
      set('on');
    } else if (type === 'people') {
      const now = d.filter((p) => p.id !== S.live.me.id), was = S.were || [];
      for (const p of now) if (!was.some((x) => x.id === p.id) && (S.host || S.were)) ui.toast([byline(p.id, { app, name: p.name }), ' is in the song with you.'], { kind: 'ok' });
      for (const p of was) if (!now.some((x) => x.id === p.id)) ui.toast([byline(p.id, { app, name: p.name }), ' left. Their parts stay.'], {});
      S.were = now;
      S.audio.met();
      paint();
    } else if (type === 'edit') {
      last = d;
      if (d.ops.some((o) => o.type === 'device.define')) share.askAgain();
      say();
    } else if (type === 'lost') {
      ui.toast(`Someone changed that first, so “${d.labels[d.labels.length - 1] || 'your last change'}” didn’t go in.`, { ms: 5000 });
    } else if (type === 'refused') {
      ui.toast(['A change from ', byline(d.who.id, { app, name: d.who.name }), ` was turned away: ${d.why}.`], { kind: 'bad' });
    } else if (type === 'move') {
      const s = S;
      s.box.open(d.box).then((m) => { if (S === s && liveSecret(`#live=${m?.secret}`)) return move(s, m.secret); }).catch(() => { /* not for this studio */ });
    } else if (type === 'away') set('away');
    else if (type === 'end') {
      const wasIn = S.live.joined, host = others().find((p) => p.host)?.name || 'The host';
      close({ quiet: true });
      const why = { host: `${host} ended the session. The song’s still here: Make it yours keeps it.`, out: `${host} took you out of the session. The song’s still here: Make it yours keeps it.`, full: 'That session is full.', device: 'That song has a device under a name this studio ships, so it can’t be played live here.', song: 'The song didn’t come through whole. Open the link again.' }[d.why];
      ui.toast(why, { ms: 8000, kind: d.why === 'host' || d.why === 'out' ? 'ok' : 'bad' });
      secret = null; clearHash();
      if (wasIn) share.clearLive();
      set('off');
    }
  }
  // the strip's second line alone: a whole strip redrawn under every edit would take its keys from under the finger
  // pressing them
  function say() {
    const fine = document.querySelector('.lv-row .sh-b-fine'), words = comingWords() || (last && didWords());
    if (fine && words && state === 'on') fine.replaceChildren(...words); else paint();
  }
  const clipOf = (id) => { for (const t of store.get().tracks) for (const c of t.clips) if (c.asset === id) return c; return null; };
  function sound(type, { id = '' } = {}) {
    if (type === 'in') ui.emit('live:recording', { id });
    if (type === 'nobody') {
      const c = clipOf(id);
      if (c) ui.toast(['Nobody here has the audio for ', ...(c.by && c.by !== 'you' ? [byline(c.by, { app }), '’s recording'] : ['a recording']), c.name ? ` “${c.name}”` : '', ', so its clip is silent.'], { ms: 7000 });
      return;
    }
    say();
  }
  let complained = 0;
  function refused(code) {
    if (code === 413) { ui.toast('This song is too big to play live.', { kind: 'bad' }); return; }
    if (Date.now() - complained < 60000) return;
    complained = Date.now();
    ui.toast(code === 409 ? 'That session is full.' : 'The live service isn’t answering. Still trying.', { kind: 'bad' });
  }
  // another song opened over the session's: a host's ends it, a guest has left it
  store.on('change', (e) => {
    // (while it's joining, the song on screen is still this person's own: nothing in it is the session's)
    if (S?.audio && (S.live.joined || e.kind === 'load')) S.audio.look(e.kind !== 'remote' && e.kind !== 'load');
    // (what a guest was only holding goes when the song does: "Make it yours" loads it again and keeps it, this turn)
    if (e.kind === 'load') setTimeout(() => { if (!S && !share.listening) app.engine.assets.forget(); }, 0);
    if (e.kind !== 'load' || !S || !S.song || store.get().id === S.song) return;
    const host = S.host;
    close(); secret = null; clearHash();
    ui.toast(host ? 'Another song is open, so the live session ended.' : 'You left the live session.');
    set('off');
  });

  ui.on('share:fork', () => app.engine.assets.keep());

  /* ---------------------------------------------------------------- leaving */
  function stop() {
    if (!S) return { ok: false, error: 'no session' };
    const { host } = S, joined = S.live.joined;
    close(); secret = null;
    clearHash();
    set('off');
    if (host) ui.toast('The live session ended. The song stays as it is, every part signed.', { kind: 'ok' });
    else if (joined) return share.leave();
    return { ok: true };
  }
  function keep() {
    if (!S || S.host) return { ok: false, error: 'the song is already yours' };
    close(); secret = null;
    state = 'off';
    return share.fork();
  }

  /* ---------------------------------------------------------------- the sheet */
  async function copyLink(field) {
    const link = linkOf(S.secret);
    try { await navigator.clipboard.writeText(link); ui.toast('Link copied. Whoever opens it is in this song with you.', { kind: 'ok' }); return true; } catch { field?.focus(); field?.select(); return false; }
  }
  function sheet(anchor) {
    const body = h('div.sh-sheet.lv-sheet');
    const draw = () => {
      const on = !!S?.host;
      const nameIn = h('input.sh-name', { type: 'text', placeholder: 'Guest', value: share.name, maxLength: 40, 'aria-label': 'Your name', autocomplete: 'nickname', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } } });
      const field = h('input.sh-url', { type: 'text', readOnly: true, value: on ? linkOf(S.secret) : '', 'aria-label': 'The live link', onfocus: (e) => e.target.select() });
      const go = async () => {
        const r = await start({ name: nameIn.value });
        if (!r.ok) { ui.toast(r.error, { kind: 'bad' }); return; }
        const f = draw();
        copyLink(f);
      };
      const here = others();
      body.replaceChildren(
        h('div.sh-h', h('b', 'Play together live'), h('small', on ? (here.length ? [...names(here, app), here.length === 1 ? ' is here.' : ' are here.'] : 'Nobody’s here yet. Send the link.') : 'Whoever opens the link is in this song with you, agents and all.')),
        on ? h('div.sh-row', field, h('button.ew-btn.ew-btn-primary.ew-btn-small.lv-copy', { type: 'button', onclick: () => copyLink(field) }, icon('copy', { size: 13 }), 'Copy link'))
          : h('div.sh-row', h('label.sh-sign.lv-sign', h('span', 'Your name'), nameIn), h('button.ew-btn.ew-btn-primary.ew-btn-small.lv-start', { type: 'button', onclick: go }, 'Start and copy link')),
        ...(on ? here.map((p) => h('div.sh-row.lv-who', byline(p.id, { app, name: p.name }), h('button.ew-btn.ew-btn-small.lv-out', { type: 'button', title: 'The link changes too. Everyone else stays in.', onclick: () => { pop.close(); remove(p.id); } }, 'Remove'))) : []),
        h('small.sh-note', 'It lasts while this tab is open, and the song stays yours. Anyone with the link can change it, so send it to people you’d let at the desk. Undo takes back your own changes, not theirs.'),
        on ? h('button.ew-btn.ew-btn-small.lv-end', { type: 'button', onclick: () => { pop.close(); stop(); } }, 'End the session') : '');
      setTimeout(() => { try { (on ? field : nameIn).focus(); } catch { /* ok */ } }, 0);
      return field;
    };
    if (share.listening) { ui.toast(S ? 'You’re a guest in this session: it’s the host’s link to share.' : 'This song came from a link. Make it yours first, then play in it together.'); return null; }
    draw();
    const pop = popover(anchor, body, { align: 'end', className: 'sh-pop' });
    return pop;
  }

  /* ---------------------------------------------------------------- the strip's row (ui/share.js draws the banner) */
  // "Sam: add track Bass", "Claude for Sam: walking bassline"
  const didWords = () => [byline(last.by, { app }) || 'Overdub', ...(last.by !== last.who && last.by !== 'you' ? [' for ', byline(last.who, { app })] : []), `: ${last.label}`];
  // "Sam’s recording is on its way: 40%"
  function comingWords() {
    const c = S?.audio?.coming;
    if (!c) return null;
    const by = c.ids.length === 1 ? clipOf(c.ids[0])?.by : null, far = `on ${c.ids.length === 1 ? 'its' : 'their'} way: ${Math.floor(c.done * 100)}%`;
    return by && by !== 'you' ? [byline(by, { app }) || 'Overdub', `’s recording is ${far}`] : [c.ids.length === 1 ? `A recording is ${far}` : `${c.ids.length} recordings are ${far}`];
  }
  function row() {
    if (state === 'off') return null;
    const strip = (line, fine, acts) => h('div.sh-b-main.lv-row', h(`span.lv-dot.${state}`, { 'aria-hidden': 'true' }), h('div.sh-b-text', h('span.sh-b-line', line), fine ? h('small.sh-b-fine', fine) : null), h('div.sh-b-acts', acts));
    const btn = (cls, words, run, title) => h(`button.ew-btn.ew-btn-small${cls}`, { type: 'button', onclick: run, title: title || null }, words);
    if (state === 'invited') {
      const nameIn = h('input.sh-name.lv-name', { type: 'text', placeholder: 'Your name', value: share.name, maxLength: 40, 'aria-label': 'Your name', autocomplete: 'nickname', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); join({ name: nameIn.value }); } } });
      return strip('You’re invited to play in someone’s song, live.', 'You’ll both be editing it, and your parts are signed with your name. Your own song is kept.', [nameIn, btn('.ew-btn-primary.lv-join', 'Join', () => join({ name: nameIn.value })), btn('.lv-no', 'Not now', decline)]);
    }
    if (state === 'joining') return strip('Joining…', 'If this takes a while, the host’s studio may be closed. It’ll connect when they’re back.', [btn('.lv-leave', 'Cancel', () => { close(); decline(); })]);
    const here = others(), title = h('b.sh-title', store.get().title || 'Untitled');
    const did = comingWords() || (last ? didWords() : null);
    if (S?.host) {
      const line = state === 'away' ? 'Live: reconnecting…' : here.length ? ['Live: ', ...names(here, app), here.length === 1 ? ' is' : ' are', ' in ', title, ' with you'] : ['Live: nobody else is in ', title, ' yet'];
      return strip(line, did || (here.length ? 'You’re both editing the same song.' : 'Send the link. Whoever opens it is in the song with you.'), [btn('.lv-copy', 'Copy link', () => copyLink()), btn('.lv-end', 'End', stop, 'End the live session')]);
    }
    const line = state === 'away' ? ['The host’s studio has dropped out of ', title] : ['Live in ', title, ...(here.length ? [' with ', ...names(here, app)] : [])];
    return strip(line, state === 'away' ? 'Keep playing: what you change here goes in when they’re back.' : did || 'It’s the host’s song. Keep a copy to take it home; your own song is untouched.', [btn('.lv-keep', 'Keep a copy', keep, 'Leave the session with this song as yours'), btn('.lv-leave', 'Leave', stop, 'Back to your own song')]);
  }

  app.live = {
    get state() { return state; }, get on() { return !!S; }, get host() { return !!S?.host; }, get people() { return S?.live.people || []; },
    get link() { return S ? linkOf(S.secret) : null; }, get invited() { return state === 'invited' || state === 'joining'; }, get session() { return S?.live || null; }, get coming() { return S?.audio?.coming || null; },
    start, join, stop, remove, keep, sheet, row,
  };
  window.addEventListener('hashchange', () => { const k = liveSecret(location.hash); if (k && k !== S?.secret) invite(k); });
  window.addEventListener('pagehide', () => { if (S && !S.host) S.live.stop(); });
  const k = liveSecret(location.hash), was = kept.get();
  if (k) invite(k);
  else if (was?.secret && was.song === store.get().id && !share.listening) start({ resume: was.secret }).catch(() => kept.set(null));
  else if (was) kept.set(null);
}

const CSS = `
.lv-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--human); margin-left: 8px; }
.lv-dot.away, .lv-dot.joining { background: var(--text-3); }
.lv-dot.invited { background: none; box-shadow: inset 0 0 0 1.5px var(--human); }
.lv-row .by { font-weight: 700; font-size: inherit; }
.lv-name { width: 130px; flex: none; }
.lv-sign { flex: 1; min-width: 0; }
.lv-end { justify-self: start; }
.lv-who { justify-content: space-between; align-items: center; }
.lv-who .by { font-weight: 700; }
@media (max-width: 700px) {
  .ew-shell .lv-row { flex-wrap: wrap; }
  .ew-shell .lv-row .sh-b-line { white-space: normal; }
  .ew-shell .lv-row .lv-name { height: 40px; flex: 1; font-size: 16px; }
}
`;
