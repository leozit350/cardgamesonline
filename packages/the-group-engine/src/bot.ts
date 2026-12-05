// The Group bots. They see only a PlayerView (never full state): own hand, public tricks, tasks,
// communications and (own) signal exchange.
//
// Play policy ("normal"): every legal card is scored by the expected effect on all tasks of the
// table. The trick winner is predicted from beliefs about the unseen cards (voids inferred from
// not following suit, communicated facts, cards known to sit in a hand); each possible winner is
// scored by re-running the task evaluator on the hypothetical finished trick, plus a per-kind
// "desire" for who should win. Easy adds noise and slips; hard samples hidden hands consistent
// with the public information and rolls the normal policy out to the end of the mission, choosing
// the card with the best success rate. Rollouts are capped by a simulated-move budget (and by
// wall-clock time where a clock exists), because Workers do not advance the clock during CPU work.

import type { Action, Card, Fact, GameState, Play, PlayerView, TaskInstance, TaskSpec, TrickRecord } from "./types";
import { DECK_SIZE, SUITS } from "./playerCounts";
import { TRUMP4_ID } from "./rules";
import { beats, cardById, legalPlays, suitIndex, trickWinner, trueFacts } from "./rules";
import { conflictFlags, difficultyOf, isCaptainBarred, resolveTasks, targetCards, taskById, type EvalCtx } from "./tasks";
import { desireIfWins, handFit, liability as liabilityOf, predictTricks } from "./taskAi";
import type { PlayerCount } from "./playerCounts";
import { endgameVote, inhumanDraft, inhumanPlay } from "./inhuman";
import { viewFor } from "./view";

declare const performance: { now(): number } | undefined;

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

/**
 * Thinking time (ms) of the strong bots when a browser computes them (solo games and delegated online bots).
 * hard = the strength the solo hard bot has always had; inhuman may think up to ~1.2 s per play (the draft uses 1.5x).
 */
export const CLIENT_BOT_BUDGET_MS = { hard: 100, inhuman: 1200 } as const;

export interface BotOptions {
  /** Time budget for hard-bot rollouts (ms). Also converted to a simulated-move cap. */
  budgetMs?: number;
}

/** Simulated card plays per millisecond of budget (calibrated; the cap is what bounds work on Workers). */
const MOVES_PER_MS = 30;
const DEFAULT_MOVES = 3000;
/** Below this budget (ms) the hard bot keeps the cheap single-pass search (a paired race needs a few deals). */
const HARD_RACE_MIN_MS = 10;
/** Normal bot endgame look-ahead (server side: keep it to a couple of milliseconds). */
export const NORMAL_ENDGAME = { tricks: 3, deals: 6, nodes: 150 };
/** Score cost of playing a card in the trick right after announcing it (small: a clearly better play still wins). */
const FRESH_PLAY_PENALTY = 0.9;
/** The strong bot adds the exact solver to its search once this few tricks are left. */
const HARD_EXACT_TRICKS = 4;
const NS = SUITS.length + 1; // suit indices 0..3 + trump

// ---- public knowledge ----------------------------------------------------------------------

export interface Ctx {
  n: number;
  captain: number;
  total: number;
  tricks: TrickRecord[];
  cur: Play[];
  leader: number;
  tasks: TaskInstance[];
  diffs: number[];
  handCounts: number[];
  loc: Int8Array; // seat known to hold the card, -1 unknown
  played: Uint8Array;
  lo: number[][]; // [seat][suitIndex] lowest value the seat can still hold
  hi: number[][]; // highest value (0 = void)
  commUsed: boolean[];
  /** [seat] card announced in the reveal window before the current trick (-1: none); playing it now tells nobody anything */
  freshComm: number[];
  noComm: boolean;
}

export function suitIndexOf(c: Card): number {
  return suitIndex(c.suit);
}

function suitMax(si: number): number {
  return si === SUITS.length ? 4 : 9;
}

function noteVoid(ctx: Ctx, plays: readonly Play[]): void {
  if (plays.length === 0) return;
  const led = plays[0].card.suit;
  const li = suitIndex(led);
  for (let i = 1; i < plays.length; i++) if (plays[i].card.suit !== led) ctx.hi[plays[i].seat][li] = 0;
}

export function buildCtx(v: PlayerView): Ctx {
  const n = v.numPlayers;
  const ctx: Ctx = {
    n,
    captain: v.captain,
    total: v.totalTricks,
    tricks: v.tricks.slice(),
    cur: v.trick.slice(),
    leader: v.leader,
    // a teammate's secret prediction cannot be played around: leave such tasks out of the bot's plans
    tasks: v.tasks.map((t) => (t.owner !== v.viewer && t.predicted && t.prediction === null ? { ...t, status: "done" as const } : { ...t })),
    diffs: v.tasks.map((t) => difficultyOf(taskById(t.id), n as PlayerCount)),
    handCounts: v.seats.map((s) => s.handCount),
    loc: new Int8Array(DECK_SIZE).fill(-1),
    played: new Uint8Array(DECK_SIZE),
    lo: Array.from({ length: n }, () => Array.from({ length: NS }, () => 1)),
    hi: Array.from({ length: n }, () => Array.from({ length: NS }, (_, si) => suitMax(si))),
    commUsed: v.seats.map((s) => s.commUsed),
    freshComm: v.seats.map(() => -1),
    noComm: v.modifiers.some((m) => m.type === "noComm"),
  };
  for (const t of v.tricks) {
    for (const p of t.plays) ctx.played[p.card.id] = 1;
    noteVoid(ctx, t.plays);
  }
  for (const p of v.trick) ctx.played[p.card.id] = 1;
  noteVoid(ctx, v.trick);
  for (const c of v.comms) {
    const si = suitIndex(c.card.suit);
    if (!c.played && c.at !== undefined && c.at === v.tricks.length) ctx.freshComm[c.seat] = c.card.id;
    if (!c.played) ctx.loc[c.card.id] = c.seat;
    if (c.fact === "highest") ctx.hi[c.seat][si] = Math.min(ctx.hi[c.seat][si], c.card.value - 1);
    else if (c.fact === "lowest") ctx.lo[c.seat][si] = Math.max(ctx.lo[c.seat][si], c.card.value + 1);
    else ctx.hi[c.seat][si] = 0;
  }
  // the captain is whoever was dealt the summit 4 (and summits are never passed): public from the start
  if (v.viewer !== v.captain && !ctx.played[TRUMP4_ID]) ctx.loc[TRUMP4_ID] = v.captain;
  if (v.signal && v.signal.sent && v.signal.sentTo !== null && !ctx.played[v.signal.sent.id]) ctx.loc[v.signal.sent.id] = v.signal.sentTo;
  return ctx;
}

export function cloneCtx(c: Ctx): Ctx {
  return {
    ...c,
    tricks: c.tricks.slice(),
    cur: c.cur.slice(),
    tasks: c.tasks.map((t) => ({ ...t })),
    handCounts: c.handCounts.slice(),
    loc: c.loc.slice(),
    played: c.played.slice(),
    lo: c.lo.map((r) => r.slice()),
    hi: c.hi.map((r) => r.slice()),
    commUsed: c.commUsed.slice(),
    freshComm: c.freshComm.slice(),
  };
}

function evalCtxOf(ctx: Ctx, tricks: readonly TrickRecord[]): EvalCtx {
  return { n: ctx.n, captain: ctx.captain, total: ctx.total, tricks };
}

export interface Beliefs {
  unseen: Card[];
  P: number[][]; // [k][seat] probability that unseen[k] sits in that seat's hand
  badFrac?: Map<number, number>;
}

export function beliefs(ctx: Ctx, me: number, hand: readonly Card[]): Beliefs {
  const mine = new Set<number>();
  for (const c of hand) mine.add(c.id);
  const unseen: Card[] = [];
  const kc = new Array<number>(ctx.n).fill(0);
  for (let id = 0; id < DECK_SIZE; id++) {
    if (ctx.played[id] || mine.has(id)) continue;
    unseen.push(cardById(id));
    if (ctx.loc[id] >= 0) kc[ctx.loc[id]]++;
  }
  const free = ctx.handCounts.map((h, j) => Math.max(0.01, h - kc[j]));
  const P: number[][] = [];
  for (const x of unseen) {
    const row = new Array<number>(ctx.n).fill(0);
    if (ctx.loc[x.id] >= 0) row[ctx.loc[x.id]] = 1;
    else {
      const si = suitIndex(x.suit);
      let sum = 0;
      for (let j = 0; j < ctx.n; j++) {
        if (j === me || ctx.lo[j][si] > x.value || ctx.hi[j][si] < x.value) continue;
        row[j] = free[j];
        sum += free[j];
      }
      if (sum === 0) for (let j = 0; j < ctx.n; j++) if (j !== me) { row[j] = free[j]; sum += free[j]; }
      for (let j = 0; j < ctx.n; j++) row[j] /= sum || 1;
    }
    P.push(row);
  }
  return { unseen, P };
}

// ---- trick prediction and scoring ----------------------------------------------------------

interface Outcome {
  winner: number;
  p: number;
}

function outcomes(ctx: Ctx, B: Beliefs, me: number, plays: Play[], val?: (winner: number) => number): Outcome[] {
  const best = trickWinner(plays);
  const led = plays[0].card.suit;
  const li = suitIndex(led);
  const later: number[] = [];
  for (let k = plays.length; k < ctx.n; k++) later.push((ctx.leader + k) % ctx.n);
  if (later.length === 0) return [{ winner: best.seat, p: 1 }];
  const out: Outcome[] = [];
  let stay = 1;
  for (const j of later) {
    // probability that j can and will beat the current best
    let voidP = 1;
    for (let k = 0; k < B.unseen.length; k++) if (B.unseen[k].suit === led) voidP *= 1 - B.P[k][j];
    let none = 1;
    for (let k = 0; k < B.unseen.length; k++) {
      const x = B.unseen[k];
      if (!beats(x, best.card, led)) continue;
      const f = x.suit === led ? 1 : voidP;
      none *= 1 - B.P[k][j] * f;
    }
    let q = 1 - none;
    if (val && q > 0) {
      // Teammates share the goal: a seat that could also decline to take the trick does so when taking it is worse for
      // the table. Only a seat that is forced (its sole cards of the led suit are higher) is sure to take it.
      let pBeat = 1, pLow = 1;
      for (let k = 0; k < B.unseen.length; k++) {
        const x = B.unseen[k];
        if (x.suit !== led) continue;
        if (beats(x, best.card, led)) pBeat *= 1 - B.P[k][j]; else pLow *= 1 - B.P[k][j];
      }
      const forced = Math.min(q, (1 - pBeat) * pLow);
      if (q - forced > 0.01 && val(j) < val(best.seat) - 0.5) q = forced + (q - forced) * 0.12;
    }
    if (q > 0) out.push({ winner: j, p: stay * q });
    stay *= 1 - q;
  }
  void li;
  out.push({ winner: best.seat, p: stay });
  return out;
}

function cardCost(c: Card): number {
  return c.suit === "trump" ? 0.05 * (c.value + 1) : 0.01 * c.value;
}

function scoreOutcome(ctx: Ctx, plays: Play[], winner: number): number {
  const rec: TrickRecord = { index: ctx.tricks.length, leader: ctx.leader, plays, winner };
  const after = resolveTasks(ctx.tasks, evalCtxOf(ctx, ctx.tricks.concat(rec)));
  const before = evalCtxOf(ctx, ctx.tricks);
  let s = 0;
  for (let i = 0; i < ctx.tasks.length; i++) {
    const t = ctx.tasks[i];
    if (t.status !== "pending") continue;
    const r = after[i].status;
    if (r === "done") s += 3 + 0.25 * ctx.diffs[i];
    else if (r === "failed") s -= 50;
    else s += desireIfWins(taskById(t.id).spec, t.owner as number, winner, before, plays, t) * (0.5 + 0.1 * ctx.diffs[i]);
  }
  return s;
}

function liability(ctx: Ctx, me: number, c: Card): number {
  return liabilityOf(ctx.tasks, me, c, (id) => taskById(id).spec);
}

/** Cards a task's owner needs to survive (play inside a trick he wins), by owner. */
function protectedRefs(spec: TaskSpec): { suit: string; value: number }[] {
  switch (spec.kind) {
    case "winCard": case "winCardLast": return [spec.card];
    case "winCards": return spec.cards;
    case "winCardWith": return [spec.target, spec.using];
    case "winCardWithTrump": return [spec.target];
    case "onlyTrumps": return spec.values.map((v) => ({ suit: "trump", value: v }));
    default: return [];
  }
}

/** Probability that seat j holds `x` and has no other unseen card of its suit (so it must play x when the suit is led). */
function forcedProb(B: Beliefs, k: number, j: number): number {
  let p = B.P[k][j];
  if (p <= 0) return 0;
  const suit = B.unseen[k].suit;
  for (let y = 0; y < B.unseen.length; y++) if (y !== k && B.unseen[y].suit === suit) p *= 1 - B.P[y][j];
  return p;
}

/**
 * Cheap task-safety term for a move (negative = harmful). Uses only public knowledge and my hand:
 *  - leading a card that forces a teammate's needed card (target / own "using" card / wanted summit) out under it;
 *  - leading a summit that the captain's still unplayed summit 4 overtakes (hands the lead away);
 *  - leaving a trick that an "avoid" task owner may be forced to win while others dump bad cards on it.
 */
function safety(ctx: Ctx, B: Beliefs, me: number, c: Card, plays: Play[], winP: number[]): number {
  let pen = 0;
  const lead = ctx.cur.length === 0;
  if (lead) {
    for (let ti = 0; ti < ctx.tasks.length; ti++) {
      const t = ctx.tasks[ti];
      if (t.status !== "pending" || t.owner === null || t.owner === me) continue;
      const w = 4 + 0.5 * ctx.diffs[ti];
      for (const r of protectedRefs(taskById(t.id).spec)) {
        if (r.suit !== c.suit || r.value >= c.value) continue;
        const k = B.unseen.findIndex((x) => x.suit === r.suit && x.value === r.value);
        if (k < 0) continue; // played, or in my hand
        let pf = 0;
        for (let j = 0; j < ctx.n; j++) if (j !== me) pf += forcedProb(B, k, j) * (j === t.owner ? 1 : 0.4);
        pen += w * Math.min(1, pf);
      }
    }
    // a summit lead while the captain's summit 4 is out only hands over the lead
    if (c.suit === "trump" && c.value < 4 && me !== ctx.captain && !ctx.played[TRUMP4_ID]) {
      let needed = false;
      for (const t of ctx.tasks) if (t.status === "pending" && t.owner === me) for (const r of protectedRefs(taskById(t.id).spec)) if (r.suit === "trump" && r.value === c.value) needed = true;
      if (!needed) pen += 0.7;
    }
  }
  // owners of "avoid" tasks who may have to win this trick while the rest of the table adds bad cards
  const led = plays[0].card.suit;
  const later: number[] = [];
  for (let k = plays.length; k < ctx.n; k++) later.push((ctx.leader + k) % ctx.n);
  if (later.length > 0) {
    for (let ti = 0; ti < ctx.tasks.length; ti++) {
      const t = ctx.tasks[ti];
      if (t.status !== "pending" || t.owner === null || t.owner === me) continue;
      const o = t.owner;
      const frac = badFraction(ctx, B, ti, led);
      if (frac === 0) continue;
      const adders = later.filter((j) => j !== o).length;
      const pAdd = 1 - Math.pow(1 - 0.6 * frac, adders);
      pen += 12 * winP[o] * pAdd;
    }
  }
  return -pen;
}

const SUIT_KEY: Record<string, number> = { pink: 0, blue: 1, green: 2, yellow: 3, trump: 4 };

/** Share of the unseen cards of `led` that would spoil task `ti` for its owner (cached per belief set). */
function badFraction(ctx: Ctx, B: Beliefs, ti: number, led: string): number {
  const cache = (B.badFrac ??= new Map<number, number>());
  const key = ti * 8 + SUIT_KEY[led];
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const t = ctx.tasks[ti];
  let tot = 0, bad = 0;
  for (const x of B.unseen) {
    if (x.suit !== led) continue;
    tot++;
    if (liabilityOf([t], t.owner as number, x, (id) => taskById(id).spec) > 0) bad++;
  }
  const r = tot === 0 ? 0 : bad / tot;
  cache.set(key, r);
  return r;
}

function scoreCard(ctx: Ctx, B: Beliefs, me: number, c: Card): number {
  const plays = ctx.cur.concat({ seat: me, card: c });
  let s = 0;
  let pWin = 0;
  const winP = new Array<number>(ctx.n).fill(0);
  const vals = new Map<number, number>();
  const val = (w: number): number => {
    let v = vals.get(w);
    if (v === undefined) { v = scoreOutcome(ctx, plays, w); vals.set(w, v); }
    return v;
  };
  for (const o of outcomes(ctx, B, me, plays, val)) {
    if (o.p >= 0.04) s += o.p * val(o.winner);
    winP[o.winner] += o.p;
    if (o.winner === me) pWin += o.p;
  }
  // a card announced just now should be kept for a later trick: playing it at once tells nobody anything
  const fresh = ctx.freshComm[me] === c.id ? FRESH_PLAY_PENALTY : 0;
  return s + 1.2 * liability(ctx, me, c) * (1 - pWin) - cardCost(c) + safety(ctx, B, me, c, plays, winP) - fresh;
}

export function rankCards(ctx: Ctx, me: number, hand: readonly Card[]): { card: Card; score: number }[] {
  const B = beliefs(ctx, me, hand);
  return legalPlays(hand, ctx.cur)
    .map((card) => ({ card, score: scoreCard(ctx, B, me, card) }))
    .sort((a, b) => b.score - a.score);
}

// ---- simulation (hard rollouts) -------------------------------------------------------------

export function simPlay(ctx: Ctx, hands: Card[][], seat: number, card: Card): "going" | "won" | "lost" {
  const h = hands[seat];
  h.splice(h.findIndex((c) => c.id === card.id), 1);
  ctx.handCounts[seat]--;
  ctx.played[card.id] = 1;
  ctx.loc[card.id] = -1;
  ctx.cur.push({ seat, card });
  if (ctx.cur.length === 1) ctx.leader = seat;
  if (ctx.cur.length > 1 && card.suit !== ctx.cur[0].card.suit) ctx.hi[seat][suitIndex(ctx.cur[0].card.suit)] = 0;
  if (ctx.cur.length < ctx.n) return "going";
  const winner = trickWinner(ctx.cur).seat;
  const rec: TrickRecord = { index: ctx.tricks.length, leader: ctx.leader, plays: ctx.cur, winner };
  ctx.tricks.push(rec);
  ctx.freshComm.fill(-1);
  ctx.cur = [];
  ctx.leader = winner;
  const res = resolveTasks(ctx.tasks, evalCtxOf(ctx, ctx.tricks));
  let failed = false;
  res.forEach((r, i) => {
    if (ctx.tasks[i].status === "pending" && r.status !== "pending") {
      ctx.tasks[i].status = r.status;
      if (r.status === "failed") failed = true;
    }
  });
  if (failed) return "lost";
  if (ctx.tasks.every((t) => t.status === "done")) return "won";
  if (ctx.tricks.length >= ctx.total) return "lost";
  return "going";
}

export function sampleHands(ctx: Ctx, me: number, hand: readonly Card[], rnd: () => number): Card[][] {
  const B = beliefs(ctx, me, hand);
  const hands: Card[][] = Array.from({ length: ctx.n }, () => []);
  hands[me] = hand.slice();
  const room = ctx.handCounts.slice();
  const rest: { x: Card; opts: number[] }[] = [];
  for (let k = 0; k < B.unseen.length; k++) {
    const x = B.unseen[k];
    if (ctx.loc[x.id] >= 0) {
      hands[ctx.loc[x.id]].push(x);
      room[ctx.loc[x.id]]--;
      continue;
    }
    const opts: number[] = [];
    for (let j = 0; j < ctx.n; j++) if (B.P[k][j] > 0) opts.push(j);
    rest.push({ x, opts });
  }
  // most constrained cards first, random among equals
  rest.sort((a, b) => a.opts.length - b.opts.length || rnd() - 0.5);
  for (const r of rest) {
    let cand = r.opts.filter((j) => room[j] > 0);
    if (cand.length === 0) cand = [...Array(ctx.n).keys()].filter((j) => j !== me && room[j] > 0);
    if (cand.length === 0) cand = [...Array(ctx.n).keys()].filter((j) => j !== me);
    let tot = 0;
    for (const j of cand) tot += room[j] > 0 ? room[j] : 0.01;
    let pick = rnd() * tot;
    let j = cand[cand.length - 1];
    for (const c of cand) {
      pick -= room[c] > 0 ? room[c] : 0.01;
      if (pick <= 0) { j = c; break; }
    }
    hands[j].push(r.x);
    room[j]--;
  }
  return hands;
}

export function rollout(ctx0: Ctx, hands0: Card[][], me: number, first: Card, budget: { moves: number }): number {
  const ctx = cloneCtx(ctx0);
  const hands = hands0.map((h) => h.slice());
  const st = simPlay(ctx, hands, me, first);
  budget.moves--;
  return finishRollout(ctx, hands, st, budget);
}

/** Plays a prepared position to the end of the mission with the normal policy; 1 = won, else partial credit. */
export function finishRollout(ctx: Ctx, hands: Card[][], st0: "going" | "won" | "lost", budget: { moves: number }): number {
  let st = st0;
  while (st === "going") {
    const seat = (ctx.leader + ctx.cur.length) % ctx.n;
    if (hands[seat].length === 0) { st = "lost"; break; }
    const ranked = rankCards(ctx, seat, hands[seat]);
    st = simPlay(ctx, hands, seat, ranked[0].card);
    budget.moves--;
  }
  if (st === "won") return 1;
  let done = 0;
  for (const t of ctx.tasks) if (t.status === "done") done++;
  return (0.3 * done) / Math.max(1, ctx.tasks.length);
}

function hardPick(ctx: Ctx, me: number, hand: readonly Card[], ranked: { card: Card; score: number }[], rnd: () => number, opts: BotOptions): Card {
  const cands = ranked.slice(0, 5);
  if (cands.length <= 1) return ranked[0].card;
  const budget = { moves: opts.budgetMs !== undefined ? Math.max(40, Math.floor(opts.budgetMs * MOVES_PER_MS)) : DEFAULT_MOVES };
  const deadline = opts.budgetMs !== undefined && typeof performance !== "undefined" && performance ? performance.now() + opts.budgetMs * 3 : Infinity;
  const tot = cands.map(() => 0);
  let samples = 0;
  do {
    const hands = sampleHands(ctx, me, hand, rnd);
    for (let i = 0; i < cands.length; i++) tot[i] += rollout(ctx, hands, me, cands[i].card, budget);
    samples++;
  } while (budget.moves > 0 && samples < 200 && (typeof performance === "undefined" || !performance || performance.now() < deadline));
  let best = 0;
  let bestV = -Infinity;
  for (let i = 0; i < cands.length; i++) {
    const v = tot[i] / samples + 0.03 * Math.max(-10, Math.min(10, cands[i].score));
    if (v > bestV) { bestV = v; best = i; }
  }
  return cands[best].card;
}

// ---- other decisions -------------------------------------------------------------------------

export function pendingTargets(ctx: Ctx): { ref: { suit: string; value: number }; owner: number }[] {
  const out: { ref: { suit: string; value: number }; owner: number }[] = [];
  ctx.tasks.forEach((t) => {
    if (t.status !== "pending" || t.owner === null) return;
    for (const r of targetCards(taskById(t.id).spec)) out.push({ ref: r, owner: t.owner });
  });
  return out;
}

/**
 * Communication value from my own "avoid" tasks (win no 1s/2s/3s, never win with an 8/9, ...): a lone high card of
 * a suit that teammates may fill with bad cards warns leaders; revealing a bad card as my highest invites harm.
 * Also warns before the trick a teammate must win.
 */
export function commProtect(ctx: Ctx, me: number, c: Card, f: Fact): number {
  let s = 0;
  const mineAvoid = ctx.tasks.filter((t) => t.status === "pending" && t.owner === me);
  if (mineAvoid.length > 0) {
    const spec = (id: string) => taskById(id).spec;
    const own = liabilityOf(mineAvoid, me, c, spec) > 0;
    let risk = false;
    for (let v = 1; v <= 9 && !risk; v++) risk = liabilityOf(mineAvoid, me, { suit: c.suit, value: v, id: -1 } as Card, spec) > 0;
    if (f === "only" && risk && !own && c.value >= 6) s += 2.2;
    if (f === "highest" && own) s -= 1.2;
  }
  for (const t of ctx.tasks) {
    if (t.status !== "pending" || t.owner === null || t.owner === me) continue;
    const sp = taskById(t.id).spec;
    if (sp.kind === "trickNumber" && ctx.tricks.length === sp.k - 1 && f === "only") s += 1.2;
  }
  return s;
}

/** How useful it is to tell the table `fact` about card `c` right now (higher = more useful). */
export function commScore(ctx: Ctx, me: number, c: Card, f: Fact): number {
  let s = 0;
  for (const t of pendingTargets(ctx)) if (t.ref.suit === c.suit && t.ref.value === c.value) s += t.owner === me ? 0.8 : 3;
  s += commProtect(ctx, me, c, f);
  // general information: a lone card also tells everyone the suit is void; a top or bottom card bounds the suit
  if (f === "only") s += 0.5 + 0.12 * c.value;
  else if (f === "highest") s += 0.15 * c.value;
  else s += 0.12 * (10 - c.value);
  return s;
}

/**
 * Whether (and what) to communicate before a trick starts. Task-relevant cards are announced at once, general
 * information only after a few tricks, so a player typically speaks up once per mission and not on trick 1.
 * `jitter` (a number in 0..1 from the caller) spreads the moment over the mission.
 */
export function chooseCommunication(ctx: Ctx, me: number, hand: readonly Card[], level: BotLevel = "normal", jitter = 0): Action | null {
  if (ctx.noComm || ctx.commUsed[me] || ctx.cur.length > 0 || hand.length === 0) return null;
  if (ctx.tasks.every((t) => t.status !== "pending")) return null;
  const t = ctx.tricks.length;
  if (t > 0.7 * ctx.total) return null;
  // inhuman: every seat shares its most useful fact at the first reveal window (simulation: early information beats waiting)
  const thr = level === "inhuman" ? -Infinity : (level === "easy" ? 2.6 : 2.2) - 0.4 * t + 0.5 * jitter;
  // the seat about to lead never announces the card it is going to lead: everyone sees it a moment later anyway
  const lead = ctx.leader === me && hand.length > 1 ? rankCards(ctx, me, hand)[0]?.card : undefined;
  // a follower cannot know the lead: a card of a suit that is likely to be led next is likely to be played at once
  const ledShare = ctx.leader === me ? null : suitShares(ctx, hand);
  let best: { card: Card; fact: Fact; s: number } | null = null;
  for (const c of hand) {
    if (lead && c.id === lead.id) continue;
    for (const f of trueFacts(hand, c)) {
      let s = commScore(ctx, me, c, f);
      if (ledShare) {
        const lone = hand.filter((x) => x.suit === c.suit).length === 1;
        s -= WASTE_WEIGHT * ledShare[suitIndex(c.suit)] * (lone ? 1 : 0.4);
      }
      if (best === null || s > best.s) best = { card: c, fact: f, s };
    }
  }
  return best && best.s >= thr ? { type: "communicate", cardId: best.card.id, fact: best.fact } : null;
}

/** Weight of the "revealed card gets played at once" risk in the communication score. */
const WASTE_WEIGHT = 3.5;

/** Rough chance that each suit is led next trick: its share of the cards I cannot see (summits count little). */
function suitShares(ctx: Ctx, hand: readonly Card[]): number[] {
  const mine = new Set(hand.map((c) => c.id));
  const cnt = new Array<number>(NS).fill(0);
  let tot = 0;
  for (let id = 0; id < DECK_SIZE; id++) {
    if (ctx.played[id] || mine.has(id)) continue;
    const si = suitIndex(cardById(id).suit);
    const w = si === NS - 1 ? 0.3 : 1;
    cnt[si] += w;
    tot += w;
  }
  return cnt.map((x) => (tot > 0 ? x / tot : 0));
}

/** Small deterministic pseudo-random number in 0..1 from public data (so repeated asks give the same answer). */
export function commJitter(view: PlayerView, me: number): number {
  let h = (view.tricks.length + 1) * 2654435761 + (me + 1) * 40503 + view.numPlayers * 97 + (view.totalTricks * 31);
  for (const t of view.tasks) for (let i = 0; i < t.id.length; i++) h = Math.imul(h ^ t.id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * A bot's communication for the moment before a trick starts. Open to every seat (not only the one to lead), so
 * controllers should ask the bots in turn order whenever the table is between tricks; returns null for "stay quiet".
 * Deterministic and cheap for every level (the strong levels share the heuristic here; their own play search
 * may still communicate on their turn).
 */
export function chooseBotCommunication(view: PlayerView, level: BotLevel): Action | null {
  const me = view.viewer;
  if (me === null || view.phase !== "play" || view.trick.length > 0) return null;
  const hand = view.seats[me].hand ?? [];
  if (view.seats[me].commUsed || hand.length === 0) return null;
  return chooseCommunication(buildCtx(view), me, hand, level, commJitter(view, me));
}

/** The first bot (from the leader on) that wants to communicate right now, or null. */
export function pendingBotCommunication(state: GameState, levelOf: (seat: number) => BotLevel | null): { seat: number; action: Action } | null {
  if (state.phase !== "play" || state.trick.length > 0) return null;
  const n = state.config.numPlayers;
  const pending = state.revealPending ?? [];
  for (let k = 0; k < n; k++) {
    const seat = (state.leader + k) % n;
    const level = levelOf(seat);
    if (level === null) continue;
    // reveal window: a pending bot decides at once (communicate, or pass)
    if (pending.includes(seat)) return { seat, action: chooseBotCommunication(viewFor(state, seat), level) ?? { type: "passReveal" } };
  }
  for (let k = 0; k < n; k++) {
    const seat = (state.leader + k) % n;
    const level = levelOf(seat);
    if (level === null || state.commUsed[seat]) continue;
    const action = chooseBotCommunication(viewFor(state, seat), level);
    if (action) return { seat, action };
  }
  return null;
}

/** Cards that help (`want`) or hurt (`avoid`) the owner of a task when they sit in the owner's own hand. */
function cardsFor(spec: TaskSpec): { want: { suit: string; value: number }[]; avoid: { suit: string; value: number }[] } {
  switch (spec.kind) {
    case "winCard": case "winCardLast": return { want: [spec.card], avoid: [] };
    case "winCards": return { want: spec.cards, avoid: [] };
    case "winCardWith": return { want: [spec.using], avoid: [spec.target] };
    case "winCardWithTrump": return { want: [], avoid: [spec.target] };
    default: return { want: [], avoid: [] };
  }
}
const sameCard = (r: { suit: string; value: number }, c: Card) => r.suit === c.suit && r.value === c.value;
/** How much giving card `c` to `owner` helps (+) or hurts (-) their tasks. */
function giftValue(v: PlayerView, owner: number, c: Card): number {
  let g = 0;
  for (const t of v.tasks) {
    if (t.owner !== owner || t.status !== "pending") continue;
    const f = cardsFor(taskById(t.id).spec);
    if (f.want.some((r) => sameCard(r, c))) g += 1;
    if (f.avoid.some((r) => sameCard(r, c))) g -= 1;
  }
  return g;
}

function choosePassCard(v: PlayerView, me: number, hand: readonly Card[]): Card {
  const n = v.numPlayers;
  const to = v.signal?.direction === "right" ? (me - 1 + n) % n : (me + 1) % n;
  let best: Card | null = null;
  let bestS = -Infinity;
  for (const c of hand) {
    if (c.suit === "trump") continue;
    const len = hand.filter((x) => x.suit === c.suit).length;
    let s = -0.1 * c.value + (len > 1 ? 0.2 : 0);
    s += 5 * giftValue(v, to, c);
    s -= 5 * Math.max(0, giftValue(v, me, c)); // my own tasks want it
    // a card of an avoided colour or value is best given away
    s += 0.8 * liabilityOf(v.tasks, me, c, (id) => taskById(id).spec);
    if (s > bestS) { bestS = s; best = c; }
  }
  return best as Card;
}

/**
 * How much passing a card in direction `d` would clearly help: a card I hold (and do not need) that the
 * neighbour on that side is asked to win, and surplus cards that endanger my own "avoid" tasks.
 */
function signalGain(v: PlayerView, me: number, hand: readonly Card[], d: "left" | "right"): number {
  const n = v.numPlayers;
  const to = d === "left" ? (me + 1) % n : (me - 1 + n) % n;
  let gain = 0;
  for (const c of hand) if (c.suit !== "trump" && giftValue(v, me, c) <= 0 && giftValue(v, to, c) > 0) gain += 1;
  const liab = hand.filter((c) => liabilityOf(v.tasks, me, c, (id) => taskById(id).spec) > 0).length;
  if (liab >= 2) gain += 0.6 * (liab - 1);
  return gain;
}

function chooseSignalVote(v: PlayerView, me: number, hand: readonly Card[], level: BotLevel): Action {
  if (!v.signal || level === "easy" || (globalThis as { __nosig?: boolean }).__nosig) return { type: "signalVote", choice: "none" };
  const earlier = v.signal.votes.find((x) => x === "left" || x === "right");
  // a bot never blocks a teammate who asked for it: the proposal is joined
  if (earlier) return { type: "signalVote", choice: earlier };
  const need = v.signalActive ? 0.5 : 1; // an already active token passes cards for free
  const l = signalGain(v, me, hand, "left"), r = signalGain(v, me, hand, "right");
  if (Math.max(l, r) >= need) return { type: "signalVote", choice: l >= r ? "left" : "right" };
  return { type: "signalVote", choice: "none" };
}

export function chooseTask(v: PlayerView, me: number, hand: readonly Card[], rnd: () => number, level: BotLevel): Action {
  let best = -1;
  let bestS = -Infinity;
  const n = v.numPlayers as PlayerCount;
  const mine = v.tasks.filter((t) => t.owner === me).map((t) => taskById(t.id).spec);
  v.tasks.forEach((t, i) => {
    if (t.owner !== null) return;
    const spec = taskById(t.id).spec;
    if (me === v.captain && isCaptainBarred(spec) && v.tasks.some((o) => o.owner === null && !isCaptainBarred(taskById(o.id).spec))) return;
    const d = difficultyOf(taskById(t.id), n);
    let s = handFit(spec, hand, v.numPlayers, me === v.captain) + 0.05 * d + rnd() * (level === "easy" ? 1.2 : 0.1);
    if (level !== "easy") {
      for (const m of mine) { const f = conflictFlags(m, spec, v.totalTricks); if (f.same) s -= 3; }
      for (const o of v.tasks) {
        if (o === t || o.id === t.id) continue;
        const os = taskById(o.id).spec;
        const f = conflictFlags(os, spec, v.totalTricks);
        if (!f.diff) continue;
        if (o.owner !== null && o.owner !== me) s -= 4; // a teammate already holds the rival of this task
        else if (o.owner === null) s -= 1; // I would be left with both
      }
    }
    if (s > bestS) { bestS = s; best = i; }
  });
  if (v.canPass && level !== "easy") {
    // others come after me and may suit the task better: the fewer seats are left behind me, the less picky I can be
    const after = (v.captain + n - me - 1 + n) % n;
    const thr = 0.4 * Math.min(1, after / (n - 1)) - 0.1;
    if (bestS < thr) return { type: "passTask" };
  }
  if (v.canPass && level === "easy" && rnd() < 0.2) return { type: "passTask" };
  if (best < 0) return { type: "passTask" };
  return { type: "takeTask", taskIndex: best };
}

/** Choose the action for `view.viewer`. Never stalls: throws only when the viewer has nothing to do. */
export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts: BotOptions = {}): Action {
  const me = view.viewer;
  if (me === null) throw new Error("spectators cannot act");
  const hand = view.seats[me].hand ?? [];
  if (view.phase === "draft") {
    if (view.turn !== me) throw new Error("not your turn");
    if (level === "inhuman") return inhumanDraft(view, me, hand, rng, opts);
    // hard: the simulated draft too, sized so that it takes about the hard budget (the draft scales its budget by 1.5)
    if (level === "hard" && (opts.budgetMs === undefined || opts.budgetMs >= HARD_RACE_MIN_MS)) {
      return inhumanDraft(view, me, hand, rng, { ...opts, budgetMs: (opts.budgetMs ?? CLIENT_BOT_BUDGET_MS.hard) / 1.5 });
    }
    return chooseTask(view, me, hand, rng, level);
  }
  if (view.phase === "signal" && view.signal) {
    if (view.signal.step === "vote") return chooseSignalVote(view, me, hand, level);
    return { type: "passCard", cardId: choosePassCard(view, me, hand).id };
  }
  if (view.phase === "predict") {
    const i = view.tasks.findIndex((t) => t.owner === me && taskById(t.id).spec.kind === "predict" && !t.predicted);
    if (i < 0) throw new Error("nothing to predict");
    let n = predictTricks(hand, view.numPlayers, view.tasks.filter((t, k) => t.owner === me && k !== i).map((t) => taskById(t.id).spec));
    if (level === "easy") n = Math.max(0, Math.min(view.totalTricks, n + Math.floor(rng() * 3) - 1));
    return { type: "predict", taskIndex: i, n };
  }
  if (view.phase !== "play") throw new Error("nothing to do");
  if (view.revealPending.includes(me)) return chooseBotCommunication(view, level) ?? { type: "passReveal" };
  if (view.revealPending.length > 0) throw new Error("waiting for the reveal window");
  if (view.turn !== me) throw new Error("not your turn");
  const ctx = buildCtx(view);
  if (level === "inhuman") return inhumanPlay(ctx, me, hand, rng, opts, true);
  // hard: the same paired determinized search as the inhuman level, on the (much smaller) hard budget
  if (level === "hard" && (opts.budgetMs === undefined || opts.budgetMs >= HARD_RACE_MIN_MS)) {
    return inhumanPlay(ctx, me, hand, rng, { ...opts, budgetMs: opts.budgetMs ?? CLIENT_BOT_BUDGET_MS.hard }, ctx.total - ctx.tricks.length <= HARD_EXACT_TRICKS);
  }
  const comm = chooseCommunication(ctx, me, hand, level, commJitter(view, me));
  if (comm) return comm;
  const ranked = rankCards(ctx, me, hand);
  if (level === "normal") {
    // the last tricks: a small exact look-ahead on a few sampled deals (work capped by solver nodes, not by a clock)
    const ev = endgameVote(ctx, me, hand, rng, NORMAL_ENDGAME.tricks, NORMAL_ENDGAME.deals, NORMAL_ENDGAME.nodes, ranked);
    if (ev) return { type: "play", cardId: ev.id };
  }
  if (level === "easy") {
    if (rng() < 0.12) return { type: "play", cardId: ranked[Math.floor(rng() * ranked.length)].card.id };
    for (const r of ranked) r.score += (rng() - 0.5) * 4;
    ranked.sort((a, b) => b.score - a.score);
    return { type: "play", cardId: ranked[0].card.id };
  }
  if (level === "hard") return { type: "play", cardId: hardPick(ctx, me, hand, ranked, rng, opts).id };
  return { type: "play", cardId: ranked[0].card.id };
}

export type { TaskSpec };
