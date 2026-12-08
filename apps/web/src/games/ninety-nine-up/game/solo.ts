import {
  apply as applyAction, botDelayMs, chooseBotAction, newGame, nextRound as startNextRound, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type Mode, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/ninety-nine-up-engine";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

const BOT_NAMES = ["Pip", "Juno", "Moss", "Clove", "Fig", "Wren", "Sol", "Tansy", "Otto", "Kiwi"];
export const NEXT_ROUND_MS = 6000;

export class SoloGame extends Emitter implements GameController {
  readonly kind = "solo" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  seats: SeatInfo[] = [];
  lastError: string | null = null;
  connected = true;
  nextRoundAt: number | null = null;
  state!: GameState;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;

  constructor(public numPlayers: PlayerCount, level: BotLevel, public mode: Mode) {
    super();
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    this.seats = Array.from({ length: numPlayers }, (_, i) => i === 0
      ? { seat: 0, kind: "human" as const, name: getName(), connected: true }
      : { seat: i, kind: "bot" as const, name: "Bot " + names[i], connected: true, botLevel: level });
    this.startGame();
  }

  private startGame() {
    const r = newGame({ numPlayers: this.numPlayers, mode: this.mode, seed: (Math.random() * 2 ** 32) >>> 0 });
    this.state = r.state;
    this.lastActorBot = false;
    this.publish(r.events);
  }

  private publish(events: GameEvent[]) {
    const view = viewFor(this.state, 0);
    this.lastEvents = events;
    this.view = view;
    this.queue.push({ view, events });
    this.nextRoundAt = null;
    this.emit();
    this.schedule();
  }

  get botLevel(): BotLevel | undefined { return this.seats.find((s) => s.kind === "bot")?.botLevel; }
  setLevel = (l: BotLevel) => {
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
  }

  private schedule() {
    const s = this.state;
    if (s.phase === "play" && s.turn !== 0) {
      const seat = s.turn, v = s.version;
      this.after(botDelayMs(this.lastEvents, this.lastActorBot), () => {
        const st = this.state;
        if (st.phase !== "play" || st.turn !== seat || st.version !== v) return;
        try { this.apply(seat, chooseBotAction(viewFor(st, seat), this.seats[seat]?.botLevel ?? "normal")); } catch (e) { console.error("bot failed", e); }
      });
    } else if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + NEXT_ROUND_MS;
      this.after(NEXT_ROUND_MS, () => this.nextRound());
      this.emit();
    }
  }

  private apply(seat: number, action: Action) {
    this.lastActorBot = seat !== 0;
    const r = applyAction(this.state, seat, action);
    this.state = r.state;
    this.publish(r.events);
  }

  send(action: Action): boolean {
    try { this.apply(0, action); this.lastError = null; return true; }
    catch (e) {
      this.lastError = e instanceof Error ? e.message : "Illegal move";
      this.emit();
      return false;
    }
  }

  nextRound() {
    if (this.state.phase !== "roundEnd") return;
    const r = startNextRound(this.state);
    this.state = r.state;
    this.lastActorBot = false;
    this.publish(r.events);
  }

  rematch() {
    if (this.state.phase !== "gameOver") return;
    this.startGame();
  }

  dispose() { this.disposed = true; this.timers.forEach(clearTimeout); this.timers.clear(); }
}
