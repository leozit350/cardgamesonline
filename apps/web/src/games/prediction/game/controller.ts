import type { Action, BotLevel, GameEvent, PlayerView, SeatInfo } from "@cgo/prediction-engine";

export interface Update { view: PlayerView; events: GameEvent[] }
export interface ChatLine { from: string; text: string; at: number }

/** Common interface the table UI uses; implemented by OnlineGame and SoloGame. */
export interface GameController {
  readonly kind: "online" | "solo";
  /** Latest authoritative view (may be ahead of what the table is animating). */
  view: PlayerView | null;
  /** Updates not yet presented by the table (consumed with shift()). */
  readonly queue: Update[];
  seats: SeatInfo[];
  /** Bot difficulty in use; setLevel is present only when this player may change it now. */
  readonly botLevel?: BotLevel | "mixed";
  setLevel?: (l: BotLevel) => void;
  /** Per-bot level (seats[i].botLevel shows the current one); present only when this player may change it now. */
  setSeatLevel?: (seat: number, l: BotLevel) => void;
  lastError: string | null;
  connected: boolean;
  /** Returns false if the action could not be sent. */
  send(action: Action): boolean;
  nextRound(): void;
  rematch(): void;
  /** Subscribe to any change (view, seats, status). */
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

export class Emitter {
  private subs = new Set<() => void>();
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  protected emit() { for (const f of [...this.subs]) f(); }
}
