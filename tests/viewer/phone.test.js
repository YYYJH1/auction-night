// What a page of one column does for a small screen: the notes of the lot card fold away when
// the talk begins (ui/stage.js), and the panel is brought into view when the talk or the asking
// begins (app.js), which a page of any width asks for and which a browser only carries out when
// the panel is not on the screen. Once the viewer has scrolled up by hand, the page does not
// scroll by itself again in that lot.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ONE_COLUMN } from '../../viewer/lib/notes.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { panelMoments } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument, FakeElement } from './fake_dom.js';
import { loadFixture, loadNight, modelOf, SEALED, VIEWER } from './helpers.js';

const sealed = modelOf(SEALED);
const NIGHT = sealed.night.id;

const all = (root, selector) => root.querySelectorAll(selector);
const one = (root, selector) => root.querySelector(selector);
const text = (el) => el.textContent;

/** What the lot card shows: how many notes are up, and what each of its words says of its own. */
function cardOf(root) {
  const card = one(root, '.lot-card');
  return {
    notes: all(card, '.note').filter((el) => !el.hasAttribute('hidden')).length,
    boxShut: one(card, '.lot-notes').hasAttribute('hidden'),
    expanded: all(card, 'button.term').map((el) => el.getAttribute('aria-expanded')),
  };
}
const UP = { notes: 2, boxShut: false, expanded: ['true', 'true'] };
const FOLDED = { notes: 0, boxShut: true, expanded: ['false', 'false'] };

/** A stage of the sealed night on a page whose width the test can change. */
function build(options = { narrow: true }) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const view = { narrow: options.narrow };
  const stage = createStage(doc, root, sealed, view.narrow === undefined ? {} : { isNarrow: () => view.narrow });
  const talk = (lotNo, lens = true) => panelMoments(stage.scriptOf(lotNo, lens))[0];
  const end = (lotNo) => stage.durationOf(lotNo, true);
  return { root, stage, view, talk, end };
}

// ------------------------------------------------------------------- the notes of the card

test('on a page of one column the notes of the card fold away when the talk begins, and come back before it', () => {
  const { root, stage, talk, end } = build();
  stage.render(1, true);
  stage.update(0);
  assert.deepEqual(cardOf(root), UP);
  stage.update(talk(1) - 0.001);
  assert.deepEqual(cardOf(root), UP, 'the card is still on its own');
  for (const t of [talk(1), talk(1) + 5, stage.scriptOf(1).bidStart + 1, end(1)]) {
    stage.update(t);
    assert.deepEqual(cardOf(root), FOLDED, `at ${t}`);
  }
  // The words keep their buttons, with the dotted line under them.
  assert.deepEqual(all(one(root, '.lot-card'), 'button.term').map((el) => el.getAttribute('class').includes('term')), [true, true]);
  stage.update(0);
  assert.deepEqual(cardOf(root), UP, 'taken back before the talk');
});

test('a page of more columns keeps them, and so does a stage that is not told the width', () => {
  for (const options of [{ narrow: false }, { narrow: undefined }]) {
    const { root, stage, talk, end } = build(options);
    stage.render(1, true);
    for (const t of [0, talk(1), end(1)]) {
      stage.update(t);
      assert.deepEqual(cardOf(root), UP, `${options.narrow} at ${t}`);
    }
  }
});

test('a folded note opens on a press and shuts on the next, and a note that the viewer opened stays', () => {
  const { root, stage, talk } = build();
  stage.render(1, true);
  stage.update(0);
  stage.update(talk(1));
  const [tier] = all(one(root, '.lot-card'), 'button.term');
  tier.dispatch('click');
  assert.deepEqual(cardOf(root), { notes: 1, boxShut: false, expanded: ['true', 'false'] });
  tier.dispatch('click');
  assert.deepEqual(cardOf(root), FOLDED);

  // On lot 2 the tier has been explained: its note is shut until the viewer asks for it.
  stage.render(2, true);
  stage.update(0);
  assert.deepEqual(cardOf(root), { notes: 1, boxShut: false, expanded: ['false', 'true'] });
  all(one(root, '.lot-card'), 'button.term')[0].dispatch('click');
  stage.update(talk(2));
  assert.deepEqual(cardOf(root), { notes: 1, boxShut: false, expanded: ['true', 'false'] }, 'the one that was asked for');
});

test('a lot that is entered finished or half way keeps its notes until its card has been seen', () => {
  for (const [name, at] of [['finished', (b) => b.end(1)], ['half way', (b) => b.talk(1) + 3]]) {
    const built = build();
    const { root, stage, talk } = built;
    stage.render(1, true);
    stage.update(at(built));
    assert.deepEqual(cardOf(root), UP, name);
    stage.update(0);
    stage.update(talk(1));
    assert.deepEqual(cardOf(root), FOLDED, `${name}, then from the start`);
  }
});

test('a change of the lens draws the lot again and still knows that the card was seen', () => {
  const { root, stage, talk } = build();
  stage.render(1, true);
  stage.update(0);
  stage.update(talk(1));
  stage.render(1, false);
  stage.update(talk(1, false));
  assert.deepEqual(cardOf(root), FOLDED);
  // Another lot is another card: this one has not been seen.
  stage.render(2, false);
  stage.update(stage.durationOf(2, false));
  assert.equal(cardOf(root).notes, 1);
});

test('the card folds only where each note that came up by itself has had its time to be read', () => {
  const demo = indexReplay(loadNight('docs/demo/trial-d01-r1.json'));
  /** A stage of the demo night on a narrow page, and a lot watched from its start into the talk. */
  const watching = () => {
    const doc = new FakeDocument();
    const root = doc.createElement('main');
    const stage = createStage(doc, root, demo, { isNarrow: () => true });
    const watch = (lotNo, lens = true) => {
      stage.render(lotNo, lens);
      stage.update(0);
      stage.update(panelMoments(stage.scriptOf(lotNo, lens))[0]);
      return cardOf(root);
    };
    return { watch };
  };

  // From the start of the night every card folds: the reading pace gave its new notes their time.
  const night = watching();
  for (const lotNo of demo.lotNos) assert.equal(night.watch(lotNo).notes, 0, `lot ${lotNo}`);
  // The blind box is first met on lot 5, so a link to lot 10 brings its two notes up without time
  // to read them: they stay, also after the lens has drawn the lot again.
  const link = watching();
  assert.deepEqual(link.watch(10), UP);
  assert.deepEqual(link.watch(10, false), UP);
  // Lot 5 is where the night meets them, so a link to it folds them.
  assert.deepEqual(watching().watch(5), FOLDED);
  // Ahead from lot 1 to lot 8: the all-pay auction came up on lot 3, which was skipped.
  const skip = watching();
  assert.deepEqual(skip.watch(1), FOLDED);
  assert.deepEqual(skip.watch(8), { notes: 1, boxShut: false, expanded: ['false', 'true'] });
  // One note without its time keeps them all: the tier of lot 1 and the sealed format of lot 2.
  assert.deepEqual(watching().watch(2), UP);
});

test('the notes in the panel are left as they are, and the three-minute version too', () => {
  const { root, stage, talk } = build();
  stage.render(1, true);
  stage.update(0);
  const panelNotes = () => all(one(root, '.now'), '.note').filter((el) => !el.hasAttribute('hidden')).map(text);
  const pledge = panelNotes();
  assert.ok(pledge.includes(STR.notes.pledge), 'the pledge of the lot is explained in the panel');
  stage.update(talk(1));
  assert.deepEqual(panelNotes(), pledge);

  // The three-minute version brings up no note of its own, and keeps one that was opened.
  const recap = build();
  recap.stage.render(1, true, { recap: true });
  recap.stage.update(0);
  assert.equal(cardOf(recap.root).notes, 0);
  all(one(recap.root, '.lot-card'), 'button.term')[0].dispatch('click');
  recap.stage.update(recap.stage.recapScriptOf(1).beats[1].start + 1);
  assert.equal(cardOf(recap.root).notes, 1);
  // Its cards do not count as seen: they came without notes.
  const after = build();
  after.stage.render(1, true, { recap: true });
  after.stage.update(0);
  after.stage.render(1, true);
  after.stage.update(after.end(1));
  assert.deepEqual(cardOf(after.root), UP);
});

// ------------------------------------------------------------------------- on the page

const body = JSON.stringify(loadFixture(SEALED));
const launched = (options = {}) => ({
  search: '?replay=../tests/fixtures/replays/sealed_four_lots.json',
  fetchImpl: async (url) => ({ ok: true, status: 200, url, text: async () => body }),
  ...options,
});
const card = (page) => cardOf(page.el('lot-stage'));
const panel = (page) => one(page.el('lot-stage'), '.now');
const phase = (page) => panel(page).getAttribute('data-phase');
const next = (page) => one(page.el('lot-stage'), '.now-next');
const tap = (el) => el.dispatch('click');

/** Drag the bar to `t` seconds into a lot that lasts `length`. */
function drag(page, t, length) {
  page.el('scrub').value = String((t / length) * 1000);
  page.el('scrub').dispatch('input');
}

const scripts = build().stage;
const first = scripts.scriptOf(1, true);

test('turning the phone folds the notes and brings them back, also while nothing plays', () =>
  withPage(launched(), async (page) => {
    drag(page, first.beats[1].start + 1, first.duration);
    page.click('btn-play');
    page.run(0.1);
    assert.equal(page.pendingFrames, 0, 'paused');
    assert.deepEqual(card(page), UP, 'held wide');
    page.setNarrow(true);
    assert.deepEqual(card(page), FOLDED);
    page.setNarrow(false);
    assert.deepEqual(card(page), UP);
    assert.equal(page.pendingFrames, 0);
  }));

test('with reduced motion, after a pause on the next lot, and by the link of a highlight the notes stay up', async () => {
  await withPage(launched({ narrow: true, reducedMotion: true }), async (page) => {
    assert.deepEqual(card(page), UP, 'the lot is shown finished');
  });
  await withPage(launched({ narrow: true }), async (page) => {
    page.click('btn-play');
    page.click('btn-next');
    assert.equal(page.currentLot(), '2');
    assert.equal(card(page).notes, 1, 'lot 2 is shown finished');
  });
  // The first highlight of the night is a broken pledge: it lands in the bids of lot 1.
  await withPage(launched({ narrow: true, hash: `#/n/${NIGHT}/moment/1` }), async (page) => {
    assert.equal(phase(page), 'bid');
    assert.deepEqual(card(page), UP);
  });
});

test('playing on a narrow page folds the notes as the first line comes', () =>
  withPage(launched({ narrow: true }), async (page) => {
    assert.deepEqual(card(page), UP);
    for (let i = 0; i < 1000 && phase(page) === 'card'; i += 1) page.frame(100);
    assert.equal(phase(page), 'talk');
    assert.deepEqual(card(page), FOLDED);
  }));

// ------------------------------------------------------------------- bringing it into view

/**
 * Run `body` in a browser that can scroll an element into view. `body` gets the scrolls that were
 * asked for, each as the element asked for and, for the panel, its phase and the notes on the card
 * at that moment.
 */
async function withScrolling(body) {
  const calls = [];
  FakeElement.prototype.scrollIntoView = function scrollIntoView(how) {
    const lotCard = this.parentNode.querySelector('.lot-card');
    const notes = lotCard === null ? null : all(lotCard, '.note').filter((el) => !el.hasAttribute('hidden')).length;
    calls.push({ who: this.className.split(' ')[0], phase: this.getAttribute('data-phase'), notes, how: how.block });
  };
  FakeElement.prototype.getBoundingClientRect = () => ({ bottom: 500 });
  try {
    await body(calls);
  } finally {
    delete FakeElement.prototype.scrollIntoView;
    delete FakeElement.prototype.getBoundingClientRect;
  }
}

test('playing brings the panel into view when the talk begins and when the asking does, after the folding', () =>
  withScrolling((calls) =>
    withPage(launched({ narrow: true }), async (page) => {
      const at = () => calls.map((call) => call.phase);
      for (let i = 0; i < 1000 && phase(page) === 'card'; i += 1) {
        assert.deepEqual(at(), []);
        page.frame(100);
      }
      assert.deepEqual(calls, [{ who: 'now', phase: 'talk', notes: 0, how: 'nearest' }], 'folded first, then scrolled');
      for (let i = 0; i < 2000 && phase(page) === 'talk'; i += 1) page.frame(100);
      assert.equal(phase(page), 'bet');
      assert.deepEqual(at(), ['talk', 'bet'], 'once for the talk, not for each line, and once for the asking');
      for (let i = 0; i < 100; i += 1) page.frame(100);
      assert.equal(calls.length, 2);
    })));

test('the buttons of the panel bring it into view as they reach the talk and the asking', () =>
  withScrolling((calls) =>
    withPage(launched({ narrow: true }), async (page) => {
      page.click('btn-play');
      drag(page, 0, first.duration);
      assert.equal(text(next(page)), `${STR.now.toTalk} ›`);
      tap(next(page));
      assert.deepEqual(calls.map((call) => call.phase), ['talk']);
      // The lines of the talk go by without a scroll.
      while (text(next(page)) === `${STR.now.next} ›`) tap(next(page));
      assert.equal(calls.length, 1);
      assert.equal(text(next(page)), `${STR.guess.toGuess} ›`);
      tap(next(page));
      assert.deepEqual(calls.map((call) => call.phase), ['talk', 'bet']);
    })));

test('dragging the bar, changing the lot and turning the phone scroll nothing', () =>
  withScrolling((calls) =>
    withPage(launched(), async (page) => {
      page.click('btn-play');
      for (const t of [0, first.beats[1].start + 1, first.askAt + 1, 0, first.askAt + 1]) drag(page, t, first.duration);
      assert.equal(phase(page), 'bet');
      page.setNarrow(true);
      page.setNarrow(false);
      page.click('lens');
      page.click('btn-next');
      page.navigate(`#/n/${NIGHT}/lot/3`);
      page.click('btn-prev');
      assert.deepEqual(calls, []);
    })));

test('the panel is brought into view at the first line and at the asking, where the lot has them', () => {
  for (const lotNo of sealed.lotNos) {
    const script = scripts.scriptOf(lotNo, true);
    const expected = [script.beats.find((beat) => beat.kind === 'talk').start];
    if (script.askAt !== null) expected.push(script.askAt);
    assert.deepEqual(panelMoments(script), expected, `lot ${lotNo}`);
  }
  assert.equal(scripts.scriptOf(4, true).askAt, null, 'the lot of the question asks on a card of its own');
});

// ------------------------------------------------------------------- the link of a highlight

/**
 * As withScrolling, for what a link does: `body` gets the scrolls that were asked for, each as
 * the element and all that was asked of it, and the window as it can set it: its height, where
 * the panel begins and where the bids end on the screen (where the panel is taken to end too).
 */
async function withJumps(body) {
  const calls = [];
  const view = { height: 664, top: 100, bids: 500 };
  FakeElement.prototype.scrollIntoView = function scrollIntoView(how) {
    calls.push({ who: this.className.split(' ')[0], ...how });
  };
  FakeElement.prototype.getBoundingClientRect = () => ({ top: view.top, bottom: view.bids });
  Object.defineProperty(FakeElement.prototype, 'clientHeight', { configurable: true, get: () => view.height });
  try {
    await body(calls, view);
  } finally {
    delete FakeElement.prototype.scrollIntoView;
    delete FakeElement.prototype.getBoundingClientRect;
    delete FakeElement.prototype.clientHeight;
  }
}

const JUMP = { who: 'now', block: 'nearest', behavior: 'auto' };
const moment = (id) => `#/n/${NIGHT}/moment/${id}`;

test('the link of a highlight brings the panel onto the screen at once, wherever the window stood', () =>
  withJumps((calls, view) =>
    withPage(launched(), async (page) => {
      // Scrolled up by hand in lot 2, and the window below its bids.
      page.navigate(`#/n/${NIGHT}/lot/2`);
      wheel(page, -100);
      view.bids = -10;
      assert.deepEqual(calls, []);
      page.navigate(moment(3));
      assert.equal(page.currentLot(), '2');
      assert.deepEqual(calls.splice(0), [JUMP]);
      // The hand that went up is forgotten: the page scrolls by itself again in this lot.
      view.bids = 500;
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(calls.splice(0), [{ who: 'now', block: 'nearest', behavior: 'smooth' }]);
      // From the list of highlights, another part of the page, to another lot.
      page.navigate(`#/n/${NIGHT}/highlights`);
      view.bids = -10;
      page.navigate(moment(5));
      assert.equal(page.currentLot(), '3');
      assert.deepEqual(calls.splice(0), [JUMP]);
    })));

test('a panel above the window that does not fit is lined up by its top when a link brings it', () =>
  withJumps((calls, view) =>
    withPage(launched(), async (page) => {
      // From 400 above the window down to 500: 900, more than the window holds.
      view.top = -400;
      page.navigate(moment(3));
      assert.deepEqual(calls.splice(0), [{ ...JUMP, block: 'start' }]);
      // One that fits, above the window or not, and one below it are moved no further than needed.
      for (const [id, top] of [[5, -100], [3, 0], [5, 100], [3, 900]]) {
        view.top = top;
        page.navigate(moment(id));
        assert.deepEqual(calls.splice(0), [JUMP], `top at ${top}`);
      }
      // What the page does by itself, here at the hammer, is as before wherever the panel stands.
      for (const top of [-400, 100]) {
        view.top = top;
        page.navigate(moment(5));
        page.navigate(moment(3));
        calls.splice(0);
        assert.equal(toStop(page), 'hammer');
        assert.deepEqual(calls.splice(0), [{ who: 'now', block: 'nearest', behavior: 'smooth' }], `top at ${top}`);
      }
    })));

test('what a bar that stays at the top covers of the window does not count as room for the panel', () =>
  withJumps((calls, view) =>
    withPage(launched(), async (page) => {
      // The bar, 165 high, stays: the window shows 499 below it.
      globalThis.window.getComputedStyle = () => ({ position: 'sticky' });
      page.el('topbar').offsetHeight = 165;
      for (const [id, top, bids, block] of [
        [3, 100, 700, 'start'], // 600 high and begun under the bar
        [5, 200, 900, 'nearest'], // begun below the bar
        [3, -100, 300, 'nearest'], // 400 high, short enough to stand below it
        [5, -100, 500, 'start'], // 600 high and above the window
      ]) {
        Object.assign(view, { top, bids });
        page.navigate(moment(id));
        assert.deepEqual(calls.splice(0), [{ ...JUMP, block }], `${top} to ${bids}`);
      }
    })));

test('the link of a lot leaves the window where it is', () =>
  withJumps((calls) =>
    withPage(launched({ hash: `#/n/${NIGHT}/lot/2` }), async (page) => {
      page.navigate(`#/n/${NIGHT}/lot/3`);
      page.navigate(`#/n/${NIGHT}/highlights`);
      page.navigate(`#/n/${NIGHT}/lot/1`);
      assert.equal(page.currentLot(), '1');
      assert.deepEqual(calls, []);
    })));

test('a page that is opened by the link of a highlight brings the panel onto the screen', () =>
  withJumps((calls, view) => {
    view.bids = -10;
    return withPage(launched({ hash: moment(3) }), async (page) => {
      assert.equal(page.currentLot(), '2');
      assert.deepEqual(calls, [JUMP]);
    });
  }));

// ------------------------------------------------------------------- the viewer's own hand

const finger = (x, y) => ({ clientX: x, clientY: y });
/** A finger that comes down, goes `dx` to the right and `dy` down, and is lifted. */
function swipe(page, dx, dy) {
  page.send('touchstart', { touches: [finger(200, 500)] });
  page.send('touchmove', { touches: [finger(200 + dx, 500 + dy)] });
  page.send('touchend', { touches: [] });
}
const wheel = (page, deltaY, more = {}) => page.send('wheel', { deltaX: 0, deltaY, ...more });

/** A finger that comes down and is moved from point to point, each given from where it came down. */
function drawn(page, ...points) {
  page.send('touchstart', { touches: [finger(200, 500)] });
  for (const [dx, dy] of points) page.send('touchmove', { touches: [finger(200 + dx, 500 + dy)] });
  page.send('touchend', { touches: [] });
}

/** What scrolls the window up by hand, each by a name. */
const GOING_UP = [
  ['the wheel', (page) => wheel(page, -100)],
  ['the wheel a little', (page) => wheel(page, -3)],
  ['the wheel a little aslant', (page) => wheel(page, -40, { deltaX: 12 })],
  ['a finger that goes down', (page) => swipe(page, 0, 40)],
  ['a finger that goes down eleven pixels', (page) => swipe(page, 8, 11)],
  ['a finger that goes up and then down again', (page) => drawn(page, [0, -80], [0, -60])],
  ...['PageUp', 'Home', 'ArrowUp'].map((key) => [key, (page) => page.press(key)]),
  ['ArrowUp on a button', (page) => page.press('ArrowUp', { tagName: 'BUTTON' })],
];

/** What scrolls it down. */
const GOING_DOWN = [
  ['the wheel', (page) => wheel(page, 100)],
  ['a finger that goes up', (page) => swipe(page, 0, -40)],
  ['a finger that goes further up', (page) => drawn(page, [0, -30], [0, -90])],
  ...['PageDown', 'End', 'ArrowDown'].map((key) => [key, (page) => page.press(key)]),
];

/** And what scrolls it in neither direction. */
const NOT_A_SCROLL = [
  ['a tap', (page) => swipe(page, 0, 0)],
  ['a finger that goes ten pixels', (page) => swipe(page, 0, 10)],
  ['a swipe along the strip of lots', (page) => swipe(page, -150, 30)],
  ['a swipe along it that rises first', (page) => drawn(page, [-50, -8], [-150, 20])],
  ['two fingers', (page) => {
    page.send('touchstart', { touches: [finger(100, 500), finger(200, 500)] });
    page.send('touchmove', { touches: [finger(100, 600), finger(200, 600)] });
  }],
  ['the wheel sideways', (page) => wheel(page, -3, { deltaX: 100 })],
  ['the wheel that zooms', (page) => wheel(page, -100, { ctrlKey: true })],
  ['the wheel with Shift', (page) => wheel(page, -100, { shiftKey: true })],
  ['arrows on the progress bar', (page) => ['ArrowUp', 'Home', 'PageUp'].forEach((key) => page.press(key, { tagName: 'INPUT' }))],
  ['keys that do not scroll', (page) => ['a', 'Tab', 'Enter', 'Escape', 'Shift'].forEach((key) => page.press(key))],
];

/** Play on until the page stops, and say why it stopped. */
function toStop(page) {
  for (let i = 0; i < 2000 && !panel(page).hasAttribute('data-hold'); i += 1) page.frame(250);
  return panel(page).getAttribute('data-hold');
}

/** The phases in which the panel was brought into view since the last call. */
const taken = (calls) => calls.splice(0).map((call) => call.phase);

test('a viewer who has scrolled up is left there for the rest of the lot, the hammer too, and not in the next', async () => {
  for (const [name, hand] of GOING_UP) {
    await withScrolling((calls) =>
      withPage(launched({ narrow: true }), async (page) => {
        page.clickSpeed(4);
        hand(page);
        assert.equal(toStop(page), 'hammer', name);
        assert.deepEqual(calls, [], name);
        // Going on, the rest of the lot plays and the next one starts by itself.
        page.click('btn-play');
        for (let i = 0; i < 2000 && page.currentLot() === '1'; i += 1) page.frame(250);
        assert.equal(page.currentLot(), '2', name);
        assert.equal(toStop(page), 'hammer', name);
        assert.deepEqual(taken(calls), ['talk', 'bet', 'hammer'], name);
      }),
    );
  }
});

test('a tap, a swipe to the side, a finger that hardly moves and keys that do not scroll are no scroll', async () => {
  for (const [name, hand] of NOT_A_SCROLL) {
    await withScrolling((calls) =>
      withPage(launched({ narrow: true }), async (page) => {
        page.clickSpeed(4);
        hand(page);
        assert.equal(toStop(page), 'hammer', name);
        assert.deepEqual(taken(calls), ['talk', 'bet', 'hammer'], name);
      }),
    );
  }
});

test('a viewer who has only scrolled down, to the picture of the bids, is brought to the result at the hammer', async () => {
  for (const [name, hand] of GOING_DOWN) {
    await withScrolling((calls) =>
      withPage(launched({ narrow: true }), async (page) => {
        page.clickSpeed(4);
        hand(page);
        for (let i = 0; i < 2000 && phase(page) !== 'bid'; i += 1) page.frame(250);
        hand(page);
        assert.equal(toStop(page), 'hammer', name);
        assert.deepEqual(taken(calls), ['talk', 'bet', 'hammer'], name);
      }),
    );
  }
});

test('going down and then up leaves the window where the viewer put it', () =>
  withScrolling((calls) =>
    withPage(launched({ narrow: true }), async (page) => {
      page.clickSpeed(4);
      for (let i = 0; i < 2000 && phase(page) !== 'bid'; i += 1) page.frame(250);
      wheel(page, 300);
      wheel(page, -100);
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(taken(calls), ['talk', 'bet']);
    })));

test('the bar, the lens and the width give no scroll back within the lot; another lot and another night do', () =>
  withScrolling((calls) =>
    withPage(launched(), async (page) => {
      page.clickSpeed(4);
      wheel(page, -100);
      assert.equal(toStop(page), 'hammer');
      page.click('lens');
      page.click('lens');
      page.setNarrow(true);
      drag(page, 0, first.duration);
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(calls, []);
      // Back to a lot that was left is another visit. It has been seen, so nothing is asked.
      page.navigate(`#/n/${NIGHT}/lot/2`);
      page.click('btn-prev');
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(taken(calls), ['talk', 'hammer']);
      wheel(page, -100);
      await page.chooseFile({ size: body.length, text: async () => body });
      assert.equal(page.currentLot(), '1');
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(taken(calls), ['talk', 'bet', 'hammer']);
    })));

test('a hand on another part of the page is not a scroll of the lot', () =>
  withScrolling((calls) =>
    withPage(launched({ narrow: true }), async (page) => {
      page.clickSpeed(4);
      page.navigate(`#/n/${NIGHT}/awards`);
      wheel(page, -100);
      swipe(page, 0, 80);
      page.press('PageUp');
      page.navigate(`#/n/${NIGHT}/lot/1`);
      assert.equal(toStop(page), 'hammer');
      assert.deepEqual(taken(calls), ['talk', 'bet', 'hammer']);
    })));

test('after a scroll up neither the last question nor the ranking of the night takes the window', async () => {
  for (const deltaY of [null, 100, -100]) {
    await withScrolling((calls) =>
      withPage(launched({ narrow: true }), async (page) => {
        page.clickSpeed(4);
        page.navigate(`#/n/${NIGHT}/lot/4`);
        if (deltaY !== null) wheel(page, deltaY);
        assert.equal(toStop(page), 'guess');
        tap(one(page.el('lot-stage'), '.guess-skip'));
        assert.equal(toStop(page), 'hammer');
        page.click('btn-play');
        for (let i = 0; i < 2000 && page.pendingFrames > 0; i += 1) page.frame(250);
        assert.ok(one(page.el('lot-stage'), '.ranking'), 'the night is over');
        assert.deepEqual(calls.map((call) => call.who), deltaY === -100 ? [] : ['now', 'now', 'now', 'ranking'], `${deltaY}`);
      }),
    );
  }
});

test('the hand is followed by listeners that do not hold up the scrolling', () =>
  withPage(launched(), async (page) => {
    for (const type of ['wheel', 'touchstart', 'touchmove']) assert.deepEqual(page.listenerOptions(type), [{ passive: true }], type);
  }));

// -------------------------------------------------------------------------- the two widths

test('the script folds at the width where the style sheet turns the page into one column', () => {
  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  const blocks = [...css.matchAll(/^@media ([^{]+) \{\n(.*?)\n\}$/gms)];
  const oneColumn = blocks.filter(([, , rules]) => /^ {2}\.layout \{\n {4}grid-template-columns: minmax\(0, 1fr\);$/m.test(rules));
  assert.deepEqual(oneColumn.map(([, query]) => query), [ONE_COLUMN]);
});
