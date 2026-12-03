// WebSocket protocol between the web client and the Wolf in the Woods Room Durable Object.
// All messages are JSON. Client -> server: ClientMsg. Server -> client: ServerMsg.

import type { Action, GameEvent, PlayerView } from "./types";
import type { PlayerCount } from "./playerCounts";

export type BotLevelName = "easy" | "normal" | "hard" | "inhuman";

export type SeatKind = "human" | "bot";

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

export interface RoomInfo {
  code: string; // 5-char room code, uppercase, no ambiguous chars (no 0/O/1/I)
  isPublic: boolean; // public rooms are eligible for quick play
  numPlayers: PlayerCount;
  botLevel?: BotLevelName; // private rooms only: room-wide level for every bot seat (public rooms: random per bot, hidden, field omitted)
  hostId: string | null; // playerId of host (private rooms); null for public
  status: "lobby" | "playing" | "finished";
  seats: SeatInfo[];
  spectators: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; name: string; canBot?: boolean } // first message after connecting
  | { t: "sit"; seat: number } // lobby only: take an empty/bot seat
  | { t: "stand" } // give seat back to a bot
  | { t: "config"; numPlayers?: PlayerCount; botLevel?: BotLevelName } // host; numPlayers lobby only, botLevel also mid-game in private rooms (at least one field)
  | { t: "continueWithout"; seat: number } // private rooms: a seated human hands an absent player's seat to a bot
  | { t: "reclaim" } // take back the seat a bot took over (AFK or disconnect)
  | { t: "stillHere" } // on the clock: resets the AFK takeover timer
  | { t: "start" } // host, lobby only; empty seats are filled by bots
  | { t: "action"; action: Action; version: number } // version = PlayerView.version the client saw
  | { t: "nextRound" } // any seated human may advance after roundEnd (also auto after timeout)
  | { t: "rematch" } // after gameOver
  | { t: "chat"; text: string }
  | { t: "botAction"; seat: number; action: Action; version: number } // answer to a botTurn (hard / inhuman bots are computed in a player browser)
  | { t: "ping" };

export type ServerMsg =
  | { t: "welcome"; you: { playerId: string; seat: number | null }; room: RoomInfo }
  | { t: "room"; room: RoomInfo; youSeat: number | null; youCanReclaim?: boolean } // youSeat = recipient's seat (null = spectator)
  | { t: "state"; view: PlayerView; events: GameEvent[] } // events that led to this view (may be empty on resync)
  | { t: "error"; code: string; message: string }
  | { t: "chat"; from: string; text: string; at: number }
  | { t: "botTurn"; seat: number; level: BotLevelName; view: PlayerView; delayMs: number } // sent to one connected player: compute this bot seat move and reply with botAction
  | { t: "pong" };

/** HTTP API on the worker (all JSON, CORS-enabled):
 *  POST /api/wolf-in-the-forest/quickplay   -> { code }   find a public room with a bot seat or create one;
 *                                body {fresh: true, numPlayers?, botLevel?} always creates a new public bot-filled game
 *  GET  /api/wolf-in-the-forest/lobby       -> { joinable, playersOnline }
 *  POST /api/wolf-in-the-forest/rooms       body { isPublic: boolean, numPlayers } -> { code }  (numPlayers is always 2)
 *  GET  /api/wolf-in-the-forest/rooms/:code -> RoomInfo (404 if missing)
 *  GET  /api/wolf-in-the-forest/rooms/:code/ws  (WebSocket upgrade)
 */
export const API_VERSION = 1;
