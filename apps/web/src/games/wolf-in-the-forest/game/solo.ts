import {
  apply as applyAction, botDelayMs, chooseBotAction, newGame, nextRound as startNextRound, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerView, type SeatInfo,
} from "@cgo/wolf-in-the-forest-engine";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

const BOT_NAMES = ["Amara", "Bruno", "Cleo", "Dara", "Emil", "Farah", "Goran", "Hana"];

export class SoloGame extends Emitter implements GameController {
  readonly kind = "solo" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  seats: SeatInfo[] = [];
  lastError: string | null = null;
  connected = true;
  /** Auto-advance countdown deadline for the results screen (ms epoch). */
  nextRoundAt: number | null = null;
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
    this.nextRoundAt = null;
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
    if (s.phase === "play" && s.turn !== 0) {
      const seat = s.turn;
      this.after(botDelayMs(this.lastEvents, this.lastActorBot), () => this.botAct(seat));
    } else if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + 12000;
      this.after(12000, () => this.nextRound());
      this.emit();
    }
  }

  private botAct(seat: number) {
    const s = this.state;
    if (!(s.phase === "play" && s.turn === seat)) return;
    try {
      this.apply(seat, chooseBotAction(viewFor(s, seat), this.level, Math.random, { budgetMs: 12 }));
    } catch (e) { console.error("bot failed", e); }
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
