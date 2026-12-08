import type { Action, BotLevel, GameEvent, PlayerView, SeatInfo } from "@cgo/ninety-nine-up-engine";

export interface Update { view: PlayerView; events: GameEvent[] }

/** Common interface the table UI uses; implemented by OnlineGame and SoloGame. */
export interface GameController {
  readonly kind: "online" | "solo";
  view: PlayerView | null;
  /** Updates not yet presented by the table (consumed with shift()). */
  readonly queue: Update[];
  seats: SeatInfo[];
  readonly botLevel?: BotLevel;
  setLevel?: (l: BotLevel) => void;
  lastError: string | null;
  connected: boolean;
  send(action: Action): boolean;
  nextRound(): void;
  rematch(): void;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

export class Emitter {
  private subs = new Set<() => void>();
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  protected emit() { for (const f of [...this.subs]) f(); }
}
