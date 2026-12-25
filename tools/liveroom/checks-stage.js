// The live room's checks: the stage, end to end (docs/research/LIVE-ROOM-MODE.md §2.3, §3, §7.5, §11.6), on the fast
// clock (tools/fast-clock.js: the page's own time, not the machine's). Run by tools/liveroom-test.js (ONLY=stage).
//
// (The press counts, the offered move, the stop rule, the plans and their undo: test/unit/liveroom-presses.test.js and
// liveroom-session.test.js. The read, the band and the pair on given samples: liveroom-read.test.js and -band.test.js.)
// Muted Chromium, one page, the metal club on the real room, a fake guitar at 132 whose every bar is the same riff a
// little differently played: each count is asked for on the file's bar line (the deck's countIn `at`), so a take has the
// riff on its beats and a take put down off the beat is measured against the file.
//   1. the room over the studio: its keys held, the input's lamp, a click left on in the control room held off
//   2. the rig: ] swaps both guitars' whole chain without a click, the input plays through Guitar L; the path's check
//      finds a cut amp and rebuilds it, a device that came late replaces its stand-in, and the song never moves
//   3. the session: Space counts in, the take lands on its line and in time, the band learns it, undo and redo take the
//      pair; the other side; the next part off a pedal; Again with an agent's edit between; ↑ ↓; Esc and ⇧R; the takes
//      let go or cancelled under the count; laid out, heard, finished, sent
//   4. through the glass: what changed is read back with its author, a preview released, the studio's keys and click back
import { openRoom, history, press } from './harness.js';
import { session, SR } from './fake.js';
import { lightBand } from '../fast-clock.js';
import { guitarChain, PLACES } from '../../app/src/core/liveroom/places.js';
import { sameChain } from '../../app/src/core/stacks.js';
import '../../app/src/devices/builtin/index.js';

export const name = 'stage';
export const pages = true;

const fmtMs = (s) => `${(s * 1000).toFixed(2)} ms`;
const json = (x) => JSON.stringify(x);
const ignorable = (e) => /Failed to load resource|favicon|net::ERR|fonts\.g|status of 404|test\.slow/.test(e);
const BPM = 132, BAR = 240 / BPM, LEAD = 0.5;
const RIFF = { bpm: BPM, beats: 4, chord: true, notes: [[0, 36, 0], [0.5, 36, 0], [1, 36, 0], [1.5, 39, 0.5], [2, 36, 0], [2.5, 36, 0], [3, 41, 0.75]] };
// eight bars played, then the same eight round and round for two minutes
function guitar() {
  const one = session({ bpm: BPM, lead: 0, tail: 0, parts: [{ kind: 'riff', riff: RIFF, bar: 1, passes: 8, seed: 11, jitter: 0.003 }] });
  const x = one.wav.channels[0], n = Math.round(8 * BAR * SR), out = new Float32Array(Math.round(LEAD * SR) + 9 * n);
  for (let k = 0; k < 9; k++) out.set(x.subarray(0, n), Math.round(LEAD * SR) + k * n);
  return { wav: { sr: SR, channels: [out] }, x, chugs: one.timeline.parts[0].notes.filter((q) => q.d < 0.25).map((q) => q.t) };
}

/* c8 ignore start: runs in the page */
const INSTALL = async ({ BAR, LEAD }) => {
  const o = window.overdub, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const { planPlace } = await import('/app/src/core/liveroom/plans.js');
  const { createDeck } = await import('/app/src/ui/liveroom/deck.js');
  const { stageState } = await import('/app/src/ui/liveroom/stage.js');
  const lr = (window.__lr = { sleep, stageState, said: [], counts: [], takes: [], stops: [], clicks: [], t0: null });
  lr.until = async (fn, ms = 20000) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn()) return true; await sleep(20); } return !!fn(); };
  o.liveRoom.on('say', (e) => lr.said.push(e.text));
  // (files come in real time, however fast the page's goes: a device waits for its module as long as it takes)
  Object.assign((await import('/app/src/engine/strip.js')).BUILD, { ready: 120000 });
  const pl = planPlace(o.store.get(), { place: 'metal' });
  o.store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  await o.engine.start();
  // (the workers the page starts, by their file)
  const W = window.Worker; lr.workers = [];
  window.Worker = class extends W { constructor(u, ...a) { super(u, ...a); lr.workers.push(String(u)); } };
  // (the input's processor is here before the input opens, or the file's start would go by unheard)
  await o.engine.ctx.audioWorklet.addModule('/app/src/input/cap-worklet.js');
  // where the file started, on the audio clock: its first note, less the lead
  const off = o.input.audio.listen((b) => { const i = b.d[0].findIndex((v) => Math.abs(v) > 0.02); if (i >= 0) { lr.t0 = (b.f + i) / o.engine.ctx.sampleRate - LEAD; off(); } });
  await o.input.audio.open({ channel: '1', capture: true, monitor: true });
  const deck = (lr.deck = createDeck(o));
  deck.latency = 0;
  const { countIn, take, stop } = deck;
  deck.countIn = (a = {}) => {
    // the next of the file's bar lines the count can still make, less the engine's delay compensation
    const c = o.engine.ctx, pdc = o.engine.latency?.total || 0, lead = (a.bars ?? 1) * BAR + pdc;
    const k = Math.ceil((c.currentTime + 0.4 + lead - lr.t0 - LEAD) / BAR), one = lr.t0 + LEAD + k * BAR;
    lr.counts.push({ ...a, at: one - lead, one, pdc });
    return countIn({ ...a, at: one - lead });
  };
  deck.take = (a = {}) => { lr.takes.push(JSON.parse(JSON.stringify(a))); return take(a); };
  deck.stop = (a = {}) => { lr.stops.push({ at: a.at, keep: a.keep }); return stop(a); };
  // the speakers' feed and the master, block by block with their frames
  lr.tap = (node) => {
    const cap = new AudioWorkletNode(o.engine.ctx, 'ew-cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { channels: 1 } }), got = [];
    cap.port.onmessage = (e) => { if (e.data?.d) got.push([e.data.d[0], e.data.f]); };
    node.connect(cap);
    return { got, off() { node.disconnect(cap); cap.port.postMessage('off'); } };
  };
  o.liveRoom.close();
  o.transport.click.set({ on: true, whileRecording: false });
  lr.clickWas = { ...o.engine.click };
  o.engine.on('transport', (e) => { if (e.why === 'play' || e.why === 'stop') lr.clicks.push({ why: e.why, on: !!o.engine.click.on, open: o.liveRoom.isOpen() }); });
  o.liveRoom.open({ screen: 'stage' });
  await o.engine.settled();
};
const READ = () => {
  const o = window.overdub, L = o.ui.state.liveRoom, p = o.store.get(), st = document.querySelector('.lr-stage'), b = st?.querySelector('.lr-primary');
  return {
    run: L.run, primary: b?.hidden ? null : b?.querySelector('.lr-pl')?.textContent || null, line: document.querySelector('.lr-tb-line')?.textContent || '', by: document.querySelector('.lr-tb-by .by')?.textContent || null,
    tempo: p.tempo, playing: o.engine.playing, sections: p.sections.slice().sort((a, b) => a.start - b.start).map((s) => [s.name, s.start, s.length]),
    count: window.__lr.counts.at(-1), take: window.__lr.takes.at(-1), stop: window.__lr.stops.at(-1), said: window.__lr.said.slice(), state: window.__lr.stageState(),
  };
};
/* c8 ignore stop */

export async function run(T, ctx) {
  if (!ctx.pages) return;
  const fake = guitar();
  const s = await openRoom('/app/?room', { fake, name: 'stage', clock: 'fast' });
  const { page, E } = s;
  if (process.env.STATS) { const ok = T.ok, t0 = Date.now(); T = { ...T, ok: (c, m) => ok(c, `${((Date.now() - t0) / 1000).toFixed(1)} ${m}`) }; }
  const settle = (ms = 60) => page.waitForTimeout(ms);
  const waitFor = (fn, arg, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms });
  const toBeat = (b) => waitFor((b) => window.overdub.engine.playing && window.overdub.engine.beat >= b, b);
  const key = async (k) => { await press(page, k); await settle(); };
  const learned = (sec) => waitFor((sec) => window.overdub.store.history.at(-1)?.reason === `room:learn:${sec}` && window.overdub.ui.state.liveRoom.run === 'idle', sec);
  const labelled = (label) => waitFor((l) => window.overdub.store.history.some((x) => x.label === l), label).catch(async (e) => { throw new Error(`no step "${label}": History ${(await history(page)).map((x) => x.label).join(', ')}; said ${(await E(READ)).said.slice(-4).join(' / ')}; ${e.message}`); });
  const pedal = () => E(() => { for (const sustain of [true, false]) window.overdub.input.emit('expr', { src: 'midi', sustain }); });
  const has = (r, re) => r.said.find((x) => re.test(x)) || null;
  const steps = async () => (await history(page)).length;
  const track = (n) => E((n) => window.overdub.store.get().tracks.find((t) => t.name === n)?.id, n);
  try {
    /* ---- 1. the room over the studio */
    await E(INSTALL, { BAR, LEAD });
    await settle(400);
    let r = await E(READ);
    const [gL, gR] = [await track('Guitar L'), await track('Guitar R')];
    const left0 = await E(() => window.overdub.ui.isOpen('left'));
    await press(page, 'KeyB');
    const under = await E(() => ({ left: window.overdub.ui.isOpen('left'), covered: window.overdub.ui.covered, inert: [...document.body.children].filter((c) => !c.matches('.lr, .ew-toasts')).every((c) => c.inert), through: window.overdub.input.audio.monitorTrack()?.name }));
    T.ok(r.primary === 'Count me in' && under.left === left0 && under.covered === 'liveroom' && under.inert && under.through === 'Guitar L',
      `the stage over the studio: ${r.primary}; the studio inert, its B held; the guitar plays through ${under.through}`);

    /* ---- 2. the rig */
    const rig = await E(async () => {
      const o = window.overdub, lr = window.__lr, c = o.engine.ctx, id = o.store.get().tracks.find((t) => t.name === 'Guitar L').id;
      // a steady tone in the guitar's place, the master heard: a click is a jump in its third difference
      o.input.audio.monitor(false);
      const osc = c.createOscillator(), g = c.createGain(); osc.frequency.value = 100; g.gain.value = 0.25; osc.connect(g); g.connect(o.engine.inputNode(id)); osc.start();
      const kink = (tap) => { const x = tap.got.flatMap(([d]) => [...d]); let m = 0; for (let i = 3; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3])); return m; };
      const hear = async (fn) => { const tap = lr.tap(o.engine.masterTap); await fn(); const m = kink(tap); tap.off(); return m; };
      const out = [], tr = (n) => o.store.get().tracks.find((t) => t.name === n);
      const jam = () => { const j = o.jam, x = j.rigs.RIGS.find((r) => r.chain.some((l) => /^amp\./.test(l.device))); j.setTone(x.id, { track: id, toast: false }); };
      for (const [what, act] of [[']', () => o.liveRoom.press('rig:next')], ['a Jam tone', jam], ['] back', () => o.liveRoom.press('rig:next')]]) {
        await lr.sleep(700);
        const before = await hear(() => lr.sleep(300)), n = o.store.history.length;
        const swap = await hear(async () => { act(); await o.engine.settled(); await lr.sleep(200); });
        await lr.sleep(200);
        const after = await hear(() => lr.sleep(300));
        const chain = (t) => t.inserts.map((x) => ({ device: x.device, params: { ...x.params }, on: x.on !== false }));
        out.push({ what, step: Math.max(0, swap - Math.max(before, after)) / 2, tone: before, rig: o.store.get().room.rig, L: chain(tr('Guitar L')), R: chain(tr('Guitar R')), n: o.store.history.length - n, by: o.store.history.at(-1).by, live: tr('Guitar L').inserts.every((x) => { const i = o.engine.instance(id, x.id); return i && !i.fallback; }) });
      }
      osc.stop(); g.disconnect();
      return { out, tuning: o.store.get().room.tuning };
    });
    const ends = [rig.out[0], rig.out[2]], order = PLACES.metal.rigs;
    T.ok(ends.every((x) => order.includes(x.rig) && sameChain(x.L, guitarChain(x.rig, 'L', rig.tuning)) && sameChain(x.R, guitarChain(x.rig, 'R', rig.tuning)) && x.n === 1 && x.by === 'you') && ends[0].rig === order[1] && rig.out.every((x) => x.live),
      `] is the club's next setting (${ends.map((x) => x.rig).join(', ')}), its whole chain on both guitars, one step by you, every device built and playing${rig.out.every((x) => x.live) ? '' : `; not live after ${rig.out.filter((x) => !x.live).map((x) => x.what).join(', ')}`}`);
    if (process.env.STATS) T.note(json(rig.out.map((x) => ({ ...x, L: x.L.map((d) => d.device), R: x.R.map((d) => d.device), okL: sameChain(x.L, guitarChain(x.rig, 'L', rig.tuning)), okR: sameChain(x.R, guitarChain(x.rig, 'R', rig.tuning)) }))));
    T.ok(rig.out.every((x) => x.tone > 1e-6 && x.step < 0.002), `no swap clicks under a steady tone: the sharpest puts in a step of ${Math.max(...rig.out.map((x) => x.step)).toFixed(5)} (under 0.002; ${rig.out.map((x) => x.what).join(', ')})`);

    const fix = await E(async () => {
      const o = window.overdub, lr = window.__lr, S = await import('/app/src/engine/strip.js'), Reg = await import('/app/src/devices/registry.js'), was = { ...S.BUILD }, path = o.input.path;
      const L = () => o.store.get().tracks.find((t) => t.name === 'Guitar L'), amp = () => L().inserts.find((x) => /^amp\.|^core\.stack$/.test(x.device)), h0 = o.store.history.length, out = {};
      o.input.audio.monitor(true);
      await lr.sleep(1200);
      const state = () => { path.check(); return path.status().state; };
      out.before = state();
      const inst = o.engine.instance(L().id, amp().id), n = lr.said.length;
      inst.output.disconnect();
      out.found = await lr.until(() => state() !== 'ok', 9000);
      out.fixed = await lr.until(() => path.status().state === 'ok', 12000);
      out.renewed = o.engine.instance(L().id, amp().id) !== inst;
      out.steps = o.store.history.length - h0;
      // a device whose module takes 800 ms with 300 to come in
      Reg.defineDevice({ id: 'test.slow', name: 'Slow', kind: 'effect', params: [{ key: 'db', min: -24, max: 0, def: 0 }], worklets: { 'rig-slow': '/rig-slow-worklet.js' }, build(c) { const g = c.createGain(); return { input: g, output: g, set() {} }; } });
      const aw = o.engine.ctx.audioWorklet, add = aw.addModule.bind(aw);
      aw.addModule = (u, x) => (/rig-slow/.test(String(u)) ? lr.sleep(800) : add(u, x));
      Object.assign(S.BUILD, { ready: 300, retry: 600 });
      const G = o.store.get().tracks.find((t) => t.name === 'Guitar R').id, id = o.store.dispatch({ type: 'insert.add', track: G, insert: { device: 'test.slow' } }, { by: 'you' }).created.insert;
      await o.engine.settled();
      out.standIn = o.engine.instance(G, id)?.fallback === true;
      out.later = await lr.until(() => { const i = o.engine.instance(G, id); return i && !i.fallback; }, 5000);
      Object.assign(S.BUILD, was); aw.addModule = add;
      while (o.store.history.length > 1) o.store.undo();
      await o.engine.settled();
      return { ...out, said: lr.said.length - n };
    });
    T.ok(fix.before === 'ok' && fix.found && fix.fixed && fix.renewed && fix.steps === 0, `the amp's output cut behind the engine's back: the path's check finds it, rebuilds the chain (ok again: ${fix.fixed}), and the song never moved`);
    T.ok(fix.standIn && fix.later, 'a device that isn’t ready in time plays its stand-in, then is built on its own');
    if (process.env.STATS) T.note(json(fix));

    /* ---- 3. the session */
    // the count (heard at the speakers' feed), and a take stopped half a beat into bar 3: two bars
    await E(() => { window.overdub.input.audio.monitor(false); window.__lr.tapM = window.__lr.tap(window.overdub.engine._monitor); });
    await key('Space');
    r = await E(READ);
    await toBeat(0.3);
    const sticks = await E(() => {
      const lr = window.__lr, k = window.overdub.engine.lastCount, sr = window.overdub.engine.ctx.sampleRate;
      lr.tapM.off();
      return { pdc: window.overdub.engine.latency?.total || 0, voice: k.voice, beats: k.beats, spb: k.spb, startT: k.startT, err: Array.from({ length: k.beats }, (_, i) => { const at = (k.startT + i * k.spb + (window.overdub.engine.latency?.total || 0)) * sr; for (const [d, f] of lr.tapM.got) for (let j = 0; j < d.length; j++) if (f + j >= at - 0.03 * sr && Math.abs(d[j]) > 0.02) return Math.round(f + j - at); return null; }) };
    });
    T.ok(r.run !== 'idle' && r.primary === 'That’s a take' && r.count.from === 0 && r.count.bars === 1 && r.take.track === gL && sticks.voice === 'sticks' && sticks.beats === 4 && Math.abs(sticks.startT - r.count.at) < 1e-4 && sticks.err.every((e) => e != null && Math.abs(e) <= 128),
      `Space counts in (asked for ${fmtMs(sticks.startT - r.count.at)} off): a bar of sticks from when it was asked for, each heard on its beat (${sticks.err.join(', ')} samples off, 128 or under), the take on Guitar L`);
    await toBeat(8.45);
    await press(page, 'Space');
    await labelled('Verse take 1');
    const verse = (await history(page)).find((x) => x.label === 'Verse take 1'), vsec = verse.reason.slice('room:take:'.length);
    await learned(vsec);
    r = await E(READ);
    let h = await history(page);
    // the take against the file: its samples from its 1 on are the riff's from a bar line, to the sample
    const landed = await E(async (gL) => {
      const o = window.overdub, c = o.store.track(gL).clips[0], b = await o.engine.assets.get(c.asset), off = Math.round((c.offset || 0) * b.sampleRate);
      return { start: c.start, length: c.length, x: [...b.getChannelData(0).subarray(off, off + b.sampleRate)], count: window.__lr.counts.at(-1), t0: window.__lr.t0 };
    }, gL);
    const heard0 = Math.round((sticks.pdc - landed.count.pdc) * SR); // (the engine's delay as it was by the 1, not as it was asked)
    const barN = Math.round((landed.count.one - landed.t0 - LEAD) / BAR) % 8, want = fake.wav.channels[0].subarray(Math.round((LEAD + barN * BAR) * SR) + heard0);
    let late = null;
    for (let d = 0; d <= 4800 && late == null; d++) for (const q of [d, -d]) { let k = 0; while (k < 400 && Math.abs((landed.x[k + 4800 + q] ?? 9) - want[k + 4800]) < 2e-4) k++; if (k === 400) { late = q; break; } }
    T.ok(landed.start === 0 && landed.length === 12 && late != null && Math.abs(late) <= 0.0005 * SR, `the take is on the beat you played it: bar 1's riff ${late == null ? 'not found within 100 ms' : `${late} samples off its line`} (24 or under), two bars and a bar of ring`);
    T.ok(r.stop.at === 'bar' && json(r.sections) === json([['Verse', 0, 8], ['End', 8, 4]]) && verse.by === 'you' && ['asset.add', 'clip.add', 'section.add'].every((x) => verse.ops.includes(x)) && h.at(-1).by === 'overdub' && r.primary === 'The other side',
      `half a beat into bar 3 ends on bar 3's line: the take, its part and the End one step by you, the band's learning the house's; then ${r.primary}`);
    const band = await E(() => { const p = window.overdub.store.get(), d = p.tracks.find((t) => t.name === 'Drums'); return { kicks: d.clips.filter((c) => !c.mute && c.start < 8).flatMap((c) => c.notes.filter((n) => n.p === 35 || n.p === 36).map((n) => ((c.start + n.t) * 60) / p.tempo)), worker: window.__lr.workers.some((u) => /read-worker\.js/.test(u)) }; });
    const chugs = fake.chugs.map((t) => ((t - barN * BAR) % (8 * BAR) + 8 * BAR) % (8 * BAR)).filter((t) => t < 2 * BAR - 0.05);
    const near = chugs.map((c) => Math.min(...band.kicks.map((k) => Math.abs(k - c))) * 1000).filter((x) => x < 60);
    T.ok(near.length >= chugs.length * 0.8 && Math.max(...near) <= 15 && band.worker, `the kick is on the chugs: ${near.length} of ${chugs.length}, the furthest ${Math.max(...near).toFixed(1)} ms off (15 or under), read in a worker`);
    const n0 = h.length;
    await key('Meta+KeyZ');
    const un = await E(READ), hu = await steps();
    await key('Meta+Shift+KeyZ');
    h = await history(page);
    T.ok(hu === n0 - 2 && !un.sections.length && /^Undone: verse take 1/.test(un.line) && h.length === n0 && h.at(-1).reason === `room:learn:${vsec}` && h.at(-2).label === 'Verse take 1', `⌘Z takes the take and the learning back in one press ("${un.line}"), ⇧⌘Z puts both back`);

    // (the rest is about takes, plans and History, not the rig's sound: the same song on parts that render fast)
    await lightBand(page);
    await settle(200);

    // the other side: a page-turner's PageDown
    await press(page, 'PageDown');
    await labelled('Verse, the other side');
    await waitFor(() => window.__lr.stageState()?.wide);
    r = await E(READ);
    const side = (await history(page)).find((x) => x.label === 'Verse, the other side'), sideSaid = has(r, /^Right side is in on the verse/);
    T.ok(r.take.track === gR && json(r.take.punch) === json({ from: 0, to: 8 }) && side.by === 'you' && side.ops.includes('auto.write') && /Within \d/.test(sideSaid || '') && r.run === 'play',
      `PageDown, the offered move: the other side on Guitar R over bars 1-2, ending itself, wide, measured against the left ("${sideSaid}"), and played back`);

    // a sustain pedal is Space: the next part, the verse its pre-roll
    await pedal();
    await settle();
    r = await E(READ);
    T.ok(r.count.from === 8 && r.count.voice === 'none' && r.take.track === gL && r.take.from === 8, `a pedal press is the next part: counted in by the band's own ${r.count.bars} bars, from beat ${r.take.from}`);
    await toBeat(20.4);
    await pedal();
    await labelled('Chorus take 1');
    const csec = (await history(page)).find((x) => x.label === 'Chorus take 1').reason.slice('room:take:'.length);
    await learned(csec);
    T.ok(json((await E(READ)).sections) === json([['Verse', 0, 8], ['Chorus', 8, 12], ['End', 20, 4]]), 'and again ends it: the chorus after the verse, the End after that');
    // (three bars: a first take over two bars is called take 2 after a part that rang a bar into it: core/liveroom/plans.js)

    // Again, an agent's edit landing before the band's learning; ↑ ↓
    await E(() => { const o = window.overdub, off = window.__lr.deck.on('take', () => { off(); o.store.dispatch({ type: 'track.set', track: o.store.get().tracks.find((t) => t.name === 'Bass').id, patch: { gain: -9 } }, { by: 'mcp:test', label: 'bass down' }); }); });
    await press(page, 'KeyR');
    await labelled('Chorus take 2');
    await learned(csec);
    await key('Meta+KeyZ');
    h = await history(page);
    r = await E(READ);
    const plays = () => E((gL) => window.overdub.store.track(gL).clips.filter((c) => !c.mute && c.start < 18 && c.start + c.length > 13).map((c) => c.id).join(), gL);
    const two = await plays();
    await key('ArrowUp');
    const one = await plays();
    await key('ArrowDown');
    T.ok(h.at(-1).by === 'mcp:test' && h.at(-2).label === 'Chorus take 2' && /^Undone: what the band learned/.test(r.line), `R again, an agent's edit between: ⌘Z takes back the learning alone ("${r.line}")`);
    T.ok(two && one && one !== two && !one.includes(',') && (await plays()) === two, `↑ plays the first take of the chorus, ↓ the second (${two} → ${one} and back)`);

    // the count cancelled, the transport stopped under it, then Esc in a pass and ⇧R
    const n2 = await steps();
    await press(page, 'KeyR');
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    await press(page, 'KeyR');
    await E(async () => { await window.__lr.sleep(200); window.overdub.engine.stop(); });
    const idle = await waitFor(() => window.__lr.deck.state.run === 'idle' && window.overdub.input.recorder.state === 'idle', null, 6000).then(() => true, () => false);
    // (the room itself still says it's taking until the next press: Esc, here)
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    await press(page, 'KeyR');
    await toBeat(14);
    await press(page, 'Escape');
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    const n3 = await steps();
    r = await E(READ);
    await press(page, 'Shift+KeyR');
    await waitFor((n) => window.overdub.store.history.length > n && window.overdub.ui.state.liveRoom.run !== 'take', n3);
    await learned(csec);
    h = await history(page);
    T.ok(idle && n3 === n2 && r.stop.keep === 'capture' && has(r, /^Not that one/) && /^Chorus take \d/.test(h[n3]?.label) && h[n3].by === 'you', `a count cancelled and a transport stopped under one leave the deck ready; Esc in a pass leaves History alone, and ⇧R puts it in after all`);

    // (that one stopped in bar 2: back to the whole take)
    await key('Meta+KeyZ');

    // the chorus's other side, then laid out, heard, finished
    for (let i = 0; i < 4 && (await E(READ)).primary !== 'The other side'; i++) await settle(300);
    await press(page, 'Space');
    await labelled('Chorus, the other side');
    await waitFor(() => window.__lr.stageState()?.wide);
    await E(() => window.overdub.engine.seek(window.__lr.stageState().wide.to - 1));
    await waitFor(() => !window.__lr.stageState()?.wide && window.overdub.ui.state.liveRoom.run === 'idle');
    await settle(150);
    const offered = (await E(READ)).primary, secs = () => E(() => JSON.stringify(window.overdub.store.get().sections)), pre = await secs();
    await key('Space');
    r = await E(READ);
    const laid = (await history(page)).at(-1), form = await secs();
    await key('Meta+KeyZ');
    const back = await secs();
    await key('Meta+Shift+KeyZ');
    T.ok(offered === 'Lay it out' && laid.by === 'overdub' && r.sections.map((x) => x[0]).join(', ') === 'Intro, Verse, Chorus, Verse 2, Chorus 2, Breakdown, Chorus 3, End' && back === pre && (await secs()) === form && r.primary === 'Hear it all',
      `${offered}: the whole form, one step by the house, ⌘Z and back exactly; then ${r.primary}`);
    // the card's menu: every item one step by you, undone exactly
    const bad = await E(async () => {
      const o = window.overdub, song = () => { const { meta, ...p } = o.store.get(); void meta; return JSON.stringify(p); }, out = [];
      for (const id of ['feel', 'simpler', 'louder', 'twice', 'loop', 'name:Pre-chorus', 'earlier', 'later', 'shorter:1', 'remove', 'bassYours']) {
        o.ui.state.liveRoom.card = o.store.get().sections.find((x) => x.name === 'Chorus 2').id;
        const a = song(), n = o.store.history.length, res = await o.liveRoom.press(id), ok = res?.ok && o.store.history.length === n + 1 && o.store.history.at(-1).by === 'you' && song() !== a;
        if (o.store.history.length > n) o.store.undo();
        if (!ok || song() !== a) out.push(`${id}${res?.error ? ` (${res.error})` : ''}`);
      }
      return out;
    });
    T.ok(!bad.length, `the card's menu: eleven moves, each one step by you that ⌘Z undoes exactly${bad.length ? `; wrong: ${bad.join(', ')}` : ''}`);
    await key('Space');
    r = await E(READ);
    const sendBefore = await E(() => !document.querySelector('.lr-send').hidden);
    await E(() => window.overdub.engine.seek(window.overdub.engine.songEnd() - 1));
    await waitFor(() => window.overdub.ui.state.liveRoom.run === 'idle');
    await waitFor(() => !!document.querySelector('.lr-finishes:not([hidden]) .lr-chip[data-finish="loud"]'));
    const heard = await E(READ), n4 = await steps();
    const master = () => E(() => JSON.stringify(window.overdub.store.get().master)), m0 = await master();
    await page.hover('.lr-chip[data-finish="loud"]');
    await settle(200);
    const pv = { m: await master(), n: await steps(), run: (await E(READ)).run };
    await press(page, 'KeyG');
    await settle(200);
    const glass = await E(() => ({ open: window.overdub.liveRoom.isOpen(), playing: window.overdub.engine.playing, covered: window.overdub.ui.covered }));
    T.ok(r.run === 'play' && r.primary === 'Stop' && !sendBefore && has(heard, /top to bottom/) && pv.m !== m0 && pv.n === n4 && pv.run === 'play' && !glass.open && !glass.playing && glass.covered === null && (await master()) === m0,
      `Hear it all, to the end ("${has(heard, /top to bottom/)}"); a finish hovered is heard and not kept, and G with it held goes through the glass silent, the master as it was`);

    /* ---- 4. through the glass */
    const studio = await E(() => ({ click: { ...window.overdub.engine.click }, was: window.__lr.clickWas, clicks: window.__lr.clicks }));
    await press(page, 'KeyB');
    const freed = await E(() => window.overdub.ui.isOpen('left'));
    await press(page, 'KeyB');
    const inRoom = studio.clicks.filter((x) => x.open && x.why === 'play');
    T.ok(freed !== left0 && inRoom.length >= 6 && inRoom.every((x) => !x.on) && json(studio.click) === json(studio.was), `the studio has its keys back, and its click, which was held off through ${inRoom.length} plays in the room`);
    await E(() => window.overdub.store.dispatch({ type: 'track.add', track: { name: 'Synth', kind: 'instrument', instrument: { device: 'core.poly', params: {} } } }, { by: 'mcp:test', label: 'a synth' }));
    await page.mouse.move(2, 2);
    await key('KeyG');
    const rb = await E(READ);
    await E(() => window.overdub.liveRoom.say('Two bars of sticks, then you.'));
    const house = await E(READ);
    await E(() => window.overdub.tools.run('say', { text: 'The bridge could go before the last chorus.' }, { by: 'claude' }));
    await settle();
    const agent = await E(READ);
    T.ok(/^While you were in the control room: a synth track came in\./.test(rb.line) && rb.by && house.by === null && agent.by === 'Claude' && /bridge/.test(agent.line), `back in the room: "${rb.line}", signed ${rb.by}; the house's own line unsigned, Claude's say signed`);
    await page.click('.lr-chip[data-finish="loud"]');
    await settle(200);
    const fin = (await history(page)).at(-1), on = await E(() => window.overdub.store.get().room.finish);
    await press(page, 'Escape');
    // a phone's width, the header as full as it gets (Send is up): every button of it whole and on screen
    const size = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(200);
    const top = await E(() => [...document.querySelectorAll('.lr-top button')].filter((b) => b.checkVisibility()).map((b) => { const r = b.getBoundingClientRect(); return { is: b.textContent.trim(), l: Math.round(r.left), r: Math.round(r.right), w: r.width, in: r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; }));
    T.ok(top.length >= 3 && top.every((b) => b.in), `at 390 px every button in the room's header is on screen (${top.map((b) => `${b.is} ${b.l}-${b.r}`).join(', ')})`);
    await page.setViewportSize(size);
    await settle(200);
    await page.click('.lr-send');
    await settle(200);
    const sent = await E(() => window.overdub.ui.state.liveRoom.screen);
    T.ok(fin.by === 'you' && fin.reason === 'room:finish' && on === 'loud' && sent === 'send', `Loud pressed is one step by you; Send in the header opens the ${sent} screen`);
    const errs = s.errors.filter((e) => !ignorable(e));
    T.ok(!errs.length, `no console or page errors${errs.length ? `: ${errs.slice(0, 3).join(' | ').slice(0, 400)}` : ''}`);
    if (process.env.STATS) T.note(json(await page.stats()));
  } finally { await s.close(); }
}
