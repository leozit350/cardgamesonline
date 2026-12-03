import { LevelSelect } from "../../../shared/SeatLevels";
import { SUPPORTED_PLAYER_COUNTS } from "@cgo/insurrection-engine";
import { useEffect, useRef, useState } from "preact/hooks";
import { useRerender } from "../../../shared/hooks";
import { go } from "../../../shared/nav";
import { getPlayerId } from "../../../shared/playerId";
import { OnlineGame } from "../game/online";
import { HOME, roomHash } from "../routes";
import { Logo } from "./Art";
import { Table } from "./Table";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function RoomPage({ code }: { code: string }) {
  const ref = useRef<OnlineGame | null>(null);
  if (!ref.current || ref.current.code !== code) { ref.current?.dispose(); ref.current = new OnlineGame(code); }
  const g = ref.current;
  const [bump] = useRerender();
  useEffect(() => { const un = g.subscribe(bump); bump(); return un; }, [g, bump]);
  useEffect(() => { (window as unknown as { __ins?: unknown }).__ins = g; return () => g.dispose(); }, [g]);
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
      <div class="ins ins-page"><main class="screen center">
        <Logo height={44} />
        <p class="muted">{g.connected ? "Joining room…" : "Connecting…"}</p>
        <p>Room <b class="ins-code">{code}</b></p>
        {g.lastError && <p class="error">{g.lastError}</p>}
        <button class="btn ghost" onClick={leave}>Home</button>
      </main></div>
    );
  }

  const host = g.isHost;
  const me = g.mySeat;
  return (
    <div class="ins ins-page"><main class="screen ins-lobby">
      <header class="ins-bar"><button class="btn ghost small" onClick={leave}>Leave</button><Logo height={32} /></header>
      <section class="card-panel">
        <h2>Room <span class="ins-code">{room.code}</span> <small class="muted">{room.isPublic ? "public" : "private"}</small></h2>
        <div class="ins-share">
          <input readOnly value={link} aria-label="Share link" onFocus={(e) => (e.target as HTMLInputElement).select()} />
          <button class="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        </div>
        {room.status === "playing" && <p class="muted">A game is in progress. Take a bot's seat to join in.</p>}
        <ul class="ins-seats">
          {room.seats.map((s) => (
            <li key={s.seat} class={me === s.seat ? "me" : ""}>
              <span class={`ins-dot ${s.kind === "human" && !s.connected ? "off" : ""}`} />
              <span class="ins-seat-name">{s.name}{me === s.seat && " (you)"}</span>
              {s.kind === "bot" && host && !room.isPublic && s.botLevel
                ? <><span class="ins-badge">bot</span><LevelSelect value={s.botLevel} label={`${s.name} difficulty`} onChange={(l) => g.seatLevel(s.seat, l)} /></>
                : <span class="ins-badge">{s.kind === "bot" ? `bot${s.botLevel ? ` · ${cap(s.botLevel)}` : ""}` : s.connected ? "human" : "away"}</span>}
              {s.kind === "human" && room.hostId && room.hostId === getPlayerId() && me === s.seat && <span class="ins-badge ok">host</span>}
              {s.kind === "bot" && me === null && <button class="btn small" onClick={() => g.sit(s.seat)}>Sit here</button>}
              {s.kind === "bot" && me !== null && me !== s.seat && <button class="btn small ghost" onClick={() => g.sit(s.seat)}>Move here</button>}
              {me === s.seat && <button class="btn small ghost" onClick={() => g.stand()}>Stand</button>}
            </li>
          ))}
        </ul>
        {room.spectators > 0 && <p class="hint">{room.spectators} watching</p>}
        {host ? (
          <div class="ins-host">
            {room.status === "lobby" && <div class="row"><span>Players</span>
              <div class="seg" role="radiogroup" aria-label="Players">
                {SUPPORTED_PLAYER_COUNTS.map((n) => <button key={n} role="radio" aria-checked={room.numPlayers === n} class={room.numPlayers === n ? "on" : ""} data-testid={`players-${n}`} onClick={() => g.setPlayers(n)}>{n}</button>)}
              </div>
            </div>}
            {!room.isPublic && room.botLevel && <div class="row"><span>All bots</span>
              <div class="seg" role="radiogroup" aria-label="Bot difficulty">
                {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <button key={l} role="radio" aria-checked={g.botLevel === l} class={g.botLevel === l ? "on" : ""} onClick={() => g.config(l)}>{cap(l)}</button>)}
              </div>
            </div>}
            <button class="btn primary big" onClick={() => g.start()}>Start game</button>
            <p class="hint">An empty seat is filled by a bot.</p>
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
