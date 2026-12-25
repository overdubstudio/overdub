// The live room's checks: a take and the rolling tape, on the REAL clock (docs/research/GUITAR-ROOM.md §1.4, §2.3;
// ui/liveroom/deck.js, input/tape.js). The live room's one real-time check: what a busy machine or a device's own latency
// would put off shows here; every other module runs on the fast clock (tools/fast-clock.js). Run by
// tools/liveroom-test.js (ONLY=tape), with nothing beside it. Muted Chromium, a fake guitar (fake.js session: a two-bar
// riff once from bar 1, then silence) at the context's own rate, so nothing resamples it:
//   1. the band counted in to the fake's bar 1 (harness.js alignCount), the deck recording a take over it while the tape
//      rolls (latency 0: the fake has none), stopped in bar 2 and the page then stalled over the line: the take still ends
//      on it
//   2. that was the one: the tape's own selection is bars 1-2, on their lines
//   3. grab: every sample is the fake's (16 bits in, 16 bits out), its line is the fake's bar 1 within half a millisecond,
//      and the take's first sample is the grab's at that line and agrees from there to the sample; nothing of the tape's
//      entered History, and the take is one step by you
import { openRoom, withMark, hearMark, alignCount, history } from './harness.js';
import { session } from './fake.js';
import { fakeCaptureRate } from '../pw.js';

export const name = 'tape';
export const pages = true;

const BPM = 160, BAR1 = 3.4;
const RIFF = { bpm: BPM, beats: 8, chord: true, notes: [[0, 40, 0], [0.5, 40, 0], [1, 43, 1], [2.5, 40, 0], [3, 45, 0.5], [4, 40, 0], [4.75, 40, 0], [5.5, 47, 1], [7, 43, 0]] };
const IGNORE = (e) => /favicon|net::ERR|Failed to load resource|AudioContext was not allowed/i.test(e);
const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x));

export async function run(T, ctx) {
  if (!ctx.pages) return;
  // the fake mic's rate on this machine (pw.js pins the page's context to it), so the fake needs no resampling on its way in
  const probe = await openRoom('/', { ready: false });
  let sr = 48000;
  try { sr = await fakeCaptureRate(probe.context, probe.base); } finally { await probe.close(); }
  const fake = withMark(session({ bpm: BPM, lead: BAR1, tail: 6, sr, parts: [{ kind: 'riff', riff: RIFF, bar: 1, passes: 1, seed: 21 }] }));
  const src = fake.wav.channels[0], bar1 = fake.timeline.bar1;
  // the 16-bit samples the file holds (fake.js writeWav's rounding)
  const v16 = Int16Array.from(src, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767));
  const room = await openRoom('/app/', { fake, name: 'tape' });
  const { errors, E } = room;
  try {
    await hearMark(room.page);
    // (the input as it came in, each block at its audio-clock frame, from half a second before bar 1 to 4.6 after: what
    // the tape is held to. Chromium's fake capture can hand the file over a 10 ms block late on a busy machine, and the
    // input then runs that much behind the file from there on, on the tape and the deck's take alike)
    await E((bar1) => {
      const o = window.overdub, keep = (window.__tpIn = []);
      const off = o.input.audio.listen((b) => {
        const F = window.__lrFile, sr = o.input.audio.state.sr;
        if (F?.t0 == null || !sr) return;
        const a = Math.round((F.t0 + bar1 - 0.5) * sr), z = Math.round((F.t0 + bar1 + 4.6) * sr);
        if (b.f + b.d[0].length > a && b.f < z) keep.push({ f: b.f, d: Float32Array.from(b.d[0]) });
        if (b.f >= z) off();
      });
    }, bar1);
    const setup = await E(async () => {
      const app = window.overdub, { store, input } = app;
      const { createProject } = await import('/app/src/core/project.js');
      const { createDeck } = await import('/app/src/ui/liveroom/deck.js');
      store.load(createProject({ tempo: 160 }), { by: 'you' });
      const G = store.dispatch({ type: 'track.add', ref: 'g', track: { name: 'Guitar', kind: 'audio' } }, { by: 'you' }).created.g;
      input.tape.start({ seconds: 60 });
      await input.audio.open({ channel: '1', capture: true, monitor: false });
      const deck = createDeck(app);
      deck.latency = 0;
      const t0 = performance.now();
      while (!(input.tape.state.open && input.tape.state.head > 0 && input.audio.state.firstFrame != null) && performance.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 20));
      window.__tp = { deck, G, h0: store.history.length };
      return { open: input.tape.state.open, head: input.tape.state.head, sr: input.tape.state.sr, bytes: input.tape.state.bytes, ctxSr: app.engine.ctx?.sampleRate, firstFrame: input.audio.state.firstFrame };
    });
    T.ok(setup.open && setup.head > 0 && setup.sr === sr, `the tape rolls once the input opens: ${setup.sr} Hz (the context's: ${setup.ctxSr}), a ${fmt(setup.bytes / 1e6, 2)} MB ring for a minute`);
    if (!setup.open) return;

    // the band counted in to the fake's bar 1, the deck recording a take over it
    const al = await alignCount(room.page, { bar1, beats: 4, bpm: BPM });
    if (!al.ok) { T.ok(false, `the count lined up with the fake: ${al.error}`); return; }
    const took = await E(async ({ at }) => {
      const app = window.overdub, { deck, G } = window.__tp;
      deck.countIn({ from: 0, bars: 1, voice: 'click', at });
      const t = await deck.take({ track: G, from: 0 });
      if (!t.ok) return { error: t.error };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      while (app.engine.beat < 6.4) await sleep(10);
      const stopped = deck.stop({ at: 'bar' }), pressed = app.engine.beat;
      const t1 = performance.now();
      while (performance.now() - t1 < 1000) { /* the main thread busy: no frames, no timers, nothing */ }
      const over = app.engine.beat, st = await stopped;
      return { pressed, over, to: st?.to, bars: st?.bars, tail: st?.tail, take: st?.take || null };
    }, { at: al.at });
    if (took.error) { T.ok(false, `the deck's take started: ${took.error}`); return; }
    T.ok(took.take && took.pressed < 8 && took.over > 8 && took.to === 8 && took.bars === 2 && took.tail === 4,
      `a take stopped at beat ${fmt(took.pressed, 2)}, the page then stalled to beat ${fmt(took.over, 2)}: it ends on bar 2's line all the same (beat ${took.to}, and ${took.tail} beats of ring)`);

    // the fake rings out and the band rolls on: then "that was the one"
    await E(async (until) => { const c = window.overdub.engine.ctx; while ((c.currentTime - window.__lrFile.t0) < until) await new Promise((r) => setTimeout(r, 50)); }, bar1 + 4.8);
    const r = await E(async () => {
      const app = window.overdub, tape = app.input.tape, { deck, h0 } = window.__tp;
      const sel = await tape.select();
      const g = sel ? await tape.grab(sel) : null;
      const hist = app.store.history.length;
      const sp = tape.span(), pk = tape.peaks(sp.from, sp.to, 600);
      let loud = 0; for (const v of pk) loud = Math.max(loud, v);
      // the take's samples and the grab's, from the line on
      const tk = deck.state.last?.take || null;
      let same = null, take = null;
      if (g?.ok && tk) {
        const clip = app.store.clip(tk.track, tk.clip), buf = await app.engine.assets.get(tk.asset);
        const a = buf.getChannelData(0), lead = g.frames.at - g.frames.from, off = Math.round((clip.offset || 0) * buf.sampleRate);
        take = { start: clip.start, offset: clip.offset, n: a.length };
        // (as 16 bits: the take keeps the browser's floats, the tape the 16-bit values they came from)
        const q = (x) => (x < 0 ? Math.round(x * 32768) : Math.round(x * 32767));
        const cmp = (shift) => { let ok = 0, n = 0; for (let i = 0; i + off < a.length && lead + i + shift < g.data.length && i < buf.sampleRate * 8; i++) { n++; if (q(a[i + off]) === q(g.data[lead + i + shift])) ok++; } return { ok, n }; };
        same = { at: cmp(0), before: cmp(-1), after: cmp(1) };
        // (when they don't agree: the shift that lines the take up with the grab, for the line to say)
        if (same.at.ok !== same.at.n) {
          let i0 = 0; while (i0 + off < a.length && Math.abs(a[i0 + off]) < 0.05) i0++;
          for (let sh = 0; sh <= buf.sampleRate && same.shift == null; sh++) for (const x of sh ? [sh, -sh] : [0]) {
            let k = 0; while (k < 128 && lead + i0 + k + x >= 0 && q(a[i0 + off + k]) === q(g.data[lead + i0 + k + x])) k++;
            if (k === 128) { same.shift = x; break; }
          }
        }
      }
      // the grab's samples as 16 bits, for Node to hold against the file
      let b64 = null;
      if (g?.ok) {
        const v = new Int16Array(g.data.length);
        for (let i = 0; i < v.length; i++) { const x = g.data[i]; v[i] = x < 0 ? Math.round(x * 32768) : Math.round(x * 32767); }
        const u = new Uint8Array(v.buffer); let s = '';
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        b64 = btoa(s);
      }
      // the input as it came in, as 16 bits from its first block on (up to a frame it skipped, if any)
      const blocks = window.__tpIn.slice().sort((x, y) => x.f - y.f), inF = blocks[0]?.f ?? null;
      let n = 0;
      for (const b of blocks) { if (b.f !== inF + n) break; n += b.d.length; }
      const v = new Int16Array(n);
      n = 0;
      for (const b of blocks) { if (b.f !== inF + n) break; for (const x of b.d) v[n++] = x < 0 ? Math.round(x * 32768) : Math.round(x * 32767); }
      const u = new Uint8Array(v.buffer); let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      const input = { f: inF, b64: btoa(s) };
      const f0 = Math.round(window.__lrFile.t0 * app.input.audio.state.sr);
      return { sel, g: g && { ok: g.ok, error: g.error, asset: g.asset, frames: g.frames, place: g.place, seconds: g.seconds, peak: g.peak, lead: g.lead }, b64, hist, h0, loud, same, take, f0, input, inAssets: g?.ok ? !!(await app.engine.assets.get(g.asset.id)) : false };
    });
    const sel = r.sel;
    T.ok(sel && sel.snapped && sel.beats?.from === 0 && sel.beats?.to === 8 && sel.bars === 2 && sel.bar === 1,
      `that was the one: the default selection is bars ${sel?.bar}–${sel ? sel.bar + sel.bars - 1 : '?'} (beats ${sel?.beats?.from}–${sel?.beats?.to}, ${sel?.why}), on their lines`);
    T.ok(r.loud > 0 && Math.abs(20 * Math.log10(r.loud) + 12) < 0.6, `its waveform peaks where the riff does: ${fmt(20 * Math.log10(r.loud), 2)} dBFS (the fake: −12)`);
    if (!r.g?.ok) { T.ok(false, `grab: ${r.g?.error || 'no selection'}`); return; }

    // the grab against the file: where in the file its first sample is (around where the mark put the file's start), then
    // every sample
    const got = new Int16Array(Uint8Array.from(Buffer.from(r.b64, 'base64')).buffer);
    const guess = r.g.frames.from - r.f0;
    let off = null;
    for (let d = 0; d <= 4096 && off == null; d++) {
      for (const s of d ? [guess + d, guess - d] : [guess]) {
        if (s < 0 || s + got.length > v16.length) continue;
        let k = 0;
        while (k < 256 && got[k + 2400] === v16[s + k + 2400]) k++;
        if (k === 256) { off = s; break; }
      }
    }
    let bad = -1;
    if (off != null) { bad = 0; for (let i = 0; i < got.length; i++) if (got[i] !== v16[off + i]) bad++; }
    // the grab against the input as it came in, frame for frame: the tape holds what the input gave it at each frame
    const inp = new Int16Array(Uint8Array.from(Buffer.from(r.input.b64, 'base64')).buffer), at0 = r.g.frames.from - r.input.f;
    let badIn = 0;
    for (let i = 0; i < got.length; i++) if (at0 + i < 0 || at0 + i >= inp.length || got[i] !== inp[at0 + i]) badIn++;
    T.ok(off != null && badIn === 0, `grab: the asset's ${got.length} samples are the fake's, every one, at the frames the input gave them (${off == null ? 'not found in the file' : `${badIn} differ${bad ? `; ${bad} from the file, the input a block late` : ''}`}), ${fmt(r.g.seconds, 3)} s at ${r.g.asset.sr} Hz, peaking at ${fmt(r.g.peak, 2)} dBFS`);
    // the line against the file where the input had it at bar 1: how much later on the audio clock the file came in there
    // than the mark (2.4 s before it) said, found by the input's samples from 10 ms on (the riff's first note in them)
    let late = null;
    {
      const k0 = Math.round((r.f0 + (bar1 + 0.01) * sr) - r.input.f), want = k0 + r.input.f - r.f0;
      for (let d = 0; k0 >= 0 && k0 + 512 <= inp.length && d <= 4096 && late == null; d++) {
        for (const s0 of d ? [want + d, want - d] : [want]) {
          if (s0 < 0 || s0 + 512 > v16.length) continue;
          let k = 0;
          while (k < 512 && inp[k0 + k] === v16[s0 + k]) k++;
          if (k === 512) { late = want - s0; break; }
        }
      }
    }
    const lineErr = off == null || late == null ? null : r.g.frames.at - r.g.frames.from + off - Math.round(bar1 * sr) + late;
    // (the band was counted in to the file as the mark lined it up, harness.js alignCount: the tape's line is the band's
    // bar 1, so this holds that lining up and the tape's frames to the band's clock at once)
    T.ok(lineErr != null && Math.abs(lineErr) <= 0.0005 * sr, `its line is the fake's bar 1 to ${lineErr} samples (${fmt((lineErr / sr) * 1000, 2)} ms, the file lined up by its mark${late ? `, and the input ${fmt((late / sr) * 1000, 2)} ms behind it by bar 1` : ''}; within 0.5 ms)`);
    const sm = r.same;
    T.ok(sm && sm.at.n > sr * 2.9 && sm.at.ok === sm.at.n && sm.before.ok < sm.before.n * 0.5 && sm.after.ok < sm.after.n * 0.5,
      `and the deck's: the take's first sample (beat ${r.take?.start}, offset ${r.take?.offset}) is the grab's at its line, and they agree for ${sm?.at.ok} of ${sm?.at.n} samples (a sample either way: ${sm?.before.ok}, ${sm?.after.ok})${sm && sm.at.ok !== sm.at.n ? `; the take lines up with the grab ${sm.shift == null ? 'nowhere within a second' : `${sm.shift} samples on`}` : ''}`);
    const p = r.g.place;
    T.ok(p && p.from === 0 && p.to === 8 && p.beats === 8 && p.bars === 2 && p.bpm === 160 && Math.abs(p.start + 0.08) < 0.002 && Math.abs(p.length - 8.08) < 0.002 && r.g.lead === Math.round(0.03 * sr) / sr,
      `its place: beats ${p?.from}–${p?.to} (${p?.bars} bars at ${p?.bpm}), the first sample at beat ${fmt(p?.start, 4)} (the 30 ms lead), ${fmt(p?.length, 4)} beats long`);
    T.ok(r.inAssets && r.hist === r.h0 + 1, `grab put the samples in engine.assets (${r.g.asset.id}, "${r.g.asset.name}") and the song is as it was: History has the take's step and nothing more (${r.hist - r.h0})`);

    const h = await history(room.page);
    const last = h[h.length - 1];
    T.ok(took.take && last && last.by === 'you' && last.ops.includes('asset.add') && last.ops.includes('clip.add'), `recording as it was: the deck's take landed as one step by you (${last?.ops.join(', ')}) while the tape rolled`);

    const stop = await E(() => { const tape = window.overdub.input.tape; tape.stop(); return { rolling: tape.state.rolling, open: tape.state.open, bytes: tape.state.bytes }; });
    T.ok(!stop.rolling && !stop.open && stop.bytes === 0, 'tape.stop() lets the ring go');
    const errs = errors.filter((e) => !IGNORE(e));
    T.ok(!errs.length, `no console or page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally {
    await room.close();
  }
}
