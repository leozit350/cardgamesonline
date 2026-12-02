import type { PlayerCount } from "@pnp/engine";
import type { Action, PlayerView, RoomInfo, SeatInfo, ServerMsg } from "@pnp/engine";
import { Connection, getPlayerId } from "../net";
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
  private conn: Connection;

  constructor(public code: string) {
    super();
    this.conn = new Connection(code, (m) => this.onMsg(m), (s) => {
      this.connected = s === "open";
      this.emit();
    });
  }

  get seats(): SeatInfo[] { return this.room?.seats ?? []; }
  get isHost(): boolean { return !!this.room && this.room.hostId === getPlayerId(); }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case "welcome":
        this.room = m.room;
        this.mySeat = m.you.seat;
        break;
      case "room":
        this.room = m.room;
        this.mySeat = m.youSeat;
        break;
      case "state":
        this.view = m.view;
        if (m.view.viewer !== null) this.mySeat = m.view.viewer;
        this.queue.push({ view: m.view, events: m.events });
        break;
      case "error":
        this.lastError = m.message;
        setTimeout(() => { if (this.lastError === m.message) { this.lastError = null; this.emit(); } }, 4000);
        break;
      case "chat":
        this.chat.push({ from: m.from, text: m.text, at: m.at });
        this.unread++;
        if (this.chat.length > 200) this.chat.shift();
        break;
      case "pong":
        return;
    }
    this.emit();
  }

  sit(seat: number) { this.conn.send({ t: "sit", seat }); }
  stand() { this.conn.send({ t: "stand" }); }
  config(numPlayers: PlayerCount) { this.conn.send({ t: "config", numPlayers }); }
  start() { this.conn.send({ t: "start" }); }
  send(action: Action) {
    return this.conn.send({ t: "action", action, version: this.view?.version ?? 0 });
  }
  nextRound() { this.conn.send({ t: "nextRound" }); }
  rematch() { this.conn.send({ t: "rematch" }); }
  sendChat(text: string) { if (text.trim()) this.conn.send({ t: "chat", text: text.trim().slice(0, 300) }); }
  markRead() { if (this.unread) { this.unread = 0; this.emit(); } }
  dispose() { this.conn.close(); }
}
