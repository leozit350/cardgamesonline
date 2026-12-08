import {
  BLOCKED, EMPTY, NEUTRAL, animationMs, estimateTricks, legalMoves, redOpen, rulesFor, whyIllegal,
  type BotLevel, type ColourIdx, type GameEvent, type PlayerView,
} from "@cgo/quantum-cats-engine";
import { Fragment } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import type { SoloGame } from "../game/solo";
import { useRerender } from "../../../shared/hooks";
import { COL, Logo, Markers, NumCard, SEAT_HUES, uniqueInitials } from "./Art";
import { HowTo } from "./HowTo";
import { Presence, Spectating } from "./Presence";

const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong" };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const C4: ColourIdx[] = [0, 1, 2, 3];

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const busy = useRef(false);
  const [log, setLog] = useState<string[]>([]);
  const [selIdx, setSel] = useState<number | null>(null);
  const [rules, setRules] = useState(false);
  const [why, setWhy] = useState("");
  const [, force] = useState(0);

  const nameOf = useCallback((seat: number, you = true) => {
    if (you && seat === ctrl.view?.viewer) return "You";
    return ctrl.seats[seat]?.name ?? `Seat ${seat + 1}`;
  }, [ctrl]);

  const describe = useCallback((e: GameEvent): string | null => {
    const w = (s: number) => nameOf(s);
    const me = (s: number) => s === ctrl.view?.viewer;
    switch (e.type) {
      case "roundStart": return `Round ${e.round + 1} begins: ${nameOf(e.startPlayer, true)} ${me(e.startPlayer) ? "are" : "is"} the start player`;
      case "predict": return `${w(e.seat)} ${me(e.seat) ? "predict" : "predicts"} ${e.n} trick${e.n === 1 ? "" : "s"}`;
      case "play": return `${w(e.seat)} ${me(e.seat) ? "play" : "plays"} ${COL[e.colour].name.toLowerCase()} ${e.card}${e.lostMarker !== null ? ` and ${me(e.seat) ? "lose" : "loses"} the ${COL[e.lostMarker].name.toLowerCase()} marker` : ""}`;
      case "trickEnd": return `${w(e.winner)} ${me(e.winner) ? "win" : "wins"} the trick`;
      case "paradox": return `Paradox! ${w(e.seat)} cannot play anything`;
      default: return null;
    }
  }, [ctrl, nameOf]);

  // Present queued updates one at a time, pausing for each update's events.
  useEffect(() => {
    if (busy.current) return;
    busy.current = true;
    (async () => {
      while (ctrl.queue.length) {
        const u = ctrl.queue.shift()!;
        setShown(u.view);
        const lines = u.events.map(describe).filter((x): x is string => !!x);
        if (lines.length) setLog((l) => [...l, ...lines].slice(-5));
        if (u.events.some((e) => e.type === "roundStart")) setSel(null);
        const ms = Math.min(1800, animationMs(u.events.filter((e) => e.type !== "roundStart" && e.type !== "discard")));
        if (ms > 0 && ctrl.queue.length > 0) await sleep(ms);
      }
      busy.current = false;
      force((x) => x + 1);
    })();
  }, [tick, ctrl, describe]);

  const v = shown;
  if (!v) return <div class="qc qc-page"><main class="screen center"><Logo height={44} /><p class="muted">Dealing…</p></main></div>;

  const me = v.viewer;
  const n = v.numPlayers;
  const live = ctrl.view?.version === v.version; // the table shows the latest state: actions allowed
  const mine = me !== null ? v.seats[me] : null;
  const hand = mine?.hand ?? [];
  const sel = selIdx !== null && selIdx < hand.length ? hand[selIdx] : null;
  const leading = !v.trick || v.trick.plays.length === 0;
  const myTurn = me !== null && live && (v.phase === "play" || v.phase === "predict") && v.turn === me;
  const myDiscard = me !== null && live && v.phase === "discard" && mine && !mine.discarded;
  const legal = myTurn && v.phase === "play" && mine ? legalMoves(v.board, mine.markers, hand, leading) : [];
  const legalCards = new Set(legal.map((m) => m.card));
  const selLegal = sel !== null ? legal.filter((m) => m.card === sel) : [];
  const ledColour = v.trick && v.trick.plays.length > 0 ? v.trick.plays[0].colour : null;

  const act = (a: Parameters<GameController["send"]>[0]) => { setWhy(""); if (ctrl.send(a)) setSel(null); };
  const playMove = (card: number, colour: ColourIdx) => act({ type: "play", card, colour });

  const clickCard = (c: number, i: number) => {
    if (myDiscard) { setSel(selIdx === i ? null : i); return; }
    if (!myTurn || v.phase !== "play") return;
    if (!legalCards.has(c)) { setWhy(`No colour is available for a ${c}: every ${c} space you could use is taken or its marker is lost.`); setSel(i); return; }
    setWhy("");
    setSel(selIdx === i ? null : i);
  };

  const clickCell = (colour: ColourIdx, num: number) => {
    if (!myTurn || v.phase !== "play" || !mine) return;
    if (legal.some((m) => m.card === num && m.colour === colour)) { playMove(num, colour); return; }
    const reason = whyIllegal(v.board, mine.markers, hand, leading, num, colour);
    if (reason) setWhy(reason);
  };

  const initials = uniqueInitials(v.seats.map((s) => ctrl.seats[s.seat]?.name ?? `P${s.seat + 1}`));
  const toAct = (seat: number) => (v.phase === "discard" ? !v.seats[seat].discarded : (v.phase === "play" || v.phase === "predict") && v.turn === seat);
  const totals: Record<number, number> = {};
  v.seats.forEach((s) => { totals[s.seat] = s.score; });

  // Cells of the trick on display (current, else the last completed one while nothing new is played).
  const showTrick = v.trick && v.trick.plays.length > 0 ? v.trick : v.phase === "play" && v.lastTrick ? v.lastTrick : null;
  const trickWinner = !v.trick && v.lastTrick && showTrick === v.lastTrick ? v.lastTrick.winner : null;
  const inTrick = new Set((showTrick?.plays ?? []).map((p) => `${p.colour}-${p.card}`));

  const maxN = rulesFor(n).maxNumber;
  const preds = rulesFor(n).predictions;

  // ------------------------------------------------------------ prompt
  let prompt: preact.ComponentChildren = null;
  if (v.phase === "discard") {
    if (myDiscard) {
      prompt = (
        <div class="qc-prompt">
          <p><b>Set one card aside</b> for this round (everyone does this at once).{sel === null && " Tap a card in your hand."}</p>
          {sel !== null && <button class="btn primary" data-testid="discard" onClick={() => act({ type: "discard", card: sel })}>Set aside the {sel}</button>}
        </div>
      );
    } else {
      const waiting = v.seats.filter((s) => !s.discarded).map((s) => nameOf(s.seat));
      prompt = <div class="qc-prompt"><p class="muted">{mine?.setAside != null ? <>You set aside a <b>{mine.setAside}</b>. </> : null}Waiting for {waiting.join(", ")} to set a card aside…</p></div>;
    }
  } else if (v.phase === "predict") {
    if (myTurn && preds) {
      const est = estimateTricks(hand, n);
      prompt = (
        <div class="qc-prompt">
          <p><b>How many tricks will you win?</b> <span class="muted">({v.tricksPerRound} tricks this round; your hand looks like about {est.toFixed(1)})</span></p>
          <div class="btn-row" role="group" aria-label="Prediction">
            {preds.map((k) => <button key={k} class="btn qc-pred-btn" data-testid={`predict-${k}`} onClick={() => act({ type: "predict", n: k })}>{k}</button>)}
          </div>
        </div>
      );
    } else prompt = <div class="qc-prompt"><p class="muted">Waiting for {nameOf(v.turn)} to predict…</p></div>;
  } else if (v.phase === "play") {
    if (myTurn && mine) {
      const head = leading
        ? `Your lead. ${redOpen(v.board) ? "Red is open." : "Red is closed: you may not lead red unless nothing else fits."}`
        : `Led colour: ${COL[ledColour!].name}. ${mine.markers[ledColour!] ? `Declaring another colour costs your ${COL[ledColour!].name.toLowerCase()} marker.` : ""}`;
      prompt = (
        <div class="qc-prompt">
          <p><b>{head}</b> {sel === null ? <span class="muted">Tap a card, then a colour, or tap a glowing space on the board.</span> : null}</p>
          {sel !== null && (
            <div class="qc-colours" role="group" aria-label={`Colour for your ${sel}`}>
              {C4.map((c) => {
                const ok = selLegal.some((m) => m.colour === c);
                const reason = ok ? "" : whyIllegal(v.board, mine.markers, hand, leading, sel, c) ?? "";
                const costs = ok && !leading && ledColour !== null && c !== ledColour && mine.markers[ledColour];
                return (
                  <button key={c} class={`qc-colbtn${ok ? "" : " off"}`} style={{ "--c": COL[c].hex, "--ci": COL[c].ink } as Record<string, string>} disabled={!ok} title={reason || undefined}
                    data-testid={`colour-${c}`} onClick={() => playMove(sel, c)} aria-label={`${COL[c].name} ${sel}${reason ? `: ${reason}` : ""}`}>
                    <span class="qc-colbtn-main">{COL[c].shape} {COL[c].name} {sel}</span>
                    <small>{ok ? (costs ? `lose ${COL[ledColour!].name.toLowerCase()} marker` : c === 0 ? "trump" : c === ledColour ? "follows" : "") : reason.replace(/\.$/, "")}</small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    } else prompt = <div class="qc-prompt"><p class="muted">{nameOf(v.turn)} {v.turn === me ? "are" : "is"} playing…</p></div>;
  }

  const solo = ctrl.kind === "solo" ? (ctrl as SoloGame) : null;
  const online = ctrl.kind === "online" ? (ctrl as OnlineGame) : null;

  return (
    <div class="qc qc-table">
      <header class="qc-head">
        <button class="btn ghost small" onClick={onLeave}>Leave</button>
        <Logo height={26} />
        <span class="qc-round" data-testid="round-info">Round {v.round + 1}/{v.rounds} · {v.phase === "discard" ? "Set aside" : v.phase === "predict" ? "Predictions" : `Trick ${Math.min(v.trickNo + 1, v.tricksPerRound)}/${v.tricksPerRound}`}</span>
        {ctrl.setLevel && ctrl.botLevel && (
          <label class="qc-botlevel">Bots <select value={ctrl.botLevel} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>
            {(["easy", "normal", "hard"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select></label>
        )}
        <button class="btn ghost small" onClick={() => setRules(true)}>Rules</button>
      </header>
      {online && <Presence ctrl={online} />}

      <section class="qc-players" aria-label="Players">
        {v.seats.map((s) => (
          <div key={s.seat} class={`qc-pl${toAct(s.seat) ? " turn" : ""}${s.seat === me ? " me" : ""}`} style={{ "--seat": SEAT_HUES[s.seat] } as Record<string, string>} data-testid={`seat-${s.seat}`}>
            <div class="qc-pl-top">
              <span class="qc-tok small" aria-hidden="true">{initials[s.seat]}</span>
              <span class="qc-pl-name">{nameOf(s.seat, false)}{s.seat === me ? " (you)" : ""}</span>
              {s.seat === v.startPlayer && <span class="qc-badge" title="Start player this round">start</span>}
              {ctrl.seats[s.seat]?.kind === "bot" && <span class="qc-badge">bot</span>}
            </div>
            <div class="qc-pl-stats">
              <span title="Tricks won / prediction"><b>{s.tricksWon}</b>{n === 2 ? <small> /≤4</small> : <small> / {s.prediction ?? "?"}</small>} tricks</span>
              <span title="Cards in hand">{s.handCount} cards</span>
              <span title="Total score"><b>{s.score}</b> pts</span>
            </div>
            <Markers markers={s.markers} />
            {v.phase === "discard" && <span class={`qc-ready${s.discarded ? " ok" : ""}`}>{s.discarded ? "ready" : "choosing…"}</span>}
          </div>
        ))}
      </section>

      <section class="qc-mid">
        <div class="qc-board-wrap">
          <div class="qc-board" role="grid" aria-label="Shared board" style={{ "--cols": 9 } as Record<string, number>}>
            <span class="qc-bh" />
            {Array.from({ length: 9 }, (_, k) => <span key={k} class={`qc-bh num${k + 1 > maxN ? " off" : ""}`}>{k + 1}</span>)}
            {C4.map((c) => (
              <Fragment key={c}>
                <span key={`h${c}`} class="qc-bh row" style={{ background: COL[c].hex, color: COL[c].ink }} title={COL[c].name}>{COL[c].shape}</span>
                {v.board[c].map((x, k) => {
                  const num = k + 1;
                  const can = legal.some((m) => m.card === num && m.colour === c) && (sel === null || sel === num);
                  const cls = x === BLOCKED ? "blocked" : x === NEUTRAL ? "neutral" : x === EMPTY ? "empty" : "taken";
                  const label = `${COL[c].name} ${num}: ${x === BLOCKED ? "not in play" : x === NEUTRAL ? "neutral token" : x === EMPTY ? "empty" : nameOf(x)}`;
                  return (
                    <button key={`${c}-${k}`} type="button" role="gridcell" class={`qc-cell ${cls}${can ? " can" : ""}${inTrick.has(`${c}-${num}`) ? " trick" : ""}`}
                      style={{ "--c": COL[c].hex, ...(x >= 0 ? { "--seat": SEAT_HUES[x] } : {}) } as Record<string, string>}
                      aria-label={label} title={label} data-testid={`cell-${c}-${num}`} disabled={x === BLOCKED} onClick={() => clickCell(c, num)}>
                      {x >= 0 ? <span class={`qc-tok${x === me ? " mine" : ""}`}>{initials[x] ?? "?"}</span> : x === NEUTRAL ? <span class="qc-neutral">◇</span> : null}
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
          {v.centreRevealed.length > 0 && <p class="hint">Centre cards revealed: {v.centreRevealed.join(", ")} (neutral tokens)</p>}
        </div>

        <div class="qc-trick" aria-live="polite" data-testid="trick">
          <h3>{v.trick && v.trick.plays.length > 0 ? "Current trick" : trickWinner !== null ? `${nameOf(trickWinner)} won the last trick` : "Trick"}</h3>
          <div class="qc-trick-cards">
            {(showTrick?.plays ?? []).map((p) => (
              <div key={p.seat} class={`qc-tp${trickWinner === p.seat ? " won" : ""}`}>
                <NumCard n={p.card} colour={p.colour} />
                <span>{nameOf(p.seat)}</span>
              </div>
            ))}
            {!showTrick && <p class="muted">{v.phase === "play" ? `${nameOf(v.turn)} ${v.turn === me ? "lead" : "leads"}.` : "No trick yet."}</p>}
          </div>
          <ul class="qc-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      </section>

      <section class="qc-me">
        {prompt}
        {why && <p class="qc-why" role="alert">{why}</p>}
        {ctrl.lastError && <p class="error" role="alert">{ctrl.lastError}</p>}
        {mine && (
          <div class="qc-hand" aria-label="Your hand">
            {hand.map((c, i) => {
              const dim = v.phase === "play" && myTurn && !legalCards.has(c);
              return (
                <button key={`${c}-${i}`} type="button" class={`qc-hcard${selIdx === i ? " sel" : ""}${dim ? " dim" : ""}`} data-testid={`hand-${c}`} onClick={() => clickCard(c, i)} aria-pressed={selIdx === i} aria-label={`Card ${c}${dim ? " (no colour available)" : ""}`}>
                  <NumCard n={c} />
                  {v.phase === "play" && <span class="qc-dots" aria-hidden="true">{C4.map((col) => <i key={col} style={{ background: mine.markers[col] && v.board[col][c - 1] === EMPTY ? COL[col].hex : "transparent", borderColor: COL[col].hex }} />)}</span>}
                </button>
              );
            })}
            {mine.setAside != null && <span class="qc-aside" title="Set aside this round"><NumCard n={mine.setAside} small /> set aside</span>}
          </div>
        )}
        {me === null && <Spectating ctrl={ctrl} totals={totals} />}
      </section>

      {(v.phase === "roundEnd" || v.phase === "gameOver") && v.lastRound && (
        <Results v={v} ctrl={ctrl} nameOf={nameOf} solo={solo} live={live} />
      )}

      {rules && (
        <div class="qc-modal" role="dialog" aria-modal="true" aria-label="Rules" onClick={(e) => { if (e.target === e.currentTarget) setRules(false); }}>
          <div class="qc-modal-box"><HowTo onClose={() => setRules(false)} /></div>
        </div>
      )}
    </div>
  );
}

function Results({ v, ctrl, nameOf, solo, live }: { v: PlayerView; ctrl: GameController; nameOf: (s: number, you?: boolean) => string; solo: SoloGame | null; live: boolean }) {
  const r = v.lastRound!;
  const over = v.phase === "gameOver";
  const [, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 500); return () => clearInterval(t); }, []);
  const left = solo?.nextRoundAt ? Math.max(0, Math.ceil((solo.nextRoundAt - Date.now()) / 1000)) : null;
  const two = v.numPlayers === 2;
  const [min, setMin] = useState(false);
  if (min) return <div class="qc-presence"><div class="qc-pbanner">{over ? "Game over." : `Round ${r.round + 1} finished.`} <button class="btn small primary" onClick={() => setMin(false)}>Show results</button></div></div>;
  return (
    <div class="qc-modal" role="dialog" aria-modal="true" aria-label={over ? "Game over" : "Round results"} data-testid="results">
      <div class="qc-modal-box">
        <h2>{over ? (v.winners && v.winners.length > 1 ? `Shared win: ${v.winners.map((w) => nameOf(w)).join(" & ")}` : `${nameOf(v.winners![0])} ${v.winners![0] === v.viewer ? "win" : "wins"} the game!`) : `Round ${r.round + 1} results`}</h2>
        {v.paradox && (
          <p class="qc-paradox-msg"><b>Paradox!</b> {nameOf(v.paradox.seat)} could not play anything. {v.paradox.seat === v.viewer ? "Your" : "Their"} hand: {v.paradox.hand.map((c, i) => <NumCard key={i} n={c} small />)}</p>
        )}
        <table class="qc-res">
          <thead><tr><th>Player</th>{!two && <th>Predicted</th>}<th>Tricks</th><th>Group</th><th>Bonus</th><th>Round</th><th>Total</th></tr></thead>
          <tbody>
            {v.seats.map((s) => (
              <tr key={s.seat} class={s.seat === v.viewer ? "me" : ""}>
                <td>{nameOf(s.seat)}{r.paradox === s.seat ? " ⚠" : ""}</td>
                {!two && <td>{r.predictions[s.seat] ?? "–"}</td>}
                <td>{r.tricks[s.seat]}</td>
                <td>{r.groups[s.seat]}</td>
                <td>{r.paradox === s.seat ? "paradox" : r.bonus[s.seat] ? `+${r.bonus[s.seat]}` : two ? "over 4" : "missed"}</td>
                <td><b>{r.scores[s.seat] > 0 ? `+${r.scores[s.seat]}` : r.scores[s.seat]}</b></td>
                <td><b>{r.totals[s.seat]}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="hint">{two ? "Bonus = largest connected group of your tokens, if you won 4 tricks or fewer." : "Bonus = largest connected group of your tokens, if you won exactly your prediction."} A paradox costs 1 point per trick won.</p>
        <div class="btn-row">
          <button class="btn ghost" onClick={() => setMin(true)}>View board</button>
          {over
            ? v.viewer !== null && <button class="btn primary" data-testid="rematch" onClick={() => ctrl.rematch()}>Play again</button>
            : v.viewer !== null && <button class="btn primary" data-testid="next-round" disabled={!live} onClick={() => ctrl.nextRound()}>Next round{left !== null ? ` (${left})` : ""}</button>}
        </div>
      </div>
    </div>
  );
}
