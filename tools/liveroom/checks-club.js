// The live room's checks: the guitar room, one visit end to end (docs/research/GUITAR-ROOM.md §2; its streams' modules,
// app/src/ui/liveroom/guitar/{start,stage,shop,drummer,takes,tape}.js, say what each owns), on the fast clock
// (tools/fast-clock.js: the page's own time, not the machine's). Run by tools/liveroom-test.js (ONLY=club). The seams the
// streams share are checks-guitar.js's; their plans, lines and layouts are test/unit/guitar-*.test.js's.
// Muted Chromium, one page, the browser a visitor's, a fake interface: input 1 quiet, input 2 a guitar, drop C's low C
// 13 cents flat, plucked every two seconds at −9 dBFS, then a riff round and round.
//   1. plugging in: Getting started comes up by itself; Enter opens the interface, the input that moves is picked, you
//      hear yourself; a footswitch the browser dropped is found and put right; the tuner reads the string and never
//      leaves you muted
//   2. the gear: a knob dragged, a digit's stomp with the knob focused, a pedal dragged, one step each on both guitars,
//      undone exactly; the shop: a try that's never kept, an amp carried, refused during a take, the rack saved and loaded
//   3. the drummer: the jam leaves nothing in the song; the swap at a bar line; the tempo; a step in the book
//   4. takes: counted in, reviewed, trimmed, tossed, kept, done again, the other side, the part line, Esc,
//      under a bar, a punch
//   5. the tape: the last minute picked on its bars, kept as a riff, placed as a part; the library finds it
//   6. Claude on the talkback: the field takes the typing, the question goes with the room, the reply is signed; and
//      leaving stops what the room started
import { openRoom, press, history } from './harness.js';
import { SR, session } from './fake.js';
import { string as pluck } from '../strings.js';
import { lightBand } from '../fast-clock.js';

export const name = 'club';
export const pages = true;

const BPM = 132;
const ignorable = (e) => /Failed to load resource|favicon|net::ERR|fonts\.g|status of 404/.test(e);

function fakeInterface() {
  const len = 12, n = SR * len, lo = new Float32Array(n);
  for (let k = 0; k < 6; k++) {
    const s = pluck(36, { sr: SR, dur: 1.9, cents: -13, at: 0.05 + k * 2, len, peak: -9, pickup: 0.1, hum: -70, noise: -80, seed: 3 + k });
    for (let i = 0; i < n; i++) lo[i] += s.buf[i];
  }
  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(lo[i]));
  for (let i = 0; i < n; i++) lo[i] *= 10 ** (-9 / 20) / pk;
  const riff = { bpm: BPM, beats: 4, chord: true, notes: [[0, 40, 0], [0.5, 40, 0], [1, 40, 0.5], [2, 43, 0], [2.5, 43, 0], [3, 45, 0.75]] };
  const play = session({ bpm: BPM, lead: 0, tail: 0, parts: [{ kind: 'riff', riff, bar: 1, passes: 8, seed: 7, jitter: 0.003, peak: -12 }] }).wav.channels[0];
  const m = Math.round((8 * 240 * SR) / BPM), two = new Float32Array(2 * n + 7 * m), one = new Float32Array(two.length);
  two.set(lo, 0); two.set(lo, n);
  for (let k = 0; k < 7; k++) two.set(play.subarray(0, m), 2 * n + k * m);
  for (let i = 0, s = 7; i < one.length; i++) { s = (s * 16807) % 2147483647; one[i] = (s / 2147483647 - 0.5) * 2e-4; }
  return { wav: { sr: SR, channels: [one, two] } };
}

// the fake input by an interface's name (Chromium calls it "Fake Default Audio Input", which reads as a microphone)
function scarlett() {
  const rename = (l) => (/fake default/i.test(l) ? 'Default - Scarlett Solo USB' : /fake audio input 1/i.test(l) ? 'Scarlett Solo USB' : l);
  try {
    const lab = Object.getOwnPropertyDescriptor(MediaStreamTrack.prototype, 'label');
    Object.defineProperty(MediaStreamTrack.prototype, 'label', { configurable: true, get() { const l = lab.get.call(this); return this.kind === 'audio' ? rename(l) : l; } });
    const en = MediaDevices.prototype.enumerateDevices;
    MediaDevices.prototype.enumerateDevices = async function () {
      return (await en.call(this)).map((d) => (d.kind !== 'audioinput' ? d : { deviceId: d.deviceId, groupId: d.groupId, kind: d.kind, label: rename(d.label), toJSON() { return { deviceId: d.deviceId, groupId: d.groupId, kind: d.kind, label: rename(d.label) }; } }));
    };
  } catch { /* the names as they are */ }
}

/* c8 ignore start: runs in the page */
const INSTALL = async () => {
  const o = window.overdub, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const { planGuitarRoom } = await import('/app/src/core/liveroom/guitar/setup.js');
  const { rigOf } = await import('/app/src/core/liveroom/guitar/rig.js');
  const { createDeck } = await import('/app/src/ui/liveroom/deck.js');
  // (files come in real time, however fast the page's goes: a device waits for its module as long as it takes)
  Object.assign((await import('/app/src/engine/strip.js')).BUILD, { ready: 120000 });
  const ck = (window.__ck = { said: [], takes: [], counts: [], monitor: [], sleep, rigOf: () => rigOf(o.store.get()) });
  o.liveRoom.on('say', (e) => ck.said.push(e.text));
  if (o.liveRoom.isOpen()) o.liveRoom.close();
  const pl = planGuitarRoom(o.store.get(), {});
  o.store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  await o.engine.start();
  await o.engine.ctx.audioWorklet.addModule('/app/src/input/cap-worklet.js');
  const deck = createDeck(o), { countIn, take } = deck;
  ck.deck = deck;
  deck.latency = 0;
  deck.countIn = (a = {}) => { ck.counts.push({ ...a }); return countIn(a); };
  deck.take = (a = {}) => { ck.takes.push(JSON.parse(JSON.stringify(a))); return take(a); };
  const via = o.input.audio.monitorVia.bind(o.input.audio);
  o.input.audio.monitorVia = (t) => { ck.monitor.push(typeof t === 'function' ? t() : t); return via(t); };
  ck.rolling = o.input.tape.state.rolling;
  o.liveRoom.open({ screen: 'guitar' });
  await o.engine.settled();
};
/* c8 ignore stop */

export async function run(T, ctx) {
  if (!ctx.pages) return;
  const s = await openRoom('/app/?room', { name: 'club', fake: fakeInterface(), webdriver: false, init: scarlett, clock: 'fast' });
  if (process.env.STATS) { const ok = T.ok, t0 = Date.now(); T = { ...T, ok: (c, m) => ok(c, `${((Date.now() - t0) / 1000).toFixed(1)} ${m}`) }; }
  const { page, E } = s;
  const settle = (ms = 80) => page.waitForTimeout(ms);
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms });
  const quietly = (p) => p.then(() => true, () => false);
  const steps = async () => (await history(page)).length;
  // (the song but its meta: the store stamps meta itself, and an undo isn't a change back in time)
  const song = () => E(() => { const { meta, ...p } = window.overdub.store.get(); void meta; return JSON.stringify(p); });
  const rig = () => E(() => { const r = window.__ck.rigOf(); return r && { same: r.same, tracks: r.tracks.length, amp: r.amp ? r.chain[r.amp.slot] : null, board: r.board.map((b) => b.device), on: r.slots.map((x) => x.on), at: r.board.map((x) => x.slot), stack: window.overdub.store.get().room.stack?.id || null }; });
  const center = (sel, i = 0) => E(({ sel, i }) => { const r = document.querySelectorAll(sel)[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; }, { sel, i });
  const drag = async (from, to, n = 8) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    for (let i = 1; i <= n; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n);
    await page.mouse.up();
    await settle(120);
  };
  // one step by you, on both guitars, undone exactly: '' or what was wrong
  const oneStep = async (what, act, ok) => {
    const n = await steps(), before = await song(), r0 = await rig();
    await act();
    await settle(120);
    const h = await history(page), r1 = await rig(), fine = ok(r0, r1);
    if (h.length > n) await E(() => window.overdub.store.undo());
    await settle();
    const back = (await song()) === before;
    return h.length === n + 1 && h.at(-1).by === 'you' && r1.same && r1.tracks === 2 && fine && back ? '' : `${what} (${h.length - n} steps by ${h.at(-1).by}, both the same ${r1.same}, did it ${fine}, undone ${back})`;
  };
  const said = (re) => E((re) => window.__ck.said.filter((x) => new RegExp(re).test(x)).at(-1) || '', re);
  try {
    /* ---- 1. plugging in */
    await E(INSTALL);
    const up = await quietly(waitFor(() => document.querySelector('.gr')?.__gr?.parts.start?.step() === 'plug', null, 5000));
    await press(page, 'Enter');
    await quietly(waitFor(() => { const a = window.overdub.input.audio.state; return a.open && a.monitoring && a.path?.state === 'ok' && String(a.channel) === '2'; }, null, 12000));
    const heardIn = await quietly(waitFor(() => /Right in the window/.test(document.querySelector('.gr-callout .gg-lv-say')?.textContent || ''), null, 9000));
    const plug = await E(() => { const a = window.overdub.input.audio; return { ch: a.state.channel, on: a.state.monitoring, by: a.state.monitorBy, through: a.monitorTrack()?.name, path: a.state.path?.state, real: a.state.realId, lamp: document.querySelector('.gr-r-mon')?.dataset.mon, rolling: window.overdub.input.tape.state.rolling }; });
    T.ok(up && plug.ch === '2' && heardIn && plug.on && plug.by === 'auto' && plug.through === 'Guitar L' && plug.path === 'ok' && plug.lamp === 'on' && plug.real && plug.real !== 'default' && plug.rolling,
      `Getting started comes up by itself; Enter plugs in: input ${plug.ch}, the one moving, in the window (${heardIn}), heard by itself through ${plug.through} (path ${plug.path}, lamp ${plug.lamp}), the tape rolling`);
    // a footswitch the browser dropped (Chrome 155 and 156 did it to a freshly built amp: the stomp scheduled and never
    // landing, the amp left dry beside its wet)
    const drop = await E(async () => {
      const o = window.overdub, path = o.input.path, sleep = window.__ck.sleep;
      const until = async (fn, ms) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn()) return true; await sleep(50); } return !!fn(); };
      const t = o.input.audio.monitorTrack(), h0 = o.store.history.length, x = t.inserts.find((i) => i.on !== false && /^amp\./.test(i.device)), gi = o.engine.instance(t.id, x.id), n = window.__ck.said.length;
      gi.setOn(false);
      await sleep(300);
      const AP = AudioParam.prototype, keep = { cancelScheduledValues: AP.cancelScheduledValues, setValueAtTime: AP.setValueAtTime, linearRampToValueAtTime: AP.linearRampToValueAtTime };
      for (const k of Object.keys(keep)) AP[k] = function () { return this; };
      try { gi.setOn(true); } finally { Object.assign(AP, keep); }
      const dropped = !gi.health().ok;
      let found = 'ok';
      await until(() => { path.check(); found = path.status().state; return found !== 'ok'; }, 8000);
      const fixed = await until(() => path.status().state === 'ok' && gi.health().ok, 9000);
      return { dropped, found, fixed, same: o.engine.instance(t.id, x.id) === gi, said: window.__ck.said.length - n, steps: o.store.history.length - h0 };
    });
    T.ok(drop.dropped && drop.found === 'stuck' && drop.fixed && drop.same && drop.steps === 0, `a footswitch the browser dropped: the path's check finds the amp ${drop.found} and puts it right (the same amp, the song unmoved)`);
    await press(page, 'Enter');
    await press(page, 'KeyU');
    await quietly(waitFor(() => /^C/.test(document.querySelector('.gr-r-tn-note')?.textContent || '') && /STRING 6/.test(document.querySelector('.gr-r-tn-str')?.textContent || ''), null, 9000));
    await settle(1500);
    const tune = await E(() => { const a = window.overdub.input.audio, q = (c) => document.querySelector(`.gr-r-tn-${c}`)?.textContent || ''; return { heard: a.state.monitoring && !a.state.monitorHolds.length, on: a.state.monitoring, note: q('note'), str: q('str'), cents: Number(q('cents').replace('−', '-').replace('¢', '')) }; });
    await press(page, 'KeyU');
    const never = await E(async () => {
      const o = window.overdub, a = o.input.audio, R = document.querySelector('.gr').__gr, st = R.parts.start, two = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const heard = () => a.state.monitoring && !a.state.monitorHolds.length, out = { off: heard() };
      st.tuner(true); await two(); out.muted = !heard();
      R.run('take'); await two(); out.take = heard() && !R.gr.tuner.on && st.tuner(true) === false; R.run('idle');
      st.tuner(true); await two(); R.press('gs:skip'); await two(); out.skip = heard() && !R.gr.tuner.on;
      a.monitor(false); st.tuner(true); await two(); st.tuner(false); out.stayOff = !a.state.monitoring; a.monitor(true);
      return out;
    });
    T.ok(/^C2?$/.test(tune.note) && tune.str === 'STRING 6' && Math.abs(tune.cents + 13) <= 3 && !tune.heard && tune.on, `U: the tuner reads ${tune.note}, ${tune.str}, ${tune.cents} cents (the fake: C2, 13 flat), you muted while it's on`);
    T.ok(never.off && never.muted && never.take && never.skip && never.stayOff, `it never leaves you muted: off, a take starting, Getting started skipped past it; and monitoring that was off stays off (${JSON.stringify(never)})`);
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === null && window.overdub.ui.state.liveRoom.gr.cam === 'stage');
    // (the camera's way back, until the board stands still)
    for (let was = 0, x = 1; x !== was;) { was = x; await settle(150); x = (await center('.gr-r-slot[data-device="pedal.mantisboost"]')).x; }

    /* ---- 2. the gear, the shop */
    const gain = await center('.gr-r-head .kn-dial'), sn = await center('.gr-r-slot[data-device="pedal.gate"]'), mb = await center('.gr-r-slot[data-device="pedal.mantisboost"]');
    const gear = [
      await oneStep('the head’s GAIN dragged', () => drag(gain, { x: gain.x, y: gain.y - 48 }), (a, b) => b.amp.params.gain > a.amp.params.gain),
      await oneStep('1 with a knob focused', async () => { await waitFor(() => document.querySelectorAll('.gr-r-head .kn-dial').length > 1); await E(() => document.querySelectorAll('.gr-r-head .kn-dial')[1].focus()); await press(page, 'Digit1'); }, (a, b) => b.on[a.at[0]] !== a.on[a.at[0]]),
      await oneStep('Snapper dragged past Mantis Boost', () => drag({ x: sn.x + sn.w * 0.3, y: sn.y - sn.h * 0.12 }, { x: mb.x + mb.w * 0.7, y: sn.y - sn.h * 0.12 }, 10), (a, b) => b.board.indexOf('pedal.gate') === b.board.indexOf('pedal.mantisboost') + 1),
    ].filter(Boolean);
    T.ok(!gear.length, `a knob dragged, a pedal stomped by its digit with the knob focused, a pedal dragged along the board: one step by you each, both guitars, undone exactly${gear.length ? `; wrong: ${gear.join('; ')}` : ''}`);
    await E(() => window.overdub.liveRoom.press('shop'));
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.world === 'shop');
    await settle(500);
    const n0 = await steps(), was = await rig();
    await page.hover('.gr .grs-amp[data-id="amp.metal"]');
    await settle(1000);
    const trying = await rig(), nTry = await steps();
    await page.mouse.move(1300, 880);
    await settle(200);
    const looked = await rig();
    await page.click('.gr .grs-amp[data-id="amp.metal"]');
    await settle(150);
    const got = await rig(), h1 = await history(page);
    const refused = await E(() => {
      const o = window.overdub, L = o.ui.state.liveRoom, R = document.querySelector('.gr').__gr, run = L.run, n = o.store.history.length;
      L.run = 'take';
      const r = R.parts.shop.carry({ link: { device: 'amp.clean' } }), t = R.parts.shop.tryOn('amp.clean');
      L.run = run;
      return !r.ok && !t && o.store.history.length === n;
    });
    T.ok(trying.amp.device === 'amp.metal' && trying.same && looked.amp.device === was.amp.device && nTry === n0 && got.amp.device === 'amp.metal' && got.same && h1.length === n0 + 1 && h1.at(-1).by === 'you' && refused,
      `the shop: an amp looked at is heard and never kept (back to ${looked.amp.device}, History as it was); a click carries it to both guitars, one step by you; nothing's carried or tried during a take`);
    const rack = await E(async () => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, db = await import('/app/src/ui/liveroom/rack-db.js'), { sameChain } = await import('/app/src/core/liveroom/stacks.js');
      const mine = window.__ck.rigOf().chain, kept = await db.save({ name: 'Shop check wall', chain: JSON.parse(JSON.stringify(mine)) }), n = o.store.history.length;
      const a = await R.parts.shop.load('house.metal.club'), club = window.__ck.rigOf(), ampOf = (r) => r.chain[r.amp.slot].device;
      const b = await R.parts.shop.load(kept.id), r = window.__ck.rigOf(), st = o.store.get().room.stack?.id, n2 = o.store.history.length;
      o.store.undo();
      const undone = [o.store.get().room.stack?.id, ampOf(window.__ck.rigOf())];
      return { ok: kept.ok && a.ok && b.ok && club.same && r.same, club: ampOf(club), back: sameChain(r.chain, mine) && st === kept.id, steps: n2 - n, undone };
    });
    T.ok(rack.ok && rack.club === 'amp.recto' && rack.back && rack.steps === 2 && rack.undone.join() === 'house.metal.club,amp.recto', `the rack: the club's stack and your saved one loaded onto both guitars, a step each, the undo taking the stack and its name back together (${rack.undone.join(', ')})`);
    await press(page, 'KeyS');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.world === 'stage');

    /* ---- 3. the drummer (from here the song on parts that render fast: the rest isn't about its sound) */
    await lightBand(page);
    await settle(300);
    const jam = () => E(() => { const o = window.overdub, R = document.querySelector('.gr').__gr, p = o.store.get(), t = p.tracks.find((x) => x.id === p.room.tracks.drums); return { run: R.run(), on: R.gr.jam.on, beat: R.gr.jam.beat, is: p.room.beat, tempo: p.tempo, playing: o.engine.playing, jams: t.clips.filter((c) => c.name === 'Jam').length, n: o.store.history.length }; });
    const d0 = await jam();
    // (a beat card with the focus doesn't take Space)
    await page.focus('.grd-card[data-pin="p3"]');
    await press(page, 'Space');
    await quietly(waitFor(() => window.overdub.engine.playing && window.overdub.engine.beat > 1, null, 15000));
    const d1 = await jam();
    await press(page, 'BracketRight');
    const d2 = await jam();
    const swapped = await quietly(waitFor(() => document.querySelector('.gr').__gr.gr.jam.beat === 'pin:p2', null, 8000));
    await press(page, 'Space');
    await settle(200);
    const d3 = await jam();
    T.ok(d1.run === 'jam' && d1.playing && d1.jams >= 2 && d1.n === d0.n && d1.is === d0.is && d2.is === 'pin:p2' && d2.n === d0.n + 1 && swapped && d3.run === 'idle' && !d3.playing && d3.jams === 0 && d3.n === d0.n + 1,
      `Space: the drummer jams, nothing of it in History; ] puts them on the next card from the next bar, one step; Space again stops them, every bar let go (${d1.jams} then ${d3.jams})`);
    await press(page, 'ArrowRight'); await press(page, 'ArrowRight'); await press(page, 'Shift+ArrowRight');
    const d4 = await jam();
    await press(page, 'Meta+KeyZ');
    const d5 = await jam();
    await press(page, 'KeyK');
    await settle(800);
    // (read with the button still down too: a step that takes the focus then can keep it, if the book redraws before the
    // room's own click handler gives it back)
    await page.hover('.grd-pin[data-pin="p1"] .grd-grid button[data-k="step:p1:kick:6"]');
    await page.mouse.down();
    const down = await E(() => document.activeElement?.closest?.('button')?.dataset.k || null);
    await page.mouse.up();
    await settle();
    const ed = await E(() => ({ hits: window.overdub.store.get().room.pins.find((x) => x.id === 'p1').hits?.length, n: window.overdub.store.history.length, focus: document.activeElement?.closest?.('button')?.dataset.k || null }));
    T.ok(down === null && ed.focus === null, `a step clicked with the mouse never takes the focus, so Enter after it is the room's (pressed: ${down || 'no button has it'}; after: ${ed.focus || 'no button has it'})`);
    await press(page, 'Meta+KeyZ');
    await press(page, 'Escape');
    await settle(700);
    // a page closed mid-jam saved the bars in then: they're gone when the room comes up
    const sweep = await E(async () => {
      const o = window.overdub, d = o.store.get().room.tracks.drums, jams = () => o.store.get().tracks.find((t) => t.id === d).clips.filter((c) => c.name === 'Jam').length;
      o.store.preview([{ type: 'clip.add', track: d, clip: { kind: 'notes', start: 64, length: 4, name: 'Jam', by: 'overdub', notes: [{ p: 36, t: 0, d: 0.25, v: 0.8, by: 'overdub' }] } }], { by: 'overdub' });
      const was = jams(), n = o.store.history.length;
      o.liveRoom.close(); await window.__ck.sleep(200);
      o.liveRoom.open({ screen: 'guitar' }); await window.__ck.sleep(400);
      return was === 1 && jams() === 0 && o.store.history.length === n;
    });
    T.ok(d4.tempo === 144 && d4.n === d3.n + 1 && d5.tempo === 132 && ed.hits === 9 && ed.n === d5.n + 1 && sweep, `→ → ⇧→ is ${d4.tempo} BPM in one step, ⌘Z back to ${d5.tempo}; a step clicked in the drummer's book is one step (${ed.hits} hits); a jam's bar left in the song is swept`);

    /* ---- 4. takes */
    await E(() => { const R = document.querySelector('.gr').__gr; if (R.gr.overlay === 'gs') R.press('gs:close'); R.drawer(true); });
    const READ = () => E(() => {
      const o = window.overdub, R = document.querySelector('.gr').__gr, p = o.store.get(), clips = (role) => (p.tracks.find((t) => t.id === p.room.tracks[role])?.clips || []).map((c) => ({ id: c.id, start: c.start, length: c.length, mute: !!c.mute }));
      return { run: o.ui.state.liveRoom.run, card: o.ui.state.liveRoom.card, overlay: R.gr.overlay, take: R.gr.take ? { ...R.gr.take } : null, sections: p.sections.slice().sort((a, b) => a.start - b.start).map((x) => ({ id: x.id, name: x.name, start: x.start, length: x.length })), L: clips('guitarL'), R: clips('guitarR'), cards: document.querySelectorAll('.grt-card').length, two: !!document.querySelector('.grt-tl')?.classList.contains('grt-two') };
    });
    const rolling = async (beats) => {
      await waitFor(() => window.overdub.ui.state.liveRoom.run === 'take' && window.__ck.deck.state.run === 'take');
      await waitFor((n) => window.overdub.engine.playing && window.overdub.engine.beat >= (window.__ck.takes.at(-1)?.from ?? 0) + n, beats);
    };
    const record = async (key, beats) => { await press(page, key); await rolling(beats); await press(page, 'Space'); await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review', null, 8000).catch(async (e) => { throw new Error(`no review after ${key}: ${JSON.stringify(await READ())}; ${(await E(() => window.__ck.said.slice(-3))).join(' / ')}; ${e.message.slice(0, 60)}`); }); await settle(150); };
    const h0 = await history(page), g = await E(() => window.overdub.store.get().room.tracks);
    await record('KeyR', 6.25);
    const a = await READ(), ha = await history(page), c0 = await E(() => ({ c: window.__ck.counts.at(-1), t: window.__ck.takes.at(-1) }));
    T.ok(c0.c.voice === 'sticks' && c0.c.from === 0 && c0.c.bars === 1 && c0.t.track === g.guitarL && a.take?.isNew && a.sections.length === 1 && a.sections[0].length % 4 === 0 && a.L.length === 1 && ha.length === h0.length + 1 && ha.at(-1).by === 'you' && ['section.add', 'clip.add'].every((x) => ha.at(-1).ops.includes(x)),
      `R counts in a bar of sticks and records on Guitar L; Space puts the review up on a new part of whole bars (${a.sections.map((x) => `${x.name} ${x.length / 4}`)}), the take and its part one step by you`);
    await E(() => document.querySelector('.grt-h.grt-out').focus());
    await press(page, 'ArrowLeft');
    const trim = await READ(), nt = await steps();
    await press(page, 'Backspace');
    await settle();
    const toss = await READ(), ht = await history(page);
    T.ok(trim.L[0].length < a.L[0].length && nt === ha.length && !toss.sections.length && !toss.L.length && toss.overlay !== 'review' && JSON.stringify(ht) === JSON.stringify(h0) && !(await E(() => window.overdub.store.canRedo())),
      `an arrow on the out handle trims it, joined to its step (${a.L[0].length} to ${trim.L[0].length} beats); Toss takes the take and its part out and leaves History as it was`);
    // Again in review, kept with Enter while the handle has the focus
    await record('KeyR', 6);
    await press(page, 'KeyR');
    await waitFor(() => ['count', 'take'].includes(window.overdub.ui.state.liveRoom.run));
    const again = await READ();
    await rolling(8.25);
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.gr.overlay === 'review');
    await E(() => document.querySelector('.grt-h.grt-out').focus());
    await press(page, 'Enter');
    await settle(200);
    const k = await READ(), hk = await history(page), sec = k.sections[0];
    await press(page, 'Space');
    await settle();
    T.ok(!again.L.length && !again.sections.length && k.overlay !== 'review' && k.cards === 1 && k.card === sec?.id && sec.length === 8 && hk.length === h0.length + 1, `R in review is Again, the take out first; Enter keeps the next one: one part of ${sec?.length / 4} bars on the line, one step in all`);
    // a second take on the part, and the other side
    await record('KeyR', sec.length + 1);
    const t2 = await READ(), tk = await E(() => window.__ck.takes.at(-1));
    await press(page, 'Enter');
    await press(page, 'Space');
    await settle();
    const now2 = (await READ()).L.filter((c) => !c.mute), hp = await steps();
    await press(page, 'ArrowUp');
    const now1 = (await READ()).L.filter((c) => !c.mute), hu = await history(page);
    T.ok(tk.from === sec.start && tk.tailFrom === sec.start + sec.length && t2.take?.take === 2 && t2.L.length === 2 && now2.length === 1 && now1.length === 1 && now1[0].id !== now2[0].id && hu.length === hp + 1 && hu.at(-1).by === 'you',
      `R on a part is its take 2, what rings past the part kept as its tail; ↑ plays take 1 instead ("${hu.at(-1).label}")`);
    await E(() => { window.__ck.monitor.length = 0; });
    await record('KeyD', sec.length);
    const sd = await READ(), pair = await said('^The other side is in');
    await press(page, 'Enter');
    await settle(200);
    const sk = await READ(), mon = await E(() => window.__ck.monitor.slice());
    await press(page, 'Space');
    await settle();
    T.ok(sd.take?.side === 'R' && sd.R.length === 1 && sd.two && /Keep it/.test(pair) && mon[0] === g.guitarR && mon.at(-1) === g.guitarL && sk.run === 'play', `D is the other side, on Guitar R, heard through it and back on Guitar L after; measured ("${pair}"); kept, both play`);
    // the part line
    const hn = await steps(), secs = async () => (await READ()).sections;
    await press(page, 'KeyN');
    const n1 = await READ();
    await press(page, 'Alt+ArrowLeft');
    const n2 = await secs(), nn = await steps();
    await press(page, 'Backspace');
    const n3 = await secs();
    await press(page, 'Meta+KeyZ');
    const n4 = await secs();
    T.ok(n1.sections.length === 2 && n1.card === n1.sections[1].id && n2[0].id === n1.card && nn === hn + 2 && n3.length === 1 && JSON.stringify(n4) === JSON.stringify(n2), `N adds a part, ⌥← moves it first, a step each; ⌫ deletes it and ⌘Z puts it back`);
    const he = await history(page);
    await press(page, 'KeyR');
    await rolling(5);
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    await settle(300);
    T.ok(JSON.stringify(await history(page)) === JSON.stringify(he) && (await READ()).overlay !== 'review', `Esc in a take tosses it: nothing in History ("${await said('.')}")`);
    // stopped with less than a bar played: not kept, and said
    await press(page, 'KeyR');
    await rolling(2);
    await press(page, 'Space');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    await settle(300);
    const under = await READ(), why = await said('.');
    T.ok(JSON.stringify(await history(page)) === JSON.stringify(he) && under.overlay !== 'review' && under.L.length === n1.L.length && /less than a bar/.test(why), `a take stopped inside its first bar isn't kept: nothing in History, no review, and the room says so ("${why}")`);
    // a punch ends itself and keeps only its bar, from 30 ms before the 1 (a pick just ahead of the beat isn't cut)
    const pun = await E(async (track) => {
      const o = window.overdub, st = o.store, { deck, sleep } = window.__ck, n = st.history.length;
      let got = null;
      const off = deck.on('take', (x) => { got = x; }), t = await deck.take({ track, punch: { from: 16, to: 20 } });
      for (const end = performance.now() + 20000; t.ok && performance.now() < end && !(got && !o.engine.playing);) await sleep(20);
      off();
      const c = got?.take && st.track(got.take.track)?.clips.find((x) => x.id === got.take.clip), a = c && st.get().assets[c.asset], spb = 60 / st.get().tempo;
      const out = { error: t.error || null, steps: st.history.length - n, by: st.history.at(-1).by, lead: c ? (16 - c.start) * spb * 1000 : null, end: c ? c.start + c.length : null, short: c ? ((c.offset || 0) + c.length * spb - a.duration) * 1000 : null };
      while (st.history.length > n) st.undo();
      return out;
    }, g.guitarL);
    T.ok(!pun.error && pun.lead > 25 && pun.lead < 35 && Math.abs(pun.end - 20) < 1e-3 && pun.short < 1 && pun.steps === 1 && pun.by === 'you',
      `a punch of bar 5 ends itself at beat ${pun.end}, its clip from ${pun.lead?.toFixed(1)} ms before the 1 and its recording as long, one step by you${pun.error ? ` (${pun.error})` : ''}`);

    /* ---- 5. the tape */
    await E(async () => { const o = window.overdub, db = await import('/app/src/ui/liveroom/riffs-db.js'); window.__ck.db = db; window.__ck.n = await db.count(); await o.engine.start(); o.engine.play(0); });
    await waitFor(() => window.overdub.engine.beat >= 13);
    const ht0 = await steps();
    await press(page, 'KeyG');
    await quietly(waitFor(() => !!window.overdub.ui.state.liveRoom.gr.tape?.sel, null, 8000));
    await settle(200);
    const sel = await E(() => { const o = window.overdub, gr = o.ui.state.liveRoom.gr, tp = o.input.tape, x = gr.tape.sel; return { overlay: gr.overlay, bars: x?.bars, lines: !!x && tp.snap(x.from) === x.from && tp.snap(x.to) === x.to }; });
    await press(page, 'Enter');
    await quietly(waitFor(() => document.querySelectorAll('.gr-ty-card').length > 0, null, 8000));
    await settle(200);
    const kept = await E(async () => { const o = window.overdub, { db } = window.__ck, row = (await db.list({ limit: 1 })).rows[0], r = row && (await db.get(row.id)), au = r && (await db.audio(r.id)); return { more: (await db.count()) - window.__ck.n, name: r?.name, bars: r?.bars, tempo: r?.tempo, here: r?.song === o.store.get().id, peak: au ? au.channels[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0) : 0, card: document.querySelector('.gr-ty-card .gr-ty-cn')?.textContent }; });
    const htk = await steps(), parts = (await secs()).length;
    await E(() => document.querySelector('.gr-ty-card').focus());
    await press(page, 'Enter');
    await settle(400);
    const placed = await secs(), hpl = await history(page);
    await press(page, 'Meta+KeyZ');
    T.ok(sel.overlay === 'tape' && sel.bars >= 1 && sel.lines && kept.more === 1 && kept.bars === sel.bars && kept.tempo === 132 && kept.here && kept.peak > 0.05 && kept.card === kept.name && htk === ht0,
      `G: the last minute, ${sel.bars} bars picked on their lines; Enter keeps them as ${kept.name}, in the library and first in the tray, the song as it was`);
    T.ok(placed.length === parts + 1 && hpl.length === htk + 1 && hpl.at(-1).by === 'you' && hpl.at(-1).ops.includes('clip.add') && (await secs()).length === parts, `Enter on its card puts it on the part line, one step by you, and ⌘Z takes it out`);
    await press(page, 'Shift+KeyL');
    await quietly(waitFor(() => document.querySelectorAll('.gr-lb-row').length > 0, null, 8000));
    await page.fill('.gr-lb-q', 'zzzz no such riff');
    await settle(500);
    const none = await E(() => document.querySelectorAll('.gr-lb-row').length);
    await page.fill('.gr-lb-q', kept.name || 'Riff');
    await settle(500);
    const some = await E(() => [...document.querySelectorAll('.gr-lb-row .gr-lb-nm')].map((x) => x.textContent));
    await E(() => document.activeElement?.blur());
    await press(page, 'Escape');
    T.ok(none === 0 && some[0] === kept.name, `⇧L, the library: a search finds ${some[0]}, and nothing for what isn't there`);

    /* ---- 6. Claude, and leaving */
    await E(() => { window.overdub.agent.useMock(true); const R = document.querySelector('.gr').__gr; if (R.gr.overlay) window.overdub.liveRoom.press('esc'); if (R.gr.drawer) R.drawer(false); });
    await press(page, 'Slash');
    await settle(300);
    await page.keyboard.type('hi r');
    const typed = await E(() => ({ v: document.querySelector('.gr-tk-field')?.value, run: window.overdub.ui.state.liveRoom.run }));
    const asked = await E(() => new Promise((res) => {
      const ag = window.overdub.agent, send = ag.send;
      ag.send = (q, o) => { ag.send = send; res({ q, context: o?.context || '' }); return send(q, o); };
      document.querySelector('.gr-tk-form').requestSubmit();
    }));
    await quietly(waitFor(() => !window.overdub.agent.busy, null, 20000));
    await settle(400);
    const by = await E(() => document.querySelector('.lr-tb-by .by')?.textContent || '');
    T.ok(typed.v === 'hi r' && typed.run === 'idle' && asked.q === 'hi r' && /guitar room/.test(asked.context) && /Tempo 132/.test(asked.context) && by === 'Claude', `/ takes the typing (R in it doesn't record), asks "${asked.q}" with the room as context, and the reply is signed ${by}`);
    const left = await E(async () => {
      const o = window.overdub, a = o.input.audio, R = document.querySelector('.gr').__gr;
      a.monitor(true); R.parts.start.tuner(true); await window.__ck.sleep(60);
      const muted = a.state.monitorHolds.length > 0;
      o.engine.stop(); o.liveRoom.close(); await window.__ck.sleep(200);
      return { muted, heard: a.state.monitoring && !a.state.monitorHolds.length, rolling: o.input.tape.state.rolling, bytes: o.input.tape.state.bytes };
    });
    T.ok(left.muted && left.heard && !left.rolling && left.bytes === 0, 'the room closed with the tuner on: you hear yourself again, and the tape it started is stopped and let go');
    const errs = s.errors.filter((e) => !ignorable(e));
    T.ok(!errs.length, `no console or page errors${errs.length ? `: ${errs.slice(0, 3).join(' | ').slice(0, 400)}` : ''}`);
    if (process.env.STATS) T.note(JSON.stringify(await page.stats()));
  } finally { await s.close(); }
}
