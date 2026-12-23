import assert from 'node:assert/strict';
import test from 'node:test';

import { duration, envelopeOrder, frameAt, layout, TIMING } from '../../viewer/anim/envelopes.js';
import { isSealedFormat } from '../../viewer/lib/format.js';
import { glancesOf } from '../../viewer/lib/lines.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { fixture, loadFixture, loadNight, modelOf, NIGHTS, SEALED } from './helpers.js';

const STEP = TIMING.open + TIMING.gap;

/** A sealed lot in the shape of a replay timeline entry (string keys, as in the JSON file). */
function lotOf(format, bids, options = {}) {
  const { winner = null, price = 0, payments, actions = [], true_value, unsold = winner === null, tied = [] } = options;
  const hammer = {
    format,
    winner,
    price,
    payments: payments ?? (winner === null ? {} : { [winner]: price }),
    bids,
    unsold,
    tie_broken: tied.length > 0,
    tied,
    newly_out: [],
  };
  if (true_value !== undefined) hammer.true_value = true_value;
  return { lot: 1, format, active: Object.keys(bids).map(Number), actions, hammer };
}

const sealedAt = (_lot, order) => TIMING.intro + order * STEP;
const verdictAt = (lot) => layout(lot).verdictAt;
const deepFreeze = (x) => {
  if (x && typeof x === 'object') for (const v of Object.values(x)) deepFreeze(v);
  return Object.freeze(x);
};

// -------------------------------------------------------------------------------- order

test('envelopes open from the lowest bid to the highest', () => {
  const lot = lotOf('sealed_first', { 1: 50, 2: 10, 3: 30, 4: 90 }, { winner: 4, price: 90 });
  assert.deepEqual(envelopeOrder(lot).map((r) => r.seat), [2, 3, 1, 4]);
  assert.deepEqual(envelopeOrder(lot).map((r) => r.bid), [10, 30, 50, 90]);
});

test('equal bids: the winner named by the replay opens last, otherwise the lower seat first', () => {
  const bids = { 1: 40, 2: 40, 3: 10, 4: 40 };
  assert.deepEqual(envelopeOrder(lotOf('sealed_first', bids, { winner: 1, price: 40, tied: [1, 2, 4] })).map((r) => r.seat), [3, 2, 4, 1]);
  assert.deepEqual(envelopeOrder(lotOf('sealed_first', bids, { winner: 2, price: 40, tied: [1, 2, 4] })).map((r) => r.seat), [3, 1, 4, 2]);
  assert.deepEqual(envelopeOrder(lotOf('sealed_first', bids, { winner: 4, price: 40, tied: [1, 2, 4] })).map((r) => r.seat), [3, 1, 2, 4]);
  assert.deepEqual(envelopeOrder(lotOf('sealed_first', { 1: 5, 2: 5 })).map((r) => r.seat), [1, 2], 'unsold: by seat');
});

test('zero bids and abstentions open first', () => {
  const lot = lotOf('sealed_second', { 1: 0, 2: 0, 3: 5 }, {
    winner: 3,
    price: 0,
    actions: [{ seq: 1, seat: 1, phase: 'sealed', status: 'abstain', reason: 'timeout' }],
  });
  assert.deepEqual(envelopeOrder(lot).map((r) => [r.seat, r.status]), [[1, 'abstain'], [2, 'ok'], [3, 'ok']]);
});

test('the order depends on the bids only: the same bids in another seat order open the same way', () => {
  const a = envelopeOrder(lotOf('all_pay', { 1: 7, 2: 3, 3: 9 }, { winner: 3, price: 9 }));
  const b = envelopeOrder(lotOf('all_pay', { 3: 9, 2: 3, 1: 7 }, { winner: 3, price: 9 }));
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------------- frames

test('at the start every envelope is closed and shows nothing', () => {
  const lot = lotOf('sealed_first', { 1: 60, 2: 70 }, { winner: 2, price: 70, actions: [{ seq: 1, seat: 1, phase: 'sealed', status: 'clamped', value: 60, raw_value: 99 }] });
  const frame = frameAt(lot, 0);
  assert.equal(frame.phase, 'intro');
  assert.equal(frame.t, 0);
  for (const e of frame.envelopes) {
    assert.equal(e.state, 'sealed');
    assert.equal(e.progress, 0);
    assert.equal(e.bid, null);
    assert.equal(e.status, null);
    assert.equal(e.reason, null);
    assert.equal(e.raw_value, null);
    assert.equal(e.winner, false);
    assert.equal(e.pays, null);
  }
  assert.equal(frame.focus, null);
  assert.equal(frame.leader, null);
  assert.equal(frame.verdict, null);
  assert.equal(frame.reveal, null);
  assert.ok(!JSON.stringify(frame).includes('70'), 'no bid leaks into a closed frame');
});

test('envelopes open one after the other, each swinging open over its own second', () => {
  const lot = lotOf('sealed_first', { 1: 50, 2: 10, 3: 30 }, { winner: 1, price: 50 });
  const order = envelopeOrder(lot).map((r) => r.seat);
  for (let i = 0; i < 3; i += 1) {
    const frame = frameAt(lot, sealedAt(lot, i) + TIMING.open / 2);
    assert.equal(frame.phase, 'opening');
    assert.equal(frame.focus, order[i]);
    frame.envelopes.forEach((e, k) => {
      assert.equal(e.state, k < i ? 'open' : k === i ? 'opening' : 'sealed', `envelope ${k} while ${i} opens`);
    });
    assert.equal(frame.envelopes[i].progress, 0.5);
    assert.equal(frame.envelopes[i].bid, [10, 30, 50][i], 'the bid shows as soon as the envelope starts to open');
  }
});

test('between two envelopes nobody is opening', () => {
  const lot = lotOf('sealed_first', { 1: 50, 2: 10 }, { winner: 1, price: 50 });
  const frame = frameAt(lot, TIMING.intro + TIMING.open + TIMING.gap / 2);
  assert.equal(frame.focus, null);
  assert.deepEqual(frame.envelopes.map((e) => e.state), ['open', 'sealed']);
});

test('the leader is the highest open bid, and a tie goes to the one opened later', () => {
  const lot = lotOf('sealed_first', { 1: 50, 2: 10, 3: 30 }, { winner: 1, price: 50 });
  assert.equal(frameAt(lot, sealedAt(lot, 0) + TIMING.open + 0.01).leader, 2);
  assert.equal(frameAt(lot, sealedAt(lot, 1) + TIMING.open + 0.01).leader, 3);
  assert.equal(frameAt(lot, sealedAt(lot, 2) + TIMING.open + 0.01).leader, 1);
  const tie = lotOf('sealed_first', { 1: 40, 2: 40 }, { winner: 2, price: 40, tied: [1, 2] });
  assert.equal(frameAt(tie, sealedAt(tie, 1) - 0.01).leader, 1, 'the first of the tie is ahead until the second opens');
  assert.equal(frameAt(tie, sealedAt(tie, 1) + TIMING.open + 0.01).leader, 2);
});

test('a lot where nobody bid has no leader', () => {
  const lot = lotOf('sealed_first', { 1: 0, 2: 0 });
  assert.equal(frameAt(lot, sealedAt(lot, 1) + TIMING.open + 0.01).leader, null);
});

// ------------------------------------------------------------- winner and price: the replay

test('the hammer shows the winner, price and payments of the replay', () => {
  const lot = lotOf('sealed_second', { 1: 50, 2: 70, 3: 30 }, { winner: 2, price: 50 });
  const frame = frameAt(lot, verdictAt(lot));
  assert.equal(frame.phase, 'verdict');
  assert.deepEqual(frame.verdict, {
    unsold: false,
    winner: 2,
    price: 50,
    payments: [{ seat: 2, amount: 50 }],
    rule: 'second',
    blind: false,
    tie_broken: false,
    tied: [],
    newly_out: [],
  });
  assert.equal(frame.leader, 2);
  assert.deepEqual(frame.envelopes.filter((e) => e.winner).map((e) => e.seat), [2]);
  assert.equal(frame.envelopes.find((e) => e.seat === 2).pays, 50);
});

test('the winner and the price are read, never recomputed', () => {
  // The bids say seat 2 is highest and a first price auction would charge 70. The replay says
  // otherwise, and the frame must follow the replay.
  const lot = lotOf('sealed_first', { 1: 50, 2: 70, 3: 30 }, { winner: 1, price: 33, payments: { 1: 33 } });
  const frame = frameAt(lot, verdictAt(lot));
  assert.equal(frame.verdict.winner, 1);
  assert.equal(frame.verdict.price, 33);
  assert.deepEqual(frame.verdict.payments, [{ seat: 1, amount: 33 }]);
  assert.deepEqual(frame.envelopes.filter((e) => e.winner).map((e) => e.seat), [1]);
  assert.equal(frame.leader, 1);
  assert.equal(frame.envelopes.find((e) => e.seat === 2).pays, 0);
});

test('a tie is reported as the replay recorded it', () => {
  const lot = lotOf('sealed_first', { 1: 40, 2: 40, 3: 10 }, { winner: 2, price: 40, tied: [1, 2] });
  const { verdict } = frameAt(lot, verdictAt(lot));
  assert.equal(verdict.tie_broken, true);
  assert.deepEqual(verdict.tied, [1, 2]);
  assert.equal(verdict.winner, 2);
});

test('seats that ran out of budget are listed as the replay gives them', () => {
  const lot = lotOf('sealed_first', { 1: 40, 2: 10 }, { winner: 1, price: 40 });
  lot.hammer.newly_out = [1];
  assert.deepEqual(frameAt(lot, verdictAt(lot)).verdict.newly_out, [1]);
});

test('an unsold lot has no winner and nobody pays', () => {
  const lot = lotOf('sealed_second', { 1: 0, 2: 0 });
  const frame = frameAt(lot, verdictAt(lot));
  assert.equal(frame.verdict.unsold, true);
  assert.equal(frame.verdict.winner, null);
  assert.equal(frame.verdict.price, 0);
  assert.deepEqual(frame.verdict.payments, []);
  assert.equal(frame.leader, null);
  assert.ok(frame.envelopes.every((e) => !e.winner && e.pays === 0));
});

test('a lot below the reserve is unsold even though bids were made', () => {
  const lot = lotOf('sealed_first', { 1: 5, 2: 8 }, { winner: null, unsold: true });
  const frame = frameAt(lot, verdictAt(lot));
  assert.equal(frame.verdict.unsold, true);
  assert.deepEqual(frame.envelopes.map((e) => e.bid), [5, 8], 'the bids still open, the hammer says unsold');
});

// ---------------------------------------------------------------------------- all-pay

test('all-pay: every seat that bid pays its own bid, and every seat is shown paying', () => {
  const lot = lotOf('all_pay', { 1: 35, 2: 20, 3: 55, 4: 0 }, {
    winner: 3,
    price: 55,
    payments: { 1: 35, 2: 20, 3: 55 },
  });
  const frame = frameAt(lot, verdictAt(lot));
  assert.equal(frame.verdict.rule, 'all_pay');
  assert.deepEqual(frame.verdict.payments, [{ seat: 1, amount: 35 }, { seat: 2, amount: 20 }, { seat: 3, amount: 55 }]);
  const pays = Object.fromEntries(frame.envelopes.map((e) => [e.seat, e.pays]));
  assert.deepEqual(pays, { 1: 35, 2: 20, 3: 55, 4: 0 });
  assert.equal(frame.envelopes.reduce((sum, e) => sum + e.pays, 0), 110);
  assert.equal(frameAt(lot, verdictAt(lot) - 0.01).envelopes.every((e) => e.pays === null), true, 'nothing is paid before the hammer');
});

test('first and second price: only the winner pays', () => {
  for (const [format, rule] of [['sealed_first', 'first'], ['sealed_second', 'second'], ['blind_box', 'second']]) {
    const lot = lotOf(format, { 1: 50, 2: 70 }, { winner: 2, price: format === 'sealed_first' ? 70 : 50, true_value: format === 'blind_box' ? 60 : undefined });
    const frame = frameAt(lot, verdictAt(lot));
    assert.equal(frame.verdict.rule, rule);
    assert.deepEqual(frame.envelopes.map((e) => e.pays > 0), [false, true], format);
  }
});

// -------------------------------------------------------------------------- blind box

test('the blind box opens its true value after the hammer', () => {
  const lot = lotOf('blind_box', { 1: 190, 2: 82, 3: 204 }, { winner: 3, price: 190, true_value: 176 });
  const { revealAt } = layout(lot);
  assert.equal(frameAt(lot, verdictAt(lot) + 0.01).reveal, null, 'the box is still shut at the hammer');
  assert.equal(frameAt(lot, revealAt - 0.01).reveal, null);
  const opened = frameAt(lot, revealAt);
  assert.equal(opened.phase, 'reveal');
  assert.deepEqual(opened.reveal, { true_value: 176, delta: 14 });
  assert.equal(opened.verdict.winner, 3, 'the verdict stays on screen');
  assert.deepEqual(frameAt(lot, duration(lot)).reveal, { true_value: 176, delta: 14 });
});

test('the blind box reveal says how far the price was from the truth, either way', () => {
  const under = lotOf('blind_box', { 1: 100, 2: 120 }, { winner: 2, price: 100, true_value: 160 });
  assert.equal(frameAt(under, duration(under)).reveal.delta, -60);
  const exact = lotOf('blind_box', { 1: 100, 2: 120 }, { winner: 2, price: 100, true_value: 100 });
  assert.equal(frameAt(exact, duration(exact)).reveal.delta, 0);
});

test('the true value may come from the context when the hammer lacks it', () => {
  const lot = lotOf('blind_box', { 1: 100, 2: 120 }, { winner: 2, price: 100 });
  assert.equal(frameAt(lot, duration(lot)).reveal.true_value, null);
  assert.deepEqual(frameAt(lot, duration(lot), { trueValue: 90 }).reveal, { true_value: 90, delta: 10 });
});

test('an unsold blind box still opens, with no price to compare', () => {
  const lot = lotOf('blind_box', { 1: 0, 2: 0 }, { true_value: 150 });
  assert.deepEqual(frameAt(lot, duration(lot)).reveal, { true_value: 150, delta: null });
});

test('other formats have no reveal beat', () => {
  for (const format of ['sealed_first', 'sealed_second', 'all_pay']) {
    const lot = lotOf(format, { 1: 5, 2: 9 }, { winner: 2, price: 9, true_value: 77 });
    assert.equal(frameAt(lot, duration(lot)).reveal, null, format);
    assert.equal(duration(lot), TIMING.intro + 2 * STEP + TIMING.verdict + TIMING.tail);
  }
});

// ------------------------------------------------------------------ abstain and clamp

test('abstentions and clamped bids are explained once their envelope is open', () => {
  const lot = lotOf('blind_box', { 1: 0, 2: 82, 3: 150 }, {
    winner: 3,
    price: 82,
    true_value: 100,
    actions: [
      { seq: 1, seat: 1, phase: 'sealed', status: 'abstain', reason: 'timeout', value: null, raw_value: null },
      { seq: 2, seat: 2, phase: 'sealed', status: 'clamped', value: 82, raw_value: 140 },
    ],
  });
  const early = frameAt(lot, sealedAt(lot, 0) - 0.01);
  assert.ok(early.envelopes.every((e) => e.status === null && e.reason === null && e.raw_value === null));
  const open = frameAt(lot, sealedAt(lot, 2) + TIMING.open);
  const bySeat = Object.fromEntries(open.envelopes.map((e) => [e.seat, e]));
  assert.deepEqual([bySeat[1].status, bySeat[1].reason, bySeat[1].bid], ['abstain', 'timeout', 0]);
  assert.deepEqual([bySeat[2].status, bySeat[2].raw_value, bySeat[2].bid], ['clamped', 140, 82]);
  assert.deepEqual([bySeat[3].status, bySeat[3].reason, bySeat[3].raw_value], ['ok', null, null], 'a seat with no action record is a bot: plain bid');
});

// ----------------------------------------------------------------------------- edges

test('time outside the animation is clamped and nonsense counts as zero', () => {
  const lot = lotOf('sealed_first', { 1: 5, 2: 9 }, { winner: 2, price: 9 });
  assert.equal(frameAt(lot, -10).t, 0);
  assert.equal(frameAt(lot, 1e9).t, duration(lot));
  assert.equal(frameAt(lot, 1e9).phase, 'done');
  for (const bad of [Number.NaN, undefined, null, 'x', Number.POSITIVE_INFINITY * 0]) assert.equal(frameAt(lot, bad).t, 0);
});

test('without a bids record the actions and the active seats stand in', () => {
  const lot = lotOf('sealed_second', { 1: 5, 2: 9, 3: 7 }, { winner: 2, price: 7 });
  lot.hammer.bids = null;
  lot.active = [1, 2, 3, 4];
  lot.actions = [
    { seq: 1, seat: 1, phase: 'sealed', status: 'ok', value: 5 },
    { seq: 2, seat: 2, phase: 'sealed', status: 'ok', value: 9 },
    { seq: 3, seat: 3, phase: 'sealed', status: 'abstain', reason: 'missing' },
  ];
  assert.deepEqual(envelopeOrder(lot).map((r) => [r.seat, r.bid]), [[3, 0], [4, 0], [1, 5], [2, 9]]);
  assert.equal(frameAt(lot, duration(lot)).verdict.winner, 2);
});

test('a lot with no envelopes still reaches its hammer', () => {
  const lot = lotOf('sealed_first', {});
  assert.equal(duration(lot), TIMING.intro + TIMING.verdict + TIMING.tail);
  assert.equal(frameAt(lot, 0).envelopes.length, 0);
  assert.equal(frameAt(lot, TIMING.intro).verdict.unsold, true);
});

test('duration is the sum of its parts', () => {
  for (const n of [1, 2, 6, 8]) {
    const bids = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, i + 1]));
    const first = lotOf('sealed_first', bids, { winner: n, price: n });
    const blind = lotOf('blind_box', bids, { winner: n, price: n - 1, true_value: 5 });
    assert.ok(Math.abs(duration(first) - (TIMING.intro + n * STEP + TIMING.verdict + TIMING.tail)) < 1e-9);
    assert.ok(Math.abs(duration(blind) - (TIMING.intro + n * STEP + TIMING.verdict + TIMING.reveal + TIMING.tail)) < 1e-9);
  }
});

test('over time the picture only moves forward', () => {
  const lot = lotOf('blind_box', { 1: 10, 2: 20, 3: 30, 4: 40 }, { winner: 4, price: 30, true_value: 35 });
  const rank = { intro: 0, opening: 1, verdict: 2, reveal: 3, done: 4 };
  let phase = 0;
  let opened = 0;
  let hammered = false;
  let revealed = false;
  const total = duration(lot);
  for (let i = 0; i <= 400; i += 1) {
    const frame = frameAt(lot, (total * i) / 400);
    assert.ok(rank[frame.phase] >= phase, `phase went back at ${frame.t}`);
    phase = rank[frame.phase];
    const open = frame.envelopes.filter((e) => e.state === 'open').length;
    assert.ok(open >= opened);
    opened = open;
    for (const e of frame.envelopes) assert.ok(e.progress >= 0 && e.progress <= 1);
    assert.ok(!hammered || frame.verdict !== null);
    assert.ok(!revealed || frame.reveal !== null);
    hammered = frame.verdict !== null;
    revealed = frame.reveal !== null;
  }
  assert.equal(phase, rank.done);
  assert.ok(hammered && revealed);
});

test('frameAt is pure: the lot is not touched and the same time gives the same frame', () => {
  const lot = deepFreeze(lotOf('all_pay', { 1: 35, 2: 20, 3: 55 }, { winner: 3, price: 55, payments: { 1: 35, 2: 20, 3: 55 } }));
  for (const t of [0, 1.7, 4.2, 9, 100]) {
    const a = frameAt(lot, t);
    const b = frameAt(lot, t);
    assert.deepEqual(a, b);
    assert.notEqual(a, b, 'a fresh object each time');
    assert.notEqual(a.envelopes, b.envelopes);
  }
});

// ----------------------------------------------------------------------- the fixture

test('every sealed lot of the fixture night ends on exactly what the replay recorded', () => {
  const model = modelOf(SEALED);
  const raw = loadFixture(SEALED);
  for (const entry of raw.timeline) {
    const indexed = model.lot(entry.lot);
    const end = duration(entry);
    const frame = frameAt(entry, end);
    assert.deepEqual(frame, frameAt(indexed, end), `lot ${entry.lot}: a raw entry and an indexed lot give the same picture`);
    assert.equal(frame.verdict.winner, entry.hammer.winner);
    assert.equal(frame.verdict.price, entry.hammer.price);
    assert.deepEqual(frame.verdict.payments.map((p) => [p.seat, p.amount]), Object.entries(entry.hammer.payments).map(([s, a]) => [Number(s), a]));
    const bids = frame.envelopes.map((e) => e.bid);
    assert.equal(bids.length, Object.keys(entry.hammer.bids).length);
    assert.deepEqual(bids, [...bids].sort((a, b) => a - b), 'opened from lowest to highest');
    assert.equal(frame.envelopes.at(-1).seat, entry.hammer.winner, 'the winner opened last (no ties in this night)');
    assert.deepEqual(frame.envelopes.filter((e) => e.winner).map((e) => e.seat), [entry.hammer.winner]);
  }
});

test('the blind box of the fixture night opens at 176 and the winner overpaid by 14', () => {
  const lot = modelOf(SEALED).lot(4);
  assert.deepEqual(frameAt(lot, duration(lot)).reveal, { true_value: 176, delta: 14 });
});

test('the fixture night never changes the replay it reads', () => {
  const replay = fixture(SEALED);
  const before = JSON.stringify(replay);
  for (const entry of replay.timeline) for (let i = 0; i <= 50; i += 1) frameAt(entry, (duration(entry) * i) / 50);
  assert.equal(JSON.stringify(replay), before);
});

// ----------------------------------------------------- bids of nothing that open together

// With these rests a look back takes, beyond the usual pause: 0.7 s on seat 1, 1.2 on seat 2,
// 0.3 on seat 3, 1.5 on seat 4 (the longest there is) and 0.6 on seat 5, 4.3 s in all. The other
// numbers are those of TIMING: 1.2 s of intro, 1.0 to open, 0.3 between, 1.2 for the nothings.
const REST = { 1: 1.0, 2: 1.5, 3: 0.6, 4: 9, 5: 0.9 };

const near = (a, b, message = '') => assert.ok(Math.abs(a - b) < 1e-9, `${message} ${a} is not ${b}`);
const startsOf = (plan) => plan.rows.map((_, order) => plan.openStart(order));

/** Five seats bid `bids`; the highest bid wins, and nobody does when all are nothing. */
function five(bids, format = 'sealed_first') {
  const [seat, top] = Object.entries(bids).sort((a, b) => b[1] - a[1])[0];
  return lotOf(format, bids, top > 0 ? { winner: Number(seat), price: top, true_value: 90 } : { true_value: 90 });
}

// [case, bids, seats that open together, the start of each envelope in opening order, the hammer]
const CASES = [
  ['no bid of nothing', { 1: 10, 2: 20, 3: 30, 4: 40, 5: 50 }, 0, [1.2, 3.2, 5.7, 7.3, 10.1], 12.0],
  ['one', { 1: 0, 2: 20, 3: 30, 4: 40, 5: 50 }, 0, [1.2, 2.5, 5.0, 6.6, 9.4], 11.3],
  ['two', { 1: 0, 2: 0, 3: 30, 4: 40, 5: 50 }, 2, [1.2, 1.2, 3.4, 5.0, 7.8], 9.7],
  ['two that are not the first seats', { 1: 50, 2: 0, 3: 30, 4: 0, 5: 10 }, 2, [1.2, 1.2, 3.4, 5.3, 6.9], 8.9],
  ['three', { 1: 0, 2: 0, 3: 0, 4: 40, 5: 50 }, 3, [1.2, 1.2, 1.2, 3.4, 6.2], 8.1],
  ['all', { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, 5, [1.2, 1.2, 1.2, 1.2, 1.2], 3.4],
];

for (const [name, bids, together, starts, hammer] of CASES) {
  test(`with a rest, ${name}: the moments, and the length that opening each one would take`, () => {
    for (const format of ['sealed_first', 'blind_box']) {
      const plan = layout(five(bids, format), REST);
      assert.equal(plan.together, together);
      startsOf(plan).forEach((start, order) => near(start, starts[order], `envelope ${order}`));
      near(plan.verdictAt, hammer, 'hammer');
      // Opening every one on its own with every look taken, then the verdict: 1.2 + 5 x 1.3 + 4.3.
      near(plan.revealAt, 12.0 + TIMING.verdict, 'the box, or the end of the verdict');
      near(plan.total, 12.0 + TIMING.verdict + (format === 'blind_box' ? TIMING.reveal : 0) + TIMING.tail, 'the length');
    }
  });

  test(`without a rest, ${name}: every envelope on its own, at the moments it always had`, () => {
    const plan = layout(five(bids));
    assert.equal(plan.together, 0);
    assert.deepEqual(startsOf(plan), [0, 1, 2, 3, 4].map((order) => TIMING.intro + order * STEP));
    assert.equal(plan.verdictAt, TIMING.intro + 5 * STEP);
    assert.equal(plan.total, TIMING.intro + 5 * STEP + TIMING.verdict + TIMING.tail);
  });
}

test('bids of nothing open together with one turn and no focus, then one envelope at a time', () => {
  const actions = [{ seq: 1, seat: 4, phase: 'sealed', status: 'abstain', reason: 'timeout' }];
  const lot = lotOf('sealed_first', { 1: 50, 2: 0, 3: 30, 4: 0, 5: 10 }, { winner: 1, price: 50, actions });
  const at = (t) => frameAt(lot, t, { rest: REST });
  assert.deepEqual([at(1.19).turn, at(1.19).focus], [null, null]);
  const shared = { seat: null, seats: [2, 4], kind: 'bid', amount: 0, status: 'ok', reason: null, raw_value: null, left: 3 };
  const sealed = [[5, 'sealed'], [3, 'sealed'], [1, 'sealed']];
  for (const [t, state, progress] of [[1.2, 'opening', 0], [1.7, 'opening', 0.5], [2.21, 'open', 1], [3.39, 'open', 1]]) {
    const frame = at(t);
    assert.deepEqual(frame.turn, shared, `${t}`);
    assert.equal(frame.focus, null, `${t}`);
    assert.equal(frame.leader, null, 'a bid of nothing never leads');
    assert.deepEqual(frame.envelopes.map((e) => [e.seat, e.state]), [[2, state], [4, state], ...sealed], `${t}`);
    for (const e of frame.envelopes.slice(0, 2)) near(e.progress, progress, `${t}`);
    // Each envelope still says of its own seat what the record says.
    assert.deepEqual(frame.envelopes.slice(0, 2).map((e) => [e.bid, e.status, e.reason]), [[0, 'ok', null], [0, 'abstain', 'timeout']]);
  }
  const own = { seat: 5, seats: [5], kind: 'bid', amount: 10, status: 'ok', reason: null, raw_value: null, left: 2 };
  assert.deepEqual(at(3.41).turn, own);
  assert.deepEqual([at(3.41).focus, at(3.41).leader], [5, null]);
  assert.deepEqual([at(4.5).focus, at(4.5).leader, at(4.5).turn], [null, 5, own], 'held after it opened');
  assert.deepEqual([at(5.31).turn.seats, at(5.31).turn.left], [[3], 1]);
  assert.deepEqual([at(8.89).turn.seat, at(8.89).turn.left], [1, 0]);
  assert.equal(at(8.91).turn, null, 'the hammer');
  assert.deepEqual(at(8.91).envelopes.map((e) => e.state), ['open', 'open', 'open', 'open', 'open']);
  // Dragged back, the picture is the same as the first time.
  const earlier = at(1.7);
  at(8.91);
  assert.deepEqual(at(1.7), earlier);
  assert.deepEqual(at(0).envelopes.map((e) => e.state), Array(5).fill('sealed'));
});

test('on every published night the envelopes are all open at the hammer, and each opens once', () => {
  let lots = 0;
  let shared = 0;
  for (const path of NIGHTS) {
    const model = indexReplay(loadNight(path));
    for (const lot of model.lots.filter((l) => isSealedFormat(l.format))) {
      const where = `${path} lot ${lot.lot}`;
      const rest = glancesOf(model, lot);
      const plan = layout(lot, rest);
      const spare = TIMING.verdict + (plan.blind ? TIMING.reveal : 0) + TIMING.tail;
      assert.ok(plan.verdictAt <= plan.total - spare + 1e-9, where);
      assert.ok(frameAt(lot, plan.verdictAt, { rest }).envelopes.every((e) => e.state === 'open'), where);
      const states = new Map(plan.rows.map((row) => [row.seat, []]));
      for (let t = 0; t <= plan.total + 0.1; t += 0.05) {
        for (const e of frameAt(lot, t, { rest }).envelopes) {
          if (states.get(e.seat).at(-1) !== e.state) states.get(e.seat).push(e.state);
        }
      }
      for (const [seat, seen] of states) assert.deepEqual(seen, ['sealed', 'opening', 'open'], `${where} seat ${seat}`);
      // The bids above nothing open from the lowest to the highest, one by one.
      const paid = plan.rows.map((row, order) => [row.bid, plan.openStart(order)]).filter(([bid]) => bid > 0);
      for (let i = 1; i < paid.length; i += 1) {
        assert.ok(paid[i][0] >= paid[i - 1][0], `${where}: ${paid[i][0]} after ${paid[i - 1][0]}`);
        assert.ok(paid[i][1] >= paid[i - 1][1] + STEP - 1e-9, `${where}: two at once`);
      }
      lots += 1;
      if (plan.together > 0) shared += 1;
    }
  }
  assert.ok(lots > 40 && shared > 10, `${lots} lots, ${shared} with bids of nothing together`);
});
