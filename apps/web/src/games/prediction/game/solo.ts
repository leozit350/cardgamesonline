import {
  apply as applyAction, botDelayMs, chooseBotAction, newGame, nextRound as startNextRound, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/prediction-engine";
import { CLIENT_BOT_BUDGET_MS } from "@cgo/prediction-engine";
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
  /** Auto-advance countdown deadline for the results screen (ms epoch). */
  nextRoundAt: number | null = null;
  state!: GameState;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;
  private runner = new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));

  /** Level of every seat (index 0 = the human, unused). */
  levels: BotLevel[];

  constructor(levels: BotLevel | BotLevel[], public numPlayers: PlayerCount) {
    super();
    this.levels = Array.from({ length: numPlayers }, (_, i) => (Array.isArray(levels) ? levels[i - 1] : levels) ?? "normal");
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    this.seats = [{ seat: 0, kind: "human", name: getName(), connected: true }];
    for (let i = 1; i < numPlayers; i++) this.seats.push({ seat: i, kind: "bot", name: "Bot " + names[i - 1], connected: true, botLevel: this.levels[i] });
    this.startGame();
  }

  private startGame() {
    const r = newGame({ numPlayers: this.numPlayers, seed: (Math.random() * 2 ** 32) >>> 0 });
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

  get botLevel(): BotLevel | "mixed" {
    const ls = new Set(this.levels.slice(1));
    return ls.size > 1 ? "mixed" : (this.levels[1] ?? "normal");
  }
  /** "All bots". */
  setLevel = (l: BotLevel) => {
    this.levels = this.levels.map(() => l);
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };
  setSeatLevel = (seat: number, l: BotLevel) => {
    if (seat < 1 || seat >= this.numPlayers) return;
    this.levels[seat] = l;
    this.seats = this.seats.map((s) => (s.seat === seat ? { ...s, botLevel: l } : s));
    this.emit();
  };

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
  }

  private schedule() {
    const s = this.state;
    if ((s.phase === "play" || s.phase === "bet") && s.turn !== 0) {
      const seat = s.turn;
      const delay = botDelayMs(this.lastEvents, this.lastActorBot);
      const lv = this.levels[seat];
      if (lv === "hard" || lv === "inhuman") this.strongBot(seat, delay);
      else this.after(delay, () => this.botAct(seat));
    } else if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + 20000;
      this.after(20000, () => this.nextRound());
      this.emit();
    }
  }

  /** hard/inhuman: search in a Web Worker while the move animation delay runs; apply at max(done, delay). */
  private strongBot(seat: number, delay: number) {
    const s = this.state;
    const version = s.version;
    const level = this.levels[seat];
    const started = Date.now();
    this.runner.choose(viewFor(s, seat), level, CLIENT_BOT_BUDGET_MS[level as "hard" | "inhuman"]).then(
      (action) => this.after(Math.max(0, started + delay - Date.now()), () => {
        if (this.state.version !== version) return;
        try { this.apply(seat, action); } catch (e) { console.error("bot failed", e); }
      }),
      () => this.after(Math.max(0, started + delay - Date.now()), () => { if (this.state.version === version) this.botAct(seat); }),
    );
  }

  private botAct(seat: number) {
    const s = this.state;
    if (!((s.phase === "play" || s.phase === "bet") && s.turn === seat)) return;
    try {
      this.apply(seat, chooseBotAction(viewFor(s, seat), this.levels[seat] === "inhuman" ? "hard" : this.levels[seat]));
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

  dispose() { this.disposed = true; this.runner.dispose(); this.timers.forEach(clearTimeout); this.timers.clear(); }
}
