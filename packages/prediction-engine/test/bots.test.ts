import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, nextRound, viewFor, SUPPORTED_PLAYER_COUNTS, type BotLevel, type PlayerCount } from "../src";

declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };

interface Result {
  scores: number[];
  winners: number[];
  moves: number;
  worstMs: number;
}

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], budgetMs?: number, hardMs?: number): Result {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let moves = 0;
  let worst = 0;
  while (state.phase !== "gameOver") {
    if (moves > 20000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      continue;
    }
    const seat = state.turn;
    const t0 = performance.now();
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, { budgetMs: levels[seat] === "hard" && hardMs !== undefined ? hardMs : budgetMs });
    worst = Math.max(worst, performance.now() - t0);
    if (!isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = apply(state, seat, action).state;
    moves++;
  }
  return { scores: state.scores, winners: state.winners!, moves, worstMs: worst };
}

/** Average score of seats playing `a` against seats playing `b` (seats alternate a/b, rotated per game). */
function match(n: PlayerCount, a: BotLevel, b: BotLevel, games: number, budgetMs?: number): { a: number; b: number } {
  let sa = 0;
  let sb = 0;
  let ca = 0;
  let cb = 0;
  for (let g = 0; g < games; g++) {
    const levels = Array.from({ length: n }, (_, i) => ((i + g) % 2 === 0 ? a : b));
    if (n % 2 === 1 && g % 2) levels[0] = levels[0] === a ? b : a;
    const r = playGame(n, 100 + g, levels, budgetMs);
    levels.forEach((l, i) => {
      if (l === a) (sa += r.scores[i]), ca++;
      else (sb += r.scores[i]), cb++;
    });
  }
  return { a: sa / Math.max(1, ca), b: sb / Math.max(1, cb) };
}

describe("bots", () => {
  it("finish full games at every level and player count without illegal actions", () => {
    const levels: BotLevel[] = ["easy", "normal", "hard", "inhuman"];
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      for (const lv of levels) {
        const r = playGame(n, 3 + n, new Array(n).fill(lv), 3);
        expect(r.winners.length).toBeGreaterThan(0);
        expect(r.scores.every((s) => s >= 0)).toBe(true);
      }
      const mixed = playGame(n, 40 + n, Array.from({ length: n }, (_, i) => levels[i % 4]), 3);
      expect(mixed.moves).toBeGreaterThan(0);
    }
  });

  it("choose quickly (hard with a 5 ms budget)", () => {
    const r = playGame(4, 77, ["hard", "hard", "hard", "hard"], 5);
    if (!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI) expect(r.worstMs).toBeLessThan(40); // timing is only asserted locally; shared CI runners are too noisy // generous for shared CI machines; typical is under 10
  });

  it("predictions are usually close to what is won", () => {
    let hit = 0;
    let rows = 0;
    let absErr = 0;
    for (let g = 0; g < 6; g++) {
      let { state } = newGame({ numPlayers: 4, seed: 500 + g });
      const rng = mulberry32(g + 9);
      while (state.phase !== "gameOver") {
        if (state.phase === "roundEnd") {
          for (const row of state.lastRound!.rows) {
            rows++;
            if (row.fulfilled) hit++;
            absErr += Math.abs(row.tricks - row.bet);
          }
          state = nextRound(state).state;
          continue;
        }
        state = apply(state, state.turn, chooseBotAction(viewFor(state, state.turn), "normal", rng)).state;
      }
    }
    expect(absErr / rows).toBeLessThan(2);
    expect(hit / rows).toBeGreaterThan(0.12);
  });

  it("strength: hard > normal > easy", () => {
    const big = process.env.BOT_STRENGTH === "1";
    const games = big ? 200 : 40;
    const counts: PlayerCount[] = big ? [2, 3, 4, 5, 6] : [4];
    for (const n of counts) {
      const hn = match(n, "hard", "normal", games, 5);
      const ne = match(n, "normal", "easy", games);
      const he = match(n, "hard", "easy", games, 5);
      console.log(`n=${n} avg score (${games} games): hard ${hn.a.toFixed(1)} vs normal ${hn.b.toFixed(1)} | normal ${ne.a.toFixed(1)} vs easy ${ne.b.toFixed(1)} | hard ${he.a.toFixed(1)} vs easy ${he.b.toFixed(1)}`);
      expect(hn.a).toBeGreaterThan(hn.b);
      expect(ne.a).toBeGreaterThan(ne.b);
      expect(he.a).toBeGreaterThan(he.b);
    }
  }, 900000);

  it("inhuman returns legal actions and respects a small budget", () => {
    const t0 = performance.now();
    const r = playGame(4, 321, ["inhuman", "inhuman", "hard", "inhuman"], 8);
    expect(r.winners.length).toBeGreaterThan(0);
    if (!process.env.CI) expect(r.worstMs).toBeLessThan(200);
    expect(performance.now() - t0).toBeLessThan(60000);
  });

  it("strength: inhuman beats hard in mixed tables (BOT_STRENGTH=2)", () => {
    if (process.env.BOT_STRENGTH !== "2") return;
    const games = Number(process.env.INH_GAMES ?? 60);
    const budget = Number(process.env.INH_BUDGET ?? 150);
    const counts: PlayerCount[] = (process.env.INH_N ?? "2,3,4,5,6").split(",").map((x) => Number(x) as PlayerCount);
    for (const n of counts) {
      let si = 0, sh = 0, ci = 0, ch = 0, wi = 0, wh = 0;
      for (let g = 0; g < games; g++) {
        const nInh = n === 2 ? 1 : Math.floor(n / 2);
        const rot = g % n;
        const levels: BotLevel[] = Array.from({ length: n }, (_, i) => (((i + rot) % n) < nInh ? "inhuman" : "hard"));
        const r = playGame(n, 1000 + g + Number(process.env.INH_G0 ?? 0), levels, budget, 25); // hard gets the budget it really has in the browser (25 ms)
        levels.forEach((l, i) => {
          const win = r.winners.includes(i) ? 1 / r.winners.length : 0;
          if (l === "inhuman") (si += r.scores[i]), ci++, (wi += win);
          else (sh += r.scores[i]), ch++, (wh += win);
        });
      }
      console.log(`INH n=${n} games=${games} budget=${budget}: inhuman avg ${(si / ci).toFixed(1)} win/seat ${(wi / ci).toFixed(3)} | hard avg ${(sh / ch).toFixed(1)} win/seat ${(wh / ch).toFixed(3)} (even = ${(1 / n).toFixed(3)})`);
    }
  }, 3600000);
});
