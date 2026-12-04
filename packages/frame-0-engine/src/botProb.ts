// Probability model for Frame-0 frames: how many more draws a frame needs, given exactly which cards can still show up.
//
// A frame is completed by keeping some "anchor" slots and filling every other slot with a card whose value fits between
// its neighbouring anchors. For a stretch of s empty slots between two anchors, the cards that fit are the still-unseen
// values strictly between the anchors' values (counted exactly from my frame, the discard pile, the opponents' public
// slots and any known deck order); if there are m of them among N unseen cards, a draw hits the stretch with probability
// m/N, so waiting for s hits takes about s * N / m draws. The expected number of draws is the cheapest choice of anchors.

import { RACK_SIZE } from "./playerCounts";

export class ProbModel {
  readonly maxCard: number;
  /** pre[v] = number of unseen values <= v */
  readonly pre: Int32Array;
  readonly N: number;
  private dp = new Float64Array(RACK_SIZE + 2);

  constructor(maxCard: number, unseen: readonly number[]) {
    this.maxCard = maxCard;
    this.pre = new Int32Array(maxCard + 2);
    const mark = new Uint8Array(maxCard + 2);
    for (const c of unseen) mark[c] = 1;
    for (let v = 1; v <= maxCard + 1; v++) this.pre[v] = this.pre[v - 1] + mark[v];
    this.N = Math.max(1, unseen.length);
  }

  /** Expected draws to fill `s` slots with values strictly between lo and hi (Infinity when impossible). */
  private seg(lo: number, hi: number, s: number): number {
    if (s === 0) return 0;
    if (hi - lo - 1 < s) return Infinity;
    const m = this.pre[hi - 1] - this.pre[lo];
    if (m < s) return Infinity;
    return (s * this.N) / m;
  }

  /** Expected number of draws needed to complete the frame (0 when it is already ascending). */
  turns(f: readonly number[]): number {
    const dp = this.dp;
    const max1 = this.maxCard + 1;
    // dp[k] = best cost with slot k-1 as an anchor (k = 0: virtual anchor before slot 0 with value 0)
    dp[0] = 0;
    for (let b = 1; b <= RACK_SIZE + 1; b++) {
      const bi = b - 1; // slot index (RACK_SIZE = virtual end anchor)
      const vb = b === RACK_SIZE + 1 ? max1 : f[bi];
      let best = Infinity;
      if (b <= RACK_SIZE && (vb < 1 || vb > this.maxCard)) { dp[b] = Infinity; continue; }
      for (let a = 0; a < b; a++) {
        if (dp[a] === Infinity) continue;
        const va = a === 0 ? 0 : f[a - 1];
        if (vb - va < b - a) continue; // no room for the slots between
        const c = dp[a] + this.seg(va, vb, b - a - 1);
        if (c < best) best = c;
      }
      dp[b] = best;
    }
    return dp[RACK_SIZE + 1];
  }
}
