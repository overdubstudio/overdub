// The live room's fakes [tools; frozen after the foundation] (docs/research/LIVE-ROOM-MODE.md §11): a guitar, a voice
// and the rest, synthesized and seeded (never Math.random), so a check knows exactly what was played and when. Node
// checks use the buffers; a page check writes them to a WAV that Chromium plays as the input (tools/pw.js open's
// fakeAudio, --use-file-for-fake-audio-capture), which nothing sends to a speaker (--mute-audio).
//
//   SR                                    48000
//   rng(seed) -> () => [0, 1)             the seeded generator every fake draws from
//   riffDI(riff, { passes, bpm, seed, jitter, solid, fills, peak, sr }) -> { buf, notes }
//       a riff's DI: plucked strings (Karplus-Strong), a fifth over each note when riff.chord (power chords), peaks at
//       `peak` dBFS (-12: as an interface brings a guitar in). riff: { bpm, beats, chord?, fill?, notes: [[beat, midi,
//       held beats (0 or none: a palm-muted chug)]] }; jitter: how far off each note is (s), solid: every 1 right on
//       it, fills: that many notes from riff.fill on its free sixteenths, new each pass. notes: what was played,
//       [{ t (s), p, d (s) }]
//   riffOf(riff, { bpm }) -> { n, bpm, root, notes: [{ t (beats), p, d (beats) }] }   the riff as the band takes one
//       (core/liveroom/band.js bandFor): what a read of it would give, exactly
//   strum(chords, { bpm, seed, pattern, peak, sr }) -> { buf, strums }
//       an acoustic guitar strummed: chords [{ beat, notes: [midi, low to high], beats }], each bar strummed on
//       `pattern` (beats in the bar; down on the beat, up between), the strings 6-12 ms apart. strums: [{ t (s), chord }]
//   piezo(chords, { bpm, seed, pattern, peak, sr }) -> { buf, strums }
//       the same strum as a piezo pickup hears it: thin under 200 Hz, a honk at 1.4 kHz, a glassy top, a click on every
//       pick attack (the front room's pickup, core/liveroom/guitar/acoustic.js)
//   voice(notes, { bpm, seed, vowel, peak, sr }) -> { buf, notes }
//       a voice: a seeded glottal pulse (a little jitter, a slow vibrato) through three formants. notes: [[beat, midi,
//       beats]]; vowel: 'a' | 'e' | 'i' | 'o' | 'u'
//   mix(parts, { peak, length }) -> Float32Array   parts [{ buf, at (s), gain (dB) }] summed (peak: normalized to it)
//   stereo(left, right, { sr }) -> { sr, channels: [left, right] }   an interface's inputs 1 and 2, padded to one length
//   session(script) -> { wav: { sr, channels }, timeline }
//       a whole session for one WAV, on one clock: script { bpm, meter: [4, 4], lead (s before bar 1), tail (s), sr,
//       channels (1 or 2), parts: [{ kind: 'riff', riff, bar, passes, seed, jitter, channel, gain } | { kind: 'strum',
//       chords, bar, channel, gain } | { kind: 'voice', notes, bar, channel, gain }] } (bar: 1 is the song's first).
//       timeline: { bar1 (s into the file), spb, bpb, parts: [{ kind, bar, at (s), length (s), notes }] }, so a check
//       lines the file up with the count (harness.js alignCount) and knows where each note should land
//   writeWav(file, wav, sr?) -> file      16-bit PCM, any number of channels: wav a Float32Array or { sr, channels }
//   twoDevices(opts)                      a page init script (openRoom's init: [twoDevices, opts]): two inputs, as a
//       MacBook with a Scarlett plugged in has (docs/research/SINGING-SHEET.md §4.3). The interface is Chromium's fake
//       capture (the WAV the check plays), renamed "Scarlett Solo USB" (the browser's default entry "Default - Scarlett
//       Solo USB"; its other fake inputs left out); beside it a built-in mic, "MacBook Pro Microphone" (id
//       'fake-builtin-mic', kind 'mic' by input/audioin.js inputKind), whose getUserMedia is a sung line made in the
//       page (a seeded glottal buzz through two formants, phrases of 3.2 s with 1.2 s rests, looping), peaking at
//       micPeak dBFS (−18: a built-in mic's level), one channel, the voice processing reported off. opts: { iface, mic,
//       micPeak, out (an output's name to list as the default output: 'External Headphones'; '' leaves the outputs as
//       they are) }. window.__twoDevices = { opens: [the deviceId each getUserMedia asked for, 'default' for none],
//       mic: how many times the built-in mic opened }

import fs from 'node:fs';
import path from 'node:path';

export const SR = 48000;

export function rng(seed = 1) {
  let s = Math.abs(Math.floor(seed)) % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const dbToGain = (db) => 10 ** (db / 20);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
function normalize(buf, peak) {
  let pk = 0;
  for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i]));
  if (pk > 0 && peak != null) { const g = dbToGain(peak) / pk; for (let i = 0; i < buf.length; i++) buf[i] *= g; }
  return buf;
}
// a plucked string into buf: Karplus-Strong, seeded, with a short fade at its end
function pluck(buf, sr, rnd, midi, t, dur, amp, damp) {
  const N = Math.max(2, Math.round(sr / midiHz(midi))), line = Float32Array.from({ length: N }, () => rnd() * amp);
  const a = Math.round(t * sr), b = Math.min(buf.length, a + Math.round(dur * sr)), fade = Math.round(sr * 0.01);
  for (let i = Math.max(0, a), k = 0; i < b; i++) { const y = line[k]; line[k] = 0.5 * (y + line[(k + 1) % N]) * damp; k = (k + 1) % N; buf[i] += y * (i > b - fade ? (b - i) / fade : 1); }
}
function withFills(riff, n, r) {
  const taken = new Set(riff.notes.map(([b]) => Math.round(b * 4))), free = [], out = [...riff.notes];
  for (let q = 2; q < riff.beats * 4 - 1; q++) if (!taken.has(q)) free.push(q);
  for (let j = 0; j < n && free.length; j++) out.push([free.splice(Math.floor(r() * free.length), 1)[0] / 4, riff.fill[Math.floor(r() * riff.fill.length)]]);
  return out;
}

export function riffDI(riff, { passes = 4, bpm = riff.bpm, seed = 11, jitter = 0.004, solid = false, fills = 0, peak = -12, sr = SR, tail = 0.5 } = {}) {
  const r = rng(seed), rnd = () => r() * 2 - 1, spb = 60 / bpm;
  const buf = new Float32Array(Math.round((passes * riff.beats * spb + tail) * sr)), notes = [];
  for (let k = 0; k < passes; k++) {
    for (const [b, p, d] of fills ? withFills(riff, fills, r) : riff.notes) {
      const t = (k * riff.beats + b) * spb + (k + b > 0 && !(solid && b === 0) ? rnd() * jitter : 0), dur = d ? d * spb : 0.18;
      pluck(buf, sr, rnd, p, t, dur, 0.4, d ? 0.996 : 0.985);
      if (riff.chord) pluck(buf, sr, rnd, p + 7, t + 0.004, dur, 0.25, d ? 0.996 : 0.985);
      notes.push({ t, p, d: dur });
    }
  }
  for (let i = 0; i < buf.length; i++) buf[i] += rnd() * 0.0003;
  return { buf: normalize(buf, peak), notes: notes.sort((a, b) => a.t - b.t) };
}

export function riffOf(riff, { bpm = riff.bpm } = {}) {
  const low = riff.notes.reduce((m, [, p]) => Math.min(m, p), Infinity);
  return { n: riff.beats, bpm, root: riff.root ?? ((low % 12) + 12) % 12, notes: riff.notes.map(([t, p, d]) => ({ t, p, d: d || 0.25 })) };
}

export function strum(chords, { bpm = 96, seed = 5, pattern = [0, 1, 1.5, 2.5, 3, 3.5], bpb = 4, peak = -14, sr = SR, tail = 1 } = {}) {
  const r = rng(seed), rnd = () => r() * 2 - 1, spb = 60 / bpm;
  const end = chords.reduce((m, c) => Math.max(m, c.beat + (c.beats || bpb)), 0);
  const buf = new Float32Array(Math.round((end * spb + tail) * sr)), strums = [];
  chords.forEach((c, ci) => {
    const span = c.beats || bpb;
    for (let bar = 0; bar < span; bar += bpb) {
      for (const at of pattern) {
        if (bar + at >= span - 1e-9) continue;
        const up = Math.abs(at - Math.round(at)) > 1e-6, t = (c.beat + bar + at) * spb + rnd() * 0.006;
        const order = up ? [...c.notes].reverse() : c.notes, gap = 0.006 + r() * 0.006;
        order.forEach((p, i) => pluck(buf, sr, rnd, p, t + i * gap, spb * 0.95, up ? 0.22 : 0.32, 0.9985));
        strums.push({ t, chord: ci, up });
      }
    }
  });
  return { buf: normalize(buf, peak), strums };
}

// a biquad over buf, in place (RBJ's cookbook): 'peak' (gain dB, q), 'highshelf' (gain dB), 'highpass' (q)
function biquad(buf, sr, type, f, { gain = 0, q = 0.707 } = {}) {
  const A = 10 ** (gain / 40), w = (2 * Math.PI * f) / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  else if (type === 'highshelf') { const s = 2 * Math.sqrt(A) * al; b0 = A * (A + 1 + (A - 1) * cs + s); b1 = -2 * A * (A - 1 + (A + 1) * cs); b2 = A * (A + 1 + (A - 1) * cs - s); a0 = A + 1 - (A - 1) * cs + s; a1 = 2 * (A - 1 - (A + 1) * cs); a2 = A + 1 - (A - 1) * cs - s; }
  else { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) { const x = buf[i], y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; buf[i] = y; }
  return buf;
}
// An acoustic plugged in: the strum as a piezo under the saddle hears it (the front room's pickup, core/liveroom/guitar/
// acoustic.js PICKUP_ROOM): thin (the body under 200 Hz mostly gone), quacky (a honk at 1.4 kHz), a glassy top, and a
// click on every pick attack (a short burst, seeded), so its peaks sit higher over its loudness than the mic's do.
//   piezo(chords, { bpm, seed, pattern, bpb, peak, sr, tail }) -> { buf, strums }   strum()'s arguments and result
export function piezo(chords, { seed = 5, peak = -14, sr = SR, ...o } = {}) {
  const s = strum(chords, { ...o, seed, sr, peak: null });
  const buf = s.buf;
  biquad(buf, sr, 'highpass', 200, { q: 0.6 });
  biquad(buf, sr, 'peak', 1400, { gain: 9, q: 1.4 });
  biquad(buf, sr, 'highshelf', 5000, { gain: 4 });
  let pk = 0;
  for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i]));
  const r = rng(seed + 101), n = Math.round(sr * 0.003);
  for (const st of s.strums) {
    const a = Math.round(st.t * sr), amp = pk * (st.up ? 0.5 : 0.8);
    for (let i = 0; i < n && a + i < buf.length; i++) buf[a + i] += (r() * 2 - 1) * amp * Math.exp(-i / (n / 4));
  }
  return { buf: normalize(buf, peak), strums: s.strums };
}

const FORMANTS = { a: [800, 1150, 2900], e: [400, 1700, 2600], i: [300, 2200, 3000], o: [450, 800, 2830], u: [325, 700, 2530] };
export function voice(notes, { bpm = 90, seed = 3, vowel = 'a', peak = -16, sr = SR, tail = 0.5 } = {}) {
  const r = rng(seed), spb = 60 / bpm;
  const end = notes.reduce((m, [b, , d]) => Math.max(m, b + d), 0);
  const buf = new Float32Array(Math.round((end * spb + tail) * sr)), out = [];
  const F = FORMANTS[vowel] || FORMANTS.a, BW = [80, 90, 120];
  for (const [b, p, d] of notes) {
    const t0 = b * spb + (r() * 2 - 1) * 0.01, dur = d * spb * 0.92, a = Math.round(t0 * sr), n = Math.round(dur * sr), f0 = midiHz(p);
    // the source: a pulse train with a little jitter and a slow vibrato, its harmonics falling off
    const src = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const vib = 1 + 0.004 * Math.sin((2 * Math.PI * 5.2 * i) / sr), f = f0 * vib * (1 + (r() * 2 - 1) * 0.002);
      ph += f / sr;
      if (ph >= 1) ph -= 1;
      src[i] = 1 - 2 * ph;
    }
    // three formants (two-pole resonators), in parallel
    const y = new Float32Array(n);
    F.forEach((fc, k) => {
      const R = Math.exp((-Math.PI * BW[k]) / sr), c1 = 2 * R * Math.cos((2 * Math.PI * fc) / sr), c2 = -R * R, g = (1 - R) * (k === 0 ? 1 : 0.6 / k);
      let y1 = 0, y2 = 0;
      for (let i = 0; i < n; i++) { const v = g * src[i] + c1 * y1 + c2 * y2; y2 = y1; y1 = v; y[i] += v; }
    });
    const att = Math.round(sr * 0.03), rel = Math.round(sr * 0.06);
    for (let i = 0; i < n && a + i < buf.length; i++) buf[a + i] += y[i] * Math.min(1, i / att, (n - i) / rel);
    out.push({ t: t0, p, d: dur });
  }
  return { buf: normalize(buf, peak), notes: out };
}

export function mix(parts, { peak = null, length = 0, sr = SR } = {}) {
  const n = Math.max(length, ...parts.map((x) => Math.round((x.at || 0) * sr) + x.buf.length));
  const out = new Float32Array(n);
  for (const x of parts) {
    const a = Math.round((x.at || 0) * sr), g = dbToGain(x.gain || 0);
    for (let i = 0; i < x.buf.length && a + i < n; i++) if (a + i >= 0) out[a + i] += x.buf[i] * g;
  }
  return peak == null ? out : normalize(out, peak);
}

export function stereo(left, right, { sr = SR } = {}) {
  const n = Math.max(left.length, right.length), L = new Float32Array(n), R = new Float32Array(n);
  L.set(left); R.set(right);
  return { sr, channels: [L, R] };
}

export function session({ bpm = 120, meter = [4, 4], lead = 1, tail = 2, sr = SR, channels = 1, parts = [] } = {}) {
  const bpb = (meter[0] * 4) / meter[1], spb = 60 / bpm, barAt = (bar) => lead + (bar - 1) * bpb * spb;
  const lanes = Array.from({ length: channels }, () => []), timeline = { bar1: lead, spb, bpb, parts: [] };
  for (const part of parts) {
    const at = barAt(part.bar ?? 1);
    let made = null;
    if (part.kind === 'riff') made = riffDI(part.riff, { passes: part.passes ?? 2, bpm, seed: part.seed ?? 11, jitter: part.jitter ?? 0.004, solid: !!part.solid, fills: part.fills || 0, peak: part.peak ?? -12, sr, tail: 0 });
    else if (part.kind === 'strum') { const s = strum(part.chords, { bpm, seed: part.seed ?? 5, pattern: part.pattern, bpb, peak: part.peak ?? -14, sr, tail: 0 }); made = { buf: s.buf, notes: s.strums }; }
    else if (part.kind === 'voice') made = voice(part.notes, { bpm, seed: part.seed ?? 3, vowel: part.vowel, peak: part.peak ?? -16, sr, tail: 0 });
    else continue;
    lanes[Math.min(channels - 1, part.channel || 0)].push({ buf: made.buf, at, gain: part.gain || 0 });
    timeline.parts.push({ kind: part.kind, bar: part.bar ?? 1, at, length: made.buf.length / sr, notes: made.notes.map((x) => ({ ...x, t: x.t + at })) });
  }
  const end = Math.max(Math.round((lead + tail) * sr), ...lanes.flat().map((x) => Math.round(x.at * sr) + x.buf.length + Math.round(tail * sr)));
  return { wav: { sr, channels: lanes.map((l) => mix(l, { length: end, sr })) }, timeline };
}

export function writeWav(file, wav, sr = SR) {
  const W = wav instanceof Float32Array ? { sr, channels: [wav] } : wav, ch = W.channels, nc = ch.length, n = Math.max(...ch.map((c) => c.length));
  const b = Buffer.alloc(44 + n * nc * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * nc * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(nc, 22);
  b.writeUInt32LE(W.sr, 24); b.writeUInt32LE(W.sr * nc * 2, 28); b.writeUInt16LE(nc * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * nc * 2, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[c][i] || 0)) * 32767), 44 + (i * nc + c) * 2);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, b);
  return file;
}

export function twoDevices(o) {
  const opt = Object.assign({ iface: 'Scarlett Solo USB', mic: 'MacBook Pro Microphone', micId: 'fake-builtin-mic', micGroup: 'fake-builtin', micPeak: -18, out: '' }, o || {});
  const log = (window.__twoDevices = { opens: [], mic: 0 });
  const dev = (deviceId, groupId, kind, label) => ({ deviceId, groupId, kind, label, toJSON() { return { deviceId, groupId, kind, label }; } });
  try {
    const rename = (l) => (/fake default/i.test(l) ? `Default - ${opt.iface}` : /fake audio input 1/i.test(l) ? opt.iface : l);
    const mine = new WeakSet();
    const P = MediaStreamTrack.prototype;
    const lab = Object.getOwnPropertyDescriptor(P, 'label');
    Object.defineProperty(P, 'label', { configurable: true, get() { if (mine.has(this)) return opt.mic; const l = lab.get.call(this); return this.kind === 'audio' ? rename(l) : l; } });
    const gs = P.getSettings, gc = P.getCapabilities, ac = P.applyConstraints;
    P.getSettings = function () { const x = gs.call(this); return mine.has(this) ? { ...x, deviceId: opt.micId, groupId: opt.micGroup, channelCount: 1, sampleRate: 48000, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : x; };
    P.getCapabilities = function () { return mine.has(this) ? { channelCount: { min: 1, max: 1 } } : gc ? gc.call(this) : {}; };
    P.applyConstraints = function (c) { return mine.has(this) ? Promise.resolve() : ac.call(this, c); };
    const en = MediaDevices.prototype.enumerateDevices;
    MediaDevices.prototype.enumerateDevices = async function () {
      const out = [];
      let outputs = 0;
      for (const d of await en.call(this)) {
        if (d.kind === 'audioinput') { if (!/fake audio input [2-9]/i.test(d.label)) out.push(dev(d.deviceId, d.groupId, d.kind, rename(d.label))); continue; }
        if (d.kind === 'audiooutput' && opt.out) { outputs++; out.push(dev(d.deviceId, d.groupId, d.kind, d.deviceId === 'default' ? `Default - ${opt.out}` : opt.out)); continue; }
        out.push(d);
      }
      out.push(dev(opt.micId, opt.micGroup, 'audioinput', opt.mic));
      if (opt.out && !outputs) out.push(dev('default', 'fake-out', 'audiooutput', `Default - ${opt.out}`));
      return out;
    };
    // the built-in mic: a sung line made here, seeded, looping
    let buf = null;
    function line(sr) {
      const n = Math.round(4.4 * sr), x = new Float32Array(n);
      let s = 7;
      const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const notes = [[0, 0.7, 220], [0.75, 1.5, 247], [1.55, 2.4, 262], [2.45, 3.2, 247]];
      const F = [[700, 90], [1150, 110]];
      for (const [t0, t1, f0] of notes) {
        const a = Math.round(t0 * sr), b = Math.round(t1 * sr);
        const src = new Float32Array(b - a);
        let ph = 0;
        for (let i = 0; i < src.length; i++) { ph += (f0 * (1 + 0.004 * Math.sin((2 * Math.PI * 5 * i) / sr)) * (1 + (r() * 2 - 1) * 0.002)) / sr; if (ph >= 1) ph -= 1; src[i] = 1 - 2 * ph; }
        for (const [fc, bw] of F) {
          const R = Math.exp((-Math.PI * bw) / sr), c1 = 2 * R * Math.cos((2 * Math.PI * fc) / sr), c2 = -R * R, g = 1 - R;
          let y1 = 0, y2 = 0;
          for (let i = 0; i < src.length; i++) { const v = g * src[i] + c1 * y1 + c2 * y2; y2 = y1; y1 = v; const env = Math.min(1, i / (0.03 * sr), (src.length - i) / (0.06 * sr)); x[a + i] += v * env; }
        }
      }
      let pk = 0;
      for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(x[i]));
      const k = pk ? 10 ** (opt.micPeak / 20) / pk : 0;
      for (let i = 0; i < n; i++) x[i] *= k;
      return x;
    }
    function micStream() {
      const ctx = new AudioContext({ sampleRate: 48000 });
      if (!buf) { buf = ctx.createBuffer(1, Math.round(4.4 * 48000), 48000); buf.copyToChannel(line(48000), 0); }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const dest = ctx.createMediaStreamDestination();
      dest.channelCount = 1;
      src.connect(dest);
      src.start();
      ctx.resume?.();
      const t = dest.stream.getAudioTracks()[0];
      mine.add(t);
      t.addEventListener?.('ended', () => { try { ctx.close(); } catch { /* gone */ } });
      const stop = t.stop.bind(t);
      t.stop = () => { stop(); try { ctx.close(); } catch { /* gone */ } };
      return dest.stream;
    }
    const um = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = async function (c) {
      const a = c && c.audio, id = a && typeof a === 'object' && a.deviceId ? (typeof a.deviceId === 'string' ? a.deviceId : a.deviceId.exact || a.deviceId.ideal || '') : '';
      log.opens.push(String(id || 'default'));
      if (id === opt.micId) { log.mic++; return micStream(); }
      return um.call(this, c);
    };
  } catch (e) { console.warn('twoDevices: the shim', e); }
}
