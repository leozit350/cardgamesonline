import { describe, expect, it } from "vitest";
import {
  applyAction, chooseBotAction, createGame, isLegal, legalActions, mulberry32, startNextRound, totals, viewFor,
  type BotLevel, type GameState,
} from "../src";
import { PLAYER_COUNT_RULES } from "../src/playerCounts";
import { setupPlay, tops } from "./helpers";

const fresh = (seed = 1): GameState => createGame({ numPlayers: 2, seed }).state;
const play2 = (hands: ReturnType<typeof tops>[], turn = 0): GameState => setupPlay(fresh(), hands, turn);

describe("2 players: setup", () => {
  it("is configured for 2 rounds, 11 cards, no Scout & Show, 3 chips", () => {
    expect(PLAYER_COUNT_RULES[2].rounds).toBe(2);
    const s = fresh();
    expect(s.totalRounds).toBe(2);
    expect(s.players.map((p) => p.hand.length)).toEqual([11, 11]);
    for (const p of s.players) {
      expect(p.scoutChips).toBe(3);
      expect(p.scoutShowUses).toBe(0);
      expect(p.scoutShowAvailable).toBe(false);
    }
    expect(viewFor(s, 0).limitedScouts).toBe(true);
    expect(viewFor(createGame({ numPlayers: 4, seed: 1 }).state, 0).limitedScouts).toBe(false);
    const s4 = createGame({ numPlayers: 4, seed: 1 }).state;
    expect(s4.players.every((p) => p.scoutShowUses === 1 && p.scoutShowAvailable)).toBe(true);
  });

  it("round 2 deals exactly the 22 cards set aside in round 1; 9/10 never used", () => {
    for (let seed = 1; seed <= 10; seed++) {
      let s = fresh(seed);
      const r1 = s.players.flatMap((p) => p.hand.map((h) => h.card.id));
      s.phase = "roundEnd";
      s = startNextRound(s).state;
      const r2 = s.players.flatMap((p) => p.hand.map((h) => h.card.id));
      expect(s.players.map((p) => p.hand.length)).toEqual([11, 11]);
      expect(new Set([...r1, ...r2]).size).toBe(44);
      const cards = s.players.flatMap((p) => p.hand.map((h) => h.card));
      expect(cards.some((c) => c.a === 9 && c.b === 10)).toBe(false);
      expect(s.startSeat).toBe(1);
      expect(s.players.every((p) => p.scoutChips === 3)).toBe(true);
    }
  });

  it("Scout & Show is illegal and never enumerated", () => {
    let s = play2([tops(5, 6), tops(2, 3, 9)]);
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    expect(legalActions(s, 1).some((a) => a.type === "scoutShow")).toBe(false);
    expect(isLegal(s, 1, { type: "scoutShow", fromEnd: "left", flip: false, insertAt: 0, start: 0, end: 0 })).toBe(false);
  });
});

describe("2 players: scouting and round end", () => {
  it("scout spends a chip, gives no token, and the same player moves again", () => {
    let s = play2([tops(5, 6), tops(2, 3, 9)]);
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    s = applyAction(s, 1, { type: "scout", fromEnd: "left", flip: false, insertAt: 0 }).state;
    expect(s.players[1].scoutChips).toBe(2);
    expect(s.players[0].scoutTokens).toBe(0);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("play");
  });

  it("player with no chips and no Show ends the round; unspent chips score; owner is exempt", () => {
    let s = play2([tops(9, 8), tops(1, 3, 5, 7)]);
    s.players[1].scoutChips = 0;
    s.players[0].scoutChips = 2;
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    expect(s.phase).toBe("roundEnd");
    expect(s.roundEnder).toBe(0);
    expect(s.players.map((p) => p.roundScores[0])).toEqual([2, -4]);
  });

  it("scouting is not offered without chips, and a single-card scout leaves only shows", () => {
    let s = play2([tops(9, 8, 7), tops(1, 3)]);
    s.players[1].scoutChips = 1;
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    expect(legalActions(s, 1).some((a) => a.type === "scout")).toBe(true);
    s = applyAction(s, 1, { type: "scout", fromEnd: "left", flip: false, insertAt: 0 }).state;
    expect(s.phase).toBe("play");
    expect(legalActions(s, 1).every((a) => a.type === "show")).toBe(true);
    expect(isLegal(s, 1, { type: "scout", fromEnd: "left", flip: false, insertAt: 0 })).toBe(false);
  });

  it("round ends when a hand is emptied", () => {
    let s = play2([tops(5), tops(2, 3)]);
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    expect(s.phase).toBe("roundEnd");
    expect(s.players.map((p) => p.roundScores[0])).toEqual([3, 3 - 2]);
  });

  it("game ends after 2 rounds", () => {
    let s = play2([tops(5), tops(2, 3)]);
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    s = startNextRound(s).state;
    s = setupPlay(s, [tops(5), tops(2, 3)], 0);
    s = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state;
    expect(s.phase).toBe("gameOver");
    expect(totals(s)).toEqual([6, 2]);
  });
});

describe("2 players: bots", () => {
  it("play complete, legal, 2-round games with every level pairing", () => {
    const lv: BotLevel[] = ["easy", "normal", "hard"];
    for (let seed = 1; seed <= 30; seed++) {
      let { state } = createGame({ numPlayers: 2, seed });
      const levels = [lv[seed % 3], lv[Math.floor(seed / 3) % 3]];
      const rng = mulberry32(seed * 11 + 3);
      let rounds = 1;
      let steps = 0;
      while (state.phase !== "gameOver") {
        if (++steps > 5000) throw new Error("did not terminate");
        if (state.phase === "roundEnd") { state = startNextRound(state).state; rounds++; continue; }
        const seat = state.phase === "flip" ? state.players.findIndex((p) => !p.flipDecided) : state.turn;
        const a = chooseBotAction(viewFor(state, seat), levels[seat], rng);
        if (!isLegal(state, seat, a)) throw new Error(`illegal ${JSON.stringify(a)} seed ${seed}`);
        state = applyAction(state, seat, a).state;
        for (const p of state.players) expect(p.scoutChips).toBeGreaterThanOrEqual(0);
      }
      expect(rounds).toBe(2);
      expect(totals(state)).toHaveLength(2);
    }
  }, 180000);
});
