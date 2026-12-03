import type { Action, BotLevelName, Mode, GameEvent, PlayerView, SeatInfo } from "@cgo/the-group-engine";

export interface Update { view: PlayerView; events: GameEvent[] }

/** Common interface the table UI uses; implemented by OnlineGame and SoloGame. */
export interface GameController {
  readonly kind: "online" | "solo";
  /** Latest authoritative view (may be ahead of what the table is animating). */
  view: PlayerView | null;
  /** Updates not yet presented by the table (consumed with shift()). */
  readonly queue: Update[];
  seats: SeatInfo[];
  /** Bot difficulty in use; setLevel is present only when this player may change it now. */
  readonly botLevel?: BotLevelName;
  setLevel?: (l: BotLevelName) => void;
  /** True when the bots do not all share one level (botLevel is then undefined). */
  readonly mixedLevels?: boolean;
  /** Change one bot seat's level; present only when this player may do that now. */
  setSeatLevel?: (seat: number, l: BotLevelName) => void;
  lastError: string | null;
  connected: boolean;
  /** Returns false if the action could not be sent. */
  send(action: Action): boolean;
  /** Start the next mission (or retry a failed one: same tasks unless `newTasks`). */
  nextMission(newTasks?: boolean): void;
  /** Abandon the current mission and deal a chosen one; present only when this player may (solo, or host of a private room). */
  startMission?: (mode: Mode, mission: number, target: number) => void;
  /** Highest campaign mission that may be chosen (solo: furthest reached; online: all). */
  readonly maxMission?: number;
  /** Auto-advance deadline (ms epoch) of the mission end screen, if the controller knows it. */
  nextAt: number | null;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

export class Emitter {
  private subs = new Set<() => void>();
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  protected emit() { for (const f of [...this.subs]) f(); }
}
