import type { Card, CardRef, CardSuit, Fact, Play, Suit } from "./types";
import { SUITS, SUIT_MAX, TRUMP_COUNT } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function suitIndex(s: CardSuit): number {
  return s === "trump" ? SUITS.length : (SUITS as readonly string[]).indexOf(s);
}

export function makeCard(suit: CardSuit, value: number): Card {
  const id = suit === "trump" ? SUITS.length * SUIT_MAX + value - 1 : suitIndex(suit) * SUIT_MAX + value - 1;
  return { id, suit, value };
}

export function cardById(id: number): Card {
  if (id >= SUITS.length * SUIT_MAX) return { id, suit: "trump", value: id - SUITS.length * SUIT_MAX + 1 };
  return { id, suit: SUITS[Math.floor(id / SUIT_MAX)], value: (id % SUIT_MAX) + 1 };
}

export function buildDeck(): Card[] {
  const d: Card[] = [];
  for (let id = 0; id < SUITS.length * SUIT_MAX + TRUMP_COUNT; id++) d.push(cardById(id));
  return d;
}

/** Hands are kept sorted by id: suit order, then value, trumps last. */
export function sortHand(hand: Card[]): Card[] {
  return hand.slice().sort((a, b) => a.id - b.id);
}

export function matches(c: Card, r: CardRef): boolean {
  return c.suit === r.suit && c.value === r.value;
}

export function sum(a: readonly number[]): number {
  let t = 0;
  for (const v of a) t += v;
  return t;
}

/** Does `a` beat `b` in a trick whose led suit is `led`? */
export function beats(a: Card, b: Card, led: CardSuit): boolean {
  if (a.suit === "trump") return b.suit !== "trump" || a.value > b.value;
  if (b.suit === "trump") return false;
  return a.suit === led && (b.suit !== led || a.value > b.value);
}

/** The play currently winning (highest trump, else highest card of the led suit). */
export function trickWinner(plays: readonly Play[]): Play {
  const led = plays[0].card.suit;
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) if (beats(plays[i].card, best.card, led)) best = plays[i];
  return best;
}

/** Cards of `hand` that may be played to a trick with the given plays so far. */
export function legalPlays(hand: readonly Card[], plays: readonly Play[]): Card[] {
  if (plays.length === 0) return hand.slice();
  const led = plays[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length > 0 ? follow : hand.slice();
}

/**
 * Facts that may be announced about `card` given the rest of `hand` (non-trump cards only). A lone card of its suit
 * can only be announced as "only": calling it "highest" or "lowest" would imply other cards of that suit.
 */
export function trueFacts(hand: readonly Card[], card: Card): Fact[] {
  if (card.suit === "trump") return [];
  const same = hand.filter((c) => c.suit === card.suit);
  if (same.length === 1) return ["only"];
  const out: Fact[] = [];
  if (same.every((c) => c.value <= card.value)) out.push("highest");
  if (same.every((c) => c.value >= card.value)) out.push("lowest");
  return out;
}

export function isSuit(s: unknown): s is Suit {
  return typeof s === "string" && (SUITS as readonly string[]).includes(s);
}

/** Card id of the summit 4: whoever is dealt it is the captain. */
export const TRUMP4_ID = SUITS.length * SUIT_MAX + 3;
