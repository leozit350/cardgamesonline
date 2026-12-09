// Star Traders smoke test against a running `wrangler dev` (default http://localhost:8795).
// Creates a private 2-player room, connects a human who plays with the engine's bot,
// checks that the server bot plays whole turns, stats and quick play work.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:8795";
const WS = BASE.replace(/^http/, "ws");
const API = BASE + "/api/star-traders";
const rid = () => "smoke-" + Math.random().toString(36).slice(2, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bundle the engine so the human client can use its bot (the engine is TypeScript source).
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = join(mkdtempSync(join(tmpdir(), "stsmoke-")), "engine.mjs");
execFileSync(join(root, "node_modules/.bin/esbuild"), [join(root, "packages/star-traders-engine/src/index.ts"), "--bundle", "--format=esm", `--outfile=${out}`, "--log-level=error"]);
const { chooseBotAction } = await import(out);

async function post(path, body) {
  const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function get(path) {
  const r = await fetch(API + path);
  return { status: r.status, body: await r.json() };
}

const seen = { botEvents: new Set(), botTurnsDone: 0, humanTurnsDone: 0, humanSteps: 0, errors: [] };

function client(code, name, playerId = rid()) {
  const c = { playerId, name, seat: null, view: null, welcome: null, lastSent: -1, ws: new WebSocket(`${WS}/api/star-traders/rooms/${code}/ws`) };
  c.ws.addEventListener("open", () => c.ws.send(JSON.stringify({ t: "hello", playerId, name })));
  c.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "welcome") { c.welcome = m; c.seat = m.you.seat; }
    else if (m.t === "error") { seen.errors.push(m); console.log(name, "error", m.code, m.message); }
    else if (m.t === "state") {
      c.view = m.view;
      for (const e of m.events) {
        if (e.type === "endTurn") { if (e.seat === c.seat) seen.humanTurnsDone++; else seen.botTurnsDone++; }
        if (e.seat !== undefined && e.seat !== c.seat && ["explore", "reveal", "trade", "build", "colonize", "station", "mission", "endTurn"].includes(e.type)) seen.botEvents.add(e.type);
      }
      play(c);
    }
  });
  return c;
}
const send = (c, msg) => c.ws.send(JSON.stringify(msg));

function play(c) {
  const v = c.view;
  if (!v || v.viewer === null || v.phase === "gameOver" || v.turn !== v.viewer || c.lastSent === v.version) return;
  c.lastSent = v.version;
  seen.humanSteps++;
  send(c, { t: "action", version: v.version, action: chooseBotAction(v, "normal") });
}

// 1. private room, human + bot, host starts.
const idA = rid();
const created = await post("/rooms", { playerId: idA, isPublic: false, numPlayers: 2 });
if (created.status !== 200) throw new Error("create room failed " + created.status);
const code = created.body.code;
console.log("private room", code);
const A = client(code, "Alice", idA);
await sleep(600);
const lobbyInfo = (await get(`/rooms/${code}`)).body;
const lobbyOk = lobbyInfo.status === "lobby" && lobbyInfo.numPlayers === 2 && lobbyInfo.seats.filter((s) => s.kind === "human").length === 1;
send(A, { t: "start" });
await sleep(400);
const stale = A.view?.version ?? 0;
// A stale action must be rejected (no state change).
send(A, { t: "action", version: stale + 7, action: { type: "endTurn" } });
await sleep(200);
// A malformed action is refused.
send(A, { t: "action", version: stale, action: { type: "build", what: "deathStar" } });
await sleep(300);
const staleOk = seen.errors.some((e) => e.code === "stale") && seen.errors.some((e) => e.code === "bad_action");
seen.errors = seen.errors.filter((e) => e.code !== "stale" && e.code !== "bad_action");

for (let i = 0; i < 360 && !(seen.botTurnsDone >= 2 && seen.humanTurnsDone >= 2); i++) await sleep(500);
console.log("bot events seen:", [...seen.botEvents], "human steps:", seen.humanSteps, "turns done (human, bot):", seen.humanTurnsDone, seen.botTurnsDone);
const playOk = seen.botTurnsDone >= 2 && seen.humanTurnsDone >= 2 && seen.botEvents.has("explore") && seen.errors.length === 0;

// 2. stats & lobby
const stats = await (await fetch(BASE + "/api/stats")).json();
const statsOk = ["pick-and-play", "bazaar-run", "star-traders"].every((k) => stats.games?.[k] && typeof stats.games[k].joinable === "number" && typeof stats.games[k].playersOnline === "number");
console.log("stats", JSON.stringify(stats), statsOk ? "ok" : "BAD");
const lob = (await get("/lobby")).body;
const lobOk = typeof lob.joinable === "number" && typeof lob.playersOnline === "number";

// 3. fresh quick play + validation
const idB = rid();
const fresh = await post("/quickplay", { playerId: idB, fresh: true });
const finfo = (await get(`/rooms/${fresh.body.code}`)).body;
const freshOk = fresh.status === 200 && finfo.numPlayers === 2 && finfo.isPublic && finfo.status === "playing" && finfo.botLevel === undefined && finfo.seats.every((s) => s.botLevel === undefined);
console.log("fresh game", fresh.body.code, finfo.numPlayers, finfo.status, freshOk ? "ok" : "BAD");
const bad3 = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 3 });
const badQp = await post("/quickplay", { playerId: idB, fresh: true, numPlayers: 3 });
const badOk = bad3.status === 400 && badQp.status === 400 && (await get("/rooms/ZZZZZ")).status === 404;

// 4. quick play joins a room that has a human online (join A's fresh room via a second human).
const B = client(fresh.body.code, "Bob", idB);
await sleep(500);
const idC = rid();
const qp = await post("/quickplay", { playerId: idC });
const C = client(qp.body.code, "Cleo", idC);
await sleep(500);
const joinOk = qp.status === 200 && B.seat !== null && C.seat !== null;
console.log("quickplay joined", qp.body.code, "seats", B.seat, C.seat, joinOk ? "ok" : "BAD");

A.ws.close(); B.ws.close(); C.ws.close();
const ok = lobbyOk && staleOk && playOk && statsOk && lobOk && freshOk && badOk && joinOk;
console.log({ lobbyOk, staleOk, playOk, statsOk, lobOk, freshOk, badOk, joinOk });
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
