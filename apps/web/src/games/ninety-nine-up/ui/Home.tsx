import { DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, SUPPORTED_PLAYER_COUNTS, type BotLevel, type Mode, type PlayerCount } from "@cgo/ninety-nine-up-engine";
import { useEffect, useState } from "preact/hooks";
import { Seg } from "../../../shared/Seg";
import { go } from "../../../shared/nav";
import { getName, setName } from "../../../shared/playerId";
import { createRoom, getLobbyStats, quickPlay, quickStartNew } from "../api";
import { roomHash, soloHash } from "../routes";
import { Logo } from "./Card";
import { CREDIT, HowTo } from "./HowTo";

const PLAYER_OPTIONS = SUPPORTED_PLAYER_COUNTS.map((v) => ({ v, t: String(v) }));
export const LEVELS: { v: BotLevel; t: string }[] = [{ v: "easy", t: "Weak" }, { v: "normal", t: "Medium" }, { v: "hard", t: "Strong" }];
export const MODES: { v: Mode; t: string }[] = [{ v: "tokens", t: "Tokens" }, { v: "sudden", t: "Sudden death" }];

const load = <T,>(k: string, ok: (x: unknown) => x is T, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return ok(v) ? v : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
const isLv = (x: unknown): x is BotLevel => x === "easy" || x === "normal" || x === "hard";
const isMd = (x: unknown): x is Mode => x === "tokens" || x === "sudden";

export function Home() {
  const [name, setNameState] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [np, setNp] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [roomLevel, setRoomLevel] = useState<BotLevel>("normal");
  const [roomMode, setRoomMode] = useState<Mode>("tokens");
  const [pub, setPub] = useState(false);
  const [newN, setNewN] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [soloN, setSoloN] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [soloLevel, setSoloLevel] = useState<BotLevel>(() => load("nn:soloLevel", isLv, "normal"));
  const [soloMode, setSoloMode] = useState<Mode>(() => load("nn:soloMode", isMd, "tokens"));
  const [stats, setStats] = useState<{ joinable: number; playersOnline: number } | null>(null);
  const [how, setHow] = useState(false);
  useEffect(() => {
    let dead = false;
    const ld = () => { if (document.visibilityState !== "visible") return; getLobbyStats().then((s) => { if (!dead) setStats(s); }, () => { if (!dead) setStats(null); }); };
    ld();
    const t = setInterval(ld, 10_000);
    document.addEventListener("visibilitychange", ld);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", ld); };
  }, []);

  const commitName = () => { const n = name.trim() || "Guest"; setNameState(n); setName(n); };
  const run = async (f: () => Promise<{ code: string }>) => {
    commitName(); setBusy(true); setErr("");
    try { const r = await f(); go(roomHash(r.code)); }
    catch (e) { setErr(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the game server. Try solo mode, or check your connection."); }
    finally { setBusy(false); }
  };

  return (
    <div class="nn nn-page">
      <main class="screen nn-home">
        <a class="nn-back" href="#/">← All games</a>
        <div class="hero">
          <Logo height={56} />
          <p class="tag">Push the running total up, card by card, and never be the one who takes it past 99. For {MIN_PLAYERS} to {MAX_PLAYERS} players: online with friends or with bots.</p>
        </div>

        <section class="card-panel">
          <label class="field">
            <span>Your name</span>
            <input value={name} maxLength={20} onInput={(e) => setNameState((e.target as HTMLInputElement).value)} onBlur={commitName} autocomplete="nickname" />
          </label>
          <div class="nn-qp">
            <div class="nn-qp-opt">
              <button class="btn primary big" disabled={busy} onClick={() => run(quickPlay)}>
                {stats === null ? "Quick play" : stats.joinable > 0 ? <><span class="live-dot" aria-hidden="true" />Join a game in progress</> : "Start a game"}
              </button>
              <p class="hint">
                {stats === null ? "Join a public game in progress and take over a bot's seat."
                  : stats.joinable > 0 ? `${stats.joinable} game${stats.joinable === 1 ? "" : "s"} running · ${stats.playersOnline} player${stats.playersOnline === 1 ? "" : "s"} online`
                  : "No games running right now; bots will keep you company until others join."}
              </p>
            </div>
            <div class="nn-qp-opt">
              <button class="btn big" disabled={busy} onClick={() => run(() => quickStartNew(newN))}>Quick start new game</button>
              <div class="row"><span>Players</span><Seg label="Number of players (new game)" value={newN} onChange={setNewN} options={PLAYER_OPTIONS} /></div>
              <p class="hint">Public games use the Tokens mode. Bots in public games have mixed, hidden skill levels.</p>
            </div>
          </div>
        </section>

        <div class="grid2">
          <section class="card-panel">
            <h2>Private room</h2>
            <div class="row"><span>Players</span><Seg label="Number of players" value={np} onChange={setNp} options={PLAYER_OPTIONS} /></div>
            <div class="row"><span>Mode</span><Seg<Mode> label="Mode (room)" value={pub ? "tokens" : roomMode} onChange={(m) => { setRoomMode(m); if (m === "sudden") setPub(false); }} options={MODES} /></div>
            <div class="row"><span>Visibility</span><Seg label="Visibility" value={pub ? "public" : "private"} onChange={(x) => { setPub(x === "public"); }} options={[{ v: "private", t: "Private" }, { v: "public", t: "Public" }]} /></div>
            {pub && <p class="hint">Public rooms always use Tokens.</p>}
            <div class="row"><span>Bots</span><Seg<BotLevel> label="Bot difficulty (room)" value={roomLevel} onChange={setRoomLevel} options={LEVELS} /></div>
            <button class="btn" disabled={busy} onClick={() => run(() => createRoom(pub, np, roomLevel, pub ? "tokens" : roomMode))}>Create room</button>
            <form class="nn-join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) go(roomHash(c)); }}>
              <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Room code" maxLength={8} aria-label="Room code" />
              <button class="btn" type="submit" disabled={!code.trim()}>Join</button>
            </form>
          </section>

          <section class="card-panel">
            <h2>Play solo</h2>
            <div class="row"><span>Players</span><Seg label="Number of players (solo)" value={soloN} onChange={setSoloN} options={PLAYER_OPTIONS} /></div>
            <div class="row"><span>Mode</span><Seg<Mode> label="Mode (solo)" value={soloMode} onChange={(m) => { setSoloMode(m); save("nn:soloMode", m); }} options={MODES} /></div>
            <div class="row"><span>Bots</span><Seg<BotLevel> label="Bot difficulty (solo)" value={soloLevel} onChange={(l) => { setSoloLevel(l); save("nn:soloLevel", l); }} options={LEVELS} /></div>
            <button class="btn" data-testid="solo-start" onClick={() => { commitName(); go(soloHash(soloN, soloLevel, soloMode)); }}>Start solo game</button>
            <p class="hint">Runs right in your browser, no server needed.</p>
          </section>
        </div>

        {err && <p class="error" role="alert">{err}</p>}

        <button class="btn ghost" onClick={() => setHow(!how)} aria-expanded={how}>{how ? "Hide rules" : "How to play"}</button>
        {how && <section class="card-panel"><HowTo /></section>}
        <footer class="foot">
          <p>{CREDIT}</p>
          <p>AI coding tools were used extensively in building this project.</p>
          <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
        </footer>
      </main>
    </div>
  );
}
