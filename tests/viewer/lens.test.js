import assert from 'node:assert/strict';
import test from 'node:test';

import { stars } from '../../viewer/lib/format.js';
import { lensFor, missionText, namesLot, openingsOf, planLine } from '../../viewer/lib/lens.js';
import { STR } from '../../viewer/lib/strings.js';
import { CLOCKS, fixture, indexModel, loadNight, modelOf, NIGHTS, SEALED } from './helpers.js';

const sealed = modelOf(SEALED);
const clocks = modelOf(CLOCKS);

test('a player at the first lot: value, budget, mission, plan and guess', () => {
  const card = lensFor(sealed, 1, 1);
  assert.equal(card.valueKind, 'value');
  assert.equal(card.value, 37);
  assert.equal(card.budget, 342);
  assert.equal(card.remaining, 342);
  assert.deepEqual(card.mission, {
    kind: 'collector',
    text: '任务（收藏家）：拍到 1 件「海洋」标签的拍品',
  });
  assert.deepEqual(card.plan, {
    level: 0,
    stars: '☆☆☆',
    budget: 0,
    split: false,
    persona: '低调的海洋爱好者，对别的都不感兴趣',
  });
  assert.deepEqual(card.guess, { lot: 1, seat: 1, target: 2, guess: 180, truth: 260, abs_error: 80 });
});

test('what a seat wrote before the first lot is no part of what the lens shows of a lot', () => {
  for (const lotNo of sealed.lotNos) {
    for (const seat of sealed.seatNos) {
      const card = JSON.stringify(lensFor(sealed, seat, lotNo));
      const thought = sealed.planThought(seat);
      if (thought !== null) assert.ok(!card.includes(thought.text), `seat ${seat} lot ${lotNo}`);
    }
  }
});

test('the plan of a lot is read at the lot position', () => {
  const card = lensFor(sealed, 1, 4);
  assert.equal(card.plan.level, 3);
  assert.equal(card.plan.stars, '★★★');
  assert.equal(card.plan.budget, 220);
  assert.equal(stars(3), '★★★');
  assert.equal(stars(0), '☆☆☆');
  assert.equal(stars(4), '');
});

test('a planned amount is worded as the prompts of the night worded it', () => {
  const splitAt = (change) => {
    const raw = fixture(SEALED);
    change(raw);
    return lensFor(indexModel(raw), 1, 4).plan.split;
  };
  for (const [version, split] of [['zh-v1', false], ['zh-v2', true], ['zh-v2-plan', true], ['zh-v2-score', false], [7, false]]) {
    assert.equal(splitAt((raw) => { raw.manifest.prompt_template_version = version; }), split, String(version));
  }
  assert.equal(splitAt((raw) => { delete raw.manifest; }), false, 'a replay without a manifest');
  const plan = lensFor(sealed, 1, 4).plan;
  assert.equal(planLine(plan, undefined, 'blind_box'), '重视程度 ★★★，最多花 220');
  assert.equal(planLine({ ...plan, split: true }, undefined, 'blind_box'), '重视程度 ★★★，留了 220');
  assert.equal(planLine({ ...plan, stars: '', budget: null }, { status: 'ok', value: 190 }, 'blind_box'), '', 'nothing planned, nothing to tell');
  assert.equal(planLine(null, { status: 'ok', value: 190 }, 'blind_box'), '');
  // What was done, in the words over the column of the seat; a winner adds what it paid if less.
  const done = (value, format, paid) => planLine(plan, { status: 'ok', value }, format, paid).split('，').slice(2).join('，');
  assert.deepEqual(
    ['sealed_first', 'blind_box', 'dutch', 'english'].map((format) => done(95, format)),
    ['实际出价 95', '实际出价 95', '实际出手价 95', '实际退出价 95'],
  );
  assert.equal(done(0, 'english'), '实际没有参加');
  assert.equal(done(0, 'sealed_first'), '实际出价 0');
  assert.equal(done(95, 'blind_box', 65), '实际出价 95，付了 65');
  assert.equal(done(95, 'blind_box', 95), '实际出价 95');
  assert.equal(planLine(plan, { status: 'abstain', value: null }, 'english', 0).split('，').at(-1), '实际没有出价');
});

test('a blind box shows the appraisal, not a value', () => {
  const card = lensFor(sealed, 3, 4);
  assert.equal(card.valueKind, 'appraisal');
  assert.equal(card.value, 204);
});

test('the budget left follows the payments of the earlier lots', () => {
  assert.equal(lensFor(sealed, 4, 2).remaining, 214, 'seat 4 paid 74 for lot 1');
  assert.equal(lensFor(sealed, 2, 4).remaining, 82);
  assert.equal(lensFor(sealed, 2, 4).budget, 260);
});

test('a bot has cards but no mission or plan', () => {
  const card = lensFor(sealed, 5, 1);
  assert.equal(card.value, 62);
  assert.equal(card.budget, 220);
  assert.equal(card.mission, null);
  assert.equal(card.plan, null);
  assert.equal(card.guess, null);
});

test('missing pieces are null and nothing is invented', () => {
  const card = lensFor(sealed, 7, 1);
  assert.deepEqual(card, {
    seat: 7,
    budget: null,
    remaining: null,
    valueKind: null,
    value: null,
    mission: null,
    plan: null,
    guess: null,
  });
});

test('the shill mission names the lot and the threshold', () => {
  assert.equal(
    missionText(sealed.mission(2)),
    '任务（托儿）：让第 2 件的成交价不低于 190，而且买下它的不是自己',
  );
  assert.equal(missionText(null), '');
  assert.equal(missionText({ kind: 'mystery' }), STR.lens.missionUnknown);
});

test('the English and Dutch night', () => {
  assert.equal(lensFor(clocks, 3, 1).remaining, 190);
  assert.equal(lensFor(clocks, 3, 2).remaining, 25, '190 minus the 165 paid for the radio');
});

test('the lens only reads the replay: it never touches the public lot record', () => {
  const before = JSON.stringify(sealed.lot(1));
  lensFor(sealed, 1, 1);
  assert.equal(JSON.stringify(sealed.lot(1)), before);
});

// ------------------------------------------------------------- what a seat means to do

test('words about oneself that name a lot or a figure, in figures or in Chinese numerals', () => {
  for (const words of ['只对6号显露强烈执念', '到190就收手', '盯住９号', '第六件出手', '主攻第十一件', '第二件志在必得', '六号必拿', '十二号留给我']) {
    assert.ok(namesLot(words), words);
  }
  for (const words of ['只关注一两件低价品', '低调稳健，只盯甜品和两件高价货', '保机械两件，其他只捡漏', '拍到一件就收手', '第一时间表态', '一次只出一个价', '冷静理性，专注目标拍品', '']) {
    assert.ok(!namesLot(words), words);
  }
});

test('in the seven published nights two seats say what they mean to do, and are kept from the card for it', () => {
  const named = NIGHTS.flatMap((path) => {
    const model = indexModel(loadNight(path));
    return model.seatNos.filter((seat) => namesLot(model.plan(seat)?.persona ?? '')).map((seat) => `${model.night.id} ${seat}`);
  });
  assert.deepEqual(named, ['s1-d01-r0 3', 's1-d01-r5 4']);
});

test('the plans of the start in the order of the ranking, with the words that the cards leave out', () => {
  const raw = fixture(SEALED);
  raw.reveal.plans[3].persona = '只对6号有兴趣';
  raw.reveal.thoughts.push({ seq: 1, lot: null, seat: 5, phase: 'plan', text: 'x'.repeat(100) });
  const openings = openingsOf(indexModel(raw));
  assert.deepEqual(openings.map((o) => [o.seat, o.rank]), [[3, 1], [4, 2], [1, 3], [2, 4], [5, null]], 'a seat without a rank last');
  assert.equal(openings[0].thought, sealed.planThought(3).text);
  assert.deepEqual(openings.map((o) => o.persona), [null, '只对6号有兴趣', null, null, null]);
  assert.equal(openings[4].thought, `${'x'.repeat(100)}……`, 'cut off by the engine, and marked');
});

test('once one seat has something to tell, every ranked seat is listed, and no other seat without', () => {
  const raw = fixture(SEALED);
  raw.scores = raw.scores.filter((score) => score.seat !== 4);
  raw.reveal.thoughts = raw.reveal.thoughts.filter((t) => t.phase !== 'plan' || t.seat === 2);
  raw.reveal.plans[0].persona = '第四件要拿下';
  const listed = () => openingsOf(indexModel(raw)).map((o) => [o.seat, o.thought === null, o.persona]);
  assert.deepEqual(listed(), [[3, true, null], [1, true, '第四件要拿下'], [2, false, null]], 'seat 4 has no rank and no words');
  raw.reveal.thoughts.push({ seq: 1, lot: null, seat: 4, phase: 'plan', text: '先看看' });
  assert.deepEqual(listed().at(-1), [4, false, null], 'with words it comes last');
  raw.reveal.thoughts = raw.reveal.thoughts.filter((t) => t.phase !== 'plan');
  raw.reveal.plans = raw.reveal.plans.slice(1);
  assert.deepEqual(openingsOf(indexModel(raw)), []);
  const unranked = fixture(SEALED);
  delete unranked.scores;
  assert.deepEqual(openingsOf(indexModel(unranked)), []);
});
