import {
  WINDOW_MS, animationMs, clientBudgetMs, apply as applyAction, botDelayMs, chooseBotAction, legalActions, newGame, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/insurrection-engine";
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
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private winTimer: ReturnType<typeof setTimeout> | null = null;
  private winStage = -1;
  private winDeadline = 0;
  private disposed = false;
  private runner: BotRunner<PlayerView, Action, BotLevel> | null = null;
  private botJob = 0;
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;
  private lastWasAllow = false;

  constructor(levels: BotLevel[], public numPlayers: PlayerCount) {
    super();
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    this.seats = [{ seat: 0, kind: "human", name: getName(), connected: true }];
    for (let i = 1; i < numPlayers; i++) this.seats.push({ seat: i, kind: "bot", name: "Bot " + names[i - 1], connected: true, botLevel: levels[i - 1] ?? "normal" });
    this.startGame();
  }

  private startGame() {
    const r = newGame({ numPlayers: this.numPlayers, seed: (Math.random() * 2 ** 32) >>> 0 });
    this.state = r.state;
    this.lastActorBot = false;
    this.winStage = -1;
    this.publish(r.events);
  }

  private publish(events: GameEvent[]) {
    const view = viewFor(this.state, 0);
    this.lastEvents = events;
    this.view = view;
    const s = this.state;
    let windowInMs: number | undefined;
    if (s.phase === "window") {
      if (this.winStage !== s.stageVersion) {
        this.winStage = s.stageVersion;
        if (this.winTimer) { clearTimeout(this.winTimer); this.timers.delete(this.winTimer); this.winTimer = null; }
        this.winDeadline = Date.now() + animationMs(events) + WINDOW_MS;
      }
      windowInMs = Math.max(0, this.winDeadline - Date.now());
    }
    this.queue.push({ view, events, at: Date.now(), windowInMs });
    this.emit();
    this.schedule();
  }

  private levelOf(seat: number): BotLevel { return this.seats[seat]?.botLevel ?? "normal"; }
  get botLevel(): BotLevel | undefined {
    const ls = this.seats.filter((s) => s.kind === "bot").map((s) => s.botLevel!);
    return ls.every((l) => l === ls[0]) ? ls[0] : undefined;
  }
  get mixedLevels() { return this.botLevel === undefined; }
  setSeatLevel = (seat: number, l: BotLevel) => {
    this.seats = this.seats.map((s) => (s.seat === seat && s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };
  setLevel = (l: BotLevel) => {
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
    return t;
  }

  private botToAct(): number {
    const s = this.state;
    const bot = (i: number) => i !== 0;
    if (s.phase === "action") return bot(s.turn) ? s.turn : -1;
    if (s.phase === "lose") return s.pending && bot(s.pending.loser!) ? s.pending.loser! : -1;
    if (s.phase === "exchange") return s.pending && bot(s.pending.actor) ? s.pending.actor : -1;
    if (s.phase === "window" && s.pending) {
      const open = s.pending.eligible.filter((i) => !s.pending!.passed.includes(i) && bot(i));
      return open.length ? open[Math.floor(Math.random() * open.length)] : -1;
    }
    return -1;
  }

  private schedule() {
    if (this.botTimer) { clearTimeout(this.botTimer); this.timers.delete(this.botTimer); this.botTimer = null; }
    const s = this.state;
    if (s.phase === "gameOver") return;
    if (s.phase === "window") {
      if (!this.winTimer) {
        const stage = s.stageVersion;
        this.winTimer = this.after(Math.max(0, this.winDeadline - Date.now()), () => {
          this.winTimer = null;
          if (this.state.phase === "window" && this.state.stageVersion === stage) this.applyAndPublish(-1, { type: "windowTimeout" });
        });
      }
    } else if (this.winTimer) { clearTimeout(this.winTimer); this.timers.delete(this.winTimer); this.winTimer = null; }
    const seat = this.botToAct();
    if (seat < 0) return;
    let delay = botDelayMs(this.lastEvents, this.lastActorBot);
    if (s.phase === "window") delay = this.lastWasAllow ? 350 + Math.random() * 450 : delay + Math.random() * 900;
    const level = this.levelOf(seat);
    if (level === "hard" || level === "inhuman") {
      // Strong bots think in a Web Worker, in parallel with the animation delay; the move lands at max(done, delay).
      const job = ++this.botJob;
      const version = s.version;
      this.runner ??= new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
      const view = viewFor(s, seat);
      const done = this.runner.choose(view, level, clientBudgetMs(level, s.phase)).catch(() => legalActions(s, seat)[0]);
      this.botTimer = this.after(delay, () => {
        this.botTimer = null;
        void done.then((a) => {
          if (this.disposed || job !== this.botJob || this.state.version !== version) return;
          this.applyAndPublish(seat, a);
        });
      });
      return;
    }
    this.botTimer = this.after(delay, () => { this.botTimer = null; this.botAct(); });
  }

  private botAct() {
    const seat = this.botToAct();
    if (seat < 0) return;
    const s = this.state;
    let a: Action;
    try { a = chooseBotAction(viewFor(s, seat), this.levelOf(seat)); }
    catch (e) { console.error("bot failed", e); a = legalActions(s, seat)[0]; }
    this.applyAndPublish(seat, a);
  }

  private applyAndPublish(seat: number, action: Action) {
    this.lastActorBot = seat !== 0;
    const r = applyAction(this.state, seat, action);
    this.state = r.state;
    this.lastWasAllow = action.type === "allow";
    this.publish(r.events);
  }

  send(action: Action): boolean {
    try { this.applyAndPublish(0, action); this.lastError = null; return true; }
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

  dispose() { this.disposed = true; this.runner?.dispose(); this.timers.forEach(clearTimeout); this.timers.clear(); }
}
