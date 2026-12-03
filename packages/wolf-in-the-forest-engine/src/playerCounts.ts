// Everything that depends on the number of players lives here. The Wolf in the Forest is strictly a
// two-player game; the table keeps the same shape as the other engines so a future variant only has
// to extend `PlayerCount` and add an entry to PLAYER_COUNT_RULES.

/** Supported player counts. */
export type PlayerCount = 2;

export interface PlayerCountRules {
  /** Cards dealt to each player at the start of a round. */
  dealSize: number;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { dealSize: 13 },
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 2;

/** The three suits (original names). */
export const SUITS = ["pine", "moon", "ember"] as const;
export const MAX_RANK = 11;
/** Score needed at the end of a round to end the game. */
export const TARGET_SCORE = 21;

/** Round points by number of tricks taken (index = tricks, 0..13). */
export const TRICK_POINTS: readonly number[] = [6, 6, 6, 6, 1, 2, 3, 6, 6, 6, 0, 0, 0, 0];
/** Display bands for the scoring table: from..to tricks -> points. */
export const TRICK_BANDS: readonly { from: number; to: number; points: number }[] = [
  { from: 0, to: 3, points: 6 },
  { from: 4, to: 4, points: 1 },
  { from: 5, to: 5, points: 2 },
  { from: 6, to: 6, points: 3 },
  { from: 7, to: 9, points: 6 },
  { from: 10, to: 13, points: 0 },
];

/** Power names (original): rank -> name. */
export const POWER_NAMES: Readonly<Record<number, string>> = { 1: "Moth", 3: "Magpie", 5: "Mole", 7: "Squirrel", 9: "Owl", 11: "Stag" };

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}

export function dealSizeFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].dealSize;
}
