import { describe, expect, it } from "vitest";
import { animationMs, botDelayMs, type GameEvent } from "../src";

const h = (id: number, a: number, b: number) => ({ card: { id, a, b }, flipped: false });
const show = (n: number): GameEvent => ({ type: "show", seat: 1, start: 0, end: n - 1, cards: Array.from({ length: n }, (_, i) => h(i, 1, 2 + i)), kind: "run", captured: 0, previousOwner: null });
const scout = (flipped: boolean): GameEvent => ({ type: "scout", seat: 1, fromOwner: 0, fromEnd: "left", card: { id: 1, a: 1, b: 2 }, flipped, insertAt: 0, usedScoutShow: false });

describe("botDelayMs", () => {
  const mid = () => 0.5;
  it("flip phase decisions are quick", () => {
    const d = botDelayMs([{ type: "handFlipped", seat: 1, flipped: false }], true, mid);
    expect(d).toBeGreaterThanOrEqual(250);
    expect(d).toBeLessThanOrEqual(400);
  });
  it("waits at least the animation plus a beat, and Scout & Show allows for both", () => {
    expect(botDelayMs([show(3)], false, () => 0)).toBeGreaterThanOrEqual(animationMs([show(3)]) + 200);
    const ss = [scout(true), show(2)];
    expect(animationMs(ss)).toBeGreaterThan(animationMs([show(2)]));
    expect(botDelayMs(ss, true, () => 0)).toBeGreaterThanOrEqual(animationMs(ss) + 100);
  });
  it("bot after bot is shorter than bot after human", () => {
    expect(botDelayMs([scout(false)], true, () => 0)).toBeLessThan(botDelayMs([scout(false)], false, () => 0));
  });
});
