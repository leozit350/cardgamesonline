import { MAX_PLAYERS, MIN_PLAYERS } from "@pnp/engine";
import type { GameEntry } from "../hub/types";
import { MAX_PLAYERS as BZ_MAX, MIN_PLAYERS as BZ_MIN } from "@cgo/bazaar-run-engine";
import { Thumb as BazaarRunThumb } from "./bazaar-run/Thumb";
import { MAX_PLAYERS as F0_MAX, MIN_PLAYERS as F0_MIN } from "@cgo/frame-0-engine";
import { Thumb as Frame0Thumb } from "./frame-0/Thumb";
import { MAX_PLAYERS as PR_MAX, MIN_PLAYERS as PR_MIN } from "@cgo/prediction-engine";
import { Thumb as PredictionThumb } from "./prediction/Thumb";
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
];

export const findGame = (id: string | undefined): GameEntry | undefined => GAMES.find((g) => g.id === id);
