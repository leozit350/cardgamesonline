// Ninety-Nine Up smoke test against a running `wrangler dev` (default http://localhost:8787; BASE=<url> to override).
// Private 3-player Sudden death room (human + bots): server bots move and the game finishes.
// Private 2-player Tokens room: a bust ends a round and the next round starts. Then stats, lobby,
// fresh quick play, validation and quick play joining a game with a human online.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:8787";
const WS = BASE.replace(/^http/, "ws");
const API = BASE + "/api/ninety-nine-up";
const rid = () => "smoke-" + Math.random().toString(36).slice(2, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = join(mkdtempSync(join(tmpdir(), "nnsmoke-")), "engine.mjs");
execFileSync(join(root, "node_modules/.bin/esbuild"), [join(root, "packages/ninety-nine-up-engine/src/index.ts"), "--bundle", "--format=esm", `--outfile=${out}`, "--log-level=error"]);
const { chooseBotAction } = await import(out);

async function post(path, body) {
  const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function get(path) {
  const r = await fetch(API + path);
  return { status: r.status, body: await r.json() };
}

const errors = [];
function client(code, name, playerId = rid(), opts = {}) {
  const c = { playerId, name, seat: null, view: null, lastSent: -1, botPlays: 0, busts: 0, starts: 0, gameOver: false, ws: new WebSocket(`${WS}/api/ninety-nine-up/rooms/${code}/ws`) };
  c.ws.addEventListener("open", () => c.ws.send(JSON.stringify({ t: "hello", playerId, name })));
  c.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "welcome") c.seat = m.you.seat;
    else if (m.t === "error") { errors.push(m); console.log(name, "error", m.code, m.message); }
    else if (m.t === "state") {
      c.view = m.view;
      for (const e of m.events) {
        if (e.type === "play" && e.seat !== c.seat) c.botPlays++;
        if (e.type === "bust") c.busts++;
        if (e.type === "start") c.starts++;
        if (e.type === "gameOver") c.gameOver = true;
      }
      if (opts.autoplay !== false) play(c);
    }
  });
  return c;
}
const send = (c, msg) => c.ws.send(JSON.stringify(msg));
function play(c) {
  const v = c.view;
  if (!v || v.viewer === null || v.phase !== "play" || v.turn !== v.viewer || c.lastSent === v.version) return;
  c.lastSent = v.version;
  send(c, { t: "action", version: v.version, action: chooseBotAction(v, "normal") });
}

// 1. Sudden death, 3 players: plays to the end.
const idA = rid();
const created = await post("/rooms", { playerId: idA, isPublic: false, numPlayers: 3, mode: "sudden", botLevel: "hard" });
if (created.status !== 200) throw new Error("create room failed " + created.status);
const code = created.body.code;
const info0 = (await get(`/rooms/${code}`)).body;
const lobbyOk = info0.status === "lobby" && info0.mode === "sudden" && info0.numPlayers === 3;
const A = client(code, "Alice", idA);
await sleep(600);
send(A, { t: "start" });
await sleep(500);
send(A, { t: "action", version: (A.view?.version ?? 0) + 7, action: { type: "play", card: 1 } });
await sleep(300);
const staleOk = errors.some((e) => e.code === "stale");
errors.splice(0);
for (let i = 0; i < 400 && !A.gameOver; i++) await sleep(250);
const suddenOk = A.gameOver && A.botPlays > 0 && A.view?.mode === "sudden" && A.view.seats.filter((s) => s.alive).length === 1;
console.log("sudden death: game over", A.gameOver, "bot plays", A.botPlays, "busts", A.busts, suddenOk ? "ok" : "BAD");

// 2. Tokens, 2 players: a bust ends the round, nextRound deals a new one.
const idT = rid();
const t = await post("/rooms", { playerId: idT, isPublic: false, numPlayers: 2 });
const T = client(t.body.code, "Tess", idT);
await sleep(500);
send(T, { t: "start" });
for (let i = 0; i < 400 && T.busts === 0; i++) await sleep(250);
await sleep(300);
const roundEnded = T.view?.phase === "roundEnd" || T.view?.phase === "gameOver";
if (T.view?.phase === "roundEnd") send(T, { t: "nextRound" });
await sleep(800);
const tokensOk = roundEnded && T.busts > 0 && T.view?.mode === "tokens" && (T.view.phase === "gameOver" || (T.starts >= 2 && T.view.round >= 2));
console.log("tokens: busts", T.busts, "starts", T.starts, "round", T.view?.round, tokensOk ? "ok" : "BAD");

// 3. stats & lobby
const stats = await (await fetch(BASE + "/api/stats")).json();
const statsOk = ["pick-and-play", "ninety-nine-up"].every((k) => stats.games?.[k] && typeof stats.games[k].joinable === "number" && typeof stats.games[k].playersOnline === "number");
console.log("stats", JSON.stringify(stats.games?.["ninety-nine-up"]), statsOk ? "ok" : "BAD");
const lob = (await get("/lobby")).body;
const lobOk = typeof lob.joinable === "number" && typeof lob.playersOnline === "number";

// 4. fresh quick play (always Tokens) + validation
const idB = rid();
const fresh = await post("/quickplay", { playerId: idB, fresh: true, numPlayers: 5 });
const finfo = (await get(`/rooms/${fresh.body.code}`)).body;
const freshOk = fresh.status === 200 && finfo.numPlayers === 5 && finfo.isPublic && finfo.mode === "tokens" && finfo.status === "playing" && finfo.seats.every((s) => s.botLevel === undefined);
console.log("fresh game", fresh.body.code, finfo.numPlayers, finfo.status, freshOk ? "ok" : "BAD");
const bad9 = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 9 });
const badMode = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 4, mode: "chaos" });
const pubSudden = await post("/rooms", { playerId: idB, isPublic: true, numPlayers: 4, mode: "sudden" });
const pubInfo = (await get(`/rooms/${pubSudden.body.code}`)).body;
const badOk = bad9.status === 400 && badMode.status === 400 && (await get("/rooms/ZZZZZ")).status === 404 && pubInfo.mode === "tokens";

// 5. quick play joins the fresh room (it has a human online).
const B = client(fresh.body.code, "Bob", idB);
await sleep(600);
const idC = rid();
const qp = await post("/quickplay", { playerId: idC });
const C = client(qp.body.code, "Cleo", idC);
await sleep(600);
const joinOk = qp.status === 200 && B.seat !== null && C.seat !== null && qp.body.code === fresh.body.code;
console.log("quickplay joined", qp.body.code, "seats", B.seat, C.seat, joinOk ? "ok" : "BAD");

for (const c of [A, T, B, C]) c.ws.close();
const ok = lobbyOk && staleOk && suddenOk && tokensOk && statsOk && lobOk && freshOk && badOk && joinOk && errors.length === 0;
console.log({ lobbyOk, staleOk, suddenOk, tokensOk, statsOk, lobOk, freshOk, badOk, joinOk, errors: errors.length });
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
