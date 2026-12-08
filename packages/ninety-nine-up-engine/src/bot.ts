// Ninety-Nine Up bots. They see only a PlayerView (never full state) and stay around 1 ms or less.
//
// easy:   mostly random legal card, with a lean towards the normal choice.
// normal: plays the highest number that fits; spends an escape card (0, Reverse, Play Two, −10)
//         only when no number fits, cheapest escape first (−10 is kept longest).
// hard:   card counting (unseen = deck composition − discard pile − own hand) plus short rollouts:
//         for every legal card it deals the unseen cards to the opponents at random several times,
//         plays the round on with the normal policy and counts how often it busts first itself
//         (and, in a two-player game, how often the opponent does). Play Two and Reverse are then
//         used as attacks only when the rollouts say the next player is likely stuck.

import type { Action, PlayerView } from "./types";
import { DECK_COUNTS, HAND_SIZE, LIMIT, MINUS_TEN, NINETY_NINE, NUM_CODES, PLAY_TWO, REVERSE, isNumberCard } from "./playerCounts";

export type BotLevel = "easy" | "normal" | "hard";
type Rng = () => number;

const totalAfter = (t: number, c: number) => (isNumberCard(c) ? t + c : c === MINUS_TEN ? t - 10 : t);
const playable = (t: number, c: number) => c !== NINETY_NINE && totalAfter(t, c) <= LIMIT;
/** How much we hate spending an escape (higher = keep it longer). */
const ESCAPE_VALUE: Record<number, number> = { 0: 1, [REVERSE]: 2, [PLAY_TWO]: 3, [MINUS_TEN]: 4 };
const SAMPLES = 40;
const MAX_SIM_TURNS = 40;
const MARGIN = 4;
const SEARCH_FROM = 60;

function legalCards(hand: readonly number[], total: number): number[] {
  return [...new Set(hand)].filter((c) => playable(total, c));
}

function nextAlive(alive: readonly boolean[], from: number, dir: number): number {
  const n = alive.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + dir * k) % n) + n) % n;
    if (alive[i]) return i;
  }
  return from;
}

function normalPick(hand: readonly number[], total: number): number {
  let bestNum = -1, bestEsc = -1, escVal = Infinity;
  for (const c of hand) {
    if (!playable(total, c)) continue;
    if (isNumberCard(c) && c > 0) { if (c > bestNum) bestNum = c; }
    else if ((ESCAPE_VALUE[c] ?? 0) < escVal) { escVal = ESCAPE_VALUE[c] ?? 0; bestEsc = c; }
  }
  return bestNum >= 0 ? bestNum : bestEsc;
}

/** Unseen pool: cards not in the discard pile and not in my hand, as a flat list. */
function unseenList(v: PlayerView): number[] {
  const u = DECK_COUNTS.slice();
  for (let c = 0; c < NUM_CODES; c++) u[c] -= v.discardCounts[c] ?? 0;
  for (const c of v.hand ?? []) u[c]--;
  const out: number[] = [];
  u.forEach((n, c) => { for (let i = 0; i < n; i++) out.push(c); });
  return out;
}

interface Sim {
  total: number;
  dir: number;
  turn: number;
  pending: number;
  forced: boolean;
  hands: number[][];
  alive: boolean[];
  deck: number[];
}

/** Play `card` for the seat on turn in the sim (mutates). */
function simPlay(s: Sim, card: number) {
  const seat = s.turn;
  const h = s.hands[seat];
  h.splice(h.indexOf(card), 1);
  s.total = totalAfter(s.total, card);
  const aliveN = s.alive.filter(Boolean).length;
  const realReverse = card === REVERSE && aliveN > 2;
  if (realReverse) s.dir = -s.dir;
  const nextPending = card === PLAY_TWO ? 2 : realReverse ? (s.forced ? 2 : 1) : 0;
  if (s.deck.length) h.push(s.deck.pop()!);
  if (nextPending > 0) { s.turn = nextAlive(s.alive, seat, s.dir); s.pending = nextPending; s.forced = nextPending === 2; }
  else if (s.pending > 1) s.pending--;
  else { s.turn = nextAlive(s.alive, seat, s.dir); s.pending = 1; s.forced = false; }
}

/** Plays on with the normal policy; returns the seat that busts first, or -1. */
function rollout(s: Sim): number {
  for (let k = 0; k < MAX_SIM_TURNS; k++) {
    const c = normalPick(s.hands[s.turn], s.total);
    if (c < 0) return s.turn;
    simPlay(s, c);
  }
  return -1;
}

function shuffleInPlace(a: number[], rng: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
}

function chooseHard(v: PlayerView, cards: number[], rng: Rng): number {
  if (cards.length === 1) return cards[0];
  // Low totals: nobody is in danger yet, so the simple rule is as good as a search.
  if (v.total < SEARCH_FROM) return normalPick(v.hand ?? [], v.total);
  const me = v.viewer!;
  const hand = v.hand ?? [];
  const pool = unseenList(v);
  const alive = v.seats.map((x) => x.alive);
  const aliveN = alive.filter(Boolean).length;
  const score = new Map<number, number>();
  for (const c of cards) score.set(c, 0);
  for (let k = 0; k < SAMPLES; k++) {
    // One sampled deal of the hidden cards, shared by every candidate (common random numbers).
    const deckBase = pool.slice();
    shuffleInPlace(deckBase, rng);
    const handsBase: number[][] = v.seats.map((x, i) => (i === me ? hand.slice() : alive[i] ? deckBase.splice(0, Math.min(x.handCount || HAND_SIZE, deckBase.length)) : []));
    for (const c of cards) {
      const s: Sim = { total: v.total, dir: v.dir, turn: me, pending: v.pending, forced: v.forced, hands: handsBase.map((h) => h.slice()), alive, deck: deckBase.slice() };
      simPlay(s, c);
      const loser = rollout(s);
      let val = 0;
      if (loser === me) val = -1;
      else if (loser >= 0) val = aliveN === 2 ? 1 : 1 / (aliveN - 1);
      score.set(c, score.get(c)! + val);
    }
  }
  // Ties (and near-ties) fall back to the normal preference: dump high numbers, keep escapes.
  const pref = normalPick(hand, v.total);
  let best = pref, bestScore = score.get(pref)! + MARGIN;
  for (const c of cards) {
    const sc = score.get(c)!;
    if (sc > bestScore) { bestScore = sc; best = c; }
  }
  return best;
}

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: Rng = Math.random): Action {
  const hand = view.hand ?? [];
  if (view.mode === "sudden" && hand.length === 4 && hand.every((c) => c === NINETY_NINE)) return { type: "swap" };
  const cards = legalCards(hand, view.total);
  if (cards.length === 0) return { type: "play", card: hand[0] ?? 0 }; // the engine busts stuck players itself
  let card: number;
  if (level === "easy") card = rng() < 0.4 ? normalPick(hand, view.total) : cards[Math.floor(rng() * cards.length)];
  else if (level === "normal") card = normalPick(hand, view.total);
  else card = chooseHard(view, cards, rng);
  return { type: "play", card };
}
