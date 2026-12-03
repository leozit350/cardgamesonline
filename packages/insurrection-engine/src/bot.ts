// Bots see only a PlayerView (never the full state).
import type { Action, ActionKind, PlayerView, Role } from "./types";
import { ACTIONS, COPIES, CORSAIR, ENVOY, INFILTRATOR, NUM_ROLES, SENTINEL, TREASURER } from "./rules";
import { legalFromView } from "./view";
import { chooseInhuman } from "./inhuman";
import { CLIENT_BOT_BUDGET_MS } from "./protocol";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

const INFL = 5; // one influence card, in coins

/** Claims still standing for each seat (role -> count of unrefuted claims since the seat last swapped cards). */
export function claimTable(v: PlayerView): Map<number, Map<Role, number>> {
  const t = new Map<number, Map<Role, number>>();
  const get = (seat: number) => {
    let m = t.get(seat);
    if (!m) t.set(seat, (m = new Map()));
    return m;
  };
  for (const e of v.log) {
    if (e.type === "action" && e.claim !== null) get(e.seat).set(e.claim, (get(e.seat).get(e.claim) ?? 0) + 1);
    else if (e.type === "block") get(e.seat).set(e.role, (get(e.seat).get(e.role) ?? 0) + 1);
    else if (e.type === "proven" || e.type === "failed") get(e.seat).delete(e.role);
    else if (e.type === "exchangeDone") for (const [r, c] of get(e.seat)) get(e.seat).set(r, c / 2);
  }
  return t;
}

interface Ctx {
  v: PlayerView;
  me: number;
  level: BotLevel;
  rng: () => number;
  hand: Role[];
  /** Copies of each role not visible to me (other hands and the court deck). */
  unseen: number[];
  hidden: number;
  claims: Map<number, Map<Role, number>>;
}

function makeCtx(v: PlayerView, level: BotLevel, rng: () => number): Ctx {
  const me = v.viewer as number;
  const hand = v.seats[me].hand ?? [];
  const unseen = new Array<number>(NUM_ROLES).fill(COPIES);
  for (const s of v.seats) for (const r of s.revealed) unseen[r]--;
  for (const r of hand) unseen[r]--;
  const hidden = unseen.reduce((a, b) => a + b, 0);
  return { v, me, level, rng, hand, unseen, hidden, claims: claimTable(v) };
}

/** Chance that `seat` holds `role` face down, as I see it. */
function holdProb(c: Ctx, seat: number, role: Role): number {
  const k = c.v.seats[seat].cardCount;
  if (k === 0) return 0;
  if (seat === c.me) return c.hand.includes(role) ? 1 : 0;
  const u = c.unseen[role];
  if (u <= 0) return 0;
  const prior = 1 - Math.pow(1 - u / Math.max(1, c.hidden), k);
  const claimed = c.claims.get(seat)?.get(role) ?? 0;
  if (c.level === "hard") {
    // Players mostly claim what they hold (about 80% of challenged claims were true in self-play).
    const odds = (prior / (1 - prior + 1e-9)) * Math.pow(2.4, Math.min(claimed, 2)) * 1.6;
    return Math.min(0.97, odds / (1 + odds));
  }
  if (c.level === "normal") return Math.min(0.95, prior * 0.5 + 0.4);
  return Math.min(0.95, prior * 0.5 + 0.4);
}

/** How believable a claim of `role` by me is to the table (their view: my own hand unknown). */
function believability(c: Ctx, role: Role): number {
  let revealed = 0;
  for (const s of c.v.seats) for (const r of s.revealed) if (r === role) revealed++;
  const totalRevealed = c.v.seats.reduce((a, s) => a + s.revealed.length, 0);
  const u = COPIES - revealed;
  if (u <= 0) return 0;
  const k = c.v.seats[c.me].cardCount;
  const prior = 1 - Math.pow(1 - u / Math.max(1, 15 - totalRevealed), k);
  const claimed = c.claims.get(c.me)?.get(role) ?? 0;
  const odds = (prior / (1 - prior + 1e-9)) * Math.pow(2.0, Math.min(claimed, 2));
  return Math.min(0.97, odds / (1 + odds));
}

/** Chance that somebody among `opponents` challenges a claim of `role` by me. */
function pChallenged(c: Ctx, role: Role, opponents: number): number {
  const bel = believability(c, role);
  const q = c.level === "hard" ? 0.04 + 0.4 * (1 - bel) : 0.1 + 0.15 * (1 - bel);
  return 1 - Math.pow(1 - q, opponents);
}

const aliveOthers = (c: Ctx): number[] => c.v.seats.filter((s) => s.alive && s.seat !== c.me).map((s) => s.seat);

function threat(c: Ctx, seat: number): number {
  const s = c.v.seats[seat];
  let t = s.coins * 0.6 + s.cardCount * 1.0;
  if (s.coins >= 7) t += 3;
  if (c.level === "hard") {
    t += holdProb(c, seat, INFILTRATOR) * 1.2 + holdProb(c, seat, TREASURER) * 0.4;
    if (s.cardCount === 1) t += 0.5;
  }
  return t;
}

// ------------------------------------------------------------------ choosing an action on my turn

interface Scored {
  action: Action;
  score: number;
}

function scoreActions(c: Ctx, legal: Action[]): Scored[] {
  const me = c.v.seats[c.me];
  const opps = aliveOthers(c);
  const hold = (r: Role) => c.hand.includes(r);
  const noise = c.level === "easy" ? 3.0 : c.level === "normal" ? 0.9 : 0.35;
  const out: Scored[] = [];
  const pBlockAid = 1 - opps.reduce((a, o) => a * (1 - 0.7 * holdProb(c, o, TREASURER)), 1);
  const dangerous = opps.filter((o) => c.v.seats[o].coins >= 6);
  for (const a of legal) {
    if (a.type !== "act") continue;
    const info = ACTIONS[a.kind];
    const t = a.target ?? null;
    let score = 0;
    const bluff = info.claim !== null && !hold(info.claim);
    const pc = bluff ? pChallenged(c, info.claim as Role, opps.length) : 0;
    const bluffCost = bluff ? pc * (INFL + 1) * (c.level === "easy" ? 0.4 : 1) * (me.cardCount === 1 ? 1.5 : 1) : 0;
    switch (a.kind) {
      case "income":
        score = 1;
        break;
      case "aid":
        score = 2 * (1 - pBlockAid);
        break;
      case "tax":
        score = 3 * (1 - pc) - bluffCost;
        break;
      case "steal": {
        const tp = t as number;
        const amt = Math.min(2, c.v.seats[tp].coins);
        const pBlock = 0.75 * (1 - (1 - holdProb(c, tp, CORSAIR)) * (1 - holdProb(c, tp, ENVOY)));
        score = amt * (1 - pc) * (1 - pBlock) + amt * 0.5 * (1 - pBlock) - bluffCost;
        if (c.v.seats[tp].coins >= 7) score += 1.5;
        if (amt === 0) score = -9;
        break;
      }
      case "assassinate": {
        const tp = t as number;
        const ts = c.v.seats[tp];
        const pBlock = ts.cardCount === 1 ? Math.max(0.5, holdProb(c, tp, SENTINEL)) : 0.75 * holdProb(c, tp, SENTINEL);
        const value = INFL * (ts.cardCount === 1 ? 1.35 : 1) * (1 - pBlock) * (1 - pc);
        score = value + (threat(c, tp) - 3) * 0.3 - ACTIONS.assassinate.cost * 0.8 - bluffCost;
        if (ts.coins >= 7) score += 1.5;
        break;
      }
      case "exchange":
        score = (bluff ? 0.5 : 1.2) * (1 - pc) - bluffCost + (hasWeakHand(c) && !justExchanged(c) ? 1.3 : 0);
        break;
      case "overthrow": {
        const tp = t as number;
        score = 30 + threat(c, tp);
        break;
      }
    }
    if (c.level !== "easy" && dangerous.length && t !== null && dangerous.includes(t) && (a.kind === "steal" || a.kind === "assassinate")) score += 1;
    score += (c.rng() - 0.5) * 2 * noise;
    out.push({ action: a, score });
  }
  return out;
}

const ROLE_VALUE: Record<number, number> = { [TREASURER]: 3.0, [INFILTRATOR]: 3.2, [CORSAIR]: 2.6, [ENVOY]: 2.0, [SENTINEL]: 2.4 };

/** My previous action was an exchange: don't loop on it (guarantees the economy keeps moving). */
function justExchanged(c: Ctx): boolean {
  for (let i = c.v.log.length - 1; i >= 0; i--) {
    const e = c.v.log[i];
    if (e.type === "action" && e.seat === c.me) return e.kind === "exchange";
  }
  return false;
}

function hasWeakHand(c: Ctx): boolean {
  return c.hand.length > 0 && c.hand.every((r) => r === ENVOY || r === SENTINEL);
}

function cardWorth(c: Ctx, role: Role, kept: Role[]): number {
  let w = ROLE_VALUE[role] ?? 2;
  if (kept.filter((r) => r === role).length > 0) w -= 1.2; // duplicate
  if (c.level === "hard") {
    const claimed = c.claims.get(c.me)?.get(role) ?? 0;
    w += Math.min(claimed, 2) * 0.8; // keep what I have been claiming
  }
  return w;
}

function chooseAct(c: Ctx, legal: Action[]): Action {
  const acts = legal.filter((a) => a.type === "act");
  if (c.level === "easy" && c.rng() < 0.3) return acts[Math.floor(c.rng() * acts.length)];
  const forced = acts.filter((a) => a.type === "act" && a.kind === "overthrow");
  if (forced.length && (c.v.mustOverthrow || c.level !== "easy" || c.rng() < 0.7)) {
    return pick(scoreActions(c, forced));
  }
  return pick(scoreActions(c, acts.filter((a) => !(a.type === "act" && a.kind === "overthrow"))));
}

function pick(scored: Scored[]): Action {
  let best = scored[0];
  for (const s of scored) if (s.score > best.score) best = s;
  return best.action;
}

// ------------------------------------------------------------------ responding in a window

function chooseWindow(c: Ctx, legal: Action[]): Action {
  const p = c.v.pending!;
  const allow: Action = { type: "allow" };
  const me = c.v.seats[c.me];
  const opps = aliveOthers(c);
  if (p.stage === "challengeAction" || p.stage === "challengeBlock") {
    const ctxBlock = p.stage === "challengeBlock";
    const claimer = ctxBlock ? (p.blocker as number) : p.actor;
    const role = (ctxBlock ? p.blockRole : p.claim) as Role;
    const pHas = holdProb(c, claimer, role);
    if (pHas <= 0) return legal.some((a) => a.type === "challenge") ? { type: "challenge" } : allow;
    const claimerCards = c.v.seats[claimer].cardCount;
    let effect = 0.15;
    if (!ctxBlock && p.target === c.me) {
      effect = p.kind === "assassinate" ? 1.1 : p.kind === "steal" ? 0.3 : 0;
      // A claim aimed at my last card: being wrong costs nothing extra if I would die anyway.
    }
    if (ctxBlock && p.actor === c.me) effect = 0.8;
    let lossIfWrong = me.cardCount === 1 ? 1.9 : 1.0;
    if (!ctxBlock && p.kind === "assassinate" && p.target === c.me && me.cardCount === 1 && !c.hand.includes(SENTINEL)) lossIfWrong = 0.5;
    const gain = 1 + effect + (claimerCards === 1 ? 0.3 : 0) + (c.v.seats[claimer].coins >= 7 ? 0.2 : 0);
    const ev = (1 - pHas) * gain - pHas * lossIfWrong;
    const noise = c.level === "easy" ? 0.5 : c.level === "normal" ? 0.12 : 0.04;
    const thresh = c.level === "easy" ? 0.35 : 0;
    // Others may already challenge: with many opponents the marginal value of piling on is lower.
    const share = c.level === "hard" ? 1 - 0.08 * Math.max(0, opps.length - 2) : 1;
    if (ev * share + (c.rng() - 0.5) * 2 * noise > thresh) return { type: "challenge" };
    return allow;
  }
  // stage "block"
  const blockRoles = ACTIONS[p.kind].blockers;
  const held = blockRoles.filter((r) => c.hand.includes(r));
  const lv = c.level;
  if (held.length) {
    const prob = lv === "easy" ? 0.5 : lv === "normal" ? 0.9 : 1;
    if (c.rng() < prob) return { type: "block", role: held[0] };
    return allow;
  }
  const pcA = pChallenged(c, blockRoles[0], 1);
  if (p.kind === "assassinate") {
    if (me.cardCount === 1) return lv === "easy" && c.rng() < 0.4 ? allow : { type: "block", role: SENTINEL };
    const bluff = lv === "easy" ? 0.05 : lv === "normal" ? 0.1 : pcA < 0.3 ? 0.45 : 0.05;
    return c.rng() < bluff ? { type: "block", role: SENTINEL } : allow;
  }
  if (p.kind === "steal") {
    const stolen = Math.min(2, me.coins);
    if (stolen === 0) return allow;
    const bluff = lv === "easy" ? 0.1 : lv === "normal" ? 0.2 : (1 - pcA) * stolen - pcA * INFL * 0.8 > 0 ? 0.6 : 0.05;
    return c.rng() < bluff ? { type: "block", role: blockRoles[c.rng() < 0.5 ? 0 : 1] } : allow;
  }
  // foreign aid: only bluff to stop a player from reaching the overthrow range
  const actor = c.v.seats[p.actor];
  const closing = actor.coins + 2 >= 7 && actor.coins < 7;
  const base = lv === "easy" ? 0.03 : lv === "normal" ? 0.08 : closing ? 0.5 * (1 - pcA) : 0.12 * (1 - pcA);
  return c.rng() < base ? { type: "block", role: TREASURER } : allow;
}

// ------------------------------------------------------------------ losing influence / exchange

function chooseLose(c: Ctx, legal: Action[]): Action {
  if (c.level === "easy") return legal[Math.floor(c.rng() * legal.length)];
  let best = legal[0];
  let bestW = Infinity;
  legal.forEach((a) => {
    if (a.type !== "lose") return;
    const role = c.hand[a.card];
    const others = c.hand.filter((_, i) => i !== a.card);
    const w = cardWorth(c, role, others) + (c.rng() - 0.5) * 0.2;
    if (w < bestW) {
      bestW = w;
      best = a;
    }
  });
  return best;
}

function chooseKeep(c: Ctx, legal: Action[]): Action {
  const pool = c.v.exchangeCards ?? [];
  if (c.level === "easy") return legal[Math.floor(c.rng() * legal.length)];
  let best = legal[0];
  let bestW = -Infinity;
  for (const a of legal) {
    if (a.type !== "keep") continue;
    const kept: Role[] = [];
    let w = 0;
    for (const i of a.keep) {
      w += cardWorth(c, pool[i], kept);
      kept.push(pool[i]);
    }
    w += (c.rng() - 0.5) * 0.2;
    if (w > bestW) {
      bestW = w;
      best = a;
    }
  }
  return best;
}

/** Never returns an illegal action; never stalls (falls back to the first legal action). */
export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts?: { budgetMs?: number }): Action {
  const legal = legalFromView(view);
  if (legal.length === 0) throw new Error("bot has no legal action");
  if (level === "inhuman") {
    let a: Action;
    try { a = chooseInhuman(view, rng, opts?.budgetMs ?? CLIENT_BOT_BUDGET_MS.inhuman); } catch { a = chooseBotAction(view, "hard", rng); }
    return legal.some((x) => JSON.stringify(x) === JSON.stringify(a)) ? a : legal[0];
  }
  const c = makeCtx(view, level, rng);
  let a: Action;
  try {
    switch (view.phase) {
      case "action": a = chooseAct(c, legal); break;
      case "window": a = chooseWindow(c, legal); break;
      case "lose": a = chooseLose(c, legal); break;
      case "exchange": a = chooseKeep(c, legal); break;
      default: a = legal[0];
    }
  } catch {
    a = legal[0];
  }
  const same = (x: Action) => JSON.stringify(x) === JSON.stringify(a);
  return legal.some(same) ? a : legal[0];
}

export type { ActionKind };
