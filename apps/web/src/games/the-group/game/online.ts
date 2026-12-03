import type { Action, BotLevelName, ClientMsg, Mode, PlayerCount, PlayerView, RoomInfo, SeatInfo, ServerMsg } from "@cgo/the-group-engine";
import { Connection } from "../../../shared/net";
import { getName, getPlayerId } from "../../../shared/playerId";
import { CLIENT_BOT_BUDGET_MS } from "@cgo/the-group-engine";
import { makeBotRunner } from "./botClient";
import { Emitter, type GameController, type Update } from "./controller";

export class OnlineGame extends Emitter implements GameController {
  readonly kind = "online" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  room: RoomInfo | null = null;
  mySeat: number | null = null;
  lastError: string | null = null;
  connected = false;
  nextAt: number | null = null;
  /** A bot holds the seat this player left (AFK takeover): they can take it back. */
  canReclaim = false;
  /** When the last room message arrived (afkInMs is relative to it). */
  roomAt = 0;
  private runner = makeBotRunner();
  private disposed = false;
  /** Version of the newest botTurn / state seen: older bot results are dropped. */
  private botGen = 0;
  private latestVersion = -1;
  private conn: Connection<ServerMsg, ClientMsg>;

  constructor(public code: string) {
    super();
    this.conn = new Connection<ServerMsg, ClientMsg>(`/api/the-group/rooms/${encodeURIComponent(code)}/ws`, () => ({ t: "hello", playerId: getPlayerId(), name: getName(), canBot: true }), (m) => this.onMsg(m), (s) => {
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
      case "botTurn":
        this.botTurn(m);
        return;
      case "state":
        this.latestVersion = Math.max(this.latestVersion, m.view.version);
        this.view = m.view;
        if (m.view.viewer !== null) this.mySeat = m.view.viewer;
        this.queue.push({ view: m.view, events: m.events });
        break;
      case "error":
        // A stale action is simply dropped: the server resends the current state right after.
        if (m.code !== "stale") {
          this.lastError = m.message;
          setTimeout(() => { if (this.lastError === m.message) { this.lastError = null; this.emit(); } }, 4000);
        }
        break;
      case "chat":
      case "pong":
        return;
    }
    this.emit();
  }

  /** The server delegates a hard/inhuman bot seat to this browser; never touches the player's own view. */
  private botTurn(m: Extract<ServerMsg, { t: "botTurn" }>) {
    const gen = ++this.botGen;
    const at = Date.now() + m.delayMs;
    this.runner.choose(m.view, m.level, CLIENT_BOT_BUDGET_MS[m.level as "hard" | "inhuman"] ?? 100).then((action) => {
      setTimeout(() => {
        if (this.disposed || gen !== this.botGen || this.latestVersion > m.view.version) return;
        this.conn.send({ t: "botAction", seat: m.seat, action, version: m.view.version });
      }, Math.max(0, at - Date.now()));
    }, () => { /* the server's fallback timer covers failures */ });
  }

  sit(seat: number) { this.conn.send({ t: "sit", seat }); }
  stand() { this.conn.send({ t: "stand" }); }
  config(c: { numPlayers?: PlayerCount; botLevel?: BotLevelName; mode?: Mode; mission?: number; targetDifficulty?: number }) { this.conn.send({ t: "config", ...c }); }
  continueWithout(seat: number) { this.conn.send({ t: "continueWithout", seat }); }
  get botLevel(): BotLevelName | undefined {
    if (!this.room || this.room.isPublic) return undefined;
    const ls = this.room.seats.filter((x) => x.kind === "bot" && x.botLevel).map((x) => x.botLevel!);
    return ls.length === 0 ? this.room.botLevel : ls.every((l) => l === ls[0]) ? ls[0] : undefined;
  }
  get mixedLevels(): boolean { return !!this.room && !this.room.isPublic && this.botLevel === undefined; }
  seatLevel(seat: number, level: BotLevelName) { this.conn.send({ t: "seatLevel", seat, level }); }
  get setSeatLevel(): ((seat: number, l: BotLevelName) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (seat, l) => this.seatLevel(seat, l) : undefined;
  }
  get setLevel(): ((l: BotLevelName) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (l: BotLevelName) => this.config({ botLevel: l }) : undefined;
  }
  reclaim() { this.conn.send({ t: "reclaim" }); }
  stillHere() { this.conn.send({ t: "stillHere" }); }
  start() { this.conn.send({ t: "start" }); }
  send(action: Action) { return this.conn.send({ t: "action", action, version: this.view?.version ?? 0 }); }
  get startMission(): ((mode: Mode, mission: number, target: number) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null && this.room.status === "playing"
      ? (mode, mission, target) => this.conn.send({ t: "nextMission", mode, ...(mode === "campaign" ? { mission } : { targetDifficulty: target }) })
      : undefined;
  }
  nextMission(newTasks = false) { this.conn.send({ t: "nextMission", ...(newTasks ? { newTasks: true } : {}) }); }
  dispose() { this.disposed = true; this.runner.dispose(); this.conn.close(); }
}
