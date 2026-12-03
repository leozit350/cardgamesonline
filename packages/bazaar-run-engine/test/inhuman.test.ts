declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };
import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, nextRound, viewFor, type BotLevel } from "../src";

describe("inhuman bot", () => {
  it("plays legal actions across random positions and respects a small budget", () => {
    const rng = mulberry32(5);
    let worst = 0;
    for (let seed = 1; seed <= 4; seed++) {
      let { state } = newGame({ numPlayers: 2, seed });
      let steps = 0;
      while (state.phase !== "gameOver" && steps++ < 80) {
        if (state.phase === "roundEnd") {
          state = nextRound(state).state;
          continue;
        }
        const seat = state.turn;
        const view = viewFor(state, seat);
        const t0 = performance.now();
        const a = chooseBotAction(view, seat === 0 ? "inhuman" : "hard", rng, { budgetMs: 15 });
        if (seat === 0) worst = Math.max(worst, performance.now() - t0);
        expect(isLegal(state, seat, a)).toBe(true);
        state = apply(state, seat, a).state;
      }
    }
    if (!process.env.CI) expect(worst).toBeLessThan(400);
  });

  it("strength: inhuman beats hard (BOT_STRENGTH=1, INHUMAN_GAMES, INHUMAN_BUDGET)", () => {
    if (!process.env.BOT_STRENGTH) return;
    const games = Number(process.env.INHUMAN_GAMES ?? 40);
    const budgetMs = Number(process.env.INHUMAN_BUDGET ?? 300);
    let wins = 0;
    let worst = 0;
    for (let g = 0; g < games; g++) {
      const aSeat = g % 2;
      let { state } = newGame({ numPlayers: 2, seed: 5000 + g });
      const rng = mulberry32(g + 77);
      while (state.phase !== "gameOver") {
        if (state.phase === "roundEnd") {
          state = nextRound(state).state;
          continue;
        }
        const seat = state.turn;
        const level: BotLevel = seat === aSeat ? "inhuman" : "hard";
        const t0 = performance.now();
        const a = chooseBotAction(viewFor(state, seat), level, rng, { budgetMs });
        if (seat === aSeat) worst = Math.max(worst, performance.now() - t0);
        state = apply(state, seat, a).state;
      }
      if (state.players[aSeat].seals > state.players[1 - aSeat].seals) wins++;
    }
    console.log(`inhuman(${budgetMs}ms) vs hard: ${wins}/${games} = ${(wins / games).toFixed(3)} worst decision ${worst.toFixed(0)} ms`);
    expect(wins / games).toBeGreaterThan(0.5);
  }, 7_200_000);
});
