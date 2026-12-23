// After the hammer the panel shows what one seat wrote in private for the lot: what it said
// aloud, with its pledges about the lot, those from earlier lots included, and what it thought
// then, what it read of another seat's purse, and what it thought when it bid. One seat at a time,
// the winner first; the viewer picks another one below. Before the hammer the block holds none of
// those words: they are put in when it falls and taken out again when the clock is dragged back.
// The word on a pledge made on the lot and the one on a reading of a purse have a note
// (ui/note.js); that on the reading comes up the first time such a reading is on show.

import { envelopeOrder } from '../anim/envelopes.js';
import { verdictOf } from '../anim/verdict.js';
import { clear, h, setAttr, setText, toggle } from '../lib/dom.js';
import { isSealedFormat } from '../lib/format.js';
import { wholeThought } from '../lib/lens.js';
import { BID_PHASES, brokenPledge, earlierPledges } from '../lib/lines.js';
import { pledgeNote, readingNote } from '../lib/notes.js';
import { MUTED_REASON } from '../lib/replay.js';
import { STR } from '../lib/strings.js';
import { pledgeLine } from './pledge.js';

/** The seats that wrote a monologue for this lot, in the order of their numbers. */
export function mindSeats(model, lot) {
  return [...model.seatNos]
    .sort((a, b) => a - b)
    .filter((seat) => model.thoughts(lot.lot, seat).some((t) => t.phase === 'talk' || BID_PHASES.has(t.phase)));
}

/**
 * The last bid of each seat of the lot, as a Map from the seat to {value, status, reason}. The
 * sealed formats take what the envelopes hold, the others the last action in the bidding.
 */
export function lastBids(lot) {
  if (isSealedFormat(lot.format)) {
    return new Map(envelopeOrder(lot).map((row) => [row.seat, { value: row.bid, status: row.status, reason: row.reason }]));
  }
  const actions = lot.actions.filter((a) => BID_PHASES.has(a.phase)).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  return new Map(actions.map((a) => [a.seat, { value: a.value, status: a.status, reason: a.reason }]));
}

/**
 * The seat of `seats` that the block shows first: the winner when it wrote something, else the
 * one with the highest bid, the lower number on a tie. An abstention counts as nothing.
 */
export function firstSeat(lot, seats) {
  const { winner } = verdictOf(lot);
  if (seats.includes(winner)) return winner;
  const bids = lastBids(lot);
  const amount = (seat) => {
    const bid = bids.get(seat);
    return bid === undefined || bid.status === 'abstain' ? 0 : (bid.value ?? 0);
  };
  return seats.reduce((best, seat) => (best === null || amount(seat) > amount(best) ? seat : best), null);
}

/** The number over the words of a seat: what it bid, in the terms of the format. */
function amountText(lot, bid) {
  if (bid === undefined) return '';
  if (bid.status === 'abstain') return bid.reason === MUTED_REASON ? STR.bids.muted : STR.bids.abstain;
  if (bid.value === null || bid.value === undefined) return '';
  if (lot.format === 'english') return STR.mind.exit(bid.value);
  return lot.format === 'dutch' ? STR.mind.grab(bid.value) : STR.now.bid(bid.value);
}

/**
 * Mount the block of a lot under `parent`, or return null when no seat wrote a monologue for it.
 * ctx: {model, act, notes}; act(action) sends an action of lib/state.js to the page and may be
 * missing, and `notes` are the notes of the lot (ui/note.js).
 * update({verdict, picked}) puts in the words of the seat `picked` (null or a seat that wrote
 * nothing: the first one) once `verdict` is there, and takes them out again when it is not.
 * Returns {root, update}.
 */
export function mountMind(doc, parent, lot, ctx) {
  const { model, act, notes } = ctx;
  const seats = mindSeats(model, lot);
  if (seats.length === 0) return null;
  const bids = lastBids(lot);
  const first = firstSeat(lot, seats);
  const quoted = (seat) => `「${model.codename(seat)}」`;

  const no = h(doc, 'span', { class: 'seat-no' });
  const name = h(doc, 'strong', { class: 'mind-name' });
  const speaker = h(doc, 'span', { class: 'mind-speaker' }, no, name);
  const num = h(doc, 'strong', { class: 'mind-num' });
  const all = h(doc, 'span', { class: 'now-all is-pending' });
  const who = h(doc, 'div', { class: 'mind-who' }, speaker, num, all);
  const list = h(doc, 'dl', { class: 'mind-list' });
  const more = h(doc, 'p', { class: 'mind-more is-pending' });
  const picks = seats.map((seat) => {
    const el = h(
      doc,
      'button',
      { type: 'button', class: `mind-pick seat-c${seat}`, 'data-seat': seat, 'aria-pressed': false },
      h(doc, 'span', { class: 'seat-no' }, String(seat)),
      h(doc, 'span', { class: 'mind-pick-name' }, model.codename(seat)),
    );
    el.addEventListener('click', () => act?.({ type: 'mind', seat }));
    return { seat, el };
  });
  // With one seat that wrote something there is nothing to choose.
  const others =
    picks.length > 1
      ? h(doc, 'div', { class: 'mind-others' }, h(doc, 'span', { class: 'mind-others-label' }, STR.mind.others), picks.map((pick) => pick.el))
      : null;
  const root = h(doc, 'div', { class: 'now-mind is-pending', role: 'group', 'aria-label': STR.mind.label }, who, list, more, others);
  parent.appendChild(root);
  let drawn = null;

  function row(label, ...body) {
    list.appendChild(h(doc, 'dt', {}, label));
    list.appendChild(h(doc, 'dd', {}, ...body));
  }

  /** The words and the number of one seat, or nothing at all for null. */
  function draw(seat) {
    clear(list);
    const written = seat === null ? [] : model.thoughts(lot.lot, seat);
    const talked = written.find((t) => t.phase === 'talk') ?? null;
    const bidding = written.filter((t) => BID_PHASES.has(t.phase));
    const guess = seat === null ? null : model.guess(lot.lot, seat);
    const line = seat === null ? null : (lot.talk.find((t) => t.seat === seat) ?? null);
    const bid = seat === null ? undefined : bids.get(seat);
    const whole = bid !== undefined && bid.status !== 'abstain' && bid.value > 0 && bid.value === model.remainingBefore(seat, lot.lot);

    setAttr(speaker, 'class', seat === null ? 'mind-speaker' : `mind-speaker seat-c${seat}`);
    setText(no, seat ?? '');
    setText(name, seat === null ? '' : model.codename(seat));
    setText(num, seat === null ? '' : amountText(lot, bid));
    setText(all, whole ? STR.now.all : '');
    toggle(all, 'is-pending', !whole);
    if (line !== null) {
      let pledge = null;
      let note = null;
      if (line.pledge !== null) {
        // What was said is said again here, so the note on a pledge waits to be asked for.
        const word = notes.add({ id: 'note-said', word: 'pledge', label: STR.stage.pledgeWord, text: pledgeNote(line.pledge, lot.lot), lead: false });
        pledge = pledgeLine(doc, STR.stage.pledge(line.pledge, quoted), word.button);
        pledge.broken(brokenPledge(model, lot, seat));
        note = word.note;
      }
      // What it pledged on earlier lots about this one, told at once as kept or broken.
      const earlier = earlierPledges(model, lot, seat).map(({ text, violated }) => {
        const past = pledgeLine(doc, text);
        past.broken(violated);
        return past.el;
      });
      const silent = line.text === '';
      row(STR.mind.said, h(doc, 'p', { class: silent ? 'mind-line is-silent' : 'mind-line' }, silent ? STR.stage.silent : line.text), pledge?.el, note, earlier);
    }
    if (talked !== null) row(STR.mind.thought, wholeThought(talked.text));
    if (guess !== null) {
      // A reading is met when it is first put on show, which is after a hammer.
      notes.meet(['reading']);
      const word = notes.add({ id: 'note-read', word: 'reading', label: STR.mind.read, text: readingNote(guess) });
      row(word.button, STR.lens.reading(guess.target, quoted(guess.target), guess.guess, guess.truth), word.note);
    }
    // The first monologue of the bidding; the later ones are in the public channel.
    if (bidding.length > 0) row(STR.lens.phases[bidding[0].phase] ?? STR.lens.phases.unknown, wholeThought(bidding[0].text));
    setText(more, bidding.length > 1 ? STR.mind.more(bidding.length - 1) : '');
    toggle(more, 'is-pending', bidding.length <= 1);
    for (const pick of picks) setAttr(pick.el, 'aria-pressed', pick.seat === seat);
  }

  function update({ verdict, picked = null }) {
    const open = verdict !== null;
    toggle(root, 'is-pending', !open);
    const seat = !open ? null : seats.includes(picked) ? picked : first;
    if (seat === drawn) return;
    drawn = seat;
    draw(seat);
  }

  return { root, update };
}
