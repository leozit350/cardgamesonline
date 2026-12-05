import { describe, expect, it } from "vitest";
import { makeSolver, solveWin } from "../src/solve";
import { C, playState } from "./helpers";

const input = (s: ReturnType<typeof playState>) => ({ n: s.config.numPlayers, captain: s.captain, total: s.totalTricks, tricks: s.tricks, cur: s.trick, leader: s.leader, tasks: s.tasks });

describe("exact solver", () => {
  // 3 players, 2 tricks. Seat 1 must win the pink 9: seat 0 leads pink and nobody beats the 9 except seat 1's own card.
  const hands = [["p2", "b1"], ["p9", "b2"], ["p3", "b3"]];

  it("finds a winning line and refuses an impossible task", () => {
    const ok = playState(hands, [{ id: "win-p9", owner: 1 }]);
    ok.totalTricks = 2;
    expect(solveWin(input(ok), ok.hands, { nodes: 1000 })).toBe(true);
    const other = playState(hands, [{ id: "win-p9", owner: 1 }, { id: "win-b3", owner: 0 }]);
    other.totalTricks = 2;
    expect(solveWin(input(other), other.hands, { nodes: 1000 })).toBe(false);
  });

  it("answers per first card with a shared solver and reports an exhausted budget as null", () => {
    const s = playState(hands, [{ id: "win-p9", owner: 1 }]);
    s.totalTricks = 2;
    const sv = makeSolver(input(s), s.hands);
    expect(sv.first(C("p2"), { nodes: 1000 })).toBe(true);
    expect(sv.first(C("b1"), { nodes: 1000 })).toBe(true); // leading b1 lets seat 1 win later with p9? only if p9 wins a trick: yes
    expect(sv.first(C("p2"), { nodes: 0 })).toBe(null);
  });
});
