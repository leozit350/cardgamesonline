// Everything that depends on the number of players lives here.

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4 | 5 | 6;

export interface PlayerCountRules {
  /** Face-down influence cards dealt to each player. */
  influence: number;
  /** Coins each seat starts with, indexed by turn order from the first player. */
  startCoins: number[];
}

// Assumption: the public rules summary gives no special 2-player setup, so the standard setup applies.
export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { influence: 2, startCoins: [2, 2] },
  3: { influence: 2, startCoins: [2, 2, 2] },
  4: { influence: 2, startCoins: [2, 2, 2, 2] },
  5: { influence: 2, startCoins: [2, 2, 2, 2, 2] },
  6: { influence: 2, startCoins: [2, 2, 2, 2, 2, 2] },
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
