// Task catalog (original wording and difficulty values), the generic evaluator and the offer builder.

import type { Card, CardRef, TaskDef, TaskInstance, TaskSpec, TaskStatus, TrickRecord, Play } from "./types";
import type { PlayerCount } from "./playerCounts";
import { SUIT_MAX, TRUMP_COUNT } from "./playerCounts";
import { matches, trickWinner } from "./rules";

// ---- catalog ----------------------------------------------------------------------------

type D = [number, number, number] | [number, number] | [number, number, undefined]; // difficulty for 3, 4, 5 players
function diff(d: readonly (number | undefined)[]): TaskDef["difficulty"] {
  const o: TaskDef["difficulty"] = {};
  if (d[0] !== undefined) o[3] = d[0];
  if (d[1] !== undefined) o[4] = d[1];
  if (d[2] !== undefined) o[5] = d[2];
  return o;
}
function def(id: string, text: string, d: D | (number | undefined)[], spec: TaskSpec): TaskDef {
  return { id, text, difficulty: diff(d), spec };
}
const ref = (suit: CardRef["suit"], value: number): CardRef => ({ suit, value });
function winCard(suit: CardRef["suit"], value: number, d: D): TaskDef {
  const name = suit === "trump" ? `trump ${value}` : `${suit} ${value}`;
  return def(`win-${suit}-${value}`, `Win the ${name}`, d, { kind: "winCard", card: ref(suit, value) });
}

export const TASK_CATALOG: readonly TaskDef[] = [
  // win a specific card
  winCard("pink", 9, [1, 1, 2]),
  winCard("green", 9, [1, 2, 2]),
  winCard("yellow", 9, [1, 2, 2]),
  winCard("blue", 9, [1, 2, 2]),
  winCard("blue", 8, [2, 2, 3]),
  winCard("green", 7, [2, 3, 3]),
  winCard("yellow", 6, [3, 3, 4]),
  winCard("pink", 5, [3, 4, 4]),
  winCard("pink", 4, [3, 4, 4]),
  winCard("blue", 3, [4, 4, 5]),
  winCard("green", 2, [4, 5, 5]),
  winCard("yellow", 1, [4, 5, 5]),
  winCard("trump", 4, [2, 2, 3]),
  winCard("trump", 3, [2, 3, 3]),
  winCard("trump", 2, [3, 3, 4]),
  winCard("trump", 1, [4, 4, 5]),
  // several cards
  def("win-p9-b9", "Win the pink 9 and the blue 9", [2, 3, 4], { kind: "winCards", cards: [ref("pink", 9), ref("blue", 9)] }),
  def("win-t3-t4", "Win trump 3 and trump 4", [3, 3, 4], { kind: "winCards", cards: [ref("trump", 3), ref("trump", 4)] }),
  def("win-g8-g9", "Win the green 8 and the green 9", [3, 3, 4], { kind: "winCards", cards: [ref("green", 8), ref("green", 9)] }),
  def("win-y5-p6", "Win the yellow 5 and the pink 6", [3, 4, 5], { kind: "winCards", cards: [ref("yellow", 5), ref("pink", 6)] }),
  def("win-b1-g1", "Win the blue 1 and the green 1", [4, 5, 5], { kind: "winCards", cards: [ref("blue", 1), ref("green", 1)] }),
  def("win-three-nines", "Win the pink, blue and yellow 9", [4, 5, 5], { kind: "winCards", cards: [ref("pink", 9), ref("blue", 9), ref("yellow", 9)] }),
  // win a card with a card
  def("with-b4-t1", "Win the blue 4 with trump 1", [4, 4, 5], { kind: "winCardWith", target: ref("blue", 4), using: ref("trump", 1) }),
  def("with-g8-t2", "Win the green 8 with trump 2", [4, 4, 5], { kind: "winCardWith", target: ref("green", 8), using: ref("trump", 2) }),
  def("with-p7-t1", "Win the pink 7 with trump 1", [4, 5, 5], { kind: "winCardWith", target: ref("pink", 7), using: ref("trump", 1) }),
  def("with-y9-t3", "Win the yellow 9 with trump 3", [3, 4, 4], { kind: "winCardWith", target: ref("yellow", 9), using: ref("trump", 3) }),
  def("with-p3-p6", "Win the pink 3 with your pink 6", [3, 3, 4], { kind: "winCardWith", target: ref("pink", 3), using: ref("pink", 6) }),
  // trick counts
  def("tricks-0", "Win no tricks", [3, 4, 4], { kind: "exactTricks", n: 0 }),
  def("tricks-exact-1", "Win exactly 1 trick", [2, 3, 3], { kind: "exactTricks", n: 1 }),
  def("tricks-exact-2", "Win exactly 2 tricks", [2, 2, 3], { kind: "exactTricks", n: 2 }),
  def("tricks-exact-3", "Win exactly 3 tricks", [2, 2, 2], { kind: "exactTricks", n: 3 }),
  def("tricks-exact-4", "Win exactly 4 tricks", [2, 3, 4], { kind: "exactTricks", n: 4 }),
  def("tricks-min-2", "Win at least 2 tricks", [1, 1, 2], { kind: "atLeastTricks", n: 2 }),
  def("tricks-min-3", "Win at least 3 tricks", [2, 2, 3], { kind: "atLeastTricks", n: 3 }),
  def("tricks-min-4", "Win at least 4 tricks", [3, 3, 4], { kind: "atLeastTricks", n: 4 }),
  def("tricks-min-5", "Win at least 5 tricks", [3, 4, 5], { kind: "atLeastTricks", n: 5 }),
  def("tricks-max-1", "Win at most 1 trick", [2, 2, 2], { kind: "atMostTricks", n: 1 }),
  def("tricks-max-2", "Win at most 2 tricks", [1, 1, 1], { kind: "atMostTricks", n: 2 }),
  def("tricks-max-3", "Win at most 3 tricks", [3, 1, 1], { kind: "atMostTricks", n: 3 }),
  def("more-than-captain", "Win more tricks than the captain", [2, 2, 2], { kind: "moreThanCaptain" }),
  def("fewer-than-captain", "Win fewer tricks than the captain", [2, 2, 2], { kind: "fewerThanCaptain" }),
  def("most-tricks", "Win more tricks than anyone else", [3, 4, 5], { kind: "mostTricks" }),
  def("only-last", "Win exactly 1 trick, and it is the last", [4, 5, 5], { kind: "onlyLastTrick" }),
  // timing
  def("first-trick", "Win the first trick", [2, 2, 3], { kind: "firstTrick" }),
  def("last-trick", "Win the last trick", [2, 2, 3], { kind: "lastTrick" }),
  def("first-and-last", "Win the first and the last trick", [4, 4, 5], { kind: "firstAndLast" }),
  def("trick-2", "Win trick 2", [3, 3, 3], { kind: "trickNumber", k: 2 }),
  def("trick-4", "Win trick 4", [3, 3, 4], { kind: "trickNumber", k: 4 }),
  def("trick-6", "Win trick 6", [3, 3, 4], { kind: "trickNumber", k: 6 }),
  def("two-in-row", "Win 2 tricks in a row", [3, 3, 4], { kind: "consecutive", n: 2 }),
  def("three-in-row", "Win 3 tricks in a row", [4, 4, 5], { kind: "consecutive", n: 3 }),
  def("never-in-row", "Never win two tricks in a row", [2, 2, 1], { kind: "neverInRow" }),
  // content
  def("no-pink", "Win no pink cards", [3, 3, 3], { kind: "noSuit", suit: "pink" }),
  def("no-blue", "Win no blue cards", [3, 3, 3], { kind: "noSuit", suit: "blue" }),
  def("no-green", "Win no green cards", [3, 3, 3], { kind: "noSuit", suit: "green" }),
  def("no-yellow", "Win no yellow cards", [3, 3, 3], { kind: "noSuit", suit: "yellow" }),
  def("no-nines", "Win no 9s", [3, 3, 3], { kind: "noValue", value: 9 }),
  def("no-eights", "Win no 8s", [3, 3, 3], { kind: "noValue", value: 8 }),
  def("no-ones", "Win no 1s", [3, 3, 3], { kind: "noValue", value: 1 }),
  def("pink-4", "Win at least 4 pink cards", [2, 2, 3], { kind: "suitCards", suit: "pink", n: 4 }),
  def("blue-5", "Win at least 5 blue cards", [3, 3, 4], { kind: "suitCards", suit: "blue", n: 5 }),
  def("green-3", "Win at least 3 green cards", [1, 2, 2], { kind: "suitCards", suit: "green", n: 3 }),
  def("yellow-6", "Win at least 6 yellow cards", [4, 4, 5], { kind: "suitCards", suit: "yellow", n: 6 }),
  def("all-sixes", "Win all four 6s", [4, 5, 5], { kind: "allOfValue", value: 6 }),
  def("all-nines", "Win all four 9s", [4, 5, 5], { kind: "allOfValue", value: 9 }),
  def("more-yellow-blue", "Win more yellow cards than blue cards", [2, 2, 2], { kind: "moreSuitThan", a: "yellow", b: "blue" }),
  def("more-green-pink", "Win more green cards than pink cards", [2, 2, 2], { kind: "moreSuitThan", a: "green", b: "pink" }),
  def("one-trump", "Win exactly 1 trump", [3, 3, 4], { kind: "exactTrumps", n: 1 }),
  def("no-trumps", "Win no trumps", [2, 2, 2], { kind: "exactTrumps", n: 0 }),
  def("two-trumps", "Win exactly 2 trumps", [3, 3, 3], { kind: "exactTrumps", n: 2 }),
  def("trump-win-1", "Win a trick with a trump", [2, 2, 2], { kind: "winWithTrump", n: 1 }),
  def("trump-win-2", "Win 2 tricks with a trump", [3, 3, 4], { kind: "winWithTrump", n: 2 }),
  def("odd-trick", "Win a trick that holds only odd values", [3, 4, 5], { kind: "trickOdd" }),
  def("low-total-10", "Win a trick whose cards total under 10", [3, 5, undefined], { kind: "trickBelow", n: 10 }),
  def("low-total-15", "Win a trick whose cards total under 15", [2, 4, undefined], { kind: "trickBelow", n: 15 }),
  def("high-total-22", "Win a trick whose cards total over 22", [4, 3, 2], { kind: "trickAbove", n: 22 }),
  def("high-total-30", "Win a trick whose cards total over 30", [undefined, 5, 3], { kind: "trickAbove", n: 30 }),
  def("win-with-one", "Win a trick with a 1 as the winning card", [4, 5, 5], { kind: "winWithOne" }),
  def("all-suits", "Win a trick with all four suits and no trump", [undefined, 3, 2], { kind: "fullSuitsTrick" }),
  def("no-high-win", "Never win a trick with an 8 or 9", [2, 2, 3], { kind: "noHighWin", min: 8 }),
  def("no-high-win-7", "Never win a trick with a 7, 8 or 9", [3, 3, 3], { kind: "noHighWin", min: 7 }),
];

const BY_ID = new Map<string, TaskDef>(TASK_CATALOG.map((t) => [t.id, t]));
export function taskById(id: string): TaskDef {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`unknown task ${id}`);
  return t;
}

export function difficultyOf(def_: TaskDef, n: PlayerCount): number {
  return def_.difficulty[n] ?? 0;
}

export function availableTasks(n: PlayerCount): TaskDef[] {
  return TASK_CATALOG.filter((t) => t.difficulty[n] !== undefined);
}

/** Cards a task explicitly refers to (used by bots to route cards). */
export function targetCards(spec: TaskSpec): CardRef[] {
  if (spec.kind === "winCard") return [spec.card];
  if (spec.kind === "winCards") return spec.cards;
  if (spec.kind === "winCardWith") return [spec.target, spec.using];
  return [];
}

/**
 * Offer building: draw random tasks (uniformly among those that still fit) until the difficulty sum
 * equals the target exactly; if nothing fits any more the offer stops slightly short. No duplicates,
 * no two tasks naming the same target card.
 */
export function buildOffer(n: PlayerCount, target: number, rnd: () => number): TaskDef[] {
  let offer = buildOfferOnce(n, target, rnd);
  // a lone task the captain cannot complete would be a forced loss: redraw
  for (let i = 0; i < 30 && offer.length === 1 && isCaptainBarred(offer[0].spec); i++) offer = buildOfferOnce(n, target, rnd);
  return offer;
}

/** "Win no trumps" cannot be completed by the captain (the trump 4 always wins its trick). */
export function isCaptainBarred(spec: TaskSpec): boolean {
  return spec.kind === "exactTrumps" && spec.n === 0;
}

function buildOfferOnce(n: PlayerCount, target: number, rnd: () => number): TaskDef[] {
  const pool = availableTasks(n);
  const offer: TaskDef[] = [];
  const usedCards = new Set<string>();
  let left = target;
  const key = (r: CardRef) => `${r.suit}${r.value}`;
  while (left > 0) {
    const fit = pool.filter((t) => {
      if (offer.includes(t) || difficultyOf(t, n) > left) return false;
      if (t.spec.kind === "winCard" || t.spec.kind === "winCards") return targetCards(t.spec).every((c) => !usedCards.has(key(c)));
      return true;
    });
    if (fit.length === 0) break;
    const t = fit[Math.floor(rnd() * fit.length)];
    offer.push(t);
    left -= difficultyOf(t, n);
    if (t.spec.kind === "winCard" || t.spec.kind === "winCards") for (const c of targetCards(t.spec)) usedCards.add(key(c));
  }
  return offer;
}

// ---- evaluation -------------------------------------------------------------------------

export interface EvalCtx {
  n: number;
  captain: number;
  total: number;
  tricks: readonly TrickRecord[];
}

function trickHas(t: TrickRecord, r: CardRef): boolean {
  return t.plays.some((p) => matches(p.card, r));
}
function winCardOf(t: TrickRecord): Card {
  return trickWinner(t.plays).card;
}
/** The seat whose trick count the captain-comparison tasks look at. */
export function referenceSeat(owner: number, captain: number, n: number): number {
  return owner === captain ? (owner + 1) % n : captain;
}

function cardsWonBy(tricks: readonly TrickRecord[], seat: number, cond: (c: Card) => boolean): number {
  let k = 0;
  for (const t of tricks) if (t.winner === seat) for (const p of t.plays) if (cond(p.card)) k++;
  return k;
}
function cardsWonByOthers(tricks: readonly TrickRecord[], seat: number, cond: (c: Card) => boolean): number {
  let k = 0;
  for (const t of tricks) if (t.winner !== seat) for (const p of t.plays) if (cond(p.card)) k++;
  return k;
}
function winsOf(tricks: readonly TrickRecord[], seat: number): number {
  let k = 0;
  for (const t of tricks) if (t.winner === seat) k++;
  return k;
}

/**
 * Status of one task after the given finished tricks. Never "pending" once every trick is played.
 * Failure is reported as soon as the task is impossible on public information.
 */
export function evalTask(spec: TaskSpec, owner: number, c: EvalCtx): TaskStatus {
  const tricks = c.tricks;
  const rem = c.total - tricks.length;
  const end = rem <= 0;
  const mine = (t: TrickRecord) => t.winner === owner;
  const w = winsOf(tricks, owner);
  const done = (b: boolean): TaskStatus => (b ? "done" : "failed");
  /** "achieve" task satisfied when some won trick matches; failed when none can any more. */
  const exists = (pred: (t: TrickRecord) => boolean): TaskStatus => (tricks.some((t) => mine(t) && pred(t)) ? "done" : end ? "failed" : "pending");
  /** "avoid" task: failed when a won trick matches, done at the end. */
  const avoid = (pred: (t: TrickRecord) => boolean): TaskStatus => (tricks.some((t) => mine(t) && pred(t)) ? "failed" : end ? "done" : "pending");

  switch (spec.kind) {
    case "winCard": {
      const t = tricks.find((x) => trickHas(x, spec.card));
      if (t) return done(mine(t));
      return end ? "failed" : "pending";
    }
    case "winCards": {
      let all = true;
      for (const r of spec.cards) {
        const t = tricks.find((x) => trickHas(x, r));
        if (!t) all = false;
        else if (!mine(t)) return "failed";
      }
      if (all) return "done";
      return end ? "failed" : "pending";
    }
    case "winCardWith": {
      const t = tricks.find((x) => trickHas(x, spec.target));
      if (t) return done(mine(t) && t.plays.some((p) => p.seat === owner && matches(p.card, spec.using)));
      if (tricks.some((x) => trickHas(x, spec.using))) return "failed"; // `using` was spent elsewhere
      return end ? "failed" : "pending";
    }
    case "exactTricks":
      if (w > spec.n || w + rem < spec.n) return "failed";
      return end ? done(w === spec.n) : "pending";
    case "atLeastTricks":
      if (w >= spec.n) return "done";
      return w + rem < spec.n ? "failed" : "pending";
    case "atMostTricks":
      if (w > spec.n) return "failed";
      return end ? "done" : "pending";
    case "moreThanCaptain": {
      const o = winsOf(tricks, referenceSeat(owner, c.captain, c.n));
      if (w + rem <= o) return "failed";
      return end ? done(w > o) : "pending";
    }
    case "fewerThanCaptain": {
      const o = winsOf(tricks, referenceSeat(owner, c.captain, c.n));
      if (w >= o + rem) return "failed";
      return end ? done(w < o) : "pending";
    }
    case "mostTricks": {
      let ok = true;
      for (let s = 0; s < c.n; s++) {
        if (s === owner) continue;
        const o = winsOf(tricks, s);
        if (w + rem <= o) return "failed";
        if (w <= o) ok = false;
      }
      return end ? done(ok) : "pending";
    }
    case "onlyLastTrick":
      if (tricks.some((t) => mine(t) && t.index < c.total - 1)) return "failed";
      return end ? done(w === 1) : "pending";
    case "firstTrick":
      return tricks.length >= 1 ? done(mine(tricks[0])) : "pending";
    case "lastTrick":
      return end ? done(mine(tricks[c.total - 1])) : "pending";
    case "firstAndLast":
      if (tricks.length >= 1 && !mine(tricks[0])) return "failed";
      return end ? done(mine(tricks[c.total - 1])) : "pending";
    case "trickNumber":
      if (spec.k > c.total) return "failed";
      return tricks.length >= spec.k ? done(mine(tricks[spec.k - 1])) : "pending";
    case "consecutive": {
      let best = 0;
      let run = 0;
      for (const t of tricks) {
        run = mine(t) ? run + 1 : 0;
        if (run > best) best = run;
      }
      if (best >= spec.n) return "done";
      const feasible = rem >= spec.n || (run > 0 && spec.n - run <= rem);
      return feasible ? "pending" : "failed";
    }
    case "neverInRow":
      for (let i = 1; i < tricks.length; i++) if (mine(tricks[i]) && mine(tricks[i - 1])) return "failed";
      return end ? "done" : "pending";
    case "noSuit":
      return avoid((t) => t.plays.some((p) => p.card.suit === spec.suit));
    case "noValue":
      return avoid((t) => t.plays.some((p) => p.card.value === spec.value));
    case "suitCards": {
      const have = cardsWonBy(tricks, owner, (x) => x.suit === spec.suit);
      if (have >= spec.n) return "done";
      const best = SUIT_MAX - cardsWonByOthers(tricks, owner, (x) => x.suit === spec.suit);
      return best < spec.n || end ? "failed" : "pending";
    }
    case "allOfValue": {
      const v = spec.value;
      if (cardsWonByOthers(tricks, owner, (x) => x.suit !== "trump" && x.value === v) > 0) return "failed";
      if (cardsWonBy(tricks, owner, (x) => x.suit !== "trump" && x.value === v) >= 4) return "done";
      return end ? "failed" : "pending";
    }
    case "moreSuitThan": {
      const a = cardsWonBy(tricks, owner, (x) => x.suit === spec.a);
      const b = cardsWonBy(tricks, owner, (x) => x.suit === spec.b);
      const maxA = SUIT_MAX - cardsWonByOthers(tricks, owner, (x) => x.suit === spec.a);
      if (maxA <= b) return "failed";
      return end ? done(a > b) : "pending";
    }
    case "exactTrumps": {
      const have = cardsWonBy(tricks, owner, (x) => x.suit === "trump");
      if (have > spec.n) return "failed";
      const left = TRUMP_COUNT - cardsWonByOthers(tricks, owner, (x) => x.suit === "trump");
      if (left < spec.n) return "failed";
      return end ? done(have === spec.n) : "pending";
    }
    case "winWithTrump": {
      const have = tricks.filter((t) => mine(t) && winCardOf(t).suit === "trump").length;
      if (have >= spec.n) return "done";
      let playedTrumps = 0;
      for (const t of tricks) for (const p of t.plays) if (p.card.suit === "trump") playedTrumps++;
      return have + Math.min(rem, TRUMP_COUNT - playedTrumps) < spec.n ? "failed" : "pending";
    }
    case "trickOdd":
      return exists((t) => t.plays.every((p) => p.card.value % 2 === 1));
    case "trickBelow":
      return exists((t) => t.plays.reduce((s, p) => s + p.card.value, 0) < spec.n);
    case "trickAbove":
      return exists((t) => t.plays.reduce((s, p) => s + p.card.value, 0) > spec.n);
    case "winWithOne":
      return exists((t) => winCardOf(t).value === 1);
    case "fullSuitsTrick":
      return exists((t) => !t.plays.some((p) => p.card.suit === "trump") && new Set(t.plays.map((p) => p.card.suit)).size === 4);
    case "noHighWin":
      return avoid((t) => {
        const wc = winCardOf(t);
        return wc.suit !== "trump" && wc.value >= spec.min;
      });
  }
}

/**
 * Evaluates every task still pending and applies order tokens: a task finished while a lower-numbered
 * task is not yet done fails (tasks finishing in the same trick count as done together).
 */
export function resolveTasks(tasks: readonly TaskInstance[], c: EvalCtx): { status: TaskStatus; outOfOrder: boolean }[] {
  const raw: TaskStatus[] = tasks.map((t) => (t.status !== "pending" || t.owner === null ? t.status : evalTask(taskById(t.id).spec, t.owner, c)));
  return tasks.map((t, i) => {
    if (t.status === "pending" && raw[i] === "done" && t.order !== undefined) {
      const blocked = tasks.some((o, j) => o.order !== undefined && o.order < t.order! && raw[j] !== "done");
      if (blocked) return { status: "failed" as TaskStatus, outOfOrder: true };
    }
    return { status: raw[i], outOfOrder: false };
  });
}

// ---- bot helpers ---------------------------------------------------------------------------

/**
 * How good it is for the task if `seat` wins a trick holding `plays` (about -1..1). Used only by bots
 * to rank moves when the status does not change immediately.
 */
export function desireIfWins(spec: TaskSpec, owner: number, seat: number, c: EvalCtx, plays: readonly Play[]): number {
  const tricks = c.tricks;
  const rem = Math.max(1, c.total - tricks.length);
  const w = winsOf(tricks, owner);
  const isOwner = seat === owner;
  const count = (f: (x: Card) => boolean) => plays.filter((p) => f(p.card)).length;
  switch (spec.kind) {
    case "exactTricks": {
      if (!isOwner) return 0;
      const need = spec.n - w;
      if (need <= 0) return -1;
      return need >= rem ? 1 : need / rem - 0.2;
    }
    case "atLeastTricks": {
      if (!isOwner) return 0;
      const need = spec.n - w;
      return need > 0 ? Math.min(1, need / rem + 0.2) : 0;
    }
    case "atMostTricks":
      return isOwner ? (w >= spec.n ? -1 : -(0.4 + (0.5 * w) / Math.max(1, spec.n))) : 0;
    case "mostTricks":
      return isOwner ? 0.5 : -0.1;
    case "moreThanCaptain":
      return isOwner ? 0.4 : seat === referenceSeat(owner, c.captain, c.n) ? -0.3 : 0;
    case "fewerThanCaptain":
      return isOwner ? -0.4 : seat === referenceSeat(owner, c.captain, c.n) ? 0.3 : 0;
    case "consecutive": {
      if (!isOwner) return 0;
      const last = tricks[tricks.length - 1];
      return last && last.winner === owner ? 0.8 : 0.25;
    }
    case "suitCards":
      return isOwner ? 0.2 * count((x) => x.suit === spec.suit) : 0;
    case "moreSuitThan":
      return isOwner ? 0.25 * (count((x) => x.suit === spec.a) - count((x) => x.suit === spec.b)) : 0;
    case "exactTrumps": {
      if (!isOwner) return 0;
      const have = cardsWonBy(tricks, owner, (x) => x.suit === "trump");
      const k = count((x) => x.suit === "trump");
      return k === 0 ? 0 : have < spec.n && have + k <= spec.n ? 1 : -0.8;
    }
    case "winWithTrump":
      return isOwner ? 0.2 : 0;
    case "onlyLastTrick":
      return isOwner ? -1 : 0;
    default:
      return 0;
  }
}

/** Rough fit (-1..1) of a task for the holder of `hand`, used by bots when drafting. */
export function handFit(spec: TaskSpec, hand: readonly Card[], n: number): number {
  const has = (r: CardRef) => hand.some((c) => matches(c, r));
  const total = Math.max(1, Math.floor(40 / n));
  // expected tricks: high cards and top trumps
  let strength = 0;
  for (const c of hand) {
    if (c.suit === "trump") strength += c.value >= 3 ? 0.9 : 0.5;
    else if (c.value === 9) strength += 0.7;
    else if (c.value === 8) strength += 0.35;
  }
  const exp = Math.min(total, strength);
  switch (spec.kind) {
    case "winCard":
      return has(spec.card) ? (spec.card.suit === "trump" || spec.card.value >= 8 ? 0.9 : 0.4) : -0.1;
    case "winCards":
      return spec.cards.filter(has).length / spec.cards.length - 0.2;
    case "winCardWith":
      return (has(spec.target) ? 0.3 : 0) + (has(spec.using) ? 0.4 : -0.3);
    case "exactTricks":
      return 1 - Math.abs(exp - spec.n) / 2;
    case "atLeastTricks":
      return exp >= spec.n ? 0.8 : 1 - (spec.n - exp) / 2;
    case "atMostTricks":
      return exp <= spec.n ? 0.8 : 1 - (exp - spec.n) / 2;
    case "mostTricks":
    case "moreThanCaptain":
      return exp / 3 - 0.2;
    case "fewerThanCaptain":
      return 0.5 - exp / 3;
    case "noSuit": {
      const mine = hand.filter((c) => c.suit === spec.suit);
      return mine.length === 0 ? 0.8 : 0.6 - 0.3 * mine.filter((c) => c.value >= 6).length;
    }
    case "noValue":
      return has({ suit: "pink", value: spec.value }) || hand.some((c) => c.value === spec.value) ? -0.2 : 0.4;
    case "suitCards":
      return hand.filter((c) => c.suit === spec.suit).length / spec.n - 0.4;
    case "noHighWin":
      return 0.5 - 0.3 * hand.filter((c) => c.suit !== "trump" && c.value >= spec.min).length;
    case "exactTrumps":
      return 1 - Math.abs(hand.filter((c) => c.suit === "trump").length - spec.n) / 2;
    case "winWithTrump":
      return hand.some((c) => c.suit === "trump") ? 0.4 : -0.3;
    default:
      return 0;
  }
}
