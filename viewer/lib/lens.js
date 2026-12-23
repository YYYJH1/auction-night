// The hole-card lens: what the players did not see.
//
// Everything here comes from replay.reveal: private budgets, values and appraisals, secret
// missions, battle plans, mind-reading guesses with the truth, and inner monologues. The
// lens never changes the public record. The stage draws it, or leaves it out, as one switch.
//
// The lens shows what a seat has in hand before it shows what the seat means to do, so that a
// reader can still pick who will take a lot. The hand is there from the start of the lot. The plan
// for the lot is told once its hammer has fallen, and what a seat wrote before the first lot about
// the whole night once the night is over.

import { stars } from './format.js';
import { rankingOf } from './standings.js';
import { STR } from './strings.js';

// The engine cuts a monologue at this many characters, often in the middle of a sentence.
const THOUGHT_LIMIT = 100;
const SENTENCE_END = /[。！？…!?.」』”’）)】]$/u;

// A figure, of half or full width, or a lot named in Chinese numerals, such as 六号 or 第六件. A
// count of things, such as 两件, names no lot.
const LOT_NAMED = /[0-9０-９]|第[一二两三四五六七八九十百零〇]+件|[一二两三四五六七八九十百零〇]+号/;

/** A monologue as the page shows it, marked with …… when it was cut off in the middle. */
export function wholeThought(text) {
  return Array.from(text).length >= THOUGHT_LIMIT && !SENTENCE_END.test(text) ? `${text}……` : text;
}

/**
 * Whether what a seat says about the part it means to play names a lot or a figure, and so tells
 * what the seat means to do.
 */
export function namesLot(text) {
  return LOT_NAMED.test(text);
}

/** The mission of a seat in words. */
export function missionText(mission) {
  if (mission === null || mission === undefined) return '';
  if (mission.kind === 'collector') return STR.lens.collector(mission.need, mission.tag);
  if (mission.kind === 'shill') return STR.lens.shill(mission.target_lot, mission.threshold_price);
  return STR.lens.missionUnknown;
}

/**
 * The worth of the lot to a seat and what the seat has left to spend before it, in one line.
 * `card` is what lensFor returns. What the replay does not know is left out.
 */
export function cardsLine(card) {
  return STR.lens.cards(card.valueKind, card.value, card.remaining);
}

/**
 * Everything the lens shows for one seat at one lot. Missing pieces are null, never invented.
 * `plan` holds the stars and the amount that the seat planned for this lot, and the part that it
 * meant to play.
 */
export function lensFor(model, seat, lotNo) {
  const values = model.reveal.values[seat] ?? {};
  const signals = model.reveal.signals[seat] ?? {};
  const appraisal = signals[lotNo] ?? null;
  const value = values[lotNo] ?? null;
  const plan = model.plan(seat);
  const mission = model.mission(seat);
  const budget = model.reveal.budgets[seat] ?? null;
  const index = lotNo - 1;
  const level = plan?.priorities[index] ?? null;
  return {
    seat,
    budget,
    remaining: budget === null ? null : model.remainingBefore(seat, lotNo),
    valueKind: appraisal !== null ? 'appraisal' : value !== null ? 'value' : null,
    value: appraisal ?? value,
    mission: mission === null ? null : { kind: mission.kind, text: missionText(mission) },
    plan:
      plan === null
        ? null
        : {
            level,
            stars: level === null ? '' : stars(level),
            budget: plan.budget_plan[index] ?? null,
            split: model.splitPlans,
            persona: plan.persona,
          },
    guess: model.guess(lotNo, seat),
  };
}

/**
 * A bid `value` in the terms of `format`, as the words of a seat have it after the hammer: what it
 * bid, the price at which it left an English auction (0 is no part in it), or the price at which
 * it would take a falling one.
 */
export function bidWords(value, format) {
  if (format === 'english') return value === 0 ? STR.english.chip.skip : STR.mind.exit(value);
  return format === 'dutch' ? STR.mind.grab(value) : STR.now.bid(value);
}

/**
 * What a seat had planned for a lot and what it did, on one line: the stars it gave the lot, the
 * amount it planned for it and its last bid, as far as the replay has them. `plan` is that of
 * lensFor, `bid` is that of lastBids (ui/mind.js), undefined when the replay records none, and
 * `format` is that of the lot. `paid`, given for the winner, is what it paid, told where that is
 * less than it bid. Empty when the plan has neither stars nor an amount for the lot.
 */
export function planLine(plan, bid, format, paid = null) {
  const parts = [];
  if (plan !== null && plan.stars !== '') parts.push(STR.mind.priority(plan.stars));
  if (plan !== null && plan.budget !== null) parts.push(plan.split ? STR.mind.setAside(plan.budget) : STR.mind.atMost(plan.budget));
  if (parts.length === 0) return '';
  if (bid?.status === 'abstain') parts.push(STR.mind.noBid);
  else if (Number.isInteger(bid?.value)) {
    parts.push(STR.mind.actually(bidWords(bid.value, format)));
    if (paid !== null && paid < bid.value) parts.push(STR.mind.paid(paid));
  }
  return STR.mind.join(parts);
}

/**
 * What each seat planned before the first lot about the whole night, as [{seat, rank, thought,
 * persona}] in the order of the ranking, with the seats without a rank last, in seat order.
 * `thought` is the opening monologue as the page shows it, and `persona` the part that the seat
 * meant to play when its card leaves that out (namesLot). Either may be null. Once a seat has
 * either, every ranked seat is listed, so that the ones with neither show as such, and a seat
 * without a rank only with one of them. Nothing is listed when no seat has either, nor for a
 * replay that ranks nobody, for these are told with the ranking of the night.
 */
export function openingsOf(model) {
  const ranking = rankingOf(model);
  if (ranking === null) return [];
  const places = new Map(ranking.ranked.map((score) => [score.seat, score.rank]));
  const others = model.seatNos.filter((seat) => !places.has(seat)).sort((a, b) => a - b);
  const openings = [...places.keys(), ...others]
    .map((seat) => {
      const thought = model.planThought(seat);
      const persona = model.plan(seat)?.persona ?? null;
      return {
        seat,
        rank: places.get(seat) ?? null,
        thought: thought === null ? null : wholeThought(thought.text),
        persona: persona !== null && namesLot(persona) ? persona : null,
      };
    });
  const told = (opening) => opening.thought !== null || opening.persona !== null;
  return openings.some(told) ? openings.filter((opening) => opening.rank !== null || told(opening)) : [];
}
