// What the lots have done to each seat's earnings so far, and how the night ranked the seats.
//
// The earnings of a seat are what the things it won are worth to it, minus what it paid: the
// surplus of the scores of the replay. A blind box is worth its true value, and every other lot
// the private value of its winner, so a running figure gives away something private and the page
// keeps it behind the hole-card lens. The ranking of the whole night is shown only when the night
// is over and nothing is private any more.

/** What the thing sold in a lot is worth to its winner, or null when the replay does not say. */
function worthOf(model, lot) {
  return lot.hammer.true_value ?? model.reveal.values[lot.hammer.winner]?.[lot.lot] ?? null;
}

/**
 * What one lot did to each seat: {seat: coins}, with only the seats that it changed. Every seat
 * that paid is down by what it paid, and the winner is up by what the thing is worth to it. A
 * winner whose value the replay does not hold gets null, for it cannot be worked out. An unsold
 * lot counts the payments alone.
 */
export function gainsOf(model, lot) {
  const hammer = lot.hammer;
  const gains = {};
  for (const [seat, paid] of Object.entries(hammer.payments)) gains[seat] = -paid;
  if (!hammer.unsold) {
    const worth = worthOf(model, lot);
    gains[hammer.winner] = worth === null ? null : (gains[hammer.winner] ?? 0) + worth;
  }
  return Object.fromEntries(Object.entries(gains).filter(([, gain]) => gain !== 0));
}

/**
 * Where every seat stands at lot `lotNo`: [{seat, total, change}] in seat order. Only the lots
 * before it count until it is settled; then it counts too, and `change` is what it did to the
 * seat (0 for nothing, null when that cannot be worked out). A total stays null from the first
 * lot that could not be worked out on. Lots that were not played count for nothing.
 */
export function standingsAt(model, lotNo, settled) {
  const totals = new Map(model.seatNos.map((seat) => [seat, 0]));
  let changes = {};
  for (const lot of model.lots) {
    if (lot.lot > lotNo || (lot.lot === lotNo && !settled)) break;
    const gains = gainsOf(model, lot);
    for (const [seat, total] of totals) {
      // A seat with no entry did not move; an entry of null is unknown, which is not the same.
      const gain = gains[seat] === undefined ? 0 : gains[seat];
      totals.set(seat, total === null || gain === null ? null : total + gain);
    }
    if (lot.lot === lotNo) changes = gains;
  }
  return model.seatNos.map((seat) => ({
    seat,
    total: totals.get(seat),
    change: changes[seat] === undefined ? 0 : changes[seat],
  }));
}

/**
 * The seats with the highest total, several when they tie. Nobody leads while every total that is
 * known is 0, or while none is known.
 */
export function leadersOf(rows) {
  const known = rows.filter((row) => row.total !== null);
  if (known.every((row) => row.total === 0)) return [];
  const best = Math.max(...known.map((row) => row.total));
  return known.filter((row) => row.total === best).map((row) => row.seat);
}

/**
 * How a lot went for its winner: {value, paid, gain}. Null when nobody won, when the lot is a
 * blind box (nobody has a value of its own for it, only an appraisal) and when the replay holds
 * no value of the winner for it.
 */
export function winnerGain(model, lot) {
  const { unsold, winner, payments } = lot.hammer;
  if (unsold || lot.format === 'blind_box') return null;
  const value = model.reveal.values[winner]?.[lot.lot] ?? null;
  if (value === null) return null;
  const paid = payments[winner] ?? 0;
  return { value, paid, gain: value - paid };
}

/**
 * The ranking of the night as the replay recorded it: {ranked, others}, or null when it ranks
 * nobody, as in a replay from before the scores. `ranked` goes by rank, then by seat; `others`
 * are the seats without a rank, the rule bots, by seat.
 */
export function rankingOf(model) {
  const ranked = model.scores.filter((score) => score.rank !== null).sort((a, b) => a.rank - b.rank || a.seat - b.seat);
  if (ranked.length === 0) return null;
  return { ranked, others: model.scores.filter((score) => score.rank === null) };
}
