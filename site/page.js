// The home page: puts the texts of one language into index.html, and builds the leaderboard and
// the replay cards from the checked leaderboard. Both take the document as an
// argument and know nothing of the address bar, the storage or the network (main.js does).

import { replayHref } from './board.js';
import { clear, h, setAttr } from './dom.js';
import { HTML_LANG, LANGS, nameOf, textOf } from './strings.js';

/**
 * Put one language into the page: the lang attribute and the title of the document, every
 * element that index.html marks with data-i18n, data-i18n-alt or data-href, and the state of the
 * language buttons.
 */
export function applyLanguage(doc, lang) {
  if (!LANGS.includes(lang)) throw new RangeError(`not a language: ${lang}`);
  setAttr(doc.documentElement, 'lang', HTML_LANG[lang]);
  doc.title = textOf(lang, 'page.title');
  for (const el of doc.querySelectorAll('[data-i18n]')) el.textContent = textOf(lang, el.getAttribute('data-i18n'));
  for (const el of doc.querySelectorAll('[data-i18n-alt]')) setAttr(el, 'alt', textOf(lang, el.getAttribute('data-i18n-alt')));
  for (const el of doc.querySelectorAll('[data-href]')) setAttr(el, 'href', textOf(lang, el.getAttribute('data-href')));
  for (const el of doc.querySelectorAll('[data-lang]')) {
    setAttr(el, 'aria-pressed', el.getAttribute('data-lang') === lang ? 'true' : 'false');
  }
}

/** The parts of the season section that the page fills in, found by id. */
export function seasonParts(doc) {
  const find = (id) => {
    const el = doc.getElementById(id);
    if (el === null) throw new Error(`index.html has no element with id ${id}`);
    return el;
  };
  return {
    seasonFilter: find('season-filter'),
    seasonSelect: find('select-season'),
    summary: find('season-summary'),
    rotationProgress: find('rotation-progress'),
    board: find('board'),
    boardNote: find('board-note'),
    boardFoot: find('board-foot'),
    intervalNote: find('board-interval-note'),
    seasonNotes: find('season-notes'),
    nightsBlock: find('nights-block'),
    deckFilter: find('deck-filter'),
    deckSelect: find('select-deck'),
    nights: find('nights'),
  };
}

function boardTable(doc, rows, lang, showIntervals) {
  const t = (key, ...args) => textOf(lang, key, ...args);
  const head = h(
    doc,
    'tr',
    {},
    h(doc, 'th', { scope: 'col', class: 'rank' }, t('board.rank')),
    h(doc, 'th', { scope: 'col' }, t('board.entry')),
    h(doc, 'th', { scope: 'col', class: 'num' }, t('board.nights')),
    h(doc, 'th', { scope: 'col', class: 'num' }, t('board.surplus')),
    h(doc, 'th', { scope: 'col', class: 'num' }, t('board.abstain')),
    showIntervals ? h(doc, 'th', { scope: 'col', class: 'num' }, t('board.interval')) : null,
  );
  const body = rows.map((row) =>
    h(
      doc,
      'tr',
      { class: row.kind === 'bot' ? 'is-bot' : null },
      h(doc, 'td', { class: 'rank' }, row.rank),
      h(
        doc,
        'th',
        { scope: 'row', class: 'who' },
        h(doc, 'span', { class: 'name' }, nameOf(lang, row.id, row.label)),
        row.kind === 'bot' ? h(doc, 'span', { class: 'tag' }, t('board.bot')) : null,
      ),
      h(doc, 'td', { class: 'num' }, row.nights),
      h(doc, 'td', { class: row.sign > 0 ? 'num is-gain' : row.sign < 0 ? 'num is-loss' : 'num' }, row.mean),
      h(doc, 'td', { class: 'num' }, row.abstain),
      showIntervals ? h(doc, 'td', { class: 'num' }, row.interval ?? '—') : null,
    ),
  );
  return h(doc, 'table', { class: 'board', 'aria-labelledby': 'board-title' }, h(doc, 'thead', {}, head), h(doc, 'tbody', {}, body));
}

function nightCard(doc, seasonId, id, number, lang) {
  return h(
    doc,
    'li',
    {},
    h(
      doc,
      'a',
      { class: 'card night', href: replayHref(seasonId, id) },
      h(doc, 'strong', { class: 'card-title' }, textOf(lang, 'night.title', number)),
      h(doc, 'span', { class: 'night-id' }, id),
      h(doc, 'span', { class: 'go' }, textOf(lang, 'night.go')),
    ),
  );
}

function selectOptions(doc, select, choices, selected) {
  select.replaceChildren(...choices.map(([value, label]) => h(doc, 'option', { value }, label)));
  select.value = selected;
}

/** Show the selected leaderboard and the replay cards for the selected deck. */
export function renderSeason(doc, parts, state, { seasons, seasonId, deck, lang }) {
  const ready = state.status === 'ready';
  const s1 = seasonId === 's1';
  parts.seasonFilter.hidden = seasons.length < 2;
  if (!parts.seasonFilter.hidden) {
    selectOptions(doc, parts.seasonSelect, seasons.map((id) => [id, id]), seasonId);
  }
  parts.summary.hidden = !ready;
  parts.rotationProgress.hidden = true;
  parts.boardNote.hidden = !ready;
  parts.boardFoot.hidden = true;
  parts.nightsBlock.hidden = !ready;
  parts.deckFilter.hidden = !ready || state.decks.length < 2;
  clear(parts.board);
  clear(parts.nights);
  if (!ready) {
    const failed = state.status === 'failed';
    const notes = failed && (s1 || seasonId === null);
    parts.board.appendChild(
      h(
        doc,
        'p',
        { class: 'note', role: 'status' },
        textOf(lang, failed ? 'season.failed' : 'season.loading'),
        notes ? ' ' : null,
        notes ? h(doc, 'a', { href: textOf(lang, 'link.seasons') }, textOf(lang, 'season.failedLink')) : null,
      ),
    );
    return;
  }
  const showIntervals = state.rows.some((row) => row.interval !== null);
  const singleDeck = state.decks.length === 1 && !showIntervals;
  parts.summary.textContent = textOf(lang, 'season.summary', seasonId, state.nights.length, state.decks.length);
  if (state.incomplete.length > 0) {
    const pending = state.incomplete.map(({ id, missing }) => {
      const rotations = missing.map((r) => `r${r}`).join(', ');
      return rotations ? textOf(lang, 'season.missingRotations', id, rotations) : id;
    });
    parts.rotationProgress.textContent = textOf(lang, 'season.provisional', pending.join(' · '));
    parts.rotationProgress.hidden = false;
  }
  parts.intervalNote.textContent = singleDeck ? textOf(lang, 'season.oneDeck') : '';
  parts.seasonNotes.hidden = !s1;
  parts.boardFoot.hidden = !singleDeck && !s1;
  parts.board.appendChild(boardTable(doc, state.rows, lang, showIntervals));
  if (!parts.deckFilter.hidden) {
    const choices = [['', textOf(lang, 'season.allDecks')], ...state.decks.map((id) => [id, id])];
    selectOptions(doc, parts.deckSelect, choices, deck);
  }
  state.nights.forEach(({ id, deck: nightDeck }, i) => {
    if (deck === '' || nightDeck === deck) {
      parts.nights.appendChild(nightCard(doc, seasonId, id, i + 1, lang));
    }
  });
}
