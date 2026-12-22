// The panel under the lot card that says what is going on now: who is speaking and what they
// say (with what was thought, when the hole-card lens is on), then how the bidding goes, then
// the verdict. When the page stops at the hammer, the button to go on is here. On the lot of the
// question (lib/guess.js) the panel also asks it, when the page stops before the bids, and says
// after the hammer whether the guess was right.
//
// The DOM is built once per lot. update() runs every frame and only changes classes, attributes
// and text. All the lines are there from the start, stacked on one another, so that the longest
// one sets the height and the page does not jump from line to line. Until the hammer has fallen
// the panel holds no text that says how the lot ends.

import { clear, h, setAttr, setText, toggle } from '../lib/dom.js';
import { bandsOf, judgeGuess } from '../lib/guess.js';
import { linesOf } from '../lib/lines.js';
import { STR } from '../lib/strings.js';
import { bandLabel, mountGuess } from './guess.js';
import { renderVerdict } from './verdict.js';

/**
 * Mount the panel of a lot under `parent`.
 * ctx: {model, lens, recap, asks, act, ui}. `recap` is the three-minute version: it has no
 * buttons, no host and no monologue, as it never stops and keeps to what was said. `asks` says
 * that this is the lot of the question. `act(action)` sends an action of lib/state.js to the
 * page and may be missing. `ui` outlives the lot and remembers the lot whose stop was explained.
 * Returns {root, update, destroy}.
 */
export function mountNow(doc, parent, lot, ctx) {
  const { model, lens, recap = false, asks = false, act, ui = {} } = ctx;
  const lines = linesOf(model, lot, { lens: lens && !recap });
  const quoted = (seat) => `「${model.codename(seat)}」`;

  // ----- the talk
  const no = h(doc, 'span', { class: 'seat-no' });
  const name = h(doc, 'strong', { class: 'now-name' });
  const who = h(doc, 'span', { class: 'now-who' }, no, name);
  const count = h(doc, 'span', { class: 'now-count' });
  const next = recap ? null : h(doc, 'button', { type: 'button', class: 'btn now-next' });
  next?.addEventListener('click', () => act?.({ type: 'line' }));
  const items = lines.map((line) => {
    const mono = line.thought === null ? null : h(doc, 'p', { class: 'thought mono now-mono is-held' }, '\u{1F4AD} ', line.thought);
    const read = line.guess === null ? null : h(doc, 'p', { class: 'thought guess now-mono is-held' }, '\u{1F52E} ', line.guess);
    const el = h(
      doc,
      'li',
      { class: 'now-item' },
      h(doc, 'p', { class: line.silent ? 'now-line is-silent' : 'now-line' }, line.text),
      line.pledge === null ? null : h(doc, 'p', { class: 'pledge' }, line.pledge),
      mono,
      read,
    );
    return { el, mono, read };
  });
  // On the lot card the speaker, the button and the line keep their places unseen, so that
  // nothing moves when the first line comes, and this sentence stands where the speaker will be.
  const soon = lines.length > 0 ? h(doc, 'p', { class: 'now-soon is-pending' }, STR.now.soon) : null;
  const talk = h(
    doc,
    'div',
    { class: 'now-part now-talk' },
    h(doc, 'div', { class: 'now-head' }, who, count, next, soon),
    h(doc, 'ol', { class: 'now-lines' }, items.map((item) => item.el)),
  );

  // ----- the bidding
  const doing = h(doc, 'p', { class: 'now-doing' });
  const mine = asks ? h(doc, 'p', { class: 'now-mine is-pending' }) : null;
  const bid = h(doc, 'div', { class: 'now-part now-bid' }, doing, mine);

  // ----- the hammer
  const verdictBox = h(doc, 'div', { class: 'now-verdict' });
  // Filled when the hammer has fallen: before, not even the classes of its lines may show.
  const result = asks ? h(doc, 'ul', { class: 'now-result is-pending' }) : null;
  let actions = null;
  let note = null;
  if (!recap) {
    const go = h(doc, 'button', { type: 'button', class: 'btn btn-primary now-go' }, lot.format === 'blind_box' ? STR.now.goBox : STR.now.go);
    go.addEventListener('click', () => act?.({ type: 'play' }));
    note = h(doc, 'p', { class: 'now-note is-pending' }, STR.now.note);
    actions = h(doc, 'div', { class: 'now-actions is-pending' }, go, note);
  }
  // The line of the host is filled in when its time comes: it was written after the night and
  // says how things went.
  const hostLine = !recap && lens && lot.host ? h(doc, 'p', { class: 'host-line' }) : null;
  const host =
    hostLine === null
      ? null
      : h(doc, 'div', { class: 'now-host is-pending' }, h(doc, 'h3', { class: 'section-title' }, STR.stage.host), hostLine);
  const hammer = h(doc, 'div', { class: 'now-part now-hammer' }, verdictBox, result, actions, host);

  // An all-pay verdict lists what everyone pays and is two lines taller, so its panel asks for
  // more room from the start of the bidding.
  const kind = lot.format === 'all_pay' ? 'now is-long' : 'now';
  const root = h(doc, 'section', { class: kind, 'aria-label': STR.now.label, 'data-phase': 'card' }, talk, bid, hammer);
  const ask = asks ? mountGuess(doc, root, lot, { model, act }) : null;
  parent.appendChild(root);
  let verdictKey = 0;
  let resultKey = '';

  /** Name the speaker of line `index` in the head of the talk. */
  function head(index, open) {
    const line = lines[index];
    setAttr(who, 'class', `now-who seat-c${line.seat}`);
    setText(no, line.seat);
    setText(name, line.name);
    setText(count, STR.now.count(index + 1, lines.length));
    // What the button of the last line leads to: the question while it is open, else the bids.
    const last = open ? STR.guess.toGuess : STR.now.toBids;
    if (next !== null) setText(next, `${index + 1 < lines.length ? STR.now.next : last} ›`);
  }

  const priceOf = (band) => bandLabel(bandsOf(lot.item.tier)[band]);

  /** The guess in the two places where it shows: with the bidding and under the verdict. */
  function showGuess(guess, frame) {
    const given = guess?.status === 'answered' && guess.lot === lot.lot ? guess : null;
    const parts = [];
    if (given !== null && given.seat !== null) parts.push(STR.guess.mineSeat(given.seat, quoted(given.seat)));
    if (given !== null && given.band !== null) parts.push(STR.guess.minePrice(priceOf(given.band)));
    // The style sheet keeps room for the lines of the result, so that the hammer moves nothing.
    setAttr(root, 'data-guessed', parts.length || null);
    toggle(mine, 'is-pending', parts.length === 0);
    setText(mine, parts.length === 0 ? '' : STR.guess.mine(parts));

    const shown = parts.length > 0 && frame.verdict !== null;
    const key = shown ? `${given.seat}/${given.band}` : '';
    toggle(result, 'is-pending', !shown);
    if (key === resultKey) return;
    resultKey = key;
    clear(result);
    if (!shown) return;
    const judged = judgeGuess(lot, given);
    const rows = [
      judged.seat === null ? null : [judged.seat.hit, STR.guess.seatResult(given.seat, quoted(given.seat))],
      judged.band === null ? null : [judged.band.hit, STR.guess.priceResult(priceOf(given.band))],
    ];
    for (const [hit, words] of rows.filter(Boolean)) {
      const mark = h(doc, 'strong', {}, hit ? STR.guess.hit : STR.guess.miss);
      result.appendChild(h(doc, 'li', { class: hit ? 'is-hit' : 'is-miss' }, mark, ' ', h(doc, 'span', {}, words)));
    }
  }

  /**
   * Put the panel into the state of the script (stateAt). `frame` is the picture of the bid
   * animation, `caption` the sentence its view wrote, `hold` why playback stands still, `guess`
   * the guess of lib/state.js.
   */
  function update(state, { frame, caption = '', hold = null, guess = null }) {
    const speaking = state.talks.findIndex((x) => x.speaking);
    let phase = 'card';
    if (hold === 'guess' && ask !== null) phase = 'ask';
    else if (frame.verdict !== null) phase = 'hammer';
    else if (state.bidT !== null) phase = 'bid';
    else if (speaking >= 0) phase = 'talk';
    setAttr(root, 'data-phase', phase);
    setAttr(root, 'data-hold', hold);

    // On the lot card the first line is already there, unseen. A lot with no talk shows the
    // bidding from the start.
    const talking = lines.length > 0 && (phase === 'card' || phase === 'talk');
    toggle(talk, 'is-pending', !talking);
    toggle(bid, 'is-pending', !(phase === 'bid' || (phase === 'card' && lines.length === 0)));
    toggle(hammer, 'is-pending', phase !== 'hammer');
    if (ask !== null) {
      toggle(ask.root, 'is-pending', phase !== 'ask');
      ask.update(guess);
      showGuess(guess, frame);
    }
    if (talking) head(Math.max(0, speaking), ask !== null && guess?.status === 'open');
    if (soon !== null) toggle(soon, 'is-pending', phase !== 'card');
    items.forEach((item, i) => {
      toggle(item.el, 'is-current', i === speaking);
      if (item.mono !== null) toggle(item.mono, 'is-held', !state.talks[i].thought);
      if (item.read !== null) toggle(item.read, 'is-held', !state.talks[i].thought);
    });

    // The Dutch clock names the buyer, or that there is none, a moment before the hammer falls.
    // The panel keeps the sentence of the falling price until then.
    const early = frame.verdict === null && frame.rested === true;
    setText(doing, (early ? STR.dutch.fall(frame.lit, frame.price) : caption) || STR.now.bidding);

    const key = (frame.verdict === null ? 0 : 1) + (frame.reveal ? 2 : 0);
    if (key !== verdictKey) {
      verdictKey = key;
      renderVerdict(doc, verdictBox, frame.verdict, frame.reveal ?? null, model);
    }
    if (actions !== null) {
      toggle(actions, 'is-pending', hold !== 'hammer');
      // The first lot that stops in this replay explains the stop.
      if (hold === 'hammer') ui.noteLot ??= lot.lot;
      toggle(note, 'is-pending', ui.noteLot !== lot.lot);
    }
    if (host !== null) {
      toggle(host, 'is-pending', !state.hostShown);
      setText(hostLine, state.hostShown ? lot.host : '');
    }
  }

  return { root, update, destroy: () => root.remove() };
}
