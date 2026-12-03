import type { PlayerView } from "@cgo/insurrection-engine";
import type { GameController } from "../game/controller";
import { CardFace } from "./Art";

type NameOf = (seat: number, you?: boolean) => string;

export function GameOver({ v, ctrl, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; nameOf: NameOf; onLeave: () => void }) {
  const w = v.winner;
  const you = w !== null && w === v.viewer;
  const order = v.seats.slice().sort((a, b) => Number(b.alive) - Number(a.alive) || b.cardCount - a.cardCount || b.coins - a.coins);
  return (
    <div class="ins-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
      <div class="ins-panel">
        <h2>Game over</h2>
        <p class="muted" data-testid="winner">{w === null ? "" : you ? "You seize the city-state!" : `${nameOf(w, false)} seizes the city-state.`}</p>
        <div class="ins-table-wrap">
          <table class="ins-score">
            <thead><tr><th>Faction</th><th>Coins</th><th>Lost influence</th></tr></thead>
            <tbody>
              {order.map((s) => (
                <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${s.seat === w ? "win" : ""}`}>
                  <td>{nameOf(s.seat, false)}{s.seat === v.viewer ? " (you)" : ""}{s.seat === w ? " ★" : ""}</td>
                  <td>{s.coins}</td>
                  <td><span class="ins-res-cards">{s.revealed.length ? s.revealed.map((r, i) => <CardFace key={i} r={r} class="mini" />) : <span class="muted">none</span>}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div class="btn-row">
          {v.viewer !== null && <button class="btn primary" data-testid="rematch" onClick={() => ctrl.rematch()}>Rematch</button>}
          <button class="btn" onClick={onLeave}>Home</button>
        </div>
      </div>
    </div>
  );
}
