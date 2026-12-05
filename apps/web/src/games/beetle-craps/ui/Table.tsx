import { LevelSelect } from "../../../shared/SeatLevels";
import { NUM_TYPES, TYPE_NAMES, type BotLevel, type GameEvent, type PlayerView, type SeatInfo, type TransitView } from "@cgo/beetle-craps-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { buildPlan, type Group, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { BeetleIcon, Card, CardBack, CardFace, Logo, RowTokens, kindName, kindShort } from "./Art";
import { Presence, Spectating } from "./Presence";
import { GameOver } from "./Results";

const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

interface DragSt { card: number; idx: number; w: number; h: number; over: string | null; ok: boolean; why: string }
/** What the middle slot shows: the transit data plus the face to display (null = face down). */
interface Stage { tr: TransitView; face: number | null }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

const stageOf = (v: PlayerView): Stage | null => (v.transit ? { tr: v.transit, face: v.viewer !== null && v.transit.receiver === v.viewer && v.transit.peeked ? v.transit.card : null } : null);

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
  const [stage, setStage] = useState<Stage | null>(null);
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lastMove, setLastMove] = useState("");
  const [sel, setSelState] = useState<{ idx: number; card: number } | null>(null);
  const selRef = useRef<{ idx: number; card: number } | null>(null);
  const setSel = (s: { idx: number; card: number } | null) => { selRef.current = s; setSelState(s); };
  const [target, setTargetState] = useState<number | null>(null);
  const targetRef = useRef<number | null>(null);
  const setTarget = (t: number | null) => { targetRef.current = t; setTargetState(t); };
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const [retDim, setRetDim] = useState<number | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ card: number; idx: number; x0: number; y0: number; started: boolean; r: R } | null>(null);
  const suppressClick = useRef(0);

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
    const me = shownRef.current?.viewer;
    const w = (s: number) => nameOf(s);
    const lw = (s: number) => (s === me ? "you" : nameOf(s));
    const verb = (s: number, a: string, b: string) => (s === me ? a : b);
    switch (e.type) {
      case "offer": return `${w(e.from)} ${verb(e.from, "offer", "offers")} a card to ${lw(e.to)}: "${kindName(e.claim)}"`;
      case "peek": return `${w(e.seat)} ${verb(e.seat, "peek", "peeks")} at the card`;
      case "pass": return `${w(e.from)} ${verb(e.from, "pass", "passes")} it to ${lw(e.to)}: "${kindName(e.claim)}"`;
      case "reveal": return `${w(e.caller)} ${verb(e.caller, "say", "says")} ${e.verdict ? "true" : "false"}: it was a ${kindName(e.card)}. ${e.correct ? "Right" : "Wrong"}, so ${lw(e.taker)} ${verb(e.taker, "take", "takes")} it.`;
      case "gameOver": return `${w(e.loser)} ${verb(e.loser, "lose", "loses")}!`;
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
      if (role === "from") return snap.get(key) ?? liveRect(root, key);
      return liveRect(root, key) ?? snap.get(key) ?? null;
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.lagSeat !== undefined) setLag((l) => l.map((x, i) => (i === sf.lagSeat ? (x > 0 ? x - 1 : x + 1) : x)));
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
          for (const d of dropped) { const r = d.events.find((x) => x.type === "start"); if (r) dealEv = r; }
        }
        const u = ctrl.queue.shift()!;
        const fresh = (vw: PlayerView) => vw.phase === "offer" && vw.moves === 0;
        const synth = (): GameEvent => ({ type: "start", first: u.view.turn, handSizes: u.view.seats.map((s) => s.handCount) });
        if (dealEv && !u.events.some((x) => x.type === "start") && fresh(u.view)) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        // Every start is dealt: also when the first thing we see is a fresh game, and when a rematch begins over a finished one.
        if (!old && fresh(u.view) && !u.events.some((x) => x.type === "start")) u.events = [synth(), ...u.events];
        if (old && fresh(u.view) && old.moves !== 0 && !u.events.some((x) => x.type === "start")) u.events = [synth(), ...u.events];
        for (const e of u.events) {
          const t = describe(e);
          if (t) { if (e.type === "reveal" && !prefersReducedMotion()) setTimeout(() => setLastMove(t), 700); else setLastMove(t); }
        }
        const root = rootRef.current;
        const dealing = u.events.some((e) => e.type === "start");
        const canAnim = !prefersReducedMotion() && document.visibilityState === "visible" && u.events.length > 0 && ctrl.queue.length < 4 && (!!old || dealing);
        const plan = canAnim ? buildPlan(u.events, old, u.view) : null;
        const snap = new Map<string, R>();
        if (root && canAnim) root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => { snap.set(el.dataset.k!, toR(el.getBoundingClientRect())); });
        shownRef.current = u.view;
        setSent(false);
        setSel(null);
        setTarget(null);
        if (!plan || !plan.groups.length) { setHid(new Set()); setLag([]); setStage(stageOf(u.view)); setShown(u.view); continue; }
        const rev = u.events.find((e) => e.type === "reveal");
        // While a reveal plays the middle still shows the card that is being turned over.
        setStage(rev && rev.type === "reveal" && old?.transit ? { tr: old.transit, face: rev.card } : stageOf(u.view));
        setAnimating(true);
        setHid(new Set(plan.groups.flatMap((g) => g.hide)));
        setLag(plan.lag);
        setShown(u.view);
        await raf2();
        const root2 = rootRef.current;
        if (root2) {
          try { for (const g of plan.groups) await runGroup(g, root2, snap); } catch (err) { console.error("animation failed", err); }
        }
        setHid(new Set());
        setLag([]);
        setStage(stageOf(u.view));
        setF([]);
        doneRef.current.forEach((r) => r());
        doneRef.current.clear();
        setAnimating(false);
      }
    } finally { busy.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, describe]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => { if (ctrl.lastError) { setSent(false); say(ctrl.lastError); } }, [ctrl.lastError, tick]);

  // ---------------------------------------------------------------- derived state
  const v = shown;
  const me = v?.viewer ?? null;
  const live = !!v && v.phase !== "gameOver";
  const myTurn = live && me !== null && v!.turn === me && !animating && !sent;
  const tr = v?.transit ?? null;
  const mySv = v && me !== null ? v.seats[me] : null;
  const hand = mySv?.hand ?? [];
  const canOffer = myTurn && v!.phase === "offer";
  const canRespond = myTurn && v!.phase === "respond" && !!tr && !tr.peeked;
  const canPass = myTurn && v!.phase === "respond" && !!tr && tr.peeked;
  const eligible = (seat: number): boolean => {
    if (!v || me === null || seat === me) return false;
    if (canOffer) return true;
    if (canPass && tr) return !tr.seen.includes(seat);
    return false;
  };
  const choosingTarget = (canOffer && sel !== null && target === null) || (canPass && target === null);
  const needClaim = (canOffer && sel !== null && target !== null) || (canPass && target !== null);
  const forced = !!tr && !!v && v.seats.every((s) => s.seat === me || tr.seen.includes(s.seat));

  const send = (action: Parameters<GameController["send"]>[0]) => {
    if (!myTurn) return false;
    if (ctrl.send(action)) { setSent(true); return true; }
    return false;
  };

  /** Fly my card from where it is into the middle slot, then keep it there until the claim is made. */
  const stageOffer = (seat: number, from: R | null) => {
    const s = selRef.current;
    if (!s) return;
    setTarget(seat);
    const root = rootRef.current;
    const to = root ? liveRect(root, "transit") : null;
    if (from && to && validR(from) && validR(to) && !prefersReducedMotion()) {
      hideNow(["tc"]);
      void fly({ face: { c: s.card }, segs: [{ from, to, dur: 260, arc: 24 }], reveal: ["tc"] }).then(() => unhide(["tc"]));
    }
    rr();
  };
  const handRect = (idx: number): R | null => (rootRef.current ? liveRect(rootRef.current, `h:${me}:${idx}`) : null);

  const tapOpp = (seat: number) => {
    if (!eligible(seat)) {
      if (canPass && tr?.seen.includes(seat)) say(`${nameOf(seat, false)} has already seen this card.`);
      else if (canOffer && sel === null) say("Pick a card from your hand first.");
      return;
    }
    if (canOffer) {
      if (!selRef.current) { say("Pick a card from your hand first."); return; }
      if (targetRef.current === seat) return;
      stageOffer(seat, targetRef.current === null ? handRect(selRef.current.idx) : null);
    } else if (canPass) setTarget(seat);
  };
  const handClick = (card: number, idx: number) => {
    if (!v || !canOffer || Date.now() - suppressClick.current < 150) return;
    if (targetRef.current !== null) return; // already staged: use Cancel
    setSel(selRef.current?.idx === idx ? null : { idx, card });
  };
  const cancel = () => { setSel(null); setTarget(null); };
  const claim = (k: number) => {
    if (!v || target === null) return;
    if (canOffer && sel) send({ type: "offer", card: sel.card, to: target, claim: k });
    else if (canPass) send({ type: "pass", to: target, claim: k });
  };

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragSt.current;
    if (!g || !d) return;
    g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h * 0.45}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const evalDrop = (key: string | null): { ok: boolean; why: string } => {
    if (key === null || !key.startsWith("opp:")) return { ok: false, why: "" };
    return { ok: true, why: "" };
  };

  const pointerDown = (card: number, idx: number, ev: PointerEvent) => {
    if (!canOffer || targetRef.current !== null) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const r = toR(el.getBoundingClientRect());
    dragRef.current = { card, idx, x0: ev.clientX, y0: ev.clientY, started: false, r };
    posRef.current = { x: ev.clientX, y: ev.clientY };
    const hover = (x: number, y: number) => {
      const cur = dragSt.current; if (!cur) return;
      let over: string | null = null;
      for (const el2 of document.elementsFromPoint(x, y)) {
        const d = (el2 as HTMLElement).dataset?.drop;
        if (d) { over = d; break; }
      }
      const res = evalDrop(over);
      if (over !== cur.over || res.ok !== cur.ok) setDrag({ ...cur, over, ok: res.ok, why: res.why });
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) {
        d.started = true;
        const w = Math.min(d.r.width * 0.72, 72);
        setSel({ idx: d.idx, card: d.card });
        setDrag({ card: d.card, idx: d.idx, w, h: w * 1.4, over: null, ok: false, why: "" });
      }
      if (d.started) { placeGhost(); hover(e.clientX, e.clientY); }
    };
    const finish = (e: PointerEvent | null) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancelEv);
      const d = dragRef.current; dragRef.current = null;
      const st = dragSt.current;
      if (!d || !d.started || !st) return;
      suppressClick.current = Date.now();
      const gEl = ghostRef.current;
      const rect: R = gEl ? toR(gEl.getBoundingClientRect()) : { left: posRef.current.x - st.w / 2, top: posRef.current.y - st.h / 2, width: st.w, height: st.h };
      const res = e ? evalDrop(st.over) : { ok: false, why: "" };
      if (e && res.ok && st.over) {
        const seat = Number(st.over.slice(4));
        setDrag(null);
        if (eligible(seat)) { stageOffer(seat, rect); return; }
      }
      // Not dropped on a player: the card flies back to where it came from.
      const back = handRect(st.idx);
      setDrag(null);
      setSel(null);
      if (validR(back) && !prefersReducedMotion()) {
        setRetDim(st.idx);
        void fly({ face: { c: st.card }, segs: [{ from: rect, to: back, dur: 230 }] }).then(() => setRetDim(null));
      }
      rr();
    };
    const up = (e: PointerEvent) => finish(e);
    const cancelEv = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelEv);
  };

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="bc bc-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const bottom = me ?? 0;
  const oppSeats = Array.from({ length: v.numPlayers - 1 }, (_, i) => (bottom + 1 + i) % v.numPlayers);
  const dispLag = lag.length ? lag : new Array(v.numPlayers).fill(0);

  // The stage while idle follows the shown view (so a resync or reconnect shows the card in transit).
  const stg: Stage | null = animating ? stage : stageOf(v);
  const stTr = stg?.tr ?? null;
  const stagedFace = sel !== null && target !== null && canOffer && !stTr;

  let p1: string, p1cls = "";
  const sName = (s: number) => nameOf(s, false);
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "gameOver") p1 = "Game over";
  else if (me === null || v.turn !== me) {
    if (v.phase === "offer") p1 = `${sName(v.turn)} is choosing a card to offer…`;
    else if (tr?.peeked) p1 = `${sName(v.turn)} peeked and is choosing who gets it…`;
    else p1 = `${sName(v.turn)} is deciding about ${sName(tr!.holder)}'s claim…`;
  }
  else if (sent || animating) p1 = "…";
  else if (v.phase === "offer") {
    if (sel === null) p1 = "Your turn: pick a card from your hand, then the player who gets it.";
    else if (target === null) p1 = `Give the ${kindName(sel.card)} to a player: drag it onto them or tap them.`;
    else p1 = `Offer it to ${sName(target)}: what do you claim it is? It can be a lie.`;
  } else if (tr!.peeked) {
    p1 = target === null ? `It is a ${kindName(tr!.card as number)}. Pass it to a player who has not seen it.` : `Passing to ${sName(target)}: what do you claim it is? It can be a lie.`;
  } else if (forced) p1 = `${sName(tr!.holder)} claims "${kindName(tr!.claim)}". Everyone else has seen it, so you must say true or false.`;
  else p1 = `${sName(tr!.holder)} claims "${kindName(tr!.claim)}". Is it true? Or peek and pass it on.`;

  const level = ctrl.botLevel;
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const handCounts: Record<number, number> = {};
  v.seats.forEach((s) => { handCounts[s.seat] = s.handCount; });
  const chain = stTr?.chain ?? [];
  const logLines = chain.slice(-3);
  const knows = stTr && me !== null && stTr.seen.includes(me) && stTr.card !== null && stg?.face === null ? stTr.card : null;

  const mode: "none" | "tf" | "claim" = needClaim ? "claim" : canRespond ? "tf" : "none";

  return (
    <div class={`bc bc-page bc-table ${myTurn ? "my-turn" : ""} ${drag ? "bc-dragging" : ""}`} ref={rootRef} data-phase={v.phase} data-testid="table">
      <header class="bc-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={24} />
        <div class="bc-round" aria-live="polite" data-testid="round-info">Cards left <b>{v.seats.reduce((a, s) => a + s.handCount, 0)}</b></div>
        {(level || ctrl.mixedLevels) && !ctrl.setSeatLevel && <label class="bc-botlevel" title="Bot difficulty">
          <span>Bots</span>
          <b aria-label="Bot difficulty">{level ? LEVEL_LABEL[level] : "Mixed"}</b>
        </label>}
        {ctrl.setSeatLevel && ctrl.setLevel && <label class="bc-botlevel" title="Set every bot's difficulty (or use the selector on each bot)">
          <span>Bots</span>
          <select aria-label="All bots difficulty" value={level ?? "mixed"} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== "mixed") ctrl.setLevel!(v as BotLevel); }}>
            {!level && <option value="mixed" disabled>Mixed</option>}
            {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </label>}
      </header>

      <div class="bc-wall">
        <div class="bc-opps" data-testid="opponents" data-n={oppSeats.length}>
          {oppSeats.map((s) => (
            <OppTile key={s} v={v} seat={s} info={names[s]} hid={hid} lag={dispLag[s] ?? 0} nameOf={nameOf} tr={stTr}
              elig={choosingTarget && eligible(s)} dim={choosingTarget && !eligible(s)} picked={target === s}
              dropOver={drag?.over === `opp:${s}`} dropOk={!!drag && eligible(s)} onTap={() => tapOpp(s)} onLevel={ctrl.setSeatLevel} />
          ))}
        </div>

        <div class="bc-mid">
          <div class="bc-deck" data-k="deck" aria-label="Deck"><CardBack class="bc-deck-card" /><CardBack class="bc-deck-card two" /></div>
          <div class="bc-stage" data-testid="stage">
            <div class="bc-cap" data-testid="stage-cap">
              {stTr
                ? <><b>{sName(stTr.holder)}</b> <span class="bc-arrow">→</span> <b>{sName(stTr.receiver)}</b></>
                : stagedFace && target !== null ? <><b>{nameOf(me as number, false)}</b> <span class="bc-arrow">→</span> <b>{sName(target)}</b></> : <span class="muted">{v.phase === "gameOver" ? "Game over" : "No card on its way"}</span>}
            </div>
            <div class="bc-slotrow">
              <div class="bc-tslot" data-k="transit" data-testid="transit">
                {stTr && <div class={`bc-tc ${hid.has("tc") ? "bc-hid" : ""}`} data-k="tc" data-testid="transit-card"><Card c={stg?.face ?? null} /></div>}
                {!stTr && stagedFace && sel && <div class={`bc-tc ${hid.has("tc") ? "bc-hid" : ""}`} data-k="tc" data-testid="transit-card"><CardFace c={sel.card} /></div>}
                {!stTr && !stagedFace && <span class="bc-tempty" />}
              </div>
              <div class="bc-claim" data-testid="claim-bubble">
                {stTr ? <>
                  <span class="bc-cap">{stTr.chain.length > 1 ? "Latest claim" : "Claim"}</span>
                  <BeetleIcon k={stTr.claim} size={40} class="bc-claim-ic" />
                  <b>{kindName(stTr.claim)}</b>
                </> : <span class="bc-claim-empty" />}
              </div>
            </div>
            <ul class="bc-log" data-testid="chain" aria-label="Claims so far">
              {[0, 1, 2].map((i) => {
                const st = logLines[i];
                return <li key={i} class={st ? "" : "empty"}>{st ? <><b>{sName(st.from)}</b> → <b>{sName(st.to)}</b>: "{kindName(st.claim)}"</> : " "}</li>;
              })}
            </ul>
            <div class="bc-know" aria-live="polite">{knows !== null && <>You know it is a <BeetleIcon k={knows} size={16} /> <b>{kindName(knows)}</b></>}</div>
          </div>
        </div>

        <div class="bc-act" data-testid="actions">
          <div class="bc-prompt" role="status" aria-live="polite">
            <p class={`bc-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
            <p class="bc-p2" data-testid="last-move">{lastMove}</p>
          </div>
          <div class="bc-btns">
            {mode === "tf" && (
              <div class="bc-tf">
                <button class="btn primary" data-testid="call-true" onClick={() => send({ type: "call", verdict: true })}>True</button>
                <button class="btn primary" data-testid="call-false" onClick={() => send({ type: "call", verdict: false })}>False</button>
                <button class="btn" data-testid="peek" disabled={forced} title={forced ? "Everyone else has seen it" : "Look at the card, then pass it on"} onClick={() => send({ type: "peek" })}>Peek &amp; pass</button>
              </div>
            )}
            {mode === "claim" && (
              <div class="bc-picker" role="group" aria-label="What do you claim it is?" data-testid="picker">
                {Array.from({ length: NUM_TYPES }, (_, k) => (
                  <button key={k} class="bc-pk" data-testid={`claim-${k}`} aria-label={`Claim ${kindName(k)}`} title={kindName(k)} onClick={() => claim(k)} style={{ "--c1": `var(--k${k}a)`, "--c2": `var(--k${k}b)` }}>
                    <BeetleIcon k={k} size={26} /><span>{k === 7 ? "Horn" : kindShort(k)}</span>
                  </button>
                ))}
                <button class="bc-pk cancel" data-testid="cancel" aria-label="Cancel" onClick={cancel}><span class="x">✕</span><span>Back</span></button>
              </div>
            )}
          </div>
        </div>

        <section class={`bc-me ${myTurn ? "turn" : ""}`} data-testid="me">
          {me !== null && mySv ? (
            <>
              <div class="bc-me-head">
                <span class="bc-turn-dot" aria-hidden="true" />
                <b class="bc-pl-name">{nameOf(me, false)} (you)</b>
                <span class="bc-pl-stat bc-ohand" data-testid={`handcount-${me}`}><CardBack class="bc-mini-back" data-k={`oh:${me}`} /> Hand <b>{Math.max(0, mySv.handCount + (dispLag[me] ?? 0))}</b></span>
                {v.loser === me && <span class="bc-badge bad">lost</span>}
              </div>
              <div class="bc-myrow" data-testid="my-row" aria-label="Your face-up row">
                <span class="bc-cap">Your row</span>
                <RowTokens row={mySv.row} seat={me} hid={hid} big />
              </div>
            </>
          ) : <div class="bc-me-head"><b class="bc-pl-name">Spectating</b></div>}
          <HandRow me={me} hand={hand} hid={hid} sel={canOffer ? sel : null} staged={target !== null && canOffer} drag={drag} retDim={retDim} canAct={canOffer && target === null} onDown={pointerDown} onClick={handClick} />
        </section>
        {me === null && <Spectating ctrl={ctrl} totals={handCounts} />}
      </div>

      {createPortal(<>{topFlyers}</>, document.body)}
      {drag && createPortal(
        <div ref={ghostRef} class={`bc-ghost ${drag.over ? (drag.ok ? "ok" : "bad") : ""}`} style={{ width: drag.w, height: drag.h, "--s": `${drag.w}px` }}>
          <Card c={drag.card} />
        </div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="bc-toast warn" role="status">Reconnecting…</div>}

      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

function OppTile({ v, seat, info, hid, lag, nameOf, tr, elig, dim, picked, dropOver, dropOk, onTap, onLevel }: {
  v: PlayerView; seat: number; info: SeatInfo | undefined; hid: Set<string>; lag: number; nameOf: (s: number, you?: boolean) => string; tr: TransitView | null;
  elig: boolean; dim: boolean; picked: boolean; dropOver: boolean; dropOk: boolean; onTap: () => void; onLevel?: (seat: number, l: BotLevel) => void;
}) {
  const sv = v.seats[seat];
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const turn = v.phase !== "gameOver" && v.turn === seat;
  const n = Math.max(0, sv.handCount + lag);
  const seen = !!tr && tr.seen.includes(seat);
  const danger = sv.row.some((x) => x >= 3);
  return (
    <section class={`bc-opp ${turn ? "turn" : ""} ${elig ? "elig" : ""} ${dim ? "dim" : ""} ${picked ? "picked" : ""} ${dropOver ? (dropOk ? "over ok" : "over bad") : ""} ${danger ? "danger" : ""} ${v.loser === seat ? "lost" : ""}`}
      data-testid={`opp-${seat}`} data-drop={`opp:${seat}`} onClick={onTap} role="button" tabIndex={0} aria-label={`${nameOf(seat, false)}${elig ? ", tap to give the card" : ""}`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } }}>
      <div class="bc-opp-head">
        <span class="bc-turn-dot" aria-hidden="true" />
        <b class="bc-pl-name" title={nameOf(seat, false)}>{nameOf(seat, false).replace(/^Bot /, "")}</b>
        <span class="bc-ohand" data-testid={`handcount-${seat}`} aria-label={`${n} cards in hand`}><CardBack class="bc-mini-back" data-k={`oh:${seat}`} /><b>{n}</b></span>
      </div>
      <div class="bc-opp-tags">
        {isBot && onLevel && info?.botLevel && <LevelSelect compact value={info.botLevel} label={`${nameOf(seat, false)} difficulty`} onChange={(l) => onLevel(seat, l)} />}
        {isBot && !(onLevel && info?.botLevel) && <span class="bc-badge">bot{info?.botLevel ? <span class="bc-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
        {away && <span class="bc-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        {tr && tr.receiver === seat && <span class="bc-badge recv">{tr.peeked ? "peeked" : "has it"}</span>}
        {tr && seen && tr.receiver !== seat && <span class="bc-badge seen" title="Has looked at the card">saw it</span>}
      </div>
      <div class="bc-opp-row"><RowTokens row={sv.row} seat={seat} hid={hid} /></div>
    </section>
  );
}

function HandRow({ me, hand, hid, sel, staged, drag, retDim, canAct, onDown, onClick }: {
  me: number | null; hand: number[]; hid: Set<string>; sel: { idx: number; card: number } | null; staged: boolean; drag: DragSt | null; retDim: number | null; canAct: boolean;
  onDown: (card: number, idx: number, e: PointerEvent) => void; onClick: (card: number, idx: number) => void;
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
  const rowsMax = narrow ? 2 : 1;
  const rows = narrow && n > 8 ? 2 : 1;
  const per = Math.max(1, Math.ceil(n / rows));
  const cardW = narrow ? Math.min(60, w * 0.16) : Math.min(84, w * 0.07);
  const ov = per > 1 ? Math.max(0, (per * cardW - w) / (per - 1)) : 0;
  const lines: number[][] = [];
  for (let r = 0; r < rows; r++) lines.push(Array.from({ length: Math.min(per, n - r * per) }, (_, i) => r * per + i));
  return (
    <div class="bc-handwrap" ref={wrap} data-rows={rows} style={{ "--cw": `${cardW}px`, "--ov": `${ov}px`, height: `${rowsMax * cardW * 1.4 + (rowsMax - 1) * 4 + 14}px` }} data-k={`hand:${me}`} data-testid="hand">
      {lines.map((ids, r) => (
        <div key={r} class="bc-hand">
          {ids.map((i) => {
            const card = hand[i];
            const key = `h:${me}:${i}`;
            const isSel = sel?.idx === i;
            const dim = (drag && drag.idx === i) || retDim === i || (staged && isSel);
            return (
              <div key={i} class={`bc-hc ${hid.has(key) ? "bc-hid" : ""} ${dim ? "dim" : ""} ${isSel ? "sel" : ""} ${canAct ? "act" : ""}`}
                data-k={key} data-testid={`hand-${i}`} data-card={card} role="button" aria-pressed={isSel} aria-label={`${TYPE_NAMES[card]}`}
                tabIndex={canAct ? 0 : -1} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(card, i); } }}
                onPointerDown={(e) => onDown(card, i, e)} onClick={() => onClick(card, i)} onContextMenu={(e) => e.preventDefault()}>
                <CardFace c={card} />
              </div>
            );
          })}
        </div>
      ))}
      {n === 0 && <span class="bc-hand-empty">No cards in hand</span>}
    </div>
  );
}
