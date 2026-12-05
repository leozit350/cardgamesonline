// Hand-crafted endgame positions used to judge the bots ("obvious to a human" play). A position gives the cards
// each seat still holds, optional explicit history (to make voids public) and the tasks. Every other card of the
// deck is turned into harmless filler tricks (same-suit plays only, so they imply no voids).
import { cardById, legalPlays, mulberry32, trickWinner, viewFor, type Card, type GameState, type Play, type TrickRecord } from "../src";
import { buildCtx, sampleHands } from "../src/bot";
import { makeSolver } from "../src/solve";
import { C, playState } from "./helpers";

export interface Scenario {
  name: string;
  n: 3 | 4 | 5;
  /** cards currently held (the cards already in the open trick are not listed) */
  hands: string[][];
  tasks: { id: string; owner: number; order?: number }[];
  leader: number;
  cur?: [number, string][];
  history?: [number, string][][]; // explicit past tricks, in order (first entry = leader)
  captain?: number;
  /** seat that wins the filler tricks (default: a seat without tasks) */
  fw?: number;
}

export function buildScenario(sc: Scenario): GameState {
  const n = sc.n;
  const s = playState(sc.hands, sc.tasks, { captain: sc.captain ?? 0 });
  const used = new Set<number>();
  for (const h of s.hands) for (const c of h) used.add(c.id);
  for (const [, code] of sc.cur ?? []) used.add(C(code).id);
  for (const tr of sc.history ?? []) for (const [, code] of tr) used.add(C(code).id);
  const fw = sc.fw ?? [...Array(n).keys()].find((i) => !sc.tasks.some((t) => t.owner === i)) ?? 0;
  const tricks: TrickRecord[] = [];
  // filler: leftover cards grouped by suit
  const bySuit = new Map<string, Card[]>();
  for (let id = 0; id < 40; id++) if (!used.has(id)) { const c = cardById(id); (bySuit.get(c.suit) ?? bySuit.set(c.suit, []).get(c.suit)!).push(c); }
  for (const cards of bySuit.values()) {
    cards.sort((a, b) => b.value - a.value);
    for (let i = 0; i < cards.length; i += n) {
      const grp = cards.slice(i, i + n);
      // the highest card belongs to seat fw
      const seats = [fw, ...[...Array(n).keys()].filter((x) => x !== fw)].slice(0, grp.length);
      const plays: Play[] = grp.map((card, k) => ({ seat: seats[k], card }));
      plays.sort((a, b) => a.seat - b.seat);
      tricks.push({ index: tricks.length, leader: plays[0].seat, plays, winner: trickWinner(plays).seat });
    }
  }
  for (const tr of sc.history ?? []) {
    const plays: Play[] = tr.map(([seat, code]) => ({ seat, card: C(code) }));
    tricks.push({ index: tricks.length, leader: plays[0].seat, plays, winner: trickWinner(plays).seat });
  }
  s.tricks = tricks;
  s.trick = (sc.cur ?? []).map(([seat, code]) => ({ seat, card: C(code) }));
  s.leader = sc.leader;
  s.turn = (sc.leader + s.trick.length) % n;
  s.totalTricks = tricks.length + Math.max(...sc.hands.map((h) => h.length));
  s.commUsed = Array(n).fill(true);
  s.revealPending = [];
  return s;
}

/** Winning share per legal card over sampled deals consistent with the mover's view (exact cooperative solver). */
export function labelMoves(s: GameState, deals = 120, nodes = 400000): { card: Card; win: number }[] {
  const me = s.turn;
  const v = viewFor(s, me);
  const ctx = buildCtx(v);
  const hand = s.hands[me];
  const rnd = mulberry32(99);
  const legal = legalPlays(hand, s.trick);
  const wins = legal.map(() => 0);
  for (let d = 0; d < deals; d++) {
    const hands = sampleHands(ctx, me, hand, rnd);
    const solver = makeSolver({ n: ctx.n, captain: ctx.captain, total: ctx.total, tricks: ctx.tricks, cur: ctx.cur, leader: ctx.cur.length === 0 ? me : ctx.leader, tasks: ctx.tasks }, hands);
    legal.forEach((c, i) => { if (solver.first(c, { nodes }) === true) wins[i]++; });
  }
  return legal.map((card, i) => ({ card, win: wins[i] / deals }));
}

const T = (id: string, owner: number, order?: number) => ({ id, owner, ...(order !== undefined ? { order } : {}) });

export const SCENARIOS: Scenario[] = [
  {
    name: "ordered tasks: lead the pink first (blue 9 only after pink 9)",
    n: 4, leader: 0, captain: 3,
    hands: [["p5", "b5", "g5"], ["p9", "b9", "g1"], ["p1", "b1", "g2"], ["p2", "b2", "t4"]],
    tasks: [T("win-p9", 1, 1), T("win-b9", 1, 2)],
  },
  {
    name: "ordered tasks: the owner leads the first-ordered nine, not the second",
    n: 4, leader: 1, captain: 3,
    hands: [["p5", "b5", "g5"], ["p9", "b9", "g1"], ["p1", "b1", "g2"], ["p2", "b2", "t4"]],
    tasks: [T("win-p9", 1, 1), T("win-b9", 1, 2)],
  },
  {
    name: "teammate does not ruff the trick the pink 9 is in",
    n: 4, leader: 0, captain: 3,
    hands: [["b2", "g3"], ["g1", "b4"], ["t1", "y5"], ["t4", "y2"]],
    cur: [[0, "p3"], [1, "p9"]],
    tasks: [T("win-p9", 1)],
  },
  {
    name: "last seat is void and holds a summit: no overtaking a needed pink 9",
    n: 4, leader: 0, captain: 2,
    hands: [["b2", "g3"], ["g1", "b4"], ["t4", "y2"], ["t1", "y5"]],
    cur: [[0, "p3"], [1, "p9"], [2, "y2"]],
    tasks: [T("win-p9", 1)],
  },
  {
    name: "the owner ruffs a blue trick (only summit) and then cashes the pink 9",
    n: 4, leader: 1, captain: 0,
    hands: [["b8", "p6", "t4"], ["y1", "p1"], ["y2", "p2"], ["p9", "p3", "t1"]],
    cur: [[1, "b2"], [2, "b3"]],
    tasks: [T("win-p9", 3)],
  },
  {
    name: "win-no-tricks owner ducks under a high card",
    n: 4, leader: 0, captain: 3,
    hands: [["y4", "b4"], ["y9", "y1"], ["g3", "b3"], ["t4", "g4"]],
    cur: [[0, "y5"]],
    tasks: [T("tricks-exact-0", 1), T("win-y9", 2)],
    fw: 3,
  },
  {
    name: "multi-task seat: pink 9 and green 9, captain publicly void in both",
    n: 4, leader: 2, captain: 0,
    hands: [["t4", "y1", "b2"], ["p3", "y2", "b3"], ["p9", "g9", "y3"], ["p4", "b4", "g1"]],
    history: [[[3, "g2"], [0, "b8"], [1, "g3"], [2, "g5"]], [[2, "p5"], [0, "y8"], [1, "p6"], [3, "p7"]]],
    tasks: [T("win-p9", 2), T("win-g9", 2)],
  },
  {
    name: "5 players last 2 tricks: summit 3 may be out, lead the pink 9",
    n: 5, leader: 1, captain: 0,
    hands: [["t4", "y1"], ["p9", "g1"], ["t3", "p2"], ["b1", "g2"], ["y2", "g3"]],
    tasks: [T("win-p9", 1)],
    history: [[[1, "b9"], [2, "b2"], [3, "b3"], [4, "b4"], [0, "b5"]]],
  },
];
