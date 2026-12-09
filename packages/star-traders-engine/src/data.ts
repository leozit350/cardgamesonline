// ============================================================================================
// Star Traders: ALL card and component data lives in this one file.
//
// The numbers follow the original components (sector cards, reserve stacks I-IV, missions 1-15,
// starting colonies, module effects), recovered from photos of the cards and the overview
// sheet. Names of planets, factions, modules and the currency are our own. Values that are
// still assumptions are marked ASSUMPTION (see also docs/DESIGN.md).
// To change data, edit the tables in this file only (keep the ids contiguous: sector cards
// 0..63, starting colonies right after them). The rules code reads nothing else.
// ============================================================================================

/** Resources stored in the cargo bays (tech is kept in the lab and is not a resource). */
export const RESOURCES = ["ore", "fuel", "carbon", "food", "goods"] as const;
export type Resource = (typeof RESOURCES)[number];
/** Anything that can be bought or sold. */
export const ITEMS = ["ore", "fuel", "carbon", "food", "goods", "tech"] as const;
export type Item = (typeof ITEMS)[number];

export const ITEM_NAMES: Record<Item, string> = { ore: "ore", fuel: "fuel", carbon: "carbon", food: "food", goods: "trade goods", tech: "tech" };

// ---------------------------------------------------------------- dice
/** Orange die (production and flight speed). From the rulebook errata: 1,1,2,2,3,3. */
export const ORANGE_DIE: readonly number[] = [1, 1, 2, 2, 3, 3];
/** Blue combat die. ASSUMPTION: faces 1-6 (real faces unknown). */
export const BLUE_DIE: readonly number[] = [1, 2, 3, 4, 5, 6];

// ---------------------------------------------------------------- setup and limits
/** Credits at the start: the starting player gets less. */
export const START_CREDITS = { first: 22, second: 25 } as const;
/** Starting cargo (trade goods) and lab (tech). */
export const START_GOODS = 1;
export const START_TECH = 1;
export const LAB_CAP = 4;
/** Booster and cannon slots; you start with two level-1 of each. */
export const PART_SLOTS = 3;
export const START_BOOSTERS: readonly number[] = [1, 1];
export const START_CANNONS: readonly number[] = [1, 1];
/** Ships: hangar holds 2; each player owns 2 colony ships and 2 trade ships (start: 1 of each in the hangar). */
export const HANGAR_SLOTS = 2;
export const SHIPS_PER_TYPE = 2;
/** Modules chosen (active) at the start of the game. */
export const START_MODULES = 2;
/** Credits paid to a pirate to pass. */
export const PIRATE_TOLL = 3;
/** Sector stack size, number of sectors, missions on display. */
export const SECTOR_SIZE = 9;
export const SECTORS = 4;
export const MISSIONS_SHOWN = 3;
/** Trade stations that may be visited in one Trade and Build phase. */
export const STATION_VISITS = 2;
/** Victory points to win. */
export const WIN_VP = 10;
/** Special cards: friendship / fame icons needed (and you need strictly the most). */
export const SPECIAL_MIN = 3;
/** Safety valve: after this many turns (both players together) the game ends and is scored. */
export const MAX_TURNS = 300;

// ---------------------------------------------------------------- building costs
export type Cost = Partial<Record<Item | "credits", number>>;
export type BuildKind = "colonyShip" | "tradeShip" | "booster" | "boosterUp" | "cannon" | "cannonUp" | "module" | "moduleUp";
/** Build costs from the rulebook. */
export const BUILD_COSTS: Record<BuildKind, Cost> = {
  colonyShip: { ore: 1, fuel: 1, food: 1 },
  tradeShip: { ore: 1, fuel: 1, goods: 1 },
  booster: { fuel: 2 },
  boosterUp: { fuel: 2, tech: 1 },
  cannon: { carbon: 2 },
  cannonUp: { carbon: 2, tech: 1 },
  module: { ore: 1, carbon: 1, food: 1 },
  moduleUp: { ore: 1, carbon: 1, food: 2 },
};
export const BUILD_NAMES: Record<BuildKind, string> = {
  colonyShip: "Colony ship",
  tradeShip: "Trade ship",
  booster: "Booster",
  boosterUp: "Booster upgrade",
  cannon: "Cannon",
  cannonUp: "Cannon upgrade",
  module: "Module",
  moduleUp: "Module upgrade",
};

// ---------------------------------------------------------------- modules
export const MODULES = ["command", "storage", "science", "production", "dock", "navigation"] as const;
export type ModuleId = (typeof MODULES)[number];

export interface ModuleDef {
  id: ModuleId;
  name: string;
  /** Effect text per level (index 1 and 2). */
  text: [string, string, string];
}

/** Module effect numbers, index = level (0 = not built). */
export const MODULE_FX = {
  /** Command: flight actions per turn. */
  actions: [2, 3, 4],
  /** Storage: cargo bay capacity per resource. */
  storageCap: [2, 3, 4],
  /** Science: orange die results (anyone's roll) that give 1 tech. */
  scienceDice: [[], [2], [2, 3]] as number[][],
  /** Production: orange die results (anyone's roll) that give 1 trade good. */
  productionDice: [[], [3], [2, 3]] as number[][],
  /** Loading dock: resources you may buy from the opponent per Trade and Build phase, and the price each. */
  dockUses: [0, 1, 2],
  dockPrice: 3,
  /** Navigation: cards of the chosen sector you may look at and put on top / bottom before the flight. */
  navigationPeek: [0, 2, 3],
} as const;

export const MODULE_DEFS: Record<ModuleId, ModuleDef> = {
  command: { id: "command", name: "Bridge", text: ["", "Up to 3 actions per flight.", "Up to 4 actions per flight."] },
  storage: { id: "storage", name: "Cargo Hold", text: ["", "Store up to 3 of each resource.", "Store up to 4 of each resource."] },
  science: { id: "science", name: "Lab Wing", text: ["", "Any roll of 2: gain 1 tech.", "Any roll of 2 or 3: gain 1 tech."] },
  production: { id: "production", name: "Fabricator", text: ["", "Any roll of 3: gain 1 trade good.", "Any roll of 2 or 3: gain 1 trade good."] },
  dock: { id: "dock", name: "Freight Bay", text: ["", "Once per Trade phase, buy 1 resource from your opponent for 3 credits.", "Twice per Trade phase, buy 1 resource from your opponent for 3 credits."] },
  navigation: { id: "navigation", name: "Star Charts", text: ["", "Before your flight, look at the top 2 cards of the sector and put them on top or bottom in any order.", "Same with the top 3 cards."] },
};

// ---------------------------------------------------------------- factions, planets
/** Four alien factions (cosmetic: shown on trade cards and outposts). */
export const FACTIONS = {
  lumen: { name: "Lumen Scholars", blurb: "pay well for tech from your home" },
  verdani: { name: "Verdani", blurb: "share their fertile worlds with settlers" },
  vey: { name: "Vey Brokers", blurb: "run the outposts and the markets" },
  orrin: { name: "Orrin Concord", blurb: "set the missions and judge who earns the way home" },
} as const;
export type FactionId = keyof typeof FACTIONS;

/** The four target planets for missions (index = planet id). */
export const TARGET_PLANETS = ["Halcyon", "Vesper", "Ondra", "Kethis"] as const;

// ---------------------------------------------------------------- sector cards
export type StackId = "start" | "I" | "II" | "III" | "IV" | "home";
export type PirateDamage = "none" | "booster" | "cannon" | "module";

interface CardBase { id: number; stack: StackId; name: string }
/** Trade planet: buy and/or sell the item shown, as many units as you can store / afford / hold. */
export interface TradeCard extends CardBase { kind: "trade"; faction: FactionId; item: Item; buy: number | null; sell: number | null; station: boolean }
/** Outpost: trade a limited number of units (times), of one item or any resource ("any"). */
export interface OutpostCard extends CardBase { kind: "outpost"; faction: FactionId; item: Item | "any"; price: number; mode: "both" | "buy" | "sell"; times: number; station: boolean }
/** Embassy planet: no trade, but a trade station here shows `friendship` icons. */
export interface EmbassyCard extends CardBase { kind: "embassy"; faction: FactionId; station: true; friendship: number }
/** Colony planet: produces `resource` when the orange die shows `die`. */
export interface ColonyCard extends CardBase { kind: "colony"; resource: Resource; die: number; vp: number }
/** Target planet of missions. */
export interface TargetCard extends CardBase { kind: "target"; planet: number }
export interface AsteroidCard extends CardBase { kind: "asteroid" }
/** Pirate: cannons, fame for beating it, what it destroys when it wins ("none": the flight just ends). */
export interface PirateCard extends CardBase { kind: "pirate"; cannons: number; fame: number; damage: PirateDamage }
export type CardDef = TradeCard | OutpostCard | EmbassyCard | ColonyCard | TargetCard | AsteroidCard | PirateCard;

/** Friendship icons on a trade station (every station shows one; the embassy card shows its own count). */
export const STATION_FRIENDSHIP = 1;

/** Trade planets use the same price to buy and to sell. */
const T = (id: number, stack: StackId, name: string, faction: FactionId, item: Item, price: number, station = false): TradeCard => ({ id, stack, kind: "trade", name, faction, item, buy: price, sell: price, station });
const O = (id: number, stack: StackId, name: string, faction: FactionId, item: Item | "any", price: number, mode: "both" | "buy" | "sell", times: number, station: boolean): OutpostCard => ({ id, stack, kind: "outpost", name, faction, item, price, mode, times, station });
const C = (id: number, stack: StackId, name: string, resource: Resource, die: number, vp = 1): ColonyCard => ({ id, stack, kind: "colony", name, resource, die, vp });
const P = (id: number, stack: StackId, name: string, cannons: number, fame: number, damage: PirateDamage): PirateCard => ({ id, stack, kind: "pirate", name, cannons, fame, damage });
const A = (id: number, stack: StackId, name: string): AsteroidCard => ({ id, stack, kind: "asteroid", name });
const G = (id: number, stack: StackId, planet: number): TargetCard => ({ id, stack, kind: "target", name: TARGET_PLANETS[planet], planet });

/** All 64 sector cards (ids 0..63) followed by the 2 starting colonies (ids 64, 65). */
export const CARDS: readonly CardDef[] = [
  // ---- starting sectors (36, no symbol): 22 trade planets ----
  T(0, "start", "Brindle", "verdani", "food", 1),
  T(1, "start", "Sorrel", "verdani", "food", 2),
  T(2, "start", "Amberleaf", "verdani", "food", 4),
  T(3, "start", "Orchard Moon", "verdani", "food", 3, true),
  T(4, "start", "Ferrox", "vey", "ore", 1),
  T(5, "start", "Cobalt Rise", "vey", "ore", 2),
  T(6, "start", "Basalt Gate", "vey", "ore", 4),
  T(7, "start", "Ironmere", "vey", "ore", 3, true),
  T(8, "start", "Graphis", "vey", "carbon", 1),
  T(9, "start", "Soot Harbor", "vey", "carbon", 2),
  T(10, "start", "Prism Hollow", "vey", "carbon", 4),
  T(11, "start", "Glimmerdeep", "vey", "carbon", 3, true),
  T(12, "start", "Helion Wells", "vey", "fuel", 1),
  T(13, "start", "Vapor Reach", "vey", "fuel", 2),
  T(14, "start", "Pyre Station", "vey", "fuel", 4),
  T(15, "start", "Flarewind", "vey", "fuel", 3, true),
  T(16, "start", "Tinker's Rest", "vey", "goods", 1),
  T(17, "start", "Silk Drift", "vey", "goods", 2),
  T(18, "start", "Curio Market", "vey", "goods", 4),
  T(19, "start", "Gilded Spire", "vey", "goods", 5),
  T(20, "start", "Lantern Bazaar", "vey", "goods", 3, true),
  T(21, "start", "Lumen Archive", "lumen", "tech", 3),
  // 4 target planets
  G(22, "start", 0),
  G(23, "start", 1),
  G(24, "start", 2),
  G(25, "start", 3),
  // 2 outposts (buy 1 resource for 3, once; no trade station)
  O(26, "start", "Concord Depot", "orrin", "any", 3, "buy", 1, false),
  O(27, "start", "Envoy Post", "orrin", "any", 3, "buy", 1, false),
  // 2 pirates (a loss only ends the flight)
  P(28, "start", "Gutter Rats", 2, 1, "none"),
  P(29, "start", "Rust Jackals", 3, 1, "none"),
  // 6 colony planets
  C(30, "start", "Rustfall", "ore", 1),
  C(31, "start", "Anvil Rock", "ore", 2),
  C(32, "start", "Greenhollow", "food", 1),
  C(33, "start", "Tidebloom", "food", 3),
  C(34, "start", "Cindervale", "carbon", 2),
  C(35, "start", "Gaslight", "fuel", 3),
  // ---- reserve I (7) ----
  O(36, "I", "Concord Exchange", "orrin", "any", 3, "buy", 1, true),
  O(37, "I", "Verdani Grove", "verdani", "tech", 4, "sell", 1, true),
  P(38, "I", "Scrap Wolves", 2, 1, "none"),
  P(39, "I", "Void Hounds", 3, 1, "none"),
  P(40, "I", "Static Fang", 4, 1, "none"),
  A(41, "I", "Shard Belt"),
  A(42, "I", "Drift Field"),
  // ---- reserve II (7) ----
  O(43, "II", "Lumen Relay", "lumen", "tech", 2, "buy", 1, true),
  C(44, "II", "Meadow Prime", "food", 2),
  C(45, "II", "Ashen Fields", "carbon", 3),
  P(46, "II", "Black Comet", 4, 1, "booster"),
  P(47, "II", "Hollow Crown", 5, 1, "booster"),
  A(48, "II", "Rubble Ring"),
  A(49, "II", "Ice Scatter"),
  // ---- reserve III (7) ----
  O(50, "III", "Vey Exchange", "vey", "any", 3, "sell", 2, true),
  { id: 51, stack: "III", kind: "embassy", name: "Harmony", faction: "orrin", station: true, friendship: 2 },
  C(52, "III", "Quarry Nine", "ore", 3),
  C(53, "III", "Flarepoint", "fuel", 2),
  P(54, "III", "Night Lancers", 5, 1, "booster"),
  P(55, "III", "Iron Talon", 6, 2, "booster"),
  A(56, "III", "Glass Storm"),
  // ---- reserve IV (7) ----
  P(57, "IV", "Star Reaver", 6, 2, "module"),
  P(58, "IV", "Ghost Armada", 7, 3, "module"),
  A(59, "IV", "Cinder Cloud"),
  A(60, "IV", "Maelstrom"),
  A(61, "IV", "Ash Veil"),
  A(62, "IV", "Grinder"),
  A(63, "IV", "Dead Reach"),
  // ---- starting colonies (seat 0, seat 1) ----
  C(64, "home", "Cinder Reach", "fuel", 1),
  C(65, "home", "Pale Harbor", "carbon", 1),
];

/** Number of sector cards (the starting colonies come after them in CARDS). */
export const SECTOR_CARD_COUNT = 64;
/** Starting colony card id for each seat. */
export const STARTING_COLONY: readonly number[] = [64, 65];
/** Order of the reserve stacks from the top of the reserve deck down. */
export const RESERVE_ORDER: readonly StackId[] = ["I", "II", "III", "IV"];

// ---------------------------------------------------------------- missions
/** One-time: credits, items, `choice` resources of the player's choice. Ongoing: vp, friendship, fame. */
export interface Reward { credits?: number; items?: Partial<Record<Item, number>>; choice?: number; vp?: number; friendship?: number; fame?: number }
export interface MissionDef { id: number; planet: number; cost: Cost; reward: Reward }

/** Missions 1-15. Planets: 0 Halcyon, 1 Vesper, 2 Ondra, 3 Kethis. */
export const MISSIONS: readonly MissionDef[] = [
  { id: 1, planet: 1, cost: { carbon: 1, credits: 5 }, reward: { vp: 1 } },
  { id: 2, planet: 3, cost: { fuel: 1, ore: 1, credits: 2 }, reward: { vp: 1 } },
  { id: 3, planet: 2, cost: { food: 1, credits: 5 }, reward: { vp: 1 } },
  { id: 4, planet: 1, cost: { fuel: 1, carbon: 1, credits: 2 }, reward: { vp: 1 } },
  { id: 5, planet: 2, cost: { goods: 2, credits: 2 }, reward: { vp: 1 } },
  { id: 6, planet: 3, cost: { tech: 2, credits: 2 }, reward: { vp: 1 } },
  { id: 7, planet: 0, cost: { goods: 1, tech: 1, credits: 2 }, reward: { vp: 1 } },
  { id: 8, planet: 0, cost: { ore: 1, credits: 5 }, reward: { vp: 1 } },
  { id: 9, planet: 3, cost: { credits: 7 }, reward: { vp: 1 } },
  { id: 10, planet: 2, cost: { ore: 2, credits: 2 }, reward: { choice: 1, friendship: 1 } },
  { id: 11, planet: 1, cost: { food: 2, credits: 2 }, reward: { choice: 1, friendship: 1 } },
  { id: 12, planet: 0, cost: { carbon: 2, credits: 2 }, reward: { choice: 1, friendship: 1 } },
  { id: 13, planet: 2, cost: { ore: 2, tech: 1 }, reward: { credits: 7, fame: 1 } },
  { id: 14, planet: 1, cost: { carbon: 1, tech: 2 }, reward: { credits: 7, fame: 1 } },
  { id: 15, planet: 0, cost: { food: 2, tech: 1 }, reward: { credits: 7, fame: 1 } },
];

/** Special cards (1 VP each), given to the player with the most icons (at least SPECIAL_MIN; ties: nobody). */
export const SPECIAL_CARDS = {
  friend: { name: "Envoy of the Stars", icon: "friendship" },
  hero: { name: "Hero of the Spaceways", icon: "fame" },
} as const;

/** Player emblems (cosmetic), one per seat. */
export const EMBLEMS = ["Ember", "Frost"] as const;

export function cardDef(id: number): CardDef {
  const c = CARDS[id];
  if (!c || c.id !== id) throw new Error(`bad card id ${id}`);
  return c;
}

export function missionDef(id: number): MissionDef {
  const m = MISSIONS[id - 1];
  if (!m || m.id !== id) throw new Error(`bad mission id ${id}`);
  return m;
}
