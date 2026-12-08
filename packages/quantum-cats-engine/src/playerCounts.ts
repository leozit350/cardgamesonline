// Everything that depends on the number of players lives here.

/** Supported player counts. */
export type PlayerCount = 2 | 3 | 4 | 5;

export interface PlayerCountRules {
  /** Cards in play are numbered 1..maxNumber (five copies of each). */
  maxNumber: number;
  /** Cards dealt to each player. */
  dealSize: number;
  /** Cards dealt to the centre pile (2 players only). */
  centre: number;
  /** Tricks per round (hand minus the card set aside minus the card left unused). */
  tricks: number;
  /** Allowed predictions; null = no prediction (2 players). */
  predictions: readonly number[] | null;
}

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = {
  2: { maxNumber: 5, dealSize: 10, centre: 5, tricks: 8, predictions: null },
  3: { maxNumber: 6, dealSize: 10, centre: 0, tricks: 8, predictions: [1, 3, 4] },
  // ASSUMPTION (documented in DESIGN.md): 4 and 5 players predict 0-4.
  4: { maxNumber: 8, dealSize: 10, centre: 0, tricks: 8, predictions: [0, 1, 2, 3, 4] },
  5: { maxNumber: 9, dealSize: 9, centre: 0, tricks: 7, predictions: [0, 1, 2, 3, 4] },
};

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = [2, 3, 4, 5];
export const MIN_PLAYERS: PlayerCount = 2;
export const MAX_PLAYERS: PlayerCount = 5;
export const DEFAULT_PLAYERS: PlayerCount = 4;

/** Colours, in board row order (top to bottom). Red is trump. */
export const COLOURS = ["red", "blue", "yellow", "green"] as const;
export const RED = 0;
/** Number columns on the shared board. */
export const BOARD_COLS = 9;
export const COPIES = 5;
/** 2 players: centre cards revealed for neutral tokens. */
export const CENTRE_REVEAL = 3;
/** 2 players: winning at most this many tricks earns the bonus. */
export const TWO_PLAYER_BONUS_MAX = 4;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return n === 2 || n === 3 || n === 4 || n === 5;
}

export function rulesFor(n: PlayerCount): PlayerCountRules {
  return PLAYER_COUNT_RULES[n];
}
