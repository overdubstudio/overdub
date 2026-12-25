// @ts-check
// Playing together live: two or more studios in one song, kept the same. The song's rules only: no network (that is
// core/live-wire.js), no page (ui/live.js). Works in Node, where test/unit/live.test.js runs whole sessions of it.
//
// One studio hosts: the song is theirs, and the order changes happen in is the order the host's copy takes them. The
// host applies its own changes at once and tells everyone. A guest applies its own at once too, tells the host, and
// keeps them as pending until they come back in the host's order; when someone else's change arrives first, the pending
// ones are taken out, that change goes in, and they go back on top (store.live.apply). So every copy ends up as the
// host's order played out, whatever crossed on the way, and nobody waits for the network to hear their own edit.
//
//   createLive({ store, host, me: { id, name }, peer, pk, fromHost, proves, taken, send, on }) -> Live
//     me.id: 'guest:<name>-<browser>', how the others see you (core/share.js guestId)
//     fromHost(peer): is this studio the one the link names; proves(peer, id): may this studio go by that id. (A message's
//     peer is made from the key it's signed with, so the wire vouches for it: core/live-wire.js)
//     taken, owners: a host's, from before its page was reloaded: live.taken and live.owners, as they were when the song
//     was last saved
//     send(msg): to everyone else in the room.
//     on(type, detail): 'song' | 'people' | 'edit' | 'lost' | 'refused' | 'away' (the host dropped out) | 'end'
//       'move' (the host has a new room: { box }, sealed for this studio alone)
//   live.receive(msg)     a message from the room, in the order the sender sent it
//   live.connected()      the connection is up (again): a guest asks for the song, a host says it's here
//   live.flush()          send what's waiting (the wire calls it, about eight times a second at most)
//   live.gone(peer)       a studio dropped out
//   live.expel(id)        host: takes a person out, by every name their browser joined under -> [{ peer, pk }], the studios that stay. They all have to move to a
//                         new room, since whoever's out still has this one's link (ui/live.js remove)
//   live.stop()           leave: the song stays as it is
//
// Messages (JSON; every one carries peer, the sender's id for this page load):
//   guest: { t: 'join', who, pk, at, ep, next }   { t: 'edit', n, after, by, label, key, ops }   { t: 'bye' }
//   host:  { t: 'song', to, ep, seq, lane, ack, song, people }   { t: 'here', to?, ep, seq, ack? }
//          { t: 'edit', ep, seq, from, n, who, by, label, key, ops, no?, fixed? }   { t: 'people', people }
//          { t: 'sum', ep, seq, sum }   { t: 'bye' }
//          { t: 'out', to }   { t: 'move', to, box }
// Every guest edit gets a seq, the refused ones too (no: why), so a gap in seq always means something was missed, and
// the guest asks for the song again. sum is a hash of the song at that seq: a copy that differs is replaced.
//
// On the way out 'you' becomes your id and on the way in yours becomes 'you'; agents keep their names, and `who` says
// whose studio they play in. What someone sends is content from outside, like a share link: ops are held to the
// studio's limits, to a song cleanProject would leave as it is, and never take over a device the studio ships. A
// device's code arrives held (devices/trust.js): each person decides what runs on their computer.
//
// Your own: which tracks you've armed and what they listen to, the reference track, what you're auditioning
// (store.preview). The samples behind a recording's clip follow on their own (core/live-audio.js).

import { cleanProject, cleanName, newId } from './project.js';
import { OP_TYPES } from './ops.js';
import { cleanRoom } from './liveroom/model.js';
import { guardDevices, isHouseId, isAgentId, isGuestId, nestsPast, MAX_DEPTH, MAX_KERNEL_CHARS } from './share.js';

export const LANES = 16; // note id lanes: the host's is 0
export const MAX_PEOPLE = 8;
const EACH = 3;                 // tabs of one browser in a session
const MOVE_MS = 30000; // how long the others have to turn up in the new room
const PER_EDIT = 5000; // ops in one change
const TYPES = new Set([...OP_TYPES, 'notes.restore']); // (notes.restore: an undo putting deleted notes back, core/ops.js)
const clone = (x) => JSON.parse(JSON.stringify(x));
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/* ---------------------------------------------------------------- what crosses */
// Signatures: the song signs with by; an op that puts an author back names them in _by (and a lane's, _byIf).
const SIGNS = new Set(['by', '_by', '_byIf']);
function resign(x, from, to) {
  if (Array.isArray(x)) for (const v of x) resign(v, from, to);
  else if (isObj(x)) {
    for (const k of Object.keys(x)) {
      if (SIGNS.has(k) && x[k] === from) x[k] = to;
      else resign(x[k], from, to);
    }
  }
  return x;
}
// An op as it crosses, or null for one that's yours alone.
function crossing(op) {
  if (op.type === 'reference.set') return null;
  if (op.type === 'track.set' && isObj(op.patch)) {
    const { arm, input, ...patch } = op.patch;
    return Object.keys(patch).length ? { ...op, patch } : null;
  }
  if (op.type === 'track.add' && isObj(op.track)) return { ...op, track: { ...op.track, arm: false } };
  return op;
}
// A knob's drag is a run of the same op with a new value: only the last matters. (inverses run backwards, and there
// the last is the oldest value, which is the one that puts it back)
const SETS = new Set(['insert.set', 'track.set', 'instrument.set', 'project.set', 'master.set', 'clip.set']);
const shape = (op) => JSON.stringify(op, (k, v) => (k === '' || k === 'patch' || k === 'params' || isObj(v) ? v : ['type', 'track', 'insert', 'clip', 'device'].includes(k) ? v : 0));
export function compact(ops) {
  const out = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (last && last.type === op.type && SETS.has(op.type) && !op._restore && !last._restore && shape(last) === shape(op)) out[out.length - 1] = op;
    else out.push(op);
  }
  return out;
}

// The song as everyone has it: signed for the room, without what is one studio's own.
export function sharedSong(song, me = null) {
  const out = clone(song);
  delete out.reference;
  for (const t of out.tracks || []) { t.arm = false; if (t.kind === 'audio') t.input = { device: 'default', channel: 1 }; }
  if (me) {
    resign(out, 'you', me.id);
    const { you: _you, ...authors } = isObj(out.meta?.authors) ? out.meta.authors : {};
    out.meta = { ...out.meta, authors: { ...authors, [me.id]: { kind: 'human', name: me.name } } };
  }
  return out;
}

const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : isObj(x) ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sorted(x[k])])) : x);
const print = (x) => JSON.stringify(sorted(x));
// A hash of the song every copy should agree on (cyrb53: quick, and only for noticing, never for trust)
export function songSum(song, me) {
  const { id: _id, meta: _meta, ...rest } = sharedSong(song, me);
  // (the room may still name a track that's gone: a copy that was read afresh doesn't)
  if (rest.room) rest.room = cleanRoom(rest.room, { tracks: rest.tracks, sections: rest.sections });
  const s = print(rest);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/* ---------------------------------------------------------------- what's let in */
// The parts of a song that cleanProject would change: an edit from outside may not add one. (The ops put back exactly
// what they carry, as an undo does, so what they carry is checked here: a name that isn't text, a colour that's a URL,
// a note that can't be placed.)
export function uncleanParts(doc) {
  const was = clone(doc), now = cleanProject(clone(doc), { warn() {} }), out = new Set();
  if (was.tracks.length !== now.tracks.length) out.add('tracks');
  was.tracks.forEach((t, i) => { if (print(t) !== print(now.tracks[i])) out.add(`track ${t.id}`); });
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (!['tracks', 'meta', 'room'].includes(k) && print(was[k]) !== print(now[k])) out.add(k);
  // (a room that names a track, clip or part that's gone is fine: what it says about it is left out where it's read)
  if (was.room && print(was.room) !== print(cleanRoom(clone(was.room)))) out.add('room');
  return out;
}
// Why an edit's ops can't be taken at all, or null
export function refuseOps(ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > PER_EDIT) return 'it isn’t a change to a song';
  if (nestsPast(ops, MAX_DEPTH)) return 'it’s nested deeper than any song';
  if (oddlySigned(ops)) return 'part of it is signed by nobody';
  for (const op of ops) {
    if (!isObj(op) || !TYPES.has(op.type) || op.type === 'reference.set') return 'it isn’t a change to a song';
    if (op.type === 'device.define') {
      const d = op.device;
      if (!isObj(d) || typeof d.kernel !== 'string' || d.kernel.length > MAX_KERNEL_CHARS || isHouseId(d.id) || 'build' in d || 'worklets' in d) return 'its device can’t come in';
      if (isObj(op._restore) && (op._restore.id !== d.id || op._restore.kernel !== d.kernel || 'build' in op._restore || 'worklets' in op._restore)) return 'its device can’t come in';
    }
  }
  return null;
}
const keyOf = (peer) => String(peer).slice(0, 22);   // (which key a studio signs with: the rest of its id is the tab)
// What a signature is on, near enough to know the same part again when it's put back, copied or split: a list of names
// for it, any of which will do. It goes by where the part sits (at: the key it hangs from; under: what it's in), never by
// what the part says it is. What says something in someone's name (a device's code, a line's words) is known whole.
const PARTS = {
  note: (x, under) => [...('p' in x ? [`note ${x.p}`] : x.id ? [`note ${under} ${x.id}`] : [])],
  point: (x) => [`point ${x.v}`],
  clip: (x) => [`clip ${x.asset || x.name || ''}`],
  track: (x) => [`track ${x.name || ''}`],
  insert: (x) => [`insert ${x.device}`],
  instrument: (x) => [`instrument ${x.device}`],
  section: (x) => [`section ${x.name || ''}`],
  line: (x) => [`line ${x.text}`],
  device: (x) => [`device ${x.id} ${x.kernel}`],
  lane: (_x, under) => [`lane ${under}`],
};
const LISTS = { notes: 'note', points: 'point', clips: 'clip', tracks: 'track', inserts: 'insert', sections: 'section', lines: 'line' };
const RESTORES = { 'notes.replace': 'note', 'instrument.set': 'instrument', 'device.define': 'device' };
// Every signature in a song or in ops: found(who, names for what it's on) -> who signs it instead, or nothing
function signatures(x, found, what = '', under = '') {
  if (Array.isArray(x)) { for (const v of x) signatures(v, found, what, under); return; }
  if (!isObj(x)) return;
  const op = what === 'op' ? x.type : '';
  const names = op ? (op === 'sheet.line.set' ? [`line ${x.patch?.text}`] : op.startsWith('auto.') ? [`lane ${x.param}`] : []) : PARTS[what]?.(x, under) || [];
  for (const k of Object.keys(x)) {
    if (k === 'params') continue;
    // (_byIf is only compared, and notes.remove's by says whose the notes were: they sign nothing)
    if (SIGNS.has(k) || (k === 'via' && what === 'device')) { if (typeof x[k] === 'string' && k !== '_byIf' && op !== 'notes.remove') x[k] = found(x[k], k === 'via' ? names.map((n) => `via ${n}`) : names) || x[k]; continue; }
    if (k === 'auto' || k === 'devices') { for (const [id, v] of Object.entries(isObj(x[k]) ? x[k] : {})) signatures(v, found, k === 'auto' ? 'lane' : 'device', id); continue; }
    // (a part in an op hangs from its own name: op.clip, op.track; what an op puts back, from _restore)
    signatures(x[k], found, LISTS[k] || (op && k === '_restore' ? RESTORES[op] : op && PARTS[k] ? k : ''), what === 'clip' ? x.id : op ? x.clip : '');
  }
}
// (a signature is a name, or there's none: anything else would read as the person whose studio it lands in)
const oddlySigned = (x) => (Array.isArray(x) ? x.some(oddlySigned) : isObj(x) && Object.keys(x).some((k) => (k === 'params' ? false : SIGNS.has(k) || k === 'via' ? !(typeof x[k] === 'string' || x[k] == null || x[k] === false) : oddlySigned(x[k]))));
const personOf = (w) => (isObj(w) && isGuestId(w.id) ? { id: w.id, name: cleanName(w.name, 'Guest', 40) } : null);

/* ---------------------------------------------------------------- a session */
/**
 * @param {{ store: any, host: boolean, me: { id: string, name: string }, peer: string, pk?: string | null, fromHost?: (peer: string) => boolean, proves?: (peer: string, id: string) => boolean, taken?: [string, number][], owners?: [string, string][], send: (msg: object) => void, on?: (type: string, detail?: any) => void }} o
 */
export function createLive({ store, host, me, peer, pk = null, fromHost = () => false, proves = () => true, taken: before = [], owners = [], send, on = (_type, _detail) => {} }) {
  let open = true, joined = host, ep = host ? `${peer}:${newId('e')}` : null, hostPeer = host ? peer : null, seq = 0, n = 0, joining = false, doubted = false, summed = -1;
  let out = [];       // changes made here and not sent yet
  let pending = [];   // guest: changes sent or waiting, not back in the host's order yet, oldest first (out is its tail)
  let people = [{ ...me, host: !!host }];
  const peers = new Map(); // host: peer -> { who, pk (its box, live-wire.js), here, last (the newest n taken from them), lane }
  const lanes = new Map(); // host: person id -> lane
  const owner = new Map([...owners, [me.id, keyOf(peer)]]); // host: person id -> the key that has it, for as long as the session lasts
  const taken = new Map(before); // host: peer -> the newest n taken from them, kept when they drop out and come back
  let moved = 0;           // host: when everyone was asked to another room, until they've had time to get there
  let asked = 0;           // when a guest last asked, or sent, without an answer yet
  let unclean = null;      // the parts of this copy that are unclean already (a very old file's), allowed to stay so

  const post = (msg) => { if (open) send({ ...msg, peer }); };
  const outward = (ops) => resign(clone(ops), 'you', me.id);
  // what arrives: 'you' can only mean whoever sent it; then this person's own id is 'you' here
  const inward = (ops, who) => resign(resign(clone(ops), 'you', who), me.id, 'you');
  const learn = (list) => { for (const p of list) if (p.id !== me.id) store.addAuthor(p.id, { kind: 'human', name: p.name }); };

  /* ---------------- going out */
  function made(change) {
    if (!open || !joined) return;
    if (!change) { if (host) sendSong(null); else ask(); return; }
    unclean = null;
    if (host) remember(resign(clone([change.ops, change.inverse]), 'you', me.id), 'op');
    const ops = change.ops.map(crossing).filter(Boolean);
    if (!ops.length) return;
    const last = out[out.length - 1];
    // a drag still waiting to go is one change
    if (last && last.txn === change.txn && last.by === change.by) {
      last.ops = compact([...last.ops, ...ops]);
      last.inverse = compact([...change.inverse, ...last.inverse]);
      last.label = change.label;
      return;
    }
    const c = { n: 0, ops: compact(ops), inverse: compact(change.inverse), by: change.by, label: change.label, txn: change.txn };
    out.push(c);
    if (!host) pending.push(c);
  }
  // (undoing someone else's row in History is this person's own edit)
  const wire = (c) => ({ by: isAgentId(c.by) ? c.by : me.id, label: String(c.label || '').slice(0, 200), key: `${peer}:${c.txn}`, ops: outward(c.ops) });
  function flush() {
    if (!open || !joined) return;
    const go = out;
    out = [];
    for (const c of go) {
      if (host) post({ t: 'edit', ep, seq: ++seq, from: peer, n: 0, who: me.id, ...wire(c) });
      else { c.n = ++n; asked = asked || Date.now(); post({ t: 'edit', n: c.n, after: c.n - 1, ...wire(c) }); }
    }
  }

  /* ---------------- hosting */
  function sendSong(to) {
    flush();
    const p = to && peers.get(to);
    post({ t: 'song', to, ep, seq, lane: p ? p.lane : null, ack: p ? p.last : null, song: sharedSong(store.live.settled(), me), people });
  }
  function sayPeople() {
    const seen = new Map([[me.id, { ...me, host: true }]]);
    for (const p of peers.values()) if (!seen.has(p.who.id)) seen.set(p.who.id, { ...p.who, host: false });
    people = [...seen.values()];
    post({ t: 'people', people });
    on('people', people);
  }
  function hostGets(m) {
    if (m.t === 'join') {
      const who = personOf(m.who);
      // (an id belongs to the first key that came with it: nobody joins as the host, or as someone who's here)
      if (!who || !proves(m.peer, who.id) || (owner.get(who.id) || keyOf(m.peer)) !== keyOf(m.peer)) return;
      let p = peers.get(m.peer);
      if (p && p.who.id !== who.id) return;
      const known = !!p;
      if (!p) {
        if (peers.size >= MAX_PEOPLE - 1 || [...peers.keys()].filter((x) => keyOf(x) === keyOf(m.peer)).length >= EACH) { post({ t: 'full', to: m.peer }); return; }
        if (!lanes.has(who.id)) lanes.set(who.id, 1 + (lanes.size % (LANES - 1)));
        // (two people under one name read apart)
        const named = [me, ...[...peers.values()].map((x) => x.who)], alike = (n) => named.some((x) => x.id !== who.id && x.name.toLowerCase() === n.toLowerCase());
        if (alike(who.name)) { const base = who.name; for (let i = 2; alike(who.name); i++) who.name = `${base} ${i}`; }
        // (the same person in two tabs: a lane each)
        let lane = lanes.get(who.id);
        while ([...peers.values()].some((x) => x.lane === lane)) lane = 1 + (lane % (LANES - 1));
        owner.set(who.id, keyOf(m.peer));
        p = { who, pk: typeof m.pk === 'string' && m.pk.length < 200 ? m.pk : null, here: true, last: taken.get(m.peer) || 0, lane };
        peers.set(m.peer, p);
        learn([who]);
      }
      p.here = true;
      p.last = Math.max(p.last, (Number(m.next) || 1) - 1);
      flush();
      if (m.ep === ep && m.at === seq) post({ t: 'here', to: m.peer, ep, seq, ack: p.last });
      else sendSong(m.peer);
      if (!known) sayPeople();
      return;
    }
    const p = peers.get(m.peer);
    if (!p) { if (m.t === 'edit') post({ t: 'here', to: m.peer, ep, seq: -1 }); return; }   // (they'll ask for the song)
    if (m.t === 'bye') { gone(m.peer); return; }
    if (m.t !== 'edit' || !(m.n > p.last) || !(m.after <= p.last)) return;   // (seen already, or one before it was lost: they send again)
    flush();   // mine first: they're already in this copy
    p.last = m.n;
    taken.set(m.peer, m.n);
    const by = isAgentId(m.by) ? m.by : p.who.id;
    let no = refuseOps(m.ops);
    const fixed = !no && resignForged(m.ops, p.who.id) > 0;
    if (!no) no = takeIn({ ops: m.ops, by, who: p.who.id, label: m.label, key: m.key }).error || null;
    post({ t: 'edit', ep, seq: ++seq, from: m.peer, n: m.n, who: p.who.id, by, label: String(m.label || '').slice(0, 200), key: String(m.key || ''), ...(no ? { no } : { ops: resign(clone(m.ops), 'you', p.who.id) }), ...(fixed ? { fixed } : {}) });
    if (no) on('refused', { who: p.who, why: no });
  }

  // An edit that signs a part as a person who never played such a part here is signed by whoever sent it. Someone's own
  // parts may come back under their name (an undo, a copy, a split): who has signed what in this song is remembered.
  // -> how many signatures were changed
  const signed = new Set();
  const remember = (x, what = '') => signatures(x, (who, names) => { for (const n of names) signed.add(`${who}|${n}`); }, what);
  function resignForged(ops, from) {
    remember(sharedSong(store.live.settled(), me));
    let n = 0;
    signatures(ops, (who, names) => {
      const by = who === 'you' ? from : who;
      if (by === from || isAgentId(by) || names.some((x) => signed.has(`${by}|${x}`))) return;
      n++;
      return from;
    }, 'op');
    return n;
  }

  // Someone's change into this copy (under whatever is pending)
  function takeIn(m) {
    if (!unclean) unclean = uncleanParts(store.get());
    const ops = inward(m.ops, m.who), by = m.by === me.id ? 'you' : m.by;
    const r = store.live.apply({ ops, by, who: m.who, label: cleanName(m.label, '', 200), key: String(m.key || '').slice(0, 80) }, {
      pending,
      check: (doc) => { for (const x of uncleanParts(doc)) if (!unclean.has(x)) return `it would leave ${x} in a state no song is in`; return null; },
    });
    lose(r.lost);
    if (r.ok) on('edit', { who: m.who, by, label: r.txn?.label || '', ops });
    return r;
  }
  function lose(lost) {
    if (!lost?.length) return;
    pending = pending.filter((p) => !lost.includes(p));
    out = out.filter((p) => !lost.includes(p));
    on('lost', { labels: lost.map((p) => p.label) });
  }

  /* ---------------- a guest */
  function ask() {
    if (!open || host) return;
    joining = true; asked = Date.now();
    const first = pending.find((p) => p.n);
    post({ t: 'join', who: me, pk, ep, at: joined ? seq : -1, next: first ? first.n : n + 1 });
  }
  // (one that no longer fitted here is gone from pending: each says which came before it, so the host sees no gap)
  const again = () => { let after = 0; for (const p of pending) if (p.n) { post({ t: 'edit', n: p.n, after, ...wire(p) }); after = p.n; } };
  function guestGets(m) {
    if (m.to && m.to !== peer) return;
    if (!fromHost(m.peer)) return;
    if (m.t === 'song') {
      if (!joining && !m.to && ep && m.ep !== ep) return;
      const song = isObj(m.song) && Array.isArray(m.song.tracks) && !nestsPast(m.song, MAX_DEPTH) ? m.song : null;
      const kernels = song ? Object.keys(isObj(song.devices) ? song.devices : {}).length : 0;
      if (song) { const g = guardDevices(song); if (Object.keys(g.renamed).length || Object.keys(song.devices).length !== kernels) { end('device'); return; } }
      if (!song) { end('song'); return; }
      const hostIs = (Array.isArray(m.people) ? m.people : []).map((p) => personOf(p) && { ...personOf(p), host: p.host === true }).filter(Boolean).slice(0, MAX_PEOPLE);
      people = hostIs; learn(people);
      const ack = Number(m.ack) || 0;
      if (m.to) pending = pending.filter((p) => !p.n || p.n > ack);
      resign(song, me.id, 'you');
      if (isObj(song.meta?.authors)) delete song.meta.authors[me.id];
      const first = !joined;
      const id = first ? newId('p') : store.get().id;
      if (first) on('song', { id, host: people.find((p) => p.host) || null, first });   // (the page makes room for it)
      // (the first time it's another song opening; after that it's this one, put right, with its history kept)
      let lost = [];
      if (first) store.load({ ...song, id }, { by: 'you' });
      else lost = store.live.adopt({ ...song, id }, pending);
      if (Number.isInteger(m.lane)) store.live.tap(made, [m.lane, LANES]);
      ep = m.ep; hostPeer = m.peer; seq = m.seq; joined = true; joining = false; unclean = null; asked = 0;
      lose(lost);
      if (!first) on('song', { id, host: people.find((p) => p.host) || null, first });
      on('people', people);
      again();
      return;
    }
    if (m.t === 'full') { end('full'); return; }
    if (joined && m.to) {
      if (m.t === 'out') { end('out'); return; }
      if (m.t === 'move') { on('move', { box: m.box }); return; }
    }
    if (!joined) { if (m.t === 'here' && !m.to) ask(); return; }
    if (m.t === 'here') {
      if (m.ep !== ep || m.seq !== seq) { ask(); return; }
      joining = false; asked = 0;
      if (m.to) again(); else ask();
      return;
    }
    if (m.t === 'people') { people = (Array.isArray(m.people) ? m.people : []).map((p) => personOf(p) && { ...personOf(p), host: p.host === true }).filter(Boolean).slice(0, MAX_PEOPLE); learn(people); on('people', people); return; }
    if (m.t === 'bye') { if (m.peer === hostPeer) end('host'); return; }
    if (joining || m.ep !== ep) return;   // (the song on its way has it)
    if (m.t === 'sum') {
      if (m.seq !== seq || pending.length || summed === seq) return;
      summed = seq;
      if (songSum(store.live.settled(), me) === m.sum) { doubted = false; return; }
      // once: a copy that differs again straight after a fresh song differs in how it was read, not in what crossed
      if (!doubted) { doubted = true; console.warn('overdub live: this copy of the song had drifted; taking the host’s'); seq = -1; ask(); }
      return;
    }
    if (m.t !== 'edit') return;
    if (m.seq <= seq) return;
    if (m.seq !== seq + 1) { ask(); return; }
    seq = m.seq;
    const mine = m.from === peer && pending[0] && pending[0].n === m.n;
    if (m.no) {
      if (!mine) return;
      const r = store.live.apply(null, { pending, drop: true });
      if (r.broken) { pending.shift(); seq = -1; ask(); return; }
      lose(r.lost);
      return;
    }
    if (mine) {
      pending.shift(); asked = pending.some((p) => p.n) ? Date.now() : 0;
      if (m.fixed) { seq = -1; ask(); }   // (the host signed it otherwise)
      return;
    }
    const bad = refuseOps(m.ops) || !(isGuestId(m.who) && (m.by === m.who || isAgentId(m.by)));
    const r = bad ? { ok: false } : takeIn(m);
    if (!r.ok) { if (doubted) { end('song'); return; } doubted = true; seq = -1; ask(); }
  }

  /* ---------------- both */
  function gone(id) {
    if (host) { if (peers.delete(id)) sayPeople(); return; }
    if (id === hostPeer) on('away');
  }
  function expel(id) {
    if (!host || !open) return [];
    flush();
    const keys = new Set([...peers].filter(([, x]) => x.who.id === id).map(([p]) => keyOf(p)));
    for (const p of [...peers.keys()]) if (keys.has(keyOf(p))) { post({ t: 'out', to: p }); peers.delete(p); }
    for (const x of peers.values()) x.here = false;
    moved = Date.now();
    sayPeople();
    return [...peers].map(([p, x]) => ({ peer: p, pk: x.pk }));
  }
  function end(why) { if (!open) return; stop({ quiet: true }); on('end', { why }); }
  function stop({ quiet = false } = {}) {
    if (!open) return;
    if (!quiet) { flush(); post({ t: 'bye' }); }
    open = false;
    store.live.tap(null);
  }
  if (host) { remember(sharedSong(store.live.settled(), me)); store.live.tap(made, [0, LANES]); }

  return {
    get open() { return open; }, get joined() { return joined; }, get people() { return people; }, get host() { return host; },
    get waiting() { return out.length > 0; }, get pending() { return pending.length; }, get seq() { return seq; }, get taken() { return [...taken]; }, get owners() { return [...owner]; }, me, peer,
    receive(m) { if (open && isObj(m) && typeof m.peer === 'string' && m.peer !== peer) (host ? hostGets : guestGets)(m); },
    connected() { if (host) { flush(); post({ t: 'here', ep, seq }); } else ask(); },
    // Now and then (the wire's timer): the host says what the song should hash to, once it's been quiet; a guest whose
    // question or change has had no answer for `patience` ms asks again.
    check(patience = 5000) {
      if (!open) return;
      if (!host) { if (asked && Date.now() - asked >= patience) ask(); return; }
      if (moved && Date.now() - moved > MOVE_MS) { moved = 0; for (const [p, x] of peers) if (!x.here) gone(p); }
      if (peers.size && !out.length && summed !== seq) { summed = seq; post({ t: 'sum', ep, seq, sum: songSum(store.live.settled(), me) }); }
    },
    // the host's peer; and host: the person at a peer who has joined, or null
    get hostPeer() { return hostPeer; }, whoIs: (p) => (p === peer ? me.id : peers.get(p)?.who.id || null),
    // host: still on their way to the new room after someone was taken out
    awaited: (p) => !!peers.get(p) && !peers.get(p).here,
    flush, gone, expel, stop,
  };
}
