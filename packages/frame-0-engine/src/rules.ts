import { PREFIX_POINTS, RACK_SIZE, RUN_BONUS } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = "RuleError";
    this.code = code;
  }
}

/** Length of the strictly ascending run starting at slot 0. */
export function prefixLength(frame: readonly number[]): number {
  if (frame.length === 0) return 0;
  let n = 1;
  while (n < frame.length && frame[n] > frame[n - 1]) n++;
  return n;
}

/** True if the whole frame is strictly ascending (Frame-0). */
export function isFrame0(frame: readonly number[]): boolean {
  return frame.length === RACK_SIZE && prefixLength(frame) === RACK_SIZE;
}

export const prefixScore = (frame: readonly number[]): number => prefixLength(frame) * PREFIX_POINTS;

/** Longest run of consecutive numbers (each exactly one more than the slot before) anywhere in the frame. */
export function longestRun(frame: readonly number[]): number {
  if (frame.length === 0) return 0;
  let best = 1, cur = 1;
  for (let i = 1; i < frame.length; i++) {
    cur = frame[i] === frame[i - 1] + 1 ? cur + 1 : 1;
    if (cur > best) best = cur;
  }
  return best;
}

/** Run bonus for a frame (only the caller scores it): 3 → 50, 4 → 100, 5 → 200, 6+ → 400, else 0. */
export function runBonus(frame: readonly number[]): number {
  const n = longestRun(frame);
  for (const [min, pts] of RUN_BONUS) if (n >= min) return pts;
  return 0;
}
