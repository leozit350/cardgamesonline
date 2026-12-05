import { useRerender } from "../../../shared/hooks";
import { LevelSelect } from "../../../shared/SeatLevels";
import { PLAYER_COUNT_RULES, beats, classifyShow, topValue, type Action, type BotLevel, type GameEvent, type HeldCard, type PlayerView, type SeatView } from "@pnp/engine";
import type { CSSProperties } from "preact";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { cancelFlip, flyBack, flipStack, prefersReducedMotion, runEvents, snapshot, snapshotCards, type OldCard } from "../anim";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { lsGet, lsSet } from "../../../shared/storage";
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
  const [selIdx, setSelIdx] = useState<number[]>([]);
  const setSel = (r: { a: number; b: number } | null) => setSelIdx(r ? Array.from({ length: r.b - r.a + 1 }, (_, k) => r.a + k) : []);
  // contiguous range of the selection (null when empty or not adjacent)
  const sel: { a: number; b: number } | null = selIdx.length && selIdx.every((x, k) => k === 0 || x === selIdx[k - 1] + 1) ? { a: selIdx[0], b: selIdx[selIdx.length - 1] } : null;
  const [carry, setCarry] = useState<{ fromEnd: "left" | "right"; flip: boolean; kbd: boolean } | null>(null);
  const [ptr, setPtr] = useState<{ x: number; y: number; touch: boolean } | null>(null);
  const [pending, setPending] = useState<{ fromEnd: "left" | "right"; flip: boolean; insertAt: number } | null>(null);
  const [hoverGap, setHoverGap] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  // 2-player variant: I scouted earlier this turn and the turn stayed with me (until I Show).
  const [again, setAgain] = useState(false);
  const [flipPreview, setFlipPreview] = useState(false);
  const flipSnap = useRef<OldCard[] | null>(null);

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
        if (oldV?.limitedScouts) {
          const left = Math.max(0, (oldV.seats[e.seat]?.scoutChips ?? 1) - 1);
          return `${who(e.seat)} scouted (${left} chip${left === 1 ? "" : "s"} left)`;
        }
        const idx = e.fromEnd === "left" ? 0 : (oldV?.active?.cards.length ?? 1) - 1;
        const oc = oldV?.active?.cards[idx];
        const val = oc ? topValue(oc) : topValue({ card: e.card, flipped: e.flipped });
        return `${who(e.seat)} scouted the ${e.fromEnd} ${val}${oc && oc.flipped !== e.flipped ? " (flipped)" : ""} into slot ${e.insertAt + 1}` +
          (e.usedScoutShow ? " (Pick & Play)" : "");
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
        if (old && u.events.length > 0 && ctrl.queue.length >= 4) { const w = window as unknown as { __pnpSkips?: number }; w.__pnpSkips = (w.__pnpSkips ?? 0) + 1; }
        const snap = animate ? snapshot(root!) : null;
        for (const e of u.events) {
          const t = describe(e, old);
          if (t) addLog(t);
          if (e.type === "roundEnd") setLastEnd(e);
          if (e.type === "scout" && e.seat === u.view.viewer) setAgain(true);
          else if (e.type === "show" || e.type === "roundStart" || e.type === "roundEnd") setAgain(false);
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
  // Layout effect (runs before paint): the local preview (e.g. a placed scout) is dropped in the same
  // frame the new view is drawn, so the hand never flashes the old state in between.
  useLayoutEffect(() => { setSel(null); setCarry(null); setPending(null); setHoverGap(null); }, [version]);

  const flipKey = shown ? `${shown.round}:${shown.phase}` : "";
  useEffect(() => { setFlipPreview(false); flipSnap.current = null; cancelFlip(); }, [flipKey]);
  // Animate the local flip preview: gather, turn the stack, spread (see anim.flipStack).
  useLayoutEffect(() => {
    const old = flipSnap.current;
    flipSnap.current = null;
    const fan = rootRef.current?.querySelector<HTMLElement>(".hand");
    if (!old || !fan) return;
    void flipStack(fan, old, Array.from(fan.querySelectorAll<HTMLElement>(".hand-card")));
  }, [flipPreview]);
  const toggleFlip = () => {
    cancelFlip();
    const fan = rootRef.current?.querySelector<HTMLElement>(".hand") ?? null;
    flipSnap.current = prefersReducedMotion() ? null : snapshotCards(fan);
    setFlipPreview((f) => !f);
  };

  const inFlipRef = useRef(false);
  const leftFlipAt = useRef(0);
  const pickStart = useRef<{ x: number; y: number } | null>(null);
  const returnRef = useRef<(fly: boolean) => void>(() => undefined);
  const handApi = useRef<{ gapAt: (x: number, y: number) => number | null } | null>(null);
  const carryRef = useRef(carry); carryRef.current = carry;
  const hoverRef = useRef(hoverGap); hoverRef.current = hoverGap;
  const handLenRef = useRef(0);
  const placeRef = useRef<(g: number) => void>(() => undefined);
  const myTurnEarly = !!shown && shown.viewer !== null && shown.phase === "play" && shown.turn === shown.viewer && !animating && !sent;
  const vw = shown?.viewer ?? null;
  handLenRef.current = vw !== null ? (shown!.seats[vw]?.hand?.length ?? 0) : 0;
  const carrying = carry !== null;
  const pickup = (end: "left" | "right", e: PointerEvent | null) => {
    if (carryRef.current) return;
    setSel(null);
    setCarry({ fromEnd: end, flip: false, kbd: !e });
    if (e) { pickStart.current = { x: e.clientX, y: e.clientY }; setPtr({ x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse" }); setHoverGap(null); }
    else { setPtr(null); setHoverGap(handLenRef.current); }
  };

  // While carrying a scouted card: follow the pointer, drop on hand / Return / Flip, keyboard shortcuts.
  useEffect(() => {
    if (!carrying) return;
    const overFlip = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest("[data-zone=flip]");
    const track = (e: PointerEvent) => {
      setPtr({ x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse" });
      const inFlip = overFlip(e.clientX, e.clientY);
      const now = Date.now();
      if (inFlip && !inFlipRef.current && now - leftFlipAt.current > 150) setCarry((c) => (c ? { ...c, flip: !c.flip } : c));
      if (inFlipRef.current && !inFlip) leftFlipAt.current = now;
      inFlipRef.current = inFlip;
      setHoverGap(inFlip ? null : handApi.current?.gapAt(e.clientX, e.clientY) ?? null);
    };
    const up = (e: PointerEvent) => {
      const ps = pickStart.current;
      if (ps) { // the release that ends the pick-up press itself
        pickStart.current = null;
        if (Math.hypot(e.clientX - ps.x, e.clientY - ps.y) < 10) return;
      }
      track(e);
      const g = overFlip(e.clientX, e.clientY) ? null : handApi.current?.gapAt(e.clientX, e.clientY) ?? null;
      if (g !== null) { placeRef.current(g); return; }
      // Released anywhere but the hand: the card goes back to the show.
      returnRef.current(true);
      // The trailing click of a tap would land on whatever replaces the carry buttons: swallow it.
      const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 600);
    };
    const key = (e: KeyboardEvent) => {
      const c = carryRef.current;
      if (!c) return;
      if (e.key === "Escape") { e.preventDefault(); returnRef.current(false); }
      else if (e.key === "f" || e.key === "F") { e.preventDefault(); setCarry({ ...c, flip: !c.flip }); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const cur = hoverRef.current ?? handLenRef.current;
        setHoverGap(Math.max(0, Math.min(handLenRef.current, cur + (e.key === "ArrowRight" ? 1 : -1))));
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        placeRef.current(hoverRef.current ?? handLenRef.current);
      }
    };
    inFlipRef.current = false; leftFlipAt.current = 0;
    window.addEventListener("pointerdown", track);
    window.addEventListener("pointermove", track);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", track);
      window.removeEventListener("pointermove", track);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
    };
  }, [carrying]);
  // Esc undoes a pending scout (when no selection is open)
  const pendingRef = useRef(pending); pendingRef.current = pending;
  const selOuter = useRef(selIdx.length > 0); selOuter.current = selIdx.length > 0;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && pendingRef.current && !carryRef.current && !selOuter.current) { setPending(null); setHoverGap(null); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  // drop the carried card if the turn goes away
  useEffect(() => { if (!myTurnEarly) { setCarry(null); setHoverGap(null); } }, [myTurnEarly]);

  const toggleKnown = () => { const v = !showKnown; setShowKnown(v); lsSet("pnp.known", v ? "1" : "0"); };

  if (!shown) {
    return <div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div>;
  }

  const v = shown;
  const me = v.viewer;
  const meView: SeatView | null = me !== null ? v.seats[me] : null;
  const myTurn = me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const dealt = meView?.hand ?? [];
  const previewing = v.phase === "flip" && !!meView && !meView.flipDecided && flipPreview;
  const baseHand = previewing ? dealt.slice().reverse().map((h) => ({ card: h.card, flipped: !h.flipped })) : dealt;
  const activeCards = v.active?.cards ?? [];

  // local (previewed) hand/active after a pending Pick & Play scout
  const takenCard = pending && v.active ? v.active.cards[pending.fromEnd === "left" ? 0 : activeCards.length - 1] : null;
  const localHand = pending && takenCard ? insertHeld(baseHand, pending.insertAt, { card: takenCard.card, flipped: takenCard.flipped !== pending.flip }) : baseHand;
  const localActive = pending ? (pending.fromEnd === "left" ? activeCards.slice(1) : activeCards.slice(0, -1)) : activeCards;

  const limited = v.limitedScouts;
  const chipsLeft = meView?.scoutChips ?? 0;
  const noChips = limited && chipsLeft <= 0;
  const canScout = myTurn && !!v.active && v.active.owner !== me && activeCards.length > 0 && !pending && !noChips;
  const carried: HeldCard | null = carry && v.active
    ? (() => { const c = v.active!.cards[carry.fromEnd === "left" ? 0 : activeCards.length - 1]; return c ? { card: c.card, flipped: c.flipped !== carry.flip } : null; })()
    : null;
  const ssAvailable = !limited && !!meView?.scoutShowAvailable;

  // combo analysis
  const combo = (() => {
    if (!selIdx.length) return null;
    if (!sel) return { ok: false, text: "Selected cards must be next to each other" };
    if (pending && limited) return { ok: false, text: "Confirm your scout first (or Undo)" };
    if (pending && !ssAvailable) return { ok: false, text: "Pick & Play already used this round" };
    const cards = localHand.slice(sel.a, sel.b + 1);
    const kind = classifyShow(cards);
    if (!kind) return { ok: false, text: "Not a valid combo" };
    const name = (pending ? "Pick & Play: " : "") + (kind === "set" ? (cards.length === 1 ? "Single card" : `Set of ${cards.length}`) : `Run of ${cards.length}`);
    const wins = beats(cards, localActive.length ? localActive : null);
    return wins ? { ok: true, text: localActive.length ? `${name} — beats current` : name }
      : { ok: false, text: `${name} — doesn't beat current` };
  })();

  const doShow = () => {
    if (!sel || !combo?.ok) return;
    let action: Action;
    if (pending && !ssAvailable) return;
    if (pending && limited) return;
    if (pending) action = { type: "scoutShow", fromEnd: pending.fromEnd, flip: pending.flip, insertAt: pending.insertAt, start: sel.a, end: sel.b };
    else action = { type: "show", start: sel.a, end: sel.b };
    if (ctrl.send(action)) setSent(true);
  };
  const placeAt = (insertAt: number) => {
    const c = carryRef.current;
    if (!c) return;
    if (limited) { // 2 players: no preview or confirm step, the scout is sent at once (the turn stays with you)
      if (ctrl.send({ type: "scout", fromEnd: c.fromEnd, flip: c.flip, insertAt })) setSent(true);
      setCarry(null); setHoverGap(null); setSel(null);
      return;
    }
    // Nothing is sent yet: the card sits in the hand as a preview until End turn / Show / Undo.
    setPending({ fromEnd: c.fromEnd, flip: c.flip, insertAt });
    setCarry(null); setHoverGap(null); setSel(null);
  };
  const endTurn = () => {
    if (!pending) return;
    if (ctrl.send({ type: "scout", fromEnd: pending.fromEnd, flip: pending.flip, insertAt: pending.insertAt })) { setSent(true); }
  };
  placeRef.current = placeAt;
  const cancelAll = () => { setCarry(null); setPending(null); setSel(null); setHoverGap(null); };
  returnRef.current = (fly: boolean) => {
    const c = carryRef.current;
    if (fly && c) {
      const el = document.querySelector<HTMLElement>(".carry");
      const home = document.querySelector<HTMLElement>(".show-cards .card.lifted");
      if (el && home) flyBack(el, home);
    }
    setCarry(null); setHoverGap(null);
  };
  const flipCarry = () => setCarry((c) => (c ? { ...c, flip: !c.flip } : c));

  // seating around the table
  const order: number[] = [];
  const start = me ?? 0;
  for (let k = me === null ? 0 : 1; k < v.numPlayers; k++) order.push((start + k) % v.numPlayers);
  const nOpp = order.length;
  // All opponents in one row across the top, clockwise from the player after you (left to right).
  const top = order;
  const oppProps = (seat: number) => ({ v, seat, info: names[seat], showKnown, nameOf, onLevel: ctrl.setSeatLevel });

  const turnName = v.phase === "play" ? nameOf(v.turn) : "";
  const banner = v.phase === "flip"
    ? (meView && !meView.flipDecided ? "Flip decision" : "Waiting for others to decide")
    : v.phase === "play" ? (me === v.turn ? (limited && again ? (noChips ? "Your turn again — you must Show (no chips left)" : `Your turn again — Show or scout (${chipsLeft} chip${chipsLeft === 1 ? "" : "s"} left)`) : "Your turn") : `${turnName}'s turn`) : v.phase === "roundEnd" ? "Round over" : "Game over";

  return (
    <div class={`table-screen ${myTurn ? "my-turn" : ""} ${carry ? "carrying" : ""}`} ref={rootRef}>
      <header class="t-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Wordmark height={26} />
        <div class="round-info" aria-live="polite" data-testid="round-info">Round {Math.min(v.round + 1, v.totalRounds)}/{v.totalRounds}</div>
        {(ctrl.botLevel || ctrl.mixedLevels) && !ctrl.setSeatLevel && <label class="bot-level" title="Bot difficulty">
          <span>Bots</span>
          <b aria-label="Bot difficulty">{ctrl.botLevel ? LEVEL_LABEL[ctrl.botLevel] : "Mixed"}</b>
        </label>}
        {ctrl.setSeatLevel && ctrl.setLevel && <label class="bot-level" title="Set every bot's difficulty (or use the selector on each bot)">
          <span>Bots</span>
          <select aria-label="All bots difficulty" value={ctrl.botLevel ?? "mixed"} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== "mixed") ctrl.setLevel!(v as BotLevel); }}>
            {!ctrl.botLevel && <option value="mixed" disabled>Mixed</option>}
            {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </label>}
        <label class="toggle small-toggle" title="Show the values of cards you know on opponents' card backs">
          <input type="checkbox" checked={showKnown} onChange={toggleKnown} /> <span>Memory aid</span>
        </label>
      </header>

      <div class="felt">
        <div class={`opps top ${top.length === 1 ? "single" : ""}`}>{top.map((s) => <Opponent key={s} {...oppProps(s)} />)}</div>

        <div class="centre">
          <div class={`banner ${myTurn ? "me" : ""}`} role="status">{banner}</div>
          {v.phase === "flip" ? (
            <FlipPanel v={v} flipped={flipPreview} onToggle={toggleFlip} onReady={() => { if (ctrl.send({ type: "flipHand", flip: flipPreview })) setSent(true); }} sent={sent} />
          ) : (
            <ActiveShow
              v={v} nameOf={nameOf} local={localActive} noChips={noChips && myTurn}
              clickable={canScout && !carry} lifted={carry?.fromEnd ?? null}
              onPick={pickup} zone={!!carry && !carry.kbd ? { flipped: carry.flip } : null}
            />
          )}
          <LogBox log={log} open={logOpen} onToggle={() => setLogOpen(!logOpen)} />
        </div>

        <div class="mine">
          {me !== null && meView && (
            <div class={`me-panel ${v.phase === "play" && v.turn === me ? "turn" : ""}`}>
              <span class="name">{nameOf(me, false)} <small>(you)</small></span>
              <Chips sv={meView} labelSS limited={limited} />
            </div>
          )}
          {me !== null && v.phase === "play" && (
            <ActionBar
              myTurn={myTurn} canScout={canScout} carry={carry} carried={carried} pending={pending} ssAvailable={ssAvailable} limited={limited} noChips={noChips} chipsLeft={chipsLeft} onEnd={endTurn}
              combo={combo} sel={selIdx.length ? selIdx : null} onClear={() => setSelIdx([])} onShow={doShow}
              onFlip={flipCarry}
              onCancel={cancelAll}
              hasActive={!!v.active && activeCards.length > 0} isOwnShow={v.active?.owner === me}
              waiting={animating || sent}
            />
          )}
          {me !== null && (
            <Hand
              hand={localHand} v={v} enabled={myTurn && !carry} selIdx={selIdx} onSel={setSelIdx}
              carried={carried} gapIdx={carry ? hoverGap : null} api={handApi}
              highlight={pending ? pending.insertAt : null}
              onPreviewPick={(ev) => {
                if (!pending) return;
                setCarry({ fromEnd: pending.fromEnd, flip: pending.flip, kbd: false });
                setPending(null); setSel(null); pickStart.current = null;
                setPtr({ x: ev.clientX, y: ev.clientY, touch: ev.pointerType !== "mouse" });
                setHoverGap(handApi.current?.gapAt(ev.clientX, ev.clientY) ?? null);
              }}
            />
          )}
          {me === null && <Spectating ctrl={ctrl} v={v} />}
        </div>
      </div>

      {carry && carried && ptr && !carry.kbd && <CarryCard h={carried} ptr={ptr} cw={handCw(handW(rootRef))} />}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {ctrl.lastError && <div class="toast" role="alert">{ctrl.lastError}</div>}
      {!ctrl.connected && ctrl.kind === "online" && <div class="toast warn" role="status">Reconnecting…</div>}
      {ctrl.kind === "online" && ctrl.chat && <Chat ctrl={ctrl} />}

      {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} ev={lastEnd} nameOf={nameOf} />}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

// ------------------------------------------------------------------ pieces

const CHIPS_PER_ROUND = PLAYER_COUNT_RULES[2].scoutChips ?? 3;
function Chips({ sv, labelSS, limited }: { sv: SeatView; labelSS?: boolean; limited?: boolean }) {
  return (
    <div class="chips">
      <span class="chip" data-captured={sv.seat} title="Captured cards" aria-label={`Captured ${sv.captured}`}><Icon k="cap" />{sv.captured}</span>
      {limited ? (
        <span class="chip pips" data-chips={sv.seat} title={`Scout chips: ${sv.scoutChips} left`} aria-label={`${sv.scoutChips} scout chips left`}>
          {Array.from({ length: CHIPS_PER_ROUND }, (_, i) => <span key={i} class={`pip ${i < sv.scoutChips ? "on" : "off"}`} />)}
        </span>
      ) : <>
      <span class="chip" data-token={sv.seat} title="Scout tokens" aria-label={`Tokens ${sv.scoutTokens}`}><Icon k="tok" />{sv.scoutTokens}</span>
      <span class={`chip ss ${sv.scoutShowAvailable ? "on" : "off"}`} title={sv.scoutShowAvailable ? "Pick & Play ready" : "Pick & Play used"} aria-label={sv.scoutShowAvailable ? "Pick & Play ready" : "Pick & Play used"}><Icon k="ss" />{labelSS && <span class="sslabel">{sv.scoutShowAvailable ? "Pick & Play ready" : "Pick & Play used"}</span>}</span>
      </>}
      <span class="chip total" title="Total score (previous rounds)" aria-label={`Total ${sv.total}`}><Icon k="sum" />{sv.total}</span>
    </div>
  );
}

const LEVEL_LABEL = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" } as const;
function Opponent({ v, seat, info, showKnown, nameOf, onLevel }: { v: PlayerView; seat: number; info?: { kind: string; connected: boolean; botLevel?: BotLevel; status?: string }; showKnown: boolean; nameOf: (s: number, y?: boolean) => string; onLevel?: (seat: number, l: BotLevel) => void }) {
  const sv = v.seats[seat];
  const fanRef = useRef<HTMLDivElement>(null);
  const fw = useWidth(fanRef);
  // compress the fan to fit its box: card width shrinks first, then the overlap grows
  const n = sv.handSize;
  const cw = Math.max(16, Math.min(38, fw < 150 ? 20 : fw < 220 ? 26 : 38));
  const step = n > 1 ? Math.max(3, Math.min(cw * 0.38, (fw - cw) / (n - 1))) : cw;
  const fanStyle = { "--cw": cw + "px", "--ml": step - cw + "px" } as CSSProperties;
  const turn = v.phase === "play" && v.turn === seat;
  const isBot = info?.kind === "bot";
  return (
    <div class={`opp ${turn ? "turn" : ""} ${v.active?.owner === seat ? "owner" : ""}`}>
      <div class="opp-head">
        <span class={`dot ${info?.connected === false ? "off" : "on"}`} title={info?.connected === false ? "Disconnected" : "Connected"} />
        <span class="name">{nameOf(seat, false)}</span>
        {isBot && onLevel && info?.botLevel && <LevelSelect compact value={info.botLevel} label={`${nameOf(seat, false)} difficulty`} onChange={(l) => onLevel(seat, l)} />}
        {isBot && !(onLevel && info?.botLevel) && <span class="badge">bot{info?.botLevel ? ` · ${LEVEL_LABEL[info.botLevel]}` : ""}</span>}
        {info?.status === "away" && <span class="badge wait">away</span>}
        {v.phase === "flip" && <span class={`badge ${sv.flipDecided ? "ok" : "wait"}`}>{sv.flipDecided ? "decided" : "deciding"}</span>}
        <span class="cnt" title="Cards in hand">{sv.handSize}</span>
      </div>
      <Chips sv={sv} limited={v.limitedScouts} />
      <div class="fan" data-fan={seat} ref={fanRef} style={fanStyle} aria-label={`${nameOf(seat, false)} has ${sv.handSize} cards`}>
        {Array.from({ length: sv.handSize }, (_, i) => (
          <CardBack key={i} data-slot={`${seat}:${i}`} known={showKnown ? sv.opponentSlots?.[i]?.known : null} />
        ))}
      </div>
    </div>
  );
}

/** Big hover-to-flip area floating over the empty table space above the show (below the
 * opponents' row). Absolutely positioned, so nothing moves when it appears. Cards are picked
 * up from the show and dragged DOWN to the hand, so the zone is out of that path. */
function FlipZone({ flipped }: { flipped: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const felt = anchor.current?.closest<HTMLElement>(".felt");
    const cards = anchor.current?.closest<HTMLElement>(".show")?.querySelector<HTMLElement>(".show-cards");
    if (!felt || !cards) return;
    const measure = () => {
      const f = felt.getBoundingClientRect(), c = cards.getBoundingClientRect();
      const opps = felt.querySelector<HTMLElement>(".opps.top")?.getBoundingClientRect();
      const top = (opps ? opps.bottom : f.top) + 6;
      // Everything above the show's cards, with a clear gap so picking a card up never starts inside the zone.
      const gap = innerWidth <= 760 ? 24 : 36;
      const bottom = c.top - gap;
      // The gap above the cards always wins: if space is tight the zone grows upward over the opponents' row instead.
      const height = Math.max(90, bottom - top);
      setBox({ position: "fixed", left: f.left + 8, width: f.width - 16, top: bottom - height, height });
    };
    // Re-measure every frame while carrying so the zone always tracks the show's position.
    let raf = 0, last = "";
    const loop = () => {
      const f = felt.getBoundingClientRect(), c = cards.getBoundingClientRect();
      const key = `${f.left},${f.width},${c.top}`;
      if (key !== last) { last = key; measure(); }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);
  // Rendered into <body>: ancestors with transforms/filters would otherwise offset position: fixed.
  return (
    <>
      <span ref={anchor} hidden />
      {box && createPortal(
        <div class={`flip-zone ${flipped ? "on" : ""}`} data-zone="flip" aria-hidden="true" style={box}>
          <b>↻ Flip</b><small>Move the card up here to flip it.</small><small>Drop it in your hand to place it · drop anywhere else to put it back.</small>
        </div>,
        document.body,
      )}
    </>
  );
}

function ActiveShow({ v, nameOf, local, clickable, lifted, onPick, noChips, zone }: {
  noChips?: boolean; zone?: { flipped: boolean } | null; v: PlayerView; nameOf: (s: number, y?: boolean) => string; local: HeldCard[]; clickable: boolean;
  lifted: "left" | "right" | null; onPick: (e: "left" | "right", ev: PointerEvent | null) => void;
}) {
  const a = v.active;
  if (!a) return <div class="show empty"><p class="muted">No cards on the table. Show anything to start.</p></div>;
  const cards = local;
  const n = cards.length;
  return (
    <div class="show">
      {zone && <FlipZone flipped={zone.flipped} />}
      <div class="show-label">
        <b>{nameOf(a.owner)}{a.owner === v.viewer ? "r" : "'s"}</b> {n ? kindName(a.kind, n) : "show (empty)"}
      </div>
      <div class="show-row">
      <div class="show-cards" data-active-owner={a.owner} style={{ "--n": Math.max(1, n) } as CSSProperties}>
        {cards.map((h, i) => {
          const end = i === 0 ? "left" : i === n - 1 ? "right" : null;
          const can = clickable && end !== null;
          const label = `${cardLabel(h)}${can ? `, ${end} end of the show: press Enter to pick it up and scout it` : ""}`;
          return (
            <CardFace
              key={h.card.id} h={h} tag={can ? "button" : "div"} data-show={i}
              class={`${can ? "clickable" : ""} ${lifted && end === lifted ? "lifted" : ""}`}
              aria-label={label}
              {...(can ? {
                type: "button",
                onPointerDown: (e: PointerEvent) => { if (e.button !== 0) return; e.preventDefault(); onPick(end!, e); },
                onClick: (e: MouseEvent) => { if (e.detail === 0) onPick(end!, null); },
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  const btns = (e.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>("button");
                  if (btns && btns.length > 1) (e.key === "ArrowLeft" ? btns[0] : btns[btns.length - 1]).focus();
                },
              } : {})}
            />
          );
        })}
        {n === 0 && <div class="muted">All cards were taken</div>}
      </div>
      </div>
      {/* Keep the hint's space while carrying (hidden, not removed) so the show never shifts. */}
      {(clickable || lifted) && <div class="hint" style={lifted ? { visibility: "hidden" } : undefined}>Pick up the left or right end card to scout it</div>}
      {noChips && v.active && v.active.owner !== v.viewer && <div class="hint warn-hint">No scout chips left — you must Show</div>}
    </div>
  );
}

const AFK_WARN_MS = 20000;

/** AFK countdown for me, "away" banners with Continue (private rooms), and the take-it-back prompt. */
function Presence({ ctrl }: { ctrl: OnlineGame }) {
  const [, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 500); return () => clearInterval(t); }, []);
  useEffect(() => ctrl.subscribe(() => setN((x) => x + 1)), [ctrl]);
  const room = ctrl.room;
  if (!room || room.status !== "playing") return null;
  const me = ctrl.mySeat;
  const mine = me !== null ? room.seats[me] : null;
  const left = mine?.afkInMs !== undefined ? ctrl.roomAt + mine.afkInMs - Date.now() : null;
  const away = room.seats.filter((s) => s.kind === "human" && s.absent && s.seat !== me);
  return (
    <div class="presence" role="status">
      {left !== null && left > 0 && left <= AFK_WARN_MS && (
        <div class="afk-warn" role="alertdialog" aria-live="assertive" aria-label="Still there?" data-testid="afk-warn">
          <div class="afk-text">{room.isPublic ? "A bot will take over in" : "Others can continue without you in"} <b class="afk-secs">{Math.ceil(left / 1000)} s</b></div>
          <button class="btn primary big" autoFocus onClick={() => ctrl.stillHere()}>Keep playing</button>
        </div>
      )}
      {ctrl.canReclaim && (
        <div class="pbanner">A bot took over your seat. <button class="btn small" onClick={() => ctrl.reclaim()}>Take it back</button></div>
      )}
      {me !== null && away.map((s) => (
        <div key={s.seat} class="pbanner">{s.name} seems to be away. <button class="btn small" onClick={() => ctrl.continueWithout(s.seat)}>Continue without them</button></div>
      ))}
    </div>
  );
}

function Spectating({ ctrl, v }: { ctrl: GameController; v: PlayerView }) {
  const g = ctrl as OnlineGame;
  const bots = ctrl.kind === "online" ? ctrl.seats.filter((s) => s.kind === "bot") : [];
  return (
    <div class="spectating">
      <p class="muted center-text">You are spectating.{bots.length > 0 && " Take a bot's seat to join in:"}</p>
      {bots.length > 0 && (
        <div class="btn-row">
          {bots.map((s) => <button key={s.seat} class="btn small" onClick={() => g.sit(s.seat)} aria-label={`Sit at seat ${s.seat + 1}, ${s.name}`}>{s.name} ({v.seats[s.seat]?.handSize ?? 0})</button>)}
        </div>
      )}
    </div>
  );
}

function FlipPanel({ v, flipped, onToggle, onReady, sent }: { v: PlayerView; flipped: boolean; onToggle: () => void; onReady: () => void; sent: boolean }) {
  const mine = v.viewer !== null ? v.seats[v.viewer] : null;
  if (!mine) return <div class="flip-panel"><p class="muted">Players are deciding whether to flip their hands…</p></div>;
  return (
    <div class="flip-panel">
      {mine.flipDecided || sent ? (
        <p class="muted">You are ready. Waiting for the others…</p>
      ) : (
        <>
          <p><b>Flip your hand as often as you like,</b> then press Ready. Flipping reverses the order and turns every card.</p>
          <div class="preview-label" aria-live="polite">{flipped ? "Hand flipped" : "Hand as dealt"}</div>
          <div class="btn-row">
            <button class="btn" aria-pressed={flipped} onClick={onToggle}>Flip hand</button>
            <button class="btn primary" onClick={onReady}>Ready</button>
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
  myTurn: boolean; canScout: boolean; carry: { fromEnd: string; flip: boolean; kbd: boolean } | null; carried: HeldCard | null;
  pending: unknown; ssAvailable: boolean; limited: boolean; noChips: boolean; chipsLeft: number; onEnd: () => void; combo: { ok: boolean; text: string } | null; sel: number[] | null; onClear: () => void;
  onShow: () => void; onFlip: () => void; onCancel: () => void;
  hasActive: boolean; isOwnShow: boolean; waiting: boolean;
}) {
  const { myTurn } = p;
  let msg: string;
  if (!myTurn) msg = p.waiting ? "…" : "Waiting for your turn";
  // While carrying, the bar keeps exactly the same text and buttons (only disabled) so its height can't change;
  // the carrying instructions are shown in the floating flip zone instead.
  else if (p.carry && p.carry.kbd) msg = "Left/Right to choose a gap, Enter to place, F to flip, Esc to put it back.";
  else if (p.combo) msg = p.combo.text;
  else if (p.pending && p.limited) msg = "Card added (green outline). Confirm the scout, or Undo.";
  else if (p.pending) msg = p.ssAvailable ? "Card added (green outline). End your turn, or select cards and Show (Pick & Play)." : "Card added (green outline). Pick & Play already used this round: end your turn.";
  else if (p.limited && p.noChips && p.hasActive && !p.isOwnShow) msg = "No scout chips left — you must Show. Select neighbouring cards to show.";
  else if (p.limited && p.hasActive && !p.isOwnShow) msg = `Select neighbouring cards to show, or scout an end card (${p.chipsLeft} chip${p.chipsLeft === 1 ? "" : "s"} left).`;
  else msg = p.hasActive ? "Select neighbouring cards to show, or pick up an end card of the table cards to scout." : "Select neighbouring cards to show.";
  return (
    <div class={`action-bar ${myTurn ? "" : "dim"} ${p.carry ? "carrying" : ""}`}>
      <div class={`combo ${p.combo ? (p.combo.ok ? "ok" : "bad") : ""}`} aria-live="polite">{msg}</div>
      <div class="btn-row">
        {myTurn && (p.sel?.length ?? 0) >= 2 && <button class="btn small ghost" disabled={!!p.carry} onClick={p.onClear}>Clear</button>}
        {p.pending && <button class="btn small" onClick={p.onCancel}>Undo</button>}
        {/* With cards selected the player is heading for a Show, so "End turn" steps back to a quiet
            secondary button to avoid ending the turn by accident. */}
        {p.pending && (p.sel?.length ?? 0) > 0
          ? <button class="btn small ghost end-quiet" onClick={p.onEnd}>{p.limited ? "Confirm scout" : "End turn (scout only)"}</button>
          : p.pending && <button class="btn primary" autoFocus onClick={p.onEnd}>{p.limited ? "Confirm scout" : "End turn (scout only)"}</button>}
        {/* The Show button stays in the layout while carrying (hidden) so the bar's height never changes. */}
        {!(p.pending && p.limited) && <button class="btn primary" disabled={!!p.carry || !myTurn || !p.combo?.ok || (!!p.pending && !p.ssAvailable)} onClick={p.onShow} title={p.pending && !p.ssAvailable ? "Pick & Play already used this round" : undefined}>{p.pending ? "Show (Pick & Play)" : "Show"}</button>}
      </div>
    </div>
  );
}

export const handCw = (W: number) => (W < 520 ? 56 : W < 900 ? 68 : 78);
export const handW = (root: { current: HTMLElement | null }) => root.current?.querySelector<HTMLElement>(".hand-wrap")?.clientWidth ?? 360;

function CarryCard({ h, ptr, cw }: { h: HeldCard; ptr: { x: number; y: number; touch: boolean }; cw: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const flipped = h.flipped;
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (prefersReducedMotion()) return;
    ref.current?.firstElementChild?.animate([{ transform: "rotate(180deg) scale(1.05)" }, { transform: "rotate(0deg) scale(1)" }], { duration: 380, easing: "cubic-bezier(.3,.8,.3,1)" });
  }, [flipped]);
  const ch = cw * 1.4;
  return (
    <div class="carry" ref={ref} style={{ left: ptr.x - cw / 2 + "px", top: ptr.y - (ptr.touch ? ch + 18 : ch / 2) + "px", "--cw": cw + "px" }} aria-hidden="true">
      <CardFace h={h} />
    </div>
  );
}

function Hand({ hand, v, enabled, selIdx, onSel, carried, gapIdx, api, highlight, onPreviewPick }: {
  hand: HeldCard[]; v: PlayerView; enabled: boolean; selIdx: number[]; onSel: (s: number[]) => void;
  carried: HeldCard | null; gapIdx: number | null; api: { current: { gapAt: (x: number, y: number) => number | null } | null }; highlight: number | null;
  onPreviewPick?: (e: PointerEvent) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const W = useWidth(wrap);
  const n = hand.length;
  const cw = handCw(W);
  const layout = (slots: number) => {
    const step = slots > 1 ? Math.min(cw + 8, (W - 8 - cw) / (slots - 1)) : cw;
    const total = slots > 0 ? (slots - 1) * step + cw : cw;
    return { step, off: (W - total) / 2 };
  };
  const open = carried !== null && gapIdx !== null;
  const L = layout(n + (open ? 1 : 0));
  const slotOf = (i: number) => (open && i >= gapIdx! ? i + 1 : i);
  const selRef = useRef(selIdx);
  selRef.current = selIdx;
  const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => Math.min(a, b) + k);
  const drag = useRef<{ from: number; moved: boolean; prev: number[] } | null>(null);

  // Map a pointer position to the nearest insertion gap (null when not over the hand).
  api.current = {
    gapAt: (x, y) => {
      const el = wrap.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (y < r.top - 36 || y > r.bottom + 60 || x < r.left - 30 || x > r.right + 30) return null;
      const L0 = layout(n);
      let g = 0;
      for (let i = 0; i < n; i++) if (r.left + L0.off + i * L0.step + cw / 2 < x) g = i + 1;
      return g;
    },
  };

  // Clicking toggles just that card.
  const clickLogic = (i: number, prev: number[]) => {
    onSel(prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i].sort((x, y) => x - y));
  };

  const onDown = (e: PointerEvent, i: number) => {
    if (!enabled) return;
    if (e.button !== 0) return;
    drag.current = { from: i, moved: false, prev: selRef.current };
    const isPrev = highlight === i && !!onPreviewPick; // the pending scout preview can be dragged out again
    const sx = e.clientX, sy = e.clientY;
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (isPrev && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) { cleanup(); drag.current = null; onPreviewPick!(ev); return; }
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-hand-i]");
      if (!el) return;
      const j = Number(el.dataset.handI);
      if (j !== d.from || d.moved) { d.moved = true; onSel(range(d.from, j)); }
    };
    const up = () => {
      cleanup();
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
        const cur = selRef.current;
        const lo = cur.length ? cur[0] : i, hi = cur.length ? cur[cur.length - 1] : i;
        const anchor = lo === i ? hi : lo;
        onSel(range(anchor, j));
      }
      focusIdx(j);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (enabled) clickLogic(i, selRef.current);
    } else if (e.key === "Escape") onSel([]);
  };

  return (
    <div class="hand-wrap" ref={wrap}>
      <div class={`hand ${open ? "opening" : ""}`} data-fan={v.viewer ?? undefined} style={{ width: W + "px", "--cw": cw + "px", "--step": L.step + "px" }} role="group" aria-label="Your hand">
        {hand.map((h, i) => {
          const inSel = selIdx.includes(i);
          return (
            <CardFace
              key={h.card.id} tag="button" h={h} data-slot={`${v.viewer}:${i}`} data-hand-i={i} type="button"
              class={`hand-card ${inSel ? "sel" : ""} ${highlight === i ? "new" : ""}`}
              style={{ left: L.off + slotOf(i) * L.step + "px", zIndex: i + 1 }}
              aria-pressed={inSel} aria-disabled={!enabled}
              onPointerDown={(e: PointerEvent) => onDown(e, i)}
              onKeyDown={(e: KeyboardEvent) => onKey(e, i)}
              onClick={(e: MouseEvent) => e.preventDefault()}
            />
          );
        })}
        {open && carried && (
          <CardFace h={carried} class="slot-ghost" style={{ left: L.off + gapIdx! * L.step + "px", zIndex: 50 }} aria-label={`Insert here: ${cardLabel(carried)}`} />
        )}
      </div>
    </div>
  );
}
