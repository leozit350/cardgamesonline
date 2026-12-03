import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, chooseInhuman, INHUMAN_TUNING, isLegal, legalActions, mulberry32, newGame, viewFor, SUPPORTED_PLAYER_COUNTS, DECK_SIZE, type BotLevel, type GameState, type PlayerCount } from "../src";

declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };

interface Result { winner: number; moves: number; turns: number }

/** Seats that may act now. */
function actors(s: GameState): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.config.numPlayers; i++) if (legalActions(s, i).length) out.push(i);
  return out;
}

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], budgetMs?: number): Result {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let moves = 0;
  while (state.phase !== "gameOver") {
    if (moves > 6000) throw new Error("game did not terminate");
    const who = actors(state);
    if (!who.length) throw new Error("stalled: " + JSON.stringify(state.pending));
    const seat = who[Math.floor(rng() * who.length)];
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, { budgetMs });
    if (!isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = apply(state, seat, action).state;
    moves++;
    const total = state.deck.length + state.players.reduce((a, p) => a + p.cards.length + p.revealed.length, 0) + (state.pending?.drawn.length ?? 0);
    if (total !== DECK_SIZE) throw new Error("cards lost");
  }
  return { winner: state.winner!, moves, turns: state.turnNo };
}

describe("inhuman bot", () => {
  it("plays legal moves in every kind of position and respects a small budget", () => {
    for (const n of [2, 4, 6] as PlayerCount[]) {
      for (let g = 0; g < 2; g++) {
        let { state } = newGame({ numPlayers: n, seed: 40 + g });
        const rng = mulberry32(g + 5);
        let moves = 0;
        let slowest = 0;
        while (state.phase !== "gameOver" && moves < 300) {
          const who = actors(state);
          const seat = who[Math.floor(rng() * who.length)];
          const view = viewFor(state, seat);
          const t0 = Date.now();
          const a = chooseBotAction(view, "inhuman", rng, { budgetMs: 15 });
          slowest = Math.max(slowest, Date.now() - t0);
          expect(isLegal(state, seat, a)).toBe(true);
          state = apply(state, seat, a).state;
          moves++;
        }
        if (!process.env.CI) expect(slowest).toBeLessThan(400);
      }
    }
  });
  it("finishes mixed games", () => {
    playGame(3, 77, ["inhuman", "hard", "normal"], 8);
    playGame(2, 78, ["hard", "inhuman"], 8);
  });
});

describe("bots finish games", () => {
  for (const level of ["easy", "normal", "hard"] as BotLevel[]) {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      it(`${level} bots, ${n} players`, () => {
        for (let g = 0; g < 12; g++) {
          const r = playGame(n, 100 + g, new Array(n).fill(level));
          expect(r.winner).toBeGreaterThanOrEqual(0);
        }
      });
    }
  }
  it("mixed levels", () => {
    for (let g = 0; g < 10; g++) playGame(5, 500 + g, ["easy", "normal", "hard", "hard", "easy"]);
  });
  it("a window left to time out always resolves", () => {
    let s = newGame({ numPlayers: 4, seed: 3 }).state;
    s = apply(s, s.turn, { type: "act", kind: "tax" }).state;
    expect(s.phase).toBe("window");
    s = apply(s, -1, { type: "windowTimeout" }).state;
    expect(s.phase).toBe("action");
  });
});

/** Win rate of `a` seats against `b` seats (rotating seats), in a 4-player game with two of each. */
function winRate(a: BotLevel, b: BotLevel, games: number, n: PlayerCount = 4): number {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const levels: BotLevel[] = [];
    for (let i = 0; i < n; i++) levels.push((i + g) % 2 === 0 ? a : b);
    const r = playGame(n, 9000 + g, levels);
    if (levels[r.winner] === a) wins++;
  }
  return wins / games;
}

const env = (k: string, d: number) => Number(process.env[k] ?? d);
/** Inhuman seats vs hard seats at a table with `k` inhuman seats of `n`, seat-balanced by rotating who sits where. */
function inhumanVsHard(n: PlayerCount, k: number, games: number, start: number, budgetMs: number) {
  let inhumanWins = 0;
  for (let g = 0; g < games; g++) {
    const levels: BotLevel[] = new Array(n).fill("hard");
    const off = g % n;
    for (let j = 0; j < k; j++) levels[(off + Math.floor((j * n) / k)) % n] = "inhuman";
    const r = playGame(n, start + g, levels, budgetMs);
    if (levels[r.winner] === "inhuman") inhumanWins++;
  }
  return { rate: inhumanWins / games, baseline: k / n, games };
}

describe.skipIf(!process.env.BOT_STRENGTH)("inhuman strength (BOT_STRENGTH=1)", () => {
  it("inhuman beats hard", () => {
    const n = env("BS_N", 4) as PlayerCount, k = env("BS_K", 2);
    const r = inhumanVsHard(n, k, env("BS_GAMES", 60), env("BS_START", 20000), env("BS_BUDGET", 100));
    console.log("inhuman-vs-hard", { n, k, budget: env("BS_BUDGET", 100), ...r });
    expect(r.rate).toBeGreaterThan(r.baseline);
  }, 3_600_000);
});

describe.skipIf(!process.env.BOT_STRENGTH)("bot strength (BOT_STRENGTH=1)", () => {
  it("hard > normal > easy", () => {
    const hn = winRate("hard", "normal", 600);
    const ne = winRate("normal", "easy", 600);
    const he = winRate("hard", "easy", 600);
    console.log({ hardVsNormal: hn, normalVsEasy: ne, hardVsEasy: he });
    expect(hn).toBeGreaterThan(0.5);
    expect(ne).toBeGreaterThan(0.5);
    expect(he).toBeGreaterThan(0.5);
  }, 600_000);
});
