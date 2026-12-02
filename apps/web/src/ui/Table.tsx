import { useRerender } from "./hooks";
import { beats, classifyShow, topValue, type Action, type GameEvent, type HeldCard, type PlayerView, type SeatView } from "@pnp/engine";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { prefersReducedMotion, runEvents, snapshot } from "../anim";
import type { GameController } from "../game/controller";
import { lsGet, lsSet } from "../storage";
import { CardBack, CardFace, Wordmark, cardLabel } from "./Card";
import { Chat } from "./Chat";
import { Icon } from "./Icons";
import { GameOver, RoundResults } from "./Results";

type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;
interface LogLine { id: number; text: string }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

function useWidth(ref: { current: HTMLElement | null }): number {
  const [w, setW] = useState(360);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => setW(el.clientWidth);
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

const insertHeld = (hand: HeldCard[], at: number, h: HeldCard) => [...hand.slice(0, at), h, ...hand.slice(at)];
const kindName = (k: "set" | "run", n: number) => (n === 1 ? "single card" : k === "set" ? `${n}-card set` : `${n}-card run`);
const slotsText = (s: number, e: number) => (s === e ? `slot ${s + 1}` : `slots ${s + 1}–${e + 1}`);

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const rootRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const shownRef = useRef<PlayerView | null>(null);
  const busy = useRef(false);
  const [animating, setAnimating] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const logId = useRef(0);
  const [lastEnd, setLastEnd] = useState<RoundEnd | null>(null);
  const [showKnown, setShowKnown] = useState(() => lsGet("pnp.known") !== "0");
  const [logOpen, setLogOpen] = useState(false);

  // interaction state
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [scoutMode, setScoutMode] = useState<{ fromEnd: "left" | "right"; flip: boolean } | null>(null);
  const [ss, setSs] = useState(false);
  const [pending, setPending] = useState<{ fromEnd: "left" | "right"; flip: boolean; insertAt: number } | null>(null);
  const [hoverGap, setHoverGap] = useState<number | null>(null);
  const [sent, setSent] = useState(false);

  const names = ctrl.seats;
  const nameOf = useCallback((seat: number, you = true) => {
    if (you && seat === shownRef.current?.viewer) return "You";
    return names[seat]?.name ?? `Seat ${seat + 1}`;
  }, [names]);

  const addLog = useCallback((text: string) => {
    setLog((l) => [...l.slice(-39), { id: ++logId.current, text }]);
  }, []);

  const describe = useCallback((e: GameEvent, oldV: PlayerView | null): string | null => {
    const who = (s: number) => (s === shownRef.current?.viewer ? "You" : names[s]?.name ?? `Seat ${s + 1}`);
    const verb = (s: number, a: string, b: string) => (s === shownRef.current?.viewer ? a : b);
    switch (e.type) {
      case "show":
        return `${who(e.seat)} ${verb(e.seat, "showed", "showed")} a ${kindName(e.kind, e.cards.length)} from ${slotsText(e.start, e.end)}` +
          (e.captured ? ` and captured ${e.captured}` : "");
      case "scout": {
        const idx = e.fromEnd === "left" ? 0 : (oldV?.active?.cards.length ?? 1) - 1;
        const oc = oldV?.active?.cards[idx];
        const val = oc ? topValue(oc) : topValue({ card: e.card, flipped: e.flipped });
        return `${who(e.seat)} scouted the ${e.fromEnd} ${val}${oc && oc.flipped !== e.flipped ? " (flipped)" : ""} into slot ${e.insertAt + 1}` +
          (e.usedScoutShow ? " (Scout & Show)" : "");
      }
      case "handFlipped":
        return e.flipped ? `${who(e.seat)} flipped ${verb(e.seat, "your", "their")} hand` : null;
      case "roundStart": return `Round ${e.round + 1} begins`;
      case "roundEnd": return `Round ${e.round + 1} over: ${who(e.ender)} ${e.reason === "emptyHand" ? verb(e.ender, "emptied your", "emptied their") + " hand" : verb(e.ender, "held", "held") + " the unbeaten show"}`;
      case "gameOver": return "Game over";
    }
  }, [names]);

  const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  // Pump the controller's update queue, animating each update in turn.
  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (ctrl.queue.length) {
        if (shownRef.current === null && ctrl.queue.length > 1) {
          ctrl.queue.splice(0, ctrl.queue.length - 1); // joining mid-game: jump to latest
        }
        const u = ctrl.queue.shift()!;
        const old = shownRef.current;
        const root = rootRef.current;
        const animate = !!old && !!root && !prefersReducedMotion() && u.events.length > 0 && ctrl.queue.length < 4 && document.visibilityState === "visible";
        const snap = animate ? snapshot(root!) : null;
        for (const e of u.events) {
          const t = describe(e, old);
          if (t) addLog(t);
          if (e.type === "roundEnd") setLastEnd(e);
        }
        shownRef.current = u.view;
        setShown(u.view);
        setSent(false);
        if (animate && snap) {
          setAnimating(true);
          await nextFrame();
          try { await runEvents({ root: root!, oldView: old!, newView: u.view, snap, events: u.events }); }
          catch (err) { console.error("animation failed", err); }
          setAnimating(false);
        }
      }
    } finally { busy.current = false; }
  }, [ctrl, describe, addLog]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => () => { document.querySelectorAll(".flyer").forEach((e) => e.remove()); }, []);

  // reset local interaction state whenever the view changes
  const version = shown?.version;
  useEffect(() => { setSel(null); setScoutMode(null); setPending(null); setHoverGap(null); }, [version]);

  const toggleKnown = () => { const v = !showKnown; setShowKnown(v); lsSet("pnp.known", v ? "1" : "0"); };

  if (!shown) {
    return <div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div>;
  }

  const v = shown;
  const me = v.viewer;
  const meView: SeatView | null = me !== null ? v.seats[me] : null;
  const myTurn = me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const baseHand = meView?.hand ?? [];
  const activeCards = v.active?.cards ?? [];

  // local (previewed) hand/active after a pending Scout & Show scout
  const takenCard = pending && v.active ? v.active.cards[pending.fromEnd === "left" ? 0 : activeCards.length - 1] : null;
  const localHand = pending && takenCard ? insertHeld(baseHand, pending.insertAt, { card: takenCard.card, flipped: takenCard.flipped !== pending.flip }) : baseHand;
  const localActive = pending ? (pending.fromEnd === "left" ? activeCards.slice(1) : activeCards.slice(0, -1)) : activeCards;

  const canScout = myTurn && !!v.active && v.active.owner !== me && activeCards.length > 0 && !pending;
  const ssAvailable = !!meView?.scoutShowAvailable;
  const ssOn = ss && ssAvailable;

  // combo analysis
  const combo = (() => {
    if (!sel) return null;
    const cards = localHand.slice(sel.a, sel.b + 1);
    const kind = classifyShow(cards);
    if (!kind) return { ok: false, text: "Not a valid combo" };
    const name = kind === "set" ? (cards.length === 1 ? "Single card" : `Set of ${cards.length}`) : `Run of ${cards.length}`;
    const wins = beats(cards, localActive.length ? localActive : null);
    return wins ? { ok: true, text: localActive.length ? `${name} — beats current` : name }
      : { ok: false, text: `${name} — doesn't beat current` };
  })();

  const doShow = () => {
    if (!sel || !combo?.ok) return;
    let action: Action;
    if (pending) action = { type: "scoutShow", fromEnd: pending.fromEnd, flip: pending.flip, insertAt: pending.insertAt, start: sel.a, end: sel.b };
    else action = { type: "show", start: sel.a, end: sel.b };
    if (ctrl.send(action)) setSent(true);
  };
  const doScoutAt = (insertAt: number) => {
    if (!scoutMode) return;
    if (ssOn) {
      setPending({ ...scoutMode, insertAt });
      setScoutMode(null); setHoverGap(null); setSel(null);
    } else if (ctrl.send({ type: "scout", fromEnd: scoutMode.fromEnd, flip: scoutMode.flip, insertAt })) {
      setSent(true); setScoutMode(null);
    }
  };
  const cancelAll = () => { setScoutMode(null); setPending(null); setSel(null); setHoverGap(null); };

  // seating around the table
  const order: number[] = [];
  const start = me ?? 0;
  for (let k = me === null ? 0 : 1; k < v.numPlayers; k++) order.push((start + k) % v.numPlayers);
  const nOpp = order.length;
  const left = nOpp >= 4 ? order[0] : null;
  const right = nOpp >= 4 ? order[nOpp - 1] : null;
  const top = nOpp >= 4 ? order.slice(1, -1) : order;
  const oppProps = (seat: number) => ({ v, seat, info: names[seat], showKnown, nameOf });

  const turnName = v.phase === "play" ? nameOf(v.turn) : "";
  const banner = v.phase === "flip"
    ? (meView && !meView.flipDecided ? "Flip decision" : "Waiting for others to decide")
    : v.phase === "play" ? (me === v.turn ? "Your turn" : `${turnName}'s turn`) : v.phase === "roundEnd" ? "Round over" : "Game over";

  return (
    <div class={`table-screen ${myTurn ? "my-turn" : ""}`} ref={rootRef}>
      <header class="t-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Wordmark height={26} />
        <div class="round-info" aria-live="polite">Round {Math.min(v.round + 1, v.totalRounds)}/{v.totalRounds}</div>
        <label class="toggle small-toggle" title="Show the values of cards you know on opponents' card backs">
          <input type="checkbox" checked={showKnown} onChange={toggleKnown} /> <span>Memory aid</span>
        </label>
      </header>

      <div class="felt">
        <div class="opps top">{top.map((s) => <Opponent key={s} {...oppProps(s)} />)}</div>
        {left !== null && <div class="opps l"><Opponent {...oppProps(left)} /></div>}
        {right !== null && <div class="opps r"><Opponent {...oppProps(right)} /></div>}

        <div class="centre">
          <div class={`banner ${myTurn ? "me" : ""}`} role="status">{banner}</div>
          {v.phase === "flip" ? (
            <FlipPanel v={v} onDecide={(flip) => { if (ctrl.send({ type: "flipHand", flip })) setSent(true); }} sent={sent} />
          ) : (
            <ActiveShow
              v={v} nameOf={nameOf} local={localActive}
              clickable={canScout && !scoutMode} scoutEnd={scoutMode?.fromEnd ?? null}
              onPick={(end) => { setScoutMode({ fromEnd: end, flip: false }); setSel(null); }}
            />
          )}
          <LogBox log={log} open={logOpen} onToggle={() => setLogOpen(!logOpen)} />
        </div>

        <div class="mine">
          {me !== null && meView && (
            <div class={`me-panel ${v.phase === "play" && v.turn === me ? "turn" : ""}`}>
              <span class="name">{nameOf(me, false)} <small>(you)</small></span>
              <Chips sv={meView} />
            </div>
          )}
          {me !== null && v.phase === "play" && (
            <ActionBar
              myTurn={myTurn} canScout={canScout} scoutMode={scoutMode} pending={pending} ss={ssOn} ssAvailable={ssAvailable}
              combo={combo} sel={sel} onShow={doShow}
              onSs={(x) => { setSs(x); }}
              onFlip={(f) => scoutMode && setScoutMode({ ...scoutMode, flip: f })}
              onCancel={cancelAll}
              hasActive={!!v.active && activeCards.length > 0} isOwnShow={v.active?.owner === me}
              waiting={animating || sent}
            />
          )}
          {me !== null && (
            <Hand
              hand={localHand} v={v} enabled={myTurn && !scoutMode} sel={sel} onSel={setSel}
              gaps={myTurn && !!scoutMode} hoverGap={hoverGap} onHover={setHoverGap} onGap={doScoutAt}
              preview={scoutMode && v.active ? (() => {
                const c = v.active!.cards[scoutMode.fromEnd === "left" ? 0 : activeCards.length - 1];
                return { card: c.card, flipped: c.flipped !== scoutMode.flip } as HeldCard;
              })() : null}
              highlight={pending ? pending.insertAt : null}
            />
          )}
          {me === null && <p class="muted center-text">You are spectating.</p>}
        </div>
      </div>

      {ctrl.lastError && <div class="toast" role="alert">{ctrl.lastError}</div>}
      {!ctrl.connected && ctrl.kind === "online" && <div class="toast warn" role="status">Reconnecting…</div>}
      {ctrl.kind === "online" && ctrl.chat && <Chat ctrl={ctrl} />}

      {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} ev={lastEnd} nameOf={nameOf} />}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

// ------------------------------------------------------------------ pieces

function Chips({ sv }: { sv: SeatView }) {
  return (
    <div class="chips">
      <span class="chip" data-captured={sv.seat} title="Captured cards" aria-label={`Captured ${sv.captured}`}><Icon k="cap" />{sv.captured}</span>
      <span class="chip" data-token={sv.seat} title="Scout tokens" aria-label={`Tokens ${sv.scoutTokens}`}><Icon k="tok" />{sv.scoutTokens}</span>
      <span class={`chip ss ${sv.scoutShowAvailable ? "on" : "off"}`} title={sv.scoutShowAvailable ? "Scout & Show available" : "Scout & Show used"} aria-label={sv.scoutShowAvailable ? "Scout and Show available" : "Scout and Show used"}><Icon k="ss" /></span>
      <span class="chip total" title="Total score (previous rounds)" aria-label={`Total ${sv.total}`}><Icon k="sum" />{sv.total}</span>
    </div>
  );
}

function Opponent({ v, seat, info, showKnown, nameOf }: { v: PlayerView; seat: number; info?: { kind: string; connected: boolean }; showKnown: boolean; nameOf: (s: number, y?: boolean) => string }) {
  const sv = v.seats[seat];
  const turn = v.phase === "play" && v.turn === seat;
  const isBot = info?.kind === "bot";
  return (
    <div class={`opp ${turn ? "turn" : ""} ${v.active?.owner === seat ? "owner" : ""}`}>
      <div class="opp-head">
        <span class={`dot ${info?.connected === false ? "off" : "on"}`} title={info?.connected === false ? "Disconnected" : "Connected"} />
        <span class="name">{nameOf(seat, false)}</span>
        {isBot && <span class="badge">bot</span>}
        {v.phase === "flip" && <span class={`badge ${sv.flipDecided ? "ok" : "wait"}`}>{sv.flipDecided ? "decided" : "deciding"}</span>}
        <span class="cnt" title="Cards in hand">{sv.handSize}</span>
      </div>
      <Chips sv={sv} />
      <div class="fan" data-fan={seat} aria-label={`${nameOf(seat, false)} has ${sv.handSize} cards`}>
        {Array.from({ length: sv.handSize }, (_, i) => (
          <CardBack key={i} data-slot={`${seat}:${i}`} known={showKnown ? sv.opponentSlots?.[i]?.known : null} />
        ))}
      </div>
    </div>
  );
}

function ActiveShow({ v, nameOf, local, clickable, scoutEnd, onPick }: {
  v: PlayerView; nameOf: (s: number, y?: boolean) => string; local: HeldCard[]; clickable: boolean;
  scoutEnd: "left" | "right" | null; onPick: (e: "left" | "right") => void;
}) {
  const a = v.active;
  if (!a) return <div class="show empty"><p class="muted">No cards on the table. Show anything to start.</p></div>;
  const cards = local;
  const n = cards.length;
  return (
    <div class="show">
      <div class="show-label">
        <b>{nameOf(a.owner)}{a.owner === v.viewer ? "r" : "'s"}</b> {n ? kindName(a.kind, n) : "show (empty)"}
      </div>
      <div class="show-cards" data-active-owner={a.owner}>
        {cards.map((h, i) => {
          const end = i === 0 ? "left" : i === n - 1 ? "right" : null;
          const can = clickable && end !== null;
          const label = `${cardLabel(h)}${can ? `, ${end} end of the show: scout it` : ""}`;
          return (
            <CardFace
              key={h.card.id} h={h} tag={can ? "button" : "div"} data-show={i}
              class={`${can ? "clickable" : ""} ${scoutEnd && end === scoutEnd ? "sel" : ""}`}
              aria-label={label}
              {...(can ? { onClick: () => onPick(end!), type: "button" } : {})}
            />
          );
        })}
        {n === 0 && <div class="muted">All cards were taken</div>}
      </div>
      {clickable && <div class="hint">Tap the left or right end card to scout it</div>}
    </div>
  );
}

function FlipPanel({ v, onDecide, sent }: { v: PlayerView; onDecide: (f: boolean) => void; sent: boolean }) {
  const mine = v.viewer !== null ? v.seats[v.viewer] : null;
  const flippedHand = useMemo(() => (mine?.hand ?? []).slice().reverse().map((h) => ({ card: h.card, flipped: !h.flipped })), [mine?.hand]);
  if (!mine) return <div class="flip-panel"><p class="muted">Players are deciding whether to flip their hands…</p></div>;
  return (
    <div class="flip-panel">
      {mine.flipDecided || sent ? (
        <p class="muted">You decided. Waiting for the others…</p>
      ) : (
        <>
          <p><b>Keep your hand, or flip it?</b> Flipping reverses the order and turns every card.</p>
          <div class="preview-label">If you flip:</div>
          <div class="mini-row preview" style="--cw:30px">
            {flippedHand.map((h) => <CardFace key={h.card.id} h={h} />)}
          </div>
          <div class="btn-row">
            <button class="btn" onClick={() => onDecide(false)}>Keep</button>
            <button class="btn primary" onClick={() => onDecide(true)}>Flip hand</button>
          </div>
        </>
      )}
    </div>
  );
}

function LogBox({ log, open, onToggle }: { log: LogLine[]; open: boolean; onToggle: () => void }) {
  const lines = open ? log.slice(-12) : log.slice(-2);
  return (
    <div class={`log ${open ? "open" : ""}`}>
      <ul aria-live="polite" aria-label="Action log">{lines.map((l) => <li key={l.id}>{l.text}</li>)}</ul>
      <button class="link" onClick={onToggle} aria-expanded={open}>{open ? "Hide history" : "History"}</button>
    </div>
  );
}

function ActionBar(p: {
  myTurn: boolean; canScout: boolean; scoutMode: { fromEnd: string; flip: boolean } | null;
  pending: unknown; ss: boolean; ssAvailable: boolean; combo: { ok: boolean; text: string } | null; sel: unknown;
  onShow: () => void; onSs: (x: boolean) => void; onFlip: (f: boolean) => void; onCancel: () => void;
  hasActive: boolean; isOwnShow: boolean; waiting: boolean;
}) {
  const { myTurn } = p;
  let msg: string;
  if (!myTurn) msg = p.waiting ? "…" : "Waiting for your turn";
  else if (p.scoutMode) msg = `Scouting the ${p.scoutMode.fromEnd} card. Click a gap in your hand to insert it${p.ss ? ", then pick a show" : ""}.`;
  else if (p.pending) msg = "Card added (preview). Now select cards to show.";
  else if (p.combo) msg = p.combo.text;
  else msg = p.hasActive ? "Select neighbouring cards to show, or scout an end of the table cards." : "Select neighbouring cards to show.";
  return (
    <div class={`action-bar ${myTurn ? "" : "dim"}`}>
      <div class={`combo ${p.combo ? (p.combo.ok ? "ok" : "bad") : ""}`} aria-live="polite">{msg}</div>
      <div class="btn-row">
        {p.scoutMode && (
          <label class="toggle"><input type="checkbox" checked={p.scoutMode.flip} onChange={(e) => p.onFlip((e.target as HTMLInputElement).checked)} /> <span>Flip card</span></label>
        )}
        {myTurn && p.ssAvailable && p.hasActive && !p.isOwnShow && !p.pending && (
          <label class="toggle"><input type="checkbox" checked={p.ss} onChange={(e) => p.onSs((e.target as HTMLInputElement).checked)} /> <span>Scout &amp; Show</span></label>
        )}
        {(p.scoutMode || p.pending) && <button class="btn small" onClick={p.onCancel}>{p.pending ? "Undo scout" : "Cancel"}</button>}
        {!p.scoutMode && <button class="btn primary" disabled={!myTurn || !p.combo?.ok} onClick={p.onShow}>Show</button>}
      </div>
    </div>
  );
}

function Hand({ hand, v, enabled, sel, onSel, gaps, hoverGap, onHover, onGap, preview, highlight }: {
  hand: HeldCard[]; v: PlayerView; enabled: boolean; sel: { a: number; b: number } | null; onSel: (s: { a: number; b: number } | null) => void;
  gaps: boolean; hoverGap: number | null; onHover: (g: number | null) => void; onGap: (g: number) => void;
  preview: HeldCard | null; highlight: number | null;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const W = useWidth(wrap);
  const n = hand.length;
  const cw = W < 520 ? 56 : W < 900 ? 68 : 78;
  const step = n > 1 ? Math.min(cw + 8, (W - 8 - cw) / (n - 1)) : cw;
  const total = n > 0 ? (n - 1) * step + cw : cw;
  const selRef = useRef(sel);
  selRef.current = sel;
  const drag = useRef<{ from: number; moved: boolean; prev: { a: number; b: number } | null } | null>(null);

  const clickLogic = (i: number, prev: { a: number; b: number } | null) => {
    if (!prev) onSel({ a: i, b: i });
    else if (prev.a === prev.b) onSel(prev.a === i ? null : { a: Math.min(prev.a, i), b: Math.max(prev.a, i) });
    else onSel({ a: i, b: i });
  };

  const onDown = (e: PointerEvent, i: number) => {
    if (!enabled) return;
    if (e.button !== 0) return;
    drag.current = { from: i, moved: false, prev: selRef.current };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-hand-i]");
      if (!el) return;
      const j = Number(el.dataset.handI);
      if (j !== d.from || d.moved) { d.moved = true; onSel({ a: Math.min(d.from, j), b: Math.max(d.from, j) }); }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const d = drag.current;
      drag.current = null;
      if (d && !d.moved) clickLogic(d.from, d.prev);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const onKey = (e: KeyboardEvent, i: number) => {
    const focusIdx = (j: number) => wrap.current?.querySelector<HTMLElement>(`[data-hand-i="${j}"]`)?.focus();
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const j = Math.max(0, Math.min(n - 1, i + (e.key === "ArrowRight" ? 1 : -1)));
      if (e.shiftKey && enabled) {
        const base = selRef.current ?? { a: i, b: i };
        const anchor = base.a === i ? base.b : base.a;
        onSel({ a: Math.min(anchor, j), b: Math.max(anchor, j) });
      }
      focusIdx(j);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (enabled) clickLogic(i, selRef.current);
    } else if (e.key === "Escape") onSel(null);
  };

  const gapX = (i: number) => (i < n ? i * step : (n - 1) * step + cw);
  const gw = Math.max(18, Math.min(30, step * 0.6));
  const previewAt = hoverGap;

  return (
    <div class="hand-wrap" ref={wrap}>
      <div class="hand" data-fan={v.viewer ?? undefined} style={{ width: total + "px", "--cw": cw + "px", "--step": step + "px" }} role="group" aria-label="Your hand">
        {hand.map((h, i) => {
          const inSel = !!sel && i >= sel.a && i <= sel.b;
          return (
            <CardFace
              key={h.card.id} tag="button" h={h} data-slot={`${v.viewer}:${i}`} data-hand-i={i} type="button"
              class={`hand-card ${inSel ? "sel" : ""} ${highlight === i ? "new" : ""}`}
              style={{ left: i * step + "px", zIndex: i + 1 }}
              aria-pressed={inSel} aria-disabled={!enabled}
              onPointerDown={(e: PointerEvent) => onDown(e, i)}
              onKeyDown={(e: KeyboardEvent) => onKey(e, i)}
              onClick={(e: MouseEvent) => e.preventDefault()}
            />
          );
        })}
        {gaps && Array.from({ length: n + 1 }, (_, i) => (
          <button
            key={"g" + i} type="button" class={`gap ${hoverGap === i ? "on" : ""}`}
            style={{ left: gapX(i) - gw / 2 + "px", width: gw + "px", zIndex: 100 }}
            aria-label={`Insert at position ${i + 1}`}
            onPointerEnter={(e: PointerEvent) => { if (e.pointerType === "mouse") onHover(i); }}
            onFocus={() => onHover(i)}
            onClick={(e: MouseEvent) => {
              const touch = (e as PointerEvent).pointerType === "touch" || (e as PointerEvent).pointerType === "pen";
              if (touch && hoverGap !== i) onHover(i); else onGap(i);
            }}
          >
            <span class="plus">+</span>
          </button>
        ))}
        {gaps && preview && previewAt !== null && (
          <CardFace h={preview} class="ghost" style={{ left: gapX(previewAt) - cw / 2 + "px", zIndex: 101 }} aria-label={`Preview: ${cardLabel(preview)}`} />
        )}
      </div>
    </div>
  );
}
