// The question card: before the envelopes of one lot are opened, the audience guesses who takes
// it and at what price (lib/guess.js). What is pressed goes to the page as an action, and the
// card shows the choice that comes back. It is built from what was said aloud and from the
// numbers the lot announced, and holds nothing of how the lot ends.

import { h, setAttr } from '../lib/dom.js';
import { bandsOf, seatsToGuess } from '../lib/guess.js';
import { linesOf } from '../lib/lines.js';
import { STR } from '../lib/strings.js';

const WHO_ID = 'guess-who';
const PRICE_ID = 'guess-price';

/** The words of a price band {from, to}, both ends part of it and null open. */
export function bandLabel({ from, to }) {
  if (from === null) return STR.guess.below(to + 1);
  return to === null ? STR.guess.above(from) : STR.guess.between(from, to);
}

/**
 * Mount the card of a lot under `parent`: ctx {model, act}. update(guess) marks what is picked
 * (the guess of lib/state.js).
 * Returns {root, update}.
 */
export function mountGuess(doc, parent, lot, ctx) {
  const { model, act } = ctx;
  const button = (attrs, action, ...children) => {
    const el = h(doc, 'button', { type: 'button', ...attrs }, ...children);
    el.addEventListener('click', () => act?.(action));
    return el;
  };
  const lines = linesOf(model, lot, { lens: false });
  const picks = seatsToGuess(lot).map((seat) => {
    const line = lines.find((l) => l.seat === seat) ?? null;
    const el = button(
      { class: `pick seat-c${seat}`, 'aria-pressed': false },
      { type: 'pick', what: 'seat', value: seat },
      h(doc, 'span', { class: 'seat-no' }, String(seat)),
      h(
        doc,
        'span',
        { class: 'pick-body' },
        h(doc, 'strong', { class: 'pick-name' }, model.codename(seat)),
        line === null ? null : h(doc, 'span', { class: 'pick-line' }, line.text),
        line?.pledge ? h(doc, 'span', { class: 'pick-pledge' }, line.pledge) : null,
      ),
    );
    return { seat, el };
  });
  const bands = bandsOf(lot.item.tier).map((range, band) => ({
    band,
    el: button({ class: 'btn band', 'aria-pressed': false }, { type: 'pick', what: 'band', value: band }, bandLabel(range)),
  }));
  const go = button({ class: 'btn btn-primary guess-go', disabled: true }, { type: 'answer', skip: false }, STR.guess.submit);
  const skip = button({ class: 'btn guess-skip' }, { type: 'answer', skip: true }, STR.guess.skip);

  const root = h(
    doc,
    'div',
    { class: 'now-part now-ask is-pending' },
    h(doc, 'h3', { class: 'now-title' }, STR.guess.title),
    h(doc, 'p', { class: 'now-sub' }, STR.guess.rule),
    h(doc, 'p', { class: 'now-q', id: WHO_ID }, STR.guess.who),
    h(doc, 'ul', { class: 'pick-list', role: 'group', 'aria-labelledby': WHO_ID }, picks.map((pick) => h(doc, 'li', {}, pick.el))),
    h(doc, 'p', { class: 'now-q', id: PRICE_ID }, STR.guess.price),
    h(doc, 'div', { class: 'band-row', role: 'group', 'aria-labelledby': PRICE_ID }, bands.map((band) => band.el)),
    h(doc, 'div', { class: 'now-actions' }, go, skip),
  );
  parent.appendChild(root);

  function update(guess) {
    for (const { seat, el } of picks) setAttr(el, 'aria-pressed', guess?.seat === seat);
    for (const { band, el } of bands) setAttr(el, 'aria-pressed', guess?.band === band);
    setAttr(go, 'disabled', (guess?.seat ?? null) === null && (guess?.band ?? null) === null);
  }

  return { root, update };
}
