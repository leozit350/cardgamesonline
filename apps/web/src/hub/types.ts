import type { ComponentType } from "preact";

/** Props every game's entry component receives from the router. */
export interface GameProps {
  /** Route segments after `#/<id>`, e.g. ["room", "ABCD"]. */
  path: string[];
  query: URLSearchParams;
}

/** One game in the hub. Add an entry in games/registry.ts to ship a new game. */
export interface GameEntry {
  /** URL slug: the game lives at `#/<id>/...`. Also the worker's `/api/<id>/...` prefix for new games. */
  id: string;
  name: string;
  /** One-line description for the hub card. */
  tagline: string;
  /** Optional credit line, e.g. the published game whose rules this recreates. */
  credit?: string;
  /** Player range label, built from the game's own constants, e.g. "2–5 players". */
  players: string;
  /** The game's home route, e.g. "#/pick-and-play". */
  route: string;
  /** Small illustration for the hub card (keep it light: it is bundled into the hub chunk). */
  Thumb: ComponentType;
  /** Key of this game in the `games` object returned by GET /api/stats. */
  statsKey: string;
  /** Dynamic import of the game's UI; its default export gets GameProps. Keeps each game a separate chunk. */
  load: () => Promise<{ default: ComponentType<GameProps> }>;
}

export interface GameStats { playersOnline: number; joinable: number }
export interface StatsResponse { games: Record<string, GameStats | undefined> }
