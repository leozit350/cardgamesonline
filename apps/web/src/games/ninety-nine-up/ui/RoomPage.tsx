import { SUPPORTED_PLAYER_COUNTS, type BotLevel } from "@cgo/ninety-nine-up-engine";
import { useEffect, useRef, useState } from "preact/hooks";
import { useRerender } from "../../../shared/hooks";
import { go } from "../../../shared/nav";
import { getPlayerId } from "../../../shared/playerId";
import { OnlineGame } from "../game/online";
import { HOME, roomHash } from "../routes";
import { Logo } from "./Card";
import { LEVELS, MODES } from "./Home";
import { Table } from "./Table";

const levelName = (l: BotLevel) => LEVELS.find((x) => x.v === l)?.t ?? l;

export function RoomPage({ code }: { code: string }) {
  const ref = useRef<OnlineGame | null>(null);
  if (!ref.current || ref.current.code !== code) { ref.current?.dispose(); ref.current = new OnlineGame(code); }
  const g = ref.current;
  const [bump] = useRerender();
  useEffect(() => { const un = g.subscribe(bump); bump(); return un; }, [g, bump]);
  useEffect(() => { (window as unknown as { __nn?: unknown }).__nn = g; return () => g.dispose(); }, [g]);
  const [copied, setCopied] = useState(false);

  const leave = () => { g.stand(); go(HOME); };
  const room = g.room;
  const inGame = g.view !== null || g.queue.length > 0 || (room && room.status !== "lobby" && g.mySeat !== null);
  if (inGame) return <Table ctrl={g} onLeave={leave} />;

  const link = location.origin + location.pathname + roomHash(code);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } };

  if (!room) {
    return (
      <div class="nn nn-page"><main class="screen center">
        <Logo height={44} />
        <p class="muted">{g.connected ? "Joining room…" : "Connecting…"}</p>
        <p>Room <b class="nn-code">{code}</b></p>
        {g.lastError && <p class="error">{g.lastError}</p>}
        <button class="btn ghost" onClick={leave}>Home</button>
      </main></div>
    );
  }

  const host = g.isHost;
  const me = g.mySeat;
  return (
    <div class="nn nn-page"><main class="screen nn-lobby">
      <header class="nn-bar"><button class="btn ghost small" onClick={leave}>Leave</button><Logo height={30} /></header>
      <section class="card-panel">
        <h2>Room <span class="nn-code">{room.code}</span> <small class="muted">{room.isPublic ? "public" : "private"} · {room.mode === "sudden" ? "Sudden death" : "Tokens"}</small></h2>
        <div class="nn-share">
          <input readOnly value={link} aria-label="Share link" onFocus={(e) => (e.target as HTMLInputElement).select()} />
          <button class="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        </div>
        {room.status === "playing" && <p class="muted">A game is in progress. Take a bot's seat to join in.</p>}
        <ul class="nn-seats">
          {room.seats.map((s) => (
            <li key={s.seat} class={me === s.seat ? "me" : ""}>
              <span class={`nn-dot ${s.kind === "human" && !s.connected ? "off" : ""}`} />
              <span class="nn-seat-name">{s.name}{me === s.seat && " (you)"}</span>
              {s.kind === "bot" && host && !room.isPublic && s.botLevel
                ? <select class="nn-lvl" aria-label={`${s.name} difficulty`} value={s.botLevel} onChange={(e) => g.seatLevel(s.seat, (e.target as HTMLSelectElement).value as BotLevel)}>{LEVELS.map((l) => <option key={l.v} value={l.v}>{l.t}</option>)}</select>
                : <span class="nn-badge">{s.kind === "bot" ? `bot${s.botLevel ? ` · ${levelName(s.botLevel)}` : ""}` : s.connected ? "human" : "away"}</span>}
              {s.kind === "human" && room.hostId === getPlayerId() && me === s.seat && <span class="nn-badge ok">host</span>}
              {s.kind === "bot" && me === null && <button class="btn small" onClick={() => g.sit(s.seat)}>Sit here</button>}
              {s.kind === "bot" && me !== null && me !== s.seat && <button class="btn small ghost" onClick={() => g.sit(s.seat)}>Move here</button>}
              {me === s.seat && <button class="btn small ghost" onClick={() => g.stand()}>Stand</button>}
            </li>
          ))}
        </ul>
        {room.spectators > 0 && <p class="hint">{room.spectators} watching</p>}
        {host ? (
          <div class="nn-host">
            <div class="row"><span>Players</span>
              <div class="seg" role="radiogroup" aria-label="Number of players">
                {SUPPORTED_PLAYER_COUNTS.map((n) => <button key={n} role="radio" aria-checked={room.numPlayers === n} class={room.numPlayers === n ? "on" : ""} onClick={() => g.config({ numPlayers: n })}>{n}</button>)}
              </div>
            </div>
            {!room.isPublic && <div class="row"><span>Mode</span>
              <div class="seg" role="radiogroup" aria-label="Mode">
                {MODES.map((m) => <button key={m.v} role="radio" aria-checked={room.mode === m.v} class={room.mode === m.v ? "on" : ""} onClick={() => g.config({ mode: m.v })}>{m.t}</button>)}
              </div>
            </div>}
            {!room.isPublic && <div class="row"><span>All bots</span>
              <div class="seg" role="radiogroup" aria-label="Bot difficulty">
                {LEVELS.map((l) => <button key={l.v} role="radio" aria-checked={g.botLevel === l.v} class={g.botLevel === l.v ? "on" : ""} onClick={() => g.config({ botLevel: l.v })}>{l.t}</button>)}
              </div>
            </div>}
            <button class="btn primary big" onClick={() => g.start()}>Start game</button>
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
