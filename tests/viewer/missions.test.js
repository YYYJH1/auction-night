// The news about the secret missions at the hammer (viewer/lib/missions.js), against what the
// engine recorded in the seven published nights.

import assert from 'node:assert/strict';
import test from 'node:test';

import { highlightsFor } from '../../viewer/lib/highlights.js';
import { missionNews, shillFacts } from '../../viewer/lib/missions.js';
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

/** The highlight with that id as the list of a page that has the lens on shows it. */
const shownAs = (model, id) => highlightsFor(model, { lens: true }).items.find((item) => item.id === id).text;

test('the highlight of a shill that bought its own lot says what the seat and the others bid, by the figures of the replay', () => {
  let count = 0;
  const ways = new Set();
  for (const path of NIGHTS) {
    const raw = loadNight(path);
    const model = indexReplay(loadNight(path));
    for (const light of raw.highlights.filter((h) => h.category === 'shill_stuck')) {
      const where = `${path} highlight ${light.id}`;
      const [seat] = light.seats;
      const mission = raw.reveal.missions.find((m) => m.kind === 'shill' && m.seat === seat);
      const entry = raw.timeline.find((t) => t.lot === light.lot);
      const { bids, price, winner } = entry.hammer;
      assert.equal(winner, seat, where);
      // With envelopes the replay has every bid; on the bar, the prices at which the seats left.
      const way = bids !== null ? 'sealed' : 'english';
      const others =
        way === 'sealed'
          ? Object.keys(bids).filter((key) => Number(key) !== seat).map((key) => bids[key])
          : entry.dropouts.filter((d) => d.participated !== false).map((d) => d.price);
      const rival = others.length > 0 && Math.max(...others) > 0 ? Math.max(...others) : null;
      const own = way === 'sealed' ? bids[seat] : null;
      const threshold = mission.threshold_price;
      assert.deepEqual(shillFacts(model, model.lot(light.lot), seat), { seat, lot: light.lot, threshold, price, way, own, rival }, where);

      const { codename } = raw.seats.find((s) => s.seat === seat);
      const middle = way === 'sealed' ? `自己出了 ${own}，别人最高出 ${rival}` : `自己一直没退，别人最高跟到 ${rival}`;
      const sentence = `托儿 ${seat} 号${codename}想让别人至少花 ${threshold} 买下第 ${light.lot} 件，${middle}，结果 ${price} 成交，砸在自己手里。`;
      assert.equal(shownAs(model, light.id), sentence, where);
      assert.ok(light.text.includes('抬到') && !sentence.includes('抬到'), where);
      ways.add(way);
      count += 1;
    }
  }
  assert.equal(count, 8);
  assert.equal(ways.size, 2);
});

test('the highlight of a shill keeps the recorded sentence when the replay does not bear out the page', () => {
  const recorded = fixture(SEALED).highlights.find((h) => h.id === 3).text;
  const changed = (change) => {
    const raw = fixture(SEALED);
    change(raw);
    const model = indexReplay(raw);
    assert.equal(shillFacts(model, model.lot(2), 2), null);
    return shownAs(model, 3);
  };
  assert.equal(changed((raw) => (raw.reveal.missions = [])), recorded, 'no record of the mission');
  assert.equal(changed((raw) => Object.assign(raw.timeline[1].hammer, { winner: 3, payments: { 3: 158 } })), recorded, 'the lot went to another seat');
  assert.equal(changed((raw) => (raw.reveal.missions.find((m) => m.seat === 2).threshold_price = null)), recorded, 'no threshold');
  assert.equal(changed((raw) => (raw.reveal.missions.find((m) => m.seat === 2).target_lot = 1)), recorded, 'the mission is about another lot');
});

test('the sentence of a shill says it when the others bid nothing, and leaves the figures out where there are none', () => {
  const sealed = fixture(SEALED);
  const bids = sealed.timeline[1].hammer.bids;
  for (const seat of Object.keys(bids)) if (seat !== '2') bids[seat] = 0;
  const alone = indexReplay(sealed);
  assert.equal(shillFacts(alone, alone.lot(2), 2).rival, null);
  assert.equal(shownAs(alone, 3), '托儿 2 号阿铁想让别人至少花 190 买下第 2 件，自己出了 165，别人都没出价，结果 158 成交，砸在自己手里。');

  const bar = modelOf(CLOCKS);
  assert.equal(shillFacts(bar, bar.lot(1), 3).rival, 165);
  assert.equal(
    shownAs(bar, 1),
    `托儿 3 号${bar.codename(3)}想让别人至少花 190 买下第 1 件，自己一直没退，别人最高跟到 165，结果 165 成交，砸在自己手里。`,
  );
  const empty = fixture(CLOCKS);
  empty.timeline[0].dropouts = [];
  const quiet = indexReplay(empty);
  assert.equal(shillFacts(quiet, quiet.lot(1), 3).rival, null);
  assert.ok(shownAs(quiet, 1).includes('自己一直没退，别人都没参加，结果'));

  // On the Dutch clock the replay says nothing of the others, and so neither does the page.
  const dutch = fixture(CLOCKS);
  Object.assign(dutch.timeline[1].hammer, { winner: 3, payments: { 3: 280 } });
  dutch.reveal.missions.find((m) => m.seat === 3).target_lot = 2;
  dutch.highlights.find((h) => h.id === 1).lot = 2;
  const clock = indexReplay(dutch);
  assert.deepEqual(shillFacts(clock, clock.lot(2), 3), { seat: 3, lot: 2, threshold: 190, price: 280, way: 'other', own: null, rival: null });
  assert.equal(shownAs(clock, 1), `托儿 3 号${clock.codename(3)}想让别人至少花 190 买下第 2 件，结果 280 成交，砸在自己手里。`);
});

test('a shill whose own envelope the replay lacks gets the sentence without the figures of the bids', () => {
  let count = 0;
  for (const path of NIGHTS) {
    const raw = loadNight(path);
    for (const light of raw.highlights.filter((h) => h.category === 'shill_stuck')) {
      const [seat] = light.seats;
      const { hammer } = raw.timeline.find((t) => t.lot === light.lot);
      if (hammer.bids === null) continue;
      delete hammer.bids[seat];
      const model = indexReplay(raw);
      const where = `${path} highlight ${light.id}`;
      const facts = shillFacts(model, model.lot(light.lot), seat);
      assert.deepEqual([facts.way, facts.own, facts.rival], ['other', null, null], where);
      const sentence = shownAs(model, light.id);
      assert.equal(sentence, `托儿 ${seat} 号${model.codename(seat)}想让别人至少花 ${facts.threshold} 买下第 ${light.lot} 件，结果 ${hammer.price} 成交，砸在自己手里。`, where);
      assert.ok(!sentence.includes('null') && !sentence.includes('undefined'), where);
      count += 1;
    }
  }
  assert.equal(count, 5);
});
