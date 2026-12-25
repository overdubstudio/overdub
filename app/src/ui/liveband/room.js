// The Band room, drawn [ui] (index.js is the session behind it). Top to bottom: the sound of it (style, key, tempo, what
// you play); the chord the band hears, big, with the bar and how hard everyone is playing; the four players, each drawn
// as the instrument they're on; the line you talk to them on; and what you can play with your hands.
//
// Everything that moves is a note. A drum lights when it's hit, a string shakes while it sounds, at the moment you hear
// it (the note's own audio time, less the way to the speakers), so when a player lays out nothing moves. What a player
// says they're doing is the brain's own word for it. A direction says the bar it was asked for, never that it worked.
import { h, css, canvas, tok, clamp, byline } from '../dom.js';
import { keyLabel, noteName } from '../../core/music.js';
import { isMinorKey, parseChord } from '../../core/jam.js';
import { PARTS, summarize } from '../../core/liveband/host.js';
import { padsFor, leadNotes } from './player.js';
import { TAPS } from './index.js';

export const STYLES = {
  funk: { label: 'Funk', key: { root: 'E', scale: 'minor' }, tempo: 98 }, neosoul: { label: 'Neo-soul', key: { root: 'Eb', scale: 'major' }, tempo: 78 }, rock: { label: 'Rock', key: { root: 'A', scale: 'major' }, tempo: 122 }, blues: { label: 'Blues', key: { root: 'A', scale: 'blues' }, tempo: 84 },
  pop: { label: 'Pop', key: { root: 'G', scale: 'major' }, tempo: 104 }, lofi: { label: 'Lo-fi', key: { root: 'D', scale: 'minor' }, tempo: 80 }, jazz: { label: 'Jazz', key: { root: 'F', scale: 'major' }, tempo: 132 }, reggae: { label: 'Reggae', key: { root: 'G', scale: 'minor' }, tempo: 76 },
};
const ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NAMES = { drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar' }, INK = { drums: '--c-1', bass: '--c-5', keys: '--c-4', guitar: '--c-2' };
const put = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function mountRoom(root, app, band) {
  const { B, E } = band._, still = matchMedia('(prefers-reduced-motion: reduce)');
  css('liveband', CSS);
  root.classList.add('lb');
  const inks = Object.fromEntries(PARTS.map((p) => [p, tok(INK[p])])), ink = { line: tok('--line-2'), dim: tok('--line'), text: tok('--text'), t3: tok('--text-3'), human: tok('--human'), go: tok('--accent') }, bg = tok('--bg');
  const playing = () => ['count', 'playing', 'ringing'].includes(B.mode);

  /* ---- the head: how it will sound */
  const field = (label, el) => h('label.lb-f', h('span', label), el);
  const style = h('select.lb-sel', { 'aria-label': 'Style', onchange: () => { const s = style.value; if (playing()) band.tell({ do: 'style', style: s }); else band.set({ style: s }); } }, Object.entries(STYLES).map(([id, s]) => h('option', { value: id }, s.label)));
  const keyTo = () => { const k = { root: rootSel.value, scale: scale.value }; if (playing()) band.tell({ do: 'key', key: k }); band.set({ key: k }); };
  const rootSel = h('select.lb-sel', { 'aria-label': 'Key', onchange: keyTo }, ROOTS.map((r) => h('option', { value: r }, r)));
  const scale = h('select.lb-sel', { 'aria-label': 'Major, minor or blues', onchange: keyTo }, ['major', 'minor', 'blues', 'dorian', 'mixolydian'].map((s) => h('option', { value: s }, s)));
  const tempo = h('input.lb-num', { type: 'number', min: 50, max: 200, step: 1, 'aria-label': 'Tempo, BPM', onchange: () => { const n = +tempo.value; if (playing()) band.tell({ do: 'tempo', bpm: clamp(n, 50, 200) }); band.set({ tempo: n }); }, onkeydown: (e) => { if (e.key === 'Enter') tempo.blur(); } });
  const tapB = h('button.btn.lb-tap', { type: 'button', title: 'Tap the speed you want, three times or more', onpointerdown: (e) => { const n = band.tapTempo(e.timeStamp); if (n > 2 && playing()) band.tell({ do: 'tempo', bpm: B.tempo }); }, onclick: (e) => { if (e.detail === 0) band.tapTempo(performance.now()); } }, 'Tap');
  const sound = h('select.lb-sel', { 'aria-label': 'What your pads and keys sound like', onchange: () => band.set({ sound: sound.value }) }, h('option', { value: 'guitar' }, 'Guitar'), h('option', { value: 'keys' }, 'Keys'));
  const head = h('header.lb-head', field('Style', style), h('div.lb-f', h('span', 'Key'), h('div.lb-pair', rootSel, scale)), h('div.lb-f', h('span', 'Tempo'), h('div.lb-pair', tempo, tapB)), field('Your sound', sound));

  /* ---- now: the chord, the bar, how hard */
  const chord = h('div.lb-chord.num'), chordLab = h('div.lb-lab', 'The band hears'), next = h('div.lb-next'), then = h('div.lb-then.num'), thenLab = h('div.lb-lab'), heardDot = h('i'), heardT = h('span'), heard = h('div.lb-heard', heardDot, heardT), bar = h('div.lb-bar.num'), barLab = h('div.lb-lab', 'Bar');
  const lamps = h('div.lb-lamps', { 'aria-hidden': 'true' }, [0, 1, 2, 3].map(() => h('i'))), energy = h('i'), energyBox = h('div.lb-energy', { role: 'meter', 'aria-label': 'Energy', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span.lb-lab', 'Energy'), h('div.lb-energy-t', energy)), sect = h('div.lb-sect');
  const stopB = h('button.btn.btn-rec.lb-stop', { type: 'button', onclick: () => band.stop() }, 'Stop', h('kbd', 'Space'));
  const now = h('section.lb-now', { 'aria-label': 'What the band hears' }, h('div.lb-now-chord', chordLab, chord, heard), h('div.lb-now-next', thenLab, then, next), h('div.lb-now-bar', barLab, h('div.lb-bar-row', bar, lamps), sect), energyBox, stopB);

  /* ---- before and after */
  const startB = h('button.btn.btn-go.lb-start', { type: 'button', onclick: () => (B.guitar.open ? band.listen() : band.start()) }, 'Start the band'), plugB = h('button.btn', { type: 'button', onclick: () => run(plugB, band.guitar.open) }, 'Plug in a guitar'), countB = h('button.btn', { type: 'button', onclick: () => (B.guitar.open ? band.start() : band.listen()) }, 'Count it in by playing'), standB = h('button.btn', { type: 'button', onclick: () => band.start({ standIn: true }) }, 'Hear it with a stand-in');
  const helloT = h('h2.disp'), helloP = h('p');
  const hello = h('section.lb-hello', h('div', helloT, helloP), h('div.lb-acts', startB, plugB, countB, standB), h('p.lb-small', 'The stand-in is a script, not a person: it plays 32 bars so you can hear the band react. Play anything and it steps out.'));
  const songB = h('button.btn.btn-go', { type: 'button', onclick: () => run(songB, band.makeSong) }, 'Make it a song'), planEl = h('div.lb-plan', { role: 'list', 'aria-label': 'The song this makes' }), told = h('p.lb-told'), playB = h('button.btn', { type: 'button', onclick: () => band.replay() }, 'Play it back'), rawB = h('button.btn', { type: 'button', onclick: () => run(rawB, band.keepRaw) }, 'Keep the raw jam as tracks'), againB = h('button.btn', { type: 'button', onclick: () => band.start() }, 'Go again');
  const sumT = h('h2.disp'), sumP = h('p');
  const after = h('section.lb-after', h('div', sumT, sumP), planEl, told, h('div.lb-acts', songB, playB, rawB, againB), h('p.lb-small', 'The song opens and plays. The one on screen goes to Recent songs.'));
  // the shelf: the jams before this one, a press from being the one in the room again
  const jamsT = h('p.lb-small'), jamsL = h('ul.lb-jams-l'), jamsEl = h('section.lb-jams', { 'aria-label': 'Your last jams' }, h('h3.lb-lab', 'Your last jams'), jamsL, jamsT);
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
  let jamsSig = '';
  function drawJams(m) {
    const js = ['idle', 'done'].includes(m) ? B.jams.filter((j) => j.id !== B.jam?.id) : [];
    jamsEl.hidden = !js.length; text(jamsT, B.fleeting ? 'This browser isn’t storing them: they go when the page closes. Make one a song and export it to keep it.' : 'The last five stay in this browser. Make one a song to keep it.');
    const sig = JSON.stringify(js.map((j) => [j, ago(j.at)]));
    if (sig === jamsSig) return;
    jamsSig = sig;
    put(jamsL, js.map((j) => h('li', h('button.btn.lb-jam', { type: 'button', dataset: { jam: j.id }, onclick: (e) => run(e.currentTarget, () => band.openJam(j.id)) }, h('b', `${STYLES[j.style]?.label || 'Jam'}${j.key ? `, ${keyLabel(j.key)}` : ''}`), h('span', [`${j.bars} bar${j.bars === 1 ? '' : 's'}, ${clock(j.seconds)}`, j.audio ? 'with your guitar' : '', j.cut ? 'cut off when the page closed' : '', j.kept ? 'already a song' : '', ago(j.at)].filter(Boolean).join(', '))))));
  }
  async function run(b, f) { if (b.disabled) return; b.disabled = true; try { await f(); } finally { b.disabled = false; update(); } }

  // the last four bars, everyone on their own line, you on top: who answered whom
  const tape = canvas('lb-tape'); tape.cv.setAttribute('aria-hidden', 'true');

  /* ---- the players */
  const cells = Object.fromEntries(PARTS.map((id) => {
    const cv = canvas('lb-cv'), doing = h('span.lb-doing'), name = h('b', NAMES[id]), solo = h('button.btn.btn-txt.lb-solo', { type: 'button', 'aria-label': `${NAMES[id]} solo`, onclick: () => band.tell({ do: 'solo', part: id, bars: 8 }) }, 'Solo');
    const tog = h('button.lb-p-hit', { type: 'button', 'aria-pressed': 'true', onclick: () => { const h0 = band._.host; if (h0) band.tell({ do: 'part', part: id, on: isOff(id) }); } }, h('span.lb-p-top', name), cv.cv, doing);
    return [id, { el: h('div.lb-p', { dataset: { part: id } }, tog, solo), cv, doing, name, tog, solo, key: '' }];
  }));
  const floor = h('section.lb-floor', { 'aria-label': 'The players' }, PARTS.map((p) => cells[p].el));
  const isOff = (id) => { const h0 = band._.host; return !!h0 && (h0.isOff(id) || h0.state()?.players?.[id]?.on === false); };

  /* ---- telling them */
  const input = h('input.lb-say', { type: 'text', placeholder: 'half-time after this, keys lay out, build for four…', 'aria-label': 'Tell the band', autocomplete: 'off', spellcheck: false, enterkeyhint: 'send', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (input.value.trim()) { const r = band.tell(input.value); if (r.asked.length) input.value = ''; else input.select(); } } else if (e.key === 'Escape') { e.stopPropagation(); input.blur(); } } });
  const tapBs = TAPS.map((t) => h('button.btn.lb-dir', { type: 'button', title: t.title || null, onclick: () => { const s = band._.host?.state(); band.tell((t.alt?.when(s) ? t.alt : t).d()); } }, t.label));
  const asked = h('ul.lb-asked', { 'aria-live': 'polite' }), reply = h('p.lb-reply', { role: 'status' });
  const talk = h('section.lb-talk', h('div.lb-say-row', h('label.lb-say-l', { onclick: () => input.focus() }, 'Tell the band'), input, h('kbd', '/')), h('div.lb-dirs', tapBs), h('div.lb-said', asked, reply));

  /* ---- your hands */
  const vAt = (e, el) => { const r = el.getBoundingClientRect(); return e.pressure > 0 && e.pointerType === 'pen' ? clamp(e.pressure, 0.3, 1) : clamp(0.5 + 0.45 * ((e.clientY - r.top) / r.height), 0.45, 0.95); };
  const pads = h('div.lb-pads', { role: 'group', 'aria-label': 'Chords in the key' }), strip = h('div.lb-lead', { role: 'group', 'aria-label': 'Lead notes that sit over every chord' });
  let padEls = [], leadEls = [], built = '';
  function buildHands() {
    const n = innerWidth < 700 ? 9 : 14, sig = JSON.stringify([B.key, B.style, n]);
    if (sig === built) return;
    built = sig;
    padEls = padsFor(B.key, B.style).map((c, i) => h('button.lb-pad', { type: 'button', dataset: { chord: c.name }, onpointerdown: (e) => { if (e.button) return; e.preventDefault(); const el = e.currentTarget; el.setPointerCapture?.(e.pointerId); band.pad(c.name, vAt(e, el), e.timeStamp); }, onpointerup: () => band.padUp(), onpointercancel: () => band.padUp(), onclick: (e) => { if (e.detail === 0) band.pad(c.name); } }, h('b.disp-s', c.name), h('small', h('kbd', String(i + 1)), c.roman)));
    put(pads, padEls);
    leadEls = leadNotes(B.key, n, innerWidth < 700 ? 60 : 57).map((x) => h('button.lb-note' + (x.root ? '.lb-root' : ''), { type: 'button', dataset: { p: x.p }, 'aria-label': noteName(x.p), onclick: (e) => { if (e.detail === 0) { band.press(x.p); setTimeout(() => band.release(x.p), 250); } } }, h('span', x.name)));
    put(strip, leadEls);
  }
  // a finger slides along the strip from note to note; two fingers play two
  const fingers = new Map();
  const noteAt = (x) => leadEls.find((el) => { const r = el.getBoundingClientRect(); return x >= r.left && x < r.right; });
  const slide = (e, down) => { const el = noteAt(e.clientX), p = el ? +el.dataset.p : null, was = fingers.get(e.pointerId); if (!down && was === undefined) return; if (p == null || p === was) return; if (was != null && ![...fingers].some(([id, q]) => id !== e.pointerId && q === was)) band.release(was, e.timeStamp); fingers.set(e.pointerId, p); band.press(p, vAt(e, strip), e.timeStamp); };
  strip.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); strip.setPointerCapture?.(e.pointerId); slide(e, true); });
  strip.addEventListener('pointermove', (e) => slide(e, false));
  const lift = (e) => { const p = fingers.get(e.pointerId); fingers.delete(e.pointerId); if (p != null) band.release(p, e.timeStamp); };
  strip.addEventListener('pointerup', lift); strip.addEventListener('pointercancel', lift);
  const plug = h('button.btn', { type: 'button', onclick: () => run(plug, () => (B.guitar.open ? band.guitar.close() : band.guitar.open())) }, 'Plug in a guitar'), hearMe = h('button.tog', { type: 'button', onclick: () => band.guitar.monitor() }, 'Hear yourself'), lvl = h('i'), gLine = h('span.lb-small');
  const plugRow = h('div.lb-plug', plug, hearMe, h('div.lb-lvl', { 'aria-hidden': 'true' }, lvl), gLine), you = h('section.lb-you', { 'aria-label': 'You' }, pads, strip, plugRow), phone = matchMedia('(max-width: 640px)');

  const body = h('div.lb-body', now, hello, after, jamsEl, tape.cv, floor, talk);
  root.append(head, body, you);
  // (a phone keeps the pads under your thumbs and lets the rest scroll)
  const settle = () => { (phone.matches ? body : you).append(plugRow); };
  phone.addEventListener('change', settle); settle();
  buildHands();

  // the song it would be: its sections, as wide as they are long, and what was done to get there
  function drawPlan() {
    const P = B.mode === 'done' ? B.plan : null;
    planEl.hidden = told.hidden = !P;
    if (!P || planEl.plan === P) return;
    planEl.plan = P;
    put(planEl, P.sections.map((x) => h('div.lb-sec', { role: 'listitem', dataset: { role: x.role }, style: { flexGrow: x.bars }, title: (x.chords || []).join('  ') }, h('b', x.name), h('small', `${x.bars}`))));
    text(told, P.summary.slice(0, 2).join(' '));
  }
  // The changes the band has played round, only when it has: the last bars of its own log, the same twice running
  let roundN = -1, roundT = '';
  function round() {
    const h0 = band._.host, n = h0 ? Math.floor(band._.heardBeat() / h0.bpb) : 0;
    if (n === roundN) return roundT;
    roundN = n; roundT = '';
    let bars = []; try { bars = (h0?.brain.log().bars || []).filter((b) => b.bar < n); } catch { /* no log */ }
    const w = bars.map((b) => (b.chords || []).map(chordName).join(' '));
    for (const k of [1, 2, 4, 8, 12]) { const a = w.slice(-k), b = w.slice(-2 * k, -k); if (b.length === k && a.every((x, i) => x && x === b[i])) { roundT = k === 1 ? `Staying on ${a[0]}` : `Round of ${k}: ${a.join(', ')}`; break; } }
    return roundT;
  }

  let lastState = 0, st = null, was = 'idle';
  /* ------------------------------------------------------------------------------------------- what changed */
  function update() {
    const m = B.mode, k = B.key;
    root.dataset.mode = m;
    style.value = B.style; sound.value = B.sound;
    const pc = ROOTS.includes(k.root) ? k.root : { 'C#': 'Db', 'D#': 'Eb', Gb: 'F#', 'G#': 'Ab', 'A#': 'Bb' }[k.root] || k.root;
    rootSel.value = pc; scale.value = [...scale.options].some((o) => o.value === k.scale) ? k.scale : isMinorKey(k) ? 'minor' : 'major';
    if (document.activeElement !== tempo) tempo.value = Math.round(B.tempo);
    buildHands();
    hello.hidden = m !== 'idle' && !(m === 'loading'); after.hidden = m !== 'done'; now.hidden = !['count', 'listen', 'playing', 'ringing', 'replay'].includes(m);
    tape.cv.hidden = now.hidden || m === 'listen';
    startB.disabled = m === 'loading'; text(startB, m === 'loading' ? 'Getting the instruments out…' : B.guitar.open ? 'Count it in by playing' : 'Start the band');
    text(countB, B.guitar.open ? 'Start on clicks' : 'Count it in by playing'); plugB.hidden = B.guitar.open;
    text(helloT, B.guitar.open ? 'Your guitar is in. Play four even beats' : 'Tap a chord. The band comes in on it');
    text(helloP, B.guitar.open ? `Press Count it in, then strum four. They come in on the next one, at your speed.${B.guitar.kind === 'interface' ? '' : ' It’s a microphone: put headphones on, so it hears you and not the band.'}` : 'Any pad below, or keys 1 to 7. Drums, bass, keys and guitar follow your chords, your speed and how hard you lean in.');
    if (m === 'done' && was !== 'done') body.scrollTop = root.scrollTop = 0;
    was = m; drawPlan(); drawJams(m);
    countB.disabled = plugB.disabled = standB.disabled = m === 'loading';
    talk.classList.toggle('lb-off', !playing());
    const st = band._.host?.state();
    tapBs.forEach((b, i) => { const t = TAPS[i]; text(b, t.alt?.when(st) ? t.alt.label : t.label); b.disabled = !playing(); });
    for (const p of PARTS) cells[p].solo.hidden = !playing();
    if (m === 'done' && B.session) { const s = summarize(B.session), n = s.notes, who = B.session.takeLost ? 'Your guitar’s recording didn’t save' : B.session.player.kind === 'audio' ? 'Your guitar is recorded' : B.session.player.standIn ? `The stand-in played ${n.you} notes` : n.you ? `You played ${n.you} notes` : 'You didn’t play'; text(sumT, `${s.bars} bar${s.bars === 1 ? '' : 's'}, ${clock(s.seconds)}`); text(sumP, `${STYLES[B.session.style]?.label}${B.session.key ? `, ${keyLabel(B.session.key)}` : ''}, ${Math.round(s.tempo)}${Math.abs(s.tempoEnd - s.tempo) >= 1 ? ` to ${Math.round(s.tempoEnd)}` : ''} BPM. ${who}; drums ${n.drums}, bass ${n.bass}, keys ${n.keys}, guitar ${n.guitar}.`); }
    plug.hidden = !B.guitar.open && !hello.hidden; text(plug, B.guitar.open ? 'Unplug' : 'Plug in a guitar'); hearMe.hidden = !B.guitar.open; hearMe.setAttribute('aria-pressed', String(!!B.guitar.monitor)); lvl.parentElement.hidden = !B.guitar.open;
    text(gLine, B.guitar.error || (!B.guitar.open && B.guitar.note) || (B.guitar.open ? `${B.guitar.label}. ${B.guitar.monitor ? 'You’re in the band’s mix.' : B.guitar.kind === 'mic' ? 'A microphone. Headphones on, so it hears you and not the band.' : 'The band hears you; you don’t, yet.'}` : matchMedia('(pointer: coarse)').matches ? 'Or a MIDI keyboard.' : 'Or MIDI, or your computer keys (` turns them on).'));
    said(true);
    lastState = 0;
  }
  // (only what the band's own state says is so is called so)
  const took = ({ d }) => (d.do === 'feel' ? st?.feel === d.feel : d.do === 'section' ? st?.section === d.name : d.do === 'part' && typeof d.on === 'boolean' ? isOff(d.part) === !d.on : false);
  let saidSig = '';
  function said(force = false) {
    const beat = playing() ? band._.heardBeat() : null, bpb = band._.host?.bpb || 4;
    const rows = (playing() ? B.asked : []).map((a) => { const left = beat == null ? 0 : Math.ceil(a.lands - beat); return [a.label, a.by, a.landed ? (took(a) ? `since bar ${a.bar}` : `asked at bar ${a.bar}`) : left > bpb ? `at bar ${a.bar}` : `at bar ${a.bar}, in ${Math.max(1, left)}`, a.landed]; });
    const sig = JSON.stringify([rows, B.reply, B.replyBy, B.error, B.asking]);
    if (sig === saidSig && !force) return;
    saidSig = sig;
    put(asked, rows.map(([l, by, w, d]) => h('li' + (d ? '.lb-landed' : ''), h('b', l.replace(/,$/, '')), ' ', by !== 'you' ? [byline(by, { app }), ' '] : null, h('span.mono', w))));
    put(reply, B.error || (B.asking ? `${B.reply} Asking Claude.`.trim() : B.reply), !B.error && !B.asking && B.reply && B.replyBy ? [' ', byline(B.replyBy, { app })] : null); reply.classList.toggle('lb-bad', !!B.error);
  }

  /* ------------------------------------------------------------------------------------------- every frame */
  const chordName = (c) => (typeof c === 'string' ? c : c?.name) || '';
  function frame(t) {
    const m = B.mode, sec = E.ctx ? E.heardSec() : 0, h0 = band._.host;
    if (t - lastState > 90) { lastState = t; st = h0 ? h0.state() : null; slow(m); }
    if (now.hidden === false) {
      const beat = m === 'replay' ? B.replayBeat : h0 ? band._.heardBeat() : 0, bpb = h0?.bpb || 4;
      const n = m === 'listen' ? band._.counting() : beat < 0 ? Math.floor(beat) + bpb : Math.floor(beat % bpb);
      [...lamps.children].forEach((el, i) => el.classList.toggle('on', m === 'listen' ? i < n : i === n));
      text(bar, m === 'listen' ? '' : beat < 0 ? String(Math.max(1, Math.floor(beat) + bpb + 1)) : String(Math.floor(beat / bpb) + 1));
    }
    if (B.guitar.open) lvl.style.transform = `scaleX(${clamp(1 + (20 * Math.log10(Math.max(1e-4, B.guitar.level))) / 60, 0, 1).toFixed(3)})`;
    for (const p of PARTS) drawPart(p, sec, m);
    if (!tape.cv.hidden) drawTape(sec, m === 'replay' ? B.replay?.grid : h0?.grid, h0?.bpb || 4);
    lightHands(sec);
  }

  function slow(m) {
    if (!now.hidden) {
      const rep = m === 'replay' ? logAt(B.replayBeat) : null, c = m === 'replay' ? rep?.chord : chordName(st?.chord), nx = m === 'playing' ? chordName(st?.next) : '';
      text(chordLab, m === 'listen' ? 'Count it in' : m === 'replay' ? phone.matches ? 'Playing it back' : 'The song is stopped. Your jam, played back' : m === 'count' ? 'Counting in' : m === 'ringing' ? 'The last hit' : B.standIn ? 'The band hears the stand-in' : phone.matches || m !== 'playing' ? 'The band hears' : 'The song is stopped. The band hears');
      text(chord, m === 'listen' ? `${band._.counting()} of 4` : m === 'count' ? 'Ready' : c || 'Listening');
      chord.classList.toggle('lb-word', m === 'listen' || m === 'count' || !c);
      const known = nx && c && nx !== c;
      text(thenLab, known ? 'Next, it thinks' : ''); text(then, known ? nx : '');
      text(next, m === 'listen' ? 'Four even beats, a chord or a note on each. They come in on the next.' : m === 'playing' ? round() : '');
      heard.hidden = m === 'replay' || m === 'ringing' || m === 'listen' || (B.standIn && !B.heard.n);
      const ago = performance.now() - B.heard.at;
      heardDot.classList.toggle('on', !!B.heard.n && ago < 260);
      text(heardT, !B.heard.n ? (B.guitar.open ? 'Nothing from your guitar yet' : 'Nothing from you yet: tap a chord') : ago < 4000 ? `Heard you: ${B.heard.label}` : `Last heard: ${B.heard.label}`);
      text(barLab, m === 'count' ? 'Beat' : 'Bar');
      const e = Math.round(100 * clamp(m === 'replay' ? rep?.energy || 0 : +st?.energy || 0, 0, 1));
      energy.style.transform = `scaleX(${e / 100})`; energyBox.setAttribute('aria-valuenow', e);
      text(sect, m === 'playing' ? [st?.section && st.section[0].toUpperCase() + st.section.slice(1), st?.feel === 'half' ? 'half-time' : st?.feel === 'double' ? 'double time' : '', `${Math.round(h0bpm())} BPM`].filter(Boolean).join(', ') : '');
      said();
    }
    for (const p of PARTS) {
      const c = cells[p], pl = st?.players?.[p], off = playing() && isOff(p), pend = off !== (pl?.on === false) && playing();
      c.el.classList.toggle('lb-out', off); c.el.classList.toggle('lb-asked-out', off && !!band._.host?.isOff(p)); c.tog.setAttribute('aria-pressed', String(!off)); c.tog.disabled = !playing();
      c.tog.title = playing() ? (off ? `Bring the ${NAMES[p].toLowerCase()} back in` : `Sit the ${NAMES[p].toLowerCase()} out`) : '';
      text(c.doing, m === 'playing' || m === 'ringing' ? (off && band._.host?.isOff(p) ? (pend ? 'finishing the bar, then out' : 'sitting out, you asked') : pl?.doing || '') : m === 'count' ? 'waiting for the 1' : m === 'listen' ? 'listening' : m === 'replay' ? '' : B.rig?.[p]?.name && B.rig[p].name !== NAMES[p] ? B.rig[p].name : '');
    }
  }
  const h0bpm = () => { const h0 = band._.host; return h0 ? h0.grid.bpmAt(band._.heardBeat()) : B.tempo; };
  function logAt(beat) { const bars = B.session?.log?.bars || [], b = bars.find((x) => x.bar === Math.floor(beat / 4)); if (!b) return null; let c = b.chords?.[0]; for (const x of b.chords || []) if (x.beat <= beat) c = x; return { chord: chordName(c), energy: b.energy }; }

  // a finger, a key, MIDI or the stand-in: the pad and the notes it plays light while they sound
  function lightHands(sec) {
    const on = new Set(); for (const n of B.hits.you) if (sec >= n.on - 0.01 && sec < Math.min(n.off, n.on + 6)) on.add(n.p);
    for (const el of leadEls) el.classList.toggle('on', on.has(+el.dataset.p));
    const c = B.standIn ? chordName(st?.chord) : B.chord, live = on.size > 2 || (!B.standIn && on.size > 0);
    const x = c ? parseChord(c) : null;
    for (const el of padEls) { const y = parseChord(el.dataset.chord); el.classList.toggle('on', !!(live && x && y && x.root === y.root && on.size > 2)); }
  }

  const DRUM_Y = (p) => (p === 36 || p === 35 ? 0 : [38, 40, 37, 39].includes(p) ? 0.45 : [41, 43, 45, 47, 48, 50].includes(p) ? 0.25 : 0.9), SPAN = { drums: DRUM_Y, bass: (p) => (p - 28) / 28, keys: (p) => (p - 40) / 45, guitar: (p) => (p - 40) / 45, you: (p) => (p - 40) / 50 };
  function drawTape(sec, grid, bpb) {
    tape.fit();
    const { g, w, h: H } = tape;
    if (!grid || w < 40) return;
    const beat = grid.beatAt(sec), from = beat - 4 * bpb, x = (b) => ((b - from) / (4 * bpb)) * (w - 3), rows = [['you', 0, 0.36, ink.human], ...PARTS.map((p, i) => [p, 0.36 + i * 0.16, 0.16, inks[p]])];
    g.clearRect(0, 0, w, H);
    g.fillStyle = ink.dim;
    for (let b = Math.ceil(Math.max(0, from) / bpb) * bpb; b < beat; b += bpb) g.fillRect(Math.round(x(b)), 0, 1, H);
    for (const [id, y0, tall, c] of rows) {
      g.fillStyle = c;
      const L = B.hits[id], top = y0 * H + 2, room = tall * H - 5;
      for (let i = L.length - 1; i >= 0; i--) {
        const n = L[i]; if (n.on > sec) continue;
        const a = x(grid.beatAt(n.on)), z = id === 'drums' ? a + 2.5 : Math.max(a + 2.5, x(grid.beatAt(Math.min(n.off, sec))));
        if (z < 0) { if (sec - n.on > 40) break; continue; }
        if (id === 'you') g.fillStyle = n.script ? ink.t3 : c;    // (warm is a person: a script isn't one)
        g.globalAlpha = 0.35 + 0.6 * n.v;
        g.fillRect(a, top + (1 - clamp(SPAN[id](n.p), 0, 1)) * room, z - a, 2);
      }
    }
    g.globalAlpha = 1; g.fillStyle = ink.go; g.fillRect(w - 2, 0, 2, H);
  }

  /* ---- the instruments */
  function drawPart(id, sec, m) {
    const { cv } = cells[id], fit = cv.fit(), L = B.hits[id];
    const now = []; let sig = '';
    for (let i = L.length - 1; i >= 0; i--) { const n = L[i], age = sec - n.on; if (age < 0) continue; if (age > 5) break; const held = sec < n.off; if (age < 0.4 || (held && id !== 'drums')) { now.push({ ...n, age, held, a: Math.exp(-age / (id === 'drums' ? 0.11 : 0.5)) }); sig += `${n.p}:${Math.round(age * 60)};`; } }
    sig += m + isOffCls(id);
    if (!fit && sig === cells[id].key) return;
    cells[id].key = sig;
    const { g, w, h: H } = cv, c = inks[id];
    g.clearRect(0, 0, w, H);
    g.lineWidth = 1.5;
    (id === 'drums' ? kit : id === 'keys' ? piano : strings)(g, w, H, c, now, id);
  }
  const isOffCls = (id) => (cells[id].el.classList.contains('lb-out') ? 'x' : '');
  const DRUMS = [ // [notes, x, y, r (of the height), a cymbal]
    [[49, 55], -0.6, 0.15, 0.21, 1], [[57, 52], 0.55, 0.13, 0.18, 1], [[51, 53, 59], 0.88, 0.33, 0.21, 1], [[42, 44, 46], -0.9, 0.42, 0.18, 1],
    [[50, 48], -0.21, 0.27, 0.13], [[47, 45], 0.21, 0.27, 0.14], [[43, 41], 0.62, 0.7, 0.19], [[38, 40, 37, 39], -0.6, 0.68, 0.17], [[36, 35], 0, 0.68, 0.27], [[54, 70, 69, 56], 1.02, 0.86, 0.07],
  ];
  function kit(g, w, H, c, on) {
    const s = Math.min(H * 0.85, (w - 4) / 2.24), cx = w / 2;
    for (const [ps, x, y, r, cym] of DRUMS) {
      const n = on.find((k) => ps.includes(k.p)), a = n ? n.a * (0.35 + 0.65 * n.v) : 0, X = cx + x * s, Y = H / 2 + (y - 0.5) * s * 1.1, R = r * s * 1.1;
      g.beginPath(); g.ellipse(X, Y, R * (cym ? 1.05 : 1) * (1 + (still.matches ? 0 : 0.06 * a)), R * (cym ? 0.3 : 0.92), 0, 0, 7);
      g.fillStyle = bg; g.fill();
      if (a > 0.02) { g.globalAlpha = Math.min(1, a * 1.15); g.fillStyle = c; g.fill(); g.globalAlpha = 1; }
      g.strokeStyle = a > 0.1 ? c : ink.line; g.stroke();
    }
  }
  function strings(g, w, H, c, on, id) {
    const open = id === 'bass' ? [28, 33, 38, 43] : [40, 45, 50, 55, 59, 64], N = open.length, x0 = 10, x1 = w - 10, gap = (H - 18) / (N - 1), used = new Map();
    for (const n of [...on].sort((a, b) => b.p - a.p)) { let s = -1; for (let i = N - 1; i >= 0; i--) if (n.p >= open[i] && !used.has(i)) { s = i; break; } if (s < 0) s = used.has(0) ? -1 : 0; if (s >= 0) used.set(s, n); }
    g.strokeStyle = ink.dim; g.lineWidth = 1;
    for (const f of [3, 5, 7, 9, 12]) { const X = x0 + (x1 - x0) * (1 - 2 ** (-f / 12)) * 1.15; g.beginPath(); g.moveTo(X, 6); g.lineTo(X, H - 6); g.stroke(); }
    for (let i = 0; i < N; i++) {
      const Y = H - 9 - i * gap, n = used.get(i), a = n ? Math.max(n.held ? 0.3 : 0, n.a) * (0.4 + 0.6 * n.v) : 0, fr = n ? Math.max(0, n.p - open[i]) : 0, X = n ? x0 + (x1 - x0) * Math.min(0.92, (1 - 2 ** (-fr / 12)) * 1.15) : x0;
      g.lineWidth = id === 'bass' ? 2.4 - i * 0.35 : 1.9 - i * 0.2; g.strokeStyle = a > 0.05 ? c : ink.line;
      g.beginPath(); g.moveTo(x0, Y);
      if (a > 0.05 && !still.matches) { g.lineTo(X, Y); const A = a * Math.min(5, gap * 0.35) * Math.sin(n.age * 95); g.quadraticCurveTo((X + x1) / 2, Y + A * 2, x1, Y); } else g.lineTo(x1, Y);
      g.stroke();
      if (a > 0.05) { g.fillStyle = c; g.beginPath(); g.arc(fr ? X - 3 : x0, Y, id === 'bass' ? 4 : 3.2, 0, 7); g.fill(); }
    }
  }
  function piano(g, w, H, c, on) {
    const lo = 36, hi = 88, whites = []; for (let p = lo; p <= hi; p++) if (![1, 3, 6, 8, 10].includes(p % 12)) whites.push(p);
    const W = (w - 12) / whites.length, top = H * 0.2, tall = H * 0.62, lit = new Map(on.map((n) => [n.p, n]));
    const fill = (n) => { g.globalAlpha = clamp((n.held ? 0.55 : 0) + n.a * 0.6, 0, 1) * (0.5 + 0.5 * n.v); g.fillStyle = c; g.fill(); g.globalAlpha = 1; };
    g.lineWidth = 1; g.strokeStyle = ink.line;
    whites.forEach((p, i) => { g.beginPath(); g.rect(6.5 + i * W, top, W, tall); const n = lit.get(p); if (n) fill(n); g.stroke(); });
    whites.forEach((p, i) => { if (![0, 2, 5, 7, 9].includes(p % 12) || p + 1 > hi) return; g.beginPath(); g.rect(6.5 + (i + 1) * W - W * 0.32, top, W * 0.64, tall * 0.6); g.fillStyle = bg; g.fill(); const n = lit.get(p + 1); if (n) fill(n); g.stroke(); });
  }

  update();
  return { update, frame, say: () => { input.focus(); input.select(); } };
}

const CSS = `
.lb { display: flex; flex-direction: column; background: var(--bg); color: var(--text); overflow: auto; container: lb / size; }
.lb [hidden] { display: none !important; }
/* the first-visit tour is about the arranger, and its card would sit on the pads: it waits until the room is left */
.lb-on .ob { display: none; }
.lb kbd { font: 10.5px/1.4 var(--font-mono); padding: 0 4px; border: var(--rule-2); border-radius: var(--r-press); color: var(--text-3); }
.lb-head { flex: none; display: flex; align-items: center; gap: 4px 18px; min-height: 38px; padding: 0 16px 0 calc(var(--jm-tabs-w, 190px) + 16px); border-bottom: var(--rule); }
.lb-f { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--text-3); white-space: nowrap; }
.lb-pair { display: flex; gap: 4px; }
.lb-sel, .lb-num { height: 26px; padding: 0 5px; border: var(--rule-2); border-radius: var(--r-press); background: var(--bg); color: var(--text); font: 600 12.5px/1 var(--font-ui); }
.lb-num { width: 52px; font-variant-numeric: tabular-nums; }
.lb-tap { height: 26px; touch-action: manipulation; }
.lb-sel:focus-visible, .lb-num:focus-visible, .lb-say:focus-visible, .lb-pad:focus-visible, .lb-note:focus-visible, .lb-p-hit:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 1px; }
.lb-body { flex: 1 0 auto; display: flex; flex-direction: column; padding: 0 24px; }
.lb-lab { font-size: 12px; line-height: 1.3; color: var(--text-3); }
.lb-now, .lb-hello, .lb-after { min-height: 148px; padding: 16px 0 14px; }
.lb-now { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) auto minmax(80px, .5fr) auto; gap: 0 24px; align-items: center; }
.lb-chord { margin: 4px 0 3px; font-size: 76px; white-space: nowrap; overflow: hidden; padding: 0 .12em .06em 0; }
.lb-chord.lb-word { font-size: 40px; line-height: 76px; color: var(--text-2); }
.lb-next { min-height: 20px; max-width: 250px; font-size: 13px; line-height: 1.4; color: var(--text-2); }
.lb-now-next { min-width: 0; }
.lb-then { min-height: 44px; font-size: 38px; line-height: 44px; white-space: nowrap; color: var(--text-2); }
.lb-heard { display: flex; align-items: center; gap: 8px; min-height: 20px; font-size: 13px; color: var(--text-2); white-space: nowrap; }
.lb-heard i { flex: none; width: 11px; height: 11px; background: var(--line); }
.lb-heard i.on { background: var(--human); }
.lb-jams { padding: 0 0 16px; }
.lb-jams h3 { margin: 0 0 6px; font-weight: 400; }
.lb-jams-l { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 6px; padding: 0; list-style: none; }
.lb-jam { height: auto; min-height: 44px; padding: 5px 10px; display: grid; gap: 2px; text-align: left; white-space: normal; }
.lb-jam span { font-size: 12px; font-weight: 400; color: var(--text-2); }
.lb-plan { display: flex; gap: 3px; }
.lb-sec { flex: 1 1 0; min-width: 0; padding: 7px 8px 6px; border-top: 3px solid var(--line-2); background: var(--bg-2); overflow: hidden; }
.lb-sec[data-role='chorus'] { border-top-color: var(--text); }
.lb-sec b { display: block; font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lb-sec small { font-size: 12px; color: var(--text-3); }
.lb-after p.lb-told { margin: 0; font-size: 13px; }
/* the top bar is the song's: while the band plays, its play is the band's stop and its numbers stand back */
.lb-live .tp-play .ico-play { display: none; } .lb-live .tp-play .ico-stop { display: inline-grid; }
.lb-bar-row { display: flex; align-items: center; gap: 16px; min-height: 52px; }
.lb-bar { font-size: 44px; min-width: 1.4em; }
.lb-lamps { display: flex; gap: 6px; }
.lb-lamps i { width: 11px; height: 11px; background: var(--line); }
.lb-lamps i:first-child { width: 20px; }
.lb-lamps i.on { background: var(--text); }
.lb-sect { min-height: 18px; font-size: 12.5px; color: var(--text-2); white-space: nowrap; }
.lb-energy-t { height: 6px; margin-top: 9px; background: var(--line); overflow: hidden; }
.lb-energy-t i { display: block; height: 100%; background: var(--text-2); transform: scaleX(0); transform-origin: left; transition: transform .25s linear; }
.lb-stop { height: 40px; padding: 0 16px; font-size: 14px; }
.lb-hello, .lb-after { display: flex; flex-direction: column; justify-content: center; gap: 12px; }
.lb-hello h2, .lb-after h2 { margin: 0; font-size: 27px; }
.lb-hello p, .lb-after p { margin: 6px 0 0; font-size: 14px; color: var(--text-2); line-height: 1.45; }
.lb p.lb-small, .lb-small { margin: 0; font-size: 12px; color: var(--text-3); }
.lb-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.lb-acts .btn { height: 36px; padding: 0 14px; font-size: 13.5px; }
.lb-acts .lb-start { min-width: 170px; }
.lb-tape { flex: none; width: 100%; height: 64px; margin: 0 0 8px; }
.lb-floor { flex: 1 1 160px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); min-height: 156px; border-top: var(--rule); border-bottom: var(--rule); }
.lb-p { position: relative; display: flex; border-right: var(--rule); min-width: 0; }
.lb-p:last-child { border-right: 0; }
.lb-p-hit { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 11px 14px 10px; border: 0; background: none; color: var(--text); font: 13px/1.4 var(--font-ui); text-align: left; cursor: pointer; }
.lb-p:first-child .lb-p-hit { padding-left: 0; }
.lb-p-hit:disabled { cursor: default; }
.lb-p-hit:not(:disabled):hover b { text-decoration: underline; text-decoration-color: var(--line-2); text-underline-offset: 3px; }
.lb-p-top b { font-weight: 600; font-size: 14px; }
.lb-cv { flex: 1 1 64px; min-height: 58px; width: 100%; }
.lb-doing { min-height: 36px; font-size: 13px; color: var(--text-2); }
.lb-solo { position: absolute; top: 8px; right: 12px; color: var(--text-3); }
.lb-out .lb-cv { opacity: .35; }
.lb-out b { color: var(--text-3); }
.lb-asked-out b { text-decoration: line-through; }
.lb-out .lb-doing { color: var(--text-3); }
.lb-talk { flex: none; padding: 12px 0 8px; }
.lb-off .lb-say-row, .lb-off .lb-dirs { opacity: .5; }
.lb-say-row { display: flex; align-items: center; gap: 10px; }
.lb-say-l { font-size: 13px; font-weight: 600; white-space: nowrap; }
.lb-say { flex: 1; min-width: 0; height: 34px; padding: 0 10px; border: var(--rule-2); border-radius: var(--r-press); background: var(--bg-2); color: var(--text); font: 14px/1 var(--font-ui); }
.lb-say::placeholder { color: var(--text-3); }
.lb-dirs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.lb-said { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 18px; min-height: 24px; margin-top: 7px; font-size: 13px; }
.lb-asked { display: contents; list-style: none; }
.lb-asked li { display: inline; color: var(--text); }
.lb-asked .mono { color: var(--accent-2); }
.lb-asked .lb-landed, .lb-asked .lb-landed .mono { color: var(--text-3); }
.lb-reply { margin: 0; color: var(--text-2); }
.lb-reply.lb-bad { color: var(--bad); }
.lb-you { flex: none; position: sticky; bottom: 0; z-index: 1; padding: 10px 24px 10px; background: var(--bg-2); border-top: var(--rule-2); }
.lb-pads { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.lb-pad { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; height: 70px; padding: 0; border: var(--rule-2); border-radius: var(--r-press); background: var(--bg); color: var(--text); cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none; }
.lb-pad b { font-size: 21px; line-height: 1.1; }
.lb-pad small { font-size: 12px; color: var(--text-3); }
.lb-pad kbd { margin-right: 6px; }
.lb-pad:hover, .lb-note:hover { border-color: var(--text-3); }
.lb-pad:active, .lb-pad.on { background: var(--text); color: var(--bg); border-color: var(--text); }
.lb-pad:active small, .lb-pad.on small, .lb-pad.on kbd, .lb-pad:active kbd { color: var(--bg); }
.lb-lead { display: flex; height: 50px; margin-top: 6px; touch-action: none; user-select: none; -webkit-user-select: none; }
.lb-note { flex: 1; min-width: 0; padding: 0; border: var(--rule-2); border-right-width: 0; border-radius: 0; background: var(--bg); color: var(--text-2); font: 600 13px/1 var(--font-ui); cursor: pointer; touch-action: none; }
.lb-note:last-child { border-right-width: 1px; }
.lb-note.lb-root { color: var(--text); text-decoration: underline; text-underline-offset: 4px; }
.lb-note.on { background: var(--text); color: var(--bg); }
.lb-plug { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-height: 28px; margin-top: 8px; }
.lb-lvl { width: 70px; height: 6px; background: var(--line); overflow: hidden; }
.lb-lvl i { display: block; height: 100%; background: var(--ok); transform: scaleX(0); transform-origin: left; }
@container lb (max-width: 860px) {
  .lb-now { gap: 0 20px; } .lb-chord { font-size: 60px; } .lb-chord.lb-word { font-size: 32px; line-height: 60px; }
  .lb-head { flex-wrap: wrap; padding-top: 5px; padding-bottom: 5px; }
}
@container lb (max-height: 660px) {
  .lb-now, .lb-hello, .lb-after { min-height: 116px; padding: 8px 0; } .lb-hello, .lb-after { gap: 8px; }
  .lb-tape { height: 44px; margin-bottom: 5px; } .lb-pad { height: 54px; } .lb-lead { height: 42px; } .lb-floor { min-height: 140px; flex-basis: 140px; }
}
@media (max-width: 640px) {
  .ew-shell .ew-region-center.lb-on:not(.ew-single) > .ew-tabs { right: 0; border-bottom: var(--rule); }
  .ew-shell .lb { padding-top: 37px; }
  .ew-shell .lb-head { flex-wrap: nowrap; overflow-x: auto; gap: 12px; padding: 6px 12px; scrollbar-width: none; }
  .ew-shell .lb-f { flex: none; }
  .ew-shell .lb-sel, .ew-shell .lb-num, .ew-shell .lb-tap { height: 40px; font-size: 16px; }
  .ew-shell .lb-tap { font-size: 14px; }
  .ew-shell .lb-body { padding: 0 12px; }
  .ew-shell .lb-now { grid-template-columns: minmax(0, 1fr) auto auto; gap: 6px 14px; min-height: 0; padding: 8px 0; order: 1; }
  .ew-shell .lb-chord { font-size: 46px; margin: 0; } .ew-shell .lb-chord.lb-word { font-size: 26px; line-height: 46px; }
  .ew-shell .lb-now-next { grid-column: 1 / -1; order: 3; display: flex; align-items: baseline; gap: 8px; min-height: 20px; } .ew-shell .lb-then { min-height: 0; font-size: 18px; line-height: 20px; } .ew-shell .lb-next { min-height: 0; max-width: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ew-shell .lb-sec { padding: 6px 5px; } .ew-shell .lb-sec b { font-size: 12px; }
  .ew-shell .lb-now-bar { width: 108px; } .ew-shell .lb-bar { font-size: 28px; min-width: 0; } .ew-shell .lb-bar-row { min-height: 34px; gap: 8px; }
  .ew-shell .lb-lamps { gap: 4px; } .ew-shell .lb-lamps i { width: 8px; height: 8px; } .ew-shell .lb-lamps i:first-child { width: 13px; }
  .ew-shell .lb-energy { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; } .ew-shell .lb-energy-t { flex: 1; margin: 0; }
  .ew-shell .lb-stop { grid-area: 1 / 3; height: 44px; padding: 0 13px; } .ew-shell .lb kbd { display: none; }
  .ew-shell .lb-sect { white-space: normal; font-size: 12px; line-height: 1.3; min-height: 16px; }
  .ew-shell .lb-hello, .ew-shell .lb-after { min-height: 0; padding: 14px 0; order: 1; } .ew-shell .lb-hello h2, .ew-shell .lb-after h2 { font-size: 22px; }
  .ew-shell .lb-acts .btn { height: 44px; flex: 1 1 auto; } .ew-shell .lb-acts .btn-go { flex-basis: 100%; }
  .ew-shell .lb-tape { order: 1; height: 40px; margin: 0 0 8px; } .ew-shell .lb-talk { display: contents; } .ew-shell .lb:is([data-mode='idle'], [data-mode='done'], [data-mode='loading'], [data-mode='replay']) :is(.lb-dirs, .lb-say-row) { display: none; } .ew-shell .lb-dirs { order: 2; } .ew-shell .lb-said { order: 3; margin: 0; min-height: 26px; } .ew-shell .lb-floor { order: 4; } .ew-shell .lb-say-row { order: 5; margin: 10px 0; } .ew-shell .lb-plug { order: 6; margin: 0 0 14px; }
  .ew-shell .lb-floor { flex: none; min-height: 0; grid-template-columns: 1fr 1fr; }
  .ew-shell .lb-p { border-bottom: var(--rule); } .ew-shell .lb-p:nth-child(2) { border-right: 0; } .ew-shell .lb-p:nth-child(n + 3) { border-bottom: 0; }
  .ew-shell .lb-p-hit { padding: 8px 10px; gap: 3px; } .ew-shell .lb-p:nth-child(odd) .lb-p-hit { padding-left: 0; } .ew-shell .lb-p:nth-child(even) .lb-p-hit { padding-right: 0; }
  .ew-shell .lb-cv { flex: none; height: 50px; min-height: 0; } .ew-shell .lb-doing { font-size: 12px; min-height: 34px; }
  .ew-shell .lb-solo { top: -3px; right: 4px; min-width: 44px; }
  .ew-shell .lb-say { height: 44px; font-size: 16px; } .ew-shell .lb-say-l { display: none; }
  .ew-shell .lb-dirs { flex-wrap: nowrap; overflow-x: auto; margin: 2px -12px 4px; padding: 0 12px; scrollbar-width: none; } .ew-shell .lb-dir { flex: none; height: 44px; }
  .ew-shell .lb-you { padding: 8px 12px calc(8px + env(safe-area-inset-bottom)); }
  .ew-shell .lb-pads { grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 5px; } .ew-shell .lb-pad { grid-column: span 3; } .ew-shell .lb-pad:nth-child(n + 5) { grid-column: span 4; } .ew-shell .lb-pad { height: 50px; gap: 0; } .ew-shell .lb-pad b { font-size: 18px; }
  .ew-shell .lb-lead { height: 52px; margin-top: 5px; }
}
@media (prefers-reduced-motion: reduce) { .lb-energy-t i { transition: none; } }
`;
