import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_TARGETS, RuleError, apply, seatsToAct, difficultyOf, isLegal, legalActions, newGame, nextMission, taskById, trickWinner, viewFor,
  type Action, type GameState,
} from "../src";
import { C, fresh, play, playState } from "./helpers";

function throwsCode(f: () => unknown, code: string) {
  try {
    f();
  } catch (e) {
    expect((e as RuleError).code).toBe(code);
    return;
  }
  throw new Error("did not throw");
}

describe("deal", () => {
  it("deals the right sizes, a unique 40-card deck, and the captain holds trump 4", () => {
    for (const n of [3, 4, 5] as const) {
      for (let seed = 1; seed <= 20; seed++) {
        const s = fresh(n, seed);
        const sizes = s.hands.map((h) => h.length).sort((a, b) => a - b);
        expect(sizes).toEqual(n === 3 ? [13, 13, 14] : n === 4 ? [10, 10, 10, 10] : [8, 8, 8, 8, 8]);
        const ids = s.hands.flat().map((c) => c.id);
        expect(new Set(ids).size).toBe(40);
        expect(s.hands[s.captain].some((c) => c.suit === "trump" && c.value === 4)).toBe(true);
        expect(s.totalTricks).toBe(n === 3 ? 13 : n === 4 ? 10 : 8);
        for (const h of s.hands) expect(h.map((c) => c.id)).toEqual(h.map((c) => c.id).sort((a, b) => a - b));
      }
    }
  });
  it("the extra card in 3 players goes to varying seats", () => {
    const seats = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) seats.add(fresh(3, seed).hands.findIndex((h) => h.length === 14));
    expect(seats.size).toBe(3);
  });
  it("is deterministic for a seed", () => {
    expect(JSON.stringify(fresh(4, 9))).toBe(JSON.stringify(fresh(4, 9)));
  });
});

describe("tricks", () => {
  it("must follow suit if able, otherwise anything", () => {
    const s = playState([["p5", "b1", "t1"], ["p2", "b2", "t2"], ["g2", "b3", "t3"], ["g1", "y1", "t4"]], [{ id: "tricks-max-2", owner: 0 }]);
    const s1 = play(s, "p5");
    expect(legalActions(s1, 1).filter((a) => a.type === "play").length).toBe(1);
    throwsCode(() => apply(s1, 1, { type: "play", cardId: C("b2").id }), "must_follow");
    const s2 = play(s1, "p2");
    expect(legalActions(s2, 2).filter((a) => a.type === "play").length).toBe(3); // void in pink
    expect(isLegal(s2, 2, { type: "play", cardId: C("t3").id })).toBe(true);
  });
  it("highest trump wins, else highest of the led suit; trumps may be led", () => {
    const w = (codes: string[]) => trickWinner(codes.map((c, i) => ({ seat: i, card: C(c) }))).seat;
    expect(w(["p5", "p9", "b9", "p2"])).toBe(1);
    expect(w(["p5", "t1", "p9", "t2"])).toBe(3);
    expect(w(["t1", "p9", "t3", "b9"])).toBe(2);
    expect(w(["p5", "b9", "g9", "y9"])).toBe(0);
  });
  it("the winner leads next and the captain leads first", () => {
    const s = playState([["p5", "b1"], ["p2", "b2"], ["p9", "b3"], ["p1", "b4"]], [{ id: "tricks-max-2", owner: 0 }], { captain: 1 });
    expect(s.turn).toBe(1);
    const s1 = play(s, "p2", "p9", "p1", "p5");
    expect(s1.tricks[0].winner).toBe(2);
    expect(s1.turn).toBe(2);
    expect(s1.leader).toBe(2);
  });
});

describe("draft", () => {
  it("offer difficulty equals the campaign target; captain picks first, then seat order", () => {
    for (const n of [3, 4, 5] as const) {
      for (let m = 1; m <= 30; m += 3) {
        let s = fresh(n, 100 + m, m);
        const sum = s.tasks.reduce((t, x) => t + difficultyOf(taskById(x.id), n), 0);
        expect(sum).toBe(CAMPAIGN_TARGETS[m - 1][n - 3]);
        expect(s.phase).toBe("draft");
        expect(s.turn).toBe(s.captain);
        const order: number[] = [];
        const extra = s.modifiers.some((x) => x.type === "captainExtra");
        while (s.phase === "draft") {
          order.push(s.turn);
          const idx = s.tasks.findIndex((t) => t.owner === null);
          s = apply(s, s.turn, { type: "takeTask", taskIndex: idx }).state;
        }
        let expectSeat = s.captain;
        let k = 0;
        for (const seat of order) {
          expect(seat).toBe(expectSeat);
          if (extra && k === 0) k = 1;
          else expectSeat = (expectSeat + 1) % n;
        }
        expect(s.tasks.every((t) => t.owner !== null)).toBe(true);
        expect(s.phase).toBe("signal");
      }
    }
  });
  it("rejects out-of-turn and taken picks", () => {
    const s = fresh(4, 3, 10);
    throwsCode(() => apply(s, (s.captain + 1) % 4, { type: "takeTask", taskIndex: 0 }), "not_your_turn");
    const s1 = apply(s, s.captain, { type: "takeTask", taskIndex: 0 }).state;
    throwsCode(() => apply(s1, s1.turn, { type: "takeTask", taskIndex: 0 }), "bad_task");
  });
  it("the captain cannot take 'win no trumps' while other tasks remain", () => {
    let s = fresh(4, 3, 10);
    s.tasks = [
      { id: "no-trumps", owner: null, status: "pending" },
      { id: "first-trick", owner: null, status: "pending" },
    ];
    throwsCode(() => apply(s, s.captain, { type: "takeTask", taskIndex: 0 }), "captain_barred");
    expect(legalActions(s, s.captain).filter((a) => a.type === "takeTask").length).toBe(1);
    s = apply(s, s.captain, { type: "takeTask", taskIndex: 1 }).state;
    expect(legalActions(s, s.turn).filter((a) => a.type === "takeTask").length).toBe(1);
  });
  it("ordered missions put order tokens on the first tasks", () => {
    const s = fresh(4, 3, 14);
    expect(s.tasks.filter((t) => t.order !== undefined).map((t) => t.order)).toEqual([1, 2]);
  });
  it("captainExtra lets the captain pick twice in a row", () => {
    let s = fresh(4, 3, 13);
    s = apply(s, s.captain, { type: "takeTask", taskIndex: 0 }).state;
    expect(s.turn).toBe(s.captain);
    s = apply(s, s.captain, { type: "takeTask", taskIndex: 1 }).state;
    expect(s.turn).toBe((s.captain + 1) % 4);
  });
});

describe("communication", () => {
  const hands = [["p9", "p3", "b5", "t2"], ["p2", "b1", "g1", "t1"], ["p1", "b2", "g2", "t3"], ["p4", "b3", "g3", "t4"]];
  const mk = () => playState(hands, [{ id: "tricks-max-2", owner: 0 }], { captain: 3 });
  it("offers only true statements, never trumps", () => {
    const s = mk();
    const acts = legalActions(s, 0).filter((a) => a.type === "communicate") as Extract<Action, { type: "communicate" }>[];
    const has = (code: string, fact: string) => acts.some((a) => a.cardId === C(code).id && a.fact === fact);
    expect(has("p9", "highest")).toBe(true);
    expect(has("p3", "lowest")).toBe(true);
    expect(has("p9", "lowest")).toBe(false);
    expect(has("p3", "highest")).toBe(false);
    expect(has("b5", "only")).toBe(true);
    expect(has("b5", "highest") || has("b5", "lowest")).toBe(false); // a lone card is only ever "only"
    expect(has("p9", "only")).toBe(false);
    expect(acts.some((a) => C("t2").id === a.cardId)).toBe(false);
    throwsCode(() => apply(s, 0, { type: "communicate", cardId: C("p9").id, fact: "lowest" }), "false_fact");
    throwsCode(() => apply(s, 0, { type: "communicate", cardId: C("b5").id, fact: "highest" }), "false_fact");
    throwsCode(() => apply(s, 0, { type: "communicate", cardId: C("t2").id, fact: "only" }), "trump_comm");
  });
  it("any seat may communicate while the trick is empty, once per mission; card stays in hand", () => {
    let s = mk();
    expect(s.turn).toBe(3);
    const r = apply(s, 0, { type: "communicate", cardId: C("p9").id, fact: "highest" });
    s = r.state;
    expect(r.events[0]).toMatchObject({ type: "communicate", seat: 0, fact: "highest" });
    expect(s.hands[0].some((c) => c.id === C("p9").id)).toBe(true);
    expect(s.turn).toBe(3);
    throwsCode(() => apply(s, 0, { type: "communicate", cardId: C("b5").id, fact: "only" }), "comm_used");
    expect(legalActions(s, 0).some((a) => a.type === "communicate")).toBe(false);
    const v = viewFor(s, 1);
    expect(v.seats[0].communication).toMatchObject({ fact: "highest", played: false });
    expect(v.comms[0].card.id).toBe(C("p9").id);
  });
  it("is not allowed once a card is on the table, nor in noComm missions", () => {
    const s = play(mk(), "p4");
    throwsCode(() => apply(s, 0, { type: "communicate", cardId: C("p9").id, fact: "highest" }), "trick_started");
    expect(legalActions(s, 1).some((a) => a.type === "communicate")).toBe(false);
    const n = playState(hands, [{ id: "tricks-max-2", owner: 0 }], { captain: 3, modifiers: [{ type: "noComm" }] });
    throwsCode(() => apply(n, 0, { type: "communicate", cardId: C("p9").id, fact: "highest" }), "no_comm");
    expect(legalActions(n, 0).some((a) => a.type === "communicate")).toBe(false);
  });
});

describe("reveal window", () => {
  const hands = [["p9", "p3", "b5", "t2"], ["p2", "b1", "g1", "t1"], ["p1", "b2", "g2", "t3"], ["p4", "b3", "g3", "t4"]];
  const mk = () => {
    const s = playState(hands, [{ id: "tricks-max-2", owner: 0 }], { captain: 3 });
    s.revealPending = [0, 1, 2, 3];
    return s;
  };
  it("blocks the leader until every pending seat reveals or passes", () => {
    let s = mk();
    expect(seatsToAct(s)).toEqual([0, 1, 2, 3]);
    expect(legalActions(s, 3).some((a) => a.type === "play")).toBe(false);
    throwsCode(() => apply(s, 3, { type: "play", cardId: C("p4").id }), "reveal_window");
    expect(legalActions(s, 1).some((a) => a.type === "passReveal")).toBe(true);
    s = apply(s, 1, { type: "passReveal" }).state;
    throwsCode(() => apply(s, 1, { type: "passReveal" }), "not_pending");
    s = apply(s, 0, { type: "communicate", cardId: C("p9").id, fact: "highest" }).state;
    expect(s.revealPending).toEqual([2, 3]);
    s = apply(s, 2, { type: "passReveal" }).state;
    s = apply(s, 3, { type: "passReveal" }).state;
    expect(seatsToAct(s)).toEqual([3]);
    expect(legalActions(s, 3).some((a) => a.type === "play")).toBe(true);
    expect(viewFor(s, 0).revealPending).toEqual([]);
  });
  it("opens before the first trick and again after each trick, skipping seats that already communicated", () => {
    let s = playState([["p9", "p3", "b5", "t2"], ["p2", "b1", "g1", "t1"], ["p1", "b2", "g2", "b4"], ["p4", "b3", "g3", "t4"]], [{ id: "tricks-max-2", owner: 0 }], { captain: 3 });
    s.commUsed[1] = true;
    s = play(s, "p4", "p9", "p2");
    s = apply(s, 2, { type: "play", cardId: C("p1").id }).state;
    expect(s.trick.length).toBe(0);
    expect(s.revealPending).toEqual([0, 2, 3]);
    expect(seatsToAct(s)).toEqual([0, 2, 3]);
  });
  it("no window with noComm, and missing field (old save) means no window", () => {
    const s = playState(hands, [{ id: "tricks-max-2", owner: 0 }], { captain: 3 });
    expect(seatsToAct(s)).toEqual([3]);
    expect(viewFor(s, 0).revealPending).toEqual([]);
    const g = newGame({ numPlayers: 4, seed: 3, mode: "campaign", mission: 1 }).state;
    expect(g.revealPending ?? []).toEqual([]);
  });
});

describe("distress signal", () => {
  const toSignal = (n: 3 | 4 | 5 = 4, seed = 11, mission = 3) => {
    let s = fresh(n, seed, mission);
    while (s.phase === "draft") s = apply(s, s.turn, s.tasks.some((t) => t.owner === null) && legalActions(s, s.turn).some((a) => a.type === "takeTask") ? { type: "takeTask", taskIndex: s.tasks.findIndex((t) => t.owner === null) } : { type: "passTask" }).state;
    return s;
  };
  it("a single refusal ends the vote and starts play with the captain, no cost", () => {
    let s = toSignal();
    expect(s.phase).toBe("signal");
    expect(s.turn).toBe(s.captain);
    s = apply(s, s.turn, { type: "signalVote", choice: "none" }).state;
    expect(s.phase).toBe("play");
    expect(s.turn).toBe(s.captain);
    expect(s.signal?.used).toBe(false);
    expect(s.signalActive).toBe(false);
  });
  it("needs every seat to agree on the same direction; a different direction is refused", () => {
    let s = toSignal();
    s = apply(s, s.turn, { type: "signalVote", choice: "left" }).state;
    throwsCode(() => apply(s, s.turn, { type: "signalVote", choice: "right" }), "direction");
    expect(legalActions(s, s.turn).filter((a) => a.type === "signalVote").map((a) => (a as { choice: string }).choice).sort()).toEqual(["left", "none"]);
    for (let i = 0; i < 3; i++) s = apply(s, s.turn, { type: "signalVote", choice: "left" }).state;
    expect(s.signal).toMatchObject({ step: "pass", used: true, direction: "left" });
    expect(s.signalActive).toBe(true);
    expect(s.turn).toBe(-1);
  });
  it.each(["left", "right"] as const)("everyone passes a non-trump card %s, simultaneously, and play starts", (dir) => {
    let s = toSignal();
    for (let i = 0; i < 4; i++) s = apply(s, s.turn, { type: "signalVote", choice: dir }).state;
    const before = s.hands.map((h) => h.map((c) => c.id));
    const picks: number[] = [];
    for (let seat = 3; seat >= 0; seat--) {
      const trump = s.hands[seat].find((c) => c.suit === "trump");
      if (trump) throwsCode(() => apply(s, seat, { type: "passCard", cardId: trump.id }), "trump_pass");
      const card = s.hands[seat].find((c) => c.suit !== "trump")!;
      picks[seat] = card.id;
      const r = apply(s, seat, { type: "passCard", cardId: card.id });
      s = r.state;
      expect(JSON.stringify(viewFor(s, (seat + 2) % 4))).not.toContain(`"sent":{"id":${card.id},`);
      if (seat > 0) throwsCode(() => apply(s, seat, { type: "passCard", cardId: card.id }), "already_picked");
    }
    expect(s.phase).toBe("play");
    expect(s.signal?.used).toBe(true);
    for (let seat = 0; seat < 4; seat++) {
      const from = dir === "left" ? (seat + 3) % 4 : (seat + 1) % 4;
      expect(s.hands[seat].some((c) => c.id === picks[from])).toBe(true);
      expect(s.hands[seat].some((c) => c.id === picks[seat])).toBe(false);
      expect(s.hands[seat].length).toBe(before[seat].length);
    }
    expect(viewFor(s, 0).signal?.received?.id).toBe(dir === "left" ? picks[3] : picks[1]);
  });
  it("costs one extra attempt in the record, stays active over retries, and is free to repeat", () => {
    let s = toSignal();
    for (let i = 0; i < 4; i++) s = apply(s, s.turn, { type: "signalVote", choice: "left" }).state;
    for (let seat = 0; seat < 4; seat++) s = apply(s, seat, { type: "passCard", cardId: s.hands[seat].find((c) => c.suit !== "trump")!.id }).state;
    // force a loss, then retry: the token is still active, a later vote costs nothing more
    s = { ...s, tasks: s.tasks.map((t) => ({ ...t, status: "failed" as const })), phase: "missionEnd", result: { success: false, reason: "taskFailed", failedTask: 0, tricksPlayed: 0 } };
    const retry = nextMission(s).state;
    expect(retry.attempt).toBe(2);
    expect(retry.signalActive).toBe(true);
    expect(viewFor(retry, 0).signalActive).toBe(true);
  });
  it("the record of a won mission adds one attempt when the signal was used", () => {
    const base = playState([["p9", "p3", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "first-trick", owner: 0 }]);
    expect(play(base, "p9", "p2", "p1", "p6").result?.attempts).toBe(1);
    expect(play({ ...base, signalActive: true, attempt: 2 }, "p9", "p2", "p1", "p6").result?.attempts).toBe(3);
  });
});

describe("mission flow", () => {
  it("ends early with success as soon as every task is done", () => {
    let s = playState([["p9", "p8", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "first-trick", owner: 0 }, { id: "tricks-min-2", owner: 0 }]);
    s = play(s, "p9", "p2", "p1", "p6");
    expect(s.phase).toBe("play");
    expect(s.tasks.map((t) => t.status)).toEqual(["done", "pending"]);
    s = play(s, "p8", "p4", "p5", "p7");
    expect(s.phase).toBe("missionEnd");
    expect(s.result).toMatchObject({ success: true, reason: "allDone", tricksPlayed: 2 });
    expect(s.hands[0].length).toBe(1);
    expect(viewFor(s, 1).seats[0].hand).not.toBeNull();
  });
  it("a failed task ends the mission at once", () => {
    const s0 = playState([["p9", "p3", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "no-pink", owner: 0 }, { id: "first-trick", owner: 1 }]);
    const s = play(s0, "p9", "p2", "p1", "p6");
    expect(s.phase).toBe("missionEnd");
    expect(s.result).toMatchObject({ success: false, reason: "taskFailed", failedTask: 0 });
    expect(s.tasks[0].status).toBe("failed");
  });
  it("order tokens: completing out of order fails the mission", () => {
    const hands = [["p9", "p3", "b1"], ["p2", "p8", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]];
    const bad = play(playState(hands, [{ id: "first-trick", owner: 0, order: 2 }, { id: "trick-2", owner: 1, order: 1 }]), "p9", "p2", "p1", "p6");
    expect(bad.result).toMatchObject({ success: false, reason: "outOfOrder", failedTask: 0 });
    const good = play(playState(hands, [{ id: "first-trick", owner: 0, order: 1 }, { id: "trick-2", owner: 1, order: 2 }]), "p9", "p2", "p1", "p6", "p3", "p8", "p5", "p7");
    expect(good.result).toMatchObject({ success: true, reason: "allDone" });
  });
  it("nextMission: failure retries the same mission with a fresh deal, success advances", () => {
    const failed = play(playState([["p9", "p3", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "no-pink", owner: 0 }], { mission: 5 }), "p9", "p2", "p1", "p6");
    expect(failed.result?.success).toBe(false);
    const retry = nextMission(failed).state;
    expect(retry).toMatchObject({ mission: 5, attempt: 2, phase: "draft" });
    expect(JSON.stringify(retry.hands)).not.toBe(JSON.stringify(failed.hands));
    const won = play(playState([["p9", "p3", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "first-trick", owner: 0 }], { mission: 5 }), "p9", "p2", "p1", "p6");
    expect(won.result?.success).toBe(true);
    const adv = nextMission(won).state;
    expect(adv).toMatchObject({ mission: 6, attempt: 1, completed: 1 });
    expect(() => nextMission(adv)).toThrow();
  });
  it("campaign completes after mission 30", () => {
    let s = playState([["p9", "p3", "b1"], ["p2", "p4", "b2"], ["p1", "p5", "b3"], ["p6", "p7", "b4"]], [{ id: "first-trick", owner: 0 }]);
    s.mission = 30;
    s = play(s, "p9", "p2", "p1", "p6");
    expect(s.campaignComplete).toBe(true);
    const nx = nextMission(s).state;
    expect(nx.mission).toBe(30);
    expect(nx.campaignComplete).toBe(true);
  });
  it("free mode builds an offer with the chosen target", () => {
    const s = newGame({ numPlayers: 5, seed: 4, mode: "free", mission: 1, targetDifficulty: 13 }).state;
    expect(s.target).toBe(13);
    expect(s.tasks.reduce((t, x) => t + difficultyOf(taskById(x.id), 5), 0)).toBe(13);
    expect(s.modifiers).toEqual([]);
  });
});

describe("views and immutability", () => {
  it("hides other hands and shows own", () => {
    const s = fresh(4, 5);
    const v = viewFor(s, 2);
    expect(v.seats[2].hand?.length).toBe(10);
    for (const i of [0, 1, 3]) expect(v.seats[i].hand).toBeNull();
    expect(v.seats.every((x) => x.handCount === 10)).toBe(true);
    expect(viewFor(s, null).seats.every((x) => x.hand === null)).toBe(true);
    const json = JSON.stringify(v);
    for (const c of s.hands[0]) expect(json.includes(`"id":${c.id},"suit"`) && !v.seats[2].hand!.some((h) => h.id === c.id)).toBe(false);
  });
  it("apply does not mutate its input and bumps the version", () => {
    const s = fresh(4, 5);
    const snap = JSON.stringify(s);
    const r = apply(s, s.turn, { type: "takeTask", taskIndex: 0 });
    expect(JSON.stringify(s)).toBe(snap);
    expect(r.state.version).toBe(s.version + 1);
  });
  it("rejects bad seats and wrong phases", () => {
    const s: GameState = fresh(4, 5);
    throwsCode(() => apply(s, 9, { type: "signalVote", choice: "none" }), "bad_seat");
    throwsCode(() => apply(s, s.turn, { type: "play", cardId: 0 }), "bad_phase");
  });
});
