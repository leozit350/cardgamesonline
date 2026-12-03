import { describe, expect, it } from "vitest";
import {
  BONUS_VALUES, GOODS, GOOD_COUNTS, TOKEN_VALUES, apply, enumerateActions, isLegal, legalActions, newGame, nextRound, viewFor, RuleError,
  type Action, type CardType, type GameState, type Good,
} from "../src";
import { FILLER, fresh, setup } from "./helpers";

function count(cards: readonly CardType[], c: CardType): number {
  return cards.filter((x) => x === c).length;
}

/** State where one more sale of 2 silver ends the round by stacks (gems and gold stacks empty, silver has 2 left). */
function nearEnd(): GameState {
  const s = setup({ hand: ["silver", "silver", "silk"], market: ["leather", "spice", "spice", "silk", "gems"], deck: FILLER.slice() });
  s.tokenStacks.gems = [];
  s.tokenStacks.gold = [];
  s.tokenStacks.silver = [5, 5];
  return s;
}

describe("setup", () => {
  it("has the right card counts and token stacks", () => {
    const s = fresh(3);
    const all: CardType[] = [...s.deck, ...s.market];
    for (const p of s.players) all.push(...p.hand);
    for (const p of s.players) for (let i = 0; i < p.camels; i++) all.push("camel");
    expect(all.length).toBe(55); // 44 goods + 11 camels
    for (const g of GOODS) expect(count(all, g)).toBe(GOOD_COUNTS[g]);
    expect(count(all, "camel")).toBe(11);
    expect(s.market.length).toBe(5);
    expect(s.market.filter((c) => c === "camel").length).toBeGreaterThanOrEqual(3);
    for (const p of s.players) expect(p.hand.length + p.camels).toBe(5);
    for (const g of GOODS) expect(s.tokenStacks[g]).toEqual([...TOKEN_VALUES[g]]);
    for (const t of [3, 4, 5] as const) expect([...s.bonusStacks[t]].sort()).toEqual([...BONUS_VALUES[t]].sort());
    expect(s.deck.length).toBe(55 - 3 - 10 - 2);
  });

  it("keeps hands sorted and is deterministic per seed", () => {
    const order = (h: Good[]) => h.map((g) => GOODS.indexOf(g));
    for (const seed of [1, 2, 3, 4]) {
      const s = fresh(seed);
      for (const p of s.players) expect(order(p.hand)).toEqual(order(p.hand).slice().sort((a, b) => a - b));
    }
    expect(fresh(7)).toEqual(fresh(7));
    expect(fresh(7)).not.toEqual(fresh(8));
  });

  it("rejects unsupported player counts", () => {
    expect(() => newGame({ numPlayers: 3 as 2, seed: 1 })).toThrow(RuleError);
  });
});

describe("take one good", () => {
  it("moves the card to the hand and refills the slot in place", () => {
    const s = setup({ hand: ["gems", "silk"], market: ["gold", "camel", "silk", "camel", "leather"], deck: [...FILLER, "spice"] });
    const r = apply(s, 0, { type: "takeGood", index: 0 });
    expect(r.state.players[0].hand).toEqual(["gems", "gold", "silk"]);
    expect(r.state.market).toEqual(["spice", "camel", "silk", "camel", "leather"]);
    expect(r.events.map((e) => e.type)).toEqual(["takeGood", "refill"]);
    expect(r.state.turn).toBe(1);
  });
  it("is illegal for camels and with a full hand", () => {
    const s = setup({ hand: ["gems", "gems", "gold", "gold", "silk", "silk", "spice"], market: ["camel", "silk", "silk", "silk", "silk"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "takeGood", index: 0 })).toBe(false);
    expect(isLegal(s, 0, { type: "takeGood", index: 1 })).toBe(false); // hand has 7
    const ok = setup({ hand: ["gems"], market: ["camel", "silk", "silk", "silk", "silk"], deck: FILLER.slice() });
    expect(isLegal(ok, 0, { type: "takeGood", index: 0 })).toBe(false);
    expect(isLegal(ok, 0, { type: "takeGood", index: 1 })).toBe(true);
  });
  it("camels do not count toward the hand limit", () => {
    const s = setup({ hand: ["gems", "gems", "gold", "gold", "silk", "silk"], camels: 5, market: ["camel", "silk", "silk", "silk", "silk"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "takeGood", index: 1 })).toBe(true);
  });
  it("enforces turn order and phase", () => {
    const s = setup();
    expect(() => apply(s, 1, { type: "takeCamels" })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "takeGood", index: 9 })).toThrow(RuleError);
  });
});

describe("take camels", () => {
  it("takes every camel and refills", () => {
    const s = setup({ camels: 1, market: ["camel", "silk", "camel", "camel", "gems"], deck: [...FILLER, "silver", "gold", "spice"] });
    const r = apply(s, 0, { type: "takeCamels" });
    expect(r.state.players[0].camels).toBe(4);
    expect(r.state.market).toEqual(["spice", "silk", "gold", "silver", "gems"]);
    expect(count(r.state.market, "camel")).toBe(0);
  });
  it("is illegal without camels in the market", () => {
    const s = setup({ market: ["silk", "silk", "gems", "gold", "spice"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "takeCamels" })).toBe(false);
  });
  it("is allowed with a full hand", () => {
    const s = setup({ hand: ["gems", "gems", "gold", "gold", "silk", "silk", "spice"], market: ["camel", "silk", "silk", "silk", "silk"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "takeCamels" })).toBe(true);
  });
});

describe("exchange", () => {
  const base = () => setup({ hand: ["gems", "gold", "silk", "spice"], camels: 2, market: ["leather", "silver", "camel", "silk", "leather"], deck: FILLER.slice() });
  it("swaps hand cards and camels into the market", () => {
    const r = apply(base(), 0, { type: "exchange", take: [0, 1], giveHand: [0], giveCamels: 1 });
    expect(r.state.players[0].hand).toEqual(["gold", "silver", "silk", "spice", "leather"]);
    expect(r.state.players[0].camels).toBe(1);
    expect(r.state.market).toEqual(["gems", "camel", "camel", "silk", "leather"]);
    expect(r.state.deck.length).toBe(20); // no refill
    expect(r.events.map((e) => e.type)).toEqual(["exchange"]);
  });
  it("needs at least two cards, a balanced swap and enough camels", () => {
    const s = base();
    expect(isLegal(s, 0, { type: "exchange", take: [0], giveHand: [0], giveCamels: 0 })).toBe(false);
    expect(isLegal(s, 0, { type: "exchange", take: [0, 1], giveHand: [0], giveCamels: 0 })).toBe(false);
    expect(isLegal(s, 0, { type: "exchange", take: [0, 1], giveHand: [], giveCamels: 3 })).toBe(false);
    expect(isLegal(s, 0, { type: "exchange", take: [0, 1], giveHand: [], giveCamels: 2 })).toBe(true);
  });
  it("cannot take a camel", () => {
    expect(isLegal(base(), 0, { type: "exchange", take: [0, 2], giveHand: [0, 1], giveCamels: 0 })).toBe(false);
  });
  it("cannot give back a type being taken", () => {
    const s = base();
    expect(isLegal(s, 0, { type: "exchange", take: [1, 3], giveHand: [0, 2], giveCamels: 0 })).toBe(false); // takes silk, gives silk
    expect(isLegal(s, 0, { type: "exchange", take: [1, 3], giveHand: [0, 3], giveCamels: 0 })).toBe(true);
  });
  it("cannot exceed the hand limit", () => {
    const s = setup({ hand: ["gems", "gold", "silk", "spice", "silver", "silver", "gems"], camels: 3, market: ["leather", "leather", "camel", "camel", "camel"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "exchange", take: [0, 1], giveHand: [], giveCamels: 2 })).toBe(false);
    expect(isLegal(s, 0, { type: "exchange", take: [0, 1], giveHand: [0, 1], giveCamels: 0 })).toBe(true);
  });
  it("legalActions enumerates only legal, distinct exchanges", () => {
    const s = base();
    const acts = legalActions(s, 0);
    expect(acts.length).toBeGreaterThan(5);
    for (const a of acts) expect(isLegal(s, 0, a)).toBe(true);
    const keys = acts.map((a) => JSON.stringify(a));
    expect(new Set(keys).size).toBe(keys.length);
    expect(acts.some((a) => a.type === "exchange")).toBe(true);
    expect(legalActions(s, 1)).toEqual([]);
  });
  it("enumeration stays small for a rich position", () => {
    const acts = enumerateActions(["gems", "gold", "silver", "silk", "spice"], ["gems", "gold", "silver", "silk", "spice", "leather", "leather"], 6);
    expect(acts.length).toBeLessThan(4000);
  });
});

describe("sell", () => {
  it("takes tokens from the top of the stack", () => {
    const s = setup({ hand: ["gems", "gems", "gems", "silk"], market: ["leather", "spice", "spice", "silk", "gold"], deck: FILLER.slice() });
    const r = apply(s, 0, { type: "sell", good: "gems", count: 3 });
    expect(r.state.players[0].goodsTokens.gems).toEqual([7, 7, 5]);
    expect(r.state.tokenStacks.gems).toEqual([5, 5]);
    expect(r.state.players[0].hand).toEqual(["silk"]);
    expect(r.state.discard).toEqual(["gems", "gems", "gems"]);
    expect(r.state.players[0].bonusTokens.length).toBe(1);
    expect(r.state.players[0].bonusTokens[0].tier).toBe(3);
  });
  it("requires two cards for gems, gold and silver but not other goods", () => {
    const s = setup({ hand: ["gems", "gold", "silver", "silk", "spice", "leather"], market: ["leather", "spice", "spice", "silk", "gold"], deck: FILLER.slice() });
    for (const g of ["gems", "gold", "silver"] as const) expect(isLegal(s, 0, { type: "sell", good: g, count: 1 })).toBe(false);
    for (const g of ["silk", "spice", "leather"] as const) expect(isLegal(s, 0, { type: "sell", good: g, count: 1 })).toBe(true);
  });
  it("sells one good type only and no more than held", () => {
    const s = setup({ hand: ["silk", "silk", "spice"], market: ["leather", "spice", "spice", "silk", "gold"], deck: FILLER.slice() });
    expect(isLegal(s, 0, { type: "sell", good: "silk", count: 3 })).toBe(false);
    expect(isLegal(s, 0, { type: "sell", good: "silver", count: 2 })).toBe(false);
    expect(isLegal(s, 0, { type: "sell", good: "silk", count: 0 })).toBe(false);
    expect(isLegal(s, 0, { type: "sell", good: "silk", count: 2 })).toBe(true);
  });
  it("awards bonus tokens for 3, 4 and 5+ cards, none for fewer", () => {
    for (const [n, tier] of [[2, null], [3, 3], [4, 4], [5, 5], [6, 5]] as const) {
      const s = setup({ hand: Array(n).fill("leather"), market: ["gems", "spice", "spice", "silk", "gold"], deck: FILLER.slice() });
      const r = apply(s, 0, { type: "sell", good: "leather", count: n });
      const b = r.state.players[0].bonusTokens;
      if (tier === null) expect(b).toEqual([]);
      else {
        expect(b.length).toBe(1);
        expect(b[0].tier).toBe(tier);
        expect(BONUS_VALUES[tier]).toContain(b[0].value);
      }
      const ev = r.events.find((e) => e.type === "sell");
      expect(ev && ev.type === "sell" ? ev.bonusTier : "x").toBe(tier);
    }
  });
  it("still sells when the stack runs short, and when bonus tokens are gone", () => {
    const s = setup({ hand: ["silk", "silk", "silk", "silk"], market: ["gems", "spice", "spice", "leather", "gold"], deck: FILLER.slice() });
    s.tokenStacks.silk = [5];
    s.bonusStacks[4] = [];
    const r = apply(s, 0, { type: "sell", good: "silk", count: 4 });
    expect(r.state.players[0].goodsTokens.silk).toEqual([5]);
    expect(r.state.players[0].bonusTokens).toEqual([]);
    expect(r.state.tokenStacks.silk).toEqual([]);
  });
});

describe("round end", () => {
  it("ends when the third stack empties after a sale", () => {
    const r = apply(nearEnd(), 0, { type: "sell", good: "silver", count: 2 });
    expect(r.state.phase).toBe("roundEnd");
    const e = r.events.find((x) => x.type === "roundEnd");
    expect(e && e.type === "roundEnd" ? e.reason : "").toBe("stacks");
  });
  it("does not end with only two empty stacks", () => {
    const s = nearEnd();
    s.tokenStacks.silver = [5, 5, 5];
    expect(apply(s, 0, { type: "sell", good: "silver", count: 2 }).state.phase).toBe("play");
  });
  it("ends immediately when the market cannot be refilled", () => {
    const s = setup({ hand: ["silk"], market: ["gems", "gold", "silver", "silk", "spice"], deck: [] });
    const r = apply(s, 0, { type: "takeGood", index: 0 });
    expect(r.state.phase).toBe("roundEnd");
    expect(r.state.market.length).toBe(4);
    const e = r.events.find((x) => x.type === "roundEnd");
    expect(e && e.type === "roundEnd" ? e.reason : "").toBe("deck");
    // taking the last deck card exactly fills the market: the round goes on
    const t = setup({ hand: ["silk"], market: ["gems", "gold", "silver", "silk", "spice"], deck: ["leather"] });
    expect(apply(t, 0, { type: "takeGood", index: 0 }).state.phase).toBe("play");
  });
  it("gives the camel token to the larger herd, nobody on a tie", () => {
    const a = nearEnd();
    a.players[0].camels = 4;
    a.players[1].camels = 2;
    const ra = apply(a, 0, { type: "sell", good: "silver", count: 2 });
    expect(ra.state.lastRound?.camelTokenTo).toBe(0);
    expect(ra.state.lastRound?.breakdown[0].camel).toBe(5);
    const b = nearEnd();
    b.players[0].camels = 2;
    b.players[1].camels = 2;
    const rb = apply(b, 0, { type: "sell", good: "silver", count: 2 });
    expect(rb.state.lastRound?.camelTokenTo).toBeNull();
    expect(rb.state.lastRound?.breakdown.map((x) => x.camel)).toEqual([0, 0]);
  });
  it("scores goods + bonus + camel and awards a seal", () => {
    const s = nearEnd();
    s.players[1].goodsTokens.gems = [7, 7];
    s.players[1].camels = 3;
    s.players[0].camels = 0;
    const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
    const lr = r.state.lastRound;
    expect(lr?.scores).toEqual([10, 19]);
    expect(lr?.winner).toBe(1);
    expect(r.state.players[1].seals).toBe(1);
    expect(r.state.players[0].seals).toBe(0);
    expect(lr?.bonusTokens).toEqual([[], []]);
  });
  describe("tiebreaks", () => {
    const tied = () => {
      const s = nearEnd(); // seat 0 will score 10 from silver
      s.players[0].camels = 1;
      s.players[1].camels = 1;
      return s;
    };
    it("more bonus tokens wins a tied score", () => {
      const s = tied();
      s.players[1].bonusTokens = [{ tier: 3, value: 3 }, { tier: 3, value: 3 }, { tier: 3, value: 2 }, { tier: 3, value: 2 }]; // 10, 4 tokens
      s.players[0].bonusTokens = []; // 0 + 10 silver = 10, 0 tokens
      const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
      expect(r.state.lastRound?.scores).toEqual([10, 10]);
      expect(r.state.lastRound?.winner).toBe(1);
    });
    it("then more goods tokens wins", () => {
      const s = tied();
      s.players[1].goodsTokens.leather = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]; // 10 points from 10 tokens vs 2 tokens
      const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
      expect(r.state.lastRound?.scores).toEqual([10, 10]);
      expect(r.state.lastRound?.winner).toBe(1);
    });
    it("otherwise the round is a draw without a seal", () => {
      const s = tied();
      s.players[1].goodsTokens.silver = [5, 5];
      const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
      expect(r.state.lastRound?.winner).toBeNull();
      expect(r.state.players.map((p) => p.seals)).toEqual([0, 0]);
      expect(r.state.phase).toBe("roundEnd");
    });
  });
  it("ends a stuck round after 400 turns with normal scoring", () => {
    const s = setup({ hand: ["gems"], market: ["leather", "spice", "spice", "silk", "gold"], deck: FILLER.slice() });
    s.turnsThisRound = 399;
    s.players[0].camels = 2;
    const r = apply(s, 0, { type: "takeGood", index: 0 });
    expect(r.state.phase).toBe("roundEnd");
    expect(r.state.lastRound?.reason).toBe("turnLimit");
    expect(r.state.lastRound?.camelTokenTo).toBe(0);
  });
});

describe("seals, next round and game over", () => {
  it("first to two seals wins the game", () => {
    const s = nearEnd();
    s.players[0].seals = 1;
    s.players[0].goodsTokens.gems = [7, 7];
    const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
    expect(r.state.phase).toBe("gameOver");
    expect(r.events.at(-1)).toEqual({ type: "gameOver", seals: [2, 0], winner: 0 });
    expect(() => nextRound(r.state)).toThrow(RuleError);
    expect(() => apply(r.state, 1, { type: "takeCamels" })).toThrow(RuleError);
  });
  it("the round loser starts the next round and tokens reset", () => {
    const s = nearEnd();
    s.players[0].goodsTokens.gems = [7, 7]; // seat 0 wins
    const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
    expect(r.state.phase).toBe("roundEnd");
    const n = nextRound(r.state).state;
    expect(n.round).toBe(1);
    expect(n.startSeat).toBe(1);
    expect(n.turn).toBe(1);
    expect(n.players[0].seals).toBe(1);
    expect(n.players[0].roundScores.length).toBe(1);
    expect(n.players[0].goodsTokens.gems).toEqual([]);
    expect(n.tokenStacks.gems).toEqual([7, 7, 5, 5, 5]);
    expect(n.players[0].hand.length + n.players[0].camels).toBe(5);
    expect(() => nextRound(n)).toThrow(RuleError);
  });
  it("after a drawn round the player who did not start goes first", () => {
    const s = nearEnd();
    s.startSeat = 0;
    s.players[0].camels = 1;
    s.players[1].camels = 1;
    s.players[1].goodsTokens.silver = [5, 5];
    const r = apply(s, 0, { type: "sell", good: "silver", count: 2 });
    expect(r.state.lastRound?.winner).toBeNull();
    expect(nextRound(r.state).state.startSeat).toBe(1);
  });
  it("round-1 start seat comes from the seed", () => {
    const seats = new Set<number>();
    for (let seed = 1; seed < 30; seed++) seats.add(fresh(seed).startSeat);
    expect(seats.size).toBe(2);
  });
});

describe("views", () => {
  it("hide the opponent's hand and all bonus values, reveal at round end", () => {
    const s = nearEnd();
    s.players[1].bonusTokens = [{ tier: 4, value: 6 }];
    const v0 = viewFor(s, 0);
    expect(v0.seats[0].hand).toEqual(s.players[0].hand);
    expect(v0.seats[1].hand).toBeNull();
    expect(v0.seats[1].handCount).toBe(s.players[1].hand.length);
    expect(v0.seats[1].bonusTokens).toBeNull();
    expect(v0.seats[1].bonusCounts).toEqual({ 3: 0, 4: 1, 5: 0 });
    expect(viewFor(s, null).seats[0].hand).toBeNull();
    const json = JSON.stringify(v0);
    expect(json).not.toContain("deck\"");
    expect(v0.deckSize).toBe(s.deck.length);
    expect(v0.bonusRemaining).toEqual({ 3: 7, 4: 6, 5: 5 });
    const end = apply(s, 0, { type: "sell", good: "silver", count: 2 }).state;
    const v = viewFor(end, 0);
    expect(v.seats[1].hand).toEqual(end.players[1].hand);
    expect(v.seats[1].bonusTokens).toEqual([{ tier: 4, value: 6 }]);
  });
});

describe("immutability", () => {
  it("apply never mutates its input", () => {
    const s = setup({ hand: ["silk", "silk", "silk"], camels: 1, market: ["leather", "camel", "spice", "silver", "gems"], deck: FILLER.slice() });
    const frozen = JSON.stringify(s);
    const actions: Action[] = [
      { type: "takeGood", index: 0 },
      { type: "takeCamels" },
      { type: "exchange", take: [0, 2], giveHand: [0], giveCamels: 1 },
      { type: "sell", good: "silk", count: 3 },
    ];
    for (const a of actions) {
      const r = apply(s, 0, a);
      expect(JSON.stringify(s)).toBe(frozen);
      expect(r.state.version).toBe(s.version + 1);
      expect(r.state).not.toBe(s);
    }
  });
});
