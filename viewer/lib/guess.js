// The audience's guess: which lot of a night is asked about on a card of its own, who can be
// picked before the bids of the other lots, what there is to choose from, whether a choice was
// right and how many were. Pure functions of the replay and of what was picked, which lives in
// lib/state.js and is never sent anywhere.

import { envelopeOrder } from '../anim/envelopes.js';
import { verdictOf } from '../anim/verdict.js';

/** The bounds of the price bands, as shares of the tier of the lot. */
const SHARES = Object.freeze([0.6, 0.8, 1, 1.2]);
const LEAST_TIER = 10; // below this the rounded bounds would run into one another

/**
 * The seats that have an envelope, in the order of their numbers. Never that of the bids: the
 * envelopes open from the lowest to the highest, and their order would give the result away.
 */
export function seatsToGuess(lot) {
  return envelopeOrder(lot)
    .map((row) => row.seat)
    .sort((a, b) => a - b);
}

/**
 * The seats that take part in a lot, in the order of their numbers: what the audience can pick
 * before the bids of a lot. These are the seats the lot lists as active, and when it lists
 * none, those that have an envelope.
 */
export function candidatesOf(lot) {
  const active = [...new Set(lot.active ?? [])].sort((a, b) => a - b);
  return active.length > 0 ? active : seatsToGuess(lot);
}

/** A lot that can be asked about: a blind box that was sold, with a bid to guess at. */
function askable(lot) {
  const tier = lot.item?.tier;
  return (
    lot.format === 'blind_box' &&
    !verdictOf(lot).unsold &&
    Number.isInteger(tier) &&
    tier >= LEAST_TIER &&
    seatsToGuess(lot).length >= 2
  );
}

/** The number of the lot of the question, the last one of the night that can be asked, or null. */
export function guessLotOf(model) {
  return model.lots.findLast(askable)?.lot ?? null;
}

const cuts = (tier) => SHARES.map((share) => Math.round(tier * share));

/**
 * The five price bands of a tier, from the lowest: [{from, to}]. Both ends are part of the band,
 * and null means that it is open on that side.
 */
export function bandsOf(tier) {
  const [a, b, c, d] = cuts(tier);
  return [
    { from: null, to: a - 1 },
    { from: a, to: b - 1 },
    { from: b, to: c - 1 },
    { from: c, to: d - 1 },
    { from: d, to: null },
  ];
}

/** The band, 0 to 4, that a price falls in. */
export function bandAt(tier, price) {
  return cuts(tier).filter((cut) => price >= cut).length;
}

/**
 * How a guess {seat, band} fared, part by part: {seat: null | {seat, hit}, band: null | {band,
 * hit}}. A part that was not picked is null.
 */
export function judgeGuess(lot, guess) {
  const verdict = verdictOf(lot);
  const { seat = null, band = null } = guess;
  return {
    seat: seat === null ? null : { seat, hit: !verdict.unsold && seat === verdict.winner },
    band: band === null ? null : { band, hit: !verdict.unsold && band === bandAt(lot.item.tier, verdict.price) },
  };
}

/**
 * How the viewer has done tonight, {hits, total}: the lots on which a seat was picked, before
 * the bids (state.bets, lib/state.js) or on the card of the question, and whose hammer has been
 * shown (state.shown). A lot that was not sold does not count.
 */
export function tallyOf(model, state) {
  const picks = new Map(Object.entries(state.bets ?? {}).map(([lot, seat]) => [Number(lot), seat]));
  const { guess } = state;
  if (guess?.status === 'answered' && guess.seat !== null) picks.set(guess.lot, guess.seat);
  let hits = 0;
  let total = 0;
  for (const [lotNo, seat] of picks) {
    const lot = model.lot(lotNo);
    if (lot === null || state.shown?.[lotNo] !== 'hammer') continue;
    const verdict = verdictOf(lot);
    if (verdict.unsold) continue;
    total += 1;
    if (verdict.winner === seat) hits += 1;
  }
  return { hits, total };
}
