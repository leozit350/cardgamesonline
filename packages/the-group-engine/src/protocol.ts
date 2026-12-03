// WebSocket protocol between the web client and the The Group Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, Mode, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type SeatKind = "human" | "bot";
export type BotLevelName = "easy" | "normal" | "hard" | "inhuman";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string; // display name (bots get generated names)
  connected: boolean; // humans only; bots always true
  botLevel?: BotLevelName;
  /** Humans only. "active": connected; "away": connected but AFK past the timeout; "disconnected": socket closed. */
  status?: "active" | "away" | "disconnected";
  /** Humans only, private rooms: absent past the timeout, so others may press "Continue without them" (continueWithout). */
  absent?: boolean;
  /** Only on the seat that is on the clock and connected: ms until it counts as AFK (relative to when this message was sent). */
  afkInMs?: number;
}

/** Mission settings chosen by the host (lobby only). */
export interface MissionConfig {
  mode: Mode;
  /** Campaign: first mission 1..30. */
  mission: number;
  /** Free play: total task difficulty of the offer (1..numPlayers*5). */
  targetDifficulty: number;
}

export interface RoomInfo {
  code: string; // 5-char room code, uppercase, no ambiguous chars (no 0/O/1/I)
  isPublic: boolean; // public rooms are eligible for quick play
  numPlayers: PlayerCount;
  botLevel?: BotLevelName; // private rooms only: room-wide level for every bot seat (public rooms: random per bot, hidden, field omitted)
  mission: MissionConfig;
  hostId: string | null; // playerId of host (private rooms); null for public
  status: "lobby" | "playing";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string; canBot?: boolean } // first message after connecting
  | { t: "sit"; seat: number } // lobby only: take an empty/bot seat
  | { t: "stand" } // give seat back to a bot
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: BotLevelName; mode?: Mode; mission?: number; targetDifficulty?: number } // host, lobby only except botLevel (at least one field)
  | { t: "seatLevel"; seat: number; level: BotLevelName } // host, private rooms: set one bot seat's level (lobby or mid-game)
  | { t: "continueWithout"; seat: number } // private rooms: a seated human hands an absent player's seat to a bot
  | { t: "reclaim" } // take back the seat a bot took over (AFK or disconnect)
  | { t: "stillHere" } // on the clock: resets the AFK takeover timer
  | { t: "start" } // host, lobby only; empty seats are filled by bots
  | { t: "action"; action: Action; version: number } // version = PlayerView.version the client saw (communicate may come from any seat)
  | { t: "nextMission"; newTasks?: boolean } // any seated human may advance after missionEnd (also auto after timeout); retries a failed mission (same tasks unless newTasks)
  | { t: "nextMission"; mode: Mode; mission?: number; targetDifficulty?: number } // host of a private room: abandon the current mission (any time after the start) and deal a chosen one
  | { t: "botAction"; seat: number; action: Action; version: number } // answer to botTurn: the action chosen for a delegated bot seat
  | { t: "chat"; text: string }
  | { t: "ping" };

export type ServerMsg =
  | { t: "welcome"; you: { playerId: string; seat: number | null }; room: RoomInfo }
  | { t: "room"; room: RoomInfo; youSeat: number | null; youCanReclaim?: boolean } // youSeat = recipient's seat (null = spectator)
  | { t: "state"; view: PlayerView; events: GameEvent[] } // events that led to this view (may be empty on resync)
  | { t: "error"; code: string; message: string }
  | { t: "botTurn"; seat: number; level: BotLevelName; view: PlayerView; delayMs: number } // compute this bot seat's move (hard/inhuman) and answer with botAction after delayMs
  | { t: "chat"; from: string; text: string; at: number }
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/the-group/quickplay   -> { code }   find a public room with a bot seat or create one;
 *                                body {fresh: true, numPlayers?, botLevel?, mode?, mission?, targetDifficulty?} always creates a new public bot-filled game
 *  GET  /api/the-group/lobby       -> { joinable, playersOnline }
 *  POST /api/the-group/rooms       body { isPublic: boolean, numPlayers, mode?, mission?, targetDifficulty? } -> { code }
 *  GET  /api/the-group/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/the-group/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
