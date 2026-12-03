// Beetle Craps "inhuman" bot. Honest: it sees only a PlayerView.
//
// What it does that "hard" does not:
//  * Exact card counting. A kind that cannot reach four any more is harmless; the cards in my own hand
//    are removed from the pool a claim is judged against, and a card I looked at is known exactly.
//  * Bayesian belief about a card in flight: P(card = claim) from the pool fractions and the passer's
//    learned truthfulness, kept separately for offering, passing the same claim on and changing the claim.
//  * Per-opponent models learned from this game's history: how often each seat tells the truth, and how
//    often each seat calls "true", calls "false" or peeks. They are blended with a model of a rational
//    receiver (who minimises their own chance of losing).
//  * Look-ahead through the pass-on chain (a receiver may peek and pass the card on, and so on) with a
//    value function that is a seat's share of the total "loss pressure" at the table, so it prefers loading
//    the player who is closest to losing, with the beetle kind they are weakest to.
//  * A soft-max over the best options, so its play is not a fixed function of the position.

import type { Action, ChainStep, PlayerView } from "./types";
import { LOSE_AT, NUM_TYPES } from "./playerCounts";

type Rng = () => number;
export interface InhumanOptions { budgetMs?: number }

const K = NUM_TYPES;

export const INHUMAN_PARAMS = {
  hazard: [0, 1.0, 0.25, 0.05, 0.01],
  power: 1.4,
  eps: 0.04,
  rootTemp: 0.01,
  actorTemp: 0.03,
  recvTemp: 0.05,
  peekThetaAdd: 0.05,
  peekKappa: 14,
  peekCap: 0.85,
  blendK: 5,
  statK: 4,
  maxDepth: 2,
};
type P = typeof INHUMAN_PARAMS;

interface Counts { t: number[][]; n: number[][]; recv: number[]; peek: number[]; callT: number[]; callF: number[] }

function learn(v: PlayerView): Counts {
  const n = v.numPlayers;
  const z = () => new Array(n).fill(0);
  const c: Counts = { t: [z(), z(), z()], n: [z(), z(), z()], recv: z(), peek: z(), callT: z(), callF: z() };
  for (const r of v.history) {
    for (let s = 0; s < r.chain.length; s++) {
      const st = r.chain[s];
      const role = s === 0 ? 0 : st.claim === r.chain[s - 1].claim ? 1 : 2;
      c.n[role][st.from]++;
      if (st.claim === r.card) c.t[role][st.from]++;
      c.recv[st.to]++;
      if (s < r.chain.length - 1) c.peek[st.to]++;
      else if (r.verdict) c.callT[st.to]++;
      else c.callF[st.to]++;
    }
  }
  return c;
}

interface Model {
  me: number;
  n: number;
  P: P;
  rng: Rng;
  rows: number[][];
  hands: number[];
  rem: number[]; // cards per kind not face up
  counts: Counts;
  pop: number[]; // population truth rate per role
  T: number[][][]; // T[taker][kind] = loss vector after taker takes that kind
  maxDepth: number;
}

function riskVec(M: Model): number[] {
  const P = M.P;
  const r = new Array(M.n);
  let tot = 0;
  for (let i = 0; i < M.n; i++) {
    let s = 0;
    for (let k = 0; k < K; k++) {
      const need = LOSE_AT - M.rows[i][k];
      if (need > M.rem[k] || need < 1) continue;
      s += P.hazard[need] * Math.min(1, M.rem[k] / (need + 2));
    }
    const h = M.hands[i];
    if (h <= 3) s += 0.12 * (4 - h);
    s = Math.pow(s + P.eps, P.power);
    r[i] = s;
    tot += s;
  }
  for (let i = 0; i < M.n; i++) r[i] /= tot;
  return r;
}

function buildT(M: Model): number[][][] {
  const T: number[][][] = [];
  for (let i = 0; i < M.n; i++) {
    T.push([]);
    for (let k = 0; k < K; k++) {
      let out: number[];
      if (M.rows[i][k] + 1 >= LOSE_AT || M.hands[i] <= 0) {
        out = new Array(M.n).fill(0);
        out[i] = 1;
      } else {
        M.rows[i][k]++;
        M.rem[k]--;
        out = riskVec(M);
        M.rows[i][k]--;
        M.rem[k]++;
      }
      T[i].push(out);
    }
  }
  return T;
}

function truthRate(M: Model, role: number, seat: number): number {
  const k = M.P.statK;
  return (M.counts.t[role][seat] + k * M.pop[role]) / (M.counts.n[role][seat] + k);
}

/** P(card = claim) as seen by someone who judges against `pool`. */
function belief(M: Model, passer: number, role: number, claim: number, pool: number[]): number {
  const tot = pool.reduce((a, b) => a + b, 0);
  if (tot <= 0 || pool[claim] <= 0) return 0.005;
  const f = pool[claim] / tot;
  const t = Math.min(0.97, Math.max(0.03, truthRate(M, role, passer)));
  const pt = t * f;
  const pl = ((1 - t) * (1 - f)) / (K - 1);
  return Math.min(0.99, Math.max(0.01, pt / (pt + pl)));
}

/** Distribution of the kind given it is not `claim` (proportional to the pool). */
function otherDist(pool: number[], claim: number): number[] {
  const d = pool.map((p, x) => (x === claim ? 0 : Math.max(0, p)));
  let s = d.reduce((a, b) => a + b, 0);
  if (s <= 0) {
    for (let x = 0; x < K; x++) d[x] = x === claim ? 0 : 1;
    s = K - 1;
  }
  return d.map((x) => x / s);
}

const sig = (x: number) => 1 / (1 + Math.exp(-x));

function popcount(m: number): number {
  let c = 0;
  while (m) { c += m & 1; m >>= 1; }
  return c;
}

/** How receiver `t` answers `claim` from `a`: [P(call true), P(call false), P(peek)]. `seen` includes a, not t. */
function receiverModel(M: Model, a: number, t: number, claim: number, role: number, seen: number): [number, number, number] {
  const P = M.P;
  const pB = belief(M, a, role, claim, M.rem);
  const d = otherDist(M.rem, claim);
  let cT = pB * M.T[a][claim][t];
  let cF = pB * M.T[t][claim][t];
  for (let x = 0; x < K; x++) {
    if (!d[x]) continue;
    cT += (1 - pB) * d[x] * M.T[t][x][t];
    cF += (1 - pB) * d[x] * M.T[a][x][t];
  }
  const canPeek = M.n - popcount(seen | (1 << t)) > 0;
  const cMin = Math.min(cT, cF);
  const pPeek = canPeek ? P.peekCap * sig((cMin - (1 / M.n + P.peekThetaAdd)) * P.peekKappa) : 0;
  const wT = Math.exp(-(cT - cMin) / P.recvTemp), wF = Math.exp(-(cF - cMin) / P.recvTemp);
  const mT = ((1 - pPeek) * wT) / (wT + wF), mF = ((1 - pPeek) * wF) / (wT + wF);
  const N = M.counts.recv[t];
  if (N === 0) return [mT, mF, pPeek];
  const pe = canPeek ? M.counts.peek[t] : 0;
  const ct = M.counts.callT[t], cf = M.counts.callF[t];
  const norm = pe + ct + cf || 1;
  const eT = ct / norm, eF = cf / norm, eP = pe / norm;
  const w = N / (N + P.blendK);
  const pT = (1 - w) * mT + w * eT, pF = (1 - w) * mF + w * eF, pP = (1 - w) * pPeek + w * eP;
  const s = pT + pF + pP;
  return [pT / s, pF / s, pP / s];
}

function addVec(out: number[], v: number[], w: number) {
  for (let i = 0; i < out.length; i++) out[i] += w * v[i];
}

/** Candidate claims for nested passers: the truth plus the two most plausible lies. */
function nestedClaims(M: Model, x: number): number[] {
  const ks = [...Array(K).keys()].filter((k) => k !== x).sort((p, q) => M.rem[q] - M.rem[p]);
  return [x, ks[0], ks[1]];
}

/** Expected loss vector when `a` (who knows kind `x`) hands it to `t` claiming `c`. `seen` = seats that saw it, incl. a. */
function respond(M: Model, x: number, a: number, t: number, c: number, role: number, seen: number, depth: number): number[] {
  const [pT, pF, pP] = receiverModel(M, a, t, c, role, seen);
  const out = new Array(M.n).fill(0);
  const claimTrue = x === c;
  addVec(out, claimTrue ? M.T[a][x] : M.T[t][x], pT);
  addVec(out, claimTrue ? M.T[t][x] : M.T[a][x], pF);
  if (pP > 1e-9) {
    if (depth + 1 > M.maxDepth) {
      addVec(out, M.T[a][x], pP * 0.5);
      addVec(out, M.T[t][x], pP * 0.5);
    } else addVec(out, passFrom(M, x, t, c, seen | (1 << t), depth + 1), pP);
  }
  return out;
}

/** `a` knows `x` and passes it on (prevClaim = the claim it received). Expected vector under a soft-max choice. */
function passFrom(M: Model, x: number, a: number, prevClaim: number, seen: number, depth: number): number[] {
  const claims = nestedClaims(M, x);
  const vecs: number[][] = [];
  let best = Infinity;
  for (let t = 0; t < M.n; t++) {
    if (seen & (1 << t)) continue;
    for (const c of claims) {
      const v = respond(M, x, a, t, c, c === prevClaim ? 1 : 2, seen, depth);
      vecs.push(v);
      if (v[a] < best) best = v[a];
    }
  }
  const out = new Array(M.n).fill(0);
  let ws = 0;
  for (const v of vecs) {
    const w = Math.exp(-(v[a] - best) / M.P.actorTemp);
    ws += w;
    addVec(out, v, w);
  }
  for (let i = 0; i < M.n; i++) out[i] /= ws;
  return out;
}

interface Opt { action: Action; cost: number }

/** All of my (target, claim) gives for card x, with cost = my loss probability. */
function giveOptions(M: Model, x: number, seen: number, prevClaim: number | null, mk: (to: number, claim: number) => Action): Opt[] {
  const out: Opt[] = [];
  for (let t = 0; t < M.n; t++) {
    if (seen & (1 << t)) continue;
    for (let c = 0; c < K; c++) {
      const role = prevClaim === null ? 0 : c === prevClaim ? 1 : 2;
      out.push({ action: mk(t, c), cost: respond(M, x, M.me, t, c, role, seen, 0)[M.me] });
    }
  }
  return out;
}

function pickSoft(M: Model, opts: Opt[]): Action {
  let best = Infinity;
  for (const o of opts) if (o.cost < best) best = o.cost;
  const ws = opts.map((o) => Math.exp(-(o.cost - best) / M.P.rootTemp));
  let r = M.rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < opts.length; i++) {
    r -= ws[i];
    if (r <= 0) return opts[i].action;
  }
  return opts[opts.length - 1].action;
}

export function chooseInhuman(view: PlayerView, rng: Rng = Math.random, _opts: InhumanOptions = {}, params: Partial<P> = {}): Action {
  if (view.viewer === null) throw new Error("bots need a seat");
  const P: P = { ...INHUMAN_PARAMS, ...params };
  const n = view.numPlayers;
  const me = view.viewer;
  const rows = view.seats.map((s) => s.row.slice());
  const rem = new Array(K).fill(8);
  for (const r of rows) for (let k = 0; k < K; k++) rem[k] -= r[k];
  const mine = new Array(K).fill(0);
  for (const c of view.seats[me].hand ?? []) mine[c]++;
  const poolMe = rem.map((r, k) => Math.max(0, r - mine[k]));
  const hands = view.seats.map((s) => s.handCount);
  const counts = learn(view);
  const pop = [0, 1, 2].map((role) => {
    const tt = counts.t[role].reduce((a, b) => a + b, 0), nn = counts.n[role].reduce((a, b) => a + b, 0);
    return (tt + 2 * 0.45) / (nn + 2);
  });
  const M: Model = { me, n, P, rng, rows, hands, rem, counts, pop, T: [], maxDepth: P.maxDepth };

  if (view.phase === "offer") {
    M.hands = hands.slice();
    M.hands[me]--;
    M.T = buildT(M);
    const all: Opt[] = [];
    for (const x of new Set(view.seats[me].hand ?? [])) {
      for (const o of giveOptions(M, x, 1 << me, null, (to, claim) => ({ type: "offer", card: x, to, claim }))) all.push(o);
    }
    return pickSoft(M, all);
  }

  M.T = buildT(M);
  const t = view.transit!;
  let seen = 0;
  for (const s of t.seen) seen |= 1 << s;
  const prev = t.chain.length > 1 ? t.chain[t.chain.length - 2].claim : null;
  const last: ChainStep = t.chain[t.chain.length - 1];
  const roleLast = prev === null ? 0 : last.claim === prev ? 1 : 2;
  const mkPass = (to: number, claim: number): Action => ({ type: "pass", to, claim });

  if (t.peeked) return pickSoft(M, giveOptions(M, t.card as number, seen, t.claim, mkPass));

  // Unseen card in front of me: call true / call false / peek.
  const k = t.claim;
  const passer = t.holder;
  const pB = belief(M, passer, roleLast, k, poolMe);
  const d = otherDist(poolMe, k);
  let cT = pB * M.T[passer][k][me], cF = pB * M.T[me][k][me];
  for (let x = 0; x < K; x++) {
    if (!d[x]) continue;
    cT += (1 - pB) * d[x] * M.T[me][x][me];
    cF += (1 - pB) * d[x] * M.T[passer][x][me];
  }
  const options: Opt[] = [
    { action: { type: "call", verdict: true }, cost: cT },
    { action: { type: "call", verdict: false }, cost: cF },
  ];
  let canPeek = false;
  for (let i = 0; i < n; i++) if (!(seen & (1 << i)) && i !== me) canPeek = true;
  if (canPeek) {
    const seenAfter = seen | (1 << me);
    let exp = 0;
    for (let x = 0; x < K; x++) {
      const px = x === k ? pB : (1 - pB) * d[x];
      if (px < 1e-6) continue;
      let best = Infinity;
      for (const o of giveOptions(M, x, seenAfter, k, mkPass)) if (o.cost < best) best = o.cost;
      exp += px * best;
    }
    options.push({ action: { type: "peek" }, cost: exp });
  }
  return pickSoft(M, options);
}
