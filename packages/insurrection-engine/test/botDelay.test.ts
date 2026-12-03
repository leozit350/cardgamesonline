import { describe, expect, it } from "vitest";
import { ANIM_MS, animationMs, botDelayMs, type GameEvent } from "../src";

describe("botDelay", () => {
  it("waits for the deal animation after the start", () => {
    const ev: GameEvent[] = [{ type: "start", first: 0, coins: [2, 2], influence: 2 }, { type: "turn", seat: 0 }];
    expect(botDelayMs(ev, false, () => 0)).toBeGreaterThanOrEqual(ANIM_MS.deal);
  });
  it("is longer after a challenge than after a plain action", () => {
    const a: GameEvent[] = [{ type: "action", seat: 0, kind: "tax", target: null, claim: 0, cost: 0 }];
    const b: GameEvent[] = [...a, { type: "challenge", challenger: 1, claimer: 0, role: 0, context: "action" }, { type: "proven", seat: 0, role: 0 }];
    expect(animationMs(b)).toBeGreaterThan(animationMs(a));
    expect(botDelayMs(b, true, () => 0)).toBeGreaterThan(botDelayMs(a, true, () => 0));
  });
  it("has a default pause with no events", () => {
    expect(botDelayMs(null, true, () => 0)).toBe(800);
  });
});
