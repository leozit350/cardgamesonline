import {
  ANIM_MS, RACK_SIZE, PREFIX_POINTS, canDrawDeck, deckSizeFor, prefixLength,
  type BotLevel, type GameEvent, type PlayerView, type SeatView,
} from "@cgo/frame-0-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Flyers, prefersReducedMotion, toR, validR, type Flying, type FlySpec, type R } from "../anim";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Logo, MaxCardCtx, Tile } from "./Card";
import { Presence, Spectating } from "./Presence";
import { GameOver, RoundResults } from "./Results";

type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;
const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
const SLOT_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

interface Group { flyers: FlySpec[]; hide: string[]; wait?: number; banner?: number; pulse?: boolean }
type DragKind = "deck" | "discard" | "held";

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const rootRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const shownRef = useRef<PlayerView | null>(null);
  const busy = useRef(false);
  const [animating, setAnimating] = useState(false);
  const [sent, setSent] = useState(false);
  const [hid, setHid] = useState<Set<string>>(new Set());
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyId = useRef(0);
  const [banner, setBanner] = useState<number | null>(null);
  const [pulse, setPulse] = useState(0);
  const [lastMove, setLastMove] = useState("");
  const [lastEnd, setLastEnd] = useState<RoundEnd | null>(null);
  /** My slots whose card came from the discard pile (everyone knows them). */
  const [pubMine, setPubMine] = useState<boolean[]>(() => Array(RACK_SIZE).fill(false));
  const pubRef = useRef(pubMine);
  const [drag, setDrag] = useState<{ kind: DragKind; value: number | null; w: number; h: number } | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ kind: DragKind; x0: number; y0: number; started: boolean; w: number; h: number; value: number | null; hover: Element | null } | null>(null);
  const suppressClick = useRef(0);
  /** Where my own drag-drop released the card, so the flight starts there. */
  const ownFrom = useRef<{ kind: "draw" | "place" | "discard"; rect: R } | null>(null);

  const names = ctrl.seats;
  const nameOf = useCallback((seat: number, you = true) => {
    if (you && seat === shownRef.current?.viewer) return "You";
    return names[seat]?.name ?? `Seat ${seat + 1}`;
  }, [names]);

  const describe = useCallback((e: GameEvent, v: PlayerView): string | null => {
    const who = (s: number) => nameOf(s);
    switch (e.type) {
      case "draw": return e.from === "deck" ? `${who(e.seat)} drew from the deck` : `${who(e.seat)} took the ${e.card} from the discard pile`;
      case "place": return `${who(e.seat)} put ${e.card != null ? `the ${e.card}` : "a card"} in slot ${e.slot + 1} and discarded the ${e.replaced}`;
      case "discardDrawn": return `${who(e.seat)} discarded the ${e.card} ${e.seat === v.viewer ? "you" : "they"} drew`;
      case "reshuffle": return "The discard pile was reshuffled into the deck";
      case "frame0": return `${who(e.seat)} called Frame-0!`;
      case "roundStart": return `Round ${e.round + 1} begins`;
      case "roundEnd": return e.winner === null ? "Round over: stalemate" : "Round over";
      case "gameOver": return v.phase === "gameOver" ? "Game over" : null;
    }
  }, [nameOf]);

  const rectOf = (root: HTMLElement, key: string): R | null => {
    const el = root.querySelector<HTMLElement>(`[data-k="${key}"]`);
    return el ? toR(el.getBoundingClientRect()) : null;
  };

  const fly = (s: FlySpec): Promise<void> => new Promise<void>((res) => {
    const id = ++flyId.current;
    const done = () => { setFlyers((l) => l.filter((f) => f.id !== id)); res(); };
    setFlyers((l) => [...l, { ...s, id, done }]);
  });
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  /** Turn an update's events into sequential groups of flights (rects measured from the current DOM). */
  const buildPlan = (root: HTMLElement, events: GameEvent[], view: PlayerView): Group[] => {
    const cache = new Map<string, R | null>();
    const rect = (k: string) => { if (!cache.has(k)) cache.set(k, rectOf(root, k)); return cache.get(k) ?? null; };
    const me = view.viewer;
    const plan: Group[] = [];
    for (const e of events) {
      if (e.type === "reshuffle") {
        const a = rect("discard"), b = rect("deck");
        if (validR(a) && validR(b)) plan.push({ flyers: Array.from({ length: 6 }, (_, i) => ({ from: a, to: b, value: null, dur: 420, delay: i * 65, arc: 40 + (i % 3) * 14 })), hide: [], pulse: true });
        else plan.push({ flyers: [], hide: [], wait: ANIM_MS.reshuffle });
      } else if (e.type === "draw") {
        const own = e.seat === me && ownFrom.current?.kind === "draw" ? ownFrom.current.rect : null;
        if (e.seat === me) ownFrom.current = null;
        const from = own ?? rect(e.from === "deck" ? "deck" : "discard"), to = rect(`held:${e.seat}`);
        const value = e.from === "discard" ? e.card ?? null : e.seat === me ? view.drawn?.card ?? null : null;
        if (validR(from) && validR(to)) plan.push({ flyers: [{ from, to, value, flip: e.from === "deck" && value !== null, dur: ANIM_MS.draw - 40 }], hide: [`held:${e.seat}`] });
      } else if (e.type === "place") {
        const slotK = `slot:${e.seat}:${e.slot}`;
        const own = e.seat === me && ownFrom.current?.kind === "place" ? ownFrom.current.rect : null;
        if (e.seat === me) ownFrom.current = null;
        const held = own ?? rect(`held:${e.seat}`), slot = rect(slotK), disc = rect("discard");
        const placed = e.card ?? (e.seat === me ? view.seats[me]?.frame?.[e.slot] ?? null : null);
        const fl: FlySpec[] = [];
        const hide: string[] = [];
        if (validR(held) && validR(slot)) { fl.push({ from: held, to: slot, value: placed, dur: ANIM_MS.place - 70 }); hide.push(slotK); }
        if (validR(slot) && validR(disc)) { fl.push({ from: slot, to: disc, value: e.replaced, dur: ANIM_MS.place - 70, delay: 70, arc: 10 }); hide.push("discard"); }
        if (fl.length) plan.push({ flyers: fl, hide });
      } else if (e.type === "discardDrawn") {
        const own = e.seat === me && ownFrom.current?.kind === "discard" ? ownFrom.current.rect : null;
        if (e.seat === me) ownFrom.current = null;
        const held = own ?? rect(`held:${e.seat}`), disc = rect("discard");
        if (validR(held) && validR(disc)) plan.push({ flyers: [{ from: held, to: disc, value: e.card, dur: ANIM_MS.discardDrawn - 40 }], hide: ["discard"] });
      } else if (e.type === "frame0") {
        plan.push({ flyers: [], hide: [], banner: e.seat, wait: ANIM_MS.frame0 });
      }
    }
    return plan;
  };

  const runGroup = async (g: Group) => {
    if (g.banner !== undefined) setBanner(g.banner);
    if (g.pulse) setPulse((p) => p + 1);
    await Promise.all([...g.flyers.map(fly), g.wait ? sleep(g.wait) : Promise.resolve()]);
    if (g.banner !== undefined) setBanner(null);
    if (g.hide.length) setHid((h) => { const n = new Set(h); g.hide.forEach((k) => n.delete(k)); return n; });
  };

  // Pump the controller's update queue, animating each update in turn.
  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (ctrl.queue.length) {
        if (shownRef.current === null && ctrl.queue.length > 1) ctrl.queue.splice(0, ctrl.queue.length - 1);
        const u = ctrl.queue.shift()!;
        const old = shownRef.current;
        const root = rootRef.current;
        const me = u.view.viewer;
        for (const e of u.events) {
          const t = describe(e, u.view);
          if (t && e.type !== "roundEnd") setLastMove(t);
          if (e.type === "roundEnd") setLastEnd(e);
          if (e.type === "roundStart") { pubRef.current = Array(RACK_SIZE).fill(false); setPubMine(pubRef.current); }
          if (e.type === "place" && e.seat === me) { const a = pubRef.current.slice(); a[e.slot] = e.fromDiscard; pubRef.current = a; setPubMine(a); }
        }
        const animate = !!old && !!root && !prefersReducedMotion() && u.events.length > 0 && ctrl.queue.length < 4 && document.visibilityState === "visible";
        const plan = animate ? buildPlan(root!, u.events, u.view) : [];
        shownRef.current = u.view;
        setSent(false);
        if (!plan.length) { setShown(u.view); ownFrom.current = null; continue; }
        setAnimating(true);
        setHid(new Set(plan.flatMap((g) => g.hide)));
        setShown(u.view);
        try { for (const g of plan) await runGroup(g); } catch (err) { console.error("animation failed", err); }
        setHid(new Set());
        setFlyers([]);
        setAnimating(false);
      }
    } finally { busy.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, describe]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => { if (ctrl.lastError) setSent(false); }, [ctrl.lastError, tick]);

  // ---------------------------------------------------------------- derived state
  const v = shown;
  const me = v?.viewer ?? null;
  const meView: SeatView | null = v && me !== null ? v.seats[me] : null;
  const myTurn = !!v && me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const canDraw = myTurn && v!.step === "draw";
  const canPlace = myTurn && v!.step === "place" && v!.drawn?.card != null;
  const fromDeck = v?.drawn?.from === "deck";
  const canDiscard = canPlace && fromDeck;
  const deckOk = !!v && canDrawDeck(v.deckSize, v.discardCount);

  const act = useRef({ draw: (_f: "deck" | "discard", _r?: R) => {}, place: (_s: number, _r?: R) => {}, discard: (_r?: R) => {} });
  act.current = {
    draw: (from, r) => {
      if (!canDraw || (from === "deck" && !deckOk)) return;
      if (r) ownFrom.current = { kind: "draw", rect: r };
      if (ctrl.send({ type: "draw", from })) setSent(true); else ownFrom.current = null;
    },
    place: (slot, r) => {
      if (!canPlace) return;
      if (r) ownFrom.current = { kind: "place", rect: r };
      if (ctrl.send({ type: "place", slot })) setSent(true); else ownFrom.current = null;
    },
    discard: (r) => {
      if (!canDiscard) return;
      if (r) ownFrom.current = { kind: "discard", rect: r };
      if (ctrl.send({ type: "discard" })) setSent(true); else ownFrom.current = null;
    },
  };

  // Keyboard: D deck, F take discard, X discard drawn card, 1-9/0 slots.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === "d") act.current.draw("deck");
      else if (k === "f") act.current.draw("discard");
      else if (k === "x") act.current.discard();
      else { const i = SLOT_KEYS.indexOf(k); if (i >= 0) act.current.place(i); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragRef.current;
    if (g && d) g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h / 2}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);
  const startDrag = (kind: DragKind, ev: PointerEvent) => {
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    if (kind === "held" ? !canPlace : !canDraw || (kind === "deck" && !deckOk)) return;
    const el = ev.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const value = kind === "held" ? v!.drawn?.card ?? null : kind === "discard" ? v!.discardTop : null;
    dragRef.current = { kind, x0: ev.clientX, y0: ev.clientY, started: false, w: r.width, h: r.height, value, hover: null };
    posRef.current = { x: ev.clientX, y: ev.clientY };
    const setHover = (x: number, y: number) => {
      const d = dragRef.current; if (!d) return;
      const t = document.elementFromPoint(x, y);
      const sel = d.kind === "held" ? "[data-myslot], .f0-discard" : ".f0-mine";
      const target = t?.closest(sel) ?? null;
      if (d.hover !== target) { d.hover?.classList.remove("f0-hover"); target?.classList.add("f0-hover"); d.hover = target; }
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) { d.started = true; setDrag({ kind: d.kind, value: d.value, w: d.w, h: d.h }); }
      if (d.started) { placeGhost(); setHover(e.clientX, e.clientY); }
    };
    const finish = (e: PointerEvent | null) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      const d = dragRef.current; dragRef.current = null;
      if (!d) return;
      d.hover?.classList.remove("f0-hover");
      if (!d.started) return;
      suppressClick.current = Date.now();
      setDrag(null);
      if (!e) return;
      const rect: R = { left: e.clientX - d.w / 2, top: e.clientY - d.h / 2, width: d.w, height: d.h };
      const t = document.elementFromPoint(e.clientX, e.clientY);
      if (d.kind === "held") {
        const slotEl = t?.closest<HTMLElement>("[data-myslot]");
        if (slotEl) act.current.place(Number(slotEl.dataset.myslot), rect);
        else if (t?.closest(".f0-discard")) act.current.discard(rect);
      } else if (t?.closest(".f0-mine")) act.current.draw(d.kind, rect);
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  const clickOk = () => Date.now() - suppressClick.current > 120;

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="f0 f0-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const maxCard = deckSizeFor(v.numPlayers);
  const myFrame = meView?.frame ?? null;
  const pre = myFrame ? prefixLength(myFrame) : 0;
  const order: number[] = [];
  for (let k = me === null ? 0 : 1; k < v.numPlayers; k++) order.push(((me ?? 0) + k) % v.numPlayers);
  const turnName = v.phase === "play" ? nameOf(v.turn) : "";
  const drawnVal = v.drawn?.card ?? null;

  let prompt: string;
  if (v.phase !== "play") prompt = v.phase === "roundEnd" ? "Round over" : "Game over";
  else if (me !== null && v.turn === me) {
    if (v.step === "draw") prompt = "Your turn: take a card from the deck or the discard pile.";
    else if (fromDeck) prompt = `You drew the ${drawnVal}. Choose a slot to replace, or discard it.`;
    else prompt = `You took the ${drawnVal} from the discard pile. Choose a slot to replace.`;
  } else prompt = v.step === "draw" ? `${turnName} is choosing where to draw from…` : `${turnName} is choosing a slot…`;

  const hidTop = hid.has("discard");
  const recent = v.recentDiscards;
  const mainDiscard = hidTop ? recent[recent.length - 2] : recent[recent.length - 1];
  const strip = recent.slice(0, hidTop ? -2 : -1).slice(-5);
  const totalsBySeat: Record<number, number> = {};
  v.seats.forEach((s) => { totalsBySeat[s.seat] = s.total; });

  return (
    <MaxCardCtx.Provider value={maxCard}>
      <div class={`f0 f0-page f0-table ${myTurn ? "my-turn" : ""}`} ref={rootRef} data-phase={v.phase}>
        <header class="f0-head">
          <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
          <Logo height={24} />
          <div class="f0-round" aria-live="polite" data-testid="round-info">Round {v.round + 1}<span class="f0-lg"> · first to {v.targetScore}</span></div>
          {ctrl.botLevel && <label class="f0-botlevel" title={ctrl.setLevel ? "Bot difficulty (applies to every bot's next move)" : "Bot difficulty"}>
            <span>Bots</span>
            {ctrl.setLevel
              ? <select aria-label="Bot difficulty" value={ctrl.botLevel} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{(["easy", "normal", "hard"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
              : <b aria-label="Bot difficulty">{LEVEL_LABEL[ctrl.botLevel]}</b>}
          </label>}
        </header>

        <div class="f0-wall">
          <div class="f0-opps">
            {order.map((s) => <Opponent key={s} v={v} seat={s} info={names[s]} hid={hid} nameOf={nameOf} />)}
          </div>

          <div class="f0-centre">
            <div class="f0-piles">
              <div class="f0-pile">
                <button
                  class={`f0-deck ${canDraw && deckOk ? "target" : ""}`} key={`deck${pulse}`} data-k="deck" data-testid="deck"
                  disabled={!(canDraw && deckOk)} aria-label={`Draw from the deck, ${v.deckSize} cards left`}
                  onPointerDown={(e) => startDrag("deck", e)} onClick={() => { if (clickOk()) act.current.draw("deck"); }}
                  style={pulse ? { animation: "f0-shuffle .8s" } : undefined}
                >
                  <span class="f0-stack s3" /><span class="f0-stack s2" />
                  <span class="f0-well"><Tile v={v.deckSize > 0 ? null : undefined} class={v.deckSize > 0 ? "" : "empty"} /></span>
                </button>
                <span class="f0-cap" data-testid="deck-count">Deck · {v.deckSize}</span>
              </div>
              <div class="f0-pile">
                <div class="f0-disc-row">
                  <button
                    class={`f0-discard ${canDraw || canDiscard ? "target" : ""}`} data-k="discard" data-testid="discard"
                    disabled={!(canDraw || canDiscard)} aria-label={canDiscard ? "Discard the drawn card" : "Take the top discard"}
                    onPointerDown={(e) => { if (canDraw) startDrag("discard", e); }}
                    onClick={() => { if (!clickOk()) return; if (canDraw) act.current.draw("discard"); else act.current.discard(); }}
                  >
                    <span class="f0-well">{mainDiscard !== undefined ? <Tile v={mainDiscard} /> : <Tile v={undefined} class="empty" />}</span>
                  </button>
                  <div class="f0-recent" aria-hidden="true">{strip.slice().reverse().map((c, i) => <span key={c} class="f0-rc" style={{ opacity: 1 - i * 0.14 }}><Tile v={c} /></span>)}</div>
                </div>
                <span class="f0-cap">Discard · {v.discardCount}</span>
              </div>
            </div>
            <div class="f0-last" aria-live="polite" data-testid="last-move">{lastMove}</div>
          </div>

          <div class="f0-mine">
            {me !== null && meView ? (
              <>
                <div class="f0-strip">
                  <div
                    class={`f0-held ${canPlace ? "mine-held" : ""}`} data-k={`held:${me}`} data-testid="held"
                    onPointerDown={(e) => { if (canPlace) startDrag("held", e); }}
                    style={{ opacity: drag?.kind === "held" ? 0.35 : 1 }}
                  >
                    {v.drawn && v.turn === me && !hid.has(`held:${me}`) ? <Tile v={drawnVal} /> : <span class="f0-held-ph">your card</span>}
                  </div>
                  <div class="f0-prompt">
                    <p class={`f0-prompt-t ${myTurn ? "me" : ""}`} role="status" data-testid="prompt">{prompt}</p>
                    <button class="btn small f0-discard-btn" style={{ visibility: canDiscard ? "visible" : "hidden" }} disabled={!canDiscard} onClick={() => act.current.discard()}>Discard it</button>
                  </div>
                </div>
                <div class="f0-mylabel">
                  <span class={`f0-me-name ${v.phase === "play" && v.turn === me ? "turn" : ""}`}>{nameOf(me, false)} <small>(you)</small> · <b>{meView.total}</b> pts</span>
                  <span class="f0-dir" aria-hidden="true">low <i>→</i> high</span>
                  <span class="f0-inorder" data-testid="inorder">{pre} in order{v.phase === "play" ? ` · ${pre * PREFIX_POINTS} pts` : ""}</span>
                </div>
                <div class="f0-frame" role="group" aria-label="Your frame, lowest to highest">
                  {(myFrame ?? []).map((c, i) => (
                    <div key={i} class={`f0-cell ${i < pre ? "ord" : ""}`}>
                      <button
                        class={`f0-slot ${canPlace ? "target" : ""}`} data-myslot={i} disabled={!canPlace} data-testid={`slot-${i}`}
                        aria-label={`Slot ${i + 1}: card ${c}${i < pre ? ", in order" : ""}${canPlace ? ". Replace it" : ""}`}
                        onClick={() => { if (clickOk()) act.current.place(i); }}
                      >
                        <span class={`f0-well ${hid.has(`slot:${me}:${i}`) ? "f0-hid" : ""}`} data-k={`slot:${me}:${i}`}><Tile v={c} pub={pubMine[i] && v.phase === "play"} /></span>
                      </button>
                      <span class="f0-plate">{i + 1}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p class="f0-prompt-t" role="status">{prompt}</p>
                <Spectating ctrl={ctrl} totals={totalsBySeat} />
              </>
            )}
          </div>
        </div>

        {banner !== null && <div class="f0-banner" aria-live="assertive"><div class="f0-banner-in"><b>Frame-0!</b><span>{nameOf(banner)} {banner === me ? "completed" : "completed"} all ten frames</span></div></div>}
        {createPortal(<Flyers list={flyers} />, document.body)}
        {drag && createPortal(<div ref={ghostRef} class="f0-ghost" style={{ width: drag.w, height: drag.h }}><MaxCardCtx.Provider value={maxCard}><Tile v={drag.value} /></MaxCardCtx.Provider></div>, document.body)}
        {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
        {ctrl.lastError && <div class="f0-toast" role="alert">{ctrl.lastError}</div>}
        {!ctrl.connected && ctrl.kind === "online" && <div class="f0-toast warn" role="status">Reconnecting…</div>}

        {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} ev={lastEnd} nameOf={nameOf} />}
        {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
      </div>
    </MaxCardCtx.Provider>
  );
}

function Opponent({ v, seat, info, hid, nameOf }: { v: PlayerView; seat: number; info?: { kind: string; connected: boolean; botLevel?: BotLevel; status?: string }; hid: Set<string>; nameOf: (s: number, y?: boolean) => string }) {
  const sv = v.seats[seat];
  const turn = v.phase === "play" && v.turn === seat;
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const held = v.drawn && v.turn === seat && !hid.has(`held:${seat}`);
  const revealed = sv.frame !== null;
  const pre = sv.frame ? prefixLength(sv.frame) : 0;
  return (
    <div class={`f0-opp ${turn ? "turn" : ""} ${v.roundWinner === seat ? "winner" : ""}`} data-testid={`opp-${seat}`}>
      <div class="f0-opp-head">
        <div class="f0-opp-text">
          <span class="f0-opp-name"><span class="f0-turn-dot" aria-hidden="true" />{nameOf(seat, false)}</span>
          <span class="f0-opp-sub">
            <b>{sv.total}</b> pts
            {isBot && <span class="f0-badge">bot{info?.botLevel ? <span class="f0-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
            {away && <span class="f0-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
          </span>
        </div>
        <div class="f0-held sm" data-k={`held:${seat}`}>{held ? <Tile v={v.drawn!.from === "discard" ? v.drawn!.card : null} /> : null}</div>
      </div>
      <div class="f0-mini" role="group" aria-label={`${nameOf(seat, false)}'s frame`}>
        {Array.from({ length: RACK_SIZE }, (_, i) => {
          const val = sv.frame ? sv.frame[i] : sv.slots?.[i]?.known ?? null;
          return (
            <div key={i} class={`f0-mslot ${revealed && i < pre ? "ord" : ""}`}>
              <span class={`f0-well ${hid.has(`slot:${seat}:${i}`) ? "f0-hid" : ""}`} data-k={`slot:${seat}:${i}`}><Tile v={val} pub={!revealed && val !== null} /></span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
