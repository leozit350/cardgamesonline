import type { Lobby } from "./lobby";
import type { Room } from "./room";
import type { Frame0Lobby } from "./frame-0/lobby";
import type { BazaarLobby } from "./bazaar-run/lobby";
import type { BazaarRoom } from "./bazaar-run/room";
import type { GroupLobby } from "./the-group/lobby";
import type { GroupRoom } from "./the-group/room";
import type { WolfLobby } from "./wolf-in-the-forest/lobby";
import type { WolfRoom } from "./wolf-in-the-forest/room";
import type { PredictionLobby } from "./prediction/lobby";
import type { PredictionRoom } from "./prediction/room";
import type { BeetleLobby } from "./beetle-craps/lobby";
import type { BeetleRoom } from "./beetle-craps/room";
import type { InsurrectionLobby } from "./insurrection/lobby";
import type { InsurrectionRoom } from "./insurrection/room";
import type { Frame0Room } from "./frame-0/room";
import type { NinetyNineLobby } from "./ninety-nine-up/lobby";
import type { NinetyNineRoom } from "./ninety-nine-up/room";

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  LOBBY: DurableObjectNamespace<Lobby>;
  FRAME0_ROOM: DurableObjectNamespace<Frame0Room>;
  FRAME0_LOBBY: DurableObjectNamespace<Frame0Lobby>;
  BAZAAR_ROOM: DurableObjectNamespace<BazaarRoom>;
  BAZAAR_LOBBY: DurableObjectNamespace<BazaarLobby>;
  GROUP_ROOM: DurableObjectNamespace<GroupRoom>;
  GROUP_LOBBY: DurableObjectNamespace<GroupLobby>;
  WOLF_ROOM: DurableObjectNamespace<WolfRoom>;
  WOLF_LOBBY: DurableObjectNamespace<WolfLobby>;
  PREDICTION_ROOM: DurableObjectNamespace<PredictionRoom>;
  PREDICTION_LOBBY: DurableObjectNamespace<PredictionLobby>;
  BEETLE_ROOM: DurableObjectNamespace<BeetleRoom>;
  BEETLE_LOBBY: DurableObjectNamespace<BeetleLobby>;
  INSURRECTION_ROOM: DurableObjectNamespace<InsurrectionRoom>;
  INSURRECTION_LOBBY: DurableObjectNamespace<InsurrectionLobby>;
  NN_ROOM: DurableObjectNamespace<NinetyNineRoom>;
  NN_LOBBY: DurableObjectNamespace<NinetyNineLobby>;
  ALLOWED_ORIGINS?: string;
  /** Optional test overrides (milliseconds, as strings). */
  TAKEOVER_MS?: string;
  ADVANCE_MS?: string;
  AUTOSTART_MS?: string;
  AFK_MS?: string;
  AFK_FLIP_MS?: string;
}
