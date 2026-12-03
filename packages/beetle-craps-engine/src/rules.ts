import { NUM_TYPES } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const isKind = (c: unknown): c is number => typeof c === "number" && Number.isInteger(c) && c >= 0 && c < NUM_TYPES;
export const sortHand = (h: readonly number[]): number[] => h.slice().sort((a, b) => a - b);
export const emptyRow = (): number[] => new Array(NUM_TYPES).fill(0);
/** Full 64-card deck as kinds. */
export function fullDeck(): number[] {
  const d: number[] = [];
  for (let k = 0; k < NUM_TYPES; k++) for (let i = 0; i < 8; i++) d.push(k);
  return d;
}
/** The seat that passed the card to the current receiver. */
export const holderOf = (chain: readonly { from: number }[]): number => chain[chain.length - 1].from;
