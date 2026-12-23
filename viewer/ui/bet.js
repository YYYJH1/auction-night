// The buttons on which the audience picks who will take a lot, before its bids: one for each
// seat that takes part, in the order of the seats. With the hole-card lens each one says what
// the lot is worth to the seat and what it has left. Nothing on them says anything about how the
// lot ends, and what is picked is kept by lib/state.js. A thin line at the bottom runs down while
// there is time to pick. In a Dutch auction the seats stay on show while the price falls, for the
// picture of the bids names nobody until the hammer; nothing can be picked any more then.

import { h, setAttr, toggle } from '../lib/dom.js';
import { candidatesOf } from '../lib/guess.js';
import { cardsLine, lensFor } from '../lib/lens.js';
import { STR } from '../lib/strings.js';

/**
 * Mount the buttons of a lot under `parent`. ctx: {model, lens, act}; act(action) sends an
 * action of lib/state.js to the page and may be missing.
 * update({picked, left, open}) marks the seat that was picked (null for none) and sets how much of
 * the time is left, from 1 down to 0. With `open` false the seats are only there to be looked at.
 * Returns {root, update}.
 */
export function mountBet(doc, parent, lot, ctx) {
  const { model, lens, act } = ctx;
  const picks = candidatesOf(lot).map((seat) => {
    const cards = lens ? cardsLine(lensFor(model, seat, lot.lot)) : '';
    const el = h(
      doc,
      'button',
      { type: 'button', class: `bet seat-c${seat}`, 'data-seat': seat, 'aria-pressed': false },
      h(doc, 'span', { class: 'seat-no' }, String(seat)),
      h(
        doc,
        'span',
        { class: 'bet-body' },
        h(doc, 'strong', { class: 'bet-name' }, model.codename(seat)),
        cards === '' ? null : h(doc, 'span', { class: 'bet-cards' }, cards),
      ),
    );
    el.addEventListener('click', () => act?.({ type: 'bet', seat }));
    return { seat, el };
  });
  const hint = h(doc, 'p', { class: 'bet-hint' }, STR.bet.hint);
  const time = h(doc, 'div', { class: 'bet-time', 'aria-hidden': true });
  const root = h(
    doc,
    'div',
    { class: 'now-bet is-pending' },
    hint,
    h(doc, 'ul', { class: 'bet-list' }, picks.map((pick) => h(doc, 'li', {}, pick.el))),
    time,
  );
  parent.appendChild(root);

  function update({ picked = null, left = 0, open = true }) {
    for (const { seat, el } of picks) {
      setAttr(el, 'aria-pressed', seat === picked);
      setAttr(el, 'disabled', !open);
    }
    toggle(hint, 'is-pending', !open);
    toggle(time, 'is-pending', !open);
    time.style.setProperty('--left', String(Math.round(left * 1000) / 1000));
  }

  return { root, update };
}
