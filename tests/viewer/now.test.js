// The panel under the lot card that says what is going on now (ui/now.js), as the stage builds
// and updates it: what each phase of a lot shows, that one line shows at a time, what its
// buttons send, that nothing on it says how a lot ends before the hammer has fallen, and what
// the three-minute version leaves out.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { TIMING } from '../../viewer/anim/envelopes.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { FakeDocument } from './fake_dom.js';
import { CLOCKS, indexModel, MOCK, modelOf, REPO, SEALED, VIEWER } from './helpers.js';

const sealed = modelOf(SEALED);
const demo = indexModel(JSON.parse(readFileSync(`${REPO}docs/demo/trial-d01-r1.json`, 'utf8')));

function build(model = sealed, options = {}) {
  const sent = [];
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  const stage = createStage(doc, root, model, { act: (action) => sent.push(action), ...options });
  return { root, stage, sent };
}

const one = (root, selector) => root.querySelector(selector);
const all = (root, selector) => root.querySelectorAll(selector);
const text = (el) => el.textContent;
const panel = (root) => one(root, '.now');
const pending = (el) => el.classList.contains('is-pending');
/** The parts of the panel that take part in the layout. */
const parts = (root) => panel(root).children.filter((el) => !pending(el)).map((el) => el.className.split(' ')[1]);
const talkBeats = (script) => script.beats.filter((beat) => beat.kind === 'talk');

/** Times that cover a lot, closely spaced. */
function* times(script, step = 0.1) {
  for (let t = 0; t < script.duration; t += step) yield t;
  yield script.duration;
}

test('the panel shows the part of the lot that is going on: card, talk, bids, hammer', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  const at = (t, options) => {
    stage.update(t, options);
    return [panel(root).getAttribute('data-phase'), parts(root), panel(root).getAttribute('data-hold')];
  };
  assert.equal(panel(root).getAttribute('aria-label'), STR.now.label);
  assert.deepEqual(at(0), ['card', ['now-talk'], null], 'the first line is there, and the style sheet keeps it unseen');
  assert.deepEqual(at(talkBeats(script)[0].start), ['talk', ['now-talk'], null]);
  assert.deepEqual(at(script.bidStart + 1), ['bid', ['now-bid'], null]);
  assert.equal(text(one(root, '.now-doing')), text(one(root, '.bids .env-caption')), 'the sentence of the animation');
  assert.ok(text(one(root, '.now-doing')).length > 0);
  assert.deepEqual(at(script.stopAt, { hold: 'hammer' }), ['hammer', ['now-hammer'], 'hammer']);
  assert.equal(text(one(root, '.now-verdict .verdict-main')), text(one(root, '.bids .verdict-main')));
  assert.equal(at(script.stopAt)[2], null, 'no attribute without a hold');
});

test('on the lot card a sentence stands where the speaker will be, and everything else keeps its place unseen', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  stage.update(0);
  const soon = one(root, '.now-head .now-soon');
  assert.equal(soon.localName, 'p');
  assert.equal(text(soon), STR.now.soon);
  assert.equal(panel(root).getAttribute('data-phase'), 'card');
  assert.ok(!pending(soon) && !pending(one(root, '.now-talk')));
  // They are all built, so that they take their places: the style sheet keeps them unseen.
  for (const selector of ['.now-who', '.now-count', '.now-next', '.now-lines']) assert.equal(all(root, selector).length, 1, selector);
  for (const t of [talkBeats(script)[0].start, script.bidStart + 1, script.stopAt]) {
    stage.update(t);
    assert.ok(pending(soon), `${t}`);
  }
  stage.update(0);
  assert.ok(!pending(soon), 'back at the start');

  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  assert.match(css, /\.now\[data-phase='card'\] \.now-who,\s*\.now\[data-phase='card'\] \.now-count,\s*\.now\[data-phase='card'\] \.now-next,\s*\.now\[data-phase='card'\] \.now-lines\s*\{\s*visibility:\s*hidden;/);
  const size = (selector) => new RegExp(`\\n${selector} \\{[^}]*font-size: (\\d+)px`).exec(css)?.[1];
  assert.deepEqual([size('\\.now-soon'), size('\\.now-name')], ['17', '17']);
  assert.match(css, /\n\.now-soon \{[^}]*position: absolute;/, 'it takes no room of its own');

  const lot = sealed.lot(1);
  const quiet = { ...sealed, lot: (n) => (n === 1 ? { ...lot, talk: [], talk_order: [] } : sealed.lot(n)) };
  const silent = build(quiet);
  silent.stage.render(1, true);
  silent.stage.update(0);
  assert.equal(all(silent.root, '.now-soon').length, 0, 'a lot nobody spoke in has nothing to announce');
});

test('one line is current at a time, with its speaker, its place and the way to the next one', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  const talks = talkBeats(script);
  talks.forEach((beat, i) => {
    stage.update(beat.start + 0.01);
    const items = all(root, '.now-item');
    assert.deepEqual(items.map((item) => item.classList.contains('is-current')), items.map((_, k) => k === i));
    assert.equal(text(one(items[i], '.now-line')), sealed.lot(1).talk[i].text);
    const who = one(root, '.now-who');
    assert.ok(who.classList.contains(`seat-c${beat.seat}`));
    assert.equal(text(one(who, '.seat-no')), String(beat.seat));
    assert.equal(text(one(who, '.now-name')), sealed.codename(beat.seat));
    assert.equal(text(one(root, '.now-count')), STR.now.count(i + 1, talks.length));
    assert.equal(text(one(root, '.now-next')), `${i + 1 < talks.length ? STR.now.next : STR.now.toBids} ›`);
  });
  for (const t of times(script)) {
    stage.update(t);
    assert.ok(all(root, '.now-item.is-current').length <= 1, `${t}`);
  }
});

test('the thought under a line is held back until the line is read, and keeps its place', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const [beat] = talkBeats(stage.scriptOf(1)).filter((b) => b.thoughtAt !== null);
  const thoughts = () => all(one(root, '.now-item.is-current'), '.thought');
  stage.update(beat.thoughtAt - 0.01);
  assert.ok(thoughts().length > 0 && thoughts().every((el) => el.classList.contains('is-held') && !pending(el)));
  stage.update(beat.thoughtAt + 0.01);
  assert.ok(thoughts().every((el) => !el.classList.contains('is-held')));
});

test('the buttons send the action of the next line and of play; a page that listens to neither is fine', () => {
  const { root, stage, sent } = build();
  for (const [lotNo, label] of [[1, STR.now.go], [4, STR.now.goBox]]) {
    stage.render(lotNo, true);
    one(root, '.now-next').dispatch('click');
    one(root, '.now-go').dispatch('click');
    assert.equal(text(one(root, '.now-go')), label, `lot ${lotNo}`);
  }
  assert.deepEqual(sent, [{ type: 'line' }, { type: 'play' }, { type: 'line' }, { type: 'play' }]);
  const quiet = build(sealed, { act: undefined });
  quiet.stage.render(1, true);
  assert.doesNotThrow(() => one(quiet.root, '.now-go').dispatch('click'));
  assert.doesNotThrow(() => one(quiet.root, '.now-next').dispatch('click'));
});

test('the button to go on is there only while the page holds at the hammer', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  for (const t of times(script, 0.5)) {
    stage.update(t);
    assert.ok(pending(one(root, '.now-actions')), `${t}`);
  }
  stage.update(script.stopAt, { hold: 'hammer' });
  assert.ok(!pending(one(root, '.now-actions')));
});

test('before the hammer the panel holds no verdict, no box and no word of the host', () => {
  for (const name of [SEALED, CLOCKS, MOCK]) {
    const model = modelOf(name);
    const { root, stage } = build(model);
    for (const lotNo of model.lotNos) {
      stage.render(lotNo, true);
      const script = stage.scriptOf(lotNo);
      const [verdict, doing, host] = ['.now-verdict', '.now-doing', '.now-host .host-line'].map((selector) => one(root, selector));
      const before = [...times(script, 0.5)].filter((t) => t < script.hammerAt);
      for (const t of [...before, script.hammerAt - 0.001]) {
        stage.update(t);
        const where = `${name} lot ${lotNo} at ${t}`;
        assert.equal(verdict.children.length, 0, where);
        if (host !== null) assert.equal(text(host), '', where);
        assert.ok(!/拍得|流拍|开箱/.test(text(doing)), `${where}: ${text(doing)}`);
      }
    }
  }
});

test('the panel does not name the buyer of a Dutch clock before the hammer does', () => {
  const model = modelOf(CLOCKS);
  const { root, stage } = build(model);
  stage.render(2, true);
  const script = stage.scriptOf(2);
  // The clock comes to rest a moment before the hammer, and the animation says who bought.
  let rested = 0;
  for (const t of times(script, 0.02)) {
    if (t < script.bidStart || t >= script.hammerAt) continue;
    stage.update(t);
    const theirs = text(one(root, '.bids .env-caption'));
    const ours = text(one(root, '.now-doing'));
    if (!all(root, '.bids .dut-cell.is-stop').length) assert.equal(ours, theirs, `${t}`);
    else {
      rested += 1;
      assert.notEqual(ours, theirs, `${t}`);
      assert.match(ours, /^降到第/);
    }
  }
  assert.ok(rested > 0, 'the clock does rest before the hammer');
  stage.update(script.hammerAt + 0.02);
  assert.equal(text(one(root, '.now-doing')), text(one(root, '.bids .env-caption')));
});

test('between two envelopes the sentence of the last one stays, forwards and back, until the hammer falls', () => {
  let gaps = 0;
  for (const model of [sealed, demo]) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => l.format !== 'english' && l.format !== 'dutch')) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot);
      const from = script.bidStart + TIMING.intro;
      const moments = [];
      for (let t = from; t < script.hammerAt; t += 0.05) moments.push(t);
      // Looked up once: thousands of searches of the whole tree would take seconds.
      const caption = one(root, '.bids .env-caption');
      const doing = one(root, '.now-doing');
      const envelopes = all(root, '.bids .env');
      for (const t of [...moments, ...moments.toReversed()]) {
        stage.update(t);
        const where = `${model.night.id} lot ${lot.lot} at ${t}`;
        const sentence = text(caption);
        assert.notEqual(sentence, '', where);
        assert.equal(text(doing), sentence, where);
        const has = (name) => envelopes.some((el) => el.classList.contains(name));
        if (!has('is-opening') && has('is-open')) gaps += 1;
      }
      assert.ok(one(root, '.bids .env-caption') === caption && one(root, '.now-doing') === doing, 'the same nodes throughout');
      assert.ok(all(root, '.bids .env').every((el, i) => el === envelopes[i]), 'and the same envelopes');
    }
  }
  assert.ok(gaps > 0, 'the pauses between the envelopes were looked at');
});

test('an English lot has a sentence from its start to the hammer: the opening price stays until a seat leaves', () => {
  let opening = 0;
  for (const model of [modelOf(CLOCKS), demo]) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => l.format === 'english')) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot);
      const doing = one(root, '.now-doing');
      const log = all(root, '.eng-log-row');
      for (let t = script.bidStart; t < script.hammerAt; t += 0.05) {
        stage.update(t);
        const where = `${model.night.id} lot ${lot.lot} at ${t}`;
        assert.notEqual(text(doing), STR.now.bidding, where);
        if (/开始上涨/.test(text(doing))) {
          opening += 1;
          assert.ok(!log.some((row) => !pending(row) && /退出/.test(text(row))), `${where}: a seat has left`);
        }
      }
    }
  }
  assert.ok(opening > 0);
});

test('the host comes after the hammer and stays to the end; a blind box opens on the panel too', () => {
  const { root, stage } = build();
  stage.render(4, true);
  const script = stage.scriptOf(4);
  stage.update(script.stopAt, { hold: 'hammer' });
  assert.ok(pending(one(root, '.now-host')));
  assert.equal(all(root, '.now .reveal').length, 0);
  stage.update(script.resumeAt);
  assert.equal(all(root, '.now .reveal').length, 1);
  assert.ok(pending(one(root, '.now-host')), 'the box first, then the host');
  for (const t of [script.hostStart, script.duration]) {
    stage.update(t);
    assert.ok(!pending(one(root, '.now-host')), `${t}`);
    assert.equal(text(one(root, '.now-host .host-line')), sealed.lot(4).host);
  }
  assert.equal(panel(root).getAttribute('data-phase'), 'hammer');
});

test('without the lens the panel has no thought and no host', () => {
  const { root, stage } = build();
  stage.render(1, false);
  stage.update(stage.durationOf(1, false));
  assert.equal(all(root, '.now .thought').length, 0);
  assert.equal(all(root, '.now-host').length, 0);
  assert.equal(all(root, '.now .verdict-main').length, 1);
});

test('an all-pay lot asks for a taller panel, and the style sheet holds the room before the hammer', () => {
  const { root, stage } = build(demo);
  const long = [];
  for (const lot of demo.lots) {
    stage.render(lot.lot, true);
    if (panel(root).classList.contains('is-long')) long.push(lot.lot);
  }
  assert.deepEqual(long, demo.lots.filter((lot) => lot.format === 'all_pay').map((lot) => lot.lot));
  assert.ok(long.length > 0);

  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  assert.match(css, /\.now\[data-phase='bid'\],\s*\.now\[data-phase='hammer'\] \{\s*min-height: calc\(var\(--now-room\) \+ var\(--now-touch\)\);/);
  const set = (selector, name) => [...css.matchAll(new RegExp(`${selector} \\{[^}]*--now-${name}: (\\d+)px`, 'g'))].map((m) => Number(m[1]));
  assert.deepEqual(set('\\.now', 'room'), [132]);
  assert.deepEqual(set('\\.now\\.is-long', 'room'), [184]);
  // the lot of the question, with one line or two that say how the guess fared
  assert.deepEqual(set("\\.now\\[data-guessed='1'\\]", 'room'), [163]);
  assert.deepEqual(set("\\.now\\[data-guessed='2'\\]", 'room'), [186]);
  // what the button for a finger adds: with a mouse, with a finger, and on a phone
  assert.deepEqual(set('\\.now', 'touch'), [0, 13, 5]);
});

test('the three-minute version has the panel without buttons, host or thought', () => {
  const { root, stage } = build();
  stage.render(1, true, { recap: true });
  const script = stage.recapScriptOf(1);
  for (const selector of ['.now-next', '.now-actions', '.now-go', '.now-note', '.now-host', '.now .thought']) assert.equal(all(root, selector).length, 0, selector);
  stage.update(talkBeats(script)[0].start);
  assert.equal(panel(root).getAttribute('data-phase'), 'talk');
  assert.equal(text(one(root, '.now-item.is-current .now-line')), sealed.lot(1).talk[0].text);
  stage.update(script.duration);
  assert.equal(panel(root).getAttribute('data-phase'), 'hammer');
});

test('the first lot that stops explains the stop, and only that one', () => {
  const { root, stage } = build();
  const stopAt = (lotNo) => {
    stage.render(lotNo, true);
    stage.update(stage.scriptOf(lotNo).stopAt, { hold: 'hammer' });
    return !pending(one(root, '.now-note'));
  };
  stage.render(1, true);
  stage.update(stage.durationOf(1));
  assert.ok(pending(one(root, '.now-note')), 'nothing to explain without a stop');
  assert.equal(stopAt(2), true);
  assert.equal(text(one(root, '.now-note')), STR.now.note);
  assert.equal(stopAt(3), false);
  assert.equal(stopAt(1), false);
  assert.equal(stopAt(2), true, 'back on the lot that was explained');
});

test('a lot nobody spoke in shows the bids from the start', () => {
  const lot = sealed.lot(1);
  const quiet = { ...sealed, lot: (n) => (n === 1 ? { ...lot, talk: [], talk_order: [] } : sealed.lot(n)) };
  const { root, stage } = build(quiet);
  stage.render(1, true);
  stage.update(0);
  assert.deepEqual(parts(root), ['now-bid']);
  assert.equal(text(one(root, '.now-doing')), text(one(root, '.bids .env-caption')));
});

test('the stage brings the panel into view, unless the reader is already below the bids', () => {
  const calls = [];
  const show = (bottom, options) => {
    const { root, stage } = build(sealed, options);
    stage.showNow(); // nothing drawn yet
    stage.render(1, true);
    assert.doesNotThrow(() => stage.showNow(), 'a browser that cannot scroll an element into view');
    panel(root).scrollIntoView = (how) => calls.push(how);
    if (bottom !== null) one(root, '.bids').getBoundingClientRect = () => ({ bottom });
    stage.showNow();
  };
  show(400);
  show(null);
  show(0);
  show(-50);
  show(400, { reduceMotion: true });
  assert.deepEqual(calls, [
    { block: 'nearest', behavior: 'smooth' },
    { block: 'nearest', behavior: 'smooth' },
    { block: 'nearest', behavior: 'auto' },
  ]);
});
