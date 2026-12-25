// What each style's rhythm section knows [core]: grooves (drums and the bass line written against that kick), the way
// the keys and the guitar comp, fills, and where each hand sits against the beat. Data only; the players read it.
//
// A row is one or more bars split by |, its cells sharing the bar: 16 = sixteenths, 12 = eighth-note triplets.
//   drums   X accent, x hit, o soft, g ghost, . rest       rows: k kick, s snare, x stick, h hat, o open, r ride,
//           b bell, p hat foot, t floor tom, m tambourine, y shaker, c clap
//   bass    R root, 5, 8 octave, 3, 7 (the chord's seventh, or its sixth), 6, A a step into the next root, g a dead
//           note, - hold, . rest; W walk (one note a beat, chosen as it goes)
//   comping X accent, x, o soft, - hold, . rest
// A groove is { bass: [lines], ...rows, lo?, hi? } (lo/hi: the tempos it suits). `tiers` runs whisper, easy, up, full.
// The bass attacks are on the kick on purpose, and where they are not, they answer it.

const H8 = 'x.o.x.o.x.o.x.o.', H16 = 'xgogxgogxgogxgog', TR = 'x.ox.ox.ox.o';

export const STYLES = {
  funk: {
    s16: 0.535, lay: { s: 5, h: 0, k: 0, bass: 3, keys: 4, guitar: 0 },
    tiers: [[
      { h: H8, x: '....x.......x...', k: 'X.........x.....', bass: ['R---......5---..|R---......R-7-..'] },
      { h: 'x.oox.o.x.oox.o.', x: '....x.......x...', k: 'X.....x.........|X.........x.....', bass: ['R-....R---......|R---......7-R-..'] },
    ], [
      { h: H16, s: '....X..g.g..X...', k: 'X.....x...x.....', bass: ['R-....R-..R-7-..|R-....R-..5-7-A.', 'R..g..R...7-R...|R..g..R-..R.5.A.'] },
      { h: H16, s: '....X..g.g..X..g', k: 'X..x......x.....|X..x......x...x.', bass: ['R..R-.....7-R-..|R..R-.....5-..A.'] },
      { h: 'xoxoxoxoxoxoxoxo', s: '....X..g....X..g', k: 'X.........xx....|X.....x...x.....', bass: ['R--.......RR-...|R--...R-..7-5-A.'] },
    ], [
      { h: 'xoxoxoxoxoxoxo..', o: '..............x.', s: '.g..X..g.g.gX..g', k: 'X..x..x...x.....|X..x..x...x..x..', bass: ['R..R.gR-..7-8.7.|R..R.gR-..5..8A.', 'R..8..R-..8-7.5.|R..8..R-.g7..R.A'] },
      { h: 'xoxoxoxoxoxoxoxo', s: '....X..g.g..X.g.', k: 'X.x...x...xx....|X.x...x...x...x.', bass: ['R.R..gR-..7R-.g.|R.R..gR-..7-8.A.'] },
      { h: 'x.xox.xox.xox.xo', s: '.g..X..gg..gX..g', k: 'X.....xx..x.....|X..x......x...x.', bass: ['R--...R8..7-5-g.|R..R...g..5-7.A.'] },
    ], [
      { h: 'x.o.x.o.x.o.x...', o: '..............X.', s: '.g..X..g.g.gX..g', k: 'X..x..x.x.x.....|X..x..x.x.x...x.', bass: ['R..R.gR-8.7.5-7.|R..R.gR-8.7.5.A.'] },
      { b: 'x...x...x...x...', r: '..o...o...o...o.', s: '.g..X..g.g..X.gg', k: 'X.x...x...xx....|X.x...x...x..x..', bass: ['R.8..gR-..7R-.8.|R.8..gR-..7..8.A'] },
      { h: 'x...x...x...x...', o: '..X...X...X...X.', s: '....X..g.g..X..g', k: 'X..x...x..x.....|X..x...x..x...x.', bass: ['R..8...R..8-7.5.|R..8...R..5-7.A.'] },
    ]],
    half: [{ h: H16, s: '.g.g.g..X..g..g.', k: 'X..x......x.....|X..x..........x.', bass: ['R..R-.....7---..|R..R-.........A.'] }],
    keys: [['X-------........|........x---....'], ['..x-....x-......|..x-......x-....', 'x--.......x--...'], ['..x...X-..x.....|..x...X-......x.', '...x..X...x..x..'], ['X..x..X-..x...x.|X..x..X-..x..x..', '..x.X-..x..x..X.']],
    guitar: [[], ['....x.......x...', '...........x..x.'], ['..o.x.oo..o.x.o.', '.o.xx..o.o.xx...'], ['oxo.xo.xoxo.xo.x', '..x.xo.x..x.xoxo']], gmode: 'chop', gline: 1,
    fills: { 1: [{ s: 'x.gX' }, { s: 'gxgX' }, { s: 'x.xx', k: '.x..' }, { k: 'x..x', s: '.gx.' }], 2: [{ s: 'X.gx.gX.', k: '..x..x..' }, { s: 'x.xx....', m1: '....xx..', t: '......xX', k: 'x...x...' }], 4: [{ s: 'X..x..X..x..XxxX', k: '..x..x..x..x....' , m1: '.x..x....x......' }, { s: 'x.gxx.gxxx......', m1: '..........xx....', m2: '............xx..', t: '..............xX', k: 'x...x...x...x...' }] },
  },
  neosoul: {
    s16: 0.58, lay: { s: 20, h: 8, k: 4, bass: 12, keys: 8, guitar: 8 },
    tiers: [[
      { h: 'x.o.x.o.x.o.x.o.', x: '....x.......x...', k: 'X.........x.....|X......x........', bass: ['R-----....5---..|R-----.R--......'] },
      { h: 'x.ogx.o.x.ogx.o.', x: '....x.......x..g', k: 'X......x........|X......x..x.....', bass: ['R-----.R---.....|R-----.5--7-..A.'] },
    ], [
      { h: 'x.ogx.o.x.ogx.o.', s: '....X..g.g..X...', k: 'X......x..x.....|X......x.....x..', bass: ['R----..5--R---..|R----..8-....5A.', 'R---...R..7--...|R---...5-....8.A'] },
      { h: 'x.oox.o.x.oox.og', s: '..g.X..g..g.X...', k: 'X..x......x.....|X..x...x........', bass: ['R..R----..5-7-..|R..R---8--..5-A.'] },
    ], [
      { h: 'x.oox.o.x.oox...', o: '..............x.', s: '..g.X..g.g..X..g', k: 'X..x...x..x.....|X..x...x..x..x..', bass: ['R..R-..8--7-5-..|R..R-..5--7..8.A'] },
      { h: 'xgoxxgo.xgoxxgo.', s: '....X..g.g..X.g.', k: 'X......x..x..x..|X......xx.....x.', bass: ['R---...8..5--7..|R---...R8--...A.'] },
    ], [
      { h: 'x.oox.o.x.oox...', o: '......x.......X.', s: '..g.X..g.g.gX..g', k: 'X..x...x..x..x..|X..x...x.xx.....', bass: ['R..R-..8--7..5-.|R..R-..8.57---A.'] },
      { b: 'x...x...x...x...', r: '..o...o...o...o.', s: '..g.X..g.g..X..g', k: 'X..x..x...x..x..|X..x...x..x...x.', bass: ['R..R..8---7..5..|R..R...8--5-..A.'] },
    ]],
    half: [{ h: 'x.ogx.o.x.ogx.o.', s: '..g....gX....g..', k: 'X......x..x.....|X..x.........x..', bass: ['R------5--7---..|R..R-----....8A.'] }],
    keys: [['x---------------', 'o-------x-------'], ['x---------x-----|x------x--------', 'x------x--------'], ['X-----.x--x---..|X------x-----x--'], ['X-----.x--X---x-|X--x---x--X---..']],
    guitar: [[], ['..........o--o..|................'], ['......x--...x---|..........x-x...'], ['....x..o....x..o|....x..o..x-x-..']], gmode: 'dbl', gline: 0.8,
    fills: { 1: [{ s: 'g.gX' }, { s: 'oo.X' }, { m2: 'x..x', k: 'x...' }], 2: [{ s: 'x..gx...', t: '.....x.X' }, { m1: 'x..x....', m2: '....x...', t: '......xX' }], 4: [{ s: 'X.gx.gX.........', m1: '........x.xx....', t: '............x..X', k: 'x.....x.x.......' }] },
  },
  rock: {
    s16: 0.5, lay: { s: 3, h: 0, k: 0, bass: 2, keys: 3, guitar: 1 },
    tiers: [[
      { h: 'x...o...x...o...', x: '....x.......x...', k: 'X.......x.......', bass: ['R-------R-------|R-------R---5-A.'] },
      { h: H8, x: '....x.......x...', k: 'X.......x.x.....', bass: ['R-------R-R-----|R-------R-R---A.'] },
    ], [
      { h: H8, s: '....X.......X...', k: 'X.......x.x.....|X......xx.......', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-R-R-5-A-', 'R---..R-R-R---..|R---..R-R---5-A.'] },
      { h: H8, s: '....X.......X..g', k: 'X.....x.x.......|X.....x.x.....x.', bass: ['R---..R-R---5-..|R---..R-R---..A.'] },
    ], [
      { h: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.....x.X.x.....|X.....x.X.x...x.', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-R-R-5-A-'] },
      { h: 'x.x.x.x.x.x.x...', o: '..............x.', s: '....X.......X...', k: 'X.x.....X.x.....|X.x...x.X.......', bass: ['R-R-R-R-R-R-R-5-|R-R-R-R-R-R-6-A-'] },
    ], [
      { o: 'x.x.x.x.x.x.x.x.', s: '....X.......X...', k: 'X.x...x.X.x.....|X.x...x.X.x...x.', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-R-8-5-A-', 'R-R-R-R-R-R-R-5-|R-R-R-R-8-8-7-A-'] },
      { b: 'X...X...X...X...', r: '..x...x...x...x.', s: '....X.......X..g', k: 'X.x...x.X.x...x.|X.x..x..X.x.....', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-R-R-5-A-'] },
    ]],
    half: [{ o: 'x...x...x...x...', s: '........X.......', k: 'X..x..x.......x.|X.x...x...x.....', bass: ['R--R--R-----..R-|R-R---R---R---A.'] }],
    keys: [['x---------------'], ['x---------------', 'x-------x-------'], ['X---------------|X-------x-------'], ['X-----x-X-------|X-----x-X---x---']],
    guitar: [['x---------------'], ['x-......x-......|x-......x-..x-..', 'x-----..x-----..'], ['X-x-x-x-X-x-x-x-', 'X---..x-X-x-x---'], ['X-----X-X---X-x-|X-----X-X-x-X---', 'X---x-X---x-X-x-']], gmode: 'power', gline: 0.7,
    fills: { 1: [{ s: 'xxxX' }, { s: 'x.xX', k: '.x..' }, { s: 'x...', t: '..xX', k: 'x...' }], 2: [{ s: 'xxx.....', m1: '....xx..', t: '......xX', k: 'x...x...' }, { s: 'X.xx.xX.', k: '.x..x..x' }], 4: [{ s: 'Xxxxx...........', m1: '.....xxx........', m2: '........xxxx....', t: '............xxxX', k: 'x...x...x...x...' }, { s: 'X...X...X.x.XxxX', t: '..x...x.........', k: '..x...x.x...x...' }] },
  },
  blues: {
    tri: true, s8: 0.667, lay: { s: 8, h: 2, k: 0, bass: 4, keys: 6, guitar: 6 },
    tiers: [[
      { h: 'xooxooxooxoo', x: '...x.....x..', k: 'X.....x.....', bass: ['R-----5-----|R-----5--A-A'], hi: 84 },
      { h: TR, x: '...x.....x..', k: 'X.....x.....', bass: ['R-----5-----|R-----5--A--'], lo: 84 },
    ], [
      { h: 'xooxooxooxoo', s: '...X.....X..', k: 'X....xx.....|X....xx....x', bass: ['R---.R5--6-.|R---.R5--A-A', 'R----RR--5-.|R--3--5--A-A'], hi: 84 },
      { r: 'x..x.xx..x.x', p: '...x.....x..', x: '...x.....x..', k: 'x..o..x..o..', bass: ['R--3--5--6--|8--7--6--A--'], lo: 84 },
      { h: 'x.xx.xx.xx.x', s: '...X.....X..', k: 'X....xX.....|X.....X....x', bass: ['R-R3-35-56-6|8-87-76-5A-A'], lo: 100 },
    ], [
      { h: 'xoxxoxxoxxox', s: '..gX....gX..', k: 'X....xx....x|X.x...x....x', bass: ['R-.R-R5--6-5|R-.3-R5--A-A'], hi: 84 },
      { h: 'x.xx.xx.xx.x', s: '..gX....gX.g', k: 'X....xX.....|X....xX....x', bass: ['R-R3-35-56-6|8-87-76-5A-A', 'R--3--5--6--|8--7--6--A--'], lo: 84 },
    ], [
      { r: 'XoxXoxXoxXox', s: '..gX.g..gX.g', k: 'X.x..xX....x|X.x..xX.x...', bass: ['R-RR-R5-56-6|8-87-75-5A-A'], hi: 84 },
      { b: 'x..x..x..x..', r: '..x..x..x..x', s: '..gX.g..gX.g', k: 'X.x..xX.x..x|X.x..xX....x', bass: ['R-R3-35-56-6|8-87-75-5A-A'], lo: 84 },
    ]],
    half: [{ h: 'xooxooxooxoo', s: '......X.....', k: 'X....x.....x|X..........x', bass: ['R-----5----6|R-----5---.A'] }],
    keys: [['x-----------'], ['...x-....x-.|...x-....x-x', 'x-----x-----'], ['...X-x...X-x|...X-x...X-.'], ['X-.X-x..xX-x|X-.X-x...X-x']],
    guitar: [[], ['...o.....o..'], ['x.xx.xx.xx.x', '...x.....x..'], ['X.xx.xX.xx.x']], gmode: 'boogie', gline: 1,
    fills: { 1: [{ s: 'xxX' }, { s: 'x.X', k: '.x.' }, { s: '..x', m2: 'xx.' }], 2: [{ s: 'xxx..X', m1: '...xx.' }, { s: 'X.xX.x', k: '.x..x.' }], 4: [{ s: 'xxxxxx......', m1: '......xxx...', t: '.........xxX', k: 'x..x..x..x..' }] },
  },
  pop: {
    s16: 0.5, lay: { s: 3, h: 0, k: 0, bass: 1, keys: 3, guitar: 2 },
    tiers: [[
      { y: 'xgogxgogxgogxgog', x: '....x.......x...', k: 'X.........x.....', bass: ['R---------R-----|R---------R---A.'] },
      { h: H8, x: '....x.......x...', k: 'X.......x.......', bass: ['R-------R-------|R-------R---5---'] },
    ], [
      { h: H8, s: '....X.......X...', k: 'X.....x.x.......|X.....x...x.....', bass: ['R-----R-R---5-..|R-----R---5---A.'] },
      { h: 'x.ogx.ogx.ogx.og', s: '....X.......X...', k: 'X.........x.....|X.....x...x.....', bass: ['R---------R---..|R-----5---R---A.'] },
    ], [
      { h: 'x.x.x.x.x.x.x...', o: '..............x.', s: '....X..g....X...', k: 'X.....x.x.x.....|X.....x.x.x...x.', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-R-R-5-A-', 'R---..R-R-R---5-|R---..R-R-R-..A.'] },
      { h: 'xgxgxgxgxgxgxgxg', s: '....X.......X..g', k: 'X..x..x...x.....|X..x..x...x...x.', bass: ['R..R--R---5---..|R..R--R---R-5-A.'] },
    ], [
      { h: 'x...x...x...x...', o: '..x...x...x...x.', s: '....X.......X...', k: 'X.....x.X.x.....|X..x..x.X.x...x.', bass: ['R-R-R-R-R-R-R-8-|R-R-R-R-R-R-5-A-', 'R-8-R-8-R-8-R-8-|R-8-R-8-R-8-5-A-'] },
      { r: 'X.x.X.x.X.x.X.x.', s: '....X.......X..g', k: 'X.x...x.X.x.....|X.x...x.X.x...x.', bass: ['R-R-R-R-R-R-R-R-|R-R-R-R-8-R-5-A-'] },
    ]],
    half: [{ h: H8, s: '........X.......', k: 'X.....x.......x.|X.....x...x.....', bass: ['R-----R-----..5-|R-----R---5---A.'] }],
    keys: [['x---------------'], ['x---------------|x-------x-------', 'x-----x---------'], ['X-----x---x-----', 'X-------x-----x-'], ['X---x---X---x---', 'X-----x-X---x-x-']],
    guitar: [[], ['..o-..o-..o-..o-', 'o---o---o---o---'], ['o-o-o-o-o-o-o-o-', '....x-..x-..x-x-'], ['x-x-x-x-x-x-x-x-', '..x-..x-..x-..x-']], gmode: 'arp', gline: 0.8,
    fills: { 1: [{ s: 'x.xX' }, { s: 'gxxX' }, { s: 'x...', m2: '..x.', t: '...X' }], 2: [{ s: 'x.xx....', m1: '....x...', t: '......xX', k: 'x...x...' }, { s: 'X.gxX.xX', k: '..x...x.' }], 4: [{ s: 'x.x.x.x.xxxxXxXX', k: 'x...x...x...x...' }, { s: 'xxxx............', m1: '....xxxx........', m2: '........xx......', t: '..........xxxxxX', k: 'x...x...x...x...' }] },
  },
  lofi: {
    s16: 0.6, lay: { s: 14, h: 6, k: 2, bass: 9, keys: 10, guitar: 10 },
    tiers: [[
      { h: 'x.o.x.o.x.o.x.o.', x: '....x.......x...', k: 'X.........x.....|X......x........', bass: ['R-----....R---..|R-----.5--......'] },
      { h: 'x.ogx.o.x.ogx.o.', x: '....x.......x..g', k: 'X......x..x.....|X.........x.....', bass: ['R-----.R--5---..|R---------7---A.'] },
    ], [
      { h: 'x.oox.o.x.oox.o.', s: '....x.......x...', k: 'X......x..x.....|X..x......x.....', bass: ['R-----.R--5---..|R..R----..7---A.'] },
      { h: 'x.ogx.o.x.o.x.og', s: '....x..g....x...', k: 'X.........x..x..|X......x..x.....', bass: ['R------...5--R..|R------8--7---..'] },
    ], [
      { h: 'x.oox.o.x.oox...', o: '..............o.', s: '....X..g....X...', k: 'X..x...x..x.....|X......x..x..x..', bass: ['R..R---8--7---..|R------R--5..7A.'] },
    ], [
      { h: 'x.x.x.xgx.x.x...', o: '..............x.', s: '....X..g.g..X...', k: 'X..x...x..x.....|X..x...x..xx....', bass: ['R..R---8--7-5-..|R..R---8--7R--A.'] },
    ]],
    half: [{ h: 'x.o.x.o.x.o.x.o.', s: '........x.......', k: 'X.........x.....|X.....x......x..', bass: ['R---------5---..|R-----R------5..'] }],
    keys: [['x---------------', '..x-------------'], ['x------x--------|x---------------', '..x---------x---'], ['x--x------x-----|x------x------..'], ['X--x---x--x-----|X------x--x---x-']],
    guitar: [[], ['..........o-o---|................'], ['......o-o---....|..........o-o-o-'], ['..x...x---..x-..|......x---x-x-..']], gmode: 'line', gline: 0.7,
    fills: { 1: [{ k: 'x..x' }, { s: 'g..x' }, { s: '..gx' }, { x: '..x.', k: 'x...' }], 2: [{ h: 'x.o.x...', s: 'x....g.x' }, { h: 'x.o.x.o.', x: 'x..x..o.' }, { h: 'x.o.....', s: 'x...g..o' }], 4: [{ h: 'x.oox.o.x.o.x...', s: '....x.......x..g' }] },
  },
  jazz: {
    tri: true, s8: 0.655, lay: { s: 6, h: 0, k: 0, bass: 0, keys: 8, guitar: 5 },
    tiers: [[
      { r: 'x..x.ox..x.o', p: '...x.....x..', bass: ['R-----5-----|R-----3--A--', 'R-----3-----|5-----R--A-.'] },
      { h: 'x..x.ox..x.o', p: '', k: 'g.....g.....', bass: ['R-----5-----|R-----5--A--'] },
    ], [
      { r: 'x..x.ox..x.o', p: '...x.....x..', k: 'g..g..g..g..', s: '.....g......|........g...', bass: ['W'] },
      { r: 'x..x.ox..x.o', p: '...x.....x..', k: 'g..g..g..g..', s: '..g........g|............', bass: ['W'] },
    ], [
      { r: 'X..x.ox..x.o', p: '...x.....x..', k: 'g..g..g..g.x|g..g.xg..g..', s: '.....o..g...|..o.....g..o', bass: ['W'] },
      { r: 'X..x.ox..x.o', p: '...x.....x..', k: 'g..g..g..g..|g.x...g..g.x', s: '..g..o......|.....g..o...', bass: ['W'] },
    ], [
      { r: 'X..X.xX..X.x', p: '...x.....x..', k: 'x.....g..g.x|g..g.xg.x...', s: '..o..x..o..g|..o..o..x..o', bass: ['W'] },
      { b: 'x.....x.....', r: '...X.x...X.x', p: '...x.....x..', k: 'x..g..g.x..g|x....xg....x', s: '..g..x.....x|..o..g..x...', bass: ['W'] },
    ]],
    half: [{ r: 'x..x.ox..x.o', x: '......X.....', p: '...x.....x..', k: 'o.....o.....', bass: ['R-----5-----|R-----3--A--'] }],
    keys: [['x-----------|............', '..x---------|............'], ['x....x-.....|.....x-.....', '..x-.....x..|........x-..'], ['x....X-....x|-....x..x-..', '..x-..X.....|..x..x-....x'], ['X-...X-.x..X|-.x..X-..x.x']],
    guitar: [[], ['o..o..o..o..'], ['o..x..o..x..'], ['x..X..x..X..']], gmode: 'green', gline: 1,
    fills: { 1: [{ s: 'xxX' }, { s: 'x.x', k: '.x.' }, { s: '.xx', k: 'x..' }, { s: 'x..', m1: '.x.', t: '..X' }], 2: [{ s: 'xx....', m1: '..xx..', t: '....xX' }, { s: 'x.xx.x', k: '.x..x.' }], 4: [{ s: 'Xxx...x.x...', m1: '...xxx......', t: '.........xxX', k: '......x..x..' }] },
  },
  reggae: {
    tri: true, s8: 0.62, lay: { s: 8, x: 8, h: 4, k: 4, bass: 8, keys: 6, guitar: 4 },
    tiers: [[
      { h: 'x.ox.ox.ox.o', x: '......x.....', k: '......x.....', bass: ['R--..R5-....|R-....3--5-.'] },
    ], [
      { h: 'x.ox.ox.ox.o', x: '......X.....|......X....g', k: '......X.....', bass: ['R-.R-R5--3-.|R-....5-R3-.', '...R-R3-.5-.|...R-R5--..5'] },
      { h: 'x.xx.ox.xx.o', x: '..g...X..g..|......X....g', k: '......X.....|......X....x', bass: ['R-.3-.5--R-.|R-.3-.5-..-5'] },
    ], [
      { h: 'x.xx.xx.xx..', o: '...........o', s: '......X....g|..g...X.....', k: 'x.....X.....|x.....X....x', bass: ['R-.R-35--3-.|R--..R5-53-.'] },
      { h: 'x.ox.ox.ox.o', s: '......X..g..|......X...gg', k: '......X.....|x.....X.....', bass: ['R-R..R5-.8-.|R-7..55-.3-.'] },
    ], [
      { h: 'x.xx.xx.xx..', o: '...........x', s: '......X....g|..g...X..g.g', k: 'X..x..X..x..', bass: ['R--R-R5--3-5|R--R-R5--5-8'] },
    ]],
    half: [{ h: 'x.ox.ox.ox.o', x: '......X.....', k: '......X.....', bass: ['R-----5-....|R--..R3-....'] }],
    keys: [['...x-....x-.'], ['..o..o..o..o', '..ox-o..ox-o'], ['..x..x..x..x'], ['..xx.x..xx.x']],
    guitar: [['...o.....o..'], ['...x.....x..'], ['...X.....X..', '...X.....Xo.'], ['...X.o...X.o']], gmode: 'skank', gline: 0.7,
    fills: { 1: [{ s: 'x.X' }, { m1: 'x.x', t: '..X' }, { s: 'xxX' }], 2: [{ m1: 'x.x...', m2: '...x..', t: '.....X' }, { s: 'xxx..X' }], 4: [{ s: 'X..xxx......', m1: '......x.x...', t: '.........x.X' }] },
  },
};

// Progressions a player with no chords of their own gets offered, as [degree in semitones, quality] a bar.
export const LOOPS = {
  minor: { funk: 'i7 i7 IV7 IV7', neosoul: 'iv7 bVII7 bIIImaj7 bVImaj7', rock: 'i bVI bIII bVII', pop: 'i bVI bIII bVII', lofi: 'i7 iv7 bVII7 bIIImaj7', jazz: 'i7 iv7 bIIImaj7 bVImaj7 ii7b5 V7 i7 V7', reggae: 'i iv i iv' },
  major: { funk: 'I7 I7 IV7 IV7', neosoul: 'IVmaj7 iii7 ii7 Imaj7', rock: 'I V vi IV', pop: 'I V vi IV', lofi: 'IVmaj7 iii7 ii7 Imaj7', jazz: 'Imaj7 vi7 ii7 V7', reggae: 'I IV I V' },
};
// What a band that nobody is leading plays: mostly home, one step out and back.
export const VAMPS = {
  minor: { funk: 'i7 i7 i7 IV7', neosoul: 'i7 i7 iv7 iv7', rock: 'i i bVI bVII', pop: 'i i bVI bVII', lofi: 'i7 i7 iv7 iv7', jazz: 'i7 i7 ii7b5 V7', reggae: 'i i iv i' },
  major: { funk: 'I7 I7 I7 IV7', neosoul: 'Imaj7 Imaj7 IVmaj7 IVmaj7', rock: 'I I IV I', pop: 'I I IV I', lofi: 'Imaj7 Imaj7 IVmaj7 IVmaj7', jazz: 'Imaj7 vi7 ii7 V7', reggae: 'I I IV I' },
};
export const BLUES12 = { slow: 'I7 IV7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7', fast: 'I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7', minor: 'i7 iv7 i7 i7 iv7 iv7 i7 i7 bVI7 V7 i7 V7' };
