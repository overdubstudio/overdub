// The Node renderer's stems (engine/node/render.js): a render that reads tracks back from an earlier one gives the
// samples a fresh render gives, bit for bit, after each kind of change; and a changed track is rendered again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../../app/src/engine/node/io.js';
import { renderSong } from '../../app/src/engine/node/render.js';
import { loadTask, startSong } from '../../tools/bench/score.js';

test('stems: the same samples as a fresh render, after every kind of change', () => {
  const song = startSong(loadTask('mix-master-loudness'));
  const range = { from: 14, to: 18, tail: 0.25 };
  const stems = new Map();
  const same = (p, what, opts = {}) =>
    assert.equal(
      sha256(renderSong(p, { ...range, ...opts, stems })),
      sha256(renderSong(p, { ...range, ...opts })),
      what,
    );
  const edit = (fn) => {
    const p = structuredClone(song);
    fn(p, (name) => p.tracks.find((t) => t.name === name));
    return p;
  };
  same(song, 'the first render');
  const kept = stems.size;
  assert.ok(kept >= 4, `the tracks are kept (${kept})`);
  same(song, 'the same song again');
  same(
    edit((_, t) => Object.assign(t('Keys'), { gain: -7, pan: 0.4 })),
    'a fader and a pan',
  );
  same(
    edit((p) => {
      p.master.gain = 3;
    }),
    'the master',
  );
  same(
    edit((_, t) => {
      t('Kick').mute = true;
    }),
    'a mute',
  );
  same(song, 'one track alone', { tracks: ['Bass'] });
  assert.equal(stems.size, kept, 'none of those rendered a track again');
  same(
    edit((_, t) => {
      t('Bass').clips[0].notes[0].p += 1;
    }),
    'a note',
  );
  same(
    edit((p) => {
      p.tempo += 5;
    }),
    'the tempo',
  );
  same(song, 'another range', { from: 0, to: 4 });
  assert.ok(stems.size > kept, 'those did');
});
