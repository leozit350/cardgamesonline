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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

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
        pulse(q(`[data-token="${e.fromOwner}"]`));
        if (src && valid(src.rect) && valid(dst)) {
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
      } else if (e.type === "handFlipped" && e.flipped) {
        const fan = q(`[data-fan="${e.seat}"]`);
        fan?.animate([{ transform: "rotate(180deg)" }, { transform: "rotate(0deg)" }], { duration: 750, easing: "ease-in-out" });
        await sleep(760);
      }
    }
  } finally {
    hidden.forEach((el) => { el.style.visibility = ""; });
    document.querySelectorAll(".flyer").forEach((el) => el.remove());
  }
}

function oldFlipDiffers(oldView: PlayerView, idx: number, e: Extract<GameEvent, { type: "scout" }>): boolean {
  const c = oldView.active?.cards[idx];
  return !!c && c.flipped !== e.flipped;
}
