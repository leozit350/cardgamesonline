// Everything that depends on the number of players or the deck lives here.

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = [2, 3, 4, 5, 6, 7, 8];
export const MIN_PLAYERS: PlayerCount = 2;
export const MAX_PLAYERS: PlayerCount = 8;
export const DEFAULT_PLAYERS: PlayerCount = 4;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && (SUPPORTED_PLAYER_COUNTS as readonly number[]).includes(n);
}

/** Game modes. "tokens": lose a token per bust, new round each bust. "sudden": a bust eliminates at once. */
export type Mode = "tokens" | "sudden";
export const MODES: readonly Mode[] = ["tokens", "sudden"];
export const DEFAULT_MODE: Mode = "tokens";
export const isMode = (m: unknown): m is Mode => m === "tokens" || m === "sudden";

/** Card codes: 0..10 are number cards worth their value; the rest are specials. */
export const MINUS_TEN = 11;
export const REVERSE = 12;
export const PLAY_TWO = 13;
export const NINETY_NINE = 14;
export const NUM_CODES = 15;

/** How many copies of each card code (112 cards). */
export const DECK_COUNTS: readonly number[] = [8, 6, 6, 6, 6, 6, 6, 6, 6, 6, 10, 10, 10, 10, 10];
export const DECK_SIZE = DECK_COUNTS.reduce((a, b) => a + b, 0);

export const HAND_SIZE = 4;
export const LIMIT = 99;
export const START_TOKENS = 3;
/** Sudden death only: a hand of this many "99" cards may be swapped. */
export const SWAP_COUNT = 4;

export const isCard = (c: unknown): c is number => typeof c === "number" && Number.isInteger(c) && c >= 0 && c < NUM_CODES;
export const isNumberCard = (c: number) => c >= 0 && c <= 10;

export function cardLabel(c: number): string {
  if (isNumberCard(c)) return String(c);
  if (c === MINUS_TEN) return "−10";
  if (c === REVERSE) return "Reverse";
  if (c === PLAY_TWO) return "Play Two";
  return "99";
}
