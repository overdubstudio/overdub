// @ts-check
// The drummer's grids and small plans [core; the guitar room's DRUMMER stream] (docs/research/GUITAR-ROOM.md §2.2,
// §2.7; design/mock/guitar-room-2/ shot 03d, the drummer's book). Pure: what the riser's cards and the book draw (a
// groove's bar as rows of steps), what a click on a step makes of a card's bar, the riser's cards as the song
// holds them, the book's shelves, the tempo and a tap. beats.js holds the song's beats and their plans (its exports are
// frozen); this file is the drummer stream's own, beside it.
//
//   RISER_MAX = 5                    the cards the riser holds (the song may keep up to model.js ROOM_LIMITS.pins)
//   STEPS = 16                       a 4/4 bar's steps
//   stepsOf(groove, { bpb }) -> n    a bar's steps in the groove's own meter (./steps.js): sixteenths, 16 in 4/4 and 12 in
//                                    3/4 and 6/8; a groove in triplets three to a beat, 12 in 4/4 and 9 in 3/4
//   rowsOf(groove, { bpb }) -> [{ row, label, cells: number[steps] }]   a groove's first bar, a row per piece it plays,
//                                    cymbals at the top, the kick at the foot; a cell 0 (rest), 1 (a hit), 2 (an accent)
//   miniOf(groove, { bpb }) -> { top, snare, kick }   three rows of steps for a card's little picture (the top: whichever
//                                    cymbal keeps time)
//   stepped(groove, row, step, { bpb }) -> hits [{ t, row, v }]   the groove's first bar as a card keeps it (pins[].hits)
//                                    with one step turned: a rest takes a hit, a hit an accent, an accent goes
//   stepAt(groove, into, { bpb }) -> 0.. | null   the step of the groove's bar heard `into` beats after the drummer
//                                    began, the song's bars bpb long: each plays the top of a bar of the groove
//                                    (beats.js), so a 4/4 card in 3/4 lights its first twelve steps; null when nothing of the
//                                    bar is left (a 3/4 card's in 4/4) or before the start
//   riserOf(p) -> [{ id, groove, name, label, edited, g }]   the riser's cards (beats.js DEFAULT_PINS when the song has
//                                    none), each with its groove (g, null when the book has no such groove)
//   shortName(name) -> string        a card's name from a groove's ("Double-kick gallop" -> "Double-kick gallop" cut to
//                                    the first two words and 12 letters, as the second mock had them)
//   nextPinId(pins) -> 'p<n>'        a new card's id, past every id given (the caller adds the ids the song's beats
//                                    still name, so a part's 'pin:<id>' never comes to mean another card)
//   shelves(place) -> [{ id, name, blurb, tempo, parts: [{ part, label, grooves }] }]   the book's styles, the room's own
//                                    shelves first (the metal club's: modern metal, metal, extreme, punk, rock), then
//                                    the library's order
//   TEMPO = { lo: 40, hi: 260 }      the drummer's range (the guide's own)
//   planTempo(p, bpm) -> { ops, label, bpm, error? }   project.set { tempo } (refused once a take is in: the takes were
//                                    played at the tempo they were played at)
//   tapTempo(times) -> bpm | null    four taps or more (ms), steady within 8 %, to a whole BPM in TEMPO
//   hasTakes(p) -> bool              any audio clip on the song's tracks
//   METERS = [[4, 4], [3, 4], [6, 8]]   the meters the drummer's plate offers, in the order a press goes round them
//   planMeter(p, meter) -> { ops, label, meter, cards, error? }   project.set { meter } (refused once the song has a
//                                    part or a take: their bars were laid out in the meter they have; the guide follows
//                                    the meter by itself, beats.js); meter: [n, d], 'n/d', or 'next' (the one after
//                                    this). In the front room, with the riser one of its sets as written
//                                    (acoustic.js ACOUSTIC_PINS_BY_METER), the same step puts the new meter's cards on
//                                    it: a room.set { pins, beat? } after the project.set (the riser's beat on a card
//                                    goes to the card in its place, else the guide), so one undo puts both back;
//                                    cards: true then. A riser you changed keeps your cards
//   meterName(meter) -> '3/4'

import { library, PART_LABEL } from '../../grooves.js';
import { beatsPerBar, validMeter } from '../../music.js';
import { roomOf } from '../model.js';
import { DEFAULT_PINS, GUIDE_ID, grooveOfBeat } from './beats.js';
import { ACOUSTIC_PINS_BY_METER, acousticPins } from './acoustic.js';
import { STEPS, stepsOf } from './steps.js';

export const RISER_MAX = 5;
export { STEPS, stepsOf };
export const TEMPO = Object.freeze({ lo: 40, hi: 260 });
const EPS = 1e-6;
const r4 = (x) => Math.round(x * 10000) / 10000;

// cymbals first (the hand that keeps time), then the snare's family, the toms high to low, the kick last
const ORDER = ['china', 'splash', 'crash', 'crash2', 'ride', 'ride2', 'bell', 'open', 'hat', 'pedal', 'snare', 'rim', 'stick', 'xstick', 'clap', 'tom1', 'tom2', 'tom3', 'tom4', 'floor', 'floor2', 'lofloor', 'kick2', 'kick'];
const TOPS = ['hat', 'open', 'ride', 'ride2', 'bell', 'crash', 'crash2', 'china', 'splash'];
const LABEL = { hat: 'Hat', open: 'Open hat', pedal: 'Pedal', ride: 'Ride', ride2: 'Ride 2', bell: 'Bell', crash: 'Crash', crash2: 'Crash 2', china: 'China', splash: 'Splash', snare: 'Snare', rim: 'Rim', stick: 'Stick', xstick: 'Stick', clap: 'Clap', tom1: 'Tom 1', tom2: 'Tom 2', tom3: 'Tom 3', tom4: 'Tom 4', floor: 'Floor', floor2: 'Floor 2', lofloor: 'Floor', kick: 'Kick', kick2: 'Kick 2' };
const rank = (row) => { const i = ORDER.indexOf(row); return i < 0 ? ORDER.indexOf('pedal') + 0.5 : i; };
const cellOf = (v) => (v >= 0.95 ? 2 : 1);
const bpbOf = (g, bpb) => bpb || beatsPerBar(g?.meter || [4, 4]);
// a hit's step in the bar, or -1 off the bar
const stepOf = (t, bpb, n) => { const k = Math.round((t / bpb) * n); return t < bpb - EPS && k < n ? k : -1; };

export function rowsOf(g, { bpb = 0 } = {}) {
  const B = bpbOf(g, bpb), N = stepsOf(g, { bpb: B }), rows = new Map();
  for (const x of g?.hits || []) {
    const k = stepOf(x.t, B, N);
    if (k < 0 || typeof x.row !== 'string') continue;
    if (!rows.has(x.row)) rows.set(x.row, Array(N).fill(0));
    const r = rows.get(x.row);
    r[k] = Math.max(r[k], cellOf(x.v));
  }
  // (every bar shows a cymbal, the snare and the kick, so a step can always be added on them)
  if (![...rows.keys()].some((r) => TOPS.includes(r))) rows.set('hat', Array(N).fill(0));
  for (const row of ['snare', 'kick']) if (!rows.has(row)) rows.set(row, Array(N).fill(0));
  return [...rows.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([row, cells]) => ({ row, label: LABEL[row] || row[0].toUpperCase() + row.slice(1), cells }));
}

export function miniOf(g, { bpb = 0 } = {}) {
  const B = bpbOf(g, bpb), N = stepsOf(g, { bpb: B }), out = { top: Array(N).fill(0), snare: Array(N).fill(0), kick: Array(N).fill(0) };
  const count = new Map();
  for (const x of g?.hits || []) if (TOPS.includes(x.row) && stepOf(x.t, B, N) >= 0) count.set(x.row, (count.get(x.row) || 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'hat';
  for (const x of g?.hits || []) {
    const k = stepOf(x.t, B, N);
    if (k < 0) continue;
    // (roll: a brush kit's swirl on the snare, the front room's cards: guides.js)
    const r = x.row === top ? 'top' : ['snare', 'rim', 'clap', 'stick', 'roll'].includes(x.row) ? 'snare' : ['kick', 'kick2'].includes(x.row) ? 'kick' : null;
    if (r) out[r][k] = Math.max(out[r][k], cellOf(x.v));
  }
  return out;
}

export function stepped(g, row, step, { bpb = 0 } = {}) {
  const B = bpbOf(g, bpb), N = stepsOf(g, { bpb: B });
  const bar = (g?.hits || []).filter((x) => x.t < B - EPS && typeof x.row === 'string').map((x) => ({ t: r4(x.t), row: x.row, v: r4(Math.max(0.05, Math.min(1, x.v))) }));
  const at = (x) => x.row === row && stepOf(x.t, B, N) === step;
  const here = bar.filter(at);
  let out;
  if (!here.length) out = [...bar, { t: r4((step * B) / N), row, v: 0.8 }];
  else if (here.every((x) => x.v < 0.95)) out = bar.map((x) => (at(x) ? { ...x, v: 1 } : x));
  else out = bar.filter((x) => !at(x));
  return out.sort((a, b) => a.t - b.t || a.row.localeCompare(b.row)).slice(0, 256);
}

export function stepAt(g, into, { bpb = 0 } = {}) {
  if (!(into >= 0)) return null;
  const B = bpbOf(g, 0), t = into % (bpb || B);
  return t < B - EPS ? Math.floor((t / B) * stepsOf(g) + EPS) : null;
}

export const shortName = (name) => String(name || 'Beat').split(/[,:(]/)[0].trim().split(/\s+/).slice(0, 2).join(' ').slice(0, 12).trim() || 'Beat';

export function riserOf(p) {
  const pins = Array.isArray(roomOf(p)?.pins) && roomOf(p).pins.length ? roomOf(p).pins : DEFAULT_PINS;
  return pins.map((x) => {
    const g = grooveOfBeat(p, `pin:${x.id}`) || grooveOfBeat(p, x.groove);
    const base = grooveOfBeat(p, x.groove);
    return { id: x.id, groove: x.groove, name: x.name || shortName(base?.name), label: base?.name || x.groove, edited: Array.isArray(x.hits), g };
  });
}

export function nextPinId(pins) {
  let n = 0;
  for (const x of pins || []) { const m = /^p(\d+)$/.exec(x?.id || ''); if (m) n = Math.max(n, Number(m[1])); }
  return `p${n + 1}`;
}

const FIRST = { metal: ['modernmetal', 'metal', 'extreme', 'punk', 'rock'], basement: ['punk', 'rock', 'metal', 'extreme'], bluesbar: ['shuffle', 'rock', 'jazz', 'country'], latekitchen: ['neosoul', 'lofi', 'gospel', 'motown'] };
const SHELVES = new Map();
export function shelves(place = 'metal') {
  const first = FIRST[place] || FIRST.metal;
  if (SHELVES.has(first)) return SHELVES.get(first);
  const L = library();
  const order = [...first.map((id) => L.styles.find((s) => s.id === id)).filter(Boolean), ...L.styles.filter((s) => !first.includes(s.id))];
  SHELVES.set(first, order.map((s) => ({
    id: s.id, name: s.name, blurb: s.blurb || '', tempo: s.tempo || null,
    parts: ['intro', 'verse', 'chorus', 'bridge', 'half', 'fill', 'ending'].map((part) => ({ part, label: part === 'fill' ? 'Fills' : part === 'ending' ? 'Endings' : PART_LABEL[part], grooves: s.grooves.filter((g) => g.part === part) })).filter((x) => x.grooves.length),
  })));
  return SHELVES.get(first);
}

export const hasTakes = (p) => (p?.tracks || []).some((t) => (t.clips || []).some((c) => c.kind === 'audio'));

export function planTempo(p, bpm) {
  const now = +p?.tempo || 120, to = Math.max(TEMPO.lo, Math.min(TEMPO.hi, Math.round(+bpm)));
  if (!Number.isFinite(to)) return { ops: [], label: '', bpm: now, error: 'That isn’t a tempo.' };
  if (to === now) return { ops: [], label: '', bpm: now };
  if (hasTakes(p)) return { ops: [], label: '', bpm: now, error: 'The tempo’s set once there’s a take.' };
  return { ops: [{ type: 'project.set', patch: { tempo: to } }], label: `Tempo ${to}`, bpm: to };
}

export function tapTempo(times) {
  const t = (times || []).filter(Number.isFinite).slice(-6);
  if (t.length < 4) return null;
  const iv = t.slice(1).map((x, i) => x - t[i]);
  const m = iv.reduce((a, b) => a + b, 0) / iv.length;
  if (!(m > 0) || iv.some((x) => Math.abs(x - m) / m > 0.08)) return null;
  return Math.max(TEMPO.lo, Math.min(TEMPO.hi, Math.round(60000 / m)));
}

export const METERS = Object.freeze([Object.freeze([4, 4]), Object.freeze([3, 4]), Object.freeze([6, 8])]);
export const meterName = (m) => (validMeter(m) ? `${m[0]}/${m[1]}` : '4/4');
export function planMeter(p, meter) {
  const now = validMeter(p?.meter) ? p.meter : [4, 4];
  const i = METERS.findIndex((m) => m[0] === now[0] && m[1] === now[1]);
  const to = meter === 'next' ? METERS[(i + 1) % METERS.length]
    : typeof meter === 'string' ? meter.split('/').map(Number) : meter;
  const out = (ops, extra = {}) => ({ ops, label: ops.length ? `Meter ${meterName(to)}` : '', meter: ops.length ? [...to] : now, ...extra });
  if (!validMeter(to)) return out([], { error: 'That isn’t a meter.' });
  if (to[0] === now[0] && to[1] === now[1]) return out([]);
  if (hasTakes(p)) return out([], { error: 'The meter’s set once there’s a take.' });
  if ((p?.sections || []).length) return out([], { error: 'The meter’s set before the first part.' });
  const ops = /** @type {any[]} */ ([{ type: 'project.set', patch: { meter: [to[0], to[1]] } }]);
  const cards = cardsFor(p, to);
  if (cards) ops.push({ type: 'room.set', patch: cards });
  return out(ops, { cards: !!cards });
}
// The front room's cards for the new meter: { pins, beat? }, or null (another place, a riser you changed, a meter the
// front room has no cards for, or the cards already there)
const cardKey = (x) => JSON.stringify([x.id, x.groove, x.name ?? null, x.hits ?? null]);
const sameCards = (a, b) => a.length === b.length && a.every((x, i) => cardKey(x) === cardKey(b[i]));
function cardsFor(p, to) {
  const room = roomOf(p);
  if (room?.place !== 'acoustic') return null;
  const next = acousticPins(to);
  const was = Array.isArray(room.pins) ? room.pins : [];
  const from = Object.values(ACOUSTIC_PINS_BY_METER).find((set) => sameCards(was, set)) || (was.length ? null : []);
  if (!next || !from || sameCards(was, next)) return null;
  const patch = { pins: next.map((x) => ({ ...x })) };
  // (the riser's beat on one of the old cards, by its pin or its groove: the card in the same place, else the guide)
  const beat = room.beat;
  const i = typeof beat === 'string' ? from.findIndex((x) => beat === `pin:${x.id}` || beat === x.groove) : -1;
  if (i >= 0) {
    const n = next[i];
    const b = !n ? GUIDE_ID : beat.startsWith('pin:') ? `pin:${n.id}` : n.groove;
    if (b !== beat) patch.beat = b;
  }
  return patch;
}
