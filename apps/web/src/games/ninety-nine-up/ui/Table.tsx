import { LIMIT, NINETY_NINE, animationMs, canPlay, cardLabel, type BotLevel, type GameEvent, type PlayerView, type SeatInfo } from "@cgo/ninety-nine-up-engine";
import { useEffect, useRef, useState } from "preact/hooks";
import { useRerender } from "../../../shared/hooks";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { NEXT_ROUND_MS, type SoloGame } from "../game/solo";
import { Card, CardBack, Logo } from "./Card";
import { LEVELS } from "./Home";
import { HowTo } from "./HowTo";
import { Presence } from "./Presence";

const nameOf = (seats: SeatInfo[], i: number) => seats[i]?.name ?? `Seat ${i + 1}`;

function describe(e: GameEvent, seats: SeatInfo[], me: number | null): string | null {
  const who = (i: number) => (i === me ? "You" : nameOf(seats, i));
  switch (e.type) {
    case "start": return `Round ${e.round}: ${who(e.first)} ${e.first === me ? "lead" : "leads"}.`;
    case "play": return `${who(e.seat)} played ${cardLabel(e.card)}: total ${e.after}.${e.pending === 2 ? ` ${who(e.next)} must play two!` : ""}`;
    case "swap": return `${who(e.seat)} swapped four 99 cards.`;
    case "reshuffle": return "The discard pile was shuffled into a new draw pile.";
    case "bust": {
      const out = e.seat === me ? " and are out" : " and is out";
      const tk = ` (${e.tokens} token${e.tokens === 1 ? "" : "s"} left)`;
      return `${who(e.seat)} ${e.seat === me ? "bust" : "busts"} at ${e.total}${e.eliminated ? out : tk}!`;
    }
    default: return null;
  }
}

/** The table: opponents on top, the gauge with the running total in the middle, my hand at the bottom. */
export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const [bump] = useRerender();
  useEffect(() => ctrl.subscribe(bump), [ctrl, bump]);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [flash, setFlash] = useState(0);
  const [how, setHow] = useState(false);
  const busy = useRef(false);
  const [, tick] = useState(0);

  // Present queued updates one at a time, pausing for their animations.
  useEffect(() => {
    if (busy.current || ctrl.queue.length === 0) return;
    const u = ctrl.queue.shift()!;
    busy.current = true;
    setShown(u.view);
    const lines = u.events.map((e) => describe(e, ctrl.seats, u.view.viewer)).filter((x): x is string => !!x);
    if (lines.length) setLog((l) => [...lines.reverse(), ...l].slice(0, 6));
    if (u.events.some((e) => e.type === "play" || e.type === "bust")) setFlash((f) => f + 1);
    const ms = ctrl.queue.length > 3 ? 60 : Math.min(1600, animationMs(u.events.filter((e) => e.type !== "draw")) * 0.8);
    const t = setTimeout(() => { busy.current = false; tick((x) => x + 1); }, ms);
    return () => { clearTimeout(t); busy.current = false; };
  });

  // Countdown refresh for the solo next-round timer.
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);

  const v = shown;
  const online = ctrl.kind === "online" ? (ctrl as OnlineGame) : null;
  const me = v?.viewer ?? null;
  const myTurn = !!v && v.phase === "play" && me !== null && v.turn === me && ctrl.queue.length === 0;
  const hand = v?.hand ?? [];
  const canSwap = myTurn && v!.mode === "sudden" && hand.length === 4 && hand.every((c) => c === NINETY_NINE);
  const play = (c: number) => { if (myTurn && canPlay(v!.total, c)) ctrl.send({ type: "play", card: c }); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < hand.length) play(hand[i]);
      if ((e.key === "s" || e.key === "S") && canSwap) ctrl.send({ type: "swap" });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  if (!v) {
    return <div class="nn nn-page"><main class="screen center"><Logo height={40} /><p class="muted">Dealing…</p><button class="btn ghost" onClick={onLeave}>Leave</button></main></div>;
  }

  const seats = ctrl.seats;
  const n = v.numPlayers;
  const order = Array.from({ length: n }, (_, k) => ((me ?? -1) + 1 + k + n) % n).filter((i) => i !== me);
  const heat = Math.max(0, Math.min(1, v.total / LIMIT));
  const solo = ctrl.kind === "solo" ? (ctrl as SoloGame) : null;
  const left = solo?.nextRoundAt ? Math.max(0, Math.ceil((solo.nextRoundAt - Date.now()) / 1000)) : null;
  const lb = v.lastBust;
  const levelCtl = ctrl.setLevel && ctrl.botLevel;

  return (
    <div class="nn nn-page nn-table-page">
      <main class="nn-table">
        <header class="nn-bar">
          <button class="btn ghost small" onClick={onLeave}>Leave</button>
          <span class="nn-mode">{v.mode === "sudden" ? "Sudden death" : `Tokens · round ${v.round}`}</span>
          <span class="nn-bar-r">
            {levelCtl && <select class="nn-lvl" aria-label="Bot difficulty" value={ctrl.botLevel} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{LEVELS.map((l) => <option key={l.v} value={l.v}>{l.t}</option>)}</select>}
            <button class="btn ghost small" onClick={() => setHow(true)} aria-label="Rules">?</button>
          </span>
        </header>
        {online && <Presence ctrl={online} />}

        <section class="nn-opps" aria-label="Other players">
          {order.map((i) => {
            const s = v.seats[i];
            const info = seats[i];
            return (
              <div key={i} class={`nn-opp${v.turn === i && v.phase === "play" ? " turn" : ""}${s.alive ? "" : " out"}${lb?.seat === i && v.phase !== "play" ? " bust" : ""}`} data-seat={i}>
                <div class="nn-opp-name">{info?.name ?? `Seat ${i + 1}`}{info?.kind === "human" && info.status && info.status !== "active" && <small> ({info.status})</small>}</div>
                <div class="nn-opp-hand">{s.alive ? Array.from({ length: s.handCount }, (_, k) => <CardBack key={k} />) : <span class="nn-out">out</span>}</div>
                {v.mode === "tokens" && s.alive && <div class="nn-tokens" aria-label={`${s.tokens} tokens`}>{Array.from({ length: s.tokens }, (_, k) => <span key={k} class="nn-token" />)}{s.tokens === 0 && <small>no tokens</small>}</div>}
                {v.turn === i && v.phase === "play" && v.pending === 2 && <div class="nn-two-tag">plays two</div>}
              </div>
            );
          })}
        </section>

        <section class="nn-center">
          <div class={`nn-gauge${flash ? " pulse" : ""}`} key={flash} style={{ "--heat": heat } as Record<string, number>} aria-live="polite">
            <svg viewBox="0 0 120 120" class="nn-dial" aria-hidden="true">
              <circle cx="60" cy="60" r="54" class="nn-dial-face" />
              {[...Array(11)].map((_, i) => { const a = (-225 + i * 27) * Math.PI / 180; return <line key={i} x1={60 + Math.cos(a) * 42} y1={60 + Math.sin(a) * 42} x2={60 + Math.cos(a) * 50} y2={60 + Math.sin(a) * 50} class={i >= 9 ? "hot" : ""} />; })}
              <line class="nn-needle" x1="60" y1="60" x2={60 + Math.cos((-225 + Math.max(0, Math.min(99, v.total)) / 99 * 270) * Math.PI / 180) * 40} y2={60 + Math.sin((-225 + Math.max(0, Math.min(99, v.total)) / 99 * 270) * Math.PI / 180) * 40} />
            </svg>
            <div class="nn-total" data-testid="total">{v.total}</div>
            <div class="nn-limit">of {LIMIT}</div>
          </div>
          <div class="nn-piles">
            <div class="nn-pile">{v.discardTop !== null ? <Card c={v.discardTop} size="md" key={v.version} /> : <span class="nn-card nn-md nn-empty" />}<small>{v.discardCount} played</small></div>
            <div class="nn-pile"><CardBack size="md" /><small>{v.deckCount} to draw</small></div>
            <div class={`nn-dir ${v.dir === 1 ? "cw" : "ccw"}`} title={v.dir === 1 ? "Clockwise" : "Counter-clockwise"}><svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" style={v.dir === 1 ? undefined : { transform: "scaleX(-1)" }}><path d="M30 12a13 13 0 1 0 3 12" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" /><path d="M24 9l7 3-2 7" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" /></svg><small>{v.dir === 1 ? "clockwise" : "reversed"}</small></div>
          </div>
        </section>

        <ul class="nn-log" aria-label="Game log">{log.map((l, i) => <li key={log.length - i + l} class={i === 0 ? "new" : ""}>{l}</li>)}</ul>

        {me !== null ? (
          <section class={`nn-me${myTurn ? " turn" : ""}${v.seats[me].alive ? "" : " out"}`} aria-label="Your hand">
            <div class="nn-me-head">
              <b>{nameOf(seats, me)}</b>
              {v.mode === "tokens" && <span class="nn-tokens">{Array.from({ length: v.seats[me].tokens }, (_, k) => <span key={k} class="nn-token" />)}{v.seats[me].tokens === 0 && <small>no tokens left</small>}</span>}
              <span class="nn-prompt" data-testid="prompt">
                {!v.seats[me].alive ? "You are out. Watch the rest." : myTurn ? (canSwap ? "Swap your four 99 cards" : v.pending === 2 ? "Play two cards!" : "Your turn: play a card") : v.phase === "play" ? `Waiting for ${nameOf(seats, v.turn)}…` : ""}
              </span>
            </div>
            <div class="nn-hand">
              {hand.map((c, i) => <Card key={`${i}-${c}`} c={c} size="lg" playable={myTurn ? canPlay(v.total, c) : undefined} onClick={() => play(c)} label={`${cardLabel(c)}${myTurn && !canPlay(v.total, c) ? " (cannot play)" : ""}`} />)}
            </div>
            {canSwap && <button class="btn primary" onClick={() => ctrl.send({ type: "swap" })}>Swap four 99s</button>}
            {ctrl.lastError && <p class="error" role="alert">{ctrl.lastError}</p>}
          </section>
        ) : (
          <section class="nn-me"><p class="muted">You are spectating.{online && seats.some((s) => s.kind === "bot") && " Take a bot's seat to join in:"}</p>
            {online && <div class="btn-row">{seats.filter((s) => s.kind === "bot").map((s) => <button key={s.seat} class="btn small" onClick={() => online.sit(s.seat)}>{s.name}</button>)}</div>}
          </section>
        )}

        {v.phase === "roundEnd" && lb && ctrl.queue.length === 0 && (
          <div class="nn-overlay" role="dialog" aria-label="Round over">
            <div class="nn-modal">
              <h2>{lb.seat === me ? "You bust!" : `${nameOf(seats, lb.seat)} busts!`}</h2>
              <p>Stuck at {lb.total}. {lb.eliminated ? "Out of the game." : `${lb.tokens} token${lb.tokens === 1 ? "" : "s"} left.`}</p>
              <ul class="nn-standings">{v.seats.map((s) => <li key={s.seat} class={s.alive ? "" : "out"}>{nameOf(seats, s.seat)}: {s.alive ? `${s.tokens} token${s.tokens === 1 ? "" : "s"}` : "out"}</li>)}</ul>
              <button class="btn primary" data-testid="next-round" onClick={() => ctrl.nextRound()}>Next round{left !== null ? ` (${left})` : ""}</button>
              {online && <p class="hint">The next round starts on its own shortly.</p>}
              {solo && <p class="hint">Starts in {Math.ceil(NEXT_ROUND_MS / 1000)} s anyway.</p>}
            </div>
          </div>
        )}
        {v.phase === "gameOver" && ctrl.queue.length === 0 && (
          <div class="nn-overlay" role="dialog" aria-label="Game over">
            <div class="nn-modal">
              <h2 data-testid="winner">{v.winner === me ? "You win!" : `${nameOf(seats, v.winner ?? 0)} wins!`}</h2>
              {lb && <p>{lb.seat === me ? "You" : nameOf(seats, lb.seat)} busted at {lb.total}.</p>}
              <div class="btn-row">
                <button class="btn primary" onClick={() => ctrl.rematch()}>Play again</button>
                <button class="btn" onClick={onLeave}>Leave</button>
              </div>
            </div>
          </div>
        )}
        {how && <div class="nn-overlay" onClick={() => setHow(false)}><div class="nn-modal nn-modal-wide" onClick={(e) => e.stopPropagation()}><HowTo onClose={() => setHow(false)} /></div></div>}
      </main>
    </div>
  );
}
