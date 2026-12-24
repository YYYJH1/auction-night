// The panel under the lot card that says what is going on now: who is speaking and what they
// say, then who might take the lot (ui/bet.js, or the card of the question, ui/guess.js), then
// the bids as they are shown, each next to what that seat had said, and after the hammer the
// result, then what one seat had planned for the lot and what it wrote in private for it
// (ui/mind.js). When the envelopes of several bids of nothing open together, the panel names
// those seats instead. While the bids of an English lot are shown, a line over the words gives the
// price that its bar has got to, as a phone has the bar below the screen. The button that takes
// the page on stays in the same place at the top right, so a viewer can click through without
// moving. It is there on the lot card too, which can take a while to read. The word on a line of
// a pledge made on the lot has a note (ui/note.js).
// Under the words of a seat, the pledges it made on earlier lots about this one stand as plain
// lines, except in the three-minute version.
//
// The DOM is built once per lot. update() runs every frame and only changes classes, attributes
// and text. All the lines are there from the start, stacked on one another, so that the longest
// one sets the height and the page does not jump from line to line. Until the hammer has fallen
// the panel holds no text that says how the lot ends, and none that was written in private; nor,
// before the bids start, does its sentence tell who stays out of them (anim/english.js).

import { bidNotes } from '../anim/envelopes.js';
import { clear, h, setAttr, setText, toggle } from '../lib/dom.js';
import { bandsOf, judgeGuess, tallyOf } from '../lib/guess.js';
import { cardsLine, lensFor } from '../lib/lens.js';
import { brokenPledge, linesOf, termsIn } from '../lib/lines.js';
import { missionNews } from '../lib/missions.js';
import { pledgeNote } from '../lib/notes.js';
import { winnerGain } from '../lib/standings.js';
import { STR } from '../lib/strings.js';
import { mountBet } from './bet.js';
import { bandLabel, mountGuess } from './guess.js';
import { mountMind } from './mind.js';
import { pledgeLine } from './pledge.js';
import { renderVerdict } from './verdict.js';

/**
 * Mount the panel of a lot under `parent`.
 * ctx: {model, lens, recap, asks, act, ui, notes, reduceMotion}. `recap` is the three-minute
 * version: it has no buttons that take the page on, no host and nothing written in private, as it
 * never stops and keeps to what was said. `asks` says that this is the lot of the question.
 * `act(action)` sends an action of lib/state.js to the page and may be missing. `ui` outlives the
 * lot and remembers the lot whose stop was explained. `notes` are the notes of the lot
 * (ui/note.js). With `reduceMotion` the price of an English lot jumps from stop to stop, as the
 * bar below the panel does.
 * Returns {root, update, destroy}.
 */
export function mountNow(doc, parent, lot, ctx) {
  const { model, lens, recap = false, asks = false, act, ui = {}, notes, reduceMotion = false } = ctx;
  const lines = linesOf(model, lot);
  const quoted = (seat) => `「${model.codename(seat)}」`;
  const button = (className, action, label) => {
    const el = h(doc, 'button', { type: 'button', class: className }, label);
    el.addEventListener('click', () => act?.(action));
    return el;
  };

  // ----- the head: what is going on, and the buttons that take the page on
  const lead = h(doc, 'p', { class: 'now-lead' });
  const no = h(doc, 'span', { class: 'seat-no' });
  const name = h(doc, 'strong', { class: 'now-name' });
  const who = h(doc, 'span', { class: 'now-who' }, no, name);
  const num = h(doc, 'strong', { class: 'now-num' });
  const all = h(doc, 'span', { class: 'now-all' });
  const cards = h(doc, 'span', { class: 'now-cards' });
  const count = h(doc, 'span', { class: 'now-count' });
  const next = recap ? null : button('btn now-next', { type: 'line' }, '');
  const go = recap ? null : button('btn btn-primary now-go', { type: 'play' }, `${lot.format === 'blind_box' ? STR.now.goBox : STR.now.go} ›`);
  const side = h(doc, 'span', { class: 'now-side' }, count, next, go);
  const head = h(doc, 'div', { class: 'now-head' }, lead, who, num, all, cards, side);

  // ----- what was said: in the talk, and again beside the bid of the seat
  // The first pledge of the lot explains what a pledge is, where pledges come up; the others
  // only when asked.
  const leadPledge = lot.talk.findIndex((line) => line.pledge !== null);
  const items = lines.map((line, index) => {
    let pledge = null;
    let note = null;
    if (line.pledge !== null) {
      const word = notes.add({
        id: `note-line-${index}`,
        word: 'pledge',
        label: STR.stage.pledgeWord,
        text: pledgeNote(lot.talk[index].pledge, lot.lot),
        lead: index === leadPledge,
      });
      pledge = pledgeLine(doc, line.pledge, word.button);
      note = word.note;
    }
    // What the seat pledged on earlier lots about this one. Like the line, it takes its place from
    // the start, so that the panel does not grow.
    const earlier = recap ? [] : line.earlier.map(({ text, violated }) => ({ ...pledgeLine(doc, text), violated }));
    const el = h(
      doc,
      'li',
      { class: 'now-item' },
      h(doc, 'span', { class: 'now-was' }, STR.now.was),
      h(doc, 'p', { class: line.silent ? 'now-line is-silent' : 'now-line' }, line.text),
      pledge?.el,
      note,
      earlier.map((past) => past.el),
    );
    return { el, seat: line.seat, pledge, broken: brokenPledge(model, lot, line.seat), earlier };
  });
  // The seats whose envelopes of nothing open together stand in the cell of the lines, which keeps
  // its height. Filled when they open: until then the page does not say how many there are.
  const zeros = h(doc, 'li', { class: 'now-zeros is-pending' });
  const list = h(doc, 'ol', { class: 'now-lines' }, items.map((item) => item.el), zeros);
  const mine = h(doc, 'p', { class: 'now-mine is-pending' });
  // The price of an English lot: the word for where the bar is, and the figure.
  const english = lot.format === 'english';
  const priceWord = english ? h(doc, 'span') : null;
  const priceNum = english ? h(doc, 'strong') : null;
  const price = english ? h(doc, 'p', { class: 'now-price is-pending' }, priceWord, ' ', priceNum) : null;

  const classes = `${recap ? 'now' : 'now has-bet'}${english ? ' has-price' : ''}`;
  const root = h(doc, 'section', { class: classes, 'aria-label': STR.now.label, 'data-phase': 'card' }, head, price, list, mine);
  // The three-minute version asks nothing.
  const bet = recap ? null : mountBet(doc, root, lot, { model, lens, act });
  const ask = asks ? mountGuess(doc, root, lot, { model, act }) : null;

  // ----- the hammer
  const verdictBox = h(doc, 'div', { class: 'now-verdict' });
  // What the lens adds to the verdict: what the lot did to its winner, and the missions it settled.
  const facts = h(doc, 'div', { class: 'now-facts is-pending' });
  // Filled when the hammer has fallen: before, not even the classes of its lines may show.
  const result = h(doc, 'ul', { class: 'now-result is-pending' });
  // The switch that the note names stands elsewhere on a phone: the style sheet shows one of the two.
  const note = recap
    ? null
    : h(doc, 'p', { class: 'now-note is-pending' }, h(doc, 'span', { class: 'wide-only' }, STR.now.note), h(doc, 'span', { class: 'phone-only' }, STR.now.notePhone));
  const hammer = h(doc, 'div', { class: 'now-hammer is-pending' }, h(doc, 'div', { class: 'now-outcome' }, verdictBox, facts, result, note));
  const mind = recap || !lens ? null : mountMind(doc, hammer, lot, { model, act, notes });
  if (mind !== null) toggle(hammer, 'is-split', true);
  // The line of the host is filled in when its time comes: it was written after the night and
  // says how things went.
  const hostLine = !recap && lens && lot.host ? h(doc, 'p', { class: 'host-line' }) : null;
  const terms = hostLine === null ? [] : termsIn(lot.host);
  const hostNote = terms.length === 0 ? null : h(doc, 'p', { class: 'host-note' });
  const host =
    hostLine === null
      ? null
      : h(doc, 'div', { class: 'now-host is-pending' }, h(doc, 'h3', { class: 'section-title' }, STR.stage.host), hostLine, hostNote);
  if (host !== null) hammer.appendChild(host);
  root.appendChild(hammer);
  parent.appendChild(root);

  let verdictKey = 0;
  let resultKey = '';
  let zerosKey = '';
  const cardsOf = new Map(); // by seat, built when a seat is first shown

  /** What the lens says about a seat for this lot, in the head; '' with the lens off. */
  function cardText(seat) {
    if (!lens) return '';
    if (!cardsOf.has(seat)) cardsOf.set(seat, cardsLine(lensFor(model, seat, lot.lot)));
    return cardsOf.get(seat);
  }

  /** The bid of a turn in words, and whether the words are a note rather than a number. */
  function amountOf(turn) {
    if (turn.kind === 'exit') return { text: STR.now.exit(turn.amount), isNote: false };
    const { abstained, muted, clamped } = bidNotes(turn, lens);
    if (abstained) return { text: STR.now.why(muted ? STR.bids.muted : STR.bids.abstain, STR.bids.reasons[turn.reason] ?? ''), isNote: true };
    if (clamped) return { text: STR.bids.clamped(turn.raw_value, turn.amount), isNote: true };
    return { text: STR.now.bid(turn.amount), isNote: false };
  }

  const priceOf = (band) => bandLabel(bandsOf(lot.item.tier)[band]);

  /** What the viewer picked for this lot: {seat, band}, each null when it was not picked. */
  function pickOf(guess, bets) {
    if (!asks) return { seat: bets[lot.lot] ?? null, band: null };
    const given = guess?.status === 'answered' && guess.lot === lot.lot ? guess : null;
    return { seat: given?.seat ?? null, band: given?.band ?? null };
  }

  /** What was picked, in words, or ''. */
  function mineText({ seat, band }) {
    const parts = [];
    if (seat !== null) parts.push(STR.guess.mineSeat(seat, quoted(seat)));
    if (band !== null) parts.push(STR.guess.minePrice(priceOf(band)));
    return parts.length === 0 ? '' : STR.guess.mine(parts);
  }

  /** How the pick fared, under the verdict, and how the night has gone. */
  function showResult(verdict, pick, record) {
    const has = verdict !== null && (pick.seat !== null || pick.band !== null);
    const tally = has ? tallyOf(model, record) : null;
    const key = has ? `${pick.seat}/${pick.band}/${tally.hits}/${tally.total}` : '';
    toggle(result, 'is-pending', !has);
    if (key === resultKey) return;
    resultKey = key;
    clear(result);
    if (!has) return;
    const add = (className, ...children) => result.appendChild(h(doc, 'li', { class: className }, ...children));
    if (verdict.unsold) add('is-void', STR.bet.void);
    else {
      const judged = judgeGuess(lot, pick);
      const rows = [
        judged.seat === null ? null : [judged.seat.hit, STR.guess.seatResult(pick.seat, quoted(pick.seat))],
        judged.band === null ? null : [judged.band.hit, STR.guess.priceResult(priceOf(pick.band))],
      ];
      for (const [hit, words] of rows.filter(Boolean)) {
        add(hit ? 'is-hit' : 'is-miss', h(doc, 'strong', {}, hit ? STR.guess.hit : STR.guess.miss), ' ', h(doc, 'span', {}, words));
      }
    }
    if (tally.total > 0) add('now-tally', STR.bet.tally(tally.hits, tally.total));
  }

  /** The chips of the seats that bid nothing together, or none of them for no seats. */
  function showZeros(seats) {
    const key = seats.join(',');
    toggle(zeros, 'is-pending', key === '');
    if (key === zerosKey) return;
    zerosKey = key;
    clear(zeros);
    for (const at of seats) {
      zeros.appendChild(
        h(doc, 'span', { class: `now-zero seat-c${at}` }, h(doc, 'span', { class: 'seat-no' }, String(at)), h(doc, 'strong', {}, model.codename(at))),
      );
    }
  }

  /** The lines that the lens adds to the verdict, or none of them for false. */
  function showFacts(over) {
    clear(facts);
    const gain = over && lens ? winnerGain(model, lot) : null;
    if (gain !== null) {
      const kind = gain.gain > 0 ? 'now-gain is-plus' : gain.gain < 0 ? 'now-gain is-minus' : 'now-gain';
      facts.appendChild(h(doc, 'p', { class: kind }, STR.standings.gain(gain.value, gain.paid, gain.gain)));
    }
    for (const item of over && lens ? missionNews(model, lot) : []) {
      facts.appendChild(h(doc, 'p', { class: 'now-mission' }, STR.missions.news(item, quoted(item.seat))));
    }
    toggle(facts, 'is-pending', facts.children.length === 0);
  }

  /** Put `text` into a part that is out of the page while it has none. */
  function fill(el, text) {
    setText(el, text);
    toggle(el, 'is-pending', text === '');
  }

  /**
   * Put the panel into the state of the script (stateAt). `frame` is the picture of the bid
   * animation, `caption` the sentence its view wrote, `hold` why playback stands still. `guess`,
   * `bets`, `shown` and `mind` are those of lib/state.js, and `askAt` that of the script.
   */
  function update(state, { frame, caption = '', hold = null, guess = null, bets = {}, shown = {}, mind: mindSeat = null, askAt = null }) {
    const speaking = state.talks.findIndex((x) => x.speaking);
    let phase = 'card';
    if (hold === 'guess' && ask !== null) phase = 'ask';
    else if (frame.verdict !== null) phase = 'hammer';
    else if (state.bidT !== null) phase = 'bid';
    else if (state.ask !== null && bet !== null) phase = 'bet';
    else if (speaking >= 0) phase = 'talk';
    setAttr(root, 'data-phase', phase);
    setAttr(root, 'data-hold', hold);

    // The seat on show: the speaker, or the one whose bid was shown last. On the lot card the
    // first line is already there, unseen, so that nothing moves when it comes.
    const turn = phase === 'bid' ? (frame.turn ?? null) : null;
    // The seats whose envelopes of nothing are opening together: no single one of them is on show.
    const shared = turn !== null && turn.seat === null ? turn.seats : [];
    const said = phase === 'talk' || phase === 'card' ? (items[Math.max(0, speaking)] ?? null) : null;
    const on = turn === null ? said : (items.find((item) => item.seat === turn.seat) ?? null);
    for (const item of items) {
      toggle(item.el, 'is-current', phase !== 'card' && item === on);
      const told = phase === 'bid' && item === on;
      item.pledge?.broken(told && item.broken);
      for (const past of item.earlier) past.broken(told && past.violated);
    }
    // While a price falls nobody is named, so the seats stay on show instead of a line.
    const falling = phase === 'bid' && bet !== null && lot.format === 'dutch';
    toggle(list, 'is-pending', (lines.length === 0 && shared.length === 0) || falling || phase === 'bet' || phase === 'ask' || phase === 'hammer');
    showZeros(shared);

    // The Dutch clock names the buyer, or that there is none, a moment before the hammer falls.
    // The panel keeps the sentence of the falling price until then.
    const early = frame.verdict === null && frame.rested === true;
    const picture = (early ? STR.dutch.fall(frame.lit, frame.price) : caption) || STR.now.bidding;
    let words = '';
    if (phase === 'card') words = lines.length > 0 ? STR.now.soon : picture;
    else if (phase === 'bet') words = STR.bet.title;
    else if (phase === 'hammer') words = STR.now.hammer;
    else if (phase === 'bid' && turn === null) words = picture;
    else if (shared.length > 0) words = STR.now.zeros(shared.length);
    fill(lead, words);

    const seat = turn !== null ? turn.seat : phase === 'talk' ? said.seat : null;
    if (seat !== null) {
      setAttr(who, 'class', `now-who seat-c${seat}`);
      setText(no, seat);
      setText(name, model.codename(seat));
    }
    toggle(who, 'is-pending', seat === null);
    const amount = turn === null || shared.length > 0 ? { text: '', isNote: false } : amountOf(turn);
    fill(num, amount.text);
    toggle(num, 'is-note', amount.isNote);
    const whole = turn !== null && lens && turn.amount > 0 && turn.amount === model.remainingBefore(turn.seat, lot.lot);
    fill(all, whole ? STR.now.all : '');
    fill(cards, seat === null ? '' : cardText(seat));

    let tally = '';
    if (phase === 'talk') tally = STR.now.count(speaking + 1, lines.length);
    else if (turn?.kind === 'bid') tally = STR.now.sealed(turn.left);
    else if (turn !== null && turn.left !== null) tally = STR.now.standing(turn.left);
    else if (phase === 'bet') {
      const { hits, total } = tallyOf(model, { bets, shown, guess });
      tally = total > 0 ? STR.bet.tally(hits, total) : '';
    }
    fill(count, tally);
    if (price !== null) {
      // The figure of the bar, which jumps from stop to stop with reduced motion. Outside the bids
      // the line is emptied, so that no figure is left behind when the time is taken back.
      const at = phase !== 'bid' ? null : reduceMotion ? frame.settled : frame.price;
      setText(priceWord, at === null ? '' : at === frame.start ? STR.now.opening : STR.now.rising);
      setText(priceNum, at === null ? '' : at);
      toggle(price, 'is-pending', at === null);
    }
    if (next !== null) {
      // What the talk leads to: a question while one is open, else the bids.
      const asking = (ask !== null && guess?.status === 'open') || (askAt !== null && shown[lot.lot] === undefined);
      const onward = asking ? STR.guess.toGuess : STR.now.toBids;
      let label = '';
      if (phase === 'card') label = lines.length > 0 ? STR.now.toTalk : onward;
      else if (phase === 'talk') label = speaking + 1 < lines.length ? STR.now.next : onward;
      else if (phase === 'bet') label = STR.bet.skip;
      setText(next, label === '' ? '' : `${label} ›`);
      toggle(next, 'is-pending', label === '');
    }
    if (go !== null) toggle(go, 'is-pending', hold !== 'hammer');
    toggle(head, 'is-pending', phase === 'ask');

    const pick = pickOf(guess, bets);
    fill(mine, phase === 'bid' && !falling ? mineText(pick) : '');
    if (bet !== null) {
      toggle(bet.root, 'is-pending', phase !== 'bet' && !falling);
      bet.update({ picked: pick.seat, left: state.ask?.left ?? 0, open: phase === 'bet' });
    }
    if (ask !== null) {
      toggle(ask.root, 'is-pending', phase !== 'ask');
      ask.update(guess);
    }

    toggle(hammer, 'is-pending', phase !== 'hammer');
    const key = (frame.verdict === null ? 0 : 1) + (frame.reveal ? 2 : 0);
    if (key !== verdictKey) {
      verdictKey = key;
      renderVerdict(doc, verdictBox, frame.verdict, frame.reveal ?? null, model);
      showFacts(frame.verdict !== null);
    }
    // The lot on show has had its hammer, whether or not the state has noted it yet.
    showResult(frame.verdict, pick, { bets, shown: { ...shown, [lot.lot]: 'hammer' }, guess });
    if (note !== null) {
      // The first lot that stops in this replay explains the stop.
      if (hold === 'hammer') ui.noteLot ??= lot.lot;
      toggle(note, 'is-pending', hold !== 'hammer' || ui.noteLot !== lot.lot);
    }
    mind?.update({ verdict: frame.verdict, picked: mindSeat });
    if (host !== null) {
      toggle(host, 'is-pending', !state.hostShown);
      setText(hostLine, state.hostShown ? lot.host : '');
      if (hostNote !== null) setText(hostNote, state.hostShown ? terms.join('') : '');
    }
  }

  return { root, update, destroy: () => root.remove() };
}
