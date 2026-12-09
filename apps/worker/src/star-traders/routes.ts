// HTTP routes for Star Traders under /api/star-traders/ (see packages/star-traders-engine/src/protocol.ts).
// Kept in its own file so the shared entry point only needs one call.
import { DEFAULT_PLAYERS, isBotLevel, isPlayerCount } from "@cgo/star-traders-engine";
import type { Env } from "../env";
import { CODE_RE, generateCode, originAllowed, validPlayerId } from "../util";

const P = "/api/star-traders";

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

/** Live numbers for GET /api/stats. */
export function starStats(env: Env) {
  return env.STAR_LOBBY.get(env.STAR_LOBBY.idFromName("lobby")).stats();
}

/** Returns a Response for /api/star-traders/... paths, or null when the path is not ours. */
export async function handleStar(req: Request, path: string, env: Env, cors: Record<string, string>): Promise<Response | null> {
  if (!path.startsWith(P + "/")) return null;
  const lobby = () => env.STAR_LOBBY.get(env.STAR_LOBBY.idFromName("lobby"));

  if (path === `${P}/quickplay` && req.method === "POST") {
    const body = await readBody(req);
    if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
    let n = DEFAULT_PLAYERS;
    if (body.numPlayers !== undefined) {
      if (!isPlayerCount(body.numPlayers)) return json({ error: "bad_num_players" }, 400, cors);
      n = body.numPlayers;
    }
    let level: "easy" | "normal" | "hard" = "normal";
    if (body.botLevel !== undefined) {
      if (!isBotLevel(body.botLevel)) return json({ error: "bad_bot_level" }, 400, cors);
      level = body.botLevel;
    }
    const code = await lobby().quickplay(body.playerId, body.fresh === true, n, level);
    return json({ code }, 200, cors);
  }

  if (path === `${P}/lobby` && req.method === "GET") return json(await lobby().stats(), 200, cors);

  if (path === `${P}/rooms` && req.method === "POST") {
    const body = await readBody(req);
    if (!validPlayerId(body.playerId)) return json({ error: "bad_player_id" }, 400, cors);
    const n = body.numPlayers === undefined ? DEFAULT_PLAYERS : body.numPlayers;
    if (!isPlayerCount(n)) return json({ error: "bad_num_players" }, 400, cors);
    if (body.botLevel !== undefined && !isBotLevel(body.botLevel)) return json({ error: "bad_bot_level" }, 400, cors);
    const isPublic = body.isPublic === true;
    for (let i = 0; i < 8; i++) {
      const code = generateCode();
      const room = env.STAR_ROOM.get(env.STAR_ROOM.idFromName(code));
      const ok = await room.init({
        code, isPublic, numPlayers: n, hostId: body.playerId, reservePlayerId: body.playerId, startNow: false,
        botLevel: body.botLevel as "easy" | "normal" | "hard" | undefined,
      });
      if (ok) return json({ code }, 200, cors);
    }
    return json({ error: "no_code" }, 503, cors);
  }

  const m = path.match(/^\/api\/star-traders\/rooms\/([^/]+)(\/ws)?$/);
  if (m && req.method === "GET") {
    const code = decodeURIComponent(m[1]).toUpperCase();
    if (!CODE_RE.test(code)) return json({ error: "not_found" }, 404, cors);
    const stub = env.STAR_ROOM.get(env.STAR_ROOM.idFromName(code));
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
  return null;
}
