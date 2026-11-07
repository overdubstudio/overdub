// The take margin [ui; the singing sheet's, stream D] (docs/research/SINGING-SHEET.md §2.1, §4.6): beside each line of
// the front room's paper, the numbers of the voice takes that sang it, the one that plays it circled (a tap circles
// another: core/liveroom/guitar/sing.js planLinePick, one step by you), a scratch take's number in pencil, the comp
// marks (✗ ♯ ♭ ?, room.part.set { marks }) and an amber dot on the take recording now; under each section, a pencil
// foot saying what plays ("Plays 2, 1, 2, 2.").
//
// Frozen in stream 0 as a stub that draws nothing; stream D fills it. The signature and the shapes don't change.
//
//   marginFor(R) -> (sec, line) => Element | null   what the front room's paper takes as its margin option
//       (ui/liveroom/paper.js createPaper({ margin })): R the guitar room (ui/liveroom/guitar/index.js); sec a sheet
//       section, line one of its lines (the margin beside it), or null (the section's foot). Which part's takes it
//       shows, when the section is sung in several parts (the Chorus twice), is the margin's: the part under the
//       playhead, else the selected part (R.parts.takes.part()), else the first part that plays the section.

/** @param {any} R @returns {(sec: any, line: any) => Element | null} */
export function marginFor(R) {
  void R;
  return () => null;
}
