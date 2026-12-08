// WebSocket protocol between the web client and the Ninety-Nine Up Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.
// Bots are cheap (well under 1 ms), so the server computes every level itself (no browser delegation).

import type { Action, GameEvent, PlayerView } from "./types";
import type { Mode, PlayerCount } from "./playerCounts";

export type BotLevelName = "easy" | "normal" | "hard";
export const BOT_LEVELS: readonly BotLevelName[] = ["easy", "normal", "hard"];
export const isBotLevel = (l: unknown): l is BotLevelName => l === "easy" || l === "normal" || l === "hard";

export type SeatKind = "human" | "bot";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string;
  connected: boolean;
  botLevel?: BotLevelName;
  status?: "active" | "away" | "disconnected";
  /** Private rooms: absent past the timeout, so others may press "Continue without them". */
  absent?: boolean;
  /** Only on the seat on the clock: ms until it counts as AFK. */
  afkInMs?: number;
}

export interface RoomInfo {
  code: string;
  isPublic: boolean;
  numPlayers: PlayerCount;
  mode: Mode;
  botLevel?: BotLevelName;
  hostId: string | null;
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string }
  | { t: "sit"; seat: number }
  | { t: "stand" }
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: BotLevelName; mode?: Mode } // host; numPlayers/mode lobby only
  | { t: "seatLevel"; seat: number; level: BotLevelName }
  | { t: "continueWithout"; seat: number }
  | { t: "reclaim" }
  | { t: "stillHere" }
  | { t: "start" }
  | { t: "action"; action: Action; version: number }
  | { t: "nextRound" } // tokens mode, after a bust (also automatic after a timeout)
  | { t: "rematch" }
  | { t: "chat"; text: string }
  | { t: "ping" };

export type ServerMsg =
  | { t: "welcome"; you: { playerId: string; seat: number | null }; room: RoomInfo }
  | { t: "room"; room: RoomInfo; youSeat: number | null; youCanReclaim?: boolean }
  | { t: "state"; view: PlayerView; events: GameEvent[] }
  | { t: "error"; code: string; message: string }
  | { t: "chat"; from: string; text: string; at: number }
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/ninety-nine-up/quickplay   -> { code }  (always Tokens mode); body {fresh: true, numPlayers?} creates a new public game
 *  GET  /api/ninety-nine-up/lobby       -> { joinable, playersOnline }
 *  POST /api/ninety-nine-up/rooms       body { isPublic, numPlayers, botLevel?, mode? } -> { code }
 *  GET  /api/ninety-nine-up/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/ninety-nine-up/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
