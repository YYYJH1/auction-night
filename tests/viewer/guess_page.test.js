// The audience's guess on the page: the card as the stage draws it, the real viewer/app.js with
// its buttons, keys and addresses, and, above all, that nothing on the page says how the lot of
// the question ends while the question is open. The last is checked two ways: by looking for what
// must not be there, and by playing the same actions on a replay in which that lot ended
// otherwise, which must draw the same page.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { clock } from '../../viewer/lib/format.js';
import { bandsOf, guessLotOf, seatsToGuess } from '../../viewer/lib/guess.js';
import { formatHash, formatMomentHash, formatPageHash } from '../../viewer/lib/route.js';
import { STR } from '../../viewer/lib/strings.js';
import { pledgeBrokenOn } from '../../viewer/lib/verdicts.js';
import { bandLabel } from '../../viewer/ui/guess.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument, serialize } from './fake_dom.js';
import { indexModel, MOCK, REPO, SEALED } from './helpers.js';

const read = (file) => readFileSync(`${REPO}${file}`, 'utf8');
const modelFrom = (text) => indexModel(JSON.parse(text));
const FIXTURE = `tests/fixtures/replays/${SEALED}`;
const DEMO = 'docs/demo/trial-d01-r1.json';
const SEASON = [0, 1, 2, 3, 4, 5].map((r) => `seasons/s1/s1-d01-r${r}/replay.json`);

const sealedText = read(FIXTURE);
const demoText = read(DEMO);
const sealed = modelFrom(sealedText);
const demo = modelFrom(demoText);
const NIGHT = sealed.night.id;
const name = (n) => `「${sealed.codename(n)}」`;

const respond = (text) => async (url) => ({ ok: true, status: 200, url, text: async () => text });
const loaded = (text, options = {}) => ({ search: '?replay=night.json', fetchImpl: respond(text), ...options });
const fileOf = (text) => ({ size: text.length, text: async () => text });

/** The scripts of a night, as the page times them. */
function paced(model) {
  const doc = new FakeDocument();
  return createStage(doc, doc.createElement('main'), model);
}

const one = (root, selector) => root.querySelector(selector);
const all = (root, selector) => root.querySelectorAll(selector);
const text = (el) => el.textContent;
const pending = (el) => el.classList.contains('is-pending');

const q = (page, selector) => one(page.el('lot-stage'), selector);
const qa = (page, selector) => all(page.el('lot-stage'), selector);
const panel = (page) => q(page, '.now');
const hold = (page) => panel(page).getAttribute('data-hold');
const lensOn = (page) => page.el('lens').getAttribute('aria-checked') === 'true';
const note = (page) => text(q(page, '.lens-note'));
const tap = (el) => el.dispatch('click');
const seatPick = (page, seat) => qa(page, '.pick').find((el) => text(one(el, '.seat-no')) === String(seat));
const results = (page) => qa(page, '.now-result li').map((li) => [li.className, text(li)]);

function drag(page, permille) {
  page.el('scrub').value = String(permille);
  page.el('scrub').dispatch('input');
}

/** Go to a lot and drag the bar to its end: on the lot of an open question that stops on the card. */
function toCard(page, night = NIGHT, lot = 4) {
  page.navigate(formatHash(night, lot));
  drag(page, 1000);
}

/** Play at the top speed until the page asks for no more frames. */
function toStop(page) {
  page.clickSpeed(4);
  for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
}

/** Nothing in the stage says how lot `lotNo` ends, or what a seat held or thought on it. */
function assertSilent(root, model, lotNo, where) {
  assert.deepEqual(all(root, '.env-bid').map(text).filter(Boolean), [], `${where}: bids`);
  assert.deepEqual([...all(root, '.env-note'), ...all(root, '.env-pay')].map(text).filter(Boolean), [], `${where}: notes`);
  for (const selector of ['.env.is-open', '.env.is-opening', '.env.is-winner', '.env.is-leader', '.seat.is-winner', '.thought', '.th-value', '.ov-facts', '.ov-table', '.verdict-body', '.now-result li', '.host-line']) {
    assert.equal(all(root, selector).length, 0, `${where}: ${selector}`);
  }
  const words = text(root);
  assert.ok(!words.includes('拍得'), where);
  for (const thought of model.reveal.thoughts) {
    if (thought.lot === lotNo && thought.text !== '') assert.ok(!words.includes(thought.text), `${where}: ${thought.text}`);
  }
}

/**
 * The same night with the same talk, in which lot `lotNo` ended otherwise and the seats held and
 * thought otherwise. A page that shows the same for both gives nothing away.
 */
function otherEnding(source, lotNo) {
  const raw = JSON.parse(source);
  const lot = raw.timeline.find((t) => t.lot === lotNo);
  const hammer = lot.hammer;
  const seats = Object.keys(hammer.bids);
  const bids = seats.map((seat) => hammer.bids[seat]);
  hammer.bids = Object.fromEntries(seats.map((seat, i) => [seat, bids[(i + 1) % seats.length] + 7]));
  hammer.winner = Number(seats.find((seat) => Number(seat) !== hammer.winner));
  hammer.price += 13;
  hammer.payments = { [hammer.winner]: hammer.price };
  hammer.true_value = (hammer.true_value ?? 0) + 29;
  Object.assign(hammer, { tie_broken: true, tied: seats.slice(0, 2).map(Number), newly_out: [Number(seats[0])] });
  if (raw.reveal.true_values) raw.reveal.true_values[lotNo] = hammer.true_value;
  for (const action of lot.actions) {
    if (Number.isInteger(action.value)) Object.assign(action, { value: action.value + 11, raw_value: action.value + 30, status: 'clamped' });
  }
  for (const thought of raw.reveal.thoughts) if (thought.lot === lotNo) thought.text = `另一句独白 ${thought.seat}`;
  for (const guess of raw.reveal.guesses ?? []) if (guess.lot === lotNo) Object.assign(guess, { guess: guess.guess + 31, truth: guess.truth + 17 });
  for (const table of [raw.reveal.values, raw.reveal.signals]) {
    for (const held of Object.values(table ?? {})) if (held[lotNo] !== undefined) held[lotNo] += 23;
  }
  for (const table of [lot.overlay?.ref_bids, lot.overlay?.alpha_milli, lot.overlay?.regret, lot.overlay?.excess]) {
    for (const seat of Object.keys(table ?? {})) table[seat] += 3;
  }
  if (lot.overlay) {
    lot.overlay.expected_revenue_milli = (lot.overlay.expected_revenue_milli ?? 0) + 1000;
    if (Number.isInteger(lot.overlay.curse_gap)) lot.overlay.curse_gap -= 9;
  }
  if (lot.host) lot.host = '另一句主持词。';
  return JSON.stringify(raw);
}

// ------------------------------------------------------------------------- the card

/** The stage of a night drawn on its question, as the page draws it. */
function card(source = sealedText) {
  const model = modelFrom(source);
  const sent = [];
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const stage = createStage(doc, root, model, { act: (action) => sent.push(action) });
  const lotNo = guessLotOf(model);
  stage.render(lotNo, false, { opening: true, veiled: true });
  const script = stage.scriptOf(lotNo, false);
  const open = { lot: lotNo, status: 'open', seat: null, band: null };
  stage.update(script.bidStart, { hold: 'guess', guess: open });
  return { model, root, stage, sent, lotNo, script, open };
}

test('the card asks who takes the box and for how much, from what was said aloud and what the lot announced', () => {
  const raw = JSON.parse(sealedText);
  raw.timeline[3].talk[1].pledge = { kind: 'no_bid', lot: 4 };
  const { model, root, stage } = card(JSON.stringify(raw));
  const ask = one(root, '.now-ask');
  assert.ok(!pending(ask));
  assert.equal(one(root, '.now').getAttribute('data-phase'), 'ask');
  for (const part of ['.now-head', '.now-lines', '.now-mine', '.now-bet', '.now-hammer']) assert.ok(pending(one(root, part)), part);
  assert.deepEqual([text(one(ask, '.now-title')), text(one(ask, '.now-sub'))], [STR.guess.title, STR.guess.rule]);
  assert.deepEqual(all(ask, '.now-q').map((el) => [el.getAttribute('id'), text(el)]), [['guess-who', STR.guess.who], ['guess-price', STR.guess.price]]);
  assert.deepEqual([one(ask, '.pick-list').getAttribute('role'), one(ask, '.pick-list').getAttribute('aria-labelledby')], ['group', 'guess-who']);
  assert.deepEqual([one(ask, '.band-row').getAttribute('role'), one(ask, '.band-row').getAttribute('aria-labelledby')], ['group', 'guess-price']);

  const lot = model.lot(4);
  const picks = all(ask, 'button.pick');
  assert.deepEqual(picks.map((el) => Number(text(one(el, '.seat-no')))), seatsToGuess(lot));
  for (const pick of picks) {
    const seat = Number(text(one(pick, '.seat-no')));
    const talk = lot.talk.find((line) => line.seat === seat);
    assert.ok(pick.classList.contains(`seat-c${seat}`));
    assert.equal(text(one(pick, '.pick-name')), model.codename(seat));
    assert.equal(text(one(pick, '.pick-line')), talk.text);
    assert.equal(all(pick, '.pick-pledge').length, talk.pledge === null ? 0 : 1, `seat ${seat}`);
    assert.equal(pick.getAttribute('aria-pressed'), 'false');
    assert.equal(pick.getAttribute('type'), 'button');
  }
  assert.equal(all(ask, '.pick-pledge').length, 1);
  assert.deepEqual(all(ask, 'button.band').map(text), bandsOf(200).map(bandLabel));
  assert.deepEqual(all(ask, 'button.band').map(text), ['不到 120', '120–159', '160–199', '200–239', '240 以上']);
  assert.deepEqual(all(ask, '.now-actions button').map((el) => [el.className, text(el)]), [
    ['btn btn-primary guess-go', STR.guess.submit],
    ['btn guess-skip', STR.guess.skip],
  ]);
  assert.ok(one(ask, '.guess-go').hasAttribute('disabled'));
  assert.equal(text(one(root, '.lens-note')), STR.guess.lensNote);
  stage.update(0, { guess: { lot: 4, status: 'open', seat: null, band: null } });
  assert.ok(pending(ask), 'only on its stop');
});

test('a seat that left no line is offered without one, and the card sends what is pressed', () => {
  const raw = JSON.parse(sealedText);
  raw.timeline[3].talk = raw.timeline[3].talk.filter((line) => line.seat !== 5);
  const { root, sent } = card(JSON.stringify(raw));
  const pick = all(root, '.pick').find((el) => text(one(el, '.seat-no')) === '5');
  assert.equal(all(pick, '.pick-line').length, 0);
  tap(pick);
  tap(all(root, '.band')[3]);
  tap(one(root, '.guess-go'));
  tap(one(root, '.guess-skip'));
  assert.deepEqual(sent, [
    { type: 'pick', what: 'seat', value: 5 },
    { type: 'pick', what: 'band', value: 3 },
    { type: 'answer', skip: false },
    { type: 'answer', skip: true },
  ]);
});

test('while the question is open the button of the last line leads to it', () => {
  const { stage, root } = card();
  stage.render(4, false, { veiled: true });
  const script = stage.scriptOf(4, false);
  const talks = script.beats.filter((beat) => beat.kind === 'talk');
  const last = talks.at(-1).start + 0.01;
  const label = (guess) => {
    stage.update(last, { guess });
    return text(one(root, '.now-next'));
  };
  assert.equal(label({ lot: 4, status: 'open', seat: null, band: null }), `${STR.guess.toGuess} ›`);
  assert.equal(label({ lot: 4, status: 'skipped', seat: null, band: null }), `${STR.now.toBids} ›`);
  stage.update(talks[0].start, { guess: { lot: 4, status: 'open', seat: null, band: null } });
  assert.equal(text(one(root, '.now-next')), `${STR.now.next} ›`);
  stage.render(1, true);
  const lastOfOne = stage.scriptOf(1).beats.filter((beat) => beat.kind === 'talk').at(-1).start + 0.01;
  stage.update(lastOfOne);
  assert.equal(text(one(root, '.now-next')), `${STR.guess.toGuess} ›`, 'another lot: the audience is asked before its bids');
  stage.update(lastOfOne, { shown: { 1: 'bids' } });
  assert.equal(text(one(root, '.now-next')), `${STR.now.toBids} ›`, 'not once its bids have been seen');
});

test('before the hammer the answer stands with the bids, and only after it whether it was right', () => {
  const { stage, root } = card();
  stage.render(4, true);
  const script = stage.scriptOf(4, true);
  const guess = { lot: 4, status: 'answered', seat: 4, band: 2 };
  stage.update(script.bidStart + 2, { guess });
  assert.equal(text(one(root, '.now-mine')), STR.guess.mine([STR.guess.mineSeat(4, name(4)), STR.guess.minePrice('160–199')]));
  assert.equal(all(root, '.now-result li').length, 0);
  assert.ok(pending(one(root, '.now-result')));
  for (const t of [script.stopAt, script.resumeAt, script.duration, script.stopAt]) {
    stage.update(t, { guess });
    assert.deepEqual(all(root, '.now-result li').map((li) => [li.className, text(li)]), [
      ['is-miss', `${STR.guess.miss} ${STR.guess.seatResult(4, name(4))}`],
      ['is-hit', `${STR.guess.hit} ${STR.guess.priceResult('160–199')}`],
      ['now-tally', STR.bet.tally(0, 1)],
    ], `${t}`);
    assert.equal(text(one(root, '.now-result li strong')), STR.guess.miss);
  }
  stage.update(script.bidStart + 2, { guess });
  assert.equal(all(root, '.now-result li').length, 0, 'dragged back before the hammer');

  const seatOnly = { lot: 4, status: 'answered', seat: 3, band: null };
  stage.update(script.stopAt, { guess: seatOnly });
  assert.deepEqual(all(root, '.now-result li').map((li) => [li.className, text(li)]), [
    ['is-hit', `${STR.guess.hit} ${STR.guess.seatResult(3, name(3))}`],
    ['now-tally', STR.bet.tally(1, 1)],
  ]);
  stage.update(script.bidStart + 2, { guess: seatOnly });
  assert.equal(text(one(root, '.now-mine')), STR.guess.mine([STR.guess.mineSeat(3, name(3))]));
  for (const none of [{ ...guess, status: 'skipped' }, { ...guess, status: 'open' }, { ...guess, lot: 3 }, null]) {
    stage.update(script.bidStart + 2, { guess: none });
    assert.ok(pending(one(root, '.now-mine')));
    stage.update(script.stopAt, { guess: none });
    assert.equal(all(root, '.now-result li').length, 0);
    assert.ok(pending(one(root, '.now-result')));
  }
});

// ----------------------------------------------------------------------- nothing given away

test('on the question, and in the talk before it, the stage holds nothing of how the lot ends, on any real night', () => {
  for (const file of [FIXTURE, DEMO, ...SEASON]) {
    const source = read(file);
    const lotNo = guessLotOf(modelFrom(source));
    const draw = (from) => {
      const { model, root, stage, script, open } = card(from);
      return [0, script.bidStart / 2, script.bidStart].map((t) => {
        stage.update(t, { hold: t === script.bidStart ? 'guess' : null, guess: open });
        assertSilent(root, model, lotNo, `${file} at ${t}`);
        return serialize(root, { canonical: true });
      });
    };
    const other = otherEnding(source, lotNo);
    assert.deepEqual(draw(other), draw(source), `${file}: the other ending draws the same`);
  }
});

test('the other ending does show once the lot is played out, so the comparison can see it', () => {
  const draw = (source) => {
    const { root, stage, lotNo } = card(source);
    stage.render(lotNo, true);
    stage.update(stage.durationOf(lotNo, true));
    return serialize(root, { canonical: true });
  };
  assert.notEqual(draw(otherEnding(demoText, 10)), draw(demoText));
});

test('the page shows the card on every real night, silent about the end', () =>
  withPage({}, async (page) => {
    for (const file of [FIXTURE, DEMO, ...SEASON]) {
      const source = read(file);
      const model = modelFrom(source);
      await page.chooseFile(fileOf(source));
      const lotNo = guessLotOf(model);
      toCard(page, model.night.id, lotNo);
      page.run(0.1); // a frame asked for before the drag finds nothing to do
      assert.deepEqual([hold(page), panel(page).getAttribute('data-phase'), page.pendingFrames], ['guess', 'ask', 0], file);
      assertSilent(page.el('lot-stage'), model, lotNo, file);
    }
  }));

/** A small generator with a seed, so that a run that fails can be run again. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Random runs of what a reader can do with the page, from lot `lotNo`. After each action the
 * stage, when it holds that lot and the question is still open, is noted down and checked. Which
 * actions close the question is told here by the rules of the page, not asked of it.
 */
async function runs(source, lotNo, seeds, options = {}) {
  const model = modelFrom(source);
  const night = model.night.id;
  const ids = model.highlights.map((light) => light.id);
  const ofLot = new Set(model.highlights.filter((light) => light.lot === lotNo).map((light) => light.id));
  const seen = [];
  let onCard = 0;
  await withPage(loaded(source, options), async (page) => {
    for (const seed of seeds) {
      await page.chooseFile(fileOf(source)); // everything starts over, the question too
      const rnd = random(seed);
      const any = (list) => list[Math.floor(rnd() * list.length)];
      let closed = false;
      const lots = () => !page.el('lot-stage').hidden && page.el('recap-bar').hidden;
      const onLot = () => lots() && page.currentLot() === String(lotNo);
      const onTheCard = () => onLot() && hold(page) === 'guess';
      const press = (selector) => {
        const el = q(page, selector);
        if (el !== null) tap(el);
      };
      const actions = {
        drag: () => drag(page, Math.floor(rnd() * 1001)),
        end: () => drag(page, 1000),
        frames: () => {
          const ms = any([16, 250, 250, 3000]);
          for (let n = Math.ceil(rnd() * 40); n > 0 && page.pendingFrames > 0; n -= 1) page.frame(ms);
        },
        here: () => page.navigate(formatHash(night, lotNo)),
        lot: () => page.navigate(formatHash(night, any(model.lotNos))),
        before: () => page.navigate(formatHash(night, lotNo - 1)),
        arrow: () => page.press(any(['ArrowLeft', 'ArrowRight'])),
        line: () => press('.now-next'),
        halt: () => page.click('halt'),
        speed: () => page.clickSpeed(any([0.5, 1, 2, 4])),
        awards: () => page.navigate(formatPageHash(night, 'awards')),
        folded: () => page.navigate(formatPageHash(night, any(['highlights', 'review']))),
        pick: () => {
          if (onTheCard()) tap(any([...qa(page, '.pick'), ...qa(page, '.band')]));
        },
        moment: () => {
          const id = any(ids.filter((x) => !ofLot.has(x)));
          if (id !== undefined) page.navigate(formatMomentHash(night, id));
        },
        // the ones that close the question, seldom taken
        lens: () => {
          if (onLot()) closed = true;
          page.click('lens');
        },
        play: () => {
          if (onTheCard()) closed = true;
          if (rnd() < 0.5) page.click('btn-play');
          else page.press(' ');
        },
        answer: () => {
          if (!onTheCard()) return;
          closed = true;
          const go = q(page, '.guess-go');
          tap(rnd() < 0.5 && !go.hasAttribute('disabled') ? go : q(page, '.guess-skip'));
        },
        recap: () => page.navigate(formatPageHash(night, 'recap')),
        unfold: () => tap(one(page.el('page'), 'button.gate-open') ?? page.el('page')),
        ofLot: () => {
          const id = any([...ofLot]);
          if (id === undefined) return;
          closed = true;
          page.navigate(formatMomentHash(night, id));
        },
      };
      const often = ['drag', 'drag', 'end', 'frames', 'frames', 'frames', 'here', 'here', 'lot', 'before', 'arrow', 'line', 'halt', 'speed', 'awards', 'folded', 'pick', 'pick', 'moment'];
      const seldom = ['lens', 'play', 'answer', 'recap', 'unfold', 'ofLot'];
      page.navigate(formatHash(night, lotNo));
      for (let step = 0; step < 60 && !closed; step += 1) {
        const taken = rnd() < 0.05 ? any(seldom) : any(often);
        actions[taken]();
        // The three-minute version closes it on reaching the lot; the unfolded pages by being shown.
        if (!page.el('recap-bar').hidden && page.currentLot() === String(lotNo)) closed = true;
        // The awards count too: unfolded, they stand under the ranking of the night.
        const fold = !page.el('page').hidden && /\/(?:highlights|review|awards)$/.test(page.hash);
        if (fold && one(page.el('page'), 'button.gate-open') === null) closed = true;
        // So does the ranking under the last lot, which has the earnings of every lot in it.
        if (lots() && q(page, '.ranking') !== null) closed = true;
        const count = q(page, '.lot-count');
        if (closed || count === null || text(count) !== STR.stage.lotOf(lotNo, model.night.n_lots)) continue;
        const where = `seed ${seed}, step ${step} (${taken})`;
        assertSilent(page.el('lot-stage'), model, lotNo, where);
        if (lots()) {
          assert.equal(lensOn(page), false, `${where}: the lens stays shut`);
          if (hold(page) === 'guess') onCard += 1;
        }
        seen.push([where, serialize(page.el('lot-stage'), { canonical: true }), page.text('time')]);
      }
    }
  });
  return { seen, onCard };
}

for (const [file, lotNo] of [[FIXTURE, 4], [DEMO, 10], [SEASON[0], 12]]) {
  for (const reducedMotion of [false, true]) {
    test(`random actions on ${file.split('/').at(-2)}/${file.split('/').at(-1)} give nothing away while the question is open${reducedMotion ? ', with reduced motion' : ''}`, async () => {
      const source = read(file);
      const seeds = Array.from({ length: 16 }, (_, i) => i + 1 + (reducedMotion ? 1000 : 0));
      const here = await runs(source, lotNo, seeds, { reducedMotion });
      const there = await runs(otherEnding(source, lotNo), lotNo, seeds, { reducedMotion });
      assert.ok(here.seen.length > 100 && here.onCard > 20, `the runs do ask: ${here.seen.length} states, ${here.onCard} on the card`);
      assert.equal(there.seen.length, here.seen.length);
      here.seen.forEach(([where, stage, time], i) => {
        const [, otherStage, otherTime] = there.seen[i];
        assert.equal(otherTime, time, where);
        assert.ok(otherStage === stage, `${where}: the other ending draws another stage`);
      });
    });
  }
}

// ------------------------------------------------------------------------- the page

test('the night stops on the question before the bids, takes the answer, and says at the hammer how it fared', () =>
  withPage(loaded(sealedText), async (page) => {
    page.navigate(formatHash(NIGHT, 4));
    assert.deepEqual([hold(page), lensOn(page), note(page)], [null, false, STR.guess.lensNote]);
    toStop(page);
    assert.deepEqual([hold(page), panel(page).getAttribute('data-phase'), page.pendingFrames], ['guess', 'ask', 0]);
    assert.equal(page.text('btn-play'), `▶ ${STR.controls.go}`);
    const go = () => q(page, '.guess-go');
    assert.ok(go().hasAttribute('disabled'));
    tap(seatPick(page, 4));
    assert.equal(seatPick(page, 4).getAttribute('aria-pressed'), 'true');
    assert.ok(!go().hasAttribute('disabled'));
    tap(seatPick(page, 4));
    assert.equal(seatPick(page, 4).getAttribute('aria-pressed'), 'false');
    assert.ok(go().hasAttribute('disabled'), 'taken back');
    tap(seatPick(page, 4));
    tap(qa(page, '.band')[2]);
    assert.deepEqual(qa(page, '.band').map((el) => el.getAttribute('aria-pressed')), ['false', 'false', 'true', 'false', 'false']);
    assert.equal(page.pendingFrames, 0, 'picking does not start the clock');
    tap(go());
    assert.deepEqual([hold(page), lensOn(page), note(page), page.pendingFrames], [null, true, STR.lens.on, 1]);
    assert.equal(panel(page).getAttribute('data-phase'), 'bid');
    const mine = STR.guess.mine([STR.guess.mineSeat(4, name(4)), STR.guess.minePrice('160–199')]);
    assert.equal(text(q(page, '.now-mine')), mine);
    assert.deepEqual(results(page), []);
    toStop(page);
    assert.equal(hold(page), 'hammer');
    const judged = [
      ['is-miss', `${STR.guess.miss} ${STR.guess.seatResult(4, name(4))}`],
      ['is-hit', `${STR.guess.hit} ${STR.guess.priceResult('160–199')}`],
      ['now-tally', STR.bet.tally(0, 1)],
    ];
    assert.deepEqual(results(page), judged);
    tap(q(page, '.now-go'));
    toStop(page);
    assert.equal(page.text('btn-play'), `▶ ${STR.controls.play}`, 'the last lot is over');
    assert.deepEqual(results(page), judged, 'it stays to the end of the lot');
  }));

test('space answers with what is picked, or skips; skipping shows no guess', () =>
  withPage(loaded(sealedText), async (page) => {
    for (const picked of [true, false]) {
      await page.chooseFile(fileOf(sealedText));
      toCard(page);
      if (picked) tap(qa(page, '.band')[0]);
      page.press(' ');
      assert.deepEqual([hold(page), lensOn(page), page.pendingFrames], [null, true, 1], `picked ${picked}`);
      assert.equal(pending(q(page, '.now-mine')), !picked);
      if (picked) assert.equal(text(q(page, '.now-mine')), STR.guess.mine([STR.guess.minePrice('不到 120')]));
      toStop(page);
      assert.deepEqual(results(page).map(([klass]) => klass), picked ? ['is-miss'] : []);
    }
    await page.chooseFile(fileOf(sealedText));
    toCard(page);
    tap(seatPick(page, 3));
    tap(q(page, '.guess-skip'));
    assert.deepEqual([hold(page), page.pendingFrames], [null, 1]);
    toStop(page);
    assert.deepEqual([hold(page), results(page), pending(q(page, '.now-result'))], ['hammer', [], true], 'a skipped pick is no guess');
  }));

test('the lens button on the lot of the question gives the question up and opens the lens', () =>
  withPage(loaded(sealedText), async (page) => {
    for (const chosen of [true, false]) {
      for (const card of [true, false]) {
        const where = `lens ${chosen}, on the card ${card}`;
        await page.chooseFile(fileOf(sealedText));
        if (lensOn(page) !== chosen) page.click('lens');
        if (card) toCard(page);
        else page.navigate(formatHash(NIGHT, 4));
        assert.deepEqual([lensOn(page), page.el('lens').textContent], [false, `○ ${STR.lens.label}`], where);
        assert.equal(note(page), chosen ? STR.guess.lensNote : STR.lens.off, where);
        page.click('lens');
        assert.deepEqual([lensOn(page), hold(page), note(page)], [true, null, STR.lens.on], where);
        assert.equal(page.pendingFrames, 1, where);
        assert.ok(pending(q(page, '.now-ask')), where);
        page.click('lens');
        page.click('lens');
        assert.ok(lensOn(page), 'and from then on it is a switch again');
      }
    }
  }));

test('the address of the home card opens lot 10 with the question, and the bar cannot be dragged past it', () =>
  withPage({ search: '?replay=../docs/demo/trial-d01-r1.json', hash: '#/n/trial-d01-r1/lot/10', fetchImpl: respond(demoText) }, async (page) => {
    assert.equal(page.currentLot(), '10');
    assert.deepEqual([hold(page), lensOn(page), page.pendingFrames], [null, false, 1], 'the talk plays first');
    const script = paced(demo).scriptOf(10, false);
    page.doc.activeElement = page.el('scrub');
    drag(page, 100);
    assert.equal(page.el('scrub').value, '100', 'a reader who drags keeps the bar');
    drag(page, 1000);
    assert.equal(hold(page), 'guess');
    assert.equal(page.el('scrub').value, String(Math.round((script.bidStart / script.duration) * 1000)), 'it goes back, focus or not');
    assert.equal(page.text('time'), `${clock(script.bidStart)} / ${clock(script.duration)}`);
    assertSilent(page.el('lot-stage'), demo, 10, 'home card');
  }));

test('a link of a highlight on the lot opens it without the question', async () => {
  const id = demo.highlights.find((light) => light.lot === 10).id;
  await withPage({ search: '?replay=../docs/demo/trial-d01-r1.json', hash: formatMomentHash(demo.night.id, id), fetchImpl: respond(demoText) }, async (page) => {
    assert.deepEqual([page.currentLot(), lensOn(page), hold(page)], ['10', true, null]);
    assert.equal(note(page), STR.lens.on);
    drag(page, 1000);
    assert.ok(q(page, '.now .verdict-main'), 'the end can be reached');
    assert.deepEqual(results(page), []);
  });
  await withPage(loaded(sealedText), async (page) => {
    toCard(page);
    assert.equal(hold(page), 'guess');
    page.navigate(formatMomentHash(NIGHT, 7)); // a highlight on lot 4
    assert.deepEqual([page.currentLot(), lensOn(page), hold(page)], ['4', true, null]);
    toCard(page);
    assert.equal(hold(page), null, 'the question stays closed');
  });
});

test('once the three-minute version has played the lot, the question is not asked; before, it is', () =>
  withPage({ search: '?replay=../docs/demo/trial-d01-r1.json', hash: '#/n/trial-d01-r1/lot/10', fetchImpl: respond(demoText) }, async (page) => {
    const night = demo.night.id;
    drag(page, 1000);
    page.navigate(formatPageHash(night, 'recap'));
    assert.notEqual(page.currentLot(), '10');
    page.navigate(formatHash(night, 10));
    assert.deepEqual([hold(page), lensOn(page)], ['guess', false], 'the version had not reached the lot');
    page.navigate(formatPageHash(night, 'recap'));
    for (let i = 0; i < 20 && page.currentLot() !== '10'; i += 1) page.click('btn-next');
    assert.equal(page.currentLot(), '10');
    page.navigate(formatHash(night, 10));
    assert.deepEqual([hold(page), lensOn(page), note(page)], [null, true, STR.lens.on]);
    drag(page, 1000);
    assert.ok(q(page, '.now .verdict-main'));
    assert.deepEqual(results(page), []);
  }));

test('the highlights and the review ask nothing once unfolded; folded, and the awards, leave the question', () =>
  withPage(loaded(sealedText), async (page) => {
    const back = () => {
      page.navigate(formatHash(NIGHT, 4));
      return [hold(page), lensOn(page)];
    };
    toCard(page);
    for (const view of ['awards', 'highlights', 'review']) {
      page.navigate(formatPageHash(NIGHT, view));
      assert.deepEqual(back(), ['guess', false], view);
    }
    for (const view of ['highlights', 'review']) {
      await page.chooseFile(fileOf(sealedText));
      toCard(page);
      page.navigate(formatPageHash(NIGHT, view));
      tap(one(page.el('page'), 'button.gate-open'));
      assert.deepEqual(back(), [null, true], `${view}, unfolded`);
      drag(page, 1000);
      assert.equal(hold(page), null);
    }
  }));

test('the awards close the question when a pledge on its lot was broken, with the lens on or off', () =>
  withPage({}, async (page) => {
    const mockText = read(`tests/fixtures/replays/${MOCK}`);
    const mock = modelFrom(mockText);
    const lotNo = guessLotOf(mock);
    assert.ok(pledgeBrokenOn(mock, lotNo), 'a seat promised not to bid on it, and did');
    const kept = JSON.parse(mockText);
    kept.verdicts = kept.verdicts.filter((v) => v.verdict !== 'pledge_violation' || !v.lots.includes(lotNo));
    for (const lens of [true, false]) {
      for (const [source, expected] of [[mockText, null], [JSON.stringify(kept), 'guess']]) {
        await page.chooseFile(fileOf(source));
        if (lensOn(page) !== lens) page.click('lens');
        page.navigate(formatPageHash(mock.night.id, 'awards'));
        toCard(page, mock.night.id, lotNo);
        assert.equal(hold(page), expected, `lens ${lens}`);
      }
    }
  }));

test('a page unfolded by a night watched to its end closes the question when it is shown', () =>
  withPage(loaded(sealedText), async (page) => {
    page.navigate(formatPageHash(NIGHT, 'recap'));
    page.clickSpeed(4);
    for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
    assert.equal(page.currentLot(), '4');
    page.navigate(formatHash(NIGHT, 4));
    assert.equal(lensOn(page), true, 'the version played it');
  }));

test('the ranking under the last lot closes the question of an earlier lot; the hammer alone does not', () =>
  withPage(loaded(demoText), async (page) => {
    const last = demo.lotNos.at(-1);
    const night = demo.night.id;
    assert.ok(guessLotOf(demo) < last);
    page.navigate(formatHash(night, last));
    toStop(page);
    assert.deepEqual([hold(page), qa(page, '.ranking').length], ['hammer', 0]);
    toCard(page, night, 10);
    assert.deepEqual([hold(page), lensOn(page)], ['guess', false], 'held at the hammer the night is not over');
    page.navigate(formatHash(night, last));
    drag(page, 1000);
    page.run(0.1); // the clock finds the lot over
    assert.equal(qa(page, '.ranking').length, 1);
    toCard(page, night, 10);
    assert.deepEqual([hold(page), lensOn(page)], [null, true], 'the ranking has the earnings of lot 10 in it');
  }));

test('opening the file again asks again', () =>
  withPage(loaded(sealedText), async (page) => {
    toCard(page);
    tap(seatPick(page, 3));
    tap(q(page, '.guess-go'));
    toCard(page);
    assert.equal(hold(page), null);
    await page.chooseFile(fileOf(sealedText));
    toCard(page);
    assert.deepEqual([hold(page), lensOn(page)], ['guess', false]);
    assert.deepEqual(qa(page, '.pick').map((el) => el.getAttribute('aria-pressed')).filter((x) => x === 'true'), []);
  }));

test('with reduced motion the question shows first, and the answer then shows the whole lot', () =>
  withPage(loaded(sealedText, { reducedMotion: true }), async (page) => {
    page.navigate(formatHash(NIGHT, 4));
    assert.deepEqual([hold(page), page.pendingFrames, pending(q(page, '.now-ask'))], ['guess', 0, false]);
    assertSilent(page.el('lot-stage'), sealed, 4, 'reduced motion');
    tap(seatPick(page, 3));
    tap(q(page, '.guess-go'));
    const script = paced(sealed).scriptOf(4, true);
    assert.deepEqual([hold(page), page.pendingFrames, lensOn(page)], [null, 0, true]);
    assert.equal(page.text('time'), `${clock(script.duration)} / ${clock(script.duration)}`);
    assert.ok(q(page, '.now .reveal'));
    assert.deepEqual(results(page).map(([klass]) => klass), ['is-hit', 'now-tally']);
  }));

test('the stop on the question brings the panel into view, once', () =>
  withPage(loaded(sealedText), async (page) => {
    page.navigate(formatHash(NIGHT, 4));
    page.clickSpeed(4); // a change of speed draws the lot again
    const calls = [];
    panel(page).scrollIntoView = (how) => calls.push(how);
    for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
    assert.equal(hold(page), 'guess');
    assert.equal(calls.length, 2, 'the first line of the talk, then the stop');
    tap(qa(page, '.band')[1]);
    drag(page, 1000);
    assert.equal(calls.length, 2);
  }));
