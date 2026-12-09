import { MAX_PLAYERS, MIN_PLAYERS } from "@pnp/engine";
import type { GameEntry } from "../hub/types";
import { MAX_PLAYERS as BZ_MAX, MIN_PLAYERS as BZ_MIN } from "@cgo/bazaar-run-engine";
import { Thumb as BazaarRunThumb } from "./bazaar-run/Thumb";
import { MAX_PLAYERS as WF_MAX, MIN_PLAYERS as WF_MIN } from "@cgo/wolf-in-the-forest-engine";
import { Thumb as WolfThumb } from "./wolf-in-the-forest/Thumb";
import { MAX_PLAYERS as F0_MAX, MIN_PLAYERS as F0_MIN } from "@cgo/frame-0-engine";
import { Thumb as Frame0Thumb } from "./frame-0/Thumb";
import { MAX_PLAYERS as TG_MAX, MIN_PLAYERS as TG_MIN } from "@cgo/the-group-engine";
import { Thumb as TheGroupThumb } from "./the-group/Thumb";
import { MAX_PLAYERS as PR_MAX, MIN_PLAYERS as PR_MIN } from "@cgo/prediction-engine";
import { Thumb as PredictionThumb } from "./prediction/Thumb";
import { MAX_PLAYERS as BC_MAX, MIN_PLAYERS as BC_MIN } from "@cgo/beetle-craps-engine";
import { Thumb as BeetleThumb } from "./beetle-craps/Thumb";
import { MAX_PLAYERS as IN_MAX, MIN_PLAYERS as IN_MIN } from "@cgo/insurrection-engine";
import { Thumb as InsurrectionThumb } from "./insurrection/Thumb";
import { MAX_PLAYERS as QC_MAX, MIN_PLAYERS as QC_MIN } from "@cgo/quantum-cats-engine";
import { Thumb as QuantumCatsThumb } from "./quantum-cats/Thumb";
import { MAX_PLAYERS as NN_MAX, MIN_PLAYERS as NN_MIN } from "@cgo/ninety-nine-up-engine";
import { Thumb as NinetyNineThumb } from "./ninety-nine-up/Thumb";
import { MAX_PLAYERS as ST_MAX, MIN_PLAYERS as ST_MIN } from "@cgo/star-traders-engine";
import { Thumb as StarTradersThumb } from "./star-traders/Thumb";
import { Thumb as PickAndPlayThumb } from "./pick-and-play/Thumb";

/** All games shown in the hub, in display order. A new game = its folder under games/ + one entry here. */
export const GAMES: GameEntry[] = [
  {
    id: "pick-and-play",
    name: "Pick & Play",
    tagline: "Build the strongest run or set from a hand you can't reorder, or grab a card from someone else's show.",
    credit: "An unofficial fan recreation of the card game SCOUT (Kei Kajino, Oink Games). Not affiliated.",
    players: `${MIN_PLAYERS}–${MAX_PLAYERS} players`,
    route: "#/pick-and-play",
    Thumb: PickAndPlayThumb,
    statsKey: "pick-and-play",
    load: () => import("./pick-and-play"),
  },
  {
    id: "frame-0",
    name: "Frame-0",
    tagline: "Draw, swap, and get all ten frames in order before anyone else.",
    credit: "An unofficial fan recreation of the card game Rack-O. Not affiliated.",
    players: `${F0_MIN}–${F0_MAX} players`,
    route: "#/frame-0",
    Thumb: Frame0Thumb,
    statsKey: "frame-0",
    load: () => import("./frame-0"),
  },
  {
    id: "bazaar-run",
    name: "Bazaar Run",
    tagline: "Trade at the market, herd camels and sell goods before prices drop.",
    credit: "An unofficial fan recreation of the card game Jaipur (Sébastien Pauchon). Not affiliated.",
    players: BZ_MIN === BZ_MAX ? `${BZ_MAX} players` : `${BZ_MIN}–${BZ_MAX} players`,
    route: "#/bazaar-run",
    Thumb: BazaarRunThumb,
    statsKey: "bazaar-run",
    load: () => import("./bazaar-run"),
  },
  {
    id: "the-group",
    name: "The Group",
    tagline: "Win tricks together: every player has tasks, and the team succeeds only if all of them are done.",
    credit: "An unofficial fan recreation of the card game The Crew: Mission Deep Sea (Thomas Sing, KOSMOS). Not affiliated.",
    players: `${TG_MIN}–${TG_MAX} players`,
    route: "#/the-group",
    Thumb: TheGroupThumb,
    statsKey: "the-group",
    load: () => import("./the-group"),
  },
  {
    id: "wolf-in-the-woods",
    name: "The Wolf in the Woods",
    tagline: "A two-player trick-taking duel: win the right number of tricks and bend the rules with sly odd-numbered cards.",
    credit: "An unofficial fan recreation of the card game The Fox in the Forest (Joshua Buergel, Foxtrot Games / Renegade Game Studios). Not affiliated.",
    players: WF_MIN === WF_MAX ? `${WF_MAX} players` : `${WF_MIN}–${WF_MAX} players`,
    route: "#/wolf-in-the-woods",
    Thumb: WolfThumb,
    statsKey: "wolf-in-the-forest",
    load: () => import("./wolf-in-the-forest"),
  },
  {
    id: "prediction",
    name: "Prediction",
    tagline: "Bet on your own tricks by setting cards aside face down, then play to make your prediction come true.",
    credit: "An unofficial fan recreation of the card game Prophecy (IELLO). Not affiliated.",
    players: `${PR_MIN}–${PR_MAX} players`,
    route: "#/prediction",
    Thumb: PredictionThumb,
    statsKey: "prediction",
    load: () => import("./prediction"),
  },
  {
    id: "beetle-craps",
    name: "Beetle Craps",
    tagline: "Pass beetles face down, tell tall tales about them and call out the liars before you collect four of a kind.",
    credit: "An unofficial fan recreation of the card game Cockroach Poker (Jacques Zeimet, Drei Magier Spiele). Not affiliated.",
    players: `${BC_MIN}–${BC_MAX} players`,
    route: "#/beetle-craps",
    Thumb: BeetleThumb,
    statsKey: "beetle-craps",
    load: () => import("./beetle-craps"),
  },
  {
    id: "insurrection",
    name: "Insurrection",
    tagline: "Bluff your way to power in a restless city-state, call out the liars and be the last faction standing.",
    credit: "An unofficial fan recreation of the card game Coup (Rikki Tahta). Not affiliated.",
    players: `${IN_MIN}–${IN_MAX} players`,
    route: "#/insurrection",
    Thumb: InsurrectionThumb,
    statsKey: "insurrection",
    load: () => import("./insurrection"),
  },
  {
    id: "quantum-cats",
    name: "Quantum Cats",
    tagline: "Trick-taking with colourless cards: declare a colour as you play, claim the board, and don't be the one who causes a paradox.",
    credit: "An unofficial fan recreation of the card game Cat in the Box (Muneyuki Yokouchi; Hobby Japan / Bezier Games). Not affiliated.",
    players: `${QC_MIN}–${QC_MAX} players`,
    route: "#/quantum-cats",
    Thumb: QuantumCatsThumb,
    statsKey: "quantum-cats",
    load: () => import("./quantum-cats"),
  },
  {
    id: "ninety-nine-up",
    name: "Ninety-Nine Up",
    tagline: "Push the running total up card by card and never be the one who takes it past 99.",
    credit: "An unofficial fan recreation of the card game O'NO 99 (Mattel). Not affiliated.",
    players: `${NN_MIN}–${NN_MAX} players`,
    route: "#/ninety-nine-up",
    Thumb: NinetyNineThumb,
    statsKey: "ninety-nine-up",
    load: () => import("./ninety-nine-up"),
  },
  {
    id: "star-traders",
    name: "Star Traders",
    tagline: "A two-captain space duel: fly through sectors, trade, found colonies, fight pirates and race to 10 victory points.",
    credit: "An unofficial fan recreation of the card game CATAN – Starfarers Duel (Klaus and Benjamin Teuber, CATAN Studio). Not affiliated.",
    players: ST_MIN === ST_MAX ? `${ST_MAX} players` : `${ST_MIN}–${ST_MAX} players`,
    route: "#/star-traders",
    Thumb: StarTradersThumb,
    statsKey: "star-traders",
    load: () => import("./star-traders"),
  },
];

export const findGame = (id: string | undefined): GameEntry | undefined => GAMES.find((g) => g.id === id);
