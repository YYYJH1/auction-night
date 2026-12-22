// The script of one lot: what is on screen at each moment.
//
// A lot plays as a row of beats on one clock, in seconds at normal speed: the lot card, one
// beat per chat line, the bid animation, the host line, a short rest. `stateAt(script, t)`
// is a pure function of the script and the time, so scrubbing, pausing and deep links need
// no stored progress. The length of the bid animation comes from the animation itself.
//
// There are two paces. The default one is that of the three-minute version: a beat per line,
// as long as the length of the line says, within narrow bounds. With `reading` (lib/lines.js)
// the lot is paced for someone who reads it: a line stays as long as its words need, the public
// line first and then what is under it, and the hammer is a moment to stop at.

import { clamp } from './safe.js';

export const BEATS = Object.freeze({
  card: 1.2, // the lot card on its own
  talkBase: 1.1, // reading time of a chat line: base plus a share per character
  talkPerChar: 0.045,
  talkMin: 1.5,
  talkMax: 4.2,
  thoughtDelay: 0.35, // an inner monologue appears this long after the line it belongs to
  host: 2.6,
  tail: 0.9,
});

export const READING = Object.freeze({
  perSecond: 9, // characters read in a second at normal speed
  base: 0.6, // seconds for the eye to find what is new
  least: 1.5,
  most: 18, // no single hold is longer, so that an unusually long replay cannot stall the page
});

// The page stops at the hammer a moment after it falls, so that a float error cannot leave the
// verdict out of the picture. The blind box stays shut: it opens much later.
const AFTER_THE_HAMMER = 0.02;

/** Seconds a chat line stays the centre of attention. */
export function talkSeconds(text) {
  const length = Array.from(String(text)).length;
  return clamp(BEATS.talkBase + BEATS.talkPerChar * length, BEATS.talkMin, BEATS.talkMax);
}

/** Seconds needed to read `chars` characters at normal speed. */
export function readSeconds(chars) {
  return clamp(READING.base + chars / READING.perSecond, READING.least, READING.most);
}

/**
 * Lay out the beats of a lot. `bidSeconds` is the length of its bid animation, and `hammerOffset`
 * the second of that animation at which the hammer falls (animationFor(format).hammerAt(lot));
 * without it the script does not know when the hammer falls and `hammerAt` is null.
 * With `reading` (readingOf in lib/lines.js) the lot is paced for reading, see the head of this
 * file. `afterHammer` is the second of the bid animation at which the next new thing shows
 * (animationFor(format).afterHammer(lot)).
 * Returns {beats, duration, bidStart, bidSeconds, hostStart, hasHost, hammerAt, stopAt,
 * resumeAt}, where hammerAt is the hammer on the clock of the lot, stopAt the moment at which
 * playback holds for it (null without a hammer) and resumeAt the moment at which it goes on. A
 * talk beat of the reading pace has `thoughtAt`, the moment at which the monologue under the
 * line shows, or null when the line has none.
 */
export function buildScript(lot, bidSeconds, hammerOffset = null, { reading = null, afterHammer = null } = {}) {
  const beats = [];
  let at = 0;
  const push = (kind, length, extra = {}) => {
    beats.push({ kind, start: at, end: at + length, ...extra });
    at += length;
  };
  push('card', BEATS.card);
  lot.talk.forEach((line, index) => {
    if (reading === null) {
      push('talk', talkSeconds(line.text), { index, seat: line.seat });
      return;
    }
    // Read what was said aloud first, then what was thought.
    const { open, inner } = reading.lines[index];
    const aloud = readSeconds(open);
    const more = inner > 0 ? Math.min(inner / READING.perSecond, READING.most) : 0;
    push('talk', aloud + more, { index, seat: line.seat, thoughtAt: inner > 0 ? at + aloud : null });
  });
  const bidStart = at;
  push('bid', bidSeconds);
  const hostStart = at;
  let hasHost = Boolean(lot.host);
  let hostSeconds = hasHost ? BEATS.host : 0;
  if (reading !== null) {
    hasHost = reading.host > 0;
    const seconds = Math.min(Math.max(BEATS.host, READING.base + reading.host / READING.perSecond), READING.most);
    hostSeconds = hasHost ? seconds : 0;
  }
  push('host', hostSeconds);
  push('tail', BEATS.tail);
  const hammerAt = Number.isFinite(hammerOffset) ? bidStart + clamp(hammerOffset, 0, bidSeconds) : null;
  const stopAt = hammerAt === null ? null : Math.min(hammerAt + AFTER_THE_HAMMER, hostStart);
  // Without an earlier new thing the page goes on with the host.
  let resumeAt = hostStart;
  if (Number.isFinite(afterHammer) && afterHammer < bidSeconds) {
    const after = Math.max(afterHammer, 0);
    resumeAt = bidStart + after;
    // The sum can round down by a hair, and the animation, which is handed the time less
    // bidStart, would not be at that second yet. Another hair puts it there.
    if (resumeAt - bidStart < after) resumeAt += 1e-9;
  }
  return { beats, duration: at, bidStart, bidSeconds, hostStart, hasHost, hammerAt, stopAt, resumeAt };
}

/** What is on screen at time t. */
export function stateAt(script, t) {
  const at = clamp(Number.isFinite(t) ? t : 0, 0, script.duration);
  const talks = script.beats
    .filter((beat) => beat.kind === 'talk')
    .map((beat) => ({
      index: beat.index,
      seat: beat.seat,
      shown: at >= beat.start,
      thought: at >= (beat.thoughtAt ?? beat.start + BEATS.thoughtDelay),
      speaking: at >= beat.start && at < beat.end,
    }));
  const bidding = at >= script.bidStart;
  return {
    t: at,
    duration: script.duration,
    talks,
    speaker: talks.find((x) => x.speaking)?.seat ?? null,
    bidT: bidding ? Math.min(at - script.bidStart, script.bidSeconds) : null,
    hostShown: script.hasHost && at >= script.hostStart,
    done: at >= script.duration,
  };
}

/**
 * The moment of script `to` that is the moment `t` of script `from`: the two are scripts of one
 * lot, with the same beats of different lengths (switching the lens changes how much there is
 * to read). A beat of the same length keeps the offset as it is, without a product or a
 * quotient that could move it; another beat keeps the share of the beat that had passed.
 */
export function sameMoment(from, to, t) {
  const at = clamp(Number.isFinite(t) ? t : 0, 0, from.duration);
  if (at >= from.duration) return to.duration;
  // A beat of no length holds no moment: the moment at its place belongs to the next one.
  const index = from.beats.findIndex((beat) => at < beat.end);
  const was = from.beats[index];
  const is = to.beats[index];
  const before = was.end - was.start;
  const after = is.end - is.start;
  const offset = at - was.start;
  // Beats that start at different times can differ in the last bit of their lengths.
  const moved = Math.abs(before - after) < 1e-9 ? is.start + offset : is.start + (offset / before) * after;
  // There and back again (the lens off and on) lands on the moment a monologue shows, not a
  // hair before it.
  return typeof is.thoughtAt === 'number' && Math.abs(moved - is.thoughtAt) < 1e-9 ? is.thoughtAt : moved;
}
