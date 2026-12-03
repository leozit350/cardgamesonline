import {
  CLIENT_BOT_BUDGET_MS, apply as applyAction, botDelayMs, chooseBotAction, newGame, rematch as createRematch, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/beetle-craps-engine";
import { BotRunner } from "../../../shared/botRunner";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

const BOT_NAMES = ["Amara", "Bruno", "Cleo", "Dara", "Emil", "Farah", "Goran", "Hana", "Iris", "Jovan"];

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
  private runner = new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;

  constructor(public level: BotLevel, public numPlayers: PlayerCount) {
    super();
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    this.seats = [{ seat: 0, kind: "human", name: getName(), connected: true }];
    for (let i = 1; i < numPlayers; i++) this.seats.push({ seat: i, kind: "bot", name: "Bot " + names[i - 1], connected: true, botLevel: level });
    this.startGame();
  }

  private startGame() {
    const r = this.state && this.state.phase === "gameOver" ? createRematch(this.state) : newGame({ numPlayers: this.numPlayers, seed: (Math.random() * 2 ** 32) >>> 0 });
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
      const seat = s.turn;
      const delay = botDelayMs(this.lastEvents, this.lastActorBot);
      if (this.level === "hard" || this.level === "inhuman") {
        // Compute off the main thread, in parallel with the animation delay; apply at max(done, delay).
        const version = s.version;
        const level = this.level;
        const until = Date.now() + delay;
        this.runner.choose(viewFor(s, seat), level, CLIENT_BOT_BUDGET_MS[level]).then((action) => {
          const wait = Math.max(0, until - Date.now());
          this.after(wait, () => {
            if (this.state.version !== version || this.state.phase === "gameOver" || this.state.turn !== seat) return;
            try { this.apply(seat, action); } catch (e) { console.error("bot failed", e); }
          });
        }).catch(() => {
          // Worker failed: fall back to a cheap move so the game never stalls.
          this.after(Math.max(0, until - Date.now()), () => {
            if (this.state.version === version) this.botAct(seat, "normal");
          });
        });
        return;
      }
      this.after(delay, () => this.botAct(seat));
    }
  }

  private botAct(seat: number, level: BotLevel = this.level) {
    const s = this.state;
    if (s.phase === "gameOver" || s.turn !== seat) return;
    try {
      this.apply(seat, chooseBotAction(viewFor(s, seat), level));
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

  rematch() {
    if (this.state.phase !== "gameOver") return;
    this.startGame();
  }

  dispose() { this.disposed = true; this.runner.dispose(); this.timers.forEach(clearTimeout); this.timers.clear(); }
}
