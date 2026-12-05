import { LevelSelect } from "../../../shared/SeatLevels";
import {
  ANIM_MS, FRAME_0_SCORE, RACK_SIZE, PREFIX_POINTS, canDrawDeck, deckSizeFor, prefixLength, runBonus,
  type BotLevel, type GameEvent, type PlayerView, type SeatView,
} from "@cgo/frame-0-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { SegFlyer, liftRect, prefersReducedMotion, sameShape, toR, validR, type Flying, type FlySpec, type R, type Seg } from "../anim";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Logo, MaxCardCtx, Tile } from "./Card";
import { Rack, runSpan } from "./Rack";
import { Presence, Spectating } from "./Presence";
import { GameOver, RoundResults } from "./Results";

type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;
const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };
import { RUN_BONUS } from "@cgo/frame-0-engine";
const runBonusFor = (len: number): number => RUN_BONUS.find(([m]) => len >= m)?.[1] ?? 0;
const SLOT_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

interface Group { flyers: FlySpec[]; hide: string[]; gap?: string; wait?: number; banner?: number; pulse?: boolean; hl?: string }
type Pending = { slot: number | null; rect: R };
type Pile = "deck" | "discard";
interface DragSt { pile: Pile; held: boolean; value: number | null; w: number; h: number; hs: number | null; hd: boolean; settled: boolean }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const [rr] = useRerender();
  const rootRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const shownRef = useRef<PlayerView | null>(null);
  const busy = useRef(false);
  const [animating, setAnimating] = useState(false);
  const [sent, setSent] = useState(false);
  const [hid, setHid] = useState<Set<string>>(new Set());
  /** Slots drawn as an empty gap while a card is being swapped in a flight. */
  const [gapSet, setGapSet] = useState<Set<string>>(new Set());
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [banner, setBanner] = useState<number | null>(null);
  const [pulse, setPulse] = useState(0);
  const [lastMove, setLastMove] = useState("");
  const [lastEnd, setLastEnd] = useState<RoundEnd | null>(null);
  const [hl, setHl] = useState<Set<string>>(new Set());
  /** A drop made before the draw was acknowledged: sent as soon as the view shows the place step. */
  const pending = useRef<Pending | null>(null);
  /** True while a card drawn by dragging from a pile is in my hand (its draw flight is skipped). */
  const dragDraw = useRef(false);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null | ((p: DragSt | null) => DragSt | null)) => {
    const n = typeof d === "function" ? d(dragSt.current) : d;
    dragSt.current = n;
    setDragState(n);
  };
  /** The card returning to its pile after a cancelled drag keeps the resting card hidden. */
  const [retLock, setRetLock] = useState(false);
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const offRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ pile: Pile; held: boolean; x0: number; y0: number; started: boolean } | null>(null);
  const suppressClick = useRef(0);
  /** Where my own drag-drop released the card, so the flight starts there. */
  const ownFrom = useRef<{ kind: "place" | "discard"; rect: R } | null>(null);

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
      case "reshuffle": return "The discard pile was turned over to form a new deck";
      case "pass": return `${who(e.seat)} kept playing`;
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
  /** A rack slot's untransformed box, measured from its offsets so hover lifts never skew a landing. */
  const slotRectOf = (root: HTMLElement, seat: number, slot: number): R | null => {
    const stack = root.querySelector<HTMLElement>(`[data-stack="${seat}"]`);
    const el = root.querySelector<HTMLElement>(`[data-k="slot:${seat}:${slot}"]`);
    if (!stack || !el) return null;
    const s = stack.getBoundingClientRect();
    return { left: s.left + el.offsetLeft, top: s.top + el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
  };

  const setF = (l: Flying[]) => { flyersRef.current = l; setFlyers(l); };
  const fly = (spec: FlySpec): Promise<void> => new Promise<void>((res) => {
    const id = ++flyId.current;
    doneRef.current.set(id, res);
    setF([...flyersRef.current, { ...spec, id, idx: 0 }]);
  });
  const segDone = (id: number) => {
    const l = flyersRef.current;
    const f = l.find((x) => x.id === id);
    if (!f) return;
    if (f.idx + 1 < f.segs.length) setF(l.map((x) => (x === f ? { ...f, idx: f.idx + 1 } : x)));
    else {
      setF(l.filter((x) => x !== f));
      const d = doneRef.current.get(id);
      doneRef.current.delete(id);
      d?.();
    }
  };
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
        if (validR(a) && validR(b)) plan.push({ flyers: Array.from({ length: 6 }, (_, i) => ({ value: null, segs: [{ from: a, to: b, layer: "top" as const, dur: 420, delay: i * 65, arc: 40 + (i % 3) * 14 }] })), hide: [], pulse: true });
        else plan.push({ flyers: [], hide: [], wait: ANIM_MS.reshuffle });
      } else if (e.type === "draw") {
        if (e.seat === me && dragDraw.current) continue;
        const pile = rect(e.from === "deck" ? "deck" : "discard");
        if (!validR(pile)) continue;
        const value = e.from === "discard" ? e.card ?? null : e.seat === me ? view.drawn?.card ?? null : null;
        plan.push({ flyers: [{ value, segs: [{ from: pile, to: liftRect(pile), layer: "top", dur: ANIM_MS.draw - 150, flip: e.from === "deck" && e.seat === me && value !== null }] }], hide: ["lift"] });
      } else if (e.type === "place") {
        const slotK = `slot:${e.seat}:${e.slot}`;
        const own = e.seat === me && ownFrom.current?.kind === "place" ? ownFrom.current.rect : null;
        if (e.seat === me) ownFrom.current = null;
        const pile = rect(e.fromDiscard ? "discard" : "deck");
        const slot = slotRectOf(root, e.seat, e.slot), disc = rect("discard");
        const start = own ?? (validR(pile) ? liftRect(pile) : null);
        const placed = e.card ?? (e.seat === me ? view.seats[me]?.frame?.[e.slot] ?? null : null);
        const sh = e.seat === me ? "me" : "mini";
        // The cards keep the look of the real rack tiles at both ends (in-order gold, running points).
        const oldF = shownRef.current?.seats[e.seat]?.frame ?? null, newF = view.seats[e.seat]?.frame ?? null;
        const decoOf = (f: readonly number[] | null | undefined) => (f && e.seat === me && e.slot < prefixLength(f) ? { ord: true, pts: (e.slot + 1) * PREFIX_POINTS } : undefined);
        const fl: FlySpec[] = [];
        const hide: string[] = [];
        // Phase 1: the incoming card flies in small and on top, hovering over the slot; phase 2 it grows into the slot.
        const inDur = own ? 130 : 300;
        if (validR(slot) && validR(disc)) {
          // The replaced card stays put (in its own layer, under its neighbours) until the incoming card is almost there, then leaves for the discard pile.
          fl.push({ value: e.replaced, deco: decoOf(oldF), segs: [
            { from: slot, to: slot, layer: { seat: e.seat, slot: e.slot }, dur: Math.max(40, inDur - 40), rest: sh },
            { from: slot, to: disc, layer: "top", dur: 330, arc: 8, fade: !sameShape(slot, disc), lift: true },
          ] });
          hide.push("discard");
        }
        if (validR(slot) && validR(start)) {
          const k = slot.width >= start.width ? 1 : Math.max(0.5, (1.8 * slot.width) / start.width);
          const hw = start.width * k, hh = start.height * k;
          const hov: R = { left: slot.left + (slot.width - hw) / 2, top: slot.top + (slot.height - hh) / 2, width: hw, height: hh };
          const segs: Seg[] = [
            { from: start, to: hov, layer: "top", dur: inDur, arc: own ? 0 : 18, fade: !sameShape(start, hov), ease: own ? "cubic-bezier(.2,.7,.3,1)" : "cubic-bezier(.35,.1,.55,1)" },
            { from: hov, to: slot, layer: "top", dur: 130, ease: "cubic-bezier(.2,.7,.3,1)", land: sh },
          ];
          fl.push({ value: placed, deco: decoOf(newF), reveal: slotK, segs });
        }
        if (fl.length) { plan.push({ flyers: fl, hide: [...hide, slotK], gap: slotK, hl: slotK }); }
      } else if (e.type === "discardDrawn") {
        const own = e.seat === me && ownFrom.current?.kind === "discard" ? ownFrom.current.rect : null;
        if (e.seat === me) ownFrom.current = null;
        const pile = rect("deck"), disc = rect("discard");
        const start = own ?? (validR(pile) ? liftRect(pile) : null);
        if (validR(start) && validR(disc)) plan.push({ flyers: [{ value: e.card, segs: [{ from: start, to: disc, layer: "top", dur: own ? 140 : ANIM_MS.discardDrawn - 150, flip: e.seat !== me }] }], hide: ["discard"] });
      } else if (e.type === "roundStart") {
        const deck = rect("deck"), disc = rect("discard");
        if (!validR(deck)) continue;
        const n = view.numPlayers, total = n * RACK_SIZE, stagger = Math.min(55, 800 / total);
        const fl: FlySpec[] = [];
        const hide: string[] = ["discard"];
        let idx = 0;
        for (let slot = 0; slot < RACK_SIZE; slot++) {
          for (let k = 0; k < n; k++, idx++) {
            const seat = (e.startSeat + k) % n;
            const key = `slot:${seat}:${slot}`;
            const to = slotRectOf(root, seat, slot);
            hide.push(key);
            if (!validR(to)) continue;
            const dx = deck.left - to.left, dy = deck.top - to.top, len = Math.hypot(dx, dy) || 1, back = Math.min(len * 0.45, to.width * 0.45);
            const mid: R = { ...to, left: to.left + (dx / len) * back, top: to.top + (dy / len) * back };
            const lay = { seat, slot };
            fl.push({ value: seat === me ? view.seats[me]?.frame?.[slot] ?? null : null, reveal: key, segs: [
              { from: deck, to: mid, layer: "top", dur: 170, delay: idx * stagger, fade: !sameShape(deck, to), ease: "cubic-bezier(.35,.1,.55,1)" },
              { from: mid, to, layer: lay, dur: 110, ease: "cubic-bezier(.2,.7,.3,1)" },
            ] });
          }
        }
        if (validR(disc)) fl.push({ value: e.discardTop, reveal: "discard", segs: [{ from: deck, to: disc, layer: "top", dur: 300, delay: total * stagger + 100, flip: true }] });
        plan.push({ flyers: fl, hide });
      } else if (e.type === "pass") {
        plan.push({ flyers: [], hide: [], wait: ANIM_MS.pass });
      } else if (e.type === "frame0") {
        plan.push({ flyers: [], hide: [], banner: e.seat, wait: ANIM_MS.frame0 });
      }
    }
    return plan;
  };

  const runGroup = async (g: Group) => {
    if (g.banner !== undefined) setBanner(g.banner);
    if (g.pulse) setPulse((p) => p + 1);
    if (g.gap) { const k = g.gap; setGapSet((h) => new Set(h).add(k)); }
    await Promise.all([...g.flyers.map((f) => fly(f).then(() => {
      const r = f.reveal;
      if (r) { setHid((h) => { const n = new Set(h); n.delete(r); return n; }); setGapSet((h) => { const n = new Set(h); n.delete(r); return n; }); }
    })), g.wait ? sleep(g.wait) : Promise.resolve()]);
    if (g.gap) { const k = g.gap; setGapSet((h) => { const n = new Set(h); n.delete(k); return n; }); }
    if (g.banner !== undefined) setBanner(null);
    if (g.hide.length) setHid((h) => { const n = new Set(h); g.hide.forEach((k) => n.delete(k)); return n; });
    if (g.hl) {
      const k = g.hl;
      setHl((h) => new Set(h).add(k));
      setTimeout(() => setHl((h) => { const n = new Set(h); n.delete(k); return n; }), 1200);
    }
  };

  // Pump the controller's update queue, animating each update in turn.
  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (ctrl.queue.length) {
        let dealEv: GameEvent | undefined;
        if (shownRef.current === null && ctrl.queue.length > 1) {
          // Nothing shown yet: jump to the latest view, but never lose a deal that came with a skipped update.
          const dropped = ctrl.queue.splice(0, ctrl.queue.length - 1);
          for (const d of dropped) { const r = d.events.find((x) => x.type === "roundStart"); if (r) dealEv = r; }
        }
        const u = ctrl.queue.shift()!;
        if (dealEv && !u.events.some((x) => x.type === "roundStart") && u.view.phase === "play" && u.view.turnsThisRound === 0) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        if (!old && u.view.phase === "play" && u.view.turnsThisRound === 0 && u.view.step === "draw" && u.view.drawn === null && !u.events.some((x) => x.type === "roundStart")) {
          // A fresh round seen for the first time (joined or resynced without its roundStart): deal it anyway.
          u.events = [{ type: "roundStart", round: u.view.round, startSeat: u.view.turn, discardTop: u.view.discardTop as number, deckSize: u.view.deckSize }, ...u.events];
        }
        const root = rootRef.current;
        const me = u.view.viewer;
        for (const e of u.events) {
          const t = describe(e, u.view);
          if (t && e.type !== "roundEnd") setLastMove(t);
          if (e.type === "roundEnd") setLastEnd(e);
        }
        let root2 = root;
        const firstDeal = !old && u.events.some((e) => e.type === "roundStart") && !prefersReducedMotion() && document.visibilityState === "visible" && ctrl.queue.length === 0;
        if (firstDeal) {
          // Render the table with its racks hidden, then deal into it.
          const hideAll = new Set<string>(["discard"]);
          for (let sd = 0; sd < u.view.numPlayers; sd++) for (let sl = 0; sl < RACK_SIZE; sl++) hideAll.add(`slot:${sd}:${sl}`);
          shownRef.current = u.view;
          setAnimating(true);
          setHid(hideAll);
          setShown(u.view);
          await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          root2 = rootRef.current;
        }
        const animate = (!!old || firstDeal) && !!root2 && !prefersReducedMotion() && u.events.length > 0 && ctrl.queue.length < 4 && document.visibilityState === "visible";
        const plan = animate ? buildPlan(root2!, u.events, u.view) : [];
        if (u.events.some((e) => e.type === "draw" && e.seat === me)) dragDraw.current = false;
        if (u.events.some((e) => (e.type === "place" || e.type === "discardDrawn") && e.seat === me)) { ownFrom.current = null; if (dragSt.current?.settled) setDrag(null); }
        shownRef.current = u.view;
        setSent(false);
        if (!plan.length) { setHid(new Set()); setShown(u.view); continue; }
        setAnimating(true);
        setHid(new Set(plan.flatMap((g) => g.hide)));
        setShown(u.view);
        try { for (const g of plan) await runGroup(g); } catch (err) { console.error("animation failed", err); }
        setHid(new Set());
        setGapSet(new Set());
        setF([]);
        doneRef.current.forEach((r) => r());
        doneRef.current.clear();
        setAnimating(false);
      }
    } finally { busy.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, describe]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => { if (ctrl.lastError) { setSent(false); if (dragSt.current?.settled) setDrag(null); } }, [ctrl.lastError, tick]);
  // A settled (dropped, not yet acknowledged) card never lingers.
  useEffect(() => {
    if (!drag?.settled) return;
    const t = setTimeout(() => { if (dragSt.current?.settled) { setDrag(null); pending.current = null; } }, 6000);
    return () => clearTimeout(t);
  }, [drag?.settled]);

  // ---------------------------------------------------------------- derived state
  const v = shown;
  const me = v?.viewer ?? null;
  const meView: SeatView | null = v && me !== null ? v.seats[me] : null;
  const myFrame0 = meView?.frame ?? null;
  const pre = myFrame0 ? prefixLength(myFrame0) : 0;
  const ordered = pre === RACK_SIZE;
  const run = runSpan(myFrame0);
  const bonus = ordered && myFrame0 ? runBonus(myFrame0) : 0;
  const myTurn = !!v && me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const canDraw = myTurn && v!.step === "draw";
  const canPlace = myTurn && v!.step === "place" && v!.drawn?.card != null;
  const fromDeck = v?.drawn?.from === "deck";
  const canDiscard = canPlace && fromDeck;
  const canCall = myTurn && ((v!.step === "call") || (v!.step === "draw" && ordered));
  const canPass = myTurn && v!.step === "call";
  const deckOk = !!v && canDrawDeck(v.deckSize, v.discardCount);

  const act = useRef({
    draw: (_f: "deck" | "discard"): boolean => false, place: (_s: number, _r?: R) => {}, discard: (_r?: R) => {}, call: () => {}, pass: () => {},
  });
  act.current = {
    draw: (from) => {
      if (!canDraw || (from === "deck" && !deckOk)) return false;
      if (ctrl.send({ type: "draw", from })) { setSent(true); return true; }
      return false;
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
    call: () => { if (canCall && ctrl.send({ type: "call" })) setSent(true); },
    pass: () => { if (canPass && ctrl.send({ type: "pass" })) setSent(true); },
  };

  // Keyboard: D deck, F take discard, X discard drawn card, 1-9/0 slots, Enter call Frame-0, K keep playing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === "enter") { if (!(t && t.tagName === "BUTTON")) act.current.call(); }
      else if (k === "k") act.current.pass();
      else if (k === "d") act.current.draw("deck");
      else if (k === "f") act.current.draw("discard");
      else if (k === "x") act.current.discard();
      else { const i = SLOT_KEYS.indexOf(k); if (i >= 0) act.current.place(i); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A drop that arrived before the draw was acknowledged: send it once it can be placed (never resent on errors).
  useEffect(() => {
    const p = pending.current;
    if (!p || !v) return;
    if (ctrl.lastError || v.phase !== "play" || v.turn !== me) { pending.current = null; return; }
    if (canPlace) {
      pending.current = null;
      if (p.slot === null) act.current.discard(p.rect); else act.current.place(p.slot, p.rect);
    }
  });

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current;
    if (!g) return;
    if (dragSt.current?.hd) {
      const el = rootRef.current?.querySelector<HTMLElement>('[data-k="discard"]');
      if (el) { const r = el.getBoundingClientRect(); g.style.transform = `translate(${r.left}px,${r.top}px)`; return; }
    }
    g.style.transform = `translate(${posRef.current.x - offRef.current.x}px,${posRef.current.y - offRef.current.y}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const startDrag = (pile: Pile, held: boolean, ev: PointerEvent) => {
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const pr = toR(el.getBoundingClientRect());
    const origin = held ? liftRect(pr) : pr;
    const value = held ? v!.drawn?.card ?? null : pile === "discard" ? v!.discardTop : null;
    dragRef.current = { pile, held, x0: ev.clientX, y0: ev.clientY, started: false };
    offRef.current = { x: ev.clientX - origin.left, y: ev.clientY - origin.top };
    posRef.current = { x: ev.clientX, y: ev.clientY };
    const hover = (x: number, y: number) => {
      const cur = dragSt.current; if (!cur || cur.settled) return;
      const t = document.elementFromPoint(x, y);
      const slotEl = t?.closest<HTMLElement>("[data-myslot]");
      const hs = slotEl ? Number(slotEl.dataset.myslot) : null;
      let hd = false;
      if (hs === null && cur.pile === "deck") {
        const dEl = rootRef.current?.querySelector<HTMLElement>('[data-k="discard"]');
        if (dEl) { const dr = dEl.getBoundingClientRect(); hd = x >= dr.left - 26 && x <= dr.right + 26 && y >= dr.top - 26 && y <= dr.bottom + 26; }
      }
      if (hs !== cur.hs || hd !== cur.hd) setDrag({ ...cur, hs, hd });
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) {
        d.started = true;
        if (!d.held) {
          dragDraw.current = true;
          if (!act.current.draw(d.pile)) { dragDraw.current = false; dragRef.current = null; return; }
        }
        setDrag({ pile: d.pile, held: d.held, value, w: pr.width, h: pr.height, hs: null, hd: false, settled: false });
      }
      if (d.started) { placeGhost(); hover(e.clientX, e.clientY); }
    };
    const finish = (e: PointerEvent | null) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      const d = dragRef.current; dragRef.current = null;
      const st = dragSt.current;
      if (!d || !d.started || !st) return;
      suppressClick.current = Date.now();
      const root = rootRef.current;
      const gEl = ghostRef.current;
      const rect: R = gEl ? toR(gEl.getBoundingClientRect()) : { left: posRef.current.x - offRef.current.x, top: posRef.current.y - offRef.current.y, width: st.w, height: st.h };
      if (e && st.hs !== null) {
        setDrag({ ...st, settled: true });
        if (d.held) act.current.place(st.hs, rect); else pending.current = { slot: st.hs, rect };
      } else if (e && st.hd) {
        setDrag({ ...st, settled: true });
        if (d.held) act.current.discard(rect); else pending.current = { slot: null, rect };
      } else {
        // Not dropped on a target: the card flies back to rest on its pile.
        const pr2 = root ? rectOf(root, d.pile) : null;
        const val = d.held ? st.value : (shownRef.current?.drawn?.card ?? st.value);
        setDrag(null);
        if (validR(pr2) && !prefersReducedMotion()) {
          setRetLock(true);
          void fly({ value: val, segs: [{ from: rect, to: liftRect(pr2), layer: "top", dur: 240 }] }).then(() => setRetLock(false));
        }
      }
      rr();
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  const pileDown = (pile: Pile, e: PointerEvent) => {
    if (!v) return;
    if (canPlace && v.drawn?.from === pile) startDrag(pile, true, e);
    else if (canDraw && (pile === "discard" || deckOk)) startDrag(pile, false, e);
  };
  const clickOk = () => Date.now() - suppressClick.current > 120;

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="f0 f0-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const maxCard = deckSizeFor(v.numPlayers);
  const myFrame = myFrame0;
  const ptsNow = pre * PREFIX_POINTS; // what you'd score if someone else ended the round now (no bonus unless you call)
  const order: number[] = [];
  for (let k = me === null ? 0 : 1; k < v.numPlayers; k++) order.push(((me ?? 0) + k) % v.numPlayers);
  const turnName = v.phase === "play" ? nameOf(v.turn) : "";
  const drawnVal = v.drawn?.card ?? null;

  let prompt: string;
  if (v.phase !== "play") prompt = v.phase === "roundEnd" ? "Round over" : "Game over";
  else if (me !== null && v.turn === me) {
    if (v.step === "call") prompt = bonus ? `Your frame is in order! Call now for ${FRAME_0_SCORE} + ${bonus} run bonus, or keep playing to build a longer run.` : "Your frame is in order! Call Frame-0 to end the round, or keep playing.";
    else if (v.step === "draw") prompt = ordered ? (bonus ? `Your frame is in order! Call now for ${FRAME_0_SCORE} + ${bonus} run bonus, or draw to build a longer run.` : "Your frame is in order! Call Frame-0, or draw to keep playing.") : "Your turn: tap or drag the deck or the discard.";
    else if (fromDeck) prompt = `You drew the ${drawnVal}. Drag it to a slot, or onto the discard pile to discard it (or tap one).`;
    else prompt = `You took the ${drawnVal}. Drag it to a slot, or tap a slot.`;
  } else if (v.step === "call") prompt = `${turnName} is deciding…`;
  else prompt = v.step === "draw" ? `${turnName} is choosing where to draw from…` : `${turnName} is choosing a slot…`;

  const hidTop = hid.has("discard");
  const recent = v.recentDiscards;
  const mainDiscard = hidTop ? recent[recent.length - 2] : recent[recent.length - 1];
  const earlier = recent.slice(0, hidTop ? -2 : -1).slice(-4).reverse();
  const totalsBySeat: Record<number, number> = {};
  v.seats.forEach((s) => { totalsBySeat[s.seat] = s.total; });
  const pileOk = (kind: Pile) => canDraw && (kind === "discard" || deckOk);
  const ghostVal = !drag ? null : drag.held ? drag.value : v.drawn && v.turn === me ? v.drawn.card : drag.pile === "discard" ? drag.value : null;
  const hideLift = hid.has("lift") || !!drag || retLock;
  const dropReady = !!drag && drag.pile === "deck";
  const lift = (pile: Pile) => {
    if (!v.drawn || v.drawn.from !== pile || hideLift) return null;
    const mine = me !== null && v.turn === me && v.drawn.card !== null;
    return <span class={`f0-lift ${mine && canPlace ? "mine" : ""}`} data-k="lift"><Tile v={v.drawn.card} /></span>;
  };

  // Flights drawn inside a rack's own stacking context, plus the hovering card.
  const rackNodes = (seat: number): ComponentChildren[] => flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg && seg.layer !== "top" && seg.layer.seat === seat ? [<SegFlyer key={`${f.id}:${f.idx}`} value={f.value} deco={f.deco} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg && seg.layer === "top" ? [<SegFlyer key={`${f.id}:${f.idx}`} value={f.value} deco={f.deco} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const myExtra = me !== null ? rackNodes(me) : [];
  // The slot a dragged card hovers over shows a gap (its card is hidden); the card itself stays small, on top, at the pointer.
  const gap = new Set(gapSet);
  if (drag && drag.hs !== null && me !== null) gap.add(`slot:${me}:${drag.hs}`);

  return (
    <MaxCardCtx.Provider value={maxCard}>
      <div class={`f0 f0-page f0-table ${myTurn ? "my-turn" : ""} ${drag ? "f0-dragging" : ""}`} ref={rootRef} data-phase={v.phase}>
        <header class="f0-head">
          <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
          <Logo height={24} />
          <div class="f0-round" aria-live="polite" data-testid="round-info">Round {v.round + 1}<span class="f0-lg"> · first to {v.targetScore}</span></div>
          {(ctrl.botLevel || ctrl.mixedLevels) && !ctrl.setSeatLevel && <label class="f0-botlevel" title="Bot difficulty">
            <span>Bots</span>
            <b aria-label="Bot difficulty">{ctrl.botLevel ? LEVEL_LABEL[ctrl.botLevel] : "Mixed"}</b>
          </label>}
          {ctrl.setSeatLevel && ctrl.setLevel && <label class="f0-botlevel" title="Set every bot's difficulty (or use the selector on each bot)">
            <span>Bots</span>
            <select aria-label="All bots difficulty" value={ctrl.botLevel ?? "mixed"} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== "mixed") ctrl.setLevel!(v as BotLevel); }}>
              {!ctrl.botLevel && <option value="mixed" disabled>Mixed</option>}
              {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </select>
          </label>}
        </header>

        <div class="f0-wall">
          <div class="f0-opps">
            {order.map((s) => <Opponent key={s} v={v} seat={s} info={names[s]} hid={hid} gap={gap} hl={hl} nameOf={nameOf} extra={rackNodes(s)} onLevel={ctrl.setSeatLevel} />)}
          </div>

          <div class="f0-play">
            <div class="f0-side">
              <div class="f0-pile a-deck">
                <button
                  class={`f0-deck ${pileOk("deck") ? "target" : ""} ${canPlace && v.drawn?.from === "deck" ? "lifted" : ""}`} key={`deck${pulse}`} data-k="deck" data-testid="deck"
                  aria-disabled={!pileOk("deck")} aria-label={`Draw from the deck, ${v.deckSize} cards left`}
                  onPointerDown={(e) => pileDown("deck", e)} onContextMenu={(e) => e.preventDefault()}
                  onClick={() => { if (clickOk()) act.current.draw("deck"); }}
                  style={pulse ? { animation: "f0-shuffle .8s" } : undefined}
                >
                  <span class="f0-stack s3" /><span class="f0-stack s2" />
                  <span class="f0-well"><Tile v={v.deckSize > 0 ? null : undefined} class={v.deckSize > 0 ? "" : "empty"} /></span>
                  {lift("deck")}
                </button>
                <span class="f0-cap" data-testid="deck-count">Deck · {v.deckSize}</span>
              </div>
              <div class="f0-pile a-disc">
                <button
                  class={`f0-discard ${canPlace && v.drawn?.from === "discard" ? "lifted" : ""} ${canDraw || canDiscard ? "target" : ""} ${dropReady ? "f0-drop" : ""} ${drag?.hd ? "f0-hover" : ""}`} data-k="discard" data-testid="discard"
                  aria-disabled={!(canDraw || canDiscard)} aria-label={canDiscard ? "Discard the drawn card" : "Take the top discard"}
                  onPointerDown={(e) => pileDown("discard", e)} onContextMenu={(e) => e.preventDefault()}
                  onClick={() => { if (!clickOk()) return; if (canDraw) act.current.draw("discard"); else act.current.discard(); }}
                >
                  <span class="f0-well">{mainDiscard !== undefined ? <Tile v={mainDiscard} /> : <Tile v={undefined} class="empty" />}</span>
                  {lift("discard")}
                  {dropReady && <span class="f0-droplabel" aria-hidden="true">Discard</span>}
                </button>
                <span class="f0-cap">Discard · {v.discardCount}</span>
              </div>
              <div class="f0-prompt a-prompt">
                <p class={`f0-prompt-t ${myTurn ? "me" : ""}`} role="status" data-testid="prompt">{prompt}</p>
              </div>
              <div class="f0-act a-act">
                <button class="btn primary f0-call" data-testid="call" style={{ visibility: canCall ? "visible" : "hidden" }} disabled={!canCall} onClick={() => act.current.call()}>Call Frame-0!</button>
                <button class="btn f0-keep" data-testid="keep" style={{ visibility: canPass ? "visible" : "hidden" }} disabled={!canPass} onClick={() => act.current.pass()}>Keep playing</button>
              </div>
              <div class="f0-last a-last" aria-live="polite" data-testid="last-move">{lastMove}</div>
              <div class="f0-recent-t a-recent" aria-hidden="true">{earlier.length ? `Earlier discards: ${earlier.join(" · ")}` : ""}</div>
            </div>

            {me !== null && meView ? (
              <div class="f0-rackframe">
                <div class="f0-rf-head">
                  <span class={`f0-me-name ${v.phase === "play" && v.turn === me ? "turn" : ""}`}>{nameOf(me, false)} · {meView.total} total</span>
                  <span class="f0-bigpts" data-testid="inorder"><b>{ptsNow}</b> pts this round{ordered && <small>call: {FRAME_0_SCORE}{bonus > 0 ? ` + ${bonus} run bonus` : ""}</small>}</span>
                </div>
                <div class="f0-rk-cap"><span>▲ high</span>{run && <span class="f0-runchip" data-testid="run-chip">Run of {run.len} · +{runBonusFor(run.len)} if you call</span>}</div>
                <Rack cards={myFrame} seat={me} size="me" pre={pre} showPts plates hid={hid} hl={hl} gap={gap} run={run} extra={myExtra} label="Your rack, lowest slot at the bottom, highest at the top" place={{ enabled: canPlace, onPlace: (i) => { if (clickOk()) act.current.place(i); } }} />
                <div class="f0-rk-cap"><span>▼ low</span></div>
              </div>
            ) : (
              <div class="f0-spec">
                <Spectating ctrl={ctrl} totals={totalsBySeat} />
              </div>
            )}
          </div>
        </div>

        {banner !== null && <div class="f0-banner" aria-live="assertive"><div class="f0-banner-in"><b>Frame-0!</b><span>{nameOf(banner)} completed all ten frames</span></div></div>}
        {createPortal(<MaxCardCtx.Provider value={maxCard}>{topFlyers}</MaxCardCtx.Provider>, document.body)}
        {drag && createPortal(<div ref={ghostRef} class={`f0-ghost ${drag.hd ? "snap" : ""}`} style={{ width: drag.w, height: drag.h }}><MaxCardCtx.Provider value={maxCard}><Tile key={ghostVal === null ? "b" : "f"} v={ghostVal} class={ghostVal !== null && drag.pile === "deck" && !drag.held ? "f0-flipin" : ""} /></MaxCardCtx.Provider></div>, document.body)}
        {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
        {ctrl.lastError && <div class="f0-toast" role="alert">{ctrl.lastError}</div>}
        {!ctrl.connected && ctrl.kind === "online" && <div class="f0-toast warn" role="status">Reconnecting…</div>}

        {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} ev={lastEnd} nameOf={nameOf} />}
        {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
      </div>
    </MaxCardCtx.Provider>
  );
}

function Opponent({ v, seat, info, hid, gap, hl, nameOf, extra, onLevel }: { v: PlayerView; seat: number; info?: { kind: string; connected: boolean; botLevel?: BotLevel; status?: string }; hid: Set<string>; gap: Set<string>; hl: Set<string>; nameOf: (s: number, y?: boolean) => string; extra: ComponentChildren; onLevel?: (seat: number, l: BotLevel) => void }) {
  const sv = v.seats[seat];
  const turn = v.phase === "play" && v.turn === seat;
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const revealed = sv.frame !== null;
  const pre = sv.frame ? prefixLength(sv.frame) : 0;
  const last = sv.roundScores[sv.roundScores.length - 1];
  return (
    <div class={`f0-opp ${turn ? "turn" : ""} ${v.roundWinner === seat ? "winner" : ""}`} data-testid={`opp-${seat}`}>
      <div class="f0-opp-text">
        <span class="f0-opp-name"><span class="f0-turn-dot" aria-hidden="true" />{nameOf(seat, false)}</span>
        <span class="f0-opp-sub">
          <b>{sv.total}</b> pts{revealed && last !== undefined ? <span class="f0-gain"> (+{last})</span> : null}
          {isBot && onLevel && info?.botLevel && <LevelSelect compact value={info.botLevel} label={`${nameOf(seat, false)} difficulty`} onChange={(l) => onLevel(seat, l)} />}
          {isBot && !(onLevel && info?.botLevel) && <span class="f0-badge">bot{info?.botLevel ? <span class="f0-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
          {away && <span class="f0-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        </span>
      </div>
      <Rack cards={sv.frame} seat={seat} size="mini" pre={revealed ? pre : 0} hid={hid} gap={gap} hl={hl} extra={extra} label={`${nameOf(seat, false)}'s rack`} />
    </div>
  );
}
