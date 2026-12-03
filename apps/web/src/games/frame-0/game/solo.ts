import {
  CLIENT_BOT_BUDGET_MS, DELEGATED_LEVELS, apply as applyAction, botDelayMs, chooseBotAction, newGame, nextRound as startNextRound, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/frame-0-engine";
import { getName } from "../../../shared/playerId";
import { BotRunner } from "../../../shared/botRunner";
import { Emitter, type GameController, type Update } from "./controller";

const makeRunner = () => new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));

const BOT_NAMES = ["Pip", "Juno", "Moss", "Clove", "Fig", "Wren", "Sol", "Tansy"];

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
  private runner: BotRunner<PlayerView, Action, BotLevel> | null = null;

  constructor(public numPlayers: PlayerCount, levels: BotLevel[]) {
    super();
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    this.seats = Array.from({ length: numPlayers }, (_, i) => i === 0
      ? { seat: 0, kind: "human" as const, name: getName(), connected: true }
      : { seat: i, kind: "bot" as const, name: "Bot " + names[i], connected: true, botLevel: levels[i - 1] ?? "normal" });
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

  private levelOf(seat: number): BotLevel { return this.seats[seat]?.botLevel ?? "normal"; }
  get botLevel(): BotLevel | undefined {
    const ls = this.seats.filter((s) => s.kind === "bot").map((s) => s.botLevel!);
    return ls.every((l) => l === ls[0]) ? ls[0] : undefined;
  }
  get mixedLevels() { return this.botLevel === undefined; }
  setLevel = (l: BotLevel) => {
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };
  setSeatLevel = (seat: number, l: BotLevel) => {
    this.seats = this.seats.map((s) => (s.seat === seat && s.kind === "bot" ? { ...s, botLevel: l } : s));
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
      const delay = botDelayMs(this.lastEvents, this.lastActorBot);
      if (DELEGATED_LEVELS.includes(this.levelOf(seat))) this.botActAsync(seat, delay);
      else this.after(delay, () => this.botAct(seat));
    } else if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + 9000;
      this.after(9000, () => this.nextRound());
      this.emit();
    }
  }

  /** Hard / inhuman: compute off the main thread in parallel with the animation delay, apply at max(done, delay). */
  private botActAsync(seat: number, delay: number) {
    const version = this.state.version;
    const level = this.levelOf(seat);
    const view = viewFor(this.state, seat);
    const started = Date.now();
    this.runner ??= makeRunner();
    const fail = () => chooseBotAction(view, "normal");
    this.runner.choose(view, level, CLIENT_BOT_BUDGET_MS[level as "hard" | "inhuman"]).catch(() => (this.disposed ? null : fail())).then((action) => {
      if (this.disposed || !action) return;
      this.after(Math.max(0, delay - (Date.now() - started)), () => {
        const s = this.state;
        if (!(s.phase === "play" && s.turn === seat && s.version === version)) return;
        try { this.apply(seat, action); } catch (e) { console.error("bot failed", e); }
      });
    });
  }

  private botAct(seat: number) {
    const s = this.state;
    if (!(s.phase === "play" && s.turn === seat)) return;
    try {
      this.apply(seat, chooseBotAction(viewFor(s, seat), this.levelOf(seat)));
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

  dispose() { this.disposed = true; this.runner?.dispose(); this.runner = null; this.timers.forEach(clearTimeout); this.timers.clear(); }
}
