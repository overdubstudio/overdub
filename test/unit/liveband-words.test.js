// What musicians say to the live band, and what it becomes (core/liveband/words.js). The phrases are in
// _liveband-phrases.js: DEV must all pass; HELD was written before the rules and is a score, with a floor.
//   SHOW=1 node --test test/unit/liveband-words.test.js     prints each miss and the held-out score
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAND, parseWords, STYLES } from '../../app/src/core/liveband/words.js';
import { DEV, HELD, HELD2, HELD3 } from './_liveband-phrases.js';

const STATE = { bar: 2, beat: 9.3, key: { root: 'D', scale: 'major' }, feel: 'normal', style: 'pop', tempo: 108 };
const sign = (x) => (x > 0 ? '+' : x < 0 ? '-' : '0');
// a direction by what it does, as the lists write it
export function sig(d) {
  const w = {
    feel: () => `feel ${d.feel}`,
    dynamics: () => `dyn${d.to != null ? (d.to >= 0.6 ? '+' : '-') : sign(d.by)}`,
    section: () => `section ${d.name}`,
    build: () => `build ${d.bars}`,
    drop: () => 'drop',
    full: () => 'full',
    break: () => `break ${d.bars}`,
    part: () =>
      `${d.part} ${'on' in d ? (d.on ? 'on' : 'off') : 'busy' in d ? `busy${sign(d.busy)}` : `level${sign(d.level)}`}`,
    solo: () => `solo ${d.part} ${d.bars}`,
    trade: () => `trade ${d.bars}`,
    swing: () => `swing ${d.amount > 0.3 ? 'on' : 'off'}`,
    pocket: () => `pocket${sign(d.ms)}`,
    style: () => `style ${d.style}`,
    key: () => `key ${d.key.root} ${d.key.scale}`,
    tempo: () => (d.bpm ? `tempo ${d.bpm}` : `tempo${sign(d.by)}`),
    chords: () => `chords ${d.text}`,
    follow: () => 'follow',
    ending: () => `ending${d.bars ? ` ${d.bars}` : ''}`,
  }[d.do]();
  return w + (d.at === 'now' ? '!' : Number.isFinite(d.at) ? `@${d.at}` : '');
}
const rows = (s) =>
  s
    .trim()
    .split('\n')
    .map((l) => {
      const [say, want] = l.split(' => ');
      const w = want
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean);
      return {
        say,
        want: w
          .filter((x) => x !== '-' && x !== '?')
          .map((x) => x.replace(/^tempo([+-])\d+$/, 'tempo$1'))
          .sort(),
        unsure: w.includes('?'),
      };
    });
function run(list) {
  const miss = [];
  for (const r of rows(list)) {
    const p = parseWords(r.say, { state: STATE }),
      got = p.directions.map(sig).sort();
    if (got.join('; ') !== r.want.join('; ') || !!p.unsure !== r.unsure)
      miss.push(
        `${r.say}\n     want ${r.want.join('; ') || '-'}${r.unsure ? ' ?' : ''}\n     got  ${got.join('; ') || '-'}${p.unsure ? ` ? (${p.unsure})` : ''}`,
      );
  }
  return { n: rows(list).length, miss };
}

test('phrases: the table', () => {
  const r = run(DEV);
  assert.ok(r.n >= 150, `${r.n} phrases`);
  if (process.env.SHOW) console.log(`table ${r.n - r.miss.length}/${r.n}\n${r.miss.join('\n')}`);
  assert.deepEqual(r.miss, []);
});

for (const [name, list] of [
  ['held out', HELD],
  ['held out, second set', HELD2],
  ['held out, third set', HELD3],
])
  test(`phrases: ${name}`, () => {
    const r = run(list);
    if (process.env.SHOW) console.log(`${name} ${r.n - r.miss.length}/${r.n}\n${r.miss.join('\n')}`);
    assert.ok((r.n - r.miss.length) / r.n >= 0.6, `${r.n - r.miss.length}/${r.n}`);
  });

test('do not: a request turned round is never done', () => {
  // every plain request in the table, with "don't" in front of it: nothing it asks for may come out
  const bad = [];
  let n = 0;
  for (const r of rows(DEV)) {
    if (
      !r.want.length ||
      r.unsure ||
      r.want.some((w) => w.includes('@')) ||
      /[,|]|\b(don'?t|dont|not|no|stop|just|only|nothing|less|lose|kill|without|mute|too|hear|but|forget|i'?m|my|quit|\d+ \d+ \d+|bar blues|then)\b/i.test(
        r.say,
      ) ||
      /^[A-G][m ]/.test(r.say)
    )
      continue;
    n++;
    const got = parseWords(`don't ${r.say}`, { state: STATE }).directions.map(sig),
      again = got.filter((g) => r.want.includes(g));
    if (again.length) bad.push(`don't ${r.say}: ${again.join('; ')}`);
  }
  assert.ok(n > 80, `${n} asked`);
  assert.deepEqual(bad, []);
});

test('what comes back is a CONTRACT direction, whatever is typed', () => {
  const words =
    "don't drums in out for 4 then and just A G Am no not stop the ending 1 4 5 | , up down less more half time chorus swing solo keys".split(
      ' ',
    );
  let s = 7;
  const next = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s >> 8;
  };
  for (let i = 0; i < 3000; i++) {
    const say = Array.from({ length: 1 + (next() % 9) }, () => words[next() % words.length]).join(' '),
      p = parseWords(say, { state: i % 2 ? STATE : null });
    assert.equal(typeof p.reply, 'string');
    for (const d of p.directions) {
      assert.ok(
        d.at === 'bar' || d.at === 'now' || (Number.isFinite(d.at) && d.at >= STATE.beat),
        `${say}: at ${d.at}`,
      );
      if (d.part) assert.ok(BAND.includes(d.part) || (d.do === 'solo' && d.part === 'you'), say);
      if (d.do === 'style') assert.ok(STYLES.includes(d.style));
      for (const k of ['bars', 'by', 'to', 'bpm', 'ms', 'amount', 'busy', 'level'])
        if (k in d) assert.ok(Number.isFinite(d[k]), `${say}: ${k}`);
      if (i % 2 === 0) assert.ok(typeof d.at === 'string', `${say}: a beat without a count`);
    }
  }
});

test('without a count, only what can start now is said', () => {
  assert.deepEqual(parseWords('drop out for 4 then slam back in').directions, [{ do: 'break', bars: 4, at: 'bar' }]);
  const p = parseWords('half time for 4 then the chorus');
  assert.deepEqual(p.directions, [{ do: 'feel', feel: 'half', at: 'bar' }]);
  assert.match(p.unsure, /the rest/);
  assert.equal(parseWords('up a whole step').directions.length, 0);
});

test('the count: beats in the bar or from bar 1, and other meters', () => {
  const at = (state) => parseWords('drums out for 2 bars', { state }).directions.map((d) => d.at);
  assert.deepEqual(at({ bar: 2, beat: 1.3 }), [12, 20]);
  assert.deepEqual(at({ bar: 2, beat: 9.3 }), [12, 20]);
  assert.deepEqual(at({ bar: 2, beat: 11.8 }), [16, 24]);
  assert.deepEqual(at({ bar: 2, beat: 7, meter: [3, 4] }), [9, 15]);
});

test('the line back', () => {
  const say = (t) => parseWords(t, { state: STATE }).reply;
  assert.equal(
    say('drop out for 4 then slam back in'),
    'Down to almost nothing from the next bar, then everyone in and loud 4 bars later.',
  );
  assert.equal(say('no keys'), 'Keys out from the next bar.');
  assert.equal(say('drummer, ease up'), 'Drums easing off from the next bar.');
  assert.equal(say('half time and make it purple'), "Half time from the next bar. Didn't get: make it purple.");
  assert.equal(say("don't speed up"), 'Carrying on as we are.');
  for (const r of rows(DEV)) assert.ok(!/!|undefined|NaN|\bNOT\b|LESS|‹/.test(say(r.say)), say(r.say));
});
