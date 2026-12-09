// ============================================================================================
// Star Traders: ALL card and component data lives in this one file.
//
// PLACEHOLDER DATA. The real lists (the 64 sector cards, missions 1-15, the two starting
// colonies, the blue die faces and the module effects) are not known yet. Everything below is
// an invented, roughly balanced set that follows the structure of the rulebook:
//   - 36 cards without a symbol form the 4 starting sectors (9 cards each),
//   - 28 reserve cards in stacks I-IV (7 each, I on top of the reserve deck),
//   - 15 missions for 4 target planets, 2 starting colonies, 6 module types.
// To use real data, edit the tables in this file only (keep the ids contiguous: sector cards
// 0..63, starting colonies right after them). The rules code reads nothing else.
// Names and art are original; none of the original game's names are used.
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
export const MODULES = ["storage", "command", "science", "production", "trade", "sensor"] as const;
export type ModuleId = (typeof MODULES)[number];

export interface ModuleDef {
  id: ModuleId;
  name: string;
  /** Effect text per level (index 1 and 2). */
  text: [string, string, string];
  /** true when the effect is known from the rulebook, false for invented modules / numbers. */
  known: boolean;
}

/** Module effect numbers, index = level (0 = not built). */
export const MODULE_FX = {
  /** Storage: cargo bay capacity per resource. Known from the rulebook. */
  storageCap: [2, 3, 4],
  /** Command: flight actions per turn. Known from the rulebook. */
  actions: [2, 3, 4],
  /** Science: orange die results that give 1 tech. L2 (2 or 3) is from the rulebook example; L1 = 3 is an ASSUMPTION. */
  scienceDice: [[], [3], [2, 3]] as number[][],
  /** Production: orange die results that give 1 trade good. ASSUMPTION (real numbers unknown). */
  productionDice: [[], [1], [1, 2]] as number[][],
  /** Trade (INVENTED module): credits added to every unit you sell, credits off every unit you buy (min price 1). */
  tradeSellBonus: [0, 1, 1],
  tradeBuyDiscount: [0, 0, 1],
  /** Sensor (INVENTED module): upcoming cards of the sector you may look at during your flight. */
  sensorPeek: [0, 1, 2],
} as const;

export const MODULE_DEFS: Record<ModuleId, ModuleDef> = {
  storage: { id: "storage", name: "Cargo Hold", known: true, text: ["", "Store 3 of each resource.", "Store 4 of each resource."] },
  command: { id: "command", name: "Bridge", known: true, text: ["", "3 actions per flight.", "4 actions per flight."] },
  science: { id: "science", name: "Lab Wing", known: false, text: ["", "Gain 1 tech on a 3.", "Gain 1 tech on a 2 or 3."] },
  production: { id: "production", name: "Fabricator", known: false, text: ["", "Gain 1 trade good on a 1.", "Gain 1 trade good on a 1 or 2."] },
  trade: { id: "trade", name: "Trade Office", known: false, text: ["", "Sell every unit for +1 credit.", "Sell for +1 and buy for 1 less."] },
  sensor: { id: "sensor", name: "Sensor Array", known: false, text: ["", "See the next card of your flight.", "See the next two cards of your flight."] },
};

// ---------------------------------------------------------------- factions, planets
/** Four alien factions (cosmetic: shown on trade cards). */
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
export type PirateDamage = "booster" | "cannon" | "module";

interface CardBase { id: number; stack: StackId; name: string }
/** Trade planet: buy and/or sell the item shown, as many units as you can store / afford / hold. */
export interface TradeCard extends CardBase { kind: "trade"; faction: FactionId; item: Item; buy: number | null; sell: number | null; station: boolean }
/** Outpost: trade a limited number of units (times), of one item or any resource ("any"). */
export interface OutpostCard extends CardBase { kind: "outpost"; faction: FactionId; item: Item | "any"; price: number; mode: "both" | "buy" | "sell"; times: number; station: boolean }
/** Colony planet: produces `resource` when the orange die shows `die`. */
export interface ColonyCard extends CardBase { kind: "colony"; resource: Resource; die: number; vp: number }
/** Target planet of missions. */
export interface TargetCard extends CardBase { kind: "target"; planet: number }
export interface AsteroidCard extends CardBase { kind: "asteroid" }
export interface PirateCard extends CardBase { kind: "pirate"; cannons: number; fame: number; damage: PirateDamage }
export type CardDef = TradeCard | OutpostCard | ColonyCard | TargetCard | AsteroidCard | PirateCard;

/** Friendship icons on a trade station (every station shows one). */
export const STATION_FRIENDSHIP = 1;

const T = (id: number, stack: StackId, name: string, faction: FactionId, item: Item, buy: number | null, sell: number | null, station = true): TradeCard => ({ id, stack, kind: "trade", name, faction, item, buy, sell, station });
const O = (id: number, stack: StackId, name: string, item: Item | "any", price: number, mode: "both" | "buy" | "sell", times: number, station = true): OutpostCard => ({ id, stack, kind: "outpost", name, faction: "vey", item, price, mode, times, station });
const C = (id: number, stack: StackId, name: string, resource: Resource, die: number, vp = 1): ColonyCard => ({ id, stack, kind: "colony", name, resource, die, vp });
const P = (id: number, stack: StackId, name: string, cannons: number, fame: number, damage: PirateDamage): PirateCard => ({ id, stack, kind: "pirate", name, cannons, fame, damage });
const A = (id: number, stack: StackId, name: string): AsteroidCard => ({ id, stack, kind: "asteroid", name });
const G = (id: number, stack: StackId, planet: number): TargetCard => ({ id, stack, kind: "target", name: TARGET_PLANETS[planet], planet });

/** All 64 sector cards (ids 0..63) followed by the 2 starting colonies (ids 64, 65). PLACEHOLDER. */
export const CARDS: readonly CardDef[] = [
  // ---- starting sectors (36, no symbol) ----
  T(0, "start", "Ferrox", "verdani", "ore", 3, 2),
  T(1, "start", "Basalt Gate", "vey", "ore", 4, 3),
  T(2, "start", "Helion Wells", "verdani", "fuel", 3, 2),
  T(3, "start", "Pyre Station", "vey", "fuel", 4, 3),
  T(4, "start", "Graphis", "verdani", "carbon", 3, 2),
  T(5, "start", "Soot Harbor", "vey", "carbon", 4, 3),
  T(6, "start", "Orchard Moon", "verdani", "food", 3, 2),
  T(7, "start", "Granary Ring", "vey", "food", 4, 3),
  T(8, "start", "Silk Drift", "vey", "goods", 3, 3),
  T(9, "start", "Curio Market", "vey", "goods", null, 4),
  T(10, "start", "Lumen Archive", "lumen", "tech", 5, 4),
  O(11, "start", "Vey Exchange", "any", 3, "sell", 2),
  O(12, "start", "Supply Depot", "any", 3, "buy", 1),
  O(13, "start", "Waystation", "any", 3, "both", 1),
  O(14, "start", "Data Kiosk", "tech", 4, "sell", 1),
  C(15, "start", "Rustfall", "ore", 1),
  C(16, "start", "Ironmere", "ore", 3),
  C(17, "start", "Vapor Reach", "fuel", 2),
  C(18, "start", "Gaslight", "fuel", 3),
  C(19, "start", "Charwood", "carbon", 1),
  C(20, "start", "Cindervale", "carbon", 2),
  C(21, "start", "Greenhollow", "food", 1),
  C(22, "start", "Tidebloom", "food", 3),
  G(23, "start", 0),
  G(24, "start", 1),
  G(25, "start", 2),
  G(26, "start", 3),
  A(27, "start", "Shard Belt"),
  A(28, "start", "Drift Field"),
  A(29, "start", "Rubble Ring"),
  P(30, "start", "Gutter Rats", 1, 1, "booster"),
  P(31, "start", "Rust Jackals", 1, 1, "cannon"),
  P(32, "start", "Scrap Wolves", 2, 1, "module"),
  P(33, "start", "Void Hounds", 2, 1, "booster"),
  P(34, "start", "Black Comet", 3, 2, "cannon"),
  P(35, "start", "Red Maw", 3, 2, "module"),
  // ---- reserve I (7) ----
  C(36, "I", "Loomworld", "goods", 2),
  C(37, "I", "Quarry Nine", "ore", 2),
  C(38, "I", "Ashen Fields", "carbon", 3),
  T(39, "I", "Harvest Hub", "verdani", "food", 3, 3),
  O(40, "I", "Pawn Station", "any", 4, "sell", 1),
  P(41, "I", "Static Fang", 2, 1, "cannon"),
  A(42, "I", "Ice Scatter"),
  // ---- reserve II (7) ----
  C(43, "II", "Meadow Prime", "food", 2),
  C(44, "II", "Flarepoint", "fuel", 1),
  T(45, "II", "Deepcore", "verdani", "ore", 3, 3),
  O(46, "II", "Lumen Relay", "tech", 4, "buy", 1),
  P(47, "II", "Hollow Crown", 3, 2, "booster"),
  P(48, "II", "Night Lancers", 3, 2, "module"),
  A(49, "II", "Glass Storm"),
  // ---- reserve III (7) ----
  C(50, "III", "Anvil Rock", "ore", 3),
  C(51, "III", "Weaver's Rest", "goods", 1),
  T(52, "III", "Coalsky", "vey", "carbon", 2, 2),
  O(53, "III", "Grand Bazaar", "any", 3, "both", 2),
  P(54, "III", "Iron Talon", 4, 2, "cannon"),
  P(55, "III", "Dread Vane", 4, 2, "booster"),
  A(56, "III", "Cinder Cloud"),
  // ---- reserve IV (7) ----
  C(57, "IV", "Bountiful", "food", 2),
  C(58, "IV", "Stormwell", "fuel", 3),
  T(59, "IV", "Gilded Spire", "vey", "goods", null, 5),
  O(60, "IV", "Brokers' Hall", "any", 4, "sell", 2),
  P(61, "IV", "Star Reaver", 5, 2, "module"),
  P(62, "IV", "Ghost Armada", 5, 2, "cannon"),
  A(63, "IV", "Maelstrom"),
  // ---- starting colonies (one per seat) ----
  C(64, "home", "Cinder Reach", "ore", 2),
  C(65, "home", "Pale Harbor", "ore", 2),
];

/** Number of sector cards (the starting colonies come after them in CARDS). */
export const SECTOR_CARD_COUNT = 64;
/** Starting colony card id for each seat. */
export const STARTING_COLONY: readonly number[] = [64, 65];
/** Order of the reserve stacks from the top of the reserve deck down. */
export const RESERVE_ORDER: readonly StackId[] = ["I", "II", "III", "IV"];

// ---------------------------------------------------------------- missions
export interface Reward { credits?: number; items?: Partial<Record<Item, number>>; vp?: number; friendship?: number; fame?: number }
export interface MissionDef { id: number; planet: number; cost: Cost; reward: Reward }

/** Missions 1-15 (PLACEHOLDER). One-time rewards: credits and items. Ongoing: vp, friendship, fame. */
export const MISSIONS: readonly MissionDef[] = [
  { id: 1, planet: 0, cost: { food: 2 }, reward: { credits: 4, friendship: 1 } },
  { id: 2, planet: 0, cost: { ore: 1, carbon: 1, tech: 1 }, reward: { vp: 1 } },
  { id: 3, planet: 0, cost: { goods: 2, credits: 3 }, reward: { fame: 1, items: { tech: 1 } } },
  { id: 4, planet: 0, cost: { fuel: 2, food: 2, tech: 1 }, reward: { vp: 1, friendship: 1 } },
  { id: 5, planet: 1, cost: { carbon: 2 }, reward: { credits: 5, fame: 1 } },
  { id: 6, planet: 1, cost: { tech: 2 }, reward: { vp: 1 } },
  { id: 7, planet: 1, cost: { ore: 2, fuel: 1 }, reward: { fame: 1, credits: 3 } },
  { id: 8, planet: 1, cost: { goods: 2, food: 1, tech: 1 }, reward: { vp: 1, fame: 1 } },
  { id: 9, planet: 2, cost: { fuel: 2 }, reward: { credits: 4, friendship: 1 } },
  { id: 10, planet: 2, cost: { ore: 1, food: 1, goods: 1 }, reward: { vp: 1 } },
  { id: 11, planet: 2, cost: { carbon: 2, tech: 1 }, reward: { friendship: 1, fame: 1 } },
  { id: 12, planet: 2, cost: { credits: 10 }, reward: { vp: 1 } },
  { id: 13, planet: 3, cost: { ore: 2, tech: 1 }, reward: { credits: 7, fame: 1 } },
  { id: 14, planet: 3, cost: { food: 2, carbon: 1 }, reward: { vp: 1 } },
  { id: 15, planet: 3, cost: { fuel: 1, goods: 1, tech: 2 }, reward: { vp: 1, friendship: 1, fame: 1 } },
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
