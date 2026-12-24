// The layout for phones (320 to 430 px wide, upright or on the side) is style.css, which no
// test here can lay out. These tests read it as text and hold the rules that make the page
// usable on a small screen: the page may not be wider than the screen, every control is at
// least 44 px by 44 px, and every control that the page builds is one of those. A browser run
// measures the real sizes; these tests keep the rules from being edited away.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { withPage } from './app_harness.js';
import { CLOCKS, loadFixture, SEALED, VIEWER } from './helpers.js';
import { FakeDocument } from './fake_dom.js';
import { STR } from '../../viewer/lib/strings.js';
import { mountAwards } from '../../viewer/ui/awards.js';
import { mountHighlights } from '../../viewer/ui/highlights.js';
import { mountOpeningCard, mountReview } from '../../viewer/ui/review.js';
import { modelOf } from './helpers.js';

const css = readFileSync(new URL('style.css', `file://${VIEWER}`), 'utf8');
const html = readFileSync(new URL('index.html', `file://${VIEWER}`), 'utf8');

/** The text between the braces of the block that opens at `start` (the index of its "{"). */
function block(source, start) {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start + 1, i);
    }
  }
  throw new Error('unbalanced braces');
}

/** The body of an @media block, found by its condition. */
function media(condition) {
  const at = css.indexOf(`@media ${condition} {`);
  assert.ok(at >= 0, `no @media ${condition}`);
  return block(css, css.indexOf('{', at));
}

/** [{selectors, body}] of the rules of a block that holds no further blocks. */
function rules(source) {
  const out = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((s) => s.trim()).filter(Boolean);
    out.push({ selectors, body: match[2] });
  }
  return out;
}

const TOUCH = '(max-width: 640px), (max-height: 520px), (pointer: coarse)';
const PHONE = '(max-width: 640px), (max-height: 520px)'; // the bar of a phone, upright or on its side
const STRIP = '(max-width: 640px), (max-width: 860px) and (max-height: 520px)'; // the lots of a phone

/** The declarations of every rule of a block that names `selector`. */
const bodyOf = (source, selector) => rules(source).filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body).join('');

// ------------------------------------------------------------------------- the viewport

test('the page takes the width of the screen and lets the reader zoom', () => {
  const meta = html.match(/<meta name="viewport" content="([^"]*)">/);
  assert.ok(meta);
  assert.match(meta[1], /width=device-width/);
  assert.match(meta[1], /initial-scale=1/);
  assert.ok(!/user-scalable\s*=\s*(?:no|0)|maximum-scale/.test(meta[1]), 'zooming is not switched off');
});

test('the layout is one column below 860 px, with rules for 430 px and for a short window on its side', () => {
  assert.match(media('(max-width: 860px)'), /\.layout\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(media('(max-width: 860px)'), /\.topbar\s*\{\s*position:\s*static;/);
  assert.ok(media('(max-width: 430px)').includes('.view-link'));
  assert.ok(!media('(max-width: 430px)').includes('.topbar'), 'the narrowest screens keep the bar of a phone as it is');
  assert.match(bodyOf(media(PHONE), '.topbar'), /position:\s*static;/);
  const short = media('(max-height: 520px)');
  assert.match(short, /\.topbar[\s\S]*position:\s*static/, 'the bar scrolls away on a phone held on its side');
  assert.match(short, /\.lots[\s\S]*max-height:\s*none/);
});

test('the column of lots sticks below the bar by the height that the page measures, and the bar never takes its own height as its least', () => {
  const topbar = rules(css).find((rule) => rule.selectors.includes('.topbar'));
  assert.match(topbar.body, /min-height:\s*var\(--topbar-min\)/, 'else a bar that once had two rows could never shrink again');
  const lots = rules(css).find((rule) => rule.selectors.includes('.lots'));
  assert.match(lots.body, /top:\s*var\(--topbar-h\)/);
  assert.match(lots.body, /max-height:\s*calc\(100vh - var\(--topbar-h\)\)/);
  assert.match(css, /--topbar-min:\s*58px/);
  assert.match(css, /--topbar-h:\s*58px/, 'a guess for a bar of one row, until the page measures it');
});

// -------------------------------------------------------------------------- nothing wider

test('no rule asks for a fixed width wider than a phone, and no grid column is wider than one', () => {
  const widths = [...css.matchAll(/(?<![\w-])(?:min-)?width:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  assert.ok(widths.length > 5);
  for (const value of widths) assert.ok(value <= 296, `a width of ${value}px does not fit a 320 px phone`);
  for (const match of css.matchAll(/minmax\(\s*(\d+)px/g)) assert.ok(Number(match[1]) <= 296, `a column of ${match[1]}px`);
  for (const match of css.matchAll(/flex:\s*\d+\s+\d+\s+(\d+)px/g)) assert.ok(Number(match[1]) <= 296, `a flex basis of ${match[1]}px`);
  assert.ok(css.includes('min(100%, 290px)'), 'the award cards shrink to the width they are given');
  assert.ok(css.includes('min(100%, 260px)'));
});

test('long text breaks instead of widening the page', () => {
  for (const selector of ['.recap-text', '.light-text', '.winner-name', '.award-basis', '.award-rule dd', '.verdict-quote', '.verdict-basis', '.review-para', '.pred-text', '.now-line', '.now-lead', '.now-num', '.mind-list dd', '.bet-cards', '.host-line']) {
    const found = rules(css).find((rule) => rule.selectors.some((s) => s === selector || s.endsWith(selector)) && /overflow-wrap:\s*anywhere/.test(rule.body));
    assert.ok(found, `${selector} breaks long words`);
  }
  assert.match(css, /\.layout\s*\{[^}]*grid-template-columns:\s*264px minmax\(0, 1fr\)/, 'the wide layout lets the stage shrink');
});

test('the envelopes are a grid laid out by the width of their panel: one row, or two of smaller ones', () => {
  const body = (source, selector) => rules(source).filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body).join('');
  const at = css.indexOf('@container bids (max-width: 700px) {');
  assert.ok(at > 0);
  const narrow = block(css, css.indexOf('{', at));
  const wide = css.slice(0, at) + css.slice(at + narrow.length);
  assert.match(body(wide, '.bids'), /container:\s*bids \/ inline-size;/);
  assert.match(body(wide, '.env-row'), /display:\s*grid;/);
  assert.match(body(wide, '.env-row'), /grid-template-columns:\s*repeat\(var\(--env-wide\), minmax\(0, 132px\)\);/);
  assert.match(body(wide, '.env-row'), /gap:\s*6px 14px;/);
  assert.match(body(narrow, '.env-row'), /grid-template-columns:\s*repeat\(var\(--env-narrow\), minmax\(0, 132px\)\);/);
  assert.match(body(narrow, '.env-row'), /justify-content:\s*center;/);
  assert.match(body(narrow, '.env-row'), /gap:\s*6px 8px;/);
  // The height, the flap and the rise of the slip are variables of the row, all smaller in two rows.
  for (const name of ['--env-h', '--env-flap', '--env-rise']) {
    const size = (source) => Number(body(source, '.env-row').match(new RegExp(`${name}:\\s*(\\d+)px;`))?.[1]);
    assert.ok(size(narrow) < size(wide), `${name}: ${size(narrow)} against ${size(wide)}`);
    assert.ok(css.includes(`var(${name})`), `${name} is used`);
  }
  // An envelope takes the width of its cell, on a phone too.
  for (const selector of ['.env', '.env-paper']) assert.ok(!/(?<![\w-])width:/.test(body(css, selector)), selector);
  assert.ok(!/\.env/.test(media('(max-width: 430px)')));
});

test('the buttons of a seat card and of the bar say whether they are open by the very rules of the button of the glossary', () => {
  const marks = rules(css).filter((rule) => rule.selectors.some((s) => /^\.(?:gloss-toggle|hole-more|btn-more)\S*(?:::after|\[aria-expanded)/.test(s)));
  assert.equal(marks.length, 3, 'the arrow, the colour of an open button and the arrow of an open one');
  for (const rule of marks) {
    const states = (name) => rule.selectors.filter((s) => s.startsWith(name)).map((s) => s.slice(name.length));
    assert.deepEqual(states('.hole-more'), states('.gloss-toggle'), rule.selectors.join(', '));
    assert.deepEqual(states('.btn-more'), states('.gloss-toggle'), rule.selectors.join(', '));
    assert.equal(states('.gloss-toggle').length, 1, rule.selectors.join(', '));
  }
});

test('the button of a seat card stands beside its numbers where there is room, and what it opens has the whole width', () => {
  const body = (selector) => rules(css).filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body).join('');
  assert.match(body('.thought.hole'), /display:\s*flex;/);
  assert.match(body('.thought.hole'), /flex-wrap:\s*wrap;/);
  assert.match(body('.hole-rest'), /flex-basis:\s*100%;/);
  assert.ok(!/display:/.test(body('.hole-rest')), 'a closed card stays closed: nothing overrides its hidden attribute');
});

// ----------------------------------------------------------------------- the bar of a phone

/** What a folded bar puts away, as the selectors that follow the folded bar. */
const FOLDED = '.topbar.is-folded ';
const putAway = () =>
  rules(media(PHONE))
    .filter((rule) => /display:\s*none/.test(rule.body))
    .flatMap((rule) => rule.selectors)
    .filter((s) => s.startsWith(FOLDED))
    .map((s) => s.slice(FOLDED.length));

/** Every element of the bar in index.html, with itself and what holds it inside the bar. */
function barElements() {
  const inside = html.match(/<header id="topbar"[^>]*>([\s\S]*?)<\/header>/)[1];
  const open = [];
  const found = [];
  for (const [, closing, tag, attributes] of inside.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/g)) {
    if (closing) {
      open.pop();
      continue;
    }
    const el = { tag, id: attributes.match(/\sid="([^"]*)"/)?.[1] ?? null, classes: (attributes.match(/\sclass="([^"]*)"/)?.[1] ?? '').split(/\s+/) };
    found.push({ ...el, chain: [...open, el] });
    if (tag !== 'input') open.push(el);
  }
  return found;
}

test('on a phone, upright or on its side, a folded bar puts away everything but its one row', () => {
  assert.deepEqual(putAway().sort(), ['.btn-halt', '.btn-lens', '.btn-next', '.btn-prev', '.file-btn', '.scrub', '.speeds', '.time', '.views']);
  const phone = media(PHONE);
  assert.match(bodyOf(phone, '.topbar .btn-more'), /display:\s*inline-flex;/);
  assert.match(bodyOf(phone, '.topbar .btn-play'), /min-width:\s*92px;/, 'the row does not move when the words of the play button change');
  for (const selector of ['.brand', '.topbar.is-folded .night-label']) {
    for (const rule of [/overflow:\s*hidden;/, /text-overflow:\s*ellipsis;/, /white-space:\s*nowrap;/]) assert.match(bodyOf(phone, selector), rule, selector);
  }
  assert.ok(!/nowrap/.test(bodyOf(phone, '.night-label')), 'an unfolded bar writes out the whole of a long night id');
  assert.match(bodyOf(phone, '.btn-more[hidden] ~ .file-btn'), /flex:\s*0 0 auto;/, 'before a night is open the name has the rest of the row');
});

test('every button, input and label of the bar, and every named wrapper, is put away by the fold or is part of its one row', () => {
  const hidden = putAway().map((selector) => selector.slice(1));
  const row = ['title', 'btn-more', 'btn-play'];
  // A wrapper that is no box on a phone takes no place in the bar: what it holds is judged one by one.
  const noBox = rules(media(PHONE)).filter((rule) => /display:\s*contents/.test(rule.body)).flatMap((rule) => rule.selectors).map((s) => s.slice(1));
  const judged = barElements().filter((el) => (['button', 'input', 'label'].includes(el.tag) || el.id !== null) && !el.classes.some((name) => noBox.includes(name)));
  assert.ok(judged.length >= 10, 'the elements of the bar are read');
  const odd = judged.filter((el) => !el.chain.some((part) => part.classes.some((name) => hidden.includes(name) || row.includes(name))));
  assert.deepEqual(odd.map((el) => `${el.tag}#${el.id}.${el.classes.join('.')}`), []);
});

test('the note on the stop tells the way to the switch that the window has', () => {
  const wide = css.slice(0, css.indexOf('@media (max-width: 860px) {'));
  const phone = media(PHONE);
  assert.match(bodyOf(wide, '.phone-only'), /display:\s*none;/);
  assert.ok(!/display:/.test(bodyOf(wide, '.wide-only')));
  assert.match(bodyOf(phone, '.wide-only'), /display:\s*none;/);
  assert.match(bodyOf(phone, '.phone-only'), /display:\s*inline;/);
  assert.ok(STR.now.notePhone.includes(`「${STR.controls.more}」`) && STR.now.notePhone.includes(`「${STR.controls.halt}」`));
  assert.ok(STR.now.note.includes(`「${STR.controls.halt}」`) && !STR.now.note.includes(STR.controls.more));
});

test('a wide window shows all of the bar: the name and the night are its own items, and there is no button for the rest', () => {
  assert.match(bodyOf(css.slice(0, css.indexOf('@media (max-width: 860px) {')), '.title'), /display:\s*contents;/);
  assert.match(bodyOf(css.slice(0, css.indexOf('@media (max-width: 860px) {')), '.topbar .btn-more'), /display:\s*none;/);
});

test('on a phone the lots are a low strip: the heading is for screen readers, and a lot takes a line for its name and one for what it is', () => {
  const strip = media(STRIP);
  const title = bodyOf(strip, '.lots-title');
  assert.ok(!/display:\s*none/.test(title), 'the list takes its name from the heading');
  for (const declaration of bodyOf(css, '.visually-hidden').split(';').map((part) => part.trim()).filter(Boolean)) {
    assert.ok(title.includes(`${declaration};`), `the heading has ${declaration}`);
  }
  for (const selector of ['.lot-name', '.lot-meta']) {
    for (const rule of [/overflow:\s*hidden;/, /text-overflow:\s*ellipsis;/, /white-space:\s*nowrap;/]) assert.match(bodyOf(strip, selector), rule, selector);
  }
});

// ---------------------------------------------------------------------- touch targets

const touchRules = rules(media(TOUCH));
const covered = touchRules.filter((rule) => /min-height:\s*44px|(?<![\w-])height:\s*44px/.test(rule.body)).flatMap((rule) => rule.selectors);

test('on a phone, upright or on its side, and on any screen used with a finger, controls are at least 44 px high and wide', () => {
  assert.ok(covered.length >= 8);
  for (const selector of ['.btn', '.view-link', '.recap-go', '.gate-open', '.lot-link', '.light-link', 'button.term', '.scrub']) {
    assert.ok(covered.includes(selector), `${selector} has a height of 44 px`);
  }
  const wide = touchRules.filter((rule) => /min-width:\s*44px/.test(rule.body)).flatMap((rule) => rule.selectors);
  for (const selector of ['.btn', '.view-link', '.recap-go', 'button.term']) assert.ok(wide.includes(selector), `${selector} has a width of 44 px`);
});

test('every button, link and slider in the markup is covered by those rules', () => {
  for (const tag of html.match(/<(?:button|input|label|a)\b[^>]*>/g)) {
    if (/visually-hidden|type="file"/.test(tag)) continue;
    const classes = (tag.match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/);
    assert.ok(classes.some((name) => covered.includes(`.${name}`)), `${tag} is not covered`);
  }
});

/** Every control of the page in some state, as the selectors of the touch rules see them. */
function uncovered(root) {
  const odd = [];
  const controls = [...root.querySelectorAll('button'), ...root.querySelectorAll('a'), ...root.querySelectorAll('input')];
  for (const el of controls) {
    const hit = covered.some((selector) => root.querySelectorAll(selector).includes(el));
    if (!hit) odd.push(`${el.localName}.${el.className}`);
  }
  return odd;
}

test('every control that the page builds, in every part and in both lens states, is one of them', () =>
  withPage({}, async (page) => {
    for (const name of [SEALED, CLOCKS]) {
      const text = JSON.stringify(loadFixture(name));
      await page.chooseFile({ size: text.length, text: async () => text });
      const night = name === SEALED ? 'fixture-sealed-0001' : 'fixture-english-dutch-0001';
      for (const lens of [true, false]) {
        if ((page.el('lens').getAttribute('aria-checked') === 'true') !== lens) page.click('lens');
        for (const hash of [`#/n/${night}/lot/1`, `#/n/${night}/lot/2`, `#/n/${night}/recap`, `#/n/${night}/highlights`, `#/n/${night}/awards`, `#/n/${night}/review`]) {
          page.navigate(hash);
          page.el('page').querySelector('button.gate-open')?.dispatch('click');
          page.el('lot-stage').querySelector('.gloss-toggle')?.dispatch('click');
          page.el('scrub').value = '1000';
          page.el('scrub').dispatch('input');
          for (const id of ['stage', 'lot-list', 'views']) {
            const root = page.el(id);
            const controls = [...root.querySelectorAll('button'), ...root.querySelectorAll('a'), ...root.querySelectorAll('input')];
            assert.ok(controls.length > 0 || hash.endsWith('awards') || hash.endsWith('review'), `${hash} ${id}`);
            const members = new Set(covered.flatMap((selector) => root.querySelectorAll(selector)));
            for (const el of controls) assert.ok(members.has(el), `${hash} lens ${lens}: ${el.localName}.${el.className}`);
          }
        }
      }
    }
  }));

test('the same holds for the pieces mounted on their own', () => {
  for (const name of [SEALED, CLOCKS]) {
    const model = modelOf(name);
    const doc = new FakeDocument();
    const parent = doc.createElement('div');
    mountAwards(doc, parent, model, { lens: true });
    mountHighlights(doc, parent, model, { lens: true, revealed: false });
    mountHighlights(doc, parent, model, { lens: true, revealed: true });
    mountReview(doc, parent, model, { lens: true, revealed: false });
    mountReview(doc, parent, model, { lens: true, revealed: true });
    mountOpeningCard(doc, parent, model);
    assert.deepEqual(uncovered(parent), []);
  }
});

test('on a phone the card of the question is one column of cards that a finger can hit, and long names break', () =>
  withPage({}, async (page) => {
    const text = JSON.stringify(loadFixture(SEALED));
    await page.chooseFile({ size: text.length, text: async () => text });
    page.navigate('#/n/fixture-sealed-0001/lot/4');
    page.el('scrub').value = '1000';
    page.el('scrub').dispatch('input');
    const stage = page.el('lot-stage');
    assert.ok([...stage.querySelectorAll('.pick')].length >= 2, 'the question is up');
    assert.equal([...stage.querySelectorAll('.band')].length, 5);
    const members = new Set(covered.flatMap((selector) => stage.querySelectorAll(selector)));
    for (const el of stage.querySelectorAll('button')) assert.ok(members.has(el), `${el.localName}.${el.className}`);

    assert.ok(covered.includes('.pick'), '.pick has a height of 44 px');
    const wide = touchRules.filter((rule) => /min-width:\s*44px/.test(rule.body)).flatMap((rule) => rule.selectors);
    assert.ok(wide.includes('.pick'), '.pick has a width of 44 px');
    const list = (source) => rules(source).find((rule) => rule.selectors.includes('.pick-list'));
    assert.match(list(css).body, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(list(media('(max-width: 640px)')).body, /grid-template-columns:\s*minmax\(0, 1fr\)/);
    for (const selector of ['.pick-name', '.pick-line', '.pick-pledge', '.now-mine', '.now-result']) {
      const found = rules(css).find((rule) => rule.selectors.includes(selector) && /overflow-wrap:\s*anywhere/.test(rule.body));
      assert.ok(found, `${selector} breaks long words`);
    }
  }));

test('what is picked, what was right and what cannot be pressed can each be told apart', () => {
  const body = (selector) => rules(css).filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body).join('');
  assert.match(body(".pick[aria-pressed='true']"), /border-color:\s*var\(--accent\)/);
  assert.match(body(".band[aria-pressed='true']"), /background:\s*var\(--accent\)/);
  assert.match(body('.now-result .is-hit strong'), /color:\s*var\(--gain\)/);
  assert.match(body('.now-result .is-miss strong'), /color:\s*var\(--loss\)/);
  assert.match(body('button:disabled'), /opacity:\s*0?\.\d+/);
});
