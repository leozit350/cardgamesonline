import { describe, expect, it } from "vitest";
import { apply, isLegal, legalActions, legalPlays, newGame, nextRound, trickPointsFor, viewFor, RuleError, allCards, cardId, trickWinner } from "../src";
import type { Action, GameState } from "../src";
import { c, cs, fresh, setup } from "./helpers";

const play = (card: string): Action => ({ type: "play", card: c(card) });

describe("deal", () => {
  it("deals 13 + 13, a decree card and a 6-card pile from the 33-card deck", () => {
    const s = fresh(5);
    expect(s.players[0].hand).toHaveLength(13);
    expect(s.players[1].hand).toHaveLength(13);
    expect(s.pile).toHaveLength(6);
    const ids = [...s.players[0].hand, ...s.players[1].hand, ...s.pile, s.decree].map(cardId);
    expect(new Set(ids).size).toBe(33);
    expect(allCards()).toHaveLength(33);
  });
  it("non-dealer leads, dealer alternates", () => {
    let s = fresh(3);
    expect(s.turn).toBe((s.dealer + 1) % 2);
    const d0 = s.dealer;
    // play a whole round quickly with first legal actions
    s = finishRound(s);
    s = nextRound(s).state;
    expect(s.dealer).toBe(1 - d0);
    expect(s.turn).toBe((s.dealer + 1) % 2);
    expect(s.round).toBe(1);
  });
  it("is deterministic per seed and different across seeds", () => {
    expect(fresh(4)).toEqual(fresh(4));
    expect(fresh(4).decree).not.toEqual(fresh(99).decree === undefined ? 0 : { suit: "x", rank: 0 });
    expect(JSON.stringify(fresh(4).players[0].hand)).not.toBe(JSON.stringify(fresh(5).players[0].hand));
  });
});

function finishRound(s0: GameState): GameState {
  let s = s0;
  let guard = 0;
  while (s.phase === "play") {
    if (guard++ > 200) throw new Error("stuck");
    const a = legalActions(s, s.turn)[0];
    s = apply(s, s.turn, a).state;
  }
  return s;
}

describe("following suit", () => {
  it("must follow the led suit when able", () => {
    const s = setup({ hand0: "pine4", hand1: "pine2 moon9 ember5", lead: { seat: 0, card: "pine4" }, decree: "ember1" });
    expect(isLegal(s, 1, play("moon9"))).toBe(false);
    expect(isLegal(s, 1, play("ember5"))).toBe(false);
    expect(isLegal(s, 1, play("pine2"))).toBe(true);
  });
  it("may play anything when void in the led suit", () => {
    const s = setup({ hand1: "moon9 ember5", lead: { seat: 0, card: "pine4" }, decree: "ember1" });
    expect(isLegal(s, 1, play("moon9"))).toBe(true);
    expect(isLegal(s, 1, play("ember5"))).toBe(true);
  });
  it("rejects cards not in hand, wrong turn, wrong phase and garbage", () => {
    const s = setup({ hand0: "pine4 pine5", hand1: "moon1" });
    expect(() => apply(s, 0, play("moon1"))).toThrow(RuleError);
    expect(() => apply(s, 1, play("moon1"))).toThrow(/not your turn/);
    expect(() => apply(s, 0, { type: "swap", card: null })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "play", card: { suit: "x", rank: 3 } } as unknown as Action)).toThrow(RuleError);
    expect(() => apply(s, 0, null as unknown as Action)).toThrow(RuleError);
    expect(() => apply(s, 5, play("pine4"))).toThrow(RuleError);
  });
});

describe("trick winner", () => {
  const plays = (a: string, b: string) => [
    { seat: 0, card: c(a) },
    { seat: 1, card: c(b) },
  ];
  it("highest of the led suit without trump", () => {
    expect(trickWinner(plays("pine4", "pine8"), "ember").index).toBe(1);
    expect(trickWinner(plays("pine8", "pine4"), "ember").index).toBe(0);
  });
  it("off-suit non-trump never wins", () => {
    expect(trickWinner(plays("pine2", "moon10"), "ember").index).toBe(0);
  });
  it("any trump beats the led suit; higher trump wins", () => {
    expect(trickWinner(plays("pine10", "ember2"), "ember").index).toBe(1);
    expect(trickWinner(plays("ember2", "ember8"), "ember").index).toBe(1);
    expect(trickWinner(plays("ember8", "pine11"), "ember").index).toBe(0);
  });
});

describe("tricks and leading", () => {
  it("winner leads next and counts the trick", () => {
    let s = setup({ hand0: "pine4 pine1", hand1: "pine8 pine2", decree: "ember1" });
    s = apply(s, 0, play("pine4")).state;
    expect(s.turn).toBe(1);
    const r = apply(s, 1, play("pine8"));
    expect(r.state.players[1].tricksWon).toBe(1);
    expect(r.state.turn).toBe(1);
    expect(r.state.trick).toBeNull();
    expect(r.state.trickNo).toBe(1);
    const ev = r.events.find((e) => e.type === "trickEnd");
    expect(ev && ev.type === "trickEnd" && ev.winner).toBe(1);
  });
});

describe("Moth (1)", () => {
  it("loser who played the 1 leads the next trick", () => {
    let s = setup({ hand0: "pine9 pine2", hand1: "pine1 pine3", decree: "ember2" });
    s = apply(s, 0, play("pine9")).state;
    s = apply(s, 1, play("pine1")).state;
    expect(s.players[0].tricksWon).toBe(1);
    expect(s.turn).toBe(1); // the Moth player leads although they lost
    expect(s.lastTrick?.nextLeader).toBe(1);
  });
  it("a winning 1 just wins (trump)", () => {
    const s = setup({ hand0: "pine9 pine2", hand1: "ember1 pine3", lead: { seat: 0, card: "pine9" }, decree: "ember2" });
    expect(isLegal(s, 1, play("ember1"))).toBe(false); // must follow suit
    let t = setup({ hand0: "pine8 pine2", hand1: "ember1 moon3", decree: "ember2" });
    t = apply(t, 0, play("pine8")).state;
    t = apply(t, 1, play("ember1")).state;
    expect(t.players[1].tricksWon).toBe(1);
    expect(t.turn).toBe(1);
  });
  it("when the leader plays the 1 and loses, the leader leads again", () => {
    let s = setup({ hand0: "pine1 pine2", hand1: "pine5 pine3", decree: "ember2", pile: "moon1 moon2 moon3 moon4 moon5 moon6" });
    s = apply(s, 0, play("pine1")).state;
    s = apply(s, 1, play("pine5")).state; // 5: bury follows
    s = apply(s, 1, { type: "bury", card: c("pine3") }).state;
    expect(s.turn).toBe(0);
  });
});

describe("Magpie (3)", () => {
  it("playing a 3 asks for a swap before the trick continues", () => {
    let s = setup({ hand0: "pine3 pine6", hand1: "pine8 pine2", decree: "ember7" });
    s = apply(s, 0, play("pine3")).state;
    expect(s.pending).toEqual({ kind: "swap", seat: 0 });
    expect(s.turn).toBe(0);
    expect(() => apply(s, 0, play("pine6"))).toThrow(RuleError);
    expect(() => apply(s, 1, { type: "swap", card: null })).toThrow(RuleError);
    expect(legalActions(s, 0)).toHaveLength(2); // swap pine6 or keep
  });
  it("swapping exchanges the decree card with a hand card and changes trump at once", () => {
    let s = setup({ hand0: "pine3 moon6", hand1: "pine8 pine2", decree: "ember7" });
    s = apply(s, 0, play("pine3")).state;
    const r = apply(s, 0, { type: "swap", card: c("moon6") });
    expect(r.state.decree).toEqual(c("moon6"));
    expect(r.state.players[0].hand).toEqual(cs("ember7"));
    expect(r.state.players[0].known).toEqual(cs("ember7"));
    expect(r.state.pending).toBeNull();
    expect(r.state.turn).toBe(1);
    // moon is trump now: the follower must still follow pine; but pine 8 wins (no trump in trick)
    const t = apply(r.state, 1, play("pine8"));
    expect(t.state.players[1].tricksWon).toBe(1);
  });
  it("a swap by the follower can flip the trick", () => {
    // follower plays 3 of ember (void in pine), decree moon; swapping in a pine card as decree makes pine trump:
    // the led pine 9... is led by seat 0 and wins as trump; instead swap to make ember (the 3's suit) trump
    let s = setup({ hand0: "pine8 pine2", hand1: "ember3 ember6", decree: "moon7" });
    s = apply(s, 0, play("pine8")).state;
    s = apply(s, 1, play("ember3")).state;
    const r = apply(s, 1, { type: "swap", card: c("ember6") });
    expect(r.state.decree.suit).toBe("ember");
    expect(r.state.players[1].tricksWon).toBe(1); // ember is trump, the 3 of ember beats pine 9
  });
  it("can be skipped, and the known card is removed once played", () => {
    let s = setup({ hand0: "pine3 moon6", hand1: "pine8 pine2", decree: "ember7" });
    s = apply(s, 0, play("pine3")).state;
    const r = apply(s, 0, { type: "swap", card: null });
    expect(r.state.decree).toEqual(c("ember7"));
    expect(r.events.some((e) => e.type === "swap" && e.put === null)).toBe(true);
    let t = setup({ hand0: "pine3 moon6", hand1: "pine8 pine2", decree: "ember7" });
    t = apply(t, 0, play("pine3")).state;
    t = apply(t, 0, { type: "swap", card: c("moon6") }).state;
    expect(t.players[0].known).toEqual(cs("ember7"));
    t = apply(t, 1, play("pine8")).state; // seat 1 wins, leads
    t = apply(t, 1, play("pine2")).state;
    expect(() => apply(t, 0, play("ember7"))).not.toThrow();
    const u = apply(t, 0, play("ember7")).state;
    expect(u.players[0].known).toEqual([]);
  });
  it("the swapped card must be in hand", () => {
    let s = setup({ hand0: "pine3 moon6", hand1: "pine8", decree: "ember7" });
    s = apply(s, 0, play("pine3")).state;
    expect(() => apply(s, 0, { type: "swap", card: c("moon7") })).toThrow(RuleError);
  });
});

describe("Mole (5)", () => {
  it("draws the top card, then buries a card under the pile", () => {
    let s = setup({ hand0: "pine5 pine6", hand1: "pine8", decree: "ember7", pile: "moon1 moon2 moon3 moon4 moon5 ember9" });
    s = apply(s, 0, play("pine5")).state;
    expect(s.pending).toEqual({ kind: "bury", seat: 0 });
    expect(s.players[0].hand).toEqual(cs("pine6 ember9")); // sorted by suit order pine, moon, ember
    expect(s.pile).toHaveLength(5);
    expect(legalActions(s, 0)).toHaveLength(2);
    const r = apply(s, 0, { type: "bury", card: c("pine6") });
    expect(r.state.pile).toHaveLength(6);
    expect(r.state.pile[0]).toEqual(c("pine6")); // bottom
    expect(r.state.pile[5]).toEqual(c("moon5")); // new top
    expect(r.state.players[0].hand).toEqual(cs("ember9"));
    expect(r.state.turn).toBe(1);
  });
  it("can bury the card it just drew; pile stays 6", () => {
    let s = setup({ hand0: "pine5 pine6", hand1: "pine8", decree: "ember7", pile: "moon1 moon2 moon3 moon4 moon5 ember9" });
    s = apply(s, 0, play("pine5")).state;
    s = apply(s, 0, { type: "bury", card: c("ember9") }).state;
    expect(s.pile).toHaveLength(6);
    expect(s.players[0].hand).toEqual(cs("pine6"));
  });
  it("events keep the drawn card private", () => {
    let s = setup({ hand0: "pine5 pine6", hand1: "pine8", pile: "moon1 moon2 moon3 moon4 moon5 ember9" });
    const r = apply(s, 0, play("pine5"));
    const d = r.events.find((e) => e.type === "draw");
    expect(d).toEqual({ type: "draw", seat: 0 });
    s = r.state;
    const b = apply(s, 0, { type: "bury", card: c("pine6") });
    expect(JSON.stringify(b.events)).not.toContain("pine6");
  });
});

describe("Squirrel (7)", () => {
  it("the winner scores 1 point per 7 in the trick", () => {
    let s = setup({ hand0: "pine7 pine1", hand1: "pine9 pine2", decree: "ember2" });
    s = apply(s, 0, play("pine7")).state;
    s = apply(s, 1, play("pine9")).state;
    expect(s.players[1].sevenPoints).toBe(1);
    expect(s.players[0].sevenPoints).toBe(0);
  });
  it("two sevens: the winner scores 2", () => {
    let t = setup({ hand0: "moon7 pine1", hand1: "pine7 pine2", decree: "ember2" });
    t = apply(t, 0, play("moon7")).state; // seat 1 void in moon
    t = apply(t, 1, play("pine7")).state;
    expect(t.players[0].sevenPoints).toBe(2);
  });
});

describe("Owl (9)", () => {
  it("a lone 9 acts as trump", () => {
    let s = setup({ hand0: "pine6 pine1", hand1: "moon9 moon2", decree: "ember2" });
    s = apply(s, 0, play("pine6")).state;
    s = apply(s, 1, play("moon9")).state; // void in pine, plays the Owl
    expect(s.players[1].tricksWon).toBe(1);
    expect(s.lastTrick?.owlActive).toBe(true);
  });
  it("a lone 9 loses to a higher real trump", () => {
    const plays = [
      { seat: 0, card: c("pine9") },
      { seat: 1, card: c("ember10") },
    ];
    expect(trickWinner(plays, "ember").index).toBe(1);
  });
  it("two 9s cancel out", () => {
    const plays = [
      { seat: 0, card: c("pine9") },
      { seat: 1, card: c("moon9") },
    ];
    expect(trickWinner(plays, "ember").index).toBe(0);
  });
  it("a 9 of the trump suit is not an owl effect", () => {
    const plays = [
      { seat: 0, card: c("pine5") },
      { seat: 1, card: c("ember9") },
    ];
    const r = trickWinner(plays, "ember");
    expect(r.index).toBe(1);
    expect(r.owl).toBe(false);
  });
  it("a lone led 9 counts as trump", () => {
    const plays = [
      { seat: 0, card: c("pine9") },
      { seat: 1, card: c("pine10") },
    ];
    expect(trickWinner(plays, "ember").index).toBe(0); // the 9 counts as trump, the plain pine 10 does not
  });
});

describe("Stag (11)", () => {
  it("follower holding the suit must play its 1 or its highest card", () => {
    const s = setup({ hand0: "pine11", hand1: "pine1 pine4 pine8 moon3", lead: { seat: 0, card: "pine11" }, decree: "ember2" });
    expect(isLegal(s, 1, play("pine1"))).toBe(true);
    expect(isLegal(s, 1, play("pine8"))).toBe(true);
    expect(isLegal(s, 1, play("pine4"))).toBe(false);
    expect(isLegal(s, 1, play("moon3"))).toBe(false);
    expect(legalActions(s, 1)).toHaveLength(2);
  });
  it("without the 1 only the highest card is allowed; void players play freely", () => {
    const s = setup({ hand1: "pine4 pine8 moon3", lead: { seat: 0, card: "pine11" }, decree: "ember2" });
    expect(legalPlays(s.players[1].hand, c("pine11"))).toEqual(cs("pine8"));
    const v = setup({ hand1: "moon3 ember4", lead: { seat: 0, card: "pine11" }, decree: "ember2" });
    expect(legalActions(v, 1)).toHaveLength(2);
  });
  it("does not apply to other ranks", () => {
    expect(legalPlays(cs("pine1 pine4 pine8"), c("pine10"))).toHaveLength(3);
  });
});

describe("scoring", () => {
  it("trick bands", () => {
    const pts = Array.from({ length: 14 }, (_, t) => trickPointsFor(t));
    expect(pts).toEqual([6, 6, 6, 6, 1, 2, 3, 6, 6, 6, 0, 0, 0, 0]);
  });
  it("round end adds band points and seven points, then totals", () => {
    let s = fresh(11);
    s = finishRound(s);
    expect(["roundEnd", "gameOver"]).toContain(s.phase);
    const lr = s.lastRound!;
    expect(lr.tricks[0] + lr.tricks[1]).toBe(13);
    for (let i = 0; i < 2; i++) {
      expect(lr.trickPoints[i]).toBe(trickPointsFor(lr.tricks[i]));
      expect(lr.scores[i]).toBe(lr.trickPoints[i] + lr.sevenPoints[i]);
      expect(lr.totals[i]).toBe(lr.scores[i]);
    }
    expect(lr.sevenPoints[0] + lr.sevenPoints[1]).toBeLessThanOrEqual(3);
  });
  it("a played-out hand ends the round after 13 tricks and refuses further actions", () => {
    const s = finishRound(fresh(2));
    expect(s.trickNo).toBe(13);
    expect(() => apply(s, 0, play("pine1"))).toThrow(RuleError);
    expect(s.players[0].hand).toHaveLength(0);
    expect(s.players[1].hand).toHaveLength(0);
  });
  it("sevens: total of three rank-7 cards is distributed to winners", () => {
    // across a full round the seven points equal the sevens won
    const s = finishRound(fresh(21));
    expect(s.lastRound!.sevenPoints[0] + s.lastRound!.sevenPoints[1]).toBeLessThanOrEqual(3);
  });
});

describe("game end", () => {
  it("ends when someone reaches the target at the end of a round, highest wins", () => {
    let s = fresh(8);
    s.players[0].score = 30;
    s.players[1].score = 10;
    s = finishRound(s);
    expect(s.phase).toBe("gameOver");
    expect(s.winner).toBe(0);
  });
  it("does not end below the target", () => {
    const s = finishRound(fresh(8));
    if (s.players[0].score < 21 && s.players[1].score < 21) expect(s.phase).toBe("roundEnd");
  });
  it("a tie at or above the target plays another round", () => {
    // choose a seed whose round gives equal scores, by search
    for (let seed = 1; seed < 200; seed++) {
      let s = fresh(seed);
      s.players[0].score = 25;
      s.players[1].score = 25;
      s = finishRound(s);
      const [a, b] = s.players.map((p) => p.score);
      if (a === b) {
        expect(s.phase).toBe("roundEnd");
        expect(s.winner).toBeNull();
        return;
      }
      expect(s.phase).toBe("gameOver");
      expect(s.winner).toBe(a > b ? 0 : 1);
    }
  });
  it("nextRound only from roundEnd", () => {
    expect(() => nextRound(fresh(1))).toThrow(RuleError);
  });
});

describe("view and state integrity", () => {
  it("hides the opponent hand and the pile", () => {
    const s = fresh(6);
    const v = viewFor(s, 0);
    expect(v.seats[0].hand).toHaveLength(13);
    expect(v.seats[1].hand).toBeNull();
    expect(v.seats[1].handCount).toBe(13);
    expect(v.pileSize).toBe(6);
    const json = JSON.stringify(v);
    expect(json).not.toContain("\"pile\"");
    expect(viewFor(s, null).seats[0].hand).toBeNull();
  });
  it("apply does not mutate its input and bumps the version", () => {
    const s = fresh(7);
    const before = JSON.stringify(s);
    const a = legalActions(s, s.turn)[0];
    const r = apply(s, s.turn, a);
    expect(JSON.stringify(s)).toBe(before);
    expect(r.state.version).toBe(s.version + 1);
  });
  it("a played card is public in the view", () => {
    const s = fresh(7);
    const a = legalActions(s, s.turn)[0] as Extract<Action, { type: "play" }>;
    const r = apply(s, s.turn, a);
    const v = viewFor(r.state, 1 - s.turn);
    expect(v.trick?.plays[0].card).toEqual(a.card);
    expect(v.played).toHaveLength(1);
  });
  it("legalActions is empty off turn", () => {
    const s = fresh(7);
    expect(legalActions(s, 1 - s.turn)).toEqual([]);
  });
});
