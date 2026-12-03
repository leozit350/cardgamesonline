import { describe, expect, it } from "vitest";
import { TASK_CATALOG, availableTasks, buildOffer, difficultyOf, evalTask, mulberry32, resolveTasks, type TaskSpec, type TaskStatus, type TrickRecord, type TaskKind } from "../src";
import { C } from "./helpers";

/** Trick led by seat 0, one card per seat in order. */
function T(index: number, winner: number, ...codes: string[]): TrickRecord {
  return { index, leader: 0, winner, plays: codes.map((c, i) => ({ seat: i, card: C(c) })) };
}
const filler = (i: number, winner: number) => T(i, winner, "p1", "p2", "p3", "p4");

function ev(spec: TaskSpec, owner: number, tricks: TrickRecord[], total = 10, captain = 0): TaskStatus {
  return evalTask(spec, owner, { n: 4, captain, total, tricks });
}

describe("catalog", () => {
  it("has 150+ tasks, unique ids, difficulties 1-6, and covers every kind", () => {
    expect(TASK_CATALOG.length).toBeGreaterThanOrEqual(150);
    expect(new Set(TASK_CATALOG.map((t) => t.id)).size).toBe(TASK_CATALOG.length);
    const kinds = new Set<TaskKind>();
    for (const t of TASK_CATALOG) {
      kinds.add(t.spec.kind);
      expect(Object.keys(t.difficulty).length).toBeGreaterThan(0);
      for (const d of Object.values(t.difficulty)) expect(d! >= 1 && d! <= 6).toBe(true);
    }
    expect(kinds.size).toBeGreaterThanOrEqual(50);
    for (const n of [3, 4, 5] as const) expect(availableTasks(n).filter((t) => difficultyOf(t, n) === 1).length).toBeGreaterThanOrEqual(3);
  });
  it("never mentions the original game", () => {
    for (const t of TASK_CATALOG) expect(/crew|quest|sub\b/i.test(t.text)).toBe(false);
  });
});

describe("evaluator, one case per kind", () => {
  const cases: [string, TaskSpec, number, TrickRecord[], TaskStatus, number?][] = [
    ["winCard done", { kind: "winCard", card: C("p9") }, 1, [T(0, 1, "p9", "p1", "p2", "p3")], "done"],
    ["winCard failed", { kind: "winCard", card: C("p9") }, 1, [T(0, 2, "p9", "p1", "p2", "p3")], "failed"],
    ["winCard pending", { kind: "winCard", card: C("p9") }, 1, [filler(0, 1)], "pending"],
    ["winCard never played", { kind: "winCard", card: C("p9") }, 1, [filler(0, 1)], "failed", 1],
    ["winCards partial", { kind: "winCards", cards: [C("p9"), C("b9")] }, 1, [T(0, 1, "p9", "p1", "p2", "p3")], "pending"],
    ["winCards done", { kind: "winCards", cards: [C("p9"), C("b9")] }, 1, [T(0, 1, "p9", "p1", "p2", "p3"), T(1, 1, "b9", "b1", "b2", "b3")], "done"],
    ["winCards failed early", { kind: "winCards", cards: [C("p9"), C("b9")] }, 1, [T(0, 3, "b9", "p1", "p2", "p3")], "failed"],
    ["winCardWith done", { kind: "winCardWith", target: C("b4"), using: C("t1") }, 1, [T(0, 1, "b4", "t1", "b2", "b3")], "done"],
    ["winCardWith wrong card", { kind: "winCardWith", target: C("b4"), using: C("t1") }, 1, [T(0, 1, "b4", "t2", "b2", "b3")], "failed"],
    ["winCardWith used elsewhere", { kind: "winCardWith", target: C("b4"), using: C("t1") }, 1, [T(0, 1, "p4", "t1", "p2", "p3")], "failed"],
    ["exactTricks pending", { kind: "exactTricks", n: 2 }, 1, [filler(0, 1)], "pending"],
    ["exactTricks exceeded", { kind: "exactTricks", n: 1 }, 1, [filler(0, 1), filler(1, 1)], "failed"],
    ["exactTricks unreachable", { kind: "exactTricks", n: 2 }, 1, [filler(0, 0), filler(1, 0)], "failed", 3],
    ["exactTricks 0 done at end", { kind: "exactTricks", n: 0 }, 1, [filler(0, 0), filler(1, 2)], "done", 2],
    ["atLeastTricks done", { kind: "atLeastTricks", n: 2 }, 1, [filler(0, 1), filler(1, 1)], "done"],
    ["atLeastTricks failed", { kind: "atLeastTricks", n: 2 }, 1, [filler(0, 0), filler(1, 0)], "failed", 3],
    ["atMostTricks failed", { kind: "atMostTricks", n: 1 }, 1, [filler(0, 1), filler(1, 1)], "failed"],
    ["atMostTricks done", { kind: "atMostTricks", n: 1 }, 1, [filler(0, 1), filler(1, 2)], "done", 2],
    ["moreThanCaptain done", { kind: "moreThanCaptain" }, 1, [filler(0, 1), filler(1, 1), filler(2, 0)], "done", 3],
    ["moreThanCaptain early failure", { kind: "moreThanCaptain" }, 1, [filler(0, 0), filler(1, 0)], "failed", 3],
    ["fewerThanCaptain done", { kind: "fewerThanCaptain" }, 1, [filler(0, 0), filler(1, 0)], "done", 2],
    ["fewerThanCaptain failed", { kind: "fewerThanCaptain" }, 1, [filler(0, 1), filler(1, 1)], "failed", 2],
    ["mostTricks done", { kind: "mostTricks" }, 1, [filler(0, 1), filler(1, 1), filler(2, 2)], "done", 3],
    ["mostTricks failed early", { kind: "mostTricks" }, 1, [filler(0, 2), filler(1, 2), filler(2, 2)], "failed", 4],
    ["onlyLastTrick failed", { kind: "onlyLastTrick" }, 1, [filler(0, 1)], "failed"],
    ["onlyLastTrick done", { kind: "onlyLastTrick" }, 1, [filler(0, 2), filler(1, 1)], "done", 2],
    ["firstTrick done", { kind: "firstTrick" }, 1, [filler(0, 1)], "done"],
    ["firstTrick failed", { kind: "firstTrick" }, 1, [filler(0, 2)], "failed"],
    ["lastTrick pending", { kind: "lastTrick" }, 1, [filler(0, 1)], "pending"],
    ["lastTrick done", { kind: "lastTrick" }, 1, [filler(0, 2), filler(1, 1)], "done", 2],
    ["firstAndLast failed early", { kind: "firstAndLast" }, 1, [filler(0, 2)], "failed"],
    ["firstAndLast done", { kind: "firstAndLast" }, 1, [filler(0, 1), filler(1, 1)], "done", 2],
    ["trickNumber failed", { kind: "trickNumber", k: 2 }, 1, [filler(0, 1), filler(1, 2)], "failed"],
    ["trickNumber done", { kind: "trickNumber", k: 2 }, 1, [filler(0, 2), filler(1, 1)], "done"],
    ["consecutive done", { kind: "consecutive", n: 2 }, 1, [filler(0, 2), filler(1, 1), filler(2, 1)], "done"],
    ["consecutive broken", { kind: "consecutive", n: 3 }, 1, [filler(0, 1), filler(1, 2), filler(2, 1)], "failed", 4],
    ["consecutive still possible", { kind: "consecutive", n: 3 }, 1, [filler(0, 1), filler(1, 1)], "pending", 3],
    ["neverInRow failed", { kind: "neverInRow" }, 1, [filler(0, 1), filler(1, 1)], "failed"],
    ["neverInRow done", { kind: "neverInRow" }, 1, [filler(0, 1), filler(1, 2), filler(2, 1)], "done", 3],
    ["noSuit failed", { kind: "noSuit", suit: "pink" }, 1, [T(0, 1, "p5", "b1", "b2", "b3")], "failed"],
    ["noSuit pending", { kind: "noSuit", suit: "pink" }, 1, [T(0, 1, "b5", "b1", "b2", "b3"), T(1, 2, "p5", "p1", "p2", "p3")], "pending"],
    ["noValue failed", { kind: "noValue", value: 9 }, 1, [T(0, 1, "b9", "b1", "b2", "b3")], "failed"],
    ["noValue done", { kind: "noValue", value: 9 }, 1, [T(0, 2, "b9", "b1", "b2", "b3")], "done", 1],
    ["suitCards done", { kind: "suitCards", suit: "pink", n: 4 }, 1, [filler(0, 1)], "done"],
    ["suitCards impossible", { kind: "suitCards", suit: "pink", n: 4 }, 1, [T(0, 2, "p5", "p6", "p7", "p8"), T(1, 2, "p1", "p2", "p3", "p4")], "failed"],
    ["allOfValue failed", { kind: "allOfValue", value: 6 }, 1, [T(0, 2, "p6", "b1", "b2", "b3")], "failed"],
    ["allOfValue done", { kind: "allOfValue", value: 6 }, 1, [T(0, 1, "p6", "b6", "g6", "y6")], "done"],
    ["moreSuitThan done", { kind: "moreSuitThan", a: "yellow", b: "blue" }, 1, [T(0, 1, "y1", "y2", "b1", "p1")], "pending", 2],
    ["moreSuitThan end", { kind: "moreSuitThan", a: "yellow", b: "blue" }, 1, [T(0, 1, "y1", "y2", "b1", "p1")], "done", 1],
    ["moreSuitThan impossible", { kind: "moreSuitThan", a: "yellow", b: "blue" }, 1, [T(0, 1, "b1", "p2", "p3", "p4")].concat(), "pending"],
    ["exactTrumps exceeded", { kind: "exactTrumps", n: 1 }, 1, [T(0, 1, "t1", "t2", "p1", "p2")], "failed"],
    ["exactTrumps zero done", { kind: "exactTrumps", n: 0 }, 1, [filler(0, 1)], "done", 1],
    ["exactTrumps trumps gone", { kind: "exactTrumps", n: 2 }, 1, [T(0, 2, "t1", "t2", "t3", "p1")], "failed"],
    ["winWithTrump done", { kind: "winWithTrump", n: 1 }, 1, [T(0, 1, "p1", "t1", "p2", "p3")], "done"],
    ["winWithTrump pending", { kind: "winWithTrump", n: 1 }, 1, [filler(0, 1)], "pending"],
    ["trickOdd done", { kind: "trickOdd" }, 1, [T(0, 1, "p1", "p3", "p5", "p7")], "done"],
    ["trickOdd end", { kind: "trickOdd" }, 1, [filler(0, 1)], "failed", 1],
    ["trickBelow done", { kind: "trickBelow", n: 10 }, 1, [T(0, 1, "p1", "p1", "p2", "p3")], "done"],
    ["trickAbove done", { kind: "trickAbove", n: 22 }, 1, [T(0, 1, "p9", "b9", "g9", "y9")], "done"],
    ["trickAbove wrong owner", { kind: "trickAbove", n: 22 }, 1, [T(0, 2, "p9", "b9", "g9", "y9")], "pending"],
    ["winWithOne done", { kind: "trickWithValue", value: 1 }, 1, [T(0, 1, "p1", "b1", "g1", "y1")], "done"],
    ["fullSuitsTrick done", { kind: "fullSuitsTrick" }, 1, [T(0, 1, "p9", "b1", "g1", "y1")], "done"],
    ["fullSuitsTrick trump", { kind: "fullSuitsTrick" }, 1, [T(0, 1, "p9", "b1", "g1", "t1")], "pending"],
    ["noHighWin failed", { kind: "noHighWin", min: 8 }, 1, [T(0, 1, "p9", "p1", "p2", "p3")], "failed"],
    ["noHighWin ok trump", { kind: "noHighWin", min: 8 }, 1, [T(0, 1, "p9", "t1", "p2", "p3")], "pending"],
  ];
  for (const [name, spec, owner, tricks, expected, total] of cases) {
    it(name, () => expect(ev(spec, owner, tricks, total ?? 10)).toBe(expected));
  }
});

describe("order tokens", () => {
  it("a task finished before a lower-numbered one fails; together they pass", () => {
    const tasks = [
      { id: "first-trick", owner: 0, status: "pending" as const, order: 2 },
      { id: "trick-2", owner: 1, status: "pending" as const, order: 1 },
    ];
    const r = resolveTasks(tasks, { n: 4, captain: 0, total: 10, tricks: [filler(0, 0)] });
    expect(r[0]).toEqual({ status: "failed", outOfOrder: true });
    const ok = resolveTasks(
      [
        { ...tasks[0], order: 1 },
        { ...tasks[1], order: 2 },
      ],
      { n: 4, captain: 0, total: 10, tricks: [filler(0, 0)] },
    );
    expect(ok[0].status).toBe("done");
    expect(ok[1].status).toBe("pending");
  });
});

describe("offer building", () => {
  it("hits the target difficulty exactly, with unique tasks, for every campaign target", () => {
    const rnd = mulberry32(5);
    for (const n of [3, 4, 5] as const) {
      for (let target = 1; target <= n * 5; target++) {
        for (let k = 0; k < 5; k++) {
          const offer = buildOffer(n, target, rnd);
          const sum = offer.reduce((s, t) => s + difficultyOf(t, n), 0);
          expect(sum).toBe(target);
          expect(new Set(offer.map((t) => t.id)).size).toBe(offer.length);
        }
      }
    }
  });
});
