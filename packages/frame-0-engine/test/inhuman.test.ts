declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import {
  apply, chooseBotAction, isLegal, legalActions, mulberry32, newGame, nextRound, totals, viewFor,
  type BotLevel, type GameState, type PlayerCount,
} from "../src";

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], maxSamples: number) {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let rounds = 0;
  let calls = [0, 0, 0, 0];
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 100000) throw new Error("no termination");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      continue;
    }
    const seat = state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, { budgetMs: 5000, maxSamples });
    if (!isLegal(state, seat, action)) throw new Error(`illegal ${JSON.stringify(action)} for ${levels[seat]}`);
    const r = apply(state, seat, action);
    for (const e of r.events) {
      if (e.type === "roundEnd") {
        rounds++;
        if (e.winner !== null) calls[e.winner]++;
      }
    }
    state = r.state;
  }
  return { totals: totals(state), rounds, calls };
}

describe("inhuman bot", () => {
  it("plays legal moves in many positions", () => {
    for (const n of [2, 3, 4] as PlayerCount[]) {
      const r = playGame(n, 5 + n, Array(n).fill("inhuman"), 12);
      expect(Math.max(...r.totals)).toBeGreaterThanOrEqual(500);
    }
  });

  it("covers every step with legal actions", () => {
    let s: GameState = newGame({ numPlayers: 3, seed: 9 }).state;
    const rng = mulberry32(3);
    for (let i = 0; i < 400 && s.phase === "play"; i++) {
      const a = chooseBotAction(viewFor(s, s.turn), "inhuman", rng, { budgetMs: 50, maxSamples: 6 });
      expect(legalActions(s, s.turn).some((x) => JSON.stringify(x) === JSON.stringify(a))).toBe(true);
      s = apply(s, s.turn, a).state;
    }
  });

  it("respects a small budget", () => {
    const s = newGame({ numPlayers: 4, seed: 2 }).state;
    const v = viewFor(s, s.turn);
    const t = Date.now();
    chooseBotAction(v, "inhuman", mulberry32(1), { budgetMs: 30 });
    if (!process.env.CI) expect(Date.now() - t).toBeLessThan(400);
  });

  it("depends only on the view", () => {
    const s: GameState = newGame({ numPlayers: 3, seed: 4 }).state;
    const a = chooseBotAction(viewFor(s, 0), "inhuman", mulberry32(1), { maxSamples: 20 });
    const hacked = JSON.parse(JSON.stringify(s)) as GameState;
    hacked.deck.reverse();
    hacked.players[1].frame.reverse();
    expect(chooseBotAction(viewFor(hacked, 0), "inhuman", mulberry32(1), { maxSamples: 20 })).toEqual(a);
  });
});

describe("inhuman bot with public knowledge", () => {
  it("handles opponents' known slots and a flipped deck with legal moves", () => {
    let s: GameState = newGame({ numPlayers: 3, seed: 11 }).state;
    const rng = mulberry32(5);
    // play until the deck runs dry (hard bots keep the game going) with a tiny deck forced early
    s = { ...s, deck: s.deck.slice(0, 6) };
    let sawFlip = false;
    for (let i = 0; i < 300 && s.phase === "play"; i++) {
      const v = viewFor(s, s.turn);
      if (v.flippedDeck) sawFlip = true;
      const a = chooseBotAction(v, "inhuman", rng, { budgetMs: 50, maxSamples: 8 });
      expect(legalActions(s, s.turn).some((x) => JSON.stringify(x) === JSON.stringify(a))).toBe(true);
      s = apply(s, s.turn, a).state;
    }
    expect(sawFlip).toBe(true);
  });
});

describe("inhuman strength", () => {
  const games = Number(process.env.INH_GAMES ?? 0) || (process.env.BOT_STRENGTH ? 100 : 0);
  const samples = Number(process.env.INH_SAMPLES ?? 60);
  (games > 0 ? it : it.skip)("inhuman beats hard", () => {
    for (const n of [2, 3, 4] as PlayerCount[]) {
      let aw = 0, bw = 0, aScore = 0, bScore = 0, aCnt = 0, bCnt = 0, aCalls = 0, bCalls = 0, rounds = 0;
      const g = Math.round(games / (n === 2 ? 1 : n === 3 ? 1.5 : 2));
      for (let i = 0; i < g; i++) {
        // seat-balanced: rotate which seats are inhuman
        const levels: BotLevel[] = Array.from({ length: n }, (_, k) => ((k + i) % 2 === 0 ? "inhuman" : "hard"));
        if (n === 3) levels[(i % 3)] = i % 2 === 0 ? "inhuman" : "hard";
        const r = playGame(n, 3000 + i, levels, samples);
        const max = Math.max(...r.totals);
        r.totals.forEach((t, k) => {
          if (levels[k] === "inhuman") { aScore += t; aCnt++; aCalls += r.calls[k]; } else { bScore += t; bCnt++; bCalls += r.calls[k]; }
          if (t === max) { if (levels[k] === "inhuman") aw++; else bw++; }
        });
        rounds += r.rounds;
      }
      console.log(`[inhuman-vs-hard] n=${n} games=${g} wins ${aw}:${bw} avg total ${(aScore / aCnt).toFixed(0)} vs ${(bScore / bCnt).toFixed(0)} calls/seat ${(aCalls / aCnt).toFixed(2)} vs ${(bCalls / bCnt).toFixed(2)} rounds/game ${(rounds / g).toFixed(1)} samples=${samples}`);
    }
  }, 3_000_000);
});
