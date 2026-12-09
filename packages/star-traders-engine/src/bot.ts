// Star Traders bots. They see only a PlayerView (never the full state) and are cheap: every
// decision is a scan over the legal actions with a hand-written evaluation (well under 1 ms), so
// there is nothing to cut by a time budget. `budgetMs` is accepted for interface parity.
//
// Shared model: the bot keeps a short list of goals (builds and missions) ranked by value. The
// first goals' costs define how much it "needs" of each item; units it needs are worth more than
// spare ones, which it is happy to sell. Trades, sector choice, card actions and pirate replies
// are all scored with that model.
//   easy:   noisy normal with random slips and a random choice of starting modules.
//   normal: the model above, a flat guess of pirate strength.
//   hard:   tracks which pirates can still be in a sector (public information), plans further
//           ahead, saves actions for better cards it knows are coming (Star Charts), and weighs
//           ending a flight early.

import type { Action, Deal, PlayerView, SeatView } from "./types";
import {
  BLUE_DIE, BUILD_COSTS, CARDS, ITEMS, MODULES, MODULE_FX, PIRATE_TOLL, RESOURCES, SPECIAL_MIN, cardDef, missionDef,
  type BuildKind, type CardDef, type Cost, type Item, type ModuleId,
} from "./data";
import { buildError, canPay, have, missionPayable, quoteTrade, room } from "./rules";
import { legalFromView, tradeOptions } from "./actions";

export type BotLevel = "easy" | "normal" | "hard";

export interface BotOptions {
  budgetMs?: number;
}

/** Time budget hint for browsers (unused: every level is a direct evaluation). */
export const CLIENT_BOT_BUDGET_MS = { easy: 5, normal: 5, hard: 5 } as const;

const MOD_BASE: Record<ModuleId, number> = { command: 6, storage: 4, science: 4.5, production: 4, dock: 3, navigation: 3 };
const LOSE_ORDER: ModuleId[] = ["navigation", "dock", "production", "science", "storage", "command"];

interface Goal {
  key: string;
  action: Action | null; // build action; null for missions
  mission?: number;
  cost: Cost;
  value: number;
}

interface Ctx {
  v: PlayerView;
  seat: number;
  me: SeatView;
  opp: SeatView;
  level: BotLevel;
  rng: () => number;
  goals: Goal[];
  need: Record<Item, number>;
  creditNeed: number;
  cardCache: Map<number, number>;
}

const costValue = (c: Cost): number => {
  let t = 0;
  for (const [k, n] of Object.entries(c) as [string, number][]) t += (k === "credits" ? 1 : k === "tech" ? 4 : 3) * (n ?? 0);
  return t;
};

function rich(s: SeatView): SeatView {
  return { ...s, credits: 99, tech: 9, res: { ore: 9, fuel: 9, carbon: 9, food: 9, goods: 9 } };
}

function missionValue(c: Ctx, id: number): number {
  const r = missionDef(id).reward;
  let v = (r.vp ?? 0) * 10 + (r.credits ?? 0) * 0.9;
  if (r.items) for (const [k, n] of Object.entries(r.items) as [Item, number][]) v += (k === "tech" ? 3.5 : 3) * n;
  const fr = r.friendship ?? 0, fa = r.fame ?? 0;
  v += fr * iconValue(c.me.friendship, c.opp.friendship) + fa * iconValue(c.me.fame, c.opp.fame);
  return v;
}

/** Value of one more friendship/fame icon given both counts (special card = 1 VP for the most, at least 3). */
function iconValue(mine: number, theirs: number): number {
  const after = mine + 1;
  const holdBefore = mine > theirs && mine >= SPECIAL_MIN;
  const holdAfter = after > theirs && after >= SPECIAL_MIN;
  let v = 2;
  if (holdAfter && !holdBefore) v += 8;
  else if (!holdAfter && after >= theirs - 1) v += 1.5;
  return v;
}

function buildValue(c: Ctx, what: BuildKind, m?: ModuleId): number {
  const s = c.me;
  switch (what) {
    case "colonyShip": return s.hangar.colony === 0 ? 9 : 3.5;
    case "tradeShip": return s.hangar.trade === 0 ? (s.stations.length < 3 ? 5.5 : 3) : 1.5;
    case "booster": return s.boosters.length < 3 ? 4.5 : 0;
    case "boosterUp": return 2.5;
    case "cannon": { const b = s.cannons.reduce((a, x) => a + x, 0); return b < 4 ? 3.5 : 1; }
    case "cannonUp": return 2;
    case "module": return MOD_BASE[m as ModuleId] + (c.v.l2[m as ModuleId] === null ? 1.5 : 0);
    case "moduleUp": return 10 + MOD_BASE[m as ModuleId] * 0.3;
  }
}

function makeGoals(c: Ctx): Goal[] {
  const s = c.me;
  const r = rich(s);
  const goals: Goal[] = [];
  for (const what of Object.keys(BUILD_COSTS) as BuildKind[]) {
    const mods: (ModuleId | undefined)[] = what === "module" || what === "moduleUp" ? [...MODULES] : [undefined];
    for (const m of mods) {
      if (buildError(r, what, m, c.v.l2, c.seat)) continue;
      const value = buildValue(c, what, m);
      if (value <= 0) continue;
      goals.push({ key: what + (m ?? ""), action: m ? { type: "build", what, module: m } : { type: "build", what }, cost: BUILD_COSTS[what], value });
    }
  }
  for (const id of c.v.missions) {
    const md = missionDef(id);
    goals.push({ key: "m" + id, action: null, mission: id, cost: md.cost, value: missionValue(c, id) });
  }
  // Rank by value per cost, nudged towards what is nearly affordable.
  const score = (g: Goal) => {
    let missing = 0;
    for (const [k, n] of Object.entries(g.cost) as [string, number][]) {
      const h = k === "credits" ? s.credits : have(s, k as Item);
      if (h < n) missing += (n - h) * (k === "credits" ? 0.3 : 1);
    }
    return g.value / (1.5 + costValue(g.cost) * 0.25 + missing * 0.6);
  };
  goals.sort((a, b) => score(b) - score(a));
  return goals;
}

function needFrom(goals: Goal[], s: SeatView, k: number): { need: Record<Item, number>; credits: number } {
  const need = { ore: 0, fuel: 0, carbon: 0, food: 0, goods: 0, tech: 0 } as Record<Item, number>;
  let credits = 0;
  for (const g of goals.slice(0, k)) {
    for (const [it, n] of Object.entries(g.cost) as [string, number][]) {
      if (it === "credits") credits += n;
      else need[it as Item] += n;
    }
  }
  for (const it of ITEMS) need[it] = Math.min(need[it], it === "tech" ? 4 : s.cap);
  return { need, credits };
}

function creditWorth(c: Ctx, credits: number): number {
  if (credits < c.creditNeed) return 1.35;
  if (credits < 4) return 1.5;
  if (credits < 10) return 1.15;
  if (credits < 18) return 0.9;
  return 0.7;
}

function holdValue(c: Ctx, it: Item, n: number): number {
  let v = 0;
  const need = c.need[it];
  for (let j = 1; j <= n; j++) v += j <= need ? (j === 1 ? 5 : 4.2) : it === "tech" ? 2.6 : j - need === 1 && it !== "goods" ? 2.2 : 1.1;
  return v;
}

function tradeUtility(c: Ctx, card: CardDef, deals: Deal[]): number {
  const q = quoteTrade(c.me, card, deals);
  let u = q.credits * creditWorth(c, c.me.credits + Math.min(0, q.credits));
  for (const d of deals) {
    const h = have(c.me, d.item);
    u += holdValue(c, d.item, h + d.n) - holdValue(c, d.item, h);
  }
  return u;
}

function bestTrade(c: Ctx, card: CardDef): { deals: Deal[]; u: number } | null {
  let best: { deals: Deal[]; u: number } | null = null;
  for (const deals of tradeOptions(c.me, card)) {
    const u = tradeUtility(c, card, deals) + (c.level === "easy" ? (c.rng() - 0.5) * 3 : 0);
    if (!best || u > best.u) best = { deals, u };
  }
  return best;
}

/** Item the bot most wants one more of (production / reward choice). */
function wanted(c: Ctx, options: Item[]): Item {
  let best = options[0], bv = -Infinity;
  for (const it of options) {
    if (room(c.me, it) <= 0) continue;
    const h = have(c.me, it);
    const v = holdValue(c, it, h + 1) - holdValue(c, it, h) - h * 0.05 + c.rng() * 0.01;
    if (v > bv) { bv = v; best = it; }
  }
  return best;
}

// ---------------------------------------------------------------- pirates

function pWin(myBase: number, pirateCannons: number): number {
  let w = 0;
  for (const a of BLUE_DIE) for (const b of BLUE_DIE) if (myBase + a >= pirateCannons + b) w++;
  return w / (BLUE_DIE.length * BLUE_DIE.length);
}

/** Pirates that may be the hidden one (hard: public information; normal: every pirate not yet beaten). */
function pirateCandidates(c: Ctx): number[] {
  const beaten = new Set([...c.v.seats[0].pirates, ...c.v.seats[1].pirates]);
  const all = CARDS.filter((x) => x.kind === "pirate" && !beaten.has(x.id));
  if (c.level !== "hard") return all.filter((x) => x.stack === "start").map((x) => x.id);
  const f = c.v.flight!;
  if (f.pirate !== null) return [f.pirate];
  const inPath = new Set(f.path.map((e) => e.card));
  const knownElsewhere = new Set<number>();
  c.v.sectors.forEach((sec, i) => { if (i !== f.sector) sec.known.forEach((id) => knownElsewhere.add(id)); });
  const known = new Set(c.v.sectors[f.sector].known);
  const out = all.filter((x) => !inPath.has(x.id) && !knownElsewhere.has(x.id) && (known.has(x.id) || x.stack === "start")).map((x) => x.id);
  return out.length ? out : all.map((x) => x.id);
}

function fightOdds(c: Ctx): { p: number; fame: number } {
  const cands = pirateCandidates(c);
  const base = c.me.cannons.reduce((a, x) => a + x, 0);
  let p = 0, fame = 0;
  for (const id of cands) {
    const pc = cardDef(id);
    if (pc.kind !== "pirate") continue;
    p += pWin(base, pc.cannons);
    fame += pc.fame;
  }
  return { p: p / Math.max(1, cands.length), fame: fame / Math.max(1, cands.length) };
}

// ---------------------------------------------------------------- sectors

function cardValue(c: Ctx, id: number): number {
  const hit = c.cardCache.get(id);
  if (hit !== undefined) return hit;
  const v = cardValueRaw(c, id);
  c.cardCache.set(id, v);
  return v;
}

function cardValueRaw(c: Ctx, id: number): number {
  const d = cardDef(id);
  const s = c.me;
  switch (d.kind) {
    case "colony": return s.hangar.colony > 0 ? 8 : 0.8;
    case "target": {
      let best = 0.3;
      for (const m of c.v.missions) {
        if (missionDef(m).planet !== d.planet) continue;
        best = Math.max(best, missionPayable(s, m) ? missionValue(c, m) * 0.8 : 1.2);
      }
      return best;
    }
    case "trade":
    case "outpost": {
      let v = 1.2;
      if (d.station && s.hangar.trade > 0) v += 3;
      const b = bestTrade({ ...c, level: "normal" }, d);
      if (b && b.u > 0) v += Math.min(3, b.u * 0.5);
      return v;
    }
    case "embassy": return s.hangar.trade > 0 ? 1 + 2 * iconValue(s.friendship + 1, c.opp.friendship) : 0.3;
    case "asteroid": return 0;
    case "pirate": {
      const base = s.cannons.reduce((a, x) => a + x, 0);
      const p = pWin(base, d.cannons);
      return p * 4 - (1 - p) * 6 - (s.credits >= PIRATE_TOLL ? 0 : 2);
    }
  }
}

function chooseSector(c: Ctx): number {
  const v = c.v;
  const speed = (c.me.boosters.reduce((a, x) => a + x, 0)) + (v.die ?? 2);
  let best = -1, bs = -Infinity;
  v.sectors.forEach((sec, i) => {
    if (sec.size === 0) return;
    let known = 0;
    for (const id of sec.known) known += cardValue(c, id);
    const unknown = Math.max(0, sec.size - sec.known.length);
    const avgUnknown = 1.6;
    const mean = (known + unknown * avgUnknown) / sec.size;
    let score = mean * Math.min(speed, sec.size);
    if (c.level === "hard") {
      // Value the single best known card more (we can act on it even late in the flight).
      let top = 0;
      for (const id of sec.known) top = Math.max(top, cardValue(c, id));
      score += top * 0.35;
    }
    score += (c.rng() - 0.5) * (c.level === "easy" ? 6 : c.level === "normal" ? 1.2 : 0.4);
    if (score > bs) { bs = score; best = i; }
  });
  return best;
}

// ---------------------------------------------------------------- decisions

function cardStep(c: Ctx, legal: Action[]): Action {
  const f = c.v.flight!;
  const e = f.path[f.path.length - 1];
  const leftCards = Math.max(0, Math.min(f.speed - f.revealed, f.left));
  const leftActions = f.maxActions - f.actions;
  let best: Action | null = null, bu = -Infinity;
  const consider = (a: Action, u: number) => { if (u > bu) { bu = u; best = a; } };
  for (const a of legal) {
    if (a.type === "colonize") consider(a, 12);
    else if (a.type === "station") {
      const card = cardDef(e.card as number);
      let u = 3.5 + iconValue(c.me.friendship, c.opp.friendship) * 0.8;
      const bt = bestTrade(c, card);
      if (bt && bt.u > 0) u += Math.min(2, bt.u * 0.3);
      if (c.me.stations.length >= 4) u -= 2;
      consider(a, u);
    } else if (a.type === "mission") {
      const g = missionValue(c, a.mission) - costValue(missionDef(a.mission).cost) * 0.45;
      consider(a, g + 2);
    }
  }
  if (e && e.card !== null && !e.acted) {
    const card = cardDef(e.card);
    if (card.kind === "trade" || card.kind === "outpost") {
      const bt = bestTrade(c, card);
      if (bt) consider({ type: "trade", deals: bt.deals }, bt.u);
    }
  }
  // Is it worth spending an action here, or should we keep it for later cards?
  let thr = leftCards > leftActions ? 1.6 : 0.4;
  if (c.level === "hard") {
    // Peeked cards: keep the action for a clearly better upcoming card when actions are scarce.
    let peekBest = 0;
    for (const id of f.peek) peekBest = Math.max(peekBest, cardValue(c, id));
    if (leftActions === 1 && peekBest > bu + 1) thr = Math.max(thr, peekBest);
  }
  if (c.level === "easy") thr += (c.rng() - 0.5) * 2;
  if (best && bu >= thr) return best;
  // Go on or stop?
  if (leftCards <= 0) return { type: "endFlight" };
  if (c.level === "hard") {
    const odds = fightOdds(c);
    const pirateShare = 0.17;
    const risk = c.me.credits >= PIRATE_TOLL ? Math.min(3, (1 - odds.p) * 8) : (1 - odds.p) * 8;
    const gain = 1.6 * Math.min(leftActions, 1);
    if (gain - pirateShare * risk < -0.2) return { type: "endFlight" };
  }
  return { type: "next" };
}

function missingUnits(s: SeatView, cost: Cost): number {
  let missing = 0;
  for (const [k, n] of Object.entries(cost) as [Item | "credits", number][]) {
    const h = k === "credits" ? s.credits : have(s, k);
    if (h < n) missing += k === "credits" ? Math.ceil((n - h) / 3) : n - h;
  }
  return missing;
}

/** Could `top` still be paid after paying `g`? */
function stillAffordable(s: SeatView, g: Cost, top: Cost): boolean {
  const left = { ...s, res: { ...s.res } } as SeatView;
  for (const [k, n] of Object.entries(g) as [Item | "credits", number][]) {
    if (k === "credits") left.credits -= n;
    else if (k === "tech") left.tech -= n;
    else left.res[k] -= n;
  }
  return missingUnits(left, top) <= missingUnits(s, top);
}

function tradeStep(c: Ctx, legal: Action[]): Action {
  const s = c.me;
  // 1. Build the most valuable affordable goal, unless it spends what the top-ranked goal (nearly affordable) needs.
  const top = c.goals[0];
  const protect = top && missingUnits(s, top.cost) <= 1 ? top : null;
  const sorted = c.goals.slice().sort((a, b) => b.value - a.value);
  const minValue = c.level === "easy" ? 1.5 : 2;
  for (const g of sorted) {
    if (g.value < minValue) break;
    if (!g.action || !canPay(s, g.cost)) continue;
    const ga = g.action as { what: string; module?: string };
    if (!legal.some((a) => a.type === "build" && a.what === ga.what && a.module === ga.module)) continue;
    if (protect && protect !== g && g.value < protect.value + 3 && !stillAffordable(s, g.cost, protect.cost)) continue;
    if (c.level === "easy" && c.rng() < 0.15) continue;
    return g.action;
  }
  // 2. Trade at a station.
  let bestT: Action | null = null, bu = c.level === "easy" ? 0.8 : 0.4;
  for (const a of legal) {
    let u: number;
    if (a.type === "stationTrade") u = tradeUtility(c, cardDef(a.card), a.deals);
    else if (a.type === "dock") {
      // Buying from the opponent: what it is worth to us, the credits, and a little for denying them.
      const h = s.res[a.item];
      u = holdValue(c, a.item, h + 1) - holdValue(c, a.item, h) - MODULE_FX.dockPrice * creditWorth(c, s.credits - MODULE_FX.dockPrice) + 0.6;
    } else continue;
    u += c.level === "easy" ? (c.rng() - 0.5) * 2 : 0;
    if (u > bu) { bu = u; bestT = a; }
  }
  if (bestT) return bestT;
  return { type: "endTurn" };
}

function setupChoice(c: Ctx): ModuleId[] {
  if (c.level === "easy") {
    const m = MODULES.slice();
    const a = m.splice(Math.floor(c.rng() * m.length), 1)[0];
    const b = m[Math.floor(c.rng() * m.length)];
    return [a, b];
  }
  if (c.level === "hard") return ["storage", "production"];
  return c.rng() < 0.5 ? ["storage", "science"] : ["command", "science"];
}

function damageChoice(c: Ctx): string {
  const d = c.v.damage!;
  if (d.part !== "module") return d.options.includes("l1") ? "l1" : d.options[0];
  // Lose a level 1 module (keep level 2: it is a victory point), least useful first.
  const l1 = LOSE_ORDER.filter((m) => d.options.includes(m) && c.me.modules[m] === 1);
  if (l1.length) return l1[0];
  return LOSE_ORDER.find((m) => d.options.includes(m)) ?? d.options[0];
}

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, _opts: BotOptions = {}): Action {
  const seat = view.viewer;
  if (seat === null) throw new Error("bot needs a seated view");
  const legal = legalFromView(view);
  if (legal.length === 0) throw new Error("bot has no legal action");
  const me = view.seats[seat];
  const c: Ctx = { v: view, seat, me, opp: view.seats[1 - seat], level, rng, goals: [], need: { ore: 0, fuel: 0, carbon: 0, food: 0, goods: 0, tech: 0 }, creditNeed: 0, cardCache: new Map() };
  c.goals = makeGoals(c);
  const nd = needFrom(c.goals, me, level === "hard" ? 5 : 3);
  c.need = nd.need;
  c.creditNeed = nd.credits;
  // Easy: occasional random (but not self-destructive) slip.
  if (level === "easy" && rng() < 0.12) {
    const pool = legal.filter((a) => a.type !== "endFlight" && a.type !== "endTurn");
    if (pool.length) return pool[Math.floor(rng() * pool.length)];
  }
  switch (view.step) {
    case "setup": return { type: "chooseModules", modules: setupChoice(c) };
    case "produce": {
      const opts = view.produceOptions.map((id) => (cardDef(id) as { resource: Item }).resource);
      const it = wanted(c, opts);
      return { type: "produce", colony: view.produceOptions[opts.indexOf(it)] };
    }
    case "explore": return { type: "explore", sector: chooseSector(c) };
    case "navigate": {
      const cards = view.flight?.peek ?? [];
      const scored = cards.map((id) => ({ id, v: cardValue(c, id) + (level === "easy" ? (rng() - 0.5) * 4 : 0) }));
      const top = scored.filter((x) => x.v > 0.5).sort((a, b) => b.v - a.v).map((x) => x.id);
      const bottom = scored.filter((x) => x.v <= 0.5).map((x) => x.id);
      return { type: "navigate", top, bottom };
    }
    case "pirate": {
      if (me.credits < PIRATE_TOLL) return { type: "fight" };
      const o = fightOdds(c);
      const gain = 4 + o.fame * iconValue(me.fame, c.opp.fame);
      const loss = 6 + 2;
      const evFight = o.p * gain - (1 - o.p) * loss;
      const evPay = -PIRATE_TOLL * creditWorth(c, me.credits - PIRATE_TOLL);
      const noise = level === "easy" ? (rng() - 0.5) * 6 : 0;
      return evFight + noise > evPay ? { type: "fight" } : { type: "pay" };
    }
    case "reward": {
      const opts = RESOURCES.filter((r) => room(me, r) > 0);
      return { type: "reward", item: wanted(c, opts) as (typeof RESOURCES)[number] };
    }
    case "damage": return { type: "damage", target: damageChoice(c) };
    case "card": return cardStep(c, legal);
    case "trade": return tradeStep(c, legal);
    default: return legal[0];
  }
}

/** Exposed for tests: the ranked goals for a view. */
export function botGoals(view: PlayerView): { key: string; value: number; payable: boolean }[] {
  const seat = view.viewer as number;
  const c: Ctx = { v: view, seat, me: view.seats[seat], opp: view.seats[1 - seat], level: "normal", rng: () => 0.5, goals: [], need: { ore: 0, fuel: 0, carbon: 0, food: 0, goods: 0, tech: 0 }, creditNeed: 0, cardCache: new Map() };
  return makeGoals(c).map((g) => ({ key: g.key, value: g.value, payable: canPay(c.me, g.cost) }));
}
