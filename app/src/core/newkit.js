// @ts-check
// What a drum part made today starts with. A kit's first cymbals, hats, snare, kick and stroke picking are what every
// stored song without those params plays, so the params' defaults can never move; the newer ones, which measure
// closer to recorded drums, are given to a kit when it is put on a track. An old song sounds as it did; a new drum part
// gets the better drums. Pure data: test/unit/newkit.test.js holds it to the devices' own params.
//
//   newKitParams(device, given?)   the params to store for this instrument, new on a track (given wins); any other
//                                  device gets just what was given
//   kitParams(device, stored?)     a stored kit's params with the ones it leaves unset at the originals it plays: what
//                                  an agent is shown, so its copy of an old kit is one too
//
// Never for a copy of a track, a paste or an undo: those keep exactly what they had.

/** @type {Readonly<Record<string, Readonly<Record<string, number>>>>} */
export const NEW_KIT = Object.freeze({
  // AUTO on each: the acoustic characters take the new models, the machines keep their own circuits
  'core.drums': Object.freeze({ hat_model: 4, cym_model: 3, snare_voice: 4, kick_voice: 2 }),
  // PLATES hats, FDN cymbals, the WARM snare, the NATURAL kick
  'core.drumroom': Object.freeze({ hat_model: 1, cym_model: 1, snare_model: 1, kick_model: 1 }),
  // no recorded stroke twice running
  'core.drumkit': Object.freeze({ strokes: 1 }),
});

/**
 * @param {string | null | undefined} device
 * @param {Record<string, any> | null} [given]
 * @returns {Record<string, any>}
 */
export function newKitParams(device, given = null) {
  const own = device && Object.hasOwn(NEW_KIT, device) ? NEW_KIT[device] : null;
  return { ...own, ...given };
}

/**
 * @param {string | null | undefined} device
 * @param {Record<string, any> | null} [stored]
 * @returns {Record<string, any>}
 */
export function kitParams(device, stored = null) {
  const own = device && Object.hasOwn(NEW_KIT, device) ? NEW_KIT[device] : {};
  return { ...stored, ...Object.fromEntries(Object.keys(own).map((k) => [k, stored?.[k] ?? 0])) };
}
