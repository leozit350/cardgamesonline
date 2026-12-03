import { FRAME_0_SCORE, PREFIX_POINTS, longestRun, prefixLength, runBonus, type GameEvent, type PlayerView } from "@cgo/frame-0-engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { SoloGame } from "../game/solo";
import { Rack, runSpan } from "./Rack";

type NameOf = (seat: number, you?: boolean) => string;
type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;

/** A compact stacked rack of revealed cards with the ascending prefix lit and per-card points. */
function Revealed({ frame, seat, hiRun }: { frame: number[]; seat: number; hiRun?: boolean }) {
  const pre = prefixLength(frame);
  return (
    <div class="f0-rev" aria-label={`${pre} cards in order`}>
      <Rack cards={frame} seat={seat} size="res" pre={pre} showPts plates run={hiRun ? runSpan(frame) : null} label="Final rack, lowest at the bottom" />
    </div>
  );
}

export function RoundResults({ v, ctrl, ev, nameOf }: { v: PlayerView; ctrl: GameController; ev: RoundEnd | null; nameOf: NameOf }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const fallback = !ev || ev.round !== v.round;
  const left = ctrl.kind === "solo" && (ctrl as SoloGame).nextRoundAt ? Math.max(0, Math.ceil(((ctrl as SoloGame).nextRoundAt! - now) / 1000)) : null;
  return (
    <div class="f0-overlay" role="dialog" aria-modal="true" aria-label="Round results">
      <div class="f0-panel">
        <h2>Round {v.round + 1} results</h2>
        <p class="muted">{v.roundWinner !== null ? `${nameOf(v.roundWinner)} completed all ten frames: Frame-0! ${FRAME_0_SCORE} points.` : "Nobody finished: the round ended in a stalemate."}</p>
        <ul class="f0-res">
          {v.seats.map((s) => {
            const frame = s.frame ?? [];
            const win = v.roundWinner === s.seat;
            const pre = prefixLength(frame);
            const score = !fallback ? ev!.scores[s.seat] : s.roundScores[s.roundScores.length - 1] ?? pre * PREFIX_POINTS;
            const bonus = win ? (!fallback && ev!.bonus ? ev!.bonus[s.seat] : runBonus(frame)) : 0;
            return (
              <li key={s.seat} class={s.seat === v.viewer ? "you" : ""}>
                <div class="f0-res-head">
                  <b class="f0-res-name">{nameOf(s.seat, false)}{s.seat === v.viewer ? " (you)" : ""}</b>
                  <span class="muted">{win ? "Frame-0!" : `${pre} in order`}</span>
                  <b class="f0-res-score">+{score}</b>
                  <span class="f0-res-total" title="Total">{s.total} / {v.targetScore}</span>
                </div>
                {win && <p class="f0-res-bonus" data-testid="res-bonus">Frame-0 {FRAME_0_SCORE}{bonus > 0 ? ` + run of ${longestRun(frame)} bonus ${bonus}` : ""} = {FRAME_0_SCORE + bonus}</p>}
                <Revealed frame={frame} seat={s.seat} hiRun={win && bonus > 0} />
              </li>
            );
          })}
        </ul>
        <div class="btn-row">
          {v.viewer === null
            ? <p class="muted">The next round starts automatically.</p>
            : <button class="btn primary" disabled={voted} onClick={() => { setVoted(true); ctrl.nextRound(); }}>{voted && ctrl.kind === "online" ? "Waiting for the others…" : `Next round${left !== null ? ` (${left})` : ""}`}</button>}
        </div>
      </div>
    </div>
  );
}

export function GameOver({ v, ctrl, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; nameOf: NameOf; onLeave: () => void }) {
  const standings = v.seats.map((s) => ({ seat: s.seat, total: s.total, rounds: s.roundScores, frame: s.frame ?? [] })).sort((a, b) => b.total - a.total);
  const best = standings[0]?.total;
  let rank = 0;
  return (
    <div class="f0-overlay" role="dialog" aria-modal="true" aria-label="Game over">
      <div class="f0-panel">
        <h2>Game over</h2>
        <p class="muted">{standings.filter((s) => s.total === best).map((s) => nameOf(s.seat, false)).join(" & ")} won with {best} points.</p>
        <table class="f0-score">
          <thead><tr><th>#</th><th>Player</th><th>Rounds</th><th>Total</th></tr></thead>
          <tbody>
            {standings.map((s, i) => {
              if (i === 0 || s.total !== standings[i - 1].total) rank = i + 1;
              return (
                <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${s.total === best ? "win" : ""}`}>
                  <td>{rank}</td><td>{nameOf(s.seat, false)}</td>
                  <td class="muted f0-rounds">{s.rounds.join(" · ")}</td>
                  <td><b>{s.total}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div class="btn-row">
          {v.viewer !== null && <button class="btn primary" onClick={() => ctrl.rematch()}>Rematch</button>}
          <button class="btn" onClick={onLeave}>Home</button>
        </div>
      </div>
    </div>
  );
}
