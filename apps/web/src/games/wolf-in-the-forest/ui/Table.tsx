import { ANIM_MS, TRICK_BANDS, TRICK_POINTS, same, type Action, type BotLevel, type Card as CardData, type GameEvent, type PlayerView, type TrickPlay } from "@cgo/wolf-in-the-forest-engine";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { SegFlyer, prefersReducedMotion, toR, validR, type Face, type Flying, type FlySpec, type R, type Seg } from "../anim";
import { buildPlan, cKey, kKey, oKey, cid, type Group, type SFly } from "../plan";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Card, CardBack, CardFace, Logo, POWER, SUIT, SuitIcon, cardName } from "./Art";
import { analyze, isLegalCard, type Analysis } from "./logic";
import { Quickref } from "./Quickref";
import { useRules } from "./dock";
import { Presence, Spectating } from "./Presence";
import { GameOver, RoundResults } from "./Results";

const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };

interface DragSt { card: CardData; face: Face; w: number; h: number; over: string | null; ok: boolean; why: string; settled: boolean }

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const bandOf = (t: number) => TRICK_BANDS.findIndex((b) => t >= b.from && t <= b.to);

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const [rr] = useRerender();
  const rootRef = useRef<HTMLDivElement>(null);
  const rules = useRules();
  const [shown, setShown] = useState<PlayerView | null>(null);
  const shownRef = useRef<PlayerView | null>(null);
  const busy = useRef(false);
  const [animating, setAnimating] = useState(false);
  const [sent, setSent] = useState(false);
  const [hid, setHid] = useState<Set<string>>(new Set());
  const [lag, setLag] = useState<number[]>([0, 0]);
  const [hold, setHold] = useState<TrickPlay[] | null>(null);
  const [flyers, setFlyers] = useState<Flying[]>([]);
  const flyersRef = useRef<Flying[]>([]);
  const doneRef = useRef(new Map<number, () => void>());
  const flyId = useRef(0);
  const [lastMove, setLastMove] = useState("");
  const [sel, setSelState] = useState<CardData | null>(null);
  const selRef = useRef<CardData | null>(null);
  const setSel = (c: CardData | null) => { selRef.current = c; setSelState(c); };
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drag, setDragState] = useState<DragSt | null>(null);
  const dragSt = useRef<DragSt | null>(null);
  const setDrag = (d: DragSt | null) => { dragSt.current = d; setDragState(d); };
  const [retDim, setRetDim] = useState<string | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ card: CardData; key: string; x0: number; y0: number; started: boolean; r: R } | null>(null);
  const suppressClick = useRef(0);
  /** Where my own drop released the card: the flight from that key starts there. */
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
      case "play": return `${w(e.seat)} ${verb(e.seat, "play", "plays")} ${cardName(e.card)}`;
      case "swap": return e.put && e.took ? `${w(e.seat)} ${verb(e.seat, "swap", "swaps")} ${cardName(e.put)} for the decree ${cardName(e.took)}` : `${w(e.seat)} ${verb(e.seat, "keep", "keeps")} the decree`;
      case "draw": return `${w(e.seat)} ${verb(e.seat, "draw", "draws")} from the pile`;
      case "bury": return `${w(e.seat)} ${verb(e.seat, "put", "puts")} a card under the pile`;
      case "trickEnd": return `${w(e.winner)} ${verb(e.winner, "win", "wins")} the trick${e.sevens ? ` and ${e.sevens} point${e.sevens === 1 ? "" : "s"} from Squirrels` : ""}`;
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
    const resolve = (key: string, role: "from" | "to"): R | null => {
      if (role === "from") return ownFrom.current.get(key) ?? snap.get(key) ?? liveRect(root, key);
      return liveRect(root, key) ?? snap.get(key) ?? null;
    };
    const land = (sf: SFly) => {
      unhide(sf.reveal);
      if (sf.lagSeat !== undefined) setLag((l) => l.map((x, i) => (i === sf.lagSeat ? Math.max(0, x - 1) : x)));
    };
    if (g.hideLate?.length) {
      setHid((h) => { const n = new Set(h); g.hideLate!.forEach((k) => n.add(k)); return n; });
      await raf2();
    }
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
    unhide(g.hideLate);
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
        const fresh = (vw: PlayerView) => vw.phase === "play" && vw.played.length === 0 && !vw.trick;
        const synth = (): GameEvent => ({ type: "roundStart", round: u.view.round, dealer: u.view.dealer, leader: (u.view.dealer + 1) % 2, decree: u.view.decree, pileSize: u.view.pileSize, handSizes: u.view.seats.map((s) => s.handCount) });
        if (dealEv && !u.events.some((x) => x.type === "roundStart") && fresh(u.view)) u.events = [dealEv, ...u.events];
        const old = shownRef.current;
        if (!old && fresh(u.view) && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
        // A round that begins while the previous one is still on screen is always dealt.
        if (old && fresh(u.view) && (old.round !== u.view.round || old.phase !== "play") && !u.events.some((x) => x.type === "roundStart")) u.events = [synth(), ...u.events];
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
        setSel(null);
        if (dragSt.current?.settled) setDrag(null);
        if (!plan || !plan.groups.length) { setHid(new Set()); setLag([0, 0]); setHold(null); setShown(u.view); ownFrom.current.clear(); continue; }
        setAnimating(true);
        setHid(new Set(plan.groups.flatMap((g) => g.hide)));
        setLag(plan.lag);
        setHold(plan.hold);
        setShown(u.view);
        await raf2();
        const root2 = rootRef.current;
        if (root2) {
          try { for (const g of plan.groups) await runGroup(g, root2, snap); } catch (err) { console.error("animation failed", err); }
        }
        ownFrom.current.clear();
        setHid(new Set());
        setLag([0, 0]);
        setHold(null);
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
  const myTurn = !!v && me !== null && v.phase === "play" && v.turn === me && !animating && !sent;
  const canAct = myTurn;
  const an: Analysis | null = v && me !== null ? analyze(v, me) : null;
  const anRef = useRef<Analysis | null>(null);
  anRef.current = an;
  const canActRef = useRef(false);
  canActRef.current = canAct;

  const send = (action: Action, from?: [string, R][]) => {
    if (!canActRef.current) return false;
    ownFrom.current.clear();
    for (const [k, r] of from ?? []) ownFrom.current.set(k, r);
    if (ctrl.send(action)) { setSent(true); return true; }
    ownFrom.current.clear();
    return false;
  };

  /** Perform the action for the chosen hand card in the current mode. */
  const commit = (card: CardData, from?: [string, R][]): boolean => {
    const a = anRef.current;
    if (!a || me === null) return false;
    if (a.mode === "play") return send({ type: "play", card }, from);
    if (a.mode === "swap") return send({ type: "swap", card }, from);
    if (a.mode === "bury") return send({ type: "bury", card }, from);
    return false;
  };

  const handClick = (card: CardData) => {
    const a = anRef.current;
    if (!v || me === null || !canAct || !a || Date.now() - suppressClick.current < 150) return;
    if (a.mode === "play" && !isLegalCard(a, card)) { say(a.why(card)); return; }
    if (selRef.current && same(selRef.current, card)) { commit(card); return; }
    setSel(card);
  };

  // ---------------------------------------------------------------- dragging
  const placeGhost = () => {
    const g = ghostRef.current, d = dragSt.current;
    if (!g || !d) return;
    g.style.transform = `translate(${posRef.current.x - d.w / 2}px,${posRef.current.y - d.h * 0.45}px)`;
  };
  useLayoutEffect(placeGhost, [drag]);

  const evalDrop = (card: CardData, key: string | null): { ok: boolean; why: string } => {
    const a = anRef.current;
    if (!a || key === null || a.mode === "none") return { ok: false, why: "" };
    if (key === "trick") {
      if (a.mode !== "play") return { ok: false, why: a.mode === "swap" ? "Drop a card on the decree card to swap, or keep the decree." : "Drop the card on the draw pile to bury it." };
      if (!isLegalCard(a, card)) return { ok: false, why: a.why(card) };
      return { ok: true, why: "" };
    }
    if (key === "decree") return a.mode === "swap" ? { ok: true, why: "" } : { ok: false, why: a.mode === "play" ? "Drop cards on the table to play them." : "Drop the card on the draw pile to bury it." };
    if (key === "deck") return a.mode === "bury" ? { ok: true, why: "" } : { ok: false, why: a.mode === "play" ? "Drop cards on the table to play them." : "Drop a card on the decree card to swap, or keep the decree." };
    return { ok: false, why: "" };
  };

  const pointerDown = (card: CardData, ev: PointerEvent) => {
    if (!canActRef.current || !v || !anRef.current || anRef.current.mode === "none") return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const el = ev.currentTarget as HTMLElement;
    const r = toR(el.getBoundingClientRect());
    const key = cKey(me as number, card);
    dragRef.current = { card, key, x0: ev.clientX, y0: ev.clientY, started: false, r };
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
        const w = Math.min(d.r.width * 0.78, 84);
        setSel(null);
        setDrag({ card: d.card, face: { c: d.card }, w, h: w * 1.4, over: null, ok: false, why: "", settled: false });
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
      let done = false;
      if (e && res.ok) done = commit(st.card, [[d.key, rect]]);
      else if (res.why) say(res.why);
      if (done) { setDrag({ ...st, settled: true }); rr(); return; }
      // Not dropped on a target: the card flies back to where it came from.
      const back = rootRef.current ? liveRect(rootRef.current, d.key) : null;
      setDrag(null);
      if (validR(back) && !prefersReducedMotion()) {
        setRetDim(d.key);
        void fly({ face: st.face, segs: [{ from: rect, to: back, dur: 230 }] }).then(() => setRetDim(null));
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
    return <div class="wf wf-page"><div class="screen center"><p class="muted">{ctrl.connected ? "Waiting for the game to start…" : "Connecting…"}</p><button class="btn ghost" onClick={onLeave}>Leave</button></div></div>;
  }

  const bottom = me ?? 0;
  const top = 1 - bottom;
  const dimKey = drag && me !== null ? cKey(me, drag.card) : retDim;
  const plays = v.trick?.plays ?? hold ?? [];
  const holding = !v.trick && !!hold;
  const trump = v.decree.suit;
  const mode = an?.mode ?? "none";

  let p1: string, p1cls = "";
  if (note) { p1 = note; p1cls = "warn"; }
  else if (v.phase === "roundEnd") p1 = "Round over";
  else if (v.phase === "gameOver") p1 = "Game over";
  else if (me === null) p1 = v.pending ? `${nameOf(v.turn, false)} is using a power…` : `${nameOf(v.turn, false)} is playing…`;
  else if (v.turn !== me) p1 = v.pending ? (v.pending.kind === "swap" ? `${nameOf(v.turn, false)} is choosing a card to swap with the decree…` : `${nameOf(v.turn, false)} is choosing a card to bury…`) : `${nameOf(v.turn, false)} is thinking…`;
  else if (sent || animating) p1 = "…";
  else if (an && an.mode !== "none") { p1 = sel && an.mode === "play" ? `Tap ${cardName(sel)} again or press Play.` : an.hint; p1cls = "ok"; }
  else p1 = "…";
  const level = ctrl.botLevel;
  const topFlyers = flyers.flatMap((f) => {
    const seg = f.segs[f.idx];
    return seg ? [<SegFlyer key={`${f.id}:${f.idx}`} face={f.face} seg={seg} onDone={() => segDone(f.id)} />] : [];
  });
  const totalsBySeat: Record<number, number> = {};
  v.seats.forEach((s) => { totalsBySeat[s.seat] = s.score; });
  const showPrimary = canAct && !!sel && mode !== "none";
  const primaryLabel = mode === "swap" ? "Swap with decree" : mode === "bury" ? "Put under pile" : "Play card";
  const showSecondary = canAct && (mode === "swap" || !!sel);
  const secondaryLabel = mode === "swap" ? "Keep decree" : "Clear";
  const dropOverTrick = !!drag && mode === "play";
  const dropOverDecree = !!drag && mode === "swap";
  const dropOverDeck = !!drag && mode === "bury";
  const leader = v.trick ? v.trick.leader : holding && plays.length ? plays[0].seat : (v.dealer + 1) % 2;

  // caption under the trick area
  let caption: string;
  if (holding && v.lastTrick) {
    const lt = v.lastTrick;
    const parts = [`${nameOf(lt.winner)} ${lt.winner === me ? "win" : "wins"} the trick.`];
    if (lt.owlActive) parts.push("Owl: the lone 9 counted as trump.");
    if (lt.sevens > 0) parts.push(`Squirrel: +${lt.sevens} point${lt.sevens === 1 ? "" : "s"}.`);
    if (lt.nextLeader !== lt.winner) parts.push(`Moth: ${nameOf(lt.nextLeader)} ${lt.nextLeader === me ? "lead" : "leads"} next.`);
    caption = parts.join(" ");
  } else if (plays.length === 1) {
    const c = plays[0].card;
    caption = c.rank === 11 ? `Stag led: the follower must play their ${SUIT[c.suit].name} 1 or their highest ${SUIT[c.suit].name}.` : c.rank === 9 ? "Owl led: a lone 9 in the trick counts as trump." : `${nameOf(plays[0].seat)} led ${cardName(c)}${POWER[c.rank] ? ` (${POWER[c.rank].name})` : ""}.`;
  } else caption = `${SUIT[trump].name} is trump. ${nameOf(leader)} ${leader === me ? "lead" : "leads"} the next trick.`;

  return (
    <div class={`wf wf-page wf-table ${rules.showDock ? "wf-docked" : ""} ${myTurn ? "my-turn" : ""} ${drag ? "wf-dragging" : ""}`} ref={rootRef} data-phase={v.phase} data-testid="table">
      <header class="wf-head">
        <button class="btn ghost small" onClick={onLeave} aria-label="Leave game">Leave</button>
        <Logo height={24} />
        <div class="wf-round" aria-live="polite" data-testid="round-info">Round {v.round + 1}<span class="wf-lg"> · first to {v.targetScore}</span></div>
        {level && <label class="wf-botlevel" title={ctrl.setLevel ? "Bot difficulty (applies to the bot's next move)" : "Bot difficulty"}>
          <span>Bot</span>
          {ctrl.setLevel
            ? <select aria-label="Bot difficulty" value={level} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{(["easy", "normal", "hard", "inhuman"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
            : <b aria-label="Bot difficulty">{LEVEL_LABEL[level]}</b>}
        </label>}
        <Quickref />
      </header>

      <div class="wf-wall">
        <PlayerBar v={v} seat={top} pos="opp" names={ctrl.seats} nameOf={nameOf} hid={hid} lag={lag} me={me} />

        <div class="wf-mid">
          <div class="wf-side wf-decks">
            <div class="wf-deckbox">
              <div class={`wf-dec ${dropOverDecree ? (drag!.over === "decree" ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : ""}`} data-drop="decree" data-testid="decree">
                <div class={`wf-dec-card ${hid.has("decree") ? "wf-hid" : ""}`} data-k="decree"><CardFace c={v.decree} /></div>
                <span class="wf-cap">Decree</span>
              </div>
              <div class="wf-trumpchip" title={`${SUIT[trump].name} is trump this round`} data-testid="trump"><SuitIcon suit={trump} /><span>Trump</span></div>
            </div>
            <div class={`wf-pile ${dropOverDeck ? (drag!.over === "deck" ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : ""}`} data-drop="deck" data-testid="pile" aria-label={`Draw pile, ${v.pileSize} cards`}>
              <div class="wf-pile-stack" data-k="deck"><CardBack /><span class="wf-pile-n">{v.pileSize}</span></div>
              <span class="wf-cap">Draw pile</span>
            </div>
          </div>

          <div class={`wf-trickbox ${dropOverTrick ? (drag!.over === "trick" ? (drag!.ok ? "drop over ok" : "drop over bad") : "drop") : ""}`} data-drop="trick" data-testid="trick">
            <div class="wf-slots">
              {[0, 1].map((k) => {
                const p = plays[k];
                return (
                  <div key={k} class="wf-slotcol">
                    <div class={`wf-slot ${p ? "full" : ""} ${hid.has(`trick:${k}`) ? "hidc" : ""}`} data-k={`trick:${k}`} data-testid={`slot-${k}`}>
                      {p ? <CardFace c={p.card} /> : <span class="wf-slot-ph">{k === 0 ? "Lead" : "Follow"}</span>}
                    </div>
                    <span class="wf-slot-who">{p ? nameOf(p.seat, false) : ""}</span>
                  </div>
                );
              })}
            </div>
            <p class="wf-caption" data-testid="caption" aria-live="polite">{caption}</p>
          </div>

          <div class="wf-side wf-wons">
            {[top, bottom].map((s) => {
              const n = v.seats[s].tricksWon - (lag[s] ?? 0);
              return (
                <div key={s} class="wf-won" data-testid={`won-${s}`}>
                  <div class={`wf-won-pile ${n > 0 ? "has" : ""}`} data-k={`won:${s}`}>{n > 0 ? <CardBack /> : <span class="wf-won-empty" />}<span class="wf-won-n" data-testid={`won-n-${s}`}>{Math.max(0, n)}</span></div>
                  <span class="wf-cap">{s === me ? "Yours" : "Theirs"}</span>
                </div>
              );
            })}
          </div>
        </div>

        <Band v={v} me={bottom} top={top} nameOf={nameOf} lag={lag} />

        <div class="wf-act" data-testid="actions">
          <div class="wf-prompt" role="status" aria-live="polite">
            <p class={`wf-p1 ${p1cls}`} data-testid="prompt">{p1}</p>
            <p class="wf-p2" data-testid="last-move">{lastMove}</p>
          </div>
          <div class="wf-btns">
            <button class="btn small wf-clear" data-testid="secondary" style={{ visibility: showSecondary ? "visible" : "hidden" }}
              onClick={() => { if (mode === "swap") send({ type: "swap", card: null }); else setSel(null); }}>{secondaryLabel}</button>
            <button class="btn primary wf-go" data-testid="go" style={{ visibility: showPrimary ? "visible" : "hidden" }} disabled={!sel || sent}
              onClick={() => { if (sel) commit(sel); }}>{primaryLabel}{sel && <small class="wf-go-n">{cardName(sel)}</small>}</button>
          </div>
        </div>

        {me !== null
          ? <PlayerBar v={v} seat={bottom} pos="me" names={ctrl.seats} nameOf={nameOf} hid={hid} lag={lag} me={me} an={an} canAct={canAct} sel={sel} dimKey={dimKey} onDown={pointerDown} onClick={handClick} />
          : <div class="wf-spec"><PlayerBar v={v} seat={bottom} pos="opp" names={ctrl.seats} nameOf={nameOf} hid={hid} lag={lag} me={me} /><Spectating ctrl={ctrl} totals={totalsBySeat} /></div>}
      </div>

      {createPortal(<>{topFlyers}</>, document.body)}
      {drag && createPortal(
        <div ref={ghostRef} class={`wf-ghost ${drag.over ? (drag.ok ? "ok" : "bad") : ""}`} style={{ width: drag.w, height: drag.h, "--s": `${drag.w}px` }}>
          <Card c={drag.card} />
        </div>, document.body)}
      {ctrl.kind === "online" && <Presence ctrl={ctrl as OnlineGame} />}
      {!ctrl.connected && ctrl.kind === "online" && <div class="wf-toast warn" role="status">Reconnecting…</div>}

      {v.phase === "roundEnd" && !animating && <RoundResults v={v} ctrl={ctrl} nameOf={nameOf} />}
      {v.phase === "gameOver" && !animating && <GameOver v={v} ctrl={ctrl} nameOf={nameOf} onLeave={onLeave} />}
    </div>
  );
}

/** The scoring table with a marker for where each player's trick count lands right now. */
function Band({ v, me, top, nameOf, lag }: { v: PlayerView; me: number; top: number; nameOf: (s: number, you?: boolean) => string; lag: number[] }) {
  const mine = v.seats[me].tricksWon - (lag[me] ?? 0), theirs = v.seats[top].tricksWon - (lag[top] ?? 0);
  const bm = bandOf(Math.max(0, mine)), bt = bandOf(Math.max(0, theirs));
  return (
    <div class="wf-band" data-testid="band" role="group" aria-label="Scoring by tricks won">
      <span class="wf-band-h">Tricks<br />Points</span>
      {TRICK_BANDS.map((b, i) => (
        <div key={i} class={`wf-bc ${i === bm ? "me" : ""} ${i === bt ? "opp" : ""} ${b.points >= 6 ? "hi" : ""}`} data-testid={`band-${i}`}>
          <b class="wf-bc-t">{b.from === b.to ? b.from : b.to >= 13 ? `${b.from}+` : `${b.from}–${b.to}`}</b>
          <span class="wf-bc-p">{b.points}</span>
          <span class="wf-bc-m">{i === bm ? <i class="m me">{me === v.viewer ? "You" : nameOf(me, false).slice(0, 3)}</i> : null}{i === bt ? <i class="m opp">{nameOf(top, false).slice(0, 3)}</i> : null}</span>
        </div>
      ))}
    </div>
  );
}

interface BarProps {
  v: PlayerView; seat: number; pos: "me" | "opp"; names: GameController["seats"]; nameOf: (s: number, you?: boolean) => string;
  hid: Set<string>; lag: number[]; me: number | null; an?: Analysis | null; canAct?: boolean; sel?: CardData | null; dimKey?: string | null;
  onDown?: (c: CardData, e: PointerEvent) => void; onClick?: (c: CardData) => void;
}

function PlayerBar({ v, seat, pos, names, nameOf, hid, lag, an, canAct, sel, dimKey, onDown, onClick }: BarProps) {
  const sv = v.seats[seat];
  const info = names[seat];
  const mine = pos === "me";
  const turn = v.phase === "play" && v.turn === seat;
  const isBot = info?.kind === "bot";
  const away = info && !isBot && (info.status === "away" || info.status === "disconnected" || info.connected === false);
  const tricks = Math.max(0, sv.tricksWon - (lag[seat] ?? 0));
  const pts = TRICK_POINTS[Math.min(13, tricks)] + sv.sevenPoints;
  const n = sv.handCount;
  const hand = sv.hand;
  const backs = n - sv.known.length;
  const winner = v.phase === "gameOver" && v.winner === seat;
  return (
    <section class={`wf-pl ${pos} ${turn ? "turn" : ""} ${winner ? "winner" : ""}`} data-testid={mine ? "me" : `opp-${seat}`}>
      <div class="wf-pl-head">
        <span class="wf-turn-dot" aria-hidden="true" />
        <b class="wf-pl-name">{nameOf(seat, false)}{mine ? " (you)" : ""}</b>
        {isBot && <span class="wf-badge">bot{info?.botLevel ? <span class="wf-lv"> · {LEVEL_LABEL[info.botLevel]}</span> : null}</span>}
        {away && <span class="wf-badge wait">{info?.status === "disconnected" || info?.connected === false ? "offline" : "away"}</span>}
        <span class="wf-score" data-testid={`score-${seat}`} title={`Game score, first to ${v.targetScore}`}><b>{sv.score}</b><small>/{v.targetScore}</small></span>
        <span class="wf-pl-pts" title="Round points if it ended now: trick band plus Squirrel points" data-testid={`rpts-${seat}`}>{tricks} trick{tricks === 1 ? "" : "s"} <b>{pts}</b> pt{pts === 1 ? "" : "s"}{sv.sevenPoints > 0 && <small> (+{sv.sevenPoints} Squirrel)</small>}</span>
      </div>
      <div class="wf-hand-wrap">
        <div class="wf-hand" data-k={`hand:${seat}`} style={{ "--hn": n, "--hd": Math.max(1, n - 1), "--hd0": Math.max(0, n - 1) }}>
          {mine && hand
            ? hand.map((c, i) => {
              const key = cKey(seat, c);
              const legal = !an || an.mode === "none" || isLegalCard(an, c);
              const isSel = !!sel && same(sel, c);
              return (
                <div key={cid(c)} class={`wf-hc ${hid.has(key) ? "wf-hid" : ""} ${dimKey === key ? "dim" : ""} ${isSel ? "sel" : ""} ${canAct ? (legal ? "act legal" : "act illegal") : ""}`}
                  data-k={key} data-testid={`hand-${cid(c)}`} style={{ "--i": i }} role="button" aria-pressed={isSel} aria-label={cardName(c)}
                  onPointerDown={(e) => onDown?.(c, e)} onClick={() => onClick?.(c)} onContextMenu={(e) => e.preventDefault()}>
                  <CardFace c={c} />
                </div>
              );
            })
            : <>
              {Array.from({ length: Math.max(0, backs) }, (_, j) => {
                const key = oKey(seat, j);
                return <div key={`b${j}`} class={`wf-hc ${hid.has(key) ? "wf-hid" : ""}`} data-k={key} style={{ "--i": j }}><CardBack /></div>;
              })}
              {sv.known.map((c, j) => {
                const key = kKey(seat, c);
                return <div key={cid(c)} class={`wf-hc known ${hid.has(key) ? "wf-hid" : ""}`} data-k={key} data-testid={`known-${cid(c)}`} style={{ "--i": Math.max(0, backs) + j }} title="The decree card this player took with a Magpie is known to everyone"><CardFace c={c} /></div>;
              })}
            </>}
          {n === 0 && <span class="wf-hand-empty">No cards left</span>}
        </div>
      </div>
    </section>
  );
}

export { ANIM_MS };
