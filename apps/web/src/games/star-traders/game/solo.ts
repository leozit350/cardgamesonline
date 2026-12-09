import {
  apply as applyAction, botDelayMs, chooseBotAction, newGame, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerView, type SeatInfo,
} from "@cgo/star-traders-engine";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

const BOT_NAMES = ["Vega", "Orin", "Lyra", "Cass", "Rigel", "Mira", "Talon", "Astra"];

/** Solo game in the browser: the human is seat 0, the bot seat 1. Bots are cheap, so they run on the main thread. */
export class SoloGame extends Emitter implements GameController {
  readonly kind = "solo" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  seats: SeatInfo[] = [];
  lastError: string | null = null;
  connected = true;
  state!: GameState;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;

  constructor(public level: BotLevel) {
    super();
    const bot = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
    this.seats = [
      { seat: 0, kind: "human", name: getName(), connected: true },
      { seat: 1, kind: "bot", name: "Bot " + bot, connected: true, botLevel: level },
    ];
    this.startGame();
  }

  private startGame() {
    const r = newGame({ numPlayers: 2, seed: (Math.random() * 2 ** 32) >>> 0 });
    this.state = r.state;
    this.lastActorBot = false;
    this.publish(r.events);
  }

  private publish(events: GameEvent[]) {
    const view = viewFor(this.state, 0);
    this.lastEvents = events;
    this.view = view;
    this.queue.push({ view, events });
    this.emit();
    this.schedule();
  }

  get botLevel() { return this.level; }
  setLevel = (l: BotLevel) => {
    this.level = l;
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
  }

  private schedule() {
    const s = this.state;
    if (s.phase !== "gameOver" && s.turn !== 0) {
      const v = s.version;
      this.after(botDelayMs(this.lastEvents, this.lastActorBot), () => {
        if (this.state.version !== v) return;
        try { this.apply(1, chooseBotAction(viewFor(this.state, 1), this.level)); }
        catch (e) { console.error("bot failed", e); }
      });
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
      setTimeout(() => { this.lastError = null; this.emit(); }, 4000);
      return false;
    }
  }

  rematch() {
    if (this.state.phase !== "gameOver") return;
    this.startGame();
  }

  dispose() { this.disposed = true; this.timers.forEach(clearTimeout); this.timers.clear(); }
}
