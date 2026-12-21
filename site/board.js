// Read the season index and the selected leaderboard. A file that cannot be read or does not
// have the expected shape gives {ok: false, reason}.

export const INDEX_URL = 'seasons/index.json';

const SCHEMA = 'auction-night/leaderboard@1';
const INDEX_SCHEMA = 'auction-night/season-index@1';
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MINUS = '\u2212'; // a real minus sign lines up with the digits of a column of figures
const MAX_ENTRIES = 64;
const isId = (value) => typeof value === 'string' && ID.test(value);
const badShape = () => ({ ok: false, reason: 'shape' });

/**
 * Thousandths as a decimal with one place: 23667 is "23.7", and a negative number gets a minus
 * sign. Halves round away from zero, and a value that rounds to zero has no sign.
 */
export function tenthsText(milli) {
  const tenths = Math.round(Math.abs(milli) / 100);
  const text = `${Math.floor(tenths / 10)}.${tenths % 10}`;
  return milli < 0 && tenths > 0 ? `${MINUS}${text}` : text;
}

/** A rate in thousandths as a percentage with one place: 55 is "5.5%". */
export function percentText(permille) {
  return `${Math.floor(permille / 10)}.${permille % 10}%`;
}

/** The replay page opened on the replay of a night, as a link from the home page. */
export function replayHref(season, night) {
  return `viewer/index.html?replay=../seasons/${season}/${night}/replay.json`;
}

const isInteger = (x) => Number.isSafeInteger(x);
const isName = (x) => typeof x === 'string' && x.length > 0 && x.length <= 80;

function parseEntry(raw) {
  if (typeof raw !== 'object' || raw === null) return null;
  const { entry, label, kind, rank, nights, mean_milli: mean, abstain_rate_milli: abstain,
    rank_low: low = null, rank_high: high = null } = raw;
  if (!isName(entry) || !isName(label) || (kind !== 'model' && kind !== 'bot')) return null;
  if (!isInteger(rank) || rank < 1 || !isInteger(nights) || nights < 0) return null;
  if (!isInteger(mean)) return null;
  if (abstain !== null && (!isInteger(abstain) || abstain < 0 || abstain > 1000)) return null;
  const hasInterval = low !== null || high !== null;
  if (hasInterval && (!isInteger(low) || !isInteger(high) || low < 1 || high < low)) return null;
  return {
    id: entry,
    label,
    kind,
    rank,
    nights,
    mean: tenthsText(mean),
    sign: Math.sign(mean),
    abstain: abstain === null ? '—' : percentText(abstain),
    interval: hasInterval ? `${low}–${high}` : null,
  };
}

/** Selectable seasons, in display order, and the one to open on first visit. */
export function parseIndex(raw) {
  if (raw?.schema !== INDEX_SCHEMA || !Array.isArray(raw.seasons)) return badShape();
  const seasons = raw.seasons;
  if (!seasons.every(isId) || new Set(seasons).size !== seasons.length) return badShape();
  if (!seasons.includes(raw.default)) return badShape();
  return { ok: true, seasons, defaultSeason: raw.default };
}

/**
 * Check a parsed leaderboard and take what the page shows from it: the id of the season, the
 * rows in the order of the file, and the ids of the nights.
 */
export function parseBoard(raw) {
  if (raw?.schema !== SCHEMA) return badShape();
  const seasonId = raw.season?.id;
  if (!isId(seasonId)) return badShape();
  if (!Array.isArray(raw.entries) || raw.entries.length === 0 || raw.entries.length > MAX_ENTRIES) return badShape();
  if (!Array.isArray(raw.nights) || raw.nights.length === 0) return badShape();
  const rows = raw.entries.map(parseEntry);
  if (rows.includes(null)) return badShape();
  const nights = raw.nights.map((night) => ({ id: night?.night, deck: night?.deck ?? null }));
  if (!nights.every(({ id, deck }) => isId(id) && (deck === null || isId(deck)))) return badShape();
  if (new Set(nights.map(({ id }) => id)).size !== nights.length) return badShape();
  const decks = [...new Set(nights.map(({ deck }) => deck).filter((deck) => deck !== null))];
  const facts = Array.isArray(raw.season.decks) ? raw.season.decks : [];
  const incomplete = facts.filter((deck) => deck?.complete === false && decks.includes(deck.deck))
    .map((deck) => ({
      id: deck.deck,
      missing: Array.isArray(deck.missing_rotations)
        ? deck.missing_rotations.filter((r) => isInteger(r) && r >= 0 && r < 8)
        : [],
    }));
  return { ok: true, seasonId, rows, nights, decks, incomplete };
}

/**
 * Fetch and check the leaderboard. `fetchFn` is the browser's fetch, passed in so that tests can
 * stand in for it. The reason of a failure is network, status, json or shape.
 */
async function loadJson(fetchFn, url, parse) {
  let response;
  try {
    response = await fetchFn(url, { credentials: 'omit', cache: 'no-cache', referrerPolicy: 'no-referrer' });
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (!response.ok) return { ok: false, reason: 'status' };
  let raw;
  try {
    raw = await response.json();
  } catch {
    return { ok: false, reason: 'json' };
  }
  return parse(raw);
}

export function loadIndex(fetchFn) {
  return loadJson(fetchFn, INDEX_URL, parseIndex);
}

export async function loadBoard(fetchFn, seasonId) {
  if (!isId(seasonId)) return badShape();
  const board = await loadJson(fetchFn, `seasons/${seasonId}/leaderboard.json`, parseBoard);
  return board.ok && board.seasonId !== seasonId ? badShape() : board;
}
