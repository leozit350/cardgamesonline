// Star Traders is strictly a two-player game; the table keeps the same shape as the other engines.

/** Supported player counts. */
export type PlayerCount = 2;

export const PLAYER_COUNT_RULES: Record<PlayerCount, Record<string, never>> = { 2: {} };

export const SUPPORTED_PLAYER_COUNTS: readonly PlayerCount[] = [2];
export const MIN_PLAYERS: PlayerCount = 2;
export const MAX_PLAYERS: PlayerCount = 2;
export const DEFAULT_PLAYERS: PlayerCount = 2;

export function isPlayerCount(n: unknown): n is PlayerCount {
  return n === 2;
}
