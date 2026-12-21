// The home page: connects the texts, the leaderboard, the language buttons and the browser.
//
// The decisions live in the other files of this folder. This one reads the language that the
// reader chose before, asks the browser for the language list, and fetches the season index and
// the selected leaderboard from this site.

import { loadBoard, loadIndex } from './board.js';
import { applyLanguage, renderSeason, seasonParts } from './page.js';
import { LANGS, pickLanguage } from './strings.js';

const doc = document;
const win = window;
const KEY = 'auction-night.lang';

// Storage can be missing, full or refused (a private window, blocked site data). Every use of it
// sits in a try block, and the page works without it.
function remembered() {
  try {
    return win.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function remember(lang) {
  try {
    win.localStorage.setItem(KEY, lang);
  } catch {
    // the choice then lasts until the page is closed
  }
}

function browserLanguages() {
  const nav = win.navigator ?? {};
  return Array.isArray(nav.languages) && nav.languages.length > 0 ? nav.languages : [nav.language ?? ''];
}

const parts = seasonParts(doc);
const fetchJson = win.fetch.bind(win);
let lang = pickLanguage({ stored: remembered(), languages: browserLanguages() });
let state = { status: 'loading' };
let seasons = [];
let seasonId = null;
let deck = '';
let latestRequest = 0;

function draw() {
  applyLanguage(doc, lang);
  renderSeason(doc, parts, state, { seasons, seasonId, deck, lang });
}

for (const button of doc.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => {
    const chosen = button.getAttribute('data-lang');
    if (!LANGS.includes(chosen) || chosen === lang) return;
    lang = chosen;
    remember(lang);
    draw();
  });
}

async function openSeason(id) {
  const request = ++latestRequest;
  seasonId = id;
  deck = '';
  state = { status: 'loading' };
  draw();
  const board = await loadBoard(fetchJson, id);
  if (request !== latestRequest) return;
  state = board.ok ? { status: 'ready', ...board } : { status: 'failed' };
  if (board.ok && board.decks.length > 1) deck = board.decks[0];
  draw();
}

parts.seasonSelect.addEventListener('change', () => {
  const selected = parts.seasonSelect.value;
  if (selected !== seasonId && seasons.includes(selected)) openSeason(selected);
});

parts.deckSelect.addEventListener('change', () => {
  const selected = parts.deckSelect.value;
  if (state.status === 'ready' && (selected === '' || state.decks.includes(selected))) {
    deck = selected;
    draw();
  }
});

async function boot() {
  draw();
  const index = await loadIndex(fetchJson);
  if (index.ok) {
    seasons = index.seasons;
    await openSeason(index.defaultSeason);
  } else {
    state = { status: 'failed' };
    draw();
  }
}

boot();
