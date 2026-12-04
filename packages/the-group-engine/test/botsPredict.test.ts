import { describe, expect, it } from "vitest";
import { makeCard } from "../src/rules";
import { predictTricks } from "../src/taskAi";
import { taskById } from "../src";

describe("bot predictions respect the seat's other tasks", () => {
  const weak = [makeCard("pink", 1), makeCard("pink", 2), makeCard("blue", 3), makeCard("green", 2), makeCard("yellow", 1), makeCard("blue", 1), makeCard("green", 4), makeCard("yellow", 3), makeCard("pink", 5), makeCard("blue", 2)];
  it("a weak hand holding 'exactly three in a row' announces at least three", () => {
    expect(predictTricks(weak, 4)).toBeLessThan(3);
    expect(predictTricks(weak, 4, [taskById("exact-run-3").spec])).toBeGreaterThanOrEqual(3);
  });
  it("stays under an at-most task", () => {
    const strong = [makeCard("pink", 9), makeCard("blue", 9), makeCard("green", 9), makeCard("yellow", 9), makeCard("trump", 4), makeCard("trump", 3), makeCard("pink", 8), makeCard("blue", 8), makeCard("green", 8), makeCard("yellow", 8)];
    expect(predictTricks(strong, 4)).toBeGreaterThan(3);
    expect(predictTricks(strong, 4, [{ kind: "atMostTricks", n: 2 }])).toBeLessThanOrEqual(2);
  });
});
