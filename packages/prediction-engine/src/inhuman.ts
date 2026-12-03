// Prediction "inhuman" bot. Honest (sees only a PlayerView) but searches far harder than "hard":
//  - hidden cards are sampled consistent with everything public: shown voids, hand sizes, the fact
//    that special cards can never be set aside, and (Metropolis refinement) how well an opponent's
//    hand fits the open bet they announced;
//  - every shortlisted move is judged on the same sampled worlds by playing the round out;
//  - opponents' unknown bets are modelled from calibrated hand strength;
//  - the objective is the game, not the round: late in the game it maximises the chance to finish ahead
//    (which also makes it spoil a leader's exact prediction), early on it values its own points;
//  - the search stops early when one move is clearly best, and respects a wall-clock and a work budget.

import type { Action, PlayerView } from "./types";
import { ECHO, NUM_SUITS, bonusFor, type PlayerCount } from "./playerCounts";
import { isSpecial, suitOf } from "./rules";
import { chooseBotAction, betCandidates, buildCtx, normalDecision, now, quickPot, rollout, shuffleInPlace, type BotOptions, type Ctx, type Rng, type World } from "./bot";

/** Wall-clock budget (ms) the browser gives a delegated / solo bot decision. */
export const CLIENT_BOT_BUDGET_MS = { hard: 25, inhuman: 900 } as const;

/** Simulated plays per millisecond allowed (a cap independent of the clock so small budgets stay quick). */
const WORK_PER_MS = 700;

/** Calibrated: expected tricks of a remaining hand = K * sum of quickPot, by player count. */
const K_EST: Record<number, number> = { 2: 1.9, 3: 1.3, 4: 1.05, 5: 0.85, 6: 0.77 };
const BET_SD = 2;

interface Sample {
  hands: number[][];
  rest: number[];
}

const handEst = (h: readonly number[], trump: number, n: number): number => {
  let e = 0;
  for (const c of h) e += quickPot(c, trump);
  return e * K_EST[n];
};

/** Log-likelihood of the sampled hands given the open bets we know. */
function logLik(view: PlayerView, ctx: Ctx, hands: number[][]): number {
  let ll = 0;
  for (let j = 0; j < ctx.n; j++) {
    if (j === ctx.seat) continue;
    const b = view.seats[j].bet;
    if (b === null || view.phase === "bet") continue;
    const need = b - view.seats[j].tricksWon;
    const d = handEst(hands[j], ctx.trump, ctx.n) - need;
    ll -= (d * d) / (2 * BET_SD * BET_SD);
  }
  return ll;
}

function sample(view: PlayerView, ctx: Ctx, rnd: Rng, swaps: number): Sample | null {
  const n = ctx.n;
  const need = view.seats.map((s, i) => (i === ctx.seat ? 0 : s.handCount));
  const slots = ctx.unseen.length - need.reduce((a, b) => a + b, 0); // set-aside cards of the others
  if (slots < 0) return null;
  const hands: number[][] = view.seats.map(() => []);
  const rest: number[] = [];
  const cap = need.slice();
  let restCap = slots;
  const specials = ctx.unseen.filter(isSpecial);
  const suited = ctx.unseen.filter((c) => !isSpecial(c));
  shuffleInPlace(specials, rnd);
  const place = (c: number, allowRest: boolean): boolean => {
    const s = suitOf(c);
    let tot = 0;
    const w: number[] = [];
    for (let j = 0; j < n; j++) {
      const ok = j !== ctx.seat && cap[j] > 0 && !(s >= 0 && ctx.voids[j][s]);
      w.push(ok ? cap[j] : 0);
      tot += w[j];
    }
    const wr = allowRest ? restCap : 0;
    tot += wr;
    if (tot <= 0) return false;
    let r = rnd() * tot;
    for (let j = 0; j < n; j++) {
      if (r < w[j]) {
        hands[j].push(c);
        cap[j]--;
        return true;
      }
      r -= w[j];
    }
    rest.push(c);
    restCap--;
    return true;
  };
  for (const c of specials) if (!place(c, false)) return null;
  // most constrained suited cards first
  const ranked = suited.map((c) => {
    let k = 0;
    for (let j = 0; j < n; j++) if (j !== ctx.seat && !ctx.voids[j][suitOf(c)]) k++;
    return { c, k, r: rnd() };
  });
  ranked.sort((a, b) => a.k - b.k || a.r - b.r);
  for (const { c } of ranked) if (!place(c, true)) return null;
  hands[ctx.seat] = ctx.hand.slice();
  for (const h of hands) h.sort((a, b) => a - b);
  // Metropolis swaps toward hands that fit the open bets
  if (swaps > 0 && view.phase !== "bet" && view.seats.some((s, i) => i !== ctx.seat && s.bet !== null)) {
    let cur = logLik(view, ctx, hands);
    const opp: number[] = [];
    for (let j = 0; j < n; j++) if (j !== ctx.seat && hands[j].length > 0) opp.push(j);
    for (let t = 0; t < swaps && opp.length >= 1; t++) {
      const a = opp[Math.floor(rnd() * opp.length)];
      const ia = Math.floor(rnd() * hands[a].length);
      const x = hands[a][ia];
      const useRest = rest.length > 0 && (opp.length < 2 || rnd() < 0.25);
      if (useRest) {
        const ir = Math.floor(rnd() * rest.length);
        const y = rest[ir];
        const sy = suitOf(y);
        if (sy >= 0 && ctx.voids[a][sy]) continue;
        if (isSpecial(x)) continue;
        hands[a][ia] = y;
        const nl = logLik(view, ctx, hands);
        if (Math.log(rnd() + 1e-12) < nl - cur) {
          rest[ir] = x;
          cur = nl;
        } else hands[a][ia] = x;
      } else {
        if (opp.length < 2) continue;
        let b = opp[Math.floor(rnd() * opp.length)];
        if (b === a) b = opp[(opp.indexOf(a) + 1) % opp.length];
        const ib = Math.floor(rnd() * hands[b].length);
        const y = hands[b][ib];
        const sx = suitOf(x);
        const sy = suitOf(y);
        if ((sy >= 0 && ctx.voids[a][sy]) || (sx >= 0 && ctx.voids[b][sx])) continue;
        hands[a][ia] = y;
        hands[b][ib] = x;
        const nl = logLik(view, ctx, hands);
        if (Math.log(rnd() + 1e-12) < nl - cur) cur = nl;
        else {
          hands[a][ia] = x;
          hands[b][ib] = y;
        }
      }
    }
    for (const h of hands) h.sort((p, q) => p - q);
  }
  return { hands, rest };
}

/** Bet an opponent who has not bet yet would make with this full hand (mirrors the normal bot's rule). Returns the cards set aside. */
function modelBet(hand: readonly number[], trump: number, n: number, k: number): number[] {
  const suitedAll = hand.filter((c) => !isSpecial(c));
  let total = 0;
  const pots = new Map<number, number>();
  for (const c of hand) {
    const p = quickPot(c, trump) * K_EST[n];
    pots.set(c, p);
    total += p;
  }
  // keep the search small: the weakest 9 suited cards plus the 3 strongest are the plausible set-asides
  const byPot = suitedAll.slice().sort((a, b) => (pots.get(a) as number) - (pots.get(b) as number));
  const pool = byPot.length > 11 ? [...byPot.slice(0, 8), ...byPot.slice(-3)] : byPot;
  let best: number[] = pool.slice(0, k);
  let bs = -1e9;
  const cur: number[] = [];
  const rec = (start: number, value: number, removed: number) => {
    if (cur.length === k) {
      const est = total - removed;
      const sc = -Math.abs(value - est) - 0.04 * removed;
      if (sc > bs) {
        bs = sc;
        best = cur.slice();
      }
      return;
    }
    for (let i = start; i <= pool.length - (k - cur.length); i++) {
      cur.push(pool[i]);
      rec(i + 1, value + suitOf(pool[i]), removed + (pots.get(pool[i]) as number));
      cur.pop();
    }
  };
  rec(0, 0, 0);
  return best;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Utility of a finished simulated round for `me`: own points early, the game result late. */
function utility(view: PlayerView, w: World, me: number, bonus: number): number {
  const n = w.n;
  const left = view.rounds - view.round - 1; // rounds after this one
  const score = new Array<number>(n);
  const gain = new Array<number>(n);
  for (let j = 0; j < n; j++) {
    const t = w.won[j];
    gain[j] = w.forfeit[j] ? 0 : t + (t === w.bets[j] ? bonus : 0);
    score[j] = view.seats[j].score + gain[j];
  }
  let top = -1e9;
  for (let j = 0; j < n; j++) if (j !== me && score[j] > top) top = score[j];
  const margin = score[me] - top;
  const spread = 2 + 3.2 * left;
  // blend: own round gain keeps early decisions sensible, the margin term dominates near the end
  const wGame = left <= 1 ? 1 : left <= 3 ? 0.6 : 0.3;
  return (1 - 0.5 * wGame) * gain[me] + wGame * 4 * bonus * sigmoid((margin * 2) / spread);
}

function pickWorlds(view: PlayerView, ctx: Ctx, rnd: Rng): Sample | null {
  return sample(view, ctx, rnd, 14);
}

function oppBets(view: PlayerView, ctx: Ctx, hands: number[][]): number[] {
  return view.seats.map((s, i) => {
    if (i === ctx.seat) return s.bet as number;
    if (s.bet !== null) return s.bet;
    const e = handEst(hands[i], ctx.trump, ctx.n);
    return Math.max(s.tricksWon, Math.round(s.tricksWon + e));
  });
}

function playWorld(view: PlayerView, ctx: Ctx, hands: number[][]): World {
  const n = ctx.n;
  const trick = view.trick!;
  const played = trick.plays.map((p) => ({ seat: p.seat, card: p.card }));
  let t = played.length === 0 ? trick.leader : (played[played.length - 1].seat + 1) % n;
  const forfeit = view.seats.map((s) => s.forfeit);
  while (forfeit[t]) t = (t + 1) % n;
  return {
    n,
    trump: view.trump,
    hands: hands.map((h) => h.slice()),
    won: view.seats.map((s) => s.tricksWon),
    bets: oppBets(view, ctx, hands),
    forfeit,
    plays: played,
    leadSuit: trick.leadSuit,
    leader: trick.leader,
    tricksLeft: view.tricksTotal - view.trickNo,
    turn: t,
  };
}

interface Acc {
  sum: number[];
  sq: number[];
  count: number;
}

/** Early stop: after enough worlds, one candidate is ahead of all others by a clear margin. */
function decided(acc: Acc, minWorlds: number): boolean {
  if (acc.count < minWorlds) return false;
  const k = acc.sum.length;
  const mean = acc.sum.map((s) => s / acc.count);
  let bi = 0;
  for (let i = 1; i < k; i++) if (mean[i] > mean[bi]) bi = i;
  for (let i = 0; i < k; i++) {
    if (i === bi) continue;
    // paired difference needs per-world values; approximate with the larger of the two standard errors
    const se = Math.sqrt(Math.max(acc.sq[i] / acc.count - mean[i] ** 2, acc.sq[bi] / acc.count - mean[bi] ** 2) / acc.count) * 1.1;
    if (mean[bi] - mean[i] < 3.5 * se) return false;
  }
  return true;
}

function inhumanPlay(view: PlayerView, ctx: Ctx, rng: Rng, budgetMs: number): Action {
  const cands = normalDecision(view, ctx, rng, 0);
  if (cands.length === 1) return cands[0].action;
  const top = cands.slice(0, 9);
  const acc: Acc = { sum: new Array(top.length).fill(0), sq: new Array(top.length).fill(0), count: 0 };
  const counter = { moves: 0 };
  const cap = budgetMs * WORK_PER_MS;
  const t0 = now();
  const bonus = bonusFor(ctx.n as PlayerCount);
  while (acc.count < 4 || (counter.moves < cap && now() - t0 < budgetMs && acc.count < 4000)) {
    const sm = pickWorlds(view, ctx, rng);
    if (!sm) break;
    for (let k = 0; k < top.length; k++) {
      const a = top[k].action as { card: number; suit?: number };
      const w = playWorld(view, ctx, sm.hands);
      rollout(w, a.suit !== undefined ? { card: a.card, suit: a.suit } : { card: a.card }, counter);
      const u = utility(view, w, ctx.seat, bonus);
      acc.sum[k] += u;
      acc.sq[k] += u * u;
    }
    acc.count++;
    if (acc.count % 8 === 0 && decided(acc, 40)) break;
  }
  let best = 0;
  let bv = -1e9;
  for (let k = 0; k < top.length; k++) {
    const v = acc.sum[k] / Math.max(1, acc.count) + 0.05 * top[k].util;
    if (v > bv) (bv = v), (best = k);
  }
  return top[best].action;
}

function inhumanBet(view: PlayerView, ctx: Ctx, rng: Rng, budgetMs: number): Action {
  const cands = betCandidates(view, ctx, 0);
  const top = cands.slice(0, 10);
  const n = ctx.n;
  const k = view.betCount;
  const acc: Acc = { sum: new Array(top.length).fill(0), sq: new Array(top.length).fill(0), count: 0 };
  const counter = { moves: 0 };
  const cap = budgetMs * WORK_PER_MS;
  const t0 = now();
  const bonus = bonusFor(n as PlayerCount);
  const first = (view.dealer + 1) % n;
  while (acc.count < 4 || (counter.moves < cap && now() - t0 < budgetMs && acc.count < 1500)) {
    const sm = sample(view, ctx, rng, 0);
    if (!sm) break;
    // opponents who have not bet yet set aside cards per the bot model; the rest already did
    const base: number[][] = sm.hands.map((h, j) => {
      if (j === ctx.seat) return h;
      if (view.seats[j].betDone) return h;
      const drop = modelBet(h, ctx.trump, n, k);
      return h.filter((c) => !drop.includes(c));
    });
    for (let c = 0; c < top.length; c++) {
      const hands = base.map((h, j) => (j === ctx.seat ? ctx.hand.filter((x) => !top[c].cards.includes(x)) : h));
      const bets = hands.map((h, j) => {
        if (j === ctx.seat) return top[c].value;
        const b = view.seats[j].bet;
        if (b !== null) return b;
        // value of the cards that opponent set aside in this world
        if (!view.seats[j].betDone) {
          const full = sm.hands[j];
          const drop = full.filter((x) => !h.includes(x));
          return drop.reduce((s, x) => s + suitOf(x), 0);
        }
        return Math.round(handEst(h, ctx.trump, n));
      });
      const w: World = { n, trump: view.trump, hands, won: new Array(n).fill(0), bets, forfeit: new Array(n).fill(false), plays: [], leadSuit: null, leader: first, tricksLeft: view.tricksTotal, turn: first };
      rollout(w, null, counter);
      const u = utility(view, w, ctx.seat, bonus);
      acc.sum[c] += u;
      acc.sq[c] += u * u;
    }
    acc.count++;
    if (acc.count % 8 === 0 && decided(acc, 40)) break;
  }
  let best = 0;
  let bv = -1e9;
  for (let c = 0; c < top.length; c++) {
    const v = acc.sum[c] / Math.max(1, acc.count) + 0.1 * top[c].score;
    if (v > bv) (bv = v), (best = c);
  }
  return { type: "bet", cards: top[best].cards };
}

export function inhumanAction(view: PlayerView, rng: Rng = Math.random, opts: BotOptions = {}): Action {
  if (view.viewer === null) throw new Error("bots need a seat");
  const ctx = buildCtx(view);
  const budget = opts.budgetMs ?? CLIENT_BOT_BUDGET_MS.inhuman;
  const mode = (globalThis as any).process?.env?.INH_MODE;
  if (mode === "bet" && view.phase !== "bet") return chooseBotAction(view, "hard", rng, { budgetMs: 25 });
  if (mode === "play" && view.phase === "bet") return chooseBotAction(view, "hard", rng, { budgetMs: 25 });
  return view.phase === "bet" ? inhumanBet(view, ctx, rng, budget) : inhumanPlay(view, ctx, rng, budget);
}

void ECHO;
void NUM_SUITS;
