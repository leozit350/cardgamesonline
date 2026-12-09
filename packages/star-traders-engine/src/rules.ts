// Pure helpers on a Ship (shared by the state, the view and the bots).
import {
  BUILD_COSTS, HANGAR_SLOTS, ITEMS, LAB_CAP, MISSIONS, MODULES, MODULE_FX, PART_SLOTS, RESOURCES, SHIPS_PER_TYPE, SPECIAL_MIN, STATION_FRIENDSHIP,
  cardDef, missionDef,
  type BuildKind, type CardDef, type Cost, type Item, type ModuleId, type Resource,
} from "./data";
import type { Deal, Ship } from "./types";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const isResource = (v: unknown): v is Resource => typeof v === "string" && (RESOURCES as readonly string[]).includes(v);
export const isItem = (v: unknown): v is Item => typeof v === "string" && (ITEMS as readonly string[]).includes(v);
export const isModule = (v: unknown): v is ModuleId => typeof v === "string" && (MODULES as readonly string[]).includes(v);

export const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);

/** Cargo bay capacity for each resource. */
export function capOf(s: Ship): number {
  return MODULE_FX.storageCap[s.modules.storage] ?? 2;
}
export function capFor(s: Ship, item: Item): number {
  return item === "tech" ? LAB_CAP : capOf(s);
}
export function have(s: Ship, item: Item): number {
  return item === "tech" ? s.tech : s.res[item];
}
export function addItem(s: Ship, item: Item, n: number): number {
  const before = have(s, item);
  const after = Math.max(0, Math.min(capFor(s, item), before + n));
  if (item === "tech") s.tech = after;
  else s.res[item] = after;
  return after - before;
}
export const room = (s: Ship, item: Item): number => Math.max(0, capFor(s, item) - have(s, item));

export function speedBase(s: Ship): number {
  return sum(s.boosters);
}
export function cannonBase(s: Ship): number {
  return sum(s.cannons);
}
export function maxActions(s: Ship): number {
  return MODULE_FX.actions[s.modules.command] ?? 2;
}

export function friendshipOf(s: Ship): number {
  let f = s.stations.length * STATION_FRIENDSHIP;
  for (const m of s.missions) f += missionDef(m).reward.friendship ?? 0;
  return f;
}
export function fameOf(s: Ship): number {
  let f = 0;
  for (const p of s.pirates) {
    const c = cardDef(p);
    if (c.kind === "pirate") f += c.fame;
  }
  for (const m of s.missions) f += missionDef(m).reward.fame ?? 0;
  return f;
}

/** Holder of a special card: strictly the most icons, and at least SPECIAL_MIN. */
export function holderOf(counts: readonly number[]): number | null {
  if (counts.length !== 2) return null;
  const [a, b] = counts;
  if (a === b) return null;
  const w = a > b ? 0 : 1;
  return counts[w] >= SPECIAL_MIN ? w : null;
}

export function baseVp(s: Ship): number {
  let v = 0;
  for (const c of s.colonies) {
    const d = cardDef(c);
    if (d.kind === "colony") v += d.vp;
  }
  for (const m of MODULES) if (s.modules[m] >= 2) v += 1;
  for (const m of s.missions) v += missionDef(m).reward.vp ?? 0;
  return v;
}

/** Victory points of every seat, special cards included. */
export function vpAll(ships: readonly Ship[]): { vp: number[]; friend: number | null; hero: number | null } {
  const friend = holderOf(ships.map(friendshipOf));
  const hero = holderOf(ships.map(fameOf));
  const vp = ships.map((s, i) => baseVp(s) + (friend === i ? 1 : 0) + (hero === i ? 1 : 0));
  return { vp, friend, hero };
}

// ---------------------------------------------------------------- costs

export function canPay(s: Ship, cost: Cost): boolean {
  for (const [k, n] of Object.entries(cost) as [Item | "credits", number][]) {
    if (!n) continue;
    if (k === "credits") { if (s.credits < n) return false; }
    else if (have(s, k) < n) return false;
  }
  return true;
}
export function pay(s: Ship, cost: Cost): void {
  for (const [k, n] of Object.entries(cost) as [Item | "credits", number][]) {
    if (!n) continue;
    if (k === "credits") s.credits -= n;
    else if (k === "tech") s.tech -= n;
    else s.res[k] -= n;
  }
}
/** Items still missing to pay a cost (credits included as "credits"). */
export function shortfall(s: Ship, cost: Cost): Partial<Record<Item | "credits", number>> {
  const out: Partial<Record<Item | "credits", number>> = {};
  for (const [k, n] of Object.entries(cost) as [Item | "credits", number][]) {
    if (!n) continue;
    const h = k === "credits" ? s.credits : have(s, k);
    if (h < n) out[k] = n - h;
  }
  return out;
}

// ---------------------------------------------------------------- building

/** Why `what` cannot be built now, or null when it can. `l2` = owner of each level 2 module. */
export function buildError(s: Ship, what: BuildKind, module: ModuleId | undefined, l2: Record<ModuleId, number | null>, seat: number): string | null {
  const cost = BUILD_COSTS[what];
  if (!cost) return "unknown build";
  switch (what) {
    case "colonyShip":
    case "tradeShip": {
      if (s.hangar.colony + s.hangar.trade >= HANGAR_SLOTS) return "your hangar is full";
      const k = what === "colonyShip" ? "colony" : "trade";
      if (s.hangar[k] >= SHIPS_PER_TYPE) return "you have no more ships of that type";
      break;
    }
    case "booster":
      if (s.boosters.length >= PART_SLOTS) return "every booster slot is full";
      break;
    case "cannon":
      if (s.cannons.length >= PART_SLOTS) return "every cannon slot is full";
      break;
    case "boosterUp":
      if (!s.boosters.includes(1)) return "no level 1 booster to upgrade";
      break;
    case "cannonUp":
      if (!s.cannons.includes(1)) return "no level 1 cannon to upgrade";
      break;
    case "module":
      if (!isModule(module)) return "choose a module";
      if (s.modules[module] !== 0) return "that module is already active";
      break;
    case "moduleUp":
      if (!isModule(module)) return "choose a module";
      if (s.modules[module] !== 1) return "upgrade an active level 1 module";
      if (l2[module] !== null && l2[module] !== seat) return "the other player has that level 2 module";
      break;
    default:
      return "unknown build";
  }
  if (!canPay(s, cost)) return "not enough resources";
  return null;
}

/** Apply a build (already validated). */
export function doBuild(s: Ship, what: BuildKind, module: ModuleId | undefined): void {
  pay(s, BUILD_COSTS[what]);
  switch (what) {
    case "colonyShip": s.hangar.colony++; break;
    case "tradeShip": s.hangar.trade++; break;
    case "booster": s.boosters.push(1); break;
    case "cannon": s.cannons.push(1); break;
    case "boosterUp": s.boosters[s.boosters.indexOf(1)] = 2; break;
    case "cannonUp": s.cannons[s.cannons.indexOf(1)] = 2; break;
    case "module": s.modules[module as ModuleId] = 1; break;
    case "moduleUp": s.modules[module as ModuleId] = 2; break;
  }
  s.boosters.sort((a, b) => b - a);
  s.cannons.sort((a, b) => b - a);
}

// ---------------------------------------------------------------- trading

export interface TradeQuote {
  /** Credits change (positive = received). */
  credits: number;
  units: number;
}

/** Unit prices at a card, after the Trade module. null = not offered. */
export function prices(s: Ship, card: CardDef, item: Item): { buy: number | null; sell: number | null } {
  const lv = s.modules.trade;
  const bonus = MODULE_FX.tradeSellBonus[lv] ?? 0;
  const disc = MODULE_FX.tradeBuyDiscount[lv] ?? 0;
  let buy: number | null = null, sell: number | null = null;
  if (card.kind === "trade") {
    if (card.item !== item) return { buy: null, sell: null };
    buy = card.buy;
    sell = card.sell;
  } else if (card.kind === "outpost") {
    const ok = card.item === "any" ? isResource(item) : card.item === item;
    if (!ok) return { buy: null, sell: null };
    buy = card.mode === "sell" ? null : card.price;
    sell = card.mode === "buy" ? null : card.price;
  } else return { buy: null, sell: null };
  return { buy: buy === null ? null : Math.max(1, buy - disc), sell: sell === null ? null : sell + bonus };
}

/** Items you can trade at this card. */
export function tradeItems(card: CardDef): Item[] {
  if (card.kind === "trade") return [card.item];
  if (card.kind === "outpost") return card.item === "any" ? [...RESOURCES] : [card.item];
  return [];
}

/** Units limit of one visit (trade planets: unlimited). */
export function tradeLimit(card: CardDef): number {
  return card.kind === "outpost" ? card.times : Infinity;
}

/**
 * Validate deals at a card and return the quote; throws RuleError. Sales are settled first, so
 * their credits can pay for purchases in the same visit. Does not modify `s`.
 */
export function quoteTrade(s: Ship, card: CardDef, deals: readonly Deal[]): TradeQuote {
  if (card.kind !== "trade" && card.kind !== "outpost") throw new RuleError("no_trade", "you cannot trade here");
  if (!Array.isArray(deals) || deals.length === 0) throw new RuleError("bad_deals", "nothing to trade");
  const net = new Map<Item, number>();
  let units = 0;
  for (const d of deals) {
    if (!d || !isItem(d.item) || !Number.isInteger(d.n) || d.n === 0 || Math.abs(d.n) > 20) throw new RuleError("bad_deals", "bad deal");
    if (card.kind === "trade" && net.size > 0 && !net.has(d.item)) throw new RuleError("bad_deals", "one item only");
    net.set(d.item, (net.get(d.item) ?? 0) + d.n);
    units += Math.abs(d.n);
  }
  if (units > tradeLimit(card)) throw new RuleError("too_many", `only ${tradeLimit(card)} per visit here`);
  if (card.kind === "trade") {
    // A trade planet is a buy OR a sell of its item.
    if (deals.some((d) => Math.sign(d.n) !== Math.sign(deals[0].n))) throw new RuleError("bad_deals", "buy or sell, not both");
  }
  let credits = s.credits;
  const counts = new Map<Item, number>();
  for (const it of net.keys()) counts.set(it, have(s, it));
  // sales first
  for (const d of deals) {
    if (d.n >= 0) continue;
    const p = prices(s, card, d.item).sell;
    if (p === null) throw new RuleError("no_sell", "you cannot sell that here");
    const c = counts.get(d.item) as number;
    if (c < -d.n) throw new RuleError("not_enough", "you do not have that many");
    counts.set(d.item, c + d.n);
    credits += p * -d.n;
  }
  for (const d of deals) {
    if (d.n <= 0) continue;
    const p = prices(s, card, d.item).buy;
    if (p === null) throw new RuleError("no_buy", "you cannot buy that here");
    const c = counts.get(d.item) as number;
    if (c + d.n > capFor(s, d.item)) throw new RuleError("no_room", "not enough room to store that");
    counts.set(d.item, c + d.n);
    credits -= p * d.n;
    if (credits < 0) throw new RuleError("no_credits", "not enough credits");
  }
  return { credits: credits - s.credits, units };
}

export function doTrade(s: Ship, card: CardDef, deals: readonly Deal[]): TradeQuote {
  const q = quoteTrade(s, card, deals);
  for (const d of deals) {
    if (d.item === "tech") s.tech += d.n;
    else s.res[d.item] += d.n;
  }
  s.credits += q.credits;
  return q;
}

// ---------------------------------------------------------------- missions

export function missionPayable(s: Ship, id: number): boolean {
  return canPay(s, missionDef(id).cost);
}

export function applyReward(s: Ship, id: number): void {
  const r = missionDef(id).reward;
  if (r.credits) s.credits += r.credits;
  if (r.items) for (const [k, n] of Object.entries(r.items) as [Item, number][]) addItem(s, k, n);
}

export const ALL_MISSION_IDS: readonly number[] = MISSIONS.map((m) => m.id);
