// The demo agent off its script, a tap, fades and sweeps, and what it says it did: a whole turn at a time, in Node, on
// the real devices and the canonical renderer (helpers/headless.js). Moved from tools/agent-test.js, which keeps the
// Agent panel these replies are drawn in, its chips and its cards.
import { test } from 'node:test';
import * as A from '../../app/src/core/automation.js';
import { demoProject } from '../../app/src/core/demo.js';
import { checks } from './helpers/check.js';
import { headless } from './helpers/headless.js';

const pts = (lane) => (lane?.points || []).map((x) => ({ t: x.t, v: x.v, by: x.by || null }));
const at = (list, x) => list.filter((q) => Math.abs(q.t - x) < 1e-9);
const fmt = (list) => list.map((x) => `${x.t}:${x.v}${x.by ? `/${x.by}` : ''}`).join(' ');
const trendOf = (s) => (/, (rising|falling|steady|up and back|down and back|uneven)\.?(\s|$)/.exec(s) || [])[1];

test('off the script it says so first, and half on it does that half', async () => {
  const t = checks();
  const app = await headless({ project: demoProject() });
  const off = await app.ask('add a sad melody');
  t.ok(
    /^I can't do that one/.test(off.text) &&
      /scripted demo/.test(off.text) &&
      /not a live model/.test(off.text) &&
      /add a sad melody/.test(off.text) &&
      /closest I can do: make it darker[^.]*, or play a line over the \w+ in bars? [\d–]+, on its own track/.test(
        off.text,
      ) &&
      /Use your own Claude/.test(off.text) &&
      app.mine().length === 0,
    `off the script it says so first, with the closest thing it can do, and how to get a live one: "${off.text}"`,
  );
  t.ok(
    !/API key|MCP/.test(off.text) && !/API key/.test(off.fine) && /Claude Code/.test(off.fine) && /MCP/.test(off.fine),
    `the jargon of getting a live model is on the quieter line, not in the reply, and it asks for no API key ("${off.fine}")`,
  );
  t.ok(
    off.moves.length >= 3 && off.live,
    `and offers its real moves as chips: ${off.moves.join(' · ')} (+ Use a live agent)`,
  );
  const half = await app.ask('make the whole thing sound brighter and add a sad melody');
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
  t.done();
});

test('fades: a lane on the fader, named, measured bar by bar, and one undo step', async () => {
  const t = checks();
  const app = await headless({ project: demoProject() });
  const keysLane = () => pts(app.track('Keys').auto?.gain);
  app.selectClip('Drums');
  const fade = await app.ask('Fade it in over 4 bars');
  const faded = app.store.get().tracks.find((x) => x.auto?.gain);
  t.ok(
    faded &&
      faded.auto.gain.by === 'claude' &&
      faded.auto.gain.points[0].v === -60 &&
      /now fades? in over bars? [\d–]+, from silence up to/.test(fade.text) &&
      /I wrote one lane on the \w+: its fader \(level\)/.test(fade.text),
    `the demo agent fades a part in as a lane, and names it: "${fade.text}" (${faded?.name})`,
  );
  t.ok(/rising/.test(fade.fine), `and the numbers under it say the fade measured rising: ${fade.fine}`);
  // a fade out goes over the part's last bars, so it ends where the part does (not over its first four, silent after)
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
  const steps0 = app.mine().length;
  const un = await app.ask('undo that');
  t.ok(
    app.mine().length === steps0 - 1 &&
      steps0 > 1 &&
      !app.track('Keys').auto?.gain &&
      /Took back my last change/.test(un.text),
    `"undo that" takes back only the last change (${steps0} → ${app.mine().length} of the demo's changes): "${un.text}"`,
  );
  // FRESH-EYES-3 producer #2: a fade in over a lane the person drew silent rises to the track's level, measured rising
  const ks = app.selectClip('Keys', (c) => c.notes?.length && !c.mute);
  app.store.dispatch(
    { type: 'auto.write', track: ks.track.id, param: 'gain', points: '0:-96 16:-96' },
    { by: 'you', label: 'drew it silent' },
  );
  const fi = await app.ask('Fade it in over 4 bars');
  const fil = keysLane();
  t.ok(
    fil[0]?.v === -60 &&
      fil.find((x) => x.t === ks.clip.start + 16)?.v === ks.track.gain &&
      /rising/.test(fi.fine) &&
      !/silent/.test(fi.fine) &&
      !/didn't work/.test(fi.text),
    `a fade in over a lane drawn silent rises to the fader's level, measured rising (${fmt(fil)}; "${fi.fine}")`,
  );
  // a fade over bars where nothing plays measures silent: it says it didn't work and takes it back
  const bad = await app.ask('Fade the keys in over bars 40-41');
  t.ok(
    /That one didn't work: [^.]*silent/.test(bad.text) &&
      /I took it back/.test(bad.text) &&
      !/now fades? in/.test(bad.text) &&
      fmt(keysLane()) === fmt(fil),
    `a fade that measures silent is said to have failed and is taken back ("${bad.text}" / ${bad.fine}; lane ${fmt(keysLane())})`,
  );
  t.done();
});

test('sweeps and named tracks: a named track beats the selection, "the last bar" is the song\'s, and my points stay mine', async () => {
  const t = checks();
  const app = await headless({ project: demoProject() });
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
    if (b.instrument?.auto?.cutoff)
      ops.push({ type: 'auto.clear', track: b.id, insert: 'instrument', param: 'cutoff' });
    if (ops.length) app.store.dispatch(ops, { by: 'you', label: 'clean slate' });
    app.selectNone();
  };
  const BOTH = 'Open the bass filter up over the chorus and fade the keys out over the last bar';
  // FRESH-EYES-3 producer #3: a named track beats the scope chip (Keys is selected); every clause is a move; "the last
  // bar" is one bar; the reply names every lane it wrote
  app.selectClip('Keys');
  const fx = () =>
    JSON.stringify([app.track('Keys').instrument?.auto || {}, app.track('Keys').inserts.map((x) => x.auto || {})]);
  const fx0 = fx();
  const both = await app.ask(BOTH);
  const p = app.store.get();
  const songEnd = Math.max(
    ...p.tracks.flatMap((x) => x.clips.map((c) => c.start + c.length)),
    ...p.sections.map((x) => x.start + x.length),
  );
  const kg = keysLane();
  t.ok(
    /cutoff/.test(lanes('Bass')) &&
      fx() === fx0 &&
      /The bass now opens up over the chorus/.test(both.text) &&
      /Capstan cutoff/.test(both.text),
    `"open the bass filter" with Keys selected writes the bass cutoff, not the keys ("${both.text}"; bass lanes ${lanes('Bass')})`,
  );
  t.ok(
    kg.length &&
      Math.abs(kg.at(-1).t - songEnd) < 1e-6 &&
      kg.at(-1).v === -60 &&
      kg.find((x) => Math.abs(x.t - (songEnd - 4)) < 1e-6) &&
      /The keys now fade out over the last bar \(bar 8\),/.test(both.text) &&
      /the song ends there/.test(both.text) &&
      /its fader \(level\)/.test(both.text),
    `"fade the keys out over the last bar" is the song's last bar, and the reply names both lanes (${fmt(kg)}; song ends ${songEnd}; "${both.text}")`,
  );
  const sw = await app.ask('Sweep the bass cutoff up over the chorus, like a build');
  t.ok(
    /The bass now opens up over the chorus/.test(sw.text) &&
      /Capstan cutoff/.test(sw.text) &&
      !/past me|can't do/.test(sw.text),
    `"sweep the bass cutoff up over the chorus, like a build" is the bass, and "like a build" isn't refused ("${sw.text}")`,
  );
  // with nothing selected: the bass's last bars (Walk 2, bars 5–8), not its first clip's; the bars outside keep their level
  app.selectNone();
  const fb = await app.ask('fade the bass out');
  const bass = app.track('Bass');
  const lane = bass.auto?.gain;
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
    app.store.dispatch(
      { type: 'auto.write', track: k.id, param: 'gain', points: '0:-60 16:-3' },
      { by: 'you', label: 'my fade in' },
    );
    app.selectClip('Keys', (x) => x.start === 0);
    app.engine.seek(12);
  }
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
  const lo = await app.ask(op.moves[0]);
  t.ok(
    trendOf(lo.fine) === 'rising' && /builds/.test(lo.text) && !/barely/.test(lo.text),
    `taking the offer starts it lower, measured rising ("${lo.text}" / ${lo.fine})`,
  );
  // the tool says it too, for a live agent: trend_mismatch, and a hint to offer a lower start
  app.store.undo();
  app.store.undo();
  const rr = await app.run('adjust', {
    axis: 'brightness',
    amount: 'a_lot',
    target: { track: 'Bass', insert: 'instrument' },
    over: { section: 'Chorus' },
    shape: 'ramp',
  });
  t.ok(
    rr.ok && /not rising/.test(rr.trend_mismatch || '') && /start it lower/.test(rr.hint || '') && !rr.contradiction,
    `adjust flags a ramp whose bars don't rise: ${rr.trend_mismatch} / ${rr.hint}`,
  );
  t.done();
});

// FRESH-EYES-5 producer: "Write a counter-melody for the chorus (bars 5-8) that answers the bass line" with Drums
// selected replayed the drum takes word for word; with the bass's chorus segment selected it offered takes inside that
// one bar of the bass. It says plainly that it's past its script, offers the nearest thing it can on what was named (the
// bass, whatever it's called; the chorus), and a counter-melody goes on its own track over those bars.
test('on what was named: the part and the bars in the words, not the selection', async () => {
  const t = checks();
  const app = await headless({ project: demoProject() });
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
  const song = () =>
    JSON.stringify(app.store.get().tracks.map((x) => x.clips.map((c) => [c.id, c.start, c.length, c.notes?.length])));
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
    c1.moves[0] === LINE &&
      /closest I can do: play a line over Flatwound in the chorus, on its own track/.test(c1.text),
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
    line.cards?.length === 3 &&
      line.cards.every(own) &&
      !JSON.stringify(line.cards).includes(bass.id) &&
      !JSON.stringify(line.cards).includes(drums.id),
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
      band.every(
        (c) =>
          c.ops[0].type === 'track.add' &&
          /bass/.test(c.ops[0].track?.instrument?.device || '') &&
          !JSON.stringify(c.ops).includes(drums.id),
      ),
    `"add a bassline that goes with my beat": past its script, and the nearest is Band's bass around the drums, as takes on a new track (${bl.moves[0]}; ${band?.map((c) => c.label).join(', ')})`,
  );
  // "double it an octave up" doubles it (two takes: up, down), not the take tour
  app.selectClip('Keys');
  const db = await app.ask('Double it an octave up');
  t.ok(
    db.cards
      ?.map((c) => c.label)
      .sort()
      .join() === 'double an octave down,double an octave up' &&
      db.cards.every((c) => c.ops.every((o) => o.type === 'notes.add')),
    `"Double it an octave up" offers the keys doubled up and down (${db.cards?.map((c) => c.label).join(', ')}: "${db.text}")`,
  );
  // a question is not a move: "What is this pedal doing?" builds nothing
  const h1 = app.store.history.length;
  const q = await app.ask('What is this pedal doing?');
  t.ok(
    /^I can't do that one/.test(q.text) &&
      app.store.history.length === h1 &&
      !q.cards &&
      !Object.keys(app.store.get().devices || {}).some((k) => /velvet|sputter/.test(k)),
    `"What is this pedal doing?" gets an honest answer and builds no pedal ("${q.text}")`,
  );
  t.done();
});
