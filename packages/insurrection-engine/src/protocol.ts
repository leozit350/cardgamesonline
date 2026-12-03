// WebSocket protocol between the web client and the Insurrection Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type BotLevelName = "easy" | "normal" | "hard" | "inhuman";

/** Levels the server never computes itself: a connected player's browser does (see "botTurn"). */
export const DELEGATED_LEVELS: readonly BotLevelName[] = ["hard", "inhuman"];

/** Think time (ms) a browser gives each delegated decision. */
export const CLIENT_BOT_BUDGET_MS = { hard: 20, inhuman: 1500 } as const;
/** Response windows close after 8 s and several bots may answer in one, so their answers get a much smaller budget. */
export const CLIENT_WINDOW_BUDGET_MS = { hard: 20, inhuman: 400 } as const;
/** Budget for a decision in `phase` by a delegated level. */
export function clientBudgetMs(level: "hard" | "inhuman", phase: string): number {
  return (phase === "window" ? CLIENT_WINDOW_BUDGET_MS : CLIENT_BOT_BUDGET_MS)[level];
}

export type SeatKind = "human" | "bot";

export interface SeatInfo {
  seat: number;
  kind: SeatKind;
  name: string;
  connected: boolean;
  botLevel?: BotLevelName;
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
  botLevel?: BotLevelName; // private rooms only
  hostId: string | null;
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string; canBot?: boolean }
  | { t: "sit"; seat: number }
  | { t: "stand" }
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: BotLevelName }
  | { t: "seatLevel"; seat: number; level: BotLevelName } // host, private rooms: set one bot seat's level (lobby or mid-game)
  | { t: "continueWithout"; seat: number }
  | { t: "reclaim" }
  | { t: "stillHere" }
  | { t: "start" }
  | { t: "action"; action: Action; version: number } // version = PlayerView.version the client saw
  /** Answer for a bot seat the server delegated to this client ("botTurn"). */
  | { t: "botAction"; seat: number; action: Action; version: number }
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
  /** Server asks a connected client to compute a hard/inhuman bot move; it answers with "botAction" after delayMs. */
  | { t: "botTurn"; seat: number; level: BotLevelName; view: PlayerView; delayMs: number }
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/insurrection/quickplay   -> { code }; body {fresh: true, numPlayers?, botLevel?} always creates a new public bot-filled game
 *  GET  /api/insurrection/lobby       -> { joinable, playersOnline }
 *  POST /api/insurrection/rooms       body { isPublic, numPlayers, botLevel? } -> { code }  (numPlayers 2..6)
 *  GET  /api/insurrection/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/insurrection/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
