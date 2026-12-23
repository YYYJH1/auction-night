// The words that the page explains where they come up (lib/notes.js, ui/note.js): the tier and the
// auction format on the lot card, a pledge in the talk, and the reading of another purse after
// the hammer. What is remembered and when a note shows, which sentence a lot gets, what the stage
// does from lot to lot, that nothing of it tells how a lot ends, and the time a reader is given.
// Also what the top bar calls a night (nightName in lib/format.js).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { FORMAT_KEYS, formatTitle, nightName } from '../../viewer/lib/format.js';
import { cardNotes, firstLots, isOpen, meet, newNotes, pledgeNote, press, readingNote } from '../../viewer/lib/notes.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { BEATS, READING, talkSeconds } from '../../viewer/lib/script.js';
import { STR } from '../../viewer/lib/strings.js';
import { createStage } from '../../viewer/ui/stage.js';
import { withPage } from './app_harness.js';
import { FakeDocument, serialize } from './fake_dom.js';
import { fixture, indexModel, loadNight, NIGHTS, SEALED, VIEWER } from './helpers.js';

const nights = NIGHTS.map((path) => [path, indexReplay(loadNight(path))]);
const demo = nights[0][1];
const season = nights.slice(1).map(([, model]) => model);

function build(model) {
  const sent = [];
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  return { root, sent, stage: createStage(doc, root, model, { act: (action) => sent.push(action) }) };
}

const one = (root, selector) => root.querySelector(selector);
const all = (root, selector) => root.querySelectorAll(selector);
const text = (el) => el.textContent;

/** Whether an element is in the picture: nothing around it, nor it, is hidden or out of the page. */
function inPage(el) {
  for (let node = el; node !== null && node.nodeType === 1; node = node.parentNode) {
    if (node.hasAttribute('hidden') || node.classList.contains('is-pending')) return false;
  }
  return true;
}

/** The word of the tier of a lot: a blind box has one of its own. */
const tierWord = (lot) => (lot.format === 'blind_box' ? 'tier-box' : 'tier');

/** The word that a note explains, by its id. */
const wordOf = (note, lot) => ({ 'note-tier': tierWord(lot), 'note-format': lot.format, 'note-read': 'reading' })[note.getAttribute('id')] ?? 'pledge';

/** The words whose notes are in the picture, each once. */
const shownWords = (root, lot) => [...new Set(all(root, '.note').filter(inPage).map((note) => wordOf(note, lot)))].sort();

/** The button that opens the note with this id. */
const buttonOf = (root, id) => one(root, `[aria-controls="${id}"]`);

/** The lot in which each word of a card, and the pledge, comes up first, read off the replay. */
function firstsOf(model) {
  const firsts = {};
  for (const lot of model.lots) {
    const here = [];
    if (typeof lot.item?.tier === 'number') here.push(tierWord(lot));
    if (Object.keys(STR.notes.formats).includes(lot.format)) here.push(lot.format);
    if (lot.talk.some((line) => Boolean(line.pledge))) here.push('pledge');
    for (const word of here) firsts[word] ??= lot.lot;
  }
  return firsts;
}

/** The sentence that belongs under a pledge made on lot `lotNo`. */
function sentenceOn(pledge, lotNo) {
  if (pledge.lot === lotNo) return STR.notes.pledge;
  return pledge.lot !== null && pledge.lot > lotNo ? STR.notes.pledgeLater(pledge.lot) : STR.notes.pledgeAny;
}

// ---------------------------------------------------------------- what is remembered

test('nothing is met and nothing is open at the start', () => {
  const notes = newNotes();
  assert.equal(notes.first.size, 0);
  assert.equal(notes.open.size, 0);
  assert.equal(isOpen(notes, 'tier', 1), false);
});

test('a note shows in the lot that met its word, not in the next, and again on the way back', () => {
  const notes = newNotes();
  meet(notes, 'dutch', 3);
  assert.equal(isOpen(notes, 'dutch', 3), true, 'the first time');
  meet(notes, 'dutch', 4);
  assert.equal(notes.first.get('dutch'), 3, 'a later lot does not take its place');
  assert.equal(isOpen(notes, 'dutch', 4), false, 'the next lot');
  assert.equal(isOpen(notes, 'dutch', 3), true, 'back on the lot that met it');
  assert.equal(isOpen(notes, 'tier', 3), false, 'another word');
});

test('where a note waits to be asked for, meeting its word shows nothing', () => {
  const notes = newNotes();
  meet(notes, 'pledge', 2);
  assert.equal(isOpen(notes, 'pledge', 2, false), false);
  press(notes, 'pledge', 2, false);
  assert.equal(isOpen(notes, 'pledge', 2, false), true, 'pressed, it shows');
  press(notes, 'pledge', 2, false);
  assert.equal(isOpen(notes, 'pledge', 2, false), false);
  assert.equal(isOpen(notes, 'pledge', 2), false, 'and it does not come back by itself in this lot');
});

test('a press opens a shut note, which stays open from lot to lot until it is pressed again', () => {
  const notes = newNotes();
  meet(notes, 'all_pay', 3);
  press(notes, 'all_pay', 5);
  for (const lotNo of [3, 4, 5, 9]) assert.equal(isOpen(notes, 'all_pay', lotNo), true, `lot ${lotNo}`);
  assert.equal(isOpen(notes, 'all_pay', 7, false), true, 'where a note waits to be asked for, too');
  press(notes, 'all_pay', 9);
  for (const lotNo of [4, 5, 9]) assert.equal(isOpen(notes, 'all_pay', lotNo), false, `lot ${lotNo}`);
  assert.equal(isOpen(notes, 'all_pay', 3), true, 'the lot that met the word is as it was: it was not closed there');
});

test('closed in the lot that met it, a note does not show by itself again, however often the lot is drawn', () => {
  const notes = newNotes();
  meet(notes, 'tier', 1);
  press(notes, 'tier', 1);
  assert.equal(isOpen(notes, 'tier', 1), false);
  meet(notes, 'tier', 1); // the lot is drawn again
  assert.equal(isOpen(notes, 'tier', 1), false);
  meet(notes, 'tier', 2);
  assert.equal(isOpen(notes, 'tier', 2), false, 'nor in another lot');
  press(notes, 'tier', 1);
  assert.equal(isOpen(notes, 'tier', 1), true, 'a press still opens it');
  assert.equal(isOpen(notes, 'tier', 2), true);
});

test('a word opened before any lot met it stays open when one does', () => {
  const notes = newNotes();
  press(notes, 'english', 4, false);
  meet(notes, 'english', 6);
  assert.equal(isOpen(notes, 'english', 4), true);
  assert.equal(isOpen(notes, 'english', 6), true);
});

// ---------------------------------------------------------------- which sentence

const madeUp = (format, tier = 100) => ({ lot: 2, format, item: tier === null ? null : { tier }, talk: [] });

test('the card has a note for the tier and one for each of the six formats', () => {
  assert.equal(FORMAT_KEYS.length, 6);
  for (const format of FORMAT_KEYS) {
    const worth = format === 'blind_box' ? STR.notes.tierBox(100) : STR.notes.tier(100);
    assert.deepEqual(cardNotes(madeUp(format)), [
      { word: format === 'blind_box' ? 'tier-box' : 'tier', label: STR.stage.tier(100), text: worth },
      { word: format, label: formatTitle(format), text: STR.notes.formats[format] },
    ]);
  }
  assert.notEqual(STR.notes.tier(100), STR.notes.tierBox(100), 'a box has a sentence of its own');
  assert.equal(new Set(Object.values(STR.notes.formats)).size, 6);
});

test('the sentences on the box, the blind box and the falling price say how each of them is settled', () => {
  assert.equal(STR.notes.tierBox(300), '箱子里值多少，开箱才知道，可能比 300 低很多，也可能高很多。');
  assert.equal(STR.notes.formats.blind_box, '出价最高的人拿走，付第二名写的价。每人只拿到一个不太准的鉴定价，偏高的人最容易买贵。');
  assert.equal(STR.notes.formats.dutch, '价格从高往低一档一档降，先降到谁写的价，谁就按这一档买走，两人同档就抽签。');
});

test('a lot without a tier, or with a format that is not known, has no note for that label', () => {
  assert.deepEqual(cardNotes(madeUp('dutch', null)).map((note) => note.word), ['dutch']);
  assert.deepEqual(cardNotes(madeUp('raffle')).map((note) => note.word), ['tier']);
  assert.deepEqual(cardNotes(madeUp('unknown', null)), []);
});

test('the note on a pledge goes by the lot that the pledge is about', () => {
  assert.equal(pledgeNote({ lot: 3 }, 3), STR.notes.pledge);
  assert.equal(pledgeNote({ lot: 5 }, 3), STR.notes.pledgeLater(5));
  assert.equal(pledgeNote({ lot: null }, 3), STR.notes.pledgeAny);
  assert.equal(pledgeNote({ lot: 1 }, 3), STR.notes.pledgeAny, 'a lot that has passed');
  assert.equal(new Set([STR.notes.pledge, STR.notes.pledgeLater(5), STR.notes.pledgeAny]).size, 3);
});

test('the note on a reading says by how much it missed, either way, or that it was right', () => {
  assert.equal(readingNote({ guess: 300, truth: 443 }), STR.notes.reading(143));
  assert.equal(readingNote({ guess: 443, truth: 300 }), STR.notes.reading(143));
  assert.equal(readingNote({ guess: 443, truth: 300 }), '开拍前每个模型要猜一个对手还剩多少钱，他这次差了 143。');
  assert.equal(readingNote({ guess: 50, truth: 50 }), STR.notes.reading(0));
  assert.notEqual(STR.notes.reading(0), STR.notes.reading(null));
  for (const half of [{ guess: null, truth: 50 }, { guess: 50, truth: null }, { guess: null, truth: null }]) {
    assert.equal(readingNote(half), STR.notes.reading(null));
  }
});

test('firstLots finds the lot of the seven nights in which each word of a card, and the pledge, comes up first', () => {
  for (const [file, model] of nights) {
    const expected = firstsOf(model);
    assert.deepEqual(Object.fromEntries(firstLots(model)), expected, file);
    assert.deepEqual(Object.keys(expected).sort(), [...FORMAT_KEYS, 'pledge', 'tier', 'tier-box'].sort(), `${file}: every word comes up`);
  }
  assert.deepEqual(firstsOf(demo), { tier: 1, english: 1, sealed_first: 2, pledge: 2, all_pay: 3, 'tier-box': 5, blind_box: 5, dutch: 6, sealed_second: 7 });
  assert.deepEqual(firstsOf(season[0]), { tier: 1, dutch: 1, pledge: 1, sealed_second: 2, all_pay: 3, sealed_first: 4, 'tier-box': 5, blind_box: 5, english: 9 });
});

// ---------------------------------------------------------------- on the stage

test('played from the start, each word explains itself in one lot, the first that has it', () => {
  for (const [file, model] of nights) {
    const { root, stage } = build(model);
    const seen = {};
    for (const lot of model.lots) {
      stage.render(lot.lot, true);
      stage.update(0);
      const words = shownWords(root, lot);
      stage.update(stage.durationOf(lot.lot, true));
      for (const word of new Set([...words, ...shownWords(root, lot)])) (seen[word] ??= []).push(lot.lot);
    }
    const expected = Object.entries({ ...firstsOf(model), reading: 1 }).map(([word, lotNo]) => [word, [lotNo]]);
    assert.deepEqual(seen, Object.fromEntries(expected), file);
  }
});

test('a lot opened straight from a link explains what it brings', () => {
  for (const [model, lotNo] of [[demo, 5], [season[0], 9], [season[3], 8]]) {
    const { root, stage } = build(model);
    const lot = model.lot(lotNo);
    stage.render(lotNo, true);
    stage.update(0);
    const brought = [tierWord(lot), lot.format, ...(lot.talk.some((line) => line.pledge !== null) ? ['pledge'] : [])];
    assert.deepEqual(shownWords(root, lot), brought.sort(), `lot ${lotNo}`);
  }
});

test('the first blind box explains its tier as well as the box, and the second neither', () => {
  const model = season[0];
  assert.deepEqual(model.lots.filter((lot) => lot.format === 'blind_box').map((lot) => lot.lot), [5, 12]);
  const { root, stage } = build(model);
  const card = (lotNo) => {
    stage.render(lotNo, true);
    stage.update(0);
    return all(root, '.lot-card .note').filter(inPage).map(text);
  };
  for (const lot of model.lots.slice(0, 4)) card(lot.lot);
  const tier = model.lot(5).item.tier;
  assert.deepEqual(card(5), [`${STR.stage.tier(tier)} ${STR.notes.tierBox(tier)}`, `${formatTitle('blind_box')} ${STR.notes.formats.blind_box}`]);
  assert.equal(buttonOf(root, 'note-tier').getAttribute('title'), STR.notes.tierBox(tier));
  for (const lot of model.lots.slice(5, 11)) card(lot.lot);
  assert.deepEqual(card(12), []);
  assert.deepEqual(all(root, '.lot-card button.term').map((button) => button.getAttribute('aria-expanded')), ['false', 'false']);
});

test('the word on a label is a button that says whether its note shows, and a press closes and opens it', () => {
  const { root, stage } = build(demo);
  stage.render(1, true);
  stage.update(0);
  const card = one(root, '.lot-card');
  const box = one(card, '.lot-notes');
  const buttons = all(card, 'button.term');
  assert.deepEqual(buttons.map(text), [STR.stage.tier(demo.lot(1).item.tier), formatTitle('english')]);
  assert.deepEqual(buttons.map((b) => b.getAttribute('class')), ['chip term', 'chip chip-format fmt-english term']);
  const sentences = [STR.notes.tier(demo.lot(1).item.tier), STR.notes.formats.english];
  buttons.forEach((button, i) => {
    const note = one(card, `#${button.getAttribute('aria-controls')}`);
    assert.equal(note.localName, 'p');
    assert.equal(note.getAttribute('class'), 'note');
    assert.equal(button.getAttribute('title'), sentences[i]);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(text(note), `${text(button)} ${sentences[i]}`, 'the label, then the sentence');
    assert.equal(text(one(note, 'strong')), text(button));
    assert.ok(inPage(note));
  });
  buttons[0].dispatch('click');
  assert.equal(buttons[0].getAttribute('aria-expanded'), 'false');
  assert.ok(one(card, '#note-tier').hasAttribute('hidden'));
  assert.ok(!box.hasAttribute('hidden'), 'one note is still up');
  buttons[1].dispatch('click');
  assert.ok(box.hasAttribute('hidden'), 'with both shut the block takes no place');
  stage.render(1, true);
  assert.ok(one(root, '.lot-notes').hasAttribute('hidden'), 'closed here, they stay closed');
  buttonOf(root, 'note-tier').dispatch('click');
  assert.ok(inPage(one(root, '#note-tier')));
  stage.render(2, true);
  assert.deepEqual(all(root, '.lot-card .note').filter(inPage).map((note) => note.getAttribute('id')), ['note-tier', 'note-format'], 'the opened one and the new format');
});

test('a label that has no note stays plain text', () => {
  const raw = fixture(SEALED);
  delete raw.catalog[0].tier;
  raw.catalog[0].format = 'raffle';
  raw.timeline[0].format = 'raffle';
  const model = indexModel(raw);
  assert.equal(model.lot(1).item.tier, null);
  const { root, stage } = build(model);
  stage.render(1, true);
  assert.equal(all(root, '.lot-card button').length, 0);
  assert.equal(one(root, '.lot-notes'), null);
  assert.equal(text(one(root, '.lot-card .chip-format')), formatTitle('raffle'));
});

test('of several pledges in a lot only the first explains itself; the others when asked', () => {
  const model = season[0];
  const lot = model.lot(1);
  const lines = lot.talk.map((line, index) => ({ ...line, index })).filter((line) => line.pledge !== null);
  assert.deepEqual(lines.map((line) => line.pledge.lot), [3, 1]);
  const { root, stage } = build(model);
  stage.render(1, true);
  stage.update(0);
  const notes = lines.map((line) => one(root, `#note-line-${line.index}`));
  assert.deepEqual(notes.map(text), [STR.notes.pledgeLater(3), STR.notes.pledge]);
  assert.deepEqual(notes.map((note) => note.hasAttribute('hidden')), [false, true]);
  const buttons = lines.map((line) => buttonOf(root, `note-line-${line.index}`));
  assert.deepEqual(buttons.map(text), [STR.stage.pledgeWord, STR.stage.pledgeWord]);
  assert.deepEqual(buttons.map((b) => b.getAttribute('aria-expanded')), ['true', 'false']);
  const line = buttons[0].parentNode;
  assert.equal(line.localName, 'p');
  assert.ok(text(line).startsWith(`${STR.stage.pledgeWord}：`), 'the rest of the line is as it was');
  buttons[1].dispatch('click');
  assert.deepEqual(notes.map((note) => note.hasAttribute('hidden')), [false, false], 'opened, the word is open everywhere');
  buttons[0].dispatch('click');
  assert.deepEqual(notes.map((note) => note.hasAttribute('hidden')), [true, true]);
});

test('a pledge said again beside the thoughts waits to be asked for, and the channel keeps plain words', () => {
  const model = season[1];
  const { root, stage } = build(model);
  stage.render(3, true);
  stage.update(0);
  stage.update(stage.durationOf(3, true));
  const mind = one(root, '.now-mind');
  const button = buttonOf(mind, 'note-said');
  assert.equal(text(button), STR.stage.pledgeWord);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.ok(one(mind, '#note-said').hasAttribute('hidden'));
  button.dispatch('click');
  assert.ok(inPage(one(mind, '#note-said')));
  assert.equal(text(one(mind, '#note-said')), STR.notes.pledge);
  assert.equal(all(one(root, '.chat'), 'button').length, 0);
});

test('the note on a reading comes up the first time, follows the seat on show, and after that waits', () => {
  const { root, stage } = build(demo);
  const end = () => stage.durationOf(1, true);
  stage.render(1, true);
  stage.update(end());
  const mind = one(root, '.now-mind');
  const noteOf = () => one(mind, '#note-read');
  const seatOnShow = () => Number(one(mind, 'button.mind-pick[aria-pressed="true"]').getAttribute('data-seat'));
  const first = seatOnShow();
  assert.equal(text(buttonOf(mind, 'note-read')), STR.mind.read);
  assert.equal(buttonOf(mind, 'note-read').parentNode.localName, 'dt');
  assert.ok(inPage(noteOf()));
  assert.equal(text(noteOf()), readingNote(demo.guess(1, first)));
  assert.ok(text(noteOf().parentNode).startsWith('猜 '), 'under the reading itself');
  const other = demo.seatNos.find((seat) => seat !== first && demo.guess(1, seat) !== null && readingNote(demo.guess(1, seat)) !== text(noteOf()));
  stage.update(end(), { mind: other });
  assert.equal(seatOnShow(), other);
  assert.equal(text(noteOf()), readingNote(demo.guess(1, other)));
  assert.ok(inPage(noteOf()), 'still the first time');
  stage.render(2, true);
  stage.update(stage.durationOf(2, true));
  const again = one(root, '#note-read');
  assert.ok(again.hasAttribute('hidden'));
  buttonOf(root, 'note-read').dispatch('click');
  assert.ok(inPage(again));
});

test('the three-minute version explains nothing by itself and meets no word, and a press still opens', () => {
  const { root, stage } = build(demo);
  for (const lot of demo.lots) {
    stage.render(lot.lot, true, { recap: true });
    const script = stage.recapScriptOf(lot.lot);
    for (const t of [0, script.bidStart, script.duration]) {
      stage.update(t);
      assert.deepEqual(shownWords(root, lot), [], `lot ${lot.lot} at ${t}`);
    }
  }
  stage.render(5, true);
  assert.deepEqual(shownWords(root, demo.lot(5)), ['blind_box', 'tier-box'], 'the lots meet them as if for the first time');
  stage.render(2, true, { recap: true });
  const button = buttonOf(root, 'note-tier');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  button.dispatch('click');
  assert.ok(inPage(one(root, '#note-tier')));
});

test('switching the lens off and on keeps the notes where they are', () => {
  const { root, stage } = build(demo);
  const at = (lotNo, lens) => {
    stage.render(lotNo, lens);
    stage.update(0);
    return shownWords(root, demo.lot(lotNo));
  };
  assert.deepEqual(at(1, true), ['english', 'tier']);
  assert.deepEqual(at(1, false), ['english', 'tier']);
  assert.deepEqual(at(1, true), ['english', 'tier']);
  assert.deepEqual(at(2, false), ['pledge', 'sealed_first']);
  assert.deepEqual(at(2, true), ['pledge', 'sealed_first']);
});

// ---------------------------------------------------------------- what stays private

test('before the hammer the page has no note on a reading, and no note on a pledge tells how it ended', () => {
  const readingWords = STR.notes.reading(null).replace(/。$/, '');
  let pledges = 0;
  for (const [file, model] of nights) {
    const { root, stage } = build(model);
    for (const lot of model.lots) {
      stage.render(lot.lot, true);
      const script = stage.scriptOf(lot.lot, true);
      const moments = [0, ...script.beats.filter((beat) => beat.kind === 'talk' || beat.kind === 'ask').map((beat) => beat.start)];
      for (let t = script.bidStart; t < script.hammerAt - 0.001; t += 0.8) moments.push(t);
      moments.push(script.hammerAt - 0.001);
      const where = `${file} lot ${lot.lot}`;
      const check = (t) => {
        stage.update(t);
        assert.ok(!serialize(root).includes(readingWords), `${where} at ${t}`);
        assert.equal(one(root, '#note-read'), null, where);
      };
      for (const t of moments) check(t);
      const said = lot.talk.filter((line) => line.pledge !== null);
      assert.deepEqual(all(root, '.now-item .note').map(text), said.map((line) => sentenceOn(line.pledge, lot.lot)), where);
      pledges += said.length;
      stage.update(script.duration);
      check(script.hammerAt - 0.001); // the clock is dragged back
    }
  }
  assert.ok(pledges > 80, `${pledges} pledges`);
});

// ---------------------------------------------------------------- the time to read

const counted = (words) => Array.from(words.replace(/\s/g, '')).length;
const secondsFor = (chars) => Math.min(Math.max(READING.base + chars / READING.perSecond, READING.least), READING.most);
const lengthOf = (beat) => beat.end - beat.start;
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} against ${expected}`);

test('at the reading pace the lot card and the first pledge have the time to read their notes', () => {
  let longer = 0;
  for (const [file, model] of nights) {
    const { stage } = build(model);
    const firsts = firstsOf(model);
    const quoted = (seat) => `「${model.codename(seat)}」`;
    for (const lot of model.lots) {
      let card = 0;
      if (firsts[tierWord(lot)] === lot.lot) {
        const worth = lot.format === 'blind_box' ? STR.notes.tierBox(lot.item.tier) : STR.notes.tier(lot.item.tier);
        card += counted(STR.stage.tier(lot.item.tier)) + counted(worth);
      }
      if (firsts[lot.format] === lot.lot) card += counted(formatTitle(lot.format)) + counted(STR.notes.formats[lot.format]);
      const lead = firsts.pledge === lot.lot ? lot.talk.findIndex((line) => line.pledge !== null) : -1;
      for (const lens of [true, false]) {
        const where = `${file} lot ${lot.lot} lens ${lens}`;
        const script = stage.scriptOf(lot.lot, lens);
        near(lengthOf(script.beats[0]), card === 0 ? BEATS.card : Math.max(BEATS.card, secondsFor(card)), `${where}: the card`);
        const talks = script.beats.filter((beat) => beat.kind === 'talk');
        assert.equal(talks.length, lot.talk.length, where);
        lot.talk.forEach((line, i) => {
          let chars = counted(line.text === '' ? STR.stage.silent : line.text);
          if (line.pledge !== null) chars += counted(STR.stage.pledge(line.pledge, quoted));
          // What the seat pledged on earlier lots about this one is read on its line as well.
          for (const p of model.pledges) {
            if (p.seat === line.seat && p.lot < lot.lot && p.pledge?.lot === lot.lot) chars += counted(`第 ${p.lot} 件许下的${STR.stage.pledge(p.pledge, quoted)}`);
          }
          if (i === lead) chars += counted(sentenceOn(line.pledge, lot.lot));
          near(lengthOf(talks[i]), secondsFor(chars), `${where}: line ${i + 1}`);
        });
      }
      if (card > 0) longer += 1;
    }
  }
  assert.ok(longer >= 7 * 5, `${longer} lot cards with something to read`);
});

test('the three-minute version keeps its times: the card a moment, each line by its length', () => {
  for (const [file, model] of nights) {
    const { stage } = build(model);
    for (const lot of model.lots) {
      const script = stage.recapScriptOf(lot.lot);
      near(lengthOf(script.beats[0]), BEATS.card, `${file} lot ${lot.lot}: the card`);
      const talks = script.beats.filter((beat) => beat.kind === 'talk');
      talks.forEach((beat, i) => near(lengthOf(beat), talkSeconds(lot.talk[i].text), `${file} lot ${lot.lot}: line ${i + 1}`));
    }
  }
});

test('on the lot card the button of the next line is there, named by what it leads to', () => {
  const { root, stage, sent } = build(demo);
  stage.render(1, true);
  stage.update(0);
  const next = () => one(root, '.now-next');
  assert.equal(text(next()), `${STR.now.toTalk} ›`);
  assert.ok(inPage(next()));
  next().dispatch('click');
  assert.deepEqual(sent, [{ type: 'line' }]);

  const lot = demo.lot(1);
  const quiet = build({ ...demo, lot: (n) => (n === 1 ? { ...lot, talk: [], talk_order: [] } : demo.lot(n)) });
  quiet.stage.render(1, true);
  quiet.stage.update(0);
  assert.notEqual(quiet.stage.scriptOf(1).askAt, null, 'this lot asks who will take it');
  assert.equal(text(one(quiet.root, '.now-next')), `${STR.guess.toGuess} ›`);
  quiet.stage.update(0, { shown: { 1: 'hammer' } });
  assert.equal(text(one(quiet.root, '.now-next')), `${STR.now.toBids} ›`, 'a lot that has had its hammer asks no more');

  stage.render(1, true, { recap: true });
  stage.update(0);
  assert.equal(next(), null);
});

// ---------------------------------------------------------------- the name of the night

const tags = (over) => ({ id: 's1-d01-r5', season_id: 's1', deck_id: 'd01', rotation: 5, ...over });

test('a night of a season is named by its season and its place in it, the demo by a name of its own', () => {
  season.forEach((model, r) => {
    assert.deepEqual(nightName(model.night), {
      name: `第 1 季第 ${r + 1} 夜`,
      filed: `夜号 s1-d01-r${r}，赛季 s1，牌组 d01，第 ${r + 1} 轮座`,
    });
  });
  assert.deepEqual(nightName(demo.night), { name: '演示夜', filed: '夜号 trial-d01-r1，赛季 trial，牌组 d01，第 2 轮座' });
  assert.equal(nightName(tags({ season_id: 's2', rotation: 0 })).name, '第 2 季第 1 夜');
  assert.equal(nightName(tags({ deck_id: 'd02', rotation: 0 })).name, '第 1 季第 7 夜');
  assert.equal(nightName(tags({ deck_id: 'd02' })).name, '第 1 季第 12 夜');
  assert.equal(nightName(tags({ season_id: 's007', deck_id: 'd003', rotation: 1 })).name, '第 7 季第 14 夜');
});

test('a night without those tags keeps its id as its name, and is filed under what it has', () => {
  const local = indexModel(fixture(SEALED));
  assert.deepEqual(nightName(local.night), { name: 'fixture-sealed-0001', filed: '夜号 fixture-sealed-0001' });
  for (const over of [
    { season_id: null },
    { season_id: 'trial' },
    { deck_id: null },
    { deck_id: 'd00' },
    { deck_id: 'x1' },
    { rotation: null },
    { rotation: 6 },
    { rotation: -1 },
  ]) {
    assert.equal(nightName(tags(over)).name, 's1-d01-r5', JSON.stringify(over));
  }
  assert.equal(nightName(tags({ season_id: null, deck_id: null, rotation: null })).filed, '夜号 s1-d01-r5');
  assert.equal(nightName({ ...tags({ season_id: null }), id: '__proto__' }).name, '__proto__');
});

test('the top bar and the title of the page carry the name, the hint the tags, and the address the id', () =>
  withPage({}, async (page) => {
    const open = async (raw) => {
      const words = JSON.stringify(raw);
      await page.chooseFile({ size: words.length, text: async () => words });
      return [page.text('night-label'), page.el('night-label').getAttribute('title'), page.doc.title];
    };
    assert.deepEqual(await open(loadNight('seasons/s1/s1-d01-r5/replay.json')), [
      '第 1 季第 6 夜 · 12 件拍品',
      '夜号 s1-d01-r5，赛季 s1，牌组 d01，第 6 轮座',
      '第 1 季第 6 夜 · AI 拍卖之夜',
    ]);
    assert.equal(page.hash, '#/n/s1-d01-r5/lot/1');
    assert.equal((await open(loadNight('docs/demo/trial-d01-r1.json')))[0], '演示夜 · 12 件拍品');
    const part = loadNight('seasons/s1/s1-d01-r0/replay.json');
    part.timeline = part.timeline.slice(0, 5);
    assert.equal((await open(part))[0], '第 1 季第 1 夜 · 12 件拍品，播了 5 件');
    assert.deepEqual(await open(fixture(SEALED)), ['fixture-sealed-0001 · 4 件拍品', '夜号 fixture-sealed-0001', 'fixture-sealed-0001 · AI 拍卖之夜']);
    const odd = fixture(SEALED);
    odd.night.id = '<night>';
    assert.equal((await open(odd))[1], null, 'words that read like markup stay out of attributes');
  }));

// ---------------------------------------------------------------- under a finger

test('under a finger the word of a label or of a pledge is 44 px without making its row taller', () => {
  const css = readFileSync(`${VIEWER}style.css`, 'utf8');
  const at = css.indexOf('@media (max-width: 640px), (max-height: 520px), (pointer: coarse) {');
  const touch = css.slice(at, css.indexOf('\n}\n', at));
  const rule = (selector) => {
    const found = touch.match(new RegExp(`\\n  ${selector.replace(/[.*+?^$()[\]{}|\\]/g, '\\$&')} \\{([^}]*)\\}`));
    assert.ok(found, selector);
    return found[1];
  };
  // button.term itself is 44 px each way (mobile.test.js); the margins take the height back.
  assert.match(rule('button.chip.term'), /margin:\s*-10px 0;/);
  assert.match(rule('.pledge button.term'), /margin:\s*-12px calc\(1em - 22px\);/);
  assert.match(rule('.mind-list .pledge button.term'), /margin:\s*-22px calc\(1em - 22px\) -2px;/);
  // Rows of labels stand far enough apart for the buttons of one not to meet those of the next.
  assert.ok(Number(rule('.chips').match(/row-gap:\s*(\d+)px/)[1]) >= 20);
  // The label draws itself inside its button, at its own height.
  assert.match(rule('button.chip.term::before'), /inset:\s*10px 0;/);
});
