import { GOODS, CAMEL_TOKEN, type GameEvent, type PlayerView } from "@cgo/bazaar-run-engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { SoloGame } from "../game/solo";
import { Bonus, CamelToken, Coin, Seal } from "./Art";

type NameOf = (seat: number, you?: boolean) => string;
type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;

const REASON: Record<string, string> = {
  stacks: "Three goods token stacks ran out.",
  deck: "The deck ran out.",
  turnLimit: "The round hit the turn limit.",
};

export function RoundResults({ v, ctrl, ev, nameOf }: { v: PlayerView; ctrl: GameController; ev: RoundEnd | null; nameOf: NameOf }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const lr = v.lastRound;
  const r = ev && ev.round === v.round ? ev : lr;
  const left = ctrl.kind === "solo" && (ctrl as SoloGame).nextRoundAt ? Math.max(0, Math.ceil(((ctrl as SoloGame).nextRoundAt! - now) / 1000)) : null;
  if (!r) return null;
  return (
    <div class="bz-overlay" role="dialog" aria-modal="true" aria-label="Round results" data-testid="round-results">
      <div class="bz-panel">
        <h2>Round {v.round + 1} results</h2>
        <p class="muted">{REASON[r.reason] ?? ""} {r.winner === null ? "A dead heat: nobody earns a seal." : `${nameOf(r.winner)} ${r.winner === v.viewer ? "win" : "wins"} the round and earns a seal.`}</p>
        <div class="bz-res">
          {v.seats.map((s) => {
            const win = r.winner === s.seat;
            const b = r.breakdown[s.seat];
            const bonus = r.bonusTokens[s.seat] ?? [];
            const sealsBefore = r.seals[s.seat] - (win ? 1 : 0);
            return (
              <section key={s.seat} class={`bz-res-p ${win ? "win" : ""} ${s.seat === v.viewer ? "you" : ""}`}>
                <header><b class="bz-res-name">{nameOf(s.seat, false)}{s.seat === v.viewer ? " (you)" : ""}</b>
                  <span class="bz-res-seals">{Array.from({ length: v.sealsToWin }, (_, i) => <Seal key={i} on={i < r.seals[s.seat]} class={win && i === sealsBefore ? "stamp" : ""} />)}</span></header>
                <dl>
                  <div class="bz-res-row"><dt>Goods tokens</dt><dd><span class="bz-res-coins">{GOODS.flatMap((g) => s.goodsTokens[g].map((t, j) => <Coin key={`${g}${j}`} v={t} g={g} />))}</span><b>{b.goods}</b></dd></div>
                  <div class="bz-res-row"><dt>Bonus tokens</dt><dd><span class="bz-res-coins">{bonus.map((t, j) => <Bonus key={j} tier={t.tier} v={t.value} class="reveal" style={{ animationDelay: `${j * 160 + 200}ms` }} />)}{bonus.length === 0 && <i class="muted">none</i>}</span><b>{b.bonus}</b></dd></div>
                  <div class="bz-res-row"><dt>Camel token <small>(herd {s.camels})</small></dt><dd><span class="bz-res-coins">{b.camel > 0 ? <CamelToken class="reveal" /> : <i class="muted">{r.camelTokenTo === null ? "tie" : "no"}</i>}</span><b>{b.camel > 0 ? CAMEL_TOKEN : 0}</b></dd></div>
                </dl>
                <p class="bz-res-total">Total <b data-testid={`res-total-${s.seat}`}>{r.scores[s.seat]}</b></p>
              </section>
            );
          })}
        </div>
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
  const winner = v.seats.reduce((a, s) => (s.seals > a.seals ? s : a), v.seats[0]);
  const lr = v.lastRound;
  return (
    <div class="bz-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
      <div class="bz-panel">
        <h2>Game over</h2>
        <p class="muted">{nameOf(winner.seat)} {winner.seat === v.viewer ? "win" : "wins"} the game with {winner.seals} seals.{lr && lr.reason ? ` ${REASON[lr.reason]}` : ""}</p>
        <table class="bz-score">
          <thead><tr><th>Player</th><th>Seals</th><th>Rounds</th></tr></thead>
          <tbody>
            {v.seats.map((s) => (
              <tr key={s.seat} class={`${s.seat === v.viewer ? "you" : ""} ${s.seat === winner.seat ? "win" : ""}`}>
                <td>{nameOf(s.seat, false)}</td>
                <td><span class="bz-res-seals">{Array.from({ length: v.sealsToWin }, (_, i) => <Seal key={i} on={i < s.seals} class={s.seat === winner.seat && i === s.seals - 1 ? "stamp" : ""} />)}</span></td>
                <td class="muted bz-rounds">{s.roundScores.join(" · ")}</td>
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
