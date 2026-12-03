import { describe, expect, it } from "vitest";
import { ANIM_MS, animationMs, botDelayMs, type GameEvent } from "../src";

describe("botDelay", () => {
  it("waits for the deal animation after a round start", () => {
    const ev: GameEvent[] = [{ type: "roundStart", round: 0, dealer: 0, trump: 0, handSizes: [15, 15, 15, 15], betCount: 3, leaders: [], betOrder: [1, 2, 3, 0] }];
    expect(botDelayMs(ev, false, () => 0)).toBeGreaterThanOrEqual(ANIM_MS.deal);
  });
  it("is longer after a trick resolves than after a plain play", () => {
    const play: GameEvent[] = [{ type: "play", seat: 0, card: 1, handIndex: 0 }];
    const end: GameEvent[] = [...play, { type: "trickEnd", winner: 0, plays: [], trickNo: 1 }];
    expect(animationMs(end)).toBeGreaterThan(animationMs(play));
    expect(botDelayMs(end, true, () => 0)).toBeGreaterThan(botDelayMs(play, true, () => 0));
  });
  it("has a default pause with no events", () => {
    expect(botDelayMs(null, true, () => 0)).toBe(800);
  });
});
