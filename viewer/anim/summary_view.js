// Draws the frames of anim/summary.js: a note that this format has no animation here, and the
// hammer. This is the picture of a format that the viewer does not know.

import { h, setAttr } from '../lib/dom.js';
import { STR } from '../lib/strings.js';
import { renderVerdict } from '../ui/verdict.js';

/**
 * Mount the picture of a lot under `parent`. update(frame) returns the sentence of the frame,
 * and this picture has none.
 * ctx: {model}
 */
export function mountSummary(doc, parent, lot, ctx) {
  const { model } = ctx;
  const verdictBox = h(doc, 'div', { class: 'verdict' });
  const root = h(
    doc,
    'div',
    { class: 'bid-stage sum-stage', 'data-phase': 'intro' },
    h(doc, 'p', { class: 'sum-title' }, STR.summary.unknown),
    verdictBox,
  );
  parent.appendChild(root);
  let verdictKey = -1;

  function update(frame) {
    setAttr(root, 'data-phase', frame.phase);
    const key = frame.verdict === null ? 0 : 1;
    if (key !== verdictKey) {
      verdictKey = key;
      renderVerdict(doc, verdictBox, frame.verdict, null, model);
    }
    return '';
  }

  return { root, update, destroy: () => root.remove() };
}
