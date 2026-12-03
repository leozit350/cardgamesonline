// Allocation-free helpers for the search bot.
import { RACK_SIZE } from "./playerCounts";

const best = new Int8Array(RACK_SIZE);

/** Same as the hard bot's fillable chain: longest set of slots that can all sit in one ascending frame. */
export function fillableChainFast(frame: readonly number[], maxCard: number): number {
  const hi = maxCard - (RACK_SIZE - 1);
  let top = 0;
  for (let i = 0; i < RACK_SIZE; i++) {
    const w = frame[i] - i;
    if (w < 1 || w > hi) {
      best[i] = 0;
      continue;
    }
    let b = 1;
    for (let j = 0; j < i; j++) if (best[j] > 0 && frame[j] - j <= w && best[j] + 1 > b) b = best[j] + 1;
    best[i] = b;
    if (b > top) top = b;
  }
  return top;
}
