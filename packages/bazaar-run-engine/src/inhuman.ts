// "Inhuman" Bazaar Run bot: perfect-information Monte Carlo (determinized rollouts).
//
// It is honest: it only reads its PlayerView. The cards it cannot see (the opponent's hand, the
// draw pile, the face-down bonus tokens) are sampled uniformly from exactly what is still
// unaccounted for (exact card counting: all 62 cards minus market, own hand, herds and the discard),
// then each shortlisted move is played out to the end of the round against a hard opponent in
// every sampled world, on a small mutable simulator. Moves are compared on the same worlds
// (common random numbers) and scored by the resulting chance to win the match (seals), so it
// weighs the 3-empty-stacks race, bonus tokens and the camel majority through real play.

import type { Action, BonusTier, BonusToken, CardType, Good, PlayerView } from "./types";
import {
  BONUS_TIERS, BONUS_VALUES, CAMEL_COUNT, CAMEL_TOKEN, EMPTY_STACKS_TO_END, GOODS, GOOD_COUNTS, HAND_LIMIT, MAX_ROUND_TURNS,
} from "./playerCounts";
import { bonusTierFor, minSell, sortHand } from "./rules";
import { scoreActions, scoreInput, type PolicyInput } from "./bot";
import { shuffle } from "./rng";

const now = (): number => {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p ? p.now() : Date.now();
};

const SHORTLIST = 5;
const MAX_WORLDS = 600;
const MAX_ROLLOUT_PLIES = 120;
const GIX: Record<string, number> = { gems: 0, gold: 1, silver: 2, silk: 3, spice: 4, leather: 5 };

interface Sim {
  hand: [Good[], Good[]];
  camels: [number, number];
  market: CardType[];
  deck: CardType[];
  discard: number[];
  stacks: number[][];
  bonus: Record<BonusTier, number[]>;
  bonusTaken: [BonusToken[], BonusToken[]];
  goods: [number, number];
  goodTokens: [number, number];
  turn: number;
  turns: number;
  over: boolean;
}

function copy(s: Sim): Sim {
  return {
    hand: [s.hand[0].slice(), s.hand[1].slice()],
    camels: [s.camels[0], s.camels[1]],
    market: s.market.slice(),
    deck: s.deck.slice(),
    discard: s.discard.slice(),
    stacks: s.stacks.map((x) => x.slice()),
    bonus: { 3: s.bonus[3].slice(), 4: s.bonus[4].slice(), 5: s.bonus[5].slice() },
    bonusTaken: [s.bonusTaken[0].slice(), s.bonusTaken[1].slice()],
    goods: [s.goods[0], s.goods[1]],
    goodTokens: [s.goodTokens[0], s.goodTokens[1]],
    turn: s.turn,
    turns: s.turns,
    over: false,
  };
}

/** Sample one full state consistent with everything `view` shows. */
function world(view: PlayerView, rng: () => number): Sim {
  const me = view.viewer as number;
  const mine = view.seats[me];
  const opp = view.seats[1 - me];
  const myHand = mine.hand as Good[];
  const pool: Good[] = [];
  for (const g of GOODS) {
    let n = GOOD_COUNTS[g] - view.discardCounts[g] - myHand.filter((x) => x === g).length - view.market.filter((x) => x === g).length;
    while (n-- > 0) pool.push(g);
  }
  const camelsLeft = CAMEL_COUNT - view.market.filter((x) => x === "camel").length - mine.camels - opp.camels;
  const goodsCards = shuffle(pool, rng);
  const oppHand = sortHand(goodsCards.slice(0, opp.handCount));
  // the rest of the unseen goods plus the unseen camels form the draw pile (top = last)
  const deck: CardType[] = shuffle([...goodsCards.slice(opp.handCount), ...new Array<CardType>(Math.max(0, camelsLeft)).fill("camel")], rng);
  const bonus = {} as Record<BonusTier, number[]>;
  const oppBonus: BonusToken[] = [];
  for (const t of BONUS_TIERS) {
    const vals = BONUS_VALUES[t].slice();
    for (const b of mine.bonusTokens ?? []) {
      if (b.tier !== t) continue;
      const i = vals.indexOf(b.value);
      if (i >= 0) vals.splice(i, 1);
    }
    const sh = shuffle(vals, rng);
    for (let i = 0; i < opp.bonusCounts[t] && sh.length > 0; i++) oppBonus.push({ tier: t, value: sh.pop() as number });
    bonus[t] = sh;
  }
  const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
  const count = (sv: PlayerView["seats"][number]) => GOODS.reduce((a, g) => a + sv.goodsTokens[g].length, 0);
  const hand: [Good[], Good[]] = me === 0 ? [myHand.slice(), oppHand] : [oppHand, myHand.slice()];
  const camels: [number, number] = me === 0 ? [mine.camels, opp.camels] : [opp.camels, mine.camels];
  const taken: [BonusToken[], BonusToken[]] = me === 0 ? [(mine.bonusTokens ?? []).slice(), oppBonus] : [oppBonus, (mine.bonusTokens ?? []).slice()];
  void sum;
  return {
    hand,
    camels,
    market: view.market.slice(),
    deck,
    discard: GOODS.map((g) => view.discardCounts[g]),
    stacks: GOODS.map((g) => view.tokenStacks[g].slice()),
    bonus,
    bonusTaken: taken,
    goods: me === 0 ? [mine.goodsTotal, opp.goodsTotal] : [opp.goodsTotal, mine.goodsTotal],
    goodTokens: me === 0 ? [count(mine), count(opp)] : [count(opp), count(mine)],
    turn: view.turn,
    turns: view.turnsThisRound,
    over: false,
  };
}

/** Apply `a` for the player on turn, in place. Mirrors game.apply without events. */
function step(s: Sim, a: Action): void {
  const p = s.turn;
  const hand = s.hand[p];
  let ended = false;
  const refill = (slots: number[]): void => {
    const missing: number[] = [];
    for (const slot of slots) {
      if (s.deck.length === 0) missing.push(slot);
      else s.market[slot] = s.deck.pop() as CardType;
    }
    if (missing.length > 0) {
      for (const slot of missing.sort((x, y) => y - x)) s.market.splice(slot, 1);
      ended = true;
    }
  };
  if (a.type === "takeGood") {
    hand.push(s.market[a.index] as Good);
    s.hand[p] = sortHand(hand);
    refill([a.index]);
  } else if (a.type === "takeCamels") {
    const idx: number[] = [];
    s.market.forEach((c, i) => c === "camel" && idx.push(i));
    s.camels[p] += idx.length;
    refill(idx);
  } else if (a.type === "exchange") {
    const take = a.take.slice().sort((x, y) => x - y);
    const gives = a.giveHand.slice().sort((x, y) => x - y);
    const taken = take.map((i) => s.market[i] as Good);
    const gave = gives.map((i) => hand[i]);
    const put: CardType[] = [...gave];
    for (let i = 0; i < a.giveCamels; i++) put.push("camel");
    take.forEach((slot, i) => (s.market[slot] = put[i]));
    const rest = hand.filter((_, i) => !gives.includes(i));
    s.hand[p] = sortHand([...rest, ...taken]);
    s.camels[p] -= a.giveCamels;
  } else {
    const g = GIX[a.good];
    let removed = 0;
    s.hand[p] = hand.filter((x) => {
      if (x === a.good && removed < a.count) {
        removed++;
        return false;
      }
      return true;
    });
    s.discard[g] += a.count;
    const toks = s.stacks[g].splice(0, a.count);
    for (const v of toks) s.goods[p] += v;
    s.goodTokens[p] += toks.length;
    const tier = bonusTierFor(a.count);
    if (tier !== null && s.bonus[tier].length > 0) s.bonusTaken[p].push({ tier, value: s.bonus[tier].pop() as number });
    let empty = 0;
    for (const st of s.stacks) if (st.length === 0) empty++;
    if (empty >= EMPTY_STACKS_TO_END) ended = true;
  }
  s.turns++;
  if (s.turns >= MAX_ROUND_TURNS) ended = true;
  if (ended) s.over = true;
  else s.turn = 1 - p;
}

const bonusSum = (t: BonusToken[]): number => t.reduce((x, b) => x + b.value, 0);

/** Round result for seat `me`: [+1 win / 0 draw / -1 loss, score margin]. */
function result(s: Sim, me: number): [number, number] {
  const tok = s.camels[0] === s.camels[1] ? -1 : s.camels[0] > s.camels[1] ? 0 : 1;
  const sc = [0, 1].map((i) => s.goods[i] + bonusSum(s.bonusTaken[i]) + (tok === i ? CAMEL_TOKEN : 0));
  let w = 0;
  if (sc[0] !== sc[1]) w = sc[0] > sc[1] ? 1 : -1;
  else if (s.bonusTaken[0].length !== s.bonusTaken[1].length) w = s.bonusTaken[0].length > s.bonusTaken[1].length ? 1 : -1;
  else if (s.goodTokens[0] !== s.goodTokens[1]) w = s.goodTokens[0] > s.goodTokens[1] ? 1 : -1;
  const f = me === 0 ? 1 : -1;
  return [w * f, (sc[0] - sc[1]) * f];
}

function input(s: Sim, p: number): PolicyInput {
  const o = 1 - p;
  const oc = { 3: 0, 4: 0, 5: 0 } as Record<BonusTier, number>;
  for (const b of s.bonusTaken[o]) oc[b.tier]++;
  return {
    hand: s.hand[p],
    market: s.market,
    camels: s.camels[p],
    oppCamels: s.camels[o],
    stacks: s.stacks,
    discard: s.discard,
    bonusRemaining: { 3: s.bonus[3].length, 4: s.bonus[4].length, 5: s.bonus[5].length },
    myBonusTokens: s.bonusTaken[p],
    oppBonusCounts: oc,
    myGoods: s.goods[p],
    oppGoods: s.goods[o],
  };
}

/** Chance estimate of winning the match given seals after the round (later rounds assumed even). */
function matchValue(a: number, b: number, need: number): number {
  if (a >= need) return 1;
  if (b >= need) return 0;
  return 0.5 + (0.25 * (a - b)) / Math.max(1, need - 1);
}

function playOut(s0: Sim, me: number, first: Action, rng: () => number, mySeals: number, oppSeals: number, need: number): number {
  const s = copy(s0);
  step(s, first);
  let plies = 0;
  while (!s.over && plies++ < MAX_ROLLOUT_PLIES) step(s, scoreInput(input(s, s.turn), "hard", rng)[0].action);
  const [w, margin] = result(s, me);
  return matchValue(mySeals + (w > 0 ? 1 : 0), oppSeals + (w < 0 ? 1 : 0), need) + 0.03 * Math.tanh(margin / 25);
}

export function chooseInhuman(view: PlayerView, rng: () => number, budgetMs: number): Action {
  const me = view.viewer;
  if (me === null || !view.seats[me]?.hand) throw new Error("bot needs a seated view");
  const ranked = scoreActions(view, "hard", rng);
  if (ranked.length === 0) throw new Error("bot has no legal action");
  if (ranked.length === 1) return ranked[0].action;
  const cand = ranked.slice(0, SHORTLIST).map((r) => r.action);
  const total = new Array<number>(cand.length).fill(0);
  const mySeals = view.seats[me].seals;
  const oppSeals = view.seats[1 - me].seals;
  const start = now();
  let worlds = 0;
  const maxWorlds = Math.max(2, Math.min(MAX_WORLDS, Math.floor(budgetMs)));
  while (worlds < maxWorlds && (worlds < 2 || now() - start < budgetMs)) {
    const w = world(view, rng);
    const seed = Math.floor(rng() * 4294967296);
    for (let i = 0; i < cand.length; i++) {
      let a = seed; // identical rollout randomness for every candidate in this world
      const local = () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      total[i] += playOut(w, me, cand[i], local, mySeals, oppSeals, view.sealsToWin);
    }
    worlds++;
  }
  let best = 0;
  for (let i = 1; i < cand.length; i++) if (total[i] > total[best]) best = i;
  return cand[best];
}

void HAND_LIMIT;
void minSell;
