// WebSocket protocol between the web client and the Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type SeatKind = "human" | "bot";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string; // display name (bots get generated names, e.g. "Bot Pip")
  connected: boolean; // humans only; bots always true
  botLevel?: "easy" | "normal" | "hard";
}

export interface RoomInfo {
  code: string; // 5-char room code, uppercase, no ambiguous chars (no 0/O/1/I)
  isPublic: boolean; // public rooms are eligible for quick play
  numPlayers: PlayerCount;
  hostId: string | null; // playerId of host (private rooms); null for public
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string } // first message after connecting
  | { t: "sit"; seat: number } // lobby only: take an empty/bot seat
  | { t: "stand" } // give seat back to a bot
  | { t: "config"; numPlayers: PlayerCount } // host, lobby only
  | { t: "start" } // host, lobby only; empty seats are filled by bots
  | { t: "action"; action: Action; version: number } // version = PlayerView.version the client saw
  | { t: "nextRound" } // any seated human may advance after roundEnd (also auto after timeout)
  | { t: "rematch" } // after gameOver
  | { t: "chat"; text: string }
  | { t: "ping" };

export type ServerMsg =
  | { t: "welcome"; you: { playerId: string; seat: number | null }; room: RoomInfo }
  | { t: "room"; room: RoomInfo; youSeat: number | null } // seat/status changes; youSeat = recipient's seat (null = spectator)
  | { t: "state"; view: PlayerView; events: GameEvent[] } // events that led to this view (may be empty on resync)
  | { t: "error"; code: string; message: string }
  | { t: "chat"; from: string; text: string; at: number }
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/quickplay   -> { code }   find a public room with a bot seat or create one;
 *                                body {fresh: true, numPlayers?} always creates a new public bot-filled game
 *  POST /api/rooms       body { isPublic: boolean, numPlayers } -> { code }
 *  GET  /api/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
