// Shared contracts for The Wolf in the Forest. Engine, worker and web all build against these types.

import type { PlayerCount, SUITS } from "./playerCounts";

export type Suit = (typeof SUITS)[number];
export interface Card {
  suit: Suit;
  rank: number; // 1..11
}

export type Phase = "play" | "roundEnd" | "gameOver";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  targetScore?: number; // default TARGET_SCORE
}

export interface PlayerState {
  /** Own hand, sorted by suit then rank. */
  hand: Card[];
  tricksWon: number;
  /** Points from won sevens this round. */
  sevenPoints: number;
  /** Cards publicly known to be in this hand (decree cards taken with a Magpie and not yet played). */
  known: Card[];
  score: number;
  roundScores: number[];
}

export interface TrickPlay {
  seat: number;
  card: Card;
}

export interface TrickState {
  leader: number;
  plays: TrickPlay[];
}

/** A power waiting for its player's decision. */
export type Pending = { kind: "swap"; seat: number } | { kind: "bury"; seat: number };

export interface TrickResult {
  plays: TrickPlay[];
  winner: number;
  sevens: number; // points scored by the winner for sevens in the trick
  owlActive: boolean; // a lone 9 acted as trump
  nextLeader: number;
}

export interface RoundSummary {
  round: number;
  tricks: number[];
  trickPoints: number[];
  sevenPoints: number[];
  scores: number[]; // points this round (trickPoints + sevenPoints)
  totals: number[]; // cumulative after this round
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  phase: Phase;
  dealer: number;
  turn: number; // seat that must act (play, or resolve a pending power)
  decree: Card;
  /** Draw pile, top = last element. Hidden. */
  pile: Card[];
  players: PlayerState[];
  trick: TrickState | null;
  pending: Pending | null;
  trickNo: number; // completed tricks this round
  /** Every card played this round, in order (public). */
  played: Card[];
  lastTrick: TrickResult | null;
  lastRound: RoundSummary | null;
  winner: number | null; // set at gameOver
  rngState: number;
  version: number; // incremented on every successful action
}

export type Action =
  | { type: "play"; card: Card }
  | { type: "swap"; card: Card | null } // Magpie: swap a hand card with the decree card, or null to keep the decree
  | { type: "bury"; card: Card }; // Mole: put a hand card on the bottom of the draw pile

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "roundStart"; round: number; dealer: number; leader: number; decree: Card; pileSize: number; handSizes: number[] }
  | { type: "play"; seat: number; card: Card }
  | { type: "swap"; seat: number; put: Card | null; took: Card | null; decree: Card } // put = hand card that became the decree
  | { type: "draw"; seat: number } // Mole: drew the top card of the pile (private)
  | { type: "bury"; seat: number } // Mole: put a card under the pile (private)
  | ({ type: "trickEnd" } & TrickResult & { tricksWon: number[] })
  | ({ type: "roundEnd" } & RoundSummary)
  | { type: "gameOver"; totals: number[]; winner: number };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand; otherwise null. */
  hand: Card[] | null;
  tricksWon: number;
  sevenPoints: number;
  known: Card[];
  score: number;
  roundScores: number[];
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  targetScore: number;
  round: number;
  phase: Phase;
  dealer: number;
  turn: number;
  decree: Card;
  pileSize: number;
  seats: SeatView[];
  trick: TrickState | null;
  pending: Pending | null;
  trickNo: number;
  played: Card[];
  lastTrick: TrickResult | null;
  lastRound: RoundSummary | null;
  winner: number | null;
  version: number;
}
