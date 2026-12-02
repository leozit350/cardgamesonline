import { DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, SUPPORTED_PLAYER_COUNTS } from "@pnp/engine";
import type { PlayerCount } from "@pnp/engine";
import type { BotLevel } from "@pnp/engine";
import { useEffect, useState } from "preact/hooks";
import { createRoom, getLobbyStats, getName, quickPlay, quickStartNew, setName } from "../net";
import { Wordmark } from "./Card";
import { HowTo } from "./HowTo";

export const go = (hash: string) => { location.hash = hash; };

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; t: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} class={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

const PLAYER_OPTIONS = SUPPORTED_PLAYER_COUNTS.map((v) => ({ v, t: String(v) }));

export function Home() {
  const [name, setNameState] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [np, setNp] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [pub, setPub] = useState(false);
  const [newN, setNewN] = useState<PlayerCount>(DEFAULT_PLAYERS);
  const [newLevel, setNewLevel] = useState<BotLevel>("normal");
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
  const [level, setLevel] = useState<BotLevel>("normal");
  const [how, setHow] = useState(false);

  const commitName = () => { const n = name.trim() || "Guest"; setNameState(n); setName(n); };
  const run = async (f: () => Promise<{ code: string }>) => {
    commitName(); setBusy(true); setErr("");
    try { const r = await f(); go(`#/room/${r.code}`); }
    catch (e) { setErr(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the game server. Try solo mode, or check your connection."); }
    finally { setBusy(false); }
  };

  return (
    <main class="screen home">
      <div class="hero">
        <Wordmark height={64} />
        <p class="tag">A quick card game for {MIN_PLAYERS} to {MAX_PLAYERS} players. Play online with friends or drop in with bots.</p>
      </div>

      <section class="card-panel">
        <label class="field">
          <span>Your name</span>
          <input value={name} maxLength={20} onInput={(e) => setNameState((e.target as HTMLInputElement).value)} onBlur={commitName} autocomplete="nickname" />
        </label>
        <div class="qp">
          <div class="qp-opt">
            <button class="btn primary big" disabled={busy} onClick={() => run(quickPlay)}>
              {stats === null ? "Quick play" : stats.joinable > 0 ? <><span class="live-dot" aria-hidden="true" />Join a game in progress</> : "Quick play — start a new game"}
            </button>
            <p class="hint">
              {stats === null ? "Join a public game already in progress and take over a bot's seat."
                : stats.joinable > 0 ? `${stats.joinable} game${stats.joinable === 1 ? "" : "s"} running · ${stats.playersOnline} player${stats.playersOnline === 1 ? "" : "s"} online`
                : "No games running right now; bots will keep you company until others join."}
            </p>
          </div>
          <div class="qp-opt">
            <button class="btn big" disabled={busy} onClick={() => run(() => quickStartNew(newN, newLevel))}>Quick start new game</button>
            <div class="row"><span>Players</span><Seg label="Number of players (new game)" value={newN} onChange={setNewN} options={PLAYER_OPTIONS} /></div>
            <div class="row"><span>Bots</span><Seg<BotLevel> label="Bot level (new game)" value={newLevel} onChange={setNewLevel} options={[{ v: "easy", t: "Easy" }, { v: "normal", t: "Normal" }, { v: "hard", t: "Hard" }]} /></div>
            <p class="hint">Start a fresh public game with bots right now; others can drop in.</p>
          </div>
        </div>
      </section>

      <div class="grid2">
        <section class="card-panel">
          <h2>Private room</h2>
          <div class="row"><span>Players</span><Seg label="Number of players" value={np} onChange={setNp} options={PLAYER_OPTIONS} /></div>
          <div class="row"><span>Visibility</span><Seg label="Visibility" value={pub ? "public" : "private"} onChange={(x) => setPub(x === "public")} options={[{ v: "private", t: "Private" }, { v: "public", t: "Public" }]} /></div>
          <button class="btn" disabled={busy} onClick={() => run(() => createRoom(pub, np))}>Create room</button>
          <form class="join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) go(`#/room/${c}`); }}>
            <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Room code" maxLength={8} aria-label="Room code" />
            <button class="btn" type="submit" disabled={!code.trim()}>Join</button>
          </form>
        </section>

        <section class="card-panel">
          <h2>Play solo</h2>
          <div class="row"><span>Players</span><Seg label="Number of players (solo)" value={soloN} onChange={setSoloN} options={PLAYER_OPTIONS} /></div>
          <div class="row"><span>Bots</span><Seg<BotLevel> label="Bot level" value={level} onChange={setLevel} options={[{ v: "easy", t: "Easy" }, { v: "normal", t: "Normal" }, { v: "hard", t: "Hard" }]} /></div>
          <button class="btn" onClick={() => { commitName(); go(`#/solo?n=${soloN}&level=${level}`); }}>Start solo game</button>
          <p class="hint">Runs right in your browser, no server needed.</p>
        </section>
      </div>

      {err && <p class="error" role="alert">{err}</p>}

      <button class="btn ghost" onClick={() => setHow(!how)} aria-expanded={how}>{how ? "Hide rules" : "How to play"}</button>
      {how && <section class="card-panel"><HowTo /></section>}
      <footer class="foot">
        <p>Pick &amp; Play is an unofficial fan re-implementation of the rules of the card game SCOUT (by Kei Kajino, Oink Games). Not affiliated with or endorsed by them. All art is original.</p>
        <p>AI coding tools were used extensively in building this project.</p>
        <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
      </footer>
    </main>
  );
}
