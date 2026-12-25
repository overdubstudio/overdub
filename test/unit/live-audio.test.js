// The recordings in a live session (app/src/core/live-audio.js): what they cost and lose on the way, that a take
// reaches everyone over a room that drops messages and a studio that leaves half-way, and what's never handed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveAudio, pack, unpack } from '../../app/src/core/live-audio.js';
import { createRooms } from '../../server/live.js';

const buffer = (sr, channels) => ({
  sampleRate: sr,
  numberOfChannels: channels.length,
  length: channels[0].length,
  getChannelData: (c) => channels[c],
});
function store(had = {}) {
  const m = new Map(Object.entries(had));
  return {
    m,
    peek: (id) => m.get(id) || null,
    get: async (id) => m.get(id) || null,
    put: async (id, d) => m.set(id, buffer(d.sr, d.channels)),
  };
}
// A plucked string with a little hiss, unlike in its two sides
function take(seconds, sides = 1, sr = 48000) {
  let s = 1;
  const hiss = () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s / 2 ** 32 - 0.5) * 2e-4;
  };
  return buffer(
    sr,
    Array.from({ length: sides }, (_, c) =>
      Float32Array.from({ length: seconds * sr }, (_x, i) => {
        const t = (i / sr) % 0.5;
        return 0.6 * Math.exp(-5 * t) * Math.sin(2 * Math.PI * 196 * t + c * 0.2) + hiss();
      }),
    ),
  );
}
const tick = () => new Promise((r) => setImmediate(r));

test('packing gives back every number, whatever the sound, and a take shrinks', () => {
  const n = 5000;
  const of = (f) => Int32Array.from({ length: n }, (_, i) => f(i));
  const sounds = {
    silence: of(() => 0),
    square: of((i) => (i % 2 ? 65535 : -65535)),
    spike: of((i) => (i === 3000 ? 65535 : 0)),
    noise: of((i) => ((Math.imul(i + 1, 2654435761) >>> 0) % 131071) - 65535),
    one: Int32Array.of(-7),
  };
  for (const [name, x] of Object.entries(sounds)) assert.deepEqual(unpack(pack([x]), 1, x.length)[0], x, name);
  assert.throws(() => unpack(pack([sounds.noise]).slice(0, 900), 1, n), /cut short/);
  const guitar = Int32Array.from(take(2).getChannelData(0), (v) => Math.round((v / 0.6) * 32767));
  const size = pack([guitar]).length / (guitar.length * 2);
  assert.ok(size < 0.45, `a take packs to ${Math.round(size * 100)}% of 16 bits`);
});

test('a take reaches everyone, over dropped messages and a studio that leaves half-way', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const song = { tracks: [{ clips: [{ kind: 'audio', asset: 'a_take' }] }] };
  const guitar = take(12, 2);
  const studios = [];
  const parts = [];
  let n = 0;
  const join = (peer, had, mine) => {
    const s = { peer, inbox: [], assets: store(had), here: true };
    const send = (m) => {
      if (m.t === 'part') parts.push(`${peer}:${m.i}`);
      if (s.here && ++n % 7) for (const o of studios) if (o !== s && o.here) o.inbox.push(JSON.stringify(m));
    };
    s.audio = createLiveAudio({ peer, song: () => song, assets: s.assets, session: !mine, send });
    studios.push(s);
    s.audio.look(mine);
    return s;
  };
  const run = async (until) => {
    for (let i = 0; i < 4000 && !until(); i++) {
      await tick();
      for (const s of studios) if (s.here && s.inbox.length) s.audio.receive(JSON.parse(s.inbox.shift()));
      t.mock.timers.tick(100);
      if (i % 15 === 0) for (const s of studios) if (s.here) s.audio.check();
    }
    assert.ok(until(), 'it never finished');
  };
  const ann = join('ann', { a_take: guitar }, true);
  const sam = join('sam', {}, false);
  const jo = join('jo', {}, false);
  await run(() => sam.assets.m.size && jo.assets.m.size);
  const got = jo.assets.m.get('a_take');
  assert.deepEqual([got.sampleRate, got.numberOfChannels, got.length], [48000, 2, guitar.length]);
  for (const c of [0, 1]) {
    const [x, y] = [guitar.getChannelData(c), got.getChannelData(c)];
    let worst = 0;
    for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i]));
    assert.ok(worst < 0.6 / 65000, `off by ${worst}`);
  }
  // nine parts, heard by both: a second pass would be eighteen
  assert.ok(parts.length < 16, `${parts.length} parts went out for 9`);

  // Kit comes later; Ann goes with the take half-way there, and Sam's copy finishes it, the same to the last bit
  const kit = join('kit', {}, false);
  parts.length = 0;
  await run(() => kit.audio.coming?.done > 0.3);
  const giver = studios.find((s) => parts[0].startsWith(s.peer));
  giver.here = false;
  for (const s of studios) if (s !== giver) s.audio.gone(giver.peer);
  await run(() => kit.assets.m.size);
  assert.ok(ann.assets.m.size);
  assert.deepEqual(kit.assets.m.get('a_take').getChannelData(1), got.getChannelData(1));
});

test('a recording someone else’s clip names is not handed out from your other songs', async () => {
  const song = { tracks: [{ clips: [] }] };
  const said = [];
  const mine = createLiveAudio({
    peer: 'ann',
    song: () => song,
    assets: store({ a_private: take(1), a_here: take(1) }),
    session: false,
    send: (m) => said.push(`${m.t} ${m.id}`),
  });
  mine.look(true);
  song.tracks[0].clips.push({ kind: 'audio', asset: 'a_private' });
  mine.look(false); // (Mal's edit)
  song.tracks[0].clips.push({ kind: 'audio', asset: 'a_here' });
  mine.look(true); // (Ann's own, with Mal's clip in the song)
  for (const id of ['a_private', 'a_here']) {
    mine.receive({ t: 'want', id, peer: 'mal' });
    mine.receive({ t: 'want', id, i: 0, from: 'ann', peer: 'mal' });
  }
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(said, ['has a_here', 'part a_here']);
});

test('a room full of recordings still passes the edits', async () => {
  const rooms = createRooms({ bytes: 300_000, bigSpare: 100_000 });
  const url = (what, peer) => new URL(`http://x/live/${'r'.repeat(22)}/${what}?peer=${peer}`);
  const answer = () => ({
    on(_, gone) {
      this.gone = gone;
    },
    writeHead(code) {
      this.code = code;
    },
    write() {},
    end() {},
    writableLength: 0,
  });
  const streams = [answer(), answer()];
  await rooms.handle({ method: 'GET' }, streams[0], url('events', 'peer-aaaa'));
  await rooms.handle({ method: 'GET' }, streams[1], url('events', 'peer-bbbb'));
  const send = async (size) => {
    const res = answer();
    await rooms.handle({ method: 'POST' }, res, url('send', 'peer-aaaa'), {
      read: async () => ({ text: 'A'.repeat(size) }),
    });
    return res.code;
  };
  assert.deepEqual([await send(150_000), await send(150_000), await send(2000)], [200, 429, 200]);
  for (const s of streams) s.gone();
  rooms.close();
});
