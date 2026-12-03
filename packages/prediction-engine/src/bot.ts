// Prediction bots. They see only a PlayerView (never full state).
//
// normal: estimates every card's chance to win a trick from the cards still unseen (and the
//   voids players have shown), sets aside the combination whose suit value best matches that
//   estimate, then plays each trick to hit its own prediction (win cheaply when it needs
//   tricks, duck and dump winners when it has enough) and, with the leaders' open bets, to
//   spoil an opponent who is exactly on target.
// hard: normal's choices shortlisted, then decided by determinized rollouts (hidden cards
//   sampled consistent with the public information) with a time AND simulated-move cap.
// easy: normal with noisy estimates and occasional random slips.

import type { Action, PlayerView } from "./types";
import { DRIFTER, ECHO, NUM_SUITS, TITAN, WISP, DECK_SIZE, bonusFor } from "./playerCounts";
import { legalPlays } from "./game";
import { CLIENT_BOT_BUDGET_MS, inhumanAction } from "./inhuman";
import { betValueOf, isSpecial, leadSuitOf, playableCards, rankOf, suitOf, trickPowers } from "./rules";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

declare const performance: { now(): number } | undefined;

/** Tuning knobs (found by self-play). */
const BET_SCALE: Record<number, number> = { 2: 3, 3: 4.5, 4: 4.2, 5: 4, 6: 3.5 };
export const TUNE = { willing: 0.85, helpOpp: 0.35, wasteK: 0.5, dumpK: 0.35, shiftK: 0.3, mc: 0.15 };
/** Simulated plays per millisecond the move cap assumes (Workers freeze the clock while computing). */
export const MOVES_PER_MS = 200;

export type Rng = () => number;
export interface BotOptions {
  budgetMs?: number;
}

// ---------- context ----------

export interface Ctx {
  seat: number;
  n: number;
  trump: number;
  hand: number[];
  unseen: number[]; // card ids not in my hand / not played / not my set-aside
  hs: number[]; // hand size per seat (during betting: the full deal)
  voids: boolean[][];
  voidProb: number[][]; // [seat][suit] chance the seat holds none of the suit
  won: number[];
  need: number; // bet - tricks won (play phase)
  tricksLeft: number; // tricks still to play including the current one
  bonus: number;
  knownBet: (number | null)[];
  forfeit: boolean[];
  plays: { seat: number; card: number }[];
  leadSuit: number | null;
}

export function buildCtx(view: PlayerView): Ctx {
  const seat = view.viewer as number;
  const me = view.seats[seat];
  const hand = me.hand ?? [];
  const seen = new Array(DECK_SIZE).fill(false);
  for (const c of hand) seen[c] = true;
  for (const c of view.played) seen[c] = true;
  for (const c of me.betCards ?? []) seen[c] = true;
  for (const p of view.trick?.plays ?? []) seen[p.card] = true;
  const unseen: number[] = [];
  for (let c = 0; c < DECK_SIZE; c++) if (!seen[c]) unseen.push(c);
  const n = view.numPlayers;
  const dealSize = hand.length + (me.betCards ? me.betCards.length : 0) + 0;
  const hs = view.seats.map((s) => (view.phase === "bet" ? dealSize : s.handCount));
  const un = Math.max(1, unseen.length);
  const voidProb = view.seats.map((s, j) => {
    const row: number[] = [];
    for (let su = 0; su < NUM_SUITS; su++) {
      if (view.voids[j][su]) row.push(1);
      else {
        let k = 0;
        for (const c of unseen) if (suitOf(c) === su) k++;
        row.push(Math.pow(Math.max(0, 1 - hs[j] / un), k) * (j === seat ? 0 : 1));
      }
    }
    return row;
  });
  const bet = me.bet ?? 0;
  return {
    seat,
    n,
    trump: view.trump,
    hand,
    unseen,
    hs,
    voids: view.voids,
    voidProb,
    won: view.seats.map((s) => s.tricksWon),
    need: bet - me.tricksWon,
    tricksLeft: view.tricksTotal - view.trickNo,
    bonus: bonusFor(n),
    knownBet: view.seats.map((s, i) => (i === seat ? null : s.bet)),
    forfeit: view.seats.map((s) => s.forfeit),
    plays: view.trick ? view.trick.plays.map((p) => ({ seat: p.seat, card: p.card })) : [],
    leadSuit: view.trick ? view.trick.leadSuit : null,
  };
}

/** Power of an unplayed card if it were played in a trick led in suit L (no Echo). */
export function powerIn(c: number, L: number, trump: number): number {
  if (c === TITAN) return 1015;
  if (c === DRIFTER) return 15;
  if (c === WISP) return L === trump ? 1000 : 0;
  if (c === ECHO) return -1;
  const s = suitOf(c);
  return s === trump ? 1000 + rankOf(c) : s === L ? rankOf(c) : -1;
}

/** Chance that opponent j beats power p in a trick led in L. */
function beatProb(ctx: Ctx, j: number, p: number, L: number, isNext: boolean): number {
  if (ctx.forfeit[j]) return 0;
  const un = Math.max(1, ctx.unseen.length);
  const h = Math.min(1, ctx.hs[j] / un);
  let stay = 1;
  for (const c of ctx.unseen) {
    const hp = suitOf(c) >= 0 && ctx.voids[j][suitOf(c)] ? 0 : h;
    if (hp === 0) continue;
    if (c === ECHO) {
      if (isNext && p >= 0) stay *= 1 - hp * TUNE.willing;
      continue;
    }
    const pw = powerIn(c, L, ctx.trump);
    if (pw <= p) continue;
    let w = hp * TUNE.willing;
    // a trump card (not the lead suit) can only be played by someone void in the lead suit
    if (c < 56 && suitOf(c) === ctx.trump && L !== ctx.trump) w *= ctx.voidProb[j][L];
    stay *= 1 - w;
  }
  return 1 - stay;
}

/** Seats still to play after `seat` in the current trick (or all opponents when leading). */
function laterSeats(ctx: Ctx, seat: number): number[] {
  const out: number[] = [];
  const played = new Set(ctx.plays.map((p) => p.seat));
  for (let i = 1; i < ctx.n; i++) {
    const s = (seat + i) % ctx.n;
    if (!played.has(s) && !ctx.forfeit[s]) out.push(s);
  }
  return out;
}

/** Chance that playing `power` (leading suit L) wins, given the seats left to play. */
function winProb(ctx: Ctx, power: number, L: number, later: number[]): number {
  let p = 1;
  for (let i = 0; i < later.length; i++) p *= 1 - beatProb(ctx, later[i], power, L, i === 0);
  return p;
}

/** How likely a card is to win a trick when led (used as its value for the future). */
function potential(ctx: Ctx, c: number): number {
  if (c === WISP) return 0;
  if (c === ECHO) return 0.3;
  const L = c === TITAN ? ctx.trump : c === DRIFTER ? [0, 1, 2, 3].find((s) => s !== ctx.trump)! : suitOf(c);
  const pw = c === TITAN ? 1015 : powerIn(c, L, ctx.trump);
  return winProb(ctx, pw, L, laterSeats(ctx, ctx.seat));
}

// ---------- betting ----------

function combosOf(items: readonly number[], k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i <= items.length - (k - cur.length); i++) {
      cur.push(items[i]);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

export interface BetCand {
  cards: number[];
  value: number;
  est: number; // estimated tricks with the rest of the hand
  score: number;
}

export function betCandidates(view: PlayerView, ctx: Ctx, noise: number): BetCand[] {
  const pot = new Map<number, number>();
  let total = 0;
  for (const c of ctx.hand) {
    const v = potential(ctx, c) * BET_SCALE[ctx.n];
    pot.set(c, v);
    total += v;
  }
  // the leaders' open bets say how many tricks are left for the rest of us
  const known = view.seats.filter((s, i) => i !== ctx.seat && s.bet !== null);
  let shift = 0;
  if (known.length > 0) {
    const T = view.tricksTotal;
    const kb = known.reduce((a, s) => a + (s.bet as number), 0);
    const rest = ctx.n - known.length;
    if (rest > 0) shift = TUNE.shiftK * ((T - kb) / rest - T / ctx.n);
  }
  const suited = ctx.hand.filter((c) => !isSpecial(c));
  const out: BetCand[] = [];
  for (const cards of combosOf(suited, view.betCount)) {
    let removed = 0;
    for (const c of cards) removed += pot.get(c) as number;
    const est = total - removed + shift + noise;
    const value = betValueOf(cards);
    out.push({ cards, value, est, score: -Math.abs(value - est) - 0.04 * removed });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

// ---------- play ----------

export interface PlayCand {
  action: Action;
  util: number;
}

export function normalDecision(view: PlayerView, ctx: Ctx, rng: Rng, noise: number): PlayCand[] {
  const trick = view.trick!;
  const leading = trick.plays.length === 0;
  const hand = ctx.hand;
  const need = ctx.need;
  const r = ctx.tricksLeft;
  const bonus = ctx.bonus;
  // value of winning / of losing this trick for me
  let winGain: number;
  let loseGain: number;
  if (need > r) {
    winGain = 1;
    loseGain = 0;
  } else if (need > 0) {
    const u = need / r;
    winGain = 1 + bonus * Math.min(1, u * 1.1);
    loseGain = bonus * Math.max(0, 1 - u * 1.1) * 0.7;
  } else if (need === 0) {
    winGain = 1 - bonus;
    loseGain = 0;
  } else {
    winGain = 1;
    loseGain = 0;
  }
  const wantWin = winGain > loseGain;
  const pots = new Map<number, number>();
  for (const c of hand) pots.set(c, potential(ctx, c));
  const out: PlayCand[] = [];
  const later = laterSeats(ctx, ctx.seat);
  const L0 = trick.leadSuit;
  let curBest = -2;
  let curWinner = -1;
  if (!leading) {
    const pw = trickPowers(trick.plays, L0 as number, ctx.trump);
    for (let i = 0; i < pw.length; i++) if (pw[i] > curBest) (curBest = pw[i]), (curWinner = trick.plays[i].seat);
  }
  const legal = legalPlays(hand, leading ? null : L0, ctx.trump);
  for (const a of legal) {
    if (a.type !== "play") continue;
    const c = a.card;
    let pWin: number;
    let winnerElse = curWinner;
    if (leading) {
      const L = leadSuitOf(c, a.suit, ctx.trump) as number;
      const power = c === TITAN ? 1015 : c === DRIFTER ? 15 : c === WISP ? (L === ctx.trump ? 1000 : 0) : powerIn(c, L, ctx.trump);
      pWin = winProb(ctx, power, L, later);
    } else {
      const pw = trickPowers([...trick.plays, { seat: ctx.seat, card: c }], L0 as number, ctx.trump);
      const mine = pw[pw.length - 1];
      pWin = mine > curBest ? winProb(ctx, mine, L0 as number, later) : 0;
    }
    const potC = pots.get(c) as number;
    let util: number;
    util = pWin * winGain + (1 - pWin) * loseGain;
    // keep strong cards for tricks I can win; throw them away when I should lose
    if (wantWin) util -= TUNE.wasteK * winGain * potC * (1 - pWin) * 0.5 + TUNE.wasteK * winGain * potC * pWin * 0.35;
    else util += TUNE.dumpK * bonus * potC * (1 - pWin) * (need <= 0 ? 1 : 0.4) - 0.0;
    // spoil/help opponents with open bets when someone else is going to win
    if (winnerElse >= 0) {
      const w = winnerElse;
      const kb = ctx.knownBet[w];
      if (kb !== null && kb !== undefined) {
        const nw = kb - ctx.won[w];
        const help = nw <= 0 ? -1 : nw <= r ? 1 : 0;
        util -= (1 - pWin) * help * TUNE.helpOpp * bonus;
      }
    }
    util += (rng() - 0.5) * noise;
    out.push({ action: a, util });
  }
  out.sort((x, y) => y.util - x.util);
  return out;
}

// ---------- rollouts (hard) ----------

/** Cheap static card value used by the rollout policy. */
export function quickPot(c: number, trump: number): number {
  if (c === TITAN) return 0.97;
  if (c === DRIFTER) return 0.6;
  if (c === ECHO) return 0.3;
  if (c === WISP) return 0;
  const r = rankOf(c);
  if (suitOf(c) === trump) return 0.15 + 0.8 * Math.pow((r - 1) / 13, 1.5);
  return 0.5 * Math.pow(Math.max(0, r - 7) / 7, 1.5);
}

export interface World {
  n: number;
  trump: number;
  hands: number[][];
  won: number[];
  bets: number[];
  forfeit: boolean[];
  plays: { seat: number; card: number }[];
  leadSuit: number | null;
  leader: number;
  tricksLeft: number;
  turn: number;
}

export function fastPlay(w: World, seat: number): { card: number; suit?: number } {
  const hand = w.hands[seat];
  const need = w.bets[seat] - w.won[seat];
  const leading = w.plays.length === 0;
  const cards = playableCards(hand, leading ? null : w.leadSuit);
  if (leading) {
    let best = cards[0];
    let bv = need > 0 ? -1 : 2;
    for (const c of cards) {
      const v = quickPot(c, w.trump);
      if (need > 0 ? v > bv : v < bv) (bv = v), (best = c);
    }
    let suit: number | undefined;
    if (best === WISP || best === DRIFTER) {
      suit = -1;
      for (let s = 0; s < NUM_SUITS; s++) {
        if (best === DRIFTER && s === w.trump) continue;
        if (suit < 0) suit = s;
        if (!hand.some((c) => suitOf(c) === s)) {
          suit = s;
          break;
        }
      }
    }
    return suit === undefined ? { card: best } : { card: best, suit };
  }
  const pw = trickPowers(w.plays, w.leadSuit as number, w.trump);
  let B = -2;
  for (const v of pw) if (v > B) B = v;
  let bestWin = -1;
  let bestWinP = 1e9;
  let bestLose = -1;
  let bestLoseV = -1;
  let lowest = cards[0];
  let lowestV = 1e9;
  for (const c of cards) {
    const p = trickPowers([...w.plays, { seat, card: c }], w.leadSuit as number, w.trump);
    const mine = p[p.length - 1];
    const qv = quickPot(c, w.trump);
    if (qv < lowestV) (lowestV = qv), (lowest = c);
    if (mine > B) {
      if (mine < bestWinP) (bestWinP = mine), (bestWin = c);
    } else if (qv > bestLoseV) (bestLoseV = qv), (bestLose = c);
  }
  if (need > 0) return { card: bestWin >= 0 ? bestWin : lowest };
  return { card: bestLose >= 0 ? bestLose : bestWin };
}

/** Plays the world to the end of the round; returns tricks won per seat. */
export function rollout(w: World, first: { card: number; suit?: number } | null, counter: { moves: number }): number[] {
  const n = w.n;
  let pending = first;
  let guard = 0;
  while (guard++ < 400) {
    const seat = w.turn;
    const mv = pending ?? fastPlay(w, seat);
    pending = null;
    counter.moves++;
    const hand = w.hands[seat];
    hand.splice(hand.indexOf(mv.card), 1);
    if (w.plays.length === 0) w.leadSuit = leadSuitOf(mv.card, mv.suit, w.trump);
    w.plays.push({ seat, card: mv.card });
    const parts = w.forfeit.filter((f) => !f).length;
    if (w.plays.length >= parts) {
      const pw = trickPowers(w.plays, w.leadSuit as number, w.trump);
      let bi = 0;
      for (let i = 1; i < pw.length; i++) if (pw[i] > pw[bi]) bi = i;
      const winner = w.plays[bi].seat;
      w.won[winner]++;
      w.tricksLeft--;
      w.plays = [];
      w.leadSuit = null;
      if (w.tricksLeft <= 0) break;
      let lead = winner;
      const h = w.hands[lead];
      if (h.length === 1 && h[0] === ECHO) {
        w.forfeit[lead] = true;
        h.length = 0;
        lead = (lead + 1) % n;
      }
      w.turn = lead;
    } else {
      let nx = (seat + 1) % n;
      while (w.forfeit[nx]) nx = (nx + 1) % n;
      w.turn = nx;
    }
  }
  return w.won;
}

export function shuffleInPlace<T>(a: T[], rnd: Rng): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
}

/** Deal the unseen cards to the opponents consistent with hand sizes and shown voids. */
function sampleHands(ctx: Ctx, view: PlayerView, rnd: Rng): number[][] | null {
  const pool = ctx.unseen.slice();
  shuffleInPlace(pool, rnd);
  const hands: number[][] = view.seats.map(() => []);
  const need = view.seats.map((s, i) => (i === ctx.seat ? 0 : s.handCount));
  const rest: number[] = [];
  for (const c of pool) {
    const s = suitOf(c);
    const order: number[] = [];
    const off = Math.floor(rnd() * ctx.n);
    for (let i = 0; i < ctx.n; i++) {
      const j = (off + i) % ctx.n;
      if (j === ctx.seat || hands[j].length >= need[j]) continue;
      if (s >= 0 && ctx.voids[j][s]) continue;
      order.push(j);
    }
    if (order.length === 0) rest.push(c);
    else {
      // weight by remaining need so the leftover (set-aside) cards are spread evenly
      let best = order[0];
      for (const j of order) if (need[j] - hands[j].length > need[best] - hands[best].length && rnd() < 0.7) best = j;
      hands[best].push(c);
    }
  }
  for (let j = 0; j < ctx.n; j++) {
    while (j !== ctx.seat && hands[j].length < need[j] && rest.length) hands[j].push(rest.pop() as number);
    if (j !== ctx.seat && hands[j].length < need[j]) return null;
  }
  hands[ctx.seat] = ctx.hand.slice();
  return hands;
}

function makeWorld(view: PlayerView, ctx: Ctx, hands: number[][]): World {
  const n = ctx.n;
  const trick = view.trick!;
  const bets = view.seats.map((s, i) => {
    if (i === ctx.seat) return s.bet as number;
    if (s.bet !== null) return s.bet;
    // an unknown bet: assume the player aims a little above what they have won
    let e = 0;
    for (const c of hands[i]) e += quickPot(c, view.trump);
    return Math.max(s.tricksWon, Math.round(s.tricksWon + e * 0.8));
  });
  const played = trick.plays.map((p) => ({ seat: p.seat, card: p.card }));
  const turn = played.length === 0 ? trick.leader : (played[played.length - 1].seat + 1) % n;
  let t = turn;
  const forfeit = view.seats.map((s) => s.forfeit);
  while (forfeit[t]) t = (t + 1) % n;
  return { n, trump: view.trump, hands: hands.map((h) => h.slice()), won: view.seats.map((s) => s.tricksWon), bets, forfeit, plays: played, leadSuit: trick.leadSuit, leader: trick.leader, tricksLeft: view.tricksTotal - view.trickNo, turn: t };
}

export function roundScore(w: World, seat: number, bonus: number): number {
  const t = w.won[seat];
  return w.forfeit[seat] ? 0 : t + (t === w.bets[seat] ? bonus : 0);
}

export function now(): number {
  return typeof performance !== "undefined" && performance ? performance.now() : 0;
}

function hardPlay(view: PlayerView, ctx: Ctx, cands: PlayCand[], rng: Rng, budgetMs: number): Action {
  const top = cands.slice(0, 5);
  if (top.length <= 1) return top[0].action;
  const sums = new Array(top.length).fill(0);
  const counter = { moves: 0 };
  const cap = budgetMs * MOVES_PER_MS;
  const t0 = now();
  let worlds = 0;
  while (worlds < 3 || (counter.moves < cap && now() - t0 < budgetMs && worlds < 400)) {
    const hands = sampleHands(ctx, view, rng);
    if (!hands) break;
    for (let k = 0; k < top.length; k++) {
      const a = top[k].action as { card: number; suit?: number };
      const w = makeWorld(view, ctx, hands);
      rollout(w, { card: a.card, ...(a.suit !== undefined ? { suit: a.suit } : {}) }, counter);
      let sc = roundScore(w, ctx.seat, ctx.bonus);
      for (let j = 0; j < ctx.n; j++) if (j !== ctx.seat && view.seats[j].bet !== null && w.won[j] === w.bets[j]) sc -= 0.15 * ctx.bonus;
      sums[k] += sc;
    }
    worlds++;
    if (worlds >= 3 && counter.moves >= cap) break;
  }
  let best = 0;
  let bv = -1e9;
  for (let k = 0; k < top.length; k++) {
    const v = sums[k] / Math.max(1, worlds) + TUNE.mc * top[k].util;
    if (v > bv) (bv = v), (best = k);
  }
  return top[best].action;
}

function hardBet(view: PlayerView, ctx: Ctx, cands: BetCand[], rng: Rng, budgetMs: number): Action {
  const big = budgetMs > 50 && ctx.n > 2;
  const top = cands.slice(0, big ? 7 : 4);
  // roll out a whole round for each shortlisted set-aside combination; the opponents' hands are sampled
  const counter = { moves: 0 };
  const cap = budgetMs * MOVES_PER_MS;
  const t0 = now();
  const sums = new Array(top.length).fill(0);
  let worlds = 0;
  const n = ctx.n;
  const handSize = ctx.hand.length;
  while (worlds < 3 || (counter.moves < cap && now() - t0 < budgetMs && worlds < (big ? 1500 : 300))) {
    const pool = ctx.unseen.slice();
    shuffleInPlace(pool, rng);
    const opp: number[][] = [];
    let p = 0;
    for (let j = 0; j < n; j++) {
      if (j === ctx.seat) opp.push([]);
      else {
        opp.push(pool.slice(p, p + handSize).sort((a, b) => a - b));
        p += handSize;
      }
    }
    for (let k = 0; k < top.length; k++) {
      const mine = ctx.hand.filter((c) => !top[k].cards.includes(c));
      const hands = opp.map((h, j) => {
        if (j === ctx.seat) return mine.slice();
        // the opponent sets aside suited cards for their own estimate: drop the weakest suited cards
        const suited = h.filter((c) => !isSpecial(c)).sort((a, b) => quickPot(a, view.trump) - quickPot(b, view.trump));
        const drop = suited.slice(0, view.betCount);
        return h.filter((c) => !drop.includes(c));
      });
      const bets = hands.map((h, j) => {
        if (j === ctx.seat) return top[k].value;
        let e = 0;
        for (const c of h) e += quickPot(c, view.trump);
        return Math.round(e * 0.85);
      });
      for (const j of view.seats) if (j.seat !== ctx.seat && j.bet !== null) bets[j.seat] = j.bet;
      const w: World = { n, trump: view.trump, hands, won: new Array(n).fill(0), bets, forfeit: new Array(n).fill(false), plays: [], leadSuit: null, leader: (view.dealer + 1) % n, tricksLeft: view.tricksTotal, turn: (view.dealer + 1) % n };
      rollout(w, null, counter);
      sums[k] += roundScore(w, ctx.seat, ctx.bonus);
    }
    worlds++;
    if (worlds >= 3 && counter.moves >= cap) break;
  }
  let best = 0;
  let bv = -1e9;
  for (let k = 0; k < top.length; k++) {
    const v = sums[k] / Math.max(1, worlds) + TUNE.mc * 2 * top[k].score;
    if (v > bv) (bv = v), (best = k);
  }
  return { type: "bet", cards: top[best].cards };
}

// ---------- entry point ----------

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: Rng = Math.random, opts: BotOptions = {}): Action {
  if (view.viewer === null) throw new Error("bots need a seat");
  // Two players: more search did not help (the rollout model is the limit; tested up to 1500 worlds, which played worse), so inhuman there is hard at its normal budget.
  if (level === "inhuman" && view.phase !== "bet" && view.numPlayers > 2) return inhumanAction(view, rng, opts);
  const ctx = buildCtx(view);
  const budget = level === "inhuman" && view.numPlayers === 2 ? Math.min(opts.budgetMs ?? 25, CLIENT_BOT_BUDGET_MS.hard) : opts.budgetMs ?? (level === "inhuman" ? CLIENT_BOT_BUDGET_MS.inhuman : 25);
  if (view.phase === "bet") {
    const noise = level === "easy" ? (rng() + rng() + rng() - 1.5) * 2.6 : 0;
    const cands = betCandidates(view, ctx, noise);
    if (level === "easy" && rng() < 0.12) return { type: "bet", cards: cands[Math.floor(rng() * Math.min(cands.length, 40))].cards };
    if (level === "hard" || level === "inhuman") return hardBet(view, ctx, cands, rng, budget);
    return { type: "bet", cards: cands[0].cards };
  }
  const cands = normalDecision(view, ctx, rng, level === "easy" ? 4 : 0);
  if (level === "easy" && rng() < 0.3) return cands[Math.floor(rng() * cands.length)].action;
  if (level === "hard") return hardPlay(view, ctx, cands, rng, budget);
  return cands[0].action;
}
