// The audience's guess: which lot of a night is asked about, what there is to choose from, and
// whether a choice was right. Pure functions of the replay. Nothing that is picked here is kept
// or sent anywhere.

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
