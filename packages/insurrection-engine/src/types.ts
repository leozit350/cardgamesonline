// Shared contracts for Insurrection. Engine, worker and web all build against these types.
// Roles are integers 0..4 (see ROLE_NAMES in rules.ts); the court deck holds 3 of each.

import type { PlayerCount } from "./playerCounts";

export type Role = number;

export type Phase = "action" | "window" | "lose" | "exchange" | "gameOver";

export type ActionKind = "income" | "aid" | "overthrow" | "tax" | "assassinate" | "steal" | "exchange";

/** What the open response window is about. */
export type WindowStage = "challengeAction" | "block" | "challengeBlock";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // uint32
}

export interface PlayerState {
  /** Face-down influence cards (hidden). */
  cards: Role[];
  /** Face-up (lost) cards, public. */
  revealed: Role[];
  coins: number;
}

/** What to do once a pending influence loss has been resolved. */
export type Resume = "toBlock" | "execute" | "end";

export interface Pending {
  actor: number;
  kind: ActionKind;
  target: number | null;
  /** Role claimed by the action itself (null for income, aid, overthrow). */
  claim: Role | null;
  /** Coins the actor paid when declaring (assassinate 3, overthrow 7). */
  cost: number;
  stage: WindowStage | null;
  blocker: number | null;
  blockRole: Role | null;
  /** Seats that may respond in the current window. */
  eligible: number[];
  /** Seats that already allowed. */
  passed: number[];
  /** Seat that must choose a card to lose (phase "lose"). */
  loser: number | null;
  resume: Resume | null;
  /** The two cards drawn by the Envoy (phase "exchange"), hidden. */
  drawn: Role[];
}

export type GameEvent =
  | { type: "start"; first: number; coins: number[]; influence: number }
  | { type: "turn"; seat: number }
  | { type: "action"; seat: number; kind: ActionKind; target: number | null; claim: Role | null; cost: number }
  | { type: "coins"; seat: number; delta: number; other: number | null } // other = the seat the coins came from / went to (null = treasury)
  | { type: "challenge"; challenger: number; claimer: number; role: Role; context: "action" | "block" }
  | { type: "proven"; seat: number; role: Role } // claimer showed the card; it is shuffled into the deck and replaced
  | { type: "failed"; seat: number; role: Role } // claimer could not show the card
  | { type: "block"; seat: number; role: Role; against: number }
  | { type: "allowed"; stage: WindowStage } // window closed with no objection
  | { type: "fail"; kind: ActionKind; reason: "challenged" | "blocked" | "nobody" }
  | { type: "lose"; seat: number; role: Role }
  | { type: "exchangeDraw"; seat: number }
  | { type: "exchangeDone"; seat: number }
  | { type: "eliminated"; seat: number; coins: number }
  | { type: "gameOver"; winner: number };

export type Action =
  | { type: "act"; kind: ActionKind; target?: number }
  | { type: "challenge" }
  | { type: "block"; role: Role }
  | { type: "allow" }
  | { type: "windowTimeout" } // server/solo: closes the open window; every seat that has not answered counts as allowing
  | { type: "lose"; card: number } // index into the face-down cards
  | { type: "keep"; keep: number[] }; // exchange: indices into [...hand, ...drawn]

export interface GameState {
  config: GameConfig;
  phase: Phase;
  turn: number;
  players: PlayerState[];
  deck: Role[];
  pending: Pending | null;
  winner: number | null;
  /** Public history (capped). */
  log: GameEvent[];
  turnNo: number;
  /** state.version at which the current response-window stage opened (the server accepts window answers from clients at or after it). */
  stageVersion: number;
  rngState: number;
  version: number;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  coins: number;
  /** Face-down cards left (own cards are in `hand`). */
  cardCount: number;
  revealed: Role[];
  alive: boolean;
  /** Own face-down cards only. */
  hand: Role[] | null;
}

export interface PendingView {
  actor: number;
  kind: ActionKind;
  target: number | null;
  claim: Role | null;
  cost: number;
  stage: WindowStage | null;
  blocker: number | null;
  blockRole: Role | null;
  eligible: number[];
  passed: number[];
  loser: number | null;
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  phase: Phase;
  turn: number;
  turnNo: number;
  seats: SeatView[];
  deckCount: number;
  pending: PendingView | null;
  /** The seat on the turn holds 10+ coins and must overthrow. */
  mustOverthrow: boolean;
  /** During phase "exchange", for the actor only: own cards followed by the two drawn ones. */
  exchangeCards: Role[] | null;
  winner: number | null;
  log: GameEvent[];
  version: number;
}
