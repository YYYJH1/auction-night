// How the secret missions went at one lot: the news for the moment the hammer has fallen, and the
// figures of a shill that bought its own lot, for the sentence of that highlight.
//
// A shill has one lot, and that lot settles its mission either way. A collector is news only at
// the lot that completes the set. What was completed is copied from the replay, which got it from
// the engine. Missions are hole cards, so the page tells this only with the lens on.

import { exitsOf } from '../anim/english.js';
import { envelopeOrder } from '../anim/envelopes.js';
import { verdictOf } from '../anim/verdict.js';
import { isSealedFormat } from './format.js';

/** Why a shill failed: it bought the thing itself, nobody bought it, or the price stayed too low. */
function failureOf(mission, verdict, price) {
  if (verdict.unsold) return 'unsold';
  if (verdict.winner === mission.seat) return 'self';
  return mission.threshold_price !== null && price < mission.threshold_price ? 'low' : 'other';
}

/**
 * The missions that lot `lot` settled, in seat order: [{seat, kind, done, why, price, threshold,
 * need, tag, bonus}]. `why` is null for a completed mission, else 'self', 'unsold', 'low' or
 * 'other'. Empty for most lots.
 */
export function missionNews(model, lot) {
  const verdict = verdictOf(lot);
  const news = [];
  for (const seat of model.seatNos) {
    const mission = model.mission(seat);
    if (mission === null) continue;
    const { kind, completed: done, bonus, need, tag, threshold_price: threshold } = mission;
    if (kind === 'shill' && mission.target_lot === lot.lot) {
      const why = done ? null : failureOf(mission, verdict, verdict.price);
      news.push({ seat, kind, done, why, price: verdict.price, threshold, need, tag, bonus });
    } else if (kind === 'collector' && done && need !== null) {
      const last = [...mission.won_lots].sort((a, b) => a - b)[need - 1];
      if (last === lot.lot) news.push({ seat, kind, done, why: null, price: verdict.price, threshold, need, tag, bonus });
    }
  }
  return news.sort((a, b) => a.seat - b.seat);
}

/**
 * What `seat` paid for the trick when its mission was to make others pay for lot `lot` and it
 * bought that lot itself: {seat, lot, threshold, price, way, own, rival}, else null. `way` is
 * 'sealed', 'english' or 'other'. With envelopes `own` is the bid of the seat and `rival` the
 * highest of the others, null when they all bid nothing. On the English bar `own` is null, as the
 * seat never left and only the hole cards of the lot say where it would have, and `rival` is the
 * price at which the last seat left, null when none did. Elsewhere both are null, and a lot whose
 * envelopes do not include that of the seat counts as elsewhere.
 */
export function shillFacts(model, lot, seat) {
  const mission = model.mission(seat);
  if (mission?.kind !== 'shill' || mission.target_lot !== lot.lot || !Number.isFinite(mission.threshold_price)) return null;
  const verdict = verdictOf(lot);
  if (verdict.unsold || verdict.winner !== seat) return null;
  const facts = { seat, lot: lot.lot, threshold: mission.threshold_price, price: verdict.price, way: 'other', own: null, rival: null };
  if (isSealedFormat(lot.format)) {
    const rows = envelopeOrder(lot);
    const mine = rows.find((row) => row.seat === seat);
    if (mine === undefined) return facts;
    const highest = Math.max(0, ...rows.filter((row) => row !== mine).map((row) => row.bid));
    Object.assign(facts, { way: 'sealed', own: mine.bid, rival: highest > 0 ? highest : null });
  } else if (lot.format === 'english') {
    Object.assign(facts, { way: 'english', rival: exitsOf(lot).at(-1)?.price ?? null });
  }
  return facts;
}
