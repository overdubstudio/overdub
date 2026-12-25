// @ts-check
// Play, stop and the playhead in a live session (core/live.js): whoever presses starts at once, and the others join at
// the matching place, so everyone hears the same bar. It's for listening together. The network's delay can be measured
// and allowed for only when the music is already decided, so nobody can play in time with someone else's hands this way.
// No network, no page: ui/live.js wires it up, test/unit/live-play.test.js runs it in Node.
//
//   createLivePlay({ host, peer, engine, song, busy, hostPeer, person, send, on }) -> play
//     engine: play({ follow }), stop, anchor, beatAt, gen, rate, on('transport')   song() -> the song on screen
//     busy() -> this person is recording or humming: nothing here moves their transport, and theirs moves nobody's
//     hostPeer() -> the host's peer;  person(peer) -> who that is, or null (host: only who has joined is listened to)
//     on(type): 'state' (someone started or stopped)
//   play.receive(msg)     -> true when the message was one of these
//   play.connected()      the wire is up (again)      play.met()   the song or who is in it has come: a host tells them where
//                         it is, and a guest whose host has another clock now (their page was reloaded) reads that one
//   play.check()          now and then (1.5 s)
//   play.on = true|false  in step with the others, or on your own
//   play.now              -> { who (a peer), by (a person), on } | null       play.spread -> ms this studio last heard itself off the others, or null
//   play.stop()
//
// Messages: guest: { t: 'ping', to, a }   { t: 'go', to, id, on, beat, at, again?, end? }
//           host:  { t: 'pong', to, a, b, gone }   { t: 'play', to?, id, on, beat, at, who, by, again?, end? }
// at: when that beat is heard, on the host's clock (its performance.now()). Every press goes through the host, so the
// order is the same for everyone and the last one stands. id is one press; again: the same one, where it is by now.
//
// The host's clock, from here: a guest asks for it, and the answer that came back quickest was held up least. Half its
// round trip is the most it can be wrong by. a, b, gone: when the question left, when it got there and when the answer set
// off, each written as the message goes (send's second argument), since a message can wait its turn at either end.

import { beatToSec, secToBeat } from './music.js';

const KEEP_MS = 90000, ASK_MS = 10000, TELL_MS = 5000, STALE_MS = 20000;
const OFF_S = 0.04;   // further from the others than this, twice running, and this studio finds its place again (just after a start, once)
const SOON_MS = [700, 1400];   // a page's first sound starts before its clock has settled, so a press is told again soon after
const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;

// Where the song is `secs` after `beat` was heard, round the loop as the engine goes (engine/schedule.js)
/** @param {any} p @param {number} beat @param {number} secs @returns {number} */
export function beatAfter(p, beat, secs) {
  let s = beatToSec(p, beat) + secs;
  if (s < 0) return (s * (+p.tempo || 120)) / 60;
  const l = p.loop;
  if (l?.on && l.end > l.start && beat < l.end) {
    const a = beatToSec(p, l.start), b = beatToSec(p, l.end);
    if (s >= b) s = a + ((s - b) % (b - a));
  }
  return secToBeat(p, s);
}

/**
 * @param {{ host: boolean, peer: string, engine: any, song: () => any, busy?: () => boolean, hostPeer: () => string | null, person: (peer: string) => string | null, send: (msg: object, last?: (() => object) | null) => void, on?: (type: string) => void, now?: () => number }} o
 */
export function createLivePlay({ host, peer, engine, song, busy = () => false, hostPeer, person, send, on = (_type) => {}, now = () => performance.now() }) {
  let open = true, step = true, n = 0;
  let st = /** @type {{ id: string, on: boolean, beat: number, at: number, who: string, by: string, heard: number } | null} */ (null);   // what the session is doing
  let mine = null;       // the press that's this person's, while it's the session's: its id
  let waiting = null;    // guest: a press sent and not back in the host's order yet
  let gen = null;        // the engine's run that is in step (engine.gen), or null: it's playing for this person alone, or not at all
  let started = 0, off = 0, spread = null, told = 0, askedAt = 0, burst = 0;
  let clock = null;      // guest: whose clock the pings are of
  let pings = [];        // { rtt, shift, at }: shift takes this clock to the host's
  const post = (m, last = null) => { if (open) send({ ...m, peer }, last); };
  const shift = () => (host ? 0 : pings.length ? pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).shift : null);
  const free = () => step && !busy() && engine.rate === 1;
  const inStep = () => gen !== null && engine.playing && engine.gen === gen;

  function ask() { askedAt = now(); const to = hostPeer(); if (!host && to) post({ t: 'ping', to, a: askedAt }, () => ({ a: now() })); }
  function tell(m) {
    const by = shift();
    if (by === null) return;   // (check() tells it once the host's clock is known)
    told = now();
    const x = { id: m.id, on: m.on, beat: m.beat, at: m.at + by, ...(m.again ? { again: true } : {}), ...(m.end ? { end: true } : {}) };
    if (host) order(x, peer); else { if (!m.again) waiting = m.id; post({ t: 'go', to: hostPeer(), ...x }); }
  }
  const retell = () => tell({ id: mine, on: true, ...engine.anchor, again: true });
  // Host: a press takes its place, and everyone hears of it
  function order(m, from) {
    const by = person(from);
    if (!by || (m.again && m.id !== st?.id)) return;
    st = { id: m.id, on: m.on, beat: m.beat, at: m.at, who: from, by, heard: now() };
    post({ t: 'play', ...m, who: from, by });
    if (from !== peer) follow(m);
    if (!m.again) on('state');
  }

  // The session does something: so does this studio
  function follow(m) {
    if (m.id === waiting) { waiting = null; return; }
    if (waiting || m.id === mine) return;   // (this person pressed since: that is on its way round)
    mine = null;
    if (!free()) return;
    if (!m.on) { if (inStep() && !m.end) { gen = null; engine.stop({ live: false, followed: true }); } return; }
    if (m.again && inStep()) { settle(); return; }
    if (m.again && engine.playing) return;   // (playing on their own)
    join();
  }
  const place = (perf) => { const s = /** @type {NonNullable<typeof st>} */ (st); return beatAfter(song(), s.beat, (perf + (shift() || 0) - s.at) / 1000); };
  let joining = 0;
  function join() {
    if (!st?.on || shift() === null || !free()) return;
    const j = ++joining, id = st.id;
    started = now(); off = 0;
    Promise.resolve(engine.play(null, { follow: place })).then(() => {
      if (!open || j !== joining) return;
      // (it may have stopped while the sound was starting)
      if (!st?.on || st.id !== id) { if (inStep()) { gen = null; engine.stop({ live: false, followed: true }); } return; }
    }, () => { /* no sound here yet: the next 'again' tries */ });
  }
  // Is this studio where the others are? Seconds ahead of them (behind: below 0)
  function drift() {
    const t = now(), p = song(), l = p.loop;
    let d = beatToSec(p, engine.beatAt(t)) - beatToSec(p, place(t));
    if (l?.on && l.end > l.start) { const len = beatToSec(p, l.end) - beatToSec(p, l.start); if (Math.abs(d) > len / 2) d -= Math.sign(d) * len; }
    return d;
  }
  function settle() {
    const since = now() - started;
    if (!free() || since < 500) return;
    const d = drift();
    spread = d * 1000;
    off = Math.abs(d) > OFF_S ? off + 1 : 0;
    if (off > (since < 3000 ? 0 : 1)) join();
  }

  // (what an earlier host's clock said, and when it said the song played, mean nothing on another)
  function connected() {
    pings = []; burst = 5; waiting = null;
    if (hostPeer() !== clock) { clock = hostPeer(); st = null; }
    ask();
  }

  const offTransport = engine.on('transport', (e) => {
    if (!open) return;
    if (e.followed) { if (e.why === 'play') gen = engine.gen; return; }
    if (e.why === 'stop') {
      const was = gen !== null;
      gen = null; joining++;
      if (!was || !free() || !st) return;
      if (e.end && !mine) return;   // (the song's end comes to everyone by itself)
      mine = null;
      tell({ id: `${peer}:${++n}`, on: false, beat: e.beat, at: now(), end: !!e.end });
    } else if (e.why === 'play' || (e.why === 'seek' && e.playing)) {
      gen = null; joining++;
      if (!free()) return;
      gen = engine.gen;
      const a = engine.anchor;
      if (!a) return;
      mine = `${peer}:${++n}`; started = now();
      if (!host && shift() === null) waiting = mine;
      tell({ id: mine, on: true, ...a });
      const id = mine;
      for (const ms of SOON_MS) setTimeout(() => { if (open && mine === id && !waiting && inStep() && free()) retell(); }, ms);
    } else if (e.why === 'rate' && engine.rate !== 1) { gen = null; mine = null; }
  });

  return {
    receive(m) {
      if (!open || !['ping', 'pong', 'go', 'play'].includes(m?.t)) return false;
      if (host) {
        if (m.t === 'ping' && person(m.peer) && num(m.a, 0, 1e13)) { const b = now(); post({ t: 'pong', to: m.peer, a: m.a, b, gone: b }, () => ({ gone: now() })); }
        if (m.t === 'go' && typeof m.id === 'string' && m.id.startsWith(`${m.peer}:`) && m.id.length < 80 && num(m.beat, 0, 1e6) && num(m.at, now() - 60000, now() + 60000)) order({ id: m.id, on: m.on === true, beat: m.beat, at: m.at, ...(m.again ? { again: true } : {}), ...(m.end ? { end: true } : {}) }, m.peer);
        return true;
      }
      if (m.peer !== hostPeer() || (m.to && m.to !== peer)) return true;
      if (m.t === 'pong' && num(m.a, 0, now()) && num(m.b, 0, 1e13) && num(m.gone, m.b, 1e13)) {
        const t = now(), rtt = Math.max(0, t - m.a - (m.gone - m.b)), first = !pings.length;
        pings = [...pings.filter((p) => t - p.at < KEEP_MS), { rtt, shift: (m.b - m.a + m.gone - t) / 2, at: t }];
        if (burst-- > 0) setTimeout(ask, 200);
        if (first) { if (mine && inStep()) { waiting = null; tell({ id: mine, on: true, ...engine.anchor }); } else if (st?.on && !engine.playing && free()) join(); } else if (!mine && inStep() && st?.on && t - st.heard < TELL_MS) settle();
      }
      if (m.t === 'play' && typeof m.id === 'string' && num(m.beat, 0, 1e6) && typeof m.at === 'number' && Number.isFinite(m.at)) {
        const fresh = m.id !== st?.id;
        st = { id: m.id, on: m.on === true, beat: m.beat, at: m.at, who: String(m.who), by: String(m.by), heard: now() };
        follow(m);
        if (fresh) on('state');
      }
      return true;
    },
    connected,
    met() { if (!host && hostPeer() !== clock) connected(); if (host && st?.on) post({ t: 'play', id: st.id, on: true, beat: st.beat, at: st.at, who: st.who, by: st.by, again: true }); },
    check() {
      if (!open) return;
      const t = now();
      if (!host && t - askedAt > (pings.length ? ASK_MS : 2000)) ask();
      if (mine && !waiting && inStep() && free() && t - told > TELL_MS) retell();
      // (whoever pressed has gone, or is on their own now: the host says where it is, while it's still playing there)
      else if (host && st?.on && t - st.heard > STALE_MS) { if (inStep()) { mine = st.id; retell(); } else { st = null; on('state'); } }
    },
    get on() { return step; },
    set on(v) {
      if (step === !!v) return;
      step = !!v;
      if (!step) { gen = null; mine = null; joining++; } else if (st?.on && !engine.playing && free()) join();
      on('state');
    },
    get now() { return st ? { who: st.who, by: st.by, on: st.on } : null; },
    get spread() { return spread; },
    get round() { return host ? 0 : pings.length ? Math.min(...pings.map((p) => p.rtt)) : null; },
    stop() { open = false; offTransport?.(); },
  };
}
