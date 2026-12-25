// What each style's four players know before anyone plays [core]. Drum rows are cells per beat, as in core/grooves/:
// X accent, x hit, O soft, o quiet, g ghost, . rest; four cells are sixteenths, three are triplets; | is the next bar.
//   swing [grid, percent]  lay ms per voice  kicks: feet the drummer chooses between by what the player's hands do
//   bass: the shape of the line; comp: rhythms [[beat, length, velocity]...] by how full the room is
const T = 2 / 3;
export const MARK = { X: 0.95, x: 0.74, O: 0.55, o: 0.4, g: 0.22 };
export const STYLES = {
  funk: {
    swing: [16, 0.53], lay: { kick: 0, snare: 4, hat: 1, bass: 3, keys: 6, guitar: 4 }, rich: true,
    drums: {
      low: { hat: 'x.x. x.x. x.x. x.x.', snare: '.... O..g .g.. O...' },
      mid: { hat: 'xoxo xoxo xoxo xoxo', snare: '.g.. X..g .g.. X..g | .g.. X..g .g.g X...' },
      high: { hat: 'x.x. x.x. x.x. x...', open: '.... .... .... ..x.', snare: '.g.g X..g .g.. X..g | .g.. X.g. .g.g X.g.' },
    },
    kicks: ['X... ..x. ..x. ....', 'X..x ..x. ..x. ....', 'X... ...x ..x. ..x.', 'X.x. .... ..xx ....', 'X..x .... x.x. ...x', 'X... ..x. x..x ..x.'],
    bass: 'funk', comp: { low: [[[0.75, 0.25, 0.6], [2.5, 0.4, 0.7]]], mid: [[[0.75, 0.2, 0.7], [1.75, 0.2, 0.55], [2.5, 0.35, 0.8]], [[0.25, 0.2, 0.6], [1.5, 0.3, 0.75], [3.25, 0.2, 0.65]]], high: [[[0.25, 0.2, 0.65], [0.75, 0.2, 0.8], [1.75, 0.2, 0.65], [2.5, 0.3, 0.85], [3.75, 0.2, 0.7]]] },
    gtr: 'chank', fills: { 1: ['snare gxgX'], 2: ['snare xgxg x..x / tom1 .... .xx.', 'snare x.gx .gxX'], 4: ['snare Xgxg x.x. .... ..xX / tom1 .... .x.x xx.. .... / floor .... .... ..xx xx..'] },
  },
  neosoul: {
    swing: [16, 0.57], lay: { kick: 3, snare: 20, hat: 8, bass: 12, keys: 9, guitar: 14 }, rich: true,
    drums: {
      low: { hat: 'x.x. x.xo x.x. x.x.', rim: '.... x... .... x...' },
      mid: { hat: 'x.xo x.x. x.xo x.x.', snare: '.... X..g .g.. X... | ..g. X..g .g.. X..g' },
      high: { hat: 'x.xo x.x. x.xo x...', open: '.... .... .... ..x.', snare: '.g.. X..g .g.. X.g. | ..g. X..g .g.g X..g' },
    },
    kicks: ['X... ...x ..x. ....', 'X... ..x. .x.. ....', 'X..x .... ..x. ....', 'X... ...x .xx. ....', 'X... ...x ..x. ..x.'],
    bass: 'soul', comp: { low: [[[0, 3.4, 0.6]]], mid: [[[0, 1.6, 0.65], [2.5, 1.2, 0.55]], [[0, 2.2, 0.62], [2.75, 1, 0.55]]], high: [[[0, 1.2, 0.75], [1.75, 0.6, 0.6], [2.5, 1.2, 0.7]]] },
    gtr: 'double', fills: { 1: ['snare gg.x'], 2: ['snare .g.x .gxx', 'tom1 x..x .... / floor .... x.x.'], 4: ['snare xg.g x.gx .... ...x / tom1 .... .... x..x .... / floor .... .... ..x. x.x.'] },
  },
  rock: {
    swing: [8, 0.5], lay: { kick: 0, snare: 5, hat: 1, bass: 2, keys: 4, guitar: 3 }, rich: false,
    drums: {
      low: { hat: 'x.o. x.o. x.o. x.o.', rim: '.... x... .... x...' },
      mid: { hat: 'x.O. x.O. x.O. x.O.', snare: '.... X... .... X... | .... X... .... X..g' },
      high: { open: 'x.x. x.x. x.x. x.x.', snare: '.... X... .... X... | .... X... .... X..x' },
    },
    kicks: ['X... .... X... ....', 'X... .... X.x. ....', 'X... ..x. X... ....', 'X.x. .... X.x. ....', 'X... ..x. X.x. ..x.'],
    bass: 'eighths', comp: { low: [[[0, 3.7, 0.55]]], mid: [[[0, 1.9, 0.62], [2, 1.8, 0.55]]], high: [[[0, 1.4, 0.8], [1.5, 1.4, 0.7], [3, 0.9, 0.75]]] },
    gtr: 'power', fills: { 1: ['snare ..xX', 'snare oxxX'], 2: ['snare xx.x .... / tom1 .... xx.. / floor .... ..xX', 'snare x.x. xxxX'], 4: ['snare Xxxx xx.. .... .... / tom1 .... ..xx xx.. .... / floor .... .... ..xx xxxX'] },
  },
  blues: {
    swing: [8, T], lay: { kick: 0, snare: 8, hat: 2, bass: 5, keys: 7, guitar: 12 }, rich: true,
    drums: {
      low: { hat: 'x.o x.o x.o x.o', rim: '... x.. ... x..' },
      mid: { hat: 'x.O x.O x.O x.O', snare: '... X.. ... X.. | ... X.g ... X..' },
      high: { ride: 'x.O x.O x.O x.O', snare: '..g X.g ..g X.. | ..g X.. ..g X.x' },
      slow: { low: { hat: 'xoo xoo xoo xoo', rim: '... x.. ... x..' }, mid: { hat: 'xoo xoo xoo xoo', snare: '... X.. ... X.. | ... X.. ..g X.g' }, high: { ride: 'xoO xoO xoO xoO', snare: '..g X.. ..g X.. | ..g X.g ..g X.x' } },
    },
    kicks: ['X.. ... X.. ...', 'X.. ..x X.. ...', 'X.. ..x X.. ..x', 'X.. ... X.x ...'],
    bass: 'boogie', comp: { low: [[[1, 0.7, 0.5], [3, 0.7, 0.55]]], mid: [[[1, 0.45, 0.65], [1.5, 0.35, 0.45], [3, 0.5, 0.68]], [[0.5, 0.35, 0.5], [1, 0.6, 0.65], [2.5, 0.35, 0.5], [3, 0.6, 0.65]]], high: [[[0.5, 0.35, 0.6], [1, 0.5, 0.8], [2.5, 0.35, 0.6], [3, 0.4, 0.8], [3.5, 0.35, 0.6]]] },
    gtr: 'double', fills: { 1: ['snare .xX', 'snare gxx'], 2: ['snare x.x x.. / floor ... ..X / tom1 ... .x.'], 4: ['snare Xxx ... ... ..x / tom1 ... xxx ... ... / floor ... ... xxx x..'] },
  },
  pop: {
    swing: [8, 0.5], lay: { kick: 0, snare: 3, hat: 1, bass: 2, keys: 4, guitar: 4 }, rich: false,
    drums: {
      low: { hat: 'x.o. x.o. x.o. x.o.', rim: '.... x... .... x...' },
      mid: { hat: 'x.O. x.O. x.O. x.O.', snare: '.... X... .... X... | .... X... .... X..g' },
      high: { ride: 'x.x. x.x. x.x. x.x.', snare: '.... X... .... X... | .... X... .g.. X...' },
    },
    kicks: ['X... .... X... ....', 'X... ..x. X... ....', 'X... ..x. ..x. ....', 'X... ...x X... ....', 'X... ..x. X... ..x.'],
    bass: 'pop', comp: { low: [[[0, 3.7, 0.5]]], mid: [[[0, 1.4, 0.6], [1.5, 1.4, 0.5], [3, 0.9, 0.52]], [[0, 1.9, 0.6], [2.5, 1.3, 0.5]]], high: [[[0, 0.9, 0.75], [1, 0.45, 0.6], [1.5, 0.9, 0.68], [2.5, 0.45, 0.6], [3, 0.9, 0.7]]] },
    gtr: 'arp', fills: { 1: ['snare ..xX', 'snare .x.X'], 2: ['snare x.x. .xxX', 'snare x.xx .... / tom1 .... x.x. / floor .... .x.X'], 4: ['snare o.o. O.O. x.x. xxxX'] },
  },
  lofi: {
    swing: [16, 0.59], lay: { kick: 4, snare: 14, hat: 7, bass: 10, keys: 12, guitar: 14 }, rich: true,
    drums: {
      low: { hat: 'x.o. x.o. x.oo x.o.', rim: '.... x... .... x...' },
      mid: { hat: 'x.oo x.o. x.oo x.o.', snare: '.... x... .... x... | .... x... .... x..g' },
      high: { hat: 'x.xo x.x. x.xo x...', open: '.... .... .... ..o.', snare: '.... X..g .... X... | .... X..g .g.. X...' },
    },
    kicks: ['X... ..x. ..x. ....', 'X... ...x ..x. ....', 'X... .... ..x. ....', 'X..x ..x. ..x. ....'],
    bass: 'soul', comp: { low: [[[0, 3.4, 0.48]]], mid: [[[0, 2.2, 0.52], [2.5, 1.3, 0.42]], [[0, 1.4, 0.5], [1.75, 2, 0.42]]], high: [[[0, 1.4, 0.6], [1.75, 0.7, 0.5], [2.5, 1.3, 0.55]]] },
    gtr: 'double', fills: { 1: ['kick x.xx', 'snare ..gx'], 2: ['snare .... gg.x / kick x..x ....'], 4: ['snare .... x... .... ..gx / hat x.oo x.o. .... .... / kick x... .... .... ....'] },
  },
  jazz: {
    swing: [8, 0.64], lay: { kick: 0, snare: 4, hat: 0, bass: 1, keys: 8, guitar: 9 }, rich: true,
    drums: {
      low: { ride: 'O... O.o. O... O.o.', pedal: '.... o... .... o...' },
      mid: { ride: 'x... x.O. x... x.O. | x... x.O. x.O. x.O.', pedal: '.... x... .... x...', snare: '.... ..g. .... .... | ..g. .... .... ..o.' },
      high: { ride: 'x... x.x. x... x.x. | x.O. x.x. x... x.x.', pedal: '.... x... .... x...', snare: '.... ..o. ..g. .... | ..o. .... ..o. ..x.' },
    },
    kicks: ['g... g... g... g...', 'g... g... g... g.o.', 'g... g.o. g... g...'],
    bass: 'walk', comp: { low: [[[0, 1.4, 0.5], [2.5, 1.2, 0.45]], [[1.5, 2, 0.48]]], mid: [[[0, 0.9, 0.58], [1.5, 0.4, 0.6]], [[1.5, 0.35, 0.58], [2.5, 1.2, 0.55]], [[0.5, 0.35, 0.55], [2, 1.4, 0.55]]], high: [[[0, 0.35, 0.7], [1.5, 0.35, 0.75], [3.5, 0.45, 0.7]], [[0.5, 0.3, 0.68], [2, 0.35, 0.68], [2.5, 0.8, 0.72]]] },
    gtr: 'double', fills: { 1: ['snare .xx', 'snare g.x'], 2: ['snare x.x .x. / tom1 ... ..x / floor .x. x..'], 4: ['snare x.x ... x.x ... / tom1 ... xxx ... ... / floor ... ... .x. x.x'] },
  },
  reggae: {
    swing: [8, 0.58], lay: { kick: 4, snare: 7, hat: 3, bass: 8, keys: 6, guitar: 6 }, rich: false,
    drums: {
      low: { hat: 'x.o. x.o. x.o. x.o.', rim: '.... .... x... ....' },
      mid: { hat: 'x.O. x.O. x.O. x.O. | x.O. x.O. x.O. x.Oo', rim: '.... .... X... .... | .... ..o. X... ....' },
      high: { hat: 'x.O. x.O. x.O. x...', open: '.... .... .... ..o.', snare: '.... .... X... .... | ...g .... X... ..g.' },
    },
    kicks: ['.... .... X... ....', '.... .... X... ....', '.... .... X... ..o.'], kickHigh: ['X... x... X... x...'],
    bass: 'dub', comp: { low: [[[1, 0.3, 0.5], [3, 0.3, 0.52]]], mid: [[[1, 0.3, 0.62], [3, 0.3, 0.65]]], high: [[[1, 0.22, 0.7], [1.5, 0.2, 0.45], [3, 0.22, 0.72], [3.5, 0.2, 0.45]]] },
    gtr: 'skank', fills: { 1: ['rim x.x.', 'snare ..xx'], 2: ['tom1 x... .... / tom2 ..x. .... / floor .... X...', 'snare x..x ..x.'], 4: ['snare .... .... x.x. xxxX / tom1 x..x .... .... .... / floor .... X... .... ....'] },
  },
};
export const PIECE = { kick: 36, snare: 38, rim: 37, hat: 42, pedal: 44, open: 46, ride: 51, bell: 53, crash: 49, tom1: 48, tom2: 45, floor: 43, clap: 39 };
// what a band vamps on when nobody has said anything: scale degrees by bar (semitones over the tonic, quality)
export const VAMP = {
  minor: [[0, 'm7'], [0, 'm7'], [5, 'm7'], [0, 'm7']], major: [[0, ''], [0, ''], [5, ''], [0, '']],
  jazzminor: [[0, 'm7'], [0, 'm7'], [2, 'm7b5'], [7, '7']], jazzmajor: [[2, 'm7'], [7, '7'], [0, 'maj7'], [9, 'm7']],
  rich: [[0, 'maj7'], [0, 'maj7'], [5, 'maj7'], [0, 'maj7']],
};
// one bar row -> [[beat, velocity, isTriplet]]
export function cells(row, bar = 0) {
  const bars = row.split('|'), out = []; bars[bar % bars.length].trim().split(/\s+/).forEach((g, b) => { for (let i = 0; i < g.length; i++) if (MARK[g[i]]) out.push([b + i / g.length, MARK[g[i]], g.length % 3 === 0]); });
  return out;
}
