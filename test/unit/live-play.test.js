// Shared play in a live session (app/src/core/live-play.js): studios whose clocks disagree, over connections that
// delay and jitter, hear the same beat at the same moment; and what never moves someone's playhead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatAfter, createLivePlay } from '../../app/src/core/live-play.js';

const SONG = { tempo: 120, meter: [4, 4], loop: { on: true, start: 8, end: 16 } };

// A room in simulated time. Each studio's clock starts elsewhere and its sound comes out `out` ms after it's played;
// a message takes half of `rtt` each way, and up to `jitter` more.
function room(t, studios) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 5000;
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 2 ** 32;
  };
  const line = [];
  let hostPeer = 'p0';
  const all = studios.map(({ start = 0, out = 20, rtt = 60, jitter = 0 }, i) => {
    const s = { inbox: 0, busy: false, starts: 0 };
    const now = () => clock + start + (s.turn || 0);
    let run = null; // { beat, at }: when that beat is heard, on this clock
    const heard = [];
    const say = (e) => {
      for (const f of heard) f({ beat: 0, playing: !!run, ...e });
    };
    s.engine = {
      rate: 1,
      gen: 0,
      get playing() {
        return !!run;
      },
      get anchor() {
        return run;
      },
      beatAt: (at) => beatAfter(SONG, run.beat, (at - run.at) / 1000),
      async play(beat, { follow = null } = {}) {
        const at = now() + 60 + out;
        run = { beat: follow ? follow(at) : beat, at };
        s.engine.gen++;
        s.starts++;
        say({ why: 'play', followed: !!follow });
      },
      stop({ followed = false } = {}) {
        run = null;
        say({ why: 'stop', followed });
      },
      on: (_type, f) => {
        heard.push(f);
        return () => {};
      },
    };
    const send = (m, last) => {
      const text = JSON.stringify({ ...m, ...last?.() });
      all.forEach((o, j) => {
        const late = (rtt + (studios[j].rtt ?? 60)) / 4 + rnd() * jitter;
        s.last = Math.max(s.last || 0, clock + late);
        if (o !== s) line.push({ at: s.last, to: o, text });
      });
    };
    s.hears = () => (run ? s.engine.beatAt(now()) : null);
    s.open = (peer) => {
      if (i === 0) hostPeer = peer;
      return createLivePlay({
        ...{ host: i === 0, peer, engine: s.engine, song: () => SONG, busy: () => s.busy, now, send },
        ...{ hostPeer: () => hostPeer, person: (p) => (p === 'p9' ? null : p) },
      });
    };
    s.live = s.open(`p${i}`);
    return s;
  });
  const wait = async (ms) => {
    for (const end = clock + ms; clock < end; ) {
      clock += 5;
      t.mock.timers.tick(5);
      for (const m of line.filter((x) => x.at <= clock)) {
        line.splice(line.indexOf(m), 1);
        m.to.live.receive(JSON.parse(m.text));
      }
      if (clock % 1500 === 0) for (const s of all) s.live.check();
      await null;
      await null;
    }
  };
  // how far apart the studios are, in ms (120 beats a minute)
  const apart = () => (Math.max(...all.map((s) => s.hears())) - Math.min(...all.map((s) => s.hears()))) * 500;
  const playing = () => all.map((s) => s.engine.playing);
  for (const s of all) s.live.connected();
  return { all, wait, apart, playing };
}

test('whoever presses Play, everyone hears the same beat at the same moment, round the loop and after a move', async (t) => {
  const r = room(t, [{}, { start: 90000, out: 180, rtt: 200, jitter: 80 }, { start: -4000, rtt: 40 }]);
  const [ann, sam, jo] = r.all;
  await r.wait(3000);
  await sam.engine.play(6);
  await r.wait(1000);
  assert.deepEqual(r.playing(), [true, true, true]);
  assert.ok(r.apart() < 30, `${r.apart()} ms apart`);
  await r.wait(12000);
  assert.ok(r.apart() < 30, `${r.apart()} ms apart after the loop came round`);
  assert.deepEqual([ann.starts, sam.starts, jo.starts], [1, 1, 1], 'nobody’s sound was cut to get there');
  await jo.engine.play(12);
  await r.wait(1000);
  assert.ok(r.apart() < 30);
  ann.engine.stop();
  await r.wait(500);
  assert.deepEqual(r.playing(), [false, false, false]);
});

test('a punch-in while it plays in step is left alone, and a host’s reload starts from the new clock', async (t) => {
  const r = room(t, [{ start: 70000 }, {}, { rtt: 300, jitter: 60 }]);
  const [ann, sam, jo] = r.all;
  await r.wait(2000);
  await ann.engine.play(0);
  await r.wait(3000);
  const starts = sam.starts;
  sam.busy = true;
  await jo.engine.play(12);
  await r.wait(20000);
  assert.deepEqual([sam.starts, sam.engine.playing], [starts, true], 'nothing cuts Sam’s take');
  sam.busy = false;
  await r.wait(8000);
  assert.ok(r.apart() < 40, `${r.apart()} ms apart once it’s done`);
  for (const s of [ann, jo, sam]) s.engine.stop();
  await r.wait(1000);
  // Ann's page is reloaded: another studio, whose clock starts from nothing
  ann.live.stop();
  ann.turn = -60000;
  ann.live = ann.open('p0-again');
  ann.live.connected();
  for (const s of [ann, sam, jo]) s.live.met();
  await r.wait(1500);
  await ann.engine.play(4);
  await r.wait(1000);
  assert.deepEqual(r.playing(), [true, true, true]);
  assert.ok(r.apart() < 40, `${r.apart()} ms apart after the reload`);
});

test('a take, a studio playing on its own and a stranger in the room leave each other’s playheads alone', async (t) => {
  const r = room(t, [{}, { start: 500 }, {}]);
  const [ann, sam, jo] = r.all;
  await r.wait(2000);
  sam.busy = true;
  await sam.engine.play(0); // (a count-in)
  await r.wait(500);
  assert.deepEqual(r.playing(), [false, true, false], 'Sam’s take plays for Sam alone');
  jo.live.on = false;
  await ann.engine.play(0);
  await r.wait(500);
  assert.deepEqual([sam.starts, jo.starts], [1, 0]);
  ann.live.receive({ t: 'go', peer: 'p9', id: 'p9:1', on: false, beat: 0, at: 0 });
  sam.live.receive({ t: 'play', peer: 'p2', id: 'p2:1', on: false, beat: 0, at: 0 });
  assert.deepEqual(r.playing(), [true, true, false]);
  jo.live.on = true;
  await r.wait(500);
  assert.ok(Math.abs(jo.hears() - ann.hears()) * 500 < 30, 'back in step, Jo joins where the song is');
});
