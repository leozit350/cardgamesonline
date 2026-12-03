// Bazaar Run bots. They see only a PlayerView (never full state) and must be cheap (well under 2 ms).
//
// Every legal action (exchanges enumerated distinct by card type) is applied to a small
// simulation of the bot's own side, then scored by an evaluation function:
//   realised tokens + discounted value of the goods still in hand (token tops, bonus odds,
//   chance to grow the set) + camel majority swing - what the market hands the opponent.
// Normal uses fixed odds; hard counts unseen cards for set-growth odds, scores the exact
// result of a round-ending sale, and values the 3-empty-stacks race; easy is normal with
// noise and occasional random slips.

import type { Action, BonusTier, CardType, Good, PlayerView } from "./types";
import { BONUS_TIERS, BONUS_VALUES, CAMEL_TOKEN, EMPTY_STACKS_TO_END, GOODS, GOOD_COUNTS, HAND_LIMIT } from "./playerCounts";
import { bonusTierFor, isPrecious, sum } from "./rules";
import { enumerateActions } from "./game";
import { chooseInhuman } from "./inhuman";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";

/** Time budget (ms) for the strong levels when they run in a browser (solo or delegated online bots). */
export const CLIENT_BOT_BUDGET_MS = { hard: 20, inhuman: 1500 } as const;

export interface BotOptions {
  budgetMs?: number;
}

/** Hard-bot tuning knobs (found by self-play against normal). */
const TUNE = { alpha: 0.85, alphaH: 0.75, pCap: 0.2, pMkt: 0.3, pUnseen: 0.9, camelW: 0.4, camelFlex: 0.2, threat: 0.1, betaH: 0.25, endW: 0.5, endBig: 30, handPen: 1.2 };

const NG = GOODS.length;
const GOOD_IX: Record<string, number> = { gems: 0, gold: 1, silver: 2, silk: 3, spice: 4, leather: 5 };
const TIER_MEAN: Record<BonusTier, number> = { 3: 2, 4: 5, 5: 9 };

interface Ctx {
  level: BotLevel;
  hand: readonly Good[];
  market: readonly CardType[];
  n0: number[];
  mkt0: number[];
  mcam0: number;
  camels: number;
  oppCamels: number;
  stacks: number[][];
  unseen: number[];
  unseenAll: number;
  bonusLeft: Record<BonusTier, number>;
  bonusMean: Record<BonusTier, number>;
  myGoods: number;
  myBonus: number;
  oppGoods: number;
  oppBonusEst: number;
  emptyNow: number;
}

function tierEV(c: Ctx, tier: BonusTier | null): number {
  if (tier === null || c.bonusLeft[tier] <= 0) return 0;
  return c.bonusMean[tier];
}

/** Value of selling `n` cards of good `g` now, given `used` tokens already gone from the top. */
function saleValue(c: Ctx, g: number, n: number, used: number): number {
  if (n <= 0) return 0;
  const st = c.stacks[g];
  let v = 0;
  for (let i = 0; i < n; i++) if (used + i < st.length) v += st[used + i];
  return v + tierEV(c, bonusTierFor(n));
}

function holdValue(c: Ctx, g: number, n: number, used: number, mktG: number): number {
  if (n <= 0) return 0;
  const alpha = c.level === "hard" ? TUNE.alphaH : TUNE.alpha;
  const v = saleValue(c, g, n, used);
  const dv = n < 8 ? saleValue(c, g, n + 1, used) - v : 0;
  let p = 0.3;
  if (c.level === "hard") {
    p = Math.min(TUNE.pCap, TUNE.pMkt * mktG + TUNE.pUnseen * (c.unseen[g] / Math.max(1, c.unseenAll)));
    if (c.unseen[g] + mktG === 0) p = 0;
  }
  let val = v;
  if (isPrecious(GOODS[g]) && n === 1) val *= 0.6;
  return alpha * (val + p * dv);
}

function evaluate(c: Ctx, a: Action, noise: number): number {
  const n = c.n0.slice();
  const mkt = c.mkt0.slice();
  const used = [0, 0, 0, 0, 0, 0];
  let camels = c.camels;
  let mcam = c.mcam0;
  let bank = 0;
  let bonusReal = 0;
  let empties = c.emptyNow;
  let handSize = c.hand.length;
  let ends = false;
  switch (a.type) {
    case "takeGood": {
      const g = GOOD_IX[c.market[a.index] as string];
      n[g]++;
      mkt[g]--;
      handSize++;
      break;
    }
    case "takeCamels":
      camels += mcam;
      mcam = 0;
      break;
    case "exchange":
      for (const i of a.take) {
        const g = GOOD_IX[c.market[i] as string];
        n[g]++;
        mkt[g]--;
      }
      for (const i of a.giveHand) {
        const g = GOOD_IX[c.hand[i]];
        n[g]--;
        mkt[g]++;
      }
      camels -= a.giveCamels;
      mcam += a.giveCamels;
      handSize += a.take.length - a.giveHand.length;
      break;
    case "sell": {
      const g = GOOD_IX[a.good];
      const st = c.stacks[g];
      for (let i = 0; i < a.count && i < st.length; i++) bank += st[i];
      bonusReal = tierEV(c, bonusTierFor(a.count));
      used[g] = a.count;
      n[g] -= a.count;
      handSize -= a.count;
      if (st.length > 0 && st.length - a.count <= 0) empties++;
      if (empties >= EMPTY_STACKS_TO_END) ends = true;
      break;
    }
  }
  let s = bank + bonusReal;
  for (let g = 0; g < NG; g++) s += holdValue(c, g, n[g], used[g], mkt[g]);
  if (handSize >= HAND_LIMIT) s -= c.level === "hard" ? TUNE.handPen : 1.2;
  else if (handSize === HAND_LIMIT - 1) s -= 0.3;
  // camels: majority swing, a little flexibility value, and the herd the opponent could grab
  const d = camels - c.oppCamels;
  const cw = c.level === "hard" ? TUNE.camelW : 1;
  s += cw * CAMEL_TOKEN * Math.tanh(d / 2.5) + (c.level === "hard" ? TUNE.camelFlex : 0.2) * Math.min(camels, 6);
  s += (c.level === "hard" ? TUNE.threat : 0.35) * CAMEL_TOKEN * Math.tanh((d - mcam) / 2.5);
  // what the market offers the opponent (top token of each good left there)
  const beta = c.level === "hard" ? TUNE.betaH : 0.08;
  let denial = 0;
  for (let g = 0; g < NG; g++) if (mkt[g] > 0) denial += mkt[g] * (c.stacks[g][used[g]] ?? 0) * (isPrecious(GOODS[g]) ? 1.3 : 1);
  s -= beta * denial;
  if (c.level === "hard") {
    const swing = camels > c.oppCamels ? CAMEL_TOKEN : camels < c.oppCamels ? -CAMEL_TOKEN : 0;
    const diff = c.myGoods + bank + c.myBonus + bonusReal - c.oppGoods - c.oppBonusEst + swing;
    if (ends) s += diff > 0 ? TUNE.endBig + diff : -TUNE.endBig + diff;
    else if (empties >= 2) s += TUNE.endW * diff;
  }
  return s + noise;
}

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts: BotOptions = {}): Action {
  if (level === "inhuman") return chooseInhuman(view, rng, opts.budgetMs ?? CLIENT_BOT_BUDGET_MS.inhuman);
  return scoreActions(view, level, rng)[0].action;
}

/** Everything the heuristic needs; built from a PlayerView, or straight from simulated state by the inhuman bot. */
export interface PolicyInput {
  hand: readonly Good[];
  market: readonly CardType[];
  camels: number;
  oppCamels: number;
  /** Remaining tokens per good, in GOODS order. */
  stacks: readonly (readonly number[])[];
  /** Sold cards per good, in GOODS order. */
  discard: readonly number[];
  bonusRemaining: Record<BonusTier, number>;
  /** Own bonus tokens (known to the owner). */
  myBonusTokens: readonly { tier: BonusTier; value: number }[];
  oppBonusCounts: Record<BonusTier, number>;
  myGoods: number;
  oppGoods: number;
}

/** All legal actions with the heuristic score of the given (non-inhuman) level, best first. */
export function scoreActions(view: PlayerView, level: BotLevel, rng: () => number = Math.random): { action: Action; score: number }[] {
  const seat = view.viewer;
  const me = seat === null ? null : view.seats[seat];
  if (seat === null || !me || !me.hand) throw new Error("bot needs a seated view");
  const opp = view.seats[1 - seat];
  if (level === "easy" && rng() < 0.2) {
    const actions = enumerateActions(view.market, me.hand, me.camels);
    if (actions.length === 0) throw new Error("bot has no legal action");
    return [{ action: actions[Math.floor(rng() * actions.length)], score: 0 }];
  }
  return scoreInput(
    {
      hand: me.hand,
      market: view.market,
      camels: me.camels,
      oppCamels: opp.camels,
      stacks: GOODS.map((g) => view.tokenStacks[g]),
      discard: GOODS.map((g) => view.discardCounts[g]),
      bonusRemaining: view.bonusRemaining,
      myBonusTokens: me.bonusTokens ?? [],
      oppBonusCounts: opp.bonusCounts,
      myGoods: me.goodsTotal,
      oppGoods: opp.goodsTotal,
    },
    level,
    rng,
  );
}

export function scoreInput(inp: PolicyInput, level: BotLevel, rng: () => number): { action: Action; score: number }[] {
  if (level === "inhuman") level = "hard";
  const hand = inp.hand;
  const actions = enumerateActions(inp.market, hand, inp.camels);
  if (actions.length === 0) throw new Error("bot has no legal action");
  const n0 = [0, 0, 0, 0, 0, 0];
  for (const g of hand) n0[GOOD_IX[g]]++;
  const mkt0 = [0, 0, 0, 0, 0, 0];
  let mcam0 = 0;
  for (const m of inp.market) {
    if (m === "camel") mcam0++;
    else mkt0[GOOD_IX[m]]++;
  }
  const stacks = inp.stacks as number[][];
  const unseen = GOODS.map((g, i) => GOOD_COUNTS[g] - mkt0[i] - n0[i] - inp.discard[i]);
  const unseenAll = sum(unseen);
  const bonusMean = { ...TIER_MEAN } as Record<BonusTier, number>;
  if (level === "hard") {
    for (const t of BONUS_TIERS) {
      let ownN = 0;
      let ownSum = 0;
      for (const b of inp.myBonusTokens) if (b.tier === t) { ownN++; ownSum += b.value; }
      const pool = BONUS_VALUES[t].length - ownN;
      bonusMean[t] = pool > 0 ? (sum(BONUS_VALUES[t]) - ownSum) / pool : 0;
    }
  }
  let oppBonusEst = 0;
  for (const t of BONUS_TIERS) oppBonusEst += inp.oppBonusCounts[t] * bonusMean[t];
  const c: Ctx = {
    level,
    hand,
    market: inp.market,
    n0,
    mkt0,
    mcam0,
    camels: inp.camels,
    oppCamels: inp.oppCamels,
    stacks,
    unseen,
    unseenAll,
    bonusLeft: inp.bonusRemaining,
    bonusMean,
    myGoods: inp.myGoods,
    myBonus: sum(inp.myBonusTokens.map((b) => b.value)),
    oppGoods: inp.oppGoods,
    oppBonusEst,
    emptyNow: stacks.filter((st) => st.length === 0).length,
  };
  const amp = level === "easy" ? 5 : 0.05;
  const out = actions.map((a) => ({ action: a, score: evaluate(c, a, (rng() - 0.5) * amp) }));
  out.sort((x, y) => y.score - x.score);
  return out;
}
