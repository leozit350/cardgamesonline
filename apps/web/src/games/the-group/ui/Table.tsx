import { LevelSelect } from "../../../shared/SeatLevels";
import { ANIM_MS, taskById, trickWinner, type BotLevelName, type Card as CardT, type Fact, type GameEvent, type PlayerView, type Play, type SeatInfo, type TaskStatus } from "@cgo/the-group-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Face, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { buildPlan, type Group, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Card, CardBack, FlagIcon, Logo, Mark, SUIT, SuitIcon, TaskCard, cardName } from "./Art";
import { FACT_LABEL, canCommunicate, captainBarred, commCards, factSentence, kindHelp, legalCards, modifierText, progressHint } from "./logic";
import { CardTracker, HelpSheet, TaskSheet, TrickSheet } from "./Sheets";
import { Presence, Spectating } from "./Presence";
import { MissionEnd } from "./Results";
import { MissionPicker } from "./MissionPicker";

const LEVEL_LABEL: Record<BotLevelName, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };

/** What is being dragged. */
type Src = { k: "card"; id: number } | { k: "task"; i: number };
interface DragSt { src: Src; face: Face; w: number; h: number; over: string | null; ok: boolean; why: string; settled: boolean }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const wins = (v: PlayerView, s: number) => v.tricks.filter((t) => t.winner === s).length;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Largest task-card width (3:2) so that `m` cards fit in a box without scrolling. */
function fitOffer(m: number, W: number, H: number): number {
  const gap = 8;
  let best = 0;
  for (let c = 1; c <= Math.max(1, m); c++) {
    const rows = Math.ceil(m / c);
    best = Math.max(best, Math.min((W - gap * (c - 1)) / c, ((H - gap * (rows - 1)) / rows) * 1.5));
  }
  return Math.max(60, Math.floor(Math.min(best, 200)));
}

/** Where the played card of `rel` (0 = bottom seat) lies in the trick area, in percent. */
function slotPos(rel: number, n: number): { x: number; y: number } {
  if (rel === 0) return { x: 50, y: 79 };
  const t = (rel - 0.5) / (n - 1);
  return { x: t * 100, y: 24 + 17 * (1 - Math.sin(Math.PI * t)) };
}

interface Ctx {
  v: PlayerView;
  bottom: number;
  me: number | null;
  hid: Set<string>;
  dim: Set<string>;
  lag: number[];
  wonLag: number[];
  held: Set<number>;
  pulse: Map<number, TaskStatus>;
  board: Play[];
  names: SeatInfo[];
  onLevel?: (seat: number, l: BotLevelName) => void;
  nameOf: (s: number, you?: boolean) => string;
  drag: DragSt | null;
  sel: number | null;
  selTask: number | null;
  commOn: boolean;
  commCard: number | null;
  canPlay: boolean;
  canPass: boolean;
  passTo: number;
  canDraft: boolean;
  canComm: boolean;
  legal: Set<number>;
  facts: Map<number, Fact[]>;
  offerW: number;
  on: {
    handDown: (c: CardT, e: PointerEvent) => void;
    handClick: (c: CardT) => void;
    taskDown: (i: number, e: PointerEvent) => void;
    taskClick: (i: number) => void;
    infoTask: (seat: number, i: number) => void;
    openHelp: () => void;
    commSlot: () => void;
  };
}

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const [rr] = useRerender();
  const rootRef = useRef<HTMLDivElement>(null);
  const centreRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<PlayerView | null>(null);
  const [picking, setPicking] = useState(false);
  const shownRef = useRef<PlayerView | null>(null);
  const busy = useRef(false);
  const [animating, setAnimating] = useState(false);
  const [sent, setSent] = useState(false);
  const [hid, setHid] = useState<Set<string>>(new Set());
  const [lag, setLag] = useState<number[]>([]);
  const [wonLag, setWonLag] = useState<number[]>([]);
  const [held, setHeld] = useState<Set<number>>(new Set());
  const [pulse, setPulse] = useState<Map<number, TaskStatus>>(new Map());
  const [board, setBoardState] = useState<Play[]>([]);
  const boardRef = useRef<Play[]>([]);
  const setBoard = (b: Play[]) => { boardRef.current = b; setBoardState(b); };
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lastMove, setLastMove] = useState("");
  const [sel, setSelState] = useState<number | null>(null);
  const selRef = useRef<number | null>(null);
  const setSel = (s: number | null) => { selRef.current = s; setSelState(s); };
  const [selTask, setSelTaskState] = useState<number | null>(null);
  const selTaskRef = useRef<number | null>(null);
  const setSelTask = (s: number | null) => { selTaskRef.current = s; setSelTaskState(s); };
  const [commOn, setCommOnState] = useState(false);
  const commRef = useRef(false);
  const setCommOn = (b: boolean) => { commRef.current = b; setCommOnState(b); if (!b) setFact(null); };
  const [fact, setFact] = useState<Fact | null>(null);
  const [note, setNote] = useState("");
  const [autoKey, setAutoKey] = useState<string | null>(null); // "no reveal" is answered automatically for this mission
  const [predSel, setPredSel] = useState<number | null>(null);
  const [dirSel, setDirSel] = useState<"left" | "right">("left");
  const [sheet, setSheet] = useState<"trick" | "cards" | "help" | null>(null);
  const [taskSheet, setTaskSheet] = useState<{ seat: number; i: number } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const [retDim, setRetDim] = useState<Set<string>>(new Set());
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ src: Src; key: string; x0: number; y0: number; started: boolean; r: R; face: Face } | null>(null);
  const suppressClick = useRef(0);
  const ownFrom = useRef(new Map<string, R>());
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [endEv, setEndEv] = useState<Extract<GameEvent, { type: "missionEnd" }> | null>(null);

  const names = ctrl.seats;
  const nameOf = useCallback((seat: number, you = true) => {
    if (you && seat === shownRef.current?.viewer) return "You";
    return names[seat]?.name ?? `Seat ${seat + 1}`;
  }, [names]);

  const say = (t: string) => {
    setNote(t);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 4200);
  };

  useLayoutEffect(() => {
    const el = centreRef.current;
    if (!el) return;
    const upd = () => { const r = el.getBoundingClientRect(); setBox((b) => (Math.abs(b.w - r.width) > 1 || Math.abs(b.h - r.height) > 1 ? { w: r.width, h: r.height } : b)); };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const describe = useCallback((e: GameEvent): string | null => {
    const w = (s: number) => nameOf(s);
    const verb = (s: number, a: string, b: string) => (s === shownRef.current?.viewer ? a : b);
    const v = shownRef.current;
    switch (e.type) {
      case "taskTaken": return `${w(e.seat)} ${verb(e.seat, "take", "takes")}: ${taskById(e.id).text}`;
      case "taskPassed": return `${w(e.seat)} ${verb(e.seat, "pass", "passes")} on the tasks`;
      case "signalVote": return e.choice === "none" ? `${w(e.seat)} ${verb(e.seat, "decline", "declines")} the distress signal` : `${w(e.seat)} ${verb(e.seat, "agree", "agrees")} to the distress signal (pass ${e.choice})`;
      case "signalOff": return "No distress signal this attempt";
      case "signalDone": return `Everyone passed one card to the ${e.direction}`;
      case "predicted": return e.n === null ? `${w(e.seat)} ${verb(e.seat, "lock", "locks")} in a secret prediction` : `${w(e.seat)} ${verb(e.seat, "predict", "predicts")} ${e.n} trick${e.n === 1 ? "" : "s"}`;
      case "communicate": return `${w(e.seat)}: this is ${factSentence(e.fact, e.card)} (${cardName(e.card)})`;
      case "play": return `${w(e.seat)} ${verb(e.seat, "play", "plays")} ${cardName(e.card)}`;
      case "trickWon": return `${w(e.winner)} ${verb(e.winner, "win", "wins")} trick ${e.index + 1}`;
      case "taskDone": return `Task done (${w(e.owner)}): ${taskById(e.id).text}`;
      case "taskFailed": return `Task failed (${w(e.owner)}): ${taskById(e.id).text}`;
      case "missionStart": return v || true ? `Mission ${e.mission}${e.attempt > 1 ? `, try ${e.attempt}` : ""} begins` : null;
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
    if (g.pre) {
      // the cards stay visible during the pause (the last card must be seen to land), then are lifted off the table
      await sleep(g.pre);
      setHid((h) => new Set([...h, ...g.hide]));
      await raf2();
    }
    if (g.boardAdd) setBoard([...boardRef.current, g.boardAdd]);
    if (g.tasks) {
      setHeld((h) => { const n = new Set(h); g.tasks!.forEach((t) => n.delete(t.index)); return n; });
      setPulse((p) => { const n = new Map(p); g.tasks!.forEach((t) => n.set(t.index, t.status)); return n; });
    }
    if (g.text) setLastMove(g.text);
    await raf2();
    const resolve = (key: string, role: "from" | "to"): R | null => {
      if (role === "from") return ownFrom.current.get(key) ?? liveRect(root, key) ?? snap.get(key) ?? null;
      return liveRect(root, key) ?? snap.get(key) ?? null;
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.lagSeat !== undefined) setLag((l) => l.map((x, i) => (i === sf.lagSeat ? Math.max(0, x - 1) : x)));
      if (sf.wonSeat !== undefined) setWonLag((l) => l.map((x, i) => (i === sf.wonSeat ? Math.max(0, x - 1) : x)));
    };
    const jobs: Promise<void>[] = [];
    for (const sf of g.fl) {
      const segs: Seg[] = [];
      let ok = true;
      for (const s of sf.segs) {
        // `snap` wins for sources that no longer exist after the update (a card that has just left a hand)
        const from = ownFrom.current.get(s.from) ?? snap.get(s.from) ?? resolve(s.from, "from");
        const to = resolve(s.to, "to");
        if (!validR(from) || !validR(to)) { ok = false; break; }
        segs.push({ from, to, dur: s.dur, delay: s.delay, arc: s.arc, flip: s.flip });
      }
      if (!ok) { land(sf); continue; }
      jobs.push(fly({ face: sf.face, segs }).then(() => land(sf)));
    }
    if (g.wait) jobs.push(sleep(g.wait));
    await Promise.all(jobs);
    if (g.boardClear) setBoard([]);
    unhide(g.hide);
    if (g.tasks) setPulse((p) => { const n = new Map(p); g.tasks!.forEach((t) => n.delete(t.index)); return n; });
  };

  const isFresh = (v: PlayerView) => v.phase === "draft" && v.tricks.length === 0 && v.tasks.every((t) => t.owner === null);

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
          for (const d of dropped) { const r = d.events.find((x) => x.type === "missionStart"); if (r) dealEv = r; }
        }
        const u = ctrl.queue.shift()!;
        const synth = (): GameEvent => ({ type: "missionStart", mission: u.view.mission, attempt: u.view.attempt, captain: u.view.captain, handSizes: u.view.seats.map((s) => s.handCount), modifiers: u.view.modifiers, target: u.view.target, totalTricks: u.view.totalTricks });
        const hasDeal = () => u.events.some((x) => x.type === "missionStart");
        if (dealEv && !hasDeal() && isFresh(u.view)) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        if (isFresh(u.view) && !hasDeal() && (!old || old.phase === "missionEnd" || old.mission !== u.view.mission || old.attempt !== u.view.attempt || !isFresh(old))) u.events = [synth(), ...u.events];
        for (const e of u.events) {
          const t = describe(e);
          if (t) setLastMove(t);
          if (e.type === "missionEnd") setEndEv(e);
        }
        const root = rootRef.current;
        const dealing = hasDeal();
        const canAnim = !prefersReducedMotion() && document.visibilityState === "visible" && u.events.length > 0 && ctrl.queue.length < 4 && (!!old || dealing);
        const plan = canAnim ? buildPlan(u.events, old, u.view) : null;
        const snap = new Map<string, R>();
        if (root && canAnim) root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => { snap.set(el.dataset.k!, toR(el.getBoundingClientRect())); });
        shownRef.current = u.view;
        setSent(false);
        if (selRef.current !== null && !(u.view.seats[u.view.viewer ?? 0].hand ?? []).some((c) => c.id === selRef.current)) setSel(null);
        setSelTask(null);
        if (commRef.current && !(u.view.viewer !== null && canCommunicate(u.view, u.view.viewer))) setCommOn(false);
        if (dragSt.current?.settled) setDrag(null);
        if (!plan || !plan.groups.length) {
          setHid(new Set()); setLag([]); setWonLag([]); setHeld(new Set()); setPulse(new Map());
          setBoard(u.view.trick); setShown(u.view); ownFrom.current.clear();
          continue;
        }
        setAnimating(true);
        setHid(new Set(plan.groups.filter((g) => !g.pre).flatMap((g) => g.hide)));
        setLag(plan.lag);
        setWonLag(plan.wonLag);
        setHeld(new Set(plan.pending));
        setBoard(old ? old.trick : []);
        setShown(u.view);
        await raf2();
        const root2 = rootRef.current;
        if (root2) {
          try { for (const g of plan.groups) await runGroup(g, root2, snap); } catch (err) { console.error("animation failed", err); }
        }
        ownFrom.current.clear();
        setHid(new Set()); setLag([]); setWonLag([]); setHeld(new Set()); setPulse(new Map());
        setBoard(u.view.trick);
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
  const bottom = me ?? 0;
  const free = !animating && !sent && me !== null;
  const hand: CardT[] = v && v.seats[bottom].hand ? v.seats[bottom].hand! : [];
  const legal = v && me !== null ? legalCards(v, hand) : new Set<number>();
  const facts = v && me !== null && canCommunicate(v, me) ? commCards(hand) : new Map<number, Fact[]>();
  const revealing = !!v && v.phase === "play" && v.revealPending.length > 0;
  const myReveal = revealing && me !== null && v!.revealPending.includes(me);
  const missionKey = v ? `${v.mission}:${v.completed}` : "";
  const autoPass = autoKey !== null && autoKey === missionKey;
  const canPlay = !!v && free && v.phase === "play" && v.turn === me && !commOn && !revealing;
  const canComm = !!v && free && me !== null && canCommunicate(v, me);
  const canPass = !!v && free && v.phase === "signal" && v.signal?.step === "pass" && !v.seats[bottom].picked;
  const canDraft = !!v && free && v.phase === "draft" && v.turn === me;
  const nP = v?.numPlayers ?? 4;
  const passTo = ((me ?? 0) + (v?.signal?.direction === "right" ? nP - 1 : 1)) % nP;
  const canVote = !!v && free && v.phase === "signal" && v.signal?.step === "vote" && v.turn === me;
  const myPredIdx = v && me !== null && v.phase === "predict" ? v.tasks.findIndex((t) => t.owner === me && taskById(t.id).spec.kind === "predict" && !t.predicted) : -1;
  const canPredict = !!v && free && myPredIdx >= 0;
  const earlierDir = v?.signal?.votes.find((x) => x === "left" || x === "right") ?? null;

  const send = (action: Parameters<GameController["send"]>[0], from?: [string, R][]) => {
    if (!free) return false;
    ownFrom.current.clear();
    for (const [k, r] of from ?? []) ownFrom.current.set(k, r);
    if (ctrl.send(action)) { setSent(true); setSel(null); setSelTask(null); setCommOn(false); return true; }
    ownFrom.current.clear();
    return false;
  };

  // "Don't ask me again": answer the reveal window with "No reveal" as soon as the table is idle
  useEffect(() => {
    if (autoPass && myReveal && free && !commOn) send({ type: "passReveal" });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPass, myReveal, free, commOn, v?.version]);

  const whyCard = (c: CardT): string => {
    if (!v) return "";
    if (v.phase === "play" && v.turn === me && revealing) return "Wait until everyone has decided on revealing.";
    if (v.phase === "play" && v.turn === me && !legal.has(c.id)) return `You must follow ${v.trick[0]?.card.suit === "trump" ? "summit" : v.trick[0]?.card.suit}.`;
    if (v.phase === "play" && v.turn !== me) return `Wait for ${nameOf(v.turn, false)} to play.`;
    return "";
  };

  // ---------------------------------------------------------------- selection (tap)
  const handClick = (c: CardT) => {
    if (!v || me === null || Date.now() - suppressClick.current < 150) return;
    if (!free) return;
    if (commOn) {
      if (!facts.has(c.id)) { say(c.suit === "trump" ? "Summit cards cannot be communicated." : "Nothing true to say about that card."); return; }
      setSel(c.id);
      const f = facts.get(c.id)!;
      setFact(f.length === 1 ? f[0] : null);
      return;
    }
    if (v.phase === "signal" || v.phase === "predict") {
      if (!canPass) return;
      if (c.suit === "trump") { say("Summit cards cannot be passed."); return; }
      setSel(selRef.current === c.id ? null : c.id);
      return;
    }
    if (v.phase === "play") {
      if (v.turn !== me) { say(`Wait for ${nameOf(v.turn, false)} to play.`); return; }
      if (!legal.has(c.id)) { say(whyCard(c)); return; }
      // during the reveal window a second tap only keeps the card selected: it is played once the window closes
      if (selRef.current === c.id && !revealing) { send({ type: "play", cardId: c.id }); return; }
      setSel(c.id);
    }
  };
  const taskClick = (i: number) => {
    if (!v || Date.now() - suppressClick.current < 150) return;
    if (!canDraft) { say(taskById(v.tasks[i].id).text); return; }
    if (captainBarred(v, bottom, i)) { say("The captain cannot take this task while others remain."); return; }
    if (selTaskRef.current === i) { send({ type: "takeTask", taskIndex: i }); return; }
    setSelTask(i);
  };
  const infoTask = (seat: number, i: number) => {
    if (!v) return;
    setTaskSheet({ seat, i });
  };
  const commSlot = () => {
    if (!v || me === null) return;
    if (canComm) { setCommOn(!commOn); setSel(null); return; }
    const mine = v.seats[me];
    if (v.modifiers.some((m) => m.type === "noComm")) say("No communication in this mission.");
    else if (mine.commUsed) say("You already communicated this mission.");
    else say("You can communicate only before a trick starts.");
  };

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragSt.current;
    if (!g || !d) return;
    g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h * 0.5}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const evalDrop = (src: Src, key: string | null): { ok: boolean; why: string } => {
    const vv = shownRef.current;
    if (!vv || me === null || key === null) return { ok: false, why: "" };
    if (src.k === "card") {
      const c = hand.find((x) => x.id === src.id);
      if (!c) return { ok: false, why: "" };
      if (key === "trick") {
        if (vv.phase !== "play") return { ok: false, why: vv.phase === "signal" ? "Not yet: finish the distress signal first." : "" };
        if (vv.turn !== me) return { ok: false, why: `Wait for ${nameOf(vv.turn, false)} to play.` };
        if (!legal.has(c.id)) return { ok: false, why: whyCard(c) };
        return { ok: true, why: "" };
      }
      if (key === "comm") {
        if (!canComm) return { ok: false, why: "You can communicate only before a trick starts, once per mission." };
        if (!facts.has(c.id)) return { ok: false, why: c.suit === "trump" ? "Summit cards cannot be communicated." : "Nothing true to say about that card." };
        return { ok: true, why: "" };
      }
      if (key.startsWith("pl:")) {
        const to = Number(key.slice(3));
        const target = (me + (vv.signal?.direction === "right" ? vv.numPlayers - 1 : 1)) % vv.numPlayers;
        if (!canPass || to !== target) return { ok: false, why: canPass ? `Pass to ${nameOf(target, false)}, on your ${vv.signal?.direction ?? "left"}.` : "" };
        if (c.suit === "trump") return { ok: false, why: "Summit cards cannot be passed." };
        return { ok: true, why: "" };
      }
      return { ok: false, why: "" };
    }
    if (key === "mine") {
      if (!canDraft) return { ok: false, why: vv.phase === "draft" ? `Wait: ${nameOf(vv.turn, false)} is choosing.` : "" };
      if (captainBarred(vv, me, src.i)) return { ok: false, why: "The captain cannot take this task while others remain." };
      return { ok: true, why: "" };
    }
    return { ok: false, why: "" };
  };

  const pointerDown = (src: Src, key: string, face: Face, ev: PointerEvent) => {
    if (!v || me === null || !free) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const r = toR(el.getBoundingClientRect());
    dragRef.current = { src, key, x0: ev.clientX, y0: ev.clientY, started: false, r, face };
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
        const w = d.src.k === "task" ? Math.min(d.r.width * 0.8, 110) : Math.min(d.r.width * 0.72, 72);
        setDrag({ src: d.src, face: d.face, w, h: d.src.k === "task" ? w / 1.5 : w * 1.4, over: null, ok: false, why: "", settled: false });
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
      let done = false;
      if (e && res.ok) {
        const src = st.src;
        if (src.k === "card") {
          const idx = hand.findIndex((x) => x.id === src.id);
          if (st.over === "trick") done = send({ type: "play", cardId: src.id }, [[`h:${me}:${idx}`, rect]]);
          else if (st.over === "comm") { setCommOn(true); setSel(src.id); const f = facts.get(src.id)!; setFact(f.length === 1 ? f[0] : null); }
          else if (st.over?.startsWith("pl:")) done = send({ type: "passCard", cardId: src.id }, [[`h:${me}:${idx}`, rect]]);
        } else if (st.over === "mine") done = send({ type: "takeTask", taskIndex: src.i }, [[`o:${src.i}`, rect]]);
      } else if (res.why) say(res.why);
      if (done) { setDrag({ ...st, settled: true }); rr(); return; }
      // Not dropped on a target: the piece flies back to where it came from.
      const root = rootRef.current;
      const src = st.src;
      const backKey = src.k === "task" ? `o:${src.i}` : `h:${me}:${hand.findIndex((x) => x.id === src.id)}`;
      const back = root ? liveRect(root, backKey) : null;
      setDrag(null);
      if (validR(back) && !prefersReducedMotion()) {
        setRetDim(new Set([backKey]));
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

  const handDown = (c: CardT, e: PointerEvent) => {
    if (!v || me === null || !free) return;
    // only cards that can go somewhere may be dragged
    const ok = (v.phase === "play" && ((v.turn === me && legal.has(c.id) && !commOn) || facts.has(c.id))) || (canPass && c.suit !== "trump");
    if (!ok) return;
    pointerDown({ k: "card", id: c.id }, `h:${me}:${hand.findIndex((x) => x.id === c.id)}`, { t: "card", c }, e);
  };
  const taskDown = (i: number, e: PointerEvent) => {
    if (!v || !canDraft || captainBarred(v, bottom, i)) return;
    const t = v.tasks[i];
    pointerDown({ k: "task", i }, `o:${i}`, { t: "task", id: t.id, order: t.order, n: v.numPlayers }, e);
  };

  // ---------------------------------------------------------------- render
  if (!v) {
    return <div class="grp grp-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const n = v.numPlayers;
  const dim = new Set<string>(retDim);
  if (drag && me !== null) {
    if (drag.src.k === "task") dim.add(`o:${drag.src.i}`);
    else { const src = drag.src; dim.add(`h:${me}:${hand.findIndex((x) => x.id === src.id)}`); }
  }
  const myTurn = canPlay || canDraft || canVote || canPredict;
  const ctx: Ctx = {
    v, bottom, me, hid, dim, lag, wonLag, held, pulse, board, names, onLevel: ctrl.setSeatLevel, nameOf, drag, sel, selTask, commOn, commCard: sel, canPlay, canPass, passTo, canDraft, canComm, legal, facts,
    offerW: fitOffer(Math.max(1, v.tasks.length), box.w - 30, box.h - 40),
    on: { handDown, handClick, taskDown, taskClick, infoTask, commSlot, openHelp: () => setSheet("help") },
  };

  // ---- action bar
  const noComm = v.modifiers.some((m) => m.type === "noComm");
  let p1 = "", p1cls = "";
  let secondary: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  let primary: { label: string; sub?: string; onClick: () => void; disabled: boolean } | null = null;
  let choices: { k: string; label: string }[] = [];
  let choiceVal: string | null = null;
  let onChoice: (k: string) => void = () => undefined;
  const selCard = sel !== null ? hand.find((c) => c.id === sel) ?? null : null;
  const toName = nameOf(passTo, false);
  const dirName = v.signal?.direction ?? dirSel;
  const voteDir = earlierDir ?? dirSel;
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "missionEnd") p1 = v.result?.success ? "Mission complete" : "Mission failed";
  else if (me === null) p1 = `${nameOf(v.turn, false)} is up…`;
  else if (animating || sent) p1 = "…";
  else if (v.phase === "draft") {
    if (v.turn !== me) p1 = `${nameOf(v.turn, false)} is choosing a task…`;
    else if (selTask !== null) { p1 = `${taskById(v.tasks[selTask].id).text}`; p1cls = "ok"; }
    else p1 = v.tasks.some((t) => t.owner === me) && v.modifiers.some((m) => m.type === "captainExtra") && me === v.captain ? "Take another task: drag it to your area or tap it." : v.canPass ? "Take a task (drag it to your area, or tap it), or pass: there are fewer tasks than players." : "Your pick: drag a task to your area, or tap it and press Take.";
  } else if (v.phase === "signal" && v.signal?.step === "vote") {
    p1 = v.turn === me ? (earlierDir ? `Join the distress signal? Everyone would pass one card to the ${earlierDir}.` : `Distress signal? Everyone passes one card, all to the same side.`) : `${nameOf(v.turn, false)} is deciding on the distress signal…`;
  } else if (v.phase === "signal") {
    if (v.seats[bottom].picked) p1 = "Waiting for the others to choose…";
    else if (selCard) { p1 = `Pass ${cardName(selCard)} to ${toName}?`; p1cls = "ok"; }
    else p1 = `Pick a card to pass to ${toName} (no summit cards). Drag it onto ${toName} or tap it.`;
  } else if (v.phase === "predict") {
    if (commOn) p1 = selCard ? `Tell the team something true about ${cardName(selCard)}.` : "Communicate: pick a highlighted card.";
    else if (canPredict) p1 = predSel !== null ? `Lock in ${predSel} trick${predSel === 1 ? "" : "s"}?` : "How many tricks will you win? Pick a number.";
    else p1 = v.tasks.some((t) => t.owner === me && taskById(t.id).spec.kind === "predict" && t.predicted) ? "Waiting for the others to predict…" : "The others are predicting tricks…";
  } else if (v.phase === "play") {
    if (commOn) p1 = selCard ? `Tell the team something true about ${cardName(selCard)}.` : "Communicate: pick a highlighted card.";
    else if (myReveal) p1 = v.turn === me ? "Reveal a card or continue, then you lead." : "Reveal a card or continue.";
    else if (revealing) {
      const who = v.revealPending.map((s) => nameOf(s, false)).join(", ");
      p1 = `Waiting for ${who} to decide on revealing…`;
      if (v.turn === me) p1 = `You lead next. ${p1}`;
    }
    else if (v.turn !== me) p1 = `${nameOf(v.turn, false)} is playing…`;
    else if (selCard) { p1 = `Play ${cardName(selCard)}`; p1cls = "ok"; }
    else p1 = v.trick.length === 0 ? "You lead the trick: play any card." : `Follow ${v.trick[0].card.suit === "trump" ? "summit" : v.trick[0].card.suit} if you can.`;
  }
  const factChoices = commOn && selCard ? facts.get(selCard.id) ?? [] : [];
  if (me !== null && !animating && !sent) { // a warning note never hides the buttons
    if (v.phase === "draft" && v.turn === me) {
      primary = { label: "Take task", onClick: () => selTask !== null && send({ type: "takeTask", taskIndex: selTask }), disabled: selTask === null };
      if (v.canPass) secondary = { label: "Pass", onClick: () => send({ type: "passTask" }) };
    } else if (canVote) {
      secondary = { label: "No signal", onClick: () => send({ type: "signalVote", choice: "none" }) };
      primary = { label: "Call signal", sub: `pass ${voteDir}`, onClick: () => send({ type: "signalVote", choice: voteDir }), disabled: false };
      choices = (earlierDir ? [earlierDir] : (["left", "right"] as const)).map((d) => ({ k: d, label: cap(d) }));
      choiceVal = voteDir;
      onChoice = (k) => setDirSel(k as "left" | "right");
    } else if (canPass) primary = { label: "Pass card", sub: `to ${toName}`, onClick: () => selCard && send({ type: "passCard", cardId: selCard.id }), disabled: !selCard };
    else if (commOn && (v.phase === "play" || v.phase === "predict")) {
      choices = factChoices.map((f) => ({ k: f, label: FACT_LABEL[f] }));
      choiceVal = fact;
      onChoice = (k) => setFact(k as Fact);
      secondary = { label: "Cancel", onClick: () => { setCommOn(false); setSel(null); } };
      primary = { label: "Announce", onClick: () => selCard && fact && send({ type: "communicate", cardId: selCard.id, fact }), disabled: !selCard || !fact };
    } else if (v.phase === "predict") {
      if (canComm) secondary = { label: "Communicate", onClick: () => { setCommOn(true); setSel(null); } };
      if (canPredict) primary = { label: "Lock in", sub: predSel !== null ? String(predSel) : undefined, onClick: () => predSel !== null && send({ type: "predict", taskIndex: myPredIdx, n: predSel }), disabled: predSel === null };
    } else if (v.phase === "play") {
      // after answering the reveal window nobody is asked again until the next trick: no Communicate button flashing in
      // while the others decide (the leader can still communicate before leading)
      if (canComm && (myReveal || (!revealing && v.turn === me))) secondary = { label: "Communicate", onClick: () => { setCommOn(true); setSel(null); } };
      if (myReveal) primary = { label: "No reveal", onClick: () => send({ type: "passReveal" }), disabled: false };
      if (canPlay) primary = { label: "Play", sub: selCard ? cardName(selCard) : undefined, onClick: () => selCard && send({ type: "play", cardId: selCard.id }), disabled: !selCard };
    }
  }
  void dirName;
  const level = ctrl.botLevel;
  const rel = (s: number) => (s - bottom + n) % n;
  const opps = Array.from({ length: n - 1 }, (_, k) => (bottom + 1 + k) % n);
  const led = board.length > 0 ? board[0].card.suit : null;
  const winning = board.length > 0 ? trickWinner(board).seat : -1;
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const slotCards = (s: number) => board.find((p) => p.seat === s);
  const trickNo = Math.min(v.tricks.length + 1, v.totalTricks);

  return (
    <div class={`grp grp-page grp-table n${n} ${myTurn ? "my-turn" : ""} ${drag ? "grp-dragging" : ""}`} ref={rootRef} data-phase={v.phase}>
      <header class="grp-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={22} />
        <div class="grp-info" aria-live="polite" data-testid="mission-info">
          {ctrl.startMission
            ? <button class="grp-mchange" data-testid="change-mission" title="Change mission or difficulty" aria-haspopup="dialog" onClick={() => setPicking(true)}><b>{v.mode === "campaign" ? `Mission ${v.mission}` : `Free ${v.target}`}</b> ▾</button>
            : <b>{v.mode === "campaign" ? `Mission ${v.mission}` : `Free ${v.target}`}</b>}
          {v.attempt > 1 && <span class="grp-try"> · try {v.attempt}</span>}
          {v.mode === "campaign" && <span class="grp-lg"> · target {v.target}</span>}
          {v.phase === "play" || v.phase === "missionEnd" ? <span> · trick {trickNo}/{v.totalTricks}</span> : null}
        </div>
        {(level || ctrl.mixedLevels) && !ctrl.setSeatLevel && <label class="grp-botlevel" title="Bot difficulty">
          <span>Bots</span>
          <b aria-label="Bot difficulty">{level ? LEVEL_LABEL[level] : "Mixed"}</b>
        </label>}
        {ctrl.setSeatLevel && ctrl.setLevel && <label class="grp-botlevel" title="Set every bot's difficulty (or use the selector on each bot)">
          <span>Bots</span>
          <select aria-label="All bots difficulty" value={level ?? "mixed"} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== "mixed") ctrl.setLevel!(v as BotLevelName); }}>
            {!level && <option value="mixed" disabled>Mixed</option>}
            {(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </label>}
      </header>

      <div class="grp-wall">
        <div class="grp-opps" style={{ "--cols": n - 1 }}>
          {opps.map((s) => <Panel key={s} c={ctx} seat={s} pos="opp" />)}
        </div>

        <div class={`grp-centre ${drag && drag.src.k === "card" && v.phase === "play" ? "drop" : ""} ${drag?.over === "trick" ? (drag.ok ? "over ok" : "over bad") : ""}`} ref={centreRef} data-drop="trick" data-k="centre" data-testid="centre">
          <div class="grp-deck" data-k="deck" aria-hidden="true"><CardBack /></div>
          <div class="grp-chips">
            {v.modifiers.map((m, i) => <span key={i} class="grp-chip" title={modifierText(m).long}>{modifierText(m).short}</span>)}
            {v.signalActive && <span class="grp-chip" title="The distress signal is active for this mission: it adds one attempt to the logbook entry.">Signal active</span>}
            <button type="button" class="grp-chip btn-chip" data-testid="open-help" onClick={() => setSheet("help")} aria-label="Help">Help</button>
            {v.phase !== "draft" && <button type="button" class="grp-chip btn-chip" data-testid="open-cards" onClick={() => setSheet("cards")} aria-label="Cards played so far">Cards</button>}
            {v.phase !== "draft" && <button type="button" class="grp-chip btn-chip" data-testid="open-tricks" onClick={() => setSheet("trick")} aria-label="Last trick and history">Tricks</button>}
            {autoPass && v.phase === "play" && <button type="button" class="grp-chip btn-chip" data-testid="auto-pass-on" title="Reveal prompts are skipped this mission: tap to ask again" onClick={() => setAutoKey(null)}>No reveal: auto ✕</button>}
            {led && <span class="grp-chip led" title="Suit led">Led <SuitIcon suit={led} /></span>}
          </div>
          {v.phase === "draft" && (
            <div class="grp-offer" style={{ "--ow": `${ctx.offerW}px` }} data-testid="offer">
              {v.tasks.map((t, i) => {
                const key = `o:${i}`;
                const free2 = t.owner === null;
                const barred = free2 && captainBarred(v, bottom, i) && v.turn === bottom;
                return (
                  <div key={i} class={`grp-oslot ${free2 ? "" : "taken"}`} data-k={key}>
                    {free2 && <TaskCard id={t.id} n={n} order={t.order} class={`${hid.has(key) ? "grp-hid" : ""} ${dim.has(key) ? "dim" : ""} ${selTask === i ? "sel" : ""} ${canDraft && !barred ? "act" : ""} ${barred ? "barred" : ""}`}
                      data-testid={`offer-${i}`}
                      onPointerDown={(e: PointerEvent) => taskDown(i, e)} onClick={() => taskClick(i)} />}
                    {!free2 && <span class="grp-oslot-by">{nameOf(t.owner!, false)}</span>}
                  </div>
                );
              })}
            </div>
          )}
          {v.phase === "signal" && <SignalPanel v={v} nameOf={nameOf} />}
          {v.phase === "predict" && <PredictPanel v={v} nameOf={nameOf} me={me} sel={predSel} onSel={(k) => canPredict && setPredSel(k)} can={canPredict} idx={myPredIdx} />}
          {(v.phase === "play" || v.phase === "missionEnd") && Array.from({ length: n }, (_, s) => {
            const p = slotPos(rel(s), n);
            const pl = slotCards(s);
            const key = `t:${s}`;
            return (
              <div key={s} class={`grp-slot ${s === v.turn && v.phase === "play" ? "turn" : ""} ${winning === s ? "winning" : ""}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} data-k={key} data-testid={`slot-${s}`}>
                {pl ? <Card c={pl.card} class={hid.has(key) ? "grp-hid" : ""} /> : <span class="grp-slot-name">{nameOf(s, false)}</span>}
              </div>
            );
          })}
        </div>

        <div class={`grp-act ${v.phase === "play" && myReveal && !commOn && primary && !canPlay ? "reveal" : ""}`} data-testid="actions">
          <div class="grp-prompt" role="status" aria-live="polite">
            <p class={`grp-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
            {myReveal && !autoPass && !commOn && !animating && !sent
              ? <p class="grp-p2"><button type="button" class="grp-linkbtn" data-testid="auto-pass" onClick={() => { setAutoKey(missionKey); }}>Don't ask me again this mission</button></p>
              : <p class="grp-p2" data-testid="last-move">{lastMove}</p>}
          </div>
          <div class="grp-btns">
            <button class="btn small grp-sec" data-testid="secondary" style={{ visibility: secondary ? "visible" : "hidden" }} onClick={() => secondary?.onClick()}>{secondary?.label ?? "Skip"}</button>
            <div class="grp-facts" role="radiogroup" aria-label="Choose" style={{ visibility: choices.length ? "visible" : "hidden" }}>
              {(choices.length ? choices : [{ k: "highest", label: "Highest" }]).map((c) => (
                <button key={c.k} type="button" role="radio" aria-checked={choiceVal === c.k} data-testid={`fact-${c.k}`} class={`btn small ${choiceVal === c.k ? "on" : ""}`} onClick={() => onChoice(c.k)}>{c.label}</button>
              ))}
            </div>
            <button class="btn primary grp-go" data-testid="go" style={{ visibility: primary ? "visible" : "hidden" }} disabled={!primary || primary.disabled || sent}
              onClick={() => primary?.onClick()}>
              {primary?.label ?? "Play"}{primary?.sub ? <small class="grp-go-n">{primary.sub}</small> : null}
            </button>
          </div>
        </div>

        {me !== null ? <Panel c={ctx} seat={bottom} pos="me" /> : <div class="grp-spec"><Panel c={ctx} seat={bottom} pos="me" /><Spectating ctrl={ctrl} /></div>}
      </div>

      {createPortal(<>{topFlyers}</>, document.body)}
      {drag && createPortal(
        <div ref={ghostRef} class={`grp-ghost ${drag.over ? (drag.ok ? "ok" : "bad") : ""}`} style={{ width: drag.w, height: drag.h }}>
          {drag.face.t === "card" ? <Card c={drag.face.c} /> : <TaskCard id={drag.face.id} n={n} order={drag.face.order} />}
        </div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="grp-toast warn" role="status">Reconnecting…</div>}

      {sheet === "trick" && <TrickSheet v={v} nameOf={nameOf} onClose={() => setSheet(null)} />}
      {sheet === "cards" && <CardTracker v={v} onClose={() => setSheet(null)} />}
      {sheet === "help" && <HelpSheet v={v} onClose={() => setSheet(null)} />}
      {taskSheet && v.tasks[taskSheet.i] && <TaskSheet v={v} seat={taskSheet.seat} index={taskSheet.i} nameOf={nameOf} state={held.has(taskSheet.i) ? "pending" : v.tasks[taskSheet.i].status} onClose={() => setTaskSheet(null)} />}
      {picking && ctrl.startMission && (
        <div class="grp-overlay" role="dialog" aria-modal="true" aria-label="Change mission" data-testid="change-mission-dialog">
          <div class="grp-panel"><h2>Change mission</h2><MissionPicker v={v} ctrl={ctrl} abandon={v.phase !== "missionEnd"} onDone={() => setPicking(false)} /></div>
        </div>
      )}
      {v.phase === "missionEnd" && !animating && <MissionEnd v={v} ctrl={ctrl} ev={endEv} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

function SignalPanel({ v, nameOf }: { v: PlayerView; nameOf: (s: number, you?: boolean) => string }) {
  const sg = v.signal;
  const pick = v.seats.filter((s) => s.picked).length;
  return (
    <div class="grp-sig" data-testid="signal-panel">
      <h3>Distress signal</h3>
      {sg?.step === "vote" ? <>
        <p>Optional help, decided together in turn order. If <b>everyone</b> agrees, each player passes one card (not a summit card) to the neighbour on the same side, left or right. It adds <b>one attempt</b> to this mission's logbook entry, once, however many tries follow. One refusal ends the vote.</p>
        <ul class="grp-votes">{v.seats.map((s) => (
          <li key={s.seat} class={`vote-${sg.votes[s.seat] ?? "wait"}`} data-testid={`vote-${s.seat}`}>{nameOf(s.seat)}: {sg.votes[s.seat] === null ? (v.turn === s.seat ? "deciding…" : "…") : sg.votes[s.seat] === "none" ? "no" : `yes, ${sg.votes[s.seat]}`}</li>
        ))}</ul>
        {sg.active && <p class="muted">The signal is already active from an earlier try: passing is free now.</p>}
      </> : <p>Everyone passes one card to the <b>{sg?.direction}</b>.</p>}
      {sg?.step === "pass" && <p class="muted">{`${pick} of ${v.numPlayers} have chosen.`}</p>}
    </div>
  );
}

function PredictPanel({ v, nameOf, me, sel, onSel, can, idx }: { v: PlayerView; nameOf: (s: number, you?: boolean) => string; me: number | null; sel: number | null; onSel: (n: number) => void; can: boolean; idx: number }) {
  const waiting = v.tasks.map((t, i) => ({ t, i })).filter((x) => taskById(x.t.id).spec.kind === "predict" && !x.t.predicted);
  return (
    <div class="grp-sig grp-pred" data-testid="predict-panel">
      <h3>Predict your tricks</h3>
      <p>{can ? <>Look at your hand and say how many tricks you will win. <b>{taskById(v.tasks[idx].id).text}</b></> : waiting.length ? `Waiting for ${waiting.map((x) => nameOf(x.t.owner ?? 0, false)).join(", ")}.` : ""}</p>
      {can && (
        <div class="grp-pnums" role="radiogroup" aria-label="Number of tricks">
          {Array.from({ length: v.totalTricks + 1 }, (_, k) => (
            <button key={k} type="button" role="radio" aria-checked={sel === k} data-testid={`pred-${k}`} class={`btn small ${sel === k ? "on" : ""}`} onClick={() => onSel(k)}>{k}</button>
          ))}
        </div>
      )}
      {me !== null && !can && <p class="muted">You can still communicate while you wait.</p>}
    </div>
  );
}

function CommSlot({ c, seat }: { c: Ctx; seat: number }) {
  const { v, drag, hid } = c;
  const mine = c.me === seat;
  const cm = v.seats[seat].communication;
  const noComm = v.modifiers.some((m) => m.type === "noComm");
  const key = `cm:${seat}`;
  const target = mine && !!drag && drag.src.k === "card" && c.canComm;
  const over = mine && drag?.over === "comm";
  const label = cm ? `${nameOf2(c, seat)} communicated: ${factSentence(cm.fact, cm.card)}, ${cardName(cm.card)}` : noComm ? "Communication is off" : v.seats[seat].commUsed ? "Communication used" : "Communication available";
  return (
    <div class={`grp-cm ${cm ? "has" : ""} ${cm?.played ? "played" : ""} ${noComm ? "off" : ""} ${mine && c.canComm ? "avail" : ""} ${c.commOn && mine ? "armed" : ""} ${target ? "target" : ""} ${over ? (drag!.ok ? "over ok" : "over bad") : ""}`}
      data-k={key} data-drop={mine ? "comm" : undefined} data-testid={`comm-${seat}`} title={label} aria-label={label}
      role={mine ? "button" : undefined} onClick={mine ? () => c.on.commSlot() : undefined}>
      {cm ? <>
        <Card c={cm.card} class={hid.has(key) ? "grp-hid" : ""} />
        <span class={`grp-fact f-${cm.fact}`} aria-hidden="true">{cm.fact === "highest" ? "▲" : cm.fact === "lowest" ? "▼" : "●"}</span>
      </> : <span class="grp-cm-empty" aria-hidden="true">{noComm ? <Mark status="failed" /> : v.seats[seat].commUsed ? <Mark status="done" /> : "?"}</span>}
    </div>
  );
}
const nameOf2 = (c: Ctx, s: number) => c.nameOf(s, false);

function Panel({ c, seat, pos }: { c: Ctx; seat: number; pos: "me" | "opp" }) {
  const { v, hid, dim, sel, drag } = c;
  const sv = v.seats[seat];
  const info = c.names[seat];
  const mine = pos === "me" && c.me === seat;
  const turn = (v.phase === "play" || v.phase === "draft" || (v.phase === "signal" && v.signal?.step === "vote")) && v.turn === seat;
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const handN = Math.max(0, sv.handCount - (c.lag[seat] ?? 0));
  const extra = v.numPlayers === 3 ? Math.max(0, sv.handCount - (v.totalTricks - v.tricks.length - (v.trick.some((p) => p.seat === seat) ? 1 : 0))) : 0;
  const won = Math.max(0, wins(v, seat) - (c.wonLag[seat] ?? 0));
  const owned = v.tasks.map((t, i) => ({ t, i })).filter((x) => x.t.owner === seat);
  const passDrop = !!drag && drag.src.k === "card" && c.canPass && seat === c.passTo;
  const dropTasks = mine && !!drag && drag.src.k === "task";
  const dropCls = passDrop ? (drag!.over === `pl:${seat}` ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : dropTasks ? (drag!.over === "mine" ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : "";
  const leaderBadge = v.captain === seat;
  const taskEls = owned.map(({ t, i }, j) => {
    const key = `tk:${seat}:${j}`;
    const status: TaskStatus = c.held.has(i) ? "pending" : t.status;
    const p = c.pulse.get(i);
    const hint = mine && status === "pending" && (v.phase === "play" || v.phase === "predict") ? progressHint(taskById(t.id).spec, seat, v, (s) => c.nameOf(s, false), t) : null;
    return (
      <TaskCard key={i} id={t.id} n={v.numPlayers} order={t.order} status={status} hint={hint} data-k={key} data-testid={`task-${seat}-${j}`}
        class={`${mine ? "mine" : "mini"} ${hid.has(key) ? "grp-hid" : ""} ${p ? `pulse-${p}` : ""}`} onClick={() => c.on.infoTask(seat, i)} />
    );
  });
  const hp = (
    <div class="grp-hp" data-k={`hp:${seat}`} data-testid={`handcount-${seat}`} title={`${handN} cards in hand`} aria-label={`${handN} cards in hand`}>
      {handN > 0 ? <CardBack /> : <span class="grp-pile-empty" />}<b>{handN}</b>
    </div>
  );
  const wonEl = (
    <div class="grp-won" data-k={`won:${seat}`} data-testid={`won-${seat}`} title={`${won} tricks won`} aria-label={`${won} tricks won`}>
      {won > 0 ? <CardBack /> : <span class="grp-pile-empty" />}<b>{won}</b>
    </div>
  );
  return (
    <section class={`grp-pl ${pos} ${turn ? "turn" : ""} ${dropCls}`} data-drop={mine ? "mine" : passDrop ? `pl:${seat}` : undefined} data-testid={mine ? "me" : `opp-${seat}`}>
      <div class="grp-pl-head">
        <span class="grp-dot" aria-hidden="true" />
        <b class="grp-name">{c.nameOf(seat, false)}{mine ? " (you)" : ""}</b>
        {leaderBadge && <span class="grp-leader" title="Leader (holds summit 4)" aria-label="Leader"><FlagIcon /></span>}
        {isBot && c.onLevel && info?.botLevel && <LevelSelect compact value={info.botLevel} label={`${c.nameOf(seat, false)} difficulty`} onChange={(l) => c.onLevel!(seat, l)} />}
        {isBot && !(c.onLevel && info?.botLevel) && <span class="grp-badge">bot{info?.botLevel ? <span class="grp-lv"> · {cap(info.botLevel)}</span> : null}</span>}
        {away && <span class="grp-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        {v.phase === "signal" && v.signal?.step === "pass" && sv.picked && <span class="grp-badge ok">chose</span>}
        {v.phase === "signal" && v.signal?.step === "vote" && v.signal.votes[seat] !== null && <span class={`grp-badge ${v.signal.votes[seat] === "none" ? "wait" : "ok"}`}>{v.signal.votes[seat] === "none" ? "no" : "yes"}</span>}
        {extra > 0 && v.phase !== "missionEnd" && <button type="button" class="grp-badge extra" data-testid={`extra-${seat}`} title="One card stays unplayed in a 3-player game" aria-label="One extra card, never played" onClick={() => c.on.openHelp()}>+1 card, unplayed</button>}
        {pos === "me" && <>{hp}{wonEl}<CommSlot c={c} seat={seat} /></>}
      </div>
      {pos === "opp" && (
        <div class="grp-pl-row">
          {hp}{wonEl}<CommSlot c={c} seat={seat} />
          <div class="grp-tks" data-testid={`tasks-${seat}`}>{taskEls}</div>
        </div>
      )}
      {pos === "me" && (
        <div class="grp-me-main">
          <div class="grp-tks mine" data-n={Math.min(5, Math.max(1, taskEls.length))} data-testid={`tasks-${seat}`}>{taskEls.length ? taskEls : <span class="grp-no-tasks">Your tasks appear here</span>}</div>
          <div class="grp-hand-wrap">
            <div class="grp-hand" data-k={`hand:${seat}`} style={{ "--hn": sv.handCount, "--hd": Math.max(1, sv.handCount - 1), "--hd0": Math.max(0, sv.handCount - 1) }}>
              {Array.from({ length: sv.handCount }, (_, i) => {
                const key = `h:${seat}:${i}`;
                const card = sv.hand ? sv.hand[i] : null;
                const isSel = card !== null && sel === card.id;
                const playable = mine && card !== null && ((v.phase === "play" && v.turn === seat && !c.commOn && c.legal.has(card.id)) || (c.canPass && card.suit !== "trump") || (c.commOn && c.facts.has(card.id)));
                const faded = mine && card !== null && ((v.phase === "play" && v.turn === seat && !c.commOn && !c.legal.has(card.id)) || (c.commOn && !c.facts.has(card.id)) || (c.canPass && card.suit === "trump"));
                const isComm = card !== null && !!sv.communication && sv.communication.card.id === card.id && !sv.communication.played;
                const passing = card !== null && v.signal?.sent?.id === card.id && v.signal.step === "pass";
                const cls = `grp-hc ${hid.has(key) ? "grp-hid" : ""} ${dim.has(key) ? "dim" : ""} ${isSel ? "sel" : ""} ${playable ? "act" : ""} ${faded ? "faded" : ""} ${isComm ? "told" : ""} ${passing ? "passing" : ""}`;
                return mine && card ? (
                  <div key={i} class={cls} data-k={key} data-testid={`hand-${i}`} data-card={card.id} style={{ "--i": i }} role="button" aria-pressed={isSel} aria-label={`${cardName(card)}${faded ? ", not playable" : ""}`}
                    onPointerDown={(e) => c.on.handDown(card, e)} onClick={() => c.on.handClick(card)} onContextMenu={(e) => e.preventDefault()}>
                    <Card c={card} />
                    {isComm && <span class="grp-told" aria-hidden="true">told</span>}
                    {passing && <span class="grp-told" aria-hidden="true">pass</span>}
                  </div>
                ) : (
                  <div key={i} class={cls} data-k={key} style={{ "--i": i }}><Card c={card} /></div>
                );
              })}
              {sv.handCount === 0 && <span class="grp-hand-empty">No cards left</span>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export { ANIM_MS, SUIT };
export type { Face };
