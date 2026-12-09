import type { Action, ApplyResult, Deal, FlightEndReason, GameConfig, GameEvent, GameState, PathEntry, PlayerState } from "./types";
import {
  BLUE_DIE, CARDS, MAX_TURNS, MISSIONS, MISSIONS_SHOWN, MODULES, MODULE_FX, ORANGE_DIE, PIRATE_TOLL, RESERVE_ORDER, RESOURCES, SECTORS, SECTOR_CARD_COUNT,
  SECTOR_SIZE, STATION_VISITS, START_BOOSTERS, START_CANNONS, START_CREDITS, START_GOODS, START_MODULES, START_TECH, STARTING_COLONY, WIN_VP,
  cardDef, missionDef, type ModuleId, type PirateDamage, type Resource,
} from "./data";
import { clone } from "./clone";
import { isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import {
  RuleError, addItem, applyReward, buildError, cannonBase, doBuild, doTrade, isModule, isResource, maxActions, missionPayable, pay, room, speedBase, vpAll,
} from "./rules";

function freshPlayer(seat: number, first: boolean): PlayerState {
  const modules = {} as Record<ModuleId, number>;
  for (const m of MODULES) modules[m] = 0;
  return {
    credits: first ? START_CREDITS.first : START_CREDITS.second,
    res: { ore: 0, fuel: 0, carbon: 0, food: 0, goods: START_GOODS },
    tech: START_TECH,
    hangar: { colony: 1, trade: 1 },
    boosters: START_BOOSTERS.slice(),
    cannons: START_CANNONS.slice(),
    modules,
    colonies: [STARTING_COLONY[seat]],
    stations: [],
    missions: [],
    pirates: [],
    setupDone: false,
  };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  const rng = makeRng(config.seed);
  const startSeat = config.startSeat === 0 || config.startSeat === 1 ? config.startSeat : Math.floor(rng.next() * 2);
  const startCards: number[] = [];
  const reserveStacks: Record<string, number[]> = {};
  for (const c of CARDS.slice(0, SECTOR_CARD_COUNT)) {
    if (c.stack === "start") startCards.push(c.id);
    else (reserveStacks[c.stack] ??= []).push(c.id);
  }
  const shuffled = shuffle(startCards, rng.next);
  const sectors: number[][] = [];
  for (let i = 0; i < SECTORS; i++) sectors.push(shuffled.slice(i * SECTOR_SIZE, (i + 1) * SECTOR_SIZE));
  // Reserve deck: stack I on top (= end of the array), IV at the bottom.
  const reserve: number[] = [];
  for (const st of [...RESERVE_ORDER].reverse()) reserve.push(...shuffle(reserveStacks[st] ?? [], rng.next));
  const missionDeck = shuffle(MISSIONS.map((m) => m.id), rng.next);
  const missions: number[] = [];
  for (let i = 0; i < MISSIONS_SHOWN && missionDeck.length; i++) missions.push(missionDeck.pop() as number);
  const l2 = {} as Record<ModuleId, number | null>;
  for (const m of MODULES) l2[m] = null;
  const state: GameState = {
    config: { ...config },
    phase: "setup",
    step: "setup",
    turn: startSeat,
    startSeat,
    turnNo: 0,
    die: null,
    produceOptions: [],
    damage: null,
    sectors,
    known: sectors.map(() => []),
    reserve,
    missionDeck,
    missions,
    l2,
    players: [freshPlayer(0, startSeat === 0), freshPlayer(1, startSeat === 1)],
    flight: null,
    visited: [],
    docked: 0,
    rewardFrom: null,
    lastCombat: null,
    winner: null,
    rngState: rng.state,
    version: 0,
  };
  return { state, events: [{ type: "start", startSeat }] };
}

// ---------------------------------------------------------------- helpers

function roll(s: GameState, faces: readonly number[]): number {
  const rng = makeRng(s.rngState);
  const v = faces[Math.floor(rng.next() * faces.length)];
  s.rngState = rng.state;
  return v;
}
function shuffleState(s: GameState, a: number[]): number[] {
  const rng = makeRng(s.rngState);
  const r = shuffle(a, rng.next);
  s.rngState = rng.state;
  return r;
}

/** Best colony for a player who does not choose (opponent's production): the resource they hold least of, with room. */
export function autoColony(p: PlayerState, options: number[]): number | null {
  let best: number | null = null, bestScore = Infinity;
  for (const id of options) {
    const c = cardDef(id);
    if (c.kind !== "colony") continue;
    const r = room(p, c.resource);
    if (r <= 0) continue;
    const score = p.res[c.resource];
    if (score < bestScore) { bestScore = score; best = id; }
  }
  return best;
}

function eligibleColonies(p: PlayerState, die: number): number[] {
  return p.colonies.filter((id) => { const c = cardDef(id); return c.kind === "colony" && c.die === die; });
}

function produceColony(s: GameState, seat: number, id: number | null, events: GameEvent[]) {
  if (id === null) return;
  const c = cardDef(id);
  if (c.kind !== "colony") return;
  const got = addItem(s.players[seat], c.resource, 1);
  events.push({ type: "produce", seat, item: c.resource, source: "colony", colony: id, ...(got ? {} : { lost: true }) });
}

function startTurn(s: GameState, seat: number, events: GameEvent[]) {
  s.turn = seat;
  s.visited = [];
  s.docked = 0;
  s.flight = null;
  s.lastCombat = null;
  s.damage = null;
  const die = roll(s, ORANGE_DIE);
  s.die = die;
  const me = s.players[seat];
  events.push({ type: "turnStart", seat, die, speed: speedBase(me) + die, maxActions: maxActions(me), turnNo: s.turnNo });
  // Production: both players' colonies and modules. The opponent's colony is chosen automatically.
  const other = 1 - seat;
  produceColony(s, other, autoColony(s.players[other], eligibleColonies(s.players[other], die)), events);
  for (const i of [seat, other]) {
    const p = s.players[i];
    if ((MODULE_FX.productionDice[p.modules.production] ?? []).includes(die)) {
      const got = addItem(p, "goods", 1);
      events.push({ type: "produce", seat: i, item: "goods", source: "production", ...(got ? {} : { lost: true }) });
    }
    if ((MODULE_FX.scienceDice[p.modules.science] ?? []).includes(die)) {
      const got = addItem(p, "tech", 1);
      events.push({ type: "produce", seat: i, item: "tech", source: "science", ...(got ? {} : { lost: true }) });
    }
  }
  const mine = eligibleColonies(me, die);
  const useful = mine.filter((id) => { const c = cardDef(id); return c.kind === "colony" && room(me, c.resource) > 0; });
  const kinds = new Set(useful.map((id) => (cardDef(id) as { resource: Resource }).resource));
  if (kinds.size >= 2) {
    s.produceOptions = useful;
    s.step = "produce";
  } else {
    produceColony(s, seat, useful[0] ?? (mine.length ? mine[0] : null), events);
    s.produceOptions = [];
    s.step = "explore";
  }
}

function drawReserve(s: GameState): number | null {
  return s.reserve.length ? (s.reserve.pop() as number) : null;
}

function currentEntry(s: GameState): PathEntry | null {
  const f = s.flight;
  return f && f.path.length ? f.path[f.path.length - 1] : null;
}

function revealNext(s: GameState, events: GameEvent[]) {
  const f = s.flight!;
  const stack = s.sectors[f.sector];
  if (stack.length === 0) return endFlight(s, "empty", events);
  const id = stack.pop() as number;
  f.revealed++;
  if (f.planned[0] === id) f.planned.shift();
  else f.planned = [];
  const c = cardDef(id);
  if (c.kind === "pirate") {
    f.pirate = id;
    s.step = "pirate";
    events.push({ type: "pirateAppears", seat: s.turn, index: f.path.length });
  } else {
    f.path.push({ card: id, acted: false, reserve: false, missions: 0 });
    s.step = "card";
    events.push({ type: "reveal", seat: s.turn, card: id, index: f.path.length - 1 });
    afterFlightStep(s, events);
  }
}

/** Something can still be done on the current card. */
function canActOnCurrent(s: GameState): boolean {
  const e = currentEntry(s);
  const f = s.flight;
  if (!e || !f || e.card === null) return false;
  const c = cardDef(e.card);
  const p = s.players[s.turn];
  if (c.kind === "target") {
    if (e.acted) return false;
    return s.missions.some((m) => missionDef(m).planet === c.planet && !f.locked.includes(m) && missionPayable(p, m));
  }
  if (e.acted) return false;
  if (c.kind === "colony") return p.hangar.colony > 0;
  if (c.kind === "trade" || c.kind === "outpost") return true;
  if (c.kind === "embassy") return p.hangar.trade > 0;
  return false;
}

function afterFlightStep(s: GameState, events: GameEvent[]) {
  const f = s.flight;
  if (!f || s.step !== "card") return;
  if (f.actions >= f.maxActions) return endFlight(s, "actions", events);
  const out = f.revealed >= f.speed || s.sectors[f.sector].length === 0;
  if (out && !canActOnCurrent(s)) endFlight(s, f.revealed >= f.speed ? "speed" : "empty", events);
}

function endFlight(s: GameState, reason: FlightEndReason, events: GameEvent[]) {
  const f = s.flight!;
  const back: number[] = [];
  for (const e of f.path) if (e.card !== null) back.push(e.card);
  if (f.pirate !== null) back.push(f.pirate);
  let stack = s.sectors[f.sector].concat(back);
  let refilled = 0;
  while (stack.length < SECTOR_SIZE) {
    const r = drawReserve(s);
    if (r === null) break;
    stack.push(r);
    back.push(r);
    refilled++;
  }
  stack = shuffleState(s, stack);
  s.sectors[f.sector] = stack;
  const inStack = new Set(stack);
  s.known[f.sector] = [...new Set([...s.known[f.sector], ...back])].filter((id) => inStack.has(id)).sort((a, b) => a - b);
  // Cards taken out of other sectors cannot be known there (they were never there): nothing else to update.
  events.push({ type: "flightEnd", seat: s.turn, sector: f.sector, reason, refilled });
  s.flight = null;
  s.step = "trade";
  s.visited = [];
}

/** Replace the current path card (taken into the play area) with the top of the reserve deck. */
function replaceCurrent(s: GameState, events: GameEvent[]) {
  const f = s.flight!;
  const e = f.path[f.path.length - 1];
  const r = drawReserve(s);
  e.card = r;
  e.acted = true;
  e.reserve = true;
  events.push({ type: "replace", seat: s.turn, index: f.path.length - 1, card: r });
}

function specialsBefore(s: GameState) {
  const r = vpAll(s.players);
  return { friend: r.friend, hero: r.hero };
}

function checkSpecials(s: GameState, before: { friend: number | null; hero: number | null }, events: GameEvent[]) {
  const r = vpAll(s.players);
  if (r.friend !== before.friend) events.push({ type: "special", card: "friend", holder: r.friend });
  if (r.hero !== before.hero) events.push({ type: "special", card: "hero", holder: r.hero });
}

function finish(s: GameState, winner: number | null, reason: "vp" | "turnLimit", events: GameEvent[]) {
  s.phase = "gameOver";
  s.step = "over";
  s.winner = winner;
  s.flight = null;
  events.push({ type: "gameOver", winner, vp: vpAll(s.players).vp, reason });
}

function validDeals(d: unknown): d is Deal[] {
  return Array.isArray(d) && d.length > 0 && d.length <= 10 && d.every((x) => x && typeof x === "object");
}

// ---------------------------------------------------------------- apply

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= state.config.numPlayers) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object" || typeof (action as { type?: unknown }).type !== "string") throw new RuleError("bad_action", "bad action");
  if (state.phase === "gameOver") throw new RuleError("bad_phase", "the game is over");
  if (seat !== state.turn) throw new RuleError("not_your_turn", "not your turn");
  const s: GameState = clone(state);
  const events: GameEvent[] = [];
  const p = s.players[seat];
  const f = s.flight;
  const before = specialsBefore(s);
  const need = (step: GameState["step"]) => {
    if (s.step !== step) throw new RuleError("bad_step", "you cannot do that now");
  };

  switch (action.type) {
    case "chooseModules": {
      need("setup");
      const ms = action.modules;
      if (!Array.isArray(ms) || ms.length !== START_MODULES || !ms.every(isModule) || new Set(ms).size !== ms.length) throw new RuleError("bad_modules", `choose ${START_MODULES} different modules`);
      for (const m of ms) p.modules[m] = 1;
      p.setupDone = true;
      events.push({ type: "modulesChosen", seat });
      const other = 1 - seat;
      if (!s.players[other].setupDone) s.turn = other;
      else {
        s.phase = "play";
        events.push({ type: "modulesRevealed", modules: s.players.map((pl) => MODULES.filter((m) => pl.modules[m] > 0)) });
        startTurn(s, s.startSeat, events);
      }
      break;
    }
    case "produce": {
      need("produce");
      if (!s.produceOptions.includes(action.colony)) throw new RuleError("bad_colony", "that colony cannot produce now");
      produceColony(s, seat, action.colony, events);
      s.produceOptions = [];
      s.step = "explore";
      break;
    }
    case "explore": {
      need("explore");
      const sec = action.sector;
      if (!Number.isInteger(sec) || sec < 0 || sec >= s.sectors.length) throw new RuleError("bad_sector", "bad sector");
      if (s.sectors[sec].length === 0) throw new RuleError("empty_sector", "that sector is empty");
      s.flight = { sector: sec, path: [], revealed: 0, speed: speedBase(p) + (s.die ?? 1), actions: 0, maxActions: maxActions(p), pirate: null, locked: [], planned: [] };
      events.push({ type: "explore", seat, sector: sec });
      if (navigationPeek(s) > 0) s.step = "navigate";
      else revealNext(s, events);
      break;
    }
    case "navigate": {
      need("navigate");
      const stack = s.sectors[f!.sector];
      const n = navigationPeek(s);
      const peeked: number[] = [];
      for (let i = 0; i < n; i++) peeked.push(stack[stack.length - 1 - i]);
      const top = action.top, bottom = action.bottom;
      const ok = Array.isArray(top) && Array.isArray(bottom) && top.length + bottom.length === n
        && [...top, ...bottom].every((x) => peeked.includes(x)) && new Set([...top, ...bottom]).size === n;
      if (!ok) throw new RuleError("bad_order", "place each card you looked at on top or at the bottom");
      stack.splice(stack.length - n, n);
      // bottom[0] goes deepest; top[0] is drawn first.
      stack.unshift(...bottom.slice().reverse());
      stack.push(...top.slice().reverse());
      f!.planned = top.slice();
      events.push({ type: "navigate", seat, top: top.length, bottom: bottom.length });
      revealNext(s, events);
      break;
    }
    case "next": {
      need("card");
      if (f!.revealed >= f!.speed) endFlight(s, "speed", events);
      else revealNext(s, events);
      break;
    }
    case "endFlight": {
      need("card");
      endFlight(s, "voluntary", events);
      break;
    }
    case "trade": {
      need("card");
      const e = currentEntry(s);
      if (!e || e.card === null || e.acted) throw new RuleError("no_action", "no action possible on this card");
      if (!validDeals(action.deals)) throw new RuleError("bad_deals", "bad deals");
      const card = cardDef(e.card);
      const q = doTrade(p, card, action.deals);
      e.acted = true;
      f!.actions++;
      events.push({ type: "trade", seat, card: e.card, deals: action.deals.map((d) => ({ item: d.item, n: d.n })), credits: q.credits, station: false });
      afterFlightStep(s, events);
      break;
    }
    case "station": {
      need("card");
      const e = currentEntry(s);
      if (!e || e.card === null || e.acted) throw new RuleError("no_action", "no action possible on this card");
      const card = cardDef(e.card);
      if ((card.kind !== "trade" && card.kind !== "outpost" && card.kind !== "embassy") || !card.station) throw new RuleError("no_station", "you cannot build a trade station here");
      if (p.hangar.trade < 1) throw new RuleError("no_ship", "you need a trade ship in your hangar");
      p.hangar.trade--;
      p.stations.push(card.id);
      f!.actions++;
      events.push({ type: "station", seat, card: card.id });
      replaceCurrent(s, events);
      afterFlightStep(s, events);
      break;
    }
    case "colonize": {
      need("card");
      const e = currentEntry(s);
      if (!e || e.card === null || e.acted) throw new RuleError("no_action", "no action possible on this card");
      const card = cardDef(e.card);
      if (card.kind !== "colony") throw new RuleError("no_colony", "you cannot found a colony here");
      if (p.hangar.colony < 1) throw new RuleError("no_ship", "you need a colony ship in your hangar");
      p.hangar.colony--;
      p.colonies.push(card.id);
      f!.actions++;
      events.push({ type: "colonize", seat, card: card.id });
      replaceCurrent(s, events);
      afterFlightStep(s, events);
      break;
    }
    case "mission": {
      need("card");
      const e = currentEntry(s);
      if (!e || e.card === null || e.acted) throw new RuleError("no_action", "no action possible on this card");
      const card = cardDef(e.card);
      if (card.kind !== "target") throw new RuleError("no_target", "missions are completed at their target planet");
      const id = action.mission;
      if (!s.missions.includes(id)) throw new RuleError("bad_mission", "that mission is not available");
      const m = missionDef(id);
      if (m.planet !== card.planet) throw new RuleError("wrong_planet", "that mission is for another planet");
      if (f!.locked.includes(id)) throw new RuleError("locked", "that mission was just revealed: not this flight");
      if (!missionPayable(p, id)) throw new RuleError("cannot_pay", "you cannot pay for that mission");
      pay(p, m.cost);
      applyReward(p, id);
      p.missions.push(id);
      s.missions = s.missions.filter((x) => x !== id);
      const next = s.missionDeck.length ? (s.missionDeck.pop() as number) : null;
      if (next !== null) {
        s.missions.push(next);
        if (missionDef(next).planet === card.planet) f!.locked.push(next);
      }
      e.missions++;
      f!.actions++;
      events.push({ type: "mission", seat, mission: id, planet: card.planet, next });
      if ((m.reward.choice ?? 0) > 0 && RESOURCES.some((r) => room(p, r) > 0)) {
        s.step = "reward";
        s.rewardFrom = "mission";
      } else afterFlightStep(s, events);
      break;
    }
    case "pay": {
      need("pirate");
      if (p.credits < PIRATE_TOLL) throw new RuleError("no_credits", "not enough credits: you must fight");
      const pid = f!.pirate as number;
      p.credits -= PIRATE_TOLL;
      f!.path.push({ card: pid, acted: true, reserve: false, missions: 0 });
      f!.pirate = null;
      s.step = "card";
      events.push({ type: "pay", seat, pirate: pid, credits: PIRATE_TOLL });
      afterFlightStep(s, events);
      break;
    }
    case "fight": {
      need("pirate");
      const pid = f!.pirate as number;
      const pc = cardDef(pid);
      if (pc.kind !== "pirate") throw new Error("pirate expected");
      const myBase = cannonBase(p);
      const myRoll = roll(s, BLUE_DIE);
      const pirateRoll = roll(s, BLUE_DIE);
      const win = myBase + myRoll >= pc.cannons + pirateRoll;
      s.lastCombat = { pirate: pid, myBase, myRoll, pirateRoll, win };
      events.push({ type: "combat", seat, pirate: pid, myBase, myRoll, pirateRoll, win });
      f!.pirate = null;
      if (win) {
        p.pirates.push(pid);
        f!.path.push({ card: pid, acted: true, reserve: false, missions: 0 });
        replaceCurrent(s, events);
        if (RESOURCES.some((r) => room(p, r) > 0)) {
          s.step = "reward";
          s.rewardFrom = "pirate";
        } else {
          s.step = "card";
          afterFlightStep(s, events);
        }
      } else {
        f!.path.push({ card: pid, acted: true, reserve: false, missions: 0 });
        const opts = damageOptions(p, pc.damage);
        if (opts.length > 1) {
          s.damage = { part: pc.damage, options: opts };
          s.step = "damage";
        } else {
          if (opts.length === 1) applyDamage(s, seat, pc.damage, opts[0], events);
          endFlight(s, "pirate", events);
        }
      }
      break;
    }
    case "reward": {
      need("reward");
      if (!isResource(action.item)) throw new RuleError("bad_item", "choose a resource");
      if (room(p, action.item) <= 0) throw new RuleError("no_room", "no room for that resource");
      addItem(p, action.item, 1);
      events.push({ type: "reward", seat, item: action.item, source: s.rewardFrom ?? "pirate" });
      s.rewardFrom = null;
      s.step = "card";
      afterFlightStep(s, events);
      break;
    }
    case "damage": {
      need("damage");
      const d = s.damage!;
      if (!d.options.includes(action.target)) throw new RuleError("bad_target", "choose one of the options");
      applyDamage(s, seat, d.part, action.target, events);
      s.damage = null;
      endFlight(s, "pirate", events);
      break;
    }
    case "stationTrade": {
      need("trade");
      const id = action.card;
      if (!p.stations.includes(id)) throw new RuleError("not_yours", "that is not one of your trade stations");
      if (s.visited.includes(id)) throw new RuleError("visited", "you already traded there this turn");
      if (s.visited.length >= stationVisits()) throw new RuleError("no_visits", "you have visited two trade stations this turn");
      if (!validDeals(action.deals)) throw new RuleError("bad_deals", "bad deals");
      const q = doTrade(p, cardDef(id), action.deals);
      s.visited.push(id);
      events.push({ type: "trade", seat, card: id, deals: action.deals.map((d) => ({ item: d.item, n: d.n })), credits: q.credits, station: true });
      break;
    }
    case "dock": {
      need("trade");
      const uses = MODULE_FX.dockUses[p.modules.dock] ?? 0;
      if (uses === 0) throw new RuleError("no_dock", "you need the Freight Bay module");
      if (s.docked >= uses) throw new RuleError("dock_used", "you cannot buy from your opponent again this turn");
      if (!isResource(action.item)) throw new RuleError("bad_item", "choose a resource");
      const opp = s.players[1 - seat];
      if (opp.res[action.item] < 1) throw new RuleError("opp_none", "your opponent has none of that");
      if (room(p, action.item) < 1) throw new RuleError("no_room", "no room to store that");
      const price = MODULE_FX.dockPrice;
      if (p.credits < price) throw new RuleError("no_credits", "not enough credits");
      p.credits -= price;
      opp.credits += price;
      opp.res[action.item]--;
      p.res[action.item]++;
      s.docked++;
      events.push({ type: "dock", seat, from: 1 - seat, item: action.item, credits: price });
      break;
    }
    case "build": {
      need("trade");
      const err = buildError(p, action.what, action.module, s.l2, seat);
      if (err) throw new RuleError("cannot_build", err);
      doBuild(p, action.what, action.module);
      if (action.what === "moduleUp") s.l2[action.module as ModuleId] = seat;
      events.push({ type: "build", seat, what: action.what, ...(action.module && (action.what === "module" || action.what === "moduleUp") ? { module: action.module } : {}) });
      break;
    }
    case "endTurn": {
      need("trade");
      events.push({ type: "endTurn", seat });
      s.turnNo++;
      if (s.turnNo >= MAX_TURNS) {
        const vp = vpAll(s.players).vp;
        finish(s, vp[0] === vp[1] ? (s.players[0].credits === s.players[1].credits ? null : s.players[0].credits > s.players[1].credits ? 0 : 1) : vp[0] > vp[1] ? 0 : 1, "turnLimit", events);
      } else startTurn(s, 1 - seat, events);
      break;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }

  if (s.phase === "play") {
    checkSpecials(s, before, events);
    const vp = vpAll(s.players).vp;
    if (vp[seat] >= WIN_VP) finish(s, seat, "vp", events);
  }
  s.version = state.version + 1;
  return { state: s, events };
}

export function stationVisits(): number {
  return STATION_VISITS;
}

/** Cards the flyer may look at with Star Charts (0 = none). */
export function navigationPeek(s: GameState): number {
  const f = s.flight;
  if (!f) return 0;
  return Math.min(MODULE_FX.navigationPeek[s.players[s.turn].modules.navigation] ?? 0, s.sectors[f.sector].length);
}

export function damageOptions(p: PlayerState | { boosters: number[]; cannons: number[]; modules: Record<ModuleId, number> }, part: PirateDamage): string[] {
  if (part === "none") return [];
  if (part === "module") return MODULES.filter((m) => p.modules[m] > 0);
  const arr = part === "booster" ? p.boosters : p.cannons;
  const out: string[] = [];
  if (arr.includes(1)) out.push("l1");
  if (arr.includes(2)) out.push("l2");
  return out;
}

function applyDamage(s: GameState, seat: number, part: PirateDamage, target: string, events: GameEvent[]) {
  const p = s.players[seat];
  if (part === "module") {
    const m = target as ModuleId;
    if (p.modules[m] >= 2) {
      p.modules[m] = 1;
      s.l2[m] = null;
    } else p.modules[m] = 0;
  } else {
    const arr = part === "booster" ? p.boosters : p.cannons;
    if (target === "l1") arr.splice(arr.lastIndexOf(1), 1);
    else arr[arr.indexOf(2)] = 1;
    arr.sort((a, b) => b - a);
  }
  events.push({ type: "damage", seat, part, target });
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
