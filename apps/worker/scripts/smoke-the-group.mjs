// The Group smoke test against a running `wrangler dev` (default http://localhost:8787).
// Private 4-player room: a human plays with the engine's bots through draft (incl. passing), the distress-signal vote,
// communication and play; the mission ends and the server auto-starts the next one. A second room with four scripted
// humans checks the unanimous signal (card passing), predictions and the "new tasks" retry.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:8787";
const WS = BASE.replace(/^http/, "ws");
const API = BASE + "/api/the-group";
const rid = () => "smoke-" + Math.random().toString(36).slice(2, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = join(mkdtempSync(join(tmpdir(), "tgsmoke-")), "engine.mjs");
execFileSync(join(root, "node_modules/.bin/esbuild"), [join(root, "packages/the-group-engine/src/index.ts"), "--bundle", "--format=esm", `--outfile=${out}`, "--log-level=error"]);
const { chooseBotAction, trueFacts } = await import(out);

async function post(path, body) {
  const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function get(path) {
  const r = await fetch(API + path);
  return { status: r.status, body: await r.json() };
}

const seen = { taskTaken: 0, signalVotes: 0, passed: 0, signalDone: false, predicted: 0, commHuman: false, plays: 0, botPlays: 0, ended: null, next: false, errors: [] };
let called = false;

function client(code, name, playerId = rid(), drive = false, vote = null) {
  const c = { playerId, name, seat: null, view: null, lastSent: -1, commSent: false, vote, ws: new WebSocket(`${WS}/api/the-group/rooms/${code}/ws`) };
  c.ws.addEventListener("open", () => c.ws.send(JSON.stringify({ t: "hello", playerId, name })));
  c.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "welcome") c.seat = m.you.seat;
    else if (m.t === "room") c.seat = m.youSeat;
    else if (m.t === "error") { seen.errors.push(m); }
    else if (m.t === "state") {
      c.view = m.view;
      if (!drive) return;
      for (const e of m.events) {
        if (e.type === "taskTaken") seen.taskTaken++;
        if (e.type === "signalVote") seen.signalVotes++;
        if (e.type === "predicted") seen.predicted++;
        if (e.type === "cardPassed") seen.passed++;
        if (e.type === "signalDone") seen.signalDone = true;
        if (e.type === "play") { seen.plays++; if (e.seat !== c.seat) seen.botPlays++; }
        if (e.type === "missionEnd" && !seen.ended) seen.ended = { mission: m.view.mission, attempt: m.view.attempt };
      }
      if (seen.ended && !seen.next && m.view.phase === "draft" && (m.view.mission !== seen.ended.mission || m.view.attempt !== seen.ended.attempt)) seen.next = true;
      step(c);
    }
  });
  return c;
}
const send = (c, msg) => c.ws.send(JSON.stringify(msg));

function step(c) {
  const v = c.view;
  if (!v || v.viewer === null || c.lastSent === v.version) return;
  const me = v.viewer;
  let action = null;
  if (v.phase === "draft" && v.turn === me) action = chooseBotAction(v, "normal");
  else if (v.phase === "signal" && v.signal) {
    if (v.signal.step === "vote" && v.turn === me) {
      const earlier = v.signal.votes.find((x) => x === "left" || x === "right");
      action = c.vote ? { type: "signalVote", choice: earlier ?? c.vote } : !called ? (called = true, { type: "signalVote", choice: "left" }) : { type: "signalVote", choice: "none" };
    }
    else if (v.signal.step === "pass" && !v.seats[me].picked) action = chooseBotAction(v, "normal");
  } else if (v.phase === "predict") {
    if (v.tasks.some((t) => t.owner === me && t.prediction === null && !t.predicted)) action = chooseBotAction(v, "normal");
  } else if (v.phase === "play") {
    // Communicate out of turn once, while the trick is empty.
    const hand = v.seats[me].hand ?? [];
    if (!c.commSent && v.trick.length === 0 && !v.seats[me].commUsed && v.modifiers.every((m) => m.type !== "noComm")) {
      const card = hand.find((x) => x.suit !== "trump");
      if (card) {
        c.commSent = true;
        c.lastSent = v.version;
        seen.commHuman = true;
        return send(c, { t: "action", version: v.version, action: { type: "communicate", cardId: card.id, fact: trueFacts(hand, card)[0] } });
      }
    }
    if (v.revealPending.includes(me)) { action = { type: "passReveal" }; seen.revealPass = (seen.revealPass ?? 0) + 1; }
    else if (v.turn === me && v.revealPending.length === 0) action = chooseBotAction(v, "normal");
  }
  if (!action) return;
  c.lastSent = v.version;
  send(c, { t: "action", version: v.version, action });
}

// 1. private room, host starts (campaign mission 1, 4 players, 3 bots).
const idA = rid();
const created = await post("/rooms", { playerId: idA, isPublic: false, numPlayers: 4, botLevel: "hard", mode: "campaign", mission: 1 });
if (created.status !== 200) throw new Error("create room failed " + created.status);
const code = created.body.code;
console.log("private room", code);
const A = client(code, "Alice", idA, true);
await sleep(600);
const lobbyInfo = (await get(`/rooms/${code}`)).body;
const lobbyOk = lobbyInfo.status === "lobby" && lobbyInfo.numPlayers === 4 && lobbyInfo.mission?.mode === "campaign" && lobbyInfo.mission?.mission === 1 && lobbyInfo.botLevel === "hard";
send(A, { t: "config", numPlayers: 3, mode: "free", targetDifficulty: 5 });
await sleep(300);
send(A, { t: "config", numPlayers: 4, mode: "campaign", mission: 2 });
await sleep(300);
const cfg = (await get(`/rooms/${code}`)).body;
const cfgOk = cfg.numPlayers === 4 && cfg.mission.mode === "campaign" && cfg.mission.mission === 2 && seen.errors.length === 0;
send(A, { t: "config", mission: 31 });
send(A, { t: "action", version: 0, action: { type: "play", cardId: "x" } });
await sleep(300);
const strictOk = seen.errors.filter((e) => e.code === "bad_config" || e.code === "bad_phase").length >= 1 && seen.errors.some((e) => e.code === "bad_phase" || e.code === "bad_action");
seen.errors = [];
send(A, { t: "start" });
await sleep(500);
// A stale action must be rejected (no state change).
send(A, { t: "action", version: (A.view?.version ?? 0) + 7, action: { type: "signalVote", choice: "none" } });
await sleep(300);
const staleOk = seen.errors.some((e) => e.code === "stale");
seen.errors = seen.errors.filter((e) => e.code !== "stale");

for (let i = 0; i < 700 && !seen.next; i++) await sleep(500);
console.log("seen", JSON.stringify({ ...seen, errors: seen.errors.map((e) => e.code) }));
const playOk = seen.taskTaken >= 1 && seen.signalVotes >= 1 && seen.commHuman && seen.botPlays > 0 && !!seen.ended && seen.next && seen.errors.length === 0;

// 2. stats & lobby
const stats = await (await fetch(BASE + "/api/stats")).json();
const statsOk = ["pick-and-play", "frame-0", "bazaar-run", "the-group"].every((k) => stats.games?.[k] && typeof stats.games[k].joinable === "number" && typeof stats.games[k].playersOnline === "number");
console.log("stats", JSON.stringify(stats), statsOk ? "ok" : "BAD");
const lob = (await get("/lobby")).body;
const lobOk = typeof lob.joinable === "number" && typeof lob.playersOnline === "number";

// 3. fresh quick play + validation
const idB = rid();
const fresh = await post("/quickplay", { playerId: idB, fresh: true, numPlayers: 5 });
const finfo = (await get(`/rooms/${fresh.body.code}`)).body;
const m = finfo.mission;
const freshOk = fresh.status === 200 && finfo.numPlayers === 5 && finfo.isPublic && finfo.status === "playing" && finfo.botLevel === undefined && finfo.seats.every((s) => s.botLevel === undefined)
  && (m.mode === "free" || (m.mode === "campaign" && m.mission >= 1 && m.mission <= 8));
console.log("fresh game", fresh.body.code, finfo.numPlayers, finfo.status, JSON.stringify(m), freshOk ? "ok" : "BAD");
const bad6 = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 6 });
const bad400 = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 400 });
const badQp = await post("/quickplay", { playerId: idB, fresh: true, numPlayers: 6 });
const badMission = await post("/rooms", { playerId: idB, isPublic: false, numPlayers: 3, mission: 99 });
const badOk = bad6.status === 400 && bad400.status === 400 && badQp.status === 400 && badMission.status === 400 && (await get("/rooms/ZZZZZ")).status === 404;

// 4. quick play joins a room that has a human online.
const B = client(fresh.body.code, "Bob", idB);
await sleep(500);
const idC = rid();
const qp = await post("/quickplay", { playerId: idC });
const C = client(qp.body.code, "Cleo", idC);
await sleep(500);
const joinOk = qp.status === 200 && B.seat !== null && C.seat !== null && qp.body.code === fresh.body.code;
console.log("quickplay joined", qp.body.code, "seats", B.seat, C.seat, joinOk ? "ok" : "BAD");

A.ws.close(); B.ws.close(); C.ws.close();

// 5. four scripted humans: unanimous signal (card passing in both directions of travel), predictions, new-tasks retry.
const team = [];
const sawH = { signalDone: 0, dirs: new Set(), passed: 0, predicted: 0, newDeal: 0, errors: [] };
const idsH = [rid(), rid(), rid(), rid()];
const createdH = await post("/rooms", { playerId: idsH[0], isPublic: false, numPlayers: 4, botLevel: "normal", mode: "free", targetDifficulty: 10 });
const codeH = createdH.body.code;
let lastMission = null;
for (let i = 0; i < 4; i++) {
  const cl = { seat: null, view: null, lastSent: -1, ws: new WebSocket(`${WS}/api/the-group/rooms/${codeH}/ws`), id: idsH[i], first: i === 0 };
  cl.ws.addEventListener("open", () => cl.ws.send(JSON.stringify({ t: "hello", playerId: cl.id, name: "H" + i })));
  cl.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "welcome" || m.t === "room") { cl.seat = m.t === "welcome" ? m.you.seat : m.youSeat; return; }
    if (m.t === "error") { sawH.errors.push(m.code); return; }
    if (m.t !== "state") return;
    cl.view = m.view;
    for (const e of m.events) {
      if (cl.first && e.type === "signalDone") { sawH.signalDone++; sawH.dirs.add(e.direction); }
      if (cl.first && e.type === "cardPassed") sawH.passed++;
      if (cl.first && e.type === "predicted") sawH.predicted++;
      if (cl.first && e.type === "missionStart") sawH.newDeal++;
    }
    const v = m.view;
    if (v.viewer === null || cl.lastSent === v.version) return;
    const me = v.viewer;
    let action = null;
    if (v.phase === "draft" && v.turn === me) action = chooseBotAction(v, "normal");
    else if (v.phase === "signal" && v.signal) {
      if (v.signal.step === "vote" && v.turn === me) action = { type: "signalVote", choice: v.signal.votes.find((x) => x === "left" || x === "right") ?? (sawH.signalDone === 0 ? "left" : "right") };
      else if (v.signal.step === "pass" && !v.seats[me].picked) action = chooseBotAction(v, "normal");
    } else if (v.phase === "predict") {
      if (v.tasks.some((t) => t.owner === me && !t.predicted && t.prediction === null)) action = chooseBotAction(v, "normal");
    } else if (v.phase === "play" && v.revealPending.includes(me)) { action = { type: "passReveal" }; sawH.reveals = (sawH.reveals ?? 0) + 1; }
    else if (v.phase === "play" && v.turn === me && v.revealPending.length === 0) action = chooseBotAction(v, "normal");
    else if (v.phase === "missionEnd" && cl.first && !v.result.success && lastMission !== v.version) {
      lastMission = v.version;
      cl.lastSent = v.version;
      return cl.ws.send(JSON.stringify({ t: "nextMission", newTasks: true }));
    }
    if (!action) return;
    cl.lastSent = v.version;
    cl.ws.send(JSON.stringify({ t: "action", version: v.version, action }));
  });
  team.push(cl);
}
await sleep(800);
for (let i = 1; i < 4; i++) team[i].ws.send(JSON.stringify({ t: "sit", seat: i }));
await sleep(500);
team[0].ws.send(JSON.stringify({ t: "start" }));
for (let i = 0; i < 240 && sawH.signalDone < 2; i++) await sleep(500);
const teamOk = sawH.signalDone >= 2 && (sawH.reveals ?? 0) > 0 && sawH.dirs.size === 2 && sawH.passed >= 8 && sawH.errors.every((c) => c === "stale" || c === "seat_taken" || c === "not_pending" || c === "bad_phase");
console.log("four humans", JSON.stringify({ ...sawH, dirs: [...sawH.dirs] }), teamOk ? "ok" : "BAD");
for (const t of team) t.ws.close();

const ok = lobbyOk && cfgOk && strictOk && staleOk && playOk && statsOk && lobOk && freshOk && badOk && joinOk && teamOk;
console.log({ lobbyOk, cfgOk, strictOk, staleOk, playOk, statsOk, lobOk, freshOk, badOk, joinOk, teamOk });
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
