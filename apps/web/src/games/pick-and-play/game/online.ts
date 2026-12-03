import type { BotLevel, PlayerCount } from "@pnp/engine";
import type { Action, ClientMsg, PlayerView, RoomInfo, SeatInfo, ServerMsg } from "@pnp/engine";
import { Connection } from "../../../shared/net";
import { getName, getPlayerId } from "../../../shared/playerId";
import { CLIENT_BOT_BUDGET_MS } from "@pnp/engine";
import { makeBotRunner } from "./botRunner";
import { Emitter, type ChatLine, type GameController, type Update } from "./controller";

export class OnlineGame extends Emitter implements GameController {
  readonly kind = "online" as const;
  view: PlayerView | null = null;
  readonly queue: Update[] = [];
  room: RoomInfo | null = null;
  mySeat: number | null = null;
  chat: ChatLine[] = [];
  unread = 0;
  lastError: string | null = null;
  connected = false;
  notFound = false;
  /** A bot holds the seat this player left (AFK takeover): they can take it back. */
  canReclaim = false;
  /** When the last room message arrived (afkInMs is relative to it). */
  roomAt = 0;
  private conn: Connection<ServerMsg, ClientMsg>;
  /** A flipHand that bounced off a stale version (bots decide during the flip phase): resent once. */
  private lastFlip: Action | null = null;
  private retryFlip = false;
  private runner = makeBotRunner();
  private botSeq = 0;

  constructor(public code: string) {
    super();
    this.conn = new Connection<ServerMsg, ClientMsg>(`/api/rooms/${encodeURIComponent(code)}/ws`, () => ({ t: "hello", playerId: getPlayerId(), name: getName(), canBot: true }), (m) => this.onMsg(m), (s) => {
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
        if (m.view.viewer !== null) this.mySeat = m.view.viewer;
        this.queue.push({ view: m.view, events: m.events });
        if (this.retryFlip) {
          this.retryFlip = false;
          const me = m.view.viewer;
          if (this.lastFlip && m.view.phase === "flip" && me !== null && !m.view.seats[me].flipDecided) this.conn.send({ t: "action", action: this.lastFlip, version: m.view.version });
        }
        break;
      case "error":
        if (m.code === "stale" && this.lastFlip) { this.retryFlip = true; break; }
        this.lastError = m.message;
        setTimeout(() => { if (this.lastError === m.message) { this.lastError = null; this.emit(); } }, 4000);
        break;
      case "chat":
        this.chat.push({ from: m.from, text: m.text, at: m.at });
        this.unread++;
        if (this.chat.length > 200) this.chat.shift();
        break;
      case "botTurn":
        this.runBotTurn(m);
        return; // never touches the player's own view
      case "pong":
        return;
    }
    this.emit();
  }

  /** The server delegated a hard/inhuman bot move to this browser: compute it, wait for the server's delay, answer. */
  private runBotTurn(m: Extract<ServerMsg, { t: "botTurn" }>) {
    const id = ++this.botSeq;
    const due = Date.now() + m.delayMs;
    const level = m.level;
    if (level !== "hard" && level !== "inhuman") return;
    this.runner.choose(m.view, level, CLIENT_BOT_BUDGET_MS[level]).then((action) => {
      if (id !== this.botSeq || this.disposed) return;
      setTimeout(() => {
        if (id !== this.botSeq || this.disposed || (this.view && this.view.version > m.view.version)) return;
        this.conn.send({ t: "botAction", seat: m.seat, action, version: m.view.version });
      }, Math.max(0, due - Date.now()));
    }, () => { /* the server falls back to a cheap bot */ });
  }

  sit(seat: number) { this.conn.send({ t: "sit", seat }); }
  stand() { this.conn.send({ t: "stand" }); }
  config(numPlayers?: PlayerCount, botLevel?: BotLevel) { this.conn.send({ t: "config", numPlayers, botLevel }); }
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
    return this.room && !this.room.isPublic && this.isHost && this.mySeat !== null ? (l: BotLevel) => this.config(undefined, l) : undefined;
  }
  reclaim() { this.conn.send({ t: "reclaim" }); }
  stillHere() { this.conn.send({ t: "stillHere" }); }
  start() { this.conn.send({ t: "start" }); }
  send(action: Action) {
    this.lastFlip = action.type === "flipHand" ? action : null;
    this.retryFlip = false;
    return this.conn.send({ t: "action", action, version: this.view?.version ?? 0 });
  }
  nextRound() { this.conn.send({ t: "nextRound" }); }
  rematch() { this.conn.send({ t: "rematch" }); }
  sendChat(text: string) { if (text.trim()) this.conn.send({ t: "chat", text: text.trim().slice(0, 300) }); }
  markRead() { if (this.unread) { this.unread = 0; this.emit(); } }
  private disposed = false;
  dispose() { this.disposed = true; this.runner.dispose(); this.conn.close(); }
}
