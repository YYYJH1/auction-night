// The words that the page explains beside the lot on show, the first time each of them comes up:
// the tier and the six formats on the lot card, the pledge under a line of the talk, and the
// reading of another purse after the hammer. A word is 'tier', 'tier-box', the key of a format,
// 'pledge' or 'reading'. The tier of a blind box is a word of its own, 'tier-box': the box can be
// worth more than that, so its sentence says something else, and a viewer who has read the one on
// 'tier' still meets it. These are pure functions: which sentence a lot gets for a word, when a
// word is met and whether its note shows, and in which lot each word first comes up in a night.
// On a page of one column the notes of the lot card do not stay up by themselves once the talk
// begins, in a lot where each of them that came up by itself has had its time to be read
// (firstLots, ui/stage.js).
//
// What a viewer has met is kept by the stage for as long as the page shows the night. It is not
// written into the address or anywhere else.

import { formatTitle, isFormat } from './format.js';
import { STR } from './strings.js';

/** The media query under which the style sheet lays the page out in one column, as on a phone. */
export const ONE_COLUMN = '(max-width: 860px)';

/** No word met and none opened: `first` maps a word to the lot that met it, `open` holds those
 * that the viewer opened. */
export function newNotes() {
  return { first: new Map(), open: new Set() };
}

/** Remember that lot `lotNo` is where `word` came up, unless it came up before. */
export function meet(notes, word, lotNo) {
  if (!notes.first.has(word)) notes.first.set(word, lotNo);
}

/**
 * Whether the note of `word` shows on lot `lotNo`: when the viewer has opened it, and in the lot
 * that met the word first. `lead` is false where a note shows only when it was opened.
 */
export function isOpen(notes, word, lotNo, lead = true) {
  return notes.open.has(word) || (lead && notes.first.get(word) === lotNo);
}

/**
 * A press on the button of `word`. A note that shows is closed, and does not come back by itself
 * in this lot. One that does not show is opened, and stays open from lot to lot until it is
 * pressed again.
 */
export function press(notes, word, lotNo, lead = true) {
  if (!isOpen(notes, word, lotNo, lead)) {
    notes.open.add(word);
    return;
  }
  notes.open.delete(word);
  // There is no lot 0, so a word closed where it was met shows by itself nowhere.
  if (notes.first.get(word) === lotNo) notes.first.set(word, 0);
}

/**
 * The notes of the card of a lot, in the order of its labels: [{word, label, text}]. A lot
 * without a tier in the catalogue, or with a format that the viewer does not know, has none
 * for it.
 */
export function cardNotes(lot) {
  const notes = [];
  const tier = lot.item?.tier ?? null;
  if (tier !== null) {
    const box = lot.format === 'blind_box';
    const text = box ? STR.notes.tierBox(tier) : STR.notes.tier(tier);
    notes.push({ word: box ? 'tier-box' : 'tier', label: STR.stage.tier(tier), text });
  }
  if (isFormat(lot.format)) notes.push({ word: lot.format, label: formatTitle(lot.format), text: STR.notes.formats[lot.format] });
  return notes;
}

/** The words that come up in a lot: those of its card, and 'pledge' when a line of it has one. */
export function wordsOf(lot) {
  const words = cardNotes(lot).map((note) => note.word);
  if (lot.talk.some((line) => line.pledge !== null)) words.push('pledge');
  return words;
}

/**
 * The lot in which each word of a card, and the pledge, comes up first when the night is watched
 * from its start: a Map from the word to the lot number. 'tier' and 'tier-box' each have their
 * own, so the first blind box explains its tier even after other lots have explained theirs. The
 * reading pace gives the time to read a note in these lots, whichever lots a viewer goes to, so
 * that the length of a lot comes from the replay alone, and a note that comes up in another lot
 * has had no time given to it. The reading of a purse shows after the hammer, where the page
 * stops, and needs no time.
 */
export function firstLots(model) {
  const first = new Map();
  for (const lot of model.lots) {
    for (const word of wordsOf(lot)) if (!first.has(word)) first.set(word, lot.lot);
  }
  return first;
}

/** The sentence under a pledge made on lot `lotNo`: it goes by the lot the pledge is about. */
export function pledgeNote(pledge, lotNo) {
  if (pledge.lot === lotNo) return STR.notes.pledge;
  return pledge.lot > lotNo ? STR.notes.pledgeLater(pledge.lot) : STR.notes.pledgeAny;
}

/** The sentence under a reading of a purse, {guess, truth} as the replay has them. */
export function readingNote({ guess, truth }) {
  return STR.notes.reading(guess === null || truth === null ? null : Math.abs(guess - truth));
}
