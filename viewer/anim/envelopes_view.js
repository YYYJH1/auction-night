// Draws the frames of anim/envelopes.js.
//
// The DOM is built once per lot. Envelopes sit in seat order, so their places on the table
// say nothing about the bids; they open in bid order. The row is told how many there are in two
// style properties, for one row of them and for two, and CSS picks the one that fits. update(frame)
// only changes classes, text and one style property (--open, the angle of the flap), so CSS does
// the painting. A closed envelope holds no bid text, and an opened one shows it.

import { h, setAttr, setText, toggle } from '../lib/dom.js';
import { STR } from '../lib/strings.js';
import { renderVerdict } from '../ui/verdict.js';
import { bidNotes, envelopeOrder } from './envelopes.js';

const STATE_CLASSES = ['is-sealed', 'is-opening', 'is-open'];

function ruleText(lot) {
  if (lot.format === 'blind_box') return STR.bids.rule.blind;
  if (lot.format === 'sealed_first') return STR.bids.rule.first;
  if (lot.format === 'all_pay') return STR.bids.rule.all_pay;
  return STR.bids.rule.second;
}

function buildEnvelope(doc, seat, model) {
  const bid = h(doc, 'span', { class: 'env-bid' });
  const slip = h(doc, 'div', { class: 'env-slip' }, bid);
  const body = h(
    doc,
    'div',
    { class: 'env-body' },
    h(doc, 'span', { class: 'env-badge' }, String(seat)),
    h(doc, 'span', { class: 'env-name' }, model.codename(seat)),
  );
  const flap = h(doc, 'div', { class: 'env-flap' });
  const paper = h(doc, 'div', { class: 'env-paper' }, slip, body, flap);
  const note = h(doc, 'p', { class: 'env-note' });
  const pay = h(doc, 'p', { class: 'env-pay' });
  const el = h(doc, 'li', { class: `env is-sealed seat-c${seat}`, 'data-seat': seat }, paper, note, pay);
  return { el, bid, note, pay };
}

/**
 * Mount the envelopes of a lot under `parent`. update(frame) returns the sentence under them.
 * ctx: {model, lens, reduceMotion}
 */
export function mountEnvelopes(doc, parent, lot, ctx) {
  const { model } = ctx;
  const seats = envelopeOrder(lot)
    .map((row) => row.seat)
    .sort((a, b) => a - b);
  const items = new Map(seats.map((seat) => [seat, buildEnvelope(doc, seat, model)]));
  const rule = h(doc, 'p', { class: 'env-rule' }, ruleText(lot));
  const row = h(doc, 'ul', { class: 'env-row' }, [...items.values()].map((item) => item.el));
  // The columns of the row: all the envelopes side by side, or, in a narrow picture, half of them
  // (rounded up) in each of two rows. Four or fewer fit in one row there too.
  row.style.setProperty('--env-wide', String(seats.length));
  row.style.setProperty('--env-narrow', String(seats.length <= 4 ? seats.length : Math.ceil(seats.length / 2)));
  const caption = h(doc, 'p', { class: 'env-caption', 'aria-live': 'polite' });
  const verdictBox = h(doc, 'div', { class: 'verdict' });
  const root = h(doc, 'div', { class: 'bid-stage env-stage', 'data-phase': 'intro' }, rule, row, caption, verdictBox);
  parent.appendChild(root);
  let verdictKey = -1;

  function update(frame) {
    setAttr(root, 'data-phase', frame.phase);
    for (const e of frame.envelopes) {
      const item = items.get(e.seat);
      if (item === undefined) continue;
      const wanted = `is-${e.state}`;
      for (const name of STATE_CLASSES) toggle(item.el, name, name === wanted);
      toggle(item.el, 'is-winner', e.winner);
      toggle(item.el, 'is-leader', frame.verdict === null && frame.leader === e.seat);
      // Why a bid was zero or smaller than wanted is known to the seat and the engine, not to the
      // table. The notes belong to the hole-card lens; without it a bid is just a number.
      const { abstained, muted, clamped } = bidNotes(e, ctx.lens);
      toggle(item.el, 'is-abstain', abstained);
      toggle(item.el, 'is-clamped', clamped);
      const open = ctx.reduceMotion ? (e.progress >= 1 ? 1 : 0) : Math.round(e.progress * 1000) / 1000;
      item.el.style.setProperty('--open', String(open));
      setText(item.bid, e.bid === null ? '' : muted ? STR.bids.muted : abstained ? STR.bids.abstain : String(e.bid));
      let note = '';
      if (abstained) note = e.reason ? (STR.bids.reasons[e.reason] ?? '') : '';
      else if (clamped) note = STR.bids.clamped(e.raw_value, e.bid);
      setText(item.note, note);
      setText(item.pay, e.pays !== null && e.pays > 0 ? STR.bids.pays(e.pays) : '');
    }
    // The turn is what was opened last, and it stays in the short pause after an envelope, so that
    // the line under the envelopes does not go empty until the hammer falls.
    const { turn } = frame;
    let text = '';
    if (seats.length === 0 && frame.phase !== 'intro') text = STR.bids.nobody;
    else if (frame.phase === 'intro') text = STR.bids.intro;
    else if (turn !== null && turn.seat === null) text = STR.bids.openingZeros(turn.seats.length);
    else if (turn !== null) text = STR.bids.opening(turn.seat, `「${model.codename(turn.seat)}」`);
    setText(caption, text);
    const key = (frame.verdict === null ? 0 : 1) + (frame.reveal === null ? 0 : 2);
    if (key !== verdictKey) {
      verdictKey = key;
      renderVerdict(doc, verdictBox, frame.verdict, frame.reveal, model);
    }
    return text;
  }

  return { root, update, destroy: () => root.remove() };
}
