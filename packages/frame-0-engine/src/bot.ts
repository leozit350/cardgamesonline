// Frame-0 bots. They see only a PlayerView (never full state) and must be cheap (well under 1 ms).
//
// Every level scores a frame with an evaluation function and picks the draw source / slot with
// the best gain. Normal values closeness to each slot's "target band" plus ascending structure;
// hard additionally values the longest fillable chain (values that still leave room for the
// slots between them); easy is normal with noise and random slips.

import type { Action, PlayerView, Card } from "./types";
import { RACK_SIZE } from "./playerCounts";
import { isFrame0, prefixLength } from "./rules";
import { canDrawDeck } from "./game";
import { chooseInhuman } from "./botInhuman";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

export interface BotOptions {
  /** Wall-clock budget for the search levels (inhuman). */
  budgetMs?: number;
  /** Cap on sampled futures per decision (keeps tests quick regardless of the clock). */
  maxSamples?: number;
}

const WIN = 1e6;

/** Card range of the deck: 20 + 10n for n players. */
function maxCardFor(view: PlayerView): number {
  return 20 + 10 * view.numPlayers;
}

/** Longest chain of slots that can all be part of one strictly ascending frame
 * (v_j - v_i >= j - i, within the bounds that leave room at both ends). */
function fillableChain(frame: readonly Card[], maxCard: number): number {
  // w_i = v_i - i must be non-decreasing along the chain, and 1 <= w_i <= maxCard - (RACK_SIZE - 1).
  const hi = maxCard - (RACK_SIZE - 1);
  const best: number[] = [];
  let top = 0;
  for (let i = 0; i < frame.length; i++) {
    const w = frame[i] - i;
    if (w < 1 || w > hi) {
      best.push(0);
      continue;
    }
    let b = 1;
    for (let j = 0; j < i; j++) if (best[j] > 0 && frame[j] - j <= w && best[j] + 1 > b) b = best[j] + 1;
    best.push(b);
    if (b > top) top = b;
  }
  return top;
}

function bandCost(frame: readonly Card[], maxCard: number): number {
  let c = 0;
  const per = maxCard / RACK_SIZE;
  for (let i = 0; i < frame.length; i++) c += Math.abs(frame[i] - (i + 0.5) * per);
  return c / maxCard;
}

function evaluate(frame: readonly Card[], maxCard: number, level: BotLevel): number {
  if (isFrame0(frame)) return WIN;
  const prefix = prefixLength(frame);
  let pairs = 0;
  for (let i = 1; i < frame.length; i++) if (frame[i] > frame[i - 1]) pairs++;
  const cost = bandCost(frame, maxCard);
  if (level === "hard") return 10 * fillableChain(frame, maxCard) + 3 * prefix + pairs - 4 * cost;
  return 3 * prefix + 2 * pairs - 8 * cost;
}

interface Placement {
  slot: number;
  gain: number;
}

function bestPlacement(frame: readonly Card[], card: Card, cur: number, maxCard: number, level: BotLevel, noise: () => number): Placement {
  const f = frame.slice();
  let best: Placement = { slot: 0, gain: -Infinity };
  for (let i = 0; i < f.length; i++) {
    const old = f[i];
    f[i] = card;
    const g = evaluate(f, maxCard, level) - cur + noise();
    f[i] = old;
    if (g > best.gain) best = { slot: i, gain: g };
  }
  return best;
}

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts: BotOptions = {}): Action {
  if (level === "inhuman") return chooseInhuman(view, rng, opts);
  const seat = view.viewer;
  const me = seat === null ? null : view.seats[seat];
  if (seat === null || !me || !me.frame) throw new Error("bot needs a seated view");
  const frame = me.frame;
  const maxCard = maxCardFor(view);
  const amp = level === "easy" ? 12 : 0;
  const noise = amp > 0 ? () => (rng() - 0.5) * amp : () => 0;
  const cur = evaluate(frame, maxCard, level);

  if (view.step === "call" || isFrame0(frame)) return { type: "call" };

  if (view.step === "draw") {
    const deckOk = canDrawDeck(view.deckSize, view.discardCount);
    if (!deckOk) return { type: "draw", from: "discard" };
    if (view.discardTop === null) return { type: "draw", from: "deck" };
    const p = bestPlacement(frame, view.discardTop, cur, maxCard, level, noise);
    const threshold = level === "hard" ? 4 : level === "normal" ? 3 : 4;
    return { type: "draw", from: p.gain > threshold ? "discard" : "deck" };
  }

  const drawn = view.drawn ? view.drawn.card : null;
  if (drawn === null) throw new Error("bot has no drawn card");
  const p = bestPlacement(frame, drawn, cur, maxCard, level, noise);
  if (view.drawn && view.drawn.from === "discard") return { type: "place", slot: p.slot };
  const keep = level === "hard" ? 0.5 : 1;
  return p.gain > keep ? { type: "place", slot: p.slot } : { type: "discard" };
}
