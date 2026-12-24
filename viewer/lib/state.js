// Playback and navigation as a pure reducer.
//
// The page keeps one state object: which lot, how far into it, playing or not, the speed, the
// lens, whether to stop at the hammer (`halt`) and why it is stopped (`hold`). `reduce(state,
// action, ctx)` returns the next state and a list of effects for the caller to carry out
// (changing the address). Nothing here touches the page, so the rules of playback, deep links,
// back and forward are all tested without a browser.
//
// `playing` is what the viewer wants: pause was not pressed. `hold` sits on top of it: it is
// null, or the reason why the clock stands still for now: 'hammer', the hammer has just fallen
// and the page waits to be told to go on, or 'guess', the audience is asked how the lot will end
// before the bids are shown. isMoving(state) says whether the clock runs. A hold is made by a
// tick that reaches one of the hold points of the lot (holdsOf); seeking, jumping and going to
// another lot drop it.
//
// After the hammer there can be a stretch of the lot in which nothing new shows (quietAt and
// resumeAt of the script). Playing does not sit through it, whether the page stopped at the
// hammer or not, and going on from the stop takes up after it. The time can be dragged into it;
// the next tick goes over it.
//
// `guess` is null when the night asks nothing, else {lot, status, seat, band}: the one lot of the
// question (lib/guess.js), whether it is 'open', 'answered' or 'skipped', and what was picked.
// While the question is open and that lot is on show (isAsking), the lens is shut whatever the
// viewer's own choice says (lensShown), and the time cannot pass the start of the bids, so that
// neither a drag of the bar nor a pause on the lot shows how it ends. The answer is not kept
// anywhere but in this state.
//
// The other lots ask too, in passing: their script has a beat before the bids (script.askAt) in
// which the audience may pick who will win, and which goes by when nothing is picked. `bets` is
// what was picked, {lot: seat}. `shown` is how far the result of a lot has been shown to the
// viewer, {lot: 'bids' | 'hammer'}: the time reached bidStart, or hammerAt, or the result was
// given away elsewhere. It only goes forward, and a lot in it is not asked about again. `mind`
// is the seat whose private writings the panel shows once the hammer has fallen, null for the
// page's own choice; another lot brings null back. None of the three is kept anywhere but here,
// and without scriptOf none of them means anything.
//
// ctx: {nightId, lotNos, durationOf(lot, lens), momentOf(id, lens), scriptOf(lot, lens), reducedMotion, guessLot}
//   lotNos     the lots that were played, ascending
//   momentOf   optional: {lot, t, seat} where the link of the highlight with that id lands, or
//              null; seat (or nothing) is the seat that the link is about, whose private writings
//              the panel puts up first once the hammer has fallen. A highlight is a moment of a
//              lot, and the address #/n/<night>/moment/<id> goes to it. A click on a highlight is
//              a link, so it reaches the reducer as a change of address ('hash'). Going to a
//              moment plays from there, unless reducedMotion is set
//   scriptOf   optional: the script of a lot (lib/script.js) with that lens, or null. Without it
//              there are no holds, the lens does not move the time, and 'line', 'bet', 'mind' and
//              'spoil' of a lot do nothing; the three-minute version is played this way
//   guessLot   optional: the lot of the question, or null

import { formatHash, parseHash } from './route.js';
import { clamp } from './safe.js';
import { sameMoment } from './script.js';

export const SPEEDS = Object.freeze([0.5, 1, 2, 4]);
const MAX_STEP = 0.25; // seconds of playback per frame at most, so a sleeping tab does not skip

/** True while the clock runs: the viewer wants it and nothing holds it. */
export const isMoving = (state) => state.playing && state.hold === null;

/** True while the question is open and the lot on show is the one it is about. */
export const isAsking = (state) => state.guess?.status === 'open' && state.lot === state.guess.lot;

/** Whether the hole cards are shown: the viewer's lens, shut while the question is being asked. */
export const lensShown = (state) => state.lens && !isAsking(state);

/**
 * First state. A paused start (reduced motion) shows the lot fully revealed, a playing start
 * begins the lot from its first beat, or from `at` seconds when a moment is asked for. `moment`
 * says that the page was opened by the link of a highlight, and `seat` is the seat that link is
 * about: whoever follows it wants to see that moment, so nothing is asked about its lot. The lot
 * of an open question shows the question, not the end of the lot.
 */
export function initialState(ctx, { lot = null, at = 0, reducedMotion = false, lens = true, moment = false, seat = null } = {}) {
  const first = ctx.lotNos.includes(lot) ? lot : ctx.lotNos[0];
  const playing = !reducedMotion;
  const guess =
    ctx.scriptOf && ctx.lotNos.includes(ctx.guessLot) ? { lot: ctx.guessLot, status: 'open', seat: null, band: null } : null;
  const state = { lot: first, t: 0, playing, speed: 1, lens, halt: true, hold: null, guess, bets: {}, shown: {}, mind: null };
  if (moment) {
    if (guess !== null && first === guess.lot) state.guess = skipped(guess);
    if (ctx.scriptOf) Object.assign(state, { shown: { [first]: 'bids' }, mind: seat });
  }
  const length = ctx.durationOf(first, lensShown(state));
  state.t = playing ? clamp(Number.isFinite(at) ? at : 0, 0, length) : length;
  return settle(capped(state, ctx), ctx);
}

/** Go to a lot at a time. Paused, a lot is shown complete, so a shared link shows everything. */
function enter(state, lot, ctx, at = 0) {
  const next = { ...state, lot, hold: null, mind: null };
  const length = ctx.durationOf(lot, lensShown(next));
  next.t = state.playing ? clamp(at, 0, length) : length;
  return capped(next, ctx);
}

/** The state, held at the question when the time would reach the bids while it is open. */
function capped(state, ctx) {
  if (!isAsking(state)) return state;
  const script = scriptOn(state, ctx);
  if (script === null || state.t < script.bidStart) return state;
  return { ...state, t: script.bidStart, hold: 'guess' };
}

const skipped = (guess) => ({ ...guess, status: 'skipped', seat: null, band: null });

/**
 * `next`, at the place where `state` stands. The two can show the lot with different lenses, and
 * the lens changes how long the lines are to read; a clock held at the hammer or at the question
 * stays on it.
 */
function carry(state, next, ctx) {
  if (lensShown(next) === lensShown(state)) return next;
  const from = scriptOn(state, ctx);
  const to = scriptOn(next, ctx);
  if (from === null || to === null) return next;
  if (state.hold === 'hammer' && to.stopAt !== null) return { ...next, t: to.stopAt };
  return { ...next, t: state.hold === 'guess' ? to.bidStart : sameMoment(from, to, state.t) };
}

/** The open question, closed: with what was picked, or as skipped. The lens comes back. */
function closeQuestion(state, ctx, skip) {
  const { guess } = state;
  const given = !skip && (guess.seat !== null || guess.band !== null);
  return carry(state, { ...state, guess: given ? { ...guess, status: 'answered' } : skipped(guess) }, ctx);
}

function hashFor(ctx, lot) {
  return formatHash(ctx.nightId, lot);
}

/** The lot, time and seat of a highlight, or null when the page does not know it. */
function momentTarget(ctx, id, lens) {
  const target = ctx.momentOf?.(id, lens) ?? null;
  if (target === null || !ctx.lotNos.includes(target.lot)) return null;
  return { lot: target.lot, at: Number.isFinite(target.t) ? target.t : 0, seat: target.seat ?? null };
}

function step(ctx, lot, direction) {
  const at = ctx.lotNos.indexOf(lot);
  return ctx.lotNos[at + direction] ?? null;
}

/** The script of the lot on show as it is shown now, or null when the page has none. */
function scriptOn(state, ctx) {
  return ctx.scriptOf?.(state.lot, lensShown(state)) ?? null;
}

/** `t`, or the end of the stretch of the script with nothing new when `t` is inside it. */
function pastQuiet(script, t) {
  const from = script?.quietAt ?? null;
  return from !== null && t > from && t < script.resumeAt ? script.resumeAt : t;
}

/** The moments of the lot on show at which playback holds, in order: [{at, hold}]. */
function holdsOf(state, ctx) {
  const script = scriptOn(state, ctx);
  if (script === null) return [];
  const holds = [];
  if (isAsking(state)) holds.push({ at: script.bidStart, hold: 'guess' }); // whatever `halt` says
  if (state.halt && script.stopAt !== null) holds.push({ at: script.stopAt, hold: 'hammer' });
  return holds.sort((a, b) => a.at - b.at);
}

/**
 * What follows from every move. The time of a lot that was already shown does not stay in the
 * asking: it goes on to the bids. And what the time has reached is noted as shown.
 */
function settle(state, ctx) {
  // While the question is asked the time stands short of the bids.
  if (isAsking(state)) return state;
  const script = scriptOn(state, ctx);
  if (script === null) return state;
  const seen = state.shown[state.lot];
  const asked = script.askAt !== null && state.t >= script.askAt && state.t < script.bidStart;
  const t = seen !== undefined && asked ? script.bidStart : state.t;
  let reached = seen;
  if (script.hammerAt !== null && t >= script.hammerAt) reached = 'hammer';
  else if (seen === undefined && t >= script.bidStart) reached = 'bids';
  if (t === state.t && reached === seen) return state;
  return { ...state, t, shown: reached === seen ? state.shown : { ...state.shown, [state.lot]: reached } };
}

/** Apply one action. Returns {state, effects}; effects are {kind: 'push'|'replace', hash}. */
export function reduce(state, action, ctx) {
  const { state: next, effects } = transition(state, action, ctx);
  // An action that changed nothing leaves the very same object: the page looks for that.
  return { state: next === state ? state : settle(next, ctx), effects };
}

/** What an action does, before what follows from it (settle). */
function transition(state, action, ctx) {
  const none = (next) => ({ state: next, effects: [] });
  switch (action.type) {
    case 'goto': {
      if (!ctx.lotNos.includes(action.lot) || action.lot === state.lot) return none(state);
      return {
        state: enter(state, action.lot, ctx),
        effects: [{ kind: 'push', hash: hashFor(ctx, action.lot) }],
      };
    }
    case 'next':
    case 'prev': {
      const lot = step(ctx, state.lot, action.type === 'next' ? 1 : -1);
      return lot === null ? none(state) : transition(state, { type: 'goto', lot }, ctx);
    }
    case 'hash': {
      // The address changed on its own (back, forward, a pasted link): follow it, change nothing.
      const parsed = parseHash(action.hash);
      if (parsed === null) return none(state);
      if (parsed.moment !== null) {
        // A moment is for watching: it plays from there, unless motion is reduced.
        const target = momentTarget(ctx, parsed.moment, state.lens);
        if (target === null) return none(state);
        const next = { ...state, playing: !ctx.reducedMotion };
        // Whoever follows the link wants to see that moment: nothing is asked about its lot.
        if (state.guess?.status === 'open' && target.lot === state.guess.lot) next.guess = skipped(state.guess);
        if (ctx.scriptOf && state.shown[target.lot] === undefined) next.shown = { ...state.shown, [target.lot]: 'bids' };
        const there = enter(next, target.lot, ctx, target.at);
        return none(ctx.scriptOf ? { ...there, mind: target.seat } : there);
      }
      if (parsed.lot === null) return none(state);
      if (!ctx.lotNos.includes(parsed.lot) || parsed.lot === state.lot) return none(state);
      return none(enter(state, parsed.lot, ctx));
    }
    case 'play': {
      // Held at the question, play answers it with what has been picked, and plays.
      if (state.hold === 'guess') return none({ ...closeQuestion(state, ctx, false), playing: true, hold: null });
      if (state.hold !== null) {
        // Held at the hammer: go on at the next new thing.
        const script = scriptOn(state, ctx);
        const t = state.hold === 'hammer' && script !== null ? Math.max(state.t, script.resumeAt) : state.t;
        return none({ ...state, t, playing: true, hold: null });
      }
      if (state.playing) return none(state);
      const length = ctx.durationOf(state.lot, lensShown(state));
      if (state.t < length) return none({ ...state, playing: true });
      const following = step(ctx, state.lot, 1);
      if (following === null) return none({ ...state, playing: true, t: 0 });
      return {
        state: { ...state, playing: true, lot: following, t: 0, mind: null },
        effects: [{ kind: 'push', hash: hashFor(ctx, following) }],
      };
    }
    case 'pause':
      // A held clock does not run, so there is nothing to pause.
      return none(isMoving(state) ? { ...state, playing: false } : state);
    case 'toggle':
      return transition(state, { type: isMoving(state) ? 'pause' : 'play' }, ctx);
    case 'speed':
      return none(SPEEDS.includes(action.value) ? { ...state, speed: action.value } : state);
    case 'lens': {
      const lens = Boolean(action.value);
      // While the question is being asked the lens stays shut, and nothing else moves.
      return none(lens === state.lens ? state : carry(state, { ...state, lens }, ctx));
    }
    case 'pick': {
      // A choice on the question card. The same one again takes it back.
      const { what, value } = action;
      const known = (what === 'seat' && value >= 1 && value <= 8) || (what === 'band' && value >= 0 && value <= 4);
      if (state.hold !== 'guess' || !known || !Number.isInteger(value)) return none(state);
      return none({ ...state, guess: { ...state.guess, [what]: state.guess[what] === value ? null : value } });
    }
    case 'answer': {
      if (!isAsking(state)) return none(state);
      const next = closeQuestion(state, ctx, Boolean(action.skip));
      // Not held yet, the talk goes on as it was.
      if (state.hold !== 'guess') return none(next);
      // With reduced motion nothing plays by itself: the whole lot is shown.
      if (ctx.reducedMotion) return none({ ...next, playing: false, hold: null, t: ctx.durationOf(next.lot, lensShown(next)) });
      return none({ ...next, playing: true, hold: null });
    }
    case 'bet': {
      // A pick before the bids, while the lot is asking and has not been shown yet. Playing, it
      // is taken at once and the bids open; paused, it can be changed or taken back.
      const { seat } = action;
      const script = scriptOn(state, ctx);
      const open =
        script !== null && script.askAt !== null && state.t >= script.askAt && state.t < script.bidStart && state.shown[state.lot] === undefined;
      if (!open || !Number.isInteger(seat) || seat < 1 || seat > 8) return none(state);
      const bets = { ...state.bets, [state.lot]: seat };
      if (isMoving(state)) return none({ ...state, bets, t: script.bidStart });
      if (state.bets[state.lot] === seat) delete bets[state.lot];
      return none({ ...state, bets });
    }
    case 'mind': {
      const { seat } = action;
      if (!ctx.scriptOf || !Number.isInteger(seat) || seat < 1 || seat > 8) return none(state);
      return none({ ...state, mind: seat });
    }
    case 'spoil': {
      // How the lot (or, without one, every lot) ends has been shown elsewhere. There is nothing
      // left to ask about it.
      if (!ctx.scriptOf) return none(state);
      const lots = action.lot === undefined ? ctx.lotNos : ctx.lotNos.filter((lot) => lot === action.lot);
      const unseen = lots.filter((lot) => state.shown[lot] === undefined);
      let next = state;
      if (unseen.length > 0) next = { ...state, shown: { ...state.shown, ...Object.fromEntries(unseen.map((lot) => [lot, 'bids'])) } };
      if (next.guess?.status === 'open' && lots.includes(next.guess.lot)) {
        next = closeQuestion(next, ctx, true);
        if (next.hold === 'guess') next = { ...next, hold: null };
      }
      return none(next);
    }
    case 'halt': {
      const halt = Boolean(action.value);
      if (halt === state.halt) return none(state);
      const next = { ...state, halt };
      // Switching the stop off while stopped at the hammer goes on, as play would.
      return !halt && next.hold === 'hammer' ? transition(next, { type: 'play' }, ctx) : none(next);
    }
    case 'line': {
      // On to the next line of the talk, then to the asking when the lot has one, then the bids.
      const script = scriptOn(state, ctx);
      if (script === null || state.t >= script.bidStart) return none(state);
      const beat = script.beats.find((b) => b.kind === 'talk' && b.start > state.t);
      const ask = script.askAt !== null && script.askAt > state.t ? script.askAt : null;
      return none(capped({ ...state, t: beat?.start ?? ask ?? script.bidStart }, ctx));
    }
    case 'seek': {
      const length = ctx.durationOf(state.lot, lensShown(state));
      // Dragging past the hammer is no stop: playing on from before it will stop there again.
      return none(capped({ ...state, t: clamp(Number.isFinite(action.t) ? action.t : 0, 0, length), hold: null }, ctx));
    }
    case 'tick': {
      if (!isMoving(state) || !(action.dt > 0)) return none(state);
      const next = state.t + Math.min(action.dt, MAX_STEP) * state.speed;
      // A hold point on the way stops the clock on it, however long the step is.
      const held = holdsOf(state, ctx).find((x) => x.at > state.t && x.at <= next);
      if (held !== undefined) return none({ ...state, t: held.at, hold: held.hold });
      const t = pastQuiet(scriptOn(state, ctx), next);
      const length = ctx.durationOf(state.lot, lensShown(state));
      if (t < length) return none({ ...state, t });
      const following = step(ctx, state.lot, 1);
      if (following === null) return none({ ...state, t: length, playing: false });
      // Moving on by itself must not fill the history with one entry per lot.
      return {
        state: { ...state, lot: following, t: 0, mind: null },
        effects: [{ kind: 'replace', hash: hashFor(ctx, following) }],
      };
    }
    default:
      return none(state);
  }
}
