// The sealed-envelope animation, as a pure function of the lot and a time.
//
// First price, second price, all-pay and the blind box share it: everyone's bid sits in an
// envelope, the envelopes open from the lowest bid to the highest, then the hammer falls. The
// winner, the price and the payments are read from the replay (lot.hammer). Nothing here
// decides who won or what was paid. The blind box adds one more beat, the true value.
//
// frameAt(lot, t) returns the whole picture at time t (seconds at normal speed) and draws
// nothing. envelopes_view.js turns a frame into DOM. The lot is a timeline entry of the
// replay, raw or indexed.
//
// The page can give a rest, {seat: seconds}: how long it takes to run over what that seat said.
// The table then rests that long, within bounds, on an envelope with a bid above nothing, while
// the panel shows the words next to the bid. A bid of nothing has no look back: a single one is
// followed by the usual pause, and two or more are not opened one by one. They open together after
// the intro and stay for a moment, and the others follow from the lowest bid up. The length of the
// animation is still that of opening every envelope on its own with every look taken: what is
// saved is waited out after the verdict, in a stretch that playback jumps over (quietFrom in
// anim/index.js), so that the length of the lot on the clock does not tell how many bids were
// nothing. Without a rest every envelope is opened on its own and followed by the same pause.

import { MUTED_REASON } from '../lib/format.js';
import { clamp } from '../lib/safe.js';
import { paymentsOf, verdictOf } from './verdict.js';

export const TIMING = Object.freeze({
  intro: 1.2, // envelopes lie closed on the table
  open: 1.0, // one envelope opens
  gap: 0.3, // pause before the next one
  gapMost: 1.8, // with a rest given: the longest pause on a bid
  zeros: 1.2, // with a rest given: how long bids of nothing that open together stay
  verdict: 2.2, // the hammer, the winner and the price
  reveal: 2.4, // blind box only: the true value
  tail: 0.6,
});

const SEALED_PHASE = 'sealed';

function sealedAction(lot) {
  const bySeat = new Map();
  for (const action of lot.actions ?? []) {
    if (action.phase === SEALED_PHASE) bySeat.set(action.seat, action);
  }
  return bySeat;
}

function toSeat(key) {
  const n = typeof key === 'number' ? key : Number(key);
  return Number.isInteger(n) ? n : null;
}

/**
 * The seats that have an envelope, in opening order: lowest bid first. Among equal bids the
 * seat that the replay names as winner opens last, so a tie ends on the winner.
 * Each entry: {seat, bid, status, reason, raw_value, winner}.
 */
export function envelopeOrder(lot) {
  const hammer = lot.hammer ?? {};
  const bids = hammer.bids ?? null;
  const actions = sealedAction(lot);
  let seats;
  if (bids !== null) seats = Object.keys(bids).map(toSeat);
  else if ((lot.active ?? []).length > 0) seats = [...lot.active];
  else seats = [...actions.keys()];
  const rows = [...new Set(seats.filter((seat) => seat !== null))].map((seat) => {
    const action = actions.get(seat) ?? null;
    const recorded = bids !== null ? bids[seat] : undefined;
    const fallback = action !== null && action.status !== 'abstain' ? (action.value ?? 0) : 0;
    return {
      seat,
      bid: recorded ?? fallback,
      status: action?.status ?? 'ok',
      reason: action?.reason ?? null,
      raw_value: action?.raw_value ?? null,
      winner: seat === (hammer.winner ?? null),
    };
  });
  return rows.sort((a, b) => a.bid - b.bid || Number(a.winner) - Number(b.winner) || a.seat - b.seat);
}

/**
 * What the hole-card lens knows about a bid beyond its number, {abstained, muted, clamped}: the
 * seat gave no bid, the cost gate kept it from giving one, or it wanted more than it had. Takes
 * a row of envelopeOrder, an envelope of a frame or a turn. Without the lens all three are false.
 */
export function bidNotes(row, lens) {
  const abstained = lens === true && row.status === 'abstain';
  return {
    abstained,
    muted: abstained && row.reason === MUTED_REASON,
    clamped: lens === true && row.status === 'clamped' && row.raw_value !== null,
  };
}

/** Moments of the animation, in seconds. `rest` ({seat: seconds}) is optional. */
export function layout(lot, rest = null) {
  const rows = envelopeOrder(lot);
  const blind = lot.format === 'blind_box';
  // The bids of nothing that open together, none or two and more. They are the lowest, so they
  // are the first rows.
  const zeros = rest === null ? 0 : rows.filter((row) => row.bid === 0).length;
  const together = zeros > 1 ? zeros : 0;
  // How much longer than the usual pause it takes to look back at what a seat said.
  const look = (seat) => (rest === null ? 0 : clamp(rest[seat] ?? 0, TIMING.gap, TIMING.gapMost) - TIMING.gap);
  // The looks that are taken, on bids above nothing, added up to each envelope.
  const added = [0];
  for (const row of rows) added.push(added.at(-1) + (row.bid > 0 ? look(row.seat) : 0));
  // All the looks, summed in the order of the seats: neither the sum nor its rounding hangs on
  // the bids.
  const looks = rows.map((row) => row.seat).sort((a, b) => a - b).reduce((sum, seat) => sum + look(seat), 0);
  const step = TIMING.open + TIMING.gap;
  const usual = TIMING.intro + rows.length * step;
  // When the first of the envelopes that open on their own begins to.
  const alone = together === 0 ? TIMING.intro : TIMING.intro + TIMING.open + TIMING.zeros;
  const verdictAt = alone + (rows.length - together) * step + added.at(-1);
  const verdictEnd = usual + looks + TIMING.verdict;
  const revealEnd = blind ? verdictEnd + TIMING.reveal : verdictEnd;
  return {
    rows,
    blind,
    together,
    verdictAt,
    revealAt: verdictEnd,
    total: revealEnd + TIMING.tail,
    openStart: (order) => (order < together ? TIMING.intro : alone + (order - together) * step + added[order]),
  };
}

/** Length of the animation in seconds at normal speed. */
export function duration(lot, rest) {
  return layout(lot, rest).total;
}

/** Seconds into the animation at which the hammer falls. */
export function hammerAt(lot, rest) {
  return layout(lot, rest).verdictAt;
}

/**
 * When the bid of each seat begins to show, {seat: seconds into the animation}: the moment its
 * envelope begins to open. The envelopes of nothing that open together begin at one moment.
 */
export function turnsOf(lot, rest) {
  const plan = layout(lot, rest);
  return Object.fromEntries(plan.rows.map((row, order) => [row.seat, plan.openStart(order)]));
}

/**
 * The picture at time t. Fields:
 *   phase      'intro' | 'opening' | 'verdict' | 'reveal' | 'done'
 *   envelopes  one per seat in opening order: {seat, order, state: 'sealed'|'opening'|'open',
 *              progress 0..1, bid, status, reason, raw_value, winner, pays}. A closed
 *              envelope shows nothing (bid, status and reason are null).
 *   focus      the seat whose envelope is opening, else null; null too while several open together
 *   leader     the seat with the highest bid among the open envelopes, else null; once the
 *              hammer has fallen the replay's winner takes over
 *   verdict    null before the hammer; then {unsold, winner, price, payments, rule, blind,
 *              tie_broken, tied, newly_out}, all taken from the replay
 *   reveal     blind box only, from its beat on: {true_value, delta} where delta is price
 *              minus true value, null when the lot was not sold
 *   turn       from the first envelope until the hammer: what was opened last, {seat, seats,
 *              kind: 'bid', amount, status, reason, raw_value, left} with `seats` the seats of
 *              those envelopes in seat order and `left` the number still closed. For one envelope
 *              `seats` is [seat] and the rest is its own; for the bids of nothing that open
 *              together `seat` is null, amount 0, status 'ok', reason and raw_value null. Else null
 * `ctx.trueValue` supplies the true value when the hammer record lacks it, and `ctx.rest` is the
 * rest of the head of this file.
 */
export function frameAt(lot, t, ctx = {}) {
  const plan = layout(lot, ctx.rest ?? null);
  const at = clamp(Number.isFinite(t) ? t : 0, 0, plan.total);
  const hammer = lot.hammer ?? {};
  const verdict = verdictOf(lot);
  const hammered = at >= plan.verdictAt;
  const paid = new Map(paymentsOf(hammer).map((p) => [p.seat, p.amount]));

  const envelopes = plan.rows.map((row, order) => {
    const start = plan.openStart(order);
    const state = at < start ? 'sealed' : at < start + TIMING.open ? 'opening' : 'open';
    const shown = state !== 'sealed';
    return {
      seat: row.seat,
      order,
      state,
      progress: clamp((at - start) / TIMING.open, 0, 1),
      bid: shown ? row.bid : null,
      status: shown ? row.status : null,
      reason: shown ? row.reason : null,
      raw_value: shown ? row.raw_value : null,
      winner: hammered && row.seat === verdict.winner,
      pays: hammered ? (paid.get(row.seat) ?? 0) : null,
    };
  });

  let top = null;
  for (const e of envelopes) {
    if (e.state === 'open' && e.bid > 0 && (top === null || e.bid >= top.bid)) top = e;
  }
  const opening = envelopes.find((e) => e.state === 'opening');
  const opened = envelopes.filter((e) => e.state !== 'sealed');
  const last = opened.at(-1);
  let turn = null;
  if (!hammered && last !== undefined) {
    // The envelopes that open together have one turn among them.
    const shared = last.order < plan.together;
    turn = {
      seat: shared ? null : last.seat,
      seats: shared ? plan.rows.slice(0, plan.together).map((row) => row.seat).sort((a, b) => a - b) : [last.seat],
      kind: 'bid',
      amount: shared ? 0 : last.bid,
      status: shared ? 'ok' : last.status,
      reason: shared ? null : last.reason,
      raw_value: shared ? null : last.raw_value,
      left: envelopes.length - opened.length,
    };
  }

  const trueValue = hammer.true_value ?? ctx.trueValue ?? null;
  const revealed = plan.blind && at >= plan.revealAt;
  let phase = 'done';
  if (at < TIMING.intro) phase = 'intro';
  else if (!hammered) phase = 'opening';
  else if (at < plan.revealAt) phase = 'verdict';
  else if (plan.blind && at < plan.revealAt + TIMING.reveal) phase = 'reveal';

  return {
    t: at,
    duration: plan.total,
    phase,
    envelopes,
    focus: opening === undefined || opening.order < plan.together ? null : opening.seat,
    leader: hammered ? verdict.winner : (top?.seat ?? null),
    turn,
    verdict: hammered ? verdict : null,
    reveal: revealed
      ? {
          true_value: trueValue,
          delta: !verdict.unsold && trueValue !== null ? verdict.price - trueValue : null,
        }
      : null,
  };
}
