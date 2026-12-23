// The public channel of one lot: speech bubbles with code names only. It is the full record of
// the lot.
//
// With the hole-card lens on, thought bubbles hang under each line once the hammer has fallen:
// the inner monologue of the call that produced the line, the mind-reading guess with its truth,
// and the monologues of the seat in the bidding, each named for its step. Until then their words
// are not in the page. The lines come from lib/lines.js, which the panel and the reading time use
// too.

import { h, setText, toggle } from '../lib/dom.js';
import { wholeThought } from '../lib/lens.js';
import { brokenPledge, linesOf } from '../lib/lines.js';
import { STR } from '../lib/strings.js';
import { pledgeLine } from './pledge.js';

/**
 * Mount the bubbles of a lot under `parent`. All bubbles exist from the start and start out
 * pending; update(state, frame) shows them as the script reaches them, and fills in what was
 * written in private while the frame of the bids has its verdict.
 * ctx: {model, lens}
 */
export function mountChat(doc, parent, lot, ctx) {
  const { model, lens } = ctx;
  const items = linesOf(model, lot, { lens }).map((line) => {
    const secrets = [];
    const secret = (className, words) => {
      const el = h(doc, 'p', { class: `${className} is-pending` });
      secrets.push({ el, words });
      return el;
    };
    const thought = line.thought === null ? null : secret('thought mono', `\u{1F4AD} ${wholeThought(line.thought)}`);
    const read = line.guess === null ? null : secret('thought guess', `\u{1F52E} ${line.guess}`);
    const bids = line.bids.map(({ phase, text }) =>
      secret('thought mono', `\u{1F4AD}（${STR.lens.phases[phase] ?? STR.lens.phases.unknown}）${wholeThought(text)}`),
    );
    const pledge = line.pledge === null ? null : pledgeLine(doc, line.pledge);
    const el = h(
      doc,
      'li',
      { class: `bubble seat-c${line.seat} is-pending`, 'data-seat': line.seat },
      h(
        doc,
        'div',
        { class: 'bubble-head' },
        h(doc, 'span', { class: 'seat-no' }, String(line.seat)),
        h(doc, 'strong', { class: 'bubble-name' }, line.name),
      ),
      h(doc, 'p', { class: line.silent ? 'bubble-text is-silent' : 'bubble-text' }, line.text),
      pledge?.el,
      thought,
      read,
      bids,
    );
    return { el, secrets, pledge, broken: brokenPledge(model, lot, line.seat) };
  });
  const empty = items.length === 0 ? h(doc, 'p', { class: 'chat-empty' }, STR.stage.chatEmpty) : null;
  const root = h(doc, 'div', { class: 'chat' }, empty, h(doc, 'ol', { class: 'chat-log' }, items.map((i) => i.el)));
  parent.appendChild(root);

  function update(state, frame) {
    const over = frame.verdict !== null;
    items.forEach((item, i) => {
      const beat = state.talks[i];
      toggle(item.el, 'is-pending', !beat.shown);
      toggle(item.el, 'is-speaking', beat.speaking);
      for (const { el, words } of item.secrets) {
        setText(el, over ? words : '');
        toggle(el, 'is-pending', !over);
      }
      item.pledge?.broken(over && item.broken);
    });
  }

  return { root, update, destroy: () => root.remove() };
}
