// Everything that depends on the number of players lives here. A future 2-player variant only
// has to extend `PlayerCount` and add an entry to PLAYER_COUNT_RULES.

/** Supported player counts. */
export type PlayerCount = 3 | 4 | 5;

export interface PlayerCountRules {
  /** Cards every player gets. */
  baseHand: number;
  /** Cards left over after the even deal; one random player gets each extra card (3 players: 1). */
  extraCards: number;
  /** Tricks in a mission (the extra card of a 3-player deal is never played). */
  totalTricks: number;
  /** Column of the task difficulty table (TaskDef.difficulty) and mission targets used for this count. */
  difficultyColumn: PlayerCount;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  3: { baseHand: 13, extraCards: 1, totalTricks: 13, difficultyColumn: 3 },
  4: { baseHand: 10, extraCards: 0, totalTricks: 10, difficultyColumn: 4 },
  5: { baseHand: 8, extraCards: 0, totalTricks: 8, difficultyColumn: 5 },
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 4;

/** Suits in display order; trumps sort after them. */
export const SUITS = ["pink", "blue", "green", "yellow"] as const;
export const SUIT_MAX = 9;
export const TRUMP_COUNT = 4;
export const DECK_SIZE = SUITS.length * SUIT_MAX + TRUMP_COUNT; // 40
export const CAMPAIGN_MISSIONS = 30;
export const MIN_TARGET = 1;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}
export function totalTricksFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].totalTricks;
}
/** Highest free-play target difficulty. */
export function maxTarget(n: PlayerCount): number {
  return n * 5;
}
