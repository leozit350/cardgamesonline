import { describe, expect, it } from "vitest";
import {
  RuleError, SUPPORTED_PLAYER_COUNTS, apply, deckSizeFor, isLegal, legalActions, newGame, nextRound, prefixLength, totals, viewFor,
  MIN_PLAYERS, MAX_PLAYERS, RACK_SIZE, TARGET_SCORE, type GameState, type PlayerCount,
} from "../src";
import { ASC } from "./helpers";

const fresh = (n: PlayerCount, seed = 1) => newGame({ numPlayers: n, seed }).state;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function expectRule(fn: () => unknown, code?: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(RuleError);
    if (code) expect((e as RuleError).code).toBe(code);
    return;
  }
  throw new Error("expected RuleError");
}

describe("setup", () => {
  it("constants and deck sizes", () => {
    expect(MIN_PLAYERS).toBe(2);
    expect(MAX_PLAYERS).toBe(4);
    expect(RACK_SIZE).toBe(10);
    expect(TARGET_SCORE).toBe(500);
    expect(SUPPORTED_PLAYER_COUNTS).toEqual([2, 3, 4]);
    expect([2, 3, 4].map((n) => deckSizeFor(n as PlayerCount))).toEqual([40, 50, 60]);
  });
  it("deals 10 per player, one face-up discard, rest in deck, all values unique", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      const s = fresh(n);
      const all = [...s.deck, ...s.discard, ...s.players.flatMap((p) => p.frame)];
      expect(all.length).toBe(deckSizeFor(n));
      expect(new Set(all).size).toBe(all.length);
      expect(Math.min(...all)).toBe(1);
      expect(Math.max(...all)).toBe(deckSizeFor(n));
      expect(s.discard.length).toBe(1);
      s.players.forEach((p) => expect(p.frame.length).toBe(10));
      expect(s.deck.length).toBe(deckSizeFor(n) - 10 * n - 1);
    }
  });
  it("is deterministic and round start seat rotates", () => {
    expect(fresh(3, 5)).toEqual(fresh(3, 5));
    expect(fresh(3, 5)).not.toEqual(fresh(3, 6));
    let s = fresh(3);
    expect(s.turn).toBe(0);
    s = { ...s, phase: "roundEnd" };
    expect(nextRound(s).state.turn).toBe(1);
    expect(nextRound(s).state.startSeat).toBe(1);
  });
  it("rejects bad player counts", () => {
    expectRule(() => newGame({ numPlayers: 5 as PlayerCount, seed: 1 }), "bad_config");
  });
});

describe("turn legality", () => {
  it("draw then place swaps and puts the old card on the discard pile", () => {
    const s0 = fresh(4);
    const top = s0.discard[0];
    const old = s0.players[0].frame[3];
    const r1 = apply(s0, 0, { type: "draw", from: "discard" });
    expect(r1.events).toEqual([{ type: "draw", seat: 0, from: "discard", card: top }]);
    expect(r1.state.drawn).toEqual({ card: top, from: "discard" });
    const r2 = apply(r1.state, 0, { type: "place", slot: 3 });
    expect(r2.state.players[0].frame[3]).toBe(top);
    expect(r2.state.players[0].framePublic[3]).toBe(true);
    expect(r2.state.discard).toEqual([old]);
    expect(r2.state.turn).toBe(1);
    expect(r2.state.step).toBe("draw");
    expect(r2.events[0]).toMatchObject({ type: "place", seat: 0, slot: 3, fromDiscard: true, card: top, replaced: old });
    expect(r2.state.version).toBe(2);
  });
  it("deck draw may be placed (hidden) or discarded", () => {
    const s0 = fresh(2);
    const next = s0.deck[s0.deck.length - 1];
    const a = apply(s0, 0, { type: "draw", from: "deck" });
    expect(a.events).toEqual([{ type: "draw", seat: 0, from: "deck" }]);
    const placed = apply(a.state, 0, { type: "place", slot: 0 });
    expect(placed.state.players[0].frame[0]).toBe(next);
    expect(placed.state.players[0].framePublic[0]).toBe(false);
    expect(placed.events[0]).toMatchObject({ type: "place", fromDiscard: false, card: null });
    const disc = apply(a.state, 0, { type: "discard" });
    expect(disc.state.discard[disc.state.discard.length - 1]).toBe(next);
    expect(disc.events).toEqual([{ type: "discardDrawn", seat: 0, card: next }]);
    expect(disc.state.players[0].frame).toEqual(s0.players[0].frame);
  });
  it("rejects illegal actions", () => {
    const s0 = fresh(3);
    expectRule(() => apply(s0, 1, { type: "draw", from: "deck" }), "not_your_turn");
    expectRule(() => apply(s0, 0, { type: "place", slot: 0 }), "must_draw");
    expectRule(() => apply(s0, 0, { type: "discard" }), "must_draw");
    expectRule(() => apply(s0, 9, { type: "draw", from: "deck" }), "bad_seat");
    const d = apply(s0, 0, { type: "draw", from: "discard" }).state;
    expectRule(() => apply(d, 0, { type: "discard" }), "must_place");
    expectRule(() => apply(d, 0, { type: "draw", from: "deck" }), "already_drawn");
    expectRule(() => apply(d, 0, { type: "place", slot: 10 }), "bad_index");
    expectRule(() => apply(d, 0, { type: "place", slot: -1 }), "bad_index");
    expectRule(() => apply(d, 0, { type: "place", slot: 1.5 }), "bad_index");
    expectRule(() => apply(d, 1, { type: "place", slot: 0 }), "not_your_turn");
    expectRule(() => apply(s0, 0, { type: "draw", from: "pile" as never }), "bad_source");
  });
  it("legalActions and isLegal agree", () => {
    const s0 = fresh(2);
    expect(legalActions(s0, 1)).toEqual([]);
    expect(legalActions(s0, 0)).toHaveLength(2);
    const d = apply(s0, 0, { type: "draw", from: "deck" }).state;
    expect(legalActions(d, 0)).toHaveLength(11);
    const dd = apply(s0, 0, { type: "draw", from: "discard" }).state;
    expect(legalActions(dd, 0)).toHaveLength(10);
    for (const a of legalActions(d, 0)) expect(isLegal(d, 0, a)).toBe(true);
  });
  it("apply never mutates its input", () => {
    let s = fresh(4, 9);
    for (const a of [{ type: "draw", from: "deck" }, { type: "place", slot: 4 }, { type: "draw", from: "discard" }, { type: "place", slot: 0 }] as const) {
      const before = clone(s);
      const seat = s.turn;
      s = apply(s, seat, a).state;
      expect(before).toEqual(clone(before));
      const again = clone(before);
      apply(before, seat, a);
      expect(before).toEqual(again);
    }
  });
});

describe("reshuffle", () => {
  it("reshuffles discards except the top when the deck runs out", () => {
    let s: GameState = fresh(2);
    s = { ...s, deck: [], discard: [5, 6, 7, 8] };
    const r = apply(s, 0, { type: "draw", from: "deck" });
    expect(r.events[0]).toEqual({ type: "reshuffle", deckSize: 3 });
    expect(r.events[1]).toEqual({ type: "draw", seat: 0, from: "deck" });
    expect(r.state.discard).toEqual([8]);
    expect(r.state.deck.length).toBe(2);
    expect(r.state.drawn && [5, 6, 7]).toContain(r.state.drawn!.card);
    expect([...r.state.deck, r.state.drawn!.card].sort()).toEqual([5, 6, 7]);
  });
  it("deck draw is illegal when there is nothing to reshuffle", () => {
    let s: GameState = fresh(2);
    s = { ...s, deck: [], discard: [8] };
    expectRule(() => apply(s, 0, { type: "draw", from: "deck" }), "deck_empty");
    expect(legalActions(s, 0)).toEqual([{ type: "draw", from: "discard" }]);
  });
});

describe("Frame-0 and scoring", () => {
  function nearWin(): GameState {
    const s = fresh(3);
    const players = clone(s.players);
    players[0].frame = [1, 2, 3, 4, 5, 6, 7, 8, 9, 30];
    players[1].frame = [3, 9, 12, 2, 20, 21, 22, 23, 24, 25]; // prefix 3
    players[2].frame = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]; // prefix 1
    return { ...s, players, deck: [10, 40, 41], discard: [45] };
  }
  it("prefixLength", () => {
    expect(prefixLength([3, 9, 12, 2])).toBe(3);
    expect(prefixLength([1, 1, 2])).toBe(1);
    expect(prefixLength(ASC)).toBe(10);
  });
  it("calling Frame-0 ends the round: 75 for the caller, 5 x prefix for others", () => {
    const s = nearWin();
    const a = apply(s, 0, { type: "draw", from: "deck" }).state;
    const r = apply(a, 0, { type: "place", slot: 9 });
    expect(r.events.map((e) => e.type)).toEqual(["place", "frame0", "roundEnd"]);
    const end = r.events[2];
    expect(end).toMatchObject({ type: "roundEnd", winner: 0, reason: "frame0", scores: [75, 15, 5], prefixLengths: [10, 3, 1] });
    expect(r.state.phase).toBe("roundEnd");
    expect(r.state.roundWinner).toBe(0);
    expect(totals(r.state)).toEqual([75, 15, 5]);
    expect(() => apply(r.state, 1, { type: "draw", from: "deck" })).toThrow(RuleError);
    const n = nextRound(r.state).state;
    expect(n.round).toBe(1);
    expect(n.phase).toBe("play");
    expect(totals(n)).toEqual([75, 15, 5]);
  });
  it("a discard-drawn winning card also calls Frame-0", () => {
    const s = { ...nearWin(), discard: [10] };
    const a = apply(s, 0, { type: "draw", from: "discard" }).state;
    expect(apply(a, 0, { type: "place", slot: 9 }).state.roundWinner).toBe(0);
  });
  it("the round ends on any turn that leaves the frame ascending", () => {
    const s = nearWin();
    const players = clone(s.players);
    players[0].frame = ASC.slice();
    const a = apply({ ...s, players }, 0, { type: "draw", from: "deck" }).state;
    expect(apply(a, 0, { type: "discard" }).state.phase).toBe("roundEnd");
  });
  it("stalemate after 300 turns, everyone scores prefix", () => {
    let s = nearWin();
    s.players[0].frame = [1, 2, 3, 4, 5, 6, 7, 8, 30, 9]; // prefix 9, not ascending
    s = { ...s, turnsThisRound: 299, deck: [40, 41, 42] };
    const a = apply(s, 0, { type: "draw", from: "deck" }).state;
    const r = apply(a, 0, { type: "discard" });
    const end = r.events.find((e) => e.type === "roundEnd");
    expect(end).toMatchObject({ winner: null, reason: "stalemate", scores: [45, 15, 5] });
    expect(r.state.roundWinner).toBeNull();
  });
  it("game over at >= 500, highest wins, ties share", () => {
    let s = nearWin();
    s.players.forEach((p, i) => (p.roundScores = [[430, 100, 430][i]]));
    s = { ...s, phase: "play" };
    const r = apply(apply(s, 0, { type: "draw", from: "deck" }).state, 0, { type: "place", slot: 9 });
    expect(r.state.phase).toBe("gameOver");
    expect(r.events[r.events.length - 1]).toEqual({ type: "gameOver", totals: [505, 115, 435], winners: [0] });
    // tie
    let t = nearWin();
    t.players.forEach((p, i) => (p.roundScores = [[500, 100, 540][i]]));
    t.players[0].frame = [1, 2, 3, 4, 5, 6, 7, 8, 30, 9];
    t = { ...t, turnsThisRound: 299 };
    const tr = apply(apply(t, 0, { type: "draw", from: "deck" }).state, 0, { type: "discard" });
    expect(tr.state.phase).toBe("gameOver");
    const go = tr.events[tr.events.length - 1];
    expect(go).toMatchObject({ type: "gameOver", winners: [0, 2] });
    expect(() => nextRound(tr.state)).toThrow(RuleError);
  });
  it("below target goes to roundEnd; custom targetScore honoured", () => {
    let s = nearWin();
    s = { ...s, config: { ...s.config, targetScore: 75 } };
    const r = apply(apply(s, 0, { type: "draw", from: "deck" }).state, 0, { type: "place", slot: 9 });
    expect(r.state.phase).toBe("gameOver");
  });
});

describe("views", () => {
  it("hides deck-drawn card and hidden slots from opponents, shows public ones", () => {
    const s0 = fresh(3);
    const dr = apply(s0, 0, { type: "draw", from: "deck" }).state;
    const drawn = dr.drawn!.card;
    expect(viewFor(dr, 0).drawn).toEqual({ from: "deck", card: drawn });
    expect(viewFor(dr, 1).drawn).toEqual({ from: "deck", card: null });
    expect(viewFor(dr, null).drawn).toEqual({ from: "deck", card: null });
    expect(JSON.stringify(viewFor(dr, 1))).not.toContain(`"card":${drawn},`);
    const own = viewFor(dr, 0);
    expect(own.seats[0].frame).toEqual(dr.players[0].frame);
    expect(own.seats[0].slots).toBeNull();
    const opp = viewFor(dr, 1);
    expect(opp.seats[0].frame).toBeNull();
    expect(opp.seats[0].slots!.every((x) => x.known === null)).toBe(true);
    expect(opp.seats[1].frame).toEqual(dr.players[1].frame);
    // discard-drawn card is public to all
    const dd = apply(s0, 0, { type: "draw", from: "discard" }).state;
    expect(viewFor(dd, 1).drawn).toEqual({ from: "discard", card: dd.drawn!.card });
    const placed = apply(dd, 0, { type: "place", slot: 4 }).state;
    const v = viewFor(placed, 2);
    expect(v.seats[0].slots![4].known).toBe(placed.players[0].frame[4]);
    expect(v.seats[0].slots!.filter((x) => x.known !== null)).toHaveLength(1);
    // a hidden deck placement overwrites public knowledge
    const d2 = apply(placed, 1, { type: "draw", from: "deck" }).state;
    const p2 = apply(d2, 1, { type: "discard" }).state;
    const d3 = apply(p2, 2, { type: "draw", from: "deck" }).state;
    const p3 = apply(d3, 2, { type: "discard" }).state;
    const d4 = apply(p3, 0, { type: "draw", from: "deck" }).state;
    const p4 = apply(d4, 0, { type: "place", slot: 4 }).state;
    expect(viewFor(p4, 1).seats[0].slots![4].known).toBeNull();
    expect(viewFor(p4, 1).discardTop).toBe(placed.players[0].frame[4]);
  });
  it("reveals all frames after the round", () => {
    const s = { ...fresh(2), phase: "roundEnd" as const };
    const v = viewFor(s, 0);
    expect(v.seats[1].frame).toEqual(s.players[1].frame);
  });
});
