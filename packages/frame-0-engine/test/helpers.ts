import type { GameState } from "../src";

/** Build a state in the draw step for custom setups (frames, deck, discard are replaced). */
export function withState(s: GameState, patch: Partial<GameState>): GameState {
  return { ...JSON.parse(JSON.stringify(s)), ...patch };
}

export const ASC = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
