import { LevelSelect } from "../../../shared/SeatLevels";
import { CAMPAIGN_MISSIONS, SUPPORTED_PLAYER_COUNTS, maxTarget, type BotLevelName, type Mode, type PlayerCount } from "@cgo/the-group-engine";
import { useEffect, useRef, useState } from "preact/hooks";
import { Seg } from "../../../shared/Seg";
import { useRerender } from "../../../shared/hooks";
import { go } from "../../../shared/nav";
import { getPlayerId } from "../../../shared/playerId";
import { OnlineGame } from "../game/online";
import { HOME, roomHash } from "../routes";
import { Logo } from "./Art";
import { Table } from "./Table";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const LEVELS: { v: BotLevelName; t: string }[] = [{ v: "easy", t: "Weak" }, { v: "normal", t: "Medium" }, { v: "hard", t: "Strong" }, { v: "inhuman", t: "Inhuman" }];

export function RoomPage({ code }: { code: string }) {
  const ref = useRef<OnlineGame | null>(null);
  if (!ref.current || ref.current.code !== code) { ref.current?.dispose(); ref.current = new OnlineGame(code); }
  const g = ref.current;
  const [bump] = useRerender();
  useEffect(() => { const un = g.subscribe(bump); bump(); return un; }, [g, bump]);
  useEffect(() => { (window as unknown as { __grp?: unknown }).__grp = g; return () => g.dispose(); }, [g]);
  const [copied, setCopied] = useState(false);

  const leave = () => { g.stand(); go(HOME); };
  const room = g.room;
  const inGame = g.view !== null || g.queue.length > 0 || (room && room.status !== "lobby" && g.mySeat !== null);
  if (inGame) return <Table ctrl={g} onLeave={leave} />;

  const link = location.origin + location.pathname + roomHash(code);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  };

  if (!room) {
    return (
      <div class="grp grp-page"><main class="screen center">
        <Logo height={44} />
        <p class="muted">{g.connected ? "Joining room…" : "Connecting…"}</p>
        <p>Room <b class="grp-code">{code}</b></p>
        {g.lastError && <p class="error">{g.lastError}</p>}
        <button class="btn ghost" onClick={leave}>Home</button>
      </main></div>
    );
  }

  const host = g.isHost;
  const me = g.mySeat;
  const mc = room.mission;
  return (
    <div class="grp grp-page"><main class="screen grp-lobby">
      <header class="grp-bar"><button class="btn ghost small" onClick={leave}>Leave</button><Logo height={32} /></header>
      <section class="card-panel">
        <h2>Room <span class="grp-code">{room.code}</span> <small class="muted">{room.isPublic ? "public" : "private"}</small></h2>
        <div class="grp-share">
          <input readOnly value={link} aria-label="Share link" onFocus={(e) => (e.target as HTMLInputElement).select()} />
          <button class="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        </div>
        {room.status === "playing" && <p class="muted">A game is in progress. Take a bot's seat to join in.</p>}
        <ul class="grp-seats">
          {room.seats.map((s) => (
            <li key={s.seat} class={me === s.seat ? "me" : ""}>
              <span class={`grp-sdot ${s.kind === "human" && !s.connected ? "off" : ""}`} />
              <span class="grp-seat-name">{s.name}{me === s.seat && " (you)"}</span>
              {s.kind === "bot" && host && !room.isPublic && s.botLevel
                ? <><span class="grp-badge">bot</span><LevelSelect value={s.botLevel} label={`${s.name} difficulty`} onChange={(l) => g.seatLevel(s.seat, l)} /></>
                : <span class="grp-badge">{s.kind === "bot" ? `bot${s.botLevel ? ` · ${cap(s.botLevel)}` : ""}` : s.connected ? "human" : "away"}</span>}
              {s.kind === "human" && room.hostId && room.hostId === getPlayerId() && me === s.seat && <span class="grp-badge ok">host</span>}
              {s.kind === "bot" && me === null && <button class="btn small" onClick={() => g.sit(s.seat)}>Sit here</button>}
              {s.kind === "bot" && me !== null && me !== s.seat && <button class="btn small ghost" onClick={() => g.sit(s.seat)}>Move here</button>}
              {me === s.seat && <button class="btn small ghost" onClick={() => g.stand()}>Stand</button>}
            </li>
          ))}
        </ul>
        {room.spectators > 0 && <p class="hint">{room.spectators} watching</p>}
        <p class="hint" data-testid="mission-config">{mc.mode === "campaign" ? `Campaign from mission ${mc.mission}` : `Free play, difficulty ${mc.targetDifficulty}`} · {room.numPlayers} players</p>
        {host ? (
          <div class="grp-host">
            <div class="row"><span>Players</span><Seg<PlayerCount> label="Players" value={room.numPlayers} onChange={(n) => g.config({ numPlayers: n })} options={SUPPORTED_PLAYER_COUNTS.map((n) => ({ v: n, t: String(n) }))} /></div>
            <div class="row"><span>Mode</span><Seg<Mode> label="Mode" value={mc.mode} onChange={(m) => g.config({ mode: m })} options={[{ v: "campaign", t: "Campaign" }, { v: "free", t: "Free play" }]} /></div>
            {mc.mode === "campaign"
              ? <div class="row"><span>Mission</span><input class="grp-numin" type="number" min={1} max={CAMPAIGN_MISSIONS} value={mc.mission} aria-label="Mission" onChange={(e) => g.config({ mission: Number((e.target as HTMLInputElement).value) || 1 })} /></div>
              : <div class="row"><span>Difficulty</span><input class="grp-numin" type="number" min={1} max={maxTarget(room.numPlayers)} value={mc.targetDifficulty} aria-label="Difficulty" onChange={(e) => g.config({ targetDifficulty: Number((e.target as HTMLInputElement).value) || 1 })} /></div>}
            {!room.isPublic && room.botLevel && <div class="row"><span>All bots</span><Seg<BotLevelName | "mixed"> label="Bot difficulty" value={g.botLevel ?? "mixed"} onChange={(l) => { if (l !== "mixed") g.config({ botLevel: l }); }} options={LEVELS} /></div>}
            <button class="btn primary big" data-testid="start" onClick={() => g.start()}>Start game</button>
            <p class="hint">Empty seats are filled by bots.</p>
          </div>
        ) : (
          <p class="muted">{room.hostId ? "Waiting for the host to start…" : "Waiting for the game to start…"}{room.isPublic && " Public rooms also start automatically shortly after the first player sits."}</p>
        )}
        {g.lastError && <p class="error" role="alert">{g.lastError}</p>}
        {!g.connected && <p class="hint">Reconnecting…</p>}
      </section>
    </main></div>
  );
}
