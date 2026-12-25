// What an agent is told, and what the demo agent says and does: whole tool calls and whole turns in Node, on the real
// store, devices, tools and agent, with the canonical renderer for ears (tools/headless.js). No browser. The Agent panel
// these answers are drawn in, its cards and chips, held devices, the bridges and MCP are tools/agent-test.js; the parts
// that need no render are test/unit/agent-tools.test.js.
//
//   node tools/agent-node-test.js
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import * as A from '../app/src/core/automation.js';
import { demoProject } from '../app/src/core/demo.js';
import { ready as serverReady, startServer } from '../server/serve.js';
import { headless } from './headless.js';
import { tally } from './pw.js';

const t = tally('agent-node');
// The demo song with a light instrument on the Keys and no effects there: most turns render that track, and none of them
// is about its sound.
const lightSong = () => {
  const p = demoProject();
  const keys = p.tracks.find((x) => x.name === 'Keys');
  keys.instrument = { device: 'core.pluck', params: {} };
  keys.inserts = [];
  return p;
};
await serverReady;
const pts = (lane) => (lane?.points || []).map((x) => ({ t: x.t, v: x.v, by: x.by || null }));
const at = (list, x) => list.filter((q) => Math.abs(q.t - x) < 1e-9);
const fmt = (list) => list.map((x) => `${x.t}:${x.v}${x.by ? `/${x.by}` : ''}`).join(' ');
const trendOf = (s) => (/, (rising|falling|steady|up and back|down and back|uneven)\.?(\s|$)/.exec(s) || [])[1];

/* ------------------------------------------------------------------ no key in the page, no path of ours */
{
  const read = (f) => fs.readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
  const src = read('src/agent/claude.js');
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(read('index.html'))?.[1] || '';
  t.ok(
    csp &&
      !/x-api-key|anthropic-dangerous-direct-browser-access|api\.anthropic\.com|setKey|hasKey/.test(src) &&
      !/api\.anthropic\.com/.test(csp) &&
      !/\/Users\/|\/home\//.test(read('src/agent/panel.js')),
    'the page sends no key and calls no API directly (claude.js and the policy), and panel.js bakes in no home directory',
  );
}

/* ------------------------------------------------------------------ the tools' answers: what an agent can act on */
{
  const app = await headless({ project: demoProject() });
  const run = app.run;
  const song = () => JSON.stringify(app.store.get().tracks);
  let r = await run('get_project', { detail: 'summary' });
  const full = await run('get_project', { detail: 'full', track: 'Bass' });
  t.ok(/Night Shift/.test(r.song) && /Bass/.test(r.song) && /A1@0:0.75/.test(full.song) && !/Drums/.test(full.song), 'get_project reads the song, and one track in full gives its notes');
  const { clip } = app.selectClip('Bass');
  r = await run('get_selection');
  t.ok(r.clip?.id === clip.id && /A1@0:0.75/.test(r.clip.notes) && /Bass/.test(r.scope), `get_selection: ${r.scope}`);
  r = await run('apply_ops', {
    label: 'pad bed',
    reason: 'a soft bed under the chorus',
    ops: [
      { type: 'track.add', ref: 'pad', track: { name: 'Pad', instrument: { device: 'core.poly' } } },
      { type: 'clip.add', track: '$pad', ref: 'bed', clip: { start: 16, length: 16, name: 'Bed', notes: 'A3@0:4 C4@0:4 E4@0:4' } },
    ],
  });
  const pad = app.store.track(r.created?.pad);
  const last = app.store.history.at(-1);
  t.ok(
    r.ok && r.created.bed && r.diff.some((d) => /new track .*Pad/.test(d)) && pad.by === 'claude' && pad.clips[0].notes.every((n) => n.by === 'claude') && last.reason === 'a soft bed under the chorus' && last.label === 'pad bed',
    `apply_ops with refs lands signed, with its label and reason: ${(r.diff || []).join(' | ')}`,
  );
  const before = song();
  const n0 = app.store.history.length;
  r = await run('apply_ops', { label: 'oops', ops: [{ type: 'track.set', track: 'Bass', patch: { gain: -2 } }, { type: 'track.set', track: 'Bass', patch: { pan: 1.4 } }] });
  t.ok(r.error && /op 2 of 2/.test(r.error) && /pan/.test(r.hint || '') && r.index === 1 && song() === before, `a bad op comes back actionable, and nothing changed: ${r.error} / ${r.hint}`);
  const badNotes = await run('apply_ops', { label: 'x', ops: [{ type: 'notes.add', track: 'Bass', clip: clip.id, notes: 'H2@0:1' }] });
  const noLabel = await run('apply_ops', { ops: [] });
  t.ok(badNotes.error && /notes text/.test(badNotes.hint || '') && noLabel.error && /label/.test(noLabel.error), `bad notes text gets the format in the hint, a missing label is caught before anything runs: ${noLabel.error}`);
  // an unknown section is an error everywhere, before anything plays or changes
  const miss = [
    await run('render_and_measure', { section: 'Chrous', tracks: ['Hook'] }),
    await run('play', { section: 'Bridge' }),
    await run('adjust', { axis: 'brightness', section: 'Bridge', target: { track: 'Bass' } }),
    await run('highlight', { target: { section: 'Bridge' } }),
  ];
  t.ok(
    miss.every((x) => x.error && /Verse/.test(x.hint || '') && /Chorus/.test(x.hint || '')) && miss.slice(0, 3).every((x) => /no section/.test(x.error)) && !app.engine.playing && app.store.history.length === n0,
    `an unknown section is refused by render, play, adjust and highlight, listing the real ones; nothing plays or changes (${miss.map((x) => x.error).join(' | ')})`,
  );
  // a long list comes back as categories, a big device without burying the context
  r = await run('list_devices', { kind: 'effect' });
  const inst = await run('list_devices', { kind: 'instrument', detail: 'params' });
  const fuzz = await run('list_devices', { query: 'fuzz' });
  t.ok(
    r.categories && !r.devices && JSON.stringify(r).length < 4000 && /cat|query/.test(r.hint) && inst.count >= 3 && /cutoff 40\.\.8000 Hz \(log\)/.test(inst.devices) && fuzz.count >= 1,
    `list_devices: ${r.count} effects as categories (${JSON.stringify(r).length} chars), instruments with ranges and units, ${fuzz.count} fuzzes`,
  );
  const lt = await run('get_device', { id: 'core.wavetable' });
  const one = await run('get_device', { id: 'core.wavetable', preset: lt.presets?.[1]?.name });
  const sh = await run('get_device', { id: 'core.shaper' });
  const bad = await run('get_device', { id: 'core.wavetable', preset: 'No Such Preset' });
  const none = await run('get_device', { id: 'nope.nope' });
  t.ok(
    lt.presets?.length >= 20 && lt.presets.every((x) => x.name && !x.changes && !x.params) && Object.keys(one.params || {}).length >= 100 && JSON.stringify(lt).length < 40000 && sh.hidden_params?.length && sh.params.length < 40 && JSON.stringify(sh).length < 30000 && bad.error && /its presets/.test(bad.hint || '') && none.error && none.hint,
    `get_device on a big device stays readable (Light Table ${JSON.stringify(lt).length} chars, Scribble Strip ${JSON.stringify(sh).length}), one preset whole on request, a wrong name explains`,
  );
  // define_device: ids that aren't the agent's, another author's device, code that doesn't compile or sound
  const FX = '({ create() { return { process(L, R, n) { for (let i = 0; i < n; i++) { L[i] *= 0.9; R[i] *= 0.9; } } }; } })';
  const SILENT = '({ poly: 4, create() { return { voice() { let on = true; return { start() { on = true; }, release() { on = false; }, render() { return on; } }; } }; } })';
  const dev = (id, kernel = FX, kind = 'effect', more = {}) => run('define_device', { device: { id, name: 'Mine', kind, kernel }, ...more }, 'mcp:dogfood');
  const core = await dev('core.mine');
  const shelf = await dev('claude.skylight');
  const broken = await dev('broken', '({ create( { return {} } })');
  const dull = await dev('dull-tin', SILENT, 'instrument');
  t.ok(
    core.refused && /built-in/.test(core.reason) && shelf.refused && /house shelf/.test(shelf.reason) && app.devices.getDevice('claude.skylight').source === 'library' && broken.refused && /compile/.test(broken.error) && dull.refused && /no sound/.test(dull.error || ''),
    `define_device refuses built-in and house-shelf ids, a kernel that doesn't compile and an instrument with no sound (${broken.error} | ${dull.error})`,
  );
  const theirs = await dev('claude.night-bus');
  const still = app.store.get().devices['claude.night-bus'].by;
  const over = await dev('claude.night-bus', FX, 'effect', { replace: true, reason: 'the human said yes' });
  t.ok(
    theirs.refused && /Claude/.test(theirs.error) && theirs.used_on?.includes('Keys') && /propose_variations/.test(theirs.hint || '') && still === 'claude' && over.ok && over.replaces?.by === 'claude' && over.replaces.used_on.includes('Keys'),
    `another agent's device is refused, with whose it is and where it plays; replace: true rewrites it and says whose it was (${theirs.error})`,
  );
  // words
  r = await run('adjust', { axis: 'lazy', target: { track: 'Drums' } });
  const word = await run('adjust', { axis: 'qwzx' });
  t.ok(r.ok && /snare\/clap \d+ ms behind/.test(r.changed?.[0] || '') && word.error && /axes/.test(word.hint), `adjust "lazy" pushes the backbeat late (${r.changed?.[0]}); an unknown word lists the axes`);
}

/* ------------------------------------------------------------------ the ears: renders measured, and what they're compared with */
{
  // three parts of the song: every part again, and the song without it, is what per_track renders
  const small = lightSong();
  small.tracks = small.tracks.filter((x) => ['Bass', 'Keys', 'Hook'].includes(x.name));
  const app = await headless({ project: small });
  const run = app.run;
  const gain = (name) => app.track(name).gain;
  // on a track, a device is measured there, on against bypassed; bypass is a scratch render that History never sees
  const LP = '({ create({ sr }) { let a = 0, b = 0; const k = Math.exp(-2 * Math.PI * 300 / sr); return { process(L, R, n) { for (let i = 0; i < n; i++) { a = L[i] + (a - L[i]) * k; b = R[i] + (b - R[i]) * k; L[i] = a; R[i] = b; } } }; } })';
  const made = await run('define_device', { device: { id: 'next-door', name: 'Next Door', kind: 'effect', cat: 'filter', kernel: LP }, use_on: { track: 'Hook' } });
  const n0 = app.store.history.length;
  const on = await run('render_and_measure', { tracks: ['Hook'], bars: [5, 6] });
  const off = await run('render_and_measure', { tracks: ['Hook'], bars: [5, 6], bypass: [made.insert] });
  t.ok(
    made.ok && Number.isFinite(made.on_target?.deltaLU) && /bypassed/.test(made.on_target.gloss) && /Hook/.test(made.on_target.scope) && off.lufs - on.lufs > 0.5 && /bypassed/.test(off.scratch || '') && app.store.history.length === n0,
    `define_device with use_on measures it on the track, on vs bypassed, and bypass leaves History alone (${JSON.stringify(made.on_target)}; on ${on.lufs}, bypassed ${off.lufs} LUFS)`,
  );
  t.ok(/track on its own/.test(on.glosses.join(' ')) && !/healthy mix level/.test(on.glosses.join(' ')), `one track is glossed as a track level: ${on.glosses[0]}`);
  // per_track: a fader move shows up against the rest even when the mix barely moves
  const B = { bars: [5, 5], per_track: true };
  const hook = (x) => x.tracks?.find((q) => q.track === 'Hook');
  const b1 = await run('render_and_measure', B);
  await run('apply_ops', { label: 'hook up', ops: [{ type: 'track.set', track: 'Hook', patch: { gain: gain('Hook') + 2.5 } }] });
  const b2 = await run('render_and_measure', B);
  t.ok(b1.tracks?.length === 3 && Number.isFinite(hook(b1)?.vs_rest_lu) && hook(b1).main_band && Number.isFinite(hook(b1).main_band_vs_rest_db), `per_track measures every track against the rest in one call: ${b1.tracks?.map((x) => `${x.track} ${x.vs_rest_lu}`).join(', ')}`);
  t.ok(hook(b2)?.vs_before?.vs_rest_lu > 1.5 && /more forward/.test(hook(b2).gloss || ''), `after +2.5 dB on the Hook: ${JSON.stringify(hook(b2)?.vs_before)} (${hook(b2)?.gloss})`);
  await run('apply_ops', { label: 'a hair', ops: [{ type: 'track.set', track: 'Hook', patch: { gain: gain('Hook') - 0.01 } }] });
  const same = await run('render_and_measure', { bars: [5, 5] });
  t.ok(!(same.delta_glosses || []).some((g) => /^no perceptible change vs/.test(g)), `the mix's "no change" line says what it didn't measure: ${(same.delta_glosses || []).join(' | ')}`);
  // each take is measured against the original before it's shown
  const keys = app.track('Keys').id;
  const pv = await run('propose_variations', {
    measure: true,
    wait_seconds: 0,
    target: { track: keys, bars: [1, 2] },
    variations: [
      { label: 'keys down', ops: [{ type: 'track.set', track: keys, patch: { gain: gain('Keys') - 6 } }] },
      { label: 'an answer', ops: [{ type: 'track.add', track: { name: 'Answer', instrument: { device: 'core.pluck' } } }] },
    ],
  });
  const takes = pv.measured?.takes || [];
  t.ok(takes.length === 2 && takes[0].vs_original_lu < -4 && takes[0].index === 0 && takes[1].vs_original_lu === 0, `measure: true measures each take before it's shown: ${JSON.stringify(takes)}`);
  app.settle();
  // a ramp on the bass filter over the chorus: the bar before untouched, the last bar brighter
  const ramp = await run('adjust', { axis: 'brightness', target: { track: 'Bass' }, over: { section: 'Chorus' }, shape: 'ramp' });
  const rows = Object.fromEntries((ramp.measured?.bars || []).map((x) => [x.where, x]));
  t.ok(
    ramp.ok && ramp.over === 'bars 5–8' && /cutoff on Bass, bars 5–8/.test(ramp.lanes?.[0] || '') && rows.last?.after > rows.last?.before * 1.15 && Math.abs(rows.before.after - rows.before.before) <= rows.before.before * 0.05,
    `"open the bass filter over the chorus" is a cutoff lane there: the last bar brighter, the bar before as it was (${JSON.stringify(rows)})`,
  );
}

/* ------------------------------------------------------------------ the demo agent off its script: it says so first */
{
  const app = await headless({ project: lightSong() });
  const off = await app.ask('add a sad melody');
  t.ok(
    /^I can't do that one/.test(off.text) &&
      /scripted demo/.test(off.text) &&
      /not a live model/.test(off.text) &&
      /add a sad melody/.test(off.text) &&
      /closest I can do: make it darker[^.]*, or play a line over the \w+ in bars? [\d–]+, on its own track/.test(off.text) &&
      /Use your own Claude/.test(off.text) &&
      app.mine().length === 0,
    `off the script it says so first, with the closest thing it can do, and how to get a live one: "${off.text}"`,
  );
  t.ok(
    !/API key|MCP/.test(off.text) && !/API key/.test(off.fine) && /Claude Code/.test(off.fine) && /MCP/.test(off.fine),
    `the jargon of getting a live model is on the quieter line, not in the reply, and it asks for no API key ("${off.fine}")`,
  );
  t.ok(off.moves.length >= 3 && off.live, `and offers its real moves as chips: ${off.moves.join(' · ')} (+ Use a live agent)`);
  const half = await app.ask('make the bass brighter and add a sad melody');
  const cant = half.text.indexOf("I can't do “add a sad melody”");
  const did = half.text.search(/(is|are) (a little )?brighter|changed only a little/);
  t.ok(
    cant === 0 && did > cant && /bright/.test(half.text + half.fine) && half.moves.length >= 3,
    `half on the script: it names what it can't do FIRST, then does the brighter part ("${half.text}")`,
  );
  // FRESH-EYES-3 beginner #2: off the script entirely says so before anything runs, with the closest moves
  const h0 = app.store.history.length;
  const r0 = app.tools.requests.size;
  const happy = await app.ask('make it sound happier and add a bassline');
  t.ok(
    /^I can't do that one: I'm the scripted demo/.test(happy.text) &&
      /make it brighter/.test(happy.text) &&
      happy.moves[0] === 'Make it brighter' &&
      happy.moves.includes('Play over this part') &&
      app.store.history.length === h0 &&
      app.tools.requests.size === r0,
    `an off-script ask gets "I can't" first, with the closest moves, and nothing runs ("${happy.text}" [${happy.moves.join(', ')}])`,
  );
}

/* ------------------------------------------------------------------ the demo agent's fades: a lane, measured, one undo step */
{
  const app = await headless({ project: lightSong() });
  const keysLane = () => pts(app.track('Keys').auto?.gain);
  // a fade out goes over the part's last bars, so it ends where the part does (not over its first four, silent after)
  await app.run('apply_ops', { label: 'bass down', ops: [{ type: 'track.set', track: 'Bass', patch: { gain: -9.5 } }] });
  const { clip } = app.selectClip('Keys');
  const fo = await app.ask('fade the keys out');
  const fk = keysLane();
  const end = clip.start + clip.length;
  t.ok(
    fk.length >= 2 &&
      Math.abs(fk.at(-1).t - end) < 1e-6 &&
      fk.at(-1).v === -60 &&
      fk[0].v > -60 &&
      fk[0].t >= Math.max(clip.start, end - 16) - 1e-6 &&
      /The keys now fade out/.test(fo.text),
    `"fade the keys out" fades over the part's last bars, down to −60 dB where it ends (clip ${clip.start}–${end}; lane ${fmt(fk)})`,
  );
  const listed = (await app.run('get_project', {})).song.split('\n').filter((l) => /^\s+auto:/.test(l));
  t.ok(listed.length === 1 && /-60/.test(listed[0]) && /by claude/.test(listed[0]), `get_project lists the lane under its track: ${listed.map((l) => l.trim()).join(' | ')}`);
  const steps0 = app.mine().length;
  const un = await app.ask('undo that');
  t.ok(
    app.mine().length === steps0 - 1 && steps0 > 1 && app.track('Bass').gain === -9.5 && !app.track('Keys').auto?.gain && /Took back my last change/.test(un.text),
    `"undo that" takes back only the last change (${steps0} → ${app.mine().length} of the demo's changes): "${un.text}"`,
  );
  // FRESH-EYES-3 producer #2: a fade in over a lane the person drew silent rises to the track's level, measured rising
  const ks = app.selectClip('Keys', (c) => c.notes?.length && !c.mute);
  app.store.dispatch({ type: 'auto.write', track: ks.track.id, param: 'gain', points: '0:-96 16:-96' }, { by: 'you', label: 'drew it silent' });
  const fi = await app.ask('Fade it in over 4 bars');
  const fil = keysLane();
  t.ok(
    fil[0]?.v === -60 &&
      fil.find((x) => x.t === ks.clip.start + 16)?.v === ks.track.gain &&
      /rising/.test(fi.fine) &&
      !/silent/.test(fi.fine) &&
      /now fades? in over bars? [\d–]+, from silence up to/.test(fi.text) &&
      /I wrote one lane on the \w+: its fader \(level\)/.test(fi.text) &&
      !/didn't work/.test(fi.text),
    `a fade in over a lane drawn silent rises to the fader's level, measured rising (${fmt(fil)}; "${fi.fine}")`,
  );
  // a fade over bars where nothing plays measures silent: it says it didn't work and takes it back
  const bad = await app.ask('Fade the keys in over bars 40-41');
  t.ok(
    /That one didn't work: [^.]*silent/.test(bad.text) && /I took it back/.test(bad.text) && !/now fades? in/.test(bad.text) && fmt(keysLane()) === fmt(fil),
    `a fade that measures silent is said to have failed and is taken back ("${bad.text}" / ${bad.fine}; lane ${fmt(keysLane())})`,
  );
  app.store.dispatch({ type: 'auto.clear', track: ks.track.id, param: 'gain' }, { by: 'you', label: 'no lane' });
  // a fade out mid-song comes back to the old level after it, and a point of mine it replaces is named in the reply
  app.store.dispatch({ type: 'auto.write', track: ks.track.id, param: 'gain', points: '0:-60 16:-3 24:-6 28:-10' }, { by: 'you', label: 'my lane' });
  const mid = await app.ask('fade the keys out over bars 6-7');
  const ml = keysLane();
  const v29 = A.valueAt(app.track('Keys').auto.gain, 29, A.MIXER.gain);
  t.ok(
    at(ml, 28).map((q) => q.v).join() === '-60,-10' &&
      at(ml, 28)[1].by === 'you' &&
      v29 === -10 &&
      at(ml, 16)[0]?.by === 'you' &&
      !at(ml, 24).length &&
      /then come back in at bar 8/.test(mid.text) &&
      /It replaced a point you drew \(bar 7\); one undo puts it back/.test(mid.text),
    `a fade out over bars 6–7 comes back to −10 dB at bar 8 and says it replaced my bar-7 point (${fmt(ml)}; "${mid.text}")`,
  );
}

/* ------------------------------------------------------------------ sweeps and named tracks: a named track beats the selection, the song's last bar, my points stay mine */
{
  const app = await headless({ project: lightSong() });
  const keysLane = () => pts(app.track('Keys').auto?.gain);
  const cutoff = () => pts(app.track('Bass').instrument?.auto?.cutoff);
  const lanes = (name) => {
    const x = app.track(name);
    return JSON.stringify([x.auto || {}, x.instrument?.auto || {}, (x.inserts || []).map((i) => i.auto || {})]);
  };
  const slate = async () => {
    await app.run('revert_my_changes');
    const k = app.track('Keys');
    const b = app.track('Bass');
    const ops = [];
    if (k.auto?.gain) ops.push({ type: 'auto.clear', track: k.id, param: 'gain' });
    if (b.auto?.gain) ops.push({ type: 'auto.clear', track: b.id, param: 'gain' });
    if (b.instrument?.auto?.cutoff) ops.push({ type: 'auto.clear', track: b.id, insert: 'instrument', param: 'cutoff' });
    if (ops.length) app.store.dispatch(ops, { by: 'you', label: 'clean slate' });
    app.selectNone();
  };
  const BOTH = 'Open the bass filter up over the chorus and fade the keys out over the last bar';
  const bass = app.track('Bass');
  // with nothing selected: the bass's last bars (Walk 2, bars 5–8), not its first clip's; the bars outside keep their level
  app.selectNone();
  const fb = await app.ask('fade the bass out');
  const lane = app.track('Bass').auto?.gain;
  const end = Math.max(...bass.clips.filter((c) => !c.mute && c.notes?.length).map((c) => c.start + c.length));
  const lv = lane ? [2, 10, 18, end - 0.01].map((x) => A.valueAt(lane, x, A.MIXER.gain)) : [];
  t.ok(
    lv.length && lv[0] > -59 && lv[1] > -59 && lv[2] > -59 && lv[3] < -55 && /fades? out over bars 5–8/.test(fb.text),
    `"fade the bass out" fades over the bass's last bars, and the bars before keep their level (${fmt(pts(lane))}; ends ${end}; "${fb.text}")`,
  );
  // FRESH-EYES-4 producer #1: "the last bar" is the song's (bar 8), not the selected piece's (bars 1–4) or the marker's
  // (bar 4); the person's fade in to −3 dB at bar 5 is kept
  await slate();
  {
    const k = app.track('Keys');
    const c = k.clips.find((x) => x.start < 16 && x.start + x.length > 16);
    if (c) app.store.dispatch({ type: 'clip.split', track: k.id, clip: c.id, at: 16 }, { by: 'you', label: 'split' });
    app.store.dispatch({ type: 'auto.write', track: k.id, param: 'gain', points: '0:-60 16:-3' }, { by: 'you', label: 'my fade in' });
    app.selectClip('Keys', (x) => x.start === 0);
    app.engine.seek(12);
  }
  const fx = () => JSON.stringify([app.track('Keys').instrument?.auto || {}, app.track('Keys').inserts.map((x) => x.auto || {})]);
  const fx0 = fx();
  const lb = await app.ask(BOTH);
  const lbl = keysLane();
  t.ok(
    at(lbl, 32).some((q) => q.v === -60) &&
      at(lbl, 28).length === 1 &&
      !at(lbl, 12).length &&
      at(lbl, 16).some((q) => q.v === -3 && q.by === 'you') &&
      at(lbl, 0)[0]?.by === 'you' &&
      /fade out over the last bar \(bar 8\)/.test(lb.text) &&
      /the song ends there/.test(lb.text) &&
      !/replaced/i.test(lb.text),
    `"the last bar" with bars 1–4 selected and the marker in bar 4 is the song's bar 8; my fade in stays (${fmt(lbl)}; "${lb.text}")`,
  );
  t.ok(
    /cutoff/.test(lanes('Bass')) && fx() === fx0 && /The bass now opens up over the chorus/.test(lb.text) && /Capstan cutoff/.test(lb.text) && /its fader \(level\)/.test(lb.text),
    `"open the bass filter" with Keys selected writes the bass cutoff, not the keys, and the reply names both lanes (bass lanes ${lanes('Bass')})`,
  );
  // #3: a build starts well under the cutoff I drew (6.26 kHz at bar 5) and rises; my point stays mine
  await slate();
  app.store.dispatch(
    { type: 'auto.write', track: bass.id, insert: 'instrument', param: 'cutoff', points: '0:900 0.5:51 16:6260' },
    { by: 'you', label: 'my sweep' },
  );
  const bu = await app.ask('Sweep the bass cutoff up over the chorus, like a build');
  const bc = cutoff();
  const b16 = at(bc, 16);
  t.ok(
    b16.length === 2 &&
      b16[0].v === 6260 &&
      b16[0].by === 'you' &&
      b16[1].v < 1500 &&
      bc.at(-1).t === 32 &&
      bc.at(-1).v >= 6260 &&
      /starts dark and builds/.test(bu.text) &&
      /rising/.test(bu.fine) &&
      !/barely/.test(bu.text),
    `"like a build" starts well under my 6.26 kHz and rises, measured rising (${fmt(bc)}; "${bu.text}" / ${bu.fine})`,
  );
  // #4: "open it up" from where it is (already near the top) barely changes: the sentence says so and offers to start lower
  app.store.undo();
  const op = await app.ask('Open the bass filter up over the chorus');
  const tr = trendOf(op.fine);
  t.ok(
    tr &&
      tr !== 'rising' &&
      /^This barely changed the bass/.test(op.text) &&
      /Want me to start it lower\?/.test(op.text) &&
      !/darker at the start|starts dark and builds/.test(op.text) &&
      op.moves[0] === 'Sweep the bass filter up from lower over the chorus',
    `a sweep that measures ${tr} says it barely changed and offers to start lower ("${op.text}" / ${op.fine} [${op.moves.join(', ')}])`,
  );
  // the tool says it too, for a live agent: trend_mismatch, and a hint to offer a lower start
  app.store.undo();
  const rr = await app.run('adjust', { axis: 'brightness', amount: 'a_lot', target: { track: 'Bass', insert: 'instrument' }, over: { section: 'Chorus' }, shape: 'ramp' });
  t.ok(
    rr.ok && /not rising/.test(rr.trend_mismatch || '') && /start it lower/.test(rr.hint || '') && !rr.contradiction,
    `adjust flags a ramp whose bars don't rise: ${rr.trend_mismatch} / ${rr.hint}`,
  );
}

// FRESH-EYES-5 producer: a counter-melody asked for with Drums selected replayed the drum takes; with one bar of the bass
// selected it offered takes inside that bar. It says it's past its script and offers the nearest thing on what was named.
/* ------------------------------------------------------------------ on what was named: the part and the bars in the words, not the selection */
{
  const app = await headless({ project: lightSong() });
  const bass = app.track('Bass');
  const drums = app.track('Drums');
  // the producer's song: the bass is called Flatwound (core.bassguitar), its chorus comped into a bar-5 segment
  const w2 = bass.clips.find((c) => c.start === 16);
  const made = app.store.dispatch(
    [
      { type: 'track.set', track: bass.id, patch: { name: 'Flatwound' } },
      { type: 'instrument.set', track: bass.id, device: 'core.bassguitar' },
      { type: 'clip.split', track: bass.id, clip: w2.id, at: 20 },
    ],
    { by: 'you', label: "the producer's bass" },
  );
  app.selectClip('Drums');
  const song = () => JSON.stringify(app.store.get().tracks.map((x) => x.clips.map((c) => [c.id, c.start, c.length, c.notes?.length])));
  const s0 = song();
  const h0 = app.store.history.length;
  const COUNTER = 'Write a counter-melody for the chorus (bars 5-8) that answers the bass line';
  const c1 = await app.ask(COUNTER);
  t.ok(
    made.ok &&
      /^I can't do that one: I'm the scripted demo/.test(c1.text) &&
      !/Listening to|takes over your/.test(c1.text) &&
      !c1.cards &&
      app.store.history.length === h0 &&
      song() === s0,
    `a counter-melody with Drums selected: it says plainly it's past its script and runs nothing, no drum takes ("${c1.text}")`,
  );
  const LINE = 'Play a line over Flatwound in the chorus';
  t.ok(
    c1.moves[0] === LINE && /closest I can do: play a line over Flatwound in the chorus, on its own track/.test(c1.text),
    `the nearest thing it offers names what was asked for: the bass (called Flatwound) and the chorus, not the selected drums (${c1.moves.join(' · ')})`,
  );
  // taking it: three lines, each a new track over bars 5-8 (beats 16-32), built from the bass's notes
  const line = await app.ask(LINE);
  const own = (c) =>
    c.ops.length === 2 &&
    c.ops[0].type === 'track.add' &&
    c.ops[1].type === 'clip.add' &&
    c.ops[1].track === '$line' &&
    c.ops[1].clip.start === 16 &&
    c.ops[1].clip.length === 16 &&
    c.ops[1].clip.notes.split(' ').length >= 2;
  t.ok(
    line.cards?.length === 3 && line.cards.every(own) && !JSON.stringify(line.cards).includes(bass.id) && !JSON.stringify(line.cards).includes(drums.id),
    `"${LINE}" offers three lines, each on its own new track over bars 5–8, built from the bass's notes (${line.cards?.map((c) => c.label).join(' · ')})`,
  );
  // the bass's one-bar chorus segment selected: the ask still names the chorus, and the takes aren't inside that bar
  app.ui.select({ track: bass.id, clip: w2.id, notes: [] });
  const c2 = await app.ask(COUNTER);
  t.ok(
    /^I can't do that one/.test(c2.text) && c2.moves[0] === LINE && !c2.cards && song() === s0,
    `with the bass's bar-5 segment selected, the nearest thing still covers the chorus, bars 5–8, on its own track (${c2.moves[0]})`,
  );
  // a bassline that goes with the beat: Band's bass around the drums, as takes on a new track
  app.selectClip('Drums');
  const bl = await app.ask('add a bassline that goes with my beat');
  const band = (await app.ask('Build a bass around the drums')).cards;
  t.ok(
    /^I can't do that one/.test(bl.text) &&
      bl.moves[0] === 'Build a bass around the drums' &&
      band?.length === 2 &&
      band.every((c) => c.ops[0].type === 'track.add' && /bass/.test(c.ops[0].track?.instrument?.device || '') && !JSON.stringify(c.ops).includes(drums.id)),
    `"add a bassline that goes with my beat": past its script, and the nearest is Band's bass around the drums, as takes on a new track (${bl.moves[0]}; ${band?.map((c) => c.label).join(', ')})`,
  );
  // "double it an octave up" doubles it (two takes: up, down), not the take tour
  app.selectClip('Keys');
  const db = await app.ask('Double it an octave up');
  t.ok(
    db.cards?.map((c) => c.label).sort().join() === 'double an octave down,double an octave up' && db.cards.every((c) => c.ops.every((o) => o.type === 'notes.add')),
    `"Double it an octave up" offers the keys doubled up and down (${db.cards?.map((c) => c.label).join(', ')}: "${db.text}")`,
  );
  // a question is not a move: "What is this pedal doing?" builds nothing
  const h1 = app.store.history.length;
  const q = await app.ask('What is this pedal doing?');
  t.ok(
    /^I can't do that one/.test(q.text) && app.store.history.length === h1 && !q.cards && !Object.keys(app.store.get().devices || {}).some((k) => /velvet|sputter/.test(k)),
    `"What is this pedal doing?" gets an honest answer and builds no pedal ("${q.text}")`,
  );
  // the take tour leads with plain words; the numbers (LUFS, bands) are on the quieter line under it
  const tour = await app.ask('Play over this part');
  t.ok(
    /It's a [a-z, -]+ sound\./.test(tour.text) && !/LUFS|dBTP|\bdB\b|\bHz\b|\bband\b|low-mid/.test(tour.text) && /LUFS/.test(tour.fine),
    `the tour says how the part sounds in words, the numbers under it ("${tour.text}" / ${tour.fine})`,
  );
}

/* ------------------------------------------------------------------ where an ask goes, and a change in words */
{
  // Node: the routes, a summary, a card's line
  const { route } = await import('../app/src/agent/mock.js');
  const jamAsks = { 'What scale works over the chorus?': 'scale', 'What scale works over the chorus 1?': 'scale', 'Show me a lick into the Fmaj7 at bar 2': 'lick', 'Show me a lick into the D7 at bar 17': 'lick', 'Show me a lick I can play over this': 'lick', 'What tone would suit this song?': 'tone', 'Make me a slow blues in E': 'jamtrack', 'what scale should I solo with over this blues?': 'scale', 'which scale fits?': 'scale', 'what should I play over this?': 'scale' };
  const got = Object.fromEntries(Object.keys(jamAsks).map((a) => [a, route(a).scene]));
  t.ok(Object.entries(jamAsks).every(([a, s]) => got[a] === s), `fresh6 node: the Jam room's asks go to its own scenes, never the take tour (${Object.entries(got).map(([a, s]) => `"${a}" → ${s}`).join('; ')})`);
  const keep = { 'Play over this part': 'tour', 'Show me what you would do with this song': 'tour', 'give me a riff for the chorus': 'riff', 'give me a funk beat': 'groove', 'make the guitar tone warmer': 'word', 'build me a fuzz pedal': 'device', 'What would you change?': 'tour', 'what can you do': 'chat' };
  const kept = Object.fromEntries(Object.keys(keep).map((a) => [a, route(a).scene]));
  const past = ['show me the chord shapes', 'which track is loudest?', 'what effects are on the bass?'].map((a) => [a, route(a).scene]);
  t.ok(Object.entries(keep).every(([a, s]) => kept[a] === s) && past.every(([, s]) => s === null), `fresh6 node: the asks that had a scene keep it, and a guitar question past the script or a "which…" question is no move (${[...Object.entries(kept), ...past].map(([a, s]) => `"${a}" → ${s}`).join('; ')})`);
  const reg = await import('../app/src/devices/registry.js');
  await import('../app/src/devices/builtin/index.js');
  await import('../app/src/devices/guitar/index.js');
  const { opsSummary, diffProjects } = await import('../app/src/agent/diff.js');
  const { createStore } = await import('../app/src/core/store.js');
  const p = demoProject(), gd = reg.getDevice, bass = p.tracks.find((x) => x.name === 'Bass'), keys = p.tracks.find((x) => x.name === 'Keys');
  const s1 = opsSummary([{ type: 'insert.add', track: bass.id, insert: { device: 'core.shaper' } }], p, { getDevice: gd });
  const s2 = opsSummary([{ type: 'project.set', patch: { tempo: 120 } }, { type: 'section.add', section: { name: 'Verse', start: 0, length: 16 } }, { type: 'section.add', section: { name: 'Chorus', start: 16, length: 16 } }], p, { getDevice: gd });
  const arp = Array.from({ length: 32 }, (_, i) => `C4@${i * 0.5}:0.5`).join(' ');
  const s3 = opsSummary([{ type: 'track.add', ref: 'arp', track: { name: 'Arp', instrument: { device: 'core.wavetable' } } }, { type: 'clip.add', ref: 'c', track: '$arp', clip: { start: 0, length: 16, notes: arp } }, { type: 'clip.repeat', track: '$arp', clip: '$c', times: 4 }], p, { getDevice: gd });
  t.ok(s1 === '+Scribble Strip · Bass' && s2 === 'tempo 120, new section Verse, new section Chorus' && s3 === 'new track, 4 new clips, +128 notes · Arp', `fresh6 node: a summary is in words, not op names and device ids, and a repeat of a new clip counts its copies ("${s1}"; "${s2}"; "${s3}")`);
  const sc = createStore(JSON.parse(JSON.stringify(p)), { getDevice: gd });
  sc.dispatch([{ type: 'insert.add', track: keys.id, insert: { device: 'pedal.gate', params: { th: -80 } } }], { by: 'claude' });
  const card = diffProjects(p, sc.get(), { getDevice: gd, max: 6, ids: false }), forAgent = diffProjects(p, sc.get(), { getDevice: gd });
  t.ok(card.includes('Keys: + Snapper, threshold -80 dB') && forAgent.some((x) => /th -62 \(default\) → -80 dB/.test(x)), `fresh6 node: a card's line names the param by its label in its unit; an agent still gets the key ("${card.join(' | ')}" / "${forAgent.join(' | ')}")`);
  // a soloed track gets its own fix, said once
  const app = await headless({ project: demoProject() });
  app.store.dispatch({ type: 'track.set', track: app.track('Drums').id, patch: { solo: true } }, { by: 'you', label: 'solo the drums' });
  app.selectClip('Bass');
  const so = await app.ask('Play over this part');
  t.ok(so.text.trim() === 'Drums is soloed, so the bass is silent. Unsolo it (the S on its header), or select a part that plays, and ask me again.' && !so.cards, `with Drums soloed, the demo says so once and gives the fix ("${so.text.trim()}")`);
}

/* ------------------------------------------------------------------ the server's side: its key, and the bridge with no tab */
  // a self-hoster's key on the local server: the proxy adds it, passes the betas on, streams the answer back; another
  // site is refused, and with no key set it says how to set one
  const seen = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      seen.push({ headers: req.headers, body: JSON.parse(b || '{}') });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
      setTimeout(() => res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n'), 50);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const prevUrl = process.env.OVERDUB_ANTHROPIC_URL;
  process.env.OVERDUB_ANTHROPIC_URL = `http://127.0.0.1:${up.address().port}/v1/messages`;
  delete process.env.OVERDUB_ANTHROPIC_KEY;
  const srv = await startServer({ port: 0, quiet: true });
  const post = (headers = {}) => fetch(srv.url + '/local/messages', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ model: 'claude-haiku-4-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }) });
  const st0 = await (await fetch(srv.url + '/local/status')).json();
  const r0 = await post(); const j0 = await r0.json();
  process.env.OVERDUB_ANTHROPIC_KEY = 'sk-ant-server-only';
  const st1 = await (await fetch(srv.url + '/local/status')).json();
  const r1 = await post({ 'anthropic-beta': 'server-side-fallback-2026-07-01', 'x-api-key': 'sk-ant-from-the-page' });
  const t1 = await r1.text();
  const foreign = (await post({ origin: 'https://evil.example' })).status;
  delete process.env.OVERDUB_ANTHROPIC_KEY;
  if (prevUrl == null) delete process.env.OVERDUB_ANTHROPIC_URL; else process.env.OVERDUB_ANTHROPIC_URL = prevUrl;
  await srv.close(); await new Promise((r) => up.close(r));
  const h1 = seen[0]?.headers || {};
  t.ok(st0.key === false && r0.status === 503 && /OVERDUB_ANTHROPIC_KEY/.test(j0.error?.message || '') && seen.length === 1,
    `node: with no key on the server, /local/status says so and a request is refused with how to set one (${r0.status})`);
  t.ok(st1.key === true && !JSON.stringify(st1).includes('sk-ant') && r1.status === 200 && /message_start[\s\S]*message_stop/.test(t1),
    'node: with OVERDUB_ANTHROPIC_KEY set, status says a key is there (never the key) and the answer streams back');
  t.ok(h1['x-api-key'] === 'sk-ant-server-only' && h1['anthropic-version'] === '2023-06-01' && h1['anthropic-beta'] === 'server-side-fallback-2026-07-01' && seen[0].body.model === 'claude-haiku-4-5',
    'node: the server adds its own key and the API version, passes the beta on, and ignores a key the page sends');
  t.ok(foreign === 403, `node: another site can't spend the key (${foreign})`);
{
  // the bridge with no tab: /bridge/call says what to do
  const srv = await startServer({ port: 0, quiet: true });
  const res = await fetch(srv.url + '/bridge/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'get_project', input: {}, agent: 'test' }) });
  const j = await res.json();
  t.ok(res.status === 503 && /Open http:\/\/localhost:\d+\/app\/ in a browser/.test(j.hint), 'no studio tab: ' + j.error + ' ' + j.hint);
  const foreign = await fetch(srv.url + '/bridge/call', { method: 'POST', headers: { 'content-type': 'text/plain', origin: 'https://evil.example' }, body: '{}' });
  t.ok(foreign.status === 403, 'a request from another site is refused');
  const tl = await (await fetch(srv.url + '/bridge/tools')).json();
  t.ok(tl.source === 'catalog' && tl.tools.length >= 16, 'tools/list works with no tab open (the static catalog)');
  await srv.close();
}

/* ------------------------------------------------------------------ Claude Code's MCP server beside a studio that is slow to answer */
{
  // the studio's server is up but busy: past the first look's 1.5 s, mcp.js would start its own, find the port taken, and
  // must then wait for the one that has it (it used to crash there, and Claude Code lost the studio)
  let looks = 0;
  const busy = http.createServer((q, s) => {
    const send = () => s.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tools: [{ name: 'from_the_busy_studio' }], source: 'page' }));
    if (q.url.startsWith('/bridge/status') && !looks++) setTimeout(send, 1800);
    else send();
  });
  await new Promise((r) => busy.listen(0, '127.0.0.1', r));
  const mcp = spawn(process.execPath, [new URL('../server/mcp.js', import.meta.url).pathname], {
    env: { ...process.env, OVERDUB_URL: `http://127.0.0.1:${busy.address().port}`, OVERDUB_NO_OPEN: '1' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const answer = await new Promise((resolve) => {
    let buf = '';
    mcp.on('close', (code) => resolve(`exited with ${code}`));
    mcp.stdout.on('data', (d) => {
      buf += d;
      if (buf.includes('\n')) resolve(JSON.parse(buf.split('\n')[0]).result?.tools?.map((x) => x.name).join());
    });
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  });
  t.ok(looks >= 2 && answer.split(',')[0] === 'from_the_busy_studio', `the MCP server waits for a busy studio instead of starting a second one on its port (${looks} looks; ${answer})`);
  mcp.kill();
  busy.closeAllConnections();
  busy.close();
}

t.done();
