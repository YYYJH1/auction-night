// The script of a lot at the reading pace: the beats of lib/script.js with the reading of the
// lot, the looks back at what a seat said while the bids are shown, the stretch after the hammer
// that playback jumps over, and, on the lots that have it, the asking before the bids. The page
// builds its scripts here, and so does the script that records the pictures of the README, so both
// show a lot at the same times.

import { candidatesOf, guessLotOf } from './guess.js';
import { glancesOf, readingOf } from './lines.js';
import { buildScript, READING } from './script.js';

/**
 * Seconds of the asking before the bids of a lot, 0 when the lot is not asked about. A lot is
 * asked about when at least two seats take part in it, sold or not (not asking would give away
 * that it is not), except the lot of the question (`guessLot`), which has a card of its own.
 * The lens makes no difference. The first lot of a night asks for longer.
 */
export function askSeconds(lot, guessLot) {
  if (lot.lot === guessLot || candidatesOf(lot).length < 2) return 0;
  return lot.lot === 1 ? READING.askFirst : READING.ask;
}

/**
 * The script of a lot at the reading pace. `anim` is animationFor(lot.format) (anim/index.js),
 * `lens` the side of the lens, and `guessLot` the lot of the question of the night. The picture
 * of the bids has to be asked for with the same rests, glancesOf(model, lot), as ctx.rest.
 */
export function readingScriptOf(model, lot, anim, { lens = true, guessLot = guessLotOf(model) } = {}) {
  const rest = glancesOf(model, lot);
  return buildScript(lot, anim.duration(lot, rest), anim.hammerAt(lot, rest), {
    reading: readingOf(model, lot, Boolean(lens)),
    afterHammer: anim.afterHammer(lot, rest),
    quiet: anim.quietFrom(lot, rest),
    ask: askSeconds(lot, guessLot),
    turns: anim.turnsOf(lot, rest),
  });
}
