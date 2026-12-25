// The live host's pure half [core] (CONTRACT.md "Time"): the band's grid in seconds, the loop that asks the brain for
// each 16th just before it sounds, what counts as late, when a direction lands, the count-in played by hand, and the
// session it keeps. No audio, no clock: the caller says what time it is, so Node tests the same loop the page plays
// (ui/liveband/engine.js puts it on the audio clock).
//
//   createGrid(bpm, sec0) -> { secAt(beat), beatAt(sec), bpmAt(beat), setTempo(beat, bpm), list() -> [{ beat, bpm }] }
//   createLead({ min, max, start }) -> { value (s), gap(ms), }     how far ahead to plan, from the gaps between ticks
//   createHost({ createBrain, seed, style, key, tempo, meter, sec0, rig, lead }) -> host
//     host.advance({ now, until, heard }) -> [{ part, p, v, beat, on, off, late }]   every 16th that starts before `until`
//         (s, on the scheduling clock); heard: the beat the player hears now, which is the `now` the brain is asked at
//     host.hear(ev)        an event with its beat; a note is kept in the session, all of it goes to the brain (kept: true,
//         a pad's strum, is only kept: the brain has the pad's 'chord')
//     host.tell(d) -> { d, lands (beat), bar (from 1) }
//     host.isOff(part)     a player the person turned off: held off here too, whatever the brain writes
//     host.state(), host.done, host.frontier (beat planned up to), host.stats, host.session({ beat, player })
//   createCountIn({ onsets = 4 }) -> { push(sec) -> { bpm, one (s) } | null, count, reset() }
//   sessionToRaw(session, { createProject }) -> project       the jam as it was played, a track a player
//   summarize(session) -> { bars, seconds, tempo, notes: { you, drums, … } }

export const PARTS = ['drums', 'bass', 'keys', 'guitar'];
export const STEP = 0.25;
const EPS = 1e-6;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function createGrid(bpm = 100, sec0 = 0) {
  const at = [{ beat: 0, sec: sec0, bpm }];
  const byBeat = (b) => { let i = at.length - 1; while (i > 0 && at[i].beat > b + EPS) i--; return at[i]; };
  const bySec = (s) => { let i = at.length - 1; while (i > 0 && at[i].sec > s) i--; return at[i]; };
  return {
    secAt: (b) => { const a = byBeat(b); return a.sec + ((b - a.beat) * 60) / a.bpm; },
    beatAt: (s) => { const a = bySec(s); return a.beat + ((s - a.sec) * a.bpm) / 60; },
    bpmAt: (b) => byBeat(b).bpm,
    setTempo(beat, next) {
      const last = at[at.length - 1], n = clamp(+next || last.bpm, 30, 260);
      if (Math.abs(n - last.bpm) < 0.01 || beat < last.beat - EPS) return false;
      if (Math.abs(beat - last.beat) < EPS) last.bpm = n;
      else at.push({ beat, sec: last.sec + ((beat - last.beat) * 60) / last.bpm, bpm: n });
      return true;
    },
    list: () => at.map((a) => ({ beat: a.beat, bpm: a.bpm })),
  };
}

// How far ahead of the sound a 16th is planned. The band can't answer what it hasn't heard, so this is as short as the
// page has been keeping up with: the longest gap between two ticks lately, and a little over. A hiccup widens it at
// once; it closes again over the next seconds.
export function createLead({ min = 0.06, max = 0.35, start = 0.1, over = 0.03, hold = 8000 } = {}) {
  let worst = start - over, at = 0, last = null;
  const o = {
    value: start,
    tick(ms) {
      if (last != null) {
        const g = (ms - last) / 1000;
        if (g >= worst) { worst = g; at = ms; } else if (ms - at > hold) { worst += (g - worst) * 0.02; }
        o.value = clamp(worst * 1.1 + over, min, max);
      }
      last = ms;
      return o.value;
    },
    rest() { last = null; },
  };
  return o;
}

export function createHost({ createBrain, seed = 1, style = 'pop', key = null, tempo = 100, meter = [4, 4], sec0 = 0, rig = null, lead = 0.35 }) {
  const bpb = (meter[0] * 4) / meter[1], grid = createGrid(tempo, sec0);
  const brain = createBrain({ seed, meter, tempo, style, key, lead });
  const band = { drums: [], bass: [], keys: [], guitar: [] }, you = [], open = new Map();
  const off = new Set(), pending = [];     // players the person turned off; and the ones going on or off at a beat
  const stats = { steps: 0, notes: 0, late: 0, dropped: 0, worstLate: 0, planMs: 0, planWorst: 0, leadBeats: 0, bad: 0, errors: 0 };
  let frontier = 0, ended = null, lastError = null;
  const settle = (beat) => { for (let i = pending.length - 1; i >= 0; i--) if (pending[i].beat <= beat + EPS) { const x = pending.splice(i, 1)[0]; if (x.on) { if (x.part) off.delete(x.part); else off.clear(); } else off.add(x.part); } };
  const barLine = () => Math.ceil(frontier / bpb - EPS) * bpb;

  const host = {
    brain, grid, bpb, stats, style, key, meter, seed,
    get frontier() { return frontier; },
    get lastError() { return lastError; },
    advance({ now, until, heard, clock = () => 0 }) {
      const out = [];
      while (grid.secAt(frontier) < until && ended == null) {
        const from = frontier, to = from + STEP;
        settle(from);
        let r = null;
        const a = clock();
        try { r = brain.plan(Math.min(heard, from), from, to); } catch (e) { stats.errors++; lastError = e; }
        const ms = clock() - a;
        stats.planMs += ms; stats.planWorst = Math.max(stats.planWorst, ms); stats.steps++; stats.leadBeats += from - Math.min(heard, from);
        frontier = to;
        if (r?.tempo) grid.setTempo(from, r.tempo);
        for (const n of r?.notes || []) {
          if (!band[n.part] || !(n.t >= from - EPS) || !(n.d > 0) || !Number.isFinite(n.p)) { stats.bad++; continue; }
          if (off.has(n.part)) continue;
          const v = clamp(+n.v || 0, 0.02, 1), on = grid.secAt(n.t), end = grid.secAt(n.t + n.d), by = now - on;
          band[n.part].push({ p: Math.round(n.p), t: n.t, d: n.d, v });
          stats.notes++;
          if (by > 0) { stats.late++; stats.worstLate = Math.max(stats.worstLate, by); }
          // a hit that's long past is left out (a flam nobody played); a held note comes in where it is
          if (by > 0.05 && (n.part === 'drums' || end - now < 0.12)) { stats.dropped++; continue; }
          out.push({ part: n.part, p: Math.round(n.p), v, beat: n.t, on: Math.max(on, now), off: Math.max(end, now + 0.03), late: Math.max(0, by) });
        }
        try { if (brain.state().done) ended = to; } catch { /* a brain without a state plays on */ }
      }
      return out;
    },
    hear(ev) {
      if (!ev || !Number.isFinite(ev.beat)) return;
      if (ev.type === 'on' && ev.p != null) { const n = { p: ev.p, t: Math.max(0, ev.beat), d: 0.25, v: clamp(ev.v ?? 0.7, 0.02, 1) }; you.push(n); open.set(ev.id, n); }
      if (ev.type === 'off') { const n = open.get(ev.id); if (n) { n.d = Math.max(0.05, ev.beat - n.t); open.delete(ev.id); } }
      if (ev.kept) return;                                 // (a pad's strings: the brain has the chord itself, said outright)
      if (ev.beat < -EPS && ev.type !== 'chord') return;   // (before the 1 there's no band to hear it)
      try { brain.hear(ev.beat < 0 ? { ...ev, beat: 0 } : ev); } catch (e) { stats.errors++; lastError = e; }
    },
    tell(d) {
      const at = d.at === 'now' ? frontier : Number.isFinite(d.at) ? Math.max(frontier, d.at) : barLine();
      try { brain.tell({ at: 'bar', ...d }); } catch (e) { stats.errors++; lastError = e; }
      if (d.do === 'part' && typeof d.on === 'boolean' && band[d.part]) pending.push({ beat: at, part: d.part, on: d.on });
      if (d.do === 'full') pending.push({ beat: at, part: null, on: true });
      if (d.do === 'solo' && band[d.part]) pending.push({ beat: at, part: d.part, on: true });
      return { d, lands: at, bar: Math.floor(at / bpb + EPS) + 1 };
    },
    isOff: (part) => { const p = pending.filter((x) => x.part === part || (x.on && !x.part)).pop(); return p ? !p.on : off.has(part); },
    state: () => { try { return brain.state(); } catch (e) { stats.errors++; lastError = e; return null; } },
    get done() { return ended != null; },
    get endBeat() { return ended; },
    // beat: where the player stopped (what was planned past it and never heard is left out)
    session({ beat = frontier, player = null } = {}) {
      const end = Math.max(0, Math.min(beat, frontier));
      const cut = (ns) => ns.filter((n) => n.t < end - EPS).map((n) => ({ ...n, d: n.d })).sort((a, b) => a.t - b.t || a.p - b.p);
      for (const n of open.values()) n.d = Math.max(n.d, end - n.t);
      const parts = Object.fromEntries(PARTS.map((p) => [p, cut(band[p])]));
      let last = 0;
      for (const ns of [cut(you), ...Object.values(parts)]) for (const n of ns) last = Math.max(last, n.t);
      let log = { bars: [], directions: [] };
      try { log = JSON.parse(JSON.stringify(brain.log())); } catch (e) { stats.errors++; lastError = e; }
      const st = host.state();
      return { style, seed, meter: [...meter], key: key || st?.key || null, tempo: grid.list().filter((x) => x.beat < end || x.beat === 0), length: Math.max(bpb, Math.ceil(Math.max(last + STEP, Math.min(end, last + bpb)) / bpb - EPS) * bpb), rig,
        player: { kind: 'notes', notes: cut(you), sound: rig?.you ? { device: rig.you.device, params: { ...rig.you.params } } : null, ...player }, band: parts, log };
    },
  };
  return host;
}

// Counting in by playing: four even beats (chords, notes or claps) and the next one is the band's 1. Uneven ones, or a
// gap, start the count again from the last one that fits.
export function createCountIn({ onsets = 4, near = 0.09 } = {}) {
  let ts = [];
  return {
    get count() { return ts.length; },
    reset() { ts = []; },
    push(sec) {
      const last = ts[ts.length - 1];
      if (last != null && sec - last < near) return null;     // a strum's strings, a flam: one beat
      if (last != null && (sec - last > 1.6 || sec - last < 0.27)) ts = [];
      ts.push(sec);
      if (ts.length >= 3) { const g = ts[1] - ts[0], n = ts[ts.length - 1] - ts[ts.length - 2]; if (Math.abs(n - g) > 0.22 * g) ts = ts.slice(-2); }
      if (ts.length < onsets) return null;
      // a line through them: the spacing that fits best, and where it puts the next one
      const N = ts.length, mx = (N - 1) / 2, my = ts.reduce((a, b) => a + b, 0) / N;
      let a = 0, b = 0;
      ts.forEach((t, i) => { a += (i - mx) * (t - my); b += (i - mx) ** 2; });
      const gap = a / b, one = my + (N - mx) * gap;
      ts = [];
      return { bpm: Math.round((60 / gap) * 10) / 10, one };
    },
  };
}

const NAME = { drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar' };
export function summarize(s) {
  const bpb = (s.meter[0] * 4) / s.meter[1], g = createGrid(s.tempo[0]?.bpm || 100, 0);
  for (const t of s.tempo.slice(1)) g.setTempo(t.beat, t.bpm);
  return { bars: Math.round(s.length / bpb), seconds: g.secAt(s.length), tempo: s.tempo[0]?.bpm, tempoEnd: s.tempo[s.tempo.length - 1]?.bpm, notes: { you: s.player.notes?.length || 0, ...Object.fromEntries(PARTS.map((p) => [p, s.band[p].length])) } };
}

// The jam as it was played: one long clip a player, nothing arranged, nothing moved. The band drifting with the player
// becomes the song's tempo map, so the notes and a recorded guitar stay together.
export function sessionToRaw(s, { createProject, title = 'Raw jam' } = {}) {
  const g = createGrid(s.tempo[0]?.bpm || 100, 0), fx = (list, id) => (list || []).map((x, i) => ({ id: `fx_${id}${i}`, device: x.device, params: { ...x.params }, on: x.on !== false }));
  for (const t of s.tempo.slice(1)) g.setTempo(t.beat, t.bpm);
  const clip = (id, notes, by, name) => ({ id: `c_${id}`, kind: 'notes', start: 0, length: s.length, by, name, notes: notes.map((n, i) => ({ id: 'n' + (i + 1).toString(36), p: n.p, t: n.t, d: n.d, v: n.v })) });
  const tracks = [], r = s.rig || {};
  if (s.player.kind === 'audio' && s.player.asset) {
    tracks.push({ id: 't_you', name: 'You', kind: 'audio', inserts: fx(r.you?.inserts, 'you'), gain: r.you?.gain || 0, pan: r.you?.pan || 0, mute: false, solo: false,
      clips: [{ id: 'c_you', kind: 'audio', start: s.player.start || 0, length: s.player.length || s.length, asset: s.player.asset, offset: s.player.offset || 0, gain: 0, name: 'Your take', by: 'you' }] });
  } else if (s.player.notes?.length) {
    tracks.push({ id: 't_you', name: s.player.standIn ? 'Stand-in' : 'You', kind: 'instrument', instrument: { device: r.you?.device || 'core.guitar', params: { ...(r.you?.params || {}) } }, inserts: fx(r.you?.inserts, 'you'), gain: r.you?.gain || 0, pan: r.you?.pan || 0, mute: false, solo: false, clips: [clip('you', s.player.notes, s.player.standIn ? 'overdub' : 'you', s.player.standIn ? 'Stand-in' : 'Your take')] });
  }
  for (const p of PARTS) {
    if (!s.band[p].length) continue;
    const x = r[p] || {};
    tracks.push({ id: `t_${p}`, name: NAME[p], kind: 'instrument', instrument: { device: x.device, params: { ...(x.params || {}) } }, inserts: fx(x.inserts, p), gain: x.gain || 0, pan: x.pan || 0, mute: false, solo: false, clips: [clip(p, s.band[p], 'overdub', `${NAME[p]}, the jam`)] });
  }
  const steps = g.list(), a = s.player.assetInfo;
  const map = steps.length > 1 ? { anchors: [...steps.map((x) => ({ beat: x.beat, sec: g.secAt(x.beat) })), { beat: steps[steps.length - 1].beat + 4, sec: g.secAt(steps[steps.length - 1].beat + 4) }] } : null;
  const mid = steps.map((x) => x.bpm).sort((x, y) => x - y)[steps.length >> 1];
  return createProject({ title, tempo: Math.round(mid * 100) / 100, meter: s.meter, key: s.key || { root: 'C', scale: 'major' }, tracks, master: { gain: r.master?.gain || 0, inserts: fx(r.master?.inserts, 'm') },
    ...(map ? { tempoMap: map } : {}), ...(a ? { assets: { [s.player.asset]: { kind: 'audio', name: 'Your take', ...a } } } : {}) });
}
