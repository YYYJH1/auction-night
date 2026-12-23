// The pick of the audience before the bids of a lot: the buttons of the panel (ui/bet.js), how a
// pick is taken or passed over on the real page, which lots are not asked about, and what is
// counted.

import assert from 'node:assert/strict';
import test from 'node:test';

import { candidatesOf, tallyOf } from '../../viewer/lib/guess.js';
import { cardsLine, lensFor } from '../../viewer/lib/lens.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { clock } from '../../viewer/lib/format.js';
import { formatPageHash } from '../../viewer/lib/route.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument } from './fake_dom.js';
import { fixture, loadFixture, modelOf, SEALED } from './helpers.js';

const NIGHT = 'fixture-sealed-0001';
const sealed = modelOf(SEALED);
const sealedText = JSON.stringify(loadFixture(SEALED));
const loaded = () => ({
  search: '?replay=../tests/fixtures/replays/sealed_four_lots.json',
  fetchImpl: async (url) => ({ ok: true, status: 200, url, text: async () => sealedText }),
});

function build(model = sealed) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const sent = [];
  return { root, sent, stage: createStage(doc, root, model, { act: (action) => sent.push(action) }) };
}

// The scripts the page plays the night by.
const paced = build().stage;

const all = (root, selector) => root.querySelectorAll(selector);
const one = (root, selector) => root.querySelector(selector);
const text = (el) => el.textContent;
const pending = (el) => el.classList.contains('is-pending');
const name = (seat) => `「${sealed.codename(seat)}」`;
const tap = (el) => el.dispatch('click');

const panel = (page) => one(page.el('lot-stage'), '.now');
const phase = (page) => panel(page).getAttribute('data-phase');
const pick = (page, seat) => one(page.el('lot-stage'), `.bet[data-seat="${seat}"]`);
const pressed = (page) => all(page.el('lot-stage'), '.bet[aria-pressed="true"]').map((el) => el.getAttribute('data-seat'));
const results = (page) => all(page.el('lot-stage'), '.now-result li').map((li) => [li.className, text(li)]);
const now = (page) => page.text('time').split(' / ')[0];

/** Play until the panel is in `wanted`; fails when the clock stops first. */
function playTo(page, wanted) {
  for (let i = 0; i < 4000 && phase(page) !== wanted; i += 1) {
    assert.ok(page.pendingFrames > 0, `the clock stopped in ${phase(page)} before ${wanted}`);
    page.frame(250);
  }
  assert.equal(phase(page), wanted);
}

/** Play on until the page asks for no more frames, noting every phase of the panel on the way. */
function phasesToTheStop(page) {
  const seen = new Set([phase(page)]);
  for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) {
    page.frame(250);
    seen.add(phase(page));
  }
  return seen;
}

function drag(page, seconds, lot = 1) {
  page.el('scrub').value = String((seconds / paced.durationOf(lot, true)) * 1000);
  page.el('scrub').dispatch('input');
}

// -------------------------------------------------------------------------- the buttons

test('in the asking the panel offers every seat that takes part, with what the lot is worth to it', () => {
  const { root, sent, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1, true);
  const lot = sealed.lot(1);
  stage.update(script.askAt);
  assert.equal(one(root, '.now').getAttribute('data-phase'), 'bet');
  assert.equal(text(one(root, '.now-lead')), STR.bet.title);
  assert.equal(text(one(root, '.bet-hint')), STR.bet.hint);
  const buttons = all(root, 'button.bet');
  assert.deepEqual(buttons.map((el) => Number(el.getAttribute('data-seat'))), candidatesOf(lot));
  for (const button of buttons) {
    const seat = Number(button.getAttribute('data-seat'));
    assert.ok(button.classList.contains(`seat-c${seat}`));
    assert.equal(text(one(button, '.seat-no')), String(seat));
    assert.equal(text(one(button, '.bet-name')), sealed.codename(seat));
    assert.equal(text(one(button, '.bet-cards')), cardsLine(lensFor(sealed, seat, 1)));
    assert.equal(button.getAttribute('aria-pressed'), 'false');
  }
  assert.ok(pending(one(root, '.now-lines')) && pending(one(root, '.now-hammer')), 'nothing else in the panel');
  assert.equal(text(one(root, '.now-next')), `${STR.bet.skip} ›`);
  assert.ok(pending(one(root, '.now-count')), 'nothing has been counted yet');
  tap(one(root, '.now-next'));
  tap(buttons[2]);
  assert.deepEqual(sent, [{ type: 'line' }, { type: 'bet', seat: Number(buttons[2].getAttribute('data-seat')) }]);

  const left = () => Number(one(root, '.bet-time').style.getPropertyValue('--left'));
  assert.equal(left(), 1);
  stage.update((script.askAt + script.bidStart) / 2);
  assert.equal(left(), 0.5);
  stage.update(script.bidStart - 0.001);
  assert.ok(left() < 0.01);
  assert.equal(one(root, '.bet-time').getAttribute('aria-hidden'), 'true');

  const winner = sealed.lot(2).hammer.winner;
  stage.update(script.askAt, { bets: { 2: winner }, shown: { 2: 'hammer' } });
  assert.equal(text(one(root, '.now-count')), STR.bet.tally(1, 1));

  stage.render(1, false);
  stage.update(stage.scriptOf(1, false).askAt);
  assert.equal(all(root, '.bet-cards').length, 0, 'with the lens off the buttons name the seats only');
});

// ----------------------------------------------------------------------- on the page

test('playing, a pick opens the bids at once, and the hammer says how it fared', () =>
  withPage(loaded(), async (page) => {
    playTo(page, 'bet');
    const { winner } = sealed.lot(1).hammer;
    tap(pick(page, winner));
    assert.equal(phase(page), 'bid');
    assert.equal(now(page), clock(paced.scriptOf(1).bidStart));
    assert.equal(page.pendingFrames, 1, 'still playing');
    assert.equal(text(one(page.el('lot-stage'), '.now-mine')), STR.guess.mine([STR.guess.mineSeat(winner, name(winner))]));
    assert.deepEqual(results(page), [], 'not before the hammer');
    playTo(page, 'hammer');
    assert.deepEqual(results(page), [
      ['is-hit', `${STR.guess.hit} ${STR.guess.seatResult(winner, name(winner))}`],
      ['now-tally', STR.bet.tally(1, 1)],
    ]);
  }));

test('the awards page counts the picks under the ranking of the night', () =>
  withPage(loaded(), async (page) => {
    playTo(page, 'bet');
    tap(pick(page, sealed.lot(1).hammer.winner));
    playTo(page, 'hammer');
    page.navigate(formatPageHash(NIGHT, 'awards'));
    assert.equal(all(page.el('page'), '.rank-tally').length, 0, 'the gate is still shut');
    tap(one(page.el('page'), 'button.gate-open'));
    assert.equal(text(one(page.el('page'), '.rank-tally')), '你今晚猜了 1 件，猜中 1 件。');
  }));

test('left alone, the asking lasts six seconds, twelve on the first lot, and the bids open with nothing picked', async () => {
  for (const [lot, seconds] of [[1, 12], [2, 6]]) {
    await withPage({ ...loaded(), hash: `#/n/${NIGHT}/lot/${lot}` }, async (page) => {
      playTo(page, 'bet');
      let frames = 0;
      for (; frames < 60 && phase(page) === 'bet'; frames += 1) page.frame(250);
      assert.equal(phase(page), 'bid');
      assert.ok(frames >= seconds * 4 - 1 && frames <= seconds * 4, `lot ${lot}: ${frames} frames of a quarter of a second`);
      assert.ok(pending(one(page.el('lot-stage'), '.now-mine')));
      playTo(page, 'hammer');
      assert.deepEqual(results(page), []);
    });
  }
});

test('paused, a pick can be changed and taken back, and stands when the page plays on', () =>
  withPage(loaded(), async (page) => {
    playTo(page, 'bet');
    page.click('btn-play');
    page.frame(250); // the clock finds that it is paused
    const at = now(page);
    const [first, second] = candidatesOf(sealed.lot(1));
    tap(pick(page, first));
    assert.deepEqual(pressed(page), [String(first)]);
    tap(pick(page, second));
    assert.deepEqual(pressed(page), [String(second)]);
    tap(pick(page, second));
    assert.deepEqual(pressed(page), [], 'taken back');
    tap(pick(page, second));
    assert.deepEqual([phase(page), now(page), page.pendingFrames], ['bet', at, 0], 'the clock stays');
    page.click('btn-play');
    playTo(page, 'bid');
    assert.equal(text(one(page.el('lot-stage'), '.now-mine')), STR.guess.mine([STR.guess.mineSeat(second, name(second))]));
  }));

test('once the bids have opened there is no more picking, not even after a drag back', () =>
  withPage(loaded(), async (page) => {
    playTo(page, 'bet');
    playTo(page, 'bid');
    const script = paced.scriptOf(1);
    drag(page, script.askAt + 1);
    assert.equal(phase(page), 'bid', 'the asking is passed over');
    assert.equal(now(page), clock(script.bidStart));
    drag(page, script.beats.filter((beat) => beat.kind === 'talk').at(-1).start + 0.05);
    assert.equal(phase(page), 'talk');
    assert.equal(text(one(page.el('lot-stage'), '.now-next')), `${STR.now.toBids} ›`);
    tap(one(page.el('lot-stage'), '.now-next'));
    assert.equal(phase(page), 'bid');
    assert.deepEqual(pressed(page), []);
  }));

test('a lot whose end was dragged to is not asked about', () =>
  withPage(loaded(), async (page) => {
    page.navigate(`#/n/${NIGHT}/lot/2`);
    drag(page, paced.durationOf(2, true), 2);
    drag(page, 0, 2);
    assert.equal(page.el('btn-play').getAttribute('aria-pressed'), 'true', 'still playing');
    const seen = phasesToTheStop(page);
    assert.ok(seen.has('talk') && seen.has('bid') && !seen.has('bet'), [...seen].join());
  }));

test('nor is the lot of a followed highlight, nor one that another part of the page has given away', () =>
  withPage(loaded(), async (page) => {
    page.navigate(`#/n/${NIGHT}/moment/1`); // a line of lot 1
    assert.equal(phase(page), 'talk');
    let seen = phasesToTheStop(page);
    assert.ok(seen.has('bid') && !seen.has('bet'), [...seen].join());

    // The three-minute version plays lots, and with each one that it has reached there is
    // nothing left to ask.
    page.navigate(`#/n/${NIGHT}/recap`);
    const recapLot = Number(page.currentLot());
    page.navigate(`#/n/${NIGHT}/lot/${recapLot === 2 ? 3 : 2}`);
    page.navigate(`#/n/${NIGHT}/lot/${recapLot}`);
    drag(page, 0, recapLot);
    seen = phasesToTheStop(page);
    assert.ok(!seen.has('bet'), `lot ${recapLot}: ${[...seen].join()}`);

    // The unfolded list of highlights tells how every lot ended.
    page.navigate(`#/n/${NIGHT}/highlights`);
    page.el('page').querySelector('button.gate-open')?.dispatch('click');
    page.navigate(`#/n/${NIGHT}/lot/3`);
    drag(page, 0, 3);
    if (page.el('btn-play').getAttribute('aria-pressed') !== 'true') page.click('btn-play');
    seen = phasesToTheStop(page);
    assert.ok(seen.has('talk') && !seen.has('bet'), [...seen].join());
  }));

// ------------------------------------------------------------------------- what counts

test('a lot that goes unsold says that the pick does not count', () => {
  const raw = fixture(SEALED);
  Object.assign(raw.timeline[1].hammer, { unsold: true, winner: null, price: 0, payments: {} });
  const model = indexReplay(raw);
  const { root, stage } = build(model);
  stage.render(2, true);
  const end = stage.durationOf(2, true);
  const { winner } = model.lot(1).hammer;
  stage.update(end, { bets: { 2: 3 }, shown: { 2: 'hammer' } });
  assert.deepEqual(all(root, '.now-result li').map((li) => [li.className, text(li)]), [['is-void', STR.bet.void]]);
  const record = { bets: { 1: winner, 2: 3 }, shown: { 1: 'hammer', 2: 'hammer' }, guess: null };
  assert.deepEqual(tallyOf(model, record), { hits: 1, total: 1 });
  stage.update(end, record);
  assert.deepEqual(all(root, '.now-result li').map((li) => li.className), ['is-void', 'now-tally']);
});

test('the lot of the question is not asked in passing, and its answered seat counts with the rest', () => {
  assert.equal(paced.scriptOf(4, true).askAt, null);
  for (const lotNo of [1, 2, 3]) assert.notEqual(paced.scriptOf(lotNo, true).askAt, null, `lot ${lotNo}`);
  const won = (lotNo) => sealed.lot(lotNo).hammer.winner;
  const guess = { lot: 4, status: 'answered', seat: won(4), band: null };
  const state = { bets: { 1: won(1), 2: won(2) === 1 ? 2 : 1, 3: won(3) }, shown: { 1: 'hammer', 2: 'hammer', 3: 'bids', 4: 'hammer' }, guess };
  assert.deepEqual(tallyOf(sealed, state), { hits: 2, total: 3 }, 'lot 3 has had no hammer yet');
  assert.deepEqual(tallyOf(sealed, { ...state, guess: { ...guess, status: 'skipped', seat: null } }), { hits: 1, total: 2 });
});

test('the three-minute version asks nothing', () => {
  const { root, stage } = build();
  for (const lotNo of sealed.lotNos) {
    assert.equal(stage.recapScriptOf(lotNo).askAt, null, `lot ${lotNo}`);
    stage.render(lotNo, true, { recap: true });
    assert.equal(all(root, '.now-bet').length, 0);
  }
});
