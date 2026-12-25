// What counts as taking away on the singing sheet (app/src/agent/keep.js takenBy): on a song from a link an agent's
// change to someone's words waits for Keep; adding a line, a rename, the capo or swapping an alternate in doesn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../../app/src/core/project.js';
import { createStore } from '../../app/src/core/store.js';
import { takenBy, itemsText, installKeep } from '../../app/src/agent/keep.js';

const SAM = 'guest:sam-test';
function song() {
  const st = createStore(createProject());
  const r = st.dispatch(
    [
      { type: 'sheet.set', patch: { capo: 2, notes: 'Slow it down at the end' } },
      {
        type: 'sheet.section.add',
        section: { name: 'Verse', lines: [{ text: 'A [G]paper moon' }, { text: 'over the river' }, { text: '' }] },
      },
    ],
    { by: SAM },
  );
  assert.ok(r.ok, r.error);
  const sec = st.get().sheet.sections[0];
  const section = sec.id,
    [one, two, blank] = sec.lines.map((l) => l.id);
  const a = st.dispatch(
    { type: 'sheet.line.alts', section, line: one, alts: [{ text: 'a cardboard moon' }] },
    { by: SAM },
  );
  assert.ok(a.ok, a.error);
  return { p: st.get(), section, one, two, blank };
}
const said = (p, ops) => {
  const v = takenBy(p, ops, { by: 'claude' });
  assert.ok(v.ok, v.error);
  return v.items.length ? itemsText(v.items, () => 'Sam') : '';
};

test('words deleted or rewritten wait for Keep, and the card names them', () => {
  const { p, section, one, two } = song();
  assert.match(said(p, [{ type: 'sheet.line.remove', section, line: two }]), /^delete the line “over the river” \(Sam/);
  assert.match(
    said(p, [{ type: 'sheet.line.set', section, line: one, patch: { text: 'la la la' } }]),
    /^rewrite the line “A paper moon” \(Sam/,
  );
  assert.match(said(p, [{ type: 'sheet.section.remove', section }]), /^delete the words of Verse \(2 lines\) \(Sam/);
  assert.match(said(p, [{ type: 'sheet.set', clear: true }]), /^delete the singing sheet \(2 lines\) \(Sam/);
  assert.match(
    said(p, [{ type: 'sheet.line.alts', section, line: one, alts: null }]),
    /^delete the other line “a cardboard moon” \(Sam/,
  );
  assert.equal(said(p, [{ type: 'sheet.set', patch: { notes: 'Faster' } }]), 'rewrite the sheet’s notes');
  assert.equal(said(p, [{ type: 'sheet.set', patch: { notes: null } }]), 'delete the sheet’s notes');
});

test('what takes no words away goes straight through', () => {
  const { p, section, one, two, blank } = song();
  const fine = [
    [{ type: 'sheet.line.add', section, line: { text: 'one more' } }],
    [{ type: 'sheet.line.set', section, line: blank, patch: { text: 'a first go' } }],
    [{ type: 'sheet.line.remove', section, line: blank }],
    [{ type: 'sheet.section.set', section, patch: { name: 'Verse 1' } }],
    [{ type: 'sheet.set', patch: { capo: 4 } }],
    [{ type: 'sheet.set', patch: { notes: 'Slow it down at the end\nThen stop' } }],
    [{ type: 'sheet.line.alts', section, line: two, alts: [{ text: 'under the bridge' }] }],
    // a swap: the alternate onto the line, the line's words into the margin (as the paper's own press sends it)
    [
      { type: 'sheet.line.alts', section, line: one, alts: [{ text: 'A [G]paper moon' }] },
      { type: 'sheet.line.set', section, line: one, patch: { text: 'a cardboard moon' } },
    ],
    // the call's own section, made and taken out again
    [
      { type: 'sheet.section.add', ref: 's', section: { name: 'Bridge', lines: [{ text: 'mine' }] } },
      { type: 'sheet.section.remove', section: '$s' },
    ],
  ];
  for (const ops of fine) assert.equal(said(p, ops), '', JSON.stringify(ops));
});

// A line played from the sheet is a preview over the Voice: it cuts the clips there, so for as long as it holds, a clip
// of the song's can be gone or go by another id. The guard has to read the song itself, or a delete it can't place
// passes as one that can't apply, and then applies.
test('an agent’s delete waits for Keep while a yielding preview has the clip out', () => {
  const st = createStore(createProject());
  const made = st.dispatch({ type: 'track.add', track: { name: 'Voice', kind: 'audio' } }, { by: SAM });
  const track = made.created.track;
  const clip = { id: 'c_vox001', kind: 'audio', start: 0, length: 8, asset: 'a_vox001', name: 'voice 1' };
  assert.ok(
    st.dispatch(
      [
        { type: 'asset.add', asset: { id: 'a_vox001', name: 'v', sr: 48000, duration: 4, channels: 1 } },
        { type: 'clip.add', track, clip },
      ],
      { by: SAM },
    ).ok,
  );
  const id = st.track(track).clips[0].id;
  installKeep({ store: st, share: { listening: true } });
  let told = 0;
  const pv = st.preview({ type: 'clip.remove', track, clip: id }, { by: 'overdub', yields: () => told++ });
  assert.ok(pv.ok);
  assert.equal(st.track(track).clips.length, 0);
  const r = st.dispatch({ type: 'clip.remove', track, clip: id }, { by: 'claude' });
  assert.equal(r.held, true, r.error || 'the delete went through');
  assert.equal(told, 1);
  assert.equal(st.track(track).clips.length, 1, 'the clip is still in the song');
});
