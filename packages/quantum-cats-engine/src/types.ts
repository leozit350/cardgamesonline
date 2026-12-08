// Shared contracts for Quantum Cats. Engine, worker and web all build against these types.

import type { COLOURS, PlayerCount } from "./playerCounts";

export type Colour = (typeof COLOURS)[number];
/** Colour index into COLOURS (0 = red). */
export type ColourIdx = 0 | 1 | 2 | 3;

/** Board cell values: a seat number (>= 0) or one of these. */
export const EMPTY = -1;
export const NEUTRAL = -2;
export const BLOCKED = -3;

/** board[colour][number - 1]. */
export type Board = number[][];

export type Phase = "discard" | "predict" | "play" | "roundEnd" | "gameOver";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // uint32
}

export interface PlayerState {
  /** Own hand (card numbers), sorted ascending. */
  hand: number[];
  /** Card set aside this round (out of play), or null while still choosing. */
  setAside: number | null;
  prediction: number | null;
  tricksWon: number;
  /** Markers still on the personal board, by colour index. */
  markers: boolean[];
  score: number;
  roundScores: number[];
}

export interface TrickPlay {
  seat: number;
  card: number;
  colour: ColourIdx;
}

export interface TrickState {
  leader: number;
  plays: TrickPlay[];
}

export interface TrickResult {
  plays: TrickPlay[];
  winner: number;
}

export interface Paradox {
  seat: number;
  hand: number[];
}

export interface RoundSummary {
  round: number;
  tricks: number[];
  predictions: (number | null)[];
  /** Largest connected group of own tokens. */
  groups: number[];
  bonus: number[]; // bonus actually scored (0 when missed)
  paradox: number | null;
  scores: number[];
  totals: number[];
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  phase: Phase;
  startPlayer: number;
  /** Seat that must act in predict / play (unused in discard). */
  turn: number;
  board: Board;
  /** 2 players: the revealed centre cards (public). */
  centreRevealed: number[];
  /** 2 players: the unrevealed centre cards (hidden). */
  centreHidden: number[];
  players: PlayerState[];
  trick: TrickState | null;
  trickNo: number;
  lastTrick: TrickResult | null;
  paradox: Paradox | null;
  lastRound: RoundSummary | null;
  winners: number[] | null; // set at gameOver (several = shared win)
  rngState: number;
  version: number;
}

export type Action =
  | { type: "discard"; card: number }
  | { type: "predict"; n: number }
  | { type: "play"; card: number; colour: ColourIdx };

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "roundStart"; round: number; startPlayer: number; handSizes: number[]; centreRevealed: number[] }
  | { type: "discard"; seat: number }
  | { type: "predict"; seat: number; n: number }
  | { type: "play"; seat: number; card: number; colour: ColourIdx; lostMarker: ColourIdx | null }
  | ({ type: "trickEnd" } & TrickResult & { tricksWon: number[] })
  | ({ type: "paradox" } & Paradox)
  | ({ type: "roundEnd" } & RoundSummary)
  | { type: "gameOver"; totals: number[]; winners: number[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand; otherwise null. */
  hand: number[] | null;
  /** Has set a card aside this round. */
  discarded: boolean;
  /** Own set-aside card only. */
  setAside: number | null;
  prediction: number | null;
  tricksWon: number;
  markers: boolean[];
  score: number;
  roundScores: number[];
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  round: number;
  rounds: number;
  phase: Phase;
  startPlayer: number;
  turn: number;
  board: Board;
  centreRevealed: number[];
  seats: SeatView[];
  trick: TrickState | null;
  trickNo: number;
  tricksPerRound: number;
  lastTrick: TrickResult | null;
  paradox: Paradox | null;
  lastRound: RoundSummary | null;
  winners: number[] | null;
  version: number;
}
