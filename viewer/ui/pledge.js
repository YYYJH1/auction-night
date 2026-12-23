// The line of a pledge, as the panel and the public channel show it, with the tag of a broken
// pledge. The tag is only in the page while the breach is told: before the bid of the seat is on
// show nothing may give it away.

import { h } from '../lib/dom.js';
import { STR } from '../lib/strings.js';

/**
 * A pledge line with `words`. Returns {el, broken(on)}: broken(true) puts the tag after the
 * words, broken(false) takes it away.
 */
export function pledgeLine(doc, words) {
  const el = h(doc, 'p', { class: 'pledge' }, words);
  let tag = null;
  function broken(on) {
    if (on && tag === null) {
      tag = h(doc, 'span', { class: 'pledge-broken' }, STR.stage.broken);
      el.appendChild(tag);
    } else if (!on && tag !== null) {
      tag.remove();
      tag = null;
    }
  }
  return { el, broken };
}
