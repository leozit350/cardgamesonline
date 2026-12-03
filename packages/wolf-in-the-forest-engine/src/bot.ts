// Wolf in the Woods bots. They see only a PlayerView (never full state).
//
// normal: every legal action is scored by a position estimate. The estimate takes the trick
//   outcome (known when following, a win chance when leading), guesses how many of the remaining
//   tricks the hand will take from the strength of the remaining cards, and looks the expected
//   score swing up in the band table (7-9 or 0-3 tricks are the sweet spots; 4-6 and 10+ hurt).
//   Powers are part of the estimate: a Magpie swap and a Mole burial are chosen by re-scoring
//   the position, sevens are worth a point, losing with the Moth keeps the lead.
// hard: determinized Monte Carlo. The unseen cards are dealt at random to the opponent hand and
//   the draw pile (known Magpie cards go to the opponent first), every candidate is played out
//   to the end of the round with a cheap band-targeting policy, and the average score swing
//   (blended with the normal estimate) decides. Bounded by a time AND a simulated-move cap.
// easy: normal with noise and occasional random slips.

import type { Action, Card, GameState, PlayerView, Suit, TrickPlay } from "./types";
import { TRICK_POINTS } from "./playerCounts";
import { applyMut, enumerateActions } from "./game";
import { allCards, legalPlays, same, sortHand, suitIndex, trickWinner } from "./rules";
import { shuffle } from "./rng";
import { chooseInhumanAction } from "./inhuman";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

/** Budgets (ms) the web client gives the strong bots when it computes them for a room (or solo). */
export const CLIENT_BOT_BUDGET_MS = { hard: 30, inhuman: 2000 } as const;

export interface BotOptions {
  /** Wall-clock budget for the hard bot (ms). Default 30. */
  budgetMs?: number;
  /** Cap on simulated plays for the hard bot (the Workers clock does not advance during CPU work). Default 300 per ms of budget (about 1.5 us per move). */
  maxMoves?: number;
  /** Cap on searched nodes for the inhuman bot (default 3000 per ms of budget). */
  maxNodes?: number;
  maxSamples?: number;
  stats?: { samples: number; depth: number; nodes: number };
}

const ALL = allCards();
const cidx = (c: Card): number => suitIndex(c.suit) * 11 + c.rank - 1;

/** Score swing of finishing a round with T tricks: own band points minus the opponent's. */
function bandDiff(t: number): number {
  const T = Math.max(0, Math.min(13, t));
  return TRICK_POINTS[T] - TRICK_POINTS[13 - T];
}

const PMF_CACHE = new Map<number, number[]>();
function pmf(n: number, p: number): number[] {
  const key = n * 1000 + Math.round(p * 100);
  const hit = PMF_CACHE.get(key);
  if (hit) return hit;
  let d = [1];
  for (let i = 0; i < n; i++) {
    const nd = new Array<number>(d.length + 1).fill(0);
    for (let k = 0; k < d.length; k++) {
      nd[k] += d[k] * (1 - p);
      nd[k + 1] += d[k] * p;
    }
    d = nd;
  }
  if (PMF_CACHE.size > 5000) PMF_CACHE.clear();
  PMF_CACHE.set(key, d);
  return d;
}

function expectedDiff(t: number, r: number, p: number): number {
  const d = pmf(r, p);
  let v = 0;
  for (let k = 0; k < d.length; k++) v += d[k] * bandDiff(t + k);
  return v;
}

/** Tricks-to-go table for the fast rollout policy (even odds on the remaining tricks). */
const EVEN: number[][] = [];
for (let t = 0; t <= 14; t++) {
  EVEN.push([]);
  for (let r = 0; r <= 13; r++) EVEN[t].push(expectedDiff(t, r, 0.5));
}

// ---------------------------------------------------------------- normal estimate

export interface Ctx {
  seat: number;
  hand: Card[];
  decree: Card;
  plays: TrickPlay[];
  trickNo: number;
  myTricks: number;
  played: Uint8Array;
  pending: PlayerView["pending"];
  led: Card | null;
}

export function ctxFromView(view: PlayerView): Ctx {
  const seat = view.viewer as number;
  const played = new Uint8Array(33);
  for (const c of view.played) played[cidx(c)] = 1;
  return {
    seat,
    hand: view.seats[seat].hand as Card[],
    decree: view.decree,
    plays: view.trick ? view.trick.plays : [],
    trickNo: view.trickNo,
    myTricks: view.seats[seat].tricksWon,
    played,
    pending: view.pending,
    led: view.trick && view.trick.plays.length > 0 ? view.trick.plays[0].card : null,
  };
}

/** Chance that `c`, led, is not beaten by a random unseen card. */
function strength(c: Card, trump: Suit, unseen: Card[]): number {
  if (unseen.length === 0) return 0.5;
  let w = 0;
  for (const u of unseen) {
    if (u.suit === c.suit) w += c.rank > u.rank ? 1 : 0;
    else if (u.suit === trump) w += 0;
    else w += 1;
  }
  return w / unseen.length;
}

/**
 * Position value (score swing) after the trick in progress `plays` (my card included, as the last
 * play when following or the only one when leading) with `hand` left and `decree` as the trump card.
 */
function evalPos(c: Ctx, hand: Card[], decree: Card, plays: TrickPlay[]): number {
  const mask = new Uint8Array(c.played);
  for (const h of hand) mask[cidx(h)] = 1;
  mask[cidx(decree)] = 1;
  for (const p of plays) mask[cidx(p.card)] = 1;
  const unseen: Card[] = [];
  for (let i = 0; i < 33; i++) if (!mask[i]) unseen.push(ALL[i]);
  let pRest = 0.5;
  if (hand.length > 0) {
    let sum = 0;
    for (const h of hand) sum += strength(h, decree.suit, unseen);
    pRest = Math.min(0.95, Math.max(0.05, sum / hand.length));
  }
  const r = 13 - c.trickNo - 1;
  const mine = plays[plays.length - 1].card;
  const sevens = plays.filter((p) => p.card.rank === 7).length;
  if (plays.length >= 2) {
    const { index } = trickWinner(plays, decree.suit);
    const won = plays[index].seat === c.seat;
    let v = expectedDiff(c.myTricks + (won ? 1 : 0), r, pRest) + (won ? sevens : -sevens);
    if (!won && mine.rank === 1) v += 0.6; // the Moth keeps the lead
    return v;
  }
  const pw = strength(mine, decree.suit, unseen);
  const w = expectedDiff(c.myTricks + 1, r, pRest) + sevens;
  const l = expectedDiff(c.myTricks, r, pRest) - sevens;
  return pw * w + (1 - pw) * l;
}

function bestSwapValue(c: Ctx, hand: Card[], plays: TrickPlay[]): { card: Card | null; value: number } {
  let best: { card: Card | null; value: number } = { card: null, value: evalPos(c, hand, c.decree, plays) };
  for (const h of hand) {
    const nh = sortHand([...hand.filter((x) => !same(x, h)), c.decree]);
    const v = evalPos(c, nh, h, plays);
    if (v > best.value + 1e-9) best = { card: h, value: v };
  }
  return best;
}

export function scoreActions(c: Ctx, actions: Action[]): number[] {
  return actions.map((a) => {
    if (a.type === "swap") {
      const nh = a.card ? sortHand([...c.hand.filter((x) => !same(x, a.card as Card)), c.decree]) : c.hand;
      return evalPos(c, nh, a.card ?? c.decree, c.plays);
    }
    if (a.type === "bury") return evalPos(c, c.hand.filter((x) => !same(x, a.card)), c.decree, c.plays);
    // play
    const rest = c.hand.filter((x) => !same(x, a.card));
    const plays: TrickPlay[] = [...c.plays, { seat: c.seat, card: a.card }];
    if (a.card.rank === 3) return bestSwapValue(c, rest, plays).value;
    if (a.card.rank === 5) {
      // draw one unknown card, then bury the weakest-valued: approximate by the best burial of the current hand
      let best = -Infinity;
      for (const h of rest) best = Math.max(best, evalPos(c, rest.filter((x) => x !== h), c.decree, plays));
      return Math.max(best, evalPos(c, rest, c.decree, plays)) + 0.15;
    }
    return evalPos(c, rest, c.decree, plays);
  });
}

// ---------------------------------------------------------------- hard: determinized rollouts

/** Cheap band-targeting policy for rollouts (works on full state). */
export function fastAction(s: GameState): Action {
  const seat = s.turn;
  const p = s.players[seat];
  const hand = p.hand;
  const r = 13 - s.trickNo - 1;
  const t = p.tricksWon;
  const want = EVEN[t + 1][Math.max(0, r)] >= EVEN[t][Math.max(0, r)];
  if (s.pending) {
    if (s.pending.kind === "swap") return { type: "swap", card: null };
    let pick = hand[0];
    for (const c of hand) if (want ? c.rank < pick.rank : c.rank > pick.rank) pick = c;
    return { type: "bury", card: pick };
  }
  const trump = s.decree.suit;
  const led = s.trick && s.trick.plays.length > 0 ? s.trick.plays[0] : null;
  const legal = legalPlays(hand, led ? led.card : null);
  if (led) {
    let lowestWin: Card | null = null;
    let highestLose: Card | null = null;
    let lowest = legal[0];
    for (const c of legal) {
      if (c.rank < lowest.rank) lowest = c;
      const won = trickWinner([led, { seat, card: c }], trump).index === 1;
      if (won) {
        if (!lowestWin || c.rank < lowestWin.rank) lowestWin = c;
      } else if (!highestLose || c.rank > highestLose.rank) highestLose = c;
    }
    if (want) return { type: "play", card: lowestWin ?? lowest };
    return { type: "play", card: highestLose ?? lowest };
  }
  let pick = legal[0];
  let pv = -1;
  for (const c of legal) {
    const v = (c.suit === trump ? 100 : 0) + c.rank;
    const better = want ? v > pv : pv < 0 || v < pv;
    if (better) {
      pick = c;
      pv = v;
    }
  }
  return { type: "play", card: pick };
}

export function buildState(view: PlayerView, oppHand: Card[], pile: Card[]): GameState {
  const me = view.viewer as number;
  const players = view.seats.map((sv, i) => ({
    hand: i === me ? (sv.hand as Card[]).map((c) => ({ ...c })) : oppHand.map((c) => ({ ...c })),
    tricksWon: sv.tricksWon,
    sevenPoints: sv.sevenPoints,
    known: [],
    score: sv.score,
    roundScores: [],
  }));
  return {
    config: { numPlayers: 2, seed: 0, targetScore: view.targetScore },
    round: view.round,
    phase: "play",
    dealer: view.dealer,
    turn: view.turn,
    decree: { ...view.decree },
    pile: pile.map((c) => ({ ...c })),
    players,
    trick: view.trick ? { leader: view.trick.leader, plays: view.trick.plays.map((p) => ({ seat: p.seat, card: { ...p.card } })) } : null,
    pending: view.pending ? { ...view.pending } : null,
    trickNo: view.trickNo,
    played: [],
    lastTrick: null,
    lastRound: null,
    winner: null,
    rngState: 0,
    version: 0,
  };
}

function hardChoice(view: PlayerView, actions: Action[], normalScores: number[], rng: () => number, opts: BotOptions): Action {
  const me = view.viewer as number;
  const opp = 1 - me;
  const mine = view.seats[me].hand as Card[];
  const mask = new Uint8Array(33);
  for (const c of view.played) mask[cidx(c)] = 1;
  for (const c of mine) mask[cidx(c)] = 1;
  mask[cidx(view.decree)] = 1;
  const known = view.seats[opp].known.filter((c) => !mask[cidx(c)]);
  for (const c of known) mask[cidx(c)] = 1;
  const unseen: Card[] = [];
  for (let i = 0; i < 33; i++) if (!mask[i]) unseen.push(ALL[i]);
  const oppCount = view.seats[opp].handCount;
  const budget = opts.budgetMs ?? 30;
  const maxMoves = opts.maxMoves ?? Math.round(budget * 300);
  const start = Date.now();
  let moves = 0;
  const sums = new Array<number>(actions.length).fill(0);
  let samples = 0;
  const hasEnough = (): boolean => Date.now() - start >= budget || moves >= maxMoves;
  // rollouts are only worth it while several tricks remain unclear; always do at least one sample
  do {
    const rest = shuffle(unseen, rng);
    const oppHand = [...known, ...rest.slice(0, Math.max(0, oppCount - known.length))].slice(0, oppCount);
    const pile = rest.slice(Math.max(0, oppCount - known.length));
    for (let a = 0; a < actions.length; a++) {
      const s = buildState(view, sortHand(oppHand), pile);
      applyMut(s, me, actions[a], null);
      let guard = 0;
      while (s.phase === "play" && guard++ < 60) {
        applyMut(s, s.turn, fastAction(s), null);
        moves++;
      }
      const lr = s.lastRound;
      sums[a] += lr ? lr.scores[me] - lr.scores[opp] : 0;
    }
    samples++;
  } while (!hasEnough());
  let best = 0;
  let bestV = -Infinity;
  for (let a = 0; a < actions.length; a++) {
    const v = sums[a] / samples + 0.5 * normalScores[a];
    if (v > bestV) {
      bestV = v;
      best = a;
    }
  }
  return actions[best];
}

// ---------------------------------------------------------------- entry point

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts: BotOptions = {}): Action {
  const seat = view.viewer;
  const me = seat === null ? null : view.seats[seat];
  if (seat === null || !me || !me.hand) throw new Error("bot needs a seated view");
  const c = ctxFromView(view);
  const actions = enumerateActions(me.hand, c.led, view.pending, seat);
  if (actions.length === 0) throw new Error("bot has no legal action");
  if (actions.length === 1) return actions[0];
  if (level === "inhuman") return chooseInhumanAction(view, rng, { budgetMs: opts.budgetMs, maxNodes: opts.maxNodes, maxSamples: opts.maxSamples, stats: opts.stats });
  if (level === "easy" && rng() < 0.2) return actions[Math.floor(rng() * actions.length)];
  const scores = scoreActions(c, actions);
  if (level === "easy") {
    let best = 0;
    let bestV = -Infinity;
    for (let i = 0; i < actions.length; i++) {
      const v = scores[i] + (rng() - 0.5) * 6;
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    }
    return actions[best];
  }
  if (level === "hard") return hardChoice(view, actions, scores, rng, opts);
  let best = 0;
  for (let i = 1; i < actions.length; i++) if (scores[i] > scores[best] + 1e-9) best = i;
  return actions[best];
}

