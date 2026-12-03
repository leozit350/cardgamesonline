import { DECK_SIZE, DRIFTER, ECHO, NUM_SUITS, RANKS, TITAN, WISP } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const isSpecial = (c: number): boolean => c >= 56;
/** Suit 0..3 of a suited card, -1 for specials. */
export const suitOf = (c: number): number => (c < 56 ? Math.floor(c / RANKS) : -1);
/** Rank 1..14 of a suited card, 0 for specials. */
export const rankOf = (c: number): number => (c < 56 ? (c % RANKS) + 1 : 0);
export const makeCard = (suit: number, rank: number): number => suit * RANKS + rank - 1;
export const isCard = (c: unknown): c is number => typeof c === "number" && Number.isInteger(c) && c >= 0 && c < DECK_SIZE;
export const sortHand = (h: readonly number[]): number[] => h.slice().sort((a, b) => a - b);
export const fullDeck = (): number[] => Array.from({ length: DECK_SIZE }, (_, i) => i);
export function betValueOf(cards: readonly number[]): number {
  let t = 0;
  for (const c of cards) t += suitOf(c);
  return t;
}
export const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);

export interface TrickPlayLite {
  seat: number;
  card: number;
  suit?: number;
}

/** Suit that a led card sets (Wisp / Drifter: the announced suit). Null when the card can't lead. */
export function leadSuitOf(card: number, announced: number | undefined, trump: number): number | null {
  if (card === ECHO) return null;
  if (card === TITAN) return trump;
  if (card === WISP) return announced !== undefined && Number.isInteger(announced) && announced >= 0 && announced < NUM_SUITS ? announced : null;
  if (card === DRIFTER) return announced !== undefined && Number.isInteger(announced) && announced >= 0 && announced < NUM_SUITS && announced !== trump ? announced : null;
  return suitOf(card);
}

/** Power of each play in a trick (higher wins; negative = cannot win). */
export function trickPowers(plays: readonly TrickPlayLite[], leadSuit: number, trump: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < plays.length; i++) {
    const c = plays[i].card;
    let p: number;
    if (c === TITAN) p = 1015;
    else if (c === DRIFTER) p = 15;
    else if (c === WISP) p = leadSuit === trump ? 1000 : 0;
    else if (c === ECHO) {
      const prev = i > 0 ? out[i - 1] : -1;
      p = prev < 0 ? -1 : prev + 0.5;
    } else {
      const s = suitOf(c);
      p = s === trump ? 1000 + rankOf(c) : s === leadSuit ? rankOf(c) : -1;
    }
    out.push(p);
  }
  return out;
}

/** Index of the winning play. */
export function trickWinnerIndex(plays: readonly TrickPlayLite[], leadSuit: number, trump: number): number {
  const pw = trickPowers(plays, leadSuit, trump);
  let best = 0;
  for (let i = 1; i < pw.length; i++) if (pw[i] > pw[best]) best = i;
  return best;
}

/** Cards of `hand` that may be played: leading (leadSuit null) anything but the Echo; following the lead suit if possible (specials always allowed). */
export function playableCards(hand: readonly number[], leadSuit: number | null): number[] {
  if (leadSuit === null) return hand.filter((c) => c !== ECHO);
  const follow = hand.some((c) => c < 56 && suitOf(c) === leadSuit);
  return follow ? hand.filter((c) => c >= 56 || suitOf(c) === leadSuit) : hand.slice();
}

/** Announcement options for a card played as a leader. */
export function leadAnnouncements(card: number, trump: number): (number | undefined)[] {
  if (card === WISP) return [0, 1, 2, 3];
  if (card === DRIFTER) return [0, 1, 2, 3].filter((s) => s !== trump);
  return [undefined];
}
