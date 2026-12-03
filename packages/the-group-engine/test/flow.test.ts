import { describe, expect, it } from "vitest";
import {
  RuleError, TASK_CATALOG, apply, buildOffer, claimOf, conflictFlags, dealIsDead, legalActions, mulberry32, newGame, nextMission, offerIsPlayable, seatsToAct, taskById, viewFor,
  type Action, type GameState, type PlayerCount, type TaskSpec,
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

/** A state at the start of the draft with exactly these tasks. */
function draftState(n: PlayerCount, ids: string[], seed = 3): GameState {
  const s: GameState = JSON.parse(JSON.stringify(fresh(n, seed, 1)));
  s.tasks = ids.map((id) => ({ id, owner: null, status: "pending" as const, ...(taskById(id).spec.kind === "predict" ? { prediction: null } : {}) }));
  s.phase = "draft";
  s.turn = s.captain;
  s.passAllowed = ids.length < n;
  s.draftExtra = false;
  s.signal = null;
  return s;
}
const take = (s: GameState, i: number) => apply(s, s.turn, { type: "takeTask", taskIndex: i }).state;
const open = (s: GameState) => s.tasks.findIndex((t) => t.owner === null);
const skipSignal = (s: GameState) => apply(s, s.turn, { type: "signalVote", choice: "none" }).state;

describe("task draft", () => {
  it("with fewer tasks than players a seat may pass, but every task must be taken after one round", () => {
    let s = draftState(4, ["win-p9", "last-trick", "first-trick"]);
    const cap = s.captain;
    expect(legalActions(s, cap).some((a) => a.type === "passTask")).toBe(true);
    s = apply(s, cap, { type: "passTask" }).state;
    expect(s.turn).toBe((cap + 1) % 4);
    // three tasks left, three seats left: nobody else may pass
    expect(legalActions(s, s.turn).some((a) => a.type === "passTask")).toBe(false);
    throwsCode(() => apply(s, s.turn, { type: "passTask" }), "cannot_pass");
    s = take(take(take(s, 0), 1), 2);
    expect(s.phase).toBe("signal");
    expect(s.tasks.every((t) => t.owner !== null && t.owner !== cap)).toBe(true);
  });
  it("several seats may pass while enough seats remain; the last seats are forced", () => {
    let s = draftState(5, ["win-p9", "last-trick"]);
    const cap = s.captain;
    s = apply(s, cap, { type: "passTask" }).state; // 2 tasks, 4 seats after: ok
    s = apply(s, s.turn, { type: "passTask" }).state; // 2 tasks, 3 seats after: ok
    s = apply(s, s.turn, { type: "passTask" }).state; // 2 tasks, 2 seats after: ok
    expect(legalActions(s, s.turn).some((a) => a.type === "passTask")).toBe(false);
    s = take(take(s, 0), 1);
    expect(s.phase).toBe("signal");
  });
  it("with as many tasks as players, or more, nobody may pass", () => {
    const s = draftState(4, ["win-p9", "last-trick", "first-trick", "trick-2"]);
    expect(s.passAllowed).toBe(false);
    throwsCode(() => apply(s, s.turn, { type: "passTask" }), "cannot_pass");
    const t = draftState(3, ["win-p9", "last-trick", "first-trick", "trick-2", "trick-4"]);
    expect(legalActions(t, t.turn).some((a) => a.type === "passTask")).toBe(false);
  });
  it("one task: the captain may pass it on, and it still gets taken", () => {
    let s = draftState(4, ["win-p9"]);
    s = apply(s, s.captain, { type: "passTask" }).state;
    s = apply(s, s.turn, { type: "passTask" }).state;
    s = apply(s, s.turn, { type: "passTask" }).state;
    expect(legalActions(s, s.turn).some((a) => a.type === "passTask")).toBe(false);
    s = take(s, 0);
    expect(s.tasks[0].owner).not.toBe(s.captain);
  });
  it("the captain may never take a captain-comparison task while another is left; others may", () => {
    const s = draftState(4, ["more-than-captain", "fewer-than-captain", "same-as-captain", "win-p9"]);
    const cap = s.captain;
    for (const i of [0, 1, 2]) throwsCode(() => apply(s, cap, { type: "takeTask", taskIndex: i }), "captain_barred");
    const s1 = take(s, 3);
    // the next seats may take them
    expect(legalActions(s1, s1.turn).filter((a) => a.type === "takeTask").length).toBe(3);
    // the captain's second pick: only barred tasks left: allowed as a last resort
    let s2 = take(take(take(s1, 0), 1), 2);
    expect(s2.phase).toBe("signal");
    s2 = skipSignal(s2);
    expect(s2.phase).toBe("play");
  });
  it("captainExtra: the captain picks twice in a row and nobody may pass", () => {
    const s = draftState(5, ["win-p9", "last-trick"]);
    s.draftExtra = true;
    expect(legalActions(s, s.captain).some((a) => a.type === "passTask")).toBe(false);
  });
});

describe("predict tasks", () => {
  const toPredict = (hidden: boolean) => {
    let s = draftState(4, [hidden ? "predict-hidden" : "predict-open", "win-p9", "last-trick", "first-trick"], 5);
    for (let i = 0; i < 4; i++) s = take(s, open(s));
    s = skipSignal(s);
    return s;
  };
  it("asks every owner for a number before the first trick and starts play when all are in", () => {
    let s = toPredict(false);
    expect(s.phase).toBe("predict");
    const owner = s.tasks[0].owner!;
    expect(seatsToAct(s)).toEqual([owner]);
    expect(legalActions(s, owner).filter((a) => a.type === "predict").length).toBe(s.totalTricks + 1);
    expect(legalActions(s, (owner + 1) % 4).some((a) => a.type === "predict")).toBe(false);
    throwsCode(() => apply(s, owner, { type: "predict", taskIndex: 0, n: 99 }), "bad_prediction");
    throwsCode(() => apply(s, (owner + 1) % 4, { type: "predict", taskIndex: 0, n: 2 }), "bad_task");
    const r = apply(s, owner, { type: "predict", taskIndex: 0, n: 3 });
    expect(r.events).toEqual([{ type: "predicted", seat: owner, taskIndex: 0, n: 3 }]);
    s = r.state;
    expect(s.phase).toBe("play");
    expect(s.tasks[0].prediction).toBe(3);
    throwsCode(() => apply(s, owner, { type: "predict", taskIndex: 0, n: 2 }), "bad_phase");
  });
  it("an open prediction is public; a hidden one is secret until the mission ends", () => {
    let s = toPredict(true);
    const owner = s.tasks[0].owner!;
    const other = (owner + 1) % 4;
    const r = apply(s, owner, { type: "predict", taskIndex: 0, n: 4 });
    expect(r.events[0]).toEqual({ type: "predicted", seat: owner, taskIndex: 0, n: null });
    s = r.state;
    expect(viewFor(s, owner).tasks[0]).toMatchObject({ prediction: 4, predicted: true });
    expect(viewFor(s, other).tasks[0]).toMatchObject({ prediction: null, predicted: true });
    expect(JSON.stringify(viewFor(s, null))).not.toContain('"prediction":4');
    const open = toPredict(false);
    const o2 = apply(open, open.tasks[0].owner!, { type: "predict", taskIndex: 0, n: 4 }).state;
    expect(viewFor(o2, (open.tasks[0].owner! + 1) % 4).tasks[0].prediction).toBe(4);
  });
  it("communication is allowed while predictions are pending", () => {
    const s = toPredict(false);
    const seat = 1;
    expect(legalActions(s, seat).some((a) => a.type === "communicate")).toBe(true);
  });
});

describe("redeal conditions for summit tasks", () => {
  const hands = (rows: string[][]) => rows.map((r) => r.map(C));
  it("one hand holding all four summit cards makes 'exactly one summit card' unplayable", () => {
    const spec: TaskSpec = { kind: "exactTrumps", n: 1 };
    expect(dealIsDead([spec], hands([["t1", "t2", "t3", "t4", "p1"], ["p2"], ["p3"], ["p4"]]))).toBe(true);
    expect(dealIsDead([spec], hands([["t1", "p1"], ["t2", "p2"], ["t3", "p3"], ["t4", "p4"]]))).toBe(false);
  });
  it("'exactly two' and 'only summit 1' have their own dead deals", () => {
    const two: TaskSpec = { kind: "exactTrumps", n: 2 };
    expect(dealIsDead([two], hands([["t1", "t2", "t3", "t4"], ["p2"], ["p3"], ["p4"]]))).toBe(true);
    expect(dealIsDead([two], hands([["t1", "t2", "p1"], ["t3", "t4", "p2"], ["p3"], ["p4"]]))).toBe(false);
    const only1: TaskSpec = { kind: "onlyTrumps", values: [1] };
    // summit 1 sits with the holder of 2,3,4: it can only be won together with a higher one
    expect(dealIsDead([only1], hands([["t1", "t2", "t3", "t4"], ["p2"], ["p3"], ["p4"]]))).toBe(true);
    expect(dealIsDead([only1], hands([["t1", "p1"], ["t2", "t3", "p2"], ["t4", "p3"], ["p4"]]))).toBe(false);
  });
  it("winning a card with a named summit needs the card in a different hand", () => {
    const spec: TaskSpec = { kind: "winCardWith", target: C("b4"), using: C("t1") };
    expect(dealIsDead([spec], hands([["t1", "b4"], ["p1"], ["p2"], ["p3"]]))).toBe(true);
    expect(dealIsDead([spec], hands([["t1", "p4"], ["b4"], ["p2"], ["p3"]]))).toBe(false);
    const any: TaskSpec = { kind: "winCardWithTrump", target: C("p7") };
    expect(dealIsDead([any], hands([["t1", "t2", "t3", "t4", "p7"], ["p1"], ["p2"], ["p3"]]))).toBe(true);
  });
  it("a dealt game never starts with a dead deal for its tasks", () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = newGame({ numPlayers: 4, seed, mode: "free", mission: 1, targetDifficulty: 14 }).state;
      expect(dealIsDead(s.tasks.map((t) => taskById(t.id).spec), s.hands)).toBe(false);
    }
  });
});

describe("offers: contradictory combinations", () => {
  const specOf = (id: string) => taskById(id).spec;
  it("flags the same card or the same trick wanted by two different owners", () => {
    expect(conflictFlags(specOf("win-p9"), specOf("all-9s"), 10)).toEqual({ diff: true, same: false });
    expect(conflictFlags(specOf("first-trick"), specOf("first-two"), 10).diff).toBe(true);
    expect(conflictFlags(specOf("last-trick"), specOf("only-last"), 10).diff).toBe(true);
    expect(conflictFlags(specOf("first-trick"), specOf("trick-2"), 10).diff).toBe(false);
    expect(conflictFlags(specOf("first-trick"), specOf("none-first-3"), 10)).toEqual({ diff: false, same: true });
    expect(conflictFlags(specOf("win-p9"), specOf("no-colour-9s"), 10)).toEqual({ diff: false, same: true });
    expect(conflictFlags(specOf("win-p9"), specOf("no-pink"), 10).same).toBe(true);
    expect(conflictFlags(specOf("tricks-exact-3"), specOf("tricks-exact-4"), 10)).toMatchObject({ same: true });
    expect(conflictFlags(specOf("tricks-min-5"), specOf("tricks-min-6"), 8).diff).toBe(true);
    expect(conflictFlags(specOf("win-t3-t4"), specOf("win-t3"), 10).diff).toBe(true);
    expect(conflictFlags(specOf("most-tricks"), specOf("more-than-others"), 10).diff).toBe(true);
    expect(conflictFlags(specOf("two-trumps"), specOf("three-trumps"), 10).diff).toBe(true);
  });
  it("accepts a conflicting pair only when someone must take two tasks", () => {
    const a = specOf("win-p9"), b = specOf("all-9s");
    expect(offerIsPlayable([a, b], 4, 10)).toBe(false);
    expect(offerIsPlayable([a, b, specOf("trick-2"), specOf("trick-4")], 4, 10)).toBe(false); // still no more tasks than seats
    expect(offerIsPlayable([a, b, specOf("trick-2"), specOf("trick-4"), specOf("no-blue")], 4, 10)).toBe(true);
    expect(offerIsPlayable([specOf("win-p9"), specOf("no-pink")], 4, 10)).toBe(true); // fine for two owners
    expect(offerIsPlayable([specOf("win-p9"), specOf("last-trick")], 4, 10)).toBe(true);
    expect(offerIsPlayable([specOf("trick-4")], 4, 3)).toBe(false); // trick 4 does not exist in a 3-trick mission
  });
  it("built offers never contain a forced contradiction, for any seed", () => {
    const rnd = mulberry32(99);
    for (const n of [3, 4, 5] as const) {
      const total = Math.floor(40 / n);
      for (let target = 2; target <= n * 4; target++) {
        for (let k = 0; k < 6; k++) {
          const offer = buildOffer(n, target, rnd, { total });
          expect(offerIsPlayable(offer.map((t) => t.spec), n, total)).toBe(true);
          const open = offer.filter((t) => !claimOf(t.spec, total) || !["moreThanCaptain", "fewerThanCaptain", "sameAsCaptain"].includes(t.spec.kind)).length;
          expect(open).toBeGreaterThanOrEqual(Math.min(1, offer.length));
        }
      }
    }
  });
  it("catalog: every pair that conflicts only for different owners is flagged consistently both ways", () => {
    for (let i = 0; i < TASK_CATALOG.length; i += 3) {
      for (let j = i + 1; j < TASK_CATALOG.length; j += 5) {
        const a = conflictFlags(TASK_CATALOG[i].spec, TASK_CATALOG[j].spec, 10);
        const b = conflictFlags(TASK_CATALOG[j].spec, TASK_CATALOG[i].spec, 10);
        expect(a).toEqual(b);
      }
    }
  });
});

describe("failed missions", () => {
  const lost = () => {
    const s = fresh(4, 21, 5);
    return { ...s, phase: "missionEnd" as const, turn: -1, result: { success: false, reason: "taskFailed" as const, failedTask: 0, tricksPlayed: 1 }, signalActive: true };
  };
  it("keeps the same tasks for the next attempt by default, with a fresh deal and a fresh draft", () => {
    const s = lost();
    s.tasks = s.tasks.map((t, i) => ({ ...t, owner: i % 4, status: i === 0 ? "failed" : "pending" }));
    s.tasks[0].order = 1;
    const r = nextMission(s).state;
    expect(r.attempt).toBe(2);
    expect(r.tasks.map((t) => t.id)).toEqual(s.tasks.map((t) => t.id));
    expect(r.tasks.every((t) => t.owner === null && t.status === "pending")).toBe(true);
    expect(r.tasks[0].order).toBe(1);
    expect(r.phase === "draft" || r.phase === "signal").toBe(true);
    expect(JSON.stringify(r.hands)).not.toBe(JSON.stringify(s.hands));
    expect(r.signalActive).toBe(true);
  });
  it("can draw new tasks instead", () => {
    let differs = 0;
    for (let seed = 1; seed < 12; seed++) {
      const s = { ...lost(), rngState: seed * 977 };
      const r = nextMission(s, { newTasks: true }).state;
      if (r.tasks.map((t) => t.id).join() !== s.tasks.map((t) => t.id).join()) differs++;
      expect(r.attempt).toBe(2);
    }
    expect(differs).toBeGreaterThan(5);
  });
  it("a won mission clears the signal token for the next mission", () => {
    const s = lost();
    const won = { ...s, result: { success: true, reason: "allDone" as const, failedTask: null, tricksPlayed: 3, attempts: 2 } };
    const r = nextMission(won).state;
    expect(r.signalActive).toBe(false);
    expect(r.mission).toBe(6);
    expect(r.attempt).toBe(1);
  });
});

describe("three-player deal", () => {
  it("one player holds 14 cards (any seat), and the last trick leaves that player one card unplayed", () => {
    const seats = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = fresh(3, seed, 1);
      expect(s.totalTricks).toBe(13);
      expect(s.hands.map((h) => h.length).sort()).toEqual([13, 13, 14]);
      seats.add(s.hands.findIndex((h) => h.length === 14));
    }
    expect(seats.size).toBe(3);
  });
  it("the mission ends after the last trick with one card still in hand", () => {
    const s0 = playState([["p1", "p2"], ["p3", "p4"], ["p5", "p6", "t4"]], [{ id: "tricks-max-3", owner: 0 }], { captain: 2 });
    expect(s0.totalTricks).toBe(2);
    const s = play(s0, "p5", "p1", "p3", "p6", "p2", "p4");
    expect(s.phase).toBe("missionEnd");
    expect(s.hands[2].map((c) => c.id)).toEqual([C("t4").id]);
    expect(viewFor(s, 0).seats[2].hand?.length).toBe(1);
  });
});

describe("campaign deals", () => {
  it("every mission at every player count deals a playable offer that meets its target", () => {
    for (const n of [3, 4, 5] as const) {
      for (let m = 1; m <= 30; m++) {
        const s = newGame({ numPlayers: n, seed: m * 13 + n, mode: "campaign", mission: m }).state;
        const sum = s.tasks.reduce((t, x) => t + (taskById(x.id).difficulty[n] ?? 0), 0);
        expect(sum, `mission ${m} at ${n}`).toBe(s.target);
        expect(offerIsPlayable(s.tasks.map((t) => taskById(t.id).spec), n, s.totalTricks)).toBe(true);
      }
    }
  });
});
