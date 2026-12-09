// Card Games Online worker entry point (currently hosts one game: Pick & Play).
//
// Multi-game layout: every game owns its Durable Object classes (e.g. Room/Lobby for
// Pick & Play) and its routes. Existing Pick & Play routes are unprefixed (/api/rooms,
// /api/quickplay, /api/lobby) for compatibility; NEW games must use /api/<gameId>/...
// (e.g. /api/<gameId>/rooms/:code/ws). GET /api/stats aggregates one entry per game,
// keyed by the same id as `statsKey` in apps/web/src/games/registry.ts; each game's stats
// must come from a single cheap call to its own lobby/registry DO (no per-room fan-out).
//
// Routes for Pick & Play (see packages/engine/src/protocol.ts):
//   GET  /                        health text
//   GET  /api/stats               -> {games: {"pick-and-play": {playersOnline, joinable}}}  (hub page)
//   POST /api/quickplay           body {playerId, fresh?, numPlayers?} -> {code}  (fresh: always create a new public game)
//   GET  /api/lobby               -> {joinable, playersOnline}
//   POST /api/rooms               body {playerId, isPublic, numPlayers, botLevel?} -> {code}
//   GET  /api/rooms/:code         -> RoomInfo (404 if missing)
//   GET  /api/rooms/:code/ws      WebSocket upgrade, handled by the Room Durable Object
// Routes for Frame-0 (see packages/frame-0-engine/src/protocol.ts), same shapes under /api/frame-0/:
//   POST /api/frame-0/quickplay, GET /api/frame-0/lobby, POST /api/frame-0/rooms,
//   GET  /api/frame-0/rooms/:code, GET /api/frame-0/rooms/:code/ws   (Frame0Room / Frame0Lobby DOs)
// Routes for Bazaar Run (2 players only, see packages/bazaar-run-engine/src/protocol.ts), same shapes under /api/bazaar-run/
//   (BazaarRoom / BazaarLobby DOs).
// Routes for Prediction (2-6 players, see packages/prediction-engine/src/protocol.ts), same shapes under /api/prediction/
//   (PredictionRoom / PredictionLobby DOs).
// Routes for Beetle Craps (2-6 players, see packages/beetle-craps-engine/src/protocol.ts), same shapes under /api/beetle-craps/
//   (BeetleRoom / BeetleLobby DOs).
// Routes for The Wolf in the Woods (2 players only, see packages/wolf-in-the-forest-engine/src/protocol.ts), same shapes under
//   /api/wolf-in-the-forest/ (WolfRoom / WolfLobby DOs).
// Routes for The Group (3-5 players, cooperative; see packages/the-group-engine/src/protocol.ts), same shapes under
//   /api/the-group/ (GroupRoom / GroupLobby DOs); rooms and fresh quickplay bodies also take optional
//   mode ("campaign"|"free"), mission (1-30) and targetDifficulty.
// Routes for Quantum Cats (2-5 players, see packages/quantum-cats-engine/src/protocol.ts), same shapes under
//   /api/quantum-cats/ (QuantumRoom / QuantumLobby DOs).
// The client sends its own random playerId so the server can reserve a seat for it
// (30 s) before it opens the WebSocket. CORS origins come from env ALLOWED_ORIGINS
// (comma separated, "*" allowed). Durable Objects: Room (one per code), Lobby (singleton).

import { DEFAULT_PLAYERS, isPlayerCount } from "@pnp/engine";
import { DEFAULT_PLAYERS as F0_DEFAULT_PLAYERS, isPlayerCount as isF0PlayerCount } from "@cgo/frame-0-engine";
import { DEFAULT_PLAYERS as BR_DEFAULT_PLAYERS, isPlayerCount as isBrPlayerCount } from "@cgo/bazaar-run-engine";
import { DEFAULT_PLAYERS as IN_DEFAULT_PLAYERS, isPlayerCount as isInPlayerCount } from "@cgo/insurrection-engine";
import { DEFAULT_PLAYERS as PR_DEFAULT_PLAYERS, isPlayerCount as isPrPlayerCount } from "@cgo/prediction-engine";
import { DEFAULT_PLAYERS as BC_DEFAULT_PLAYERS, isPlayerCount as isBcPlayerCount } from "@cgo/beetle-craps-engine";
import { DEFAULT_PLAYERS as WF_DEFAULT_PLAYERS, isPlayerCount as isWfPlayerCount, type BotLevelName } from "@cgo/wolf-in-the-forest-engine";
import { DEFAULT_PLAYERS as TG_DEFAULT_PLAYERS, CAMPAIGN_MISSIONS as TG_MISSIONS, isPlayerCount as isTgPlayerCount, maxTarget as tgMaxTarget } from "@cgo/the-group-engine";
import { DEFAULT_PLAYERS as QC_DEFAULT_PLAYERS, isPlayerCount as isQcPlayerCount, type BotLevelName as QcBotLevel } from "@cgo/quantum-cats-engine";
import type { Env } from "./env";
import { CODE_RE, generateCode, originAllowed, validPlayerId } from "./util";
// Ninety-Nine Up (2-8 players): routes under /api/ninety-nine-up/ live in ./ninety-nine-up/routes.ts (NinetyNineRoom / NinetyNineLobby DOs).
import { handleNinetyNine, ninetyNineStats } from "./ninety-nine-up/routes";
import { handleStar, starStats } from "./star-traders/routes";

export { Room } from "./room";
export { Lobby } from "./lobby";
export { Frame0Room } from "./frame-0/room";
export { Frame0Lobby } from "./frame-0/lobby";
export { BazaarRoom } from "./bazaar-run/room";
export { BazaarLobby } from "./bazaar-run/lobby";
export { InsurrectionRoom } from "./insurrection/room";
export { InsurrectionLobby } from "./insurrection/lobby";
export { PredictionRoom } from "./prediction/room";
export { PredictionLobby } from "./prediction/lobby";
export { BeetleRoom } from "./beetle-craps/room";
export { BeetleLobby } from "./beetle-craps/lobby";
export { WolfRoom } from "./wolf-in-the-forest/room";
export { WolfLobby } from "./wolf-in-the-forest/lobby";
export { GroupRoom } from "./the-group/room";
export { GroupLobby } from "./the-group/lobby";
export { QuantumRoom } from "./quantum-cats/room";
export { QuantumLobby } from "./quantum-cats/lobby";
export { StarRoom } from "./star-traders/room";
export { StarLobby } from "./star-traders/lobby";
export { NinetyNineRoom } from "./ninety-nine-up/room";
export { NinetyNineLobby } from "./ninety-nine-up/lobby";

function corsHeaders(env: Env, req: Request): Record<string, string> {
  const allow = originAllowed(env, req.headers.get("Origin"));
  const h: Record<string, string> = { Vary: "Origin" };
  if (allow) {
    h["Access-Control-Allow-Origin"] = allow;
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...cors } });
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const text = await req.text();
    if (text.length > 4096) return {};
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Optional The Group mission settings from a request body; null when invalid. */
function parseMissionOpts(body: Record<string, unknown>, n: number): { mode?: "campaign" | "free"; mission?: number; targetDifficulty?: number } | null {
  const out: { mode?: "campaign" | "free"; mission?: number; targetDifficulty?: number } = {};
  if (body.mode !== undefined) {
    if (body.mode !== "campaign" && body.mode !== "free") return null;
    out.mode = body.mode;
  }
  if (body.mission !== undefined) {
    if (typeof body.mission !== "number" || !Number.isInteger(body.mission) || body.mission < 1 || body.mission > TG_MISSIONS) return null;
    out.mission = body.mission;
  }
  if (body.targetDifficulty !== undefined) {
    const t = body.targetDifficulty;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > tgMaxTarget(n as 3 | 4 | 5)) return null;
    out.targetDifficulty = t;
  }
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const cors = corsHeaders(env, req);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (path === "/" && req.method === "GET") return new Response("Card Games Online server OK\n", { headers: { "Content-Type": "text/plain", ...cors } });

    try {
      if (path === "/api/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/stats" && req.method === "GET") {
        // One entry per game; add future games here (each from its own lobby DO).
        const pnp = await env.LOBBY.get(env.LOBBY.idFromName("lobby")).stats();
        const games: Record<string, { joinable: number; playersOnline: number }> = { "pick-and-play": pnp };
        try {
          games["frame-0"] = await env.FRAME0_LOBBY.get(env.FRAME0_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("frame-0 stats failed", e);
        }
        try {
          games["bazaar-run"] = await env.BAZAAR_LOBBY.get(env.BAZAAR_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("bazaar-run stats failed", e);
        }
        try {
          games["the-group"] = await env.GROUP_LOBBY.get(env.GROUP_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("the-group stats failed", e);
        }
        try {
          games["wolf-in-the-forest"] = await env.WOLF_LOBBY.get(env.WOLF_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("wolf-in-the-forest stats failed", e);
        }
        try {
          games["quantum-cats"] = await env.QUANTUM_LOBBY.get(env.QUANTUM_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("quantum-cats stats failed", e);
        }
        try {
          games["prediction"] = await env.PREDICTION_LOBBY.get(env.PREDICTION_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("prediction stats failed", e);
        }
        try {
          games["beetle-craps"] = await env.BEETLE_LOBBY.get(env.BEETLE_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("beetle-craps stats failed", e);
        }
        try {
          games["insurrection"] = await env.INSURRECTION_LOBBY.get(env.INSURRECTION_LOBBY.idFromName("lobby")).stats();
        } catch (e) {
          console.error("insurrection stats failed", e);
        }
        try {
          games["ninety-nine-up"] = await ninetyNineStats(env);
        } catch (e) {
          console.error("ninety-nine-up stats failed", e);
        }
        try {
          games["star-traders"] = await starStats(env);
        } catch (e) {
          console.error("star-traders stats failed", e);
        }
        return json({ games }, 200, { ...cors, "Cache-Control": "no-store" });
      }

      if (path === "/api/lobby" && req.method === "GET") {
        const lobby = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? DEFAULT_PLAYERS : body.numPlayers;
        if (!isPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.ROOM.get(env.ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const nn = await handleNinetyNine(req, path, env, cors);
      if (nn) return nn;
      const st = await handleStar(req, path, env, cors);
      if (st) return st;

      // ---- Frame-0 ----
      if (path === "/api/frame-0/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.FRAME0_LOBBY.get(env.FRAME0_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = F0_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isF0PlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/frame-0/lobby" && req.method === "GET") {
        const lobby = env.FRAME0_LOBBY.get(env.FRAME0_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/frame-0/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? F0_DEFAULT_PLAYERS : body.numPlayers;
        if (!isF0PlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.FRAME0_ROOM.get(env.FRAME0_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const fm = path.match(/^\/api\/frame-0\/rooms\/([^/]+)(\/ws)?$/);
      if (fm && req.method === "GET") {
        const code = decodeURIComponent(fm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.FRAME0_ROOM.get(env.FRAME0_ROOM.idFromName(code));
        if (fm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- Bazaar Run ----
      if (path === "/api/bazaar-run/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.BAZAAR_LOBBY.get(env.BAZAAR_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = BR_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isBrPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/bazaar-run/lobby" && req.method === "GET") {
        const lobby = env.BAZAAR_LOBBY.get(env.BAZAAR_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/bazaar-run/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? BR_DEFAULT_PLAYERS : body.numPlayers;
        if (!isBrPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.BAZAAR_ROOM.get(env.BAZAAR_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const bm = path.match(/^\/api\/bazaar-run\/rooms\/([^/]+)(\/ws)?$/);
      if (bm && req.method === "GET") {
        const code = decodeURIComponent(bm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.BAZAAR_ROOM.get(env.BAZAAR_ROOM.idFromName(code));
        if (bm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- The Group ----
      if (path === "/api/the-group/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.GROUP_LOBBY.get(env.GROUP_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = TG_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isTgPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const mo = parseMissionOpts(body, n);
        if (!mo) return json({ error: "bad_mission" }, 400, cors);
        const code = await lobby.quickplay(body.playerId, fresh, n, level, mo);
        return json({ code }, 200, cors);
      }

      if (path === "/api/the-group/lobby" && req.method === "GET") {
        const lobby = env.GROUP_LOBBY.get(env.GROUP_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/the-group/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? TG_DEFAULT_PLAYERS : body.numPlayers;
        if (!isTgPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        const mo = parseMissionOpts(body, n);
        if (!mo) return json({ error: "bad_mission" }, 400, cors);
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.GROUP_ROOM.get(env.GROUP_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel, ...mo });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const gm = path.match(/^\/api\/the-group\/rooms\/([^/]+)(\/ws)?$/);
      if (gm && req.method === "GET") {
        const code = decodeURIComponent(gm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.GROUP_ROOM.get(env.GROUP_ROOM.idFromName(code));
        if (gm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- The Wolf in the Woods ----
      if (path === "/api/wolf-in-the-forest/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.WOLF_LOBBY.get(env.WOLF_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = WF_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isWfPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: BotLevelName = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/wolf-in-the-forest/lobby" && req.method === "GET") {
        const lobby = env.WOLF_LOBBY.get(env.WOLF_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/wolf-in-the-forest/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? WF_DEFAULT_PLAYERS : body.numPlayers;
        if (!isWfPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as BotLevelName | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.WOLF_ROOM.get(env.WOLF_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const wm = path.match(/^\/api\/wolf-in-the-forest\/rooms\/([^/]+)(\/ws)?$/);
      if (wm && req.method === "GET") {
        const code = decodeURIComponent(wm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.WOLF_ROOM.get(env.WOLF_ROOM.idFromName(code));
        if (wm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- Quantum Cats ----
      if (path === "/api/quantum-cats/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.QUANTUM_LOBBY.get(env.QUANTUM_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = QC_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isQcPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: QcBotLevel = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/quantum-cats/lobby" && req.method === "GET") {
        const lobby = env.QUANTUM_LOBBY.get(env.QUANTUM_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/quantum-cats/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? QC_DEFAULT_PLAYERS : body.numPlayers;
        if (!isQcPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as QcBotLevel | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.QUANTUM_ROOM.get(env.QUANTUM_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const qm = path.match(/^\/api\/quantum-cats\/rooms\/([^/]+)(\/ws)?$/);
      if (qm && req.method === "GET") {
        const code = decodeURIComponent(qm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.QUANTUM_ROOM.get(env.QUANTUM_ROOM.idFromName(code));
        if (qm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- Prediction ----
      if (path === "/api/prediction/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.PREDICTION_LOBBY.get(env.PREDICTION_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = PR_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isPrPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/prediction/lobby" && req.method === "GET") {
        const lobby = env.PREDICTION_LOBBY.get(env.PREDICTION_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/prediction/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? PR_DEFAULT_PLAYERS : body.numPlayers;
        if (!isPrPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.PREDICTION_ROOM.get(env.PREDICTION_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const pm = path.match(/^\/api\/prediction\/rooms\/([^/]+)(\/ws)?$/);
      if (pm && req.method === "GET") {
        const code = decodeURIComponent(pm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.PREDICTION_ROOM.get(env.PREDICTION_ROOM.idFromName(code));
        if (pm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- Beetle Craps ----
      if (path === "/api/beetle-craps/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.BEETLE_LOBBY.get(env.BEETLE_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = BC_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isBcPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/beetle-craps/lobby" && req.method === "GET") {
        const lobby = env.BEETLE_LOBBY.get(env.BEETLE_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/beetle-craps/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? BC_DEFAULT_PLAYERS : body.numPlayers;
        if (!isBcPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.BEETLE_ROOM.get(env.BEETLE_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const bcm = path.match(/^\/api\/beetle-craps\/rooms\/([^/]+)(\/ws)?$/);
      if (bcm && req.method === "GET") {
        const code = decodeURIComponent(bcm[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.BEETLE_ROOM.get(env.BEETLE_ROOM.idFromName(code));
        if (bcm[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      // ---- Insurrection ----
      if (path === "/api/insurrection/quickplay" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const lobby = env.INSURRECTION_LOBBY.get(env.INSURRECTION_LOBBY.idFromName("lobby"));
        const fresh = body.fresh === true;
        let n = IN_DEFAULT_PLAYERS;
        if (body.numPlayers !== undefined) {
          if (!isInPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
          n = body.numPlayers;
        }
        let level: "easy" | "normal" | "hard" | "inhuman" = "normal";
        if (body.botLevel !== undefined) {
          if (body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
          level = body.botLevel;
        }
        const code = await lobby.quickplay(body.playerId, fresh, n, level);
        return json({ code }, 200, cors);
      }

      if (path === "/api/insurrection/lobby" && req.method === "GET") {
        const lobby = env.INSURRECTION_LOBBY.get(env.INSURRECTION_LOBBY.idFromName("lobby"));
        return json(await lobby.stats(), 200, cors);
      }

      if (path === "/api/insurrection/rooms" && req.method === "POST") {
        const body = await readBody(req);
        if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
        const n = body.numPlayers === undefined ? IN_DEFAULT_PLAYERS : body.numPlayers;
        if (!isInPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
        const isPublic = body.isPublic === true;
        if (body.botLevel !== undefined && body.botLevel !== "easy" && body.botLevel !== "normal" && body.botLevel !== "hard" && body.botLevel !== "inhuman") return json({ error: "bad_bot_level" }, 400, cors);
        const botLevel = body.botLevel as "easy" | "normal" | "hard" | "inhuman" | undefined;
        for (let i = 0; i < 8; i++) {
          const code = generateCode();
          const room = env.INSURRECTION_ROOM.get(env.INSURRECTION_ROOM.idFromName(code));
          const ok = await room.init({ code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false, botLevel });
          if (ok) return json({ code }, 200, cors);
        }
        return json({ error: "no_code" }, 503, cors);
      }

      const im = path.match(/^\/api\/insurrection\/rooms\/([^/]+)(\/ws)?$/);
      if (im && req.method === "GET") {
        const code = decodeURIComponent(im[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.INSURRECTION_ROOM.get(env.INSURRECTION_ROOM.idFromName(code));
        if (im[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }

      const m = path.match(/^\/api\/rooms\/([^/]+)(\/ws)?$/);
      if (m && req.method === "GET") {
        const code = decodeURIComponent(m[1]).toUpperCase();
        if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
        const stub = env.ROOM.get(env.ROOM.idFromName(code));
        if (m[2]) {
          if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade_required" }, 426, cors);
          const origin = req.headers.get("Origin");
          if (origin && !originAllowed(env, origin)) return json({ error: "origin_not_allowed" }, 403, cors);
          return stub.fetch(req);
        }
        const info = await stub.info();
        if (!info) return json({ error: "not_found" }, 404, cors);
        return json(info, 200, cors);
      }
    } catch (e) {
      console.error("request failed", e);
      return json({ error: "internal" }, 500, cors);
    }
    return json({ error: "not_found" }, 404, cors);
  },
} satisfies ExportedHandler<Env>;
