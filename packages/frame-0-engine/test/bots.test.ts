declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import {
  apply, chooseBotAction, isLegal, mulberry32, newGame, nextRound, totals, viewFor,
  type BotLevel, type GameEvent, type GameState, type PlayerCount,
} from "../src";

interface Result {
  totals: number[];
  rounds: number;
  turns: number; // total turns in all rounds
  frame0s: number;
}

function playGame(n: PlayerCount, seed: number, levels: BotLevel[], check = true): Result {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let rounds = 1;
  let turns = 0;
  let frame0s = 0;
  let steps = 0;
  const track = (events: GameEvent[]) => {
    for (const e of events) if (e.type === "roundEnd" && e.winner !== null) frame0s++;
  };
  while (state.phase !== "gameOver") {
    if (++steps > 100000) throw new Error("game did not terminate");
    if (state.phase === "roundEnd") {
      state = nextRound(state).state;
      rounds++;
      continue;
    }
    const seat = state.turn;
    const action = chooseBotAction(viewFor(state, seat), levels[seat], rng);
    if (check && !isLegal(state, seat, action)) throw new Error(`illegal bot action ${JSON.stringify(action)}`);
    const r = apply(state, seat, action);
    if (action.type !== "draw") turns++;
    track(r.events);
    state = r.state;
  }
  return { totals: totals(state), rounds, turns, frame0s };
}

describe("bots play complete games", () => {
  for (const n of [2, 3, 4] as PlayerCount[]) {
    for (const level of ["easy", "normal", "hard"] as BotLevel[]) {
      it(`${n} players, ${level}`, () => {
        const r = playGame(n, 11 + n, Array(n).fill(level));
        expect(Math.max(...r.totals)).toBeGreaterThanOrEqual(500);
        expect(r.rounds).toBeGreaterThan(1);
      });
    }
  }
  it("bot never leaks: decisions depend only on the view", () => {
    const s: GameState = newGame({ numPlayers: 3, seed: 4 }).state;
    const a = chooseBotAction(viewFor(s, 0), "hard", mulberry32(1));
    const hacked = JSON.parse(JSON.stringify(s)) as GameState;
    hacked.deck.reverse();
    hacked.players[1].frame.reverse();
    expect(chooseBotAction(viewFor(hacked, 0), "hard", mulberry32(1))).toEqual(a);
  });
  it("is fast", () => {
    const s = newGame({ numPlayers: 4, seed: 2 }).state;
    const v = viewFor(s, 0);
    const t = Date.now();
    for (let i = 0; i < 2000; i++) chooseBotAction(v, "hard", mulberry32(i));
    if (!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI) expect((Date.now() - t) / 2000).toBeLessThan(1); // timing is only asserted locally; shared CI runners are too noisy
  });
});

describe("bot strength", () => {
  const big = process.env.BOT_STRENGTH === "1";
  const games = big ? 200 : 24;

  /** Win rate of `a` against `b` in 4-player games with seats rotated: a, b, a, b assigned alternately. */
  function duel(a: BotLevel, b: BotLevel, n: PlayerCount = 4) {
    let aw = 0;
    let bw = 0;
    let turns = 0;
    let rounds = 0;
    for (let g = 0; g < games; g++) {
      const levels = Array.from({ length: n }, (_, i) => ((i + g) % 2 === 0 ? a : b));
      const r = playGame(n, 1000 + g, levels, false);
      const max = Math.max(...r.totals);
      const winners = r.totals.flatMap((t, i) => (t === max ? [i] : []));
      for (const w of winners) if (levels[w] === a) aw += 1 / winners.length;
      else bw += 1 / winners.length;
      turns += r.turns;
      rounds += r.rounds;
    }
    return { aw, bw, turnsPerRound: turns / rounds };
  }

  it("hard beats normal beats easy", () => {
    const hn = duel("hard", "normal");
    const ne = duel("normal", "easy");
    const he = duel("hard", "easy");
    console.log(`[strength] games=${games} hard-v-normal ${hn.aw.toFixed(1)}:${hn.bw.toFixed(1)} normal-v-easy ${ne.aw.toFixed(1)}:${ne.bw.toFixed(1)} hard-v-easy ${he.aw.toFixed(1)}:${he.bw.toFixed(1)} avg turns/round (all players) ${hn.turnsPerRound.toFixed(1)} / ${ne.turnsPerRound.toFixed(1)} / ${he.turnsPerRound.toFixed(1)}`);
    expect(hn.aw).toBeGreaterThan(hn.bw);
    expect(ne.aw).toBeGreaterThan(ne.bw);
    expect(he.aw).toBeGreaterThan(he.bw);
  }, 300000);
});
