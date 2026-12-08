import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";

const AFK_WARN_MS = 20000;

/** AFK countdown for me, "away" banners with Continue (private rooms), and the take-it-back prompt. */
export function Presence({ ctrl }: { ctrl: OnlineGame }) {
  const [, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 500); return () => clearInterval(t); }, []);
  useEffect(() => ctrl.subscribe(() => setN((x) => x + 1)), [ctrl]);
  const room = ctrl.room;
  if (!room || room.status !== "playing") return null;
  const me = ctrl.mySeat;
  const mine = me !== null ? room.seats[me] : null;
  const left = mine?.afkInMs !== undefined ? ctrl.roomAt + mine.afkInMs - Date.now() : null;
  const away = room.seats.filter((s) => s.kind === "human" && s.absent && s.seat !== me);
  return (
    <div class="qc-presence" role="status">
      {left !== null && left > 0 && left <= AFK_WARN_MS && (
        <div class="qc-afk" role="alertdialog" aria-live="assertive" aria-label="Still there?" data-testid="afk-warn">
          <div>{room.isPublic ? "A bot will take over in" : "Others can continue without you in"} <b class="qc-afk-secs">{Math.ceil(left / 1000)} s</b></div>
          <button class="btn primary big" autoFocus onClick={() => ctrl.stillHere()}>Keep playing</button>
        </div>
      )}
      {ctrl.canReclaim && (
        <div class="qc-pbanner">A bot took over your seat. <button class="btn small" onClick={() => ctrl.reclaim()}>Take it back</button></div>
      )}
      {me !== null && away.map((s) => (
        <div key={s.seat} class="qc-pbanner">{s.name} seems to be away. <button class="btn small" onClick={() => ctrl.continueWithout(s.seat)}>Continue without them</button></div>
      ))}
    </div>
  );
}

export function Spectating({ ctrl, totals }: { ctrl: GameController; totals: Record<number, number> }) {
  const g = ctrl as OnlineGame;
  const bots = ctrl.kind === "online" ? ctrl.seats.filter((s) => s.kind === "bot") : [];
  return (
    <div class="qc-spectating">
      <p class="muted">You are spectating.{bots.length > 0 && " Take a bot's seat to join in:"}</p>
      {bots.length > 0 && (
        <div class="btn-row">
          {bots.map((s) => <button key={s.seat} class="btn small" onClick={() => g.sit(s.seat)} aria-label={`Sit at seat ${s.seat + 1}, ${s.name}`}>{s.name} ({totals[s.seat] ?? 0} points)</button>)}
        </div>
      )}
    </div>
  );
}
