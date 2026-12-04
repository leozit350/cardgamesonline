// Heuristics the bots use to judge tasks: how well a task suits a hand (drafting), which trick winner a task
// prefers (play) and which cards are a liability. Only public information and the bot's own hand.

import type { Card, CardRef, Play, TaskInstance, TaskSpec } from "./types";
import { SUITS } from "./playerCounts";
import { matches } from "./rules";
import { claimOf, winsOf, type EvalCtx } from "./tasks";
import { referenceSeat } from "./tasks";

const count = (plays: readonly Play[], f: (x: Card) => boolean) => plays.filter((p) => f(p.card)).length;

function wonCards(c: EvalCtx, seat: number, f: (x: Card) => boolean): number {
  let k = 0;
  for (const t of c.tricks) if (t.winner === seat) for (const p of t.plays) if (f(p.card)) k++;
  return k;
}

/** Rough number of tricks a hand will win: top cards and high summit cards. */
export function expectedTricks(hand: readonly Card[], n: number): number {
  const total = Math.max(1, Math.floor(40 / n));
  let strength = 0;
  for (const c of hand) {
    if (c.suit === "trump") strength += c.value >= 3 ? 0.9 : 0.5;
    else if (c.value === 9) strength += 0.7;
    else if (c.value === 8) strength += 0.35;
    else if (c.value === 7) strength += 0.12;
  }
  return Math.min(total, strength);
}

/** expectedTricks scaled so that the average hand matches the average share of the tricks (for drafting). */
export function calibratedTricks(hand: readonly Card[], n: number): number {
  const total = Math.max(1, Math.floor(40 / n));
  let strength = 0;
  for (const c of hand) {
    if (c.suit === "trump") strength += c.value >= 3 ? 0.9 : 0.5;
    else if (c.value === 9) strength += 0.7;
    else if (c.value === 8) strength += 0.35;
    else if (c.value === 7) strength += 0.12;
  }
  return Math.min(total, (strength * total) / 7.5);
}

/** Rough P(X >= k) for a trick count around `mean`. */
function probAtLeast(mean: number, k: number, sd = 1.2): number {
  const z = (mean - (k - 0.5)) / sd;
  return 1 / (1 + Math.exp(-1.7 * z));
}

/**
 * The bot's announced trick count for a predict task. `others` are the owner's other tasks: the announced number
 * must stay inside the trick counts all of them allow (e.g. "exactly three tricks in a row" needs at least three).
 */
export function predictTricks(hand: readonly Card[], n: number, others: readonly TaskSpec[] = []): number {
  const total = Math.max(1, Math.floor(40 / n));
  const guess = Math.max(0, Math.min(total, Math.round(expectedTricks(hand, n) * 0.95)));
  let lo = 0;
  let hi = total;
  for (const sp of others) {
    if (sp.kind === "predict") continue;
    const c = claimOf(sp, total);
    lo = Math.max(lo, c.min);
    hi = Math.min(hi, c.max);
  }
  if (lo > hi) return Math.max(0, Math.min(total, guess));
  return Math.max(lo, Math.min(hi, guess));
}

/**
 * How good it is for the task if `seat` wins a trick holding `plays` (about -1..1). Used only by bots to rank
 * moves when the status does not change immediately.
 */
export function desireIfWins(spec: TaskSpec, owner: number, seat: number, c: EvalCtx, plays: readonly Play[], inst?: TaskInstance): number {
  const tricks = c.tricks;
  const rem = Math.max(1, c.total - tricks.length);
  const w = winsOf(tricks, owner);
  const isOwner = seat === owner;
  const cnt = (f: (x: Card) => boolean) => count(plays, f);
  const colour = (x: Card) => x.suit !== "trump";
  const tricksDesire = (target: number) => {
    if (!isOwner) return 0;
    const need = target - w;
    if (need <= 0) return -1;
    return need >= rem ? 1 : need / rem - 0.2;
  };
  switch (spec.kind) {
    case "exactTricks": return tricksDesire(spec.n);
    case "predict": return inst && inst.prediction !== null && inst.prediction !== undefined ? tricksDesire(inst.prediction) : 0;
    case "atLeastTricks": {
      if (!isOwner) return 0;
      const need = spec.n - w;
      return need > 0 ? Math.min(1, need / rem + 0.2) : 0;
    }
    case "atMostTricks":
      return isOwner ? (w >= spec.n ? -1 : -(0.4 + (0.5 * w) / Math.max(1, spec.n))) : 0;
    case "mostTricks": case "moreThanOthers":
      return isOwner ? 0.5 : -0.1;
    case "fewestTricks":
      return isOwner ? -0.5 : 0.1;
    case "moreThanCaptain": return isOwner ? 0.4 : seat === referenceSeat(owner, c.captain, c.n) ? -0.3 : 0;
    case "fewerThanCaptain": return isOwner ? -0.4 : seat === referenceSeat(owner, c.captain, c.n) ? 0.3 : 0;
    case "sameAsCaptain": {
      const ref = referenceSeat(owner, c.captain, c.n);
      const d = w - winsOf(tricks, ref); // positive: owner ahead
      if (isOwner) return d < 0 ? 0.4 : d > 0 ? -0.4 : -0.1;
      if (seat === ref) return d > 0 ? 0.3 : d < 0 ? -0.3 : -0.1;
      return 0;
    }
    case "consecutive": case "exactRun": {
      if (!isOwner) return 0;
      const last = tricks[tricks.length - 1];
      return last && last.winner === owner ? 0.8 : 0.25;
    }
    case "valueCount": {
      const f = (x: Card) => colour(x) && x.value === spec.value;
      const k = cnt(f);
      if (!isOwner) return k > 0 && spec.cmp === "atLeast" ? -0.1 * k : 0;
      if (spec.cmp === "atLeast") return 0.3 * k;
      const have = wonCards(c, owner, f);
      return k === 0 ? 0 : have + k <= spec.n ? 0.4 * k : -0.9;
    }
    case "suitCards": return isOwner ? 0.2 * cnt((x) => x.suit === spec.suit) : 0;
    case "suitExact": {
      if (!isOwner) return 0;
      let d = 0;
      for (const p of spec.parts) {
        const k = cnt((x) => x.suit === p.suit);
        if (k === 0) continue;
        d += wonCards(c, owner, (x) => x.suit === p.suit) + k <= p.n ? 0.4 * k : -0.9;
      }
      return d;
    }
    case "eachSuit": {
      if (!isOwner) return 0;
      let d = 0;
      for (const s of SUITS) if (cnt((x) => x.suit === s) > 0 && wonCards(c, owner, (x) => x.suit === s) === 0) d += 0.35;
      return d;
    }
    case "wholeSuit": return isOwner ? 0.1 * cnt(colour) : -0.05 * cnt(colour);
    case "moreSuitThan": return isOwner ? 0.25 * (cnt((x) => x.suit === spec.a) - cnt((x) => x.suit === spec.b)) : 0;
    case "equalSuits": {
      if (!isOwner) return 0;
      const a = wonCards(c, owner, (x) => x.suit === spec.a), b = wonCards(c, owner, (x) => x.suit === spec.b);
      const da = cnt((x) => x.suit === spec.a), db = cnt((x) => x.suit === spec.b);
      return Math.abs(a + da - (b + db)) < Math.abs(a - b) ? 0.3 : Math.abs(a + da - (b + db)) > Math.abs(a - b) ? -0.3 : 0;
    }
    case "exactTrumps": {
      if (!isOwner) return 0;
      const have = wonCards(c, owner, (x) => x.suit === "trump");
      const k = cnt((x) => x.suit === "trump");
      return k === 0 ? 0 : have < spec.n && have + k <= spec.n ? 1 : -0.8;
    }
    case "onlyTrumps": {
      if (!isOwner) return 0;
      const k = cnt((x) => x.suit === "trump");
      if (k === 0) return 0;
      return plays.every((p) => p.card.suit !== "trump" || spec.values.includes(p.card.value)) ? 0.8 : -1;
    }
    case "winWithTrump": return isOwner ? 0.2 : 0;
    case "trickNumber": {
      // the winner of the trick before leads the target trick: that should be the owner (or someone who helps him)
      if (tricks.length !== spec.k - 2) return 0;
      return isOwner ? 0.6 : -0.25;
    }
    case "onlyLastTrick": case "onlyFirstTrick": return isOwner ? -1 : 0;
    case "trickOdd": case "trickEven": {
      if (!isOwner) return 0;
      const par = spec.kind === "trickOdd" ? 1 : 0;
      return plays.every((p) => colour(p.card) && p.card.value % 2 === par) ? 0.4 : -0.1;
    }
    case "trickAllAbove": return isOwner && plays.every((p) => colour(p.card) && p.card.value > spec.n) ? 0.3 : 0;
    case "trickAllBelow": return isOwner && plays.every((p) => colour(p.card) && p.card.value < spec.n) ? 0.3 : 0;
    default:
      return 0;
  }
}

/** Rough fit (-1..1) of a task for the holder of `hand`, used by bots when drafting. */
export function handFit(spec: TaskSpec, hand: readonly Card[], n: number, isCaptain = false): number {
  const has = (r: CardRef) => hand.some((c) => matches(c, r));
  const total = Math.max(1, Math.floor(40 / n));
  const exp = expectedTricks(hand, n);
  const nSuit = (s: string) => hand.filter((c) => c.suit === s).length;
  const colourHigh = hand.filter((c) => c.suit !== "trump" && c.value >= 8).length;
  const trumps = hand.filter((c) => c.suit === "trump").length;
  switch (spec.kind) {
    case "winCard":
      return has(spec.card) ? (spec.card.suit === "trump" || spec.card.value >= 8 ? 0.9 : 0.4) : -0.1;
    case "winCards":
      return spec.cards.filter(has).length / spec.cards.length - 0.2;
    case "winCardWith":
      return (has(spec.target) ? -0.4 : 0.1) + (has(spec.using) ? 0.5 : -1);
    case "winCardWithTrump":
      return (trumps > 0 ? 0.4 : -1.2) + (has(spec.target) ? -0.4 : 0.1);
    case "winValueWith": {
      const u = hand.filter((c) => c.suit !== "trump" && c.value === spec.using);
      return (u.length ? 0.2 + 0.05 * spec.using : -1) - (hand.some((c) => c.suit !== "trump" && c.value === spec.target) && spec.target !== spec.using ? 0.2 : 0);
    }
    case "trickWithValue":
      return hand.some((c) => c.suit !== "trump" && c.value === spec.value) ? 0.25 + 0.04 * spec.value : -1;
    case "winCardLast":
      return has(spec.card) ? 0.2 : -0.3;
    case "valueCount":
    case "allOfValue": {
      const mine = hand.filter((c) => c.suit !== "trump" && c.value === spec.value).length;
      const need = spec.kind === "allOfValue" ? 4 : spec.n;
      return 0.3 * mine - 0.3 * Math.max(0, need - 2) - (spec.kind === "valueCount" && spec.cmp === "exactly" ? 0 : 0.1);
    }
    case "exactTricks":
      return 1 - Math.abs(exp - spec.n) / 2;
    case "atLeastTricks":
      return 2 * probAtLeast(calibratedTricks(hand, n), spec.n) - 1;
    case "atMostTricks":
      return 2 * (1 - probAtLeast(calibratedTricks(hand, n), spec.n + 1)) - 1;
    case "predict":
      return spec.hidden ? 0.1 : 0.35;
    case "mostTricks":
    case "moreThanCaptain":
    case "moreThanOthers":
      return exp / 3 - 0.2;
    case "fewerThanCaptain":
    case "fewestTricks":
      return 0.5 - exp / 3;
    case "sameAsCaptain":
      return 0;
    case "noSuit": {
      const mine = hand.filter((c) => c.suit === spec.suit);
      return mine.length === 0 ? 0.8 : 0.6 - 0.3 * mine.filter((c) => c.value >= 6).length;
    }
    case "noSuits": {
      const mine = hand.filter((c) => (spec.suits as string[]).includes(c.suit));
      return 0.8 - 0.25 * mine.length - 0.15 * mine.filter((c) => c.value >= 6).length;
    }
    case "noValue":
    case "noValues": {
      const vs = spec.kind === "noValue" ? [spec.value] : spec.values;
      const bad = hand.filter((c) => c.suit !== "trump" && vs.includes(c.value)).length;
      return 0.5 - 0.3 * bad;
    }
    case "suitCards":
      return nSuit(spec.suit) / spec.n - 0.4;
    case "suitExact":
      return -0.1 + spec.parts.reduce((s, p) => s + (nSuit(p.suit) <= 2 ? 0.1 : -0.1), 0);
    case "eachSuit":
      return 0.1;
    case "wholeSuit":
      return -0.3;
    case "moreSuitThan":
      return 0.1 + 0.05 * (nSuit(spec.a) - nSuit(spec.b));
    case "noHighWin":
      return 0.5 - 0.3 * hand.filter((c) => c.suit !== "trump" && c.value >= spec.min).length;
    case "exactTrumps":
      if (spec.n > 0 && trumps === 0) return -1;
      return 1 - Math.abs(trumps - spec.n) / 2;
    case "onlyTrumps":
      // the winner of the highest wanted summit plays it: the owner must hold it
      if (!has({ suit: "trump", value: Math.max(...spec.values) })) return -1;
      return hand.filter((c) => c.suit === "trump" && !spec.values.includes(c.value)).length > 0 ? -0.2 : 0.6;
    case "winWithTrump":
      return trumps >= spec.n ? 0.4 : -1;
    case "firstTrick":
      return isCaptain ? 0.9 : -0.2;
    case "firstTricks":
      return isCaptain ? (colourHigh > 0 || trumps > 1 ? 0.5 : 0) : -0.4;
    case "onlyFirstTrick":
      return isCaptain ? 0.2 : -0.3;
    case "firstAndLast":
      return isCaptain ? 0.2 : -0.4;
    case "lastTrick":
    case "onlyLastTrick":
      return 0.05 - (isCaptain ? 0.2 : 0);
    case "noneOfFirst":
      return isCaptain ? -0.9 : 0.5 - exp / 3;
    case "neverLead": {
      const allowed = hand.filter((c) => !(spec.suits as string[]).includes(c.suit)).length;
      return (allowed / Math.max(1, hand.length)) - 0.35 - (isCaptain && allowed === 0 ? 0.4 : 0);
    }
    case "consecutive":
    case "exactRun":
      return exp / Math.max(2, total / 2) - 0.2 - 0.1 * (spec.n - 1);
    case "neverInRow":
      return 0.25 - exp / 8;
    case "trickOdd":
    case "trickEven": {
      const par = spec.kind === "trickOdd" ? 1 : 0;
      return (hand.filter((c) => c.suit !== "trump" && c.value % 2 === par).length / Math.max(1, hand.length)) - 0.6;
    }
    default:
      return 0;
  }
}

/** Cards that would endanger one of my own "avoid" tasks if I were stuck with them: worth dumping in a trick I lose. */
export function liability(tasks: readonly TaskInstance[], me: number, c: Card, specOf: (id: string) => TaskSpec): number {
  let k = 0;
  for (const t of tasks) {
    if (t.status !== "pending" || t.owner !== me) continue;
    const sp = specOf(t.id);
    const col = c.suit !== "trump";
    if (sp.kind === "noSuit" && c.suit === sp.suit) k++;
    else if (sp.kind === "noSuits" && (sp.suits as string[]).includes(c.suit)) k++;
    else if (sp.kind === "noValue" && col && c.value === sp.value) k++;
    else if (sp.kind === "noValues" && col && sp.values.includes(c.value)) k++;
    else if (sp.kind === "exactTrumps" && sp.n === 0 && c.suit === "trump") k += 1.5;
    else if (sp.kind === "onlyTrumps" && c.suit === "trump" && !sp.values.includes(c.value)) k += 1.2;
    else if (sp.kind === "noHighWin" && col && c.value >= sp.min) k++;
  }
  return k;
}
