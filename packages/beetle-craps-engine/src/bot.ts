// Beetle Craps bots. They see only a PlayerView (never full state).
//
// All levels share one expected-cost model. Taking a card has a "danger" (rises steeply with the
// face-up beetles of that kind in the taker's row; instant loss at 4 or with an empty hand).
//
// Receiving: estimate P(claim is true) from the claimant's honesty and card counting (how many of
// the claimed kind are still unaccounted for), then compare the expected cost of saying "true",
// saying "false" and peeking-and-passing (which uses the real card once seen).
// Offering / passing: for every (card, target, claim) estimate how the target will react and how
// likely each of us is to end up holding the card; pick the cheapest for me / worst for them.
//
// easy:   the normal model with noisy beliefs and a very loose choice (plus the odd random move).
// normal: card counting from my own hand and the rows, a flat prior on honesty, targets modelled
//         as "believes the claim in proportion to how plausible it is".
// hard:   adds public history (how often each player's claims turned out true when revealed), models
//         the target as a cost-minimising receiver (including its own danger) and mixes its bluffs
//         with a soft-max instead of always playing the single best move.

import type { Action, PlayerView, ChainStep } from "./types";
import { LOSE_AT, NUM_TYPES } from "./playerCounts";
import { chooseInhuman } from "./inhuman";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";
type BaseLevel = "easy" | "normal" | "hard";

/** Think-time (ms) for the strong levels when they run in a player's browser (see the worker's delegation). */
export const CLIENT_BOT_BUDGET_MS = { hard: 20, inhuman: 400 } as const;

type Rng = () => number;
export interface BotOptions {
  budgetMs?: number;
}

interface Params {
  gamma: number; // how strongly card counting shifts belief
  history: boolean; // use public lying statistics
  modelReceiver: boolean; // model targets as cost-minimising receivers
  temp: number; // soft-max temperature over costs (higher = looser)
  beliefNoise: number;
  randomChance: number;
  aggression: number; // value of hurting someone else relative to avoiding harm
}
const PARAMS: Record<BaseLevel, Params> = {
  easy: { gamma: 0.4, history: false, modelReceiver: false, temp: 0.3, beliefNoise: 0.25, randomChance: 0.12, aggression: 0.3 },
  normal: { gamma: 0.7, history: false, modelReceiver: false, temp: 0.02, beliefNoise: 0, randomChance: 0, aggression: 0.5 },
  hard: { gamma: 1, history: true, modelReceiver: true, temp: 0.04, beliefNoise: 0, randomChance: 0, aggression: 0.6 },
};

interface Ctx {
  v: PlayerView;
  me: number;
  n: number;
  P: Params;
  rng: Rng;
  mine: number[]; // my hand per kind
  pubRem: number[]; // kinds not face up (public view)
  myRem: number[]; // kinds not face up and not in my hand
  honest: number[]; // per seat: estimated P(a claim by them is true)
}

function buildCtx(v: PlayerView, level: BaseLevel, rng: Rng): Ctx {
  const me = v.viewer as number;
  const P = PARAMS[level];
  const mine = new Array(NUM_TYPES).fill(0);
  for (const c of v.seats[me].hand ?? []) mine[c]++;
  const pubRem = new Array(NUM_TYPES).fill(8);
  for (const s of v.seats) for (let k = 0; k < NUM_TYPES; k++) pubRem[k] -= s.row[k];
  const myRem = pubRem.map((r, k) => Math.max(0, r - mine[k]));
  const honest = new Array(v.numPlayers).fill(0.5);
  if (P.history) {
    const t = new Array(v.numPlayers).fill(0);
    const tot = new Array(v.numPlayers).fill(0);
    for (const r of v.history) {
      for (const st of r.chain) {
        tot[st.from]++;
        if (st.claim === r.card) t[st.from]++;
      }
    }
    // A fair mix of truth and lies is the prior: 2 pseudo-claims at 40% truthful.
    for (let i = 0; i < v.numPlayers; i++) honest[i] = (t[i] + 0.8) / (tot[i] + 2);
  }
  return { v, me, n: v.numPlayers, P, rng, mine, pubRem, myRem, honest };
}

/** Cost of `seat` taking a card of kind `x` (1 = losing). `hand` = cards they would hold when it is their turn again. */
function danger(c: Ctx, seat: number, x: number, hand: number): number {
  const cnt = c.v.seats[seat].row[x];
  if (cnt >= LOSE_AT - 1) return 1;
  if (hand <= 0) return 1;
  const base = [0.03, 0.11, 0.38][cnt];
  return base + (hand <= 2 ? 0.05 : 0);
}

/** P(the latest claim is true), given the claimant, what is still unaccounted for, and the chain of claims. */
function pTrue(c: Ctx, claimer: number, k: number, chain: readonly ChainStep[], rem: number[]): number {
  if (rem[k] <= 0) return 0.002;
  const total = rem.reduce((a, b) => a + b, 0) || 1;
  const ratio = rem[k] / (total / NUM_TYPES);
  const h = Math.min(0.95, Math.max(0.05, c.honest[claimer]));
  const odds = (h / (1 - h)) * Math.pow(ratio, c.P.gamma);
  let p = odds / (1 + odds);
  const distinct = new Set(chain.map((s) => s.claim)).size;
  p *= Math.pow(0.8, distinct - 1);
  return Math.min(0.98, Math.max(0.02, p));
}

/** Distribution of the card's kind given it is NOT `k` (proportional to what is unaccounted for). */
function otherDist(rem: number[], k: number): number[] {
  const d = rem.map((r, x) => (x === k ? 0 : Math.max(0.01, r)));
  const s = d.reduce((a, b) => a + b, 0);
  return d.map((x) => x / s);
}

/** Expected cost for receiver `r` of answering true / false when it believes the claim `k` is true with probability p. */
function verdictCosts(c: Ctx, r: number, passer: number, k: number, p: number, rem: number[]): { t: number; f: number } {
  const w = c.P.aggression;
  const dist = otherDist(rem, k);
  const hr = c.v.seats[r].handCount, hq = c.v.seats[passer].handCount;
  let otherMe = 0, otherPasser = 0;
  for (let x = 0; x < NUM_TYPES; x++) {
    if (!dist[x]) continue;
    otherMe += dist[x] * danger(c, r, x, hr);
    otherPasser += dist[x] * danger(c, passer, x, hq);
  }
  return {
    t: p * -w * danger(c, passer, k, hq) + (1 - p) * otherMe,
    f: (1 - p) * -w * otherPasser + p * danger(c, r, k, hr),
  };
}

/**
 * Cost to `me` of handing card kind `x` to `target` with claim `k` (lower is better).
 * `chain` is the chain so far, before this claim.
 */
function giveCost(c: Ctx, x: number, target: number, k: number, chain: readonly ChainStep[], seenAfter: number): number {
  const w = c.P.aggression;
  const me = c.me;
  const full = [...chain, { from: me, to: target, claim: k }];
  const pBelieve = pTrue(c, me, k, full, c.pubRem);
  let sTrue: number;
  let pp: number;
  const moreTargets = c.n - seenAfter > 0;
  if (c.P.modelReceiver) {
    const vc = verdictCosts(c, target, me, k, pBelieve, c.pubRem);
    sTrue = 1 / (1 + Math.exp((vc.t - vc.f) * 9));
    const callCost = Math.min(vc.t, vc.f);
    pp = moreTargets ? 0.7 / (1 + Math.exp(-(callCost - 0.1) * 12)) : 0;
  } else {
    sTrue = pBelieve;
    pp = moreTargets ? 0.3 : 0;
  }
  const claimTrue = x === k;
  const pMeTakes = claimTrue ? sTrue : 1 - sTrue;
  const pTargetTakes = 1 - pMeTakes;
  const myHand = c.v.seats[me].handCount - (chain.length === 0 ? 1 : 0);
  const dMe = danger(c, me, x, myHand);
  const dT = danger(c, target, x, c.v.seats[target].handCount);
  // When the receiver bounces it on, the card is unlikely to come back to me but is still a gamble: price it neutrally.
  return (1 - pp) * (pMeTakes * dMe - w * pTargetTakes * dT) + pp * 0.02;
}

function pick<T>(c: Ctx, items: { item: T; cost: number }[]): T {
  if (c.P.randomChance > 0 && c.rng() < c.P.randomChance) return items[Math.floor(c.rng() * items.length)].item;
  let best = Infinity;
  for (const i of items) if (i.cost < best) best = i.cost;
  const T = c.P.temp;
  const ws = items.map((i) => Math.exp(-(i.cost - best) / T));
  let r = c.rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    r -= ws[i];
    if (r <= 0) return items[i].item;
  }
  return items[items.length - 1].item;
}

/** Best give for a known card: candidates (target, claim) with costs. */
function giveOptions(c: Ctx, x: number, targets: number[], chain: readonly ChainStep[], seenAfterFor: (t: number) => number): { item: { to: number; claim: number }; cost: number }[] {
  const out: { item: { to: number; claim: number }; cost: number }[] = [];
  for (const t of targets) {
    for (let k = 0; k < NUM_TYPES; k++) out.push({ item: { to: t, claim: k }, cost: giveCost(c, x, t, k, chain, seenAfterFor(t)) });
  }
  return out;
}

export function chooseBotAction(view: PlayerView, botLevel: BotLevel, rng: Rng = Math.random, botOpts: BotOptions = {}): Action {
  if (view.viewer === null) throw new Error("bots need a seat");
  if (botLevel === "inhuman") return chooseInhuman(view, rng, botOpts);
  const level: BaseLevel = botLevel;
  const c = buildCtx(view, level, rng);
  const me = c.me;
  const n = c.n;

  if (view.phase === "offer") {
    const opts: { item: Action; cost: number }[] = [];
    const targets: number[] = [];
    for (let i = 0; i < n; i++) if (i !== me) targets.push(i);
    for (const x of new Set(view.seats[me].hand ?? [])) {
      for (const g of giveOptions(c, x, targets, [], () => 2)) opts.push({ item: { type: "offer", card: x, to: g.item.to, claim: g.item.claim }, cost: g.cost });
    }
    return pick(c, opts);
  }

  const t = view.transit!;
  const targets: number[] = [];
  for (let i = 0; i < n; i++) if (i !== me && !t.seen.includes(i)) targets.push(i);

  if (t.peeked) {
    const x = t.card as number;
    const opts = giveOptions(c, x, targets, t.chain, (tg) => new Set([...t.seen, tg]).size).map((g) => ({ item: { type: "pass", to: g.item.to, claim: g.item.claim } as Action, cost: g.cost }));
    return pick(c, opts);
  }

  // Unseen card: call true, call false, or peek and pass.
  const k = t.claim;
  let p = pTrue(c, t.holder, k, t.chain, c.myRem);
  if (c.P.beliefNoise > 0) p = Math.min(0.98, Math.max(0.02, p + (c.rng() - 0.5) * 2 * c.P.beliefNoise));
  const vc = verdictCosts(c, me, t.holder, k, p, c.myRem);
  const opts: { item: Action; cost: number }[] = [
    { item: { type: "call", verdict: true }, cost: vc.t },
    { item: { type: "call", verdict: false }, cost: vc.f },
  ];
  if (targets.length > 0) {
    // Expected cost of peeking: I will know the card, then give it away at the best price.
    const dist = otherDist(c.myRem, k);
    let exp = 0;
    for (let x = 0; x < NUM_TYPES; x++) {
      const px = x === k ? p : (1 - p) * dist[x];
      if (px < 1e-6) continue;
      let best = Infinity;
      // Looking at the card does not need the exact chain model: price the pass as an offer from me.
      for (const g of giveOptions(c, x, targets, t.chain, (tg) => new Set([...t.seen, me, tg]).size)) if (g.cost < best) best = g.cost;
      exp += px * best;
    }
    opts.push({ item: { type: "peek" }, cost: exp + 0.015 });
  }
  return pick(c, opts);
}
