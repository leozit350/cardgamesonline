import { CAMPAIGN_MISSIONS } from "@cgo/the-group-engine";
import { lsGet, lsSet } from "../../../shared/storage";

const key = (n: number) => `grp.campaign.${n}`;

/** Next mission to play in the solo campaign for this player count (1 when nothing is saved). */
export function loadProgress(n: number): number {
  const v = Number(lsGet(key(n)));
  return Number.isFinite(v) && v >= 1 ? Math.min(CAMPAIGN_MISSIONS, Math.floor(v)) : 1;
}
export function saveProgress(n: number, next: number): void {
  if (next > loadProgress(n) || next === 1) lsSet(key(n), String(Math.min(CAMPAIGN_MISSIONS, next)));
}
export function resetProgress(n: number): void { lsSet(key(n), "1"); }
