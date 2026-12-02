import type { Card } from "./types";

/** All 45 cards: one per unordered pair a<b of values 1..10. */
export function makeDeck(): Card[] {
  const cards: Card[] = [];
  let id = 0;
  for (let a = 1; a <= 10; a++) for (let b = a + 1; b <= 10; b++) cards.push({ id: id++, a, b });
  return cards;
}

/** Cards used for a given player count (3: no 10s, 4: no 9/10 card, 5: all). */
export function deckFor(numPlayers: number): Card[] {
  const all = makeDeck();
  if (numPlayers === 3) return all.filter((c) => c.b !== 10);
  if (numPlayers === 4) return all.filter((c) => !(c.a === 9 && c.b === 10));
  return all;
}
