// The first song: the blank song's door and the stage (app/src/ui/start.js, start-hum.js, coach-strip.js), the first
// minute and the tour (ui/onboard.js), and the Circle (ui/round.js, a prototype), as a newcomer goes through them. The
// folding, the tempo, the readings and the timing words are pure and in test/unit (rounds, timing, onboard-copy,
// round-view); this is the way through, once each:
//   run      the door, a beat tapped a little off, its timing and readings, a tune hummed over it through the mic, a
//            band heard and kept: seven presses, a step each to undo, nothing previewed ever saved
//   click    the stage over a click: the count-in, rounds folding, Done; leaving asks and keeps the take; an agent waits;
//            a hum in free time; Start a song never replaces a song without asking
//   minute   Make your own from the welcome: a beat, keys over it, 8 bars; on the demo the tour never touches the song's
//            own parts; Undo and Close give everything back
//   theirs   the tour on a song someone sent: it stays away, and leaves their loop alone; the Circle
//   phone    the stage and the track header under a finger
// Taps go through app.start.tap(row, ms) with times from tools/sloppy.js. All on the fast clock (tools/fast-clock.js),
// side by side in one browser.
//   node tools/start-test.js        (ONLY=run,phone picks parts)
import path from 'node:path';
import { demoProject } from '../app/src/core/demo.js';
import { encodeShare } from '../app/src/core/share.js';
import { lightBand } from './fast-clock.js';
import { BARE, studio } from './fast-page.js';
import { open, OUTDIR, tally } from './pw.js';
import { perform, sloppyHum, wav } from './sloppy.js';

const t = tally('start');
const ROW = { 36: 'kick', 38: 'snare', 42: 'hat' };
const ROCK = [[0, 36], [2, 36], [2.5, 36], [1, 38], [3, 38], ...Array.from({ length: 8 }, (_, i) => [i / 2, 42])];
// the fake mic plays from when the take opens it, at the count-in: the first two notes fall in it (a pickup)
const over = sloppyHum([[67, 1], [69, 1], [72, 1], [71, 0.5], [69, 0.5], [67, 1], [64, 1], [62, 1], [60, 2]], { tempo: 100, sloppy: 0.04, seed: 6 });
const overFile = path.join(OUTDIR, 'start-hum-over.wav');
wav(over.x, over.sr, overFile, { lead: 0.9, tail: 6 });
// a hum in rubato: note lengths no steady count fits well
const loose = sloppyHum([[60, 1.3], [64, 0.7], [67, 1.15], [69, 0.45, 0.3], [67, 1.6], [64, 0.35], [61, 0.9], [60, 1.7]], { tempo: 100, sloppy: 0.06, seed: 4 });
const looseFile = path.join(OUTDIR, 'start-free-hum.wav');
const looseSecs = wav(loose.x, loose.sr, looseFile, { lead: 0.6, tail: 1.6 });

const door = (s, way) => s.page.click(`.st-way-b[data-way="${way}"]`);
const step = (s, name) => s.holds((n) => (window.overdub.start.step || null) === n, name);
const atDoor = (s) => s.holds(() => !window.overdub.start.step && !!document.querySelector('.st-door')?.getClientRects().length);
const song = (s) => s.E(() => { const o = window.overdub, p = o.store.get(); return { tempo: p.tempo, loop: p.loop, hist: o.store.history.map((x) => `${x.by}: ${x.label}`), names: p.tracks.map((x) => x.name), tracks: p.tracks.map((x) => ({ by: x.by, clips: x.clips.map((c) => ({ by: c.by, start: c.start, length: c.length, mute: !!c.mute, notes: c.notes.map((n) => ({ p: n.p, t: n.t, by: n.by })) })) })) }; });
const place = (ns) => ns.map((n) => `${n.p}@${n.t}`).sort().join(' ');
const undo = (s) => s.E(() => { window.overdub.store.undo(); });
// a person playing the rock beat, a little off and drifting
const rock = (s, { rounds = 3, seed = 3 } = {}) => s.E((hits) => { const t0 = performance.now() + 40; for (const x of hits) window.overdub.start.tap(x.row, t0 + x.ms); }, perform(ROCK, { bpm: 96, bars: rounds, jitter: 0.03, drift: 0.04, seed, start: 0 }).map((x) => ({ row: ROW[x.p], ms: x.t * 1000 })));
const errors = async (name, s) => { if (process.env.STATS) console.log(name, JSON.stringify(await s.stats())); errorsOf(name, s); };
const errorsOf = (name, s) => t.ok(!s.errs().length, `${name}: no page errors${s.errs().length ? ': ' + s.errs().slice(0, 3).join(' | ') : ''}`);

/* ================================================================ the run: a beat, a tune, a band */
async function run(b) {
  const s = await studio(b, { query: 'new', fakeAudio: overFile });
  const { page, E, wait, holds } = s;
  await atDoor(s);
  const d = await E(() => ({ ways: [...document.querySelectorAll('.st-way-b')].map((x) => x.textContent.trim()), quiet: !window.overdub.engine.playing && !window.overdub.start.step }));
  await door(s, 'Tap a beat');
  await step(s, 'play');
  // the keys stay on the stage: Space with nothing played starts nothing; the first hit sounds at once
  await E(() => window.overdub.engine.settled());
  await page.keyboard.press('Space');
  await wait(60);
  await page.keyboard.press('KeyF');
  const first = await E(async () => { const o = window.overdub, id = o.store.get().tracks[0].id; await new Promise((r) => setTimeout(r, 40)); return { voices: (await o.engine.voices())[id]?.voices, playing: o.engine.playing, step: o.start.step, hist: o.store.history.length }; });
  t.ok(d.ways.join() === 'Tap a beat,Hum a tune,Play the keys,Flip a song' && d.quiet && first.voices > 0 && !first.playing && first.step === 'play' && !first.hist,
    `a blank song is the door (${d.ways.join(', ')}), silent until a press; on the stage the first hit sounds at once, Space starts nothing and nothing is in the song yet`);
  await E(() => window.overdub.start.again());
  await rock(s);
  await holds(() => /times round\./.test(document.querySelector('.st-status')?.textContent || ''));
  await holds(() => document.querySelector('.tp-tempo-num').textContent === document.querySelector('.st-bpm').textContent);
  const bpm = await E(() => ({ stage: document.querySelector('.st-bpm').textContent, bar: document.querySelector('.tp-tempo-num').textContent }));
  await page.click('.st-done');
  await holds(() => window.overdub.start.step === 'in' && window.overdub.engine.playing);
  const a = await song(s), clip = a.tracks[0]?.clips[0];
  t.ok(near(+bpm.stage, 98, 4) && bpm.bar === bpm.stage && a.hist.length === 1 && /^you: your beat, 1 bar at \d+ BPM$/.test(a.hist[0]) && a.names.join() === 'Drums' && place(clip.notes) === place(ROCK.map(([x, p]) => ({ p, t: x }))) && a.tracks[0].by === 'you' && clip.by === 'you' && clip.notes.every((n) => n.by === 'you') && a.loop.on && a.loop.end === 4,
    `three sloppy times round, then Done: the beat as meant, all 13 hits, at ${a.tempo} BPM with its loop, signed by you, one step ("${a.hist[0]}")`);
  // the timing and the other readings join that step
  const ts = (x) => place(x.tracks[0].clips[0].notes);
  await page.keyboard.press('ArrowRight');
  await holds(() => /^Loose /.test(document.querySelector('.st-level')?.textContent || ''));
  const loosened = await song(s);
  await page.keyboard.press('ArrowLeft');
  await holds(() => /^Tight /.test(document.querySelector('.st-level')?.textContent || ''));
  await page.click('.st-notquite');
  await holds(() => !!document.activeElement?.classList.contains('st-reading'));
  await page.keyboard.press('ArrowDown');
  await holds((i) => [...document.querySelectorAll('.st-reading')].findIndex((r) => r.classList.contains('sel')) > i, 0);
  const other = await song(s);
  await page.keyboard.press('Escape');
  await step(s, 'in');
  const backed = await song(s);
  t.ok(ts(loosened) !== ts(a) && (other.tempo !== a.tempo || ts(other) !== ts(a)) && [loosened, other, backed].every((x) => x.hist.length === 1) && ts(backed) === ts(a) && backed.tempo === a.tempo,
    `Loose moves the hits, Not quite? plays another reading (${other.tempo} BPM) and Esc puts back what was there, all still one step`);
  await undo(s);
  await atDoor(s);
  const u = await song(s);
  await E(() => { window.overdub.store.redo(); });
  t.ok(!u.names.length && u.tempo === 120 && !u.loop.on, 'one undo takes out the beat, its track, the tempo and the loop, and the door is back');

  // a tune hummed over it, from the coach strip (the redo closed the stage)
  await E(() => { const o = window.overdub; if (!o.start.step) o.coach.dock('tap'); });
  await holds(() => document.querySelector('.cs-go')?.textContent === 'Hum over it');
  await page.click('.cs-go');
  await holds(() => window.overdub.start.step === 'hum' && !!window.overdub.start.hum()?.over);
  await page.click('.st-hum');
  await holds(() => window.overdub.start.hum()?.state === 'rec');
  const rec = await song(s);
  await wait(10400);
  await page.click('.st-done');
  await step(s, 'in');
  const h = await song(s), mel = h.tracks[1]?.clips || [], on = mel.filter((c) => !c.mute);
  const pickup = await E(() => window.overdub.input.capture.list({ all: true }).filter((x) => x.src === 'hum' && !x.rec).reduce((n, x) => n + x.notes.length, 0));
  t.ok(rec.loop.end === 16 && h.names.join() === 'Drums,Melody' && h.tempo === a.tempo && h.hist.length === 2 && /^you: /.test(h.hist[1]) && on.length === 1 && on[0].notes.length >= 5 && on[0].notes.filter((n) => n.t === 0).length <= 1 && pickup >= 1,
    `Hum over it: the beat runs 4 bars, the tune comes in on a Melody of its own (${on[0]?.notes.length} notes) at the same tempo, one more step; what was sung in the count-in is kept in Takes (${pickup} notes), not piled on beat 1`);

  // a band: heard, never saved until it is kept
  await page.click('.st-next');
  await holds(() => !!window.overdub.coach.state()?.hearing);
  const pv = await E(() => {
    const o = window.overdub, names = () => o.store.get().tracks.map((x) => x.name).join(), during = names();
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return { during, live: names(), saved: JSON.parse(localStorage.getItem('overdub:project')).tracks.map((x) => x.name).join(), hist: o.store.history.length };
  });
  t.ok(pv.during.length > pv.live.length && pv.live === 'Drums,Melody' && pv.saved === pv.live && pv.hist === 2, `a band being heard when the tab closes is not in the saved song (${pv.during} heard; ${pv.saved} saved)`);
  await E(() => window.overdub.coach.preview(0));
  await holds(() => !!window.overdub.coach.state()?.hearing);
  await page.click('.cs-go');
  await holds(() => window.overdub.coach.state()?.step === 'end');
  const k = await song(s);
  await undo(s);
  const nb = await song(s);
  t.ok(k.names.length > 3 && k.hist.length === 3 && /^overdub: /.test(k.hist[2]) && nb.names.join() === 'Drums,Melody', `Keep the band: ${k.names.slice(2).join(', ')} in one step by the house ("${k.hist[2]}"); one undo takes them all out`);
  await errors('run', s);
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* ================================================================ over a click, leaving, a free hum, Start a song */
async function click(b) {
  const s = await studio(b, { query: 'new', fakeAudio: looseFile });
  const { page, E, wait, holds, until } = s;
  await atDoor(s);
  const was = await E(() => window.overdub.engine.metronome);
  await door(s, 'Tap a beat');
  await step(s, 'play');
  await page.click('.st-view');
  await holds(() => window.overdub.start.view === 'click' && window.overdub.engine.playing);
  await page.click('.st-speed [role="radio"]:has-text("Upbeat 120")');
  await holds(() => window.overdub.store.get().tempo === 120 && window.overdub.engine.playing && window.overdub.engine.gridBeat > -3.95);
  const c = await E(() => ({ beat: window.overdub.engine.beat, click: window.overdub.engine.metronome, open: window.overdub.start.window().open, hist: window.overdub.store.history.length }));
  await until(0.5);
  const o1 = await E(() => window.overdub.start.window().open);
  // two rounds, the second without the first's stray kick
  const BEAT = [[0, 'kick'], [2, 'snare'], [4, 'kick'], [5, 'kick'], [6, 'snare'], ...[0, 1, 2, 3, 4, 5, 6, 7].map((x) => [x, 'hat'])];
  await E((plan) => { const o = window.overdub, g = o.engine.gridBeat, now = performance.now(); for (const [at, row] of plan) o.start.tap(row, now + (at - g) * 500); }, [...BEAT.map(([x, r]) => [x + 0.02, r]), [3.52, 'kick'], ...BEAT.map(([x, r]) => [x + 7.98, r])]);
  await until(16.3, { grid: true });
  const r3 = await E(() => ({ c: window.overdub.start.click(), line: document.querySelector('.st-status').textContent, preview: window.overdub.store.get().tracks[0].clips.flatMap((x) => x.notes).length }));
  await page.keyboard.press('Space');
  await step(s, 'in');
  const a = await song(s), notes = a.tracks[0].clips[0].notes;
  t.ok(c.beat < 0 && c.click && !c.open && !c.hist && o1, `over a click: a bar of count-in at the speed picked, then the window opens; nothing in the song yet`);
  t.ok(r3.c.rounds === 2 && r3.preview === 13 && a.hist.join() === 'you: your beat, 2 bars at 120 BPM' && place(notes) === place(BEAT.map(([x, r]) => ({ p: { kick: 36, snare: 38, hat: 42 }[r], t: x }))) && (await E(() => window.overdub.engine.metronome)) === was,
    `rounds fold: the kick played once of twice drops out of what plays under you ("${r3.line}") and of what lands, one step; the click is given back`);
  await undo(s);
  await atDoor(s);

  // leaving: Esc asks once after hits, the take goes to Takes, an agent's change waits meanwhile
  await door(s, 'Tap a beat');
  await step(s, 'play');
  await rock(s, { rounds: 2 });
  const ag = await E(async () => { const o = window.overdub; return { edit: (await o.tools.run('apply_ops', { label: 'x', ops: [{ type: 'project.set', patch: { tempo: 90 } }] }, { by: 'claude' })).error, read: (await o.tools.run('get_project', {}, { by: 'claude' })).error, caps: o.input.capture.list({ all: true }).length }; });
  await page.keyboard.press('Escape');
  await wait(60);
  const ask = await E(() => ({ step: window.overdub.start.step, line: document.querySelector('.st-status')?.textContent }));
  await page.keyboard.press('Escape');
  await atDoor(s);
  const left = await E(() => ({ caps: window.overdub.input.capture.list({ all: true }).length, hist: window.overdub.store.history.length, tracks: window.overdub.store.get().tracks.length }));
  t.ok(ag.edit === 'recording' && !ag.read && ask.step === 'play' && /^Leave without keeping this take\?/.test(ask.line) && left.caps === ag.caps + 1 && !left.hist && !left.tracks, `while you play an agent's change waits; Esc asks first, and leaving keeps the take in Takes and nothing in the song`);

  // a hum in your own time that never settles on a beat lands all the same
  await door(s, 'Hum a tune');
  await step(s, 'hum');
  await page.getByRole('button', { name: 'No beat; I’ll hum freely' }).click();
  await wait(looseSecs * 1000 + 100);
  await page.keyboard.press('Space');
  await step(s, 'in');
  const f = await song(s), ps = () => E(() => window.overdub.store.get().tracks[0].clips[0].notes.map((n) => n.p).join(' '));
  const tune = [await ps()];
  for (const on of ['false', 'true']) { await page.click('.st-tune'); await holds((v) => document.querySelector('.st-tune')?.getAttribute('aria-pressed') === v, on); tune.push(await ps()); }
  const hist = await E(() => window.overdub.store.history.length);
  t.ok(f.names.join() === 'Melody' && f.tracks[0].clips[0].notes.length >= 6 && f.hist.length === 1 && hist === 1 && tune[2] === tune[0] && tune[1] !== tune[0], `a free hum with no steady beat lands on a Melody at its best reading (${f.tempo} BPM, ${tune[0]}); In tune off (${tune[1]}) and on again are the same step`);
  await page.keyboard.press('Escape');
  await step(s, null);

  // Song > Start a song never replaces a song without asking, and Undo brings it back
  await page.click('.sm-btn');
  await page.click('.sm-start');
  await holds(() => /^Start a new song\?/.test(document.querySelector('.sm-confirm')?.textContent || ''));
  const q = await E(() => ({ step: window.overdub.start.step, notes: window.overdub.store.get().tracks[0].clips[0].notes.length, title: window.overdub.store.get().title }));
  await page.click('.sm-confirm .ew-btn-primary');
  await step(s, 'play');
  const y = await E(() => ({ clips: window.overdub.store.get().tracks.reduce((n, x) => n + x.clips.length, 0), recent: window.overdub.exporter.recent()[0]?.title }));
  t.ok(!q.step && q.notes > 0 && y.clips === 0 && y.recent === q.title, `Start a song, from a song with something in it, asks first; then the stage is open on a blank one and the old song is in Recent songs`);
  await errors('click', s);
}

/* ================================================================ the first minute, from the welcome */
async function minute(b) {
  const s = await studio(b, { query: 'demo' });
  const { page, E, wait, holds, recorder } = s;
  await holds(() => !!document.querySelector('.ar-welcome .ar-welcome-own'));
  const take = async (keys) => {
    await E(() => { document.activeElement?.blur?.(); });
    await page.keyboard.press('KeyR');
    await recorder('rec');
    for (const k of keys) { await s.press(k, 70); await wait(180); }
    await page.keyboard.press('Space');
    await recorder('idle');
    await wait(300);
  };
  // the toasts keep off the detail pane and the tour's card
  const clear = () => E(() => {
    const r = (q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
    const off = [...r('.ew-region-bottom'), ...r('.ob:not(.out)')], ts = r('.ew-toast:not(.out)');
    return ts.length > 0 && !ts.some((a) => off.some((c) => a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1));
  });
  const mine = () => E(() => { const o = window.overdub, p = o.store.get(), n = (name) => (p.tracks.find((x) => x.name === name)?.clips || []).filter((c) => !c.mute).reduce((k, c) => k + c.notes.filter((x) => (x.by || c.by) === 'you').length, 0); return { names: p.tracks.map((x) => x.name).join(), drums: n('Drums') + n('Taps'), keys: n('Keys') + n('Tune'), end: Math.max(0, ...p.tracks.flatMap((x) => x.clips.map((c) => c.start + c.length))), hist: o.store.history.length, card: document.querySelector('.ob:not(.out)')?.textContent || '', loop: p.loop, title: p.title }; });
  const overIt = async () => { await page.click('.ob button:has-text("Play keys over it")'); await holds(() => !!window.overdub.input.qwerty?.on); await wait(100); };
  const last = async () => { await E(() => { const o = window.overdub; o.engine.stop(); o.input.qwerty.toggle(false); for (let i = 0; i < 4 && o.onboard.step !== 'done'; i++) o.onboard.skip(); }); await holds(() => window.overdub.onboard.step === 'done'); await wait(60); };

  await page.click('.ar-welcome-own');
  await holds(() => window.overdub.onboard.step === 'take' && window.overdub.engine.playing && window.overdub.store.get().tracks.length === 1);
  const own = await E(() => ({ recent: window.overdub.exporter.recent()[0]?.title, loop: window.overdub.store.get().loop, click: window.overdub.engine.metronome }));
  await take(['KeyF', 'KeyJ', 'KeyK', 'KeyL']);
  const beat = await mine(), c1 = await clear();
  await overIt();
  await take(['KeyA', 'KeyS', 'KeyD', 'KeyF']);
  const c2 = await clear();
  await last();
  const done = await mine();
  t.ok(own.recent === 'Night Shift' && own.loop.on && own.loop.end - own.loop.start === 8 && own.click && beat.names === 'Drums' && beat.drums >= 4 && done.names === 'Drums,Keys' && done.keys >= 3 && done.card.includes(`your ${done.drums} hits and ${done.keys} notes`),
    `Make your own: a new song (Night Shift in Recent songs), a 2-bar loop and the click; R and the pads, then keys over it; the last card counts what is in the song (${done.drums} hits, ${done.keys} notes)`);
  t.ok(c1 && c2, 'each take\'s toast stays off the Takes list and the tour\'s card');
  await page.click('.ob button:has-text("Make it 8 bars")');
  await holds((n) => window.overdub.store.history.length === n, done.hist + 1);
  const eight = await mine();
  await undo(s);
  const two = await mine();
  t.ok(eight.end === done.end * 4 && eight.end === 32 && eight.drums === done.drums * 4 && eight.keys === done.keys * 4 && two.end === done.end && two.drums === done.drums && two.keys === done.keys, `Make it 8 bars plays the beat and the tune four times, one step; one undo and it is 2 bars again`);
  await E(() => window.overdub.onboard.stop());

  // on the demo: your parts on tracks of their own, the song's untouched, from wherever the playhead was
  await E(async () => { const o = window.overdub; await o.exporter.openRecent(o.exporter.recent().findIndex((e) => e.title === 'Night Shift')); });
  await lightBand(page);
  await E(async () => { const o = window.overdub; await o.engine.play(0); o.engine.seek(12); });
  const theirs = () => E(() => JSON.stringify(window.overdub.store.get().tracks.filter((x) => !['Taps', 'Tune'].includes(x.name)).map((x) => [x.name, x.clips])));
  const demo0 = await theirs();
  await E(() => window.overdub.onboard.firstMinute('tap'));
  await wait(200);
  const at = await E(() => ({ beat: window.overdub.engine.beat, l: window.overdub.store.get().loop }));
  await take(['KeyF', 'KeyJ', 'KeyK', 'KeyL']);
  await overIt();
  await take(['KeyA', 'KeyD', 'KeyG']);
  await last();
  const dm = await mine();
  t.ok(at.beat >= at.l.start && at.beat < at.l.end && /Taps,Tune$/.test(dm.names) && dm.drums >= 4 && dm.keys >= 2 && (await theirs()) === demo0, `on the demo the playhead goes into the tour's loop, and your beat and tune go on Taps and Tune: not a note or a mute of Night Shift's own parts changes`);
  await E(() => { const o = window.overdub; o.onboard.stop(); o.engine.stop(); while (o.store.canUndo()) o.store.undo(); o.transport.click.set({ on: false }); o.input.emit('sketch:mode', 'hum'); });

  // Undo of Make your own, and Close: what the minute lent is given back
  await E(() => window.overdub.onboard.ownSong());
  await holds(() => window.overdub.onboard.minute === 'tap' && window.overdub.engine.metronome);
  await wait(300);
  await E(() => [...document.querySelectorAll('.ew-toast button')].reverse().find((x) => x.textContent === 'Undo').click());
  await holds(() => window.overdub.store.get().title === 'Night Shift' && window.overdub.onboard.minute === null);
  const un = await E(() => ({ title: window.overdub.store.get().title, mode: window.overdub.input.mode, click: window.overdub.engine.metronome }));
  await E(async () => { const o = window.overdub; o.onboard.stop(); o.engine.stop(); o.input.emit('sketch:mode', 'hum'); o.store.dispatch({ type: 'project.set', patch: { loop: { on: false, start: 0, end: 32 } } }, { by: 'you', label: 'a long loop, off' }); await o.onboard.firstMinute('tap'); });
  await wait(200);
  const lent = await E(() => ({ click: window.overdub.engine.metronome, mode: window.overdub.input.mode, len: window.overdub.store.get().loop.end - window.overdub.store.get().loop.start }));
  await page.click('.ob .ob-x');
  await wait(200);
  const shut = await E(() => ({ click: window.overdub.engine.metronome, mode: window.overdub.input.mode, sketch: window.overdub.input.sketchMode, loop: window.overdub.store.get().loop, by: window.overdub.store.history.at(-1).by }));
  t.ok(un.title === 'Night Shift' && un.mode !== 'tap' && !un.click && lent.click && lent.mode === 'tap' && lent.len === 8 && !shut.click && shut.mode !== 'tap' && shut.sketch === 'hum' && !shut.loop.on && shut.loop.end === 32 && shut.by === 'overdub',
    `Undo of Make your own brings Night Shift back with the pads and the click off; Close gives back the click, the pads and the loop the minute borrowed, signed by the house`);
  await errors('minute', s);
}

/* ================================================================ someone else's song, and the Circle */
async function theirs(b) {
  const project = { ...demoProject(), title: 'Their Song', loop: { on: true, start: 0, end: 8 } };   // (just what the first minute sets)
  const link = (await encodeShare(project, { from: { name: 'Sam', me: 'samSecret01' } })).hash;
  // a tour left half-way on a song of yours, its loop lent, then the link
  const s = await studio(b, { query: 'view=full&demo', init: () => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); if (!localStorage.getItem('overdub:welcomed')) { localStorage.setItem('overdub:welcomed', '1'); localStorage.setItem('overdub:onboard', JSON.stringify({ state: 'on', step: 'ask', lent: { loop: { on: true, start: 0, end: 8 }, was: { on: false, start: 0, end: 32 } } })); } } });
  const { page, E, wait, holds } = s;
  await E((h) => window.overdub.share.open(h), link);
  await holds(() => !!window.overdub.share.listening);
  await wait(300);
  const away = await E(() => !document.querySelector('.ob:not(.out)') && !window.overdub.onboard.active);
  await E(() => window.overdub.onboard.start({ force: true }));
  await wait(200);
  await E(() => document.querySelector('.ob .ob-x')?.click());
  await wait(200);
  const l = await E(() => ({ title: window.overdub.store.get().title, loop: window.overdub.store.get().loop, edited: !!window.overdub.share.edited }));
  await E(() => window.overdub.share.leave());
  await holds(() => !window.overdub.share.listening);
  t.ok(away && l.title === 'Their Song' && l.loop.on && l.loop.end === 8 && !l.edited && (await E(() => window.overdub.store.get().title)) === 'Night Shift', 'the tour stays away from a song someone sent, and closing it there leaves their loop alone and the song unedited');

  // the Circle: a ring a track, a tap on one selects it, looking changes nothing
  await page.goto(b.base + '/app/?view=round&demo=night-shift', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1' && !!window.overdub?.round?.geom?.(), null, { timeout: 30000 });
  await wait(200);
  const before = await E(() => JSON.stringify({ ...window.overdub.store.get(), meta: null }));
  const pt = await E(() => { const g = window.overdub.round.geom(), q = document.querySelector('.rd-cv').getBoundingClientRect(), r = g.rings[2], m = (r.r0 + r.r1) / 2; return { x: q.x + g.cx + Math.cos(0.4) * m, y: q.y + g.cy + Math.sin(0.4) * m, id: r.id, rings: g.rings.length, tracks: window.overdub.store.get().tracks.length }; });
  await page.mouse.click(pt.x, pt.y);
  await wait(100);
  await page.getByRole('button', { name: 'Chorus', exact: true }).click();
  await wait(100);
  const r = await E(() => ({ sel: window.overdub.ui.state.selection.track, page: window.overdub.round.page()?.name, song: JSON.stringify({ ...window.overdub.store.get(), meta: null }) }));
  await page.getByRole('button', { name: 'Timeline view' }).click();
  await wait(60);
  t.ok(pt.rings === Math.min(8, pt.tracks) && r.sel === pt.id && r.page === 'Chorus' && r.song === before && (await E(() => window.overdub.ui.active('center'))) === 'arranger', 'the Circle: a ring a track, a tap on a ring selects its track, turning to the Chorus changes nothing in the song, and Timeline view goes back');
  await errors('theirs', s);
}

/* ================================================================ a phone */
async function phone(b) {
  const s = await studio(b, { query: 'new', phone: true });
  const { page, E, wait, holds } = s;
  await atDoor(s);
  const wide = [];
  const look = async () => { wide.push(await E(() => document.documentElement.scrollWidth)); };
  const inReach = (q) => E((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height >= 44; }, q);
  await look();
  await page.tap('.st-way-b[data-way="Tap a beat"]');
  await step(s, 'play');
  await look();
  await page.dispatchEvent('.st-pad[data-row="kick"]', 'pointerdown');
  const tap = await E(() => document.querySelector('.st-status').textContent);
  await E(() => window.overdub.start.again());
  await rock(s);
  await holds(() => /times round\./.test(document.querySelector('.st-status')?.textContent || ''));
  const doneIn = await inReach('.st-done');
  await page.tap('.st-done');
  await step(s, 'in');
  await look();
  t.ok(wide.every((x) => x <= 390) && /^1 hit\.$/.test(tap) && doneIn && (await inReach('.st-next')), `a phone: a pad fires as the finger lands, Done and the next part are in reach, nothing runs off the side (${wide.join(', ')} px)`);
  // a finger beside a track's name selects the track; it soloed it (the nearest button took the tap)
  await E(() => window.overdub.start.close({ to: 'song' }));
  await wait(300);
  const cdp = await s.context.newCDPSession(page);
  const finger = async ([x, y]) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 6, radiusY: 6, force: 1 }] }); await wait(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(200); return E(() => { const o = window.overdub, tr = o.store.get().tracks[0]; return { solo: !!tr.solo, sel: o.ui.state.selection.track === tr.id }; }); };
  const g = await E(() => { window.overdub.ui.select({ track: null }); const hd = document.querySelector('.ar-head'), n = hd.querySelector('.ar-hname').getBoundingClientRect(), so = hd.querySelector('.ar-hb-solo').getBoundingClientRect(); return { beside: [n.right + 10, n.top + n.height / 2 + 4], solo: [so.left + so.width / 2, so.top + so.height / 2] }; });
  const x1 = await finger(g.beside), x2 = await finger(g.solo);
  t.ok(x1.sel && !x1.solo && x2.solo, 'a tap beside a track\'s name selects it and never solos it; a tap on S does');
  await errors('phone', s);
}

const ONLY = process.env.ONLY?.split(',');
const b = await open(BARE);
try {
  await Promise.all([run, click, minute, theirs, phone].filter((f) => !ONLY || ONLY.includes(f.name)).map(async (f) => {
    try { await f(b); } catch (e) { t.ok(false, `${f.name} threw: ${e?.stack || e}`); }
  }));
} finally { await b.close(); }
t.done();
