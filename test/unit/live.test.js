// Playing together live (app/src/core/live.js): three studios edit one song at the same moment over a room that
// delays, drops and cuts out, and every copy ends up the same, with each part signed by whoever played it. Then what a
// session refuses, and the relay's rooms (server/live.js), which only ever pass on sealed messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../app/src/core/store.js';
import { createLive, songSum, uncleanParts } from '../../app/src/core/live.js';
import { demoProject } from '../../app/src/core/demo.js';
import { createProject } from '../../app/src/core/project.js';
import * as devices from '../../app/src/devices/registry.js';
import '../../app/src/devices/builtin/index.js';
import '../../app/src/devices/library/index.js';
import { hostedBy, identity, liveSecret, markOf, newSecret, roomFor, unseal } from '../../app/src/core/live-wire.js';
import { startRelay } from '../../server/relay.js';

function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const KERNEL = 'return { process(L, R, n) { for (let i = 0; i < n; i++) L[i] = R[i] = 0; } };';

// A room of studios. Messages keep each sender's order (as the relay does) and wait until step() lets one through.
function room(names, song = demoProject(), ids = []) {
  const studios = names.map((name, i) => {
    const store = createStore(i ? undefined : structuredClone(song), { getDevice: devices.getDevice });
    const s = { name, store, inbox: [], up: true, lost: [], ended: null };
    const me = { id: ids[i] || `guest:${name.toLowerCase()}-${i}${i}${i}${i}${i}${i}`, name };
    const send = (m) => {
      const text = JSON.stringify(m);
      if (s.up) for (const o of studios) if (o !== s && o.up) o.inbox.push(text);
    };
    const on = (type, d) => {
      if (type === 'lost') s.lost.push(...d.labels);
      if (type === 'end') s.ended = d.why;
    };
    s.open = (peer = `p${i}`, taken = []) =>
      createLive({ store, host: i === 0, me, peer, taken, fromHost: (p) => p[1] === '0', send, on });
    s.live = s.open();
    return s;
  });
  const step = (s) => s.inbox.length && s.live.receive(JSON.parse(s.inbox.shift()));
  const settle = () => {
    for (let i = 0; i < 40; i++) {
      for (const s of studios) s.live.flush();
      while (studios.some((s) => s.inbox.length)) for (const s of studios) step(s);
      for (const s of studios) s.live.check(0);
    }
  };
  for (const s of studios.slice(1)) s.live.connected();
  settle();
  return { studios, step, settle };
}
const sums = (r) => r.studios.map((s) => songSum(s.store.live.settled(), s.live.me));

// One thing a person or their agent might do next
function play(s, rnd) {
  const { store } = s;
  s.held?.release(); // (the studio ends an audition before the next thing: ui/sounds.js)
  s.held = null;
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const p = store.get();
  const by = rnd() < 0.25 ? 'claude' : 'you';
  const track = pick(p.tracks);
  const inst = pick(p.tracks.filter((t) => t.kind === 'instrument'));
  const clip = inst && pick(inst.clips.filter((c) => c.kind === 'notes'));
  const go = (ops, o = {}) => store.dispatch(ops, { by, ...o });
  const beat = () => Math.floor(rnd() * 32);
  const doing = [
    () =>
      clip &&
      go({
        type: 'notes.add',
        track: inst.id,
        clip: clip.id,
        notes: [{ p: 40 + beat(), t: beat() / 4, d: 0.5, v: 0.7 }],
      }),
    () =>
      clip?.notes.length &&
      go({ type: 'notes.set', track: inst.id, clip: clip.id, notes: [{ id: pick(clip.notes).id, p: 40 + beat() }] }),
    () => clip?.notes.length && go({ type: 'notes.remove', track: inst.id, clip: clip.id, ids: [pick(clip.notes).id] }),
    () => clip && go({ type: 'notes.replace', track: inst.id, clip: clip.id, notes: 'C4@0:1 E4@1:1 G4@2:1' }),
    () => clip && go({ type: 'clip.move', track: inst.id, clip: clip.id, start: beat() }),
    () => clip && rnd() < 0.4 && go({ type: 'clip.remove', track: inst.id, clip: clip.id }),
    () =>
      inst &&
      go({ type: 'clip.add', track: inst.id, clip: { kind: 'notes', start: beat(), length: 4, notes: 'A3@0:1' } }),
    () =>
      p.tracks.length < 12 &&
      go([
        {
          type: 'track.add',
          ref: 'n',
          track: { name: `T${beat()}`, kind: 'instrument', instrument: { device: 'core.poly', params: {} } },
        },
        { type: 'clip.add', track: '$n', clip: { kind: 'notes', start: 0, length: 4, notes: 'C3@0:1' } },
      ]),
    () => track && rnd() < 0.3 && go({ type: 'track.remove', track: track.id }),
    () => {
      for (let i = 0; track && i < 5; i++)
        go({ type: 'track.set', track: track.id, patch: { gain: -beat() / 2 } }, { coalesce: `g:${track.id}` });
    },
    () => track && go({ type: 'track.set', track: track.id, patch: { arm: true } }),
    () => track && go({ type: 'insert.add', track: track.id, insert: { device: 'core.verb', params: {} } }),
    () =>
      track?.inserts.length &&
      go({ type: 'insert.set', track: track.id, insert: pick(track.inserts).id, patch: { params: { mix: rnd() } } }),
    () =>
      track &&
      go({
        type: 'auto.write',
        track: track.id,
        param: 'gain',
        points: [
          { t: beat(), v: -3 },
          { t: 40, v: -9 },
        ],
      }),
    () => go({ type: 'section.duplicate', section: p.sections[0]?.id }),
    () => go({ type: 'time.insert', at: 4, beats: 4 }),
    () => go({ type: 'project.set', patch: { tempo: 80 + beat() } }),
    () =>
      go({
        type: 'device.define',
        device: {
          id: `${s.name.toLowerCase()}.quiet`,
          name: 'Quiet',
          kind: 'instrument',
          params: [],
          kernel: `${KERNEL}//${beat()}`,
        },
      }),
    () => store.undo(),
    () => store.history.length && store.undo({ id: pick(store.history).id }),
    () => store.undo({ by: 'claude' }),
    () => store.redo(),
    () => rnd() < 0.2 && store.revertAuthor('claude'),
    () => {
      if (clip) s.held = store.preview({ type: 'notes.replace', track: inst.id, clip: clip.id, notes: 'C2@0:4' });
    },
  ];
  pick(doing)();
}

test('three studios editing at once over a bad connection end up with one song', (t) => {
  // (a copy that drifts is put right from the host's, with a warning: here none may drift in the first place)
  const drifted = t.mock.method(console, 'warn', () => {});
  for (let seed = 1; seed <= 3; seed++) {
    const rnd = mulberry(seed);
    const r = room(['Host', 'Sam', 'Jo']);
    for (let i = 0; i < 260; i++) {
      const s = r.studios[Math.floor(rnd() * 3)];
      const what = rnd();
      if (what < 0.45) play(s, rnd);
      else if (what < 0.6) s.live.flush();
      else if (what < 0.985) r.step(s);
      else if (s.up) {
        s.up = false;
        s.inbox = [];
      }
      if (!s.up && rnd() < 0.3) {
        s.up = true;
        s.live.connected();
      }
    }
    for (const s of r.studios) {
      s.held?.release();
      if (!s.up) {
        s.up = true;
        s.live.connected();
      }
    }
    r.settle();
    const [a, b, c] = sums(r);
    assert.ok(a === b && b === c, `seed ${seed}: the copies differ`);
    assert.deepEqual(
      r.studios.map((s) => [s.ended, s.live.pending]),
      [
        [null, 0],
        [null, 0],
        [null, 0],
      ],
      `seed ${seed}`,
    );
    for (const s of r.studios)
      assert.deepEqual([...uncleanParts(s.store.get())], [], `seed ${seed}: a song cleanProject would change`);
  }
  assert.equal(drifted.mock.callCount(), 0, 'a copy drifted and had to be replaced');
});

test('each part is signed by whoever played it, and undo takes back only your own', () => {
  const r = room(['Ann', 'Sam']);
  const [ann, sam] = r.studios.map((s) => s.store);
  const { clips, id: track } = ann.get().tracks.find((x) => x.name === 'Bass');
  const add = (store, by, p) =>
    store.dispatch({ type: 'notes.add', track, clip: clips[0].id, notes: [{ p, t: 0.1, d: 1 }] }, { by });
  const was = ann.get().tempo;
  ann.dispatch({ type: 'project.set', patch: { tempo: 97 } });
  add(sam, 'you', 41);
  add(sam, 'claude', 43);
  add(ann, 'you', 45);
  r.settle();
  const by = (store, p) => store.clip(track, clips[0].id).notes.find((n) => n.p === p && n.t === 0.1)?.by;
  assert.deepEqual([by(ann, 41), by(ann, 43), by(ann, 45)], ['guest:sam-111111', 'claude', 'you']);
  assert.deepEqual([by(sam, 41), by(sam, 43), by(sam, 45)], ['you', 'claude', 'guest:ann-000000']);
  assert.equal(ann.author('guest:sam-111111').name, 'Sam');
  // Ann's undos reach past everything Sam and Sam's Claude did since
  assert.ok(ann.undo().ok && ann.undo().ok && !ann.undo().ok);
  assert.ok(!ann.undo({ by: 'claude' }).ok, 'Sam’s Claude is not Ann’s to undo by name');
  r.settle();
  assert.deepEqual([sam.get().tempo, by(sam, 41), by(sam, 43), by(sam, 45)], [was, 'you', 'claude', undefined]);
});

test('an undo puts back only what is still yours, two knobs turn at once, and a host can undo anyone’s row', () => {
  const r = room(['Ann', 'Sam']);
  const [ann, sam] = r.studios;
  const bass = (s) => s.store.get().tracks.find((t) => t.name === 'Bass');
  const track = bass(ann).id;
  const [k1, k2] = devices.getDevice(bass(ann).instrument.device).params.map((p) => p.key);
  const knob = (s, k, v) => s.store.dispatch({ type: 'instrument.set', track, params: { [k]: v } });
  knob(ann, k1, 0.11);
  knob(sam, k2, 0.22);
  r.settle();
  for (const s of [ann, sam]) {
    assert.deepEqual([bass(s).instrument.params[k1], bass(s).instrument.params[k2]], [0.11, 0.22]);
  }
  ann.store.dispatch({ type: 'track.set', track, patch: { gain: -3, pan: 0.5 } });
  r.settle();
  sam.store.dispatch({ type: 'track.set', track, patch: { gain: -7 } });
  r.settle();
  const pan = bass(ann).pan;
  ann.store.undo();
  r.settle();
  assert.equal(bass(sam).gain, -7, 'Sam’s fader stays where Sam put it');
  assert.notEqual(bass(sam).pan, pan, 'and Ann’s pan goes back');
  const ep = sam.live.seq;
  ann.store.undo({ id: ann.store.history.at(-1).id });
  r.settle();
  assert.deepEqual([sam.live.seq, sam.ended, sums(r)[0] === sums(r)[1]], [ep + 1, null, true]);
});

test('nobody joins as someone else, speaks for the host, or signs a part as a person who never played it', () => {
  const ids = [null, null, 'guest:ann-000000', 'guest:sam-111111'];
  const r = room(['Ann', 'Sam', 'Mal', 'Mel'], demoProject(), ids);
  const [ann, sam, mal, mel] = r.studios;
  assert.deepEqual([sam.live.joined, mal.live.joined, mel.live.joined], [true, false, false]);
  for (const m of [
    { t: 'out', to: 'p1' },
    { t: 'song', ep: 'x', seq: 9, song: demoProject(), people: [] },
    { t: 'bye' },
  ]) {
    sam.live.receive({ ...m, peer: 'p2' });
  }
  assert.equal(sam.ended, null);
  const track = ann.store.get().tracks[0].id;
  const clip = { kind: 'notes', start: 40, length: 4, by: 'guest:ann-000000', name: 'Forged', notes: [] };
  sam.store.dispatch({ type: 'clip.add', track, clip });
  r.settle();
  const forged = (s) => s.store.get().tracks[0].clips.find((c) => c.name === 'Forged').by;
  assert.deepEqual([forged(ann), forged(sam)], ['guest:sam-111111', 'you'], 'it goes in, signed by who sent it');
});

test('a host’s reload takes a guest’s change once, even when the answer to it never arrived', () => {
  const r = room(['Ann', 'Sam']);
  const [ann, sam] = r.studios;
  const { id: track, clips } = ann.store.get().tracks.find((t) => t.name === 'Bass');
  const op = { type: 'notes.add', track, clip: clips[0].id, notes: [{ p: 40, t: 0.3, d: 1 }] };
  sam.store.dispatch(op);
  sam.live.flush();
  r.step(ann);
  const saved = ann.live.taken;
  sam.inbox = [];
  ann.live.stop({ quiet: true });
  ann.live = ann.open('p0-again', saved);
  ann.live.connected();
  r.settle();
  const there = (s) => s.store.clip(track, clips[0].id).notes.filter((n) => n.p === 40 && n.t === 0.3).length;
  assert.deepEqual([there(ann), there(sam), sam.live.pending], [1, 1, 0]);
});

test('a song with a room: its tracks can go, and an undo leaves what others wrote in what you made', () => {
  const song = createProject();
  const audio = (id) => ({ id: `t_${id}`, name: id, kind: 'audio', clips: [] });
  song.tracks = ['a', 'b', 'c'].map(audio);
  song.sections = [{ id: 's_a', name: 'A', start: 0, length: 8 }];
  song.room = {
    v: 1,
    place: 'metal',
    tracks: { guitarL: 't_a', guitarR: 't_b', voice: 't_c' },
    parts: { s_a: { busy: 1 } },
  };
  const r = room(['Ann', 'Sam'], song);
  const [ann, sam] = r.studios;
  let songs = 0;
  const adopt = sam.store.live.adopt;
  sam.store.live.adopt = (...x) => {
    songs++;
    return adopt(...x);
  };
  const go = (s, op) => {
    const done = s.store.dispatch(op);
    assert.ok(done.ok, done.error);
    r.settle();
  };
  go(ann, { type: 'track.remove', track: 't_b' });
  go(sam, { type: 'track.remove', track: 't_c' });
  go(sam, { type: 'section.remove', section: 's_a' });
  assert.deepEqual([ann.store.get().tracks.length, sums(r)[0] === sums(r)[1], songs, sam.ended], [1, true, 0, null]);

  const sheet = (s) => s.store.get().sheet?.sections.flatMap((x) => x.lines.map((l) => l.text));
  go(ann, { type: 'sheet.section.add', section: { name: 'Verse', lines: [{ text: 'la' }] } });
  const section = ann.store.get().sheet.sections[0].id;
  go(sam, { type: 'sheet.line.add', section, line: { text: 'Sam’s words' } });
  go(ann, {
    type: 'track.add',
    track: { id: 't_n', name: 'New', kind: 'instrument', instrument: { device: 'core.bass' } },
  });
  const track = ann.store.get().tracks.find((t) => t.name === 'New').id;
  go(sam, { type: 'clip.add', track, clip: { kind: 'notes', start: 0, length: 4, notes: 'C2@0:1' } });
  // (both hold something of Sam's now: Ann's undo passes over them to the track Ann took out)
  assert.ok(ann.store.undo().ok);
  r.settle();
  for (const s of [ann, sam]) {
    assert.deepEqual(sheet(s), ['la', 'Sam’s words']);
    assert.deepEqual(
      s.store.get().tracks.map((t) => t.name),
      ['a', 'b', 'New'],
    );
  }
  // a line put back where there are fewer lines than there were
  go(sam, { type: 'sheet.line.remove', section, line: sam.store.get().sheet.sections[0].lines[1].id });
  go(ann, { type: 'sheet.line.remove', section, line: ann.store.get().sheet.sections[0].lines[0].id });
  assert.ok(sam.store.undo().ok);
  r.settle();
  assert.deepEqual([sheet(ann), sheet(sam)], [['Sam’s words'], ['Sam’s words']]);
});

test('the host’s song coming again is not another song: what is armed, tried and being recorded stays', () => {
  const r = room(['Ann', 'Sam']);
  const [ann, sam] = r.studios;
  const { id: track } = sam.store.get().tracks[0];
  sam.store.dispatch({ type: 'track.set', track, patch: { arm: true } });
  const trying = sam.store.preview(
    { type: 'track.add', ref: 'k', track: { name: 'Keys', kind: 'audio' } },
    { by: 'you' },
  );
  ann.store.dispatch({ type: 'project.set', patch: { title: 'x' } });
  r.settle();
  assert.ok(sam.store.track(trying.created.k), 'the track being tried keeps its id');
  const heard = [];
  sam.store.on('change', (e) => heard.push([e.kind, !!e.again]));
  sam.up = false;
  ann.store.dispatch({ type: 'project.set', patch: { title: 'y' } });
  ann.live.flush();
  sam.up = true;
  ann.store.dispatch({ type: 'project.set', patch: { title: 'z' } });
  r.settle();
  assert.deepEqual(heard, [['remote', true]]);
  assert.ok(sam.store.track(track).arm);
  assert.ok(sam.store.track(trying.created.k));
});

test('someone taken out is told, the others keep their place, and one who never turns up in the new room is let go', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const r = room(['Ann', 'Sam', 'Jo', 'Kit']);
  const [ann, sam, jo, kit] = r.studios;
  const stay = ann.live.expel(jo.live.me.id);
  assert.deepEqual(
    stay.map((s) => s.peer),
    ['p1', 'p3'],
  );
  r.settle();
  assert.deepEqual([sam.ended, jo.ended, kit.ended], [null, 'out', null]);
  // Sam arrives in the new room with a change made on the way; Kit doesn't
  kit.up = false;
  sam.store.dispatch({ type: 'project.set', patch: { tempo: 101 } });
  sam.live.connected();
  r.settle();
  t.mock.timers.tick(40000);
  r.settle();
  assert.equal(ann.store.get().tempo, 101);
  assert.deepEqual(
    ann.live.people.map((p) => p.name),
    ['Ann', 'Sam'],
  );
});

test('what no song could hold is turned away, and nobody signs as someone else', () => {
  const r = room(['Ann', 'Mal']);
  const [ann, mal] = r.studios;
  const before = songSum(ann.store.get(), ann.live.me);
  const track = ann.store.get().tracks[0].id;
  const bad = [
    { type: 'project.set', patch: { title: { onclick: 'x' } } },
    { type: 'track.set', track, patch: { color: 'url(https://evil.example/x)' } },
    { type: 'track.set', track, patch: { gain: 'loud' } },
    { type: 'device.define', device: { id: 'core.verb', name: 'Verb', kind: 'effect', params: [], kernel: KERNEL } },
    { type: 'reference.set', reference: null },
    { type: 'nope' },
  ];
  bad.forEach((op, i) =>
    ann.live.receive({ t: 'edit', peer: 'p1', n: i + 1, after: i, by: 'you', label: 'x', key: 'k', ops: [op] }),
  );
  assert.equal(songSum(ann.store.get(), ann.live.me), before);
  // and a change signed as Ann's is still Mal's
  mal.store.dispatch({ type: 'project.set', patch: { title: 'Mine' } });
  r.settle();
  ann.live.receive({
    t: 'edit',
    peer: 'p1',
    n: 50,
    after: 0,
    by: 'guest:ann-000000',
    label: 'x',
    key: 'z',
    ops: [{ type: 'project.set', patch: { tempo: 99 } }],
  });
  assert.equal(ann.store.history.at(-1).by, 'guest:mal-111111');
});

test('the relay passes sealed messages between the studios in a room, and only those', async (t) => {
  const relay = await startRelay({ port: 0, log() {}, live: { peers: 2, graceMs: 50 } });
  t.after(() => relay.close());
  const [ann, sam] = [await identity(), await identity()];
  const secret = newSecret(ann.key);
  assert.equal(liveSecret(`https://x.example/app/#live=${secret}`), secret);
  const name = await roomFor(secret);
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const at = (what, peer, to = '') => `${relay.url}/live/${name}/${what}?peer=${peer}${to}`;
  const listen = async (peer) => {
    const ac = new AbortController();
    const res = await fetch(at('events', peer), { signal: ac.signal });
    if (!res.ok) return { status: res.status };
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    const next = async () => {
      while (!buf.includes('\n\n')) buf += (await reader.read()).value;
      const i = buf.indexOf('\n\n');
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      return JSON.parse(line.slice(6));
    };
    return { next, close: () => ac.abort() };
  };
  const send = (peer, body) => fetch(at('send', peer), { method: 'POST', body });
  const a = await listen('peer-aaaa');
  const b = await listen('peer-bbbb');
  assert.deepEqual(
    [await a.next(), await b.next()],
    [
      { ready: true, others: 0 },
      { ready: true, others: 1 },
    ],
  );
  const sealed = await ann.seal(key, name, { t: 'join', title: 'Night Shift' });
  assert.ok((await send('peer-aaaa', sealed)).ok);
  const got = await b.next();
  const m = await unseal(key, name, got.m);
  assert.deepEqual([m.t, m.title, m.peer], ['join', 'Night Shift', ann.peer]);
  assert.deepEqual([hostedBy(secret, m.peer), hostedBy(secret, sam.peer)], [true, false], 'the link names the host');
  const again = await identity(ann.jwk);
  assert.deepEqual([again.key, markOf(again.peer), again.peer === ann.peer], [ann.key, markOf(ann.peer), false]);
  const posing = await sam.seal(key, name, { t: 'out' });
  assert.equal((await unseal(key, name, posing)).peer, sam.peer);
  const lying = await { ...sam, peer: ann.peer }.seal(key, name, { t: 'out', peer: ann.peer });
  assert.equal((await unseal(key, name, lying)).peer, sam.peer, 'who a message is from is what its key says');
  await assert.rejects(unseal(key, 'x'.repeat(22), got.m), 'a message belongs to its room');
  assert.equal((await listen('peer-cccc')).status, 409, 'a full room');
  assert.equal((await send('peer-cccc', sealed)).status, 409, 'only someone listening can send');
  assert.equal((await send('peer-aaaa', '{"plain":1}')).status, 400);
  assert.equal((await fetch(at('events', 'peer-dddd'), { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.ok((await fetch(at('send', 'peer-aaaa', '&to=peer-zzzz'), { method: 'POST', body: sealed })).ok);
  assert.ok((await fetch(at('send', 'peer-aaaa', '&to=peer-bbbb'), { method: 'POST', body: posing })).ok);
  assert.equal((await b.next()).m, posing, 'what was for someone else is not passed on here');
  b.close();
  assert.deepEqual(await a.next(), { gone: 'peer-bbbb' });
  a.close();
});

test('one address can’t take every room, and a message to a full room always fits', async (t) => {
  const relay = await startRelay({
    port: 0,
    log() {},
    live: { peers: 4, body: 1000, bytes: 1000, roomsEach: 2, graceMs: 50 },
  });
  t.after(() => relay.close());
  const open = [];
  const stream = async (room, peer) => {
    const ac = new AbortController();
    open.push(ac);
    return (await fetch(`${relay.url}/live/${room.repeat(22)}/events?peer=${peer}`, { signal: ac.signal })).status;
  };
  const got = [];
  for (const [room, peer] of ['aa', 'ab', 'ac', 'ad', 'ba', 'ca'])
    got.push(await stream(room, `peer-${peer.repeat(4)}`));
  assert.deepEqual(got, [200, 200, 200, 200, 200, 429]);
  const url = `${relay.url}/live/${'a'.repeat(22)}/send?peer=peer-aaaa`;
  assert.equal((await fetch(url, { method: 'POST', body: 'A'.repeat(1000) })).status, 200);
  for (const ac of open) ac.abort();
});
