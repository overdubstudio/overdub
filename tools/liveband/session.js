// A sim run (tools/liveband/sim.js) as the session the host would have kept (CONTRACT.md "Session"), and what song.js
// makes of it, printed the way a producer reads a chart.
//   node tools/liveband/session.js [--brain plain] [--scene funk-vamp,...] [--score] [--measure] [--wav DIR] [--full] [--audio]
//     --score: the song bar by bar; --measure: render it and say each section's loudness; --audio: your take as a recording
import { pathToFileURL } from 'node:url';
import { rigFor } from '../../app/src/core/liveband/rigs.js';

export function toSession(run, { player = 'keys', light = true, bars = null } = {}) {
  const parts = ['drums', 'bass', 'keys', 'guitar'], end = Math.min(run.end, bars ? bars * 4 : run.done != null ? run.done + 4 : run.scene.bars * 4), rig = rigFor(run.scene.style, { player, light });
  const cut = (ns) => ns.filter((n) => n.t < end).map(({ p, t, d, v }) => ({ p, t: Math.max(0, t), d, v }));
  return { style: run.scene.style, seed: 1, meter: [4, 4], key: run.scene.key, tempo: run.tempo.filter((x) => x.beat < end).map(({ beat, bpm }) => ({ beat, bpm })), length: end, rig,
    player: { kind: 'notes', notes: cut(run.you), sound: { device: rig.you.device, params: rig.you.params } },
    band: Object.fromEntries(parts.map((p) => [p, cut(run.notes.filter((n) => n.part === p))])), log: JSON.parse(JSON.stringify(run.log)) };
}

// The same session with your part as a recording: rendered dry on the session's own tempo, so cuts can be checked against it
export async function asAudio(session, { sr = 48000 } = {}) {
  const { renderSong } = await import('../../app/src/engine/node/render.js'), { createProject } = await import('../../app/src/core/project.js');
  let sec = 0; const at = session.tempo.map((x, i, a) => { if (i) sec += (x.beat - a[i - 1].beat) * 60 / a[i - 1].bpm; return { beat: x.beat, sec, bpm: x.bpm }; }), last = at[at.length - 1];
  const map = at.length > 1 ? { tempoMap: { anchors: [...at.map(({ beat, sec: s }) => ({ beat, sec: s })), { beat: last.beat + 4, sec: last.sec + 240 / last.bpm }] } } : {};
  const r = renderSong(createProject({ tempo: at[0].bpm, ...map, tracks: [{ id: 't_you', name: 'You', kind: 'instrument', instrument: { device: 'core.guitar', params: {} }, inserts: [], gain: -4, pan: 0, clips: [{ id: 'c_y', kind: 'notes', start: 0, length: session.length, by: 'you', notes: session.player.notes.map((n, i) => ({ id: 'n' + (i + 1).toString(36), ...n })) }] }] }), { from: 0, to: session.length, tail: 1, sr });
  const asset = 'a_take1', assets = { [asset]: { sr, channels: [r.channels[0]] } };
  return { session: { ...session, rig: rigFor(session.style, { player: 'audio' }), player: { kind: 'audio', asset, start: 0, length: session.length, offset: 0, assetInfo: { sr, duration: r.length / sr, channels: 1 } } }, assets };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (k, d = null) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] == null ? true : process.argv[i + 1]; };
  const { loadBrain, simulate, score } = await import('./sim.js'), { scenes } = await import('./scenes.js'), { hidden } = await import('./hidden.js'), { sessionToSong } = await import('../../app/src/core/liveband/song.js');
  const create = await loadBrain(String(arg('brain', 'brain'))), only = arg('scene') ? String(arg('scene')).split(',') : null;
  for (const scene of [...scenes(only), ...hidden(only)]) {
    let session = toSession(simulate(create, scene), { light: !arg('full'), player: arg('audio') ? 'audio' : 'keys' }), assets = null;
    if (arg('audio')) ({ session, assets } = await asAudio(session));
    const { project: p, summary, plan } = sessionToSong(session, { seed: 1, assets });
    console.log(`\n### ${scene.id} (${scene.style}): ${plan.bars} bars, ${plan.seconds.toFixed(0)} s at ${p.tempo} BPM\n  ${summary.join('\n  ')}`);
    for (const s of plan.sections) console.log(`  ${String(s.bar).padStart(3)}  ${s.name.padEnd(12)} ${String(s.bars).padStart(2)} bars  from ${s.from.length ? s.from.map((x) => x.join('-')).join(', ') : 'the band'}  ${s.chords.join(' ')}`);
    if (arg('score')) {
      const notes = [], you = [];
      for (const t of p.tracks) for (const c of t.clips) if (c.notes) for (const n of c.notes) { const o = { ...n, t: n.t + c.start, part: { Drums: 'drums', Bass: 'bass', Keys: 'keys', Guitar: 'guitar' }[t.name] }; if (t.name === 'You') you.push(o); else if (o.part) notes.push(o); }
      console.log(score({ scene: { bars: plan.bars - 2 }, you, notes, chart: plan.chords, states: [] }));
    }
    if (arg('measure') || arg('wav')) {
      const { renderSong } = await import('../../app/src/engine/node/render.js'), { measure, lufs } = await import('../../app/src/audio/measure.js');
      const r = renderSong(p, { from: 0, to: plan.bars * 4, tail: 2, assets }), { beatToSec } = await import('../../app/src/core/music.js'), m = measure(r);
      const warn = r.warnings.filter((w) => !/amp\./.test(w.device || '')); if (warn.length) console.log('  warnings:', warn.map((w) => w.message).join('; '));
      console.log(`  ${m.lufs} LUFS, true peak ${m.truePeak}, side ${m.sideDb}, bands ${Object.values(m.bands).map((x) => Math.round(x)).join(' ')}\n  ${plan.sections.map((s) => { const cut = (b) => Math.min(r.length, Math.round(beatToSec(p, b * 4) * r.sr)); return `${s.name} ${lufs({ sr: r.sr, channels: r.channels.map((c) => c.subarray(cut(s.bar - 1), cut(s.bar - 1 + s.bars))) }).toFixed(1)}`; }).join('  ')}`);
      if (arg('wav')) { const { encodeWav } = await import('../../app/src/engine/node/io.js').catch(() => ({})); if (encodeWav) (await import('node:fs')).writeFileSync(`${arg('wav')}/${scene.id}-song.wav`, encodeWav(r)); }
    }
  }
}
