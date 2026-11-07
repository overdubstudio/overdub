// @ts-check
// The paper's lines in the front room [copy; the singing sheet's stream A] (docs/research/SINGING-SHEET.md §2;
// docs/BRAND.md "The live room"). What the house says through the talkback about the front room's paper, and the words
// the paper draws for it, in the engineer's voice: unsigned, two sentences at most, no exclamation mark.
// tools/liveroom/checks-sing.js holds every line here to the room's copy rules (tools/liveroom/checks-copy.js breaks()),
// rendered both ways.
//
//   LINES: { [id]: { text(vars) -> string } }   the same shape as core/liveroom/lines/*.js; ./sheet.js passes it to the
//          paper as its lines table (createPaper({ lines: { table: LINES, ... } })) and says the rest with
//          R.say(LINES[id].text(vars)): they're the stream's, so they live beside it, not in the live room's table
//
// Vars: takes (take numbers), capo (a fret), sections, lines, count, chords (the paper's reading of a pasted song), part
// (a part's name), take and n (a take's number, a line's number).

const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

export const LINES = {
  // the paper's own, as createPaper names them
  'gsheet.unknown': { text: () => 'Nothing reads this chord: it stays on the paper as written.' },
  'gsheet.blank': { text: () => 'No words yet. Type them on a line, a chord in brackets as [G] and a breath as [*✓]; New verse starts one.' },
  'gsheet.capo.after': { text: ({ takes = [1], capo = 0 } = {}) => `Take${takes.length > 1 ? 's' : ''} ${list(takes.map(String))} had ${capo ? `the capo at ${capo}` : 'no capo'}, so the chords on the paper are a different shape from ${takes.length > 1 ? 'them' : 'it'} now.` },
  'gsheet.read': {
    text: ({ sections = 0, lines = 0, count = 0, chords = [], capo = 0 } = {}) =>
      `Read ${sections} section${sections === 1 ? '' : 's'}, ${lines} line${lines === 1 ? '' : 's'}, ${count} chord${count === 1 ? '' : 's'}${chords.length ? `: ${chords.join(', ')}` : ''}.${capo ? ` Capo ${capo}.` : ''}`,
  },
  // W, the fold
  'gsheet.fold': { text: () => 'The paper’s folded away. W brings it back.' },
  'gsheet.club': { text: () => 'The paper’s in the front room. Here, the riffs are on the tape.' },
  // a section with no words, the offer under it
  'gsheet.offer': { text: () => 'No words yet. Type them, or sing it, mumbles and all: the take keeps the timing.' },
  // the music stand (./sheet-stand.js), in pencil under the line
  'gsheet.stand.none': { text: () => 'Nothing’s written for this part yet: sing anything, and the take keeps the timing.' },
  'gsheet.stand.empty': { text: () => 'No words yet: sing anything, la la will do. The take keeps the timing.' },
  // comping by line (./sheet-comp.js, stream D): Hear it line by line and the take margin
  'gcomp.none': { text: () => 'Nothing to hear line by line yet: that takes two voice takes of a part.' },
  'gcomp.untimed': { text: ({ part = 'The part' } = {}) => `${part} has no line times yet: a voice take of it gives them. Until then, ↑ ↓ picks the whole take.` },
  'gcomp.notsung': { text: ({ take = 1, n = 1 } = {}) => `Take ${take} didn’t sing line ${n}.` },
  'gcomp.busy': { text: () => 'A take is running: the lines wait until it’s in.' },
};

export const lineOf = (id, vars = {}) => { const l = LINES[id]; try { return l ? String(l.text(vars)) : ''; } catch { return ''; } };
