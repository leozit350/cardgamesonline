import type { PlayerCount } from "../src/playerCounts";
declare const performance: { now(): number };
declare const console: { log(...a: unknown[]): void };
import { describe, expect, it } from "vitest";
import {
  applyAction, chooseBotAction, createGame, isLegal, mulberry32, startNextRound, totals, viewFor, legalActions,
  type BotLevel, type GameState,
} from "../src";

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], check = true): number[] {
  let { state } = createGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let rounds = 1;
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 5000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = startNextRound(state).state;
      rounds++;
      continue;
    }
    const seats = state.phase === "flip" ? state.players.map((p, i) => (p.flipDecided ? -1 : i)).filter((i) => i >= 0) : [state.turn];
    const seat = seats[0];
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng);
    if (check && !isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = applyAction(state, seat, action).state;
  }
  expect(rounds).toBe(n);
  return totals(state);
}

describe("bots", () => {
  it.each([3, 4, 5] as const)("play legal complete games with all levels (%i players)", (n) => {
    const lv: BotLevel[] = ["easy", "normal", "hard", "normal", "hard"];
    for (let seed = 1; seed <= 6; seed++) {
      const levels = lv.map((_, i) => lv[(i + seed) % 5]);
      const t = playGame(n, seed, levels);
      expect(t.length).toBe(n);
    }
  }, 120000);

  it("decisions are fast", () => {
    let { state } = createGame({ numPlayers: 5, seed: 5 });
    const rng = mulberry32(3);
    let worst = 0;
    while (state.phase !== "gameOver") {
      if (state.phase === "roundEnd") { state = startNextRound(state).state; continue; }
      const seat = state.phase === "flip" ? state.players.findIndex((p) => !p.flipDecided) : state.turn;
      const t0 = performance.now();
      const a = chooseBotAction(viewFor(state, seat), "hard", rng);
      worst = Math.max(worst, performance.now() - t0);
      state = applyAction(state, seat, a).state;
    }
    expect(worst).toBeLessThan(80);
  });

  it("bot never sees hidden info: view has no opponent hands", () => {
    const { state } = createGame({ numPlayers: 4, seed: 2 });
    const v = viewFor(state, 1);
    expect(JSON.stringify(v)).not.toContain('"hand":[{"card":{"id":' + 99999);
    expect(v.seats.filter((s) => s.hand).length).toBe(1);
  });

  it("strength: hard vs easy, normal vs easy", () => {
    // Full comparison: BOT_STRENGTH=1 npx vitest run (200 games). Default stays fast for CI.
    const games = (globalThis as any).process?.env?.BOT_STRENGTH ? 200 : 12;
    const wins = (a: BotLevel, b: BotLevel) => {
      let wa = 0, wb = 0, ta = 0, tb = 0;
      for (let g = 0; g < games; g++) {
        const n = (3 + (g % 3)) as PlayerCount;
        const levels: BotLevel[] = Array.from({ length: n }, (_, i) => ((i + g) % 2 === 0 ? a : b));
        const t = playGame(n, 1000 + g, levels, false);
        const sa = t.filter((_, i) => levels[i] === a), sb = t.filter((_, i) => levels[i] === b);
        const avgA = sa.reduce((x, y) => x + y, 0) / sa.length, avgB = sb.reduce((x, y) => x + y, 0) / sb.length;
        ta += avgA; tb += avgB;
        if (avgA > avgB) wa++; else if (avgB > avgA) wb++;
      }
      console.log(`${a} vs ${b}: wins ${wa}-${wb} of ${games}, avg score ${(ta / games).toFixed(2)} vs ${(tb / games).toFixed(2)}`);
      return [wa, wb];
    };
    const [h, e] = wins("hard", "easy");
    expect(h).toBeGreaterThan(e);
    const [nn, ne] = wins("normal", "easy");
    expect(nn).toBeGreaterThan(ne);
    if ((globalThis as any).process?.env?.BOT_STRENGTH) wins("hard", "normal");
  }, 300000);
});

// silence unused
void ({} as GameState);
void legalActions;
