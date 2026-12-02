import { DEFAULT_PLAYERS, type PlayerCount } from "@pnp/engine";
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { generateCode } from "./util";

export interface LobbySummary {
  code: string;
  status: "lobby" | "playing" | "finished";
  numPlayers: number;
  humanCount: number;
  botSeats: number;
  openSeats: number;
  updatedAt: number;
}

const STALE_MS = 15 * 60 * 1000;

/** Singleton registry of public rooms (idFromName("lobby")). */
export class Lobby extends DurableObject<Env> {
  private rooms: Record<string, LobbySummary> = {};

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.rooms = (await ctx.storage.get<Record<string, LobbySummary>>("rooms")) ?? {};
    });
  }

  private async save() {
    await this.ctx.storage.put("rooms", this.rooms);
  }

  async update(s: LobbySummary): Promise<void> {
    this.rooms[s.code] = s;
    await this.save();
  }

  async remove(code: string): Promise<void> {
    if (this.rooms[code]) {
      delete this.rooms[code];
      await this.save();
    }
  }

  /** Find or create a public room and reserve a seat for playerId. */
  async quickplay(playerId: string, fresh = false, numPlayers: PlayerCount = DEFAULT_PLAYERS): Promise<string> {
    if (fresh) return this.createRoom(playerId, numPlayers);
    const now = Date.now();
    let dirty = false;
    for (const [c, r] of Object.entries(this.rooms)) {
      if (now - r.updatedAt > STALE_MS) { delete this.rooms[c]; dirty = true; }
    }
    if (dirty) await this.save();

    const candidates = Object.values(this.rooms)
      .filter((r) => (r.status === "lobby" || r.status === "playing") && r.openSeats > 0)
      .sort((a, b) => b.humanCount - a.humanCount || b.updatedAt - a.updatedAt);
    for (const c of candidates) {
      const stub = this.env.ROOM.get(this.env.ROOM.idFromName(c.code));
      let ok = false;
      try { ok = await stub.reserve(playerId); } catch { ok = false; }
      if (ok) return c.code;
      // Room is full/gone/finished: drop the stale entry.
      delete this.rooms[c.code];
      await this.save();
    }

    return this.createRoom(playerId, DEFAULT_PLAYERS);
  }

  /** Create a brand-new public room, fill it with bots and start it right away. */
  private async createRoom(playerId: string, numPlayers: PlayerCount): Promise<string> {
    for (let i = 0; i < 8; i++) {
      const code = generateCode();
      const stub = this.env.ROOM.get(this.env.ROOM.idFromName(code));
      const ok = await stub.init({ code, isPublic: true, numPlayers, hostId: null, reservePlayerId: playerId, startNow: true });
      if (ok) return code;
    }
    throw new Error("could not allocate room code");
  }
}
