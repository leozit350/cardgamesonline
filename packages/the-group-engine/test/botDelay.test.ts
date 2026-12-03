import { describe, expect, it } from "vitest";
import { ANIM_MS, animationMs, botDelayMs, type GameEvent } from "../src";
import { C } from "./helpers";

const play: GameEvent = { type: "play", seat: 1, card: C("p5"), handIndex: 2 };
const won: GameEvent = { type: "trickWon", winner: 1, index: 0, plays: [] };

describe("botDelayMs", () => {
  it("waits for animations plus a beat", () => {
    expect(botDelayMs([play, won], false, () => 0)).toBeGreaterThanOrEqual(animationMs([play, won]) + 250);
    expect(animationMs([play, won])).toBe(ANIM_MS.play + ANIM_MS.trickWon);
  });
  it("bot after bot is shorter than bot after human", () => {
    expect(botDelayMs([play], true, () => 0)).toBeLessThan(botDelayMs([play], false, () => 0));
  });
  it("waits for the deal animation after missionStart", () => {
    const start: GameEvent = { type: "missionStart", mission: 1, attempt: 1, captain: 0, handSizes: [10], modifiers: [], target: 2, totalTricks: 10 };
    expect(botDelayMs([start], false, () => 0)).toBeGreaterThanOrEqual(ANIM_MS.deal);
  });
  it("has a default when nothing happened yet", () => {
    expect(botDelayMs(null, false, () => 0)).toBeGreaterThanOrEqual(800);
  });
});
