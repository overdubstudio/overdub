# Sounds: what the studio plays that it didn't synthesize

Overdub's code is MIT ([LICENSE](../LICENSE)). The MIT licence covers the code and nothing else. Each set of
recorded sounds the studio plays carries its own licence, recorded here. Every built-in device not listed below is
synthesized from notes, parameters and code, so it has no sound files at all.

The sampled kits' recordings aren't in this repository (Light Table's AKWF single cycles are the one exception: 108
short cycles, embedded in `app/src/devices/builtin/akwf.js`, below). `node tools/fetch-kits.js` downloads each set from its source at a pinned
commit (or a pinned zip), checks every file against its SHA-256, checks the upstream licence before building anything, and builds the
kit file the device names (`app/kits/<sha256>.odk`, and its packed twin `.odkz`). The same files always build the
same bytes, so the hash a device pins is also the record of exactly what was shipped. The recipes in `tools/kits/`
list every file with its hash.

What a set has to be, to ship by default: CC0, verified public domain, or a permissive licence that allows
redistribution and claims nothing of the songs made with it. Contributed sounds must be CC0
([CONTRIBUTING](../CONTRIBUTING.md)).

## Virtuosity Drums: Virtuosity Kit (`core.drumkit`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/virtuosity_drums |
| Pinned | commit `9f04cf9a734527edfbb0a4eee1f674e45bbf71bc`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`; 66 FLAC files, each by sha256, in [`tools/kits/virtuosity.js`](../tools/kits/virtuosity.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text) |
| Author | Versilian Studios; played by Austin McMahon on the house kit at Virtuosity Musical Instruments, Boston. Brought to SFZ by sfzinstruments. |
| Modifications | A subset: the overhead pair only, 11 articulations, 3 velocity layers of 2 strokes each. 24-bit to 16-bit by rounding. Each tail cut after the last 20 ms window at or above -70 dBFS RMS, then a 10 ms linear fade. Each stroke's start set 2 ms before its attack. |
| Kit | `sha256-e590dc685420513ebec06fc8ddaa233d8f2db7535f9c5245c38468dd18ef8eac` |
| Verified | 2026-10-06 |

## Big Rusty Drums: Rusty Brushes (`core.brushkit`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer.big-rusty-drums |
| Pinned | commit `f07ce00df34a46b6b08375be56fe116cf15782bc`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`; 64 FLAC and 4 WAV files, each by sha256, in [`tools/kits/big-rusty.js`](../tools/kits/big-rusty.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text, and GitHub reads it as CC0-1.0) |
| Author | Karoryfer Samples: a kit Zygmunt Szpaderski made in Poland, probably in the early 1980s. Brought to SFZ by sfzinstruments. |
| Modifications | A subset: the overhead pair only, the brush and mallet articulations (and the kick), 13 in all, 2 to 4 velocity layers of 2 strokes each. Kept at 44.1 kHz and 16 bits. Each tail cut after the last 960-frame window at or above -70 dBFS RMS (-64 on the open hat and the crash), then a 480-frame linear fade; the open hat and the ride cut at 4 s and the crash at 6 s with a fade. The stirs looped: 3 s from 0.5 s in, the loop's last 0.3 s crossfaded at equal power into its start. Each stroke's start set 2 ms before its attack. |
| Kit | `sha256-653ce5fbd513951101d8c0b81d2a11e9177b89e8588ca403074003b1eb917ba3` |
| Verified | 2026-10-07 |

## Big Rusty Drums: Rusty Sticks (`core.metalkit`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer.big-rusty-drums |
| Pinned | commit `f07ce00df34a46b6b08375be56fe116cf15782bc` (the one Rusty Brushes pins); LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`; 388 FLAC files, each by sha256, in [`tools/kits/big-rusty-sticks.js`](../tools/kits/big-rusty-sticks.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text, and GitHub reads it as CC0-1.0) |
| Author | Karoryfer Samples: a kit Zygmunt Szpaderski made in Poland, probably in the early 1980s. Brought to SFZ by sfzinstruments. |
| Modifications | A subset: the stick articulations (kick, snare centre, rimshot and side stick, seven hi-hat strokes, four toms, ride bow, bell and edge, crash, sizzle crash, China, stack and chokes), 176 strokes: 1 to 5 velocity layers of 2 to 4 strokes each. Each stroke mixed from its close mic, panned, and the overhead pair at a gain set by measurement ([`tools/kits/blend.js`](../tools/kits/blend.js)); hats and cymbals high-passed at 100 Hz (the hat pedal at 80), the snare and rimshot at 70, the side stick at 120. Kept at 44.1 kHz and 16 bits. Each tail cut after the last 960-frame window at or above -60 dBFS, then a 480-frame linear fade; the cymbals cut at 1.6-2.0 s, the open hats at 0.9-1.6 s, the toms at 0.9 s and the closed hats at 0.30-0.32 s, each with a fade. Each piece scaled so its loudest stroke peaks at -1 dBFS. Each stroke's start set 1 ms before its attack. |
| Kit | `sha256-9e0becc0ce4f330d152bb27466130ff581bd4933ea08ed3eaeac18bdc7c5c9aa` |
| Verified | 2026-10-07 (LICENSE fetched at the pinned commit and its sha256 matched) |

## VCSL hand and aux percussion: Hand Crate (`core.handkit`)

| | |
|---|---|
| Source | https://github.com/sgossner/VCSL |
| Pinned | commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`; 66 WAV files, each by sha256, in [`tools/kits/vcsl-hand.js`](../tools/kits/vcsl-hand.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text, and GitHub reads it as CC0-1.0; the README: "This collection is under a Creative Commons 0 license") |
| Author | Versilian Studios (Sam Gossner): the Versilian Community Sample Library. |
| Modifications | A subset: 16 hand and aux percussion pieces (cajon, congas, bongos, shakers, tambourines, cowbell, claves, woodblock, agogo, guiro), 1 to 3 velocity layers of 1 or 2 strokes, VCSL's stereo pair. Kept at 44.1 kHz; 24-bit sources rounded to 16. Each tail cut after the last 960-frame window at or above -70 dBFS RMS, then a 480-frame linear fade; the small shaker cut at 0.24 s with a 30 ms fade. The tambourine roll looped: 3 s from 1 s in, the loop's last 0.3 s crossfaded at equal power into its start. Each stroke's start set 2 ms before its attack. |
| Kit | `sha256-a449e40fb8b4140342b680823a4d0fbcfae079e2baf03d286b17f2b1cfec1ec7` |
| Verified | 2026-10-07 |

## Upright Piano KW: Parlour Upright (`core.upright`)

| | |
|---|---|
| Source | https://github.com/freepats/upright-piano-KW (FreePats: http://freepats.zenvoid.org/Piano/acoustic-grand-piano.html#UprightKW) |
| Pinned | commit `570f6c60ed2eff67accad3b85d5b452e57a3ad28`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`, README sha256 `6cd95a20c43ebe8c9abb899137afd72bfc17120c07f073890a3692eaf99def3f`, SFZ sha256 `c820c9442e9c1852e5a4f265b52085eddf311b31b5c4ddfe3a84ba9d8929217e`; 66 FLAC files, each by sha256, in [`tools/kits/upright-kw.js`](../tools/kits/upright-kw.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text; the README: "Published under the terms of Creative Commons CC0 public domain dedication") |
| Author | FreePats: a Kawai upright in Inma Martínez de Miguel's living room, recorded by Gonzalo and Roberto in January 2017 with a Zoom H1 at the player's head; edited by Roberto. |
| Modifications | The full build (both velocity layers), mapped as its SFZ maps it, loops and low-pass filters included. 24-bit to 16-bit by rounding, kept at 44.1 kHz. Each tail cut after the last 20 ms window at or above -70 dBFS RMS, then a 10 ms linear fade; a looped sample kept to its loop's end. Each sample's start set 2 ms before its attack, and each soft sample's moved to line up with its key's hard one. A gain per sample (within ±4 dB), so that every sample sits on one smooth curve across the keys: the files are peak-normalized. |
| Kit | `sha256-cc1e7ab496aafa7f73b44b45fa0f9bdb96015c6b3ca2ff1fe29d6565a17ece86` |
| Verified | 2026-10-06 |

## Salamander Grand Piano V3: Full Stick (`core.grand`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/SalamanderGrandPiano (the sfzinstruments FLAC edition; the author's page: https://rytmenpinne.wordpress.com/sounds-and-such/salamander-grandpiano/) |
| Pinned | commit `3382bf9496bba2486f5ab0de55a264d1dfc38404`; LICENSE sha256 `e6bc9e9c474700b708f568bac9e5a8a9bcb2b1dad53442f5ba449fcb848b8e76`, README.md, Data/region.txt, Data/tune_ret.txt and Data/hammer.txt by sha256; 120 FLAC files, each by sha256, in [`tools/kits/salamander.js`](../tools/kits/salamander.js) |
| Licence | Public domain. The author dedicated all his sampled instruments to the public domain on 2022-03-04 (https://rytmenpinne.wordpress.com/2022/03/04/good-news-everyone/: "I've decided to public domain all my sampled instruments! yay! They are all yours now and you may do whatever you wish!"; the product page: "As of 4.3.2022, this is now public domain!"). The repository's LICENSE is still the [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) it was released under before, which would cover us too: he is credited either way. |
| Author | Alexander Holm: a Yamaha C5 grand, recorded at 48 kHz/24-bit with two AKG C414s in AB about 12 cm above the strings. Mapped to SFZ by kinwie; the Retuned set by Markus Fiedler. |
| Modifications | A subset: velocity layers 4, 10 and 16 of 16 at all 30 notes (a minor third apart), and the dampers' release noise at the same 30 keys (A4's is clipped at the source, so that zone uses A#4's). 24-bit to 16-bit by rounding, kept at 48 kHz. Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 4.6 s (to F#2), 3.7 s (to F#4), 3 s (to F#5) or 2.6 s (above) from its onset, whichever is sooner, with a squared fade over its last 1.5 s: the files run 3 to 25 s, and whole they would be about 45 MB. Each sample's start set 2 ms before its attack, and each layer's lined up with the next layer up. A gain per sample, so every sample sits on one smooth curve across the keys; the dynamics come from a velocity curve measured from all 16 layers and the source's own velocity tracking. Tuned by the source's Retuned table (cents per note). |
| Kit | `sha256-15cab44d14055d312f55e04bee8f54ca1cc99d6bc8e78ba9f1c1cb34a73eb58e` |
| Verified | 2026-10-07 |

## VS Chamber Orchestra 2: Community Edition: Rosin (`core.ensemble`)

| | |
|---|---|
| Source | https://github.com/sgossner/VSCO-2-CE (Versilian Studios: https://versilian-studios.com/vsco-community/) |
| Pinned | commit `440300901dfe9275fd84e0b7763af1f8443ae62e`; LICENSE sha256 `36ffd9dc085d529a7e60e1276d73ae5a030b020313e6c5408593a6ae2af39673`, Readme.txt by sha256; 30 WAV files, each by sha256, in [`tools/kits/vsco-strings.js`](../tools/kits/vsco-strings.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text). Its Readme.txt: "You are permitted to use these samples for ANY purpose. We ask that you do not sell the samples directly ... Please provide credit to Versilian Studios/Sam Gossner, and/or Ivy Audio/Simon Dalzell where applicable, and link to the VSCO: CE homepage." We don't sell them, and credit them here, in the README and on the device. |
| Author | Versilian Studios: recorded by Sam Gossner and Simon Dalzell (Ivy Audio); sample cutting by Elan Hickler (Soundemote). |
| Modifications | A subset: the sustained, vibrato articulation of the solo contrabass (one note), the cello section (five), the viola section (three) and the violin section (six), one section per register; VSCO's softest and loudest dynamic for each. 16-bit by rounding (the 24-bit files), kept at 44.1 kHz. Each note looped where it has settled (a loop of 1.5 to 1.9 s ending by 2.8 s, or 4.3 s for the soft notes, which swell), its 0.4 s crossfade baked into the samples, and the sample cut at the loop's end. Each start 2 ms before the note first comes within 40 dB of its peak. A gain per sample, so every note plays at one level (VSCO recorded the sections at different gains); the dynamics come from a velocity curve set from the two layers' recorded distance. |
| Kit | `sha256-2eb3cfbd8fd7aca225201abc1b20eeb0d830029037d92ac5318941d05472a39b` |
| Verified | 2026-10-07 |

## VCSL Vibraphone: Damper Bar (`core.vibes`)

| | |
|---|---|
| Source | https://github.com/sgossner/VCSL (Versilian Studios: https://versilian-studios.com/vcsl/) |
| Pinned | commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`, README.md by sha256; 44 WAV files, each by sha256, in [`tools/kits/vcsl-vibes.js`](../tools/kits/vcsl-vibes.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text; the README: "you can do whatever you want with these sounds (even make commercial software), no royalties, no credit, no special terms") |
| Author | Versilian Studios (the Versilian Community Sample Library). |
| Modifications | A subset: all 11 bars VCSL recorded (F3 to E6), soft mallets at two dynamics and hard mallets at two. Kept at 44.1 kHz, 16-bit, stereo. Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 6 s, with a squared fade over its last 1.5 s. Each start 2 ms before its attack, each layer lined up with the next layer up. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve set from the layers' recorded levels. Chosen over VCSL's marimba and concert harp by the QA rubric (the harp fails its noise floor and tails, the marimba its phase). |
| Kit | `sha256-e41ad6c162933d1dcc259cd6b3a6e3ca5c7567dd2a38cc96fd60cc1d0207f751` |
| Verified | 2026-10-07 |

## Black And Blue Basses: Roundwound (`core.ebass`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer.black-and-blue-basses (Karoryfer Samples) |
| Pinned | commit `6e7d674cdb41be7a54dbccb15472401ad01099b9`; license sha256 `6d489af6292662d9e36d34ce49423784984a5f6e41d7b58f49b01264df59fa03`, Programs/05-darkblack_pluck.sfz and Programs/maps/darkblack_reg_f_map.sfz by sha256; 112 WAV files, each by sha256, in [`tools/kits/karoryfer-bass.js`](../tools/kits/karoryfer-bass.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's license file is the full CC0 1.0 Universal text) |
| Author | Karoryfer Samples (Black And Blue Basses, 2023). |
| Modifications | A subset: the "dark black" five-string's regular finger plucks, a zone every third semitone from B0 to D4 (14), all four dynamics, round robins 1 and 2 of 4. Mono as recorded, 24-bit to 16-bit by rounding, kept at 44.1 kHz. Each sample placed at the key it sounds (Karoryfer names the files an octave up, as bass parts are written). Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 3.4 s, with a squared fade over its last 1.2 s. A `tune` field on a note read 5 to 25 cents off (the upper frets run flat). Each start 2 ms before its attack, each layer lined up with the next layer up. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve set from the layers' recorded levels. |
| Kit | `sha256-9ecd56b866304181640c5cb0bd12a1ab88057a107bbaf2143ca46fd867a09e10` |
| Verified | 2026-10-07 |

## Black And Green Guitars: Hollow Body (`core.eguitar`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer.black-and-green-guitars (Karoryfer Samples) |
| Pinned | commit `b3b3249d37dc977a1a297bd2dc053e6d9b6b805c`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`, readme.txt, Programs/04-green_twang.sfz and Programs/modules/maps_green/ord.sfz by sha256; 96 WAV files, each by sha256, in [`tools/kits/karoryfer-guitar.js`](../tools/kits/karoryfer-guitar.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text; its readme: "Royalty-free for all commercial and non-commercial use") |
| Author | Karoryfer Samples (Black And Green Guitars, 2022); recorded by Brian Wood. |
| Modifications | A subset: the green Gretsch Anniversary's ordinary picked notes, a zone every third semitone from E2 to C#6 (16), all three dynamics, round robins 1 and 2. Mono as recorded, 24-bit to 16-bit by rounding, kept at 44.1 kHz. Each sample placed at the key it sounds (Karoryfer names the files an octave up, as guitar parts are written). Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 3.4, 3 or 2.4 s by register, with a squared fade over its last 1.2 s. A `tune` field on a note read 5 to 25 cents off (the upper frets run flat). Each start 2 ms before its attack, each layer lined up with the next layer up. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve set from the layers' recorded levels. |
| Kit | `sha256-bd0513cef14ffd4f2b32584973417dbb571e49b91eadd289549f1ffdb373f2d7` |
| Verified | 2026-10-07 |

## Meta Steel Guitar: Flat Top (`core.acoustic`)

| | |
|---|---|
| Source | https://github.com/facebookincubator/Meta-open-sound (Meta Open Sound) |
| Pinned | commit `a35af6ccc89efbb119778d41d12db03ecafb3889` for its LICENSE (sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`), the instrument's own LICENSE and README.md, each by sha256; the 24-bit files from the release `meta-steel-guitar-v1.0.0`, `meta-steel-guitar-wav.zip`, sha256 `771561fd4090d5614149f6dae5141586cea8dd0f5989a55fa7a9f85473fe1310`; 69 WAV files, each by sha256, in [`tools/kits/meta-steel.js`](../tools/kits/meta-steel.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE, the instrument's and the zip's are each the full CC0 1.0 Universal text; the README: "The instruments are public domain under CC0 1.0 Universal"). The repository's Oculus Audio Pack is CC BY 4.0; nothing here comes from it. |
| Author | Meta's Creative Audio team. |
| Modifications | A subset: every second semitone from E2 to C6 (23 notes) on the string its own map picks, all three dynamics. Each sample plays four keys, so every key alternates between two. The mid of a near-mono pair, 24-bit to 16-bit by rounding, kept at 48 kHz. Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 5, 4.2, 3.2 or 2.4 s by register, with a squared fade over its last 1.5 s. A `tune` field on a note read 5 to 25 cents off. Each start 2 ms before its attack. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve. |
| Kit | `sha256-52ba966f3e588348bcd9bd743576b12160648c87e31058aadfb08f290aafde6d` |
| Verified | 2026-12-25 |

## Meta Nylon Guitar: Rosette (`core.nylon`)

| | |
|---|---|
| Source | https://github.com/facebookincubator/Meta-open-sound (Meta Open Sound) |
| Pinned | commit `a35af6ccc89efbb119778d41d12db03ecafb3889` for its LICENSE (sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`), the instrument's own LICENSE and README.md, each by sha256; the 24-bit files from the release `meta-nylon-guitar-v1.0.0`, `meta-nylon-guitar-wav.zip`, sha256 `d76a23d438c7e6002aad61c564173141daac3a89f7bae5400f996d1a59b4eb76`; 126 WAV files, each by sha256, in [`tools/kits/meta-nylon.js`](../tools/kits/meta-nylon.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE and the instrument's are each the full CC0 1.0 Universal text; the README: "The instruments are public domain under CC0 1.0 Universal"). The repository's Oculus Audio Pack is CC BY 4.0; nothing here comes from it. |
| Author | Meta's Creative Audio team. |
| Modifications | A subset: every semitone from E2 to A#5 on the string its own map picks (six takes from the next string down, for noise), all three dynamics, less three takes left out. Every key alternates between its own sample and a neighbour's, two semitones away at most. The mid of a near-mono pair, 24-bit to 16-bit by rounding, kept at 48 kHz. Each note cut where its 100 ms RMS falls 50 dB under its attack, or at 5, 4.2, 3.2 or 2.4 s by register, with a squared fade over its last 1.5 s. A `tune` field on a note read 5 cents or more off. Each start 2 ms before its attack. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve. |
| Kit | `sha256-2b3cdb6f82ef8c4f9185ab62bb4dcf66c960f87d3b3566d1baef655b61b065a0` |
| Verified | 2026-12-25 |

## Bear Sax: Bell Up (`core.barisax`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer.bear-sax (Karoryfer Samples) |
| Pinned | commit `7abb3c652525a15dfac80e1b5dfbba9964ee568f`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`, readme.txt, Programs/2-solo-poly.sfz and Programs/poly/dynfade_map.sfz by sha256; 22 WAV files, each by sha256, in [`tools/kits/karoryfer-barisax.js`](../tools/kits/karoryfer-barisax.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text; its readme: "you can do whatever you want with it ... Royalty-free for all commercial and non-commercial use") |
| Author | Karoryfer Samples (Bear Sax, 2017): a 1926 Conn baritone saxophone. |
| Modifications | A subset: the solo poly program's sustained notes, soft and loud, every third semitone from Db2 to G4 (11). Mono as recorded, 24-bit to 16-bit by rounding, kept at 44.1 kHz. Each sample placed at the key it sounds (Karoryfer names these files an octave down). Each sample loops on the loop its file carries (Karoryfer's own, unchanged: nothing searched or crossfaded). Each start 2 ms before its attack, the soft take lined up with the loud one. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve set from the takes' recorded levels. |
| Kit | `sha256-8821720c6600ccce800a666bbc8dded6196a4f2e2235f66313abc9364a6f157e` |
| Verified | 2026-10-07 |

## Karoryfer x bigcat cello: Endpin (`core.cello`)

| | |
|---|---|
| Source | https://github.com/sfzinstruments/karoryfer-bigcat.cello (Karoryfer Samples and bigcat instruments) |
| Pinned | commit `6fd75fbfc1dbb3109bf26220ba1adea46188a18b`; LICENSE sha256 `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499`, readme.txt, "Programs/01- Bowed (velocity layer).sfz" and Programs/vc_arco_sus_map.sfz by sha256; 32 WAV files, each by sha256, in [`tools/kits/karoryfer-cello.js`](../tools/kits/karoryfer-cello.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text; its readme: "This sample library is royalty-free for all commercial and non-commercial use. The samples and sfz files are also open-source.") |
| Author | Karoryfer Samples and bigcat instruments (2016); played by Kamila Borowiak. |
| Modifications | A subset: the bowed sustains, a zone every third semitone from C2 to A5 (16, as sampled; the top zone, C6, left out), two of the four dynamics (mp and f). Mono as recorded, 24-bit to 16-bit by rounding, kept at 44.1 kHz. Each sample placed at the key it sounds (Karoryfer names these files an octave down). Each sample loops on the loop its file carries (Karoryfer's own, unchanged: nothing searched or crossfaded). Each start 2 ms before the note first comes within 30 dB of its peak. A `tune` field on a note read 5 to 25 cents off. A gain per sample, so every note plays at one level; the dynamics come from a velocity curve set from the layers' recorded levels. |
| Kit | `sha256-144ed798636d54cb0c61829ba27cf800f860b51b66b584c07cd5459045e161ad` |
| Verified | 2026-10-07 |

## VS Chamber Orchestra 2: Community Edition: Head Joint (`core.flute`)

| | |
|---|---|
| Source | https://github.com/sgossner/VSCO-2-CE (Versilian Studios); https://versilian-studios.com/vsco-community/ |
| Pinned | commit `440300901dfe9275fd84e0b7763af1f8443ae62e`; LICENSE sha256 `36ffd9dc085d529a7e60e1276d73ae5a030b020313e6c5408593a6ae2af39673`, Readme.txt sha256 `101ddb88eb013900cc911834ecbdfbd49497bcd913bf09417160b9677952bb38`; 10 WAV files, each by sha256, in [`tools/kits/vsco-flute.js`](../tools/kits/vsco-flute.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text). Its Readme.txt asks for credit to Versilian Studios/Sam Gossner and Ivy Audio/Simon Dalzell, a link to the VSCO: CE homepage, and that the samples not be sold directly: all honoured. |
| Author | Versilian Studios (Sam Gossner) and Ivy Audio (Simon Dalzell). |
| Modifications | A subset: the flute's sustains with vibrato, the first take of each of its ten notes (C4 to C7). 24-bit to 16-bit by rounding, kept at 44.1 kHz, stereo. Each start 2 ms before the note first comes within 40 dB of its peak. A sustain loop of 2.4 to 3.4 s from 1 s after the onset, ending by 5 s, its 0.4 s crossfade baked into the samples, each sample cut at its loop's end. A `tune` field on a note read 5 to 25 cents off. A gain per sample, so every note plays at one level (its loop's); the dynamics come from a velocity curve. |
| Kit | `sha256-e0b2d47de416f715f3793a0f90b64a832d26d5988bcfbfac2afacaa3588718ec` |
| Verified | 2026-10-07 |

## VS Chamber Orchestra 2: Community Edition: Spit Valve (`core.trumpet`)

| | |
|---|---|
| Source | https://github.com/sgossner/VSCO-2-CE (Versilian Studios); https://versilian-studios.com/vsco-community/ |
| Pinned | commit `440300901dfe9275fd84e0b7763af1f8443ae62e`; LICENSE sha256 `36ffd9dc085d529a7e60e1276d73ae5a030b020313e6c5408593a6ae2af39673`, Readme.txt sha256 `101ddb88eb013900cc911834ecbdfbd49497bcd913bf09417160b9677952bb38`; 20 WAV files, each by sha256, in [`tools/kits/vsco-trumpet.js`](../tools/kits/vsco-trumpet.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE is the full CC0 1.0 Universal text). Its Readme.txt asks for credit to Versilian Studios/Sam Gossner and Ivy Audio/Simon Dalzell, a link to the VSCO: CE homepage, and that the samples not be sold directly: all honoured. |
| Author | Versilian Studios (Sam Gossner) and Ivy Audio (Simon Dalzell). |
| Modifications | A subset: the trumpet's straight sustains, every note it recorded (F3 to C6, 10), its softest and loudest dynamics (v1 and v3). 16-bit as recorded, kept at 44.1 kHz, stereo. Each start 2 ms before the note first comes within 40 dB of its peak. A sustain loop of 1.6 to 2.4 s from 1 s (loud) or 1.6 s (soft) after the onset, ending by 3.6 or 4.4 s, its 0.4 s crossfade baked into the samples, each sample cut at its loop's end. A `tune` field on a note read 5 to 25 cents off. A gain per sample, so every note plays at one level (its loop's); the dynamics come from a velocity curve set from the two layers' recorded distance. |
| Kit | `sha256-3b61055341a0939a835c2ee27c751c7cedb275147923da73ad03aca91e2100b4` |
| Verified | 2026-10-07 |

## Jester's Brutal Pack and Emerald Pack: the cabs of Half Stack, Iso Cab and Y Cable (`core.stack`, `core.cab`, `core.bassrig`)

| | |
|---|---|
| Source | https://www.jester-dyne-productions.com/brutal-ir-pack/ and https://www.jester-dyne-productions.com/emerald-ir-pack/ (each page links its zip) |
| Pinned | `JestersBrutalPack_1.0.zip` sha256 `299dc053f01ebd1e980459adc48f9c6b8a8c7af91917b4f946512eefdbb311ea`; `Emerald-Pack-1.0.zip` sha256 `a5b3eeea4816bf94d85182341877b42876dfa0cd6c2c570cf6761933b0c79d70`; the handbooks (the licence) sha256 `265e887fc747a154916bf56408e9c4a371c9d9036aaf1b22997ad4d161cd079e` and `906d36291d900907ddafa245920587578654589d6fceb964cd1ebbaa3995c6eb`; all 21 48 kHz WAVs, each by sha256, in [`tools/kits/jester-cabs.js`](../tools/kits/jester-cabs.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/). Each pack's handbook, inside its zip: "LICENSED 2022 UNDER: CC0 (aka CC Zero) … CC0 allows reusers to distribute, remix, adapt, and build upon the material in any medium or format, with no conditions." |
| Author | Jester Dyne Productions |
| What they are | Brutal: a modified 4x12 (upper speakers), close-miked: #1 Celestion Vintage 30 / Shure SM57, #2 Eminence DV-77 / SM57, #3 Celestion G12F-60 / Sennheiser e606, #8 G12F-60 and Vintage 30 / e606 and SM57. Emerald: a 1998 Marshall 1960AX with Celestion G12M-25 Greenbacks, #1 SM57, #4 e606. The studio names them by what they are (Modern 4x12, close dynamic, …), never by the packs' patch names. |
| Modifications | Six of the 21, at 48 kHz. Each cut to 2048 taps (the shortest of 2048 or 4096 within 1.0 dB of the whole IR in every third octave, 80 Hz-10 kHz; worst 0.26 dB) with a 5 ms half-Hann fade; each set to unity mean power gain between 1 and 3 kHz; kept at 24 bits. |
| Kit | `sha256-7fd30c061e6b087e7694961ba78b953045f2ef0ac082a0fda6f21e370a8bc08e` |
| Verified | 2026-10-07 |

## AKWF: Light Table's recorded tables (`core.wavetable`)

| | |
|---|---|
| Source | https://github.com/KristofferKarlAxelEkstrand/AKWF-FREE |
| Pinned | commit `8de90bf94376670947369e69de0af6b9fbd19286`; LICENSE.md sha256 `36ffd9dc085d529a7e60e1276d73ae5a030b020313e6c5408593a6ae2af39673`; 108 WAV files, each by sha256, in [`tools/kits/akwf.js`](../tools/kits/akwf.js) |
| Licence | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) (the repository's LICENSE.md is the full CC0 1.0 Universal text) |
| Author | Kristoffer Ekstrand (Adventure Kid Waveforms) |
| Modifications | A subset: nine single cycles from each of 12 families, picked by measure (`node tools/akwf-bank.js --pick`). Packed losslessly into `app/src/devices/builtin/akwf.js`, which is in this repository and carried in the kernel's source; each cycle's spectrum turned to sine phase, RMS-scaled and band-limited per octave when the tables are built. `node tools/akwf-bank.js` rebuilds the module from the pinned files (`--verify` offline). |
| Verified | 2026-10-06 |

## Aachen Impulse Response Database: Echo Chamber's rooms (`core.rooms`)

Echo Chamber (intent 0006, "Real Rooms") is a built-in effect; the README and the site don't list it until AJ's
listening trial passes. The bank is built (`node tools/fetch-kits.js --only air-rooms`) and pinned; its QA report is
`tools/.out/library/rooms/qa.json`, and every room is waiting on a waiver (below).

| | |
|---|---|
| Source | https://www.iks.rwth-aachen.de/en/research/tools-downloads/databases/aachen-impulse-response-database/ (the page links `air_database_release_1_4.zip`) |
| Pinned | `air_database_release_1_4.zip` sha256 `d2fd52767505c402e8aed9299dcd046493c8254cfab2f769fcf480dc7c616a5f` (202,650,373 bytes, Last-Modified 2020-09-28); `AIR_1_4/license.txt` sha256 `576e14bfd0215f50085d9980f8586f2cd3e69b0db43cbf1cb12aa49807406347`; `AIR_1_4/readme.txt` sha256 `4bbf73d029d4696654eed903ff75648b47c86241fd0c44f568974f71230f27f0`; the twelve `.mat` files (each room's left and right ear), each by sha256, in [`tools/kits/air-rooms.js`](../tools/kits/air-rooms.js). The recipe reads only those members, by HTTP range, and holds the server to the zip's pinned size |
| Licence | MIT. `AIR_1_4/license.txt`, read from the zip itself on 2026-10-10, is quoted in full below. The build refuses to run unless that file has the pinned hash and begins "MIT License". `readme.txt` says "This database is under the MIT license. For further details see license.txt" |
| Author | Marco Jeub et al., RWTH Aachen University, Institute of Communication Systems (IKS; "Institute of Communication Systems and Data Processing (IND)" in the licence) |
| What they are | Binaural room impulse responses (a dummy head's two ears) at 48 kHz, read from the `.mat` files. The Aula Carolina is only in those files. The six rooms are the Aula Carolina (a former church) at 3 m and 10 m, the lecture room at 5.56 m, the stairway at 2 m, the office at 2 m and the meeting room at 1.9 m |
| Modifications | Per room: both ears from the direct sound's arrival (the onset, the first sample within 20 dB of the left ear's peak, less 0.5 ms) to the cut, the first moment every octave from 125 Hz to 8 kHz has decayed 40 dB (AULA 6.74 s, AULA FAR 6.92 s, LECTURE 0.61 s, STAIRS 0.85 s, OFFICE 0.5 s; MEETING 80 ms, cut by ear: in the listening trial's second round its 80 ms, 200 ms, 310 ms and full IR sounded almost the same, so the cheapest ships). The direct sound (to 2.5 ms after the onset) is faded out over 1 ms, because the dry path is the direct sound. Past each octave's own -40 dB point the recording is replaced, over a 50 ms crossfade, by octave-band noise (seeded, deterministic) along the line that octave was decaying on: below that, Aula's recording carries a pedestal decaying four to eight times slower than the room, and the small rooms meet their noise. The rest is windowed so that it and the fitted tail add up to the measured envelope in 10 ms frames, then faded to 0 at the cut over 5 ms. Peak-normalised, rounded to 24 bits, the gain in the header. The tail's fit (three T60s, the line scale, its delay, its EQ and gain, and how far it stands over the room at the cut) and each room's level are numbers in the header, not audio. The rest of each IR, past the cut, is not shipped |
| QA | `tools/.out/library/rooms/qa.json` scores each room's hybrid, rendered by the kernel, against its measured IR (spec R13), and against the IR as cleaned (its octaves past -40 dB extrapolated). On 2026-10-11, after the trial moved the cuts: the decay curves (the deciding check, per octave 250 Hz-4 kHz within 1 dB to -30 dB) are within 0.61 dB in every room cut by the rule (AULA 0.61, LECTURE 0.60, STAIRS 0.59, AULA FAR 0.58, OFFICE 0.48), and within 0.76 dB at 125 Hz and 8 kHz (bar 2). T20, EDT and C80 pass in those five, T30 within 5.1% (AULA FAR 5.1% at 250 Hz misses the 5% bar by a tenth: against the cleaned IR, 1.3%: it is the recording's pedestal in the reference curve). MEETING, cut by ear at 80 ms on 2026-10-13 (it was 0.43 dB at the rule's 310 ms), hands its decay to the fitted tail early: its decay curves are 4.16 dB out at 500 Hz (1.78 dB at 125 Hz and 8 kHz), T30 12.9%, EDT 8.7%, C80 1.62 dB, which AJ heard as almost the same as the full IR. Every room cut by the rule misses the seam's 10 ms frames (5.2-7.1 dB against 1.5; MEETING at 80 ms, 1.94 dB): at a -40 dB seam the energy left is a few low octaves, whose 10 ms frames swing several dB between any two recordings of the same decay. So all six still carry "waiver pending AJ". Each room's misses are qa.json's `verdicts` |
| Kit | `sha256-70220003b4cf7c4af7f2aa10958da18f1645d9e47a7b634414a98a65d9b06a33` (24-bit stereo, 48 kHz, six rooms, 4.53 MB as .odk, 3.26 MB packed and gzipped) |
| Verified | 2026-10-10 (the source); the bank rebuilt 2026-10-11 |

The notice, as `license.txt` gives it (its line breaks kept). It goes into the bank's `meta.notice` as well:

```text
MIT License

Copyright (c) 2011 RWTH Aachen University
              Institute of Communication Systems and Data Processing (IND)
              https://www.iks.rwth-aachen.de/forschung/tools-downloads/databases/aachen-impulse-response-database/
              Marco Jeub, jeub@ind.rwth-aachen.de

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Community shelf preview clips (`app/community/clips/`)

| | |
|---|---|
| Source | https://github.com/overdubstudio/overdub-devices, `index/clips/`, at the commit [`deploy/community-pin.json`](../deploy/community-pin.json) pins; `node tools/community-pull.js` copies the MP3s into `app/community/clips/` (gitignored) and `deploy/deploy.sh` ships them |
| What they are | Recordings the overdub-devices index generator (`tools/index.js`) made by rendering each shelf device with the studio's own Node renderer, in a container with no network: an instrument plays a short phrase of notes; an effect plays one of the studio's own test signals (a strum, a drum loop or a bass DI, from `app/src/audio/testsignals.js`, all synthesized), which is also the dry clip. Each clip is 6 s, matched to -18 LUFS with true peak at or under -1 dBTP, and encoded to MP3 (128 kbps). A clip is what the device played when it was rendered for the shelf, not a promise of what it plays later. |
| Licence | The device's own licence, as its entry in the index and its `provenance.json` say: [MIT-0](https://spdx.org/licenses/MIT-0.html), [MIT](https://spdx.org/licenses/MIT.html) or [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/), the three overdub-devices' CONTRIBUTING allows. None forbids commercial use. The dry inputs are the studio's own test signals, MIT with the rest of this repository. |
| Author | The device's author and agent, as the index credits them; the dry clips, the studio. |
| Modifications | None after the render beyond the level match, a 10 ms fade in and a 300 ms fade out, and the MP3 encode. The WAVs the generator also writes aren't shipped. |
| Verified | 2026-10-10 (the pin's index: 21 devices, 24 MP3 clips; every device's code matched its fingerprint) |

## Adding a set

1. Check the licence at its primary source, and pin it: the commit, and the LICENSE file's sha256.
2. Write a recipe in `tools/kits/` that pins every file, and add it to `tools/fetch-kits.js`.
3. Run the QA rubric (`tools/kits/qa.js`, which `fetch-kits.js` runs on a melodic kit) and write any waiver into the
   recipe with its reason.
4. Add a row here, with the modifications and the date you verified it.
