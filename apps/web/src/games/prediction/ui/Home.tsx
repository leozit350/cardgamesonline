import { DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, SUPPORTED_PLAYER_COUNTS, type BotLevel, type PlayerCount } from "@cgo/prediction-engine";
import { useEffect, useState } from "preact/hooks";
import { lsGet, lsSet } from "../../../shared/storage";
import { Seg } from "../../../shared/Seg";
import { go } from "../../../shared/nav";
import { getName, setName } from "../../../shared/playerId";
import { createRoom, getLobbyStats, quickPlay, quickStartNew } from "../api";
import { roomHash, soloHash } from "../routes";
import { Logo } from "./Art";
import { HowTo } from "./HowTo";

const LEVELS: { v: BotLevel; t: string }[] = [{ v: "easy", t: "Easy" }, { v: "normal", t: "Normal" }, { v: "hard", t: "Hard" }, { v: "inhuman", t: "Inhuman" }];
const COUNTS = SUPPORTED_PLAYER_COUNTS.map((n) => ({ v: n as PlayerCount, t: String(n) }));

export function Home() {
  const [name, setNameState] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [roomLevel, setRoomLevel] = useState<BotLevel>("normal");
  const [roomPlayers, setRoomPlayers] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [qsPlayers, setQsPlayers] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [pub, setPub] = useState(false);
  const [stats, setStats] = useState<{ joinable: number; playersOnline: number } | null>(null);
  // Live count of joinable public games: on load and every ~10 s while the tab is visible.
  useEffect(() => {
    let dead = false;
    const load = () => { if (document.visibilityState !== "visible") return; getLobbyStats().then((s) => { if (!dead) setStats(s); }, () => { if (!dead) setStats(null); }); };
    load();
    const t = setInterval(load, 10_000);
    document.addEventListener("visibilitychange", load);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, []);
  const [soloPlayers, setSoloPlayers] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [soloLevels, setSoloLevels] = useState<BotLevel[]>(() => {
    try { const a = JSON.parse(lsGet("cgo.prediction.soloLevels") ?? "[]"); if (Array.isArray(a)) return Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => (LEVELS.some((l) => l.v === a[i]) ? a[i] : "normal")); } catch { /* ignore */ }
    return new Array<BotLevel>(MAX_PLAYERS - 1).fill("normal");
  });
  const botSeats = soloLevels.slice(0, soloPlayers - 1);
  const allLevel: BotLevel | "mixed" = new Set(botSeats).size > 1 ? "mixed" : botSeats[0];
  const saveLevels = (l: BotLevel[]) => { setSoloLevels(l); lsSet("cgo.prediction.soloLevels", JSON.stringify(l)); };
  const [how, setHow] = useState(false);

  const commitName = () => { const n = name.trim() || "Guest"; setNameState(n); setName(n); };
  const run = async (f: () => Promise<{ code: string }>) => {
    commitName(); setBusy(true); setErr("");
    try { const r = await f(); go(roomHash(r.code)); }
    catch (e) { setErr(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the game server. Try solo mode, or check your connection."); }
    finally { setBusy(false); }
  };

  return (
    <div class="pr pr-page">
      <main class="screen pr-home">
        <a class="pr-back" href="#/">← All games</a>
        <div class="hero">
          <Logo height={64} />
          <p class="tag">Predict how many tricks you will win by setting cards aside face down, then play to make your prediction come true. {MIN_PLAYERS}–{MAX_PLAYERS} players, online or against bots.</p>
        </div>

        <section class="card-panel">
          <label class="field">
            <span>Your name</span>
            <input value={name} maxLength={20} onInput={(e) => setNameState((e.target as HTMLInputElement).value)} onBlur={commitName} autocomplete="nickname" />
          </label>
          <div class="pr-qp">
            <div class="pr-qp-opt">
              <button class="btn primary big" data-testid="quickplay" disabled={busy} onClick={() => run(() => quickPlay())}>
                {stats === null ? "Quick play" : stats.joinable > 0 ? <><span class="live-dot" aria-hidden="true" />Join a game in progress</> : "Start a game"}
              </button>
              <p class="hint">
                {stats === null ? "Join a public game already in progress and take over a bot's seat."
                  : stats.joinable > 0 ? `${stats.joinable} game${stats.joinable === 1 ? "" : "s"} running · ${stats.playersOnline} player${stats.playersOnline === 1 ? "" : "s"} online`
                  : "No games running right now; bots will keep you company until someone joins."}
              </p>
            </div>
            <div class="pr-qp-opt">
              <div class="row"><span>Players</span><Seg<PlayerCount> label="Players for a new quick game" value={qsPlayers} onChange={setQsPlayers} options={COUNTS} /></div>
              <button class="btn big" data-testid="quickstart" disabled={busy} onClick={() => run(() => quickStartNew(qsPlayers))}>Quick start new game</button>
              <p class="hint">A fresh public game against bots right now; others can drop in. Bots in public games have a hidden skill level.</p>
            </div>
          </div>
        </section>

        <div class="grid2">
          <section class="card-panel">
            <h2>Private room</h2>
            <div class="row"><span>Players</span><Seg<PlayerCount> label="Players" value={roomPlayers} onChange={setRoomPlayers} options={COUNTS} /></div>
            <div class="row"><span>Visibility</span><Seg label="Visibility" value={pub ? "public" : "private"} onChange={(x) => setPub(x === "public")} options={[{ v: "private", t: "Private" }, { v: "public", t: "Public" }]} /></div>
            <div class="row"><span>Bot difficulty</span><Seg<BotLevel> label="Bot difficulty (private room)" value={roomLevel} onChange={setRoomLevel} options={LEVELS} /></div>
            <button class="btn" data-testid="create-room" disabled={busy} onClick={() => run(() => createRoom(pub, roomPlayers, roomLevel))}>Create room</button>
            <form class="pr-join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) go(roomHash(c)); }}>
              <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Room code" maxLength={8} aria-label="Room code" />
              <button class="btn" type="submit" disabled={!code.trim()}>Join</button>
            </form>
          </section>

          <section class="card-panel">
            <h2>Play solo</h2>
            <div class="row"><span>Players</span><Seg<PlayerCount> label="Players" value={soloPlayers} onChange={setSoloPlayers} options={COUNTS} /></div>
            <div class="row"><span>All bots{allLevel === "mixed" ? " (mixed)" : ""}</span><Seg<BotLevel> label="All bots" value={allLevel as BotLevel} onChange={(l) => saveLevels(soloLevels.map(() => l))} options={LEVELS} /></div>
            {botSeats.map((l, i) => (
              <div class="row" key={i}><span>Bot {i + 1}</span>
                <select aria-label={`Bot ${i + 1} difficulty`} data-testid={`solo-lv-${i}`} value={l} onChange={(e) => saveLevels(soloLevels.map((x, j) => (j === i ? ((e.target as HTMLSelectElement).value as BotLevel) : x)))}>{LEVELS.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}</select>
              </div>
            ))}
            <button class="btn" data-testid="solo-start" onClick={() => { commitName(); go(soloHash(allLevel === "mixed" ? "normal" : allLevel, soloPlayers, botSeats)); }}>Start solo game</button>
            <p class="hint">Runs right in your browser, no server needed.</p>
          </section>
        </div>

        {err && <p class="error" role="alert">{err}</p>}

        <button class="btn ghost" onClick={() => setHow(!how)} aria-expanded={how}>{how ? "Hide rules" : "How to play"}</button>
        {how && <section class="card-panel"><HowTo /></section>}
        <footer class="foot">
          <p>Prediction is an unofficial fan recreation of the rules of the card game Prophecy (IELLO). Not affiliated with or endorsed by its publisher. All art and card names are original.</p>
          <p>AI coding tools were used extensively in building this project.</p>
          <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
        </footer>
      </main>
    </div>
  );
}
