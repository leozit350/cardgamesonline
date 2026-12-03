// Everything that depends on the number of players lives here. Add a count by extending
// `PlayerCount` and adding an entry to PLAYER_COUNT_RULES.

/** Supported player counts. (The rules summary says 2-6; with 2 players every offer must be called.) */
export type PlayerCount = 2 | 3 | 4 | 5 | 6;

export interface PlayerCountRules {
  /** Cards every player gets; `extraCards` seats (from a random starting seat) get one more when the deck does not divide evenly. */
  baseHand: number;
  extraCards: number;
}

const DECK = 64;
const rule = (n: number): PlayerCountRules => ({ baseHand: Math.floor(DECK / n), extraCards: DECK % n });

export const PLAYER_COUNT_RULES: Record<PlayerCount, PlayerCountRules> = { 2: rule(2), 3: rule(3), 4: rule(4), 5: rule(5), 6: rule(6) };

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = (Object.keys(PLAYER_COUNT_RULES) as string[])
  .map(Number)
  .sort((a, b) => a - b) as PlayerCount[];

export const MIN_PLAYERS = SUPPORTED_PLAYER_COUNTS[0];
export const MAX_PLAYERS = SUPPORTED_PLAYER_COUNTS[SUPPORTED_PLAYER_COUNTS.length - 1];
export const DEFAULT_PLAYERS: PlayerCount = 4;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return typeof n === "number" && Object.prototype.hasOwnProperty.call(PLAYER_COUNT_RULES, n);
}

/** Eight beetle kinds, 8 cards each. */
export const NUM_TYPES = 8;
export const CARDS_PER_TYPE = 8;
export const DECK_SIZE = NUM_TYPES * CARDS_PER_TYPE;
/** Four face-up cards of one kind lose the game. */
export const LOSE_AT = 4;
export const TYPE_NAMES = ["Rhino Beetle", "Stag Beetle", "Ladybird", "Firefly", "Scarab", "Weevil", "Tiger Beetle", "Longhorn"] as const;
