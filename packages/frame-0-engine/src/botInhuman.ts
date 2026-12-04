// Frame-0 "inhuman" bot: determinized Monte-Carlo search with full-table rollouts.
//
// It plays honestly: it sees only a PlayerView. From the view it knows its own frame, the whole face-up
// discard pile (in order), the deck size and which opponent slots hold a card taken face up from the pile
// (SeatView.known). Everything else (deck + the opponents' hidden slots) is known only as a set, so each
// sample deals a random order of that set to the hidden slots and the deck ("determinization"). Every
// candidate move is then played forward with ALL players simulated by the hard heuristic (the bot itself
// follows it too, with a run-chasing mode for ascending frames) until somebody calls Frame-0. The value is
// the points scored at that moment, so round-end timing, opponents taking our discards and call-or-chase
// decisions come out of the simulation instead of a fixed hazard rate.

import type { Action, Card, PlayerView } from "./types";
import { RACK_SIZE } from "./playerCounts";
import { isFrame0, prefixLength, runBonus, longestRun } from "./rules";
import { canDrawDeck } from "./game";
import { fillableChainFast } from "./botEval";
import { ProbModel } from "./botProb";

const WIN = 1e6;
const HORIZON = 40; // own turns simulated per rollout
const CHASE_TURNS = 14; // own turns a "keep building the run" rollout may continue
const FRAME_POINTS = 75;
export interface InhumanOptions {
  budgetMs?: number;
  /** Hard cap on sampled futures per decision (work cap so tests and CI stay quick). */
  maxSamples?: number;
  /** "rollout": hard policy inside the rollouts; "prob": draw/place by the probability model only; "hybrid": rollouts whose own policy is the probability model. */
  mode?: "rollout" | "prob" | "hybrid";
}

/** Tunables (mutable so the benchmark script can sweep them). Thresholds are in expected draws saved. */
export const TUNE = { takeTh: 1.0, keepTh: 0, drawMargin: 0, z: 0.8, rel: 0 };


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


// ---- simulation ----

/** Weight of the opponents' points in a rollout result (0 = maximise own points only). */

interface Sim {
  n: number;
  me: number;
  maxCard: number;
  fr: number[][]; // working frames per seat (index = seat)
  pile: number[]; // discard pile, top = pile[pl - 1]
  pl: number;
  pm: ProbModel | null; // when set, my own moves follow the probability model
  seq: readonly number[]; // deck in draw order
  pos: number;
}

function prefixOf(f: readonly number[]): number {
  let k = 1;
  while (k < RACK_SIZE && f[k] > f[k - 1]) k++;
  return k;
}

/** Points for everybody at a round end, from my point of view. `caller` = seat that called, -1 = nobody. */
function settle(s: Sim, caller: number): number {
  const mine = s.fr[s.me];
  if (caller === s.me) {
    let v = FRAME_POINTS + runBonus(mine);
    if (TUNE.rel > 0) for (let o = 0; o < s.n; o++) if (o !== s.me) v -= (TUNE.rel * 5 * prefixOf(s.fr[o])) / (s.n - 1);
    return v;
  }
  let v = 5 * prefixOf(mine);
  if (TUNE.rel > 0 && caller >= 0) v -= TUNE.rel * (FRAME_POINTS + runBonus(s.fr[caller]));
  return v;
}

/** Like bestSlot but by expected draws needed: gain = draws saved (bp[0]), slot in bp[1]. */
function bestSlotP(pm: ProbModel, f: number[], card: number, t0: number): void {
  let bt = Infinity;
  let bs = 0;
  for (let i = 0; i < RACK_SIZE; i++) {
    const old = f[i];
    f[i] = card;
    const t = pm.turns(f);
    f[i] = old;
    if (t < bt) { bt = t; bs = i; }
  }
  bp[0] = t0 - bt;
  bp[1] = bs;
}

/** One policy turn for a non-chasing player (hard policy, or the probability model for me when sim.pm is set). Returns false when the deck is empty. */
function hardTurn(s: Sim, f: number[], mine = false): boolean {
  const pm = mine ? s.pm : null;
  const t0 = pm ? pm.turns(f) : Infinity;
  const usePm = pm !== null && t0 !== Infinity;
  const cur = usePm ? t0 : evalHard(f, s.maxCard);
  const top = s.pile[s.pl - 1];
  if (usePm) bestSlotP(pm as ProbModel, f, top, cur);
  else bestSlot(f, top, cur, s.maxCard);
  if (bp[0] > (usePm ? TUNE.takeTh : 4)) {
    const sl = bp[1];
    s.pile[s.pl - 1] = f[sl];
    f[sl] = top;
    return true;
  }
  if (s.pos >= s.seq.length) return false;
  const c = s.seq[s.pos++];
  if (usePm) bestSlotP(pm as ProbModel, f, c, cur);
  else bestSlot(f, c, cur, s.maxCard);
  if (bp[0] > (usePm ? TUNE.keepTh : 0.5)) {
    const sl = bp[1];
    s.pile[s.pl++] = f[sl];
    f[sl] = c;
  } else s.pile[s.pl++] = c;
  return true;
}

/** Ascending frame, not calling yet: draw from the deck and keep the frame ascending with the longest run. */
function buildTurn(s: Sim, f: number[]): boolean {
  if (s.pos >= s.seq.length) return false;
  const c = s.seq[s.pos++];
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
    s.pile[s.pl++] = f[bs];
    f[bs] = c;
  } else s.pile[s.pl++] = c;
  return true;
}

/**
 * Plays on until somebody calls. `seat` moves next. `chaseBase` >= 0: my frame is ascending and I decided not to call:
 * keep it ascending and call as soon as the run bonus beats `chaseBase`.
 */
function rollout(s: Sim, seat: number, chaseBase: number): number {
  const chaseEnd = CHASE_TURNS;
  let t = 0;
  const me = s.me;
  for (;;) {
    const f = s.fr[seat];
    if (seat === me) {
      if (t >= HORIZON) return settle(s, -1);
      t++;
      if (isAsc(f)) {
        if (chaseBase < 0 || runBonus(f) > chaseBase || t >= chaseEnd) return settle(s, me);
        if (!buildTurn(s, f)) return settle(s, -1);
      } else if (!hardTurn(s, f, true)) return settle(s, -1);
      if (isAsc(f) && (chaseBase < 0 || runBonus(f) > chaseBase || t >= chaseEnd)) return settle(s, me);
    } else {
      if (!hardTurn(s, f)) return settle(s, -1);
      if (isAsc(f)) return settle(s, seat);
    }
    seat = seat + 1 === s.n ? 0 : seat + 1;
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

export function chooseInhuman(view: PlayerView, rng: () => number, opts: InhumanOptions = {}): Action {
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

  if (view.step === "draw" && !deckOk) return ascNow ? { type: "call" } : { type: "draw", from: "discard" };
  if (view.step === "draw" && view.discardTop === null) return { type: "draw", from: "deck" };

  // ---- what is known: my frame, the pile, my drawn card, opponents' public slots, a flipped deck's order ----
  const pile0 = (view.discardPile ?? view.recentDiscards).slice();
  const flipped = view.flippedDeck ?? null;
  const seen = new Set<number>(frame);
  for (const c of pile0) seen.add(c);
  if (view.drawn && view.drawn.card !== null) seen.add(view.drawn.card);
  const oppKnown: (number | null)[][] = [];
  for (let o = 0; o < n; o++) {
    const kn = o === seat ? null : view.seats[o].known;
    oppKnown.push(o === seat ? [] : Array.from({ length: RACK_SIZE }, (_, i) => (kn ? kn[i] ?? null : null)));
    if (kn) for (const c of kn) if (c !== null && o !== seat) seen.add(c);
  }
  if (flipped) for (const c of flipped) seen.add(c);
  const unseen: number[] = [];
  for (let c = 1; c <= maxCard; c++) if (!seen.has(c)) unseen.push(c);

  const sim: Sim = { n, me: seat, maxCard, fr: [], pile: new Array<number>(pile0.length + 200), pl: 0, pm: null, seq: [], pos: 0 };
  for (let o = 0; o < n; o++) sim.fr.push(new Array<number>(RACK_SIZE).fill(0));
  const base: number[][] = [];
  for (let o = 0; o < n; o++) base.push(new Array<number>(RACK_SIZE).fill(0));
  const buf: number[] = [];
  let pos0 = 0;
  let deckSeq: readonly number[] = buf;

  /** Deals a random determinization: opponents' hidden slots (and, without a flip, the deck order) from the unseen set. */
  const deal = (): void => {
    shuffled(unseen, rng, buf);
    let k = 0;
    for (let o = 0; o < n; o++) {
      if (o === seat) continue;
      for (let i = 0; i < RACK_SIZE; i++) {
        const kc = oppKnown[o][i];
        base[o][i] = kc !== null ? kc : buf[k++] ?? 1;
      }
    }
    if (flipped) {
      deckSeq = flipped;
      pos0 = 0;
    } else {
      deckSeq = buf;
      pos0 = k;
      // Opponents have played turns already: their hidden slots are better than random. Replay their turns with the hard
      // policy, drawing from the unseen pool (replaced cards go back into it), never touching slots known from the pile.
      for (let o = 0; o < n; o++) {
        if (o === seat || turnsOf[o] === 0) continue;
        const f = base[o];
        for (let t = 0; t < turnsOf[o]; t++) {
          const ci = k + Math.floor(rng() * (buf.length - k));
          if (ci >= buf.length) break;
          const c = buf[ci];
          const cur = evalHard(f, maxCard);
          let bg = -Infinity;
          let bs = -1;
          for (let i = 0; i < RACK_SIZE; i++) {
            if (oppKnown[o][i] !== null) continue;
            const old = f[i];
            f[i] = c;
            const g = evalHard(f, maxCard) - cur;
            f[i] = old;
            if (g > bg) { bg = g; bs = i; }
          }
          if (bs >= 0 && bg > 0.5) {
            buf[ci] = f[bs];
            f[bs] = c;
          }
        }
      }
    }
  };
  /** Resets the simulation to the dealt position before my candidate move. */
  const prep = (): number[] => {
    for (let o = 0; o < n; o++) {
      const src = o === seat ? frame : base[o];
      const dst = sim.fr[o];
      for (let i = 0; i < RACK_SIZE; i++) dst[i] = src[i];
    }
    for (let i = 0; i < pile0.length; i++) sim.pile[i] = pile0[i];
    sim.pl = pile0.length;
    sim.seq = deckSeq;
    sim.pos = pos0;
    return sim.fr[seat];
  };
  const next = (seat + 1) % n;
  // Measured: the probability policy inside the rollouts helps in 2-player games; with 3-4 players the hard policy is better.
  const mode = opts.mode ?? (n === 2 ? "hybrid" : "rollout");
  const pm = mode === "rollout" ? null : new ProbModel(maxCard, flipped ? unseen.concat(flipped) : unseen);
  sim.pm = mode === "hybrid" ? pm : null;
  const turnsOf: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < view.turnsThisRound; i++) turnsOf[(view.startSeat + i) % n]++;

  // Batches of samples until time or work cap runs out. fn adds each candidate's value for one sampled
  // future into vals; the loop keeps paired differences against candidate `baseIdx` (the hard policy's own choice).
  const sampleLoop = (candidates: number, baseIdx: number, fn: (vals: number[]) => void): { pick: () => number } => {
    const sums = new Array<number>(candidates).fill(0);
    const sq = new Array<number>(candidates).fill(0);
    const vals = new Array<number>(candidates).fill(0);
    let count = 0;
    while (count < cap) {
      for (let b = 0; b < 8 && count < cap; b++, count++) {
        deal();
        fn(vals);
        for (let k = 0; k < candidates; k++) {
          const d = vals[k] - vals[baseIdx];
          sums[k] += d;
          sq[k] += d * d;
        }
      }
      if (timeUp()) break;
    }
    // Move off the hard policy's choice only when the paired advantage is statistically clear (noise guard).
    const pick = (): number => {
      let bi = baseIdx;
      let bz = 0;
      for (let k = 0; k < candidates; k++) {
        if (k === baseIdx || count < 2) continue;
        const mean = sums[k] / count;
        const varr = Math.max(1e-9, (sq[k] / count - mean * mean) / (count - 1));
        const z = mean / Math.sqrt(varr);
        if (mean > 0 && z > TUNE.z && z > bz) { bz = z; bi = k; }
      }
      return bi;
    };
    return { pick };
  };

  // --- ascending frame: call now, or keep building a longer run? ---
  if (view.step === "call" || (view.step === "draw" && ascNow)) {
    const baseBonus = runBonus(frame);
    if (baseBonus >= 400 || view.deckSize < 8) return { type: "call" };
    const callV = FRAME_POINTS + baseBonus;
    const mineFirst = view.step === "draw";
    const r = sampleLoop(2, 0, (vals) => {
      prep();
      vals[0] = callV;
      vals[1] = rollout(sim, mineFirst ? seat : next, baseBonus);
    });
    if (r.pick() === 1) return view.step === "call" ? { type: "pass" } : { type: "draw", from: "deck" };
    return { type: "call" };
  }

  // --- draw step: discard pile or deck ---
  if (view.step === "draw") {
    const dc = view.discardTop as Card;
    const cur = evalHard(frame, maxCard);
    const hardTakesDiscard = (() => {
      const f = frame.slice();
      bestSlot(f, dc, cur, maxCard);
      return bp[0] > 4;
    })();
    let probTakes: boolean | null = null;
    if (pm) {
      const t0 = pm.turns(frame);
      if (t0 !== Infinity) {
        const f = frame.slice();
        const best = (card: number): number => {
          let bt = t0;
          for (let i = 0; i < RACK_SIZE; i++) {
            const old = f[i];
            f[i] = card;
            const t = pm.turns(f);
            f[i] = old;
            if (t < bt) bt = t;
          }
          return bt; // discarding the card instead keeps t0
        };
        // the discard card must be placed (cannot be thrown back): its cost is the best slot, even if worse than t0
        let td = Infinity;
        for (let i = 0; i < RACK_SIZE; i++) {
          const old = f[i];
          f[i] = dc;
          const t = pm.turns(f);
          f[i] = old;
          if (t < td) td = t;
        }
        let tk = 0;
        if (flipped) tk = best(flipped[0]);
        else {
          for (const c of unseen) tk += best(c);
          tk /= Math.max(1, unseen.length);
        }
        probTakes = td < tk - TUNE.drawMargin;
      }
    }
    if (mode === "prob" && probTakes !== null) return { type: "draw", from: probTakes ? "discard" : "deck" };
    const r = sampleLoop(2, (mode === "hybrid" && probTakes !== null ? probTakes : hardTakesDiscard) ? 0 : 1, (vals) => {
      // option 0: take the discard card, hard placement
      let f = prep();
      bestSlot(f, dc, cur, maxCard);
      let s = bp[1];
      sim.pile[sim.pl - 1] = f[s];
      f[s] = dc;
      vals[0] = isAsc(f) ? settle(sim, seat) : rollout(sim, next, -1);
      // option 1: deck card, placed or discarded by the hard policy
      f = prep();
      if (sim.pos >= sim.seq.length) { vals[1] = -1e3; return; }
      const c = sim.seq[sim.pos++];
      bestSlot(f, c, cur, maxCard);
      if (bp[0] > 0.5) {
        s = bp[1];
        sim.pile[sim.pl++] = f[s];
        f[s] = c;
        vals[1] = isAsc(f) ? settle(sim, seat) : rollout(sim, next, -1);
      } else {
        sim.pile[sim.pl++] = c;
        vals[1] = rollout(sim, next, -1);
      }
    });
    return { type: "draw", from: r.pick() === 0 ? "discard" : "deck" };
  }

  // --- place step ---
  const drawn = (view.drawn as { from: "deck" | "discard"; card: number }).card;
  const fromDeck = view.drawn?.from === "deck";
  const cur = evalHard(frame, maxCard);
  const gains: { s: number; g: number }[] = [];
  {
    const f = frame.slice();
    for (let s = 0; s < RACK_SIZE; s++) {
      const old = f[s];
      f[s] = drawn;
      gains.push({ s, g: evalHard(f, maxCard) - cur + (isAsc(f) ? 1000 : 0) });
      f[s] = old;
    }
  }
  gains.sort((a, b) => b.g - a.g);
  const cands: number[] = gains.slice(0, 4).map((x) => x.s); // slot index, or -1 = discard the drawn card
  if (fromDeck) cands.push(-1);
  if (cands.length === 1) return { type: "place", slot: cands[0] };
  let probBk = -1;
  if (pm) {
    const f = frame.slice();
    let bt = Infinity;
    let bk = -2;
    cands.forEach((sl, k) => {
      let t: number;
      if (sl >= 0) {
        const old = f[sl];
        f[sl] = drawn;
        t = isAsc(f) ? -1 : pm.turns(f);
        f[sl] = old;
      } else t = pm.turns(f);
      if (t < bt - (sl === -1 ? 0 : 0)) { bt = t; bk = k; }
    });
    if (bk >= 0 && bt !== Infinity) {
      probBk = bk;
      if (mode === "prob") return cands[bk] >= 0 ? { type: "place", slot: cands[bk] } : { type: "discard" };
    }
  }
  const chaseBase = ascNow ? runBonus(frame) : -1;
  const hardKeeps = !fromDeck || gains[0].g > 0.5;
  const r = sampleLoop(cands.length, mode === "hybrid" && probBk >= 0 ? probBk : hardKeeps ? 0 : cands.length - 1, (vals) => {
    for (let k = 0; k < cands.length; k++) {
      const f = prep();
      const s = cands[k];
      if (s >= 0) {
        sim.pile[sim.pl++] = f[s];
        f[s] = drawn;
      } else sim.pile[sim.pl++] = drawn;
      vals[k] = isAsc(f) ? settle(sim, seat) : rollout(sim, next, s < 0 ? chaseBase : -1);
    }
  });
  const bi = r.pick();
  return cands[bi] >= 0 ? { type: "place", slot: cands[bi] } : { type: "discard" };
}
