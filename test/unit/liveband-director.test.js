// Claude leading the live band (agent/liveband-director.js), with a stand-in for the local server: no API is called.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import install, {
  createDirector,
  DIRECT_BAND_SCHEMA,
  readAnswer,
  readDirection,
  readDirections,
  runDirectBand,
  summarize,
} from '../../app/src/agent/liveband-director.js';
import { fakeApp } from './helpers/fake-app.js';

const brain = (o = {}) => ({
  bar: 10,
  beat: 1,
  key: { root: 'E', scale: 'minor' },
  chord: 'Em7',
  style: 'funk',
  feel: 'normal',
  energy: 0.5,
  section: null,
  ending: false,
  done: false,
  players: {
    drums: { on: true, doing: 'holding the hat back' },
    bass: { on: true },
    keys: { on: true },
    guitar: { on: false },
  },
  ...o,
});
const LOG = {
  bars: Array.from({ length: 12 }, (_, i) => ({
    bar: i,
    chords: [{ beat: i * 4, name: 'Em7' }],
    energy: 0.5,
    section: null,
    feel: 'normal',
    playerLed: false,
  })),
  directions: [{ do: 'drop' }],
};
function studio({ provider = 'claude', model = 'claude-opus-5-5', beat = 41 } = {}) {
  const told = [],
    room = { mode: 'playing', beat, tempo: 98, band: brain() },
    host = { brain: { log: () => LOG } };
  const app = {
    agent: { provider, model },
    bridge: { state: 'on', page: 'p1' },
    liveBand: {
      state: () => ({ ...room }),
      tell(x, o) {
        told.push([x, o]);
        return { asked: x.map((d) => ({ d, bar: 12 })) };
      },
      _: { host },
    },
  };
  return { app, room, told };
}
const answer = (o, more = {}) => ({
  ok: true,
  status: 200,
  json: async () => ({
    stop_reason: 'end_turn',
    content: [
      { type: 'thinking', thinking: '' },
      { type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) },
    ],
    ...more,
  }),
});
const LATE = {
  say: 'Down low, brushes and bass.',
  directions: [
    { do: 'dynamics', to: 0.2 },
    { do: 'part', part: 'guitar', on: false },
    { do: 'pocket', ms: 12, in_bars: 2 },
  ],
};

test('direct: one small request, and directions on a bar line still to come', async () => {
  const s = studio(),
    calls = [];
  const d = createDirector(s.app, {
    fetch: async (url, o) => {
      calls.push([url, JSON.parse(o.body), o.headers]);
      s.room.beat = 52.5;
      return answer(LATE);
    },
  });
  assert.equal(d.available(), true);
  const r = await d.direct('make it feel like 3am', {});
  assert.deepEqual(r.directions, [
    { do: 'dynamics', to: 0.2, at: 56 },
    { do: 'part', part: 'guitar', on: false, at: 56 },
    { do: 'pocket', ms: 12, at: 64 },
  ]);
  assert.equal(r.reply, LATE.say);
  assert.equal(calls.length, 1);
  const [url, body, headers] = calls[0];
  assert.equal(url, '/local/messages');
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.output_config.effort, 'low');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.ok(!body.tools && !body.thinking && !body.tool_choice);
  assert.ok(!Object.keys(headers).some((h) => /key|auth/i.test(h)));
  const text = body.messages[0].content;
  assert.match(text, /3am/);
  assert.match(text, /bar 12: Em7/);
  assert.ok(!/bar 4:/.test(text), 'eight bars, not all of them');
  assert.ok(text.length < 2500, `${text.length}`);
});

test('direct: an answer with a bar line too close goes to the one after', async () => {
  const s = studio(),
    d = createDirector(s.app, {
      fetch: async () => {
        s.room.beat = 55.4;
        return answer(LATE);
      },
    });
  assert.equal((await d.direct('3am')).directions[0].at, 60);
});

test('direct: nothing reaches a jam that ended, is ending, or was started again', async () => {
  for (const end of [
    (s) => {
      s.room.mode = 'done';
      s.room.band = null;
    },
    (s) => {
      s.room.band = brain({ ending: true });
    },
    (s) => {
      s.room.beat = 3;
    },
    (s) => {
      s.app.liveBand._ = { host: {} };
    },
  ]) {
    const s = studio(),
      d = createDirector(s.app, {
        fetch: async () => {
          end(s);
          return answer(LATE);
        },
      }),
      r = await d.direct('3am');
    assert.deepEqual(r.directions, []);
    assert.match(r.dropped, /over/);
    assert.equal(r.reply, '');
  }
  const s = studio(),
    r = await createDirector(s.app, { fetch: async () => answer(LATE) }).direct('3am', { alive: () => false });
  assert.deepEqual(r.directions, []);
});

test('direct: too slow is let go, and a newer ask replaces an older one', async () => {
  const s = studio();
  let aborted = 0;
  const never = (_, o) =>
    new Promise((_ok, no) => {
      o.signal.addEventListener('abort', () => {
        aborted++;
        no(Object.assign(new Error('x'), { name: 'AbortError' }));
      });
    });
  const r = await createDirector(s.app, { fetch: never, timeout: { claude: 20 } }).direct('3am');
  assert.equal(r.dropped, 'late');
  assert.deepEqual(r.directions, []);
  assert.match(r.reply, /too long/);
  assert.equal(aborted, 1);
  let n = 0;
  const d = createDirector(s.app, { fetch: (u, o) => (n++ ? Promise.resolve(answer(LATE)) : never(u, o)) }),
    a = d.direct('one'),
    b = d.direct('two');
  assert.equal(await a, null);
  assert.equal((await b).directions.length, 3);
});

test('direct: only a Claude of their own, never credits, never the demo', async () => {
  let n = 0;
  for (const provider of [null, 'cloud', 'mock']) {
    const s = studio({ provider }),
      d = createDirector(s.app, {
        fetch: async () => {
          n++;
          return answer(LATE);
        },
      });
    assert.equal(d.available(), false);
    const r = await d.direct('3am');
    assert.deepEqual(r.directions, []);
    assert.ok(r.reply);
  }
  const s = studio({ provider: 'local' });
  s.app.bridge.state = 'off';
  assert.equal(createDirector(s.app).available(), false);
  assert.equal(n, 0);
});

test('direct: what the model gets wrong never reaches the band', async () => {
  const s = studio(),
    run = async (a) => createDirector(s.app, { fetch: async () => a }).direct('3am');
  const r = await run(
    answer({
      say: 'Bossa it is!',
      directions: [{ do: 'style', style: 'bossa' }, { do: 'dynamics', to: 7 }, { do: 'explode' }, null],
    }),
  );
  assert.deepEqual(r.directions, [{ do: 'dynamics', to: 1, at: 44 }]);
  assert.ok(!/Bossa/.test(r.reply), r.reply);
  assert.match(r.dropped, /bossa|style is/);
  for (const a of [
    answer('the band should relax'),
    answer(LATE, { stop_reason: 'max_tokens' }),
    answer(LATE, { stop_reason: 'refusal' }),
    { ok: false, status: 429 },
    { ok: false, status: 500 },
  ]) {
    const x = await run(a);
    assert.deepEqual(x.directions, []);
    assert.ok(x.reply && !/!/.test(x.reply));
  }
  const z = await createDirector(s.app, {
    fetch: async () => {
      throw new Error('offline');
    },
  }).direct('x');
  assert.match(z.reply, /Couldn’t reach/);
});

test('direct: an older model or server that refuses the format is asked again plainly', async () => {
  const s = studio(),
    bodies = [],
    d = createDirector(s.app, {
      fetch: async (_, o) => {
        bodies.push(JSON.parse(o.body));
        return bodies.length === 1 ? { ok: false, status: 400 } : answer(LATE);
      },
    });
  assert.equal((await d.direct('3am')).directions.length, 3);
  assert.ok(bodies[0].output_config.format && !bodies[1].output_config.format && !bodies[1].fallbacks);
  const h = studio({ model: 'claude-haiku-4-5' }),
    b = [];
  await createDirector(h.app, {
    fetch: async (_, o) => {
      b.push(JSON.parse(o.body));
      return answer(LATE);
    },
  }).direct('3am');
  assert.ok(!('effort' in b[0].output_config) && !b[0].fallbacks);
});

test('direct: through Claude Code, in a turn of its own', async () => {
  const s = studio({ provider: 'local' });
  let sent;
  const lines =
    [
      { type: 'turn', token: 't' },
      { type: 'system', subtype: 'init', session_id: 'x' },
      { type: 'result', is_error: false, result: `Here:\n${JSON.stringify(LATE)}` },
      { type: 'exit', code: 0 },
    ]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n';
  const r = await createDirector(s.app, {
    fetch: async (url, o) => {
      sent = [url, JSON.parse(o.body)];
      return new Response(lines);
    },
  }).direct('3am');
  assert.equal(r.directions.length, 3);
  assert.equal(sent[0], '/local/turn');
  assert.equal(sent[1].page, 'p1');
  assert.ok(!('session' in sent[1]));
});

test('coach: off until asked for, seldom, and never a big change', async () => {
  const s = studio({ beat: 40 });
  let n = 0;
  const d = createDirector(s.app, {
    fetch: async () => {
      n++;
      return answer({ say: 'A break might wake this up.', directions: [{ do: 'ending' }, { do: 'break', bars: 1 }] });
    },
  });
  assert.equal(await d.coach({}), null);
  assert.equal(n, 0);
  d.setCoach(true);
  assert.equal(await d.coach({ resting: false }), null);
  const r = await d.coach({ resting: true });
  assert.deepEqual(r.directions, [{ do: 'break', bars: 1, at: 44 }]);
  assert.ok(!/ending/i.test(r.reply));
  s.room.beat = 80;
  assert.equal(await d.coach({}), null);
  s.room.beat = 110;
  assert.ok(await d.coach({}));
  assert.equal(n, 2);
  s.room.band = brain({ ending: true });
  s.room.beat = 300;
  assert.equal(await d.coach({}), null);
});

test('readDirection: every CONTRACT direction, held to its ranges', () => {
  const ok = [
    [{ do: 'feel', feel: 'half' }],
    [
      { do: 'dynamics', to: -3 },
      { do: 'dynamics', to: 0 },
    ],
    [{ do: 'dynamics', by: 0.2 }],
    [{ do: 'section', name: 'chorus' }],
    [
      { do: 'build', bars: 99 },
      { do: 'build', bars: 32 },
    ],
    [{ do: 'drop' }],
    [{ do: 'full' }],
    [{ do: 'break' }, { do: 'break', bars: 1 }],
    [{ do: 'part', part: 'keys', on: false }],
    [{ do: 'part', part: 'bass', busy: -0.5 }],
    [
      { do: 'solo', part: 'you' },
      { do: 'solo', part: 'you', bars: 8 },
    ],
    [{ do: 'trade', bars: 4 }],
    [{ do: 'swing', amount: 0 }],
    [
      { do: 'pocket', ms: 90 },
      { do: 'pocket', ms: 30 },
    ],
    [{ do: 'style', style: 'jazz' }],
    [
      { do: 'key', key: 'e minor' },
      { do: 'key', key: { root: 'E', scale: 'minor' } },
    ],
    [{ do: 'tempo', bpm: 120 }],
    [{ do: 'tempo', by: -4 }],
    [{ do: 'chords', text: 'Am F | C G' }],
    [{ do: 'follow' }],
    [{ do: 'ending', bars: 2 }],
  ];
  for (const [a, b = a] of ok) assert.deepEqual(readDirection(a), b);
  for (const d of [
    null,
    {},
    { do: 'feel' },
    { do: 'part', part: 'you', on: true },
    { do: 'part', part: 'keys' },
    { do: 'key', key: 'H' },
    { do: 'tempo', bpm: 900 },
    { do: 'chords', text: 'nope' },
    { do: 'dynamics' },
    { do: 'swing' },
    { do: 'style', style: 'polka' },
  ])
    assert.ok(readDirection(d).error, JSON.stringify(d));
  assert.equal(readDirection({ do: 'chords', text: 'i iv V', inKey: { root: 'A', scale: 'minor' } }).text, 'Am Dm E');
});

test('readDirections: a beat that has gone moves to the next bar; with no count, waiting is refused', () => {
  const at = (d, state = { bar: 2, beat: 9 }) => readDirections([{ do: 'drop', ...d }], { state });
  assert.equal(at({ at: 4 }).directions[0].at, 12);
  assert.equal(at({ at: 20 }).directions[0].at, 20);
  assert.equal(at({ in_bars: 3 }).directions[0].at, 24);
  assert.equal(at({ at: 'now' }).directions[0].at, 'now');
  assert.equal(at({}, null).directions[0].at, 'bar');
  assert.equal(at({ in_bars: 2 }, null).directions.length, 0);
  assert.equal(at({ in_bars: 2 }, null).refused.length, 1);
  assert.equal(readAnswer('{"say":"a","directions":['), null);
  assert.equal(summarize(null, null), 'The band has not started.');
});

test('direct_band: reads, tells, and says what it could not do', () => {
  const s = studio(),
    run = (i) => runDirectBand(s.app, i, { by: 'mcp:test' });
  const read = run({});
  assert.equal(read.band.playing, true);
  assert.equal(read.band.bar, 11);
  assert.match(read.summary, /holding the hat back/);
  assert.equal(s.told.length, 0);
  const r = run({ say: 'half time, no keys', directions: [{ do: 'swing', amount: 0.5, in_bars: 4 }, { do: 'zap' }] });
  assert.deepEqual(
    r.told.map((d) => d.do),
    ['feel', 'part', 'swing'],
  );
  assert.equal(r.told[0].bar, 12);
  assert.equal(r.refused.length, 1);
  assert.deepEqual(s.told[0][1], { by: 'mcp:test' });
  assert.match(run({ say: 'make it purple' }).unsure, /purple/);
  assert.equal(s.told.length, 1);
  s.room.mode = 'idle';
  s.room.band = null;
  assert.match(run({ say: 'half time' }).error, /isn’t playing/);
  assert.equal(run({}).band.playing, false);
  assert.equal(s.told.length, 1);
  assert.ok(runDirectBand({}, {}).error);
});

test('direct_band: registered like any page tool, under the size a tool may be', async () => {
  const app = fakeApp();
  await install(app);
  assert.ok(app.tools.list().includes('direct_band'));
  const r = await app.tools.run('direct_band', {}, { by: 'claude' });
  assert.ok(r.error);
  assert.ok(DIRECT_BAND_SCHEMA.description.length < 2048, `${DIRECT_BAND_SCHEMA.description.length}`);
  assert.ok(DIRECT_BAND_SCHEMA.annotations.title);
});
