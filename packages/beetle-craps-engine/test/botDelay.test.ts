import { describe, expect, it } from "vitest";
import { ANIM_MS, botDelayMs } from "../src";

describe("botDelayMs", () => {
  it("waits for the deal to finish", () => {
    expect(botDelayMs([{ type: "start", first: 0, handSizes: [16, 16, 16, 16] }], false, () => 0)).toBeGreaterThan(ANIM_MS.deal);
  });
  it("gives the reveal time to play", () => {
    const d = botDelayMs([{ type: "reveal", card: 1, claim: 2, passer: 0, caller: 1, verdict: true, correct: false, taker: 1 }], false, () => 0);
    expect(d).toBeGreaterThan(ANIM_MS.reveal);
  });
  it("has a sane default", () => { expect(botDelayMs(null, false, () => 0)).toBeGreaterThanOrEqual(800); });
});
