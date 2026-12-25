// Words heard from singing, and where each line falls (docs/research/SINGING-SHEET.md §3.2-§3.4; the singing sheet's
// stream C): input/words.js on a stubbed SpeechRecognition (the checks' Chromium has no on-device recognizer, and Node
// has none at all), so what's held is what the module asks of the browser: every recognizer and every availability or
// install question with processLocally: true, nothing made where the browser can't hear on this computer, the install
// only by the call that asks for it; the phrases filed under the part they were sung in; a draft never written over a
// typed line, Keep one step by you; and core/liveroom/guitar/sing.js linesOf on fake.js's voice.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { sheetOf, roomOf } from '../../app/src/core/liveroom/model.js';
import { createWords, wordsCtor, WORDS_CANT, WORDS_GET, WORDS_GETTING } from '../../app/src/input/words.js';
import { linesOf } from '../../app/src/core/liveroom/guitar/sing.js';
import { hear } from '../../app/src/input/hum.js';
import {
  HEARD_LAG,
  cleanHeard,
  beatAt,
  fileHeard,
  draftRows,
  planKeep,
  planTimes,
  timesOf,
  wordsUnder,
  sheetSectionOf,
  partsSung,
  wordless,
} from '../../app/src/ui/liveroom/guitar/heard-plans.js';
import { LINES } from '../../app/src/ui/liveroom/guitar/heard-lines.js';
import { voice, SR } from '../../tools/liveroom/fake.js';

/* ------------------------------------------------------------------------------------------- a stubbed recognizer */
// Chrome's shape (the Web Speech API with on-device recognition, M139+): static available() and install(), and on an
// instance lang, continuous, interimResults, processLocally, phrases, start(track), stop(), onresult/onerror/onend.
// Google Chrome, as navigator.userAgentData names it (words.js asks nothing of any other browser)
const CHROME = {
  userAgentData: {
    brands: [
      { brand: 'Google Chrome', version: '156' },
      { brand: 'Chromium', version: '156' },
    ],
  },
};
function stubScope({ state = 'available', installs = true, keepsLocal = true, phrases = true } = {}) {
  const log = { asked: [], installed: [], made: [], started: [] };
  let st = state;
  class SR_ {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = true;
      this._local = false;
      this.phrases = [];
      log.made.push(this);
    }
    get processLocally() {
      return this._local;
    }
    set processLocally(v) {
      if (keepsLocal) this._local = !!v;
    }
    start(track) {
      if (this.running) throw new Error('InvalidStateError');
      this.running = true;
      log.started.push({ rec: this, track, local: this._local });
    }
    stop() {
      if (!this.running) return;
      this.running = false;
      queueMicrotask(() => this.onend?.({}));
    }
    // (the browser's side, for the test: a finished phrase, an error, the end)
    say(text, extra = {}) {
      this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true }, extra)] });
    }
    end() {
      this.running = false;
      this.onend?.({});
    }
    static async available(o) {
      log.asked.push(o);
      return st;
    }
    static async install(o) {
      log.installed.push(o);
      if (installs) st = 'available';
      return installs;
    }
  }
  if (!phrases) delete SR_.prototype.phrases;
  else Object.defineProperty(SR_.prototype, 'phrases', { value: [], writable: true });
  class Phrase {
    constructor(phrase, boost) {
      this.phrase = phrase;
      this.boost = boost;
    }
  }
  return {
    log,
    scope: { SpeechRecognition: SR_, SpeechRecognitionPhrase: Phrase, navigator: CHROME },
    set: (s) => {
      st = s;
    },
  };
}
const fakeTrack = () => ({ kind: 'audio', readyState: 'live' });

describe('input/words.js: on this computer, or not at all', () => {
  test('no recognizer at all (Firefox, Node): unavailable, and nothing is made', async () => {
    const w = createWords({ scope: {} });
    assert.equal(await w.available(), 'unavailable');
    assert.equal(await w.install(), false);
    assert.deepEqual(await w.start(fakeTrack()), { ok: false, error: WORDS_CANT });
  });
  test('Safari’s webkitSpeechRecognition (no available(), no processLocally): never used', async () => {
    let made = 0;
    class Webkit {
      constructor() {
        made++;
      }
      start() {}
    }
    const w = createWords({ scope: { webkitSpeechRecognition: Webkit, navigator: CHROME } });
    assert.equal(wordsCtor({ webkitSpeechRecognition: Webkit, navigator: CHROME }), null);
    assert.equal(await w.available(), 'unavailable');
    assert.equal((await w.start(fakeTrack())).error, WORDS_CANT);
    assert.equal(made, 0);
  });
  test('a Chrome too old for processLocally (it would send the audio away): unavailable', async () => {
    class Old {
      start() {}
      static async available() {
        return 'available';
      }
      static async install() {
        return true;
      }
    }
    assert.equal(wordsCtor({ SpeechRecognition: Old, navigator: CHROME }), null);
    assert.equal(
      await createWords({ scope: { SpeechRecognition: Old, navigator: CHROME } }).available(),
      'unavailable',
    );
  });
  test('Chromium without Google’s speech service (its renderer crashes on available()): never asked', async () => {
    const S = stubScope();
    const chromium = {
      ...S.scope,
      navigator: {
        userAgentData: {
          brands: [
            { brand: 'HeadlessChrome', version: '151' },
            { brand: 'Chromium', version: '151' },
          ],
        },
      },
    };
    assert.equal(wordsCtor(chromium), null);
    assert.equal(await createWords({ scope: chromium }).available(), 'unavailable');
    assert.equal((await createWords({ scope: chromium }).start(fakeTrack())).error, WORDS_CANT);
    assert.equal(await createWords({ scope: { ...S.scope, navigator: {} } }).available(), 'unavailable');
    assert.equal(S.log.asked.length, 0);
    assert.equal(S.log.made.length, 0);
  });
  test('downloadable: start says the install line; install() fetches the pack; then it listens on the take’s track', async () => {
    const S = stubScope({ state: 'downloadable' });
    const w = createWords({
      scope: S.scope,
      langs: ['en-US'],
      phrases: ['Paper Moon', 'Verse', 'down by the water line'],
    });
    assert.equal(await w.available(), 'downloadable');
    assert.deepEqual(await w.start(fakeTrack()), { ok: false, error: WORDS_GET });
    assert.equal(S.log.made.length, 0, 'nothing made before the pack is in');
    assert.equal(S.log.installed.length, 0, 'the pack is never fetched without install()');
    assert.equal(await w.install(), true);
    assert.deepEqual(S.log.installed, [{ langs: ['en-US'], processLocally: true }]);
    const track = fakeTrack();
    assert.deepEqual(await w.start(track), { ok: true });
    assert.equal(S.log.started.length, 1);
    const { rec, track: got, local } = S.log.started[0];
    assert.equal(got, track, 'started on the track it was given, not the default mic');
    assert.equal(local, true);
    assert.equal(rec.continuous, true);
    assert.equal(rec.interimResults, false);
    assert.equal(rec.lang, 'en-US');
    assert.deepEqual(
      rec.phrases.map((x) => x.phrase),
      ['Paper Moon', 'Verse', 'down by the water line'],
    );
    for (const o of S.log.asked) assert.equal(o.processLocally, true, 'every availability question is on-device');
  });
  test('downloading says so; unavailable says the can’t line and makes nothing', async () => {
    const S = stubScope({ state: 'downloading' });
    assert.deepEqual(await createWords({ scope: S.scope }).start(fakeTrack()), { ok: false, error: WORDS_GETTING });
    S.set('unavailable');
    assert.deepEqual(await createWords({ scope: S.scope }).start(fakeTrack()), { ok: false, error: WORDS_CANT });
    assert.equal(S.log.made.length, 0);
  });
  test('a recognizer that won’t keep processLocally is never started', async () => {
    const S = stubScope({ keepsLocal: false });
    const r = await createWords({ scope: S.scope }).start(fakeTrack());
    assert.equal(r.ok, false);
    assert.equal(r.error, WORDS_CANT);
    assert.equal(S.log.started.length, 0);
  });
  test('no track: refused (it never opens the default mic on its own)', async () => {
    const S = stubScope();
    const r = await createWords({ scope: S.scope }).start();
    assert.equal(r.ok, false);
    assert.equal(S.log.started.length, 0);
  });
  test('results arrive with their time; a recognizer that ends by itself is started again; stop ends it', async () => {
    const S = stubScope({ phrases: false });
    const w = createWords({ scope: S.scope, phrases: ['x'] });
    const got = [],
      ends = [];
    w.on('result', (e) => got.push(e));
    w.on('end', () => ends.push(1));
    const track = fakeTrack();
    await w.start(track);
    const r1 = S.log.started[0].rec;
    r1.say('  down by the   water line ');
    assert.equal(got.length, 1);
    assert.equal(got[0].text, 'down by the water line');
    assert.ok(Number.isFinite(got[0].at));
    assert.equal(got[0].start, undefined, 'no start without speechStartTime');
    // (the browser ends it while the take still runs: a new one on the same track, every one on-device)
    r1.end();
    assert.equal(S.log.started.length, 2);
    assert.equal(S.log.started[1].track, track);
    assert.ok(S.log.started.every((x) => x.local));
    assert.equal(ends.length, 0);
    w.stop();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(ends.length, 1);
    assert.equal(w.listening(), false);
  });
  test('a fatal error stops it for good; speechStartTime, where given, is the phrase’s start', async () => {
    const S = stubScope();
    const w = createWords({ scope: S.scope });
    const errs = [],
      got = [];
    w.on('error', (e) => errs.push(e.error));
    w.on('result', (e) => got.push(e));
    await w.start(fakeTrack());
    const rec = S.log.started[0].rec;
    const st = performance.now() - 500;
    rec.say('hold on', { speechStartTime: st });
    assert.equal(got[0].start, st);
    rec.onerror({ error: 'language-not-supported' });
    rec.end();
    assert.deepEqual(errs, ['language-not-supported']);
    assert.equal(S.log.started.length, 1, 'not started again after a fatal error');
  });
  test('the can’t line is the room’s, word for word', () => {
    assert.equal(LINES['heard.cant'].text(), WORDS_CANT);
    assert.equal(LINES['heard.get'].text(), WORDS_GET);
  });
});

/* ------------------------------------------------------------------------------------------- the song */
// a front-room-ish song: Verse (beats 0-16) and Chorus (16-32), a paper with a verse of chords alone and a chorus typed
function song() {
  const store = createStore(createProject());
  const r = store.dispatch(
    [
      { type: 'section.add', ref: 'v', section: { name: 'Verse', start: 0, length: 16 } },
      { type: 'section.add', ref: 'c', section: { name: 'Chorus', start: 16, length: 16 } },
      {
        type: 'sheet.section.add',
        section: {
          id: 'ss_v',
          name: 'Verse',
          lines: [
            { id: 'sl_v1', text: '[G]   [Em]' },
            { id: 'sl_v2', text: '| C | D |' },
            { id: 'sl_v3', text: '' },
          ],
        },
      },
      {
        type: 'sheet.section.add',
        section: {
          id: 'ss_c',
          name: 'Chorus',
          lines: [
            { id: 'sl_c1', text: 'Hold [C]on' },
            { id: 'sl_c2', text: 'till the [G]morning' },
          ],
        },
      },
    ],
    { by: 'you' },
  );
  assert.ok(r.ok, r.error);
  return store;
}
const json = (p) => JSON.stringify({ ...p, meta: null });

describe('the draft: heard phrases filed by when they were sung', () => {
  test('cleanHeard: plain words, no brackets, no full stop', () => {
    assert.equal(cleanHeard(' Down by the [water] line. '), 'Down by the water line');
    assert.equal(cleanHeard('{x} | y'), 'x y');
    assert.equal(cleanHeard(''), '');
    assert.ok(cleanHeard('la '.repeat(120)).length <= 200);
  });
  test('beatAt reads the transport’s timeline, a little past its end, never before it', () => {
    const tl = [
      { t: 1000, beat: 0 },
      { t: 2000, beat: 2 },
    ];
    assert.equal(beatAt(tl, 500), null);
    assert.equal(beatAt(tl, 1500), 1);
    assert.equal(beatAt(tl, 2500), 3);
    assert.equal(beatAt(tl, 9000), null);
  });
  test('each result goes under the part it was sung in: its arrival less the lag', () => {
    const p = song().get();
    // 120 BPM: two beats a second, from t = 0 ms at beat 0
    const tl = [
      { t: 0, beat: 0 },
      { t: 20000, beat: 40 },
    ];
    const results = [
      { text: 'Somewhere a paper moon', at: 2000 + HEARD_LAG * 1000 }, // sung at beat 4: the verse
      { text: 'hangs over the sea.', at: 6000 + HEARD_LAG * 1000 }, // beat 12: the verse
      { text: 'Hold on', at: 8200 + HEARD_LAG * 1000 }, // beat 16.4: the chorus
      { text: 'and on', at: 9000, start: 7000 }, // its start, where given: beat 14, the verse
      { text: '   ', at: 9500 },
    ];
    const f = fileHeard(p, results, (ms) => beatAt(tl, ms));
    assert.equal(f.length, 4);
    assert.deepEqual(
      f.map((x) => [x.text, x.beat, x.section]),
      [
        ['Somewhere a paper moon', 4, 'ss_v'],
        ['hangs over the sea', 12, 'ss_v'],
        ['Hold on', 16.4, 'ss_c'],
        ['and on', 14, 'ss_v'],
      ],
    );
    assert.equal(sheetSectionOf(p, f[2].part), 'ss_c');
  });
  test('the parts a take sang: its body over a beat of each, not the hair of lead before its part’s 1', () => {
    const p = song().get();
    // a chorus take as the recorder lands it: 0.05 beats early, sung past the end with a ring
    assert.deepEqual(partsSung(p, { start: 15.95, length: 18, ringing: 2 }), ['ss_c']);
    assert.deepEqual(partsSung(p, { start: 15.95, length: 16.05 }), ['ss_c']);
    // a whole-song pass sings both; a take that runs a beat into the chorus sang it too
    assert.deepEqual(partsSung(p, { start: -0.05, length: 32 }), ['ss_v', 'ss_c']);
    assert.deepEqual(partsSung(p, { start: 8, length: 9 }), ['ss_v', 'ss_c']);
    // the ring isn't singing (a clip's tail, the deck's ringing)
    assert.deepEqual(partsSung(p, { start: 8, length: 10, tail: 2 }), ['ss_v']);
    assert.deepEqual(partsSung(p, { start: 'x', length: 4 }), []);
  });
  test('wordless: a section with a line that has no words (chords alone count as none)', () => {
    const p = song().get();
    assert.equal(wordless(p, 'ss_v'), true);
    assert.equal(wordless(p, 'ss_c'), false);
    assert.equal(wordless(p, 'ss_nope'), false);
  });
  test('draftRows: one phrase a line in order, extra phrases offered as new lines', () => {
    const p = song().get();
    const heard = [
      { text: 'a', beat: 1, part: 'x', section: 'ss_v', at: 1 },
      { text: 'b', beat: 5, part: 'x', section: 'ss_v', at: 2 },
      { text: 'c', beat: 9, part: 'x', section: 'ss_v', at: 3 },
      { text: 'd', beat: 13, part: 'x', section: 'ss_v', at: 4 },
      { text: 'other', beat: 17, part: 'y', section: 'ss_c', at: 5 },
    ];
    assert.deepEqual(draftRows(p, 'ss_v', heard), [
      { line: 'sl_v1', text: 'a' },
      { line: 'sl_v2', text: 'b' },
      { line: 'sl_v3', text: 'c' },
      { line: null, text: 'd' },
    ]);
    assert.deepEqual(draftRows(p, 'ss_c', heard), [{ line: 'sl_c1', text: 'other' }]);
    assert.deepEqual(draftRows(p, 'ss_nope', heard), []);
  });
  test('the second chorus of a whole-song pass doesn’t double the first’s rows', () => {
    const p = song().get();
    const heard = [
      { text: 'hold on', beat: 17, part: 'c1', section: 'ss_c', at: 1 },
      { text: 'hold on', beat: 49, part: 'c2', section: 'ss_c', at: 9 },
    ];
    assert.deepEqual(draftRows(p, 'ss_c', heard), [{ line: 'sl_c1', text: 'hold on' }]);
  });
});

describe('Keep: one step by you, never over a typed line', () => {
  test('lines with no words get them (chords spread over them), typed lines get an alternate, extras a new line', () => {
    const store = song();
    const before = json(store.get());
    const rows = [
      { line: 'sl_v1', text: 'Somewhere a paper moon' },
      { line: 'sl_v2', text: 'hangs over the sea' },
      { line: 'sl_v3', text: 'and the tide' },
      { line: null, text: 'comes in' },
    ];
    const plan = planKeep(store.get(), 'ss_v', rows);
    assert.equal(plan.set, 3);
    assert.equal(plan.added, 1);
    const r = store.dispatch(plan.ops, { by: 'you', label: plan.label });
    assert.ok(r.ok, r.error);
    const sec = sheetOf(store.get()).sections.find((s) => s.id === 'ss_v');
    assert.equal(sec.lines[0].text, '[G]Somewhere a [Em]paper moon');
    assert.equal(sec.lines[1].text, '[C]hangs over [D]the sea');
    assert.equal(sec.lines[2].text, 'and the tide');
    assert.equal(sec.lines[3].text, 'comes in');
    assert.ok(sec.lines.every((l) => l.by === 'you'));
    assert.equal(store.history.at(-1).by, 'you');
    assert.equal(store.history.at(-1).label, 'Words for Verse');
    // one step: ⌘Z puts the paper back exactly
    store.undo();
    assert.equal(json(store.get()), before);
  });
  test('typed words stay: the heard ones go in the margin, the ones there kept with their authors', () => {
    const store = song();
    assert.ok(
      store.dispatch(
        [{ type: 'sheet.line.alts', section: 'ss_c', line: 'sl_c2', alts: [{ text: 'till the evening' }] }],
        { by: 'claude' },
      ).ok,
    );
    const rows = [
      { line: 'sl_c1', text: 'hold on.' }, // the words there already (case and stop aside)
      { line: 'sl_c2', text: 'until the morning' },
    ];
    const plan = planKeep(store.get(), 'ss_c', rows);
    assert.equal(plan.same, 1);
    assert.equal(plan.alts, 1);
    assert.ok(store.dispatch(plan.ops, { by: 'you', label: plan.label }).ok);
    const sec = sheetOf(store.get()).sections.find((s) => s.id === 'ss_c');
    assert.equal(sec.lines[0].text, 'Hold [C]on');
    assert.equal(sec.lines[1].text, 'till the [G]morning');
    assert.deepEqual(sec.lines[1].alts, [
      { text: 'till the evening', by: 'claude' },
      { text: 'until the morning', by: 'you' },
    ]);
  });
  test('a full margin leaves the heard line out and says how many', () => {
    const store = song();
    assert.ok(
      store.dispatch(
        [
          {
            type: 'sheet.line.alts',
            section: 'ss_c',
            line: 'sl_c1',
            alts: [{ text: 'a' }, { text: 'b' }, { text: 'c' }],
          },
        ],
        { by: 'you' },
      ).ok,
    );
    const plan = planKeep(store.get(), 'ss_c', [{ line: 'sl_c1', text: 'hang on' }]);
    assert.equal(plan.full, 1);
    assert.equal(plan.ops.length, 0);
  });
  test('a line taken out since the draft: its words don’t land elsewhere', () => {
    const store = song();
    const plan = planKeep(store.get(), 'ss_c', [{ line: 'sl_gone', text: 'x' }]);
    assert.equal(plan.ops.length, 0);
  });
  test('wordsUnder: a line of chords alone spreads them over the words in order', () => {
    assert.equal(
      wordsUnder('[G]   [Em]   [C]', 'one two three four five six'),
      '[G]one two [Em]three four [C]five six',
    );
    assert.equal(wordsUnder('| G | Em |', 'down by the water'), '[G]down by [Em]the water');
    assert.equal(wordsUnder('', 'just words'), 'just words');
    assert.equal(wordsUnder('[G]la la', 'la la la'), '[G]la la la');
  });
  test('the copy keeps its shape both ways', () => {
    for (const [id, L] of Object.entries(LINES)) {
      for (const v of [
        {},
        { section: 'Verse 2', n: 3, set: 2, alts: 1, added: 1, full: 1, secs: 24 },
        { section: 'Chorus', n: 1, set: 0, alts: 0, added: 0, full: 0, secs: 0.2 },
      ]) {
        const t = L.text(v);
        assert.ok(t && !/undefined|NaN|\s{2}|!/.test(t), `${id}: ${t}`);
        assert.ok(!/\bI\b/.test(t), `${id} says I: ${t}`);
      }
    }
  });
});

/* ------------------------------------------------------------------------------------------- the line times */
// fake.js's voice: formant vowels on the notes given, seeded; three sung phrases a breath apart
const BPM = 96,
  SPB = 60 / BPM,
  COUNT = 4;
function sung(phrases, { seed = 9 } = {}) {
  const notes = [];
  for (const [b, ps, d] of phrases) ps.forEach((p, i) => notes.push([COUNT + b + i * d, p, d]));
  return voice(notes, { bpm: BPM, seed, peak: -16 });
}
const segsOf = (v) => hear(v.buf, SR).segs;

describe('linesOf: where each line starts in its part', () => {
  const part = { from: COUNT * SPB, length: 12, spb: SPB };
  test('three phrases, three lines: each line’s time within a beat of where it was sung', () => {
    const v = sung([
      [0, [62, 64, 66, 67], 0.75],
      [4.5, [69, 67, 66], 0.75],
      [8, [64, 62, 64, 62], 0.5],
    ]);
    const got = linesOf(segsOf(v), 3, part);
    assert.ok(got, 'times came back');
    [0, 4.5, 8].forEach((want, i) => assert.ok(Math.abs(got[i] - want) < 1, `line ${i + 1}: ${got[i]} for ${want}`));
    // rounded to a thousandth, inside the part
    assert.ok(got.every((x) => x === Math.round(x * 1000) / 1000 && x >= 0 && x <= 12));
  });
  test('a breath inside a line doesn’t start the next line; the longest silences do', () => {
    // line 2 is sung in two breaths (a short gap at beat 6.25), the lines a beat and a half apart
    const segs = [
      { t0: 0, t1: 2.5 },
      { t0: 4, t1: 5.9 },
      { t0: 6.25, t1: 7 },
      { t0: 8.5, t1: 11 },
    ].map((s) => ({ t0: part.from + s.t0 * SPB, t1: part.from + s.t1 * SPB, midi: 60, conf: 0.9, db: -20 }));
    const got = linesOf(segs, 3, part);
    assert.deepEqual(got, [0, 4, 8.5]);
  });
  test('a line nobody sang is null; the others keep their times', () => {
    const segs = [
      { t0: 0, t1: 3 },
      { t0: 8, t1: 11 },
    ].map((s) => ({ t0: part.from + s.t0 * SPB, t1: part.from + s.t1 * SPB }));
    assert.deepEqual(linesOf(segs, 3, part), [0, null, 8]);
  });
  test('a pickup sung before the part’s 1 starts its line at 0; what’s sung past the part is left out', () => {
    const segs = [
      { t0: -1, t1: 3 },
      { t0: 6, t1: 10 },
      { t0: 13, t1: 15 },
    ].map((s) => ({ t0: part.from + s.t0 * SPB, t1: part.from + s.t1 * SPB }));
    assert.deepEqual(linesOf(segs, 2, part), [0, 6]);
  });
  test('nothing sung, no lines, or no part: null', () => {
    assert.equal(linesOf([], 3, part), null);
    assert.equal(linesOf([{ t0: 1, t1: 2 }], 0, part), null);
    assert.equal(linesOf([{ t0: 1, t1: 2 }], 3, { from: 0, length: 0, spb: 0.5 }), null);
    assert.equal(linesOf([{ t0: 100, t1: 101 }], 3, part), null);
  });
  test('timesOf places the part by the clip, and planTimes writes them on the part, kept running forward', () => {
    const store = song();
    const p0 = store.get();
    // the take: its recording starts a bar before the chorus (the count), its clip from the chorus's 1
    const v = sung([
      [0, [62, 64, 66], 1],
      [8, [67, 66, 64], 1],
    ]);
    // (song tempo 120 by default: spb 0.5; fake sang at 96, so put the part on the song's clock by hand)
    const segs = segsOf(v).map((s) => ({
      ...s,
      t0: (s.t0 - COUNT * SPB) * (0.5 / SPB) + 2,
      t1: (s.t1 - COUNT * SPB) * (0.5 / SPB) + 2,
    }));
    const chorus = p0.sections.find((s) => s.name === 'Chorus');
    const clip = { start: chorus.start, length: 16, offset: 2 };
    const lines = timesOf(segs, p0, { part: chorus.id, clip, sheetLines: ['sl_c1', 'sl_c2'] });
    assert.ok(lines && Math.abs(lines.sl_c1) < 1 && Math.abs(lines.sl_c2 - 8) < 1, JSON.stringify(lines));
    const ops = planTimes(p0, chorus.id, lines);
    assert.equal(ops.length, 1);
    const before = json(store.get());
    assert.ok(store.dispatch(ops, { by: 'overdub', label: 'Line times' }).ok);
    assert.deepEqual(roomOf(store.get()).parts[chorus.id].lines, lines);
    // the same again changes nothing; an older time out of order is dropped
    assert.deepEqual(planTimes(store.get(), chorus.id, lines), []);
    const later = planTimes(store.get(), chorus.id, { sl_c1: 9 });
    assert.deepEqual(later[0].patch.lines, { sl_c1: 9 });
    store.undo();
    assert.equal(json(store.get()), before);
  });
});
