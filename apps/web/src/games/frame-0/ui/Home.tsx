import { DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, SUPPORTED_PLAYER_COUNTS, type BotLevel, type PlayerCount } from "@cgo/frame-0-engine";
import { useEffect, useState } from "preact/hooks";
import { Seg } from "../../../shared/Seg";
import { go } from "../../../shared/nav";
import { getName, setName } from "../../../shared/playerId";
import { createRoom, getLobbyStats, quickPlay, quickStartNew } from "../api";
import { SoloLevels, loadSoloLevels, saveSoloLevels, seatLevelsQuery, type SeatLevel } from "../../../shared/SeatLevels";
import { GAME_ID, roomHash, soloHash } from "../routes";
import { Logo } from "./Card";
import { HowTo } from "./HowTo";

const PLAYER_OPTIONS = SUPPORTED_PLAYER_COUNTS.map((v) => ({ v, t: String(v) }));
const LEVELS: { v: BotLevel; t: string }[] = [{ v: "easy", t: "Weak" }, { v: "normal", t: "Medium" }, { v: "hard", t: "Strong" }, { v: "inhuman", t: "Inhuman" }];

export function Home() {
  const [name, setNameState] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [np, setNp] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [roomLevel, setRoomLevel] = useState<BotLevel>("normal");
  const [pub, setPub] = useState(false);
  const [newN, setNewN] = useState<PlayerCount>(DEFAULT_PLAYERS);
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
  const [soloN, setSoloN] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [levels, setLevels] = useState<SeatLevel[]>(() => loadSoloLevels(GAME_ID));
  const [how, setHow] = useState(false);

  const commitName = () => { const n = name.trim() || "Guest"; setNameState(n); setName(n); };
  const run = async (f: () => Promise<{ code: string }>) => {
    commitName(); setBusy(true); setErr("");
    try { const r = await f(); go(roomHash(r.code)); }
    catch (e) { setErr(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the game server. Try solo mode, or check your connection."); }
    finally { setBusy(false); }
  };

  return (
    <div class="f0 f0-page">
      <main class="screen f0-home">
        <a class="f0-back" href="#/">← All games</a>
        <div class="hero">
          <Logo height={64} />
          <p class="tag">Hang ten canvases in rising order before anyone else. For {MIN_PLAYERS} to {MAX_PLAYERS} players: play online with friends or drop in with bots.</p>
        </div>

        <section class="card-panel">
          <label class="field">
            <span>Your name</span>
            <input value={name} maxLength={20} onInput={(e) => setNameState((e.target as HTMLInputElement).value)} onBlur={commitName} autocomplete="nickname" />
          </label>
          <div class="f0-qp">
            <div class="f0-qp-opt">
              <button class="btn primary big" disabled={busy} onClick={() => run(quickPlay)}>
                {stats === null ? "Quick play" : stats.joinable > 0 ? <><span class="live-dot" aria-hidden="true" />Join a game in progress</> : "Start a game"}
              </button>
              <p class="hint">
                {stats === null ? "Join a public game already in progress and take over a bot's seat."
                  : stats.joinable > 0 ? `${stats.joinable} game${stats.joinable === 1 ? "" : "s"} running · ${stats.playersOnline} player${stats.playersOnline === 1 ? "" : "s"} online`
                  : "No games running right now; bots will keep you company until others join."}
              </p>
            </div>
            <div class="f0-qp-opt">
              <button class="btn big" disabled={busy} onClick={() => run(() => quickStartNew(newN))}>Quick start new game</button>
              <div class="row"><span>Players</span><Seg label="Number of players (new game)" value={newN} onChange={setNewN} options={PLAYER_OPTIONS} /></div>
              <p class="hint">Start a fresh public game with bots right now; others can drop in. Bots in public games have mixed, hidden skill levels.</p>
            </div>
          </div>
        </section>

        <div class="grid2">
          <section class="card-panel">
            <h2>Private room</h2>
            <div class="row"><span>Players</span><Seg label="Number of players" value={np} onChange={setNp} options={PLAYER_OPTIONS} /></div>
            <div class="row"><span>Visibility</span><Seg label="Visibility" value={pub ? "public" : "private"} onChange={(x) => setPub(x === "public")} options={[{ v: "private", t: "Private" }, { v: "public", t: "Public" }]} /></div>
            <div class="row"><span>Bot difficulty</span><Seg<BotLevel> label="Bot difficulty (private room)" value={roomLevel} onChange={setRoomLevel} options={LEVELS} /></div>
            <button class="btn" disabled={busy} onClick={() => run(() => createRoom(pub, np, roomLevel))}>Create room</button>
            <form class="f0-join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) go(roomHash(c)); }}>
              <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Room code" maxLength={8} aria-label="Room code" />
              <button class="btn" type="submit" disabled={!code.trim()}>Join</button>
            </form>
          </section>

          <section class="card-panel">
            <h2>Play solo</h2>
            <div class="row"><span>Players</span><Seg label="Number of players (solo)" value={soloN} onChange={setSoloN} options={PLAYER_OPTIONS} /></div>
            <SoloLevels levels={levels.slice(0, soloN - 1)} onChange={(l) => { const all = [...levels]; l.forEach((x, i) => { all[i] = x; }); setLevels(all); saveSoloLevels(GAME_ID, all); }} />
            <button class="btn" data-testid="solo-start" onClick={() => { commitName(); go(soloHash(soloN, seatLevelsQuery(levels.slice(0, soloN - 1)))); }}>Start solo game</button>
            <p class="hint">Runs right in your browser, no server needed.</p>
          </section>
        </div>

        {err && <p class="error" role="alert">{err}</p>}

        <button class="btn ghost" onClick={() => setHow(!how)} aria-expanded={how}>{how ? "Hide rules" : "How to play"}</button>
        {how && <section class="card-panel"><HowTo /></section>}
        <footer class="foot">
          <p>Frame-0 is an unofficial fan recreation of the rules of the card game Rack-O. Not affiliated with or endorsed by its publisher. All art is original.</p>
          <p>AI coding tools were used extensively in building this project.</p>
          <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
        </footer>
      </main>
    </div>
  );
}
