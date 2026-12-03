import { PREFIX_POINTS, RACK_SIZE } from "./playerCounts";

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
