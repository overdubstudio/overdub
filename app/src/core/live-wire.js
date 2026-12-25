// @ts-check
// The wire under a live session (core/live.js): a room at the relay (server/live.js), reached with two plain requests,
// an event stream in and posts out, so it works wherever the studio does. Everything is deflated, then sealed with
// AES-GCM before it leaves: the key is made from the link's secret, which rides after the # and never goes to a server,
// and so is the room's name, one way. The relay sees which rooms are busy, never the song or who is in it.
//
// Everyone in a room has that key, so each message is also signed with the sender's own: a studio's id (peer) is made
// from its public key, and what isn't signed by it, or was heard before, is dropped. The link names the host's key too,
// so having the link doesn't make anyone the host.
//
//   newSecret(key) -> the secret in a link (#live=<secret>), key: the host's   liveSecret(hashOrUrl) -> it, or null
//   await identity(saved) -> { key, peer, jwk, seal(room key, room, msg) }     this browser's (jwk: to save and pass back)
//   hostedBy(secret, peer), markOf(peer): is that the host the link names; six characters that go with its key
//   await openWire({ base, secret, me, onMessage, onOpen, onDown, onGone, onRefused, beat }) -> wire
//     wire.send(msg, done, last)   in order, one at a time, kept until it gets there or the stream drops (done: either way;
//                       last: () => more of it, asked for as it goes: the time it left. peer and c are the wire's own); a
//                       recording's parts (t: 'part') have a line of their own, so an edit never waits behind one
//     wire.close(ms)    once what's waiting has gone, or after ms
//     beat()            called about eight times a second while the wire is up and not busy: the session's flush

import { deflate, inflate } from './share.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const BEAT_MS = 120, STALL_MS = 45000, MAX_SEALED = 1000 * 1000, MAX_INFLATED = 32 * 1024 * 1024;
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const url64 = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const newSecret = (key) => `${url64(crypto.getRandomValues(new Uint8Array(32)))}.${key}`;
export const liveSecret = (s) => /[#&]live=([A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{22})(?:&|$)/.exec(String(s || ''))?.[1] || null;
export const roomFor = async (secret) => url64(await sha(`overdub-live-room/v1:${secret}`)).slice(0, 22);
const keyFor = async (secret) => crypto.subtle.importKey('raw', await sha(`overdub-live-key/v1:${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function shut(key, room, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(room) }, key, plain));
  const out = new Uint8Array(12 + body.length);
  out.set(iv); out.set(body, 12);
  return b64(out);
}
async function unshut(key, room, text) {
  const bytes = unb64(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(room) }, key, bytes.subarray(12)));
}
const packed = (msg) => deflate(enc.encode(JSON.stringify(msg)));
async function unpacked(bytes) {
  const json = dec.decode(await inflate(bytes, MAX_INFLATED));
  if (json.includes('"__proto__"')) throw new Error('not a message');
  return JSON.parse(json);
}

const SIGN = { name: 'ECDSA', namedCurve: 'P-256' }, HOW = { name: 'ECDSA', hash: 'SHA-256' }, PUB = 65, SIG = 64;
const keyId = async (pub) => url64(new Uint8Array(await crypto.subtle.digest('SHA-256', pub))).slice(0, 22);
// (signed with the room's name, so nothing said in one room can be said again in another)
const said = (room, body) => { const r = enc.encode(`overdub-live/v1:${room}:`), out = new Uint8Array(r.length + body.length); out.set(r); out.set(body, r.length); return out; };
export const hostedBy = (secret, peer) => String(peer).slice(0, 22) === String(secret).slice(44);
export const markOf = (peer) => [...unb64(String(peer).slice(0, 4).replace(/-/g, '+').replace(/_/g, '/'))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function identity(saved = null) {
  let mine = null, jwk = saved;
  try { if (saved) mine = await crypto.subtle.importKey('jwk', saved, SIGN, true, ['sign']); } catch { /* not a key: a new one */ }
  if (!mine) {
    mine = (await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify'])).privateKey;
    jwk = await crypto.subtle.exportKey('jwk', mine);
  }
  const { d: _d, key_ops: _ops, ...open } = jwk;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', await crypto.subtle.importKey('jwk', open, SIGN, true, ['verify'])));
  const key = await keyId(pub), peer = `${key}-${url64(crypto.getRandomValues(new Uint8Array(6)))}`;   // (two tabs of one browser are two studios)
  let c = 0;
  return {
    key, peer, jwk,
    // c only ever goes up, also over a reload: one that doesn't has been said before
    async seal(k, room, msg) {
      c = Math.max(c + 1, Date.now());
      const body = await packed({ ...msg, peer, c }), sig = new Uint8Array(await crypto.subtle.sign(HOW, mine, said(room, body)));
      const out = new Uint8Array(PUB + SIG + body.length);
      out.set(pub); out.set(sig, PUB); out.set(body, PUB + SIG);
      return shut(k, room, out);
    },
  };
}
const known = new Map();   // public keys met: their bytes -> { id, key }
export async function unseal(key, room, text) {
  const bytes = await unshut(key, room, text), pub = bytes.subarray(0, PUB), name = b64(pub), body = bytes.subarray(PUB + SIG);
  if (!known.has(name)) {
    if (known.size > 200) known.clear();
    known.set(name, { id: await keyId(pub), key: await crypto.subtle.importKey('raw', pub, SIGN, false, ['verify']) });
  }
  const who = known.get(name);
  if (!await crypto.subtle.verify(HOW, who.key, bytes.subarray(PUB, PUB + SIG), said(room, body))) throw new Error('not signed by its sender');
  const msg = await unpacked(body);
  if (typeof msg.peer !== 'string' || !/^[A-Za-z0-9_-]{22}-[A-Za-z0-9_-]{8}$/.test(msg.peer) || msg.peer.slice(0, 22) !== who.id || !(msg.c > 0)) throw new Error('not who it says');
  return msg;
}

// Something for one studio alone, in a room where everyone has the key (the way into the next room, when someone is taken
// out of this one): newBox() -> { pub, open(text) }; boxFor(pub, text) seals it so only that box opens it.
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const between = async (mine, theirs) => {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', unb64(theirs), CURVE, false, []) }, mine, 256);
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', bits), 'AES-GCM', false, ['encrypt', 'decrypt']);
};
const pair = async () => {
  const k = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  return { mine: k.privateKey, pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))) };
};
export async function newBox() {
  const { mine, pub } = await pair();
  return { pub, open: async (text) => { const [from, body] = String(text).split('.'); return unpacked(await unshut(await between(mine, from), 'box', body)); } };
}
export async function boxFor(pub, msg) {
  const once = await pair();
  return `${once.pub}.${await shut(await between(once.mine, pub), 'box', await packed(msg))}`;
}

/**
 * @param {{ base: string, secret: string, me: Awaited<ReturnType<typeof identity>>, onMessage: (m: any) => void, onOpen: () => void, onDown: () => void,
 *   onGone: (peer: string) => void, onRefused: (status: number) => void, beat: () => void }} o
 */
export async function openWire({ base, secret, me, onMessage, onOpen, onDown, onGone, onRefused, beat }) {
  const room = await roomFor(secret), key = await keyFor(secret);
  const own = url64(crypto.getRandomValues(new Uint8Array(16)));   // (so nobody else opens a stream in this studio's place)
  const at = (what, { to = null, t = '' } = {}) => `${base}/live/${room}/${what}?peer=${me.peer}&own=${own}${to ? `&to=${to}` : ''}${t === 'part' ? '&part=1' : ''}`;
  const heard = new Map();   // peer -> the newest c from it: the relay keeps each studio's order, so an older one is a repeat
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let up = false, closed = false, backoff = 500, stream = /** @type {EventSource | null} */ (null);
  const lane = () => ({ queue: /** @type {any[]} */ ([]), sending: false });
  const edits = lane(), parts = lane();

  async function pump(l) {
    if (l.sending) return;
    l.sending = true;
    while (l.queue.length && up) {
      const mine = l.queue, { msg, done, last } = mine[0], gone = () => { if (mine === l.queue) mine.shift(); done(); };
      let ok = false, wait = 0;
      try {
        const body = await me.seal(key, room, last ? { ...msg, ...last() } : msg);
        if (body.length > MAX_SEALED) { onRefused(413); gone(); continue; }
        const r = await fetch(at('send', msg), { method: 'POST', headers: { 'content-type': 'text/plain' }, body });
        ok = r.ok;
        if (r.status === 413) { onRefused(413); ok = true; }
        if (r.status === 429) wait = Math.min(30, Number(r.headers.get('retry-after')) || 2) * 1000;
      } catch { /* the network: again, until the stream says it's down too */ }
      if (ok) gone(); else await sleep(wait || 700);
    }
    l.sending = false;
  }
  function down() {
    if (!up) return;
    up = false;
    // (the session says again what the others missed: live.connected)
    for (const l of [edits, parts]) { const q = l.queue; l.queue = []; for (const x of q) x.done(); }
    onDown();
  }
  // (an EventSource, not a fetch read as it comes: WebKit holds the last piece of one back until more arrives, which left
  // edits a second or more late in Safari's engine)
  const hear = () => new Promise((done) => {
    const es = stream = new EventSource(at('events'));
    let last = Date.now(), opened = false;
    const watch = setInterval(() => { if (closed || Date.now() - last > STALL_MS) over(); }, 5000);
    const over = () => { clearInterval(watch); es.close(); done(opened); };
    let turn = Promise.resolve();   // messages are opened one after another, so they stay in order
    es.onerror = over;
    es.onmessage = ({ data }) => {
      last = Date.now();
      const ev = JSON.parse(data);
      if (ev.ready) { opened = up = true; backoff = 500; onOpen(); pump(edits); pump(parts); }
      else if (typeof ev.gone === 'string') turn = turn.then(() => { if (!closed) onGone(ev.gone); });
      else if (typeof ev.m === 'string') {
        // (one that won't open isn't from anyone with the link)
        turn = turn.then(() => unseal(key, room, ev.m)).catch(() => null).then((m) => {
          if (!m || closed || m.peer === me.peer) return;
          const line = `${m.peer}${m.t === 'part' ? ' parts' : ''}`;   // (the two lines overtake each other)
          if (m.c <= (heard.get(line) || 0)) return;
          heard.set(line, m.c);
          try { onMessage(m); } catch (e) { console.error('overdub live', e); }
        });
      }
    };
  });
  async function listen() {
    while (!closed) {
      const opened = await hear();
      down();
      if (closed) break;
      // (an EventSource never says why it was refused: ask)
      if (!opened) {
        const ac = new AbortController();
        await fetch(at('events'), { signal: ac.signal, cache: 'no-store' }).then((r) => { if (!r.ok) onRefused(r.status); }, () => { /* offline */ });
        ac.abort();
      }
      await sleep(backoff * (0.8 + 0.4 * Math.random()));
      backoff = Math.min(15000, backoff * 2);
    }
  }
  listen();
  const beats = setInterval(() => { if (up && !edits.sending) beat(); }, BEAT_MS);
  return {
    get up() { return up; },
    send(msg, done = () => {}, last = null) { if (!up) { done(); return; } const l = msg.t === 'part' ? parts : edits; l.queue.push({ msg, done, last }); pump(l); },
    async close(ms = 5000) {
      clearInterval(beats);
      for (const till = Date.now() + ms; Date.now() < till && up && (edits.queue.length || edits.sending);) await sleep(50);
      closed = true;
      stream?.close();
    },
  };
}
