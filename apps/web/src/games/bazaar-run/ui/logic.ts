import { HAND_LIMIT, MIN_EXCHANGE, bonusTierFor, isPrecious, minSell, type Action, type BonusTier, type Good, type PlayerView } from "@cgo/bazaar-run-engine";
import { META } from "./Art";

/** What the player has picked on the table (market slots, hand indices, camels from the herd). */
export interface Sel { m: number[]; h: number[]; camels: number }
export const EMPTY_SEL: Sel = { m: [], h: [], camels: 0 };

export interface Analysis {
  kind: "none" | "take" | "camels" | "exchange" | "sell";
  /** The action to send, only when it is legal. */
  action: Action | null;
  /** Primary button label (empty when there is nothing to do). */
  label: string;
  /** Why the action is not available (or a gentle hint on what to pick next). */
  hint: string;
  take: number;
  give: number;
  /** Sell preview. */
  tokens?: number[];
  bonus?: BonusTier | null;
}

/** Mirrors the engine's rules for a prospective move, so the UI never sends an illegal action and can say why. */
export function analyze(v: PlayerView, me: number, sel: Sel): Analysis {
  const sv = v.seats[me];
  const hand = sv.hand ?? [];
  const none: Analysis = { kind: "none", action: null, label: "", hint: "", take: 0, give: 0 };
  const mSel = sel.m.filter((i) => i < v.market.length);
  const camelSlots = mSel.filter((i) => v.market[i] === "camel");
  const goodSlots = mSel.filter((i) => v.market[i] !== "camel");
  const nGive = sel.h.length + sel.camels;

  if (camelSlots.length > 0) {
    const n = v.market.filter((c) => c === "camel").length;
    return { ...none, kind: "camels", action: { type: "takeCamels" }, label: `Take all ${n} camel${n === 1 ? "" : "s"}`, take: n };
  }
  if (goodSlots.length === 0 && sel.h.length > 0 && sel.camels === 0) {
    const good = hand[sel.h[0]] as Good;
    const count = sel.h.length;
    const tokens = v.tokenStacks[good].slice(0, count);
    const tier = bonusTierFor(count);
    const bonus = tier !== null && v.bonusRemaining[tier] > 0 ? tier : null;
    const total = tokens.reduce((a, b) => a + b, 0);
    const label = `Sell ${count} ${META[good].name.toLowerCase()}`;
    const base = { ...none, kind: "sell" as const, take: 0, give: count, tokens, bonus, label };
    if (count < minSell(good)) return { ...base, hint: `${META[good].name} sells in sets of ${minSell(good)} or more. Pick another ${META[good].name.toLowerCase()} card.` };
    const toks = tokens.length ? tokens.join(" + ") + (tokens.length > 1 ? ` = ${total}` : "") : "0";
    return { ...base, action: { type: "sell", good, count }, hint: `Sell ${count} ${META[good].name.toLowerCase()} for ${toks} points${bonus ? ` and a +${bonus} bonus token` : ""}${tokens.length < count ? " (the stack is almost empty)" : ""}.` };
  }
  if (goodSlots.length === 1 && nGive === 0) {
    const g = v.market[goodSlots[0]] as Good;
    if (hand.length >= HAND_LIMIT) return { ...none, kind: "take", label: `Take ${META[g].name.toLowerCase()}`, take: 1, hint: `Your hand is full (${HAND_LIMIT}). Sell goods, or pick cards to exchange.` };
    return { ...none, kind: "take", action: { type: "takeGood", index: goodSlots[0] }, label: `Take ${META[g].name.toLowerCase()}`, take: 1, hint: `Take 1 ${META[g].name.toLowerCase()} into your hand, or tap more market goods to exchange.` };
  }
  if (goodSlots.length >= 1 && nGive === 0) {
    return { ...none, kind: "exchange", label: "Exchange", take: goodSlots.length, give: 0, hint: `Exchange: now pick ${goodSlots.length} card${goodSlots.length === 1 ? "" : "s"} from your hand or camels from your herd to give.` };
  }
  if (goodSlots.length >= 1) {
    const take = goodSlots.length, give = nGive;
    const base = { ...none, kind: "exchange" as const, label: "Exchange", take, give };
    const takenGoods = new Set(goodSlots.map((i) => v.market[i] as Good));
    if (take < MIN_EXCHANGE) return { ...base, hint: `An exchange swaps at least ${MIN_EXCHANGE} cards each way. Tap another market good.` };
    if (give < take) return { ...base, hint: `Taking ${take}: give ${take - give} more from your hand or herd.` };
    if (give > take) return { ...base, hint: `Giving ${give} but taking ${take}: take ${give - take} more market good${give - take === 1 ? "" : "s"} or give less.` };
    const gave = sel.h.map((i) => hand[i]);
    const bad = gave.find((g) => takenGoods.has(g));
    if (bad) return { ...base, hint: `You can't give back ${META[bad].name.toLowerCase()} while taking ${META[bad].name.toLowerCase()}.` };
    if (sel.camels > sv.camels) return { ...base, hint: "Not enough camels in your herd." };
    if (hand.length - sel.h.length + take > HAND_LIMIT) return { ...base, hint: `Your hand can hold ${HAND_LIMIT} goods: give more cards from your hand or camels instead.` };
    return { ...base, action: { type: "exchange", take: goodSlots.slice().sort((a, b) => a - b), giveHand: sel.h.slice().sort((a, b) => a - b), giveCamels: sel.camels }, hint: `Swap ${take} market card${take === 1 ? "" : "s"} for ${give} of yours.` };
  }
  return none;
}

/** Why a market card cannot be part of the move right now, for the drop/tap notes. */
export const goodName = (g: string) => (META as Record<string, { name: string }>)[g]?.name.toLowerCase() ?? g;
export { isPrecious };
