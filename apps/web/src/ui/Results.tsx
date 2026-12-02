import type { GameEvent, PlayerView } from "@pnp/engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { SoloGame } from "../game/solo";

type NameOf = (seat: number, you?: boolean) => string;

export function RoundResults({ v, ctrl, ev, nameOf }: { v: PlayerView; ctrl: GameController; ev: Extract<GameEvent, { type: "roundEnd" }> | null; nameOf: NameOf }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const fallback = !ev || ev.round !== v.round;
  const rows = v.seats.map((s) => {
    const idx = s.seat;
    const b = !fallback ? ev!.breakdown[idx] : { captured: s.captured, tokens: s.scoutTokens, handPenalty: v.roundEnder === idx ? 0 : s.handSize, chips: v.limitedScouts ? s.scoutChips : 0 };
    const score = !fallback ? ev!.scores[idx] : s.roundScores[s.roundScores.length - 1] ?? b.captured + b.tokens - b.handPenalty + (b.chips ?? 0);
    return { seat: idx, b, score, total: s.total };
  });
  const showChips = v.limitedScouts || rows.some((r) => (r.b.chips ?? 0) > 0);
  const ender = !fallback ? ev!.ender : v.roundEnder;
  const left = ctrl.kind === "solo" && (ctrl as SoloGame).nextRoundAt ? Math.max(0, Math.ceil(((ctrl as SoloGame).nextRoundAt! - now) / 1000)) : null;
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Round results">
      <div class="panel">
        <h2>Round {v.round + 1} results</h2>
        <p class="muted">{!fallback && ev!.reason === "emptyHand" ? `${nameOf(ender ?? 0)} emptied ${ender === v.viewer ? "your" : "their"} hand.` : `Nobody beat ${nameOf(ender ?? 0, false)}'s show.`}</p>
        <table class="score">
          <thead><tr><th>Player</th><th title="Captured cards">Captured</th>{!v.limitedScouts && <th title="Scout tokens">Tokens</th>}<th title="Cards left in hand">Hand</th>{showChips && <th title="Unspent scout chips, 1 point each">Unspent chips</th>}<th>Round</th><th>Total</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.seat} class={r.seat === v.viewer ? "you" : ""}>
                <td>{nameOf(r.seat, false)}{r.seat === ender && <span class="badge ok" title="Ended the round: no hand penalty">ender</span>}</td>
                <td>+{r.b.captured}</td>{!v.limitedScouts && <td>+{r.b.tokens}</td>}
                <td>{r.seat === ender ? <span class="muted">exempt</span> : `−${r.b.handPenalty}`}</td>
                {showChips && <td>+{r.b.chips ?? 0}</td>}
                <td><b>{r.score >= 0 ? "+" : "−"}{Math.abs(r.score)}</b></td>
                <td><b>{r.total}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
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
  const standings = v.seats.map((s) => ({ seat: s.seat, total: s.total, rounds: s.roundScores })).sort((a, b) => b.total - a.total);
  const best = standings[0]?.total;
  let rank = 0;
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Game over">
      <div class="panel">
        <h2>Game over</h2>
        <p class="muted">{standings.filter((s) => s.total === best).map((s) => nameOf(s.seat, false)).join(" & ")} won.</p>
        <table class="score">
          <thead><tr><th>#</th><th>Player</th><th>Rounds</th><th>Total</th></tr></thead>
          <tbody>
            {standings.map((s, i) => {
              if (i === 0 || s.total !== standings[i - 1].total) rank = i + 1;
              return (
                <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${s.total === best ? "win" : ""}`}>
                  <td>{rank}</td><td>{nameOf(s.seat, false)}</td>
                  <td class="muted">{s.rounds.map((r) => (r >= 0 ? "+" : "−") + Math.abs(r)).join("  ")}</td>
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
