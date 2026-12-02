import type { GameEvent, PlayerView } from "@pnp/engine";

export const prefersReducedMotion = (): boolean => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

interface R { left: number; top: number; width: number; height: number }
const toR = (r: DOMRect): R => ({ left: r.left, top: r.top, width: r.width, height: r.height });
const valid = (r: R | undefined | null): r is R => !!r && r.width > 1 && r.height > 1;

export interface Snap {
  slots: Map<string, R>;
  show: Map<number, { rect: R; el: HTMLElement }>;
  fans: Map<number, R>;
}

/** Record where every hand slot and show card is right now (before applying a new view). */
export function snapshot(root: HTMLElement): Snap {
  const slots = new Map<string, R>();
  root.querySelectorAll<HTMLElement>("[data-slot]").forEach((el) => slots.set(el.dataset.slot!, toR(el.getBoundingClientRect())));
  const show = new Map<number, { rect: R; el: HTMLElement }>();
  root.querySelectorAll<HTMLElement>("[data-show]").forEach((el) =>
    show.set(Number(el.dataset.show), { rect: toR(el.getBoundingClientRect()), el: el.cloneNode(true) as HTMLElement }));
  const fans = new Map<number, R>();
  root.querySelectorAll<HTMLElement>("[data-fan]").forEach((el) => fans.set(Number(el.dataset.fan), toR(el.getBoundingClientRect())));
  return { slots, show, fans };
}

function clean(el: HTMLElement): HTMLElement {
  const c = el.cloneNode(true) as HTMLElement;
  for (const k of ["slot", "show"]) delete c.dataset[k];
  c.removeAttribute("id");
  c.style.visibility = "";
  c.classList.remove("sel", "hidden-fly", "focus", "ghost", "clickable");
  c.removeAttribute("tabindex");
  return c;
}

function makeFlyer(from: R, ...kids: HTMLElement[]): HTMLElement {
  const f = document.createElement("div");
  f.className = "flyer";
  f.style.left = from.left + "px";
  f.style.top = from.top + "px";
  f.style.width = from.width + "px";
  f.style.height = from.height + "px";
  f.style.setProperty("--cw", from.width + "px");
  kids.forEach((k) => f.appendChild(k));
  document.body.appendChild(f);
  return f;
}

const EASE = "cubic-bezier(.25,.8,.25,1)";

async function travel(f: HTMLElement, from: R, to: R, duration: number, delay = 0, lift = true) {
  const sx = to.width / from.width, sy = to.height / from.height;
  const dx = to.left - from.left, dy = to.top - from.top;
  const frames: Keyframe[] = [
    { transform: "translate(0px,0px) scale(1,1)" },
    ...(lift ? [{ offset: 0.3, transform: `translate(${dx * 0.2}px,${dy * 0.2 - 22}px) scale(${1 + (sx - 1) * 0.2 + 0.08},${1 + (sy - 1) * 0.2 + 0.08})` }] : []),
    { transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})` },
  ];
  const a = f.animate(frames, { duration, delay, easing: EASE, fill: "both" });
  await a.finished.catch(() => undefined);
}


function pulse(el: Element | null) {
  if (!el) return;
  el.classList.remove("pulse");
  void (el as HTMLElement).offsetWidth;
  el.classList.add("pulse");
  setTimeout(() => el.classList.remove("pulse"), 900);
}

export interface RunCtx {
  root: HTMLElement;
  oldView: PlayerView;
  newView: PlayerView;
  snap: Snap;
  events: GameEvent[];
}

/**
 * Animate a batch of events. The new view is already rendered; elements that cards
 * will land on are hidden while clones fly from the positions recorded in `snap`.
 */
export async function runEvents(ctx: RunCtx): Promise<void> {
  const { root, oldView, newView, snap, events } = ctx;
  const hidden: HTMLElement[] = [];
  const hide = (el: HTMLElement | null) => { if (el) { el.style.visibility = "hidden"; hidden.push(el); } };
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const qa = (sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
  const slotRect = (seat: number, i: number) => snap.slots.get(`${seat}:${i}`);

  // Pre-hide everything that will be a landing spot.
  const oldShowCount = oldView.active?.cards.length ?? 0;
  let remain = Array.from({ length: oldShowCount }, (_, i) => i); // old show cards still lying there
  const insertedAt = new Map<number, { at: number; rect: R | null }>();

  try {
    // Hide the new show cards up front if any show event exists.
    if (events.some((e) => e.type === "show")) qa("[data-show]").forEach((el) => hide(el));
    for (const e of events) {
      if (e.type === "scout" && !e.usedScoutShow) hide(q(`[data-slot="${e.seat}:${e.insertAt}"]`));
    }

    for (const e of events) {
      if (e.type === "scout") {
        const srcIdx = e.fromEnd === "left" ? remain.shift() : remain.pop();
        const src = srcIdx === undefined ? undefined : snap.show.get(srcIdx);
        const dstEl = e.usedScoutShow ? null : q(`[data-slot="${e.seat}:${e.insertAt}"]`);
        let dst: R | undefined = dstEl ? toR(dstEl.getBoundingClientRect()) : undefined;
        if (!valid(dst)) {
          const base = slotRect(e.seat, Math.min(e.insertAt, 99)) ?? slotRect(e.seat, e.insertAt - 1) ?? snap.fans.get(e.seat);
          dst = base ? { ...base } : undefined;
        }
        insertedAt.set(e.seat, { at: e.insertAt, rect: dst ?? null });
        if (!newView.limitedScouts) pulse(q(`[data-token="${e.fromOwner}"]`));
        // The viewer's own scout was just dropped by hand: no flight needed.
        if (src && valid(src.rect) && valid(dst) && e.seat !== newView.viewer) {
          const a = clean(src.el);
          const toBack = e.seat !== newView.viewer;
          const flipped = toBack || oldFlipDiffers(oldView, srcIdx!, e);
          if (flipped && dstEl) {
            const b = clean(dstEl);
            b.classList.add("fly-b");
            a.classList.add("fly-a");
            const inner = document.createElement("div");
            inner.className = "flyer-inner";
            inner.append(a, b);
            const f = makeFlyer(src.rect, inner);
            f.animate([{ transform: "none" }], { duration: 1 });
            inner.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }], { duration: 560, delay: 120, easing: "ease-in-out", fill: "both" });
            await travel(f, src.rect, dst, 700);
            f.remove();
          } else {
            const f = makeFlyer(src.rect, a);
            await travel(f, src.rect, dst, 650);
            f.remove();
          }
        }
        if (dstEl) dstEl.style.visibility = "";
      } else if (e.type === "show") {
        const newEls = qa("[data-show]").sort((x, y) => Number(x.dataset.show) - Number(y.dataset.show));
        const own = e.seat === newView.viewer;
        const ins = insertedAt.get(e.seat);
        const flights: Promise<void>[] = [];
        // Captured cards sweep to the shower's pile.
        if (e.captured > 0) {
          const chip = q(`[data-captured="${e.seat}"]`);
          const to = chip ? toR(chip.getBoundingClientRect()) : undefined;
          remain.forEach((idx, k) => {
            const s = snap.show.get(idx);
            if (!s || !valid(s.rect) || !valid(to)) return;
            const f = makeFlyer(s.rect, clean(s.el));
            const small = { left: to.left + to.width / 2 - 8, top: to.top + to.height / 2 - 11, width: 16, height: 22 };
            flights.push(travel(f, s.rect, small, 600, k * 50, false).then(() => f.remove()));
          });
          pulse(chip);
          remain = [];
        }
        newEls.forEach((el, k) => {
          const idx = e.start + k;
          let rect: R | undefined;
          if (ins) {
            if (idx < ins.at) rect = slotRect(e.seat, idx);
            else if (idx === ins.at) rect = ins.rect ?? undefined;
            else rect = slotRect(e.seat, idx - 1);
          } else rect = slotRect(e.seat, idx);
          const dst = toR(el.getBoundingClientRect());
          if (!valid(rect) || !valid(dst)) { el.style.visibility = ""; return; }
          const face = clean(el);
          const kids = [face];
          let backEl: HTMLElement | null = null;
          if (!own) {
            backEl = document.createElement("div");
            backEl.className = "card back over";
            kids.push(backEl);
          }
          const f = makeFlyer(rect, ...kids);
          backEl?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 560, delay: k * 60, fill: "both" });
          flights.push(travel(f, rect, dst, 600, k * 60).then(() => { el.style.visibility = ""; f.remove(); }));
        });
        await Promise.all(flights);
        insertedAt.delete(e.seat);
      } else if (e.type === "handFlipped" && e.flipped && e.seat !== newView.viewer) {
        // Opponents' backs are indistinguishable, so the old pose is just the recorded slot rects.
        const fan = q<HTMLElement>(`[data-fan="${e.seat}"]`);
        const els = fan ? Array.from(fan.querySelectorAll<HTMLElement>(".card")) : [];
        const old = els.map((el, i) => ({ el: clean(el), rect: snap.slots.get(`${e.seat}:${i}`) ?? toR(el.getBoundingClientRect()) }));
        await flipStack(fan, old, els);
      }
    }
  } finally {
    hidden.forEach((el) => { el.style.visibility = ""; });
    document.querySelectorAll(".flyer:not([data-own])").forEach((el) => el.remove()); // not the local hand-flip's clones
  }
}

function oldFlipDiffers(oldView: PlayerView, idx: number, e: Extract<GameEvent, { type: "scout" }>): boolean {
  const c = oldView.active?.cards[idx];
  return !!c && c.flipped !== e.flipped;
}

// ------------------------------------------------------------- whole-hand flip

export interface OldCard { el: HTMLElement; rect: R }
let runningFlip: { cancel: () => void } | null = null;

/** Record clones + rects of every card element in a fan, in order, before it is re-rendered. */
export function snapshotCards(fan: HTMLElement | null): OldCard[] {
  if (!fan) return [];
  return Array.from(fan.querySelectorAll<HTMLElement>(".card")).map((el) => ({ el: clean(el), rect: toR(el.getBoundingClientRect()) }));
}

/** Cancel (finish instantly) a running hand-flip animation. */
export function cancelFlip(): void { runningFlip?.cancel(); }

export const FLIP_MS = { gather: 120, flip: 150, spread: 120 };

/**
 * Whole-hand flip: all cards gather into one stack at the centre of the hand, the stack turns
 * 180 degrees as a unit, then spreads out into the new order. `oldCards` is the pose before the
 * change, `newEls` are the (already rendered) cards in their final positions.
 */
export async function flipStack(fan: HTMLElement | null, oldCards: OldCard[], newEls: HTMLElement[]): Promise<void> {
  cancelFlip();
  if (prefersReducedMotion() || !oldCards.length || !newEls.length) return;
  fan?.classList.add("flipping"); // no layout transitions, so the rects below are the final ones
  const newRects = newEls.map((el) => toR(el.getBoundingClientRect()));
  if (!newRects.every(valid) || !oldCards.every((o) => valid(o.rect))) { fan?.classList.remove("flipping"); return; }
  const all = [...oldCards.map((o) => o.rect), ...newRects];
  const cx = (Math.min(...all.map((r) => r.left)) + Math.max(...all.map((r) => r.left + r.width))) / 2;
  const cy = (Math.min(...all.map((r) => r.top)) + Math.max(...all.map((r) => r.top + r.height))) / 2;
  const { gather, flip, spread } = FLIP_MS;
  const total = gather + flip + spread;
  const t1 = gather / total, t2 = (gather + flip) / total;
  const ease = "ease-in-out";
  const ctr = (r: R) => ({ x: cx - (r.left + r.width / 2), y: cy - (r.top + r.height / 2) });
  const flyers: HTMLElement[] = [];
  const anims: Animation[] = [];
  const hid = newEls.map((el) => { const p = el.style.visibility; el.style.visibility = "hidden"; return p; });
  const done = () => {
    flyers.forEach((f) => f.remove());
    anims.forEach((a) => { try { a.cancel(); } catch { /* */ } });
    newEls.forEach((el, i) => { el.style.visibility = hid[i]; });
    fan?.classList.remove("flipping");
    if (runningFlip === handle) runningFlip = null;
  };
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((r) => { finish = r; });
  const handle = { cancel: () => { done(); finish(); } };
  runningFlip = handle;

  oldCards.forEach((o, i) => {
    const f = makeFlyer(o.rect, o.el);
    f.style.transformOrigin = "50% 50%"; f.style.filter = "none"; f.dataset.own = "1";
    f.style.zIndex = String(1000 + i);
    const c = ctr(o.rect);
    const g = `translate(${c.x}px,${c.y}px)`;
    flyers.push(f);
    anims.push(f.animate([
      { offset: 0, transform: "translate(0px,0px) rotate(0deg)", opacity: 1, easing: ease },
      { offset: t1, transform: `${g} rotate(0deg)`, opacity: 1, easing: ease },
      { offset: 0.5, transform: `${g} rotate(90deg)`, opacity: 1 },
      { offset: 0.501, transform: `${g} rotate(90.4deg)`, opacity: 0 },
      { offset: t2, transform: `${g} rotate(180deg)`, opacity: 0 },
      { offset: 1, transform: `${g} rotate(180deg)`, opacity: 0 },
    ], { duration: total, fill: "both" }));
  });
  newEls.forEach((el, i) => {
    const r = newRects[i];
    const f = makeFlyer(r, clean(el));
    f.style.transformOrigin = "50% 50%"; f.style.filter = "none"; f.dataset.own = "1";
    f.style.zIndex = String(1000 + i);
    const c = ctr(r);
    const g = `translate(${c.x}px,${c.y}px)`;
    flyers.push(f);
    anims.push(f.animate([
      { offset: 0, transform: `${g} rotate(180deg)`, opacity: 0 },
      { offset: 0.5, transform: `${g} rotate(270deg)`, opacity: 0, easing: "linear" },
      { offset: 0.501, transform: `${g} rotate(270.4deg)`, opacity: 1 },
      { offset: t2, transform: `${g} rotate(360deg)`, opacity: 1, easing: ease },
      { offset: 1, transform: "translate(0px,0px) rotate(360deg)", opacity: 1 },
    ], { duration: total, fill: "both" }));
  });
  void Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => { if (runningFlip === handle) { done(); finish(); } });
  await finished;
}

/** A carried card flies back to its home slot in the show. */
export function flyBack(carryEl: HTMLElement, home: HTMLElement): void {
  const card = carryEl.querySelector<HTMLElement>(".card");
  if (!card || prefersReducedMotion()) return;
  const from = toR(card.getBoundingClientRect()), to = toR(home.getBoundingClientRect());
  if (!valid(from) || !valid(to)) return;
  const f = makeFlyer(from, clean(card));
  const prev = home.style.visibility;
  home.style.visibility = "hidden";
  void travel(f, from, to, 240, 0, false).then(() => { f.remove(); home.style.visibility = prev; });
}
