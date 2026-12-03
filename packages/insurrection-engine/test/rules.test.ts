import { describe, expect, it } from "vitest";
import { apply, isLegal, legalActions, newGame, viewFor, DECK_SIZE, RuleError, type GameState } from "../src";
import { C, E, I, S, T, mk } from "./helpers";

const total = (s: GameState) => s.deck.length + s.players.reduce((a, p) => a + p.cards.length + p.revealed.length, 0) + (s.pending?.drawn.length ?? 0);

describe("setup", () => {
  it("deals 2 cards and 2 coins to everyone from a 15-card deck", () => {
    for (const n of [2, 3, 4, 5, 6] as const) {
      const { state } = newGame({ numPlayers: n, seed: 5 });
      expect(state.players.every((p) => p.cards.length === 2 && p.coins === 2)).toBe(true);
      expect(total(state)).toBe(DECK_SIZE);
      expect(state.deck.length).toBe(15 - 2 * n);
    }
  });
  it("rejects bad counts", () => {
    expect(() => newGame({ numPlayers: 7 as any, seed: 1 })).toThrow(RuleError);
  });
});

describe("unchallengeable actions", () => {
  it("income gives 1 and passes the turn", () => {
    const s = mk([[T, T], [I, I], [C, C]]);
    const r = apply(s, 0, { type: "act", kind: "income" });
    expect(r.state.players[0].coins).toBe(3);
    expect(r.state.turn).toBe(1);
    expect(r.state.phase).toBe("action");
  });
  it("only the player on turn may act", () => {
    const s = mk([[T, T], [I, I]]);
    expect(() => apply(s, 1, { type: "act", kind: "income" })).toThrow(/turn/);
  });
  it("overthrow costs 7 and the target loses a chosen card; it cannot be answered", () => {
    const s = mk([[T, T], [I, C], [E, E]], { coins: [7, 2, 2] });
    const r = apply(s, 0, { type: "act", kind: "overthrow", target: 1 });
    expect(r.state.phase).toBe("lose");
    expect(r.state.players[0].coins).toBe(0);
    const r2 = apply(r.state, 1, { type: "lose", card: 1 });
    expect(r2.state.players[1].revealed).toEqual([C]);
    expect(r2.state.players[1].cards).toEqual([I]);
    expect(r2.state.turn).toBe(1);
    expect(r2.state.phase).toBe("action");
  });
  it("overthrow needs 7 coins", () => {
    const s = mk([[T, T], [I, I]], { coins: [6, 2] });
    expect(() => apply(s, 0, { type: "act", kind: "overthrow", target: 1 })).toThrow(/coins/);
  });
  it("is forced at 10 coins", () => {
    const s = mk([[T, T], [I, I]], { coins: [10, 2] });
    expect(() => apply(s, 0, { type: "act", kind: "income" })).toThrow(/must overthrow/);
    expect(() => apply(s, 0, { type: "act", kind: "tax" })).toThrow(RuleError);
    expect(legalActions(s, 0).every((a) => a.type === "act" && a.kind === "overthrow")).toBe(true);
    expect(viewFor(s, 0).mustOverthrow).toBe(true);
  });
  it("loses the only card automatically and eliminates (coins go back)", () => {
    const s = mk([[T, T], [I], [C, C]], { coins: [7, 5, 2], revealed: [[], [E], []] });
    const r = apply(s, 0, { type: "act", kind: "overthrow", target: 1 });
    expect(r.events.some((e) => e.type === "eliminated")).toBe(true);
    expect(r.state.players[1].coins).toBe(0);
    expect(r.state.turn).toBe(2);
  });
  it("cannot target yourself or a dead player", () => {
    const s = mk([[T, T], [I], [C, C]], { coins: [7, 2, 2], revealed: [[], [E], []] });
    expect(() => apply(s, 0, { type: "act", kind: "overthrow", target: 0 })).toThrow(/opponent/);
    const dead = apply(s, 0, { type: "act", kind: "overthrow", target: 1 }).state;
    expect(dead.players[1].cards.length).toBe(0);
  });
});

describe("foreign aid", () => {
  it("pays 2 when everyone allows (window closes early)", () => {
    let s = mk([[T, T], [I, I], [C, C]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    expect(s.phase).toBe("window");
    expect(s.pending!.stage).toBe("block");
    expect(s.pending!.eligible).toEqual([1, 2]);
    s = apply(s, 1, { type: "allow" }).state;
    expect(s.phase).toBe("window");
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.players[0].coins).toBe(4);
    expect(s.turn).toBe(1);
  });
  it("closes on timeout", () => {
    let s = mk([[T, T], [I, I], [C, C]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 99, { type: "windowTimeout" }).state;
    expect(s.players[0].coins).toBe(4);
    expect(s.phase).toBe("action");
  });
  it("a Treasurer block stops it when unchallenged", () => {
    let s = mk([[C, C], [T, I], [E, E]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    s = apply(s, 1, { type: "block", role: T }).state;
    expect(s.pending!.stage).toBe("challengeBlock");
    expect(s.pending!.eligible).toEqual([0, 2]);
    s = apply(s, 0, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.players[0].coins).toBe(2);
    expect(s.turn).toBe(1);
  });
  it("only the Treasurer role can block aid", () => {
    let s = mk([[C, C], [T, I], [E, E]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    expect(() => apply(s, 1, { type: "block", role: S })).toThrow(/cannot block/);
  });
  it("cannot be challenged", () => {
    let s = mk([[C, C], [T, I]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    expect(() => apply(s, 1, { type: "challenge" })).toThrow(RuleError);
  });
  it("a failed bluff block lets the aid through", () => {
    let s = mk([[C, C], [E, I], [E, S]]);
    s = apply(s, 0, { type: "act", kind: "aid" }).state;
    s = apply(s, 1, { type: "block", role: T }).state; // bluff
    s = apply(s, 0, { type: "challenge" }).state;
    expect(s.phase).toBe("lose");
    expect(s.pending!.loser).toBe(1);
    s = apply(s, 1, { type: "lose", card: 0 }).state;
    expect(s.players[0].coins).toBe(4);
    expect(s.turn).toBe(1);
  });
});

describe("tax", () => {
  it("pays 3 when nobody challenges", () => {
    let s = mk([[T, I], [C, C], [E, E]]);
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    expect(s.pending!.stage).toBe("challengeAction");
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.players[0].coins).toBe(5);
  });
  it("challenge, holder proves: challenger loses a card, claimer gets a replacement, deck stays the same size", () => {
    let s = mk([[T, I], [C, C], [E, E]]);
    const deckLen = s.deck.length;
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    let r = apply(s, 1, { type: "challenge" });
    expect(r.events.map((e) => e.type)).toContain("proven");
    s = r.state;
    expect(s.players[0].cards.length).toBe(2);
    expect(s.deck.length).toBe(deckLen);
    expect(total(s)).toBe(DECK_SIZE);
    expect(s.phase).toBe("lose");
    expect(s.pending!.loser).toBe(1);
    s = apply(s, 1, { type: "lose", card: 0 }).state;
    expect(s.players[0].coins).toBe(5); // action goes ahead
    expect(s.turn).toBe(1);
  });
  it("challenge, bluffer: loses a card and gets nothing", () => {
    let s = mk([[C, I], [E, E], [S, S]]);
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    const r = apply(s, 2, { type: "challenge" });
    expect(r.events.map((e) => e.type)).toContain("failed");
    s = r.state;
    expect(s.pending!.loser).toBe(0);
    s = apply(s, 0, { type: "lose", card: 1 }).state;
    expect(s.players[0].coins).toBe(2);
    expect(s.players[0].revealed).toEqual([I]);
    expect(s.turn).toBe(1);
  });
  it("the first challenge received wins; later ones are rejected", () => {
    let s = mk([[C, I], [E, E], [S, S]]);
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    s = apply(s, 1, { type: "challenge" }).state;
    expect(() => apply(s, 2, { type: "challenge" })).toThrow(RuleError);
  });
  it("a seat that already allowed cannot answer again", () => {
    let s = mk([[C, I], [E, E], [S, S]]);
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    expect(() => apply(s, 1, { type: "challenge" })).toThrow(/already/);
    expect(() => apply(s, 0, { type: "allow" })).toThrow(/cannot respond/);
  });
  it("a bluffer with one card who is challenged is eliminated and the action fails", () => {
    let s = mk([[C], [E, E], [S, S]], { revealed: [[I], [], []] });
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    const r = apply(s, 1, { type: "challenge" });
    expect(r.state.players[0].cards.length).toBe(0);
    expect(r.state.turn).toBe(1);
  });
});

describe("assassinate", () => {
  const start = (hands = [[I, T], [C, C], [E, E]], coins = [3, 2, 2]) => apply(mk(hands, { coins }), 0, { type: "act", kind: "assassinate", target: 1 }).state;
  it("pays 3 up front and needs 3", () => {
    expect(() => apply(mk([[I, T], [C, C]], { coins: [2, 2] }), 0, { type: "act", kind: "assassinate", target: 1 })).toThrow(/coins/);
    expect(start().players[0].coins).toBe(0);
  });
  it("succeeds when nobody challenges or blocks", () => {
    let s = start();
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.pending!.stage).toBe("block");
    expect(s.pending!.eligible).toEqual([1]);
    s = apply(s, 1, { type: "allow" }).state;
    expect(s.phase).toBe("lose");
    s = apply(s, 1, { type: "lose", card: 0 }).state;
    expect(s.players[1].cards.length).toBe(1);
  });
  it("only the target may block, with the Sentinel only", () => {
    let s = start();
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(() => apply(s, 2, { type: "block", role: S })).toThrow(/respond/);
    expect(() => apply(s, 1, { type: "block", role: T })).toThrow(/cannot block/);
  });
  it("coins stay paid when blocked", () => {
    let s = start([[I, T], [S, C], [E, E]]);
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    s = apply(s, 1, { type: "block", role: S }).state;
    s = apply(s, 0, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.players[0].coins).toBe(0);
    expect(s.players[1].cards.length).toBe(2);
    expect(s.turn).toBe(1);
  });
  it("a failed challenge of the assassin does not stop the target blocking", () => {
    let s = start([[I, T], [S, C], [E, E]]);
    s = apply(s, 2, { type: "challenge" }).state; // assassin proves
    s = apply(s, 2, { type: "lose", card: 0 }).state;
    expect(s.phase).toBe("window");
    expect(s.pending!.stage).toBe("block");
    s = apply(s, 1, { type: "block", role: S }).state;
    s = apply(s, 0, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.players[1].cards.length).toBe(2);
  });
  it("challenging the assassin wrongly as the target can cost both cards", () => {
    let s = start([[I, T], [C, E], [E, E]]);
    s = apply(s, 1, { type: "challenge" }).state; // proven
    s = apply(s, 1, { type: "lose", card: 0 }).state;
    s = apply(s, 1, { type: "allow" }).state; // no block
    expect(s.phase).toBe("action");
    expect(s.players[1].cards.length).toBe(0); // second card auto-lost
  });
  it("a bluffing assassin who is challenged gets the 3 coins back", () => {
    let s = start([[C, T], [S, C], [E, E]]);
    s = apply(s, 2, { type: "challenge" }).state;
    expect(s.players[0].coins).toBe(3);
    expect(s.pending!.loser).toBe(0);
  });
  it("losing a challenge on a bluffed Sentinel block lets the assassination land", () => {
    let s = start([[I, T], [C, E], [E, E]]);
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    s = apply(s, 1, { type: "block", role: S }).state; // bluff
    s = apply(s, 0, { type: "challenge" }).state;
    expect(s.pending!.loser).toBe(1);
    s = apply(s, 1, { type: "lose", card: 0 }).state; // block fails -> assassination: second card
    expect(s.players[1].cards.length).toBe(0);
    expect(s.phase).toBe("action");
    expect(s.turn).toBe(2);
  });
  it("a true Sentinel block that is challenged: challenger loses; assassination stays blocked", () => {
    let s = start([[I, T], [S, E], [E, E]]);
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    s = apply(s, 1, { type: "block", role: S }).state;
    s = apply(s, 0, { type: "challenge" }).state;
    expect(s.pending!.loser).toBe(0);
    s = apply(s, 0, { type: "lose", card: 0 }).state;
    expect(s.players[1].cards.length).toBe(2);
    expect(s.players[0].cards.length).toBe(1);
    expect(s.turn).toBe(1);
    expect(total(s)).toBe(DECK_SIZE);
  });
});

describe("steal", () => {
  it("takes up to 2 coins", () => {
    let s = mk([[C, T], [E, E], [S, S]], { coins: [2, 1, 2] });
    s = apply(s, 0, { type: "act", kind: "steal", target: 1 }).state;
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    expect(s.players[0].coins).toBe(3);
    expect(s.players[1].coins).toBe(0);
  });
  it("can be blocked by the Corsair or the Envoy but not the Treasurer", () => {
    for (const role of [C, E]) {
      let s = mk([[C, T], [role, E], [S, S]]);
      s = apply(s, 0, { type: "act", kind: "steal", target: 1 }).state;
      s = apply(s, 1, { type: "allow" }).state;
      s = apply(s, 2, { type: "allow" }).state;
      expect(() => apply(s, 1, { type: "block", role: T })).toThrow(/cannot block/);
      s = apply(s, 1, { type: "block", role }).state;
      s = apply(s, 0, { type: "allow" }).state;
      s = apply(s, 2, { type: "allow" }).state;
      expect(s.players[0].coins).toBe(2);
      expect(s.players[1].coins).toBe(2);
    }
  });
});

describe("exchange", () => {
  it("draws two, keeps as many as the hand, returns the rest", () => {
    let s = mk([[E, T], [C, C], [S, S]], { deck: [I, I] });
    s = apply(s, 0, { type: "act", kind: "exchange" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    s = apply(s, 2, { type: "allow" }).state;
    expect(s.phase).toBe("exchange");
    expect(s.pending!.drawn).toEqual([I, I]);
    expect(viewFor(s, 0).exchangeCards).toEqual([E, T, I, I]);
    expect(viewFor(s, 1).exchangeCards).toBeNull();
    expect(legalActions(s, 0).length).toBe(6);
    expect(() => apply(s, 0, { type: "keep", keep: [0] })).toThrow(/Keep exactly/);
    expect(() => apply(s, 1, { type: "keep", keep: [0, 1] })).toThrow(RuleError);
    s = apply(s, 0, { type: "keep", keep: [2, 3] }).state;
    expect(s.players[0].cards).toEqual([I, I]);
    expect(s.turn).toBe(1);
    expect(total(s)).toBe(DECK_SIZE);
  });
  it("a one-card player keeps one", () => {
    let s = mk([[E], [C, C]], { deck: [I, T], revealed: [[T], []] });
    s = apply(s, 0, { type: "act", kind: "exchange" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    expect(legalActions(s, 0).length).toBe(3);
    s = apply(s, 0, { type: "keep", keep: [1] }).state;
    expect(s.players[0].cards).toEqual([I]);
  });
  it("hides drawn cards from everyone but the actor", () => {
    let s = mk([[E, T], [C, C]], { deck: [I, S] });
    s = apply(s, 0, { type: "act", kind: "exchange" }).state;
    s = apply(s, 1, { type: "allow" }).state;
    expect(JSON.stringify(viewFor(s, 1))).not.toContain('"exchangeCards":[');
    expect(viewFor(s, 0).deckCount).toBe(s.deck.length + 2);
  });
});

describe("elimination and winning", () => {
  it("the last player standing wins", () => {
    let s = mk([[T, T], [I]], { coins: [7, 2], revealed: [[], [C]] });
    const r = apply(s, 0, { type: "act", kind: "overthrow", target: 1 });
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.winner).toBe(0);
    expect(r.events.some((e) => e.type === "gameOver")).toBe(true);
    expect(() => apply(r.state, 0, { type: "act", kind: "income" })).toThrow(RuleError);
  });
  it("a challenge can end the game", () => {
    let s = mk([[C], [E]], { revealed: [[I], [T]] });
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    s = apply(s, 1, { type: "challenge" }).state;
    expect(s.phase).toBe("gameOver");
    expect(s.winner).toBe(1);
  });
  it("eliminated players are skipped and cannot respond", () => {
    let s = mk([[T, T], [I], [C, C]], { coins: [2, 2, 2], revealed: [[], [E], []], turn: 0 });
    s = apply(s, 0, { type: "act", kind: "income" }).state;
    expect(s.turn).toBe(1);
    s = mk([[T, T], [], [C, C]], { revealed: [[], [E, E], []] });
    s = apply(s, 0, { type: "act", kind: "income" }).state;
    expect(s.turn).toBe(2);
    s = apply(s, 2, { type: "act", kind: "tax" }).state;
    expect(s.pending!.eligible).toEqual([0]);
  });
});

describe("views and immutability", () => {
  it("hides other players' cards and the deck", () => {
    const { state } = newGame({ numPlayers: 4, seed: 9 });
    const v = viewFor(state, 2);
    expect(v.seats[2].hand).toEqual(state.players[2].cards);
    for (const i of [0, 1, 3]) expect(v.seats[i].hand).toBeNull();
    expect(v.deckCount).toBe(state.deck.length);
    expect(JSON.stringify(v)).not.toContain('"deck"');
    const spec = viewFor(state, null);
    expect(spec.seats.every((x) => x.hand === null)).toBe(true);
    expect(legalActions(state, 3)).toEqual([]);
  });
  it("does not mutate the input state", () => {
    const s = mk([[T, I], [C, C], [E, E]]);
    const before = JSON.stringify(s);
    apply(s, 0, { type: "act", kind: "tax" });
    apply(s, 0, { type: "act", kind: "income" });
    expect(JSON.stringify(s)).toBe(before);
  });
  it("public events never leak hidden cards", () => {
    let s = mk([[E, T], [C, C]], { deck: [I, S] });
    const r = apply(s, 0, { type: "act", kind: "exchange" });
    const r2 = apply(r.state, 1, { type: "allow" });
    expect(JSON.stringify(r2.events)).not.toMatch(/drawn/);
  });
  it("isLegal agrees with apply", () => {
    const s = mk([[T, I], [C, C]]);
    expect(isLegal(s, 0, { type: "act", kind: "tax" })).toBe(true);
    expect(isLegal(s, 1, { type: "act", kind: "tax" })).toBe(false);
    expect(isLegal(s, 0, { type: "act", kind: "overthrow", target: 1 })).toBe(false);
  });
  it("legalActions in a window", () => {
    let s = mk([[T, I], [C, C], [E, E]]);
    s = apply(s, 0, { type: "act", kind: "tax" }).state;
    expect(legalActions(s, 1).map((a) => a.type).sort()).toEqual(["allow", "challenge"]);
    expect(legalActions(s, 0)).toEqual([]);
    s = apply(s, 1, { type: "allow" }).state;
    expect(legalActions(s, 1)).toEqual([]);
  });
});
