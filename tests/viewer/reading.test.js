// The reading pace on real nights: the demo and the six nights of season 1. Every line stays on
// screen at least as long as its visible words take to read, the words that are counted are the
// words that the panel shows, and every stop at a hammer has the verdict in the picture, with
// the box of a blind box still shut until the page goes on.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { animationFor } from '../../viewer/anim/index.js';
import { readingOf } from '../../viewer/lib/lines.js';
import { indexReplay } from '../../viewer/lib/replay.js';
import { READING, stateAt } from '../../viewer/lib/script.js';
import { createStage } from '../../viewer/ui/stage.js';
import { FakeDocument } from './fake_dom.js';
import { REPO } from './helpers.js';

const FILES = ['docs/demo/trial-d01-r1.json', ...[0, 1, 2, 3, 4, 5].map((r) => `seasons/s1/s1-d01-r${r}/replay.json`)];

const nights = FILES.map((name) => {
  const model = indexReplay(JSON.parse(readFileSync(join(REPO, name), 'utf8')));
  const doc = new FakeDocument();
  const root = doc.createElement('main');
  return { name, model, root, stage: createStage(doc, root, model) };
});

/** The characters of a text that have to be read: code points, white space not counted. */
const counted = (text) => Array.from(text.replace(/\s/g, '')).length;
/** The icon that opens a thought on the panel; it is a picture, not a word. */
const ICON = /^(?:\u{1F4AD}|\u{1F52E}) /u;
const lengthOf = (beat) => beat.end - beat.start;

function* lots() {
  for (const night of nights) for (const lotNo of night.model.lotNos) for (const lens of [true, false]) yield { ...night, lotNo, lens, where: `${night.name} lot ${lotNo} lens ${lens}` };
}

test('the nights are whole', () => {
  assert.equal(nights.length, 7);
  for (const { name, model } of nights) assert.equal(model.lotNos.length, 12, name);
});

test('no line and no line of the host goes by faster than nine visible characters a second', () => {
  for (const { model, stage, lotNo, lens, where } of lots()) {
    const script = stage.scriptOf(lotNo, lens);
    const reading = readingOf(model, model.lot(lotNo), lens);
    const talks = script.beats.filter((beat) => beat.kind === 'talk');
    assert.equal(talks.length, reading.lines.length, where);
    talks.forEach((beat, i) => {
      const { open, inner } = reading.lines[i];
      assert.ok(lengthOf(beat) >= (open + inner) / READING.perSecond, `${where} line ${i + 1}`);
      if (inner > 0) assert.ok(beat.thoughtAt - beat.start >= open / READING.perSecond, `${where} line ${i + 1}: said before thought`);
    });
    const host = script.beats.find((beat) => beat.kind === 'host');
    assert.ok(lengthOf(host) >= reading.host / READING.perSecond, `${where} host`);
  }
});

test('the panel shows the words that are counted, and no others', () => {
  for (const { model, root, stage, lotNo, lens, where } of lots()) {
    stage.render(lotNo, lens);
    const reading = readingOf(model, model.lot(lotNo), lens);
    const items = root.querySelectorAll('.now .now-item');
    assert.equal(items.length, reading.lines.length, where);
    items.forEach((item, i) => {
      const shown = item.children.map((part) => (part.classList.contains('now-mono') ? part.textContent.replace(ICON, '') : part.textContent));
      assert.equal(counted(shown.join('')), reading.lines[i].open + reading.lines[i].inner, `${where} line ${i + 1}`);
    });
    stage.update(stage.durationOf(lotNo, lens));
    const host = root.querySelector('.now .host-line');
    assert.equal(host === null ? 0 : counted(host.textContent), reading.host, `${where} host`);
  }
});

test('every lot stops with the verdict in the picture, and goes on with something new', () => {
  for (const { model, stage, lotNo, lens, where } of lots()) {
    const lot = model.lot(lotNo);
    const anim = animationFor(lot.format);
    const script = stage.scriptOf(lotNo, lens);
    assert.ok(script.stopAt > script.hammerAt && script.stopAt <= script.resumeAt, where);
    const frameOf = (t) => anim.frameAt(lot, stateAt(script, t).bidT, { trueValue: model.reveal.true_values[lotNo] ?? null, lens });
    assert.notEqual(frameOf(script.stopAt).verdict, null, `${where}: the hammer has fallen`);
    if (lot.format === 'blind_box') {
      assert.equal(frameOf(script.stopAt).reveal, null, `${where}: the box is still shut`);
      assert.notEqual(frameOf(script.resumeAt).reveal, null, `${where}: going on opens it`);
    } else if (script.hasHost) {
      assert.equal(stateAt(script, script.stopAt).hostShown, false, where);
      assert.equal(stateAt(script, script.resumeAt).hostShown, true, `${where}: going on brings the host`);
    }
  }
});
