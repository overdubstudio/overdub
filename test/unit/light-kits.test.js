// The light kits a phone plays: who gets them (kernel/light.js), what the registry does with a device's `light` files, and
// how tools/kits/light.js cuts one from a full kit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhone } from '../../app/src/kernel/light.js';
import { decodeOdk, encodeOdk } from '../../app/src/kernel/odk.js';
import { buildLight, spread } from '../../tools/kits/light.js';
import MAIN, { MAINROOM_HASH } from '../../app/src/devices/builtin/mainroom.js';
import RED, { REDLIGHT_HASH } from '../../app/src/devices/builtin/redlight.js';

const win = ({ coarse = false, w = 1440, h = 900, memory, search = '' }) => ({
  matchMedia: () => ({ matches: coarse }),
  screen: { width: w, height: h },
  navigator: { deviceMemory: memory },
  location: { search },
});

test('a phone gets the light kits; so does an iPad; a computer, a tablet with room and Node get the full ones', () => {
  assert.equal(isPhone(win({ coarse: true, w: 390, h: 844 })), true);
  assert.equal(isPhone(win({ coarse: true, w: 932, h: 430 })), true, 'on its side');
  assert.equal(isPhone(win({})), false);
  assert.equal(isPhone(win({ w: 500, h: 500 })), false, 'a small window with a mouse');
  assert.equal(isPhone(win({ coarse: true, w: 1024, h: 1366 })), true, 'an iPad, which says nothing of its memory');
  assert.equal(
    isPhone({ ...win({ w: 1366, h: 1024 }), navigator: { platform: 'MacIntel', maxTouchPoints: 5 } }),
    true,
    'an iPad with a trackpad',
  );
  assert.equal(isPhone({ ...win({}), navigator: { platform: 'MacIntel', maxTouchPoints: 0 } }), false, 'a Mac');
  assert.equal(isPhone(win({ coarse: true, w: 800, h: 1280, memory: 8 })), false);
  assert.equal(isPhone(win({ coarse: true, w: 800, h: 1280, memory: 4 })), true);
  assert.equal(isPhone(win({ coarse: true, w: 390, h: 844, search: '?kits=full' })), false);
  assert.equal(isPhone(win({ search: '?kits=light' })), true);
  assert.equal(isPhone(undefined), false);
  assert.deepEqual([MAIN.data.kit, RED.data.kit], [MAINROOM_HASH, REDLIGHT_HASH]);
});

test('a light kit keeps the softest and hardest strokes, every microphone, and fades what it cuts', async () => {
  assert.deepEqual(spread(10, 4), [0, 3, 6, 9]);
  assert.deepEqual(spread(3, 5), [0, 1, 2]);
  const samples = [];
  for (let s = 0; s < 6; s++)
    for (const stem of ['close', 'over'])
      samples.push({
        id: `snare.${s}.${stem}`,
        piece: 'snare',
        stem,
        s,
        v: 20 * s + 10,
        lv: -s,
        gain: 0,
        ch: [new Int16Array(1000).fill(1000), new Int16Array(1000)],
      });
  const full = encodeOdk({ name: 'T', sr: 1000, bits: 16, channels: 2, meta: { changes: 'x' }, samples });
  const recipe = { name: 'T', light: { keep: { snare: 3 }, tail: { '*': { close: 0.5, over: 2 } } } };
  const a = await buildLight(recipe, async () => full);
  assert.equal((await buildLight(recipe, async () => full)).hash, a.hash);
  const kit = decodeOdk(a.bytes);
  assert.deepEqual(
    kit.samples.map((x) => `${x.s} ${x.stem} ${x.v} ${x.frames}`),
    ['0 close 10 500', '0 over 10 1000', '1 close 70 500', '1 over 70 1000', '2 close 110 500', '2 over 110 1000'],
  );
  const c = kit.samples[0].ch[0];
  assert.equal(c[299], 1000);
  assert.ok(c[400] < 300 && c[499] < 5);
  assert.equal(kit.samples[1].ch[0][999], 1000, 'nothing cut, nothing faded');
});
