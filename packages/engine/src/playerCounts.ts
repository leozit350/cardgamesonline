// Everything that depends on the number of players lives here, so a new player
// count (e.g. a 2-player variant) is added by extending `PlayerCount` and adding
// one entry to PLAYER_COUNT_RULES. Rule differences beyond deck/rounds should be
// added as optional fields on PlayerCountRules and read by game.ts.

import type { Card } from "./types";

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4 | 5;

export interface PlayerCountRules {
  /** Which cards of the full 45-card deck are used. */
  keepCard: (card: Card) => boolean;
  /** Number of rounds in a game. */
  rounds: number;
  /** Cards dealt per player each round. Default: deal the whole deck evenly every round.
   * If set, round r uses the r-th block of (handSize * numPlayers) cards of ONE shuffle of the
   * deck made at game start (so later rounds deal the cards set aside earlier). */
  handSize?: number;
  /** Scout & Show uses per player per round. Default 1. */
  scoutShowUses?: number;
  /** If set, every Scout costs one of this many chips per round, the show owner gets no token,
   * a player keeps taking turns until they Show, the round ends when a player cannot Show and has
   * no chips left, and each unspent chip scores 1 point. Default: unlimited scouts (3-5 players). */
  scoutChips?: number;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  // 44 cards (no 9/10), 11 each, 2 rounds with the other 22 cards; no Scout & Show; 3 scout chips.
  2: { keepCard: (c) => !(c.a === 9 && c.b === 10), rounds: 2, handSize: 11, scoutShowUses: 0, scoutChips: 3 },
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
