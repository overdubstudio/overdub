// @ts-check
// The words' lines [copy; the singing sheet's stream C] (docs/research/SINGING-SHEET.md §3.2, §3.3; docs/BRAND.md "The
// live room"). What the house says through the talkback about the words heard from singing, one line each, in the
// engineer's voice: what was heard, then what changed, then the number. Two sentences at most, no exclamation mark,
// never "I" (the house is unsigned; an "I" would read as Claude), and never a draft called a transcript.
// tools/liveroom/checks-words.js holds every line here to the room's copy rules (tools/liveroom/checks-copy.js breaks()),
// rendered both ways.
//
//   LINES: { [id]: { text(vars) -> string } }   the same shape as core/liveroom/lines/*.js; ./heard.js says them with
//          R.say(LINES[id].text(vars)) (they're the stream's, so they live beside it, as ./takes-lines.js does)
//
// Vars: section (a sheet section's name: "Verse 2"), n (lines heard), set (lines given words), alts (heard lines put in
// the margin), added (new lines), full (heard lines left out: the margin had three), secs (seconds of listening).

import { WORDS_CANT, WORDS_GET, WORDS_GETTING } from '../../../input/words.js';

const lines = (n) => `${n} line${n === 1 ? '' : 's'}`;

export const LINES = {
  'heard.in': { text: ({ section = 'the verse', n = 1 } = {}) => `Heard ${lines(n)} in ${section}, in pencil under the words. Keep them, or fix them first.` },
  'heard.kept': {
    text: ({ section = 'the verse', set = 0, alts = 0, added = 0, full = 0 } = {}) => {
      const bits = [];
      if (set + added) bits.push(lines(set + added));
      if (alts) bits.push(`${alts} in the margin beside the words you typed`);
      const left = full ? ` ${lines(full)} left out: ${full === 1 ? 'its margin has' : 'their margins have'} three already.` : '';
      return `${section} has the words heard: ${bits.join(', ') || 'nothing new'}.${left}`;
    },
  },
  'heard.same': { text: ({ section = 'the verse' } = {}) => `${section} has those words already.` },
  'heard.none': { text: ({ section = 'the verse' } = {}) => `No words came back from ${section}. Type them; the take still lines up by line.` },
  'heard.cant': { text: () => WORDS_CANT },
  'heard.get': { text: () => WORDS_GET },
  'heard.getting': { text: () => WORDS_GETTING },
  'heard.got': { text: () => 'Chrome’s speech pack is in. The next voice take comes back with its words in pencil.' },
  'heard.nogot': { text: () => 'Chrome didn’t fetch the speech pack. Typing works as it is.' },
  'heard.again': { text: ({ section = 'the verse', secs = 20 } = {}) => `Listening to ${section} again, in real time: ${Math.max(1, Math.round(secs))} s.` },
  'heard.notake': { text: ({ section = 'the verse' } = {}) => `${section} has no voice take to listen to.` },
  'heard.busy': { text: () => 'A take is running. The words wait till it’s in.' },
};
