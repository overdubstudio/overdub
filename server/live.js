// The rooms behind playing together live (app/src/core/live.js): a room passes each message a studio sends on to the
// other studios in it, in order, and keeps nothing. The messages are sealed in the browser with a key that rides in the
// link's #, so what goes through here can't be read here. Used by the relay (server/relay.js) and, on this machine, by
// the local server (server/serve.js, register below).
//
//   GET  <prefix>/<room>/events?peer=<id>&own=<token>   SSE: { ready, others } | { m: '<sealed>' } | { gone: '<peer>' } | { ping }
//   POST <prefix>/<room>/send?peer=<id>&own=<token>     body: the sealed text; only from a peer whose stream is open
//        &part=1                            a recording's: it waits for room, and passes over a studio that has none
//        &to=<peer>                         for that studio alone (a whole song for someone who just joined)
//        own: made up by the studio that opened the stream first. Everyone in a room sees the others' ids, so without
//        it nobody can open a stream in someone else's place, or send as them (403)
//
// room: 22 characters made one way from the link's secret (app/src/core/live-wire.js roomFor), so holding it is having
// had the link. A room exists while someone is in it.

const ID = /^[A-Za-z0-9_-]{8,40}$/, OWN = /^[A-Za-z0-9_-]{0,64}$/, IDS = 200, ROOM = /^[A-Za-z0-9_-]{22}$/, SEALED = /^[A-Za-z0-9+/=]+$/;
export const LIVE_ROUTE = /^\/live\/([^/]+)\/(events|send)$/;
export const LIVE_LIMITS = {
  rooms: 200, peers: 8,          // at once, and in one room
  roomsEach: 24,                 // of the rooms, how many one address may have opened (429)
  body: 1024 * 1024,             // one message: a whole song, deflated
  queued: 3 * 1024 * 1024,       // what one studio hasn't read yet; past it the studio has stopped reading
  queuedTotal: 32 * 1024 * 1024, // the same across every room; the rooms one address opened may hold a quarter of it
  sends: 900,                    // messages a minute from one studio (it sends about eight a second at most)
  bytes: 24 * 1024 * 1024,       // a minute out of one room, all of it at once if need be
  dayBytes: 28 * 1024 ** 3,      // a day out of every room together: what the sharing can cost is this (docs/REMOTE-MCP.md)
  big: 64 * 1024,                // a message this size is a recording's part, or a whole song: past here it has to leave
  bigSpare: 1024 * 1024,         // this much of its room's minute, and a quarter of the day, for the edits
  ready: 64 * 1024,              // a studio with more than this unread isn't sent a part, so its edits aren't held up
  holdMs: 5000,                  // how long a part waits here for someone to be ready for it
  graceMs: 8000,                 // a studio that drops has this long to come back before the others are told
  heartbeatMs: 15000,
};

// A token bucket: take(n, spare) -> 0, or the seconds to wait until n fits with spare left over
function bucket(perMin, cap) {
  let left = cap, at = Date.now();
  return (n = 1, spare = 0) => {
    const t = Date.now();
    left = Math.min(cap, left + ((t - at) * perMin) / 60e3);
    at = t;
    if (left >= n + spare) { left -= n; return 0; }
    return Math.max(1, Math.ceil(((n + spare - left) * 60) / perMin));
  };
}

export function createRooms(limits = {}) {
  const L = { ...LIVE_LIMITS, ...limits };
  const rooms = new Map(); // room -> { peers: Map(id -> { res, sends, grace }), bytes, from: the address that opened it, held: text waiting for room, owns: peer -> own }
  const day = bucket(L.dayBytes / 1440, L.dayBytes);
  const queued = (from = null) => { let n = 0; for (const r of rooms.values()) if (!from || r.from === from) { n += r.held; for (const p of r.peers.values()) n += p.res?.writableLength || 0; } return n; };
  const leave = (id, R, peer) => {
    R.peers.delete(peer);
    if (!R.peers.size) rooms.delete(id); else tell(R, null, JSON.stringify({ gone: peer }));
  };
  const ready = (p) => !!p.res && p.res.writableLength <= L.ready;
  function tell(R, from, text, to = null, part = false) {
    for (const [id, p] of R.peers) {
      if (id === from || !p.res || (to && id !== to) || (part && !ready(p))) continue;
      if (p.res.writableLength + text.length > L.queued) p.res.destroy(); else p.res.write(`data: ${text}\n\n`);
    }
  }
  function events(req, res, id, peer, own, headers, from) {
    const answer = (code, error) => { res.writeHead(code, { 'content-type': 'application/json', 'retry-after': '10', ...headers }); res.end(JSON.stringify({ error })); };
    let R = rooms.get(id);
    if (!R && rooms.size >= L.rooms) return answer(503, 'every live room is taken: try again in a while');
    if (!R && from && [...rooms.values()].filter((r) => r.from === from).length >= L.roomsEach) return answer(429, 'this address has a lot of sessions open: end one first');
    if (R?.owns.has(peer) && R.owns.get(peer) !== own) return answer(403, 'that studio is someone else’s');
    if (R && !R.peers.has(peer) && R.peers.size >= L.peers) return answer(409, 'this session is full');
    if (!R) { R = { peers: new Map(), bytes: bucket(L.bytes, Math.max(L.bytes, L.body * (L.peers - 1))), from, held: 0, owns: new Map() }; rooms.set(id, R); }
    R.owns.set(peer, own);
    // (kept when a studio drops out, so nobody takes its place before it's back)
    if (R.owns.size > IDS) for (const k of R.owns.keys()) if (!R.peers.has(k) && k !== peer) { R.owns.delete(k); break; }
    let p = R.peers.get(peer);
    if (!p) { p = { res: null, sends: bucket(L.sends, L.sends / 4), grace: 0 }; R.peers.set(peer, p); }
    clearTimeout(p.grace);
    const old = p.res;
    p.res = res;
    old?.end();
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...headers });
    res.write(`data: ${JSON.stringify({ ready: true, others: R.peers.size - 1 })}\n\n`);
    const ping = setInterval(() => res.write('data: {"ping":1}\n\n'), L.heartbeatMs);
    res.on('close', () => {
      clearInterval(ping);
      if (p.res !== res) return;
      p.res = null;
      p.grace = setTimeout(() => leave(id, R, peer), L.graceMs);
      p.grace.unref?.();
    });
  }
  // -> true when it answered. read(req) -> { text } | { tooBig } | { full } | { error }
  async function handle(req, res, url, { headers = {}, read = (r) => readText(r, L.body), from = null } = {}) {
    const m = LIVE_ROUTE.exec(url.pathname), peer = url.searchParams.get('peer') || '', to = url.searchParams.get('to'), part = url.searchParams.has('part'), own = url.searchParams.get('own') || '';
    if (!m) return false;
    const json = (code, body, more = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers, ...more }); res.end(JSON.stringify(body)); return true; };
    const [, id, what] = m;
    if (!ROOM.test(id) || !ID.test(peer) || (to && !ID.test(to)) || !OWN.test(own)) return json(404, { error: 'no such room' });
    if (what === 'events' && req.method === 'GET') { events(req, res, id, peer, own, headers, from); return true; }
    if (what !== 'send' || req.method !== 'POST') return json(405, { error: 'not here' });
    const R = rooms.get(id), p = R?.peers.get(peer);
    if (p && R.owns.get(peer) !== own) return json(403, { error: 'that studio is someone else’s' }, { connection: 'close' });
    if (!p?.res) return json(409, { error: 'open the stream first' }, { connection: 'close' });
    const got = await read(req);
    if (got.error) return true;
    if (got.tooBig) return json(413, { error: 'too big to send' }, { connection: 'close' });
    const n = got.text.length * (to ? 1 : Math.max(1, R.peers.size - 1)), big = part || got.text.length > L.big;
    const wait = got.full || queued() + got.text.length > L.queuedTotal || (R.from && queued(R.from) + got.text.length > L.queuedTotal / 4) ? 5 : p.sends() || R.bytes(n, big ? L.bigSpare : 0) || day(n, big ? L.dayBytes / 4 : 0);
    if (wait) return json(429, { error: 'too much at once', wait }, { 'retry-after': String(wait) });
    if (!SEALED.test(got.text)) return json(400, { error: 'not a sealed message' });
    if (part) {
      const waits = () => { const o = [...R.peers].filter(([k, x]) => k !== peer && x.res && (!to || k === to)); return o.length > 0 && !o.some(([, x]) => ready(x)); };
      R.held += got.text.length;
      for (const till = Date.now() + L.holdMs; waits() && Date.now() < till;) await new Promise((r) => setTimeout(r, 30));
      R.held -= got.text.length;
    }
    tell(R, peer, JSON.stringify({ m: got.text }), to, part);
    return json(200, { ok: true, others: R.peers.size - 1 });
  }
  const close = () => { for (const R of rooms.values()) for (const p of R.peers.values()) { clearTimeout(p.grace); p.res?.end(); } rooms.clear(); };
  return { handle, close, get size() { return rooms.size; } };
}

function readText(req, max) {
  return new Promise((resolve) => {
    let n = 0;
    const parts = [];
    req.on('data', (c) => { n += c.length; if (n <= max) parts.push(c); });
    req.on('end', () => resolve(n > max ? { tooBig: true } : { text: Buffer.concat(parts).toString('latin1') }));
    req.on('error', () => resolve({ error: true }));
  });
}

// The local server's: two browsers on this machine (or the preview image's) meet here
export function register({ addRoute }) {
  const rooms = createRooms();
  addRoute('/live/', (req, res, url) => {
    const o = req.headers.origin;
    if (o && o.replace(/^https?:\/\//, '') !== req.headers.host) { res.writeHead(403); res.end(); return true; }
    return rooms.handle(req, res, url);
  });
}
