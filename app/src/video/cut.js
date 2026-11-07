// The cut: which footage shows when, read off the song as it plays. Every audio clip that is heard (not muted, its
// track not muted or soloed out) whose recording has footage is a shot, over the clip's body (a take's tail shows too,
// unless the next take on its track has begun). Its picture is the footage at the same moment its sound was recorded:
// footage second = at + clip.offset + (song second - the clip's start second), where `at` is where the recording's
// first sample is in the footage (input/camera.js measures it, video/align.js). Audio clips play in seconds, so a
// tempo map changes nothing here. Pure, and the same cut for the studio's render (video/render.js) and for an agent
// cutting the files itself (video/export.js writes it as cut.json).
//
//   cutOf(project, footageOf, { from?, to? }) -> { seconds, sections, shots, segments }
//     footageOf(assetId) -> { id, at, seconds, width?, height? } | null      the footage behind a recording, or none
//     shots:    [{ id (the clip's), track, trackName, clip, clipName, footage, asset, from, to, src }]   song seconds
//               from..to, src: the footage second at `from`
//     segments: [{ from, to, layout, shots: [shot id] }]   back to back from 0 to `seconds`; layout 'none' (nothing
//               filmed plays there: a card), 'one', 'split' (two, side by side in track order), 'grid' (three or four;
//               past four, the first four by track order). The layout is a first cut's: the split for a double is
//               provisional (AJ, 2026-11-05: "decide later"). One film at one moment is one shot: two clips playing
//               the same footage at the same footage second (a split take: the guitar room's voice and guitar, one
//               performance filmed once) show it once, the first by track order
//     sections: [{ name, from, to, bar }]   the song's sections in seconds, for cutting on them
//
// The picture follows the sound (docs/research/SINGING-SHEET.md §5, §7.6): a vocal comped line by line cuts the singer
// at every line's join, to the take that sings that line, so the mouth always matches. One guard: no shot flashes for
// less than MIN_SHOT. A segment that short at a cut (a sliver of a take between two others, a gap where one take's
// tail meets the next) keeps the segment before it, its shots held on over the sliver (each one's `to` moved to the
// sliver's end, where its footage has picture there; where one hasn't, the sliver stays as it is). The first segment
// has nothing before it to keep and stays.
//   MIN_SHOT = 0.5                      seconds

import { beatToSec, beatsPerBar } from '../core/music.js';
import { clipTail, songEnd } from '../core/project.js';

const r4 = (x) => Math.round(x * 1e4) / 1e4;
export const LAYOUTS = { 0: 'none', 1: 'one', 2: 'split' };
export const MIN_SHOT = 0.5;
export const layoutOf = (n) => LAYOUTS[n] || 'grid';

export function cutOf(p, footageOf, { from = 0, to = null } = {}) {
  const sec = (b) => beatToSec(p, b);
  const end = to != null ? +to : sec(songEnd(p));
  const soloed = (p.tracks || []).some((t) => t.solo);
  const shots = [];
  (p.tracks || []).forEach((t, ti) => {
    if (t.mute || (soloed && !t.solo)) return;
    const clips = (t.clips || []).filter((c) => c.kind === 'audio' && c.asset && !c.mute).sort((a, b) => a.start - b.start);
    clips.forEach((c, i) => {
      const f = footageOf(c.asset);
      if (!f || !(f.seconds > 0)) return;
      const s0 = sec(c.start);
      // the body, and the tail too while nothing else on the track has begun
      const next = clips[i + 1];
      const bodyEnd = c.start + c.length - clipTail(c), whole = c.start + c.length;
      const b1 = next && next.start < whole ? Math.max(bodyEnd, next.start) : whole;
      let a = Math.max(s0, from), b = Math.min(sec(b1), end);
      // only where the footage has picture: footage second at + offset + (s - s0) within [0, seconds]
      const base = (+f.at || 0) + (+c.offset || 0) - s0;
      a = Math.max(a, -base); b = Math.min(b, f.seconds - base);
      if (b - a < 1 / 30) return;
      shots.push({ id: c.id, track: t.id, trackName: t.name || '', order: ti, clip: c.id, clipName: c.name || '', footage: f.id, asset: c.asset, from: r4(a), to: r4(b), src: r4(base + a), fsec: +f.seconds });
    });
  });
  // the segments: cut wherever a shot starts or ends
  const marks = new Set([from, end]);
  for (const s of shots) { marks.add(s.from); marks.add(s.to); }
  const ts = [...marks].filter((x) => x >= from && x <= end).sort((a, b) => a - b);
  const segments = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const a = ts[i], b = ts[i + 1];
    if (b - a < 1e-4) continue;
    // (the same film at the same moment, behind two clips: one performance, one shot)
    const at = (s) => s.src + (a - s.from), kept = [];
    for (const s of shots.filter((x) => x.from <= a + 1e-6 && x.to >= b - 1e-6).sort((x, y) => x.order - y.order || x.from - y.from)) {
      if (!kept.some((k) => k.footage === s.footage && Math.abs(at(k) - at(s)) < 1 / 60)) kept.push(s);
    }
    const on = kept.slice(0, 4);
    const ids = on.map((s) => s.id), layout = layoutOf(on.length);
    const last = segments[segments.length - 1];
    if (last && last.layout === layout && last.shots.join() === ids.join()) last.to = r4(b);
    else segments.push({ from: r4(a), to: r4(b), layout, shots: ids });
  }
  // no shot shorter than MIN_SHOT: a sliver keeps the shots before it, held on over it where their footage has picture
  const byId = new Map(shots.map((s) => [s.id, s]));
  for (let i = 1; i < segments.length; i++) {
    const g = segments[i], prev = segments[i - 1];
    if (g.to - g.from >= MIN_SHOT - 1e-9) continue;
    const held = prev.shots.map((id) => byId.get(id));
    if (!held.every((s) => s && s.src + (g.to - s.from) <= s.fsec + 1e-6)) continue;
    for (const s of held) s.to = r4(Math.max(s.to, g.to));
    prev.to = g.to;
    segments.splice(i, 1);
    // (the segment after it may be the one before it again: one segment)
    const nx = segments[i];
    if (nx && nx.layout === prev.layout && nx.shots.join() === prev.shots.join()) { prev.to = nx.to; segments.splice(i, 1); }
    i--;
  }
  const bpb = beatsPerBar(p.meter);
  const sections = (p.sections || []).slice().sort((a, b) => a.start - b.start)
    .map((s) => ({ name: s.name || '', from: r4(sec(s.start)), to: r4(sec(s.start + s.length)), bar: Math.round((s.start / bpb + 1) * 100) / 100 }));
  return { seconds: r4(end), sections, shots: shots.map(({ order, fsec, ...s }) => s), segments };
}
