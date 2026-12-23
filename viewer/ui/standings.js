// The running earnings of every seat, beside the lot card: what each has made or lost up to now.
// The cells keep their places by seat number, so that a reader finds a seat without looking for
// it, and the ones that lead are marked. The figures give away what a thing is worth to its
// winner, so the stage mounts them only with the hole-card lens on (lib/standings.js).

import { h, setText, toggle } from '../lib/dom.js';
import { signed } from '../lib/format.js';
import { leadersOf, standingsAt } from '../lib/standings.js';
import { STR } from '../lib/strings.js';

function cell(doc, model, seat) {
  const value = h(doc, 'span', { class: 'standing-value' });
  // Read out for those who cannot see the mark of the lead.
  const lead = h(doc, 'span', { class: 'visually-hidden' });
  const el = h(
    doc,
    'li',
    { class: `standing seat-c${seat}`, 'data-seat': seat },
    h(doc, 'span', { class: 'seat-no' }, String(seat)),
    h(doc, 'span', { class: 'standing-name' }, model.codename(seat)),
    value,
    lead,
  );
  return { el, value, lead };
}

/**
 * Mount the standings of lot `lot` under `parent`.
 * Returns {root, update(settled)}. Until the lot is settled the figures are those of the lots
 * before it; after that they take it in, and the cells whose figure it changed are marked.
 */
export function mountStandings(doc, parent, lot, { model }) {
  const before = standingsAt(model, lot.lot, false);
  const after = standingsAt(model, lot.lot, true);
  const cells = model.seatNos.map((seat) => cell(doc, model, seat));
  const root = h(
    doc,
    'section',
    { class: 'standings', 'aria-label': STR.standings.title },
    h(doc, 'h3', { class: 'section-title' }, STR.standings.title),
    h(doc, 'ol', { class: 'standings-list' }, cells.map((each) => each.el)),
  );
  parent.appendChild(root);

  function update(settled) {
    const rows = settled ? after : before;
    const leaders = leadersOf(rows);
    rows.forEach((row, i) => {
      const { el, value, lead } = cells[i];
      const leads = leaders.includes(row.seat);
      setText(value, row.total === null ? STR.standings.none : signed(row.total));
      toggle(el, 'is-plus', row.total > 0);
      toggle(el, 'is-minus', row.total < 0);
      toggle(el, 'is-lead', leads);
      setText(lead, leads ? STR.standings.lead : '');
      // A figure that was unknown before the lot stays unknown, so nothing changed to the eye.
      toggle(el, 'is-moved', settled && row.change !== 0 && before[i].total !== null);
    });
  }

  update(false);
  return { root, update };
}
