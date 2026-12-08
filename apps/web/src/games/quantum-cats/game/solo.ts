import {
  apply as applyAction, botDelayMs, chooseBotAction, CLIENT_HARD_BUDGET_MS, newGame, nextRound as startNextRound, seatsToAct, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/quantum-cats-engine";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

const BOT_NAMES = ["Amara", "Bruno", "Cleo", "Dara", "Emil", "Farah", "Goran", "Hana", "Ivo", "Juno"];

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
  /** Bot seat with a move already scheduled for this version. */
  private pending: { seat: number; v: number } | null = null;

  constructor(public n: PlayerCount, public level: BotLevel) {
    super();
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    this.seats = [{ seat: 0, kind: "human", name: getName(), connected: true }];
    for (let i = 1; i < n; i++) this.seats.push({ seat: i, kind: "bot", name: "Bot " + names[i], connected: true, botLevel: level });
    this.startGame();
  }

  private startGame() {
    const r = newGame({ numPlayers: this.n, seed: (Math.random() * 2 ** 32) >>> 0 });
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
    if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + 20000;
      const r = this.state.round;
      this.after(20000, () => { if (this.state.phase === "roundEnd" && this.state.round === r) this.nextRound(); });
      this.emit();
      return;
    }
    const seat = seatsToAct(s).find((i) => i !== 0);
    if (seat === undefined) return;
    if (this.pending && this.pending.v === s.version) return;
    this.pending = { seat, v: s.version };
    const delay = botDelayMs(this.lastEvents, this.lastActorBot);
    this.after(delay, () => this.botAct(seat, s.version));
  }

  private botAct(seat: number, v: number) {
    const s = this.state;
    if (s.version !== v || !seatsToAct(s).includes(seat)) { this.schedule(); return; }
    try {
      this.apply(seat, chooseBotAction(viewFor(s, seat), this.level, Math.random, { budgetMs: CLIENT_HARD_BUDGET_MS }));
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
