// @ts-check
// Which version of a big sampled kit this browser plays. A device may name a second set of files, `light` (Main Room and
// Red Light: fewer strokes and shorter tails, tools/kits/light.js), and a phone gets it in place of `data`, whoever made
// the song: a phone's browser closes a tab that holds too much. The song names the device and never the files, so the same
// song has the full kit on a computer. devices/registry.js makes the choice once, as each device is defined; an export
// from here says so (ui/export.js, lightKits).
//
//   isPhone(win)   a finger for a pointer, on a phone's screen (its short side under 600 px) or on a tablet, unless the
//                  tablet says it has more than 4 GB of memory. Safari never says, so an iPad is a phone here, also one
//                  with a trackpad, which calls itself a Mac. ?kits=light and ?kits=full in the address settle it for a test
//   registry.js playFull(id) swaps a device to its full files until the page is closed (the rack's "About this device").
//                  It isn't remembered: a tab that closed for want of memory comes back with the light ones
//   LIGHT          what this browser is. Node has no window, so the canonical render is always the full kit

/** @param {any} win */
export function isPhone(win) {
  try {
    if (!win || typeof win.matchMedia !== 'function') return false;
    const asked = new URLSearchParams(win.location?.search || '').get('kits');
    if (asked === 'light' || asked === 'full') return asked === 'light';
    const ipad = /^Mac/.test(win.navigator?.platform || '') && win.navigator.maxTouchPoints > 1;
    if (!ipad && !win.matchMedia('(pointer: coarse)').matches) return false;
    const { width = 0, height = 0 } = win.screen || {};
    const memory = win.navigator?.deviceMemory;
    return Math.min(width, height) < 600 || !(memory > 4);
  } catch {
    return false;
  }
}

export const LIGHT = isPhone(/** @type {any} */ (globalThis).window);
