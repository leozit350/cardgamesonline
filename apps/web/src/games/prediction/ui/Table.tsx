import {
  DRIFTER, ECHO, SUIT_NAMES, TITAN, TRUMP_ORDER, WISP, isSpecial, leadSuitOf, playableCards, trickWinnerIndex,
  type BotLevel, type GameEvent, type PlayerView, type SeatInfo, type TrickPlay,
} from "@cgo/prediction-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Face, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { buildPlan, type Group, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Card, CardBack, CardFace, Logo, SuitIcon, cardName, suitName } from "./Art";
import { Presence, Spectating } from "./Presence";
import { GameOver, RoundResults } from "./Results";

const LEVEL_LABEL: Record<BotLevel | "mixed", string> = { easy: "Easy", normal: "Normal", hard: "Hard", inhuman: "Inhuman", mixed: "Mixed" };
const LEVELS = ["easy", "normal", "hard", "inhuman"] as const;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

interface DragSt { card: number; idx: number; w: number; h: number; over: string | null; ok: boolean; why: string; settled: boolean }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

interface Ctx {
  v: PlayerView;
  me: number | null;
  hid: Set<string>;
  lag: number[];
  wlag: number[];
  names: SeatInfo[];
  nameOf: (s: number, you?: boolean) => string;
  board: TrickPlay[];
  setSeatLevel?: (seat: number, l: BotLevel) => void;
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
  const [lag, setLag] = useState<number[]>([]);
  const [wlag, setWlag] = useState<number[]>([]);
  const [board, setBoard] = useState<TrickPlay[]>([]);
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lastMove, setLastMove] = useState("");
  const [staged, setStagedState] = useState<number[]>([]);
  const stagedRef = useRef<number[]>([]);
  const setStaged = (s: number[]) => { stagedRef.current = s; setStagedState(s); };
  const [sel, setSelState] = useState<number | null>(null);
  const selRef = useRef<number | null>(null);
  const setSel = (c: number | null) => { selRef.current = c; setSelState(c); };
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const [retDim, setRetDim] = useState<Set<number>>(new Set());
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ card: number; idx: number; x0: number; y0: number; started: boolean; r: R } | null>(null);
  const suppressClick = useRef(0);
  /** Where my own drop released the card: the flight from that hand slot starts there. */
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
      case "bet": return `${w(e.seat)} ${verb(e.seat, "set", "sets")} aside ${e.count} cards`;
      case "reveal": return `Predictions shown: ${e.bets.map((b) => `${nameOf(b.seat, false)} ${b.value}`).join(", ")}`;
      case "play": return `${w(e.seat)} ${verb(e.seat, "play", "plays")} ${cardName(e.card)}${e.suit !== undefined ? ` (${SUIT_NAMES[e.suit]})` : ""}`;
      case "forfeit": return `${w(e.seat)} ${verb(e.seat, "are", "is")} stuck with the Echo and ${verb(e.seat, "lose", "loses")} the round`;
      case "trickEnd": return `${w(e.winner)} ${verb(e.winner, "win", "wins")} the trick`;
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
  const hideNow = (keys: string[] | undefined) => { if (keys?.length) setHid((h) => { const n = new Set(h); keys.forEach((k) => n.add(k)); return n; }); };

  const runGroup = async (g: Group, root: HTMLElement, snap: Map<string, R>) => {
    const resolve = (key: string, role: "from" | "to"): R | null => {
      if (role === "from") return ownFrom.current.get(key) ?? snap.get(key) ?? liveRect(root, key);
      return liveRect(root, key) ?? snap.get(key) ?? null;
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.lagSeat !== undefined) setLag((l) => l.map((x, i) => (i === sf.lagSeat ? (x > 0 ? x - 1 : x + 1) : x)));
      if (sf.wlagSeat !== undefined) setWlag((l) => l.map((x, i) => (i === sf.wlagSeat ? Math.max(0, x - 1) : x)));
    };
    hideNow(g.pre);
    const jobs: Promise<void>[] = [];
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
    unhide(g.pre);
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
        const fresh = (vw: PlayerView) => vw.phase === "bet" && vw.turnsThisRound === 0;
        const synth = (): GameEvent => ({ type: "roundStart", round: u.view.round, dealer: u.view.dealer, trump: u.view.trump, handSizes: u.view.seats.map((s) => s.handCount), betCount: u.view.betCount, leaders: u.view.leaders, betOrder: u.view.betOrder });
        if (dealEv && !u.events.some((x) => x.type === "roundStart") && fresh(u.view)) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        // Every round start is dealt: also when the first thing we see is a fresh round, and when a new round begins over the previous one.
        if (!old && fresh(u.view) && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
        if (old && fresh(u.view) && (old.round !== u.view.round || old.phase !== "bet") && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
        for (const e of u.events) {
          const t = describe(e);
          if (t) setLastMove(t);
        }
        const root = rootRef.current;
        const dealing = u.events.some((e) => e.type === "roundStart");
        const canAnim = !prefersReducedMotion() && document.visibilityState === "visible" && u.events.length > 0 && ctrl.queue.length < 4 && (!!old || dealing);
        const plan = canAnim ? buildPlan(u.events, old, u.view) : null;
        const snap = new Map<string, R>();
        if (root && canAnim) root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => { snap.set(el.dataset.k!, toR(el.getBoundingClientRect())); });
        shownRef.current = u.view;
        setSent(false);
        setStaged([]);
        setSel(null);
        if (dragSt.current?.settled) setDrag(null);
        const endPlays = u.view.trick?.plays ?? [];
        if (!plan || !plan.groups.length) { setHid(new Set()); setLag([]); setWlag([]); setBoard(endPlays); setShown(u.view); ownFrom.current.clear(); continue; }
        const te = [...u.events].reverse().find((e) => e.type === "trickEnd");
        setAnimating(true);
        setHid(new Set(plan.groups.flatMap((g) => g.hide)));
        setLag(plan.lag);
        setWlag(plan.wlag);
        setBoard(te && te.type === "trickEnd" ? te.plays : endPlays);
        setShown(u.view);
        await raf2();
        const root2 = rootRef.current;
        if (root2) {
          try { for (const g of plan.groups) await runGroup(g, root2, snap); } catch (err) { console.error("animation failed", err); }
        }
        ownFrom.current.clear();
        setHid(new Set());
        setLag([]);
        setWlag([]);
        setBoard(endPlays);
        setF([]);
        doneRef.current.forEach((r) => r());
        doneRef.current.clear();
        setAnimating(false);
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
  const onClock = !!v && me !== null && (v.phase === "play" || v.phase === "bet") && v.turn === me && !animating && !sent;
  const canAct = onClock;
  const mySv = v && me !== null ? v.seats[me] : null;
  const hand = mySv?.hand ?? [];
  const leading = !!v && v.phase === "play" && (v.trick?.plays.length ?? 0) === 0;
  const legalSet = new Set<number>(
    !v || !canAct ? [] : v.phase === "bet" ? hand.filter((c) => !isSpecial(c)) : playableCards(hand, leading ? null : v.trick?.leadSuit ?? null),
  );
  const why = (c: number): string => {
    if (!v) return "";
    if (v.phase === "bet") return "Only suited cards can be set aside, not special cards.";
    const ls = v.trick?.leadSuit;
    if (c === ECHO && leading) return "The Echo cannot lead a trick.";
    return ls !== null && ls !== undefined ? `You must follow ${suitName(ls)} (or play a special card).` : "That card can't be played now.";
  };

  const send = (action: Parameters<GameController["send"]>[0], from?: [string, R][]) => {
    if (!canAct) return false;
    ownFrom.current.clear();
    for (const [k, r] of from ?? []) ownFrom.current.set(k, r);
    if (ctrl.send(action)) { setSent(true); return true; }
    ownFrom.current.clear();
    return false;
  };

  const needsSuit = (c: number) => leading && (c === WISP || c === DRIFTER);
  const playCard = (c: number, from?: [string, R][]): boolean => {
    if (needsSuit(c)) { setSel(c); return false; }
    return send({ type: "play", card: c }, from);
  };
  const stageCard = (c: number): boolean => {
    if (!v) return false;
    const s = stagedRef.current;
    if (s.includes(c)) { setStaged(s.filter((x) => x !== c)); return false; }
    if (s.length >= v.betCount) { say(`You already picked ${v.betCount}. Tap a picked card to take it back.`); return false; }
    setStaged([...s, c]);
    return true;
  };
  const confirmBet = () => { if (v && stagedRef.current.length === v.betCount) send({ type: "bet", cards: stagedRef.current.slice() }); };

  // tap
  const handClick = (c: number) => {
    if (!v || !canAct || Date.now() - suppressClick.current < 150) return;
    if (!legalSet.has(c)) { say(why(c)); return; }
    if (v.phase === "bet") { stageCard(c); return; }
    if (selRef.current === c && !needsSuit(c)) { playCard(c); return; }
    setSel(selRef.current === c ? null : c);
  };

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragSt.current;
    if (!g || !d) return;
    g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h * 0.45}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const evalDrop = (card: number, key: string | null): { ok: boolean; why: string } => {
    const vv = shownRef.current;
    if (!vv || key === null) return { ok: false, why: "" };
    if (key === "bet") {
      if (vv.phase !== "bet") return { ok: false, why: "Predictions are made before the first trick." };
      if (isSpecial(card)) return { ok: false, why: "Special cards cannot be set aside." };
      if (stagedRef.current.includes(card)) return { ok: false, why: "" };
      if (stagedRef.current.length >= vv.betCount) return { ok: false, why: `You already picked ${vv.betCount}. Tap a picked card to take it back.` };
      return { ok: true, why: "" };
    }
    if (key === "trick") {
      if (vv.phase !== "play") return { ok: false, why: "Cards are played into the middle once the predictions are made." };
      if (!playableCards(vv.seats[vv.viewer as number].hand ?? [], (vv.trick?.plays.length ?? 0) === 0 ? null : vv.trick?.leadSuit ?? null).includes(card)) return { ok: false, why: why(card) };
      return { ok: true, why: "" };
    }
    return { ok: false, why: "" };
  };

  const pointerDown = (card: number, idx: number, ev: PointerEvent) => {
    if (!canAct || !v || !legalSet.has(card)) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const r = toR(el.getBoundingClientRect());
    dragRef.current = { card, idx, x0: ev.clientX, y0: ev.clientY, started: false, r };
    posRef.current = { x: ev.clientX, y: ev.clientY };
    const hover = (x: number, y: number) => {
      const cur = dragSt.current; if (!cur || cur.settled) return;
      let over: string | null = null;
      for (const el2 of document.elementsFromPoint(x, y)) {
        const d = (el2 as HTMLElement).dataset?.drop;
        if (d) { over = d; break; }
      }
      const res = evalDrop(cur.card, over);
      if (over !== cur.over || res.ok !== cur.ok || res.why !== cur.why) setDrag({ ...cur, over, ok: res.ok, why: res.why });
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) {
        d.started = true;
        const w = Math.min(d.r.width * 0.72, 72);
        setDrag({ card: d.card, idx: d.idx, w, h: w * 1.4, over: null, ok: false, why: "", settled: false });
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
      const res = e ? evalDrop(st.card, st.over) : { ok: false, why: "" };
      const vv = shownRef.current;
      if (e && res.ok && vv) {
        if (st.over === "bet") {
          // The card flies into the next free prediction slot and waits there until confirmed.
          const slot = stagedRef.current.length;
          setStaged([...stagedRef.current, st.card]);
          setDrag(null);
          const slotR = rootRef.current ? liveRect(rootRef.current, `bs:${slot}`) : null;
          if (slotR && validR(slotR) && !prefersReducedMotion()) {
            hideNow([`bs:${slot}`]);
            void fly({ face: { c: st.card }, segs: [{ from: rect, to: slotR, dur: 200 }] }).then(() => unhide([`bs:${slot}`]));
          }
          rr();
          return;
        }
        if (st.over === "trick") {
          if (needsSuit(st.card)) setSel(st.card);
          else if (playCard(st.card, [[`h:${vv.viewer}:${st.idx}`, rect]])) { setDrag({ ...st, settled: true }); rr(); return; }
        }
      } else if (res.why) say(res.why);
      // Not dropped on a target: the card flies back to where it came from.
      const back = rootRef.current ? liveRect(rootRef.current, `h:${vv?.viewer}:${st.idx}`) : null;
      setDrag(null);
      if (validR(back) && !prefersReducedMotion()) {
        setRetDim(new Set([st.card]));
        void fly({ face: { c: st.card }, segs: [{ from: rect, to: back, dur: 230 }] }).then(() => setRetDim(new Set()));
      }
      rr();
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="pr pr-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const bottom = me ?? 0;
  const oppSeats = Array.from({ length: v.numPlayers - 1 }, (_, i) => (bottom + 1 + i) % v.numPlayers);
  const trickSeats = [bottom, ...oppSeats];
  const ctx: Ctx = { v, me, hid, lag: lag.length ? lag : new Array(v.numPlayers).fill(0), wlag: wlag.length ? wlag : new Array(v.numPlayers).fill(0), names, nameOf, board, setSeatLevel: ctrl.setSeatLevel };
  const myBet = mySv?.bet ?? null;
  const stagedValue = staged.reduce((a, c) => a + (c < 56 ? Math.floor(c / 14) : 0), 0);
  const need = myBet !== null && mySv ? myBet - mySv.tricksWon : null;

  let p1: string, p1cls = "";
  const leadSuitNow = v.trick?.leadSuit ?? null;
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "roundEnd") p1 = "Round over";
  else if (v.phase === "gameOver") p1 = "Game over";
  else if (me === null) p1 = `${nameOf(v.turn, false)} is ${v.phase === "bet" ? "predicting" : "playing"}…`;
  else if (v.turn !== me) p1 = `${nameOf(v.turn, false)} is ${v.phase === "bet" ? "predicting" : "thinking"}…`;
  else if (sent || animating) p1 = "…";
  else if (v.phase === "bet") p1 = staged.length < v.betCount ? `Pick ${v.betCount - staged.length} more suited card${v.betCount - staged.length === 1 ? "" : "s"} to set aside. Pebble 0, Leaf 1, Wave 2, Flame 3.` : `Your prediction: ${stagedValue} trick${stagedValue === 1 ? "" : "s"}. Confirm to set the cards aside.`;
  else if (sel !== null && needsSuit(sel)) p1 = `Name the lead suit for the ${cardName(sel)}${sel === DRIFTER ? " (not trump)" : ""}.`;
  else if (leading) p1 = "Your lead: play any card (not the Echo).";
  else if (leadSuitNow !== null && hand.some((c) => !isSpecial(c) && Math.floor(c / 14) === leadSuitNow)) p1 = `Follow ${suitName(leadSuitNow)}, or play a special card.`;
  else p1 = `No ${leadSuitNow !== null ? suitName(leadSuitNow) : "lead suit"}: play any card.`;

  const level = ctrl.botLevel;
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const totalsBySeat: Record<number, number> = {};
  v.seats.forEach((s) => { totalsBySeat[s.seat] = s.score; });
  const lsBoard = board.length ? leadSuitOf(board[0].card, board[0].suit, v.trump) : null;
  const winSeat = board.length && lsBoard !== null ? board[trickWinnerIndex(board, lsBoard, v.trump)].seat : null;
  const suitChoices = sel !== null && needsSuit(sel) && canAct ? [0, 1, 2, 3].filter((s) => !(sel === DRIFTER && s === v.trump)) : [];
  const betBtn = canAct && v.phase === "bet";
  const trickOver = !!drag && v.phase === "play" && drag.over === "trick";

  return (
    <div class={`pr pr-page pr-table ${onClock ? "my-turn" : ""} ${drag ? "pr-dragging" : ""}`} ref={rootRef} data-phase={v.phase} data-testid="table">
      <header class="pr-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={24} />
        <div class="pr-round" aria-live="polite" data-testid="round-info">Round {v.round + 1}<span class="pr-lg"> of {v.rounds}</span></div>
        {level && <label class="pr-botlevel" title={ctrl.setLevel ? "Bot difficulty (applies to the bot's next move)" : "Bot difficulty"}>
          <span>{ctrl.setLevel ? "All bots" : "Bot"}</span>
          {ctrl.setLevel
            ? <select aria-label="Bot difficulty" value={level} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{level === "mixed" && <option value="mixed" disabled>Mixed</option>}{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
            : <b aria-label="Bot difficulty">{LEVEL_LABEL[level]}</b>}
        </label>}
      </header>

      <div class="pr-wall">
        <div class="pr-opps" data-testid="opponents">
          {oppSeats.map((s) => <OppChip key={s} c={ctx} seat={s} />)}
        </div>

        <div class="pr-mid">
          <div class="pr-side">
            <div class="pr-deck" data-k="deck" aria-label="Deck"><CardBack class="pr-deck-card" /><CardBack class="pr-deck-card two" /></div>
            <div class="pr-trump" data-testid="trump" aria-label={`Trump suit: ${suitName(v.trump)}`}>
              <span class="pr-cap">Trump</span>
              <SuitIcon s={v.trump} size={34} class="pr-trump-ic" />
              <b>{suitName(v.trump)}</b>
              <span class="pr-wheel" aria-hidden="true">{TRUMP_ORDER.map((s, i) => <i key={i} class={`${i === v.round ? "now" : i < v.round ? "past" : ""}`} style={{ "--sc": `var(--suit${s})` }} />)}</span>
            </div>
          </div>
          <div class={`pr-trick ${trickOver ? (drag!.ok ? "over ok" : "over bad") : ""} ${drag && v.phase === "play" ? "target" : ""}`} data-drop="trick" data-testid="trick" role="group" aria-label="Current trick">
            {trickSeats.map((s) => {
              const p = board.find((x) => x.seat === s);
              const isLeader = (v.trick?.leader ?? (board[0]?.seat)) === s && v.phase === "play";
              return (
                <div key={s} class={`pr-tslot ${winSeat === s ? "win" : ""} ${v.phase === "play" && v.turn === s && !animating ? "turn" : ""}`}>
                  <div class="pr-tcard" data-k={`ts:${s}`}>
                    {p ? <div class={`pr-tc ${hid.has(`tc:${s}`) ? "pr-hid" : ""}`} data-k={`tc:${s}`}><CardFace c={p.card} />{p.suit !== undefined && <span class="pr-announce" title="Announced lead suit"><SuitIcon s={p.suit} size={20} /></span>}</div> : <span class="pr-tempty" />}
                  </div>
                  <span class="pr-tname">{isLeader && <b class="pr-lead-mark" title="Leads this trick">▸ </b>}{nameOf(s, false)}{s === me ? " (you)" : ""}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div class="pr-act" data-testid="actions">
          <div class={`pr-bet ${drag && v.phase === "bet" && me !== null ? "target" : ""} ${drag?.over === "bet" ? (drag.ok ? "over ok" : "over bad") : ""}`} data-drop="bet" data-testid="bet-area" aria-label="Your prediction">
            <div class="pr-bet-slots">
              {Array.from({ length: v.betCount }, (_, i) => {
                const done = mySv?.betCards ? mySv.betCards.length > 0 : false;
                const st = staged[i];
                return (
                  <div key={i} class={`pr-bs ${st !== undefined || done ? "full" : ""} ${hid.has(`bs:${i}`) ? "pr-hid" : ""}`} data-k={`bs:${i}`} data-testid={`bs-${i}`}
                    onClick={() => { if (st !== undefined && canAct) setStaged(staged.filter((x) => x !== st)); }} role={st !== undefined ? "button" : undefined} aria-label={st !== undefined ? `Take back ${cardName(st)}` : "Prediction slot"}>
                    {st !== undefined ? <CardFace c={st} /> : done ? <CardBack /> : <span class="pr-bs-hint">{i + 1}</span>}
                  </div>
                );
              })}
            </div>
            <div class="pr-bet-val" data-testid="bet-val"><span class="pr-cap">Prediction</span><b>{myBet !== null ? myBet : v.phase === "bet" && staged.length > 0 ? stagedValue : "?"}</b></div>
          </div>
          <div class="pr-prompt" role="status" aria-live="polite">
            <p class={`pr-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
            <p class="pr-p2" data-testid="last-move">{lastMove}</p>
          </div>
          <div class="pr-btns">
            <div class="pr-btns-in" style={{ visibility: betBtn || suitChoices.length || (canAct && sel !== null && !needsSuit(sel)) ? "visible" : "hidden" }}>
              {betBtn && <>
                <button class="btn small" data-testid="clear" disabled={staged.length === 0} onClick={() => setStaged([])}>Clear</button>
                <button class="btn primary pr-go" data-testid="go" disabled={staged.length !== v.betCount || sent} onClick={confirmBet}>Set aside</button>
              </>}
              {suitChoices.length > 0 && <>
                {suitChoices.map((s) => <button key={s} class="btn pr-suitbtn" data-testid={`suit-${s}`} aria-label={`Lead ${suitName(s)}`} title={`Lead ${suitName(s)}`} onClick={() => send({ type: "play", card: sel as number, suit: s })}><SuitIcon s={s} size={22} /></button>)}
              </>}
              {canAct && v.phase === "play" && sel !== null && !needsSuit(sel) && <button class="btn primary pr-go" data-testid="go" onClick={() => playCard(sel)}>Play</button>}
            </div>
          </div>
        </div>

        <section class={`pr-me ${v.phase !== "roundEnd" && v.turn === me && onClock ? "turn" : ""}`} data-testid="me">
          {me !== null && mySv ? (
            <div class="pr-me-head">
              <span class="pr-turn-dot" aria-hidden="true" />
              <b class="pr-pl-name">{nameOf(me, false)} (you)</b>
              {v.dealer === me && <span class="pr-badge dealer" title="Dealer">dealer</span>}
              {v.leaders.includes(me) && v.phase !== "roundEnd" && <span class="pr-badge leader" title="Leading the game">leader</span>}
              <span class="pr-pl-stat" data-k={`tw:${me}`} data-testid={`won-${me}`}>Won <b>{Math.max(0, mySv.tricksWon - (ctx.wlag[me] ?? 0))}</b>{myBet !== null && <> / {myBet}</>}</span>
              <span class="pr-pl-stat" data-testid="my-score"><b>{mySv.score}</b> pts</span>
              {need !== null && v.phase === "play" && <span class={`pr-need ${need === 0 ? "ok" : need < 0 ? "bad" : ""}`}>{need > 0 ? `${need} more to go` : need === 0 ? "on target" : `${-need} over`}</span>}
            </div>
          ) : <div class="pr-me-head"><b class="pr-pl-name">Spectating</b></div>}
          <HandRow c={ctx} hand={hand} legal={legalSet} staged={staged} sel={sel} drag={drag} retDim={retDim} canAct={canAct} onDown={pointerDown} onClick={handClick} />
        </section>
        {me === null && <Spectating ctrl={ctrl} totals={totalsBySeat} />}
      </div>

      {createPortal(<>{topFlyers}</>, document.body)}
      {drag && createPortal(
        <div ref={ghostRef} class={`pr-ghost ${drag.over ? (drag.ok ? "ok" : "bad") : ""}`} style={{ width: drag.w, height: drag.h, "--s": `${drag.w}px` }}>
          <Card c={drag.card} />
        </div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="pr-toast warn" role="status">Reconnecting…</div>}

      {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} nameOf={nameOf} />}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

function OppChip({ c, seat }: { c: Ctx; seat: number }) {
  const { v, hid } = c;
  const sv = v.seats[seat];
  const info = c.names[seat];
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const turn = (v.phase === "bet" || v.phase === "play") && v.turn === seat;
  const n = Math.max(0, sv.handCount + (c.lag[seat] ?? 0));
  const won = Math.max(0, sv.tricksWon - (c.wlag[seat] ?? 0));
  const betLabel = sv.bet !== null ? String(sv.bet) : sv.betDone ? "?" : "–";
  return (
    <section class={`pr-opp ${turn ? "turn" : ""}`} data-testid={`opp-${seat}`}>
      <div class="pr-opp-head">
        <span class="pr-turn-dot" aria-hidden="true" />
        <b class="pr-pl-name" title={c.nameOf(seat, false)}>{c.nameOf(seat, false)}</b>
        {v.dealer === seat && <span class="pr-badge dealer" title="Dealer">D</span>}
      </div>
      <div class="pr-opp-tags">
        {isBot && (c.setSeatLevel && info?.botLevel
          ? <select class="pr-seatlv" aria-label={`${c.nameOf(seat, false)} difficulty`} data-testid={`seatlv-${seat}`} value={info.botLevel} onChange={(e) => c.setSeatLevel!(seat, (e.target as HTMLSelectElement).value as BotLevel)}>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
          : <span class="pr-badge">bot{info?.botLevel ? <span class="pr-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>)}
        {away && <span class="pr-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        {v.leaders.includes(seat) && v.phase !== "roundEnd" && <span class="pr-badge leader" title="Leading the game: predicts first, openly">lead</span>}
      </div>
      <div class="pr-opp-row">
        <span class="pr-ohand" data-k={`oh:${seat}`} data-testid={`handcount-${seat}`} aria-label={`${n} cards in hand`}><CardBack class="pr-mini-back" /><b>{n}</b></span>
        <span class="pr-obet" aria-label={sv.bet !== null ? `Prediction ${sv.bet}` : sv.betDone ? "Prediction hidden" : "No prediction yet"}>
          <span class={`pr-bpile ${hid.has(`bet:${seat}`) ? "pr-hid" : ""}`} data-k={`bet:${seat}`}>
            {sv.betDone ? Array.from({ length: v.betCount }, (_, i) => <CardBack key={i} class="pr-mini-back" />) : <span class="pr-bpile-empty" />}
          </span>
          <b class={`pr-bv ${hid.has(`bv:${seat}`) ? "pr-hid" : ""} ${sv.bet !== null ? "known" : ""}`} data-k={`bv:${seat}`} data-testid={`bet-${seat}`}>{betLabel}</b>
        </span>
      </div>
      <div class="pr-opp-row foot">
        <span class="pr-pl-stat" data-k={`tw:${seat}`} data-testid={`won-${seat}`}>Won <b>{won}</b></span>
        <span class="pr-pl-stat"><b>{sv.score}</b> pts</span>
      </div>
    </section>
  );
}

function HandRow({ c, hand, legal, staged, sel, drag, retDim, canAct, onDown, onClick }: {
  c: Ctx; hand: number[]; legal: Set<number>; staged: number[]; sel: number | null; drag: DragSt | null; retDim: Set<number>; canAct: boolean;
  onDown: (card: number, idx: number, e: PointerEvent) => void; onClick: (card: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const m = () => setW(el.clientWidth);
    m();
    const ro = new ResizeObserver(m);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = hand.length;
  const narrow = w > 0 && w < 700;
  const rows = narrow && n > 6 ? 2 : 1;
  const per = Math.max(1, Math.ceil(n / rows));
  const cardW = narrow ? Math.min(66, w * 0.18) : Math.min(92, w * 0.085);
  const ov = per > 1 ? Math.max(0, (per * cardW - w) / (per - 1)) : 0;
  const rowsMax = narrow ? 2 : 1;
  const lines: number[][] = [];
  for (let r = 0; r < rows; r++) lines.push(Array.from({ length: Math.min(per, n - r * per) }, (_, i) => r * per + i));
  const active = !!c.v && (c.v.phase === "bet" || c.v.phase === "play");
  return (
    <div class="pr-handwrap" ref={wrap} data-rows={rows} style={{ "--cw": `${cardW}px`, "--ov": `${ov}px`, height: `${rowsMax * cardW * 1.4 + (rowsMax - 1) * 4 + 14}px` }} data-k={`hand:${c.me}`} data-testid="hand">
      {lines.map((ids, r) => (
        <div key={r} class="pr-hand">
          {ids.map((i) => {
            const card = hand[i];
            const key = `h:${c.me}:${i}`;
            const isStaged = staged.includes(card);
            const isSel = sel === card;
            const dim = (drag && drag.card === card && !drag.settled) || retDim.has(card);
            const locked = canAct && active && !legal.has(card);
            return (
              <div key={card} class={`pr-hc ${c.hid.has(key) ? "pr-hid" : ""} ${dim ? "dim" : ""} ${isStaged ? "staged" : ""} ${isSel ? "sel" : ""} ${canAct && legal.has(card) ? "act" : ""} ${locked ? "lock" : ""}`}
                data-k={key} data-testid={`hand-${i}`} data-card={card} role="button" aria-pressed={isSel || isStaged} aria-label={`${cardName(card)}${locked ? ", not playable" : ""}${isStaged ? ", picked" : ""}`}
                tabIndex={canAct ? 0 : -1} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(card); } }}
                onPointerDown={(e) => onDown(card, i, e)} onClick={() => onClick(card)} onContextMenu={(e) => e.preventDefault()}>
                <CardFace c={card} />
              </div>
            );
          })}
        </div>
      ))}
      {n === 0 && <span class="pr-hand-empty">No cards in hand</span>}
    </div>
  );
}

export { TITAN };
