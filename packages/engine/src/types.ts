// Shared contracts for Pick & Play. Engine, worker and web all build against
// these types. Change them only deliberately: all three packages depend on them.

import type { PlayerCount } from "./playerCounts";

/** A physical card. `a` < `b` always; the card is identified by `id`. */
export interface Card {
  id: number; // 0..44, stable for the whole game
  a: number; // lower value, 1..10
  b: number; // higher value, 1..10
}

/** A card as held in a hand or lying in a show: which value faces "up". */
export interface HeldCard {
  card: Card;
  flipped: boolean; // false => top value is card.a, true => top value is card.b
}

export const topValue = (h: HeldCard): number => (h.flipped ? h.card.b : h.card.a);
export const bottomValue = (h: HeldCard): number => (h.flipped ? h.card.a : h.card.b);

export type ShowKind = "set" | "run";

export interface ActiveShow {
  owner: number; // seat index
  cards: HeldCard[]; // in hand order, left to right
  kind: ShowKind;
}

export type Phase =
  | "flip" // round start: every player decides whether to flip whole hand
  | "play" // normal turns
  | "roundEnd" // round scored, waiting for next round to start
  | "gameOver";

export interface PlayerState {
  hand: HeldCard[];
  /** For each hand slot, true if the card's identity and orientation are public
   * (it was scouted from a public show). Same length as hand. */
  handPublic: boolean[];
  captured: number; // cards taken by beating shows (1 pt each)
  scoutTokens: number; // tokens received when others scouted from your show (1 pt each)
  scoutShowAvailable: boolean; // Scout & Show still usable this round (scoutShowUses > 0)
  scoutShowUses: number; // remaining Scout & Show uses this round (1 for 3-5 players, 0 for 2)
  /** Remaining scout chips. Only meaningful when the variant limits scouting (2 players); 0 otherwise. */
  scoutChips: number;
  flipDecided: boolean; // during "flip" phase
  roundScores: number[]; // score of each finished round
}

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  totalRounds: number; // PLAYER_COUNT_RULES[n].rounds
  phase: Phase;
  startSeat: number; // who starts this round
  turn: number; // seat whose turn it is (meaningful in "play")
  /** Round ends when the turn would return to active.owner. */
  active: ActiveShow | null;
  players: PlayerState[];
  rngState: number;
  /** Set when phase is roundEnd/gameOver: seat that ended the round (exempt from hand penalty). */
  roundEnder: number | null;
  /** Monotonic counter, incremented on every successful action. */
  version: number;
  /** Ids of cards captured this round (they were shown in public, then left the game). Absent in games saved before this field existed. */
  capturedIds?: number[];
}

// ---------------------------------------------------------------- actions

export type Action =
  | { type: "flipHand"; flip: boolean } // phase "flip"
  | { type: "show"; start: number; end: number } // inclusive hand indices, contiguous
  | {
      type: "scout";
      fromEnd: "left" | "right"; // which end of the active show
      flip: boolean; // flip the taken card before inserting
      insertAt: number; // 0..hand.length (index in the hand after insertion)
    }
  | {
      type: "scoutShow"; // uses the Scout & Show option: scout, then show immediately
      fromEnd: "left" | "right";
      flip: boolean;
      insertAt: number;
      start: number; // show indices refer to the hand AFTER the scouted card was inserted
      end: number;
    };

// ---------------------------------------------------------------- events
// Events describe what happened in a way every observer may see. The UI
// animates them, so they must carry hand positions ("where cards were pulled from").

export type GameEvent =
  | { type: "roundStart"; round: number; startSeat: number; handSizes: number[] }
  | { type: "handFlipped"; seat: number; flipped: boolean }
  | {
      type: "show";
      seat: number;
      start: number; // hand indices the cards were taken from (before removal)
      end: number;
      cards: HeldCard[];
      kind: ShowKind;
      captured: number; // number of cards captured from the previous show
      previousOwner: number | null;
    }
  | {
      type: "scout";
      seat: number;
      fromOwner: number; // owner of the show it came from (gets a token)
      fromEnd: "left" | "right";
      card: Card;
      flipped: boolean; // orientation after insertion
      insertAt: number;
      usedScoutShow: boolean;
    }
  | {
      type: "roundEnd";
      round: number;
      ender: number;
      reason: "emptyHand" | "unbeaten";
      scores: number[]; // this round's scores per seat
      breakdown: { captured: number; tokens: number; handPenalty: number; chips: number }[];
    }
  | { type: "gameOver"; totals: number[]; winners: number[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

// ---------------------------------------------------------------- views
// What one seat is allowed to know. Opponents' hands are card backs only,
// except for slots whose card is public (scouted from a show).

export interface OpponentHandSlot {
  known: HeldCard | null; // non-null only if handPublic[i]
}

export interface SeatView {
  seat: number;
  handSize: number;
  hand: HeldCard[] | null; // only for the viewer's own seat
  opponentSlots: OpponentHandSlot[] | null; // for other seats
  captured: number;
  scoutTokens: number;
  scoutShowAvailable: boolean;
  scoutShowUses: number;
  scoutChips: number; // unspent scout chips (limited-scout variant only; scores 1 each at round end)
  flipDecided: boolean;
  roundScores: number[];
  total: number;
}

export interface PlayerView {
  viewer: number | null; // null for spectators
  numPlayers: number;
  /** True in the 2-player variant: scouting costs chips (see SeatView.scoutChips), scouting gives the
   * show owner no token, and the same player keeps moving until they Show. */
  limitedScouts: boolean;
  round: number;
  totalRounds: number;
  phase: Phase;
  startSeat: number;
  turn: number;
  active: ActiveShow | null;
  seats: SeatView[];
  roundEnder: number | null;
  version: number;
  /** Ids of cards captured this round (public: they were face up in a show). Absent for games saved before this field. */
  capturedIds?: number[];
}
