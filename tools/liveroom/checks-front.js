// The live room's checks: the front room's setup [guitar room] (core/liveroom/guitar/acoustic.js SOURCES, planAcousticSource,
// planAcousticVoice; front-level.js; ui/liveroom/guitar/front.js; docs/ARCHITECTURE.md "The guitar room"). Run by
// tools/liveroom-test.js (ONLY=front), whose header says what a checks module exports.
//   Node: each answer is one step by you and undoes exactly (the pickup's board, Slide Rule whole and the faders; the
//     Voice track on input 1 and the guitars on input 2, and back); refused once there's a take, or while the voice has
//     one (saying it stays as recorded); a loaded song keeps both fields; the level from your playing reads the
//     calibration fakes (eight seconds of each, as the analyser hands them over) within 1 dB of the true peak the faders
//     were measured at, leaves a slap out, sets the faders (one step, capped at 12 dB), says what to do with the gain
//     when it's too quiet (at most 30 dB), clipped or silent, and to play right through when only one or two of the
//     eight seconds had you in them; the tuner's low
//     cut stays the front room's; Getting started's front room words say what's there (no amp, no head or cab stops);
//     every word here keeps the room's copy rules
//   LEVELS (muted Chromium: the pedals are graph devices): a pickup strum (fake.js piezo) at a −9 dBFS peak through the
//     pickup board at PICKUP_DB reads the take level (−17 LUFS, within 1 LU); a sung line at −9 through the Voice's
//     chain at VOICE_DB sits VOICE_OVER over it (within 1 LU); end to end, a strum played softer (−14) or hotter (−5),
//     mic'd or on the pickup, lands within 1 LU of the take level, and a sung line VOICE_OVER over it, at the fader
//     planLevel sets from readPlaying's reading of its first eight seconds
//   muted Chromium (a stereo fake: a sung line on input 1, a pickup strum on input 2): the door's walk-in brings the
//     setup up (Mic'd and No already picked); P and Y are one step each by you; L listens eight seconds and sets the
//     faders, one step, saying the peaks; Enter closes it, O on the stage opens it, the header says Pickup · singing;
//     the LEVEL button sits on the input meter; a tuning on the tuner keeps the pickup's low cut; Getting started's
//     Plug in asks both (Mic'd there is one step), Your sound says no amp, the tour starts at the spot; with a take, P
//     and N are refused and nothing moves; no page errors. Screenshots tools/.out/liveroom/front-*.png
//   Singing over the guitar (docs/research/SINGING-SHEET.md §4.1, §4.3): LEVELS: a sung line at a built-in mic's −18
//     dBFS through the Voice track 'over' makes, at VOICE_MIC_DB, sits VOICE_OVER over the take level (within 1 LU);
//     sung at −24 and −14 (a built-in mic's range), Sing a line's fader (readPlaying, planLevel) lands it there too. Muted Chromium, the
//     two-device shim (fake.js twoDevices): with a take, the setup offers Over the guitar (V: one step by you); the
//     voice's mic lists the MacBook's pressed and the Scarlett's input 1 (a press is this browser's, gprefs.voiceInput);
//     S sings a line into the built-in mic for eight seconds and sets the Voice's fader, one step, the input back on
//     the Scarlett after. Screenshots tools/.out/liveroom/front-over*.png
import path from 'node:path';
import { openRoom, press, history } from './harness.js';
import { strum, piezo, voice, mix, stereo, SR, writeWav, twoDevices } from './fake.js';
import { NEVER } from './checks-copy.js';
import { createProject, cleanProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import '../../app/src/devices/builtin/index.js';

export const name = 'front';
export const pages = true;

const W = '../../app/src/';
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));
const J = (x) => JSON.stringify(x);
const song = (p) => { const { meta: _m, ...rest } = JSON.parse(J(p)); return J(rest); };

// the strum in 3/4 at 92 (checks-acoustic.js's: open chords, five strums a bar)
const V = { G: [43, 47, 50, 55, 59, 67], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66], Em: [40, 47, 52, 55, 59, 64] };
const CHORDS = ['G', 'C', 'D', 'G', 'Em', 'C', 'D', 'G'].map((c, i) => ({ beat: i * 3, notes: V[c], beats: 3 }));
const STRUM = { bpm: 92, seed: 61, bpb: 3, pattern: [0, 1, 1.5, 2, 2.5], tail: 1 };
const micStrum = (peak) => strum(CHORDS, { ...STRUM, peak }).buf;
const pickupStrum = (peak) => piezo(CHORDS, { ...STRUM, peak }).buf;
// a sung line over the same eight bars: three phrases, seeded, on two vowels
const PHRASES = [
  { at: 0, vowel: 'a', notes: [[0, 62, 1], [1, 64, 1], [2, 67, 1.5], [4, 66, 1], [5, 64, 2]] },
  { at: 9, vowel: 'o', notes: [[0, 62, 1], [1, 64, 1], [2, 62, 1], [3, 59, 2], [5, 57, 1.5]] },
  { at: 18, vowel: 'a', notes: [[0, 64, 1], [1, 67, 1], [2, 69, 2], [4, 67, 1.5]] },
];
// the level check's frames, as input/audioin.js levels() hands them to ui/liveroom/guitar/front.js: 60 a second, each
// the peak of the analyser's last 2048 samples, dBFS; `ms` of them from `start` seconds into the fake
function framesOf(buf, { start = 0, ms = 8000 } = {}) {
  const out = [];
  for (let t = 0; t < ms; t += 1000 / 60) {
    const end = Math.round((start + t / 1000) * SR);
    let m = 0;
    for (let i = Math.max(0, end - 2048); i < Math.min(buf.length, end); i++) m = Math.max(m, Math.abs(buf[i]));
    out.push({ t, db: [20 * Math.log10(m + 1e-12)] });
  }
  return out;
}
const truePeak = (b) => { let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); return 20 * Math.log10(m); };
function sung(peak) {
  const spb = 60 / 92;
  return mix(PHRASES.map((ph, i) => ({ buf: voice(ph.notes, { bpm: 92, seed: 31 + i, vowel: ph.vowel, peak: -12, tail: 0.3 }).buf, at: ph.at * spb })), { peak, length: Math.round((24 * spb + 1) * SR) });
}

export async function run(T, ctx) {
  /* ---------------------------------------------------------------------------------------- Node */
  const A = await import(W + 'core/liveroom/guitar/acoustic.js');
  const Lv = await import(W + 'core/liveroom/guitar/front-level.js');
  const { rigOf } = await import(W + 'core/liveroom/guitar/rig.js');
  const { TAKE_LEVEL } = await import(W + 'core/liveroom/kitchen-plans.js');
  const plan = await import(W + 'ui/liveroom/guitar/start-plan.js');
  const front = () => {
    const store = createStore(createProject());
    const pl = A.planAcousticRoom(store.get(), {});
    store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
    return store;
  };
  const step = (store, pl) => store.dispatch(pl.ops, { by: 'you', label: pl.label, reason: pl.reason });
  {
    const store = front(), was = song(store.get());
    const pl = A.planAcousticSource(store.get(), 'pickup'), r = step(store, pl), p = store.get(), rig = rigOf(p);
    const eq = p.tracks.find((t) => t.id === p.room.tracks.guitarL).inserts.find((x) => x.device === 'core.eq8');
    const pearl = rig.board.find((s) => s.device === 'pedal.pearl');
    const bands = { body: eq.params.b2_freq, quack: eq.params.b3_freq };
    const ok = r.ok && store.history.length === 2 && store.history.at(-1).by === 'you' && p.room.source === 'pickup' && p.room.stack.id === A.PICKUP_ROOM.id && rig.same && pearl.params.peak === 5
      && eq.params.b2_on === 1 && eq.params.b1_freq === A.PICKUP_EQ.b1_freq && p.tracks.filter((t) => rig.tracks.includes(t.id)).every((t) => t.gain === A.PICKUP_DB);
    store.undo();
    const back = song(store.get()) === was;
    store.redo();
    const pm = A.planAcousticSource(store.get(), 'mic');
    step(store, pm);
    const eq2 = store.get().tracks.find((t) => t.id === p.room.tracks.guitarL).inserts.find((x) => x.device === 'core.eq8');
    T.ok(ok && back && !('b2_on' in eq2.params) && eq2.params.b3_freq === 250,
      `Pickup is one step by you ("${pl.label}", ${pl.ops.length} ops): the pickup board on both guitars (Pearl Press PEAK RED ${pearl?.params.peak}), Slide Rule whole (the body at ${bands.body} Hz, the quack cut at ${bands.quack}), the faders at ${A.PICKUP_DB}; ⌘Z puts the song back exactly; Mic'd puts the mic's Slide Rule back, band 2 gone`);
  }
  {
    const store = front(), was = song(store.get());
    const pl = A.planAcousticVoice(store.get(), 'with'), r = step(store, pl), p = store.get();
    const vt = p.tracks.find((t) => t.id === p.room.tracks.voice), gs = rigOf(p).tracks.map((id) => p.tracks.find((t) => t.id === id));
    const ok = r.ok && p.room.voice === 'with' && vt?.name === 'Voice' && vt.kind === 'audio' && vt.input?.channel === 1 && vt.gain === A.VOICE_DB && gs.every((t) => t.input?.channel === 2)
      && p.tracks.indexOf(vt) < p.tracks.indexOf(gs[0]) && vt.inserts.map((x) => x.device).join() === 'core.eq8,core.comp,pedal.lobsterplate';
    store.undo();
    const back = song(store.get()) === was;
    store.redo();
    const withSong = song(store.get());
    const pn = A.planAcousticVoice(store.get(), 'none');
    step(store, pn);
    const q = store.get();
    const gone = !q.room.tracks.voice && !q.tracks.some((t) => t.name === 'Voice') && rigOf(q).tracks.every((id) => q.tracks.find((t) => t.id === id).input?.channel === 1) && q.room.voice === 'none';
    store.undo();
    const back2 = song(store.get()) === withSong;
    // a take on the voice: it stays
    const vid = store.get().room.tracks.voice;
    store.dispatch([{ type: 'asset.add', asset: { id: 'a_sung', name: 'sung', sr: 48000, duration: 4, channels: 1 } }, { type: 'clip.add', track: vid, clip: { kind: 'audio', start: 0, length: 4, asset: 'a_sung' } }], { by: 'you' });
    const kept = A.planAcousticVoice(store.get(), 'none'), src = A.planAcousticSource(store.get(), 'pickup');
    const loaded = cleanProject(JSON.parse(J(store.get())));
    T.ok(ok && back && gone && back2, `Singing is one step by you ("${pl.label}"): a Voice track before the guitars on input 1 (${vt?.inserts.map((x) => x.device).join(', ')}, at ${A.VOICE_DB} dB), the guitars on input 2; ⌘Z exactly; No takes it out again, the guitars on input 1, and ⌘Z puts it back exactly`);
    T.ok(!!kept.error && !kept.ops.length && !!src.error && !src.ops.length && loaded.room.voice === 'with' && loaded.room.source === undefined,
      `with a take: No is refused ("${kept.error}"), and so is Pickup ("${src.error}"); a loaded song keeps the voice ("${loaded.room.voice}")`);
  }
  {
    // eight seconds: the voice on 1 around −12, the guitar on 2 at −14 with one slap at −4
    const frames = [];
    for (let i = 0; i < 480; i++) frames.push({ t: i * 16.7, db: [-12 - (i % 7), i === 200 ? -4 : -14 - (i % 5)] });
    const reads = Lv.readPlaying(frames);
    const store = front();
    step(store, A.planAcousticVoice(store.get(), 'with'));
    const pl = Lv.planLevel(store.get(), { guitar: reads[1], voice: reads[0] });
    const r = step(store, pl), p = store.get();
    const gl = p.tracks.find((t) => t.id === p.room.tracks.guitarL), vt = p.tracks.find((t) => t.id === p.room.tracks.voice);
    T.ok(reads[1].peak === -14 && reads[1].top === -4 && reads[0].peak === -12 && r.ok && Math.abs(gl.gain - (A.ACOUSTIC_DB + 5)) < 0.05 && Math.abs(vt.gain - Math.round((A.VOICE_DB + A.VOICE_SLOPE * (A.VOICE_PEAK + 12)) * 10) / 10) < 0.05 && /^Your strum peaks at −14 dB, your voice at −12\. The guitars come up 5\.0 dB, the voice up \d\.\d dB\.$/.test(pl.say),
      `the level from your playing: each second's peak (one slap at ${reads[1].top} doesn't set it: ${reads[1].peak}), one step by you, "${pl.say}"`);
    // the same measure as the faders were set from: each calibration fake at a −9 dBFS true peak, eight seconds of it
    // from anywhere in it, reads within 1 dB of −9 (a reading 2 dB low puts the take 2 LU hot)
    const cal = [];
    for (const [k, b] of [['mic', micStrum(-9)], ['pickup', pickupStrum(-9)], ['voice', sung(-9)]]) {
      const reads = [0, 2, 4, 6, 8].map((start) => Lv.readPlaying(framesOf(b, { start }))[0].peak);
      cal.push({ k, ref: k === 'voice' ? A.VOICE_PEAK : A.SOURCES[k].peak, tp: truePeak(b), lo: Math.min(...reads), hi: Math.max(...reads) });
    }
    T.ok(cal.every((x) => Math.abs(x.tp - x.ref) < 0.05 && x.lo >= x.ref - 1 && x.hi <= x.ref + 0.05),
      `the level check reads the measure the faders were set at: ${cal.map((x) => `${x.k} ${f1(x.lo)} to ${f1(x.hi)} dB for a true ${f1(x.tp)}`).join(', ')} (the reference ${cal.map((x) => x.ref).join(', ')})`);
    // played for a second or two of the eight: never 'too quiet' from a silent second; three seconds is enough
    const sparse = [1, 2, 3].map((n) => {
      const fr = [];
      for (let i = 0; i < 480; i++) fr.push({ t: i * 16.7, db: [i * 16.7 < n * 1000 ? -12 : -70] });
      const r = Lv.readPlaying(fr)[0];
      const st = front();
      step(st, A.planAcousticVoice(st.get(), 'with'));
      return { n, r, g: Lv.planLevel(front().get(), { guitar: { ...r, ch: 2 } }), v: Lv.planLevel(st.get(), { guitar: { ch: 2, peak: -9, top: -9, heard: true, seconds: 8 }, voice: r }) };
    });
    const [s1, s2, s3] = sparse;
    T.ok([s1, s2].every((x) => x.r.peak === -12 && x.r.seconds === x.n && !x.g.ops.length && /came in for .* of the eight: too little to set from\. Play right through/.test(x.g.say) && !/too quiet|interface/.test(x.g.say) && x.v.moves.voice === undefined && /your voice came in for .*: sing right through\.$/.test(x.v.say))
      && s3.g.ops.length > 0 && Math.abs(s3.g.moves.guitar - 3) < 0.05,
      `playing for part of the eight seconds: one or two say so and move nothing ("${s2.g.say}"; with the voice, "${s2.v.say}"); three set it (${s3.r.peak} dB, the guitars ${s3.g.moves.guitar > 0 ? 'up' : 'down'} ${s3.g.moves.guitar} dB)`);
    const faint = Lv.planLevel(front().get(), { guitar: { ch: 2, peak: -49, top: -49, heard: true, seconds: 8 } });
    T.ok(new RegExp(`about ${Lv.MAX_TURN} dB`).test(faint.say), `a faint input asks for at most ${Lv.MAX_TURN} dB on the interface's knob ("${faint.say}")`);
    const one = (peak, extra = {}) => Lv.planLevel(front().get(), { guitar: { ch: 2, peak, top: peak, heard: true, clipped: false, ...extra } });
    const quiet = one(-36), clip = one(-1, { clipped: true, top: 0 }), none = one(-90, { heard: false }), capped = one(-25);
    T.ok(!quiet.ops.length && /too quiet/.test(quiet.say) && /up on the interface/.test(quiet.say) && !clip.ops.length && /full scale/.test(clip.say) && /down on the interface/.test(clip.say) && !none.ops.length && /Nothing came in on input 2/.test(none.say)
      && capped.ops.length && capped.moves.guitar === Lv.MAX_MOVE && /as far as they go; turn input 2 up/.test(capped.say),
      `the gain, not the faders: too quiet ("${quiet.say}"), clipped ("${clip.say}"), silent ("${none.say}") move nothing; a quiet one is capped ("${capped.say}")`);
  }
  {
    const store = front();
    const mic = A.lowCutOf(store.get(), 'drop-d');
    step(store, A.planAcousticSource(store.get(), 'pickup'));
    const pick = A.lowCutOf(store.get(), 'drop-d');
    const { lowCut } = await import(W + 'core/liveroom/places.js');
    T.ok(mic === 80 && pick === A.PICKUP_EQ.b1_freq && A.lowCutOf(createProject(), 'drop-c') === lowCut('drop-c'), `a tuning keeps the front room's low cut: ${mic} Hz mic'd, ${pick} Hz on the pickup (the club's for drop C: ${lowCut('drop-c')})`);
  }
  {
    const stops = plan.tourOf('acoustic').map((s) => s.id), club = plan.TOUR.map((s) => s.id);
    const sound = plan.frontSoundSays({ source: 'mic', pedals: ['Pearl Press', 'Lobster Plate'] });
    T.ok(!stops.includes('head') && !stops.includes('cab') && stops[0] === 'spot' && stops.length === club.length - 1 && /No amp/.test(sound) && !/stack|amp,/.test(sound),
      `Getting started in the front room: the tour ${stops.join(', ')} (no amp, no cab); Your sound: "${sound}"`);
  }
  {
    // every word the setup says, to the room's rules (checks-copy.js NEVER; two sentences; a real minus)
    const F = await import(W + 'ui/liveroom/guitar/front.js').catch(() => null);
    const words = [];
    if (F) for (const [k, v] of Object.entries(F.FRONT_WORDS)) words.push([`FRONT_WORDS.${k}`, v]);
    const s0 = front();
    for (const [k, pl] of [['source.pickup', A.planAcousticSource(s0.get(), 'pickup')], ['voice.with', A.planAcousticVoice(s0.get(), 'with')]]) words.push([k, pl.say]);
    step(s0, A.planAcousticSource(s0.get(), 'pickup'));
    words.push(['source.mic', A.planAcousticSource(s0.get(), 'mic').say]);
    step(s0, A.planAcousticVoice(s0.get(), 'with'));
    words.push(['voice.none', A.planAcousticVoice(s0.get(), 'none').say]);
    for (const source of ['mic', 'pickup']) for (const v of ['none', 'with', 'over']) words.push([`inputs.${source}.${v}`, A.inputsWords({ source, voice: v })]);
    for (const pk of [-40, -25, -14, -2]) words.push([`level.${pk}`, Lv.planLevel(s0.get(), { guitar: { ch: 2, peak: pk, top: pk, heard: true }, voice: { ch: 1, peak: pk + 2, top: pk + 2, heard: true } }).say]);
    words.push(['level.clip', Lv.planLevel(s0.get(), { guitar: { ch: 2, peak: -1, top: 0, heard: true, clipped: true } }).say]);
    words.push(['level.sparse', Lv.planLevel(s0.get(), { guitar: { ch: 2, peak: -12, top: -12, heard: true, seconds: 2 }, voice: { ch: 1, peak: -12, top: -12, heard: true, seconds: 1 } }).say]);
    // the refusals once there's a take: what happened and why
    const s1 = front();
    s1.dispatch([{ type: 'asset.add', asset: { id: 'a_w', name: 'w', sr: 48000, duration: 2, channels: 1 } }, { type: 'clip.add', track: s1.get().room.tracks.guitarL, clip: { kind: 'audio', start: 0, length: 3, asset: 'a_w' } }], { by: 'you' });
    words.push(['refused.source', A.planAcousticSource(s1.get(), 'pickup').error], ['refused.voice', A.planAcousticVoice(s1.get(), 'with').error]);
    // singing over the guitar: its step, and Sing a line's words at each kind of reading
    const ov = A.planAcousticVoice(s1.get(), 'over');
    words.push(['voice.over', ov.say]);
    step(s1, ov);
    for (const pk of [-40, -26, -18, -9]) words.push([`sing.${pk}`, Lv.planLevel(s1.get(), { voice: { ch: 1, peak: pk, top: pk, heard: true, seconds: 8 } }).say]);
    words.push(['sing.silent', Lv.planLevel(s1.get(), { voice: { ch: 1, heard: false } }).say], ['sing.clip', Lv.planLevel(s1.get(), { voice: { ch: 1, peak: -1, top: 0, heard: true, clipped: true, seconds: 8 } }).say]);
    for (const w of plan.allWords()) if (/^(FRONT|front|W\.(plugFront|soundMoreFront))/.test(w.id)) words.push([w.id, w.text]);
    const bad = [];
    for (const [id, text] of words) {
      for (const [kind, list] of Object.entries(NEVER)) for (const w of list) if (new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu').test(text)) bad.push(`${id}: "${w}" (${kind})`);
      if ((String(text).match(/[.?](\s|$)/g) || []).length > 2) bad.push(`${id}: more than two sentences`);
      if (/(^|\s)-\d/.test(text) || /!|undefined|NaN/.test(text)) bad.push(`${id}: "${text}"`);
    }
    T.ok(!!F && words.length > 20 && !bad.length, `the setup's words keep the room's copy rules (${words.length} lines)${bad.length ? ': ' + bad.join('; ') : ''}`);
  }

  /* ---------------------------------------------------------------------------------------- LEVELS */
  if (ctx.levels && ctx.pages) {
    const s = await openRoom('/app/?room', { name: 'front-levels' });
    try {
      const bufs = { mic9: micStrum(-9), pick9: pickupStrum(-9), sung9: sung(-9), mic14: micStrum(-14), mic5: micStrum(-5), pick14: pickupStrum(-14), pick5: pickupStrum(-5), sung14: sung(-14), sung5: sung(-5), sung18: sung(-18), sung24: sung(-24), sung14m: sung(-14) };
      // what the level check hears of each: its first eight seconds, as the analyser hands them over (readPlaying)
      const heard = Object.fromEntries(Object.entries(bufs).map(([k, b]) => [k, Lv.readPlaying(framesOf(b))[0]]));
      const peakOf = (b) => { let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); return 20 * Math.log10(m); };
      // (each fake into the page's assets on its own, as base64: a page can't take them all as one JSON array)
      for (const [k, b] of Object.entries(bufs)) {
        await s.E(async ({ k, b64 }) => {
          const bin = atob(b64), u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          await window.overdub.engine.assets.put(`a_front_${k}`, { sr: 48000, channels: [new Float32Array(u8.buffer)] });
        }, { k, b64: Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64') });
      }
      const lv = await s.E(async ({ bufs, heard }) => {
        const o = window.overdub;
        const { createProject } = await import('/app/src/core/project.js');
        const { createStore } = await import('/app/src/core/store.js');
        const A = await import('/app/src/core/liveroom/guitar/acoustic.js');
        const Lv = await import('/app/src/core/liveroom/guitar/front-level.js');
        const M = await import('/app/src/audio/measure.js');
        const { renderProject } = await import('/app/src/engine/render.js');
        const len = 24;
        // one take through the room: the source, the voice, and (read) the faders the level check sets from what it
        // heard of it, readPlaying's own reading, end to end
        async function through(k, { source = 'mic', sing = false, over = false, read = null } = {}) {
          const st = createStore(createProject({ tempo: 92 }));
          st.dispatch(A.planAcousticRoom(st.get(), {}).ops, { by: 'you' });
          st.dispatch([{ type: 'project.set', patch: { meter: [3, 4] } }], { by: 'you' });
          if (source !== 'mic') st.dispatch(A.planAcousticSource(st.get(), source).ops, { by: 'you' });
          if (over) { st.dispatch(A.planAcousticVoice(st.get(), 'over').ops, { by: 'you' }); sing = true; }
          else if (sing) st.dispatch(A.planAcousticVoice(st.get(), 'with').ops, { by: 'you' });
          if (read) { const pl = Lv.planLevel(st.get(), sing ? { voice: { ...read, ch: 1 } } : { guitar: { ...read, ch: 1 } }); st.dispatch(pl.ops, { by: 'you' }); }
          const p0 = st.get(), id = sing ? p0.room.tracks.voice : p0.room.tracks.guitarL;
          st.dispatch([{ type: 'asset.add', asset: { id: `a_front_${k}`, name: k, sr: 48000, duration: bufs[k].n / 48000, channels: 1 } }, { type: 'clip.add', track: id, clip: { kind: 'audio', start: 0, length: len, asset: `a_front_${k}`, name: 'Take 1' } }], { by: 'you' });
          const p = JSON.parse(JSON.stringify(st.get()));
          p.master.inserts = []; p.master.clip = 'clean';
          const m = M.measure(await renderProject(p, { from: 0, to: len, tracks: [id], sr: 48000, tail: 0.5, assets: o.engine.assets }));
          return { lufs: m.lufs, tp: m.truePeak ?? m.peak, gain: st.get().tracks.find((t) => t.id === id).gain, read: read?.peak ?? null };
        }
        const out = {};
        out.mic = await through('mic9');
        out.pickup = await through('pick9', { source: 'pickup' });
        out.voice = await through('sung9', { sing: true });
        for (const [k, source] of [['mic14', 'mic'], ['mic5', 'mic'], ['pick14', 'pickup'], ['pick5', 'pickup']]) out[k] = await through(k, { source, read: heard[k] });
        for (const k of ['sung14', 'sung5']) out[k] = await through(k, { sing: true, read: heard[k] });
        // the voice over the guitar, on the MacBook's mic: at its fader, and from Sing a line's reading
        out.over18 = await through('sung18', { over: true });
        for (const [k, o] of [['sung24', 'over24'], ['sung14m', 'over14']]) out[o] = await through(k, { over: true, read: heard[k] });
        return out;
      }, { bufs: Object.fromEntries(Object.entries(bufs).map(([k, b]) => [k, { n: b.length, peak: Math.round(peakOf(b) * 10) / 10 }])), heard });
      T.ok(Math.abs(lv.mic.lufs - TAKE_LEVEL) <= 1, `mic'd, as it was: a strum peaking at −9 dBFS at ${A.ACOUSTIC_DB} dB reads ${f1(lv.mic.lufs)} LUFS (${TAKE_LEVEL})`);
      T.ok(Math.abs(lv.pickup.lufs - TAKE_LEVEL) <= 1 && lv.pickup.tp < -1, `the pickup's fader is measured: a pickup strum peaking at −9 dBFS through the pickup board at ${A.PICKUP_DB} dB reads ${f1(lv.pickup.lufs)} LUFS (${TAKE_LEVEL}), ${f1(lv.pickup.tp)} dBTP`);
      T.ok(Math.abs(lv.voice.lufs - (TAKE_LEVEL + A.VOICE_OVER)) <= 1 && lv.voice.tp < -1, `the voice's fader is measured: a sung line peaking at −9 dBFS through its chain at ${A.VOICE_DB} dB reads ${f1(lv.voice.lufs)} LUFS, ${f1(lv.voice.lufs - TAKE_LEVEL)} LU over the guitar (${A.VOICE_OVER}), ${f1(lv.voice.tp)} dBTP`);
      const lands = ['mic14', 'mic5', 'pick14', 'pick5'].map((k) => [k, lv[k]]);
      T.ok(lands.every(([, x]) => Math.abs(x.lufs - TAKE_LEVEL) <= 1), `the level from your playing, end to end (eight seconds of each into readPlaying, planLevel's faders, rendered): each lands at the take level: ${lands.map(([k, x]) => `${k} read ${f1(x.read)}, at ${f1(x.gain)} dB reads ${f1(x.lufs)}`).join(', ')} LUFS`);
      const sungs = ['sung14', 'sung5'].map((k) => [k, lv[k]]);
      T.ok(sungs.every(([, x]) => Math.abs(x.lufs - (TAKE_LEVEL + A.VOICE_OVER)) <= 1), `the voice from your singing, end to end: each lands ${A.VOICE_OVER} LU over the take level: ${sungs.map(([k, x]) => `${k} read ${f1(x.read)}, at ${f1(x.gain)} dB reads ${f1(x.lufs)} (${f1(x.lufs - TAKE_LEVEL)} over)`).join(', ')}`);
      T.ok(Math.abs(lv.over18.lufs - (TAKE_LEVEL + A.VOICE_OVER)) <= 1 && lv.over18.tp < -1 && lv.over18.gain === A.VOICE_MIC_DB,
        `the voice over the guitar is measured: a sung line at a built-in mic’s −18 dBFS through the Voice ‘over’ makes, at ${A.VOICE_MIC_DB} dB, reads ${f1(lv.over18.lufs)} LUFS, ${f1(lv.over18.lufs - TAKE_LEVEL)} LU over the take level (${A.VOICE_OVER}), ${f1(lv.over18.tp)} dBTP`);
      const overs = ['over24', 'over14'].map((k) => [k, lv[k]]);
      T.ok(overs.every(([, x]) => Math.abs(x.lufs - (TAKE_LEVEL + A.VOICE_OVER)) <= 1), `Sing a line, end to end: each lands ${A.VOICE_OVER} LU over the take level: ${overs.map(([k, x]) => `${k} read ${f1(x.read)}, at ${f1(x.gain)} dB reads ${f1(x.lufs)} (${f1(x.lufs - TAKE_LEVEL)} over)`).join(', ')}`);
      T.ok(!s.errors.length, `the front room's level renders: no page errors${s.errors.length ? ': ' + s.errors.slice(0, 2).join(' | ') : ''}`);
    } finally { await s.close(); }
  } else T.note('LEVELS=0 or PAGES=0: the front room’s setup level renders skipped');

  if (!ctx.pages) return;
  /* ---------------------------------------------------------------------------------------- muted Chromium */
  // the interface: a sung line on input 1, a pickup strum on input 2 (twice over: the fake loops)
  const two = stereo(mix([{ buf: sung(-12) }, { buf: sung(-12), at: 16 }]), mix([{ buf: pickupStrum(-14) }, { buf: pickupStrum(-14), at: 16 }]));
  const s = await openRoom('/app/?room', { fake: { wav: two }, name: 'front' });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `front-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  const sheetNow = () => E(() => {
    const o = window.overdub, R = document.querySelector('.gr')?.__gr, el = document.querySelector('.gr-sheet[data-sheet="front"]');
    const pressed = [...(el?.querySelectorAll('.gr-fo-o[aria-pressed="true"]') || [])].map((b) => b.firstChild?.textContent);
    return { overlay: R?.gr.overlay || null, shown: !!el && !el.hidden && !!el.offsetParent, pressed, steps: o.store.history.length, last: o.store.history.at(-1)?.label, by: o.store.history.at(-1)?.by };
  });
  // (what the room says, as it says it: the talkback shows a line a while before the next)
  const said = () => E(() => (window.__frontSaid || []).at(-1) || '');
  try {
    // AJ's browser: Getting started done; a visitor's walk-in through the door
    await E(() => {
      localStorage.setItem('overdub:guitar-room', JSON.stringify({ v: 1, countIn: true, gs: { done: true, step: null, skipped: [] } }));
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
      const o = window.overdub;
      const say = o.liveRoom.say.bind(o.liveRoom);
      window.__frontSaid = [];
      o.liveRoom.say = (t, x) => { window.__frontSaid.push(String(t)); return say(t, x); };
      if (o.liveRoom.isOpen()) o.liveRoom.close();
      o.liveRoom.open({ screen: 'door' });
    });
    await page.waitForTimeout(300);
    await press(page, 'Digit4');
    await waitFor(() => document.querySelector('.gr')?.__gr?.gr.overlay === 'front', null, 8000).catch(() => {});
    const walk = await sheetNow();
    await shot('walk-in');
    T.ok(walk.overlay === 'front' && walk.shown && walk.pressed.join() === 'Mic’d,No' && walk.steps === 1, `the door's walk-in into the front room brings the setup up, ${walk.pressed.join(' and ')} already picked (${walk.steps} step: "${walk.last}")`);

    await press(page, 'KeyP');
    const p1 = await sheetNow(), w1 = await said();
    await press(page, 'KeyY');
    await page.waitForTimeout(100);
    const p2 = await sheetNow(), w2 = await said();
    const song1 = await E(() => {
      const p = window.overdub.store.get(), tr = (r) => p.tracks.find((t) => t.id === p.room.tracks[r]);
      return { source: p.room.source, voice: p.room.voice, voiceIn: tr('voice')?.input?.channel, guitarIn: tr('guitarL')?.input?.channel, b2: tr('guitarL')?.inserts.find((x) => x.device === 'core.eq8')?.params.b2_on };
    });
    T.ok(p1.last === 'Guitar: pickup' && p1.by === 'you' && p1.steps === 2 && p2.last === 'Singing with the guitar' && p2.by === 'you' && p2.steps === 3 && p2.pressed.join() === 'Pickup,Yes, with the guitar'
      && song1.source === 'pickup' && song1.voice === 'with' && song1.voiceIn === 1 && song1.guitarIn === 2 && song1.b2 === 1,
      `P and Y: one step each by you ("${p1.last}", "${p2.last}"), the Voice on input ${song1.voiceIn}, the guitars on ${song1.guitarIn}; the talkback: "${w1}" / "${w2}"`);
    await shot('options');

    // the level from your playing
    await E(async () => { const o = window.overdub; await o.engine.start?.(); await o.input.audio.open({ channel: '1', capture: true, monitor: false }); });
    await waitFor(() => window.overdub.input.audio.state.open && window.overdub.input.audio.state.channels >= 2, null, 15000).catch(() => {});
    await page.waitForTimeout(500);
    await press(page, 'KeyL');
    await page.waitForTimeout(1500);
    const mid = await E(() => ({ btn: document.querySelector('.gr-fo-lv')?.textContent, sheet: document.querySelector('.gr-fo-act')?.textContent }));
    await shot('listening');
    await waitFor(() => window.overdub.store.history.at(-1)?.label === 'The level from your playing', null, 15000).catch(() => {});
    const lv = await E(() => {
      const o = window.overdub, p = o.store.get(), tr = (r) => p.tracks.find((t) => t.id === p.room.tracks[r]);
      return { last: o.store.history.at(-1)?.label, by: o.store.history.at(-1)?.by, gl: tr('guitarL')?.gain, gr: tr('guitarR')?.gain, vt: tr('voice')?.gain };
    });
    const w3 = await said();
    const A2 = A;
    T.ok(lv.last === 'The level from your playing' && lv.by === 'you' && lv.gl === lv.gr && Math.abs(lv.gl - (A2.PICKUP_DB + A2.SOURCES.pickup.slope * 5)) <= 1 && Math.abs(lv.vt - (A2.VOICE_DB + A2.VOICE_SLOPE * (A2.VOICE_PEAK + 12))) <= 1 && /^Your strum peaks at −1[345] dB, your voice at −1[123]\./.test(w3) && /LISTENING/.test(mid.btn || ''),
      `L listens eight seconds ("${mid.btn}") and sets the faders, one step by you: the guitars ${f1(lv.gl)} dB (a −14 strum: ${f1(A2.PICKUP_DB + A2.SOURCES.pickup.slope * 5)}), the voice ${f1(lv.vt)} (a −12 line: ${f1(A2.VOICE_DB + A2.VOICE_SLOPE * (A2.VOICE_PEAK + 12))}); "${w3}"`);

    // Enter closes it; O on the stage opens it; the header and the meter
    await press(page, 'Enter');
    const closed = await sheetNow();
    await press(page, 'KeyO');
    const again = await sheetNow();
    const head = await E(() => ({ chip: document.querySelector('.gr-fo-btn')?.textContent, lv: (() => { const b = document.querySelector('.gr-fo-lv'), m = document.querySelector('.gr-r-meter'); if (!b || b.hidden || !m) return null; const r = b.getBoundingClientRect(), q = m.getBoundingClientRect(); return { dx: Math.round(r.left - q.right), dy: Math.round(r.top - q.top) }; })() }));
    await press(page, 'Escape');
    const esc = await sheetNow();
    T.ok(closed.overlay === null && again.overlay === 'front' && esc.overlay === null && /^Pickup · singing/.test(head.chip || '') && !!head.lv && Math.abs(head.lv.dy) < 4 && head.lv.dx > 0 && head.lv.dx < 40,
      `Enter closes the setup, O on the stage opens it, Esc steps back out; the header says "${head.chip}"; LEVEL sits at the end of the input meter (${J(head.lv)})`);
    await shot('stage');

    // the tuner keeps the pickup's low cut
    await E(() => window.overdub.liveRoom.press('cam:tuner'));
    await page.waitForTimeout(700);
    const tuned = await E(async () => {
      const b = [...document.querySelectorAll('.gr-panel[data-target="tuner"] button')].find((x) => /^Drop D$/.test(x.textContent.trim()));
      b?.click();
      await new Promise((r) => setTimeout(r, 100));
      const o = window.overdub, p = o.store.get(), gl = p.tracks.find((t) => t.id === p.room.tracks.guitarL);
      return { clicked: !!b, tuning: p.room.tuning, last: o.store.history.at(-1)?.label, hz: gl.inserts.find((x) => x.device === 'core.eq8')?.params.b1_freq };
    });
    await E(() => window.overdub.liveRoom.press('back'));
    T.ok(tuned.clicked && tuned.tuning === 'drop-d' && tuned.hz === A.PICKUP_EQ.b1_freq, `a tuning on the tuner keeps the front room's low cut ("${tuned.last}": Slide Rule's low cut still ${tuned.hz} Hz)`);

    // Getting started in the front room: Plug in asks the two things; Your sound and the tour say what's there
    const gs = await E(async () => {
      const R = document.querySelector('.gr').__gr, co = () => document.querySelector('.gr-callout');
      const wait = () => new Promise((r) => setTimeout(r, 250));
      R.parts.start.open('plug');
      await wait();
      const plug = { text: co()?.textContent || '', pressed: [...co().querySelectorAll('.gr-fo-o[aria-pressed="true"]')].map((b) => b.firstChild?.textContent), level: !!co().querySelector('.gr-co-level') };
      const n0 = window.overdub.store.history.length;
      [...co().querySelectorAll('.gr-fo-o')].find((b) => b.firstChild?.textContent === 'Mic’d')?.click();
      await wait();
      const mic = { source: window.overdub.store.get().room.source, steps: window.overdub.store.history.length - n0, label: window.overdub.store.history.at(-1)?.label, pressed: [...co().querySelectorAll('.gr-fo-o[aria-pressed="true"]')].map((b) => b.firstChild?.textContent) };
      R.parts.start.open('sound');
      await wait();
      const sound = co()?.querySelector('h2 + p')?.textContent || '';
      R.parts.start.open('tour');
      await wait();
      const first = co()?.querySelector('h2')?.textContent || '', of = co()?.querySelector('.gr-co-small')?.textContent || '';
      R.parts.start.close({});
      return { plug, mic, sound, first, of };
    });
    await shot('gs');
    T.ok(gs.plug.pressed.join() === 'Pickup,Yes, with the guitar' && gs.plug.level && /How it comes in/.test(gs.plug.text) && gs.mic.source === 'mic' && gs.mic.steps === 1 && gs.mic.label === 'Guitar: mic’d' && gs.mic.pressed[0] === 'Mic’d',
      `Getting started's Plug in in the front room asks both (${gs.plug.pressed.join(' and ')} picked), and Mic'd there is one step by you ("${gs.mic.label}")`);
    T.ok(/No amp/.test(gs.sound) && !/stack/.test(gs.sound) && gs.first === 'Your spot' && /of 6$/.test(gs.of), `Getting started says what's in the front room: "${gs.sound}"; the tour starts at "${gs.first}" (${gs.of}: no amp, no cab)`);

    // with a take: refused, plainly, and nothing moves
    await E(() => {
      const o = window.overdub, p = o.store.get();
      o.store.dispatch([{ type: 'asset.add', asset: { id: 'a_front_take', name: 'take', sr: 48000, duration: 2, channels: 1 } }, { type: 'clip.add', track: p.room.tracks.guitarL, clip: { kind: 'audio', start: 0, length: 3, asset: 'a_front_take' } }], { by: 'you', label: 'A take' });
    });
    const n0 = (await history(page)).length;
    await press(page, 'KeyO');
    await press(page, 'KeyP');
    const w4 = await said();
    await press(page, 'KeyN');
    const w5 = await said();
    const locked = await E(() => ({ text: document.querySelector('.gr-sheet[data-sheet="front"]')?.textContent || '', source: window.overdub.store.get().room.source, voice: window.overdub.store.get().room.voice }));
    const n1 = (await history(page)).length;
    await shot('locked');
    await press(page, 'Escape');
    T.ok(n1 === n0 && locked.source === 'mic' && locked.voice === 'with' && w4 === 'The guitar stays mic’d: there’s a take, recorded that way.' && w5 === 'Singing stays on: there’s a take, recorded that way.' && /There’s a take/.test(locked.text),
      `with a take, P and N are refused and nothing moves ("${w4}" / "${w5}")`);
    await E(() => window.overdub.liveRoom.close());
    await page.waitForTimeout(200);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `the front room's setup: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } finally { await s.close(); }
  await singOver(T, ctx, { A });
}

// Singing over the guitar at the setup, on two devices (fake.js twoDevices: a Scarlett, and the MacBook's own mic
// singing a line at −18 dBFS)
async function singOver(T, ctx, { A }) {
  const wav = writeWav(path.join(ctx.out, 'front-over.wav'), { sr: SR, channels: [mix([{ buf: pickupStrum(-14) }, { buf: pickupStrum(-14), at: 16 }])] });
  // (the MacBook's mic sings 3 dB under where the Voice's fader was measured, so Sing a line moves it)
  const s = await openRoom('/app/?room', { fake: wav, name: 'front-over', init: [twoDevices, { micPeak: -21 }] });
  const { page, E } = s;
  const shot = (n) => page.screenshot({ path: path.join(ctx.out, `front-over-${n}.png`) }).catch(() => {});
  const waitFor = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  const sheet = () => E(() => {
    const o = window.overdub, el = document.querySelector('.gr-sheet[data-sheet="front"]'), p = o.store.get(), st = o.input.audio.state;
    const opts = [...(el?.querySelectorAll('.gr-fo-o') || [])].map((b) => ({ text: b.firstChild?.textContent || '', on: b.getAttribute('aria-pressed') === 'true' }));
    const vt = p.tracks.find((t) => t.id === p.room?.tracks?.voice);
    return { overlay: document.querySelector('.gr')?.__gr?.gr.overlay || null, opts, voice: p.room?.voice || 'none', gain: vt?.gain ?? null, steps: o.store.history.length, last: o.store.history.at(-1)?.label, by: o.store.history.at(-1)?.by, pref: JSON.parse(localStorage.getItem('overdub:guitar-room') || '{}').voiceInput ?? null, label: st.label, open: st.open, said: (window.__foSaid || []).at(-1) || '' };
  });
  try {
    await E(() => {
      localStorage.setItem('overdub:guitar-room', JSON.stringify({ v: 1, countIn: true, gs: { done: true, step: null, skipped: [] } }));
      const o = window.overdub, st = o.store;
      window.__foSaid = [];
      const say = o.liveRoom.say.bind(o.liveRoom);
      o.liveRoom.say = (t, x) => { window.__foSaid.push(String(t)); return say(t, x); };
      if (o.liveRoom.isOpen()) o.liveRoom.close();
      return import('/app/src/core/liveroom/guitar/acoustic.js').then((A) => {
        st.dispatch(A.planAcousticRoom(st.get(), {}).ops, { by: 'you' });
        const p = st.get();
        st.dispatch([{ type: 'asset.add', asset: { id: 'a_front_g', name: 'take', sr: 48000, duration: 2, channels: 1 } }, { type: 'clip.add', track: p.room.tracks.guitarL, clip: { kind: 'audio', start: 0, length: 3, asset: 'a_front_g' } }], { by: 'you', label: 'A take' });
        o.liveRoom.open({ screen: 'guitar' });
      });
    });
    await waitFor(() => !!document.querySelector('.gr')?.__gr?.parts?.takes, null, 15000).catch(() => {});
    await E(async () => { const o = window.overdub; await o.engine.start?.(); await o.input.audio.openBest({ role: 'instrument', capture: true }); });
    await press(page, 'KeyO');
    await page.waitForTimeout(200);
    const s0 = await sheet();
    T.ok(s0.overlay === 'front' && s0.opts.some((x) => x.text === 'Over the guitar' && !x.on) && s0.label === 'Scarlett Solo USB', `with a take the setup offers Over the guitar (${s0.opts.map((x) => x.text).join(' · ')}); the guitar on ${s0.label}`);
    await press(page, 'KeyV');
    await waitFor(() => [...document.querySelectorAll('.gr-sheet[data-sheet="front"] .gr-fo-o')].some((b) => /MacBook/.test(b.textContent)), null, 8000).catch(() => {});
    const s1 = await sheet();
    await shot('sheet');
    const mics = s1.opts.filter((x) => /MacBook|input 1/.test(x.text));
    T.ok(s1.voice === 'over' && s1.steps === s0.steps + 1 && s1.last === 'Singing over the guitar' && s1.by === 'you' && s1.gain === A.VOICE_MIC_DB && mics.map((x) => `${x.text}${x.on ? ' (on)' : ''}`).join(', ') === 'Scarlett Solo USB, input 1, MacBook Pro Microphone (on)',
      `V: one step by you (“${s1.last}”), the Voice at ${s1.gain} dB; the voice’s mic: ${mics.map((x) => `${x.text}${x.on ? ' (pressed)' : ''}`).join(', ')}`);
    // the voice's mic: a press is this browser's
    await E(() => [...document.querySelectorAll('.gr-sheet[data-sheet="front"] .gr-fo-o')].find((b) => /input 1/.test(b.textContent))?.click());
    await page.waitForTimeout(200);
    const s2 = await sheet();
    await E(() => [...document.querySelectorAll('.gr-sheet[data-sheet="front"] .gr-fo-o')].find((b) => /MacBook/.test(b.textContent))?.click());
    await page.waitForTimeout(200);
    const s3 = await sheet();
    T.ok(s2.pref?.label === 'Scarlett Solo USB' && s2.pref?.channel === 1 && s2.opts.find((x) => /input 1/.test(x.text))?.on && s3.pref === null && s3.steps === s1.steps,
      `the voice’s mic is this browser’s choice, never the song’s: the Scarlett’s input 1 (${JSON.stringify(s2.pref)}; “${s2.said}”), then the MacBook’s again (${JSON.stringify(s3.pref)})`);
    // S: Sing a line on the built-in mic
    await press(page, 'KeyS');
    await waitFor(() => window.overdub.input.audio.state.label === 'MacBook Pro Microphone', null, 8000).catch(() => {});
    const mid = await sheet();
    await shot('sing');
    await waitFor(() => window.overdub.store.history.at(-1)?.label === 'The level from your playing', null, 20000).catch(() => {});
    await waitFor(() => window.overdub.input.audio.state.label === 'Scarlett Solo USB' && !document.querySelector('.gr')?.__gr?.gr.voiceAway, null, 10000).catch(() => {});
    const s4 = await sheet();
    T.ok(mid.label === 'MacBook Pro Microphone' && s4.last === 'The level from your playing' && s4.by === 'you' && s4.steps === s1.steps + 1 && Math.abs(s4.gain - (A.VOICE_MIC_DB + A.VOICE_MIC_SLOPE * 3)) <= 1 && /^Your voice peaks at −2[012] dB\. The voice comes up/.test(s4.said) && s4.label === 'Scarlett Solo USB',
      `S sings a line into ${mid.label} for eight seconds and sets the Voice to ${s4.gain} dB, one step by you (“${s4.said}”); the input back on ${s4.label}`);
    await press(page, 'Escape');
    await E(() => window.overdub.liveRoom.close());
    await page.waitForTimeout(200);
    const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
    T.ok(!errs.length, `singing over the guitar at the setup: no page errors (${errs.length})${errs.length ? ' ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    T.ok(false, `singing over the guitar at the setup: ${String(e?.message || e).split('\n')[0]}`);
    await shot('fail');
  } finally { await s.close(); }
}
