// Everything that depends on the number of players lives here, so a new player
// count (e.g. a 2-player variant) is added by extending `PlayerCount` and adding
// one entry to PLAYER_COUNT_RULES. Rule differences beyond deck/rounds should be
// added as optional fields on PlayerCountRules and read by game.ts.

import type { Card } from "./types";

/** Supported player counts. Add 2 here to enable a 2-player variant. */
export type PlayerCount = 3 | 4 | 5;

export interface PlayerCountRules {
  /** Which cards of the full 45-card deck are used. */
  keepCard: (card: Card) => boolean;
  /** Number of rounds in a game. */
  rounds: number;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  3: { keepCard: (c) => c.b !== 10, rounds: 3 }, // 36 cards, 12 each
  4: { keepCard: (c) => !(c.a === 9 && c.b === 10), rounds: 4 }, // 44 cards, 11 each
  5: { keepCard: () => true, rounds: 5 }, // 45 cards, 9 each
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 4;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}
