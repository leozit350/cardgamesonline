// The "inhuman" bot. Still honest: it sees only a PlayerView (own hand plus public information), never the
// full state. It spends a large time budget on determinized search:
//   * hidden hands are sampled consistent with everything public (voids from not following suit, communicated
//     cards and their position meaning, cards known to sit in a hand);
//   * every candidate (each legal card, and each worthwhile communication) is rolled out to the end of the
//     mission with the normal policy on the SAME sampled deals (common random numbers), with successive
//     halving to concentrate samples on the contenders;
//   * in the draft every task choice is judged by simulating the rest of the draft and whole missions, so
//     tasks are picked by estimated success probability instead of a hand-fit heuristic.

import type { Action, Card, Fact, PlayerView, TaskInstance } from "./types";
import { DECK_SIZE } from "./playerCounts";
import { TRUMP4_ID, cardById, legalPlays, trueFacts } from "./rules";
import { isCaptainBarred, taskById } from "./tasks";
import { predictTricks } from "./taskAi";
import { makeSolver, type Solver } from "./solve";
import { buildCtx, chooseTask, commProtect, cloneCtx, finishRollout, pendingTargets, rankCards, rollout, sampleHands, suitIndexOf, type BotOptions, type Ctx } from "./bot";

declare const performance: { now(): number } | undefined;

const MOVES_PER_MS = 25;
const MAX_CANDIDATES = 8;
const MAX_COMM_OPTIONS = 3;
const COMM_MARGIN = 0.03;
/** Win-rate cost of playing the card announced a moment ago in the very next trick (it tells nobody anything). */
const FRESH_PRIOR = 0.02;
/** Trick-end nodes the exact solver may spend per (sampled deal, candidate card). */
const SOLVE_NODES = 3000;
/** A solver node is a few microseconds; the rollout work cap is counted in simulated card plays. */
const NODES_PER_MOVE = 10;

const hasClock = (): boolean => typeof performance !== "undefined" && !!performance;
const clock = (): number => (hasClock() ? (performance as { now(): number }).now() : 0);

interface Budget { moves: number }

interface Option<T> {
  action: Action;
  /** Prior bias added to the mean result (heuristic preference). */
  prior: number;
  run: (deal: T, b: Budget) => number;
}

/**
 * Picks the best option by repeated paired evaluation on sampled deals. Successive halving keeps the contenders;
 * stops early when the leader is clearly ahead or all options always give the same result.
 */
function race<T>(options: Option<T>[], sample: () => T, budgetMs: number, scale = 1): Action {
  if (options.length === 1) return options[0].action;
  const b: Budget = { moves: Math.max(80, Math.floor(budgetMs * scale * MOVES_PER_MS)) };
  const deadline = hasClock() ? clock() + budgetMs * scale : Infinity;
  const res: number[][] = options.map(() => []);
  let active = options.map((_, i) => i);
  const mean = (i: number) => res[i].reduce((x, y) => x + y, 0) / Math.max(1, res[i].length);
  const score = (i: number) => mean(i) + options[i].prior;
  let d = 0;
  while (b.moves > 0 && clock() < deadline && d < 600) {
    const deal = sample();
    for (const i of active) res[i].push(options[i].run(deal, b));
    d++;
    if (d === 12 && active.length > 4) active = active.slice().sort((x, y) => score(y) - score(x)).slice(0, 4);
    else if (d === 30 && active.length > 2) active = active.slice().sort((x, y) => score(y) - score(x)).slice(0, 2);
    if (d >= 24 && d % 6 === 0) {
      const ord = active.slice().sort((x, y) => score(y) - score(x));
      const a = ord[0], c = ord[1];
      if (c === undefined) break;
      let m = 0, q = 0;
      const len = Math.min(res[a].length, res[c].length);
      for (let k = 0; k < len; k++) { const x = res[a][k] - res[c][k]; m += x; q += x * x; }
      m /= len;
      const varr = Math.max(0, q / len - m * m);
      const se = Math.sqrt(varr / len);
      const gap = m + options[a].prior - options[c].prior;
      if (gap > 0 && (varr === 0 ? m > 0.02 : gap / se > 3.2)) break;
      // every contender has behaved identically so far: more samples will not separate them
      if (varr === 0 && m === 0 && d >= 48 && active.every((i) => res[i].every((x) => x === res[active[0]][0]))) break;
    }
  }
  let best = active[0];
  for (const i of active) if (score(i) > score(best)) best = i;
  return options[best].action;
}

// ---- play ---------------------------------------------------------------------------------------

function commCtx(ctx: Ctx, me: number, card: Card, fact: Fact): Ctx {
  const c = cloneCtx(ctx);
  c.commUsed[me] = true;
  c.freshComm[me] = card.id;
  const si = suitIndexOf(card);
  c.loc[card.id] = me;
  if (fact === "highest") c.hi[me][si] = Math.min(c.hi[me][si], card.value - 1);
  else if (fact === "lowest") c.lo[me][si] = Math.max(c.lo[me][si], card.value + 1);
  else c.hi[me][si] = 0;
  return c;
}

function commCandidates(ctx: Ctx, me: number, hand: readonly Card[]): { card: Card; fact: Fact; s: number }[] {
  if (ctx.noComm || ctx.commUsed[me] || ctx.cur.length > 0 || ctx.tricks.length > 0.6 * ctx.total) return [];
  const targets = pendingTargets(ctx);
  const out: { card: Card; fact: Fact; s: number }[] = [];
  for (const c of hand) {
    if (c.suit === "trump") continue;
    for (const f of trueFacts(hand, c)) {
      let s = 0;
      for (const t of targets) if (t.ref.suit === c.suit && t.ref.value === c.value) s += t.owner === me ? 0.8 : 3;
      s += commProtect(ctx, me, c, f);
      if (f === "only") s += 0.3 + 0.1 * c.value;
      else if (f === "highest") s += 0.1 * c.value;
      else s += 0.1 * (10 - c.value);
      out.push({ card: c, fact: f, s });
    }
  }
  return out.sort((a, b) => b.s - a.s).slice(0, MAX_COMM_OPTIONS);
}

let lastHands: Card[][] | null = null;
let lastSolver: Solver | null = null;
/** One exact solver per sampled deal (its memo is shared by every candidate card tried on that deal). */
function solverFor(ctx: Ctx, me: number, hands: Card[][]): Solver {
  if (lastHands === hands && lastSolver) return lastSolver;
  lastHands = hands;
  lastSolver = makeSolver({ n: ctx.n, captain: ctx.captain, total: ctx.total, tricks: ctx.tricks, cur: ctx.cur, leader: ctx.cur.length === 0 ? me : ctx.leader, tasks: ctx.tasks }, hands);
  return lastSolver;
}

/**
 * `exact`: a candidate card also counts as a win on a sampled deal when the exact cooperative solver (perfect
 * information, every seat on one team) finds a line that completes all tasks; the policy rollout alone misses
 * plans that need precise teamwork. Only the inhuman level uses it.
 */
export function inhumanPlay(ctx: Ctx, me: number, hand: readonly Card[], rnd: () => number, opts: BotOptions, exact = false): Action {
  const ranked = rankCards(ctx, me, hand);
  const comms = commCandidates(ctx, me, hand);
  if (ranked.length === 1 && comms.length === 0) return { type: "play", cardId: ranked[0].card.id };
  const budgetMs = opts.budgetMs ?? 1200;
  const options: Option<Card[][]>[] = ranked.slice(0, MAX_CANDIDATES).map((r) => ({
    action: { type: "play", cardId: r.card.id } as Action,
    prior: (0.03 * Math.max(-10, Math.min(10, r.score))) / 10 - (ctx.freshComm[me] === r.card.id ? FRESH_PRIOR : 0),
    run: (hands, b) => {
      const v = rollout(ctx, hands, me, r.card, b);
      if (v >= 1 || !exact) return v;
      const sb = { nodes: SOLVE_NODES };
      const won = solverFor(ctx, me, hands).first(r.card, sb) === true;
      b.moves -= (SOLVE_NODES - sb.nodes) / NODES_PER_MOVE;
      return won ? 1 : v;
    },
  }));
  for (const c of comms) {
    const c2 = commCtx(ctx, me, c.card, c.fact);
    const first = rankCards(c2, me, hand)[0].card;
    if (ctx.cur.length === 0 && first.id === c.card.id) continue; // revealing the card I then lead tells nobody anything
    options.push({
      action: { type: "communicate", cardId: c.card.id, fact: c.fact },
      prior: -COMM_MARGIN,
      run: (hands, b) => rollout(c2, hands, me, first, b),
    });
  }
  return race(options, () => sampleHands(ctx, me, hand, rnd), budgetMs);
}

/**
 * Exact endgame vote: with only a few tricks left, hidden hands are sampled consistent with the public information and
 * the cooperative solver says for every legal card on how many deals the table can still complete all tasks.
 * Returns the card that completes the most deals (ties: the policy's order), or null when it has nothing to say
 * (too many tricks left, too few solved deals, or no card wins any deal). Work is capped in solver nodes.
 */
export function endgameVote(ctx: Ctx, me: number, hand: readonly Card[], rnd: () => number, maxLeft: number, maxDeals: number, nodes: number, ranked?: { card: Card; score: number }[]): Card | null {
  const left = ctx.total - ctx.tricks.length;
  if (left < 1 || left > maxLeft) return null;
  const legal = legalPlays(hand, ctx.cur);
  if (legal.length < 2) return null;
  if (!ctx.tasks.some((t) => t.status === "pending")) return null;
  const rk = ranked ?? rankCards(ctx, me, hand);
  const wins = new Map<number, number>();
  let left_ = nodes;
  let solved = 0;
  for (let d = 0; d < maxDeals && left_ > 0; d++) {
    const hands = sampleHands(ctx, me, hand, rnd);
    const solver = makeSolver({ n: ctx.n, captain: ctx.captain, total: ctx.total, tricks: ctx.tricks, cur: ctx.cur, leader: ctx.cur.length === 0 ? me : ctx.leader, tasks: ctx.tasks }, hands);
    let complete = true;
    const got: number[] = [];
    for (const c of legal) {
      const b = { nodes: Math.max(1, left_) };
      const r = solver.first(c, b);
      left_ -= Math.max(1, left_) - b.nodes;
      if (r === null) { complete = false; break; }
      if (r) got.push(c.id);
    }
    if (!complete) break;
    solved++;
    for (const id of got) wins.set(id, (wins.get(id) ?? 0) + 1);
  }
  if (solved < Math.min(4, maxDeals)) return null;
  let top = 0;
  for (const v of wins.values()) top = Math.max(top, v);
  if (top === 0) return null;
  for (const r of rk) if ((wins.get(r.card.id) ?? 0) === top) return r.card;
  return null;
}

// ---- draft --------------------------------------------------------------------------------------

function shuffleInPlace<T>(a: T[], rnd: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A full deal consistent with my hand (nothing else is known during the draft). */
function sampleDraftDeal(v: PlayerView, me: number, hand: readonly Card[], rnd: () => number): Card[][] {
  const mine = new Set(hand.map((c) => c.id));
  const rest: Card[] = [];
  // the captain holds the summit 4 by definition
  const t4 = me !== v.captain;
  for (let id = 0; id < DECK_SIZE; id++) if (!mine.has(id) && !(t4 && id === TRUMP4_ID)) rest.push(cardById(id));
  shuffleInPlace(rest, rnd);
  let pos = 0;
  return v.seats.map((s, i) => {
    if (i === me) return hand.slice();
    const h = i === v.captain && t4 ? [cardById(TRUMP4_ID), ...rest.slice(pos, pos + s.handCount - 1)] : rest.slice(pos, pos + s.handCount);
    if (i === v.captain && t4) { pos += s.handCount - 1; return h; }
    pos += s.handCount;
    return h;
  });
}

/** Finishes the draft after `first`: later seats take tasks with the normal heuristic. Null if it cannot be completed. */
function completeDraft(v: PlayerView, me: number, first: Action, hands: Card[][], rnd: () => number): TaskInstance[] | null {
  const n = v.numPlayers;
  const tasks: TaskInstance[] = v.tasks.map((t) => ({ ...t }));
  const extra = v.modifiers.some((m) => m.type === "captainExtra");
  const owned = (s: number) => tasks.filter((t) => t.owner === s).length;
  const take = (s: number, i: number) => {
    tasks[i].owner = s;
    if (extra && s === v.captain && owned(s) === 1) return s; // the captain picks twice
    return (s + 1) % n;
  };
  let seat = first.type === "takeTask" ? take(me, first.taskIndex) : (me + 1) % n;
  for (let guard = 0; guard < n * 6 && tasks.some((t) => t.owner === null); guard++) {
    const remaining = tasks.filter((t) => t.owner === null).length;
    const after = (v.captain + n - seat - 1) % n;
    const canPass = v.passAllowed && remaining <= after && !(extra && seat === v.captain && owned(seat) === 0);
    const pseudo: PlayerView = { ...v, viewer: seat, turn: seat, tasks, canPass };
    const act = chooseTask(pseudo, seat, hands[seat], rnd, "normal");
    if (act.type === "takeTask") seat = take(seat, act.taskIndex);
    else if (canPass) seat = (seat + 1) % n;
    else {
      const i = tasks.findIndex((t, k) => t.owner === null && !(seat === v.captain && isCaptainBarred(taskById(t.id).spec) && tasks.some((o, j) => j !== k && o.owner === null)));
      if (i < 0) return null;
      seat = take(seat, i);
    }
  }
  if (tasks.some((t) => t.owner === null)) return null;
  for (const t of tasks) {
    if (taskById(t.id).spec.kind === "predict" && t.owner !== null) t.prediction = predictTricks(hands[t.owner], n, tasks.filter((o, k) => o.owner === t.owner && o !== t).map((o) => taskById(o.id).spec));
  }
  return tasks;
}

function playOutMission(v: PlayerView, me: number, tasks: TaskInstance[], hands: Card[][], b: Budget): number {
  const pseudo: PlayerView = { ...v, viewer: me, phase: "play", tasks, tricks: [], trick: [], leader: v.captain, turn: v.captain, comms: [], signal: null };
  const ctx = buildCtx(pseudo);
  ctx.tasks = tasks.map((t) => ({ ...t, status: "pending" as const }));
  return finishRollout(ctx, hands.map((h) => h.slice()), "going", b);
}

export function inhumanDraft(v: PlayerView, me: number, hand: readonly Card[], rnd: () => number, opts: BotOptions): Action {
  const normal = chooseTask(v, me, hand, rnd, "normal");
  const cands: Action[] = [];
  v.tasks.forEach((t, i) => {
    if (t.owner !== null) return;
    if (me === v.captain && isCaptainBarred(taskById(t.id).spec) && v.tasks.some((o) => o.owner === null && !isCaptainBarred(taskById(o.id).spec))) return;
    cands.push({ type: "takeTask", taskIndex: i });
  });
  if (v.canPass) cands.push({ type: "passTask" });
  if (cands.length <= 1) return cands[0] ?? normal;
  const same = (a: Action, b: Action) => a.type === b.type && (a.type !== "takeTask" || a.taskIndex === (b as typeof a).taskIndex);
  interface Deal { hands: Card[][] }
  const options: Option<Deal>[] = cands.map((a) => ({
    action: a,
    prior: same(a, normal) ? 0.004 : 0,
    run: (deal, b) => {
      const tasks = completeDraft(v, me, a, deal.hands, rnd);
      return tasks ? playOutMission(v, me, tasks, deal.hands, b) : 0;
    },
  }));
  const budgetMs = opts.budgetMs ?? 1200;
  return race(options, () => ({ hands: sampleDraftDeal(v, me, hand, rnd) }), budgetMs, 1.5);
}
