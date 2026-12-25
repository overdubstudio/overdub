# The singing sheet: vocals over the guitar, on a sheet of paper

*7 November 2026. Design for the front room (room.place `acoustic`) on this branch. AJ answered §7's questions the same
day; §7 now records what was decided, and where an answer cut something from the plan it's marked **dropped** where it
was. Stream 0's seams are built and frozen (§6). It answers AJ: "there should be the ability to add singing tracks too over the guitar you've already recorded.
I kind of imaged the singing view to be like a hand written looking sheet of paper with the chords and sections listed
w/ the lyrics written somehow around them. you could type in lyrics or you could have them auto inferred from actually
singing for each section. might be worth running some research to see how singers actually take notes / record new
songs like this." It builds on [`LIVE-ROOM-MODE.md`](LIVE-ROOM-MODE.md) §6 (the kitchen table's paper) and
[`GUITAR-ROOM.md`](GUITAR-ROOM.md) (the take loop) and doesn't repeat them. Three reports sit behind it, none
committed: how singers write and track vocals [singers], getting words out of singing in a browser [capture], and a
read-only map of this code [code]. The earlier songwriter report, `research-songwriters.md` in the live-room
worktree's `tools/.out/mode/`, covers sheet formats, the work tape and one-mic balance, and isn't repeated here.
Code is cited as `file:line` on this branch.*

**The mock:** `design/mock/singing-sheet/index.html`, served at `/design/mock/singing-sheet/`. It's one static
screen: a voice take rolling on the chorus, with the line being sung on the stand and the paper beside it.
`node design/mock/singing-sheet/shoot.js` writes `tools/.out/singing-sheet-desktop.png` (1440 x 900) and
`singing-sheet-phone.png` (390 x 844), plus the phone's whole page, `singing-sheet-phone-full.png`.

**Evidence**, as in LIVE-ROOM-MODE.md: **[strong]** a controlled study, a large sample, or a product's shipped
behaviour from its own docs; **[moderate]** a small study or a reputable review; **[weak]** a vendor, a forum, a
producer's blog, a search snippet; **[inference]** our reasoning; **[code]** what Overdub does today. A number marked
*to measure* is a target, not a result.

---

## 0. The short version

1. **The sheet is the kitchen's paper, moved into the front room.** It keeps the song's `sheet` field, the `sheet.*`
   ops and `createPaper` (`app/src/ui/liveroom/paper.js`). Chords stay on their syllables as ChordPro brackets, each
   section is written once, and the flow line, the crossings-out and the bylines all come with it. What changes is
   the look: the words and chords are set in a hand (Kalam, SIL OFL), the lines are ruled, and pencil marks are
   grey. A **margin** shows the takes for each line.
2. **Singing can be added after the guitar.** A new value, `room.voice: 'over'`, adds a Voice track without touching
   the guitars' inputs, so it's allowed once the song has takes. The refusal stays only for `'with'` (the split
   take), because that moves the guitars to input 2.
3. **A voice take is a part's third side, V**, next to L and R. It uses the same take loop: R to record from a
   count-in, then Keep, Toss, Again, and ↑ ↓ to choose which take plays. The voice takes the MacBook's own mic by
   default, while the guitar stays on the Scarlett; a mic on the interface's input 1 can be picked instead. The room
   switches the input to the voice device for the take and back to the Scarlett afterwards. **Headphones are
   required** for a voice take: the room asks before the first one of a visit, and the take doesn't start until
   they're on (§4.4).
4. **While you sing, the paper becomes a music stand.** It sits at the top of the screen under the laptop's camera
   and shows the line now, big, and the next line under it, with the next chord and the bar count. Nothing on it
   takes a key or moves except the line marker.
5. **Words go in by typing, or the room hears them from your singing.** v1 uses Chrome's built-in speech recognition
   running on the Mac (`processLocally`, a one-time 60 MB language pack), listening to the voice take's own track.
   What it hears goes on the paper as a **pencil draft** for you to fix and keep. It never writes over words you
   typed. It runs on the Mac only: your singing is never sent to Google, and where on-device recognition isn't
   available the room says so and typing still works.
6. **Comping is done by line on the paper**, the way producers mark a printed lyric sheet, **in this build** (AJ: "it
   is very smart to have many takes per line available to swap out"). Each line shows its take numbers in the margin
   and the circled one plays, with ✗, ♯, ♭ and ? as quick marks. Underneath, it's the take folder the room already
   has: one take's piece plays and the others are muted where it plays.
7. **The camera films voice takes like any other.** The music video's cut (`app/src/video/cut.js`) already shows a
   voice shot beside the guitar shot whenever both are heard. With a comped vocal **the picture follows the sound**:
   each line shows the take that sings it, so the mouth always matches (§5).

## 1. What singers do, and what the sheet takes from it

### 1.1 The habits

**The sheet is grouped and labelled by section, and chords sit over the syllable where they change.** Working sheets
are often printed words with chords added in felt pen "because they stand out better", and no verse or chorus is
split across a page [weak: goldguitars.co.nz/chord-charts]. The chord goes over the syllable where the harmony
starts, and inline ChordPro brackets keep it there when the words change [strong for the format:
en.wikipedia.org/wiki/ChordPro; moderate: berklee.edu/berklee-today/summer-2018/lead-sheet;
samuelstokesmusic.blogspot.com/2015/03/tips-for-creating-best-and-most-useful.html].

**A section that repeats is written once and called back by name**, for example `{chorus}` in ChordPro or a label
with an empty body in Chordmark (chordmark.netlify.app/docs/reference/sections). One charting guide disagrees for
performers: it says to write repeats out, because "back to the chorus" loses people reading from the sheet
[weak: samuelstokesmusic, above].

**Singers mark their sheets before they sing**, mostly with breath marks (a tick or an apostrophe where to breathe)
and phrase arcs, and also accents and dynamics. Songwriters mark stressed syllables. There's no standard mark for
melody or stress [weak: blog.songtive.com/?p=1665; 30daysinger.com/blog/phrasing-what-is-it;
makingmusic.ableton.com/the-rhythm-of-lyrics].

**Drafts are full of crossings-out, with alternate words written in the margins.** Dylan's, Cohen's, Prince's
and Cockburn's sheets all show this, and Prince's *Lovesexy* sheet is pencil with later changes in ink
[weak to moderate, archives and auctions: diffuser.fm/bob-dylan-lyrics-sold;
finebooksmagazine.com/fine-books-news/leonard-cohens-notebook-rare-book-week; library.mcmaster.ca/finding-aid/cockburn;
juliensauctions.com/en/articles/legends-music-handwritten-lyrics].

**The first words are scratch words.** Writers hum or mumble a melody over a track, or sing placeholders (*Yesterday*
began as "Scrambled eggs"; *Kodachrome* as "Coming home"). The words get thrown away, but the stresses, the rhyme
scheme and the timing stay [weak: izotope.com/en/learn/lyric-writing-tips-how-to-use-dummy-lyrics-in-your-song;
bmi.com/news/entry/how-to-write-to-a-music-track-the-art-of-toplining;
hub.yamaha.com/brand/creativity/the-power-of-the-placeholder; en.wikipedia.org/wiki/Scratch_vocal].

**Ideas pile up as untitled voice memos, kept away from the words they belong to.** Apps like Spit Notes ("Every
recording stays with its words") exist to fix that, and Hum allows one recording per entry, so people end up with
"Bridge v1, v2" [weak: guitarworld.com/blogs/songcraft-capturing-your-song-ideas;
apps.apple.com/ms/app/spit-notes/id6749466541;
macworld.com/article/223365/staff-picks-hum-is-the-little-songwriting-app-i-never-knew-i-needed.html].

**Vocals over a finished track usually go like this:** one pass top to bottom, then about three or four takes per
section, then a comp, then punch-ins only where a line needs one. Full takes keep the feel. Phrase-at-a-time tracking
can sound "synthetic and produced" and wears the singer out. For a punch-in, the singer sings along with the lines
around it [weak: izotope.com/en/learn/8-tips-for-perfect-vocal-comping;
blog.sonicbids.com/full-takes-or-section-by-section-which-vocal-recording-approach-is-better;
blog.discmakers.com/2018/10/tracking-vocals-one-phrase-at-a-time; violetrecording.com/how-to-punch-in-when-recording].

**Producers comp from a printed lyric sheet, one line per row, marking each take as it's sung.** Ways of doing it
include a tick grid per line, a colour per take, a star or an X, and Owsinski's ↑ sharp, ↓ flat, G, VG, X and ?.
There's no official layout [weak: izotope, above; gearspace.com/threads/vocal-tracking-session-flow.201247;
ultimatemetal.com/threads/vocal-comp-sheets.992240; uaudio.de/blog/studio-basics-vocal-comping, via a search
summary]. Comp by line or phrase. Comping word by word or syllable by syllable sounds unnatural. Cut in silences or
on consonants. Marks made while tracking often don't hold up when heard again later [same sources]. DAWs keep every
take and play only the chosen pieces: Logic's take folders and Quick Swipe Comping, Live 12's take lanes
[strong: support.apple.com/guide/logicpro/lgcp317d758e/mac].

**Reading while singing:** the words are best memorised. If they aren't, put them at eye level (looking down tightens
the throat), big, on something that doesn't rustle [weak: judyrodman.com/vocal-booth-7-tips-to-make-recording;
soundsheavy.pages.dev/recording-basics/recording-vocalist-comfort]. Karaoke displays show the line now with the next
one under it, and the highlight lands as each word starts, never late. Long lines make the highlight race
[weak: composer.betterlyrics.org/guides/karaoke-style-lyrics-guide; docs.youka.io/studio/layout-options].

**Apple's Voice Memos layering is the shipped version of "sing over the guitar".** It plays the first layer through the
iPhone's speaker and uses machine learning to take that layer out of the vocal. It needs an iPhone 16 Pro or later
[strong: macrumors.com/2024/12/11/ios-18-2-layered-voice-memo-recordings;
techcrunch.com/2024/12/11/apple-brings-layered-recordings-to-voice-memos-app-in-ios-18-2-update].

**Recognising words in singing works much worse than in speech.** Whisper's word error rate is 0.56 on Schubert's
*Winterreise* sung, against 0.14 on the same words spoken [moderate: aclanthology.org/2024.nlp4musa-1.3.pdf]. It's
26-36% on the Jam-ALT pop benchmark [moderate: arxiv.org/html/2408.06370v1]. Whisper also makes up text over silence
and music [moderate: export.arxiv.org/pdf/2501.11378].

### 1.2 What the sheet takes on, and what it leaves out

| Habit | The sheet | Why |
|---|---|---|
| Sections labelled, chords over the syllable | **Takes it** (it's the kitchen's model as it is) | ChordPro brackets keep a chord on its syllable while the words change, and during vocal takes the words change constantly. |
| Printed words, chords in felt pen | **Takes the look, in a hand throughout** (§2.3) | AJ asked for a hand-written sheet. Chords in a heavier pen than the words keep the felt-pen contrast. *Print the words* puts the words back in Atkinson for anyone who reads better that way. |
| A section written once, called back | **Takes it for writing.** The stand and the margin go in the order the song is sung | The paper keeps one Chorus. The second time it's sung, it gets its own takes ("Chorus again at the end, as written above. Its own takes: none yet"), because a second chorus is often sung and comped differently. Writing it out again would break "write it once". |
| Breath ticks, emphasis, melody arrows | **Takes a small set**: ✓ breathe, an underline for stress, ↑ ↓ for where the melody goes, ~ to hold | They're in pencil, so they read as the singer's own notes. They're stored in the line itself, so they stay on their syllables like chords do (§2.1). No notation to learn. |
| Nashville marks (diamond, push) | **Leaves them out** | The parser already reads numbers. Marks for the band's rhythm don't help a singer, and players use them differently. |
| Crossings-out and margin alternates | **Takes both** | Crossings-out exist already (`markTake`). Alternates are new: one or two other versions of a line kept in the margin beside it (§2.1), so you can try line B on the next take without losing line A. |
| Scratch words, mumbled first takes | **Takes it** | An empty section can still be sung. A mumbled take is a normal take, and it's labelled *scratch* when its words aren't the paper's (§3.2). It gives the lines their timing even when the recognizer hears no words. |
| A take kept with the words it was sung to | **Takes it** | Each section's voice takes sit in its margin, so they're never filed away from the words. |
| One pass through, then 3-4 per section | **Takes it** | *Sing it all the way through* is on the paper, and recording by section is the default. The room counts the takes and says so at five. It never blocks a take. |
| Punch a single line, singing along | **Takes it, in the comp stage** (§4.6) | Tapping a line and pressing R plays from the line before and records only that line. |
| Comp by line on the lyric sheet | **Takes it** (§4.6) | A sheet of paper is what AJ pictured, and it's also what a comp sheet is. |
| A colour per take; stars | **Leaves them out** | The brand allows no colour by who did what and no stars in the room (BRAND.md, "The live room"). Take numbers in ink, with the playing take circled, do the same job. |
| Word or syllable comping | **Leaves it out** | It sounds unnatural, and the cut belongs in a silence. |
| Marks made while singing, trusted | **Leaves that out** | Marks made during a take are provisional. *Hear it line by line* afterwards is where the circle actually gets set. The room never picks a take without saying so. |
| Karaoke: the line now, the next line | **Takes it** (§2.4) | The marker moves to the next line a beat early, never late. Long lines wrap at a breath mark. |
| Eye level, nothing rustling | **Takes it** | The stand sits at the top of the screen, under the webcam, with no buttons in the reading area. |
| ML isolation of the voice from the speakers | **Can't, in a page. Headphones are required** for a voice take (§4.4) | Apple needed new hardware to do it. AJ chose headphones over an echo-cancelled speakers take (§7.3). |
| AI fills the blanks, rhyme highlighter (Spit Notes) | **Leaves them out** | LIVE-ROOM-MODE.md §6.1 kept "help with words" out: words are what writers find hardest, and whole-song tools skip the steps where songs get written. Claude can still edit a line it's asked about, signed in cool ink. |
| Words heard from singing | **Takes it, as a draft** (§3) | Error rates on singing mean it has to be pencil you correct, never the sheet itself. |

## 2. The singing sheet

### 2.1 What's on it

Top to bottom, as in the mock:

- **The header.** The song's title in the hand, then the slates in mono capitals (*CAPO 2 · SOUNDS IN A · 3/4 · ~96
  BPM*), then the flow line (*V1 · C · V2 · C*) with the part playing underlined. The header stays put while the
  page follows the playhead, so you always know where you are in the song.
- **Its tools.** *Sing it all the way through* (a voice take of the whole song: §4.2), *Hear it line by line* (the
  comp's listen-back: §4.6) and *Print the words* (§2.3). The kitchen's *New verse*, *Chorus*, *Bridge* and *Paste a
  song* stay at the foot of the page.
- **Sections.** The name in a hand-drawn box, and a pencil note beside it: *2 takes · 1 was scratch*, *2 takes, the
  third rolling*, *no takes yet*.
- **Lines.** The words sit on a ruled line, with each chord over its syllable in a heavier pen. A chords-only line is
  written in bars (`| G | Em | C | D |`), exactly as the kitchen's `isBars` lines are.
- **The singer's marks**, in pencil (`--ink-3`): ✓ breathe after a word, a stress underline, ↑ ↓ over a syllable,
  ~ to hold. They're stored in the line as ChordPro annotations, the bracket form ChordPro already defines for text
  that isn't a chord: `Down by the [Em]water line[*✓]`, `[C]Playing [D]half[*↑] a [G]rhyme`. Because they're inline
  brackets, `setWords` keeps them on their syllables the same way it keeps chords. `formatSheet` writes them into a
  `.cho` file that other ChordPro apps print. The stress underline is `[*_]` before the word.
- **Crossings-out.** These are the kitchen's: the words as the last take sang them, struck through above the line,
  until the next take.
- **Alternates**, in pencil in the right margin beside the line: *↙ the moths don't mind*. Pressing one swaps it with
  the line, and the old line becomes the alternate. That's one step, and it's undoable. An alternate someone else
  wrote carries its byline: the mock's is Claude's, *the moths don't mind · Claude*, the name in `--ink-agent`.
- **The take margin** (§4.6): a column headed *takes*, where each line shows its take numbers. The circled number is
  the take that plays that line. A pencil-grey number is a scratch take. ✗ means no, ♯ ♭ mean sharp or flat, ? means
  not sure, and an amber dot is the take recording now. Under the section, a pencil foot says what plays: *Plays 2,
  1, 2, 2.*
- **An empty section's offer.** When a section has chords and no words (the kitchen's *New verse* copies the chords
  across), a dashed box sits under it: *No words yet. Sing it, mumbles and all, and what's heard goes down in pencil. Or
  type them.* with **Sing Verse 2** and **Type the words**, and a small-print line saying where the audio goes (§3.3).
  The house speaks unsigned (BRAND.md, "The talkback"), and none of the room's lines today says "I"; an "I" here would
  read as Claude.
- **Bylines.** These are the kitchen's rule: a line anyone else wrote ends with *· Claude* or a guest's name in
  `--ink-agent` or `--ink-human`. Your own lines and the house's carry none. No line is tinted by who wrote it.
- **The legend**, in small print at the foot: what ②, ✗, ?, ♯ ♭ and the pencil marks mean.

### 2.2 What's the kitchen's, and what's new

**Reused as it is [code]:**
- the `sheet` field and its shape: `{ v, capo, time, notes, sections: [{ id, name, lines: [{ id, text, by }] }] }`
  (`core/liveroom/model.js:66-79`)
- the ops `sheet.set`, `sheet.section.add|set|remove` and `sheet.line.add|set|remove`, each with its inverse
  (`core/liveroom/sheet-ops.js:1-25`)
- the text helpers `lineParts`, `setWords`, `chordRow`, `newVerse`, `parseSheet`, `formatSheet` and `pasteOps`
  (`core/liveroom/sheet-text.js`)
- the link from a song part to a sheet section: `room.parts[id].sheet`, or the same name
  (`ui/liveroom/paper.js:289-292`)
- the playhead tick and page-follow, `markTake`'s crossings-out, the chord row, paste, and the capo with its sounding
  key

**Changed in `createPaper`.** Every change is additive. The kitchen calls it as before and sees nothing different
(`ONLY=kitchen` holds that).
The exact shapes are frozen in §6 (stream 0); in short:
- `createPaper({ ..., look: 'hand' | 'print', margin })`. `look` picks the face (§2.3). `margin(sec, line)` returns
  the element for the right margin (and `margin(sec, null)` the section's foot), so the front room fills it with takes
  and the kitchen passes nothing.
- `ensure: 'edit'` stops writing a blank paper on mount. Today it dispatches one, signed `overdub`, as soon as the
  paper opens (`paper.js` `ensure()`), which puts a History step in just for opening it. In the front room the paper is
  made on the first edit, or by an offer; the kitchen keeps `'mount'`.
- The talkback lines come in as a parameter (`lines: { table, unknown, blank, capoAfter, read }`) instead of the
  kitchen's `k.*` ids, so the front room can speak in its own voice.
- `follow: 'lines'` moves the tick from the part's line times when it has them (`room.parts[part].lines`, §3.4,
  §4.7). Without them, it keeps dividing the section evenly. The tick moves a beat early, never late.
- `stand()` is new: it returns the singing view's model (§2.4), the line now and the next line with their chords, for
  whoever draws the stand.
- `draft(sectionId, rows, { keep, fix })` is new: the words heard from singing, in pencil under a section (§3.2).

**New in the song** (the whole list is in §4.7): the line field `alts` and its op `sheet.line.alts`; two keys on a
part, `lines` (where each line starts in that part) and `marks` (the comp marks), set with the existing
`room.part.set`; and the `room.voice` value `'over'`. The timing and the marks live on the part, not on the sheet's
line, because one sheet section is sung in several parts (the Chorus twice), and each time it's sung and comped
differently.
`sheet-text.js` learns to read `[*…]` annotations as marks, not chords: `lineParts` gives them as `{ mark }` pieces,
and `chordsOf` and `sheetChords` skip them.

### 2.3 How it looks hand-written and stays readable

**The face.** It's **Kalam** (Indian Type Foundry, SIL Open Font License 1.1, no reserved names;
github.com/google/fonts/tree/main/ofl/kalam), in three weights:
- 700 for chords, section names and the title (the felt pen)
- 400 for the words (ink)
- 300 for alternates and notes at 15 px and over (pencil)

I compared it with Patrick Hand and Caveat at 22-48 px on `--paper`. Patrick Hand is the most upright, but it has
one weight, so chords and words couldn't differ. Caveat looks most like real handwriting, but it's narrow and harder
to read at a lyric's size. Kalam reads well at 21 px on the page and 46 px on the stand, and its weights give the
pen-and-pencil contrast the research describes [inference, from rendering them].

**Figures stay in Atkinson.** Kalam's 1 is a single stroke that reads as l or / (the mock's first render had "Verse
I" and take numbers that looked like slashes). So the `@font-face` rules leave the digits out of Kalam's
`unicode-range` (U+0030-0039), and figures fall through to `--font-ui`, Atkinson Hyperlegible Next, the face the brand
chose for telling 1, l and I apart. The same applies to ♭ and ♯, which Kalam lacks. In the hand, chords are written
the way people write them by hand (*Bb*, *F#m*), and the slates keep their ♭.

**Where it goes in the app** (stream A):
- the files: a Latin subset of each weight in woff2 under `app/style/fonts/kalam/`, with `OFL.txt`. The whole TTFs
  are about 430 KB each because they include Devanagari. The subsets should come in under 40 KB each (*to measure*).
- an `@font-face` per weight in `app/style/fonts.css`, with the range rule above
- the token `--font-hand: 'Kalam', var(--font-ui)` in `tokens.css`
- `font-src 'self'` covers it, and `tools/brand-test.js` checks that the face loads

It's a fourth face in BRAND.md's Typography table, whose opening line says "Three faces". `app/style/fonts/` already
serves five families: those three, plus Rubik Dirt and Silkscreen for the device faces' lettering, which the table
leaves out. So Kalam would be the sixth family on disk. The table needs a row and that sentence a fix: "`--font-hand` |
Kalam | the live room's paper only: the words and chords a musician writes. Never in the control room, never on a
button." "The kitchen's paper" bullet under The live room becomes "The paper".

**The tokens**, all existing ones except `--font-hand` and one tint:
- `--paper`, with the fine grain the brand puts on paper
- `--ink` for words and chords (15.5:1)
- `--ink-2` for the next line on the stand
- `--ink-3` for pencil (4.9:1: AA for text, so pencil stays at 15 px or larger, and Kalam 300 only at 15 px and up)
- `--paper-rule` for the ruled lines and the margin rule
- `--ink-human` and `--ink-agent` for bylines only
- the highlighter on the line being sung: the room's amber lamp (`#ffc85a`) at 50% on cream, about `#fad998`. `--ink` on
  it is 13.6:1 and `--ink-2` 7.1:1, but pencil (`--ink-3`) drops to 4.3:1, under AA, so the singer's marks on the lit
  line are drawn in `--ink-2` (computed from the tokens; brand-test should hold it). It's a marker for "now", not for
  authorship. Warm and cool stay for bylines alone.

The rest of the hand-drawn feel is CSS: a hand-drawn box round section names (uneven radii, rotated by a degree), a
circle round the playing take, an alternate rotated by 2.5°. No images, and nothing that moves.

**Accessibility.**
- It's all real text: selectable, read by a screen reader, and scaled with the browser's font size. Every line is a
  button, as in the kitchen, and its accessible name gives the words and the takes ("Takes: 1 plays, 2, 3 recording
  now").
- **Print the words** is a per-browser convenience kept in the guitar room's prefs (`overdub:guitar-room`), never in
  the song. It sets the words in Atkinson Hyperlegible Next at the same sizes. Chords and marks stay in the hand.
- The marks have names: ✓ is "breathe", ↑ is "goes up". The legend says what each one means.
- Under `prefers-reduced-motion`, the page jumps to the line instead of scrolling smoothly, which paper.js already
  does.

**On a phone**, the stand goes on top and the paper under it. The words are 18 px and the take margin narrows to
84 px. An alternate moves onto its own line above its line rather than sitting in the margin. The mock's phone shot
has no sideways scroll at 390 px.

### 2.4 What it shows while you sing: the stand

When a voice take counts in, the stage does what the guitar room's recording view does (GUITAR-ROOM.md §2.6): it
dims, and nothing else on it takes a key. On the voice side, the recording view **is** the stand: a sheet of the same
paper, clipped at the top of the stage.
- **The slate:** *CHORUS · BAR 3 OF 8* at the left. During the count-in it reads *COUNT 1 2 3*, in the meter's
  pulse (the front room's 6/8 counts 1 2: `guides.js countPulse`). At the right: *NEXT CHORD Em*.
- **The line now**, 46 px in the hand, with its chords over it (31 px). Words already sung get the highlighter
  behind them, and the word under the playhead is underlined. The highlight works from the line's syllable onsets
  when the take before gave them (§3.4). Otherwise only the whole line is lit.
- **The next line**, 28 px in `--ink-2`, marked *next*.
- **Under the sheet:** *Space* stop · *R* start again · *Esc* toss it (the guitar room's keys).
- **An empty section** shows its bars and the words *la la* in pencil: *No words yet: sing anything; the timing's
  kept.*

It goes at the **top of the screen**: on a MacBook the camera is at the top centre, so the singer's eyes stay near the
lens (§5) and level with the screen, not down at the keyboard. Near in height only: with the 600 px paper column on the
right of a 1440 px screen, the mock's stand is centred about 400 px left of the lens. Folding the paper (W) or letting
the stand span both columns while a V take rolls would put it under the lens; that's still to decide. It turns to the
next line a beat before the line starts, so the singer reads ahead. At the last bar of a section it shows the next
section's first line. Lines longer than about 40 characters wrap at a breath mark, or at the middle of the line if it
has none.

### 2.5 Where it lives in the front room

On a desktop the paper is a column to the right of the stage, 600 px wide, always there in the front room. The kitchen
put its paper in the same place. In the club, nothing changes. **W** (for words) folds the column away and brings it
back. The width goes back to the stage, and the choice is kept in this browser's prefs. Clicking a line edits it, and
while you're editing, the guitar room's keys stand aside (`paper.editing()` plugged into `keys.js` contextOf, the way
the kitchen does it). Space still stops the transport except while you're typing in a field (GUITAR-ROOM.md §1.7).

## 3. Getting the words in

### 3.1 Typing

This is the kitchen's editor as it is. Click a line, and it opens in its inline form (*Down by the [Em]water line*)
with the chord row above it. Enter makes a new line, and Esc keeps what you typed. *Paste a song* reads ChordPro or
chords over words. The marks are typed as brackets too (`[*✓]`), or picked from three pencil buttons added at the end
of the chord row: ✓, ↑ and ↓. Typed words are yours, signed `you`, and nothing heard from singing ever writes over
them.

### 3.2 Heard from singing, per section: v1

**Use Chrome's built-in speech recognition, on the Mac, and only there** (decided, §7.4). `SpeechRecognition` with
`processLocally = true` runs
Google's on-device recognizer (SODA, the engine behind Live Caption). It shipped in Chrome 139 [strong: the W3C draft,
webaudio.github.io/web-speech-api; blink-dev intent to ship, groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM].
It's a browser built-in, so it adds no dependency. A new module, `app/src/input/words.js`, wraps it:
1. `SpeechRecognition.available({ langs: ['en-US'], processLocally: true })`. If the answer is `'downloadable'`,
   say *Hearing words needs a 60 MB download from Chrome, once. Get it?* and call `install()` from that press. The
   spec allows `'downloadable'` even when the pack is already there, as an anti-fingerprinting mask, so treat it as
   "maybe" [capture].
2. During a voice take, `start(track)` on the voice take's own `MediaStreamTrack`. That's the device the take records
   from, the MacBook mic included, rather than Chrome's default mic. It has shipped since about M133
   [strong: developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start]. Recognition runs in `continuous`
   mode with `interimResults` off. **`phrases`** (contextual biasing, M140) gets the words already on the paper, the
   section names and the title, where it's supported.
3. Each result goes under the section the transport was in when it arrived, less a lag of about 0.8 s (*to
   measure*). Chrome 156 gives no timing per word or phrase. `speechStartTime` arrives in M159
   [blink-dev, 6 Nov 2026], and `words.js` feature-detects it and uses it once it's there.
4. Results are mapped onto the section's lines in order: one finished result is roughly one sung phrase, which is
   roughly one line. If the section has more results than lines, extra lines are offered. If it has fewer, lines are
   left empty.
5. **It's a draft, in pencil**, written under each line as *heard: down by the water line*, with **Keep** and **Fix**
   for the section, the same repair-and-confirm model as `input/hum.js`. Keep writes `sheet.line.set` (or
   `sheet.line.add` on an empty section) in **one step by you**. They're your words, sung by you. A heard line is
   never written over a typed one. Where a line already has words, Keep puts the heard line in the margin as an
   alternate instead (`sheet.line.alts`, §2.1).
6. A take whose heard words don't match the paper is labelled **scratch** in its margin (pencil-grey numbers),
   unless you keep the draft. That's the mumbled first take. It still gives the lines their timing (§3.4).

**Drafts stay out of the song.** They're kept in this browser beside the take, keyed by the take's recording id like
the camera's footage (`video/footage.js`), in a small IndexedDB store (`overdub-heard`, a storage name, forever). So a
share link never carries a guess, and closing the tab doesn't lose one.

**Re-hearing a take after the fact** means playing it through a `MediaStreamAudioDestinationNode` into `start(track)`.
That's real time, so it's offered per section (*Hear the words in Verse 2 again*) and never for the whole song
unasked.

**When it can't run:** Safari has `webkitSpeechRecognition` (Siri-backed, not researched in depth, and not used) and
Firefox has none. If the pack won't install, or the browser can't run it on the device: *This browser can't hear words.
Type them; the takes still line up by line.* (`words.js WORDS_CANT`). There's no fallback to a recognizer that sends
audio anywhere. The sheet works with typing alone, and that's what `compat-test` holds. The Chromium the checks
use has no Google recognizer, so the checks stub `SpeechRecognition` and the real path gets checked by hand on AJ's
Chrome 156 [capture].

**Expect rough drafts.** No published numbers exist for SODA on singing. Whisper-class models get roughly one word in
four wrong on pop singing. A dry voice take on headphones is much cleaner than those benchmarks' mixes [inference].
The copy never calls a draft a transcript.

### 3.3 Where the audio goes, and what the musician is told

- **On the Mac, only:** the small print under the offer reads *The words are heard on this Mac; nothing is sent. They
  come in as a pencil draft for you to fix.* The one thing that touches the network is Chrome's one-time pack
  download, and the install line says so.
- **Through Google: dropped** (§7.4). `words.js` never makes a recognizer with `processLocally: false`, so there's no
  consent to ask and no pref to keep. Where the Mac can't hear words on its own, the room says so plainly (above) and
  the paper takes typing.
- **Never to Overdub:** no Overdub server hears the voice. The CSP's `connect-src` doesn't change.

### 3.4 Where each line falls (the line's timing)

To comp a line, punch one, or move the highlighter word by word, the room needs to know where each line starts in its
part. `input/hum.js hear()` already returns sung segments with re-attacks on a voice take (pYIN, level and flux:
`input/pitch.js segment`). A new pure function, `linesOf(segments, lineCount, part)`, groups the segments into phrases
at the silences and matches them to the section's lines in order. It uses a monotonic match, so a line can be a
melisma or a breath can split one. It writes each line's start in beats from the start of its part, on the part:
`room.part.set { section: part, patch: { lines: { [line id]: beats } } }` (§4.7), as the house, unsigned. It doesn't
touch the sheet or the line's author. The two choruses are two parts, so each keeps its own times. That's a History
step by the house after every take that brings times; it should ride in the take's own step when the analysis is
ready before Keep, and come as its own step only when it isn't. If you tap through the lines
while a take plays back, the taps win. For syllable onsets inside a line (the stand's highlighter), the take's
segments are mapped onto the line's syllables with a simple vowel-group hyphenation, at runtime only. They're never
stored.

### 3.5 Later

- **Whisper in the page.** `whisper.cpp`'s WASM build (MIT) as vendored files: tiny is 75 MiB and base is 142 MiB,
  both cached after an opt-in, at about 2-3x real time on the CPU, with a 120 s cap that section-sized chunks fit
  under. It would be gated on voiced frames from `pitch.js`, so it doesn't invent words over the guitar. That's
  better accuracy, but it's a big download, so it waits until SODA on singing has been heard. transformers.js
  brings in onnxruntime-web, a much bigger vendored surface, so it's not the one to pick.
- **The local agent.** Claude Code on AJ's Mac can already call `export_take` (a dry WAV on disk:
  `agent/take-export.js`), run `whisper-cli -ml 1` for word timing (Metal-accelerated with a brew install), and write
  the lines back through `apply_ops` as `sheet.line.set`, signed `mcp:<name>`, with `room.part.set { lines }` for the
  timing. Nothing new is needed in the app beyond the fields and ops in §4.7. It's an option for people with an agent,
  not the main path.
- **M159's `speechStartTime`** will give phrase times directly, replacing step 3's guess.

## 4. Vocal overdubs

### 4.1 Lifting the refusal

Today `planAcousticVoice` refuses any change once the song has a take: *"Singing stays off: there's a take, recorded
that way."* (`core/liveroom/guitar/acoustic.js:322-323`). The refusal protects the guitars' inputs. `'with'` moves both
guitars to input 2 so the voice can have input 1 in a split take [code]. A voice added after the guitar touches
neither guitar, so it can be allowed.

**A new value, `room.voice: 'over'`**, means a voice sung over what's already recorded. `planAcousticVoice(p, 'over')`
makes, in **one step by you**:
- `track.add` *Voice* (audio, `VOICE_CHAIN`, `VOICE_DB`, pan 0, input `{ device: 'default' }` with no channel, placed
  above the guitars), unless a Voice track is already there
- `room.set { voice: 'over', tracks: { …, voice }, managed: { …voice: { gain, pan } } }`

It's **allowed with takes.** Its words: *Singing over the guitar: a Voice track with a low cut, a gentle squeeze and a
touch of plate, at +5.1 dB. The guitars stay as they were recorded.*

- From `'with'`, nothing changes. The Voice track is already there, and its split takes become the first voice takes
  in each part (§4.5).
- From `'over'` to `'with'` is still refused once there's a take. `'over'` to `'none'` with voice takes on the track
  is refused the way any take is: you toss the takes, you don't switch them off.
- An older Overdub reads `'over'` as a word it doesn't know. `voiceOf` returns `'none'` (`acoustic.js:257`) and the
  room keeps the value (`model.js:225`). The Voice track is an ordinary track, so it still plays.

The setup sheet's Singing question gets a third answer, shown only once there's a take: **No | Yes, with the guitar |
Over the guitar**. It needs a key there, still to choose: N, Y, M, P, L and O are taken in that sheet (`keys.js`). The
paper's *Sing Verse 2*, or R on a part's V side, asks it implicitly: the first press sets `'over'` and starts the count (once the headphones are confirmed, §4.4).
It's one step plus the take, and ⌘Z takes out both.

### 4.2 A voice take per part: the V side

A part card's sides go from L and R to **L, R and V**: *Chorus · L 3 · R 1 · V 2*. Today D flips between L and R (*The
other side*); it would step L, R, V. V here is a side's name, not the V key, which is the Camera. V maps to the room's
`voice` role, and it's offered in the front room whenever the voice is `'over'` or `'with'`.
- **R on V**, a line's *Sing* on the paper, or **Sing Verse 2** all do the same thing. A count-in from the bar before
  the part, with the parts around it playing (`deck.countIn`), then `deck.take({ track: voice, from, tailFrom: part
  end })`. The take isn't cut at the part's end (GUITAR-ROOM.md §2.6).
- **Sing it all the way through** is one voice take from the top to the end of the song, the research's first full
  pass. Its pieces land in every part's V side, the way a long guitar take already counts as one take in each part it
  covers (`parts-plans.js takeGroups`).
- **What you hear:** the song as it plays. That means the guitars' chosen takes and the drummer as set. The voice
  takes already in the part are held muted for the take, as a preview, never a change to the song (the kitchen's
  `store.preview` hold, `kitchen.js:394`). You can sing a fresh take without your old one in your ears.
- **What lands:** one step by you, *Voice take 3*. The clip is named *Chorus · voice 3* and joins the part the way a
  guitar take does (`parts-plans.js planTakeIn`, its tail from `tailFrom`). There's no lead trim: the kitchen's
  `leadTrim` is a closure inside `ui/liveroom/kitchen.js` for a free, uncounted tape (it skips counted takes), and a V
  take is always counted in. The line: *Voice take 3 is in: the chorus, 0:24, over take 2's guitar. Keep it?*
- **The fifth take of a part:** *That's five takes of the chorus. Hear it line by line before a sixth?* It's said
  once and blocks nothing.

The code gets an extra side, not a rewrite:
- `takes.js record(side)` maps `'V'` to the voice role, and the takes view gains the frozen entry
  `record(side, { section, punch })` (§6) that the paper's *Sing* and the line punch call
- `parts-plans.js` takeGroups, takesIn, playingTake and planPick do the same
- `core/liveroom/session.js sidesOf` gives the front room `{ L, R, V }`, and the cards get `takes.V`

### 4.3 The input: the MacBook's mic for the voice, the Scarlett stays on the guitar

The room holds one input device at a time (`input/audioin.js:52-60`) [code]. A voice take doesn't need two devices
open, because the guitar is playback by then. So the room switches the input for the take and switches it back:
- **Before a V take**, the input reopens on the **voice device** (decided, §7.2). By default that's the MacBook's
  built-in mic: the first audio input whose kind is `'mic'` (`audioin.js inputKind`) and whose label isn't the
  browser's *Default - …* entry. A per-browser pref, `voiceInput` in `overdub:guitar-room` (`{ label, channel }`, §6),
  names another device when the musician picks one. Device ids never go in the song or the pref: they're per browser
  and per origin and mean nothing in a shared song. No auto-detection in v1: plugging a mic into the interface's
  input 1 doesn't switch anything by itself.
- **The choices**, in the setup sheet under Singing, once *Over the guitar* is picked: every audio input the browser
  lists. For a Scarlett Solo, that's *Scarlett Solo, input 1 (the mic)* and *MacBook Pro Microphone*; the MacBook's
  is chosen until the musician picks the other. A one-time
  *Sing a line* listens on the chosen device for eight seconds (`front-level.js readPlaying`), says what it heard
  (*Your voice peaks at −16 dB on the MacBook's mic*) and sets the Voice fader (`planLevel`, one step by you). Silence
  on Scarlett input 1 says *Nothing on input 1. Is the mic plugged in? The MacBook's mic works too.* and offers it.
- **After the take**, or on Esc, the input goes back to the guitar device as `livepath.js chooseInput` picks it. A
  plugged-in Scarlett outranks a microphone in the guitar room (`livepath.js:99`) [code]. That's AJ's "if the
  scarlett is plugged it should just try to use that", which already holds for the guitar. The kitchen's *Just the
  voice* (`kitchen.js:381-424`) is the nearest thing today, but it reopens the same two-channel interface on input 1
  alone; switching to a different device for one take and back is new.
- **The rolling tape and the camera's sound follow the reopen** (`audio.tap` follows reopens [code]), so the work tape
  holds the voice take too.

**The voice's timing.** Latency is measured per input device (`input/latency.js`, `overdub:latency` keyed by
deviceId) [code]. The built-in mic has never been measured, and its browser estimate can be off by tens of
milliseconds (*to measure*), so the voice would land behind the guitar. The fix: latency.js's **loop** measurement
with the headphones the takes will use (they're required, §4.4): hold an earcup to the mic for three chirps, found in
the mic by cross-correlation. No clapping needed, done once, offered the first time the built-in mic is the voice
device.

A mic in on one device and an output on another is a different round trip, so the measurement is keyed by the
input-and-output pair. `overdub:latency` is a storage key, forever: the pair entries go in beside the per-device ones
(a new entry form in the same map, which `latency.js` today reads only by device id), and the per-device entries stay
as they are. The two clocks also drift: about 9 ms over three minutes at
50 ppm [inference, *to measure* on AJ's pair]. A section-long take keeps that under 3 ms. A whole-song pass is where
it might show, and the comp's line cuts reset it.

### 4.4 Monitoring and feedback

- **You don't hear yourself through the room.** A microphone never monitors by policy (`livepath.js autoMonitor`:
  `audioin.js:36-41`) [code]. So there's no feedback loop and no 20 ms echo of your own voice in your ears. You hear
  yourself in the air, or through the Scarlett's Direct Monitor control (a switch on the Solo, not a knob) when you sing
  into its input 1. With the MacBook's mic there's no direct monitor at all. Singers often lift one earcup for this
  [weak, common practice].
- **Headphones are required** for a voice-only take (decided, §7.3), the way the kitchen table requires them for
  *Just the voice*. The kitchen asks *Headphones on?* (`lines/kitchen.js k.phones`) as a step of its own, with **Yes,
  headphones** offered on Space and **Headphones on** on Y (`kitchen.js` `answerPhones`), keeps the answer per output
  in the live room's prefs (`outputs`, `ui/liveroom/prefs.js`), skips the question when the output's own name says
  headphones (`kitchen.js SAYS_OUTPUT`: headphone, AirPods, earbuds, headset), and refuses a voice-only pass while the
  answer is speakers (`kitchen.js:386`). The front room does the same before the **first V take of a visit**: a
  plain ask, *Headphones on? On speakers the guitar gets into the mic.*, and **the take doesn't start until it's
  answered yes** (Y or Space; R again after that starts it). On *speakers* the line is *A voice take needs headphones:
  on speakers the guitar gets into the mic.* and nothing records. The answer is written to `outputs` as the kitchen's
  is; the ask is skipped only when the output's name says headphones (the MacBook's jack lists as *External
  Headphones*), since the built-in speakers and a remembered "headphones" share one output name. The split take
  (`'with'`) is a live performance and isn't asked.
- **Dropped** (§7.3): recording on speakers with Chrome's echo cancellation on for the take, the take flag that said
  so (`room.takes[clip].aec`: `ORDER.take` does **not** gain `aec`), and the measured bleed (`bleedOf`,
  `core/liveroom/guitar/bleed.js`). None of them is built.

### 4.5 Keep, toss, pick

These are the guitar room's, unchanged: **Enter** keeps, **Backspace** tosses, **R** goes again, and **↑ ↓** picks
which take plays the part. A tossed take is gone from the song, though the tape had it.

**The voice sung with the guitar ('with') is a voice take too.** Its pieces on the Voice track are the first takes in
each part's V side, marked *scratch* until you say otherwise. A voice-only take recorded over them mutes them where it
plays, through the take folder, as any newer take does. That's the "replace the scratch" the research describes.

**One fix is needed in `voice-plans.js withVoice`.** Today, picking a guitar take unmutes the voice sung with it
(`withVoice`, `voice-plans.js:87`) [code]. That's right when the split voice is all there is. Once a voice-only take
plays in those bars, picking a guitar take must not bring the scratch voice back over it. The rule becomes: the voice
follows the guitar's pick only in bars where no voice-only take plays. A voice-only take has its own recording, so
it's never a partner (`partnersOf` matches by recording) and guitar picks never mute or trim it [code].

### 4.6 Comping per line

**It fits the takes model.** The take folder already does what comping needs [code]:
- every take is kept
- one recording is one take, however many pieces it's cut into (`takeGroups`)
- a short take plays in its bars and the take before it plays outside them
- `deck.take` has `punch { from, to }`

A per-line choice is pieces of voice takes cut at line boundaries, with one piece unmuted per line. That uses only
existing ops: `clip.split` (an arrangement op with an exact inverse, `ops.js:859-874`) and `clip.set { mute }`.

**On the paper:**
- **Tap a take number in a line's margin** to circle it. That's `planLinePick(p, { part, line, take })` (`part` is the
  song section, `line` the sheet line): it splits each voice take of that part at the line's cut where it isn't already
  split, unmutes the chosen take's piece and mutes the others there. One step by you: *Line 2 of the chorus: take 1.* ⌘Z
  puts it back.
- **Quick marks while a take plays:** keys 1-9 circle that take for the line under the playhead, X marks it no, and
  Shift+↑ or Shift+↓ mark it sharp or flat (Owsinski's arrows). The marks are notes on the part
  (`room.part.set { marks }`), and they don't change what plays until you circle. Marks are provisional, as the
  research warns. B can't be flat: in the stage it's *Closer: the pedalboard* (`keys.js`).
- **Hear it line by line**: for the line under the cursor, it plays the line from take 1, then 2, then 3, each with
  the bar before it for context. ← → steps through them, and Enter circles the one that's playing. This is where the
  comp actually gets made. In the stage, ← → are the tempo and Enter plays the selected part (`keys.js`), so the
  listen-back is its own key context (a `comp` entry in `contextOf`), the way the take review is.
- **Punch a line:** select a line and press R. The room plays from the line before (you sing along, but only the
  line is kept) and records `punch: { from: cut, to: next line's cut }`. The punch is a new take for that line only.

**Where the cut goes:** the line's start in that part (`lines`), moved back to the quietest 50 ms in the beat before it
on every take in the part, so the join lands in a breath. If the level there is over −45 dBFS on any take (the singer
ran the lines together), the planner says *That line runs into the one before; the join may click.* and still makes it.
There are no clip fades today. A short fade at a join would be a new clip field, and it waits until a measured click
shows it's needed.

**In this build** (decided, §7.5: "it is very smart to have many takes per line available to swap out"). It needs
every line's start in the part (§3.4), so stream D follows stream C's line times. Until a part has them, whole-part
voice takes with ↑ ↓ are the comp, and the margin shows the takes without circles.

### 4.7 What touches the song: ops and fields

Each change goes through `store.dispatch(ops, { by })`, and each new op has an exact inverse. New fields are appended to
`ORDER`, and an older reader keeps a key it doesn't know (`model.js:125-130 ordered`) [code].

| What | Ops | New? | Inverse |
|---|---|---|---|
| Singing over the guitar | `track.add` Voice, `room.set { voice: 'over', tracks, managed }` | `'over'` is a new **value** of `room.voice` (a word; `VOICES` gains it) | existing ops' inverses |
| A voice take lands | the deck's step (`clip.add`, `asset.add`), `clip.set { name, offset, start, length }` | no | existing |
| ~~Speakers take flag~~ | **dropped** (§7.3: headphones are required). `ORDER.take` does **not** gain `aec` | | |
| Typed words, accepted draft | `sheet.line.set`, `sheet.line.add` by `you` | no | existing |
| Singer's marks | inside the line's text: `[*✓]`, `[*↑]`, `[*↓]`, `[*~]`, `[*_]` | new **reading** in sheet-text.js; no op | `sheet.line.set`'s |
| A line's timing, per part | `room.part.set { section: part, patch: { lines: { [sheet line id]: beats } } }`: beats from the part's first beat (0 to 4096; the planner keeps them inside the part); null or {} clears them | a new **key** on a part: `ORDER.part` gains `lines`; `room.part.set` learns to accept it. No new op | room.part.set's (the old map, or null). It touches no line's author |
| Alternates | **`sheet.line.alts { section, line, alts }`**: the whole list, at most 3, each `{ text (200 chars), by }`, where a new alt is signed by the op's author and a kept one keeps its author | **new op**; `ORDER.line` gains `alts` | `sheet.line.alts` with the old list. Swapping an alt into the line is this op plus `sheet.line.set` in one step |
| Comp marks, per part | `room.part.set { section: part, patch: { marks: { [sheet line id]: { [asset id]: mark } } } }`: the asset is the recording (one recording is one take), and `mark` is `'no' \| 'sharp' \| 'flat' \| 'unsure'`. Per part, because a whole-song pass is one recording across both choruses, so a line id and an asset id alone can't say which chorus a mark is on | a new **key** on a part: `ORDER.part` gains `marks`, capped by `roomBytes`. No new op | room.part.set's (the old map) |
| Circling a take for a line | `clip.split`, `clip.set { mute }`, planned by `planLinePick` | no | existing |
| Linking a part to its sheet section | `room.part.set { sheet }` | no | existing |

**The cost of keeping marks inside the line.** An older Overdub reading `[*✓]` sees a chord it doesn't know. The paper
draws it with a dotted underline, and the kitchen's chord band would rest under it. The live site always runs the
newest code and share links open there, so the exposure is a cached old tab. That's accepted because the alternative,
a separate marks field, would need its own syllable anchoring every time the words change. `setWords` already keeps
brackets in place.

**Claude.** The new op is in `agent/tools.js`'s op examples and `agent/prompt.js`'s ops sheet (stream 0). The talkback's context (`talk-room.js`) gains one sheet
sentence: the sections, the lines still empty, the capo, and the takes in each part's V side. Claude can then:
- write chords from the takes on the sheet
- name the sections
- tidy a line it's asked about, signed in cool ink
- suggest an **alternate** for a line it's asked about. An alternate goes in the margin and doesn't replace your
  line, which keeps to LIVE-ROOM-MODE.md §6.1's rule: one line at a time, never whole lyrics.

While a take runs, Claude's tools refuse play and stop, and refuse edits that touch the track being recorded
("other tracks are fine": `agent/tools.js`) [code]. The sheet ops touch no track, so today a sheet edit from Claude
would go through during a voice take and move the words on the stand. `sheet.*` ops need adding to that refusal while
a V take rolls.

## 5. The camera

- **Voice takes are filmed like any take.** While the Camera (V) is on, every take is filmed, and the footage is kept
  in this browser under the take's recording (`video/footage.js`; never in the song, a share link or the cloud). A
  voice-only take is its own recording, so it gets its own film [code]. The monitor stays up in the corner during the
  stand, as during a guitar take (`ui/liveroom/guitar/film.js`).
- **The stand sits under the lens.** Placing the line now at the top of the screen keeps the singer's eyeline near
  the MacBook's camera, so the film shows someone singing toward the viewer rather than down at a keyboard
  [inference].
- **The cut needs no change for v1.** `cutOf` (`video/cut.js:23-75`) makes a shot of every heard audio clip whose
  recording has footage, and lays out what's heard together. One shot is `'one'`, two is `'split'` side by side in
  track order, three or four is `'grid'` [code]. So:
  - a voice take over a guitar take shows **voice | guitar** split, voice on the left, because the Voice track sits
    above the guitars
  - with the double, it's voice, L and R in a grid
  - the split take ('with') stays one shot, because one performance filmed once is one shot (`cut.js:59-64`)
- **The picture follows the sound** (decided, §7.6: Claude's call, for lip sync). The cut follows which clips are
  heard, so a line-by-line comp cuts the singer's picture at every line join, to the take that sings that line, and
  the mouth always matches the voice. `cut.js` needs no hold-one-take rule. Each cut is a jump cut of the same person
  in the same framing, which reads as a music-video edit. One guard (stream E): **no shot shorter than about 0.5 s**.
  Where a join would leave a sliver (a piece of a take that plays for less than half a second between two others, or
  a gap of that size where one take's tail meets the next), the segment keeps the previous segment's shots for that
  sliver instead of flashing a new one. AJ already left the doubles' layout undecided (cut.js header).
- **Later: lyrics on the film.** Every part has its line times (`lines`) and the cut has the song's sections in seconds,
  so `video/render.js` could set the line being sung as a caption, in the hand on a strip of paper. It's an option on
  export, never burned in by default.

## 6. Build plan

Every stream follows the seams frozen in stream 0. A stream owns its files and touches no one else's. Checks run
under `nice`, in muted Chromium through `tools/pw.js`, never the sound-making suites on AJ's machine. The full run
before the merge is the overnight `run-all --post` that main requires.

### Stream 0: the seams (built)

What it changed, and what's frozen. Each stream reads its seams here; the same text is in each file's header.

**The song (core), built:**
- `core/liveroom/model.js`
  - `ORDER.line` = `['id', 'text', 'by', 'alts']`; `ORDER.alt` = `['text', 'by']` (new)
  - `ORDER.part` = `[…, 'beat', 'lines', 'marks']`; `ORDER.take` is unchanged (no `aec`: dropped)
  - `ROOM_LIMITS.lineAlts` = 3, `ROOM_LIMITS.lineBeats` = 4096
  - `COMP_MARKS` = `['no', 'sharp', 'flat', 'unsure']` (exported, frozen in `tools/liveroom/checks-model.js`)
  - `cleanSheet`: a line's `alts` is `[{ text, by }]`, at most 3, each plain text (200 characters, not empty, none
    twice), an unsigned one `'you'`, a newer key on one kept; an alternate past the sheet's characters is left out (the
    line kept) with a warning. Alternates count toward `sheetChars` (here and in `core/project.js songSize`)
  - `cleanRoom`'s parts: `lines` `{ [sheet line id]: beats }`, each a finite number from 0 to 4096; `marks`
    `{ [sheet line id]: { [asset id]: word } }` (any word kept, so a newer mark survives); an empty map is no key
- `core/liveroom/sheet-ops.js`: **`sheet.line.alts { section, line, alts: [{ text }] | null }`**
  - the whole list, at most 3, each a line's text (plain, 200 characters, not empty), none twice; `[]` or `null`
    takes the key out. An entry may be `{ text }` only: its author is whoever sends it
  - authors: an entry that is one of the line's alternates already keeps that one's `by`; one that is the line's own
    text keeps the line's `by` (a swap: this op first, then `sheet.line.set`, in one step); any other is signed by the
    op's author
  - inverse: `sheet.line.alts` with the old list (taken as it is on a restore, authors kept), or `null`.
    `sheet.line.remove` and `sheet.section.remove` put a line back with its alternates
  - also: `core/store.js` labels it, `agent/diff.js` words it, `agent/tools.js` has its example and lists it among
    the op types, `agent/prompt.js`'s ops sheet names it
- `core/liveroom/room-ops.js`
  - `room.part.set` accepts `lines` and `marks`, each whole (null or `{}` deletes it), keyed by sheet line id or
    `$ref` (a line the sheet has); `lines` values 0 to 4096; `marks` values one of `COMP_MARKS`, keyed by an asset id
    the song has. Neither touches the sheet or a line's author
  - `room.set { voice }` accepts `'over'`. An older studio's `room.part.set` refuses the new keys ("can't change"),
    and its `cleanPart` keeps them on a part it reads
- `core/liveroom/sheet-text.js`: `[*…]` annotations are marks, never chords
  - `MARKS` = `['✓', '↑', '↓', '~', '_']`; `MARK_NAMES` = `{ '✓': 'breathe', '↑': 'goes up', '↓': 'goes down', '~':
    'hold', _: 'stress' }`; `isMark(sym) -> bool` (a bracket's inside starting with `*`)
  - `lineParts(text) -> [{ text, chord, mark? }]`: an annotation is a piece of its own, `{ text (the words after it),
    chord: null, mark: '✓' }`
  - `marksOf(text) -> [{ mark, at }]` (at: the index in the words, as `chordsOf`'s)
  - `chordsOf`, `sheetChords`, `chordRow`, `describeSheet` and the key skip them; `setWords` and `insertChord` keep
    them on their syllables: ✓ ↑ ↓ ~ right after the word they mark (`line[*✓]`), `_` right before the word it
    stresses (`[*_]paper`); `formatSheet`'s ChordPro keeps them, its chords-over-words text leaves them out
- `core/liveroom/guitar/acoustic.js`
  - `VOICES` = `['none', 'with', 'over']`; `voiceOf(p) -> 'none' | 'with' | 'over'`
  - `planAcousticVoice(p, 'over') -> { ops, label: 'Singing over the guitar', reason: 'room:voice', say }`: allowed
    with takes. A Voice track (audio, `VOICE_CHAIN`, `VOICE_DB`, pan 0, input `{ device: 'default' }`, no channel)
    above the guitars unless there's one, and `room.set { voice: 'over', tracks, managed }`; the guitars untouched. From
    `'with'` with a take: no ops (the split takes are the first voice takes). From `'with'` before any take: the Voice
    track off input 1, the guitars back on input 1
  - `'with'` is still refused after a take (from `'over'` too). `'over'` to `'none'` is allowed while the Voice track
    has no take, refused once it has one (*Singing stays over the guitar: there's a take, recorded that way.*)
  - also: `core/project.js summarize` and `agent/diff.js` say *singing over the guitar*

**Frozen stubs (they return nothing until their stream fills them; the signatures and shapes don't change):**
- `core/liveroom/guitar/sing.js` [C: linesOf; D: joinOf, planLinePick]
  - `linesOf(segments, lineCount, part) -> (number | null)[] | null`. segments: `input/hum.js hear()`'s segs,
    `[{ t0, t1, midi, conf, db }]` in seconds from the take's first sample; lineCount: the sheet section's lines;
    part: `{ from, length, spb }` (from: the part's first beat in seconds from the take's first sample; length: its
    beats; spb: seconds a beat). One entry per line, beats from the part's first beat, rounded to 1/1000, 0 to the
    part's length; null for a line nothing matched; null when nothing matched at all. It goes on the part as
    `room.part.set { lines }`, the nulls left out, by the house
  - `joinOf(p, { part, line, levels = null }) -> { beat, loud } | null`. part: a song section id; line: a sheet line
    id; levels: `(asset, from, to) -> Float32Array | null`, a take's level in dBFS every 10 ms from `from` to `to`
    (seconds into the asset). beat: the join in song beats (where `clip.split` cuts), the line's start moved back to
    the quietest 50 ms in the beat before it across the part's voice takes (the start as written without levels);
    loud: that quietest 50 ms was over −45 dBFS on some take. null: no time for that line, or it's the part's first
  - `planLinePick(p, { part, line, take, levels = null }) -> { ops, label, reason, say, error? }`. take: the take's
    recording, an asset id. `clip.split` at the line's join and the next line's where the voice takes aren't split
    there, `clip.set { mute }` so the chosen take's piece plays. label *Line 2 of the chorus: take 1*; reason
    `room:linepick:<part>`; error with `ops: []` when it can't
- `input/words.js` [C]: `createWords({ track = null, langs = ['en-US'], phrases = [] }) -> { available, install,
  start, stop, on }`
  - `available() -> Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>` (processLocally: true;
    'unavailable' where the browser has no on-device recognizer)
  - `install() -> Promise<boolean>` (from a press only)
  - `start(track?) -> Promise<{ ok, error? }>` (continuous, interimResults off, phrases where supported)
  - `stop() -> void`
  - `on(type, fn) -> off()`: `'result' { text, at, start? }` (at: `performance.now()` ms on arrival; start: the
    phrase's start on the same clock, only with `speechStartTime`), `'error' { error }`, `'end' {}`
  - `WORDS_CANT` = *This browser can't hear words. Type them; the takes still line up by line.*
  - never `processLocally: false`; nothing to an Overdub server

**The UI seams between the streams (frozen):**
- `ui/liveroom/paper.js` [A draws them; the kitchen passes none and is unchanged]:
  `createPaper({ app, store, say, look = 'print', margin = null, lines = null, ensure = 'mount', follow = 'even' })`
  - `look`: `'print'` (the kitchen's) | `'hand'` (the front room's; `gprefs.printWords` puts the words in Atkinson).
    The paper's element carries it as `data-look`
  - `margin`: `(sec, line) -> Element | null`, the right margin beside a line; `margin(sec, null)` is the section's foot
  - `lines`: `{ table, unknown, blank, capoAfter, read }`: a lines table (`{ [id]: { text(vars) } }`) and the ids in
    it; say vars: capoAfter `{ takes, capo }`, read `{ sections, lines, count, chords, capo }`. Left out: the
    kitchen's (`k.unknown`, `k.paper.blank`, `k.capo.after`, `k.paper.read`). Built (it's a rename)
  - `ensure`: `'mount'` (a blank paper by the house when the paper opens: the kitchen's) | `'edit'` (no step for
    opening it). Built
  - `follow`: `'even'` | `'lines'` (the tick on `room.parts[part].lines`, a beat early; evenly where a part has none)
  - API additions: `stand() -> null | { part, section, name, bar, bars, now, next, nextChord, at, empty }`, with
    `now` and `next` `{ id, text, from, to }` (text: the inline form; from, to: song beats; `next` the next section's
    first line at a section's last bar, null at the end), `nextChord` a symbol or null, `at` 0..1 through `now`, `bar`
    1-based, `empty` when the section has no words; it turns a beat early; null while nothing plays.
    `draft(sectionId, rows, { keep, fix } = {}) -> void`, rows `[{ line, text }]` (line: the sheet line id it drafts,
    null for an offered new line), null or `[]` clears; Keep and Fix call `keep()` and `fix()`. Both are stubs now
- `ui/liveroom/guitar/sheet-margin.js` [D]: `marginFor(R) -> (sec, line) => Element | null`, what A's
  `ui/liveroom/guitar/sheet.js` passes as `margin`. Which part's takes it shows when a section is sung in several
  parts: the part under the playhead, else the selected part (`R.parts.takes.part()`), else the first part that plays
  the section. A stub now
- `ui/liveroom/guitar/takes.js` [B: V; D: punch]: the takes view (`R.parts.takes`) gains
  `record(side, { section, punch } = {}) -> { ok, error? }`. side `'L' | 'R' | 'V'`; section: a section id, `'new'`,
  or left out for the selected card; punch: `{ from, to }` in song beats (V only: plays from the line before, records
  from `from`, keeps what's sung up to `to`). L and R work now; V is refused until stream B
- `ui/liveroom/guitar/prefs.js` (`overdub:guitar-room`, read by every stream): `voiceInput: null | { label, channel }`
  (label ≤ 200 characters as the browser lists the device, channel 1-32 or null; null: the MacBook's mic), `printWords:
  false`, `paperFolded: false`
- A's `ui/liveroom/guitar/sheet.js` mounts as a stream module named `sheet` in `ui/liveroom/guitar/index.js`'s order,
  after `takes`; its API at `R.parts.sheet` is `{ paper (createPaper's API), editing() }`. C reaches the drafts through
  `R.parts.sheet.paper.draft`, and the recording view (`takes-rec.js`, where A draws the stand on the V side) reads it
  through `R.parts.sheet.paper.stand()`

**Checks run:** `node --test test/unit/liveroom-sheet.test.js test/unit/liveroom-model.test.js test/unit/ops.test.js
test/unit/acoustic-voice.test.js` (the new op and `room.part.set`'s new keys round-trip: apply, invert, the same JSON
with the keys in order; the two choruses keep separate line times and marks; `'over'` is allowed with takes and
`'with'` still refused; annotations survive `setWords` and `formatSheet`), every unit test, `npm run check`, `NODE_ONLY=1
node tools/golden-test.js` (no hash moved), `tools/core-test.js`, and `ONLY=model,copy,kitchen,front,voice,acoustic,
takes,doubles` of `tools/liveroom-test.js` (model and kitchen with pages, the rest `PAGES=0`).

### Stream A: the paper in the front room, in the hand

- **Owns:** `app/src/ui/liveroom/paper.js` (filling the frozen options: `look`, `margin`, `follow`, `stand()`,
  `draft()`); a new `app/src/ui/liveroom/guitar/sheet.js` (mounts the paper beside the stage with `look: 'hand'`,
  `ensure: 'edit'`, `follow: 'lines'` and `margin: marginFor(R)`, W, keys through `keys.js` contextOf; the module
  `sheet` in `index.js`); `app/style/fonts/kalam/*`, `app/style/fonts.css`, the `--font-hand` token in
  `app/style/tokens.css`; `docs/BRAND.md` (Typography, The live room); the stand's drawing in
  `ui/liveroom/guitar/takes-rec.js` when the side is V (with stream B, through the frozen `paper.stand()` model).
- **Checks:**
  - a new `tools/liveroom/checks-sing.js` (`ONLY=sing`): the paper is in the front room and not in the club;
    opening it adds no History step; Kalam loads and figures fall through to Atkinson; *Print the words* switches the
    face and is kept per browser; the stand shows the line now and the next line, a beat early; a mark typed as
    `[*✓]` draws in pencil and isn't a chord
  - `ONLY=kitchen`: the kitchen's paper is pixel-for-pixel the same in print look
  - `tools/brand-test.js`: the face loads, and the marker's contrast is at least 7:1
  - `tools/phone-test.js` and `tools/compat-test.js` (on the build machine, not AJ's): no sideways scroll at 390 px,
    and typing alone works in Safari and Firefox

- **Built** (on `sing/paper`): additive to the frozen seams, two things the other streams can use. `createPaper`
  takes `slots: { head?() -> Element, offer?(sec) -> Element }`: `head` is drawn under the paper's header (the front
  room puts *Print the words* and *Fold it away* there; *Sing it all the way through* and *Hear it line by line* go
  beside them), `offer` under a section with no words (*Sing Verse 2*, which calls `R.parts.takes.record('V', { section
  })`, and *Type the words*). `stand({ beat })` reads the model at a given beat whether or not anything plays (the
  count-in reads its part's first line at the part's first beat). The guitar room gains the slot `R.el.side` (the
  column beside the stage), the key W (`'words'`, the stage only, owned by `sheet`), and `installKeys({ editing })`. The
  stand is `ui/liveroom/guitar/sheet-stand.js`, drawn by `takes-rec.js` whenever a pass has `side: 'V'`; the paper's
  words for the front room are `ui/liveroom/guitar/sheet-lines.js`. The Kalam subsets measure 19.8, 20.7 and 20.4 KB.

### Stream B: voice takes, the input and the headphones

- **Owns:** `core/liveroom/guitar/acoustic.js` (the plan beyond stream 0's seam, its words);
  `ui/liveroom/guitar/front.js` (the third answer, *Over the guitar*, and the voice device choice, written to
  `gprefs.voiceInput`); `ui/liveroom/guitar/takes.js` (V behind the frozen `record`, the headphones ask), `takes-review.js`,
  `takes-lines.js`; `ui/liveroom/guitar/parts-plans.js` and `core/liveroom/session.js` (side V);
  `ui/liveroom/guitar/voice.js` and `voice-plans.js` (the `withVoice` rule); `input/latency.js` (the pair key);
  `tools/liveroom/fake.js` (a two-device shim: an interface and a built-in mic in `enumerateDevices` and
  `getUserMedia`).
- **The voice device:** the MacBook's mic unless `voiceInput` names another (§4.3); reopened for the V take and back
  to the guitar device after the take and after Esc.
- **The headphones:** asked before the first V take of a visit (§4.4), the take held until yes; skipped when the
  output's name says headphones.
- **Checks:**
  - `ONLY=voice,front,takes,doubles`, with the two-device shim. The guitar records on the interface. A V take reopens
    on the built-in mic and goes back to the interface after the take and after Esc. The first V take of a visit asks
    for headphones and doesn't record until yes; a second doesn't ask. Keep, Toss and ↑ ↓ work on V. Picking a guitar
    take doesn't unmute the scratch voice under a voice-only take. The refusal stands for `'with'` after a take.
  - unit tests: `acoustic-voice.test.js`, `guitar-takes.test.js`
- **Measured:**
  - **the voice fader for a voice-only take**: `fake.js` voice through `VOICE_CHAIN`, rendered offline at a
    built-in-mic level (a −18 dBFS peak), with `planLevel` setting the fader so the sung line reads −14 LUFS
    short-term, as `VOICE_DB` does for the split take (`acoustic.js:229-233`). `checks-front.js` measures it again.
  - **on AJ's Mac, by hand**: the built-in mic's loop latency through the headphones
- **Dropped** (§7.3): `input/audioin.js`'s echo-cancellation option, `core/liveroom/guitar/bleed.js` and
  `bleed.test.js`, the `aec` take flag, the bleed measurements.

### Stream C: words from singing and the line timing

- **Owns:** `app/src/input/words.js` (filling the frozen stub); the `linesOf` half of `core/liveroom/guitar/sing.js`;
  the draft store (`app/src/ui/liveroom/guitar/heard.js`, IndexedDB `overdub-heard`); the draft's rows in the paper
  through the frozen `paper.draft(sectionId, rows, { keep, fix })`; the install line and the can't-hear line
  (`talk-room.js` words, `lines/`).
- **Checks:**
  - unit tests with a stubbed `SpeechRecognition`: `available` → install line → `start(track)`; every recognizer made
    with `processLocally: true`, and `'unavailable'` says `WORDS_CANT` and sends nothing; results filed under
    sections by arrival time; drafts never written over typed lines; `linesOf` on `fake.js` voice phrases (three
    phrases, three lines, the line times within a beat)
  - `ONLY=sing`: the draft shows in pencil, and Keep is one step by you
  - by hand on AJ's Chrome 156: the pack installs (chrome://components), and a dry voice take of a typed verse comes
    back as words. Note how many lines came out right, and compare `quality: 'dictation'` with the default.
- **Measured:** the arrival lag (step 3) on AJ's Mac. `fake.js` can't test the words, because its voice is formant
  vowels with no words.

### Stream D: comping per line (in this build, after B and C's line times)

- **Owns:** the `planLinePick` and `joinOf` half of `core/liveroom/guitar/sing.js`; the take margin
  (`ui/liveroom/guitar/sheet-margin.js`, filling the frozen `marginFor(R)`); *Hear it line by line*; the line punch
  (through the frozen `R.parts.takes.record('V', { section, punch })`, with B).
- **Checks:**
  - unit tests: `planLinePick` then undo gives the same JSON; picking every line from one take is the same song as ↑ ↓
    picking that take; several takes per line, each line its own pick, swapped back and forth
  - **renders**: a comped song renders in Node bit-exact to the same song with the pieces muted by hand, and every
    `tools/golden.json` scene is unchanged (no scene has a voice comp; none is regenerated)
  - `ONLY=sing,takes`
- **Measured:** the level at each join under −45 dBFS on `fake.js` voice. The click test: the peak step at a join is
  no larger than the take's own sample-to-sample peak step.
- **Built** (on this branch). `sing.js` `joinOf` and `planLinePick` fill the frozen stubs; a line's pick is the take
  folder's own comp (`arrangement.js planTakeComp`) on each folder the line crosses, so it's `clip.set`, `clip.add` and
  `clip.remove` with their ids written in, not `clip.split`, and cuts that stop changing the take are joined again.
  Beside them, additive: `voiceTakesOf`, `sheetSectionOf`, `lineSpans`, `lineTakes`, `planLineMark`, `levelsOf`,
  `QUIET_DB`. `parts-plans.js takeGroups` keeps a take's short muted pieces once one of its pieces plays. The margin is
  `sheet-margin.js`; Hear it line by line, the marks and the punch are `sheet-comp.js`, the stream `comp` (after
  `tape` in `ORDER`). Measured on `fake.js` voice with a −60 dBFS floor (`test/unit/sing-comp.test.js`): joins at
  −59.8 to −59.9 dBFS; the peak step within 10 ms of a join −38.4 to −39.5 dBFS against the takes' own −30.8 dBFS; a
  comp renders bit-exact to the same song cut and muted by hand. Where it differs from §4.6: the digits, X, ⇧↑ ⇧↓ and ?
  live in the listen-back's own key context, not on the stage (1-8 are the stomps there); the line punch is R in the
  listen-back (R on the stage still records the selected part); a scratch take's pencil number isn't drawn (nothing
  marks a take scratch yet); *Sing it all the way through* isn't built.

### Stream E: docs and the camera's check (with D, small)

- `docs/GUIDE.md` (singing over the guitar, the headphones, the paper, the marks, comping), `docs/ARCHITECTURE.md`
  (the new op and fields, the V side, `words.js`, the privacy line), then `node tools/docs-build.js`. Every count that
  moves gets updated through `tools/pages-test.js`'s claims block.
- `video/cut.js`: the 0.5 s guard (§5): a segment shorter than about half a second at a join keeps the previous
  segment's shots.
- `tools/video-test.js`: a voice-only take with footage over a guitar take with footage cuts as `'split'`, voice first.
  A comped voice cuts at the line joins, to the take that sings each line, and no segment is shorter than 0.5 s.
- **Built**: `cut.js MIN_SHOT` (0.5 s; a sliver keeps the segment before it, its shots held on where their film has
  picture), `test/unit/video.test.js` and the Node block in `tools/video-test.js`; GUIDE, ARCHITECTURE and AGENTS.

### Order

Stream 0 is done. A and B run in parallel, with C beside them from its seams. D follows B and C's line times, and E
follows D. This build is 0 + A + B + C + D + E: line comping is in it (§7.5).

## 7. Decided (AJ, 7 November 2026)

AJ answered the open questions; these override anything above that read otherwise.

1. **The hand.** Kalam for the words and the chords, the figures in Atkinson, with the *Print the words* switch, as in
   the mock (§2.3).
2. **The voice's input.** Voice-only takes use the MacBook's built-in mic by default: the first input of kind `'mic'`
   that isn't the browser's *Default - …* entry. A per-browser pref, `voiceInput`, can name another device. The
   Scarlett stays on the guitar. When a mic is plugged into the interface's input 1 the musician can pick it (the
   voice device choice); no auto-detection in v1 (§4.3).
3. **Speakers: headphones required** for a voice-only take, the way the kitchen table does it: a plain ask before the
   first V take of a visit, and the take doesn't start until it's confirmed (§4.4). AJ: "yeah headphones required."
   **Dropped** from the plan: the `aec` take flag (`ORDER.take` does not gain it), Chrome's echo cancellation for a
   take, and `core/liveroom/guitar/bleed.js` with its measurement.
4. **Hearing words: on the Mac only** (`SpeechRecognition` with `processLocally: true`, after the one-time language
   pack install from a click). It never falls back to sending audio to Google. Where on-device recognition isn't
   available, the room says so plainly and typing still works (§3.2, §3.3).
5. **Comping per line: in this build.** AJ: "oh it is very smart to have many takes per line available to swap out."
   Several voice takes per part, and each line picks its take from the margin (§4.6, stream D).
6. **The music video with a comped vocal:** AJ left it to Claude. **The picture follows the sound** (lip sync): each
   line shows the take that sings it, so `video/cut.js` needs no hold-one-take rule. It cuts at the line joins and
   never flashes a shot shorter than about 0.5 s; where a join would, the previous shot holds for that sliver (§5).
