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

export type Phase = "draft" | "signal" | "predict" | "play" | "missionEnd";
export type Mode = "campaign" | "free";
export type TaskStatus = "pending" | "done" | "failed";

export type Modifier =
  | { type: "noComm" } // nobody may communicate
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
  // specific cards
  | { kind: "winCard"; card: CardRef }
  | { kind: "winCards"; cards: CardRef[] }
  | { kind: "winCardWith"; target: CardRef; using: CardRef } // win the trick holding `target` playing your own `using` card
  | { kind: "winCardWithTrump"; target: CardRef } // win the trick holding `target` with a trump as the winning card
  | { kind: "winValueWith"; target: number; using: number } // win a colour card of value `target` while your colour card of value `using` wins the trick
  | { kind: "trickWithValue"; value: number } // win a trick with a colour card of this value as the winning card
  | { kind: "winCardLast"; card: CardRef } // win this card in the very last trick
  // card counts
  | { kind: "valueCount"; value: number; cmp: "atLeast" | "exactly"; n: number } // colour cards of this value
  | { kind: "allOfValue"; value: number } // all four colour cards of this value
  | { kind: "suitCards"; suit: Suit; n: number } // at least n cards of the colour
  | { kind: "suitExact"; parts: { suit: Suit; n: number }[] } // exactly n cards of each listed colour
  | { kind: "eachSuit" } // at least one card of every colour
  | { kind: "wholeSuit" } // all nine cards of some colour
  | { kind: "noSuit"; suit: Suit }
  | { kind: "noSuits"; suits: Suit[] }
  | { kind: "noValue"; value: number } // colour cards only
  | { kind: "noValues"; values: number[] } // colour cards only
  | { kind: "moreSuitThan"; a: Suit; b: Suit }
  | { kind: "equalSuits"; a: Suit; b: Suit } // equal counts overall, at least one each
  | { kind: "equalSuitsTrick"; a: Suit; b: Suit } // one trick with equal counts, at least one each
  // trumps
  | { kind: "exactTrumps"; n: number }
  | { kind: "onlyTrumps"; values: number[] } // win exactly these trumps and no other
  | { kind: "winWithTrump"; n: number } // n tricks won with a trump as the winning card
  // trick counts and comparisons
  | { kind: "exactTricks"; n: number }
  | { kind: "atLeastTricks"; n: number }
  | { kind: "atMostTricks"; n: number }
  | { kind: "moreThanCaptain" } // captain-comparison tasks are never taken by the captain
  | { kind: "fewerThanCaptain" }
  | { kind: "sameAsCaptain" }
  | { kind: "mostTricks" } // more than every other player
  | { kind: "fewestTricks" } // fewer than every other player
  | { kind: "moreThanOthers" } // more than all the others together
  | { kind: "predict"; hidden: boolean } // announce the exact number of tricks (hidden: kept secret until the end)
  // timing
  | { kind: "onlyFirstTrick" }
  | { kind: "onlyLastTrick" }
  | { kind: "firstTrick" }
  | { kind: "firstTricks"; k: number }
  | { kind: "lastTrick" }
  | { kind: "firstAndLast" }
  | { kind: "trickNumber"; k: number } // 1-based
  | { kind: "noneOfFirst"; k: number }
  | { kind: "consecutive"; n: number } // a run of at least n
  | { kind: "exactRun"; n: number } // a run of exactly n
  | { kind: "neverInRow" }
  | { kind: "neverLead"; suits: Suit[] }
  // trick contents
  | { kind: "trickOdd" }
  | { kind: "trickEven" }
  | { kind: "trickBelow"; n: number } // colour-only trick, total below n
  | { kind: "trickAbove"; n: number }
  | { kind: "trickRange"; min: number; max: number }
  | { kind: "trickAllAbove"; n: number } // every card above n
  | { kind: "trickAllBelow"; n: number }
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
  /** Predict tasks: the owner's announced number of tricks (null/absent until entered). */
  prediction?: number | null;
  /** View only: a prediction has been entered (the number itself may be hidden). */
  predicted?: boolean;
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
  /** Tricks completed when it was announced (bots avoid playing the card right after revealing it). */
  at?: number;
}

export type MissionEndReason = "allDone" | "taskFailed" | "outOfOrder" | "cardsPlayed";

export interface MissionResult {
  success: boolean;
  reason: MissionEndReason;
  failedTask: number | null; // index into tasks
  tricksPlayed: number;
  /** Attempts written into the logbook for a won mission: tries used, +1 when the distress signal was used. */
  attempts?: number;
}

export type SignalDirection = "left" | "right";
export type SignalChoice = "none" | SignalDirection;

export interface SignalState {
  /** vote: seats decide in turn order; pass: everyone picks a card; done: cards exchanged. */
  step: "vote" | "pass" | "done";
  /** Seats that have voted so far (seat -> choice); a single "none" ends the vote. */
  votes: (SignalChoice | null)[];
  /** Pass direction once the vote was unanimous (left = to the next seat clockwise). */
  direction: SignalDirection | null;
  /** The signal was agreed on this attempt. */
  used: boolean;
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
  /** Fewer tasks than players: a player may pass during the draft (all tasks must still be taken after one round). */
  passAllowed: boolean;
  /** The distress signal token is active for this mission (stays active over retries; costs +1 attempt in the record). */
  signalActive: boolean;
  hands: Card[][]; // sorted
  tasks: TaskInstance[];
  signal: SignalState | null;
  commUsed: boolean[];
  /** Reveal window: seats that must still communicate or pass before the leader may lead (missing in old saves = no window). */
  revealPending?: number[];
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
  | { type: "passTask" } // draft with fewer tasks than players only
  | { type: "signalVote"; choice: SignalChoice } // vote on the distress signal (left/right = pass direction, none = no signal)
  | { type: "passCard"; cardId: number }
  | { type: "predict"; taskIndex: number; n: number } // enter the number of tricks for your predict task
  | { type: "communicate"; cardId: number; fact: Fact }
  | { type: "passReveal" } // decline to reveal before this trick (closes your place in the reveal window)
  | { type: "play"; cardId: number };

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "missionStart"; mission: number; attempt: number; captain: number; handSizes: number[]; modifiers: Modifier[]; target: number; totalTricks: number; redeals?: number }
  | { type: "taskOffer"; tasks: { id: string; order?: number }[] }
  | { type: "taskTaken"; seat: number; taskIndex: number; id: string }
  | { type: "taskPassed"; seat: number }
  | { type: "signalVote"; seat: number; choice: SignalChoice }
  | { type: "signalOff" } // the vote ended without a signal
  | { type: "cardPassed"; seat: number } // identity hidden
  | { type: "signalDone"; direction: SignalDirection }
  | { type: "predicted"; seat: number; taskIndex: number; n: number | null } // n hidden (null) for secret predictions
  | { type: "communicate"; seat: number; card: Card; fact: Fact }
  | { type: "revealPass"; seat: number }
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
  at?: number;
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
  votes: (SignalChoice | null)[];
  direction: SignalDirection | null;
  used: boolean;
  /** The token was already activated in an earlier attempt of this mission. */
  active: boolean;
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
  /** Seats that still have to reveal or pass before the leader may lead (empty = no reveal window). */
  revealPending: number[];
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
  signalActive: boolean;
  passAllowed: boolean;
  /** The viewer is on the clock in the draft and may pass instead of taking a task. */
  canPass: boolean;
  result: MissionResult | null;
  version: number;
}
