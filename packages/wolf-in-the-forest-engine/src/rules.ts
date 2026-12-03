import type { Card, Suit, TrickPlay } from "./types";
import { MAX_RANK, SUITS } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function same(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

/** Short stable id like "pine7" (for keys, logs). */
export function cardId(c: Card): string {
  return `${c.suit}${c.rank}`;
}

export function parseCard(id: string): Card {
  const m = /^([a-z]+)(\d+)$/.exec(id);
  if (!m) throw new Error(`bad card id ${id}`);
  return { suit: m[1] as Suit, rank: Number(m[2]) };
}

export function isCard(c: unknown): c is Card {
  if (!c || typeof c !== "object") return false;
  const { suit, rank } = c as Card;
  return (SUITS as readonly string[]).includes(suit) && Number.isInteger(rank) && rank >= 1 && rank <= MAX_RANK;
}

export function inHand(hand: readonly Card[], c: Card): boolean {
  return hand.some((h) => same(h, c));
}

export function suitIndex(s: Suit): number {
  return (SUITS as readonly string[]).indexOf(s);
}

export function sortHand(hand: Card[]): Card[] {
  return hand.slice().sort((a, b) => suitIndex(a.suit) - suitIndex(b.suit) || a.rank - b.rank);
}

/** The whole 33-card deck. */
export function allCards(): Card[] {
  const out: Card[] = [];
  for (const suit of SUITS) for (let rank = 1; rank <= MAX_RANK; rank++) out.push({ suit, rank });
  return out;
}

/** Odd ranks have a power; returns the rank when it has one. */
export function rankPower(c: Card): number | null {
  return c.rank % 2 === 1 ? c.rank : null;
}

/**
 * Cards from `hand` that may be played. `led` = the card the leader played (null when leading).
 * Following suit is mandatory; against a led 11 the follower holding that suit must play its 1 or its highest card.
 */
export function legalPlays(hand: readonly Card[], led: Card | null): Card[] {
  if (!led) return hand.slice();
  const ofSuit = hand.filter((c) => c.suit === led.suit);
  if (ofSuit.length === 0) return hand.slice();
  if (led.rank === MAX_RANK) {
    let high = ofSuit[0];
    for (const c of ofSuit) if (c.rank > high.rank) high = c;
    return ofSuit.filter((c) => c.rank === 1 || c === high);
  }
  return ofSuit;
}

/**
 * Winner of a complete trick. The decree suit is trump. If exactly one 9 was played, that card
 * counts as a trump too (the Owl). Returns the index into `plays`.
 */
export function trickWinner(plays: readonly TrickPlay[], decree: Suit): { index: number; owl: boolean } {
  const nines = plays.filter((p) => p.card.rank === 9);
  const loneNine = nines.length === 1 ? nines[0] : null;
  const isTrump = (p: TrickPlay): boolean => p.card.suit === decree || p === loneNine;
  const led = plays[0].card.suit;
  let best = -1;
  const anyTrump = plays.some(isTrump);
  for (let i = 0; i < plays.length; i++) {
    const p = plays[i];
    const eligible = anyTrump ? isTrump(p) : p.card.suit === led;
    if (!eligible) continue;
    if (best < 0 || p.card.rank > plays[best].card.rank) best = i;
  }
  const owl = loneNine !== null && loneNine.card.suit !== decree;
  return { index: best, owl };
}
