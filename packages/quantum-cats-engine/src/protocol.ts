// WebSocket protocol between the web client and the Quantum Cats QuantumRoom Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type BotLevelName = "easy" | "normal" | "hard";

export type SeatKind = "human" | "bot";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string;
  connected: boolean; // humans only; bots always true
  botLevel?: BotLevelName;
  /** Humans only. "active": connected; "away": AFK past the timeout; "disconnected": socket closed. */
  status?: "active" | "away" | "disconnected";
  /** Humans only, private rooms: absent past the timeout, so others may press "Continue without them". */
  absent?: boolean;
  /** Only on seats on the clock and connected: ms until it counts as AFK (relative to when this message was sent). */
  afkInMs?: number;
}

export interface RoomInfo {
  code: string;
  isPublic: boolean;
  numPlayers: PlayerCount;
  botLevel?: BotLevelName; // private rooms only
  hostId: string | null;
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string }
  | { t: "sit"; seat: number }
  | { t: "stand" }
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: BotLevelName }
  | { t: "continueWithout"; seat: number }
  | { t: "reclaim" }
  | { t: "stillHere" }
  | { t: "start" }
  | { t: "action"; action: Action; version: number }
  | { t: "nextRound" }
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
 *  POST /api/quantum-cats/quickplay   -> { code }   body {playerId, fresh?, numPlayers?, botLevel?}
 *  GET  /api/quantum-cats/lobby       -> { joinable, playersOnline }
 *  POST /api/quantum-cats/rooms       body { playerId, isPublic, numPlayers (2-5), botLevel? } -> { code }
 *  GET  /api/quantum-cats/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/quantum-cats/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
