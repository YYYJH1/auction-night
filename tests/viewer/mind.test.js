// What the panel shows after the hammer of what one seat wrote in private (ui/mind.js), the tag
// of a pledge that was broken, the pledges of earlier lots about the lot on show, and the words
// that go with monologues and ties.

import assert from 'node:assert/strict';
import test from 'node:test';

import { envelopeOrder, layout } from '../../viewer/anim/envelopes.js';
import { animationFor } from '../../viewer/anim/index.js';
import { wholeThought } from '../../viewer/lib/lens.js';
import { brokenPledge, earlierPledges, glancesOf } from '../../viewer/lib/lines.js';
import { readingScriptOf } from '../../viewer/lib/pace.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { READING } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument, serialize } from './fake_dom.js';
import { CLOCKS, fixture, loadFixture, loadNight, modelOf, NIGHTS, SEALED } from './helpers.js';

const sealed = modelOf(SEALED);
const clocks = modelOf(CLOCKS);

const all = (root, selector) => root.querySelectorAll(selector);
const one = (root, selector) => root.querySelector(selector);
const text = (el) => el.textContent;
const pending = (el) => el.classList.contains('is-pending');
const quoted = (model, seat) => `「${model.codename(seat)}」`;

/** The stage of a lot with its hammer down, and what the block of thoughts sends. */
function hammered(model, lotNo, { lens = true } = {}) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const sent = [];
  const stage = createStage(doc, root, model, { act: (action) => sent.push(action) });
  stage.render(lotNo, lens);
  const end = stage.durationOf(lotNo, lens);
  stage.update(end);
  return { root, sent, stage, end, mind: () => one(root, '.now-mind') };
}

const speaker = (mind) => Number(text(one(mind, '.mind-speaker .seat-no')));
const rows = (mind) => {
  const terms = all(mind, 'dt').map(text);
  return all(mind, 'dd').map((dd, i) => [terms[i], text(dd)]);
};
const picks = (mind) => all(mind, 'button.mind-pick').map((el) => Number(el.getAttribute('data-seat')));
const thought = (model, lotNo, seat, phase) => model.thoughts(lotNo, seat).find((t) => t.phase === phase).text;

test('after the hammer one seat at a time, the winner first, with what it said, thought and read', () => {
  const { root, sent, stage, end, mind } = hammered(sealed, 1);
  assert.ok(!pending(mind()));
  assert.equal(mind().getAttribute('aria-label'), STR.mind.label);
  assert.equal(speaker(mind()), 4, 'the winner of lot 1');
  assert.equal(text(one(mind(), '.mind-name')), sealed.codename(4));
  assert.equal(text(one(mind(), '.mind-num')), STR.now.bid(74));
  const reading = sealed.guess(1, 4);
  const line = sealed.lot(1).talk.find((t) => t.seat === 4);
  assert.deepEqual(rows(mind()), [
    [STR.mind.said, line.text],
    [STR.mind.thought, wholeThought(thought(sealed, 1, 4, 'talk'))],
    // The first reading on show has its sentence under it (lib/notes.js).
    [STR.mind.read, STR.lens.reading(reading.target, quoted(sealed, reading.target), reading.guess, reading.truth) + STR.notes.reading(Math.abs(reading.guess - reading.truth))],
    [STR.lens.phases.sealed, wholeThought(thought(sealed, 1, 4, 'sealed'))],
  ]);
  assert.ok(pending(one(mind(), '.mind-more')), 'one monologue of the bidding');

  assert.deepEqual(picks(mind()), [1, 2, 3, 4], 'the seats that wrote something, in seat order');
  assert.deepEqual(all(mind(), 'button.mind-pick').map((el) => el.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true']);
  assert.equal(text(one(mind(), '.mind-others-label')), STR.mind.others);
  all(mind(), 'button.mind-pick')[1].dispatch('click');
  assert.deepEqual(sent, [{ type: 'mind', seat: 2 }]);

  stage.update(end, { mind: 3 });
  assert.equal(speaker(mind()), 3);
  assert.equal(text(one(mind(), '.mind-num')), STR.bids.abstain, 'seat 3 gave no bid');
  assert.deepEqual(rows(mind()).map(([term]) => term), [STR.mind.said, STR.mind.thought, STR.mind.read], 'no monologue with a bid');
  stage.update(end, { mind: 6 });
  assert.equal(speaker(mind()), 4, 'a seat that wrote nothing cannot be shown');

  // Back before the hammer the words are taken out of the page again.
  stage.update(stage.scriptOf(1, true).hammerAt - 0.01, { mind: 2 });
  assert.ok(pending(mind()));
  assert.equal(all(mind(), 'dt').length, 0);
  assert.ok(!text(root).includes(thought(sealed, 1, 2, 'sealed')), 'nor anywhere else');
});

test('a winner with nothing written gives way to the highest bid, the lower number on a tie', () => {
  const firstOf = (change) => {
    const raw = fixture(SEALED);
    raw.reveal.thoughts = raw.reveal.thoughts.filter((t) => !(t.lot === 1 && t.seat === 4));
    change?.(raw.timeline[0]);
    return speaker(hammered(indexReplay(raw), 1).mind());
  };
  assert.equal(firstOf(), 2, 'bids 30, 66 and none');
  assert.equal(firstOf((lot) => Object.assign(lot.hammer.bids, { 1: 66 })), 1);
  assert.equal(firstOf((lot) => Object.assign(lot.hammer.bids, { 3: 999 })), 2, 'an abstention counts as nothing');
});

test('one seat with something written needs no buttons, none needs no block, and the lens off shows none', () => {
  const only = (keep) => {
    const raw = fixture(SEALED);
    raw.reveal.thoughts = raw.reveal.thoughts.filter((t) => t.lot !== 1 || keep(t));
    return hammered(indexReplay(raw), 1);
  };
  const single = only((t) => t.seat === 2);
  assert.equal(speaker(single.mind()), 2);
  assert.equal(all(single.mind(), '.mind-others').length, 0);
  assert.equal(only(() => false).mind(), null);
  assert.equal(hammered(sealed, 1, { lens: false }).mind(), null);
  assert.ok(one(hammered(sealed, 1).root, '.now-hammer').classList.contains('is-split'), 'beside the result on a wide screen');
  assert.ok(!one(only(() => false).root, '.now-hammer').classList.contains('is-split'));
});

test('the number over the words speaks the terms of the format, and says when it was all the money', () => {
  const english = hammered(clocks, 1);
  assert.equal(speaker(english.mind()), 3);
  assert.equal(text(one(english.mind(), '.mind-num')), STR.mind.exit(180), 'the last exit price of the winner');
  assert.equal(text(one(english.mind(), '.mind-more')), STR.mind.more(2), 'two more, of the revisions');
  assert.equal(rows(english.mind()).at(-1)[0], STR.lens.phases.english_init, 'the first one only');
  english.stage.update(english.end, { mind: 1 });
  assert.equal(text(one(english.mind(), '.mind-num')), STR.mind.exit(95));

  const dutch = hammered(clocks, 2);
  assert.equal(speaker(dutch.mind()), 2);
  assert.equal(text(one(dutch.mind(), '.mind-num')), STR.mind.grab(280));
  dutch.stage.update(dutch.end, { mind: 3 });
  assert.equal(text(one(dutch.mind(), '.mind-num')), '', 'a seat that named no price');

  // Lot 4: seat 2 wanted 140 and had 82 left.
  const blind = hammered(sealed, 4);
  blind.stage.update(blind.end, { mind: 2 });
  assert.equal(sealed.remainingBefore(2, 4), 82);
  assert.equal(text(one(blind.mind(), '.mind-num')), STR.now.bid(82));
  assert.equal(text(one(blind.mind(), '.now-all')), STR.now.all);
  assert.ok(!pending(one(blind.mind(), '.now-all')));
  blind.stage.update(blind.end, { mind: 1 });
  assert.ok(pending(one(blind.mind(), '.now-all')));
});

test('on the page the buttons change the seat, and another lot starts from its own again', () =>
  withPage(
    {
      search: '?replay=../tests/fixtures/replays/sealed_four_lots.json',
      fetchImpl: async (url) => ({ ok: true, status: 200, url, text: async () => JSON.stringify(loadFixture(SEALED)) }),
    },
    async (page) => {
      const mind = () => page.el('lot-stage').querySelector('.now-mind');
      const toEnd = () => {
        page.el('scrub').value = '1000';
        page.el('scrub').dispatch('input');
      };
      toEnd();
      assert.equal(speaker(mind()), 4);
      mind().querySelector('.mind-pick[data-seat="1"]').dispatch('click');
      assert.equal(speaker(mind()), 1);
      toEnd();
      assert.equal(speaker(mind()), 1, 'it stays through the lot');
      page.navigate('#/n/fixture-sealed-0001/lot/2');
      toEnd();
      assert.equal(speaker(mind()), sealed.lot(2).hammer.winner);
      page.navigate('#/n/fixture-sealed-0001/lot/1');
      toEnd();
      assert.equal(speaker(mind()), 4, 'back on lot 1: the winner again');
    },
  ));

// -------------------------------------------------------------------------- the pledges

/** The published nights with their names, indexed. */
const nights = NIGHTS.map((path) => [path, indexReplay(loadNight(path))]);
const r5 = nights.at(-1)[1];

test('a broken pledge about the lot itself: five of them in the seven nights', () => {
  const broken = [];
  for (const [path, model] of nights) {
    for (const lot of model.lots) {
      for (const seat of model.seatNos) if (brokenPledge(model, lot, seat)) broken.push(`${path.match(/r\d(?=\/)|trial/)[0]} lot ${lot.lot} seat ${seat}`);
    }
  }
  assert.deepEqual(broken, ['r3 lot 8 seat 5', 'r4 lot 2 seat 1', 'r5 lot 4 seat 3', 'r5 lot 4 seat 6', 'r5 lot 5 seat 3']);
});

test('the panel tags a broken pledge beside the bid, and never before', () => {
  const lot = r5.lot(4);
  assert.deepEqual([lot.hammer.bids[3], lot.hammer.bids[6]], [16, 265]);
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const stage = createStage(doc, root, r5);
  stage.render(4, true);
  const script = stage.scriptOf(4, true);
  const tags = () => all(root, '.pledge-broken').map(text);
  for (const beat of script.beats.filter((b) => b.kind === 'talk' && (b.seat === 3 || b.seat === 6))) {
    stage.update(beat.start + 0.01);
    assert.deepEqual(tags(), [], `seat ${beat.seat} speaks: the breach is still to come`);
  }
  const plan = layout(lot, glancesOf(r5, lot));
  envelopeOrder(lot).forEach((row, order) => {
    stage.update(script.bidStart + plan.openStart(order) + 0.001);
    const broke = row.seat === 3 || row.seat === 6;
    assert.deepEqual(tags(), broke ? [STR.stage.broken] : [], `envelope of seat ${row.seat}`);
    if (broke) assert.equal(text(one(root, '.now-item.is-current .pledge-broken')), STR.stage.broken);
    assert.equal(all(root, '.chat .pledge-broken').length, 0);
  });

  // After the hammer: in the public channel, and under what the seat said in the block.
  const end = stage.durationOf(4, true);
  stage.update(end, { mind: 6 });
  assert.deepEqual(all(root, '.chat li.bubble .pledge-broken').length, 2);
  assert.equal(all(root, '.now-item .pledge-broken').length, 0);
  assert.equal(all(root, '.now-mind dd .pledge-broken').length, 1);
  stage.update(end, { mind: 5 });
  assert.equal(all(root, '.now-mind .pledge-broken').length, 0, 'seat 5 made no pledge');
  stage.update(script.hammerAt - 0.01);
  assert.equal(all(root, '.chat .pledge-broken, .now-mind .pledge-broken').length, 0, 'dragged back');
});

// Of the seven nights only round 0 has a pledge about a later lot: on lot 1 seat 1 gave its word
// not to bid on lot 3, and it bid 120 there.
const r0 = nights[1][1];
const EARLIER = '第 1 件许下的誓约：第 3 件不出价';

/** A lot drawn at the reading pace, with what there is to look at in it. */
function drawn(model, lotNo, options) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const stage = createStage(doc, root, model);
  stage.render(lotNo, true, options);
  const item = (seat) => all(root, '.now-item')[model.lot(lotNo).talk.findIndex((line) => line.seat === seat)];
  return { root, stage, item, lines: (el) => all(el, 'p.pledge').map(text) };
}

test('a pledge of an earlier lot about this one stands again on the line of its seat, in the panel', () => {
  const lot = r0.lot(3);
  assert.deepEqual(earlierPledges(r0, lot, 1), [{ text: EARLIER, violated: true }]);
  const { root, stage, item, lines } = drawn(r0, 3);
  const script = stage.scriptOf(3, true);
  const tags = () => all(root, '.pledge-broken').map(text);

  // It is in the line from the start, where the stacked lines take their height, and nowhere else.
  stage.update(0);
  assert.deepEqual(lines(item(1)), [EARLIER]);
  assert.equal(all(root, '.now-item p.pledge').filter((el) => text(el).includes('件许下的')).length, 1);
  assert.equal(all(item(1), '.term, .note').length, 0, 'the word is not a button and has no note');
  for (const beat of script.beats.filter((b) => b.kind === 'talk')) {
    stage.update(beat.start + 0.01);
    assert.deepEqual(tags(), [], `seat ${beat.seat} speaks: the breach is still to come`);
  }
  assert.ok(glancesOf(r0, lot)[1] > glancesOf({ ...r0, pledges: [] }, lot)[1], 'the look back takes it in');
  assert.equal(glancesOf(r0, lot)[1], Array.from(`${lot.talk.find((t) => t.seat === 1).text}${EARLIER}`.replace(/\s/g, '')).length / READING.glance);

  // The tag comes with the envelope of the seat, as that of a pledge of the lot does.
  const plan = layout(lot, glancesOf(r0, lot));
  stage.update(script.bidStart + 0.001);
  assert.deepEqual(tags(), [], 'before the first envelope');
  envelopeOrder(lot).forEach((row, order) => {
    stage.update(script.bidStart + plan.openStart(order) + 0.001);
    assert.deepEqual(tags(), row.seat === 1 ? [STR.stage.broken] : [], `envelope of seat ${row.seat}`);
    if (row.seat === 1) assert.deepEqual(lines(item(1)), [`${EARLIER}${STR.stage.broken}`]);
    assert.ok(!all(root, '.chat p').some((el) => text(el).includes('件许下的')), 'the public channel does not say it again');
  });

  // The three-minute version keeps to what it shows.
  const recap = drawn(r0, 3, { recap: true });
  for (let t = 0; t < recap.stage.recapScriptOf(3).duration; t += 0.2) {
    recap.stage.update(t);
    assert.ok(!serialize(recap.root).includes('件许下的'), `${t}`);
  }
});

test('after the hammer the pledges of earlier lots stand under what the seat said, tagged when broken', () => {
  const { sent, stage, end, mind, root } = hammered(r0, 3);
  assert.equal(speaker(mind()), 2, 'the highest bid of a seat that wrote something');
  assert.equal(all(mind(), 'p.pledge').length, 0, 'seat 2 made none');
  stage.update(end, { mind: 1 });
  const said = all(mind(), 'dd')[all(mind(), 'dt').map(text).indexOf(STR.mind.said)];
  assert.deepEqual(all(said, 'p.pledge').map(text), [`${EARLIER}${STR.stage.broken}`]);
  assert.equal(all(said, '.term, .note').length, 0, 'the word is not a button and has no note');
  assert.equal(all(root, '.now-item .pledge-broken').length, 0);
  stage.update(stage.scriptOf(3, true).hammerAt - 0.01);
  assert.equal(all(mind(), 'p.pledge').length, 0, 'dragged back');
  assert.deepEqual(sent, []);
});

test('several such pledges stand in the order they were made, and a kept one has no tag', () => {
  const raw = loadNight(NIGHTS[1]);
  const made = (seq, lot, pledge, outcome) => ({ seq, lot, seat: 1, pledge: { amount: null, to: null, ...pledge }, outcome });
  // A kept one, made later and listed first, and one about another lot.
  raw.pledges.unshift(made(100, 2, { kind: 'max_bid', lot: 3, amount: 200 }, 'kept'), made(101, 2, { kind: 'no_bid', lot: 4 }, 'violated'));
  const model = indexReplay(raw);
  const kept = '第 2 件许下的誓约：第 3 件出价不超过 200';
  assert.deepEqual(earlierPledges(model, model.lot(3), 1), [
    { text: EARLIER, violated: true },
    { text: kept, violated: false },
  ]);
  assert.deepEqual(earlierPledges(model, model.lot(3), 2), [], 'another seat');
  assert.deepEqual(earlierPledges(model, model.lot(2), 1), [], 'a lot that it was made on or before');

  const { stage, item, lines } = drawn(model, 3);
  const script = stage.scriptOf(3, true);
  const order = envelopeOrder(model.lot(3)).findIndex((row) => row.seat === 1);
  stage.update(script.bidStart + layout(model.lot(3), glancesOf(model, model.lot(3))).openStart(order) + 0.001);
  assert.deepEqual(lines(item(1)), [`${EARLIER}${STR.stage.broken}`, kept]);
  stage.update(stage.durationOf(3, true), { mind: 1 });
  assert.deepEqual(lines(one(item(1).parentNode.parentNode, '.now-mind')), [`${EARLIER}${STR.stage.broken}`, kept]);
});

test('a lot without a pledge from before has no further line and keeps every one of its times', () => {
  for (const [path, model] of nights) {
    const without = { ...model, pledges: [] };
    for (const lot of model.lots) {
      const has = model === r0 && lot.lot === 3;
      const where = `${path} lot ${lot.lot}`;
      assert.deepEqual(model.seatNos.filter((seat) => earlierPledges(model, lot, seat).length > 0), has ? [1] : [], where);
      for (const lens of [true, false]) {
        const anim = animationFor(lot.format);
        const [now, before] = [model, without].map((m) => readingScriptOf(m, lot, anim, { lens }));
        if (!has) assert.deepEqual(now, before, where);
        else assert.ok(now.duration > before.duration, `${where}: the line of seat 1 takes longer to read`);
      }
    }
  }
});

// ------------------------------------------------------------------------- the wordings

test('a monologue that the engine cut at its hundred characters ends in an ellipsis', () => {
  const long = '一'.repeat(99);
  assert.equal(wholeThought(`${long}二`), `${long}二……`);
  for (const end of ['。', '！', '？', '…', '!', '?', '.', '」', '』', '”', '’', '）', ')', '】']) {
    assert.equal(wholeThought(long + end), long + end, end);
  }
  assert.equal(wholeThought(long), long, 'ninety-nine characters were not cut');
  assert.equal(wholeThought('算了'), '算了');
  assert.equal(wholeThought('\u{1F4B0}'.repeat(50)), '\u{1F4B0}'.repeat(50), 'counted by code points, not by units');
  assert.equal(wholeThought('\u{1F4B0}'.repeat(100)), `${'\u{1F4B0}'.repeat(100)}……`);
});

test('a tie says that a lot drawn before settles it', () => {
  assert.equal(STR.bids.tie('3 号、5 号'), '3 号、5 号出价相同，按事先抽好的签决定。');
});
