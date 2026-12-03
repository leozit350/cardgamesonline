import type { PlayerView } from "@cgo/beetle-craps-engine";
import type { GameController } from "../game/controller";
import { RowTokens, kindName } from "./Art";

const plural = (n: string): string => (n.endsWith("y") ? n.slice(0, -1) + "ies" : n + "s");

type NameOf = (seat: number, you?: boolean) => string;

export function GameOver({ v, ctrl, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; nameOf: NameOf; onLeave: () => void }) {
  const loser = v.loser as number;
  const youLost = loser === v.viewer;
  const four = v.seats[loser]?.row.findIndex((n) => n >= 4) ?? -1;
  const why = v.loseReason === "four" && four >= 0
    ? `${nameOf(loser)} ${youLost ? "have" : "has"} four ${plural(kindName(four))} face up.`
    : `${nameOf(loser)} ${youLost ? "have" : "has"} no cards left to offer.`;
  const none = new Set<string>();
  return (
    <div class="bc-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
      <div class="bc-panel">
        <h2 data-testid="loser-line">{youLost ? "You lose!" : `${nameOf(loser, false)} loses!`}</h2>
        <p class="muted" data-testid="lose-reason">{why} Everyone else wins.</p>
        <div class="bc-res">
          {v.seats.map((s) => (
            <section key={s.seat} class={`bc-res-p ${s.seat === loser ? "lost" : "won"} ${s.seat === v.viewer ? "you" : ""}`}>
              <header>
                <b class="bc-res-name">{nameOf(s.seat, false)}{s.seat === v.viewer ? " (you)" : ""}</b>
                <span class={`bc-res-tag ${s.seat === loser ? "bad" : "ok"}`}>{s.seat === loser ? "Lost" : "Wins"}</span>
              </header>
              <div class="bc-res-row"><RowTokens row={s.row} seat={s.seat} hid={none} /></div>
              <p class="muted bc-res-n">{s.row.reduce((a, b) => a + b, 0)} face up · {s.handCount} in hand</p>
            </section>
          ))}
        </div>
        <div class="btn-row">
          {v.viewer !== null && <button class="btn primary" data-testid="rematch" onClick={() => ctrl.rematch()}>Rematch</button>}
          <button class="btn" onClick={onLeave}>Home</button>
        </div>
      </div>
    </div>
  );
}
