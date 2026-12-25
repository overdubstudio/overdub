// Claude on Overdub credits and songs in the account, the studio's side (agent/cloud.js, cloud-panel.js, the 'cloud'
// provider in claude.js, ui/songs.js, ui/account.js), end to end in a page against a fake of the service in this file
// (node:http): the public repo never depends on the private one, and nothing here leaves localhost.
// One browser, five loads of the studio and a second tab. In order: off until cloud.api names a service, and a config
// that never comes doesn't hold up boot; signing in with Google (the popup, the done page's message, a message from
// anywhere else, the poll); the price before any ask; one ask streaming end to end, its busy answers tried again
// without charging or applying twice; credits back on undo; Stop, a stale ask, out of credits, buying, paused; sign out
// and what's left in the browser and the console; the account key and Plus while the agent is paused; Save to cloud,
// the save as you work, lost answers, a newer save made elsewhere (both ways out, Undo, a copy put aside), two tabs
// (the second at a phone's size), missing recordings, earlier saves, delete; back from a checkout (late, paid,
// cancelled); a Claude of your own first; deleting the account.
// What is pure is in test/unit: cloud-open-rules (kinds of ask, free moves, the bundle's canonical form, reading the
// config, safe URLs), signin-popup (origins, the 5 s poll), cloud-songs (the saver and its 5 s, links, bases),
// checkout-return (the address bar).
//
//   node tools/cloud-test.js
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { tally } from './pw.js';
import { oneStudio, ready, frames, pageErrors } from './one-studio.js';
import { bundleFrom } from './agent-bundle.js';

const t = tally('cloud');
// a step that never comes is a failure with a name and a count, like any other
process.on('uncaughtException', (e) => { t.ok(false, 'threw: ' + ((e && e.stack) || e)); t.done(); process.exit(1); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(25); } };

/* ------------------------------------------------------------------ the fake service */
// Made-up numbers throughout: the real rate card, plans and packs are the service's, never this repo's.
const RATE = [
  { kind: 'quick_change', label: 'A quick change', credits: 2 },
  { kind: 'question', label: 'A question', credits: 2 },
  { kind: 'new_part', label: 'A new part', credits: 7 },
  { kind: 'new_instrument', label: 'A new instrument or effect', credits: 11 },
];
const ev = (type, o = {}) => ({ type, ...o });
const reply = (text, { stop = 'end_turn' } = {}) => [
  ev('message_start', { message: { id: 'm', model: 'standard', usage: { input_tokens: 3 } } }),
  ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
  ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
  ev('content_block_stop', { index: 0 }),
  ev('message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: 5 } }),
  ev('message_stop'),
];
const toolCall = (text, id, name, input) => [
  ev('message_start', { message: { id: 'm', model: 'standard', usage: { input_tokens: 3 } } }),
  ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
  ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
  ev('content_block_stop', { index: 0 }),
  ev('content_block_start', { index: 1, content_block: { type: 'tool_use', id, name, input: {} } }),
  ev('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }),
  ev('content_block_stop', { index: 1 }),
  ev('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9 } }),
  ev('message_stop'),
];

function fakeCloud() {
  const users = new Map();        // email -> { email, balance, trial }
  const sessions = new Map();     // token -> email
  const issued = [];              // every token it ever gave out
  const seen = new Set();         // the studio origins that asked it something: where the done page posts
  let next = 'jess@example.com';  // who the next Google sign-in is
  let popup = { message: true, close: true };   // what the sign-in page does: post overdub:signed-in, close itself
  const actions = new Map();
  const log = [];                 // every request: { method, path, body, headers }
  const script = [];              // what the next calls answer: SSE events, { status, error }, or { hang: true }
  const studio = /^http:\/\/localhost:\d+$/;   // the studio origins it answers (a local studio on any port)
  let paused = false;
  let hosted = true;              // GET /v1/config hosted.enabled: the service's kill switch
  // songs (the service's songs module): off unless a check turns it on, as the service is off without SONGS_BUCKET
  let songsOn = false;
  const SONGS = { maxBytes: 8_000_000, maxSongs: 200 };
  const songs = new Map();        // email -> Map(songId -> { row, docs: Map(rev -> doc), keep: [rev] })
  const songsOf = (email) => { if (!songs.has(email)) songs.set(email, new Map()); return songs.get(email); };
  const KEEP = 10;
  let songSeq = 0;
  // the row the service keeps beside each song: title, rev, when, size, tracks, the assets it names; never the song
  const songRow = (songId, doc, rev, createdAt, savedAt = Date.now()) => {
    const assets = new Set();
    for (const t of doc.tracks || []) for (const c of t.clips || []) if (typeof c.asset === 'string') assets.add(c.asset);
    for (const k of Object.keys(doc.assets || {})) assets.add(k);
    if (typeof doc.reference?.asset === 'string') assets.add(doc.reference.asset);
    return { songId, title: String(doc.title || 'Untitled').slice(0, 120), rev, savedAt, createdAt, bytes: Buffer.byteLength(JSON.stringify(doc)), tracks: doc.tracks.length, assets: [...assets], pid: typeof doc.id === 'string' ? doc.id : null };
  };
  // createId, saveId: optional nonces that make a write safe to send again (8 to 64 of [A-Za-z0-9_-])
  const nonceOk = (x) => x === undefined || (typeof x === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(x));
  const validDoc = (d) => !!d && typeof d === 'object' && !Array.isArray(d) && (d.format === 'overdub/0' || /^earworm\//.test(String(d.format || ''))) && Array.isArray(d.tracks);
  function putSong(email, songId, doc, createdAt) {
    const all = songsOf(email), had = all.get(songId);
    const rev = had ? had.row.rev + 1 : 1;
    const s = had || { docs: new Map(), keep: [] };
    s.docs.set(rev, JSON.parse(JSON.stringify(doc)));
    s.keep.push(rev);
    while (s.keep.length > KEEP) s.docs.delete(s.keep.shift());
    s.row = songRow(songId, doc, rev, createdAt ?? had?.row.createdAt ?? Date.now());
    all.set(songId, s);
    return s.row;
  }
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));
  const userOf = (req) => { const e = sessions.get(cookies(req)['od.session_token']); return e ? users.get(e) : null; };
  const PLANS = { plus_x: 'Overdub Plus, monthly', plus_y: 'Overdub Plus, yearly' };   // the config's plans, by sku
  const balance = (u) => ({ total: u.balance, monthly: 0, trial: 0, packs: u.balance, other: 0, held: 0, debt: 0, nextExpiry: null });
  const me = (u) => ({ user: { id: 'usr_' + u.email.length, email: u.email, createdAt: 1 }, balance: balance(u), asksHint: Math.round(u.balance / 3.5),
    plan: u.plan ? { plan: u.plan, label: PLANS[u.plan], status: 'active', renewsAt: Date.now() + 30 * 864e5, endsAt: null, monthlyCredits: 123, nextGrantAt: null } : null, trial: { eligible: !!u.trialEligible, claimed: false },
    creditBack: { budget: 9, left: 9, periodEnd: 1 }, limits: { dailyCreditsLeft: 99 }, notice: u.notice || null,
    ...(songsOn ? { songs: { canSave: !!u.plus, count: songsOf(u.email).size, max: SONGS.maxSongs } } : {}) });
  let lose = 0, late = 0;
  const send = (res, status, body, headers = {}) => {
    const lost = lose > 0 && /^\/v1\/songs/.test(res.req.url) && res.req.method === 'POST';
    if (lost) lose--;
    res.writeHead(lost ? 502 : status, { 'content-type': 'application/json', ...headers });
    res.end(lost ? JSON.stringify({ error: { code: 'bad_gateway', message: 'The service didn’t answer.' } }) : body === undefined ? '' : JSON.stringify(body));
  };
  const err = (res, status, code, message, details = {}) => send(res, status, { error: { code, message, ...details } });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let raw = '';
    for await (const c of req) raw += c;
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
    log.push({ method: req.method, path: url.pathname, query: url.search, body, headers: req.headers });
    const origin = req.headers.origin;
    const allowed = !!origin && studio.test(origin);
    if (allowed) {
      seen.add(origin);
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-credentials', 'true');
      res.setHeader('access-control-expose-headers', 'retry-after');
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, allowed ? { 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'content-type, idempotency-key' } : {}); return res.end(); }
    if (req.method !== 'GET' && !allowed && !url.pathname.startsWith('/dev/')) return err(res, 403, 'forbidden_origin', 'That came from a page Overdub doesn’t know.');
    const p = url.pathname;
    if (p === '/v1/config') return send(res, 200, { ...(songsOn ? { songs: { enabled: true, ...SONGS } } : {}), rateCard: RATE, moreTime: { multiplier: 2, kinds: [] }, plans: [{ sku: 'plus_x', label: 'Overdub Plus, monthly', usd: 1.23, interval: 'month', monthlyCredits: 123 }, { sku: 'plus_y', label: 'Overdub Plus, yearly', usd: 12.3, interval: 'year', monthlyCredits: 123 }], packs: [{ sku: 'pack_x', label: '40 credits', usd: 0.45, credits: 40 }], trial: { credits: 6 }, signIn: { provider: 'google', start: '/v1/auth/google' }, promptVersions: [], hosted: { enabled: hosted } });
    const signIn = (email) => { const tok = randomUUID(); if (!users.has(email)) users.set(email, { email, balance: 30 }); sessions.set(tok, email); issued.push(tok); return `od.session_token=${tok}; HttpOnly; SameSite=Lax; Path=/`; };
    // Google, the whole round trip in one page: the real service goes to Google, back to its callback, and ends on
    // /v1/auth/done, which sets the cookie, posts overdub:signed-in to the opener at each studio origin and closes
    if (p === '/v1/auth/google') {
      if (url.searchParams.getAll('return').join() !== 'studio') { res.writeHead(400); return res.end('bad return'); }
      const script = [popup.message ? `if (window.opener) for (const o of ${JSON.stringify([...seen])}) window.opener.postMessage({ type: 'overdub:signed-in' }, o);` : '', popup.close ? 'window.close();' : ''].join('\n');
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': signIn(next) });
      return res.end(`<!doctype html><title>You’re signed in</title><p>You’re signed in. You can close this window.</p><script>${script}</script>`);
    }
    // a page on another origin that tells whoever opened it "signed in": the studio must not believe it
    if (p === '/dev/post') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><script>window.opener && window.opener.postMessage({ type: 'overdub:signed-in' }, '*');</script>`); }
    if (p === '/dev/checkout') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<p>Fake checkout</p>'); }
    const u = userOf(req);
    if (!u) return err(res, 401, 'not_signed_in', 'Sign in to use Claude on Overdub credits.');
    if (p === '/v1/me' && req.method === 'GET') return send(res, 200, me(u));
    if (p === '/v1/me' && req.method === 'DELETE') { sessions.delete(cookies(req)['od.session_token']); users.delete(u.email); songs.delete(u.email); return send(res, 204); }
    // songs: the contract's API (GET, POST and DELETE; the row without keep; 409 with the newer row)
    const sm = /^\/v1\/songs(?:\/([^/]+))?(\/revs)?$/.exec(p);
    if (sm && !songsOn) return err(res, 404, 'not_found', 'That isn’t here.');
    if (sm) {
      const all = songsOf(u.email), id = sm[1] ? decodeURIComponent(sm[1]) : null, s = id ? all.get(id) : null;
      if (!id && req.method === 'GET') return send(res, 200, { songs: [...all.values()].map((x) => x.row).sort((a, b) => b.savedAt - a.savedAt), canSave: !!u.plus, max: SONGS.maxSongs });
      if (!id && req.method === 'POST') {
        if (!u.plus) return err(res, 403, 'songs_need_plus', 'Cloud saves come with Plus.');
        if (!validDoc(body?.doc)) return err(res, 400, 'validation_failed', 'That isn’t a song.', { field: 'doc' });
        if (Buffer.byteLength(JSON.stringify(body.doc)) > SONGS.maxBytes) return err(res, 413, 'song_too_large', 'That song is too big to save.');
        if (!nonceOk(body.createId)) return err(res, 400, 'validation_failed', 'The studio sent something the service can’t take.', { field: 'createId' });
        // the same create again (a retry after the answer was lost): the song it made, not a second one
        const made = body.createId && [...all.values()].find((x) => x.createId === body.createId);
        if (made) return send(res, 200, { song: made.row });
        if (all.size >= SONGS.maxSongs) return err(res, 403, 'song_limit', 'Your account holds 200 songs.');
        const row = putSong(u.email, 'sng_' + String(++songSeq).padStart(6, '0'), body.doc);
        if (body.createId) all.get(row.songId).createId = body.createId;
        return send(res, 201, { song: row });
      }
      if (!s) return err(res, 404, 'song_not_found', 'That song isn’t in your account.');
      if (sm[2] && req.method === 'GET') return send(res, 200, { revs: s.keep.map((rev) => ({ rev, savedAt: s.row.savedAt - (s.row.rev - rev) * 60000, bytes: Buffer.byteLength(JSON.stringify(s.docs.get(rev))) })) });
      if (req.method === 'GET') {
        const rev = url.searchParams.has('rev') ? Number(url.searchParams.get('rev')) : s.row.rev;
        if (!s.docs.has(rev)) return err(res, 404, 'song_not_found', 'That save isn’t kept any more.');
        return send(res, 200, { song: s.row, doc: s.docs.get(rev) });
      }
      if (req.method === 'POST') {
        if (!u.plus) return err(res, 403, 'songs_need_plus', 'Cloud saves come with Plus.');
        if (!validDoc(body?.doc)) return err(res, 400, 'validation_failed', 'That isn’t a song.', { field: 'doc' });
        if (!nonceOk(body.saveId)) return err(res, 400, 'validation_failed', 'The studio sent something the service can’t take.', { field: 'saveId' });
        if (body.baseRev !== s.row.rev) {
          // the same save again (its answer was lost): the row it made, and nothing written
          if (body.saveId && s.lastSaveId === body.saveId) return send(res, 200, { song: s.row });
          return err(res, 409, 'song_conflict', 'There’s a newer save of this song.', { current: s.row });
        }
        const row = putSong(u.email, id, body.doc);
        s.lastSaveId = body.saveId || null;
        return send(res, 200, { song: row });
      }
      if (req.method === 'DELETE') { all.delete(id); return send(res, 200, { deleted: true }); }
    }
    if (p === '/v1/me/activity') return send(res, 200, { items: [...actions.values()].filter((a) => a.email === u.email && a.charged).map((a) => ({ at: a.at, kind: 'spend', credits: -a.credits, label: RATE.find((r) => r.kind === a.kind).label, actionId: a.id })) });
    if (p === '/v1/auth/logout') { sessions.delete(cookies(req)['od.session_token']); return send(res, 204, undefined, { 'set-cookie': 'od.session_token=; Max-Age=0; Path=/' }); }
    if (p === '/v1/trial/claim') { u.balance += 6; u.trialEligible = false; return send(res, 200, me(u)); }
    // (a checkout remembers what it's for: the sync after it starts that plan, or grants that pack)
    if (p === '/v1/billing/checkout') { u.checkout = body?.sku; return send(res, 200, { url: `http://localhost:${server.address().port}/dev/checkout`, checkoutRef: 'chk_1' }); }
    // chk_late: a checkout the provider hasn't marked paid the first time it's asked (nothing granted, and it says so)
    if (p === '/v1/billing/sync') { if (body?.checkoutRef === 'chk_late' && !late++) return send(res, 200, { ...me(u), checkoutPaid: false }); if (PLANS[u.checkout]) { u.plan = u.checkout; u.plus = true; } else u.balance += 40; u.checkout = null; return send(res, 200, { ...me(u), checkoutPaid: true }); }
    if (p === '/v1/agent/actions' && req.method === 'POST') {
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(req.headers['idempotency-key'] || '')) return err(res, 400, 'validation_failed', 'The studio sent something the agent can’t take. Reload and try again.', { field: 'idempotency-key' });
      if (paused) return err(res, 503, 'hosted_paused', 'Claude on Overdub credits is paused right now. Your own Claude, Claude Code and the demo still work.');
      const openOne = [...actions.values()].find((a) => a.email === u.email && a.status === 'open');
      if (openOne) return err(res, 409, 'action_in_flight', 'The agent is still working on your last ask.', { actionId: openOne.id });
      const row = RATE.find((r) => r.kind === body?.kind);
      if (!row) return err(res, 400, 'validation_failed', 'The studio sent something the agent can’t take. Reload and try again.', { field: 'kind' });
      if (u.balance < row.credits) return err(res, 402, 'insufficient_credits', 'You’re out of credits for this one.', { needed: row.credits, balance: u.balance });
      u.balance -= row.credits;
      const a = { id: 'act_' + randomUUID().slice(0, 8), email: u.email, kind: row.kind, credits: row.credits, status: 'open', calls: [], delivered: 0, at: Date.now(), promptVersion: body.promptVersion };
      actions.set(a.id, a);
      return send(res, 201, { actionId: a.id, kind: a.kind, credits: a.credits, tier: 'standard', maxCalls: 12, balance: balance(u) });
    }
    const m = /^\/v1\/agent\/actions\/([^/]+)\/(calls|wait|finish|credit-back)$/.exec(p);
    const a = m && actions.get(m[1]);
    if (m && (!a || a.email !== u.email)) return err(res, 404, 'action_not_found', 'That ask isn’t here any more.');
    if (m && m[2] === 'calls') {
      if (a.status !== 'open') return err(res, 409, 'action_closed', 'That ask is already finished.');
      a.calls.push(body);
      const next = script.shift() || reply('Done.');
      if (next.status) { res.writeHead(next.status, { 'content-type': 'application/json', ...(next.retryAfter != null ? { 'retry-after': String(next.retryAfter) } : {}) }); return res.end(JSON.stringify({ error: next.error })); }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      if (next.hang) { res.write(`event: message_start\ndata: ${JSON.stringify(ev('message_start', { message: { usage: {} } }))}\n\n`); a.delivered++; req.on('close', () => {}); return; }
      for (const e of next) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      a.delivered++;
      res.write(`event: overdub\ndata: ${JSON.stringify({ type: 'overdub', callsUsed: a.calls.length, callsLeft: 12 - a.calls.length, lastCall: false })}\n\n`);
      return res.end();
    }
    if (m && m[2] === 'wait') return send(res, 200, { ok: true });
    if (m && m[2] === 'finish') {
      if (a.settlement) return send(res, 200, a.settlement);
      a.status = body?.outcome === 'stopped' ? 'stopped' : body?.outcome === 'error' ? 'error' : 'done';
      a.finish = body;
      const charge = a.delivered > 0 && body?.outcome !== 'error';
      if (!charge) u.balance += a.credits;
      a.charged = charge;
      a.settlement = { charged: charge ? a.credits : 0, released: charge ? 0 : a.credits, reason: charge ? 'delivered' : 'nothing_delivered', balance: balance(u), creditBackUntil: charge ? Date.now() + 120000 : null };
      return send(res, 200, a.settlement);
    }
    if (m && m[2] === 'credit-back') {
      if (!a.charged) return err(res, 409, 'not_charged', 'That ask wasn’t charged.');
      if (a.back) return err(res, 409, 'already_credited_back', 'Those credits are back already.');
      a.back = body?.reason; u.balance += a.credits;
      return send(res, 200, { creditedBack: a.credits, creditBackLeft: 9 - a.credits, balance: balance(u) });
    }
    return err(res, 404, 'not_found', 'That isn’t here.');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const origin = `http://localhost:${server.address().port}`;
    resolve({
      origin, log, script, users, actions,
      tokens: () => issued,
      pause(on) { paused = on; },
      hosted(on) { hosted = on; },
      songs(on) { songsOn = on; },
      // a plan on that account (a sku from the config's plans), or none
      plan(email, sku) { users.get(email).plan = sku || null; },
      plus(email, on) { if (!users.has(email)) users.set(email, { email, balance: 30 }); users.get(email).plus = on; },
      songsOf: (email) => [...songsOf(email).values()],
      seedSong: (email, doc, savedAt = Date.now()) => { const r = putSong(email, 'sng_' + String(++songSeq).padStart(6, '0'), doc); r.savedAt = savedAt; return r; },
      // another browser saves the song: its rev moves on, so this page's next save is a conflict
      saveElsewhere(email, songId, patch) { const s = songsOf(email).get(songId); const r = putSong(email, songId, { ...s.docs.get(s.row.rev), ...patch }); s.lastSaveId = null; return r; },
      // the next n song writes land, and their answers are lost on the way back (a gateway's 502: a dropped connection
      // would do, but Chromium quietly sends a POST again on a dropped keep-alive socket, so the check couldn't say who)
      loseAnswers(n) { lose = n; },
      next(email) { next = email; },
      popup(o) { popup = { message: true, close: true, ...o }; },
      user(email) { return users.get(email); },
      grant(email, n) { if (!users.has(email)) users.set(email, { email, balance: 0 }); users.get(email).balance = n; },
      reqs(path) { return log.filter((r) => r.path === path || (path instanceof RegExp && path.test(r.path))); },
      close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
    });
  }));
}

/* ------------------------------------------------------------------ the studio, pointed at it */
// Runs in every page before its own scripts. __ms shortens one named wait at a time (a retry's 1200 ms, the poll's
// 5000), only where the wait itself is held in test/unit; __alone keeps focus from asking /v1/me, so a sign-in is by the
// message or by the poll and nothing else. __config stands in for the network under site-config.json.
const inPage = () => {
  try { localStorage.setItem('overdub:welcomed', '1'); } catch { /* a page with no storage */ }
  const real = window.setTimeout.bind(window);
  window.__ms = {};
  window.setTimeout = (f, ms, ...a) => real(f, window.__ms[ms] ?? ms, ...a);
  window.addEventListener('focus', (e) => { if (window.__alone) e.stopImmediatePropagation(); });
};
const ISSUED = [];   // what must never show up in the browser's storage or console: addresses, session cookies
const said = [];     // every console line of every studio page
const listen = (page) => page.on('console', (m) => said.push(m.text()));
const cfg = (on) => { if (on) process.env.OVERDUB_CLOUD_ORIGIN = fake.origin; else delete process.env.OVERDUB_CLOUD_ORIGIN; };

const fake = await fakeCloud();
delete process.env.OVERDUB_ANTHROPIC_KEY;
const S = await oneStudio();
const posts = (p) => fake.reqs(p).filter((r) => r.method === 'POST');
const actionsOpened = () => posts('/v1/agent/actions').length;
const lastAction = () => [...fake.actions.values()].pop();
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent || '', sel);
const cloudState = (page, state) => page.waitForFunction((s) => window.overdub.agent.cloud?.state === s, state, { timeout: 8000 });

/* ------------------------------------------------------------------ 1. off until the config names a service */
// The config never answers inside boot's 4 s (that one wait shortened): the studio starts without it. Then it comes,
// naming the service under every key but cloud.api.
{
  const { page, errors, close } = await S.fresh('', { init: [([origin]) => {
    localStorage.setItem('overdub:welcomed', '1');
    const real = window.setTimeout.bind(window), f = window.fetch.bind(window);
    window.setTimeout = (fn, ms, ...a) => { if (ms === 4000) window.__capped = true; return real(fn, ms === 4000 ? 50 : ms, ...a); };
    window.__reads = 0;
    const late = new Promise((r) => { window.__answer = r; });
    window.fetch = (u, o) => {
      if (!/\/site-config\.json$/.test(String(u?.url || u))) return f(u, o);
      window.__reads++;
      return late.then(() => new Response(JSON.stringify({ api: origin, cloud: { origin, url: origin }, other: { api: origin }, songs: { api: origin } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    };
  }, [fake.origin]] });
  const early = await page.evaluate(() => ({ capped: window.__capped, cfg: window.overdub.siteConfig, remote: !!window.overdub.remote }));
  t.ok(early.capped && early.cfg === null && early.remote, `a site-config.json that never answers: past the 4 s cap the studio is ready without it, Connect there all the same (${JSON.stringify(early)})`);
  const out = await page.evaluate(async () => {
    window.__answer();
    const cfg = await (await import('/app/src/site-config.js')).loadSiteConfig();
    const e = window.overdub;
    e.ui.setOpen('right', true); e.ui.show('agent'); document.querySelector('.ag-hbtns .ag-hbtn:last-child')?.click();
    e.exporter.openMenu();
    return { raw: !!cfg.raw?.other, reads: window.__reads };
  });
  await frames(page, 4);
  const off = await page.evaluate(() => ({ cloud: window.overdub.agent.cloud, settings: !!document.querySelector('.ag-keycard'), row: !!document.querySelector('.ag-kc-cloud'), key: !!document.querySelector('.ac-btn')?.getClientRects().length, menu: [...document.querySelectorAll('.sm .sm-i')].map((b) => b.textContent) }));
  t.ok(out.raw && out.reads === 1 && !off.cloud && off.settings && !off.row && !off.key && off.menu.length > 2 && !off.menu.some((x) => /cloud|My songs/.test(x)) && fake.log.length === 0,
    `a config that names a service anywhere but cloud.api: one read of it, no account, no row in settings, no Sign in, no cloud in the Song menu, and ${fake.log.length} requests to the service`);
  t.ok(!pageErrors(errors).length, `no page errors (off)${pageErrors(errors).slice(0, 3).join(' | ')}`);
  await close();
}

/* ------------------------------------------------------------------ 2. signing in: the popup, the message */
cfg(true);
const M = await S.fresh('', { init: inPage });
const { page, context, errors } = M;
listen(page);
const dialogs = [];
page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
await S.reset(page);
await page.waitForFunction(() => !!window.overdub.agent.cloud?.config && window.overdub.agent.cloud.checked, null, { timeout: 10000 });
const alone = (on, p = page) => p.evaluate((v) => { window.__alone = v; }, on);
const ms = (o, p = page) => p.evaluate((v) => { window.__ms = v; }, o);
{
  ISSUED.push('jess@example.com');
  const row = await page.evaluate(() => { const e = window.overdub; e.ui.setOpen('right', true); e.ui.show('agent'); document.querySelector('.ag-hbtns .ag-hbtn:last-child')?.click(); return { text: document.querySelector('.ag-kc-cloud')?.textContent || '', provider: e.agent.provider }; });
  await page.click('.ag-kc-cloud .btn:not(.btn-txt)');
  await page.waitForSelector('.ag-cl-signin', { timeout: 5000 });
  const s1 = await page.evaluate(() => ({ text: document.querySelector('.ag-cl-signin').textContent, provider: window.overdub.agent.provider, fields: document.querySelectorAll('.ag-cl-signin input, .ag-cl-signin iframe').length }));
  t.ok(/No set-up, uses credits/.test(row.text) && row.provider !== 'cloud' && s1.provider === 'cloud' && /Continue with Google/.test(s1.text) && s1.fields === 0,
    'cloud.api named: settings offer Claude on Overdub credits, not on until chosen; chosen signed out, one Continue with Google, no field and no frame');

  // a blocked popup is said; then the real one, its done page saying nothing yet and the tab's poll paused (hidden)
  await page.evaluate(() => { window.__open = window.open; window.open = () => null; });
  await page.click('.ag-cl-signin .ag-cl-google');
  const blocked = await until(() => text(page, '.ag-cl-signin .ag-cl-err'), 3000);
  t.ok(/didn’t open\. Allow pop-ups/.test(blocked), `a blocked popup: the sheet says so ("${blocked}")`);
  await page.evaluate(() => {
    window.__opened = []; window.__heard = 0;
    window.open = function (...a) { window.__opened.push(a); return window.__open.apply(window, a); };
    window.addEventListener('message', (e) => { if (e.data?.type === 'overdub:signed-in') window.__heard++; });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    window.__alone = true;
  });
  fake.next('jess@example.com');
  fake.popup({ message: false, close: false });
  const me0 = fake.reqs('/v1/me').length;
  const [pop] = await Promise.all([context.waitForEvent('page'), page.click('.ag-cl-signin .ag-cl-google')]);
  await pop.waitForLoadState('load');
  const opened = await page.evaluate(() => window.__opened);
  t.ok(opened.length === 1 && opened[0][0] === `${fake.origin}/v1/auth/google?return=studio` && /^popup,/.test(opened[0][2]) && pop.url() === opened[0][0], `Continue with Google opens a popup to <service>/v1/auth/google?return=studio (${JSON.stringify(opened[0]?.slice(1))})`);
  // the cookie is set by now, so anything that asked /v1/me would sign the tab in: a message from the studio's own
  // origin and one from a page on another both arrive, and neither asks
  await page.evaluate((o) => { window.postMessage({ type: 'overdub:signed-in' }, '*'); window.__open.call(window, o + '/dev/post', 'other'); }, fake.origin.replace('localhost', '127.0.0.1'));
  const heard = await until(() => page.evaluate(() => window.__heard >= 2), 8000);
  await frames(page, 4);
  const waiting = await page.evaluate(() => ({ state: window.overdub.agent.cloud.state, live: document.querySelector('.ag-cl-signin [aria-live="polite"]')?.textContent || '' }));
  t.ok(heard && waiting.state === 'waiting' && /Waiting for Google/.test(waiting.live) && fake.reqs('/v1/me').length === me0, `"signed in" from any origin but the service's is ignored: two such messages came, still ${waiting.state}, no /v1/me asked`);
  await pop.evaluate((o) => window.opener.postMessage({ type: 'overdub:signed-in' }, o), new URL(page.url()).origin);
  const byMessage = await until(() => page.evaluate(() => window.overdub.agent.cloud.state === 'signed-in'), 3000);
  const popClosed = await until(() => pop.isClosed(), 3000);
  await until(async () => /30 left/.test(await text(page, '.ag-who')), 3000);
  t.ok(byMessage && popClosed && fake.reqs('/v1/me').length === me0 + 1 && /on credits, 30 left/.test(await text(page, '.ag-who')), `the service's own message, and it alone: one /v1/me, signed in, the popup closed, the balance in the head ("${await text(page, '.ag-who')}")`);
  for (const p of context.pages()) if (p !== page) await p.close().catch(() => {});
  await page.evaluate(() => { delete document.visibilityState; window.open = window.__open; window.__alone = false; });
}

/* ------------------------------------------------------------------ 3. the price first, then one ask end to end */
// the ask typed and sent; back when the agent has finished with it
const ask = async (words) => {
  await page.fill('.ag-input', words);
  const n = await page.evaluate(() => { const w = window; if (!w.__offs) { w.__idle = 0; w.__offs = w.overdub.agent.on('busy', (b) => { if (!b) w.__idle++; }); } return w.__idle; });
  await page.press('.ag-input', 'Enter');
  return n;
};
const idle = (n) => page.waitForFunction((k) => window.__idle > k && !window.overdub.agent.busy, n, { timeout: 15000 });
const asked = async (words) => idle(await ask(words));
const balance = () => page.evaluate(() => window.overdub.agent.cloud.me?.balance?.total);
const jess = () => fake.user('jess@example.com').balance;
{
  const direct = await page.evaluate(async () => { const e = window.overdub, r = await e.agent.send('Add a bassline'); return { r, box: document.querySelector('.ag-input').value, chip: document.querySelector('.ag-price')?.textContent }; });
  await page.fill('.ag-input', '');
  await page.evaluate(() => window.overdub.ui.emit('agent:compose', { text: 'Play a take over my part.', send: true }));
  await until(async () => /credits?/.test(await text(page, '.ag-price:not([hidden])')), 3000);
  const tour = await page.evaluate(() => ({ box: document.querySelector('.ag-input').value, chip: document.querySelector('.ag-price:not([hidden])')?.textContent || '' }));
  await page.fill('.ag-input', '');
  await page.evaluate(() => document.querySelector('.ag-sugs .ag-sug:not([data-x])')?.click());
  await frames(page, 4);
  const sug = await page.evaluate(() => ({ box: document.querySelector('.ag-input').value, chip: document.querySelector('.ag-price:not([hidden])')?.textContent || '' }));
  t.ok(direct.r === false && direct.box === 'Add a bassline' && /A new part.· 7 credits/.test(direct.chip) && tour.box === 'Play a take over my part.' && /credits?/.test(tour.chip) && (!sug.box || /credits?|free/.test(sug.chip)) && actionsOpened() === 0,
    `a direct send, the tour's ask and a suggestion land in the box with their price, and nothing opens ("${direct.chip}"; "${tour.chip}"; "${sug.box}": "${sug.chip}")`);
  const chips = [];
  for (const w of ['Build me a fuzz pedal', 'What is the bass doing?', 'Write a counter-melody']) { await page.fill('.ag-input', w); chips.push(await text(page, '.ag-price')); }
  await page.click('.ag-price');
  const menu = await page.evaluate(() => [...document.querySelectorAll('.ag-price-k')].map((b) => b.textContent));
  await page.click('.ag-price-k[data-kind="quick_change"]');
  chips.push(await text(page, '.ag-price'));
  t.ok(['A new instrument or effect.· 11 credits', 'A question.· 2 credits', 'A new part.· 7 credits', 'A quick change.· 2 credits'].every((x, i) => new RegExp(x).test(chips[i])) && menu.length === 4,
    `the price follows what's typed, from the service's rate card; ▾ lists the four kinds and picking one changes it (${chips.join(' / ')})`);

  // a free move: run here, signed you, never sent
  await page.evaluate(() => { const e = window.overdub; e.ui.select({ track: e.store.get().tracks.find((x) => x.instrument && x.kind !== 'audio').id }); window.__h0 = e.store.history.length; });
  const reqs0 = fake.log.length;
  await page.fill('.ag-input', 'brighter');
  const free = await text(page, '.ag-price');
  await page.press('.ag-input', 'Enter');
  await page.waitForFunction(() => /free \(no credits\)|didn’t go in|readings/.test([...document.querySelectorAll('.ag-note')].pop()?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const fm = await page.evaluate(() => ({ by: window.overdub.store.history.slice(window.__h0).map((x) => x.by), note: [...document.querySelectorAll('.ag-note')].pop()?.textContent || '' }));
  t.ok(/A quick move.· free/.test(free) && fm.by.length && fm.by.every((b) => b === 'you') && /free \(no credits\)/.test(fm.note) && fake.log.length === reqs0, `"brighter" on a selected track is a free move: the chip says so, it runs here signed you, and the service hears nothing ("${fm.note}")`);

  // one ask: a tool call that runs here, then two busy answers to the same call, then the end
  const busy = () => ({ status: 503, retryAfter: 0, error: { code: 'upstream_busy', message: 'Claude is busy. Trying again shortly.', retryAfter: 0 } });
  fake.script.push(toolCall('Adding a bass. ', 'toolu_1', 'apply_ops', { label: 'walking bass', reason: 'you asked', ops: [{ type: 'track.add', ref: 'b', track: { name: 'Cloud Bass', instrument: { device: 'core.bass' } } }, { type: 'clip.add', track: '$b', clip: { start: 0, length: 4, notes: 'A1@0:1 C2@1:1 E2@2:1 G2@3:1' } }] }),
    busy(), busy(), reply('Take 1 is in: a walking bass under your keys. Keep it?'));
  await page.evaluate(() => { window.__ms = { 1200: 10, 2400: 10 }; window.__waits = []; window.overdub.agent.on('error', (e) => { if (e.retrying) window.__waits.push(e.in); }); });
  await asked('Add a walking bassline');
  const a = lastAction(), open1 = posts('/v1/agent/actions').pop();
  const done = await page.evaluate(() => {
    const e = window.overdub, trs = e.store.get().tracks.filter((x) => x.name === 'Cloud Bass');
    return { n: trs.length, clips: trs[0]?.clips.length, by: [trs[0]?.by, trs[0]?.clips[0]?.by, ...new Set(trs[0]?.clips[0]?.notes.map((x) => x.by))], hist: e.store.history.filter((x) => x.label === 'walking bass').map((x) => x.by), speaker: [...document.querySelectorAll('.ag-msg.ag-agent')].pop()?.dataset.by, waits: window.__waits, feed: document.querySelector('.ag-feed').textContent };
  });
  t.ok(actionsOpened() === 1 && open1.body.kind === 'new_part' && open1.body.moreTime === false && /^sha256:[0-9a-f]{16}$/.test(open1.body.promptVersion) && /^[A-Za-z0-9-]{8,}$/.test(open1.headers['idempotency-key'] || '') && open1.headers.cookie,
    `Send opens one ask: its kind, the prompt version, an Idempotency-Key, the session cookie (${open1.body.kind}, ${open1.body.promptVersion})`);
  const [first, second, ...again] = a.calls;
  t.ok(Object.keys(first).join() === 'messages' && first.messages.length === 1 && first.messages[0].role === 'user' && first.messages[0].content.every((b) => b.type === 'text') && /Add a walking bassline/.test(first.messages[0].content[0].text)
    && Object.keys(second).join() === 'toolResults' && second.toolResults.length === 1 && second.toolResults[0].tool_use_id === 'toolu_1' && second.toolResults[0].type === 'tool_result',
  'the first call sends the opening message only (no system prompt, tools or model); the next, only the results of the tool calls asked');
  t.ok(/walking bass under your keys/.test(done.feed) && done.n === 1 && done.clips === 1 && done.by.join() === 'claude,claude,claude' && done.hist.join() === 'claude' && done.speaker === 'claude', `it streams into the log and its work goes in once, signed Claude: the track, the clip, the notes, History (${JSON.stringify({ tracks: done.n, by: done.by, hist: done.hist })})`);
  t.ok(again.length === 2 && again.every((c) => JSON.stringify(c) === JSON.stringify(second)) && done.waits.join() === '1200,2400' && a.finish?.outcome === 'done' && a.finish.cardPending === false && jess() === 23 && (await balance()) === 23,
    `503 busy twice: the same call again after 1.2 then 2.4 s, inside the same ask, charged once (${a.calls.length} calls, balance 30 -> ${jess()})`);
  // undo everything it did, inside the window: the credits come back, once
  await page.evaluate(() => { const e = window.overdub; while (e.store.history.some((x) => x.label === 'walking bass')) e.store.undo(); });
  await until(async () => /Credits back/.test(await text(page, '.ag-feed')), 4000);
  const back = posts(/credit-back$/);
  t.ok(back.length === 1 && back[0].body?.reason === 'undo' && /^[A-Za-z0-9-]{8,}$/.test(back[0].headers['idempotency-key'] || '') && /Credits back: 7\. You undid everything that ask did\./.test(await text(page, '.ag-feed')) && jess() === 30, `undo every change of an ask inside the window: credits back, once (balance ${jess()})`);

  // the next ask carries a recap, text only
  fake.script.push(reply('It walks root to fifth.'));
  await asked('What is the bass doing?');
  const r = lastAction().calls[0].messages;
  t.ok(r.map((m) => m.role).join() === 'user,assistant,user' && r.flatMap((m) => (typeof m.content === 'string' ? [{ type: 'text' }] : m.content)).every((b) => b.type === 'text') && /walking bass under your keys/.test(JSON.stringify(r[1])), `a new ask carries a short recap of the last one, text only (${r.length} messages)`);
  // Stop
  fake.script.push({ hang: true });
  const before = lastAction(), n = await ask('Make the hats busier');
  await until(() => lastAction() !== before && lastAction().delivered === 1);
  await page.evaluate(() => window.overdub.agent.stop());
  await idle(n);
  t.ok(lastAction().finish?.outcome === 'stopped' && jess() === 26, `Stop mid-answer finishes the ask as stopped (balance ${jess()})`);
  // three busy answers, then a failure that isn't worth another go: both end as errors, neither charged
  fake.script.push(busy(), busy(), busy());
  await asked('Make the keys sparkle again');
  const a2 = lastAction();
  fake.script.push({ status: 502, error: { code: 'upstream_error', message: 'The agent hit a snag on our side. You weren’t charged for it.', retryable: false } });
  await asked('Tidy the drums');
  const a3 = lastAction(), note3 = await page.evaluate(() => [...document.querySelectorAll('.ag-note-bad')].pop()?.textContent || '');
  t.ok(a2.calls.length === 3 && a2.finish?.outcome === 'error' && a3 !== a2 && a3.calls.length === 1 && a3.finish?.outcome === 'error' && /hit a snag on our side/.test(note3) && jess() === 26 && (await balance()) === 26,
    `a third busy answer isn't tried again, nor a 502 the service says not to: errors, in the service's words, nothing charged (${a2.calls.length} and ${a3.calls.length} calls, balance ${jess()})`);
  // an ask left open on the service (a closed tab)
  fake.actions.set('act_stale', { id: 'act_stale', email: 'jess@example.com', kind: 'question', credits: 2, status: 'open', calls: [], delivered: 0, at: Date.now() });
  fake.script.push(reply('Done, after the stale one.'));
  await asked('Make it punchier please');
  t.ok(fake.actions.get('act_stale').finish?.outcome === 'stopped' && lastAction().finish?.outcome === 'done' && /after the stale one/.test(await text(page, '.ag-feed')), '409 action_in_flight: the stale ask is finished as stopped, then the new one opens');
  // the prompt bundle: what the export makes is what the page sends, and any change to a tool changes it
  const b = await bundleFrom(page);
  const moved = await page.evaluate(async () => { const e = window.overdub, tool = e.tools.TOOLS.find((x) => x.name === 'highlight'), was = tool.description; tool.description = was + ' (changed)'; const v = await e.agent.promptVersion(); tool.description = was; return { v, back: await e.agent.promptVersion() }; });
  t.ok(b.version === b.pageVersion && b.version === open1.body.promptVersion && b.tools.length > 20 && b.tools.every((x) => Object.keys(x).join() === 'name,description,input_schema') && moved.v !== b.version && moved.back === b.version,
    `the exported prompt bundle is the version the page sends, and a changed tool description changes it (${b.version}, ${b.tools.length} tools)`);
}

/* ------------------------------------------------------------------ 4. out of credits, buying, paused, sign out */
const topStatus = (p = page) => text(p, '.ag-cl-topup .ag-cl-status');
const buy = async (sku) => { const w = context.waitForEvent('page', { timeout: 5000 }).catch(() => null); await page.click(`.ag-cl-topup [data-sku="${sku}"] .btn`); const p = await w; const url = p?.url(); await p?.close(); await page.waitForSelector('.ag-cl-topup .ag-kc-acts .btn:not(.btn-txt)', { timeout: 5000 }); return url; };
const paidIt = () => page.click('.ag-cl-topup .ag-kc-acts .btn:not(.btn-txt)');
const planRows = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ag-cl-topup .ag-cl-row')].map((r) => [r.dataset.sku, r.querySelector('.btn')?.textContent || ([...r.querySelectorAll('.t3')].some((x) => x.textContent === 'on') ? 'on' : '')])));
{
  fake.grant('jess@example.com', 1);
  await asked('Add a bassline');
  await page.waitForSelector('.ag-cl-out', { timeout: 5000 });
  const out = await page.evaluate(() => { const b = [...document.querySelectorAll('.ag-cl-out .ag-cl-two .btn')], r = b.map((x) => x.getBoundingClientRect()); return { text: document.querySelector('.ag-cl-out').textContent, buttons: b.map((x) => x.textContent), same: r.length === 2 && Math.abs(r[0].width - r[1].width) < 1 && Math.abs(r[0].height - r[1].height) < 1, box: document.querySelector('.ag-input').value }; });
  t.ok(/You’re out of credits/.test(out.text) && /your Claude plan’s limits apply/.test(out.text) && out.buttons.join() === 'Top up,Use your own Claude' && out.same && out.box === 'Add a bassline' && jess() === 1,
    `402: out of credits, [Top up] and [Use your own Claude] the same size, the ask back in the box, nothing taken (${out.buttons.join(' | ')})`);
  await page.click('.ag-cl-out .ag-cl-two .btn:first-child');
  await page.waitForSelector('.ag-cl-topup', { timeout: 5000 });
  const rows = await page.evaluate(() => [...document.querySelectorAll('.ag-cl-topup .ag-cl-row')].map((x) => x.textContent));
  const url = await buy('pack_x');
  await paidIt();
  await page.waitForFunction(() => /^Done/.test(document.querySelector('.ag-cl-topup .ag-cl-status')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const plans = await planRows();
  t.ok(rows.some((x) => /Overdub Plus, monthly/.test(x) && /\$1\.23/.test(x)) && rows.some((x) => /40 credits/.test(x) && /\$0\.45/.test(x)) && /\/dev\/checkout$/.test(url || '') && (await balance()) === 41 && (await topStatus()) === 'Done: your credits are in.' && plans.plus_x === 'Choose' && plans.plus_y === 'Choose',
    `Top up lists the service's plans and packs at its prices; Buy opens its checkout in a new tab, and "I’ve paid" brings the credits in (${await balance()}; "${await topStatus()}")`);
  // the 80% notice, once
  fake.user('jess@example.com').notice = 'eighty_percent';
  await page.evaluate(async () => { await window.overdub.agent.cloud.refresh(); await window.overdub.agent.cloud.refresh(); });
  await frames(page, 3);
  const notices = ((await text(page, '.ag-feed')).match(/You’ve used most of this month’s credits/g) || []).length;
  t.ok(notices === 1, `the 80% notice shows once, not on every look at the account (${notices})`);
  fake.user('jess@example.com').notice = null;
  // paused by the service, mid-session
  fake.pause(true);
  await asked('Rework the outro');
  await page.waitForSelector('.ag-cl-paused', { timeout: 5000 });
  const paused = await text(page, '.ag-cl-paused');
  t.ok(/paused right now\. Your own Claude, Claude Code and the demo still work\./.test(paused) && /Try the demo agent/.test(paused) && jess() === 41, 'paused: the sheet says so with the free ways on, and nothing is taken');
  fake.pause(false);

  // the account sheet, then Sign out from it: what this browser is left with
  await page.evaluate(() => window.overdub.ui.emit('cloud:show', { view: 'account' }));
  await page.waitForFunction(() => /Signed in as/.test(document.querySelector('.ag-cl-account')?.textContent || '') && !/Reading…/.test(document.querySelector('.ag-cl-account').textContent), null, { timeout: 5000 });
  const acc = await text(page, '.ag-cl-account');
  t.ok(/Signed in as jess@example\.com/.test(acc) && /41, about 12 asks/.test(acc) && /Where your credits went/.test(acc) && /A question/.test(acc), 'the account sheet: who, the credits in asks, where they went');
  const store = () => page.evaluate(() => { const o = {}; for (const [n, s] of [['', localStorage], ['session:', sessionStorage]]) for (let i = 0; i < s.length; i++) o[n + s.key(i)] = s.getItem(s.key(i)); return { all: JSON.stringify(o), keys: Object.keys(o).filter((k) => /cloud|provider/.test(k)), cookie: document.cookie }; });
  const inUse = await store();
  await page.click('.ag-cl-account .ag-cl-who .ag-link');
  await cloudState(page, 'signed-out');
  const after = await store();
  t.ok(!/jess@|example\.com|session_token|usr_|balance/i.test(inUse.all) && !inUse.cookie && inUse.keys.every((k) => ['overdub:agent-provider', 'overdub:cloud:takes', 'overdub:cloud:checkout'].includes(k) || k.startsWith('overdub:cloud:notice-80:')),
    `signed in, nothing secret is in the browser's storage: no address, session or balance (its keys: ${inUse.keys.join(', ')})`);
  t.ok(posts('/v1/auth/logout').length === 1 && !(await page.evaluate(() => window.overdub.agent.cloud.me)) && inUse.keys.includes('overdub:cloud:takes') && !after.keys.includes('overdub:cloud:takes'), 'Sign out: the service ends the session, and the account and its ask-to-takes map leave this browser');
  t.ok(!fake.reqs(/^\/v1\/songs/).length, 'and a service without songs was never asked for any');
}

/* ------------------------------------------------------------------ 5. the account key and Plus, the agent paused */
const { createProject } = await import('../app/src/core/project.js');
const song = (title, extra = {}) => ({ ...createProject({ title }), ...extra });
const who = 'sam@example.com';
ISSUED.push(who);
const songMenu = async (p = page) => { await p.evaluate(() => window.overdub.exporter.openMenu()); await p.waitForSelector('.sm', { timeout: 3000 }); return p.evaluate(() => [...document.querySelectorAll('.sm .sm-i')].map((b) => b.textContent.trim())); };
const closeMenu = (p = page) => p.evaluate(() => { for (const x of document.querySelectorAll('.ew-pop')) x.remove(); });
const toasts = (p = page) => p.evaluate(() => [...document.querySelectorAll('.ew-toast')].map((x) => x.textContent.trim()));
const toast = async (re, p = page) => { await p.waitForFunction(([s]) => [...document.querySelectorAll('.ew-toast')].some((x) => new RegExp(s).test(x.textContent)), [re.source], { timeout: 9000 }).catch(() => null); return (await toasts(p)).find((x) => re.test(x)) || ''; };
const clearToasts = (p = page) => p.evaluate(() => document.querySelectorAll('.ew-toast').forEach((x) => x.remove()));
const toastAct = (re, label = '') => page.evaluate(([src, l]) => { const x = [...document.querySelectorAll('.ew-toast')].find((y) => new RegExp(src).test(y.textContent)); [...(x?.querySelectorAll('.ew-toast-act') || [])].find((b) => !l || b.textContent === l)?.click(); }, [re.source, label]);
// the song on screen's link, in the account signed in (overdub:cloud-song is keyed '<user id> <project id>')
const link = (p = page) => p.evaluate(() => JSON.parse(localStorage.getItem('overdub:cloud-song') || '{}')[`${window.overdub.agent.cloud?.me?.user?.id} ${window.overdub.store.get().id}`] || null);
// the tab hidden for a moment: what's waiting goes at once
const hide = (p = page) => p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
const edit = (title, p = page) => p.evaluate((x) => { window.overdub.store.dispatch({ type: 'project.set', patch: { title: x } }, { by: 'you', label: 'title' }); }, title);
const onScreen = (title, p = page) => p.waitForFunction((x) => window.overdub.store.get().title === x, title, { timeout: 5000 });
const rowOf = (id) => fake.songsOf(who).find((x) => x.row.songId === id)?.row;
const songsNamed = (title) => fake.songsOf(who).filter((x) => x.row.title === title);
const songPosts = (p = /^\/v1\/songs/) => posts(p);
// nothing on the top bar draws over the key (a control, a canvas, or text of its own), after any box that clips it
const overKey = (p, sel) => p.evaluate((s) => {
  const key = document.querySelector(s);
  if (!key || !key.getClientRects().length || getComputedStyle(key).visibility === 'hidden') return `${s} not on screen`;
  const shown = (el) => {
    const r = el.getBoundingClientRect(), box = { l: r.left, r: r.right, t: r.top, b: r.bottom };
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.display === 'contents') continue;   // (no box of its own, so it clips nothing: the phone's regions)
      const q = a.getBoundingClientRect(), m = cs.overflowX === 'clip' ? parseFloat(cs.overflowClipMargin) || 0 : 0;
      if (cs.overflowX !== 'visible') { box.l = Math.max(box.l, q.left - m); box.r = Math.min(box.r, q.right + m); }
      if (cs.overflowY !== 'visible') { box.t = Math.max(box.t, q.top - m); box.b = Math.min(box.b, q.bottom + m); }
    }
    return box.r - box.l > 0.5 && box.b - box.t > 0.5 ? box : null;
  };
  const k = shown(key), r = key.getBoundingClientRect();
  if (r.left < 0 || r.right > innerWidth || !k) return `${s} off the edge`;
  for (const el of document.querySelectorAll('header.ew-top *')) {
    if (key.contains(el) || el.contains(key) || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !/^(BUTTON|CANVAS|IMG|INPUT)$/.test(el.tagName)) continue;
    const b = shown(el);
    if (b && b.l < k.r - 0.5 && b.r > k.l + 0.5 && b.t < k.b - 0.5 && b.b > k.t + 0.5) return `${s} under ${el.className || el.tagName} "${el.textContent.trim().slice(0, 12)}"`;
  }
  return '';
}, sel);
// both keys clear, once the bar has fitted itself (it does so over a few frames)
const keysClear = async (p) => { let bad = ''; await until(async () => { bad = [await overKey(p, '.sm-btn'), await overKey(p, '.ac-btn')].filter(Boolean).join('; '); return !bad; }, 3000); return bad; };
const accText = () => page.evaluate(() => ({ key: document.querySelector('.ac-btn')?.innerText.trim() || '', sheet: document.querySelector('.ac-pop')?.textContent || '', plan: document.querySelector('.ac-pop .ac-plan')?.textContent || '', btns: [...document.querySelectorAll('.ac-pop .btn, .ac-pop .sm-i')].map((b) => b.textContent.trim()) }));
const old = (() => { fake.plus(who, false); return fake.seedSong(who, song('Porch Light'), Date.now() - 3 * 3600e3); })();
{
  fake.songs(true);
  fake.hosted(false);
  await page.evaluate(() => window.overdub.agent.cloud.load());   // (what a load of the studio does with it)
  const rows = await songMenu();
  t.ok(/^Save to cloudSign in to save songs to your account$/.test(rows[0]) && /^My songs/.test(rows[1]), `songs on, signed out: the Song menu opens on Save to cloud, "Sign in to save songs to your account", then My songs (${rows.slice(0, 2).join(' | ')})`);
  await page.click('.sm .sm-cloud-save');
  await page.waitForSelector('.sg-pop .sg-google', { timeout: 3000 });
  t.ok((await page.evaluate(() => document.querySelectorAll('.sg-pop input, .sg-pop iframe').length)) === 0 && !songPosts().length, 'Save to cloud signed out opens My songs on the sign-in, no field, and saves nothing');
  await closeMenu();
  // the key beside Song: Cancel first, then in by the poll alone (no message, focus kept out of it)
  const key0 = (await accText()).key;
  await page.click('.ac-btn');
  await page.waitForSelector('.ac-pop .ac-google', { timeout: 3000 });
  await alone(true);
  fake.next(who);
  fake.popup({ message: false, close: false });
  const [p1] = await Promise.all([context.waitForEvent('page'), page.click('.ac-pop .ac-google')]);
  await page.click('.ac-pop [data-k="cancel"]');
  const cancelled = await until(() => p1.isClosed(), 3000) && await page.evaluate(() => window.overdub.agent.cloud.state);
  await ms({ 5000: 100 });
  const [p2] = await Promise.all([context.waitForEvent('page'), page.click('.ac-pop .ac-google')]);
  await cloudState(page, 'signed-in').catch(() => {});
  await ms({}); await alone(false);
  await until(async () => /Signed in as sam@example\.com/.test((await accText()).sheet), 3000);
  const inn = await accText();
  t.ok(key0 === 'Sign in' && cancelled === 'signed-out' && inn.key === 'Account' && /Signed in as sam@example\.com/.test(inn.sheet) && inn.btns.includes('Sign out') && (await until(() => p2.isClosed(), 3000)),
    `the top bar's Sign in: Cancel closes the popup and goes back; then, with no message, the tab's own poll signs it in and closes it, and the key says Account ("${key0}" -> "${inn.key}")`);
  fake.popup({});
  // no plan, the agent paused: Get Plus, the plans alone, nothing about credits; Save to cloud leads there too
  await until(async () => (await accText()).btns.some((b) => /^My songs1 song/.test(b)), 4000);
  const s = await accText();
  await page.click('.ac-pop .ac-getplus');
  await page.waitForSelector('.ag-cl-topup', { timeout: 5000 });
  const top = await page.evaluate(() => ({ text: document.querySelector('.ag-cl-topup').textContent, skus: [...document.querySelectorAll('.ag-cl-topup .ag-cl-row')].map((r) => r.dataset.sku).join(), open: window.overdub.ui.isOpen('right') }));
  t.ok(s.plan === 'No plan' && !/Credits/.test(s.sheet) && s.btns.some((b) => /^Save to cloudCloud saves come with Plus$/.test(b)) && top.open && top.skus === 'plus_x,plus_y' && /paused right now/.test(top.text) && !/never expire/.test(top.text),
    `no plan, the agent paused: the sheet says "${s.plan}" and nothing of credits, and Get Plus opens the plans alone, no packs (${top.skus})`);
  await page.evaluate(() => window.overdub.ui.emit('cloud:show', { view: 'account' }));
  await page.waitForSelector('.ag-cl-account', { timeout: 5000 });
  const agentAcc = await page.evaluate(() => [...document.querySelectorAll('.ag-cl-account .btn')].map((b) => b.textContent));
  await page.evaluate(() => window.overdub.songs.open());
  await page.waitForSelector('.sg-pop .sg-row', { timeout: 5000 });
  const list = await text(page, '.sg-pop');
  await closeMenu();
  await songMenu();
  await page.click('.sm .sm-cloud-save');
  await page.waitForSelector('.ag-cl-topup', { timeout: 5000 });
  t.ok(/Cloud saves come with Plus\. The songs already here still open/.test(list) && /Porch Light.*saved 3 h ago · 0 tracks/.test(list) && !/Save “/.test(list) && agentAcc.includes('Get Plus') && !agentAcc.includes('Top up') && !songPosts().length,
    'without Plus, My songs still lists what is there and offers no save; Save to cloud opens the plans and saves nothing');
  // Plus bought: the plan shows and saving is offered at once
  await buy('plus_x');
  await paidIt();
  await page.waitForFunction(() => window.overdub.agent.cloud.me?.songs?.canSave === true, null, { timeout: 5000 }).catch(() => {});
  await until(async () => /^Done/.test(await topStatus()), 3000);
  const bought = await planRows();
  await page.click('.ac-btn');
  await until(async () => /renews/.test((await accText()).plan), 3000);
  const paid = await accText();
  t.ok(bought.plus_x === 'on' && bought.plus_y === '' && (await topStatus()) === 'Done: you’re on Overdub Plus, monthly.' && /^Overdub Plus, monthly · renews /.test(paid.plan) && !paid.btns.includes('Get Plus') && paid.btns.some((b) => /^Save to cloudkeeps it in your account, saved as you work$/.test(b)),
    `Plus paid: "on" beside the plan bought and no other on offer, the sheets name it, and Save to cloud is offered ("${paid.plan}")`);
  await closeMenu();
  const found = await page.evaluate(() => ['account', 'billing', 'my songs'].map((x) => window.overdub.find.search(x).slice(0, 4).map((r) => r.title)));
  t.ok(found[0].includes('Account') && found[1].includes('Account') && found[2].includes('My songs'), 'Find has Account and My songs');
  // the bar at a few widths, a take going in (its mark beside the position): Song and Account sit under nothing
  await page.evaluate(() => { Object.defineProperty(window.overdub.input.recorder, 'state', { configurable: true, get: () => 'rec' }); window.overdub.ui.emit('transport-ui'); });
  const bad = [];
  for (const w of [1000, 1280, 1440]) { await page.setViewportSize({ width: w, height: 900 }); await frames(page, 3); const x = await keysClear(page); if (x) bad.push(`${w}: ${x}`); }
  const take = await page.evaluate(() => { const shown = !document.querySelector('.tp-take')?.hidden; delete window.overdub.input.recorder.state; window.overdub.ui.emit('transport-ui'); return shown; });
  t.ok(take && !bad.length, `a take recording, at 1000, 1280 and 1440 px: the Song and Account keys sit under nothing${bad.length ? ` (${bad.join(' | ')})` : ''}`);
}

/* ------------------------------------------------------------------ 6. songs: saving, and never losing one */
let first = null;
{
  await page.evaluate(() => window.overdub.exporter.newSong());
  await clearToasts();
  // Save to cloud, its answer lost: the same create again, one song
  await edit('Night Ride');
  await ms({ 800: 10 });
  fake.loseAnswers(1);
  await page.evaluate(() => window.overdub.songs.save());
  await until(() => link(), 6000);
  const made = songPosts('/v1/songs'), l = await link();
  first = l?.songId;
  t.ok(made.length === 2 && made[0].body.doc.title === 'Night Ride' && /^[A-Za-z0-9_-]{8,64}$/.test(made[0].body.createId || '') && made[1].body.createId === made[0].body.createId && made[0].headers['idempotency-key'] === undefined && songsNamed('Night Ride').length === 1 && l?.rev === 1 && songsNamed('Night Ride')[0].row.songId === first,
    `Save to cloud whose answer was lost goes again with its createId: one song in the account, this one linked to it (${made.length} posts, ${JSON.stringify(l)})`);
  const saidIt = await toast(/is in your account/), rows = await songMenu(), head = await text(page, '.sm .sm-head small');
  t.ok(saidIt === '“Night Ride” is in your account. Changes save there as you work.' && /^Saved to cloud · just now/.test(rows[0]) && /saved to your account just now$/.test(head), `and the studio says so: the toast, the Song menu's row and its header line ("${rows[0]}")`);
  await closeMenu();
  // a change saves by itself (its 5 s shortened), then a save whose answer is lost goes again as itself, then the newer
  const path = `/v1/songs/${first}`, saves = () => songPosts(path).map((x) => x.body);
  await ms({ 5000: 30 });
  await edit('Night Ride (bridge)');
  await until(async () => (await link())?.rev === 2, 6000);
  await ms({});
  fake.loseAnswers(1);
  await edit('Night Ride (2)');
  await hide();
  const erred = await until(() => page.evaluate(() => window.overdub.songs.state.status === 'error'), 4000);
  await edit('Night Ride (3)');
  await hide();
  await until(async () => (await link())?.rev === 4, 6000);
  const v = saves();
  t.ok(erred && v.map((x) => `${x.doc.title}@${x.baseRev}`).join() === 'Night Ride (bridge)@1,Night Ride (2)@2,Night Ride (2)@2,Night Ride (3)@3' && v[1].saveId && v[2].saveId === v[1].saveId && v[3].saveId !== v[2].saveId && rowOf(first).rev === 4 && !(await toasts()).some((x) => /newer save/.test(x)),
    `a change saves itself from the rev it knows; one whose answer was lost goes again with its saveId, no conflict with itself, then the newer state (${v.map((x) => `${x.doc.title}@${x.baseRev}`).join(', ')})`);
  t.ok(await page.waitForFunction(() => JSON.parse(localStorage.getItem('overdub:project')).title === 'Night Ride (3)', null, { timeout: 5000 }).then(() => true, () => false), 'the copy in this browser is saved beside it, as ever');

  // put aside while its save waits: it saves as itself, not as the song on screen; Undo brings it back
  await page.evaluate(() => window.overdub.songs.refresh());
  await edit('Night Ride (4)');
  await page.evaluate(() => window.overdub.exporter.newSong());
  await until(() => rowOf(first).title === 'Night Ride (4)', 6000);
  const listed = await until(() => page.evaluate((id) => { const x = window.overdub.songs.list?.songs.find((y) => y.songId === id); return x?.rev === 5 ? x : null; }, first), 3000);
  await toast(/^New song\./);
  await toastAct(/^New song\./);
  await onScreen('Night Ride (4)');
  t.ok(rowOf(first).title === 'Night Ride (4)' && listed?.title === 'Night Ride (4)', `a song put aside mid-save is saved as itself, in the account and in My songs' list; Undo brings it back ("${listed?.title}", rev ${listed?.rev})`);
  await clearToasts();

  // a newer save made on another device: nothing over it, and nothing more sent until it's settled
  fake.saveElsewhere(who, first, { title: 'Night Ride (desk)' });
  const n0 = saves().length;
  await edit('Night Ride (mine)');
  await hide();
  const tx = await toast(/newer save/);
  await edit('Night Ride (mine 2)');
  await hide();
  const crows = await songMenu();
  await closeMenu();
  t.ok(/^Not saved: your account has a newer save of “Night Ride \(mine\)”/.test(tx) && /Open the newer one.*Keep mine as a new song/.test(tx) && rowOf(first).title === 'Night Ride (desk)' && rowOf(first).rev === 6 && /^Not saved: a newer save is in your account/.test(crows[0]),
    `two devices, one song: the second save is turned down and says so with two ways out; the newer one stands ("${tx.slice(0, 80)}…", rev ${rowOf(first).rev})`);
  // Open the newer one: mine is in Recent songs and behind Undo; back on screen, it is still a conflict
  await toastAct(/newer save/, 'Open the newer one');
  await onScreen('Night Ride (desk)');
  const recent = await page.evaluate(() => window.overdub.exporter.recent().map((x) => x.title));
  const l2 = await until(async () => { const x = await link(); return x?.rev === 6 ? x : null; }, 3000);
  t.ok(saves().length === n0 + 1 && recent.includes('Night Ride (mine 2)') && l2?.songId === first, `nothing more was sent meanwhile (${saves().length - n0} save); Open the newer one keeps mine in Recent songs and links to its rev (${JSON.stringify(l2)})`);
  await toast(/^Opened “Night Ride \(desk\)”/);
  await toastAct(/^Opened “Night Ride \(desk\)”/);
  await onScreen('Night Ride (mine 2)');
  await clearToasts();
  await edit('Night Ride (mine 3)');
  await hide();
  const tx2 = await toast(/newer save/);
  t.ok(saves().at(-1).doc.title === 'Night Ride (mine 3)' && saves().at(-1).baseRev === 5 && rowOf(first).title === 'Night Ride (desk)' && /“Night Ride \(mine 3\)”/.test(tx2), `Undo back to mine: it saves from the save it stands on (rev ${saves().at(-1).baseRev}), so it asks again and overwrites nothing`);
  await toastAct(/newer save/, 'Keep mine as a new song');
  await until(() => songsNamed('Night Ride (mine 3)').length, 5000);
  const l3 = await until(async () => { const x = await link(); return x && x.songId !== first ? x : null; }, 3000);
  t.ok(songsNamed('Night Ride (mine 3)').length === 1 && l3?.songId === songsNamed('Night Ride (mine 3)')[0].row.songId && rowOf(first).title === 'Night Ride (desk)', 'Keep mine as a new song: both are in the account, and this one is linked to its own');

  // the conflict of a copy just put aside: Keep mine keeps that copy, not the song on screen
  const openRow = async (id) => { await page.evaluate(() => window.overdub.songs.open()); await page.waitForSelector(`.sg-row[data-song="${id}"] .sg-open:not([disabled])`, { timeout: 5000 }); await page.click(`.sg-row[data-song="${id}"] .sg-open`); };
  await openRow(first);
  await onScreen('Night Ride (desk)');
  await until(async () => (await link())?.rev === 6, 3000);
  await clearToasts();
  fake.saveElsewhere(who, first, { title: 'Night Ride (phone)' });
  await edit('Night Ride (desk, mine)');
  await openRow(first);
  await onScreen('Night Ride (phone)');
  await toast(/newer save of “Night Ride \(desk, mine\)”/);
  await toastAct(/newer save of “Night Ride \(desk, mine\)”/, 'Keep mine as a new song');
  await until(() => songsNamed('Night Ride (desk, mine)').length, 5000);
  t.ok(songsNamed('Night Ride (desk, mine)').length === 1 && songsNamed('Night Ride (phone)').length === 1 && (await link())?.songId === first && rowOf(first).title === 'Night Ride (phone)', 'a conflict on a song just put aside: Keep mine saves that copy, and the song on screen stays linked to its own');
  await clearToasts();
}

/* ------------------------------------------------------------------ 7. two tabs on one song, the second a phone's size */
{
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('overdub:project')).title === 'Night Ride (phone)', null, { timeout: 5000 });
  const p2 = await context.newPage(), errs2 = [];
  listen(p2);
  p2.on('pageerror', (e) => errs2.push(String(e && e.stack || e)));
  await p2.setViewportSize({ width: 390, height: 844 });
  await p2.goto(S.base + '/app/', { waitUntil: 'load' });
  await ready(p2);
  await p2.waitForFunction(() => window.overdub.agent.cloud?.state === 'signed-in' && !!window.overdub.agent.cloud.config?.songs, null, { timeout: 10000 });
  const p2title = await p2.evaluate(() => window.overdub.store.get().title);
  await edit('Night Ride (tab 1)');
  await hide();
  await until(() => rowOf(first).title === 'Night Ride (tab 1)', 5000);
  await edit('Night Ride (tab 2)', p2);
  await hide(p2);
  const tx = await toast(/newer save/, p2);
  const sent = songPosts(`/v1/songs/${first}`).at(-1).body;
  t.ok(p2title === 'Night Ride (phone)' && sent.doc.title === 'Night Ride (tab 2)' && sent.baseRev === 7 && rowOf(first).title === 'Night Ride (tab 1)' && rowOf(first).rev === 8 && /newer save/.test(tx), `two tabs on one song: the second saves from the save it opened (rev ${sent.baseRev}), is turned down and asks; the first tab's save stands (rev ${rowOf(first).rev})`);
  const keys = await p2.evaluate(() => { const x = [...document.querySelectorAll('.ew-toast')].find((y) => /newer save/.test(y.textContent)); return [...(x?.querySelectorAll('.ew-toast-act') || [])].map((b) => { const q = b.getBoundingClientRect(); return { h: Math.round(q.height), in: q.left >= 0 && q.right <= innerWidth }; }); });
  await clearToasts(p2);
  // the phone's sheets: along the bottom, 44 px keys, nothing under 12 px, and no sideways scroll
  const sheet = (sel) => p2.evaluate((s) => {
    const pop = document.querySelector(s), r = pop.getBoundingClientRect(), btns = [...pop.querySelectorAll('button')].filter((b) => b.getClientRects().length), small = [];
    const walk = document.createTreeWalker(pop, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) if (n.textContent.trim() && n.parentElement.getClientRects().length && parseFloat(getComputedStyle(n.parentElement).fontSize) < 11.95) small.push(n.textContent.trim().slice(0, 16));
    return { edges: [r.left, innerWidth - r.right, innerHeight - r.bottom].map(Math.round).join(), wide: document.documentElement.scrollWidth > innerWidth, keys: btns.length, short: btns.filter((b) => Math.round(b.getBoundingClientRect().height) < 44).map((b) => b.textContent.trim().slice(0, 16)), small };
  }, sel);
  const fine = (m) => m.edges === '8,8,8' && !m.wide && m.keys >= 3 && !m.short.length && !m.small.length;
  await p2.evaluate(() => window.overdub.songs.open());
  await p2.waitForSelector('.sg-pop .sg-row .sg-del', { timeout: 8000 });
  await p2.click('.sg-pop .sg-row .sg-del');
  await p2.waitForSelector('.sg-pop .sg-ask', { timeout: 3000 });
  let a = null, b = null;
  await until(async () => fine(a = await sheet('.sg-pop')), 2000);   // (its slide in)
  await closeMenu(p2);
  const over = await keysClear(p2);
  await p2.click('.ac-btn');
  await p2.waitForSelector('.ac-pop .ac-signout', { timeout: 3000 });
  await until(async () => fine(b = await sheet('.ac-pop')), 2000);
  const initial = await p2.evaluate(() => document.querySelector('.ac-btn').innerText.trim());
  t.ok(keys.length === 2 && keys.every((k) => k.h >= 40 && k.in) && fine(a) && fine(b) && !over && initial === 'S', `a phone: the toast's two ways out are on screen at 40 px, My songs and the account sheet run along the bottom with 44 px keys, and the account's initial sits clear beside Song${fine(a) && fine(b) && !over ? '' : ` (${JSON.stringify({ keys, a, b, over, initial })})`}`);
  t.ok(!pageErrors(errs2).length, `no page errors (the second tab)${errs2.slice(0, 3).join(' | ')}`);
  await p2.close();
}

/* ------------------------------------------------------------------ 8. My songs: open, earlier saves, delete */
{
  const row = (id, sel = '') => `.sg-row[data-song="${id}"]${sel ? ' ' + sel : ''}`;
  const clip = (asset, start) => ({ kind: 'audio', asset, start, length: 4 });
  const hiss = fake.seedSong(who, song('Tape Hiss', { tracks: [{ name: 'Vox', kind: 'audio', clips: [clip('a_gone01', 0)] }], assets: { a_gone01: { kind: 'audio', name: 'Vocal take 1', sr: 48000, channels: 1, duration: 2 } } }));
  await page.evaluate(() => window.overdub.songs.open());
  await until(async () => /not on this browser/.test(await text(page, row(hiss.songId))), 5000);
  const words = await text(page, row(hiss.songId)), here = await text(page, '.sg-row.sg-here');
  await page.click(row(hiss.songId, '.sg-open'));
  await onScreen('Tape Hiss');
  const tx = await toast(/Tape Hiss/);
  const l = await until(async () => link(), 3000);
  t.ok(/1 track · 1 recording, not on this browser/.test(words) && /on screen/.test(here) && /^Opened “Tape Hiss” from your account\. One recording isn’t in this browser, so it’s silent here: “Vocal take 1”\./.test(tx) && l?.songId === hiss.songId, `a song whose recording is elsewhere says so in the list, and by name when it opens ("${tx.slice(0, 120)}…")`);
  await clearToasts();
  const taped = song('Two Takes', { tracks: [{ name: 'Vox', kind: 'audio', clips: [clip('a_take01', 0), clip('a_take02', 4)] }], assets: Object.fromEntries(['a_take01', 'a_take02'].map((k) => [k, { kind: 'audio', name: k, sr: 48000, channels: 1, duration: 2 }])) });
  await page.evaluate((d) => window.overdub.exporter.openSong(d, { from: 'file', name: d.title }), taped);
  await onScreen('Two Takes');
  await page.evaluate(() => window.overdub.songs.save());
  const kept = await toast(/“Two Takes” is in your account/);
  t.ok(/its 2 recordings stay in this browser\.$/.test(kept), `saving a song with recordings says they stay here ("${kept}")`);
  // an earlier save, as a copy linked to nothing
  await page.evaluate(() => window.overdub.songs.open());
  await page.waitForSelector(row(first, '.sg-revs'), { timeout: 5000 });
  await page.click(row(first, '.sg-revs'));
  await page.waitForSelector(row(first, '.sg-rev'), { timeout: 5000 });
  const revs = await page.evaluate((s) => [...document.querySelectorAll(s)].map((r) => r.textContent.slice(0, 6)), row(first, '.sg-rev'));
  await page.click(row(first, '.sg-rev:last-child .sg-rev-open'));
  await page.waitForFunction(() => /\(save 1\)$/.test(window.overdub.store.get().title), null, { timeout: 5000 });
  const title1 = await page.evaluate(() => window.overdub.store.get().title);
  t.ok(revs.join() === 'Save 7,Save 6,Save 5,Save 4,Save 3,Save 2,Save 1' && title1 === 'Night Ride (save 1)' && !(await link()) && rowOf(first).title === 'Night Ride (tab 1)', `Earlier saves, newest first without the latest; one opens as a copy, linked to nothing ("${title1}")`);
  // delete: asked first, that song only
  const ids = () => fake.songsOf(who).map((x) => x.row.songId), before = ids(), dels = () => fake.log.filter((r) => r.method === 'DELETE').map((r) => r.path);
  await page.evaluate(() => window.overdub.songs.open());
  await page.waitForSelector(row(old.songId, '.sg-del'), { timeout: 5000 });
  await page.click(row(old.songId, '.sg-del'));
  const q = await text(page, row(old.songId, '.sg-ask'));
  await page.click(row(old.songId, '.sg-ask .btn-txt'));   // (Keep it)
  await page.waitForFunction((s) => !document.querySelector(s), row(old.songId, '.sg-ask'), { timeout: 3000 });
  const keptIt = !dels().length;
  await page.click(row(old.songId, '.sg-del'));
  await page.click(row(old.songId, '.sg-del-go'));
  await page.waitForFunction((s) => !document.querySelector(s), row(old.songId), { timeout: 5000 });
  t.ok(/^Delete “Porch Light” from your account, with its earlier saves\?/.test(q) && keptIt && dels().join() === `/v1/songs/${old.songId}` && ids().join() === before.filter((x) => x !== old.songId).join() && dialogs.length === 0,
    `Delete asks first, under the row; Keep it deletes nothing; Delete it takes that song and no other (${before.length} -> ${ids().length})`);
  await closeMenu();
  t.ok(!pageErrors(errors).length, `no page errors (signing in to deleting a song)${pageErrors(errors).slice(0, 3).join(' | ')}`);
  errors.length = 0;
}

/* ------------------------------------------------------------------ 9. back from a checkout; your own Claude; goodbye */
{
  const back = async (q, sel) => { await page.goto(S.base + '/app/?' + q, { waitUntil: 'load' }); await ready(page); await page.waitForSelector(sel, { timeout: 10000 }).catch(() => {}); };
  const look = () => page.evaluate(() => ({ at: location.pathname + location.search, open: window.overdub.ui.isOpen('right'), total: window.overdub.agent.cloud?.me?.balance?.total, paidBtn: [...document.querySelectorAll('.ag-cl-topup .btn')].some((b) => /I’ve paid/.test(b.textContent)) }));
  const syncs = () => posts('/v1/billing/sync').map((r) => r.body?.checkoutRef);
  fake.hosted(true);
  fake.plan(who, null);
  fake.plus(who, false);
  fake.grant(who, 30);
  await page.evaluate(() => { window.overdub.agent.useCloud(true); window.overdub.ui.setOpen('right', false); });
  // the payment hasn't landed: no "credits are in", and "I've paid" asks about that same checkout
  const n0 = syncs().length;
  await back('plus=done&ref=chk_late', '.ag-cl-topup .ag-cl-status');
  const late = await look(), lateSaid = await topStatus();
  await paidIt();
  await page.waitForFunction(() => /^Done/.test(document.querySelector('.ag-cl-topup .ag-cl-status')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  t.ok(/^The payment hasn’t reached us yet/.test(lateSaid) && late.paidBtn && late.open && late.total === 30 && late.at === '/app/' && syncs().slice(n0).join() === 'chk_late,chk_late' && (await balance()) === 70,
    `back from a payment that hasn't landed: it says so, credits nothing, and "I’ve paid" asks again about that checkout (${late.total} -> ${await balance()})`);
  // a plan, paid in its own tab, which lands back here
  await buy('plus_x');
  await page.evaluate(() => window.overdub.ui.setOpen('right', false));
  await back('plus=done&ref=chk_1', '.ag-cl-account .ag-cl-status');
  const done = await look(), doneSaid = await text(page, '.ag-cl-account .ag-cl-status');
  const focus = await until(() => page.evaluate(() => document.activeElement?.textContent === 'Claude on Overdub credits'), 3000);
  t.ok(doneSaid === 'Paid. You’re on Overdub Plus, monthly.' && done.open && done.at === '/app/' && focus && syncs().slice(n0 + 2).join() === 'chk_1' && done.total === 70, `back from paying: one sync for that checkout, the account sheet opens on "${doneSaid}", the query gone from the address (${done.at})`);
  // cancelled, in a studio whose server has a key of your own
  process.env.OVERDUB_ANTHROPIC_KEY = 'sk-ant-test-key';
  await page.evaluate(() => window.overdub.ui.setOpen('right', false));
  const billing0 = posts(/^\/v1\/billing\//).length;
  await back('plus=cancel', '.ag-cl-topup .ag-cl-status');
  const cx = await look(), cxSaid = await topStatus();
  t.ok(cxSaid === 'Nothing was bought.' && cx.open && !cx.paidBtn && cx.at === '/app/' && cx.total === 70 && posts(/^\/v1\/billing\//).length === billing0, `back from a cancelled checkout: "${cxSaid}", and the service is asked for nothing`);
  await page.waitForFunction(() => window.overdub.agent.local, null, { timeout: 5000 }).catch(() => {});
  const own = await page.evaluate(() => { const e = window.overdub; document.querySelector('.ag-hbtns .ag-hbtn:last-child')?.click(); return { p: e.agent.provider, chosen: e.agent.cloudChosen, row: document.querySelector('.ag-kc-cloud')?.textContent || '' }; });
  t.ok(own.p === 'claude' && own.chosen && /Your own Claude is on here, so it answers first/.test(own.row), `a key on the local server beats credits, even when credits were chosen, and settings say so (${own.p})`);
  delete process.env.OVERDUB_ANTHROPIC_KEY;

  // Delete my account: asked first; then the account goes, and the song on screen doesn't
  const title = await page.evaluate(() => window.overdub.store.get().title);
  await page.evaluate(() => { const e = window.overdub; localStorage.setItem('overdub:cloud:takes', '{}'); e.ui.emit('cloud:show', { view: 'account' }); });
  await page.click('.ag-cl-account .ag-cl-del');
  const ask2 = await text(page, '.ag-cl-delete');
  const early = !!fake.user(who);
  await page.click('.ag-cl-delete .btn:not(.btn-txt)');
  await cloudState(page, 'signed-out').catch(() => {});
  const gone = await page.evaluate(() => ({ takes: localStorage.getItem('overdub:cloud:takes'), title: window.overdub.store.get().title, local: JSON.parse(localStorage.getItem('overdub:project')).title }));
  t.ok(/Our backups keep it for up to 35 days, then it’s gone from them too\./.test(ask2) && early && !fake.user(who) && gone.takes === null && gone.title === title && gone.local === title, `Delete my account says what goes and when, asks first, and leaves the song in this browser ("${gone.title}")`);
  t.ok(!pageErrors(errors).length, `no page errors (back from a checkout)${pageErrors(errors).slice(0, 3).join(' | ')}`);
}
const leaks = said.filter((x) => [...ISSUED, 'od.session_token', 'sk-ant-', ...fake.tokens()].some((k) => x.includes(k)));
t.ok(fake.tokens().length >= 2 && !leaks.length, `no address, session or key in any console line of the run (${said.length} lines)${leaks.length ? ': ' + leaks[0].slice(0, 120) : ''}`);

delete process.env.OVERDUB_CLOUD_ORIGIN;
await S.close();
await fake.close();
t.done();
process.exit(process.exitCode || 0);
