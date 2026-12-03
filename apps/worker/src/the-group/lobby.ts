import { DEFAULT_PLAYERS, type BotLevel, type Mode, type PlayerCount } from "@cgo/the-group-engine";
import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { generateCode } from "../util";

export interface LobbySummary {
  code: string;
  status: "lobby" | "playing" | "finished";
  numPlayers: number;
  humanCount: number;
  botSeats: number;
  openSeats: number;
  /** Humans with an open socket. */
  online?: number;
  updatedAt: number;
  /** false for private rooms: counted in playersOnline, never joinable. Absent on old entries = public. */
  isPublic?: boolean;
}

/** Optional mission settings; when all are omitted the room picks its own (see randomPublicMission in room.ts). */
export interface MissionOpts { mode?: Mode; mission?: number; targetDifficulty?: number }

const STALE_MS = 15 * 60 * 1000;

/** Singleton registry of public rooms (idFromName("lobby")). */
/** Quick play only joins rooms with a free (bot) seat and at least one connected human;
 * rooms whose humans have all left are left alone (they get cleaned up when idle). */
function isJoinable(r: { status: string; openSeats: number; online?: number; isPublic?: boolean }): boolean {
  return r.isPublic !== false && (r.status === "lobby" || r.status === "playing") && r.openSeats > 0 && (r.online ?? 0) > 0;
}

export class GroupLobby extends DurableObject<Env> {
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

  /** Cheap stats for the home page: what Quick play would join, and who is online. */
  async stats(): Promise<{ joinable: number; playersOnline: number }> {
    const now = Date.now();
    let joinable = 0, playersOnline = 0;
    for (const r of Object.values(this.rooms)) {
      if (now - r.updatedAt > STALE_MS) continue;
      playersOnline += r.online ?? 0;
      if (isJoinable(r)) joinable++;
    }
    return { joinable, playersOnline };
  }

  /** Find or create a public room and reserve a seat for playerId. */
  async quickplay(playerId: string, fresh = false, numPlayers: PlayerCount = DEFAULT_PLAYERS, botLevel: BotLevel = "normal", mission: MissionOpts = {}): Promise<string> {
    if (fresh) return this.createRoom(playerId, numPlayers, botLevel, mission);
    const now = Date.now();
    let dirty = false;
    for (const [c, r] of Object.entries(this.rooms)) {
      if (now - r.updatedAt > STALE_MS) { delete this.rooms[c]; dirty = true; }
    }
    if (dirty) await this.save();

    const candidates = Object.values(this.rooms)
      .filter(isJoinable)
      .sort((a, b) => (b.online ?? 0) - (a.online ?? 0) || b.updatedAt - a.updatedAt);
    for (const c of candidates) {
      const stub = this.env.GROUP_ROOM.get(this.env.GROUP_ROOM.idFromName(c.code));
      let ok = false;
      try { ok = await stub.reserve(playerId); } catch { ok = false; }
      if (ok) return c.code;
      // GroupRoom is full/gone/finished: drop the stale entry.
      delete this.rooms[c.code];
      await this.save();
    }

    return this.createRoom(playerId, DEFAULT_PLAYERS, "normal", {});
  }

  /** Create a brand-new public room, fill it with bots and start it right away. */
  private async createRoom(playerId: string, numPlayers: PlayerCount, botLevel: BotLevel, mission: MissionOpts): Promise<string> {
    for (let i = 0; i < 8; i++) {
      const code = generateCode();
      const stub = this.env.GROUP_ROOM.get(this.env.GROUP_ROOM.idFromName(code));
      const ok = await stub.init({ code, isPublic: true, numPlayers, hostId: null, reservePlayerId: playerId, startNow: true, botLevel, ...mission });
      if (ok) return code;
    }
    throw new Error("could not allocate room code");
  }
}
