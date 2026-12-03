import type { BonusTier, Good } from "./types";
import { GOODS, PRECIOUS, PRECIOUS_MIN_SELL } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function goodIndex(g: Good): number {
  return (GOODS as readonly string[]).indexOf(g);
}

export function isGood(c: unknown): c is Good {
  return typeof c === "string" && (GOODS as readonly string[]).includes(c);
}

export function isPrecious(g: Good): boolean {
  return (PRECIOUS as readonly string[]).includes(g);
}

/** Fewest cards that may be sold of this good in one sale. */
export function minSell(g: Good): number {
  return isPrecious(g) ? PRECIOUS_MIN_SELL : 1;
}

export function sortHand(hand: Good[]): Good[] {
  return hand.slice().sort((a, b) => goodIndex(a) - goodIndex(b));
}

/** Bonus tier earned by selling `count` cards, or null (fewer than 3). */
export function bonusTierFor(count: number): BonusTier | null {
  if (count >= 5) return 5;
  if (count === 4) return 4;
  if (count === 3) return 3;
  return null;
}

export function sum(a: readonly number[]): number {
  let t = 0;
  for (const v of a) t += v;
  return t;
}
