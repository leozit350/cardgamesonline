import { describe, expect, it } from "vitest";
import { apply, isLegal, legalActions, newGame, passTargets, rematch, viewFor, RuleError, SUPPORTED_PLAYER_COUNTS, type Action } from "../src";
import { fresh, mk, run } from "./helpers";

const offer = (card: number, to: number, claim: number): Action => ({ type: "offer", card, to, claim });

describe("deal", () => {
  it("deals all 64 cards, 8 of each kind, as evenly as possible", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      const s = fresh(n, 11);
      const sizes = s.hands.map((h) => h.length);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(64);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBe(64 % n === 0 ? 0 : 1);
      for (let k = 0; k < 8; k++) expect(s.hands.flat().filter((c) => c === k).length).toBe(8);
      expect(s.phase).toBe("offer");
    }
  });
  it("is deterministic per seed and varies the first player", () => {
    expect(fresh(4, 3)).toEqual(fresh(4, 3));
    const firsts = new Set(Array.from({ length: 30 }, (_, i) => fresh(4, i).turn));
    expect(firsts.size).toBeGreaterThan(1);
  });
});

describe("offer and call", () => {
  const base = () => mk({ hands: [[0, 1, 2], [3, 3, 4], [5, 6, 7]], turn: 0 });
  it("offer moves the turn to the receiver and removes the card", () => {
    const r = apply(base(), 0, offer(1, 2, 4));
    expect(r.state.phase).toBe("respond");
    expect(r.state.turn).toBe(2);
    expect(r.state.hands[0]).toEqual([0, 2]);
    expect(r.state.transit!.seen).toEqual([0]);
  });
  it("rejects bad offers", () => {
    const s = base();
    expect(isLegal(s, 1, offer(3, 0, 0))).toBe(false); // not your turn
    expect(isLegal(s, 0, offer(7, 1, 0))).toBe(false); // card not in hand
    expect(isLegal(s, 0, offer(0, 0, 0))).toBe(false); // to self
    expect(isLegal(s, 0, offer(0, 1, 8))).toBe(false); // bad claim
    expect(() => apply(s, 0, offer(7, 1, 0))).toThrow(RuleError);
  });
  it("receiver right on a lie: the passer takes the card face up and starts the next turn", () => {
    const s = run(base(), [[0, offer(1, 1, 4)]]);
    const r = apply(s, 1, { type: "call", verdict: false });
    expect(r.state.rows[0][1]).toBe(1);
    expect(r.state.turn).toBe(0);
    expect(r.state.phase).toBe("offer");
    expect(r.events.find((e) => e.type === "reveal")).toMatchObject({ correct: true, taker: 0, card: 1 });
  });
  it("receiver right on a truth: the passer takes it too", () => {
    const s = run(base(), [[0, offer(1, 1, 1)]]);
    const r = apply(s, 1, { type: "call", verdict: true });
    expect(r.state.rows[0][1]).toBe(1);
    expect(r.state.turn).toBe(0);
  });
  it("receiver wrong: the receiver takes it and starts the next turn", () => {
    let r = apply(run(base(), [[0, offer(1, 1, 1)]]), 1, { type: "call", verdict: false });
    expect(r.state.rows[1][1]).toBe(1);
    expect(r.state.turn).toBe(1);
    r = apply(run(base(), [[0, offer(1, 1, 4)]]), 1, { type: "call", verdict: true });
    expect(r.state.rows[1][1]).toBe(1);
    expect(r.state.turn).toBe(1);
  });
});

describe("peek and pass", () => {
  const base = () => mk({ hands: [[0, 1], [2, 3], [4, 5], [6, 7]], turn: 0 });
  it("chains passes and only lets players who have not seen the card receive it", () => {
    let s = run(base(), [[0, offer(0, 1, 0)], [1, { type: "peek" }]]);
    expect(passTargets(s)).toEqual([2, 3]);
    expect(isLegal(s, 1, { type: "pass", to: 0, claim: 0 })).toBe(false);
    expect(isLegal(s, 1, { type: "call", verdict: true })).toBe(false); // must pass after peeking
    s = apply(s, 1, { type: "pass", to: 2, claim: 5 }).state;
    expect(s.turn).toBe(2);
    expect(s.transit!.chain).toHaveLength(2);
    expect(s.transit!.peeked).toBe(false);
    expect(passTargets(s)).toEqual([3]);
    const r = apply(s, 2, { type: "call", verdict: true }); // claim 5, card 0: a lie, so the receiver is wrong
    expect(r.state.rows[2][0]).toBe(1);
    expect(r.state.turn).toBe(2);
    const r2 = apply(s, 2, { type: "call", verdict: false });
    expect(r2.state.rows[1][0]).toBe(1); // seat 1 (last passer) takes it
    expect(r2.state.turn).toBe(1);
  });
  it("forces a call when everyone else has seen the card", () => {
    let s = mk({ hands: [[0, 1], [2, 3], [4, 5]], turn: 0 });
    s = run(s, [[0, offer(0, 1, 0)], [1, { type: "peek" }], [1, { type: "pass", to: 2, claim: 3 }]]);
    expect(passTargets(s)).toEqual([]);
    expect(isLegal(s, 2, { type: "peek" })).toBe(false);
    expect(legalActions(s, 2).every((a) => a.type === "call")).toBe(true);
    expect(() => apply(s, 2, { type: "peek" })).toThrow(/must call/);
  });
  it("two players: every offer must be called", () => {
    const s = run(mk({ hands: [[0, 1], [2, 3]], turn: 0 }), [[0, offer(0, 1, 2)]]);
    expect(legalActions(s, 1).map((a) => a.type)).toEqual(["call", "call"]);
  });
  it("a peeker cannot be passed to again", () => {
    let s = mk({ hands: [[0, 1], [2, 3], [4, 5], [6, 7]], turn: 0 });
    s = run(s, [[0, offer(0, 1, 0)], [1, { type: "peek" }], [1, { type: "pass", to: 2, claim: 0 }], [2, { type: "peek" }]]);
    expect(passTargets(s)).toEqual([3]);
  });
});

describe("losing", () => {
  it("four face-up cards of one kind lose immediately", () => {
    const s = mk({ hands: [[0, 1, 2], [3, 4, 5], [6, 7, 7]], rows: [{ 1: 3 }, {}, {}], turn: 0 });
    const r = apply(run(s, [[0, offer(1, 1, 1)]]), 1, { type: "call", verdict: true });
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.loser).toBe(0);
    expect(r.state.loseReason).toBe("four");
    expect(r.events.at(-1)).toMatchObject({ type: "gameOver", loser: 0, reason: "four" });
    expect(legalActions(r.state, 0)).toEqual([]);
    expect(isLegal(r.state, 0, offer(0, 1, 0))).toBe(false);
  });
  it("taking a card with no cards left in hand loses", () => {
    const s = mk({ hands: [[0], [3, 4, 5], [6, 7, 7]], turn: 0 });
    const r = apply(run(s, [[0, offer(0, 1, 0)]]), 1, { type: "call", verdict: false }); // wrong: it was true, seat 1 takes
    expect(r.state.loser).toBeNull();
    const r2 = apply(run(s, [[0, offer(0, 1, 0)]]), 1, { type: "call", verdict: true }); // right: seat 0 takes with an empty hand
    expect(r2.state.phase).toBe("gameOver");
    expect(r2.state.loser).toBe(0);
    expect(r2.state.loseReason).toBe("empty");
  });
  it("rematch deals a fresh game", () => {
    const s = mk({ hands: [[0], [3, 4, 5], [6, 7, 7]], turn: 0 });
    const over = apply(run(s, [[0, offer(0, 1, 0)]]), 1, { type: "call", verdict: true }).state;
    expect(() => rematch(s)).toThrow(RuleError);
    const r = rematch(over);
    expect(r.state.phase).toBe("offer");
    expect(r.state.loser).toBeNull();
    expect(r.state.hands.flat()).toHaveLength(64);
    expect(r.events[0].type).toBe("start");
  });
});

describe("view hiding", () => {
  it("hides hands and the card in transit except from those who looked", () => {
    let s = run(mk({ hands: [[0, 1], [2, 3], [4, 5], [6, 7]], turn: 0 }), [[0, offer(0, 1, 4)]]);
    expect(viewFor(s, 0).transit!.card).toBe(0); // the offerer knows
    expect(viewFor(s, 1).transit!.card).toBeNull(); // the receiver has not looked
    expect(viewFor(s, 2).transit!.card).toBeNull();
    expect(viewFor(s, null).transit!.card).toBeNull();
    expect(viewFor(s, 1).seats[0].hand).toBeNull();
    expect(viewFor(s, 1).seats[1].hand).toEqual([2, 3]);
    expect(viewFor(s, null).seats.every((x) => x.hand === null)).toBe(true);
    s = run(s, [[1, { type: "peek" }]]);
    expect(viewFor(s, 1).transit!.card).toBe(0);
    expect(viewFor(s, 0).transit!.card).toBe(0);
    expect(viewFor(s, 2).transit!.card).toBeNull();
    s = run(s, [[1, { type: "pass", to: 2, claim: 7 }]]);
    expect(viewFor(s, 2).transit!.card).toBeNull();
    expect(viewFor(s, 1).transit!.card).toBe(0);
    expect(viewFor(s, 3).transit!.chain.map((c) => c.claim)).toEqual([4, 7]);
  });
});

describe("purity", () => {
  it("never mutates its input", () => {
    const s = fresh(4, 9);
    const snap = JSON.stringify(s);
    const acts = legalActions(s, s.turn);
    const r = apply(s, s.turn, acts[0]);
    expect(JSON.stringify(s)).toBe(snap);
    expect(r.state).not.toBe(s);
    expect(r.state.version).toBe(s.version + 1);
    const snap2 = JSON.stringify(r.state);
    apply(r.state, r.state.turn, legalActions(r.state, r.state.turn)[0]);
    expect(JSON.stringify(r.state)).toBe(snap2);
  });
  it("newGame rejects an unsupported count", () => {
    expect(() => newGame({ numPlayers: 7 as 6, seed: 1 })).toThrow(RuleError);
  });
});
