# The live band: the seams

You play; four players (drums, bass, keys, guitar) listen, follow and answer; the jam becomes a song.
Nothing in `core/liveband/` touches the DOM, the clock or `Math.random` (seed it: `rng` in `core/transforms.js`), so
Node and the browser play the same band. A language model never sits in the note path: it only calls `tell()`.

    your playing ─ ears.js ─▶ brain.hear()  ┐
    your words ─ words.js / Claude ─▶ brain.tell()  ├─▶ brain.plan(now, from, to) every 16th ─▶ host ─▶ engine
    the stop ─▶ song.js: the session becomes an arranged, mixed project

## Time
Everything is in quarter-note beats on the band's own grid, from 0 (the band's bar 1). The host (or the simulator) owns
seconds. `lead` (beats, usually 0.25 to 0.5) is how far ahead of the audible moment a plan is asked for, so nothing the
player did in the last `lead` beats can be known. Input arrives late too: an event's `beat` is when it was played, and it
is delivered after it (MIDI, pads: ~10 ms; a guitar through the ears: 40 to 150 ms).

## The brain
    createBrain({ seed, meter: [4, 4], tempo, style, key: { root, scale } | null, lead }) -> brain
      style: 'funk' | 'neosoul' | 'rock' | 'blues' | 'pop' | 'lofi' | 'jazz' | 'reggae'   (all eight must play)
    brain.hear(ev)
      { type: 'on', id, p, v, beat }           a note (p MIDI; p null: an unpitched attack from audio), v 0..1
      { type: 'off', id, beat }
      { type: 'chroma', beat, chroma: [12], bass: pc | -1, level }   audio only, about 10 a second, level 0..1
      { type: 'chord', beat, name }            the player said it (a chord pad): 'Am7'. Certain, and starts now
    brain.tell(d)    a direction (below), with d.at: 'now' | 'bar' (default) | beat number. Never throws on one it can't do
    brain.plan(now, from, to) -> { notes: [{ part, p, t, d, v }], tempo? }
      Asked once for every stretch, in order, no gaps: from === the last `to`; to - from is 0.25. now <= from.
      part: 'drums' | 'bass' | 'keys' | 'guitar'. Drums use GM numbers (36 kick, 38 snare, 37 rim, 40 ghost/alt snare,
      42/44/46 hats, 49/57 crash, 51 ride, 53 bell, 41/43/45/47/48/50 toms, 54 tambourine, 70 shaker, 39 clap).
      t: from <= t < to + 1 (a swung or laid-back note may land past `to`; never before `from`). d > 0. v 0..1.
      tempo: the BPM the band wants from now on (follow a player who drifts; small steps). Absent: no change.
      Must take well under 5 ms.
    brain.state() -> { bar, beat, key, chord, next, section, energy 0..1, style, feel: 'normal'|'half'|'double',
        ending: bool, done: bool, players: { drums: { on, doing }, bass, keys, guitar } }
      doing: a few plain words a musician would say ("holding the hat back", "waiting for your next phrase"), true of
      what it is playing now. It is shown on screen.
    brain.log() -> { bars: [{ bar, chords: [{ beat, name }], energy, section, feel, playerLed: bool }], directions: [...] }
    Note: the player may start alone. Until the band knows enough it may lay out or keep time quietly. It must also work
    when the player plays nothing at all (lay down a simple groove in `key` and `style`, wait to be led).

## Directions (what words.js and Claude produce)
    { do: 'feel', feel: 'half' | 'normal' | 'double' }
    { do: 'dynamics', to: 0..1 } | { do: 'dynamics', by: -1..1 }
    { do: 'section', name: 'verse' | 'chorus' | 'bridge' | 'intro' | 'outro' }     a chorus lifts; a verse sits down
    { do: 'build', bars }          grow into the downbeat after `bars`
    { do: 'drop' }                 strip to almost nothing, then come back when the player leans in or on { do: 'full' }
    { do: 'full' }                 everyone back in
    { do: 'break', bars }          stop-time: hit the 1, then silence under the player, back in together
    { do: 'part', part, on: bool } | { do: 'part', part, busy: -1..1 } | { do: 'part', part, level: -1..1 }
    { do: 'solo', part, bars }     that player steps out front; the others make room. part 'you' leaves room for the player
    { do: 'trade', bars }          trade phrases with the player, `bars` each, until 'full'
    { do: 'swing', amount: 0..1 } ; { do: 'pocket', ms: -30..30 }  (+ is behind the beat)
    { do: 'style', style } ; { do: 'key', key } ; { do: 'tempo', bpm } | { do: 'tempo', by }
    { do: 'chords', text: 'Am F | C G' }  play this round ; { do: 'follow' }  forget it, follow the player
    { do: 'ending', bars? }        a real ending: agreed last hit, let it ring, then state().done
## Session (what the host keeps and song.js turns into a song)
    { style, seed, meter, key, tempo: [{ beat, bpm }], length (beats), rig,
      player: { kind: 'notes', notes: [{ p, t, d, v }], sound } | { kind: 'audio', asset, start, length, offset },
      band: { drums: [notes], bass, keys, guitar }, log: brain.log() }
