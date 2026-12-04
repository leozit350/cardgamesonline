import { DurableObject } from "cloudflare:workers";
import { ANIM_MS, SUPPORTED_PLAYER_COUNTS, WINDOW_MS, ACTION_KINDS, botDelayMs, isPlayerCount, apply as applyAction, chooseBotAction, clientBudgetMs, DELEGATED_LEVELS, newGame as createGame, legalActions, viewFor } from "@cgo/insurrection-engine";
import type { BotLevel, PlayerCount, Action, ApplyResult, ClientMsg, GameEvent, GameState, RoomInfo, SeatInfo, ServerMsg } from "@cgo/insurrection-engine";
import type { Env } from "../env";
import type { LobbySummary } from "./lobby";
import { sanitizeText, validPlayerId } from "../util";

const DEFAULT_TAKEOVER_MS = 45_000;
const DEFAULT_AFK_MS = 90_000;
const DEFAULT_AUTOSTART_MS = 20_000;
const IDLE_MS = 10 * 60_000;
const RESERVE_MS = 30_000;
const MAX_SOCKETS = 40;
const BOT_NAMES = ["Pip", "Juno", "Mox", "Fig", "Nova", "Tilly", "Rex", "Olive", "Zed", "Maple", "Quill", "Bean", "Echo", "Sprout", "Wren", "Dash", "Kiwi", "Otto", "Luna", "Biscuit"];

interface SeatRec {
  kind: "human" | "bot";
  name: string;
  /** Human's id. Kept while a bot holds the seat after a disconnect takeover, so they can reclaim it. */
  playerId: string | null;
  botLevel: BotLevel;
  /** Private rooms: this human passed the away timeout (AFK or disconnected); others may continue without them. */
  away?: boolean;
}
interface Reservation { playerId: string; seat: number; expires: number }
interface Timer { kind: "bot" | "takeover" | "window" | "idle" | "resv" | "autostart" | "afk"; at: number; seat?: number; v?: number }

/** The server closes a response window this long after the client-visible countdown reaches zero. */
const WINDOW_GRACE_MS = 300;

/** Alarms can fire a little before their scheduled time in production; treat timers this close as due. */
const ALARM_SLACK_MS = 50;
interface Meta {
  code: string;
  isPublic: boolean;
  numPlayers: PlayerCount;
  botLevel?: BotLevel;
  hostId: string | null;
  status: "lobby" | "playing" | "finished";
  seats: SeatRec[];
  reservations: Reservation[];
  timers: Timer[];
}
interface Att { hello: boolean; playerId: string; name: string; seat: number | null; canBot?: boolean }

/** Extra time after the delegated decision should be done before the server computes a cheap move itself. */
const BOT_FALLBACK_SLACK_MS = 4000;
const WINDOW_FALLBACK_SLACK_MS = 1500;

export interface InitOpts {
  code: string;
  isPublic: boolean;
  numPlayers: PlayerCount;
  hostId: string | null;
  reservePlayerId: string | null;
  startNow: boolean;
  botLevel?: BotLevel;
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

function parseAction(a: any): Action | null {
  if (!a || typeof a !== "object") return null;
  switch (a.type) {
    case "act": {
      if (typeof a.kind !== "string" || !(ACTION_KINDS as string[]).includes(a.kind)) return null;
      if (a.target === undefined || a.target === null) return { type: "act", kind: a.kind };
      return isInt(a.target, 0, 5) ? { type: "act", kind: a.kind, target: a.target } : null;
    }
    case "challenge":
    case "allow":
      return { type: a.type };
    case "block":
      return isInt(a.role, 0, 4) ? { type: "block", role: a.role } : null;
    case "lose":
      return isInt(a.card, 0, 1) ? { type: "lose", card: a.card } : null;
    case "keep": {
      if (!Array.isArray(a.keep) || a.keep.length < 1 || a.keep.length > 2 || !a.keep.every((x: unknown) => isInt(x, 0, 3))) return null;
      return { type: "keep", keep: a.keep.slice() };
    }
    default:
      return null;
  }
}

export class InsurrectionRoom extends DurableObject<Env> {
  private meta: Meta | null = null;
  private state: GameState | null = null;
  private chatTimes = new Map<string, number[]>();
  private stillTimes = new Map<string, number[]>();
  /** What the clients are animating now; sets how long bots wait (not persisted: falls back to a default beat). */
  private lastEvents: GameEvent[] | null = null;
  private lastActorWasBot = false;
  /** Last applied action was a window answer (allow): bots answer quickly, there is nothing to animate. */
  private lastWasAllow = false;
  /** A human just arrived at a round nobody has played in yet: no bot moves before this time (the deal animation plays first). */
  private dealHoldUntil = 0;
  /** The delegated bot move being computed in a browser (memory only: the fallback bot timer is the persisted safety net). */
  private pendingBot: { seat: number; v: number; pid: string } | null = null;
  private lastDriver: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get<Meta>("meta")) ?? null;
      this.state = (await ctx.storage.get<GameState | null>("state")) ?? null;
    });
  }

  private ms(v: string | undefined, def: number): number {
    const n = Number(v);
    return v !== undefined && Number.isFinite(n) && n >= 0 ? n : def;
  }
  private get takeoverMs() { return this.ms(this.env.TAKEOVER_MS, DEFAULT_TAKEOVER_MS); }
  private get afkMs() { return this.ms(this.env.AFK_MS, DEFAULT_AFK_MS); }
  private get botLevel(): BotLevel { return this.meta?.botLevel ?? "normal"; }
  /** Level for a new bot seat: private rooms use the room's level; public rooms roll a hidden random one. */
  private newBotLevel(): BotLevel {
    if (!this.meta?.isPublic) return this.botLevel;
    return (["easy", "normal", "hard"] as const)[Math.floor(Math.random() * 3)];
  }
  private get autostartMs() { return this.ms(this.env.AUTOSTART_MS, DEFAULT_AUTOSTART_MS); }

  // ------------------------------------------------------------ RPC

  async init(o: InitOpts): Promise<boolean> {
    if (this.meta) return false;
    const seats: SeatRec[] = [];
    this.meta = { code: o.code, isPublic: o.isPublic, numPlayers: o.numPlayers, botLevel: o.botLevel ?? "normal", hostId: o.hostId, status: "lobby", seats, reservations: [], timers: [] };
    for (let i = 0; i < o.numPlayers; i++) seats.push({ kind: "bot", name: this.botName(), playerId: null, botLevel: this.newBotLevel() });
    if (o.reservePlayerId) {
      const seat = o.isPublic ? Math.floor(Math.random() * o.numPlayers) : 0;
      this.meta.reservations.push({ playerId: o.reservePlayerId, seat, expires: Date.now() + RESERVE_MS });
      this.addTimer({ kind: "resv", at: Date.now() + RESERVE_MS + 50 });
    }
    if (o.startNow) this.startGame();
    this.reportLobby();
    await this.commit();
    return true;
  }

  /** Reserve a seat for quickplay. Returns false if this room can't take another player. */
  async reserve(playerId: string): Promise<boolean> {
    const m = this.meta;
    if (!m || !m.isPublic || m.status === "finished" || !validPlayerId(playerId)) return false;
    this.purgeReservations();
    if (m.seats.some((s) => s.playerId === playerId)) return true;
    if (m.reservations.some((r) => r.playerId === playerId)) return true;
    const free = m.seats.map((s, i) => i).filter((i) => m.seats[i].kind === "bot" && !m.reservations.some((r) => r.seat === i));
    if (!free.length) return false;
    const seat = free[Math.floor(Math.random() * free.length)];
    m.reservations.push({ playerId, seat, expires: Date.now() + RESERVE_MS });
    this.addTimer({ kind: "resv", at: Date.now() + RESERVE_MS + 50 });
    this.reportLobby();
    await this.commit();
    return true;
  }

  async info(): Promise<RoomInfo | null> {
    return this.meta ? this.roomInfo() : null;
  }

  // ------------------------------------------------------------ HTTP / WS

  async fetch(req: Request): Promise<Response> {
    if (!this.meta) return new Response("not found", { status: 404 });
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("expected websocket", { status: 426 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("room full", { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ hello: false, playerId: "", name: "", seat: null } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (!this.meta || typeof data !== "string" || data.length > 8192) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data);
      if (!msg || typeof msg !== "object" || typeof (msg as any).t !== "string") throw new Error();
    } catch {
      return this.err(ws, "bad_message", "Malformed message");
    }
    try {
      await this.handle(ws, msg);
    } catch (e) {
      console.error("handler error", e);
      this.err(ws, "internal", "Internal error");
    }
    await this.commit();
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try { ws.close(code && code !== 1005 && code !== 1006 ? code : 1000, reason); } catch { /* already closed */ }
    await this.onDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try { ws.close(1011, "error"); } catch { /* ignore */ }
    await this.onDisconnect(ws);
  }

  private async onDisconnect(ws: WebSocket) {
    const m = this.meta;
    if (!m) return;
    const a = this.att(ws);
    if (a.hello && a.seat !== null && !this.hasOpenSocket(a.playerId, ws)) {
      const seat = m.seats[a.seat];
      if (seat && seat.kind === "human" && seat.playerId === a.playerId && !m.timers.some((t) => t.kind === "takeover" && t.seat === a.seat)) {
        this.addTimer({ kind: "takeover", at: Date.now() + this.takeoverMs, seat: a.seat });
      }
    }
    this.broadcastRoom(ws);
    this.reportLobby();
    await this.commit(ws);
  }

  // ------------------------------------------------------------ message handling

  private async handle(ws: WebSocket, msg: ClientMsg) {
    const m = this.meta!;
    const a = this.att(ws);
    if (msg.t === "ping") return this.send(ws, { t: "pong" });
    if (msg.t === "hello") return this.hello(ws, a, msg);
    if (!a.hello) return this.err(ws, "hello_required", "Send hello first");

    switch (msg.t) {
      case "sit": {
        if (!isInt((msg as any).seat, 0, m.numPlayers - 1)) return this.err(ws, "bad_seat", "Invalid seat");
        if (m.status === "finished") return this.err(ws, "bad_phase", "Game is over");
        if (a.seat !== null && m.status !== "lobby") return this.err(ws, "already_seated", "You already have a seat");
        this.purgeReservations();
        const target = m.seats[msg.seat];
        if (target.kind !== "bot" || (target.playerId && target.playerId !== a.playerId) || m.reservations.some((r) => r.seat === msg.seat && r.playerId !== a.playerId)) {
          return this.err(ws, "seat_taken", "Seat not available");
        }
        if (a.seat === msg.seat) return;
        if (a.seat !== null) this.makeBot(a.seat, true);
        this.seatHuman(msg.seat, a.playerId, a.name);
        this.holdForDeal();
        this.afterSeatChange();
        return;
      }
      case "stand": {
        if (a.seat === null) return;
        const seat = a.seat;
        this.makeBot(seat, true);
        this.afterSeatChange();
        return;
      }
      case "config": {
        if (m.status === "finished") return this.err(ws, "bad_phase", "Game is over");
        if (m.hostId !== a.playerId) return this.err(ws, "not_host", "Only the host can do that");
        const n = (msg as any).numPlayers;
        const lv = (msg as any).botLevel;
        if (lv !== undefined && m.isPublic) return this.err(ws, "not_allowed", "The bot level is fixed in public games");
        if (m.status === "playing") {
          // Mid-game only the host of a private room may change the bot level (never the player count).
          if (n !== undefined) return this.err(ws, "bad_phase", "Game already started");
          if (m.isPublic) return this.err(ws, "not_allowed", "The bot level is fixed in public games");
        }
        if (n === undefined && lv === undefined) return this.err(ws, "bad_config", "Nothing to change");
        if (n !== undefined && !isPlayerCount(n)) return this.err(ws, "bad_config", `numPlayers must be one of ${SUPPORTED_PLAYER_COUNTS.join(", ")}`);
        if (lv !== undefined && lv !== "easy" && lv !== "normal" && lv !== "hard" && lv !== "inhuman") return this.err(ws, "bad_config", "botLevel must be easy, normal, hard or inhuman");
        if (n !== undefined && !this.resize(n)) return this.err(ws, "too_many_players", "Too many players seated for that size");
        if (lv !== undefined) { m.botLevel = lv; for (const x of m.seats) if (x.kind === "bot") x.botLevel = lv; }
        this.afterSeatChange();
        return;
      }
      case "seatLevel": {
        const { seat, level } = msg as { seat: unknown; level: unknown };
        if (m.hostId !== a.playerId) return this.err(ws, "not_host", "Only the host can do that");
        if (m.isPublic) return this.err(ws, "not_allowed", "The bot level is fixed in public games");
        if (m.status === "finished") return this.err(ws, "bad_phase", "Game is over");
        if (!isInt(seat, 0, m.numPlayers - 1)) return this.err(ws, "bad_seat", "Invalid seat");
        if (level !== "easy" && level !== "normal" && level !== "hard" && level !== "inhuman") return this.err(ws, "bad_config", "level must be easy, normal, hard or inhuman");
        if (m.seats[seat].kind !== "bot") return this.err(ws, "not_bot", "That seat is not a bot");
        m.seats[seat].botLevel = level;
        this.afterSeatChange();
        return;
      }
      case "continueWithout": {
        const seat = (msg as any).seat;
        if (!isInt(seat, 0, m.numPlayers - 1)) return this.err(ws, "bad_seat", "Invalid seat");
        if (m.isPublic) return this.err(ws, "not_allowed", "Bots take over automatically in public games");
        if (a.seat === null) return this.err(ws, "not_seated", "Only seated players can do that");
        const t = m.seats[seat];
        const gone = t.kind === "human" && t.away === true && t.playerId !== a.playerId;
        if (!gone) return this.err(ws, "not_away", "That player is not away");
        this.makeBot(seat, false);
        this.afterSeatChange();
        return;
      }
      case "reclaim": {
        if (a.seat !== null) return;
        const i = m.seats.findIndex((x) => x.playerId === a.playerId && x.kind === "bot");
        if (i < 0) return this.err(ws, "nothing_to_reclaim", "No seat to take back");
        this.seatHuman(i, a.playerId, a.name);
        this.afterSeatChange();
        return;
      }
      case "stillHere": {
        if (a.seat === null || m.status !== "playing") return;
        const now = Date.now();
        const times = (this.stillTimes.get(a.playerId) ?? []).filter((t) => now - t < 5_000);
        if (times.length >= 5) return this.err(ws, "rate_limited", "Slow down");
        times.push(now);
        this.stillTimes.set(a.playerId, times);
        const x = m.seats[a.seat];
        if (!x || x.kind !== "human" || x.playerId !== a.playerId || !this.seatsOnClock().includes(a.seat)) return;
        this.resetAfk(a.seat);
        return;
      }
      case "start": {
        if (m.status !== "lobby") return this.err(ws, "bad_phase", "Game already started");
        if (m.hostId !== a.playerId) return this.err(ws, "not_host", "Only the host can do that");
        const r = this.startGame();
        this.broadcastState(r.events);
        this.broadcastRoom();
        this.reportLobby();
        return;
      }
      case "action": {
        const s = this.state;
        if (a.seat === null) return this.err(ws, "not_seated", "Spectators cannot act");
        if (!s || m.status !== "playing") return this.err(ws, "bad_phase", "No game in progress");
        const action = parseAction((msg as any).action);
        if (!action || !isInt((msg as any).version, 0, 1e9)) return this.err(ws, "bad_action", "Malformed action");
        // Window answers stay valid while the window they were meant for is open (other players answering bumps the version).
        const windowAnswer = action.type === "allow" || action.type === "challenge" || action.type === "block";
        const fresh = windowAnswer ? s.phase === "window" && msg.version >= s.stageVersion && msg.version <= s.version : msg.version === s.version;
        if (!fresh) {
          this.err(ws, "stale", "Your view is out of date");
          this.send(ws, { t: "state", view: viewFor(s, a.seat), events: [], ...this.windowField() });
          return;
        }
        let res: ApplyResult;
        try {
          res = applyAction(s, a.seat, action);
        } catch (e: any) {
          return this.err(ws, typeof e?.code === "string" ? e.code : "illegal", e?.message ?? "Illegal action");
        }
        if (m.seats[a.seat]?.away) m.seats[a.seat].away = false;
        this.resetAfk(a.seat, false);
        this.lastWasAllow = action.type === "allow";
        this.applyResult(res, a.seat);
        return;
      }
      case "botAction": {
        this.handleBotAction(a, msg);
        return;
      }
      case "rematch": {
        const s = this.state;
        if (a.seat === null) return this.err(ws, "not_seated", "Spectators cannot do that");
        if (!s || s.phase !== "gameOver") return this.err(ws, "bad_phase", "Game is not over");
        const r = this.startGame();
        this.broadcastState(r.events);
        this.broadcastRoom();
        this.reportLobby();
        return;
      }
      case "chat": {
        const text = sanitizeText((msg as any).text, 200);
        if (!text) return;
        const now = Date.now();
        const times = (this.chatTimes.get(a.playerId) ?? []).filter((t) => now - t < 10_000);
        if (times.length >= 5) return this.err(ws, "rate_limited", "Slow down");
        times.push(now);
        this.chatTimes.set(a.playerId, times);
        const from = a.seat !== null ? m.seats[a.seat].name : a.name;
        for (const w of this.openSockets()) if (this.att(w).hello) this.send(w, { t: "chat", from, text, at: now });
        return;
      }
      default:
        return this.err(ws, "bad_message", "Unknown message type");
    }
  }

  private hello(ws: WebSocket, a: Att, msg: ClientMsg & { t: "hello" }) {
    const m = this.meta!;
    if (a.hello) return this.err(ws, "already_hello", "Already said hello");
    if (!validPlayerId(msg.playerId)) return this.err(ws, "bad_player_id", "Invalid playerId");
    const pid = msg.playerId;
    const name = sanitizeText(msg.name, 20) || "Player";
    this.purgeReservations();

    // Kick older connections of the same player.
    for (const w of this.openSockets(ws)) {
      if (this.att(w).hello && this.att(w).playerId === pid) {
        try { w.serializeAttachment({ ...this.att(w), seat: null, hello: false }); w.close(4001, "replaced"); } catch { /* ignore */ }
      }
    }

    let seat: number | null = null;
    const owned = m.seats.findIndex((s) => s.playerId === pid);
    const resv = m.reservations.find((r) => r.playerId === pid);
    if (owned >= 0) {
      seat = owned; // reclaim (human, or a bot that took over)
    } else if (m.status !== "finished") {
      const taken = (i: number) => m.seats[i].kind !== "bot" || m.reservations.some((r) => r.seat === i && r.playerId !== pid);
      if (resv && !taken(resv.seat)) seat = resv.seat;
      else if (m.isPublic || m.status === "lobby") {
        const free = m.seats.map((_, i) => i).find((i) => !taken(i) && !m.seats[i].playerId);
        if (free !== undefined) seat = free;
      }
    }
    m.reservations = m.reservations.filter((r) => r.playerId !== pid);
    if (seat !== null) this.seatHuman(seat, pid, name);
    const att: Att = { hello: true, playerId: pid, name, seat, canBot: msg.canBot === true };
    ws.serializeAttachment(att);
    if (m.hostId === null && seat !== null) m.hostId = pid;

    this.holdForDeal();
    this.send(ws, { t: "welcome", you: { playerId: pid, seat }, room: this.roomInfo() });
    if (this.state) this.send(ws, { t: "state", view: viewFor(this.state, seat), events: [], ...this.windowField() });
    this.broadcastRoom();
    this.reportLobby();
  }

  // ------------------------------------------------------------ seats

  private botName(): string {
    const used = new Set(this.meta?.seats.map((s) => s.name) ?? []);
    const free = BOT_NAMES.filter((n) => !used.has("Bot " + n));
    const pool = free.length ? free : BOT_NAMES;
    return "Bot " + pool[Math.floor(Math.random() * pool.length)];
  }

  private seatHuman(seat: number, playerId: string, name: string) {
    const m = this.meta!;
    const s = m.seats[seat];
    s.kind = "human";
    s.playerId = playerId;
    s.name = name;
    s.away = false;
    m.timers = m.timers.filter((t) => !(t.kind === "takeover" && t.seat === seat));
    m.reservations = m.reservations.filter((r) => r.seat !== seat && r.playerId !== playerId);
    this.setSocketSeat(playerId, seat);
    if (m.hostId === null) m.hostId = playerId;
  }

  /** Hand the seat to a bot. forget=true means the human gave it up (no reclaim). */
  private makeBot(seat: number, forget: boolean) {
    const m = this.meta!;
    const s = m.seats[seat];
    const pid = s.playerId;
    s.kind = "bot";
    s.away = false;
    s.botLevel = this.newBotLevel();
    s.name = this.botName();
    if (forget) s.playerId = null;
    m.timers = m.timers.filter((t) => !(t.kind === "takeover" && t.seat === seat));
    if (pid) this.setSocketSeat(pid, null);
    if (pid && m.hostId === pid) this.reassignHost(pid);
  }

  private reassignHost(leaving: string) {
    const m = this.meta!;
    const humans = m.seats.filter((s) => s.kind === "human" && s.playerId !== leaving);
    const connected = humans.find((s) => s.playerId && this.hasOpenSocket(s.playerId));
    m.hostId = (connected ?? humans[0])?.playerId ?? null;
  }

  private setSocketSeat(playerId: string, seat: number | null) {
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w);
      if (a.hello && a.playerId === playerId) w.serializeAttachment({ ...a, seat });
    }
  }

  /** Restart this seat's AFK countdown (any move, or "Keep playing"); refreshes everyone's room info. */
  private resetAfk(seat: number, broadcast = true) {
    const m = this.meta!;
    const x = m.seats[seat];
    if (x?.away) x.away = false;
    m.timers = m.timers.filter((t) => !(t.kind === "afk" && t.seat === seat));
    this.syncAfkTimers(Date.now());
    if (broadcast) this.broadcastRoom();
  }

  private afterSeatChange() {
    this.broadcastRoom();
    this.broadcastStateNoEvents();
    this.reportLobby();
  }

  private resize(n: PlayerCount): boolean {
    const m = this.meta!;
    if (n === m.numPlayers) return true;
    if (n > m.numPlayers) {
      while (m.seats.length < n) m.seats.push({ kind: "bot", name: this.botName(), playerId: null, botLevel: this.newBotLevel() });
    } else {
      const tail = m.seats.slice(n);
      const humans = tail.filter((s) => s.kind === "human");
      const headFree: number[] = [];
      for (let i = 0; i < n; i++) if (m.seats[i].kind === "bot" && !m.seats[i].playerId) headFree.push(i);
      if (humans.length > headFree.length) return false;
      for (const h of humans) {
        const to = headFree.shift()!;
        m.seats[to] = { ...h };
        if (h.playerId) this.setSocketSeat(h.playerId, to);
      }
      m.seats.length = n;
      m.reservations = m.reservations.filter((r) => r.seat < n);
      m.timers = m.timers.filter((t) => t.kind !== "takeover" || (t.seat ?? 0) < n);
      m.timers = m.timers.filter((t) => t.kind !== "takeover" || m.seats[t.seat!]?.kind === "human");
      // Re-arm takeover timers for moved humans who are disconnected.
      m.seats.forEach((s, i) => {
        if (s.kind === "human" && s.playerId && !this.hasOpenSocket(s.playerId) && !m.timers.some((t) => t.kind === "takeover" && t.seat === i)) {
          this.addTimer({ kind: "takeover", at: Date.now() + this.takeoverMs, seat: i });
        }
      });
    }
    m.numPlayers = n;
    return true;
  }

  // ------------------------------------------------------------ game flow

  private startGame(): ApplyResult {
    const m = this.meta!;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const r = createGame({ numPlayers: m.numPlayers, seed });
    this.state = r.state;
    if (m.isPublic) for (const x of m.seats) if (x.kind === "bot") x.botLevel = this.newBotLevel();
    m.status = "playing";
    m.timers = m.timers.filter((t) => t.kind !== "window");
    this.lastEvents = r.events;
    this.lastWasAllow = false;
    this.lastActorWasBot = true;
    return r;
  }

  private applyResult(res: ApplyResult, actorSeat: number | null = null) {
    const m = this.meta!;
    const before = m.status;
    this.state = res.state;
    this.lastEvents = res.events;
    this.lastActorWasBot = actorSeat === null ? true : m.seats[actorSeat]?.kind === "bot";
    if (res.state.phase === "gameOver") m.status = "finished";
    this.broadcastState(res.events);
    if (before !== m.status) this.reportLobby();
    this.broadcastRoom(); // turn changes drive the AFK countdown
  }

  /** The bot seat that should answer next: the chooser, the player on turn, or one still-undecided bot in an open window. */
  private botSeatsToAct(): number[] {
    const s = this.state, m = this.meta;
    if (!s || !m || m.status !== "playing") return [];
    const isBot = (i: number) => m.seats[i]?.kind === "bot";
    if (s.phase === "action") return isBot(s.turn) ? [s.turn] : [];
    if (s.phase === "lose") return s.pending && isBot(s.pending.loser!) ? [s.pending.loser!] : [];
    if (s.phase === "exchange") return s.pending && isBot(s.pending.actor) ? [s.pending.actor] : [];
    if (s.phase === "window" && s.pending) return s.pending.eligible.filter((i) => !s.pending!.passed.includes(i) && isBot(i));
    return [];
  }

  private botSeatToAct(random = false): number {
    const s = this.state, m = this.meta;
    if (!s || !m || m.status !== "playing") return -1;
    const isBot = (i: number) => m.seats[i]?.kind === "bot";
    if (s.phase === "action") return isBot(s.turn) ? s.turn : -1;
    if (s.phase === "lose") return s.pending && isBot(s.pending.loser!) ? s.pending.loser! : -1;
    if (s.phase === "exchange") return s.pending && isBot(s.pending.actor) ? s.pending.actor : -1;
    if (s.phase === "window" && s.pending) {
      const open = s.pending.eligible.filter((i) => !s.pending!.passed.includes(i) && isBot(i));
      if (!open.length) return -1;
      return random ? open[Math.floor(Math.random() * open.length)] : open[0];
    }
    return -1;
  }

  /** Hard and inhuman bots are computed in a connected player's browser; the server only ever runs cheap levels. */
  private isDelegated(level: BotLevel): level is "hard" | "inhuman" {
    return (DELEGATED_LEVELS as readonly string[]).includes(level);
  }

  /** A seated, present human whose browser can run bots. Prefers the previous driver. */
  private pickDriver(): WebSocket | null {
    const m = this.meta!;
    let best: { ws: WebSocket; seat: number; prev: boolean } | null = null;
    for (const w of this.openSockets()) {
      const a = this.att(w);
      if (!a.hello || !a.canBot || a.seat === null) continue;
      const seat = m.seats[a.seat];
      if (!seat || seat.kind !== "human" || seat.playerId !== a.playerId || seat.away) continue;
      const cand = { ws: w, seat: a.seat, prev: a.playerId === this.lastDriver };
      if (!best || (cand.prev && !best.prev) || (cand.prev === best.prev && cand.seat < best.seat)) best = cand;
    }
    return best ? best.ws : null;
  }

  /** Ask a browser to compute the move of bot `seat`. Returns true when the request was sent. */
  private delegate(seat: number, delayMs: number): boolean {
    const s = this.state, m = this.meta;
    if (!s || !m) return false;
    const level = m.seats[seat].botLevel;
    if (!this.isDelegated(level)) return false;
    const driver = this.pickDriver();
    if (!driver) return false;
    const pid = this.att(driver).playerId;
    this.pendingBot = { seat, v: s.version, pid };
    this.lastDriver = pid;
    this.send(driver, { t: "botTurn", seat, level, view: viewFor(s, seat), delayMs: Math.round(delayMs) });
    return true;
  }

  private handleBotAction(a: Att, msg: ClientMsg & { t: "botAction" }) {
    const s = this.state, m = this.meta, p = this.pendingBot;
    try {
      if (!s || !m || !p || m.status !== "playing") return;
      if (p.pid !== a.playerId || p.seat !== msg.seat || p.v !== s.version || msg.version !== s.version) return;
      if (m.seats[p.seat]?.kind !== "bot" || !this.botSeatsToAct().includes(p.seat)) return;
      const action = parseAction((msg as any).action);
      if (!action) return;
      const res = applyAction(s, p.seat, action);
      this.pendingBot = null;
      this.lastWasAllow = action.type === "allow";
      this.applyResult(res, p.seat);
    } catch (e) {
      console.log("botAction ignored", (e as any)?.message ?? e); // the fallback timer plays the move
    }
  }

  private botStep() {
    const s = this.state;
    const pb = this.pendingBot;
    const seat = pb && s && pb.v === s.version && this.botSeatsToAct().includes(pb.seat) ? pb.seat : this.botSeatToAct(true);
    this.pendingBot = null;
    if (seat < 0 || !s) return;
    const level = this.meta!.seats[seat].botLevel;
    const serverLevel: BotLevel = level === "easy" ? "easy" : "normal";
    let res: ApplyResult | null = null;
    try {
      res = applyAction(s, seat, chooseBotAction(viewFor(s, seat), serverLevel, Math.random));
    } catch (e) {
      console.error("bot action failed, falling back", e);
      try { res = applyAction(s, seat, legalActions(s, seat)[0]); } catch (e2) { console.error("bot fallback failed", e2); }
    }
    if (res) {
      this.lastWasAllow = res.events.length === 0;
      this.applyResult(res, seat);
    }
  }

  /** Close the open response window (everyone who has not answered allows). */
  private windowTimeout(v: number) {
    const s = this.state;
    if (!s || s.phase !== "window" || s.stageVersion !== v) return;
    try {
      this.applyResult(applyAction(s, -1, { type: "windowTimeout" }), null);
      this.lastWasAllow = false;
    } catch (e) {
      console.error("windowTimeout failed", e);
    }
  }

  // ------------------------------------------------------------ timers

  private addTimer(t: Timer) {
    this.meta!.timers.push(t);
  }

  /** Called when a human connects or sits: if the round has not started, give them time to watch the deal. */
  private holdForDeal() {
    const s = this.state;
    if (s && s.phase === "action" && s.version === 0) this.dealHoldUntil = Date.now() + ANIM_MS.deal + 400;
  }

  /** Recompute derived timers, persist, and (re)arm the single alarm. */
  private async commit(exclude?: WebSocket) {
    const m = this.meta;
    if (!m) return;
    const now = Date.now();
    const sockets = this.openSockets(exclude).length;
    const s = this.state;
    // Keep a pending bot timer for the same game version; re-creating it on every commit would
    // push it forward forever when alarms fire slightly early.
    const keepBot = m.timers.find((t) => t.kind === "bot" && t.v === s?.version);
    m.timers = m.timers.filter((t) => t.kind !== "bot");
    // One close-the-window timer per open window stage (keyed by the stage's opening version).
    if (m.status === "playing" && s && s.phase === "window") {
      m.timers = m.timers.filter((t) => t.kind !== "window" || t.v === s.stageVersion);
      if (!m.timers.some((t) => t.kind === "window")) this.addTimer({ kind: "window", at: now + WINDOW_MS + WINDOW_GRACE_MS, v: s.stageVersion });
    } else m.timers = m.timers.filter((t) => t.kind !== "window");
    const afkKey = () => m.timers.filter((t) => t.kind === "afk").map((t) => t.seat).sort().join();
    const afkBefore = afkKey();
    this.syncAfkTimers(now);
    // Clients show a countdown from SeatInfo.afkInMs: tell them when a timer starts or stops.
    if (afkKey() !== afkBefore) this.broadcastRoom(exclude);
    const humans = m.seats.some((x) => x.kind === "human");
    if (m.isPublic && m.status === "lobby" && humans) {
      if (!m.timers.some((t) => t.kind === "autostart")) this.addTimer({ kind: "autostart", at: now + this.autostartMs });
    } else m.timers = m.timers.filter((t) => t.kind !== "autostart");
    if (this.pendingBot && (!s || this.pendingBot.v !== s.version)) this.pendingBot = null;
    if (sockets > 0) {
      m.timers = m.timers.filter((t) => t.kind !== "idle");
      if (this.botSeatToAct() >= 0) {
        if (keepBot) this.addTimer(keepBot);
        else {
          let delay = botDelayMs(this.lastEvents, this.lastActorWasBot);
          if (s && s.phase === "window") {
            // Bots answer a window one by one; a plain "allow" has nothing to animate, so they follow quickly.
            delay = this.lastWasAllow ? 350 + Math.random() * 450 : delay + Math.random() * 900;
          }
          // Deal hold first, so a delegated move is also not sent before the deal animation ends.
          if (s && s.phase === "action" && s.version === 0 && this.dealHoldUntil > now) delay = Math.max(delay, this.dealHoldUntil - now);
          let at = now + delay;
          const seat = this.botSeatToAct(true);
          if (seat >= 0 && this.delegate(seat, delay)) {
            // Fallback only: if the browser never answers, the server plays a cheap move well inside the window.
            const level = m.seats[seat].botLevel as "hard" | "inhuman";
            const inWindow = s!.phase === "window";
            at = now + delay + clientBudgetMs(level, s!.phase) + (inWindow ? WINDOW_FALLBACK_SLACK_MS : BOT_FALLBACK_SLACK_MS);
          }
          this.addTimer({ kind: "bot", at, v: s!.version });
        }
        // Deliberate one-off push: never let the first bot move start while a human is still watching the deal.
        if (s && s.phase === "action" && s.version === 0 && this.dealHoldUntil > now) {
          const bt = m.timers.find((t) => t.kind === "bot");
          if (bt && bt.at < this.dealHoldUntil) bt.at = this.dealHoldUntil;
        }
      }
    } else if (!m.timers.some((t) => t.kind === "idle")) {
      this.addTimer({ kind: "idle", at: now + IDLE_MS });
    }
    await this.ctx.storage.put({ meta: m, state: this.state });
    if (m.timers.length) await this.ctx.storage.setAlarm(Math.min(...m.timers.map((t) => t.at)));
    else await this.ctx.storage.deleteAlarm();
  }

  /** Seat that must act right now (one action per turn). */
  private seatsOnClock(): number[] {
    const s = this.state, m = this.meta;
    if (!s || !m || m.status !== "playing") return [];
    if (s.phase === "action") return [s.turn];
    if (s.phase === "lose" && s.pending?.loser != null) return [s.pending.loser];
    if (s.phase === "exchange" && s.pending) return [s.pending.actor];
    return [];
  }

  /** One AFK timer per connected human seat that is on the clock; dropped as soon as they act. */
  private syncAfkTimers(now: number) {
    const m = this.meta!;
    // No AFK countdown for the only human at the table: there is nobody waiting on them.
    const present = m.seats.filter((x) => x.kind === "human" && !x.away && !!x.playerId && this.hasOpenSocket(x.playerId)).length;
    const want = new Set(present < 2 ? [] : this.seatsOnClock().filter((i) => {
      const x = m.seats[i];
      return x && x.kind === "human" && !x.away && !!x.playerId && this.hasOpenSocket(x.playerId);
    }));
    m.timers = m.timers.filter((t) => t.kind !== "afk" || want.has(t.seat!));
    for (const i of want) {
      if (!m.timers.some((t) => t.kind === "afk" && t.seat === i)) this.addTimer({ kind: "afk", at: now + this.afkMs, seat: i });
    }
  }

  async alarm(): Promise<void> {
    const m = this.meta;
    if (!m) return;
    const now = Date.now();
    const due = m.timers.filter((t) => t.at <= now + ALARM_SLACK_MS);
    m.timers = m.timers.filter((t) => t.at > now + ALARM_SLACK_MS);
    for (const t of due) {
      switch (t.kind) {
        case "bot":
          this.botStep();
          break;
        case "window":
          this.windowTimeout(t.v!);
          break;
        case "takeover": {
          const seat = m.seats[t.seat!];
          if (seat && seat.kind === "human" && seat.playerId && !this.hasOpenSocket(seat.playerId)) {
            if (m.isPublic || m.status === "lobby") this.makeBot(t.seat!, false);
            else seat.away = true; // private game: wait for someone to press "Continue without them"
            this.afterSeatChange();
          }
          break;
        }
        case "afk": {
          const seat = m.seats[t.seat!];
          if (seat && seat.kind === "human" && seat.playerId && this.seatsOnClock().includes(t.seat!)) {
            if (m.isPublic) this.makeBot(t.seat!, false);
            else seat.away = true;
            this.afterSeatChange();
          }
          break;
        }
        case "autostart":
          if (m.status === "lobby" && m.seats.some((x) => x.kind === "human")) {
            const r = this.startGame();
            this.broadcastState(r.events);
            this.broadcastRoom();
            this.reportLobby();
          }
          break;
        case "resv":
          this.purgeReservations();
          this.reportLobby();
          break;
        case "idle":
          if (this.openSockets().length === 0) {
            await this.destroy();
            return;
          }
          break;
      }
    }
    await this.commit();
  }

  private async destroy() {
    const code = this.meta!.code;
    this.meta = null;
    this.state = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    {
      try { await this.env.INSURRECTION_LOBBY.get(this.env.INSURRECTION_LOBBY.idFromName("lobby")).remove(code); } catch { /* ignore */ }
    }
  }

  // ------------------------------------------------------------ helpers

  private purgeReservations() {
    const m = this.meta!;
    const now = Date.now();
    m.reservations = m.reservations.filter((r) => r.expires > now);
  }

  private att(ws: WebSocket): Att {
    return (ws.deserializeAttachment() as Att | null) ?? { hello: false, playerId: "", name: "", seat: null };
  }

  private openSockets(exclude?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((w) => w !== exclude && w.readyState === 1);
  }

  private hasOpenSocket(playerId: string, exclude?: WebSocket): boolean {
    return this.openSockets(exclude).some((w) => { const a = this.att(w); return a.hello && a.playerId === playerId; });
  }

  private roomInfo(exclude?: WebSocket): RoomInfo {
    const m = this.meta!;
    const socks = this.openSockets(exclude).map((w) => this.att(w)).filter((a) => a.hello);
    const onClock = this.seatsOnClock();
    const seats: SeatInfo[] = m.seats.map((s, i) => {
      const base: SeatInfo = { seat: i, kind: s.kind, name: s.name, connected: s.kind === "bot" || socks.some((a) => a.playerId === s.playerId) };
      if (s.kind === "bot") { if (!m.isPublic) base.botLevel = s.botLevel; }
      else {
        base.status = !base.connected ? "disconnected" : s.away ? "away" : "active";
        if (s.away && m.status === "playing") base.absent = true;
        const afk = m.timers.find((t) => t.kind === "afk" && t.seat === i);
        if (afk && onClock.includes(i)) base.afkInMs = Math.max(0, afk.at - Date.now());
      }
      return base;
    });
    return { code: m.code, isPublic: m.isPublic, numPlayers: m.numPlayers, ...(m.isPublic ? {} : { botLevel: this.botLevel }), hostId: m.hostId, status: m.status, seats, spectators: socks.filter((a) => a.seat === null).length };
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* socket gone */ }
  }

  private err(ws: WebSocket, code: string, message: string) {
    this.send(ws, { t: "error", code, message });
  }

  private broadcastRoom(exclude?: WebSocket) {
    if (!this.meta) return;
    const room = this.roomInfo(exclude);
    for (const w of this.openSockets(exclude)) {
      const a = this.att(w);
      if (a.hello) {
        const can = a.seat === null && this.meta.seats.some((x) => x.kind === "bot" && x.playerId === a.playerId);
        this.send(w, can ? { t: "room", room, youSeat: a.seat, youCanReclaim: true } : { t: "room", room, youSeat: a.seat });
      }
    }
  }

  /** Ms left of the open response window as clients should count it down (omitted when no window is open). */
  private windowField(): { windowInMs?: number } {
    const s = this.state, m = this.meta;
    if (!s || !m || s.phase !== "window") return {};
    const t = m.timers.find((x) => x.kind === "window" && x.v === s.stageVersion);
    return { windowInMs: t ? Math.max(0, t.at - Date.now() - WINDOW_GRACE_MS) : WINDOW_MS }; // no timer yet: the window just opened
  }

  private broadcastState(events: GameEvent[]) {
    const s = this.state;
    if (!s) return;
    for (const w of this.openSockets()) {
      const a = this.att(w);
      if (!a.hello) continue;
      try {
        this.send(w, { t: "state", view: viewFor(s, a.seat), events, ...this.windowField() });
      } catch (e) {
        console.error("viewFor failed", e);
      }
    }
  }

  private broadcastStateNoEvents() {
    if (this.state) this.broadcastState([]);
  }

  private reportLobby() {
    const m = this.meta;
    // Private rooms report too (for the hub's player count); the lobby never quick-plays into them.
    if (!m) return;
    const now = Date.now();
    const botSeats = m.seats.filter((s) => s.kind === "bot").length;
    const reserved = m.reservations.filter((r) => r.expires > now).length;
    const summary: LobbySummary = {
      code: m.code,
      status: m.status,
      numPlayers: m.numPlayers,
      humanCount: m.seats.length - botSeats,
      botSeats,
      openSeats: m.status === "finished" ? 0 : Math.max(0, botSeats - reserved),
      online: m.seats.filter((x) => x.kind === "human" && !!x.playerId && this.hasOpenSocket(x.playerId)).length,
      updatedAt: now,
      isPublic: m.isPublic,
    };
    this.ctx.waitUntil(
      this.env.INSURRECTION_LOBBY.get(this.env.INSURRECTION_LOBBY.idFromName("lobby")).update(summary).catch((e) => console.error("lobby update failed", e)),
    );
  }
}
