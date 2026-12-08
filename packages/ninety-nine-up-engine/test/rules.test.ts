import { describe, expect, it } from "vitest";
declare const process: { env: Record<string, string | undefined> };
import {
  DECK_SIZE, MINUS_TEN, NINETY_NINE, PLAY_TWO, REVERSE, START_TOKENS, apply, botDelayMs, chooseBotAction, fullDeck, legalActions, newGame, nextRound, viewFor,
  type BotLevel, type GameState, type Mode, type PlayerCount,
} from "../src";

function mk(o: { hands: number[][]; total?: number; turn?: number; mode?: Mode; tokens?: number[]; deck?: number[]; dir?: 1 | -1 }): GameState {
  const n = o.hands.length as PlayerCount;
  const s = newGame({ numPlayers: n, seed: 7, mode: o.mode ?? "tokens" }).state;
  s.hands = o.hands.map((h) => h.slice().sort((a, b) => a - b));
  s.total = o.total ?? 0;
  s.turn = o.turn ?? 0;
  s.dir = o.dir ?? 1;
  s.pending = 1;
  s.forced = false;
  s.phase = "play";
  if (o.tokens) s.tokens = o.tokens.slice();
  s.deck = o.deck ?? Array(40).fill(1);
  s.discard = [5];
  return s;
}
const play = (s: GameState, seat: number, card: number) => apply(s, seat, { type: "play", card });

describe("deck and deal", () => {
  it("has 112 cards with the right mix", () => {
    const d = fullDeck();
    expect(d.length).toBe(112);
    expect(DECK_SIZE).toBe(112);
    expect(d.filter((c) => c === 0).length).toBe(8);
    expect(d.filter((c) => c === 7).length).toBe(6);
    expect(d.filter((c) => c === 10).length).toBe(10);
    for (const c of [MINUS_TEN, REVERSE, PLAY_TWO, NINETY_NINE]) expect(d.filter((x) => x === c).length).toBe(10);
  });
  it("deals 4 each, starts left of the dealer at total 0", () => {
    for (const n of [2, 5, 8] as PlayerCount[]) {
      const s = newGame({ numPlayers: n, seed: 3, mode: "tokens" }).state;
      expect(s.hands.every((h) => h.length === 4) || s.phase !== "play" || s.round > 1).toBe(true);
      expect(s.total).toBe(0);
      expect(s.tokens).toEqual(Array(n).fill(START_TOKENS));
      expect(s.deck.length + s.hands.flat().length + s.discard.length).toBe(112);
    }
  });
});

describe("cards", () => {
  it("numbers add and refill to 4", () => {
    const r = play(mk({ hands: [[3, 5, 7, 9], [1, 1, 1, 1], [1, 1, 1, 1]], total: 10 }), 0, 9);
    expect(r.state.total).toBe(19);
    expect(r.state.hands[0].length).toBe(4);
    expect(r.state.turn).toBe(1);
  });
  it("−10 may go below zero", () => {
    const r = play(mk({ hands: [[MINUS_TEN, 1, 1, 1], [1, 1, 1, 1]], total: 4 }), 0, MINUS_TEN);
    expect(r.state.total).toBe(-6);
  });
  it("cannot exceed 99 and 99 cards are never playable", () => {
    const s = mk({ hands: [[NINETY_NINE, 9, 2, 2], [1, 1, 1, 1]], total: 95 });
    expect(() => play(s, 0, 9)).toThrow();
    expect(() => play(s, 0, NINETY_NINE)).toThrow();
    expect(legalActions(s, 0)).toEqual([{ type: "play", card: 2 }]);
  });
  it("Reverse flips direction with 3+ players and is a zero with 2", () => {
    const r3 = play(mk({ hands: [[REVERSE, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]], total: 50 }), 0, REVERSE);
    expect(r3.state.dir).toBe(-1);
    expect(r3.state.turn).toBe(2);
    expect(r3.state.total).toBe(50);
    const r2 = play(mk({ hands: [[REVERSE, 1, 1, 1], [1, 1, 1, 1]], total: 50 }), 0, REVERSE);
    expect(r2.state.dir).toBe(1);
    expect(r2.state.turn).toBe(1);
  });
  it("Play Two makes the next player play two cards", () => {
    let s = play(mk({ hands: [[PLAY_TWO, 1, 1, 1], [2, 3, 4, 4], [1, 1, 1, 1]], total: 20 }), 0, PLAY_TWO).state;
    expect(s.turn).toBe(1);
    expect(s.pending).toBe(2);
    s = play(s, 1, 2).state;
    expect(s.turn).toBe(1);
    expect(s.pending).toBe(1);
    s = play(s, 1, 3).state;
    expect(s.turn).toBe(2);
    expect(s.total).toBe(25);
  });
  it("Play Two passes the obligation on (no stacking beyond two)", () => {
    let s = play(mk({ hands: [[PLAY_TWO, 1, 1, 1], [PLAY_TWO, 3, 4, 4], [1, 1, 1, 1]] }), 0, PLAY_TWO).state;
    s = play(s, 1, PLAY_TWO).state;
    expect(s.turn).toBe(2);
    expect(s.pending).toBe(2);
  });
  it("Reverse under a Play Two obligation passes it back", () => {
    let s = play(mk({ hands: [[PLAY_TWO, 1, 1, 1], [REVERSE, 3, 4, 4], [1, 1, 1, 1]] }), 0, PLAY_TWO).state;
    s = play(s, 1, 3).state; // first card
    s = play(s, 1, REVERSE).state; // second card
    expect(s.dir).toBe(-1);
    expect(s.turn).toBe(0);
    expect(s.pending).toBe(2);
  });
  it("reshuffles the discard pile (except the top) when the deck runs out", () => {
    const s = mk({ hands: [[3, 1, 1, 1], [1, 1, 1, 1]], deck: [] });
    s.discard = [2, 2, 2, 6];
    const r = play(s, 0, 3);
    expect(r.events.some((e) => e.type === "reshuffle")).toBe(true);
    expect(r.state.discard).toEqual([3]);
    expect(r.state.hands[0].length).toBe(4);
  });
});

describe("busting", () => {
  it("tokens mode: a stuck player loses a token and the round ends", () => {
    const s = mk({ hands: [[5, 1, 1, 1], [9, 9, NINETY_NINE, 8], [1, 1, 1, 1]], total: 90 });
    const r = play(s, 0, 5);
    expect(r.state.phase).toBe("roundEnd");
    expect(r.state.tokens[1]).toBe(START_TOKENS - 1);
    expect(r.state.nextFirst).toBe(1);
    const n = nextRound(r.state).state;
    expect(n.total).toBe(0);
    expect(n.round).toBe(r.state.round + 1);
    expect(n.hands.every((h) => h.length === 4) || n.phase !== "play").toBe(true);
  });
  it("tokens mode: bust at 0 tokens eliminates; last player wins", () => {
    const s = mk({ hands: [[5, 1, 1, 1], [NINETY_NINE, NINETY_NINE, NINETY_NINE, NINETY_NINE]], total: 90, tokens: [1, 0] });
    const r = play(s, 0, 5);
    expect(r.state.alive[1]).toBe(false);
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.winner).toBe(0);
  });
  it("sudden death: bust eliminates and play continues at the same total", () => {
    const s = mk({ hands: [[5, 1, 1, 1], [9, 9, 9, 9], [1, 1, 1, 1]], total: 90, mode: "sudden" });
    const r = play(s, 0, 5);
    expect(r.state.alive[1]).toBe(false);
    expect(r.state.phase).toBe("play");
    expect(r.state.turn).toBe(2);
    expect(r.state.total).toBe(95);
    expect(r.state.hands[1]).toEqual([]);
  });
  it("sudden death: four 99s may be swapped (not in tokens mode)", () => {
    const h = [NINETY_NINE, NINETY_NINE, NINETY_NINE, NINETY_NINE];
    const s = mk({ hands: [h, [1, 1, 1, 1], [1, 1, 1, 1]], mode: "sudden" });
    expect(legalActions(s, 0)).toEqual([{ type: "swap" }]);
    const r = apply(s, 0, { type: "swap" });
    expect(r.state.hands[0]).toEqual([1, 1, 1, 1]);
    expect(r.state.turn).toBe(0);
    const t = mk({ hands: [[1, 1, 1, 1], [2, 2, 2, 2], [1, 1, 1, 1]], mode: "tokens" });
    expect(() => apply(t, 0, { type: "swap" })).toThrow();
  });
});

describe("views and bots", () => {
  it("never shows other hands", () => {
    const s = newGame({ numPlayers: 4, seed: 9, mode: "tokens" }).state;
    const v = viewFor(s, 1);
    expect(v.hand).toEqual(s.hands[1]);
    expect(JSON.stringify(v)).not.toContain("\"hands\"");
    expect(JSON.stringify(v)).not.toContain("\"deck\"");
  });
  it("full games finish with every level, every mode and size", () => {
    for (const mode of ["tokens", "sudden"] as Mode[]) {
      for (const n of [2, 3, 5, 8] as PlayerCount[]) {
        for (let seed = 1; seed <= 6; seed++) {
          let s = newGame({ numPlayers: n, seed, mode }).state;
          const levels: BotLevel[] = ["easy", "normal", "hard"];
          let guard = 0;
          while (s.phase !== "gameOver" && guard++ < 20000) {
            if (s.phase === "roundEnd") { s = nextRound(s).state; continue; }
            const a = chooseBotAction(viewFor(s, s.turn), levels[s.turn % 3]);
            s = apply(s, s.turn, a).state;
            expect(s.deck.length + s.hands.flat().length + s.discard.length).toBe(112);
          }
          expect(s.phase).toBe("gameOver");
          expect(s.alive.filter(Boolean).length).toBe(1);
        }
      }
    }
  });
  it("hard beats easy more often than not", () => {
    let wins = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      let s = newGame({ numPlayers: 2, seed, mode: "tokens" }).state;
      while (s.phase !== "gameOver") {
        if (s.phase === "roundEnd") { s = nextRound(s).state; continue; }
        const lvl: BotLevel = (s.turn + seed) % 2 === 0 ? "hard" : "easy";
        s = apply(s, s.turn, chooseBotAction(viewFor(s, s.turn), lvl)).state;
      }
      if ((s.winner! + seed) % 2 === 0) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.5);
  });
  it("bots are fast", () => {
    if (process.env.CI) return;
    const s = newGame({ numPlayers: 8, seed: 4, mode: "tokens" }).state;
    s.total = 86;
    s.hands[s.turn] = [1, 2, 3, PLAY_TWO];
    const v = viewFor(s, s.turn);
    const t0 = Date.now();
    for (let i = 0; i < 300; i++) chooseBotAction(v, "hard");
    expect((Date.now() - t0) / 300).toBeLessThan(2); // ms per decision
  });
  it("bot delay waits for the deal", () => {
    expect(botDelayMs([{ type: "start", round: 1, dealer: 0, first: 1 }], false, () => 0)).toBeGreaterThan(1400);
  });
});
