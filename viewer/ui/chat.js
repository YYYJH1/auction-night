// The public channel of one lot: speech bubbles with code names only.
//
// With the hole-card lens on, a thought bubble hangs under the line it belongs to: the inner
// monologue of the call that produced the line, and the mind-reading guess with its truth. The
// lines come from lib/lines.js, which the panel and the reading time use too.

import { h, toggle } from '../lib/dom.js';
import { linesOf } from '../lib/lines.js';
import { STR } from '../lib/strings.js';

/**
 * Mount the bubbles of a lot under `parent`. All bubbles exist from the start and start out
 * pending; update(state) shows them as the script reaches them.
 * ctx: {model, lens}
 */
export function mountChat(doc, parent, lot, ctx) {
  const { model, lens } = ctx;
  const items = linesOf(model, lot, { lens }).map((line) => {
    const mono = line.thought === null ? null : h(doc, 'p', { class: 'thought mono is-pending' }, '\u{1F4AD} ', line.thought);
    const read = line.guess === null ? null : h(doc, 'p', { class: 'thought guess is-pending' }, '\u{1F52E} ', line.guess);
    const pledge = line.pledge === null ? null : h(doc, 'p', { class: 'pledge' }, line.pledge);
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
      pledge,
      mono,
      read,
    );
    return { el, mono, read };
  });
  const empty = items.length === 0 ? h(doc, 'p', { class: 'chat-empty' }, STR.stage.chatEmpty) : null;
  const root = h(doc, 'div', { class: 'chat' }, empty, h(doc, 'ol', { class: 'chat-log' }, items.map((i) => i.el)));
  parent.appendChild(root);

  function update(state) {
    items.forEach((item, i) => {
      const beat = state.talks[i];
      toggle(item.el, 'is-pending', !beat.shown);
      toggle(item.el, 'is-speaking', beat.speaking);
      if (item.mono !== null) toggle(item.mono, 'is-pending', !beat.thought);
      if (item.read !== null) toggle(item.read, 'is-pending', !beat.thought);
    });
  }

  return { root, update, destroy: () => root.remove() };
}
