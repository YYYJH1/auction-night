// The news about the secret missions at the hammer (viewer/lib/missions.js), against what the
// engine recorded in the seven published nights.

import assert from 'node:assert/strict';
import test from 'node:test';

import { missionNews } from '../../viewer/lib/missions.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { STR } from '../../viewer/lib/strings.js';
import { CLOCKS, fixture, loadNight, MOCK, modelOf, NIGHTS, SEALED } from './helpers.js';

const nights = NIGHTS.map((path) => [path, indexReplay(loadNight(path))]);
const newsOf = (model) => model.lots.flatMap((lot) => missionNews(model, lot).map((item) => ({ ...item, lot: lot.lot })));

test('every shill of the seven nights is news once, at its own lot, and ends the way the engine recorded', () => {
  const ends = {};
  for (const [path, model] of nights) {
    const news = newsOf(model).filter((item) => item.kind === 'shill');
    const shills = model.reveal.missions.filter((m) => m.kind === 'shill');
    assert.equal(news.length, shills.length, path);
    for (const mission of shills) {
      const item = news.find((x) => x.seat === mission.seat);
      const { hammer } = model.lot(mission.target_lot);
      assert.equal(item.lot, mission.target_lot, `${path} seat ${mission.seat}`);
      assert.equal(item.done, mission.completed);
      assert.equal(item.why === 'self', !mission.completed && hammer.winner === mission.seat);
      if (item.why === 'low') assert.ok(hammer.price < mission.threshold_price);
      const end = item.done ? 'done' : item.why;
      ends[end] = (ends[end] ?? 0) + 1;
    }
  }
  assert.deepEqual(ends, { done: 3, self: 8, low: 10 });
});

test('a collector is news at the lot that completes the set, and only when it did', () => {
  for (const [path, model] of nights) {
    const news = newsOf(model).filter((item) => item.kind === 'collector');
    const done = model.reveal.missions.filter((m) => m.kind === 'collector' && m.completed);
    assert.deepEqual(news.map((x) => x.seat), done.map((m) => m.seat), path);
    for (const item of news) {
      const mission = model.mission(item.seat);
      assert.equal(model.lot(item.lot).hammer.winner, item.seat);
      assert.equal(mission.won_lots.filter((lot) => lot <= item.lot).length, mission.need, 'the set is complete at this lot, not before');
    }
  }
});

test('an unsold lot fails its shill, and a mission of an unknown kind is left alone', () => {
  const raw = fixture(SEALED);
  const lot = raw.timeline[0];
  Object.assign(lot.hammer, { unsold: true, winner: null, payments: {}, price: 0, newly_out: [], tied: [], tie_broken: false });
  const base = { bonus: 150, buyer: null, completed: false, final_price: null, need: null, tag: null, won_lots: [] };
  raw.reveal.missions = [
    { ...base, seat: 2, kind: 'shill', target_lot: lot.lot, threshold_price: 95 },
    { ...base, seat: 3, kind: 'juggler', target_lot: lot.lot, threshold_price: 95 },
  ];
  const model = indexReplay(raw);
  const news = missionNews(model, model.lot(lot.lot));
  assert.deepEqual(news.map((x) => [x.seat, x.done, x.why]), [[2, false, 'unsold']]);
});

test('the news of every night comes out as whole sentences', () => {
  const models = [...nights.map(([, model]) => model), modelOf(SEALED), modelOf(CLOCKS), modelOf(MOCK)];
  for (const model of models) {
    for (const item of newsOf(model)) {
      const words = STR.missions.news(item, `「${model.codename(item.seat)}」`);
      assert.match(words, /^\d 号「.+」的(托儿|收藏)任务.+[。0-9]$/, words);
      assert.doesNotMatch(words, /undefined|null|NaN|\?/, words);
    }
  }
});
