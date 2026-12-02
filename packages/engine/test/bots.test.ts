import type { PlayerCount } from "../src/playerCounts";
declare const performance: { now(): number };
declare const console: { log(...a: unknown[]): void };
import { describe, expect, it } from "vitest";
import {
  applyAction, chooseBotAction, createGame, isLegal, mulberry32, startNextRound, totals, viewFor, legalActions,
  type BotLevel, type GameState,
} from "../src";

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], check = true, opts?: { budgetMs?: number }): number[] {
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
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng, opts);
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

  it("hard with a time budget stays fast, legal, and beats easy", () => {
    let worst = 0;
    let { state } = createGame({ numPlayers: 5, seed: 9 });
    const rng = mulberry32(4);
    while (state.phase !== "gameOver") {
      if (state.phase === "roundEnd") { state = startNextRound(state).state; continue; }
      const seat = state.phase === "flip" ? state.players.findIndex((p) => !p.flipDecided) : state.turn;
      const t0 = performance.now();
      const a = chooseBotAction(viewFor(state, seat), "hard", rng, { budgetMs: 5 });
      worst = Math.max(worst, performance.now() - t0);
      expect(isLegal(state, seat, a)).toBe(true);
      state = applyAction(state, seat, a).state;
    }
    expect(worst).toBeLessThan(25);
    // a zero budget still yields a legal move
    const g = createGame({ numPlayers: 3, seed: 3 }).state;
    const s2 = applyAction(applyAction(applyAction(g, 0, { type: "flipHand", flip: false }).state, 1, { type: "flipHand", flip: false }).state, 2, { type: "flipHand", flip: false }).state;
    expect(isLegal(s2, s2.turn, chooseBotAction(viewFor(s2, s2.turn), "hard", mulberry32(1), { budgetMs: 0 }))).toBe(true);
    const games = (globalThis as any).process?.env?.BOT_STRENGTH ? 150 : 12;
    let hw = 0, ew = 0;
    for (let k = 0; k < games; k++) {
      const n = (3 + (k % 3)) as PlayerCount;
      const levels: BotLevel[] = Array.from({ length: n }, (_, i) => ((i + k) % 2 === 0 ? "hard" : "easy"));
      const t = playGame(n, 2000 + k, levels, false, { budgetMs: 5 });
      const avg = (lv: BotLevel) => { const x = t.filter((_, i) => levels[i] === lv); return x.reduce((a, b) => a + b, 0) / x.length; };
      if (avg("hard") > avg("easy")) hw++; else if (avg("easy") > avg("hard")) ew++;
    }
    console.log(`hard(5ms) vs easy: ${hw}-${ew} of ${games}`);
    expect(hw).toBeGreaterThan(ew);
    if ((globalThis as any).process?.env?.BOT_STRENGTH) {
      let a = 0, b = 0;
      for (let k = 0; k < games; k++) {
        const n = (3 + (k % 3)) as PlayerCount;
        const levels: BotLevel[] = Array.from({ length: n }, (_, i) => ((i + k) % 2 === 0 ? "hard" : "normal"));
        const t = playGame(n, 3000 + k, levels, false, { budgetMs: 5 });
        const avg = (lv: BotLevel) => { const x = t.filter((_, i) => levels[i] === lv); return x.reduce((p, q) => p + q, 0) / x.length; };
        if (avg("hard") > avg("normal")) a++; else if (avg("normal") > avg("hard")) b++;
      }
      console.log(`hard(5ms) vs normal: ${a}-${b} of ${games}`);
    }
  }, 300000);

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
