// The script of one lot: what is on screen at each moment.
//
// A lot plays as a row of beats on one clock, in seconds at normal speed: the lot card, one
// beat per chat line, the bid animation, the host line, a short rest. `stateAt(script, t)`
// is a pure function of the script and the time, so scrubbing, pausing and deep links need
// no stored progress. The length of the bid animation comes from the animation itself.
//
// There are two paces. The default one is that of the three-minute version: a beat per line,
// as long as the length of the line says, within narrow bounds. With `reading` (lib/lines.js)
// the lot is paced for someone who reads it: a line stays as long as its words need, the lot card
// stays longer in the lot where a night watched from its start first meets a word of the card (a
// lot opened from a link keeps its pace), and the hammer is a moment to stop at. At that pace the
// lot may also have a beat before the bids in which the audience is asked who will take it
// (lib/pace.js says which lots do), and playback goes over a stretch after the hammer in which
// nothing new happens.

import { clamp } from './safe.js';

export const BEATS = Object.freeze({
  card: 1.2, // the lot card on its own
  talkBase: 1.1, // reading time of a chat line: base plus a share per character
  talkPerChar: 0.045,
  talkMin: 1.5,
  talkMax: 4.2,
  host: 2.6,
  tail: 0.9,
});

export const READING = Object.freeze({
  perSecond: 9, // characters read in a second at normal speed
  base: 0.6, // seconds for the eye to find what is new
  least: 1.5,
  most: 18, // no single hold is longer, so that an unusually long replay cannot stall the page
  glance: 18, // characters in a second when a line that was already read is run over again
  ask: 6, // seconds in which the audience is asked who will win, before the bids
  askFirst: 12, // the same on the first lot, where the viewer finds out what is asked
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
 * (animationFor(format).afterHammer(lot)), and `quiet` the second from which nothing new shows
 * until then (animationFor(format).quietFrom(lot)). `ask`, when above 0, is the length in seconds
 * of the beat between the last line and the bids in which the audience is asked. `turns`, when
 * given, is {seat: seconds of the bid animation} at which the price of a seat begins to show
 * (animationFor(format).turnsOf(lot)).
 * Returns {beats, duration, askAt, bidStart, bidSeconds, hostStart, hasHost, hammerAt, stopAt,
 * resumeAt, quietAt, turnAt}, where askAt is the start of the asking (null without it), hammerAt
 * the hammer on the clock of the lot, stopAt the moment at which playback holds for it (null
 * without a hammer), resumeAt the moment at which it goes on, quietAt the moment from which
 * playback jumps over to resumeAt (null when there is no such stretch), and turnAt the moments of
 * `turns` on the clock of the lot, {seat: seconds}, empty without it.
 */
export function buildScript(lot, bidSeconds, hammerOffset = null, { reading = null, afterHammer = null, quiet = null, ask = 0, turns = null } = {}) {
  const beats = [];
  let at = 0;
  const push = (kind, length, extra = {}) => {
    beats.push({ kind, start: at, end: at + length, ...extra });
    at += length;
  };
  push('card', reading?.card > 0 ? Math.max(BEATS.card, readSeconds(reading.card)) : BEATS.card);
  lot.talk.forEach((line, index) => {
    const seconds = reading === null ? talkSeconds(line.text) : readSeconds(reading.lines[index]);
    push('talk', seconds, { index, seat: line.seat });
  });
  const askAt = ask > 0 ? at : null;
  if (askAt !== null) push('ask', ask);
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
  let hammerAt = null;
  if (Number.isFinite(hammerOffset)) {
    const offset = clamp(hammerOffset, 0, bidSeconds);
    hammerAt = bidStart + offset;
    // The sum can round down by a hair, and the animation, which is handed the time less
    // bidStart, would not show the hammer at that moment yet. The link of a highlight lands on
    // this very moment in the reading pace, where another hair puts the hammer there.
    if (reading !== null && hammerAt - bidStart < offset) hammerAt += 1e-9;
  }
  const stopAt = hammerAt === null ? null : Math.min(hammerAt + AFTER_THE_HAMMER, hostStart);
  // Without an earlier new thing the page goes on with the host.
  let resumeAt = hostStart;
  if (Number.isFinite(afterHammer) && afterHammer < bidSeconds) {
    const after = Math.max(afterHammer, 0);
    resumeAt = bidStart + after;
    // As with the hammer, a sum that rounds down would leave the animation just short of it.
    if (resumeAt - bidStart < after) resumeAt += 1e-9;
  }
  let quietAt = null;
  if (Number.isFinite(quiet)) {
    const from = clamp(quiet, 0, bidSeconds);
    let start = bidStart + from;
    if (start - bidStart < from) start += 1e-9;
    // A stretch as short as the error of a sum is none.
    if (resumeAt - start > 1e-6) quietAt = start;
  }
  const turnAt = {};
  for (const [seat, turn] of Object.entries(turns ?? {})) {
    const offset = clamp(turn, 0, bidSeconds);
    let moment = bidStart + offset;
    // As with the hammer, a sum that rounds down would leave the animation just short of it.
    if (moment - bidStart < offset) moment += 1e-9;
    turnAt[seat] = moment;
  }
  return { beats, duration: at, askAt, bidStart, bidSeconds, hostStart, hasHost, hammerAt, stopAt, resumeAt, quietAt, turnAt };
}

/**
 * The moments before the bids at which the panel takes up something new: the first line of the
 * talk and the asking, as far as the script has them.
 */
export function panelMoments(script) {
  const first = script.beats.find((beat) => beat.kind === 'talk')?.start ?? null;
  return [first, script.askAt].filter((at) => at !== null);
}

/**
 * What is on screen at time t: {t, duration, talks, speaker, ask, bidT, hostShown, done}.
 * `ask` is null outside the beat of the asking, else {left}, the share of that beat that is
 * still to come, from 1 down to 0.
 */
export function stateAt(script, t) {
  const at = clamp(Number.isFinite(t) ? t : 0, 0, script.duration);
  const talks = script.beats
    .filter((beat) => beat.kind === 'talk')
    .map((beat) => ({
      index: beat.index,
      seat: beat.seat,
      shown: at >= beat.start,
      speaking: at >= beat.start && at < beat.end,
    }));
  const bidding = at >= script.bidStart;
  const asking = script.askAt !== null && at >= script.askAt && !bidding;
  return {
    t: at,
    duration: script.duration,
    talks,
    speaker: talks.find((x) => x.speaking)?.seat ?? null,
    ask: asking ? { left: (script.bidStart - at) / (script.bidStart - script.askAt) } : null,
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
  return Math.abs(before - after) < 1e-9 ? is.start + offset : is.start + (offset / before) * after;
}
