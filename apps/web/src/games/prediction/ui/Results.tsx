import { SUIT_NAMES, type PlayerView } from "@cgo/prediction-engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { SoloGame } from "../game/solo";
import { CardFace, SuitIcon } from "./Art";

type NameOf = (seat: number, you?: boolean) => string;

export function RoundResults({ v, ctrl, nameOf }: { v: PlayerView; ctrl: GameController; nameOf: NameOf }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const r = v.lastRound;
  const left = ctrl.kind === "solo" && (ctrl as SoloGame).nextRoundAt ? Math.max(0, Math.ceil(((ctrl as SoloGame).nextRoundAt! - now) / 1000)) : null;
  if (!r) return null;
  const top = Math.max(...r.scores);
  return (
    <div class="pr-overlay" role="dialog" aria-modal="true" aria-label="Round results" data-testid="round-results">
      <div class="pr-panel">
        <h2>Round {v.round + 1} of {v.rounds} <small class="muted"><SuitIcon s={r.trump} size={16} /> {SUIT_NAMES[r.trump]} was trump</small></h2>
        <div class="pr-res">
          {r.rows.map((row) => (
            <section key={row.seat} class={`pr-res-p ${row.seat === v.viewer ? "you" : ""} ${row.fulfilled ? "hit" : ""}`}>
              <header>
                <b class="pr-res-name">{nameOf(row.seat, false)}{row.seat === v.viewer ? " (you)" : ""}</b>
                <span class="pr-res-total">{row.forfeit ? "0" : `+${row.total}`}</span>
              </header>
              <div class="pr-res-bet">
                <span class="pr-res-cards">{row.betCards.map((c) => <CardFace key={c} c={c} class="pr-mini" />)}</span>
                <span class="pr-res-line">Predicted <b>{row.bet}</b> · won <b>{row.tricks}</b></span>
              </div>
              <p class={`pr-res-note ${row.fulfilled ? "ok" : row.forfeit ? "bad" : ""}`}>
                {row.forfeit ? "Stuck with the Echo on the lead: no points this round."
                  : row.fulfilled ? `Spot on! ${row.trickPoints} for tricks + ${row.bonus} bonus.`
                  : `${row.trickPoints} for tricks, no bonus (${row.tricks > row.bet ? "over" : "under"} by ${Math.abs(row.tricks - row.bet)}).`}
              </p>
              <p class={`pr-res-sum ${r.scores[row.seat] === top ? "lead" : ""}`}>Total <b data-testid={`res-total-${row.seat}`}>{r.scores[row.seat]}</b></p>
            </section>
          ))}
        </div>
        <div class="btn-row">
          {v.viewer === null
            ? <p class="muted">The next round starts automatically.</p>
            : <button class="btn primary" disabled={voted} data-testid="next-round" onClick={() => { setVoted(true); ctrl.nextRound(); }}>{voted && ctrl.kind === "online" ? "Waiting for the others…" : `Next round${left !== null ? ` (${left})` : ""}`}</button>}
        </div>
      </div>
    </div>
  );
}

export function GameOver({ v, ctrl, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; nameOf: NameOf; onLeave: () => void }) {
  const winners = v.winners ?? [];
  const names = winners.map((w) => nameOf(w)).join(" and ");
  const tied = winners.length > 1;
  const order = v.seats.slice().sort((a, b) => b.score - a.score || b.fulfilled - a.fulfilled);
  return (
    <div class="pr-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
      <div class="pr-panel">
        <h2>Game over</h2>
        <p class="muted">{names} {winners.length === 1 && winners[0] === v.viewer ? "win" : "wins"}{tied ? " (shared victory)" : ""} with {order[0].score} points.</p>
        <div class="pr-table-wrap">
          <table class="pr-score">
            <thead><tr><th>Player</th><th>Points</th><th>Exact</th><th>By round</th></tr></thead>
            <tbody>
              {order.map((s) => (
                <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${winners.includes(s.seat) ? "win" : ""}`}>
                  <td>{nameOf(s.seat, false)}</td>
                  <td><b>{s.score}</b></td>
                  <td>{s.fulfilled}/{v.rounds}</td>
                  <td class="muted pr-rounds">{s.roundScores.join(" · ")}</td>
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
