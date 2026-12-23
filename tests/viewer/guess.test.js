// The audience's guess, without a page: which lot is asked about and what there is to choose
// (lib/guess.js), and how the question moves through the playback state (lib/state.js): it holds
// the clock before the bids, and nothing that the state can be told makes the time pass it while
// the question is open.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { envelopeOrder } from '../../viewer/anim/envelopes.js';
import { bandAt, bandsOf, guessLotOf, judgeGuess, seatsToGuess } from '../../viewer/lib/guess.js';
import { formatMomentHash } from '../../viewer/lib/route.js';
import { sameMoment } from '../../viewer/lib/script.js';
import { initialState, isAsking, isMoving, lensShown, reduce, SPEEDS } from '../../viewer/lib/state.js';
import { createStage } from '../../viewer/ui/stage.js';
import { FakeDocument } from './fake_dom.js';
import { CLOCKS, fixture, indexModel, modelOf, REPO, SEALED } from './helpers.js';

const real = (file) => indexModel(JSON.parse(readFileSync(`${REPO}${file}`, 'utf8')));
const DEMO = 'docs/demo/trial-d01-r1.json';
const SEASON = [0, 1, 2, 3, 4, 5].map((r) => `seasons/s1/s1-d01-r${r}/replay.json`);

// ---------------------------------------------------------------------- which lot

test('the demo night asks about lot 10, the six nights of season s1 about lot 12', () => {
  assert.equal(guessLotOf(real(DEMO)), 10);
  for (const file of SEASON) assert.equal(guessLotOf(real(file)), 12, file);
  assert.equal(guessLotOf(modelOf(SEALED)), 4, 'the blind box of the fixture night');
  assert.equal(guessLotOf(modelOf(CLOCKS)), null, 'no blind box, no question');
});

/** The fixture night with a change made to it. */
function changed(change) {
  const raw = fixture(SEALED);
  change(raw, raw.timeline[3], raw.catalog[3]);
  return indexModel(raw);
}

test('the question is about the last blind box that was sold, has a tier of 10 or more and two envelopes', () => {
  // two blind boxes: the later one, and the earlier one when the later one cannot be asked
  const twice = (raw) => {
    raw.timeline[1].format = 'blind_box';
    raw.catalog[1].format = 'blind_box';
  };
  assert.equal(guessLotOf(changed(twice)), 4);
  assert.equal(guessLotOf(changed((raw, lot) => (twice(raw), Object.assign(lot.hammer, { unsold: true, winner: null })))), 2);
  assert.equal(guessLotOf(changed((raw, lot) => Object.assign(lot.hammer, { unsold: true, winner: null }))), null, 'unsold');
  for (const [tier, asked] of [[9, null], [10, 4], [12.5, null], [null, null], [undefined, null]]) {
    assert.equal(guessLotOf(changed((raw, lot, entry) => (entry.tier = tier))), asked, `tier ${tier}`);
  }
  const one = changed((raw, lot) => (lot.hammer.bids = { [lot.hammer.winner]: lot.hammer.price }));
  assert.equal(seatsToGuess(one.lot(4)).length, 1);
  assert.equal(guessLotOf(one), null, 'one envelope is no question');
});

// --------------------------------------------------------------- what there is to choose

test('the five bands meet without a gap, and every whole price falls in exactly one', () => {
  assert.deepEqual(bandsOf(100), [
    { from: null, to: 59 },
    { from: 60, to: 79 },
    { from: 80, to: 99 },
    { from: 100, to: 119 },
    { from: 120, to: null },
  ]);
  for (let tier = 10; tier <= 500; tier += 1) {
    const bands = bandsOf(tier);
    assert.equal(bands.length, 5);
    assert.equal(bands[0].from, null);
    assert.equal(bands[4].to, null);
    bands.slice(1).forEach((band, i) => {
      assert.equal(band.from, bands[i].to + 1, `tier ${tier}: band ${i + 1} begins after band ${i}`);
      if (band.to !== null) assert.ok(band.to >= band.from, `tier ${tier}: band ${i + 1} holds a price`);
    });
    assert.ok(bands[0].to >= 0);
    for (let price = 0; price <= 2 * tier + 5; price += 1) {
      const holding = bands.flatMap((b, i) => ((b.from === null || price >= b.from) && (b.to === null || price <= b.to) ? [i] : []));
      assert.deepEqual(holding, [bandAt(tier, price)], `tier ${tier}, price ${price}`);
    }
  }
});

test('the seats to choose from are in the order of their numbers, never of their bids', () => {
  let reordered = 0;
  for (const file of [DEMO, ...SEASON]) {
    const model = real(file);
    for (const lot of model.lots) {
      const seats = seatsToGuess(lot);
      const opening = envelopeOrder(lot).map((row) => row.seat);
      assert.deepEqual(seats, [...opening].sort((a, b) => a - b), `${file} lot ${lot.lot}`);
      if (seats.join() !== opening.join()) reordered += 1;
    }
  }
  assert.ok(reordered > 0, 'the envelopes do open in another order somewhere');
});

test('a guess is judged part by part against the hammer, and a part that was not made stays out', () => {
  const lot = modelOf(SEALED).lot(4); // tier 200, seat 3 pays 190
  assert.deepEqual(judgeGuess(lot, { seat: 3, band: 2 }), { seat: { seat: 3, hit: true }, band: { band: 2, hit: true } });
  assert.deepEqual(judgeGuess(lot, { seat: 4, band: 3 }), { seat: { seat: 4, hit: false }, band: { band: 3, hit: false } });
  assert.deepEqual(judgeGuess(lot, { seat: 3, band: null }), { seat: { seat: 3, hit: true }, band: null });
  assert.deepEqual(judgeGuess(lot, { seat: null, band: 0 }), { seat: null, band: { band: 0, hit: false } });
});

// ------------------------------------------------------------------- the playback state

const sealed = modelOf(SEALED);
const doc = new FakeDocument();
const paced = createStage(doc, doc.createElement('main'), sealed);
const lit = paced.scriptOf(4, true); // the scripts of the lot of the question
const dark = paced.scriptOf(4, false);
const moments = { 7: { lot: 4, t: dark.bidStart + 3 }, 1: { lot: 1, t: 2 } };
const ctx = {
  nightId: sealed.night.id,
  lotNos: sealed.lotNos,
  durationOf: paced.durationOf,
  scriptOf: paced.scriptOf,
  momentOf: (id) => moments[id] ?? null,
  reducedMotion: false,
  guessLot: 4,
};
const calm = { ...ctx, reducedMotion: true };
const on = (state, action, c = ctx) => reduce(state, action, c).state;
const open = { lot: 4, status: 'open', seat: null, band: null };
const start = (options = {}, c = ctx) => initialState(c, { lot: 4, ...options });
/** Stopped on the question, on lot 4. */
const asked = (change = {}) => ({ ...on(start(), { type: 'seek', t: dark.duration }), ...change });
const moment = (id) => ({ type: 'hash', hash: formatMomentHash(sealed.night.id, id) });
const goto = (lot) => ({ type: 'goto', lot });

test('a night carries the question where the page can stop for it, and null where it asks nothing', () => {
  assert.deepEqual(initialState(ctx).guess, open);
  for (const without of [{ ...ctx, guessLot: null }, { ...ctx, guessLot: 9 }, { ...ctx, scriptOf: undefined }]) {
    assert.equal(initialState(without).guess, null);
  }
});

test('the question is asked while it is open and its lot is on show, and keeps the lens shut there', () => {
  const state = initialState(ctx);
  assert.deepEqual([isAsking(state), lensShown(state)], [false, true], 'lot 1');
  const there = on(state, goto(4));
  assert.deepEqual([isAsking(there), lensShown(there), there.lens], [true, false, true]);
  assert.equal(there.hold, null, 'playing, the talk comes first');
  for (const status of ['answered', 'skipped']) {
    const closed = { ...there, guess: { ...there.guess, status } };
    assert.deepEqual([isAsking(closed), lensShown(closed)], [false, true], status);
  }
  assert.equal(lensShown({ ...there, lens: false, guess: null }), false, 'the viewer keeps the say');
});

test('a tick stops on the question before the bids, from any step and speed, with the stop at the hammer on or off', () => {
  for (const speed of SPEEDS) {
    for (const dt of [0.001, 0.016, 0.1, 0.25, 7, 100]) {
      for (const halt of [true, false]) {
        let state = { ...start(), speed, halt };
        for (let i = 0; i < 200000 && state.hold === null; i += 1) state = on(state, { type: 'tick', dt });
        assert.deepEqual([state.hold, state.t, state.playing, isMoving(state)], ['guess', dark.bidStart, true, false], `${speed}x ${dt} ${halt}`);
        assert.equal(on(state, { type: 'tick', dt }), state, 'and stands');
        assert.equal(on(state, { type: 'pause' }), state);
        assert.equal(on(state, { type: 'halt', value: false }).hold, 'guess');
      }
    }
  }
});

test('while the question is open the time cannot pass the start of the bids: a drag, the next line, a paused entry', () => {
  const state = start();
  for (const t of [dark.bidStart, dark.bidStart + 0.001, lit.bidStart, dark.duration, 1e9]) {
    const sought = on(state, { type: 'seek', t });
    assert.deepEqual([sought.t, sought.hold], [dark.bidStart, 'guess'], `${t}`);
  }
  const before = on(state, { type: 'seek', t: dark.bidStart - 0.5 });
  assert.deepEqual([before.t, before.hold], [dark.bidStart - 0.5, null]);
  // the next line, to the end of the talk
  for (const playing of [true, false]) {
    let at = { ...state, playing };
    for (let i = 0; i < 20 && at.hold === null; i += 1) at = on(at, { type: 'line' });
    assert.deepEqual([at.t, at.hold], [dark.bidStart, 'guess'], `playing ${playing}`);
  }
  // paused, another lot is shown whole, the lot of the question shows the question
  const paused = on({ ...initialState(ctx), playing: false }, goto(2));
  assert.equal(paused.t, paced.durationOf(2, true));
  const entered = on(paused, goto(4));
  assert.deepEqual([entered.t, entered.hold, entered.playing], [dark.bidStart, 'guess', false]);
  assert.deepEqual(on(entered, goto(2)).hold, null, 'and leaving drops the stop');
  // reduced motion: the night opens paused on the question
  const still = start({ reducedMotion: true }, calm);
  assert.deepEqual([still.t, still.hold, still.playing], [dark.bidStart, 'guess', false]);
});

test('a choice is taken only on the card, and the same one again takes it back', () => {
  const pick = (state, what, value) => on(state, { type: 'pick', what, value });
  const talking = start();
  assert.equal(pick(talking, 'seat', 3), talking, 'not before the card shows');
  let state = pick(asked(), 'seat', 3);
  assert.deepEqual(state.guess, { ...open, seat: 3 });
  state = pick(state, 'band', 0);
  assert.deepEqual(state.guess, { ...open, seat: 3, band: 0 });
  assert.deepEqual(pick(state, 'seat', 5).guess, { ...open, seat: 5, band: 0 });
  assert.deepEqual(pick(state, 'seat', 3).guess, { ...open, band: 0 });
  assert.deepEqual(pick(state, 'band', 0).guess, { ...open, seat: 3 });
  for (const [what, value] of [['seat', 0], ['seat', 9], ['seat', '3'], ['band', 5], ['band', -1], ['band', 1.5], ['lot', 1], ['status', 1]]) {
    assert.equal(pick(state, what, value), state, `${what} ${value}`);
  }
});

test('an answer closes the question and opens the bids; with nothing picked, or skipped, there is no guess', () => {
  const picked = on(on(asked(), { type: 'pick', what: 'seat', value: 3 }), { type: 'pick', what: 'band', value: 2 });
  const answered = on(picked, { type: 'answer', skip: false });
  assert.deepEqual(answered.guess, { lot: 4, status: 'answered', seat: 3, band: 2 });
  assert.deepEqual([answered.hold, answered.playing, answered.t], [null, true, lit.bidStart], 'the lens is back, at the same place');
  assert.deepEqual([isAsking(answered), lensShown(answered)], [false, true]);
  for (const [state, skip] of [[asked(), false], [asked(), true], [picked, true]]) {
    const skipped = on(state, { type: 'answer', skip });
    assert.deepEqual(skipped.guess, { ...open, status: 'skipped' });
    assert.deepEqual([skipped.hold, skipped.playing, skipped.t], [null, true, lit.bidStart]);
    assert.equal(on(skipped, { type: 'answer', skip: false }), skipped, 'it is answered once');
  }
  const dimmed = on({ ...asked(), lens: false }, { type: 'answer', skip: false });
  assert.deepEqual([dimmed.t, dimmed.hold], [dark.bidStart, null], 'with the lens off the time does not move');
});

test('before the card shows, an answer only closes the question', () => {
  for (const t of [0, dark.bidStart / 3, dark.bidStart - 0.01]) {
    for (const playing of [true, false]) {
      const state = { ...on(start(), { type: 'seek', t }), playing };
      const next = on(state, { type: 'answer', skip: true });
      assert.deepEqual([next.guess.status, next.playing, next.hold], ['skipped', playing, null]);
      assert.equal(next.t, sameMoment(dark, lit, t), 'the same moment of the talk');
    }
  }
});

test('play and toggle on the card answer with what is picked, or skip, and play', () => {
  for (const type of ['play', 'toggle']) {
    const skipped = on(asked(), { type });
    assert.deepEqual([skipped.guess.status, skipped.hold, skipped.playing, skipped.t], ['skipped', null, true, lit.bidStart], type);
    const picked = on(asked({ playing: false }), { type: 'pick', what: 'band', value: 1 });
    const answered = on(picked, { type }, calm);
    assert.deepEqual([answered.guess.status, answered.guess.band, answered.playing], ['answered', 1, true], `${type}, paused with reduced motion`);
  }
});

test('with reduced motion an answer shows the whole lot and plays nothing', () => {
  const state = on(start({ reducedMotion: true }, calm), { type: 'pick', what: 'seat', value: 3 }, calm);
  const next = on(state, { type: 'answer', skip: false }, calm);
  assert.deepEqual([next.guess.status, next.playing, next.hold, next.t], ['answered', false, null, lit.duration]);
});

test('spoil closes the question: held on the card the clock keeps its place and its play state', () => {
  for (const playing of [true, false]) {
    const next = on({ ...asked(), playing }, { type: 'spoil' });
    assert.deepEqual([next.guess.status, next.hold, next.playing, next.t], ['skipped', null, playing, lit.bidStart]);
  }
  const talking = on(start(), { type: 'seek', t: 2 });
  assert.equal(on(talking, { type: 'spoil' }).t, sameMoment(dark, lit, 2));
  const away = on(asked(), goto(1));
  const spoiled = on({ ...away, t: 2 }, { type: 'spoil' });
  assert.deepEqual([spoiled.guess.status, spoiled.lot, spoiled.t, spoiled.hold], ['skipped', 1, 2, null], 'seen from another lot');
  const answered = on(on(asked(), { type: 'pick', what: 'seat', value: 2 }), { type: 'answer', skip: false });
  const after = on(answered, { type: 'spoil' });
  assert.deepEqual(after.guess, answered.guess, 'an answer stays');
  assert.deepEqual(Object.keys(after.shown), ['1', '2', '3', '4'], 'and every lot counts as shown');
});

test('a link of a moment on the lot closes the question first; the page opened by one asks nothing', () => {
  for (const state of [start(), asked(), on(asked(), goto(1))]) {
    const next = on(state, moment(7));
    assert.deepEqual([next.lot, next.t, next.hold, next.guess.status], [4, moments[7].t, null, 'skipped']);
  }
  const other = on(asked(), moment(1));
  assert.deepEqual([other.lot, other.guess.status], [1, 'open'], 'a moment elsewhere leaves it');
  const opened = initialState(ctx, { lot: 4, at: moments[7].t, moment: true });
  assert.deepEqual([opened.t, opened.hold, opened.guess.status], [moments[7].t, null, 'skipped']);
  assert.equal(initialState(ctx, { lot: 4, at: 0, moment: true }).guess.status, 'skipped', 'a moment may open its lot');
  assert.equal(initialState(ctx, { lot: 1, at: 2, moment: true }).guess.status, 'open');
  assert.deepEqual(initialState(ctx, { lot: 4, at: dark.duration }).hold, 'guess', 'no link of a moment, no way past');
});

test('leaving the lot and coming back asks again while the question is open, and not after', () => {
  const away = on(asked(), goto(1));
  const back = on(away, goto(4));
  assert.deepEqual([back.t, back.hold, isAsking(back)], [0, null, true]);
  for (const closed of [{ type: 'answer', skip: true }, { type: 'play' }, { type: 'spoil' }]) {
    const after = on(on(on(asked(), closed), goto(1)), goto(4));
    assert.equal(isAsking(after), false, closed.type);
    assert.equal(on(after, { type: 'seek', t: 1e9 }).t, lit.duration, 'and the lot runs to its end');
  }
});

test('on the card the lens stays shut, and keeps what the viewer chose for after', () => {
  const state = asked();
  const off = on(state, { type: 'lens', value: false });
  assert.deepEqual([off.lens, off.t, off.hold, lensShown(off)], [false, dark.bidStart, 'guess', false]);
  const back = on(off, { type: 'lens', value: true });
  assert.deepEqual([back.lens, back.t, back.hold, lensShown(back)], [true, dark.bidStart, 'guess', false]);
});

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

test('random runs of actions never pass the start of the bids while the question is open', () => {
  let checked = 0;
  let onTheCard = 0;
  for (let seed = 1; seed <= 400; seed += 1) {
    const rnd = random(seed);
    const any = (list) => list[Math.floor(rnd() * list.length)];
    const c = rnd() < 0.3 ? calm : ctx;
    let state = initialState(c, { lot: any([1, 3, 4, 4, 4]), reducedMotion: c === calm, lens: rnd() < 0.7 });
    const trace = [];
    for (let i = 0; i < 80; i += 1) {
      const action = any([
        { type: 'tick', dt: any([0.016, 0.25, 2, 50]) },
        { type: 'tick', dt: rnd() },
        { type: 'seek', t: any([0, rnd() * dark.duration, rnd() * lit.duration, dark.bidStart, 1e9, -5, Number.NaN]) },
        { type: 'line' },
        { type: 'goto', lot: any([1, 2, 3, 4, 4]) },
        { type: 'next' },
        { type: 'prev' },
        { type: 'lens', value: rnd() < 0.5 },
        { type: 'halt', value: rnd() < 0.5 },
        { type: 'speed', value: any(SPEEDS) },
        { type: 'pick', what: any(['seat', 'band']), value: Math.floor(rnd() * 6) },
        { type: 'pause' },
        moment(1),
        ...(rnd() < 0.08 ? [{ type: 'play' }, { type: 'toggle' }, { type: 'answer', skip: rnd() < 0.5 }, { type: 'spoil' }, moment(7)] : []),
      ]);
      state = on(state, action, c);
      trace.push(action.type);
      const where = `seed ${seed}, step ${i}: ${trace.slice(-6).join(' ')}`;
      if (isAsking(state)) {
        checked += 1;
        assert.equal(lensShown(state), false, where);
        assert.ok(state.t < dark.bidStart || (state.t === dark.bidStart && state.hold === 'guess'), `${where}: t ${state.t}`);
      }
      if (state.hold === 'guess') {
        onTheCard += 1;
        assert.deepEqual([isAsking(state), state.t], [true, dark.bidStart], where);
      }
      if (state.guess.status !== 'open') assert.notEqual(state.hold, 'guess', where);
    }
  }
  assert.ok(checked > 2000 && onTheCard > 500, `the runs do ask: ${checked} states, ${onTheCard} on the card`);
});
