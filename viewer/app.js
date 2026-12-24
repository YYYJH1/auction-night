// The page: connects the replay, the playback state and the DOM to the browser.
//
// The decisions live in lib/ (pure functions) and ui/ (DOM built from a document argument).
// This file only wires them to the address bar, the animation clock, the keyboard and the
// controls. It reads one replay.json, from ?replay=<path> or from the file picker.
//
// There are five parts, and one of them is on show at a time (`view`):
//   lots         the lots one by one, with the stage
//   recap        the three-minute version: a plan of segments (lib/recap.js) on one clock
//   highlights   the list of highlights
//   awards       the ranking of the night, the awards, and the findings of the judges and the program
//   review       the review of the host: its recap, and its predictions with what became of them
// The lots and the recap are played by the same reducer (lib/state.js). The recap is a night
// of one unit as long as its plan, so play, pause, speed, seek and the end of the night work
// the same way, and its previous and next buttons move between segments. The lens and the
// speed are shared: both states always agree on them. A part is chosen by the address, so the
// links of the top bar, the back button and a pasted link all work the same way.
//
// On a phone the top bar is one row: the name of the night, a button that unfolds the rest, and
// the play button (style.css). The page folds the bar again when it follows the address to a part,
// a lot or a highlight, when a link of the parts is chosen, and when a night is opened.
//
// The lots are paced for reading (lib/script.js) and stop at the hammer until told to go on; the
// recap keeps its own pace and never stops. The clock runs while the state says it is moving
// (isMoving), so a stop asks for no frames. The page brings the panel into view by itself at a
// stop, and when playing on or a button of the panel reaches the talk or the asking, unless the
// viewer has scrolled up by hand in that lot (followHand). The link of a highlight brings it onto
// the screen wherever the window stood (showMoment).
//
// Before the bids of a lot the audience may pick who will take it, and one lot of the night asks
// how it will end on a card of its own (lib/guess.js, lib/state.js). While that question is open
// its lot is shown with the lens shut (lensShown). A part that shows how lots end in another way
// takes away what was left to ask about them (spoil).

import { clear, h, setAttr, setText, toggle } from './lib/dom.js';
import { createClock } from './lib/clock.js';
import { clock, nightName } from './lib/format.js';
import { guessLotOf, tallyOf } from './lib/guess.js';
import { linkTarget } from './lib/highlights.js';
import { fetchReplayText, parseReplay, readFileText, ReplayError } from './lib/load.js';
import { ONE_COLUMN } from './lib/notes.js';
import { planRecap, recapAt, segmentStart } from './lib/recap.js';
import { formatHash, formatMomentHash, formatPageHash, PAGES, parseHash, replayParam } from './lib/route.js';
import { cleanLine } from './lib/safe.js';
import { panelMoments } from './lib/script.js';
import { rankingOf } from './lib/standings.js';
import { initialState, isAsking, isMoving, lensShown, reduce, SPEEDS } from './lib/state.js';
import { STR } from './lib/strings.js';
import { pledgeBrokenOn } from './lib/verdicts.js';
import { mountAwards } from './ui/awards.js';
import { mountHighlights } from './ui/highlights.js';
import { mountLotList } from './ui/lotlist.js';
import { mountRecapBar } from './ui/recap.js';
import { mountReview } from './ui/review.js';
import { createStage } from './ui/stage.js';
import { mountViews } from './ui/views.js';

const doc = document;
const byId = (id) => doc.getElementById(id);
const els = {
  bar: byId('topbar'),
  night: byId('night-label'),
  more: byId('more'),
  views: byId('views'),
  controls: byId('controls'),
  transport: byId('transport'),
  prev: byId('btn-prev'),
  play: byId('btn-play'),
  next: byId('btn-next'),
  speeds: byId('speeds'),
  scrub: byId('scrub'),
  time: byId('time'),
  lens: byId('lens'),
  halt: byId('halt'),
  file: byId('file'),
  fileLabel: byId('file-label'),
  panel: byId('panel'),
  app: byId('app'),
  lotsTitle: byId('lots-title'),
  lotList: byId('lot-list'),
  stage: byId('stage'),
  recapBar: byId('recap-bar'),
  lotStage: byId('lot-stage'),
  page: byId('page'),
};
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const oneColumn = window.matchMedia(ONE_COLUMN);
const speedButtons = [];
const UP_KEYS = new Set(['PageUp', 'Home', 'ArrowUp']); // the keys that scroll a window up
const SWIPE = 10; // a finger scrolls once it has gone more than this many pixels

// session: {model, stage, lotList, views, ctx, visited, recap: {plan, ctx, bar}, ui}
// state is the playback of the lots, recapState the playback of the recap.
let session = null;
let state = null;
let recapState = null;
let view = 'lots';
let revealed = false; // the spoiler gate of the highlights and of the review is open
let scrolledUp = false; // the viewer has scrolled up in the lot on show (followHand)
let shownRecap = null; // {index, lens}: what the stage shows while the recap plays
let latestLoad = 0;

const playing = () => (view === 'lots' ? isMoving(state) : view === 'recap' ? isMoving(recapState) : false);
// The parts that are a page in the place of the stage: nothing plays there.
const isPage = (name) => name === 'highlights' || name === 'awards' || name === 'review';
// The viewer has the lens on and the open question keeps it shut.
const veiled = (s) => s.lens && !lensShown(s);

// One clock drives playback. It asks the browser for a frame, turns the time since the last
// frame into a tick, and goes on while the page is playing.
const frames = createClock({
  request: (callback) => window.requestAnimationFrame(callback),
  cancel: (id) => window.cancelAnimationFrame(id),
  onTick(seconds) {
    if (session === null || !playing()) return false;
    if (seconds > 0) dispatch({ type: 'tick', dt: seconds });
    return playing();
  },
});

// --------------------------------------------------------------------------- panels

function showPanel(kind, lines = []) {
  clear(els.panel);
  els.panel.hidden = false;
  const pick = h(doc, 'label', { class: 'btn btn-primary', for: 'file' }, STR.welcome.pick);
  if (kind === 'welcome') {
    els.panel.append(h(doc, 'h2', {}, STR.welcome.title), h(doc, 'p', {}, STR.welcome.body), pick);
  } else if (kind === 'loading') {
    els.panel.append(h(doc, 'p', { role: 'status' }, STR.loading));
  } else if (kind === 'notice') {
    els.panel.append(h(doc, 'p', { role: 'status', class: 'notice' }, lines.join(' ')));
  } else {
    els.panel.append(
      h(doc, 'h2', {}, STR.loadFailed),
      h(doc, 'ul', { role: 'alert' }, lines.map((line) => h(doc, 'li', {}, line))),
      pick,
    );
  }
}

function hidePanel() {
  clear(els.panel);
  els.panel.hidden = true;
}

function fail(error) {
  const lines = error instanceof ReplayError ? error.messages : [cleanLine(error?.message ?? '', 160)];
  showPanel('error', lines.filter(Boolean));
}

// --------------------------------------------------------------------------- controls

// Tells the style sheet how high the top bar is now (followBarHeight). The observer hears of a new
// height only after the next layout, so whoever scrolls at once after a change measures first.
let measureBar = () => {};

/**
 * The top bar can wrap onto a second row, and the column of lots sticks below it, so the page
 * measures the bar and tells the style sheet (--topbar-h). Without ResizeObserver the style
 * sheet keeps its own guess for a bar of one row.
 */
function followBarHeight() {
  const root = doc.documentElement;
  if (!els.bar || !root?.style || typeof window.ResizeObserver !== 'function') return;
  measureBar = () => root.style.setProperty('--topbar-h', `${els.bar.offsetHeight}px`);
  new window.ResizeObserver(measureBar).observe(els.bar);
  measureBar();
}

/**
 * Fold the bar of a phone to its one row, or unfold it. A wide window shows all of the bar either
 * way (style.css).
 */
function foldBar(folded) {
  const held = doc.activeElement;
  toggle(els.bar, 'is-folded', folded);
  setAttr(els.more, 'aria-expanded', !folded);
  // The control that was in use may be among those that are gone: the keyboard goes on from the button.
  if (folded && held && held !== els.more && els.bar.contains?.(held) && held.offsetParent === null) els.more.focus?.();
}

function initControls() {
  setText(els.fileLabel, STR.openAnother);
  setText(els.more, STR.controls.more);
  els.more.addEventListener('click', () => foldBar(els.more.getAttribute('aria-expanded') === 'true'));
  setText(els.lotsTitle, STR.lotList.title);
  setAttr(els.speeds, 'aria-label', STR.controls.speeds);
  setAttr(els.scrub, 'aria-label', STR.controls.seek);
  setAttr(els.controls, 'aria-label', STR.controls.group);
  setAttr(els.views, 'aria-label', STR.views.label);
  for (const speed of SPEEDS) {
    const button = h(doc, 'button', { type: 'button', class: 'btn speed', 'data-speed': String(speed) }, STR.controls.speed(speed));
    button.addEventListener('click', () => dispatch({ type: 'speed', value: speed }));
    els.speeds.appendChild(button);
    speedButtons.push({ speed, button });
  }
  els.prev.addEventListener('click', () => step(-1));
  els.next.addEventListener('click', () => step(1));
  els.play.addEventListener('click', () => dispatch({ type: 'toggle' }));
  els.lens.addEventListener('click', () => {
    // On the lot of the open question the button shows the lens shut: pressing it gives the
    // question up and opens the lens.
    if (view === 'lots' && session !== null && isAsking(state)) {
      dispatch({ type: 'answer', skip: true });
      dispatch({ type: 'lens', value: true });
    } else dispatch({ type: 'lens', value: !state.lens });
  });
  els.halt.addEventListener('click', () => dispatch({ type: 'halt', value: !state.halt }));
  els.scrub.addEventListener('input', () => {
    const length = view === 'recap' ? session.recap.plan.length : session.ctx.durationOf(state.lot, lensShown(state));
    dispatch({ type: 'seek', t: (Number(els.scrub.value) / 1000) * length });
  });
}

/**
 * Notice that the viewer scrolls up by hand in the lots: with the wheel, with a finger that goes
 * down, or with a key. For the rest of that lot the page does not scroll by itself (ui/stage.js).
 * Going down does not count: the picture of the bids, with the rising price of an English lot, is
 * below the panel, where a phone has to be scrolled down to see it, and the result is to be
 * brought back at the hammer.
 * A scroll event would not say whose move it was: the window also moves when the notes fold away
 * and when the page brings the panel into view.
 */
function followHand() {
  const mark = () => {
    if (view === 'lots') scrolledUp = true;
  };
  const listen = (type, fn) => doc.addEventListener(type, fn, { passive: true });
  let highest = null; // {x, y}: the highest point that a finger, alone on the screen, has been to
  listen('wheel', (event) => {
    // With Ctrl the wheel zooms, with Shift it goes sideways, and so does a swipe on a touch pad
    // that is more across than up.
    if (!event.ctrlKey && !event.shiftKey && -event.deltaY > Math.abs(event.deltaX)) mark();
  });
  listen('touchstart', (event) => {
    const finger = event.touches.length === 1 ? event.touches[0] : null;
    highest = finger === null ? null : { x: finger.clientX, y: finger.clientY };
  });
  listen('touchmove', (event) => {
    if (highest === null || event.touches.length !== 1) return;
    const { clientX: x, clientY: y } = event.touches[0];
    // The way down is counted from the highest point, so that a finger that went up to read on
    // and comes down again is seen. One that goes further across is on the strip of lots.
    if (y < highest.y) highest = { x, y };
    else if (y - highest.y > SWIPE && y - highest.y > Math.abs(x - highest.x)) mark();
  });
  listen('keydown', (event) => {
    // In a control the same keys move its own value or caret, the progress bar among them.
    const tag = event.target?.tagName;
    if (UP_KEYS.has(event.key) && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') mark();
  });
}

/** Previous and next: a lot in the lots, a segment in the recap. */
function step(direction) {
  if (session === null) return;
  if (view === 'lots') {
    dispatch({ type: direction > 0 ? 'next' : 'prev' });
  } else if (view === 'recap') {
    const to = segmentStart(session.recap.plan, recapState.t, direction);
    if (to !== null) dispatch({ type: 'seek', t: to });
  }
}

function syncControls() {
  const pages = isPage(view);
  els.transport.hidden = pages;
  const lens = view === 'lots' ? lensShown(state) : state.lens;
  setText(els.lens, `${lens ? '●' : '○'} ${STR.lens.label}`);
  setAttr(els.lens, 'aria-checked', lens);
  session.views.update(view, state.lot);
  if (pages) return;
  const recap = view === 'recap';
  const current = recap ? recapState : state;
  const length = recap ? session.recap.plan.length : session.ctx.durationOf(state.lot, lensShown(state));
  const moving = isMoving(current);
  setText(els.prev, `‹ ${recap ? STR.controls.prevSegment : STR.controls.prev}`);
  setText(els.next, `${recap ? STR.controls.nextSegment : STR.controls.next} ›`);
  setText(els.play, moving ? `⏸ ${STR.controls.pause}` : `▶ ${current.hold === null ? STR.controls.play : STR.controls.go}`);
  setAttr(els.play, 'aria-pressed', moving);
  // The recap never stops, so it has no switch for that.
  els.halt.hidden = recap;
  setText(els.halt, `${state.halt ? '●' : '○'} ${STR.controls.halt}`);
  setAttr(els.halt, 'aria-checked', state.halt);
  for (const { speed, button } of speedButtons) setAttr(button, 'aria-pressed', speed === current.speed);
  setAttr(els.scrub, 'aria-label', recap ? STR.recap.seek : STR.controls.seek);
  const place = String(Math.round((current.t / length) * 1000));
  // A reader who drags the bar keeps it, except when the question stops it short.
  const held = doc.activeElement === els.scrub && current.hold !== 'guess';
  if (!held && els.scrub.value !== place) els.scrub.value = place;
  setText(els.time, `${clock(current.t)} / ${clock(length)}`);
}

/**
 * Name the night in the top bar and in the title of the page. The tags it is filed under are the
 * hint for a pointer that rests on the name.
 */
function showNight(model) {
  const { name, filed } = nightName(model.night);
  setText(els.night, [name, STR.night.lots(model.lots.length, model.night.n_lots)].join(' · '));
  // The words of a file stay out of attributes where they read like markup or like a link with
  // a scheme. A night whose id or tags hold such a character has no hint.
  setAttr(els.night, 'title', /[<>":]/.test(filed) ? null : filed);
  doc.title = STR.documentTitle(name);
}

// --------------------------------------------------------------------------- playback

/** Send an action to the part on show. The lens and the speed belong to every part. */
function dispatch(action) {
  if (session === null) return;
  if (action.type === 'lens' || action.type === 'speed') {
    state = reduce(state, action, session.ctx).state;
    recapState = reduce(recapState, action, session.recap.ctx).state;
    if (view === 'lots') refresh(null);
    else if (view === 'recap') refreshRecap(false);
    else renderPage();
    if (action.type === 'speed') syncControls();
    if (playing()) frames.start();
    return;
  }
  if (view === 'lots') dispatchLots(action);
  else if (view === 'recap') dispatchRecap(action);
}

function dispatchLots(action) {
  const before = state;
  const result = reduce(state, action, session.ctx);
  state = result.state;
  // Another lot: the window may be moved for the viewer again.
  if (state.lot !== before.lot) scrolledUp = false;
  for (const effect of result.effects) {
    if (effect.kind === 'push') history.pushState(null, '', effect.hash);
    else history.replaceState(null, '', effect.hash);
  }
  refresh(before);
  // A stop, at the hammer or at the question, brings the panel into view, once, and so does a
  // start of the talk or of the asking. After the drawing, which may have folded the notes above.
  const stopped = state.hold !== null && (before.hold !== state.hold || before.lot !== state.lot);
  if (stopped || reachedTurn(before, action)) session.stage.showNow();
  noteEnd();
  if (isMoving(state)) frames.start();
}

/**
 * Whether playing on, or a button of the panel, has just brought the lot to its first line or to
 * the asking. Dragging the bar does not count: the page would slide away from under the finger.
 */
function reachedTurn(before, action) {
  if ((action.type !== 'tick' && action.type !== 'line') || before.lot !== state.lot) return false;
  const script = session.ctx.scriptOf(state.lot, lensShown(state));
  // A lot that has been seen asks nothing: its time goes from the talk straight to the bids.
  if (script === null || state.t >= script.bidStart) return false;
  return panelMoments(script).some((at) => before.t < at && state.t >= at);
}

function dispatchRecap(action) {
  // The recap has one address. Its reducer's own history effects are dropped.
  recapState = reduce(recapState, action, session.recap.ctx).state;
  refreshRecap(false);
  noteEnd();
  if (isMoving(recapState)) frames.start();
}

/**
 * Reaching the end of the last lot, or of the recap, opens the highlights, the review and the
 * ranking. Under the last lot the ranking is on show at once, so there is nothing left to ask.
 */
function noteEnd() {
  if (revealed) return;
  const last = session.model.lotNos.at(-1);
  const lotsOver = view === 'lots' && !isMoving(state) && state.lot === last && state.t >= session.ctx.durationOf(last, lensShown(state));
  const recapOver = view === 'recap' && !isMoving(recapState) && recapState.t >= session.recap.plan.length;
  if (lotsOver || recapOver) revealed = true;
  if (lotsOver && rankingOf(session.model) !== null) spoil();
}

function refresh(before) {
  const { stage, lotList, visited } = session;
  const lens = lensShown(state);
  if (before === null || before.lot !== state.lot || lensShown(before) !== lens || veiled(before) !== veiled(state)) {
    stage.render(state.lot, lens, { opening: true, veiled: veiled(state) });
    visited.add(state.lot);
    lotList.update(state.lot, visited);
  }
  stage.update(state.t, { hold: state.hold, guess: state.guess, bets: state.bets, shown: state.shown, mind: state.mind });
  syncControls();
}

/** How lot `lot` ends, or every lot without it, has been shown another way: nothing left to ask. */
function spoil(lot) {
  state = reduce(state, { type: 'spoil', lot }, session.ctx).state;
}

function refreshRecap(force) {
  const { stage, lotList, visited, recap } = session;
  const at = recapAt(recap.plan, recapState.t);
  if (at.segment === null) return;
  spoil(at.segment.lot);
  if (force || shownRecap === null || shownRecap.index !== at.index || shownRecap.lens !== recapState.lens) {
    shownRecap = { index: at.index, lens: recapState.lens };
    stage.render(at.segment.lot, recapState.lens, { recap: true });
    recap.bar.show(at.segment, recapState.lens);
    visited.add(at.segment.lot);
    lotList.update(at.segment.lot, visited);
  }
  stage.update(at.lotT);
  recap.bar.update(at);
  syncControls();
}

// ------------------------------------------------------------------------------- parts

function renderPage() {
  const { model, ui } = session;
  clear(els.page);
  // The highlights, the review and the ranking on the awards page tell how the night ended, so
  // they stand behind a gate until it has been watched to its end or the reader opens it.
  const onReveal = () => {
    revealed = true;
    renderPage();
    els.page.focus?.({ preventScroll: true }); // the button that was pressed is gone
  };
  // Unfolded, the highlights and the review tell how every lot ended, and the ranking on the
  // awards page how every seat did. The award cards tell it of the lot of the question only, and
  // only when a pledge on that lot was broken.
  const told = view === 'highlights' || view === 'review' || (view === 'awards' && rankingOf(model) !== null);
  if (revealed && told) spoil();
  else if (view === 'awards' && state.guess !== null && pledgeBrokenOn(model, state.guess.lot)) spoil(state.guess.lot);
  if (view === 'awards') {
    mountAwards(doc, els.page, model, { lens: state.lens, revealed, onReveal, tally: tallyOf(model, state) });
  } else if (view === 'highlights') {
    mountHighlights(doc, els.page, model, { lens: state.lens, revealed, ui: ui.highlights, onReveal });
  } else if (view === 'review') {
    mountReview(doc, els.page, model, { lens: state.lens, revealed, onReveal });
  }
  syncControls();
}

/**
 * Show a part. A part that is not on show does not run: the clock only asks for frames while
 * the lots or the recap are on show, and the play state of the lots is kept for the way back.
 * The recap always starts from its first segment. The recap of a night with nothing to play
 * falls back to the lots.
 */
function setView(next) {
  if (session === null) return;
  let target = next;
  if (target === 'recap' && session.recap.plan.segments.length === 0) target = 'lots';
  const fellBack = target !== next;
  if (target === view) {
    if (fellBack) history.replaceState(null, '', formatHash(session.model.night.id, state.lot));
    return;
  }
  frames.stop();
  view = target;
  const onPage = isPage(view);
  els.recapBar.hidden = view !== 'recap';
  els.lotStage.hidden = onPage;
  els.page.hidden = !onPage;
  if (view === 'lots') {
    refresh(null);
    if (fellBack) history.replaceState(null, '', formatHash(session.model.night.id, state.lot));
    if (isMoving(state)) frames.start();
  } else if (view === 'recap') {
    recapState = { lot: 1, t: 0, playing: !reduceMotion, speed: state.speed, lens: state.lens, halt: false, hold: null, guess: null };
    shownRecap = null;
    refreshRecap(true);
    if (isMoving(recapState)) frames.start();
  } else {
    session.lotList.update(null, session.visited);
    renderPage();
    els.page.focus?.({ preventScroll: true });
  }
}

/** Follow the address: a part, a lot, or a highlight. */
function followAddress() {
  const link = parseHash(window.location.hash);
  if (link === null || session === null) return;
  foldBar(true);
  if (PAGES.includes(link.view)) {
    setView(link.view);
    return;
  }
  if (link.view === 'lot' || link.view === 'moment') {
    setView('lots');
    dispatch({ type: 'hash', hash: window.location.hash });
    if (link.view === 'moment') showMoment();
  }
}

/**
 * Whoever follows the link of a highlight wants to see that moment: the panel comes onto the
 * screen, wherever the window stood in the list.
 */
function showMoment() {
  scrolledUp = false;
  // The bar may have just become higher, with the controls of the lot, and the panel is to come to
  // rest below it.
  measureBar();
  // A bar that stays at the top of the window covers that much of it; one that scrolls away, none.
  const sticks = els.bar && window.getComputedStyle?.(els.bar)?.position === 'sticky';
  session.stage.showNow({ jump: true, cover: sticks ? els.bar.offsetHeight : 0 });
}

/**
 * Where the link of a highlight lands, {lot, t, seat} on the clock of its lot (lib/highlights.js),
 * or null when it cannot be played.
 */
function momentOf(model, stage, id, lens) {
  const light = model.highlight(id);
  if (light === null || light.lot === null) return null;
  const lot = model.lot(light.lot);
  const script = stage.scriptOf(light.lot, lens);
  if (lot === null || script === null) return null;
  return { lot: light.lot, ...linkTarget(lot, script, light, { lens }) };
}

// --------------------------------------------------------------------------- starting

function start(model, { honourHash, localFile }) {
  frames.stop();
  const nightId = model.night.id;
  const stage = createStage(doc, els.lotStage, model, {
    reduceMotion,
    act: dispatch,
    isNarrow: () => oneColumn.matches,
    hasScrolledUp: () => scrolledUp,
  });
  clear(els.lotList);
  const lotList = mountLotList(doc, els.lotList, model);
  const plan = planRecap(model, stage.recapScriptOf);
  const ctx = {
    nightId,
    lotNos: model.lotNos,
    durationOf: stage.durationOf,
    scriptOf: stage.scriptOf,
    momentOf: (id, lens) => momentOf(model, stage, id, lens),
    reducedMotion: reduceMotion,
    guessLot: guessLotOf(model),
  };
  const recapCtx = { nightId, lotNos: [1], durationOf: () => plan.length };
  clear(els.views);
  clear(els.recapBar);
  clear(els.page);
  session = {
    model,
    stage,
    lotList,
    views: mountViews(doc, els.views, model, { recapAvailable: plan.segments.length > 0, onChoose: () => foldBar(true) }),
    ctx,
    visited: new Set(),
    recap: { plan, ctx: recapCtx, bar: mountRecapBar(doc, els.recapBar, model, plan) },
    ui: { highlights: { filter: null } },
  };

  const link = honourHash ? parseHash(window.location.hash) : null;
  const moment = link?.moment == null ? null : momentOf(model, stage, link.moment, true); // a night opens with the lens on
  const asked = { lot: moment?.lot ?? link?.lot ?? null, at: moment?.t ?? 0, moment: moment !== null, seat: moment?.seat ?? null };
  state = initialState(ctx, { ...asked, reducedMotion: reduceMotion });
  recapState = { lot: 1, t: 0, playing: false, speed: 1, lens: state.lens, halt: false, hold: null, guess: null };
  const opening = PAGES.includes(link?.view) && (link.view !== 'recap' || plan.segments.length > 0) ? link.view : 'lots';
  view = 'lots';
  revealed = false;
  scrolledUp = false;
  shownRecap = null;
  els.recapBar.hidden = true;
  els.lotStage.hidden = false;
  els.page.hidden = true;
  showNight(model);
  els.app.hidden = false;
  els.controls.hidden = false;
  els.more.hidden = false;
  foldBar(true);
  els.views.hidden = false;
  // The address is made canonical: the part that opens, the moment that was asked for, or the lot.
  let canonical = formatHash(nightId, state.lot);
  if (opening !== 'lots') canonical = formatPageHash(nightId, opening);
  else if (moment !== null) canonical = formatMomentHash(nightId, link.moment);
  const address = new URL(window.location.href);
  if (localFile && address.searchParams.has('replay')) {
    address.searchParams.delete('replay');
    address.hash = canonical;
    history.replaceState(null, '', address.href);
  } else {
    history.replaceState(null, '', canonical);
  }
  if (link !== null && link.night !== nightId) {
    showPanel('notice', [STR.linkNight(cleanLine(link.night, 40), nightId)]);
  } else {
    hidePanel();
  }
  refresh(null);
  if (moment !== null && opening === 'lots') showMoment();
  if (isMoving(state)) frames.start();
  if (opening !== 'lots') setView(opening);
}

async function loadReplay(readText, { honourHash, localFile = false }) {
  const request = ++latestLoad;
  showPanel('loading');
  try {
    const text = await readText();
    if (request === latestLoad) start(parseReplay(text), { honourHash, localFile });
  } catch (error) {
    if (request === latestLoad) fail(error);
  }
}

async function boot() {
  initControls();
  followBarHeight();
  els.file.addEventListener('change', () => {
    const file = els.file.files?.[0];
    if (file) {
      els.file.value = '';
      // The first replay can follow the deep link. Later files open at lot 1.
      loadReplay(() => readFileText(file), { honourHash: session === null, localFile: true });
    }
  });
  window.addEventListener('hashchange', followAddress);
  followHand();
  // Turning a phone changes what is folded, also while nothing plays.
  oneColumn.addEventListener?.('change', () => {
    if (session !== null && view === 'lots') refresh(state);
  });
  doc.addEventListener('keydown', (event) => {
    if (session === null || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (view !== 'lots' && view !== 'recap') return;
    if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
      event.preventDefault();
      dispatch({ type: 'toggle' });
    } else if (event.key === 'ArrowRight') {
      step(1);
    } else if (event.key === 'ArrowLeft') {
      step(-1);
    }
  });
  const param = replayParam(window.location.search);
  if (param === null) {
    showPanel('welcome');
    return;
  }
  await loadReplay(
    () => fetchReplayText(param, window.location.href, window.fetch.bind(window)),
    { honourHash: true },
  );
}

boot();
