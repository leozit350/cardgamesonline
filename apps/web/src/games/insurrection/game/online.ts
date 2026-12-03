import { CLIENT_BOT_BUDGET_MS, clientBudgetMs, type Action, type BotLevel, type ClientMsg, type PlayerCount, type PlayerView, type RoomInfo, type SeatInfo, type ServerMsg } from "@cgo/insurrection-engine";
import { BotRunner } from "../../../shared/botRunner";
import { Connection } from "../../../shared/net";
import { getName, getPlayerId } from "../../../shared/playerId";
import { Emitter, type GameController, type Update } from "./controller";

export class OnlineGame extends Emitter implements GameController {
  readonly kind = "online" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  room: RoomInfo | null = null;
  mySeat: number | null = null;
  lastError: string | null = null;
  connected = false;
  /** A bot holds the seat this player left (AFK takeover): they can take it back. */
  canReclaim = false;
  /** When the last room message arrived (afkInMs is relative to it). */
  roomAt = 0;
  private conn: Connection<ServerMsg, ClientMsg>;
  /** Computes hard / inhuman bot moves the server delegates to this browser. */
  private runner = new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
  private latestVersion = -1;
  private botJob = 0;
  private disposed = false;

  constructor(public code: string) {
    super();
    this.conn = new Connection<ServerMsg, ClientMsg>(`/api/insurrection/rooms/${encodeURIComponent(code)}/ws`, () => ({ t: "hello", playerId: getPlayerId(), name: getName(), canBot: true }), (m) => this.onMsg(m), (s) => {
      this.connected = s === "open";
      this.emit();
    });
  }

  get seats(): SeatInfo[] { return this.room?.seats ?? []; }
  get isHost(): boolean { return !!this.room && this.room.hostId === getPlayerId(); }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case "welcome":
        this.roomAt = Date.now();
        this.room = m.room;
        this.mySeat = m.you.seat;
        break;
      case "room":
        this.room = m.room;
        this.mySeat = m.youSeat;
        this.canReclaim = !!m.youCanReclaim;
        this.roomAt = Date.now();
        break;
      case "state":
        this.latestVersion = m.view.version;
        this.view = m.view;
        if (m.view.viewer !== null) this.mySeat = m.view.viewer;
        this.queue.push({ view: m.view, events: m.events, at: Date.now(), windowInMs: m.windowInMs });
        break;
      case "error":
        // A stale action is simply dropped: the server resends the current state right after.
        if (m.code !== "stale") {
          this.lastError = m.message;
          setTimeout(() => { if (this.lastError === m.message) { this.lastError = null; this.emit(); } }, 4000);
        }
        break;
      case "botTurn":
        this.onBotTurn(m);
        return; // never touches the player's own view or UI
      case "chat":
      case "pong":
        return;
    }
    this.emit();
  }

  private onBotTurn(m: Extract<ServerMsg, { t: "botTurn" }>) {
    const job = ++this.botJob;
    const receivedAt = Date.now();
    const version = m.view.version;
    this.latestVersion = Math.max(this.latestVersion, version);
    const budget = m.level === "hard" || m.level === "inhuman" ? clientBudgetMs(m.level, m.view.phase) : CLIENT_BOT_BUDGET_MS.hard;
    this.runner.choose(m.view, m.level, budget).then((action) => {
      if (this.disposed || job !== this.botJob || this.latestVersion !== version) return;
      const wait = Math.max(0, receivedAt + m.delayMs - Date.now());
      setTimeout(() => {
        if (this.disposed || job !== this.botJob || this.latestVersion !== version) return;
        this.conn.send({ t: "botAction", seat: m.seat, action, version });
      }, wait);
    }, () => { /* the server's fallback plays the move */ });
  }

  sit(seat: number) { this.conn.send({ t: "sit", seat }); }
  stand() { this.conn.send({ t: "stand" }); }
  config(botLevel: BotLevel) { this.conn.send({ t: "config", botLevel }); }
  setPlayers(numPlayers: PlayerCount) { this.conn.send({ t: "config", numPlayers }); }
  continueWithout(seat: number) { this.conn.send({ t: "continueWithout", seat }); }
  get botLevel(): BotLevel | undefined {
    if (!this.room || this.room.isPublic) return undefined;
    const ls = this.room.seats.filter((x) => x.kind === "bot" && x.botLevel).map((x) => x.botLevel!);
    return ls.length === 0 ? this.room.botLevel : ls.every((l) => l === ls[0]) ? ls[0] : undefined;
  }
  get mixedLevels(): boolean { return !!this.room && !this.room.isPublic && this.botLevel === undefined; }
  seatLevel(seat: number, level: BotLevel) { this.conn.send({ t: "seatLevel", seat, level }); }
  get setSeatLevel(): ((seat: number, l: BotLevel) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (seat, l) => this.seatLevel(seat, l) : undefined;
  }
  get setLevel(): ((l: BotLevel) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (l: BotLevel) => this.config(l) : undefined;
  }
  reclaim() { this.conn.send({ t: "reclaim" }); }
  stillHere() { this.conn.send({ t: "stillHere" }); }
  start() { this.conn.send({ t: "start" }); }
  send(action: Action) { return this.conn.send({ t: "action", action, version: this.view?.version ?? 0 }); }
  rematch() { this.conn.send({ t: "rematch" }); }
  dispose() { this.disposed = true; this.runner.dispose(); this.conn.close(); }
}
