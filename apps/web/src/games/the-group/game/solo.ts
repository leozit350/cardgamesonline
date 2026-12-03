import {
  apply as applyAction, botDelayMs, chooseBotAction, CLIENT_BOT_BUDGET_MS, newGame, nextMission as startNext, pendingBotCommunication, seatsToAct, viewFor,
  type Action, type BotLevelName, type GameEvent, type GameState, type Mode, type PlayerCount, type PlayerView, type SeatInfo,
} from "@cgo/the-group-engine";
import { getName } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";
import { loadProgress, saveProgress } from "./progress";
import { makeBotRunner } from "./botClient";

const BOT_NAMES = ["Amara", "Bruno", "Cleo", "Dara", "Emil", "Farah", "Goran", "Hana", "Iris", "Jonas"];
export const NEXT_MS = 12000;

export interface SoloOpts { n: PlayerCount; levels: BotLevelName[]; mode: Mode; mission: number; target: number }

export class SoloGame extends Emitter implements GameController {
  readonly kind = "solo" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  seats: SeatInfo[] = [];
  lastError: string | null = null;
  connected = true;
  nextAt: number | null = null;
  state!: GameState;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private lastEvents: GameEvent[] = [];
  private lastActorBot = false;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private runner = makeBotRunner();

  constructor(public opts: SoloOpts) {
    super();
    const pool = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    this.seats = Array.from({ length: opts.n }, (_, i) => (i === 0
      ? { seat: 0, kind: "human" as const, name: getName(), connected: true }
      : { seat: i, kind: "bot" as const, name: pool[i - 1], connected: true, botLevel: opts.levels[i - 1] ?? "normal" }));
    const r = newGame({ numPlayers: opts.n, seed: (Math.random() * 2 ** 32) >>> 0, mode: opts.mode, mission: opts.mission, targetDifficulty: opts.target });
    this.state = r.state;
    this.publish(r.events);
  }

  private publish(events: GameEvent[]) {
    const view = viewFor(this.state, 0);
    this.lastEvents = events;
    this.view = view;
    this.queue.push({ view, events });
    this.nextAt = null;
    for (const e of events) {
      if (e.type === "missionEnd" && e.success && this.opts.mode === "campaign") saveProgress(this.opts.n, Math.min(30, e.mission + 1));
    }
    this.emit();
    this.schedule();
  }

  private levelOf(seat: number): BotLevelName { return this.seats[seat]?.botLevel ?? "normal"; }
  get botLevel(): BotLevelName | undefined {
    const ls = this.seats.filter((s) => s.kind === "bot").map((s) => s.botLevel!);
    return ls.every((l) => l === ls[0]) ? ls[0] : undefined;
  }
  get mixedLevels() { return this.botLevel === undefined; }
  setSeatLevel = (seat: number, l: BotLevelName) => {
    this.seats = this.seats.map((s) => (s.seat === seat && s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };
  setLevel = (l: BotLevelName) => {
    this.seats = this.seats.map((s) => (s.kind === "bot" ? { ...s, botLevel: l } : s));
    this.emit();
  };

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
    return t;
  }

  /** The next bot that has something to do, or -1. */
  private nextBot(): number {
    return seatsToAct(this.state).find((i) => i > 0) ?? -1;
  }

  private schedule() {
    const s = this.state;
    if (this.botTimer) { clearTimeout(this.botTimer); this.timers.delete(this.botTimer); this.botTimer = null; }
    if (this.endTimer) { clearTimeout(this.endTimer); this.timers.delete(this.endTimer); this.endTimer = null; }
    if (s.phase === "missionEnd") {
      this.nextAt = Date.now() + NEXT_MS;
      this.endTimer = this.after(NEXT_MS, () => this.nextMission());
      this.emit();
      return;
    }
    // bots may communicate between tricks, whoever leads
    const comm = pendingBotCommunication(this.state, (i) => (i > 0 ? this.levelOf(i) : null));
    if (comm) {
      const version = s.version;
      this.botTimer = this.after(botDelayMs(this.lastEvents, this.lastActorBot), () => {
        if (this.disposed || this.state.version !== version) return;
        try { this.apply(comm.seat, comm.action); } catch (e) { console.error("bot communication failed", e); }
      });
      return;
    }
    const seat = this.nextBot();
    if (seat < 0) return;
    const delay = (s.phase === "signal" && s.signal?.step === "pass") || s.phase === "predict" ? 350 : botDelayMs(this.lastEvents, this.lastActorBot);
    const level = this.levelOf(seat);
    if (level === "hard" || level === "inhuman") {
      // think in a worker while the animation plays; act when both are done
      const version = s.version;
      const started = Date.now();
      this.runner.choose(viewFor(s, seat), level, CLIENT_BOT_BUDGET_MS[level]).then(
        (action) => this.after(Math.max(0, delay - (Date.now() - started)), () => this.botAct(seat, version, action)),
        () => this.after(Math.max(0, delay - (Date.now() - started)), () => this.botAct(seat, version, null)),
      );
      return;
    }
    this.botTimer = this.after(delay, () => this.botAct(seat, s.version, null));
  }

  private botAct(seat: number, version: number, chosen: Action | null) {
    if (this.disposed || this.state.version !== version || this.nextBot() !== seat) return;
    try {
      this.apply(seat, chosen ?? chooseBotAction(viewFor(this.state, seat), this.levelOf(seat) === "easy" ? "easy" : "normal"));
    } catch (e) {
      console.error("bot failed", e);
      try { this.apply(seat, chooseBotAction(viewFor(this.state, seat), "normal")); } catch { /* ignore */ }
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

  /** Abandon the current mission and deal a chosen one (versions stay monotonic so stale bot work is dropped). */
  startMission = (mode: Mode, mission: number, target: number) => {
    this.opts = { ...this.opts, mode, mission, target };
    const r = newGame({ numPlayers: this.opts.n, seed: (Math.random() * 2 ** 32) >>> 0, mode, mission, targetDifficulty: target });
    r.state.version = this.state.version + 1;
    this.state = r.state;
    this.lastActorBot = false;
    this.publish(r.events);
  };
  get maxMission() { return Math.max(loadProgress(this.opts.n), this.state.mission); }

  nextMission(newTasks = false) {
    if (this.state.phase !== "missionEnd") return;
    const r = startNext(this.state, { newTasks });
    this.state = r.state;
    this.lastActorBot = false;
    this.publish(r.events);
  }

  dispose() { this.disposed = true; this.runner.dispose(); this.timers.forEach(clearTimeout); this.timers.clear(); }
}
