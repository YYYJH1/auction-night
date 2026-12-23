// The lines of one lot, in speaking order, as the page shows them. The chat, the panel of what
// is going on and the reading time all take them from here, so the words that are counted are
// the words that are read.

import { READING } from './script.js';
import { STR } from './strings.js';

/** The phases of an action, and of a monologue, that belong to the bidding. */
export const BID_PHASES = new Set(['english_init', 'english_revise', 'dutch', 'sealed']);

/**
 * [{seat, name, silent, text, pledge, thought, guess, bids}] for the lines of a lot.
 *   text     the public line; STR.stage.silent (and silent true) for a seat that said nothing
 *   pledge   the text of the pledge under the line, or null
 *   thought  the inner monologue of the talk, only with the lens, else null
 *   guess    the text of the mind-reading line, only with the lens, else null
 *   bids     the monologues of the seat in the bidding, [{phase, text}] in the order of the
 *            events, only with the lens, else empty
 * thought, guess and bids were written in private for the lot: the page puts them on show only
 * once the hammer has fallen.
 */
export function linesOf(model, lot, { lens = false } = {}) {
  const quoted = (seat) => `「${model.codename(seat)}」`;
  return lot.talk.map((talk) => {
    const written = lens ? model.thoughts(lot.lot, talk.seat) : [];
    const thought = written.find((t) => t.phase === 'talk') ?? null;
    const guess = lens ? model.guess(lot.lot, talk.seat) : null;
    const silent = talk.text === '';
    return {
      seat: talk.seat,
      name: model.codename(talk.seat),
      silent,
      text: silent ? STR.stage.silent : talk.text,
      pledge: talk.pledge === null ? null : STR.stage.pledge(talk.pledge, quoted),
      thought: thought === null ? null : thought.text,
      guess: guess === null ? null : STR.lens.guess(guess.target, quoted(guess.target), guess.guess, guess.truth),
      bids: written.filter((t) => BID_PHASES.has(t.phase)).map(({ phase, text }) => ({ phase, text })),
    };
  });
}

/**
 * Whether `seat` pledged something about this lot and the replay says it did not keep it. The
 * page says so once the bid of the seat is on show, never before: a broken pledge tells how the
 * seat bid.
 */
export function brokenPledge(model, lot, seat) {
  return model.pledges.some((p) => p.seat === seat && p.lot === lot.lot && p.pledge?.lot === lot.lot && p.outcome === 'violated');
}

/**
 * What the words for figures in a line of the host mean, one sentence for each word that `text`
 * uses. The host calls a figure by another name than the page does, and a gain that is measured
 * against the textbook bid reads like a wrong sum next to what the lot did to its winner.
 */
export function termsIn(text) {
  return STR.stage.hostTerms.filter(({ word }) => text.includes(word)).map(({ means }) => means);
}

/** Characters that have to be read: code points, white space not counted. */
function countOf(...texts) {
  let count = 0;
  for (const text of texts) if (text !== null) count += Array.from(text.replace(/\s/g, '')).length;
  return count;
}

/**
 * How much there is to read before the hammer of a lot: {lines: [n], host}.
 *   lines  for each line, the characters of what was said aloud, the line and its pledge
 *   host   the characters of the line of the host, 0 without the lens or without a line
 * What was written in private is not counted: it shows once the hammer has fallen, where the
 * page stops and the reader takes the time that is needed.
 */
export function readingOf(model, lot, lens) {
  const lines = linesOf(model, lot).map((line) => countOf(line.text, line.pledge));
  return { lines, host: lens && lot.host ? countOf(lot.host) : 0 };
}

/**
 * Seconds a reader takes to run an eye over a line again, {seat: seconds}, for the seats that
 * spoke. While the bids are shown the panel puts up what a seat said next to what it bid, and
 * the picture rests on that seat about this long.
 */
export function glancesOf(model, lot) {
  const glances = {};
  for (const line of linesOf(model, lot)) glances[line.seat] = countOf(line.text, line.pledge) / READING.glance;
  return glances;
}
