// Task definitions (built from catalog.ts + difficulty.ts), conflict analysis, redeal conditions, the offer
// builder and the generic evaluator with incremental result and early failure detection.

import type { Card, CardRef, Suit, TaskDef, TaskInstance, TaskSpec, TaskStatus, TrickRecord } from "./types";
import type { PlayerCount } from "./playerCounts";
import { SUITS, SUIT_MAX, TRUMP_COUNT } from "./playerCounts";
import { cardById, makeCard, matches, trickWinner } from "./rules";
import { CATALOG_ENTRIES } from "./catalog";
import { DIFFICULTY } from "./difficulty";

// ---- catalog ----------------------------------------------------------------------------

function buildCatalog(): TaskDef[] {
  const defs: TaskDef[] = [];
  for (const e of CATALOG_ENTRIES) {
    const row = DIFFICULTY[e.id];
    const difficulty: TaskDef["difficulty"] = {};
    for (const [i, n] of ([3, 4, 5] as PlayerCount[]).entries()) {
      if (e.counts && !e.counts.includes(n)) continue;
      const d = row ? row[i] : 3;
      if (d > 0) difficulty[n] = d;
    }
    if (Object.keys(difficulty).length > 0) defs.push({ id: e.id, text: e.text, difficulty, spec: e.spec });
  }
  return defs;
}

export const TASK_CATALOG: readonly TaskDef[] = buildCatalog();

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
  switch (spec.kind) {
    case "winCard": case "winCardLast": return [spec.card];
    case "winCards": return spec.cards;
    case "winCardWith": return [spec.target, spec.using];
    case "winCardWithTrump": return [spec.target];
    case "onlyTrumps": return spec.values.map((v) => ({ suit: "trump" as const, value: v }));
    default: return [];
  }
}

/** Captain-comparison tasks cannot be taken by the captain; neither can "win no summit cards" (he holds the 4). */
export function isCaptainBarred(spec: TaskSpec): boolean {
  return spec.kind === "moreThanCaptain" || spec.kind === "fewerThanCaptain" || spec.kind === "sameAsCaptain" || (spec.kind === "exactTrumps" && spec.n === 0);
}

/** Tasks that only make sense when more than one trick... or fit the number of tricks in this mission. */
export function specFits(spec: TaskSpec, total: number): boolean {
  switch (spec.kind) {
    case "exactTricks": case "atLeastTricks": return spec.n <= total;
    case "atMostTricks": return spec.n < total;
    case "trickNumber": return spec.k <= total;
    case "firstTricks": case "noneOfFirst": return spec.k < total;
    case "consecutive": case "exactRun": return spec.n < total;
    default: return true;
  }
}

// ---- conflicts between tasks -------------------------------------------------------------

interface Claim {
  cards: Set<number>; // cards the owner must win (or play, for "using" cards)
  avoid: ((c: Card) => boolean) | null; // cards the owner must not win
  winTricks: Set<number>; // trick indexes the owner must win
  avoidTricks: Set<number>; // trick indexes the owner must not win
  min: number; // fewest tricks the owner must win
  max: number;
  trumpExact: number | null; // exact number of summit cards the owner must win
  trumpNeed: number;
  rank: "most" | "fewest" | "majority" | null;
  cap: "more" | "fewer" | "same" | null;
}

function range(a: number, b: number): number[] {
  const r: number[] = [];
  for (let i = a; i < b; i++) r.push(i);
  return r;
}
const ids = (rs: CardRef[]) => rs.map((r) => makeCard(r.suit, r.value).id);

export function claimOf(spec: TaskSpec, total: number): Claim {
  const c: Claim = { cards: new Set(), avoid: null, winTricks: new Set(), avoidTricks: new Set(), min: 0, max: total, trumpExact: null, trumpNeed: 0, rank: null, cap: null };
  const win = (xs: number[]) => xs.forEach((x) => c.winTricks.add(x));
  const noWin = (xs: number[]) => xs.forEach((x) => c.avoidTricks.add(x));
  const ofCards = (rs: CardRef[]) => { for (const i of ids(rs)) c.cards.add(i); c.min = Math.max(c.min, 1); };
  switch (spec.kind) {
    case "winCard": ofCards([spec.card]); break;
    case "winCards": ofCards(spec.cards); break;
    case "winCardWith": ofCards([spec.target, spec.using]); break;
    case "winCardWithTrump": ofCards([spec.target]); break;
    case "winCardLast": ofCards([spec.card]); win([total - 1]); break;
    case "allOfValue": for (const s of SUITS) c.cards.add(makeCard(s, spec.value).id); c.min = 1; break;
    case "onlyTrumps": ofCards(spec.values.map((v) => ({ suit: "trump" as const, value: v }))); c.trumpExact = spec.values.length; c.trumpNeed = spec.values.length;
      c.avoid = (x) => x.suit === "trump" && !spec.values.includes(x.value); break;
    case "exactTrumps": c.trumpExact = spec.n; c.trumpNeed = spec.n; if (spec.n === 0) c.avoid = (x) => x.suit === "trump"; break;
    case "noSuit": c.avoid = (x) => x.suit === spec.suit; break;
    case "noSuits": c.avoid = (x) => (spec.suits as string[]).includes(x.suit); break;
    case "noValue": c.avoid = (x) => x.suit !== "trump" && x.value === spec.value; break;
    case "noValues": c.avoid = (x) => x.suit !== "trump" && spec.values.includes(x.value); break;
    case "exactTricks": c.min = c.max = spec.n; if (spec.n === 0) noWin(range(0, total)); break;
    case "atLeastTricks": c.min = spec.n; break;
    case "atMostTricks": c.max = spec.n; break;
    case "moreThanCaptain": c.cap = "more"; break;
    case "fewerThanCaptain": c.cap = "fewer"; break;
    case "sameAsCaptain": c.cap = "same"; break;
    case "mostTricks": c.rank = "most"; c.min = 1; break;
    case "fewestTricks": c.rank = "fewest"; break;
    case "moreThanOthers": c.rank = "majority"; c.min = Math.floor(total / 2) + 1; break;
    case "firstTrick": win([0]); c.min = 1; break;
    case "firstTricks": win(range(0, spec.k)); c.min = spec.k; break;
    case "lastTrick": win([total - 1]); c.min = 1; break;
    case "firstAndLast": win([0, total - 1]); c.min = 2; break;
    case "trickNumber": win([spec.k - 1]); c.min = 1; break;
    case "onlyFirstTrick": win([0]); noWin(range(1, total)); c.min = c.max = 1; break;
    case "onlyLastTrick": win([total - 1]); noWin(range(0, total - 1)); c.min = c.max = 1; break;
    case "noneOfFirst": noWin(range(0, spec.k)); c.max = total - spec.k; break;
    case "consecutive": case "exactRun": c.min = spec.n; break;
    case "trickWithValue": case "trickOdd": case "trickEven": case "trickAbove": case "trickBelow": case "trickRange": case "trickAllAbove": case "trickAllBelow":
    case "fullSuitsTrick": case "equalSuitsTrick": case "winValueWith": case "winWithTrump": c.min = 1; break;
    default: break;
  }
  return c;
}

/**
 * Whether two tasks can never both be satisfied, assuming they have different owners (`diff`) or the same
 * owner (`same`). A pair that is impossible either way is a dead offer; one that is impossible only for
 * different owners is acceptable when somebody takes both.
 */
export function conflictFlags(a: TaskSpec, b: TaskSpec, total: number): { diff: boolean; same: boolean } {
  const x = claimOf(a, total);
  const y = claimOf(b, total);
  let diff = false;
  let same = false;
  for (const i of x.cards) if (y.cards.has(i)) diff = true;
  for (const t of x.winTricks) if (y.winTricks.has(t)) diff = true;
  if (x.min + y.min > total) diff = true;
  if (x.trumpNeed + y.trumpNeed > TRUMP_COUNT) diff = true;
  if ((x.rank === "most" || x.rank === "majority") && (y.rank === "most" || y.rank === "majority")) diff = true;
  if (x.rank === "fewest" && y.rank === "fewest") diff = true;
  const hits = (cs: Set<number>, f: ((c: Card) => boolean) | null) => !!f && [...cs].some((i) => f(cardById(i)));
  if (hits(x.cards, y.avoid) || hits(y.cards, x.avoid)) same = true;
  for (const t of x.winTricks) if (y.avoidTricks.has(t)) same = true;
  for (const t of y.winTricks) if (x.avoidTricks.has(t)) same = true;
  if (x.min > y.max || y.min > x.max) same = true;
  if (x.trumpExact !== null && y.trumpExact !== null && x.trumpExact !== y.trumpExact) same = true;
  if (x.cap && y.cap && x.cap !== y.cap) same = true;
  const rk = [x.rank, y.rank];
  if (rk.includes("fewest") && (rk.includes("most") || rk.includes("majority"))) same = true;
  // captain comparisons: "more than the captain" and "most tricks" are fine together; two different comparisons are not
  return { diff, same };
}

/** Is this set of tasks playable? Unavoidable different-owner conflicts are only allowed when someone must take two tasks. */
export function offerIsPlayable(specs: readonly TaskSpec[], n: number, total: number): boolean {
  const m = specs.length;
  const diffPairs: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    if (!specFits(specs[i], total)) return false;
    for (let j = i + 1; j < m; j++) {
      const f = conflictFlags(specs[i], specs[j], total);
      if (f.diff && f.same) return false;
      if (f.diff) diffPairs.push([i, j]);
    }
  }
  if (diffPairs.length === 0) return true;
  // everybody takes at most one task unless there are more tasks than players
  if (m <= n) return false;
  // a task in conflict with two others cannot be absorbed by one owner; keep it simple: at most one pair
  return diffPairs.length === 1;
}

// ---- redeal conditions (summit cards) ----------------------------------------------------

/**
 * What a seat can possibly win among the summit cards: for every way of grouping the four summit plays into
 * tricks (a seat plays one card per trick, the holder of the highest summit in a trick wins all of them).
 */
function summitOutcomes(hands: readonly (readonly Card[])[]): { seat: number; won: number[]; tricks: number }[] {
  const holder = new Map<number, number>();
  hands.forEach((h, s) => h.forEach((c) => c.suit === "trump" && holder.set(c.value, s)));
  const values = [...holder.keys()].sort((a, b) => a - b);
  const res: { seat: number; won: number[]; tricks: number }[] = [];
  const parts: number[][][] = [];
  const rec = (i: number, groups: number[][]) => {
    if (i === values.length) { parts.push(groups.map((g) => g.slice())); return; }
    for (const g of groups) {
      if (g.some((v) => holder.get(v) === holder.get(values[i]))) continue;
      g.push(values[i]);
      rec(i + 1, groups);
      g.pop();
    }
    groups.push([values[i]]);
    rec(i + 1, groups);
    groups.pop();
  };
  rec(0, []);
  for (const p of parts) {
    const bySeat = new Map<number, { won: number[]; tricks: number }>();
    for (const g of p) {
      const top = Math.max(...g);
      const s = holder.get(top)!;
      const e = bySeat.get(s) ?? { won: [], tricks: 0 };
      e.won.push(...g);
      e.tricks++;
      bySeat.set(s, e);
    }
    for (let s = 0; s < hands.length; s++) {
      const e = bySeat.get(s);
      res.push({ seat: s, won: e ? e.won.sort() : [], tricks: e ? e.tricks : 0 });
    }
  }
  return res;
}

/**
 * Redeal condition: a deal in which nobody could complete a summit task cannot be played; the playing cards
 * are reshuffled and dealt again (tasks stay). This does not count as a failed attempt.
 */
export function dealIsDead(specs: readonly TaskSpec[], hands: readonly (readonly Card[])[]): boolean {
  let outcomes: ReturnType<typeof summitOutcomes> | null = null;
  const out = () => (outcomes ??= summitOutcomes(hands));
  const holderOf = (r: CardRef) => hands.findIndex((h) => h.some((c) => matches(c, r)));
  for (const sp of specs) {
    switch (sp.kind) {
      case "exactTrumps":
        if (!out().some((o) => o.won.length === sp.n)) return true;
        break;
      case "onlyTrumps":
        if (!out().some((o) => o.won.length === sp.values.length && sp.values.every((v) => o.won.includes(v)))) return true;
        break;
      case "winWithTrump":
        if (!out().some((o) => o.tricks >= sp.n)) return true;
        break;
      case "winCardWith":
        // the owner plays `using`, so another hand must hold the target
        if (sp.using.suit === "trump" && holderOf(sp.using) === holderOf(sp.target)) return true;
        break;
      case "winCardWithTrump": {
        // needs a hand holding a summit while a different hand holds the target
        const t = holderOf(sp.target);
        if (!hands.some((h, s) => s !== t && h.some((c) => c.suit === "trump"))) return true;
        break;
      }
      default:
        break;
    }
  }
  return false;
}

// ---- offer building ----------------------------------------------------------------------

export interface OfferOptions {
  total?: number; // tricks in the mission
  captainPicks?: number; // picks the captain must make from the tasks (barred tasks must not use them up)
}

/**
 * Offer building: draw random tasks (uniformly among those that still fit) until the difficulty sum equals
 * the target exactly, retrying until the set is playable (no contradictory combination that cannot be
 * split between owners, enough tasks the captain may take). If nothing fits any more the offer stops
 * slightly short.
 */
export function buildOffer(n: PlayerCount, target: number, rnd: () => number, o: OfferOptions = {}): TaskDef[] {
  const total = o.total ?? Math.floor(40 / n);
  const extra = o.captainPicks ?? 0;
  let best: TaskDef[] = [];
  let bestGap = Infinity;
  for (let attempt = 0; attempt < 120; attempt++) {
    const offer = buildOfferOnce(n, target, rnd, total, attempt > 60);
    const specs = offer.map((t) => t.spec);
    if (!offerIsPlayable(specs, n, total)) continue;
    const picks = offer.length < n ? 0 : Math.ceil(offer.length / n) + extra;
    const open = offer.filter((t) => !isCaptainBarred(t.spec)).length;
    if (picks > 0 && open < picks) continue;
    const gap = target - offer.reduce((s, t) => s + difficultyOf(t, n), 0);
    if (gap === 0) return offer;
    if (gap < bestGap) { best = offer; bestGap = gap; }
  }
  return best;
}

function buildOfferOnce(n: PlayerCount, target: number, rnd: () => number, total: number, strict: boolean): TaskDef[] {
  const pool = availableTasks(n).filter((t) => specFits(t.spec, total));
  const offer: TaskDef[] = [];
  let left = target;
  while (left > 0) {
    const fit = pool.filter((t) => {
      if (offer.includes(t) || difficultyOf(t, n) > left) return false;
      for (const o of offer) {
        const f = conflictFlags(o.spec, t.spec, total);
        if (f.diff && f.same) return false;
        if (strict && f.diff) return false; // late attempts: no unsplittable pair at all
      }
      return true;
    });
    if (fit.length === 0) break;
    const t = fit[Math.floor(rnd() * fit.length)];
    offer.push(t);
    left -= difficultyOf(t, n);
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
const isColour = (c: Card) => c.suit !== "trump";
/** The seat whose trick count the captain-comparison tasks look at (the captain cannot own them; fallback for old data). */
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
export function winsOf(tricks: readonly TrickRecord[], seat: number): number {
  let k = 0;
  for (const t of tricks) if (t.winner === seat) k++;
  return k;
}
const tsum = (t: TrickRecord) => t.plays.reduce((s, p) => s + p.card.value, 0);
const noTrump = (t: TrickRecord) => !t.plays.some((p) => p.card.suit === "trump");

/** Colour cards (matching `pred`) that have not been played yet. */
function unplayedColour(tricks: readonly TrickRecord[], pred: (c: Card) => boolean): Card[] {
  const played = new Set<number>();
  for (const t of tricks) for (const p of t.plays) played.add(p.card.id);
  const out: Card[] = [];
  for (let id = 0; id < SUITS.length * SUIT_MAX; id++) {
    const c = cardById(id);
    if (!played.has(id) && pred(c)) out.push(c);
  }
  return out;
}

/**
 * Status of one task after the given finished tricks. Never "pending" once every trick is played.
 * Failure is reported as soon as the task is impossible on public information. `prediction` is the
 * announced trick count of a predict task.
 */
export function evalTask(spec: TaskSpec, owner: number, c: EvalCtx, prediction?: number | null): TaskStatus {
  const tricks = c.tricks;
  const rem = c.total - tricks.length;
  const end = rem <= 0;
  const mine = (t: TrickRecord) => t.winner === owner;
  const w = winsOf(tricks, owner);
  const done = (b: boolean): TaskStatus => (b ? "done" : "failed");
  /** "achieve" task satisfied when some won trick matches; failed when none can any more (`possible` = still reachable). */
  const exists = (pred: (t: TrickRecord) => boolean, possible: () => boolean = () => true): TaskStatus =>
    tricks.some((t) => mine(t) && pred(t)) ? "done" : end || !possible() ? "failed" : "pending";
  /** "avoid" task: failed when a won trick matches, done at the end. */
  const avoid = (pred: (t: TrickRecord) => boolean): TaskStatus => (tricks.some((t) => mine(t) && pred(t)) ? "failed" : end ? "done" : "pending");
  const wonCards = (f: (x: Card) => boolean) => cardsWonBy(tricks, owner, f);
  const lostCards = (f: (x: Card) => boolean) => cardsWonByOthers(tricks, owner, f);
  const left = (f: (x: Card) => boolean) => unplayedColour(tricks, f).length; // colour cards still to come
  const enough = (f: (x: Card) => boolean, k: number) => left(f) >= k; // enough unplayed colour cards to build a trick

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
    case "winCardWithTrump": {
      const t = tricks.find((x) => trickHas(x, spec.target));
      if (t) return done(mine(t) && winCardOf(t).suit === "trump");
      let played = 0;
      for (const x of tricks) for (const p of x.plays) if (p.card.suit === "trump") played++;
      return end || played >= TRUMP_COUNT ? "failed" : "pending";
    }
    case "winValueWith": {
      const ok = (t: TrickRecord) => {
        const wc = winCardOf(t);
        if (wc.suit === "trump" || wc.value !== spec.using) return false;
        return t.plays.some((p) => p.card.id !== wc.id && isColour(p.card) && p.card.value === spec.target);
      };
      const stillPossible = () => (spec.target === spec.using ? left((x) => x.value === spec.target) >= 2 : left((x) => x.value === spec.target) >= 1 && left((x) => x.value === spec.using) >= 1);
      return exists(ok, stillPossible);
    }
    case "trickWithValue":
      return exists((t) => { const wc = winCardOf(t); return isColour(wc) && wc.value === spec.value; }, () => left((x) => x.value === spec.value) >= 1);
    case "winCardLast": {
      const t = tricks.find((x) => trickHas(x, spec.card));
      if (t) return done(mine(t) && t.index === c.total - 1);
      return end ? "failed" : "pending";
    }
    case "valueCount": {
      const f = (x: Card) => isColour(x) && x.value === spec.value;
      const have = wonCards(f);
      const best = 4 - lostCards(f);
      if (spec.cmp === "atLeast") return have >= spec.n ? "done" : best < spec.n ? "failed" : end ? "failed" : "pending";
      if (have > spec.n || best < spec.n) return "failed";
      return end || have + lostCards(f) === 4 ? done(have === spec.n) : "pending";
    }
    case "allOfValue": {
      const f = (x: Card) => isColour(x) && x.value === spec.value;
      if (lostCards(f) > 0) return "failed";
      if (wonCards(f) >= 4) return "done";
      return end ? "failed" : "pending";
    }
    case "suitCards": {
      const f = (x: Card) => x.suit === spec.suit;
      if (wonCards(f) >= spec.n) return "done";
      return SUIT_MAX - lostCards(f) < spec.n || end ? "failed" : "pending";
    }
    case "suitExact": {
      let resolved = true;
      for (const p of spec.parts) {
        const f = (x: Card) => x.suit === p.suit;
        const have = wonCards(f);
        const lost = lostCards(f);
        if (have > p.n || SUIT_MAX - lost < p.n) return "failed";
        if (have + lost < SUIT_MAX) resolved = false;
      }
      if (!end && !resolved) return "pending";
      return done(spec.parts.every((p) => wonCards((x) => x.suit === p.suit) === p.n));
    }
    case "eachSuit": {
      let all = true;
      for (const s of SUITS) {
        const f = (x: Card) => x.suit === s;
        if (wonCards(f) === 0) { all = false; if (lostCards(f) >= SUIT_MAX) return "failed"; }
      }
      if (all) return "done";
      return end ? "failed" : "pending";
    }
    case "wholeSuit": {
      let possible = false;
      for (const s of SUITS) {
        const f = (x: Card) => x.suit === s;
        if (wonCards(f) >= SUIT_MAX) return "done";
        if (lostCards(f) === 0) possible = true;
      }
      return end || !possible ? "failed" : "pending";
    }
    case "noSuit":
      return avoid((t) => t.plays.some((p) => p.card.suit === spec.suit));
    case "noSuits":
      return avoid((t) => t.plays.some((p) => (spec.suits as string[]).includes(p.card.suit)));
    case "noValue":
      return avoid((t) => t.plays.some((p) => isColour(p.card) && p.card.value === spec.value));
    case "noValues":
      return avoid((t) => t.plays.some((p) => isColour(p.card) && spec.values.includes(p.card.value)));
    case "moreSuitThan": {
      const a = wonCards((x) => x.suit === spec.a);
      const b = wonCards((x) => x.suit === spec.b);
      const maxA = SUIT_MAX - lostCards((x) => x.suit === spec.a);
      if (maxA <= b) return "failed";
      return end ? done(a > b) : "pending";
    }
    case "equalSuits": {
      const fa = (x: Card) => x.suit === spec.a;
      const fb = (x: Card) => x.suit === spec.b;
      const a = wonCards(fa), b = wonCards(fb);
      const ua = SUIT_MAX - lostCards(fa), ub = SUIT_MAX - lostCards(fb); // most each could end with
      if (Math.max(a, b, 1) > Math.min(ua, ub)) return "failed";
      if (end || (a + lostCards(fa) === SUIT_MAX && b + lostCards(fb) === SUIT_MAX)) return done(a === b && a >= 1);
      return "pending";
    }
    case "equalSuitsTrick":
      return exists((t) => {
        const a = t.plays.filter((p) => p.card.suit === spec.a).length;
        const b = t.plays.filter((p) => p.card.suit === spec.b).length;
        return a === b && a >= 1;
      }, () => left((x) => x.suit === spec.a) >= 1 && left((x) => x.suit === spec.b) >= 1);
    case "exactTrumps": {
      const f = (x: Card) => x.suit === "trump";
      const have = wonCards(f);
      if (have > spec.n) return "failed";
      if (TRUMP_COUNT - lostCards(f) < spec.n) return "failed";
      return end ? done(have === spec.n) : "pending";
    }
    case "onlyTrumps": {
      const won = new Set<number>();
      const lost = new Set<number>();
      for (const t of tricks) for (const p of t.plays) if (p.card.suit === "trump") (mine(t) ? won : lost).add(p.card.value);
      for (const v of won) if (!spec.values.includes(v)) return "failed";
      for (const v of lost) if (spec.values.includes(v)) return "failed";
      if (spec.values.every((v) => won.has(v)) && (end || won.size + lost.size === TRUMP_COUNT)) return "done";
      return end ? "failed" : "pending";
    }
    case "winWithTrump": {
      const have = tricks.filter((t) => mine(t) && winCardOf(t).suit === "trump").length;
      if (have >= spec.n) return "done";
      let playedTrumps = 0;
      for (const t of tricks) for (const p of t.plays) if (p.card.suit === "trump") playedTrumps++;
      return have + Math.min(rem, TRUMP_COUNT - playedTrumps) < spec.n ? "failed" : "pending";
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
    case "sameAsCaptain": {
      const o = winsOf(tricks, referenceSeat(owner, c.captain, c.n));
      if (Math.abs(w - o) > rem) return "failed";
      return end ? done(w === o) : "pending";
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
    case "fewestTricks": {
      let ok = true;
      for (let s = 0; s < c.n; s++) {
        if (s === owner) continue;
        const o = winsOf(tricks, s);
        if (w >= o + rem) return "failed";
        if (w >= o) ok = false;
      }
      return end ? done(ok) : "pending";
    }
    case "moreThanOthers": {
      if (2 * w > c.total) return "done";
      return 2 * (w + rem) <= c.total ? "failed" : "pending";
    }
    case "predict": {
      if (prediction === undefined || prediction === null) return end ? "failed" : "pending";
      if (w > prediction || w + rem < prediction) return "failed";
      return end ? done(w === prediction) : "pending";
    }
    case "onlyFirstTrick":
      if (tricks.length >= 1 && !mine(tricks[0])) return "failed";
      if (tricks.some((t) => t.index > 0 && mine(t))) return "failed";
      return end ? done(mine(tricks[0])) : "pending";
    case "onlyLastTrick":
      if (tricks.some((t) => mine(t) && t.index < c.total - 1)) return "failed";
      return end ? done(w === 1) : "pending";
    case "firstTrick":
      return tricks.length >= 1 ? done(mine(tricks[0])) : "pending";
    case "firstTricks": {
      for (let i = 0; i < Math.min(spec.k, tricks.length); i++) if (!mine(tricks[i])) return "failed";
      return tricks.length >= spec.k ? "done" : "pending";
    }
    case "lastTrick":
      return end ? done(mine(tricks[c.total - 1])) : "pending";
    case "firstAndLast":
      if (tricks.length >= 1 && !mine(tricks[0])) return "failed";
      return end ? done(mine(tricks[c.total - 1])) : "pending";
    case "trickNumber":
      if (spec.k > c.total) return "failed";
      return tricks.length >= spec.k ? done(mine(tricks[spec.k - 1])) : "pending";
    case "noneOfFirst": {
      for (let i = 0; i < Math.min(spec.k, tricks.length); i++) if (mine(tricks[i])) return "failed";
      return tricks.length >= spec.k ? "done" : "pending";
    }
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
    case "exactRun": {
      // a streak of exactly n: done once such a streak is closed by a lost trick (or the end); a longer streak does not count
      let run = 0;
      for (const t of tricks) {
        if (mine(t)) run++;
        else { if (run === spec.n) return "done"; run = 0; }
      }
      if (run === spec.n && end) return "done";
      if (end) return "failed";
      const canStart = rem >= spec.n + (tricks.length > 0 && mine(tricks[tricks.length - 1]) ? 1 : 0);
      const canContinue = run > 0 && run <= spec.n && spec.n - run <= rem;
      return canStart || canContinue ? "pending" : "failed";
    }
    case "neverInRow":
      for (let i = 1; i < tricks.length; i++) if (mine(tricks[i]) && mine(tricks[i - 1])) return "failed";
      return end ? "done" : "pending";
    case "neverLead":
      for (const t of tricks) if (t.leader === owner && (spec.suits as string[]).includes(t.plays[0].card.suit)) return "failed";
      return end ? "done" : "pending";
    case "trickOdd":
      return exists((t) => noTrump(t) && t.plays.every((p) => p.card.value % 2 === 1), () => enough((x) => x.value % 2 === 1, c.n));
    case "trickEven":
      return exists((t) => noTrump(t) && t.plays.every((p) => p.card.value % 2 === 0), () => enough((x) => x.value % 2 === 0, c.n));
    case "trickBelow":
      return exists((t) => noTrump(t) && tsum(t) < spec.n, () => lowestSum(tricks, c.n) < spec.n);
    case "trickAbove":
      return exists((t) => noTrump(t) && tsum(t) > spec.n, () => highestSum(tricks, c.n) > spec.n);
    case "trickRange":
      return exists((t) => noTrump(t) && tsum(t) >= spec.min && tsum(t) <= spec.max, () => lowestSum(tricks, c.n) <= spec.max && highestSum(tricks, c.n) >= spec.min);
    case "trickAllAbove":
      return exists((t) => noTrump(t) && t.plays.every((p) => p.card.value > spec.n), () => enough((x) => x.value > spec.n, c.n));
    case "trickAllBelow":
      return exists((t) => noTrump(t) && t.plays.every((p) => p.card.value < spec.n), () => enough((x) => x.value < spec.n, c.n));
    case "fullSuitsTrick":
      return exists((t) => noTrump(t) && new Set(t.plays.map((p) => p.card.suit)).size === 4, () => c.n >= 4 && SUITS.every((s) => left((x) => x.suit === s) >= 1));
    case "noHighWin":
      return avoid((t) => {
        const wc = winCardOf(t);
        return isColour(wc) && wc.value >= spec.min;
      });
  }
}

function lowestSum(tricks: readonly TrickRecord[], n: number): number {
  const v = unplayedColour(tricks, () => true).map((x) => x.value).sort((a, b) => a - b);
  return v.length < n ? Infinity : v.slice(0, n).reduce((s, x) => s + x, 0);
}
function highestSum(tricks: readonly TrickRecord[], n: number): number {
  const v = unplayedColour(tricks, () => true).map((x) => x.value).sort((a, b) => b - a);
  return v.length < n ? -Infinity : v.slice(0, n).reduce((s, x) => s + x, 0);
}

/**
 * Evaluates every task still pending and applies order tokens: a task finished while a lower-numbered
 * task is not yet done fails (tasks finishing in the same trick count as done together).
 */
export function resolveTasks(tasks: readonly TaskInstance[], c: EvalCtx): { status: TaskStatus; outOfOrder: boolean }[] {
  const raw: TaskStatus[] = tasks.map((t) => (t.status !== "pending" || t.owner === null ? t.status : evalTask(taskById(t.id).spec, t.owner, c, t.prediction)));
  return tasks.map((t, i) => {
    if (t.status === "pending" && raw[i] === "done" && t.order !== undefined) {
      const blocked = tasks.some((o, j) => o.order !== undefined && o.order < t.order! && raw[j] !== "done");
      if (blocked) return { status: "failed" as TaskStatus, outOfOrder: true };
    }
    return { status: raw[i], outOfOrder: false };
  });
}

export { winsOf as trickWins };
export type { Suit };
