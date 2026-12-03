// Shared contracts for Prediction. Engine, worker and web all build against these types.
// Cards are integers 0..59: 0..55 = suit*14 + (rank-1) (suits 0..3, ranks 1..14), 56 Wisp, 57 Echo, 58 Titan, 59 Drifter.

import type { PlayerCount } from "./playerCounts";

export type Phase = "bet" | "play" | "roundEnd" | "gameOver";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
}

export interface TrickPlay {
  seat: number;
  card: number;
  /** Announced lead suit (only when a Wisp or Drifter leads). */
  suit?: number;
}

export interface Trick {
  leader: number;
  plays: TrickPlay[];
  /** Suit to follow; null until the leader has played. */
  leadSuit: number | null;
}

export interface RoundRow {
  seat: number;
  bet: number;
  betCards: number[];
  tricks: number;
  fulfilled: boolean;
  /** Held only the Echo on the last lead: scores 0 this round. */
  forfeit: boolean;
  trickPoints: number;
  bonus: number;
  total: number;
}

export interface RoundSummary {
  round: number;
  trump: number;
  rows: RoundRow[];
  scores: number[]; // cumulative after this round
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  phase: Phase;
  dealer: number;
  trump: number;
  turn: number; // seat on the clock
  hands: number[][]; // sorted ascending
  betCards: number[][]; // set aside face down, hidden
  bets: (number | null)[]; // hidden sum of the set-aside suit values
  /** Bets everyone may see (the leaders' bets, once all leaders have bet; everyone's at round end). */
  publicBets: (number | null)[];
  betOrder: number[];
  leaders: number[];
  trick: Trick | null;
  trickNo: number;
  tricksWon: number[];
  forfeit: boolean[];
  /** voids[seat][suit]: the seat failed to follow that suit earlier this round (public knowledge). */
  voids: boolean[][];
  /** Cards played in finished tricks this round (public). */
  played: number[];
  scores: number[];
  fulfilled: number[]; // rounds with an exact prediction
  roundScores: number[][]; // [seat][round]
  lastRound: RoundSummary | null;
  winners: number[] | null;
  turnsThisRound: number; // actions taken this round
  rngState: number;
  version: number;
}

export type Action =
  | { type: "bet"; cards: number[] } // exactly betCards suited cards from the hand
  | { type: "play"; card: number; suit?: number }; // suit: lead suit announced with a Wisp or Drifter

export type GameEvent =
  | { type: "roundStart"; round: number; dealer: number; trump: number; handSizes: number[]; betCount: number; leaders: number[]; betOrder: number[] }
  | { type: "bet"; seat: number; count: number; indices: number[] } // indices into the sorted hand before removal
  | { type: "reveal"; bets: { seat: number; value: number }[] }
  | { type: "play"; seat: number; card: number; suit?: number; handIndex: number }
  | { type: "forfeit"; seat: number; card: number }
  | { type: "trickEnd"; winner: number; plays: TrickPlay[]; trickNo: number }
  | ({ type: "roundEnd" } & RoundSummary)
  | { type: "gameOver"; scores: number[]; winners: number[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand only. */
  hand: number[] | null;
  betDone: boolean;
  /** Own bet; the leaders' bets once revealed; everyone's from round end. */
  bet: number | null;
  /** Own set-aside cards, or everyone's from round end. */
  betCards: number[] | null;
  tricksWon: number;
  forfeit: boolean;
  score: number;
  fulfilled: number;
  roundScores: number[];
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  rounds: number;
  round: number;
  phase: Phase;
  dealer: number;
  trump: number;
  turn: number;
  betCount: number;
  bonus: number;
  betOrder: number[];
  leaders: number[];
  seats: SeatView[];
  trick: Trick | null;
  trickNo: number;
  tricksTotal: number; // tricks in this round
  voids: boolean[][];
  played: number[];
  lastRound: RoundSummary | null;
  winners: number[] | null;
  turnsThisRound: number;
  version: number;
}
