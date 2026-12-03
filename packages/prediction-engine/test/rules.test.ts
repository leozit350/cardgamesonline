import { describe, expect, it } from "vitest";
import { apply, isLegal, legalActions, newGame, nextRound, viewFor, RuleError, SUPPORTED_PLAYER_COUNTS, PLAYER_COUNT_RULES, TRUMP_ORDER, ROUNDS, type Action, type GameState, type PlayerCount } from "../src";
import { ECHO, DRIFTER, TITAN, WISP, c, fresh, playState, run } from "./helpers";

const winnerOf = (s: GameState): number => s.tricksWon.indexOf(1);

/** One trick, one card each; returns the winning seat. */
function trick(trump: number, plays: [number, number, number?][], leader = 0): number {
  const n = plays.length;
  const hands = Array.from({ length: n }, () => [] as number[]);
  for (const [seat, card] of plays) hands[seat].push(card);
  const s = run(playState({ hands, trump, leader }), plays);
  expect(s.phase).toBe("roundEnd");
  return winnerOf(s);
}

describe("setup", () => {
  it("deals the right number of distinct cards for every player count", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      const s = fresh(n, 3);
      const all = s.hands.flat();
      expect(s.hands.length).toBe(n);
      for (const h of s.hands) expect(h.length).toBe(PLAYER_COUNT_RULES[n].dealSize);
      expect(new Set(all).size).toBe(all.length);
      expect(s.trump).toBe(TRUMP_ORDER[0]);
      expect(s.phase).toBe("bet");
    }
  });
  it("table of counts: bet cards and bonus", () => {
    expect(PLAYER_COUNT_RULES[2]).toEqual({ dealSize: 17, betCards: 4, bonus: 6 });
    expect(PLAYER_COUNT_RULES[3]).toEqual({ dealSize: 17, betCards: 3, bonus: 5 });
    expect(PLAYER_COUNT_RULES[4]).toEqual({ dealSize: 15, betCards: 3, bonus: 5 });
    expect(PLAYER_COUNT_RULES[5]).toEqual({ dealSize: 12, betCards: 2, bonus: 4 });
    expect(PLAYER_COUNT_RULES[6]).toEqual({ dealSize: 10, betCards: 2, bonus: 3 });
    expect(ROUNDS).toBe(8);
    expect([...TRUMP_ORDER]).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
  });
  it("rejects unsupported counts", () => {
    expect(() => newGame({ numPlayers: 7 as PlayerCount, seed: 1 })).toThrow(RuleError);
    expect(() => newGame({ numPlayers: 1 as PlayerCount, seed: 1 })).toThrow(RuleError);
  });
  it("is deterministic per seed", () => {
    expect(fresh(4, 9).hands).toEqual(fresh(4, 9).hands);
    expect(fresh(4, 9).hands).not.toEqual(fresh(4, 10).hands);
  });
});

describe("betting", () => {
  function betAll(s: GameState): GameState {
    let st = s;
    while (st.phase === "bet") {
      const a = legalActions(st, st.turn)[0];
      st = apply(st, st.turn, a).state;
    }
    return st;
  }
  it("bet value is the sum of suit values and the cards leave the hand", () => {
    const s = fresh(4, 2);
    const seat = s.turn;
    const suited = s.hands[seat].filter((x) => x < 56);
    const cards = suited.slice(0, 3);
    const r = apply(s, seat, { type: "bet", cards });
    const expected = cards.reduce((t, x) => t + Math.floor(x / 14), 0);
    expect(r.state.bets[seat]).toBe(expected);
    expect(r.state.hands[seat].length).toBe(12);
    for (const x of cards) expect(r.state.hands[seat]).not.toContain(x);
    expect(r.events[0]).toMatchObject({ type: "bet", seat, count: 3 });
  });
  it("requires exactly the right number of suited cards from your hand, in turn", () => {
    const s = fresh(4, 2);
    const seat = s.turn;
    const h = s.hands[seat];
    const suited = h.filter((x) => x < 56);
    const bad = (a: Action, who = seat) => expect(() => apply(s, who, a)).toThrow(RuleError);
    bad({ type: "bet", cards: suited.slice(0, 2) });
    bad({ type: "bet", cards: suited.slice(0, 4) });
    bad({ type: "bet", cards: [suited[0], suited[0], suited[1]] });
    bad({ type: "bet", cards: [...suited.slice(0, 2), s.hands[(seat + 1) % 4][0]] });
    bad({ type: "bet", cards: suited.slice(0, 3) }, (seat + 1) % 4);
    bad({ type: "play", card: h[0] });
    const withSpecial = [...suited.slice(0, 2), 56];
    s.hands[seat] = [...h, 56]; // (mutates the local copy only to give a special)
    expect(() => apply(s, seat, { type: "bet", cards: withSpecial })).toThrow(RuleError);
  });
  it("legalActions enumerates every combination and all are legal", () => {
    const s = fresh(5, 4);
    const acts = legalActions(s, s.turn);
    const suited = s.hands[s.turn].filter((x) => x < 56).length;
    expect(acts.length).toBe((suited * (suited - 1)) / 2);
    expect(acts.every((a) => isLegal(s, s.turn, a))).toBe(true);
    expect(legalActions(s, (s.turn + 1) % 5)).toEqual([]);
  });
  it("round 1 is fully concealed: nobody's bet is ever public until the round ends", () => {
    let s = fresh(4, 6);
    expect(s.leaders).toEqual([]);
    while (s.phase === "bet") {
      s = apply(s, s.turn, legalActions(s, s.turn)[0]).state;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) expect(viewFor(s, i).seats[j].bet).toBeNull();
    }
    expect(s.phase).toBe("play");
  });
  it("later rounds: leaders bet first and reveal together, the rest stay hidden", () => {
    let s = fresh(4, 8);
    // fake a finished round 1: seats 1 and 3 tie for the lead
    s.phase = "roundEnd";
    s.scores = [3, 9, 4, 9];
    s.lastRound = { round: 0, trump: 0, rows: [], scores: s.scores };
    s = nextRound(s).state;
    expect(s.round).toBe(1);
    expect(s.leaders).toEqual([1, 3]);
    expect(s.betOrder.slice(0, 2).sort()).toEqual([1, 3]);
    const events = [] as ReturnType<typeof apply>["events"];
    const order: number[] = [];
    while (s.phase === "bet") {
      order.push(s.turn);
      const before = s;
      const r = apply(s, s.turn, legalActions(s, s.turn)[0]);
      s = r.state;
      events.push(...r.events);
      if (order.length === 1) {
        // first leader has bet: still hidden to everyone else
        expect(viewFor(s, 0).seats[before.turn].bet).toBeNull();
      }
      if (order.length === 2) {
        expect(r.events.some((e) => e.type === "reveal")).toBe(true);
        for (const seat of [1, 3]) expect(viewFor(s, 0).seats[seat].bet).toBe(s.bets[seat]);
      }
    }
    expect(new Set(order.slice(0, 2))).toEqual(new Set([1, 3]));
    expect(events.filter((e) => e.type === "reveal").length).toBe(1);
    // non-leader bets are hidden from the others but known to their owner
    expect(viewFor(s, 1).seats[0].bet).toBeNull();
    expect(viewFor(s, 0).seats[0].bet).toBe(s.bets[0]);
    expect(viewFor(s, 0).seats[0].betCards).toEqual(s.betCards[0]);
    expect(viewFor(s, 1).seats[0].betCards).toBeNull();
    expect(viewFor(s, null).seats[2].bet).toBeNull();
  });
  it("the last round is concealed again", () => {
    let s = fresh(3, 2);
    s.round = ROUNDS - 2;
    s.phase = "roundEnd";
    s.scores = [5, 1, 2];
    s.lastRound = { round: s.round, trump: 0, rows: [], scores: s.scores };
    s = nextRound(s).state;
    expect(s.round).toBe(ROUNDS - 1);
    expect(s.leaders).toEqual([]);
    expect(s.trump).toBe(TRUMP_ORDER[ROUNDS - 1]);
  });
  it("after the last bet the seat left of the dealer leads", () => {
    const s = betAll(fresh(5, 3));
    expect(s.phase).toBe("play");
    expect(s.turn).toBe((s.dealer + 1) % 5);
    expect(s.trick).toMatchObject({ leader: s.turn, plays: [] });
    expect(s.hands.every((h) => h.length === 10)).toBe(true);
  });
  it("the dealer rotates and the trump follows the wheel", () => {
    let s = fresh(4, 1);
    const dealer0 = s.dealer;
    s.phase = "roundEnd";
    s.lastRound = { round: 0, trump: 0, rows: [], scores: s.scores };
    s = nextRound(s).state;
    expect(s.dealer).toBe((dealer0 + 1) % 4);
    expect(s.trump).toBe(1);
  });
  it("nextRound only between rounds", () => {
    expect(() => nextRound(fresh(3))).toThrow(RuleError);
  });
});

describe("following suit", () => {
  const hands = [[c(1, 5), c(2, 3)], [c(1, 2), c(2, 9)], [c(2, 1), c(3, 1)]];
  it("must follow the lead suit when able; any card when void", () => {
    let s = playState({ hands, trump: 3, leader: 0 });
    s = run(s, [[0, c(1, 5)]]);
    expect(isLegal(s, 1, { type: "play", card: c(2, 9) })).toBe(false);
    expect(isLegal(s, 1, { type: "play", card: c(1, 2) })).toBe(true);
    s = run(s, [[1, c(1, 2)]]);
    expect(isLegal(s, 2, { type: "play", card: c(2, 1) })).toBe(true); // void in suit 1: anything
    expect(isLegal(s, 2, { type: "play", card: c(3, 1) })).toBe(true);
  });
  it("a special card may always be played instead of following", () => {
    const hs = [[c(1, 5), c(0, 1)], [c(1, 2), WISP], [c(1, 1), ECHO]];
    let s = playState({ hands: hs, trump: 3 });
    s = run(s, [[0, c(1, 5)]]);
    expect(isLegal(s, 1, { type: "play", card: WISP })).toBe(true);
    s = run(s, [[1, WISP]]);
    expect(isLegal(s, 2, { type: "play", card: ECHO })).toBe(true);
    expect(isLegal(s, 2, { type: "play", card: c(1, 1) })).toBe(true);
  });
  it("records who could not follow", () => {
    let s = playState({ hands, trump: 3 });
    s = run(s, [[0, c(1, 5)], [1, c(1, 2)], [2, c(2, 1)]]);
    expect(s.voids[2][1]).toBe(true);
    expect(s.voids[1][1]).toBe(false);
  });
  it("the Echo cannot lead; Wisp and Drifter need an announced suit; Drifter cannot announce trump", () => {
    const s = playState({ hands: [[ECHO, c(0, 1)], [WISP, DRIFTER], [c(0, 2), c(0, 3)]], trump: 2 });
    expect(isLegal(s, 0, { type: "play", card: ECHO })).toBe(false);
    expect(legalActions(s, 0).map((a) => (a as { card: number }).card)).toEqual([c(0, 1)]);
    const s2 = playState({ hands: [[WISP, DRIFTER], [c(0, 2), c(0, 3)], [c(0, 4), c(0, 5)]], trump: 2 });
    expect(isLegal(s2, 0, { type: "play", card: WISP })).toBe(false);
    expect(isLegal(s2, 0, { type: "play", card: WISP, suit: 2 })).toBe(true); // Wisp may name trump
    expect(isLegal(s2, 0, { type: "play", card: DRIFTER, suit: 2 })).toBe(false);
    expect(isLegal(s2, 0, { type: "play", card: DRIFTER, suit: 1 })).toBe(true);
    expect(isLegal(s2, 0, { type: "play", card: DRIFTER, suit: 7 })).toBe(false);
    expect(legalActions(s2, 0).length).toBe(4 + 3);
  });
  it("a Titan lead makes trump the lead suit", () => {
    const s = playState({ hands: [[TITAN, c(0, 1)], [c(2, 1), c(3, 4)], [c(2, 2), c(0, 2)]], trump: 2 });
    const s1 = run(s, [[0, TITAN]]);
    expect(s1.trick!.leadSuit).toBe(2);
    expect(isLegal(s1, 1, { type: "play", card: c(3, 4) })).toBe(false);
    expect(isLegal(s1, 1, { type: "play", card: c(2, 1) })).toBe(true);
  });
  it("an announced suit must be followed", () => {
    const s = playState({ hands: [[WISP, c(0, 1)], [c(1, 9), c(0, 9)], [c(2, 1), c(0, 2)]], trump: 3 });
    const s1 = run(s, [[0, WISP, 1]]);
    expect(s1.trick!.leadSuit).toBe(1);
    expect(isLegal(s1, 1, { type: "play", card: c(0, 9) })).toBe(false);
  });
});

describe("who wins a trick", () => {
  it("highest card of the lead suit wins when there is no trump", () => {
    expect(trick(3, [[0, c(1, 5)], [1, c(1, 12)], [2, c(2, 14)]])).toBe(1);
  });
  it("trump beats the lead suit; the highest trump wins", () => {
    expect(trick(3, [[0, c(1, 14)], [1, c(3, 2)], [2, c(2, 14)]])).toBe(1);
    expect(trick(3, [[0, c(1, 14)], [1, c(3, 2)], [2, c(3, 9)]])).toBe(2);
  });
  it("the Titan is the highest trump", () => {
    expect(trick(3, [[0, c(3, 14)], [1, TITAN], [2, c(1, 2)]])).toBe(1);
    expect(trick(3, [[0, TITAN], [1, c(3, 14)], [2, c(3, 13)]])).toBe(0);
  });
  it("the Drifter beats the lead suit but loses to any trump", () => {
    expect(trick(3, [[0, c(1, 14)], [1, DRIFTER], [2, c(2, 3)]])).toBe(1);
    expect(trick(3, [[0, c(1, 14)], [1, DRIFTER], [2, c(3, 1)]])).toBe(2);
    expect(trick(3, [[0, DRIFTER, 1], [1, c(1, 14)], [2, c(2, 3)]])).toBe(0);
    expect(trick(3, [[0, DRIFTER, 1], [1, c(3, 1)], [2, c(1, 14)]])).toBe(1);
  });
  it("the Wisp is the lowest lead-suit card but beats off-suit cards", () => {
    expect(trick(3, [[0, WISP, 1], [1, c(1, 1)], [2, c(2, 14)]])).toBe(1);
    expect(trick(3, [[0, WISP, 1], [1, c(2, 14)], [2, c(0, 14)]])).toBe(0);
    expect(trick(3, [[0, c(1, 4)], [1, WISP], [2, c(2, 14)]])).toBe(0);
    // announcing trump: the Wisp is the lowest trump, still beaten by any other trump
    expect(trick(3, [[0, WISP, 3], [1, c(3, 1)], [2, c(1, 14)]])).toBe(1);
    expect(trick(3, [[0, WISP, 3], [1, c(1, 14)], [2, c(2, 14)]])).toBe(0);
  });
  it("the Echo copies the card played just before it, half a rank higher", () => {
    expect(trick(3, [[0, c(1, 8)], [1, ECHO], [2, c(1, 9)]])).toBe(2);
    expect(trick(3, [[0, c(1, 8)], [1, ECHO], [2, c(1, 5)]])).toBe(1);
    expect(trick(3, [[0, c(1, 14)], [1, c(1, 9)], [2, ECHO]])).toBe(0); // copies the 9 only
    expect(trick(3, [[0, c(1, 14)], [1, ECHO], [2, c(1, 2)]])).toBe(1);
    expect(trick(3, [[0, c(1, 8)], [1, c(1, 14)], [2, ECHO]])).toBe(2);
    // behind a trump it is a trump
    expect(trick(3, [[0, c(1, 8)], [1, c(3, 5)], [2, ECHO]])).toBe(2);
    // behind an off-suit card it cannot win
    expect(trick(3, [[0, c(1, 8)], [1, c(2, 14)], [2, ECHO]])).toBe(0);
  });
  it("the Echo beats the other specials played right before it", () => {
    expect(trick(3, [[0, c(1, 5)], [1, TITAN], [2, ECHO]])).toBe(2);
    expect(trick(3, [[0, c(1, 5)], [1, DRIFTER], [2, ECHO]])).toBe(2);
    expect(trick(3, [[0, DRIFTER, 1], [1, ECHO], [2, c(1, 14)]])).toBe(1);
    expect(trick(3, [[0, c(1, 5)], [1, WISP], [2, ECHO]])).toBe(0); // 0.5 over the Wisp is still below the 5
    expect(trick(3, [[0, WISP, 1], [1, ECHO], [2, c(2, 2)]])).toBe(1);
  });
  it("a Drifter-copying Echo still loses to trump", () => {
    expect(trick(3, [[0, c(1, 5)], [1, DRIFTER], [2, ECHO], [3, c(3, 1)]].map((x) => x as [number, number]))).toBe(3);
  });
  it("the winner takes the trick and leads the next one", () => {
    const hands = [[c(1, 5), c(0, 2)], [c(1, 9), c(0, 7)], [c(1, 1), c(0, 9)]];
    let s = playState({ hands, trump: 3 });
    s = run(s, [[0, c(1, 5)], [1, c(1, 9)], [2, c(1, 1)]]);
    expect(s.tricksWon).toEqual([0, 1, 0]);
    expect(s.turn).toBe(1);
    expect(s.trick).toMatchObject({ leader: 1, plays: [], leadSuit: null });
    expect(s.played.length).toBe(3);
    expect(() => apply(s, 0, { type: "play", card: c(0, 2) })).toThrow(RuleError);
  });
  it("plays out of turn or with a card not held are rejected", () => {
    const s = playState({ hands: [[c(1, 5)], [c(1, 9)], [c(1, 1)]] });
    expect(() => apply(s, 1, { type: "play", card: c(1, 9) })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "play", card: c(1, 9) })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "play", card: 99 })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "bet", cards: [] })).toThrow(RuleError);
  });
});

describe("holding only the Echo on the lead", () => {
  it("the Echo is forfeited, the lead passes left and the round scores 0 for that player", () => {
    // seat 0 wins the first trick and then has to lead the last trick holding just the Echo
    const hands = [[c(1, 14), ECHO], [c(1, 2), c(1, 3)], [c(1, 4), c(1, 5)]];
    let s = playState({ hands, trump: 3, bets: [1, 0, 1] });
    s = run(s, [[0, c(1, 14)], [1, c(1, 2)], [2, c(1, 4)]]);
    expect(s.tricksWon[0]).toBe(1);
    expect(s.forfeit[0]).toBe(true);
    expect(s.hands[0]).toEqual([]);
    expect(s.turn).toBe(1);
    const r = run(s, [[1, c(1, 3)], [2, c(1, 5)]]);
    expect(r.phase).toBe("roundEnd");
    expect(r.tricksWon).toEqual([1, 0, 1]);
    const row0 = r.lastRound!.rows[0];
    expect(row0).toMatchObject({ forfeit: true, tricks: 1, trickPoints: 0, bonus: 0, total: 0, fulfilled: false });
    expect(r.scores[0]).toBe(0);
    expect(r.lastRound!.rows[2].fulfilled).toBe(true);
  });
  it("an Echo with other cards in hand is just not leadable", () => {
    const s = playState({ hands: [[ECHO, c(1, 1)], [c(1, 2), c(1, 3)], [c(1, 4), c(1, 5)]] });
    expect(legalActions(s, 0)).toEqual([{ type: "play", card: c(1, 1) }]);
  });
});

describe("scoring and game end", () => {
  it("1 point per trick, plus the bonus when the prediction was exact", () => {
    const hands = [[c(1, 14), c(1, 13)], [c(1, 2), c(1, 3)], [c(1, 4), c(1, 5)], [c(1, 6), c(1, 7)]];
    let s = playState({ hands, trump: 3, bets: [2, 0, 1, 1] });
    s = run(s, [[0, c(1, 14)], [1, c(1, 2)], [2, c(1, 4)], [3, c(1, 6)], [0, c(1, 13)], [1, c(1, 3)], [2, c(1, 5)], [3, c(1, 7)]]);
    expect(s.phase).toBe("roundEnd");
    const bonus = PLAYER_COUNT_RULES[4].bonus;
    expect(s.lastRound!.rows.map((r) => r.total)).toEqual([2 + bonus, 0 + bonus, 0, 0]);
    expect(s.scores).toEqual([2 + bonus, bonus, 0, 0]);
    expect(s.fulfilled).toEqual([1, 1, 0, 0]);
    expect(s.roundScores[0]).toEqual([2 + bonus]);
    // everyone's bet becomes public at the round end
    expect(viewFor(s, 2).seats[0].bet).toBe(2);
    expect(viewFor(s, 2).seats[0].betCards).toEqual([]);
  });
  it("the bonus depends on the player count", () => {
    for (const n of SUPPORTED_PLAYER_COUNTS) {
      const hands = Array.from({ length: n }, (_, i) => [c(1, i + 1)]);
      const s = run(playState({ hands, trump: 3, leader: 0, bets: hands.map((_, i) => (i === n - 1 ? 1 : 0)) }), hands.map((h, i) => [i, h[0]] as [number, number]));
      expect(s.scores[n - 1]).toBe(1 + PLAYER_COUNT_RULES[n].bonus);
    }
  });
  it("plays a whole game: 8 rounds, then game over with winners", () => {
    let s = newGame({ numPlayers: 3, seed: 11 }).state;
    let rounds = 1;
    let guard = 0;
    while (s.phase !== "gameOver" && guard++ < 5000) {
      if (s.phase === "roundEnd") {
        s = nextRound(s).state;
        rounds++;
        continue;
      }
      const acts = legalActions(s, s.turn);
      s = apply(s, s.turn, acts[acts.length >> 1]).state;
    }
    expect(rounds).toBe(ROUNDS);
    expect(s.phase).toBe("gameOver");
    expect(s.winners!.length).toBeGreaterThan(0);
    const top = Math.max(...s.scores);
    for (const w of s.winners!) expect(s.scores[w]).toBe(top);
    expect(s.roundScores.every((r) => r.length === ROUNDS)).toBe(true);
    expect(() => apply(s, 0, { type: "play", card: 0 })).toThrow(RuleError);
    expect(() => nextRound(s)).toThrow(RuleError);
  });
  it("ties are broken by the most fulfilled predictions, otherwise shared", () => {
    const mk = (fulfilled: number[]) => {
      const hands = [[c(1, 2)], [c(1, 1)], [c(1, 3)]];
      const s = playState({ hands, round: ROUNDS - 1, bets: [0, 0, 0], leader: 0 });
      s.scores = [10, 10, 4];
      s.fulfilled = fulfilled;
      // seat 2 wins the trick: scores 1
      return run(s, [[0, c(1, 2)], [1, c(1, 1)], [2, c(1, 3)]]);
    };
    expect(mk([1, 3, 0]).winners).toEqual([1]);
    expect(mk([2, 2, 0]).winners).toEqual([0, 1]);
  });
});

describe("view hiding and purity", () => {
  it("never shows another player's hand or set-aside cards", () => {
    let s = fresh(4, 12);
    s = apply(s, s.turn, legalActions(s, s.turn)[0]).state;
    for (let me = 0; me < 4; me++) {
      const v = viewFor(s, me);
      v.seats.forEach((sv, i) => {
        if (i === me) expect(sv.hand).toEqual(s.hands[me]);
        else expect(sv.hand).toBeNull();
        if (i !== me) expect(sv.betCards).toBeNull();
        expect(sv.handCount).toBe(s.hands[i].length);
      });
    }
    const spec = viewFor(s, null);
    expect(spec.viewer).toBeNull();
    expect(spec.seats.every((x) => x.hand === null)).toBe(true);
    expect(spec.seats.some((x) => x.betDone)).toBe(true);
  });
  it("apply never mutates its input and bumps the version", () => {
    const s = fresh(3, 21);
    const snap = JSON.stringify(s);
    const r = apply(s, s.turn, legalActions(s, s.turn)[0]);
    expect(JSON.stringify(s)).toBe(snap);
    expect(r.state.version).toBe(s.version + 1);
    expect(r.state).not.toBe(s);
  });
  it("the view carries the trick, trump and tricks won", () => {
    let s = playState({ hands: [[c(1, 5), c(0, 1)], [c(1, 9), c(0, 2)], [c(1, 1), c(0, 3)]], trump: 2, leader: 1 });
    s = run(s, [[1, c(1, 9)]]);
    const v = viewFor(s, 0);
    expect(v.trump).toBe(2);
    expect(v.trick!.plays.map((p) => p.card)).toEqual([c(1, 9)]);
    expect(v.trick!.leadSuit).toBe(1);
    expect(v.turn).toBe(2);
  });
});
