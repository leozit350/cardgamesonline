import type { PlayerCount } from "@pnp/engine";
import {
  applyAction, botDelayMs, chooseBotAction, CLIENT_BOT_BUDGET_MS, createGame, startNextRound, viewFor,
  type Action, type BotLevel, type GameEvent, type GameState, type PlayerView, type SeatInfo,
} from "@pnp/engine";
import { getName } from "../../../shared/playerId";
import { makeBotRunner } from "./botRunner";
import { Emitter, type GameController, type Update } from "./controller";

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
  private runner = makeBotRunner();

  constructor(public numPlayers: PlayerCount, levels: BotLevel[]) {
    super();
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    this.seats = Array.from({ length: numPlayers }, (_, i) => i === 0
      ? { seat: 0, kind: "human" as const, name: getName(), connected: true }
      : { seat: i, kind: "bot" as const, name: "Bot " + names[i], connected: true, botLevel: levels[i - 1] ?? "normal" });
    this.startGame();
  }

  private startGame() {
    const r = createGame({ numPlayers: this.numPlayers, seed: (Math.random() * 2 ** 32) >>> 0 });
    this.state = r.state;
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
    if (s.phase === "flip") {
      s.players.forEach((p, seat) => {
        if (seat !== 0 && !p.flipDecided) this.botLater(seat, 250 + seat * 120);
      });
    } else if (s.phase === "play" && s.turn !== 0) {
      const seat = s.turn;
      this.botLater(seat, botDelayMs(this.lastEvents, this.lastActorBot));
    } else if (s.phase === "roundEnd") {
      this.nextRoundAt = Date.now() + 9000;
      this.after(9000, () => this.nextRound());
      this.emit();
    }
  }

  /** Strong levels compute in a Web Worker, started now and applied at max(done, delay). */
  private botLater(seat: number, delay: number) {
    const level = this.levelOf(seat);
    if (level !== "hard" && level !== "inhuman") { this.after(delay, () => this.botAct(seat)); return; }
    const version = this.state.version;
    const due = Date.now() + delay;
    const live = () => !this.disposed && this.levelOf(seat) === level && (this.state.phase === "flip" ? this.state.players[seat].flipDecided === false : this.state.version === version && this.state.phase === "play" && this.state.turn === seat);
    this.runner.choose(viewFor(this.state, seat), level, CLIENT_BOT_BUDGET_MS[level]).then(
      (action) => this.after(Math.max(0, due - Date.now()), () => { if (live()) this.applyBot(seat, action); }),
      () => this.after(Math.max(0, due - Date.now()), () => { if (live()) this.botAct(seat, true); }),
    );
  }

  private applyBot(seat: number, action: Action) {
    try { this.apply(seat, action); } catch (e) { console.error("bot failed", e); this.botAct(seat, true); }
  }

  private botAct(seat: number, cheap = false) {
    const s = this.state;
    if (s.phase === "flip" ? s.players[seat].flipDecided : !(s.phase === "play" && s.turn === seat)) return;
    try {
      const action = chooseBotAction(viewFor(s, seat), cheap && this.levelOf(seat) !== "easy" ? "normal" : this.levelOf(seat));
      this.apply(seat, action);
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
    this.publish(r.events);
  }

  rematch() {
    if (this.state.phase !== "gameOver") return;
    this.startGame();
  }

  dispose() { this.disposed = true; this.runner.dispose(); this.timers.forEach(clearTimeout); this.timers.clear(); }
}
