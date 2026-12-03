import { describe, expect, it } from "vitest";
import { CATALOG_ENTRIES } from "../src/catalog";
import { evalTask, type TaskKind, type TaskSpec, type TaskStatus, type TrickRecord } from "../src";
import { C } from "./helpers";

/** Trick led by seat 0, one card per seat in order. */
function T(index: number, winner: number, ...codes: string[]): TrickRecord {
  return { index, leader: 0, winner, plays: codes.map((c, i) => ({ seat: i, card: C(c) })) };
}
const f = (i: number, winner: number) => T(i, winner, "p1", "p2", "p3", "p4");
const ev = (spec: TaskSpec, owner: number, tricks: TrickRecord[], total = 10, captain = 0, pred?: number) => evalTask(spec, owner, { n: 4, captain, total, tricks }, pred);

type Case = [string, TaskSpec, number, TrickRecord[], TaskStatus, number?, number?];

/** Every kind added with the rulebook audit: done, failed (also early) and pending. */
const cases: Case[] = [
  // a card won with a summit
  ["winCardWithTrump done", { kind: "winCardWithTrump", target: C("p7") }, 1, [T(0, 1, "p7", "t1", "p2", "p3")], "done"],
  ["winCardWithTrump no summit", { kind: "winCardWithTrump", target: C("p7") }, 1, [T(0, 1, "p7", "p9", "p2", "p3")], "failed"],
  ["winCardWithTrump pending", { kind: "winCardWithTrump", target: C("p7") }, 1, [f(0, 1)], "pending"],
  ["winCardWithTrump all summits gone", { kind: "winCardWithTrump", target: C("p7") }, 1, [T(0, 2, "t1", "t2", "t3", "t4")], "failed"],
  // a value won with a value
  ["winValueWith done", { kind: "winValueWith", target: 5, using: 7 }, 1, [T(0, 1, "p5", "p7", "b1", "g2")], "done"],
  ["winValueWith wrong winner", { kind: "winValueWith", target: 5, using: 7 }, 1, [f(0, 1)], "pending"],
  ["winValueWith end", { kind: "winValueWith", target: 5, using: 7 }, 1, [f(0, 1)], "failed", 1],
  ["winValueWith target gone", { kind: "winValueWith", target: 5, using: 7 }, 1, [T(0, 2, "p5", "b5", "g5", "y5")], "failed"],
  ["winValueWith same value", { kind: "winValueWith", target: 6, using: 6 }, 1, [T(0, 1, "p6", "p9", "b6", "g1")], "pending"],
  ["winValueWith same value done", { kind: "winValueWith", target: 6, using: 6 }, 1, [T(0, 1, "p3", "p6", "b6", "g1")], "done"],
  // a trick won with a value
  ["trickWithValue done", { kind: "trickWithValue", value: 6 }, 1, [T(0, 1, "p1", "p6", "b1", "b2")], "done"],
  ["trickWithValue summit does not count", { kind: "trickWithValue", value: 1 }, 1, [T(0, 1, "p9", "t1", "b1", "b2")], "pending"],
  ["trickWithValue none left", { kind: "trickWithValue", value: 6 }, 1, [T(0, 0, "p6", "b6", "g6", "y6")], "failed"],
  // a card in the last trick
  ["winCardLast done", { kind: "winCardLast", card: C("p9") }, 1, [f(0, 0), T(1, 1, "p9", "p1", "p2", "p3")], "done", 2],
  ["winCardLast too early", { kind: "winCardLast", card: C("p9") }, 1, [T(0, 1, "p9", "p1", "p2", "p3")], "failed", 2],
  ["winCardLast pending", { kind: "winCardLast", card: C("p9") }, 1, [f(0, 0)], "pending", 2],
  // counts of a value
  ["valueCount atLeast done", { kind: "valueCount", value: 5, cmp: "atLeast", n: 3 }, 1, [T(0, 1, "p5", "b5", "g5", "y1")], "done"],
  ["valueCount atLeast failed early", { kind: "valueCount", value: 5, cmp: "atLeast", n: 3 }, 1, [T(0, 2, "p5", "b5", "g1", "y1")], "failed"],
  ["valueCount atLeast pending", { kind: "valueCount", value: 5, cmp: "atLeast", n: 3 }, 1, [T(0, 1, "p5", "b1", "g1", "y1")], "pending"],
  ["valueCount exactly exceeded", { kind: "valueCount", value: 9, cmp: "exactly", n: 2 }, 1, [T(0, 1, "p9", "b9", "g9", "y1")], "failed"],
  ["valueCount exactly resolved", { kind: "valueCount", value: 9, cmp: "exactly", n: 2 }, 1, [T(0, 1, "p9", "b9", "g1", "y1"), T(1, 2, "g9", "y9", "g2", "y2")], "done"],
  ["valueCount exactly pending", { kind: "valueCount", value: 9, cmp: "exactly", n: 2 }, 1, [T(0, 1, "p9", "b9", "g1", "y1")], "pending"],
  ["valueCount ignores summit cards", { kind: "valueCount", value: 1, cmp: "exactly", n: 1 }, 1, [T(0, 1, "p9", "t1", "g1", "y2")], "pending"],
  // colour counts
  ["suitExact pending", { kind: "suitExact", parts: [{ suit: "pink", n: 1 }, { suit: "green", n: 1 }] }, 1, [T(0, 1, "p1", "g1", "b1", "b2")], "pending"],
  ["suitExact exceeded", { kind: "suitExact", parts: [{ suit: "pink", n: 1 }] }, 1, [T(0, 1, "p1", "p2", "b1", "b2")], "failed"],
  ["suitExact end done", { kind: "suitExact", parts: [{ suit: "pink", n: 1 }] }, 1, [T(0, 1, "p1", "b1", "b2", "b3")], "done", 1],
  ["suitExact end short", { kind: "suitExact", parts: [{ suit: "pink", n: 2 }] }, 1, [T(0, 1, "p1", "b1", "b2", "b3")], "failed", 1],
  ["eachSuit done", { kind: "eachSuit" }, 1, [T(0, 1, "p1", "b1", "g1", "y1")], "done"],
  ["eachSuit pending", { kind: "eachSuit" }, 1, [T(0, 1, "p1", "b1", "g1", "t1")], "pending"],
  ["eachSuit a colour lost", { kind: "eachSuit" }, 1, [T(0, 2, "p1", "p2", "p3", "p4"), T(1, 2, "p5", "p6", "p7", "p8"), T(2, 2, "p9", "b1", "b2", "b3")], "failed"],
  ["wholeSuit done", { kind: "wholeSuit" }, 1, [T(0, 1, "p1", "p2", "p3", "p4"), T(1, 1, "p5", "p6", "p7", "p8"), T(2, 1, "p9", "b1", "b2", "b3")], "done"],
  ["wholeSuit lost everywhere", { kind: "wholeSuit" }, 1, [T(0, 2, "p1", "b1", "g1", "y1")], "failed"],
  ["wholeSuit pending", { kind: "wholeSuit" }, 1, [T(0, 1, "p1", "p2", "p3", "p4")], "pending"],
  ["noSuits failed", { kind: "noSuits", suits: ["pink", "blue"] }, 1, [T(0, 1, "y1", "y2", "b1", "g1")], "failed"],
  ["noSuits pending", { kind: "noSuits", suits: ["pink", "blue"] }, 1, [T(0, 1, "y1", "y2", "g1", "g2")], "pending"],
  ["noSuits done", { kind: "noSuits", suits: ["pink", "blue"] }, 1, [T(0, 1, "y1", "y2", "g1", "g2")], "done", 1],
  ["noValues failed", { kind: "noValues", values: [8, 9] }, 1, [T(0, 1, "p9", "p1", "b1", "b2")], "failed"],
  ["noValues trumps do not count", { kind: "noValues", values: [4] }, 1, [T(0, 1, "p1", "t4", "b1", "b2")], "pending"],
  ["noValue trumps do not count", { kind: "noValue", value: 1 }, 1, [T(0, 1, "p9", "t1", "b2", "b3")], "pending"],
  ["equalSuits done", { kind: "equalSuits", a: "pink", b: "yellow" }, 1, [T(0, 1, "p1", "y1", "b1", "b2")], "done", 1],
  ["equalSuits unequal", { kind: "equalSuits", a: "pink", b: "yellow" }, 1, [T(0, 1, "p1", "p2", "y1", "b2")], "failed", 1],
  ["equalSuits needs one each", { kind: "equalSuits", a: "pink", b: "yellow" }, 1, [T(0, 1, "b1", "b2", "b3", "g1")], "failed", 1],
  ["equalSuits pending", { kind: "equalSuits", a: "pink", b: "yellow" }, 1, [T(0, 1, "p1", "b1", "b2", "b3")], "pending"],
  ["equalSuits suit lost", { kind: "equalSuits", a: "pink", b: "yellow" }, 1, [T(0, 2, "y1", "y2", "y3", "y4"), T(1, 2, "y5", "y6", "y7", "y8"), T(2, 2, "y9", "b1", "b2", "b3")], "failed"],
  ["equalSuitsTrick done", { kind: "equalSuitsTrick", a: "pink", b: "blue" }, 1, [T(0, 1, "p1", "p2", "b1", "b2")], "done"],
  ["equalSuitsTrick unequal", { kind: "equalSuitsTrick", a: "pink", b: "blue" }, 1, [T(0, 1, "p1", "p2", "p3", "b2")], "pending"],
  ["equalSuitsTrick needs one", { kind: "equalSuitsTrick", a: "pink", b: "blue" }, 1, [T(0, 1, "g1", "g2", "y1", "y2")], "pending"],
  // summit cards
  ["onlyTrumps done", { kind: "onlyTrumps", values: [1] }, 1, [T(0, 1, "p1", "t1", "p2", "p3"), T(1, 3, "p4", "p5", "p6", "t4"), T(2, 2, "b1", "t2", "b2", "t3")], "done"],
  ["onlyTrumps other summit won", { kind: "onlyTrumps", values: [1] }, 1, [T(0, 1, "p1", "t1", "p2", "t2")], "failed"],
  ["onlyTrumps wanted lost", { kind: "onlyTrumps", values: [1] }, 1, [T(0, 2, "p1", "t1", "p2", "p3")], "failed"],
  ["onlyTrumps pending", { kind: "onlyTrumps", values: [1] }, 1, [T(0, 1, "p1", "t1", "p2", "p3")], "pending"],
  ["exactTrumps three", { kind: "exactTrumps", n: 3 }, 1, [T(0, 1, "t1", "t2", "t3", "p1")], "pending"],
  // trick counts
  ["sameAsCaptain done", { kind: "sameAsCaptain" }, 1, [f(0, 0), f(1, 1)], "done", 2],
  ["sameAsCaptain pending", { kind: "sameAsCaptain" }, 1, [f(0, 0)], "pending"],
  ["sameAsCaptain unreachable", { kind: "sameAsCaptain" }, 1, [f(0, 0), f(1, 0), f(2, 0)], "failed", 4],
  ["fewestTricks done", { kind: "fewestTricks" }, 1, [f(0, 0), f(1, 2), f(2, 3)], "done", 3],
  ["fewestTricks tie", { kind: "fewestTricks" }, 1, [f(0, 0), f(1, 2)], "failed", 2],
  ["fewestTricks unreachable", { kind: "fewestTricks" }, 1, [f(0, 1), f(1, 1)], "failed", 3],
  ["fewestTricks pending", { kind: "fewestTricks" }, 1, [f(0, 0)], "pending"],
  ["moreThanOthers done", { kind: "moreThanOthers" }, 1, [1, 2, 3, 4, 5, 6].map((i) => f(i, 1)), "done"],
  ["moreThanOthers unreachable", { kind: "moreThanOthers" }, 1, [0, 1, 2, 3, 4].map((i) => f(i, 2)), "failed"],
  ["moreThanOthers pending", { kind: "moreThanOthers" }, 1, [f(0, 1), f(1, 2)], "pending"],
  ["moreThanOthers half is not enough", { kind: "moreThanOthers" }, 1, [f(0, 1), f(1, 1), f(2, 2), f(3, 2)], "failed", 4],
  ["predict done", { kind: "predict", hidden: false }, 1, [f(0, 1), f(1, 1)], "done", 2, 2],
  ["predict exceeded", { kind: "predict", hidden: true }, 1, [f(0, 1), f(1, 1), f(2, 1)], "failed", 10, 2],
  ["predict unreachable", { kind: "predict", hidden: true }, 1, [f(0, 0), f(1, 0)], "failed", 3, 2],
  ["predict pending", { kind: "predict", hidden: false }, 1, [f(0, 1)], "pending", 10, 2],
  ["predict short", { kind: "predict", hidden: false }, 1, [f(0, 1), f(1, 2)], "failed", 2, 2],
  // timing
  ["onlyFirstTrick done", { kind: "onlyFirstTrick" }, 1, [f(0, 1), f(1, 2)], "done", 2],
  ["onlyFirstTrick later win", { kind: "onlyFirstTrick" }, 1, [f(0, 1), f(1, 1)], "failed", 5],
  ["onlyFirstTrick first lost", { kind: "onlyFirstTrick" }, 1, [f(0, 2)], "failed"],
  ["onlyFirstTrick pending", { kind: "onlyFirstTrick" }, 1, [f(0, 1)], "pending"],
  ["firstTricks done", { kind: "firstTricks", k: 2 }, 1, [f(0, 1), f(1, 1)], "done"],
  ["firstTricks second lost", { kind: "firstTricks", k: 2 }, 1, [f(0, 1), f(1, 2)], "failed"],
  ["firstTricks pending", { kind: "firstTricks", k: 2 }, 1, [f(0, 1)], "pending"],
  ["noneOfFirst done", { kind: "noneOfFirst", k: 3 }, 1, [f(0, 0), f(1, 2), f(2, 3)], "done"],
  ["noneOfFirst failed", { kind: "noneOfFirst", k: 3 }, 1, [f(0, 0), f(1, 1)], "failed"],
  ["noneOfFirst pending", { kind: "noneOfFirst", k: 3 }, 1, [f(0, 0), f(1, 2)], "pending"],
  ["exactRun closed", { kind: "exactRun", n: 2 }, 1, [f(0, 1), f(1, 1), f(2, 0)], "done"],
  ["exactRun too long", { kind: "exactRun", n: 2 }, 1, [f(0, 1), f(1, 1), f(2, 1), f(3, 0)], "failed", 4],
  ["exactRun at the end", { kind: "exactRun", n: 2 }, 1, [f(0, 0), f(1, 1), f(2, 1)], "done", 3],
  ["exactRun pending", { kind: "exactRun", n: 2 }, 1, [f(0, 1)], "pending"],
  ["exactRun no room left", { kind: "exactRun", n: 3 }, 1, [f(0, 0), f(1, 0), f(2, 1)], "failed", 4],
  ["neverLead failed", { kind: "neverLead", suits: ["pink", "blue"] }, 1, [{ index: 0, leader: 1, winner: 2, plays: [{ seat: 1, card: C("p1") }, { seat: 2, card: C("p5") }, { seat: 3, card: C("p2") }, { seat: 0, card: C("p3") }] }], "failed"],
  ["neverLead allowed colour", { kind: "neverLead", suits: ["pink", "blue"] }, 1, [{ index: 0, leader: 1, winner: 2, plays: [{ seat: 1, card: C("g1") }, { seat: 2, card: C("g5") }, { seat: 3, card: C("g2") }, { seat: 0, card: C("g3") }] }], "pending"],
  ["neverLead others lead", { kind: "neverLead", suits: ["pink", "blue"] }, 1, [f(0, 1)], "done", 1],
  ["neverLead end", { kind: "neverLead", suits: ["pink"] }, 1, [f(0, 2)], "done", 1],
  // trick contents
  ["trickEven done", { kind: "trickEven" }, 1, [T(0, 1, "p2", "p4", "b6", "g8")], "done"],
  ["trickEven summit spoils", { kind: "trickEven" }, 1, [T(0, 1, "p2", "t2", "b6", "g8")], "pending"],
  ["trickEven not enough cards", { kind: "trickEven" }, 1, [T(0, 2, "p2", "p4", "p6", "p8"), T(1, 2, "b2", "b4", "b6", "b8"), T(2, 2, "g2", "g4", "g6", "g8"), T(3, 2, "y2", "y4", "y6", "y8")], "failed"],
  ["trickOdd summit spoils", { kind: "trickOdd" }, 1, [T(0, 1, "p1", "t1", "p3", "p5")], "pending"],
  ["trickRange done", { kind: "trickRange", min: 17, max: 19 }, 1, [T(0, 1, "p5", "p6", "b4", "g3")], "done"],
  ["trickRange outside", { kind: "trickRange", min: 17, max: 19 }, 1, [T(0, 1, "p5", "p6", "b4", "g1")], "pending"],
  ["trickRange impossible", { kind: "trickRange", min: 40, max: 50 }, 1, [f(0, 1)], "failed"],
  ["trickBelow impossible left", { kind: "trickBelow", n: 6 }, 1, [T(0, 2, "p1", "p2", "b1", "b2")], "failed"],
  ["trickBelow still possible", { kind: "trickBelow", n: 8 }, 1, [T(0, 2, "p1", "p2", "b1", "b2")], "pending"],
  ["trickAbove impossible left", { kind: "trickAbove", n: 33 }, 1, [T(0, 2, "p9", "b9", "g9", "y8")], "failed"],
  ["trickAbove needs no summit", { kind: "trickAbove", n: 10 }, 1, [T(0, 1, "p9", "t1", "g9", "y8")], "pending"],
  ["trickAllAbove done", { kind: "trickAllAbove", n: 5 }, 1, [T(0, 1, "p6", "p9", "b7", "g8")], "done"],
  ["trickAllAbove one low card", { kind: "trickAllAbove", n: 5 }, 1, [T(0, 1, "p6", "p9", "b5", "g8")], "pending"],
  ["trickAllBelow done", { kind: "trickAllBelow", n: 5 }, 1, [T(0, 1, "p1", "p4", "b2", "g3")], "done"],
  ["trickAllBelow summit", { kind: "trickAllBelow", n: 5 }, 1, [T(0, 1, "p1", "p2", "t1", "g3")], "pending"],
  ["trickAllBelow end", { kind: "trickAllBelow", n: 5 }, 1, [T(0, 1, "p5", "p6", "b1", "b2")], "failed", 1],
];

describe("evaluator: kinds added from the audit", () => {
  for (const [name, spec, owner, tricks, expected, total, pred] of cases) it(name, () => expect(ev(spec, owner, tricks, total ?? 10, 0, pred)).toBe(expected));
});

/** Kinds with evaluator cases in tasks.test.ts (older kinds). */
const OLDER = ["winCard", "winCards", "winCardWith", "exactTricks", "atLeastTricks", "atMostTricks", "moreThanCaptain", "fewerThanCaptain", "mostTricks", "onlyLastTrick", "firstTrick", "lastTrick", "firstAndLast", "trickNumber", "consecutive", "neverInRow", "noSuit", "noValue", "suitCards", "allOfValue", "moreSuitThan", "exactTrumps", "winWithTrump", "trickOdd", "trickBelow", "trickAbove", "fullSuitsTrick", "noHighWin"];

describe("every catalog kind has a test case", () => {
  it("covers each kind of the catalog with at least one evaluator case (here or in tasks.test.ts)", () => {
    const covered = new Set<string>([...cases.map((c) => c[1].kind), ...OLDER]);
    const used = new Set<TaskKind>(CATALOG_ENTRIES.map((e) => e.spec.kind));
    for (const k of used) expect(covered.has(k), `no test for ${k}`).toBe(true);
    expect(used.size).toBeGreaterThanOrEqual(50);
  });
});
