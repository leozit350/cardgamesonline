import { HAND_LIMIT, MARKET_SIZE, TOKEN_VALUES, GOODS, BONUS_TIERS, ANIM_MS, minSell, type BotLevel, type CardType, type Good, type GameEvent, type PlayerView, type SeatInfo } from "@cgo/bazaar-run-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Face, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { buildPlan, type Group, type Ref, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Bonus, CamelToken, Card, CardBack, CardFace, Coin, Defs, GoodIcon, Logo, META, Seal } from "./Art";
import { EMPTY_SEL, analyze, goodName, type Sel } from "./logic";
import { Presence, Spectating } from "./Presence";
import { GameOver, RoundResults } from "./Results";

type RoundEnd = Extract<GameEvent, { type: "roundEnd" }>;
const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };

/** What is being dragged. */
type Src = { k: "market"; i: number } | { k: "hand"; idx: number[]; lead: number } | { k: "herd" };
interface DragSt { src: Src; face: Face; w: number; h: number; n: number; over: string | null; ok: boolean; why: string; settled: boolean }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

const uniq = (a: number[]) => [...new Set(a)].sort((x, y) => x - y);
const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/** Pre-sale token stacks and bonus piles, shown until the flying tokens leave them. */
interface Hold { st: Partial<Record<Good, number[]>>; bonus: Partial<Record<3 | 4 | 5, number>> }
interface Ctx {
  v: PlayerView;
  hold: Hold | null;
  me: number | null;
  hid: Set<string>;
  dim: Set<string>;
  lag: number[];
  sel: Sel;
  canAct: boolean;
  names: SeatInfo[];
  nameOf: (s: number, you?: boolean) => string;
  drag: DragSt | null;
  hl: Set<string>;
  on: {
    marketDown: (i: number, e: PointerEvent) => void;
    marketClick: (i: number) => void;
    handDown: (i: number, e: PointerEvent) => void;
    handClick: (i: number) => void;
    herdDown: (e: PointerEvent) => void;
    herdClick: () => void;
    stackClick: (g: Good) => void;
  };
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
  const [hold, setHold] = useState<Hold | null>(null);
  const [lag, setLag] = useState<number[]>([0, 0]);
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lastMove, setLastMove] = useState("");
  const [lastEnd, setLastEnd] = useState<RoundEnd | null>(null);
  const [hl, setHl] = useState<Set<string>>(new Set());
  const [sel, setSelState] = useState<Sel>(EMPTY_SEL);
  const selRef = useRef<Sel>(EMPTY_SEL);
  const setSel = (s: Sel) => { selRef.current = s; setSelState(s); };
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const [retDim, setRetDim] = useState<Set<string>>(new Set());
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ src: Src; key: string; x0: number; y0: number; started: boolean; r: R; face: Face; n: number } | null>(null);
  const suppressClick = useRef(0);
  /** Where my own drop released the pieces: flights from those keys start there. */
  const ownFrom = useRef(new Map<string, R>());

  const names = ctrl.seats;
  const nameOf = useCallback((seat: number, you = true) => {
    if (you && seat === shownRef.current?.viewer) return "You";
    return names[seat]?.name ?? `Seat ${seat + 1}`;
  }, [names]);

  const say = (t: string) => {
    setNote(t);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 3800);
  };

  const describe = useCallback((e: GameEvent): string | null => {
    const w = (s: number) => nameOf(s);
    const verb = (s: number, a: string, b: string) => (s === shownRef.current?.viewer ? a : b);
    switch (e.type) {
      case "takeGood": return `${w(e.seat)} ${verb(e.seat, "take", "takes")} ${goodName(e.good)}`;
      case "takeCamels": return `${w(e.seat)} ${verb(e.seat, "take", "takes")} ${e.count} camel${e.count === 1 ? "" : "s"}`;
      case "exchange": {
        const cnt = (a: string[]) => { const m: Record<string, number> = {}; a.forEach((x) => (m[x] = (m[x] ?? 0) + 1)); return Object.entries(m).map(([g, n]) => `${n} ${goodName(g)}`).join(" + "); };
        const give = [...e.gave, ...Array.from({ length: e.giveCamels }, () => "camel")];
        return `${w(e.seat)} ${verb(e.seat, "swap", "swaps")} ${cnt(give)} for ${cnt(e.taken)}`;
      }
      case "sell": return `${w(e.seat)} ${verb(e.seat, "sell", "sells")} ${e.count} ${goodName(e.good)} for ${sum(e.tokens)} points${e.bonusTier ? ` and a bonus token` : ""}`;
      case "roundStart": return `Round ${e.round + 1} begins`;
      default: return null;
    }
  }, [nameOf]);

  // ---------------------------------------------------------------- geometry & flights
  const liveRect = (root: HTMLElement, key: string): R | null => {
    const el = root.querySelector<HTMLElement>(`[data-k="${key}"]`);
    return el ? toR(el.getBoundingClientRect()) : null;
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
  const unhide = (keys: string[] | undefined) => { if (keys?.length) setHid((h) => { const n = new Set(h); keys.forEach((k) => n.delete(k)); return n; }); };

  const runGroup = async (g: Group, root: HTMLElement, snap: Map<string, R>) => {
    const resolve = (ref: Ref, role: "from" | "to"): R | null => {
      if (typeof ref === "string") {
        if (role === "from") return ownFrom.current.get(ref) ?? snap.get(ref) ?? liveRect(root, ref);
        return liveRect(root, ref) ?? snap.get(ref) ?? null;
      }
      const c = liveRect(root, ref.center), like = liveRect(root, ref.like) ?? snap.get(ref.like) ?? null;
      if (!c || !like) return null;
      return { left: c.left + c.width / 2 - like.width / 2, top: c.top + c.height / 2 - like.height / 2, width: like.width, height: like.height };
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.lagSeat !== undefined) setLag((l) => l.map((x, i) => (i === sf.lagSeat ? Math.max(0, x - 1) : x)));
    };
    const jobs: Promise<void>[] = [];
    if (g.release) setHold(null);
    for (const sf of g.fl) {
      const segs: Seg[] = [];
      let ok = true;
      for (const s of sf.segs) {
        const from = resolve(s.from, "from"), to = resolve(s.to, "to");
        if (!validR(from) || !validR(to)) { ok = false; break; }
        segs.push({ from, to, dur: s.dur, delay: s.delay, arc: s.arc, flip: s.flip });
      }
      if (!ok) { land(sf); continue; }
      jobs.push(fly({ face: sf.face, segs, reveal: sf.reveal }).then(() => land(sf)));
    }
    if (g.wait) jobs.push(sleep(g.wait));
    await Promise.all(jobs);
    unhide(g.hide);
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
        const synth = (): GameEvent => ({ type: "roundStart", round: u.view.round, startSeat: u.view.startSeat, market: u.view.market.slice(), deckSize: u.view.deckSize, handSizes: u.view.seats.map((s) => s.handCount), camels: u.view.seats.map((s) => s.camels) });
        if (dealEv && !u.events.some((x) => x.type === "roundStart") && u.view.phase === "play" && u.view.turnsThisRound === 0) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        if (!old && u.view.phase === "play" && u.view.turnsThisRound === 0 && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
        // A round that begins while the previous one is still on screen is always dealt.
        if (old && u.view.phase === "play" && u.view.turnsThisRound === 0 && (old.round !== u.view.round || old.phase !== "play") && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
        for (const e of u.events) {
          const t = describe(e);
          if (t) setLastMove(t);
          if (e.type === "roundEnd") setLastEnd(e);
        }
        const root = rootRef.current;
        const first = !old;
        const dealing = u.events.some((e) => e.type === "roundStart");
        const canAnim = !prefersReducedMotion() && document.visibilityState === "visible" && u.events.length > 0 && ctrl.queue.length < 4 && (!!old || dealing);
        const plan = canAnim ? buildPlan(u.events, old, u.view) : null;
        const snap = new Map<string, R>();
        if (root && canAnim) root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => { snap.set(el.dataset.k!, toR(el.getBoundingClientRect())); });
        shownRef.current = u.view;
        setSent(false);
        setSel(EMPTY_SEL);
        if (dragSt.current?.settled) setDrag(null);
        if (!plan || !plan.groups.length) { setHold(null); setHid(new Set()); setLag([0, 0]); setShown(u.view); ownFrom.current.clear(); continue; }
        setAnimating(true);
        if (old && plan.groups.some((g) => g.release)) {
          const h: Hold = { st: {}, bonus: {} };
          for (const e of u.events) if (e.type === "sell") {
            h.st[e.good] = old.tokenStacks[e.good];
            if (e.bonusTier !== null) h.bonus[e.bonusTier as 3 | 4 | 5] = old.bonusRemaining[e.bonusTier as 3 | 4 | 5];
          }
          setHold(h);
        }
        setHid(new Set(plan.groups.flatMap((g) => g.hide)));
        setLag(plan.lag);
        setShown(u.view);
        await raf2();
        const root2 = rootRef.current;
        if (root2) {
          try { for (const g of plan.groups) await runGroup(g, root2, snap); } catch (err) { console.error("animation failed", err); }
        }
        ownFrom.current.clear();
        setHold(null);
        setHid(new Set());
        setLag([0, 0]);
        setF([]);
        doneRef.current.forEach((r) => r());
        doneRef.current.clear();
        setAnimating(false);
        void first;
      }
    } finally { busy.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, describe]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => { if (ctrl.lastError) { setSent(false); if (dragSt.current?.settled) setDrag(null); say(ctrl.lastError); } }, [ctrl.lastError, tick]);
  useEffect(() => { if (!drag?.settled) return; const t = setTimeout(() => { if (dragSt.current?.settled) setDrag(null); }, 6000); return () => clearTimeout(t); }, [drag?.settled]);

  // ---------------------------------------------------------------- derived state
  const v = shown;
  const me = v?.viewer ?? null;
  const myTurn = !!v && me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const canAct = myTurn;
  const an = v && me !== null ? analyze(v, me, sel) : null;

  const send = (action: NonNullable<ReturnType<typeof analyze>["action"]>, from?: [string, R][]) => {
    if (!canAct) return false;
    ownFrom.current.clear();
    for (const [k, r] of from ?? []) ownFrom.current.set(k, r);
    if (ctrl.send(action)) { setSent(true); return true; }
    ownFrom.current.clear();
    return false;
  };

  // ---------------------------------------------------------------- selection (tap)
  const marketClick = (i: number) => {
    if (!v || !canAct || Date.now() - suppressClick.current < 150) return;
    const s = selRef.current;
    const c = v.market[i];
    const camelSlots = v.market.map((x, j) => (x === "camel" ? j : -1)).filter((j) => j >= 0);
    if (c === "camel") {
      if (s.m.some((j) => v.market[j] === "camel")) setSel(EMPTY_SEL);
      else setSel({ m: camelSlots, h: [], camels: 0 });
      return;
    }
    const base = s.m.filter((j) => v.market[j] !== "camel");
    const onlyCamels = s.m.length > 0 && base.length === 0;
    const m = onlyCamels ? [i] : base.includes(i) ? base.filter((j) => j !== i) : uniq([...base, i]);
    setSel({ m, h: onlyCamels ? [] : s.h, camels: onlyCamels ? 0 : s.camels });
  };
  const handClick = (i: number) => {
    if (!v || me === null || !canAct || Date.now() - suppressClick.current < 150) return;
    const hand = v.seats[me].hand ?? [];
    const s = selRef.current;
    if (s.m.some((j) => v.market[j] === "camel")) { setSel({ m: [], h: [i], camels: 0 }); return; }
    const exchanging = s.m.length > 0 || s.camels > 0;
    if (!exchanging && s.h.length > 0 && hand[s.h[0]] !== hand[i]) { setSel({ m: [], h: [i], camels: 0 }); return; }
    setSel({ ...s, h: s.h.includes(i) ? s.h.filter((j) => j !== i) : uniq([...s.h, i]) });
  };
  const herdClick = () => {
    if (!v || me === null || !canAct || Date.now() - suppressClick.current < 150) return;
    const have = v.seats[me].camels;
    if (have === 0) { say("Your herd is empty. Take camels from the market first."); return; }
    const s = selRef.current;
    const base = s.m.some((j) => v.market[j] === "camel") ? EMPTY_SEL : s;
    setSel({ ...base, camels: base.camels + 1 > have ? 0 : base.camels + 1 });
  };
  const sellSel = () => {
    if (!an || an.kind !== "sell" || !an.action || me === null) return;
    send(an.action);
  };
  const stackClick = (g: Good) => {
    if (!v || me === null || !canAct || Date.now() - suppressClick.current < 150) return;
    const s = selRef.current;
    const hand = v.seats[me].hand ?? [];
    if (s.h.length > 0 && s.m.length === 0 && s.camels === 0) {
      if (hand[s.h[0]] !== g) say(`Those are ${goodName(hand[s.h[0]])}: drop them on the ${goodName(hand[s.h[0]])} stack.`);
      else if (an?.action) send(an.action);
      else if (an?.hint) say(an.hint);
    } else say(`Pick ${goodName(g)} cards from your hand, then tap this stack or drag them here to sell.`);
  };

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragSt.current;
    if (!g || !d) return;
    g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h * 0.45}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const evalDrop = (src: Src, key: string | null): { ok: boolean; why: string } => {
    const vv = shownRef.current;
    if (!vv || me === null) return { ok: false, why: "" };
    const sv = vv.seats[me];
    const hand = sv.hand ?? [];
    if (key === null) return { ok: false, why: "" };
    if (key === "mine") {
      if (src.k === "market") {
        if (vv.market[src.i] === "camel") return { ok: true, why: "" };
        if (hand.length >= HAND_LIMIT) return { ok: false, why: `Your hand is full (${HAND_LIMIT}). Sell goods or exchange instead.` };
        return { ok: true, why: "" };
      }
      return { ok: false, why: src.k === "hand" ? "Drop cards on a token stack to sell them, or on market goods to exchange." : "Drop camels on market goods to exchange." };
    }
    if (key.startsWith("stack:")) {
      const g = key.slice(6) as Good;
      if (src.k !== "hand") return { ok: false, why: src.k === "market" ? "Drag market cards to your hand or herd." : "Camels cannot be sold." };
      const gs = new Set(src.idx.map((i) => hand[i]));
      if (gs.size > 1) return { ok: false, why: "Sell one kind of good at a time." };
      const only = [...gs][0];
      if (only !== g) return { ok: false, why: `These are ${goodName(only)}: drop them on the ${goodName(only)} stack.` };
      if (src.idx.length < minSell(g)) return { ok: false, why: `${META[g].name} sells in sets of ${minSell(g)} or more. Tap more ${goodName(g)} first.` };
      return { ok: true, why: "" };
    }
    if (key.startsWith("m:")) {
      const i = Number(key.slice(2));
      if (src.k === "market") return { ok: false, why: "" };
      if (vv.market[i] === "camel") return { ok: false, why: "You can't take camels in an exchange." };
      return { ok: true, why: "" };
    }
    return { ok: false, why: "" };
  };

  const pointerDown = (src: Src, key: string, face: Face, n: number, ev: PointerEvent) => {
    if (!canAct || !v) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const r = toR(el.getBoundingClientRect());
    dragRef.current = { src, key, x0: ev.clientX, y0: ev.clientY, started: false, r, face, n };
    posRef.current = { x: ev.clientX, y: ev.clientY };
    const hover = (x: number, y: number) => {
      const cur = dragSt.current; if (!cur || cur.settled) return;
      let over: string | null = null;
      for (const el2 of document.elementsFromPoint(x, y)) {
        const d = (el2 as HTMLElement).dataset?.drop;
        if (d) { over = d; break; }
      }
      const res = evalDrop(cur.src, over);
      if (over !== cur.over || res.ok !== cur.ok || res.why !== cur.why) setDrag({ ...cur, over, ok: res.ok, why: res.why });
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) {
        d.started = true;
        const w = Math.min(d.r.width * 0.72, 86);
        setDrag({ src: d.src, face: d.face, w, h: w * 1.4, n: d.n, over: null, ok: false, why: "", settled: false });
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
      const gEl = ghostRef.current;
      const rect: R = gEl ? toR(gEl.getBoundingClientRect()) : { left: posRef.current.x - st.w / 2, top: posRef.current.y - st.h / 2, width: st.w, height: st.h };
      const res = e ? evalDrop(st.src, st.over) : { ok: false, why: "" };
      const vv = shownRef.current;
      let done = false;
      if (e && res.ok && vv && me !== null) {
        const src = st.src;
        if (src.k === "market" && st.over === "mine") {
          if (vv.market[src.i] === "camel") {
            const keys: [string, R][] = [[`m:${src.i}`, rect]];
            done = send({ type: "takeCamels" }, keys);
          } else done = send({ type: "takeGood", index: src.i }, [[`m:${src.i}`, rect]]);
        } else if (src.k === "hand" && st.over?.startsWith("stack:")) {
          const g = st.over.slice(6) as Good;
          done = send({ type: "sell", good: g, count: src.idx.length }, src.idx.map((i) => [`h:${me}:${i}`, rect] as [string, R]));
        } else if (st.over?.startsWith("m:") && src.k !== "market") {
          const mi = Number(st.over.slice(2));
          const s = selRef.current;
          const goodM = s.m.filter((j) => vv.market[j] !== "camel");
          if (src.k === "hand") setSel({ m: uniq([...goodM, mi]), h: uniq([...(s.m.length ? s.h : []), ...src.idx]), camels: s.m.length ? s.camels : 0 });
          else setSel({ m: uniq([...goodM, mi]), h: s.m.length ? s.h : [], camels: Math.min(vv.seats[me].camels, (s.m.length ? s.camels : 0) + 1) });
        }
      } else if (res.why) say(res.why);
      if (done) { setDrag({ ...st, settled: true }); rr(); return; }
      // Not dropped on a target (or only paired): the card flies back to where it came from.
      const back = rootRef.current ? (st.src.k === "market" ? liveRect(rootRef.current, `m:${st.src.i}`) : st.src.k === "hand" ? liveRect(rootRef.current, `h:${me}:${st.src.lead}`) : liveRect(rootRef.current, `herd:${me}`)) : null;
      const dimKeys = new Set<string>();
      if (st.src.k === "market") dimKeys.add(`m:${st.src.i}`); else if (st.src.k === "hand") st.src.idx.forEach((i) => dimKeys.add(`h:${me}:${i}`));
      setDrag(null);
      if (validR(back) && !prefersReducedMotion()) {
        setRetDim(dimKeys);
        void fly({ face: st.face, segs: [{ from: rect, to: back, dur: 230 }] }).then(() => setRetDim(new Set()));
      }
      rr();
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const marketDown = (i: number, e: PointerEvent) => {
    if (!v) return;
    const c = v.market[i];
    pointerDown({ k: "market", i }, `m:${i}`, { t: "card", c }, c === "camel" ? v.market.filter((x) => x === "camel").length : 1, e);
  };
  const handDown = (i: number, e: PointerEvent) => {
    if (!v || me === null) return;
    const hand = v.seats[me].hand ?? [];
    const s = selRef.current;
    const idx = s.h.includes(i) ? s.h : [i];
    pointerDown({ k: "hand", idx, lead: i }, `h:${me}:${i}`, { t: "card", c: hand[i] }, idx.length, e);
  };
  const herdDown = (e: PointerEvent) => {
    if (!v || me === null || v.seats[me].camels === 0) return;
    pointerDown({ k: "herd" }, `herd:${me}`, { t: "card", c: "camel" }, 1, e);
  };

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="bz bz-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const dim = new Set<string>(retDim);
  if (drag && me !== null) {
    if (drag.src.k === "market") dim.add(`m:${drag.src.i}`);
    else if (drag.src.k === "hand") drag.src.idx.forEach((i) => dim.add(`h:${me}:${i}`));
  }
  const bottom = me ?? 0;
  const top = 1 - bottom;
  const ctx: Ctx = { v, me, hold, hid, dim, lag, sel, canAct, names, nameOf, drag, hl, on: { marketDown, marketClick, handDown, handClick, herdDown, herdClick, stackClick } };

  let p1: string, p1cls = "";
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "roundEnd") p1 = "Round over";
  else if (v.phase === "gameOver") p1 = "Game over";
  else if (me === null) p1 = `${nameOf(v.turn, false)} is playing…`;
  else if (v.turn !== me) p1 = `${nameOf(v.turn, false)} is thinking…`;
  else if (sent || animating) p1 = "…";
  else if (an && an.kind !== "none") { p1 = an.hint; p1cls = an.action ? "ok" : "hint"; }
  else p1 = "Your turn: take a good or the camels, exchange cards, or sell a set.";
  const showBtn = canAct && !!an && an.kind !== "none";
  const hasSel = sel.m.length + sel.h.length + sel.camels > 0;
  const counts = an && an.kind === "exchange" ? ` · Take ${an.take} / Give ${an.give}` : "";
  const primary = an ? `${an.label}${counts && an.kind === "exchange" ? "" : ""}` : "";
  const level = ctrl.botLevel;
  const totalsBySeat: Record<number, number> = {};
  v.seats.forEach((s) => { totalsBySeat[s.seat] = s.seals; });
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const ghost = drag;

  return (
    <div class={`bz bz-page bz-table ${myTurn ? "my-turn" : ""} ${drag ? "bz-dragging" : ""}`} ref={rootRef} data-phase={v.phase}>
      <Defs />
      <header class="bz-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={24} />
        <div class="bz-round" aria-live="polite" data-testid="round-info">Round {v.round + 1}<span class="bz-lg"> · first to {v.sealsToWin} seals</span></div>
        {level && <label class="bz-botlevel" title={ctrl.setLevel ? "Bot difficulty (applies to the bot's next move)" : "Bot difficulty"}>
          <span>Bot</span>
          {ctrl.setLevel
            ? <select aria-label="Bot difficulty" value={level} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
            : <b aria-label="Bot difficulty">{LEVEL_LABEL[level]}</b>}
        </label>}
      </header>

      <div class="bz-wall">
        <PlayerArea c={ctx} seat={top} pos="opp" />

        <div class="bz-centre">
          <div class="bz-marketbox">
            <div class="bz-piles">
              <div class="bz-pile bz-deck" data-k="deck" data-testid="deck" aria-label={`Deck, ${v.deckSize} cards`}>
                <CardBack class="bz-pile-card" /><span class="bz-pile-n">{v.deckSize}</span><span class="bz-cap">Deck</span>
              </div>
              <div class="bz-pile bz-disc" data-k="discard" data-testid="discard" aria-label={`Discard pile, ${sum(Object.values(v.discardCounts))} cards`}>
                <span class="bz-pile-card empty" />{sum(Object.values(v.discardCounts)) > 0 && <span class="bz-disc-fan" aria-hidden="true"><GoodIcon c={lastDiscarded(v)} /></span>}
                <span class="bz-pile-n">{sum(Object.values(v.discardCounts))}</span><span class="bz-cap">Discard</span>
              </div>
            </div>
            <div class="bz-market" role="group" aria-label="Market">
              {v.market.map((c, i) => <MarketCard key={i} c={c} i={i} ctx={ctx} />)}
            </div>
          </div>
          <div class="bz-stacks" role="group" aria-label="Goods tokens">
            {GOODS.map((g) => <Stack key={g} g={g} ctx={ctx} />)}
            <div class="bz-bonuscol">
              {BONUS_TIERS.map((t) => (
                <div key={t} class="bz-bs" title={`${t === 5 ? "5 or more" : t} cards sold: ${ctx.hold?.bonus[t] ?? v.bonusRemaining[t]} bonus tokens left`}>
                  <Bonus tier={t} v={null} data-k={`bs:${t}`} /><span class="bz-bs-t">{t === 5 ? "5+" : t}<small>×{ctx.hold?.bonus[t] ?? v.bonusRemaining[t]}</small></span>
                </div>
              ))}
              <div class="bz-bs camel" title="The camel token (5) goes to the bigger herd at round end"><CamelToken /><span class="bz-bs-t"><small>herd</small></span></div>
            </div>
          </div>
        </div>

        <div class="bz-act" data-testid="actions">
          <div class="bz-prompt" role="status" aria-live="polite">
            <p class={`bz-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
            <p class="bz-p2" data-testid="last-move">{lastMove}</p>
          </div>
          <div class="bz-btns">
            <button class="btn small bz-clear" data-testid="clear" style={{ visibility: canAct && hasSel ? "visible" : "hidden" }} onClick={() => setSel(EMPTY_SEL)}>Clear</button>
            <button class="btn primary bz-go" data-testid="go" style={{ visibility: showBtn ? "visible" : "hidden" }} disabled={!an?.action || sent}
              onClick={() => { if (an?.action) send(an.action); }}>
              {primary}{an?.kind === "exchange" && <small class="bz-go-n">Take {an.take} / Give {an.give}</small>}
              {an?.kind === "sell" && <small class="bz-go-n">{an.tokens && an.tokens.length ? `${sum(an.tokens)} pts${an.bonus ? ` + bonus` : ""}` : ""}</small>}
            </button>
          </div>
        </div>

        {me !== null ? <PlayerArea c={ctx} seat={bottom} pos="me" /> : <div class="bz-spec"><PlayerArea c={ctx} seat={bottom} pos="me" /><Spectating ctrl={ctrl} totals={totalsBySeat} /></div>}
      </div>

      {createPortal(<>{topFlyers}</>, document.body)}
      {ghost && createPortal(
        <div ref={ghostRef} class={`bz-ghost ${ghost.over ? (ghost.ok ? "ok" : "bad") : ""}`} style={{ width: ghost.w, height: ghost.h, "--s": `${ghost.w}px` }}>
          <Card c={ghost.face.t === "card" ? ghost.face.c : null} />
          {ghost.n > 1 && <span class="bz-ghost-n">×{ghost.n}</span>}
        </div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="bz-toast warn" role="status">Reconnecting…</div>}

      {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} ev={lastEnd} nameOf={nameOf} />}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

function lastDiscarded(v: PlayerView): Good {
  let best: Good = "leather", n = -1;
  for (const g of GOODS) if (v.discardCounts[g] > n) { n = v.discardCounts[g]; best = g; }
  return best;
}

function MarketCard({ c, i, ctx }: { c: CardType; i: number; ctx: Ctx }) {
  const { v, sel, hid, dim, drag, canAct } = ctx;
  const selected = sel.m.includes(i);
  const camel = c === "camel";
  const pairable = !!drag && drag.src.k !== "market" && !camel;
  const over = drag?.over === `m:${i}`;
  return (
    <button
      type="button" data-k={`m:${i}`} data-drop={`m:${i}`} data-testid={`market-${i}`}
      class={`bz-mc ${selected ? "sel" : ""} ${hid.has(`m:${i}`) ? "bz-hid" : ""} ${dim.has(`m:${i}`) ? "dim" : ""} ${canAct ? "act" : ""} ${pairable ? "pair" : ""} ${over ? (drag!.ok ? "over ok" : "over bad") : ""}`}
      aria-pressed={selected} aria-label={`${META[c].name}${selected ? ", selected" : ""}`}
      onPointerDown={(e) => ctx.on.marketDown(i, e)} onClick={() => ctx.on.marketClick(i)} onContextMenu={(e) => e.preventDefault()}
    >
      <CardFace c={c} />
      {camel && v.market.filter((x) => x === "camel").length > 1 && <span class="bz-mc-tag">all {v.market.filter((x) => x === "camel").length}</span>}
    </button>
  );
}

function Stack({ g, ctx }: { g: Good; ctx: Ctx }) {
  const { v, drag, hid, me, sel, canAct } = ctx;
  const st = ctx.hold?.st[g] ?? v.tokenStacks[g];
  const hand = me !== null ? v.seats[me].hand ?? [] : [];
  const selGood = sel.h.length > 0 && sel.m.length === 0 && sel.camels === 0 && hand[sel.h[0]] === g;
  const dragGood = !!drag && drag.src.k === "hand" && drag.src.idx.every((i) => hand[i] === g);
  const over = drag?.over === `stack:${g}`;
  return (
    <div class={`bz-stack ${st.length === 0 ? "empty" : ""} ${selGood || dragGood ? "target" : ""} ${over ? (drag!.ok ? "over ok" : "over bad") : ""}`} style={{ "--c1": META[g].c1, "--c2": META[g].c2 }}
      data-drop={`stack:${g}`} data-k={`ts:${g}`} data-testid={`stack-${g}`} onClick={() => ctx.on.stackClick(g)} role="button" aria-label={`${META[g].name} tokens, ${st.length} left`} aria-disabled={!canAct}>
      <div class="bz-st-head"><GoodIcon c={g} class="bz-st-ic" /><span class="bz-st-name">{META[g].name}</span></div>
      <div class="bz-st-top">
        {st.length > 0 ? <Coin v={st[0]} g={g} data-k={`coin:${g}:0`} class={`big ${hid.has(`coin:${g}:0`) ? "bz-hid" : ""}`} /> : <span class="bz-coin big none" data-k={`coin:${g}:0`}><b>–</b></span>}
      </div>
      <div class="bz-st-rest" aria-hidden="true">
        {st.slice(1).map((t, j) => <Coin key={j} v={t} g={g} data-k={`coin:${g}:${j + 1}`} class="mini" />)}
      </div>
      <span class="bz-st-left">{st.length}/{TOKEN_VALUES[g].length}</span>
    </div>
  );
}

function PlayerArea({ c, seat, pos }: { c: Ctx; seat: number; pos: "me" | "opp" }) {
  const { v, hid, dim, sel, canAct, drag } = c;
  const sv = v.seats[seat];
  const info = c.names[seat];
  const mine = pos === "me" && c.me === seat;
  const turn = v.phase === "play" && v.turn === seat;
  const hand = sv.hand;
  const n = sv.handCount;
  const camels = Math.max(0, sv.camels - (c.lag[seat] ?? 0));
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const bonusSum = sv.bonusTokens ? sv.bonusTokens.reduce((a, b) => a + b.value, 0) : 0;
  const pts = sv.goodsTotal + bonusSum;
  const nBonus = sv.bonusCounts[3] + sv.bonusCounts[4] + sv.bonusCounts[5];
  const dropMine = !!drag && mine && drag.src.k === "market";
  const selCamels = mine ? sel.camels : 0;
  const bonusList: { tier: 3 | 4 | 5; v: number | null }[] = sv.bonusTokens
    ? sv.bonusTokens.map((b) => ({ tier: b.tier, v: b.value }))
    : BONUS_TIERS.flatMap((t) => Array.from({ length: sv.bonusCounts[t] }, () => ({ tier: t, v: null })));
  return (
    <section class={`bz-pl ${pos} ${turn ? "turn" : ""} ${v.roundWinner === seat ? "winner" : ""} ${dropMine ? (drag!.over === "mine" ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : ""}`}
      data-drop={mine ? "mine" : undefined} data-testid={mine ? "me" : `opp-${seat}`}>
      <div class="bz-pl-head">
        <span class="bz-turn-dot" aria-hidden="true" />
        <b class="bz-pl-name">{c.nameOf(seat, false)}{mine ? " (you)" : ""}</b>
        {isBot && <span class="bz-badge">bot{info?.botLevel ? <span class="bz-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
        {away && <span class="bz-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        <span class="bz-seals" aria-label={`${sv.seals} seals`} data-testid={`seals-${seat}`}>{Array.from({ length: v.sealsToWin }, (_, i) => <Seal key={i} on={i < sv.seals} />)}</span>
        <span class="bz-pl-pts" title="Points from tokens this round">{mine ? <><b data-testid="my-pts">{pts}</b> pts</> : <><b>{sv.goodsTotal}</b> pts{nBonus > 0 && <small> +{nBonus} bonus</small>}</>}</span>
        <span class={`bz-handcount ${n >= HAND_LIMIT ? "full" : ""}`} data-testid={`handcount-${seat}`}>Hand <b>{n}</b>/{HAND_LIMIT}</span>
      </div>
      <div class="bz-pl-body">
        <div class="bz-hand-wrap">
          <div class="bz-hand" data-k={`hand:${seat}`} style={{ "--hn": n, "--hd": Math.max(1, n - 1), "--hd0": Math.max(0, n - 1) }}>
            {Array.from({ length: n }, (_, i) => {
              const key = `h:${seat}:${i}`;
              const isSel = mine && sel.h.includes(i);
              const cls = `bz-hc ${hid.has(key) ? "bz-hid" : ""} ${dim.has(key) ? "dim" : ""} ${isSel ? "sel" : ""} ${mine && canAct ? "act" : ""}`;
              return mine && hand ? (
                <div key={i} class={cls} data-k={key} data-testid={`hand-${i}`} style={{ "--i": i }} role="button" aria-pressed={isSel} aria-label={META[hand[i]].name}
                  onPointerDown={(e) => c.on.handDown(i, e)} onClick={() => c.on.handClick(i)} onContextMenu={(e) => e.preventDefault()}>
                  <CardFace c={hand[i]} />
                </div>
              ) : (
                <div key={i} class={cls} data-k={key} style={{ "--i": i }}>{hand ? <CardFace c={hand[i]} /> : <CardBack />}</div>
              );
            })}
            {n === 0 && <span class="bz-hand-empty">No goods in hand</span>}
          </div>
        </div>
        <div class={`bz-herd ${mine && canAct && camels > 0 ? "act" : ""} ${selCamels > 0 ? "sel" : ""} ${hid.has(`herd:${seat}`) ? "bz-hid" : ""} ${dropMine && c.drag?.src.k === "market" && c.v.market[c.drag.src.i] === "camel" ? "target" : ""}`}
          data-k={`herd:${seat}`} data-testid={`herd-${seat}`} role={mine ? "button" : undefined} aria-label={`Herd: ${camels} camels`}
          onPointerDown={mine ? (e) => c.on.herdDown(e) : undefined} onClick={mine ? () => c.on.herdClick() : undefined}>
          {camels > 0 ? <><span class="bz-herd-under u2" /><span class="bz-herd-under u1" /><CardFace c="camel" /></> : <span class="bz-herd-empty"><GoodIcon c="camel" /></span>}
          <span class="bz-herd-n" data-testid={`herd-n-${seat}`}>×{camels}</span>
          {selCamels > 0 && <span class="bz-herd-give">give {selCamels}</span>}
        </div>
        <div class="bz-tray" aria-label={`${c.nameOf(seat, false)}'s tokens`}>
          {GOODS.map((g) => (
            <div key={g} class="bz-tcell" data-k={`tk:${seat}:${g}`} style={{ "--nd": Math.max(1, sv.goodsTokens[g].length - 1), "--c1": META[g].c1 }}>
              <GoodIcon c={g} class="bz-tc-ic" />
              <div class="bz-tcoins">{sv.goodsTokens[g].map((t, j) => <Coin key={j} v={t} g={g} data-k={`tc:${seat}:${g}:${j}`} class={`${hid.has(`tc:${seat}:${g}:${j}`) ? "bz-hid" : ""}`} style={{ "--j": j }} />)}</div>
            </div>
          ))}
          <div class="bz-bonuses" aria-label="Bonus tokens">
            {bonusList.length === 0 && <span class="bz-bn-none">bonus tokens</span>}
            {bonusList.map((b, k) => <Bonus key={k} tier={b.tier} v={b.v} data-k={`bn:${seat}:${k}`} class={hid.has(`bn:${seat}:${k}`) ? "bz-hid" : ""} />)}
          </div>
        </div>
      </div>
    </section>
  );
}

export { MARKET_SIZE, ANIM_MS };
