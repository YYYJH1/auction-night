// The ranking of the night: who came first, what each seat earned and what its mission added.
// It is written when nothing is left to spoil: under the last lot once that lot has played out,
// and on the awards page (behind a gate until the night has been watched). The figures are the
// scores that the replay recorded (lib/standings.js), and nothing is worked out here.

import { h } from '../lib/dom.js';
import { signed } from '../lib/format.js';
import { rankingOf } from '../lib/standings.js';
import { STR } from '../lib/strings.js';

const figure = (n) => (n === null ? STR.standings.none : signed(n));

function row(doc, model, score) {
  let kind = 'rank-row';
  if (score.rank === 1) kind += ' is-first';
  if (score.rank === null) kind += ' is-unranked';
  return h(
    doc,
    'tr',
    { class: `${kind} seat-c${score.seat}`, 'data-seat': score.seat },
    h(doc, 'td', { class: 'rank-place' }, score.rank === null ? STR.ranking.unranked : STR.ranking.rank(score.rank)),
    h(
      doc,
      'th',
      { class: 'rank-seat', scope: 'row' },
      h(doc, 'span', { class: 'seat-no' }, String(score.seat)),
      h(doc, 'span', { class: 'rank-name' }, model.codename(score.seat)),
    ),
    h(doc, 'td', { class: 'rank-num' }, figure(score.surplus)),
    h(doc, 'td', { class: 'rank-num' }, figure(score.bonus)),
    h(doc, 'td', { class: 'rank-num rank-total' }, figure(score.total)),
  );
}

/**
 * Mount the ranking of the night under `parent`: the seats that are ranked by rank, the rule
 * bots below them. `tally` is {hits, total} of the guesses of the reader, written when there
 * were any. Returns {root}, or null and nothing on the page when the replay ranks nobody.
 */
export function mountRanking(doc, parent, model, { tally = null } = {}) {
  const data = rankingOf(model);
  if (data === null) return null;
  const rows = [...data.ranked, ...data.others].map((score) => row(doc, model, score));
  const root = h(
    doc,
    'section',
    { class: 'ranking', 'aria-label': STR.ranking.title },
    h(doc, 'h3', { class: 'section-title' }, STR.ranking.title),
    h(
      doc,
      'table',
      { class: 'rank-table' },
      h(doc, 'thead', {}, h(doc, 'tr', {}, STR.ranking.columns.map((name) => h(doc, 'th', { scope: 'col' }, name)))),
      h(doc, 'tbody', {}, rows),
    ),
    h(doc, 'p', { class: 'page-note rank-note' }, STR.ranking.note),
    tally !== null && tally.total > 0 ? h(doc, 'p', { class: 'rank-tally' }, STR.ranking.tally(tally.hits, tally.total)) : null,
  );
  parent.appendChild(root);
  return { root };
}
