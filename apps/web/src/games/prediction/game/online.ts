import type { Action, BotLevel, ClientMsg, PlayerCount, PlayerView, RoomInfo, SeatInfo, ServerMsg } from "@cgo/prediction-engine";
import { CLIENT_BOT_BUDGET_MS } from "@cgo/prediction-engine";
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
  private runner = new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
  private botJob = 0;
  private latestVersion = -1;

  constructor(public code: string) {
    super();
    this.conn = new Connection<ServerMsg, ClientMsg>(`/api/prediction/rooms/${encodeURIComponent(code)}/ws`, () => ({ t: "hello", playerId: getPlayerId(), name: getName(), canBot: true }), (m) => this.onMsg(m), (s) => {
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
        this.view = m.view;
        this.latestVersion = Math.max(this.latestVersion, m.view.version);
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
      case "botTurn":
        this.runBot(m);
        return; // never touches the player's own view or queue
      case "chat":
      case "pong":
        return;
    }
    this.emit();
  }

  /** Server delegated a hard/inhuman bot seat: compute its move here and send it back after the animation delay. */
  private runBot(m: Extract<ServerMsg, { t: "botTurn" }>) {
    const job = ++this.botJob;
    const receivedAt = Date.now();
    const version = m.view.version;
    this.latestVersion = Math.max(this.latestVersion, version);
    const level = m.level === "inhuman" ? "inhuman" : "hard";
    this.runner.choose(m.view, m.level, CLIENT_BOT_BUDGET_MS[level]).then(async (action) => {
      const wait = receivedAt + m.delayMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (job !== this.botJob || this.latestVersion > version) return; // stale
      this.conn.send({ t: "botAction", seat: m.seat, action, version });
    }).catch(() => { /* the server's fallback timer plays the move */ });
  }

  sit(seat: number) { this.conn.send({ t: "sit", seat }); }
  stand() { this.conn.send({ t: "stand" }); }
  config(botLevel: BotLevel) { this.conn.send({ t: "config", botLevel }); }
  setPlayers(numPlayers: PlayerCount) { this.conn.send({ t: "config", numPlayers }); }
  continueWithout(seat: number) { this.conn.send({ t: "continueWithout", seat }); }
  seatLevel(seat: number, level: BotLevel) { this.conn.send({ t: "seatLevel", seat, level }); }
  get botLevel(): BotLevel | "mixed" | undefined {
    const r = this.room;
    if (!r) return undefined;
    if (r.isPublic) return r.botLevel;
    const ls = new Set(r.seats.filter((s) => s.kind === "bot" && s.botLevel).map((s) => s.botLevel));
    return ls.size > 1 ? "mixed" : (r.botLevel ?? [...ls][0]);
  }
  get setSeatLevel(): ((seat: number, l: BotLevel) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (s: number, l: BotLevel) => this.seatLevel(s, l) : undefined;
  }
  get setLevel(): ((l: BotLevel) => void) | undefined {
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (l: BotLevel) => this.config(l) : undefined;
  }
  reclaim() { this.conn.send({ t: "reclaim" }); }
  stillHere() { this.conn.send({ t: "stillHere" }); }
  start() { this.conn.send({ t: "start" }); }
  send(action: Action) { return this.conn.send({ t: "action", action, version: this.view?.version ?? 0 }); }
  nextRound() { this.conn.send({ t: "nextRound" }); }
  rematch() { this.conn.send({ t: "rematch" }); }
  dispose() { this.botJob++; this.runner.dispose(); this.conn.close(); }
}
