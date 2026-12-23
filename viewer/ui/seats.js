// The seats around the table: code name, a small info row, and, with the hole-card lens on,
// a thought bubble with what the seat knew and nobody else did. The bubble shows one line, what
// the lot is worth to the seat and what it has left to spend, and keeps the rest (the purse it
// opened with, its mission, plan and persona, its opening monologue) behind a button. Which cards
// are open is kept by the stage (ctx.ui.cards), from one lot to the next and across the lens.
//
// Model ids appear in the info row of a seat card and nowhere else on the page.

import { seatInfo } from '../lib/format.js';
import { h, setAttr, setText, toggle } from '../lib/dom.js';
import { cardsLine, lensFor, wholeThought } from '../lib/lens.js';
import { STR } from '../lib/strings.js';

function line(doc, className, text) {
  return text === '' ? null : h(doc, 'p', { class: `th-line ${className}` }, text);
}

/** The lines that say what a seat had in mind: its mission, plan, persona and opening monologue. */
function intentLines(doc, card) {
  const lines = [];
  if (card.mission !== null) lines.push(line(doc, 'th-mission', card.mission.text));
  if (card.plan !== null) {
    lines.push(line(doc, 'th-plan', STR.lens.plan(card.plan.stars, card.plan.budget, card.plan.split)));
    if (card.plan.persona) lines.push(line(doc, 'th-persona', STR.lens.persona(card.plan.persona)));
  }
  for (const thought of card.thoughts.filter((t) => t.phase === 'plan')) {
    lines.push(line(doc, 'th-mono', `\u{1F4AD} ${STR.lens.phases.plan}：${wholeThought(thought.text)}`));
  }
  return lines.filter(Boolean);
}

/** The bubble of a seat. `open` holds the seats whose card is open and is written to on a click. */
function buildHole(doc, card, open) {
  const top = line(doc, 'hole-cards', cardsLine(card));
  const box = (...children) => h(doc, 'div', { class: 'thought hole' }, children);
  const intent = intentLines(doc, card);
  // A seat with nothing in mind, such as a rule bot, has nothing to open.
  if (intent.length === 0) return box(top ?? h(doc, 'p', { class: 'th-line' }, STR.lens.noCard));
  const id = `hole-${card.seat}`;
  const purse = card.budget === null ? null : line(doc, 'th-budget', STR.lens.purse(card.budget));
  const rest = h(doc, 'div', { class: 'hole-rest', id }, purse, intent);
  const label = card.mission === null ? STR.lens.morePlan : STR.lens.more;
  const button = h(doc, 'button', { type: 'button', class: 'btn hole-more', 'aria-controls': id }, label);
  const sync = () => {
    setAttr(button, 'aria-expanded', open.has(card.seat));
    setAttr(rest, 'hidden', !open.has(card.seat));
  };
  button.addEventListener('click', () => {
    if (!open.delete(card.seat)) open.add(card.seat);
    sync();
  });
  sync();
  return box(top, button, rest);
}

/**
 * Mount one card per seat under `parent`.
 * ctx: {model, lens, ui}; ui.cards is the set of seats whose card is open. update(state, frame)
 * marks the speaker and the winner.
 */
export function mountSeats(doc, parent, lot, ctx) {
  const { model, lens } = ctx;
  const cards = new Map();
  for (const seat of model.seats) {
    const out = lot.sitting_out.includes(seat.seat);
    const state = h(doc, 'p', { class: 'seat-state' }, out ? STR.stage.sittingOut : '');
    const head = h(
      doc,
      'header',
      { class: 'seat-head' },
      h(doc, 'span', { class: 'seat-no' }, String(seat.seat)),
      h(doc, 'strong', { class: 'seat-name' }, seat.codename),
      h(doc, 'span', { class: 'seat-kind' }, STR.stage.kinds[seat.kind] ?? STR.stage.kinds.unknown),
    );
    const info = h(doc, 'p', { class: 'seat-info' }, seatInfo(seat, STR.stage.configured));
    const hole = lens ? buildHole(doc, lensFor(model, seat.seat, lot.lot), ctx.ui.cards) : null;
    const el = h(
      doc,
      'article',
      { class: `seat seat-c${seat.seat} kind-${seat.kind}${out ? ' is-out' : ''}`, 'data-seat': seat.seat },
      head,
      info,
      state,
      hole,
    );
    cards.set(seat.seat, { el, state, out });
  }
  const root = h(doc, 'div', { class: 'seat-grid' }, [...cards.values()].map((c) => c.el));
  parent.appendChild(root);

  function update(state, frame) {
    const winner = frame?.verdict?.winner ?? null;
    for (const [seat, card] of cards) {
      const speaking = state.speaker === seat;
      const won = winner === seat;
      toggle(card.el, 'is-speaking', speaking);
      toggle(card.el, 'is-winner', won);
      let text = '';
      if (card.out) text = STR.stage.sittingOut;
      else if (won) text = STR.stage.won;
      else if (speaking) text = STR.stage.spoke;
      setText(card.state, text);
    }
  }

  return { root, update, destroy: () => root.remove() };
}
