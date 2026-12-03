import { TRICK_BANDS, type PlayerView } from "@cgo/wolf-in-the-forest-engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { SoloGame } from "../game/solo";

type NameOf = (seat: number, you?: boolean) => string;

const bandText = (t: number): string => {
  const b = TRICK_BANDS.find((x) => t >= x.from && t <= x.to)!;
  return b.from === b.to ? `${b.from}` : b.to >= 13 ? `${b.from}+` : `${b.from}–${b.to}`;
};

export function RoundResults({ v, ctrl, nameOf }: { v: PlayerView; ctrl: GameController; nameOf: NameOf }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const r = v.lastRound;
  const left = ctrl.kind === "solo" && (ctrl as SoloGame).nextRoundAt ? Math.max(0, Math.ceil(((ctrl as SoloGame).nextRoundAt! - now) / 1000)) : null;
  if (!r) return null;
  return (
    <div class="wf-overlay" role="dialog" aria-modal="true" aria-label="Round results" data-testid="round-results">
      <div class="wf-panel">
        <h2>Round {v.round + 1} results</h2>
        <p class="muted">Each player scores by their own tricks (7–9 or 0–3 score 6), plus Squirrel points.</p>
        <div class="wf-res">
          {v.seats.map((s) => (
            <section key={s.seat} class={`wf-res-p ${s.seat === v.viewer ? "you" : ""}`}>
              <header><b class="wf-res-name">{nameOf(s.seat, false)}{s.seat === v.viewer ? " (you)" : ""}</b></header>
              <dl>
                <div class="wf-res-row"><dt>Tricks won</dt><dd>{r.tricks[s.seat]} <small class="muted">band {bandText(r.tricks[s.seat])}</small></dd></div>
                <div class="wf-res-row"><dt>Band points</dt><dd>{r.trickPoints[s.seat]}</dd></div>
                <div class="wf-res-row"><dt>Squirrel points</dt><dd>{r.sevenPoints[s.seat]}</dd></div>
                <div class="wf-res-row tot"><dt>Round</dt><dd><b data-testid={`res-total-${s.seat}`}>+{r.scores[s.seat]}</b></dd></div>
              </dl>
              <div class="wf-meter" aria-label={`Total ${r.totals[s.seat]} of ${v.targetScore}`}><i style={{ width: `${Math.min(100, (r.totals[s.seat] / v.targetScore) * 100)}%` }} /></div>
              <p class="wf-res-total">Total <b data-testid={`res-sum-${s.seat}`}>{r.totals[s.seat]}</b><small> / {v.targetScore}</small></p>
            </section>
          ))}
        </div>
        {r.totals[0] >= v.targetScore && r.totals[0] === r.totals[1] && <p class="muted">Tied at the target: one more round decides it.</p>}
        <div class="btn-row">
          {v.viewer === null
            ? <p class="muted">The next round starts automatically.</p>
            : <button class="btn primary" disabled={voted} data-testid="next-round" onClick={() => { setVoted(true); ctrl.nextRound(); }}>{voted && ctrl.kind === "online" ? "Waiting for the other player…" : `Next round${left !== null ? ` (${left})` : ""}`}</button>}
        </div>
      </div>
    </div>
  );
}

export function GameOver({ v, ctrl, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; nameOf: NameOf; onLeave: () => void }) {
  const w = v.winner ?? 0;
  return (
    <div class="wf-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
      <div class="wf-panel">
        <h2>Game over</h2>
        <p class="muted">{nameOf(w)} {w === v.viewer ? "win" : "wins"} the game with {v.seats[w].score} points.</p>
        <table class="wf-score-t">
          <thead><tr><th>Player</th><th>Total</th><th>Rounds</th></tr></thead>
          <tbody>
            {v.seats.map((s) => (
              <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${s.seat === w ? "win" : ""}`}>
                <td>{nameOf(s.seat, false)}</td>
                <td><b>{s.score}</b></td>
                <td class="muted wf-rounds">{s.roundScores.join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div class="btn-row">
          {v.viewer !== null && <button class="btn primary" data-testid="rematch" onClick={() => ctrl.rematch()}>Rematch</button>}
          <button class="btn" onClick={onLeave}>Home</button>
        </div>
      </div>
    </div>
  );
}
