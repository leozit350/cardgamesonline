// "Inhuman" bot: determinized Monte-Carlo search. It only ever sees its PlayerView. Opponent hands are
// sampled consistent with everything public (own hand, the active show, cards scouted into hands,
// hand sizes); each candidate move (shortlisted by the heuristic) is then played out to the end of the
// round against the "normal" bot policy in every sampled world, with common random numbers across
// candidates, and the candidates are pruned by successive halving as evidence comes in.
// The flip-hand decision at round start is decided the same way (whole-round rollouts from the deal).

import type { Action, GameState, HeldCard, PlayerView } from "./types";
import { applyAction } from "./game";
import { viewFor } from "./view";
import { rolloutAction, rankedActions, sampleFlipWorlds, sampleWorldsFor, stateFromWorld } from "./bot";
import { mulberry32 } from "./rng";

const nowMs = (): number => {
  const p = (globalThis as unknown as { performance?: { now(): number } }).performance;
  return p ? p.now() : Date.now();
};

const TUNE = {
  maxCandidates: 8,
  halving: [4, 10, 24], // after this many worlds, keep the better half of the candidates
  prior: 0.12, // weight of the heuristic score added to the rollout mean (helps when few rollouts fit)
  maxAnalysis: 0.5, // opponent weight: value = mine - (w * max + (1 - w) * mean) of the others' round scores
  rolloutsPerMs: 1.2, // work cap: at most this many rollouts per ms of budget (keeps small test budgets quick)
};

/** Plays `st` to the end of the round with the normal policy for every seat except those in `fixed` (not used). */
function rollout(st: GameState, rng: () => number): GameState {
  let guard = 0;
  while ((st.phase === "play" || st.phase === "flip") && guard++ < 600) {
    let seat: number;
    if (st.phase === "flip") seat = st.players.findIndex((p) => !p.flipDecided);
    else seat = st.turn;
    st = applyAction(st, seat, rolloutAction(viewFor(st, seat), rng)).state;
  }
  return st;
}

function outcome(st: GameState, me: number): number {
  const last = (i: number) => {
    const r = st.players[i].roundScores;
    return r[r.length - 1] ?? 0;
  };
  const others: number[] = [];
  for (let i = 0; i < st.players.length; i++) if (i !== me) others.push(last(i));
  const mean = others.reduce((a, b) => a + b, 0) / others.length;
  const max = Math.max(...others);
  return last(me) - (TUNE.maxAnalysis * max + (1 - TUNE.maxAnalysis) * mean);
}

interface Cand {
  action: Action;
  prior: number;
  sum: number;
  n: number;
  alive: boolean;
}

function search(
  view: PlayerView,
  cands: Cand[],
  worlds: HeldCard[][][],
  rng: () => number,
  budget: number,
  t0: number,
  makeState: (hands: HeldCard[][]) => GameState,
): Action {
  const me = view.viewer!;
  const deadline = t0 + budget;
  const maxRollouts = Math.max(4, Math.floor(budget * TUNE.rolloutsPerMs));
  let rollouts = 0;
  let done = 0;
  for (const hands of worlds) {
    if (done >= 1 && (nowMs() >= deadline || rollouts >= maxRollouts)) break;
    const seed = Math.floor(rng() * 4294967296);
    const base = makeState(hands);
    for (const c of cands) {
      if (!c.alive) continue;
      if (done >= 1 && nowMs() >= deadline) break;
      let st: GameState;
      try {
        st = applyAction(base, me, c.action).state;
      } catch {
        c.alive = false;
        continue;
      }
      const end = rollout(st, mulberry32(seed));
      rollouts++;
      c.sum += outcome(end, me);
      c.n++;
    }
    done++;
    if (TUNE.halving.includes(done)) {
      const alive = cands.filter((c) => c.alive && c.n > 0).sort((a, b) => score(b) - score(a));
      const keep = Math.max(2, Math.ceil(alive.length / 2));
      alive.slice(keep).forEach((c) => (c.alive = false));
    }
  }
  const ranked = cands.filter((c) => c.n > 0).sort((a, b) => score(b) - score(a));
  return (ranked[0] ?? cands[0]).action;
}

function score(c: Cand): number {
  return c.n > 0 ? c.sum / c.n + TUNE.prior * c.prior : -Infinity;
}

export function chooseInhuman(view: PlayerView, rng: () => number, budgetMs: number, t0: number): Action {
  const seat = view.viewer;
  if (seat === null) throw new Error("bot needs a seat view");
  const me = view.seats[seat];
  if (!me.hand) throw new Error("bot needs its own hand");
  const budget = Math.max(0, budgetMs);

  if (view.phase === "flip") {
    if (me.flipDecided) throw new Error("already decided");
    const cands: Cand[] = [false, true].map((flip) => ({ action: { type: "flipHand", flip } as Action, prior: 0, sum: 0, n: 0, alive: true }));
    const worlds = sampleFlipWorlds(view, rng, 150);
    return search(view, cands, worlds, rng, budget, t0, (hands) => {
      const st = stateFromWorld(view, seat, hands);
      st.phase = "flip";
      st.turn = view.startSeat;
      st.players.forEach((p, i) => {
        p.flipDecided = view.seats[i].flipDecided;
        p.handPublic = p.hand.map(() => false);
      });
      return st;
    });
  }
  if (view.phase !== "play" || view.turn !== seat) throw new Error("not this bot's turn");

  const ranked = rankedActions(view);
  if (ranked.length === 0) throw new Error("no legal action");
  if (ranked.length === 1) return ranked[0].action;
  const cands: Cand[] = ranked.slice(0, TUNE.maxCandidates).map((o) => ({ action: o.action, prior: o.score, sum: 0, n: 0, alive: true }));
  const worlds = sampleWorldsFor(view, rng, 150);
  return search(view, cands, worlds, rng, budget, t0, (hands) => stateFromWorld(view, seat, hands));
}
