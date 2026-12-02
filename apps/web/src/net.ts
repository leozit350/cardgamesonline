import type { BotLevel, ClientMsg, PlayerCount, RoomInfo, ServerMsg } from "@pnp/engine";
import { lsGet, lsSet } from "./storage";

export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL || "http://localhost:8787").replace(/\/+$/, "");
const WS_URL = SERVER_URL.replace(/^http/, "ws");

function uuid(): string {
  try { return crypto.randomUUID(); } catch {
    return "p-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

let cachedId: string | null = null;
export function getPlayerId(): string {
  if (cachedId) return cachedId;
  let id = lsGet("pnp.playerId");
  if (!id) { id = uuid(); lsSet("pnp.playerId", id); }
  cachedId = id;
  return id;
}

export function getName(): string {
  let n = lsGet("pnp.name");
  if (!n) {
    n = "Guest " + Math.floor(100 + Math.random() * 900);
    lsSet("pnp.name", n);
  }
  return n;
}
export function setName(n: string): void { lsSet("pnp.name", n.trim().slice(0, 20)); }

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(SERVER_URL + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 404 ? "Room not found" : `Server error (${res.status})`);
  return (await res.json()) as T;
}

export const quickPlay = () => api<{ code: string }>("/api/quickplay", { playerId: getPlayerId() });
export const quickStartNew = (numPlayers: PlayerCount, botLevel: BotLevel = "normal") =>
  api<{ code: string }>("/api/quickplay", { playerId: getPlayerId(), fresh: true, numPlayers, botLevel });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>("/api/lobby");
export const createRoom = (isPublic: boolean, numPlayers: PlayerCount) =>
  api<{ code: string }>("/api/rooms", { playerId: getPlayerId(), isPublic, numPlayers });
export const getRoom = (code: string) => api<RoomInfo>(`/api/rooms/${encodeURIComponent(code)}`);

export type ConnStatus = "connecting" | "open" | "closed";

export class Connection {
  status: ConnStatus = "connecting";
  private ws: WebSocket | null = null;
  private attempt = 0;
  private closedByUs = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private code: string,
    private onMsg: (m: ServerMsg) => void,
    private onStatus: (s: ConnStatus) => void,
  ) {
    this.open();
  }

  private setStatus(s: ConnStatus) { this.status = s; this.onStatus(s); }

  private open() {
    this.setStatus("connecting");
    let ws: WebSocket;
    try { ws = new WebSocket(`${WS_URL}/api/rooms/${encodeURIComponent(this.code)}/ws`); }
    catch { this.scheduleRetry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus("open");
      this.send({ t: "hello", playerId: getPlayerId(), name: getName() });
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ t: "ping" }), 25_000);
    };
    ws.onmessage = (ev) => {
      try { this.onMsg(JSON.parse(String(ev.data)) as ServerMsg); } catch (err) { console.error("bad message", err); }
    };
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (this.ws === ws) this.ws = null;
      if (!this.closedByUs) { this.setStatus("closed"); this.scheduleRetry(); }
    };
    ws.onerror = () => { try { ws.close(); } catch { /* */ } };
  }

  private scheduleRetry() {
    if (this.closedByUs) return;
    const delay = Math.min(10_000, 500 * 2 ** this.attempt) + Math.random() * 300;
    this.attempt++;
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  send(m: ClientMsg): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(m)); return true; }
    return false;
  }

  close() {
    this.closedByUs = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    try { this.ws?.close(); } catch { /* */ }
  }
}
