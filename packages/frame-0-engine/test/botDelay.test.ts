import { describe, expect, it } from "vitest";
import { animationMs, botDelayMs, type GameEvent } from "../src";

const draw: GameEvent = { type: "draw", seat: 1, from: "deck" };
const place: GameEvent = { type: "place", seat: 1, slot: 2, fromDiscard: false, card: null, replaced: 7 };

describe("botDelayMs", () => {
  it("waits for animations plus a beat", () => {
    expect(botDelayMs([draw], false, () => 0)).toBeGreaterThanOrEqual(animationMs([draw]) + 200);
    expect(animationMs([draw, place])).toBeGreaterThan(animationMs([draw]));
  });
  it("bot after bot is shorter than bot after human", () => {
    expect(botDelayMs([place], true, () => 0)).toBeLessThan(botDelayMs([place], false, () => 0));
  });
  it("has a default when nothing happened yet", () => {
    expect(botDelayMs(null, false, () => 0)).toBeGreaterThanOrEqual(800);
  });
});
