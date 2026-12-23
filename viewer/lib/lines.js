// The lines of one lot, in speaking order, as the page shows them. The chat, the panel of what
// is going on and the reading time all take them from here, so the words that are counted are
// the words that are read. The reading time also counts the notes that a lot brings
// (lib/notes.js).

import { cardNotes, firstLots, pledgeNote } from './notes.js';
import { READING } from './script.js';
import { STR } from './strings.js';

/** The phases of an action, and of a monologue, that belong to the bidding. */
export const BID_PHASES = new Set(['english_init', 'english_revise', 'dutch', 'sealed']);

/**
 * The pledges that `seat` made on earlier lots about this one, in the order of their making:
 * [{text, violated}]. `text` is the line, led by the lot it was made on, and `violated` whether
 * the replay says that the seat did not keep it, which the page tells no sooner than a breach of
 * a pledge of the lot itself.
 */
export function earlierPledges(model, lot, seat) {
  const quoted = (no) => `「${model.codename(no)}」`;
  return model.pledges
    .filter((p) => p.seat === seat && p.lot < lot.lot && p.pledge?.lot === lot.lot)
    .sort((a, b) => a.seq - b.seq)
    .map((p) => ({ text: STR.stage.earlierPledge(p.lot, STR.stage.pledge(p.pledge, quoted)), violated: p.outcome === 'violated' }));
}

/**
 * [{seat, name, silent, text, pledge, earlier, thought, guess, bids}] for the lines of a lot.
 *   text     the public line; STR.stage.silent (and silent true) for a seat that said nothing
 *   pledge   the text of the pledge under the line, or null
 *   earlier  the pledges of the seat from earlier lots about this one (earlierPledges): the panel
 *            puts them under the line, the public channel showed each on the lot it was made on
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
      earlier: earlierPledges(model, lot, talk.seat),
      thought: thought === null ? null : thought.text,
      guess: guess === null ? null : STR.lens.guess(guess.target, quoted(guess.target), guess.guess, guess.truth),
      bids: written.filter((t) => BID_PHASES.has(t.phase)).map(({ phase, text }) => ({ phase, text })),
    };
  });
}

/**
 * Whether `seat` made a pledge on this lot, about this lot, and the replay says it did not keep it
 * (those made on earlier lots carry the answer in earlierPledges). The page says so once the bid
 * of the seat is on show, never before: a broken pledge tells how the seat bid.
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

/** The characters of all that stands on a row of linesOf as said aloud. */
function countLine(line) {
  return countOf(line.text, line.pledge, ...line.earlier.map((p) => p.text));
}

/**
 * How much there is to read before the hammer of a lot: {lines: [n], host, card}.
 *   lines  for each line, the characters of what was said aloud, the line, its pledge and the
 *          pledges of the seat from earlier lots about this one; in the lot where pledges come up
 *          first, the first line with a pledge of its own also counts the note on it
 *   host   the characters of the line of the host, 0 without the lens or without a line
 *   card   the characters of the labels and notes of the lot card whose words come up first in
 *          this lot, 0 without any
 * A note counts where a night watched from its start meets its word (firstLots), wherever the
 * viewer is, so that the length of a lot comes from the replay alone. What was written in private
 * is not counted: it shows once the hammer has fallen, where the page stops and the reader takes
 * the time that is needed.
 */
export function readingOf(model, lot, lens) {
  const first = firstLots(model);
  const isNew = (word) => first.get(word) === lot.lot;
  const lines = linesOf(model, lot).map(countLine);
  const at = isNew('pledge') ? lot.talk.findIndex((line) => line.pledge !== null) : -1;
  if (at >= 0) lines[at] += countOf(pledgeNote(lot.talk[at].pledge, lot.lot));
  let card = 0;
  for (const note of cardNotes(lot)) if (isNew(note.word)) card += countOf(note.label, note.text);
  return { lines, host: lens && lot.host ? countOf(lot.host) : 0, card };
}

/**
 * Seconds a reader takes to run an eye over a line again, {seat: seconds}, for the seats that
 * spoke. While the bids are shown the panel puts up what a seat said next to what it bid, and
 * the picture rests on that seat about this long.
 */
export function glancesOf(model, lot) {
  const glances = {};
  for (const line of linesOf(model, lot)) glances[line.seat] = countLine(line) / READING.glance;
  return glances;
}
