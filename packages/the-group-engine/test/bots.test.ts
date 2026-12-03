declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
declare const performance: { now(): number };
import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, viewFor, type BotLevel, type GameState, type PlayerCount } from "../src";

/** Plays one mission to its end with bots; throws on an illegal bot action. */
function driveMission(start: GameState, levels: BotLevel[], rng: () => number, opts?: { budgetMs?: number }, stats?: { comms: number; signals: number; decisions: number; maxMs: number; totalMs: number }): GameState {
  let state = start;
  for (let step = 0; state.phase !== "missionEnd"; step++) {
    if (step > 3000) throw new Error("mission did not terminate");
    let seat = state.turn;
    if (state.phase === "signal" && state.signal!.step === "pass") seat = state.signal!.picks.findIndex((p) => p === null);
    const t0 = performance.now();
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, opts);
    const dt = performance.now() - t0;
    if (!isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)} in phase ${state.phase}`);
    if (stats) {
      stats.decisions++;
      if (action.type === "communicate") stats.comms++;
      if (action.type === "callSignal") stats.signals++;
      if (state.phase === "play" && levels[seat] === "hard") {
        stats.maxMs = Math.max(stats.maxMs, dt);
        stats.totalMs += dt;
      }
    }
    state = apply(state, seat, action).state;
  }
  return state;
}

function successRate(level: BotLevel, n: PlayerCount, mission: number, games: number, opts?: { budgetMs?: number }): number {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const s = newGame({ numPlayers: n, seed: 5000 + g * 13 + mission, mode: "campaign", mission }).state;
    const end = driveMission(s, Array(n).fill(level), mulberry32(g * 31 + 7), opts);
    if (end.result!.success) wins++;
  }
  return wins / games;
}

const LEVELS: BotLevel[] = ["easy", "normal", "hard"];

describe("bots", () => {
  it("finish missions at every level and player count without illegal actions", () => {
    for (const level of LEVELS) {
      for (const n of [3, 4, 5] as const) {
        for (const mission of [1, 8, 14, 20, 30]) {
          for (let seed = 1; seed <= 2; seed++) {
            const s = newGame({ numPlayers: n, seed: seed * 17 + mission, mode: "campaign", mission }).state;
            const end = driveMission(s, Array(n).fill(level), mulberry32(seed), { budgetMs: 5 });
            expect(end.phase).toBe("missionEnd");
          }
        }
      }
    }
  });

  it("mixed levels and free mode also complete", () => {
    const s = newGame({ numPlayers: 5, seed: 3, mode: "free", mission: 1, targetDifficulty: 14 }).state;
    expect(driveMission(s, ["easy", "normal", "hard", "normal", "easy"], mulberry32(2)).phase).toBe("missionEnd");
  });

  it("bots only communicate truthfully and at most once each", () => {
    const stats = { comms: 0, signals: 0, decisions: 0, maxMs: 0, totalMs: 0 };
    for (let seed = 1; seed <= 15; seed++) {
      const s = newGame({ numPlayers: 4, seed, mode: "campaign", mission: 4 }).state;
      const end = driveMission(s, Array(4).fill("normal"), mulberry32(seed), undefined, stats);
      expect(end.comms.length).toBeLessThanOrEqual(4);
    }
    expect(stats.comms).toBeGreaterThan(0);
  });

  it("a mission is won by normal bots more often than not on the first missions", () => {
    expect(successRate("normal", 4, 1, 20)).toBeGreaterThan(0.5);
  });

  it("success rates by level (campaign, 4 players)", () => {
    const full = process.env.BOT_STRENGTH === "1";
    const missions = [1, 5, 10, 15];
    const games = full ? { easy: 300, normal: 300, hard: 120 } : { easy: 20, normal: 20, hard: 8 };
    const lines: string[] = [];
    const rates: Record<string, number[]> = { easy: [], normal: [], hard: [] };
    for (const level of LEVELS) {
      for (const m of missions) rates[level].push(successRate(level, 4, m, games[level], { budgetMs: 5 }));
      lines.push(`${level.padEnd(7)} ${missions.map((m, i) => `m${m}: ${(rates[level][i] * 100).toFixed(0)}%`).join("  ")}  (${games[level]} games each)`);
    }
    console.log("\nbot success rates, 4 players, hard budget 5 ms\n" + lines.join("\n"));
    if (full) {
      const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      expect(avg(rates.normal)).toBeGreaterThan(avg(rates.easy));
      expect(avg(rates.hard)).toBeGreaterThanOrEqual(avg(rates.normal));
    }
  }, 900000);

  it("hard decisions stay fast with a 5 ms budget", () => {
    const stats = { comms: 0, signals: 0, decisions: 0, maxMs: 0, totalMs: 0 };
    let plays = 0;
    for (const n of [3, 4, 5] as const) {
      for (let seed = 1; seed <= 3; seed++) {
        const s = newGame({ numPlayers: n, seed: seed * 3, mode: "campaign", mission: 12 }).state;
        const end = driveMission(s, Array(n).fill("hard"), mulberry32(seed), { budgetMs: 5 }, stats);
        plays += end.tricks.length * n;
      }
    }
    console.log(`hard@5ms: mean ${(stats.totalMs / plays).toFixed(2)} ms/play, max ${stats.maxMs.toFixed(2)} ms (${plays} plays)`);
    expect(stats.maxMs).toBeLessThan(40);
  });
});
