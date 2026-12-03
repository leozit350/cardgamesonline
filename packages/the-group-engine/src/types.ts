// Shared contracts for The Group. Engine, worker and web all build against these types.

import type { PlayerCount, SUITS } from "./playerCounts";

export type Suit = (typeof SUITS)[number];
export type CardSuit = Suit | "trump";

export interface Card {
  /** Stable id 0..39: suits in order (pink, blue, green, yellow) x values 1-9 = 0..35, trumps 36..39 (value 1-4). */
  id: number;
  suit: CardSuit;
  value: number;
}

export type Fact = "highest" | "lowest" | "only";

export type Phase = "draft" | "signal" | "play" | "missionEnd";
export type Mode = "campaign" | "free";
export type TaskStatus = "pending" | "done" | "failed";

export type Modifier =
  | { type: "noComm" } // nobody may communicate (and no distress signal)
  | { type: "ordered"; count: number } // the first `count` tasks of the offer carry order tokens 1..count
  | { type: "captainExtra" }; // the captain takes two tasks before the draft moves on

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  mode: Mode;
  mission: number; // campaign: first mission 1..30 (free play: ignored)
  targetDifficulty?: number; // free play: total task difficulty of the offer
}

export interface CardRef {
  suit: CardSuit;
  value: number;
}

/** Condition kinds + parameters. The evaluator in tasks.ts is generic over this union. */
export type TaskSpec =
  | { kind: "winCard"; card: CardRef }
  | { kind: "winCards"; cards: CardRef[] }
  | { kind: "winCardWith"; target: CardRef; using: CardRef } // win the trick holding `target` playing your own `using` card
  | { kind: "exactTricks"; n: number }
  | { kind: "atLeastTricks"; n: number }
  | { kind: "atMostTricks"; n: number }
  | { kind: "moreThanCaptain" } // the captain himself is compared with the next seat
  | { kind: "fewerThanCaptain" }
  | { kind: "mostTricks" }
  | { kind: "onlyLastTrick" }
  | { kind: "firstTrick" }
  | { kind: "lastTrick" }
  | { kind: "firstAndLast" }
  | { kind: "trickNumber"; k: number } // 1-based
  | { kind: "consecutive"; n: number }
  | { kind: "neverInRow" }
  | { kind: "noSuit"; suit: Suit }
  | { kind: "noValue"; value: number }
  | { kind: "suitCards"; suit: Suit; n: number }
  | { kind: "allOfValue"; value: number } // all four suit cards of this value (5-9)
  | { kind: "moreSuitThan"; a: Suit; b: Suit }
  | { kind: "exactTrumps"; n: number }
  | { kind: "winWithTrump"; n: number } // n tricks won with a trump as the winning card
  | { kind: "trickOdd" }
  | { kind: "trickBelow"; n: number }
  | { kind: "trickAbove"; n: number }
  | { kind: "winWithOne" }
  | { kind: "fullSuitsTrick" }
  | { kind: "noHighWin"; min: number };

export type TaskKind = TaskSpec["kind"];

export interface TaskDef {
  id: string;
  /** Short, player-perspective text. */
  text: string;
  /** Difficulty (1-5) per player count; a missing entry means the task is not used at that count. */
  difficulty: Partial<Record<PlayerCount, number>>;
  spec: TaskSpec;
}

export interface TaskInstance {
  id: string; // TaskDef.id
  owner: number | null; // null while it is still in the offer
  order?: number; // order token (1-based); tasks must be completed in ascending order
  status: TaskStatus;
}

export interface Play {
  seat: number;
  card: Card;
}

export interface TrickRecord {
  index: number; // 0-based
  leader: number;
  plays: Play[];
  winner: number;
}

export interface Communication {
  seat: number;
  card: Card;
  fact: Fact;
}

export type MissionEndReason = "allDone" | "taskFailed" | "outOfOrder" | "cardsPlayed";

export interface MissionResult {
  success: boolean;
  reason: MissionEndReason;
  failedTask: number | null; // index into tasks
  tricksPlayed: number;
}

export interface SignalState {
  step: "vote" | "pass" | "done";
  /** Distress signal was called this mission. */
  used: boolean;
  calledBy: number | null;
  /** Per seat: card id chosen to pass (null = not chosen yet). Hidden from others. */
  picks: (number | null)[];
  /** Per seat: card id received after the exchange (null before). */
  received: (number | null)[];
}

export interface GameState {
  config: GameConfig;
  mission: number; // campaign mission number (free play: 1)
  attempt: number; // 1 = first try of this mission
  completed: number; // missions won so far
  campaignComplete: boolean;
  phase: Phase;
  modifiers: Modifier[];
  target: number; // difficulty target of the offer
  captain: number;
  turn: number; // seat on the clock; -1 while several seats act (signal pass step)
  leader: number; // leader of the current trick
  draftExtra: boolean; // captain still owes a second consecutive pick (captainExtra modifier)
  hands: Card[][]; // sorted
  tasks: TaskInstance[];
  signal: SignalState | null;
  commUsed: boolean[];
  comms: Communication[]; // public; the card stays in hand until played
  trick: Play[]; // current trick
  tricks: TrickRecord[]; // finished tricks
  totalTricks: number;
  result: MissionResult | null;
  rngState: number;
  version: number; // incremented on every successful action
}

export type Action =
  | { type: "takeTask"; taskIndex: number } // index into GameState.tasks of an unowned task
  | { type: "callSignal" }
  | { type: "skipSignal" }
  | { type: "passCard"; cardId: number }
  | { type: "communicate"; cardId: number; fact: Fact }
  | { type: "play"; cardId: number };

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "missionStart"; mission: number; attempt: number; captain: number; handSizes: number[]; modifiers: Modifier[]; target: number; totalTricks: number }
  | { type: "taskOffer"; tasks: { id: string; order?: number }[] }
  | { type: "taskTaken"; seat: number; taskIndex: number; id: string }
  | { type: "signalCalled"; seat: number }
  | { type: "signalSkipped"; seat: number }
  | { type: "cardPassed"; seat: number } // identity hidden
  | { type: "signalDone" }
  | { type: "communicate"; seat: number; card: Card; fact: Fact }
  | { type: "play"; seat: number; card: Card; handIndex: number }
  | { type: "trickWon"; winner: number; index: number; plays: Play[] }
  | { type: "taskDone"; taskIndex: number; id: string; owner: number }
  | { type: "taskFailed"; taskIndex: number; id: string; owner: number; outOfOrder?: boolean }
  | ({ type: "missionEnd" } & MissionResult & { mission: number; campaignComplete: boolean });

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface CommView {
  seat: number;
  card: Card;
  fact: Fact;
  played: boolean;
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand, or every hand once the mission is over; otherwise null. */
  hand: Card[] | null;
  commUsed: boolean;
  /** This seat's public communication, if made. */
  communication: CommView | null;
  /** Signal pass step: this seat has chosen its card. */
  picked: boolean;
}

export interface SignalView {
  step: "vote" | "pass" | "done";
  used: boolean;
  calledBy: number | null;
  /** Own pass: card chosen / card received (own view only). */
  sent: Card | null;
  sentTo: number | null;
  received: Card | null;
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  mode: Mode;
  mission: number;
  attempt: number;
  completed: number;
  campaignComplete: boolean;
  target: number;
  modifiers: Modifier[];
  phase: Phase;
  captain: number;
  turn: number;
  leader: number;
  totalTricks: number;
  tricks: TrickRecord[];
  trick: Play[];
  seats: SeatView[];
  tasks: TaskInstance[];
  comms: CommView[];
  signal: SignalView | null;
  result: MissionResult | null;
  version: number;
}
