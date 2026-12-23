// How the secret missions went at one lot: the news for the moment the hammer has fallen.
//
// A shill has one lot, and that lot settles its mission either way. A collector is news only at
// the lot that completes the set. What was completed is copied from the replay, which got it from
// the engine. Missions are hole cards, so the page tells this only with the lens on.

import { verdictOf } from '../anim/verdict.js';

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
