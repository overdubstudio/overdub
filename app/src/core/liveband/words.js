// What a musician says to the band, as directions (CONTRACT.md). Instant, offline and pure: no model, no clock, no DOM.
//
//   parseWords(text, { state } = {}) -> { directions: [{ do, ..., at }], reply, unsure: null | string }
//     state: brain.state() when there is one, with tempo if the host knows it. With a beat in it, "drop out for 4 then
//       slam back in" becomes two directions on two beats; without one, only what can start at the next bar is said.
//     reply: one line for the screen, true to the directions.  unsure: the words it did not get (agent/liveband-director.js
//       can ask Claude about those). It never guesses at them, and what it did get still goes to the band.
//
// How it reads: the text is tidied (typos, number words, idioms), cut into steps ("then") and clauses (commas, "but"),
// and each rule eats the words it understands. What is left over and isn't filler is what it didn't get. "Don't" reaches
// to the end of its clause and turns a request into no change, never into its opposite: "don't speed up" is not "slow down".
import { parseChord, parseRoman, isMinorKey } from '../jam.js';
import { SCALES, parsePc } from '../music.js';

export const BAND = ['drums', 'bass', 'keys', 'guitar'];
export const STYLES = ['funk', 'neosoul', 'rock', 'blues', 'pop', 'lofi', 'jazz', 'reggae'];
const SOLO_BARS = { you: 16, part: 8 }, SECTION_BARS = 8, STEP_BARS = 4;

/* ------------------------------------------------------------------------------------------------ the words */
const PART_WORDS = {
  drums: 'drums drum drummer kit hats hat hihat hihats cymbals cymbal snare percussion', bass: 'bass bassist bassline',
  keys: 'keys keyboard keyboards piano pianist rhodes organ organist synth keyboardist', guitar: 'guitar guitarist gtr',
};
const PART_OF = new Map(Object.entries(PART_WORDS).flatMap(([p, ws]) => ws.split(' ').map((w) => [w, p])));
const PART_RE = `(?:${[...PART_OF.keys()].join('|')})`;
const STYLE_OF = { reggae: 'reggae', dub: 'reggae', funk: 'funk', funky: 'funk', soul: 'neosoul', neosoul: 'neosoul', soulful: 'neosoul', rnb: 'neosoul', rock: 'rock', rocky: 'rock', blues: 'blues', bluesy: 'blues', pop: 'pop', poppy: 'pop', lofi: 'lofi', jazz: 'jazz', jazzy: 'jazz' };
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, sixteen: 16 };
const FILLER = new Set(`a an the and or so to of on in at it its it's this that that's thats there here these those is are be been am was i i'm im i'll ill i'd we we're us our you you're your me my let let's lets please pls can could would will should want wanna need gonna going go goes get gets give gimme make makes do does did take taking bring brings put play plays playing try have has got now next bar bars beat from with for by as like just only maybe ok okay hey yo yeah yes yep guys everyone everybody all band player players then when after before some more much very really bit little lot touch hair tad slightly up down out back again together thing kind sort feel vibe groove sound sounding sounds bars section part time line right well oh um uh man dude folks way instead still even again too turn into onto over keep start move cut change new say how about what if also same yet each hit last head switch hear any case being them they their he she his her him tone`.split(/\s+/));
// Words that say nothing to do: a clause made of these is understood, and changes nothing
const CHATTER = /\b(?:nice(?: 1)?|great|cool|awesome|perfect|sweet|lovely|good|thanks|thank you|love (?:it|this|that)|wow|haha+|lol|beautiful|killer|sick|sorry|never ?mind|hello|hi|testing|check|yess+|woo+|ok|okay|yeah|sounds (?:good|great)|no)\b/g;
const CARRY_ON = /\b(?:keep (?:going|playing|it going|it there|it like that|that|this|it up|doing that)|carry on|same (?:again|thing|as before)(?: again)?|same|stay (?:there|here|with (?:it|me|that|this)|like that|on that|on this)|hold (?:it )?there|(?:1 more time|again|loop (?:it|that|this))|as you were|leave it(?: (?:there|alone))?|steady)\b/g;

// Only words the rules know are worth fixing a typo towards; and these real words are never "fixed"
const KNOWN = 'half time double normal regular straight chorus verse bridge intro outro drums drummer bass keys piano guitar guitarist louder quieter softer faster slower quiet busier busy simpler simple sparser swing swinging shuffle follow trade trading fours eights solo soloing ending finish build break everybody everyone behind tempo reggae funky blues jazz stop back louder energy space ease bring down space please chords minor major'.split(' ');
const REAL = new Set(`brass strings string vocals vocal voice horns horn house mouse horse course chord later latter water better bigger light night might round found ground fast last past class glass bread great treat style build sing song songs sling king ring wing string base-line best bias basis boss mass pass kiss miss does done dont gone tone tune turn true type take talk tale tall tell time times timer tile tiles tape tame dime lime mine crime prime verses version diverse voice bright bring brink bride brine grid ridge fridge guild built guilty stock step steps strip shop slop store stomp stoop stock space spice pace place palace plays play phase phrase peace piece please pleased half halt hall haul calf bold black block blank blend blade break breaks breath brake bike flow slow slower lower power tower shower louder ladder flower follow hollow fellow yellow allow fill fell feel feels feet meet beat beats bear bell bass bars bare barn back bang bank band bend bond busy bury bush keys kegs keen keep kept knee tempo temp temple swim sting stint spring wish finish finnish fishing even ever every event sound sounds mood moody move motown metal petal pedal medal total model modal minor miner manor mayor major solo polo silo soft sofa sort short shorter sweet sweep swell shuffle scuffle muffle simple sample samples dimple simmer summer hammer trade grade tread traded build builds chords chore chores shore score scores core cores more fours hours tours pours yours ours outer inner under older order lighter tighter brighter darker harder warmer cooler heavier fatter thinner closer looser quick quite quiet quits night eight weight right eighth eighths fifth fifths lady ready steady blue blues clues glues glue clue juice jaws funky funny punky jazzy fuzzy jumpy bumpy space spaces dance chance normal formal straight strange double trouble bubble regular singular ending sending bending spending landing pending ease easy east case base-less energy enemy down town gown dawn drawn drown behind remind please`.split(/\s+/).filter((w) => !['guild'].includes(w)));

// Damerau distance, given up past `max`
function apart(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
function fixWord(w) {
  if (w.length < 4 || !/^[a-z]+$/.test(w) || FILLER.has(w) || REAL.has(w) || PART_OF.has(w) || STYLE_OF[w] || KNOWN.includes(w)) return w;
  const max = w.length >= 7 ? 2 : 1; let best = null, bd = max + 1, tie = false;
  for (const k of KNOWN) { if (k.length < 4) continue; const d = apart(w, k, max); if (d > max || (w.length < 6 && k[0] !== w[0])) continue; if (d < bd) { bd = d; best = k; tie = false; } else if (d === bd && k !== best) tie = true; }
  return best && !tie ? best : w;
}

/* -------------------------------------------------------------------------------------------- chords and keys */
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], SHARPS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const nameKey = (pc, scale) => ({ root: (isMinorKey({ root: 'C', scale }) ? SHARPS : FLATS)[((pc % 12) + 12) % 12], scale });
const CHORD = /^[A-G][#b♯♭]?(?:maj|min|m|M|dim|aug|sus|add|o|ø|°|\+|-|\d|b\d|#\d|\/\d)*(?:\/[A-G][#b♯♭]?)?$/;
const isChord = (w) => CHORD.test(w) && !!parseChord(w);
const SCALE_WORD = { m: 'minor', min: 'minor', minor: 'minor', maj: 'major', major: 'major', dorian: 'dorian', mixolydian: 'mixolydian', phrygian: 'phrygian', lydian: 'lydian', blues: 'blues' };

// Runs of chord names in the text as typed (case matters: "a" and "am" are words). Each run becomes ‹n›, a mark a rule eats.
function takeChords(raw, marks) {
  const toks = raw.match(/\||[^\s,|]+|,/g) || []; const allChords = toks.filter((x) => x !== ',' && x !== '|');
  // typed in a hurry, all in lower case: only when there is nothing else in the line ("am f c g")
  if (allChords.length >= 3 && allChords.every((x) => /^[a-g][#b]?(?:m|maj|min|sus|dim|aug|\d)*$/.test(x))) return takeChords(toks.map((x) => (/^[a-g]/.test(x) ? x[0].toUpperCase() + x.slice(1) : x)).join(' '), marks);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].replace(/[.!?;]+$/, ''), tail = toks[i].slice(w.length);
    if (!isChord(w)) { out.push(toks[i]); continue; }
    const run = [w]; let j = i + 1, end = i, t = tail, bar = false;
    while (!t && j < toks.length) {
      const x = toks[j].replace(/[.!?;]+$/, '');
      if (isChord(x)) { if (bar) run.push('|'); bar = false; run.push(x); end = j; t = toks[j].slice(x.length); j++; } else if (x === '|') { bar = true; j++; } else if (/^(?:,|-|->|–|to|and|then|x\d)$/i.test(x)) j++; else break;
    }
    const n = run.filter((x) => x !== '|').length, prev = (out[out.length - 1] || '').toLowerCase(), prev2 = `${(out[out.length - 2] || '').toLowerCase()} ${prev}`;
    if (n >= 2 || (n === 1 && (/^(?:vamp|sit|stay|jam|stick|loop|camp|ride)(?: on)?$/.test(prev) || /^(?:vamp|sit|stay|jam|stick|loop|camp|play|ride) on$/.test(prev2)))) { marks.push({ do: 'chords', text: run.join(' ') }); out.push(`‹${marks.length - 1}›${t}`); i = end; } else out.push(toks[i]);
  }
  return out.join(' ');
}
const degrees = (nums, key, style) => {
  const minor = isMinorKey(key) && key.scale !== 'blues', sev = style === 'blues' || key.scale === 'blues' ? ['7', '7', '7', '7', '7', '7', 'm7b5'] : style === 'jazz' ? null : undefined;
  const R = minor ? ['i', 'ii°', 'bIII', 'iv', 'v', 'bVI', 'bVII'] : ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'], J = minor ? ['i7', 'iiø', 'bIIImaj7', 'iv7', 'V7', 'bVImaj7', 'bVII7'] : ['Imaj7', 'ii7', 'iii7', 'IVmaj7', 'V7', 'vi7', 'viiø'];
  const B = ['I7', 'ii7', 'iii7', 'IV7', 'V7', 'vi7', 'viiø'];
  return nums.map((n) => parseRoman((sev === null ? J : sev ? B : R)[n - 1], key)?.name).filter(Boolean).join(' ');
};
const TWELVE = [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5];

/* ------------------------------------------------------------------------------------------------ tidying */
const IDIOMS = [
  [/\bless is more\b/g, 'simpler'], [/\b(?:stay |get |keep )?out of (?:my|the) way\b/g, 'more space'], [/\bhalve the time\b/g, 'HALF'],
  [/\b(?:drop|lower|cut|reduce|bring down|take down|turn down) the (?:energy|volume|level|intensity)(?: down)?\b|\b(?:energy|volume|intensity) down\b/g, 'quieter'], [/\b(?:energy|volume|intensity) up\b/g, 'louder'],
  [/\b(?:back|ease|lay) off(?: on)?\b/g, 'ease up'], [/\bNO (?:being |playing |hitting )?(?:it |them )?so (?=loud|hard|busy|fast|much)/g, 'LESS '], [/\bstop (?:being |playing |hitting )?(?:it |them )?so (?=loud|hard|busy|fast|much)/g, 'LESS '],
  [/\b(build(?: (?:it|this))?(?: up)?(?: for \d+(?: bars)?)?) and (?=(?:hit|into|go|slam|the|drop)\b)/g, '$1 then '], [/\b(chorus|verse|bridge) and (?=(?:end|out|stop|finish)\b)/g, '$1 then '],
  // a complaint asks for the other thing: "the guitar is a bit loud", "it's kinda slow"
  [/\b(?:is|are|it's|its|that's|thats|we're|you're|sounds?|feels?|seems?)(?: (?:a (?:bit|little|touch)|kinda|kind of|pretty|really|so|very|getting|just|still))*(?: LESS)? (?=(?:loud|quiet|soft|fast|slow|busy|heavy|hard|sparse)\b)/g, 'LESS '],
  [/\bdrop (?:(?:in|down|back)? ?(?:to|into) |in )(?=(?:a |the )?(?:HALF|DOUBLE))/g, ''], [/\bdouble the (?=energy|volume)/g, 'more '],
  [/\b(?:end|finish|stop|out|ending) (?:it )?(?:on|at) the next (?:1|bar|downbeat)\b/g, 'ENDAFTER 1 bar'], [/\blet(?:'s)? (?:it|her|me) (?:rip|go|loose)\b|\bgo (?:nuts|wild|crazy|big|for it)\b/g, 'louder'],
  [/\bfor (?:a|1) (?:bit|while|minute|sec|second|moment)\b/g, ''], [/\bdouble it(?: up)?\b/g, 'DOUBLE'],
  [/\b(build(?:ing)?|ramp|rise|crescendo)((?: (?:it|this|things|us))?(?: up)?(?: for \d+(?: bars)?)?) (?:in)?to (?:the |a )?(?=chorus|verse|bridge|outro|hook|drop)/g, '$1$2 then '],
  [/\b(?:gimme |give me |give us )?(?:a )?break on the 1\b/g, 'STOPTIME1'],
  [/\b(?:1 more time|(?:1 )?last time(?: a?round)?|last (?:1|round)|1 more round|once more)(?:(?: and)? then (?:we )?(?:end|out|stop|finish|done)(?: it)?| and (?:end|out|stop|finish|we're out|done)(?: it)?| to (?:end|finish))\b/g, 'ENDAFTER 4 bars'],
  [/\b(\d+) more times?(?:(?: and)? then| and) (?:end|out|stop|finish|done)(?: it)?\b/g, (_, n) => `ENDAFTER ${n * 4} bars`],
  [/\b(?:the )?last (?:time(?: a?round| through)?|1|round)\b(?! then)/g, 'ENDAFTER 4 bars'],
  [/\bhit (?:it on )?(?:the 1|1)(?: and|,)? (?:then )?(?:stop|nothing|silence|leave it|get out)\b/g, 'STOPTIME'],
  [/\b(?:stop time|stoptime|stops on the 1|stop on the 1|big stop|stabs? on the 1)\b/g, 'STOPTIME'],
  [/\b(?:gimme|give me|take|gives? us|do|have) (?:a|1) break\b(?! (?:guys|dude))/g, 'STOPTIME 1 bar'],
  [/\b(?:i )?(?:can't|cannot|cant|can barely|can hardly) hear (?:the |any )?/g, 'more '],
  [/\bneo soul\b/g, 'neosoul'], [/\blo fi\b/g, 'lofi'], [/\br ?(?:&|n|and) ?b\b/g, 'rnb'], [/\bhi hats?\b/g, 'hats'], [/\b(bass|guitar|keys|drum|drums|piano|keyboard|gtr) player\b/g, '$1'], [/\bbass line\b/g, 'bass'], [/\bdrum kit\b/g, 'drums'],
  [/\b(?:right now|immediately|straight away|this second)\b/g, 'ATNOW'],
  [/\b(?:nothing but)\b/g, 'only'], [/\bby (?:itself|himself|herself|themselves)\b|\balone\b/g, 'only'],
  [/\bget rid of\b|\bditch\b|\blose\b|\bkill\b|\bdump\b|\bremove\b|\bmute\b|\bwithout\b|\bminus\b/g, 'NO'],
  [/\bnot any more\b|\benough (?:with |of )?(?:the |that )?(?=\w)|\bquit\b|\bstop (?=(?:the |with the |playing |doing )?\w)(?!stop\b|on\b|for\b|now\b|right\b|there\b|here\b|in\b|after\b|at\b|please\b|it\b|ATNOW)/g, 'NO '],
];
function tidy(raw) {
  let t = ` ${raw} `.replace(/[’‘`]/g, "'").replace(/([A-Za-z])[-–—]([A-Za-z])/g, '$1 $2').replace(/\s[-–—]+\s/g, ' , ');
  t = t.replace(/[A-Z]/g, (c) => c.toLowerCase());   // (the ‹n› marks and the words below carry the capitals from here)
  t = t.replace(/\bbak\b/g, 'back').replace(/\bhaf\b/g, 'half').replace(/\bwanna\b/g, 'want to').replace(/\bhalf ?time\b/g, 'half time').replace(/\bdouble ?time\b/g, 'double time').replace(/\bu\b/g, 'you').replace(/\bbars?\/min\b/g, 'bpm');
  t = t.replace(/[a-z']+/g, (w) => (NUM[w] ? String(NUM[w]) : w)).replace(/\b(4|2|8|1|3|6)s\b/g, '$1s').replace(/\b(\d+)(?:'s| s)\b/g, '$1s').replace(/\b(?:a )?couple(?: of)? (bars|beats)\b/g, '2 $1').replace(/\ba bar\b/g, '1 bar').replace(/\bmeasures?\b/g, 'bars');
  t = t.trim().replace(/[a-z']+/g, (w) => fixWord(w)).replace(/\bfours\b/g, '4s').replace(/\beights\b/g, '8s').replace(/\btwos\b/g, '2s').replace(/\bones\b/g, '1s').replace(/\bsixteens\b/g, '16s').replace(/\bhalf time\b/g, 'HALF').replace(/\bdouble time\b/g, 'DOUBLE').replace(/\bhalf feel\b/g, 'HALF');
  t = t.replace(/\bnever ?mind\b/g, 'NOT').replace(new RegExp(`\\b(?:don't|dont|do not) play (?=(?:the |any )?${PART_RE}(?: at all| please)?$)`, 'g'), 'NO ').replace(/\b(?:don't|dont|do not|never|won't|shouldn't|shouldnt|let's not|lets not|rather not|no need to|not going to|not gonna|didn't say|doesn't need|don't want you to)\b/g, 'NOT').replace(/\bno (?=NOT)/g, ' ').replace(/\bNOT (?:want|need) (?:any |the )?/g, 'NO ');
  t = t.replace(/\bno (?=[a-z'])(?!way\b|problem\b|worries\b|wait\b)/g, 'NO ').replace(/\bNO more\b/g, 'NO');
  t = t.replace(/\b(?:not|isn't|isnt|aren't|NOT) (?:loud|big) enough\b/g, 'more loud').replace(/\bnot fast enough\b/g, 'more fast').replace(/\b(?:not (?:so|too|that|as|quite so)|way too|a bit too|too(?= (?:\w+)))\b/g, 'LESS').replace(/\bnot play\b/g, 'NO').replace(/\bnot (?!the\b)|\bnot\b/g, 'NOT ');
  t = t.replace(/\bNOT\b([^,.;]*?)\bso (?=loud|busy|fast|quiet|soft|slow|much|hard|many)/g, '$1 LESS ').replace(/\bNOT\b([^,.;]*?)\bLESS\b/g, '$1 LESS');
  for (const [re, to] of IDIOMS) t = t.replace(re, to);
  // "less drums more bass", "no keys no guitar": two asks with nothing between them; "bass solo, 4 bars": one with a comma in it
  t = t.replace(new RegExp(`\\b(${PART_RE}) (?=(?:more|less|LESS|NO) )`, 'g'), '$1 , ').replace(/\s*,\s*(?=(?:for )?\d+ bars?\s*(?:$|[,.]))/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------------------------------------ one clause */
const own = (t) => [...new Set((t.match(new RegExp(`\\b${PART_RE}\\b`, 'g')) || []).map((w) => PART_OF.get(w)))];
const meant = (t) => t.replace(/‹\d+›/g, ' ').replace(/[^A-Za-z0-9#' ]+/g, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w) && !PART_OF.has(w));
const size = (t) => (/\b(?:a (?:touch|bit|little|hair|tad)|bit|little|slightly|touch|hair|tad|notch|smidge)\b/.test(t) ? 0.5 : /\b(?:way|much|a lot|lots|really|heaps|loads|tons|right down|all the way|hard)\b/.test(t) ? 1.6 : 1);

// -> { ds: [directions without at], kept (understood, nothing to change), left: [words not understood], bars, wait }
function clause(text, cx, given = []) {
  let t = ` ${text} `; const ds = [], st = cx.state, amt = size(t), said = own(t), parts = said.length ? said : given; let kept = false, bars = null, wait = null, now = false, src = t;
  const add = (...x) => { ds.push(...x.filter(Boolean)); };
  // eat(re, fn): fn(match, pol) where pol is 'not' (don't ...), 'no' (stop, no more ...), 'less' or ''
  const eat = (re, fn) => {
    const m = re.exec(t); if (!m) return false;
    const before = t.slice(0, m.index), pol = /\bNOT\b/.test(before) || /^\s*NOT\b/.test(m[0]) ? 'not' : /\bNO\b/.test(before) || /^\s*NO\b/.test(m[0]) ? 'no' : /\b(?:LESS|less)\b/.test(before + m[0]) ? 'less' : '';
    const was = t; src = t; t = `${before} ${t.slice(m.index + m[0].length)}`;   // (cut first: a rule may tidy what is left)
    const r = fn(m, pol); if (r === false) { t = was; return false; }
    if (pol === 'not' && r == null) kept = true; else if (Array.isArray(r)) { if (r.length) add(...r); else kept = true; } else if (r) add(r); else kept = true;
    return true;
  };
  const each = (ps, f) => ps.map((p) => ({ do: 'part', part: p, ...f }));

  // how long, and when
  if (/\bATNOW\b/.test(t)) { now = true; t = t.replace(/\bATNOW\b/g, ' '); }
  let m = /\b(?:in|after|wait(?: for)?) (?:the next |another )?(\d+) (?:more )?(bars?|beats?)\b(?: time)?|\b(\d+) (bars?|beats?) from now\b/.exec(t);
  if (m) { wait = +(m[1] || m[3]) * (/^bar/.test(m[2] || m[4]) ? cx.bpb : 1); t = t.replace(m[0], ' '); }
  m = /\b(?:for )?(?:about |the next |another )?(\d+) (?:more )?(bars?|beats?)\b|\bfor (?:about |the next |another )?(\d+)\b/.exec(t);
  if (m) { bars = +(m[1] || m[3]) / (/^beat/.test(m[2] || '') ? cx.bpb : 1); t = t.replace(m[0], ' '); }

  // chords, keys and numbers the page took out first
  for (let k; (k = /‹(\d+)›/.exec(t));) { const d = cx.marks[+k[1]]; if (/\bNOT\b|\bNO\b/.test(t.slice(0, k.index))) kept = true; else add(...[d].flat()); t = t.replace(k[0], ' ').replace(/\b(?:chords?|changes|progression|round|loop|vamp|sit|jam|stick|modulate|transpose|key|shift)\b/g, ' '); }

  // endings
  const by = (n) => (n == null && wait != null ? wait / cx.bpb : n);
  eat(/\bENDAFTER\b/, (_, p) => (p === 'not' ? null : [{ do: 'ending', bars: bars ?? 4 }]));
  if (/\b(?:big|huge)\b/.test(t)) eat(/\b(?:big|huge) (?:finish|ending|end)\b/, (_, p) => (p ? null : [{ do: 'ending', ...(by(bars) ? { bars: by(bars) } : {}) }, { do: 'dynamics', to: 0.95 }]));
  eat(/\bcut (?:it|the band|everything)(?: off)?\b(?! (?:down|to|back|in))|^\s*cut\s*$/, (_, p) => (p ? null : (now = bars == null && wait == null, [{ do: 'ending', bars: by(bars) || 1 }])));
  eat(/\b(?:stop(?: stop)+|stop(?: (?:there|here|it|now|please|everything|right there|the band|playing))?)\b(?! time)/, (x, p) => {
    if (p) return p === 'not' ? null : false; if (parts.length) return each(parts, { on: false });
    if (bars != null && !/\bend/.test(t)) return [{ do: 'break', bars }];
    if (by(bars)) return [{ do: 'ending', bars: by(bars) }]; now = true; return [{ do: 'ending', bars: 1 }];
  });
  eat(/\b(?:wrap (?:it |this |things )?up|(?:the |an )?ending|(?:let's |lets )?(?:finish|end)(?: (?:it|this|up|here|there|on the 1))?|bring (?:it|us) home|we're done|that's enough|thats enough|call it|(?:and )?out *$)(?= |$)/, (x, p) => {
    if (/^(?:and )?out$/.test(x[0].trim()) && (parts.length || !cx.after)) return false;
    if (p === 'not' || p === 'no') return st?.ending ? [{ do: 'full' }] : null;
    const n = by(bars) ?? /\bin (\d+)\b/.exec(t)?.[1]; if (n) t = t.replace(/\bin \d+\b/, ' '); if (wait != null) wait = null; return [{ do: 'ending', ...(n ? { bars: +n } : {}) }];
  });
  if (ds.some((d) => d.do === 'ending')) wait = null;

  // stop time
  eat(/\bSTOPTIME1?\b|\bbreaks?\b(?! (?:it )?down)/, (x, p) => { if (p) return null; if (parts.length && !/STOPTIME/.test(x[0])) return each(parts, { on: false }); const n = bars ?? +(/\b(\d+)\b/.exec(t)?.[1] || (/STOPTIME\b/.test(x[0]) ? 4 : 1)); return [{ do: 'break', bars: n }]; });

  // following
  eat(/\b(?:follow(?: (?:me|my (?:chords|lead|changes)|along|the guitar))?|listen to me|go with me|watch me|forget (?:the |those |that )?(?:chords|changes|progression|round))\b/, (_, p) => (p ? null : [{ do: 'follow' }]));

  // solos and trading
  eat(/\b(?:trad(?:e|ing)|swap(?:ping)?)(?: (?:some|me|with me))?(?: (\d+)s?)?(?: (?:bars?|with (?:me|you|us)))*\b/, (x, p) => (p === 'no' ? [{ do: 'full' }] : p ? null : [{ do: 'trade', bars: +(x[1] || bars || 4) }]));
  const solo = (who) => ({ do: 'solo', part: who, bars: bars ?? SOLO_BARS[who === 'you' ? 'you' : 'part'] });
  eat(/\b(?:i'm|im|i am|i'll|ill|i will|let me|i want to|i'd like to|i)\b(?: \w+){0,2}? (?:solo(?:ing)?|take (?:a |this |the )?(?:solo|1|lead)|lead|take it)\b|\bmy (?:turn|solo)\b|\bsolo (?:for|from) me\b|\bmy lead\b/, (_, p) => (p ? null : [solo('you')]));
  if (!parts.length) eat(/\b(?:gonna|going to|want to|time to|let's) (?:take (?:a |this )?)?solo\b/, (_, p) => (p ? null : [solo('you')]));
  if (parts.length) eat(/\b(?:take (?:it away|it|a solo|the lead|1|over)|solo(?:ing|s)?|your turn|steps? (?:up|out)|go (?:for it|off)|lead)\b|\btakes?(?= *$| *\d)/, (_, p) => (p === 'not' || p === 'no' ? (st?.players ? null : []) : /\btake\b/.test(_[0]) && /\b(?:out|down|up|off|back)\b/.test(src.slice(_.index + _[0].length)) ? false : (bars ??= +(/^\s*(\d+)\b/.exec(src.slice(_.index + _[0].length))?.[1] || 0) || null, t = `${src.slice(0, _.index)} ${src.slice(_.index + _[0].length).replace(/^\s*\d+/, '')}`, [solo(parts[0])])));
  eat(/\bsolos?(?:ing)?\b/, (_, p) => (p === 'not' || p === 'no' ? [] : false));

  // feel
  const feel = (f) => (_, p) => (p === 'no' ? [{ do: 'feel', feel: 'normal' }] : p === 'not' ? (st?.feel === f && f !== 'normal' ? [{ do: 'feel', feel: 'normal' }] : null) : [{ do: 'feel', feel: f }]);
  eat(/\bHALF\b(?: feel)?/, feel('half')); eat(/\bDOUBLE\b(?: feel)?/, feel('double')); eat(/\b(?:(?:back to )?(?:normal|regular|straight|full|original) (?:time|feel)|(?:back )?to normal|normal)\b/, feel('normal'));

  // the pocket, before "back" and "push" mean anything else
  const pocket = (ms) => (_, p) => (p === 'not' || p === 'no' ? null : [{ do: 'pocket', ms: Math.round((p === 'less' ? -ms : ms) * (amt === 0.5 ? 0.7 : amt === 1.6 ? 1.5 : 1)) }]);
  eat(/\b(?:NOT?|you're|youre|we're|LESS)? ?(?:rush(?:ing|ed)?)\b/, (_, p) => (p === 'less' || p || /you|we/.test(_[0]) ? [{ do: 'pocket', ms: 8 }] : [{ do: 'pocket', ms: -12 }]));
  eat(/\b(?:NOT?|you're|youre|we're) ?drag(?:ging)?\b/, () => [{ do: 'pocket', ms: -8 }]);
  eat(/\b(?:lay(?:ing|ed)?|laid|lean|sit|sitting|hang|pull) (?:it |that |the \w+ )?(?:way |a (?:bit|little|touch) )?back(?: (?:on|off) (?:it|the beat))?\b|\b(?:sit )?behind(?: the beat)?\b|\blater\b|\brelax (?:it|the (?:groove|beat|feel|time))|\bdrag\b/, pocket(14));
  eat(/\b(?:on top|ahead|in front)(?: of the beat| of it)?\b|\bpush (?:it|the beat|the groove)?\b(?! (?:up|down|back|in|out))|\blean (?:in|forward)(?: on it)?\b/, pocket(-12));
  eat(/\b(?:dead |right |bang )?on the (?:beat|grid)\b|\btight(?:er|en)?(?: (?:it )?up)?\b/, (_, p) => (p ? null : [{ do: 'pocket', ms: 0 }]));

  // swing
  eat(/\b(?:straighten (?:it|that|things)?(?: out)?|(?:play )?(?:it )?straight(?: (?:eighths|8s|it))?)\b/, (_, p) => (p ? null : [{ do: 'swing', amount: 0 }]));
  eat(/\b(?:(?:heavy|hard|light) )?(?:swing(?:ing|y)?|swung|shuffl(?:e|ed|y|ing))(?: it)?(?: harder| hard)?\b/, (_, p) => [{ do: 'swing', amount: p === 'not' || p === 'no' ? 0 : p === 'less' ? 0.25 : amt === 1.6 || /\bmore\b/.test(t) ? 0.8 : amt === 0.5 ? 0.4 : 0.6 }]);

  // a number, a tempo
  const tempo = (o) => (_, p) => (p === 'not' || p === 'no' ? null : o(_, p));
  eat(/\b(up|down|add|plus|minus)(?: by)? (\d{1,2}) ?bpm\b/, tempo((x) => [{ do: 'tempo', by: (/up|add|plus/.test(x[1]) ? 1 : -1) * +x[2] }]));
  eat(/\b(?:(?:tempo|speed)(?: to| at| of)? |(?:take|kick|bring|play|do|set|move|put)? ?(?:it |this )?(?:up |down )?(?:at |to )?)?(\d{2,3}) ?bpm\b|\b(?:tempo|speed)(?: to| at| of| up to| down to)? (\d{2,3})\b|\b(?:(?:take|kick|bring|bump|push|get|speed|slow|turn|move|put|drop) (?:it|this|things|the (?:tempo|speed))? ?(?:up |down |back )*)?(?:at|to) (\d{2,3})\b/, tempo((x) => { const n = +(x[1] || x[2] || x[3]); return n >= 40 && n <= 260 ? [{ do: 'tempo', bpm: n }] : false; }));
  const pace = (k) => ({ do: 'tempo', by: k * (amt === 0.5 ? 4 : amt === 1.6 ? 14 : 8) });
  eat(/\b(?:speed(?:ing)?(?: (?:it|things))? up|pick (?:it|the pace|the tempo) up|pick up the (?:pace|tempo)|quicken|(?:tempo|pace|speed) (?:up|higher))\b|\b(?:up|raise|bring|push|bump|kick) the (?:tempo|speed|pace)(?: up)?\b(?! down)/, tempo(() => [pace(1)]));
  eat(/\b(?:slow(?:ing)?(?: (?:it|things|this))? down|(?:drop|lower|bring|take|cut) the (?:tempo|speed|pace)(?: down)?|(?:tempo|pace|speed) (?:down|lower)|slow it)\b/, tempo(() => [pace(-1)]));
  eat(/\b(faster|quicker|slower|fast|quick|slow)\b/, tempo((x, p) => { const up = /^(?:fast|quick)/.test(x[1]) ? 1 : -1; return [pace(p === 'less' ? -up : up)]; }));

  // form
  eat(/\b(?:drums? )?(?:fill|roll)\b(?=.*\binto\b)/, () => []);
  eat(/\b(?:build(?:ing)?|grow|ramp|crescendo|rise)(?: (?:it|this|things|that))?(?: up)?(?: (?:slowly|to something))?\b/, (_, p) => (p ? null : [{ do: 'build', bars: bars ?? 4 }]));
  const sec = (_, p) => { const w = _[1]; const name = { a: 'verse', b: 'bridge', chorus: 'chorus', hook: 'chorus', verse: 'verse', bridge: 'bridge', 'middle 8': 'bridge', intro: 'intro', outro: 'outro' }[w]; t = t.replace(/\b(?:lifts?|soars?|explode|pop|big|huge|here comes|comes|hit|switch|jump|straight|hear|big|first|final|last|double)\b/g, ' '); return p === 'not' || p === 'no' ? null : [{ do: 'section', name }]; };
  eat(/\b(?:the )?(chorus|hook|verse|bridge|middle 8|intro|outro)(?: section)?\b/, sec) || eat(/\bthe (a|b) section\b/, sec);

  // who plays. "just bass and drums", "keys only": the clause holds nothing else to do
  const hush = t.replace(new RegExp(`\\b${PART_RE}\\b`, 'g'), ' ');
  if (/\b(?:just|only)\b/.test(t) && (said.length || /\b(?:me|myself|my)\b/.test(t)) && !meant(hush).length && !/\b(?:NOT|NO|more|less|LESS|up|down|out|back|bit|little)\b/.test(t)) { add(...BAND.map((p) => ({ do: 'part', part: p, on: said.includes(p) })).sort((a, b) => b.on - a.on)); t = hush.replace(/\b(?:just|only|myself)\b/g, ' '); }
  if (parts.length) {
    const off = (_, p) => (p === 'not' ? null : each(parts, { on: false })), on = (_, p) => (p === 'not' ? null : p === 'no' ? each(parts, { on: false }) : each(parts, { on: true }));
    const loudness = /\b(?:loud|quiet|soft|busy|much|hard)\b/.test(t);
    if (!loudness) eat(new RegExp(`\\bNO\\b(?: (?:the|any|playing|play|that|with))*(?= ${PART_RE})`), (_, p) => (p === 'not' ? null : each(parts, { on: false })));
    if (!ds.some((d) => d.part)) eat(new RegExp(`\\b(?:drop(?:s|ping)? out|(?:lays?|sits?|step|goes|go|come|comes|take|bow)(?: (?:the|this) ?(?:1|${PART_RE})?)* out|sit (?:this 1 )?out|(?:take|bring|pull|leave|cut) (?:the |out )?(?:the )?(?:${PART_RE} ?(?:and )?(?:the )?)+(?: out| off)?(?= *$)|out|off|rest|tacet|shush|shut up|drop|silent)\\b`), (x, p) => (/^(?:bring|take)\b/.test(x[0]) && !/\b(?:out|off)\b/.test(x[0]) ? false : off(x, p)));
    if (!ds.some((d) => d.part)) eat(new RegExp(`\\b(?:(?:come|comes|coming|jump|get|kick|bring|let|put)(?: (?:the|${PART_RE}|and))* (?:back in|in|back)|back in|back|add|join(?: in)?|bring in|enter|hear the ${PART_RE} again|in)\\b(?! (?:the pocket))`), on);
  } else {
    // "no keys for 4, then bring it back": it is what went out in the step before
    if (cx.gone?.length) eat(/\b(?:bring (?:it|them|her|him)|come|comes|and)? ?back(?: in)?\b(?! (?:to|off))|^ *in *$/, (_, p) => (p ? null : cx.gone.length > 2 ? [{ do: 'full' }] : each(cx.gone, { on: true })));
    eat(/\b(?:drop(?:s|ping)?(?: (?:it|everything|out|down|away))*|strip (?:it|everything|that)?(?: (?:right )?(?:back|down))?|break (?:it|everything) down|breakdown|(?:everyone|everybody|all|band)(?: \w+)? out|(?:lay|sit|get) out|(?:thin|empty) it out)\b/, (_, p) => (p === 'not' || p === 'no' ? null : [{ do: 'drop' }]));
    eat(/\b(?:slam|smash|crash)(?: (?:it|us))?(?: (?:right )?(?:back )?in)?\b/, (_, p) => (p ? null : [{ do: 'full' }, { do: 'dynamics', to: 0.85 }]));
    eat(/\b(?:(?:everyone|everybody|all|band|all of you|come|comes|come on|full band|kick|bring (?:everyone|everybody|them|the band))(?: \w+)? (?:back in|in|back)|back in|full (?:band|on)|the full band|hit (?:it|me)|all together|(?:everyone|everybody) plays?(?= *$)|full|come back(?: in)?)\b/, (_, p) => (p ? null : [{ do: 'full' }]));
    eat(/^ *back *$/, (_, p) => (p ? null : [{ do: 'full' }]));
  }

  // how busy
  const BU = 0.4 * (amt === 0.5 ? 0.6 : amt), LV = 0.4 * (amt === 0.5 ? 0.5 : amt), busy = (k) => each(parts.length ? parts : BAND, { busy: Math.round(k * BU * 100) / 100 });
  eat(/\b(?:(?:more|leave(?: me| us)?(?: (?:some|more|a bit of|a little))?|give me(?: (?:some|more))?|make|need|want)(?: some| more)? (?:space|room)|space it out|spac(?:e|ious)|breathe|let (?:it|me) breathe)\b/, (_, p) => (p ? null : busy(-1)));
  eat(/\b(?:walk(?:ing|s)?)\b(?: it| that)?/, (_, p) => (p ? null : [{ do: 'part', part: 'bass', busy: 0.6 }]));
  eat(/\b(?:(?:fewer|less|LESS (?:many|much)) notes|(?:play(?:ing)?|do(?:ing)?) (?:less|LESS much|a (?:bit|little) less)|simpl(?:er|e|ify)|spars(?:e|er)|minimal|thin(?:ner)?)\b/, (_, p) => (p === 'not' || p === 'no' ? null : /simpl|spars|mini|thin/.test(_[0]) && p === 'less' ? busy(1) : busy(-1)));
  eat(/\b(?:more notes|(?:play|do) (?:a (?:bit|little) )?more|open (?:it |things )?up)\b/, (_, p) => (p ? null : !parts.length && /open/.test(_[0]) ? [{ do: 'dynamics', by: 0.25 }] : busy(1)));
  eat(/\b(?:busier|busy|fills?)\b/, (_, p) => (p === 'not' || p === 'no' ? (p === 'no' ? busy(-1) : null) : p === 'less' ? busy(-1) : busy(1)));

  // how loud: the named part's level, or the whole band's
  const r2 = (x) => Math.round(x * 100) / 100, loud = (k, w = '') => (parts.length ? each(parts, { level: r2(Math.max(-1, Math.min(1, k * LV))) }) : /whisper|silent|way down/.test(w) ? [{ do: 'dynamics', to: 0.12 }] : [{ do: 'dynamics', by: r2(Math.max(-1, Math.min(1, k * 0.25 * (amt === 0.5 ? 0.5 : amt)))) }]);
  const L = (k) => (x, p) => (p === 'not' || p === 'no' ? null : loud(p === 'less' ? -k : k, x[0]));
  eat(/\b(?:(?:ease|back|lay) (?:up|off)|chill(?: out)?|calm(?: (?:it )?down)?|settle(?: (?:it )?down)?|mellow(?: out)?|relax|simmer(?: down)?|cool it)\b/, (_, p) => (p ? null : parts.length ? each(parts, { level: r2(-LV) }).flatMap((d) => [d, { ...d, level: undefined, busy: r2(-BU) }]) : loud(-1)));
  eat(/\bmore (?:quiet|soft|gentle)\b|\b(?:LESS|less) (?:loud|energy|intense|intensity|hard|much|heavy)\b/, (_, p) => (p === 'not' ? null : loud(-1)));
  eat(/\b(?:way down|whisper(?: quiet)?|quieter|quiet(?:ly)?(?: down)?|soft(?:er|ly)?|light(?:er|ly|en up)?|gentl(?:e|er|y)|(?:keep|bring|take|turn|pull|drop|get) (?:it|that|this|us|everything|the band|(?:the )?(?:volume|energy|level))? ?(?:right |way )?down|hush)\b/, L(-1));
  eat(/\b(?:(?:more|raise the|lift the) (?:energy|intensity|power|volume|loud)|loud(?:er|ly)?|harder|hard|heavier|bigger|crank (?:it|that)?(?: up)?|dig in|rock out|(?:bring|take|turn|lift|kick|push|get) (?:it|that|this|us|everything|the band)? ?(?:right |way )?up|lift(?: it)?|energy|intense|full blast)\b/, L(1));
  if (parts.length && !ds.some((d) => d.do === 'part')) {
    eat(/\b(?:more|up)\b/, (_, p) => (p === 'not' ? null : loud(1))) || eat(/\b(?:less|LESS|down)\b/, (_, p) => (p === 'not' ? null : loud(-1)));
  } else if (!parts.length && !ds.length && !kept) eat(/^ *(?:(?:a|little|bit|way|right|notch|it|go) )*(up|down|more|less) *$/, (x, p) => (p === 'not' || p === 'no' ? null : loud(/up|more/.test(x[1]) ? 1 : -1)));

  // style: last, so "the bass" and "rock out" are already gone
  const sr = new RegExp(`\\b(${Object.keys(STYLE_OF).join('|')})(?: (?:it|this|that)(?: up)?| out| on)?\\b`);
  eat(sr, (x, p) => (p === 'less' ? false : p === 'not' || p === 'no' ? null : [{ do: 'style', style: STYLE_OF[x[1]] }]));

  // understood, nothing to do
  if (/\b(?:NOT|NO|keep|same)\b/.test(t) && /\b(?:change|touch|move)\b/.test(t) && /\bNOT\b/.test(t)) { kept = true; t = ' '; }
  if (CARRY_ON.test(t)) kept = true; CARRY_ON.lastIndex = 0; t = t.replace(CARRY_ON, ' ');
  if (/\bkeep\b/.test(t) && parts.length) { kept = true; t = t.replace(/\bkeep\b/, ' '); }
  if (CHATTER.test(t)) kept = true; CHATTER.lastIndex = 0; t = t.replace(CHATTER, ' ');
  let left = meant(t.replace(/\b(?:LESS|less|notch|wait|1)\b/g, ' ')).filter((w) => !/^(?:NOT|NO)$/.test(w)); const got = ds.length || kept;
  if (!got && !left.length && /\bNOT\b/.test(text)) kept = true; else if (!got && !left.length && meant(` ${text} `).length + own(text).length) left = [text.trim()];
  return { ds, kept, left, bars, wait, now, parts: said, idle: !got && !left.length };
}

// "turn the keys down and the bass up" is two things; "less keys and guitar" is one. Cut at an "and" when both sides stand alone
function clauses(text, cx, given) {
  const whole = clause(text, cx, given), at = [...text.matchAll(/\band\b/g)].map((m) => m.index);
  for (const i of at) {
    const a = text.slice(0, i), neg = /\b(NOT)\b/.exec(a)?.[1], b = (neg ? `${neg} ` : '') + text.slice(i + 3), x = clause(a, cx, given), y = clauses(b, cx, given), ok = (r) => r.ds.length || r.kept;
    if (ok(x) && y.some(ok) && x.left.length + y.reduce((n, r) => n + r.left.length, 0) <= whole.left.length) return [x, ...y];
    // one side is clear and the other isn't: keep the clear one and say which words were lost
    if (ok(x) !== y.some(ok) && whole.left.length && (ok(x) ? x : y[0]).left.length === 0 && meant(b).length && meant(a).length) return ok(x) ? [x, { ds: [], left: [b.trim()], text: b.trim(), parts: [] }] : [{ ds: [], left: [a.trim()], text: a.trim(), parts: [] }, ...y];
  }
  return [whole];
}

/* ------------------------------------------------------------------------------------------------ the line back */
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), nbars = (n) => (n === 1 ? '1 bar' : `${n} bars`);
const STYLE_NAME = { neosoul: 'neo-soul', lofi: 'lo-fi' };
const more = (n) => (Math.abs(n) <= 0.25 ? ' a touch' : ''), keyName = (k) => `${k.root} ${String(k.scale).replace(/([A-Z])/g, ' $1').toLowerCase()}`;
function sayAll(ds) {
  const out = [], ps = ds.filter((d) => d.do === 'part'), group = (f, words) => { const by = new Map(); for (const d of ps) { const w = f(d); if (w) by.set(w, [...(by.get(w) || []), d.part]); } for (const [w, p] of by) out.push(words(p, w)); };
  const on = ps.filter((d) => d.on === true).map((d) => d.part), off = ps.filter((d) => d.on === false).map((d) => d.part);
  if (on.length + off.length === 4) out.push(on.length ? `just ${list(on)}` : 'just you'); else { if (off.length) out.push(`${list(off)} out`); if (on.length) out.push(`${list(on)} in`); }
  const both = ps.filter((d) => d.level < 0 && ps.some((x) => x.part === d.part && x.busy < 0)).map((d) => d.part); if (both.length) { out.push(`${list(both)} easing off`); for (let i = ps.length - 1; i >= 0; i--) if (both.includes(ps[i].part) && !('on' in ps[i])) ps.splice(i, 1); }
  group((d) => (d.level ? `${d.level > 0 ? 'up' : 'down'}${more(d.level)}` : ''), (p, w) => `${list(p)} ${w}`);
  group((d) => (d.busy ? (d.busy > 0 ? 'busier' : 'simpler') : ''), (p, w) => (p.length === 4 ? (w === 'simpler' ? 'everyone leaves more room' : 'everyone plays more') : `${list(p)} ${w}`));
  for (const d of ds) switch (d.do) {
    case 'feel': out.push({ half: 'half time', double: 'double time', normal: 'normal time' }[d.feel]); break;
    case 'dynamics': out.push(d.to != null ? (d.to > 0.6 ? 'loud' : d.to < 0.25 ? 'down to a whisper' : 'quiet') : `${d.by > 0 ? 'louder' : 'quieter'}${Math.abs(d.by) < 0.2 ? ' by a touch' : ''}`); break;
    case 'section': out.push(`${/^[aio]/.test(d.name) ? 'an' : 'the'} ${d.name}`); break;
    case 'build': out.push(`building for ${nbars(d.bars)}`); break;
    case 'drop': out.push('down to almost nothing'); break;
    case 'full': out.push('everyone in'); break;
    case 'break': out.push(`a hit on the 1 and ${nbars(d.bars)} of nothing but you`); break;
    case 'solo': out.push(d.part === 'you' ? `room for your solo, ${nbars(d.bars)},` : `${d.part} solo for ${nbars(d.bars)}`); break;
    case 'trade': out.push(`trading ${{ 1: 'ones', 2: 'twos', 4: 'fours', 8: 'eights' }[d.bars] || nbars(d.bars)}`); break;
    case 'swing': out.push(d.amount === 0 ? 'straight' : d.amount < 0.45 ? 'a little swing' : d.amount > 0.7 ? 'a hard swing' : 'swinging'); break;
    case 'pocket': out.push(d.ms > 0 ? 'sitting further back' : d.ms < 0 ? 'leaning forward' : 'right on the beat'); break;
    case 'style': out.push(STYLE_NAME[d.style] || d.style); break;
    case 'key': out.push(keyName(d.key)); break;
    case 'tempo': out.push(d.bpm ? `${d.bpm} BPM` : `${Math.abs(d.by)} BPM ${d.by > 0 ? 'faster' : 'slower'}`); break;
    case 'chords': out.push(`${d.text.split(' ').length > 8 ? `${d.text.split(' ').slice(0, 4).join(' ')} …` : d.text} on repeat`); break;
    case 'follow': out.push('following you'); break;
    case 'ending': out.push(d.bars ? `${nbars(d.bars)} to the last hit` : 'taking it to an ending'); break;
    default: break;
  }
  return list(out);
}
export function describe(directions, bpb = 4) {
  if (!directions.length) return '';
  const at = [...new Set(directions.map((d) => d.at ?? 'bar'))], steps = at.map((a) => [a, sayAll(directions.filter((d) => (d.at ?? 'bar') === a))]).filter(([, s]) => s);
  if (!steps.length) return '';
  const end = directions.find((d) => d.do === 'ending');
  if (end && directions.every((d) => d.do === 'ending' || d.do === 'dynamics')) { const big = directions.length > 1 ? 'A big one: ' : ''; if (end.at === 'now') return 'Stopping: one more bar, then the last hit.'; return cap(`${big}${end.bars ? `${nbars(end.bars)} from the next bar line, then the last hit.` : 'taking it to an ending from the next bar.'}`); }
  const first = steps[0][0], when = first === 'now' ? 'now' : 'from the next bar';
  return `${cap(steps[0][1])} ${when}${steps.slice(1).map(([a, s], i) => { const g = Number.isFinite(a) && Number.isFinite(steps[i][0]) ? (a - steps[i][0]) / bpb : null; return `, then ${s}${g ? ` ${Number.isInteger(g) ? nbars(g) : `${g * bpb} beats`} later` : ''}`; }).join('')}.`;
}

/* ------------------------------------------------------------------------------------------------ all of it */
// The beat now, whether state counts beats through the bar or from bar 1
export function beatNow(state, bpb = 4) { const b = state?.beat, n = state?.bar; if (!Number.isFinite(b)) return null; return Number.isFinite(n) && b < n * bpb - 1e-6 ? n * bpb + b : b; }
export const nextBar = (beat, bpb = 4, lead = 0.5) => Math.ceil((beat + lead) / bpb - 1e-9) * bpb;

const INVERSE = (d, st) => (d.do === 'part' && 'on' in d ? { do: 'part', part: d.part, on: !d.on } : d.do === 'drop' ? { do: 'full' } : d.do === 'feel' && d.feel !== 'normal' ? { do: 'feel', feel: 'normal' } : d.do === 'dynamics' && d.by ? { do: 'dynamics', by: -d.by } : d.do === 'part' && d.level ? { ...d, level: -d.level } : d.do === 'part' && d.busy ? { ...d, busy: -d.busy } : d.do === 'tempo' && d.by ? { do: 'tempo', by: -d.by } : d.do === 'style' && st?.style ? { do: 'style', style: st.style } : null);

export function parseWords(text, { state = null } = {}) {
  const raw = String(text ?? '').slice(0, 600).trim();
  if (!raw) return { directions: [], reply: '', unsure: null };
  const bpb = Array.isArray(state?.meter) ? state.meter[0] * 4 / state.meter[1] : 4, now = beatNow(state, bpb), S = now == null ? null : nextBar(now, bpb), marks = [], cx = { state, bpb, marks, gone: null, after: false };
  const mark = (d) => { marks.push(d); return ` ‹${marks.length - 1}› `; }, cur = state?.key && Number.isFinite(parsePc(state.key.root)) ? state.key : null, lost = [];

  // keys, then chords, then numbers, on the text as typed: after this, every letter is a word
  let said = null;   // the key asked for in this line: numerals are read in it
  let s = raw.replace(/([A-Ga-g]) (sharp|flat)\b/g, (_, n, a) => n + (a === 'sharp' ? '#' : 'b')), blues12 = /\b(?:12|twelve)[ -]bar(?: blues)?\b/i.test(s), nums = /(?:^|[^\d])(?:[1-7][\s,-]+){2,}[1-7](?!\d)|\b(?:(?:one|two|three|four|five|six|seven)[\s,-]+){2,}(?:one|two|three|four|five|six|seven)\b/i.test(s);
  s = s.replace(/\b((?:in|to|key(?: of)?|try|into)(?: the key of)?) ([A-Ga-g][#b♯♭]?)(?: ?(minor|major|min|maj|m|dorian|mixolydian|phrygian|lydian|blues))?(?![\w#♯♭'])(?=(.?)(.*))/gi, (all, pre, n, q, nx, rest) => {
    // "in a minute", "to a verse": a small a is a word unless something says it is a note
    if (/^a$/.test(n) && !q && /[a-z]/i.test(nx + rest.trim()[0] || '')) return all;
    if (/^try$/i.test(pre) && /^a$/.test(n) && !q) return all;
    // "C to G", "Am to F": a chord on the other side makes it a change of chord, not of key
    const before = s.slice(0, s.indexOf(all)).trim().split(/\s+/).pop(); if (/^to$/i.test(pre) && isChord(before || '') && before !== 'A') return all;
    if (!q && isChord(rest.trim().split(/[\s,|]+/)[0] || '') || (q && /^m/i.test(q) && isChord(rest.trim().split(/[\s,|]+/)[0] || ''))) return all;   // "switch to Dm Bb F C": a round of chords
    const root = n[0].toUpperCase() + (n[1] || '').replace('♯', '#').replace('♭', 'b'), same = cur && parsePc(cur.root) === parsePc(root), scale = q ? SCALE_WORD[q.toLowerCase()] : blues12 ? 'blues' : nums ? (same ? cur.scale : 'major') : cur?.scale || 'major';
    if (!SCALES[scale]) return all;
    if (/\b(?:don't|dont|do not|not|never)\b[^,.;]*$/i.test(s.slice(0, s.indexOf(all)))) return ' keep it like that ';
    said = { root, scale }; return mark({ do: 'key', key: said });
  });
  s = takeChords(s, marks);
  const inKey = said || cur || null, STEP = { half: 1, semitone: 1, whole: 2, step: 2, tone: 2, third: 4, fourth: 5, fifth: 7 };
  s = s.replace(/\b(up|down)(?: (?:a|an|by a|by|one|1))? ?(half|whole|semitone|step|tone|fourth|fifth|(\d+) semitones?)(?: ?(?:step|tone))?\b/gi, (all, dir, w, n) => { const k = n ? +n : STEP[w.toLowerCase()]; if (!cur) { lost.push(`${all} (from which key?)`); return ' '; } return mark({ do: 'key', key: nameKey(parsePc(cur.root) + (dir.toLowerCase() === 'up' ? k : -k), cur.scale) }); });
  s = s.replace(/\b(?:(?:go|to|make it|in|in the|to the|into the)\s+)+(relative )?(minor|major)\b/gi, (all, rel, q) => { if (!cur) { lost.push(`${all.trim()} (from which key?)`); return ' '; } const m = q.toLowerCase(), was = isMinorKey(cur); return mark({ do: 'key', key: rel ? (was === (m === 'minor') ? { ...cur } : nameKey(parsePc(cur.root) + (was ? 3 : -3), m)) : { root: cur.root, scale: m } }); });
  if (blues12) s = s.replace(/\b(?:a )?(?:12|twelve)[ -]bar(?: blues)?\b/i, () => { const k = inKey || { root: 'A', scale: 'blues' }; return mark([{ do: 'style', style: 'blues' }, ...(inKey ? [] : [{ do: 'key', key: k }]), { do: 'chords', text: degrees(TWELVE, { root: k.root, scale: 'blues' }, 'blues') }]); });
  if (nums) s = s.replace(/\b(?:(?:[1-7]|one|two|three|four|five|six|seven)[\s,-]+){2,}(?:[1-7]|one|two|three|four|five|six|seven)\b/i, (all) => { const ns = all.trim().toLowerCase().split(/[\s,-]+/).map((x) => NUM[x] || +x); if (/^1 ?2 ?3( ?4)?$/.test(ns.join(' '))) return ' ok '; if (!inKey) { lost.push(`${all.trim()} (in which key?)`); return ' '; } return mark({ do: 'chords', text: degrees(ns, inKey, state?.style) }); });
  s = s.replace(/(?:^|(?<=\s))(?:(?:b?(?:VII|VI|IV|V|III|II|I)|vii|vi|iv|v|iii|ii|i)(?:7|maj7|°)?[\s,-]+){1,}(?:b?(?:VII|VI|IV|V|III|II|I)|vii|vi|iv|v|iii|ii|i)(?:7|maj7|°)?(?=\s|$)/g, (all) => { const w = all.trim().split(/[\s,-]+/); if (w.length < 2 || !inKey) return all; const c = w.map((x) => parseRoman(x, inKey)); return c.every(Boolean) ? mark({ do: 'chords', text: c.map((x) => x.name).join(' ') }) : all; });
  // the key comes before the chords it holds
  const line = tidy(s);

  // steps: each starts where the one before it ends
  const steps = line.split(/(?:[,.;]\s*)?\b(?:and )?(?:then|after that|afterwards)\b[, ]*|\s*->\s*/).map((x) => x.trim()).filter(Boolean), out = []; let off = 0, timed = steps.length > 1;
  steps.forEach((step, si) => {
    // a "just" or an "instead" after a don't starts over
    const cs = step.split(/[,.;!?]+|\bbut\b|\bexcept\b|(?<=\bNOT\b.*)\bjust\b/).map((x) => x.trim()).filter((x) => x && /[\w‹]/.test(x)); let len = 0, given = [];
    cx.after = si > 0;
    const rows = [];
    cs.forEach((c, ci) => {
      const names = own(c), bare = names.length && !meant(c.replace(new RegExp(`\\b${PART_RE}\\b`, 'g'), ' ')).length && !/\b(?:just|only|in|out|back|up|down|off|more|less|NO|NOT|LESS|take)\b/.test(c.replace(/^\s*(?:hey|ok|yo)\b/, ''));
      if (bare && cs.length > 1) { // "drummer, ease up" and "ease up, drums": a name on its own is who is being spoken to
        if (ci < cs.length - 1 && !own(cs[ci + 1]).length) { given = [...given, ...names]; return; }
        const prev = rows[rows.length - 1]; if (prev && !prev.parts.length && prev.text) { rows.pop(); const again = clauses(prev.text, cx, names); again.forEach((r) => { r.text = prev.text; }); rows.push(...again); return; }
      }
      const r = clauses(c, cx, given); r.forEach((x) => { x.text ??= c; }); rows.push(...r);
    });
    let hold = null;
    for (const r of rows) {
      if (r.left?.length) lost.push(r.ds.length || r.kept || !r.text ? r.left.join(' ') : r.text);
      const w = r.wait || 0; if (w) timed = true;
      for (const d of r.ds) { const { level, ...x } = d; out.push({ d: level === undefined ? x : d, off: off + w, now: r.now, step: si }); const n = d.do === 'build' || d.do === 'break' || d.do === 'solo' ? d.bars : d.do === 'section' ? SECTION_BARS : d.do === 'ending' ? d.bars || 0 : null; if (n != null) len = Math.max(len, w + n * bpb); }
      if (r.wait && !r.ds.length) len = Math.max(len, r.wait);
      if (r.bars != null && !r.ds.some((d) => ['build', 'break', 'solo', 'trade', 'ending', 'chords'].includes(d.do))) hold = { bars: r.bars, r, w };
    }
    if (hold) len = Math.max(hold.w + hold.bars * bpb, 0);
    const gone = rows.flatMap((r) => r.ds).filter((d) => d.do === 'part' && d.on === false).map((d) => d.part); if (gone.length) cx.gone = gone;
    // "drums out for 2 bars" with nothing after it: then back as it was
    if (hold && si === steps.length - 1) { const back = hold.r.ds.map((d) => INVERSE(d, state)).filter(Boolean); if (back.length) { timed = true; const strip = back.length === 4 && back.every((d) => d.do === 'part' && 'on' in d); for (const d of strip ? [{ do: 'full' }] : back) out.push({ d, off: off + len, step: si + 1 }); } else if (hold.r.ds.length) lost.push(`what comes after ${nbars(hold.bars)}`); }
    off += len || STEP_BARS * bpb;
  });

  const spread = timed && new Set(out.map((x) => x.off)).size + (out.some((x) => x.off > 0) ? 1 : 0) > 1; let directions;
  if (!spread) directions = out.map((x) => ({ ...x.d, at: x.now ? 'now' : 'bar' }));
  else if (S != null) directions = out.map((x) => ({ ...x.d, at: S + x.off }));
  else {
    // no count to hang the second step on: a drop and a return is a break of that length, else say only the first
    const first = out.filter((x) => x.off === 0), rest = out.filter((x) => x.off > 0);
    if (first.length === 1 && first[0].d.do === 'drop' && rest[0]?.d.do === 'full') directions = [{ do: 'break', bars: rest[0].off / bpb, at: 'bar' }];
    else { directions = first.map((x) => ({ ...x.d, at: 'bar' })); lost.push(`the rest (${sayAll(rest.map((x) => x.d))}): say it again when it's time`); }
  }
  // said twice, or taken back in the same breath: the last word on a thing is the one that counts
  const seen = new Set(), keyOf = (d) => `${d.at}:${d.do}:${d.part || ''}:${'on' in d ? 'on' : 'busy' in d ? 'busy' : 'level' in d ? 'level' : ''}`;
  directions = directions.reverse().filter((d) => { const k = keyOf(d); if (seen.has(k)) return false; seen.add(k); return true; }).reverse();
  directions.sort((a, b) => (Number.isFinite(a.at) && Number.isFinite(b.at) ? a.at - b.at : 0) || (a.do === 'key' ? -1 : 0) - (b.do === 'key' ? -1 : 0));
  const miss = lost.map((x) => unmark(x).trim()).filter(Boolean), unsure = miss.length ? miss.join('; ') : null;
  const did = describe(directions, bpb), reply = [did || (unsure ? '' : 'Carrying on as we are.'), unsure ? `Didn't get: ${unsure}.` : ''].filter(Boolean).join(' ');
  return { directions, reply, unsure };
}
// the words as they were, near enough to show back: the marks and capitals are ours
function unmark(x) { return String(x).replace(/‹\d+›/g, '').replace(/\bNOT\b/g, "don't").replace(/\bNO\b/g, 'no').replace(/\bLESS\b/g, 'less').replace(/\bHALF\b/g, 'half time').replace(/\bDOUBLE\b/g, 'double time').replace(/\bSTOPTIME\b/g, 'break').replace(/\bENDAFTER\b/g, 'end').replace(/\s+/g, ' '); }
