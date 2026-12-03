// WebSocket protocol between the web client and the Insurrection Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type SeatKind = "human" | "bot";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string;
  connected: boolean;
  botLevel?: "easy" | "normal" | "hard";
  /** Humans only. "active": connected; "away": connected but AFK past the timeout; "disconnected": socket closed. */
  status?: "active" | "away" | "disconnected";
  /** Humans only, private rooms: absent past the timeout, so others may press "Continue without them". */
  absent?: boolean;
  /** Only on the seat that is on the clock and connected: ms until it counts as AFK. */
  afkInMs?: number;
}

export interface RoomInfo {
  code: string;
  isPublic: boolean;
  numPlayers: PlayerCount;
  botLevel?: "easy" | "normal" | "hard"; // private rooms only
  hostId: string | null;
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string }
  | { t: "sit"; seat: number }
  | { t: "stand" }
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: "easy" | "normal" | "hard" }
  | { t: "continueWithout"; seat: number }
  | { t: "reclaim" }
  | { t: "stillHere" }
  | { t: "start" }
  | { t: "action"; action: Action; version: number } // version = PlayerView.version the client saw
  | { t: "rematch" }
  | { t: "chat"; text: string }
  | { t: "ping" };

export type ServerMsg =
  | { t: "welcome"; you: { playerId: string; seat: number | null }; room: RoomInfo }
  | { t: "room"; room: RoomInfo; youSeat: number | null; youCanReclaim?: boolean }
  /** windowInMs: when a response window is open, ms left until the server closes it (relative to when this was sent). */
  | { t: "state"; view: PlayerView; events: GameEvent[]; windowInMs?: number }
  | { t: "error"; code: string; message: string }
  | { t: "chat"; from: string; text: string; at: number }
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/insurrection/quickplay   -> { code }; body {fresh: true, numPlayers?, botLevel?} always creates a new public bot-filled game
 *  GET  /api/insurrection/lobby       -> { joinable, playersOnline }
 *  POST /api/insurrection/rooms       body { isPublic, numPlayers, botLevel? } -> { code }  (numPlayers 2..6)
 *  GET  /api/insurrection/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/insurrection/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
