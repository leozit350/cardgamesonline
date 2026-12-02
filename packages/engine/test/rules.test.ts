import type { PlayerCount } from "../src/playerCounts";
import { describe, expect, it } from "vitest";
import {
  applyAction, beats, classifyShow, createGame, isLegal, legalActions, makeDeck, startNextRound, totals, viewFor, RuleError, topValue, mulberry32,
} from "../src";
import { setupPlay, tops } from "./helpers";

describe("deck", () => {
  it("has 45 unique cards", () => {
    const d = makeDeck();
    expect(d.length).toBe(45);
    expect(new Set(d.map((c) => `${c.a}-${c.b}`)).size).toBe(45);
    expect(d.every((c) => c.a < c.b)).toBe(true);
  });
  it.each([[3, 12], [4, 11], [5, 9]] as const)("deals for %i players", (n, per) => {
    const { state } = createGame({ numPlayers: n, seed: 7 });
    expect(state.players.every((p) => p.hand.length === per)).toBe(true);
    const all = state.players.flatMap((p) => p.hand.map((h) => h.card));
    expect(new Set(all.map((c) => c.id)).size).toBe(n * per);
    if (n === 3) expect(all.some((c) => c.b === 10)).toBe(false);
    if (n === 4) expect(all.some((c) => c.a === 9 && c.b === 10)).toBe(false);
    expect(state.phase).toBe("flip");
    expect(state.totalRounds).toBe(n);
  });
  it("is deterministic from seed", () => {
    const a = createGame({ numPlayers: 4, seed: 99 }).state;
    const b = createGame({ numPlayers: 4, seed: 99 }).state;
    expect(a).toEqual(b);
    expect(createGame({ numPlayers: 4, seed: 100 }).state).not.toEqual(a);
  });
});

describe("classify / beats", () => {
  it("classifies", () => {
    expect(classifyShow(tops(4))).toBe("set");
    expect(classifyShow(tops(4, 4))).toBe("set");
    expect(classifyShow(tops(3, 4, 5))).toBe("run");
    expect(classifyShow(tops(7, 6, 5))).toBe("run");
    expect(classifyShow(tops(3, 5))).toBeNull();
    expect(classifyShow(tops(3, 4, 3))).toBeNull();
    expect(classifyShow([])).toBeNull();
  });
  it("strength", () => {
    expect(beats(tops(2), null)).toBe(true);
    expect(beats(tops(5), tops(4))).toBe(true);
    expect(beats(tops(4), tops(4))).toBe(false); // tie
    expect(beats(tops(3, 3), tops(9))).toBe(true); // more cards
    expect(beats(tops(9), tops(1, 1))).toBe(false);
    expect(beats(tops(2, 2), tops(8, 9))).toBe(true); // set beats run
    expect(beats(tops(8, 9), tops(2, 2))).toBe(false);
    expect(beats(tops(3, 4, 5), tops(2, 3, 4))).toBe(true);
    expect(beats(tops(5, 4, 3), tops(3, 4, 5))).toBe(false); // tie, direction irrelevant
    expect(beats(tops(5, 4, 3), tops(2, 3, 4))).toBe(true);
    expect(beats(tops(3, 5), tops(1))).toBe(false); // invalid
  });
});

function fresh(n: PlayerCount = 3) {
  return createGame({ numPlayers: n, seed: 1 }).state;
}

describe("flip phase", () => {
  it("flips and reverses; turn starts after all decided", () => {
    let s = fresh();
    const before = s.players[1].hand;
    s.players[1].handPublic[0] = true;
    let r = applyAction(s, 1, { type: "flipHand", flip: true });
    const after = r.state.players[1].hand;
    expect(after.length).toBe(before.length);
    after.forEach((h, i) => {
      const o = before[before.length - 1 - i];
      expect(h.card.id).toBe(o.card.id);
      expect(h.flipped).toBe(!o.flipped);
      expect(topValue(h)).toBe(topValue(o) === o.card.a ? o.card.b : o.card.a);
    });
    expect(r.state.players[1].handPublic[before.length - 1]).toBe(true);
    expect(() => applyAction(r.state, 1, { type: "flipHand", flip: false })).toThrow(RuleError);
    r = applyAction(r.state, 0, { type: "flipHand", flip: false });
    expect(r.state.phase).toBe("flip");
    r = applyAction(r.state, 2, { type: "flipHand", flip: false });
    expect(r.state.phase).toBe("play");
    expect(r.state.turn).toBe(0);
    expect(() => applyAction(fresh(), 0, { type: "show", start: 0, end: 0 })).toThrow(RuleError);
  });
});

describe("play", () => {
  const codeOf = (f: () => void) => {
    try { f(); } catch (e) { return (e as RuleError).code; }
    return null;
  };
  it("show captures, validates", () => {
    const s = setupPlay(fresh(), [tops(1, 5, 5, 9), tops(6, 7), tops(2, 2, 3)], 0);
    expect(codeOf(() => applyAction(s, 1, { type: "show", start: 0, end: 0 }))).toBe("not_your_turn");
    expect(codeOf(() => applyAction(s, 0, { type: "show", start: 0, end: 5 }))).toBe("bad_index");
    expect(codeOf(() => applyAction(s, 0, { type: "show", start: 0, end: 1 }))).toBe("invalid_show");
    expect(codeOf(() => applyAction(s, 0, { type: "scout", fromEnd: "left", flip: false, insertAt: 0 }))).toBe("cannot_scout");
    const copy = JSON.stringify(s);
    const r1 = applyAction(s, 0, { type: "show", start: 1, end: 2 });
    expect(JSON.stringify(s)).toBe(copy); // immutable
    expect(r1.state.players[0].hand.length).toBe(2);
    expect(r1.state.active?.owner).toBe(0);
    expect(r1.state.turn).toBe(1);
    expect(r1.events[0]).toMatchObject({ type: "show", start: 1, end: 2, kind: "set", captured: 0, previousOwner: null });
    expect(codeOf(() => applyAction(r1.state, 1, { type: "show", start: 0, end: 1 }))).toBe("does_not_beat"); // run 6,7 < set 5,5
  });
  it("scout awards token, handPublic, keeps owner", () => {
    const s = setupPlay(fresh(), [tops(1, 5, 5, 9), tops(6, 7), tops(2, 2, 3)], 0);
    const a = applyAction(s, 0, { type: "show", start: 1, end: 2 }).state;
    const r = applyAction(a, 1, { type: "scout", fromEnd: "right", flip: true, insertAt: 1 });
    const st = r.state;
    expect(st.players[0].scoutTokens).toBe(1);
    expect(st.players[1].hand.length).toBe(3);
    expect(st.players[1].handPublic).toEqual([false, true, false]);
    expect(st.players[1].hand[1].flipped).toBe(true);
    expect(st.active?.cards.length).toBe(1);
    expect(st.active?.owner).toBe(0);
    expect(r.events[0]).toMatchObject({ type: "scout", seat: 1, fromOwner: 0, fromEnd: "right", insertAt: 1, flipped: true });
    expect(st.turn).toBe(2);
    // opponent view shows public card only
    const v = viewFor(st, 0);
    expect(v.seats[1].hand).toBeNull();
    expect(v.seats[1].opponentSlots?.map((x) => x.known !== null)).toEqual([false, true, false]);
    expect(v.seats[0].hand?.length).toBe(2);
    expect(viewFor(st, null).seats.every((x) => x.hand === null)).toBe(true);
  });
  it("round ends unbeaten and scores", () => {
    const s = setupPlay(fresh(), [tops(1, 5, 5, 9), tops(6, 7), tops(2, 2, 3)], 0);
    let st = applyAction(s, 0, { type: "show", start: 1, end: 2 }).state;
    st = applyAction(st, 1, { type: "scout", fromEnd: "left", flip: false, insertAt: 0 }).state;
    const r = applyAction(st, 2, { type: "scout", fromEnd: "left", flip: false, insertAt: 3 });
    expect(r.state.phase).toBe("roundEnd");
    expect(r.state.roundEnder).toBe(0);
    const ev = r.events.find((e) => e.type === "roundEnd");
    expect(ev).toMatchObject({ reason: "unbeaten", ender: 0 });
    // seat0: tokens 2, hand 2 but exempt -> 2 ; seat1: 3 cards -> -3; seat2: 4 cards -> -4
    expect(r.state.players.map((p) => p.roundScores[0])).toEqual([2, -3, -4]);
    expect(totals(r.state)).toEqual([2, -3, -4]);
    const n = startNextRound(r.state);
    expect(n.state.round).toBe(1);
    expect(n.state.phase).toBe("flip");
    expect(n.state.startSeat).toBe(1);
    expect(n.state.players[0].roundScores).toEqual([2]);
    expect(n.state.players[0].captured).toBe(0);
    expect(n.events[0].type).toBe("roundStart");
    expect(() => startNextRound(fresh())).toThrow(RuleError);
  });
  it("round ends on empty hand; ender exempt; capture counted", () => {
    const s = setupPlay(fresh(), [tops(3, 4), tops(5), tops(6, 6, 6)], 0);
    let st = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state; // 3
    st = applyAction(st, 1, { type: "show", start: 0, end: 0 }).state; // 5 captures 1
    expect(st.players[1].captured).toBe(1);
    expect(st.players[1].hand.length).toBe(0);
    expect(st.phase).toBe("roundEnd");
    expect(st.roundEnder).toBe(1);
    expect(st.players.map((p) => p.roundScores[0])).toEqual([-1, 1, -3]);
  });
  it("scout & show", () => {
    const s = setupPlay(fresh(), [tops(1, 5, 5, 9), tops(6, 7, 8), tops(2, 2, 3)], 0);
    let st = applyAction(s, 0, { type: "show", start: 0, end: 0 }).state; // 1
    // seat1 scouts the 1... then shows 7-8? must beat remaining (empty) -> any. insert 1 at 3 -> [6,7,8,1]; show 0..2 run
    expect(isLegal(st, 1, { type: "scoutShow", fromEnd: "left", flip: false, insertAt: 3, start: 0, end: 2 })).toBe(true);
    const r = applyAction(st, 1, { type: "scoutShow", fromEnd: "left", flip: false, insertAt: 3, start: 0, end: 2 });
    expect(r.state.players[1].scoutShowAvailable).toBe(false);
    expect(r.state.players[0].scoutTokens).toBe(1);
    expect(r.state.active).toMatchObject({ owner: 1, kind: "run" });
    expect(r.state.players[1].hand.length).toBe(1);
    expect(r.events.map((e) => e.type)).toEqual(["scout", "show"]);
    expect(r.events[0]).toMatchObject({ usedScoutShow: true });
    // illegal show part -> whole action illegal; indices refer to the post-insertion hand
    expect(isLegal(st, 1, { type: "scoutShow", fromEnd: "left", flip: false, insertAt: 0, start: 0, end: 3 })).toBe(false);
    // used flag
    const st2 = JSON.parse(JSON.stringify(st));
    st2.players[1].scoutShowAvailable = false;
    expect(() => applyAction(st2, 1, { type: "scoutShow", fromEnd: "left", flip: false, insertAt: 3, start: 0, end: 2 })).toThrow(/Scout & Show/);
  });
  it("legalActions are all legal; flip actions", () => {
    const s = setupPlay(fresh(), [tops(1, 5, 5, 9), tops(6, 7, 8), tops(2, 2, 3)], 0);
    let st = applyAction(s, 0, { type: "show", start: 1, end: 2 }).state;
    const acts = legalActions(st, 1);
    expect(acts.length).toBeGreaterThan(0);
    expect(acts.every((a) => isLegal(st, 1, a))).toBe(true);
    expect(acts.some((a) => a.type === "scoutShow")).toBe(true);
    expect(legalActions(st, 2)).toEqual([]);
    expect(legalActions(fresh(), 0).length).toBe(2);
  });
  it("random legal play runs to gameOver", () => {
    const rnd = mulberry32(5);
    for (const n of [3, 4, 5] as const) {
      let st = createGame({ numPlayers: n, seed: 11 }).state;
      let steps = 0;
      while (st.phase !== "gameOver" && steps++ < 20000) {
        if (st.phase === "roundEnd") { st = startNextRound(st).state; continue; }
        const seat = st.phase === "flip" ? st.players.findIndex((p) => !p.flipDecided) : st.turn;
        const acts = legalActions(st, seat);
        // bias toward shows so rounds end
        const shows = acts.filter((x) => x.type === "show");
        const pool = shows.length && rnd() < 0.7 ? shows : acts;
        st = applyAction(st, seat, pool[Math.floor(rnd() * pool.length)]).state;
      }
      expect(st.phase).toBe("gameOver");
      expect(st.round).toBe(n - 1);
      expect(st.players.every((p) => p.roundScores.length === n)).toBe(true);
    }
  });
});
