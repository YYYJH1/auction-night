// What a seat wrote in private for a lot stays out of the page until the hammer of that lot has
// fallen: its monologues, its reading of another purse, the exit price of the winner of an
// English lot and the prices of the seats of a Dutch one, at the reading pace and in the
// three-minute version. So do the stars and the amount that it planned for the lot. What it wrote
// before the first lot about the whole night is in none of the lots. While the bids are shown the
// panel puts each one next to what its seat said, and switching the lens does not move the time.
// Checked on the seven published nights and the test replays.

import assert from 'node:assert/strict';
import test from 'node:test';

import * as english from '../../viewer/anim/english.js';
import * as envelopes from '../../viewer/anim/envelopes.js';
import { animationFor } from '../../viewer/anim/index.js';
import { isSealedFormat, MUTED_REASON } from '../../viewer/lib/format.js';
import { linkTarget } from '../../viewer/lib/highlights.js';
import { namesLot, wholeThought } from '../../viewer/lib/lens.js';
import { glancesOf } from '../../viewer/lib/lines.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { sameMoment } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { mindSeats } from '../../viewer/ui/mind.js';
import { createStage } from '../../viewer/ui/stage.js';
import { attributeValues, FakeDocument } from './fake_dom.js';
import { CLOCKS, loadNight, modelOf, MOCK, NIGHTS, SEALED } from './helpers.js';

const published = NIGHTS.map((path) => [path, indexReplay(loadNight(path))]);
const every = [...published, ...[SEALED, CLOCKS, MOCK].map((name) => [name, modelOf(name)])];

const all = (root, selector) => root.querySelectorAll(selector);
const one = (root, selector) => root.querySelector(selector);
const text = (el) => el.textContent;
const pending = (el) => el.classList.contains('is-pending');

function build(model) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  return { root, stage: createStage(doc, root, model) };
}

/** The words that are in the page from the start of a lot, whatever was thought: said or dealt. */
function openWords(model, lot) {
  return [...lot.talk.map((line) => line.text), ...model.reveal.plans.map((plan) => plan.persona ?? '')].join('\n');
}

/** The sentences that may not be in the page before the hammer of `lot`. */
function secretsOf(model, lot) {
  const open = openWords(model, lot);
  const quoted = (seat) => `「${model.codename(seat)}」`;
  const thoughts = model.reveal.thoughts
    .filter((t) => t.lot === lot.lot && t.phase !== 'plan' && t.text !== '' && !open.includes(t.text))
    .map((t) => t.text);
  const readings = model.reveal.guesses
    .filter((g) => g.lot === lot.lot)
    .map((g) => STR.lens.reading(g.target, quoted(g.target), g.guess, g.truth));
  const own = lot.format === 'english' ? english.winnerExitOf(lot) : null;
  const exit =
    own === null ? [] : [STR.english.ghost(lot.hammer.winner, quoted(lot.hammer.winner), own, lot.hammer.price), STR.english.ghostMark(own)];
  return { thoughts, sentences: [...thoughts, ...readings, ...exit] };
}

/**
 * Moments of a lot before its hammer: as each line comes, in the asking, and all through the
 * bids, at steps shorter than an envelope takes to open.
 */
function beforeHammer(script) {
  const moments = [0, script.hammerAt - 0.001];
  for (const beat of script.beats) {
    if (beat.kind === 'talk') moments.push(beat.start);
    if (beat.kind === 'ask') moments.push(beat.start, beat.end - 0.001);
  }
  for (let t = script.bidStart; t < script.hammerAt - 0.001; t += 0.8) moments.push(t);
  return moments;
}

/** Nothing of the secrets of the lot is in the stage, and no closed envelope or cell shows a bid. */
function assertKept(root, sentences, where) {
  const words = text(root);
  for (const sentence of sentences) assert.ok(!words.includes(sentence), `${where}: ${sentence}`);
  assert.equal(all(root, '.env.is-sealed .env-bid').map(text).join(''), '', `${where}: a closed envelope`);
  assert.ok(all(root, '.dut-grab').every(pending), `${where}: a dot on the Dutch clock`);
  assert.equal(all(root, '.dut-grab-list').map(text).join(''), '', `${where}: the list of the Dutch prices`);
  assert.equal(all(root, '.now-mind').filter((el) => !pending(el)).length, 0, `${where}: the block of the thoughts`);
  assert.equal(all(root, '.chat .pledge-broken').length, 0, `${where}: a broken pledge in the channel`);
  if (one(root, '.now').getAttribute('data-phase') !== 'bid') assert.equal(all(root, '.pledge-broken').length, 0, `${where}: a broken pledge`);
}

for (const [pace, recap] of [['reading', false], ['three-minute', true]]) {
  test(`before the hammer the page holds nothing written in private for the lot, at the ${pace} pace`, () => {
    let checked = 0;
    for (const [file, model] of every) {
      const { root, stage } = build(model);
      for (const lot of model.lots) {
        const { sentences } = secretsOf(model, lot);
        stage.render(lot.lot, true, { recap });
        const script = recap ? stage.recapScriptOf(lot.lot) : stage.scriptOf(lot.lot, true);
        if (script.hammerAt === null) continue;
        for (const t of beforeHammer(script)) {
          stage.update(t);
          assertKept(root, sentences, `${file} lot ${lot.lot} at ${t}`);
          checked += 1;
        }
        // Dragged back from the end, the words are taken out again.
        stage.update(script.duration);
        stage.update(script.hammerAt - 0.001);
        assertKept(root, sentences, `${file} lot ${lot.lot} dragged back`);
      }
    }
    assert.ok(checked > 1500, `${checked} moments`);
  });
}

test('once the hammer has fallen, every monologue of the lot is in the public channel', () => {
  let count = 0;
  for (const [file, model] of every) {
    const { root, stage } = build(model);
    for (const lot of model.lots) {
      const { thoughts } = secretsOf(model, lot);
      stage.render(lot.lot, true);
      stage.update(stage.durationOf(lot.lot, true));
      const channel = text(one(root, '.chat'));
      for (const thought of thoughts) assert.ok(channel.includes(wholeThought(thought)), `${file} lot ${lot.lot}: ${thought}`);
      count += thoughts.length;
    }
  }
  assert.ok(count > 1000, `${count} monologues`);
});

/** What the panel should say about a bid, from the record of the lot. */
function bidWords(lot, seat) {
  const action = lot.actions.filter((a) => a.seat === seat && a.phase === 'sealed').at(-1);
  const amount = lot.hammer.bids[seat];
  if (action?.status === 'abstain') {
    return STR.now.why(action.reason === MUTED_REASON ? STR.bids.muted : STR.bids.abstain, STR.bids.reasons[action.reason] ?? '');
  }
  if (action?.status === 'clamped' && action.raw_value !== null) return STR.bids.clamped(action.raw_value, amount);
  return STR.now.bid(amount);
}

/** The panel shows seat `seat`, the number `words`, its line, and "all of it" exactly when it was. */
function assertTurn(root, model, lot, seat, amount, words, where) {
  const panel = one(root, '.now');
  assert.equal(panel.getAttribute('data-phase'), 'bid', where);
  assert.equal(text(one(panel, '.now-who .seat-no')), String(seat), where);
  assert.equal(text(one(panel, '.now-num')), words, where);
  const line = lot.talk.find((t) => t.seat === seat) ?? null;
  const shown = all(panel, '.now-item.is-current .now-line').map(text);
  assert.deepEqual(shown, line === null ? [] : [line.text === '' ? STR.stage.silent : line.text], where);
  const whole = amount > 0 && amount === model.remainingBefore(seat, lot.lot);
  assert.equal(pending(one(panel, '.now-head .now-all')), !whole, `${where}: all of the budget`);
  if (whole) assert.equal(text(one(panel, '.now-head .now-all')), STR.now.all, where);
}

test('with each envelope that opens, the panel shows its seat, its bid and what that seat said', () => {
  let opened = 0;
  let whole = 0;
  let shared = 0;
  for (const [file, model] of published) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => isSealedFormat(l.format))) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      const plan = envelopes.layout(lot, glancesOf(model, lot));
      plan.rows.forEach((row, order) => {
        const where = `${file} lot ${lot.lot} envelope ${order + 1}`;
        stage.update(script.bidStart + plan.openStart(order) + 0.001);
        assert.equal(row.bid, lot.hammer.bids[row.seat], where);
        opened += 1;
        if (order < plan.together) {
          // The bids of nothing open together: the panel names them all and no one of them.
          const seats = plan.rows.slice(0, plan.together).map((r) => r.seat).sort((a, b) => a - b);
          assert.equal(text(one(root, '.now-lead')), STR.now.zeros(seats.length), where);
          assert.deepEqual(all(root, '.now-zero').map((el) => text(one(el, '.seat-no'))), seats.map(String), where);
          assert.equal(all(root, '.now-item.is-current').length, 0, where);
          assert.ok(pending(one(root, '.now-who')) && pending(one(root, '.now-num')), where);
          assert.equal(text(one(root, '.now-count')), STR.now.sealed(plan.rows.length - plan.together), where);
          shared += 1;
          return;
        }
        assertTurn(root, model, lot, row.seat, row.bid, bidWords(lot, row.seat), where);
        assert.equal(all(root, '.now-zero').length, 0, where);
        assert.equal(text(one(root, '.now-count')), STR.now.sealed(plan.rows.length - order - 1), where);
        if (row.bid > 0 && row.bid === model.remainingBefore(row.seat, lot.lot)) whole += 1;
      });
    }
  }
  assert.ok(opened > 300 && whole > 0 && shared > 50, `${opened} envelopes, ${whole} with all of the budget, ${shared} opened together`);
});

test('with each seat that leaves the English bar, the panel shows it, its price and what it said', () => {
  let left = 0;
  for (const [file, model] of published) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => l.format === 'english')) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      const plan = english.layout(lot, { lens: true, rest: glancesOf(model, lot) });
      for (const stop of plan.stops.filter((s) => s.kind === 'exit')) {
        const where = `${file} lot ${lot.lot} seat ${stop.seat} leaves`;
        stage.update(script.bidStart + stop.t1 + 0.001);
        const recorded = lot.dropouts.find((d) => d.seat === stop.seat && d.participated !== false);
        assert.equal(stop.price, recorded.price, where);
        assertTurn(root, model, lot, stop.seat, recorded.price, STR.now.exit(recorded.price), where);
        left += 1;
      }
    }
  }
  assert.ok(left > 30, `${left} exits`);
});

test('a reading of a purse that missed is linked at the hammer, with the panel on the seat that read it', () => {
  let misses = 0;
  for (const [file, model] of published) {
    const { root, stage } = build(model);
    for (const light of model.highlights.filter((h) => h.category === 'mindread_miss')) {
      const lot = model.lot(light.lot);
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      const { t, seat } = linkTarget(lot, script, light);
      const where = `${file} highlight ${light.id}`;
      assert.deepEqual([t, seat], [script.hammerAt, light.seats[0]], where);
      stage.update(t, { mind: seat });
      assert.equal(one(root, '.now').getAttribute('data-phase'), 'hammer', where);
      const mind = one(root, '.now-mind');
      assert.ok(!pending(mind), where);
      assert.equal(text(one(mind, '.mind-speaker .seat-no')), String(seat), where);
      const reading = model.guess(lot.lot, seat);
      assert.ok(text(mind).includes(STR.lens.reading(reading.target, `「${model.codename(reading.target)}」`, reading.guess, reading.truth)), where);
      misses += 1;
    }
  }
  assert.ok(misses > 10, `${misses} misses`);
});

test('a broken pledge, and a shill that bought its own lot, are linked at the bid of that seat, with the panel on the bids', () => {
  let envelopesAt = 0;
  let bars = 0;
  let pledges = 0;
  for (const [file, model] of published) {
    const { root, stage } = build(model);
    for (const light of model.highlights.filter((h) => h.category === 'backstab' || h.category === 'shill_stuck')) {
      const lot = model.lot(light.lot);
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      const { t, seat } = linkTarget(lot, script, light);
      const where = `${file} highlight ${light.id}`;
      assert.equal(seat, light.seats[0], where);
      stage.update(t, { mind: seat });
      const panel = one(root, '.now');
      assert.equal(panel.getAttribute('data-phase'), 'bid', where);
      if (isSealedFormat(lot.format)) {
        envelopesAt += 1;
        assert.equal(text(one(panel, '.now-who .seat-no')), String(seat), where);
        assert.ok(one(root, `.bids .env[data-seat="${seat}"]`).classList.contains('is-opening'), where);
      } else {
        // The bar begins the climb to the last price, and the seat wins when it has played out.
        bars += 1;
        assert.equal(lot.format, 'english', where);
        assert.equal(lot.hammer.winner, seat, where);
        const last = english.layout(lot, { rest: glancesOf(model, lot) }).stops.at(-1);
        const figure = () => text(one(root, '.eng-price-num'));
        assert.ok(last.price > last.from, where);
        assert.equal(figure(), String(last.from), where);
        assert.ok(one(root, `.eng-chip[data-seat="${seat}"]`).classList.contains('is-in'), where);
        stage.update(t + english.climbSeconds(last.price - last.from) + 0.001);
        assert.equal(figure(), String(last.price), where);
        stage.update(script.hammerAt + 0.001);
        assert.ok(one(root, `.eng-chip[data-seat="${seat}"]`).classList.contains('is-won'), where);
        stage.update(t, { mind: seat });
      }
      if (light.category === 'backstab') {
        pledges += 1;
        assert.deepEqual(all(panel, '.now-item.is-current .pledge-broken').map(text), [STR.stage.broken], where);
      }
    }
  }
  assert.ok(envelopesAt > 8 && bars > 2 && pledges > 4, `${envelopesAt} envelopes, ${bars} bars, ${pledges} pledges`);
});

test('switching the lens keeps the moment of the lot, save in the line of the host', () => {
  for (const [file, model] of published) {
    const { stage } = build(model);
    for (const lot of model.lots) {
      const lit = stage.scriptOf(lot.lot, true);
      const dark = stage.scriptOf(lot.lot, false);
      for (let t = 0; t < lit.hostStart; t += 0.7) {
        const there = sameMoment(lit, dark, t);
        assert.ok(Math.abs(there - t) < 1e-9, `${file} lot ${lot.lot}: ${t} became ${there}`);
        assert.ok(Math.abs(sameMoment(dark, lit, there) - t) < 1e-9, `${file} lot ${lot.lot}: ${t} did not come back`);
      }
      assert.equal(animationFor(lot.format).duration(lot, glancesOf(model, lot)), lit.bidSeconds, 'the picture is the same length');
      assert.equal(lit.bidSeconds, dark.bidSeconds, `${file} lot ${lot.lot}`);
    }
  }
});

// ------------------------------------------------------------------ what had been planned

const STARS = ['☆☆☆', '★☆☆', '★★☆', '★★★'];

/** The words of a node and the values of all attributes under it. */
const everything = (root) => [text(root), ...[...attributeValues(root)].map((a) => a.value)].join('\n');

/**
 * What the seats wrote before the first lot, which no lot shows: monologues, and parts that name a
 * lot. Words that a seat said or wrote again for this lot are the lot's own and left out.
 */
function ofTheNight(model, lot) {
  const again = [...lot.talk.map((line) => line.text), ...model.reveal.thoughts.filter((t) => t.lot === lot.lot).map((t) => t.text)];
  const monologues = model.seatNos.map((seat) => model.planThought(seat)?.text ?? '');
  const parts = model.seatNos.map((seat) => model.plan(seat)?.persona ?? '').filter(namesLot);
  return [...monologues, ...parts].filter((words) => words !== '' && !again.some((other) => other.includes(words)));
}

/** Nothing of a plan is on the stage: no stars, no line on the plan, and nothing of the night ahead. */
function assertUnplanned(root, night, where) {
  const words = everything(root);
  for (const word of ['★', '☆', '重视程度', ...night]) assert.ok(!words.includes(word), `${where}: ${word}`);
  assert.ok(all(root, 'dt').every((dt) => text(dt) !== STR.mind.plan), `${where}: the line on the plan`);
}

test('the two parts that name a lot are those of the published nights', () => {
  const named = every.flatMap(([file, model]) => model.seatNos.filter((seat) => namesLot(model.plan(seat)?.persona ?? '')).map((seat) => `${file} ${seat}`));
  assert.deepEqual(named, ['seasons/s1/s1-d01-r0/replay.json 3', 'seasons/s1/s1-d01-r5/replay.json 4']);
});

for (const [pace, recap] of [['reading', false], ['three-minute', true]]) {
  test(`before the hammer the stage holds nothing of the plans, at the ${pace} pace`, () => {
    let checked = 0;
    for (const [file, model] of every) {
      const { root, stage } = build(model);
      for (const lot of model.lots) {
        const night = ofTheNight(model, lot);
        stage.render(lot.lot, true, { recap });
        const script = recap ? stage.recapScriptOf(lot.lot) : stage.scriptOf(lot.lot, true);
        if (script.hammerAt === null) continue;
        for (const t of beforeHammer(script)) {
          stage.update(t);
          assertUnplanned(root, night, `${file} lot ${lot.lot} at ${t}`);
          checked += 1;
        }
        // Dragged back from the end, the line on the plan is taken out again.
        stage.update(script.duration);
        stage.update(script.hammerAt - 0.001);
        assertUnplanned(root, night, `${file} lot ${lot.lot} dragged back`);
      }
    }
    assert.ok(checked > 1500, `${checked} moments`);
  });
}

test('once the hammer has fallen, the stage holds the plan of this lot for the seat on show, and of no other', () => {
  let shown = 0;
  for (const [file, model] of every) {
    const { root, stage } = build(model);
    for (const lot of model.lots) {
      const night = ofTheNight(model, lot);
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      for (const seat of mindSeats(model, lot)) {
        stage.update(script.duration, { mind: seat });
        const where = `${file} lot ${lot.lot} seat ${seat}`;
        const level = model.plan(seat)?.priorities[lot.lot - 1] ?? null;
        const words = everything(root);
        assert.equal((words.match(/[★☆]/g) ?? []).join(''), level === null ? '' : STARS[level], where);
        for (const word of night) assert.ok(!words.includes(word), `${where}: ${word}`);
        if (level !== null) shown += 1;
      }
    }
  }
  assert.ok(shown > 400, `${shown} lines`);
});
