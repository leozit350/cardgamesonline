import type { PlayerCount } from "../src/playerCounts";
declare const performance: { now(): number };
declare const console: { log(...a: unknown[]): void };
import { describe, expect, it } from "vitest";
import { applyAction, chooseBotAction, createGame, isLegal, mulberry32, startNextRound, totals, viewFor, type BotLevel } from "../src";

const STRENGTH = !!(globalThis as any).process?.env?.BOT_STRENGTH;

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], budgetMs: number, check = false): number[] {
  let { state } = createGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 5000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") { state = startNextRound(state).state; continue; }
    const seat = state.phase === "flip" ? state.players.findIndex((p) => !p.flipDecided) : state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, { budgetMs });
    if (check && !isLegal(state, seat, action)) throw new Error(`illegal ${JSON.stringify(action)}`);
    state = applyAction(state, seat, action).state;
  }
  return totals(state);
}

describe("inhuman bot", () => {
  it("plays legal complete games within budget", () => {
    let worst = 0;
    for (const n of [2, 3, 5] as PlayerCount[]) {
      let { state } = createGame({ numPlayers: n, seed: 11 + n });
      const rng = mulberry32(5);
      while (state.phase !== "gameOver") {
        if (state.phase === "roundEnd") { state = startNextRound(state).state; continue; }
        const seat = state.phase === "flip" ? state.players.findIndex((p) => !p.flipDecided) : state.turn;
        const t0 = performance.now();
        const a = chooseBotAction(viewFor(state, seat), "inhuman", rng, { budgetMs: 6 });
        worst = Math.max(worst, performance.now() - t0);
        expect(isLegal(state, seat, a)).toBe(true);
        state = applyAction(state, seat, a).state;
      }
    }
    expect(worst).toBeLessThan(150);
    const g = createGame({ numPlayers: 3, seed: 3 }).state;
    expect(isLegal(g, 0, chooseBotAction(viewFor(g, 0), "inhuman", mulberry32(1), { budgetMs: 0 }))).toBe(true);
  }, 120000);

  it.runIf(STRENGTH)("strength: inhuman vs hard (seat balanced)", () => {
    const games = Number((globalThis as any).process.env.BOT_STRENGTH_GAMES ?? 120);
    const budget = Number((globalThis as any).process.env.BOT_STRENGTH_BUDGET ?? 150);
    let w = 0, l = 0, ta = 0, tb = 0;
    for (let k = 0; k < games; k++) {
      const n = (3 + (k % 3)) as PlayerCount;
      const levels: BotLevel[] = Array.from({ length: n }, (_, i) => ((i + k) % 2 === 0 ? "inhuman" : "hard"));
      const t = playGame(n, 4000 + k, levels, budget);
      const avg = (lv: BotLevel) => { const x = t.filter((_, i) => levels[i] === lv); return x.reduce((p, q) => p + q, 0) / x.length; };
      ta += avg("inhuman"); tb += avg("hard");
      if (avg("inhuman") > avg("hard")) w++; else if (avg("inhuman") < avg("hard")) l++;
    }
    console.log(`inhuman(${budget}ms) vs hard: wins ${w}-${l} of ${games}, avg ${(ta / games).toFixed(2)} vs ${(tb / games).toFixed(2)}`);
    expect(w).toBeGreaterThan(l);
  }, 3600000);
});
