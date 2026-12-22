// The lines of one lot, in speaking order, as the page shows them. The chat, the panel of what
// is going on and the reading time all take them from here, so the words that are counted are
// the words that are read.

import { STR } from './strings.js';

/**
 * [{seat, name, silent, text, pledge, thought, guess}] for the lines of a lot.
 *   text     the public line; STR.stage.silent (and silent true) for a seat that said nothing
 *   pledge   the text of the pledge under the line, or null
 *   thought  the inner monologue, only with the lens, else null
 *   guess    the text of the mind-reading line, only with the lens, else null
 */
export function linesOf(model, lot, { lens = false } = {}) {
  const quoted = (seat) => `「${model.codename(seat)}」`;
  return lot.talk.map((talk) => {
    const thought = lens ? (model.thoughts(lot.lot, talk.seat).find((t) => t.phase === 'talk') ?? null) : null;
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
    };
  });
}

/** Characters that have to be read: code points, white space not counted. */
function countOf(...texts) {
  let count = 0;
  for (const text of texts) if (text !== null) count += Array.from(text.replace(/\s/g, '')).length;
  return count;
}

/**
 * How much there is to read in a lot: {lines: [{open, inner}], host}.
 *   open   the characters of a line and of its pledge
 *   inner  the characters of the monologue and of the mind-reading line
 *   host   the characters of the line of the host, 0 without the lens or without a line
 */
export function readingOf(model, lot, lens) {
  const lines = linesOf(model, lot, { lens }).map((line) => ({
    open: countOf(line.text, line.pledge),
    inner: countOf(line.thought, line.guess),
  }));
  return { lines, host: lens && lot.host ? countOf(lot.host) : 0 };
}
