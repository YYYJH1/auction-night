// A word with its note (lib/notes.js): the button that names the word, and the line that says
// what it means for the lot on show. The lot card, the lines of the panel and the block of what a
// seat thought have them. What is open is kept for a word and not for a button, so a press draws
// every note of the lot again. The notes of the lot card can be folded: then only those that the
// viewer opened show, and the others wait for a press. The stage folds them on a narrow page when
// the talk begins, where each of them has had its time to be read (ui/stage.js).

import { h, setAttr } from '../lib/dom.js';
import { isOpen, meet, press } from '../lib/notes.js';

/**
 * The notes of one lot. `state` is that of lib/notes.js and `lotNo` the lot on show. `auto` is
 * false in the three-minute version, which meets no word and shows a note only once it is opened.
 *
 * meet(words) says that these words have come up on the lot.
 * add({id, word, label, text, body, className, lead, folds, box}) returns {button, note}, which the
 * caller puts into the page:
 *   id         of the note; adding the same id again takes the place of the one before
 *   label      what the button says
 *   text       the sentence on the word: the note says it, and so does the hint on the button
 *   body       what stands in the note, the sentence alone when not given
 *   className  the classes of the button besides `term`
 *   lead       false where the note shows only when it was opened
 *   folds      true where fold() puts the note away if it came up by itself
 *   box        an element that holds notes only, out of the page while all of them are shut
 *
 * fold(folded) puts away, or brings back, the notes that fold and came up by themselves.
 */
export function createNotes(doc, state, lotNo, { auto = true } = {}) {
  const entries = new Map(); // by the id of the note
  let folded = false;

  /** Whether the note of an entry may show by itself now. */
  const leads = (entry) => entry.lead && !(folded && entry.folds);

  function sync() {
    const boxes = new Map();
    for (const entry of entries.values()) {
      const { word, button, note, box } = entry;
      const open = isOpen(state, word, lotNo, leads(entry));
      setAttr(button, 'aria-expanded', open);
      setAttr(note, 'hidden', !open);
      if (box !== null) boxes.set(box, open || boxes.get(box) === true);
    }
    for (const [box, open] of boxes) setAttr(box, 'hidden', !open);
  }

  return {
    meet(words) {
      if (auto) for (const word of words) meet(state, word, lotNo);
    },
    fold(value) {
      if (value === folded) return;
      folded = value;
      sync();
    },
    add({ id, word, label, text, body = [text], className = '', lead = true, folds = false, box = null }) {
      const button = h(doc, 'button', { type: 'button', class: `${className} term`.trim(), 'aria-controls': id, title: text }, label);
      const note = h(doc, 'p', { class: 'note', id }, body);
      const entry = { word, lead: auto && lead, folds, button, note, box };
      button.addEventListener('click', () => {
        press(state, word, lotNo, leads(entry));
        sync();
      });
      entries.set(id, entry);
      sync();
      return { button, note };
    },
  };
}
