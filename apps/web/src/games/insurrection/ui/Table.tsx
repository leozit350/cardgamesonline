import { LevelSelect } from "../../../shared/SeatLevels";
import {
  ACTIONS, ACTION_KINDS, ASSASSINATE_COST, OVERTHROW_COST, ROLE_NAMES, WINDOW_MS,
  type Action, type ActionKind, type BotLevel, type GameEvent, type PlayerView, type SeatInfo,
} from "@cgo/insurrection-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { actionName, buildPlan, describe, type Fx, type Group, type LineKind, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { CardBack, CardFace, Coin, Logo, RoleIcon, roleName } from "./Art";
import { Presence, Spectating } from "./Presence";
import { Quickref } from "./Quickref";
import { useRules } from "./dock";
import { GameOver } from "./Results";

const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

interface Line { id: number; text: string; kind: LineKind }
interface Claim { role: number; st: "claimed" | "proved" | "caught" }
interface DragSt { kind: ActionKind; over: number | null }

const TARGETED: ActionKind[] = ["steal", "assassinate", "overthrow"];
const ACTION_ORDER: ActionKind[] = ["income", "aid", "tax", "steal", "assassinate", "exchange", "overthrow"];
const ACTION_SUB: Record<ActionKind, string> = {
  income: "+1 coin", aid: "+2 · Treasurer can block", tax: "+3 coins", steal: "take 2", assassinate: `pay ${ASSASSINATE_COST}`, exchange: "swap cards", overthrow: `pay ${OVERTHROW_COST}`,
};

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

function linesFromLog(v: PlayerView, nameOf: (s: number, you?: boolean) => string): Line[] {
  let from = 0;
  v.log.forEach((e, i) => { if (e.type === "turn" || e.type === "start") from = i + 1; });
  const out: Line[] = [];
  v.log.slice(from).forEach((e, i) => { const d = describe(e, nameOf, v.viewer); if (d) out.push({ id: i, text: d.text, kind: d.kind }); });
  return out.slice(-6);
}

function claimsFromLog(v: PlayerView): (Claim | null)[] {
  const c: (Claim | null)[] = new Array(v.numPlayers).fill(null);
  for (const e of v.log) {
    if (e.type === "action") c[e.seat] = e.claim !== null ? { role: e.claim, st: "claimed" } : null;
    else if (e.type === "block") c[e.seat] = { role: e.role, st: "claimed" };
    else if (e.type === "proven") c[e.seat] = { role: e.role, st: "proved" };
    else if (e.type === "failed") c[e.seat] = { role: e.role, st: "caught" };
  }
  return c;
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
  const [lag, setLag] = useState<number[]>([]);
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lines, setLines] = useState<Line[]>([]);
  const lineId = useRef(0);
  const freshRef = useRef(true);
  const [claims, setClaims] = useState<(Claim | null)[]>([]);
  const [flash, setFlash] = useState<Record<number, string>>({});
  const [winEnd, setWinEnd] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [pick, setPick] = useState<ActionKind | null>(null);
  const [loseSel, setLoseSel] = useState<number | null>(null);
  const [keepSel, setKeepSel] = useState<number[]>([]);
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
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

  const applyFx = (fx: Fx) => {
    switch (fx.t) {
      case "fresh": freshRef.current = true; break;
      case "line": {
        const mk = (): Line => ({ id: ++lineId.current, text: fx.text, kind: fx.kind });
        if (freshRef.current) { freshRef.current = false; setLines([mk()]); } else setLines((l) => [...l, mk()].slice(-6));
        break;
      }
      case "claim": setClaims((c) => c.map((x, i) => (i === fx.seat ? (fx.role === null ? null : { role: fx.role, st: fx.st }) : x))); break;
      case "lag": setLag((l) => l.map((x, i) => (i === fx.seat ? x + fx.amt : x))); break;
      case "flash": {
        setFlash((f) => ({ ...f, [fx.seat]: fx.cls }));
        setTimeout(() => setFlash((f) => { const n = { ...f }; if (n[fx.seat] === fx.cls) delete n[fx.seat]; return n; }), 1100);
        break;
      }
    }
  };

  const runGroup = async (g: Group, root: HTMLElement, snap: Map<string, R>) => {
    const resolve = (key: string, role: "from" | "to"): R | null => {
      if (role === "from") return snap.get(key) ?? liveRect(root, key);
      return liveRect(root, key) ?? snap.get(key) ?? null;
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.land) setLag((l) => l.map((x, i) => (i === sf.land!.seat ? x - sf.land!.amt : x)));
    };
    g.fx.forEach(applyFx);
    const jobs: Promise<void>[] = [];
    for (const sf of g.fl) {
      const segs: Seg[] = [];
      let ok = true;
      for (const s of sf.segs) {
        const from = s.from === "stage" ? liveRect(root, "stage") : resolve(s.from, "from");
        const to = resolve(s.to, "to");
        if (!validR(from) || !validR(to)) { ok = false; break; }
        segs.push({ from, to, dur: s.dur, delay: s.delay, arc: s.arc, flip: s.flip });
      }
      if (!ok) { land(sf); continue; }
      jobs.push(fly({ face: sf.face, segs }).then(() => land(sf)));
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
        let startEv: GameEvent | undefined;
        if (shownRef.current === null && ctrl.queue.length > 1) {
          // Nothing shown yet: jump to the latest view, but never lose a deal that came with a skipped update.
          const dropped = ctrl.queue.splice(0, ctrl.queue.length - 1);
          for (const d of dropped) { const r = d.events.find((x) => x.type === "start"); if (r) startEv = r; }
        }
        const u = ctrl.queue.shift()!;
        const isFresh = (vw: PlayerView) => vw.version === 0 && vw.phase === "action";
        const synth = (): GameEvent => ({ type: "start", first: u.view.turn, coins: u.view.seats.map((s) => s.coins), influence: 2 });
        const old = shownRef.current;
        if (startEv && !u.events.some((x) => x.type === "start") && isFresh(u.view)) u.events = [startEv, ...u.events];
        // Every game start is dealt: also when the first thing we see is a fresh game, and after a rematch.
        if (isFresh(u.view) && !u.events.some((x) => x.type === "start") && (!old || old.phase === "gameOver" || old.version > 0)) u.events = [synth(), ...u.events];
        if (u.windowInMs !== undefined && u.view.phase === "window") setWinEnd(u.at + u.windowInMs); else setWinEnd(null);
        const root = rootRef.current;
        const dealing = u.events.some((e) => e.type === "start");
        const canAnim = !prefersReducedMotion() && document.visibilityState === "visible" && u.events.length > 0 && ctrl.queue.length < 4 && (!!old || dealing);
        const plan = canAnim ? buildPlan(u.events, old, u.view, nameOf) : null;
        const snap = new Map<string, R>();
        if (root && canAnim) root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => { snap.set(el.dataset.k!, toR(el.getBoundingClientRect())); });
        shownRef.current = u.view;
        setSent(false);
        setPick(null);
        setLoseSel(null);
        setKeepSel([]);
        if (!plan || !plan.groups.length) {
          setHid(new Set()); setLag([]); setShown(u.view);
          setLines(linesFromLog(u.view, nameOf)); setClaims(claimsFromLog(u.view));
          freshRef.current = false;
          continue;
        }
        if (!old) setClaims(claimsFromLog({ ...u.view, log: [] }));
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
        setF([]);
        doneRef.current.forEach((r) => r());
        doneRef.current.clear();
        setAnimating(false);
      }
    } finally { busy.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, nameOf]);

  useEffect(() => { void pump(); }, [tick, pump]);
  useEffect(() => { if (ctrl.lastError) { setSent(false); say(ctrl.lastError); } }, [ctrl.lastError, tick]);
  useEffect(() => {
    if (winEnd === null) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(t);
  }, [winEnd]);

  // ---------------------------------------------------------------- derived state
  const v = shown;
  const me = v?.viewer ?? null;
  const mySv = v && me !== null ? v.seats[me] : null;
  const hand = mySv?.hand ?? [];
  const myRev = mySv?.revealed ?? [];
  const pend = v?.pending ?? null;
  const idle = !animating && !sent;
  const myTurn = !!v && me !== null && v.phase === "action" && v.turn === me && idle;
  const myWindow = !!v && me !== null && v.phase === "window" && !!pend && pend.eligible.includes(me) && !pend.passed.includes(me) && idle;
  const myLose = !!v && me !== null && v.phase === "lose" && pend?.loser === me && idle;
  const myKeep = !!v && me !== null && v.phase === "exchange" && pend?.actor === me && !!v.exchangeCards && idle;
  const myCoins = mySv ? mySv.coins - (lag[me as number] ?? 0) : 0;
  const lagOf = (s: number) => lag[s] ?? 0;

  const send = (action: Action): boolean => {
    if (!idle) return false;
    if (ctrl.send(action)) { setSent(true); return true; }
    return false;
  };
  const liveTargets = v ? v.seats.filter((s) => s.alive && s.seat !== me).map((s) => s.seat) : [];

  const whyNot = (k: ActionKind): string | null => {
    if (!v || !mySv) return "";
    const info = ACTIONS[k];
    if (v.mustOverthrow && k !== "overthrow") return `You hold ${mySv.coins} coins: you must overthrow someone.`;
    if (mySv.coins < info.cost) return `${info.label} costs ${info.cost} coins.`;
    return null;
  };
  const doAction = (k: ActionKind, target?: number) => send(target === undefined ? { type: "act", kind: k } : { type: "act", kind: k, target });
  const actClick = (k: ActionKind) => {
    if (!myTurn || Date.now() - suppressClick.current < 200) return;
    const w = whyNot(k);
    if (w) { say(w); return; }
    if (!TARGETED.includes(k)) { doAction(k); return; }
    if (liveTargets.length === 1) { doAction(k, liveTargets[0]); return; }
    setPick(pick === k ? null : k);
  };
  const oppClick = (seat: number) => {
    if (!myTurn || !pick || !liveTargets.includes(seat)) return;
    const k = pick;
    setPick(null);
    doAction(k, seat);
  };

  // dragging an action onto an opponent
  const actPointerDown = (k: ActionKind, ev: PointerEvent) => {
    if (!myTurn || !TARGETED.includes(k) || whyNot(k) || liveTargets.length < 2) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const x0 = ev.clientX, y0 = ev.clientY;
    let started = false;
    posRef.current = { x: x0, y: y0 };
    const hover = (x: number, y: number) => {
      let over: number | null = null;
      for (const el of document.elementsFromPoint(x, y)) {
        const d = (el as HTMLElement).dataset?.drop;
        if (d && d.startsWith("opp:")) { const s = Number(d.slice(4)); if (liveTargets.includes(s)) { over = s; break; } }
      }
      if (dragSt.current && dragSt.current.over !== over) setDrag({ kind: k, over });
    };
    const place = () => { const g = ghostRef.current; if (g) g.style.transform = `translate(${posRef.current.x - 50}px,${posRef.current.y - 52}px)`; };
    const move = (e: PointerEvent) => {
      posRef.current = { x: e.clientX, y: e.clientY };
      if (!started && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) { started = true; setDrag({ kind: k, over: null }); setPick(null); }
      if (started) { place(); hover(e.clientX, e.clientY); }
    };
    const finish = (e: PointerEvent | null) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (!started) return;
      suppressClick.current = Date.now();
      const st = dragSt.current;
      setDrag(null);
      if (e && st && st.over !== null) doAction(k, st.over);
      else if (e) say("Drop the action on an opponent, or tap the action and then an opponent.");
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  useEffect(() => { const g = ghostRef.current; if (g && drag) g.style.transform = `translate(${posRef.current.x - 50}px,${posRef.current.y - 52}px)`; }, [drag]);

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="ins ins-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const bottom = me ?? 0;
  const oppSeats = Array.from({ length: v.numPlayers - 1 }, (_, i) => (bottom + 1 + i) % v.numPlayers);
  const claimOf = (s: number) => claims[s] ?? null;
  const holds = (r: number) => hand.includes(r);
  const level = ctrl.botLevel;
  const winLeft = winEnd !== null ? Math.max(0, winEnd - nowMs) : null;
  const winFrac = winLeft !== null && v.phase === "window" ? Math.min(1, winLeft / WINDOW_MS) : 0;

  // prompt
  let p1: string, p1cls = "";
  const action = pend ? actionName(pend.kind) : "";
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "gameOver") p1 = "Game over";
  else if (animating) p1 = "…";
  else if (me === null) p1 = v.phase === "window" ? "Players are responding…" : `${nameOf(v.turn, false)} is playing…`;
  else if (myTurn) p1 = pick ? `${actionName(pick)}: tap or drop on an opponent to target.` : v.mustOverthrow ? `You hold ${mySv!.coins} coins: you must overthrow someone.` : "Your turn: pick an action.";
  else if (myLose) p1 = loseSel === null ? "You lose an influence: tap the card you give up." : `Give up the ${roleName(hand[loseSel])}?`;
  else if (myKeep) p1 = "Choose the cards you keep.";
  else if (myWindow && pend) {
    if (pend.stage === "block") p1 = pend.kind === "aid" ? `${nameOf(pend.actor)} ask${pend.actor === me ? "" : "s"} for Foreign Aid. Block it?` : `${nameOf(pend.actor)} ${pend.kind === "steal" ? "steals from" : "assassinates"} you. Block it?`;
    else if (pend.stage === "challengeAction") p1 = `${nameOf(pend.actor)} claim${pend.actor === me ? "" : "s"} the ${roleName(pend.claim as number)}. Challenge?`;
    else p1 = `${nameOf(pend.blocker as number)} block${pend.blocker === me ? "" : "s"} as the ${roleName(pend.blockRole as number)}. Challenge?`;
  } else if (sent) p1 = "…";
  else if (v.phase === "window" && pend) {
    const passed = me !== null && pend.passed.includes(me);
    p1 = passed ? "You allowed it. Waiting for the others…" : me !== null && pend.eligible.includes(me) ? "…" : `${action}: waiting for responses…`;
  } else if (v.phase === "lose" && pend?.loser != null) p1 = `${nameOf(pend.loser, false)} must give up an influence…`;
  else if (v.phase === "exchange" && pend) p1 = `${nameOf(pend.actor, false)} is choosing cards…`;
  else p1 = `${nameOf(v.turn, false)} is thinking…`;

  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });

  // my two card slots: lost cards first, then live ones
  const slot = (i: number): { role: number; lost: boolean } | null => {
    if (i < myRev.length) return { role: myRev[i], lost: true };
    const h = hand[i - myRev.length];
    return h === undefined ? null : { role: h, lost: false };
  };
  const stageBlock = pend && pend.stage === "block";
  const rules = useRules();
  const targetMode = !!pick || !!drag;

  return (
    <div class={`ins ins-page ins-table ${rules.showDock ? "ins-docked" : ""} ${myTurn ? "my-turn" : ""} ${drag ? "ins-dragging" : ""}`} ref={rootRef} data-phase={v.phase} data-testid="table">
      <header class="ins-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={24} />
        <div class="ins-round" aria-live="polite" data-testid="round-info">Turn {v.turnNo + 1}</div>
        {(level || ctrl.mixedLevels) && !ctrl.setSeatLevel && <label class="ins-botlevel" title="Bot difficulty">
          <span>Bots</span>
          <b aria-label="Bot difficulty">{level ? LEVEL_LABEL[level] : "Mixed"}</b>
        </label>}
        {ctrl.setSeatLevel && ctrl.setLevel && <label class="ins-botlevel" title="Set every bot's difficulty (or use the selector on each bot)">
          <span>Bots</span>
          <select aria-label="All bots difficulty" value={level ?? "mixed"} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== "mixed") ctrl.setLevel!(v as BotLevel); }}>
            {!level && <option value="mixed" disabled>Mixed</option>}
            {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </label>}
        <Quickref />
      </header>

      <div class="ins-wall">
        <div class="ins-opps" data-testid="opponents">
          {oppSeats.map((s) => {
            const sv = v.seats[s];
            const info: SeatInfo | undefined = names[s];
            const isBot = info?.kind === "bot";
            const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
            const turn = sv.alive && ((v.phase === "action" && v.turn === s) || (v.phase === "lose" && pend?.loser === s) || (v.phase === "exchange" && pend?.actor === s));
            const asked = v.phase === "window" && !!pend && pend.eligible.includes(s) && !pend.passed.includes(s);
            const cl = claimOf(s);
            const canTarget = (pick !== null || drag !== null) && sv.alive && myTurn;
            const over = drag?.over === s;
            return (
              <section key={s} class={`ins-opp ${turn ? "turn" : ""} ${!sv.alive ? "out" : ""} ${canTarget ? "target" : ""} ${over ? "over" : ""} ${flash[s] ? `fx-${flash[s]}` : ""} ${v.winner === s ? "won" : ""}`}
                data-drop={`opp:${s}`} data-testid={`opp-${s}`} onClick={() => oppClick(s)} role={canTarget ? "button" : undefined} aria-label={canTarget ? `Target ${nameOf(s, false)}` : undefined}>
                <div class="ins-opp-head">
                  <span class="ins-turn-dot" aria-hidden="true" />
                  <b class="ins-pl-name" title={nameOf(s, false)}>{nameOf(s, false)}</b>
                </div>
                <div class="ins-opp-tags">
                  {!sv.alive && <span class="ins-badge out">out</span>}
                  {sv.alive && isBot && ctrl.setSeatLevel && info?.botLevel && <LevelSelect compact value={info.botLevel} label={`${nameOf(s, false)} difficulty`} onChange={(l) => ctrl.setSeatLevel!(s, l)} />}
                  {sv.alive && isBot && !(ctrl.setSeatLevel && info?.botLevel) && <span class="ins-badge">bot{info?.botLevel ? <span class="ins-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
                  {sv.alive && away && <span class="ins-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
                  {sv.alive && asked && <span class="ins-badge ask">asked</span>}
                </div>
                <div class="ins-opp-row">
                  <span class="ins-coins" data-testid={`coins-${s}`} aria-label={`${sv.coins - lagOf(s)} coins`}><span class="ins-coin-k" data-k={`coin:${s}`}><Coin /></span><b>{Math.max(0, sv.coins - lagOf(s))}</b></span>
                  <span class={`ins-claim ${cl ? cl.st : ""}`} data-testid={`claim-${s}`} title={cl ? `${cl.st === "claimed" ? "Claimed" : cl.st === "proved" ? "Proved" : "Caught bluffing"}: ${ROLE_NAMES[cl.role]}` : undefined}>
                    {cl && <><RoleIcon r={cl.role} size={16} /><i>{cl.st === "proved" ? "✓" : cl.st === "caught" ? "✗" : "?"}</i></>}
                  </span>
                </div>
                <div class="ins-opp-cards">
                  {[0, 1].map((i) => {
                    const key = `cs:${s}:${i}`;
                    const lost = i < sv.revealed.length;
                    return (
                      <div key={i} class={`ins-cslot ${hid.has(key) ? "ins-hid" : ""}`} data-k={key} data-testid={`oc-${s}-${i}`}>
                        {lost ? <CardFace r={sv.revealed[i]} class="lost" /> : <CardBack />}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <div class="ins-mid">
          <div class="ins-side">
            <div class="ins-deck" data-k="deck" aria-label={`Court deck: ${v.deckCount} cards`}><CardBack class="ins-deck-card" /><CardBack class="ins-deck-card two" /><b class="ins-deck-n" data-testid="deck-count">{v.deckCount}</b></div>
            <div class="ins-treasury" data-k="treasury" aria-label="Treasury"><Coin /><Coin class="b" /><Coin class="c" /><span class="ins-cap">Treasury</span></div>
          </div>
          <div class="ins-stage-wrap">
            <div class="ins-stage" data-k="stage" aria-hidden="true"><span>revealed cards show here</span></div>
          </div>
          <div class="ins-log" data-testid="timeline" role="log" aria-live="polite">
            {lines.map((l) => <p key={l.id} class={`ins-line ${l.kind}`}>{l.text}</p>)}
          </div>
        </div>

        <div class="ins-winbar" data-testid="window-bar" aria-hidden={v.phase !== "window"}>
          <i style={{ width: `${winFrac * 100}%` }} class={winFrac < 0.3 ? "low" : ""} />
          <span>{v.phase === "window" && winLeft !== null ? `${Math.ceil(winLeft / 1000)} s` : ""}</span>
        </div>

        <div class="ins-prompt" role="status" aria-live="polite">
          <p class={`ins-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
        </div>

        <div class="ins-acts" data-testid="actions">
          {myWindow && pend && (
            <div class="ins-resp">
              <button class="btn ins-allow" data-testid="resp-allow" onClick={() => send({ type: "allow" })}>Allow</button>
              {(pend.stage === "challengeAction" || pend.stage === "challengeBlock") && (
                <button class="btn primary" data-testid="resp-challenge" onClick={() => send({ type: "challenge" })}>
                  Challenge<small>{roleName((pend.stage === "challengeAction" ? pend.claim : pend.blockRole) as number)}</small>
                </button>
              )}
              {stageBlock && ACTIONS[pend.kind].blockers.map((r) => (
                <button key={r} class="btn primary" data-testid={`resp-block-${r}`} aria-label={`Block as ${roleName(r)}${holds(r) ? "" : " (you don't hold it: bluff)"}`} onClick={() => send({ type: "block", role: r })}>
                  <RoleIcon r={r} size={16} /> Block<small>{roleName(r)}{holds(r) ? "" : " · bluff"}</small>
                </button>
              ))}
            </div>
          )}
          {myLose && (
            <div class="ins-resp">
              <button class="btn primary" data-testid="lose-confirm" disabled={loseSel === null} onClick={() => loseSel !== null && send({ type: "lose", card: loseSel })}>{loseSel === null ? "Pick a card" : `Give up ${roleName(hand[loseSel])}`}</button>
            </div>
          )}
          {!myWindow && !myLose && (
            <div class={`ins-grid ${myTurn ? "on" : ""}`}>
              {ACTION_ORDER.map((k) => {
                const info = ACTIONS[k];
                const claim = info.claim;
                const bluff = claim !== null && me !== null && !holds(claim);
                const disabled = !myTurn || !!whyNot(k);
                const label = `${info.label}${claim !== null ? ` (claim ${roleName(claim)}${bluff ? ", you don't hold it: bluff" : ", you hold it"})` : ""}`;
                return (
                  <button key={k} class={`btn ins-act ${bluff ? "bluff" : ""} ${claim !== null && !bluff ? "own" : ""} ${pick === k ? "sel" : ""}`} data-testid={`act-${k}`} aria-disabled={disabled} aria-label={label} title={label}
                    style={TARGETED.includes(k) ? { touchAction: myTurn ? "none" : undefined } : undefined}
                    onPointerDown={(e) => actPointerDown(k, e)} onClick={() => actClick(k)} data-disabled={disabled ? "1" : undefined}>
                    <span class="ins-act-n">{claim !== null && <RoleIcon r={claim} size={14} />}{info.label}</span>
                    <small>{k === "aid" ? "+2" : ACTION_SUB[k]}</small>
                    <em>{claim === null ? "" : bluff ? "bluff" : "yours"}</em>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <section class={`ins-me ${myTurn || myLose || myWindow || myKeep ? "turn" : ""} ${me !== null && flash[me] ? `fx-${flash[me]}` : ""} ${mySv && !mySv.alive ? "out" : ""}`} data-testid="me">
          {me !== null && mySv ? (
            <div class="ins-me-head">
              <span class="ins-turn-dot" aria-hidden="true" />
              <b class="ins-pl-name">{nameOf(me, false)} (you)</b>
              <span class="ins-coins big" data-testid="my-coins"><span class="ins-coin-k" data-k={`coin:${me}`}><Coin /></span><b>{Math.max(0, myCoins)}</b></span>
              {!mySv.alive && <span class="ins-badge out">out</span>}
              {claimOf(me) && <span class={`ins-claim ${claimOf(me)!.st}`}><RoleIcon r={claimOf(me)!.role} size={16} /><i>{claimOf(me)!.st === "proved" ? "✓" : claimOf(me)!.st === "caught" ? "✗" : "?"}</i></span>}
            </div>
          ) : <div class="ins-me-head"><b class="ins-pl-name">Spectating</b></div>}
          <div class="ins-mycards" data-testid="hand">
            {[0, 1].map((i) => {
              const sl = me !== null ? slot(i) : null;
              const key = `cs:${me ?? 0}:${i}`;
              const li = i - myRev.length;
              const choosable = myLose && sl && !sl.lost;
              return (
                <div key={i} class={`ins-myslot ${hid.has(key) ? "ins-hid" : ""} ${choosable ? "choose" : ""} ${loseSel === li && choosable ? "sel" : ""}`} data-k={key} data-testid={`mycard-${i}`}
                  role={choosable ? "button" : undefined} tabIndex={choosable ? 0 : -1} aria-label={sl ? `${roleName(sl.role)}${sl.lost ? " (lost)" : ""}` : "empty"}
                  onClick={() => { if (choosable) setLoseSel(li); }} onKeyDown={(e) => { if (choosable && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setLoseSel(li); } }}>
                  {sl ? <CardFace r={sl.role} class={sl.lost ? "lost" : ""} /> : me === null ? <CardBack /> : <span class="ins-empty-slot" />}
                  {sl && sl.lost && <span class="ins-lost-tag">lost</span>}
                </div>
              );
            })}
          </div>
        </section>
        {me === null && <Spectating ctrl={ctrl} />}
      </div>

      {myKeep && v.exchangeCards && (
        <div class="ins-overlay" role="dialog" aria-modal="true" aria-label="Exchange" data-testid="exchange">
          <div class="ins-panel">
            <h2>Exchange</h2>
            <p class="muted">Keep {hand.length} card{hand.length === 1 ? "" : "s"}; the rest go back to the court deck.</p>
            <div class="ins-keeprow">
              {v.exchangeCards.map((r, i) => {
                const on = keepSel.includes(i);
                return (
                  <button key={i} class={`ins-keep ${on ? "on" : ""}`} data-testid={`keep-${i}`} aria-pressed={on} aria-label={`${roleName(r)}${i >= hand.length ? " (drawn)" : " (yours)"}${on ? ", keeping" : ""}`}
                    onClick={() => setKeepSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : s.length < hand.length ? [...s, i] : [...s.slice(1), i]))}>
                    <CardFace r={r} />
                    <span>{i >= hand.length ? "drawn" : "yours"}</span>
                  </button>
                );
              })}
            </div>
            <div class="btn-row"><button class="btn primary" data-testid="keep-confirm" disabled={keepSel.length !== hand.length} onClick={() => send({ type: "keep", keep: keepSel.slice().sort((a, b) => a - b) })}>Keep {keepSel.length}/{hand.length}</button></div>
          </div>
        </div>
      )}

      {createPortal(<>{topFlyers}</>, document.body)}
      {drag && createPortal(<div ref={ghostRef} class="ins-ghost"><b>{actionName(drag.kind)}</b><small>{drag.over !== null ? `→ ${nameOf(drag.over, false)}` : "drop on an opponent"}</small></div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="ins-toast warn" role="status">Reconnecting…</div>}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

export { ACTION_KINDS };
