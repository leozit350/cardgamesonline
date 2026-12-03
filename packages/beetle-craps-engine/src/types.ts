// Shared contracts for Beetle Craps. Engine, worker and web all build against these types.
// A card is just its beetle kind, an integer 0..7 (see TYPE_NAMES); there are 8 of each in the 64-card deck.

import type { PlayerCount } from "./playerCounts";

export type Phase = "offer" | "respond" | "gameOver";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
}

/** One hop of the card: `from` hands it face down to `to` and names `claim`. */
export interface ChainStep {
  from: number;
  to: number;
  claim: number;
}

/** The face-down card travelling between players. */
export interface Transit {
  card: number;
  /** Seat that must now react (the "current actor"). */
  receiver: number;
  /** Seats that have looked at the card: the original offerer and every peeker. */
  seen: number[];
  /** The receiver has peeked and must now pass it on. */
  peeked: boolean;
  chain: ChainStep[];
}

/** A resolved card, public history (used for reading how often players lie). */
export interface RevealRec {
  card: number;
  chain: ChainStep[];
  caller: number;
  verdict: boolean; // true = "the claim is true"
  correct: boolean;
  taker: number;
}

export type LoseReason = "four" | "empty";

export interface GameState {
  config: GameConfig;
  /** "offer": `turn` picks a card and offers it. "respond": `turn` is the receiver. */
  phase: Phase;
  turn: number;
  hands: number[][]; // kinds, sorted ascending
  rows: number[][]; // rows[seat][kind] = face-up count
  transit: Transit | null;
  history: RevealRec[];
  loser: number | null;
  loseReason: LoseReason | null;
  /** Actions taken so far this game. */
  moves: number;
  rngState: number;
  version: number;
}

export type Action =
  | { type: "offer"; card: number; to: number; claim: number } // start of a turn
  | { type: "call"; verdict: boolean } // true = "the claim is true", false = "it is a lie"
  | { type: "peek" } // look at the card (then must pass)
  | { type: "pass"; to: number; claim: number }; // after peeking

export type GameEvent =
  | { type: "start"; first: number; handSizes: number[] }
  | { type: "offer"; from: number; to: number; claim: number }
  | { type: "peek"; seat: number }
  | { type: "pass"; from: number; to: number; claim: number }
  | { type: "reveal"; card: number; claim: number; passer: number; caller: number; verdict: boolean; correct: boolean; taker: number }
  | { type: "gameOver"; loser: number; reason: LoseReason };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand only. */
  hand: number[] | null;
  /** Face-up counts per kind. */
  row: number[];
}

export interface TransitView {
  /** Only for the seats that have looked at it. */
  card: number | null;
  receiver: number;
  /** The seat that passed it to the receiver (the one who made the latest claim). */
  holder: number;
  origin: number;
  claim: number;
  seen: number[];
  peeked: boolean;
  chain: ChainStep[];
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  phase: Phase;
  turn: number;
  seats: SeatView[];
  transit: TransitView | null;
  history: RevealRec[];
  loser: number | null;
  loseReason: LoseReason | null;
  moves: number;
  version: number;
}
