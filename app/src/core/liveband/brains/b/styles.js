// What each style is made of, a bar at a time, sixteen steps to the bar. Three levels: 0 quiet, 1 the groove, 2 leaning
// in; each level has bars that answer each other (A, B). In the swung-eighth styles (blues, jazz, reggae) a beat's four
// steps are read as triplets: on, middle, last, and a rare step just before the next beat.
//   drums   X accent, x hit, o ghost. Rows: h hat, O open hat, r ride, b bell, p pedal, s snare, k kick, c clap, t rim, T floor tom, S shaker, j tamb
//   bass    R root, 8 octave, 5 fifth, 3 third, 7 seventh (or sixth), l the fifth below, x dead note, a leads to what comes next
//   keys, guitar   H held, S short, m muted scratch; lower case h s only when there is room for it
import { MORE } from './more.js';

const st = (o) => o;
export const STYLES = {
  funk: st({
    e: 0.5, x: 0.53, lay: { s: 4, h: 0, k: 0, bass: 3, keys: 5, guitar: 2 }, bassArt: 0.72, ghosts: [3, 7, 9, 11, 15], hum: 5, enter: 1,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x...x.....' }, { h: 'x.x.x.x.x.x.x.xx', s: '....X..o....X...', k: 'X.....x.........' }],
      [{ h: 'xxxxxxxxxxxxxxxx', s: '....X..o.o..X...', k: 'X..x......x..x..' }, { h: 'xxxxxxxxxxxxxx..', O: '..............x.', s: '....X..o.o..X..o', k: 'X.....x...x.....' }],
      [{ h: 'x.xxx.x.x.xxx.xx', O: '.......x........', s: '.o..X..o.o..X..o', k: 'X..x..x...x..x..' }, { h: 'x.xxx.xxx.xxx...', O: '..............x.', s: '.o..X..o.o.oX...', k: 'X..x..x.x.x.....' }],
    ],
    bass: [['R.....R...5.....', 'R.........7.8...'], ['R..R......5..7..', 'R.....8...7...a.'], ['R..R.x8...7x.5a.', 'R..R..8.x.5.x7.a']],
    keys: [['..........H.....', '......S.........'], ['......s...S..s..', '...S......S.....'], ['..S..s.S..S..s..', '..S..s.S..s..S..']], kind: 'clav',
    guitar: [['', ''], ['..m.S.m...m.S.m.', '..m.S.m...m.S..s'], ['m.mmS.mm.mm.S.ms', 'm.mmS.ms.mm.S.mm']], gtr: 'top3',
  }),
  neosoul: st({
    e: 0.5, x: 0.58, lay: { s: 20, h: 6, k: 4, t: 16, bass: 14, keys: 10, guitar: 12 }, bassArt: 0.9, ghosts: [7, 9, 15], hum: 7, enter: 1,
    drums: [
      [{ h: 'x.x.x.xxx.x.x.x.', t: '....X.......X...', k: 'X......x..x.....' }, { h: 'x.x.x.x.x.xxx.x.', t: '....X.......X..o', k: 'X.........x.....' }],
      [{ h: 'x.xxx.x.x.xxx.x.', s: '....X..o....X...', k: 'X......x..x.....' }, { h: 'x.xxx.x.x.x.x.xx', s: '....X..o.o..X...', k: 'X..x......x..x..' }],
      [{ h: 'x.xxx.x.x.xxx.x.', s: '..o.X..o.o..X..o', k: 'X..x...x..x.....', O: '..............x.' }, { h: 'x.xxx.xxx.xxx.xx', s: '....X..o.o..X.o.', k: 'X......x..xx....' }],
    ],
    bass: [['R.........5.....', 'R.........8...a.'], ['R......5..8.....', 'R..R......5..7a.'], ['R..x...8..75....', 'R..R..x5..8..7a.']],
    keys: [['H.........h.....', 'H...............'], ['H......H........', 'H..........H....'], ['H......S..H.....', 'H..S...H..s..H..']], kind: 'rhodes',
    guitar: [['', ''], ['......s......s..', '..........s.....'], ['..s...s...S..s..', '......S..s...s..']], gtr: 'top3',
  }),
  rock: st({
    e: 0.5, x: 0.5, lay: { s: 3, h: 0, k: 0, bass: 1, keys: 2, guitar: 0 }, bassArt: 0.92, ghosts: [7, 9], hum: 4, enter: 0,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.......x.......' }, { h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.......x.x.....' }],
      [{ h: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.......x.x.....' }, { h: 'x.x.x.x.x.x.x.x.', s: '....X.......X..o', k: 'X.....x.x.x.....' }],
      [{ O: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.x...x.x.x.....' }, { O: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x.x.x...x.' }],
    ],
    lift: [{ r: 'x.x.x.x.x.x.x.x.', b: '', s: '....X.......X...', k: 'X.....x.x.x.....' }, { r: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.x...x.x.x...x.' }],
    bass: [['R.......R.......', 'R.......R...5.a.'], ['R.R.R.R.R.R.R.R.', 'R.R.R.R.R.R.5.a.'], ['R.R.R.R.R.R.R.R.', 'R.R.R.R.8.R.5.a.']],
    keys: [['', ''], ['H...............', 'H.......h.......'], ['H.......H.......', 'H.....S.H.......']], kind: 'organ',
    guitar: [['H...............', 'H...............'], ['S.S.S.S.S.S.S.S.', 'S.S.S.S.S.S.S.S.'], ['H.....S.S.H.....', 'H.....S.S.H...S.']], gtr: 'power',
  }),
  pop: st({
    e: 0.5, x: 0.5, lay: { s: 3, h: 0, k: 0, t: 2, bass: 2, keys: 2, guitar: 2 }, bassArt: 0.93, ghosts: [7, 15], hum: 4, enter: 1,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.......x.......' }, { h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.....x.x.......' }],
      [{ h: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x.x.......' }, { h: 'x.x.x.x.x.x.x.x.', s: '....X.......X..o', k: 'X.....x.x.x.....' }],
      [{ h: 'x.x.x.x.x.x.x.x.', O: '..............x.', s: '....X.......X...', c: '....x.......x...', k: 'X.....x.x.x.....' }, { h: 'x.x.x.x.x.x.x.x.', s: '....X.......X..o', c: '....x.......x...', k: 'X..x..x.x.x.....' }],
    ],
    lift: [{ r: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x.x.x.....' }, { r: 'x.x.x.x.x.x.x.x.', s: '....X.......X..o', k: 'X..x..x.x.x.....' }],
    bass: [['R...............', 'R.......5.......'], ['R.....R.R.....5.', 'R.....R.8.....a.'], ['R.R.R.R.R.R.R.5.', 'R.R.R.R.8.8.5.a.']],
    keys: [['H...............', 'H...............'], ['H.......h.......', 'H.....H.........'], ['H.....H.....h...', 'H.....H...H.....']], kind: 'piano',
    guitar: [['', ''], ['n.n.n.n.n.n.n.n.', 'n.n.n.n.n.n.n.n.'], ['H...S.sSs.S.S.s.', 'H...S.sSs.S.S.S.']], gtr: 'top4',
  }),
  blues: st({
    e: 0.667, x: 0.5, lay: { s: 8, h: 2, k: 0, r: 2, t: 6, bass: 4, keys: 6, guitar: 6 }, bassArt: 0.9, ghosts: [6, 14], hum: 6, enter: 0,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.......x.......' }, { h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.......x.....x.' }],
      [{ h: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x.x.......' }, { h: 'x.x.x.x.x.x.x.x.', s: '....X..o....X.o.', k: 'X.......x.....x.' }],
      [{ r: 'x.x.x.x.x.x.x.x.', p: '....x.......x...', s: '..o.X.o...o.X.o.', k: 'X.....x.x.....x.' }, { r: 'x.x.x.x.x.x.x.x.', p: '....x.......x...', s: '..o.X.o...o.X.oo', k: 'X.....x.x.x.....' }],
    ],
    // below about 76 a blues is felt in twelve: the hat plays every triplet
    slow: [
      [{ h: 'xxx.xxx.xxx.xxx.', t: '....X.......X...', k: 'X.......x.......' }, { h: 'xxx.xxx.xxx.xxx.', t: '....X.......X...', k: 'X.....x.x.......' }],
      [{ h: 'xxx.xxx.xxx.xxx.', s: '....X.......X...', k: 'X.....x.x.......' }, { h: 'xxx.xxx.xxx.xxx.', s: '....X..o....X.o.', k: 'X.....x.x.....x.' }],
      [{ r: 'xxx.xxx.xxx.xxx.', p: '....x.......x...', s: '..o.X.o...o.X.o.', k: 'X.....x.x.....x.' }, { r: 'xxx.xxx.xxx.xxx.', p: '....x.......x...', s: '..o.X.o...o.X.oo', k: 'X.....x.x.x...x.' }],
    ],
    bass: [['R.......5.......', 'R.......5.....a.'], ['walk', 'walk'], ['walk', 'walk']],
    keys: [['H...............', 'H.......h.......'], ['..H.......S.....', '..H...S...h.....'], ['..S...H...S...s.', '..S...H.....S.s.']], kind: 'organ',
    guitar: [['....s.......s...', '....s.......s...'], ['....S.......S...', '....S.......S.s.'], ['....S.s.....S...', '..s.S.......S.s.']], gtr: 'top3',
  }),
  jazz: st({
    e: 0.64, x: 0.5, lay: { s: 4, h: 0, r: 0, p: 0, k: 2, bass: 0, keys: 6, guitar: 4 }, bassArt: 0.95, ghosts: [2, 6, 10, 14], hum: 6, enter: 1, walk: true,
    drums: [
      [{ r: 'x...x.x.x...x.x.', p: '....x.......x...', k: 'o.......o.......' }, { r: 'x...x.x.x...x.x.', p: '....x.......x...', k: 'o.......o.......', s: '..........o.....' }],
      [{ r: 'x...x.x.x...x.x.', p: '....x.......x...', k: 'o...o...o...o...', s: '......o.........' }, { r: 'x...x.x.x...x.x.', p: '....x.......x...', k: 'o...o...o...o.x.', s: '..o.......o.....' }],
      [{ r: 'x.x.x.x.x...x.x.', p: '....x.......x...', k: 'o...o.x.o...o...', s: '..o.......x...o.' }, { r: 'x...x.x.x.x.x.x.', p: '....x.......x...', k: 'o...o...o.x.o...', s: '..x...o.......x.' }],
    ],
    bass: [['two', 'two'], ['walk', 'walk'], ['walk', 'walk']],
    keys: [['H...............', '......H.........'], ['H.....S.........', '..S.........h...'], ['H.....S.......S.', '..S...S.....H...']], kind: 'piano',
    guitar: [['', ''], ['s...s...s...s...', 's...s...s...s...'], ['s...S...s...S...', 's...S...s...S...']], gtr: 'shell',
  }),
  lofi: st({
    e: 0.5, x: 0.6, lay: { s: 14, h: 5, k: 2, t: 12, bass: 10, keys: 8, guitar: 12 }, bassArt: 0.9, ghosts: [7, 15], hum: 7, enter: 1, ceiling: 0.8,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', t: '....X.......X...', k: 'X.........x.....' }, { h: 'x.x.x.xxx.x.x.x.', t: '....X.......X...', k: 'X......x..x.....' }],
      [{ h: 'x.xxx.x.x.xxx.x.', s: '....X.......X...', k: 'X......x..x.....' }, { h: 'x.x.x.x.x.xxx.x.', s: '....X..o....X...', k: 'X..x......x.....' }],
      [{ h: 'x.xxx.x.x.xxx.x.', O: '..............x.', s: '....X..o....X...', k: 'X..x...x..x.....' }, { h: 'x.xxx.xxx.xxx.x.', s: '....X..o.o..X...', k: 'X......x..x..x..' }],
    ],
    bass: [['R.........R.....', 'R.........5.....'], ['R......5..R.....', 'R..R......5...a.'], ['R......8..R..5..', 'R..R......5..7a.']],
    keys: [['H...............', 'H.........h.....'], ['H.........H.....', 'H......H........'], ['H......S..H.....', 'H......H..s.....']], kind: 'rhodes',
    guitar: [['', ''], ['........n.n.n...', '..........n.n.n.'], ['..n.n.n...n.n...', '..n.n...n.n.n...']], gtr: 'top4',
  }),
  reggae: st({
    e: 0.6, x: 0.5, lay: { s: 8, h: 2, k: 4, t: 8, bass: 10, keys: 3, guitar: 3 }, bassArt: 0.86, ghosts: [6, 14], hum: 5, enter: 1,
    drums: [
      [{ h: 'x.x.x.x.x.x.x.x.', t: '........X.......', k: '........X.......' }, { h: 'x.x.x.x.x.x.x.x.', t: '........X.....o.', k: '........X.......' }],
      [{ h: 'x.x.x.x.x.x.x.x.', t: '........X.......', k: '........X.......', s: '......o.........' }, { h: 'x.x.x.x.x.x.x...', O: '..............x.', t: '..o.....X.......', k: '........X.......' }],
      [{ h: 'x.x.x.x.x.x.x.x.', s: '........X.......', k: 'X...X...X...X...' }, { h: 'x.x.x.x.x.x.x...', O: '..............x.', s: '........X..o....', k: 'X...X...X...X...' }],
    ],
    bass: [['..R...R.5.......', '..R...R.R.......'], ['R.R...5.8.....5.', '..R.R...5.3.R...'], ['R.R.5.8.R.R.5.a.', 'R.R.5.8.7.5.3.R.']],
    keys: [['....S.......S...', '....S.......S...'], ['..s.S.s...s.S.s.', '..s.S.s...s.S.s.'], ['..S.S.S...S.S.S.', '..S.S.S...S.S.S.']], kind: 'bubble',
    guitar: [['....S.......S...', '....S.......S...'], ['....S.......S...', '....S.......S.s.'], ['....S.s.....S.s.', '....S.s.....S.s.']], gtr: 'top3',
  }),
};
export const styleOf = (s) => STYLES[s] || STYLES.pop;
export const GM = { h: 42, O: 46, r: 51, b: 53, p: 44, s: 38, k: 36, c: 39, t: 37, T: 43, S: 70, j: 54 };
// fills, four steps to the beat: s snare, g ghost, 1 2 3 toms high to low, k kick, f flam-loud snare, * snare and kick together
export const FILLS = {
  small: ['g.ss', '..gs', 's.gs', '.gs.'], half: ['s.gss.12', 'ss1.2.3k', 's..s..s3', 'gsgs1123', '..ss1.23'], full: ['s.s.s.ss11223333', 's..s..s.1.1.2.3k', 'k.ssk.11k.22k.33', 'ssss1111222233f3', 's.gss.gs1.12s.23'],
  swing: { small: ['s.s.', 'gss.', '..s.'], half: ['sss.123.', 's.s.1.3.', 'gss.s.3.'], full: ['s.s.sss.111.233.', 's.s.1.1.2.2.333.', 'sss.111.222.33f.'] },
  soft: { small: ['..g.', '.g.t', 'g..g'], half: ['g..g..t.', '..t.g.gt'], full: ['t...g..gt..gg.gt', '..g.t..g..g.1.2.'] },
  reggae: { small: ['..s.', 's.s.'], half: ['1.1.3...', 's.s.1.3.'], full: ['s.......1.1.2.3.', '..s...s.1.2.3...'] },
};

// the pair of bars a part plays: the section's own, then the next idea every eight bars
export function pair(style, part, level, vary) {
  const base = styleOf(style)[part][level], more = MORE[style]?.[part]?.[level] || [], n = more.length + 1, i = ((vary % n) + n) % n; return i ? more[i - 1] : base;
}
