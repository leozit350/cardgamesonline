// Smoke test against a running `wrangler dev` (default http://localhost:8787).
// Creates a quickplay room, connects two human clients, and checks that bots move.
const BASE = process.env.BASE ?? "http://localhost:8787";
const WS = BASE.replace(/^http/, "ws");
const rid = () => "smoke-" + Math.random().toString(36).slice(2, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, body) {
  const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} -> ${r.status}`);
  return r.json();
}

const botEvents = new Set();
const log = [];

function client(code, name, playerId = rid()) {
  const c = { playerId, name, seat: null, view: null, welcome: null, errors: [], ws: new WebSocket(`${WS}/api/rooms/${code}/ws`) };
  c.ws.addEventListener("open", () => c.ws.send(JSON.stringify({ t: "hello", playerId, name })));
  c.ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "welcome") { c.welcome = m; c.seat = m.you.seat; }
    else if (m.t === "error") { c.errors.push(m); log.push(`${name} error ${m.code}: ${m.message}`); }
    else if (m.t === "state") {
      c.view = m.view;
      for (const e of m.events) {
        const s = e.seat;
        if (s !== undefined && s !== c.seat && c.welcome?.room.seats[s]?.kind === "bot") botEvents.add(e.type);
      }
      act(c);
    }
  });
  return c;
}

function send(c, msg) { c.ws.send(JSON.stringify(msg)); }

// Keep the humans playing trivially so bots get their turns.
function act(c) {
  const v = c.view;
  if (!v || v.viewer === null) return;
  const me = v.seats[v.viewer];
  if (v.phase === "flip" && !me.flipDecided) return send(c, { t: "action", version: v.version, action: { type: "flipHand", flip: false } });
  if (v.phase === "play" && v.turn === v.viewer) {
    const action = v.active ? { type: "scout", fromEnd: "left", flip: false, insertAt: 0 } : { type: "show", start: 0, end: 0 };
    return send(c, { t: "action", version: v.version, action });
  }
}

const idA = rid();
const q = await post("/api/quickplay", { playerId: idA });
console.log("quickplay room", q.code);
const A = client(q.code, "Alice", idA);
const B = client(q.code, "Bob");
await sleep(500);
const info = await (await fetch(`${BASE}/api/rooms/${q.code}`)).json();
console.log("humans seated:", info.seats.filter((s) => s.kind === "human").map((s) => s.name), "status", info.status);

for (let i = 0; i < 40 && !(botEvents.has("handFlipped") && (botEvents.has("show") || botEvents.has("scout"))); i++) await sleep(500);
console.log("bot events seen:", [...botEvents]);
console.log("seats", A.seat, B.seat, "errors", A.errors.length, B.errors.length);
for (const l of log.slice(0, 5)) console.log(l);
// "Quick start new game": always a brand-new public room of the requested size, started at once.
const fresh = await post("/api/quickplay", { playerId: idA, fresh: true, numPlayers: 5 });
const finfo = await (await fetch(`${BASE}/api/rooms/${fresh.code}`)).json();
const freshOk = fresh.code !== q.code && finfo.numPlayers === 5 && finfo.isPublic && finfo.status === "playing";
console.log("fresh game", fresh.code, finfo.numPlayers, finfo.status, freshOk ? "ok" : "BAD");
// Public rooms hide bot levels (random per bot, never sent to clients).
const hiddenOk = finfo.botLevel === undefined && finfo.seats.every((x) => x.botLevel === undefined);
console.log("public bot levels hidden", hiddenOk ? "ok" : "BAD");
// A hard-bot private room: the host starts it; bots (server budget) must keep moving.
const idH = rid();
const hard = await post("/api/rooms", { playerId: idH, isPublic: false, numPlayers: 3, botLevel: "hard" });
botEvents.clear();
const Hc = client(hard.code, "Hana", idH);
await sleep(600);
send(Hc, { t: "start" });
await sleep(300);
const hinfo = await (await fetch(`${BASE}/api/rooms/${hard.code}`)).json();
for (let i = 0; i < 40 && !(botEvents.has("handFlipped") && (botEvents.has("show") || botEvents.has("scout"))); i++) await sleep(500);
const hardOk = hinfo.botLevel === "hard" && hinfo.seats.filter((x) => x.kind === "bot").every((x) => x.botLevel === "hard") && botEvents.size > 0 && Hc.errors.length === 0;
console.log("hard private game", hard.code, hinfo.botLevel, [...botEvents], hardOk ? "ok" : "BAD");
// 2-player quick start: a human plus one bot; consecutive bot turns (scouts keep the turn) must not stall.
const id2 = rid();
const two = await post("/api/quickplay", { playerId: id2, fresh: true, numPlayers: 2 });
const tinfo = await (await fetch(`${BASE}/api/rooms/${two.code}`)).json();
let twoBotMoves = 0;
const T = new WebSocket(`${WS}/api/rooms/${two.code}/ws`);
let tView = null, tSeat = null, tryIdx = 0;
const tMove = () => {
  const v = tView;
  if (!v || v.phase !== "play" || v.turn !== tSeat) return;
  const me = v.seats[tSeat];
  const canScout = v.active && v.active.owner !== tSeat && v.active.cards.length > 0 && me.scoutChips > 0;
  const action = canScout ? { type: "scout", fromEnd: "left", flip: false, insertAt: 0 } : { type: "show", start: tryIdx % me.handSize, end: tryIdx % me.handSize };
  T.send(JSON.stringify({ t: "action", version: v.version, action }));
};
T.addEventListener("open", () => T.send(JSON.stringify({ t: "hello", playerId: id2, name: "Tess" })));
T.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.t === "welcome") tSeat = m.you.seat;
  if (m.t === "error" && m.code === "does_not_beat") { tryIdx++; tMove(); }
  if (m.t !== "state") return;
  tView = m.view; tryIdx = 0;
  for (const e of m.events) if ((e.type === "show" || e.type === "scout") && e.seat !== tSeat) twoBotMoves++;
  const v = m.view;
  if (v.phase === "flip" && !v.seats[tSeat].flipDecided) T.send(JSON.stringify({ t: "action", version: v.version, action: { type: "flipHand", flip: false } }));
  else tMove();
});
for (let i = 0; i < 30 && twoBotMoves < 3; i++) await sleep(500);
const twoOk = tinfo.numPlayers === 2 && tinfo.seats.length === 2 && tinfo.status === "playing" && tView?.numPlayers === 2 && tView?.limitedScouts === true && tView?.totalRounds === 2 && twoBotMoves >= 3;
console.log("2-player game", two.code, tinfo.numPlayers, tinfo.status, "bot moves", twoBotMoves, twoOk ? "ok" : "BAD");
T.close();
const lob = await (await fetch(`${BASE}/api/lobby`)).json();
const lobOk = typeof lob.joinable === "number" && typeof lob.playersOnline === "number";
console.log("lobby stats", JSON.stringify(lob), lobOk ? "ok" : "BAD");
Hc.ws.close();
A.ws.close(); B.ws.close();
const ok = freshOk && hiddenOk && twoOk && hardOk && lobOk && A.seat !== null && B.seat !== null && A.seat !== B.seat && botEvents.has("handFlipped") && (botEvents.has("show") || botEvents.has("scout"));
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
