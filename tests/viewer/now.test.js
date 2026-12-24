// The panel under the lot card that says what is going on now (ui/now.js), as the stage builds
// and updates it: what each phase of a lot shows, that one line shows at a time, what its
// buttons send, what stands beside a bid, that nothing on it says how a lot ends before the
// hammer has fallen, and what the three-minute version leaves out.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { layout as englishLayout } from '../../viewer/anim/english.js';
import { envelopeOrder, layout } from '../../viewer/anim/envelopes.js';
import { cardsLine, lensFor } from '../../viewer/lib/lens.js';
import { glancesOf } from '../../viewer/lib/lines.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { FakeDocument } from './fake_dom.js';
import { CLOCKS, fixture, indexModel, loadNight, MOCK, modelOf, NIGHTS, SEALED, VIEWER } from './helpers.js';

const sealed = modelOf(SEALED);
const demo = indexModel(loadNight('docs/demo/trial-d01-r1.json'));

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
const parts = (root) => panel(root).children.filter((el) => !pending(el)).map((el) => el.className.split(' ')[0]);
/** The parts of the head that are on it, its right side taken apart. */
const headParts = (root) =>
  one(root, '.now-head')
    .children.flatMap((el) => (el.classList.contains('now-side') ? el.children : [el]))
    .filter((el) => !pending(el))
    .map((el) => el.className.split(' ').findLast((name) => name.startsWith('now-')));
const talkBeats = (script) => script.beats.filter((beat) => beat.kind === 'talk');

/** Times that cover a lot, closely spaced. */
function* times(script, step = 0.1) {
  for (let t = 0; t < script.duration; t += step) yield t;
  yield script.duration;
}

test('the panel shows the part of the lot that is going on: card, talk, asking, bids, hammer', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  const at = (t, options) => {
    stage.update(t, options);
    return [panel(root).getAttribute('data-phase'), parts(root), panel(root).getAttribute('data-hold')];
  };
  assert.equal(panel(root).getAttribute('aria-label'), STR.now.label);
  assert.deepEqual(at(0), ['card', ['now-head', 'now-lines'], null], 'the lines are there, and none of them shows yet');
  assert.deepEqual(at(talkBeats(script)[0].start), ['talk', ['now-head', 'now-lines'], null]);
  assert.deepEqual(at(script.askAt), ['bet', ['now-head', 'now-bet'], null]);
  assert.deepEqual(at(script.bidStart + 1), ['bid', ['now-head', 'now-lines'], null]);
  assert.equal(text(one(root, '.now-lead')), text(one(root, '.bids .env-caption')), 'the sentence of the animation');
  assert.ok(text(one(root, '.now-lead')).length > 0);
  assert.deepEqual(at(script.stopAt, { hold: 'hammer' }), ['hammer', ['now-head', 'now-hammer'], 'hammer']);
  assert.equal(text(one(root, '.now-lead')), STR.now.hammer);
  assert.equal(text(one(root, '.now-verdict .verdict-main')), text(one(root, '.bids .verdict-main')));
  assert.equal(at(script.stopAt)[2], null, 'no attribute without a hold');
});

test('the head of each phase holds what that phase needs, the main button last on the right', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  const at = (t, options) => {
    stage.update(t, options);
    return headParts(root);
  };
  assert.deepEqual(at(0), ['now-lead', 'now-next'], 'on the lot card too');
  assert.deepEqual(at(talkBeats(script)[0].start), ['now-who', 'now-cards', 'now-count', 'now-next']);
  assert.deepEqual(at(script.askAt), ['now-lead', 'now-next']);
  assert.deepEqual(at(script.askAt, { bets: { 2: 3 }, shown: { 2: 'hammer' } }), ['now-lead', 'now-count', 'now-next'], 'once a pick counts');
  assert.equal(text(one(root, '.now-count')), STR.bet.tally(sealed.lot(2).hammer.winner === 3 ? 1 : 0, 1));
  assert.deepEqual(at(script.bidStart + 1), ['now-lead'], 'before the first envelope');
  const opening = script.bidStart + 1.2 + 0.01;
  assert.deepEqual(at(opening), ['now-who', 'now-num', 'now-cards', 'now-count']);
  assert.deepEqual(at(script.stopAt), ['now-lead'], 'without the hold the hammer needs no button');
  assert.deepEqual(at(script.stopAt, { hold: 'hammer' }), ['now-lead', 'now-go']);
  stage.render(1, false);
  stage.update(talkBeats(stage.scriptOf(1, false))[0].start);
  assert.deepEqual(headParts(root), ['now-who', 'now-count', 'now-next'], 'without the lens nothing of the hole cards');
});

test('on the lot card a sentence stands where the speaker will be, and the lines keep their place unseen', () => {
  const { root, stage } = build();
  stage.render(1, true);
  const script = stage.scriptOf(1);
  stage.update(0);
  const lead = one(root, '.now-head .now-lead');
  assert.equal(lead.localName, 'p');
  assert.equal(text(lead), STR.now.soon);
  assert.equal(panel(root).getAttribute('data-phase'), 'card');
  assert.equal(all(root, '.now-item').length, sealed.lot(1).talk.length);
  assert.equal(all(root, '.now-item.is-current').length, 0, 'they are all there, so that they take their places');
  for (const t of [talkBeats(script)[0].start, script.bidStart + 2, script.stopAt]) {
    stage.update(t);
    assert.notEqual(text(lead), STR.now.soon, `${t}`);
  }
  stage.update(0);
  assert.equal(text(lead), STR.now.soon, 'back at the start');

  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  assert.match(css, /\n\.now-item:not\(\.is-current\) \{\s*visibility:\s*hidden;/);

  const lot = sealed.lot(1);
  const quiet = { ...sealed, lot: (n) => (n === 1 ? { ...lot, talk: [], talk_order: [] } : sealed.lot(n)) };
  const silent = build(quiet);
  silent.stage.render(1, true);
  silent.stage.update(0);
  assert.notEqual(text(one(silent.root, '.now-lead')), STR.now.soon, 'a lot nobody spoke in has nothing to announce');
});

test('one line is current at a time, with its speaker, its cards, its place and the way on', () => {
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
    assert.equal(text(one(root, '.now-cards')), cardsLine(lensFor(sealed, beat.seat, 1)));
    assert.equal(text(one(root, '.now-count')), STR.now.count(i + 1, talks.length));
    assert.equal(text(one(root, '.now-next')), `${i + 1 < talks.length ? STR.now.next : STR.guess.toGuess} ›`, 'the last one leads to the asking');
    stage.update(beat.start + 0.01, { shown: { 1: 'bids' } });
    assert.equal(text(one(root, '.now-next')), `${i + 1 < talks.length ? STR.now.next : STR.now.toBids} ›`, 'a lot that was shown goes to the bids');
  });
  for (const t of times(script)) {
    stage.update(t);
    assert.ok(all(root, '.now-item.is-current').length <= 1, `${t}`);
  }
});

test('the buttons send the action of the next line and of play; a page that listens to neither is fine', () => {
  const { root, stage, sent } = build();
  for (const [lotNo, label] of [[1, STR.now.go], [4, STR.now.goBox]]) {
    stage.render(lotNo, true);
    one(root, '.now-next').dispatch('click');
    one(root, '.now-go').dispatch('click');
    assert.equal(text(one(root, '.now-go')), `${label} ›`, `lot ${lotNo}`);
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
    assert.ok(pending(one(root, '.now-go')), `${t}`);
  }
  stage.update(script.stopAt, { hold: 'hammer' });
  assert.ok(!pending(one(root, '.now-go')));
});

test('before the hammer the panel holds no verdict, no box and no word of the host', () => {
  for (const name of [SEALED, CLOCKS, MOCK]) {
    const model = modelOf(name);
    const { root, stage } = build(model);
    for (const lotNo of model.lotNos) {
      stage.render(lotNo, true);
      const script = stage.scriptOf(lotNo);
      const [verdict, lead, host] = ['.now-verdict', '.now-lead', '.now-host .host-line'].map((selector) => one(root, selector));
      const before = [...times(script, 0.5)].filter((t) => t < script.hammerAt);
      for (const t of [...before, script.hammerAt - 0.001]) {
        stage.update(t);
        const where = `${name} lot ${lotNo} at ${t}`;
        assert.equal(verdict.children.length, 0, where);
        if (host !== null) assert.equal(text(host), '', where);
        assert.ok(!/拍得|流拍|开箱/.test(text(lead)), `${where}: ${text(lead)}`);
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
    const ours = text(one(root, '.now-lead'));
    assert.ok(pending(one(root, '.now-who')), 'no seat is put up on a Dutch clock');
    if (!all(root, '.bids .dut-cell.is-stop').length) assert.equal(ours, theirs, `${t}`);
    else {
      rested += 1;
      assert.notEqual(ours, theirs, `${t}`);
      assert.match(ours, /^降到第/);
    }
  }
  assert.ok(rested > 0, 'the clock does rest before the hammer');
});

test('between two envelopes the seat opened last stays with its bid, forwards and back, until the hammer falls', () => {
  let gaps = 0;
  for (const model of [sealed, demo]) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => l.format !== 'english' && l.format !== 'dutch')) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot);
      const rows = envelopeOrder(lot);
      const nothings = rows.filter((row) => row.bid === 0).length;
      const moments = [];
      for (let t = script.bidStart + 1.2 + 0.001; t < script.hammerAt; t += 0.05) moments.push(t);
      // Looked up once: thousands of searches of the whole tree would take seconds.
      const envelopes = all(root, '.bids .env');
      const [who, num, count, zeros] = ['.now-who', '.now-num', '.now-count', '.now-zeros'].map((selector) => one(root, selector));
      for (const t of [...moments, ...moments.toReversed()]) {
        stage.update(t);
        const where = `${model.night.id} lot ${lot.lot} at ${t}`;
        const opened = envelopes.filter((el) => !el.classList.contains('is-sealed')).length;
        const row = rows[opened - 1];
        if (nothings > 1 && opened <= nothings) {
          assert.equal(opened, nothings, `${where}: they open together`);
          assert.ok(pending(who) && pending(num), where);
          assert.equal(zeros.children.length, nothings, where);
        } else {
          assert.equal(text(one(who, '.seat-no')), String(row.seat), where);
          assert.ok(row.status === 'ok' ? text(num) === STR.now.bid(row.bid) : text(num) !== '', `${where}: ${text(num)}`);
          assert.equal(zeros.children.length, 0, where);
        }
        assert.equal(text(count), STR.now.sealed(rows.length - opened), where);
        if (!envelopes.some((el) => el.classList.contains('is-opening'))) gaps += 1;
      }
      assert.ok(one(root, '.now-who') === who && one(root, '.now-num') === num, 'the same nodes throughout');
    }
  }
  assert.ok(gaps > 0, 'the pauses between the envelopes were looked at');
});

test('an English lot shows the opening price until a seat leaves, then the seat that left last', () => {
  let opening = 0;
  let exits = 0;
  for (const model of [modelOf(CLOCKS), demo]) {
    const { root, stage } = build(model);
    for (const lot of model.lots.filter((l) => l.format === 'english')) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot);
      const lead = one(root, '.now-lead');
      const log = all(root, '.eng-log-row');
      for (let t = script.bidStart; t < script.hammerAt; t += 0.05) {
        stage.update(t);
        const where = `${model.night.id} lot ${lot.lot} at ${t}`;
        const left = log.filter((row) => !pending(row) && /退出/.test(text(row)));
        if (pending(one(root, '.now-who'))) {
          assert.notEqual(text(lead), STR.now.bidding, where);
          assert.equal(left.length, 0, `${where}: a seat has left`);
          if (/开始上涨/.test(text(lead))) opening += 1;
        } else {
          exits += 1;
          const seat = Number(text(one(root, '.now-who .seat-no')));
          assert.match(text(left.at(-1)), new RegExp(`^${seat} 号`), where);
          assert.match(text(one(root, '.now-num')), /退出$/, where);
          assert.ok(pending(lead), where);
        }
      }
    }
  }
  assert.ok(opening > 0 && exits > 0);
});

test('while an English lot is bid, the line over the words gives the price of the bar, with and without motion', () => {
  const words = new Set();
  let lots = 0;
  let moments = 0;
  for (const path of NIGHTS) {
    const model = indexModel(loadNight(path));
    for (const lot of model.lots.filter((l) => l.format === 'english')) {
      lots += 1;
      const { start } = englishLayout(lot);
      for (const reduceMotion of [false, true]) {
        const { root, stage } = build(model, { reduceMotion });
        stage.render(lot.lot, true);
        const script = stage.scriptOf(lot.lot);
        const line = one(root, '.now-price');
        const [word, num, bar] = [one(line, 'span'), one(line, 'strong'), one(root, '.eng-price-num')];
        assert.equal(line.localName, 'p');
        assert.ok(!line.hasAttribute('aria-live'), 'the bar below says it to a screen reader');
        for (let i = 0; i < 120; i += 1) {
          stage.update(script.bidStart + ((script.hammerAt - script.bidStart) * i) / 120);
          const where = `${model.night.id} lot ${lot.lot} at step ${i}${reduceMotion ? ', reduced motion' : ''}`;
          assert.equal(panel(root).getAttribute('data-phase'), 'bid', where);
          assert.ok(!pending(line), where);
          assert.equal(text(num), text(bar), where);
          assert.equal(text(word), Number(text(num)) === start ? STR.now.opening : STR.now.rising, where);
          assert.deepEqual(parts(root).slice(0, 2), ['now-head', 'now-price'], `${where}: over the words`);
          words.add(text(word));
          moments += 1;
        }
      }
    }
  }
  assert.equal(lots, 14, 'two English lots in each of the seven nights');
  assert.ok(moments > 3000, `${moments} moments`);
  assert.deepEqual([...words].sort(), [STR.now.opening, STR.now.rising].sort());
});

test('the price line is up only during the bids, it is left empty outside them, and no other format has it', () => {
  for (const path of NIGHTS) {
    const model = indexModel(loadNight(path));
    const { root, stage } = build(model);
    for (const lot of model.lots) {
      stage.render(lot.lot, true);
      if (lot.format !== 'english') {
        assert.equal(all(root, '.now-price').length, 0, `lot ${lot.lot} is ${lot.format}`);
        continue;
      }
      const script = stage.scriptOf(lot.lot);
      const line = one(root, '.now-price');
      const absent = (t, what) => {
        stage.update(t);
        assert.ok(pending(line), `${model.night.id} lot ${lot.lot} ${what} at ${t}`);
        assert.equal(text(line).trim(), '', `${model.night.id} lot ${lot.lot} ${what} at ${t}`);
      };
      absent(0, 'on the card');
      for (const beat of talkBeats(script)) absent(beat.start, 'in the talk');
      assert.notEqual(script.askAt, null, 'the lot asks who takes it');
      absent(script.askAt, 'in the asking');
      absent(script.hammerAt, 'at the hammer');
      absent(script.duration, 'at the end');
      stage.update(script.bidStart + 1);
      assert.ok(!pending(line), 'and back in the bids');
      absent(talkBeats(script)[0].start, 'dragged back');
    }
  }
});

test('the three-minute version has the price line too', () => {
  const lot = demo.lots.find((l) => l.format === 'english');
  const { root, stage } = build(demo);
  stage.render(lot.lot, true, { recap: true });
  const script = stage.recapScriptOf(lot.lot);
  const line = one(root, '.now-price');
  stage.update(script.bidStart);
  assert.equal(text(line), `${STR.now.opening} ${englishLayout(lot).start}`);
  stage.update(script.hammerAt - 0.001);
  assert.equal(text(line), `${STR.now.rising} ${text(one(root, '.eng-price-num'))}`);
  stage.update(script.duration);
  assert.ok(pending(line));
});

test('the price line keeps one height on one row, with its figure in figures of one width', () => {
  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  const rule = /\n\.now-price \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(rule, /line-height: 32px;/);
  assert.match(rule, /white-space: nowrap;/);
  assert.match(/\n\.now-price strong \{([^}]*)\}/.exec(css)?.[1] ?? '', /font-variant-numeric: tabular-nums;/);
});

test('on a narrow screen the head of an English lot keeps two rows through the bids, so the price does not move', () => {
  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  const narrow = /@media \(max-width: 560px\) \{\s*\.now\.has-price\[data-phase='bid'\] \.now-head \{\s*min-height: 56px;/;
  assert.match(css, narrow);
  const { root, stage } = build(demo);
  for (const lot of demo.lots) {
    stage.render(lot.lot, true);
    assert.equal(panel(root).classList.contains('has-price'), lot.format === 'english', `lot ${lot.lot}`);
    assert.ok(panel(root).classList.contains('has-bet'), 'and the room of the asking stays as it was');
  }
});

test('a bid the budget held down, and no bid at all, are told under the lens only', () => {
  // One seat without a bid at a time: two or more bids of nothing open together, and then the
  // panel is on no single one of them.
  for (const [reason, word] of [['timeout', STR.bids.abstain], ['budget_aborted', STR.bids.muted]]) {
    const raw = fixture(SEALED);
    const lot1 = raw.timeline[0];
    const [clamped, , silent] = lot1.actions.filter((a) => a.phase === 'sealed');
    Object.assign(clamped, { status: 'clamped', raw_value: 999 });
    Object.assign(silent, { status: 'abstain', reason, value: null });
    assert.equal(lot1.hammer.bids[silent.seat], 0);
    const model = indexModel(raw);
    const shown = (lens) => {
      const { root, stage } = build(model);
      stage.render(1, lens);
      const script = stage.scriptOf(1, lens);
      const found = new Map();
      for (let t = script.bidStart; t < script.hammerAt; t += 0.05) {
        stage.update(t);
        if (!pending(one(root, '.now-who'))) found.set(Number(text(one(root, '.now-who .seat-no'))), text(one(root, '.now-num')));
      }
      return found;
    };
    const lit = shown(true);
    assert.equal(lit.get(clamped.seat), STR.bids.clamped(999, lot1.hammer.bids[clamped.seat]));
    assert.equal(lit.get(silent.seat), STR.now.why(word, STR.bids.reasons[reason]));
    const dark = shown(false);
    for (const seat of [clamped.seat, silent.seat]) assert.equal(dark.get(seat), STR.now.bid(lot1.hammer.bids[seat]));
  }
});

test('bids of nothing that open together: their seats stand on the panel, then and only then', () => {
  const night = indexModel(loadNight('seasons/s1/s1-d01-r5/replay.json'));
  const lot = night.lot(8); // seven of its eight bids are nothing
  const rows = envelopeOrder(lot);
  const seats = rows.filter((row) => row.bid === 0).map((row) => row.seat).sort((a, b) => a - b);
  assert.equal(seats.length, 7);
  const plan = layout(lot, glancesOf(night, lot));
  for (const lens of [true, false]) {
    const { root, stage } = build(night);
    stage.render(8, lens);
    const script = stage.scriptOf(8, lens);
    const zeros = one(root, '.now-zeros');
    const nothingSaid = (t) => {
      stage.update(t);
      assert.ok(pending(zeros) && zeros.children.length === 0, `${lens} at ${t}`);
      for (const words of [STR.now.zeros(7), STR.bids.openingZeros(7)]) assert.ok(!text(root).includes(words), `${lens} at ${t}: ${words}`);
    };
    for (const t of [0, script.askAt, script.bidStart, script.bidStart + 1.19]) nothingSaid(t);
    const open = script.bidStart + 1.2 + 0.01;
    for (const t of [open, open + 1.5]) {
      stage.update(t);
      assert.equal(panel(root).getAttribute('data-phase'), 'bid');
      assert.deepEqual(parts(root), ['now-head', 'now-lines']);
      assert.deepEqual(headParts(root), ['now-lead', 'now-count'], 'no seat, no number and no cards of one seat');
      assert.equal(text(one(root, '.now-lead')), STR.now.zeros(7));
      assert.equal(text(one(root, '.now-count')), STR.now.sealed(1));
      assert.ok(!pending(zeros));
      assert.deepEqual(
        zeros.children.map((el) => [el.className, text(one(el, '.seat-no')), text(one(el, 'strong'))]),
        seats.map((seat) => [`now-zero seat-c${seat}`, String(seat), night.codename(seat)]),
      );
      assert.equal(all(root, '.now-item.is-current').length, 0, 'nothing that was said');
      assert.equal(text(one(root, '.bids .env-caption')), STR.bids.openingZeros(7));
      assert.equal(all(root, '.bids .env.is-sealed').length, 1);
    }
    stage.update(script.bidStart + plan.openStart(7) + 0.01);
    assert.ok(pending(zeros) && zeros.children.length === 0, 'the last envelope is opened on its own');
    assert.equal(text(one(root, '.now-who .seat-no')), String(rows.at(-1).seat));
    assert.equal(text(one(root, '.now-num')), STR.now.bid(rows.at(-1).bid));
    assert.equal(all(root, '.now-item.is-current').length, 1);
    stage.update(open);
    assert.equal(zeros.children.length, 7, 'back to them');
    nothingSaid(script.bidStart + 1.19);
    stage.update(script.hammerAt + 0.1);
    assert.ok(pending(zeros) && zeros.children.length === 0, 'the hammer');
  }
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

test('a line of the host that uses a word for a figure is followed by what the word means', () => {
  const [excess, regret] = STR.stage.hostTerms.map(({ means }) => means);
  for (const [host, means] of [
    ['多花20块拿下甜品，超额收益-40', [excess]],
    ['超额收益-14、后悔值40', [excess, regret]],
    ['后悔值 9', [regret]],
    ['这一锤落得干脆。', []],
  ]) {
    const raw = fixture(SEALED);
    raw.timeline.find((lot) => lot.lot === 1).host = host;
    const { root, stage } = build(indexModel(raw));
    stage.render(1, true);
    const script = stage.scriptOf(1);
    stage.update(script.stopAt, { hold: 'hammer' });
    for (const note of all(root, '.now-host .host-note')) assert.equal(text(note), '', 'nothing before the line of the host');
    stage.update(script.duration);
    assert.equal(text(one(root, '.now-host .host-line')), host);
    assert.deepEqual(all(root, '.now-host .host-note').map(text), means.length === 0 ? [] : [means.join('')], host);
    // The section at the foot of the page has them too, above the note on when the host wrote.
    assert.deepEqual(all(root, '.host .host-note').map(text), [...means, STR.lens.hostNote], host);
  }
});

test('at the hammer the lens adds what the lot did to its winner and to the missions, not a moment before', () => {
  const facts = (root) => all(root, '.now-facts p').map((el) => [el.className, text(el)]);
  const cases = [
    // [night, lot, lines under the verdict]
    [sealed, 1, [['now-gain is-plus', '估值 91，付 74，赚 17'], ['now-mission', `4 号「${sealed.codename(4)}」的收藏任务完成了，集齐 1 件「甜品」，任务分 +150。`]]],
    [sealed, 2, [['now-gain is-minus', '估值 64，付 158，亏 94'], ['now-mission', `2 号「${sealed.codename(2)}」的托儿任务砸了，东西被自己买下。`]]],
    [sealed, 4, []], // a blind box: nobody has a value of its own for it
    [demo, 4, [['now-gain is-plus', '估值 99，付 95，赚 4'], ['now-mission', `3 号「${demo.codename(3)}」的托儿任务完成了，成交价 95 到了 95，买家不是自己，任务分 +150。`]]],
    [modelOf(MOCK), 11, [['now-gain', '估值 171，付 171，不赚不亏'], ['now-mission', `4 号「${modelOf(MOCK).codename(4)}」的托儿任务没成，成交价 171 没到 190。`]]],
  ];
  for (const [model, lotNo, lines] of cases) {
    const { root, stage } = build(model);
    stage.render(lotNo, true);
    const script = stage.scriptOf(lotNo);
    let fell = false;
    for (const t of [...times(script), script.stopAt, script.askAt ?? 0]) {
      stage.update(t);
      const over = panel(root).getAttribute('data-phase') === 'hammer';
      fell ||= over;
      assert.deepEqual(facts(root), over ? lines : [], `lot ${lotNo} at ${t}`);
      assert.equal(pending(one(root, '.now-facts')), !over || lines.length === 0, `lot ${lotNo} at ${t}`);
    }
    assert.ok(fell, `lot ${lotNo} came to its hammer`);
    stage.render(lotNo, false);
    stage.update(stage.durationOf(lotNo, false));
    assert.equal(panel(root).getAttribute('data-phase'), 'hammer');
    assert.deepEqual(facts(root), [], `lot ${lotNo} without the lens`);
  }
});

test('while a price falls the panel lists the seats, shut, with the pick marked, and nobody is named', () => {
  const { root, sent, stage } = build(modelOf(CLOCKS));
  for (const lens of [true, false]) {
    stage.render(2, lens);
    const script = stage.scriptOf(2, lens);
    const box = one(root, '.now-bet');
    const buttons = all(root, 'button.bet');
    const seat = Number(buttons[1].getAttribute('data-seat'));
    let falling = 0;
    for (const t of times(script)) {
      stage.update(t, { bets: { 2: seat } });
      const phase = panel(root).getAttribute('data-phase');
      assert.equal(pending(box), phase !== 'bet' && phase !== 'bid', `${phase} at ${t}`);
      assert.deepEqual(buttons.map((el) => el.hasAttribute('disabled')), buttons.map(() => phase !== 'bet'), `${phase} at ${t}`);
      if (phase !== 'bid') continue;
      falling += 1;
      assert.deepEqual(buttons.filter((el) => el.getAttribute('aria-pressed') === 'true'), [buttons[1]]);
      assert.ok(pending(one(root, '.now-lines')), 'the seats stand where the lines were');
      assert.ok(pending(one(root, '.now-mine')), 'the marked seat says it');
      assert.ok(pending(one(root, '.now-who')), 'nobody is named');
    }
    assert.ok(falling > 10, `${falling} frames of the falling price`);
  }
  assert.deepEqual(sent, []);
});

test('without the lens the panel has nothing written in private, no cards and no host', () => {
  const { root, stage } = build();
  stage.render(1, false);
  stage.update(stage.durationOf(1, false));
  for (const selector of ['.now .thought', '.now-mind', '.now-host']) assert.equal(all(root, selector).length, 0, selector);
  assert.equal(all(root, '.now .verdict-main').length, 1);
});

test('the panel keeps one height through the talk, the asking and the bids on a wide screen', () => {
  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  // After the hammer the panel may grow past it, but the same height is the least there too. The
  // card of the big question is taller by itself, and the three minutes ask nothing.
  const kept = /\.now\.has-bet:not\(\[data-phase='ask'\]\) \{\s*min-height: (\d+)(?:px)?;/g;
  const heights = [...css.matchAll(kept)].map((match) => Number(match[1]));
  assert.equal(heights.length, 2, 'once for the wide screen, once taken back for the narrow one');
  assert.ok(heights[0] > 0 && heights[1] === 0, heights.join());
  const narrow = /@media \(max-width: 860px\) \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
  assert.equal([...narrow.matchAll(kept)].length, 1, 'the narrow screen has no least height');
  assert.ok(!/\.now[^{]*\{[^}]*(?<![\w-])(?:max-)?height: \d/.test(css), 'nothing keeps the panel from growing');
});

test('the three-minute version has the panel without buttons, asking, private words or host', () => {
  const { root, stage } = build();
  stage.render(1, true, { recap: true });
  const script = stage.recapScriptOf(1);
  for (const selector of ['.now-next', '.now-go', '.now-note', '.now-host', '.now-bet', '.now-mind']) assert.equal(all(root, selector).length, 0, selector);
  assert.ok(!panel(root).classList.contains('has-bet'), 'and it keeps no room for the asking');
  stage.update(talkBeats(script)[0].start);
  assert.equal(panel(root).getAttribute('data-phase'), 'talk');
  assert.equal(text(one(root, '.now-item.is-current .now-line')), sealed.lot(1).talk[0].text);
  stage.update(script.bidStart + 1.2 + 0.01);
  assert.equal(panel(root).getAttribute('data-phase'), 'bid');
  assert.ok(!pending(one(root, '.now-num')), 'the bids are put up beside the words there too');
  stage.update(script.duration);
  assert.equal(panel(root).getAttribute('data-phase'), 'hammer');
});

test('the note on the open lens promises no plan in the three-minute version, which never tells one', () => {
  const { root, stage } = build();
  const note = (lens, options) => {
    stage.render(1, lens, options);
    return text(one(root, '.lens-note'));
  };
  assert.equal(note(true, { recap: true }), '底牌镜头已开。各座位的估值、剩余预算和秘密任务现在就能看，当时怎么想，等落槌以后再看。');
  assert.equal(note(true), STR.lens.on);
  assert.ok(STR.lens.on.includes('打算花多少'));
  assert.equal(note(false, { recap: true }), STR.lens.off);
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
  // Both ways to the switch are written, and the style sheet shows the one that the window has.
  assert.deepEqual(one(root, '.now-note').childNodes.map((span) => [span.className, text(span)]), [['wide-only', STR.now.note], ['phone-only', STR.now.notePhone]]);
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
  assert.deepEqual(parts(root), ['now-head']);
  assert.equal(text(one(root, '.now-lead')), text(one(root, '.bids .env-caption')));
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
