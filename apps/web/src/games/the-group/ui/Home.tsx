import { CAMPAIGN_MISSIONS, SUPPORTED_PLAYER_COUNTS, DEFAULT_PLAYERS, maxTarget, type BotLevelName, type Mode, type PlayerCount } from "@cgo/the-group-engine";
import { useEffect, useState } from "preact/hooks";
import { Seg } from "../../../shared/Seg";
import { go } from "../../../shared/nav";
import { getName, setName } from "../../../shared/playerId";
import { createRoom, getLobbyStats, quickPlay, quickStartNew } from "../api";
import { loadProgress, resetProgress } from "../game/progress";
import { SoloLevels, loadSoloLevels, saveSoloLevels, seatLevelsQuery, type SeatLevel } from "../../../shared/SeatLevels";
import { GAME_ID, roomHash, soloHash } from "../routes";
import { Logo } from "./Art";
import { HowTo } from "./HowTo";

const LEVELS: { v: BotLevelName; t: string }[] = [{ v: "easy", t: "Weak" }, { v: "normal", t: "Medium" }, { v: "hard", t: "Strong" }, { v: "inhuman", t: "Inhuman" }];
const COUNTS = SUPPORTED_PLAYER_COUNTS.map((n) => ({ v: n, t: String(n) }));
const MODES: { v: Mode; t: string }[] = [{ v: "campaign", t: "Campaign" }, { v: "free", t: "Free play" }];

function NumField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div class="row"><span>{label}</span>
      <span class="grp-num">
        <button type="button" class="btn small" aria-label={`${label} minus`} onClick={() => onChange(Math.max(min, value - 1))}>-</button>
        <input type="number" inputMode="numeric" min={min} max={max} value={value} aria-label={label}
          onInput={(e) => { const x = Number((e.target as HTMLInputElement).value); if (Number.isFinite(x)) onChange(Math.max(min, Math.min(max, Math.round(x)))); }} />
        <button type="button" class="btn small" aria-label={`${label} plus`} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
      </span>
    </div>
  );
}

export function Home() {
  const [name, setNameState] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [qn, setQn] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [pub, setPub] = useState(false);
  const [rn, setRn] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [rLevel, setRLevel] = useState<BotLevelName>("normal");
  const [rMode, setRMode] = useState<Mode>("campaign");
  const [rMission, setRMission] = useState(1);
  const [rTarget, setRTarget] = useState(DEFAULT_PLAYERS * 2);
  const [sn, setSn] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [sLevels, setSLevels] = useState<SeatLevel[]>(() => loadSoloLevels(GAME_ID));
  const [sMode, setSMode] = useState<Mode>("campaign");
  const [sMission, setSMission] = useState(1);
  const [sTarget, setSTarget] = useState(DEFAULT_PLAYERS * 2);
  const [how, setHow] = useState(false);
  const [stats, setStats] = useState<{ joinable: number; playersOnline: number } | null>(null);
  const [prog, setProg] = useState(0);
  useEffect(() => {
    let dead = false;
    const load = () => { if (document.visibilityState !== "visible") return; getLobbyStats().then((s) => { if (!dead) setStats(s); }, () => { if (!dead) setStats(null); }); };
    load();
    const t = setInterval(load, 10_000);
    document.addEventListener("visibilitychange", load);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, []);
  const saved = loadProgress(sn) + prog * 0;
  const commitName = () => { const n = name.trim() || "Guest"; setNameState(n); setName(n); };
  const run = async (f: () => Promise<{ code: string }>) => {
    commitName(); setBusy(true); setErr("");
    try { const r = await f(); go(roomHash(r.code)); }
    catch (e) { setErr(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the game server. Try solo mode, or check your connection."); }
    finally { setBusy(false); }
  };
  const solo = (mission: number) => { commitName(); go(soloHash({ n: sn, levels: seatLevelsQuery(sLevels.slice(0, sn - 1)), mode: sMode, mission, target: sTarget })); };

  return (
    <div class="grp grp-page">
      <main class="screen grp-home">
        <a class="grp-back" href="#/">← All games</a>
        <div class="hero">
          <Logo height={64} />
          <p class="tag">Win tricks together: every player has tasks, and the team succeeds only if all of them are done.</p>
        </div>

        <section class="card-panel">
          <label class="field">
            <span>Your name</span>
            <input value={name} maxLength={20} onInput={(e) => setNameState((e.target as HTMLInputElement).value)} onBlur={commitName} autocomplete="nickname" />
          </label>
          <div class="row"><span>Players</span><Seg<PlayerCount> label="Players for quick play" value={qn} onChange={setQn} options={COUNTS} /></div>
          <div class="grp-qp">
            <div class="grp-qp-opt">
              <button class="btn primary big" data-testid="quickplay" disabled={busy} onClick={() => run(() => quickPlay(qn))}>
                {stats === null ? "Quick play" : stats.joinable > 0 ? <><span class="live-dot" aria-hidden="true" />Join a game in progress</> : "Start a game"}
              </button>
              <p class="hint">
                {stats === null ? "Join a public game already in progress and take over a bot's seat."
                  : stats.joinable > 0 ? `${stats.joinable} game${stats.joinable === 1 ? "" : "s"} running · ${stats.playersOnline} player${stats.playersOnline === 1 ? "" : "s"} online`
                  : "No games running right now; bots will keep you company until someone joins."}
              </p>
            </div>
            <div class="grp-qp-opt">
              <button class="btn big" data-testid="quickstart" disabled={busy} onClick={() => run(() => quickStartNew(qn))}>Quick start new game</button>
              <p class="hint">Start a fresh public game with bots right now; others can drop in. Bots in public games have a hidden skill level.</p>
            </div>
          </div>
        </section>

        <div class="grid2">
          <section class="card-panel">
            <h2>Private room</h2>
            <div class="row"><span>Visibility</span><Seg label="Visibility" value={pub ? "public" : "private"} onChange={(x) => setPub(x === "public")} options={[{ v: "private", t: "Private" }, { v: "public", t: "Public" }]} /></div>
            <div class="row"><span>Players</span><Seg<PlayerCount> label="Players" value={rn} onChange={(x) => { setRn(x); setRTarget((t) => Math.min(t, maxTarget(x))); }} options={COUNTS} /></div>
            <div class="row"><span>Mode</span><Seg<Mode> label="Mode" value={rMode} onChange={setRMode} options={MODES} /></div>
            {rMode === "campaign" ? <NumField label="Mission" value={rMission} min={1} max={CAMPAIGN_MISSIONS} onChange={setRMission} /> : <NumField label="Difficulty" value={rTarget} min={1} max={maxTarget(rn)} onChange={setRTarget} />}
            <div class="row"><span>Bot difficulty</span><Seg<BotLevelName> label="Bot difficulty (private room)" value={rLevel} onChange={setRLevel} options={LEVELS} /></div>
            <button class="btn" data-testid="create-room" disabled={busy} onClick={() => run(() => createRoom({ isPublic: pub, numPlayers: rn, botLevel: rLevel, mode: rMode, mission: rMission, targetDifficulty: rTarget }))}>Create room</button>
            <form class="grp-join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) go(roomHash(c)); }}>
              <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Room code" maxLength={8} aria-label="Room code" />
              <button class="btn" type="submit" disabled={!code.trim()}>Join</button>
            </form>
          </section>

          <section class="card-panel">
            <h2>Play solo</h2>
            <div class="row"><span>Players</span><Seg<PlayerCount> label="Solo players" value={sn} onChange={(x) => { setSn(x); setSTarget((t) => Math.min(t, maxTarget(x))); }} options={COUNTS} /></div>
            <div class="row"><span>Mode</span><Seg<Mode> label="Solo mode" value={sMode} onChange={setSMode} options={MODES} /></div>
            {sMode === "campaign" ? <NumField label="Start at mission" value={sMission} min={1} max={CAMPAIGN_MISSIONS} onChange={setSMission} /> : <NumField label="Difficulty" value={sTarget} min={1} max={maxTarget(sn)} onChange={setSTarget} />}
            <SoloLevels levels={sLevels.slice(0, sn - 1)} onChange={(l) => { const all = [...sLevels]; l.forEach((x, i) => { all[i] = x; }); setSLevels(all); saveSoloLevels(GAME_ID, all); }} />
            <div class="btn-row">
              <button class="btn" data-testid="solo-start" onClick={() => solo(sMode === "campaign" ? sMission : 1)}>Start solo game</button>
              {sMode === "campaign" && saved > 1 && <button class="btn primary" data-testid="solo-continue" onClick={() => solo(saved)}>Continue mission {saved}</button>}
            </div>
            {sMode === "campaign" && saved > 1 && <button class="link" onClick={() => { resetProgress(sn); setProg(prog + 1); }}>Reset {sn}-player progress</button>}
            <p class="hint">Runs right in your browser, no server needed. You play seat 1; the others are bots.</p>
          </section>
        </div>

        {err && <p class="error" role="alert">{err}</p>}

        <button class="btn ghost" onClick={() => setHow(!how)} aria-expanded={how}>{how ? "Hide rules" : "How to play"}</button>
        {how && <section class="card-panel"><HowTo /></section>}
        <footer class="foot">
          <p>The Group is an unofficial fan recreation of the rules of the card game The Crew: Mission Deep Sea (Thomas Sing, KOSMOS). Not affiliated with or endorsed by its publisher. All art is original.</p>
          <p>AI coding tools were used extensively in building this project.</p>
          <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
        </footer>
      </main>
    </div>
  );
}
