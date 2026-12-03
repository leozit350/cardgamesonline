import { describe, expect, it } from "vitest";
import { animationMs, botDelayMs, type GameEvent } from "../src";

const take: GameEvent = { type: "takeGood", seat: 1, index: 2, good: "gems" };
const refill: GameEvent = { type: "refill", slots: [2], cards: ["silk"] };

describe("botDelayMs", () => {
  it("waits for animations plus a beat", () => {
    expect(botDelayMs([take, refill], false, () => 0)).toBeGreaterThanOrEqual(animationMs([take, refill]) + 250);
    expect(animationMs([take, refill])).toBeGreaterThan(animationMs([take]));
  });
  it("bot after bot is shorter than bot after human", () => {
    expect(botDelayMs([take], true, () => 0)).toBeLessThan(botDelayMs([take], false, () => 0));
  });
  it("has a default when nothing happened yet", () => {
    expect(botDelayMs(null, false, () => 0)).toBeGreaterThanOrEqual(800);
  });
});
