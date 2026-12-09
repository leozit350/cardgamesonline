import { describe, expect, it } from "vitest";
import {
  BUILD_COSTS, CARDS, MISSIONS, MISSIONS_SHOWN, PIRATE_TOLL, RuleError, SECTOR_SIZE, START_CREDITS, STARTING_COLONY, WIN_VP,
  apply, isLegal, legalActions, missionDef, newGame, quoteTrade, viewFor, vpAll, type GameState,
} from "../src/index";
import { act, cardCensus, edit, ready, stackTop } from "./helpers";

const ALL_SECTOR = Array.from({ length: 64 }, (_, i) => i);

describe("data", () => {
  it("follows the rulebook structure", () => {
    expect(CARDS.length).toBe(66);
    CARDS.forEach((c, i) => expect(c.id).toBe(i));
    const byStack = (st: string) => CARDS.filter((c) => c.stack === st).length;
    expect(byStack("start")).toBe(36);
    for (const st of ["I", "II", "III", "IV"]) expect(byStack(st)).toBe(7);
    expect(byStack("home")).toBe(2);
    expect(CARDS.filter((c) => c.kind === "target").length).toBe(4);
    expect(MISSIONS.length).toBe(15);
    MISSIONS.forEach((m, i) => expect(m.id).toBe(i + 1));
    // No arbitrage on a single card.
    for (const c of CARDS) if (c.kind === "trade" && c.buy !== null && c.sell !== null) expect(c.buy).toBeGreaterThanOrEqual(c.sell);
  });
});

describe("setup", () => {
  it("deals 4 sectors of 9, the reserve with stack I on top and 3 missions", () => {
    const { state: s } = newGame({ numPlayers: 2, seed: 5, startSeat: 1 });
    expect(s.sectors.map((x) => x.length)).toEqual([9, 9, 9, 9]);
    expect(s.sectors.flat().every((id) => CARDS[id].stack === "start")).toBe(true);
    expect(s.reserve.length).toBe(28);
    expect(s.reserve.slice(-7).every((id) => CARDS[id].stack === "I")).toBe(true);
    expect(s.reserve.slice(0, 7).every((id) => CARDS[id].stack === "IV")).toBe(true);
    expect(s.missions.length).toBe(MISSIONS_SHOWN);
    expect(s.missionDeck.length).toBe(15 - MISSIONS_SHOWN);
    expect(s.players[1].credits).toBe(START_CREDITS.first);
    expect(s.players[0].credits).toBe(START_CREDITS.second);
    expect(s.players[0].res.goods).toBe(1);
    expect(s.players[0].tech).toBe(1);
    expect(s.players[0].colonies).toEqual([STARTING_COLONY[0]]);
    expect(s.players[0].boosters).toEqual([1, 1]);
    expect(s.players[0].hangar).toEqual({ colony: 1, trade: 1 });
    expect(s.step).toBe("setup");
    expect(s.turn).toBe(1);
    expect(cardCensus(s)).toEqual(ALL_SECTOR);
  });

  it("keeps module choices secret until both have chosen", () => {
    let s = newGame({ numPlayers: 2, seed: 2, startSeat: 0 }).state;
    expect(() => apply(s, 0, { type: "chooseModules", modules: ["storage", "storage"] })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "chooseModules", modules: ["storage"] })).toThrow(RuleError);
    s = act(s, { type: "chooseModules", modules: ["science", "dock"] });
    expect(s.turn).toBe(1);
    const v1 = viewFor(s, 1);
    expect(v1.seats[0].modulesHidden).toBe(true);
    expect(Object.values(v1.seats[0].modules).every((x) => x === 0)).toBe(true);
    expect(viewFor(s, 0).seats[0].modules.science).toBe(1);
    const r = apply(s, 1, { type: "chooseModules", modules: ["command", "navigation"] });
    s = r.state;
    expect(s.phase).toBe("play");
    expect(r.events.some((e) => e.type === "modulesRevealed")).toBe(true);
    expect(r.events.some((e) => e.type === "turnStart" && e.seat === 0)).toBe(true);
    expect(viewFor(s, 1).seats[0].modules.dock).toBe(1);
  });
});

describe("hidden information", () => {
  it("never shows the order or unseen contents of the sector stacks", () => {
    const s = ready(3);
    const v = viewFor(s, 0);
    expect(v.sectors.map((x) => x.size)).toEqual([9, 9, 9, 9]);
    expect(v.sectors.every((x) => x.known.length === 0)).toBe(true);
    // Two games that differ only in stack order look the same.
    const t = edit(s, (x) => { x.sectors = x.sectors.map((st) => st.slice().reverse()); x.reserve.reverse(); x.missionDeck.reverse(); });
    expect(JSON.stringify(viewFor(t, 0))).toBe(JSON.stringify(v));
    expect(JSON.stringify(viewFor(t, null))).toBe(JSON.stringify(viewFor(s, null)));
  });

  it("hides a waiting pirate from the flyer but shows it to the opponent", () => {
    let s = stackTop(ready(4, 0), 2, [28]);
    s = act(s, { type: "explore", sector: 2 });
    expect(s.step).toBe("pirate");
    expect(viewFor(s, 0).flight!.piratePending).toBe(true);
    expect(viewFor(s, 0).flight!.pirate).toBeNull();
    expect(viewFor(s, null).flight!.pirate).toBeNull();
    expect(viewFor(s, 1).flight!.pirate).toBe(28);
  });

  it("Star Charts shows the top cards to the flyer only, who orders them", () => {
    let s = edit(stackTop(ready(4, 0), 1, [41, 4, 30]), (x) => { x.players[0].modules.navigation = 2; x.players[0].boosters = [2, 2, 2]; });
    s = act(s, { type: "explore", sector: 1 });
    expect(s.step).toBe("navigate");
    expect(viewFor(s, 0).flight!.peek).toEqual([41, 4, 30]);
    expect(viewFor(s, 1).flight!.peek).toEqual([]);
    expect(() => act(s, { type: "navigate", top: [30], bottom: [41] })).toThrow(RuleError);
    expect(() => act(s, { type: "navigate", top: [30, 4, 99], bottom: [] })).toThrow(RuleError);
    s = act(s, { type: "navigate", top: [30, 4], bottom: [41] });
    expect(s.flight!.path[0].card).toBe(30);
    expect(s.sectors[1][0]).toBe(41);
    expect(viewFor(s, 0).flight!.peek).toEqual([4]);
    expect(viewFor(s, 1).flight!.peek).toEqual([]);
  });
});

describe("flight", () => {
  it("reveals cards up to the flight speed, then returns them shuffled with the sector", () => {
    let s = edit(stackTop(ready(6, 0), 0, [41, 42, 48, 22, 23, 24]), (x) => { x.die = 1; x.missions = []; });
    const speed = s.players[0].boosters.reduce((a, b) => a + b, 0) + 1;
    s = act(s, { type: "explore", sector: 0 });
    for (let i = 1; i < speed; i++) s = act(s, { type: "next" });
    // Asteroids / unpayable targets: nothing to do on the last card, so the flight already ended.
    expect(s.step).toBe("trade");
    expect(s.sectors[0].length).toBe(SECTOR_SIZE);
    expect(s.known[0].length).toBe(speed);
    expect(cardCensus(s)).toEqual(ALL_SECTOR);
  });

  it("ends after the action limit", () => {
    let s = edit(stackTop(ready(7, 0, ["storage", "dock"]), 0, [4, 5, 6, 7]), (x) => { x.players[0].boosters = [2, 2, 2]; x.players[0].credits = 50; });
    s = act(s, { type: "explore", sector: 0 });
    s = act(s, { type: "trade", deals: [{ item: "ore", n: 1 }] });
    expect(s.step).toBe("card");
    expect(() => act(s, { type: "trade", deals: [{ item: "ore", n: 1 }] })).toThrow(RuleError); // one action per card
    s = act(s, { type: "next" });
    s = act(s, { type: "trade", deals: [{ item: "ore", n: 1 }] });
    expect(s.step).toBe("trade");
    expect(s.players[0].res.ore).toBe(2);
  });

  it("founds a colony and refills the path from the reserve", () => {
    let s = stackTop(ready(8, 0), 3, [30, 41]);
    const topReserve = s.reserve[s.reserve.length - 1];
    s = act(s, { type: "explore", sector: 3 });
    const r = apply(s, 0, { type: "colonize" });
    s = r.state;
    expect(s.players[0].colonies).toContain(30);
    expect(s.players[0].hangar.colony).toBe(0);
    expect(s.flight!.path[0]).toMatchObject({ card: topReserve, acted: true, reserve: true });
    expect(vpAll(s.players).vp[0]).toBe(2);
    expect(() => act(s, { type: "colonize" })).toThrow(RuleError);
    s = act(s, { type: "endFlight" });
    expect(s.sectors[3].length).toBe(SECTOR_SIZE);
    expect(s.known[3]).toContain(topReserve);
    expect(cardCensus(s)).toEqual(ALL_SECTOR);
  });

  it("builds a trade station worth one friendship", () => {
    let s = stackTop(ready(9, 0), 0, [50, 41]);
    s = act(s, { type: "explore", sector: 0 });
    s = act(s, { type: "station" });
    expect(s.players[0].stations).toEqual([50]);
    expect(viewFor(s, 0).seats[0].friendship).toBe(1);
    expect(s.players[0].hangar.trade).toBe(0);
  });

  it("completes a mission at its target planet and locks a new mission for the same planet", () => {
    let s = stackTop(ready(10, 0), 0, [22, 41]);
    s = edit(s, (x) => {
      x.missions = [12, 1, 3];
      x.missionDeck = [6, 8]; // 8 is drawn next: same planet (0) as mission 12
      x.players[0].res.carbon = 2;
      x.players[0].credits = 20;
    });
    s = act(s, { type: "explore", sector: 0 });
    s = act(s, { type: "mission", mission: 12 });
    expect(s.players[0].missions).toEqual([12]);
    expect(s.players[0].credits).toBe(18);
    expect(s.players[0].res.carbon).toBe(0);
    expect(viewFor(s, 0).seats[0].friendship).toBe(1);
    // reward: one resource of your choice
    expect(s.step).toBe("reward");
    s = act(s, { type: "reward", item: "ore" });
    expect(s.players[0].res.ore).toBe(1);
    expect(s.missions).toEqual([1, 3, 8]);
    expect(s.flight!.locked).toEqual([8]);
    expect(() => act(s, { type: "mission", mission: 8 })).toThrow(/just revealed/);
    s = edit(s, (x) => { x.players[0].res.carbon = 1; });
    expect(() => act(s, { type: "mission", mission: 1 })).toThrow(/another planet/);
  });

  it("lets you pay a pirate or fight it", () => {
    const base = stackTop(ready(11, 0), 0, [28, 41, 42]);
    let s = act(base, { type: "explore", sector: 0 });
    const cr = s.players[0].credits;
    s = act(s, { type: "pay" });
    expect(s.players[0].credits).toBe(cr - PIRATE_TOLL);
    expect(s.step).toBe("card");
    expect(s.flight!.path[0]).toMatchObject({ card: 28, acted: true });
    // A (test-only) huge ship always wins against a 2-cannon pirate: reward + fame, card replaced from the reserve.
    let t = edit(act(base, { type: "explore", sector: 0 }), (x) => { x.players[0].cannons = [2, 2, 2, 2]; });
    t = act(t, { type: "fight" });
    expect(t.lastCombat!.win).toBe(true);
    expect(t.players[0].pirates).toEqual([28]);
    expect(t.step).toBe("reward");
    expect(() => act(t, { type: "next" })).toThrow(RuleError);
    t = act(t, { type: "reward", item: "fuel" });
    expect(t.players[0].res.fuel).toBe(1);
    expect(viewFor(t, 0).seats[0].fame).toBe(1);
    expect(cardCensus(t)).toEqual(ALL_SECTOR);
  });

  it("losing to a pirate ends the flight and destroys a part (choice when it matters)", () => {
    let lost: GameState | null = null;
    for (let r = 1; r < 200 && !lost; r++) {
      let s = edit(stackTop(ready(12, 0), 0, [57, 41]), (x) => { x.players[0].cannons = []; x.players[0].modules.science = 1; });
      s = act(s, { type: "explore", sector: 0 });
      s = edit(s, (x) => { x.rngState = r * 7777; });
      s = act(s, { type: "fight" });
      if (!s.lastCombat!.win) lost = s;
    }
    expect(lost).not.toBeNull();
    let s = lost!;
    expect(s.step).toBe("damage");
    expect(s.damage!.options.sort()).toEqual(["command", "science", "storage"]);
    s = act(s, { type: "damage", target: "science" });
    expect(s.players[0].modules.science).toBe(0);
    expect(s.step).toBe("trade");
    expect(s.sectors[0]).toContain(57);
  });
});

describe("trading", () => {
  it("respects prices, storage and outpost limits", () => {
    const s = ready(13, 0).players[0];
    const ore = CARDS[7]; // ore, 3 credits both ways
    expect(quoteTrade(s, ore, [{ item: "ore", n: 2 }]).credits).toBe(-6);
    expect(() => quoteTrade(s, ore, [{ item: "ore", n: 4 }])).toThrow(/room/);
    expect(() => quoteTrade(s, ore, [{ item: "fuel", n: 1 }])).toThrow(RuleError);
    expect(() => quoteTrade(s, ore, [{ item: "ore", n: -1 }])).toThrow(/have/);
    const sell2 = CARDS[50]; // sell any resource for 3, twice
    const rich = { ...s, res: { ore: 2, fuel: 2, carbon: 2, food: 2, goods: 2 } };
    expect(quoteTrade(rich, sell2, [{ item: "ore", n: -1 }, { item: "food", n: -1 }]).credits).toBe(6);
    expect(() => quoteTrade(rich, sell2, [{ item: "ore", n: -3 }])).toThrow(/only 2/);
    expect(() => quoteTrade(rich, sell2, [{ item: "ore", n: 1 }])).toThrow(/cannot buy/);
    expect(() => quoteTrade(rich, sell2, [{ item: "tech", n: -1 }])).toThrow(RuleError);
    expect(quoteTrade(rich, ore, [{ item: "ore", n: -2 }]).credits).toBe(6);
    const buyAny = CARDS[26]; // buy one resource of your choice for 3
    expect(quoteTrade(s, buyAny, [{ item: "fuel", n: 1 }]).credits).toBe(-3);
    expect(() => quoteTrade(s, buyAny, [{ item: "fuel", n: 2 }])).toThrow(/only 1/);
  });

  it("visits at most two of your trade stations per turn, each once", () => {
    let s = edit(ready(14, 0), (x) => { x.players[0].stations = [0, 4, 8]; x.players[0].credits = 30; });
    s = act(s, { type: "explore", sector: 0 });
    while (s.step !== "trade") s = act(s, s.step === "pirate" ? { type: "pay" } : s.step === "reward" ? { type: "reward", item: "ore" } : s.step === "damage" ? { type: "damage", target: s.damage!.options[0] } : { type: "endFlight" });
    s = edit(s, (x) => { x.players[0].res = { ore: 0, fuel: 0, carbon: 0, food: 0, goods: 0 }; });
    s = act(s, { type: "stationTrade", card: 0, deals: [{ item: "food", n: 1 }] });
    expect(() => act(s, { type: "stationTrade", card: 0, deals: [{ item: "food", n: 1 }] })).toThrow(/already/);
    expect(() => act(s, { type: "stationTrade", card: 9, deals: [{ item: "carbon", n: 1 }] })).toThrow(/not one of your/);
    s = act(s, { type: "stationTrade", card: 4, deals: [{ item: "ore", n: 2 }] });
    expect(() => act(s, { type: "stationTrade", card: 8, deals: [{ item: "carbon", n: 1 }] })).toThrow(/two trade stations/);
    expect(s.players[0].res.food).toBe(1);
    expect(s.players[0].res.ore).toBe(2);
  });
});

describe("building", () => {
  function inTrade(seed: number): GameState {
    let s = ready(seed, 0);
    s = act(s, { type: "explore", sector: 0 });
    while (s.step !== "trade") s = act(s, s.step === "pirate" ? { type: "pay" } : s.step === "reward" ? { type: "reward", item: "ore" } : s.step === "damage" ? { type: "damage", target: s.damage!.options[0] } : { type: "endFlight" });
    return edit(s, (x) => { x.players[0].res = { ore: 4, fuel: 4, carbon: 4, food: 4, goods: 4 }; x.players[0].tech = 4; x.players[0].modules.storage = 2; });
  }

  it("charges the rulebook costs and enforces slots", () => {
    let s = inTrade(15);
    expect(() => act(s, { type: "build", what: "colonyShip" })).toThrow(/hangar is full/);
    s = act(s, { type: "build", what: "booster" });
    expect(s.players[0].boosters).toEqual([1, 1, 1]);
    expect(s.players[0].res.fuel).toBe(4 - (BUILD_COSTS.booster.fuel ?? 0));
    expect(() => act(s, { type: "build", what: "booster" })).toThrow(/slot/);
    s = act(s, { type: "build", what: "boosterUp" });
    expect(s.players[0].boosters).toEqual([2, 1, 1]);
    expect(s.players[0].tech).toBe(3);
    s = act(s, { type: "build", what: "module", module: "science" });
    expect(s.players[0].modules.science).toBe(1);
    expect(() => act(s, { type: "build", what: "moduleUp", module: "dock" })).toThrow(/level 1/);
  });

  it("Freight Bay buys resources from the opponent, once per turn at level 1", () => {
    let s = edit(inTrade(20), (x) => { x.players[0].modules.dock = 1; x.players[0].res.ore = 0; x.players[1].res.ore = 1; x.players[0].credits = 10; x.players[1].credits = 0; });
    expect(() => act(s, { type: "dock", item: "fuel" })).toThrow(/none/);
    s = act(s, { type: "dock", item: "ore" });
    expect(s.players[0].res.ore).toBe(1);
    expect(s.players[1].res.ore).toBe(0);
    expect(s.players[0].credits).toBe(7);
    expect(s.players[1].credits).toBe(3);
    s = edit(s, (x) => { x.players[1].res.food = 2; });
    expect(() => act(s, { type: "dock", item: "food" })).toThrow(/again/);
  });

  it("has only one level 2 of each module, worth 1 VP", () => {
    let s = inTrade(16);
    s = edit(s, (x) => { x.players[0].modules.command = 1; x.players[1].modules.command = 2; x.l2.command = 1; });
    expect(() => act(s, { type: "build", what: "moduleUp", module: "command" })).toThrow(/other player/);
    s = edit(s, (x) => { x.players[0].modules.science = 1; });
    const before = vpAll(s.players).vp[0];
    s = act(s, { type: "build", what: "moduleUp", module: "science" });
    expect(s.l2.science).toBe(0);
    expect(vpAll(s.players).vp[0]).toBe(before + 1);
  });

  it("wins at once on reaching 10 VP during your turn", () => {
    let s = inTrade(17);
    s = edit(s, (x) => { x.players[0].colonies.push(30, 31, 32, 33, 34, 35, 44); x.players[0].modules.science = 1; });
    expect(vpAll(s.players).vp[0]).toBe(WIN_VP - 1);
    const r = apply(s, 0, { type: "build", what: "moduleUp", module: "command" });
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.winner).toBe(0);
    expect(r.events.some((e) => e.type === "gameOver")).toBe(true);
    expect(() => act(r.state, { type: "endTurn" })).toThrow(RuleError);
  });
});

describe("special cards", () => {
  it("go to the strict leader with at least 3 icons", () => {
    const s = ready(18, 0);
    const a = edit(s, (x) => { x.players[0].stations = [0, 2, 4]; });
    expect(viewFor(a, 0).friendHolder).toBe(0);
    const b = edit(a, (x) => { x.players[1].stations = [6, 8, 12]; });
    expect(viewFor(b, 0).friendHolder).toBeNull();
    const c = edit(s, (x) => { x.players[1].pirates = [55, 58]; x.players[1].missions = [13]; });
    expect(viewFor(c, 0).heroHolder).toBe(1);
    expect(viewFor(c, 0).seats[1].fame).toBe(2 + 3 + (missionDef(13).reward.fame ?? 0));
  });
});

describe("legal actions", () => {
  it("are all accepted and random play never breaks the card census", () => {
    for (let g = 0; g < 25; g++) {
      let s = newGame({ numPlayers: 2, seed: 1000 + g }).state;
      let rnd = 12345 + g;
      const next = () => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; };
      for (let i = 0; i < 400 && s.phase !== "gameOver"; i++) {
        const legal = legalActions(s, s.turn);
        expect(legal.length).toBeGreaterThan(0);
        expect(legalActions(s, 1 - s.turn)).toEqual([]);
        // prefer progress so games move along
        const pool = legal.filter((a) => a.type !== "endFlight");
        const from = pool.length && next() < 0.85 ? pool : legal;
        const a = from[Math.floor(next() * from.length)];
        if (i % 7 === 0) expect(isLegal(s, s.turn, a)).toBe(true);
        s = apply(s, s.turn, a).state;
        expect(cardCensus(s)).toEqual(ALL_SECTOR);
        for (const p of s.players) {
          for (const v of Object.values(p.res)) expect(v).toBeGreaterThanOrEqual(0);
          expect(p.credits).toBeGreaterThanOrEqual(0);
          expect(p.tech).toBeLessThanOrEqual(4);
          expect(p.hangar.colony + p.hangar.trade).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it("rejects actions out of turn or out of step", () => {
    const s = ready(19, 0);
    expect(() => apply(s, 1, { type: "explore", sector: 0 })).toThrow(/not your turn/);
    expect(() => apply(s, 0, { type: "endTurn" })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "explore", sector: 9 })).toThrow(RuleError);
    expect(() => apply(s, 0, { type: "bogus" } as never)).toThrow(RuleError);
    expect(() => apply(s, 0, null as never)).toThrow(RuleError);
  });
});
