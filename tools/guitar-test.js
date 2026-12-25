// The Guitar Studio in the browser (devices/guitar, devices/graph.js + kit.js, ui/faces.js, gallery.html). The pedals are
// Web Audio graphs, so nothing in Node can play them: this is where they're held.
//  1. every pedal, at its defaults and with its knobs at their ends, plays the DI strum finite, and as it did when
//     tools/fixtures/pedal-levels.json was written: its level and its lows, mids and highs within 0.5 dB. A pedal that
//     moves was changed: on purpose, rewrite its line (UPDATE_LEVELS=quack,delay node tools/guitar-test.js) and say why.
//  2. bypass is exact: insert and trails pedals and a kernel amp, off, are the dry input to -90 dB (lined up with the
//     declared latency); renders are deterministic.
//  3. live: stomps and an amp's cab switches are click-free; a device built on and wired in later plays through itself
//     from the first note; every pedal and amp, built with the clock moving between reads and stomped before and after
//     it's wired, is where it was asked to be; assure() snaps a sabotaged dry gain; a build that throws plays the
//     engine's stand-in with an error report; a worklet module that fails once loads on the next build; 50 amp swaps
//     leave no oscillator running.
//  4. faces: gallery.html draws one for every device; knobs turn (keys, a drag, double-click reset), switches flip,
//     footswitches stomp.
// The registry, the rigs' devices and the gear's worklet files are test/unit/guitar-gear.test.js; the amps' sound (they're
// kernels) is pinned in tools/golden-test.js; the amps against the graph amps they replaced, the reverbs' T60s, the cabs,
// the rigs' levels and the lanes' timing are the lab, tools/lab/guitar.js.
import fs from 'node:fs';
import { open, tally } from './pw.js';
import { boot } from './guitar-page.js';

const t = tally('guitar');
const LEVELS = new URL('./fixtures/pedal-levels.json', import.meta.url);

// ---------------------------------------------------------------------------------------------------- audio
const looks = faces(); // (on a page of its own, alongside the offline renders)
looks.catch(() => {}); // (awaited below)
{
  const { page, errors, close } = await open('/app/style/tokens.css');
  page.setDefaultTimeout(120000);
  await boot(page);

  // 1. every pedal, three settings: its defaults, its params at alternate ends, and at the other ends
  const update = process.env.UPDATE_LEVELS ? process.env.UPDATE_LEVELS.split(',') : null;
  const want = fs.existsSync(LEVELS) ? JSON.parse(fs.readFileSync(LEVELS, 'utf8')).pedals : {};
  const got = await page.evaluate(async () => {
    const { R, render, input } = window.__gt,
      x = input('di', 1.2),
      out = [];
    // level, and what's under 250 Hz, between, and over 2.5 kHz (one-pole splits), dB
    const levels = (chs) => {
      const e = [0, 0, 0, 0],
        k1 = 1 - Math.exp((-2 * Math.PI * 250) / 48000),
        k2 = 1 - Math.exp((-2 * Math.PI * 2500) / 48000);
      let bad = 0,
        peak = 0;
      for (const y of chs) {
        let a = 0,
          b = 0;
        for (const v of y) {
          if (!Number.isFinite(v)) bad++;
          a += k1 * (v - a);
          b += k2 * (v - b);
          e[0] += v * v;
          e[1] += a * a;
          e[2] += (b - a) * (b - a);
          e[3] += (v - b) * (v - b);
          peak = Math.max(peak, Math.abs(v));
        }
      }
      return { bad, peak: 20 * Math.log10(peak + 1e-9), db: e.map((q) => +Math.max(-90, 10 * Math.log10(q / (2 * chs[0].length) + 1e-12)).toFixed(2)) };
    };
    const one = async (d) => {
      const live = d.params.filter((p) => !p.tap);
      const at = (k) => Object.fromEntries(live.map((p, i) => [p.key, (i + k) % 2 ? p.max : p.min]));
      const row = { id: d.id, sets: [] };
      try {
        for (const params of [{}, at(0), at(1)]) row.sets.push(levels(await render([{ device: d.id, params }], x, { extra: 0.4 })));
      } catch (e) {
        row.err = String((e && e.message) || e);
      }
      return row;
    };
    for (const d of R.listDevices().filter((q) => q.id.startsWith('pedal.'))) out.push(await one(R.getDevice(d.id)));
    return out;
  });
  const bad = got.filter((r) => r.err || r.sets.some((s) => s.bad)).map((r) => `${r.id} ${r.err || 'NaN or infinite'}`);
  t.ok(got.length >= 100 && !bad.length, `${got.length} pedals play the DI strum at three settings, finite${bad.length ? ': ' + bad.slice(0, 6).join('; ') : ''}`);
  const loud = got.filter((r) => !r.err && r.sets[0].peak > 6).map((r) => `${r.id} ${r.sets[0].peak.toFixed(1)}`);
  t.ok(!loud.length, `no pedal's raw peak is over +6 dBFS at its defaults${loud.length ? ': ' + loud.join(', ') : ''}`);
  if (update) {
    for (const r of got) if (update[0] === '1' || update.includes(r.id.slice(6))) want[r.id] = r.sets.map((s) => s.db);
    const rows = Object.entries(want).map(([id, s]) => `  ${JSON.stringify(id)}: ${JSON.stringify(s)}`);
    fs.writeFileSync(LEVELS, `{ "what": "each pedal on 1.2 s of the DI strum: dB of all of it, under 250 Hz, 250 Hz-2.5 kHz, over 2.5 kHz; at its defaults, its params at alternate ends, at the other ends (tools/guitar-test.js)", "pedals": {\n${rows.join(',\n')}\n} }\n`);
    t.note(`wrote tools/fixtures/pedal-levels.json (${update.join(', ')})`);
  }
  const moved = [];
  let worst = 0;
  for (const r of got) {
    if (r.err) continue;
    if (!want[r.id]) moved.push(`${r.id} has no levels (UPDATE_LEVELS=${r.id.slice(6)})`);
    else
      r.sets.forEach((s, i) => {
        // (a band 60 dB down is the noise under the sound)
        const d = Math.max(...s.db.map((v, k) => (Math.max(v, want[r.id][i][k]) < -60 ? 0 : Math.abs(v - want[r.id][i][k]))));
        worst = Math.max(worst, d);
        if (d > 0.5) moved.push(`${r.id} ${['at its defaults', 'at alternate ends', 'at the other ends'][i]}: ${s.db.join('/')} dB, was ${want[r.id][i].join('/')}`);
      });
  }
  const gone = Object.keys(want).filter((id) => !got.some((r) => r.id === id));
  t.ok(!moved.length && !gone.length, `every pedal's level, lows, mids and highs are the ones recorded within 0.5 dB (the furthest ${worst.toFixed(2)} dB)${moved.length ? `: ${moved.length} moved: ${moved.slice(0, 4).join('; ')}` : ''}${gone.length ? `; gone: ${gone.join(', ')}` : ''}`);

  // 2. bypass exact
  const byp = await page.evaluate(async () => {
    const { R, render, input } = window.__gt, x = input('di', 0.6);
    const ins = ['pedal.gate', 'pedal.drive', 'pedal.fuzz', 'pedal.quack', 'pedal.chorus', 'pedal.whammerhead', 'pedal.bitreef', 'amp.punk'];
    const tr = ['pedal.delay', 'pedal.verb', 'pedal.lobsterplate', 'pedal.krakenhall', 'pedal.tapecrab', 'pedal.halojelly', 'pedal.iceberg', 'pedal.frostbite'].filter((id) => R.getDevice(id) && R.getDevice(id).trails);
    const out = [];
    for (const id of ins.concat(tr)) {
      // (a device with latency is its dry input that much later, bypassed: a kernel amp lines its dry path up)
      const dv = R.getDevice(id), r = await render([{ device: id, on: false }], x), L = dv.flavour === 'kernel' ? Math.round((+dv.latency || 0) * 48000) : 0;
      let d = 0; for (let i = 0; i < x.length; i++) { const v = i < L ? 0 : x[i - L]; d = Math.max(d, Math.abs(r[0][i] - v), Math.abs(r[1][i] - v)); }
      out.push({ id, trails: !!R.getDevice(id).trails, db: 20 * Math.log10(d + 1e-12) });
    }
    return out;
  });
  t.ok(byp.every((b) => b.db <= -90), `bypass is exact (off = dry, worst ${Math.max(...byp.map((b) => b.db)).toFixed(0)} dB) for ${byp.filter((b) => !b.trails).length} insert and ${byp.filter((b) => b.trails).length} trails devices${byp.some((b) => b.db > -90) ? ': ' + byp.filter((b) => b.db > -90).map((b) => b.id + ' ' + b.db.toFixed(0)).join(' ') : ''}`);

  // 2. deterministic
  const det = await page.evaluate(async () => {
    const { render, input } = window.__gt, x = input('di', 0.8), out = [];
    for (const id of ['pedal.bitreef', 'pedal.verb', 'pedal.planktoncloud', 'pedal.seasick']) {
      const a = await render([{ device: id }], x), b = await render([{ device: id }], x);
      let d = 0; for (let ch = 0; ch < 2; ch++) for (let i = 0; i < a[ch].length; i++) d = Math.max(d, Math.abs(a[ch][i] - b[ch][i]));
      out.push([id, d]);
    }
    return out;
  });
  // Kernels are bit-exact. A few of the gear's pedals drive their modulation from main-thread timers (they predate the
  // clock), so under heavy CPU load two renders can differ by a render quantum's worth of wobble: allowed up to
  // -80 dB, and named here so it stays visible.
  const inexact = det.filter(([, d]) => d > 0);
  if (inexact.length) t.note(`not bit-exact under load: ${inexact.map(([id, d]) => id.split('.')[1] + ' ' + d.toExponential(1)).join(', ')}`);
  t.ok(det.every(([, d]) => d <= 1e-4), `renders are deterministic (twice the same to -80 dB; ${det.length - inexact.length}/${det.length} sample for sample)`);


  // 3. live: switching a kernel amp's cabs while it plays (measured, its own, measured, a designed 4x12 with its
  // mic, measured): click-free, and no dip
  const kLive = await page.evaluate(async (KA) => {
    const { R, G } = window.__gt, c = new AudioContext({ sampleRate: 48000 });
    await c.resume();
    const REC = `class GtRec4 extends AudioWorkletProcessor { constructor() { super(); this.on = true; this.port.onmessage = () => { this.on = false; }; }
      process(i) { const x = i[0] && i[0][0]; if (x && this.on) this.port.postMessage(x.slice(0)); return this.on; } } registerProcessor('gt-rec4', GtRec4);`;
    await c.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(REC));
    // (by the audio's own clock: a busy machine can hold the sound up while the page's timers run on)
    const sleep = async (ms) => { const end = c.currentTime + ms / 1000; for (let k = 0; k < 1000 && c.currentTime < end; k++) await new Promise((r) => setTimeout(r, 10)); }, ix = (id) => G.CAB_IDS.indexOf(id), res = [];
    await Promise.all(KA.map(async (id) => {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 196; g.gain.value = 0.25; o.connect(g);
      const inst = await R.instantiate(c, 'amp.' + id, { uid: 'k-live-' + id, on: true }); await inst.ready;
      const rec = new AudioWorkletNode(c, 'gt-rec4'), blocks = [];
      rec.port.onmessage = (e) => blocks.push(e.data);
      g.connect(inst.input); inst.output.connect(rec); rec.connect(c.destination); o.start();
      const t0 = c.currentTime, marks = [];
      await sleep(400);
      for (const cab of [ix('british-dynamic'), ix('own'), ix('modern-two'), ix('g412'), ix('modern-close')]) { marks.push(c.currentTime + 0.01 - t0); inst.set({ cab }); await sleep(450); }
      rec.port.postMessage('stop'); o.stop(); await sleep(60);
      inst.dispose(); g.disconnect(); rec.disconnect();
      const n = blocks.reduce((s, b) => s + b.length, 0), y = new Float32Array(n); let p = 0; for (const b of blocks) { y.set(b, p); p += b.length; }
      const sr = 48000, d2 = new Float32Array(n); for (let i = 2; i < n; i++) d2[i] = Math.abs(y[i] - 2 * y[i - 1] + y[i - 2]);
      const near = new Uint8Array(n);
      for (const m of marks) for (let i = Math.max(0, Math.round((m - 0.03) * sr)); i < Math.min(n, Math.round((m + 0.12) * sr)); i++) near[i] = 1;
      let steady = 0, at = 0;
      for (let i = Math.round(0.15 * sr); i < n - 256; i++) { if (near[i]) at = Math.max(at, d2[i]); else steady = Math.max(steady, d2[i]); }
      const W = 240, rms = (a) => { let s = 0; for (let i = a; i < a + W; i++) s += y[i] * y[i]; return Math.sqrt(s / W); };
      let lo = Infinity, ref = 0, k = 0;
      for (let a = Math.round(0.15 * sr); a + W < n - 256; a += W) { const r = rms(a); if (near[a]) lo = Math.min(lo, r); else { ref += r; k++; } }
      res.push({ id, ratio: at / Math.max(steady, 1e-9), dip: 20 * Math.log10(lo / (ref / Math.max(1, k)) + 1e-12), secs: n / sr });
    }));
    await c.close();
    return res;
  }, ['recto', 'tape', 'whale']); // (a guitar amp, the one with a wow, a bass amp)
  for (const r of kLive) t.ok(r.ratio < 1.6 && r.dip > -12 && r.secs > 2, `live, amp.${r.id} switching cabs (measured, its own, measured, a designed 4x12 with its mic, measured) is click-free (${r.ratio.toFixed(2)}× the steady sound's second difference) and never dips (quietest 5 ms ${r.dip.toFixed(1)} dB)`);

  // live: click-free stomps
  const live = await page.evaluate(async () => {
    const { R } = window.__gt, c = new AudioContext({ sampleRate: 48000 });
    await c.resume();
    const REC = `class GtRec extends AudioWorkletProcessor { constructor() { super(); this.on = true; this.port.onmessage = (e) => { this.on = false; }; }
      process(i) { const x = i[0] && i[0][0]; if (x && this.on) this.port.postMessage(x.slice(0)); return this.on; } } registerProcessor('gt-rec', GtRec);`;
    await c.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(REC));
    const res = [];
    await Promise.all(['pedal.drive', 'pedal.chorus', 'pedal.delay', 'pedal.quack', 'amp.clean'].map(async (id) => {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 196; g.gain.value = 0.25; o.connect(g);
      const inst = await R.instantiate(c, id, { uid: 'live-' + id, on: false }); await inst.ready;
      const rec = new AudioWorkletNode(c, 'gt-rec'), blocks = [];
      rec.port.onmessage = (e) => blocks.push(e.data);
      g.connect(inst.input); inst.output.connect(rec); rec.connect(c.destination); o.start();
      const marks = [];
      const t0 = c.currentTime;
      const sleep = async (ms) => { const end = c.currentTime + ms / 1000; for (let k = 0; k < 1000 && c.currentTime < end; k++) await new Promise((r) => setTimeout(r, 10)); };
      await sleep(300);
      for (let k = 0; k < 6; k++) { const at = c.currentTime + 0.05; marks.push(at - t0); inst.setOn(k % 2 === 0, at); await sleep(260); }
      rec.port.postMessage('stop'); o.stop(); await sleep(60);
      inst.dispose(); g.disconnect(); rec.disconnect();
      const n = blocks.reduce((s, b) => s + b.length, 0), y = new Float32Array(n); let p = 0; for (const b of blocks) { y.set(b, p); p += b.length; }
      // the second difference: a click is a jump it can't hide; a crossfade between two tones stays within theirs
      const d2 = new Float32Array(n); for (let i = 2; i < n; i++) d2[i] = Math.abs(y[i] - 2 * y[i - 1] + y[i - 2]);
      // steady: the windows between stomps; around a stomp: 40 ms either side of its scheduled time
      const sr = c.sampleRate, near = new Uint8Array(n);
      for (const m of marks) for (let i = Math.max(0, Math.round((m - 0.03) * sr)); i < Math.min(n, Math.round((m + 0.06) * sr)); i++) near[i] = 1;
      let steady = 0, at = 0, start = Math.round(0.1 * sr);
      for (let i = start; i < n - 256; i++) { if (near[i]) at = Math.max(at, d2[i]); else steady = Math.max(steady, d2[i]); }
      res.push({ id, ratio: at / Math.max(steady, 1e-9), steady, at, secs: n / sr });
    }));
    await c.close();
    return res;
  });
  for (const l of live) t.ok(l.ratio < 1.6 && l.secs > 1, `live stomps on ${l.id} are click-free (second difference at the stomps ${l.ratio.toFixed(2)}× the steady sound's, ${l.secs.toFixed(1)} s captured)`);

  // live: built on and wired in a moment later, as a strip wires a device in after its dip, it plays through itself
  // from the first note. Chrome 155 and 156 drop a value curve that is over before its node first renders, so a
  // footswitch curve at build left every pedal and amp passing its dry signal until it was stomped off and on. Now a
  // device is built with its bypass set by .value and switches with linear ramps (kit.js glide, graph.js).
  // (Chromium 151, the one tools/pw.js finds, landed the curve: CHROMIUM=<a Chrome 155 or later> makes this one bite.)
  const late = await page.evaluate(async () => {
    const { R } = window.__gt, c = new AudioContext({ sampleRate: 48000 });
    await c.resume();
    const REC = `class GtRec2 extends AudioWorkletProcessor { constructor() { super(); this.on = true; this.port.onmessage = () => { this.on = false; }; }
      process(i) { const a = i[0] && i[0][0], b = i[1] && i[1][0]; if (a && b && this.on) this.port.postMessage([a.slice(0), b.slice(0)]); return this.on; } } registerProcessor('gt-rec2', GtRec2);`;
    await c.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(REC));
    const res = [];
    await Promise.all(['pedal.drive', 'amp.recto'].map(async (id) => {
      const inst = await R.instantiate(c, id, { uid: 'late-' + id, on: true }); await inst.ready;
      await new Promise((r) => setTimeout(r, 80));
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 196; g.gain.value = 0.25; o.connect(g);
      const rec = new AudioWorkletNode(c, 'gt-rec2', { numberOfInputs: 2 }), blocks = [];
      rec.port.onmessage = (e) => blocks.push(e.data);
      g.connect(rec, 0, 0); g.connect(inst.input); inst.output.connect(rec, 0, 1); rec.connect(c.destination); o.start();
      // (400 ms of sound, however long a busy machine takes to play it)
      for (let k = 0; k < 200 && blocks.length < (0.4 * c.sampleRate) / 128; k++) await new Promise((r) => setTimeout(r, 25));
      rec.port.postMessage('stop'); o.stop(); await new Promise((r) => setTimeout(r, 60));
      inst.dispose(); g.disconnect(); rec.disconnect();
      // how far what comes out is from the dry signal, over the last 200 ms: off, it's the dry exactly (-inf)
      const tail = blocks.slice(-Math.round((0.2 * c.sampleRate) / 128));
      let d = 0, s = 0;
      for (const [x, y] of tail) for (let i = 0; i < x.length; i++) { d += (y[i] - x[i]) ** 2; s += x[i] ** 2; }
      res.push({ id, db: d > 0 && s > 0 ? 10 * Math.log10(d / s) : -Infinity, n: tail.length });
    }));
    await c.close();
    return res;
  });
  for (const l of late) t.ok(l.db > -20 && l.n > 50, `${l.id} built on and wired in 80 ms later plays through itself from the first note, not its dry signal (${Number.isFinite(l.db) ? l.db.toFixed(1) + ' dB' : '-inf'} from the dry)`);

  // live, the lifecycle. Chrome's audio clock steps 5.8 ms (256 frames) at a time, even inside one task, and Chrome
  // 155 and 156 drop a value curve that's over before its node first renders: a footswitch that read the clock twice
  // left an amp dry plus wet, or a pedal silent, until it was stomped (docs/research/AMP-PATH.md §1). Here the clock
  // reads 11.6 ms stale every other time, every device is stomped off and on before it's wired (unrendered) and again
  // after, and each must say it's where it was asked to be.
  const life = await page.evaluate(async () => {
    const { R } = window.__gt, c = new AudioContext({ sampleRate: 48000 });
    await c.resume();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'currentTime').get;
    let reads = 0;
    Object.defineProperty(c, 'currentTime', { configurable: true, get() { const t = real.call(c); return reads++ % 2 ? t : Math.max(0, t - 0.0116); } });
    const P = AudioParam.prototype, curve = P.setValueCurveAtTime;
    let curves = 0;
    P.setValueCurveAtTime = function (...a) { curves++; return curve.apply(this, a); };
    const ids = R.listDevices().filter((d) => /^(pedal|amp)\./.test(d.id)).map((d) => d.id), bad = [], L = await import('/app/src/devices/lifecycle.js');
    const src = c.createOscillator(), g = c.createGain(), sink = c.createGain();
    src.frequency.value = 196; g.gain.value = 0.25; sink.gain.value = 0; src.connect(g); sink.connect(c.destination); src.start();
    for (let k = 0; k < ids.length; k += 16) {
      await Promise.all(ids.slice(k, k + 16).map(async (id) => {
        let inst;
        try { inst = await R.instantiate(c, id, { uid: 'life-' + id, on: true, bpm: 120 }); await inst.ready; } catch (e) { bad.push(id + ' ' + (e.code || '') + ' ' + e.message); return; }
        inst.setOn(false); inst.setOn(true); // (stomped while nothing has rendered)
        await sleep(25);
        g.connect(inst.input); inst.output.connect(sink);
        await sleep(150);
        // (a kernel amp has no health() of its own: the host's bypass is the worklet node's, and lifecycle.js healthOf
        // says it's ok unless it's a stand-in)
        const health = () => (typeof inst.health === 'function' ? inst.health() : { ...L.healthOf(inst), dry: 0, wet: 1, want: { dry: 0, wet: 1 } });
        let h = health();
        const near = (x, y) => Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));
        if (!h.ok || !near(h.dry, h.want.dry) || !near(h.wet, h.want.wet)) bad.push(`${id} unwired-stomp ${JSON.stringify(h)}`);
        inst.setOn(false); await sleep(60); inst.setOn(true); // (and once it's playing)
        await sleep(150);
        h = health();
        if (!h.ok || !near(h.dry, h.want.dry) || !near(h.wet, h.want.wet)) bad.push(`${id} wired-stomp ${JSON.stringify(h)}`);
        try { g.disconnect(inst.input); } catch { /* gone */ }
        inst.dispose(); inst.dispose();
      }));
    }
    src.stop(); delete c.currentTime;
    P.setValueCurveAtTime = curve;
    // assure(): the dry gain put back to 1 under an amp that's on (what Chrome 156 left) is seen, and snapped
    const gains = [], mk = c.createGain;
    c.createGain = function () { const n = mk.call(c); gains.push(n); return n; };
    const amp = await R.instantiate(c, 'amp.recto', { uid: 'sabotage', on: true }); await amp.ready; // (a kernel amp: the host's bypass gains)
    c.createGain = mk;
    const dry = gains.find((n) => n.gain.value === 0); // (kernel/host.js: out, input, feed, wet, dry; on, only the dry is shut)
    await sleep(30);
    dry.gain.cancelScheduledValues(0); dry.gain.value = 1;
    const before = amp.health(), snapped = amp.assure(), after = amp.health(), again = amp.assure();
    amp.dispose();
    await c.close();
    return { n: ids.length, bad, curves, before, snapped, after, again };
  });
  t.ok(life.n >= 128 && !life.bad.length, `all ${life.n} pedals and amps, built live with the clock moving 11.6 ms between reads and stomped before and after they're wired, say they're where they were asked to be (health ok, dry and wet at target)${life.bad.length ? ': ' + life.bad.slice(0, 4).join(' | ') : ''}`);
  t.ok(life.curves === 0, `nothing called setValueCurveAtTime on the live context (${life.curves})`);
  t.ok(!life.before.ok && life.before.dry === 1 && life.snapped === true && life.after.ok && life.after.dry === 0 && life.again === false, `assure() sees an amp's dry gain put back to 1 (health ok ${life.before.ok}), snaps it (${life.snapped}: dry ${life.after.dry}, ok ${life.after.ok}) and has nothing to do after (${life.again})`);

  // a build that throws, through the engine; a worklet that fails once; 50 amp swaps
  const fail = await page.evaluate(async () => {
    const { R } = window.__gt;
    const { failureCode } = await import('/app/src/devices/lifecycle.js');
    const E = await import('/app/src/engine/engine.js'), S = await import('/app/src/core/store.js');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const warn = console.warn; console.warn = () => {};
    const out = {};
    try {
      R.defineDevice({ id: 'test.throws', name: 'Throws', kind: 'effect', cat: 'utility', params: [], look: {}, build() { throw new Error('a test build that throws'); } }, { replace: true });
      const c0 = new AudioContext();
      const i0 = await R.instantiate(c0, 'test.throws', { uid: 't0' });
      out.code = await i0.ready.then(() => 'resolved', (e) => failureCode(e));
      i0.dispose(); await c0.close();
      const store = S.createStore();
      let r = store.dispatch({ type: 'track.add', track: { name: 'Guitar', kind: 'audio' }, ref: 'g' }, { by: 'you' });
      const tid = r.created.g;
      r = store.dispatch({ type: 'insert.add', track: tid, insert: { device: 'test.throws' }, ref: 'fx' }, { by: 'you' });
      const fxId = r.created.fx;
      const engine = E.createEngine(store), errs = [];
      engine.on('error', (e) => errs.push(e.message));
      await engine.start(); await engine.settled();
      const inst = engine.instance(tid, fxId);
      out.standIn = !!(inst && inst.fallback);
      out.reported = errs.filter((m) => /test\.throws/.test(m) && /a test build that throws/.test(m));
      await engine.ctx.close();
      // the gate's worklet module failing once: a 'worklet' failure, then the next build loads it
      const { WORKLETS } = await import('/app/src/devices/guitar/gear/index.js');
      const c = new AudioContext(), add = c.audioWorklet.addModule.bind(c.audioWorklet);
      let failed = 0;
      c.audioWorklet.addModule = (u, o) => (String(u) === WORKLETS['clawd-gate'] && !failed++ ? Promise.reject(new Error('a blip')) : add(u, o));
      const a = await R.instantiate(c, 'pedal.gate', { uid: 'wk1' });
      out.first = await a.ready.then(() => 'resolved', (e) => failureCode(e));
      a.dispose();
      const b = await R.instantiate(c, 'pedal.gate', { uid: 'wk2' });
      out.second = await b.ready.then(() => 'resolved', (e) => failureCode(e));
      out.gateNode = !!(b.device && b.device.node);
      b.dispose();
      // 50 amp swaps: nothing an amp starts outlives it (the graph amps' wow oscillator didn't, once: docs/DEVICES.md)
      const running = new Set(), mkOsc = c.createOscillator;
      c.createOscillator = function () { const o = mkOsc.call(c), st = o.start, sp = o.stop; o.start = (...x) => { running.add(o); return st.apply(o, x); }; o.stop = (...x) => { running.delete(o); return sp.apply(o, x); }; return o; };
      const amps = R.listDevices({ cat: 'amp' }).filter((d) => d.id.startsWith('amp.')).map((d) => d.id);
      let cur = null;
      for (let k = 0; k < 50; k++) {
        const next = await R.instantiate(c, amps[k % amps.length], { uid: 'swap' + k }); await next.ready;
        if (cur) cur.dispose();
        cur = next;
      }
      out.whileOne = running.size;
      cur.dispose();
      out.after = running.size;
      await sleep(10); await c.close();
    } finally { console.warn = warn; }
    return out;
  });
  t.ok(fail.code === 'threw' && fail.standIn && fail.reported.length > 0, `a device whose build throws rejects ready with 'threw' (${fail.code}), and the engine plays its stand-in (${fail.standIn}) and says so (${fail.reported[0] || 'no error report'})`);
  t.ok(fail.first === 'worklet' && fail.second === 'resolved' && fail.gateNode, `the Snapper with its worklet failing to load once is a 'worklet' failure (${fail.first}), and the next build loads it (${fail.second}, gate ${fail.gateNode ? 'in' : 'missing'})`);
  t.ok(fail.whileOne === 0 && fail.after === 0, `50 amp swaps leave no oscillator running, while the last one plays (${fail.whileOne}) or once it's gone (${fail.after}): a kernel amp starts none`);

  const pageErrors = errors;
  t.ok(!pageErrors.length, `no page errors in the audio checks${pageErrors.length ? ': ' + pageErrors.slice(0, 3).join(' | ') : ''}`);
  await close();
}
await looks;
t.done();

// ---------------------------------------------------------------------------------------------------- faces
async function faces() {
  {
    const width = 1440;
    const { page, errors, close } = await open('/app/gallery.html', { width, height: 900 });
    const missing404 = [];
    page.on('response', (r) => { if (r.status() === 404) missing404.push(r.url()); });
    await page.waitForFunction(() => window.__gallery && window.__gallery.ready, null, { timeout: 60000 });
    const g = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.g-card')];
      const noFace = cards.filter((c) => !c.querySelector('.ewf')).map((c) => c.dataset.id);
      const kinds = {}; for (const f of document.querySelectorAll('.ewf')) kinds[f.dataset.face] = (kinds[f.dataset.face] || 0) + 1;
      const sliders = document.querySelectorAll('.ewf [role="slider"]').length, unlabeled = [...document.querySelectorAll('.ewf [role="slider"]')].filter((s) => !s.getAttribute('aria-label') || !s.getAttribute('aria-valuetext')).length;
      const badges = [...document.querySelectorAll('.ewf-by')].map((b) => b.textContent);
      return { cards: cards.length, devices: window.__gallery.devices, noFace, kinds, sliders, unlabeled, badges };
    });
    t.ok(g.cards === g.devices && !g.noFace.length, `${width}px: gallery.html draws a face for all ${g.devices} devices (${Object.entries(g.kinds).map(([k, n]) => n + ' ' + k).join(', ')})`);
    t.ok(g.sliders > 400 && !g.unlabeled, `${width}px: ${g.sliders} controls are ARIA sliders with a label and a valuetext`);
    t.ok(g.badges.some((b) => /Claude/.test(b)) && g.badges.some((b) => /\byou\b/i.test(b)), `${width}px: agent-written devices are signed with their author's byline (${[...new Set(g.badges)].join(', ')})`);
    {
      // interact: a knob by keys and double-click, a lever, the footswitch, a drag
      const k = await page.evaluate(async () => {
        const card = document.querySelector('.g-card[data-id="pedal.drive"]'), dial = card.querySelector('.kn-dial'), out = card.querySelector('.g-val');
        const v0 = +dial.getAttribute('aria-valuenow');
        dial.focus(); dial.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); dial.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
        const v1 = +dial.getAttribute('aria-valuenow'), said = out.textContent;
        dial.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        const v2 = +dial.getAttribute('aria-valuenow');
        const sw = card.querySelector('.pd-sw'), pd = card.querySelector('.pd'), on0 = pd.classList.contains('on'); sw.click(); const on1 = pd.classList.contains('on');
        const lever = document.querySelector('.g-card[data-id="pedal.clamocd"] .ms-b'), lv0 = lever.getAttribute('aria-valuetext'); lever.click(); const lv1 = lever.getAttribute('aria-valuetext');
        const pw = document.querySelector('.g-card[data-id="amp.punk"] .amp-pwr'), p0 = pw.getAttribute('aria-pressed'); pw.click(); const p1 = pw.getAttribute('aria-pressed');
        const txt = document.querySelector('.g-card[data-id="pedal.delay"] .kn-dial').getAttribute('aria-valuetext');
        return { v0, v1, v2, said, on0, on1, lv0, lv1, p0, p1, txt };
      });
      t.ok(k.v1 > k.v0 && k.v2 === k.v0 && /drive = /.test(k.said), `a knob turns with the keys (${k.v0} -> ${k.v1}, "${k.said}") and double-click puts it back (${k.v2})`);
      t.ok(k.on0 !== k.on1 && k.lv0 !== k.lv1 && k.p0 !== k.p1, `the footswitch stomps (${k.on0} -> ${k.on1}), a lever flips (${k.lv0} -> ${k.lv1}), the amp's power switches (${k.p0} -> ${k.p1})`);
      t.ok(k.txt === '1/8.', `valuetext comes from the param's fmt (the delay's TIME reads "${k.txt}")`);
      const dial = await page.$('.g-card[data-id="pedal.fuzz"] .kn-dial');
      await dial.scrollIntoViewIfNeeded();
      const box = await dial.boundingBox(), before = await dial.getAttribute('aria-valuenow');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y - 40, { steps: 5 }); await page.mouse.up();
      const after = await dial.getAttribute('aria-valuenow'), said = await page.$eval('.g-card[data-id="pedal.fuzz"] .g-val', (e) => e.textContent);
      t.ok(+after > +before && !/…/.test(said), `dragging a knob up turns it up (${before} -> ${after}) and lets go with a commit ("${said}")`);
    }
    // (a device library that isn't there yet is a 404 the gallery skips on purpose)
    const real = errors.filter((e) => !/status of 404/.test(e) || missing404.some((u) => !/\/devices\/builtin\//.test(u)));
    t.ok(!real.length, `${width}px: no page errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}${missing404.length ? ' (skipped: ' + missing404.map((u) => u.replace(/^.*\/app\//, '')).join(', ') + ')' : ''}`);
    await close();
  }
}
