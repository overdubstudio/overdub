// Meta Steel Guitar (Meta Open Sound, CC0), the melodic kit Flat Top (core.acoustic) plays: what tools/fetch-kits.js
// downloads and how tools/kits/build.js lays it out. A steel-string acoustic guitar, recorded string by string at three
// dynamics. Its 24-bit files come only in a release zip (the repository holds OGG previews), so the recipe pins the zip,
// its size and every file used by SHA-256, and tools/kits/zip.js reads those files alone out of its 664 MB by range.
//
// The licence: the repository's LICENSE is the full CC0 1.0 Universal text, the instrument's own LICENSE and the zip's
// are the same file, and the README says "The instruments are public domain under CC0 1.0 Universal". (Its Oculus Audio
// Pack is CC BY 4.0: nothing here comes from that.) Credited anyway.
//
// The map: every second semitone from E2 to C6, each on the string its own SFZ map picks (the lowest that reaches the
// note by the fourth fret, the high E from E4 up). The set has one take of each note, so a repeated note would be the
// same pick every time; here each sample covers four keys, a semitone below its own to two above, and every key from E2 to
// C6 has two to alternate between: a neighbour's pick, moved by two semitones at most (the most the set's own notes allow).
//
// The stereo pair is close to mono (L/R correlation 0.995 on the median file), so the kit keeps the mid, at half the
// size. Each note is cut where it falls 50 dB under its attack, or at 5 s (to E3), 4.2 s (to E4), 3.2 s (to E5) or 2.4 s,
// with a squared fade over its last 1.5 s: whole, the low E rings for 18 s. The dynamics keep their timbre and lose their
// level: the recorded medium is often quieter than the soft, so every sample is set to one level and the velocity curve
// makes the dynamics.
const NOTES = [
  // [string, note, key]
  ['LowE', 'E2', 40],
  ['LowE', 'Fs2', 42],
  ['LowE', 'Gs2', 44],
  ['A', 'As2', 46],
  ['A', 'C3', 48],
  ['D', 'D3', 50],
  ['D', 'E3', 52],
  ['D', 'Fs3', 54],
  ['G', 'Gs3', 56],
  ['G', 'As3', 58],
  ['B', 'C4', 60],
  ['B', 'D4', 62],
  ['HighE', 'E4', 64],
  ['HighE', 'Fs4', 66],
  ['HighE', 'Gs4', 68],
  ['HighE', 'As4', 70],
  ['HighE', 'C5', 72],
  ['HighE', 'D5', 74],
  ['HighE', 'E5', 76],
  ['HighE', 'Fs5', 78],
  ['HighE', 'Gs5', 80],
  ['HighE', 'As5', 82],
  ['HighE', 'C6', 84],
];
const LAYERS = [
  [0, 48],
  [49, 96],
  [97, 127],
];
const file = (string, note, layer) => `INSGuitarSteel_String${string}_Vel0${layer + 1}_${note}_01.wav`;
const LOW = NOTES[0][2];
const HIGH = NOTES[NOTES.length - 1][2];
const regions = [];
for (const [n, [string, note, key]] of NOTES.entries()) {
  // (the ends reach past the guitar's own range, so every key plays; the second note reaches down to the open low E too,
  // which has no neighbour below it to alternate with)
  const lo = key === LOW ? 0 : n === 1 ? LOW : key - 1;
  const hi = key === HIGH ? 127 : key + 2;
  LAYERS.forEach(([vlo, vhi], layer) => {
    regions.push({ file: file(string, note, layer), key, lo, hi, vlo, vhi, layer, rr: n % 2 });
  });
}

export const RECIPE = {
  name: 'Meta Steel Guitar',
  repo: 'facebookincubator/Meta-open-sound',
  commit: 'a35af6ccc89efbb119778d41d12db03ecafb3889',
  source: 'https://github.com/facebookincubator/Meta-open-sound',
  home: 'https://github.com/facebookincubator/Meta-open-sound/tree/main/systems/instruments/meta-steel-guitar',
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
      path: 'systems/instruments/meta-steel-guitar/LICENSE',
      sha256: 'a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499',
      must: /CC0 1\.0 Universal/,
    },
  ],
  // the 24-bit files: `files` below are its members
  zip: {
    url: 'https://github.com/facebookincubator/Meta-open-sound/releases/download/meta-steel-guitar-v1.0.0/meta-steel-guitar-wav.zip',
    sha256: '771561fd4090d5614149f6dae5141586cea8dd0f5989a55fa7a9f85473fe1310',
    size: 664499958,
  },
  credit: 'Meta Steel Guitar from Meta Open Sound, by Meta\'s Creative Audio team (CC0 1.0).',
  qaName: 'meta-steel-guitar',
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
    'every second semitone from E2 to C6 on the string a player would use, all three dynamics; each sample covers four keys, so each key alternates between two; the mid of a near-mono pair, 24-bit to 16-bit by rounding, kept at 48 kHz; each note cut where its 100 ms RMS falls 50 dB under its attack, or at 5 s (to E3), 4.2 s (to E4), 3.2 s (to E5) or 2.4 s, with a squared fade over its last 1.5 s; every sample at one attack level, the dynamics from the velocity curve; a note read 5 to 25 cents off tuned back',
  waive: [
    {
      check: '9 velocity loudness',
      why: "on some notes the recorded hard pick is up to 1.5 dB quieter than the soft one: the layers differ by the pick's tone, so every sample is set to one level and the velocity curve makes the dynamics",
    },
  ],
  files: {
    'INSGuitarSteel_StringLowE_Vel01_E2_01.wav': '9e2875fad0a385187830440256253c9590a72d08a3cfab4b8a2dc849409a79c1',
    'INSGuitarSteel_StringLowE_Vel02_E2_01.wav': 'ed4ed876aaac53c689055d904ce400fd6173e4bf236c9efb0e37be97e31fdfba',
    'INSGuitarSteel_StringLowE_Vel03_E2_01.wav': '2affffd7117c886237df8cd28e5391e9580f07c72d87807264194f7fdc72bcf8',
    'INSGuitarSteel_StringLowE_Vel01_Fs2_01.wav': 'be74b174092ea5db9df8a6dcf6eeae727e135178c18b93fe951609c921afc841',
    'INSGuitarSteel_StringLowE_Vel02_Fs2_01.wav': 'c7f9b0a9fb01e7f7c09795986c9b3df42d45e2ba898140519de423d9ac905081',
    'INSGuitarSteel_StringLowE_Vel03_Fs2_01.wav': '8265f5bd5c42728db21c31eb2aec3bcfa423b10bab09e9d25317191da3b3b158',
    'INSGuitarSteel_StringLowE_Vel01_Gs2_01.wav': '61b5ff553ae31804cfdcc8a42e9b0e3688a4a528d157f38937704e4c01b640d7',
    'INSGuitarSteel_StringLowE_Vel02_Gs2_01.wav': 'c8788a9ab7be93a924a8d0e1348df4d559b280e96cfff71bbe48972a5574b03c',
    'INSGuitarSteel_StringLowE_Vel03_Gs2_01.wav': 'f2fc7127995812dd2882558462cd0395de3cb366cf9331f10642ab11c4af1604',
    'INSGuitarSteel_StringA_Vel01_As2_01.wav': '70028116b2b40e5da8582e1e16966892450eda770acce350e7be036bd19ab74c',
    'INSGuitarSteel_StringA_Vel02_As2_01.wav': '004e9adad969ed535bb64545b1d898186e91580fca02e88a163971cfc534d234',
    'INSGuitarSteel_StringA_Vel03_As2_01.wav': 'bc248d3932867cacc799a38916752b425537917bc081d0b293648be930b18d32',
    'INSGuitarSteel_StringA_Vel01_C3_01.wav': 'c69ad760ae1b5929b0c4153ad02a4cc6f09ba11e85e48e4f26add6c06203c7ec',
    'INSGuitarSteel_StringA_Vel02_C3_01.wav': 'bcf10e28cbae32e8754bf373d242365ec233ff2267a3afaa309b6e3d3f62bff1',
    'INSGuitarSteel_StringA_Vel03_C3_01.wav': '22aaa0cad1bb71af9ade9ce12bbdd4cfd81c18814b1316f838ffaa0bba4416fe',
    'INSGuitarSteel_StringD_Vel01_D3_01.wav': 'c6f3c1d9167bb57c34bfd9d4342979a180103bd4f0c6caf9149e46404f476c0d',
    'INSGuitarSteel_StringD_Vel02_D3_01.wav': 'a45b53560d1c8d479df82ebc2f20b9c1e1f69103f14fb03c409a044d7855e925',
    'INSGuitarSteel_StringD_Vel03_D3_01.wav': 'e7672d44f05443fb788752e537b5c59b718436040d6cbd9a6117a67182c2c19a',
    'INSGuitarSteel_StringD_Vel01_E3_01.wav': '48d9cf0320d2ae33eef5b83a88919c4731fe4ee4d53b55176b6a2a5b5c60b481',
    'INSGuitarSteel_StringD_Vel02_E3_01.wav': '9d6ff7988196f01cf777f6238479b38f87d7e5100f06d599103e10d898a4e3d5',
    'INSGuitarSteel_StringD_Vel03_E3_01.wav': 'd831a42b40da5cf25a0c9edbe72637918a3e6926923b68972aece136ec7de794',
    'INSGuitarSteel_StringD_Vel01_Fs3_01.wav': '2c2759f71d4f2ae6257bc174fb190d022070ca6637716e9ed4a89d1e7a9c6add',
    'INSGuitarSteel_StringD_Vel02_Fs3_01.wav': '6b56f235e91282779ddaf7174f803fa81036528ffcba46f27a948475fa58655d',
    'INSGuitarSteel_StringD_Vel03_Fs3_01.wav': '21208135cb04963e7e88e77b8da07c956142392d0bd76ec9e99b7d6664544aac',
    'INSGuitarSteel_StringG_Vel01_Gs3_01.wav': '7d6e6ca002708dcf7fbee6b5390c5edb72e10b483ac5ae5191dc145b40b3db5d',
    'INSGuitarSteel_StringG_Vel02_Gs3_01.wav': '0cea0788fa6efd00813fd906f066160a201afa5171e87a7b7e9f74fda5d4991f',
    'INSGuitarSteel_StringG_Vel03_Gs3_01.wav': 'f8785bbfed59375c3742a0e3ba08a0c132e29e9391c8fe86cf961bfeced600a7',
    'INSGuitarSteel_StringG_Vel01_As3_01.wav': '85f7c299364224842b44231e680e5a4eee530b2f2a2487fcdd23413f6824c5bd',
    'INSGuitarSteel_StringG_Vel02_As3_01.wav': '4cadc3d3d4a58248165897f2c34bb1867702d62c69515c7324cc562d7001eabc',
    'INSGuitarSteel_StringG_Vel03_As3_01.wav': '12e5959b02913f44962679e4d2cd07fa942ead04dc6492b4fe9b1f0c3a97aeae',
    'INSGuitarSteel_StringB_Vel01_C4_01.wav': 'b41cc4804904778b72d5f63d2faf10baec467f330eed365312701a1f0746f2dd',
    'INSGuitarSteel_StringB_Vel02_C4_01.wav': '506224350316123aa38dd9a314d1e010865be65c6a504d6f313f3d06c1ff5a40',
    'INSGuitarSteel_StringB_Vel03_C4_01.wav': 'b255865bf26bf5db73e1f45c588b6e8768097234316bfc0a76f30e1ee99d0082',
    'INSGuitarSteel_StringB_Vel01_D4_01.wav': 'ec71379fb79f52de666a83137d1ba02345bd3d2890d7a8c80f5d1fb5d3a034f3',
    'INSGuitarSteel_StringB_Vel02_D4_01.wav': 'a49c42196bb64c1ccc665348b23f14dabf8261acb8cf737a72b067186684a00a',
    'INSGuitarSteel_StringB_Vel03_D4_01.wav': '2a422d12cfb40b452c225a4f1652051989a735cd2c0422dec92d1df78f20c4d1',
    'INSGuitarSteel_StringHighE_Vel01_E4_01.wav': 'bcf635962938ea2b2c2fa8d33efbe08e51eb53a1d7a84688d3375e2fe1ee9682',
    'INSGuitarSteel_StringHighE_Vel02_E4_01.wav': '1a2411d8014c231be61d1b651e7e1416d069ec62426fa6398af29db824fbd143',
    'INSGuitarSteel_StringHighE_Vel03_E4_01.wav': '8854083c8b908b294284152bc062d51897a1245b84e166d300c63e22a0085f36',
    'INSGuitarSteel_StringHighE_Vel01_Fs4_01.wav': 'a5d8e23cfa2e109809aeda782b835c6667c10a82ed129caa15b382f5b489a3ca',
    'INSGuitarSteel_StringHighE_Vel02_Fs4_01.wav': '893bcb1a5f547da6d5256190560bf6670e43c638cfe487aacbca6bb1c638c01b',
    'INSGuitarSteel_StringHighE_Vel03_Fs4_01.wav': 'c9d9caeb4a4a721525b416e48ff8f88e6cb665ed554765b5beb60dc6ea2c96d0',
    'INSGuitarSteel_StringHighE_Vel01_Gs4_01.wav': '0b2fffa438b2ff9bb80ea7244a4c9bac11a6661ff76990788659479fdbb88f98',
    'INSGuitarSteel_StringHighE_Vel02_Gs4_01.wav': 'a52356714a0f4bb63d3ef3f72a30c57db589c68b8f269db70a502f85396da63b',
    'INSGuitarSteel_StringHighE_Vel03_Gs4_01.wav': '33db9de56e2d59970ad34c260948b30735eac6322780f45ec8e13ac393783f66',
    'INSGuitarSteel_StringHighE_Vel01_As4_01.wav': '75a8c58faf5f75fe1e99773b58e1bc51006d51a0e29e0d720f3d05d8449a3daa',
    'INSGuitarSteel_StringHighE_Vel02_As4_01.wav': 'bff328c5ab0486ca31ec3a25765e08bf24e2f55be77cb6278fdaa0284cc73224',
    'INSGuitarSteel_StringHighE_Vel03_As4_01.wav': 'e2be576d2ad7f1f3c4608ff1c5138b210042f658177a8fa2e00e0d5aefdee4a2',
    'INSGuitarSteel_StringHighE_Vel01_C5_01.wav': '3855175bdf21eaea5380e08c0781ffdd35208f7ad8813f277723e8312c8f25d6',
    'INSGuitarSteel_StringHighE_Vel02_C5_01.wav': 'b035f880fdcc0672b4c7791d44b058eff252a652bc138bbb87594d3770ce1164',
    'INSGuitarSteel_StringHighE_Vel03_C5_01.wav': '429eea7d8cf4d99134816da48ad4ba9f06c186009411d64cc1b28477ec11bc04',
    'INSGuitarSteel_StringHighE_Vel01_D5_01.wav': '51f8b43c0a02f7cb2cd352a2b8706a1e2321a1ce8c1808778bf30875d41b9f10',
    'INSGuitarSteel_StringHighE_Vel02_D5_01.wav': 'c209c24c75857370fb74e879d2ab9f4df3a4ef35a06e438d26347b46ca648805',
    'INSGuitarSteel_StringHighE_Vel03_D5_01.wav': '78262443669c749f21906dcf03b4222ec8bbbb13ef0b41b1808c79694dba0ea0',
    'INSGuitarSteel_StringHighE_Vel01_E5_01.wav': '3aeb72e4fb7da282e99593435af789f4df8c3bf601ad498be49f99ea68eada75',
    'INSGuitarSteel_StringHighE_Vel02_E5_01.wav': '2e093d884f80ef8ce004d06c0de3fa6afeeb399ee6f1f48209b6b0d24623431e',
    'INSGuitarSteel_StringHighE_Vel03_E5_01.wav': '4e707697bdce239ae2c1458a6f6f8d51b3ab37c808b205166816211b03219d35',
    'INSGuitarSteel_StringHighE_Vel01_Fs5_01.wav': '8215be9a1232bbc1beb53a29ccfe8381986a7add0a51958d0fa5d2a2ccb019cd',
    'INSGuitarSteel_StringHighE_Vel02_Fs5_01.wav': 'd0a673f975144061da4de607831238280000c1804c9b7b9ba4edfd9eed197239',
    'INSGuitarSteel_StringHighE_Vel03_Fs5_01.wav': 'dca25927be79fbe33bbee90adea17ea74ad4f93d525bcada7d55fd170a7ac317',
    'INSGuitarSteel_StringHighE_Vel01_Gs5_01.wav': '95d734c3d7858cadf56eff2b627f4e45f7edad4e93717fda3c460fa54a098786',
    'INSGuitarSteel_StringHighE_Vel02_Gs5_01.wav': 'a43fc1a119655149c7bcf503d9ad772e81bafb2ac537cba686088fcf4c0fba9c',
    'INSGuitarSteel_StringHighE_Vel03_Gs5_01.wav': '29a40c4086458f9583b7baff30cb47eb2f864895f296739d2a4f2a7bcb260589',
    'INSGuitarSteel_StringHighE_Vel01_As5_01.wav': '5dcc31a753e4ef8ac6b2d663709c5eb1326f70b8b0c565a6fb4b6f0b8ae93091',
    'INSGuitarSteel_StringHighE_Vel02_As5_01.wav': 'd5c218373a4bd7e3c7b192da09dbcba3694ab971eb550b40e601570a07a84bab',
    'INSGuitarSteel_StringHighE_Vel03_As5_01.wav': '74bb39127e4831f71e19ec3611a064739abb757288c14bf7474f48326ff39dfe',
    'INSGuitarSteel_StringHighE_Vel01_C6_01.wav': 'bb523a0fb0149fb5adfe2590cc6aa8c90a7fdaff666be3fa9e511173cd7e15fc',
    'INSGuitarSteel_StringHighE_Vel02_C6_01.wav': '761b66943373f523aeef62485b1f1a91844b47867812993e8438e8b42a2087ab',
    'INSGuitarSteel_StringHighE_Vel03_C6_01.wav': 'aaf6d88e13db07f3fd930cd382e4f3773ff3e8aa254e04cb0ee99c75278b70b2',
  },
};
