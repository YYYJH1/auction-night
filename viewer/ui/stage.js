// The stage: the lot that is playing, assembled from the pieces and kept up to date.
//
// render(lot, lens, {opening, recap, veiled}) builds the DOM of one lot. update(t, {hold, guess,
// bets, shown, mind}) puts it into the state of time t: it shows the chat lines the script has
// reached, advances the bid animation, marks the speaker, shows the overlay once the hammer has
// fallen, and keeps the panel of what is going on under the lot card. Both are cheap enough to run
// on every frame. On
// the lot of the question (lib/guess.js) the overlay is filled in only when the hammer falls:
// until then the DOM of that lot holds no number that says how it ends.
// Beside the lot card stand the running earnings (with the lens on), and under it, once the last
// lot has played out, the ranking of the night, with a link to what the seats planned at the start
// (with the lens on too).
// The stage owns the scripts of each lot, so the page asks it how long a lot lasts (and, for the
// highlights and the three-minute version, where in the lot a moment is), and the small state
// that outlives a lot (whether the glossary is open, which seat cards are open, which lot
// explained the stop, and which words have had their note).
//
// A word that the lot card or a line of the talk brings for the first time is explained beside it
// (lib/notes.js, ui/note.js). On a page of one column the notes of the card fold away when the talk
// begins, so that the panel sits higher, and come back when the time is taken back before it.
// That is so only for a viewer who has had the card on the screen before the talk, and only where
// each note that came up by itself has had its time to be read, which the reading pace gives in
// the lot that firstLots names for its word. So a lot that is entered finished, or half way, keeps
// its notes, and so does one where a viewer who went ahead meets a word of an earlier lot. The
// three-minute version has none that come up.
//
// A lot has two paces (lib/script.js): the reading pace of the lots, one script for each side of
// the lens, and the pace of the three-minute version, which no lens changes.

import { animationFor } from '../anim/index.js';
import { clear, h, toggle } from '../lib/dom.js';
import { formatClass, formatTitle } from '../lib/format.js';
import { guessLotOf, tallyOf } from '../lib/guess.js';
import { glancesOf, termsIn } from '../lib/lines.js';
import { cardNotes, firstLots, newNotes, wordsOf } from '../lib/notes.js';
import { readingScriptOf } from '../lib/pace.js';
import { buildScript, stateAt } from '../lib/script.js';
import { rankingOf } from '../lib/standings.js';
import { STR } from '../lib/strings.js';
import { mountChat } from './chat.js';
import { createNotes } from './note.js';
import { mountNow } from './now.js';
import { openingsLink } from './openings.js';
import { mountOverlay } from './overlay.js';
import { mountRanking } from './ranking.js';
import { mountOpeningCard } from './review.js';
import { mountSeats } from './seats.js';
import { mountStandings } from './standings.js';

function chip(doc, text, className = 'chip') {
  return h(doc, 'span', { class: className }, text);
}

function lotCard(doc, lot, model, notes) {
  const item = lot.item;
  const klass = `fmt-${formatClass(lot.format)}`;
  // A label that has a note is a button, and the notes stand in a block of their own on the card.
  const box = h(doc, 'div', { class: 'lot-notes' });
  const buttons = new Map();
  for (const { word, label, text } of cardNotes(lot)) {
    // A card has a tier, 'tier' or 'tier-box', and a format.
    const tier = word === 'tier' || word === 'tier-box';
    const { button, note } = notes.add({
      id: tier ? 'note-tier' : 'note-format',
      word,
      label,
      text,
      body: [h(doc, 'strong', {}, label), ' ', text],
      className: tier ? 'chip' : `chip chip-format ${klass}`,
      folds: true,
      box,
    });
    buttons.set(tier ? 'tier' : word, button);
    box.appendChild(note);
  }
  const chips = [
    item?.tag ? chip(doc, item.tag, 'chip chip-tag') : null,
    buttons.get('tier'),
    buttons.get(lot.format) ?? chip(doc, formatTitle(lot.format), `chip chip-format ${klass}`),
    item && item.reserve > 0 ? chip(doc, STR.stage.reserve(item.reserve)) : null,
  ];
  return h(
    doc,
    'header',
    { class: `lot-card ${klass}` },
    h(doc, 'div', { class: 'lot-emoji', 'aria-hidden': true }, item?.emoji ?? ''),
    h(
      doc,
      'div',
      { class: 'lot-main' },
      h(doc, 'p', { class: 'lot-count' }, STR.stage.lotOf(lot.lot, model.night.n_lots)),
      h(doc, 'h2', { class: 'lot-title' }, item?.name ?? STR.lotList.lot(lot.lot)),
      h(doc, 'p', { class: 'chips' }, chips),
      item?.blurb ? h(doc, 'p', { class: 'lot-blurb' }, item.blurb) : null,
    ),
    box.children.length > 0 ? box : null,
  );
}

function section(doc, className, label, ...children) {
  return h(doc, 'section', { class: className, 'aria-label': label }, children);
}

/**
 * Create the stage inside `root`.
 * options.reduceMotion: jump envelopes open instead of swinging them.
 * options.act: how the buttons of the panel send their action (lib/state.js) to the page.
 * options.isNarrow: whether the page is one column now (ONE_COLUMN in lib/notes.js); it is asked
 * on every update, and without it the page is taken as wide.
 * options.hasScrolledUp: whether the viewer has scrolled up by hand in the lot on show; it is
 * asked before the stage scrolls the window, which it then does not do. Without it the answer is
 * no.
 */
export function createStage(doc, root, model, options = {}) {
  const reduceMotion = Boolean(options.reduceMotion);
  const isNarrow = options.isNarrow ?? (() => false);
  const hasScrolledUp = options.hasScrolledUp ?? (() => false);
  const recapScripts = new Map();
  const readingScripts = { on: new Map(), off: new Map() }; // by the side of the lens
  // `seenCards` holds the lots whose card the viewer has had on the screen before the talk.
  const ui = { glossary: { open: false, focus: null, lot: null }, cards: new Set(), noteLot: null, notes: newNotes(), seenCards: new Set() };
  const guessLot = guessLotOf(model);
  // Where each word comes up when the night is watched from its start: the lots whose reading pace
  // has the time to read its note.
  const firsts = firstLots(model);
  let current = null;

  /** The script of a lot, built once by `build`; null for a lot that was not played. */
  function scriptIn(cache, lotNo, build) {
    if (!cache.has(lotNo)) {
      const lot = model.lot(lotNo);
      cache.set(lotNo, lot === null ? null : build(lot, animationFor(lot.format)));
    }
    return cache.get(lotNo);
  }

  const recapScriptFor = (lotNo) => scriptIn(recapScripts, lotNo, (lot, anim) => buildScript(lot, anim.duration(lot), anim.hammerAt(lot)));
  const scriptFor = (lotNo, lens) =>
    scriptIn(lens ? readingScripts.on : readingScripts.off, lotNo, (lot, anim) => readingScriptOf(model, lot, anim, { lens, guessLot }));

  /**
   * Build the DOM of a lot. `opening` says that this is the lots in their order (and not a
   * segment of the three-minute version), so that the first lot opens with the predictions of
   * the host. `recap` says that it is a segment of that version. `lens` is the side of the lens
   * to show, and `veiled` says that the viewer has it on and the question shut it.
   */
  function render(lotNo, lens, { opening = false, recap = false, veiled = false } = {}) {
    clear(root);
    current = null;
    const lot = model.lot(lotNo);
    if (lot === null) {
      root.appendChild(h(doc, 'p', { class: 'empty' }, STR.stage.noLot));
      return;
    }
    const anim = animationFor(lot.format);
    const ctx = { model, lens, reduceMotion, ui };
    // The words that this lot brings are met as it is drawn, so their notes are up with it.
    const notes = createNotes(doc, ui.notes, lot.lot, { auto: !recap });
    notes.meet(wordsOf(lot));
    // Whether each note of the card that comes up by itself here has had that time.
    const timed = cardNotes(lot).every(({ word }) => ui.notes.first.get(word) !== lot.lot || firsts.get(word) === lot.lot);

    // The running earnings give away what a thing is worth to its winner: only with the lens.
    const top = h(doc, 'div', { class: lens ? 'lot-top has-standings' : 'lot-top' }, lotCard(doc, lot, model, notes));
    root.appendChild(top);
    const standings = lens ? mountStandings(doc, top, lot, { model }) : null;
    // The ranking goes here when the last lot has played out. The place is empty until then.
    const closes = !recap && lotNo === model.lotNos.at(-1) && rankingOf(model) !== null;
    const finale = closes ? h(doc, 'div', { class: 'finale is-pending' }) : null;
    if (finale !== null) root.appendChild(finale);
    const asks = !recap && lot.lot === guessLot;
    const now = mountNow(doc, root, lot, { model, lens, recap, asks, act: options.act, ui, notes, reduceMotion });
    // The cap of the night is no secret of any seat, so this line is shown with the lens off too.
    if (lot.muted.length > 0) {
      const text = STR.stage.capNote(model.mutedFrom ?? lot.lot, lot.muted);
      root.appendChild(h(doc, 'p', { class: 'cap-note', role: 'status' }, text));
    }
    const note = h(
      doc,
      'p',
      { class: lens ? 'lens-note is-on' : 'lens-note is-off', role: 'status' },
      veiled ? STR.guess.lensNote : lens ? (recap ? STR.lens.onRecap : STR.lens.on) : STR.lens.off,
    );
    root.appendChild(note);
    if (opening === true && lotNo === model.lotNos[0]) mountOpeningCard(doc, root, model);
    const bids = section(doc, 'bids', STR.bids.title);
    const view = anim.mount(doc, bids, lot, ctx);
    root.appendChild(bids);
    const overlay = mountOverlay(doc, root, lot, { ...ctx, lazy: lot.lot === guessLot });
    const seatsBox = section(doc, 'seats', STR.stage.seats);
    const seats = mountSeats(doc, seatsBox, lot, ctx);
    root.appendChild(seatsBox);
    const chatBox = section(doc, 'chat-box', STR.stage.chat, h(doc, 'h3', { class: 'section-title' }, STR.stage.chat));
    chatBox.appendChild(h(doc, 'p', { class: 'chat-note' }, STR.stage.chatNote));
    const chat = mountChat(doc, chatBox, lot, ctx);
    root.appendChild(chatBox);
    const hostEl =
      lens && lot.host
        ? h(
            doc,
            'section',
            { class: 'host is-pending', 'aria-label': STR.stage.host },
            h(doc, 'h3', { class: 'section-title' }, STR.stage.host),
            h(doc, 'p', { class: 'host-line' }, lot.host),
            [...termsIn(lot.host), STR.lens.hostNote].map((line) => h(doc, 'p', { class: 'host-note' }, line)),
          )
        : null;
    if (hostEl !== null) root.appendChild(hostEl);
    const script = recap ? recapScriptFor(lotNo) : scriptFor(lotNo, lens);
    // At the reading pace the picture of the bids rests on the seats as the script says it does.
    const rest = recap ? null : glancesOf(model, lot);
    current = { lotNo, lens, recap, lot, script, rest, anim, view, overlay, seats, chat, hostEl, now, notes, timed, bids, standings, finale, ended: null };
  }

  /**
   * Fold the notes of the lot card, or bring them back, for time t of a lot (see the head of this
   * file). The card beat ends where the talk begins, or, in a lot without a line, what follows it.
   */
  function foldNotes(t) {
    const { lotNo, script, notes, timed } = current;
    const begun = t >= script.beats[0].end;
    if (!begun) ui.seenCards.add(lotNo);
    notes.fold(begun && timed && isNarrow() && ui.seenCards.has(lotNo));
  }

  /**
   * Write the ranking of the night when the last lot has played out, and take it away on the way
   * back. It comes into view when the lot ends before the eyes of the reader, not when a lot is
   * drawn already over; a reader whose window is already below the bids is reading on, and one who
   * has scrolled up by hand in this lot is left there too. What the seats planned for the night is
   * told on the awards page, which the ranking links to.
   */
  function showFinale(done, tally) {
    const { finale, bids, ended, lens } = current;
    current.ended = done;
    if (done === (ended === true)) return;
    toggle(finale, 'is-pending', !done);
    if (!done) {
      clear(finale);
      return;
    }
    const { root: ranking } = mountRanking(doc, finale, model, { tally });
    const link = lens ? openingsLink(doc, model) : null;
    if (link !== null) ranking.appendChild(link);
    if (ended === null || typeof ranking.scrollIntoView !== 'function') return;
    if (hasScrolledUp() || bids.getBoundingClientRect?.().bottom <= 0) return;
    ranking.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  /**
   * Put the stage into the state of time t (seconds into the lot). `hold` says why playback
   * stands still; `guess`, `bets`, `shown` and `mind` are those of lib/state.js. Returns the
   * script state.
   */
  function update(t, { hold = null, guess = null, bets = {}, shown = {}, mind = null } = {}) {
    if (current === null) return null;
    const state = stateAt(current.script, t);
    if (!current.recap) foldNotes(state.t);
    const frame = current.anim.frameAt(current.lot, state.bidT ?? 0, {
      trueValue: model.reveal.true_values[current.lotNo] ?? null,
      lens: current.lens,
      rest: current.rest,
      // The three-minute version shows the board from the start of the bids, in all its beats.
      waits: !current.recap,
    });
    current.chat.update(state, frame);
    current.seats.update(state, frame);
    const caption = current.view.update(frame);
    current.overlay?.update(frame);
    if (current.hostEl !== null) toggle(current.hostEl, 'is-pending', !state.hostShown);
    current.now.update(state, { frame, caption, hold, guess, bets, shown, mind, askAt: current.script.askAt });
    // A box that was sold keeps what it is worth to itself until it is opened.
    const box = current.lot.format === 'blind_box' && !current.lot.hammer.unsold;
    current.standings?.update((box ? frame.reveal : frame.verdict) !== null);
    if (current.finale !== null) showFinale(state.done, tallyOf(model, { bets, shown, guess }));
    return state;
  }

  /**
   * Bring the panel into view: app.js asks for it when playback stops, at the hammer or at the
   * question, and when the talk or the asking begins. A browser does nothing when all of the
   * panel is on the screen already. A reader whose window is below the bids is reading on, and one
   * who has scrolled up by hand in this lot has chosen where to look: both are left there.
   * With `jump`, for whoever has followed the link of a highlight to see that moment, the panel
   * comes onto the screen wherever the window stood and whatever was done by hand, and at once.
   * `cover` is how much of the top of the window a bar takes that stays there: a panel that
   * begins above what is left and is taller than it is lined up by its top.
   */
  function showNow({ jump = false, cover = 0 } = {}) {
    const panel = current?.now.root;
    if (typeof panel?.scrollIntoView !== 'function') return;
    if (!jump && (hasScrolledUp() || current.bids.getBoundingClientRect?.().bottom <= 0)) return;
    // A panel above what the window shows that does not fit there is read from its top: 'nearest'
    // would line up its end. One that fits is left to 'nearest', which shows all of it.
    const box = jump ? panel.getBoundingClientRect?.() : null;
    const fromTop = box?.top < cover && box.bottom - box.top > (doc.documentElement?.clientHeight ?? 0) - cover;
    panel.scrollIntoView({ block: fromTop ? 'start' : 'nearest', behavior: jump || reduceMotion ? 'auto' : 'smooth' });
  }

  return {
    render,
    update,
    showNow,
    /** Seconds the lot lasts at normal speed; 0 for a lot that was not played. */
    durationOf: (lotNo, lens = true) => scriptFor(lotNo, lens)?.duration ?? 0,
    /** The script of a lot (lib/script.js) with that lens, or null for a lot that was not played. */
    scriptOf: (lotNo, lens = true) => scriptFor(lotNo, lens),
    /** The script of a lot as the three-minute version plays it, or null. */
    recapScriptOf: (lotNo) => recapScriptFor(lotNo),
  };
}
