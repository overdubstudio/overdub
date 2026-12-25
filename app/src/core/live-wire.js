// @ts-check
// The wire under a live session (core/live.js): a room at the relay (server/live.js), reached with two plain requests,
// an event stream in and posts out, so it works wherever the studio does. Everything is deflated, then sealed with
// AES-GCM before it leaves: the key is made from the link's secret, which rides after the # and never goes to a server,
// and so is the room's name, one way. The relay sees which rooms are busy, never the song or who is in it.
//
//   newSecret() -> the secret in a link (#live=<secret>)        liveSecret(hashOrUrl) -> it, or null
//   await openWire({ base, secret, peer, onMessage, onOpen, onDown, onGone, onRefused, beat }) -> wire
//     wire.send(msg)    in order, one at a time, kept until it gets there or the stream drops; a recording's parts
//                       (t: 'part') have a line of their own, so an edit never waits behind one
//     wire.close()      after what's waiting has gone
//     beat()            called about eight times a second while the wire is up and not busy: the session's flush

import { deflate, inflate } from './share.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const BEAT_MS = 120, STALL_MS = 45000, MAX_SEALED = 1000 * 1000, MAX_INFLATED = 32 * 1024 * 1024;
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const url64 = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const newSecret = () => url64(crypto.getRandomValues(new Uint8Array(32)));
export const newPeer = () => url64(crypto.getRandomValues(new Uint8Array(12)));
export const liveSecret = (s) => /[#&]live=([A-Za-z0-9_-]{43})(?:&|$)/.exec(String(s || ''))?.[1] || null;
export const roomFor = async (secret) => url64(await sha(`overdub-live-room/v1:${secret}`)).slice(0, 22);
const keyFor = async (secret) => crypto.subtle.importKey('raw', await sha(`overdub-live-key/v1:${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function seal(key, room, msg) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(room) }, key, await deflate(enc.encode(JSON.stringify(msg)))));
  const out = new Uint8Array(12 + body.length);
  out.set(iv); out.set(body, 12);
  return b64(out);
}
export async function unseal(key, room, text) {
  const bytes = unb64(text);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(room) }, key, bytes.subarray(12));
  const json = dec.decode(await inflate(new Uint8Array(plain), MAX_INFLATED));
  if (json.includes('"__proto__"')) throw new Error('not a message');
  return JSON.parse(json);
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
  return { pub, open: async (text) => { const [from, body] = String(text).split('.'); return unseal(await between(mine, from), 'box', body); } };
}
export async function boxFor(pub, msg) {
  const once = await pair();
  return `${once.pub}.${await seal(await between(once.mine, pub), 'box', msg)}`;
}

/**
 * @param {{ base: string, secret: string, peer: string, onMessage: (m: any) => void, onOpen: () => void, onDown: () => void,
 *   onGone: (peer: string) => void, onRefused: (status: number) => void, beat: () => void }} o
 */
export async function openWire({ base, secret, peer, onMessage, onOpen, onDown, onGone, onRefused, beat }) {
  const room = await roomFor(secret), key = await keyFor(secret);
  const at = (what) => `${base}/live/${room}/${what}?peer=${peer}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let up = false, closed = false, backoff = 500, stream = /** @type {EventSource | null} */ (null);
  const lane = () => ({ queue: /** @type {any[]} */ ([]), sending: false });
  const edits = lane(), parts = lane();

  async function pump(l) {
    if (l.sending) return;
    l.sending = true;
    while (l.queue.length && up) {
      const mine = l.queue, msg = mine[0];
      let ok = false, wait = 0;
      try {
        const body = await seal(key, room, msg);
        if (body.length > MAX_SEALED) { onRefused(413); mine.shift(); continue; }
        const r = await fetch(at('send'), { method: 'POST', headers: { 'content-type': 'text/plain' }, body });
        ok = r.ok;
        if (r.status === 413) { onRefused(413); ok = true; }
        if (r.status === 429) wait = Math.min(30, Number(r.headers.get('retry-after')) || 2) * 1000;
      } catch { /* the network: again, until the stream says it's down too */ }
      if (ok) mine.shift(); else await sleep(wait || 700);
    }
    l.sending = false;
  }
  function down() {
    if (!up) return;
    up = false; edits.queue = []; parts.queue = [];   // (the session says again what the others missed: live.connected)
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
        turn = turn.then(() => unseal(key, room, ev.m)).catch(() => null).then((m) => { if (m && !closed) { try { onMessage(m); } catch (e) { console.error('overdub live', e); } } });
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
    send(msg) { if (!up) return; const l = msg.t === 'part' ? parts : edits; l.queue.push(msg); pump(l); },
    async close() {
      clearInterval(beats);
      for (let i = 0; i < 20 && up && (edits.queue.length || edits.sending); i++) await sleep(50);
      closed = true;
      stream?.close();
    },
  };
}
