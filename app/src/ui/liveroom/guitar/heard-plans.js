// @ts-check
// Words heard from singing, as plans [ui, pure; the singing sheet's stream C] (docs/research/SINGING-SHEET.md §3.2,
// §3.4). No DOM, no store, no IndexedDB: ./heard.js runs these on what input/words.js hears during a voice take and on
// the take's own audio, and dispatches what they plan. Node's unit tests read them as they are.
//
//   HEARD_LAG                 0.8 s: how long after the words are sung their phrase comes back from the recognizer
//                             (Chrome 156 gives no time per phrase; the doc's guess, to measure on AJ's Mac)
//   cleanHeard(text) -> text  a heard phrase as a line's words: one line of plain words, no brackets (never a chord or a
//                             mark), no full stop at the end, 200 characters at most; '' for nothing
//   beatAt(timeline, t) -> beat | null   timeline [{ t (performance.now ms), beat (song beats) }] in time order, read
//                             while the take ran: the beat at t, between two readings or a little past the last (the
//                             transport kept going at the song's tempo: bps), never before the first
//   partAt(p, beat) -> section | null    the song's part (p.sections) the beat is in
//   sheetSectionOf(p, part) -> sheet section id | null   the paper's section a part is sung from: room.parts[part].sheet,
//                             else the sheet section with the part's name (ui/liveroom/paper.js reads it the same way)
//   partsSung(p, take) -> [sheet section id]   the paper's sections a voice take sang, in time order: the parts its
//                             body (take: { start, length, ringing? | tail? } in song beats; the ring left out) covers
//                             by a beat or more, or half of a shorter part. A take that comes in a hair early (the
//                             recorder's lead) sang the part it came in for, not the one before it
//   wordless(p, sectionId) -> bool   the sheet section has a line with no words on it (a line of chords alone counts)
//   fileHeard(p, results, beatOf, { lag }) -> [{ text, at, beat, part, section }]   each result ({ text, at, start? }:
//                             input/words.js's) under the part the transport was in when it was sung: its start where
//                             the browser gave one, else its arrival less lag; beatOf(ms) -> song beat | null. A result
//                             with no beat, no part or no sheet section for its part keeps nulls (it's still kept, so
//                             a later paper can file it)
//   draftRows(p, sectionId, heard) -> [{ line, text }]   a sheet section's draft: the heard phrases of the first part (in
//                             time) that sang that section, one per line in order (one finished result is about one sung
//                             phrase, which is about one line); more phrases than lines are offered as new lines (line:
//                             null); fewer leave the last lines without a row. [] when nothing was heard there
//   planKeep(p, sectionId, rows) -> { ops, label, set, alts, added, same, full }   Keep, in one step by you: a line with
//                             no words gets the heard ones (sheet.line.set; its chords spread over them in order, a bar
//                             line's too); a line with words keeps them and gets the heard ones in its margin as an
//                             alternate (sheet.line.alts, the ones there kept with their authors) unless they're its words
//                             already, one of its alternates, or it has three (full); a row with no line is a new line
//                             at the end (sheet.line.add). Never a word typed over. Rows are read as they are now (the
//                             paper writes a fixed row's words back into it). ops [] when there's nothing to keep
//   timesOf(segments, p, { part, clip, sheetLines }) -> { [sheet line id]: beats } | null   the line times for one part
//                             from one voice take: core/liveroom/guitar/sing.js linesOf on the take's segments (input/
//                             hum.js hear(), seconds from the recording's first sample), the part placed by the clip
//                             (start in song beats, offset in seconds into the recording); nulls left out
//   planTimes(p, part, lines) -> ops   room.part.set { section: part, patch: { lines } } (whole: what was there for other
//                             lines is kept only where the take gave none), or [] when nothing changes

import { lineWords, isBars, barsOf, chordsOf, setWords, insertChord } from '../../../core/liveroom/sheet-text.js';
import { roomOf, sheetOf, ROOM_LIMITS } from '../../../core/liveroom/model.js';
import { linesOf } from '../../../core/liveroom/guitar/sing.js';
import { beatToSec } from '../../../core/music.js';

export const HEARD_LAG = 0.8;

export function cleanHeard(text) {
  let s = String(text ?? '').replace(/[[\]{}<>|]/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '').trim();
  if (s.length > ROOM_LIMITS.lineChars) s = s.slice(0, ROOM_LIMITS.lineChars).replace(/\s+\S*$/, '').trim();
  return s;
}

export function beatAt(timeline, t) {
  const tl = Array.isArray(timeline) ? timeline : [];
  if (!tl.length || !Number.isFinite(t) || t < tl[0].t) return null;
  for (let i = 1; i < tl.length; i++) {
    const a = tl[i - 1], b = tl[i];
    if (t <= b.t) return b.t > a.t ? a.beat + ((b.beat - a.beat) * (t - a.t)) / (b.t - a.t) : b.beat;
  }
  const last = tl[tl.length - 1], prev = tl.length > 1 ? tl[tl.length - 2] : null;
  // past the last reading: on at the rate the transport was going (a couple of seconds at most: it stopped)
  if (t - last.t > 3000) return null;
  const rate = prev && last.t > prev.t ? (last.beat - prev.beat) / (last.t - prev.t) : 0;
  return last.beat + rate * (t - last.t);
}

export function partAt(p, beat) {
  if (!Number.isFinite(beat)) return null;
  return (p?.sections || []).find((s) => beat >= s.start && beat < s.start + s.length) || null;
}

export function sheetSectionOf(p, part) {
  const sh = sheetOf(p);
  if (!sh) return null;
  const s = (p.sections || []).find((x) => x.id === part);
  if (!s) return null;
  const id = roomOf(p)?.parts?.[s.id]?.sheet;
  const sec = id ? sh.sections.find((x) => x.id === id) : sh.sections.find((x) => x.name === s.name);
  return sec ? sec.id : null;
}

export function partsSung(p, take) {
  const from = +take?.start, ring = Math.max(0, +(take?.ringing ?? take?.tail ?? 0) || 0);
  const to = from + Math.max(0, (+take?.length || 0) - ring);
  if (!Number.isFinite(from) || !(to > from)) return [];
  const ids = (p?.sections || [])
    .filter((s) => Math.min(to, s.start + s.length) - Math.max(from, s.start) >= Math.min(1, s.length / 2) - 1e-6)
    .sort((a, b) => a.start - b.start)
    .map((s) => sheetSectionOf(p, s.id))
    .filter(Boolean);
  return [...new Set(ids)];
}

export function wordless(p, sectionId) {
  const sec = sheetOf(p)?.sections.find((x) => x.id === sectionId);
  return !!sec && sec.lines.some((l) => !lineWords(l.text).trim());
}

export function fileHeard(p, results, beatOf, { lag = HEARD_LAG } = {}) {
  const out = [];
  for (const r of Array.isArray(results) ? results : []) {
    const text = cleanHeard(r?.text);
    if (!text) continue;
    const at = Number(r.at);
    const sung = Number.isFinite(r.start) ? r.start : at - lag * 1000;
    const b = typeof beatOf === 'function' ? beatOf(sung) : null;
    const beat = Number.isFinite(b) ? Math.round(b * 1000) / 1000 : null;
    const part = partAt(p, beat);
    out.push({ text, at, beat, part: part ? part.id : null, section: part ? sheetSectionOf(p, part.id) : null });
  }
  return out;
}

export function draftRows(p, sectionId, heard) {
  const sh = sheetOf(p);
  const sec = sh?.sections.find((x) => x.id === sectionId);
  if (!sec) return [];
  const mine = (Array.isArray(heard) ? heard : []).filter((x) => x && x.section === sectionId && x.text);
  if (!mine.length) return [];
  // (the first part that sang it: the two choruses of a whole-song pass are the same words twice)
  const parts = [...new Set(mine.map((x) => x.part))];
  const first = parts.map((id) => ({ id, at: Math.min(...mine.filter((x) => x.part === id).map((x) => (Number.isFinite(x.beat) ? x.beat : Infinity))) })).sort((a, b) => a.at - b.at)[0].id;
  const phrases = mine.filter((x) => x.part === first).sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0) || a.at - b.at);
  return phrases.map((x, i) => ({ line: i < sec.lines.length ? sec.lines[i].id : null, text: x.text }));
}

const same = (a, b) => norm(a) === norm(b);
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();

// the heard words under a line's chords: with words already there, each chord on its syllable (setWords); a line of
// chords alone (New verse's, or bars) gets them spread over the words in order
export function wordsUnder(text, words) {
  const w = cleanHeard(words);
  if (!w) return String(text ?? '');
  if (!isBars(text) && lineWords(text).trim()) return setWords(text, w);
  const syms = isBars(text) ? (barsOf(text) || []).flat() : chordsOf(text).map((c) => c.sym);
  if (!syms.length) return w;
  const starts = [];
  for (const m of w.matchAll(/\S+/g)) starts.push(m.index ?? 0);
  let out = w;
  syms.forEach((sym, k) => { out = insertChord(out, starts[Math.min(starts.length - 1, Math.floor((k * starts.length) / syms.length))], sym); });
  // (a line past 200 characters with its chords back: the words cut until it fits)
  if (out.length > ROOM_LIMITS.lineChars) return wordsUnder(text, w.split(' ').slice(0, -1).join(' '));
  return out;
}

export function planKeep(p, sectionId, rows) {
  const sh = sheetOf(p);
  const sec = sh?.sections.find((x) => x.id === sectionId);
  const res = { ops: /** @type {any[]} */ ([]), label: '', set: 0, alts: 0, added: 0, same: 0, full: 0 };
  if (!sec) return res;
  res.label = `Words for ${sec.name}`;
  for (const row of Array.isArray(rows) ? rows : []) {
    const text = cleanHeard(row?.text);
    if (!text) continue;
    const line = row.line ? sec.lines.find((l) => l.id === row.line) : null;
    if (!line) {
      if (row.line) continue;   // (a line taken out since the draft: its words aren't put back somewhere else)
      res.ops.push({ type: 'sheet.line.add', section: sec.id, line: { text } });
      res.added++;
      continue;
    }
    if (!lineWords(line.text).trim()) {
      res.ops.push({ type: 'sheet.line.set', section: sec.id, line: line.id, patch: { text: wordsUnder(line.text, text) } });
      res.set++;
      continue;
    }
    // (words typed there are never written over: the heard ones go in the margin)
    const alts = Array.isArray(line.alts) ? line.alts : [];
    if (same(lineWords(line.text), text) || alts.some((a) => same(a.text, text))) { res.same++; continue; }
    if (alts.length >= ROOM_LIMITS.lineAlts) { res.full++; continue; }
    res.ops.push({ type: 'sheet.line.alts', section: sec.id, line: line.id, alts: [...alts.map((a) => ({ text: a.text })), { text }] });
    res.alts++;
  }
  return res;
}

export function timesOf(segments, p, { part, clip, sheetLines }) {
  const s = (p?.sections || []).find((x) => x.id === part);
  const ids = Array.isArray(sheetLines) ? sheetLines : [];
  if (!s || !clip || !ids.length) return null;
  // the part's first beat, in seconds from the recording's first sample: the clip's start sits at its offset
  const from = (+clip.offset || 0) + beatToSec(p, s.start) - beatToSec(p, clip.start);
  const spb = (beatToSec(p, s.start + s.length) - beatToSec(p, s.start)) / s.length;
  const got = linesOf(segments, ids.length, { from, length: s.length, spb });
  if (!got) return null;
  const out = {};
  got.forEach((b, i) => { if (b != null) out[ids[i]] = b; });
  return Object.keys(out).length ? out : null;
}

export function planTimes(p, part, lines) {
  if (!lines || !Object.keys(lines).length) return [];
  const sid = sheetSectionOf(p, part);
  const sec = sid ? sheetOf(p)?.sections.find((x) => x.id === sid) : null;
  if (!sec) return [];
  const had = roomOf(p)?.parts?.[part]?.lines || {};
  // in the section's order: the take's time for each line it found; an older time kept for a line it didn't, while
  // it still falls between its neighbours (so the times always run forward)
  const ids = sec.lines.map((l) => l.id);
  const next = {};
  let last = -Infinity;
  ids.forEach((id, i) => {
    let t = Number.isFinite(lines[id]) ? lines[id] : null;
    if (t == null && Number.isFinite(had[id])) {
      const after = ids.slice(i + 1).map((k) => lines[k]).find((x) => Number.isFinite(x));
      if (had[id] > last && (after == null || had[id] < after)) t = had[id];
    }
    if (t != null && t >= last) { next[id] = t; last = t; }
  });
  const key = (m) => JSON.stringify(Object.keys(m).sort().map((k) => [k, m[k]]));
  if (!Object.keys(next).length || key(next) === key(had)) return [];
  return [{ type: 'room.part.set', section: part, patch: { lines: next } }];
}
