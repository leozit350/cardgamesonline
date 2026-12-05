// Exact cooperative search on a fully known position (perfect information, every seat on one team).
// Used by the inhuman bot to settle sampled endgames: "can the table still complete every task from here?"
import type { Card, Play, TaskInstance, TaskSpec, TrickRecord } from "./types";
import { cardById, legalPlays, trickWinner } from "./rules";
import { resolveTasks, targetCards, taskById } from "./tasks";
import { DECK_SIZE } from "./playerCounts";

export interface SolveBudget { nodes: number }
export interface SolveInput {
  n: number;
  captain: number;
  total: number;
  tricks: TrickRecord[];
  cur: Play[];
  leader: number;
  tasks: TaskInstance[];
}

/** Task kinds for which the actual card values (not just the order of the cards) matter. */
const VALUE_KINDS = new Set<TaskSpec["kind"]>([
  "winValueWith", "trickWithValue", "valueCount", "allOfValue", "noValue", "noValues", "trickOdd", "trickEven", "trickBelow",
  "trickAbove", "trickRange", "trickAllAbove", "trickAllBelow", "noHighWin",
]);

const CARDS = Array.from({ length: DECK_SIZE }, (_, i) => cardById(i));

/**
 * True when the table can still complete every task from this position, false when it cannot, null when the node
 * budget (counted in finished tricks) ran out first. `hands` are the cards currently held (cards already in the
 * current trick are gone from them).
 */
export function solveWin(inp: SolveInput, hands0: readonly (readonly Card[])[], b: SolveBudget): boolean | null {
  return makeSolver(inp, hands0).first(null, b);
}

export interface Solver {
  /** Can the table still win if the seat to move plays `card` now (null = any card)? */
  first(card: Card | null, b: SolveBudget): boolean | null;
}

/** A solver for one fully known position; its memo is shared by every first move tried on it. */
export function makeSolver(inp: SolveInput, hands0: readonly (readonly Card[])[]): Solver {
  const n = inp.n;
  const tricks = inp.tricks.slice();
  const tasks0 = inp.tasks.map((t) => ({ ...t }));
  let budget: SolveBudget = { nodes: 0 };
  const hands: Card[][] = hands0.map((h) => h.slice());
  const cur: Play[] = inp.cur.slice();
  const base = inp.cur.length;
  let leader = inp.leader;
  // cards distinguished by the tasks (everything else is only a rank)
  const distinct = new Uint8Array(DECK_SIZE);
  let allDistinct = false;
  for (const t of tasks0) {
    if (t.status !== "pending" || t.owner === null) continue;
    const sp = taskById(t.id).spec;
    if (VALUE_KINDS.has(sp.kind)) allDistinct = true;
    for (const r of targetCards(sp)) for (const c of CARDS) if (c.suit === r.suit && c.value === r.value) distinct[c.id] = 1;
  }
  const remaining = new Uint8Array(DECK_SIZE).fill(1);
  for (const t of tricks) for (const p of t.plays) remaining[p.card.id] = 0;
  let exhausted = false;
  let only: Card | null = null; // restricts the first free choice
  let onlyAt = -1;
  const t0 = inp.tricks.length;
  const memo = new Map<string, boolean>();

  const keyOf = (tasks: TaskInstance[]): string => {
    let k = leader + ":" + tricks.length + ":";
    for (let s = 0; s < n; s++) { let m = ""; for (const c of hands[s]) m += c.id + ","; k += m + "|"; }
    const won: number[][] = Array.from({ length: n }, () => []);
    let seq = "";
    for (const t of tricks) { for (const p of t.plays) won[t.winner].push(p.card.id); seq += t.winner; }
    for (let s = 0; s < n; s++) k += won[s].sort((x, y) => x - y).join(",") + "/";
    k += seq + ":";
    for (const t of tasks) k += t.status[0];
    return k;
  };

  /** Playable cards of `seat`, one per class of interchangeable cards. */
  const choices = (seat: number): Card[] => {
    const legal = legalPlays(hands[seat], cur);
    if (only !== null && tricks.length === t0 && cur.length === onlyAt) return legal.filter((c) => c.id === only!.id);
    if (allDistinct || legal.length < 2) return legal;
    const out: Card[] = [];
    let prev: Card | null = null;
    for (const c of legal) { // hands are sorted by id, i.e. by suit then value
      if (prev && prev.suit === c.suit && !distinct[prev.id] && !distinct[c.id]) {
        let between = false;
        for (let id = prev.id + 1; id < c.id; id++) if (remaining[id]) { between = true; break; }
        if (!between) { prev = c; continue; }
      }
      out.push(c);
      prev = c;
    }
    return out;
  };

  const play = (k: number, tasks: TaskInstance[]): boolean => {
    const seat = (leader + k) % n;
    for (const c of choices(seat)) {
      const h = hands[seat];
      const idx = h.indexOf(c);
      h.splice(idx, 1);
      cur[k] = { seat, card: c };
      let r: boolean;
      if (k + 1 < n) r = play(k + 1, tasks);
      else r = finish(tasks);
      h.splice(idx, 0, c);
      if (r) { cur.length = k; return true; }
      if (exhausted) { cur.length = k; return false; }
    }
    cur.length = k;
    return false;
  };

  const finish = (tasks: TaskInstance[]): boolean => {
    if (budget.nodes-- <= 0) { exhausted = true; return false; }
    const plays = cur.slice();
    const winner = trickWinner(plays).seat;
    const rec: TrickRecord = { index: tricks.length, leader, plays, winner };
    tricks.push(rec);
    for (const p of plays) remaining[p.card.id] = 0;
    const res = resolveTasks(tasks, { n, captain: inp.captain, total: inp.total, tricks });
    let failed = false, allDone = true;
    const next = tasks.map((t, i) => {
      const st = res[i].status;
      if (st === "failed") failed = true;
      if (st !== "done") allDone = false;
      return t.status === st ? t : { ...t, status: st };
    });
    let r = false;
    if (allDone && !failed) r = true;
    else if (!failed && tricks.length < inp.total) {
      const oldLeader = leader;
      leader = winner;
      const saveCur = cur.slice();
      cur.length = 0;
      r = go(next);
      for (const p of saveCur) cur.push(p);
      leader = oldLeader;
    }
    for (const p of plays) remaining[p.card.id] = 1;
    tricks.pop();
    return r;
  };

  const go = (tasks: TaskInstance[]): boolean => {
    const key = keyOf(tasks);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const r = play(0, tasks);
    if (!exhausted) memo.set(key, r);
    return r;
  };

  // the first (partial) trick may already hold plays: continue it
  const run = (): boolean => {
    if (base >= n) return finish(tasks0);
    return play(base, tasks0);
  };
  return {
    first(card, b2) {
      // the budget object of the caller is shared with the closures below through `b`
      budget = b2;
      exhausted = false;
      only = card;
      onlyAt = card ? base : -1;
      const r = card === null && base === 0 ? go(tasks0) : run();
      only = null; onlyAt = -1;
      return r ? true : exhausted ? null : false;
    },
  };
}
