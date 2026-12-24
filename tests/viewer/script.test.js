import assert from 'node:assert/strict';
import test from 'node:test';

import * as envelopes from '../../viewer/anim/envelopes.js';
import { animationFor } from '../../viewer/anim/index.js';
import { glancesOf, readingOf } from '../../viewer/lib/lines.js';
import { readingScriptOf } from '../../viewer/lib/pace.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { BEATS, buildScript, READING, readSeconds, sameMoment, stateAt, talkSeconds } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { CLOCKS, loadNight, modelOf, NIGHTS, SEALED } from './helpers.js';

const sealed = modelOf(SEALED);
const scriptOf = (model, lotNo) => {
  const lot = model.lot(lotNo);
  return buildScript(lot, animationFor(lot.format).duration(lot));
};

test('reading time grows with the line and stays between the bounds', () => {
  assert.equal(talkSeconds(''), BEATS.talkMin);
  assert.ok(talkSeconds('短') >= BEATS.talkMin);
  assert.equal(talkSeconds('字'.repeat(5000)), BEATS.talkMax);
  assert.ok(talkSeconds('字'.repeat(30)) > talkSeconds('字'.repeat(10)));
  assert.equal(talkSeconds('\u{1F600}'.repeat(10)), talkSeconds('x'.repeat(10)), 'counted in characters');
});

test('beats follow each other without gaps: card, one per line, bid, host, rest', () => {
  const script = scriptOf(sealed, 1);
  assert.deepEqual(script.beats.map((b) => b.kind), ['card', ...Array(6).fill('talk'), 'bid', 'host', 'tail']);
  assert.equal(script.beats[0].start, 0);
  for (let i = 1; i < script.beats.length; i += 1) assert.equal(script.beats[i].start, script.beats[i - 1].end);
  assert.equal(script.duration, script.beats.at(-1).end);
  assert.equal(script.bidStart, script.beats.find((b) => b.kind === 'bid').start);
  assert.deepEqual(script.beats.filter((b) => b.kind === 'talk').map((b) => b.seat), sealed.lot(1).talk_order);
});

test('the bid beat is as long as the animation says', () => {
  for (const [model, lotNo] of [[sealed, 1], [sealed, 4], [modelOf(CLOCKS), 1], [modelOf(CLOCKS), 2]]) {
    const lot = model.lot(lotNo);
    const script = scriptOf(model, lotNo);
    const bid = script.beats.find((b) => b.kind === 'bid');
    assert.ok(Math.abs(bid.end - bid.start - animationFor(lot.format).duration(lot)) < 1e-9);
  }
});

test('the script knows the second at which the hammer falls, on the clock of the lot', () => {
  const lot = sealed.lot(1);
  const script = buildScript(lot, 10, 4);
  assert.equal(script.hammerAt, script.bidStart + 4);
  assert.ok(script.hammerAt > script.bidStart && script.hammerAt < script.hostStart);
  assert.equal(buildScript(lot, 10).hammerAt, null, 'without being told it does not know');
  assert.equal(buildScript(lot, 10, null).hammerAt, null);
  assert.equal(buildScript(lot, 10, 99).hammerAt, script.bidStart + 10, 'never after the bid animation');
  assert.equal(buildScript(lot, 10, -3).hammerAt, script.bidStart, 'never before it');
  for (const odd of [NaN, Infinity, '4', undefined, {}]) assert.equal(buildScript(lot, 10, odd).hammerAt, null, String(odd));
  for (const lotNo of [1, 2, 3, 4]) {
    const stage = sealed.lot(lotNo);
    const anim = animationFor(stage.format);
    const real = buildScript(stage, anim.duration(stage), anim.hammerAt(stage));
    assert.equal(real.hammerAt, real.bidStart + anim.hammerAt(stage));
  }
});

test('a lot without a host line has no host beat length', () => {
  const lot = { ...sealed.lot(1), host: null };
  const without = buildScript(lot, 10);
  const host = without.beats.find((b) => b.kind === 'host');
  assert.equal(host.end, host.start);
  assert.equal(without.hasHost, false);
  assert.equal(stateAt(without, without.duration).hostShown, false);
  assert.equal(scriptOf(sealed, 1).hasHost, true);
});

test('before the start nothing is shown but the card', () => {
  const script = scriptOf(sealed, 1);
  const state = stateAt(script, 0);
  assert.equal(state.t, 0);
  assert.deepEqual(state.talks.map((x) => x.shown), Array(6).fill(false));
  assert.equal(state.speaker, null);
  assert.equal(state.bidT, null);
  assert.equal(state.hostShown, false);
  assert.equal(state.done, false);
});

test('lines appear one at a time, in order, and the speaker is the current line', () => {
  const script = scriptOf(sealed, 1);
  const talks = script.beats.filter((b) => b.kind === 'talk');
  let shownBefore = 0;
  for (const beat of talks) {
    const state = stateAt(script, beat.start + 0.01);
    const shown = state.talks.filter((x) => x.shown).length;
    assert.equal(shown, shownBefore + 1);
    shownBefore = shown;
    assert.equal(state.speaker, beat.seat);
    assert.equal(state.talks[beat.index].speaking, true);
    assert.deepEqual(Object.keys(state.talks[beat.index]).sort(), ['index', 'seat', 'shown', 'speaking'], 'a line is all there is to show');
  }
});

test('the bid animation starts after the last line and its clock is the time inside the beat', () => {
  const script = scriptOf(sealed, 2);
  assert.equal(stateAt(script, script.bidStart - 0.001).bidT, null);
  assert.equal(stateAt(script, script.bidStart).bidT, 0);
  assert.equal(stateAt(script, script.bidStart + 1.5).bidT, 1.5);
  assert.equal(stateAt(script, script.duration).bidT, script.bidSeconds, 'capped at its length');
  assert.equal(stateAt(script, script.bidStart - 0.001).talks.filter((x) => x.shown).length, 6);
});

test('the host line comes after the bid and the lot ends done', () => {
  const script = scriptOf(sealed, 3);
  assert.equal(stateAt(script, script.hostStart - 0.001).hostShown, false);
  assert.equal(stateAt(script, script.hostStart).hostShown, true);
  const end = stateAt(script, script.duration);
  assert.equal(end.done, true);
  assert.equal(end.hostShown, true);
  assert.deepEqual(end.talks.map((x) => x.shown), Array(6).fill(true));
});

test('time outside the lot is clamped, and nonsense is zero', () => {
  const script = scriptOf(sealed, 1);
  assert.equal(stateAt(script, -5).t, 0);
  assert.equal(stateAt(script, 1e9).t, script.duration);
  for (const bad of [Number.NaN, undefined, 'x', null]) assert.equal(stateAt(script, bad).t, 0);
});

test('stateAt is a pure function of the script and the time', () => {
  const script = scriptOf(sealed, 1);
  const before = JSON.stringify(script);
  const a = stateAt(script, 7.3);
  const b = stateAt(script, 7.3);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(script), before);
});

test('a lot nobody spoke in still plays', () => {
  const lot = { ...sealed.lot(1), talk: [] };
  const script = buildScript(lot, 10);
  assert.deepEqual(script.beats.map((b) => b.kind), ['card', 'bid', 'host', 'tail']);
  assert.deepEqual(stateAt(script, 3).talks, []);
});

// ----------------------------------------------------------------------- the reading pace

const near = (a, b, message = '') => assert.ok(Math.abs(a - b) < 1e-6, `${message} ${a} is not ${b}`);
const lengthOf = (beat) => beat.end - beat.start;
const talkBeats = (script) => script.beats.filter((beat) => beat.kind === 'talk');
const beatOf = (script, kind) => script.beats.find((beat) => beat.kind === kind);

/** A lot of three lines, and what there is to read in it with and without the lens. */
const lines = { talk: [{ seat: 1, text: 'a' }, { seat: 2, text: 'b' }, { seat: 3, text: 'c' }], host: 'h' };
const withLens = { lines: [45, 3, 1000], host: 90 };
const without = { lines: [45, 3, 1000], host: 0 };
const paced = (reading, lot = lines) => buildScript(lot, 10, 4, { reading, afterHammer: 7 });

test('the time to read is a moment to find the text and a share per character, within bounds', () => {
  assert.deepEqual(READING, { perSecond: 9, base: 0.6, least: 1.5, most: 18, glance: 18, ask: 6, askFirst: 12 });
  assert.ok(Object.isFrozen(READING));
  assert.equal(readSeconds(0), READING.least);
  assert.equal(readSeconds(3), READING.least);
  near(readSeconds(45), 0.6 + 5);
  near(readSeconds(90), 0.6 + 10);
  assert.equal(readSeconds(1000), READING.most);
});

test('a line stays as long as what was said takes to read', () => {
  const script = paced(withLens);
  const [first, second, third] = talkBeats(script);
  near(lengthOf(first), 0.6 + 45 / 9);
  near(lengthOf(second), READING.least, 'a short line stays the least time');
  near(lengthOf(third), READING.most, 'and a long one no longer than the most');
  assert.ok(talkBeats(script).every((beat) => !('thoughtAt' in beat)), 'what was thought is not read before the hammer');
  assert.equal(beatOf(script, 'card').end, BEATS.card);
  near(lengthOf(beatOf(script, 'bid')), 10);
  near(lengthOf(beatOf(script, 'tail')), BEATS.tail);
  for (let i = 1; i < script.beats.length; i += 1) assert.equal(script.beats[i].start, script.beats[i - 1].end);
});

test('the host stays as long as his line takes to read, at least as long as before and at most the most', () => {
  const hostOf = (host) => paced({ ...withLens, host });
  near(lengthOf(beatOf(hostOf(90), 'host')), 0.6 + 90 / 9);
  near(lengthOf(beatOf(hostOf(1), 'host')), BEATS.host);
  near(lengthOf(beatOf(hostOf(9000), 'host')), READING.most);
  const none = hostOf(0);
  assert.equal(lengthOf(beatOf(none, 'host')), 0);
  assert.equal(none.hasHost, false, 'with the lens off there is no host, although the lot has a line');
  assert.equal(stateAt(none, none.duration).hostShown, false);
});

test('the asking is a beat of its own between the last line and the bids', () => {
  const script = buildScript(lines, 10, 4, { reading: withLens, afterHammer: 7, ask: 6 });
  assert.deepEqual(script.beats.map((beat) => beat.kind), ['card', 'talk', 'talk', 'talk', 'ask', 'bid', 'host', 'tail']);
  const beat = beatOf(script, 'ask');
  assert.equal(script.askAt, beat.start);
  assert.equal(script.askAt, talkBeats(script).at(-1).end);
  assert.equal(script.bidStart, beat.end);
  near(lengthOf(beat), 6);
  assert.equal(stateAt(script, script.askAt - 0.001).ask, null);
  assert.deepEqual(stateAt(script, script.askAt).ask, { left: 1 });
  near(stateAt(script, script.askAt + 1.5).ask.left, 0.75);
  near(stateAt(script, script.bidStart - 0.0006).ask.left, 0.0001);
  assert.equal(stateAt(script, script.bidStart).ask, null);
  assert.equal(stateAt(script, script.askAt + 1).bidT, null, 'the bids have not begun');
  near(script.hammerAt, script.bidStart + 4);
  for (const ask of [undefined, 0, -1]) {
    const without = buildScript(lines, 10, 4, { reading: withLens, afterHammer: 7, ask });
    assert.equal(without.askAt, null, String(ask));
    assert.equal(without.beats.some((b) => b.kind === 'ask'), false);
    assert.equal(stateAt(without, without.bidStart - 0.001).ask, null);
    near(without.bidStart, script.askAt);
  }
});

test('the page stops just after the hammer and goes on at the next new thing', () => {
  const script = paced(withLens);
  near(script.hammerAt, script.bidStart + 4);
  near(script.stopAt, script.hammerAt + 0.02);
  assert.ok(script.stopAt > script.hammerAt);
  near(script.resumeAt, script.bidStart + 7);
  const at = (hammer, afterHammer) => buildScript(lines, 10, hammer, { reading: withLens, afterHammer });
  assert.equal(at(10, null).stopAt, at(10, null).hostStart, 'never past the bids');
  assert.equal(at(null, null).stopAt, null, 'no hammer, no stop');
  for (const afterHammer of [null, undefined, 10, 99]) assert.equal(at(4, afterHammer).resumeAt, at(4, afterHammer).hostStart, String(afterHammer));
  near(at(4, -1).resumeAt, at(4, -1).bidStart);
});

test('without a reading the script is the one of the three-minute version, field for field', () => {
  for (const [model, lotNo] of [[sealed, 1], [sealed, 3], [sealed, 4], [modelOf(CLOCKS), 2]]) {
    const lot = model.lot(lotNo);
    const anim = animationFor(lot.format);
    const bidSeconds = anim.duration(lot);
    const hammer = anim.hammerAt(lot);
    const beats = [];
    let at = 0;
    const push = (kind, length, extra = {}) => {
      beats.push({ kind, start: at, end: at + length, ...extra });
      at += length;
    };
    push('card', BEATS.card);
    lot.talk.forEach((line, index) => push('talk', talkSeconds(line.text), { index, seat: line.seat }));
    const bidStart = at;
    push('bid', bidSeconds);
    const hostStart = at;
    push('host', lot.host ? BEATS.host : 0);
    push('tail', BEATS.tail);
    for (const options of [undefined, {}, { reading: null, afterHammer: null }]) {
      const { stopAt, resumeAt, ...rest } = buildScript(lot, bidSeconds, hammer, options);
      assert.deepEqual(rest, { beats, duration: at, askAt: null, bidStart, bidSeconds, hostStart, hasHost: Boolean(lot.host), hammerAt: bidStart + hammer, quietAt: null, turnAt: {} });
      assert.equal(resumeAt, hostStart);
      near(stopAt, bidStart + hammer + 0.02);
    }
  }
});

test('the stretch with nothing new after the hammer, from where playback goes over to the next thing', () => {
  const at = (quiet, afterHammer = 7) => buildScript(lines, 10, 4, { reading: withLens, afterHammer, quiet });
  const script = at(6);
  near(script.quietAt, script.bidStart + 6);
  near(script.resumeAt, script.bidStart + 7);
  assert.ok(script.quietAt > script.stopAt);
  near(at(6, null).resumeAt, at(6, null).hostStart, 'nothing new until the host');
  near(at(6, null).quietAt, at(6, null).bidStart + 6);
  assert.equal(at(99, null).quietAt, null, 'the animation is over by then');
  near(at(-1).quietAt, at(-1).bidStart, 'never before the bids');
  for (const [quiet, why] of [[null, 'not told'], [undefined, 'not told'], [NaN, 'not a number'], [7, 'no time between'], [8, 'later than the next thing'], [7 - 1e-9, 'a rounding error is no stretch'], ['6', 'not a number']]) {
    assert.equal(at(quiet).quietAt, null, `${String(quiet)}: ${why}`);
  }
  assert.equal(buildScript(lines, 10, 4, { reading: withLens, afterHammer: 7 }).quietAt, null);
  // A sum that rounds down would leave the animation short of the moment it was given.
  for (let i = 0; i < 400; i += 1) {
    const quiet = 3 + i * 0.01;
    const odd = buildScript({ talk: [{ seat: 1, text: 'a'.repeat(i) }], host: 'h' }, 10, 4, { reading: { lines: [i], host: 1 }, quiet });
    assert.ok(odd.quietAt === null || odd.quietAt - odd.bidStart >= quiet, `${quiet}`);
  }
});

test('the moment the bid of each seat comes up, on the clock of the lot', () => {
  const script = buildScript(lines, 10, 4, { reading: withLens, turns: { 1: 0, 2: 2.5, 3: 10, 4: 99, 5: -1 } });
  near(script.turnAt[1], script.bidStart);
  near(script.turnAt[2], script.bidStart + 2.5);
  near(script.turnAt[3], script.bidStart + 10);
  near(script.turnAt[4], script.bidStart + 10, 'never past the bids');
  near(script.turnAt[5], script.bidStart, 'never before them');
  assert.deepEqual(Object.keys(script.turnAt), ['1', '2', '3', '4', '5']);
  for (const turns of [undefined, null, {}]) assert.deepEqual(buildScript(lines, 10, 4, { reading: withLens, turns }).turnAt, {});
  assert.deepEqual(buildScript(lines, 10, 4).turnAt, {});
  // A sum that rounds down would leave the animation short of the moment it was given.
  for (let i = 0; i < 400; i += 1) {
    const turn = 3 + i * 0.01;
    const odd = buildScript({ talk: [{ seat: 1, text: 'a'.repeat(i) }], host: 'h' }, 10, 4, { reading: { lines: [i], host: 1 }, turns: { 1: turn } });
    assert.ok(odd.turnAt[1] - odd.bidStart >= turn, `${turn}`);
  }
});

test('the envelopes have such a stretch once the verdict has had its time; the English bar and the Dutch clock have none', () => {
  let stretches = 0;
  const nights = [...NIGHTS.map((path) => indexReplay(loadNight(path))), sealed, modelOf(CLOCKS)];
  for (const model of nights) {
    for (const lot of model.lots) {
      const anim = animationFor(lot.format);
      const rest = glancesOf(model, lot);
      const script = readingScriptOf(model, lot, anim);
      const where = `${model.night.id} lot ${lot.lot}`;
      if (anim.id !== 'envelopes') {
        assert.equal(anim.quietFrom(lot, rest), anim.afterHammer(lot, rest), where);
        assert.equal(script.quietAt, null, where);
        continue;
      }
      const quiet = anim.hammerAt(lot, rest) + envelopes.TIMING.verdict;
      assert.equal(anim.quietFrom(lot, rest), quiet, where);
      const wanted = anim.afterHammer(lot, rest) - quiet > 1e-6;
      assert.equal(script.quietAt !== null, wanted, where);
      if (!wanted) continue;
      near(script.quietAt, script.bidStart + quiet, where);
      assert.ok(script.quietAt > script.stopAt && script.quietAt < script.resumeAt, where);
      stretches += 1;
    }
  }
  assert.ok(stretches > 30, `${stretches} stretches`);
});

test('switching the lens keeps the beat: the same offset when the beat is as long, else the same share of it', () => {
  const on = paced(withLens);
  const off = paced({ lines: [20, 3, 1000], host: 0 }); // a first line of another length, to carry across
  const [first] = talkBeats(on);
  const [plain] = talkBeats(off);
  assert.equal(sameMoment(on, off, 0.5), 0.5, 'the card');
  near(sameMoment(on, off, first.start + 2), plain.start + (2 / lengthOf(first)) * lengthOf(plain), 'while it is said');
  near(sameMoment(on, off, on.bidStart + 3), off.bidStart + 3, 'in the bids');
  near(sameMoment(off, on, off.bidStart + 3), on.bidStart + 3);
  near(sameMoment(on, off, on.hostStart + 1), off.hostStart, 'a beat of no length takes every moment to its place');
  near(sameMoment(off, on, off.hostStart), beatOf(on, 'tail').start, 'and holds none of its own');
  assert.equal(sameMoment(on, off, on.duration), off.duration, 'the end');
  assert.equal(sameMoment(on, off, on.duration + 5), off.duration);
  assert.equal(sameMoment(on, off, -3), 0);
  assert.equal(sameMoment(on, off, Number.NaN), 0);
  near(sameMoment(off, on, sameMoment(on, off, on.bidStart + 3)), on.bidStart + 3, 'there and back');
});

test('what there is to read before the hammer: the public line and the pledge, and the host', () => {
  const pledge = { target: 2, kind: 'no_bid', amount: null };
  const lot = { lot: 1, talk: [{ seat: 1, text: ' x y ', pledge: null }, { seat: 2, text: '', pledge }], host: 'h h' };
  const model = {
    lots: [lot],
    codename: () => 'n',
    thoughts: () => [{ phase: 'sealed', text: 'not this one' }, { phase: 'talk', text: 'a b\u{1F600}' }],
    guess: () => null,
    pledges: [],
  };
  const counted = (text) => Array.from(text.replace(/\s/g, '')).length;
  const silent = counted(STR.stage.silent) + counted(STR.stage.pledge(pledge, () => '「n」'));
  // The first pledge of the night is in this lot, so its line also counts the note under it. A
  // lot without a tier or a format has nothing to explain on its card.
  const lines = [2, silent + counted(STR.notes.pledgeAny)];
  assert.deepEqual(readingOf(model, lot, true), { lines, host: 2, card: 0 });
  assert.deepEqual(readingOf(model, lot, false), { lines, host: 0, card: 0 }, 'what was thought is read later');
  assert.equal(readingOf(model, { ...lot, host: null }, true).host, 0);
  assert.deepEqual(glancesOf(model, lot), { 1: 2 / READING.glance, 2: silent / READING.glance }, 'a second look has no note');
});
