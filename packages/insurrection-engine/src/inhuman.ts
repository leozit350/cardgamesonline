// "Inhuman" bot: determinized Monte-Carlo search over the information it is allowed to see.
// It never reads hidden state. Each decision it
//   1. counts every card that is provably out of play (revealed cards, its own hand, the cards it drew in an exchange),
//   2. samples many complete "worlds": hidden cards of the opponents and the court deck drawn from what is still unseen,
//      with each opponent's sampled cards biased towards the roles they have claimed or blocked with and not been
//      refuted on (a Bayesian-style belief over their hidden roles),
//   3. plays each candidate move on every sampled world and rolls the game forward with the hard bot as the policy
//      for every seat (so opponents bluff, challenge and block the way a strong player would),
//   4. scores the position at the horizon (influence cards, coins, whether it is still alive) or at game end,
//   5. stops early once one move clearly beats the rest, otherwise uses the whole time budget.
import type { Action, GameEvent, GameState, PlayerView, Role } from "./types";
import { apply } from "./game";
import { viewFor, legalFromView } from "./view";
import { ACTIONS, COPIES, NUM_ROLES } from "./rules";
import { chooseBotAction, claimTable } from "./bot";

declare const performance: { now(): number } | undefined;
const now = (): number => (typeof performance !== "undefined" && performance ? performance.now() : Date.now());

/** Tunables (kept together so the strength tests can sweep them). */
export const INHUMAN_TUNING = {
  claimBoost: 2.0, // sampling weight of a role per standing claim (capped at 2 claims)
  horizonRounds: 2, // roll out this many full table rounds, then score
  cardValue: 6, // one influence card in coins
  logKeep: 60, // events handed to rollouts
  movesPerMs: 80, // work cap: rollout moves per ms of budget
};

/** Diagnostics of the last decision. */
export const inhumanStats = { worlds: 0, moves: 0, cands: 0 };

const key = (a: Action) => JSON.stringify(a);

/** Infer how the engine will resume after the loser I am about to pick has lost the card (not part of the view). */
function inferResume(log: GameEvent[]): "toBlock" | "execute" | "end" {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === "proven" || e.type === "failed") {
      let ctx: "action" | "block" | null = null;
      for (let j = i - 1; j >= 0; j--) {
        const c = log[j];
        if (c.type === "challenge") { ctx = c.context; break; }
      }
      if (e.type === "proven") return ctx === "action" ? "toBlock" : "end";
      return ctx === "action" ? "end" : "execute";
    }
    if (e.type === "allowed" || e.type === "action" || e.type === "turn") break;
  }
  return "end";
}

interface Belief {
  view: PlayerView;
  me: number;
  hand: Role[];
  drawn: Role[];
  unseen: number[];
  claims: Map<number, Map<Role, number>>;
  deckSize: number;
  resume: "toBlock" | "execute" | "end" | null;
}

function makeBelief(v: PlayerView): Belief {
  const me = v.viewer as number;
  const hand = v.seats[me].hand ?? [];
  const drawn = v.phase === "exchange" && v.exchangeCards ? v.exchangeCards.slice(hand.length) : [];
  const unseen = new Array<number>(NUM_ROLES).fill(COPIES);
  for (const s of v.seats) for (const r of s.revealed) unseen[r]--;
  for (const r of hand) unseen[r]--;
  for (const r of drawn) unseen[r]--;
  return { view: v, me, hand, drawn, unseen, claims: claimTable(v), deckSize: v.deckCount - drawn.length, resume: v.phase === "lose" ? inferResume(v.log) : null };
}

/** One complete world consistent with the public record, as a GameState the engine can run. */
function sampleWorld(b: Belief, rng: () => number): GameState {
  const v = b.view;
  const pool = b.unseen.slice();
  const boost = INHUMAN_TUNING.claimBoost;
  const draw = (seat: number | null): Role => {
    let total = 0;
    const w: number[] = [];
    for (let r = 0; r < NUM_ROLES; r++) {
      const claimed = seat === null ? 0 : Math.min(2, b.claims.get(seat)?.get(r) ?? 0);
      const x = pool[r] > 0 ? pool[r] * (1 + boost * claimed) : 0;
      w.push(x);
      total += x;
    }
    let t = rng() * total;
    for (let r = 0; r < NUM_ROLES; r++) { t -= w[r]; if (t <= 0 && w[r] > 0) { pool[r]--; return r; } }
    for (let r = NUM_ROLES - 1; r >= 0; r--) if (pool[r] > 0) { pool[r]--; return r; }
    return 0;
  };
  const order = v.seats.filter((s) => s.seat !== b.me && s.cardCount > 0).map((s) => s.seat);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const cards = new Map<number, Role[]>();
  for (const seat of order) { const c: Role[] = []; for (let k = 0; k < v.seats[seat].cardCount; k++) c.push(draw(seat)); cards.set(seat, c); }
  const deck: Role[] = [];
  for (let k = 0; k < b.deckSize; k++) deck.push(draw(null));
  const p = v.pending;
  return {
    config: { numPlayers: v.numPlayers, seed: 1 },
    phase: v.phase,
    turn: v.turn,
    players: v.seats.map((s) => ({ cards: s.seat === b.me ? b.hand.slice() : cards.get(s.seat) ?? [], revealed: s.revealed.slice(), coins: s.coins })),
    deck,
    pending: p ? { ...p, eligible: p.eligible.slice(), passed: p.passed.slice(), resume: b.resume, drawn: b.drawn.slice() } : null,
    winner: v.winner,
    log: v.log.slice(-INHUMAN_TUNING.logKeep),
    turnNo: v.turnNo,
    stageVersion: v.version,
    rngState: Math.floor(rng() * 4294967296) | 0,
    version: v.version,
  };
}

function actorOf(s: GameState, rng: () => number): number {
  const p = s.pending;
  switch (s.phase) {
    case "action": return s.turn;
    case "lose": return p!.loser!;
    case "exchange": return p!.actor;
    case "window": {
      const open = p!.eligible.filter((i) => !p!.passed.includes(i));
      return open.length ? open[Math.floor(rng() * open.length)] : -1;
    }
    default: return -1;
  }
}

/** Static score of a position for `me` in 0..1. */
function evaluate(s: GameState, me: number): number {
  if (s.phase === "gameOver") return s.winner === me ? 1 : 0;
  if (s.players[me].cards.length === 0) return 0;
  const cv = INHUMAN_TUNING.cardValue;
  let mine = 0, total = 0;
  s.players.forEach((p, i) => {
    if (p.cards.length === 0) return;
    const x = p.cards.length * cv + Math.min(p.coins, 10);
    total += x;
    if (i === me) mine = x;
  });
  return mine / total;
}

function rollout(s0: GameState, me: number, rng: () => number, budget: { moves: number }): number {
  let s = s0;
  const alive = s.players.filter((p) => p.cards.length > 0).length;
  const stopTurn = s.turnNo + INHUMAN_TUNING.horizonRounds * alive;
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 400) {
    if (s.phase === "action" && s.turnNo >= stopTurn) break;
    const seat = actorOf(s, rng);
    try {
      if (seat < 0) { s = apply(s, -1, { type: "windowTimeout" }).state; continue; }
      budget.moves++;
      s = apply(s, seat, chooseBotAction(viewFor(s, seat), "hard", rng)).state;
    } catch { return evaluate(s, me); }
  }
  return evaluate(s, me);
}

function threatOf(v: PlayerView, seat: number): number {
  const s = v.seats[seat];
  return s.coins * 0.6 + s.cardCount + (s.coins >= 7 ? 3 : 0);
}

/** Cut the move list: for each targeted action keep only the two most threatening targets. */
function prune(v: PlayerView, legal: Action[]): Action[] {
  if (v.phase !== "action") return legal;
  const out: Action[] = [];
  const byKind = new Map<string, Action[]>();
  for (const a of legal) {
    if (a.type !== "act") continue;
    if (!ACTIONS[a.kind].needsTarget) { out.push(a); continue; }
    if (a.kind === "steal" && v.seats[a.target as number].coins === 0) continue;
    const l = byKind.get(a.kind) ?? [];
    l.push(a);
    byKind.set(a.kind, l);
  }
  for (const l of byKind.values()) {
    l.sort((x, y) => threatOf(v, (y as { target: number }).target) - threatOf(v, (x as { target: number }).target));
    out.push(...l.slice(0, 2));
  }
  return out.length ? out : legal;
}

export function chooseInhuman(view: PlayerView, rng: () => number = Math.random, budgetMs = 1500): Action {
  const legal = legalFromView(view);
  if (legal.length === 0) throw new Error("bot has no legal action");
  if (legal.length === 1) return legal[0];
  const hardPick = chooseBotAction(view, "hard", rng);
  let cands = prune(view, legal);
  if (!cands.some((a) => key(a) === key(hardPick))) cands = [...cands, hardPick];
  if (cands.length === 1) return cands[0];

  const b = makeBelief(view);
  const me = b.me;
  const n = cands.length;
  const alive = new Array<boolean>(n).fill(true);
  const hist: number[][] = cands.map(() => []);
  const t0 = now();
  const work = { moves: 0 };
  const maxMoves = Math.max(200, budgetMs * INHUMAN_TUNING.movesPerMs);
  let worlds = 0;
  while (worlds < 4000) {
    if (worlds >= 8 && (now() - t0 >= budgetMs || work.moves >= maxMoves)) break;
    const world = sampleWorld(b, rng);
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      let val: number;
      try { val = rollout(apply(world, me, cands[i]).state, me, rng, work); } catch { val = 0; }
      hist[i][worlds] = val;
    }
    worlds++;
    if (worlds >= 20 && worlds % 8 === 0) {
      // Drop moves that are clearly worse than the best (paired over the same worlds); stop when one is clearly best.
      const mean = (i: number) => { let t = 0; for (let w = 0; w < worlds; w++) t += hist[i][w]; return t / worlds; };
      let best = -1, bm = -Infinity;
      for (let i = 0; i < n; i++) if (alive[i]) { const m = mean(i); if (m > bm) { bm = m; best = i; } }
      let live = 1;
      for (let i = 0; i < n; i++) {
        if (!alive[i] || i === best) continue;
        let d = 0, d2 = 0;
        for (let w = 0; w < worlds; w++) { const x = hist[best][w] - hist[i][w]; d += x; d2 += x * x; }
        const m = d / worlds;
        const se = Math.sqrt(Math.max(1e-9, d2 / worlds - m * m) / worlds);
        if (m > 3 * se && m > 0.01) alive[i] = false; else live++;
      }
      if (live <= 1) break;
    }
  }
  inhumanStats.worlds = worlds; inhumanStats.moves = work.moves; inhumanStats.cands = n;
  // Compare only moves that were evaluated on every world (the survivors).
  let best = 0, bm = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!alive[i] || hist[i].length < worlds) continue;
    let t = 0;
    for (let w = 0; w < worlds; w++) t += hist[i][w];
    if (t / worlds > bm) { bm = t / worlds; best = i; }
  }
  return cands[best];
}
