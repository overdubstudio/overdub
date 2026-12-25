// @ts-check
// The wire under a live session (core/live.js): a room at the relay (server/live.js), reached with two plain requests,
// an event stream in and posts out, so it works wherever the studio does. Everything is deflated, then sealed with
// AES-GCM before it leaves: the key is made from the link's secret, which rides after the # and never goes to a server,
// and so is the room's name, one way. The relay sees which rooms are busy, never the song or who is in it.
//
//   newSecret() -> the secret in a link (#live=<secret>)        liveSecret(hashOrUrl) -> it, or null
//   await openWire({ base, secret, peer, onMessage, onOpen, onDown, onGone, onRefused, beat }) -> wire
//     wire.send(msg)    in order, one at a time, kept until it gets there or the stream drops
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

/**
 * @param {{ base: string, secret: string, peer: string, onMessage: (m: any) => void, onOpen: () => void, onDown: () => void,
 *   onGone: (peer: string) => void, onRefused: (status: number) => void, beat: () => void }} o
 */
export async function openWire({ base, secret, peer, onMessage, onOpen, onDown, onGone, onRefused, beat }) {
  const room = await roomFor(secret), key = await keyFor(secret);
  const at = (what) => `${base}/live/${room}/${what}?peer=${peer}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let up = false, closed = false, sending = false, backoff = 500, stream = /** @type {AbortController | null} */ (null);
  let queue = [];

  async function pump() {
    if (sending) return;
    sending = true;
    while (queue.length && up) {
      const mine = queue, msg = mine[0];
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
    sending = false;
  }
  function down() {
    if (!up) return;
    up = false; queue = [];   // (the session says again what the others missed: live.connected)
    onDown();
  }
  async function listen() {
    while (!closed) {
      const ac = new AbortController();
      stream = ac;
      let last = Date.now(), watch;
      try {
        const res = await fetch(at('events'), { signal: ac.signal, cache: 'no-store', headers: { accept: 'text/event-stream' } });
        if (!res.ok || !res.body) { onRefused(res.status); throw new Error(String(res.status)); }
        watch = setInterval(() => { if (Date.now() - last > STALL_MS) ac.abort(); }, 5000);
        const reader = res.body.getReader(), text = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done || closed) break;
          last = Date.now();
          buf += text.decode(value, { stream: true });
          for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
            const line = buf.slice(0, i); buf = buf.slice(i + 2);
            if (!line.startsWith('data: ')) continue;
            const ev = JSON.parse(line.slice(6));
            if (ev.ready) { up = true; backoff = 500; onOpen(); pump(); }
            else if (typeof ev.gone === 'string') onGone(ev.gone);
            else if (typeof ev.m === 'string') {
              // (one that won't open isn't from anyone with the link)
              const m = await unseal(key, room, ev.m).catch(() => null);
              if (m && !closed) { try { onMessage(m); } catch (e) { console.error('overdub live', e); } }
            }
          }
        }
      } catch { /* offline, refused, or let go */ }
      clearInterval(watch);
      ac.abort();
      down();
      if (closed) break;
      await sleep(backoff * (0.8 + 0.4 * Math.random()));
      backoff = Math.min(15000, backoff * 2);
    }
  }
  listen();
  const beats = setInterval(() => { if (up && !sending) beat(); }, BEAT_MS);
  return {
    get up() { return up; },
    send(msg) { if (up) { queue.push(msg); pump(); } },
    async close() {
      clearInterval(beats);
      for (let i = 0; i < 20 && up && (queue.length || sending); i++) await sleep(50);
      closed = true;
      stream?.abort();
    },
  };
}
