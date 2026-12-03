// Prediction smoke test against a running `wrangler dev` (default http://localhost:8787).
// Creates a private 2-player room, connects a human who plays with the engine's bot,
// checks that the server bot moves, a round finishes, stats/quick play work.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:8787";
const WS = BASE.replace(/^http/, "ws");
const API = BASE + "/api/prediction";
const rid = () => "smoke-" + Math.random().toString(36).slice(2, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bundle the engine so the human client can use its bot (the engine is TypeScript source).
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = join(mkdtempSync(join(tmpdir(), "brsmoke-")), "engine.mjs");
execFileSync(join(root, "node_modules/.bin/esbuild"), [join(root, "packages/prediction-engine/src/index.ts"), "--bundle", "--format=esm", `--outfile=${out}`, "--log-level=error"]);
const { chooseBotAction } = await import(out);

async function post(path, body) {
  const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function get(path) {
  const r = await fetch(API + path);
  return { status: r.status, body: await r.json() };
}

const seen = { botEvents: new Set(), roundEnd: false, humanTurns: 0, errors: [] };

function client(code, name, playerId = rid(), canBot = false, botLevel = null) {
  const c = { playerId, name, seat: null, view: null, welcome: null, lastSent: -1, ws: new WebSocket(`${WS}/api/prediction/rooms/${code}/ws`) };
  c.ws.addEventListener("open", () => c.ws.send(JSON.stringify({ t: "hello", playerId, name, ...(canBot ? { canBot: true } : {}) })));
  c.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "botTurn") {
      c.botTurns = (c.botTurns ?? 0) + 1;
      if (c.botTurns === 1) c.firstBotTurnAt = Date.now();
      const act = chooseBotAction(m.view, m.level, Math.random, { budgetMs: 20 });
      setTimeout(() => send(c, { t: "botAction", seat: m.seat, action: act, version: m.view.version }), m.delayMs);
    } else if (m.t === "welcome") { c.welcome = m; c.seat = m.you.seat; }
    else if (m.t === "error") { seen.errors.push(m); console.log(name, "error", m.code, m.message); }
    else if (m.t === "state") {
      c.view = m.view;
      for (const e of m.events) {
        if (e.type === "roundEnd") seen.roundEnd = true;
        if (e.seat !== undefined && e.seat !== c.seat && ["bet", "play"].includes(e.type)) seen.botEvents.add(e.type);
      }
      play(c);
    }
  });
  return c;
}
const send = (c, msg) => c.ws.send(JSON.stringify(msg));

function play(c) {
  const v = c.view;
  if (!v || v.viewer === null || (v.phase !== "play" && v.phase !== "bet") || v.turn !== v.viewer || c.lastSent === v.version) return;
  c.lastSent = v.version;
  seen.humanTurns++;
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
send(A, { t: "action", version: stale + 7, action: { type: "play", card: 0 } });
await sleep(300);
const staleOk = seen.errors.some((e) => e.code === "stale");
seen.errors = seen.errors.filter((e) => e.code !== "stale");

for (let i = 0; i < 400 && !(seen.roundEnd && seen.botEvents.size > 0); i++) await sleep(500);
console.log("bot events seen:", [...seen.botEvents], "human turns:", seen.humanTurns, "round finished:", seen.roundEnd);
const playOk = seen.roundEnd && seen.botEvents.size > 0 && seen.errors.length === 0;

// 1b. delegated bots: hard + inhuman bots are computed by a canBot client; without one the server falls back (slowly) to normal.
async function delegated(level, canBot) {
  const id = rid();
  const cr = await post("/rooms", { playerId: id, isPublic: false, numPlayers: 2, botLevel: level === "inhuman" ? "hard" : level }); // the HTTP create route may not know "inhuman": switch via config
  if (cr.status !== 200) return { ok: false, why: "create " + cr.status };
  const cl = client(cr.body.code, "Dee", id, canBot);
  await sleep(500);
  send(cl, { t: "config", botLevel: level });
  send(cl, { t: "start" });
  const t0 = Date.now();
  let rounds = 0;
  // wait for the bot to play at least 6 moves
  while (Date.now() - t0 < 60000 && !((cl.view?.trickNo ?? 0) >= 3 || (cl.view?.round ?? 0) >= 1)) await sleep(300);
  const progressed = (cl.view?.trickNo ?? 0) >= 3 || (cl.view?.round ?? 0) >= 1;
  const elapsed = Date.now() - t0;
  cl.ws.close();
  return { ok: progressed && (!canBot || (cl.botTurns ?? 0) > 0), botTurns: cl.botTurns ?? 0, elapsed };
}
const dHard = await delegated("hard", true);
const dInh = await delegated("inhuman", true);
const dNone = await delegated("hard", false);
console.log("delegated", JSON.stringify({ dHard, dInh, dNone }));
const delOk = dHard.ok && dInh.ok && dNone.ok && dNone.botTurns === 0;
seen.errors = [];

// 2. stats & lobby
const stats = await (await fetch(BASE + "/api/stats")).json();
const statsOk = ["pick-and-play", "frame-0", "prediction"].every((k) => stats.games?.[k] && typeof stats.games[k].joinable === "number" && typeof stats.games[k].playersOnline === "number");
console.log("stats", JSON.stringify(stats), statsOk ? "ok" : "BAD");
const lob = (await get("/lobby")).body;
const lobOk = typeof lob.joinable === "number" && typeof lob.playersOnline === "number";

// 3. fresh quick play + validation
const idB = rid();
const fresh = await post("/quickplay", { playerId: idB, fresh: true });
const finfo = (await get(`/rooms/${fresh.body.code}`)).body;
const freshOk = fresh.status === 200 && finfo.numPlayers === 4 && finfo.isPublic && finfo.status === "playing" && finfo.botLevel === undefined && finfo.seats.every((s) => s.botLevel === undefined);
console.log("fresh game", fresh.body.code, finfo.numPlayers, finfo.status, freshOk ? "ok" : "BAD");
const bad3 = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 7 });
const badQp = await post("/quickplay", { playerId: idB, fresh: true, numPlayers: 1 });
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
const ok = delOk && lobbyOk && staleOk && playOk && statsOk && lobOk && freshOk && badOk && joinOk;
console.log({ delOk, lobbyOk, staleOk, playOk, statsOk, lobOk, freshOk, badOk, joinOk });
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
