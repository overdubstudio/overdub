// Stretching in a Worker (engine/stretcher.js starts it as a module worker). In: { id, sr, channels, points }; out:
// { id, channels } or { id, error }.
import { stretch } from './stretch.js';

self.onmessage = (e) => {
  const { id, sr, channels, points } = e.data || {};
  try {
    const out = stretch({ sr, channels }, points);
    self.postMessage({ id, channels: out }, out.map((x) => x.buffer));
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
