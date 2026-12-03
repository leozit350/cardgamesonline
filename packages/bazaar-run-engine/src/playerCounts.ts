// Everything that depends on the number of players lives here. Bazaar Run is strictly a
// two-player game; the table keeps the same shape as the other engines so a future variant
// only has to extend `PlayerCount` and add an entry to PLAYER_COUNT_RULES.

/** Supported player counts. */
export type PlayerCount = 2;

export interface PlayerCountRules {
  /** Cards dealt to each player at the start of a round. */
  dealSize: number;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { dealSize: 5 },
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 2;

/** Goods (hand cards) in the fixed display order used for the sorted hand. */
export const GOODS = ["gems", "gold", "silver", "silk", "spice", "leather"] as const;
/** Goods that can only be sold in sets of at least PRECIOUS_MIN_SELL. */
export const PRECIOUS = ["gems", "gold", "silver"] as const;
export const PRECIOUS_MIN_SELL = 2;

/** Number of cards of each good in the deck. */
export const GOOD_COUNTS: Record<(typeof GOODS)[number], number> = { gems: 6, gold: 6, silver: 6, silk: 8, spice: 8, leather: 10 };
export const CAMEL_COUNT = 11;
/** Camels placed in the market at round setup (the rest are shuffled into the deck). */
export const START_MARKET_CAMELS = 3;
export const MARKET_SIZE = 5;
/** Maximum goods cards in a hand (camels do not count). */
export const HAND_LIMIT = 7;
/** An exchange moves at least this many cards each way. */
export const MIN_EXCHANGE = 2;

/** Goods tokens per good, highest (taken first) first. */
export const TOKEN_VALUES: Record<(typeof GOODS)[number], readonly number[]> = {
  gems: [7, 7, 5, 5, 5],
  gold: [6, 6, 5, 5, 5],
  silver: [5, 5, 5, 5, 5],
  silk: [5, 3, 3, 2, 2, 1, 1],
  spice: [5, 3, 3, 2, 2, 1, 1],
  leather: [4, 3, 2, 1, 1, 1, 1, 1, 1],
};
/** Bonus tokens by number of cards sold (tier 5 = five or more). Shuffled face down each round. */
export const BONUS_TIERS = [3, 4, 5] as const;
export const BONUS_VALUES: Record<(typeof BONUS_TIERS)[number], readonly number[]> = {
  3: [3, 3, 2, 2, 2, 1, 1],
  4: [6, 6, 5, 5, 4, 4],
  5: [10, 10, 9, 8, 8],
};
/** Value of the camel token (goes to the player with the larger herd at round end). */
export const CAMEL_TOKEN = 5;
/** The round ends when this many goods token stacks are empty. */
export const EMPTY_STACKS_TO_END = 3;
/** Seals needed to win the game. */
export const SEALS_TO_WIN = 2;
/** A round still running after this many turns ends and is scored normally. */
export const MAX_ROUND_TURNS = 400;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}

export function dealSizeFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].dealSize;
}
