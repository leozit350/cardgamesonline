import type { Card } from "./types";
import { PLAYER_COUNT_RULES, isPlayerCount } from "./playerCounts";

/** All 45 cards: one per unordered pair a<b of values 1..10. */
export function makeDeck(): Card[] {
  const cards: Card[] = [];
  let id = 0;
  for (let a = 1; a <= 10; a++) for (let b = a + 1; b <= 10; b++) cards.push({ id: id++, a, b });
  return cards;
}

/** Cards used for a given player count (see PLAYER_COUNT_RULES). */
export function deckFor(numPlayers: number): Card[] {
  if (!isPlayerCount(numPlayers)) throw new Error(`unsupported player count ${numPlayers}`);
  return makeDeck().filter(PLAYER_COUNT_RULES[numPlayers].keepCard);
}
