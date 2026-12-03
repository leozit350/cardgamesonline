// Everything that depends on the number of players lives here. To support a new count, extend
// `PlayerCount` and add one entry to PLAYER_COUNT_RULES; read any new rule fields in game.ts.

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4;

export interface PlayerCountRules {
  /** The deck holds the cards 1..maxCard (each value exactly once). */
  maxCard: number;
}

/** Deck = cards 1..(20 + 10n). */
export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { maxCard: 40 },
  3: { maxCard: 50 },
  4: { maxCard: 60 },
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 4;

/** Slots in every player's frame (and cards dealt to each player). */
export const RACK_SIZE = 10;
/** A game ends after the round in which any total reaches this. */
export const TARGET_SCORE = 500;
/** Points for calling Frame-0. */
export const FRAME_0_SCORE = 75;
/** Bonus for the caller's longest run of consecutive numbers in adjacent slots (only one run counts). */
export const RUN_BONUS: ReadonlyArray<readonly [minLength: number, points: number]> = [[6, 400], [5, 200], [4, 100], [3, 50]];
/** Points per card of the strictly ascending prefix, for everyone who did not call Frame-0. */
export const PREFIX_POINTS = 5;
/** A round with no Frame-0 after this many turns ends as a stalemate. */
export const MAX_ROUND_TURNS = 300;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}

export function deckSizeFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].maxCard;
}
