// Shared contracts for Bazaar Run. Engine, worker and web all build against these types.

import type { PlayerCount, GOODS, BONUS_TIERS } from "./playerCounts";

export type Good = (typeof GOODS)[number];
export type CardType = Good | "camel";
export type BonusTier = (typeof BONUS_TIERS)[number];

export type Phase = "play" | "roundEnd" | "gameOver";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  sealsToWin?: number; // default SEALS_TO_WIN
}

export interface BonusToken {
  tier: BonusTier;
  value: number;
}

export interface PlayerState {
  /** Goods cards only, always sorted by good (gems, gold, silver, silk, spice, leather). Action indices refer to this order. */
  hand: Good[];
  /** Herd size (camels are kept face up, separate from the hand). */
  camels: number;
  /** Goods tokens taken this round, in the order taken (public). */
  goodsTokens: Record<Good, number[]>;
  /** Bonus tokens taken this round, in the order taken (hidden from the opponent until round end). */
  bonusTokens: BonusToken[];
  seals: number;
  roundScores: number[]; // score of each finished round
}

export interface ScoreBreakdown {
  goods: number;
  bonus: number;
  camel: number;
}

export type RoundEndReason = "stacks" | "deck" | "turnLimit";

export interface RoundSummary {
  round: number;
  winner: number | null; // null = drawn round (no seal)
  reason: RoundEndReason;
  scores: number[];
  breakdown: ScoreBreakdown[];
  bonusTokens: BonusToken[][]; // revealed at round end
  camelTokenTo: number | null;
  seals: number[]; // seals per seat after this round
}

export interface GameState {
  config: GameConfig;
  round: number; // 0-based
  phase: Phase;
  startSeat: number;
  turn: number; // seat on the clock
  deck: CardType[]; // top of deck = last element
  /** Market slots, left to right. Taken cards are replaced in place; MARKET_SIZE long while the round is running. */
  market: CardType[];
  discard: Good[]; // sold cards (public)
  /** Remaining goods tokens per good; the next token to be taken is index 0. */
  tokenStacks: Record<Good, number[]>;
  /** Remaining bonus tokens per tier, face down; the next token to be taken is the last element. */
  bonusStacks: Record<BonusTier, number[]>;
  players: PlayerState[];
  turnsThisRound: number; // completed turns
  rngState: number;
  roundWinner: number | null;
  lastRound: RoundSummary | null;
  version: number; // incremented on every successful action
}

export type Action =
  | { type: "takeGood"; index: number } // market slot of a goods card -> hand
  | { type: "takeCamels" } // every camel in the market -> herd
  | {
      type: "exchange";
      take: number[]; // market slots (goods only, at least 2)
      giveHand: number[]; // hand indices (sorted hand order)
      giveCamels: number; // camels from the herd; giveHand.length + giveCamels === take.length
    }
  | { type: "sell"; good: Good; count: number };

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "roundStart"; round: number; startSeat: number; market: CardType[]; deckSize: number; handSizes: number[]; camels: number[] }
  | { type: "takeGood"; seat: number; index: number; good: Good }
  | { type: "takeCamels"; seat: number; indices: number[]; count: number }
  | {
      type: "exchange";
      seat: number;
      take: number[]; // market slots taken (ascending)
      taken: Good[]; // what was there, aligned with take
      giveHand: number[]; // hand indices (as they were before the exchange, ascending)
      gave: Good[]; // cards given from the hand, aligned with giveHand
      giveCamels: number;
      put: CardType[]; // cards placed into the market, aligned with take (slot take[i] now holds put[i])
    }
  | {
      type: "sell";
      seat: number;
      good: Good;
      count: number;
      handIndices: number[]; // hand indices sold (before the sale)
      tokens: number[]; // goods token values taken, in order (shorter than count when the stack ran out)
      bonusTier: BonusTier | null; // a bonus token of this tier was taken; its value stays hidden until roundEnd
    }
  | { type: "refill"; slots: number[]; cards: CardType[] } // new market cards from the deck, aligned with slots
  | ({ type: "roundEnd" } & RoundSummary)
  | { type: "gameOver"; seals: number[]; winner: number };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView {
  seat: number;
  handCount: number;
  /** Own hand, or every hand once the round is over; otherwise null. */
  hand: Good[] | null;
  camels: number;
  goodsTokens: Record<Good, number[]>;
  goodsTotal: number;
  /** Number of bonus tokens taken per tier (public); values are hidden. */
  bonusCounts: Record<BonusTier, number>;
  /** Own bonus tokens, or everyone's once the round is over; otherwise null. */
  bonusTokens: BonusToken[] | null;
  seals: number;
  roundScores: number[];
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  sealsToWin: number;
  round: number;
  phase: Phase;
  startSeat: number;
  turn: number;
  market: CardType[];
  deckSize: number;
  discardCounts: Record<Good, number>;
  tokenStacks: Record<Good, number[]>;
  /** Bonus tokens still in the stacks per tier (values are hidden). */
  bonusRemaining: Record<BonusTier, number>;
  seats: SeatView[];
  roundWinner: number | null;
  lastRound: RoundSummary | null;
  turnsThisRound: number;
  version: number;
}
