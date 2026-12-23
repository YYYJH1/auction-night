// Draws the frames of anim/english.js: the price bar, the seats and the hammer.
//
// The DOM is built once per lot. update(frame) only changes classes, text and one style
// property (--fill, how far the bar is filled), so CSS does the painting. The positions of the
// exit marks and of the ticks are fixed when the lot is mounted, because the scale of the bar
// does not change during a lot; while the picture waits for the bids the ticks are not drawn,
// but keep their room. A seat that stayed out because no usable answer came says why. Under the
// hole-card lens the bar also carries the exit price of the winner, a number the table never
// saw, whose words are put in when the hammer falls.

import { h, setAttr, setText, toggle } from '../lib/dom.js';
import { STR } from '../lib/strings.js';
import { renderVerdict } from '../ui/verdict.js';
import { layout, skipReasonsOf } from './english.js';
import { verdictOf } from './verdict.js';

const ROWS = 3; // exit marks take turns on three rows so that close prices do not hide each other
const STATE_CLASSES = ['is-in', 'is-left', 'is-skip', 'is-won'];

const round3 = (x) => Math.round(x * 1000) / 1000;

function place(el, fraction, row = null) {
  el.style.setProperty('--at', String(round3(fraction)));
  if (row !== null) el.style.setProperty('--row', String(row));
}

/**
 * Mount the price bar of a lot under `parent`. update(frame) returns the sentence of the frame.
 * ctx: {model, lens, reduceMotion}
 */
export function mountEnglish(doc, parent, lot, ctx) {
  const { model } = ctx;
  const lens = ctx.lens === true;
  const plan = layout(lot, { lens });
  const quoted = (seat) => `「${model.codename(seat)}」`;
  const verdict = verdictOf(lot);
  // Why a seat stayed out, when the replay says, in the words of the sealed bids.
  const reasons = skipReasonsOf(lot);
  const reasonOf = (seat) => {
    const code = reasons.get(seat);
    return code !== undefined && Object.hasOwn(STR.bids.reasons, code) ? STR.bids.reasons[code] : '';
  };

  const exits = plan.stops.filter((stop) => stop.kind === 'exit');
  const marks = exits.map((stop, i) => {
    const el = h(
      doc,
      'li',
      { class: `eng-mark seat-c${stop.seat} is-pending` },
      h(doc, 'span', { class: 'seat-no' }, String(stop.seat)),
      h(doc, 'span', { class: 'eng-mark-price' }, String(stop.price)),
    );
    place(el, stop.price / plan.top, i % ROWS);
    return el;
  });
  const ticks = plan.ticks.map((value) => {
    const el = h(doc, 'li', { class: 'eng-tick' }, h(doc, 'span', {}, String(value)));
    place(el, value / plan.top);
    return el;
  });
  // The words of the winner's own price are written only while the hammer has fallen.
  const ghostLabel = h(doc, 'span', { class: 'eng-ghost-label' });
  const ghost = lens && plan.winnerExit !== null ? h(doc, 'li', { class: 'eng-ghost is-pending' }, ghostLabel) : null;
  if (ghost !== null) place(ghost, plan.winnerExit / plan.top);

  const fill = h(doc, 'div', { class: 'eng-fill' });
  const plot = h(
    doc,
    'div',
    { class: 'eng-plot' },
    h(doc, 'ul', { class: 'eng-marks', 'aria-hidden': true }, marks),
    h(doc, 'div', { class: 'eng-track' }, fill),
    h(doc, 'ul', { class: 'eng-ticks', 'aria-hidden': true }, ticks),
    ghost === null ? null : h(doc, 'ul', { class: 'eng-ghosts', 'aria-hidden': true }, ghost),
  );
  // Room above the track for the rows of marks that this many seats can need. How many of them leave
  // is known only once the bids have started.
  plot.style.setProperty('--rows', String(Math.min(ROWS, plan.seats.length)));

  const priceNum = h(doc, 'strong', { class: 'eng-price-num' }, String(plan.start));
  const priceLine = h(
    doc,
    'p',
    { class: 'eng-price' },
    h(doc, 'span', { class: 'eng-price-label' }, STR.english.price),
    priceNum,
    plan.start > 0 ? h(doc, 'span', { class: 'eng-start' }, STR.english.startNote(plan.start)) : null,
  );

  const chips = new Map(
    plan.seats.map((seat) => {
      const state = h(doc, 'span', { class: 'eng-chip-state' });
      const el = h(
        doc,
        'li',
        { class: `eng-chip seat-c${seat} is-in`, 'data-seat': seat },
        h(doc, 'span', { class: 'seat-no' }, String(seat)),
        h(doc, 'strong', { class: 'eng-chip-name' }, model.codename(seat)),
        state,
      );
      return [seat, { el, state }];
    }),
  );
  const chipRow = h(doc, 'ul', { class: 'eng-seats' }, [...chips.values()].map((chip) => chip.el));

  const rows = plan.rows.map((row) =>
    h(
      doc,
      'li',
      { class: 'sum-row eng-log-row is-pending' },
      row.kind === 'skip'
        ? STR.now.why(STR.english.notIn(row.seat, quoted(row.seat)), reasonOf(row.seat))
        : STR.english.left(row.seat, quoted(row.seat), row.price, row.remaining),
    ),
  );
  const log = rows.length > 0 ? h(doc, 'ol', { class: 'sum-list eng-log' }, rows) : null;

  const winnerNote = lens && plan.winnerExit !== null && verdict.winner !== null ? h(doc, 'p', { class: 'eng-ghost-note is-pending' }) : null;
  // The log shows what happened for the eye. This line says the same to a screen reader.
  const live = h(doc, 'p', { class: 'eng-live visually-hidden', 'aria-live': 'polite' });
  const verdictBox = h(doc, 'div', { class: 'verdict' });
  const root = h(
    doc,
    'div',
    { class: 'bid-stage eng-stage', 'data-phase': 'intro' },
    h(doc, 'p', { class: 'env-rule' }, STR.english.rule),
    plot,
    priceLine,
    chipRow,
    live,
    log,
    winnerNote,
    verdictBox,
  );
  parent.appendChild(root);
  let verdictKey = -1;
  const nobodyIn = plan.seats.every((seat) => plan.skips.includes(seat)); // also true for an empty lot

  function update(frame) {
    setAttr(root, 'data-phase', frame.phase);
    const still = ctx.reduceMotion === true; // reduced motion: the bar jumps from exit to exit
    fill.style.setProperty('--fill', String(round3(still ? frame.settledFill : frame.fill)));
    setText(priceNum, String(still ? frame.settled : frame.price));
    for (const s of frame.seats) {
      const chip = chips.get(s.seat);
      if (chip === undefined) continue;
      const wanted = `is-${s.state}`;
      for (const name of STATE_CLASSES) toggle(chip.el, name, name === wanted);
      let text = STR.english.chip.in;
      if (s.state === 'skip') text = STR.now.why(STR.english.chip.skip, reasonOf(s.seat));
      else if (s.state === 'left') text = STR.english.chip.left(s.left_at);
      else if (s.state === 'won') text = STR.english.chip.won;
      setText(chip.state, text);
    }
    marks.forEach((mark, i) => toggle(mark, 'is-pending', i >= frame.shown));
    rows.forEach((row, i) => toggle(row, 'is-pending', i >= frame.rowsShown));
    const own = frame.winnerExit;
    if (ghost !== null) {
      toggle(ghost, 'is-pending', own === null);
      setText(ghostLabel, own === null ? '' : STR.english.ghostMark(own));
    }
    if (winnerNote !== null) {
      toggle(winnerNote, 'is-pending', own === null);
      setText(winnerNote, own === null ? '' : STR.english.ghost(verdict.winner, quoted(verdict.winner), own, verdict.price));
    }

    let text = '';
    if (frame.verdict !== null) {
      if (nobodyIn) text = STR.english.nobody;
      else if (frame.verdict.unsold) text = STR.bids.unsold;
      else text = STR.bids.sold(frame.verdict.winner, quoted(frame.verdict.winner), frame.verdict.price);
    } else if (frame.last !== null) {
      text = STR.english.left(frame.last.seat, quoted(frame.last.seat), frame.last.price, frame.last.remaining);
    } else if (!nobodyIn || frame.phase === 'wait') text = STR.english.intro(plan.start); // till a seat leaves, and while waiting
    setText(live, text);

    const key = frame.verdict === null ? 0 : 1;
    if (key !== verdictKey) {
      verdictKey = key;
      renderVerdict(doc, verdictBox, frame.verdict, null, model);
    }
    return text;
  }

  return { root, update, destroy: () => root.remove() };
}
