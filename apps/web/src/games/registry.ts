import { MAX_PLAYERS, MIN_PLAYERS } from "@pnp/engine";
import type { GameEntry } from "../hub/types";
import { MAX_PLAYERS as F0_MAX, MIN_PLAYERS as F0_MIN } from "@cgo/frame-0-engine";
import { Thumb as Frame0Thumb } from "./frame-0/Thumb";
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
];

export const findGame = (id: string | undefined): GameEntry | undefined => GAMES.find((g) => g.id === id);
