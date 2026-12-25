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
    const send = (m, done) => {
      done();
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
  // eighteen parts, heard by both: a second pass would be thirty-six
  assert.ok(parts.length < 30, `${parts.length} parts went out for 18`);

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

// One studio with a take, one without; over(m, done) carries what the first says
function pair(t, had, names, over) {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const song = { tracks: [{ clips: names.map((asset) => ({ kind: 'audio', asset })) }] };
  const p = { got: store(), asks: [], ann: null, sam: null };
  const says = (m) => {
    p.asks.push(m);
    p.ann.receive(m);
  };
  const theirs = { tracks: [{ clips: Object.keys(had).map((asset) => ({ kind: 'audio', asset })) }] };
  p.ann = createLiveAudio({
    peer: 'ann',
    song: () => theirs,
    assets: store(had),
    session: false,
    send: (m, d) => over(m, d, p),
  });
  p.ann.look(true);
  p.sam = createLiveAudio({
    peer: 'sam',
    song: () => song,
    assets: p.got,
    session: true,
    send: (m) => (p.hear || says)(m, says),
  });
  p.start = () => p.sam.look();
  p.run = async (steps, each = () => {}) => {
    for (let i = 0; i < steps && !p.got.m.size; i++) {
      await tick();
      t.mock.timers.tick(100);
      each(i);
      if (i % 15 === 0) p.sam.check();
    }
  };
  return p;
}

test('a slow upload carries each part once, and a take still gets there', async (t) => {
  const queue = [];
  let sent = 0;
  let longest = 0;
  const p = pair(t, { a: take(30) }, ['a'], (m, done, { sam }) =>
    m.t === 'part' ? queue.push([m, done]) : sam.receive(m),
  );
  p.start();
  // (a part every five seconds: asked for again long before it has gone)
  await p.run(3000, (i) => {
    longest = Math.max(longest, queue.length);
    if (i % 50 !== 49 || !queue.length) return;
    const [m, done] = queue.shift();
    done();
    sent++;
    p.sam.receive(m);
  });
  assert.ok(p.got.m.size, 'it never finished');
  assert.deepEqual([sent, longest <= 7], [22, true]);
});

test('a studio that goes quiet, a part that isn’t one and a full disk each cost a retry, not the recording', async (t) => {
  const p = pair(t, { a: take(2) }, ['lost', 'a'], (m, done, { sam }) => {
    done();
    sam.receive(m);
  });
  const shape = { sr: 48000, ch: 1, len: 96000, peak: 0.5 };
  // (nobody has the first; someone says they have the second and is never heard from again)
  p.hear = (m, says) => {
    if (m.id === 'a' && p.asks.filter((x) => x.id === 'a').length) return says(m);
    if (m.id !== 'a') return says(m);
    p.asks.push(m);
    p.sam.receive({ t: 'part', peer: 'mal', id: 'a', i: 0, sr: 44100, ch: 1, len: 9, peak: 1, data: 'AAAA' });
    p.sam.receive({ t: 'has', to: 'sam', peer: 'ghost', id: 'a', ...shape });
  };
  const put = p.got.put;
  let full = 1;
  p.got.put = async (...x) => {
    if (full--) throw new Error('no room');
    return put(...x);
  };
  p.start();
  await p.run(3000, (i) => i % 100 === 0 && p.sam.look());
  assert.ok(p.got.m.has('a'));
});

test('someone else’s audio under a take’s name is not taken, and a studio knows when the host hasn’t got its take', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const song = { tracks: [{ clips: [{ kind: 'audio', asset: 'a_take', by: 'sam' }] }] };
  const real = take(4);
  const fake = buffer(48000, [new Float32Array(real.length).fill(0.25)]);
  const studios = [];
  let bus = [];
  const join = (peer, had, mine) => {
    const s = { peer, assets: store(had), given: 0 };
    s.audio = createLiveAudio({
      peer,
      song: () => song,
      assets: s.assets,
      session: peer !== 'ann',
      hostPeer: () => 'ann',
      goes: (who, p) => who === p,
      on: (type) => type === 'given' && s.given++,
      send: (m, done = () => {}) => {
        bus.push(m);
        done();
      },
    });
    studios.push(s);
    s.audio.look(mine);
    return s;
  };
  // (Mal's answers always arrive first, and Mal answers for parts Sam was asked for)
  const run = async (steps, until = () => false) => {
    for (let i = 0; i < steps && !until(); i++) {
      await tick();
      const now = bus.sort((a, b) => (b.peer === 'mal') - (a.peer === 'mal'));
      bus = [];
      for (const m of now)
        for (const s of studios)
          if (s.peer !== m.peer) s.audio.receive(s.peer === 'mal' && m.from === 'sam' ? { ...m, from: 'mal' } : m);
      t.mock.timers.tick(100);
      if (i % 15 === 0) for (const s of studios) s.audio.check();
    }
  };
  const mal = join('mal', { a_take: fake }, true);
  const ann = join('ann', {}, false);
  await run(20);
  assert.equal(ann.audio.coming, null, 'Sam isn’t here yet, and Mal is no one to ask');
  const sam = join('sam', { a_take: real }, true);
  assert.equal(sam.audio.owing, 1);
  ann.audio.met();
  await run(600, () => sam.given);
  const got = ann.assets.m.get('a_take').getChannelData(0);
  assert.ok(got.every((v, i) => Math.abs(v - real.getChannelData(0)[i]) < 1e-3));
  assert.deepEqual([sam.audio.owing, sam.given, ann.audio.owing], [0, 1, 0]);
  // Kit joins, and Ann ends before Kit has it; then Kit goes
  const kit = join('kit', {}, false);
  await run(3);
  assert.equal(ann.audio.owing, 1);
  ann.audio.gone('kit');
  assert.deepEqual([ann.audio.owing, ann.given, mal.assets.m.get('a_take') === fake], [0, 1, true]);
  kit.audio.stop();
});

test('a recording someone else’s clip names is not handed out from your other songs', async () => {
  const song = { tracks: [{ clips: [] }] };
  const said = [];
  const refused = [];
  const mine = createLiveAudio({
    peer: 'ann',
    song: () => song,
    assets: store({ a_private: take(1), a_here: take(1) }),
    session: false,
    on: (type, { id } = {}) => type === 'refused' && refused.push(id),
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
  // and still isn't once Ann's page is reloaded, when every recording in the song looks like Ann's
  assert.deepEqual(refused, ['a_private']);
  said.length = 0;
  const assets = store({ a_private: take(1), a_here: take(1) });
  const send = (m) => said.push(`${m.t} ${m.id}`);
  const again = createLiveAudio({ peer: 'ann', song: () => song, assets, session: false, refused, send });
  again.look(true);
  for (const id of ['a_private', 'a_here']) again.receive({ t: 'want', id, peer: 'mal' });
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(said, ['has a_here']);
});

test('a room full of recordings still passes the edits, and a studio that reads slowly isn’t dropped', async () => {
  const rooms = createRooms({ bytes: 300_000, bigSpare: 100_000, body: 1000, holdMs: 60 });
  const url = (what, peer) => new URL(`http://x/live/${'r'.repeat(22)}/${what}?peer=${peer}`);
  const answer = () => ({
    on(_, gone) {
      this.gone = gone;
    },
    writeHead(code) {
      this.code = code;
    },
    wrote: 0,
    write() {
      this.wrote++;
    },
    end() {},
    writableLength: 0,
  });
  const streams = [answer(), answer()];
  await rooms.handle({ method: 'GET' }, streams[0], url('events', 'peer-aaaa'));
  await rooms.handle({ method: 'GET' }, streams[1], url('events', 'peer-bbbb'));
  const send = async (size, more = '') => {
    const res = answer();
    await rooms.handle({ method: 'POST' }, res, url('send', `peer-aaaa${more}`), {
      read: async () => ({ text: 'A'.repeat(size) }),
    });
    return res.code;
  };
  assert.deepEqual([await send(150_000), await send(150_000), await send(2000)], [200, 429, 200]);
  // Bea has plenty unread: a part passes over Bea, and an edit doesn't
  const bea = streams[1];
  bea.writableLength = 100_000;
  const was = bea.wrote;
  assert.deepEqual([await send(1000, '&part=1'), bea.wrote - was], [200, 0]);
  assert.deepEqual([await send(1000), bea.wrote - was], [200, 1]);
  setTimeout(() => {
    bea.writableLength = 0;
  }, 10);
  assert.deepEqual([await send(1000, '&part=1'), bea.wrote - was], [200, 2], 'it waits for the only one there');
  for (const s of streams) s.gone();
  rooms.close();
});
