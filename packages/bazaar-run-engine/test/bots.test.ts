declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };
import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, nextRound, viewFor, type BotLevel, type GameState } from "../src";

interface Result {
  seals: number[];
  winner: number;
  rounds: number;
  turns: number;
}

function playGame(seed: number, levels: BotLevel[], check = true): Result {
  let { state } = newGame({ numPlayers: 2, seed });
  const rng = mulberry32(seed * 7 + 1);
  let rounds = 1;
  let turns = 0;
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 20000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      rounds++;
      continue;
    }
    const seat = state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng);
    if (check && !isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = apply(state, seat, action).state;
    turns++;
  }
  const seals = state.players.map((p) => p.seals);
  return { seals, winner: seals[0] > seals[1] ? 0 : 1, rounds, turns };
}

/** Win rate of `a` against `b` over `games` games, alternating seats. */
function match(a: BotLevel, b: BotLevel, games: number): number {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const aSeat = g % 2;
    const levels: BotLevel[] = aSeat === 0 ? [a, b] : [b, a];
    if (playGame(1000 + g, levels, false).winner === aSeat) wins++;
  }
  return wins / games;
}

describe("bots", () => {
  it("finish full games at every level without illegal actions", () => {
    const levels: BotLevel[] = ["easy", "normal", "hard"];
    for (const a of levels) {
      for (const b of levels) {
        for (let seed = 1; seed <= 3; seed++) {
          const r = playGame(seed, [a, b]);
          expect(r.seals.some((x) => x >= 2)).toBe(true);
        }
      }
    }
  });

  it("choose quickly", () => {
    let { state } = newGame({ numPlayers: 2, seed: 9 });
    const rng = mulberry32(3);
    let worst = 0;
    let steps = 0;
    while (state.phase !== "gameOver" && steps++ < 600) {
      if (state.phase === "roundEnd") {
        state = nextRound(state).state;
        continue;
      }
      const v = viewFor(state, state.turn);
      const t0 = performance.now();
      const a = chooseBotAction(v, "hard", rng);
      worst = Math.max(worst, performance.now() - t0);
      state = apply(state, state.turn, a).state;
    }
    if (!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI) expect(worst).toBeLessThan(20); // timing is only asserted locally; shared CI runners are too noisy // generous: shared CI machines; typical is well under 2 ms
  });

  it("strength: hard beats normal beats easy", () => {
    const big = process.env.BOT_STRENGTH === "1";
    const games = big ? 400 : 40;
    const hn = match("hard", "normal", games);
    const ne = match("normal", "easy", games);
    const he = match("hard", "easy", games);
    console.log(`win rates (${games} games, seats alternated): hard>normal ${hn}, normal>easy ${ne}, hard>easy ${he}`);
    expect(hn).toBeGreaterThan(0.5);
    expect(ne).toBeGreaterThan(0.55);
    expect(he).toBeGreaterThan(0.6);
  }, 600000);
});

export type { GameState };
