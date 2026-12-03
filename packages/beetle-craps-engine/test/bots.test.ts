import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, viewFor, SUPPORTED_PLAYER_COUNTS, type BotLevel, type PlayerCount } from "../src";

declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };

interface Result { loser: number; reason: string; moves: number }

function playGame(n: PlayerCount, seed: number, levels: BotLevel[]): Result {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  while (state.phase !== "gameOver") {
    if (state.moves > 5000) throw new Error("game did not terminate");
    const seat = state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng);
    if (!isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    state = apply(state, seat, action).state;
  }
  return { loser: state.loser!, reason: state.loseReason!, moves: state.moves };
}

/** Loss rate of each level in mixed tables (seat assignment rotates per game). */
function lossRates(n: PlayerCount, levels: BotLevel[], games: number): Record<BotLevel, number> {
  const loses: Record<string, number> = { easy: 0, normal: 0, hard: 0, inhuman: 0 };
  const seats: Record<string, number> = { easy: 0, normal: 0, hard: 0, inhuman: 0 };
  for (let g = 0; g < games; g++) {
    const lv = Array.from({ length: n }, (_, i) => levels[(i + g) % levels.length]);
    const r = playGame(n, 500 + g, lv);
    lv.forEach((l) => seats[l]++);
    loses[lv[r.loser]]++;
  }
  const out = {} as Record<BotLevel, number>;
  for (const l of ["easy", "normal", "hard", "inhuman"] as const) out[l] = seats[l] ? loses[l] / seats[l] : 0;
  return out;
}

describe("bots", () => {
  it("finish full games at every level and player count without illegal actions", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) for (const lv of ["easy", "normal", "hard"] as const) {
      for (let g = 0; g < 4; g++) {
        const r = playGame(n, 3 + n + g, new Array(n).fill(lv));
        expect(["four", "empty"]).toContain(r.reason);
        expect(r.moves).toBeGreaterThan(2);
      }
    }
  });
  it("mixed levels finish too", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) playGame(n, 77 + n, Array.from({ length: n }, (_, i) => (["easy", "normal", "hard"] as const)[i % 3]));
  });
  it("is deterministic for a view and rng, and needs a seat", () => {
    const { state } = newGame({ numPlayers: 4, seed: 4 });
    const v = viewFor(state, state.turn);
    expect(chooseBotAction(v, "hard", mulberry32(1))).toEqual(chooseBotAction(v, "hard", mulberry32(1)));
    expect(() => chooseBotAction(viewFor(state, null), "normal")).toThrow();
  });
  it("hard loses less than easy (small run); full ordering with BOT_STRENGTH=1", () => {
    const g = process.env.BOT_STRENGTH ? 1500 : 150;
    const rates = lossRates(4, ["easy", "normal", "hard"], g);
    console.log("loss rates (4p, 3 levels mixed):", rates);
    if (process.env.BOT_STRENGTH) {
      expect(rates.hard).toBeLessThan(rates.normal);
      expect(rates.normal).toBeLessThan(rates.easy);
    } else {
      expect(rates.hard).toBeLessThan(rates.easy);
    }
  }, 600_000);
  if (process.env.BOT_STRENGTH) {
    it("strength by player count", () => {
      for (const n of [3, 5, 6] as PlayerCount[]) {
        const rates = lossRates(n, ["easy", "normal", "hard"], 800);
        console.log(`loss rates (${n}p):`, rates);
        expect(rates.hard).toBeLessThan(rates.easy);
      }
    }, 600_000);
  }
  it("inhuman plays legal full games at every player count", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      const r = playGame(n, 21 + n, Array.from({ length: n }, (_, i) => (i % 2 ? "inhuman" : "hard") as BotLevel));
      expect(["four", "empty"]).toContain(r.reason);
    }
  });
  it("inhuman is quick with a small budget", () => {
    const t0 = Date.now();
    playGame(4, 9, new Array(4).fill("inhuman"));
    if (!process.env.CI) expect(Date.now() - t0).toBeLessThan(5000);
  });
  if (process.env.BOT_STRENGTH) {
    it("inhuman vs hard, seat-balanced", () => {
      for (const n of [3, 4, 5, 6] as PlayerCount[]) {
        const games = 1500;
        // 1 inhuman seat among hards (rotating), so a fair share of losses is 1/n.
        let inLoss = 0;
        for (let g = 0; g < games; g++) {
          const lv: BotLevel[] = new Array(n).fill("hard");
          lv[g % n] = "inhuman";
          const r = playGame(n, 9000 + g, lv);
          if (lv[r.loser] === "inhuman") inLoss++;
        }
        (globalThis as any).process.stderr.write(`inhuman vs ${n - 1} hard (${n}p): loss ${(inLoss / games * 100).toFixed(1)}% vs fair ${(100 / n).toFixed(1)}% over ${games} games\n`);
        expect(inLoss / games).toBeLessThan(1 / n);
      }
    }, 1_800_000);
  }
});
