// Legal-action enumeration from a PlayerView (so bots, tests and the UI share one source).
import type { Action, Deal, GameState, PlayerView, Ship } from "./types";
import { BUILD_COSTS, MODULES, MODULE_FX, PIRATE_TOLL, RESOURCES, START_MODULES, cardDef, missionDef, type BuildKind, type CardDef, type ModuleId } from "./data";
import { RuleError, buildError, have, missionPayable, prices, quoteTrade, room, tradeItems, tradeLimit } from "./rules";
import { stationVisits } from "./game";
import { viewFor } from "./view";

const isOk = (s: Ship, card: CardDef, deals: Deal[]): boolean => {
  try {
    quoteTrade(s, card, deals);
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
};

/** Every distinct legal trade at a card (deal lists), largest first within each item. */
export function tradeOptions(s: Ship, card: CardDef): Deal[][] {
  const out: Deal[][] = [];
  if (card.kind === "trade") {
    const it = card.item;
    const pr = prices(s, card, it);
    if (pr.sell !== null) for (let n = have(s, it); n >= 1; n--) out.push([{ item: it, n: -n }]);
    if (pr.buy !== null) {
      const max = Math.min(room(s, it), Math.floor(s.credits / pr.buy));
      for (let n = max; n >= 1; n--) out.push([{ item: it, n }]);
    }
    return out;
  }
  if (card.kind !== "outpost") return out;
  const units: Deal[] = [];
  for (const it of tradeItems(card)) {
    const pr = prices(s, card, it);
    if (pr.sell !== null) units.push({ item: it, n: -1 });
    if (pr.buy !== null) units.push({ item: it, n: 1 });
  }
  const lim = Math.min(tradeLimit(card), 2);
  for (let i = 0; i < units.length; i++) {
    const one = [units[i]];
    if (isOk(s, card, one)) out.push(one);
    if (lim >= 2) {
      for (let j = i; j < units.length; j++) {
        const two = i === j ? [{ item: units[i].item, n: units[i].n * 2 }] : [units[i], units[j]];
        if (i !== j && units[i].item === units[j].item) continue; // buying and selling the same item is pointless
        if (isOk(s, card, two)) out.push(two);
      }
    }
  }
  return out;
}

function buildOptions(v: PlayerView, seat: number): Action[] {
  const s = v.seats[seat];
  const out: Action[] = [];
  for (const what of Object.keys(BUILD_COSTS) as BuildKind[]) {
    if (what === "module" || what === "moduleUp") {
      for (const m of MODULES) if (!buildError(s, what, m, v.l2, seat)) out.push({ type: "build", what, module: m });
    } else if (!buildError(s, what, undefined, v.l2, seat)) out.push({ type: "build", what });
  }
  return out;
}

function perms(a: number[]): number[][] {
  if (a.length <= 1) return [a.slice()];
  const out: number[][] = [];
  a.forEach((x, i) => { for (const p of perms([...a.slice(0, i), ...a.slice(i + 1)])) out.push([x, ...p]); });
  return out;
}

/** Every way to put the looked-at cards on top / at the bottom (each list in order). */
export function arrangements(cards: number[]): [number[], number[]][] {
  const out: [number[], number[]][] = [];
  for (let mask = 0; mask < 1 << cards.length; mask++) {
    const top = cards.filter((_, i) => mask & (1 << i));
    const bottom = cards.filter((_, i) => !(mask & (1 << i)));
    for (const t of perms(top)) for (const b of perms(bottom)) out.push([t, b]);
  }
  return out;
}

/** Freight Bay purchases from the opponent. */
export function dockOptions(v: PlayerView, seat: number): Action[] {
  const s = v.seats[seat];
  const opp = v.seats[1 - seat];
  const uses = MODULE_FX.dockUses[s.modules.dock] ?? 0;
  if (v.docked >= uses || s.credits < MODULE_FX.dockPrice) return [];
  return RESOURCES.filter((r) => opp.res[r] > 0 && room(s, r) > 0).map((item) => ({ type: "dock", item }));
}

/** Module pairs for the setup choice. */
export function modulePairs(): ModuleId[][] {
  const out: ModuleId[][] = [];
  for (let i = 0; i < MODULES.length; i++) for (let j = i + 1; j < MODULES.length; j++) out.push([MODULES[i], MODULES[j]]);
  void START_MODULES;
  return out;
}

/** Legal actions for the viewer of `v` (empty when it is not their turn). */
export function legalFromView(v: PlayerView): Action[] {
  const seat = v.viewer;
  if (seat === null || v.phase === "gameOver" || v.turn !== seat) return [];
  const s = v.seats[seat];
  const out: Action[] = [];
  switch (v.step) {
    case "setup":
      for (const pair of modulePairs()) out.push({ type: "chooseModules", modules: pair });
      break;
    case "produce":
      for (const c of v.produceOptions) out.push({ type: "produce", colony: c });
      break;
    case "explore":
      v.sectors.forEach((sec, i) => { if (sec.size > 0) out.push({ type: "explore", sector: i }); });
      break;
    case "navigate":
      for (const [top, bottom] of arrangements(v.flight?.peek ?? [])) out.push({ type: "navigate", top, bottom });
      break;
    case "pirate":
      if (s.credits >= PIRATE_TOLL) out.push({ type: "pay" });
      out.push({ type: "fight" });
      break;
    case "reward":
      for (const r of RESOURCES) if (room(s, r) > 0) out.push({ type: "reward", item: r });
      break;
    case "damage":
      for (const t of v.damage?.options ?? []) out.push({ type: "damage", target: t });
      break;
    case "card": {
      const f = v.flight!;
      const e = f.path[f.path.length - 1];
      if (e && e.card !== null && !e.acted) {
        const c = cardDef(e.card);
        if (c.kind === "colony" && s.hangar.colony > 0) out.push({ type: "colonize" });
        if ((c.kind === "trade" || c.kind === "outpost" || c.kind === "embassy") && c.station && s.hangar.trade > 0) out.push({ type: "station" });
        if (c.kind === "trade" || c.kind === "outpost") for (const deals of tradeOptions(s, c)) out.push({ type: "trade", deals });
        if (c.kind === "target") {
          for (const m of v.missions) if (missionDef(m).planet === c.planet && !f.locked.includes(m) && missionPayable(s, m)) out.push({ type: "mission", mission: m });
        }
      }
      out.push({ type: "next" });
      out.push({ type: "endFlight" });
      break;
    }
    case "trade": {
      if (v.visited.length < stationVisits()) {
        for (const id of s.stations) {
          if (v.visited.includes(id)) continue;
          for (const deals of tradeOptions(s, cardDef(id))) out.push({ type: "stationTrade", card: id, deals });
        }
      }
      out.push(...buildOptions(v, seat));
      out.push(...dockOptions(v, seat));
      out.push({ type: "endTurn" });
      break;
    }
  }
  return out;
}

/** Every legal action for `seat` right now. */
export function legalActions(state: GameState, seat: number): Action[] {
  return legalFromView(viewFor(state, seat));
}
