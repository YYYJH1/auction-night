// The running earnings beside the lot card and the ranking of the night, as the page draws them:
// on the stage, under the last lot and on the awards page, through the real app.js.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { indexReplay } from '../../viewer/lib/replay.js';
import { formatHash, formatPageHash } from '../../viewer/lib/route.js';
import { STR } from '../../viewer/lib/strings.js';
import { mountAwards } from '../../viewer/ui/awards.js';
import { mountRanking } from '../../viewer/ui/ranking.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { attributeValues, FakeDocument, serialize, tagNames } from './fake_dom.js';
import { CLOCKS, fixture, loadFixture, modelOf, PAYLOADS, poison, SEALED, VIEWER } from './helpers.js';

const MINUS = '\u2212';
const sealed = modelOf(SEALED);
const clocks = modelOf(CLOCKS);
const all = (root, selector) => root.querySelectorAll(selector);
const one = (root, selector) => root.querySelector(selector);
const text = (el) => el.textContent;

/** The sealed night after `change` has been applied to the file. */
function changed(change) {
  const raw = fixture(SEALED);
  change(raw);
  return indexReplay(raw);
}

function build(model, options) {
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  return { doc, root, stage: createStage(doc, root, model, options) };
}

const values = (root) => all(root, '.standing-value').map(text);
const marked = (root, name) => all(root, `.standing.${name}`).map((el) => Number(el.getAttribute('data-seat')));
const parts = (root) => root.children.map((child) => child.className.split(' ')[0]);
const ranks = (root) => all(root, '.rank-row').map((tr) => tr.children.map(text));

/** Times from the start of a lot to its end, close enough to see every beat of the bidding. */
function* times(stage, lotNo, lens = true) {
  const end = stage.durationOf(lotNo, lens);
  for (let t = 0; t < end; t += 0.05) yield t;
  yield end;
}

// ----------------------------------------------------------------- the standings on the stage

test('the standings sit beside the lot card: one cell for each seat, in seat order, with its code name', () => {
  const { root, stage } = build(sealed);
  stage.render(1, true);
  const top = one(root, '.lot-top');
  assert.deepEqual(parts(top), ['lot-card', 'standings']);
  assert.ok(top.classList.contains('has-standings'));
  const box = one(root, '.standings');
  assert.equal(box.localName, 'section');
  assert.equal(box.getAttribute('aria-label'), STR.standings.title);
  assert.equal(text(one(box, '.section-title')), '目前盈余');
  assert.equal(all(box, 'ol .standing').length, 6);
  assert.deepEqual(all(box, '.standing').map((el) => el.getAttribute('data-seat')), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(all(box, '.standing-name').map(text), ['鲸落', '阿铁', '小满', '拾光', '老实人', '经济学家']);
  assert.deepEqual(all(box, '.seat-no').map(text), ['1', '2', '3', '4', '5', '6']);
});

test('before the hammer the figures are those of the lots before, after it they take the lot in', () => {
  const { root, stage } = build(sealed);
  stage.render(3, true);
  stage.update(0);
  assert.deepEqual(values(root), ['0', `${MINUS}94`, '0', '+17', '0', '0']);
  assert.deepEqual([marked(root, 'is-plus'), marked(root, 'is-minus')], [[4], [2]]);
  assert.deepEqual([marked(root, 'is-lead'), marked(root, 'is-moved')], [[4], []]);
  stage.update(stage.durationOf(3));
  assert.deepEqual(values(root), [`${MINUS}35`, `${MINUS}114`, '+33', '+17', `${MINUS}52`, `${MINUS}3`]);
  assert.deepEqual([marked(root, 'is-plus'), marked(root, 'is-minus')], [[3, 4], [1, 2, 5, 6]]);
  assert.deepEqual([marked(root, 'is-lead'), marked(root, 'is-moved')], [[3], [1, 2, 3, 5, 6]]);
});

test('the leaders carry a word for those who do not see the mark, and nobody else does', () => {
  const { root, stage } = build(sealed);
  stage.render(1, true);
  stage.update(0);
  assert.deepEqual(marked(root, 'is-lead'), [], 'every figure is 0');
  assert.ok(!text(root).includes(STR.standings.lead));
  stage.update(stage.durationOf(1));
  const said = all(root, '.standing').map((el) => text(one(el, '.visually-hidden')));
  assert.deepEqual(said, ['', '', '', '领先', '', '']);
});

test('seats that tie for the highest figure all lead', () => {
  const tied = changed((raw) => (raw.reveal.values['3']['3'] = 72));
  const { root, stage } = build(tied);
  stage.render(3, true);
  stage.update(stage.durationOf(3));
  assert.deepEqual(values(root).filter((v) => v === '+17'), ['+17', '+17']);
  assert.deepEqual(marked(root, 'is-lead'), [3, 4]);
  assert.equal(all(root, '.standing .visually-hidden').filter((el) => text(el) === STR.standings.lead).length, 2);
});

test('the figures change at the hammer and not before, and a Dutch clock that has rested has not hammered yet', () => {
  for (const [model, lotNo] of [[sealed, 1], [sealed, 3], [clocks, 1], [clocks, 2]]) {
    const { root, stage } = build(model);
    stage.render(lotNo, true);
    stage.update(0);
    const before = values(root);
    let held = 0;
    for (const t of times(stage, lotNo)) {
      stage.update(t);
      const hammered = one(root, '.bids .verdict-main') !== null;
      assert.equal(values(root).join() === before.join(), !hammered, `lot ${lotNo} at ${t.toFixed(2)}`);
      if (!hammered) held += 1;
    }
    assert.ok(held > 0);
  }
});

test('a blind box that was sold shows nothing in the figures until it is opened', () => {
  const { root, stage } = build(sealed);
  stage.render(4, true);
  stage.update(0);
  const before = values(root);
  let between = 0;
  for (const t of times(stage, 4)) {
    stage.update(t);
    const opened = one(root, '.bids .reveal') !== null;
    assert.equal(values(root).join() === before.join(), !opened, `at ${t.toFixed(2)}`);
    if (!opened && one(root, '.bids .verdict-main') !== null) between += 1;
    if (!opened) assert.deepEqual(marked(root, 'is-moved'), []);
  }
  assert.ok(between > 0, 'the hammer has fallen and the box is still shut for a while');
  assert.deepEqual(values(root), [`${MINUS}35`, `${MINUS}114`, '+19', '+17', `${MINUS}52`, `${MINUS}3`]);
});

test('an unsold blind box counts its payments at the hammer', () => {
  const model = changed((raw) => Object.assign(raw.timeline[3].hammer, { winner: null, unsold: true, payments: { 5: 9 } }));
  const { root, stage } = build(model);
  stage.render(4, true);
  stage.update(stage.durationOf(4));
  assert.equal(values(root)[4], `${MINUS}61`);
  assert.deepEqual(marked(root, 'is-moved'), [5]);
});

test('dragging back and forth gives the same standings as playing straight to that time', () => {
  for (const lotNo of [3, 4]) {
    const a = build(sealed);
    const b = build(sealed);
    a.stage.render(lotNo, true);
    b.stage.render(lotNo, true);
    const end = a.stage.durationOf(lotNo);
    for (const share of [1, 0, 0.99, 0.2]) a.stage.update(end * share);
    b.stage.update(end * 0.2);
    const picture = (view) => serialize(one(view.root, '.standings'), { canonical: true });
    assert.equal(picture(a), picture(b), `lot ${lotNo}, before the hammer again`);
    a.stage.update(end);
    b.stage.update(end);
    assert.equal(picture(a), picture(b), `lot ${lotNo}, at the end again`);
  }
});

test('with the lens off there are no standings, and the three-minute version has them with it on', () => {
  const { root, stage } = build(sealed);
  stage.render(2, false);
  stage.update(stage.durationOf(2, false));
  assert.equal(all(root, '.standings').length, 0);
  assert.deepEqual(parts(one(root, '.lot-top')), ['lot-card']);
  assert.ok(!one(root, '.lot-top').classList.contains('has-standings'));
  stage.render(2, true, { recap: true });
  stage.update(stage.durationOf(2));
  assert.equal(all(root, '.standings .standing').length, 6);
  stage.render(2, false, { recap: true });
  assert.equal(all(root, '.standings').length, 0);
});

test('a total that cannot be worked out is a dash, with no colour and no lead', () => {
  const missing = changed((raw) => delete raw.reveal.values['4']['1']);
  const { root, stage } = build(missing);
  stage.render(1, true);
  stage.update(stage.durationOf(1));
  assert.deepEqual(values(root), ['0', '0', '0', '—', '0', '0']);
  assert.deepEqual([marked(root, 'is-plus'), marked(root, 'is-minus'), marked(root, 'is-lead')], [[], [], []]);
  assert.deepEqual(marked(root, 'is-moved'), [4], 'the figure went from 0 to unknown');
  stage.render(2, true);
  stage.update(stage.durationOf(2));
  assert.equal(values(root)[3], '—');
  assert.deepEqual(marked(root, 'is-moved'), [2], 'a dash that stays a dash has not moved');
});

// ------------------------------------------------------------------- the ranking on the stage

test('the ranking is written under the last lot once it has played out, and taken away on the way back', () => {
  for (const lens of [true, false]) {
    const { root, stage } = build(sealed);
    stage.render(4, lens);
    const end = stage.durationOf(4, lens);
    for (const t of [0, end * 0.5, end - 0.01]) {
      stage.update(t);
      assert.equal(all(root, '.ranking').length, 0, `lens ${lens} at ${t}`);
      assert.equal(all(root, 'table.rank-table').length, 0);
    }
    stage.update(end);
    assert.equal(all(root, '.ranking').length, 1, `lens ${lens}`);
    assert.deepEqual(parts(root).slice(0, 3), ['lot-top', 'finale', 'now'], 'under the lot card, above the panel');
    assert.ok(!one(root, '.finale').classList.contains('is-pending'));
    stage.update(end);
    assert.equal(all(root, '.ranking').length, 1, 'written once');
    stage.update(end - 0.5);
    assert.equal(all(root, '.ranking').length, 0, 'taken away again');
    assert.ok(one(root, '.finale').classList.contains('is-pending'), 'and takes no room');
    stage.update(end);
    assert.equal(all(root, '.ranking').length, 1);
  }
});

test('the ranking under the last lot counts the picks of the reader, the one on that lot too', () => {
  const { root, stage } = build(sealed);
  stage.render(4, true);
  const end = stage.durationOf(4);
  stage.update(end);
  assert.equal(all(root, '.rank-tally').length, 0, 'nothing was picked');
  stage.update(end - 0.5);
  const bets = { 1: sealed.lot(1).hammer.winner, 2: sealed.lot(2).hammer.winner === 1 ? 2 : 1 };
  const guess = { lot: 4, status: 'answered', seat: sealed.lot(4).hammer.winner, band: null };
  stage.update(end, { bets, shown: { 1: 'hammer', 2: 'hammer', 4: 'hammer' }, guess });
  assert.equal(text(one(root, '.rank-tally')), '你今晚猜了 3 件，猜中 2 件。');
});

test('no other lot has the ranking, nor the three-minute version', () => {
  const { root, stage } = build(sealed);
  for (const lotNo of [1, 2, 3]) {
    stage.render(lotNo, true);
    stage.update(stage.durationOf(lotNo));
    assert.equal(all(root, '.ranking').length, 0, `lot ${lotNo}`);
    assert.equal(all(root, '.finale').length, 0);
  }
  for (const lens of [true, false]) {
    stage.render(4, lens, { recap: true });
    stage.update(1e6);
    assert.equal(all(root, '.ranking').length, 0, `recap, lens ${lens}`);
  }
});

test('the last lot that was played closes the night, even when lots were announced after it', () => {
  const short = changed((raw) => (raw.timeline = raw.timeline.slice(0, 2)));
  const { root, stage } = build(short);
  stage.render(2, true);
  stage.update(stage.durationOf(2));
  assert.equal(all(root, '.ranking').length, 1);
});

test('a replay that ranks nobody has no ranking and no place for one', () => {
  for (const change of [(raw) => delete raw.scores, (raw) => raw.scores.forEach((score) => delete score.rank_tonight)]) {
    const model = changed(change);
    const { root, stage } = build(model);
    stage.render(4, true);
    stage.update(stage.durationOf(4));
    assert.equal(all(root, '.ranking').length, 0);
    assert.equal(all(root, '.finale').length, 0);
    const doc = new FakeDocument();
    const parent = doc.createElement('div');
    assert.equal(mountRanking(doc, parent, model), null);
    assert.equal(parent.childNodes.length, 0, 'nothing is put on the page');
  }
});

// -------------------------------------------------------------------------- the ranking table

/** The ranking of a model on its own. */
function ranking(model, options) {
  const doc = new FakeDocument();
  const parent = doc.createElement('div');
  mountRanking(doc, parent, model, options);
  return parent;
}

test('the table goes by rank, with the bots below it and the losses with their sign', () => {
  const root = ranking(sealed);
  const box = one(root, '.ranking');
  assert.equal(box.getAttribute('aria-label'), STR.ranking.title);
  assert.equal(text(one(box, '.section-title')), '今晚名次');
  assert.deepEqual(all(box, 'thead th').map(text), ['名次', '座位', '盈余', '任务分', '总分']);
  assert.ok(all(box, 'thead th').every((th) => th.getAttribute('scope') === 'col'));
  assert.deepEqual(ranks(box), [
    ['第 1 名', '3小满', '+19', '+150', '+169'],
    ['第 2 名', '4拾光', '+17', '+150', '+167'],
    ['第 3 名', '1鲸落', `${MINUS}35`, '0', `${MINUS}35`],
    ['第 4 名', '2阿铁', `${MINUS}114`, '0', `${MINUS}114`],
    ['不排名', '5老实人', `${MINUS}52`, '0', `${MINUS}52`],
    ['不排名', '6经济学家', `${MINUS}3`, '0', `${MINUS}3`],
  ]);
  assert.deepEqual(all(box, '.rank-row.is-first').map((tr) => tr.getAttribute('data-seat')), ['3']);
  assert.deepEqual(all(box, '.rank-row.is-unranked').map((tr) => tr.getAttribute('data-seat')), ['5', '6']);
  assert.equal(text(one(box, '.rank-note')), '盈余是拍到的东西值多少，减去付了多少。完成秘密任务另外加分。规则机器人不参加排名。');
  assert.equal(all(box, '.rank-tally').length, 0);
});

test('seats that share a rank are listed by seat, and every first place stands out', () => {
  const tied = changed((raw) => {
    raw.scores[0].rank_tonight = 1;
    raw.scores[1].rank_tonight = 2;
  });
  const root = ranking(tied);
  assert.deepEqual(ranks(root).slice(0, 4).map((row) => row.slice(0, 2)), [['第 1 名', '1鲸落'], ['第 1 名', '3小满'], ['第 2 名', '2阿铁'], ['第 2 名', '4拾光']]);
  assert.deepEqual(all(root, '.rank-row.is-first').map((tr) => tr.getAttribute('data-seat')), ['1', '3']);
});

test('a surplus that the replay does not give is a dash', () => {
  const root = ranking(changed((raw) => delete raw.scores[2].surplus));
  assert.deepEqual(ranks(root)[0], ['第 1 名', '3小满', '—', '+150', '+169']);
});

test('the guesses of the reader are told only when there were any', () => {
  assert.equal(text(one(ranking(sealed, { tally: { hits: 2, total: 5 } }), '.rank-tally')), '你今晚猜了 5 件，猜中 2 件。');
  assert.equal(text(one(ranking(sealed, { tally: { hits: 0, total: 1 } }), '.rank-tally')), '你今晚猜了 1 件，猜中 0 件。');
  for (const tally of [{ hits: 0, total: 0 }, null, undefined]) assert.equal(all(ranking(sealed, { tally }), '.rank-tally').length, 0);
});

test('the sentence about a winner says what it made, what it lost, or that it came out even', () => {
  assert.equal(STR.standings.gain(180, 113, 67), '估值 180，付 113，赚 67');
  assert.equal(STR.standings.gain(101, 149, -48), '估值 101，付 149，亏 48');
  assert.equal(STR.standings.gain(160, 160, 0), '估值 160，付 160，不赚不亏');
});

// ------------------------------------------------------------------- coming into view

/** A stage whose elements note every call to scrollIntoView. */
function watched(options) {
  const doc = new FakeDocument();
  const calls = [];
  const create = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = create(tag);
    el.scrollIntoView = (how) => calls.push([el.className, how]);
    return el;
  };
  const root = doc.createElement('main');
  return { root, stage: createStage(doc, root, sealed, options), calls };
}

test('a lot that ends before the reader brings the ranking into view, once, and smoothly', () => {
  const { stage, calls } = watched();
  stage.render(4, true);
  const end = stage.durationOf(4);
  stage.update(end - 1);
  stage.update(end);
  stage.update(end);
  assert.deepEqual(calls, [['ranking', { block: 'nearest', behavior: 'smooth' }]]);
});

test('with reduced motion it comes into view without a glide', () => {
  const { stage, calls } = watched({ reduceMotion: true });
  stage.render(4, true);
  stage.update(0);
  stage.update(stage.durationOf(4));
  assert.deepEqual(calls, [['ranking', { block: 'nearest', behavior: 'auto' }]]);
});

test('a lot drawn already over leaves the page where it is, and so does a reader below the bids', () => {
  const drawn = watched();
  drawn.stage.render(4, true);
  drawn.stage.update(drawn.stage.durationOf(4));
  assert.equal(all(drawn.root, '.ranking').length, 1);
  assert.deepEqual(drawn.calls, []);
  const below = watched();
  below.stage.render(4, true);
  below.stage.update(0);
  one(below.root, '.bids').getBoundingClientRect = () => ({ bottom: -40 });
  below.stage.update(below.stage.durationOf(4));
  assert.equal(all(below.root, '.ranking').length, 1);
  assert.deepEqual(below.calls, []);
});

// ---------------------------------------------------------------------------- the style sheet

test('below 860 px the standings come after the panel by order alone, and the DOM keeps its order', () => {
  const css = readFileSync(new URL('style.css', `file://${VIEWER}`), 'utf8');
  const start = css.lastIndexOf('@media (max-width: 860px) {');
  const narrow = css.slice(start, css.indexOf('\n}\n', start));
  assert.match(narrow, /\.lot-top,\s*\.lot-top\.has-standings\s*\{\s*display:\s*contents;/);
  const order = (selector) => Number(narrow.match(new RegExp(`\\n  ${selector.replaceAll('.', '\\.')}(?:,\\n  [.\\w-]+)*\\s*\\{[^}]*(?<![\\w-])order:\\s*(-\\d+)`))?.[1]);
  const [card, finale, now, standings] = ['.lot-card', '.finale', '.now', '.standings'].map(order);
  assert.ok(card < finale && finale <= now && now < standings && standings < 0, `${card} ${finale} ${now} ${standings}`);
  assert.match(css, /\.standings-list\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
});

// ------------------------------------------------------------------------- the awards page

const NIGHT = sealed.night.id;
const fileOf = (raw) => {
  const body = typeof raw === 'string' ? raw : JSON.stringify(raw);
  return { size: body.length, text: async () => body };
};
const awardsHash = formatPageHash(NIGHT, 'awards');
const onPage = (page, selector) => all(page.el('page'), selector);
const open = (page) => onPage(page, 'button.gate-open')[0].dispatch('click');

test('until the night has been watched the awards page holds a gate in place of the ranking, then the ranking', () =>
  withPage({}, async (page) => {
    await page.chooseFile(fileOf(loadFixture(SEALED)));
    page.navigate(awardsHash);
    assert.deepEqual(parts(page.el('page')), ['gate', 'awards'], 'at the top of the page');
    const gate = onPage(page, '.gate')[0];
    assert.equal(gate.getAttribute('aria-label'), '今晚名次先不写');
    assert.equal(text(one(gate, '.section-title')), '今晚名次先不写');
    assert.equal(text(one(gate, 'p')), '看完最后一件，或者看完三分钟版，名次会自动出现在这里。也可以现在就看。');
    assert.equal(text(one(gate, 'button')), '现在看名次');
    assert.equal(onPage(page, '.ranking').length, 0);
    assert.ok(!page.text('page').includes('第 1 名'), 'nothing of the ranking is on the page');
    open(page);
    assert.deepEqual(parts(page.el('page')), ['ranking', 'openings', 'awards']);
    assert.equal(onPage(page, '.gate').length, 0);
    assert.equal(ranks(page.el('page'))[0][0], '第 1 名');
    page.navigate(formatPageHash(NIGHT, 'highlights'));
    assert.equal(onPage(page, '.gate').length, 0, 'one gate opens them all');
  }));

test('the ranking stands on the awards page whatever the lens says', () =>
  withPage({}, async (page) => {
    await page.chooseFile(fileOf(loadFixture(SEALED)));
    page.navigate(awardsHash);
    open(page);
    const shown = ranks(page.el('page'));
    page.click('lens');
    assert.equal(page.el('lens').getAttribute('aria-checked'), 'false');
    assert.deepEqual(ranks(page.el('page')), shown);
    assert.equal(onPage(page, '.award.is-held').length, 5);
  }));

test('a night watched to its last lot, or through the three minutes, shows the ranking without a gate', () =>
  withPage({}, async (page) => {
    const clocksNight = clocks.night.id;
    await page.chooseFile(fileOf(loadFixture(CLOCKS)));
    page.navigate(formatHash(clocksNight, 2));
    page.navigate(formatPageHash(clocksNight, 'awards'));
    assert.equal(onPage(page, '.gate').length, 1, 'opening the last lot is not watching it');
    page.navigate(formatHash(clocksNight, 2));
    page.el('scrub').value = '1000';
    page.el('scrub').dispatch('input');
    page.run(1); // the clock finds the lot over
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 1);
    page.navigate(formatPageHash(clocksNight, 'awards'));
    assert.deepEqual(parts(page.el('page')), ['ranking', 'openings', 'awards']);

    await page.chooseFile(fileOf(loadFixture(SEALED)));
    page.navigate(formatPageHash(NIGHT, 'recap'));
    page.clickSpeed(4);
    for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 0, 'the three-minute version has none');
    page.navigate(awardsHash);
    assert.deepEqual(parts(page.el('page')), ['ranking', 'openings', 'awards']);
  }));

test('a replay from before the scores has the awards page as it was', () =>
  withPage({}, async (page) => {
    const raw = fixture(SEALED);
    delete raw.scores;
    await page.chooseFile(fileOf(raw));
    page.navigate(awardsHash);
    assert.deepEqual(parts(page.el('page')), ['awards']);
    assert.equal(onPage(page, '.gate').length + onPage(page, '.ranking').length, 0);
  }));

test('the gate on the awards page leaves the question alone, and the ranking closes it', () =>
  withPage({}, async (page) => {
    const hold = () => one(page.el('lot-stage'), '.now').getAttribute('data-hold');
    const lensOn = () => page.el('lens').getAttribute('aria-checked') === 'true';
    await page.chooseFile(fileOf(loadFixture(SEALED)));
    page.navigate(formatHash(NIGHT, 4));
    page.el('scrub').value = '1000';
    page.el('scrub').dispatch('input');
    assert.deepEqual([hold(), lensOn()], ['guess', false]);
    assert.equal(all(page.el('lot-stage'), '.standings').length, 0, 'the lens is shut on the lot of the question');
    page.navigate(awardsHash);
    page.navigate(formatHash(NIGHT, 4));
    assert.deepEqual([hold(), lensOn()], ['guess', false]);
    page.navigate(awardsHash);
    open(page);
    page.navigate(formatHash(NIGHT, 4));
    assert.deepEqual([hold(), lensOn()], [null, true]);
    assert.equal(all(page.el('lot-stage'), '.standings').length, 1);
  }));

test('the ranking comes when the last lot of the night has played to its end on the page', () =>
  withPage({}, async (page) => {
    await page.chooseFile(fileOf(loadFixture(CLOCKS)));
    page.navigate(formatHash(clocks.night.id, 2));
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 0);
    page.clickSpeed(4);
    for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
    assert.equal(one(page.el('lot-stage'), '.now').getAttribute('data-hold'), 'hammer');
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 0, 'held at the hammer, not over');
    page.click('btn-play');
    for (let i = 0; i < 4000 && page.pendingFrames > 0; i += 1) page.frame(250);
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 1);
    page.click('lens');
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 1, 'drawn again, still over');
    page.click('btn-prev');
    assert.equal(all(page.el('lot-stage'), '.ranking').length, 0);
  }));

// ----------------------------------------------------------------------------- hostile files

const SAFE_TAGS = new Set(['main', 'div', 'p', 'h2', 'h3', 'section', 'span', 'strong', 'small', 'ol', 'ul', 'li', 'dl', 'dt', 'dd', 'header', 'article', 'button', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a']);
const SAFE_ATTRIBUTES = new Set(['class', 'data-seat', 'data-award', 'role', 'aria-label', 'scope', 'type', 'href']);

function assertInert(root, label) {
  for (const tag of tagNames(root)) assert.ok(SAFE_TAGS.has(tag), `${label}: <${tag}>`);
  for (const { name, value } of attributeValues(root)) {
    assert.ok(SAFE_ATTRIBUTES.has(name), `${label}: ${name}`);
    assert.ok(!/[<>"]/.test(value) && !/javascript:/i.test(value), `${label}: ${name}=${value}`);
  }
  // The one link is the one under the ranking, to the awards page of the night.
  for (const a of root.querySelectorAll('a')) {
    assert.equal(a.getAttribute('class'), 'openings-link', label);
    assert.match(a.getAttribute('href'), /^#\/n\/[\w%.~-]+\/awards$/, label);
  }
  const markup = serialize(root);
  for (const needle of ['<img', '<script', '<svg', '<iframe', '<b ', '<style']) assert.ok(!markup.includes(needle), `${label}: ${needle}`);
}

test('hostile code names and hostile figures stay inert in the standings, the ranking and the gate', () => {
  for (const [name, payload] of Object.entries(PAYLOADS)) {
    const raw = poison(fixture(SEALED), payload);
    raw.scores.push({ seat: payload, total: payload }, { seat: 1, total: payload, surplus: payload, mission_bonus: payload, rank_tonight: payload });
    raw.scores[1].surplus = payload;
    raw.scores[2].rank_tonight = payload;
    const model = indexReplay(raw);
    assert.equal(model.scores.length, 6, name);
    const { root, stage } = build(model);
    stage.render(4, true);
    stage.update(stage.durationOf(4));
    const boxes = [one(root, '.standings'), one(root, '.ranking')];
    assert.equal(all(root, '.standing').length, 6, name);
    assert.equal(all(root, '.rank-row').length, 6, name);
    const doc = new FakeDocument();
    for (const revealed of [false, true]) {
      const parent = doc.createElement('div');
      mountAwards(doc, parent, model, { lens: true, revealed });
      boxes.push(parent.children[0]);
      if (revealed) boxes.push(one(parent, '.openings'));
    }
    boxes.forEach((box, i) => assertInert(box, `${name} ${i}`));
  }
});
