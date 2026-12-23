// What each seat planned before the first lot about the whole night (openingsOf in lib/lens.js),
// told once the night is over: the block under the ranking on the awards page, and the link to it
// under the ranking that the last lot ends with. The block has a row for every seat of the
// ranking, one that wrote nothing saying so. The words are those of the players and are text
// nodes like every other text of the page. Both belong to the hole-card lens: the page asks for
// them only while it is on.

import { h } from '../lib/dom.js';
import { openingsOf } from '../lib/lens.js';
import { formatPageHash } from '../lib/route.js';
import { STR } from '../lib/strings.js';

function entry(doc, model, opening) {
  const who = h(
    doc,
    'p',
    { class: 'opening-seat' },
    h(doc, 'span', { class: 'opening-rank' }, opening.rank === null ? STR.ranking.unranked : STR.ranking.rank(opening.rank)),
    h(doc, 'span', { class: 'seat-no' }, String(opening.seat)),
    h(doc, 'strong', { class: 'opening-name' }, model.codename(opening.seat)),
  );
  const words = h(
    doc,
    'div',
    { class: 'opening-words' },
    opening.thought === null ? null : h(doc, 'p', { class: 'opening-thought' }, opening.thought),
    opening.persona === null ? null : h(doc, 'p', { class: 'opening-persona' }, STR.lens.persona(opening.persona)),
    opening.thought === null && opening.persona === null ? h(doc, 'p', { class: 'opening-none' }, STR.startPlans.none) : null,
  );
  return h(doc, 'li', { class: `opening seat-c${opening.seat}`, 'data-seat': opening.seat }, who, words);
}

/**
 * Append the block to `parent`, one seat after the other in the order of the ranking. Returns the
 * block, or null and nothing on the page when no seat has anything to tell.
 */
export function mountOpenings(doc, parent, model) {
  const openings = openingsOf(model);
  if (openings.length === 0) return null;
  const root = h(
    doc,
    'section',
    { class: 'openings', 'aria-label': STR.startPlans.title },
    h(doc, 'h3', { class: 'section-title' }, STR.startPlans.title),
    h(doc, 'p', { class: 'page-note' }, STR.startPlans.note),
    h(doc, 'ul', { class: 'opening-list' }, openings.map((opening) => entry(doc, model, opening))),
  );
  parent.appendChild(root);
  return root;
}

/** A line with the link to the block on the awards page, or null when the block would be empty. */
export function openingsLink(doc, model) {
  if (openingsOf(model).length === 0) return null;
  const href = formatPageHash(model.night.id, 'awards');
  return h(doc, 'p', { class: 'openings-more' }, h(doc, 'a', { class: 'openings-link', href }, STR.startPlans.link));
}
