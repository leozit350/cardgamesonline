// Everything that depends on the number of players lives here. Add a count by extending
// `PlayerCount` and adding an entry to PLAYER_COUNT_RULES.

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4 | 5 | 6;

export interface PlayerCountRules {
  /** Cards dealt to each player at the start of a round (the rest of the 60 are set aside unseen). */
  dealSize: number;
  /** Suited cards each player sets aside face down as the prediction. */
  betCards: number;
  /** Bonus points for a prediction that comes true exactly. */
  bonus: number;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { dealSize: 17, betCards: 4, bonus: 6 },
  3: { dealSize: 17, betCards: 3, bonus: 5 },
  4: { dealSize: 15, betCards: 3, bonus: 5 },
  5: { dealSize: 12, betCards: 2, bonus: 4 },
  6: { dealSize: 10, betCards: 2, bonus: 3 },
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
export function dealSizeFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].dealSize;
}
export function betCardsFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].betCards;
}
export function bonusFor(n: PlayerCount): number {
  return PLAYER_COUNT_RULES[n].bonus;
}

/** Four suits worth 0..3 when set aside as a prediction. */
export const SUIT_NAMES = ["Pebble", "Leaf", "Wave", "Flame"] as const;
export const NUM_SUITS = 4;
export const RANKS = 14;
/** Special cards: ids 56..59. */
export const WISP = 56; // 0: the lowest card of the lead suit
export const ECHO = 57; // +0.5: copies the card played just before it, half a rank higher
export const TITAN = 58; // 15: the highest trump
export const DRIFTER = 59; // 15: the highest non-trump
export const DECK_SIZE = 60;
export const SPECIAL_NAMES: Record<number, string> = { 56: "Wisp", 57: "Echo", 58: "Titan", 59: "Drifter" };
/** Trump suit of each round (the suit index). */
export const TRUMP_ORDER = [0, 1, 2, 3, 3, 2, 1, 0] as const;
export const ROUNDS = TRUMP_ORDER.length;
