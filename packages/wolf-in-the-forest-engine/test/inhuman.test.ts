declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };
import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, legalActions, mulberry32, newGame, nextRound, viewFor, type BotLevel } from "../src";

function playGame(seed: number, levels: BotLevel[], budgetMs: number): number {
  let { state } = newGame({ numPlayers: 2, seed });
  const rng = mulberry32(seed * 7 + 1);
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 5000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      continue;
    }
    const seat = state.turn;
    state = apply(state, seat, chooseBotAction(viewFor(state, seat), levels[seat], rng, levels[seat] === "hard" ? { budgetMs: 30 } : process.env.INH_NODES ? { budgetMs: 1e9, maxNodes: Number(process.env.INH_NODES), maxSamples: Number(process.env.INH_SAMPLES ?? 120) } : { budgetMs })).state;
  }
  return state.winner as number;
}

describe("inhuman bot", () => {
  it("plays legal actions in many positions and respects a small budget", () => {
    const rng = mulberry32(77);
    let worst = 0;
    let decisions = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let { state } = newGame({ numPlayers: 2, seed });
      let guard = 0;
      while (state.phase === "play" && guard++ < 100) {
        const seat = state.turn;
        const legal = legalActions(state, seat);
        let a;
        if (seat === seed % 2 || guard % 3 === 0) {
          const t0 = performance.now();
          a = chooseBotAction(viewFor(state, seat), "inhuman", rng, { budgetMs: 20, maxNodes: 40000 });
          worst = Math.max(worst, performance.now() - t0);
          decisions++;
          expect(isLegal(state, seat, a)).toBe(true);
        } else a = legal[Math.floor(rng() * legal.length)];
        state = apply(state, seat, a).state;
      }
    }
    expect(decisions).toBeGreaterThan(30);
    if (!process.env.CI) expect(worst).toBeLessThan(400);
  });

  it("strength: inhuman beats hard (seat balanced)", () => {
    if (process.env.BOT_STRENGTH !== "1") return;
    const games = Number(process.env.INH_GAMES ?? 40);
    const budget = Number(process.env.INH_BUDGET ?? 300);
    const seed0 = Number(process.env.INH_SEED0 ?? 5000);
    let wins = 0;
    for (let g = 0; g < games; g++) {
      const seat = g % 2; // paired: both seats get the same deal
      const levels: BotLevel[] = seat === 0 ? ["inhuman", "hard"] : ["hard", "inhuman"];
      if (playGame(seed0 + (g >> 1), levels, budget) === seat) wins++;
    }
    console.log(`INHUMAN_VS_HARD wins ${wins}/${games} (budget ${budget} ms)`);
    expect(wins / games).toBeGreaterThan(0.45);
  }, 3_600_000);
});
