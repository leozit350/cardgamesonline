// FROZEN copy of the previous inhuman bot, kept only as a benchmark baseline (scripts/bench.ts). Not exported.
// Frame-0 "inhuman" bot: Monte-Carlo search over sampled futures.
//
// It plays honestly: it sees only a PlayerView. From the view it knows its own frame, the whole
// face-up discard pile and the deck size, so the cards it cannot see (deck + opponents' frames)
// are known exactly; it samples random orders of that unseen set ("determinizations") and plays
// each candidate move forward with the hard heuristic as the rollout policy, scoring how fast and
// how richly the frame completes. Opponents are modelled by the cards they consume and discard.
// A completed frame is worth 75 + run bonus, discounted by the chance that somebody else calls first;
// that discount also drives the "call now or keep building a longer run" decision.

import type { Action, Card, PlayerView } from "./types";
import { RACK_SIZE } from "./playerCounts";
import { isFrame0, prefixLength, runBonus, longestRun } from "./rules";
import { canDrawDeck } from "./game";
import { fillableChainFast } from "./botEval";

const WIN = 1e6;
const HORIZON = 40; // own turns simulated per rollout
const CHASE_TURNS = 14; // own turns a "keep building the run" rollout may continue
const FRAME_POINTS = 75;
const Z_SWITCH = 1.2;
/** Chance per own turn that an opponent calls first (per opponent). Calibrated against hard bots. */
const HAZARD_TOTAL = 0.1; // measured: hard bots end a round about every 10 own turns

export interface InhumanOptions {
  budgetMs?: number;
  /** Hard cap on sampled futures per decision (work cap so tests and CI stay quick). */
  maxSamples?: number;
}

declare const performance: { now(): number } | undefined;
const clock = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

// ---- evaluation (same formula as the hard bot, allocation free) ----

function evalHard(f: readonly number[], maxCard: number): number {
  let asc = true;
  let prefix = 1;
  let prefixOpen = true;
  let pairs = 0;
  let cost = 0;
  const per = maxCard / RACK_SIZE;
  for (let i = 0; i < RACK_SIZE; i++) {
    cost += Math.abs(f[i] - (i + 0.5) * per);
    if (i > 0) {
      if (f[i] > f[i - 1]) {
        pairs++;
        if (prefixOpen) prefix++;
      } else {
        asc = false;
        prefixOpen = false;
      }
    }
  }
  if (asc) return WIN;
  return 10 * fillableChainFast(f, maxCard) + 3 * prefix + pairs - 4 * (cost / maxCard);
}

const isAsc = (f: readonly number[]): boolean => {
  for (let i = 1; i < RACK_SIZE; i++) if (f[i] <= f[i - 1]) return false;
  return true;
};

/** Best slot for `card` by the hard evaluation; returns gain over `cur` in out[0], slot in out[1]. */
const bp = [0, 0];
function bestSlot(f: number[], card: number, cur: number, maxCard: number): void {
  let bg = -Infinity;
  let bs = 0;
  for (let i = 0; i < RACK_SIZE; i++) {
    const old = f[i];
    f[i] = card;
    const g = evalHard(f, maxCard) - cur;
    f[i] = old;
    if (g > bg) {
      bg = g;
      bs = i;
    }
  }
  bp[0] = bg;
  bp[1] = bs;
}

// ---- rollouts ----

interface Model {
  maxCard: number;
  opp: number;
  surv: number[]; // surv[t] = chance nobody called in the first t own turns
  rng: () => number;
}

function callValue(m: Model, f: readonly number[], t: number): number {
  const s = m.surv[Math.min(t, m.surv.length - 1)];
  return s * (FRAME_POINTS + runBonus(f)) + (1 - s) * RACK_SIZE * 5;
}

function openValue(m: Model, f: readonly number[], t: number): number {
  const s = m.surv[Math.min(t, m.surv.length - 1)];
  return s * (5 * prefixLength(f) + 8) + (1 - s) * 5 * prefixLength(f);
}

/**
 * Plays on from a position after own turn `t` (frame `f`, discard top `top`) using sampled deck
 * order `seq` from index `pos`. `chaseBase` >= 0 means the frame was ascending and we decided not to
 * call: keep it ascending and call as soon as the run bonus beats `chaseBase`.
 * `mineFirst`: our own turn comes before the opponents' (used when evaluating "continue" at the draw step).
 */
function rollout(m: Model, f: number[], top: number, seq: readonly number[], pos: number, t: number, chaseBase: number, mineFirst: boolean): number {
  const maxCard = m.maxCard;
  let first = mineFirst;
  const chaseEnd = t + CHASE_TURNS;
  for (;;) {
    if (!first) {
      if (isAsc(f)) {
        if (chaseBase < 0 || runBonus(f) > chaseBase || t >= chaseEnd) return callValue(m, f, t);
      }
      if (t >= HORIZON) return openValue(m, f, t);
      for (let o = 0; o < m.opp; o++) {
        if (pos + 2 >= seq.length) return openValue(m, f, t);
        const c = seq[pos++];
        top = m.rng() < 0.5 ? c : seq[pos++];
      }
      t++;
    }
    first = false;
    if (pos + 1 >= seq.length) return openValue(m, f, t);
    if (isAsc(f)) {
      // building the run: draw from the deck; keep the frame ascending, never shorten the run
      const c = seq[pos++];
      const runNow = longestRun(f);
      let bs = -1;
      let br = runNow - 1;
      for (let i = 0; i < RACK_SIZE; i++) {
        const old = f[i];
        f[i] = c;
        if (isAsc(f)) {
          const r = longestRun(f);
          if (r > br) {
            br = r;
            bs = i;
          }
        }
        f[i] = old;
      }
      if (bs >= 0 && br >= runNow) {
        top = f[bs];
        f[bs] = c;
      } else top = c;
      continue;
    }
    // hard policy
    const cur = evalHard(f, maxCard);
    bestSlot(f, top, cur, maxCard);
    if (bp[0] > 4) {
      const s = bp[1];
      const old = f[s];
      f[s] = top;
      top = old;
    } else {
      const c = seq[pos++];
      bestSlot(f, c, cur, maxCard);
      if (bp[0] > 0.5) {
        const s = bp[1];
        const old = f[s];
        f[s] = c;
        top = old;
      } else top = c;
    }
  }
}

// ---- decision ----

function shuffled(src: readonly number[], rng: () => number, out: number[]): number[] {
  for (let i = 0; i < src.length; i++) out[i] = src[i];
  out.length = src.length;
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

export function chooseInhumanV1(view: PlayerView, rng: () => number, opts: InhumanOptions = {}): Action {
  const seat = view.viewer;
  const me = seat === null ? null : view.seats[seat];
  if (seat === null || !me || !me.frame) throw new Error("bot needs a seated view");
  const frame = me.frame;
  const n = view.numPlayers;
  const maxCard = 20 + 10 * n;
  const budget = opts.budgetMs ?? 1200;
  const cap = opts.maxSamples ?? Math.max(24, Math.min(2500, Math.round(budget * 2)));
  const t0 = clock();
  const timeUp = () => clock() - t0 > budget;

  const ascNow = isAsc(frame);
  const deckOk = canDrawDeck(view.deckSize, view.discardCount);

  // forced / trivial cases
  if (view.step === "draw" && !deckOk) return ascNow ? { type: "call" } : { type: "draw", from: "discard" };
  if (view.step === "draw" && view.discardTop === null) return { type: "draw", from: "deck" };

  // cards I cannot see: everything except my frame, the discard pile and my drawn card
  const seen = new Set<number>(frame);
  const pile = view.discardPile ?? view.recentDiscards;
  for (const c of pile) seen.add(c);
  if (view.drawn && view.drawn.card !== null) seen.add(view.drawn.card);
  const unseen: number[] = [];
  for (let c = 1; c <= maxCard; c++) if (!seen.has(c)) unseen.push(c);

  const opp = n - 1;
  const surv: number[] = [1];
  for (let t = 1; t <= HORIZON + CHASE_TURNS + 2; t++) surv.push(surv[t - 1] * (1 - HAZARD_TOTAL));
  const m: Model = { maxCard, opp, surv, rng };
  const buf: number[] = [];
  const work: number[] = [];
  const top0 = view.discardTop ?? 0;

  // Batches of samples until time or work cap runs out. fn adds each candidate's value for one sampled
  // future into vals; the loop keeps paired differences against candidate `base` (the hard policy's own choice).
  const sampleLoop = (candidates: number, base: number, fn: (seq: number[], vals: number[]) => void): { sums: number[]; count: number; pick: () => number } => {
    const sums = new Array<number>(candidates).fill(0);
    const sq = new Array<number>(candidates).fill(0);
    const vals = new Array<number>(candidates).fill(0);
    let count = 0;
    while (count < cap) {
      for (let b = 0; b < 8 && count < cap; b++, count++) {
        fn(shuffled(unseen, rng, buf), vals);
        for (let k = 0; k < candidates; k++) {
          const d = vals[k] - vals[base];
          sums[k] += d;
          sq[k] += d * d;
        }
      }
      if (timeUp()) break;
    }
    // Move off the hard policy's choice only when the paired advantage is statistically clear (noise guard).
    const pick = (): number => {
      let bi = base;
      let bz = 0;
      for (let k = 0; k < candidates; k++) {
        if (k === base || count < 2) continue;
        const mean = sums[k] / count;
        const varr = Math.max(1e-9, (sq[k] / count - mean * mean) / (count - 1));
        const z = mean / Math.sqrt(varr);
        if (mean > 0 && z > Z_SWITCH && z > bz) { bz = z; bi = k; }
      }
      return bi;
    };
    return { sums, count, pick };
  };
  const copy = (): number[] => {
    for (let i = 0; i < RACK_SIZE; i++) work[i] = frame[i];
    return work;
  };

  // --- ascending frame: call now, or keep building a longer run? ---
  if (view.step === "call" || (view.step === "draw" && ascNow)) {
    const base = runBonus(frame);
    const callV = FRAME_POINTS + base;
    // Nothing to gain: a run of 6+ is the maximum, and short of a decent chance of improving, take the points.
    if (base >= 400 || view.deckSize < 8) return { type: "call" };
    const mineFirst = view.step === "draw";
    // candidate 0 = call now (fixed value), candidate 1 = keep building
    const r = sampleLoop(2, 0, (seq, vals) => {
      const f = copy();
      vals[0] = callV;
      vals[1] = rollout(m, f, top0, seq, 0, 0, base, mineFirst);
    });
    if (r.pick() === 1) return view.step === "call" ? { type: "pass" } : { type: "draw", from: "deck" };
    return { type: "call" };
  }

  // --- draw step: discard pile or deck ---
  if (view.step === "draw") {
    const dc = view.discardTop as Card;
    const hardTakesDiscard = (() => {
      const f = copy();
      bestSlot(f, dc, evalHard(frame, maxCard), maxCard);
      return bp[0] > 4;
    })();
    const r = sampleLoop(2, hardTakesDiscard ? 0 : 1, (seq, sums) => {
      // option 0: take the discard card, hard-placement
      const cur = evalHard(frame, maxCard);
      let f = copy();
      bestSlot(f, dc, cur, maxCard);
      let s = bp[1];
      let old = f[s];
      f[s] = dc;
      sums[0] = isAsc(f) ? callValue(m, f, 1) : rollout(m, f, old, seq, 0, 1, -1, false);
      // option 1: deck card, placed or discarded by the hard policy
      f = copy();
      const c = seq[0];
      bestSlot(f, c, cur, maxCard);
      if (bp[0] > 0.5) {
        s = bp[1];
        old = f[s];
        f[s] = c;
        sums[1] = isAsc(f) ? callValue(m, f, 1) : rollout(m, f, old, seq, 1, 1, -1, false);
      } else sums[1] = rollout(m, f, c, seq, 1, 1, -1, false);
    });
    return { type: "draw", from: r.pick() === 0 ? "discard" : "deck" };
  }

  // --- place step ---
  const drawn = (view.drawn as { from: "deck" | "discard"; card: number }).card;
  const fromDeck = view.drawn?.from === "deck";
  const cur = evalHard(frame, maxCard);
  // candidate slots: the 4 best by heuristic gain plus any that complete the frame / keep it ascending
  const gains: { s: number; g: number }[] = [];
  {
    const f = copy();
    for (let s = 0; s < RACK_SIZE; s++) {
      const old = f[s];
      f[s] = drawn;
      gains.push({ s, g: evalHard(f, maxCard) - cur + (isAsc(f) ? 1000 : 0) });
      f[s] = old;
    }
  }
  gains.sort((a, b) => b.g - a.g);
  const slots = gains.slice(0, 4).map((x) => x.s);
  const cands: number[] = slots.slice(); // slot index, or -1 = discard the drawn card
  if (fromDeck) cands.push(-1);
  if (cands.length === 1) return { type: "place", slot: cands[0] };
  const chaseBase = ascNow ? runBonus(frame) : -1;
  const hardKeeps = !fromDeck || gains[0].g > 0.5;
  const r = sampleLoop(cands.length, hardKeeps ? 0 : cands.length - 1, (seq, sums) => {
    for (let k = 0; k < cands.length; k++) {
      const f = copy();
      const s = cands[k];
      let top: number;
      if (s >= 0) {
        top = f[s];
        f[s] = drawn;
      } else top = drawn;
      sums[k] = isAsc(f) ? callValue(m, f, 1) : rollout(m, f, top, seq, 0, 1, s < 0 ? chaseBase : -1, false);
    }
  });
  const bi = r.pick();
  return cands[bi] >= 0 ? { type: "place", slot: cands[bi] } : { type: "discard" };
}
