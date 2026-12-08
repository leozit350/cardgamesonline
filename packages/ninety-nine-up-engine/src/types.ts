// Shared contracts for Ninety-Nine Up. Engine, worker and web all build against these types.
// Cards are integer codes (see playerCounts.ts): 0..10 numbers, MINUS_TEN, REVERSE, PLAY_TWO, NINETY_NINE.

import type { Mode, PlayerCount } from "./playerCounts";

export type Phase = "play" | "roundEnd" | "gameOver";
export type Dir = 1 | -1;

export interface GameConfig {
  numPlayers: PlayerCount;
  mode: Mode;
  seed: number; // uint32
}

/** One card played face up (public). */
export interface PlayRec {
  seat: number;
  card: number;
  before: number;
  after: number;
}

export interface BustRec {
  seat: number;
  total: number;
  /** Tokens left after the bust (tokens mode). */
  tokens: number;
  eliminated: boolean;
}

export interface GameState {
  config: GameConfig;
  phase: Phase;
  round: number;
  dealer: number;
  turn: number;
  dir: Dir;
  total: number;
  /** Cards the player on turn still has to play this turn (1, or 2 after a Play Two). */
  pending: number;
  /** This turn began under a Play Two obligation (a Reverse then passes the obligation on). */
  forced: boolean;
  /** Tokens mode: who starts the next round (set when a round ends). */
  nextFirst: number;
  hands: number[][];
  deck: number[];
  discard: number[]; // top = last
  tokens: number[];
  alive: boolean[];
  /** Last plays (most recent last), capped. */
  recent: PlayRec[];
  lastBust: BustRec | null;
  winner: number | null;
  turnsThisRound: number;
  moves: number;
  rngState: number;
  version: number;
}

export type Action = { type: "play"; card: number } | { type: "swap" };

export type GameEvent =
  | { type: "start"; round: number; dealer: number; first: number }
  | { type: "play"; seat: number; card: number; before: number; after: number; dir: Dir; next: number; pending: number }
  | { type: "draw"; seat: number; count: number }
  | { type: "reshuffle"; deckCount: number }
  | { type: "swap"; seat: number }
  | { type: "bust"; seat: number; total: number; tokens: number; eliminated: boolean }
  | { type: "roundEnd"; round: number }
  | { type: "gameOver"; winner: number };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  tokens: number;
  alive: boolean;
}

export interface PlayerView {
  viewer: number | null;
  numPlayers: PlayerCount;
  mode: Mode;
  phase: Phase;
  round: number;
  dealer: number;
  turn: number;
  dir: Dir;
  total: number;
  pending: number;
  forced: boolean;
  /** Own hand (sorted), null for spectators. */
  hand: number[] | null;
  seats: SeatView[];
  discardTop: number | null;
  discardCount: number;
  deckCount: number;
  /** Count of each card code in the discard pile (public: every card was played face up). */
  discardCounts: number[];
  recent: PlayRec[];
  lastBust: BustRec | null;
  winner: number | null;
  turnsThisRound: number;
  moves: number;
  version: number;
}
