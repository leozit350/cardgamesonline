import { MAX_PLAYERS, MIN_PLAYERS } from "@pnp/engine";
import type { GameEntry } from "../hub/types";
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
];

export const findGame = (id: string | undefined): GameEntry | undefined => GAMES.find((g) => g.id === id);
