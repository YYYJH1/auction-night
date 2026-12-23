// The figures of the running standings and of the ranking of the night (viewer/lib/standings.js),
// and the reading of the scores (viewer/lib/replay.js).
//
// The earnings are worked out from the hammer of each lot, so they are checked against the only
// other source there is: the surplus that the engine recorded in the scores of the same night.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { indexReplay } from '../../viewer/lib/replay.js';
import { gainsOf, leadersOf, rankingOf, standingsAt, winnerGain } from '../../viewer/lib/standings.js';
import { CLOCKS, fixture, MOCK, modelOf, REPO, SEALED } from './helpers.js';

const NIGHTS = [...[0, 1, 2, 3, 4, 5].map((r) => `seasons/s1/s1-d01-r${r}/replay.json`), 'docs/demo/trial-d01-r1.json'];
const night = (file) => indexReplay(JSON.parse(readFileSync(`${REPO}${file}`, 'utf8')));

const sealed = modelOf(SEALED);
const clocks = modelOf(CLOCKS);
const totals = (rows) => rows.map((row) => row.total);
const changes = (rows) => rows.map((row) => row.change);

/** The sealed night after `change` has been applied to the file. */
function changed(change) {
  const raw = fixture(SEALED);
  change(raw);
  return indexReplay(raw);
}

/** A night's earnings added up lot by lot, and the surplus its scores recorded, seat by seat. */
function addedAndRecorded(model) {
  const sum = Object.fromEntries(model.seatNos.map((seat) => [seat, 0]));
  for (const lot of model.lots) {
    for (const [seat, gain] of Object.entries(gainsOf(model, lot))) {
      assert.notEqual(gain, null, `lot ${lot.lot} seat ${seat} can be worked out`);
      sum[seat] += gain;
    }
  }
  return model.scores.map((score) => ({ seat: score.seat, added: sum[score.seat], recorded: score.surplus }));
}

// ------------------------------------------------------------------ against the recorded scores

test('lot by lot the earnings of the seven recorded nights come to the surplus of their scores, all 56 seats', () => {
  let seats = 0;
  for (const file of NIGHTS) {
    const model = night(file);
    assert.equal(model.lots.length, 12, file);
    for (const row of addedAndRecorded(model)) {
      assert.equal(row.added, row.recorded, `${file}, seat ${row.seat}`);
      seats += 1;
    }
    const last = standingsAt(model, 12, true);
    assert.deepEqual(totals(last), model.scores.map((score) => score.surplus), file);
  }
  assert.equal(seats, 56);
});

test('the three test nights agree with their scores too', () => {
  for (const name of [SEALED, CLOCKS, MOCK]) {
    const model = modelOf(name);
    assert.ok(model.scores.length >= 5, name);
    for (const row of addedAndRecorded(model)) assert.equal(row.added, row.recorded, `${name}, seat ${row.seat}`);
  }
});

// -------------------------------------------------------------------------------- one lot

test('a first-price and a second-price lot move the winner only, by its value less what it paid', () => {
  assert.deepEqual(gainsOf(sealed, sealed.lot(1)), { 4: 91 - 74 });
  assert.deepEqual(gainsOf(sealed, sealed.lot(2)), { 2: 64 - 158 });
});

test('the English and the Dutch lot count the same way', () => {
  assert.deepEqual(gainsOf(clocks, clocks.lot(1)), { 3: 110 - 165 });
  assert.deepEqual(gainsOf(clocks, clocks.lot(2)), { 2: 330 - 280 });
});

test('in an all-pay lot the losers are down by what they paid', () => {
  assert.deepEqual(gainsOf(sealed, sealed.lot(3)), { 1: -35, 2: -20, 3: 88 - 55, 5: -52, 6: -3 });
});

test('a blind box is worth its true value, not the appraisal of the winner', () => {
  assert.equal(sealed.lot(4).hammer.true_value, 176);
  assert.notEqual(sealed.reveal.signals[3][4], 176);
  assert.deepEqual(gainsOf(sealed, sealed.lot(4)), { 3: 176 - 190 });
});

test('an unsold lot counts the payments alone', () => {
  const unsold = changed((raw) => Object.assign(raw.timeline[0].hammer, { winner: null, unsold: true, payments: {} }));
  assert.deepEqual(gainsOf(unsold, unsold.lot(1)), {});
  const paid = changed((raw) => Object.assign(raw.timeline[2].hammer, { winner: null, unsold: true, payments: { 1: 35, 5: 52 } }));
  assert.deepEqual(gainsOf(paid, paid.lot(3)), { 1: -35, 5: -52 });
});

test('a winner whose value the replay does not hold is marked as unknown, and a loser still pays', () => {
  const missing = changed((raw) => {
    delete raw.reveal.values['4']['1'];
    delete raw.reveal.values['3']['3'];
  });
  assert.deepEqual(gainsOf(missing, missing.lot(1)), { 4: null });
  assert.deepEqual(gainsOf(missing, missing.lot(3)), { 1: -35, 2: -20, 3: null, 5: -52, 6: -3 });
});

test('a seat that ends a lot where it began is not listed', () => {
  const even = changed((raw) => (raw.reveal.values['4']['1'] = 74));
  assert.deepEqual(gainsOf(even, even.lot(1)), {});
});

// ----------------------------------------------------------------------------- the standings

test('before a lot is settled only the lots before it count, and after it that one too', () => {
  const before = standingsAt(sealed, 3, false);
  assert.deepEqual(before.map((row) => row.seat), [1, 2, 3, 4, 5, 6], 'every seat, in seat order');
  assert.deepEqual(totals(before), [0, -94, 0, 17, 0, 0]);
  assert.deepEqual(changes(before), [0, 0, 0, 0, 0, 0]);
  const after = standingsAt(sealed, 3, true);
  assert.deepEqual(totals(after), [-35, -114, 33, 17, -52, -3]);
  assert.deepEqual(changes(after), [-35, -20, 33, 0, -52, -3]);
  assert.deepEqual(standingsAt(sealed, 4, false), after.map((row) => ({ ...row, change: 0 })));
});

test('the standings of a time are the same whichever times were asked before', () => {
  const once = standingsAt(sealed, 3, false);
  standingsAt(sealed, 4, true);
  standingsAt(sealed, 1, true);
  assert.deepEqual(standingsAt(sealed, 3, false), once);
});

test('a lot that was not played counts for nothing', () => {
  const short = changed((raw) => (raw.timeline = raw.timeline.slice(0, 2)));
  assert.deepEqual(totals(standingsAt(short, 4, true)), [0, -94, 0, 17, 0, 0]);
  assert.deepEqual(changes(standingsAt(short, 3, true)), [0, 0, 0, 0, 0, 0]);
  const skipped = changed((raw) => raw.timeline.splice(1, 1));
  assert.deepEqual(totals(standingsAt(skipped, 4, false)), [-35, -20, 33, 17, -52, -3], 'lot 2 never happened');
});

test('a total that one lot cannot work out stays unknown from that lot on, and no other', () => {
  const missing = changed((raw) => delete raw.reveal.values['4']['1']);
  assert.deepEqual(totals(standingsAt(missing, 1, false)), [0, 0, 0, 0, 0, 0]);
  const hit = standingsAt(missing, 1, true);
  assert.deepEqual(totals(hit), [0, 0, 0, null, 0, 0]);
  assert.equal(hit[3].change, null);
  const later = standingsAt(missing, 4, true);
  assert.deepEqual(totals(later), [-35, -114, 19, null, -52, -3]);
  assert.equal(later[3].change, 0, 'lot 4 did nothing to it');
});

test('the highest total leads, several seats when they tie', () => {
  assert.deepEqual(leadersOf(standingsAt(sealed, 1, true)), [4]);
  assert.deepEqual(leadersOf(standingsAt(sealed, 3, false)), [4]);
  assert.deepEqual(leadersOf(standingsAt(sealed, 3, true)), [3]);
  assert.deepEqual(leadersOf([{ seat: 1, total: 5 }, { seat: 2, total: -2 }, { seat: 3, total: 5 }]), [1, 3]);
  assert.deepEqual(leadersOf([{ seat: 1, total: -5 }, { seat: 2, total: null }, { seat: 3, total: -2 }]), [3]);
  // After a single loss the seats that have not moved share the highest total.
  assert.deepEqual(leadersOf(standingsAt(clocks, 1, true)), [1, 2, 4, 5]);
});

test('nobody leads while every known total is 0, or while none is known', () => {
  assert.deepEqual(leadersOf(standingsAt(sealed, 1, false)), []);
  assert.deepEqual(leadersOf([{ seat: 1, total: 0 }, { seat: 2, total: null }]), []);
  assert.deepEqual(leadersOf([{ seat: 1, total: null }, { seat: 2, total: null }]), []);
  assert.deepEqual(leadersOf([]), []);
});

// ------------------------------------------------------------------------------ the winner

test('the winner is told what it thought the thing was worth, what it paid and what it made', () => {
  assert.deepEqual(winnerGain(sealed, sealed.lot(1)), { value: 91, paid: 74, gain: 17 });
  assert.deepEqual(winnerGain(sealed, sealed.lot(2)), { value: 64, paid: 158, gain: -94 });
  assert.deepEqual(winnerGain(sealed, sealed.lot(3)), { value: 88, paid: 55, gain: 33 });
  const even = changed((raw) => (raw.reveal.values['4']['1'] = 74));
  assert.deepEqual(winnerGain(even, even.lot(1)), { value: 74, paid: 74, gain: 0 });
});

test('no winner, a blind box and a missing value leave nothing to say about the winner', () => {
  assert.equal(winnerGain(sealed, sealed.lot(4)), null, 'a blind box');
  const unsold = changed((raw) => Object.assign(raw.timeline[0].hammer, { winner: null, unsold: true, payments: {} }));
  assert.equal(winnerGain(unsold, unsold.lot(1)), null, 'nobody won');
  const missing = changed((raw) => delete raw.reveal.values['4']['1']);
  assert.equal(winnerGain(missing, missing.lot(1)), null, 'no value in the replay');
});

// --------------------------------------------------------------------------------- the scores

test('the model holds the scores by seat, with the figures of the replay', () => {
  assert.deepEqual(sealed.scores.map((score) => score.seat), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(sealed.scores[2], { seat: 3, surplus: 19, bonus: 150, total: 169, rank: 1 });
  assert.deepEqual(sealed.scores[1], { seat: 2, surplus: -114, bonus: 0, total: -114, rank: 4 });
  assert.equal(sealed.scores[4].rank, null, 'a bot has no rank');
});

test('a line that cannot be placed is dropped, and the first line of a seat stands', () => {
  const model = changed((raw) => {
    raw.scores = [
      { seat: 2, surplus: 5, mission_bonus: 10, total: 15, rank_tonight: 1 },
      { seat: 9, surplus: 1, total: 1 },
      { seat: 1, surplus: 1, total: 'many' },
      { seat: 3, surplus: 1 },
      { surplus: 1, total: 1 },
      null,
      { seat: 2, surplus: 99, total: 99, rank_tonight: 2 },
      { seat: 4, surplus: -3.5, mission_bonus: 'x', total: -7, rank_tonight: 9 },
      { seat: 5, total: 0, rank_tonight: 0 },
      { seat: 6, total: 2, rank_tonight: '1' },
    ];
  });
  assert.deepEqual(model.scores, [
    { seat: 2, surplus: 5, bonus: 10, total: 15, rank: 1 },
    { seat: 4, surplus: null, bonus: 0, total: -7, rank: null },
    { seat: 5, surplus: null, bonus: 0, total: 0, rank: null },
    { seat: 6, surplus: null, bonus: 0, total: 2, rank: null },
  ]);
});

test('a replay from before the scores has none, and so has one whose scores are not a list', () => {
  for (const scores of [undefined, null, {}, 'x', 7]) {
    const model = changed((raw) => (scores === undefined ? delete raw.scores : (raw.scores = scores)));
    assert.deepEqual(model.scores, [], String(scores));
    assert.equal(rankingOf(model), null);
  }
});

// -------------------------------------------------------------------------------- the ranking

test('the ranked seats go by rank and then by seat, the others by seat below them', () => {
  const { ranked, others } = rankingOf(sealed);
  assert.deepEqual(ranked.map((score) => [score.seat, score.rank]), [[3, 1], [4, 2], [1, 3], [2, 4]]);
  assert.deepEqual(others.map((score) => score.seat), [5, 6]);
  const tied = changed((raw) => {
    raw.scores[0].rank_tonight = 2;
    raw.scores[1].rank_tonight = 1;
    raw.scores[2].rank_tonight = 2;
    raw.scores[3].rank_tonight = 1;
  });
  assert.deepEqual(rankingOf(tied).ranked.map((score) => score.seat), [2, 4, 1, 3]);
  assert.equal(rankingOf(sealed).ranked[2].surplus, -35, 'a loss stays a loss');
});

test('a night that ranks nobody has no ranking', () => {
  const unranked = changed((raw) => {
    for (const score of raw.scores) delete score.rank_tonight;
  });
  assert.equal(unranked.scores.length, 6);
  assert.equal(rankingOf(unranked), null);
  assert.equal(rankingOf(changed((raw) => (raw.scores = []))), null);
});
