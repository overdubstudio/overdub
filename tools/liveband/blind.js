// Blind scores: every hidden scene played by each brain under a shuffled letter, for a reader who doesn't know whose is
// whose.   node tools/liveband/blind.js OUTDIR a,b [salt] [hidden|final]   (the key to the letters goes to OUTDIR/../key.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rng } from '../../app/src/core/transforms.js';
import { final } from './final.js';
import { hidden } from './hidden.js';
import { judge } from './judge.js';
import { loadBrain, simulate, score } from './sim.js';

const [dir, names = 'brain,plain', salt = '1', set = 'hidden'] = process.argv.slice(2), list = names.split(','), key = {};
mkdirSync(dir, { recursive: true });
for (const s of (set === 'final' ? final() : hidden())) {
  const R = rng(`blind:${salt}:${s.id}`), order = list.map((n) => [R(), n]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  key[s.id] = {};
  for (let i = 0; i < order.length; i++) {
    const L = 'XYZWV'[i], run = simulate(await loadBrain(order[i]), s); key[s.id][L] = order[i];
    console.log(s.id.padEnd(12), order[i].padEnd(6), JSON.stringify(judge(run)));
    const tidy = score(run).replace(/\n {2}\(drums:.*?\)(?=\n|$)/g, '');
    writeFileSync(join(dir, `${s.id}.${L}.txt`), `${s.title}\n${s.style}, ${s.key.root} ${s.key.scale}, ${s.tempo} BPM\n${tidy}\n`);
  }
}
writeFileSync(resolve(dir, '../key.json'), JSON.stringify(key, null, 1));
