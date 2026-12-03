// Campaign progression (original): target total task difficulty per player count, plus modifiers.

import type { Modifier } from "./types";
import type { PlayerCount } from "./playerCounts";
import { CAMPAIGN_MISSIONS, maxTarget } from "./playerCounts";

/** Target difficulty per mission (index 0 = mission 1) for [3, 4, 5] players. */
export const CAMPAIGN_TARGETS: readonly (readonly [number, number, number])[] = [
  [2, 2, 2], [2, 2, 2], [3, 3, 3], [3, 3, 4], [3, 4, 4], [4, 4, 5], [4, 5, 6], [5, 6, 6], [5, 6, 7], [5, 7, 8],
  [6, 7, 9], [6, 8, 10], [7, 9, 10], [7, 9, 11], [8, 10, 12], [8, 10, 13], [9, 11, 14], [9, 12, 14], [10, 12, 15], [10, 13, 16],
  [10, 14, 17], [11, 14, 18], [11, 15, 19], [12, 16, 20], [12, 16, 21], [13, 17, 21], [13, 18, 22], [14, 19, 23], [14, 19, 24], [15, 20, 25],
];

/** Modifiers by mission number (missing = none). */
export const CAMPAIGN_MODIFIERS: Readonly<Record<number, Modifier[]>> = {
  6: [{ type: "captainExtra" }],
  8: [{ type: "ordered", count: 2 }],
  11: [{ type: "noComm" }],
  13: [{ type: "captainExtra" }],
  14: [{ type: "ordered", count: 2 }],
  17: [{ type: "noComm" }],
  19: [{ type: "captainExtra" }],
  20: [{ type: "ordered", count: 3 }],
  23: [{ type: "noComm" }, { type: "captainExtra" }],
  26: [{ type: "ordered", count: 3 }],
  29: [{ type: "noComm" }, { type: "ordered", count: 2 }],
  30: [{ type: "noComm" }, { type: "ordered", count: 3 }],
};

export function clampMission(m: number): number {
  return Math.max(1, Math.min(CAMPAIGN_MISSIONS, Math.floor(m) || 1));
}

export function campaignTarget(mission: number, n: PlayerCount): number {
  return CAMPAIGN_TARGETS[clampMission(mission) - 1][n - 3];
}

export function campaignModifiers(mission: number): Modifier[] {
  return (CAMPAIGN_MODIFIERS[clampMission(mission)] ?? []).map((m) => ({ ...m }));
}

export function clampTarget(t: number | undefined, n: PlayerCount): number {
  const v = Math.floor(t ?? n * 2);
  return Math.max(1, Math.min(maxTarget(n), Number.isFinite(v) ? v : n * 2));
}
