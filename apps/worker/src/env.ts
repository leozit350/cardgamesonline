import type { Lobby } from "./lobby";
import type { Room } from "./room";

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  LOBBY: DurableObjectNamespace<Lobby>;
  ALLOWED_ORIGINS?: string;
  /** Optional test overrides (milliseconds, as strings). */
  TAKEOVER_MS?: string;
  ADVANCE_MS?: string;
  AUTOSTART_MS?: string;
  AFK_MS?: string;
  AFK_FLIP_MS?: string;
}
