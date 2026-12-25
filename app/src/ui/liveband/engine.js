// The live band on the audio clock [ui]: five strips (the four players and you) into a small master of their own, and
// the loop that keeps the host (core/liveband/host.js) just ahead of the sound.
//
// Why the notes go straight onto the instruments. The drummer in the guitar room plays through store.preview: clips in
// the song, a bar or two ahead. A band that listens can't be a bar ahead. One 16th a time through previews would mean
// four song changes a second for every panel to redraw and the engine's own 120 ms lookahead on top (measured by
// tools/liveband-test.js, which prints both). Here a note is a noteOn at an audio time: nothing is dispatched, so
// nothing can reach History, the autosave or a share link, and the band is only as far ahead as this page needs.
//
// The strips are the engine's own (engine/strip.js, the code a track plays through) on its context. They end in a master
// of the band's own, a soft clip into the speakers' feed, so the song on screen doesn't colour the band and the
// killswitch still holds it. The loop is ticked by a Worker's timer, which a hidden tab doesn't slow down, and time is
// always the audio clock's: when the page stalls longer than the lead, a hit is missed and the grid is not.
//
//   createBandEngine({ engine }) -> E
//     await E.ready(rig)          the strips built for a rig, its samples in
//     E.begin(host, { sec0 }) / E.end({ ring })     the loop
//     await E.swap(rig, beat)     the four players' instruments changed at a bar line, nothing cut -> the beat, or null
//     E.heardSec(perfMs?)         the scheduling-clock second heard at that moment (host.grid.beatAt of it is the beat)
//     E.you.on(p, v) / off(p)     your own sound, now
//     E.at(part, p, v, on, off)   a note at a time ; E.audio(buffer, at, offset) your recorded take, played back
//     E.stats                     { lead, tick, late… } measured, never assumed
import { Strip, trackSpec } from '../../engine/strip.js';
import { createLead, PARTS } from '../../core/liveband/host.js';

const TICK = 20;
function ticker(fn, ms) {
  let w = null, iv = null;
  try {
    const url = URL.createObjectURL(new Blob(['let i=null;onmessage=(e)=>{clearInterval(i);i=e.data>0?setInterval(()=>postMessage(0),e.data):null}'], { type: 'text/javascript' }));
    w = new Worker(url); URL.revokeObjectURL(url);
    w.onmessage = () => fn();
    w.onerror = () => { w?.terminate(); w = null; iv ||= setInterval(fn, ms); };
    w.postMessage(ms);
  } catch { w = null; iv = setInterval(fn, ms); }
  return () => { w?.terminate(); clearInterval(iv); };
}
const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

export function createBandEngine({ engine, onTick = () => {}, onNote = () => {} }) {
  let master = null, ctx = null, rigSig = '', building = null, host = null, stopTick = null, bpm = 100, comp = 0;
  const strips = new Map(), offs = [], lead = createLead();
  const held = new Map();          // your notes down: pitch -> count
  const log = { gaps: [], work: [], leads: [], margins: [], t0: 0, busy: 0 };
  const push = (a, x) => { a.push(x); if (a.length > 4000) a.shift(); };
  const clock = {                  // what a synced device (a tremolo, a delay) locks to while the band plays
    playing: () => !!host, bpm: () => bpm, beatsPerBar: () => host?.bpb || 4,
    barTime: (b) => (host ? host.grid.secAt(b * host.bpb) : (b * 240) / bpm), barAt: (t = ctx?.currentTime || 0) => (host ? host.grid.beatAt(t) / host.bpb : (t * bpm) / 240),
    bar: () => clock.barAt(), next: (t) => { const b = Math.floor(clock.barAt(t) + 1e-9) + 1, time = clock.barTime(b); return { bar: b, time, len: clock.barTime(b + 1) - time }; },
    phaseAt: (t, n = 1) => { const x = clock.barAt(t) / n; return x - Math.floor(x); }, beatAt: (t) => clock.barAt(t) * clock.beatsPerBar(), beat: () => clock.beatAt(), segments: null,
  };
  const outLat = () => (ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0);
  const inst = (id) => strips.get(id)?.instance('instrument') || null;
  const own = (id) => strips.get(id)?.latency() || 0;
  const errors = [];

  async function ready(rig) {
    if (engine.silent) throw new Error('the audio engine isn’t loaded');
    await engine.start();
    const c = engine.ctx;
    if (ctx !== c) { for (const s of strips.values()) s.dispose(); strips.clear(); pairs = []; master?.dispose(); master = null; rigSig = ''; ctx = c; }
    const sig = JSON.stringify(rig);
    if (sig === rigSig) return building;
    rigSig = sig;
    const base = { clock, bpm: () => bpm, report: (e) => { errors.push(e); console.warn('live band:', e.message); }, onGraph: () => {} };
    const fx = (list, id) => (list || []).map((x, i) => ({ id: `lb_${id}_${x.device}_${i}`, device: x.device, params: x.params || {}, on: x.on !== false }));
    master ||= new Strip(c, { ...base, id: 'lb:master', master: true, dest: null, monitor: engine._monitor, meters: true });
    building = (async () => {
      const jobs = [master.sync(trackSpec({ inserts: fx(rig.master?.inserts, 'm') }))];
      master.setMix({ gain: rig.master?.gain || 0 });
      for (const id of [...PARTS, 'you']) {
        const r = rig[id];
        if (!strips.has(id)) strips.set(id, new Strip(c, { ...base, id: `lb:${id}`, dest: master.input, meters: true }));
        const s = strips.get(id);
        jobs.push(s.sync(trackSpec({ instrument: r?.device ? { device: r.device, params: r.params || {} } : null, inserts: fx(r?.inserts, id) })));
        s.setMix({ gain: r?.gain || 0, pan: r?.pan || 0, audible: true });
      }
      await Promise.all(jobs);
      // samples on their way: wait for them, but not for ever
      const until = performance.now() + 9000;
      while ([...PARTS, 'you'].some((id) => inst(id)?.data?.state === 'loading') && performance.now() < until) await new Promise((r) => setTimeout(r, 60));
      comp = Math.max(0, ...[...strips.keys()].map(own));
      return { missing: [...PARTS, 'you'].filter((id) => ['missing', 'loading'].includes(inst(id)?.data?.state)) };
    })();
    building.catch(() => { rigSig = ''; });
    return building;
  }

  // Another band's instruments mid-jam: four new strips are built and their samples fetched while the old ones play on.
  // From a bar line at or after both `beat` and what's already planned, notes go to the new ones; the old ring out.
  let coming = null, gen = 0;
  async function swap(rig, beat = 0) {
    const h0 = host, my = ++gen, fresh = new Map();
    const drop = () => { for (const s of fresh.values()) s.dispose(); return null; };
    const base = { clock, bpm: () => bpm, report: (e) => { errors.push(e); console.warn('live band:', e.message); }, onGraph: () => {} };
    try {
      await Promise.all(PARTS.map((id) => {
        const r = rig[id], s = new Strip(ctx, { ...base, id: `lb${my}:${id}`, dest: master.input, meters: true });
        fresh.set(id, s); s.setMix({ gain: r.gain || 0, pan: r.pan || 0, audible: true });
        return s.sync(trackSpec({ instrument: { device: r.device, params: r.params || {} }, inserts: (r.inserts || []).map((x, i) => ({ id: `lb${my}_${id}_${i}`, device: x.device, params: x.params || {}, on: x.on !== false })) }));
      }));
    } catch (e) { drop(); throw e; }
    const until = performance.now() + 9000, is = (st) => [...fresh.values()].some((s) => s.instance('instrument')?.data?.state === st);
    while (is('loading') && performance.now() < until) await new Promise((r) => setTimeout(r, 60));
    if (is('missing') || is('loading') || !h0 || host !== h0 || my !== gen || h0.done) return drop();
    if (coming) settle(true);
    const at = Math.ceil(Math.max(beat, h0.frontier) / h0.bpb - 1e-6) * h0.bpb;
    coming = { fresh, beat: at, sec: h0.grid.secAt(at) };
    return at;
  }
  function settle(now = false) {
    if (!coming || (!now && ctx.currentTime < coming.sec)) return;
    const old = PARTS.map((id) => strips.get(id));
    for (const [id, s] of coming.fresh) strips.set(id, s);
    coming = null; rigSig = '';
    comp = Math.max(comp, ...[...strips.keys()].map(own));
    setTimeout(() => { for (const s of old) s?.dispose(); }, 4000);
  }

  const at = (id, p, v, on, off) => {
    if (coming && host) coming.sec = host.grid.secAt(coming.beat);      // (the tempo may have moved since)
    const st = coming && on >= coming.sec - 0.03 && coming.fresh.get(id) || strips.get(id), x = st?.instance('instrument');
    if (!x) return;
    const shift = Math.max(0, comp - st.latency());
    try { x.noteOn(p, v, on + shift); } catch { return; }
    // the same key struck again before it was let go: the first lets go just before the second
    for (const o of offs) if (o.x === x && o.p === p && o.t > on - 0.004) o.t = on - 0.004;
    offs.push({ x, p, t: off, shift });
  };
  // note-offs wait here until nothing planned later can move them (the frontier's gone past)
  const sendOffs = (until) => { for (let i = offs.length - 1; i >= 0; i--) if (offs[i].t < until) { const o = offs.splice(i, 1)[0]; try { o.x.noteOff(o.p, Math.max(ctx.currentTime, o.t + o.shift)); } catch { /* gone */ } } };

  // The second of the band's own clock being heard at a moment of the page's. The context's clock moves in steps of a
  // hardware buffer, so it is read as the engine reads it (engine.js ctxTimeAt): its leading edge over the last second.
  let pairs = [];
  function heardSec(perf) {
    if (!ctx) return 0;
    const pn = performance.now(), gap = ctx.currentTime - pn / 1000;
    let best = -Infinity;
    for (const x of pairs) if (x[1] > best) best = x[1];
    if (pairs.length && gap < best - 0.05) { pairs = []; best = -Infinity; }   // (a suspended context: start over)
    if (!pairs.length || pn - pairs[pairs.length - 1][0] > 4 || gap > best) { pairs.push([pn, gap]); while (pairs[0][0] < pn - 1000) pairs.shift(); }
    best = Math.max(best, gap);
    const at = Number.isFinite(perf) && Math.abs(perf - pn) < 60000 ? perf : pn;
    return at / 1000 + best - outLat() - comp - (master?.latency() || 0);
  }

  function tick() {
    if (!host || !ctx) return;
    const a = performance.now(), ahead = lead.tick(a), now = ctx.currentTime;
    if (log.last) push(log.gaps, a - log.last);
    log.last = a;
    if (ctx.state === 'running') {
      const before = host.frontier, heard = host.grid.beatAt(heardSec(a)), t0 = host.grid.secAt(before);
      for (const n of host.advance({ now: now + 0.003, until: now + ahead, heard, clock: () => performance.now() })) { at(n.part, n.p, n.v, n.on, n.off); onNote(n); }
      if (host.frontier !== before) { push(log.leads, (t0 - heardSec(a)) * 1000); push(log.margins, (t0 - now) * 1000); }
      bpm = host.grid.bpmAt(host.frontier);
      sendOffs(host.done ? Infinity : host.grid.secAt(host.frontier));
      settle();
      onTick(now, ahead);
    }
    const ms = performance.now() - a;
    push(log.work, ms); log.busy += ms;
  }

  const quiet = () => { const t = ctx?.currentTime || 0; gen++; settle(true); for (const id of strips.keys()) { const x = inst(id); try { x?.flush?.(t); x?.allOff(t); } catch { /* gone */ } } offs.length = 0; held.clear(); for (const s of players) { try { s.stop(); } catch { /* done */ } } players.clear(); };
  const players = new Set();

  return {
    ready, swap, at, heardSec, sendOffs,
    get ctx() { return ctx; },
    get comp() { return comp; },
    get running() { return !!host; },
    get errors() { return errors; },
    strip: (id) => (id === 'master' ? master : strips.get(id)) || null,
    meter: (id) => (id === 'master' ? master : strips.get(id))?.read() || null,
    begin(h) {
      host = h; bpm = h.grid.bpmAt(0); lead.rest();
      Object.assign(log, { gaps: [], work: [], leads: [], margins: [], t0: performance.now(), busy: 0, last: 0 });
      stopTick?.(); stopTick = ticker(tick, TICK); tick();
    },
    // ring: a real ending's last chord is left to die away; a stop takes back what hasn't sounded and lets go
    end({ ring = false } = {}) { host = null; stopTick?.(); stopTick = null; log.t1 = performance.now(); if (ring) sendOffs(Infinity); else quiet(); },
    quiet,
    // a jam played back: the same loop, the notes already known. next(until) hands over what starts before `until`
    replay(next) { stopTick?.(); stopTick = ticker(() => { const u = ctx.currentTime + 0.25; for (const n of next(u)) { at(n.part, n.p, n.v, n.on, n.off); onNote(n); } sendOffs(u); onTick(ctx.currentTime); }, TICK); },
    audio(buffer, when, offset = 0) { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(strips.get('you').input); s.start(Math.max(ctx.currentTime, when), Math.max(0, offset)); players.add(s); return s; },
    you: {
      on(p, v) { const x = inst('you'); if (!x) return; const t = ctx.currentTime; if (held.get(p)) try { x.noteOff(p, t); } catch { /* gone */ } held.set(p, 1); try { x.noteOn(p, v, t); } catch { /* gone */ } },
      off(p) { if (!held.delete(p)) return; try { inst('you')?.noteOff(p, ctx.currentTime); } catch { /* gone */ } },
      expr(x) { try { inst('you')?.expr?.(x, ctx.currentTime); } catch { /* gone */ } },
    },
    renew() { quiet(); for (const s of [...strips.values(), master]) s?.renew?.().catch(() => {}); },
    get stats() {
      const wall = Math.max(1, (host ? performance.now() : log.t1 || performance.now()) - log.t0), hs = host?.stats;
      return { leadMs: { median: quant(log.leads, 0.5), p95: quant(log.leads, 0.95), min: Math.min(...(log.leads.length ? log.leads : [0])) }, marginMs: { median: quant(log.margins, 0.5), worst: Math.min(...(log.margins.length ? log.margins : [0])) }, aheadMs: lead.value * 1000,
        tickMs: { gapMedian: quant(log.gaps, 0.5), gapWorst: Math.max(0, ...log.gaps), work: quant(log.work, 0.5), workP95: quant(log.work, 0.95), workWorst: Math.max(0, ...log.work) }, mainPercent: (100 * log.busy) / wall, ticks: log.work.length,
        latencyMs: { out: outLat() * 1000, devices: comp * 1000, master: (master?.latency() || 0) * 1000 }, ...(hs ? { host: { ...hs } } : {}) };
    },
  };
}
