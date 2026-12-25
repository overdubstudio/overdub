// A loop that matches the song [ui-arrange]: an audio clip follows the song's tempo, stretched with its pitch kept
// (clip.warp; core/loops.js plans it, engine/stretcher.js makes the sound). app.follow = {
//   match(clipId) -> Promise<{ ok, bpm, bars }>   find the loop's own tempo (its name, else by ear: the analysis on the
//       clip, repeated so a bar or two is enough) and follow the song from it; the toast says what it read, and Other
//       lengths opens the menu below
//   set(clipId, bpm | null)                       its own tempo is this; null: play it as recorded
//   menu(at, clipId)                              the whole-bar lengths it could be, and As recorded
//   can(clipId) -> null | why not }
// Each is one undo step by you.
import { beatsPerBar, clipSecs, warpBpm } from '../core/music.js';
import { barsOf, planFollow, readLoop, rides } from '../core/loops.js';
import { menu } from './arrange-kit.js';

const one = (x) => (Math.round(x * 10) / 10).toFixed(1);

export default function (app) {
  const { store, ui, engine } = app;
  const P = () => store.get();
  const secsOf = (c) => clipSecs(P(), c, c.length, c.start);
  // (a clip a hair longer or shorter than its file is the file)
  function secondsOf(c) { const a = P().assets?.[c.asset], s = secsOf(c), left = a ? a.duration - (+c.offset || 0) : s; return left > 0 && Math.abs(left - s) < 0.05 ? left : Math.min(s, left > 0 ? left : s); }

  function can(id) {
    const f = store.findClip(id);
    if (!f || f.clip.kind !== 'audio') return 'only a recording needs it';
    if (rides(P(), f.clip)) return 'the grid follows it already';
    if (f.clip.take) return 'a take was played to the song already';
    return null;
  }
  function set(id, bpm, { join = null, quiet = false, note = '' } = {}) {
    const f = store.findClip(id);
    if (!f) return { ok: false, error: 'that clip is gone' };
    let pl;
    try { pl = planFollow(P(), { track: f.track.id, clip: id, bpm }); } catch (e) { ui.toast(e.message, { kind: 'bad' }); return { ok: false, error: e.message }; }
    const r = store.dispatch(pl.ops, { by: 'you', label: bpm ? `match ${f.clip.name || f.track.name} to the tempo` : `${f.clip.name || f.track.name} as recorded`, ...(join ? { join } : {}) });
    if (!r.ok) ui.toast(r.error, { kind: 'bad' });
    else if (!quiet) ui.toast(`${note}${pl.summary}`, { kind: 'ok', ms: 7000, action: bpm ? { label: 'Other lengths', run: () => lengths(null, id) } : null });
    return r;
  }

  // its tempo by ear: the clip's audio again and again, 20 s of it, so the analysis has bars to count
  async function hear(c, secs) {
    const buf = await engine.assets.get(c.asset);
    if (!buf) return null;
    const sr = buf.sampleRate, a = Math.round((+c.offset || 0) * sr), n = Math.max(1, Math.min(buf.length - a, Math.round(secs * sr)));
    if (n < sr * 0.4) return null;
    const x = new Float32Array(Math.min(n, sr * 60)), g = 1 / buf.numberOfChannels;
    for (let k = 0; k < buf.numberOfChannels; k++) { const d = buf.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] += d[a + i] * g; }
    const times = Math.max(1, Math.ceil((20 * sr) / x.length)), mix = new Float32Array(x.length * times);
    for (let k = 0; k < times; k++) mix.set(x, k * x.length);
    const { analyzeAudio } = await import('../audio/analyze/client.js');
    const { result } = await analyzeAudio({ sr, mix });
    // (a loop in threes reads as 6/8; in a song in four its beat is the plain reading's)
    return ((P().meter[1] !== 8 && result.readings.find((r) => r.id === 'straight')) || result.readings[0])?.tempo || null;
  }

  async function match(id) {
    const why = can(id);
    if (why) { ui.toast(`Nothing to match: ${why}.`); return { ok: false, error: why }; }
    const c = store.findClip(id).clip, secs = secondsOf(c), p = P(), bpb = beatsPerBar(p.meter);
    const name = `${p.assets?.[c.asset]?.name || ''} ${c.name || ''}`;
    let read = readLoop(secs, { name, song: p.tempo, bpb });
    if (read?.from !== 'name') {
      let heard = null;
      try { heard = await hear(c, secs); } catch (e) { console.warn('follow: the tempo by ear', e); }
      if (!store.findClip(id)) return { ok: false, error: 'that clip is gone' };
      read = readLoop(secs, { heard, song: P().tempo, bpb }) || read;
    }
    if (!read) { ui.toast('No tempo found in it. Its own tempo is in the Inspector, under Clip.'); return { ok: false, error: 'no tempo found' }; }
    const how = read.from === 'name' ? 'Its name says' : read.from === 'ear' ? 'It plays at' : 'By its length it is';
    const r = set(id, read.bpm, { note: `${how} ${one(read.bpm)} BPM${read.bars ? ` (${read.bars} bar${read.bars === 1 ? '' : 's'})` : ''}. ` });
    return { ...r, bpm: read.bpm, bars: read.bars, from: read.from };
  }

  function lengths(at, id) {
    const f = store.findClip(id);
    if (!f) return;
    const c = f.clip, p = P(), bpb = beatsPerBar(p.meter), secs = secondsOf(c), now = warpBpm(c);
    const rows = barsOf(secs, { bpb, near: now || p.tempo }).slice(0, 5).sort((a, b) => a.bars - b.bars);
    const r = at || (() => { const x = app.arranger?.xOf?.(c.start) ?? 200, y = app.arranger?.yOf?.(f.track.id) ?? 200; return { x: Math.max(20, x + 20), y }; })();
    menu(r, [{ head: `${c.name || f.track.name} is` },
      ...rows.map((x) => ({ label: `${x.bars} bar${x.bars === 1 ? '' : 's'}`, sub: `${one(x.bpm)} BPM${now && Math.abs(x.bpm - now) < 0.05 ? ' ●' : ''}`, run: () => set(id, Math.round(x.bpm * 1e4) / 1e4) })),
      '-',
      { label: 'As recorded', sub: `its own speed${now ? '' : ' ●'}`, run: () => set(id, null) }]);
  }

  app.follow = { match, set, menu: lengths, can };
}
