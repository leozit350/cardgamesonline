// Shared contracts for Frame-0. Engine, worker and web all build against these types.

import type { PlayerCount } from "./playerCounts";

/** A card is just its value: values are unique within a game (1..maxCard). */
export type Card = number;

export type Phase = "play" | "roundEnd" | "gameOver";
/** "draw": the active player must draw (or call, if their frame is in order); "place": they hold a drawn card and must place/discard it;
 * "call": their frame is strictly ascending after placing, so they choose between calling Frame-0 and passing the turn. */
export type Step = "draw" | "place" | "call";
export type DrawSource = "deck" | "discard";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  targetScore?: number; // default TARGET_SCORE
}

export interface PlayerState {
  /** Slot 0 = lowest position ... slot 9 = highest. Goal: strictly ascending. */
  frame: Card[];
  roundScores: number[]; // score of each finished round
  /** Public knowledge about the frame: a card put in a slot straight from the discard pile is known to everybody until that slot is
   * replaced again (then null). Absent on states saved before this field existed. */
  shown?: (Card | null)[];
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
  /** True once the deck is a turned-over discard pile (its order was public). Absent on older saves. */
  deckFlipped?: boolean;
  rngState: number;
  /** Seat that called Frame-0 this round (null while playing or after a stalemate). */
  roundWinner: number | null;
  version: number; // incremented on every successful action
}

export type Action =
  | { type: "draw"; from: DrawSource }
  | { type: "place"; slot: number } // drawn card goes into slot; the slot's old card goes face up on the discard pile
  | { type: "call" } // Frame-0! Only while the actor's own frame is strictly ascending (step "call", or step "draw")
  | { type: "pass" } // step "call" only: decline to call and end the turn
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
  | { type: "pass"; seat: number } // the seat had an ascending frame and chose to keep playing (nothing else is revealed)
  | { type: "frame0"; seat: number }
  | {
      type: "roundEnd";
      round: number;
      winner: number | null;
      reason: "frame0" | "stalemate";
      scores: number[];
      prefixLengths: number[];
      bonus: number[]; // run bonus per seat (only the caller can have one); already included in scores
      frames: Card[][]; // all frames, revealed at round end
    }
  | { type: "gameOver"; totals: number[]; winners: number[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  /** Own frame, or every frame once the round is over; otherwise null (opponents' frames are never visible during play). */
  frame: Card[] | null;
  /** Slots whose card everybody knows (taken face up from the discard pile and not replaced since); null = hidden. */
  known?: (Card | null)[];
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
  /** The whole face-up discard pile, oldest first (public information; lets bots count cards exactly). */
  discardPile?: Card[];
  /** Only while the deck is a turned-over discard pile: its remaining cards in draw order (next card first). Every card was seen
   * face up, so a player with perfect memory knows it; the human UI does not show it. Absent otherwise. */
  flippedDeck?: Card[];
  seats: SeatView[];
  roundWinner: number | null;
  turnsThisRound: number;
  version: number;
}
