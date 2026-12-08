// Quantum Cats bots. They see only a PlayerView (never the full state).
//
// normal: every legal (card, colour) is scored by a heuristic: does it win the trick (and does
//   this player want to win: still short of the prediction, or already past it), how many
//   (card, colour) options the rest of the hand keeps afterwards (paradox avoidance: a lost marker
//   or a used space can leave a hand with nothing to declare), and how many of the player's own
//   tokens the new token touches (the connected-group bonus).
// hard: the best few heuristic candidates are played out to the end of the round on sampled deals
//   of the unseen cards (every seat then plays the fast heuristic), and the average round score
//   difference is blended with the heuristic. Bounded by a time AND a simulated-move cap.
// easy: the heuristic with noise and occasional random choices.

import type { Action, Board, ColourIdx, GameState, PlayerState, PlayerView, TrickPlay } from "./types";
import { EMPTY } from "./types";
import { COPIES, RED, TWO_PLAYER_BONUS_MAX, rulesFor } from "./playerCounts";
import { applyMut } from "./game";
import { legalMoves, redOpen, trickWinner, type Move } from "./rules";
import { shuffle } from "./rng";

export type BotLevel = "easy" | "normal" | "hard";

/** Budget (ms) for the hard bot on the server (Cloudflare free plan: ~10 ms CPU per request). */
export const SERVER_HARD_BUDGET_MS = 3;
/** Budget (ms) for the hard bot in the browser (solo). */
export const CLIENT_HARD_BUDGET_MS = 40;

export interface BotOptions {
  budgetMs?: number;
  /** Cap on simulated plays (the Workers clock does not advance during CPU work). Default 400 per ms. */
  maxMoves?: number;
  stats?: { rollouts: number; moves: number };
}

// ---------------------------------------------------------------- heuristic

interface Ctx {
  n: number;
  maxNumber: number;
  board: Board;
  markers: readonly boolean[];
  hand: readonly number[];
  plays: readonly TrickPlay[];
  prediction: number | null;
  tricksWon: number;
  tricksLeft: number; // including the current trick
  seat: number;
}

/** +1 = wants to win this trick, -1 = wants to lose it, 0 = indifferent. */
function wantWin(c: Ctx): number {
  if (c.n === 2) return c.tricksWon < TWO_PLAYER_BONUS_MAX ? 1 : c.tricksLeft >= 3 ? 0.4 : -0.6;
  const need = (c.prediction ?? 0) - c.tricksWon;
  if (need < 0) return 1; // bonus is gone: every trick is a point
  if (need === 0) return -1;
  return need >= c.tricksLeft ? 1.3 : 0.8;
}

/** Chance that the move wins the trick (exact for the last player, a strength guess otherwise). */
function winChance(c: Ctx, m: Move): number {
  const plays = [...c.plays, { seat: c.seat, card: m.card, colour: m.colour }];
  const w = trickWinner(plays);
  if (plays[w].seat !== c.seat) return 0;
  const after = c.n - plays.length;
  if (after === 0) return 1;
  // Strength of the current winning card against the players still to come.
  const anyRed = plays.some((p) => p.colour === RED);
  const s = (m.card - 1) / Math.max(1, c.maxNumber - 1);
  const base = m.colour === RED ? 0.35 + 0.65 * s : anyRed ? 0 : 0.15 + 0.7 * s;
  let higher = 0, total = 0;
  for (let k = 1; k <= c.maxNumber; k++) {
    if (c.board[m.colour][k - 1] === EMPTY && k !== m.card) { total++; if (k > m.card) higher++; }
  }
  const room = total ? 1 - higher / total : 1;
  return Math.max(0, Math.min(1, (base * 0.5 + room * 0.5) ** after * (m.colour === RED ? 1 : redOpen(c.board) ? 0.85 : 0.95)));
}

/** (card, colour) options the hand keeps after playing `m` (as a follower: no red restriction). */
function optionsAfter(c: Ctx, m: Move): { opts: number; deadCards: number } {
  const markers = c.markers.slice();
  if (c.plays.length > 0) {
    const led = c.plays[0].colour;
    if (m.colour !== led) markers[led] = false;
  }
  let opts = 0, dead = 0, used = false;
  for (const card of c.hand) {
    if (!used && card === m.card) { used = true; continue; }
    let k = 0;
    for (let col = 0; col < 4; col++) if (markers[col] && c.board[col][card - 1] === EMPTY && !(col === m.colour && card === m.card)) k++;
    opts += k;
    if (k === 0) dead++;
  }
  return { opts, deadCards: dead };
}

function adjacency(board: Board, seat: number, m: Move): number {
  let a = 0;
  const y = m.colour, x = m.card - 1;
  for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ny = y + dy, nx = x + dx;
    if (ny >= 0 && ny < board.length && nx >= 0 && nx < board[0].length && board[ny][nx] === seat) a++;
  }
  return a;
}

function scoreMove(c: Ctx, m: Move): number {
  const want = wantWin(c);
  const p = winChance(c, m);
  let v = want * (p - 0.5) * 6;
  // Spend high cards when trying to lose only if they lose; keep them when winning is wanted later.
  if (want < 0 && p === 0) v += (m.card / c.maxNumber) * 1.2;
  if (want > 0 && p > 0.6) v -= (m.card / c.maxNumber) * 0.6; // win cheaply
  const remaining = c.hand.length - 1;
  const left = c.tricksLeft - 1; // tricks still to play after this one
  if (left > 0) {
    const { opts, deadCards } = optionsAfter(c, m);
    if (opts === 0) v -= 40;
    else v -= (6 * left) / (opts + 1) + deadCards * 0.8 * (left / Math.max(1, remaining));
    if (c.plays.length > 0 && m.colour !== c.plays[0].colour && c.markers[c.plays[0].colour]) v -= 1.2;
  }
  v += adjacency(c.board, c.seat, m) * (c.n === 2 || wantWin(c) <= 0 || (c.prediction ?? 0) > c.tricksWon ? 0.9 : 0.4);
  if (m.colour === RED && c.plays.length > 0 && want < 0) v -= 0.5;
  return v;
}

function bestHeuristic(c: Ctx, moves: Move[], rng: () => number, noise: number): Move {
  let best = moves[0], bv = -Infinity;
  for (const m of moves) {
    const v = scoreMove(c, m) + (noise ? (rng() - 0.5) * noise : 0);
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

function ctxFromView(v: PlayerView, seat: number): Ctx {
  const me = v.seats[seat];
  return {
    n: v.numPlayers,
    maxNumber: rulesFor(v.numPlayers).maxNumber,
    board: v.board,
    markers: me.markers,
    hand: me.hand ?? [],
    plays: v.trick?.plays ?? [],
    prediction: me.prediction,
    tricksWon: me.tricksWon,
    tricksLeft: v.tricksPerRound - v.trickNo,
    seat,
  };
}

function ctxFromState(s: GameState, seat: number): Ctx {
  const p = s.players[seat];
  return {
    n: s.config.numPlayers,
    maxNumber: rulesFor(s.config.numPlayers).maxNumber,
    board: s.board,
    markers: p.markers,
    hand: p.hand,
    plays: s.trick?.plays ?? [],
    prediction: p.prediction,
    tricksWon: p.tricksWon,
    tricksLeft: rulesFor(s.config.numPlayers).tricks - s.trickNo,
    seat,
  };
}

// ---------------------------------------------------------------- set aside / predict

function chooseDiscard(hand: readonly number[], maxNumber: number, rng: () => number): number {
  const count = new Map<number, number>();
  for (const c of hand) count.set(c, (count.get(c) ?? 0) + 1);
  let best = hand[0], bv = -Infinity;
  for (const c of new Set(hand)) {
    const k = count.get(c)!;
    // Many copies of one number are a paradox risk (only four spaces per number); middling cards are the least useful.
    const mid = 1 - Math.abs((c - 1) / Math.max(1, maxNumber - 1) - 0.5) * 2;
    const v = (k - 1) * 3 + mid + rng() * 0.3;
    if (v > bv) { bv = v; best = c; }
  }
  return best;
}

/** Expected tricks from the hand's strength. */
export function estimateTricks(hand: readonly number[], n: number): number {
  const r = rulesFor(n as 2 | 3 | 4 | 5);
  let e = 0;
  for (const c of hand) e += ((c - 1) / Math.max(1, r.maxNumber - 1)) ** (n - 1);
  // The hand still holds one card that will never be played.
  return (e * r.tricks) / Math.max(1, hand.length) * (n === 2 ? 1 : 1.15);
}

function choosePrediction(v: PlayerView, seat: number, level: BotLevel, rng: () => number): number {
  const allowed = rulesFor(v.numPlayers).predictions ?? [0];
  const est = estimateTricks(v.seats[seat].hand ?? [], v.numPlayers) + (level === "easy" ? (rng() - 0.5) * 2 : 0);
  let best = allowed[0];
  for (const a of allowed) if (Math.abs(a - est) < Math.abs(best - est)) best = a;
  return best;
}

// ---------------------------------------------------------------- hard: sampled rollouts

function unseenPool(v: PlayerView, seat: number): number[] {
  const maxN = rulesFor(v.numPlayers).maxNumber;
  const cnt = new Array<number>(maxN + 1).fill(COPIES);
  cnt[0] = 0;
  const me = v.seats[seat];
  for (const c of me.hand ?? []) cnt[c]--;
  if (me.setAside !== null) cnt[me.setAside]--;
  for (const c of v.centreRevealed) cnt[c]--;
  for (const row of v.board) row.forEach((x, i) => { if (x >= 0) cnt[i + 1]--; });
  const pool: number[] = [];
  for (let k = 1; k <= maxN; k++) for (let j = 0; j < cnt[k]; j++) pool.push(k);
  return pool;
}

function determinize(v: PlayerView, seat: number, pool: number[], rng: () => number): GameState {
  const deck = shuffle(pool, rng);
  const players: PlayerState[] = v.seats.map((sv, i) => ({
    hand: i === seat ? (sv.hand ?? []).slice() : deck.splice(0, sv.handCount),
    setAside: 0,
    prediction: sv.prediction,
    tricksWon: sv.tricksWon,
    markers: sv.markers.slice(),
    score: 0,
    roundScores: [],
  }));
  return {
    config: { numPlayers: v.numPlayers, seed: 0 },
    round: 0,
    phase: "play",
    startPlayer: v.startPlayer,
    turn: v.turn,
    board: v.board.map((r) => r.slice()),
    centreRevealed: [],
    centreHidden: [],
    players,
    trick: v.trick ? { leader: v.trick.leader, plays: v.trick.plays.map((p) => ({ ...p })) } : null,
    trickNo: v.trickNo,
    lastTrick: null,
    paradox: null,
    lastRound: null,
    winners: null,
    rngState: 0,
    version: 0,
  };
}

function cloneState(s: GameState): GameState {
  return {
    ...s,
    board: s.board.map((r) => r.slice()),
    players: s.players.map((p) => ({ ...p, hand: p.hand.slice(), markers: p.markers.slice(), roundScores: [] })),
    trick: s.trick ? { leader: s.trick.leader, plays: s.trick.plays.slice() } : null,
  };
}

/** Plays the round out with the heuristic. Returns the number of moves made. */
function rollout(s: GameState, rng: () => number): number {
  let moves = 0;
  while (s.phase === "play" && moves < 200) {
    const seat = s.turn;
    const p = s.players[seat];
    const leading = !s.trick || s.trick.plays.length === 0;
    const legal = legalMoves(s.board, p.markers, p.hand, leading);
    const m = bestHeuristic(ctxFromState(s, seat), legal, rng, 1.5);
    applyMut(s, seat, { type: "play", card: m.card, colour: m.colour }, null);
    moves++;
  }
  return moves;
}

function evalRound(s: GameState, seat: number): number {
  const sc = s.lastRound?.scores;
  if (!sc) return 0;
  let others = 0;
  for (let i = 0; i < sc.length; i++) if (i !== seat) others += sc[i];
  return sc[seat] - others / (sc.length - 1);
}

function hardPlay(v: PlayerView, seat: number, legal: Move[], rng: () => number, o: BotOptions): Move {
  const c = ctxFromView(v, seat);
  const ranked = legal.map((m) => ({ m, h: scoreMove(c, m), sum: 0, k: 0 })).sort((a, b) => b.h - a.h);
  const cands = ranked.slice(0, 6);
  if (cands.length === 1) return cands[0].m;
  const budget = o.budgetMs ?? CLIENT_HARD_BUDGET_MS;
  const maxMoves = o.maxMoves ?? Math.max(200, budget * 400);
  const t0 = Date.now();
  const pool = unseenPool(v, seat);
  let moves = 0, rollouts = 0;
  outer: while (true) {
    const base = determinize(v, seat, pool, rng);
    for (const cd of cands) {
      if (moves >= maxMoves || Date.now() - t0 > budget) break outer;
      const s = cloneState(base);
      try {
        applyMut(s, seat, { type: "play", card: cd.m.card, colour: cd.m.colour }, null);
        moves += 1 + rollout(s, rng);
      } catch {
        continue;
      }
      cd.sum += evalRound(s, seat);
      cd.k++;
      rollouts++;
    }
  }
  if (o.stats) { o.stats.rollouts += rollouts; o.stats.moves += moves; }
  let best = cands[0], bv = -Infinity;
  for (const cd of cands) {
    const mc = cd.k ? cd.sum / cd.k : 0;
    const w = cd.k >= 3 ? 0.75 : cd.k ? 0.4 : 0;
    const val = w * mc + (1 - w) * cd.h * 0.25;
    if (val > bv) { bv = val; best = cd; }
  }
  return best.m;
}

// ---------------------------------------------------------------- entry point

export function chooseBotAction(v: PlayerView, level: BotLevel, rng: () => number = Math.random, o: BotOptions = {}): Action {
  const seat = v.viewer;
  if (seat === null) throw new Error("bot needs a seat");
  const me = v.seats[seat];
  const hand = me.hand ?? [];
  const maxNumber = rulesFor(v.numPlayers).maxNumber;
  if (v.phase === "discard") {
    if (level === "easy" && rng() < 0.5) return { type: "discard", card: hand[Math.floor(rng() * hand.length)] };
    return { type: "discard", card: chooseDiscard(hand, maxNumber, rng) };
  }
  if (v.phase === "predict") return { type: "predict", n: choosePrediction(v, seat, level, rng) };
  if (v.phase !== "play") throw new Error("nothing to do");
  const leading = !v.trick || v.trick.plays.length === 0;
  const legal = legalMoves(v.board, me.markers, hand, leading);
  if (legal.length === 0) throw new Error("no legal move");
  let m: Move;
  if (level === "easy") m = rng() < 0.2 ? legal[Math.floor(rng() * legal.length)] : bestHeuristic(ctxFromView(v, seat), legal, rng, 4);
  else if (level === "normal") m = bestHeuristic(ctxFromView(v, seat), legal, rng, 0.3);
  else m = hardPlay(v, seat, legal, rng, o);
  return { type: "play", card: m.card, colour: m.colour as ColourIdx };
}
