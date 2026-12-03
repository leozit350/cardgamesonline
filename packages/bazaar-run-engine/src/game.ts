import type { Action, ApplyResult, BonusTier, BonusToken, CardType, GameConfig, GameEvent, GameState, Good, PlayerState, RoundEndReason, RoundSummary } from "./types";
import { clone } from "./clone";
import {
  BONUS_TIERS, BONUS_VALUES, CAMEL_COUNT, CAMEL_TOKEN, EMPTY_STACKS_TO_END, GOODS, GOOD_COUNTS, HAND_LIMIT, MARKET_SIZE, MAX_ROUND_TURNS,
  MIN_EXCHANGE, SEALS_TO_WIN, START_MARKET_CAMELS, TOKEN_VALUES, dealSizeFor, isPlayerCount,
} from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, bonusTierFor, isGood, minSell, sortHand, sum } from "./rules";

function emptyTokens(): Record<Good, number[]> {
  return { gems: [], gold: [], silver: [], silk: [], spice: [], leather: [] };
}

function freshPlayer(prev: PlayerState | null): PlayerState {
  return {
    hand: [],
    camels: 0,
    goodsTokens: emptyTokens(),
    bonusTokens: [],
    seals: prev ? prev.seals : 0,
    roundScores: prev ? prev.roundScores.slice() : [],
  };
}

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const tokenStacks = {} as Record<Good, number[]>;
  for (const g of GOODS) tokenStacks[g] = TOKEN_VALUES[g].slice();
  const bonusStacks = {} as Record<BonusTier, number[]>;
  for (const t of BONUS_TIERS) bonusStacks[t] = shuffle(BONUS_VALUES[t].slice(), rng.next);
  const all: CardType[] = [];
  for (const g of GOODS) for (let i = 0; i < GOOD_COUNTS[g]; i++) all.push(g);
  for (let i = 0; i < CAMEL_COUNT - START_MARKET_CAMELS; i++) all.push("camel");
  const deck = shuffle(all, rng.next);
  const players: PlayerState[] = [];
  for (let s = 0; s < n; s++) {
    const p = freshPlayer(prev ? prev.players[s] : null);
    const dealt = deck.splice(deck.length - dealSizeFor(n), dealSizeFor(n));
    for (const c of dealt) {
      if (c === "camel") p.camels++;
      else p.hand.push(c);
    }
    p.hand = sortHand(p.hand);
    players.push(p);
  }
  const market: CardType[] = [];
  for (let i = 0; i < START_MARKET_CAMELS; i++) market.push("camel");
  while (market.length < MARKET_SIZE) market.push(deck.pop() as CardType);
  const shuffledMarket = shuffle(market, rng.next);
  let startSeat: number;
  if (!prev) startSeat = Math.floor(rng.next() * n);
  else if (prev.roundWinner === null) startSeat = (prev.startSeat + 1) % n;
  else startSeat = (prev.roundWinner + 1) % n; // the loser starts
  const state: GameState = {
    config: { ...config },
    round,
    phase: "play",
    startSeat,
    turn: startSeat,
    deck,
    market: shuffledMarket,
    discard: [],
    tokenStacks,
    bonusStacks,
    players,
    turnsThisRound: 0,
    rngState: rng.state,
    roundWinner: null,
    lastRound: prev ? prev.lastRound : null,
    version: prev ? prev.version + 1 : 0,
  };
  return {
    state,
    events: [{ type: "roundStart", round, startSeat, market: shuffledMarket.slice(), deckSize: deck.length, handSizes: players.map((p) => p.hand.length), camels: players.map((p) => p.camels) }],
  };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

export function sealsToWin(state: GameState): number {
  return state.config.sealsToWin ?? SEALS_TO_WIN;
}

export function goodsScore(p: PlayerState): number {
  let t = 0;
  for (const g of GOODS) t += sum(p.goodsTokens[g]);
  return t;
}

export function emptyStackCount(stacks: Record<Good, readonly number[]>): number {
  let n = 0;
  for (const g of GOODS) if (stacks[g].length === 0) n++;
  return n;
}

// ---- action enumeration (shared with bots, which only see a PlayerView) ----

/** Hand indices grouped by good (the hand is sorted, so each group is contiguous). */
function groupHand(hand: readonly Good[]): Map<Good, number[]> {
  const m = new Map<Good, number[]>();
  for (let i = 0; i < hand.length; i++) {
    const l = m.get(hand[i]);
    if (l) l.push(i);
    else m.set(hand[i], [i]);
  }
  return m;
}

/**
 * Every legal action given the public/own data. Exchanges are enumerated distinct by card TYPE
 * (the first matching market slots / hand indices are used), so the list stays small.
 */
export function enumerateActions(market: readonly CardType[], hand: readonly Good[], camels: number): Action[] {
  const out: Action[] = [];
  const seen = new Set<Good>();
  if (hand.length < HAND_LIMIT) {
    for (let i = 0; i < market.length; i++) {
      const c = market[i];
      if (c !== "camel" && !seen.has(c)) {
        seen.add(c);
        out.push({ type: "takeGood", index: i });
      }
    }
  }
  if (market.includes("camel")) out.push({ type: "takeCamels" });
  const groups = groupHand(hand);
  for (const [good, idx] of groups) {
    for (let c = minSell(good); c <= idx.length; c++) out.push({ type: "sell", good, count: c });
  }
  // exchanges
  const mGroups = new Map<Good, number[]>();
  for (let i = 0; i < market.length; i++) {
    const c = market[i];
    if (c === "camel") continue;
    const l = mGroups.get(c);
    if (l) l.push(i);
    else mGroups.set(c, [i]);
  }
  const mTypes = [...mGroups.keys()];
  const takeCounts = new Array<number>(mTypes.length).fill(0);
  const walkTake = (ti: number, total: number): void => {
    if (ti === mTypes.length) {
      if (total >= MIN_EXCHANGE) emitGives(total);
      return;
    }
    const avail = (mGroups.get(mTypes[ti]) as number[]).length;
    for (let c = 0; c <= avail; c++) {
      takeCounts[ti] = c;
      walkTake(ti + 1, total + c);
    }
    takeCounts[ti] = 0;
  };
  const emitGives = (k: number): void => {
    const take: number[] = [];
    const taken = new Set<Good>();
    mTypes.forEach((g, ti) => {
      if (takeCounts[ti] > 0) taken.add(g);
      for (let j = 0; j < takeCounts[ti]; j++) take.push((mGroups.get(g) as number[])[j]);
    });
    take.sort((a, b) => a - b);
    const gTypes = [...groups.keys()].filter((g) => !taken.has(g));
    const giveCounts = new Array<number>(gTypes.length).fill(0);
    const walkGive = (gi: number, left: number): void => {
      if (gi === gTypes.length) {
        const camelGive = left;
        if (camelGive > camels) return;
        const handGive: number[] = [];
        gTypes.forEach((g, i) => {
          for (let j = 0; j < giveCounts[i]; j++) handGive.push((groups.get(g) as number[])[j]);
        });
        if (hand.length - handGive.length + k > HAND_LIMIT) return;
        handGive.sort((a, b) => a - b);
        out.push({ type: "exchange", take: take.slice(), giveHand: handGive, giveCamels: camelGive });
        return;
      }
      const avail = (groups.get(gTypes[gi]) as number[]).length;
      for (let c = 0; c <= Math.min(avail, left); c++) {
        giveCounts[gi] = c;
        walkGive(gi + 1, left - c);
      }
      giveCounts[gi] = 0;
    };
    walkGive(0, k);
  };
  if (mTypes.length > 0) walkTake(0, 0);
  return out;
}

// ---- state transitions ----

/** Draw replacement cards into `slots` (ascending). Returns false when the deck ran out (the unfilled slots are removed). */
function refill(s: GameState, slots: number[], events: GameEvent[]): boolean {
  const filled: number[] = [];
  const cards: CardType[] = [];
  for (const slot of slots) {
    if (s.deck.length === 0) break;
    const c = s.deck.pop() as CardType;
    s.market[slot] = c;
    filled.push(slot);
    cards.push(c);
  }
  if (filled.length > 0) events.push({ type: "refill", slots: filled, cards });
  if (filled.length === slots.length) return true;
  for (const slot of slots.slice(filled.length).sort((a, b) => b - a)) s.market.splice(slot, 1);
  return false;
}

function endRound(s: GameState, reason: RoundEndReason, events: GameEvent[]): void {
  const camelTokenTo = s.players[0].camels === s.players[1].camels ? null : s.players[0].camels > s.players[1].camels ? 0 : 1;
  const breakdown = s.players.map((p, i) => ({
    goods: goodsScore(p),
    bonus: sum(p.bonusTokens.map((b) => b.value)),
    camel: i === camelTokenTo ? CAMEL_TOKEN : 0,
  }));
  const scores = breakdown.map((b) => b.goods + b.bonus + b.camel);
  let winner: number | null = null;
  if (scores[0] !== scores[1]) winner = scores[0] > scores[1] ? 0 : 1;
  else if (s.players[0].bonusTokens.length !== s.players[1].bonusTokens.length) winner = s.players[0].bonusTokens.length > s.players[1].bonusTokens.length ? 0 : 1;
  else {
    const g0 = s.players[0].goodsTokens, g1 = s.players[1].goodsTokens;
    const c0 = GOODS.reduce((a, g) => a + g0[g].length, 0), c1 = GOODS.reduce((a, g) => a + g1[g].length, 0);
    if (c0 !== c1) winner = c0 > c1 ? 0 : 1;
  }
  s.players.forEach((p, i) => {
    p.roundScores.push(scores[i]);
    if (i === winner) p.seals++;
  });
  s.roundWinner = winner;
  const summary: RoundSummary = {
    round: s.round,
    winner,
    reason,
    scores,
    breakdown,
    bonusTokens: s.players.map((p) => p.bonusTokens.map((b) => ({ ...b }))),
    camelTokenTo,
    seals: s.players.map((p) => p.seals),
  };
  s.lastRound = summary;
  events.push({ type: "roundEnd", ...summary });
  const w = s.players.findIndex((p) => p.seals >= sealsToWin(s));
  if (w >= 0) {
    s.phase = "gameOver";
    events.push({ type: "gameOver", seals: summary.seals.slice(), winner: w });
  } else s.phase = "roundEnd";
}

function validIndexList(list: unknown, max: number): list is number[] {
  return Array.isArray(list) && list.every((v) => Number.isInteger(v) && v >= 0 && v < max) && new Set(list).size === list.length;
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  const s: GameState = clone(state);
  const events: GameEvent[] = [];
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= s.config.numPlayers) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "bad action");
  if (s.phase !== "play") throw new RuleError("bad_phase", "no actions in this phase");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  const p = s.players[seat];
  let ended: RoundEndReason | null = null;

  switch (action.type) {
    case "takeGood": {
      const i = action.index;
      if (!Number.isInteger(i) || i < 0 || i >= s.market.length) throw new RuleError("bad_index", "bad market slot");
      const good = s.market[i];
      if (good === "camel") throw new RuleError("is_camel", "use take camels to take camels");
      if (p.hand.length >= HAND_LIMIT) throw new RuleError("hand_full", "your hand is full");
      p.hand = sortHand([...p.hand, good]);
      events.push({ type: "takeGood", seat, index: i, good });
      if (!refill(s, [i], events)) ended = "deck";
      break;
    }
    case "takeCamels": {
      const indices: number[] = [];
      s.market.forEach((c, i) => {
        if (c === "camel") indices.push(i);
      });
      if (indices.length === 0) throw new RuleError("no_camels", "there are no camels in the market");
      p.camels += indices.length;
      events.push({ type: "takeCamels", seat, indices, count: indices.length });
      if (!refill(s, indices, events)) ended = "deck";
      break;
    }
    case "exchange": {
      if (!validIndexList(action.take, s.market.length) || !validIndexList(action.giveHand, p.hand.length)) throw new RuleError("bad_index", "bad exchange indices");
      const giveCamels = action.giveCamels;
      if (!Number.isInteger(giveCamels) || giveCamels < 0) throw new RuleError("bad_camels", "bad camel count");
      const k = action.take.length;
      if (k < MIN_EXCHANGE) throw new RuleError("exchange_small", `exchange at least ${MIN_EXCHANGE} cards`);
      if (action.giveHand.length + giveCamels !== k) throw new RuleError("exchange_unbalanced", "give back as many cards as you take");
      if (giveCamels > p.camels) throw new RuleError("not_enough_camels", "not enough camels in your herd");
      const take = action.take.slice().sort((a, b) => a - b);
      const giveHand = action.giveHand.slice().sort((a, b) => a - b);
      const taken: Good[] = [];
      for (const i of take) {
        const c = s.market[i];
        if (c === "camel") throw new RuleError("take_camel", "you cannot take camels in an exchange");
        taken.push(c);
      }
      const gave = giveHand.map((i) => p.hand[i]);
      if (gave.some((g) => taken.includes(g))) throw new RuleError("same_type", "you cannot give back a type you are taking");
      if (p.hand.length - giveHand.length + k > HAND_LIMIT) throw new RuleError("hand_full", "your hand would exceed the limit");
      const put: CardType[] = [...gave];
      for (let i = 0; i < giveCamels; i++) put.push("camel");
      take.forEach((slot, i) => (s.market[slot] = put[i]));
      const rest = p.hand.filter((_, i) => !giveHand.includes(i));
      p.hand = sortHand([...rest, ...taken]);
      p.camels -= giveCamels;
      events.push({ type: "exchange", seat, take, taken, giveHand, gave, giveCamels, put });
      break;
    }
    case "sell": {
      const good = action.good;
      const count = action.count;
      if (!isGood(good)) throw new RuleError("bad_good", "unknown good");
      if (!Number.isInteger(count) || count < 1) throw new RuleError("bad_count", "bad count");
      if (count < minSell(good)) throw new RuleError("too_few", `sell at least ${minSell(good)} ${good}`);
      const handIndices: number[] = [];
      p.hand.forEach((g, i) => {
        if (g === good && handIndices.length < count) handIndices.push(i);
      });
      if (handIndices.length < count) throw new RuleError("not_enough", "you do not hold that many");
      p.hand = p.hand.filter((_, i) => !handIndices.includes(i));
      for (let i = 0; i < count; i++) s.discard.push(good);
      const tokens = s.tokenStacks[good].splice(0, count);
      p.goodsTokens[good].push(...tokens);
      const tier = bonusTierFor(count);
      let bonusTier: BonusTier | null = null;
      if (tier !== null && s.bonusStacks[tier].length > 0) {
        const value = s.bonusStacks[tier].pop() as number;
        const token: BonusToken = { tier, value };
        p.bonusTokens.push(token);
        bonusTier = tier;
      }
      events.push({ type: "sell", seat, good, count, handIndices, tokens, bonusTier });
      if (emptyStackCount(s.tokenStacks) >= EMPTY_STACKS_TO_END) ended = "stacks";
      break;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }

  s.turnsThisRound += 1;
  if (!ended && s.turnsThisRound >= MAX_ROUND_TURNS) ended = "turnLimit";
  if (ended) endRound(s, ended, events);
  else s.turn = (seat + 1) % s.config.numPlayers;
  s.version = state.version + 1;
  return { state: s, events };
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    apply(state, seat, action);
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
}

/** Every legal action for `seat` right now (empty when it is not their turn). Exchanges are distinct by card type. */
export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase !== "play" || state.turn !== seat) return [];
  const p = state.players[seat];
  return enumerateActions(state.market, p.hand, p.camels);
}

