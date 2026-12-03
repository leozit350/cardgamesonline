// Shared contracts for Frame-0. Engine, worker and web all build against these types.

import type { PlayerCount } from "./playerCounts";

/** A card is just its value: values are unique within a game (1..maxCard). */
export type Card = number;

export type Phase = "play" | "roundEnd" | "gameOver";
/** "draw": the active player must draw; "place": they hold a drawn card and must place/discard it. */
export type Step = "draw" | "place";
export type DrawSource = "deck" | "discard";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  targetScore?: number; // default TARGET_SCORE
}

export interface PlayerState {
  /** Slot 0 = lowest position ... slot 9 = highest. Goal: strictly ascending. */
  frame: Card[];
  /** framePublic[i]: the card in slot i entered from the discard pile, so everyone knows it. */
  framePublic: boolean[];
  roundScores: number[]; // score of each finished round
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  phase: Phase;
  startSeat: number;
  turn: number; // seat on the clock
  step: Step;
  /** The card held between the two steps of a turn. */
  drawn: { card: Card; from: DrawSource } | null;
  deck: Card[]; // top of deck = last element
  discard: Card[]; // top of discard pile = last element
  players: PlayerState[];
  turnsThisRound: number; // completed turns
  rngState: number;
  /** Seat that called Frame-0 this round (null while playing or after a stalemate). */
  roundWinner: number | null;
  version: number; // incremented on every successful action
}

export type Action =
  | { type: "draw"; from: DrawSource }
  | { type: "place"; slot: number } // drawn card goes into slot; the slot's old card goes face up on the discard pile
  | { type: "discard" }; // only after a deck draw: the drawn card goes onto the discard pile

/** Events are public. Hidden information is omitted (null / absent). */
export type GameEvent =
  | { type: "roundStart"; round: number; startSeat: number; discardTop: Card; deckSize: number }
  | { type: "draw"; seat: number; from: DrawSource; card?: Card } // card only when drawn from the (public) discard pile
  | {
      type: "place";
      seat: number;
      slot: number;
      fromDiscard: boolean; // true: the placed card was drawn from the discard pile, so it is public
      card: Card | null; // placed value, only when public (fromDiscard)
      replaced: Card; // old slot card, always public: it goes face up on the discard pile
    }
  | { type: "discardDrawn"; seat: number; card: Card } // deck-drawn card goes face up on the discard pile
  | { type: "reshuffle"; deckSize: number }
  | { type: "frame0"; seat: number }
  | {
      type: "roundEnd";
      round: number;
      winner: number | null;
      reason: "frame0" | "stalemate";
      scores: number[];
      prefixLengths: number[];
      frames: Card[][]; // all frames, revealed at round end
    }
  | { type: "gameOver"; totals: number[]; winners: number[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

/** What one seat knows about another seat's frame slot. */
export interface SlotView {
  known: Card | null; // value if public, else null
}

export interface SeatView {
  seat: number;
  /** Own frame, or every frame once the round is over; otherwise null. */
  frame: Card[] | null;
  /** Opponents' slots (public knowledge only) while their frame is hidden; null when `frame` is set. */
  slots: SlotView[] | null;
  roundScores: number[];
  total: number;
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  targetScore: number;
  round: number;
  phase: Phase;
  startSeat: number;
  turn: number;
  step: Step;
  /** The card held mid-turn. `card` is null when it is a deck draw and the viewer is not the drawer. */
  drawn: { from: DrawSource; card: Card | null } | null;
  deckSize: number;
  discardTop: Card | null;
  discardCount: number;
  /** Last few discards, oldest first (top of pile last). */
  recentDiscards: Card[];
  seats: SeatView[];
  roundWinner: number | null;
  turnsThisRound: number;
  version: number;
}
