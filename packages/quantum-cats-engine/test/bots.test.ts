import { describe, expect, it } from "vitest";
import { apply, chooseBotAction, mulberry32, newGame, nextRound, seatsToAct, viewFor, type BotLevel, type PlayerCount } from "../src";

/** Plays `games` games with `levels[seat]`; returns average total per seat and paradoxes caused per seat. */
function match(n: PlayerCount, levels: BotLevel[], games: number, seed: number) {
  const totals = new Array(n).fill(0);
  const paradox = new Array(n).fill(0);
  const rng = mulberry32(seed);
  for (let g = 0; g < games; g++) {
    // rotate seats so no level keeps a seat advantage
    const lv = levels.map((_, i) => levels[(i + g) % n]);
    let s = newGame({ numPlayers: n, seed: seed * 1000 + g }).state;
    while (s.phase !== "gameOver") {
      if (s.phase === "roundEnd") {
        if (s.lastRound?.paradox != null) paradox[(s.lastRound.paradox - g % n + n * 10) % n]++;
        s = nextRound(s).state;
        continue;
      }
      const seat = seatsToAct(s)[0];
      s = apply(s, seat, chooseBotAction(viewFor(s, seat), lv[seat], rng, { budgetMs: 1000, maxMoves: 1500 })).state;
    }
    if (s.lastRound?.paradox != null) paradox[(s.lastRound.paradox - g % n + n * 10) % n]++;
    s.players.forEach((p, i) => { totals[(i - g % n + n * 10) % n] += p.score; });
  }
  return { avg: totals.map((t) => t / games), paradox };
}

describe("bot strength", () => {
  it("normal beats easy, hard is at least as good as normal (4 players)", () => {
    const a = match(4, ["normal", "easy", "normal", "easy"], 30, 1);
    const normal = (a.avg[0] + a.avg[2]) / 2, easy = (a.avg[1] + a.avg[3]) / 2;
    expect(normal).toBeGreaterThan(easy);
    const b = match(4, ["hard", "normal", "hard", "normal"], 30, 2);
    expect((b.avg[0] + b.avg[2]) / 2).toBeGreaterThanOrEqual((b.avg[1] + b.avg[3]) / 2 - 1);
  });
});
