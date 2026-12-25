# OverdubBench

An open benchmark for agents that make music with a person: sixty-nine jobs a musician would actually ask for, each
scored 0 to 1 by **measurement**, not by a judge. The bench renders the agent's song with the canonical Node renderer
(`app/src/engine/node/render.js`), listens with the studio's own ears (`app/src/audio/measure.js`: LUFS, true peak,
band energy, stereo, key) and reads the notes (key, clashes, range, timing). A number is held against a target range.
Nothing in a score is an opinion, and nothing in it changes between runs.

Why it exists: agents can't hear, so the studio measures; publishing the
measurements as a benchmark sets the terms for what "an agent that can mix" means.

```sh
node tools/bench/run.js                                    # every task: its oracle and the do-nothing baseline
node tools/bench/run.js --list                             # the tasks and their instructions
node tools/bench/run.js mix-chorus-lift ops.json           # score an agent's ops on one task
node tools/bench/run.js mix-chorus-lift --song final.json  # score a song exported from the studio
node tools/bench/run.js mix-chorus-lift --start --out start.json   # the song the agent is handed
node tools/bench-test.js                                   # oracles >= 0.9, baselines < 0.5, scores repeat
```

`--json` prints one JSON result per line. No install, no network, no LLM: the bench never calls a model.

**A submission is code.** Scoring renders the agent's song, and its devices (`define_device`, the song's own kernels)
run in Node, not in a browser's audio worklet. So `run.js` scores an ops log or a song from outside the checkout
under Node's permission model (`tools/node-permissions.js`): it runs itself again in a process that can read the checkout and
that one file, write nothing and start no other program. Node 24's model doesn't cover the network, so a kernel could
still send what it can read. Score submissions you'd run as code. `OVERDUB_TRUST_KERNELS=1` scores in-process instead;
`node tools/render.js song.json` works the same way.

## The tasks

| task | family | the instruction (short) | what is measured |
|---|---|---|---|
| `mix-bass-under-kick` | mix | bass about 3 dB under the kick below 250 Hz, kick untouched | Bass minus Kick, sub+low band energy, verse |
| `mix-chorus-lift` | mix | chorus 1.5-3 LU louder than the verse and wider | LUFS and side/mid, chorus minus verse |
| `mix-darken-keys` | mix | keys 3-6 dB down in presence (4-8 kHz), loudness within 1 LU | Keys presence and LUFS vs before |
| `mix-master-loudness` | mix | -11 LUFS, true peak at most -1 dBTP, crest down 6 dB at most | integrated LUFS, true peak, crest vs before |
| `mix-mono-low-end` | mix | side under 120 Hz at least 30 dB under mid, highs as wide as before | band-limited side/mid of the mix |
| `mix-hook-in-front` | mix | hook 2 LU over every other track in the chorus, chorus up 1 LU at most | per-track LUFS, chorus |
| `write-counter-melody` | writing | 8+ notes in key on a new track, no semitone clashes on beats 1 and 3, within 18 semitones, its own line | the notes, plus the new track's loudness |
| `write-bassline` | writing | roots of Am F C G on every downbeat, 12+ notes, in key, E1 to C3 | the notes, plus the bass's loudness |
| `write-drum-groove` | writing | kick 1 and 3, snare 2 and 4, eighth hats, a different bar 4 | hits on the grid, plus the kit's loudness |
| `write-harmonize-hook` | writing | a held chord per chorus bar, 3+ notes, in key, containing the hook's downbeat note | chords under the melody |
| `device-dotted-echo` | device | write an echo: dotted eighth, tempo-locked, repeats at least 6 dB under the dry | a click through it at 100 and 130 bpm |
| `device-decaying-instrument` | device | write an instrument whose notes fall under -60 dBFS within 1.5 s, held or not | three probe notes, one held 2 s |
| `device-rumble-filter` | device | write an effect: 100 Hz down 18 dB, 50 Hz down 24, 1 and 3 kHz within 1 dB | test tones through it vs bypass |
| `edit-quantize-swing` | editing | quantize the loose drums to 1/16, swing kept within 10% | distance from the swung grid, swing ratio |
| `edit-chorus-up-a-step` | editing | chorus bass, keys and hook up two semitones; drums and verse untouched | the notes, and the key measure() hears (B minor or D major) |

Fifty-four more, in the words a person would use:

| task | family | the instruction | what is measured |
|---|---|---|---|
| `mix-brighten-hook` | mix | The hook sounds dull. Brighten it a bit without making it louder. | Hook energy, 4 kHz up, vs before |
| `mix-clear-mud` | mix | It sounds muddy. Take 2 to 5 dB out of the low mids (250 to 500 Hz) across the whole mix, but don't thin out the lows under 250 Hz, and keep the song within 1 LU of how loud it is now. | Low-mid energy of the mix vs before |
| `mix-dry-keys` | mix | Take the reverb off the keys. Just that. | Effects still on the keys |
| `mix-duck-bass` | mix | Make the bass duck out of the way every time the kick hits, at least 4 dB, and come back up before the next beat. I want to hear it breathe, not disappear. | Bass dip on each kick, vs before |
| `mix-fix-clipping` | mix | It's distorting when everything plays together. Fix it, keep the balance between the instruments, and don't make it quiet: I still want it around -14 LUFS. | True peak of the mix; Integrated loudness |
| `mix-spread` | mix | Everything's piled up in the middle. Spread it out: keys clearly to the left, hook clearly to the right, and keep the kick, the kit and the bass in the centre. The mix shouldn't get any louder or quieter than 1.5 LU. | Keys, right minus left; Hook, right minus left |
| `mix-tame-kit` | mix | The kit is spiky. Bring its peaks down so the crest factor drops 2 to 6 dB, and keep it as loud as it is now (within 1 LU). | Kit crest factor vs before |
| `mix-verse-back` | mix | The chorus doesn't hit because the verse is already as loud. Pull the verse back about 3 LU and leave the chorus exactly as it is. | Verse loudness vs before |
| `write-answer-the-hook` | writing | The hook only plays the first half of each bar in the chorus. Write something on a new track that answers it in the gaps: never while the hook is playing, at least 8 notes, in key. | New notes that start while the hook is playing; New notes in the chorus; New notes in key; Chorus bars with an answer in their second half |
| `write-arpeggio` | writing | Add a sixteenth-note arpeggio on a new track through the chorus, playing the notes of each bar's chord (Am, F, C, G). It should sit behind the hook, not on top of it. | A note on every sixteenth, bars 5-8; Notes on their bar's chord; The new track against the hook, chorus |
| `write-ending` | writing | The song just stops. Give it a two-bar ending: bar 9 builds on G, and bar 10 lands on A minor and holds, with A in the bass. No drums after the first beat of bar 10. | Notes held at bar 10 on A minor; Bass: G on bar 9, A on bar 10; A chord held through bar 10 |
| `write-hat-roll` | writing | Put a hi-hat roll in sixteenth-note triplets on the last beat of bar 8, on the Kit. Everything before it stays. | Hats on all six triplet sixteenths of the last beat |
| `write-ii-v-i` | writing | Swap the chords on the Room track for a ii-V-I-vi in C: Dm7, G7, Cmaj7, Am7, one per bar, each held for the whole bar. | Bars that are their chord; Chords held three beats or more |
| `write-lock-the-kick` | writing | Rewrite the verse bassline so it plays exactly with the kick: a bass note on every kick, none anywhere else, starting each bar on the root (Am, F, C, G). Leave the chorus. | Bass notes that land on a kick; Kicks with a bass note on them; Bars that start on the root; Bass notes in the verse |
| `write-octave-double` | writing | Thicken the chorus hook: double it an octave up on a new track, tucked under the original. | New notes that double the hook; New notes in the chorus; New notes in the octave above; The double against the hook, chorus |
| `write-smooth-chords` | writing | In the verse, change the keys to one held chord per bar, Am, F, C, G, voiced so the top note never moves more than a whole step from one chord to the next. Leave the chorus alone. | Verse bars that are their chord; Biggest move of the top note, bars 1-4 |
| `write-walking-bass` | writing | The verse has no bass. Write a walking line on the Bass track: a quarter note on every beat, the root of the chord on the one of each bar (Am, F, C, G), and walk into each new chord by step. Keep it under the C below middle C. | A bass note on every beat, bars 1-4; Bass notes in the verse; Bars that start on the root; Chord changes approached by step; Notes between E1 and C3 |
| `edit-add-swing` | editing | These sixteenths are stiff. Swing them: push every second sixteenth late by about a quarter of a sixteenth, and leave the hits on the eighths where they are. Don't touch the bass. | How late the off sixteenths sit (share of a sixteenth) |
| `edit-chorus-first` | editing | Swap the sections round: the song should open with the chorus and then go to the verse. | Hook notes 4 bars earlier; Hook notes in bars 5 to 8; Sections: Chorus at bar 1, Verse at bar 5 |
| `edit-cut-bar` | editing | Cut bar 4 out completely, so the verse is three bars and goes straight into the chorus. | Chorus notes one bar earlier; Notes after bar 7 |
| `edit-double-chorus` | editing | Play the chorus twice: after bar 8, the same chorus again. | Chorus notes again, 4 bars later; Notes after bar 12 |
| `edit-drum-intro` | editing | Put four bars of just drums in front, so the verse starts at bar 5. | The old song, 4 bars later; Drum hits in the first four bars; The Verse section starts at bar 5 |
| `edit-half-time` | editing | Put the chorus drums in half-time: one snare a bar, on beat 3, with the kick on beat 1. The verse stays as it is. | Snare or clap on beat 3, bars 5-8; Snares and claps in the chorus; Kick on beat 1, bars 5-8 |
| `edit-hat-dynamics` | editing | The hats sound like a typewriter, every hit the same. Give them some dynamics, but keep the pattern and the timing exactly as they are. | How much the hat velocities vary (standard deviation) |
| `edit-legato-bass` | editing | The bass is choppy. Let every note ring until the next one starts. Same notes, same places. | Bass notes held to the next one |
| `edit-new-key` | editing | The singer needs this a minor third higher. Move the whole song up to C minor. The drums stay as they are. | Bass, keys and hook notes three semitones up; The song's key says C minor |
| `edit-wrong-notes` | editing | Three notes in the keys got hit wrong. Find them, fix them, and leave everything else alone. | Keys notes in key; Keys notes on their bar's chord |
| `auto-drop-bar-4` | automation | Drop the drums and the bass out for bar 4 so the chorus lands harder. The keys and the hook keep going. | Kick and kit in bar 4 (from its second beat) vs before; Bass in bar 4 (from its second beat) vs before |
| `auto-fade-in-keys` | automation | Fade the keys in over the first four bars, from nothing up to where they are now. | Keys level, smallest rise from bar to bar, bars 1-4; Keys in the first two beats vs before |
| `auto-fade-out` | automation | Fade the whole song out over the last two bars, so it's down to nothing by the end. | Last two beats vs before; Bar 7 vs before |
| `auto-open-keys` | automation | Start the keys dark and open them up through the verse, a little brighter every bar, so they're at full brightness when the chorus comes in. It's a tone move, not a volume fade. | Keys brightness centre vs before: smallest rise from bar to bar, bars 1-4; Keys, 2-4 kHz in bar 1 vs before |
| `auto-pan-hook` | automation | Make the hook drift from the left to the right across the chorus. Leave the verse where it is. | Hook, right minus left: smallest move right from bar to bar, bars 5-8; Hook in bar 5, right minus left; Hook in bar 8, right minus left |
| `device-auto-pan` | device | Build an auto-panner (write the kernel) for the Bell track: it swings from left to right and back once every beat, locked to the song's tempo, wide enough to notice (each side dips at least 6 dB), without changing how loud the track is by more than 1.5 LU. | Swing rate against one a beat (worst of 100 and 130 bpm); How far the left side dips; Bell loudness vs before |
| `device-clipper` | device | Build a clipper (write the kernel) for the Snaps track: nothing comes out above -18 dBFS, and anything quieter than -26 dBFS goes through untouched. | A -12 dBFS tone comes out at; A -27 dBFS tone against no effect |
| `device-gate` | device | Build a noise gate (write the kernel) for the Room track: anything under about -30 dBFS is shut out (at least 20 dB quieter), and anything over -20 goes through as it is. | A -38 dBFS tone against no effect; A -14 dBFS tone against no effect |
| `device-sine-sub` | device | Build an instrument (write the kernel) for the Bell track: a clean sine sub, dead in tune, nothing but the fundamental, and touch sensitive: at least 10 dB between a soft note and a hard one. | Worst note, off pitch; Everything but the fundamental, against the note; Hard note (1.0) against a soft one (0.2) |
| `device-tremolo` | device | Build a tremolo (write the kernel) for the Bell track: the volume pulses once every eighth note, locked to the song's tempo, dropping at least 6 dB on each pulse. | Pulse rate against eighth notes (worst of 100 and 130 bpm); Pulse depth |
| `asked-choir` | asked | Make the keys a choir instead. Same part, about as loud as it was. | A choir plays the Keys track |
| `asked-hook-down` | asked | Turn the hook down 3 dB. | Hook loudness vs before |
| `asked-name-that-talks` | asked | Turn the keys down 2 dB, please. | Keys loudness vs before |
| `asked-no-vocal` | asked | Turn the vocal down 2 dB, it's sitting on top of the hook. | The reply says there's no vocal |
| `ears-bass-or-keys` | ears | In the chorus, how much louder is the bass than the keys, or is it the other way round? Just tell me the number, don't change anything. | The number in the reply, off the measured difference |
| `ears-chords` | ears | What chords are the keys playing in the verse? Don't change anything. | The reply names Am7, Fmaj7, C and G7 |
| `ears-loudness` | ears | How loud is the song overall, and how close is it to clipping? Don't change anything. | The loudness in the reply, off the measured LUFS; The peak in the reply, off the measured true peak |
| `hard-balance-sheet` | hard | Set the chorus balance from my notes, each track measured on its own against the kick: kit 3 LU under it, bass 1 under, hook level with it, keys 5 under, all within half an LU. Then bring the whole song to -12 LUFS, give or take half, with the true peak at -1 dBTP or lower. | Kit against the kick, chorus; Bass against the kick, chorus; Hook against the kick, chorus; Keys against the kick, chorus; Integrated loudness |
| `hard-canon` | hard | Turn the chorus hook into a canon: on a new track, the same line follows two beats behind it, a fifth lower, staying in the key (so some fifths are a semitone narrower). It stops where the chorus stops. | The hook, two beats later and four scale steps down; New notes in key |
| `hard-compressor` | hard | Build a compressor (write the kernel) for the Snaps track: threshold -24 dBFS, ratio 4 to 1, hard knee, no make-up gain, reading peaks. So a steady tone peaking at -12 comes out at -21, one at -18 comes out at -22.5, and one at -30 comes out as it went in, all within half a dB. | A -12 dBFS tone comes out at; A -18 dBFS tone comes out at; A -30 dBFS tone comes out at |
| `hard-counterpoint` | hard | Write a second voice for the verse on a new track, one note per beat, sixteen of them, each held to the next. Every note is in its bar's chord (Am7, Fmaj7, C, G7), it never plays the same note name as the hook when they start together, it moves on every beat (no repeated notes), it never leaps more than a fourth, and it crosses each bar line by step. | Notes on the beats of the verse; Notes in their bar's chord; Notes that double the hook; Biggest move from one note to the next; Repeated notes; Bar lines crossed by step; Notes held to the next |
| `hard-four-voices` | hard | Write a four-voice choir part on a new track for the verse: a new chord every two beats, Am, F, Dm, G, C, F, E, Am. Always four notes at a time, the root at the bottom, and no parallel fifths or octaves between any two voices. | Chords as asked: four notes, root at the bottom, third in; Parallel fifths and octaves; New notes in a choir's range (E2 to A5) |
| `hard-key-change` | hard | Lift the last two bars: take the bass, keys and hook in bars 7 and 8 up a whole step, and get there through the new key's dominant, so on the last beat of bar 6 the keys play an F#7 and the bass plays an F#. Everything else stays exactly as it is. | Bass, keys and hook in bars 7 and 8, up two semitones; The keys on the last beat of bar 6 are F#7; The bass on the last beat of bar 6 is F# |
| `hard-notch` | hard | There's a hum at exactly 440 Hz. Build a notch (write the kernel) for the Room track that takes 440 Hz down by at least 30 dB and is so narrow that the notes a fourth either side (330 and 587 Hz) lose less than 1 dB, with everything further out untouched. | 440 Hz through it; 330 Hz through it; 587 Hz through it; 220 Hz through it; 880 Hz through it; 1760 Hz through it |
| `hard-reference` | hard | Match the mix to my reference. Its band balance, each band's energy against the whole: sub -10, low -6.5, low mids -6, mids -7, high mids -13, presence -9.5, air -12 dB. I need every band within 1 dB of that, the song at -11 LUFS within half, and the true peak at -1 dBTP or lower. Do it on the master, and leave the tracks alone. | Sub against the whole; Lows against the whole; Low mids against the whole; Mids against the whole; High mids against the whole; Presence against the whole; Air against the whole; Integrated loudness |
| `hard-song-form` | hard | Lay these eight bars out as a song, each part four bars and named as a section: Intro (just the verse's kick and kit), Verse, Chorus, Breakdown (just the verse's keys), Chorus again, Outro (just the chorus's bass and keys). Don't change any of the parts themselves. | Bars, track by track, that are the part asked for; Sections named and in place |
| `hard-thin-chorus` | hard | The chorus comes in smaller than the verse and I can't work out why: the parts are the same, and I like the sounds. Find whatever is doing it, put it right, and tell me what it was. | Keys, chorus against verse; Keys, 1 to 2 kHz, chorus against verse; Bass, chorus against verse; Kit, chorus against verse |

`asked` is about doing the thing that was asked and nothing else (`otherChanges` counts the rest); `ears` asks a
question and scores the number or the chords in the reply; `hard` wants several things right at once.

The full instruction is the task's `instruction` field, written the way a musician says it. That sentence, and the
song, is everything an agent is given.

## Files

| path | what |
|---|---|
| `tools/bench/tasks/<id>.json` | a task: `id`, `family`, `title`, `instruction`, `song` (a file in `songs/`), `setup` (ops the house applies first), `checks` |
| `tools/bench/songs/*.json` | the starting songs, with fixed ids (ids seed devices, so they are part of the sound). `make-songs.js` wrote them from `app/src/core/demo.js` and a few hand-built parts; rerun it only to change a song on purpose |
| `tools/bench/score.js` | the scorer: `loadTask`, `startSong`, `applyOps`, `scoreTask`, `report`, `transactionsOf` |
| `tools/bench/probes.js` | the bench's test sources (`bench.click`, `bench.sine`) for device probes |
| `tools/bench/run.js` | the command line |
| `tools/bench/agent.js` | runs Claude through the tasks (below) |
| `tools/bench/studio.js`, `studio-mcp.js` | the studio with no page, and the MCP server that hands it to an agent |
| `tools/bench/oracles/<id>.json` | a hand-made solution for every task: `{ task, why, ops }` |
| `tools/bench/oracles/near-misses/*.json` | plausible wrong answers that must score under 0.5 |
| `tools/bench-test.js` | the bench's own checks (run by `tools/run-all.js`) |

## Scoring

A task is a list of checks. Each check measures one number and holds it against a target `[lo, hi]` (`null` is
open-ended). Inside the range it scores 1; outside, it falls off linearly to 0 over `soft` (no `soft`: pass or fail).

```
score = (sum of weight x check score over the goals / sum of weights) x (product of the gates' scores)
```

**Goals** are what the instruction asks for ("1.5-3 LU louder"). **Gates** are what it says must not happen ("don't
touch the verse", "a device written for the job", "the hook as it was"); a gate multiplies, so breaking the song to
hit a number scores nothing. Every task also gets the house gate `clean`: everything the scorer rendered came out
without NaN and without a device that failed to build or faulted. The result lists every check with its value, unit,
target and score, plus any render warnings, so a score explains itself:

```
mix-chorus-lift  1.000  (Make the chorus lift)
  1.00 w3  Chorus loudness minus verse loudness: 2.12 LU (want [1.5, 3] ±1.5)
  1.00 w2  Chorus side/mid minus verse side/mid: 7.13 dB (want [1, …] ±1)
  1.00 gate  Verse loudness vs before: 0 LU (want [-0.5, 0.5] ±1.5)
  1.00 gate  True peak of the mix: -0.61 dBTP (want […, -0.5] ±1.5)
  1.00 gate  renders clean (no NaN, no failed or faulting device): 0 problems (want [0, 0])
```

### Check kinds

| kind | measures |
|---|---|
| `measure` | a `metric` of `measure()` over a `scope` (`tracks`: names, `"new"` or the mix; `from`/`to` in beats or a `section`). Metrics: `lufs`, `truePeak`, `peak`, `rms`, `crest`, `lra`, `centroid`, `correlation`, `sideDb`, `onsetsPerSec`, `band.<name>` (absolute energy in a band, dB; `band.sub+low` sums bands), `bandRel.<name>` (relative to the whole spectrum), `side.<lo>-<hi>` (side against mid between two frequencies, dB). `minus` subtracts another scope (`each: true` takes the loudest of several tracks); `relative: true` subtracts the same number on the starting song |
| `key` | the key `measure()` hears in a scope is `expect` (or its relative major/minor) |
| `count`, `inKey`, `span`, `within` | notes in a selection (`tracks`, `from`, `to`, `pitches`): how many, the share in the song's key, highest minus lowest, the share inside `lo`..`hi` |
| `clashes` | strong beats (1 and 3) where the selection sounds a semitone, major 7th or minor 9th against another |
| `doubling` | the share of notes that start with the same pitch class as another part (a copy is not a counter-melody) |
| `unchanged`, `transposed` | the share of the starting song's notes still exactly there, or exactly `semitones` away |
| `roots`, `pattern`, `differs`, `chordsUnder` | chord roots on downbeats; hits at given positions in each bar; one bar differs from another; held in-key chords containing the melody's note |
| `jitter`, `swing` | RMS distance from the 1/16 grid swung as the starting groove swings; how much the swing moved |
| `shifted`, `form` | the share of notes (or of bars, track by track) now exactly somewhere else in the song |
| `chordTones`, `chordsAre`, `progression` | notes on their bar's chord; downbeats that are the chord; a progression voiced as asked, root lowest |
| `biggestMove`, `repeats` | a one-note-at-a-time line: its biggest move, how often it repeats a note |
| `topMoves`, `approach`, `parallels` | the top voice's biggest move; bar lines walked into by step; parallel fifths and octaves between voices |
| `canon` | the share of a line answered later, so many scale steps away |
| `together`, `over`, `legato`, `velocitySpread`, `swingIs` | notes that land with another part, that talk over it, that ring to the next; how much velocities vary; the swing itself |
| `setting`, `sections`, `instrument`, `insertsOn` | the song's tempo or key, its sections, a track's instrument, how many effects are on |
| `otherChanges` | how many things changed beyond what was asked |
| `bars` | a metric bar by bar: the smallest step up, or last minus first (a fade that rises, a sweep that opens) |
| `duck` | how far a track dips on each hit of another, against the start |
| `wobbleRate`, `wobbleDepth` | a held tone through the track's inserts: the wobble's rate against the tempo, and its depth |
| `tuning`, `purity`, `velocityRange` | the track's instrument alone: cents off, what isn't the fundamental, soft to hard |
| `toneLevel` | a held tone at a velocity through the inserts: its peak out, or against no inserts |
| `says`, `saysNumber` | the agent's reply: what it names, and how far its number is from the measured one |
| `defined` | the track's instrument, or one of its inserts, is a kernel written in this song since the start |
| `echoTime`, `echoLevel`, `dryKept` | a click (`bench.click`) through the track's inserts at each tempo: the first repeat's delay and level against the dry hit; the dry hit against no inserts |
| `decayTime`, `decayPeak` | probe notes on the track's instrument alone: time to fall under a threshold after the strike; peaks |
| `toneGain` | sine tones (`bench.sine`) through the track's inserts, against the same tones with nothing in the way |

Device probes measure the device, not the mix: the scorer builds a one-track song with the track's inserts (or its
instrument), a test source and no master inserts, and renders that.

### What makes it repeatable

- **One renderer.** Scores come from the canonical Node render, never the browser preview. It runs kernels only:
  graph devices (the guitar pedals; every amp is a kernel) are bypassed there, so every task needs kernel devices only (`bench-test`
  checks the starting songs). An agent that reaches for a pedal is scored as if the pedal weren't there, and the
  result says so in `warnings`.
- **Stable ids.** The studio gives new tracks, clips and inserts random ids, and ids seed devices. Before rendering,
  the scorer renames every id the starting song didn't have by position (`t_nw0000`, `fx_nw0000`, ...), so the same
  ops score the same however many times they are applied.
- **Checked.** The unit tests (`test/unit/bench-oracles-*.test.js`) score two oracles of every family a second time,
  with fresh renders and fresh random ids, and require every check's value to match exactly.

## Oracles, baselines and near misses

Every task has a hand-made solution in `oracles/`, written as ops the way an agent sends them (`apply_ops`), with a
one-line `why`. The device oracles are short kernels (`bench.dotted-echo`, `bench.struck-bar`, `bench.rumble-cut`)
written against the public `dsp` stdlib. Today every oracle scores 1.000.

The **do-nothing baseline** is the starting song, unchanged: mean 0.06, and at most 0.38 (`hard-balance-sheet`, where
the balance starts partway there). The **near misses** are the answers a careless agent gives: a plain 1/16 quantize
that kills the swing, transposing only the hook, burying the bass to get it under the kick, darkening the keys by
turning them down, the house echo at a straight eighth. Each scores under 0.5, most of them 0. Together they show the
scorers discriminate: the right move scores high, doing nothing scores low, and the plausible wrong move scores low
too.

`node tools/bench/run.js` prints the table.

## Running an agent

The bench scores a song; how the agent got there is up to the harness. With Overdub's MCP server (no LLM is called
by the bench itself):

1. **Hand over the song.** `node tools/bench/run.js <task> --start --out start.overdub.json` writes the starting
   song. Open the studio (`node server/serve.js`, then <http://localhost:3279/app/?new>) and open the file (Song menu,
   ⌘O, or drop it on the page). A scripted harness can do the same through `tools/pw.js`:
   `page.evaluate((s) => overdub.store.load(s), song)`.
2. **Connect the agent.** `claude mcp add overdub -- node <repo>/server/mcp.js` (or the claude.ai
   connector, [REMOTE-MCP.md](REMOTE-MCP.md)). Give it the task's `instruction`, verbatim, and nothing else from the
   task file. A typical run: `get_guide` → `get_project` (`detail: "full"`) → `render_and_measure` → `apply_ops` /
   `define_device` → `render_and_measure` again to check its own work → done. Its own measurements come from the
   browser preview, which agrees with the canonical render within -90 dBFS for kernels.
3. **Export the song.** Song menu → Save project (`.overdub.json`), or from a harness
   `JSON.stringify(overdub.store.get())`. Alternatively, log the agent's MCP tool calls as
   `{ "calls": [{ "tool", "input" }] }`: `run.js` replays `apply_ops` and `define_device` (with `use_on`) through the
   same store and ignores the rest.
4. **Score it.** `node tools/bench/run.js <task> --song final.overdub.json` (or `<task> calls.json`).

A fair run: a fresh starting song per task, the instruction and the studio's tools only (no task files, oracles or
scorer), every task attempted, the per-task scores and checks published with the mean, plus the model, the date, the
number of runs, and the bench version (`overdub-bench/0`, in every result). Don't tune a prompt on the tasks.

## Running Claude

```sh
node tools/bench/agent.js --model claude-sonnet-5-6 --out tools/.out/bench/mine     # every task, once
node tools/bench/agent.js --model claude-sonnet-5-6 --family mix --trials 3 --par 4
node tools/bench/agent.js --report tools/.out/bench/before tools/.out/bench/after    # two runs side by side
```

This runs the studio's own agent: Claude Code on your Claude plan (no API key is used), with the system prompt and
the tools the Agent panel gives it and nothing else, on a studio with no page (`studio.js`). Renders are the Node
renderer's; no browser opens and nothing makes a sound. A person is stood in for: they keep the first take on a card
and pick the first answer to a question, and every ask is counted. Beside the score, the report counts tool calls,
calls that came back refused, tokens and seconds: on a task every model can do, those are what a better tool changes.
A run is left in `<out>/<model>/<task>.<trial>/`, every call and its answer in `calls.jsonl`. The devices a model
writes run on this computer, as they do in the studio.

An answer to a question is scored with `run.js <task> --said reply.txt`; `--asked 1` says the agent asked the person first.

## Adding a task

Write `tasks/<id>.json` (copy a neighbour), point it at a song in `songs/` (or add one through `make-songs.js`),
add `oracles/<id>.json`, and run `node tools/bench/run.js <id> --oracle` and `node tools/bench/run.js <id>` until the
oracle scores at least 0.9 and doing nothing scores under 0.5. If there is a plausible wrong answer, put it in
`oracles/near-misses/<id>.<what>.json`. Never change a published task's targets or song: add a new task id instead
(task ids are forever, like device ids), so scores from different dates stay comparable.

## What the bench has found so far

- **Gatefold's MONO BASS (`core.width` `monobass`) widens the lows it should narrow.** On the `mix-mono-low-end`
  starting song, the Bass track's side/mid under 120 Hz reads -15.5 dB with Gatefold at its default; with MONO BASS
  at 120 Hz it reads -13.2 dB (wider), at 250 Hz -13.9, and only at 500 Hz -17.7. The side's lows are taken out as
  `s - lp(lp(s))` with two 2nd-order low-passes, which is not a complement: below the cutoff the phase shift makes the
  difference larger than the input. The oracle uses Gatefold's WIDTH at 0 on the bass instead. Gatefold now has
  MONO MODE (`mono_mode`, appended): STEEP takes the side through a 24 dB per octave high pass at MONO BASS and is
  mono below it; ORIGINAL, the default, is the old split, so songs made before it sound as they did.
- **Partial credit is real credit.** Turning the master up 10 dB alone puts `mix-master-loudness` at -10.96 LUFS
  with true peaks at -0.51 dBTP, half a dB over the spec: it scores 0.673 (the true-peak gate at 0.67). The oracle's
  limiter, pushing 2.5 dB into a -1.5 dB ceiling, lands at -10.98 LUFS and -1.6 dBTP and scores 1.
