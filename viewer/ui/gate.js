// The gate in front of what tells how the night ended. It says so, and offers one button that
// opens it now. The page decides when the gate is not needed any more (the night has been watched
// to its end), and mounts its content instead. Used by the list of highlights, by the review of
// the host and by the ranking of the night on the awards page.

import { h } from '../lib/dom.js';
import { STR } from '../lib/strings.js';

/**
 * Append the gate to `root`; `onReveal` is called when the reader opens it. `copy` words it:
 * {title, body, open}. Returns the gate.
 */
export function mountGate(doc, root, onReveal, copy = STR.gate) {
  const button = h(doc, 'button', { type: 'button', class: 'btn btn-primary gate-open' }, copy.open);
  button.addEventListener('click', () => onReveal());
  const title = h(doc, 'h3', { class: 'section-title' }, copy.title);
  const gate = h(doc, 'div', { class: 'gate', role: 'group', 'aria-label': copy.title }, title, h(doc, 'p', {}, copy.body), button);
  root.appendChild(gate);
  return gate;
}
