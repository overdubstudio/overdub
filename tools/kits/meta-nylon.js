// Meta Nylon Guitar (Meta Open Sound, CC0), the melodic kit Rosette (core.nylon) plays: what tools/fetch-kits.js downloads
// and how tools/kits/build.js lays it out. A classical guitar, recorded string by string at three dynamics: the soft one
// with the fingers, the other two with a pick. As for the steel guitar (meta-steel.js), its 24-bit files come only in a
// release zip, so the recipe pins the zip, its size and every file used by SHA-256, and tools/kits/zip.js reads those
// files alone out of its 423 MB by range.
//
// The licence: the repository's LICENSE is the full CC0 1.0 Universal text, the instrument's own LICENSE is the same
// file, and the README says "The instruments are public domain under CC0 1.0 Universal". (Its Oculus Audio Pack is CC BY
// 4.0: nothing here comes from that.) Credited anyway.
//
// The map: every semitone from E2 to A#5, each on the string the source's own SFZ map picks (the lowest that reaches the
// note by the fourth fret, the high E from E4 up), and its three dynamics where that map changes over (42 and 85). Six
// takes come from the next string down instead (OTHER_STRING): the usual string's ends early or sits under 62 dB over
// its noise. Three notes with no other take are left out (SKIP), two soft ones for their noise and the firm G5 for a pick
// click 19 dB over its note, as is B5; their neighbours cover them. One take of each note upstream, so every key
// alternates between its own and a neighbour's, moved by two semitones at most.
//
// The stereo pair is close to mono (L/R correlation 0.96 on the median file), so the kit keeps the mid, at half the
// size. Each note is cut where it falls 50 dB under its attack, or at the steel guitar's lengths, with a squared fade over
// its last 1.5 s. Every sample is set to one level and the velocity curve makes the dynamics: the recorded light pick is
// often quieter than the fingers. The top of the neck was recorded up to 30 cents flat: the build tunes back what it reads
// 5 to 25 cents off, and TUNED does the rest.
const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const LOW = 40;
const HIGH = 82;
const stringOf = (key) => (key < 45 ? 'LowE' : key < 50 ? 'A' : key < 55 ? 'D' : key < 59 ? 'G' : key < 64 ? 'B' : 'HighE');
const TAKES = ['Vel01Finger', 'Vel02Pick', 'Vel03Pick'];
const LAYERS = [
  [0, 42],
  [43, 85],
  [86, 127],
];
// [layer][key]
const OTHER_STRING = [{ 50: 'A', 74: 'B', 76: 'B', 77: 'B' }, { 70: 'B', 73: 'B' }, {}];
const SKIP = [[78, 80], [], [79]];
// cents, the mean of two pitch readings of the file (tools/kits/qa.js, check 11)
const TUNED = {
  INSGuitarNylon_StringB_Vel02Pick_As4_01: 26.8,
  INSGuitarNylon_StringHighE_Vel02Pick_D5_01: 30,
  INSGuitarNylon_StringHighE_Vel03Pick_D5_01: 30.4,
  INSGuitarNylon_StringHighE_Vel01Finger_Ds5_01: 25.4,
  INSGuitarNylon_StringHighE_Vel02Pick_Ds5_01: 25.1,
  INSGuitarNylon_StringB_Vel01Finger_E5_01: 28.2,
  INSGuitarNylon_StringB_Vel01Finger_F5_01: 24.6,
  INSGuitarNylon_StringHighE_Vel02Pick_F5_01: 25.9,
  INSGuitarNylon_StringHighE_Vel02Pick_Fs5_01: 27.1,
  INSGuitarNylon_StringHighE_Vel03Pick_Fs5_01: 25.5,
  INSGuitarNylon_StringHighE_Vel01Finger_G5_01: 26.8,
  INSGuitarNylon_StringHighE_Vel03Pick_Gs5_01: 24.6,
  INSGuitarNylon_StringHighE_Vel01Finger_A5_01: 27.1,
};
const regions = [];
LAYERS.forEach(([vlo, vhi], layer) => {
  const keys = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((k) => !SKIP[layer].includes(k));
  keys.forEach((key, n) => {
    const id = `INSGuitarNylon_String${OTHER_STRING[layer][key] || stringOf(key)}_${TAKES[layer]}_${NAMES[key % 12]}${Math.floor(key / 12) - 1}_01`;
    // from just above the note below to the note above, so each key falls to two samples, one of each round robin (the
    // second note reaches down to the open low E too, and the ends past the guitar's range, so every key plays)
    const lo = n === 0 ? 0 : n === 1 ? LOW : keys[n - 1] + 1;
    const hi = n >= keys.length - 2 ? 127 : keys[n + 1];
    regions.push({ file: `${id}.wav`, key, lo, hi, vlo, vhi, layer, rr: n % 2, ...(TUNED[id] ? { tune: TUNED[id] } : {}) });
  });
});

export const RECIPE = {
  name: 'Meta Nylon Guitar',
  repo: 'facebookincubator/Meta-open-sound',
  commit: 'a35af6ccc89efbb119778d41d12db03ecafb3889',
  source: 'https://github.com/facebookincubator/Meta-open-sound',
  home: 'https://github.com/facebookincubator/Meta-open-sound/tree/main/systems/instruments/meta-nylon-guitar',
  licence: 'CC0-1.0',
  licenceFile: {
    path: 'LICENSE',
    sha256: 'a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499',
    must: /CC0 1\.0 Universal/,
  },
  docs: [
    {
      path: 'README.md',
      sha256: 'a1726abfca1355c0219cb007d44cb818b5c20e0acb4bbdbedaf797ce9ca13673',
      must: /The instruments are public domain under \[CC0 1\.0 Universal\]/,
    },
    {
      path: 'systems/instruments/meta-nylon-guitar/LICENSE',
      sha256: 'a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499',
      must: /CC0 1\.0 Universal/,
    },
  ],
  // the 24-bit files: `files` below are its members
  zip: {
    url: 'https://github.com/facebookincubator/Meta-open-sound/releases/download/meta-nylon-guitar-v1.0.0/meta-nylon-guitar-wav.zip',
    sha256: 'd76a23d438c7e6002aad61c564173141daac3a89f7bae5400f996d1a59b4eb76',
    size: 423479840,
  },
  credit: 'Meta Nylon Guitar from Meta Open Sound, by Meta\'s Creative Audio team (CC0 1.0).',
  qaName: 'meta-nylon-guitar',
  sr: 48000,
  channels: 1,
  regions,
  cut: {
    rel: -50,
    cap: [
      [52, 5],
      [64, 4.2],
      [76, 3.2],
      [127, 2.4],
    ],
    fade: 1.5,
  },
  tune: 'measure',
  level: { mode: 'flat', measure: 'attack', across: 'even' },
  meta: {
    velcurve: [
      [1, -28],
      [24, -17],
      [72, -7.5],
      [112, -1],
      [127, 0],
    ],
    env: { r: 0.25 },
  },
  build:
    'every semitone from E2 to A#5 on the string a player would use, all three dynamics; each key alternates between its own sample and one a semitone or two away; the mid of a near-mono pair, 24-bit to 16-bit by rounding, kept at 48 kHz; each note cut where its 100 ms RMS falls 50 dB under its attack, or at 5 s (to E3), 4.2 s (to E4), 3.2 s (to E5) or 2.4 s, with a squared fade over its last 1.5 s; every sample at one attack level, the dynamics from the velocity curve; a note read 5 cents or more off tuned back',
  waive: [
    {
      check: '9 velocity loudness',
      why: "on some notes the recorded firm pick is up to 9.7 dB quieter than the fingers: the layers differ by how the string is played, so every sample is set to one level and the velocity curve makes the dynamics",
    },
  ],
  files: {
    'INSGuitarNylon_StringLowE_Vel01Finger_E2_01.wav': 'f82ba8fa6b2c193b4f2ecc8b78e192d78a037734e9e5210e7033e256d61d6596',
    'INSGuitarNylon_StringLowE_Vel02Pick_E2_01.wav': '0b400d02783487e89a52854323009bdbf0922fffdca98082ae58db678edf5d92',
    'INSGuitarNylon_StringLowE_Vel03Pick_E2_01.wav': '85a7e9d97e42d350bb188d085f71460b0e6d108c684bf00f6deb6297bf35567b',
    'INSGuitarNylon_StringLowE_Vel01Finger_F2_01.wav': '774fa7786ffb4d1733b993525218498bc558e7f32ab68a7b7434dc21e4552edd',
    'INSGuitarNylon_StringLowE_Vel02Pick_F2_01.wav': '19e28e381cbe8a1d519c877e1f3606a7712853f81e11df9bda21e0f03691c461',
    'INSGuitarNylon_StringLowE_Vel03Pick_F2_01.wav': '32b30c2782068611901f043a2da7945569c2e55221300e8e0eb2f8651f7a2e5f',
    'INSGuitarNylon_StringLowE_Vel01Finger_Fs2_01.wav': '141efc81b1cf0fc2bd68bb3ac364727862b9480817cf22c7a24ebd3a1ca3066b',
    'INSGuitarNylon_StringLowE_Vel02Pick_Fs2_01.wav': '05690d2b7f153b99dc3577323214d6b72952354bbf89045a7856bc4a8099a4d1',
    'INSGuitarNylon_StringLowE_Vel03Pick_Fs2_01.wav': '82035f784738f077e5870f8a7736cf94c83c8eddf887fff20592030576e97926',
    'INSGuitarNylon_StringLowE_Vel01Finger_G2_01.wav': 'b9ecbff3ad61f9401a9fdd07c873c6340f320d321ed3708b4dfe147ff2dcc7ef',
    'INSGuitarNylon_StringLowE_Vel02Pick_G2_01.wav': '9bb0099ded2bc218bf62e52ecc4b32ead5da927ca3bec8870bc3d91880e0c549',
    'INSGuitarNylon_StringLowE_Vel03Pick_G2_01.wav': 'fc55b516f311de1a5a73dda6950538aee4d1eeaeed87850e92c9041919979764',
    'INSGuitarNylon_StringLowE_Vel01Finger_Gs2_01.wav': 'f602c14139c81f5811b36bef6cdbda2a28b411e891949a6d5d34c29c143f7db5',
    'INSGuitarNylon_StringLowE_Vel02Pick_Gs2_01.wav': 'e55ed2097117aefb6de48361a1b04c3fb8bb69b78626e548289a790700b13fdd',
    'INSGuitarNylon_StringLowE_Vel03Pick_Gs2_01.wav': 'ffd5dc252b864111f76c26880f306c316afabf51f8a7fc5a34517b705cf667a5',
    'INSGuitarNylon_StringA_Vel01Finger_A2_01.wav': '10834e5ed177df1e368dff62c7eb7267c856e12d7107fbc13cbc1e881bcd537c',
    'INSGuitarNylon_StringA_Vel02Pick_A2_01.wav': '36ed6483b0a04e312682dda50b7f22b9e3ab955d0b297a144bfb064c809062ea',
    'INSGuitarNylon_StringA_Vel03Pick_A2_01.wav': 'd13494df493a9739a5debe61dbde3a0cc9dd3816e5c9d73d0b172e04c5fcfca9',
    'INSGuitarNylon_StringA_Vel01Finger_As2_01.wav': 'f3c2f298239dd29212d96001834fde59fd399642a086239e87d6a40499cd977c',
    'INSGuitarNylon_StringA_Vel02Pick_As2_01.wav': 'e68787600833f493a0be82c69d897e27d83b1c66406e365d26d782ad6ec24977',
    'INSGuitarNylon_StringA_Vel03Pick_As2_01.wav': 'dd66ec5882756d243af52afcf1a10e3261e71caff3670c39fd5890ae9e316ce3',
    'INSGuitarNylon_StringA_Vel01Finger_B2_01.wav': '28389e6f84c5036ac61768eec5837aa010c49014f4e6bddfe8fca67914b291f3',
    'INSGuitarNylon_StringA_Vel02Pick_B2_01.wav': '51b8637137a2cd847f0ca7e813fdbe281315b2bcc747deb93ed3d4810dd6e210',
    'INSGuitarNylon_StringA_Vel03Pick_B2_01.wav': '5440b77122d60479b5bb7b45dea9f002ffdc7a145525c5ea3732a899456aa4e2',
    'INSGuitarNylon_StringA_Vel01Finger_C3_01.wav': '58d01423d4c7b51e509ff24e8a0b68744f6e40bc785f88598e5faadf41485655',
    'INSGuitarNylon_StringA_Vel02Pick_C3_01.wav': '9da6ed2340e6a9963d9c1eed40391eef672dd9808dc48a2ff49085933c8cbffc',
    'INSGuitarNylon_StringA_Vel03Pick_C3_01.wav': '83c588f0e9e1f90089f3c9ab2a1fd2773761f16d81ab678eef2ab826f1e24ec7',
    'INSGuitarNylon_StringA_Vel01Finger_Cs3_01.wav': 'c09ddaed17c6af7e04428be3c595ad4362ef4e0c2ab016b6539c88b44ba97538',
    'INSGuitarNylon_StringA_Vel02Pick_Cs3_01.wav': '5a879c833de26b1003065713b9b04934e6c6871913ffdbb3b665b25dfeca3cc4',
    'INSGuitarNylon_StringA_Vel03Pick_Cs3_01.wav': 'bf2fc274968c71b85c33210772907c9cc4520fea9dc14d96b277897f852e8218',
    'INSGuitarNylon_StringA_Vel01Finger_D3_01.wav': '018e475518358f47b3b5ddc1fb855624b453c88b93c1152f12cdcb2a9c4c4c17',
    'INSGuitarNylon_StringD_Vel02Pick_D3_01.wav': '78adb264d0f319d66341d5ad59e5a6e3c5cbda3b2f561558108d33eb6b45550d',
    'INSGuitarNylon_StringD_Vel03Pick_D3_01.wav': 'd143bc71daa108c28e7663b09fb7d6386d8758346441c4a9bed5e3ddab74748a',
    'INSGuitarNylon_StringD_Vel01Finger_Ds3_01.wav': 'd9abd900f5e19a3705e8cade09ab930e336ab83348ae443b5f487fe7b9a2403c',
    'INSGuitarNylon_StringD_Vel02Pick_Ds3_01.wav': '1699e9b8a1f59575e3e58c14427aa2a1c1305ebdc2267200fc35225a95b4baba',
    'INSGuitarNylon_StringD_Vel03Pick_Ds3_01.wav': 'efd0b94ab2a63d9ecddf209a82b04c9037ace0b2f748c6660ae11739e22ee425',
    'INSGuitarNylon_StringD_Vel01Finger_E3_01.wav': 'cc5cfaced7bf7ca5a7edd89bd9b061fc1ac4b3ed983691bf4a57d6b2d106fce1',
    'INSGuitarNylon_StringD_Vel02Pick_E3_01.wav': '43d866485cb5ba94c5777b458755f34ab089b7f28d61ca9a8522d4e446c18137',
    'INSGuitarNylon_StringD_Vel03Pick_E3_01.wav': 'afb058e46492381b94fe1031476aa1f5bdb8485905b5c127e511cae874e6b55b',
    'INSGuitarNylon_StringD_Vel01Finger_F3_01.wav': '841210f3b07d03712c2e165c59a2fa9843d62fdac734ee848a2b4558dc69080d',
    'INSGuitarNylon_StringD_Vel02Pick_F3_01.wav': '2086d60977a269aa9b11c4e31de03a0551b1cd23d22e8741a55aa128e7d6078f',
    'INSGuitarNylon_StringD_Vel03Pick_F3_01.wav': '95bd74d48eef662ec3350bcb20e0eb5890817fd4e2fb1d4da0036260cec64400',
    'INSGuitarNylon_StringD_Vel01Finger_Fs3_01.wav': '4d4c03f59e9caf7cbd757dfef9b418a603f1cdd6acb781c60ed0a37fd8b8ce06',
    'INSGuitarNylon_StringD_Vel02Pick_Fs3_01.wav': 'bf07b22f611f3802e357a22497440c7bc4e4cedd13699c290b6e1f7bd2b57983',
    'INSGuitarNylon_StringD_Vel03Pick_Fs3_01.wav': '6c109b613ca34c8b1e662a7f7471279d5d624d1dca93032052975af4cb12b8e7',
    'INSGuitarNylon_StringG_Vel01Finger_G3_01.wav': '4434af6ec9c04e7d5bd67ac7fdbd54e1221eee146abe42402bc7802d091e1c1e',
    'INSGuitarNylon_StringG_Vel02Pick_G3_01.wav': 'a66d58f601e7eb28ce603768061860c665cae5922cc288ddee8fe4af0225d0d2',
    'INSGuitarNylon_StringG_Vel03Pick_G3_01.wav': '6e3d295c8892e367e89274c00575738e731bc2682afebb5de536de2449442d92',
    'INSGuitarNylon_StringG_Vel01Finger_Gs3_01.wav': 'a862dcfd1d08085cfc5da43420f152f5ba4db01b96a02de9f741fcfd17fcefd7',
    'INSGuitarNylon_StringG_Vel02Pick_Gs3_01.wav': '4d989a7c2bbd542ab2d97cc3b26356f9eade9aea4abc0da97fb32524111e2a0f',
    'INSGuitarNylon_StringG_Vel03Pick_Gs3_01.wav': 'ec1a5ebb15a913dfed858f6ff48e9384dc551653680ecf5ac9f497cb7ac42580',
    'INSGuitarNylon_StringG_Vel01Finger_A3_01.wav': 'ca8880df692bb0665d420ead3a1fb31c3b17789320ea28a64d05644ca5dc2e25',
    'INSGuitarNylon_StringG_Vel02Pick_A3_01.wav': '3890c457d503f978a15522add6d71cabedc4c0181a60bdee55d32f7c2b58a10d',
    'INSGuitarNylon_StringG_Vel03Pick_A3_01.wav': '86bb5442c7adc426e24f984459796eb6352055d349cdf58d191ed6b453159a29',
    'INSGuitarNylon_StringG_Vel01Finger_As3_01.wav': '888d1f4bb6de160a4cab8d20350bb99df4a39a611620049f0c8ed8f69fdc6992',
    'INSGuitarNylon_StringG_Vel02Pick_As3_01.wav': '0a4dd58ec16dd0f5a903f07fe672ec6dac172780807daffcbfbf180d8550689b',
    'INSGuitarNylon_StringG_Vel03Pick_As3_01.wav': 'a2c3c6965dc05699e060590cc86844dacabf65bbb28daa02454618b0604c6a10',
    'INSGuitarNylon_StringB_Vel01Finger_B3_01.wav': 'f322079c449fa0f4b931f615e04b43f595ed86c890af9b9b80063e555a691307',
    'INSGuitarNylon_StringB_Vel02Pick_B3_01.wav': '248e45f460facc57374bd60e951d615901bcc78fda7c70f83da6770174aa8a33',
    'INSGuitarNylon_StringB_Vel03Pick_B3_01.wav': '633503df1605c167d0aebd37f31172a8340f59ce8dad5a12a28ea02081c36cfe',
    'INSGuitarNylon_StringB_Vel01Finger_C4_01.wav': '8e126a801ea6d30ea46e2cb52b3ac714eb0aa60f67401c14f281e44a000ed84c',
    'INSGuitarNylon_StringB_Vel02Pick_C4_01.wav': '50e4e7d1a4ca1efff169a3052d798a70bc76076590528b681a4ebb13a5104a66',
    'INSGuitarNylon_StringB_Vel03Pick_C4_01.wav': '65dd841b97e5e5c692ea222dbcac29a32f13fefd75d8713f5ead00b3745d7e51',
    'INSGuitarNylon_StringB_Vel01Finger_Cs4_01.wav': 'd548d8c63b677932f6a6833d151d4e5be6aa2b49827f0833f632449693d77fc5',
    'INSGuitarNylon_StringB_Vel02Pick_Cs4_01.wav': 'ae7876d42d0a99a6fa12687ba9000b076eddaf3922939e6ed1b8c98fb9f7d2c6',
    'INSGuitarNylon_StringB_Vel03Pick_Cs4_01.wav': '73541aa2a1113ae20c369037dcd4d4fc926cc7af87642db0196a427a0e0d5574',
    'INSGuitarNylon_StringB_Vel01Finger_D4_01.wav': 'a51ca264d3ede3a1c08e9da8078bb6b2663c8003d7171c2b639180db466a9cd0',
    'INSGuitarNylon_StringB_Vel02Pick_D4_01.wav': '269014837360258878771fbf78941bf6bdadf9e8ce42601a3a106f092f086616',
    'INSGuitarNylon_StringB_Vel03Pick_D4_01.wav': '603183271b2b1baf118ca0e48bc11796a9ba657eb1a096221a4974cc7f68f753',
    'INSGuitarNylon_StringB_Vel01Finger_Ds4_01.wav': 'c0a6c8767e6b6e188b78b2f1abeb6f88797fe8e72df6945176641e410ec692c3',
    'INSGuitarNylon_StringB_Vel02Pick_Ds4_01.wav': 'cf5149ca13318df5b9259d71e904b369b21fa1153fb67b6420013686957c3882',
    'INSGuitarNylon_StringB_Vel03Pick_Ds4_01.wav': '8dc9a205874083bbcbca19ad8806afbf2f580ed7536cdf1c3097ece8a736a6d8',
    'INSGuitarNylon_StringHighE_Vel01Finger_E4_01.wav': 'c4d25d2b5b03e48ad0b30d3ad3d7579bc77f16deb124c2ee6a0f343473a6ab3d',
    'INSGuitarNylon_StringHighE_Vel02Pick_E4_01.wav': '36c3b9116cd02d7adce8779a82e7d651cca581ec470bed8367bc36696aea5200',
    'INSGuitarNylon_StringHighE_Vel03Pick_E4_01.wav': '455a1a6127fb4809539af8bb4621420d8b313c047c509929e545c6d73615fa1a',
    'INSGuitarNylon_StringHighE_Vel01Finger_F4_01.wav': '2ec01e617a3e1521481f323c975004a3605c64449a5fccf7f3e7b36539a97214',
    'INSGuitarNylon_StringHighE_Vel02Pick_F4_01.wav': '73413c7688a44c9e5bd33fca79e266b8c48c211ea91eb5091c9f2253c0b2a368',
    'INSGuitarNylon_StringHighE_Vel03Pick_F4_01.wav': '55f22689bed332d330811fcb985fc5c86b0ae760325343249d7681fbfe9c4cd6',
    'INSGuitarNylon_StringHighE_Vel01Finger_Fs4_01.wav': '2ec688dc3fe9dc88ca23da36d07ce57e6f382a6d7e13a011487fb18093009f64',
    'INSGuitarNylon_StringHighE_Vel02Pick_Fs4_01.wav': '3e46df7915749f8d6c6d9088b22c91227e308b29ed62f5100c2dc865b81ba0a3',
    'INSGuitarNylon_StringHighE_Vel03Pick_Fs4_01.wav': '1bd5ff40738c08633ecd4bf11a6bc65c48be26be193b54fd82b1c8e888cd473c',
    'INSGuitarNylon_StringHighE_Vel01Finger_G4_01.wav': 'b60da68aed9161ae752dcd778d5d1fe0d8b8b1f66c566ed397bc115a6db11574',
    'INSGuitarNylon_StringHighE_Vel02Pick_G4_01.wav': '1e48533019c7f9c184e70093315cfadea4b7f58161b226c6a1672715cf2d6024',
    'INSGuitarNylon_StringHighE_Vel03Pick_G4_01.wav': '0f62aa3f8958f599cedabca49f558cff0e21579eca537b1a7ad2cfe0f9bb832e',
    'INSGuitarNylon_StringHighE_Vel01Finger_Gs4_01.wav': '956621698554ad11ea877caa8fbbb291aa8fd812c9f464cb71789a009dbaa6ec',
    'INSGuitarNylon_StringHighE_Vel02Pick_Gs4_01.wav': '8d6bb5f6e9c8549a1cdbee8ad70d071ea9a0087c195054b09093a2330952a4c3',
    'INSGuitarNylon_StringHighE_Vel03Pick_Gs4_01.wav': '250fb43380e3ae6049b898caa7e19e7283e5830e71a5b8ba0c5d397e8080d829',
    'INSGuitarNylon_StringHighE_Vel01Finger_A4_01.wav': 'aa8a0e4039a917d9d8efb5828ebef17691a0ca2cb21c3102bc995346ba7d58b6',
    'INSGuitarNylon_StringHighE_Vel02Pick_A4_01.wav': 'ae48ae21a2b2f9781ee7702fa9c565d67fd370abe5857ef4a3be0a7b2f44ed3b',
    'INSGuitarNylon_StringHighE_Vel03Pick_A4_01.wav': '9fe5826686575f60771d1323de1c7dc7468c42709e595de8ed67312812b98c05',
    'INSGuitarNylon_StringHighE_Vel01Finger_As4_01.wav': '3bb6a95498be2bf407c054f67fd76fda59c9349e8dccd1531be3240ca1dd9a32',
    'INSGuitarNylon_StringB_Vel02Pick_As4_01.wav': 'b513fbd09618ce1373764eba56d5fb39493f543ce8edb22dbb816f7ca49faa91',
    'INSGuitarNylon_StringHighE_Vel03Pick_As4_01.wav': '8aae15b03919d51ff7a57ee51f19e4afea8ea2c6862d9d01c318d385b6fab10a',
    'INSGuitarNylon_StringHighE_Vel01Finger_B4_01.wav': '962ce03365f758d8c35f1333f6d068b3f8b219672968faaf60fa6e20325d68c0',
    'INSGuitarNylon_StringHighE_Vel02Pick_B4_01.wav': '3cbd991bf351e2b7e4245bf2358e9b9a36bfd87a0b07adcfdd7565471a4838c5',
    'INSGuitarNylon_StringHighE_Vel03Pick_B4_01.wav': '5e5c73c47ecd955bf89c97f56dd95dbd767605fbf8d71b506b362cf7c499df0a',
    'INSGuitarNylon_StringHighE_Vel01Finger_C5_01.wav': '184337d5dd1efed6e6fcd25bd4f5b5923c855a8606b063db9f21f94c509b7f21',
    'INSGuitarNylon_StringHighE_Vel02Pick_C5_01.wav': '889e3c9123fd94ba8aad3a874292df00e380e8160b257e7369b2726031a21539',
    'INSGuitarNylon_StringHighE_Vel03Pick_C5_01.wav': '6e6c5a7222a87c518a5de86794cb6a19a9e84f70c2eb9a98d88865c6f1fbff73',
    'INSGuitarNylon_StringHighE_Vel01Finger_Cs5_01.wav': 'b26a9c12ab306d6842fd6b047e9b52c6586d849553c236ec7928efdaead9b069',
    'INSGuitarNylon_StringB_Vel02Pick_Cs5_01.wav': 'ad471a8ffd505768d340c63c0d17ca3344c75e544f73bedc307ebc4336603de8',
    'INSGuitarNylon_StringHighE_Vel03Pick_Cs5_01.wav': '91dce63c863eccff5b3f9f2cb39034a032b334db0504e393da391a498eb30148',
    'INSGuitarNylon_StringB_Vel01Finger_D5_01.wav': 'a1892c82f98bf886f36c43c28bae572f60584b40e6e226ac8a41b893ba9837f5',
    'INSGuitarNylon_StringHighE_Vel02Pick_D5_01.wav': '972f884ce5b1594c017b61e67b024c5cb25fb14b2b97849c63c84310a8143a13',
    'INSGuitarNylon_StringHighE_Vel03Pick_D5_01.wav': 'f702afdc5b67353af79107a12ba46d882666b9f5466d47dfc388f44973c013e1',
    'INSGuitarNylon_StringHighE_Vel01Finger_Ds5_01.wav': '647c2e5d0e446bf5be4c1bfc532ca876460f0e6436cd134b3dd1b0dd4bb11101',
    'INSGuitarNylon_StringHighE_Vel02Pick_Ds5_01.wav': 'd18f1f3309b0e0fc5c54b96c5bdc667fa6fbfe66b88f1c64c40338755a8abc05',
    'INSGuitarNylon_StringHighE_Vel03Pick_Ds5_01.wav': 'a2b35a5223b96a4208b52acce0abb1569648828290ba7b97483adbe3d14b82c2',
    'INSGuitarNylon_StringB_Vel01Finger_E5_01.wav': 'f428fb39eaf6c19c4eb8b5f9d3b28682835fda2396dc57b718468f50c148c102',
    'INSGuitarNylon_StringHighE_Vel02Pick_E5_01.wav': '829fc3b0a5980b766cb2f0c545327a0ba00bdbb4ecec2e6fca9f4bbf18cd99cc',
    'INSGuitarNylon_StringHighE_Vel03Pick_E5_01.wav': '09dce0ec6171be057a149aab4539679360de80949b67f95a5f8220378ef2b133',
    'INSGuitarNylon_StringB_Vel01Finger_F5_01.wav': '6e78a56cc7f6d4c4b8624cdbc76632aa00c74619c179a6257bdafa32ffafefdb',
    'INSGuitarNylon_StringHighE_Vel02Pick_F5_01.wav': 'c4cc79d62850d1c48558baa4d52bb48dc844c9e6aa63c003fec45082ffe6a46d',
    'INSGuitarNylon_StringHighE_Vel03Pick_F5_01.wav': '3e4a0eee9fc785d6349fc1e4bae39f9c5089f0028e63dd93608f5be69802b867',
    'INSGuitarNylon_StringHighE_Vel02Pick_Fs5_01.wav': 'c6cd673c59c542ac115b6af0c97c819049d77f27b7cac09b0ed2da31ce436fa3',
    'INSGuitarNylon_StringHighE_Vel03Pick_Fs5_01.wav': '5684709666e9bfe0a7aaf6517144e83f7a9e21afd8bec405de00cbf1c90f23a9',
    'INSGuitarNylon_StringHighE_Vel01Finger_G5_01.wav': '32942666f9bfe8a9be03e09f826d093cdbb5f41c582d9a0b9bda9ef7fdcc90e2',
    'INSGuitarNylon_StringHighE_Vel02Pick_G5_01.wav': 'ae939aecd6498eba7f154346a2211aa8270afa3564da4cb948d6a1359b702ffc',
    'INSGuitarNylon_StringHighE_Vel02Pick_Gs5_01.wav': 'c4ef198e5cabc6e62581afa00fd67ac7829dcbebf2b442d0256c84ea440c9180',
    'INSGuitarNylon_StringHighE_Vel03Pick_Gs5_01.wav': 'd5cdbfc35ac99ee7a95abac3186a9267e784d3cf6fa276c070a815bddd70454d',
    'INSGuitarNylon_StringHighE_Vel01Finger_A5_01.wav': '433702bda4f0a9d5eb06e5cce122800f56cb0c09c35740cb43e8bf6cd9c24d45',
    'INSGuitarNylon_StringHighE_Vel02Pick_A5_01.wav': '4fc6d6e498ae685445170e15b864a98d90d3750b19e570bd8fe7c485ccd6922c',
    'INSGuitarNylon_StringHighE_Vel03Pick_A5_01.wav': '8992cff504b36402437412935951444ba5a4b52f909f9a34d100a7ee22afc57a',
    'INSGuitarNylon_StringHighE_Vel01Finger_As5_01.wav': '90719ac483f261c9511167e2d8a15231731efdea93454e4b36fcf6ac21f8ca77',
    'INSGuitarNylon_StringHighE_Vel02Pick_As5_01.wav': '6577c9400d25b2254c4bfbe215835853b22e45808e343d34d0609e4a4ad208f2',
    'INSGuitarNylon_StringHighE_Vel03Pick_As5_01.wav': '99bed0c183549c9ad357da6b2e8f0d322f32bbc0f73f85e09bc691c512e3df54',
  },
};
