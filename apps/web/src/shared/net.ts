
export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL || "http://localhost:8787").replace(/\/+$/, "");
export const WS_URL = SERVER_URL.replace(/^http/, "ws");

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(SERVER_URL + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 404 ? "Not found" : `Server error (${res.status})`);
  return (await res.json()) as T;
}

export type ConnStatus = "connecting" | "open" | "closed";

/** Reconnecting JSON WebSocket. `path` is the worker route, e.g. `/api/rooms/CODE/ws`; `hello` is sent on every (re)open. */
export class Connection<In = unknown, Out = unknown> {
  status: ConnStatus = "connecting";
  private ws: WebSocket | null = null;
  private attempt = 0;
  private closedByUs = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private path: string,
    private hello: () => Out,
    private onMsg: (m: In) => void,
    private onStatus: (s: ConnStatus) => void,
  ) {
    this.open();
  }

  private setStatus(s: ConnStatus) { this.status = s; this.onStatus(s); }

  private open() {
    this.setStatus("connecting");
    let ws: WebSocket;
    try { ws = new WebSocket(WS_URL + this.path); }
    catch { this.scheduleRetry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus("open");
      this.send(this.hello());
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ t: "ping" } as Out), 25_000);
    };
    ws.onmessage = (ev) => {
      try { this.onMsg(JSON.parse(String(ev.data)) as In); } catch (err) { console.error("bad message", err); }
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

  send(m: Out): boolean {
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
