// Shared contracts for Star Traders. Engine, worker and web all build against these types.
import type { BuildKind, Item, ModuleId, PirateDamage, Resource } from "./data";
import type { PlayerCount } from "./playerCounts";

export type Phase = "setup" | "play" | "gameOver";
/**
 * What the seat on the clock has to do.
 * setup: choose starting modules; produce: pick which colony produces; explore: pick a sector;
 * navigate: (Star Charts) order the top cards of the chosen sector;
 * card: act on the revealed card, go on, or end the flight; pirate: pay or fight; reward: pick a
 * resource (after beating a pirate or for a mission reward); damage: pick what a pirate destroys; trade: Trade and Build phase.
 */
export type Step = "setup" | "produce" | "explore" | "navigate" | "card" | "pirate" | "reward" | "damage" | "trade" | "over";

export interface GameConfig {
  numPlayers: PlayerCount;
  seed: number; // deterministic RNG seed (uint32)
  /** Seat that starts (default: random from the seed). */
  startSeat?: number;
}

/** Everything about one player's starship and play area. Shared shape for state and view. */
export interface Ship {
  credits: number;
  res: Record<Resource, number>;
  tech: number;
  hangar: { colony: number; trade: number };
  /** Levels (1 or 2) of the installed boosters / cannons. */
  boosters: number[];
  cannons: number[];
  /** 0 = not built (face down), 1 = level 1 active, 2 = level 2. */
  modules: Record<ModuleId, number>;
  colonies: number[];
  stations: number[];
  /** Completed mission ids. */
  missions: number[];
  /** Defeated pirate card ids. */
  pirates: number[];
}

export interface PlayerState extends Ship {
  setupDone: boolean;
}

/** One card in the current flight path. card = null when it was taken and the reserve deck was empty. */
export interface PathEntry {
  card: number | null;
  /** An action was taken here (or the card came from the reserve deck): no further action. */
  acted: boolean;
  /** Placed from the reserve deck. */
  reserve: boolean;
  /** Missions completed at this card (target planets allow several). */
  missions: number;
}

export interface Flight {
  sector: number;
  path: PathEntry[];
  /** Cards drawn from the sector (pirates included, reserve replacements not). */
  revealed: number;
  speed: number;
  actions: number;
  maxActions: number;
  /** Pirate waiting for pay/fight (hidden from the flyer unless the sensor showed it). */
  pirate: number | null;
  /** Missions that cannot be completed during this flight (just revealed for the same planet). */
  locked: number[];
  /** Star Charts: cards the flyer put on top, still waiting to be drawn (flyer knowledge), next first. */
  planned: number[];
}

export interface Combat {
  pirate: number;
  myBase: number;
  myRoll: number;
  pirateRoll: number;
  win: boolean;
}

export interface DamagePending {
  part: PirateDamage;
  /** booster/cannon: "l1" (remove a level 1) or "l2" (downgrade a level 2); module: module ids. */
  options: string[];
}

export interface GameState {
  config: GameConfig;
  phase: Phase;
  step: Step;
  turn: number;
  startSeat: number;
  /** Completed turns (both players). */
  turnNo: number;
  /** Orange die result of the current turn (null during setup). */
  die: number | null;
  /** Colony card ids eligible to produce for the player on the clock (step "produce"). */
  produceOptions: number[];
  damage: DamagePending | null;
  /** Sector stacks; top of a stack = last element. Hidden information. */
  sectors: number[][];
  /** Cards publicly seen in each sector (flight paths and reserve refills put back), unordered. */
  known: number[][];
  /** Reserve deck; top = last element. Hidden. */
  reserve: number[];
  /** Mission deck; top = last element. Hidden. */
  missionDeck: number[];
  /** Face-up missions (ids). */
  missions: number[];
  /** Owner of each level 2 module (only one exists of each). */
  l2: Record<ModuleId, number | null>;
  players: PlayerState[];
  flight: Flight | null;
  /** Trade stations visited in this Trade and Build phase. */
  visited: number[];
  /** Resources bought from the opponent with the Freight Bay this Trade and Build phase. */
  docked: number;
  /** Why the "reward" step is open. */
  rewardFrom: "pirate" | "mission" | null;
  lastCombat: Combat | null;
  winner: number | null;
  rngState: number;
  version: number;
}

/** n > 0: buy n units; n < 0: sell -n units. */
export interface Deal { item: Item; n: number }

export type Action =
  | { type: "chooseModules"; modules: ModuleId[] }
  | { type: "produce"; colony: number }
  | { type: "explore"; sector: number }
  | { type: "navigate"; top: number[]; bottom: number[] }
  | { type: "dock"; item: Resource }
  | { type: "trade"; deals: Deal[] }
  | { type: "station" }
  | { type: "colonize" }
  | { type: "mission"; mission: number }
  | { type: "next" }
  | { type: "endFlight" }
  | { type: "pay" }
  | { type: "fight" }
  | { type: "reward"; item: Resource }
  | { type: "damage"; target: string }
  | { type: "stationTrade"; card: number; deals: Deal[] }
  | { type: "build"; what: BuildKind; module?: ModuleId }
  | { type: "endTurn" };

export type FlightEndReason = "speed" | "actions" | "pirate" | "voluntary" | "empty";

/** Events are public. Hidden information is omitted. */
export type GameEvent =
  | { type: "start"; startSeat: number }
  | { type: "modulesChosen"; seat: number }
  | { type: "modulesRevealed"; modules: ModuleId[][] }
  | { type: "turnStart"; seat: number; die: number; speed: number; maxActions: number; turnNo: number }
  | { type: "produce"; seat: number; item: Item; source: "colony" | "production" | "science"; colony?: number; lost?: boolean }
  | { type: "explore"; seat: number; sector: number }
  | { type: "navigate"; seat: number; top: number; bottom: number }
  | { type: "dock"; seat: number; from: number; item: Resource; credits: number }
  | { type: "reveal"; seat: number; card: number; index: number }
  | { type: "pirateAppears"; seat: number; index: number }
  | { type: "pay"; seat: number; pirate: number; credits: number }
  | { type: "combat"; seat: number; pirate: number; myBase: number; myRoll: number; pirateRoll: number; win: boolean }
  | { type: "reward"; seat: number; item: Resource; source: "pirate" | "mission" }
  | { type: "damage"; seat: number; part: PirateDamage; target: string }
  | { type: "replace"; seat: number; index: number; card: number | null }
  | { type: "trade"; seat: number; card: number; deals: Deal[]; credits: number; station: boolean }
  | { type: "station"; seat: number; card: number }
  | { type: "colonize"; seat: number; card: number }
  | { type: "mission"; seat: number; mission: number; planet: number; next: number | null }
  | { type: "flightEnd"; seat: number; sector: number; reason: FlightEndReason; refilled: number }
  | { type: "build"; seat: number; what: BuildKind; module?: ModuleId }
  | { type: "special"; card: "friend" | "hero"; holder: number | null }
  | { type: "endTurn"; seat: number }
  | { type: "gameOver"; winner: number | null; vp: number[]; reason: "vp" | "turnLimit" };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export interface SeatView extends Ship {
  seat: number;
  /** Opponent's modules are hidden during setup (all zero) and `modulesHidden` is true. */
  modulesHidden: boolean;
  setupDone: boolean;
  friendship: number;
  fame: number;
  vp: number;
  cap: number;
}

export interface SectorView {
  size: number;
  /** Cards publicly known to be in this sector (unordered). */
  known: number[];
}

export interface FlightView {
  sector: number;
  path: PathEntry[];
  revealed: number;
  speed: number;
  actions: number;
  maxActions: number;
  /** A pirate is waiting for pay / fight. */
  piratePending: boolean;
  /** The waiting pirate's card id, only for the opponent (and the flyer if their sensor saw it). */
  pirate: number | null;
  locked: number[];
  /** Star Charts, flyer only: in step "navigate" the top cards to arrange; later the cards they put on top that are still to come. Next first. */
  peek: number[];
  /** Cards still in the sector stack. */
  left: number;
}

export interface PlayerView {
  viewer: number | null; // null = spectator
  numPlayers: PlayerCount;
  phase: Phase;
  step: Step;
  turn: number;
  startSeat: number;
  turnNo: number;
  die: number | null;
  produceOptions: number[];
  damage: DamagePending | null;
  sectors: SectorView[];
  reserveSize: number;
  missionDeckSize: number;
  missions: number[];
  l2: Record<ModuleId, number | null>;
  seats: SeatView[];
  flight: FlightView | null;
  visited: number[];
  docked: number;
  lastCombat: Combat | null;
  friendHolder: number | null;
  heroHolder: number | null;
  winner: number | null;
  version: number;
}
