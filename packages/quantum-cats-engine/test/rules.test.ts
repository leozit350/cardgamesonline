import { describe, expect, it } from "vitest";
import {
  BLOCKED, EMPTY, NEUTRAL, PLAYER_COUNT_RULES, RuleError, apply, chooseBotAction, emptyBoard, largestGroup, legalActions, legalMoves,
  newGame, nextRound, placeNeutral, seatsToAct, trickWinner, viewFor, type GameState, type PlayerCount,
} from "../src";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** A game in the play phase with chosen hands; seat 0 leads unless told otherwise. */
function playState(n: PlayerCount, hands: number[][], o: { predictions?: number[]; turn?: number } = {}): GameState {
  const s = clone(newGame({ numPlayers: n, seed: 7 }).state);
  s.phase = "play";
  s.board = emptyBoard(PLAYER_COUNT_RULES[n].maxNumber);
  s.centreRevealed = [];
  s.players.forEach((p, i) => {
    p.hand = hands[i].slice().sort((a, b) => a - b);
    p.setAside = 1;
    p.prediction = n === 2 ? null : (o.predictions?.[i] ?? 1);
  });
  s.startPlayer = 0;
  s.turn = o.turn ?? 0;
  return s;
}

describe("setup", () => {
  it.each([2, 3, 4, 5] as PlayerCount[])("deals %i players correctly", (n) => {
    const r = PLAYER_COUNT_RULES[n];
    const s = newGame({ numPlayers: n, seed: 3 }).state;
    expect(s.phase).toBe("discard");
    for (const p of s.players) expect(p.hand.length).toBe(r.dealSize);
    const total = s.players.reduce((a, p) => a + p.hand.length, 0) + s.centreRevealed.length + s.centreHidden.length;
    expect(total).toBe(r.maxNumber * 5);
    for (let col = 0; col < 9; col++) expect(s.board[1][col] === BLOCKED).toBe(col >= r.maxNumber);
  });

  it("2 players: three centre cards place neutral tokens green, then yellow, then blue", () => {
    const b = emptyBoard(5);
    placeNeutral(b, [3, 3, 3]);
    expect(b[3][2]).toBe(NEUTRAL);
    expect(b[2][2]).toBe(NEUTRAL);
    expect(b[1][2]).toBe(NEUTRAL);
    expect(b[0][2]).toBe(EMPTY);
    const s = newGame({ numPlayers: 2, seed: 9 }).state;
    expect(s.centreRevealed.length).toBe(3);
    expect(s.centreHidden.length).toBe(2);
    expect(s.board.flat().filter((x) => x === NEUTRAL).length).toBe(3);
    // the sixth column is blocked in 2p
    expect(s.board.every((row) => row[5] === BLOCKED)).toBe(true);
  });

  it("set aside is simultaneous, then predictions in order from the start player", () => {
    let s = newGame({ numPlayers: 3, seed: 5 }).state;
    expect(seatsToAct(s)).toEqual([0, 1, 2]);
    for (const i of [2, 0, 1]) s = apply(s, i, { type: "discard", card: s.players[i].hand[0] }).state;
    expect(s.phase).toBe("predict");
    expect(s.turn).toBe(s.startPlayer);
    expect(() => apply(s, s.turn, { type: "predict", n: 2 })).toThrow(RuleError); // 3p: only 1, 3, 4
    for (let k = 0; k < 3; k++) s = apply(s, s.turn, { type: "predict", n: 3 }).state;
    expect(s.phase).toBe("play");
    expect(s.turn).toBe(s.startPlayer);
  });

  it("2 players skip predictions", () => {
    let s = newGame({ numPlayers: 2, seed: 5 }).state;
    s = apply(s, 0, { type: "discard", card: s.players[0].hand[0] }).state;
    s = apply(s, 1, { type: "discard", card: s.players[1].hand[0] }).state;
    expect(s.phase).toBe("play");
  });
});

describe("declarations", () => {
  it("the leader may not declare red until red is open, unless nothing else is possible", () => {
    const s = playState(3, [[5, 6], [1, 2], [3, 4]]);
    expect(legalMoves(s.board, s.players[0].markers, s.players[0].hand, true).some((m) => m.colour === 0)).toBe(false);
    expect(() => apply(s, 0, { type: "play", card: 6, colour: 0 })).toThrow(/red/);
    // with red open it is allowed
    const t = clone(s);
    t.board[0][0] = 1;
    expect(() => apply(t, 0, { type: "play", card: 6, colour: 0 })).not.toThrow();
    // no other colour possible: red is allowed
    const u = clone(s);
    u.players[0].markers = [true, false, false, false];
    expect(legalMoves(u.board, u.players[0].markers, u.players[0].hand, true).map((m) => m.colour)).toEqual([0, 0]);
  });

  it("an occupied space cannot be declared", () => {
    const s = playState(3, [[5, 6], [1, 2], [3, 4]]);
    s.board[1][4] = 2;
    expect(() => apply(s, 0, { type: "play", card: 5, colour: 1 })).toThrow(/already/);
  });

  it("declaring another colour than the led one loses that marker", () => {
    let s = playState(3, [[5, 6, 2], [1, 2, 4], [3, 4, 6]]);
    s = apply(s, 0, { type: "play", card: 5, colour: 1 }).state; // blue led
    const r = apply(s, 1, { type: "play", card: 1, colour: 2 });
    expect(r.state.players[1].markers).toEqual([true, false, true, true]);
    expect(r.events.find((e) => e.type === "play")).toMatchObject({ lostMarker: 1 });
    // following the led colour keeps it
    const r2 = apply(s, 1, { type: "play", card: 1, colour: 1 });
    expect(r2.state.players[1].markers).toEqual([true, true, true, true]);
    // a lost marker blocks that colour from then on
    expect(() => apply(r.state, 2, { type: "play", card: 3, colour: 1 })).not.toThrow();
    const st = clone(r.state);
    st.turn = 1;
    st.trick = null;
    expect(() => apply(st, 1, { type: "play", card: 2, colour: 1 })).toThrow(/marker/);
  });

  it("red wins over the led colour; otherwise the highest led colour wins", () => {
    expect(trickWinner([{ seat: 0, card: 9, colour: 1 }, { seat: 1, card: 1, colour: 0 }, { seat: 2, card: 8, colour: 1 }])).toBe(1);
    expect(trickWinner([{ seat: 0, card: 3, colour: 1 }, { seat: 1, card: 9, colour: 2 }, { seat: 2, card: 8, colour: 1 }])).toBe(2);
    expect(trickWinner([{ seat: 0, card: 3, colour: 0 }, { seat: 1, card: 7, colour: 0 }])).toBe(1);
  });

  it("winner leads next and scores a trick", () => {
    let s = playState(3, [[5, 6, 2], [1, 2, 4], [3, 4, 6]]);
    s = apply(s, 0, { type: "play", card: 5, colour: 1 }).state;
    s = apply(s, 1, { type: "play", card: 4, colour: 1 }).state;
    const r = apply(s, 2, { type: "play", card: 6, colour: 1 });
    expect(r.state.players[2].tricksWon).toBe(1);
    expect(r.state.turn).toBe(2);
    expect(r.state.trick).toBeNull();
  });
});

describe("paradox", () => {
  it("a player with nothing to declare causes a paradox: round ends, they lose a point per trick and no bonus", () => {
    const s = playState(3, [[5, 6], [5, 2], [3, 4]], { predictions: [1, 1, 1] });
    // seat 1 holds 5 and 2: block every space for those numbers
    for (let c = 0; c < 4; c++) { s.board[c][1] = 2; }
    s.board[0][4] = 2; s.board[2][4] = 2; s.board[3][4] = 2; // 5 only blue left, which seat 0 will take
    s.players[1].tricksWon = 2;
    s.players[0].tricksWon = 1;
    s.board[1][0] = 0; // seat 0 has a token next to blue 1? (group of 1 already)
    const r = apply(s, 0, { type: "play", card: 5, colour: 1 });
    expect(r.state.paradox).toEqual({ seat: 1, hand: [2, 5] });
    expect(r.events.some((e) => e.type === "paradox")).toBe(true);
    const lr = r.state.lastRound!;
    expect(lr.paradox).toBe(1);
    expect(lr.scores[1]).toBe(-2);
    expect(lr.bonus[1]).toBe(0);
    // seat 0 made its prediction (1): 1 trick + its largest group (blue 1 and blue 5 are not adjacent -> 1)
    expect(lr.scores[0]).toBe(1 + lr.groups[0]);
    expect(r.state.board[1][4]).toBe(0); // the paradox trick's token stays
    expect(r.state.phase).toBe("roundEnd");
  });
});

describe("scoring", () => {
  it("largest orthogonal group", () => {
    const b = emptyBoard(9);
    b[0][0] = 1; b[0][1] = 1; b[1][1] = 1; b[2][2] = 1; b[3][2] = 1; b[2][3] = 1; b[2][4] = 1;
    expect(largestGroup(b, 1)).toBe(4);
    b[1][2] = 1;
    expect(largestGroup(b, 1)).toBe(8);
    expect(largestGroup(b, 0)).toBe(0);
  });

  it("bonus only when the prediction is met", () => {
    // 3p, last trick of the round
    const s = playState(3, [[6, 1], [5, 1], [4, 1]], { predictions: [1, 3, 4] });
    s.trickNo = 7;
    s.players[0].tricksWon = 0;
    s.players[1].tricksWon = 3;
    s.players[2].tricksWon = 4;
    s.board[1][0] = 0; s.board[1][1] = 0; // seat 0 group of 2 + blue 6 later
    s.board[2][0] = 1; s.board[2][1] = 1; s.board[2][2] = 1;
    let r = apply(s, 0, { type: "play", card: 6, colour: 2 });
    r = apply(r.state, 1, { type: "play", card: 5, colour: 2 });
    r = apply(r.state, 2, { type: "play", card: 4, colour: 2 });
    const lr = r.state.lastRound!;
    expect(lr.tricks).toEqual([1, 3, 4]);
    expect(lr.bonus).toEqual([lr.groups[0], lr.groups[1], lr.groups[2]]);
    expect(lr.groups).toEqual([2, 3, 1]); // yellow 5 is cut off from yellow 1-3 by seat 2's yellow 4
    expect(lr.scores).toEqual([3, 6, 5]);
  });

  it("2 players: bonus for 4 or fewer tricks", () => {
    const s = playState(2, [[5, 1], [4, 1]]);
    s.trickNo = 7;
    s.players[0].tricksWon = 4;
    s.players[1].tricksWon = 3;
    let r = apply(s, 0, { type: "play", card: 5, colour: 1 });
    r = apply(r.state, 1, { type: "play", card: 4, colour: 1 });
    const lr = r.state.lastRound!;
    expect(lr.tricks).toEqual([5, 3]);
    expect(lr.bonus[0]).toBe(0);
    expect(lr.bonus[1]).toBe(lr.groups[1]);
    expect(lr.scores).toEqual([5, 3 + lr.groups[1]]);
  });

  it("game over after one round per player; ties go to the final round score", () => {
    const s = playState(2, [[5, 1], [4, 1]]);
    s.round = 1;
    s.trickNo = 7;
    s.players[0].score = 10; s.players[1].score = 12;
    s.players[0].tricksWon = 4; s.players[1].tricksWon = 3;
    let r = apply(s, 0, { type: "play", card: 5, colour: 1 });
    r = apply(r.state, 1, { type: "play", card: 4, colour: 1 });
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.winners!.length).toBeGreaterThan(0);
  });
});

describe("full games with bots", () => {
  it.each([2, 3, 4, 5] as PlayerCount[])("%i players: bots finish a game, every action legal", (n) => {
    for (const level of ["easy", "normal", "hard"] as const) {
      let s = newGame({ numPlayers: n, seed: 11 + n }).state;
      let guard = 0;
      while (s.phase !== "gameOver" && guard++ < 2000) {
        if (s.phase === "roundEnd") { s = nextRound(s).state; continue; }
        const seat = seatsToAct(s)[0];
        const a = chooseBotAction(viewFor(s, seat), level, Math.random, { budgetMs: 2 });
        expect(legalActions(s, seat)).toContainEqual(a);
        s = apply(s, seat, a).state;
      }
      expect(s.phase).toBe("gameOver");
      expect(s.players[0].roundScores.length).toBe(n);
    }
  });

  it("hard bot is quick with the server budget", () => {
    const s = newGame({ numPlayers: 5, seed: 3 }).state;
    let st = s;
    for (const i of [0, 1, 2, 3, 4]) st = apply(st, i, { type: "discard", card: st.players[i].hand[0] }).state;
    while (st.phase === "predict") st = apply(st, st.turn, { type: "predict", n: 1 }).state;
    const t0 = Date.now();
    for (let k = 0; k < 20; k++) chooseBotAction(viewFor(st, st.turn), "hard", Math.random, { budgetMs: 3, maxMoves: 1200 });
    if (!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI) expect((Date.now() - t0) / 20).toBeLessThan(15);
  });
});
