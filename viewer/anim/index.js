// Which animation plays which format. Each entry offers the same six things:
//   duration(lot, rest)      length in seconds at normal speed
//   hammerAt(lot, rest)      seconds into the animation at which the hammer falls
//   afterHammer(lot, rest)   seconds into the animation at which the next new thing shows after
//                            the hammer: the box that opens, else the end of the animation
//   quietFrom(lot, rest)     seconds into the animation from which nothing new shows until
//                            afterHammer, a stretch that playback jumps over: the envelopes have
//                            one once the verdict has had its time; the others have none and give
//                            their afterHammer
//   frameAt(lot, t, ctx)     the picture at time t, a plain object (pure); ctx.rest is `rest`
// `rest` ({seat: seconds}, optional) makes the sealed envelopes and the English bar rest on a
// seat long enough to run over its line (envelopes.js, english.js); the others ignore it. With it
// the envelopes also open the bids of nothing together.
//   mount(doc, parent, lot, ctx)   build the DOM once, then view.update(frame), which returns
//                            the sentence it wrote under the picture
// The sealed formats share the envelopes, English has its price bar and Dutch its clock. A
// format this viewer does not know gets the plain list of what happened.

import { isSealedFormat } from '../lib/format.js';
import * as dutch from './dutch.js';
import { mountDutch } from './dutch_view.js';
import * as english from './english.js';
import { mountEnglish } from './english_view.js';
import * as envelopes from './envelopes.js';
import { mountEnvelopes } from './envelopes_view.js';
import * as summary from './summary.js';
import { mountSummary } from './summary_view.js';

const ENVELOPES = Object.freeze({
  id: 'envelopes',
  duration: envelopes.duration,
  hammerAt: envelopes.hammerAt,
  afterHammer: (lot, rest) => {
    const plan = envelopes.layout(lot, rest);
    return plan.blind ? plan.revealAt : plan.total;
  },
  quietFrom: (lot, rest) => envelopes.hammerAt(lot, rest) + envelopes.TIMING.verdict,
  frameAt: envelopes.frameAt,
  mount: mountEnvelopes,
});

const ENGLISH = Object.freeze({
  id: 'english',
  duration: english.duration,
  hammerAt: english.hammerAt,
  afterHammer: english.duration,
  quietFrom: english.duration,
  frameAt: english.frameAt,
  mount: mountEnglish,
});

const DUTCH = Object.freeze({
  id: 'dutch',
  duration: dutch.duration,
  hammerAt: dutch.hammerAt,
  afterHammer: dutch.duration,
  quietFrom: dutch.duration,
  frameAt: dutch.frameAt,
  mount: mountDutch,
});

const SUMMARY = Object.freeze({
  id: 'summary',
  duration: summary.duration,
  hammerAt: summary.hammerAt,
  afterHammer: summary.duration,
  quietFrom: summary.duration,
  frameAt: summary.frameAt,
  mount: mountSummary,
});

export function animationFor(format) {
  if (isSealedFormat(format)) return ENVELOPES;
  if (format === 'english') return ENGLISH;
  if (format === 'dutch') return DUTCH;
  return SUMMARY;
}
