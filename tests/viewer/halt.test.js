// Stopping at the hammer, on the real page. Playback stops there by itself and asks for no more
// frames; space, the play button and the button on the panel all go on; the switch in the
// controls turns the stops off; the three-minute version never stops; and the panel is brought
// into view for a reader who has not gone on past the bids.

import assert from 'node:assert/strict';
import test from 'node:test';

import { animationFor } from '../../viewer/anim/index.js';
import { clock } from '../../viewer/lib/format.js';
import { planRecap } from '../../viewer/lib/recap.js';
import { buildScript } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument, FakeElement } from './fake_dom.js';
import { loadFixture, modelOf, SEALED } from './helpers.js';

const NIGHT = 'fixture-sealed-0001';
const sealedText = JSON.stringify(loadFixture(SEALED));
const loaded = (options = {}) => ({
  search: '?replay=../tests/fixtures/replays/sealed_four_lots.json',
  fetchImpl: async (url) => ({ ok: true, status: 200, url, text: async () => sealedText }),
  ...options,
});

// The scripts the page plays the night by.
const sealed = modelOf(SEALED);
const paced = createStage(new FakeDocument(), new FakeDocument().createElement('main'), sealed);

const panel = (page) => page.el('lot-stage').querySelector('.now');
const held = (page) => panel(page)?.getAttribute('data-hold') === 'hammer';
const playLabel = (page) => page.text('btn-play');
/** The words of the time label at second t of a lot. */
const timeAt = (t, lot = 1, lens = true) => `${clock(t)} / ${clock(paced.durationOf(lot, lens))}`;
const PLAY = `▶ ${STR.controls.play}`;
const PAUSE = `⏸ ${STR.controls.pause}`;
const GO = `▶ ${STR.controls.go}`;

/** Play at the top speed until the page asks for no more frames. */
function toTheStop(page) {
  page.clickSpeed(4);
  for (let i = 0; i < 2000 && page.pendingFrames > 0; i += 1) page.frame(250);
}

test('playing stops at the hammer by itself, with the verdict on the panel and no frame pending', () =>
  withPage(loaded(), async (page) => {
    toTheStop(page);
    assert.equal(page.pendingFrames, 0);
    assert.equal(page.maxPending, 1);
    assert.equal(page.currentLot(), '1');
    assert.equal(held(page), true);
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1).stopAt));
    assert.equal(playLabel(page), GO);
    assert.equal(page.el('btn-play').getAttribute('aria-pressed'), 'false');
    const stage = page.el('lot-stage');
    assert.equal(panel(page).getAttribute('data-phase'), 'hammer');
    assert.ok(!stage.querySelector('.now-go').classList.contains('is-pending'));
    assert.ok(!stage.querySelector('.now-note').classList.contains('is-pending'), 'the first stop is explained');
    assert.ok(stage.querySelector('.now .verdict-main'));
  }));

const ways = {
  space: (page) => page.press(' '),
  'the play button': (page) => page.click('btn-play'),
  'the button on the panel': (page) => page.el('lot-stage').querySelector('.now-go').dispatch('click'),
};

for (const [name, goOn] of Object.entries(ways)) {
  test(`${name} goes on from the stop, at the next new thing, with one clock`, () =>
    withPage(loaded(), async (page) => {
      toTheStop(page);
      goOn(page);
      assert.equal(page.pendingFrames, 1);
      assert.equal(page.maxPending, 1);
      assert.equal(held(page), false);
      assert.equal(playLabel(page), PAUSE);
      assert.equal(page.text('time'), timeAt(paced.scriptOf(1).resumeAt));
      assert.ok(!page.el('lot-stage').querySelector('.now-host').classList.contains('is-pending'), 'the host has his say');
      page.watch(1);
      assert.equal(page.pendingFrames, 1);
    }));
}

test('a night stops once at every hammer and once at its question, and ends complete', () =>
  withPage(loaded(), async (page) => {
    page.clickSpeed(4);
    const stops = [];
    const asked = [];
    for (let i = 0; i < 2000; i += 1) {
      if (page.pendingFrames === 0) {
        if (held(page)) stops.push(page.currentLot());
        else if (panel(page)?.getAttribute('data-hold') === 'guess') asked.push(page.currentLot());
        else break;
        page.click('btn-play');
      }
      page.frame(250);
    }
    assert.deepEqual(stops, ['1', '2', '3', '4']);
    assert.deepEqual(asked, ['4'], 'the blind box asks before its bids are opened');
    assert.equal(page.pendingFrames, 0);
    assert.equal(page.text('time'), timeAt(paced.durationOf(4), 4));
    assert.equal(playLabel(page), PLAY);
  }));

test('the switch says whether the hammer stops the page; without the stops the night plays through', () =>
  withPage(loaded(), async (page) => {
    const halt = page.el('halt');
    assert.equal(halt.hidden, false);
    assert.equal(halt.textContent, `● ${STR.controls.halt}`);
    assert.equal(halt.getAttribute('aria-checked'), 'true');
    page.click('halt');
    assert.equal(halt.textContent, `○ ${STR.controls.halt}`);
    assert.equal(halt.getAttribute('aria-checked'), 'false');
    page.clickSpeed(4);
    let asked = 0;
    for (let i = 0; i < 2000 && page.pendingFrames > 0; i += 1) {
      page.frame(250);
      assert.equal(held(page), false);
      // The question stops the page whatever the switch says.
      if (panel(page)?.getAttribute('data-hold') === 'guess') {
        asked += 1;
        page.click('btn-play');
      }
    }
    assert.equal(asked, 1);
    assert.equal(page.currentLot(), '4');
    assert.equal(page.text('time'), timeAt(paced.durationOf(4), 4));
    page.click('halt');
    assert.equal(halt.getAttribute('aria-checked'), 'true');
  }));

test('switching the stops off while stopped goes on', () =>
  withPage(loaded(), async (page) => {
    toTheStop(page);
    page.click('halt');
    assert.equal(page.pendingFrames, 1);
    assert.equal(page.maxPending, 1);
    assert.equal(held(page), false);
    assert.equal(playLabel(page), PAUSE);
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1).resumeAt));
  }));

test('switching the lens while stopped stays stopped at the hammer of the other side', () =>
  withPage(loaded(), async (page) => {
    toTheStop(page);
    page.click('lens');
    assert.equal(held(page), true);
    assert.equal(page.pendingFrames, 0);
    assert.equal(playLabel(page), GO);
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1, false).stopAt, 1, false));
    assert.ok(page.el('lot-stage').querySelector('.now .verdict-main'));
    page.click('lens');
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1).stopAt));
    assert.equal(held(page), true);
  }));

test('going to another lot from a stop plays it, and the stop is explained only on the first one', () =>
  withPage(loaded(), async (page) => {
    toTheStop(page);
    page.click('btn-next');
    assert.equal(page.currentLot(), '2');
    assert.equal(held(page), false);
    assert.equal(page.pendingFrames, 1);
    toTheStop(page);
    assert.equal(held(page), true);
    assert.ok(page.el('lot-stage').querySelector('.now-note').classList.contains('is-pending'));
  }));

test('the next line button of the panel steps through the talk', () =>
  withPage(loaded(), async (page) => {
    const next = () => page.el('lot-stage').querySelector('.now-next').dispatch('click');
    const talks = paced.scriptOf(1).beats.filter((beat) => beat.kind === 'talk');
    next();
    assert.equal(page.text('time'), timeAt(talks[0].start));
    next();
    assert.equal(page.text('time'), timeAt(talks[1].start));
    assert.equal(page.pendingFrames, 1, 'still playing, one clock');
    assert.equal(page.maxPending, 1);
    for (let i = 2; i <= talks.length; i += 1) next();
    assert.equal(panel(page).getAttribute('data-phase'), 'bet', 'after the last line the audience is asked');
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1).askAt));
    next();
    assert.equal(panel(page).getAttribute('data-phase'), 'bid');
    assert.equal(page.text('time'), timeAt(paced.scriptOf(1).bidStart));
  }));

test('the three-minute version has no switch, never stops and lasts as long as it did', () =>
  withPage(loaded(), async (page) => {
    // The plan made of the scripts of the default pace, which has no reading time in it.
    const plain = (lotNo) => {
      const lot = sealed.lot(lotNo);
      return buildScript(lot, animationFor(lot.format).duration(lot));
    };
    const plan = planRecap(sealed, plain);
    page.navigate(`#/n/${NIGHT}/recap`);
    assert.equal(page.el('halt').hidden, true);
    const total = () => page.text('time').split(' / ')[1];
    assert.equal(total(), clock(plan.length));
    const stage = page.el('lot-stage');
    for (const selector of ['.now-next', '.now-go', '.now-host', '.now .thought']) assert.equal(stage.querySelectorAll(selector).length, 0, selector);
    page.clickSpeed(4);
    for (let i = 0; i < 2000 && page.pendingFrames > 0; i += 1) {
      page.frame(250);
      assert.equal(held(page), false);
    }
    assert.equal(page.text('time'), `${clock(plan.length)} / ${clock(plan.length)}`);
    page.navigate(`#/n/${NIGHT}/lot/2`);
    assert.equal(page.el('halt').hidden, false);
  }));

/**
 * Run `body` in a browser that can scroll an element into view, with the bids ending `bottom`
 * pixels below the top of the window. `body` gets the list of the scrolls that were asked for.
 */
async function withScrolling(bottom, body) {
  const calls = [];
  FakeElement.prototype.scrollIntoView = function scrollIntoView(how) {
    calls.push([this.className.split(' ')[0], how]);
  };
  FakeElement.prototype.getBoundingClientRect = () => ({ bottom });
  try {
    await body(calls);
  } finally {
    delete FakeElement.prototype.scrollIntoView;
    delete FakeElement.prototype.getBoundingClientRect;
  }
}

test('a stop brings the panel into view, once', () =>
  withScrolling(300, (calls) =>
    withPage(loaded(), async (page) => {
      toTheStop(page);
      // On the way there the talk and the asking begin, which do the same (phone.test.js).
      const glide = ['now', { block: 'nearest', behavior: 'smooth' }];
      assert.deepEqual(calls, [glide, glide, glide]);
      page.click('lens');
      page.click('lens');
      assert.equal(calls.length, 3, 'staying stopped asks for nothing');
      page.click('btn-play');
      assert.equal(calls.length, 3);
      toTheStop(page);
      assert.equal(calls.length, 6, 'the talk, the asking and the hammer of the next lot');
    })));

test('a reader who has gone on past the bids is left there', () =>
  withScrolling(-10, (calls) =>
    withPage(loaded(), async (page) => {
      toTheStop(page);
      assert.equal(held(page), true);
      assert.deepEqual(calls, []);
    })));

test('with reduced motion the panel is brought into view without a glide', () =>
  withScrolling(300, (calls) =>
    withPage(loaded({ reducedMotion: true }), async (page) => {
      page.el('scrub').value = '0';
      page.el('scrub').dispatch('input');
      page.click('btn-play');
      toTheStop(page);
      // The talk and the hammer: the lot was shown finished, so nothing is asked about it.
      const jump = ['now', { block: 'nearest', behavior: 'auto' }];
      assert.deepEqual(calls, [jump, jump]);
    })));
