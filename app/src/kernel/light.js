// @ts-check
// Which version of a big sampled kit this browser plays. A device may name a second set of files, `light` (Main Room and
// Red Light: fewer strokes and shorter tails, tools/kits/light.js), and a phone gets it in place of `data`, whoever made
// the song: a phone's browser closes a tab that holds too much. The song names the device and never the files, so the same
// song has the full kit on a computer. devices/registry.js makes the choice once, as each device is defined; an export
// from here says so (ui/export.js, lightKits).
//
//   isPhone(win)   a finger for a pointer and a screen whose short side is under 600 px, or a touch screen that says it has
//                  4 GB of memory or less (Android tablets; Safari doesn't say). ?kits=light and ?kits=full in the address
//                  settle it, for a test or for a phone that can take the full one
//   LIGHT          what this browser is. Node has no window, so the canonical render is always the full kit

/** @param {any} win */
export function isPhone(win) {
  try {
    if (!win || typeof win.matchMedia !== 'function') return false;
    const asked = new URLSearchParams(win.location?.search || '').get('kits');
    if (asked === 'light' || asked === 'full') return asked === 'light';
    if (!win.matchMedia('(pointer: coarse)').matches) return false;
    const { width = 0, height = 0 } = win.screen || {};
    const memory = win.navigator?.deviceMemory;
    return Math.min(width, height) < 600 || (typeof memory === 'number' && memory <= 4);
  } catch {
    return false;
  }
}

export const LIGHT = isPhone(/** @type {any} */ (globalThis).window);
