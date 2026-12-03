declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };
import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, nextRound, viewFor, type BotLevel } from "../src";

interface Result {
  totals: number[];
  winner: number;
  rounds: number;
}

function playGame(seed: number, levels: BotLevel[], check = true, budgetMs?: number): Result {
  let { state } = newGame({ numPlayers: 2, seed });
  const rng = mulberry32(seed * 7 + 1);
  let rounds = 1;
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 5000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      rounds++;
      continue;
    }
    const seat = state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, { budgetMs });
    if (check && !isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = apply(state, seat, action).state;
  }
  const totals = state.players.map((p) => p.score);
  return { totals, winner: state.winner as number, rounds };
}

function match(a: BotLevel, b: BotLevel, games: number, budgetMs?: number): number {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const aSeat = g % 2;
    const levels: BotLevel[] = aSeat === 0 ? [a, b] : [b, a];
    if (playGame(1000 + g, levels, false, budgetMs).winner === aSeat) wins++;
  }
  return wins / games;
}

describe("bots", () => {
  it("finish full games at every level without illegal actions", () => {
    const levels: BotLevel[] = ["easy", "normal", "hard"];
    for (const a of levels) {
      for (const b of levels) {
        for (let seed = 1; seed <= 2; seed++) {
          const r = playGame(seed, [a, b], true, 3);
          expect(Math.max(...r.totals)).toBeGreaterThanOrEqual(21);
        }
      }
    }
  });

  it("use every power without breaking the rules (games with many powers)", () => {
    // across many easy-vs-easy games every pending kind occurs; all actions legal
    let swaps = 0;
    let buries = 0;
    for (let seed = 50; seed < 60; seed++) {
      let { state } = newGame({ numPlayers: 2, seed });
      const rng = mulberry32(seed);
      let guard = 0;
      while (state.phase === "play" && guard++ < 100) {
        if (state.pending?.kind === "swap") swaps++;
        if (state.pending?.kind === "bury") buries++;
        const a = chooseBotAction(viewFor(state, state.turn), "normal", rng);
        expect(isLegal(state, state.turn, a)).toBe(true);
        state = apply(state, state.turn, a).state;
      }
    }
    expect(swaps).toBeGreaterThan(0);
    expect(buries).toBeGreaterThan(0);
  });

  it("hard stays within a small budget on the server settings", () => {
    let { state } = newGame({ numPlayers: 2, seed: 9 });
    const rng = mulberry32(3);
    let worst = 0;
    let guard = 0;
    while (state.phase === "play" && guard++ < 100) {
      const v = viewFor(state, state.turn);
      const t0 = performance.now();
      const a = chooseBotAction(v, "hard", rng, { budgetMs: 5, maxMoves: 600 });
      worst = Math.max(worst, performance.now() - t0);
      state = apply(state, state.turn, a).state;
    }
    if (!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI) expect(worst).toBeLessThan(60); // timing is only asserted locally; shared CI runners are too noisy // generous for shared machines
  });

  it("strength: hard beats normal beats easy", () => {
    const big = process.env.BOT_STRENGTH === "1";
    const games = big ? 300 : 60;
    const budget = big ? 30 : 5;
    const hn = match("hard", "normal", games, budget);
    const ne = match("normal", "easy", games);
    const he = match("hard", "easy", games, budget);
    console.log(`win rates (${games} games, seats alternated): hard>normal ${hn}, normal>easy ${ne}, hard>easy ${he}`);
    expect(ne).toBeGreaterThan(0.5);
    expect(he).toBeGreaterThan(0.5);
    expect(hn).toBeGreaterThan(0.5);
  }, 1200000);
});
