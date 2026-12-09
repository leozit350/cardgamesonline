import { describe, expect, it } from "vitest";
import { apply, botDelayMs, chooseBotAction, isLegal, mulberry32, newGame, viewFor, type BotLevel, type GameState } from "../src/index";
declare const performance: { now(): number };
declare const process: { env: Record<string, string | undefined> };

function play(seed: number, levels: [BotLevel, BotLevel], timing?: number[]): GameState {
  let s = newGame({ numPlayers: 2, seed }).state;
  const rng = mulberry32(seed + 1);
  for (let i = 0; i < 5000 && s.phase !== "gameOver"; i++) {
    const seat = s.turn;
    const v = viewFor(s, seat);
    const t0 = performance.now();
    const a = chooseBotAction(v, levels[seat], rng);
    timing?.push(performance.now() - t0);
    expect(isLegal(s, seat, a)).toBe(true);
    s = apply(s, seat, a).state;
  }
  return s;
}

describe("bots", () => {
  it("every level finishes games with a winner", () => {
    for (const lv of ["easy", "normal", "hard"] as BotLevel[]) {
      for (let g = 0; g < 4; g++) {
        const s = play(500 + g, [lv, lv]);
        expect(s.phase).toBe("gameOver");
        expect(s.turnNo).toBeLessThan(150);
      }
    }
  });

  it.skipIf(!!process.env.CI)("decides in well under the server's CPU budget", () => {
    const t: number[] = [];
    for (let g = 0; g < 6; g++) play(900 + g, ["hard", "normal"], t);
    t.sort((a, b) => a - b);
    expect(t[Math.floor(t.length * 0.99)]).toBeLessThan(3);
  });

  it("stronger levels win more often (paired seats)", () => {
    const score = (a: BotLevel, b: BotLevel, n: number) => {
      let w = 0;
      for (let g = 0; g < n; g++) {
        const flip = g % 2 === 1;
        const s = play(2000 + g, flip ? [b, a] : [a, b]);
        if (s.winner === (flip ? 1 : 0)) w++;
      }
      return w / n;
    };
    expect(score("hard", "easy", 40)).toBeGreaterThan(0.55);
    expect(score("normal", "easy", 40)).toBeGreaterThan(0.5);
  });

  it("only needs a view (spectator views are refused)", () => {
    const s = newGame({ numPlayers: 2, seed: 3 }).state;
    expect(() => chooseBotAction(viewFor(s, null), "normal")).toThrow();
  });
});

describe("bot delay", () => {
  it("waits for animations, with a floor", () => {
    expect(botDelayMs(null, true, () => 0)).toBe(800);
    expect(botDelayMs([{ type: "combat", seat: 0, pirate: 30, myBase: 2, myRoll: 3, pirateRoll: 2, win: true }], true, () => 0)).toBeGreaterThan(1300);
    expect(botDelayMs([{ type: "endTurn", seat: 0 }], false, () => 0)).toBe(600);
  });
});
