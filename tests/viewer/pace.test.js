// The pace of a lot that is watched line by line: which lots ask who will win, how long the
// pictures of the bids rest on a seat while its line is read again, and that neither the asking
// nor the length on the clock tells how the lot ends.

import assert from 'node:assert/strict';
import test from 'node:test';

import * as dutch from '../../viewer/anim/dutch.js';
import * as english from '../../viewer/anim/english.js';
import * as envelopes from '../../viewer/anim/envelopes.js';
import { animationFor } from '../../viewer/anim/index.js';
import * as summary from '../../viewer/anim/summary.js';
import { candidatesOf, guessLotOf, seatsToGuess } from '../../viewer/lib/guess.js';
import { linkTarget, momentStart } from '../../viewer/lib/highlights.js';
import { cardsLine, lensFor } from '../../viewer/lib/lens.js';
import { glancesOf, linesOf } from '../../viewer/lib/lines.js';
import { askSeconds, readingScriptOf } from '../../viewer/lib/pace.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { READING, stateAt } from '../../viewer/lib/script.js';
import { CLOCKS, loadNight, modelOf, MOCK, NIGHTS, SEALED } from './helpers.js';

const near = (a, b, message = '') => assert.ok(Math.abs(a - b) < 1e-9, `${message} ${a} is not ${b}`);

/** Every night the tests play: the seven published ones and the three fixtures. */
const EVERY = [
  ...NIGHTS.map((path) => [path, indexReplay(loadNight(path))]),
  ...[SEALED, CLOCKS, MOCK].map((name) => [name, modelOf(name)]),
];

/** Call `use` with every lot of every night. */
function eachLot(use) {
  for (const [file, model] of EVERY) for (const lot of model.lots) use(model, lot, `${file} lot ${lot.lot}`);
}

// ---------------------------------------------------------------- what the seats that take part

test('the seats that take part are the active ones in seat order, else those with an envelope', () => {
  assert.deepEqual(candidatesOf({ active: [5, 2, 8, 2] }), [2, 5, 8]);
  eachLot((model, lot, where) => {
    const seats = candidatesOf(lot);
    assert.deepEqual(seats, [...seats].sort((a, b) => a - b), where);
    assert.deepEqual(seats, lot.active.length > 0 ? [...new Set(lot.active)].sort((a, b) => a - b) : seatsToGuess(lot), where);
  });
  const sealed = modelOf(SEALED).lot(1);
  assert.deepEqual(candidatesOf({ ...sealed, active: [] }), seatsToGuess(sealed));
});

test('a lot is asked about when two seats can be picked, but not the lot of the question', () => {
  const two = { lot: 3, active: [1, 2], hammer: {}, actions: [] };
  assert.equal(askSeconds(two, null), READING.ask);
  assert.equal(askSeconds(two, 3), 0, 'the question has a card of its own');
  assert.equal(askSeconds({ ...two, active: [4] }, null), 0, 'one seat is nothing to pick from');
  assert.equal(askSeconds({ ...two, active: [] }, null), 0);
  assert.equal(askSeconds({ ...two, hammer: { unsold: true } }, null), READING.ask, 'sold or not makes no difference');
  assert.equal(askSeconds({ ...two, lot: 1 }, null), READING.askFirst);
  assert.ok(READING.askFirst > READING.ask, 'the viewer meets the question on the first lot');
  for (const [file, model] of EVERY) {
    const guessLot = guessLotOf(model);
    for (const lot of model.lots) {
      const asked = askSeconds(lot, guessLot);
      assert.equal(asked, lot.lot === guessLot || candidatesOf(lot).length < 2 ? 0 : lot.lot === 1 ? 12 : 6, `${file} lot ${lot.lot}`);
    }
  }
});

test('the scripts of the reading pace: the asking where the lot has it, the same on both sides of the lens', () => {
  for (const [file, model] of EVERY) {
    const guessLot = guessLotOf(model);
    for (const lot of model.lots) {
      const where = `${file} lot ${lot.lot}`;
      const anim = animationFor(lot.format);
      const lit = readingScriptOf(model, lot, anim, { lens: true, guessLot });
      const dark = readingScriptOf(model, lot, anim, { lens: false, guessLot });
      assert.equal(lit.askAt === null, askSeconds(lot, guessLot) === 0, where);
      // Only the host differs: what is said, the asking and the bids take the same time.
      const before = (script) => script.beats.filter((beat) => beat.kind !== 'host' && beat.kind !== 'tail');
      assert.deepEqual(before(lit), before(dark), where);
      assert.equal(lit.bidStart, dark.bidStart, where);
      assert.equal(lit.hammerAt, dark.hammerAt, where);
      const rest = glancesOf(model, lot);
      assert.equal(lit.bidSeconds, anim.duration(lot, rest), where);
      for (const script of [lit, dark]) {
        // The hammer of the script is where the picture shows the hammer: the link of a highlight
        // lands there.
        const frame = anim.frameAt(lot, stateAt(script, script.hammerAt).bidT, { lens: true, rest });
        assert.notEqual(frame.verdict, null, `${where}: no hammer at hammerAt`);
        assert.equal(anim.frameAt(lot, stateAt(script, script.hammerAt - 0.01).bidT, { rest }).verdict, null, where);
      }
    }
  }
});

test('a look back at a line takes its characters and the pledge at eighteen a second', () => {
  const [, model] = EVERY[1];
  const lot = model.lot(1);
  const glances = glancesOf(model, lot);
  assert.deepEqual(Object.keys(glances).map(Number).sort(), lot.talk.map((t) => t.seat).sort());
  for (const line of linesOf(model, lot)) {
    const counted = [line.text, line.pledge].filter(Boolean).join('').replace(/\s/g, '');
    near(glances[line.seat], Array.from(counted).length / 18, `seat ${line.seat}`);
  }
});

// -------------------------------------------------------------------------- envelopes

/** A sealed lot with these bids: the highest wins and pays it. */
function sealedLot(bids, extra = {}) {
  const winner = Number(Object.entries(bids).sort((a, b) => b[1] - a[1])[0][0]);
  return {
    lot: 1,
    format: 'sealed_first',
    active: Object.keys(bids).map(Number),
    actions: [],
    hammer: { format: 'sealed_first', winner, price: bids[winner], payments: { [winner]: bids[winner] }, bids, unsold: false, tie_broken: false, tied: [], newly_out: [] },
    ...extra,
  };
}

test('the envelopes rest on a bid above nothing as long as its line takes, within bounds', () => {
  const lot = sealedLot({ 1: 0, 2: 10, 3: 20, 4: 30 });
  const rest = { 1: 9, 2: 0.1, 3: 1.2, 4: 9 };
  const { open, gap, intro, verdict, tail, gapMost } = envelopes.TIMING;
  assert.equal(gapMost, 1.8);
  // Order: 1 (bid 0, the usual pause), 2 (0.1 is below the usual one), 3, 4 (the longest).
  const gaps = [gap, gap, 1.2, gapMost];
  const plan = envelopes.layout(lot, rest);
  let at = intro;
  plan.rows.forEach((row, i) => {
    near(plan.openStart(i), at, `envelope ${i}`);
    at += open + gaps[i];
  });
  near(plan.verdictAt, at);
  // The rest that the bid of nothing did not get is waited out after the verdict.
  near(plan.total, at + (gapMost - gap) + verdict + tail);
  near(envelopes.duration(lot, rest), plan.total);
  near(envelopes.hammerAt(lot, rest), plan.verdictAt);
  near(animationFor(lot.format).afterHammer(lot, rest), plan.total);
  const blind = sealedLot({ 1: 5, 2: 10 }, { format: 'blind_box' });
  near(animationFor('blind_box').afterHammer(blind, { 1: 1.5 }), envelopes.layout(blind, { 1: 1.5 }).revealAt);
});

test('with a rest the length of a lot on the clock does not tell which bids were nothing', () => {
  const rest = { 1: 1.7, 2: 0.9, 3: 1.2, 4: 1.1 };
  const bids = [{ 1: 0, 2: 10, 3: 20, 4: 30 }, { 1: 0, 2: 0, 3: 0, 4: 30 }, { 1: 40, 2: 10, 3: 20, 4: 30 }, { 1: 7, 2: 9, 3: 0, 4: 1 }];
  for (const format of ['sealed_first', 'blind_box']) {
    const lengths = bids.map((b) => envelopes.duration(sealedLot(b, { format }), rest));
    assert.deepEqual(lengths, lengths.map(() => lengths[0]), format);
  }
  const blind = envelopes.layout(sealedLot(bids[1], { format: 'blind_box' }), rest);
  // The three bids of nothing open together: what their own turns and looks would have taken is
  // waited out before the box opens.
  const { open, gap, zeros, verdict } = envelopes.TIMING;
  const looks = (1.7 - 0.3) + (0.9 - 0.3) + (1.2 - 0.3);
  near(blind.revealAt - blind.verdictAt, verdict + looks + 3 * (open + gap) - (open + zeros), 'waited out before the box opens');
});

test('without a rest the envelopes keep their times exactly, and an empty rest keeps the length', () => {
  eachLot((model, lot, where) => {
    if (animationFor(lot.format).id !== 'envelopes') return;
    const rows = envelopes.envelopeOrder(lot);
    const n = rows.length;
    const plain = envelopes.layout(lot);
    const { intro, open, gap, verdict, reveal, tail } = envelopes.TIMING;
    assert.equal(plain.verdictAt, intro + n * (open + gap), where);
    assert.equal(plain.total, plain.verdictAt + verdict + (plain.blind ? reveal : 0) + tail, where);
    assert.deepEqual(rows.map((_, i) => plain.openStart(i)), rows.map((_, i) => intro + i * (open + gap)), where);
    assert.equal(plain.together, 0, where);
    assert.equal(envelopes.duration(lot), envelopes.duration(lot, {}), where);
    assert.equal(envelopes.duration(lot, null), plain.total, where);
    const nothings = rows.filter((row) => row.bid === 0).length;
    assert.equal(envelopes.layout(lot, {}).together, nothings > 1 ? nothings : 0, where);
  });
});

test('the turn is the envelope opened last, from the first one until the hammer', () => {
  const lot = sealedLot({ 1: 0, 2: 10, 3: 20 });
  const plan = envelopes.layout(lot);
  const turnAt = (t) => envelopes.frameAt(lot, t).turn;
  assert.equal(turnAt(0), null);
  assert.equal(turnAt(plan.openStart(0) - 0.001), null);
  assert.deepEqual(turnAt(plan.openStart(0)), { seat: 1, seats: [1], kind: 'bid', amount: 0, status: 'ok', reason: null, raw_value: null, left: 2 });
  assert.deepEqual(turnAt(plan.openStart(1) - 0.001), turnAt(plan.openStart(0)), 'held between two envelopes');
  assert.deepEqual([turnAt(plan.openStart(1)).seat, turnAt(plan.openStart(1)).left], [2, 1]);
  assert.deepEqual([turnAt(plan.openStart(2)).seat, turnAt(plan.openStart(2)).left], [3, 0]);
  assert.equal(turnAt(plan.verdictAt - 0.001).seat, 3);
  assert.equal(turnAt(plan.verdictAt), null);
  assert.equal(turnAt(plan.total), null);
});

test('what the lens knows about a bid beyond its number, and nothing without the lens', () => {
  const none = { abstained: false, muted: false, clamped: false };
  assert.deepEqual(envelopes.bidNotes({ status: 'ok', reason: null, raw_value: null }, true), none);
  assert.deepEqual(envelopes.bidNotes({ status: 'abstain', reason: 'timeout', raw_value: null }, true), { ...none, abstained: true });
  assert.deepEqual(envelopes.bidNotes({ status: 'abstain', reason: 'budget_aborted', raw_value: null }, true), { ...none, abstained: true, muted: true });
  assert.deepEqual(envelopes.bidNotes({ status: 'clamped', reason: null, raw_value: 140 }, true), { ...none, clamped: true });
  assert.deepEqual(envelopes.bidNotes({ status: 'clamped', reason: null, raw_value: null }, true), none);
  for (const status of ['ok', 'abstain', 'clamped', 'kept_previous']) {
    assert.deepEqual(envelopes.bidNotes({ status, reason: 'budget_aborted', raw_value: 9 }, false), none, status);
    assert.deepEqual(envelopes.bidNotes({ status, reason: 'budget_aborted', raw_value: 9 }, undefined), none, status);
  }
});

// ------------------------------------------------------------------- the English bar

/** An English lot: each exit {seat, price, remaining}, the winner paying the last exit. */
function englishLot(exits, winner) {
  const price = exits.at(-1).price;
  return {
    lot: 1,
    format: 'english',
    item: { reserve: 0 },
    active: [...exits.map((e) => e.seat), winner],
    actions: [],
    dropouts: exits.map((e) => ({ ...e, participated: true })),
    hammer: { format: 'english', winner, price, payments: { [winner]: price }, bids: null, unsold: false, tie_broken: false, tied: [], newly_out: [] },
  };
}

test('the bar rests after an exit as long as that line takes, within bounds', () => {
  const lot = englishLot([{ seat: 1, price: 20, remaining: [2, 3, 4] }, { seat: 2, price: 30, remaining: [3, 4] }, { seat: 3, price: 40, remaining: [4] }], 4);
  const rest = { 1: 0.2, 2: 1.4, 3: 9 };
  assert.equal(english.TIMING.holdMost, 1.8);
  const plan = english.layout(lot, { rest });
  const holds = plan.stops.map((stop) => stop.t2 - stop.t1);
  near(holds[0], english.TIMING.hold);
  near(holds[1], 1.4);
  near(holds[2], english.TIMING.holdMost);
  near(english.duration(lot, rest), plan.total);
  near(english.hammerAt(lot, rest), plan.verdictAt);
  const plain = english.layout(lot);
  assert.ok(plain.stops.every((stop) => stop.t2 === stop.t1 + english.TIMING.hold));
  assert.equal(english.duration(lot), english.duration(lot, {}));
});

test('the turn of the English bar is the seat that left last, with how many are still in', () => {
  const lot = englishLot([{ seat: 1, price: 20, remaining: [2, 3] }, { seat: 2, price: 30, remaining: [3] }], 3);
  const plan = english.layout(lot);
  const [first, second] = plan.stops;
  const turnAt = (t, ctx) => english.frameAt(lot, t, ctx).turn;
  assert.equal(turnAt(0), null);
  assert.equal(turnAt(first.t1 - 0.001), null, 'nobody has left yet');
  assert.deepEqual(turnAt(first.t1), { seat: 1, kind: 'exit', amount: 20, left: 2 });
  assert.deepEqual(turnAt(second.t1 - 0.001), turnAt(first.t1));
  assert.deepEqual(turnAt(second.t1), { seat: 2, kind: 'exit', amount: 30, left: 1 });
  assert.equal(turnAt(plan.verdictAt), null);
  // A replay that does not say who is left gives no count.
  const silent = englishLot([{ seat: 1, price: 20 }], 3);
  assert.deepEqual(english.frameAt(silent, english.layout(silent).stops[0].t1).turn, { seat: 1, kind: 'exit', amount: 20, left: null });
});

test('the Dutch clock and the picture of an unknown format have no turn', () => {
  const clocks = modelOf(CLOCKS).lot(2);
  for (let t = 0; t <= dutch.duration(clocks) + 0.5; t += 0.1) assert.equal(dutch.frameAt(clocks, t).turn, null);
  for (let t = 0; t <= summary.duration() + 0.5; t += 0.1) assert.equal(summary.frameAt({ format: 'raffle' }, t).turn, null);
});

test('every turn of every lot names a seat of the lot and the number the replay has for it', () => {
  eachLot((model, lot, where) => {
    const anim = animationFor(lot.format);
    const rest = glancesOf(model, lot);
    const seen = [];
    for (let t = 0; t <= anim.duration(lot, rest) + 0.1; t += 0.05) {
      const frame = anim.frameAt(lot, t, { lens: true, rest });
      if (frame.turn === null) continue;
      assert.equal(frame.verdict, null, where);
      // An envelope turn lists its seats; a seat that leaves the English bar is the only one.
      const key = (turn) => String(turn.seats ?? turn.seat);
      if (seen.length === 0 || key(seen.at(-1)) !== key(frame.turn)) seen.push(frame.turn);
    }
    if (anim.id === 'envelopes') {
      const rows = envelopes.envelopeOrder(lot);
      // The bids of nothing open together, as one turn, when there are two or more.
      const nothings = rows.filter((row) => row.bid === 0);
      const together = nothings.length > 1 ? nothings : [];
      const wanted = rows.slice(together.length).map((row) => [row.seat, [row.seat], row.bid]);
      if (together.length > 0) wanted.unshift([null, together.map((row) => row.seat).sort((a, b) => a - b), 0]);
      assert.deepEqual(seen.map((turn) => [turn.seat, turn.seats, turn.amount]), wanted, where);
    } else if (anim.id === 'english') {
      const exits = english.exitsOf(lot);
      assert.deepEqual(seen.map((turn) => [turn.seat, turn.amount]), exits.map((e) => [e.seat, e.price]), where);
    } else assert.deepEqual(seen, [], where);
  });
});

// ------------------------------------------------------------------------- the cards

test('the line of cards: what the lot is worth to the seat and what it has left, either or both', () => {
  assert.equal(cardsLine({ valueKind: 'value', value: 180, remaining: 113 }), '估值 180 · 还剩 113');
  assert.equal(cardsLine({ valueKind: 'appraisal', value: 204, remaining: 150 }), '鉴定价 204 · 还剩 150');
  assert.equal(cardsLine({ valueKind: null, value: null, remaining: 150 }), '还剩 150');
  assert.equal(cardsLine({ valueKind: 'value', value: 0, remaining: 0 }), '估值 0 · 还剩 0');
  assert.equal(cardsLine({ valueKind: null, value: null, remaining: null }), '');
  const [, model] = EVERY[1];
  for (const lot of model.lots) {
    for (const seat of model.seatNos) {
      const card = lensFor(model, seat, lot.lot);
      const line = cardsLine(card);
      if (card.remaining !== null) assert.ok(line.endsWith(`还剩 ${card.remaining}`), line);
    }
  }
});

test('the monologues of the bidding go with the line of their seat, in the order of the night', () => {
  let several = 0;
  eachLot((model, lot, where) => {
    for (const line of linesOf(model, lot, { lens: true })) {
      const own = model.thoughts(lot.lot, line.seat).filter((t) => ['english_init', 'english_revise', 'dutch', 'sealed'].includes(t.phase));
      assert.deepEqual(line.bids, own.map(({ phase, text }) => ({ phase, text })), `${where} seat ${line.seat}`);
      if (line.bids.length > 1) several += 1;
    }
    for (const line of linesOf(model, lot)) assert.deepEqual([line.bids, line.thought, line.guess], [[], null, null], where);
  });
  assert.ok(several > 0, 'some seats revise their price');
});

// ------------------------------------------------------------- the links of highlights

/** Call `use` with every highlight of every night that names a lot that was played, and with that lot. */
function eachLight(use) {
  for (const [file, model] of EVERY) {
    for (const light of model.highlights) {
      const lot = model.lot(light.lot);
      if (lot !== null) use(model, lot, light, `${file} highlight ${light.id}`);
    }
  }
}

/** The broken pledge and the shill that bought its own lot: the two that are about one bid. */
const aboutOneBid = (light) => (light.category === 'backstab' || light.category === 'shill_stuck') && light.seats.length > 0;
const scriptFor = (model, lot, lens = true) => readingScriptOf(model, lot, animationFor(lot.format), { lens, guessLot: guessLotOf(model) });

test('the link of a mind-reading miss lands on the hammer with the guesser', () => {
  let misses = 0;
  eachLight((model, lot, light, where) => {
    if (light.category !== 'mindread_miss') return;
    misses += 1;
    const script = scriptFor(model, lot);
    assert.deepEqual(linkTarget(lot, script, light), { t: script.hammerAt, seat: light.seats[0] }, where);
  });
  assert.ok(misses > 10, `${misses} misses`);
});

test('the link of a broken pledge, and of a shill that bought its own lot, lands where the bid of that seat comes up', () => {
  let linked = 0;
  let unnamed = 0;
  eachLight((model, lot, light, where) => {
    if (!aboutOneBid(light)) return;
    const [seat] = light.seats;
    for (const lens of [true, false]) {
      const script = scriptFor(model, lot, lens);
      const target = linkTarget(lot, script, light, { lens });
      // With the lens off the page does not say who the shill is, and so it does not stop on a bid.
      if (!lens && light.category === 'shill_stuck') {
        assert.deepEqual(target, { t: script.bidStart, seat: null }, `${where}, lens off`);
        unnamed += 1;
        continue;
      }
      const turn = animationFor(lot.format).turnsOf(lot, glancesOf(model, lot))[seat] ?? 0;
      assert.equal(target.seat, seat, where);
      near(target.t, script.bidStart + turn, where);
      assert.ok(target.t - script.bidStart >= turn && target.t < script.hammerAt, `${where}: ${target.t}`);
      linked += 1;
    }
  });
  assert.ok(linked >= 30 && unnamed >= 8, `${linked} linked, ${unnamed} unnamed`);
});

test('every other link lands where the lot begins it', () => {
  let others = 0;
  eachLight((model, lot, light, where) => {
    if (light.category === 'mindread_miss' || aboutOneBid(light)) return;
    others += 1;
    for (const lens of [true, false]) {
      const script = scriptFor(model, lot, lens);
      assert.deepEqual(linkTarget(lot, script, light, { lens }), { t: momentStart(lot, script, light), seat: null }, where);
    }
  });
  assert.ok(others > 10, `${others} others`);
});

test('a broken pledge or a shill without a seat lands where the lot begins it, and one whose bid has no moment where the bids begin', () => {
  const model = modelOf(SEALED);
  const lot = model.lot(2);
  const script = scriptFor(model, lot);
  for (const category of ['backstab', 'shill_stuck']) {
    const light = { lot: 2, category, seats: [], first_seq: lot.hammer_seq };
    assert.deepEqual(linkTarget(lot, script, light), { t: momentStart(lot, script, light), seat: null }, category);
    const absent = { ...light, seats: [9] };
    assert.deepEqual(linkTarget(lot, script, absent), { t: script.bidStart, seat: 9 }, `${category}: a seat that has no turn`);
  }
  // With the lens off a highlight of what a seat keeps to itself does not say which seat it is.
  const held = { lot: 2, category: 'backstab', basis: 'private', seats: [2], first_seq: lot.hammer_seq };
  assert.deepEqual(linkTarget(lot, script, held, { lens: false }), { t: script.bidStart, seat: null });
  assert.deepEqual(linkTarget(lot, script, held), { t: script.turnAt[2], seat: 2 });
});

test('the price of a seat comes up when its envelope opens, or with the climb that ends at it, and never on the Dutch clock', () => {
  const counts = { envelopes: 0, english: 0, dutch: 0, together: 0, waited: 0 };
  eachLot((model, lot, where) => {
    const anim = animationFor(lot.format);
    const rest = glancesOf(model, lot);
    const turns = anim.turnsOf(lot, rest);
    const frame = (t) => anim.frameAt(lot, t, { rest });
    if (anim.id === 'dutch') {
      counts.dutch += 1;
      assert.deepEqual(turns, {}, where);
    } else if (anim.id === 'envelopes') {
      counts.envelopes += 1;
      const seats = frame(0).envelopes.map((e) => e.seat);
      assert.deepEqual(Object.keys(turns).map(Number).sort((a, b) => a - b), [...seats].sort((a, b) => a - b), where);
      for (const seat of seats) {
        const stateAtTurn = (dt) => frame(turns[seat] + dt).envelopes.find((e) => e.seat === seat).state;
        assert.equal(stateAtTurn(-1e-6), 'sealed', `${where} seat ${seat}`);
        assert.equal(stateAtTurn(1e-6), 'opening', `${where} seat ${seat}`);
      }
      const { together, rows } = envelopes.layout(lot, rest);
      if (together > 0) {
        counts.together += 1;
        assert.equal(new Set(rows.slice(0, together).map((row) => turns[row.seat])).size, 1, `${where}: the bids of nothing`);
      }
    } else if (anim.id === 'english') {
      counts.english += 1;
      const { stops } = english.layout(lot, { rest });
      assert.deepEqual(Object.keys(turns).map(Number).sort((a, b) => a - b), english.seatsOf(lot), where);
      for (const seat of english.skipsOf(lot)) assert.equal(turns[seat], 0, `${where} seat ${seat} took no part`);
      let from = english.layout(lot, { rest }).start;
      for (const exit of english.exitsOf(lot)) {
        // The climb that ends with the leaving begins at the turn: the seat is still in then.
        const climb = english.climbSeconds(exit.price - from);
        const seatAt = (t) => frame(t).seats.find((s) => s.seat === exit.seat);
        if (climb > 0) {
          counts.waited += 1;
          assert.equal(frame(turns[exit.seat]).price, from, `${where} seat ${exit.seat}`);
          assert.equal(seatAt(turns[exit.seat] + climb - 1e-3).state, 'in', `${where} seat ${exit.seat}`);
        }
        assert.deepEqual([seatAt(turns[exit.seat] + climb + 1e-6).state, seatAt(turns[exit.seat] + climb + 1e-6).left_at], ['left', exit.price], `${where} seat ${exit.seat}`);
        from = exit.price;
      }
      const { winner } = lot.hammer;
      if (winner !== null && lot.hammer.unsold !== true) assert.equal(turns[winner], stops.at(-1).t0, `${where}: the winner`);
    } else assert.deepEqual(turns, {}, where);
  });
  assert.ok(Object.values(counts).every((n) => n > 0), JSON.stringify(counts));
});
