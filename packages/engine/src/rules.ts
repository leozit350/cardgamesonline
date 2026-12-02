import type { Action, ActiveShow, HeldCard, ShowKind } from "./types";
import { topValue } from "./types";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = "RuleError";
    this.code = code;
  }
}

/** Set (all same top value; single card included), run (consecutive asc/desc, len>=2) or null. */
export function classifyShow(cards: HeldCard[]): ShowKind | null {
  const n = cards.length;
  if (n === 0) return null;
  const v = cards.map(topValue);
  if (v.every((x) => x === v[0])) return "set";
  let asc = true;
  let desc = true;
  for (let i = 1; i < n; i++) {
    if (v[i] !== v[i - 1] + 1) asc = false;
    if (v[i] !== v[i - 1] - 1) desc = false;
  }
  return asc || desc ? "run" : null;
}

/** Compare two valid combos: >0 if a is stronger. */
function compareStrength(a: HeldCard[], ka: ShowKind, b: HeldCard[], kb: ShowKind): number {
  if (a.length !== b.length) return a.length - b.length;
  if (ka !== kb) return ka === "set" ? 1 : -1;
  const ma = Math.min(...a.map(topValue));
  const mb = Math.min(...b.map(topValue));
  return ma - mb;
}

/** Does `next` strictly beat the current show (any valid combo beats null / empty)? */
export function beats(next: HeldCard[], current: HeldCard[] | null): boolean {
  const kn = classifyShow(next);
  if (!kn) return false;
  if (!current || current.length === 0) return true;
  const kc = classifyShow(current);
  if (!kc) return true;
  return compareStrength(next, kn, current, kc) > 0;
}

export function canScoutFrom(active: ActiveShow | null, seat: number): boolean {
  return !!active && active.owner !== seat && active.cards.length > 0;
}

/** The hand after scouting (the card inserted). */
export function handAfterScout(
  hand: HeldCard[],
  active: ActiveShow,
  fromEnd: "left" | "right",
  flip: boolean,
  insertAt: number,
): HeldCard[] {
  const taken = fromEnd === "left" ? active.cards[0] : active.cards[active.cards.length - 1];
  const h = hand.slice();
  h.splice(insertAt, 0, { card: taken.card, flipped: taken.flipped !== flip });
  return h;
}

/** The active show's remaining cards after scouting from an end. */
export function showAfterScout(active: ActiveShow, fromEnd: "left" | "right"): HeldCard[] {
  return fromEnd === "left" ? active.cards.slice(1) : active.cards.slice(0, -1);
}

/** All (start,end) ranges in `hand` that form a valid show beating `current`. */
export function legalShowRanges(hand: HeldCard[], current: HeldCard[] | null): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < hand.length; i++)
    for (let j = i; j < hand.length; j++) if (beats(hand.slice(i, j + 1), current)) out.push([i, j]);
  return out;
}

/** Full enumeration of play-phase actions for a seat whose turn it is. */
export function enumeratePlayActions(
  hand: HeldCard[],
  active: ActiveShow | null,
  seat: number,
  scoutShowAvailable: boolean,
  canScout = true,
): Action[] {
  const out: Action[] = [];
  const cur = active && active.cards.length > 0 ? active.cards : null;
  for (const [start, end] of legalShowRanges(hand, cur)) out.push({ type: "show", start, end });
  if (canScout && active && canScoutFrom(active, seat)) {
    for (const fromEnd of ["left", "right"] as const) {
      const remaining = showAfterScout(active, fromEnd);
      const rem = remaining.length > 0 ? remaining : null;
      for (const flip of [false, true]) {
        for (let insertAt = 0; insertAt <= hand.length; insertAt++) {
          out.push({ type: "scout", fromEnd, flip, insertAt });
          if (scoutShowAvailable) {
            const nh = handAfterScout(hand, active, fromEnd, flip, insertAt);
            for (const [start, end] of legalShowRanges(nh, rem))
              out.push({ type: "scoutShow", fromEnd, flip, insertAt, start, end });
          }
        }
      }
    }
  }
  return out;
}
