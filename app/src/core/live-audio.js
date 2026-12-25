// @ts-check
// The recordings in a live session (core/live.js): the song's edits name them, and this fetches the samples behind the
// ones a studio hasn't got from a studio that has. No network and no page: core/live-wire.js carries the messages,
// ui/live.js wires it up, and test/unit/live-audio.test.js runs it in Node.
//
// A studio that finds a clip without its audio asks the room who has it, then asks one of them for it a part at a time
// (a few seconds each), a few parts ahead. Everyone in the room hears a part go by, and takes it if it's from the studio
// they asked, so one take reaches seven people in one pass out of the studio that made it. A part that doesn't come is
// asked for again. Anyone with the link could answer with other audio, so the ones to believe are the studio whose
// person put the recording in the song, and the host's; someone else only once that studio has gone, or neither has said
// anything for a while. Edits go first: parts have a lane of their own in the wire and at the relay.
//
//   createLiveAudio({ peer, song, assets, session, mine, refused, hostPeer, goes, send, on }) -> audio
//     song() -> the song on screen;  assets: engine/assets.js;  session: what arrives is for this session only (a
//     guest's, until they keep the song: assets.put's { session })
//     mine, refused: ids it may hand out already, and ones it never may (a page that was reloaded: 'mine' and 'refused')
//     hostPeer() -> the host's studio, or null;  goes(who, peer): is that person the one at that studio
//     send(msg, done)       done() once the message has gone, or never will
//     on(type, detail): 'progress' | 'in' ({ id }) | 'nobody' ({ id }: nobody here has it, said once) | 'failed' ({ id }:
//       it came and couldn't be kept) | 'mine' ({ id }: this studio put it in the song) | 'refused' ({ id }: someone else
//       did, and it was in this browser already) | 'given' (nothing this studio has is still owed to anyone)
//   audio.look(mine)      after every change: mine when it was made in this studio. Finds what's missing
//   audio.receive(msg)    -> true when the message was one of these
//   audio.check()         now and then: asks again for what hasn't come
//   audio.gone(peer), audio.met()   someone left; someone came (they may have what nobody had)
//   audio.moved()         in another room now: whoever was asked may not be there
//   audio.from(ops, who)  who made that change: the recordings it names first are theirs
//   audio.waiting         how many are missing and may still come
//   audio.owing           how many this studio has that the host (for a host: someone here) hasn't got yet
//   audio.coming          -> { ids, done } recordings on their way, and how much of them is here (0..1), or null
//
// Messages: { t: 'want', id }  { t: 'has', to, id, ...shape }  { t: 'want', from, id, i }  { t: 'part', id, i, ...shape, data }
//   { t: 'give', to, id } a guest's, about its own: has the host got it?  { t: 'got', id } it has, or never will
// shape: { sr, ch, len, peak }.
//
// A studio only hands out a recording it put in the song itself, or got here: someone else's clip naming a recording
// from another of your songs gets nothing.
//
// The samples cross as 16 bits under the recording's own peak (the error is 96 dB below its loudest sample), packed
// without further loss: each block is predicted from the samples before it and what's left is Rice coded, the way FLAC's
// fixed predictors work. Packing a copy that crossed gives the same bytes again, so copies of copies don't wear.

const PART = 1 << 16;          // samples in a part, all channels together
const BLOCK = 2048, RAW = 24;  // samples predicted together; a run this long says the value follows whole
const AHEAD = 6, WAIT_MS = 8000, SAID_MS = 2000, ALONE_MS = 15000, ASK_MS = 5000;
const MAX_CHANNELS = 8, MAX_BYTES = 1024 * 1024 * 1024;   // what a session may bring in, as samples in memory

/* ---------------------------------------------------------------- packing */
const guess = (x, i, order) => (order === 0 ? 0 : order === 1 ? x[i - 1] : order === 2 ? 2 * x[i - 1] - x[i - 2] : 3 * x[i - 1] - 3 * x[i - 2] + x[i - 3]);

/** Whole numbers (17 bits at most) to bytes: @param {Int32Array[]} channels @returns {Uint8Array} */
export function pack(channels) {
  let out = new Uint8Array(1 << 16), at = 0, acc = 0, bits = 0;
  const put = (v, n) => {
    while (n > 0) {
      const k = Math.min(8 - bits, n);
      acc = (acc << k) | ((v >>> (n - k)) & ((1 << k) - 1));
      bits += k; n -= k;
      if (bits === 8) { if (at === out.length) { const b = new Uint8Array(at * 2); b.set(out); out = b; } out[at++] = acc; acc = 0; bits = 0; }
    }
  };
  for (const x of channels) {
    for (let from = 0; from < x.length; from += BLOCK) {
      const to = Math.min(x.length, from + BLOCK);
      let order = 0, least = Infinity;
      for (let o = 0; o <= Math.min(3, from); o++) {
        let sum = 0;
        for (let i = from; i < to; i++) sum += Math.abs(x[i] - guess(x, i, o));
        if (sum < least) { least = sum; order = o; }
      }
      const mean = (2 * least) / (to - from);
      let k = 0;
      while (k < 20 && (1 << (k + 1)) <= mean) k++;
      put(order, 2); put(k, 5);
      for (let i = from; i < to; i++) {
        const d = x[i] - guess(x, i, order), u = d < 0 ? -2 * d - 1 : 2 * d, q = u >>> k;
        if (q >= RAW) { put((1 << RAW) - 1, RAW); put(u, 24); } else { put((1 << (q + 1)) - 2, q + 1); put(u & ((1 << k) - 1), k); }
      }
    }
  }
  if (bits) put(0, 8 - bits);
  return out.slice(0, at);
}
/** @param {Uint8Array} bytes @param {number} count channels @param {number} len samples in each @returns {Int32Array[]} */
export function unpack(bytes, count, len) {
  let at = 0, left = 0;   // (left: bits of bytes[at - 1] not read yet)
  const get = (n) => {
    let v = 0;
    while (n > 0) {
      if (!left) { if (at >= bytes.length) throw new Error('the recording is cut short'); at++; left = 8; }
      const k = Math.min(left, n);
      v = (v << k) | ((bytes[at - 1] >>> (left - k)) & ((1 << k) - 1));
      left -= k; n -= k;
    }
    return v;
  };
  return Array.from({ length: count }, () => {
    const x = new Int32Array(len);
    for (let from = 0; from < len; from += BLOCK) {
      const to = Math.min(len, from + BLOCK), order = get(2), k = get(5);
      if (order > from || k > 20) throw new Error('not a recording');
      for (let i = from; i < to; i++) {
        let q = 0;
        while (q < RAW && get(1)) q++;
        const u = q === RAW ? get(24) : (q << k) | get(k);
        x[i] = guess(x, i, order) + (u & 1 ? -((u + 1) >>> 1) : u >>> 1);
      }
    }
    return x;
  });
}
const toText = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const fromText = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/* ---------------------------------------------------------------- a recording in parts */
const framesOf = (ch) => Math.floor(PART / ch);
const partsOf = (s) => Math.ceil(s.len / framesOf(s.ch));
const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;
const shapeOf = (m) => (num(m.sr, 3000, 768000) && Number.isInteger(m.ch) && num(m.ch, 1, MAX_CHANNELS) && Number.isInteger(m.len) && num(m.len, 1, MAX_BYTES / 4 / m.ch) && num(m.peak, 0, 1e6)
  ? { sr: m.sr, ch: m.ch, len: m.len, peak: m.peak } : null);
const alike = (a, b) => a.sr === b.sr && a.ch === b.ch && a.len === b.len && a.peak === b.peak;

function measure(buf) {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const x = buf.getChannelData(c); for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; } }
  return { sr: buf.sampleRate, ch: Math.min(MAX_CHANNELS, buf.numberOfChannels), len: buf.length, peak };
}
function cut(buf, s, i) {
  const n = framesOf(s.ch), scale = s.peak ? 32767 / s.peak : 0, out = [];
  for (let c = 0; c < s.ch; c++) out.push(Int32Array.from(buf.getChannelData(c).subarray(i * n, (i + 1) * n), (v) => Math.round(v * scale)));
  // (two sides of a stereo take are mostly the same: the second goes as its difference from the first)
  if (s.ch === 2) for (let j = 0; j < out[1].length; j++) out[1][j] -= out[0][j];
  return toText(pack(out));
}
function paste(s, i, data) {
  const n = framesOf(s.ch), got = unpack(fromText(data), s.ch, Math.min(n, s.len - i * n));
  if (s.ch === 2) for (let j = 0; j < got[1].length; j++) got[1][j] += got[0][j];
  return got.map((x) => Float32Array.from(x, (v) => (v / 32767) * s.peak));
}

/* ---------------------------------------------------------------- a session's recordings */
/**
 * @param {{ peer: string, song: () => any, assets: any, session: boolean, mine?: Iterable<string>, refused?: Iterable<string>, hostPeer?: () => string | null, goes?: (who: any, peer: string) => boolean, send: (msg: object, done?: () => void) => void, on?: (type: string, detail?: any) => void }} o
 */
export function createLiveAudio({ peer, song, assets, session, mine: vouched = [], refused = [], hostPeer = () => null, goes = () => true, send, on = (_type, _detail) => {} }) {
  let open = true, room = MAX_BYTES;
  let active = null;         // the recording being pulled
  const seen = new Set([...vouched, ...refused]);   // every recording the song has named
  const ours = new Set(vouched);    // the ones this studio may hand out
  const shapes = new Map();  // id -> shape, for the ones handed out
  const sent = new Map();    // 'id:i' -> when that part last went out (Infinity: it's still waiting to)
  const missing = new Map(); // id -> { from, shape, parts (each as it came), got, asks: Map(i -> when), at, tries, told, since, left (whose it was has gone) }
  const maker = new Map();   // id -> the person who put it in the song
  const owed = new Map();    // id -> who hasn't got it yet: peers, the host as 'host'
  let asked = 0;             // when the host was last asked whether it has what's owed
  const nameOf = (p) => (p === hostPeer() ? 'host' : p);
  const owes = (id, who) => { if (!owed.has(id)) owed.set(id, new Set()); owed.get(id).add(who); };
  const count = () => [...owed.values()].filter((s) => (session ? s.has('host') : s.size)).length;
  function paid(who, id = null) {
    const was = count();
    for (const [k, s] of owed) if (!id || k === id) { s.delete(who); if (!s.size) owed.delete(k); }
    if (was && !count()) on('given');
  }
  const give = () => { asked = Date.now(); for (const [id, s] of owed) if (s.has('host')) post({ t: 'give', to: hostPeer(), id }); };
  const post = (m, done = () => {}) => { if (open) send({ ...m, peer }, done); };
  const named = () => new Set((song().tracks || []).flatMap((t) => (t.clips || []).filter((c) => c.kind === 'audio' && typeof c.asset === 'string').map((c) => c.asset)));

  function look(mine = false) {
    const now = named();
    for (const id of missing.keys()) if (!now.has(id)) drop(id);   // (its clip is gone)
    for (const [id, s] of owed) if (!now.has(id)) for (const who of [...s]) paid(who, id);
    for (const id of now) {
      if (!seen.has(id)) {
        seen.add(id);
        if (mine) { ours.add(id); if (session) owes(id, 'host'); on('mine', { id }); } else Promise.resolve(assets.get(id)).then((buf) => { if (buf && open && !ours.has(id)) on('refused', { id }); });
      }
      if (missing.has(id) || assets.peek(id)) continue;
      Promise.resolve(assets.get(id)).then((buf) => {
        if (buf || !open || missing.has(id) || !named().has(id)) return;
        missing.set(id, { from: null, shape: null, parts: null, got: 0, asks: new Map(), at: 0, tries: 0, told: false, not: null, since: Date.now(), left: false });
        seek(id);
      });
    }
  }
  function drop(id) {
    const m = missing.get(id);
    if (m) empty(m);
    missing.delete(id);
  }
  function empty(m) {
    if (m.shape) room += m.shape.len * m.shape.ch * 4;
    m.shape = m.parts = null; m.got = 0;
  }
  function seek(id) {
    const m = missing.get(id);
    m.from = m.not = null; m.asks.clear(); m.at = Date.now(); m.tries++;
    post({ t: 'want', id });
  }
  // One recording at a time, in the order they were missed, a few parts ahead
  function pull() {
    for (const [id, m] of missing) {
      if (!m.from) continue;
      if (active !== id) { active = id; m.at = Date.now(); }
      const parts = partsOf(m.shape);
      for (let i = 0; i < parts && m.asks.size < AHEAD; i++) if (!m.parts[i] && !m.asks.has(i)) { m.asks.set(i, Date.now()); post({ t: 'want', from: m.from, id, i }); }
      return;
    }
  }
  // Is this a studio to take that recording from?
  function fair(id, m, from) {
    if (m.left || from === hostPeer()) return true;
    const by = maker.has(id) ? [maker.get(id)] : [...new Set((song().tracks || []).flatMap((t) => (t.clips || []).filter((c) => c.asset === id).map((c) => c.by)))];
    return (by.length === 1 && goes(by[0], from)) || Date.now() - m.since > ALONE_MS;
  }
  // -> whether this recording can come in under that shape
  function begin(m, s) {
    if (m.shape && alike(m.shape, s)) return true;
    empty(m);
    if (s.len * s.ch * 4 > room) return false;
    room -= s.len * s.ch * 4;
    m.shape = s; m.parts = new Array(partsOf(s));   // (its memory is taken as it comes, not on someone's word)
    return true;
  }

  async function answer(m) {
    if (!ours.has(m.id) || missing.has(m.id)) return;
    const buf = await assets.get(m.id);
    if (!buf || !open) return;
    if (!shapes.has(m.id)) shapes.set(m.id, measure(buf));
    const s = shapes.get(m.id);
    if (m.i === undefined) { owes(m.id, nameOf(m.peer)); post({ t: 'has', to: m.peer, id: m.id, ...s }); return; }
    if (m.from !== peer || !Number.isInteger(m.i) || !num(m.i, 0, partsOf(s) - 1)) return;
    // (several asked at once: they all hear the one answer)
    const key = `${m.id}:${m.i}`;
    if (Date.now() - (sent.get(key) || 0) < SAID_MS) return;
    sent.set(key, Infinity);   // (a slow connection: asked again while it waits, it goes once)
    post({ t: 'part', id: m.id, i: m.i, ...s, data: cut(buf, s, m.i) }, () => sent.set(key, Date.now()));
  }
  function take(m) {
    const w = missing.get(m.id), s = shapeOf(m);
    if (!w || !s || !Number.isInteger(m.i) || !num(m.i, 0, partsOf(s) - 1) || typeof m.data !== 'string' || m.peer !== w.from || !alike(w.shape, s) || w.parts[m.i]) return;
    try { w.parts[m.i] = paste(s, m.i, m.data); } catch { return; }   // (asked for again when it's late)
    w.got++; w.asks.delete(m.i); w.at = Date.now();
    if (w.got < partsOf(s)) { on('progress'); pull(); return; }
    missing.delete(m.id);
    const channels = Array.from({ length: s.ch }, (_, c) => { const x = new Float32Array(s.len); w.parts.forEach((p, i) => x.set(p[c], i * framesOf(s.ch))); return x; });
    const got = () => post({ t: 'got', id: m.id });
    Promise.resolve(assets.put(m.id, { sr: s.sr, channels }, { session })).then(() => { ours.add(m.id); got(); on('in', { id: m.id }); }, () => { room += s.len * s.ch * 4; got(); on('failed', { id: m.id }); });
    pull();
  }

  return {
    look,
    receive(m) {
      if (!open || !['want', 'has', 'part', 'give', 'got'].includes(m?.t)) return false;
      if (typeof m.id !== 'string' || typeof m.peer !== 'string' || m.peer === peer) return true;
      if (m.t === 'want') answer(m).catch((e) => console.warn('overdub live: a recording could not be sent', m.id, e?.message));
      else if (m.t === 'part') take(m);
      else if (m.t === 'got') paid(nameOf(m.peer), m.id);
      else if (m.t === 'give') { if (m.to === peer && !missing.has(m.id) && named().has(m.id)) Promise.resolve(assets.get(m.id)).then((buf) => { if (buf) post({ t: 'got', id: m.id }); }); }
      else {
        const w = missing.get(m.id), s = shapeOf(m);
        if (m.to === peer && w && !w.from && m.peer !== w.not && s && fair(m.id, w, m.peer) && begin(w, s)) { w.from = m.peer; w.at = Date.now(); w.told = false; on('progress'); pull(); }
      }
      return true;
    },
    check() {
      if (!open) return;
      const now = Date.now();
      for (const [id, m] of [...missing]) {
        if (m.from) {
          for (const [i, at] of m.asks) if (now - Math.max(at, m.at) > WAIT_MS) m.asks.delete(i);
          // (nothing at all for a while, with parts asked for: someone else may have it, and the next one gets its turn)
          if (id === active && now - m.at > 2 * WAIT_MS) { missing.delete(id); missing.set(id, m); active = null; const quiet = m.from; seek(id); m.not = quiet; }
        } else if (now - m.at > Math.min(60000, 2500 * 2 ** m.tries)) {
          if (!m.told) { m.told = true; on('nobody', { id }); }
          seek(id);
        }
      }
      if (now - asked > ASK_MS && hostPeer()) give();
      for (const [k, at] of sent) if (now - at > SAID_MS) sent.delete(k);
      pull();
    },
    gone(who) {
      if (nameOf(who) !== 'host') paid(who);   // (the host comes back)
      for (const [id, m] of missing) {
        if (maker.has(id) && goes(maker.get(id), who)) m.left = true;
        if (m.from === who) { m.tries = 0; if (nameOf(who) !== 'host') m.left = true; seek(id); }
      }
      pull();
    },
    from(ops, who) { for (const o of ops) for (const c of [o.clip, ...(o.track?.clips || [])]) if (typeof c?.asset === 'string' && !maker.has(c.asset)) maker.set(c.asset, who); },
    met() { for (const [id, m] of missing) if (!m.from) { m.tries = 0; seek(id); } },
    moved() { for (const [id, m] of missing) if (m.from) { m.tries = 0; seek(id); } },
    stop() { open = false; missing.clear(); },
    get owing() { return count(); },
    get waiting() { return [...missing.values()].filter((m) => !m.told).length; },
    get coming() {
      const on = [...missing].filter(([, m]) => m.from);
      if (!on.length) return null;
      const sum = (f) => on.reduce((a, [, m]) => a + f(m), 0);
      return { ids: on.map(([id]) => id), done: sum((m) => m.got) / sum((m) => partsOf(m.shape)) };
    },
  };
}
