import assert from 'node:assert/strict';
import test from 'node:test';

import { animationFor } from '../../viewer/anim/index.js';
import { glancesOf } from '../../viewer/lib/lines.js';
import { readingScriptOf } from '../../viewer/lib/pace.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { formatHash, formatMomentHash } from '../../viewer/lib/route.js';
import { buildScript, sameMoment } from '../../viewer/lib/script.js';
import { initialState, isMoving, reduce, SPEEDS } from '../../viewer/lib/state.js';
import { CLOCKS, loadNight, modelOf, SEALED } from './helpers.js';

const ctx = { nightId: 'night-1', lotNos: [1, 2, 3, 4], durationOf: (lot) => 20 + lot };
const hash = (lot) => formatHash('night-1', lot);
const apply = (state, action, c = ctx) => reduce(state, action, c);
const start = (options) => initialState(ctx, options);

test('a night starts at lot 1, playing at normal speed, with the lens on', () => {
  assert.deepEqual(start(), { lot: 1, t: 0, playing: true, speed: 1, lens: true, halt: true, hold: null, guess: null, bets: {}, shown: {}, mind: null });
});

test('a deep link chooses the first lot, an unknown lot falls back to the first played lot', () => {
  assert.equal(start({ lot: 3 }).lot, 3);
  assert.equal(start({ lot: 9 }).lot, 1);
  assert.equal(start({ lot: null }).lot, 1);
  assert.equal(initialState({ ...ctx, lotNos: [2, 5] }, { lot: 4 }).lot, 2);
});

test('with reduced motion the night starts paused with the lot fully shown', () => {
  const state = start({ reducedMotion: true });
  assert.equal(state.playing, false);
  assert.equal(state.t, 21);
});

test('going to a lot changes the address with one new history entry', () => {
  const { state, effects } = apply(start(), { type: 'goto', lot: 3 });
  assert.equal(state.lot, 3);
  assert.equal(state.t, 0, 'a playing lot starts from its first beat');
  assert.deepEqual(effects, [{ kind: 'push', hash: hash(3) }]);
});

test('going to the same lot, an unplayed lot or a nonsense lot does nothing', () => {
  const s = start();
  for (const lot of [1, 9, 0, -1, 2.5, '2', null, undefined]) {
    const result = apply(s, { type: 'goto', lot });
    assert.equal(result.state, s, String(lot));
    assert.deepEqual(result.effects, []);
  }
});

test('while paused a lot is shown complete, so a shared link shows everything', () => {
  const paused = { ...start(), playing: false, t: 3 };
  const { state } = apply(paused, { type: 'goto', lot: 2 });
  assert.equal(state.t, 22);
  assert.equal(state.playing, false);
});

test('next and previous stop at the ends', () => {
  const first = start();
  assert.equal(apply(first, { type: 'prev' }).state, first);
  const last = { ...start(), lot: 4 };
  assert.equal(apply(last, { type: 'next' }).state, last);
  assert.equal(apply(first, { type: 'next' }).state.lot, 2);
  assert.equal(apply(last, { type: 'prev' }).state.lot, 3);
  assert.deepEqual(apply(first, { type: 'next' }).effects, [{ kind: 'push', hash: hash(2) }]);
});

test('lots that were not played are skipped', () => {
  const gappy = { ...ctx, lotNos: [1, 3, 4] };
  const s = initialState(gappy);
  assert.equal(reduce(s, { type: 'next' }, gappy).state.lot, 3);
  assert.equal(reduce(s, { type: 'goto', lot: 2 }, gappy).state, s);
});

test('a change of address follows it and writes nothing back', () => {
  const { state, effects } = apply(start(), { type: 'hash', hash: hash(3) });
  assert.equal(state.lot, 3);
  assert.deepEqual(effects, []);
});

test('addresses that are not ours, or name no played lot or no known moment, are ignored', () => {
  const s = { ...start(), lot: 2 };
  for (const bad of ['', '#', '#/x', '#/n/night-1', '#/n/night-1/lot/9', '#/n/night-1/lot/0', '#/n/night-1/lot/2', '#/n/night-1/moment/3', null]) {
    const result = apply(s, { type: 'hash', hash: bad });
    assert.equal(result.state, s, String(bad));
    assert.deepEqual(result.effects, []);
  }
});

// A moment is a lot at a time: the page knows where each highlight begins.
const moments = { 3: { lot: 2, t: 7.5 }, 5: { lot: 4, t: 0 }, 6: { lot: 3, t: 1e9 }, 7: { lot: 9, t: 1 }, 8: { lot: 1, t: Number.NaN } };
const withMoments = { ...ctx, momentOf: (id) => moments[id] ?? null, reducedMotion: false };

test('an address of a moment goes to its lot at the time where it begins, and plays from there', () => {
  const result = apply(start(), { type: 'hash', hash: formatMomentHash('night-1', 3) }, withMoments);
  assert.equal(result.state.lot, 2);
  assert.equal(result.state.t, 7.5);
  assert.equal(result.state.playing, true);
  assert.deepEqual(result.effects, [], 'the address already changed, nothing is written back');
});

test('a moment plays even when the night was paused, unless motion is reduced', () => {
  const paused = { ...start(), playing: false, t: 12 };
  const plays = apply(paused, { type: 'hash', hash: formatMomentHash('night-1', 3) }, withMoments).state;
  assert.equal(plays.playing, true);
  assert.equal(plays.t, 7.5);
  const calm = apply(paused, { type: 'hash', hash: formatMomentHash('night-1', 3) }, { ...withMoments, reducedMotion: true }).state;
  assert.equal(calm.playing, false);
  assert.equal(calm.t, 22, 'shown complete, like every lot while paused');
});

test('a moment in the lot that is already on show still seeks to it, and the time stays inside the lot', () => {
  const inside = { ...start(), lot: 2, t: 15 };
  assert.equal(apply(inside, { type: 'hash', hash: formatMomentHash('night-1', 3) }, withMoments).state.t, 7.5);
  assert.equal(apply(start(), { type: 'hash', hash: formatMomentHash('night-1', 6) }, withMoments).state.t, 23, 'clamped to the end of lot 3');
  assert.equal(apply(start(), { type: 'hash', hash: formatMomentHash('night-1', 8) }, withMoments).state.t, 0, 'a time that is not a number is the start');
});

test('a moment that is unknown, or sits in a lot that was not played, changes nothing', () => {
  const s = { ...start(), lot: 2, t: 4 };
  for (const id of [4, 7, 99]) {
    const result = apply(s, { type: 'hash', hash: formatMomentHash('night-1', id) }, withMoments);
    assert.equal(result.state, s, String(id));
    assert.deepEqual(result.effects, []);
  }
  assert.equal(apply(s, { type: 'hash', hash: formatMomentHash('night-1', 3) }).state, s, 'a page with no moments ignores them');
});

test('a moment of another night still moves to the lot it names, and a moment that opens the night starts there', () => {
  assert.equal(apply(start(), { type: 'hash', hash: formatMomentHash('someone-else', 5) }, withMoments).state.lot, 4);
  const first = initialState(withMoments, { lot: 2, at: 7.5 });
  assert.equal(first.lot, 2);
  assert.equal(first.t, 7.5);
  assert.equal(initialState(withMoments, { lot: 2, at: 1e9 }).t, 22, 'clamped');
  assert.equal(initialState(withMoments, { lot: 2, at: Number.NaN }).t, 0);
  assert.equal(initialState(withMoments, { lot: 2, at: 7.5, reducedMotion: true }).t, 22, 'paused: complete');
});

test('an address of another night still moves to the lot it names', () => {
  assert.equal(apply(start(), { type: 'hash', hash: formatHash('someone-else', 4) }).state.lot, 4);
});

test('back and forward through a simulated history', () => {
  // A tiny browser: entries, a cursor, pushState, replaceState and traversal.
  const history = { entries: [hash(1)], at: 0 };
  let state = start();
  const run = (action) => {
    const result = apply(state, action);
    state = result.state;
    for (const effect of result.effects) {
      if (effect.kind === 'push') {
        history.entries.splice(history.at + 1, Infinity, effect.hash);
        history.at += 1;
      } else history.entries[history.at] = effect.hash;
    }
  };
  const go = (step) => {
    history.at += step;
    run({ type: 'hash', hash: history.entries[history.at] });
  };
  run({ type: 'goto', lot: 3 });
  run({ type: 'next' });
  assert.equal(state.lot, 4);
  go(-1);
  assert.equal(state.lot, 3);
  go(-1);
  assert.equal(state.lot, 1);
  go(1);
  assert.equal(state.lot, 3);
  run({ type: 'goto', lot: 2 });
  assert.equal(history.entries.length, 3, 'a new entry cut off the forward entries');
  go(1 - 1);
  assert.equal(state.lot, 2);
});

test('play, pause and toggle', () => {
  const playing = start();
  const paused = apply(playing, { type: 'pause' }).state;
  assert.equal(paused.playing, false);
  assert.equal(apply(paused, { type: 'pause' }).state, paused);
  assert.equal(apply(paused, { type: 'play' }).state.playing, true);
  assert.equal(apply(playing, { type: 'play' }).state, playing);
  assert.equal(apply(playing, { type: 'toggle' }).state.playing, false);
  assert.equal(apply(paused, { type: 'toggle' }).state.playing, true);
});

test('play at the end of a lot moves on, and at the end of the night starts over', () => {
  const ended = { ...start(), playing: false, t: 21 };
  const next = apply(ended, { type: 'play' });
  assert.equal(next.state.lot, 2);
  assert.equal(next.state.t, 0);
  assert.equal(next.state.playing, true);
  assert.deepEqual(next.effects, [{ kind: 'push', hash: hash(2) }]);
  const over = { ...start(), lot: 4, playing: false, t: 24 };
  const again = apply(over, { type: 'play' });
  assert.equal(again.state.lot, 4);
  assert.equal(again.state.t, 0);
  assert.deepEqual(again.effects, []);
});

test('only the four speeds exist', () => {
  assert.deepEqual([...SPEEDS], [0.5, 1, 2, 4]);
  for (const value of SPEEDS) assert.equal(apply(start(), { type: 'speed', value }).state.speed, value);
  for (const value of [0, 3, -1, 8, '2', null, undefined, Number.NaN]) {
    const s = start();
    assert.equal(apply(s, { type: 'speed', value }).state, s, String(value));
  }
});

test('time advances by the tick times the speed', () => {
  let state = start();
  state = apply(state, { type: 'tick', dt: 0.1 }).state;
  assert.ok(Math.abs(state.t - 0.1) < 1e-9);
  state = apply({ ...state, speed: 4 }, { type: 'tick', dt: 0.1 }).state;
  assert.ok(Math.abs(state.t - 0.5) < 1e-9);
  state = apply({ ...state, speed: 0.5 }, { type: 'tick', dt: 0.1 }).state;
  assert.ok(Math.abs(state.t - 0.55) < 1e-9);
});

test('a long gap between frames cannot skip a lot', () => {
  const state = apply(start(), { type: 'tick', dt: 60 }).state;
  assert.equal(state.t, 0.25);
});

test('ticks while paused, or with no time, change nothing', () => {
  const paused = { ...start(), playing: false };
  assert.equal(apply(paused, { type: 'tick', dt: 1 }).state, paused);
  const s = start();
  for (const dt of [0, -1, Number.NaN, undefined, 'x']) assert.equal(apply(s, { type: 'tick', dt }).state, s, String(dt));
});

test('at the end of a lot playback moves on by itself and replaces the history entry', () => {
  const near = { ...start(), t: 20.9 };
  const { state, effects } = apply(near, { type: 'tick', dt: 0.2 });
  assert.equal(state.lot, 2);
  assert.equal(state.t, 0);
  assert.equal(state.playing, true);
  assert.deepEqual(effects, [{ kind: 'replace', hash: hash(2) }]);
});

test('a night that plays through adds no history entries of its own', () => {
  let state = start();
  const kinds = [];
  for (let i = 0; i < 2000 && state.playing; i += 1) {
    const result = apply({ ...state, speed: 4 }, { type: 'tick', dt: 0.25 });
    state = result.state;
    kinds.push(...result.effects.map((e) => e.kind));
  }
  assert.deepEqual(kinds, ['replace', 'replace', 'replace']);
  assert.equal(state.lot, 4);
});

test('at the end of the night playback stops with the last lot complete', () => {
  const end = { ...start(), lot: 4, t: 24.9 };
  const { state, effects } = apply(end, { type: 'tick', dt: 0.25 });
  assert.equal(state.playing, false);
  assert.equal(state.t, 24);
  assert.equal(state.lot, 4);
  assert.deepEqual(effects, []);
});

test('seeking stays inside the lot and keeps playing', () => {
  const s = start();
  assert.equal(apply(s, { type: 'seek', t: 7 }).state.t, 7);
  assert.equal(apply(s, { type: 'seek', t: -3 }).state.t, 0);
  assert.equal(apply(s, { type: 'seek', t: 1e9 }).state.t, 21);
  assert.equal(apply(s, { type: 'seek', t: Number.NaN }).state.t, 0);
  assert.equal(apply(s, { type: 'seek', t: 7 }).state.playing, true);
});

test('without the scripts of the lots the lens is a switch of its own and does not move the clock', () => {
  const s = { ...start(), t: 5 };
  const off = apply(s, { type: 'lens', value: false }).state;
  assert.equal(off.lens, false);
  assert.equal(off.t, 5);
  assert.equal(apply(off, { type: 'lens', value: true }).state.lens, true);
});

test('unknown actions do nothing and states are never changed in place', () => {
  const s = Object.freeze(start());
  assert.equal(apply(s, { type: 'dance' }).state, s);
  assert.doesNotThrow(() => apply(s, { type: 'tick', dt: 0.1 }));
  assert.doesNotThrow(() => apply(s, { type: 'goto', lot: 2 }));
});

// -------------------------------------------------------------------- the stop at the hammer

// Every lot here has two lines and a bid animation of 10 seconds, with the hammer at second 4
// and the next new thing at second 7. The two sides of the lens are scripts of different
// lengths, so that carrying the clock from one side to the other has something to do.
const twoLines = { talk: [{ seat: 1, text: 'a' }, { seat: 2, text: 'b' }], host: 'h' };
const readings = {
  true: { lines: [27, 45], host: 36 },
  false: { lines: [18, 27], host: 0 },
};
const scripts = Object.fromEntries(
  Object.entries(readings).map(([lens, reading]) => [lens, buildScript(twoLines, 10, 4, { reading, afterHammer: 7 })]),
);
const staged = { ...ctx, durationOf: (lot, lens = true) => scripts[lens].duration, scriptOf: (lot, lens = true) => scripts[lens] };
const lit = scripts.true;
const dark = scripts.false;
const on = (state, action) => reduce(state, action, staged).state;
const running = (change = {}) => ({ ...initialState(staged), ...change });
const atHammer = (change = {}) => running({ t: lit.stopAt, hold: 'hammer', shown: { 1: 'hammer' }, ...change });

test('the clock runs while the viewer wants it and nothing holds it', () => {
  assert.equal(isMoving(running()), true);
  assert.equal(isMoving(running({ playing: false })), false);
  assert.equal(isMoving(running({ hold: 'hammer' })), false);
  assert.equal(isMoving(running({ playing: false, hold: 'hammer' })), false);
});

test('a tick that reaches the hammer stops on it, however long the step and whatever the speed', () => {
  for (const speed of SPEEDS) {
    for (const dt of [0.001, 0.016, 0.1, 0.25, 5]) {
      for (const from of [lit.bidStart, lit.hammerAt, lit.stopAt - 0.3, lit.stopAt - 1e-6]) {
        let state = running({ speed, t: from });
        for (let i = 0; i < 100_000 && state.hold === null; i += 1) state = on(state, { type: 'tick', dt });
        assert.equal(state.t, lit.stopAt, `${speed} ${dt} ${from}`);
        assert.equal(state.hold, 'hammer');
        assert.equal(state.playing, true, 'the viewer did not press pause');
        assert.equal(state.lot, 1);
      }
    }
  }
});

test('held at the hammer, the clock stands, and pause has nothing to pause', () => {
  const held = atHammer();
  assert.equal(on(held, { type: 'tick', dt: 0.25 }), held);
  assert.equal(on(held, { type: 'pause' }), held);
});

test('play and toggle go on from the hammer at the next new thing, and do not stop there again', () => {
  for (const type of ['play', 'toggle']) {
    const state = on(atHammer(), { type });
    assert.equal(state.hold, null, type);
    assert.equal(state.playing, true);
    assert.equal(state.t, lit.resumeAt);
    const later = on(state, { type: 'tick', dt: 0.25 });
    assert.equal(later.hold, null);
    assert.ok(later.t > lit.resumeAt);
  }
  assert.equal(on(atHammer({ t: lit.resumeAt + 1 }), { type: 'play' }).t, lit.resumeAt + 1, 'never back in time');
});

test('with the switch off nothing stops, and switching it off while held goes on', () => {
  let state = running({ t: lit.stopAt - 0.1, halt: false });
  state = on(state, { type: 'tick', dt: 0.25 });
  assert.equal(state.hold, null);
  assert.ok(state.t > lit.stopAt);
  const s = running();
  assert.equal(on(s, { type: 'halt', value: true }), s, 'the same value changes nothing');
  assert.equal(on(s, { type: 'halt', value: false }).halt, false);
  assert.deepEqual(on(atHammer(), { type: 'halt', value: false }), { ...atHammer(), halt: false, hold: null, t: lit.resumeAt });
  const paused = running({ playing: false, t: 3, halt: false });
  assert.deepEqual(on(paused, { type: 'halt', value: true }), { ...paused, halt: true }, 'switching it on plays nothing');
});

test('going to another lot, to a moment or elsewhere in the lot drops the hold', () => {
  const moment = { ...staged, momentOf: () => ({ lot: 1, t: 2 }) };
  for (const action of [{ type: 'goto', lot: 2 }, { type: 'next' }, { type: 'hash', hash: hash(3) }, { type: 'seek', t: 1 }]) {
    assert.equal(on(atHammer(), action).hold, null, action.type);
  }
  assert.equal(on(atHammer({ lot: 2 }), { type: 'prev' }).hold, null);
  assert.equal(reduce(atHammer(), { type: 'hash', hash: formatMomentHash('night-1', 1) }, moment).state.hold, null);
  const past = on(atHammer(), { type: 'seek', t: lit.stopAt + 1 });
  assert.equal(on(past, { type: 'tick', dt: 0.25 }).hold, null, 'dragging past the hammer is no stop');
  let again = on(atHammer(), { type: 'seek', t: lit.stopAt - 0.1 });
  again = on(again, { type: 'tick', dt: 0.25 });
  assert.equal(again.hold, 'hammer', 'and playing from before it stops there again');
});

test('the lens keeps the place in the lot, and held at the hammer it stays held there', () => {
  assert.notEqual(lit.stopAt, dark.stopAt, 'the lines take longer to read with the lens');
  const held = on(atHammer(), { type: 'lens', value: false });
  assert.deepEqual(held, { ...atHammer(), lens: false, t: dark.stopAt });
  assert.deepEqual(on(held, { type: 'lens', value: true }), atHammer());
  assert.equal(on(held, { type: 'lens', value: false }), held, 'the same value changes nothing');
  for (const playing of [true, false]) {
    const s = running({ playing, t: lit.bidStart + 2 });
    const off = on(s, { type: 'lens', value: false });
    assert.equal(off.t, sameMoment(lit, dark, s.t), 'the same moment of the bids');
    assert.equal(off.playing, playing);
    assert.equal(off.hold, null);
  }
});

test('the next line: the start of each line in turn, then the bids, playing or paused', () => {
  const [first, second] = lit.beats.filter((beat) => beat.kind === 'talk');
  for (const playing of [true, false]) {
    let state = running({ playing, t: 0.5 });
    state = on(state, { type: 'line' });
    assert.equal(state.t, first.start);
    state = on(state, { type: 'line' });
    assert.equal(state.t, second.start);
    state = on(state, { type: 'line' });
    assert.equal(state.t, lit.bidStart);
    assert.equal(state.playing, playing);
    assert.equal(on(state, { type: 'line' }), state, 'nothing in the bids');
  }
  const s = running({ t: 0.5 });
  assert.equal(reduce(s, { type: 'line' }, ctx).state, s, 'a page without the scripts has no lines to step through');
});

test('the new actions never change a state in place', () => {
  for (const state of [running(), running({ playing: false }), atHammer()]) {
    Object.freeze(state);
    for (const action of [{ type: 'halt', value: false }, { type: 'line' }, { type: 'play' }, { type: 'toggle' }, { type: 'lens', value: false }, { type: 'seek', t: 1 }, { type: 'tick', dt: 0.25 }]) {
      assert.doesNotThrow(() => on(state, action), action.type);
    }
  }
});

// ------------------------------------------------- the stretch with nothing new after the hammer

// The same lot with a stretch from the 5.5th second of its bids, which the next new thing ends.
const quiet = Object.fromEntries(
  Object.entries(readings).map(([lens, reading]) => [lens, buildScript(twoLines, 10, 4, { reading, afterHammer: 7, quiet: 5.5 })]),
);
const calm = { ...ctx, durationOf: (lot, lens = true) => quiet[lens].duration, scriptOf: (lot, lens = true) => quiet[lens] };
const still = quiet.true;
const go = (state, action) => reduce(state, action, calm).state;
const watching = (change = {}) => ({ ...initialState(calm), ...change });

test('playing goes over the stretch with nothing new, at every speed, with the stop at the hammer off', () => {
  for (const speed of SPEEDS) {
    const state = go(watching({ halt: false, speed, t: still.quietAt - 0.1 }), { type: 'tick', dt: 0.25 });
    assert.equal(state.t, still.resumeAt, `${speed}`);
    assert.equal(state.hold, null);
    assert.equal(state.playing, true);
    assert.ok(go(state, { type: 'tick', dt: 0.25 }).t > still.resumeAt, 'and on from there as always');
  }
  const before = go(watching({ halt: false, t: still.quietAt - 1 }), { type: 'tick', dt: 0.25 });
  assert.equal(before.t, still.quietAt - 0.75, 'not a moment before the stretch');
});

test('with the stop on, the page stops at the hammer first and then goes on after the stretch', () => {
  let state = watching({ t: still.hammerAt - 0.1 });
  state = go(state, { type: 'tick', dt: 0.25 });
  assert.deepEqual([state.t, state.hold], [still.stopAt, 'hammer']);
  assert.equal(go(state, { type: 'play' }).t, still.resumeAt);
});

test('the bar can be dragged into the stretch, and playing from there goes over it', () => {
  const dragged = go(watching(), { type: 'seek', t: still.quietAt + 0.5 });
  assert.equal(dragged.t, still.quietAt + 0.5);
  assert.equal(go(dragged, { type: 'tick', dt: 0.25 }).t, still.resumeAt);
  const paused = go(watching({ playing: false, t: 2 }), { type: 'seek', t: still.quietAt + 0.5 });
  assert.equal(go(paused, { type: 'tick', dt: 0.25 }), paused, 'paused, nothing moves');
  assert.equal(go(go(paused, { type: 'play' }), { type: 'tick', dt: 0.25 }).t, still.resumeAt);
});

test('a lot without such a stretch plays through, and so does a script of the three-minute version', () => {
  const plain = buildScript(twoLines, 10, 4);
  assert.equal(plain.quietAt, null);
  for (const script of [lit, plain]) {
    const own = { ...staged, durationOf: () => script.duration, scriptOf: () => script };
    const from = script.hammerAt + 3.5; // where the other lot has its stretch
    const state = reduce({ ...initialState(own), halt: false, t: from }, { type: 'tick', dt: 0.25 }, own).state;
    assert.equal(state.t, from + 0.25);
  }
});

test('on real lots the box is not skipped at any speed, and English and Dutch lots are played through', () => {
  const sealed = modelOf(SEALED);
  const clocks = modelOf(CLOCKS);
  const published = indexReplay(loadNight('seasons/s1/s1-d01-r5/replay.json'));
  const cases = [
    [published, 5, true], // a blind box with two bids of nothing
    [sealed, 4, false], // a blind box without one: it opens as soon as the verdict has had its time
    [sealed, 3, true],
    [clocks, 1, false], // the English bar
    [clocks, 2, false], // the Dutch clock
  ];
  for (const [model, lotNo, stretch] of cases) {
    const lot = model.lot(lotNo);
    const anim = animationFor(lot.format);
    const rest = glancesOf(model, lot);
    const script = readingScriptOf(model, lot, anim, { guessLot: null });
    const own = { nightId: 'n', lotNos: [lotNo], durationOf: () => script.duration, scriptOf: () => script };
    assert.equal(script.quietAt !== null, stretch, `lot ${lotNo}`);
    for (const speed of SPEEDS) {
      let state = { ...initialState(own), halt: false, speed, t: script.bidStart };
      const times = [state.t];
      while (state.t < script.hostStart) {
        state = reduce(state, { type: 'tick', dt: 0.25 }, own).state;
        times.push(state.t);
      }
      const jumps = times.slice(1).filter((t, i) => Math.abs(t - times[i] - speed * 0.25) > 1e-9);
      assert.deepEqual(jumps, stretch ? [script.resumeAt] : [], `lot ${lotNo} at ${speed}x`);
      if (!stretch) continue;
      assert.ok(times.every((t) => t <= script.quietAt || t >= script.resumeAt), `lot ${lotNo} at ${speed}x`);
    }
    if (lot.format !== 'blind_box') continue;
    // The box opens at the very moment the page goes on to.
    const open = (t) => anim.frameAt(lot, t - script.bidStart, { rest }).reveal;
    assert.notEqual(open(script.resumeAt), null);
    assert.equal(open(script.resumeAt - 0.01), null);
  }
});
